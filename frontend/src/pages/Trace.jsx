import { request } from "./ledger";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Tab,
  TabGroup,
  TabList,
  TabPanels,
  TabPanel,
} from "@headlessui/react";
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

  const [detail, open] = useState(null),
    [panel, setPanel] = useState(0),
    [mobile, setMobile] = useState(false),
    [copied, copy] = useState(false);
  const [seconds, tick] = useState(0);
  useEffect(() => {
    tick(0);
    if (!busy) return;
    const interval = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(interval);
  }, [busy]);
  useEffect(() => {
    function key(e) {
      if (
        e.key === "/" &&
        !detail &&
        !/INPUT|TEXTAREA/.test(e.target.tagName)
      ) {
        e.preventDefault();
        if (innerWidth <= 800) setMobile(true);
        requestAnimationFrame(() =>
          document
            .querySelector(
              innerWidth <= 800 ? ".mobileq input" : ".trace nav input",
            )
            ?.focus(),
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [detail]);
  const queue = (
    <>
      <div className="brand">
        <svg viewBox="0 0 28 28" fill="currentColor">
          <path d="M1 4h26l-6 6H1zm0 9h17l-6 6H1zm0 9h9l-5 5H1z" />
        </svg>
        Trace Ledger
      </div>
      <div className="qtitle">
        Investigations <span>{visible.length}</span>
      </div>
      <input
        type="search"
        aria-label="Search cases"
        placeholder="Find case or city     /"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="tabs">
        {["All", "Open", "Closed"].map((x) => (
          <button key={x} aria-pressed={x === filter} onClick={() => select(x)}>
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
              setPanel(0);
              setMobile(false);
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

      <div className="qfoot">
        <span>Sandbox · SEPA</span>
        <a href="https://github.com/vladislav77777/trace-ledger">GitHub ↗</a>
      </div>
    </>
  );
  const sources = [
    {
      title: "Driver wallet",
      value: s ? euro(record.amount) : "Reported",
      ref: record.ref,
      icon: "M3 7l14-4v4M3 7h17v14H3zM20 11h-7v6h7M16 14h.1",
      text: s
        ? "The ledger shows a debit for this transfer."
        : "A driver reported a debit. Investigate to retrieve the wallet entry.",
    },
    {
      title: "SEPA transfer",
      value:
        s >= 3
          ? match
            ? "Matched"
            : "Exception"
          : s === 2
            ? "Paused"
            : s
              ? "In review"
              : "Unverified",
      ref: c.id,
      icon: "M3 8h17l-4-4M21 16H4l4 4",
      text:
        s >= 3
          ? "The reconciliation rule checks the reference, amount and settlement status."
          : "A missing callback can leave the wallet and the bank out of sync. The statement is the next source of evidence.",
    },
    {
      title: "Bank statement",
      value:
        s >= 3
          ? record.status === "RETURNED"
            ? "Returned"
            : euro(record.paid)
          : "Not checked",
      ref: record.receipt,
      icon: "M2 9l10-6 10 6H2zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20",
      text:
        s >= 3
          ? "The bank lists this transfer as " +
            record.status.toLowerCase() +
            "."
          : "Check the statement to retrieve the amount, payment reference and settlement status.",
    },
  ];
  const source = typeof detail === "number" ? sources[detail] : null;
  return (
    <div className="trace">
      <nav aria-label="Case queue">{queue}</nav>
      <div className="surface">
        <header>
          <button className="menu" onClick={() => setMobile(true)}>
            ☰ Cases
          </button>
          <span>Payments　 /　 Investigations　 /　</span>
          <button
            className="copy"
            aria-label="Copy transfer ID"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(c.id);
                copy(true);
                setTimeout(() => copy(false), 1500);
              } catch {
                open(1);
              }
            }}
          >
            {copied ? "Copied" : c.id}
            <Icon d="M9 9h11v12H9zM15 6V3H4v12h2" />
          </button>
          <button className="outline" onClick={() => open("help")}>
            Case guide
          </button>
        </header>
        <main>
          <article key={c.id}>
            <div className="top">
              <div>
                <p>{c.city} · Missing driver payout</p>
                <h1>
                  {euro(c.amount)} <small>EUR</small>
                </h1>
              </div>
              {s === 3 && !match ? (
                <span className="status s5">Exception</span>
              ) : (
                status(s)
              )}
            </div>
            <div className={s >= 3 && !match ? "flow mismatch" : "flow"}>
              {sources.map((x, j) => (
                <React.Fragment key={x.title}>
                  {j > 0 && (
                    <div
                      className={
                        "wire " +
                        ((j === 1 ? s > 0 : s >= 3) ? "clear" : "") +
                        (busy ? " moving" : "")
                      }
                    >
                      <i />
                    </div>
                  )}
                  <button
                    onClick={() => open(j)}
                    className={
                      (j === 0 ? s : j === 1 ? s > 0 : s >= 3) ? "read" : ""
                    }
                  >
                    <span>
                      <Icon d={x.icon} />
                    </span>
                    <b>{x.title}</b>
                    <small>{x.value}</small>
                  </button>
                </React.Fragment>
              ))}
            </div>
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

              <div className="actions">
                {busy ? (
                  <div role="status">
                    <i className="spinner" />
                    {busy} {seconds > 0 && seconds + "s"}
                  </div>
                ) : failure ? (
                  <>
                    <p role="alert">{failure}</p>
                    <button onClick={() => go()}>Reload cases</button>
                  </>
                ) : (
                  <>
                    {s === 0 && (
                      <button onClick={() => go(1)}>Investigate</button>
                    )}
                    {s === 1 && (
                      <>
                        <button onClick={() => go(3)}>Check statement</button>
                        <button className="quiet" onClick={() => go(2)}>
                          Pause case
                        </button>
                      </>
                    )}
                    {s === 2 && (
                      <button onClick={() => go(3)}>
                        Resume investigation
                      </button>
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
                      <button className="quiet" onClick={() => open("reset")}>
                        Reset case
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>
            {!s && (
              <div className="intake">
                <h2>Case file</h2>
                <dl>
                  <dt>Transfer ID</dt>
                  <dd>{c.id}</dd>
                  <dt>Payment rail</dt>
                  <dd>SEPA · EUR</dd>
                  <dt>Reported issue</dt>
                  <dd>Missing credit</dd>
                </dl>
                <button onClick={() => open(0)}>View wallet details →</button>
              </div>
            )}
            {s > 0 && (
              <>
                <div className="compare">
                  <h2>Reconciliation</h2>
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
                              ((
                                field === "Status" ? b === "Returned" : a !== b
                              ) ? (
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
              </>
            )}
            {agent && (
              <section className="result">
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
          </article>
          <aside>
            <TabGroup selectedIndex={panel} onChange={setPanel}>
              <TabList>
                <Tab>Activity</Tab>
                <Tab>Notes ({local[c.id]?.length || 0})</Tab>
              </TabList>
              <TabPanels>
                <TabPanel>
                  <ol>
                    {[...log].reverse().map((l, j) => (
                      <li key={j}>
                        <time>{l.time.slice(11, 19)} UTC</time>
                        {l.label}
                      </li>
                    ))}
                    <li>Driver reported a missing payout</li>
                  </ol>
                  <button className="outline" onClick={() => setPanel(1)}>
                    ＋ Add note
                  </button>
                  {record.log?.length > 0 && (
                    <a
                      className="export"
                      download={c.id + ".json"}
                      href={
                        "data:application/json;charset=utf-8," +
                        encodeURIComponent(
                          JSON.stringify({ caseId: c.id, ...record }, null, 2),
                        )
                      }
                    >
                      Export case JSON ↓
                    </a>
                  )}
                </TabPanel>
                <TabPanel>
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
                        setPanel(0);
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
                        onChange={(e) =>
                          save({ ...notes, [c.id]: e.target.value })
                        }
                      />
                    </label>
                    <button disabled={!notes[c.id]?.trim()}>Add note</button>
                  </form>
                  <p className="hint">
                    Notes stay on this device. Resetting a case clears its
                    history and notes.
                  </p>

                  {[...(local[c.id] || [])].reverse().map((item) => (
                    <p key={item.time}>{item.label.slice(10)}</p>
                  ))}
                </TabPanel>
              </TabPanels>
            </TabGroup>
          </aside>
        </main>
      </div>
      <Dialog open={mobile} onClose={setMobile} className="trace-modal">
        <DialogPanel className="mobileq">
          <button aria-label="Close cases" onClick={() => setMobile(false)}>
            ×
          </button>
          {queue}
        </DialogPanel>
      </Dialog>
      <Dialog
        open={detail !== null}
        onClose={() => open(null)}
        className="trace-modal"
      >
        <DialogPanel transition className="sheet">
          <button className="x" aria-label="Close" onClick={() => open(null)}>
            ×
          </button>
          <DialogTitle>
            {source?.title ||
              (detail === "reset"
                ? "Reset " + c.id + "?"
                : "Investigate a payout")}
          </DialogTitle>
          {source ? (
            <>
              <p>{source.text}</p>
              <dl>
                <dt>Transfer ID</dt>
                <dd>{c.id}</dd>
                <dt>Market</dt>
                <dd>{c.city}</dd>
                <dt>Reported</dt>
                <dd>{euro(c.amount)}</dd>
                <dt>{detail === 1 ? "Comparison" : "Reference"}</dt>
                <dd>{detail === 1 ? source.value : source.ref || "Pending"}</dd>
                {detail === 2 && s >= 3 && (
                  <>
                    <dt>Statement amount</dt>
                    <dd>{euro(record.paid)}</dd>
                  </>
                )}
              </dl>
            </>
          ) : detail === "reset" ? (
            <>
              <p>
                This clears the case history on the server and removes private
                notes from this device.
              </p>
              <button
                className="primary"
                onClick={() => {
                  open(null);
                  go(0);
                }}
              >
                Clear case history
              </button>
            </>
          ) : (
            <>
              <p>
                Start with Lisbon. Investigate the wallet debit, then check the
                bank statement. You can pause after the debit and resume after a
                refresh.
              </p>
              <p>
                Select a source on the diagram to inspect it. Porto has a
                different amount and Berlin has a returned transfer.
              </p>
              <p>
                The server checks all three fields before allowing
                reconciliation. Qwen suggests a follow-up. No money moves.
              </p>
              <p>
                Cases expire 24 hours after the last update. Press / to find a
                case.
              </p>
            </>
          )}
        </DialogPanel>
      </Dialog>
    </div>
  );
}
function Icon({ d }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}
