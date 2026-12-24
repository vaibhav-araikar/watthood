param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$helper = Join-Path $Root 'scripts/stage19Snapshot.mjs'
$runner = Join-Path $Root 'scripts/deploymentPreflight.mjs'
$tests = Join-Path $Root 'scripts/deploymentPreflight.test.mjs'
$revision = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$revision) { throw 'Run from the committed WattHood checkout.' }
Write-Host "Step 311 private staging package verification for $revision. No release will be published."
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH19-' + [guid]::NewGuid().ToString('N'))
$tree = Join-Path $work 'repo'
$links = $false
$old = @{}
$files = @('stagingPackage.mjs','stagingPackage.test.mjs','verify-staging-package.mjs')
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
try {
    foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','MONGODB_URI','MONGODB_DB_NAME','NODE_OPTIONS','NODE_PATH','WATTHOOD_ENV','WATTHOOD_STAGING_MIGRATION','STAGING_MONGODB_HOST','ADMIN_AUTH_ENABLED','JWT_ACCESS_SECRET','OTP_HASH_SECRET','CORS_ORIGINS','NODE_TLS_REJECT_UNAUTHORIZED','NODE_EXTRA_CA_CERTS','NODE_USE_ENV_PROXY','OPENSSL_CONF','SSLKEYLOGFILE')) {
        $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
        [Environment]::SetEnvironmentVariable($key,$null,'Process')
    }
    $env:NODE_ENV = 'production'
    node --test "$tests"
    if ($LASTEXITCODE -ne 0) { throw 'Preflight unit checks failed.' }
    node "$helper" export "$Root" "$work" "$revision"
    if ($LASTEXITCODE -ne 0) { throw 'Committed export failed.' }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $work 'snapshot.zip'),$tree)
    # Confirm all earlier deployment files are present in the committed snapshot.
    $required = @(
        'docs/stage20-private-hosting.md',
        'scripts/Verify-StagingHosting.ps1',
        'scripts/stagingHosting.example.json',
        'scripts/stagingHosting.mjs',
        'scripts/stagingHosting.test.mjs',
        'scripts/verify-staging-hosting.mjs',
        'backend/scripts/migrate-staging-indexes.mjs',
        'backend/scripts/stagingFixture.mjs',
        'backend/scripts/stagingMigration.mjs',
        'backend/scripts/verify-staging-indexes-db.mjs',
        'backend/scripts/verify-staging-migration-db.mjs',
        'backend/src/config/stagingHealth.js',
        'backend/tests/stagingMigration.test.js',
        'docs/stage20-browser.md',
        'docs/stage20-progress.md',
        'docs/stage20-routing.md',
        'docs/stage20-staging-migration.md',
        'scripts/Verify-StagingBrowser.ps1',
        'scripts/Verify-StagingIndexes.ps1',
        'scripts/Verify-StagingMigration.ps1',
        'scripts/Verify-StagingRouting.ps1',
        'scripts/stagingBrowser.mjs',
        'scripts/stagingBrowser.test.mjs',
        'scripts/stagingRouting.mjs',
        'scripts/stagingRouting.test.mjs',
        'scripts/verify-staging-browser.mjs',
        'scripts/verify-staging-routing.mjs'
    )
    git -C $Root diff --quiet $revision -- $required
    if ($LASTEXITCODE -ne 0) { throw 'Commit the remaining Step 307-310 changes first.' }
    foreach ($file in $required) {
        if (!(Test-Path -LiteralPath (Join-Path $tree $file) -PathType Leaf)) { throw "Missing from HEAD. Commit the Step 307-310 file first. $file" }
    }
    foreach ($file in $files) {
        [IO.File]::Copy((Join-Path $PSScriptRoot $file),(Join-Path $tree "scripts/$file"),$true)
    }
    $links = $true
    node "$helper" attach "$Root" "$work"
    if ($LASTEXITCODE -ne 0) { throw 'Source isolation failed.' }
    node --test (Join-Path $tree 'scripts/stagingRouting.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Routing tests failed.' }
    node --test (Join-Path $tree 'scripts/stagingBrowser.test.mjs') (Join-Path $tree 'scripts/stagingHosting.test.mjs') (Join-Path $tree 'scripts/stagingPackage.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Browser controller, hosting or package tests failed.' }
    foreach ($app in @('frontend','admin')) {
        node "$runner" "$app" "$tree"
        if ($LASTEXITCODE -ne 0) { throw "Check the $app build." }
    }
    node (Join-Path $tree 'scripts/verify-staging-hosting.mjs') $revision
    if ($LASTEXITCODE -ne 0) { throw 'Local rollback rehearsal failed.' }
    $builder = Join-Path $tree 'scripts/verify-staging-package.mjs'
    node $builder prepare $revision
    if ($LASTEXITCODE -ne 0) { throw 'Cannot prepare the staging inventory.' }
    $json = Get-Content -LiteralPath (Join-Path $work 'expected.json') -Raw -Encoding UTF8
    [object[]]$rows = ConvertFrom-Json -InputObject $json
    if ($rows.Count -lt 6 -or $rows.Count -gt 1024) { throw 'Unexpected package size.' }
    $names = @{}
    $total = 0
    foreach ($row in $rows) {
        $name = $row.path
        if ($name -cnotmatch '\A(?:control/(?:release|hosting)\.json|(?:frontend|admin)/dist/(?:index\.html|favicon\.svg|assets/(?:[A-Za-z0-9_-]+\.(?:css|js)|wh-jakarta-(?:latin|latin-ext|vietnamese)-[A-Za-z0-9_-]{8,}\.woff2)))\z' -or
            $name.Length -gt 180 -or $names.ContainsKey($name) -or $row.bytes -le 0 -or
            $row.sha256 -cnotmatch '\A[0-9a-f]{64}\z') { throw 'Invalid or duplicate inventory row.' }
        $names[$name] = $true
        $total += $row.bytes
    }
    if ($total -gt 33554432) { throw 'Private package exceeded the size limit.' }
    $zipPath = Join-Path $work 'paired.zip'
    $zip = [IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($row in $rows) {
            $base = if ($row.path.StartsWith('control/')) { $work } else { $tree }
            $source = Join-Path $base $row.path
            $entry = $zip.CreateEntry($row.path,[IO.Compression.CompressionLevel]::Optimal)
            $entry.LastWriteTime = [DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
            $target = $entry.Open()
            try {
                $inputFile = [IO.File]::OpenRead($source)
                try { $inputFile.CopyTo($target) } finally { $inputFile.Dispose() }
            } finally { $target.Dispose() }
        }
    } finally { $zip.Dispose() }

    # Read back only known members into paths derived from the independent inventory.
    $copy = Join-Path $work 'roundtrip'
    $digest = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
    $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        if ($zip.Entries.Count -ne $rows.Count) { throw 'ZIP member count mismatch.' }
        for ($i=0; $i -lt $rows.Count; $i++) {
            $entry = $zip.Entries[$i]
            $row = $rows[$i]
            if (![string]::Equals($entry.FullName,$row.path,[StringComparison]::Ordinal) -or
                $entry.Length -ne $row.bytes) { throw 'ZIP name or byte count mismatch.' }
            $dest = Join-Path $copy $row.path
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
            $stream = $entry.Open()
            try {
                $outputFile = [IO.File]::Open($dest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
                try {
                    $buffer = [byte[]]::new(16384)
                    while (($count = $stream.Read($buffer,0,$buffer.Length)) -gt 0) {
                        if (($outputFile.Length + $count) -gt $row.bytes) { throw 'ZIP entry exceeds its limit.' }
                        $outputFile.Write($buffer,0,$count)
                    }
                } finally { $outputFile.Dispose() }
            } finally { $stream.Dispose() }
            if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash -ne $row.sha256) {
                throw 'ZIP member digest mismatch.'
            }
        }
    } finally { $zip.Dispose() }
    node $builder compare $revision
    if ($LASTEXITCODE -ne 0) { throw 'Private package readback failed.' }
    $payload = [IO.File]::ReadAllBytes($zipPath)
    foreach ($file in $files) {
        if ((Get-FileHash -LiteralPath (Join-Path $tree "scripts/$file")).Hash -ne (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $file)).Hash) {
            throw "Packaging file changed during verification. Review $file."
        }
    }
    $current = git -C $Root rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0 -or $current -ne $revision) { throw 'HEAD changed during verification.' }
} finally {
    try {
        Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
        if ($links) {
            node "$helper" detach "$Root" "$work"
            if ($LASTEXITCODE -ne 0) { throw "Cannot safely remove dependency links. Check $work." }
        }
        if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
    } finally {
        foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    }
}

# Keep the verified artifact outside the project. Never replace an existing output.
$directory = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-311-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $directory -ErrorAction Stop | Out-Null
$fileName = 'WattHood-Private-' + $revision.Substring(0,12) + '.zip'
$archive = Join-Path $directory $fileName
$pending = $archive + '.partial'
try {
    $stream = [IO.File]::Open($pending,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try { $stream.Write($payload,0,$payload.Length) } finally { $stream.Dispose() }
    if ((Get-FileHash -LiteralPath $pending -Algorithm SHA256).Hash -ne $digest) {
        throw 'Final archive digest mismatch.'
    }
    $receipt = [IO.File]::Open(($archive+'.sha256'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try {
        $line = [Text.Encoding]::ASCII.GetBytes($digest.ToLowerInvariant()+'  '+$fileName+"`n")
        $receipt.Write($line,0,$line.Length)
    } finally { $receipt.Dispose() }
    [IO.File]::Move($pending,$archive)
} catch {
    if ([IO.File]::Exists($pending)) { [IO.File]::Delete($pending) }
    throw
}
Write-Host "Private staging ZIP: $archive"
Write-Host "SHA-256: $digest"
Write-Host 'PASS: Step 311 private staging package verified. Temporary snapshot removed.'
Write-Host 'RELEASE ON HOLD: No upload, hosting, DNS, sign-in or database changes.'
