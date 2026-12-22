# Private staging monitoring rehearsal

Phase 6 · Stage 20 · Step 319 · Batch 16
Baseline ddabeed00a3e49937e398ef989a07294d5169ade

**Release HOLD.** Use this offline rehearsal while the backend remains off and Atlas is disconnected. There is no running monitor, probe, telemetry subscription, alert destination, automated restart, DNS change or spend approval. A passing rehearsal says nothing about current availability.

## Run

From the project root use `node scripts/stagingMonitoring.mjs --verify` for the prior 127 cases and 28 monitoring cases. The Windows wrapper is `scripts/Verify-StagingMonitoring.ps1`. Use `node scripts/stagingMonitoring.mjs` for the sample summary only. No URLs, credentials, account data, external logs or file paths are accepted as arguments.

The tests load the existing local router with HTTP and TLS replaced by doubles and the application health handler with the Step 316 fixture. Both example origins are checked. The shared response validator is unavailable in this offline subset and is deliberately unreachable in the static test. The backend fixture uses the example shared route. No sockets are opened. Checking real certificates, shared code, delivery, performance and server availability requires a separately approved exercise.

## Read the signals

| Observation | Offline interpretation | Owner action if later observed in an approved environment |
| --- | --- | --- |
| Static preview, customer or admin | Exact GET /api/v1/health, 502, fixed Health unavailable body and evidence of zero upstream calls | Verify the configured mode and independent upstream count. This result alone cannot establish whether static pages load. |
| Static preview, unexpected upstream or service | Immediate review | Pause the exercise, keep ingress restricted and confirm which proxy profile is running. |
| Health simulation, 200 | Connection state reported connected at the sample timestamp | Check other signals. The endpoint does not run a fresh database ping, verify indexes or certify application readiness. |
| Health simulation, 503 | Handler reports a disconnected database | Keep application routes closed. Investigate connection state and the last known successful startup privately. |
| Health simulation, 502 | Upstream unavailable or proxy validation failed | Check the listener, local route and response validation. The status alone cannot diagnose an Atlas outage. |
| Missing result, timeout, invalid body or clock drift | Failed observation | Confirm scheduling, observer availability and clock synchronization before assuming a service outage. |
| Untrusted TLS, redirect, unexpected cookie or wrong request path | Immediate review | Stop further attempts until the intended origin, trust, request and privacy controls are confirmed. |

The observer expects no-store, JSON, no cookies, no redirect and a positive TLS trust signal. The simulated backend profile expects exactly one upstream call. The cutoff is 4,000 ms, with a 2,048-byte maximum body. The sample proxy emits compact JSON. Duplicate keys, extra fields, invalid status/body combinations and noncanonical times fail validation. The offline freshness examples allow up to 90 seconds of age or 5 seconds of future clock skew. These last two limits are proposals.

## Draft scheduling and escalation

Use independent customer, admin and host timelines. The policy consumes scheduled tick times supplied by a simulation. Web intervals are one minute and host intervals are five minutes. It does not schedule probes. An explicit missing sample counts as a warning. Duplicates and early events are rejected. A time gap breaks a streak and leaves an open incident open. If the observer itself stops, no events will be processed. A future design needs an independent observer heartbeat.

- Two consecutive warning samples on one stream open a simulated incident. A critical sample opens it immediately. Subsequent failing samples do not generate duplicate transitions. Two consecutive good samples on that stream clear the incident. A clear never enables traffic or services.
- The host stream reports one prioritized reason. A failed instance check or expired certificate is critical. Missing metrics need review. Warning examples are 14 or fewer certificate days, disk usage at least 90%, memory or CPU usage at least 85%, or a CPU credit balance at or below 10. These are discussion values. Calibrate them against an approved host and a measured workload.
- Host samples are synthetic. The model assumes a burstable host matching the earlier proposal. It does not query EC2, sample this computer, read a certificate or measure the Atlas server. Real monitoring must track source timestamps, metric coverage, CPU credit applicability, HTTP error rates, response latency and actual TLS expiry.
- A future owner must approve the recipient, backup contact, notification channel, escalation time, planned maintenance windows and end-of-session shutdown. Record only a UTC window, stream, profile, fixed reason, transition and response owner in the approved incident record. Avoid bodies, raw paths, customer identifiers, cookies, account IDs, connection strings and exception text.
- For a real incident, contain access first, confirm the planned profile, review independent evidence, preserve the previous paired static builds and consult the Step 318 recovery plan. No automatic failover, session release, outbox replay, restart, rollback or migration is authorized.

## Cost and readiness

The combined planning ceiling stays INR 2,500 per month. Approved expenditure is INR 0. The Step 315 scenarios differ in region from the earlier proposal and some amounts remain unknown. The monthly estimate remains unknown even with zero illustrative monitoring cost. The budget helper can flag a ceiling breach from known components alone. Do not count credits as permission or assume a free monitoring plan.

Before approving any provider, price the selected region's instance metrics, agent or exporter, custom metrics, API requests, alarms, dashboards, log ingestion, storage, queries, delivery, private connectivity, recovery costs and taxes. Count each once. Avoid raw request logging. Decide retention and deletion before collection. Review [EC2 instance metrics](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/viewing_metrics_with_cloudwatch.html), [agent metrics](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/metrics-collected-by-CloudWatch-agent.html) and [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) at approval time.

## Evidence still needed

Private DNS, trusted certificates, the private network boundary, real host status and metrics, an authorized monitoring path, owner routing and receipt, cost limits, backup and recovery evidence, shutdown and revocation remain open. Keep sign-in, database access, billing, real charging and customer communications disabled during this rehearsal.
