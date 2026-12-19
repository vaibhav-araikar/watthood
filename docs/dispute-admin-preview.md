# Step 282 · Dispute administration

This separate admin build uses a temporary MongoDB replica set database, synthetic participants, an investigator and a supervisor. It does not change the normal app, send notifications, move money, issue refunds or suspend accounts. An invitation records permission for the synthetic booking counterpart. There is no external delivery.

## Running the checks

Use Run.ps1 with -Root pointing to WattHood. For an interactive run add -Browser. Verify.ps1 can repeat the checks after installation. Supply only a dedicated test replica set URI at the masked prompt. The verifier runs backend tests, admin review and dispute tests, the regular admin build, the isolated build, the controlled dispute HTTP verifier and the automated admin preview. It then optionally starts a separate fresh preview.

The server binds to a random IPv4 loopback port. Each run checks for a new empty test database with a random name and checks indexes before serving. The verifier drops its own database and removes the temporary frontend build. Avoid forcibly closing the terminal during a run. If the process is interrupted, check for incomplete cleanup before starting another run.

## Browser checklist

1. Open the full Investigator link. The five test cases include a meter dispute with a photo. Select Meter reading, then Claim case, Start investigation and Inspect case.
2. Optionally choose Invite participant. This records the invitation. A safety, conduct or charger access report does not offer this action.
3. Open Reporter · Response 1. Check the synthetic meter image. The decision form appears after opening every listed response.
4. Select an outcome and enter a short synthetic finding. Choose Resolve case. Try Cancel once, then Confirm resolution. Check the audit history and the resolved filter. The finding remains private.
5. Optionally open the Supervisor link in another tab. Select Charger access, choose Investigator and click Assign. Verify the investigator can start the new assignment. Keep the main meter case with its original investigator for the guided run.
6. Press Enter in the terminal to check the meter resolution and audit entry. An incomplete case keeps the server running. Enter Q to cancel. The terminal checks stored results, not every visual step.

Use each private link only in its own tab. The temporary admin sessions last about 30 minutes. The browser removes the fragment and keeps only a random preview handle in tab storage. The server retains admin bearer tokens. Never share the links. The launcher requires test mode, the dispute API and service switches, and DISPUTE_DESK_TEST_ENABLED. It sets these inside the preview process only.

## Scope and access

The preview-only queue uses an authenticated admin session, a current role-bound dispute grant and the two synthetic desk aliases. Assignment targets are returned only for the supervisor with assignment permission. Queue records contain case references, categories, effective state, timestamps, desk ownership and a limited event history. They exclude reporter identity, descriptions, response content, images, private findings and login data. The fixed fixture rejects more than 50 cases or 500 rows per event source. It is not a paginated production inbox.

Claiming, assignment, inspection, invitations, response retrieval and decisions use the existing Step 280 routes. Only the current investigator can retrieve private material. The server checks revision, current login, authority and freshness on each protected operation. Resolution checks every stored response in the same transaction. A newly submitted response can block a pending decision. An outstanding invitation by itself does not block resolution. A logged inspection establishes access only.

Changing cases or filters, hiding the tab, refreshing and opening audit history clear inspection details and unsaved findings. Reinspect to continue. The visible inspection is cleared after 14 minutes and checks for changes about every 20 seconds. Already displayed content cannot be remotely retracted. The server independently enforces its 15-minute inspection window. After a network failure, refresh the queue and check the audit history before making another decision.
