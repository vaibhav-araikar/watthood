# WattHood — Payment module architecture (Steps 251–253)

Status: design proposal; no money movement or production activation. Baseline: charging milestone commit 36acaeb. The next implementation batch depends on approval of the fee and tax policy.

## 1. Business rules

WattHood connects a driver to a private fixed-location home charger. The host's agreed electricity rate is snapshotted at booking; verified meter readings determine the final energy. The host's gross entitlement is the verified electricity subtotal, and WattHood's convenience fee is added to the driver's bill, not subtracted from that subtotal.

Existing charging completion records energyConsumedWh and electricityCostPaise and leaves platformFeePaise null. Payment must use the completed session and its verified subtotal; never trust a client amount, reinterpret verified readings, or make charging completion depend on gateway availability. A completed charging session may still have an unpaid invoice. Payment cannot change physical occupancy or reopen released booking slots.

Use INR and integer paise throughout money records, Wh for energy, integer basis points (100 bps = 1%) for percentage policies. Proposed rounding is nearest paise, half up, using checked integer/BigInt arithmetic; reject negative, fractional, non-finite or overflowing values. Do not round electricity twice.

## 2. Proposed fee policy (not yet approved)

Start with a percentage-only convenience fee policy. The percentage is a configurable, versioned decision, not a hardcoded production rate. No minimum, maximum, flat charge, promotion, penalty, refund charge, tax rate or gateway surcharge is assumed. Propose that WattHood absorbs gateway processing charges from its own economics rather than changing the driver's invoice or silently reducing the host's entitlement; finance review required.

Illustrative fixture only:
- Verified electricity subtotal: 10000 paise (INR 100.00).
- Example policy: 500 bps (5%); fee 500 paise.
- Example tax amount: 0 paise solely in synthetic tests (not a tax determination).
- Driver payable: 10500 paise; host gross entitlement: 10000 paise; platform gross fee: 500 paise before costs and any applicable taxes.

Formula: feePaise = roundHalfUp(electricityCostPaise * feeBps / 10000). Driver total = electricity subtotal + fee + explicitly applicable, separately disclosed tax components. Fee and tax amounts must be reconciled with the agreed price presentation and legal invoice requirements. No real invoice may be issued under an unknown tax policy.

Snapshot the policy version and full price disclosure before a new booking is accepted; later changes never alter that booking's terms. Existing bookings without a compatible agreed snapshot must not silently acquire a new fee. Keep them out of live billing until a migration and consent policy is approved. Zero-total sessions do not create gateway orders; the zero-balance handling policy must be defined and tested.

Illustrative test fixture: subtotal 110 paise at 500 bps => fee 6 paise; subtotal 0 => fee 0. These examples do not activate a fee or tax rate.

## 3. Data ownership and separation

Proposed collections (inspect existing models before implementation; names provisional):
- invoices: unique base invoice per completed session; booking/driver/host references, energy and cost snapshots, policy version, immutable base line items, currency, total, issue state, revisions; corrections via credit/debit adjustments rather than rewriting amounts.
- transactions: payment attempts and provider order/payment references, expected amount, currency, lifecycle, reconciliation state; unique provider account/environment plus non-null reference indexes; one applied collection per invoice. Extra captures must be recorded for reconciliation, never silently discarded.
- paymentEvents: durable receipt of authenticated gateway notifications; scoped unique event identifier, processing status, safe normalized fields, retry/lease information. Minimize persisted sensitive payload data and define retention before deployment.
- payouts: host entitlement, provider linked account reference, transfer/settlement state, unique business operation key, eligible amount, refund/dispute adjustment history.
- ledger entries (proposed): append-only balanced financial postings with unique operation references; separate receivable, cash/clearing, host payable, platform fee, taxes, refund and chargeback adjustments. Finance review of chart of accounts and posting rules required.
- platformSettings or dedicated fee policy collection: versioned financial policy, approval and effectivity; maintain audit trail and immutable historical versions.

Amounts and financial state transitions are server-owned. Use transactions and guarded updates to ensure invoice issuance, capture allocation, ledger posting, refund reservation and transfer eligibility cannot be duplicated. Do not perform irreversible external provider requests inside retryable MongoDB transaction callbacks. Persist operation intent before external calls; reconcile unknown results before retrying. Use provider-supported idempotency only where the exact operation documents it.

## 4. Lifecycle and APIs (planned, not mounted)

1. Completed verified session -> issue immutable bill exactly once using agreed terms.
2. Driver retrieves bill through participant-authorized API.
3. Driver initiates collection using server-selected amount and currency. Retry only under controlled state rules; unknown outcomes are reconciled first.
4. Gateway-hosted checkout collects payment details. Client callback is not authoritative proof of receipt.
5. Verify checkout proof where applicable; confirm captured amount, currency, merchant/environment, order and payment identifiers through authenticated provider information. Signed webhooks and reconciliation converge on the same idempotent business operation.
6. Apply verified capture and financial postings atomically; freeze collection on mismatch or duplicate capture and open an operational exception.
7. Once eligible under verified host onboarding, settlement, refunds and dispute policy, create provider-managed host transfer. Track transfer and bank settlement separately. Never interpret a successful checkout, transfer acceptance or API timeout as completed bank payout.
8. Provide driver receipt and host earnings views with status labels; claims of tax invoice eligibility depend on approved tax treatment.
9. Refunds, chargebacks and disputes remain distinct operations with independent state, cumulative amount ceilings and adjustment postings. No automatic release of disputed money.

Draft routes: GET /invoices/by-session/:sessionId, GET /invoices/:invoiceId, POST /invoices/:invoiceId/payment-attempts, POST /payment-webhooks/:provider, GET /host/earnings. Admin finance APIs need separate permission, redaction, audited reason and approval controls; no arbitrary status mutation. Actual route naming follows repository conventions at implementation.

Proposed states:
- Invoice issuance: issued, voided (only where permitted and traceable); collection status derived from posted collection/refund records.
- Payment attempt: created, pending, authorized, captured, failed, unknown; captured never regresses from stale events. Refund and chargeback progress tracked separately.
- Transfer: held, eligible, submitted, unknown, transferred, settled, failed, reversed; exact provider mapping must be verified. No double release of entitlement.

## 5. Gateway evaluation

Preferred candidate for controlled implementation: Razorpay Payment Gateway + Route, subject to user approval and provider acceptance of WattHood's marketplace and individual host model. Route documents linked accounts, split transfers and configurable settlement handling. Alternative: Cashfree Payment Gateway + Easy Split, which documents vendor onboarding, split settlement, refunds and reconciliation.

Provider adapter is isolated from invoice and ledger logic. Start with a local fake adapter and test-only environment; never request live keys for this batch. Before integration, verify actual endpoint contracts, supported methods, account onboarding, settlement schedules, dispute/chargeback treatment, refunds after transfers, provider fees and applicable taxes. Do not collect/store card numbers, CVV, UPI PIN or bank login credentials. Use provider-hosted workflows for sensitive payment/onboarding fields wherever feasible. Do not build a stored-value wallet or manually hold/split customer funds.

Official references reviewed 2026-12-18:
- https://razorpay.com/route/
- https://www.cashfree.com/docs/api-reference/payments/latest/split/easy-split-overview
- https://razorpay.com/blog/payment-gateway-webhooks-india/
- https://razorpay.com/blog/?p=24903

These are provider feature references, not a quote, account approval, compliance certification or guarantee of host eligibility.

## 6. Security and resilience

Default disabled payment and payout feature gates, independent of booking/charging gates. Separate test/live credentials and records, strict participant authorization, backend validation, no secret or raw provider error exposure, safe audit trails, HTTPS, bounded raw webhook body, signature check over original bytes before parsing, constant-time signature comparison where applicable. Acknowledge event receipt only after durable persistence; workers dedupe by event and separately by business operation, handle out-of-order events, retry with bounded backoff and reconcile missing events. Client return URLs, provider order association and currency/amount must be verified; no client-supplied payer, payee or fee overrides.

Reconciliation must compare invoice balances, captured amounts, provider settlement/transfer records, refunds and ledger balances. Record unknown or mismatched outcomes without creating a second charge or payout. Host payout onboarding changes require access controls and audit; freeze payout on disputes or inconsistent identity. Rate limit across instances before release. Never log secrets or expose other participants' financial data.

## 7. Implementation and acceptance sequence

- 251–253: architecture, fee decision, gateway evaluation (this document; choices pending approval).
- 254–256: money utilities, policy versioning, invoice/payment/ledger foundation and indexes.
- 257–260: idempotent issuance, checkout attempt service, provider adapter and signed webhook inbox.
- 261–263: reconciliation, refunds/disputes safeguards and host entitlement/transfer foundation.
- 264–267: driver checkout/receipt history, host earnings and restricted admin finance views.
- 268–270: controlled HTTP/browser and sandbox verification, failure injection, final regression, independent release review.

Test invalid/overflow amounts, rounding boundaries, legacy terms, concurrent invoice creation, capture replay, different events for same capture, wrong account/currency/amount, stale events, lost provider response, duplicate capture, failed writes, partial/full refunds and cumulative limits, refund/transfer races, host isolation and reconciliation recovery. Use synthetic data and dedicated test databases, clean up fixtures, and retain booking and charging regression checks.

## 8. Release blockers

Confirm pricing and disclosure, tax and invoicing treatment, marketplace/EV charging business eligibility, host onboarding/KYC, gateway commercial agreement, refund/chargeback and payout timing, settlement reconciliation, data retention, finance/accounting review and applicable legal and regulatory requirements with qualified Indian professionals and the chosen provider. No legal or tax conclusion is established here. Existing charging release blockers in docs/charging-module-milestone.md remain open. No production change is authorized by this design.
