# Step 284 — Admin analytics foundation

## Scope

The service builds a private operational snapshot for a synthetic test deployment. It leaves the existing overview, application routes, admin interface and financial records unchanged. Nothing mounts the service publicly. No additional dependencies are required.

## Metric definitions

| Output | Meaning |
| --- | --- |
| users | All user documents, with active users counted separately |
| hosts | Total profiles and counts by approved or pending-review status. Approval does not establish that the account is active. |
| chargers | Non-archived rows, approval counts and approved chargers marked available without an occupied session. This flag alone cannot promise a bookable slot. |
| bookings | All bookings counted once by current status. A request in the expired state is separate from a cancellation. |
| charging | Active means in progress. Occupied also includes disputed sessions and sessions waiting for final verification. |
| energyWh | Integer watt-hours for completed sessions only. Initial and final meter references must point to independently verified readings on the same session and charger. The delta must equal the persisted energy value. |
| cases | Reports and disputes counted separately. Each valid opening contributes one case. Replay by revision determines whether it remains pending or is resolved. |
| daily | Seven India calendar dates ending today. Today is partial. Bookings belong to their creation day. Completed sessions and their energy belong to the day charging ended, even when verification occurred later. |

Stored session amounts are the source of the energy metric after the meter cross-check. The service does not reverify photos, infer payment, or calculate revenue, host payouts or profit. A zero total is valid for an empty, provisioned dataset. Missing collections, invalid states, inconsistent completion data and overflow prevent a result.

## Permissions, privacy and consistency

Use getTestOperationsSnapshot only with middleware-authenticated admin context. The test namespace matches wh_test_analytics_ followed by 20 lowercase hex characters. NODE_ENV must be test and ADMIN_ANALYTICS_TEST_ENABLED must be true. The verifier sets these for its own child process. A role with admin access and analytics read permission must also have an enabled role-bound testAnalyticsGrants record. An active login must belong to the same admin. Grant, admin and login writes use version increments to serialize concurrent changes.

All metrics come from a single snapshot transaction. Only projected fields are read. Successful reads insert an event into the separate testAnalyticsAccess collection in the same transaction. It contains the admin, login, role, action and time. Failure to write the event aborts the transaction. No source identifiers, financial details, credentials or private case material belong in the response. Errors do not include database diagnostics. Status 401 means a login problem, 403 means insufficient access, 409 means conflicting data or a size limit, and 503 means unavailable.

## Verification and remaining work

Run Run.ps1 from the extracted patch with -Root pointing to WattHood. The verifier runs the backend tests, then the isolated database checks. Use a dedicated MongoDB test replica set with permission to create collections, create and drop a temporary index and remove temporary databases. The forced audit failure uses a unique index on the synthetic supervisor login. Verification requires the duplicate-key rejection to occur during the audit insert, checks rollback, drops the index and retries the same login. No collection validator changes are needed. The verifier deletes only its generated database after confirming the name and initial emptiness.

The local fixture is capped at 5,000 matching documents per source. Exceeding the cap rejects the request to prevent truncated totals. This is a test foundation. A production rollout still needs scalable reporting queries, a durable audit policy, authorization review and client acceptance. The next batch can add separate simulator financial summaries with reconciliation against the settlement journal. A controlled API and the admin dashboard can follow.

## Step 284 compatibility fix

The service lists the isolated database catalog with an empty filter and checks each exact collection name and type locally. Extra collections are allowed. Missing collections, views in place of a collection, and catalog read errors prevent the transaction. The verifier distinguishes catalog errors, login checks, role permissions, grants and audit failures. On failure, share only the diagnostic and failure lines. Keep the URI private.
