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
  const [i, pick] = useState(0);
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
        log: stage
          ? [...log, { time: new Date().toISOString().slice(11, 19), label }]
          : [],
      },
    };
    localStorage.setItem("trace-v1", JSON.stringify(next));
    set(next);
  }
  return (
    <div className="ops">
      <header>
        <b>
          <i />
          Trace Ledger
        </b>
        <span>Finance operations</span>
        <a href="https://github.com/vladislav77777/trace-ledger">GitHub ↗</a>
      </header>
      <main>
        <small>01 / PAYOUT OPERATIONS　 ·　 SIMULATION</small>
        <h1>Missing transfers</h1>
        <p>
          Trace a driver payout from the wallet ledger to the bank statement.
        </p>
        <div className="grid">
          <aside>
            <small>CASE QUEUE　/　03</small>
            {cases.map((x, j) => (
              <button
                key={x.id}
                className={j === i ? "active" : ""}
                onClick={() => pick(j)}
              >
                <strong>
                  {x.city}
                  <em>{euro(x.amount)}</em>
                </strong>
                {x.id}　·　{stages[data[x.id]?.stage || 0]}
              </button>
            ))}
            <p>
              Demo tip
              <br />
              Interrupt the worker after the ledger read. Reload this page and
              resume the case.
            </p>
          </aside>
          <section>
            <article>
              <small>
                {c.id}　/　{c.city.toUpperCase()}
              </small>
              <h2>
                {euro(c.amount)} <mark>{stages[s]}</mark>
              </h2>
              <div className="flow">
                {["Wallet", "Ledger", "Bank", "Decision"].map((x, j) => (
                  <div key={x} className={s >= [0, 1, 3, 4][j] ? "lit" : ""}>
                    <i />
                    {x}
                  </div>
                ))}
              </div>
              <div className="pair">
                <div>
                  <small>WALLET LEDGER</small>
                  <strong>{s ? c.ref : "Awaiting lookup"}</strong>
                  {s ? euro(c.amount) + " debited" : "Driver reports a debit"}
                </div>
                <div>
                  <small>BANK STATEMENT</small>
                  <strong>{s >= 3 ? c.receipt : "Pending"}</strong>
                  {s >= 3 ? euro(c.paid) + " · " + c.status : "No evidence yet"}
                </div>
              </div>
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
                <button className="quiet" onClick={() => go(0)}>
                  Reset case
                </button>
              )}
            </article>
            <article>
              <small>CASE HISTORY　/　UTC</small>
              <strong>Driver reported a missing payout</strong>
              {log.map((l, j) => (
                <div className="line" key={j}>
                  <code>{l.time}</code> {l.label}
                </div>
              ))}
            </article>
          </section>
        </div>
        <footer>
          Vladislav Grigorev　 /　 Synthetic data · Local browser history
        </footer>
      </main>
    </div>
  );
}
