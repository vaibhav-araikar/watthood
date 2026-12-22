# Backend configuration review

Phase 6, Stage 20, Step 316, Batch 13. Reviewed at main 1d78fbfcb9e02439beafc523a61c9f841a0b9d5a.

**Release HOLD.** Provisioning and spending remain blocked. No production mode was added. This check needs no live credentials, account access, domain or installed backend dependencies.

## Run the offline review

From the existing project root run `node scripts/backendConfiguration.mjs --verify` or use `scripts/Verify-BackendConfiguration.ps1`. The runner repeats the Step 313, 314 and 315 suites, then runs the 32 cases in `scripts/backendConfiguration.cases.mjs`. A partial or skipped suite fails verification. A nonzero result requires review. Share only the suite summaries and failed case numbers.

The installer checks 30 inputs and five new files at the pinned revision. The standalone test command checks the working files and can be repeated after commit. It does not repeat the installer’s Git baseline check. Run it only on reviewed project code.

## Startup decisions

| Input | Observed behavior | Operational consequence |
| --- | --- | --- |
| No staging marker and absent or development NODE_ENV | Local dotenv may run. The result must be development with the marker still absent. | Keep development credentials separate. A dotenv file cannot select staging. |
| Development | A declared staging host or the staging database name is rejected. The ordinary connection needs a URI and defaults to watthood_dev. | This check cannot establish account ownership or prove that a development URI points at a separate cluster. |
| Production NODE_ENV with explicit staging marker | Startup policy checks the environment and the health entry checks it again. No dotenv. | Only the restricted health entry is selected. |
| Production NODE_ENV alone, production marker or other unsupported pair | Startup rejects the environment. | There is no general production start path in this revision. |

The policy requires a valid port, the exact staging database, a matching SRV seed, two distinct HTTPS origins including the administrator origin, and separate formatted JWT and OTP secrets. It restricts test flags, admin auth, delivery modes and listed test or delivery credentials. It cannot establish real secret quality, origin ownership, DNS, TLS trust or access control. The Step 313 example uses loopback port 5000 and a narrower SRV format without query parameters. Some settings accepted by startup still fail that earlier check.

## What the cases exercise

- The actual server entry reads the access token secret before choosing the staging branch. The application, services and models have static imports. Their real initialization effects require independent review.
- The staging branch disables automatic creation and indexing before connection and requests TLS. It checks the returned database name, replica set, writable primary and ping. The real schema and catalog checks run against synthetic copies of the 23-collection, 52-index plan before the simulated bind. The doubles do not prove deployed model or Atlas state.
- An early return skips the normal listener, explicit indexing and worker startup. Several explicit index calls sit outside the development conditional and depend on that return. Preserve it in future refactors. Migration stays separate. Keep migration settings out of the web process.
- The application registers customer routers in development and both admin routers in either mode. Registration alone says nothing about authorization. The staging wrapper binds to 127.0.0.1 and forwards only the exact GET health request. Other tested paths, methods and query variants receive 404 with no-store. Do not expose the general application listener. Review admin route guards before any expansion.
- A simulated GET /api/v1/health returns 200 on a connected application and 503 after a disconnect. Step 315 expects a proxy 502 while the backend is off. A successful simulation changes neither the proxy nor live state.
- Development explicitly initializes indexes. The booking scheduler and notification worker require development, the explicit booking test switch and a matching wh_test_ database name. Only doubles start in these tests.
- The tests exercise connection and readiness errors, listener failure and repeated termination signals. They check specific startup, listener and shutdown messages. The development connection logs its database name. Request logging uses the path without query strings, which can still include identifiers. Review path data, middleware, error names and codes, cleanup failures and retention before enabling real traffic.

## Evidence boundary

The fixture evaluates the reviewed server, startup, policy, database, application, booking utility, staging health and staging indexes modules in fresh Node VM contexts. It supplies fake process state, dotenv, Mongoose, catalog data, Express, request dispatch, HTTP, secret providers, services, models, workers, route modules, middleware and the example shared health path. It never opens a socket or loads a real .env file. The VM is a test harness for trusted code.

This leaves real middleware behavior, admin access, the shared constant at runtime, driver behavior, live indexes, certificate trust, private connectivity, billing and teardown unverified. No backend, migration, login, notifications or cloud resources are activated. The next proposed review covers logging and error handling.
