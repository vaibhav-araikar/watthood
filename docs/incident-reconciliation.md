# Incident reports during booking reconciliation

Phase 6, Stage 19, Batch 3. This extends the isolated case intake service. No production routes, workers, notifications to real people or financial actions are enabled.

## Ordering rule

A reconciliation transaction may have already read an empty incident list when a driver or host files a report. Snapshot reads alone cannot prevent a stale cancellation. For a new eligible case on a confirmed booking, intake now increments the booking's internal Mongoose version (__v) in the same transaction as case creation and the opening event. The worker already writes the same booking. A conflicting transaction retries from a fresh snapshot through the existing transaction helper.

| First transaction to commit | Outcome |
| --- | --- |
| Report or booking dispute | The worker sees the case on retry. The confirmed status, business revision, check-in and slot holds stay intact. |
| Cancellation | Intake rechecks the booking. Eligible late reports and booking disputes remain possible. No slot is recreated and the cancellation is retained. |
| Neither succeeds | No partial case, opening event or cancellation should remain. The caller can retry with the same request ID. |

Case intake uses the existing account and login checks. It takes the booking lock only after validating the participants and category. Replaying an identical case returns the original private receipt without advancing the booking version. A failed case transaction also rolls back the version change. Billing and meter cases retain their existing session requirements.

## Controlled verification

Run scripts/Verify-IncidentReconciliation.ps1 in the repository with a dedicated disposable test replica set. The verifier runs backend unit tests, the existing dispute intake and controlled HTTP suites, the previous booking reconciliation suite and a new joint database suite. It restores the process environment on exit.

Ordinary dispute fixtures keep their original database and activation checks. The new suite uses a fresh wh_test_reconcile_ database with a random 16-character lowercase hexadecimal suffix. Joint intake requires NODE_ENV=test and all three switches DISPUTES_TEST_ENABLED, BOOKING_RECONCILIATION_TEST_ENABLED and INCIDENT_RECONCILIATION_TEST_ENABLED set to true inside the verifier. The existing reconciliation service keeps its independent activation requirements. No application environment file needs edits.

The verifier intercepts calls only inside its own process to force each transaction order against a real replica set. It restores the original methods in finally blocks. It also runs simultaneous operations without interception, checks receipt privacy, forces failure after event creation and disables the joint gate during a write. A successful run accounts for seven cases and seven opening events and drops the temporary database.

## Limits

This is commit ordering. A report submitted first in the UI may commit later. The guard covers new cases through the intake service and the Step 298 worker. Direct database imports, other cancellation paths, reactivation, case resolution and long-term hold policy require separate review. An existing report continues to block automatic recovery. There is no emergency alerting or production scheduler.
