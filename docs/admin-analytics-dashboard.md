# Step 287 · Admin analytics dashboard

Run the extracted Run.ps1 from PowerShell with -Root pointing to the WattHood repository. Add -Browser to keep the preview open. Verify.ps1 accepts the same arguments for repeat runs. Use a disposable test replica set with privileges for two isolated databases, collections and indexes. The scripts never use the development database name.

The dashboard is a separate React entry point. The default admin build and production routes are unchanged. The test harness serves a temporary build on 127.0.0.1. Two workers each own one randomized database and run the existing controlled analytics app. A server-side bridge sends requests only to those two fixed local endpoints. Both check a synthetic analyst login and an explicit grant. The browser receives a temporary preview key in a URL fragment. The page clears the fragment and keeps the key in memory. Do not share the link or include it in logs or screenshots. Locking clears access in that tab. The original link remains usable until the preview closes.

## Browser check

1. Wait for both data checks. Open the full private link, including the fragment, in a local browser. Keep PowerShell open.
2. Operations should show 1,284 registered users, 186 chargers, 215 completed sessions, 2,152.8 kWh and 308 bookings. Choose Bookings, Sessions and Energy. Hover, touch or focus individual points. Compare the chart with the table. Expand the eight booking statuses. The last day is partial, using India time.
3. Finance should show INR 634.20 net collections, 30.20 platform fees, 42.00 refunded and 460.00 outstanding for hosts. Host earnings of 604.00 include 144.00 already paid. Confirm that a further 188.16 is due. Finance covers the entire simulator ledger. It has no time series. The five test invoices are independent of the operations fixture.
4. Use Refresh and switch reports. Confirm that only the selected report appears. Try a narrow window and keyboard navigation. Lock the dashboard, then reload. The data stays hidden until the private link is opened again.
5. Close the tab and press Enter in the original terminal. Wait for two cleanup messages and the final verification result. The browser launcher also closes after 20 minutes. Avoid interrupting cleanup. Report browser observations separately.

The verifier runs backend and admin tests, builds the standard admin and isolated dashboard, checks both authenticated APIs, retrieves the preview assets and compares report totals. A successful terminal result does not certify visual acceptance. No real payment, production login or public route is involved.
