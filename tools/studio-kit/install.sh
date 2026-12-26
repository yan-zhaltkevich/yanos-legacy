#!/usr/bin/env bash
# YanOS Studio kit for a computer (macOS / Linux):
#   bash <(curl -fsSL __YANOS_ORIGIN__/studio-kit/install.sh)
# Installs the yanos-studio MCP server into ~/.yanos-studio, asks for the agent key (Studio → Connections → Agent key),
# connects it to Claude Code, and offers the game tools (Godot, Blender, speech). Nothing here needs sudo except what
# your package manager asks for. Run it again any time to update.
set -euo pipefail
ORIGIN="${YANOS_URL:-__YANOS_ORIGIN__}"
HOME_DIR="$HOME/.yanos-studio"
TOKEN="${YANOS_STUDIO_TOKEN:-}"
FULL=""
for a in "$@"; do case "$a" in --token=*) TOKEN="${a#--token=}";; --full) FULL=1;; esac; done

say() { printf '\033[1;38;5;208m▸\033[0m %s\n' "$*"; }
ask() { local q="$1" d="${2:-n}" r; if [ -n "$FULL" ]; then return 0; fi; read -r -p "$q [y/N] " r </dev/tty || r=""; [[ "$r" =~ ^[YyДд] ]]; }
have() { command -v "$1" >/dev/null 2>&1; }

say "YanOS Studio kit → $HOME_DIR (from $ORIGIN)"
if ! have node || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  if have brew; then say "Installing Node.js"; brew install node; else echo "Node.js 18+ is needed: https://nodejs.org" >&2; exit 1; fi
fi

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$ORIGIN/studio-kit/kit.zip" -o "$tmp/kit.zip"
(cd "$tmp" && unzip -q kit.zip)
mkdir -p "$HOME_DIR"
cp -R "$tmp/studio-kit/." "$HOME_DIR/"
chmod +x "$HOME_DIR/mcp/server.mjs" 2>/dev/null || true

if [ -z "$TOKEN" ] && [ -f "$HOME_DIR/config.json" ]; then TOKEN="$(node -p 'require(process.argv[1]).token||""' "$HOME_DIR/config.json" 2>/dev/null || true)"; fi
if [ -z "$TOKEN" ]; then
  echo; echo "In YanOS open Studio → Connections → «Agent key», copy the key (ys_…) and paste it here."
  read -r -s -p "Agent key: " TOKEN </dev/tty; echo
fi
case "$TOKEN" in ys_*) ;; *) echo "That does not look like a key (it starts with ys_)" >&2; exit 1;; esac
umask 077
printf '{"url": "%s", "token": "%s"}\n' "$ORIGIN" "$TOKEN" > "$HOME_DIR/config.json"
say "Checking the connection"
node "$HOME_DIR/mcp/server.mjs" studio_status >/dev/null && say "Connected to YanOS"

if have claude; then
  claude mcp remove yanos-studio --scope user >/dev/null 2>&1 || true
  claude mcp add yanos-studio --scope user -- node "$HOME_DIR/mcp/server.mjs" && say "Claude Code: the yanos-studio tools are on"
else
  echo "Claude Code is not installed. Later: npm install -g @anthropic-ai/claude-code && claude mcp add yanos-studio --scope user -- node $HOME_DIR/mcp/server.mjs"
fi

if [ "$(uname)" = "Darwin" ] && have brew; then
  have godot || [ -d /Applications/Godot.app ] || { ask "Install Godot 4 (the game engine)?" && brew install --cask godot; } || true
  have blender || [ -d /Applications/Blender.app ] || { ask "Install Blender (3D models and animation)?" && brew install --cask blender; } || true
  have java || { ask "Install JDK 17 and Android command-line tools (APK builds on this Mac)?" && brew install openjdk@17 && brew install --cask android-commandlinetools; } || true
  have uvx || { ask "Install uv (needed for Blender MCP)?" && brew install uv; } || true
elif have flatpak; then
  have godot || { ask "Install Godot 4 with flatpak?" && flatpak install -y flathub org.godotengine.Godot; } || true
fi
if have uvx && have claude && ! claude mcp list 2>/dev/null | grep -q '^blender'; then
  ask "Connect Blender MCP to Claude (Claude drives Blender)?" && claude mcp add blender --scope user -- uvx blender-mcp || true
fi
[ -d "$HOME_DIR/mcp/node_modules/kokoro-js" ] || { ask "Install Kokoro speech (English voices, ~90 MB on first use)?" && (cd "$HOME_DIR/mcp" && npm i --silent kokoro-js); } || true
have piper || { have pip3 && ask "Install Piper speech (Russian / Polish / Ukrainian voices)?" && pip3 install --user piper-tts; } || true

echo
say "Done. What this computer has:"
node "$HOME_DIR/mcp/server.mjs" studio_doctor | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const h=JSON.parse(s).have;for(const[k,v]of Object.entries(h))console.log(`  ${v?"✓":"·"} ${k}`)})'
echo
echo "Start a game:  cp -R $HOME_DIR/godot-template ~/Games/MyGame && cd ~/Games/MyGame && claude"
echo "Then tell Claude what you want; it has the yanos-studio tools (art from your Gemini / ChatGPT, sounds, music, speech, sync into the game)."
