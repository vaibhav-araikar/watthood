# Steps 264–267 | Payment browser preview

This patch provides test-only driver payments, invoice printing, history filters, host earnings and a read-only finance view. All views run in one temporary React build using the repository's frontend dependencies. The server binds a random loopback port. It does not start a Vite development server, import application credentials, change the main website or admin routes, or mount a payment API in the real app.

## Run

Run the extracted Run.ps1 with -Root pointing at WattHood. It checks dependencies, adds only new files, runs backend and frontend unit tests, builds the normal frontend and builds a separate preview into an empty temporary folder. The MongoDB prompt requires a dedicated test replica set URI. Use -Browser for interactive acceptance. Without that switch the script exercises concurrent submissions and recovery over HTTP and automatically exits.

Five sessions share a synthetic driver and host. Test charging data, fees and terms are seeded through the fixture. Invoice issuance, simulated capture, partial refund, payout and dispute hold use the Batch 2–4 services. The demo creates synthetic completed sessions directly. It does not repeat actual login, consent or meter verification.

## Browser acceptance

Open the complete driver, host and finance URLs in three separate tabs. Keep the links private. They contain temporary role credentials in the URL fragment. The browser removes the fragment and keeps the capability in tab session storage for refresh. The links stop working when the launcher exits. Close the tabs after the test.

1. Driver starts with ₹188.16 due for Cedar Court. Check 22.4 kWh at ₹8 per kWh, ₹179.20 electricity, ₹8.96 simulated fee. Filter by partial refund. Fern Grove shows ₹42 refunded and ₹126 net. Print details if desired. The printout is marked as a simulation.
2. Host starts with ₹360 to be paid, ₹144 paid out and ₹100 on hold. Cedar Court is awaiting payment. Host sees no platform fee or tax data. Finance starts with ₹634.20 net collected, ₹144 paid to hosts and ₹42 refunded.
3. On the driver page, return to All statuses. Select Cedar Court, choose Simulate payment and cancel once. Check that the balance stays due. Confirm the simulation and wait for success. Reload the page. Amount due should be ₹0 and net paid ₹822.36.
4. Refresh the host and finance views. Host To be paid becomes ₹539.20. Paid out remains ₹144 and the hold stays ₹100. Finance net collected becomes ₹822.36. Neither role can initiate a payment.
5. Try a narrow window. Select a session to see details, then use All sessions to return. Press Enter in PowerShell only after the driver simulation succeeds. The launcher checks for exactly one additional capture before cleanup. The server cannot certify which manual checks you completed.

## Limitations

Test credentials only authorize seeded, fixed role projections. The finance view is part of this preview, separate from the deployed admin app. Future production integration requires the application's authenticated sessions, authorization, booking consent, approved policies, provider verification, checkout recovery and controlled release. No live transfer or payout is available. Summary cards cover all sessions even when history is filtered. Refund and payout controls are intentionally unavailable here. The preview uses test dates relative to the launch date and five fixed synthetic sites. If interrupted before cleanup, check the dedicated test cluster for temporary wh_test_pay_ databases.
