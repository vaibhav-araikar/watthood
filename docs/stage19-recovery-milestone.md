# Booking recovery verification

Phase 6, Stage 19, Batch 7. The milestone covers automated checks for the recovery of confirmed bookings whose charging window ended without a charging start. It adds verification tools only.

## Reproduce a run

Commit the preceding six batches first. From the repository root in PowerShell, run the following command with installed project dependencies, Git, Node, npm, Chrome or Edge and registry access.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-Stage19.ps1
```

Enter a dedicated disposable MongoDB replica set URI at the masked prompt. The test account needs permission to create and drop test databases and indexes. Keep that value private. The runner detects common browser installations. If needed, set WATTHOOD_BROWSER_PATH to a trusted absolute browser executable path.

The runner prints the commit under test. It exports the backend, frontend, admin, shared code, scripts and documentation from HEAD to a fresh temporary directory. It runs the installed verification tools on that snapshot. Uncommitted application and test edits are excluded. Git tracking, the index, local source, existing build outputs and browser profiles stay in place. A pass does not certify uncommitted edits.

The snapshot reuses installed node_modules via temporary directory links. Install dependencies for the committed lockfiles before running. Keep shared code and package manifests consistent with HEAD because the local shared package can resolve through those links. The script rejects unexpected tracked dependency directories, environment files and symlinks in the exported areas. It clears inherited Vite variables and test switches for the run. The test URI is supplied only for the database phase. Let cleanup finish. A forced interruption can leave temporary databases and directories. Check ownership before cleanup and never follow temporary links into the project's dependency directories.

## Required results

| Area | Expected behavior |
| --- | --- |
| Administrative suspension | Overlapping start and suspension requests preserve occupied equipment and roll back failed changes. |
| Reconciliation | Release only validated holds for eligible ended reservations. Preserve evidence and produce one durable cancellation receipt and outbox event. |
| Incident reporting | Competing writes serialize on the booking. An existing report blocks automatic release. |
| Worker | Retry, rotate past held records, respect the attempt limit, stop cleanly and refuse operation outside the test gates. |
| Participant recovery | Deliver only permitted in-app notices, preserve private read state and deny stale charging and location actions. |
| Browser | Use isolated driver and host profiles. Follow the correct link and reload the saved charging URL at desktop and narrow widths. |
| Regression | Run units for all four projects, theme verification, standard web and admin builds, nine isolated builds, the earlier controlled suites and three dependency audits. |

The suite includes 39 named database and browser verifiers and eight automated preview checks. Expected HTTP denials and four injected suspension errors exercise failure handling. Use the final Stage 19 PASS after cleanup. A failed dependency audit or unavailable registry stops the run. A changed HEAD requires another run. A private manual browser walkthrough and live Maps checks remain separate.

## Release boundary

The inactive worker is a test of a proposed policy. A missed start does not establish fault. No penalties, fees, host payouts or automatic production changes follow from this milestone. Source checks look for known recovery references and controlled dashboard markers. A disconnected process also checks denial in production mode. These checks do not establish deployment readiness.

Before enabling recovery, agree on participant communication and how to resolve held incidents, verify production indexes and write coordination, and rehearse scheduling, failure alerts, shutdown and manual remediation in staging. External delivery, live payments and production scheduling remain disabled by this patch.
