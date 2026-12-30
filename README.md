# Trace Ledger

A driver reports that €765 went out of their wallet and never reached their bank account. You look up the transfer and the bank says it settled. Can you close the case?

[Open Trace Ledger](https://vladislav77777.github.io/trace-ledger/) and select **TR-8039** in Porto. Click **Investigate**, then **Check statement**. The reference is the same in both systems, but the bank settled €756. Open **Compare records** and select **Differences only** to see the €9 difference. The case has to go to payment operations.

[![Play Trace Ledger demo · Investigating a €9 payout discrepancy (29 seconds)](docs/video-cover.png)](https://vladislav77777.github.io/trace-ledger/video.html)

[Watch the 29-second walkthrough](https://vladislav77777.github.io/trace-ledger/video.html) · [MP4](https://vladislav77777.github.io/trace-ledger/walkthrough.mp4) · [Screenshot](preview.png)

I built this example around a problem with retrying payments. If the bank has already paid the driver and the callback went missing, sending the money again could pay them twice. The operator needs a way to repair the record without initiating another transfer.

## What happens when you investigate?

The queue contains [60 synthetic reports from 20 cities](frontend/src/payouts.json). Search by transfer ID or city and sort by amount to triage the largest debits. Click the wallet, transfer or bank icon to inspect the corresponding record.

| Transfer | What the bank reports | What you can do |
| --- | --- | --- |
| Lisbon · TR-8042 | Settled for the full €1,284.50 | Reconcile the record or escalate |
| Porto · TR-8039 | Settled for €9 less than the debit | Escalate |
| Madrid · TR-7999 | Correct amount, different bank reference | Escalate |
| Berlin · TR-8011 | Returned, even though the amounts match | Escalate |

The [React client](frontend/src/pages/Trace.jsx) sends the transfer ID, requested stage and last known case version to [FastAPI](demo/server.py). The server checks the transition and looks up the debit. Try **Pause** after the first lookup, refresh the page, then resume. The checkpoint lives in SQLite. An update from a stale browser tab gets an HTTP 409.

The statement check calls [Reconcile.java](tools/fin/Reconcile.java) through the same [Python handler](tools/fin/trace_payout.py) used by the Temporal example. Reconciliation requires a matching reference, matching amounts in cents and a settled payment.

### Where does the model come in?

Three [agents](demo/server.py) share one Qwen 2.5 1.5B instance. Ledger chooses a comparison and sends the result to Bank. Bank receives that evidence and picks a different check. Case lead receives both reports and the Java verdict, then chooses a follow-up from the allowed actions. Java always checks all three fields independently of the model. Only the operator can close the case.

During **Check statement**, the [stream](demo/agents.py) shows the active assignment and each completed handoff. Select a role to filter incoming and outgoing messages. Expand a message to inspect the tool result. The saved case includes the same handoffs, so the review survives a page reload.

The demo uses synthetic transactions. It has no connection to a bank. **Export case JSON** downloads the recorded evidence and activity. Private notes stay in your browser and are excluded from the export. Sessions expire 24 hours after the last write and may be evicted earlier at capacity.

## Running the Temporal example

This project adapts [Temporal AI Agent at 215d555](https://github.com/temporal-community/temporal-ai-agent/tree/215d55570b45c00199959c0ec7635e6edc5f89e5). See the [original setup](UPSTREAM.md) and [license](LICENSE).

Copy `.env.example` to `.env`, configure your model and credentials, keep `AGENT_GOAL=goal_trace_payout`, then run `docker compose up --build`. Open the chat at http://localhost:5173 and ask it to trace TR-8042. Use http://localhost:5173/trace for the standalone desk.

The separate Temporal chat invokes the read-only [TracePayout activity handler](tools/fin/trace_payout.py). Java checks integer cents, the reference and the bank status against normalized statement data. The agent explains the result for human review. Temporal uses PostgreSQL for workflow history. The desk and worker share [fixtures](frontend/src/payouts.json), with independent state. No PDF extraction or bank integration is configured.

With JDK 17+ on PATH, run `uv run pytest tests/test_trace_payout.py` from the repository root.

## Run the sandbox API

The server reads available memory from `/proc/meminfo` on Linux. Install the repository dependencies with `uv sync` and put JDK 17+ on PATH. The hosted sandbox precompiles `tools/fin/Reconcile.java` with JDK 21. Local runs can use source-file mode. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run uvicorn demo.server:app --host 127.0.0.1 --port 19302
```

Set the base URL in [the client](frontend/src/pages/ledger.js) to `http://127.0.0.1:19302/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

## Working on the React frontend

The checked-in Pages bundle uses the hosted API. To rebuild it, use Node 22 and pnpm 11 from the `demo/` directory.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)

### Shared server limits

Each review makes at most three sequential inference calls. The hosted demos share one model slot. Before each call the runtime samples host CPU idle time for half a second and checks available memory. Below 25% idle CPU or 850,000 kB available, the review stops and can be retried. The browser requests a private event stream on the same POST endpoint. Ordinary JSON clients receive the completed result.
