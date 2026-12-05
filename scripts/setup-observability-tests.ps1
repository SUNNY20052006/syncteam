. "$PSScriptRoot/env.ps1"
$packages = @(
  @{ Name='prometheus'; Url='https://github.com/prometheus/prometheus/releases/download/v3.16.0/prometheus-3.16.0.windows-amd64.zip'; Hash='89c03c2f24400fb58668440b6d7226f68564acda27d657e77acfbda42be32cb3'; Kind='zip' },
  @{ Name='alertmanager'; Url='https://github.com/prometheus/alertmanager/releases/download/v0.35.0/alertmanager-0.35.0.windows-amd64.zip'; Hash='cdf8cd664889bf3f27771881e10814f3d5916310aba90717b4424deb358b0fa3'; Kind='zip' },
  @{ Name='grafana'; Url='https://dl.grafana.com/grafana/release/13.3.1/grafana_13.3.1_42849527790_windows_amd64.tar.gz'; Hash='cb78dceb990948fe7f1a189a0737fa7f6cf212076fc139a57d48cbc45dc0393f'; Kind='tar' }
)
New-Item -ItemType Directory -Force .cache/downloads,.tools/observability | Out-Null
foreach ($package in $packages) {
  $destination = Join-Path $ProjectRoot ".tools/observability/$($package.Name)"
  if (Test-Path -LiteralPath (Join-Path $destination '.verified')) { continue }
  $archive = Join-Path $ProjectRoot ".cache/downloads/$($package.Name)-$($package.Hash).$($package.Kind)"
  if (-not (Test-Path -LiteralPath $archive)) { Invoke-WebRequest -Uri $package.Url -OutFile $archive }
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $package.Hash) { throw "Checksum mismatch for $($package.Name)" }
  $members = & tar.exe -tf $archive
  foreach ($member in $members) {
    if ($member -match '(^[/\\]|(^|[/\\])\.\.([/\\]|$)|:)') { throw 'Archive member escapes the workspace' }
  }
  New-Item -ItemType Directory -Force $destination | Out-Null
  & tar.exe -xf $archive -C $destination --strip-components 1
  if ($LASTEXITCODE -ne 0) { throw "Extraction failed for $($package.Name)" }
  Set-Content -LiteralPath (Join-Path $destination '.verified') -Value $package.Hash
  Write-Output "Verified and extracted $($package.Name) inside the workspace"
}
