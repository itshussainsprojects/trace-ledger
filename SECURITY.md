# Security policy

## Reporting privately

Use the email link on [Vladislav Grigorev’s portfolio](https://vladislav77777.github.io/) and put “Trace Ledger security report” in the subject. Send the affected release or commit, operating system, a minimal reproduction with synthetic records, expected behavior and observed impact. Please omit tokens, real statements, personal data and private notes. Keep details out of public issues and pull requests until a fix is available.

The maintainer will review the report, request clarification if needed and coordinate a fix and disclosure with the reporter. For a dependency issue, identify the affected package and version so the report can also reach the upstream maintainers.

## Supported versions

Security fixes target the latest stable 1.x release and the main branch. The historical Temporal AI Agent examples have their own [upstream project](https://github.com/temporal-community/temporal-ai-agent).

## Deployment boundaries

- Use synthetic records only. The investigation desk has no bank credentials and cannot send a payment.
- Keep the local API, Temporal development service and model endpoint on loopback. The development launcher is for a single trusted workstation.
- Treat the browser session token as a secret. Do not share browser storage, request headers, SQLite databases or raw logs. Review exports before sharing.
- Use a separate browser profile on shared machines. Operator notes stay in browser storage. Clearing the local server databases does not clear local notes.
- Report cross-session access, unauthorized case changes or incorrect acceptance of a mismatched settlement privately. Use a local copy for reproductions and avoid testing the public sandbox.
