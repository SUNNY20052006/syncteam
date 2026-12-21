param([string]$SenderEmail = 'snehadrinandi2006@gmail.com')
. "$PSScriptRoot/env.ps1"
Write-Host 'Enter the Atlas SRV connection URI with /syncteam as the database and the verified Brevo sender. Do not paste secrets into chat.'
$renderMongoSecret = Read-Host 'Atlas connection URI (hidden)' -AsSecureString
$renderBrevoSecret = Read-Host 'Brevo API key (hidden; not an SMTP key)' -AsSecureString
$renderMongoPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($renderMongoSecret)
$renderBrevoPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($renderBrevoSecret)
try {
    $renderInput = @{ mongoUri = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($renderMongoPointer); brevoKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($renderBrevoPointer); sender = $SenderEmail }
    $renderInput | ConvertTo-Json -Compress | & node.exe scripts/configure-render.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Render setup did not complete. Check the reported configuration or Brevo activation issue.' }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($renderMongoPointer)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($renderBrevoPointer)
    $renderInput = $null
    $renderMongoSecret.Dispose()
    $renderBrevoSecret.Dispose()
}
