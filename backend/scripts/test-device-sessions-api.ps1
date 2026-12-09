$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:5000/api/v1/auth"
$trustedOrigin = "http://localhost:5173"

# Extract session identity from access token
function Get-LogoutBody {
    param($Token)

    if ([string]::IsNullOrWhiteSpace($Token)) {
        throw "Missing access token"
    }

    $parts = $Token.Split(".")

    if ($parts.Length -ne 3) {
        throw "Invalid access token"
    }

    $payload = $parts[1].Replace("-", "+").Replace("_", "/")

    while ($payload.Length % 4 -ne 0) {
        $payload += "="
    }

    $decoded = [System.Text.Encoding]::UTF8.GetString(
        [Convert]::FromBase64String($payload)
    ) | ConvertFrom-Json

    if ($decoded.sid -cnotmatch '^[a-f0-9]{24}$') {
        throw "Invalid session identity"
    }

    return @{
        expectedSessionId = $decoded.sid
    }
}

# Create independent browser sessions
function New-TestClient {
    return [PSCustomObject]@{
        Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
        Token = $null
    }
}

# Execute an API request and verify its HTTP status
function Invoke-TestApi {
    param(
        $Client,
        [string]$Method,
        [string]$Path,
        [int]$ExpectedStatus,
        [string]$Description,
        $Body = $null,
        [string]$Origin = $trustedOrigin
    )

    $headers = @{
        Origin = $Origin
    }

    if ($Client.Token) {
        $headers["Authorization"] = "Bearer $($Client.Token)"
    }

    $parameters = @{
        Uri = "$baseUrl$Path"
        Method = $Method
        Headers = $headers
        WebSession = $Client.Session
        UseBasicParsing = $true
        ErrorAction = "Stop"
        TimeoutSec = 30
    }

    if ($null -ne $Body) {
        $parameters["ContentType"] = "application/json"
        $parameters["Body"] = $Body | ConvertTo-Json -Compress
    }

    $response = $null

    try {
        $response = Invoke-WebRequest @parameters
        $status = [int]$response.StatusCode
    }
    catch {
        if ($null -eq $_.Exception.Response) {
            throw "Request failed: $Description"
        }

        $status = [int]$_.Exception.Response.StatusCode
    }

    if ($status -ne $ExpectedStatus) {
        throw "$Description - Expected HTTP $ExpectedStatus, received $status"
    }

    Write-Host "PASS: $Description ($status)" -ForegroundColor Green

    if ($null -ne $response -and $response.Content) {
        return ($response.Content | ConvertFrom-Json)
    }
}

# Login using a separate browser session
function Login-TestClient {
    param(
        $Client,
        [string]$Email,
        [string]$Password,
        [string]$Description
    )

    $result = Invoke-TestApi `
        -Client $Client `
        -Method POST `
        -Path "/login" `
        -ExpectedStatus 200 `
        -Description $Description `
        -Body @{
            identifier = $Email
            password = $Password
        }

    if (-not $result.data.accessToken) {
        throw "Missing access token"
    }

    $Client.Token = $result.data.accessToken
}

# Retrieve active sessions
function Get-TestSessions {
    param($Client)

    $result = Invoke-TestApi `
        -Client $Client `
        -Method GET `
        -Path "/sessions" `
        -ExpectedStatus 200 `
        -Description "Retrieve active sessions"

    return $result.data.sessions
}

# Identify current authentication session
function Get-CurrentSessionId {
    param($Client)

    $sessions = @(Get-TestSessions -Client $Client)

    $current = @(
        $sessions | Where-Object { $_.isCurrent -eq $true }
    )

    if ($current.Count -ne 1) {
        throw "Expected exactly one current session"
    }

    return $current[0].id
}

Write-Host "`nWattHood device session security tests" -ForegroundColor Cyan
Write-Host "Use dedicated verified test accounts only."

$emailA = Read-Host "Enter test account A email"
$secureA = Read-Host "Enter test account A password" -AsSecureString

$emailB = Read-Host "Enter separate test account B email"
$secureB = Read-Host "Enter test account B password" -AsSecureString

try {
    if ($emailA.Trim() -eq $emailB.Trim()) {
        throw "Two separate test accounts are required"
    }

    $passwordA = [System.Net.NetworkCredential]::new("", $secureA).Password
    $passwordB = [System.Net.NetworkCredential]::new("", $secureB).Password

    # Create three sessions for account A
    $clientA = New-TestClient
    $clientB = New-TestClient
    $clientC = New-TestClient

    # Create a protected session for account B
    $clientD = New-TestClient

    $anonymous = New-TestClient

    Login-TestClient $clientA $emailA $passwordA "Login current device"

    Login-TestClient $clientB $emailA $passwordA "Login second device"

    Login-TestClient $clientC $emailA $passwordA "Login third device"

    Login-TestClient $clientD $emailB $passwordB "Login separate account"

    $passwordA = $null
    $passwordB = $null

    $currentId = Get-CurrentSessionId $clientA
    $secondId = Get-CurrentSessionId $clientB
    $thirdId = Get-CurrentSessionId $clientC
    $foreignId = Get-CurrentSessionId $clientD

    # Confirm that authentication sessions are independent
    $sessionIds = @(
        $currentId,
        $secondId,
        $thirdId,
        $foreignId
    )

    if (@($sessionIds | Select-Object -Unique).Count -ne 4) {
        throw "Authentication session IDs must be unique"
    }

    # Reject unauthenticated session listing
    $null = Invoke-TestApi `
        $anonymous GET "/sessions" 401 `
        "Reject unauthenticated session access"

    # Reject unauthenticated bulk revocation
    $null = Invoke-TestApi `
        $anonymous POST "/logout-others" 401 `
        "Reject unauthenticated bulk logout"

    # Reject unauthorized request origin
    $null = Invoke-TestApi `
        -Client $clientA `
        -Method POST `
        -Path "/logout-others" `
        -ExpectedStatus 403 `
        -Description "Reject untrusted origin" `
        -Origin "https://untrusted.example"

    # Reject invalid session ID
    $null = Invoke-TestApi `
        $clientA DELETE "/sessions/invalid-id" 400 `
        "Reject invalid session ID"

    # Prevent cross-account session revocation
    $null = Invoke-TestApi `
        $clientA DELETE "/sessions/$foreignId" 404 `
        "Reject foreign account revocation"

    # Confirm foreign account is still authenticated
    $null = Invoke-TestApi `
        $clientD GET "/me" 200 `
        "Foreign account remains authenticated"

    # Revoke the second device
    $null = Invoke-TestApi `
        $clientA DELETE "/sessions/$secondId" 200 `
        "Revoke second device"

    # Reject revoked device access token
    $null = Invoke-TestApi `
        $clientB GET "/me" 401 `
        "Reject individually revoked access token"

    # Reject revoked device refresh cookie
    $null = Invoke-TestApi `
        $clientB POST "/refresh" 401 `
        "Reject individually revoked refresh token"

    # Preserve current device
    $null = Invoke-TestApi `
        $clientA GET "/me" 200 `
        "Current device remains authenticated"

    # Revoke all other devices
    $bulkResult = Invoke-TestApi `
        $clientA POST "/logout-others" 200 `
        "Sign out all other devices"

    if ($bulkResult.data.revokedSessions -lt 1) {
        throw "Expected at least one other session to be revoked"
    }

    # Reject third device credentials
    $null = Invoke-TestApi `
        $clientC GET "/me" 401 `
        "Reject bulk-revoked access token"

    $null = Invoke-TestApi `
        $clientC POST "/refresh" 401 `
        "Reject bulk-revoked refresh token"

    # Verify current browser refresh still works
    $refreshed = Invoke-TestApi `
        $clientA POST "/refresh" 200 `
        "Current browser refresh succeeds"

    if (-not $refreshed.data.accessToken) {
        throw "Missing refreshed access token"
    }

    $clientA.Token = $refreshed.data.accessToken

    $null = Invoke-TestApi `
        $clientA GET "/me" 200 `
        "Refreshed access token works"

    # Verify only current session remains
    $remaining = @(Get-TestSessions $clientA)

    if (
        $remaining.Count -ne 1 -or
        $remaining[0].id -ne $currentId -or
        $remaining[0].isCurrent -ne $true
    ) {
        throw "Current session preservation failed"
    }

    Write-Host "PASS: Only current session remains" -ForegroundColor Green

    # Verify separate account remains unaffected
    $null = Invoke-TestApi `
        $clientD GET "/me" 200 `
        "Separate account unaffected by bulk logout"

    # Verify repeated bulk logout
    $repeated = Invoke-TestApi `
        $clientA POST "/logout-others" 200 `
        "Repeat bulk logout safely"

    if ($repeated.data.revokedSessions -ne 0) {
        throw "Expected zero revoked sessions"
    }

    # Clean up remaining test browser sessions
    $null = Invoke-TestApi `
        $clientA POST "/logout" 200 `
        "Logout current test device" (Get-LogoutBody $clientA.Token)

    $null = Invoke-TestApi `
        $clientD POST "/logout" 200 `
        "Logout separate test account" (Get-LogoutBody $clientD.Token)

    Write-Host "`nALL DEVICE SESSION API TESTS PASSED" -ForegroundColor Green
}
finally {
    $passwordA = $null
    $passwordB = $null

    $secureA.Dispose()
    $secureB.Dispose()
}
