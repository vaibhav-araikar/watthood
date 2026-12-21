# Booking recovery through the participant APIs

Phase 6, Stage 19, Batch 5. This verification batch follows the controlled recovery worker through in-app notification delivery, the Express application and the existing frontend parsers. The patch adds test tooling and documentation only.

## Scenario

One synthetic charger has four non-overlapping reservations. Both eligible cancellations must complete exactly once across two worker runs.

| Reservation | Expected outcome | In-app notifications |
| --- | --- | --- |
| Elapsed after check-in | Booking and session cancelled, two slots released | Driver and host |
| Elapsed without a session | Booking cancelled, no session created, two slots released | Host only because the driver opted out |
| Elapsed with a safety report | Booking confirmed, check-in and two slots retained | None from recovery |
| Upcoming | Booking confirmed, two slots retained | None from recovery |

The existing worker runs in test mode and finishes before the harness switches its own process to the development-only API phase. The same freshly generated, initially empty test database is used throughout. The verifier binds the existing Express app to a random loopback port, creates disposable session records and signs synthetic access tokens. Ordinary sign-in and browser rendering are outside this check. No application activation conditions are changed.

## Checks

- Inject a transaction failure after writing both recipient rows. Verify that neither row persists, the outbox remains pending and both booking recovery receipts survive.
- Make the synthetic events due without waiting for a real retry interval. Run competing delivery workers. Confirm that processing again creates no duplicate notification.
- Check exact recipient counts, generic cancellation wording, participant links, owner-only read access, read replay and independent unread counts.
- Use the booking details, host history and charging page parsers against real HTTP responses. Check both an existing cancelled session and a booking without a session. Deny stale cancellation, check-in and charging start. Verify that the two retained reservations and the incident remain intact.
- Reject exact location disclosure for the recovered booking and an unrelated account. As a positive control, allow the authorized driver to read the upcoming booking location and check the single access record.
- Verify no-store responses, private fields, revoked login denial and runtime deactivation. Never print access tokens, credentials, private incident text or raw response bodies.

## Running locally

Run scripts/Verify-RecoveryJourney.ps1 at the WattHood root. It checks backend and frontend tests, builds the frontend into a temporary directory, checks five page assets and the 500,000-byte main JS budget, then prompts for a dedicated disposable MongoDB test replica-set URI. It runs booking API, booking reconciliation, incident concurrency, timed worker and recovery journey suites. The verifier restores process settings on exit. An interrupted process may require checking for leftover disposable databases.

An automated pass covers HTTP responses and frontend data handling. Separate browser tests are needed for rendering and navigation. Real-time push, external messages, production worker activation, payments and manual incident resolution remain outside this batch.
