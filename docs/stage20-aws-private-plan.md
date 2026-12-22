# Step 314 | AWS private staging decision record

Phase 6, Stage 20, Batch 11. **Offline planning only. Release HOLD. Spending authority ₹0.**

The owner confirmed the combined ₹2,500 monthly ceiling and wants to test both sites alone over private HTTPS. Mumbai, compute size, test windows and access method are proposals. Nobody has approved a machine, domain purchase, configuration change, cloud transfer or database operation.

## Evidence and scope

On 22 December 2026 the owner reported a clean push of Step 313 at 3992475af8b867a2e82b5dc6dff3702548ea005e. The preceding offline run reported 76/76 deployment-tool tests, 241 source files, 245 archive members and the 23/52 index plan. The private kit references input 0006c35. Keep it local. A future transfer needs new evidence tied to its approved revision.

Run `node scripts/stagingAwsPlan.mjs --verify` from the project root. It compares the Step 310 and 313 examples, checks the pinned plan, tests costs and validates this proposal. The default command without arguments only summarizes the plan. Neither command contacts a provider. Never put actual account details, domains, connection strings, keys or billing data in the example. Pending items remain open when tests pass.

## First test proposal

1. **One owner** would use a short MFA-protected session and a dedicated AWS CloudShell VPC environment in the staging VPC. Confirm account eligibility, regional support, session duration and permissions first. Only the tester may assume the role and attach the tester security group. Restrict its outbound traffic to the private web host on TCP 443 with the VPC resolver for DNS. A security group identifies interfaces. Enforce owner identity separately through IAM. This checks HTTPS responses from inside the VPC. A Windows browser session needs a separate private access decision.
2. **One Linux host** in an isolated subnet in ap-south-1 would serve both sites. Allow incoming TCP 443 only from the dedicated tester group. No public address, public load balancer, internet route, IPv6 bypass, NAT, direct application access, HTTP or management listener. Restrict all attached groups. Keep any later maintenance role and transport separately reviewed, revocable and time limited.
3. **Two private names** would share that host. Confirm control of a parent zone. Associate a private staging zone with the VPC, check VPC DNS support and verify both names privately. Require no public address records for either host. The reserved examples in Git are local only. Approve exact real origins and adapt the pinned examples, build controls, CORS and proxy together before hosting. Recheck exact TLS names and Host matching on standard 443, where a client can omit the port. The local random-port harness is not a production proxy.
4. **Trusted TLS** requires a named renewal and revocation owner. Decide between a separately operated DNS-01 issuer if public name disclosure is acceptable, or an approved private CA with explicitly trusted client roots. Verify chain, both names and expiry without bypasses. Keep issuer credentials and private keys out of the source archives. Design and price key delivery in the isolated network before approval.
5. **Private delivery** requires a reviewed Linux image, patched proxy and immutable paired builds prepared outside the isolated subnet. Consider a same-region private S3 bucket with a gateway endpoint restricted to the approved bucket, object versions and read role. Verify independent digests before use. No live package installation is assumed. CloudShell VPC storage is temporary and its menu does not support file upload or download.
6. **Static only** means the proxy serves exactly the two approved dist inventories. Never serve the source ZIP, credentials, controls or logs. The backend and Atlas remain disconnected. The Step 313 systemd unit checks inputs only. No runtime, workers, sign-in, notifications, bookings, payments or charging are enabled.

## Acceptance evidence required later

| Check | Required result before considering further access |
| --- | --- |
| Identity, access and TLS | Owner-only authorization and private resolution. Both exact certificate names, valid chain, correct origin and isolated site responses. Review all associated rules and demonstrate revocation. |
| Customer and admin | Byte match both inventories, root documents, lazy chunks and MIME types. Verify customer deep links, admin separation, no indexing, HTML revalidation and immutable approved assets. |
| Closed paths | No source maps, private control files, unknown assets or unrelated API responses. Expected closed login and refresh responses remain local. Verify conflicting authority and origin are refused. |
| Static health | Match the existing offline router. GET /api/v1/health returns local HTTP 502 with Health unavailable. Zero upstream requests. A 200 here fails this proposal. |
| Rollback | Select the two verified roots together. If no previous pair exists, close access and use a verified maintenance response. On mismatch close access, restore the prior pair if verified and recheck both. Never change database state during a static rollback. |
| Recovery | Record redacted outcomes, UTC timestamps and artifact references. Rebuild from trusted material in a separately approved session. Measure recovery time. A single VM has no automatic failover. |

The earlier synthetic 503 to 200 to 503 sequence only exercises the local proxy. If a real backend is approved later, use the same-host loopback GET /api/v1/health on 127.0.0.1 port 5000 only. Strip credentials and cookies, reject redirects, limit to four seconds and 2,048 bytes, and validate the exact response fields before preserving 200 or 503. Require a separate Linux runtime and restricted credential handoff.

M0 and Flex do not meet the proposed Atlas private connectivity requirement. Keep the current cluster unchanged. A later dedicated option needs a fresh region and networking quote, approval, staging-only permissions, pinned SRV and TLS, replica primary, watthood_staging and read-only verification of 23 collections and 52 indexes. Keep automatic schema operations disabled. Require backup and restore evidence plus separate migration approval.

## Cost and shutdown

Planning inputs checked 22 December 2026. These are illustrative rates. Reprice in the selected account before a spending decision.

| Component | USD calculation for the month |
| --- | ---: |
| Linux t3.small | 24 h × 0.0224 = 0.5376 |
| Retained gp3 | 20 GB × 0.0912 = 1.8240 |
| One standard private hosted zone | 0.5000 |
| Other AWS allowance, provisional | 2.0000 |
| AWS subtotal before credits | 4.8616 |

Multiply combined USD by ₹100 per USD and 1.20, then add any all-in INR expenses and round up. The exchange rate and 20% contingency are assumptions. Include existing bills even when the test does not use Atlas. No credits, purchases or tax treatment are assumed.

| Illustrative Atlas bill | Combined estimate | Remaining from ₹2,500 |
| --- | ---: | ---: |
| M0 at $0 | ₹584 | ₹1,916 |
| Flex at $8 | ₹1,544 | ₹956 |
| Flex at $30 | ₹4,184 | ₹1,684 over |

With these inputs the last affordable Atlas amount is $15.97. At 744 compute hours even the $0 case reaches ₹2,519. The first proposed four hours count towards 24 monthly hours. Confirm full purchase-month domain and certificate costs, exchange rate, taxes, current account usage, CPU credits, transfer, snapshots, storage, endpoints, logging and monitoring. Replace the $2 allowance with a quote. Do not rely on credits, a minimum Flex bill or budget alerts to guarantee the ceiling.

## Approval and closure record

Keep specific identities and billing evidence private. All items below are pending.

- Confirm AWS owner, plan, supported services, region, credit expiry and Atlas tier, location and full expected bill. Review the high-usage case. Defer if the ceiling cannot be protected.
- Assign separate responsibilities for access revocation, billing, shutdown, maintenance, certificates and recovery. Confirm a functioning emergency contact and fallback operator procedure.
- Before any launch approval, specify the exact resource list, inventory of retained data, start and stop in IST, cleanup deadline and authorized amount. Obtain separate explicit approval for those actions.
- Propose alerts at 50%, 80% and 100% of the AWS allowance left after Atlas and other costs. Monitor Atlas separately. Budget notifications can lag. Arrange a one-time stop schedule limited to the intended VM, verify execution and assign a manual fallback.
- Monitor VM status, CPU credits, memory, disk, certificate expiry and HTTP errors. Price any private logging path and minimize log retention. End tester sessions, revoke access, close web traffic and confirm the VM stopped. Verify any existing connections have ended.
- Reconcile continuing EBS, DNS, snapshots, logs, object versions and other fees. Obtain separate approval before deletion. Verify restoration material first, then check closure and the final bill after reporting catches up.

## References for review

- [AWS calculator](https://calculator.aws/) · [Mumbai compute estimate](https://cloud-credits.org/prices/ec2/t3-small/ap-south-1) · [Mumbai disk estimate](https://aws-pricing.com/ap-south-1.html) · [Route 53 pricing](https://aws.amazon.com/route53/pricing/). Regional estimates use third-party trackers.
- [CloudShell VPC](https://docs.aws.amazon.com/cloudshell/latest/userguide/using-cshell-in-vpc.html) · [Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html) · [Private zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-private.html) · [DNS-01](https://letsencrypt.org/docs/challenge-types/) · [S3 gateway endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html).
- [Budget delays](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) · [Instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html) · [Flex billing](https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/) · [Peering](https://www.mongodb.com/docs/atlas/security-vpc-peering/) · [Private endpoints](https://www.mongodb.com/docs/atlas/security-private-endpoint/).
