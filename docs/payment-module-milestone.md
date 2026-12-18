# Payment simulator verification

This is the controlled simulator portion of steps 268-270. Run the checks on the revision under review and record the result separately. This file makes no release or provider certification.

## Run the regression suite

From the WattHood root with backend, frontend and admin dependencies installed, run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-PaymentModule.ps1
```

Use a dedicated test replica set only. Never supply a production or shared application URI. The runner asks once, passes the URI to database checks via the process environment and restores prior settings on exit. Run with network access to the test cluster and npm registry. Do not paste credentials or role URLs into reports.

- Run backend and frontend tests, syntax-check the charging launcher, build the temporary payment preview, website and admin, and verify the 500,000-byte main JavaScript budget and separate charging page chunks.
- Run booking reservation, lifecycle, API, host safety, charging prestart and charging API database checks.
- Run billing, capture and settlement checks including rollback, duplicate events, conflict handling, refund limits and payout races.
- Verify the five synthetic invoices against the real frontend parser and summary calculations. Check exact role fields, denied operations, concurrent payment, replay and a forced order conflict. The conflict is introduced only in the newly generated test database.
- Exercise the loopback preview automatically over HTTP. Audit all three projects including development dependencies, check staged and unstaged tracked diffs and show Git status. Review untracked files separately and run git diff --cached --check after staging.

Add -PaymentOnly to the installed script for isolated payment tests, the preview build, database checks and loopback HTTP. This skips the rest of the repository and audits. An audit error, interrupted run or cleanup failure leaves verification incomplete. After interruption inspect only the dedicated test cluster for leftover generated databases. The payment checks use wh_test_bill_ and wh_test_pay_ prefixes. Never remove databases based on a prefix alone.

## Expected synthetic balances

All amounts below are INR. The driver pays Cedar Court once. Multiple attempts must produce exactly one additional capture.

| Summary | Before | After |
| --- | ---: | ---: |
| Driver due | 188.16 | 0.00 |
| Driver net paid and finance net collected | 634.20 | 822.36 |
| Driver and finance refunds | 42.00 | 42.00 |
| Host to be paid | 360.00 | 539.20 |
| Host paid out | 144.00 | 144.00 |
| Host on hold | 100.00 | 100.00 |

Browser evidence is separate. Follow [payment browser preview](payment-browser-preview.md) for role tabs, cancellation, print layout, refresh and narrow screens. Record the revision, environment, pass or fail and any skipped checks. Never include the temporary links.

## Release review still open

The fixture seeds completed sessions and agreed test terms. It uses fake events, synthetic payees, simulated statements and temporary role credentials. The role projections do not establish authenticated production authorization. No payment routes, application registration, tax decisions, real provider calls or fund movements are added here.

Before release, independently review booking consent and pricing policy, invoicing and tax treatment, approved marketplace onboarding, authenticated participant and finance access, audit and retention controls, provider sandbox verification, webhook recovery, reconciliation and operational handling of disputes and payouts. Preserve the outstanding charging safety review. See [payment architecture](payment-module-architecture.md) and [charging milestone](charging-module-milestone.md).
