# Backend logging and HTTP errors

Phase 6 · Stage 20 · Step 317 · Batch 14. Baseline 43d4e2f2bf81682fd2ad14b63714cf3f0b8058a1.

**Release HOLD.** No cloud or database action is authorized. Run `node scripts/backendLogging.mjs --verify` from the project root for the offline checks. The Windows wrapper is `scripts/Verify-BackendLogging.ps1`. The verification uses Node built-ins and requires no .env, backend package installation, database or listening socket.

## Observable changes

| Location | Result |
| --- | --- |
| Application request logging | Morgan keeps method, status and duration. The path token emits the shared health route only on an exact path match. Every other path becomes [redacted]. Query strings, route parameters and arbitrary path fragments are omitted from this token. |
| Database connector | The normal connection success message remains. The selected database name is no longer logged. Connection settings are unchanged. |
| Development server | The startup banner is fixed. It no longer interpolates the configured endpoint or environment. Listener errors retain EADDRINUSE, EACCES or EADDRNOTAVAIL. Unknown codes become Error. The server startup catch emits a fixed failure label. |
| Unknown route | 404 with success false and the existing Route not found message. No URL is echoed. |
| Error before headers | Use the first integer in 400–599 from statusCode, then status. Missing or invalid values fall back to 500. A throwing status accessor yields 500. Numeric strings are invalid. Only the numeric result appears in the middleware diagnostic. |
| Error after headers | Send no further response. Hand off a fresh error with a fixed message and stack to the next handler for cleanup. The original object, its headers, cause, stack and custom fields are deliberately excluded. |

For 4xx responses the existing JSON message is Invalid request. For 5xx responses it is Internal server error. Both keep success false. Controllers that send their own responses do not pass through this middleware. The after-headers change means downstream diagnostics no longer receive the original exception. Use synthetic reproductions to investigate failures.

## Verification boundary

The Step 316 chain covers 83 prior cases. The additional 20 cases load the real error handlers, check handler registration order, exercise the actual Morgan token callback and use the existing simulation for startup, listener and staging behavior. The tests substitute Express, Morgan, the database, HTTP, workers, third-party services and environment values. No installed project dependencies or real user data are used. The runner prints suite counts or numeric test positions, without forwarding raw test output.

The reviewed paths do not cover every controller, import-time exception, dependency, external proxy, system log, retention policy or monitoring service. Verify these separately before opening traffic. The staging health listener and its outer 404 remain unchanged. No login, payment, charging, migration, notification or deployment capability is enabled. Step 316's review document describes the earlier revision. This review supersedes its observations about request paths and database-name logging.
