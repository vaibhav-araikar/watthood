# Local staging health listener and proxy

Phase 6, Stage 20, Step 333, B1. Base main abec5a56b8d7555a614bea2c0e54210cf35cc932.

Run `node scripts/stagingHealthLoopback.mjs --verify` from the repository root with the
existing Node runtime, Git and OpenSSL. Windows PowerShell can also run
`.\scripts\Verify-StagingHealthLoopback.ps1`. No package installation or cloud
configuration is needed. The test runner uses the Node VM module API as in Step 316.
Only run these checks on reviewed source. A VM is used for dependency injection,
not as an isolation boundary for unknown code.

## Scope

The Step 316 fixture now accepts an optional HTTP server factory. Existing callers
retain the in-memory listener. The new cases use Node HTTP on 127.0.0.1 with port
zero so the OS chooses a temporary port. The adapter rejects any other bind before
calling listen. The staging policy and the planned port 5000 remain unchanged.

The tests exercise the repository's connectHealthDatabase and listenWhenReady
functions with a synthetic driver, model plan and index catalog. The listener uses
the repository's exact method and path gate. The app.js health callback receives a
minimal Express response adapter. The dispatch fixture does not run the full
Express middleware stack. Real HTTPS requests use the existing staging router
and both reserved package names. TLS trust is limited to the temporary test
certificate and test client. The web roots are empty for these probes.

## Reading the results

The 32 configuration and 20 logging regression cases must pass. The new 11
cases have fixed positions in the sanitized console summary.

| Case | What must hold |
| --- | --- |
| 1 | The old fixture uses its in-memory listener by default. |
| 2–5 | An unavailable primary, schema mismatch, missing index or dropped connection stops readiness before the HTTP server is created. |
| 6 | The real listener binds to loopback after the simulated catalog check. Only the connected state produces 200. Disconnected, connecting and disconnecting produce 503. |
| 7 | Other methods, query strings, alternative paths, sign-in and business requests never reach the app callback. |
| 8 | Both HTTPS origins observe 200, 503 and 200. One upstream GET is allowed per observation. Test cookies, authorization, origin and probe headers must be absent upstream. Step 319 classifies the observations. |
| 9 | The HTTPS proxy blocks the other methods and paths, conflicting origins and mismatched authorities without calling the listener. |
| 10 | The static profile returns 502 on both origins with zero upstream calls even when the test listener exists. |
| 11 | Repeated stop requests share one promise, close an accepted idle TCP socket and disconnect the synthetic driver once. |

A failed case is a stop condition. Keep the original source and private build
records. Report only the failing suite name and case numbers. The test suite
closes its temporary listeners. No domain, hosts file, trust store, private
package, database or deployed resource is changed.

## Limits

The local test does not approve the Linux service, network access, actual
credentials, real database readiness, process signal delivery on a host, cloud
shutdown or access revocation. It does not exercise registration or authenticate
a user. Keep the static profile, backend launch, workers, migrations and external
delivery gated. Release HOLD. Authorized spend INR 0.
