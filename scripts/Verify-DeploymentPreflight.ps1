param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
$helper = Join-Path $Root 'scripts/stage19Snapshot.mjs'
$runner = Join-Path $Root 'scripts/deploymentPreflight.mjs'
$tests = Join-Path $Root 'scripts/deploymentPreflight.test.mjs'
$revision = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$revision) { throw 'Run from the committed WattHood checkout.' }
Write-Host "Production-mode baseline for $revision. No release will be published."
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH19-' + [guid]::NewGuid().ToString('N'))
$tree = Join-Path $work 'repo'
$links = $false
$old = @{}
$secure = $null
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
try {
    foreach ($key in @('NODE_ENV','WATTHOOD_TEST_MONGO_URI','MONGODB_URI','MONGODB_DB_NAME','NODE_OPTIONS','NODE_PATH')) {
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
    $links = $true
    node "$helper" attach "$Root" "$work"
    if ($LASTEXITCODE -ne 0) { throw 'Source isolation failed.' }
    foreach ($app in @('frontend','admin')) {
        node "$runner" "$app" "$tree"
        if ($LASTEXITCODE -ne 0) { throw "Check the $app build." }
    }
    $secure = Read-Host 'Enter dedicated MongoDB test URI (test replica set only)' -AsSecureString
    if (!$secure -or !$secure.Length) { throw 'Missing test URI.' }
    $env:WATTHOOD_TEST_MONGO_URI = [System.Net.NetworkCredential]::new('', $secure).Password
    node "$runner" backend "$tree"
    if ($LASTEXITCODE -ne 0) { throw 'Production-mode HTTP checks failed.' }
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
Write-Host 'PASS: Stage 20 deployment baseline verified. Temporary snapshot removed.'
Write-Host 'RELEASE ON HOLD: Customer and admin sign-in are disabled in production mode. Nothing deployed.'
