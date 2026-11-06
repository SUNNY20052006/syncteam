. "$PSScriptRoot/env.ps1"
if (-not $NodeDirectory) { throw 'Run scripts/setup.ps1 first.' }
& node.exe scripts/local-dev.mjs
exit $LASTEXITCODE
