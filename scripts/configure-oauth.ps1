param([Parameter(Mandatory=$true)][ValidateSet('google','github')][string]$Provider)
. "$PSScriptRoot/env.ps1"
& node.exe scripts/configure-oauth.mjs --status
$oauthClientId = Read-Host "$Provider OAuth client ID"
$oauthSecret = Read-Host "$Provider OAuth client secret (hidden)" -AsSecureString
$oauthPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($oauthSecret)
try {
  $oauthPlaintext = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($oauthPointer)
  @{ provider = $Provider.ToLowerInvariant(); clientId = $oauthClientId.Trim(); clientSecret = $oauthPlaintext.Trim() } | ConvertTo-Json -Compress | & node.exe scripts/configure-oauth.mjs
  if ($LASTEXITCODE -ne 0) { throw 'OAuth configuration was not saved.' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($oauthPointer)
  $oauthPlaintext = $null
  $oauthSecret.Dispose()
}
