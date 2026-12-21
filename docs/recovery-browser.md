# Browser checks for recovered bookings

Phase 6, Stage 19, Batch 6. This verifier runs the actual React routes and Express application on a private loopback port. It adds no routes to the deployed app. The previous recovery API suite runs first in its own temporary database.

## What the browser exercises

The verifier seeds a synthetic confirmed booking and a matching checked-in session after the end of the reservation. One controlled worker pass cancels both. In-app delivery creates one unread row per participant. The driver and the host each run in a new browser profile with separate login credentials.

1. Sign in through the email and password form. Follow the notification bell with one unread row.
2. Check the generic cancellation wording and role-specific link. Mark the notification read. Verify the empty unread filter and return to all notifications.
3. Open the link. Check the exact cancelled reference in driver details or the highlighted host history row. Confirm that the reservation offers no charging or booking actions.
4. Load a saved charging URL in a new document. A cookie refresh restores the session. Check the cancelled status, correct role and absence of action controls.
5. Reload notifications and verify that the read state persisted. The server independently checks recipient isolation, both read timestamps, slot release, a single recovery receipt and a single processed outbox event.

The inbox, reservation and charging pages are checked for document-level horizontal overflow at 1280 and 390 CSS pixels. These are browser viewport checks. They do not establish touch behavior on a physical phone, visual polish, accessibility or coverage of other browser engines. External font requests are blocked, so the checks use available fallback fonts. Separate controls in the API suite cover exact location denial, a permitted location lookup, an incident hold and notification opt-out.

## Isolation and cleanup

Run scripts/Verify-RecoveryBrowser.ps1 with installed project dependencies, desktop Chrome or Edge and a dedicated disposable test replica set. The verifier checks the test name, replica-set primary and empty database before creating fixtures. It starts the local app only after the recovery worker has stopped. No production scheduler, mail, payments or real charger operations are activated.

The build uses a temporary folder, disables Vite environment file loading and uses a same-origin API. Browser profiles use new temporary directories. The test controller receives a random single-use login claim via a fragment and clears the fragment. Requests require the local host and origin. Only a small allowlist of API paths is served. No remote debugging port or existing browser profile is used. The verifier removes the profiles after the runs, revokes the two synthetic logins on success, closes the server and drops the owned test database. The PowerShell wrapper removes its build folder and restores environment settings.

A failed check identifies its role and phase. A fresh browser profile may receive a 401 during initial login restoration. Expected denials in the API suite also include 404 and 409. Wait for the final result. A launch failure can indicate a managed browser policy or nonstandard executable location. Set WATTHOOD_BROWSER_PATH only to a trusted Chrome or Edge executable. Avoid disabling OS or browser security settings. Retry with the installed verifier. After a forced system interruption, check for leftover synthetic test resources before rerunning.
