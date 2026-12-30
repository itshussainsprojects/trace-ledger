# Trace Ledger

[Open the interactive investigation](https://vladislav77777.github.io/trace-ledger/) · [Java reconciliation rule](tools/fin/Reconcile.java) · [Temporal agent goal](goals/finance.py)

A driver sees a wallet debit, but the payout still looks pending. Should an operator repair the status or escalate the case?

![Operator reviewing the Lisbon payout after recovery](preview.png)

## Resume an investigation

1. Open Lisbon and select **Investigate**. The ledger contains a €1,284.50 debit.
2. Select **Pause case**, refresh the page, then **Resume investigation**.
3. Compare the bank reference and amount. Approve a sandbox status repair or escalate.
4. Try Porto and Berlin. An amount mismatch and a returned transfer both prevent approval.

## Live sandbox

GitHub Pages serves the React desk. Its [FastAPI service](demo/server.py) stores case versions, checkpoints and activity in SQLite. Java compares the bank statement and the wallet entry. Qwen 2.5 1.5B selects a read-only check, receives its result and suggests a follow-up. The server independently verifies each transition and blocks approval for mismatched or returned payments.

Cases use synthetic data. No bank is connected. Private notes stay in this browser. The browser holds a random session token. Sessions expire 24 hours after the last write and older records can be evicted at capacity.

## Optional Temporal chat

This project adapts [Temporal AI Agent at 215d555](https://github.com/temporal-community/temporal-ai-agent/tree/215d55570b45c00199959c0ec7635e6edc5f89e5). See the [original setup](UPSTREAM.md) and [license](LICENSE).

Copy `.env.example` to `.env`, configure your model and credentials, keep `AGENT_GOAL=goal_trace_payout`, then run `docker compose up --build`. Open the chat at http://localhost:5173 and ask it to trace TR-8042. Use http://localhost:5173/trace for the standalone desk.

The separate Temporal chat invokes the read-only [TracePayout activity handler](tools/fin/trace_payout.py). Java checks integer cents, the reference and the bank status against normalized statement data. The agent explains the result for human review. Temporal uses PostgreSQL for workflow history. The desk and worker share [fixtures](frontend/src/payouts.json), with independent state. No PDF extraction or bank integration is configured.

With JDK 17+ on PATH, run `uv run pytest tests/test_trace_payout.py` from the repository root.

## Run the sandbox API

Install the repository dependencies with `uv sync` and put JDK 17+ on PATH. The hosted sandbox precompiles `tools/fin/Reconcile.java` with JDK 21. Local runs can use source-file mode. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run uvicorn demo.server:app --host 127.0.0.1 --port 19302
```

Set the base URL in [the client](frontend/src/pages/ledger.js) to `http://127.0.0.1:19302/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

## Rebuild the frontend

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
