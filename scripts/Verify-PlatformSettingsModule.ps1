param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
function Invoke-WattHoodSettingsCheck([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}
function Invoke-WattHoodDatabaseChecks([string[]]$Scripts) {
    foreach ($file in $Scripts) {
        Write-Host "Running $file"
        Invoke-WattHoodSettingsCheck 'node' @("scripts/$file")
    }
}
$settings = @(
    'verify-platform-settings-db.mjs','verify-platform-settings-api-db.mjs',
    'verify-platform-settings-integration-db.mjs'
)
$audit = @(
    'verify-admin-auth-db.mjs','verify-admin-audit-timeline-db.mjs',
    'verify-admin-audit-api-db.mjs','verify-admin-audit-integration-db.mjs'
)
$legacy = @(
    'verify-admin-operations-db.mjs','verify-admin-user-status-db.mjs','verify-admin-charger-review-db.mjs',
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
$checks = $settings + $audit + $analytics + $disputes + $legacy + $payments + $reviews + @(
    'preview-disputes.mjs','preview-dispute-admin.mjs','preview-reviews.mjs','preview-review-admin.mjs',
    'preview-payments.mjs','start-charging-browser-test.mjs','analyticsDashboardWorker.mjs','preview-analytics.mjs','preview-admin-audit.mjs','preview-platform-settings.mjs'
)
foreach ($part in ($projects + @('shared'))) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "$part/package.json") -PathType Leaf)) { throw "Missing project: $part" }
}
foreach ($file in $checks) {
    if (!(Test-Path -LiteralPath (Join-Path $Root "backend/scripts/$file") -PathType Leaf)) { throw "Missing check: $file" }
}

$settingsMarkers = @('X-WattHood-Settings','/api/v1/admin/platform-settings','PLATFORM_SETTINGS_API_TEST_ENABLED',
    'PLATFORM_SETTINGS_TEST_ENABLED','createControlledSettingsApp','testSettingsGrants','getTestPlatformSettings','changeTestPlatformSettings')
$isolated = @('models/platformSettings.model.js','routes/platformSettings.routes.js','services/platformSettings.service.js',
    'utils/platformSettings.js','utils/platformSettingsApi.js')
$source = (Resolve-Path -LiteralPath (Join-Path $Root 'backend/src')).ProviderPath
$sourceFiles = @(Get-ChildItem -LiteralPath $source -File -Recurse | Where-Object { $_.Extension -in @('.js','.mjs','.cjs','.ts') })
foreach ($file in $sourceFiles) {
    $relative = $file.FullName.Substring($source.Length + 1).Replace('\','/')
    if ($relative -in $isolated) { continue }
    if (Select-String -LiteralPath $file.FullName -SimpleMatch -Quiet -Pattern ($settingsMarkers + @('platformSettings','platformSettingChanges','testSettingsAccess'))) {
        throw "Unexpected settings reference outside the sandbox in $relative."
    }
}
$auditMarkers = @('X-WattHood-Audit','/api/v1/admin/audit/timeline','ADMIN_AUDIT_API_TEST_ENABLED','createControlledAuditApp')
foreach ($file in @('backend/src/app.js','backend/src/server.js')) {
    if (Select-String -LiteralPath (Join-Path $Root $file) -SimpleMatch -Quiet -Pattern ($auditMarkers + $settingsMarkers + @('adminAudit.routes','platformSettings.routes'))) {
        throw "Unexpected controlled API marker in $file."
    }
}
$old = @{}
foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','BOOKING_API_TEST_ENABLED',
    'CHARGING_API_TEST_ENABLED','CHARGING_AUTH_TEST_KEY','REVIEWS_API_TEST_ENABLED',
    'DISPUTES_TEST_ENABLED','DISPUTES_API_TEST_ENABLED','DISPUTE_DESK_TEST_ENABLED',
    'ADMIN_AUTH_ENABLED','ADMIN_ORIGIN','ADMIN_TOTP_ENCRYPTION_KEY',
    'PLATFORM_SETTINGS_TEST_ENABLED','PLATFORM_SETTINGS_API_TEST_ENABLED',
    'ADMIN_AUDIT_TEST_ENABLED','ADMIN_AUDIT_API_TEST_ENABLED',
    'ADMIN_ANALYTICS_TEST_ENABLED','ADMIN_FINANCE_TEST_ENABLED','ADMIN_ANALYTICS_API_TEST_ENABLED')) {
    $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
}
$secure = $null
$work = Join-Path ([IO.Path]::GetTempPath()) ('WattHood-SettingsChecks-' + [guid]::NewGuid().ToString())
New-Item -Path $work -ItemType Directory -ErrorAction Stop | Out-Null
try {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$null,'Process') }
    $env:NODE_ENV = 'development'
    $outputs = @{}
    $builds = @('SettingsUI','AuditUI','AnalyticsUI','Disputes','DisputeAdmin','Reviews','ReviewAdmin','Payments')
    foreach ($label in $builds) {
        $outputs[$label] = Join-Path $work ('WattHood-' + $label + '-' + [guid]::NewGuid().ToString())
        New-Item -Path $outputs[$label] -ItemType Directory -ErrorAction Stop | Out-Null
    }
    Push-Location -LiteralPath (Join-Path $Root 'shared')
    try {
        Write-Host 'Shared theme and unit tests'
        Invoke-WattHoodSettingsCheck 'node' @('scripts/generate-theme.js','--check')
        Invoke-WattHoodSettingsCheck 'node' @('--test','tests/**/*.test.js')
    } finally { Pop-Location }
    foreach ($project in $projects) {
        Push-Location -LiteralPath (Join-Path $Root $project)
        try {
            Write-Host "Unit tests - $project"
            # An explicit pattern excludes the interactive browser launchers.
            Invoke-WattHoodSettingsCheck 'node' @('--test','tests/**/*.test.js')
            if ($project -eq 'backend') {
                foreach ($file in $checks) { Invoke-WattHoodSettingsCheck 'node' @('--check',"scripts/$file") }
            }
        } finally { Pop-Location }
    }
    $env:NODE_ENV = 'production'
    Push-Location -LiteralPath (Join-Path $Root 'frontend')
    try {
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-dispute-preview.mjs',$outputs.Disputes)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-review-preview.mjs',$outputs.Reviews)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-payment-preview.mjs',$outputs.Payments)
        Invoke-WattHoodSettingsCheck 'npm' @('run','build')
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
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-dispute-admin.mjs',$outputs.DisputeAdmin)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-review-admin.mjs',$outputs.ReviewAdmin)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-settings.mjs',$outputs.SettingsUI)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-audit.mjs',$outputs.AuditUI)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/build-analytics.mjs',$outputs.AnalyticsUI)
        Invoke-WattHoodSettingsCheck 'npm' @('run','build')
        $assets = @(Get-ChildItem -LiteralPath 'dist/assets' -Filter '*.js' -File -Recurse)
        if (!$assets.Count) { throw 'No standard admin JavaScript assets.' }
        foreach ($asset in $assets) {
            if (Select-String -LiteralPath $asset.FullName -SimpleMatch -Quiet -Pattern @('X-WattHood-Analytics','/api/v1/admin/analytics/','ADMIN_ANALYTICS_API_TEST_ENABLED')) {
                throw 'A test analytics marker is present in the standard admin bundle.'
            }
        }
        Write-Host 'PASS: Standard admin assets do not contain the controlled dashboard request markers'
    } finally { Pop-Location }
    foreach ($part in @('frontend','admin')) {
        $assets = @(Get-ChildItem -LiteralPath (Join-Path $Root "$part/dist") -Recurse -File |
            Where-Object { $_.Extension -in @('.html','.js','.mjs','.map') })
        if (!$assets.Count) { throw "No assets for $part." }
        foreach ($asset in $assets) {
            if (Select-String -LiteralPath $asset.FullName -SimpleMatch -Quiet -Pattern ($auditMarkers + $settingsMarkers)) {
                throw "Unexpected test API marker in the standard $part build."
            }
        }
    }
    Write-Host 'PASS: No controlled settings or audit markers in standard builds or backend entry points'
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'A dedicated test URI is required.' }
    Push-Location -LiteralPath (Join-Path $Root 'backend')
    try {
        $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
        if ($env:WATTHOOD_TEST_MONGO_URI -notmatch '^mongodb(\+srv)?://') { throw 'Invalid test URI format.' }
        $env:NODE_ENV = 'test'
        Invoke-WattHoodDatabaseChecks $settings
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-platform-settings.mjs',$outputs.SettingsUI)
        Invoke-WattHoodDatabaseChecks $audit
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-admin-audit.mjs',$outputs.AuditUI)
        Invoke-WattHoodDatabaseChecks $analytics
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-analytics.mjs',$outputs.AnalyticsUI)
        Invoke-WattHoodDatabaseChecks $disputes
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-disputes.mjs',$outputs.Disputes)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-dispute-admin.mjs',$outputs.DisputeAdmin)
        Invoke-WattHoodDatabaseChecks $reviews
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-reviews.mjs',$outputs.Reviews)
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-review-admin.mjs',$outputs.ReviewAdmin)
        Invoke-WattHoodDatabaseChecks $payments
        Invoke-WattHoodSettingsCheck 'node' @('scripts/preview-payments.mjs',$outputs.Payments)
        # Earlier admin, booking and charging harnesses expect development mode.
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
        Invoke-WattHoodSettingsCheck 'git' @('diff','--check')
        Invoke-WattHoodSettingsCheck 'git' @('diff','--cached','--check')
        Invoke-WattHoodSettingsCheck 'git' @('status','--short')
    } finally { Pop-Location }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    if ($null -ne $secure) { $secure.Dispose() }
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
Write-Host 'PASS: Platform settings integration, dashboard, full regression suite, builds and dependency audits.'
Write-Host 'Manual browser acceptance is separate. Live settings, fees and payments remain disabled.'
