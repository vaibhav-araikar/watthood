param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$helper = Join-Path $Root 'scripts/stage19Snapshot.mjs'
$runner = Join-Path $Root 'scripts/deploymentPreflight.mjs'
$tests = Join-Path $Root 'scripts/deploymentPreflight.test.mjs'
$revision = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$revision) { throw 'Run from the committed WattHood checkout.' }
Write-Host "Step 310 private hosting and rollback verification for $revision. No release will be published."
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH19-' + [guid]::NewGuid().ToString('N'))
$tree = Join-Path $work 'repo'
$links = $false
$old = @{}
$files = @('stagingHosting.example.json','stagingHosting.mjs','stagingHosting.test.mjs','verify-staging-hosting.mjs')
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
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $work 'snapshot.zip'),$tree)
    # Confirm all earlier deployment files are present in the committed snapshot.
    $required = @(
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
    if ($LASTEXITCODE -ne 0) { throw 'Commit the remaining Step 307-309 changes first.' }
    foreach ($file in $required) {
        if (!(Test-Path -LiteralPath (Join-Path $tree $file) -PathType Leaf)) { throw "Missing from HEAD. Commit the Step 307-309 file first. $file" }
    }
    foreach ($file in $files) {
        [IO.File]::Copy((Join-Path $PSScriptRoot $file),(Join-Path $tree "scripts/$file"),$true)
    }
    $links = $true
    node "$helper" attach "$Root" "$work"
    if ($LASTEXITCODE -ne 0) { throw 'Source isolation failed.' }
    node --test (Join-Path $tree 'scripts/stagingRouting.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Routing tests failed.' }
    node --test (Join-Path $tree 'scripts/stagingBrowser.test.mjs') (Join-Path $tree 'scripts/stagingHosting.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Browser controller or hosting policy tests failed.' }
    node (Join-Path $tree 'scripts/stagingHosting.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Offline private hosting plan failed.' }
    foreach ($app in @('frontend','admin')) {
        node "$runner" "$app" "$tree"
        if ($LASTEXITCODE -ne 0) { throw "Check the $app build." }
    }
    node (Join-Path $tree 'scripts/verify-staging-hosting.mjs') $revision
    if ($LASTEXITCODE -ne 0) { throw 'Local rollback rehearsal failed.' }
    foreach ($file in $files) {
        if ((Get-FileHash -LiteralPath (Join-Path $tree "scripts/$file")).Hash -ne (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $file)).Hash) {
            throw "Hosting file changed during verification. Review $file."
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
Write-Host 'PASS: Step 310 private hosting and rollback verified. Temporary snapshot removed.'
Write-Host 'RELEASE ON HOLD: No cloud resources, DNS, sign-in, database changes or deployment enabled.'
