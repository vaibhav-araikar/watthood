# Step 273 | Controlled review HTTP API

This patch adds a separate Express application for controlled tests. The main app and its settings are unchanged. There are no public reviews, live payment calls or changes to admin permissions.

## Quick verification

Run the extracted Run.ps1 from PowerShell with -Root pointing to WattHood. Use a dedicated test replica set only. Verification runs backend tests and all three review database scripts with one secure URI prompt. Verify.ps1 can be run separately after installation. No frontend or permanent server is started.

The verifier creates a new wh_test_reviews_ database with a random 20-character hexadecimal suffix and checks that it is empty before seeding. It provisions unique indexes, creates synthetic accounts and sessions, and issues temporary server-generated access tokens. Account and admin requests pass through the existing WattHood bearer-token middleware. The admin token is linked to a stored test session by its hash. A separate enabled test grant remains mandatory. Password login, OTP, browser behavior, the main app middleware stack and public deployment are outside this test.

## Access boundaries

The server binds only to 127.0.0.1 on a random port. It checks the test environment, database binding and REVIEWS_API_TEST_ENABLED flag. Both the caller and listener must be local. The Host header must match the local port. Send the X-WattHood-Review header with value 1 and the appropriate Authorization bearer token. Writes require the exact local Origin. Reads may omit Origin. No cross-origin access is granted. Responses disable caching. The test credentials never need to be copied into the browser.

POST requests must contain uncompressed application/json bodies up to 4096 bytes. Query parameters on writes are rejected. Authenticated limits are 20 writes and 60 reads per actor per minute, plus 180 total requests per local IP per minute. These in-memory limits reset with the test server. Shared rate limiting would be required for multiple instances.

## Routes

All routes use the /api/v1 prefix. A successful response contains success and data. Failure responses contain success and a safe message. Use HTTP status codes for error handling. Review bodies and raw authentication headers must stay out of logs.

| Method | Route | Actor and input | Result |
| --- | --- | --- | --- |
| POST | /charging-sessions/:id/reviews | Verified participant, rating and optional comment | Intake ID, pending submission status and replay flag |
| GET | /reviews/rating | Recipient, direction | Count and average or null when unrated |
| GET | /reviews/received | Recipient, direction and optional before cursor | Private page of published IDs, scores and revisions |
| POST | /reviews/:id/report | Recipient, reason and revision | Acceptance and replay flag |
| POST | /admin/reviews/:id/inspect | Granted moderator, empty JSON object | Private audited inspection with current revision |
| POST | /admin/reviews/:id/decision | Granted moderator, action, reason and revision | Review ID, new revision and effective state |

Use driver_to_host for ratings received as a host and host_to_driver for ratings received as a driver. The API derives the recipient from the authenticated session. The cursor is an exclusive 24-character hexadecimal review ID. The intake status is separate from the current moderation state. Use the effective event history for visibility decisions. See [review moderation](review-moderation.md) for actions, reason codes, eligible roles and report resolution.

## Test coverage and remaining work

The HTTP verifier tests disabled startup, missing indexes, activation, origin restrictions, authorization, content limits, simultaneous submission, replay, reciprocal reviews, denied inspection, publication, stale revisions, private ratings, reports, recovery, session revocation, throttling and runtime deactivation. The server is closed and the dedicated fixture database removed on normal completion or caught failure. Check the test cluster after abrupt interruption. Confirm ownership before cleanup.

Future work includes an authenticated moderation queue, browser integration, production permission configuration, privacy and retention review, and a controlled release decision. Never enable the synthetic grant system on the normal application.
