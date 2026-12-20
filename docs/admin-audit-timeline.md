# Private admin audit timeline

Step 289 adds a backend service for synthetic data. It does not mount routes, change the admin directory, or send alerts. Existing audit sources remain in place. The verifier exercises the service with an actual synthetic admin login and generated test credentials.

## Access and storage

Call getTestAuditTimeline with an authenticated admin context from getAdminSession and a separate query object. Never construct that context from a request body. The service requires NODE_ENV=test, ADMIN_AUDIT_TEST_ENABLED=true and a database named wh_test_audit_ followed by exactly 20 lowercase hexadecimal characters. The verifier sets these within its own process.

The current admin must be active, own the unexpired and unrevoked login, and hold both admin:access and audit:read through their current role. The synthetic testAuditGrants record must have the admin ID as its _id, the matching role, enabled set to true and permission audit:read. The verifier creates only a temporary grant. Session, admin and grant version increments serialize reads with changes to authorization.

Each successful page writes one audit.timeline.read receipt to testAuditAccess in the same snapshot transaction, including the internal admin and session IDs, area, hours, continuation flag, returned count and creation time. A failed write prevents disclosure. The receipt collection requires the adminId ascending and createdAt descending index. It stays outside the timeline so that reading page one cannot invalidate page two. Mongoose guards block edits through the model. Direct database access requires separate protection. Failed attempts are not recorded here.

## Timeline contract

The eight sources are adminAuditLogs, reviewEvents, reviewInspections, disputeSteps, disputeInspections, disputeInvitations, disputeEvidenceAccess and testAnalyticsAccess. Recipient reports are excluded. Analytics uses asOf. Other records use createdAt. The verifier combines synthetic source records in one database, while the individual test modules normally use different databases.

- Initial request accepts area (all, access, accounts, chargers, reviews, disputes or analytics), hours (1, 24 or 168) and limit (1 to 50). Defaults are all, 24 and 20.
- Continue with only the cursor from the previous page. Its signature binds the database, administrator, session, cutoff and filters. Start over after 15 minutes, a process restart or a change to the normalized event set inside the original window. Later events appear on a fresh query.
- Results include from, until, area, total, signals, items and nextCursor. Items contain event, at, area, action, actor, target and rapidReadActor. Ties use event references. Opaque references rotate when the process restarts. They allow correlation within this test process and database.
- IDs, credentials, reasons, evidence, recipient details and investigation text stay out of the response. Treat reference values and cursors as private.
- Errors carry a generic message and status. Invalid queries return 400, invalid sessions 401, insufficient permission 403, expired snapshots or inconsistent data 409, and missing prerequisites or unavailable storage 503.

## Manual review signal

Signals cover the full selected time range across all areas before filtering or pagination. The service counts suspensions and sensitive reads. It flags an actor with five or more sensitive reads in any inclusive ten-minute interval. These include charger evidence views, review inspections, dispute inspections and dispute evidence views. The flag appears on all rows for that actor in the window. The threshold is a test assumption. Legitimate case work may trigger it. No account action follows.

## Verification and limits

Use a dedicated test replica set. The verifier creates and removes temporary databases. It checks access, source coverage, privacy, pagination, changes during paging, rollback and read receipts. Each source is capped at 1,000 records across the entire collection, including older records. Missing sources, unexpected admin actions and oversized collections prevent a partial result. This bounded scan is intended for fixtures. Deployment would require indexed reads at scale, stable key management, retention policy, independent database permissions and review of monitoring thresholds. HTTP and UI integration remain separate.
