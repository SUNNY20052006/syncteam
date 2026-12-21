$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -eq 'true') {
  $env:TEMP = Join-Path $PWD '.tmp'
  $env:TMP = $env:TEMP
  $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD '.cache/playwright'
  $env:MONGOMS_DOWNLOAD_DIR = Join-Path $PWD '.cache/mongodb/verified'
  foreach ($directory in '.tmp', '.tools', '.cache/playwright', '.cache/mongodb/verified') {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
  }
} else { . "$PSScriptRoot/env.ps1" }

$artifacts = @(
  @{
    Url = 'https://nginx.org/download/nginx-1.30.6.zip'
    Archive = '.tools/nginx-test.zip'
    Directory = '.tools/nginx-test'
    Hash = 'c6ee35edb0a861063323f709192ae50d1eefaf2ea7d00678bd2b22d8542dc61e'
  },
  @{
    Url = 'https://github.com/redis-windows/redis-windows/releases/download/8.10.3/Redis-8.10.3-Windows-x64-msys2.zip'
    Archive = '.tools/redis-test.zip'
    Directory = '.tools/redis-test'
    Hash = 'af16df340525b431e9ec8dabfd625d5e7a233f82805b5418819904ea909c447f'
  },
  @{
    Url = 'https://github.com/caddyserver/caddy/releases/download/v2.10.2/caddy_2.10.2_windows_amd64.zip'
    Archive = '.tools/caddy-test.zip'
    Directory = '.tools/caddy-test'
    Hash = '9fd1ef9be5d9b05852b66ccc25f96f23d8651bcab20779861a745bdffa273722'
  }
)
foreach ($artifact in $artifacts) {
  if (!(Test-Path -LiteralPath $artifact.Archive)) {
    Invoke-WebRequest -Uri $artifact.Url -OutFile $artifact.Archive
  }
  if ((Get-FileHash -LiteralPath $artifact.Archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $artifact.Hash) {
    throw 'Production test tool checksum mismatch'
  }
  Expand-Archive -LiteralPath $artifact.Archive -DestinationPath $artifact.Directory -Force
}
Write-Output 'Verified production test tools inside the project.'
