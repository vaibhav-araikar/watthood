# Step 293 · Platform settings foundation

This backend sandbox stores candidate operational settings in a disposable test database. Existing discovery and booking services continue to use their own rules. There is no HTTP endpoint, frontend, automatic rollout or production migration. Permission grants, fees, taxes, tokens, provider credentials and feature activation are outside the settings payload.

## Candidate settings

| Field | Initial value | Accepted integers |
| --- | ---: | --- |
| discoveryRadiusKm | 10 | 1 to the configured maximum |
| discoveryMaxRadiusKm | 50 | 1 to 50 |
| discoveryLimit | 20 | 1 to 50 |
| bookingAdvanceDays | 7 | 1 to 7 |
| bookingLeadMinutes | 15 | 15 to 120 in steps of 5 |
| bookingMaxMinutes | 480 | 30 to 480 in steps of 30 |

The baseline follows the current backend defaults and ceilings. The integer radius, five-minute lead steps, two-hour lead ceiling and 500-change sandbox limit are initial design choices. Search requests with explicit parameters, including the existing frontend limit, remain unchanged. No existing booking, slot, charge or invoice is rewritten.

## Access and consistency

Only a server-authenticated context from getAdminSession is accepted by design. Never obtain auth from a request body. Both operations recheck the database session, active super_admin role and admin:access. The separate testSettingsGrants record must use the admin ObjectId as _id, the same role, enabled set to true, and exactly settings:read or settings:manage. Both grants allow reads. Only settings:manage allows edits. The main role map stays unchanged. Session, admin and grant version increments protect transactions against overlapping revocation.

The verifier provisions a single operational record in platformSettings at revision zero. Requests require NODE_ENV=test, PLATFORM_SETTINGS_TEST_ENABLED=true and the exact wh_test_settings_ prefix followed by 20 lowercase hexadecimal characters. Missing collections or required indexes prevent operation. No defaults are created on demand.

- getTestPlatformSettings(auth) returns revision, values, canManage and the latest ten change summaries. A testSettingsAccess read receipt is required in the same transaction.
- changeTestPlatformSettings(auth, command) accepts the current revision, a requestId of 32 lowercase hexadecimal characters, a reason code (operations, safety or correction) and a nonempty changes object. Send only fields that differ. Generate a fresh ID per intended edit and preserve it for an exact retry.
- The service validates the merged settings, including the radius cap. A change updates the snapshot and inserts a platformSettingChanges event together. Each event contains the login, admin, request ID, before and after values, reason, timestamp and new revision. Mongoose blocks updates and deletes through the audit models. Direct database access needs separate controls.
- A successful change returns revision, reason, changedAt and the approved field deltas. An exact retry by the same authorized admin returns the original receipt even after later edits. It never reapplies that edit. Reload the current snapshot before making another change.
- The history check starts at the baseline and compares each consecutive version to the stored head. The sandbox rejects a broken chain or missing head. This consistency check does not prevent coordinated rewriting by a privileged database operator. The change log stays separate from the existing eight-source audit timeline.

## Verification

Use a dedicated test MongoDB replica set. The patch runs backend tests, isolated admin authentication checks and the settings verifier. The latter uses synthetic logins, checks real unique indexes, forces a write failure after the snapshot update, tests concurrent submissions and competing administrators, attempts invalid edits, and checks revocation, corruption and runtime deactivation. Temporary databases are dropped on normal completion and handled failures.

Before production use, review the limits and authorization policy, connect only approved consumers, plan version migrations and historical retention, and design an independent financial policy approval process.
