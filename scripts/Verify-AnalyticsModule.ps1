param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
function Invoke-WattHoodAnalyticsCheck([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}
function Invoke-WattHoodDatabaseChecks([string[]]$Scripts) {
    foreach ($file in $Scripts) {
        Write-Host "Running $file"
        Invoke-WattHoodAnalyticsCheck 'node' @("scripts/$file")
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
$analytics = @(
    'verify-admin-analytics-db.mjs','verify-financial-analytics-db.mjs',
    'verify-admin-analytics-api-db.mjs','verify-analytics-integration-db.mjs'
)
$projects = @('backend','frontend','admin')
$checks = $analytics + $disputes + $legacy + $payments + $reviews + @(
    'preview-disputes.mjs','preview-dispute-admin.mjs','preview-reviews.mjs','preview-review-admin.mjs',
    'preview-payments.mjs','start-charging-browser-test.mjs','analyticsDashboardWorker.mjs','preview-analytics.mjs'
)
foreach ($part in $projects) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "$part/package.json") -PathType Leaf)) { throw "Missing project: $part" }
}
foreach ($file in $checks) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "backend/scripts/$file") -PathType Leaf)) { throw "Missing check: $file" }
}

$old = @{}
foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','BOOKING_API_TEST_ENABLED',
    'CHARGING_API_TEST_ENABLED','CHARGING_AUTH_TEST_KEY','REVIEWS_API_TEST_ENABLED',
    'DISPUTES_TEST_ENABLED','DISPUTES_API_TEST_ENABLED','DISPUTE_DESK_TEST_ENABLED',
    'ADMIN_ANALYTICS_TEST_ENABLED','ADMIN_FINANCE_TEST_ENABLED','ADMIN_ANALYTICS_API_TEST_ENABLED')) {
    $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
}
$secure = $null
$work = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-AnalyticsChecks-' + [guid]::NewGuid().ToString())
New-Item -Path $work -ItemType Directory -ErrorAction Stop | Out-Null
try {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$null,'Process') }
    $env:NODE_ENV = 'development'
    $outputs = @{}
    $builds = @('AnalyticsUI','Disputes','DisputeAdmin','Reviews','ReviewAdmin','Payments')
    foreach ($label in $builds) {
        $outputs[$label] = Join-Path $work ('WattHood-' + $label + '-' + [guid]::NewGuid().ToString())
        New-Item -Path $outputs[$label] -ItemType Directory -ErrorAction Stop | Out-Null
    }
    foreach ($project in $projects) {
        Push-Location -LiteralPath (Join-Path $Root $project)
        try {
            Write-Host "Unit tests - $project"
            # An explicit pattern excludes the interactive browser launchers.
            Invoke-WattHoodAnalyticsCheck 'node' @('--test','tests/**/*.test.js')
            if ($project -eq 'backend') {
                foreach ($file in $checks) { Invoke-WattHoodAnalyticsCheck 'node' @('--check',"scripts/$file") }
            }
        } finally { Pop-Location }
    }
    $env:NODE_ENV = 'production'
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-dispute-preview.mjs',$outputs.Disputes)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-review-preview.mjs',$outputs.Reviews)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-payment-preview.mjs',$outputs.Payments)
        Invoke-WattHoodAnalyticsCheck 'npm' @('run','build')
        $main = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter 'index-*.js' -File)
        if ($main.Count -ne 1) { throw 'Expected one main JavaScript asset.' }
        Write-Host "Main JavaScript bundle: $([Math]::Round($main[0].Length / 1000, 2)) kB (decimal)"
        if ($main[0].Length -gt 500000) { throw 'Main bundle exceeds 500 kB milestone budget.' }
        foreach ($page in @('DriverChargingPage','HostChargingPage')) {
            $chunks = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter "$page-*.js" -File)
            if ($chunks.Count -ne 1) { throw "Expected one JavaScript chunk for $page." }
        }
        Write-Host 'PASS: Main bundle budget and charging page chunks'
    } finally { Pop-Location }
    Push-Location -LiteralPath (Join-Path $Root 'admin')
    try {
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-dispute-admin.mjs',$outputs.DisputeAdmin)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-review-admin.mjs',$outputs.ReviewAdmin)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/build-analytics.mjs',$outputs.AnalyticsUI)
        Invoke-WattHoodAnalyticsCheck 'npm' @('run','build')
        $assets = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter '*.js' -File -Recurse)
        if (!$assets.Count) { throw 'No standard admin JavaScript assets.' }
        foreach ($asset in $assets) {
            if (Select-String -LiteralPath $asset.FullName -SimpleMatch -Quiet -Pattern @('X-WattHood-Analytics','/api/v1/admin/analytics/','ADMIN_ANALYTICS_API_TEST_ENABLED')) {
                throw 'A test analytics marker is present in the standard admin bundle.'
            }
        }
        Write-Host 'PASS: Standard admin assets do not contain the controlled dashboard request markers'
    } finally { Pop-Location }
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
        if ($env:WATTHOOD_TEST_MONGO_URI -notmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
        $env:NODE_ENV = 'test'
        Invoke-WattHoodDatabaseChecks $analytics
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-analytics.mjs',$outputs.AnalyticsUI)
        Invoke-WattHoodDatabaseChecks $disputes
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-disputes.mjs',$outputs.Disputes)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-dispute-admin.mjs',$outputs.DisputeAdmin)
        Invoke-WattHoodDatabaseChecks $reviews
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-reviews.mjs',$outputs.Reviews)
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-review-admin.mjs',$outputs.ReviewAdmin)
        Invoke-WattHoodDatabaseChecks $payments
        Invoke-WattHoodAnalyticsCheck 'node' @('scripts/preview-payments.mjs',$outputs.Payments)
        # Earlier controlled booking and charging harnesses expect development mode.
        $env:NODE_ENV = 'development'
        Invoke-WattHoodDatabaseChecks $legacy
    } finally {
        Remove-Item Env:WATTHOOD_TEST_MONGO_URI -ErrorAction SilentlyContinue
        Pop-Location
    }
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
        Invoke-WattHoodAnalyticsCheck 'git' @('diff','--check')
        Invoke-WattHoodAnalyticsCheck 'git' @('diff','--cached','--check')
        Invoke-WattHoodAnalyticsCheck 'git' @('status','--short')
    } finally { Pop-Location }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
Write-Host 'PASS: Analytics, disputes, reviews, simulated payments, booking, charging, builds and dependency audits.'
Write-Host 'Manual browser acceptance is separate. No production activation or live payments.'
