param(
    [ValidateSet("Security", "Concurrency")]
    [string]$Mode = "Security"
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Net.Http

$baseUrl = "http://localhost:5000/api/v1/auth"
$trustedOrigin = "http://localhost:5173"

$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.UseCookies = $false

$client = [System.Net.Http.HttpClient]::new($handler)

# Create API request
function New-ApiRequest {
    param(
        [string]$Path,
        [string]$Method = "GET",
        [object]$Body = $null,
        [string]$Token = "",
        [string]$Origin = $trustedOrigin
    )

    $request = [System.Net.Http.HttpRequestMessage]::new(
        [System.Net.Http.HttpMethod]::new($Method),
        "$baseUrl$Path"
    )

    [void]$request.Headers.TryAddWithoutValidation(
        "Origin", $Origin
    )

    if ($Token) {
        $request.Headers.Authorization =
            [System.Net.Http.Headers.AuthenticationHeaderValue]::new(
                "Bearer", $Token
            )
    }

    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Compress

        $request.Content = [System.Net.Http.StringContent]::new(
            $json,
            [System.Text.Encoding]::UTF8,
            "application/json"
        )
    }

    return $request
}

# Read API response
function Read-ApiResponse {
    param($Response)

    try {
        $content = $Response.Content.ReadAsStringAsync().
            GetAwaiter().GetResult()

        $data = $null

        if ($content) {
            try {
                $data = $content | ConvertFrom-Json
            }
            catch {}
        }

        return @{
            Status = [int]$Response.StatusCode
            Data = $data
        }
    }
    finally {
        $Response.Dispose()
    }
}

# Send API request
function Send-ApiRequest {
    param(
        [string]$Path,
        [string]$Method = "GET",
        [object]$Body = $null,
        [string]$Token = "",
        [string]$Origin = $trustedOrigin
    )

    $request = New-ApiRequest `
        -Path $Path `
        -Method $Method `
        -Body $Body `
        -Token $Token `
        -Origin $Origin

    try {
        $response = $client.SendAsync($request).
            GetAwaiter().GetResult()

        return Read-ApiResponse $response
    }
    finally {
        $request.Dispose()
    }
}

# Verify expected response
function Assert-Status {
    param(
        [string]$Name,
        $Response,
        [int]$Expected
    )

    if ($Response.Status -ne $Expected) {
        throw "$Name FAILED. Expected $Expected, received $($Response.Status)"
    }

    Write-Host "[PASS] $Name - HTTP $Expected" -ForegroundColor Green
}

# Read password without displaying it
function Read-TestPassword {
    param([string]$Prompt)

    $secure = Read-Host $Prompt -AsSecureString

    try {
        return [System.Net.NetworkCredential]::new(
            "", $secure
        ).Password
    }
    finally {
        $secure.Dispose()
    }
}

# Login using development test account
function Login-TestAccount {
    param(
        [string]$Identifier,
        [string]$Password
    )

    return Send-ApiRequest `
        -Path "/login" `
        -Method "POST" `
        -Body @{
            identifier = $Identifier
            password = $Password
        }
}

try {
    Write-Host ""
    Write-Host "WattHood Password Change - $Mode Tests" -ForegroundColor Cyan
    Write-Host ""

    $identifier = Read-Host "Enter verified development test account"
    $currentPassword = Read-TestPassword "Enter current password"

    $login = Login-TestAccount $identifier $currentPassword

    Assert-Status "Initial account login" $login 200

    if (!$login.Data.data.user.emailVerified) {
        throw "Use an email-verified test account"
    }

    $token = $login.Data.data.accessToken

    if (!$token) {
        throw "Access token was not returned"
    }

    if ($Mode -eq "Security") {

        $newPassword = "Test-" + [Guid]::NewGuid().ToString("N")
        $wrongPassword = "Wrong-" + [Guid]::NewGuid().ToString("N")

        # Test missing authentication
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Body @{}

        Assert-Status "Missing authentication rejected" $response 401

        # Test untrusted origin
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Origin "https://untrusted.example" `
            -Body @{}

        Assert-Status "Untrusted origin rejected" $response 403

        # Test incorrect current password
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $wrongPassword
                newPassword = $newPassword
                confirmPassword = $newPassword
            }

        Assert-Status "Incorrect current password rejected" $response 400

        # Test mismatched new passwords
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $currentPassword
                newPassword = $newPassword
                confirmPassword = "$newPassword-Different"
            }

        Assert-Status "Mismatched passwords rejected" $response 400

        # Test current password reuse
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $currentPassword
                newPassword = $currentPassword
                confirmPassword = $currentPassword
            }

        Assert-Status "Current password reuse rejected" $response 400

        # Test unauthorized field injection
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $currentPassword
                newPassword = $newPassword
                confirmPassword = $newPassword
                role = "admin"
            }

        Assert-Status "Unauthorized fields rejected" $response 400

        # Test short password
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $currentPassword
                newPassword = "abc"
                confirmPassword = "abc"
            }

        Assert-Status "Short password rejected" $response 400

        # Test sixth password change attempt
        $response = Send-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $wrongPassword
                newPassword = $newPassword
                confirmPassword = $newPassword
            }

        Assert-Status "Password change rate limit enforced" $response 429

        # Verify failed changes did not revoke current session
        $response = Send-ApiRequest `
            -Path "/me" `
            -Token $token

        Assert-Status "Existing session remains active" $response 200

        # Verify existing password still works
        $response = Login-TestAccount $identifier $currentPassword

        Assert-Status "Original password remains valid" $response 200

        Write-Host ""
        Write-Host "ALL SECURITY TESTS PASSED" -ForegroundColor Green
    }

    if ($Mode -eq "Concurrency") {

        $passwordA = Read-TestPassword "Enter candidate new password A"
        $passwordB = Read-TestPassword "Enter candidate new password B"

        foreach ($password in @($passwordA, $passwordB)) {
            if (
                $password.Length -lt 15 -or
                [System.Text.Encoding]::UTF8.GetByteCount($password) -gt 72 -or
                $password -ceq $currentPassword
            ) {
                throw "Use different passwords containing 15 or more characters and at most 72 UTF-8 bytes"
            }
        }

        if ($passwordA -ceq $passwordB) {
            throw "Candidate passwords must be different"
        }

        # Create second independent session
        $loginB = Login-TestAccount $identifier $currentPassword

        Assert-Status "Second session login" $loginB 200

        $tokenB = $loginB.Data.data.accessToken

        if (!$tokenB -or $tokenB -eq $token) {
            throw "Independent sessions were not created"
        }

        # Prepare two simultaneous password change requests
        $requestA = New-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $token `
            -Body @{
                currentPassword = $currentPassword
                newPassword = $passwordA
                confirmPassword = $passwordA
            }

        $requestB = New-ApiRequest `
            -Path "/change-password" `
            -Method "POST" `
            -Token $tokenB `
            -Body @{
                currentPassword = $currentPassword
                newPassword = $passwordB
                confirmPassword = $passwordB
            }

        try {
            # Start both requests before awaiting either response
            $taskA = $client.SendAsync($requestA)
            $taskB = $client.SendAsync($requestB)

            $responseA = Read-ApiResponse (
                $taskA.GetAwaiter().GetResult()
            )

            $responseB = Read-ApiResponse (
                $taskB.GetAwaiter().GetResult()
            )
        }
        finally {
            $requestA.Dispose()
            $requestB.Dispose()
        }

        Write-Host "Request A: HTTP $($responseA.Status)"
        Write-Host "Request B: HTTP $($responseB.Status)"

        $successCount = 0

        if ($responseA.Status -eq 200) {
            $successCount++
        }

        if ($responseB.Status -eq 200) {
            $successCount++
        }

        if ($successCount -ne 1) {
            throw "Exactly one password change must succeed"
        }

        if ($responseA.Status -eq 200) {
            $winner = "A"
            $winningPassword = $passwordA
            $loserResponse = $responseB
        }
        else {
            $winner = "B"
            $winningPassword = $passwordB
            $loserResponse = $responseA
        }

        $validRejection = (
            $loserResponse.Status -in @(401, 409) -or
            (
                $loserResponse.Status -eq 400 -and
                $loserResponse.Data.message -eq "Current password is incorrect"
            )
        )

        if (!$validRejection) {
            throw "Unexpected rejection of concurrent request"
        }

        Write-Host "[PASS] Exactly one password change succeeded" -ForegroundColor Green

        # Both previous access tokens must be revoked
        $response = Send-ApiRequest -Path "/me" -Token $token

        Assert-Status "Session A revoked" $response 401

        $response = Send-ApiRequest -Path "/me" -Token $tokenB

        Assert-Status "Session B revoked" $response 401

        # Verify winning password
        $response = Login-TestAccount $identifier $winningPassword

        Assert-Status "Winning password accepted" $response 200

        Write-Host ""
        Write-Host "ALL CONCURRENCY TESTS PASSED" -ForegroundColor Green
        Write-Host "Your test account now uses candidate password $winner"
    }
}
finally {
    $client.Dispose()

    Remove-Variable `
        currentPassword,newPassword,wrongPassword,passwordA,passwordB,password,winningPassword `
        -ErrorAction SilentlyContinue
}
