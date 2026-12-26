// Exports the YanOS app icons (core/yanos_core/web/launcher/icons.js) as SVG files for the Android client, so the
// app shows exactly the same drawings as the web launcher. Run after changing icons.js (AGENTS.md §3):
//   node tools/android/export-icons.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const src = fs.readFileSync(path.join(root, "core/yanos_core/web/launcher/icons.js"), "utf8");
const window = {};
new Function("window", src)(window);
const out = path.join(root, "clients/android/app/src/main/assets/icons");
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.endsWith(".svg")) fs.unlinkSync(path.join(out, f));
const ids = [...src.matchAll(/^\s{4}([a-z0-9_]+): '/gm)].map((m) => m[1]);
let n = 0;
for (const id of new Set(ids)) {
  if (!window.YanIcons.has(id)) continue;
  const svg = window.YanIcons.svg(id).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" ');
  fs.writeFileSync(path.join(out, `${id}.svg`), svg);
  n++;
}
console.log(`${n} icons -> ${path.relative(root, out)}`);
