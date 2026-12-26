# YanOS Studio kit for Windows (PowerShell):
#   irm __YANOS_ORIGIN__/studio-kit/install.ps1 | iex
# Installs the yanos-studio MCP server into %USERPROFILE%\.yanos-studio, asks for the agent key (Studio → Connections →
# Agent key), connects it to Claude Code and offers Godot and Blender through winget. Run again to update.
$ErrorActionPreference = "Stop"
$Origin = if ($env:YANOS_URL) { $env:YANOS_URL } else { "__YANOS_ORIGIN__" }
$Dir = Join-Path $env:USERPROFILE ".yanos-studio"
function Say($t) { Write-Host "▸ $t" -ForegroundColor DarkYellow }
function Have($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Ask($q) { (Read-Host "$q [y/N]") -match '^[YyДд]' }

Say "YanOS Studio kit → $Dir (from $Origin)"
if (-not (Have node)) { Say "Installing Node.js"; winget install -e --id OpenJS.NodeJS.LTS; $env:Path += ";$env:ProgramFiles\nodejs" }

$tmp = Join-Path $env:TEMP ("yanos-kit-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
Invoke-WebRequest "$Origin/studio-kit/kit.zip" -OutFile "$tmp\kit.zip"
Expand-Archive "$tmp\kit.zip" -DestinationPath $tmp
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
Copy-Item -Recurse -Force "$tmp\studio-kit\*" $Dir
Remove-Item -Recurse -Force $tmp

$cfg = Join-Path $Dir "config.json"
$token = $env:YANOS_STUDIO_TOKEN
if (-not $token -and (Test-Path $cfg)) { $token = (Get-Content $cfg | ConvertFrom-Json).token }
if (-not $token) {
  Write-Host "`nIn YanOS open Studio → Connections → «Agent key», copy the key (ys_…) and paste it here."
  $sec = Read-Host "Agent key" -AsSecureString
  $token = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}
if (-not $token.StartsWith("ys_")) { throw "That does not look like a key (it starts with ys_)" }
@{ url = $Origin; token = $token } | ConvertTo-Json | Set-Content -Encoding UTF8 $cfg
node "$Dir\mcp\server.mjs" studio_status | Out-Null; Say "Connected to YanOS"

if (Have claude) {
  claude mcp remove yanos-studio --scope user 2>$null
  claude mcp add yanos-studio --scope user -- node "$Dir\mcp\server.mjs"; Say "Claude Code: the yanos-studio tools are on"
} else { Write-Host "Claude Code is not installed. Later: npm install -g @anthropic-ai/claude-code; claude mcp add yanos-studio --scope user -- node $Dir\mcp\server.mjs" }

if (-not (Have godot) -and (Ask "Install Godot 4 (the game engine)?")) { winget install -e --id GodotEngine.GodotEngine }
if (-not (Test-Path "C:\Program Files\Blender Foundation") -and (Ask "Install Blender (3D models and animation)?")) { winget install -e --id BlenderFoundation.Blender }
if (-not (Have java) -and (Ask "Install JDK 17 and Android Studio (APK builds on this PC)?")) { winget install -e --id EclipseAdoptium.Temurin.17.JDK; winget install -e --id Google.AndroidStudio }
if (-not (Test-Path "$Dir\mcp\node_modules\kokoro-js") -and (Ask "Install Kokoro speech (English voices)?")) { Push-Location "$Dir\mcp"; npm i --silent kokoro-js; Pop-Location }

Say "Done."
node "$Dir\mcp\server.mjs" studio_doctor
Write-Host "`nStart a game: copy $Dir\godot-template to a new folder, open it in a terminal and run: claude"
