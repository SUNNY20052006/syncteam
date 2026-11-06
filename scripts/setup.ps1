. "$PSScriptRoot/env.ps1"
if (-not $NodeDirectory) {
  $manifest = Invoke-RestMethod 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt'
  $line = ($manifest -split "`n" | Where-Object { $_ -match ' node-v22\.[\d.]+-win-x64.zip\s*$' } | Select-Object -First 1).Trim() -split '\s+'
  $archive = Join-Path $ProjectRoot ('.tools/' + $line[1])
  Invoke-WebRequest ('https://nodejs.org/dist/latest-v22.x/' + $line[1]) -OutFile $archive
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $line[0]) { throw 'Node checksum mismatch' }
  Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $ProjectRoot '.tools') -Force
  . "$PSScriptRoot/env.ps1"
}
if (-not (Test-Path -LiteralPath '.env')) {
  $bytes = New-Object byte[] 48
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $generator.GetBytes($bytes)
  $generator.Dispose()
  (Get-Content -LiteralPath '.env.example' -Raw).Replace('replace-this-with-at-least-32-random-characters', [Convert]::ToBase64String($bytes)) | Set-Content -LiteralPath '.env'
}
& npm.cmd install
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
Write-Host 'Setup complete. Run .\scripts\dev.ps1 to start SyncTeam.'
