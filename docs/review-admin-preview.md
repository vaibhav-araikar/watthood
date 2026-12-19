# Admin review moderation preview

This standalone preview uses the controlled review APIs, synthetic reviews and a temporary moderator. It leaves the regular admin build, application routes and public reviews unchanged. A decision labelled Published affects only the isolated test database.

## Run and verify

From the extracted patch, run Run.ps1 with -Root pointing to WattHood and -Browser for interactive checks. Use a dedicated MongoDB test replica set with transactions and permission to create and drop temporary test databases. Keep the connection string and temporary link private. The automatic and interactive runs use separate random databases. Close the browser tab when finished.

1. Open the admin link in a private window. The starting queue has nine reviews, including three pending and two reported. Comments stay hidden until inspection.
2. Select Reported, choose the spam example and inspect it. Choose Remove, select Spam, then cancel. Check that the count remains two. Confirm the same decision and check that only one reported review remains.
3. Select Pending and inspect the five-star example. Publish and confirm. Two pending reviews should remain. Check the published review and its decision history.
4. Change the direction filter, refresh the page and verify that no comment is open. Inspect again, switch tabs and return. The comment should be hidden.
5. Press Enter in PowerShell. The verifier checks for a decision on each required state, corresponding inspections, role-specific rating totals and unchanged original submissions. An early Enter lists missing decisions. Q cancels. Wait for the database removal message.

## Privacy and limits

The server listens on loopback, checks host, origin, activation, permission and login, and serves only the separately built preview. A random temporary key is removed from the URL fragment and kept in tab session storage for reloads. The seeded login expires after 30 minutes. A refresh does not extend it.

Queue entries omit identities, comments, booking data and session identifiers. Only the latest ten decision events are shown. The fixed test queue rejects more than 50 records. Hidden includes both removed and rejected reviews. The summary counts cover all directions. The direction filter applies to the queue.

Opening a comment creates an inspection audit record. The view hides comments on selection changes, refresh, tab hiding, submission and after 14 minutes. The server checks for an inspection within 15 minutes tied to the same revision and login. Resolve a conflict or ambiguous response by refreshing and inspecting the current state before deciding again. The UI never automatically retries writes.

The preview uses synthetic grants and historical events. Production authorization, public display, a paginated operational queue and public rollout remain outside this batch.
