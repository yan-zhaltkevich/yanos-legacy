# Contributing

YanOS (legacy) is no longer developed by its author, but pull requests are welcome: fixes, ports of new apps, better
docs, translations. If you build something on top of it, opening an issue to tell about it is welcome too.

## How to send a change

1. Fork, make a branch, keep the change small and about one thing.
2. Run the tests before you push:
   ```bash
   cd core && python -m pytest
   ```
   If you touched the Android client: `cd clients/android && ./gradlew :app:assembleDebug`.
3. Open a pull request that says what changed and why, and how you checked it.

New server code comes with tests. User-facing text goes through `core/yanos_core/strings_src.py` in all four
languages (English, Polish, Russian, Ukrainian); run `python -m yanos_core.strings_src` after editing it.

## Working with an AI agent

The repository was built mostly by AI coding agents, and the rules they followed are in [AGENTS.md](AGENTS.md):
how changes reach the server, what never runs on the Pi, secrets, the quality bar. They apply to people too.

## Licence

By contributing you agree that your contribution is released under the [MIT License](LICENSE).
