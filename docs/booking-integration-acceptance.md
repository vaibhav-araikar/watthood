# Booking integration acceptance checklist (Step 229C)

Run the patch Verify.ps1 from the repository root with a dedicated MongoDB test deployment URI. It runs backend tests, the four existing database suites including the new cross-layer contract journey, frontend tests and production build. The API script uses a random wh_test_api_ database and loopback ephemeral HTTP listener, synthetic fixtures, and finally cleanup. No normal booking activation changes. Never use a production database URI.

The cross-layer test executes real booking HTTP routes and frontend pure JS parsers; it is not a browser test. The API fixture has a synthetic address and is not intended for real navigation. Google Maps, React rendering, user login and session switching are not covered by this test.

Manual browser acceptance (normal development, booking writes disabled):
- Verify existing login, driver and host navigation, booking detail route, notifications and sign out.
- Confirm disabled booking state is understandable and no request can be submitted.
- Check mobile layout, loading and error states, no unexpected console exceptions.
- Check account switching does not render the prior account's private data.

Populated browser acceptance requires a separate controlled browser fixture environment (not provided by this patch). Do not enable booking APIs against normal development or production data. Before activation verify discovery/map, driver availability and submission, host acceptance/rejection/cancellation, notification links and polling, expiry, stale revisions, private location reveal and removal, and mobile layout with synthetic accounts. Record evidence per case; do not mark unexecuted checks passed.

Actual charging sessions, metering and payment settlement remain outside this module.
