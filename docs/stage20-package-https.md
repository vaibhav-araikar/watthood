# Step 312 | Check the private ZIP over local HTTPS

This rehearsal reads an existing Step 311 ZIP. It starts short-lived listeners on 127.0.0.1 with automatically assigned ports. It never binds the configured staging port, contacts hosted services, changes DNS, modifies the system trust store or connects to a database. Release remains on hold.

## Inputs

Use the committed Step 311 checkout, Git, Node and OpenSSL as in Steps 308 and 309. The runner looks for OpenSSL bundled with Git for Windows first. Use the original archive path, the full build source commit and the SHA-256 from trusted Step 311 output. The revision used to create the ZIP can predate the commit adding the packaging scripts. The source must be HEAD or an ancestor and the frontend, admin, shared code and hosting example must match HEAD. Tracked local changes in those inputs stop the rehearsal.

For a repeat verification after installation, run from the repository root.

```powershell
$archive = Read-Host 'Full path to the Step 311 archive'
$hash = Read-Host 'Original SHA-256 from the build console'
$revision = Read-Host 'Full source revision from the build console'
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingPackageHttps.ps1 -Archive $archive -ExpectedSha256 $hash -Revision $revision
```

If temporary storage already removed the ZIP, run the extracted installer with -Root and -Rebuild on the committed Step 311 checkout. This runs Step 311 before changing the routing helpers and takes the new path and digest directly from that run. The rebuilt archive remains in its own Step 311 temporary folder. A failed digest check must be investigated. Do not substitute a digest computed from a suspect archive. A matching digest requires a trustworthy original record and provides no publisher signature.

## Evidence

1. Match the independent archive digest before reading members. Check again after reading through the same open file. Reject duplicates, unexpected names and excessive sizes. Only temporary numbered files are written. Archive member names are never used as extraction paths.
2. Regenerate both controls using the local example, expected revision and packaged bytes. Require exact equality including both static inventories, the paired ID and the release hold. This establishes consistency with the approved archive. It does not independently rebuild an existing archive from source.
3. Use the same routing implementation as the earlier browser rehearsal with a separate, fixed TLS profile. The package profile accepts app.stage.example.test and admin.stage.example.test. The disposable certificate stays in memory. The client connects directly to loopback with TLS verification enabled.
4. Compare every served static file byte for byte. Check content type, cache headers, no indexing, customer deep links and admin separation. Verify that sign-in, private JSON, missing chunks and unrelated API endpoints stay closed. Require rejection of conflicting Host or Origin values.
5. Use a synthetic upstream for the health transition from 503 to 200 and back to 503. Only the six expected health requests may reach it. Cookies and authorization headers must be absent.
6. Close both listeners and remove the numbered copies before reporting success. The original archive and its checksum are retained. Do not commit the staging archive.

Step 312 uses a Node HTTPS client. It does not run a browser, exercise real authentication or certify a hosted proxy. The next decision is where to host private staging, how to restrict access and who controls test DNS and certificates. Keep the release on hold until those choices and the remaining operation checks have been reviewed.
