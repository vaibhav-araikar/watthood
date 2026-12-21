param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$checks = @(
    'verify-booking-lifecycle-db.mjs',
    'verify-charging-prestart-db.mjs',
    'verify-charging-suspension-db.mjs',
    'verify-booking-reconciliation-db.mjs'
)
$old = @{}
$secure = $null
Push-Location -LiteralPath (Join-Path $Root 'backend')
try {
    foreach ($name in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','JWT_ACCESS_SECRET','CORS_ORIGINS',
        'ADMIN_AUTH_ENABLED','ADMIN_ORIGIN','CHARGING_AUTH_TEST_KEY','CHARGING_API_TEST_ENABLED',
        'BOOKING_RECONCILIATION_TEST_ENABLED','BOOKING_API_TEST_ENABLED')) {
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

    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
    if ($env:WATTHOOD_TEST_MONGO_URI -cnotmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
    foreach ($file in $checks) {
        Write-Host "Running $file"
        if ($file -eq 'verify-charging-suspension-db.mjs') {
            Write-Host 'Four intentional HTTP 500 responses exercise transaction rollback. Wait for the final PASS.'
        }
        if ($file -eq 'verify-booking-reconciliation-db.mjs') { $env:NODE_ENV = 'test' }
        node "scripts/$file"
        if ($LASTEXITCODE -ne 0) { throw "Database check failed in $file" }
    }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    Pop-Location
}
Write-Host 'PASS: Backend tests, booking lifecycle, charging, suspension races and booking reconciliation.'
Write-Host 'No live scheduler, no-show penalties or production settings were enabled.'
