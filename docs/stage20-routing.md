# Step 308 · Local HTTPS routing rehearsal

Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingRouting.ps1` from the WattHood root. The ZIP's Run.ps1 performs installation and this verification together. Use the installed project dependencies, Git, Node and OpenSSL with support for the req -addext option. On Windows the verifier looks in Git for Windows first, then on PATH. No MongoDB URI, staging account, DNS change, hosts-file entry or certificate installation is needed.

The runner exports HEAD to a temporary directory, checks that Step 307 is committed and overlays only the three routing scripts. It runs the nine deployment tests and eight routing tests, builds both sites with the existing preflight settings, then checks actual HTTPS responses. It reuses local node_modules links and removes them before cleaning up the directory. The verifier leaves project builds and environment files untouched. A failure stops the batch. If Git reports an uncommitted Step 307 file, review and commit the verified files first.

## Requests and expected responses

The temporary HTTPS server and upstream HTTP listeners bind only to 127.0.0.1 on ephemeral ports. The test requests connect to this address with an explicit TLS server name and Host. A disposable one-day certificate covers app.example.test and admin.example.test. Only the test client trusts it. The private key stays in memory. No trust-store or public server changes are made.

| Request | Expected response |
| --- | --- |
| Customer root, sign-in page, supported account, booking and charging links | Customer HTML with no-store. The sign-in API stays closed. |
| Admin root | Separate admin HTML with no-store and noindex. Admin navigation currently uses component state. |
| Hashed script or stylesheet | Exact bytes from that site's output with a long-lived immutable cache policy. |
| Missing file, unknown path, other application bundle or disabled API | JSON 404. Never return application HTML for these requests. |
| Mismatched Host and TLS name, or cross-origin request | 421 or 403 respectively. Unknown certificate names fail validation. |
| Exact GET /api/v1/health | Actual disconnected Express application returns 503. A separate synthetic upstream supplies a valid 200. |
| Invalid health response, redirect, cookie, oversized payload or extra response field | Generic JSON 502. No credentials are forwarded to the loopback health listener. |

The verifier checks direct document and asset delivery. It does not execute the React applications, test connected Atlas health or re-run the migration suite. Step 307 covers connected database checks separately. There is no production proxy or general-purpose forwarding service here. This local policy deliberately excludes external resources, including Maps. Do not copy it to a live site without reviewing origins, allowed resources, authentication, cookies and caching.

## Release decision

Keep sign-in, workers, payments and production traffic closed. The next proposed step is a browser smoke test of both built applications over HTTPS, including deep links, blocked login and stale assets. Provider configuration, DNS, hosted TLS, browser sessions, backup restore, alerts and rollback remain separate checks.
