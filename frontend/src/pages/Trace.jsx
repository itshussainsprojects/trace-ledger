import React, { useState } from "react";
import cases from "../payouts.json";
import "./trace.css";
const euro = (n) =>
  (n / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" });
const stages = [
  "Reported",
  "Ledger read",
  "Interrupted",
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
  const [data, set] = useState(() =>
    JSON.parse(localStorage.getItem("trace-v1") || "{}"),
  );
  const c = cases[i],
    s = data[c.id]?.stage || 0,
    log = data[c.id]?.log || [];
  const match =
    c.amount === c.paid && c.ref === c.receipt && c.status === "SETTLED";
  function go(stage, label) {
    const next = {
      ...data,
      [c.id]: {
        stage,
        log:
          stage || label
            ? [...log, { time: new Date().toISOString().slice(11, 19), label }]
            : [],
      },
    };
    localStorage.setItem("trace-v1", JSON.stringify(next));
    set(next);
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
        <small>Sandbox</small>
        <strong>VG</strong>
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
                aria-current={x.id === c.id}
                onClick={() => {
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
          <h1>Missing driver payout</h1>
          <div className="facts">
            {[
              ["Reported amount", euro(c.amount)],
              ["Market", c.city],
              ["Payment rail", "SEPA"],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </div>
          <section className={"decision d" + s} aria-live="polite">
            <h2>
              {
                [
                  "Verify the debit",
                  "Trace the settlement",
                  "Worker interrupted",
                  match ? "Settlement confirmed" : "Manual review required",
                  "Reconciled",
                  "Escalated to operations",
                ][s]
              }
            </h2>
            <p aria-live="polite">
              {
                [
                  "The driver hasn’t received the payout. Check the debit before requesting a bank trace.",
                  "Debit found. The settlement callback is missing. Compare against the bank statement.",
                  "Worker stopped. The ledger checkpoint is safe.",
                  match
                    ? "Reference and amount match a settled payment. Repair the local status without sending money again."
                    : c.status === "RETURNED"
                      ? "The bank returned this transfer. Escalate for beneficiary verification."
                      : "The statement amount differs from the ledger. Escalate for manual review.",
                  "Local status repaired. No second payout issued.",
                  "Handed to payment operations. No funds moved.",
                ][s]
              }
            </p>
            {!s && (
              <button
                onClick={() => go(1, "Ledger debit found · checkpoint saved")}
              >
                Investigate →
              </button>
            )}
            {s === 1 && (
              <>
                <button onClick={() => go(3, "Statement compared")}>
                  Check statement →
                </button>
                <button
                  className="quiet"
                  onClick={() => go(2, "Worker interrupted")}
                >
                  Simulate crash
                </button>
              </>
            )}
            {s === 2 && (
              <button
                onClick={() =>
                  go(3, "Resumed from checkpoint · statement compared")
                }
              >
                Resume worker →
              </button>
            )}
            {s === 3 && (
              <>
                {match && (
                  <button
                    onClick={() => go(4, "Operator approved reconciliation")}
                  >
                    Approve reconciliation
                  </button>
                )}
                <button
                  className={match ? "quiet" : ""}
                  onClick={() => go(5, "Operator escalated case")}
                >
                  Escalate
                </button>
              </>
            )}
            {s >= 4 && (
              <button className="quiet" onClick={() => go(0, null)}>
                Reset case
              </button>
            )}
          </section>
          <h2>Payment evidence</h2>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Wallet ledger</th>
                <th>Bank statement</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Reference", c.ref, c.receipt],
                ["Amount", euro(c.amount), euro(c.paid)],
                [
                  "Status",
                  "Debited",
                  c.status === "SETTLED" ? "Settled" : "Returned",
                ],
              ].map(([field, a, b]) => (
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
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            {s === 0
              ? "Investigation starts with a read-only wallet lookup."
              : s === 1
                ? "To test recovery, simulate a crash and refresh the page."
                : s === 2
                  ? "Reload this page to verify the checkpoint, then resume."
                  : "Statement entries are compared in EUR cents."}
          </p>
        </main>
        <aside>
          <h2>
            Case activity <small>UTC</small>
          </h2>
          <ol>
            {[...log].reverse().map((l, j) => (
              <li key={j}>
                <time>{l.time}</time>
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
                go(s, "VG · " + note);
                save({ ...notes, [c.id]: "" });
              }
            }}
          >
            <label>
              Internal note
              <textarea
                maxLength={500}
                placeholder="Add context for the next operator…"
                value={notes[c.id] || ""}
                onChange={(e) => save({ ...notes, [c.id]: e.target.value })}
              />
            </label>
            <button disabled={!notes[c.id]?.trim()}>Add note</button>
          </form>
          <p className="hint">
            Synthetic cases. Activity stays in this browser. Resetting a case
            clears its history.
          </p>
        </aside>
      </div>
    </div>
  );
}
