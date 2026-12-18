param([string]$Root = (Split-Path -Parent $PSScriptRoot), [switch]$PaymentOnly)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
function Invoke-WattHoodCheck([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}
$regression = @(
    'verify-booking-reservation-db.mjs','verify-booking-lifecycle-db.mjs',
    'verify-booking-api-db.mjs','verify-admin-host-safety-db.mjs',
    'verify-charging-prestart-db.mjs','verify-charging-api-db.mjs'
)
$payments = @(
    'verify-payment-foundation-db.mjs','verify-payment-flow-db.mjs',
    'verify-payment-settlement-db.mjs','verify-payment-integration-db.mjs'
)
$projects = @('backend','frontend')
$checks = $payments + @('preview-payments.mjs')
if (!$PaymentOnly) {
    $projects += 'admin'
    $checks += $regression + @('start-charging-browser-test.mjs')
}
foreach ($part in $projects) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "$part/package.json") -PathType Leaf)) { throw "Missing project: $part" }
    if (!$PaymentOnly -and !(Test-Path -LiteralPath (Join-Path $Root "$part/node_modules") -PathType Container)) {
        throw "Missing dependencies in $part. Install from the existing lockfile."
    }
}
foreach ($script in $checks) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "backend/scripts/$script") -PathType Leaf)) { throw "Missing check: $script" }
}
$old = @{}
foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','BOOKING_API_TEST_ENABLED','CHARGING_API_TEST_ENABLED','CHARGING_AUTH_TEST_KEY')) {
    $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
}
$secure = $null
$outDir = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-Payments-' + [guid]::NewGuid().ToString())
New-Item -Path $outDir -ItemType Directory -ErrorAction Stop | Out-Null
try {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$null,'Process') }
    $env:NODE_ENV = 'development'
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        if ($PaymentOnly) {
            Invoke-WattHoodCheck 'node' @('--test','tests/paymentBilling.test.js','tests/paymentFoundation.test.js','tests/paymentFlow.test.js','tests/paymentSettlement.test.js')
        } else {
            # Keep interactive browser launchers out of automatic test discovery.
            Invoke-WattHoodCheck 'node' @('--test','tests/**/*.test.js')
            Invoke-WattHoodCheck 'node' @('--check','scripts/start-charging-browser-test.mjs')
        }
    } finally { Pop-Location }
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        if ($PaymentOnly) { Invoke-WattHoodCheck 'node' @('--test','tests/paymentView.test.js') }
        else { Invoke-WattHoodCheck 'npm' @('test') }
        $env:NODE_ENV = 'production'
        Invoke-WattHoodCheck 'node' @('scripts/build-payment-preview.mjs',$outDir)
        if (!$PaymentOnly) {
            Invoke-WattHoodCheck 'npm' @('run','build')
            $main = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter 'index-*.js' -File)
            if ($main.Count -ne 1) { throw 'Expected one main index asset. Inspect dist/index.html.' }
            Write-Host "Main JavaScript bundle: $([Math]::Round($main[0].Length / 1000, 2)) kB (decimal)"
            if ($main[0].Length -gt 500000) { throw 'Main bundle exceeds 500 kB milestone budget.' }
            foreach ($page in @('DriverChargingPage','HostChargingPage')) {
                $chunks = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter "$page-*.js" -File)
                if ($chunks.Count -ne 1) { throw "Expected one JavaScript chunk for $page." }
            }
            Write-Host 'PASS: Main bundle budget and charging page chunks'
        }
    } finally { Pop-Location }
    if (!$PaymentOnly) {
        Push-Location -LiteralPath (Join-Path $Root 'admin')
        try { Invoke-WattHoodCheck 'npm' @('run','build') } finally { Pop-Location }
    }
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
        if ($env:WATTHOOD_TEST_MONGO_URI -notmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
        if (!$PaymentOnly) {
            $env:NODE_ENV = 'development'
            foreach ($script in $regression) {
                Write-Host "Running $script"
                Invoke-WattHoodCheck 'node' @("scripts/$script")
            }
        }
        $env:NODE_ENV = 'test'
        foreach ($script in $payments) {
            Write-Host "Running $script"
            Invoke-WattHoodCheck 'node' @("scripts/$script")
        }
        Invoke-WattHoodCheck 'node' @('scripts/preview-payments.mjs',$outDir)
    } finally {
        Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
        Pop-Location
    }
    if (!$PaymentOnly) {
        $env:NODE_ENV = 'development'
        $failed = @()
        foreach ($part in $projects) {
            Push-Location -LiteralPath (Join-Path $Root $part)
            try {
                Write-Host "Dependency audit: $part"
                npm audit --include=dev --audit-level=low
                if ($LASTEXITCODE -ne 0) { $failed += $part }
            } finally { Pop-Location }
        }
        if ($failed.Count) { throw "Audit findings or unavailable audit for $($failed -join ', '). Review above." }
        Push-Location -LiteralPath $Root
        try {
            Invoke-WattHoodCheck 'git' @('diff','--check')
            Invoke-WattHoodCheck 'git' @('diff','--cached','--check')
            Invoke-WattHoodCheck 'git' @('status','--short')
        } finally { Pop-Location }
    }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    if (Test-Path -LiteralPath $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }
}
if ($PaymentOnly) {
    Write-Host 'PASS: Payment-only checks. Full regressions, application builds, audits and Git checks skipped.'
} else {
    Write-Host 'PASS: Payment simulator, booking and charging regressions, builds and dependency audits.'
}
Write-Host 'Browser acceptance is separate. No live payments or payouts were enabled.'
