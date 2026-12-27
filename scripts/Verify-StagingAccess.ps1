[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$names = @('NODE_OPTIONS','NODE_PATH','NODE_EXTRA_CA_CERTS','NODE_TLS_REJECT_UNAUTHORIZED','NODE_COMPILE_CACHE','NODE_V8_COVERAGE','NODE_USE_ENV_PROXY','SSLKEYLOGFILE','OPENSSL_CONF','NODE_DEBUG','NODE_DEBUG_NATIVE')
$saved = @{}
try {
    foreach ($name in $names) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    & $nodePath --test (Join-Path $PSScriptRoot 'stagingAccess.test.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Step 341 tests incomplete. RELEASE HOLD.' }
    Write-Host 'PASS | local access fixture only | hosted access unverified | authorized INR 0'
} finally {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')
    }
}
