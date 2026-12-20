# Step 294 · Controlled platform settings API

This patch adds an isolated Express app for the Step 293 sandbox. The normal backend entry point, live discovery and booking rules, role map, payment settings and admin UI are unchanged. The verifier starts an ephemeral server on 127.0.0.1 and owns its shutdown. No production listener or user-facing route is added.

## Authorization

The createControlledSettingsApp factory requires a connected database whose name begins with wh_test_settings_ and ends with exactly 20 lowercase hexadecimal characters. NODE_ENV must equal test. Both PLATFORM_SETTINGS_TEST_ENABLED and PLATFORM_SETTINGS_API_TEST_ENABLED must equal true. The script creates a new temporary database and enables the switches in its own process.

All requests need a bearer token for a current admin login and the X-WattHood-Settings header set to 1. The router verifies the token index and invokes the existing admin authentication middleware. The underlying service verifies the active super_admin account, current login and explicit testSettingsGrants permission inside its transaction. A settings:read grant permits GET. A settings:manage grant permits GET and PATCH. Changes in permission also apply to retries. Permissions never come from the request body.

## Contract

Both methods use the exact path /api/v1/admin/platform-settings with no query string or trailing slash. Host must match the loopback socket and port. Forwarded traffic and cross-site fetch metadata are rejected. PATCH requires the exact local HTTP Origin. GET permits an omitted Origin for same-origin browser requests and rejects a mismatched one.

GET accepts no request body. A success returns success set to true and data containing revision, values, canManage and up to ten change summaries, newest first. The read must commit its own receipt. Masked or private request identifiers are unnecessary for the client and are omitted.

PATCH accepts UTF-8 application/json with a positive Content-Length up to 1,024 bytes. Do not compress or use chunked uploads. The fixed vocabulary requires no JSON escapes. Duplicate keys, escaped strings, decimal and exponent literals, identity fields and unsupported configuration fields are rejected. For example, a manager can propose this edit against the baseline.

```json
{
  "revision": 0,
  "requestId": "c8438b35d65b454b9a97f440ef41d645",
  "reason": "operations",
  "changes": {
    "discoveryRadiusKm": 12
  }
}
```

Generate a fresh random 32-character lowercase hexadecimal request ID for each new edit. Send only changed fields. The reasons are operations, safety and correction. The Step 293 foundation document lists field limits. A successful response contains success set to true and data with the new revision, changedAt timestamp, reason and changed values.

The service commits each edit and its audit entry together. If the response is lost, retry the identical command with the same ID and authenticated admin. A successful replay returns the original receipt even if later edits have committed. Fetch the current snapshot before editing again. After a conflict, review the latest values and use a new ID for any revised command.

## Boundaries

| HTTP status | Meaning |
| --- | --- |
| 400 | Invalid command, framing or field values |
| 401 | Missing, expired or revoked login, or inactive account |
| 403 | Origin, request marker, role or explicit grant denied |
| 404 | Wrong method or URL, or deactivated test app |
| 409 | Stale revision or conflicting use of a request ID |
| 413 | Body larger than 1,024 bytes |
| 415 | Unsupported encoding or media type |
| 429 | Request limit reached |
| 503 | Unavailable storage, missing index or inconsistent response |

Responses use private, no-store caching and fixed error messages. The sandbox limits requests passing transport checks to 100 per IP per minute. Authenticated administrators have separate budgets of 30 reads and 15 edit attempts per minute shared across their sessions. These limits operate in memory within the test app.

## Verification

Run the patch verifier with a dedicated test replica set. It runs backend tests, admin authentication, settings storage and HTTP integration checks. The HTTP fixture exercises real synthetic TOTP logins, separate grants, concurrent writes, exact retry, stale revisions, permission downgrades, rollback, missing indexes, revocation, throttling and deactivation. It verifies three committed changes and four successful read receipts before deleting its temporary database.

No browser input is required. The isolated API does not provide a production rollout, administrative grant management, live fee editing, a durable rate limiter or a dashboard.
