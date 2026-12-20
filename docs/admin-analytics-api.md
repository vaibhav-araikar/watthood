# Step 286 · Controlled admin analytics API

The test harness calls createControlledAnalyticsApp() after connecting to a disposable replica set. It listens on 127.0.0.1 with a random port. The main application and the existing admin dashboard are unchanged.

## Routes

| GET path | Required database prefix | Service switch | Returned metrics |
| --- | --- | --- | --- |
| /api/v1/admin/analytics/operations | wh_test_analytics_ | ADMIN_ANALYTICS_TEST_ENABLED | Users, hosts, chargers, booking statuses, charging, cases and seven days of activity in India time |
| /api/v1/admin/analytics/finance | wh_test_pay_ | ADMIN_FINANCE_TEST_ENABLED | Invoice counts, collections, refunds, host balances, fees and clearing totals in INR paise |

Each database name ends in 20 lowercase hex characters. Both routes require NODE_ENV=test, ADMIN_ANALYTICS_API_TEST_ENABLED=true and the matching service switch set to true. The verifier manages these variables. The connected database selects one route per process at app construction. A reconnect requires a fresh app. Each response describes one snapshot. Two reports from independent databases cannot establish a shared point in time.

## Request and response

Use GET with a valid admin bearer token and the X-WattHood-Analytics header set to 1. Only the exact listener host and port are accepted. Browser Origin and Sec-Fetch-Site headers, when present, must indicate the same origin. Proxy headers, query parameters and bodies are rejected. There is no cross-origin access. Keep tokens out of URLs, logs and browser storage.

Admin authentication requires a unique tokenHash index and an active login. The service rechecks the current account, role, grant and login in the snapshot transaction. Finance also requires a grant for the configured simulator merchant. An operations grant alone cannot authorize a finance read.

Successful JSON contains success set to true and data with the report fields. See admin-analytics-foundation.md and financial-analytics.md for metric definitions. Timestamps are ISO strings in UTC. The response formatter copies only the expected fields and rejects unsafe numbers and inconsistent totals. Each successful service read records an audit event, even if a later response check prevents delivery. Responses use private, no-store caching.

| HTTP status | Meaning |
| --- | --- |
| 400 | Invalid request shape |
| 401 | Admin authentication failed |
| 403 | Request context, permission or grant denied |
| 404 | Inactive or unavailable route or unsupported method |
| 409 | Source conflict or reporting limit exceeded |
| 429 | Request limit reached. Observe Retry-After. |
| 503 | Unavailable dependency, missing index or invalid output |

Errors contain success set to false and a short message. A failed request must never appear as a zero balance. Limits are local to one app instance. A minute allows 100 requests per IP at the route and 12 reads per permitted admin account across sessions. Failed grant checks consume the admin allowance.

## Verification

Run the patch verifier with a dedicated test replica set that allows disposable databases and index creation and removal. The HTTP script runs each surface separately. It seeds synthetic admin sessions and uses the existing authentication middleware. It checks request restrictions, revoked sessions, privileges, concurrent reads, recovery after inconsistent records, audit counts, rate limiting and runtime shutdown. It exercises a fake payment only in the temporary finance fixture. It does not test the interactive login screen, a shared dashboard, distributed limits or production access.
