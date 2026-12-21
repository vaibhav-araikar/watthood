# Stage 20 controlled staging migration

## Verify the patch locally

Run the ZIP's Run.ps1 from an expanded copy outside WattHood and point -Root at the checkout. To rerun, use scripts/Verify-StagingMigration.ps1 from the repository root. Supply only a dedicated test replica set at the masked prompt. The runner builds from a temporary export of HEAD with seven candidate backend files overlaid. It clears staging and migration settings during verification and restores the prior process environment afterwards.

The previous deployment, startup and index checks still run. The additional rehearsal uses a random `wh_test_mig_` database. It simulates an interruption after three collections, checks rollback, deliberately creates an incorrect slot index, confirms preservation of an existing booking slot, corrects the fixture and rejects a stale plan. The successful transaction adds 22 collections and 50 secondary indexes alongside one existing collection and two existing secondary indexes. The exercise verifies all 23 collections and 52 indexes, tests replay and health-only startup, then deletes its own temporary database. If cleanup fails, investigate the exact printed name. The installer never invokes a staging write.

## Scope of the operator command

The separate migration command is for initial provisioning of an isolated staging replica set. No application process calls it. It does not enable public traffic, authentication, background jobs or live payments. Existing Step 306 inspection commands remain read-only.

The migration acts only on entirely absent application collections and creates their declared secondary indexes in the same transaction. Even one existing collection with a missing, extra, incompatible or unfinished index blocks the entire plan. Existing collections are never repaired, dropped or populated. Unrelated namespaces remain outside this inventory. The CLI contains no test-target option. A test function used only by the isolated rehearsal requires test mode and a matching disposable database name.

## Future staging procedure

Keep staging closed during the operation. An operator should first verify the isolated cluster, backup and restore procedure, approved source revision and intended plan. Stop competing writers and schema jobs. Review the collection and index definitions using the offline command in stage20-index-readiness.md. No live command is required for Step 307 verification.

1. Supply the external staging configuration described in stage20-staging-startup.md using a secrets manager. Use the independently pinned Atlas hostname and watthood_staging. Keep WATTHOOD_STAGING_MIGRATION unset for planning. The operator command neither reads a local .env nor accepts a URI argument.
2. Run `node backend/scripts/migrate-staging-indexes.mjs --dry-run` from the root. Omitting arguments also selects the read-only dry run. The command checks the startup policy, selected database, TLS, host, replica set primary, application declarations and current indexes. Use metadata-only privileges for review.
3. Review each proposed collection and index count. A planned response includes a SHA-256 plan ID over the version, host, database, replica set name, full index definitions and proposed additions. The ID is a comparison value. Anyone with those inputs can compute it. It grants no privileges and has no expiry. If the same state returns, the same ID can recur. Review a fresh plan before every operation.
4. Only after separate authorization, use short-lived migration privileges limited to the staging database and the required metadata and creation operations. For that process only, set WATTHOOD_STAGING_MIGRATION to `create-missing-collections`. Run `node backend/scripts/migrate-staging-indexes.mjs --apply <reviewed-plan-id>` with the actual 64-character lowercase ID. Clear the confirmation and remove the extra privileges immediately afterwards, including on failure.
5. Check the post-commit result. Independently rerun the dry run and Step 306's `node backend/scripts/plan-staging-indexes.mjs --check` using normal read-only access. Keep the release hold until a separate release review.

| Result | Exit | Interpretation |
| --- | --- | --- |
| planned | 0 | Dry run only. Review additions before authorizing any writes. |
| ready | 0 | No additions needed. No approval is issued. |
| applied | 0 | Commit acknowledged and the full index inspection passed. |
| blocked | 2 | Existing definitions require review. No application writes attempted. |
| Error | 1 | Check configuration, approval, database or transaction status. Inspect again before retrying. |

## Recovery and limits

The operator command uses one transaction with local read concern, primary read preference and majority write concern. It has no nontransactional fallback. The target must support transactional collection and index creation. A cross-shard deployment is outside this scope. MongoDB documents the restrictions in [Transactions and Operations](https://www.mongodb.com/docs/manual/core/transactions-operations/).

A fresh inspection precedes each apply. The observation and subsequent transaction do not lock unrelated schema activity. Keep an exclusive maintenance window. A timeout or lost connection during commit can leave an unknown outcome. Never assume that an error means the database is empty. Leave the listener closed, inspect again and reconcile the result before authorizing another attempt. A failed post-check after an acknowledged commit does not undo that commit. There is no automatic deletion or rollback of committed data.

Local verification exercises a disposable replica set and a simulated staging CLI connection. It does not prove hosted Atlas permissions, staging network access, remote TLS configuration or production readiness.

## Step 307 V4 verification

The former 42-byte migration database name exceeded the [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). The new prefix and 24 random hexadecimal characters take 36 bytes. Before opening the connection the rehearsal checks the database limit of 38 bytes and the namespace limit of 95 bytes for every planned collection. The previous name is rejected at every migration guard. No existing database is renamed or selected.

Connection diagnostics distinguish MongoDB access denial (13), authentication failure (18) and a general Atlas rejection (8000). None triggers a retry. A number alone cannot establish why Atlas refused an operation. Check the reported phase before changing any account settings. A rejected command during the rollback test now retains its operation and numeric code if it failed before the planned interruption.

The test runner now runs the isolated migration immediately after the production-mode HTTP checks. The startup and index regressions follow. A complete run requires all three. The migration writer and its authorization requirements are unchanged.

The health connector emits fixed failure labels for connection, target validation, replica set selection and ping. The normal staging startup still makes one connection attempt. Only the test fixture helper retries recognized transient failures on an initial connection or after an intentional disconnect. It checks test mode, ownership state, the random test name and disconnection before each attempt. It waits two seconds before a second attempt and six before a third. Authentication, certificate, invalid target and unexpected errors do not qualify for a retry. Opening a connection does not grant database ownership. The first catalog check must still prove the random namespace is empty.

The fixtures remove their owned database through the existing connection before closing the loopback health listener. This avoids reconnecting solely for cleanup after success. Each startup refusal must remain attributable to index readiness. The tests check that an incorrect slot index survives inspection, then restore the unique constraint and reject a duplicate booking slot. Neither writes nor whole rehearsals are retried.

If a failure persists, retain the exact FAIL line, connection warnings and cleanup status. DNS or network errors call for a check of local connectivity and the test cluster's availability. For access denial, check the dedicated test account and its database permissions. For a missing writable primary, check the test replica set. Never paste credentials or connection strings into chat. A failure before the first ownership check performs no migration writes and cannot trigger a database drop.
