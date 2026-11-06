# Scope Git/GitHub tooling, configuration, credentials and temporary files to this workspace.
. "$PSScriptRoot\env.ps1"
$GitHubToolRoot = Join-Path $ProjectRoot '.tools\github'
$GitHubCommand = Get-ChildItem -LiteralPath (Join-Path $GitHubToolRoot 'gh') -Filter gh.exe -File -Recurse | Select-Object -First 1
$GitCommandPath = Join-Path $GitHubToolRoot 'git\cmd'
if (-not $GitHubCommand -or -not (Test-Path -LiteralPath (Join-Path $GitCommandPath 'git.exe'))) { throw 'Workspace Git/GitHub tools are not installed in .tools\github.' }
foreach ($GitConfigDirectory in '.cache\git', '.cache\git\templates', '.cache\github-cli', '.cache\config') {
    New-Item -ItemType Directory -Force -Path (Join-Path $ProjectRoot $GitConfigDirectory) | Out-Null
}
$env:GH_CONFIG_DIR = Join-Path $ProjectRoot '.cache\github-cli'
$env:XDG_CONFIG_HOME = Join-Path $ProjectRoot '.cache\config'
$env:GH_NO_UPDATE_NOTIFIER = '1'
$env:GH_NO_EXTENSION_UPDATE_NOTIFIER = '1'
$env:GIT_CONFIG_NOSYSTEM = '1'
$env:GIT_CONFIG_GLOBAL = Join-Path $ProjectRoot '.cache\git\config'
$env:GIT_TEMPLATE_DIR = Join-Path $ProjectRoot '.cache\git\templates'
$env:GIT_TERMINAL_PROMPT = '0'
$env:PATH = "$GitCommandPath;$($GitHubCommand.DirectoryName);$env:PATH"
