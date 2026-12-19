# Step 280 · Controlled dispute HTTP API

This separate Express application exercises the existing intake, lifecycle and evidence services with real account and administrator authentication middleware on a synthetic database. It is never mounted by the main app. There is no public route, browser, external invitation, emergency service, payout, refund or account action.

## Run

From the extracted patch run Run.ps1 with -Root pointing to the WattHood checkout. Use a dedicated test replica set only. The verifier runs backend tests and four temporary database suites. Its last script starts a local HTTP server on an ephemeral IPv4 loopback port, uses synthetic bearer tokens and PNG data and then closes the server and removes the test database. Only the child process sets the two enable switches and ephemeral JWT secret. Do not add these to .env.

Startup requires NODE_ENV=test, DISPUTES_TEST_ENABLED=true, DISPUTES_API_TEST_ENABLED=true, a connected wh_test_disputes_ database with a random 20-character lowercase hex suffix, and the declared case, lifecycle and evidence indexes. The app checks the connection identity and switches for each request. No server listens when this module is imported.

## Requests

All paths below start with /api/v1. Use a Bearer account token for user routes and an admin session token for admin routes. Send X-WattHood-Dispute set to 1. The host and both socket addresses must be local. Use the exact http://127.0.0.1 origin with the server port. Only GET can omit Origin. Cross-site requests, query parameters, compressed bodies and GET bodies are rejected. All POST bodies are UTF-8 application/json objects.

| Method and path | Purpose |
| --- | --- |
| POST /bookings/:id/disputes | Submit category, description and requestId |
| GET /disputes/:id/receipt | Original opening receipt for reporter |
| GET /disputes/:id | Reporter status and outcome |
| GET /disputes/:id/response-window | Participant revision and remaining quota |
| POST /disputes/:id/responses | Submit requestId, revision, text and optional image |
| GET /admin/disputes/:id | Granted admin summary without case text |
| POST /admin/disputes/:id/actions | Submit action, requestId, revision and action fields |
| POST /admin/disputes/:id/inspect | Assigned investigator logs access to case text |
| POST /admin/disputes/:id/invite | Invite the verified counterpart for this revision |
| POST /admin/disputes/:id/responses/list | List response metadata without opening content |
| POST /admin/disputes/:id/responses/:responseId/inspect | Audit access and return private text and optional JPEG |

The last four operations take exactly one field, revision. Use positive integer revisions and random 32-character lowercase hexadecimal request IDs. Preserve the request ID when retrying an identical submission. Actions include claim, assign with assigneeId, investigate and resolve with outcome and finding. Assignment requires a supervisor grant. The API uses the existing lifecycle checks, including current login, revision and time-bound inspection of all submitted responses. An invitation alone does not delay a decision. Reports stay one-sided.

Normal bodies allow 16 KiB. The response submission route allows 4 MiB plus 16 KiB to accommodate an optional image object containing only contentType and standard padded base64. Send image/jpeg or image/png, up to 3 MiB decoded. Omit the image field for text only. The service validates and re-encodes the file. An inspection returns image as null or a private image/jpeg object with base64. Avoid logging tokens, text, images and responses. There is no standalone image URL. A recorded retrieval cannot prove human review.

Success uses HTTP 200 with success and data. Errors contain success set to false and a safe message. No stack traces, private findings or participant IDs are returned. The app disables caching and restricts responses to the same origin. Limiters use one-minute in-memory windows with 180 requests per IP, 60 reads and 24 POST requests per actor. Response submissions also have an eight-per-minute limit within the POST allowance. These limits apply before parsing. They are for a single controlled process.

The verifier covers role isolation, replay and conflict handling, invalid transport, sanitized evidence, stale inspection, reassignment, late evidence, closed cases, revoked sessions and grants, report isolation and runtime deactivation. It compares business fixtures after the run, allowing the existing host version counter to advance for eligibility locks. Review production storage, retention, scanning, access policies, transport and distributed limits separately before any live activation.
