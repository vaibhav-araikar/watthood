param([string]$Root = (Split-Path -Parent $PSScriptRoot), [switch]$DisputesOnly)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
function Invoke-WattHoodDisputeCheck([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}
function Invoke-WattHoodDatabaseChecks([string[]]$Scripts) {
    foreach ($file in $Scripts) {
        Write-Host "Running $file"
        Invoke-WattHoodDisputeCheck 'node' @("scripts/$file")
    }
}
$legacy = @(
    'verify-booking-reservation-db.mjs','verify-booking-lifecycle-db.mjs',
    'verify-booking-api-db.mjs','verify-admin-host-safety-db.mjs',
    'verify-charging-prestart-db.mjs','verify-charging-api-db.mjs'
)
$payments = @(
    'verify-payment-foundation-db.mjs','verify-payment-flow-db.mjs',
    'verify-payment-settlement-db.mjs','verify-payment-integration-db.mjs'
)
$reviews = @(
    'verify-session-reviews-db.mjs','verify-review-moderation-db.mjs',
    'verify-review-api-db.mjs','verify-review-integration-db.mjs'
)
$disputes = @(
    'verify-dispute-intake-db.mjs','verify-dispute-lifecycle-db.mjs',
    'verify-dispute-evidence-db.mjs','verify-dispute-api-db.mjs','verify-dispute-integration-db.mjs'
)
$checks = $disputes + @('preview-disputes.mjs','preview-dispute-admin.mjs')
$projects = @('backend','frontend','admin')
if (!$DisputesOnly) {
    $checks += $legacy + $payments + $reviews + @('preview-reviews.mjs','preview-review-admin.mjs','preview-payments.mjs','start-charging-browser-test.mjs')
}
foreach ($part in $projects) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "$part/package.json") -PathType Leaf)) { throw "Missing project: $part" }
}
foreach ($file in $checks) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "backend/scripts/$file") -PathType Leaf)) { throw "Missing check: $file" }
}

$old = @{}
foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','BOOKING_API_TEST_ENABLED',
    'CHARGING_API_TEST_ENABLED','CHARGING_AUTH_TEST_KEY','REVIEWS_API_TEST_ENABLED',
    'DISPUTES_TEST_ENABLED','DISPUTES_API_TEST_ENABLED','DISPUTE_DESK_TEST_ENABLED')) {
    $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
}
$secure = $null
$work = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-DisputeChecks-' + [guid]::NewGuid().ToString())
New-Item -Path $work -ItemType Directory -ErrorAction Stop | Out-Null
try {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$null,'Process') }
    $env:NODE_ENV = 'development'
    $outputs = @{}
    $builds = @('Disputes','DisputeAdmin')
    if (!$DisputesOnly) { $builds += @('Reviews','ReviewAdmin','Payments') }
    foreach ($label in $builds) {
        $outputs[$label] = Join-Path $work ('WattHood-' + $label + '-' + [guid]::NewGuid().ToString())
        New-Item -Path $outputs[$label] -ItemType Directory -ErrorAction Stop | Out-Null
    }
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        if ($DisputesOnly) {
            Invoke-WattHoodDisputeCheck 'node' @('--test','tests/disputeIntake.test.js','tests/disputeLifecycle.test.js','tests/disputeEvidence.test.js','tests/disputeApi.test.js')
        } else {
            # Explicit test paths keep interactive browser launchers out of test discovery.
            Invoke-WattHoodDisputeCheck 'node' @('--test','tests/**/*.test.js')
            Invoke-WattHoodDisputeCheck 'node' @('--check','scripts/start-charging-browser-test.mjs')
        }
    } finally { Pop-Location }
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        if ($DisputesOnly) { Invoke-WattHoodDisputeCheck 'node' @('--test','tests/disputeView.test.js') }
        else { Invoke-WattHoodDisputeCheck 'npm' @('test') }
        $env:NODE_ENV = 'production'
        Invoke-WattHoodDisputeCheck 'node' @('scripts/build-dispute-preview.mjs',$outputs.Disputes)
        if (!$DisputesOnly) {
            Invoke-WattHoodDisputeCheck 'node' @('scripts/build-review-preview.mjs',$outputs.Reviews)
            Invoke-WattHoodDisputeCheck 'node' @('scripts/build-payment-preview.mjs',$outputs.Payments)
            Invoke-WattHoodDisputeCheck 'npm' @('run','build')
            $main = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter 'index-*.js' -File)
            if ($main.Count -ne 1) { throw 'Expected one main JavaScript asset.' }
            Write-Host "Main JavaScript bundle: $([Math]::Round($main[0].Length / 1000, 2)) kB (decimal)"
            if ($main[0].Length -gt 500000) { throw 'Main bundle exceeds 500 kB milestone budget.' }
            foreach ($page in @('DriverChargingPage','HostChargingPage')) {
                $chunks = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter "$page-*.js" -File)
                if ($chunks.Count -ne 1) { throw "Expected one JavaScript chunk for $page." }
            }
            Write-Host 'PASS: Main bundle budget and charging page chunks'
        }
    } finally { Pop-Location }
    Push-Location -LiteralPath (Join-Path $Root 'admin')
    try {
        $env:NODE_ENV = 'development'
        if ($DisputesOnly) { Invoke-WattHoodDisputeCheck 'node' @('--test','tests/disputeDesk.test.js') }
        else { Invoke-WattHoodDisputeCheck 'node' @('--test','tests/**/*.test.js') }
        $env:NODE_ENV = 'production'
        Invoke-WattHoodDisputeCheck 'node' @('scripts/build-dispute-admin.mjs',$outputs.DisputeAdmin)
        if (!$DisputesOnly) {
            Invoke-WattHoodDisputeCheck 'node' @('scripts/build-review-admin.mjs',$outputs.ReviewAdmin)
            Invoke-WattHoodDisputeCheck 'npm' @('run','build')
        }
    } finally { Pop-Location }
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
        if ($env:WATTHOOD_TEST_MONGO_URI -notmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
        $env:NODE_ENV = 'test'
        Invoke-WattHoodDatabaseChecks $disputes
        Invoke-WattHoodDisputeCheck 'node' @('scripts/preview-disputes.mjs',$outputs.Disputes)
        Invoke-WattHoodDisputeCheck 'node' @('scripts/preview-dispute-admin.mjs',$outputs.DisputeAdmin)
        if (!$DisputesOnly) {
            Invoke-WattHoodDatabaseChecks $reviews
            Invoke-WattHoodDisputeCheck 'node' @('scripts/preview-reviews.mjs',$outputs.Reviews)
            Invoke-WattHoodDisputeCheck 'node' @('scripts/preview-review-admin.mjs',$outputs.ReviewAdmin)
            Invoke-WattHoodDatabaseChecks $payments
            Invoke-WattHoodDisputeCheck 'node' @('scripts/preview-payments.mjs',$outputs.Payments)
            # Earlier controlled booking and charging harnesses expect development mode.
            $env:NODE_ENV = 'development'
            Invoke-WattHoodDatabaseChecks $legacy
        }
    } finally {
        Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
        Pop-Location
    }
    if (!$DisputesOnly) {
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
        if ($failed.Count) { throw "Findings or unavailable audit for $($failed -join ', '). Review above." }
        Push-Location -LiteralPath $Root
        try {
            Invoke-WattHoodDisputeCheck 'git' @('diff','--check')
            Invoke-WattHoodDisputeCheck 'git' @('diff','--cached','--check')
            Invoke-WattHoodDisputeCheck 'git' @('status','--short')
        } finally { Pop-Location }
    }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
if ($DisputesOnly) {
    Write-Host 'PASS: Dispute checks only. Application builds, other module regressions, Git and audits skipped.'
} else {
    Write-Host 'PASS: Disputes, reviews, booking, charging, simulated payments, builds and dependency audits.'
}
Write-Host 'Browser acceptance is separate. Public dispute routes, payments and payouts remain disabled.'
