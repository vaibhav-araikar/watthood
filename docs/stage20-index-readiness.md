# Stage 20 staging index readiness

Step 306 extends Step 305. Staging now checks the model inventory and existing indexes before opening the loopback health listener. A new empty database will fail this check. The development startup path is unchanged. Customer and administrator sign-in remain closed.

## Inspect the plan

From the repository root, run `node backend/scripts/plan-staging-indexes.mjs` without arguments. The offline command loads the application models, compares their declarations with `backend/src/config/stagingIndexPlan.json` and prints JSON. No database connection is required. The plan covers 23 registered application collections and 52 secondary indexes, including 20 unique constraints, five of them partial, six TTL indexes and one geospatial index. Each collection also needs its ordinary primary index, including chargingAuthorizations, which has no secondary indexes. Isolated preview models outside the application are outside this inventory.

Only in a separately provisioned staging environment with the external variables in stage20-staging-startup.md, use `node backend/scripts/plan-staging-indexes.mjs --check`. Keep credentials in the environment. Use a restricted account with metadata access to the planned collections. The command uses the staging TLS and replica set checks. It lists collection and index metadata without fetching user records, changing indexes or opening the listener. There is no apply option.

| Exit | Meaning | Action |
| --- | --- | --- |
| 0 | Offline plan matches declarations, or the requested online check is ready | Check the command mode before using the result |
| 1 | Invalid arguments, declaration drift, invalid target, connection error or incomplete metadata access | Resolve the cause and rerun |
| 2 | Online inspection completed with one or more collections on hold | Review the reported rows |

Rows use the plan's collection names. Missing and conflicting positions start at zero within that collection's array. Extra indexes are counted without reporting their names. Secondary names and storage version numbers do not establish equivalence. The check compares ordered keys, direction, uniqueness, expiration and partial filters and rejects hidden, sparse, unfinished, prepareUnique or collated indexes. A missing primary index, additional index, duplicate key pattern or conflicting definition requires review. A missing collection is absent. Missing secondary indexes alone yield incomplete. Views and incompatible collection options are unsupported. Unrelated collections are outside the check.

## Plan a controlled migration

1. Confirm ownership, target isolation, backup and restore procedure. Freeze concurrent schema changes. Keep the listener closed. Save the offline plan and the read-only report for review.
2. For each missing unique constraint, check existing data for duplicates using the same partial filter. Review records that would immediately expire under TTL rules and validate geospatial values. Resolve conflicts separately. Never automatically drop extra indexes or rewrite data to make the check pass.
3. Review the proposed additions and resource impact before provisioning them with separate migration privileges. This patch supplies no staging writer. Recheck after any interrupted operation. Index creation across collections is not atomic.
4. Run the online check again before starting the health process. Any unsupported metadata command, incomplete result or access failure blocks startup. After startup health reflects connectivity. Repeat the index check after schema changes. The startup check is a point-in-time observation and cannot prevent later drift.

## Verify locally

From the repository root run `scripts/Verify-StagingIndexes.ps1`. It uses a temporary export of HEAD with only the six candidate backend files overlaid, installed dependencies, backend tests, both production builds and prior deployment and startup checks. Enter only a dedicated test replica set URI at the masked prompt.

The index rehearsal uses an initially empty random wh_test_index_ database. It refuses empty startup, creates the plan, verifies replay makes no additions, removes and then misconfigures the slot constraint, checks both startup failures, restores the constraint and tests a duplicate write. It checks health and a closed login route, stops the listener and removes its own database. Fixture mutations are exclusive to that disposable database. Investigate any cleanup failure using the printed temporary name.

A successful run covers the isolated checks only. Real staging DNS, TLS, privileges, data compatibility, provisioning and hosted operation require separate verification. No deployment or sign-in activation occurs.

## Step 306 compatibility update

The first inspection now uses the same unfiltered, names-only catalog call as the test ownership check. An empty catalog yields 23 absent collections and cannot open the listener. If planned names exist, a second catalog read supplies collection options. Both reads select the planned names in memory. The inspector rejects missing options, duplicates and a change in the selected names or types. Only planned collections receive index requests. The report omits unrelated names.

The rehearsal checks for a specific index-readiness refusal. Unexpected connection, metadata or listener errors stop verification. For troubleshooting, share only the failure line and the cleanup status. The failure line includes the operation and a numeric error code when available. Keep connection strings and raw database errors private.
