# Stage 20 staging startup

Step 305 adds a health-only staging path to the existing server. No hosted service is created. Customer sign-in, administrator sign-in, schedulers, external deliveries, financial operations and production deployment stay closed.

## Local development and staging

Local developers can keep their existing backend .env file with NODE_ENV=development. Without a deployment marker the local bootstrap can read that file. A missing or unsupported mode fails before connection. The development database default is retained only in the development path. Do not point a development URI or an account with development privileges at a staging or commercial deployment.

Staging uses externally supplied process variables. It never loads a local .env file. The following table documents the configuration contract. Do not put these values in a shared file or use them for the verification prompt.

| Setting | Requirement |
| --- | --- |
| NODE_ENV and WATTHOOD_ENV | production and staging, respectively |
| PORT | Canonical integer from 1 through 65535. The listener binds to 127.0.0.1 only. |
| MONGODB_DB_NAME | Exactly watthood_staging |
| STAGING_MONGODB_HOST | Independently configured lowercase Atlas SRV hostname under mongodb.net |
| MONGODB_URI | Credentialed mongodb+srv URI matching that hostname. Use a slash followed by an empty path or watthood_staging. Percent-encode non-unreserved credential characters. Optional query parameters are retryWrites=true, w=majority and a simple appName, each at most once. |
| CORS_ORIGINS and ADMIN_ORIGIN | Exactly two distinct canonical HTTPS domain origins separated by one comma, no whitespace or trailing slash. Use the default HTTPS port. ADMIN_ORIGIN must be one of the two. |
| JWT_ACCESS_SECRET and OTP_HASH_SECRET | Independent random secrets, each encoded as 64 hexadecimal characters. The validator rejects repeated byte placeholders. |
| Test and delivery settings | Leave test switches and ADMIN_AUTH_ENABLED unset or false. Leave delivery modes unset or disabled. Remove test database, test authorization, mail credentials and admin TOTP keys. |

The staging connector forces TLS, disables automatic collection and index creation, checks the selected database and requires a replica set primary and a successful ping. Only an exact GET to /api/v1/health reaches Express. Other paths and methods return 404. Database connection loss produces 503. The listener and database connection close together on SIGINT or SIGTERM. Health reflects Mongoose connection state. It does not prove application feature readiness.

A configured hostname and name check cannot establish database ownership or privileges. Use a separately provisioned staging cluster, restricted credential and independent host configuration. This step does not provision those resources. A real production environment is deliberately unsupported. Do not deploy the loopback listener as a public service.

## Verification and limitations

Run scripts/Verify-StagingStartup.ps1 from the WattHood root after installation. The runner overlays only the six candidate backend files on a temporary export of HEAD, checks for changes during the run and reuses installed dependencies. It runs backend tests, deployment checks and both isolated builds. Enter a dedicated disposable replica set URI once. No staging credentials or environment changes are needed.

Fresh child processes intercept the first Mongoose connection call from the actual server entry point. They verify local selection, invalid-mode rejection, the required staging target, TLS and disabled index initialization without contacting the example host. A separate exercise uses the real connector and listener with a random wh_test_startup_ database name, the test URI's transport settings and an ephemeral loopback port. It checks the primary, empty collections, response restrictions, connection loss and repeat shutdown. It never drops a database. The Stage 20 baseline also runs in its own empty test namespace.

The verification does not test actual Atlas SRV resolution, a remote TLS handshake with staging credentials, real process signals on a host, hosted routing or client login. Next, rehearse an explicit index plan and the staging readiness checks before opening any application route.
