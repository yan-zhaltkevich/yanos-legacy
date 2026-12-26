# YanOS Studio kit — making games on your computer with YanOS and an AI agent

**One line installs everything** (macOS / Linux):

```bash
bash <(curl -fsSL https://<your YanOS address>/studio-kit/install.sh)
```

Windows (PowerShell): `irm https://<your YanOS address>/studio-kit/install.ps1 | iex`

The exact command with your address is in YanOS → Studio → Connections. The installer asks for the **agent key**
(made on the same page), connects the `yanos-studio` tools to Claude Code and offers Godot, Blender, speech models.

## The parts

| Part | Where | What it does |
|---|---|---|
| Studio page | YanOS | Projects, art style, assets with status, composer, 3D and animation preview, jobs, log |
| YanOS Studio extension | Chrome | Your own Gemini / ChatGPT draw: the agent's prompts go in, pictures go into the project; «→ YanOS» on any picture |
| `mcp/server.mjs` | this computer | The agent's tools: projects, generate, download into the game, upload, sounds, music, speech, doctor |
| `godot-template/` | this computer | A Godot 4 starter for an isometric 3D action game on phones, with an APK build on GitHub Actions |
| `toolchain.json` | everywhere | What to install for 3D, music and speech and how it fits (agents read it with `studio_doctor`) |

## Using the tools without MCP

Any agent or script can call the same tools:

```bash
node ~/.yanos-studio/mcp/server.mjs help
node ~/.yanos-studio/mcp/server.mjs studio_generate_image '{"project":"Dungeon","template":"item","subject":"a rusty iron sword","name":"sword"}'
```

## Start a game

```bash
cp -R ~/.yanos-studio/godot-template ~/Games/Dungeon && cd ~/Games/Dungeon && git init && claude
```

Tell Claude what game you want. `CLAUDE.md` inside the template explains the workflow to it.
