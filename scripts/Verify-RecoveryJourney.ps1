param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$checks = @(
    'verify-booking-api-db.mjs',
    'verify-booking-reconciliation-db.mjs',
    'verify-incident-reconciliation-db.mjs',
    'verify-reconciliation-worker-db.mjs',
    'verify-recovery-journey-db.mjs'
)
$old = @{}
$secure = $null
Push-Location -LiteralPath (Join-Path $Root 'backend')
try {
    foreach ($name in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','JWT_ACCESS_SECRET','CORS_ORIGINS',
        'ADMIN_AUTH_ENABLED','ADMIN_ORIGIN','CHARGING_AUTH_TEST_KEY','CHARGING_API_TEST_ENABLED',
        'BOOKING_RECONCILIATION_TEST_ENABLED','BOOKING_API_TEST_ENABLED','DISPUTES_TEST_ENABLED',
        'DISPUTES_API_TEST_ENABLED','INCIDENT_RECONCILIATION_TEST_ENABLED','RECONCILIATION_WORKER_TEST_ENABLED')) {
        $old[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    $env:NODE_ENV = 'development'
    foreach ($file in $checks) {
        node --check "scripts/$file"
        if ($LASTEXITCODE -ne 0) { throw "Syntax check failed for $file" }
    }
    node --test 'tests/**/*.test.js'
    if ($LASTEXITCODE -ne 0) { throw 'Backend unit tests failed.' }

    $outputDir = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-RecoveryUI-' + [guid]::NewGuid().ToString('N'))
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        node --test 'tests/**/*.test.js'
        if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed.' }
        node scripts/build-production.mjs --outDir "$outputDir"
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        $assets = Join-Path $outputDir 'assets'
        $main = @(Get-ChildItem -LiteralPath $assets -Filter 'index-*.js' -File)
        if ($main.Count -ne 1 -or $main[0].Length -gt 500000) { throw 'Check the main JS bundle and its 500 kB budget.' }
        foreach ($page in @('NotificationCenterPage','BookingDetailsPage','HostBookingsPage','DriverChargingPage','HostChargingPage')) {
            if (@(Get-ChildItem -LiteralPath $assets -Filter "$page-*.js" -File).Count -ne 1) { throw "Missing or duplicate page asset for $page" }
        }
        Write-Host "PASS: Five page chunks and main JS bundle ($($main[0].Length) bytes)"
    } finally {
        Pop-Location
        if (Test-Path -LiteralPath $outputDir) { Remove-Item -LiteralPath $outputDir -Recurse -Force }
    }

    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
    if ($env:WATTHOOD_TEST_MONGO_URI -cnotmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
    foreach ($file in $checks) {
        if ($file -eq 'verify-booking-api-db.mjs') { $env:NODE_ENV = 'development' }
        else { $env:NODE_ENV = 'test' }
        Write-Host "Running $file"
        node "scripts/$file"
        if ($LASTEXITCODE -ne 0) { throw "Database check failed in $file" }
    }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    Pop-Location
}
Write-Host 'PASS: Backend and frontend tests, production build, controlled recovery, notifications and participant access.'
Write-Host 'No live delivery or scheduler enabled. Browser acceptance remains separate.'
