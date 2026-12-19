# Step 271 | Reviews and ratings foundation

## Scope

This batch adds a private review model and an isolated submission service. No Express route imports it. The service requires NODE_ENV=test and a generated wh_test_reviews_ database name with 20 lowercase hexadecimal characters. The verifier uses synthetic records in a dedicated replica set. No payment, discovery, booking, charging, admin or frontend behavior changes.

## Initial policy

Each participant can submit one rating of the other account per completed charging session. The driver rates the host account, and the approved host owner rates the driver. Charger and host profile IDs identify context. The host profile ID is distinct from its owner's user ID. There is no separate charger score in this batch. The stored direction keeps the two reputations separate even when a user serves both roles on different bookings.

The request contains a whole-number rating from 1 through 5 and an optional plain-text comment. The limit is 500 Unicode code points after trimming and NFC normalization, with a raw limit of 1,000 UTF-16 code units. Newlines are normalized. Malformed Unicode, selected directional controls, disallowed control characters and unknown fields are rejected. Comments may contain personal details or markup. Keep them private, moderate before publication and render as text only. No automated redaction is claimed.

A completed zero-energy session can qualify. Eligibility does not depend on payment or payout. This keeps the test independent of the payment simulator. The fixture applies no review deadline. Confirm eligibility rules, retention, handling of disputes, the submission window and reciprocal visibility before exposing a route.

## Eligibility and records

1. The verifier supplies a server-side account identity. The service checks the login owner, expiry and revocation, active account and verified email. A host author must additionally own the approved profile and have the verified host role. An unrelated account gets the same response as a missing session.
2. Both charging session and booking must be completed. The host, driver, vehicle, charger and price must agree. A host cannot rate themselves. The service verifies the charger ownership link using the host profile.
3. Distinct verified initial and final manual readings must reference the same session and charger. Each reading must have been submitted by the host owner and verified by the driver. The service checks their chronology, distinct evidence references, energy delta and rounded electricity subtotal. The existing charging completion path owns image validation. This service does not fetch images or reverify image contents.
4. The reviews collection stores private relationship IDs, direction, score, comment, pending status and creation time. A unique index on sessionId plus direction prevents repeated submissions. A second unique index on bookingId plus direction prevents a second session from duplicating the same booking review. Secondary indexes support future author history, recipient history and moderation queues. Provision and verify indexes before allowing any writes.
5. An identical normalized retry returns the existing receipt. A conflicting submission fails with 409. Receipts expose only the review ID, pending status and replay flag. Comments are excluded from default model queries. Never serialize raw database documents or lean results to clients.
6. The transaction increments version counters on the author login and user, plus the host profile for a host author. These writes serialize concurrent account changes. Failed submissions roll back these increments. Historical completed bookings and sessions are read as a snapshot. Application middleware blocks common edits and deletions. Raw database access bypasses middleware, so enforce least privilege before deployment.

## Verification

Run the extracted Run.ps1 from PowerShell with -Root pointing to WattHood. It preflights and installs seven files, runs the backend test suite, prompts once for a dedicated test MongoDB replica set URI and launches the isolated database checks. Never enter a production URI. If verification fails, rerun Verify.ps1 from the same extracted folder. The verifier drops only its generated database after checking its name and initial emptiness. An abrupt interruption can leave a test database behind. Confirm ownership before cleanup.

The checks cover login expiry and revocation, account isolation, invalid records, operator-controlled fields, forced rollback, live unique indexes, concurrent matching and conflicting submissions, private receipts and preservation of the booking and session. They use synthetic data. No browser, real login or public endpoint is tested here.

## Remaining integration

- Implement audited moderation and reporting, explicit release and removal rules and rate limits. Pending reviews must never contribute to ratings.
- Compute host and driver aggregates separately from eligible published decisions. Show a count and an average. Treat no eligible reviews as unrated.
- Integrate server authentication and account isolation, coordinate eligibility with later disputes or suspensions, and test the full charging-to-review journey.
- Add driver, host and admin interfaces with privacy checks, controlled browser coverage and an independent release review.
