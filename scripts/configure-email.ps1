param([string]$SenderEmail = '')
. "$PSScriptRoot/env.ps1"
if (-not $SenderEmail) { $SenderEmail = ([string](& node.exe scripts/configure-email.mjs --sender)).Trim() }
if (-not $SenderEmail) { $SenderEmail = Read-Host 'Gmail sender address' }
Write-Host 'Create an app password for SyncTeam in this Google account. Use the app password, not your regular password.'
$emailSecret = Read-Host 'Gmail app password (hidden)' -AsSecureString
$emailPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($emailSecret)
try {
  $emailPlaintext = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($emailPointer)
  @{ sender = $SenderEmail; password = $emailPlaintext } | ConvertTo-Json -Compress | & node.exe scripts/configure-email.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Email configuration was not saved.' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($emailPointer)
  $emailPlaintext = $null
  $emailSecret.Dispose()
}
& node.exe scripts/configure-email.mjs --verify
if ($LASTEXITCODE -ne 0) { throw 'The saved SMTP configuration could not authenticate. Check the app password.' }
Write-Host 'SMTP authentication passed. Restart SyncTeam to use the saved settings.'
