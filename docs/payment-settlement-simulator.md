# Payment Batch 4 | Steps 261–263

This development patch adds an internal settlement simulator. It requires NODE_ENV=test and an isolated wh_test_pay_ database with a random suffix. It adds no public endpoints or production settings. No money moves.

## Rules used by the simulator

- A verified Batch 3 capture, invoice, matching gross posting, fake checkout attempt and applied event must agree. Pending or review events on the order and review status on the checkout block new financial operations. The verifier uses synthetic approved hosts and a separate enabled, verified testPayees record bound to the same host, owner and merchant. The simulator checks eligibility at payout reservation and confirmation.
- Refunds use an explicit test allocation in integer paise. Host, platform fee and synthetic tax credits have independent remaining limits. No commercial allocation or tax rule is selected. The synthetic 16800 paise capture includes 16000 for electricity and 800 for the fee. A refund of 4000 for electricity and 200 for the fee leaves 12000 payable to the host and 600 in platform fee.
- One pending operation at a time per invoice. The journal records a reservation without moving balances. A trusted matching outcome either confirms the operation or releases the reservation as failed. An unknown outcome stays pending. Reuse the original operation ID and input on retries. A repeated request returns the original acknowledgement and does not reapply the operation.
- Payout is a single simulated transfer of the full remaining electricity credit. A full refund leaves zero payable. The simulator declines automatic refunds after payout. A real post-settlement adjustment and recovery policy remains open.
- Only confirmed operations post amounts. The host, fee and tax debits sum to the clearing credit. Replay checks sequence order, ceilings, pending identity, balanced credits and conservation of the captured amount. Duplicate or contradictory writes are blocked by model checks, unique indexes and a shared checkout version write inside each mutation transaction.
- A dispute hold blocks new reservations and confirmation. A matching release clears the hold. A definitive failure may close a pending reservation during a dispute. A dispute does not reverse posted transfers. No real dispute adjudication is implemented.

## Reconciliation and trust boundary

The internal caller supplies a trusted simulated statement containing merchant account, fake provider, test mode, INR, order, payment and host IDs, and captured, refunded and paid amounts. Reconciliation compares these values with the stored records at a transaction snapshot. A mismatch returns the names of differing fields and a held result. It blocks that mismatched request. It does not create a permanent dispute. Use an explicit hold for a persistent freeze.

A confirmation or failure additionally requires the operation ID, kind, exact allocation, outcome and matching resulting totals. The verifier fabricates these statements for testing. No provider API, signature verification of settlement statements, bank confirmation, disbursement or real identity verification is included. Never accept these inputs directly from clients. Capture webhook checks from Batch 3 remain separate.

## Verification and remaining work

Run the extracted Run.ps1 from the repository root with -Root pointing at WattHood. It verifies Batch 2 and 3 dependencies, adds only the six new files, runs the backend tests and executes all three isolated payment verification scripts. Supply a dedicated test replica set URI at the masked prompt. The verifier exercises concurrent reservation, replay, post-write rollback, recovery, ownership, incorrect amounts, full and partial refunds, dispute holds, host eligibility and conflicting events. Automatic cleanup runs in finally. Check the dedicated cluster after forced interruption.

Before live use, implement an authenticated finance and support workflow, provider-verified statements and outcomes, independent reconciliation jobs, approved refund allocation and payout timing, real host onboarding, monitored exception handling and post-payout adjustments. Coordinate concurrent incoming event ingestion and host eligibility changes with release decisions before allowing external transfers. This simulator checks those other records at snapshot time. It does not lock out later events or host changes. The journal replays complete per-invoice history and is intended for controlled tests.
