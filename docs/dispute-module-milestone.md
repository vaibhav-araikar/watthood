# Reports and disputes — Step 283

## Reproduce the automated checks

Run the following from the repository root in PowerShell with the project dependencies installed. Use a dedicated test MongoDB replica set with permission to create and drop temporary databases. Enter the URI only at the masked prompt.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-DisputeModule.ps1
```

The default run checks the backend, frontend and admin tests, isolated participant and admin builds for disputes and reviews, the payment preview, production builds of both web apps, the 500,000-byte main bundle limit and the charging chunks. It runs five dispute database checks, four review checks, four simulated payment checks and six earlier booking, safety and charging checks. The five preview launchers run in automatic mode. It checks npm dependency audits including development dependencies in all three projects and Git whitespace in tracked and staged files.

Use `-DisputesOnly` to isolate the dispute tests, both dispute builds, the five dispute database checks and the two automated previews. This skips other modules, production builds, audits and Git checks. Only a successful default run qualifies for the full automated milestone.

## Shared case

- A driver opens a billing case for a completed synthetic session. Retrying the same request must return a single receipt. The participant directory and administrator queue agree with the controlled API.
- The investigator claims the case, inspects the description and invites the host. The host can submit private evidence. An invitation never includes the driver's description, topic, finding or attachments.
- A handoff invalidates the previous access. The supervisor starts a new investigation and renews the invitation. The invitation appears once and the participant retains the remaining quota. The new investigator must inspect the evidence.
- A late reply prevents a decision until reviewed. The driver receives the outcome, the invitation disappears and retrying the decision cannot duplicate the resolution.
- The check compares lifecycle revisions, audit counts, the winning inspection, session-bound access and content digests. It checks the original booking, charging, meter and charger records and synthetic payment and review markers for changes. The markers do not exercise financial operations.

## Preview correction and scope

The participant preview now considers invitations created after startup. It groups revisions by case and rechecks the authenticated response window. This supersedes the single seeded invitation in the Batch 5 directory. The synthetic directory remains capped at 51 rows and the admin fixture at 50 cases. These limits are for small fixtures. Production pagination is outside this batch.

The new test calls the controlled loopback HTTP API, fixture directory, queue service and both JavaScript view parsers. The preview checks exercise the built pages and their endpoints separately. Browser interactions, accessibility and mobile layouts still require manual acceptance. Earlier participant and admin preview instructions remain applicable for those checks.

This patch adds no production route, permanent account, live payment, payout, refund or automatic enforcement. Keep public activation disabled pending review of production authorization, evidence storage and retention, abuse controls, operational escalation and manual acceptance. A resolved case records an outcome only.
