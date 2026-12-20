# Admin audit dashboard

Step 291 supplies a standalone, read-only admin preview. It uses the Step 290 controlled HTTP endpoint, synthetic records across all eight sources and a disposable test login. The default admin entry point and production API remain unchanged. No dependencies or environment files are added.

## Run and inspect

Run Run.ps1 with the WattHood root and the -Browser switch. Only use a dedicated MongoDB test replica set. The verification script runs the backend and admin tests, normal admin build, separate audit build, isolated HTTP checks and dashboard smoke checks. Without -Browser it closes automatically after the checks.

Open the private PowerShell link in a local browser. Keep the terminal open. The link contains a temporary key and must stay private. Press Enter in the terminal once finished. Wait for confirmation that the session was revoked and the temporary database was removed. The listener also closes after 20 minutes at the prompt. Avoid force-closing the process, which can interrupt cleanup.

| Check | Expected result with the supplied fixture |
| --- | --- |
| First load | 22 events for the last 24 hours, 7 sensitive reads, 2 suspensions and 1 flagged admin |
| Next twice | 8 events on each of the first two pages and 6 on the last, with Next disabled |
| Previous | The prior page is requested with fresh access checks. Returning to page one starts a new snapshot |
| Select Reviews | 5 events. Security counts continue to cover all areas |
| Last hour | 2 review events, or 13 events with All areas |
| Last 7 days | 27 events with All areas |
| Rapid reads | Open a marked event to see masked references and the threshold. Escape closes the dialog |
| Refresh | Current filters remain and pagination restarts |
| Lock or reload | The dashboard clears its data. Reopen the original terminal link for another view |

The activity times use India Standard Time. The table abbreviates masked admin references. The event details show full opaque references. A rapid-read flag applies to an admin who made at least five sensitive reads within ten minutes in the selected window. It can appear on any event by that admin. It does not trigger an account action.

## Privacy and boundaries

The temporary server listens only on IPv4 loopback. The browser removes the link fragment, keeps the preview key in memory and sends it only to the same origin. The server substitutes a synthetic admin token for the controlled endpoint. It never includes the token in the build or browser responses. Browser cookies and persistent storage are unused. Signing out of another app does not affect this synthetic session.

The dashboard locks on page exit, after 15 minutes from opening, or on an authentication, permission or disabled-endpoint response. Lock clears the displayed session. Anyone with the original link can reopen the preview until the server closes. Stopping the preview revokes its synthetic login. Cursors stay bound to the same server login. Concurrent changes or unavailable data clear the displayed result and require a fresh request.

The controlled API permits 30 requests per admin per minute. The startup checks use six successful reads. If throttled, wait one minute before retrying. Test fixtures are bounded, the browser checks are separate from the automated smoke checks and no public access or live alerting is enabled.
