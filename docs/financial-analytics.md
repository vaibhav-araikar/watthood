# Admin analytics, Batch 2

The backend service exports getTestFinancialSnapshot(auth) for isolated payment simulations. It returns an asOf timestamp, mode, currency, counts and integer INR paise totals. It has no public route and cannot transfer money, issue a refund or approve a payout.

## Access

The service requires NODE_ENV=test, ADMIN_FINANCE_TEST_ENABLED=true and a database named wh_test_pay_ followed by 20 lowercase hexadecimal characters. The operations switch is independent. The server supplies the authenticated admin and session IDs. The service checks the current login, active account, admin access, analytics permission and enabled role grant. The grant must also name the simulator account in the single testFinanceScope record with _id "merchant". Each test database represents one merchant. Do not mix merchants or insert real customer data.

A successful transaction inserts one analytics.finance.read audit entry with the admin, login, role and timestamp. It updates version counters on the authorization records to detect concurrent changes. It leaves bookings, charging sessions and payment records untouched. No account or transaction IDs appear in the result.

## Reading the totals

This is a cumulative snapshot of issued test invoices. A zero bill counts separately. A positive invoice contributes to due until captured. An authorization, a replay or a duplicate event adds no collections. The service recalculates invoice amounts from the saved terms, booking and completed charging session, checks posting amounts and capture links, then replays each settlement journal in sequence.

- Billed equals gross captured plus due.
- Gross captured equals net collected plus confirmed refunds.
- Net collected equals host earnings plus platform fees plus fee tax after refunds.
- Net collected also equals the simulator clearing balance plus confirmed host payouts.
- Host outstanding equals host earnings less payouts. This splits into held, reserved and unreserved amounts.

A hold takes priority over a reservation when classifying host balances. Pending refund and payout totals describe outstanding requests and can overlap held funds. Failed operations count separately. Unreserved funds do not establish payout eligibility. Platform fees exclude fee tax and do not measure profit.

In the five-invoice preview, the final payment moves due from 18,816 to zero and net collections from 63,420 to 82,236 paise. Confirmed refunds remain 4,200 and platform fees increase from 3,020 to 3,916. After capture, 78,320 in host earnings consists of 14,400 paid and 63,920 outstanding.

## Verification and limits

Use a dedicated disposable MongoDB test replica set. The script verify-financial-analytics-db.mjs creates its own randomized database and compares driver, host and finance previews. It also checks duplicate payments, failed refunds, reserved and confirmed payouts, denial paths, audit rollback and cleanup.

The service reads at most 5,000 records per source plus one overflow check. Oversized input, missing required ledgers, unresolved payment events, mismatched relationships and unsafe integer totals prevent a snapshot. Investigate the source or access failure before retrying. Do not substitute zeros. The timestamp records generation time within the transaction. No historical date filtering, API, dashboard or production activation is included.
