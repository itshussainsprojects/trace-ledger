# Trace Ledger

A driver reports that €765 went out of their wallet and never reached their bank account. You look up the transfer and the bank says it settled. Can you close the case?

[Open Trace Ledger](https://vladislav77777.github.io/trace-ledger/) and select **Porto**. Click **Investigate**, then **Check statement**. The reference is the same in both systems, but the bank settled €756. Select **Only exceptions** to see the €9 difference. The case has to go to payment operations.

[![Porto transfer showing a €765 wallet debit and a €756 bank entry](preview.png)](https://vladislav77777.github.io/trace-ledger/)

I built this example around a problem with retrying payments. If the bank has already paid the driver and the callback went missing, sending the money again could pay them twice. The operator needs a way to repair the record without initiating another transfer.

## What happens when you investigate?

The three cases come from [a small JSON file](frontend/src/payouts.json). Click the wallet, transfer or bank icon to inspect the corresponding record.

| Transfer | What the bank reports | What you can do |
| --- | --- | --- |
| Lisbon · TR-8042 | Settled for the full €1,284.50 | Reconcile the record or escalate |
| Porto · TR-8039 | Settled for €9 less than the debit | Escalate |
| Berlin · TR-8011 | Returned, even though the amounts match | Escalate |

The [React client](frontend/src/pages/Trace.jsx) sends the transfer ID, requested stage and last known case version to [FastAPI](demo/server.py). The server checks the transition and looks up the debit. Try **Pause case** after the first lookup, refresh the page, then resume. The checkpoint lives in SQLite. An update from a stale browser tab gets an HTTP 409.

The statement check calls [Reconcile.java](tools/fin/Reconcile.java) through the same [Python handler](tools/fin/trace_payout.py) used by the Temporal example. Reconciliation requires a matching reference, matching amounts in cents and a settled payment.

### Where does the model come in?

Qwen 2.5 1.5B gets a short description of the discrepancy and chooses a check. The server runs that check against the statement, then asks the model for a follow-up based on the result. The interface shows the finding and the suggestion separately. Only the operator can close a case. The API checks the Java result before allowing reconciliation.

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
