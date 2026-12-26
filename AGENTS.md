# Rules for everyone who changes YanOS — people and AI agents

Read this first. It applies to Claude Code, Codex, Kimi, Cursor, Gemini or any other agent, and to the people
running them. The owner does not review every change, so these rules are what keeps YanOS working.

Deeper context: `ARCHITECTURE.md` (how it is built), `DESIGN.md` (how the web UI looks), `APPS.md` (apps and SDK),

## 1. How changes reach the server

- `main` is live. Every push to `main` runs the tests on GitHub; if they pass, a release tag is made and the
  Raspberry Pi installs it within ~2 minutes (and rolls back by itself if health checks fail).
- **Never push straight to `main`.** Work in a branch named `<you>/<topic>` (`alex/studio-canvas`,
  `sam/jobs-olx`), open a pull request, wait for the green checks, then merge. Small PRs, one topic each.
- **Never force-push `main`**, never rewrite its history, never delete tags `r*`.
- Before you push, run what CI runs:
  ```
  python -m pytest                                   # core, deploy and projects
  cd clients/android && ./gradlew :app:assembleDebug  # if you touched the client or the API it uses
  ```

## 2. The Raspberry Pi is small — build elsewhere

- The Pi has a few GB of RAM and an SD card. **Nothing is ever built on the Pi**: no Gradle, no npm builds,
  no Docker images, no model downloads. Build on your machine or in GitHub Actions; ship the result.
- A project process must declare `memory_max` / `cpu_quota` in its `yanos.toml` and stay inside it.
- No new Python dependencies in `core/requirements.txt` without a strong reason (wheels only, small).
- Long jobs (scraping, AI calls, rendering) run on a schedule or a queue with limits, never in a request handler.

## 3. The native Android client must follow every change

`clients/android/` is the official YanOS app for Android (Kotlin, Jetpack Compose, Material 3). The owner uses
it daily, including its admin. **A change on the server is not finished until the client follows it:**

1. **New feature or app that people use** → add its native screen in the client, or at least an entry that opens
   it (`WebAppActivity`), in the same PR or a follow-up PR the same day.
2. **Changed API** (`/api/...` of the launcher or the admin) → keep it backward compatible (add fields, do not
   rename or remove them). If you must break it, update the client in the same PR.
3. **Every client change raises the version** in `clients/android/app/build.gradle.kts`:
   `versionCode` +1 (always), `versionName` (semver). The update server refuses a build whose versionCode is
   not higher than the current one.
4. **Write what changed** at the top of `clients/android/CHANGELOG.md` (Russian, short, for the owner). The
   release job uses that entry as the release notes the owner sees in Telegram and in the app.
5. The client is built and published by GitHub Actions (`.github/workflows/android-client.yml`) when a change to
   `clients/android/` lands on `main`. You can also publish from your machine with
   `tools/android/publish-client.sh` if the owner gave you the upload token. Never on the Pi.

6. Changed app icons in `core/yanos_core/web/launcher/icons.js` → run `node tools/android/export-icons.js` so the
   client shows the same drawings. A new app that people use often → add it to `NATIVE` in
   `clients/android/.../ui/App.kt` with its native screen (side menu + apps grid).
7. Release notes in `CHANGELOG.md` have `### ru`, `### en`, `### pl`, `### uk` parts; the app shows the phone's language.

Style of the client: Material 3 / Material You as on current Pixel phones — dynamic colour, large rounded
shapes, `LargeTopAppBar`, `NavigationBar`, pull-to-refresh, real native lists. No web pages dressed as screens
for things people use often.

## 4. Secrets

- Never commit keys, tokens, passwords, keystores, `.env` files, cookies or session dumps. Signing keys live in
  `~/.android-keys/` on the owner's machine and in GitHub secrets.
- Do not print tokens in logs, test output or PR descriptions.
- Code that calls outside services takes credentials from the YanOS secrets store (`deploy/pi/yanos-set-secret`),
  never from the repository.

## 5. Areas — stay in yours

| Area | Who | Where |
|---|---|---|
| Core, launcher, admin, deploy | owner (Yan) | `core/`, `deploy/`, `site/` |
| Android client | everyone keeps it in sync (§3) | `clients/android/` |

Changing someone else's area or the core: keep it minimal, add tests, explain it in the PR. Touching
`deploy/pi/` (root scripts on the Pi) needs the owner's explicit OK — those are not applied automatically.

## 6. Quality bar

- Tests for new server code (`core/tests/`, `projects/<name>/tests/`). Do not delete or weaken existing tests to
  make CI green.
- Four languages for visible web strings (en, pl, ru, uk — see `DESIGN.md`); the client has en + ru.
- Keep commits readable: what and why in the message. One logical change per commit.
- If you are unsure whether something is safe for the live server, do not merge it — open the PR as a draft and
  describe the doubt.
