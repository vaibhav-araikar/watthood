param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$helper = Join-Path $Root 'scripts/stage19Snapshot.mjs'
$runner = Join-Path $Root 'scripts/deploymentPreflight.mjs'
$tests = Join-Path $Root 'scripts/deploymentPreflight.test.mjs'
$revision = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$revision) { throw 'Run from the committed WattHood checkout.' }
Write-Host "Step 307 staging migration verification for $revision. No release will be published."
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH19-' + [guid]::NewGuid().ToString('N'))
$tree = Join-Path $work 'repo'
$links = $false
$old = @{}
$secure = $null
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
try {
    foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','MONGODB_URI','MONGODB_DB_NAME','NODE_OPTIONS','NODE_PATH','WATTHOOD_ENV','WATTHOOD_STAGING_MIGRATION','STAGING_MONGODB_HOST','ADMIN_AUTH_ENABLED','JWT_ACCESS_SECRET','OTP_HASH_SECRET','CORS_ORIGINS')) {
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
    # Overlay the candidate files only. The previous commit does not yet include this patch.
    $candidate = @(
        'backend/src/config/stagingHealth.js',
        'backend/scripts/stagingFixture.mjs',
        'backend/scripts/verify-staging-indexes-db.mjs',
        'backend/scripts/migrate-staging-indexes.mjs',
        'backend/scripts/stagingMigration.mjs',
        'backend/scripts/verify-staging-migration-db.mjs',
        'backend/tests/stagingMigration.test.js'
    )
    foreach ($file in $candidate) {
        [IO.File]::Copy((Join-Path $Root $file),(Join-Path $tree $file),$true)
    }
    $links = $true
    node "$helper" attach "$Root" "$work"
    if ($LASTEXITCODE -ne 0) { throw 'Source isolation failed.' }
    Push-Location -LiteralPath (Join-Path $tree 'backend')
    try {
        $rawPlan = node scripts/plan-staging-indexes.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Offline index plan failed.' }
        $plan = ConvertFrom-Json -InputObject ($rawPlan -join "`n")
        if ($plan.mode -ne 'offline' -or $plan.collections -ne 23 -or $plan.indexes -ne 52) {
            throw 'Unexpected index plan.'
        }
        Write-Host 'PASS: Offline model inventory and reviewed index plan agree.'
        $env:NODE_ENV = 'development'
        node --test 'tests/**/*.test.js'
        if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed.' }
    } finally { Pop-Location }
    $env:NODE_ENV = 'production'
    foreach ($app in @('frontend','admin')) {
        node "$runner" "$app" "$tree"
        if ($LASTEXITCODE -ne 0) { throw "Check the $app build." }
    }
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'Missing test URI.' }
    $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
    node "$runner" backend "$tree"
    if ($LASTEXITCODE -ne 0) { throw 'Production-mode HTTP checks failed.' }
    $env:NODE_ENV = 'test'
    Write-Host 'Running isolated migration rehearsal'
    node (Join-Path $tree 'backend/scripts/verify-staging-migration-db.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Controlled migration rehearsal failed.' }
    Write-Host 'Running staging startup regression checks'
    node (Join-Path $tree 'backend/scripts/verify-staging-startup-db.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Staging startup checks failed.' }
    Write-Host 'Running staging index regression checks'
    node (Join-Path $tree 'backend/scripts/verify-staging-indexes-db.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Staging index rehearsal failed.' }
    Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
    foreach ($file in $candidate) {
        if ((Get-FileHash -LiteralPath (Join-Path $tree $file)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $Root $file)).Hash) {
            throw "File changed during verification. Rerun for $file."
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
        if ($null -ne $secure) { $secure.Dispose() }
    }
}
Write-Host 'PASS: Step 307 controlled migration, rollback, index readiness and deployment regressions verified. Temporary snapshot removed.'
Write-Host 'RELEASE ON HOLD: Customer and admin sign-in are disabled in production mode. No staging migration or deployment performed.'
