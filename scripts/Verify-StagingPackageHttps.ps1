param(
    [Parameter(Mandatory=$true)][string]$Archive,
    [Parameter(Mandatory=$true)][string]$ExpectedSha256,
    [Parameter(Mandatory=$true)][string]$Revision,
    [string]$Root = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
if ($ExpectedSha256 -notmatch '\A[0-9a-f]{64}\z' -or $Revision -cnotmatch '\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z') {
    throw 'Supply the original SHA-256 and full source revision.'
}
$head = git -C $Root rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0 -or !$head) { throw 'A Git checkout is required.' }
git -C $Root merge-base --is-ancestor $Revision $head
if ($LASTEXITCODE -ne 0) { throw 'Package source must be a known ancestor of HEAD or HEAD itself.' }
git -C $Root diff --quiet $Revision $head -- frontend admin shared scripts/stagingHosting.example.json
if ($LASTEXITCODE -ne 0) { throw 'Web sources or the hosting plan changed. Generate a fresh package.' }
git -C $Root diff --quiet $head -- frontend admin shared scripts/stagingHosting.example.json
if ($LASTEXITCODE -ne 0) { throw 'Review current web source or plan edits before testing the committed package.' }
$file = Get-Item -LiteralPath $Archive -Force
if ($file.PSIsContainer -or $file.LinkType -or $file.Extension -ine '.zip') { throw 'Expected an ordinary ZIP file.' }
Add-Type -AssemblyName System.IO.Compression
$old = @{}
$work = Join-Path ([IO.Path]::GetTempPath()) ('WH312-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
try {
    foreach ($key in @('NODE_ENV','NODE_OPTIONS','NODE_PATH','NODE_TLS_REJECT_UNAUTHORIZED','NODE_EXTRA_CA_CERTS','NODE_USE_ENV_PROXY','OPENSSL_CONF','SSLKEYLOGFILE','MONGODB_URI','WATTHOOD_TEST_MONGO_URI','WATTHOOD_ENV','JWT_ACCESS_SECRET','OTP_HASH_SECRET','STAGING_MONGODB_HOST')) {
        $old[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
        [Environment]::SetEnvironmentVariable($key,$null,'Process')
    }
    $env:NODE_ENV = 'production'
    $handle = [IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        if ($handle.Length -le 0 -or $handle.Length -gt 37748736) { throw 'Archive size outside the rehearsal limit.' }
        $digest = (Get-FileHash -InputStream $handle -Algorithm SHA256).Hash
        if ($digest -ine $ExpectedSha256) { throw 'Archive checksum mismatch. No HTTPS listener started.' }
        Write-Host "PASS: Archive matched the expected SHA-256 for source $Revision"
        $handle.Position = 0
        $zip = [IO.Compression.ZipArchive]::new($handle,[IO.Compression.ZipArchiveMode]::Read,$true)
        try {
            if ($zip.Entries.Count -lt 6 -or $zip.Entries.Count -gt 1024) { throw 'Invalid archive count.' }
            $seen = @{}
            $names = @()
            $total = 0L
            $buffer = [byte[]]::new(16384)
            foreach ($entry in $zip.Entries) {
                $name = $entry.FullName
                if ($name -cnotmatch '\A(?:control/(?:release|hosting)\.json|(?:frontend|admin)/dist/(?:index\.html|favicon\.svg|assets/(?:[A-Za-z0-9_-]+\.(?:css|js)|wh-jakarta-(?:latin|latin-ext|vietnamese)-[A-Za-z0-9_-]{8,}\.woff2)))\z' -or
                    $name.Length -gt 180 -or $seen.ContainsKey($name) -or $entry.Length -le 0 -or
                    $entry.Length -gt (33554432 - $total)) { throw 'Unexpected member name, duplication or size.' }
                $seen[$name] = $true
                $total += $entry.Length
                # No ZIP member name or link attribute can select an output path.
                $target = Join-Path $work ($names.Count.ToString() + '.bin')
                $stream = $entry.Open()
                try {
                    $outputFile = [IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
                    try {
                        while (($count = $stream.Read($buffer,0,$buffer.Length)) -gt 0) {
                            if ($outputFile.Length + $count -gt $entry.Length) { throw 'Excess archive content.' }
                            $outputFile.Write($buffer,0,$count)
                        }
                        if ($outputFile.Length -ne $entry.Length) { throw 'Incomplete member.' }
                    } finally { $outputFile.Dispose() }
                } finally { $stream.Dispose() }
                $names += $name
            }
        } finally { $zip.Dispose() }
        $handle.Position = 0
        if ((Get-FileHash -InputStream $handle -Algorithm SHA256).Hash -ine $digest) { throw 'Archive changed during read.' }
    } finally { $handle.Dispose() }
    [IO.File]::WriteAllText((Join-Path $work 'members.json'),(ConvertTo-Json -InputObject $names -Compress),[Text.UTF8Encoding]::new($false))
    Write-Host "PASS: Read $($names.Count) bounded ZIP entries into temporary numbered files."
    $tests = @('deploymentPreflight','stagingRouting','stagingBrowser','stagingHosting','stagingPackage','stagingPackageHttps') |
        ForEach-Object { Join-Path $PSScriptRoot ($_.ToString() + '.test.mjs') }
    node --test $tests
    if ($LASTEXITCODE -ne 0) { throw 'Package HTTPS regression tests failed.' }
    node (Join-Path $PSScriptRoot 'verify-staging-package-https.mjs') $work $Revision
    if ($LASTEXITCODE -ne 0) { throw 'Private package HTTPS verification failed.' }
    $current = git -C $Root rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0 -or $current -ne $head) { throw 'HEAD changed during verification.' }
} finally {
    foreach ($key in $old.Keys) { [Environment]::SetEnvironmentVariable($key,$old[$key],'Process') }
    Remove-Item -LiteralPath $work -Recurse -Force
}
Write-Host 'PASS: Step 312 packaged HTTPS verification complete. Temporary files removed.'
Write-Host 'RELEASE ON HOLD: No hosted services, DNS, sign-in or database changes.'
