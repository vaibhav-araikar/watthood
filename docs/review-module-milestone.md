# Session reviews milestone

This milestone covers isolated review submission, moderation, reporting and private ratings. It adds verification only. The main web and admin applications do not gain review routes or navigation. The synthetic moderator grants and temporary preview links are restricted to the test harness.

## Repeatable checks

Run the following from the repository root with the three projects' locked dependencies installed. Use a dedicated test replica set. Enter its URI only at the masked prompt. The databases are temporary and the test account needs permission to create and drop them. Keep the terminal open through cleanup.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-ReviewModule.ps1
```

For a targeted rerun, append `-ReviewsOnly`. This skips application builds, older modules, dependency audits and Git checks. A focused pass does not certify the full milestone.

The full run covers the following areas.

- Backend and frontend unit suites, admin review tests, normal web and admin builds, 500 kB main bundle budget and both charging page chunks.
- Separate builds and automatic HTTP checks for participant reviews, admin moderation and simulated payments.
- Review foundation, moderation, API and cross-client integration against separate temporary databases.
- Simulated payments, booking reservation and lifecycle, booking APIs, host safety and charging checks.
- Dependency audits for backend, frontend and admin including development dependencies. Unavailable audits and findings fail verification. Review findings separately before changing dependencies.
- Git whitespace checks for tracked changes and the staged diff. Check the staged files again after adding new paths.

## Cross-client scenario

The integration check uses the participant form and admin decision helpers with the controlled HTTP app. It reads the admin queue through its authenticated service contract using a synthetic login. The existing admin preview separately checks the loopback queue endpoint. No browser automation is implied by the verification script.

| Operation | Host ratings | Host average | Driver ratings | Driver average |
| --- | ---: | ---: | ---: | ---: |
| Submit both directions, awaiting moderation | 20 | 3.4 | 4 | 4.5 |
| Publish one driver review | 21 | 3.2 | 4 | 4.5 |
| Recipient reports the review | 20 | 3.4 | 4 | 4.5 |
| Resolve or restore, then replay | 21 | 3.2 | 4 | 4.5 |

Sixteen additional historical scores exercise the page boundary. Two moderators inspect the reported revision and submit conflicting decisions. Exactly one can advance it. If removal wins, a fresh inspection and restoration return it to the published state. The verifier checks the audit actor, login and revision, denial after grant revocation, unchanged originals and shutdown of the test API. Published in this preview means eligible for the private recipient list and rating.

## Release boundary

Keep the separate participant and moderator browser checklists in `review-browser-preview.md` and `review-admin-preview.md`. Record manual results separately. Review private text handling, retention, production authorization and audit access before any rollout. Operational queue pagination, public visibility rules and production integrations remain separate work. No live payment, payout or public review activation is part of this milestone.
