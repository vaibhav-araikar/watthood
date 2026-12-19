# Reports and disputes · Step 277

This batch implements private, booking-linked case intake in a test harness. It adds no production routes, dashboard, provider calls or background workers. Review-specific reports still use the existing review moderation workflow. This test service does not monitor emergencies or send alerts.

## Eligibility and case types

Use an active verified account with a matching, unexpired and unrevoked login. The service resolves the driver and host owner from the stored booking and host. A host opening a case must be a verified host with an approved host record. A driver may still report a cancelled booking or a suspended host. Unrelated accounts cannot open cases or see another participant's receipt.

The following rules are defaults for the isolated prototype. They need product review before launch.

| Category | Type | Eligibility | Duplicate policy |
| --- | --- | --- | --- |
| safety, conduct, charger_access | Report | Recognized booking, including cancelled | New incident keys allow separate reports |
| booking | Dispute | Recognized booking, including cancelled | One per reporter and booking for this topic |
| meter | Dispute | Matching active, awaiting-final-verification or completed charging session | One per reporter and booking for this topic |
| billing | Dispute | Completed booking and matching completed charging session | One per reporter and booking for this topic |

A meter dispute may challenge a reading before verification. A billing case requests investigation of a completed session. Its existence makes no claim about invoice validity or payment. The next stage must define follow-up submissions and reopening before production use.

## Service contract

The internal caller supplies authenticated account context and a booking ID separately. Pass only the following three fields to openTestCase. Keep the same random request ID on retries of one submission. Generate a new 16-byte random value encoded as 32 lowercase hexadecimal characters for a new incident.

```json
{
  "category": "meter",
  "requestId": "021f49121d52346a80f7d7d9472cb5c1",
  "description": "The final reading differs from the reading I saw at the charger."
}
```

Text is normalized to NFC and limited to 2,000 code points after trimming and newline normalization. Description text is untrusted and private. Do not send passwords, contact information, precise locations, payment details or access codes. A future UI should render it as text. Attachments and access to stored meter evidence require separate authorization.

- An identical retry within an account returns the original receipt with replayed set to true. Changed input under the same key returns a conflict. Each participant has a separate request namespace.
- getTestCaseReceipt requires the original reporter's active account. The opening receipt contains only the case ID, type, category, opening status and creation time. The opened value records intake and is not a live resolution status.
- Receipt retrieval checks the opening event. Case and event insertion use one transaction. Required unique indexes enforce request identity, dispute topic uniqueness and event revision. Account and login version writes serialize with suspension and logout. Case links use the transaction snapshot.
- Case descriptions and request IDs are excluded from normal projections. Explicit projections, raw queries and administrative database access can still retrieve sensitive data. Mongoose protections are application safeguards. Production needs access controls, retention rules, abuse limits and an audit policy.
- Opening a case does not release occupancy or booking slots, modify readings, change ratings, freeze payouts, issue refunds or resolve an existing payment hold. These actions require separate, authorized workflows.

## Verification

The guarded patch runs backend tests and the isolated database verifier. Supply only a dedicated MongoDB test replica set URI through the masked prompt. The verifier creates an empty database named wh_test_disputes_ with a random suffix, checks ownership and removes it on normal success or failure. Check for leftovers after a forced process interruption.

The service requires NODE_ENV=test, the explicit DISPUTES_TEST_ENABLED flag, a connected database with the exact generated test name pattern and the required unique indexes. The verifier sets the flag inside its process. Do not enable it in an application environment file.

Database checks use synthetic bookings and logins, real transactions, concurrent submissions, a forced failure after both writes, restricted receipt lookups, duplicate index probes and snapshots of occupied equipment and payment markers. Payment markers only check isolation. They are not settlement reconciliation tests.
