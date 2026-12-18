# Steps 254–256 | Test billing foundation

This patch adds isolated helpers and Mongoose models. Nothing imports them into the running app. It leaves the charging and booking APIs, environment files, dependency manifests, production activation flags and existing documents unchanged.

## Billing rules

- A synthetic booking has one BillingTerms snapshot. It binds the booking, driver, host, charger, agreed electricity rate, version, fee basis points, test tax basis points and acceptance time. Legacy bookings without a snapshot cannot use the builder. The acceptance time must be no later than both scheduled start and check-in.
- buildTestInvoice expects trusted, server-loaded booking, charging session and terms. It checks completed states, references, INR, accepted rate, distinct reading IDs and the stored subtotal against integer Wh. Charging completion remains responsible for verification of meter evidence. The builder does not authenticate a caller or prove consent. No real booking is assigned terms in this batch.
- The platform fee is calculated on the verified electricity subtotal. A synthetic tax applies only to that fee. Supply both rates explicitly, including zero. Rates are integer basis points in the test range 0–10000. BigInt intermediates preserve precision. Round half up to paise after each line and reject an unsafe total. No commercial or tax policy is selected.
- The fixture uses 20 kWh at INR 8/kWh, a sample 5% fee and zero synthetic tax. The host gross share is INR 160, platform fee INR 8 and driver total INR 168. No funds move.
- A zero balance generates neither a posting nor an attempt. A positive InvoicePosting balances a receivable debit against host, platform and synthetic tax credits. PaymentAttempt records only a fake intent for a positive amount. The same operation ID cannot be inserted twice. Different IDs can still create multiple intents. Capture and payout are outside this batch.

## Persistence limits

The four models in paymentFoundation.model.js use strict fields, explicit test mode and no automatic index creation. Normal document saves cannot rewrite stored rows. Query updates, deletes and bulk writes are blocked by middleware. This protection does not cover the raw MongoDB driver or privileged operations. Models validate individual record shape. Only the builders bind records together. Never expose model creation to client input.

The isolated verifier creates indexes explicitly, tests duplicate-key behavior and forces a rollback after invoice and posting writes. This exercises fixtures only. There is no rollout migration, runtime issuance service, accepted-terms collection flow, HTTP endpoint, provider, live tax logic, payment status, refund or settlement implementation. Future work must bind terms to the booking acceptance transaction, verify trusted source records, handle retries and conflicting attempts, and issue an invoice and posting atomically before exposing any checkout flow.

## Verification

Run Install.ps1 and Verify.ps1 from the extracted patch with -Root pointing to WattHood. The verifier runs npm test in backend and prompts for a dedicated MongoDB test URI with transaction support and permission to create and drop isolated databases. Use a test replica set or sharded cluster. Do not use production credentials. The generated database starts with wh_test_bill_ and is removed in finally. No environment file or global connection string is loaded. If the process is forcibly terminated, inspect the dedicated test cluster for leftover test databases. No dependency installation is needed in an already configured checkout.
