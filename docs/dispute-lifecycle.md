# Reports and disputes · Step 278

This internal test workflow covers both reports and disputes. It adds case handling services, audit collections and verification. It leaves the original case, opening event and receipt unchanged. It does not expose HTTP routes, dispatch messages, change a review, suspend an account, control a charger or move money.

## State and authority

Each case opens at revision 1. Each successful change adds one private audit step with the next revision. An inspection creates its own audit entry without changing the revision. Status reads use the opening record and the latest step. The service rejects a missing opening event or a gap in the revision count.

| Action | Who can act | Required state | Result |
| --- | --- | --- | --- |
| claim | Eligible admin | opened | assigned to the caller |
| assign | Authorized supervisor | opened, assigned or investigating | assigned to an eligible admin |
| investigate | Current assignee | assigned | investigating |
| inspect | Current assignee | investigating | Returns the private description and records the inspection |
| resolve | Current assignee | investigating | resolved with a private finding and an outcome |

This test policy requires an active support, operations or super admin, a current login, admin access and an enabled role-matched disputes:manage record in testDisputeGrants. Only a super admin with canAssign set to true may assign or transfer a case. A transfer must change the assignee. It resets the state to assigned, so the new handler must start investigating and inspect the description again. The default admin permissions are unchanged. Synthetic grants are restricted to the disposable database.

A resolution requires a recorded inspection of the same case and revision by the same investigator and login within 15 minutes. Findings are untrusted plain text with a maximum of 1,000 Unicode code points. Outcomes are upheld, not_upheld or inconclusive. These are case findings only. Any payment hold, release, refund, safety intervention or customer notification requires a separate authorized workflow.

## Service contract

- getTestCaseStatus accepts a verified reporter account context and case ID. It returns only the case ID, status, revision and outcome. The other booking participant cannot read it. Batch 1 getTestCaseReceipt continues to describe opening.
- getTestCaseSummary accepts an admin context and case ID. It adds kind, category and whether the caller is assigned. It omits participant IDs, private text, request IDs and admin identities.
- inspectTestCase accepts the admin context, case ID and current numeric revision. Only a successful audited inspection reveals the description.
- changeTestCase accepts the admin context, case ID and an exact command object. Each command needs action, revision and a fresh 32-character lowercase hexadecimal requestId. Assignment also needs assigneeId. Resolution also needs outcome and finding. Use the same requestId for a retry of that exact command.

Identical retries from the same authorized login return the historical acknowledgement with replayed set to true. A changed payload or another session cannot reuse that request ID for the same admin. A historical acknowledgement may precede the latest status. Fetch current status after recovery. A stale transition returns a conflict. Resolved cases cannot be reopened in this batch.

## Storage and verification

The disputeSteps collection enforces unique case revisions and per-admin request IDs. The disputeInspections collection records private reads. A separate testDisputeGuards document serializes inspection and mutation per case. Current admin roles, grants, logins and reporter accounts are checked inside the transaction. Application-level mutation guards do not replace database access controls.

Run the extracted Run.ps1 with -Root pointing to the WattHood root. Supply only a dedicated MongoDB test replica set at the secure prompt. The script runs backend tests and the intake and lifecycle verifiers in separate temporary databases. Each verifier checks the generated database name and initial emptiness before taking responsibility for cleanup. Wait for both removal messages.

The lifecycle harness checks competing claims, supervisor assignment, transfer versus resolution, retry conflicts, revoked access, expiry, login binding, forced post-write rollback, database uniqueness, reporter privacy and preserved source data. Test fixtures use a synthetic settlement marker and do not reconcile a real payment. No live environment flag or real administrator credential is required.

Future work includes participant follow-ups, secure evidence handling, controlled HTTP integration, moderation queues, independent financial review and a production access and retention policy.
