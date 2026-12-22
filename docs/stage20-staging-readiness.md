# Step 315 | Review the AWS project before private HTTPS testing

Phase 6, Stage 20, Batch 12. Baseline e88615caed2a55691be48299d718ccd749737a94. Review date 22 December 2026.

**Decision: stay local.** Authorized spend is ₹0. Provisioning and release remain on HOLD. This checker only reads planning files. It performs no cloud queries and includes no deployment command.

## What changed after Step 314

| Item | Current evidence | Consequence |
| --- | --- | --- |
| AWS | The reported Free project region is Sydney, ap-southeast-2. The Step 314 candidate was Mumbai, ap-south-1. | Keep the Mumbai example intact. Neither region is approved. Sydney is evaluated for static test assets only. |
| Atlas | Free tier in Mumbai. Actual bill is unknown. | No private endpoint or peering on Free. Keep Atlas disconnected. Do not move the cluster, expose it publicly or send customer data to Sydney. |
| Domain | No confirmed domain or DNS control. Student verification is a separate process. | Keep the reserved test names local. Eligibility alone does not establish ownership, DNS access or trusted TLS. |
| Costs | The combined ceiling is ₹2,500 per month. Charges shown as unavailable are unknown. | Leave amounts null until reviewed. Keep balances, credit expiry, invoices and identifiers outside source control. |
| Evidence | Step 314 was pushed. Its offline checks used two example origins and a pinned 23/52 index plan. | No live deployment, database readiness or account permission follows from an offline PASS. |

## What to do while verification is pending

1. Keep the Free project unchanged. Under the new AWS experience the project has an assigned region. Choosing another region requires advanced features, which require an upgrade. Activation removes existing project spend limits. Do not activate them for this review.
2. Confirm the actual plan end date, credit expiry and eligible usage separately in AWS Settings before relying on any balance. Check current and prior charges in both providers. Never pool promotional credits. No credits are deducted here.
3. Keep testing local builds. For the proposed first window, retain the Step 314 limits of one tester and four hours within 24 monthly hours. Approval for a future Sydney trial must explicitly cover location, test-only material, logs, duration, cost and removal. If Mumbai is required, leave hosting blocked until an approved Mumbai option exists.
4. Require separate review of actual permissions for CloudShell VPC, EC2, storage, restricted roles, private DNS, certificates and scheduled shutdown. A service listing cannot verify these permissions. Keep all administration separate. The future tester group must be exclusive to the owner and limited to HTTPS 443 on the private host. No public IP, internet route, direct application access or TLS bypass.
5. After registration, confirm owner-controlled DNS and renewal conditions. Check two private names in the approved VPC, exact TLS trust and strict separation of frontend/dist and admin/dist. Rebuild controls before replacing the example names. The initial static proxy should give local HTTP 502 for health with no upstream. A healthy backend is outside this exercise. Sign-in, charging, payments, workers and external delivery remain closed.
6. Assign responsible owners, stop time, emergency revocation procedure and final cleanup date. Retain paired rollback evidence or close access on first deployment. Recheck actual storage, DNS and other bills after stopping. Obtain explicit approval before any purchase, creation, upload, connection, migration or deletion.

## Sydney cost sensitivity

This is an illustration for the same workload as Step 314. The 24 hours include the first session. Retained disk and DNS are budgeted for the full month. Both sources below are independent trackers. Their disk inputs disagree. Obtain the exact Sydney gp3 SKU and service quote in the AWS calculator before using either figure.

| Monthly input | Scenario A | Scenario B |
| --- | ---: | ---: |
| Linux t3.small, 24 × $0.0264 | $0.6336 | $0.6336 |
| 20 GB gp3, $0.096 or $0.192 per GB-month | $1.92 | $3.84 |
| Standard hosted zone | $0.50 | $0.50 |
| Other AWS placeholder | $2.00 | $2.00 |
| AWS subtotal | $5.0536 | $6.9736 |
| Rounded up at ₹100/USD plus 20% contingency | ₹607 | ₹837 |

These are two examples, not minimum and maximum charges. At 730 compute hours the same assumptions give ₹2,844 and ₹3,074 before existing bills. Review tax, exchange rate, actual usage, snapshots, CPU credits, transfer, monitoring, certificate handling and domain registration. Replace the placeholder in a fresh quote and avoid double counting. Budget alerts do not guarantee a spending cap.

## Local verification

Run `node scripts/stagingReadiness.mjs --verify` from the project root to test the three suites. Run without arguments to view the example only. The checker imports Step 314's review to validate the proposal, the examples and the pinned index plan. Its result always keeps release on HOLD. A failed command is an error. A successful review with HOLD lines identifies unresolved decisions.

For an optional calculation, use the following in PowerShell. The three example zeroes mean explicitly assuming no other charges. Replace them locally with whole rupee amounts including taxes, or leave a field null if unknown. No details are saved by the script. Keep private financial information out of shell history, files and chat.

~~~powershell
$case = Get-Content -Raw .\scripts\stagingReadiness.example.json | ConvertFrom-Json
$case.awsExistingInr = 0
$case.atlasMonthlyInr = 0
$case.otherInr = 0
$case | ConvertTo-Json -Compress | node .\scripts\stagingReadiness.mjs --stdin
~~~

The first value covers existing AWS charges outside the estimate, the second covers the full Atlas month and the third covers any additional one-time or recurring cost this month. Missing amounts keep the total unknown. This narrow model only covers the reviewed Free plan with Atlas Free in Mumbai. Changing flags in a calculation cannot authorize provisioning. Keep real identifiers, credentials, hostnames and account evidence out of the example.

## Sources to recheck before any future decision

- [Project region rules](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html) and [advanced features and financial consequences](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.html)
- [Supported project services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) and [tracking Free account usage](https://docs.aws.amazon.com/accounts/latest/reference/bcm-lite-free-tier-track.html)
- [Atlas Free limitations](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- [Cloud Credits Sydney](https://cloud-credits.org/prices/ec2/t3-small/ap-southeast-2), [AWS Pricing tracker Sydney](https://aws-pricing.com/ap-southeast-2.html), [Route 53 pricing](https://aws.amazon.com/route53/pricing/) and [AWS Pricing Calculator](https://calculator.aws/)
