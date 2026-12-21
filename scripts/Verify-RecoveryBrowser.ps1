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
Write-Host "Using $(Split-Path $browser -Leaf) in isolated headless profiles."
$old = @{}
$secure = $null
$assets = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-RecoveryUI-' + [guid]::NewGuid().ToString('N'))
$owned = $false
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
    foreach ($file in @('verify-recovery-journey-db.mjs','verify-recovery-browser-db.mjs','recoveryBrowserChecks.mjs')) {
        node --check "scripts/$file"
        if ($LASTEXITCODE -ne 0) { throw "Syntax check failed for $file" }
    }
    node --test 'tests/**/*.test.js'
    if ($LASTEXITCODE -ne 0) { throw 'Backend unit tests failed.' }
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        node --test 'tests/**/*.test.js'
        if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed.' }
        New-Item -ItemType Directory -Path $assets -ErrorAction Stop | Out-Null
        $owned = $true
        node scripts/build-recovery-browser.mjs "$assets"
        if ($LASTEXITCODE -ne 0) { throw 'Isolated frontend build failed.' }
        $main = @(Get-ChildItem -LiteralPath (Join-Path $assets 'assets') -Filter 'index-*.js' -File)
        if ($main.Count -ne 1 -or $main[0].Length -gt 500000) { throw 'Check the main JavaScript bundle budget.' }
        Write-Host "PASS: Isolated build and main JS bundle ($($main[0].Length) bytes)"
    } finally { Pop-Location }

    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
    if ($env:WATTHOOD_TEST_MONGO_URI -cnotmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
    $env:NODE_ENV = 'test'
    Write-Host 'Running verify-recovery-journey-db.mjs'
    node scripts/verify-recovery-journey-db.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Recovery API journey failed.' }
    Write-Host 'Running verify-recovery-browser-db.mjs. No manual browser actions are needed.'
    node scripts/verify-recovery-browser-db.mjs "$assets" "$browser"
    if ($LASTEXITCODE -ne 0) { throw 'Recovery browser verification failed.' }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    Pop-Location
    if ($owned -and (Test-Path -LiteralPath $assets)) { Remove-Item -LiteralPath $assets -Recurse -Force }
}
Write-Host 'PASS: Backend, frontend, recovery API and automated driver and host browser journeys.'
Write-Host 'No production worker or external notification delivery enabled.'
