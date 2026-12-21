$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
if ([System.IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\') -ne 'D:\SyncTeam') { throw 'This project is restricted to D:\SyncTeam.' }
Set-Location -LiteralPath $ProjectRoot
foreach ($dir in '.tools','.cache/npm','.tmp','.data/mongo','.cache/mongodb/verified','.cache/playwright') { New-Item -ItemType Directory -Force -Path (Join-Path $ProjectRoot $dir) | Out-Null }
$env:TEMP = Join-Path $ProjectRoot '.tmp'
$env:TMP = $env:TEMP
$env:npm_config_cache = Join-Path $ProjectRoot '.cache/npm'
$env:npm_config_prefix = Join-Path $ProjectRoot '.tools/npm'
$env:npm_config_userconfig = Join-Path $ProjectRoot '.npmrc'
$env:npm_config_globalconfig = Join-Path $ProjectRoot '.tools/npm-globalrc'
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $ProjectRoot '.cache/playwright'
$env:MONGOMS_DOWNLOAD_DIR = Join-Path $ProjectRoot '.cache/mongodb/verified'
$env:MONGOMS_PREFER_GLOBAL_PATH = 'false'
$env:MONGOMS_DISABLE_POSTINSTALL = '1'
$NodeDirectory = Get-ChildItem -LiteralPath (Join-Path $ProjectRoot '.tools') -Directory -Filter 'node-v22*-win-x64' | Sort-Object Name -Descending | Select-Object -First 1
if ($NodeDirectory) { $env:PATH = $NodeDirectory.FullName + ';' + $env:PATH }
