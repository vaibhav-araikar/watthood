$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:5000/api/v1/auth"
$trustedOrigin = "http://localhost:5173"

$accountPath = "/account-preferences"
$notificationPath = "/notification-preferences"

$A = $null
$B = $null
$C = $null

$originalPreferences = $null
$restoreRequired = $false
$cleanupFailed = $false
$passCount = 0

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

# Verify expected test results
function Assert-Equal {
    param($Actual, $Expected, [string]$Message)

    if ($Actual -cne $Expected) {
        throw "FAIL: $Message. Expected: $Expected. Actual: $Actual"
    }
}

# Record a successful test
function Pass-Test {
    param([string]$Message)

    $script:passCount++

    Write-Host "PASS: $Message" -ForegroundColor Green
}

# Send a request to the running backend
function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        $Session = $null,
        $Body = $null,
        [int]$Expected = 200,
        [string]$Origin = $trustedOrigin,
        [switch]$NoStore
    )

    $headers = @{
        Origin = $Origin
    }

    if ($null -ne $Session -and $Session.Token) {
        $headers.Authorization = "Bearer $($Session.Token)"
    }

    $parameters = @{
        Uri = "$baseUrl$Path"
        Method = $Method
        Headers = $headers
        UseBasicParsing = $true
        TimeoutSec = 20
        ErrorAction = "Stop"
    }

    if ($null -ne $Session) {
        $parameters.WebSession = $Session.CookieJar
    }

    if ($null -ne $Body) {
        $parameters.ContentType = "application/json"
        $parameters.Body = (
            $Body | ConvertTo-Json -Depth 10 -Compress
        )
    }

    try {
        $response = Invoke-WebRequest @parameters
    }
    catch {
        if ($null -eq $_.Exception.Response) {
            throw
        }

        $status = [int]$_.Exception.Response.StatusCode

        Assert-Equal $status $Expected "$Method $Path"

        if ($Expected -lt 400) {
            throw
        }

        return
    }

    Assert-Equal `
        ([int]$response.StatusCode) `
        $Expected `
        "$Method $Path"

    if ($NoStore) {
        if (
            [string]$response.Headers["Cache-Control"] `
            -notmatch "no-store"
        ) {
            throw "FAIL: Missing Cache-Control no-store"
        }
    }

    $result = $response.Content | ConvertFrom-Json

    Assert-Equal $result.success $true "$Method $Path success"

    return $result
}

# Login without exposing credentials in terminal output
function Login-TestAccount {
    param([string]$Label)

    Write-Host ""
    Write-Host "Enter credentials for $Label" -ForegroundColor Cyan

    $email = Read-Host "Email"

    $securePassword = Read-Host "Password" -AsSecureString

    $password = [System.Net.NetworkCredential]::new(
        "",
        $securePassword
    ).Password

    $session = @{
        Token = $null
        UserId = $null
        Verified = $false
        CookieJar = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    }

    try {
        $loginBody = @{
            identifier = $email
            password = $password
        }

        $result = Invoke-Api `
            -Method "POST" `
            -Path "/login" `
            -Session $session `
            -Body $loginBody

        $session.Token = $result.data.accessToken
        $session.UserId = $result.data.user.id
        $session.Verified = $result.data.user.emailVerified

        if (-not $session.Token -or -not $session.UserId) {
            throw "Login response is missing authentication data"
        }

        Write-Host "$Label logged in successfully" -ForegroundColor Green

        return $session
    }
    finally {
        $password = $null
        $loginBody = $null
        $securePassword.Dispose()
    }
}

# Retrieve account preferences
function Get-Preferences {
    param($Session)

    $result = Invoke-Api `
        -Method "GET" `
        -Path $accountPath `
        -Session $Session `
        -NoStore

    return $result.data.preferences
}

# Save only supported preference fields
function Get-PreferencePayload {
    param($Preferences)

    return @{
        appearance = @{
            reducedMotion = $Preferences.appearance.reducedMotion
        }

        regional = @{
            timeZone = $Preferences.regional.timeZone
        }

        charging = @{
            distanceUnit = $Preferences.charging.distanceUnit
            searchRadiusKm = $Preferences.charging.searchRadiusKm
        }
    }
}

# Compare preference values without timestamps
function Get-PreferenceSignature {
    param($Preferences)

    return (
        @(
            $Preferences.appearance.reducedMotion
            $Preferences.regional.timeZone
            $Preferences.charging.distanceUnit
            $Preferences.charging.searchRadiusKm
        ) -join "|"
    )
}

# Compare notification preferences including saved timestamp
function Get-NotificationSnapshot {
    param($Session)

    $result = Invoke-Api `
        -Method "GET" `
        -Path $notificationPath `
        -Session $Session `
        -NoStore

    return (
        $result.data.preferences |
        ConvertTo-Json -Depth 10 -Compress
    )
}

try {
    Write-Host ""
    Write-Host "WattHood Account Preferences API Tests" -ForegroundColor Cyan

    # Verify anonymous requests cannot access preferences
    Invoke-Api -Method "GET" -Path $accountPath -Expected 401

    Pass-Test "Reject anonymous preference retrieval"

    Invoke-Api `
        -Method "PATCH" `
        -Path $accountPath `
        -Body @{ charging = @{ distanceUnit = "mi" } } `
        -Expected 401

    Pass-Test "Reject anonymous preference updates"

    Invoke-Api `
        -Method "POST" `
        -Path "$accountPath/reset" `
        -Body @{} `
        -Expected 401

    Pass-Test "Reject anonymous preference reset"

    # Login using separate test accounts
    $A = Login-TestAccount "Verified Account A"
    $B = Login-TestAccount "Verified Account B"
    $C = Login-TestAccount "Unverified Account C"

    Assert-Equal $A.Verified $true "Account A verification"
    Assert-Equal $B.Verified $true "Account B verification"
    Assert-Equal $C.Verified $false "Account C verification"

    if (
        $A.UserId -eq $B.UserId -or
        $A.UserId -eq $C.UserId -or
        $B.UserId -eq $C.UserId
    ) {
        throw "Three different test accounts are required"
    }

    Pass-Test "Verify separate test account identities"

    # Preserve existing preferences
    $originalPreferences = Get-Preferences $A

    $originalB = Get-Preferences $B

    $originalBSignature = Get-PreferenceSignature $originalB

    $notificationsBefore = Get-NotificationSnapshot $A

    Pass-Test "Retrieve preferences with no-store cache protection"

    # Reject unverified accounts
    Invoke-Api `
        -Method "GET" `
        -Path $accountPath `
        -Session $C `
        -Expected 403

    Pass-Test "Reject unverified account retrieval"

    Invoke-Api `
        -Method "PATCH" `
        -Path $accountPath `
        -Session $C `
        -Body @{ charging = @{ distanceUnit = "mi" } } `
        -Expected 403

    Pass-Test "Reject unverified account updates"

    Invoke-Api `
        -Method "POST" `
        -Path "$accountPath/reset" `
        -Session $C `
        -Body @{} `
        -Expected 403

    Pass-Test "Reject unverified account reset"

    # Reject untrusted request origins
    Invoke-Api `
        -Method "PATCH" `
        -Path $accountPath `
        -Session $A `
        -Origin "https://untrusted.example" `
        -Body @{ charging = @{ distanceUnit = "mi" } } `
        -Expected 403

    Pass-Test "Reject untrusted-origin preference updates"

    Invoke-Api `
        -Method "POST" `
        -Path "$accountPath/reset" `
        -Session $A `
        -Origin "https://untrusted.example" `
        -Body @{} `
        -Expected 403

    Pass-Test "Reject untrusted-origin preference reset"

    # Verify rejected requests did not modify preferences
    $current = Get-Preferences $A

    Assert-Equal `
        (Get-PreferenceSignature $current) `
        (Get-PreferenceSignature $originalPreferences) `
        "Rejected request data preservation"

    Pass-Test "Rejected requests preserve existing preferences"

    # Save all supported custom preferences
    $customPreferences = @{
        appearance = @{
            reducedMotion = "reduce"
        }

        regional = @{
            timeZone = "UTC"
        }

        charging = @{
            distanceUnit = "mi"
            searchRadiusKm = 30
        }
    }

    $restoreRequired = $true

    $result = Invoke-Api `
        -Method "PATCH" `
        -Path $accountPath `
        -Session $A `
        -Body $customPreferences `
        -NoStore

    $saved = $result.data.preferences

    Assert-Equal `
        (Get-PreferenceSignature $saved) `
        "reduce|UTC|mi|30" `
        "Complete preference update"

    if (-not $saved.updatedAt) {
        throw "Missing preference update timestamp"
    }

    Pass-Test "Save complete custom account preferences"

    # Verify saved data persists
    $persisted = Get-Preferences $A

    Assert-Equal `
        (Get-PreferenceSignature $persisted) `
        "reduce|UTC|mi|30" `
        "Preference persistence"

    Pass-Test "Persist preferences across API requests"

    # Verify atomic partial updates
    $result = Invoke-Api `
        -Method "PATCH" `
        -Path $accountPath `
        -Session $A `
        -Body @{ charging = @{ searchRadiusKm = 50 } } `
        -NoStore

    Assert-Equal `
        (Get-PreferenceSignature $result.data.preferences) `
        "reduce|UTC|mi|50" `
        "Atomic partial update"

    Pass-Test "Preserve unrelated fields during partial updates"

    # Verify strict API validation
    $invalidRequests = @(
        @{
            Label = "Reject numeric string search radius"
            Body = @{ charging = @{ searchRadiusKm = "20" } }
        },

        @{
            Label = "Reject unsupported search radius"
            Body = @{ charging = @{ searchRadiusKm = 999 } }
        },

        @{
            Label = "Reject unsupported distance unit"
            Body = @{ charging = @{ distanceUnit = "meters" } }
        },

        @{
            Label = "Reject invalid time zone"
            Body = @{ regional = @{ timeZone = "Unknown/Zone" } }
        },

        @{
            Label = "Reject invalid reduced motion value"
            Body = @{ appearance = @{ reducedMotion = $true } }
        },

        @{
            Label = "Reject unsupported theme modification"
            Body = @{ appearance = @{ theme = "light" } }
        },

        @{
            Label = "Reject currency modification"
            Body = @{ regional = @{ currency = "USD" } }
        },

        @{
            Label = "Reject language modification"
            Body = @{ regional = @{ language = "hi" } }
        },

        @{
            Label = "Reject cross-account owner modification"
            Body = @{
                userId = $B.UserId
                charging = @{ searchRadiusKm = 5 }
            }
        },

        @{
            Label = "Reject empty request body"
            Body = @{}
        },

        @{
            Label = "Reject empty preference group"
            Body = @{ charging = @{} }
        },

        @{
            Label = "Reject mixed valid and invalid fields"
            Body = @{
                regional = @{ timeZone = "Asia/Kolkata" }
                charging = @{ searchRadiusKm = "20" }
            }
        }
    )

    foreach ($testCase in $invalidRequests) {
        Invoke-Api `
            -Method "PATCH" `
            -Path $accountPath `
            -Session $A `
            -Body $testCase.Body `
            -Expected 400

        Pass-Test $testCase.Label
    }

    # Verify invalid requests did not modify data
    $current = Get-Preferences $A

    Assert-Equal `
        (Get-PreferenceSignature $current) `
        "reduce|UTC|mi|50" `
        "Invalid request data preservation"

    Pass-Test "Invalid requests cannot partially modify saved preferences"

    # Verify account isolation
    $currentB = Get-Preferences $B

    Assert-Equal `
        (Get-PreferenceSignature $currentB) `
        $originalBSignature `
        "Cross-account data isolation"

    Pass-Test "Account A updates do not modify Account B"

    # Verify reset functionality
    $result = Invoke-Api `
        -Method "POST" `
        -Path "$accountPath/reset" `
        -Session $A `
        -Body @{} `
        -NoStore

    Assert-Equal `
        (Get-PreferenceSignature $result.data.preferences) `
        "system|Asia/Kolkata|km|10" `
        "Default preference reset"

    Pass-Test "Restore all default account preferences"

    $current = Get-Preferences $A

    Assert-Equal `
        (Get-PreferenceSignature $current) `
        "system|Asia/Kolkata|km|10" `
        "Reset persistence"

    Pass-Test "Reset preferences persist across requests"

    # Verify reset does not affect another account
    $currentB = Get-Preferences $B

    Assert-Equal `
        (Get-PreferenceSignature $currentB) `
        $originalBSignature `
        "Reset account isolation"

    Pass-Test "Account A reset does not modify Account B"

    # Verify notification preference isolation
    $notificationsAfter = Get-NotificationSnapshot $A

    Assert-Equal `
        $notificationsAfter `
        $notificationsBefore `
        "Notification preference isolation"

    Pass-Test "Account preferences do not modify notification preferences"

    # Verify revoked sessions cannot retrieve preferences
    $null = Invoke-Api `
        -Method "POST" `
        -Path "/logout" `
        -Session $B `
        -Body (Get-LogoutBody $B.Token)

    Invoke-Api `
        -Method "GET" `
        -Path $accountPath `
        -Session $B `
        -Expected 401

    $B.Token = $null

    Pass-Test "Reject account preference access after logout"
}
finally {
    Write-Host ""
    Write-Host "Restoring test account state..." -ForegroundColor Cyan

    # Restore Account A's original preference values
    if ($restoreRequired -and $null -ne $originalPreferences) {
        try {
            $restorePayload = Get-PreferencePayload $originalPreferences

            $null = Invoke-Api `
                -Method "PATCH" `
                -Path $accountPath `
                -Session $A `
                -Body $restorePayload

            $restored = Get-Preferences $A

            Assert-Equal `
                (Get-PreferenceSignature $restored) `
                (Get-PreferenceSignature $originalPreferences) `
                "Original preference restoration"

            Write-Host "Original preferences restored" -ForegroundColor Green
        }
        catch {
            $cleanupFailed = $true
            Write-Warning "Preference restoration failed: $($_.Exception.Message)"
        }
    }

    # Logout temporary test sessions
    foreach ($session in @($A, $B, $C)) {
        if ($null -ne $session -and $session.Token) {
            try {
                $null = Invoke-Api `
                    -Method "POST" `
                    -Path "/logout" `
                    -Session $session `
                    -Body (Get-LogoutBody $session.Token)

                $session.Token = $null

                Write-Host "Temporary session logged out" -ForegroundColor Green
            }
            catch {
                $cleanupFailed = $true
                Write-Warning "Session cleanup failed: $($_.Exception.Message)"
            }
        }
    }

    if ($cleanupFailed) {
        throw "Test cleanup was incomplete. Review the warnings."
    }
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "ALL ACCOUNT PREFERENCE API TESTS PASSED" -ForegroundColor Green
Write-Host "Total passed checks: $passCount" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
