// YanOS Edition: stands in for Puter.js (https://js.puter.com/v2/) in apps made for Puter, so they run inside YanOS.
// The apps' build loads /_yanos/puter.js instead (tools/puter-apps/pack.py rewrites the address). Everything stays in
// YanOS: the person is the YanOS user, puter.kv and puter.fs keep data on the app's own address (/_yanos/app/…,
// staticapps.AppData), files can also go to and come from the person's YanOS Drive (Telegram) through the launcher,
// and the app's texts are shown in the person's language (yanos-i18n/<lang>.json in the app, made by pack.py).
// Puter's cloud services (AI, workers, hosting, peer, e-mail) are not here: those calls fail with "not_available".
(function () {
  "use strict";
  if (window.puter && window.puter.yanos) return;
  const inYanOS = window.parent !== window;
  const cookie = (n) => (document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)")) || [])[1];
  const LANGS = ["en", "pl", "ru", "uk"];
  let lang = (() => {
    const c = cookie("yanos_lang"); if (LANGS.includes(c)) return c;
    const n = (navigator.language || "en").slice(0, 2); return LANGS.includes(n) ? n : "en";
  })();
  const APP = (document.querySelector('meta[name="yanos-app"]') || {}).content || location.hostname.replace(/^play-/, "").split(".")[0];

  // ---- the shim's own words ----------------------------------------------------------------
  const W = {
    open: ["Open", "Otwórz", "Открыть", "Відкрити"], save: ["Save", "Zapisz", "Сохранить", "Зберегти"],
    cancel: ["Cancel", "Anuluj", "Отмена", "Скасувати"], ok: ["OK", "OK", "OK", "OK"],
    computer: ["From this computer", "Z tego komputera", "С компьютера", "З комп'ютера"],
    appfiles: ["Files of this app", "Pliki tej aplikacji", "Файлы этого приложения", "Файли цього застосунку"],
    drive: ["YanOS Drive", "Dysk YanOS", "Диск YanOS", "Диск YanOS"],
    to_app: ["Save in the app", "Zapisz w aplikacji", "Сохранить в приложении", "Зберегти в застосунку"],
    to_drive: ["Save to YanOS Drive", "Zapisz na Dysku YanOS", "Сохранить на Диск YanOS", "Зберегти на Диск YanOS"],
    to_pc: ["Download to the computer", "Pobierz na komputer", "Скачать на компьютер", "Завантажити на комп'ютер"],
    name: ["File name", "Nazwa pliku", "Имя файла", "Назва файлу"], empty: ["Nothing here yet", "Na razie pusto", "Здесь пока пусто", "Тут поки порожньо"],
    up: ["Up", "W górę", "Наверх", "Вгору"], saved_drive: ["Saved to YanOS Drive", "Zapisano na Dysku YanOS", "Сохранено на Диск YanOS", "Збережено на Диск YanOS"],
    drive_big: ["Over 20 MB: kept in the app only", "Ponad 20 MB: zapisano tylko w aplikacji", "Больше 20 МБ: сохранено только в приложении", "Понад 20 МБ: збережено лише в застосунку"],
    no_drive: ["YanOS Drive is not available", "Dysk YanOS jest niedostępny", "Диск YanOS недоступен", "Диск YanOS недоступний"],
    loading: ["Loading…", "Ładowanie…", "Загрузка…", "Завантаження…"],
    na: ["Not available in YanOS Edition", "Niedostępne w YanOS Edition", "Недоступно в YanOS Edition", "Недоступно в YanOS Edition"],
    full: ["The app's storage is full (512 MB). Save big files to YanOS Drive.", "Miejsce aplikacji jest pełne (512 MB). Duże pliki zapisuj na Dysku YanOS.",
      "Место приложения заполнено (512 МБ). Большие файлы сохраняйте на Диск YanOS.", "Місце застосунку заповнене (512 МБ). Великі файли зберігайте на Диск YanOS."],
    choose: ["Choose", "Wybierz", "Выбрать", "Вибрати"],
  };
  const t = (k) => (W[k] || [k])[Math.max(0, LANGS.indexOf(lang))] || W[k][0];

  // ---- the person's own texts are never translated: a task called "Settings" stays "Settings" ----------------
  // Everything the app keeps passes through puter.kv / puter.fs here, and everything typed passes through its fields.
  const userText = new Set();
  function remember(v, depth = 0) {
    if (v == null || depth > 12 || userText.size > 50000) return;
    if (typeof v === "string") { const t = v.trim(); if (t && t.length <= 300) userText.add(t.replace(/\s+/g, " ")); return; }
    if (Array.isArray(v)) { for (const x of v) remember(x, depth + 1); return; }
    if (typeof v === "object") for (const k in v) remember(v[k], depth + 1);
  }
  async function rememberBlob(b) {
    if (!b || b.size > 4 * 1024 * 1024 || !/json|text|^$/.test(b.type || "")) return;
    try { const t = await b.text(); try { remember(JSON.parse(t)); } catch (e) { /* plain text: lines */ t.split(/\r?\n/).slice(0, 5000).forEach((x) => remember(x)); } } catch (e) { /* binary */ }
  }
  addEventListener("change", (e) => { if (e.target && "value" in e.target) remember(e.target.value); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target && "value" in e.target) remember(e.target.value); }, true);

  // ---- talking to YanOS ----------------------------------------------------------------------
  let seq = 0;
  const waiting = {};
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const d = e.data;
    if (!d || d.yanos !== "sdk-reply" || !waiting[d.id]) return;
    const w = waiting[d.id]; delete waiting[d.id];
    d.ok ? w.resolve(d.result) : w.reject(err(d.error || "error"));
  });
  function launcher(method, args, timeout = 30000) {
    if (!inYanOS) return Promise.reject(err("not_in_yanos"));
    return new Promise((resolve, reject) => {
      const id = ++seq; waiting[id] = { resolve, reject };
      window.parent.postMessage({ yanos: "sdk", id, method, args: args || {} }, "*");
      setTimeout(() => { if (waiting[id]) { delete waiting[id]; reject(err("timeout")); } }, timeout);
    });
  }
  function err(code, message, status) {
    const e = new Error(message || (code === "not_available" ? t("na") : code));
    e.code = code; if (status) e.status = status;
    e.error = { code, message: e.message };
    return e;
  }
  async function api(path, opts = {}) {
    const r = await fetch("/_yanos/app/" + path, { credentials: "same-origin", ...opts, headers: { "x-yanos-app": "1", ...(opts.headers || {}) } });
    if (opts.raw && r.ok) return r;
    let body = null;
    try { body = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) {
      const code = (body && body.error) || "http_" + r.status;
      if (code === "storage_limit_reached") toast(t("full"));
      throw err(code, code, r.status);
    }
    return body;
  }
  const q = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => k + "=" + encodeURIComponent(v === true ? 1 : v)).join("&");

  // ---- the person ------------------------------------------------------------------------------
  let meP = null;
  const me = () => meP || (meP = api("me").then((m) => {
    if (LANGS.includes(m.lang) && !cookie("yanos_lang")) setLang(m.lang);
    const username = String(m.name || "user").replace(/[\/\\]/g, "-").trim() || "user";
    return { username, uuid: m.uuid, email_confirmed: true, is_temp: false, requires_email_confirmation: false, taskbar_items: [], referral_code: "", feature_flags: {}, yanos: true };
  }).catch(() => ({ username: "user", uuid: "00000000-0000-4000-8000-000000000000", is_temp: false, email_confirmed: true })));
  let USER = "user";                          // the first part of absolute paths ("/<username>/Documents"), known after me()
  me().then((u) => { USER = u.username; });

  // ---- paths: Puter's "/<user>/…", "~/…", "%appdata%/…" and relative (app data) -> our "/…" ------------------
  const APPDIR = () => `/AppData/${APP}`;
  function vpath(p) {
    p = String(p ?? "").replace(/\\/g, "/");
    if (p.startsWith("%appdata%")) p = APPDIR() + p.slice(9);
    else if (p === "~" || p.startsWith("~/")) p = p.slice(1);
    else if (p.startsWith("/")) {
      const first = p.split("/")[1];
      if (first === USER || first === "user") p = p.slice(first.length + 1);
    } else p = APPDIR() + "/" + p;
    const parts = [];
    for (const s of p.split("/")) { if (!s || s === ".") continue; if (s === "..") parts.pop(); else parts.push(s); }
    return "/" + parts.join("/");
  }
  const outPath = (v) => "/" + USER + (v === "/" ? "" : v);
  const dirOf = (v) => v.slice(0, v.lastIndexOf("/")) || "/";
  const baseOf = (v) => v.slice(v.lastIndexOf("/") + 1);

  class FSItem {
    constructor(s) {
      Object.assign(this, { id: "", uid: "", name: s.name, path: outPath(s.path), is_dir: !!s.is_dir, isDirectory: !!s.is_dir, size: s.size || 0,
        modified: s.modified || 0, created: s.created || s.modified || 0, accessed: s.modified || 0, type: s.type || null, immutable: false, is_shortcut: 0, writable: true });
      this.id = this.uid = "yan:" + s.path;
      this._v = s.path;
    }
    read(o) { return fs.read(this.path, o); }
    write(data, o) { return fs.write(this.path, data, { overwrite: true, ...(o || {}) }); }
    readdir(o) { return fs.readdir(this.path, o); }
    delete(o) { return fs.delete(this.path, o); }
    rename(n) { return fs.rename(this.path, n); }
    move(dest, o) { return fs.move(this.path, dest, o); }
    copy(dest, o) { return fs.copy(this.path, dest, o); }
    getReadURL() { return fs.getReadURL(this.path); }
    get parent() { return outPath(dirOf(this._v)); }
  }
  // a file that came from outside (the computer, YanOS Drive) and could not be kept in the app: still readable
  class LooseItem {
    constructor(blob, name) { Object.assign(this, { id: "", uid: "", name, path: null, is_dir: false, size: blob.size, type: blob.type || null, modified: Date.now() / 1000 }); this._b = blob; }
    async read() { return this._b; }
  }

  const toBlob = (data) => {
    if (data instanceof Blob) return data;
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return new Blob([data]);
    if (typeof data === "string") return new Blob([data], { type: "text/plain" });
    if (data == null) return new Blob([]);
    return new Blob([JSON.stringify(data)], { type: "application/json" });
  };
  const fileUrl = (v, extra = {}) => "/_yanos/app/fs/file?" + q({ p: v, ...extra });

  const fs = {
    async write(path, data, opts = {}) {
      if (typeof path === "object" && path && !(typeof path === "string")) { opts = data || {}; data = path.data ?? path.content; path = path.path ?? path.name; }
      if (path instanceof File && data === undefined) { data = path; path = path.name; }
      const v = vpath(path);
      const blob = toBlob(data);
      if (typeof data === "string" || (data && typeof data === "object" && !(data instanceof Blob) && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer))) remember(typeof data === "string" ? (() => { try { return JSON.parse(data); } catch (e) { return data; } })() : data);
      else if (blob.size < 4 * 1024 * 1024) rememberBlob(blob);
      const s = await api("fs/file?" + q({ p: v, overwrite: opts.overwrite === false ? "0" : "1", dedupe: opts.dedupeName === true, parents: opts.createMissingParents !== false || opts.createParents }),
        { method: "PUT", body: blob, headers: { "content-type": "application/octet-stream" } });
      return new FSItem(s);
    },
    async read(path, opts = {}) {
      const v = typeof path === "object" && path ? vpath(path.path) : vpath(path);
      const r = await fetch(fileUrl(v), { credentials: "same-origin", headers: { "x-yanos-app": "1" } });
      if (!r.ok) throw err(r.status === 404 ? "subject_does_not_exist" : "http_" + r.status, "No such file: " + outPath(v), r.status);
      const b = await r.blob();
      await rememberBlob(b);
      if (opts && (opts.offset != null || opts.byte_count != null)) {
        const o = opts.offset || 0; return b.slice(o, opts.byte_count != null ? o + opts.byte_count : undefined);
      }
      return b;
    },
    async readdir(path, opts = {}) {
      if (typeof path === "object" && path) { opts = path; path = path.path; }
      const r = await api("fs/list?" + q({ p: vpath(path ?? "~") }));
      return r.items.map((s) => new FSItem(s));
    },
    async stat(path) {
      if (typeof path === "object" && path) path = path.path || path.uid;
      if (typeof path === "string" && path.startsWith("yan:")) path = outPath(path.slice(4));
      return new FSItem(await api("fs/stat?" + q({ p: vpath(path) })));
    },
    async exists(path) { try { await fs.stat(path); return true; } catch (e) { return false; } },
    async mkdir(path, opts = {}) {
      if (typeof path === "object" && path) { opts = path; path = path.path; }
      return new FSItem(await api("fs/mkdir", { method: "POST", body: JSON.stringify({ p: vpath(path), parents: !!(opts.createMissingParents || opts.recursive), dedupe: !!opts.dedupeName, exist_ok: opts.overwrite === true }), headers: { "content-type": "application/json" } }));
    },
    async delete(path, opts = {}) {
      const list = Array.isArray(path) ? path : [path];
      for (const p of list) {
        const v = vpath(typeof p === "object" && p ? p.path : p);
        try { await api("fs?" + q({ p: v, recursive: opts.recursive !== false }), { method: "DELETE" }); }
        catch (e) { if (!(e.code === "subject_does_not_exist" && opts.ignoreMissing !== false && opts.descendantsOnly)) throw e; }
      }
      return true;
    },
    async rename(path, newName) {
      const v = vpath(typeof path === "object" && path ? path.path : path);
      return new FSItem(await api("fs/move", { method: "POST", body: JSON.stringify({ from: v, to: dirOf(v) + (dirOf(v) === "/" ? "" : "/") + newName }), headers: { "content-type": "application/json" } }));
    },
    async _mv(src, dest, opts, copy) {
      const s = vpath(typeof src === "object" && src ? src.path : src);
      let d = vpath(typeof dest === "object" && dest ? dest.path : dest);
      try { const st = await api("fs/stat?" + q({ p: d })); if (st.is_dir) d = (d === "/" ? "" : d) + "/" + (opts.newName || baseOf(s)); } catch (e) { /* a new name */ }
      return new FSItem(await api("fs/move", { method: "POST", body: JSON.stringify({ from: s, to: d, copy, overwrite: !!opts.overwrite, dedupe: !!opts.dedupeName, parents: !!opts.createMissingParents }), headers: { "content-type": "application/json" } }));
    },
    move(src, dest, opts = {}) { return fs._mv(src, dest, opts, false); },
    copy(src, dest, opts = {}) { return fs._mv(src, dest, opts, true); },
    async upload(items, dir = "~", opts = {}) {
      const files = items instanceof FileList ? [...items] : Array.isArray(items) ? items : [items];
      const out = [];
      for (const f of files) out.push(await fs.write(vpath(dir) + "/" + (f.name || "file"), f, { overwrite: !!opts.overwrite, dedupeName: opts.dedupeName !== false && !opts.overwrite, createMissingParents: true }));
      return out.length === 1 ? out[0] : out;
    },
    async getReadURL(path) { return location.origin + fileUrl(vpath(typeof path === "object" && path ? path.path : path)); },
    async revokeReadURL() { return true; },
    async space() { const s = await api("fs/space"); return { used: s.used, capacity: s.capacity }; },
    async sign() { throw err("not_available"); }, async share() { throw err("not_available"); }, async unshare() { throw err("not_available"); },
    async listShared() { return []; }, async getShares() { return []; },
  };

  // ---- key-value store -----------------------------------------------------------------------------
  const kv = {
    MAX_KEY_SIZE: 1024, MAX_VALUE_SIZE: 1024 * 1024,
    async get(key) {
      if (Array.isArray(key)) return Promise.all(key.map((k) => kv.get(k)));
      const v = (await api("kv?" + q({ k: String(key) }))).value ?? null;
      remember(v);
      return v;
    },
    async set(key, value) {
      remember(value);
      await api("kv?" + q({ k: String(key) }), { method: "PUT", body: JSON.stringify(value === undefined ? null : value), headers: { "content-type": "application/json" } });
      return true;
    },
    async del(key) { await api("kv?" + q({ k: String(key) }), { method: "DELETE" }); return true; },
    async list(pattern, returnValues) {
      if (typeof pattern === "boolean") { returnValues = pattern; pattern = undefined; }
      if (pattern && typeof pattern === "object") { returnValues = pattern.returnValues; pattern = pattern.pattern; }
      let prefix = "", re = null;
      if (pattern && pattern !== "*") {
        const star = pattern.indexOf("*");
        prefix = star < 0 ? pattern : pattern.slice(0, star);
        re = new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
      }
      const r = await api("kv/list?" + q({ prefix, values: !!returnValues }));
      const items = returnValues ? r.items : r.keys;
      if (returnValues) remember(items.map((x) => x.value));
      return re ? items.filter((x) => re.test(returnValues ? x.key : x)) : items;
    },
    async incr(key, by = 1) {
      if (typeof by === "object" && by) by = Object.values(by)[0] ?? 1;
      return (await api("kv/incr", { method: "POST", body: JSON.stringify({ key: String(key), by: Number(by) || 0 }), headers: { "content-type": "application/json" } })).value;
    },
    decr(key, by = 1) { return kv.incr(key, -(Number(by) || 0)); },
    async update(key, patch) {                       // merge fields into an object value
      const cur = await kv.get(key);
      const next = cur && typeof cur === "object" && !Array.isArray(cur) ? { ...cur, ...patch } : patch;
      await kv.set(key, next); return next;
    },
    async add(key, ...vals) {                        // append to a list value
      const cur = await kv.get(key);
      const next = [...(Array.isArray(cur) ? cur : cur == null ? [] : [cur]), ...vals.flat()];
      await kv.set(key, next); return next;
    },
    async expire() { return true; }, async expireAt() { return true; },
    async flush() { await api("kv/flush", { method: "POST" }); return true; },
    clear() { return kv.flush(); },
  };

  // ---- a little UI of our own: dialogs, pickers, menus, toasts (shadow DOM, light or dark) ----------------
  let host = null, root = null;
  function ui() {
    if (root) return root;
    host = document.createElement("yanos-ui");
    host.setAttribute("translate", "no");
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      :host{all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
        --bg:#fff;--fg:#121216;--sub:#5f5f6b;--line:rgba(0,0,0,.1);--field:#efeff2;--acc:#2f6fed;--hover:rgba(0,0,0,.05)}
      @media (prefers-color-scheme:dark){:host{--bg:#18191c;--fg:#f1f1f3;--sub:#a3a3ad;--line:rgba(255,255,255,.1);--field:#222327;--acc:#4d8dff;--hover:rgba(255,255,255,.06)}}
      .scrim{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;pointer-events:auto;animation:f .15s}
      .box{background:var(--bg);color:var(--fg);border-radius:18px;width:min(440px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 48px));display:flex;flex-direction:column;
        box-shadow:0 20px 60px rgba(0,0,0,.3);overflow:hidden;border:1px solid var(--line)}
      h3{margin:0;padding:18px 20px 8px;font-size:17px;font-weight:650}
      .msg{padding:4px 20px 14px;color:var(--sub);white-space:pre-wrap}
      .list{overflow:auto;padding:4px 8px;flex:1;min-height:60px}
      .row{display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:10px;cursor:pointer;user-select:none}
      .row:hover{background:var(--hover)} .row.on{background:color-mix(in srgb,var(--acc) 16%,transparent)}
      .row i{width:22px;height:22px;flex:none;display:grid;place-items:center;color:var(--acc)} .row i svg{width:20px;height:20px;fill:currentColor}
      .row b{font-weight:500;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .row small{color:var(--sub)}
      .empty{padding:24px;text-align:center;color:var(--sub)}
      .acts{display:flex;gap:8px;justify-content:flex-end;padding:12px 16px 16px;flex-wrap:wrap;border-top:1px solid var(--line)}
      .stack{display:flex;flex-direction:column;gap:8px;padding:6px 16px 16px}
      button{font:inherit;border:0;border-radius:12px;padding:10px 16px;cursor:pointer;background:var(--field);color:var(--fg);font-weight:550}
      button.pri{background:var(--acc);color:#fff} button.big{display:flex;align-items:center;gap:12px;text-align:left;padding:12px 14px}
      button.big svg{width:20px;height:20px;fill:currentColor;flex:none}
      input{font:inherit;width:100%;box-sizing:border-box;border:1px solid var(--line);background:var(--field);color:var(--fg);border-radius:12px;padding:10px 12px;outline:none}
      input:focus{border-color:var(--acc)} label{display:block;padding:0 20px 12px}
      .crumb{padding:0 20px 6px;color:var(--sub);font-size:13px;display:flex;gap:6px;align-items:center}
      .crumb button{display:grid;place-items:center} .crumb button svg{width:16px;height:16px;fill:currentColor}
      .menu{position:fixed;pointer-events:auto;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:12px;padding:5px;min-width:190px;
        box-shadow:0 12px 40px rgba(0,0,0,.22);animation:f .1s}
      .menu .row{padding:7px 12px} .menu .sep{height:1px;background:var(--line);margin:4px 6px} .menu .row.off{opacity:.45;pointer-events:none}
      .toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--fg);color:var(--bg);padding:10px 16px;border-radius:12px;pointer-events:none;
        animation:f .2s;max-width:calc(100vw - 40px)}
      @keyframes f{from{opacity:0}}
    </style>`;
    (document.body || document.documentElement).appendChild(host);
    return root;
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const IC = {
    folder: '<svg viewBox="0 0 24 24"><path d="M10 4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6z"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V9h5.5L13 3.5z"/></svg>',
    pc: '<svg viewBox="0 0 24 24"><path d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M19 18H6a4 4 0 0 1-.6-7.96A6 6 0 0 1 17 8a5 5 0 0 1 2 10z"/></svg>',
    app: '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 4l7 7-1.4 1.4L13 7.8V20h-2V7.8L6.4 12.4 5 11z"/></svg>',
  };
  function modal(html, wire) {
    return new Promise((resolve) => {
      const r = ui(), el = document.createElement("div");
      el.className = "scrim"; el.innerHTML = `<div class="box">${html}</div>`;
      const done = (v) => { el.remove(); document.removeEventListener("keydown", key, true); resolve(v); };
      const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(undefined); } };
      document.addEventListener("keydown", key, true);
      el.addEventListener("pointerdown", (e) => { if (e.target === el) done(undefined); });
      r.appendChild(el);
      wire(el.firstElementChild, done);
    });
  }
  function toast(text, ms = 2600) {
    const r = ui(), el = document.createElement("div");
    el.className = "toast"; el.textContent = text; r.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  const accepts = (name, accept) => {
    if (!accept || !accept.length) return true;
    const list = (Array.isArray(accept) ? accept : String(accept).split(",")).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const n = String(name).toLowerCase();
    return list.some((a) => a === "*" || a === "*/*" || (a.startsWith(".") ? n.endsWith(a) : a.endsWith("/*") ? true : true));
  };
  const kb = (n) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB";

  /** Browse the app's own files (and folders). pick: "file" | "dir". */
  function browse(title, { pick = "file", multiple = false, accept, start = APPDIR() } = {}) {
    return modal(`<h3>${esc(title)}</h3><div class="crumb"></div><div class="list"></div>
      <div class="acts"><button data-a="cancel">${esc(t("cancel"))}</button><button class="pri" data-a="ok">${esc(pick === "dir" ? t("choose") : t("open"))}</button></div>`,
    (box, done) => {
      let dir = start, sel = new Set();
      const draw = async () => {
        const list = box.querySelector(".list");
        box.querySelector(".crumb").innerHTML = `${dir !== "/" ? `<button data-a="up" title="${esc(t("up"))}" style="padding:4px 8px">${IC.up}</button>` : ""}<span>${esc(dir === "/" ? "/" : dir)}</span>`;
        list.innerHTML = `<div class="empty">${esc(t("loading"))}</div>`;
        let items = [];
        try { items = (await api("fs/list?" + q({ p: dir }))).items; } catch (e) { if (dir !== "/") { dir = "/"; return draw(); } }
        items = items.filter((s) => s.is_dir || (pick === "file" && accepts(s.name, accept)));
        items.sort((a, b) => (b.is_dir - a.is_dir) || a.name.localeCompare(b.name));
        list.innerHTML = items.length ? items.map((s) => `<div class="row ${sel.has(s.path) ? "on" : ""}" data-p="${esc(s.path)}" data-d="${s.is_dir ? 1 : 0}"><i>${s.is_dir ? IC.folder : IC.file}</i><b>${esc(s.name)}</b>${s.is_dir ? "" : `<small>${kb(s.size)}</small>`}</div>`).join("")
          : `<div class="empty">${esc(t("empty"))}</div>`;
        list._items = items;
      };
      box.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "cancel") return done(undefined);
        if (a === "up") { dir = dirOf(dir); sel.clear(); return draw(); }
        if (a === "ok") {
          if (pick === "dir") return done([new FSItem(await api("fs/stat?" + q({ p: dir })))]);
          const items = box.querySelector(".list")._items.filter((s) => sel.has(s.path));
          return items.length ? done(items.map((s) => new FSItem(s))) : undefined;
        }
        const row = e.target.closest(".row");
        if (!row) return;
        if (row.dataset.d === "1") { dir = row.dataset.p; sel.clear(); return draw(); }
        if (!multiple) sel.clear();
        sel.has(row.dataset.p) ? sel.delete(row.dataset.p) : sel.add(row.dataset.p);
        if (!multiple && e.detail >= 2) return done([new FSItem(box.querySelector(".list")._items.find((s) => s.path === row.dataset.p))]);
        draw();
      });
      draw();
    });
  }
  function pickDrive(title, { multiple, accept }) {
    return modal(`<h3>${esc(title)}</h3><div class="list"><div class="empty">${esc(t("loading"))}</div></div>
      <div class="acts"><button data-a="cancel">${esc(t("cancel"))}</button><button class="pri" data-a="ok">${esc(t("open"))}</button></div>`,
    (box, done) => {
      const sel = new Set();
      let items = [];
      const draw = () => {
        box.querySelector(".list").innerHTML = items.length ? items.map((f) => `<div class="row ${sel.has(f.id) ? "on" : ""}" data-id="${esc(f.id)}"><i>${IC.file}</i><b>${esc(f.name)}</b><small>${kb(f.size || 0)}</small></div>`).join("")
          : `<div class="empty">${esc(t("empty"))}</div>`;
      };
      launcher("drive.list").then((r) => { items = (r.items || []).filter((f) => accepts(f.name, accept)); draw(); })
        .catch(() => { box.querySelector(".list").innerHTML = `<div class="empty">${esc(t("no_drive"))}</div>`; });
      box.addEventListener("click", (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "cancel") return done(undefined);
        if (a === "ok") return sel.size ? done(items.filter((f) => sel.has(f.id))) : undefined;
        const row = e.target.closest(".row"); if (!row) return;
        if (!multiple) sel.clear();
        sel.has(row.dataset.id) ? sel.delete(row.dataset.id) : sel.add(row.dataset.id);
        draw();
      });
    });
  }
  function pickLocal({ multiple, accept }) {
    return new Promise((resolve) => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.multiple = !!multiple;
      if (accept) inp.accept = Array.isArray(accept) ? accept.join(",") : accept;
      inp.style.display = "none";
      inp.onchange = () => { resolve([...inp.files]); inp.remove(); };
      inp.oncancel = () => { resolve(undefined); inp.remove(); };
      document.body.appendChild(inp); inp.click();
    });
  }
  // a file brought in from outside is kept in the app ("/Imported"), so the app can save it back where it came from
  async function keep(blob, name) {
    try { return await fs.write(`/Imported/${name}`, blob, { dedupeName: true, createMissingParents: true }); }
    catch (e) { return Object.assign(new LooseItem(blob, name)); }
  }
  async function showOpenFilePicker(opts = {}) {
    const { multiple = false, accept } = opts;
    const src = await modal(`<h3>${esc(t("open"))}</h3><div class="stack">
        <button class="big" data-s="pc">${IC.pc}${esc(t("computer"))}</button>
        <button class="big" data-s="app">${IC.app}${esc(t("appfiles"))}</button>
        ${inYanOS ? `<button class="big" data-s="drive">${IC.cloud}${esc(t("drive"))}</button>` : ""}</div>`,
    (box, done) => box.addEventListener("click", (e) => { const s = e.target.closest("[data-s]"); if (s) done(s.dataset.s); }));
    let out;
    if (src === "pc") {
      const files = await pickLocal({ multiple, accept });
      if (files && files.length) out = await Promise.all(files.map((f) => keep(f, f.name)));
    } else if (src === "app") {
      out = await browse(t("appfiles"), { multiple, accept, start: opts.path ? vpath(opts.path) : APPDIR() });
    } else if (src === "drive") {
      const picked = await pickDrive(t("drive"), { multiple, accept });
      if (picked) out = await Promise.all(picked.map(async (f) => keep(await launcher("drive.read", { id: f.id }, 120000), f.name)));
    }
    if (!out || !out.length) throw Object.assign(err("cancelled", "Cancelled"), { name: "AbortError" });
    return multiple ? out : out[0];
  }
  async function showSaveFilePicker(data, suggestedName = "file", opts = {}) {
    if (typeof data === "string" && suggestedName === undefined) { suggestedName = data; data = ""; }
    const r = await modal(`<h3>${esc(t("save"))}</h3><label>${esc(t("name"))}<input data-n value="${esc(suggestedName)}" style="margin-top:6px"></label>
      <div class="stack"><button class="big pri" data-s="app">${IC.app}${esc(t("to_app"))}</button>
        ${inYanOS ? `<button class="big" data-s="drive">${IC.cloud}${esc(t("to_drive"))}</button>` : ""}
        <button class="big" data-s="pc">${IC.pc}${esc(t("to_pc"))}</button></div>`,
    (box, done) => {
      const inp = box.querySelector("[data-n]");
      setTimeout(() => { inp.focus(); const dot = inp.value.lastIndexOf("."); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); }, 30);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") done({ s: "app", n: inp.value }); });
      box.addEventListener("click", (e) => { const s = e.target.closest("[data-s]"); if (s) done({ s: s.dataset.s, n: inp.value }); });
    });
    if (!r || !r.n.trim()) throw Object.assign(err("cancelled", "Cancelled"), { name: "AbortError" });
    const name = r.n.trim().replace(/[\/\\]/g, "-"), blob = toBlob(data);
    const dir = opts.path ? vpath(opts.path) : "/Documents";
    const item = await fs.write(`${dir}/${name}`, blob, { overwrite: true, createMissingParents: true });   // always kept in the app too
    if (r.s === "drive") {
      if (blob.size > 20 * 1024 * 1024) toast(t("drive_big"), 4000);
      else launcher("drive.save", { name, blob, type: blob.type }, 180000).then(() => toast(t("saved_drive"))).catch(() => toast(t("no_drive")));
    }
    if (r.s === "pc") download(blob, name);
    return item;
  }
  function download(blob, name) {
    const a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  let lastPointer = { x: 80, y: 80 };
  addEventListener("pointerdown", (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);
  addEventListener("contextmenu", (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);
  function contextMenu(opts = {}) {
    const r = ui();
    r.querySelectorAll(".menu").forEach((m) => m.remove());
    const close = () => { r.querySelectorAll(".menu").forEach((m) => m.remove()); removeEventListener("pointerdown", away, true); };
    const away = (e) => { if (!e.composedPath().some((n) => n.classList && n.classList.contains("menu"))) close(); };
    const open = (items, x, y) => {
      const m = document.createElement("div");
      m.className = "menu";
      m.innerHTML = items.map((it, i) => it === "-" || it?.is_divider || it?.type === "separator" ? `<div class="sep"></div>`
        : `<div class="row ${it.disabled ? "off" : ""}" data-i="${i}"><b>${esc(it.label ?? it.html ?? "")}</b>${it.items ? "<small>›</small>" : ""}</div>`).join("");
      r.appendChild(m);
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + "px"; m.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + "px";
      m.addEventListener("click", (e) => {
        const row = e.target.closest("[data-i]"); if (!row) return;
        const it = items[Number(row.dataset.i)];
        if (it.items) { const b = row.getBoundingClientRect(); return open(it.items, b.right, b.top); }
        close(); try { it.action && it.action(); it.onClick && it.onClick(); } catch (er) { console.error(er); }
      });
    };
    open(opts.items || [], opts.x ?? opts.position?.left ?? lastPointer.x, opts.y ?? opts.position?.top ?? lastPointer.y);
    setTimeout(() => addEventListener("pointerdown", away, true), 0);
    return { close };
  }
  function alertBox(message, buttons) {
    const bs = Array.isArray(buttons) && buttons.length ? buttons : [{ label: t("ok"), value: true, type: "primary" }];
    return modal(`<h3></h3><div class="msg">${esc(message)}</div><div class="acts">${bs.map((b, i) => `<button data-i="${i}" class="${b.type === "primary" ? "pri" : ""}">${esc(b.label)}</button>`).join("")}</div>`,
      (box, done) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) { const x = bs[Number(b.dataset.i)]; done(x.value ?? x.label); } }));
  }
  function promptBox(message, placeholder = "", value = "") {
    return modal(`<h3></h3><div class="msg">${esc(message)}</div><label><input data-n placeholder="${esc(placeholder)}" value="${esc(value)}"></label>
      <div class="acts"><button data-a="cancel">${esc(t("cancel"))}</button><button class="pri" data-a="ok">${esc(t("ok"))}</button></div>`,
    (box, done) => {
      const inp = box.querySelector("[data-n]"); setTimeout(() => inp.focus(), 30);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") done(inp.value); });
      box.addEventListener("click", (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (a) done(a === "ok" ? inp.value : null); });
    });
  }

  const na = () => Promise.reject(err("not_available"));
  const noop = () => {};
  const uiApi = {
    showOpenFilePicker, showSaveFilePicker, contextMenu,
    async showDirectoryPicker(opts = {}) { const r = await browse(t("appfiles"), { pick: "dir", start: opts.path ? vpath(opts.path) : "/" }); if (!r) throw err("cancelled"); return opts.multiple ? r : r[0]; },
    alert: alertBox, prompt: promptBox, notify: (o) => toast(typeof o === "string" ? o : o?.title || o?.text || ""), toast,
    setWindowTitle: (s) => { document.title = s; }, setWindowSize: noop, setWindowPosition: noop, setWindowWidth: noop, setWindowHeight: noop,
    setMenubar: noop, setMenuItemIcon: noop, setMenuItemIconActive: noop, setMenuItemChecked: noop, disableMenuItem: noop, enableMenuItem: noop,
    onLaunchedWithItems: noop, onItemsOpened: noop, onWindowClose: (cb) => addEventListener("pagehide", () => { try { cb(); } catch (e) { /* closing */ } }),
    hideWindow: noop, showWindow: noop, toggleWindow: noop, hideSpinner: noop, showSpinner: noop, wasLaunchedWithItems: () => false,
    exit: () => window.YanOS ? window.YanOS.close() : launcher("close").catch(noop),
    parentApp: () => null, launchApp: na, createWindow: na, socialShare: noop, requestPermission: () => Promise.resolve(false),
    authenticateWithPuter: () => Promise.resolve(true), showColorPicker: (c) => promptBox("#RRGGBB", "", typeof c === "string" ? c : c?.default || ""),
    showFontPicker: na, on: noop, off: noop, onBroadcast: noop, setAppIcon: noop,
  };

  // ---- the person's language: the app's texts through yanos-i18n/<lang>.json --------------------------------
  const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT", "KBD", "SAMP", "YANOS-UI"]);
  const ATTRS = ["placeholder", "title", "aria-label", "alt", "data-tooltip", "data-title", "aria-description"];
  let dict = null, pats = [];
  function setLang(l) {
    if (!LANGS.includes(l)) return;
    lang = l;
    try { Object.defineProperty(navigator, "language", { get: () => l, configurable: true }); Object.defineProperty(navigator, "languages", { get: () => [l, "en"], configurable: true }); } catch (e) { /* fixed */ }
    document.documentElement.lang = l;
  }
  setLang(lang);
  // dates and numbers in the person's language too (the browser would use the computer's language otherwise)
  try {
    const loc = (l) => (l === undefined ? lang : l);
    for (const [proto, m] of [[Date.prototype, "toLocaleDateString"], [Date.prototype, "toLocaleTimeString"], [Date.prototype, "toLocaleString"], [Number.prototype, "toLocaleString"]]) {
      const orig = proto[m];
      Object.defineProperty(proto, m, { value: function (l, o) { return orig.call(this, loc(l), o); }, configurable: true, writable: true });
    }
    for (const name of ["DateTimeFormat", "NumberFormat", "RelativeTimeFormat", "PluralRules", "ListFormat", "DisplayNames"]) {
      const Orig = Intl[name];
      if (!Orig) continue;
      const Wrapped = function (l, o) { return new Orig(loc(l), o); };
      Wrapped.prototype = Orig.prototype;
      Wrapped.supportedLocalesOf = Orig.supportedLocalesOf;
      Object.defineProperty(Intl, name, { value: Wrapped, configurable: true, writable: true });
    }
  } catch (e) { /* the browser's own then */ }
  // the apps run in YanOS: their words about Puter speak about YanOS (in every language, English too)
  const brand = (t) => t.indexOf("Puter") < 0 ? t : t.replace(/\bPuter(?!\.js)\b/g, "YanOS");
  const seen = new Map();                                       // text -> its translation (or null): pages repeat texts a lot
  function tr(s) {
    if (!s) return null;
    const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0], core = s.trim();
    if (!core || core.length > 2000) return null;
    if (userText.has(core.replace(/\s+/g, " "))) return null;
    let out = seen.get(core);
    if (out === undefined) {
      out = lookup(core);
      if (seen.size > 20000) seen.clear();
      seen.set(core, out);
    }
    return out == null ? null : lead + out + trail;
  }
  function lookup(core) {
    let out = dict && dict[core];
    if (out == null && dict) {
      const norm = core.replace(/\s+/g, " ");
      out = dict[norm];
      if (out == null) {
        for (const [re, rep, pre, suf] of pats) {
          if (norm.startsWith(pre) && norm.endsWith(suf) && re.test(norm)) { out = norm.replace(re, rep); break; }
        }
      }
    }
    const res = brand(out == null ? core : out);
    return res === core ? null : res;
  }
  const done = new WeakMap();                                   // node -> the text we put there (not the app's own)
  function skip(el) {
    for (let n = el; n && n !== document; n = n.parentNode) {
      if (n.nodeType !== 1) continue;
      if (SKIP.has(n.tagName) || n.isContentEditable || n.getAttribute("translate") === "no" || n.classList.contains("notranslate")) return true;
    }
    return false;
  }
  function textNode(n) {
    if (done.get(n) === n.nodeValue) return;
    const p = n.parentNode;
    if (!p || p.nodeType !== 1 || skip(p)) return;
    const out = tr(n.nodeValue);
    if (out != null) { n.nodeValue = out; done.set(n, out); }
  }
  function element(el) {
    if (el.nodeType !== 1 || skip(el)) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) { const out = tr(v); if (out != null) el.setAttribute(a, out); }
    }
    if (el.tagName === "INPUT" && /^(button|submit|reset)$/i.test(el.type) && el.value) { const out = tr(el.value); if (out != null) el.value = out; }
    if (el.tagName === "OPTION" || el.tagName === "OPTGROUP") { const l = el.getAttribute("label"); if (l) { const out = tr(l); if (out != null) el.setAttribute("label", out); } }
  }
  function walk(rootNode) {
    if (rootNode.nodeType === 3) return textNode(rootNode);
    if (rootNode.nodeType !== 1 && rootNode.nodeType !== 11) return;
    if (rootNode.nodeType === 1) { if (skip(rootNode)) return; element(rootNode); }
    const w = document.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === 1 && (SKIP.has(n.tagName) || n.isContentEditable || n.getAttribute("translate") === "no") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? textNode(n) : (element(n), n.shadowRoot && watch(n.shadowRoot));
  }
  const watched = new WeakSet();
  function watch(target) {
    if (watched.has(target)) return;
    watched.add(target);
    walk(target);
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "characterData") textNode(m.target);
        else if (m.type === "attributes") element(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(target, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, "value", "label"] });
  }
  // open shadow roots made by the app's own components get the same treatment
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (o) { const sr = attach.call(this, o); if (o && o.mode === "open") queueMicrotask(() => watch(sr)); return sr; };
  let titleSet = false;
  function startI18n() {
    const avail = document.querySelector('meta[name="yanos-i18n"]');             // the languages the app was packed with
    seen.clear();
    // synchronous, so the first paint already shows the person's language (the file is small and cached)
    if (avail && avail.content.split(",").includes(lang)) try {
      const x = new XMLHttpRequest();
      x.open("GET", `/yanos-i18n/${lang}.json?v=${encodeURIComponent(avail.dataset.v || "")}`, false); x.send();
      if (x.status !== 200) return;
      const d = JSON.parse(x.responseText);
      dict = d.s || {};
      // with the fixed start and end of each pattern, most texts are ruled out without running the regex
      const lit = (x) => x.replace(/\\(.)/g, "$1");
      pats = (d.p || []).map(([re, rep]) => {
        const parts = re.split("(.+?)");
        return [new RegExp("^" + re + "$"), rep, lit(parts[0]), parts.length > 1 ? lit(parts[parts.length - 1]) : ""];
      });
    } catch (e) { dict = {}; }
    dict = dict || {};
    const go = () => {
      watch(document.documentElement);
      if (!titleSet) { titleSet = true; const tt = tr(document.title); if (tt) document.title = tt; }
    };
    document.readyState === "loading" ? document.addEventListener("readystatechange", go, { once: true }) : go();
    if (document.documentElement) watch(document.documentElement);
  }
  // a few browser dialogs the apps use: ours instead (Telegram's window often has none)
  window.alert = (m) => { alertBox(String(m ?? "")); };
  const _translate = (s) => (typeof s === "string" ? tr(s) ?? s : s);

  // ---- no service workers inside YanOS: the address belongs to YanOS (sign-in, data), not to the app ---------
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())).catch(noop);
      // never settles: the app just carries on without offline caching (a refusal would be logged as its error)
      Object.defineProperty(navigator.serviceWorker, "register", { value: () => new Promise(noop), configurable: true });
    }
  } catch (e) { /* fine */ }

  // ---- Puter.js -----------------------------------------------------------------------------------------
  const auth = {
    isSignedIn: () => true,
    signIn: () => me().then(() => true),
    signOut: noop,
    getUser: () => me(),
    whoami: () => me(),
    getProfilePicture: () => Promise.resolve(null),
    getMonthlyUsage: () => Promise.resolve({ allowanceInfo: { monthUsageAllowance: 0, remaining: 0 } }),
    getDetailedAppUsage: () => Promise.resolve({}),
  };
  const stub = (name) => new Proxy(function () {}, {
    get: (tg, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => name : stub(name + "." + String(k)),
    apply: () => na(),
  });
  const puter = window.puter = {
    yanos: true, env: "app", appID: "yanos-" + APP, app_instance_id: "yanos", appName: APP, appDir: () => APPDIR(),
    authToken: null, APIOrigin: location.origin, defaultAPIOrigin: location.origin, defaultGUIOrigin: location.origin,
    get appDataPath() { return outPath(APPDIR()); },
    auth, kv, fs, ui: uiApi,
    ai: { chat: na, txt2img: na, img2txt: na, txt2speech: na, speech2txt: na, txt2vid: na, listModels: () => Promise.resolve([]), listModelProviders: () => Promise.resolve([]) },
    hosting: stub("hosting"), workers: stub("workers"), peer: stub("peer"), net: stub("net"), email: stub("email"), drivers: stub("drivers"),
    perms: stub("perms"), apps: stub("apps"), threads: stub("threads"), os: { user: () => me(), version: () => Promise.resolve({ version: "yanos" }) },
    randName: () => Math.random().toString(36).slice(2, 10) + "-" + Math.random().toString(36).slice(2, 6),
    print: (...a) => console.log(...a), setAuthToken: noop, setAPIOrigin: noop, resetAuthCache: noop, initSubmodules: noop,
    path: { join: (...p) => p.join("/").replace(/\/+/g, "/"), dirname: (p) => p.slice(0, p.lastIndexOf("/")) || "/", basename: (p) => p.slice(p.lastIndexOf("/") + 1),
      resolve: (...p) => outPath(vpath(p.join("/"))), extname: (p) => { const b = p.slice(p.lastIndexOf("/") + 1), i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; } },
    // YanOS extras for the shim's own use
    _yanos: { lang: () => lang, t: _translate, drive: { list: () => launcher("drive.list"), save: (name, blob) => launcher("drive.save", { name, blob, type: blob.type }, 180000) } },
  };
  // older apps and helpers use these top-level names
  Object.assign(puter, { isSignedIn: auth.isSignedIn, signIn: auth.signIn, signOut: auth.signOut, getUser: auth.getUser, exit: uiApi.exit });
  startI18n();
  // the theme and language of YanOS (the launcher knows them for sure)
  if (inYanOS) launcher("hello", {}, 8000).then((r) => {
    if (r && r.user && LANGS.includes(r.user.lang) && r.user.lang !== lang && !cookie("yanos_lang")) { setLang(r.user.lang); startI18n(); }
  }).catch(noop);
})();
