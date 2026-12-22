param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$browser = $null
if ($env:WATTHOOD_BROWSER_PATH) {
    $browser = (Resolve-Path -LiteralPath $env:WATTHOOD_BROWSER_PATH).ProviderPath
} elseif ($env:OS -eq 'Windows_NT') {
    $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)
    foreach ($relative in @('Google\Chrome\Application\chrome.exe','Microsoft\Edge\Application\msedge.exe')) {
        foreach ($base in $roots) {
            if (!$base) { continue }
            $candidate = Join-Path $base $relative
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $browser = $candidate; break }
        }
        if ($browser) { break }
    }
} else {
    foreach ($candidate in @('/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser')) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { $browser = $candidate; break }
    }
}
if (!$browser) { throw 'Chrome or Edge not found. Set WATTHOOD_BROWSER_PATH to your installed browser executable.' }
if ((Split-Path $browser -Leaf) -notin @('chrome.exe','msedge.exe','chromium','chrome','google-chrome','chromium-browser')) {
    throw 'Unexpected browser executable name.'
}
Write-Host "Using $(Split-Path $browser -Leaf) in an isolated headless profile."
$helper = Join-Path $Root 'scripts/stage19Snapshot.mjs'
$runner = Join-Path $Root 'scripts/deploymentPreflight.mjs'
$tests = Join-Path $Root 'scripts/deploymentPreflight.test.mjs'
$revision = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$revision) { throw 'Run from the committed WattHood checkout.' }
Write-Host "Step 309 local HTTPS browser verification for $revision. No release will be published."
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH19-' + [guid]::NewGuid().ToString('N'))
$tree = Join-Path $work 'repo'
$links = $false
$old = @{}
$files = @('stagingRouting.mjs','stagingRouting.test.mjs','verify-staging-routing.mjs','stagingBrowser.mjs','stagingBrowser.test.mjs','verify-staging-browser.mjs')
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
    # Require the Step 307 or 308 dependencies in the actual commit, even when they exist locally.
    $required = @(
        'backend/scripts/migrate-staging-indexes.mjs',
        'backend/scripts/stagingFixture.mjs',
        'backend/scripts/stagingMigration.mjs',
        'backend/scripts/verify-staging-indexes-db.mjs',
        'backend/scripts/verify-staging-migration-db.mjs',
        'backend/src/config/stagingHealth.js',
        'backend/tests/stagingMigration.test.js',
        'docs/stage20-staging-migration.md',
        'scripts/Verify-StagingIndexes.ps1',
        'scripts/Verify-StagingMigration.ps1',
        'scripts/Verify-StagingRouting.ps1',
        'scripts/stagingRouting.test.mjs',
        'docs/stage20-routing.md',
        'docs/stage20-progress.md'
    )
    git -C $Root diff --quiet $revision -- $required
    if ($LASTEXITCODE -ne 0) { throw 'Commit the remaining Step 307 or 308 changes first.' }
    foreach ($file in $required) {
        if (!(Test-Path -LiteralPath (Join-Path $tree $file) -PathType Leaf)) { throw "Missing from HEAD. Commit the Step 307 or 308 file first. $file" }
    }
    foreach ($file in @('scripts/stagingRouting.mjs','scripts/verify-staging-routing.mjs')) {
        if (!(Test-Path -LiteralPath (Join-Path $tree $file) -PathType Leaf)) { throw "Missing Step 308 file in HEAD. $file" }
    }
    foreach ($file in $files) {
        [IO.File]::Copy((Join-Path $PSScriptRoot $file),(Join-Path $tree "scripts/$file"),$true)
    }
    $links = $true
    node "$helper" attach "$Root" "$work"
    if ($LASTEXITCODE -ne 0) { throw 'Source isolation failed.' }
    node --test (Join-Path $tree 'scripts/stagingRouting.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Routing tests failed.' }
    node --test (Join-Path $tree 'scripts/stagingBrowser.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Browser controller tests failed.' }
    foreach ($app in @('frontend','admin')) {
        node "$runner" "$app" "$tree"
        if ($LASTEXITCODE -ne 0) { throw "Check the $app build." }
    }
    node (Join-Path $tree 'scripts/verify-staging-routing.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Local HTTPS rehearsal failed.' }
    node (Join-Path $tree 'scripts/verify-staging-browser.mjs') "$browser"
    if ($LASTEXITCODE -ne 0) { throw 'Step 309 browser rehearsal failed.' }
    foreach ($file in $files) {
        if ((Get-FileHash -LiteralPath (Join-Path $tree "scripts/$file")).Hash -ne (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $file)).Hash) {
            throw "Routing file changed during verification. Review $file."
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
Write-Host 'PASS: Step 309 local HTTPS browser verified. Temporary snapshot removed.'
Write-Host 'RELEASE ON HOLD: No hosted proxy, sign-in, database change or deployment enabled.'
