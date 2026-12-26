# YanOS design system

One calm system for the launcher, the admin and every project. It is plain HTML + CSS classes (`/_yanos/tg.css`)
and a few helpers (`/_yanos/tg.js` → `window.YanUI`, launcher-only `kit.js` → `Yan.ui`). No frameworks, no build step.
If you are an AI agent adding a screen: copy an existing app module (`core/yanos_core/web/launcher/apps/*.js`) and
use only the pieces below — the result will look and behave like the rest of YanOS.

## Principles

- **Calm and serious.** Neutral surfaces, one accent colour, 1px borders instead of shadows, no gradients or blur
  on content, no emoji in the interface (use glyphs from `kit.js`).
- **Fast.** Pages swap instantly (old page stays until the new one is ready), no page animations; motion only for
  sheets, menus and the player. Never re-render a page on a timer unless the data really changes.
- **One look on phone and computer.** Phones: bottom bar + sheets. Computers (≥ 900 px): sidebar, wider content,
  two-column layouts (`.wide-grid`), dialogs as centred modals. The same markup serves both.
- **Four languages.** Every visible string is a key in `strings_src.py` (en, pl, ru, uk); `T("key")` in JS.

## Tokens (CSS variables)

| Token | Use |
|---|---|
| `--bg` | page background |
| `--surface`, `--surface-2`, `--surface-3` | cards / inputs, chips, pressed / deeper |
| `--border`, `--border-strong` | 1px separators, outlines |
| `--text`, `--text-2`, `--text-3` | primary, secondary, hints |
| `--accent` (+ `--accent-soft`) | the one accent (user-selectable) |
| `--green`, `--orange`, `--red`, `--purple`, `--teal`, `--pink` | status / categories only |
| `--r`, `--r-lg`, `--r-xl` | radii 12 / 16 / 22 |
| `--pad` | 16px horizontal padding |

Dark mode is `html.dark` (auto from Telegram or the system, or forced with `YanUI.setTheme("light"|"dark"|"auto")`).

## Building blocks

```html
<div class="page">
  <!-- Yan.bar(title, {back, subtitle, actions}) -->
  <div class="chips"> <button class="chip-btn on">All</button> … </div>
  <div class="section">
    <div class="section-title">Title</div>              <!-- or K.sectionHead(title, actionHtml) -->
    <div class="row tappable with-icon">…</div>          <!-- Yan.row({icon, av, name, sub, value, attrs}) -->
  </div>
  <div class="cards cols2"> stat cards </div>          <!-- K.statCards([{k, v, unit, d, meter}], "cols2") -->
  <button class="fab"><svg/>Add</button>
</div>
```

- Lists: `.section` > `.row` (`.with-icon` / `.with-avatar`, `.tappable`, `.danger`, `.done`).
- Empty states: `K.emptyState({icon, title, text, action})` — always explain what to do next.
- Buttons: `.btn` (primary), `.btn.secondary`, `.btn.flat`, `.mini-btn` (inside section titles), `.fab` (main action).
- Inputs: `.field` with `<span>` label; `.field-row` puts two fields side by side; `.searchbar`; `.quick-add`.
- Choices: `K.segmented(name, [[value, label]], current)` → buttons with `data-seg` / `data-val`; `.chips` > `.chip-btn`.
- Charts: `K.ring`, `K.donut`, `K.bars`, `K.line`, `K.hbars`; colours from `K.COLORS`.
- Dialogs (sheets on phones, modals on computers): `Yan.form(title, fields, values)`, `Yan.confirmDialog`,
  `Yan.actionSheet(title, items)`, `Yan.menu(anchor, items)`, `Yan.sheet(html, {onOpen})` for custom content.
- Feedback: `Yan.snackbar(text)`, `Yan.haptic("light" | "ok" | "select" | "error")`.

## App module contract

```js
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const db = Y.docs("myapp", "items");                 // per-user JSON documents (server: DOC_APPS in launcher.py)
  async function render(root, ctx) {                   // ctx = {id, title, args, app}
    const items = await db.list();
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)} … </div>`;
    root.onclick = async (e) => { … Y.refresh(); };   // re-draw keeps the scroll position
  }
  Y.apps.myapp = { render, quick: async () => {/* optional: home widget "+" */} };
})();
```

Register a built-in app in `apps.py` (`BUILTIN`), add `"myapp"` to `DOC_APPS`, strings `app.myapp.title/desc/about`,
an icon in `launcher/icons.js` (Fluent-style, 48×48) and a glyph `t_myapp` in `kit.js` for the bottom bar.
