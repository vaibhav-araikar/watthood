param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).Path
$oldNode = [Environment]::GetEnvironmentVariable('NODE_ENV','Process')
$oldUri = [Environment]::GetEnvironmentVariable('WATTHOOD_TEST_MONGO_URI','Process')
$oldFlag = [Environment]::GetEnvironmentVariable('BOOKING_API_TEST_ENABLED','Process')
$oldChargeFlag = [Environment]::GetEnvironmentVariable('CHARGING_API_TEST_ENABLED','Process')
$oldChargeKey = [Environment]::GetEnvironmentVariable('CHARGING_AUTH_TEST_KEY','Process')
function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}
foreach ($project in @('backend','frontend','admin')) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "$project/package.json"))) { throw "Missing project: $project" }
    if (!(Test-Path -LiteralPath (Join-Path $Root "$project/node_modules"))) { throw "Dependencies missing in $project. Install from its existing lockfile first." }
}
try {
    $env:NODE_ENV = 'development'
    Remove-Item Env:BOOKING_API_TEST_ENABLED, Env:CHARGING_API_TEST_ENABLED, Env:CHARGING_AUTH_TEST_KEY -ErrorAction SilentlyContinue
    Push-Location (Join-Path $Root 'backend')
    try {
        # Explicit test glob prevents interactive browser launchers being auto-discovered.
        Invoke-Checked 'node' @('--test','tests/**/*.test.js')
        Invoke-Checked 'node' @('--check','scripts/start-charging-browser-test.mjs')
        $secure = Read-Host 'Enter dedicated MongoDB test URI (never production)' -AsSecureString
        $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
        if ([string]::IsNullOrWhiteSpace($env:WATTHOOD_TEST_MONGO_URI)) { throw 'Dedicated test URI is required.' }
        foreach ($script in @('verify-booking-reservation-db.mjs','verify-booking-lifecycle-db.mjs','verify-booking-api-db.mjs','verify-admin-host-safety-db.mjs','verify-charging-prestart-db.mjs','verify-charging-api-db.mjs')) {
            Invoke-Checked 'node' @("scripts/$script")
        }
    } finally {
        Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
        Pop-Location
    }
    Push-Location (Join-Path $Root 'frontend')
    try {
        Invoke-Checked 'npm' @('test')
        $env:NODE_ENV = 'production'
        Invoke-Checked 'npm' @('run','build')
        $main = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter 'index-*.js' -File)
        if ($main.Count -ne 1) { throw 'Expected one main index asset; inspect dist/index.html.' }
        Write-Host "Main JavaScript bundle: $([Math]::Round($main[0].Length / 1000, 2)) kB (decimal)"
        if ($main[0].Length -gt 500000) { throw 'Main bundle exceeds 500 kB milestone budget.' }
        Write-Host 'PASS: Main bundle within 500 kB.'
        foreach ($page in @('DriverChargingPage','HostChargingPage')) {
            $chunks = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter "$page-*.js" -File)
            if ($chunks.Count -ne 1) { throw "Expected one lazy-loaded JavaScript chunk for $page." }
            Write-Host "$page JavaScript: $([Math]::Round($chunks[0].Length / 1000, 2)) kB (decimal)"
        }
    } finally { Pop-Location }
    Push-Location (Join-Path $Root 'admin')
    try { Invoke-Checked 'npm' @('run','build') } finally { Pop-Location }
    # Run all audits, even if one reports an advisory or network error.
    $auditFailures = @()
    foreach ($project in @('backend','frontend','admin')) {
        Push-Location (Join-Path $Root $project)
        try {
            Write-Host "Dependency audit: $project"
            npm audit --include=dev --audit-level=low
            if ($LASTEXITCODE -ne 0) { $auditFailures += $project }
        } finally { Pop-Location }
    }
    if ($auditFailures.Count -gt 0) { throw "Audit not clean or unavailable: $($auditFailures -join ', '). Review output; do not run automatic force fixes." }
    Push-Location $Root
    try {
        Invoke-Checked 'git' @('diff','--check')
        Invoke-Checked 'git' @('diff','--cached','--check')
        Invoke-Checked 'git' @('status','--short')
    } finally { Pop-Location }
    Write-Host 'PASS: Final automated charging and booking regression verification, builds and dependency audits.'
    Write-Host 'Browser fixture completion was reported separately; individual manual UI checks are not certified by this script.'
    Write-Host 'Production activation remains disabled. Review outstanding safety work before release.'
} finally {
    [Environment]::SetEnvironmentVariable('NODE_ENV',$oldNode,'Process')
    [Environment]::SetEnvironmentVariable('WATTHOOD_TEST_MONGO_URI',$oldUri,'Process')
    [Environment]::SetEnvironmentVariable('BOOKING_API_TEST_ENABLED',$oldFlag,'Process')
    [Environment]::SetEnvironmentVariable('CHARGING_API_TEST_ENABLED',$oldChargeFlag,'Process')
    [Environment]::SetEnvironmentVariable('CHARGING_AUTH_TEST_KEY',$oldChargeKey,'Process')
}
