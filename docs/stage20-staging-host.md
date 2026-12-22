# Step 313 | Offline Linux host check and private backend kit

Phase 6, Stage 20, Batch 10 recovery v3. Release stays on **HOLD**. This replacement targets the reviewed Step 312 checkout. The planning budget, domain and AWS configuration remain separate decisions.

## Run locally

Use the repository's existing Git, Node v26.12.1 and installed backend dependencies. From the root, run the following after installation.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingHost.ps1
```

The equivalent command is `node .\scripts\stagingHostKit.mjs`. Keep the checkout stable. The verifier packages the committed backend and shared files plus three local templates. Before commit, the revision is the base commit. Rerun after commit to bind a new kit to the new HEAD. The inventory records the actual template hashes as well. Never commit, serve, send to chat or publish the generated ZIP or checksum.

## Evidence and limits

- Read regular blobs from the selected commit. Allow only backend/src, the backend package and lock files, and shared source and metadata. Require the local @watthood/shared dependency, the pinned index plan, and the expected staging entry points. A missing prerequisite stops verification.
- The committed files `backend/src/data/disposable_email_blocklist.conf` and `backend/src/data/disposable_email_blocklist.LICENSE.txt` must travel together. Only these exact paths have exceptions for their extensions. They pass through the normal content, size, SHA-256 inventory and byte verification checks. Do not move, rename or remove the originals.
- The source check permits the exact tracked file `backend/src/middleware/upload.middleware.js` and verifies its original bytes in the finished ZIP. The generic upload directory exclusion remains in force. The installer checks all selected inputs before copying project files. On a content warning, review the indicated file locally and keep the contents private.
- The private ZIP adds the example, the standalone offline checker and its example service under scripts. inventory.json identifies the source revision, HOLD, the pinned counts and the size and SHA-256 of every other member. Keep the adjacent checksum and an independent trusted copy of the digest. Hashes detect changes but cannot prove who built the archive.
- No frontend, admin, dependency directory, test database, working-tree secrets or uploads belong in this kit. Limits are 1,024 entries, 4 MiB per source, 32 MiB total and 180 characters per path. Suspicious paths, links, binary blobs, case collisions and common embedded credentials stop the run. Complete a manual source and dependency review before any authorized transfer.
- The verifier reads the finished ZIP and checks the full canonical byte layout, member bytes, CRC and inventory. It uses the validated table of expected names for a temporary checkout. It verifies a synthetic success plus four failure cases with no real credentials.
- A temporary link to the existing backend dependencies is used only in the isolated checkout. The verifier runs the actual startup policy with generated input, checks the repository's offline model plan for 23 collections and 52 secondary indexes and runs seven deployment-tool suites. It never requests a database URI, opens a server or runs a migration. An offline result does not establish the state of an Atlas cluster.
- The temporary checkout and generated credentials are removed on normal completion. On success only the private kit and its checksum remain in the reported temporary output directory. Remove that specific directory after the evidence retention decision. After an interrupted run, inspect the reported temporary folders before cleanup and never follow a dependency junction into your project.

## Linux proposal for future review

Keep backend and shared adjacent under /opt/watthood/staging. Copy no Windows node_modules. Review a compatible Linux Node runtime at /usr/bin/node, a pinned lockfile installation in a controlled build environment, exact host identity, private DNS, TLS and the credential handoff before provisioning. No Linux command is required on Windows.

The proposed service is a check-only oneshot with private networking. It has no install target, service listener or runtime-start action. It reads exactly five files through the systemd credentials directory. An authorized operator would supply host.json from /etc/watthood/staging and four restricted files in its credentials subdirectory. The JSON must follow the current example and key order. No real domains are approved. The only example names are app.stage.example.test and admin.stage.example.test.

STAGING_MONGODB_HOST identifies the independently pinned staging SRV host. The MONGODB_URI check accepts a single SRV address with an explicit watthood_staging path and no query, port, fragment or multi-host form. It checks text only. JWT_ACCESS_SECRET and OTP_HASH_SECRET require independently generated 32-byte random values in 64 hexadecimal characters. The checker can reject obvious repetitions and reuse but cannot verify entropy or operator approval. Do not put real values in this example, Git, CLI arguments, terminal output, screenshots or chat.

Use trusted TLS with separate origins and a private proxy on the same VM. Only GET /api/v1/health may reach 127.0.0.1:5000. Keep credentials stripped, exact host and origin checks, response bounds, 200/503 handling and the paired rollback policy. Login, bookings, charging, transfers, workers and delivery remain closed. Require separate runtime approval, actual policy validation, replica primary, TLS, index inspection, backups, recovery tests and a distinct migration decision. The unit does not provide a runtime credential bridge or automatic schema operations.

## Reversal

Before staging the seven new files, use the original extracted Run.ps1 with -Rollback and -Root only if you want to remove this installation. It requires the unchanged baseline and all seven matching untracked files. After a commit, review a targeted follow-up with the owner. Never reset or clean the repository for this step.
