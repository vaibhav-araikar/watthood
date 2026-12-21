# Step 296 · Platform settings milestone

This milestone verifies a private sandbox for six discovery and booking settings. It adds a regression runner and a test fixture. Production services continue to use their existing rules.

## Repeat the checks

From the repository root with the project dependencies installed, run the following command.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-PlatformSettingsModule.ps1
```

Use a dedicated disposable MongoDB test replica set. The account must be able to create and remove temporary databases, collections and indexes. Enter the URI only at the masked prompt. Keep the process running until cleanup finishes. Forced termination can leave temporary data behind. The checks need registry access for npm audit. A failure to reach the registry fails verification.

## What the runner exercises

- Shared theme consistency and shared, backend, frontend and admin unit tests. The runner uses an explicit test pattern to keep interactive launchers out of test discovery.
- Both normal builds and eight separate preview builds. The normal frontend must keep its main JavaScript bundle within 500,000 bytes and produce driver and host charging chunks.
- Known audit and settings markers in normal web builds and backend entry points. It also checks for settings references outside the isolated settings files in backend source. These are targeted checks, not an exhaustive dependency or security review.
- Settings foundation, API, cross-layer integration and noninteractive dashboard checks. The preview exercises synthetic logins and tests both access levels.
- Regression checks for admin authentication and operations, audit, analytics, disputes, reviews, simulated payments, bookings, host safety and charging.
- Dependency audits including development dependencies in backend, frontend and admin. Git whitespace checks cover tracked and staged changes. Review the file list and repeat the staged check after adding the three new files.

## Settings integration

The integration fixture creates an empty, randomly named test database, indexes and three synthetic admin sessions. It uses the dashboard's request and response helpers against a loopback API. A process-local fetch adapter binds the test credentials to synthetic logins. The fixture restores the adapter and closes the listener in cleanup.

1. Validate the baseline and deny a reader edit and an unauthorized fee field.
2. Change the maximum radius while another manager holds an older draft. Require the draft to respect the new cap and preserve unrelated changes.
3. Discard a successful response, restart the HTTP listener and retry the same request concurrently. Expect one stored revision.
4. Advance to twelve revisions. Compare the ten most recent change summaries with their receipts. Replay the earliest request without modifying the head. Downgrade the original manager and deny the same replay.
5. Compare all change records and read receipts with expected sessions, revisions and values. Verify logout and runtime deactivation. Check representative discovery defaults, booking time boundaries and an explicit test bill before and after edits.

## Release boundary

A passing run confirms the tested sandbox behavior. It does not certify manual browser acceptance, a full process or database restart, production readiness, fee administration, tax policy or payment processing. The separate settings history is not part of the eight-source audit timeline. Before any live rollout, decide which services consume approved settings, define rollout and rollback rules, and review grant management, retention and monitoring. No live switch is added here.
