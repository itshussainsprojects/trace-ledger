# ![Trace Ledger — SEPA payout investigations](docs/figures/cover.svg)

**[Open the case queue](https://vladislav77777.github.io/trace-ledger/)** · [Watch demo (29s)](https://vladislav77777.github.io/trace-ledger/video.html) · [Architecture](#architecture) · [Run locally](#run-locally)

A driver in Porto is missing **€765**. The bank says the transfer settled. Would you send it again?

Trace Ledger brings the wallet debit, bank statement and agent findings into one view. The operator decides whether to reconcile the records or escalate the case.

[![Play Trace Ledger demo · Investigating a €9 payout discrepancy (29 seconds)](docs/video-cover.png)](https://vladislav77777.github.io/trace-ledger/video.html)

[Download MP4](https://vladislav77777.github.io/trace-ledger/walkthrough.mp4) · [Full screenshot](preview.png)

## Why the Porto case stays open

Open **TR-8039** and select **Investigate → Check statement**. The bank reference matches. The amount is €9 short.

![TR-8039 compares a €765 wallet debit and a €756 bank settlement with the same SEPA-9006 reference. The operator must escalate.](docs/figures/example.svg)

Expand **Compare records → Differences only** to isolate the mismatch. The API blocks reconciliation. Escalation keeps both records together for payment operations. No second payment is sent.

### Try a different outcome

Search the [60 synthetic reports](frontend/src/payouts.json) by city or transfer ID. Three more cases illustrate why each field matters.

| Case | What the bank reports | Operator action |
| --- | --- | --- |
| Lisbon · `TR-8042` | €1,284.50 settled in full, matching reference | Reconcile or escalate |
| Madrid · `TR-7999` | Correct amount, different reference | Escalate |
| Berlin · `TR-8011` | Payment returned, matching amount | Escalate |

To try recovery, select **Pause** after the debit lookup, refresh, then resume. The server restores the checkpoint from SQLite and rejects stale updates with HTTP 409.

## Architecture

The [React desk](frontend/src/pages/Trace.jsx) sends the case ID and version to [FastAPI](demo/server.py). Before the first model call, [Java](tools/fin/Reconcile.java) checks the amount in cents, the payment reference and the settlement status. Reconciliation requires matching amounts and references plus a settled payment.

![FastAPI checks the case version and calls Java. Ledger sends evidence to Bank. Case lead receives both reports and the Java verdict. The operator confirms an allowed action and the API saves the case in SQLite.](docs/figures/architecture.svg)

**Ledger** chooses the first comparison. **Bank** receives the result and checks another field. **Case lead** uses both reports and the verdict to suggest an allowed follow-up. All three share one Qwen 2.5 1.5B model.

Select an agent under **Investigation team** to inspect its incoming and outgoing messages. The [event stream](demo/agents.py) records tool results and timings. **Export case JSON** includes the evidence and activity log. Private notes stay in the browser.

> The public sandbox uses synthetic transactions and has no bank connection. Sessions expire after 24 hours of inactivity and may be evicted earlier at capacity.

## Run locally

<details>
<summary><strong>Sandbox API and local inference</strong></summary>

Install the repository dependencies with `uv sync` and put JDK 17+ on PATH. The hosted sandbox precompiles `tools/fin/Reconcile.java` with JDK 21. Local runs can use source-file mode. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run uvicorn demo.server:app --host 127.0.0.1 --port 19302
```

Set the base URL in [the client](frontend/src/pages/ledger.js) to `http://127.0.0.1:19302/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

</details>

<details>
<summary><strong>React frontend and GitHub Pages build</strong></summary>

The checked-in Pages bundle uses the hosted API. To rebuild it, use Node 22 and pnpm 11 from the `demo/` directory.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

</details>

<details>
<summary><strong>Temporal workflow, PostgreSQL and Java tests</strong></summary>

This project adapts [Temporal AI Agent at 215d555](https://github.com/temporal-community/temporal-ai-agent/tree/215d55570b45c00199959c0ec7635e6edc5f89e5). See the [original setup](UPSTREAM.md) and [license](LICENSE).

Copy `.env.example` to `.env`, configure your model and credentials, keep `AGENT_GOAL=goal_trace_payout`, then run `docker compose up --build`. Open the chat at http://localhost:5173 and ask it to trace TR-8042. Use http://localhost:5173/trace for the standalone desk.

The separate Temporal chat invokes the read-only [TracePayout activity handler](tools/fin/trace_payout.py). Java checks integer cents, the reference and the bank status against normalized statement data. The agent explains the result for human review. Temporal uses PostgreSQL for workflow history. The desk and worker share [fixtures](frontend/src/payouts.json), with independent state. No PDF extraction or bank integration is configured.

With JDK 17+ on PATH, run `uv run pytest tests/test_trace_payout.py tests/test_review_team.py` from the repository root.

</details>

<details>
<summary><strong>Resource limits and streaming</strong></summary>

Each review makes at most three sequential inference calls. The hosted demos share one model slot. On Linux, before each call the runtime samples host CPU idle time for half a second and checks available memory. Below 25% idle CPU or 850,000 kB available, the review stops and can be retried. The browser requests a private event stream on the same POST endpoint. Ordinary JSON clients receive the completed result.

</details>

---

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
