import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
import {
  ArrowLeftRight,
  ListFilter,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Search,
  Wallet,
  Landmark,
  CircleHelp,
  SlidersHorizontal,
  Check,
  X,
  BookOpen,
  ClipboardCopy,
  Activity,
} from "lucide-react";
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
      cases.findIndex(
        (x) => x.id === (localStorage.getItem("trace-selected") || "TR-8039"),
      ),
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
  const [events, receive] = useState([]);
  const [running, monitor] = useState(false);
  const [focus, inspect] = useState("");
  async function go(stage) {
    monitor(stage === 3);
    receive([]);
    inspect("");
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
        stage === 3
          ? (event) => receive((previous) => [...previous, event])
          : undefined,
      );
      set(snapshot);
      if (stage === 0) {
        saveLocal([]);
        filterEvidence(false);
      }
    } catch (e) {
      fail(e.message);
    } finally {
      monitor(false);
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
  const [sort, order] = useState("Newest");
  const [bucket, group] = useState("All values");
  const visible = cases
    .filter((x) => {
      const done = data[x.id]?.stage >= 4;
      return (
        (filter === "All" || (filter === "Closed") === done) &&
        (bucket === "All values" ||
          (bucket === "€2,000+"
            ? x.amount >= 200000
            : bucket === "In progress"
              ? data[x.id]?.stage > 0 && data[x.id]?.stage < 4
              : x.amount < 200000)) &&
        [x.city, x.id, data[x.id]?.ref]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort((a, b) =>
      sort === "Largest"
        ? b.amount - a.amount
        : sort === "Oldest"
          ? a.id.localeCompare(b.id)
          : b.id.localeCompare(a.id),
    );
  const status = (n) => <span className={"status s" + n}>{stages[n]}</span>;

  const [detail, open] = useState(null),
    [panel, setPanel] = useState(0),
    [mobile, setMobile] = useState(window.innerWidth < 1090),
    [copied, copy] = useState(false);
  const [seconds, tick] = useState(0);
  useEffect(() => {
    tick(0);
    if (!busy) return;
    const interval = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(interval);
  }, [busy]);

  function selectCase(x) {
    if (!x || busy) return;
    inspect("");
    receive([]);
    setQueue(false);
    pick(cases.indexOf(x));
    localStorage.setItem("trace-selected", x.id);
    filterEvidence(false);
    setPanel(0);
    copy(false);
    fail("");
  }
  function move(n) {
    selectCase(
      visible[
        visible.includes(c)
          ? (visible.indexOf(c) + n + visible.length) % visible.length
          : n === 1
            ? 0
            : visible.length - 1
      ],
    );
  }
  useEffect(() => {
    function key(e) {
      if (
        detail !== null ||
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        setQueue(true);
        requestAnimationFrame(() =>
          document.querySelector(".trace input")?.focus(),
        );
      }
      if (e.key === "j" || e.key === "k") move(e.key === "j" ? 1 : -1);
    }
    function resize() {
      setMobile(innerWidth < 1090);
    }
    window.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
    };
  });
  const sources = [
    {
      title: "Driver wallet",
      value: s ? euro(record.amount) : "Reported",
      ref: record.ref,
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
      text:
        s >= 3
          ? "The bank lists this transfer as " +
            record.status.toLowerCase() +
            "."
          : "Check the statement to retrieve the amount, payment reference and settlement status.",
    },
  ];
  const source = sources[detail];
  const read = s >= 3,
    delta = record.paid - record.amount;
  const lines = [
    ["Reference", record.ref, record.receipt, record.ref === record.receipt],
    ["Amount", euro(record.amount || c.amount), euro(record.paid), !delta],
    ["Status", "DEBITED", record.status, record.status === "SETTLED"],
  ];
  const [queue, setQueue] = useState(false);
  useEffect(() => {
    const list = document.querySelector(".trace .ledger");
    const row = list?.querySelector("[aria-pressed=true]");
    if (!list) return;
    if (!row) list.scrollTop = 0;
    else if (
      row.offsetTop < list.scrollTop ||
      row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight
    )
      list.scrollTop = Math.max(0, row.offsetTop - list.clientHeight / 3);
  }, [i, query, filter, sort, bucket, queue]);
  const latest = events.at(-1);
  const messages =
    agent?.steps || events.flatMap((event) => (event.step ? [event.step] : []));
  const active = running ? latest?.active : null;
  const team = ["Ledger", "Bank", "Case lead"];
  const work = (
    <section>
      <div className="caseHead">
        <div>
          <small>Driver wallet　/　EUR</small>
          <h1>Missing payout</h1>
        </div>
        {status(s)}
      </div>
      <div className="map" key={c.id}>
        <svg
          className="rail"
          viewBox="0 0 600 140"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {[0, 1].map((n) => (
            <g
              key={n}
              transform={"translate(" + n * 300 + " 0)"}
              className={
                (n === 0 && s) || (read && match)
                  ? "found"
                  : read
                    ? "broken"
                    : n === 0 || s === 1
                      ? "next"
                      : ""
              }
            >
              {[-60, -40, -20, 0, 20, 40, 60].map((h) => (
                <path
                  key={h}
                  d={
                    "M0 70 C105 70 95 " +
                    (70 + h) +
                    " 150 " +
                    (70 + h) +
                    " S195 70 300 70"
                  }
                  opacity={h === 0 ? 1 : 0.24}
                  strokeDasharray={h === 0 ? "6 5" : undefined}
                />
              ))}
              <path className="pulse" d="M0 70H300" />
            </g>
          ))}
        </svg>
        {[Wallet, ArrowLeftRight, Landmark].map((Icon, n) => (
          <button
            key={n}
            onClick={() => open(n)}
            className={
              n === 0
                ? s
                  ? "found"
                  : "next"
                : read
                  ? match
                    ? "found"
                    : "broken"
                  : n === 1 && s
                    ? "next"
                    : ""
            }
          >
            <span className="node">
              <Icon />
            </span>
            <span>
              {n === 0 && !s
                ? "Driver report"
                : n === 1 && read && delta
                  ? "SEPA variance"
                  : sources[n].title}
            </span>
            <strong>
              {n === 0
                ? euro(c.amount)
                : n === 1
                  ? read && delta
                    ? euro(delta)
                    : sources[n].value
                  : read
                    ? euro(record.paid)
                    : "Pending"}
            </strong>
          </button>
        ))}
      </div>
      <div className="decision">
        <span>
          {read
            ? match
              ? "All checks passed"
              : delta
                ? "Bank variance  " + (delta > 0 ? "+" : "") + euro(delta)
                : record.status === "RETURNED"
                  ? "Payment returned"
                  : "Reference mismatch"
            : s === 2
              ? "Paused · debit saved"
              : s
                ? "Debit found · bank check pending"
                : "Check the wallet for a debit"}
        </span>
        {!busy && (
          <>
            {s === 1 && (
              <button className="outline" onClick={() => go(2)}>
                Pause
              </button>
            )}
            <button
              className={s > 3 ? "outline" : "primary"}
              onClick={() =>
                s > 3 ? open("reset") : go(!s ? 1 : s < 3 ? 3 : match ? 4 : 5)
              }
            >
              {
                [
                  "Investigate",
                  "Check statement",
                  "Resume check",
                  match ? "Reconcile" : "Escalate",
                  "Reset case",
                  "Reset case",
                ][s]
              }{" "}
              <ArrowRight />
            </button>
          </>
        )}
      </div>
      {busy && !running && (
        <p role="status">
          {busy} {seconds}s
        </p>
      )}
      {failure && (
        <p role="alert">
          {failure} <button onClick={() => go()}>Reload</button>
        </p>
      )}
      {!s && !busy && (
        <div className="context">
          <b>Other reports in {c.city}</b>
          {cases
            .filter((x) => x.city === c.city && x !== c)
            .map((x) => (
              <button key={x.id} onClick={() => selectCase(x)}>
                <code>{x.id}</code>
                {status(data[x.id]?.stage || 0)}
                <span className="push">{euro(x.amount)}</span>
                <ArrowRight />
              </button>
            ))}
        </div>
      )}
      {(running || agent || (failure && events.length > 0)) && (
        <div className="agents">
          <div className="teamTitle">
            <b>
              <Activity />
              Investigation team
            </b>
            <small>
              {running
                ? seconds + "s · Live"
                : agent
                  ? agent.model + " · " + agent.seconds + "s"
                  : "Paused"}
            </small>
          </div>
          {(running || messages[0]?.sender) && (
            <div className="path">
              {team.map((name, n) => {
                const step = messages.find((item) => item.sender === name);
                return (
                  <button
                    key={name}
                    onClick={() => inspect(focus === name ? "" : name)}
                    aria-pressed={focus === name}
                    className={step ? "done" : active === name ? "working" : ""}
                  >
                    <span>{step ? <Check /> : n + 1}</span>
                    {name}
                  </button>
                );
              })}
            </div>
          )}
          <div aria-live="polite">
            {messages.map((item, k) =>
              focus &&
              item.sender !== focus &&
              item.recipient !== focus ? null : (
                <details open={!!focus || item.kind === "agent"} key={k}>
                  <summary>
                    {item.sender
                      ? item.sender + " → " + item.recipient
                      : item.tool}{" "}
                    <small>
                      {item.seconds != null
                        ? item.seconds + "s"
                        : item.kind === "rule"
                          ? "Rule"
                          : ""}
                    </small>
                  </summary>
                  <div>
                    {item.tool !== item.finding && (
                      <strong>{item.tool} · </strong>
                    )}
                    {item.finding}
                  </div>
                </details>
              ),
            )}
            {running && (
              <p role="status">
                {active ? active + " · " + latest.task : "Checking statement…"}
              </p>
            )}
          </div>
          {agent && (
            <p>
              <b>{agent.finding}</b>
              {agent.advice}
            </p>
          )}
        </div>
      )}

      {read && (
        <details className="checks">
          <summary>
            Compare records{" "}
            <span>{lines.filter((l) => l[3]).length} of 3 checks passed</span>
          </summary>
          <div className="tools">
            <b>
              <BookOpen />
              Wallet / Bank
            </b>
            <button
              className="push"
              aria-pressed={differences}
              onClick={() => filterEvidence(!differences)}
            >
              <SlidersHorizontal />
              Differences only
            </button>
          </div>
          {lines.map(([field, a, b, ok], k) =>
            differences && ok ? null : (
              <div key={field} className={"line " + (read && !ok ? "bad" : "")}>
                <span>
                  {field}
                  <code>{s ? a : k === 1 ? a : "—"}</code>
                </span>
                <i>{read ? ok ? <Check /> : <X /> : "·"}</i>
                <span>
                  {field}
                  <code>{read ? b : "—"}</code>
                </span>
              </div>
            ),
          )}
          {differences && lines.every((l) => l[3]) && (
            <p>All three checks passed.</p>
          )}
        </details>
      )}
    </section>
  );
  const history = (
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
                  onChange={(e) => save({ ...notes, [c.id]: e.target.value })}
                />
              </label>
              <button disabled={!notes[c.id]?.trim()}>Add note</button>
            </form>
            <p className="hint">
              Notes stay on this device. Resetting a case clears its history and
              notes.
            </p>

            {[...(local[c.id] || [])].reverse().map((item) => (
              <p key={item.time}>{item.label.slice(10)}</p>
            ))}
          </TabPanel>
        </TabPanels>
      </TabGroup>
    </aside>
  );
  return (
    <div className="trace">
      <header>
        <div className="brand">
          <svg viewBox="0 0 28 28" fill="currentColor">
            <path d="M1 4h26l-6 6H1zm0 9h17l-6 6H1zm0 9h9l-5 5H1z" />
          </svg>
          Trace Ledger
        </div>

        <span>Payments　 /　 SEPA</span>
        <a
          className="push"
          href="https://github.com/vladislav77777/trace-ledger"
        >
          Source ↗
        </a>
        <button onClick={() => open("help")}>
          <CircleHelp />
          Guide
        </button>
      </header>
      <main>
        <div className="inbox" hidden={mobile && !queue}>
          <h2>Investigations</h2>
          <nav>
            {["All", "Open", "Closed"].map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => select(f)}
              >
                {f}{" "}
                <small>
                  {
                    cases.filter(
                      (x) =>
                        f === "All" ||
                        data[x.id]?.stage >= 4 === (f === "Closed"),
                    ).length
                  }
                </small>
              </button>
            ))}
            <label className="push">
              <Search />
              <input
                type="search"
                aria-label="Search cases"
                placeholder="Find ID or city"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <kbd>/</kbd>
            </label>
          </nav>
          <div className="refine">
            <select
              aria-label="Case filter"
              value={bucket}
              onChange={(e) => group(e.target.value)}
            >
              {["All values", "€2,000+", "Under €2,000", "In progress"].map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
            <select
              aria-label="Sort cases"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              {["Newest", "Oldest", "Largest"].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <div className="subtotal">
            <span>{visible.length} cases</span>
            <code>{euro(visible.reduce((sum, x) => sum + x.amount, 0))}</code>
          </div>
          <div className="ledger">
            {visible.map((x) => {
              const r = data[x.id];
              return (
                <button
                  key={x.id}
                  className="ticket"
                  aria-pressed={x === c}
                  disabled={!!busy}
                  onClick={() => selectCase(x)}
                >
                  <b>{x.city}</b>
                  <code>{euro(x.amount)}</code>
                  <small>{x.id}</small>
                  {status(r?.stage || 0)}
                </button>
              );
            })}
            {!visible.length && <p>No matching cases.</p>}
          </div>
        </div>
        <div className="desk">
          <div className="bar">
            {mobile && (
              <button aria-expanded={queue} onClick={() => setQueue(!queue)}>
                <ListFilter />
                Cases
              </button>
            )}
            <button
              title="Previous (K)"
              aria-label="Previous"
              onClick={() => move(-1)}
            >
              <ChevronUp />
            </button>
            <button title="Next (J)" aria-label="Next" onClick={() => move(1)}>
              <ChevronDown />
            </button>
            <b>
              {c.city} / {c.id}
            </b>
            <button
              aria-label="Copy ID"
              onClick={async () => {
                await navigator.clipboard.writeText(c.id);
                copy(true);
              }}
            >
              {copied ? <Check /> : <ClipboardCopy />}
            </button>
            <small className="push">J / K　 Switch case</small>
          </div>
          {mobile ? (
            <>
              {work}
              {history}
            </>
          ) : (
            <PanelGroup direction="horizontal" autoSaveId="trace-map">
              <Panel defaultSize={71} minSize={66}>
                {work}
              </Panel>
              <PanelResizeHandle className="handle" />
              <Panel minSize={24}>{history}</Panel>
            </PanelGroup>
          )}
        </div>
      </main>
      <footer>
        SEPA　 /　 EUR <span className="push">Sandbox · No funds move</span>
      </footer>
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
                Select a case in the queue. Investigate the wallet debit, then
                check the bank statement. You can pause after the debit and
                resume after a refresh.
              </p>
              <p>
                Select a source on the route to inspect it. Porto has a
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
