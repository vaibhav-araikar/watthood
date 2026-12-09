$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:5000/api/v1/auth"
$trustedOrigin = "http://localhost:5173"
$preferencePath = "/notification-preferences"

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

# Create independent authentication clients
function New-TestClient {
    return [PSCustomObject]@{
        Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
        Token = $null
        UserId = $null
    }
}

# Execute API requests and verify HTTP responses
function Invoke-TestApi {
    param(
        $Client,
        [string]$Method,
        [string]$Path,
        [int]$ExpectedStatus,
        [string]$Description,
        $Body = $null,
        [string]$Origin = $trustedOrigin,
        [switch]$RequireNoStore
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

        $parameters["Body"] = $Body |
            ConvertTo-Json -Depth 10 -Compress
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

    # Verify private preference responses are not cached
    if ($RequireNoStore) {
        if (
            $null -eq $response -or
            [string]$response.Headers["Cache-Control"] -notmatch "no-store"
        ) {
            throw "$Description - Missing Cache-Control: no-store"
        }
    }

    $result = $null

    if ($null -ne $response -and $response.Content) {
        $result = $response.Content | ConvertFrom-Json
    }

    if ($ExpectedStatus -eq 200 -and $result.success -ne $true) {
        throw "$Description - Unexpected success response"
    }

    Write-Host "PASS: $Description ($status)" -ForegroundColor Green

    return $result
}

# Login and validate account verification status
function Login-TestClient {
    param(
        $Client,
        [string]$Email,
        [string]$Password,
        [bool]$ExpectedVerified,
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

    # Preserve credentials for cleanup even if verification checks fail
    $Client.Token = $result.data.accessToken

    $Client.UserId = $result.data.user.id

    if (-not $Client.UserId) {
        throw "Missing authenticated user ID"
    }

    if (
        $result.data.user.emailVerified -isnot [bool] -or
        $result.data.user.emailVerified -ne $ExpectedVerified
    ) {
        throw "Unexpected account verification status"
    }
}

# Retrieve saved notification preferences
function Get-TestPreferences {
    param($Client)

    $result = Invoke-TestApi `
        -Client $Client `
        -Method GET `
        -Path $preferencePath `
        -ExpectedStatus 200 `
        -Description "Retrieve notification preferences" `
        -RequireNoStore

    if (-not $result.data.preferences) {
        throw "Missing notification preferences"
    }

    return $result.data.preferences
}

# Compare all supported preference values
function Assert-Preferences {
    param(
        $Actual,
        $Expected,
        [string]$Description
    )

    if ($null -eq $Actual -or $null -eq $Expected) {
        throw "$Description - Missing notification preferences"
    }

    foreach ($group in @("channels", "categories")) {
        if (
            $null -eq $Actual.$group -or
            $null -eq $Expected.$group
        ) {
            throw "$Description - Missing preference group $group"
        }

        foreach ($property in $Expected.$group.PSObject.Properties) {
            $key = $property.Name

            $expectedValue = $property.Value

            $actualValue = $Actual.$group.$key

            if (
                $actualValue -isnot [bool] -or
                $actualValue -ne $expectedValue
            ) {
                throw "$Description - Incorrect value for $group.$key"
            }
        }
    }

    Write-Host "PASS: $Description" -ForegroundColor Green
}

# Return only editable preference fields
function Get-EditablePreferences {
    param($Preferences)

    return [PSCustomObject]@{
        channels = $Preferences.channels
        categories = $Preferences.categories
    }
}

# Define expected default preferences
$defaults = [PSCustomObject]@{
    channels = [PSCustomObject]@{
        inApp = $true
        email = $true
        push = $false
    }

    categories = [PSCustomObject]@{
        bookingUpdates = $true
        chargingUpdates = $true
        nearbyChargingOpportunities = $true
        paymentUpdates = $true
        offersAndPromotions = $false
        productUpdates = $false
    }
}

Write-Host "`nWattHood notification preference API tests" -ForegroundColor Cyan

Write-Host "Use three dedicated development test accounts."

$emailA = Read-Host "Enter verified account A email"
$secureA = Read-Host "Enter account A password" -AsSecureString

$emailB = Read-Host "Enter verified account B email"
$secureB = Read-Host "Enter account B password" -AsSecureString

$emailC = Read-Host "Enter unverified account C email"
$secureC = Read-Host "Enter account C password" -AsSecureString

$clientA = New-TestClient
$clientB = New-TestClient
$clientC = New-TestClient

$anonymous = New-TestClient

$originalA = $null
$originalB = $null

$modifiedA = $false
$modifiedB = $false

$cleanupFailed = $false

try {
    # Require three separate test accounts
    $uniqueEmails = @(
        @($emailA, $emailB, $emailC) |
        ForEach-Object {
            $_.Trim().ToLowerInvariant()
        } |
        Select-Object -Unique
    )

    if ($uniqueEmails.Count -ne 3) {
        throw "Three separate test accounts are required"
    }

    $passwordA = [System.Net.NetworkCredential]::new("", $secureA).Password
    $passwordB = [System.Net.NetworkCredential]::new("", $secureB).Password
    $passwordC = [System.Net.NetworkCredential]::new("", $secureC).Password

    Login-TestClient $clientA $emailA $passwordA $true "Login verified account A"

    Login-TestClient $clientB $emailB $passwordB $true "Login verified account B"

    Login-TestClient $clientC $emailC $passwordC $false "Login unverified account C"

    $passwordA = $null
    $passwordB = $null
    $passwordC = $null

    # Verify authenticated accounts are independent
    $uniqueUserIds = @(
        @(
            $clientA.UserId
            $clientB.UserId
            $clientC.UserId
        ) | Select-Object -Unique
    )

    if ($uniqueUserIds.Count -ne 3) {
        throw "Authenticated test accounts must be independent"
    }

    # Preserve original preferences for cleanup
    $originalA = Get-TestPreferences $clientA
    $originalB = Get-TestPreferences $clientB

    # Reject unauthenticated preference requests
    $null = Invoke-TestApi `
        $anonymous GET $preferencePath 401 `
        "Reject unauthenticated preference retrieval"

    $null = Invoke-TestApi `
        $anonymous PATCH $preferencePath 401 `
        "Reject unauthenticated preference updates" `
        @{ channels = @{ email = $false } }

    $null = Invoke-TestApi `
        $anonymous POST "$preferencePath/reset" 401 `
        "Reject unauthenticated preference reset"

    # Reject unverified account preference requests
    $null = Invoke-TestApi `
        $clientC GET $preferencePath 403 `
        "Reject unverified account preference retrieval"

    $null = Invoke-TestApi `
        $clientC PATCH $preferencePath 403 `
        "Reject unverified account preference updates" `
        @{ channels = @{ email = $false } }

    $null = Invoke-TestApi `
        $clientC POST "$preferencePath/reset" 403 `
        "Reject unverified account preference reset"

    # Verify previous Active Devices authorization correction
    $null = Invoke-TestApi `
        $clientC GET "/sessions" 403 `
        "Reject unverified account session listing"

    $null = Invoke-TestApi `
        $clientC DELETE "/sessions/000000000000000000000001" 403 `
        "Reject unverified account session revocation"

    $null = Invoke-TestApi `
        $clientC POST "/logout-others" 403 `
        "Reject unverified account bulk logout"

    # Reset account A to known default preferences
    $modifiedA = $true

    $reset = Invoke-TestApi `
        -Client $clientA `
        -Method POST `
        -Path "$preferencePath/reset" `
        -ExpectedStatus 200 `
        -Description "Reset account A preferences" `
        -RequireNoStore

    Assert-Preferences `
        $reset.data.preferences `
        $defaults `
        "Default notification preferences verified"

    # Reject requests from an untrusted origin
    $null = Invoke-TestApi `
        -Client $clientA `
        -Method PATCH `
        -Path $preferencePath `
        -ExpectedStatus 403 `
        -Description "Reject untrusted preference update origin" `
        -Origin "https://untrusted.example" `
        -Body @{
            channels = @{
                email = $false
            }
        }

    $null = Invoke-TestApi `
        -Client $clientA `
        -Method POST `
        -Path "$preferencePath/reset" `
        -ExpectedStatus 403 `
        -Description "Reject untrusted preference reset origin" `
        -Origin "https://untrusted.example"

    # Verify rejected requests did not change preferences
    $actual = Get-TestPreferences $clientA

    Assert-Preferences `
        $actual `
        $defaults `
        "Untrusted requests did not change preferences"

    # Save a valid partial preference update
    $updated = Invoke-TestApi `
        -Client $clientA `
        -Method PATCH `
        -Path $preferencePath `
        -ExpectedStatus 200 `
        -Description "Save partial notification preferences" `
        -RequireNoStore `
        -Body @{
            channels = @{
                email = $false
                push = $true
            }

            categories = @{
                productUpdates = $true
            }
        }

    # Build expected updated preferences
    $expected = $defaults |
        ConvertTo-Json -Depth 10 |
        ConvertFrom-Json

    $expected.channels.email = $false
    $expected.channels.push = $true
    $expected.categories.productUpdates = $true

    Assert-Preferences `
        $updated.data.preferences `
        $expected `
        "Partial update preserves unrelated fields"

    # Verify saved preferences persist
    $actual = Get-TestPreferences $clientA

    Assert-Preferences `
        $actual `
        $expected `
        "Saved preferences persisted successfully"

    if (-not $actual.updatedAt) {
        throw "Missing preference update timestamp"
    }

    Write-Host "PASS: Preference update timestamp verified" -ForegroundColor Green

    # Reject invalid boolean values
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject string boolean preference" `
        @{ channels = @{ email = "false" } }

    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject numeric boolean preference" `
        @{ channels = @{ push = 1 } }

    # Reject empty updates
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject empty preference update" `
        @{}

    # Reject unsupported notification fields
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject unknown notification preference" `
        @{ channels = @{ sms = $true } }

    # Protect essential security alerts
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject disabling essential security alerts" `
        @{ categories = @{ securityAlerts = $false } }

    # Reject unauthorized account ownership changes
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject unauthorized user ID modification" `
        @{
            userId = $clientB.UserId

            channels = @{
                email = $true
            }
        }

    # Reject complete update if any field is invalid
    $null = Invoke-TestApi `
        $clientA PATCH $preferencePath 400 `
        "Reject mixed valid and invalid preferences" `
        @{
            channels = @{
                email = $true
                push = "false"
            }
        }

    $actual = Get-TestPreferences $clientA

    Assert-Preferences `
        $actual `
        $expected `
        "Invalid updates did not modify saved preferences"

    # Verify account B was unaffected
    $accountB = Get-TestPreferences $clientB

    Assert-Preferences `
        $accountB `
        $originalB `
        "Account A updates did not affect account B"

    # Update a separate account preference
    $newAccountBEmail = -not $originalB.channels.email

    $modifiedB = $true

    $accountBUpdate = Invoke-TestApi `
        $clientB PATCH $preferencePath 200 `
        "Update separate account preferences" `
        @{
            channels = @{
                email = $newAccountBEmail
            }
        }

    if (
        $accountBUpdate.data.preferences.channels.email -isnot [bool] -or
        $accountBUpdate.data.preferences.channels.email -ne $newAccountBEmail
    ) {
        throw "Separate account preference update failed"
    }

    $accountBAfter = Get-TestPreferences $clientB

    $actual = Get-TestPreferences $clientA

    Assert-Preferences `
        $actual `
        $expected `
        "Account B updates did not affect account A"

    # Restore account A to default preferences
    $reset = Invoke-TestApi `
        $clientA POST "$preferencePath/reset" 200 `
        "Restore default notification preferences"

    Assert-Preferences `
        $reset.data.preferences `
        $defaults `
        "Reset restored all default values"

    # Verify reset persistence
    $actual = Get-TestPreferences $clientA

    Assert-Preferences `
        $actual `
        $defaults `
        "Reset preferences persisted successfully"

    # Verify reset is repeatable
    $repeated = Invoke-TestApi `
        $clientA POST "$preferencePath/reset" 200 `
        "Repeat preference reset safely"

    Assert-Preferences `
        $repeated.data.preferences `
        $defaults `
        "Repeated reset preserved default values"

    # Verify reset did not affect a separate account
    $accountB = Get-TestPreferences $clientB

    Assert-Preferences `
        $accountB `
        $accountBAfter `
        "Preference reset did not affect another account"
}
finally {
    # Restore original editable preferences
    foreach ($entry in @(
        @{
            Client = $clientA
            Original = $originalA
            Modified = $modifiedA
        },
        @{
            Client = $clientB
            Original = $originalB
            Modified = $modifiedB
        }
    )) {
        if (
            $entry.Modified -and
            $null -ne $entry.Original
        ) {
            try {
                $restoreBody = Get-EditablePreferences $entry.Original

                $restored = Invoke-TestApi `
                    $entry.Client PATCH $preferencePath 200 `
                    "Restore original test account preferences" `
                    $restoreBody

                Assert-Preferences `
                    $restored.data.preferences `
                    $entry.Original `
                    "Original preference values restored"
            }
            catch {
                $cleanupFailed = $true

                Write-Warning "Could not restore original test preferences"
            }
        }
    }

    # Revoke temporary login sessions
    foreach ($client in @($clientA, $clientB, $clientC)) {
        if ($client.Token) {
            try {
                $null = Invoke-TestApi `
                    $client POST "/logout" 200 `
                    "Logout temporary test session" (Get-LogoutBody $client.Token)
            }
            catch {
                $cleanupFailed = $true

                Write-Warning "Could not revoke a temporary test session"
            }

            $client.Token = $null
            $client.UserId = $null
        }
    }

    $passwordA = $null
    $passwordB = $null
    $passwordC = $null

    $secureA.Dispose()
    $secureB.Dispose()
    $secureC.Dispose()
}

if ($cleanupFailed) {
    throw "API checks passed but test cleanup requires attention"
}

Write-Host "`nALL NOTIFICATION PREFERENCE API TESTS PASSED" -ForegroundColor Green
