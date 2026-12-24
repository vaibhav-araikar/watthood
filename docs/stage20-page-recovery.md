# Manual page recovery

Stage 20, Step 329. The customer and administrator entry points install
the same local listener and scoped stylesheet before rendering React.
Both apps build independently. The parity test checks both copies.

## Behavior

A recognized Vite dynamic import failure or a matching module or stylesheet
resource error can show one dialog outside the React root. Only same-origin
hashed JavaScript and CSS paths under /assets/ qualify. The notice uses
fixed text, never the browser error or URL. It never stores draft fields,
submits a form, sends analytics, retries an API action or reloads on a timer.
Normal error propagation remains intact. A module error can have causes
other than a version switch.

Stay here has initial focus. It and Escape dismiss the notice. Only a trusted
activation of Reload page asks the browser to reload this URL. A reload can
discard unsaved work. App error boundaries, navigation or a failed React tree
can also discard a draft. No state restoration is promised. A page whose
initial script never ran, or a tab already running an older build, cannot
receive this handler retroactively. Older releases can still require a
manual browser refresh.

## Verification

From the repository root run node --test scripts/pageRecovery.test.mjs.
The Step 329 installer also runs the existing routing, hosting, packaging,
font and browser checks in a disposable snapshot before applying edits.
scripts/verify-page-recovery.mjs requires that isolated built snapshot, a
browser executable and the same production environment as the existing
browser verifier. It uses local HTTPS, checks a missing script and closed
health endpoint, and injects representative Vite events into the two login
pages at 1280px and 390px. It checks the notice, focus, dismissal, a synthetic
draft and a deliberate reload. The event injection exercises the UI. A
genuine route import failure across two released builds still needs a
separate test.

Keep the CSP, inactive asset denials and private release controls unchanged.
No database, provider, authentication or worker activation is authorized.
Release HOLD. Authorized spend INR 0.
