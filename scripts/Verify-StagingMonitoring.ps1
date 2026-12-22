param([string]$Root = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath $Root).ProviderPath
$tool = Join-Path $repo 'scripts\stagingMonitoring.mjs'
$nodePath = (Get-Command node -CommandType Application | Select-Object -First 1).Source
$previousOptions = $env:NODE_OPTIONS
$previousPath = $env:NODE_PATH
try {
    $env:NODE_OPTIONS = $null
    $env:NODE_PATH = $null
    & $nodePath $tool --verify
    if ($LASTEXITCODE -ne 0) { throw 'Step 319 offline verification failed. Keep release on hold.' }
} finally {
    $env:NODE_OPTIONS = $previousOptions
    $env:NODE_PATH = $previousPath
}
