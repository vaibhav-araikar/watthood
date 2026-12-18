# Payment checkout simulator | Steps 257–260

This development batch adds seven files. The main app and browser remain unchanged. There is no live gateway, public endpoint, scheduled worker, bank transfer or automatic assignment of terms to existing bookings. The script generates a new signing key and test merchant ID for each run. No provider keys are required.

## Scope

1. An internal service reads completed records from bookings and chargingSessions and requires a matching BillingTerms snapshot. It takes an authenticated driver's ID as trusted application input. The verifier supplies synthetic IDs and documents directly. It tests participant isolation at the service boundary. It does not test login, real agreement collection or the charging UI.
2. Invoice creation and its gross posting use one MongoDB transaction. Repeated calls compare the persisted invoice and posting to the original agreed data. Zero totals have no posting or checkout.
3. Checkout uses a server-generated operation ID and a pure, deterministic fake order adapter. A unique checkout per invoice permits reuse of the existing ready order. Captured and review cases block checkout. A later real adapter will need a persisted operation before external I/O, timeouts and provider reconciliation. Network calls do not belong inside transaction callbacks.
4. The isolated Express verifier mounts POST /hooks/fake on a temporary loopback port. It accepts compact UTF-8 JSON up to 4096 bytes. The test signer uses HMAC-SHA256 over the exact body, with a hex signature in X-Test-Signature. This protocol is private to the simulator. Do not point a payment provider at it.
5. HTTP 202 means the signed event was durably received or already recorded. A conflicting payload under the same account and event ID returns 409. Invalid signatures, wrong environments, unexpected fields, ambiguous JSON and oversized payloads are rejected. A simulated storage failure returns 503. The inbox stores normalized fields and a digest. It does not retain the raw request, signature or signing key.
6. A separate processing call applies an eligible capture, balances the clearing debit against the receivable credit, and updates event and checkout state atomically. Late authorization is informational. A second event for the same capture is deduplicated. A conflicting payment, reused payment ID, amount mismatch or unknown order creates a review outcome. A known affected checkout is held for review. Existing capture records remain available.
7. drainPending performs one bounded pass. Processing failures remain pending for retry. No daemon, automatic retry schedule, provider lookup or review-resolution workflow is included. A future worker must address retry limits, fairness and operational alerting.

## Verification

Use the extracted Run.ps1 with -Root pointing to the WattHood repository. The installer checks the Batch 2 model, billing helper and fixture hashes, tolerating CRLF. It adds files only when absent, and skips identical files. It does not modify Git or install packages.

The verifier runs backend tests and then both payment database scripts using the same dedicated test MongoDB replica set URI entered at the masked prompt. It runs two separate temporary databases. The second script uses wh_test_pay_ followed by 20 random hex digits. Its service requires NODE_ENV=test and that database name pattern. It creates only simulator indexes and exercises a local HTTP server. Cleanup runs in finally. Use a dedicated test account with permission to create indexes and drop the temporary databases. If interrupted, check the dedicated cluster for leftovers. Never provide production credentials.

The scenarios include concurrent issuance, checkout reuse, forced write failures, pending event recovery, duplicate and conflicting captures, identity isolation, HTTP signature validation and temporary database cleanup. No test establishes real settlement or production readiness.
