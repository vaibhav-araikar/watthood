# Step 272 | Review moderation, reporting and ratings

## Boundary

These functions run only in test mode against a generated wh_test_reviews_ database. The verifier creates temporary accounts, logins, moderator grants, completed sessions and verified reading metadata. It submits reviews through the Batch 1 service. No API is mounted and no public scores or comments are exposed. Deployment, policy approval, actual login and browser tests remain separate.

## History and decisions

The original reviews document remains pending as an immutable submission, including after a moderation decision. Read the latest reviewEvents revision for the effective state. Revision zero means pending. The Batch 1 submission receipt describes intake only. Never use that receipt to decide visibility. The event itself records the action, reason code, previous and resulting state, actor, login, review, revision and creation time.

| Current state | Action | Next state | Included in rating |
| --- | --- | --- | --- |
| Pending | Publish | Published | Yes |
| Pending | Reject | Rejected | No |
| Published | Recipient reports | Reported | No |
| Published or reported | Remove | Removed | No |
| Reported | Dismiss | Published | Yes |
| Rejected or removed | Restore | Published | Yes |

A unique compound index on reviewId and revision allows only one decision at a time. A losing concurrent actor must refresh and inspect the new revision. A partial unique index permits one recipient report per review. Identical retries return the original acceptance without creating another report. Changing a reason or attempting to reopen a resolved report fails. Reports use abuse, spam, privacy or unrelated as reason codes. There is no user-supplied text in the event history.

## Access

The verifier uses separate administrator and user sessions. A moderator needs an active operations_admin or super_admin account with admin access plus an explicit enabled reviews:moderate grant bound to that account and role in testReviewGrants. The verifier creates this grant only in the disposable database. No production role or permission is added. The service rechecks the stored role, session, expiration and grant for each operation.

The moderator must inspect the exact revision from the same login within 15 minutes before a decision. The inspection records reviewer, login, review ID, revision and timestamp in reviewInspections. The private response contains the comment, rating, direction, revision, review ID, effective state and latest unresolved report reason. Render any future comment as plain text. Do not log it. No contact details or participant IDs are added to that response. Comments themselves may contain identifying data.

A signed-in, active, email-verified recipient can read their own rating and list their own published scores by direction. Pages contain at most 20 items in descending ObjectId order, with an exclusive cursor. Each item contains only a review ID, rating and revision. Only the recipient can file a report. Reporting hides the score immediately until a moderator resolves it. The current test policy permits only one report per review, even after restoration. Review abuse risk, escalation, appeals, deadlines, recusal and the effect of temporary holds before launch.

## Aggregation and verification

The summary uses a snapshot of the latest event for each submission. Only published scores count. Driver-to-host and host-to-driver ratings stay separate. Average is rounded half up to one decimal. Empty summaries return count 0 and average null. A report, removal, dismissal or restoration changes eligibility without incrementing a counter or rewriting the original score. For example, 5 and 4 average 4.5. Reporting the 5 leaves 4. Dismissing the report restores 4.5.

Run the extracted Run.ps1 with -Root pointing to WattHood. The verifier runs backend tests, the original review database checks and the new moderation checks with one dedicated test replica set prompt. The test transactions increment version counters on accounts, sessions and grants to serialize access changes. The database verifier drops only its generated empty-at-start database. An abrupt interruption can leave a temporary database. Confirm ownership before cleanup.

## Before public integration

Define the shared permission, explicit admin grants, retention and audited access policies, notification rules and public text policy. Add authenticated routes, origin checks, rate limits, reconciliation for historical data and an admin work queue. Verify indexes, least-privilege database access, query performance, cross-account isolation, concurrent state changes and browser behavior. Model middleware cannot prevent direct database writes. No app activation or live payment changes are part of this batch.
