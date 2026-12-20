# Step 288 · Admin analytics verification

Run the following from the repository root with installed dependencies and the project Node version.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-AnalyticsModule.ps1
```

Use a dedicated, disposable MongoDB test replica set with permission to create and drop temporary databases and indexes. Enter the URI only at the secure prompt. The runner passes it to database checks through the child process environment. It clears the URI before dependency audits and restores previous settings on exit. Let cleanup finish. Never share credentials or preview links with diagnostics.

## Coverage

- The runner executes noninteractive backend, frontend and admin test files, then checks Node syntax for the selected database scripts and launchers.
- It builds the ordinary frontend and admin apps plus six isolated previews. The frontend main JavaScript budget is 500,000 bytes. Driver and host charging pages must retain separate chunks. The standard admin build must exclude the controlled analytics request markers.
- Four analytics checks cover operational totals, simulator reconciliation, controlled HTTP access and the dashboard client. The dashboard preview serves static assets and tests its two local worker processes.
- The integration check uses the actual dashboard loader with a local transport that exchanges a temporary key for an authenticated synthetic login. It checks an India midnight boundary, a booking outside the seven-day window, case resolution, meter disagreement and recovery. Finance balances are compared against driver, host and finance payment views before and after a simulated capture. Replay must leave five captures and identical totals.
- Removing finance access, revoking a session or disabling the API must block the next read. Each successful report read must correspond to a matching audit event. Failed requests in these checks must add no access events.
- Regression checks also exercise disputes, reviews, simulated payments, booking, host safety and charging. Expected HTTP denials are tested explicitly. A failed script stops verification. A nonzero npm audit result or unavailable registry fails the milestone. The runner checks unstaged and staged Git whitespace and prints status. Review untracked files before committing.

## Release boundary

Step 287 browser acceptance is separate. Automated asset checks cannot certify browser layout, keyboard navigation or login UX. npm audit checks known dependency advisories. It cannot establish application security. The asset scan only checks known request markers.

Operations and finance use independent synthetic snapshots. Financial totals are cumulative INR paise. Never derive daily revenue from these balances. No live payment, payout, dashboard mount or production activation is included. Production work still requires durable audit retention, scaled reporting, production authorization and rate limits, and a reviewed rollout plan.
