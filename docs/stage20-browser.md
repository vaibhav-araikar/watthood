# Step 309 · Local browser verification

Use the same project dependencies, Git, OpenSSL and Node installation as Step 308. Commit the verified Step 308 files before starting. The ZIP's Run.ps1 installs and verifies in one operation. To rerun after installation, use the following command from the repository root.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingBrowser.ps1
```

On Windows the verifier searches the usual Chrome and Edge installation directories. If necessary, set WATTHOOD_BROWSER_PATH to the absolute path of a trusted chrome.exe or msedge.exe for this PowerShell session. The verifier runs headless. You need no database URI, personal credentials, internet login or manual interaction. If a browser policy prevents the test, use an approved test machine and leave the policy intact.

## What runs

The PowerShell runner exports HEAD, overlays the two updated routing scripts and three new browser scripts, and links installed dependencies into a temporary snapshot. It runs the deployment, routing and controller tests, builds the customer and admin applications and repeats the Step 308 HTTPS checks. It then starts a fresh browser profile against both origins on loopback. The browser connects through inherited pipes and trusts the temporary public key only for this browser process. It needs no new certificate in the OS trust store or hosts-file edit. Browser background networking and metrics upload are disabled through launch switches. Desktop software can have its own platform telemetry. These checks monitor the application tab and do not prove machine-wide network isolation. The browser profile is removed on normal success and on handled failures.

| Browser check | Expected result |
| --- | --- |
| Customer and administrator forms | A synthetic sign-in on each origin returns a local 404, shows the preview denial and clears the password. The admin form clears the one-time code too. |
| Navigation | The customer account creation link and direct reload render the registration form. The admin root reloads without an active login. |
| Protected URLs | Driver and host charging URLs show a session recovery error, including on reload. Retry makes one more denied refresh. No charging controls appear. |
| Layout | At 1280 by 900 and 390 by 844 CSS pixels the documents fit horizontally. Form controls remain inside the viewport width. |
| Missing chunk | A request for a missing JavaScript file returns a non-cacheable JSON 404. This check does not exercise recovery after a real deployment with stale chunks. |
| Console | Exceptions, console errors, unexpected denied requests or API calls fail verification. The expected 404s and the specific Google Fonts stylesheet denial are recorded separately. |

The Step 308 local listener now explains closed sign-in and refresh attempts. It discards the synthetic form submissions without forwarding them. Browser mode has no API upstream. The standalone routing rehearsal continues to exercise disconnected health and synthetic responses. The routing verifier now exports its test certificate and bundle helpers. Production application pages and APIs are unchanged.

The local security policy blocks the external Plus Jakarta Sans stylesheet. A font fallback note is expected when Chromium reports that block. Review font delivery before hosted staging. The mobile dimensions are simulated in Chromium. This does not establish physical device behavior, accessibility, successful authentication or live deployment readiness.

## Result and next work

Wait for the final Step 309 PASS after snapshot removal. The release hold remains in effect. If verification fails, record the failing phase and browser name, keeping credentials and profile contents private. After a forced interruption only remove temporary WH309 profiles and WH19 snapshots you have confirmed belong to this run. Never follow dependency links into a project folder.

The next proposed work is private hosting configuration, origin and DNS planning, and a rollback procedure. Keep customer and admin authentication, deliveries, workers and payments closed until separately verified.
