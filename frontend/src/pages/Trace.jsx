import { request } from "./ledger";
import React, { useEffect, useState } from "react";
import cases from "../payouts.json";
import "./trace.css";
const euro = (n) =>
  (n / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" });
const stages = [
  "Reported",
  "Ledger read",
  "Paused",
  "Review",
  "Reconciled",
  "Escalated",
];
export default function Trace() {
  const [i, pick] = useState(() =>
    Math.max(
      0,
      cases.findIndex((x) => x.id === localStorage.getItem("trace-selected")),
    ),
  );

  const [differences, filterEvidence] = useState(false);
  const [data, set] = useState({});
  const [busy, wait] = useState("Loading cases…");
  const [failure, fail] = useState("");
  const [local, store] = useState(() =>
    JSON.parse(localStorage.getItem("trace-private") || "{}"),
  );
  const c = cases[i],
    record = data[c.id] || {},
    s = record.stage || 0,
    agent = record.agent;
  const log = [...(record.log || []), ...(local[c.id] || [])].sort((a, b) =>
    a.time.localeCompare(b.time),
  );
  const match = record.recommendation === "RECONCILE";
  async function go(stage) {
    if (stage === 3)
      wait("Comparing the statement and running Qwen. Allow up to a minute…");
    else wait("Updating case…");
    fail("");
    try {
      const snapshot = await request(
        "cases",
        stage === undefined
          ? undefined
          : { case: c.id, stage, version: record.version || 0 },
      );
      set(snapshot);
      if (stage === 0) {
        saveLocal([]);
        filterEvidence(false);
      }
    } catch (e) {
      fail(e.message);
    } finally {
      wait("");
    }
  }
  useEffect(() => {
    go();
  }, []);
  function saveLocal(items) {
    const next = { ...local, [c.id]: items };
    store(next);
    localStorage.setItem("trace-private", JSON.stringify(next));
  }
  const [filter, select] = useState("All"),
    [query, search] = useState("");
  const [notes, save] = useState({});
  const visible = cases.filter((x) => {
    const done = data[x.id]?.stage >= 4;
    return (
      (filter === "All" || (filter === "Closed") === done) &&
      [x.city, x.id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    );
  });
  const status = (n) => <span className={"status s" + n}>{stages[n]}</span>;
  return (
    <div className="trace">
      <header>
        <b>
          <svg width="26" height="26" viewBox="0 0 26 26" fill="currentColor">
            <path d="M1 4h24l-5 5H1zm0 8h16l-5 5H1zm0 8h9l-5 5H1z" />
          </svg>
          Trace Ledger
        </b>
        <span>Operations　 /　 Payout investigations</span>
        <a href="https://github.com/vladislav77777/trace-ledger">
          Source code ↗
        </a>
        <small>Sandbox · EUR</small>
      </header>
      <div className="desk">
        <nav aria-label="Cases">
          <h2>
            Case queue <small>{visible.length}</small>
          </h2>
          <input
            type="search"
            aria-label="Search cases"
            placeholder="Search transfer ID or city"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="tabs">
            {["All", "Open", "Closed"].map((x) => (
              <button
                key={x}
                aria-pressed={x === filter}
                onClick={() => select(x)}
              >
                {x}
              </button>
            ))}
          </div>
          <div className="cases">
            {visible.map((x) => (
              <button
                key={x.id}
                disabled={!!busy}
                aria-current={x.id === c.id}
                onClick={() => {
                  filterEvidence(false);
                  pick(cases.indexOf(x));
                  localStorage.setItem("trace-selected", x.id);
                }}
              >
                <div>
                  <b>{x.city}</b>
                  <b>{euro(x.amount)}</b>
                </div>
                <div>
                  <code>{x.id}</code>
                  {status(data[x.id]?.stage || 0)}
                </div>
              </button>
            ))}
            {!visible.length && <p>No matching cases.</p>}
          </div>
        </nav>
        <main>
          <div className="heading">
            <code>{c.id}</code>
            {status(s)}
          </div>
          <h1>{c.city} / Driver payout</h1>
          <div className="facts">
            {[
              ["Reported amount", euro(c.amount)],
              ["Issue", "Missing credit"],
              ["Payment rail", "SEPA"],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </div>
          <div className="compare">
            <h2>Payment evidence</h2>
            {s >= 3 &&
              (!match ? (
                <label>
                  <input
                    type="checkbox"
                    checked={differences}
                    onChange={(e) => filterEvidence(e.target.checked)}
                  />{" "}
                  Only exceptions
                </label>
              ) : (
                <span>3 checks passed</span>
              ))}
          </div>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Wallet ledger</th>
                <th>Bank statement</th>
                <th aria-label="Result"></th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Reference", record.ref, record.receipt],
                ["Amount", euro(record.amount), euro(record.paid)],
                [
                  "Status",
                  "Debited",
                  record.status === "SETTLED" ? "Settled" : "Returned",
                ],
              ]
                .filter(
                  ([field, a, b]) =>
                    !differences ||
                    match ||
                    s < 3 ||
                    (field === "Status" ? b === "Returned" : a !== b),
                )
                .map(([field, a, b]) => (
                  <tr key={field}>
                    <td>{field}</td>
                    <td>{s ? a : "—"}</td>
                    <td
                      className={
                        s >= 3 &&
                        (field === "Status" ? b === "Returned" : a !== b)
                          ? "problem"
                          : ""
                      }
                    >
                      {s >= 3 ? b : "—"}
                    </td>
                    <td>
                      {s >= 3 &&
                        ((field === "Status" ? b === "Returned" : a !== b) ? (
                          <b className="exception" aria-label="Exception">
                            !
                          </b>
                        ) : (
                          <b className="pass" aria-label="Matched">
                            ✓
                          </b>
                        ))}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>

          {agent && (
            <section className="analysis">
              <h2>{agent.tool}</h2>
              <p>{agent.finding}</p>
              <p>
                <b>Suggested check</b>　{agent.advice}
              </p>
              <small>
                {agent.model} · {agent.seconds}s
              </small>
            </section>
          )}
          <section className="decision" aria-live="polite">
            <h2>
              {
                [
                  "Verify the debit",
                  "Trace the settlement",
                  "Investigation paused",
                  match ? "Settlement confirmed" : "Manual review required",
                  "Reconciled",
                  "Escalated to operations",
                ][s]
              }
            </h2>
            <p>
              {
                [
                  "The driver reports a debit without a credit. Start with a wallet lookup.",
                  "The debit is on file. The settlement callback is missing. Compare the bank statement now or pause at this checkpoint.",
                  "The checkpoint is saved on the server. You can refresh before resuming.",
                  match
                    ? "Reference and amount match. Repair the ledger status without resending the payout."
                    : record.status === "RETURNED"
                      ? "Payment returned. Verify beneficiary details."
                      : "Amount mismatch. Reconciliation blocked.",
                  "Ledger status repaired. No second payout issued.",
                  "Handed to payment operations. No funds moved.",
                ][s]
              }
            </p>
            {busy ? (
              <div role="status">{busy}</div>
            ) : failure ? (
              <>
                <p role="alert">{failure}</p>
                <button onClick={() => go()}>Reload cases</button>
              </>
            ) : (
              <>
                {s === 0 && <button onClick={() => go(1)}>Investigate</button>}
                {s === 1 && (
                  <>
                    <button onClick={() => go(3)}>Check statement</button>
                    <button className="quiet" onClick={() => go(2)}>
                      Pause case
                    </button>
                  </>
                )}
                {s === 2 && (
                  <button onClick={() => go(3)}>Resume investigation</button>
                )}
                {s === 3 && (
                  <>
                    {match && (
                      <button onClick={() => go(4)}>
                        Approve reconciliation
                      </button>
                    )}
                    <button
                      className={match ? "quiet" : ""}
                      onClick={() => go(5)}
                    >
                      Escalate
                    </button>
                  </>
                )}
                {s >= 4 && (
                  <button className="quiet" onClick={() => go(0)}>
                    Reset case
                  </button>
                )}
              </>
            )}
          </section>
          <p className="hint">
            Synthetic transfers · Records expire after 24 hours of inactivity.
            Only an operator can close a case.
          </p>
        </main>
        <aside>
          <h2>
            Case activity <small>UTC</small>
          </h2>
          <ol>
            {[...log].reverse().map((l, j) => (
              <li key={j}>
                <time>{l.time.slice(11, 19)}</time>
                {l.label}
              </li>
            ))}
            <li>Driver reported a missing payout</li>
          </ol>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const note = notes[c.id]?.trim();
              if (note) {
                saveLocal([
                  ...(local[c.id] || []),
                  {
                    time: new Date().toISOString(),
                    label: "Private · " + note,
                  },
                ]);
                save({ ...notes, [c.id]: "" });
              }
            }}
          >
            <label>
              Private note
              <textarea
                maxLength={500}
                placeholder="Write a note for this device…"
                value={notes[c.id] || ""}
                onChange={(e) => save({ ...notes, [c.id]: e.target.value })}
              />
            </label>
            <button disabled={!notes[c.id]?.trim()}>Add note</button>
          </form>
          <p className="hint">
            Notes stay on this device. Resetting a case clears its history and
            notes.
          </p>
        </aside>
      </div>
    </div>
  );
}
