# Step 295 · Platform settings dashboard

This preview uses the controlled settings API and a dedicated test replica set. The standard admin build, production routes, discovery, booking logic and payment fees stay unchanged. The dashboard lives in admin/src/settings and has a separate Vite entry point. No extra dependencies are required.

## Run locally

From the extracted patch, run Run.ps1 with -Root pointing to the WattHood checkout. Add -Browser for an interactive session. Verify.ps1 accepts the same options for repeat checks. Use only a dedicated MongoDB test replica set at the secure prompt.

The verifier runs backend and admin tests, the normal admin build, the isolated settings build, the settings HTTP suite and a preview that checks both roles. It verifies three changes and five reads before opening the optional browser session. The demo starts on revision 3. The launcher binds to a temporary port on 127.0.0.1 and expires after 20 minutes. Closing it with Enter checks the revision count, revokes both synthetic sessions and removes the temporary database. The PowerShell verifier removes the temporary build. Forced process termination can interrupt cleanup.

## Browser checklist

1. Open the manager and read-only links in separate tabs. Keep both links private. Anyone with a link on the same machine can use its access until the preview ends.
2. Check that the reader sees six settings and the same history as the manager. The reader has no editing controls.
3. As manager, try a maximum radius below the default, then try 17 minutes for minimum notice. Each should prevent review. Discard the draft.
4. Set the default radius to 15 km. Review the old and new values, select Operations and save. Refresh the reader tab to see revision 4.
5. For a conflict test, open the original manager link in another tab before saving a second edit. Save different edits from both tabs. The stale tab must show the newer values and the proposed changes. Use latest discards the draft. Restore my draft copies only edited fields and requires another review and reason before saving.
6. Select Lock in each tab. Refreshing a locked page should keep it locked. Press Enter in the terminal after testing. Automated checks do not certify manual acceptance.

## Recovery and privacy

The browser clears the link fragment on initial load, uses a temporary key in memory and requests private data without cookies or local persistence. Lock clears the current view. It does not revoke the original link. The preview maps each key to a synthetic login only on the server. The API enforces grants and records reads and edits. The dashboard validates snapshots, change history and save receipts, shows up to ten revisions in India time and hides private error responses.

An uncertain write can be retried with the same command and request ID while the tab remains open. After a confirmed write, only the read is retried. Check history before re-entering an edit after a tab closes. A revoked or denied login locks the view on the next request. The sandbox stops accepting edits after 500 revisions. This preview does not change live settings or provide a production grant-management workflow.
