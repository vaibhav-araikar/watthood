# Step 297 · Charging start and administrative suspension

Phase 6, Stage 19, first verification batch. This extends the charging milestone with controlled administrative races and post-write rollback checks. The patch adds test tooling only. It changes no runtime behavior, schema, environment file, availability rule or deployment setting.

## Repeat the checks

From the project root, with the existing backend dependencies installed, run the following command.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-ChargingSuspensionSafety.ps1
```

Enter only a dedicated MongoDB test replica set URI at the masked prompt. Allow the account to create and drop disposable test databases and indexes. Let cleanup finish. No browser, real address, charger or payment credential is needed.

The runner checks backend units and the admin user status, host safety, charging prestart, charging HTTP and suspension race suites. A nonzero exit stops verification. The final suite deliberately returns four HTTP 500 responses to test rollback. It also expects 401 and 409 responses for revoked logins and conflicts. Each response must match its specific assertion. The runner prints its final PASS only after all five processes exit successfully.

## What happens when two requests overlap

The test creates a fresh synthetic booking with two reserved slots for each case. It calls the existing check-in, authorization and meter services to reach a verified, ready-to-start session. The actual Express app handles charging start, administrator suspension and participant recovery over loopback. The test seeds synthetic authenticated sessions. It does not exercise password or OTP entry.

| Suspension scope | If suspension commits first | If charging starts first |
| --- | --- | --- |
| Driver | Cancel booking and session, revoke driver access and keep the charger available | Reject suspension and retain both participant logins |
| Host | Cancel booking and session, revoke host access and suspend the charger | Reject suspension and preserve occupied equipment |
| Charger | Cancel booking and session, take equipment offline and preserve both logins | Reject suspension even with the latest charger timestamp |

Each scope includes two ordered overlaps and one concurrent pair without an imposed order. For ordered overlaps the verifier pauses one transaction after its first database read. It lets the other commit, then checks for a new read on transaction retry and a conflict response. This exercises both winners without choosing timing delays. In a simultaneous host suspension the login may already be revoked when start authenticates.

A cancellation must release both slots and create exactly one pending cancellation event. A successful start must retain both slots, mark the charger occupied and leave no cancellation event. Each case checks revisions, audit attribution, session revocation, role-specific recovery actions, repeated requests and unchanged authorization, meter reading and evidence records.

## Rollback and isolation

The verifier also injects an error after the service finishes its writes and before commit. It observes the staged state inside the real transaction, then compares all 19 fixture collections to their original snapshots after abort. One start and all three suspension types are checked. The intended operation must subsequently succeed on the same fixture.

The temporary method wrappers exist only inside the standalone verifier process and are restored in finally blocks. The verifier requires development mode for the existing application gates, creates a random empty wh_test_race_ database and starts a loopback listener on an ephemeral port. It checks database identity before cleanup. Abrupt termination may require manual cleanup of test data.

## Remaining work

This covers the prestart suspension race and these four rollback paths. Confirmed bookings that pass their end time without a start still need a reviewed reconciliation policy and regression checks. This batch does not certify real hardware operation, evidence retention, distributed rate limiting, live payments, manual browser acceptance or production readiness.
