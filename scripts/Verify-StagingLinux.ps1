[CmdletBinding(DefaultParameterSetName='HostOnly')]
param(
    [Parameter(ParameterSetName='EngineOnly')][switch]$EngineOnly,
    [Parameter(ParameterSetName='Existing')][switch]$Docker,
    [Parameter(ParameterSetName='Download')][switch]$PullIfMissing
)
$ErrorActionPreference = 'Stop'
$mode = '--verify'
if ($EngineOnly) { $mode = '--engine' }
if ($Docker) { $mode = '--docker' }
if ($PullIfMissing) { $mode = '--docker-pull-if-missing' }
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$names = @('NODE_OPTIONS','NODE_PATH','NODE_COMPILE_CACHE','NODE_V8_COVERAGE','NODE_EXTRA_CA_CERTS','NODE_TLS_REJECT_UNAUTHORIZED','NODE_USE_ENV_PROXY','OPENSSL_CONF','SSLKEYLOGFILE')
$saved = @{}
try {
    foreach ($name in $names) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    & $nodePath (Join-Path $PSScriptRoot 'stagingLinux.mjs') $mode
    if ($LASTEXITCODE -ne 0) { throw 'Step 338 stopped. Keep release on hold.' }
} finally {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')
    }
}
