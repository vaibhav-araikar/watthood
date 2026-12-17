# Charging module milestone — Step 250B

## Scope
Manual EV-specific metering, driver check-in, persistent short-lived authorization, private sanitized evidence, independent driver verification, transactional start/stop/completion, occupancy and reservation protection, verified energy in integer Wh and electricity subtotal in integer paise. Driver and host pages use the Electric Forest design and booking-based recovery. No hardware control or payment collection is implied.

## Evidence before final rerun
User-reported results: 691 backend tests, 127 frontend tests, zero failures; controlled charging service and HTTP checks passed; both frontend builds passed. Latest main frontend chunk 472.89 kB (149.79 kB gzip). Browser launcher reported correct completed fixture electricity subtotal, occupancy and slot release, and temporary database removal. Individual manual UI checklist items were not separately reported. These are prior results, not a claim that the final rerun has passed.

## Final verification
Run `powershell -ExecutionPolicy Bypass -File scripts/Verify-ChargingModule.ps1` from the repository root. Use only a dedicated test MongoDB URI/account with permission to create and remove isolated test databases. Do not use production credentials. The verifier runs explicit backend unit test glob, launcher syntax check, booking reservation/lifecycle/API and admin-host safety database checks, charging service and HTTP checks, frontend tests and production build, admin build, main bundle budget (500 kB decimal), separate charging chunks, and dependency audits for backend/frontend/admin. Audit network failures or advisories block the milestone. It does not install dependencies, alter .env, start the interactive browser launcher, commit or push. Environment variables are restored on exit. Existing API tests check disabled gates, role isolation and controlled activation; no production activation is performed.

## Release blockers and deferred work
Administrative cancellation/start race coverage, forced post-write rollback coverage, automatic stale confirmed-booking reconciliation, evidence retention/deletion policy, distributed rate limiting, full dispute resolution, payment and payout integration, platform fee policy, real-time notifications, and separately recorded manual UI acceptance checks remain outstanding. Do not enable production booking or charging routes based on this development milestone alone. Physical charger operation is manual and outside API control.

## Acceptance
Final automated verification is pending until the local verifier exits successfully. Record its output and commit the two milestone files after review. Do not commit temporary credentials, test URI, evidence fixtures or local configuration.
