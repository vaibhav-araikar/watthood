# Controlled charging browser acceptance (250A)

Use a dedicated test MongoDB account/URI only. No real charger or payment. Run Verify.ps1 interactively from the patch. Close other servers on port 5188. Do not edit normal .env. Temporary test accounts, database and meter PNGs are created; Enter ends the run and cleans up. Use two independent browser profiles (two incognito windows of the same browser may share cookies).

1. Sign in with the printed driver and host credentials. Open the printed URLs. Check booking navigation in both roles.
2. Driver checks in and generates authorization. Copy the token before hiding the driver tab; hidden tabs clear secrets. Host refreshes and verifies the token. Do not share outside this test.
3. Host refreshes and submits 1450.200 kWh with initial.png. Driver refreshes, views evidence and confirms. Refresh again to verify recovery.
4. Host refreshes and starts the session. Wait at least 2 seconds, submit 1450.201 kWh with intermediate.png. Driver refreshes and checks pending consumption is unchanged, views evidence and confirms. Verify 0.001 kWh and Rs 0.01 after refresh.
5. Driver stops the simulated session. Host refreshes and submits 1450.202 kWh with final.png. Driver refreshes and verifies evidence. Either participant refreshes and completes. Both should show 0.002 kWh and Rs 0.02, no payable fee or payment claim.
6. Refresh completed pages. Verify no mutation actions. Check responsive mobile width, error states, no token or evidence after hiding tab/account switch; check cross-role route cannot mutate. Do not manually create other sessions during this fixture run.
7. Press Enter in launcher. It checks persisted completion, energy, cost, fee, booking, charger and slots then cleans up. Report manual UI outcomes separately; database assertions do not prove all UI checks. If incomplete, report the stage and error; cleanup still runs.

Known limitations: manual refresh, no hardware control, payment, full dispute resolution or production activation. No automated browser driver is included. Abrupt process termination may require manual cleanup of the printed isolated database and temporary files.
