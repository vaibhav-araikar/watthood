# Step 310 | Private hosting plan and paired rollback

Release status is **HOLD**. This exercise runs locally. It does not provision infrastructure, publish assets, start a listener, connect to MongoDB or open sign-in. No provider is selected. The plan uses reserved example names and cannot be applied.

## Run and verify

Commit Step 309 first. Use the existing Git, Node and installed project dependencies. Run the ZIP's Run.ps1 from the WattHood checkout with -Root pointing to that checkout. After installation, rerun with the following command.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingHosting.ps1
```

The runner exports the current commit, overlays the hosting scripts and example, links dependencies, runs the preflight, routing, browser controller and hosting unit tests and rebuilds both web apps in temporary storage. Browser controller tests run without launching a browser. Use Step 309 for the separate HTTPS browser checks. To inspect just the offline plan, run `node scripts/stagingHosting.mjs`. The command takes no arguments. Keep credentials out of the example.

The console prints the two file counts, entry sizes and a local paired build ID. It includes the source revision, validated plan and the SHA-256 inventory of both builds, including lazy chunks. A changed revision can change the ID even for identical assets. The ID supports comparisons within the rehearsal. It gives no proof of publisher identity.

## Proposed private staging boundary

Use a single private host for the first rehearsal so the reverse proxy can reach the existing loopback listener. This creates a single point of failure. A split deployment would need a separate decision about authenticated backend transport.

| Component | Configuration for review |
| --- | --- |
| Access | Restrict ingress to approved private network clients on TCP 443. Deny public ingress and direct access to the application port. Restrict operator access separately. |
| Private DNS | Map app.stage.example.test and admin.stage.example.test to the same private endpoint in the example. Choose real owned names separately. Verify resolution from permitted clients and absence of public exposure. |
| TLS | Use certificates trusted by the intended clients for both exact names. Verify renewal, expiry alerts and the response to unknown names. Reject unknown Host values and mismatched TLS names. |
| Customer | Serve frontend/dist only on the customer origin. Allow the customer routes validated in Step 308 and preserve query strings on reload. |
| Administrator | Serve admin/dist only on its own origin with indexing disabled. Keep customer routes off the admin host. |
| Both sites | Use the exact asset inventory and correct MIME types. Keep HTML revalidated, block dotfiles and source maps, and return a JSON 404 for missing chunks and closed APIs. Keep the local font fallback until font delivery is reviewed. |
| Backend | Forward only GET /api/v1/health to 127.0.0.1 on port 5000. Strip credentials and cookies. Enforce the Step 308 response allowlist, timeout and size constraints. Preserve 200 and 503. Refuse redirects. |
| Application | Use production Node mode, staging application mode, exact customer and admin origins and the exact admin origin for administrator requests. Leave authentication, workers, external delivery and payments closed. |

Only reference names appear in the plan. The verifier supplies temporary values to the project startup validator in memory. For future private hosting, manage STAGING_MONGODB_HOST, MONGODB_URI, JWT_ACCESS_SECRET and OTP_HASH_SECRET through restricted runtime configuration. Keep secrets separate, rotate them independently and exclude them from browser builds, logs and source control. Pin the staging cluster and watthood_staging database, require TLS and keep automatic collection and index creation off. Check indexes separately before startup. Never run an index change as part of static rollback.

Before provisioning, record the owner, region, permitted test users, private network access method, certificate owner, spending cap and teardown date. Estimate monthly cost from compute hours, database tier, storage, backups, network and monitoring. Require a budget alert and an owner for stopping unused resources. No purchase or DNS change is included here.

## Local rollback evidence

A single process owns a temporary directory. A single file selects both sites by ID. The candidate is a copy of the new builds. A synthetic prior pair uses copies with a harmless marker in each HTML file. The rehearsal rejects stale selection and changed admin HTML before switching. It then tests a customer HTML change after selection, restores and verifies the prior pair, and exercises a clean switch and manual rollback. The original builds must still match. Temporary copies and the snapshot are removed on normal completion.

This test does not cover simultaneous deployers, a real prior release, power loss, remote caches, database restore or hosted traffic. A failed verification keeps the release on hold.

## Future operator rollback procedure

1. Acquire exclusive deployment ownership. Record both release IDs and verify the prior pair independently. Confirm the old client is compatible with current backend and schema. Preserve a tested database backup before any separately approved stateful change.
2. Stage immutable assets for both sites and retain old chunks for open tabs. Verify the candidate inventory, access restrictions and TLS before directing test traffic to the pair.
3. Switch both document roots together using the hosting platform's verified release selector. Check both origins, health, deep links, missing chunks, denied login and the private network boundary.
4. On failure, stop the rollout and restore the verified prior pair together. Revalidate HTML, repeat both site checks and record the outcome. If the active revision is uncertain, the prior pair is unavailable or the schema is incompatible, keep access closed and escalate to the owner. Do not guess the selected release or automatically revert database writes.
5. Retain redacted evidence and monitor both sites before closing the incident. Keep public release on hold until restore, monitoring, authentication and acceptance gates pass independently.

The proposed next step is a reviewable private staging artifact with separate customer and admin roots. Provider and real domain selection remain open.
