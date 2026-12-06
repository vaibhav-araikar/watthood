$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:5000/api/v1/auth"
$origin = "http://localhost:5173"

# Send API request without displaying sensitive response information
function Invoke-WattHoodRequest {
    param(
        [string]$Path,
        [string]$Method = "GET",
        [object]$Body = $null,
        [string]$Token = "",
        [object]$Session = $null
    )

    $headers = @{
        Origin = $origin
    }

    if ($Token) {
        $headers.Authorization = "Bearer $Token"
    }

    $request = @{
        Uri = "$baseUrl$Path"
        Method = $Method
        Headers = $headers
        UseBasicParsing = $true
        ErrorAction = "Stop"
    }

    if ($null -ne $Body) {
        $request.ContentType = "application/json"
        $request.Body = ($Body | ConvertTo-Json -Compress)
    }

    if ($null -ne $Session) {
        $request.WebSession = $Session
    }

    try {
        $response = Invoke-WebRequest @request

        return @{
            Status = [int]$response.StatusCode
            Data = ($response.Content | ConvertFrom-Json)
        }
    }
    catch {
        if ($null -eq $_.Exception.Response) {
            throw
        }

        return @{
            Status = [int]$_.Exception.Response.StatusCode
            Data = $null
        }
    }
}

# Verify expected HTTP status
function Assert-Status {
    param(
        [string]$TestName,
        [object]$Response,
        [int]$Expected
    )

    if ($Response.Status -ne $Expected) {
        throw "$TestName FAILED. Expected $Expected, received $($Response.Status)"
    }

    Write-Host "[PASS] $TestName - HTTP $Expected" -ForegroundColor Green
}

Write-Host ""
Write-Host "WattHood Password Change Integration Test" -ForegroundColor Cyan
Write-Host ""

# Use a verified development test account only
$identifier = Read-Host "Enter verified test account email or mobile"

$oldSecure = Read-Host "Enter current password" -AsSecureString
$newSecure = Read-Host "Enter new password" -AsSecureString

$oldPassword = [System.Net.NetworkCredential]::new(
    "", $oldSecure
).Password

$newPassword = [System.Net.NetworkCredential]::new(
    "", $newSecure
).Password

if ($oldPassword -ceq $newPassword) {
    throw "New password must be different"
}

if (
    $newPassword.Length -lt 15 -or
    [System.Text.Encoding]::UTF8.GetByteCount($newPassword) -gt 72
) {
    throw "Use a new password of at least 15 characters and at most 72 UTF-8 bytes"
}

# Maintain separate authentication cookies
$sessionA = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$sessionB = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$sessionC = New-Object Microsoft.PowerShell.Commands.WebRequestSession

$loginBody = @{
    identifier = $identifier
    password = $oldPassword
}

try {
    # Test 1: Login using Session A
    $loginA = Invoke-WattHoodRequest `
        -Path "/login" `
        -Method "POST" `
        -Body $loginBody `
        -Session $sessionA

    Assert-Status "Session A login" $loginA 200

    $tokenA = $loginA.Data.data.accessToken

    # Test 2: Login using Session B
    $loginB = Invoke-WattHoodRequest `
        -Path "/login" `
        -Method "POST" `
        -Body $loginBody `
        -Session $sessionB

    Assert-Status "Session B login" $loginB 200

    $tokenB = $loginB.Data.data.accessToken

    if (!$tokenA -or !$tokenB -or $tokenA -eq $tokenB) {
        throw "Two independent access tokens were not created"
    }

    if (
        !$loginA.Data.data.user.emailVerified -or
        !$loginB.Data.data.user.emailVerified
    ) {
        throw "Use an email-verified test account"
    }

    # Test 3: Verify Session A before password change
    $profileA = Invoke-WattHoodRequest `
        -Path "/me" `
        -Token $tokenA

    Assert-Status "Session A active before change" $profileA 200

    # Test 4: Verify Session B before password change
    $profileB = Invoke-WattHoodRequest `
        -Path "/me" `
        -Token $tokenB

    Assert-Status "Session B active before change" $profileB 200

    # Test 5: Change account password
    $changeBody = @{
        currentPassword = $oldPassword
        newPassword = $newPassword
        confirmPassword = $newPassword
    }

    $changed = Invoke-WattHoodRequest `
        -Path "/change-password" `
        -Method "POST" `
        -Body $changeBody `
        -Token $tokenA `
        -Session $sessionA

    Assert-Status "Change password" $changed 200

    if (!$changed.Data.data.requiresLogin) {
        throw "Expected fresh login requirement"
    }

    # Test 6: Old Session A access token must fail
    $oldProfileA = Invoke-WattHoodRequest `
        -Path "/me" `
        -Token $tokenA

    Assert-Status "Session A access token revoked" $oldProfileA 401

    # Test 7: Old Session B access token must fail
    $oldProfileB = Invoke-WattHoodRequest `
        -Path "/me" `
        -Token $tokenB

    Assert-Status "Session B access token revoked" $oldProfileB 401

    # Test 8: Session A must not refresh
    $refreshA = Invoke-WattHoodRequest `
        -Path "/refresh" `
        -Method "POST" `
        -Session $sessionA

    Assert-Status "Session A refresh rejected" $refreshA 401

    # Test 9: Session B must not refresh
    $refreshB = Invoke-WattHoodRequest `
        -Path "/refresh" `
        -Method "POST" `
        -Session $sessionB

    Assert-Status "Session B refresh rejected" $refreshB 401

    # Test 10: Old password must fail
    $oldLogin = Invoke-WattHoodRequest `
        -Path "/login" `
        -Method "POST" `
        -Body $loginBody `
        -Session $sessionC

    Assert-Status "Old password rejected" $oldLogin 401

    # Test 11: New password must work
    $newLogin = Invoke-WattHoodRequest `
        -Path "/login" `
        -Method "POST" `
        -Body @{
            identifier = $identifier
            password = $newPassword
        } `
        -Session $sessionC

    Assert-Status "New password accepted" $newLogin 200

    $newToken = $newLogin.Data.data.accessToken

    # Test 12: New authentication session must work
    $newProfile = Invoke-WattHoodRequest `
        -Path "/me" `
        -Token $newToken

    Assert-Status "New session active" $newProfile 200

    Write-Host ""
    Write-Host "ALL 12 INTEGRATION TESTS PASSED" -ForegroundColor Green
    Write-Host "The test account now uses the new password."
}
finally {
    # Remove references to credentials from script variables
    Remove-Variable `
        oldPassword,newPassword,oldSecure,newSecure,loginBody,changeBody `
        -ErrorAction SilentlyContinue
}
