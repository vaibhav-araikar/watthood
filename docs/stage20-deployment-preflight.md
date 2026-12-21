# Stage 20 deployment baseline

Phase 6, Step 304. The first deployment check records which features are deliberately closed before staging work begins. A passing baseline leaves the release on hold. It does not authorize publishing a web app, changing environment settings or connecting to live data.

## Run from the WattHood root

Use the same Git checkout and installed dependencies as the Stage 19 checks. Commit the Stage 19 milestone first. Keep the shared package and dependency manifests in sync with HEAD. Use a dedicated disposable test replica set. Never enter production credentials or paste the URI into chat.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-DeploymentPreflight.ps1
```

The verifier uses the Stage 19 snapshot helper to export committed application source into temporary storage. It uses installed dependencies through temporary directory links. The new preflight scripts run from the working tree. It builds both Vite applications with project environment files disabled and a relative API base. It checks the HTML references, main script budgets, known private or development markers and the admin noindex directive. These pattern checks do not replace a secret scan or access controls. No real Maps credentials are used.

Only the HTTP phase asks for the test URI. It imports the Express application in production mode, binds to 127.0.0.1 on an ephemeral port and uses two synthetic HTTPS origins and an untrusted origin. It selects a random test database name, disables automatic model indexes and collections, checks replica set membership and verifies the database has no collections before and after the connected checks. It never calls dropDatabase. The test does not start the production server bootstrap or run index migrations.

| Check | Expected baseline |
| --- | --- |
| Customer and admin | Separate production builds with local assets, an entry script at or below 500,000 bytes each, and same-origin API references |
| Health | HTTP 503 before connecting, 200 while connected and 503 after disconnecting |
| Origins | Credentialed access for the two configured test origins. No allow-origin header for the third origin |
| Closed customer endpoints | HTTP 404 for login, registration, nearby discovery, bookings, notifications and session lookup |
| Closed administrator endpoints | HTTP 404 for login and operations overview |

A 404 here means the feature is unavailable. The final PASS confirms this specific starting state. If a route opens unexpectedly, inspect the change before revising the test. Logs identify the failed phase without printing the MongoDB URI. Let the cleanup finish. A forced interruption can leave temporary files under WH19 in the system temp directory. Never follow dependency links when removing leftovers.

## Release holds and next work

- Customer APIs in backend/src/app.js and admin authentication in backend/src/middleware/adminAuth.middleware.js currently require development mode. Keep these guards intact until a separate staging policy and tests are reviewed. Never use development mode on a public server.
- backend/src/config/db.js can fall back to watthood_dev. Require an explicit isolated database and validate configuration before any server connection or index work. The startup code in backend/src/server.js needs a separate index and shutdown rehearsal.
- The customer build expects /api/v1 and the admin calls /api/v1/admin on its own origin. Each prospective site needs an HTTPS API proxy with a suitable path allowlist ahead of its single-page fallback. No proxy or provider is configured here.
- Verify hostnames, cookies, trusted origins, rate limits, HTTPS, deep links, Maps restrictions, monitoring and rollback in isolated staging. Login, authorization and session recovery must pass end to end before considering release.
- Booking, charging, recovery workers, simulations, live notifications and financial operations remain independent decisions. Do not copy test switches into a deployed environment.

Stage 20 stays open. The next batch should validate the staging configuration and database selection before boot.
