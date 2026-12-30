# Trace Ledger

[Open the interactive investigation](https://vladislav77777.github.io/trace-ledger/) · [Java reconciliation rule](tools/fin/Reconcile.java) · [Temporal agent goal](goals/finance.py)

A driver sees a wallet debit, but the payout still looks pending. Should an operator repair the status or escalate the case?

![Operator reviewing the Lisbon payout after recovery](preview.png)

## Try a failure

1. Open Lisbon and select **Investigate**. The ledger contains a €1,284.50 debit.
2. Select **Simulate crash**, refresh the page, then **Resume worker**.
3. Compare the bank reference and amount. Approve a local status repair or escalate.
4. Try Porto and Berlin. An amount mismatch and a returned transfer both prevent approval.

The React desk at `/trace` simulates checkpoints and keeps its case history in local storage. Search the queue by city or transfer ID and add internal notes to the activity log. Reset a completed case to clear its history. It never issues payments. The browser does not call an LLM or a live bank.

## Run the agent separately

This project adapts [Temporal AI Agent at 215d555](https://github.com/temporal-community/temporal-ai-agent/tree/215d55570b45c00199959c0ec7635e6edc5f89e5). See the [original setup](UPSTREAM.md) and [license](LICENSE).

Copy `.env.example` to `.env`, configure your model and credentials, keep `AGENT_GOAL=goal_trace_payout`, then run `docker compose up --build`. Open the chat at http://localhost:5173 and ask it to trace TR-8042. Use http://localhost:5173/trace for the standalone desk.

The Python agent invokes the read-only [TracePayout activity handler](tools/fin/trace_payout.py). Java checks integer cents, the reference and the bank status against normalized statement data. The agent explains the result for human review. Temporal uses PostgreSQL for workflow history. The desk and worker share [fixtures](frontend/src/payouts.json), with independent state. No PDF extraction or bank integration is configured.

With JDK 17+ on PATH, run `uv run pytest tests/test_trace_payout.py` from the repository root.

## Rebuild the static demo

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Open `docs/index.html` or serve `docs/` over HTTP. The bundle is checked in for GitHub Pages. The preview runs locally in the browser with synthetic records and no API keys.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
