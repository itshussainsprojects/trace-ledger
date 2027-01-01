# Contributing to Trace Ledger

Pick an [open task](https://github.com/vladislav77777/trace-ledger/issues) or describe a reproducible problem. Include a synthetic transfer ID, the action you took and what you expected. For security concerns, use [private reporting](SECURITY.md).

## Run the desk

Install uv, Make and a JDK (17 or later). From a checkout run `make demo`, then open http://127.0.0.1:19302. Leave it running while testing. See the [README](README.md#run-locally) for model mode.

## Verify a change

From the repository root, use Python 3.13 and the checked-in lockfile.

```sh
uv sync --locked --python 3.13
uv run --locked poe lint
uv run --locked python -m pytest -q
```

With a local rules-mode desk running, use a second terminal for the API smoke test.

```sh
uv run --locked python scripts/check_desk.py
```

The check creates an isolated session, exercises a failed statement lookup, rejects a stale decision, blocks reconciliation in Porto and approves a matching settlement in Lisbon. It also checks that a second session starts empty.

For UI changes edit `frontend/src/pages/` or `demo/index.jsx`. Rebuild the Pages bundle with Node 24 and pnpm 11.25.0 and include the generated files in the same pull request.

```sh
cd demo
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

## Pull requests

Explain the observed behavior, the change and how you tested it. For UI work, include a screenshot using synthetic records. Keep monetary amounts in integer cents. Ensure a model suggestion can never override the settlement check or operator decision. Keep private notes, tokens and local databases out of commits.

The [roadmap](ROADMAP.md) covers the desk. The [upstream guide](docs/contributing.md) describes the inherited Temporal AI Agent examples.
