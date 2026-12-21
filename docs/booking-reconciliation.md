# Reconcile confirmed bookings after the charging window

Phase 6, Stage 19, Batch 2. This is a test-only policy proposal. No route, scheduler, worker startup, production index migration, fee or notification delivery is enabled.

## Policy

Use the server clock. A confirmed reservation is eligible at or after its end time, when check-in and charging start have also closed. Only an absent session or a matching prestart session can qualify. The existing requested-booking expiration process stays separate.

Use the existing confirmed to cancelled transition and record the internal reason `window_ended_without_start`. A missing charging start does not prove that either participant was absent. The service never assigns a no-show, penalty, rating, invoice, refund or payment. Product approval and participant-facing wording remain open before activation.

Hold for review if equipment is occupied, another occupied session exists, a report or dispute is present, a session has progressed, or booking, charging, reading or slot checks disagree. Even a zero-valued final amount blocks automatic action. A recorded initial reading needs a corresponding evidence reference. This checks linkage only. No image bytes are read or decoded. An existing report remains a hold even after case resolution.

## Transaction and progress

Each candidate has a separate snapshot transaction. Re-read the confirmed booking, validate the exact half-hour holds, compare revisions, and write the booking and charger to serialize against check-in, start and suspension. Only the charger version counter advances. Cancel a matching prestart session using the existing cancellation service. Keep authorization, initial readings and evidence for their separate retention policy. Delete only the validated slot IDs under the same booking and charger. Write an internal receipt keyed by booking ID and one pending booking cancellation event in that transaction. Any failure aborts all writes. Receipts are append-only through the model. Database administrator access requires separate controls.

The internal `reconcileEndedBookings({limit, after})` function reads 20 candidates by default, at most 50, ordered by end time and booking ID. Pass the returned `next` object unchanged as `after` until it is null. A new sweep starts from the oldest candidate. Counts are per booking. Check `held` for records needing review, `failed` for transaction errors and `skipped` for changed candidates. A later pass can retry after a repair. The cursor belongs in server memory and must never be exposed to a client. There is no automatic loop or repair of missing records.

## Verification and limits

Run `scripts/Verify-BookingReconciliation.ps1` from the repository root using a dedicated disposable test replica set. The new harness checks the generated database name, replica set and empty database before setup. It creates the booking scan index on status, end time and ID, plus a booking ID index for dispute lookups, in that database only. The service requires test mode, explicit activation, the isolated database name, required collections and index checks. The harness restores activation and drops the temporary database on exit.

The fixtures exercise competing workers, recovery from a forced post-outbox failure, equal-time pagination, evidence preservation and held cases. The regression run also executes the earlier booking lifecycle, charging prestart and suspension checks. Synthetic meter evidence tests references only.

Before production, agree on the cancellation and communication policy, review simultaneous incident intake and any writers outside the shared booking lock, plan index deployment, define monitoring and manual remediation, and verify scheduling, retries and shutdown on a staging replica set. This work does not enable live reconciliation.
