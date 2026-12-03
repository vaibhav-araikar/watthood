# Payment architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

## 12. Charging and Metering Architecture

### Development Environment

- Use simulated charging data.
- Use sandbox payments only.
- Never permit simulated readings to generate real customer charges.
- Clearly label simulated readings in development interfaces.

### Initial Controlled Pilot

- Use a suitable verified dedicated energy meter.
- Record initial and final meter readings.
- Collect photographic evidence.
- Allow both driver and host to confirm readings.
- Route disagreements to dispute resolution.
- Validate meter identity and reading consistency.

### Future Integration

- Support compatible smart chargers.
- Support OCPP integrations where appropriate.
- Support automated meter readings.
- Support real-time energy monitoring when hardware permits.
- Do not assume direct vehicle BMS access.

Billing formulas:

Energy consumed = Final meter reading - Initial meter reading.

Host charging amount = Energy consumed × Host rate.

Convenience fee = Host charging amount × Applicable platform fee percentage.

Total payable = Host charging amount + Convenience fee + Applicable taxes or disclosed charges.

The backend calculates and validates every financial amount.

Manual meter mode cannot automatically report live electricity consumption.

Software session controls cannot remotely switch physical charging equipment unless a supported hardware integration is available.

Do not display fabricated battery percentages or real-time energy readings.

## 17. Payment Architecture

Use Razorpay test mode during development.

Preferred production marketplace integration: Razorpay Route, subject to onboarding and approval.

Support:

- Server-generated payment orders
- Web checkout
- Compatible native Android checkout
- Compatible native iOS checkout
- UPI and other supported payment methods
- Signed webhook verification
- Idempotent payment processing
- Host linked-account onboarding
- Host settlement tracking
- Digital receipts
- Refunds
- Financial reconciliation
- Append-only financial ledger

Do not store card information or create an unauthorized internal wallet.

Payment success and host settlement success are separate statuses.

Payment after verified charging is proposed for a controlled pilot.

Evaluate advance payment or payment authorization before unrestricted public launch to protect hosts against non-payment.

Validate that the selected native payment SDK supports both Android and iOS and is compatible with Expo development builds.

Review applicable app store payment policies for real-world charging services before publishing.

All payment amounts must be calculated by the backend.

Never trust a client-side payment success response without appropriate server-side verification.
