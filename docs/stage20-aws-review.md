# WattHood private HTTPS decision record

Phase 6 · Stage 20 · Step 337 · Batch A1–A6 · 27 December 2026

Baseline `main` at `7d7c9cf619f36200bf55fb98b6d60995f191b6fb`.
**Release HOLD. Authorized spend ₹0. No cloud action is approved.**

## Owner decision

**Prefer Mumbai (`ap-south-1`). Keep the AWS plan unchanged.** The reported
project is in Sydney (`ap-southeast-2`). Sydney is available in the worksheet
only for comparison. No deployment region is selected. Atlas was reported
in Mumbai on the Free tier with backups inactive. Leave it disconnected.
The owner has no domain yet. Domain purchase, DNS changes, issuer setup and
any upgrade need separate decisions. Student eligibility is outside this review.

## First action without provisioning

1. View the existing project in AWS Settings → Projects → Overview → Additional Info.
   Check the displayed region and the plan in Billing. Keep account identifiers
   and screenshots private. No change, activation or upgrade is needed to review.
2. If the new AWS project experience applies, AWS assigns the project region.
   Its Free Tier excludes multi-region features. AWS documents an upgrade
   prerequisite for advanced features. An upgrade alone is no proof of
   Mumbai access. If the only project region is Sydney, record that mismatch
   and leave A1 open. Do not substitute Sydney or change contact information.
3. If existing evidence shows Mumbai access, verify the region and exact
   permissions for compute, storage, VPC, private client, delivery and DNS.
   Keep deployment blocked while the remaining items are open. A service
   listing alone cannot confirm the account's rights or the actual price.
4. Collect a dated estimate for the intended region and test window. Confirm
   post-credit costs, eligibility, expiry, retention and an alert recipient.
   A zero invoice or a credit balance cannot establish the next monthly bill.

## What the local tool does

From the repository root run `node scripts/verify-staging-aws-review.mjs --verify`
or `.\scripts\Verify-StagingAwsReview.ps1`. The first 51 tests cover the host,
planning and readiness checks from Steps 313–315. The next 23 cover the worksheet,
cost arithmetic, assumptions, CLI and holds. No application startup, cloud clients,
credentials, sockets, installs or changes to previous examples are required.

The supplied standalone HTML uses the same policy function as Node. It exercises
its controls once using temporary numbers, clears them and displays **Local
controls checked**. If this label is absent, stop using the page. The local tests
do not establish browser compatibility on a physical device. To regenerate
a local copy outside the checkout using PowerShell, run the following.

```powershell
& {
    $ErrorActionPreference = "Stop"
    $out = Join-Path $env:TEMP ("WattHood-337-" + [guid]::NewGuid() + ".html")
    node.exe --input-type=module -e "import {writeFileSync} from 'node:fs'; import {worksheet} from './scripts/stagingAwsWorksheet.mjs'; writeFileSync(process.argv[1],worksheet(),{flag:'wx'})" $out
    if ($LASTEXITCODE -ne 0) { throw "Worksheet generation stopped." }
    Invoke-Item -LiteralPath $out
}
```

Enter gross INR for the same billing month across all providers. Use only
estimates, without account details. Enter a blended running-hour rate with
up to four decimals, including any variable usage. Enter each remaining monthly
charge once with up to two decimals. Use a conservative allowance if a fee is
variable. Include full one-time costs due that month. Separate drafts prevent
a quote from one region being reused in the other. Reload clears all inputs.

Each total equals the fixed monthly costs plus the hourly estimate multiplied
by hours, rounded up to the next paisa. Four hours count towards the 24-hour
plan. The 744-hour comparison models running continuously for 31 days with
the same fixed charges. It cannot bound actual traffic, tiered charges, retained
services or tax. Blank means unknown. A partial amount above the limit is already
over budget. Review gross costs against ₹2,500 per month for AWS and Atlas
combined. Neither credits nor alert settings establish a spending limit.

## Open evidence from Step 320

| Group | What is known | What still needs private evidence |
| --- | --- | --- |
| A1 | Mumbai preferred, Sydney reported | Actual regional eligibility and owner permissions without a plan change |
| A2 | Ceiling ₹2,500, spending authority ₹0 | Regional price and full combined bill, credit terms and alert owner |
| A3 | No domain | Control of both names, private resolution, trusted chain, renewal and revocation |
| A4 | Owner-only private HTTPS requested | Owner identity, restricted access, termination and denied access after revocation |
| A5 | No provisioning approval | Operators, billing owner, start, stop and teardown times, explicit authorization |
| A6 | Steps 327–332 exercised local web packages | Approved current and prior pair, integrity, private delivery and hosted rollback |
| B1 | Steps 333–336 used synthetic dependencies | Linux service identity, credential isolation, actual startup, signals and shutdown |
| B2 | Atlas Free reported in Mumbai | Approved database path, TLS, permissions and live index review. Migration is separate |
| B3 | Backups reported inactive | Recovery objectives, retention and an independently verified isolated restore |
| B4 | Monitoring tests were local | Real metrics, alert delivery, incident owner and escalation |
| C1–C2 | Acceptance and release pending | Actual clients, compatibility and separate feature and release decisions |

## Boundary for a future static preview

Retain the Step 314 proposal for two private HTTPS origins with the backend
off. Only an approved owner session could use the proposed private client.
Restrict ingress to TCP 443 from the tester security group and constrain who
can attach it. No public address, inbound management port, public route or
direct backend access is planned. The static health route should return
HTTP 502 and the other API routes stay closed. No credentials, sign-in,
workers, payments, notifications, live data or backend kits enter the preview.

The proposed CloudShell VPC client needs its own access review. Its storage
is ephemeral and its normal upload/download menu is unavailable. Plan private
artifact delivery independently. CLI HTTPS checks would still leave Windows
browser access unresolved. A Free Atlas cluster cannot use an Atlas private
endpoint. Keep database networking separate from this static preview. Do not
open public database access to work around this limitation.

## Provider references reviewed on 27 December 2026

- [Project region assignment and where to check](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)
- [New AWS experience and supported services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)
- [Advanced features and upgrade prerequisite](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.html)
- [CloudShell VPC environment constraints](https://docs.aws.amazon.com/cloudshell/latest/userguide/using-cshell-in-vpc.html)
- [Atlas private endpoint eligibility](https://www.mongodb.com/docs/atlas/security-private-endpoint/)
- [Atlas Free cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)

Recheck applicable terms before a future decision. Keep quotes, customer data,
keys, private hostnames, account details and build records out of Git and chat.
