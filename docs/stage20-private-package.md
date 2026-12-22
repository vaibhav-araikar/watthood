# Step 311 | Private web staging package

**Release remains on hold.** This local task packages a pair of static sites and their review metadata. It creates no infrastructure, opens no listener, connects to no database and publishes nothing. Hosting and DNS decisions remain open. The controls use reserved example domains.

## Run

Commit Step 310 first. Use the same Git, Node and installed dependencies as the previous rehearsal. The patch's Run.ps1 installs the additional scripts and runs the checks. For subsequent builds, run this from the WattHood root.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Verify-StagingPackage.ps1
```

The runner exports the source revision from Git HEAD, places the packaging tools in the isolated copy, and links the local dependencies temporarily. Uncommitted changes to application pages will be absent. During initial installation HEAD is normally the Step 310 commit. After committing Step 311, rerun the command above if an archive tied to the new commit is needed. Build identity includes the revision even when static files are identical.

The verifier runs preflight, routing, browser controller, hosting and packaging unit tests. It builds both apps with the same-origin API base, repeats the paired rollback exercise, creates the ZIP and reads it back. It checks member count, order, exact paths, sizes and digests before comparing every byte with fresh inventories of the same builds. It verifies the final archive checksum after copying it out of the workspace. No full browser, hosted server, backend suite or live API interaction runs in this step.

## Keep the two ZIPs separate

The installation ZIP contains developer tools. The output ZIP contains only the following files.

| Archive location | Handling |
| --- | --- |
| frontend/dist/ | Customer static root including approved assets and lazy chunks |
| admin/dist/ | Separate administrator static root with indexing disabled |
| control/hosting.json | Review settings for the two private origins, health proxy, denial responses and caching |
| control/release.json | Build identifier, source revision, held plan and file inventory for each site |

Keep control files private. Never use the whole extracted package as a public document root. The hosting JSON describes the desired behavior for a future adapter. A hosting platform will still require separate access control, DNS, TLS, header rules, path handling and health checks. Use the [private hosting plan](stage20-private-hosting.md) for operator responsibilities. This archive contains no backend executable or database migration.

The inventory accepts at most 1,024 members, 32 MiB of uncompressed content and 160 characters per relative site filename. These are limits of this packaging tool. Investigate unexpected growth or new asset formats before changing them.

## Locate and check a result

Wait for the Step 311 PASS. The line beginning with "Private staging ZIP" identifies a unique WattHood-311 folder in the operating system temporary directory. It contains the ZIP and its adjacent .sha256 file. Both stay outside the project with a normal system temporary directory. Temporary storage may be cleared automatically. Keep an approved private copy if retention is needed. Git should contain only the five source and documentation files.

To recheck the local copy, use its printed path.

```powershell
$archive = Read-Host 'Full path to the generated private ZIP'
$receipt = (Get-Content -LiteralPath ($archive + '.sha256') -Raw).TrimEnd()
$sum = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
if ($receipt -cne ($sum + '  ' + [IO.Path]::GetFileName($archive))) { throw 'Checksum mismatch' }
Write-Host 'Local ZIP matches the adjacent checksum.'
```

Compare with the original verified console digest independently before any future transfer. Replacing both files can defeat a side-by-side checksum comparison. A digest alone does not authenticate the publisher. Discard any partial result or mismatched pair and rebuild from the intended commit. Avoid sharing raw environments or private archive contents.

## Follow-up

Next, exercise the packaged roots through a private local HTTPS rehearsal and verify that controls stay inaccessible. Keep hosted publication, authentication, deliveries, workers and payments closed pending separate reviews.
