# Step 341 | Private access, revocation and shutdown

## What the rehearsal checks

Stage 20 requires evidence that owner access can be ended. This A4 rehearsal
uses synthetic identity and an ephemeral HTTPS listener on 127.0.0.1.
It does not authenticate a human, install an access service or change either
application. Keep all live access and release decisions on hold.

On Windows, run the following command from the checkout root with the
existing Node installation and Git for Windows with OpenSSL.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingAccess.ps1
```

The underlying test command is `node --test scripts/stagingAccess.test.mjs`.
It runs with two small fixtures. It does not need Docker or a saved build.
The separate Step 341 installation kit also checks the saved current static
pair in the restricted local Linux container and checks the earlier rollback
record. A fixture rerun does not reproduce that package test.

## Test model

- A process-local symbol represents the already authorized owner. No HTTP
  route issues a grant. Each grant gets a random value held only in memory.
  A bearer grant represents possession. It cannot prove a user's identity.
- One grant covers the two private test names. A request needs exactly one
  matching authorization value. Cookie-based access is disabled. Responses
  are marked no-store for the duration of the access test.
- The test uses the repository's static route mapping and a separate
  loopback listener. It never exposes the saved ZIP or its control files.
  Authorized static health returns HTTP 502. Unauthenticated health is
  denied along with both sites. Login and backend access remain disabled.
- The client trusts only the generated test certificate for its session.
  It connects through loopback with the selected server name. No OS trust
  store changes or application credentials are needed.
- The drill proves that both HTTPS connections were reused and were open
  before revocation. It waits for client-side closure. A replacement grant
  cannot bring back an earlier one.
- A controlled clock drives the socket expiry case. Separate tests exercise
  a native timer and check the exact deadline without a timer callback.
  No waiting for a real cloud session to expire is involved.
- Shutdown includes a third connection with an incomplete TLS handshake.
  The client checks that the port refuses a fresh connection, then starts
  another disposable listener and confirms that the old grants fail.
- All listener and agent cleanup runs even on a failed assertion.

## What remains open

This harness is test code. Keep it out of the deployed path. Its deliberately
broad disconnect closes every socket on the isolated listener, which serves
only this one test owner. Revocation cannot erase content a client already
received. The test supplies no evidence about previously cached browser data.

Hosted A4 still needs a designated owner, actual identity verification,
a private network path, an approved time window, explicit revocation and
shutdown authority, termination of established sessions, denied reconnects
and a separate review of resources and charges after teardown. Record only
sanitized observations and UTC times privately. The AWS plan change stays
on hold. Authorized spend is INR 0. Backend and Atlas stay disconnected.
