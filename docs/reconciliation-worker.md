# Controlled booking recovery worker

Phase 6, Stage 19, Batch 4. This worker exercises the Step 298 reconciliation service and the Step 299 protection for incident reports in a disposable test database. The application server, requested-booking expiration scheduler, production settings, payments and notification delivery are unchanged.

## Start and stop

Only the verifier starts the worker. Importing the service has no side effects. The service requires NODE_ENV=test, both BOOKING_RECONCILIATION_TEST_ENABLED and RECONCILIATION_WORKER_TEST_ENABLED set to true, and a connected database named wh_test_reconcile_ followed by 16 lowercase hexadecimal digits. The verifier sets these switches in its child process. Do not add them to an application environment file.

The worker accepts three integer options.

| Option | Default | Allowed |
| --- | ---: | ---: |
| batchSize | 10 | 1 through 50 records |
| intervalMs | 5000 | 1000 through 60000 milliseconds |
| maxPasses | 10 | 1 through 100 attempts |

One worker can run at a time in this module instance. The first page starts on the next microtask. A new page starts only after the previous scan finishes and the delay elapses. Each scan uses the clock and transactional checks in the original service. Reaching the attempt limit stops the run even if more records exist. There is no automatic application startup or restart.

The handle exposes status(), done and stop(). Await done for the terminal summary. Calling stop() immediately prevents the first scan. Later calls interrupt a pending wait or drain the current page before resolving the same promise. A stop cannot undo committed work. A worker switch change or connection identity change is observed at the next page boundary. The underlying service independently checks its own activation during transactions. Disabling the worker alone does not abort a page already in progress.

## Progress and retry

A pass is one attempted page. A sweep ends at the last page. The next sweep starts with the oldest eligible booking. A held record or failed transaction advances with its page, so it cannot permanently block later records. An exception affecting the whole scan keeps the previous cursor and doubles the delay up to eight times the configured interval. A valid result resets the delay. Every attempt counts towards maxPasses. Restarting begins a new sweep. The cursor stays in memory.

Status and the final result contain a phase and cumulative counters only. The counters are observations across passes. A held booking can count again and a failed booking can be released on retry. Check scanErrors for whole-page problems, failed for transaction errors and held for records needing review. The terminal phases are limit, stopped, disabled and timer_error. Limit means the attempt budget was consumed. It does not guarantee every booking was recovered. Reconciliation receipts remain the durable record of releases.

## Verification and limitations

Run scripts/Verify-ReconciliationWorker.ps1 from the WattHood root using only a disposable replica set. The script runs backend tests, booking lifecycle, slot recovery, concurrent incident intake and timed worker checks. The worker suite tests missing indexes, a rollback after the outbox write, a later scan failure, retained cursor, safe retry, a held incident, future bookings, graceful shutdown and restart. Faults are injected only within the verifier process and hooks are restored in finally blocks.

This is a bounded test harness. It has no distributed lease, persistent checkpoint, automatic incident resolution, production metrics or deployment wiring. Production activation requires an approved recovery policy, operational monitoring, deployment of the reviewed indexes and a decision on multi-process scheduling and shutdown deadlines.
