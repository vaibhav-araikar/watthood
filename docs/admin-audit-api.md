# Controlled admin audit HTTP API

Step 290 exposes Step 289 in an isolated Express app for automated tests. The production backend, existing admin directory, browser entry points and database schemas are unchanged. The new module exports createControlledAuditApp and never starts its own listener.

## Access

The verifier binds an ephemeral IPv4 loopback port. Both ADMIN_AUDIT_TEST_ENABLED and ADMIN_AUDIT_API_TEST_ENABLED must equal true under NODE_ENV=test. The database must match the Step 289 test name and stay connected. A unique, non-partial, non-sparse tokenHash index on adminSessions is checked on startup and on requests. The existing admin middleware validates a bearer token. The timeline service rechecks the login, role, active account, audit:read permission, explicit test grant and storage prerequisites in the existing read workflow.

Only use this app with isolated fixtures. No tokens are embedded in the patch. It has no login, grant management, export, mutation or alert endpoint. The local verifier creates a synthetic TOTP login and additional test sessions and cleans up its database.

## Request

Send POST /api/v1/admin/audit/timeline to the exact 127.0.0.1 host and ephemeral port. Place filters or the cursor in the body to keep them out of URLs. Requests must have a matching HTTP Origin, X-WattHood-Audit set to 1, a single Authorization bearer credential and application/json with optional UTF-8 charset. Include a positive Content-Length up to 1,024 bytes. Forwarding headers, cross-site fetches, query strings, compressed bodies, chunked uploads and other paths are rejected.

Use {} for defaults. An example first page follows.

```json
{"area":"reviews","hours":24,"limit":20}
```

Areas are all, access, accounts, chargers, reviews, disputes and analytics. Select 1, 24 or 168 hours and 1 to 50 rows. For another page, send an object containing only cursor with the exact nextCursor from the previous response. Duplicate keys, JSON escape sequences, identity fields and client-supplied offsets are invalid. Cursors expire 15 minutes after the initial cutoff and are bound to the login and database. Refresh from the first page after a changed snapshot. A process restart also invalidates outstanding cursors.

## Response

Successful JSON has success set to true and data containing from, until, area, total, signals, items and nextCursor. The total reflects the area filter. Signals span every area in the selected time window. An actor with at least five sensitive reads in ten minutes receives a manual review flag. No automatic enforcement follows. Event, actor and target references are opaque and temporary. Private record fields stay out of the response. The service commits one read receipt before the HTTP response. A receipt records a service read and cannot establish that a client received it.

| Status | Meaning |
| --- | --- |
| 400 | Invalid input, duplicate field or invalid cursor |
| 401 | Admin login missing, expired or revoked |
| 403 | Request origin, permission or grant denied |
| 404 | Wrong method or URL, or test app disabled |
| 409 | Snapshot changed, expired or inconsistent |
| 413 | Payload too large |
| 415 | Unsupported media type or encoding |
| 429 | Request limit reached |
| 503 | Storage, index or response validation unavailable |

Only successful reads create receipts. Errors omit raw exceptions. All app responses carry private, no-store cache controls. Requests passing the transport checks are limited to 100 per IP per minute. Up to 30 per minute per authenticated, permitted admin can proceed to body parsing, shared across sessions. Limits are local to each test app. Production use would require a separate deployment design, including shared limits, approved transport and authorization policy, indexed queries, privacy review and key management.

## Verification

Run the supplied PowerShell verifier with a dedicated MongoDB test replica set. It runs backend unit tests, the existing admin authentication and timeline database checks, and the new HTTP verifier. Expected denials include revoked access between pages, another login replaying a cursor, lost indexes, conflicting receipt writes and runtime deactivation. No public app, frontend build or live traffic is involved.
