# A game made with Godot 4 and YanOS Studio

This folder is a Godot 4 project (GDScript). It started from the YanOS Studio template: an isometric 3D action game
for phones — tap to walk, tap an enemy to attack, enemies come in waves, loot, a HUD.

## How the work is split

- **Code** — you (the agent) write GDScript in `scripts/`. Build scenes in code or in `.tscn` files; keep scripts
  small and typed (`var x := 1.0`, `func f(a: int) -> void`).
- **Art, sounds, music, speech** — the `yanos-studio` MCP tools. Pictures are drawn by the person's own Gemini /
  ChatGPT through their browser extension, so ask for what you need and wait for it:
  1. `studio_status` — see projects and whether the extension is online.
  2. `studio_project` — one project per game, with a clear art style (it goes into every prompt).
  3. `studio_generate_image` — `template` + `subject` (sprite, texture, item, skill, concept, turnaround…), a `name`
     that the game will look for (`ground`, `hero`, `enemy`, `coin`, `rock`…).
  4. `studio_sfx`, `studio_music` (preset or your own song JSON), `studio_tts` for voices.
  5. `studio_download` with `dest: "assets/yanos/<project>"` — the files land where `YanAssets` finds them.
  6. `studio_set_status ok` for what you keep; `studio_log` to note decisions.
- **3D models** — make a `turnaround` sheet, turn it into a `.glb` (TRELLIS, or model it in Blender through the
  Blender MCP), rig and animate humanoids with Mixamo, then `studio_upload` the `.glb` and download it into the game.
  `YanAssets.model(["hero"])` loads `hero.glb`; animations whose names contain idle / run / attack / hit / death play
  with blending.
- **Builds** — `.github/workflows/android.yml` makes a debug APK on every push (Artifacts → game-apk). Locally:
  Godot → Project → Export → Android (needs JDK 17 and the Android SDK, see `studio_doctor`).

## Names the template looks for

`ground` / `floor` / `texture` (tiled ground), `hero` / `player`, `enemy` / `monster` / `skeleton`, `rock` / `pillar` /
`tree` (props), `coin` / `gold` (loot), `music` / `theme`, `sfx-slash`, `sfx-hit`, `sfx-pickup`. Anything missing falls
back to simple shapes, so the game always runs.

## Quality bar

Smooth 60 fps on a mid-range phone (Mobile renderer, few dynamic lights, baked or simple shadows), touch-first
controls, readable at arm's length, every asset in one art style. Test on a real phone with each APK.
