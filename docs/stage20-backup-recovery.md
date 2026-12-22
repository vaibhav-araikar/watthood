# Backup and recovery plan for WattHood

Phase 6 · Stage 20 · Step 318 · Batch 15 · Baseline ae9ddbf23982ed2af7b754b339e58d6d97c19411

**Release HOLD.** The owner reported a Free Atlas replica set in Mumbai with backups inactive. No usable recovery point has been demonstrated. There is no authorization to spend, provision, export, restore, migrate, restart workers or open traffic. The offline check can run while domain verification is pending.

## What can run now

From the project root, run `node scripts/stagingRecovery.mjs --verify` to repeat the previous 103 cases and the 24 recovery cases. Run `node scripts/stagingRecovery.mjs` for a single in-memory drill. There is no live mode, destination argument or customer data file. The CLI reads the reviewed plan and existing planning examples. It does not read credentials, call cloud services, write a backup or connect to MongoDB.

The drill serializes eight stand-in rows across a catalog of 23 collections with 52 secondary indexes. It compresses the sample in memory, checks a separate SHA-256 digest, bounds expansion, uses the repository's actual index comparison logic and compares reconstructed contents with the expected sample. The sample is abbreviated JSON, unsuitable for MongoDB import. The digest detects byte changes. It establishes neither source authenticity nor confidentiality. Nothing is retained after the process exits.

The drill rejects changed bytes and a simulated interruption after three collections. It discards partial results and refuses to reuse the affected target. A fresh in-memory attempt checks that two slots remain held for a disputed session, evidence stays unverified and a queued notification cannot replay. No actual restore, schema migration, data consistency guarantee, live timing or real document validation follows from a PASS.

## Decisions before any live exercise

| Decision | Current evidence | Required next evidence |
| --- | --- | --- |
| Recovery owner and approver | Unassigned | Who declares an incident, authorizes a restore and approves reopening |
| Maximum data loss (RPO) | Unset | Approved minutes by workload and a capture schedule with failure margin |
| Maximum downtime (RTO) | Unset | Approved minutes through validated service return, including access and reconciliation |
| Retention and location | Unset | Approved retention, deletion, legal holds, independent copies and storage jurisdiction |
| Backup method | Inactive as reported | Verified availability, completed recovery point and independent restore evidence |
| Restore destination | None | Separate, approved empty environment with outbound actions disabled |
| Budget | Combined ceiling INR 2,500 per month, approved spend INR 0 | Taxes, storage, transfer, retrieval, temporary restore capacity, AWS and Atlas bills, credit terms and owner approval |

For the first disposable private staging checks, keep using reproducible synthetic fixtures. Do not introduce personal data as a way to test a backup. Replica count alone supplies no evidence of a historical recovery point. The AWS review scenario was Sydney and the Atlas cluster was reported in Mumbai. No deployment or backup region has been selected.

## Evaluate the options without activating one

- **Atlas Free.** MongoDB documents an optional paid private preview on M0. Availability varies. Its stated schedule is daily with the latest four retained, at USD 0.10 per day up to USD 3 per month per enabled cluster. The listed storage location for India is Asia. Confirm actual access, location, terms and bill before relying on it. Deleting the source cluster also removes these snapshots. [Free cluster backup details](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/)
- **Flex.** A different, paid cluster option. Atlas describes a first snapshot after 24 hours and retention of eight daily snapshots. Provider snapshots alone do not resolve the independent-copy decision. [Flex cluster backup details](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/)
- **Separately managed logical copy.** A later review could evaluate the official Database Tools on a compatible, private restore target. Concurrent writes can make an export inconsistent across collections. Do not assume operation log capture or replay is supported for this tier. Account for TTL expiry, background writes and migrations even when the web process is stopped. Require a documented consistency method or choose another method. [Atlas tool restrictions](https://www.mongodb.com/docs/atlas/unsupported-commands/) and [mongodump consistency](https://www.mongodb.com/docs/database-tools/mongodump/#std-option-mongodump.--oplog)
- **AWS.** Budget separately for any independent copy, retention, access controls, keys, inter-region transfer and temporary recovery infrastructure. A VM or volume backup alone does not cover a separate Atlas service. Keep the earlier AWS estimates illustrative. No credit is counted as an approved expense. [AWS pricing calculator](https://calculator.aws/)

An option can be rejected on timing alone. For example, a daily-only snapshot schedule cannot guarantee a one-hour RPO. Verify objectives before comparing bills. Recheck provider documentation and the account at decision time.

## Future controlled recovery procedure

These are decision points for a separately authorized exercise. This release implements no operator commands.

1. **Contain and record.** Record incident time in UTC, affected revision and last known good state. Keep the original database intact. Keep writes, sign-in, billing, physical charger commands, notification senders and automatic session recovery disabled. For active equipment, obtain independent safe-state confirmation through the operational owner. A database observation cannot establish physical safety.
2. **Choose a trusted point.** Pick a completed copy before the suspected incident. Confirm the correct project, source database, version, consistency method, coverage, retention and authorized access using private records. Verify a separately protected manifest, provenance and available decryption keys before proceeding. Reject incomplete, stale, untrusted or unverified copies.
3. **Protect private data.** Use approved encrypted storage and transport, separately controlled keys and limited, auditable access. Keep backups, database URIs, keys, account IDs and real logs outside Git, chat, ordinary desktop sync folders and CI artifacts. Inventory separately stored evidence objects, file versions, configuration, access policies and secrets. A restored reference does not establish that the object exists.
4. **Isolate.** Verify an empty disposable target distinct from all source, development, staging and production databases. Require a compatible server and tool version. Block customer traffic, public ingress and third-party side effects. Keep app credentials and worker permissions out of the restore environment. Never overwrite a source or reuse a partial target.
5. **Reconcile before promotion.** Verify collection names, counts at the selected point and approved index definitions including key order, uniqueness, TTL, partial filters and geospatial indexes. The current 23/52 plan belongs to this revision only. Investigate unexpected or missing collections. Reconcile TTL changes explicitly. Treat any mismatch as a hold. Do not run a migration merely to make a check pass.
6. **Check WattHood invariants.** Reconcile booking ownership, revisions, exact held intervals and charger assignments. Match disputed, in-progress and awaiting-verification sessions with authorized equipment state, metering history and protected evidence objects. Never infer completion from zero consumption. Keep ambiguous capacity occupied. Block outbox replay, duplicate delivery and duplicate financial effects. Resolve revoked sessions, admin access, OTPs and reset tokens before considering sign-in.
7. **Handle failure.** On interruption, missing evidence, inventory drift, unavailable keys or uncertain outcomes, isolate the attempt, preserve the original and retain sanitized evidence. Escalate to the owner and use a fresh target for a separately approved retry. A code rollback does not undo database writes. Do not silently switch to an older recovery point.
8. **Separate recovery from reopening.** Measure elapsed time through validation and any approved return of service. Record exceptions, access revocation, copy expiry, authorized target cleanup and residual charges. Require explicit approval for any cutover, DNS change or worker restart. No test result grants it.

## Evidence worksheet

Keep a sanitized entry in an approved private incident record. Never paste operational secrets into this document.

| Item | Record at the future exercise |
| --- | --- |
| Context | Owner, independent reviewer, change approval, source revision, recovery point UTC and incident UTC |
| Data loss | Incident time minus the last consistent recoverable point, compared with the approved RPO |
| Recovery time | Validated service return minus incident time, compared with the approved RTO |
| Integrity | Provenance, checksums, version compatibility, collection and index results, discrepancies |
| Safety | Sessions and slots reconciled, external evidence available, credentials handled, outbox and physical controls isolated |
| Closeout | Outcome, exceptions, approval decision, access revoked, temporary resources accounted for and total cost |

The module's time helper compares minutes on the same timeline. For a purely illustrative point at minute 10, incident at 40 and validated return at 100, the potential loss window is 30 minutes and recovery time is 60 minutes. Unknown targets stay undecided. These numbers set no service commitment.
