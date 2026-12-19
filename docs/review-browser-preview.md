# Step 274 | Driver and host review preview

This batch adds a standalone React and CSS preview of the reviews experience using the controlled Batch 3 HTTP service. No normal frontend or backend route changes. No public access, real account login, live payment operations or admin credentials. A temporary Vite production build uses existing frontend dependencies and a new empty output directory. A loopback Express server serves that build and the API on a random port.

## Verification

Run Run.ps1 from the extracted ZIP with -Root pointing to WattHood. It installs the files, runs backend and frontend tests and the normal website build, then compiles the review preview and prompts once for a dedicated test replica set. Automated checks verify the initial roles, independent scores, duplicate submission handling, history recovery and reporting through HTTP. Add -Browser to launch a fresh fixture after those checks. For a repeat run, substitute Verify.ps1 with the same arguments.

Never enter a production URI. All sites, participants and sessions are synthetic. No real visit is required. Temporary links are private and expire after about 15 minutes. They carry random access handles in the fragment. The browser strips the fragment and stores the handle in tab session storage for reload. The server maps handles to short-lived account JWTs. Keep the original links out of screenshots, logs, shared reports and Git. Use only synthetic comments. Close both tabs after verification.

## Browser checklist

1. Open the full driver and host links in separate tabs. Check the role labels and Cedar Court session. Both sides see four published ratings initially. The driver sees 4.5 and the host sees 4.8. Received rows exclude identities and comments.
2. Pick stars with the mouse or keyboard. Check that the submit button stays disabled without a rating or with over 500 characters. Submit a driver review and reload. The rating appears as pending under Sent. Verify the other role's published count stays unchanged.
3. Submit a host review, reload and check Sent again. Confirm the host and driver scores remain independent. Check the layout on a narrow window.
4. Optionally open a flag, cancel once, then send a report. The reported score disappears from Received and the count drops by one. The synthetic preview never issues a moderator credential. Moderation and publication are separate.
5. Wait for both submission confirmations, then press Enter. Early Enter keeps the preview open and lists any missing submissions. Q followed by Enter cancels. The verifier confirms two pending reviews, one per direction. It cannot certify every manual check.

## Limits

The fixture helper supplies a fixed five-session history and allows submission on the latest one. The four older pairs of published reviews are seeded directly. In this preview Sent uses pending for a submitted score that is not currently published. The receipt represents intake only. The general application still needs authenticated eligible session discovery, paginated sent history, moderation tools, deployment controls and independent acceptance.

The process removes its newly generated test database after success, cancellation or a caught failure. PowerShell cleans up the temporary build. If forcibly terminated, inspect only the dedicated test cluster and confirm ownership before removing any leftover resources.
