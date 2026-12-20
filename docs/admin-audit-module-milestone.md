# Step 292 · Admin audit module verification

Use a dedicated disposable test replica set and the installed project dependencies. Run this from the repository root after installation.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-AdminAuditModule.ps1
```

Enter the test URI only at the masked prompt. The verifier needs to create and drop test databases and indexes. Allow cleanup to finish. Never share database credentials, private preview links or authentication tokens. No browser interaction is required during this run.

## What the checks establish

- The runner checks the shared theme and runs shared, backend, frontend and admin tests. It syntax-checks selected launchers. It builds the two ordinary web apps and seven isolated previews. The ordinary frontend retains the 500,000-byte main JavaScript budget and separate driver and host charging chunks.
- A scan checks known controlled audit markers in both ordinary builds and the main backend entry points. The analytics marker check remains in the admin build. These checks do not prove the absence of every possible import or route.
- The admin authentication, timeline, controlled HTTP, dashboard data and integration checks run against separate disposable databases. Earlier admin operations, user status and charger review checks run alongside booking, host safety, charging, payment simulation, reviews, disputes and analytics regressions.
- The integration script uses the actual dashboard loader with a loopback transport. It creates synthetic Mongoose audit entries for admin actions, reviews, dispute decisions and evidence access. Analytics receipts use the same collection format as the analytics service. It verifies the reader across all eight sources. It does not run every business workflow in one database.
- The first hour contains 12 visible events and four sensitive reads. A backfilled fifth read exactly ten minutes after the first invalidates the old continuation. A new snapshot shows 13 events and one flagged actor. A separate, older analytics entry brings the 24-hour total to 14. Counts span areas even when viewing reviews alone. Recipient reports, private findings, raw identifiers and credentials stay out of the tested responses.
- Concurrent requests for the same continuation must return identical events. Each successful request creates its own access receipt. The integration fixture expects seven successful reads. It compares all source records before logout. Grant revocation, logout, stale pagination and runtime deactivation must prevent disclosure.
- The runner clears the test URI before dependency audits, checks backend, frontend and admin advisories including development packages, and fails on any reported severity or an unavailable audit. It checks Git whitespace for tracked and staged changes and prints status. Review the three new files and run the staged check before committing.

## Release boundaries

Step 291 manual browser acceptance remains separate. The dashboard is a private synthetic preview and this patch adds no production endpoint, database migration, automatic suspension, live alert or payment activation. A monitoring flag is a prompt for a human assessment. An audit receipt records a successful service read, not client delivery. Dependency audits only cover known advisories available to npm at run time.

The test timeline scans at most 1,000 records per source and uses process-local references, cursor keys and rate limits. Production deployment still needs indexed queries at scale, reviewed access and retention policies, durable key management and logging, tested operational thresholds, and separate deployment approval.
