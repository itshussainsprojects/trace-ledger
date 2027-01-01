# Trace Ledger roadmap

The first stable release covers the synthetic investigation desk. The priorities below are ordered by the risk that an operator could misread a case. Dates depend on testing and contributor availability.

## Next up

| Work | What a reviewer can verify | Issue |
| --- | --- | --- |
| Make incomplete history visible | The desk warns when a run contains more than 300 visible events. Exactly 300 events produce no warning. | [#1](https://github.com/vladislav77777/trace-ledger/issues/1) |
| Catch duplicate evidence | Loading the fixture set rejects duplicate or unpaired remittance IDs before building the index. | [#3](https://github.com/vladislav77777/trace-ledger/issues/3) |
| Explain the export | A reviewer can parse a sanitized example and identify the recommendation, operator decision and amount in cents. | [#2](https://github.com/vladislav77777/trace-ledger/issues/2) |

## Later

- Page through long Temporal histories while preserving event order across retries.
- Exercise the queue, keyboard navigation and operator review in an automated browser test on desktop and a narrow viewport.
- Compare local model decisions against the same fixed cases across model upgrades. The Java settlement check must stay independent of model output.

## Scope

All examples use synthetic data. Live bank integrations and payment execution are outside the scope of the desk. See [Contributing](CONTRIBUTING.md) to pick up a task.
