. "$PSScriptRoot/env.ps1"
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
$env:PREVIEW='1'
& node.exe scripts/local-dev.mjs
exit $LASTEXITCODE
