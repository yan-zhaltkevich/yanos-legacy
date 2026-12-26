// YanOS launcher shell: bottom bar (phones) / sidebar (computers), top menu, home with widgets and app pages,
// settings, store, about, profile + helpers for the built-in apps (window.Yan). Design rules: DESIGN.md.
(function () {
  const { tg, inTelegram, esc, haptic, snackbar, confirmDialog, avatar } = window.YanUI;
  const K = window.YanKit;
  const app = document.getElementById("app");

  Object.assign(K.G, {
    send: "M2.01 21L23 12 2.01 3 2 10l15 2-15 2z",
    code: "M9.4 16.6 4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0 4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z",
    play: "M8 5v14l11-7z", pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z",
    next: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z", prev: "M6 6h2v12H6zm3.5 6l8.5 6V6z",
    upload: "M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z",
    folder: "M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
    file: "M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13z",
    star: "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z",
    camera: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9z",
    eye: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    person: "M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
    logout: "M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z",
    grid: "M4 8h4V4H4v4zm6 12h4v-4h-4v4zm-6 0h4v-4H4v4zm0-6h4v-4H4v4zm6 0h4v-4h-4v4zm6-10v4h4V4h-4zm-6 4h4V4h-4v4zm6 6h4v-4h-4v4zm0 6h4v-4h-4v4z",
    doc: "M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z",
    lock: "M18 8h-1V6A5 5 0 0 0 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zM9 8V6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9z",
    shuffle: "M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z",
    playlist: "M3 10h11v2H3zm0-4h11v2H3zm0 8h7v2H3zm13-1v8l6-4z",
    pin: "M16 9V4h1V2H7v2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z",
    select: "M3 5h2V3c-1.1 0-2 .9-2 2zm0 8h2v-2H3v2zm4 8h2v-2H7v2zM3 9h2V7H3v2zm10-6h-2v2h2V3zm6 0v2h2c0-1.1-.9-2-2-2zM5 21v-2H3c0 1.1.9 2 2 2zm-2-4h2v-2H3v2zM9 3H7v2h2V3zm2 18h2v-2h-2v2zm8-8h2v-2h-2v2zm0 8c1.1 0 2-.9 2-2h-2v2zm0-12h2V7h-2v2zm0 8h2v-2h-2v2zm-4 4h2v-2h-2v2zm0-16h2V3h-2v2zM7 17h10V7H7v10zm2-8h6v6H9V9z",
    move: "M10 9h4V6h3l-5-5-5 5h3v3zm-1 1H6V7l-5 5 5 5v-3h3v-4zm14 2-5-5v3h-3v4h3v3l5-5zm-9 3h-4v3H7l5 5 5-5h-3v-3z",
  });
  const svg = (n) => K.icon(n);

  // ---- i18n ----
  let STR = {};
  const T = (key, vars) => {
    let s = STR[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
    return s;
  };
  async function loadLang(lang) {
    STR = await fetch(`/_yanos/i18n/${lang}.json?v=${document.body.dataset.build || 1}`, { credentials: "same-origin" }).then((r) => r.json());
    document.documentElement.lang = lang;
  }

  // ---- api ----
  let pressed = null, pressedAt = 0, pending = 0;
  document.addEventListener("pointerdown", (e) => { pressed = e.target.closest("button, .row.tappable, .tile, .btn"); pressedAt = Date.now(); }, true);
  async function api(path, opts = {}) {
    const method = opts.method || "GET";
    const btn = method !== "GET" && pressed && Date.now() - pressedAt < 1500 && pressed.isConnected ? pressed : null;
    if (btn) { btn.classList.add("is-busy"); pending++; }
    try { return await apiNow(path, opts, method); }
    finally { if (btn) { pending--; setTimeout(() => btn.classList.remove("is-busy"), 120); } }
  }
  async function apiNow(path, opts, method) {
    const headers = { ...(method !== "GET" ? { "x-yanos": "1" } : {}), ...(opts.headers || {}) };
    let body = opts.body;
    if (body !== undefined && !(body instanceof Blob) && !(body instanceof ArrayBuffer) && typeof body !== "string") {
      body = JSON.stringify(body); headers["content-type"] = "application/json";
    }
    const r = await fetch(path, { method, headers, body, credentials: "same-origin" });
    if (r.status === 401) { location.reload(); throw new Error("auth"); }
    const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    if (!r.ok) { const e = new Error(data?.error || `HTTP ${r.status}`); e.status = r.status; e.data = data; throw e; }
    return data;
  }
  const docs = (appId, coll) => ({
    list: () => api(`/api/docs/${appId}/${coll}`).then((d) => d.items),
    create: (data) => api(`/api/docs/${appId}/${coll}`, { method: "POST", body: data }),
    put: (id, data) => api(`/api/docs/${appId}/${coll}/${encodeURIComponent(id)}`, { method: "PUT", body: data }),
    del: (id) => api(`/api/docs/${appId}/${coll}/${encodeURIComponent(id)}`, { method: "DELETE" }),
  });

  // ---- UI helpers ----
  /** Top bar: back arrow (our own; Telegram keeps its Close button), title, actions, folded music chip, Menu. */
  function bar(title, { back = false, subtitle = "", actions = "" } = {}) {
    const lead = back ? `<button class="icon-btn" data-nav="back" aria-label="${esc(T("common.back"))}">${svg("back")}</button>` : "";
    return `<div class="appbar ${lead ? "has-back" : ""}">${lead}
      <div class="title"><span class="sect">${esc(title || "YanOS")}</span>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</div>${actions}
      <button class="np-chip" data-np aria-label="${esc(T("app.music.title"))}"><i></i><i></i><i></i><i></i></button>
      <button class="icon-btn bell-btn" data-nav="bell" aria-label="${esc(T("bell.title"))}">${svg("bell")}${bellCount() ? `<i class="bell-n">${bellCount() > 99 ? "99+" : bellCount()}</i>` : ""}</button>
      <button class="menu-btn" data-nav="topmenu" aria-label="${esc(T("shell.menu"))}">${svg("t_menu")}<span>${esc(T("shell.menu"))}</span></button></div>`;
  }
  const iconBtn = (name, attrs = "") => `<button class="icon-btn" ${attrs}>${svg(name)}</button>`;
  function row({ icon, av, name, sub, value, attrs = "", cls = "", raw = false }) {
    return `<div class="row tappable ${av ? "with-avatar" : icon ? "with-icon" : ""} ${cls}" ${attrs}>
      ${av || (icon ? `<span class="row-icon">${svg(icon)}</span>` : "")}
      <div class="body"><div class="name">${raw ? name : esc(name)}</div>${sub ? `<div class="sub">${raw ? sub : esc(sub)}</div>` : ""}</div>
      ${value != null && value !== "" ? `<div class="value">${value}</div>` : ""}</div>`;
  }
  const empty = (text) => `<div class="empty">${esc(text)}</div>`;
  const appAvatar = (a) => window.YanIcons.appIcon(a);
  const form = (title, fields, values = {}, { ok = T("common.save"), danger = null } = {}) =>
    window.YanUI.form(title, fields, values, { ok, danger, cancel: T("common.cancel") });

  function openLink(url) {
    if (inTelegram && /^https?:/.test(url)) tg.openLink(url); else window.open(url, "_blank", "noopener");
  }
  const uid = () => Math.random().toString(36).slice(2, 10);
  const fmtSize = (n) => { if (!n) return "0 B"; const u = ["B", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + " " + u[i]; };
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = () => isoDay(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoDay(d); };
  const fmtDate = (iso, opts = { day: "numeric", month: "short" }) => iso ? new Date(iso + "T00:00:00").toLocaleDateString(state.me?.lang || "en", opts) : "";
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  /** Tiny safe markup for notes: # headings, - lists, [ ] / [x] checkboxes, **bold**, _italic_, links, --- rule. */
  function md(text) {
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|\s)_(.+?)_(?=\s|$)/g, "$1<i>$2</i>")
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return String(text || "").split("\n").map((l) => {
      if (/^### /.test(l)) return `<h3>${inline(l.slice(4))}</h3>`;
      if (/^## /.test(l)) return `<h2>${inline(l.slice(3))}</h2>`;
      if (/^# /.test(l)) return `<h1>${inline(l.slice(2))}</h1>`;
      if (/^---\s*$/.test(l)) return "<hr>";
      if (/^- \[( |x)\] /i.test(l)) return `<div class="md-check ${/^- \[x\]/i.test(l) ? "on" : ""}"><i></i>${inline(l.slice(6))}</div>`;
      if (/^- /.test(l)) return `<div class="md-li">${inline(l.slice(2))}</div>`;
      return l.trim() ? `<div>${inline(l)}</div>` : "<br>";
    }).join("");
  }

  // ---- state & routing ----
  const state = { me: null, apps: [], home: [], timers: [] };
  const Yan = { api, docs, T, bar, row, empty, form, svg, iconBtn, esc, haptic, snackbar, confirmDialog, avatar, ui: K,
                sheet: window.YanUI.sheet, actionSheet: window.YanUI.actionSheet, menu: window.YanUI.menu,
                openLink, uid, fmtSize, today, isoDay, addDays, fmtDate, debounce, md, state, tg, inTelegram, apps: {},
                go: (h) => { location.hash = h; }, root: app, wide: () => matchMedia("(min-width: 900px)").matches,
                has: (id) => state.apps.some((a) => a.id === id), installed: (id) => (state.home || []).includes(id) };
  window.Yan = Yan;

  // ---- uploads: every file gets a row with a progress bar in a small tray; two files go up at a time ----
  // The tray folds into a small chip with the total progress (like the music chip): uploads go on in the background
  // while you use any app; a tap on the chip opens the list again.
  const tray = document.createElement("div"); tray.id = "uptray"; document.body.appendChild(tray);
  const upQueue = []; let upActive = 0, trayTimer = null;
  const upBusy = () => [...tray.querySelectorAll(".up-row")].filter((r) => !r.classList.contains("done") && !r.classList.contains("bad"));
  function trayShell() {
    if (tray.innerHTML) return;
    tray.innerHTML = `<button class="up-mini" data-upmax><i class="up-ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="v" cx="18" cy="18" r="15"/></svg>${svg("upload")}</i><b></b></button>
      <div class="up-head"><b></b><button class="icon-btn" data-upmin aria-label="hide">${svg("down")}</button></div><div class="up-list"></div>`;
    tray.querySelector("[data-upmin]").onclick = () => { if (upBusy().length) tray.classList.add("mini"); else tray.classList.remove("open"); };
    tray.querySelector("[data-upmax]").onclick = () => tray.classList.remove("mini");
  }
  function drawTray() {
    const rows = [...tray.querySelectorAll(".up-row")], busy = upBusy();
    tray.querySelector(".up-head b").textContent = busy.length ? T("upload.title_busy", { n: busy.length }) : T("upload.title_done");
    const pc = rows.length ? Math.round(rows.reduce((s, r) => s + (r.classList.contains("done") || r.classList.contains("bad") ? 100 : Number(r.dataset.pc || 0)), 0) / rows.length) : 0;
    const bad = tray.querySelectorAll(".up-row.bad").length;
    tray.querySelector(".up-mini b").textContent = busy.length ? `${busy.length} · ${pc}%` : bad ? T("upload.failed") : T("upload.done");
    tray.classList.toggle("bad", !busy.length && bad > 0);
    tray.querySelector(".up-ring .v").style.strokeDashoffset = String(94.25 * (1 - pc / 100));
    tray.querySelector("[data-upmin]").innerHTML = svg(busy.length ? "down" : "close");
    tray.classList.toggle("busy", busy.length > 0);
    clearTimeout(trayTimer);
    if (!busy.length) trayTimer = setTimeout(() => { tray.classList.remove("open", "mini"); setTimeout(() => { if (!tray.classList.contains("open")) tray.innerHTML = ""; }, 300); }, 4000);
  }
  // leaving or reloading the page would stop the uploads: the browser asks first
  addEventListener("beforeunload", (e) => { if (upBusy().length) { e.preventDefault(); e.returnValue = ""; } });
  function cancelUpload(job) {
    job.cancelled = true;
    const i = upQueue.indexOf(job);
    if (i >= 0) { upQueue.splice(i, 1); finishCancelled(job); return; }
    job.xhr?.abort();                                        // onloadend sees "cancelled" and stops there
  }
  function finishCancelled(job) {
    clearInterval(job.watch);
    job.row.classList.add("bad"); job.row.querySelector("small").textContent = T("upload.cancelled");
    job.reject(Object.assign(new Error("cancelled"), { cancelled: true, data: { error: "cancelled" } }));
    drawTray();
  }
  const STALL = 40000;          // no byte sent for 40 s (or no answer 90 s after the last one): the connection is stuck
  function pump() {
    while (upActive < 2 && upQueue.length) {
      const job = upQueue.shift(); upActive++;
      const xhr = new XMLHttpRequest(); job.xhr = xhr; job.last = Date.now(); job.sent = false;
      clearInterval(job.watch);
      job.watch = setInterval(() => {
        if (Date.now() - job.last > (job.sent ? 90000 : STALL)) { job.stalled = true; xhr.abort(); }
      }, 5000);
      xhr.open("POST", job.url); xhr.withCredentials = true;
      xhr.setRequestHeader("x-yanos", "1"); xhr.setRequestHeader("content-type", job.file.type || "application/octet-stream");
      xhr.upload.onprogress = (e) => { job.last = Date.now(); if (e.lengthComputable) { const pc = Math.round(100 * e.loaded / e.total); job.sent = e.loaded >= e.total; job.row.dataset.pc = pc; job.row.querySelector("i").style.width = pc + "%"; job.row.querySelector("small").textContent = pc < 100 ? pc + "%" : T("upload.saving"); drawTray(); } };
      xhr.onloadend = () => {
        upActive--; clearInterval(job.watch);
        if (job.cancelled) { finishCancelled(job); pump(); return; }
        const stalled = job.stalled; job.stalled = false;
        let data = null; try { data = JSON.parse(xhr.responseText); } catch (e) {}
        const ok = xhr.status >= 200 && xhr.status < 300;
        if (!ok && (stalled || xhr.status === 0 || xhr.status === 502 || xhr.status === 503 || xhr.status === 504 || xhr.status === 524) && (job.tries || 0) < 3) {
          job.tries = (job.tries || 0) + 1;                 // a dropped connection or a busy Telegram: send it again a bit later
          job.row.querySelector("small").textContent = T("upload.retry");
          setTimeout(() => { upQueue.unshift(job); pump(); }, 3000 * job.tries);
          drawTray(); return;
        }
        job.row.querySelector("[data-upcancel]")?.remove();
        job.row.classList.add(ok ? "done" : "bad");
        job.row.querySelector("small").textContent = ok ? T("upload.done") : (data?.error === "too_large" ? T("upload.too_large") : xhr.status === 0 ? T("upload.offline") : T("upload.failed"));
        if (!ok) job.row.title = String(data?.error || `HTTP ${xhr.status}`);
        if (xhr.status === 401) location.reload();
        ok ? job.resolve(data) : job.reject(Object.assign(new Error(data?.error || `HTTP ${xhr.status}`), { data, status: xhr.status }));
        drawTray(); pump();
      };
      xhr.send(job.file);
    }
  }
  /** Upload one file with a visible progress row. Resolves with the server's JSON, rejects on an error. */
  Yan.upload = (url, file) => new Promise((resolve, reject) => {
    trayShell();
    const row = document.createElement("div"); row.className = "up-row";
    row.innerHTML = `<div class="up-name"><span>${esc(file.name)}</span><small>0%</small><button class="up-x" data-upcancel aria-label="cancel">${svg("close")}</button></div><div class="meter"><i style="width:0"></i></div>`;
    tray.querySelector(".up-list").prepend(row);
    tray.classList.add("open");
    const job = { url, file, row, resolve, reject };
    row.querySelector("[data-upcancel]").onclick = () => cancelUpload(job);
    upQueue.push(job); drawTray(); pump();
  });

  /** Storage+: a file over 20 MB goes up in parts of 19 MB (each becomes one Telegram file); one progress row for all. */
  Yan.uploadBig = async (file, { folder = "", kind = "drive" } = {}) => {
    trayShell();
    const row = document.createElement("div"); row.className = "up-row";
    row.innerHTML = `<div class="up-name"><span>${esc(file.name)}</span><small>0%</small><button class="up-x" data-upcancel aria-label="cancel">${svg("close")}</button></div><div class="meter"><i style="width:0"></i></div>`;
    tray.querySelector(".up-list").prepend(row); tray.classList.add("open"); drawTray();
    const big = { cancelled: false, xhr: null };
    row.querySelector("[data-upcancel]").onclick = () => { big.cancelled = true; big.xhr?.abort(); };
    const show = (pc, text) => { row.dataset.pc = pc; row.querySelector("i").style.width = pc + "%"; row.querySelector("small").textContent = text ?? pc + "%"; drawTray(); };
    try {
      const s = await api("/api/files/big", { method: "POST", body: { name: file.name, size: file.size, mime: file.type, folder, kind } });
      for (let n = 0; n < s.parts; n++) {
        const blob = file.slice(n * s.part, Math.min(file.size, (n + 1) * s.part));
        for (let attempt = 0; ; attempt++) {          // a part that failed is sent again (twice at most)
          if (big.cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
          try {
            await new Promise((resolve, reject) => {
              const xhr = new XMLHttpRequest(); big.xhr = xhr;
              xhr.open("PUT", `/api/files/big/${encodeURIComponent(s.id)}/${n}`); xhr.withCredentials = true; xhr.setRequestHeader("x-yanos", "1");
              xhr.upload.onprogress = (e) => { if (e.lengthComputable) show(Math.round(100 * (n * s.part + e.loaded) / file.size)); };
              xhr.onloadend = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`HTTP ${xhr.status}`));
              xhr.send(blob);
            });
            break;
          } catch (err) { if (attempt >= 2 || big.cancelled) throw big.cancelled ? Object.assign(new Error("cancelled"), { cancelled: true }) : err; await new Promise((r) => setTimeout(r, 1500)); }
        }
      }
      show(100, T("upload.saving"));
      const f = await api(`/api/files/big/${encodeURIComponent(s.id)}/done`, { method: "POST", body: {} });
      row.classList.add("done"); show(100, T("upload.done")); drawTray();
      return f;
    } catch (err) {
      row.classList.add("bad"); row.querySelector("small").textContent = big.cancelled ? T("upload.cancelled") : err.data?.error === "need_plus" ? T("upload.need_plus") : T("common.error"); drawTray();
      throw err;
    }
  };

  // Full-screen things (an app or game in the frame, the book reader) turn Telegram's "Close" into "Back",
  // so nobody closes the whole of YanOS by mistake. Escape does the same on a computer.
  const backStack = [];
  const onTgBack = () => backStack[backStack.length - 1]?.();
  if (inTelegram) { try { tg.BackButton.onClick(onTgBack); } catch (e) {} }
  Yan.pushBack = (fn) => { backStack.push(fn); if (inTelegram) { try { tg.BackButton.show(); } catch (e) {} } };
  Yan.popBack = (fn) => { const i = backStack.lastIndexOf(fn); if (i >= 0) backStack.splice(i, 1); if (inTelegram && !backStack.length) { try { tg.BackButton.hide(); } catch (e) {} } };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && backStack.length && !document.querySelector(".scrim")) onTgBack(); });

  /** A photo made smaller on the phone before it goes up (long side up to `max` px, JPEG). Keeps the original if that
   *  is already smaller, or if the browser can not read the format (e.g. HEIC outside Safari). */
  Yan.compressImage = async (file, max = 2560, quality = 0.85) => {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file));
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
      const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", quality));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.(png|webp|heic|heif|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
    } catch (e) { return file; }
  };
  /** Files dragged from the computer onto `el` (a page, a chat): a dashed frame while over it, then onFiles(files).
   *  The handler can be replaced by calling again (pages re-render into the same element). */
  Yan.dropFiles = (el, onFiles, hint) => {
    if (!el) return;
    el._onFiles = onFiles; el.dataset.dropHint = hint || T("upload.drop");
    if (el._dropOn) return;
    el._dropOn = true;
    let depth = 0;
    const has = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
    el.addEventListener("dragenter", (e) => { if (!has(e) || !el._onFiles) return; e.preventDefault(); depth++; el.classList.add("drop-on"); });
    el.addEventListener("dragover", (e) => { if (has(e) && el._onFiles) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    el.addEventListener("dragleave", (e) => { if (!has(e)) return; depth = Math.max(0, depth - 1); if (!depth) el.classList.remove("drop-on"); });
    el.addEventListener("drop", (e) => {
      if (!has(e) || !el._onFiles) return;
      e.preventDefault(); e.stopPropagation(); depth = 0; el.classList.remove("drop-on");
      const files = [...e.dataTransfer.files];
      if (files.length) el._onFiles(files);
    });
  };
  // a file dropped anywhere else must not make the browser leave YanOS to show it
  addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
  addEventListener("drop", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
  /** Choose the part of a photo for an avatar: a round frame, drag to move, wheel / slider / pinch to zoom.
   *  Resolves with a square JPEG blob (size × size), or null when cancelled. */
  Yan.cropImage = async (file, { size = 512 } = {}) => {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { try { bmp = await createImageBitmap(file); } catch (err) { snackbar(T("common.error")); return null; } }
    const V = 280, cover = Math.max(V / bmp.width, V / bmp.height);
    let k = cover, x = (V - bmp.width * k) / 2, y = (V - bmp.height * k) / 2;
    const clamp = () => { const w = bmp.width * k, h = bmp.height * k; x = Math.min(0, Math.max(V - w, x)); y = Math.min(0, Math.max(V - h, y)); };
    const draw = (cv) => {
      const c = cv.getContext("2d"), d = cv.width / V;
      c.clearRect(0, 0, cv.width, cv.height); c.drawImage(bmp, x * d, y * d, bmp.width * k * d, bmp.height * k * d);
      c.fillStyle = "rgba(0,0,0,.5)"; c.beginPath(); c.rect(0, 0, cv.width, cv.height); c.arc(cv.width / 2, cv.height / 2, cv.width / 2 - 2, 0, Math.PI * 2, true); c.fill();
      c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 2; c.beginPath(); c.arc(cv.width / 2, cv.height / 2, cv.width / 2 - 2, 0, Math.PI * 2); c.stroke();
    };
    const zoomTo = (nk, cx = V / 2, cy = V / 2) => { nk = Math.max(cover, Math.min(cover * 6, nk)); x = cx - (cx - x) * nk / k; y = cy - (cy - y) * nk / k; k = nk; clamp(); };
    const ok = await window.YanUI.sheet(`<h3>${esc(T("crop.title"))}</h3><div class="crop-box"><canvas width="${V * 2}" height="${V * 2}" style="width:${V}px;height:${V}px"></canvas></div>
      <input type="range" class="crop-zoom" min="100" max="600" value="100" aria-label="zoom"><div class="small" style="text-align:center">${esc(T("crop.hint"))}</div>
      <div class="buttons"><button class="btn flat" data-v="">${esc(T("common.cancel"))}</button><button class="btn" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => {
      const cv = box.querySelector("canvas"), rng = box.querySelector(".crop-zoom"), pts = new Map();
      let last = null, pinch = 0;
      draw(cv);
      const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * V / r.width, (e.clientY - r.top) * V / r.height]; };
      cv.style.touchAction = "none";
      cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); last = at(e); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
      cv.onpointermove = (e) => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, at(e));
        if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomTo(k * d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
        else { const p = at(e); x += p[0] - last[0]; y += p[1] - last[1]; last = p; clamp(); }
        rng.value = Math.round(100 * k / cover); draw(cv);
      };
      cv.onpointerup = cv.onpointercancel = (e) => { pts.delete(e.pointerId); pinch = 0; last = pts.size ? [...pts.values()][0] : null; };
      cv.addEventListener("wheel", (e) => { e.preventDefault(); const p = at(e); zoomTo(k * (e.deltaY < 0 ? 1.1 : 0.9), p[0], p[1]); rng.value = Math.round(100 * k / cover); draw(cv); }, { passive: false });
      rng.oninput = () => { zoomTo(cover * rng.value / 100); draw(cv); };
      box.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) close(b.dataset.v); });
    } });
    if (!ok) { bmp.close?.(); return null; }
    const out = document.createElement("canvas"); out.width = out.height = size;
    const d = size / V;
    out.getContext("2d").drawImage(bmp, x * d, y * d, bmp.width * k * d, bmp.height * k * d);
    bmp.close?.();
    return new Promise((r) => out.toBlob(r, "image/jpeg", 0.88));
  };
  /** Before uploading photos: offer to make them smaller (asked when there are big ones; over 20 MB without Storage+ always). */
  Yan.preparePhotos = async (files) => {
    const isPhoto = (f) => /^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type);
    const big = files.filter((f) => isPhoto(f) && f.size > 1.5 * 1024 * 1024);
    if (!big.length) return files;
    const must = (f) => f.size > 20 * 1024 * 1024 && !Yan.has("storage");
    const k = await Yan.actionSheet(T("upload.photos_q", { n: big.length }), [
      { key: "small", label: T("upload.compress"), sub: T("upload.compress_sub"), icon: K.G.tune },
      { key: "orig", label: T("upload.original"), sub: big.some(must) ? T("upload.original_big") : T("upload.original_sub"), icon: K.G.file }]);
    if (!k) return [];
    return Promise.all(files.map((f) => isPhoto(f) && (k === "small" || must(f)) ? Yan.compressImage(f) : f));
  };

  // ---- time in apps: seconds an app is open and visible, sent about once a minute (nothing about what you do in it) ----
  const usage = { app: null, since: 0 };
  function usageSend(app, seconds, open) {
    fetch("/api/usage", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "x-yanos": "1", "content-type": "application/json" },
      body: JSON.stringify({ app, seconds: Math.min(3600, Math.max(0, seconds)), open }) }).catch(() => {});
  }
  function usageFlush() {
    if (!usage.app || !usage.since) return;
    const secs = Math.round((Date.now() - usage.since) / 1000);
    usage.since = document.hidden ? 0 : Date.now();
    if (secs >= 1) usageSend(usage.app, secs, false);
  }
  Yan.usageStart = (app) => { if (usage.app === app) return; usageFlush(); usage.app = app; usage.since = Date.now(); usageSend(app, 0, true); };
  Yan.usageStop = () => { usageFlush(); usage.app = null; usage.since = 0; };
  document.addEventListener("visibilitychange", () => { if (document.hidden) usageFlush(); else if (usage.app) usage.since = Date.now(); });
  addEventListener("pagehide", usageFlush);
  setInterval(usageFlush, 60000);

  /** A video made smaller on the device before it goes up (up to `maxH` px high, ~2 Mbit/s). It is replayed into a
   *  canvas and recorded, so it takes about as long as the video itself; the Pi does no work. Falls back to the original. */
  Yan.compressVideo = (file, { maxH = 720, bitrate = 2_000_000, onProgress } = {}) => new Promise((resolve) => {
    const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mime = window.MediaRecorder && types.find((t) => MediaRecorder.isTypeSupported(t));
    if (!mime || !HTMLCanvasElement.prototype.captureStream) return resolve(file);
    const url = URL.createObjectURL(file), v = document.createElement("video");
    v.src = url; v.playsInline = true; v.preload = "auto";
    const done = (out) => { URL.revokeObjectURL(url); resolve(out && out.size < file.size ? out : file); };
    v.onerror = () => done(null);
    v.onloadedmetadata = async () => {
      try {
        const k = Math.min(1, maxH / Math.min(v.videoWidth, v.videoHeight || maxH));
        const cv = document.createElement("canvas"); cv.width = Math.round(v.videoWidth * k / 2) * 2; cv.height = Math.round(v.videoHeight * k / 2) * 2;
        const ctx = cv.getContext("2d"), stream = cv.captureStream(30);
        try {                                           // the sound goes into the recording, not to the speakers
          const ac = new (window.AudioContext || window.webkitAudioContext)(), dest = ac.createMediaStreamDestination();
          ac.createMediaElementSource(v).connect(dest); await ac.resume(); dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        } catch (e) { v.muted = true; }
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 96000 });
        const chunks = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = () => done(new File([new Blob(chunks, { type: mime.split(";")[0] })], file.name.replace(/\.[^.]+$/, "") + (mime.includes("mp4") ? ".mp4" : ".webm"), { type: mime.split(";")[0] }));
        const draw = () => { if (v.ended || v.paused) return; ctx.drawImage(v, 0, 0, cv.width, cv.height); onProgress?.(v.currentTime / (v.duration || 1)); requestAnimationFrame(draw); };
        v.onended = () => setTimeout(() => rec.state !== "inactive" && rec.stop(), 150);
        rec.start(1000); await v.play(); draw();
      } catch (e) { done(null); }
    };
  });

  var avatarV = Date.now();                       // a new own photo shows at once (not the cached one)
  const cleanup = () => { document.querySelectorAll(".scrim, .viewer").forEach((n) => n.remove()); state.timers.forEach(clearInterval); state.timers = []; Yan.onLeave?.(); Yan.onLeave = null; app.onclick = null; app.onchange = null; app.onsubmit = null; app.oninput = null; };
  Yan.every = (fn, ms) => { state.timers.push(setInterval(fn, ms)); };

  const tOr = (key, other) => { const v = T(key); return v && v !== key ? v : other; };
  const appTitle = (a) => a.kind === "project" ? tOr(`app.${a.id}.title`, a.title || a.id.slice(2)) : a.kind === "link" || a.kind === "static" ? (a.title || a.id) : T(`app.${a.id}.title`);
  Yan.appTitle = (id) => { const a = state.apps.find((x) => x.id === id); return a ? appTitle(a) : T(`app.${id}.title`); };

  // ---- per-user prefs (appearance, bottom bar, home widgets) ----
  const OLD_TABS = [["todo", "notes", "music", "menu"]];
  const WIDGETS = ["today", "assistant", "chat", "tasks", "calendar", "mail", "books", "links", "finance", "nutrition", "sport"];
  const PREF_DEFAULT = { theme: "auto", accent: "", palette: "", icons: "", chatBg: "", chatBubble: "", chatPic: "", tabs: ["todo", "notes", "music", "drive"], widgets: ["today", "assistant", "tasks", "calendar"], taskWidget: { list: "", count: 5 }, introSound: "on" };
  const ACCENTS = ["", "#2f6fed", "#0a84ff", "#1f9d55", "#34c759", "#0f9f8f", "#00a3bf", "#d98200", "#ff9500", "#e5484d", "#ff2d55", "#d6409f", "#8e4ee0", "#5856d6", "#a2845e", "#111216"];
  const PALETTES = ["", "ocean", "forest", "sunset", "graphite", "lavender", "sand"];
  const CHAT_BGS = ["", "dots", "grid", "waves", "doodle", "ocean", "sunset", "mint", "night"];
  const BUBBLES = ["", "#1f9d55", "#8e4ee0", "#d6409f", "#ff9500", "#0f9f8f", "#3a3d44"];
  const prefsDb = docs("prefs", "ui");
  let chatPicUrl = "";            // the own chat background is kept apart (it is big; the settings stay small and quick)
  async function loadPrefs() {
    try {
      const all = await prefsDb.list();
      state.prefs = { ...PREF_DEFAULT, ...(all.find((x) => x.id === "ui") || {}) };
      chatPicUrl = (all.find((x) => x.id === "chatpic") || {}).url || "";
      if (state.prefs.chatPic && state.prefs.chatPic.length > 10) { chatPicUrl = state.prefs.chatPic; state.prefs.chatPic = "1"; }   // older place of the picture
    }
    catch { state.prefs = { ...PREF_DEFAULT }; }
    if (OLD_TABS.some((t) => JSON.stringify(t) === JSON.stringify(state.prefs.tabs))) state.prefs.tabs = PREF_DEFAULT.tabs;
    applyPrefs();
  }
  async function savePrefs(patch) {
    state.prefs = { ...state.prefs, ...patch };
    applyPrefs(); drawNav();
    const { id, _created, _updated, ...data } = state.prefs;
    await prefsDb.put("ui", data);
  }
  Yan.prefs = () => state.prefs;
  Yan.savePrefs = savePrefs;
  function applyPrefs() {
    const p = state.prefs || PREF_DEFAULT, root = document.documentElement;
    window.YanUI.setTheme(p.theme);
    if (p.accent) root.style.setProperty("--accent", p.accent); else root.style.removeProperty("--accent");
    root.dataset.palette = p.palette || "";                 // a ready-made look: page and card colours with its own accent
    root.dataset.icons = p.icons || "";
    root.dataset.chatbg = p.chatPic && chatPicUrl ? "pic" : (p.chatBg || "");
    if (p.chatPic && chatPicUrl) root.style.setProperty("--chat-pic", `url("${chatPicUrl}")`); else root.style.removeProperty("--chat-pic");
    if (p.chatBubble) root.style.setProperty("--bubble", p.chatBubble); else root.style.removeProperty("--bubble");
  }

  // ---- navigation: bottom bar (phones) + sidebar (computers) ----
  const tabbar = document.createElement("nav"); tabbar.id = "tabbar";
  const sidebar = document.createElement("nav"); sidebar.id = "sidebar";
  document.body.append(tabbar, sidebar);
  const SYS = ["settings", "store"];
  const targetOf = (id) => SYS.includes(id) ? `#/${id}` : `#/a/${id}`;
  const labelOf = (id) => id === "menu" ? T("shell.all_apps") : id === "settings" ? T("settings.title") : id === "store" ? T("launcher.store") : Yan.appTitle(id);
  function currentTab() {
    const parts = location.hash.replace(/^#\/?/, "").split("/");
    return !parts[0] ? "home" : parts[0] === "a" ? parts[1] : parts[0];
  }
  /** The device: system, browser, phone or computer, touch — shown in the menu and used by games that need a mouse. */
  const device = (() => {
    const ua = navigator.userAgent || "", p = navigator.userAgentData?.platform || navigator.platform || "";
    const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(p) && navigator.maxTouchPoints > 1) ? "iOS"
      : /Win/i.test(p) ? "Windows" : /Mac/i.test(p) ? "macOS" : /CrOS/i.test(ua) ? "ChromeOS" : /Linux/i.test(p) ? "Linux" : "";
    const browser = inTelegram ? "Telegram" : /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
      : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || os === "iOS";
    return { os, browser, mobile, touch: navigator.maxTouchPoints > 0, mouse: matchMedia("(pointer: fine)").matches };
  })();
  Yan.device = device;
  const where = () => `${device.browser || T("shell.browser")} · ${device.os || T("shell.unknown_os")}`;
  // ---- spaces: "Personal" and each company the person works in (company chats and calendar live only there) ----
  state.orgs = [];
  Yan.reloadOrgs = async () => { state.orgs = (await api("/api/orgs").catch(() => ({ orgs: [] }))).orgs || []; Yan.orgsInfo = state.orgs; return state.orgs; };
  /** 0 = personal, otherwise the id of the company whose space is open. */
  Yan.space = () => {
    let v = 0;
    try { v = Number(localStorage.getItem("yanos-space")) || 0; } catch (e) {}
    return state.orgs.some((o) => o.id === v && o.live) ? v : 0;
  };
  Yan.spaceOrg = () => state.orgs.find((o) => o.id === Yan.space()) || null;
  Yan.setSpace = (id) => { try { localStorage.setItem("yanos-space", String(id || 0)); } catch (e) {} sidebar.dataset.html = ""; drawNav(); haptic("select"); Yan.refresh(); };
  const orgMark = (o) => o.logo_v ? `<img class="org-logo" src="/api/orgs/${o.id}/logo?v=${o.logo_v}" alt="">` : `<span class="org-logo" style="background:${esc(o.color || "#2f6fed")}">${esc((o.name || "?")[0].toUpperCase())}</span>`;
  Yan.orgMark = orgMark;
  /** The switch between the personal space and companies (shown only to people in a company). */
  const spaceSwitch = (cls = "") => state.orgs.filter((o) => o.live).length ? `<div class="space-sw ${cls}">
      <button class="${Yan.space() ? "" : "on"}" data-space="0">${svg("person")}<span>${esc(T("org.personal"))}</span></button>
      ${state.orgs.filter((o) => o.live).map((o) => `<button class="${Yan.space() === o.id ? "on" : ""}" data-space="${o.id}">${orgMark(o)}<span>${esc(o.name)}</span></button>`).join("")}</div>` : "";
  Yan.spaceSwitch = spaceSwitch;
  // the height that is really visible (the keyboard on phones takes the rest) — full-screen views use it
  const setVvh = () => document.documentElement.style.setProperty("--vvh", (window.visualViewport ? visualViewport.height : innerHeight) + "px");
  setVvh(); (window.visualViewport || window).addEventListener("resize", setVvh);
  // ---- photos in every viewer: wheel, pinch or double tap to zoom in, drag to look around, again to fit ----
  (function photoZoom() {
    const st = new WeakMap(), pts = new Map();
    let pinch = 0, pan = null, tap = 0, moved = false;
    const isPhoto = (el) => el && el.tagName === "IMG" && el.parentElement?.classList.contains("viewer-body");
    const S = (img) => { if (!st.has(img)) st.set(img, { k: 1, x: 0, y: 0 }); return st.get(img); };
    const apply = (img, anim) => {
      const s = S(img), w = img.clientWidth, h = img.clientHeight;
      s.k = Math.min(6, Math.max(1, s.k));
      if (s.k <= 1.01) { s.k = 1; s.x = 0; s.y = 0; }
      else { s.x = Math.min(0, Math.max(w - w * s.k, s.x)); s.y = Math.min(0, Math.max(h - h * s.k, s.y)); }
      img.style.transition = anim ? "transform .22s cubic-bezier(.2,.8,.2,1)" : "none";
      img.style.transformOrigin = "0 0";
      img.style.transform = s.k === 1 ? "" : `translate(${s.x}px, ${s.y}px) scale(${s.k})`;
      if (s.k > 1) img.dataset.zoomed = "1"; else delete img.dataset.zoomed;
    };
    const zoomAt = (img, cx, cy, nk, anim) => {
      const s = S(img), r = img.getBoundingClientRect();
      const lx = cx - (r.left - s.x), ly = cy - (r.top - s.y);          // the point under the finger stays under it
      nk = Math.min(6, Math.max(1, nk));
      s.x = lx - (lx - s.x) * nk / s.k; s.y = ly - (ly - s.y) * nk / s.k; s.k = nk;
      apply(img, anim);
    };
    const toggle = (img, cx, cy) => (S(img).k > 1 ? (S(img).k = 1, apply(img, true)) : zoomAt(img, cx, cy, 2.5, true));
    document.addEventListener("wheel", (e) => {
      if (!isPhoto(e.target)) return;
      e.preventDefault();
      zoomAt(e.target, e.clientX, e.clientY, S(e.target).k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)));
    }, { passive: false });
    document.addEventListener("dblclick", (e) => { if (isPhoto(e.target)) { e.preventDefault(); toggle(e.target, e.clientX, e.clientY); } });
    document.addEventListener("pointerdown", (e) => {
      if (!isPhoto(e.target)) return;
      const img = e.target;
      pts.set(e.pointerId, [e.clientX, e.clientY]); moved = false;
      try { img.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); pan = null; img.dataset.zoomed = "1"; }
      else if (S(img).k > 1) { pan = [e.clientX, e.clientY]; e.preventDefault(); }
    });
    document.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !isPhoto(e.target)) return;
      const img = e.target, prev = pts.get(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]) > 1) moved = true;
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoomAt(img, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, S(img).k * d / pinch); pinch = d;
        if (S(img).k === 1) img.dataset.zoomed = "1";                    // still pinching: no swipe to the next photo
      } else if (pan) {
        const s = S(img); s.x += e.clientX - pan[0]; s.y += e.clientY - pan[1]; pan = [e.clientX, e.clientY]; apply(img);
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      const img = isPhoto(e.target) ? e.target : null;
      if (pts.size < 2) pinch = 0;
      if (!pts.size) {
        pan = null;
        if (img) {
          if (e.pointerType === "touch" && !moved) {                     // a double tap
            if (Date.now() - tap < 300) { toggle(img, e.clientX, e.clientY); tap = 0; } else tap = Date.now();
          }
          setTimeout(() => apply(img), 0);
        }
      }
    };
    document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
  })();
  // ---- voxel avatars for games: "v:skin-hair-haircolour-eyes-hat-background", a block head drawn as pixels ----
  const VOX = {
    skin: ["#f6d3b3", "#e9b98f", "#c98e62", "#a0663f", "#6e4a2e", "#9bd17a", "#b5c7d6", "#f2c94c"],
    hairc: ["#2b2b2b", "#6b4226", "#a0662f", "#e2c069", "#c0392b", "#f5f5f5", "#6c5ce7", "#2e86de"],
    bg: ["#dfe8f5", "#ffe1c2", "#d9f2df", "#f6d6e8", "#e6e0ff", "#fff2b3", "#cfeff2", "#2b2f3a"],
  };
  const shadeHex = (h, k) => { const n = parseInt(h.slice(1), 16), f = (x) => Math.max(0, Math.min(255, Math.round(x * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  Yan.voxParts = { skin: 8, hair: 8, hairc: 8, eyes: 8, hat: 8, bg: 8 };
  Yan.voxAvatar = (spec, size = 40) => {
    const [sk, hs, hc, ey, ht, bg] = String(spec).slice(2).split("-").map(Number);
    const skin = VOX.skin[sk] || VOX.skin[0], hair = VOX.hairc[hc] || VOX.hairc[0], back = VOX.bg[bg] || VOX.bg[0];
    const g = Array.from({ length: 8 }, () => Array(8).fill(skin));
    const set = (r, c, col) => { if (r >= 0 && r < 8 && c >= 0 && c < 8) g[r][c] = col; };
    const row = (r, c0, c1, col) => { for (let c = c0; c <= c1; c++) set(r, c, col); };
    // hair
    if (hs === 1) { row(0, 0, 7, hair); row(1, 0, 7, hair); set(2, 0, hair); set(2, 7, hair); }
    if (hs === 2) { row(0, 0, 7, hair); row(1, 0, 7, hair); for (let r = 2; r < 7; r++) { set(r, 0, hair); set(r, 7, hair); } }
    if (hs === 3) { for (let c = 0; c < 8; c += 2) set(0, c, hair); row(1, 0, 7, hair); }
    if (hs === 4) { row(0, 0, 7, hair); row(1, 0, 7, hair); row(2, 0, 3, hair); set(3, 0, hair); }
    if (hs === 5) { for (let r = 0; r < 3; r++) { set(r, 3, hair); set(r, 4, hair); } }
    if (hs === 6) { row(0, 0, 7, hair); row(1, 0, 7, hair); for (let r = 2; r < 5; r++) { set(r, 0, hair); set(r, 7, hair); } }
    if (hs === 7) { row(0, 1, 6, hair); row(1, 0, 7, hair); set(2, 1, hair); set(2, 6, hair); }
    // eyes and mouth
    const dark = "#1d1d24", white = "#ffffff";
    if (ey === 0) { set(4, 2, dark); set(4, 5, dark); }
    if (ey === 1) { set(4, 1, white); set(4, 2, dark); set(4, 5, white); set(4, 6, dark); }
    if (ey === 2) { set(3, 2, dark); set(4, 1, dark); set(4, 3, dark); set(3, 5, dark); set(4, 4, dark); set(4, 6, dark); }
    if (ey === 3) { row(4, 1, 6, dark); set(4, 2, "#9fd3ff"); set(4, 5, "#9fd3ff"); }
    if (ey === 4) { row(4, 1, 6, "#28d7ff"); }
    if (ey === 5) { row(4, 1, 2, dark); row(4, 5, 6, dark); }
    if (ey === 6) { set(3, 1, dark); set(3, 2, dark); set(3, 5, dark); set(3, 6, dark); set(4, 2, dark); set(4, 5, dark); }
    if (ey === 7) { set(4, 2, "#ffd34d"); set(4, 5, "#ffd34d"); set(3, 2, "#ffe58a"); set(3, 5, "#ffe58a"); }
    row(6, 3, 4, shadeHex(skin, 0.7));
    // hats
    let top = hs ? hair : skin;
    if (ht === 1) { row(0, 0, 7, "#d23c3c"); row(1, 0, 7, "#d23c3c"); row(2, 0, 2, "#b02a2a"); top = "#d23c3c"; }
    if (ht === 2) { set(0, 1, "#ffd34d"); set(0, 3, "#ffd34d"); set(0, 4, "#ffd34d"); set(0, 6, "#ffd34d"); row(1, 1, 6, "#f5b800"); top = "#ffd34d"; }
    if (ht === 3) { row(0, 1, 6, "#33353d"); for (let r = 3; r < 6; r++) { set(r, 0, "#33353d"); set(r, 7, "#33353d"); } }
    if (ht === 4) { row(2, 0, 7, "#d23c3c"); }
    if (ht === 5) { set(0, 1, "#d9d9d9"); set(0, 6, "#d9d9d9"); }
    if (ht === 6) { row(0, 0, 7, "#2e86de"); row(1, 0, 7, "#2e86de"); row(2, 0, 7, "#1f6fbf"); top = "#2e86de"; }
    if (ht === 7) { set(1, 6, "#ff7eb6"); set(0, 6, "#ffd1e6"); set(1, 7, "#ffd1e6"); }
    const C = 3.6, X = 7, Y = 13;
    let px = "";
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) px += `<rect x="${(X + c * C).toFixed(1)}" y="${(Y + r * C).toFixed(1)}" width="${C + 0.15}" height="${C + 0.15}" fill="${g[r][c]}"/>`;
    const W8 = C * 8;
    return `<svg class="vox" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="12" fill="${back}"/>
      <path d="M${X} ${Y}l7 -7h${W8}l-7 7z" fill="${shadeHex(top.startsWith("#") ? top : "#888888", 1.12)}"/>
      <path d="M${X + W8} ${Y}l7 -7v${W8}l-7 7z" fill="${shadeHex(skin, 0.78)}"/>${px}</svg>`;
  };
  /** A game avatar: a voxel head ("v:...") or one of the old emoji. */
  Yan.gameAv = (a, size = 32) => String(a || "").startsWith("v:") ? Yan.voxAvatar(a, size) : `<span class="gav-emoji">${esc(a || "🎮")}</span>`;
  const randomVox = () => "v:" + Array.from({ length: 6 }, () => Math.floor(Math.random() * 8)).join("-");
  // ---- games: the player's nickname (asked once), results, leaderboards, full screen ----
  let gamePlayer = null;
  Yan.gamePlayer = async (ask = true) => {
    if (gamePlayer) return gamePlayer;
    const r = await api("/api/games/me").catch(() => null);
    if (r?.player) return (gamePlayer = { ...r.player, avatars: r.avatars });
    return ask ? Yan.editNick(r?.avatars || []) : null;
  };
  /** Choose (or change) the name other players see in leaderboards — never the Telegram name or the YanOS ID. */
  Yan.editNick = async (avatars) => {
    if (!avatars?.length) avatars = (await api("/api/games/me").catch(() => ({ avatars: ["🦊"] }))).avatars;
    let av = gamePlayer?.avatar || randomVox();
    const PARTS = Object.keys(Yan.voxParts);
    const voxOf = () => (String(av).startsWith("v:") ? av : "v:0-1-1-0-0-0");
    const builder = () => `<div class="vox-build"><div class="vox-prev">${Yan.voxAvatar(voxOf(), 96)}</div><div class="vox-rows">${PARTS.map((k, i) => `<div class="vox-row"><button type="button" data-vx="${i}:-1">‹</button><span>${esc(T(`games.vx_${k}`))}</span><button type="button" data-vx="${i}:1">›</button></div>`).join("")}
        <button type="button" class="btn flat" data-vxrand>${esc(T("games.vx_random"))}</button></div></div>`;
    for (;;) {
      const v = await window.YanUI.sheet(`<h3>${esc(T("games.nick_t"))}</h3><div class="small" style="margin-bottom:10px">${esc(T("games.nick_hint"))}</div>
        <div data-vxbox>${builder()}</div>
        <details class="vox-emoji"><summary>${esc(T("games.vx_emoji"))}</summary><div class="nick-avatars">${avatars.map((a) => `<button type="button" class="${a === av ? "on" : ""}" data-av="${a}">${a}</button>`).join("")}</div></details>
        <label class="field"><span>${esc(T("games.nick"))}</span><input name="nick" maxlength="20" value="${esc(gamePlayer?.nick || "")}" placeholder="${esc(T("games.nick_ph"))}" autocomplete="off"></label>
        <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
      { onOpen: (box, close) => {
        setTimeout(() => box.querySelector("[name=nick]").focus(), 150);
        box.addEventListener("click", (e) => {
          const a = e.target.closest("[data-av]"); if (a) { av = a.dataset.av; box.querySelectorAll("[data-av]").forEach((x) => x.classList.toggle("on", x === a)); return; }
          const vx = e.target.closest("[data-vx]");
          if (vx || e.target.closest("[data-vxrand]")) {
            if (vx) { const [i, d] = vx.dataset.vx.split(":").map(Number), parts = voxOf().slice(2).split("-").map(Number); parts[i] = (parts[i] + d + 8) % 8; av = "v:" + parts.join("-"); }
            else av = randomVox();
            box.querySelector("[data-vxbox]").innerHTML = builder(); box.querySelectorAll("[data-av]").forEach((x) => x.classList.remove("on")); return;
          }
          const b = e.target.closest("[data-v]"); if (b) close(b.dataset.v === "1" ? box.querySelector("[name=nick]").value.trim() : null);
        });
      } });
      if (v == null) return null;
      try { const r = await api("/api/games/me", { method: "PUT", body: { nick: v, avatar: av } }); gamePlayer = { ...r.player, avatars: r.avatars }; snackbar(T("common.saved")); return gamePlayer; }
      catch (e) { snackbar(T(e.data?.error === "taken" ? "games.nick_taken" : "games.nick_bad"), 4000); }
    }
  };
  Yan.gameScore = async (game, board, score, level = 0) => {
    if (!(await Yan.gamePlayer())) return null;
    const r = await api(`/api/games/${encodeURIComponent(game)}/score`, { method: "POST", body: { board, score, level } }).catch(() => null);
    (r?.achievements || []).forEach((a, i) => setTimeout(() => { snackbar(T("games.ach_new", { name: T(`ach.${a}.t`) }), 4000); haptic("ok"); }, 900 + i * 2200));
    return r;
  };
  Yan.gameTop = (game, board) => api(`/api/games/${encodeURIComponent(game)}/top?board=${encodeURIComponent(board)}`).then((r) => r.top).catch(() => []);
  /** A game takes the whole screen (no tab bar, no music chip); leaving the game gives everything back. */
  /** Games take the whole screen: no tab bar, no sidebar, the top bar slides away. A small handle at the top (or the mouse
   *  at the top edge, or a pull down) brings the bar back for a few seconds. */
  Yan.gameMode = (game) => {
    document.documentElement.classList.add("game-open");
    let handle = document.getElementById("game-handle"), hideT = 0;
    if (!handle) { handle = document.createElement("button"); handle.id = "game-handle"; handle.setAttribute("aria-label", T("shell.menu")); handle.innerHTML = svg("down"); document.body.appendChild(handle); }
    const show = () => { document.documentElement.classList.add("bar-shown"); clearTimeout(hideT); hideT = setTimeout(hide, 4500); };
    const hide = () => document.documentElement.classList.remove("bar-shown");
    handle.onclick = () => (document.documentElement.classList.contains("bar-shown") ? hide() : show());
    const edge = (e) => { if (e.clientY < 8) show(); };
    const onEsc = (e) => { if (e.key === "Escape" && !document.querySelector(".scrim")) show(); };    // Esc on a computer: the bar with the way back
    let y0 = null;
    const ts = (e) => { y0 = e.touches[0].clientY < 40 ? e.touches[0].clientY : null; };
    const te = (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 40) show(); y0 = null; };
    addEventListener("mousemove", edge, { passive: true }); addEventListener("keydown", onEsc); addEventListener("touchstart", ts, { passive: true }); addEventListener("touchend", te, { passive: true });
    const prevLeave = Yan.onLeave;
    Yan.onLeave = () => { prevLeave && prevLeave(); clearTimeout(hideT); hide(); handle.remove(); removeEventListener("mousemove", edge); removeEventListener("keydown", onEsc); removeEventListener("touchstart", ts); removeEventListener("touchend", te); };
    const ping = () => { if (!document.hidden) fetch(`/api/games/${encodeURIComponent(game)}/ping`, { method: "POST", credentials: "same-origin", headers: { "x-yanos": "1" } }).catch(() => {}); };
    ping(); const t = setInterval(ping, 60000);
    const prev = Yan.onLeave; Yan.onLeave = () => { prev && prev(); clearInterval(t); document.documentElement.classList.remove("game-open"); };
  };
  // ---- the bell: notices that stay until seen + live counters of chats and mail (asked every minute) ----
  var bell = { items: [], unread: 0, chat: 0, mail: 0 };     // var / function: bar() may draw the bell before this line has run
  function bellCount() { return bell ? bell.unread + bell.chat + bell.mail : 0; }
  async function pollBell() {
    if (document.hidden || !state.me) return;
    const r = await fetch("/api/notices", { credentials: "same-origin", cache: "no-store" }).then((x) => x.ok ? x.json() : null).catch(() => null);
    if (!r) return;
    Object.assign(bell, r);
    paintCounts();
  }
  /** The numbers on the bell and on the Chats / Mail icons (tab bar, sidebar, Home tiles). */
  function paintCounts() {
    const n = bellCount();
    document.querySelectorAll(".bell-btn").forEach((b) => {
      let i = b.querySelector(".bell-n");
      if (!n) { i?.remove(); return; }
      if (!i) { i = document.createElement("i"); i.className = "bell-n"; b.appendChild(i); }
      i.textContent = n > 99 ? "99+" : n;
    });
    for (const [id, c] of [["chat", bell.chat], ["mail", bell.mail]]) {
      document.querySelectorAll(`a[href="#/a/${id}"], [data-app="${id}"]`).forEach((el) => {
        let i = el.querySelector(":scope > .app-n");
        if (!c) { i?.remove(); return; }
        if (!i) { i = document.createElement("i"); i.className = "app-n"; el.appendChild(i); }
        i.textContent = c > 99 ? "99+" : c;
      });
    }
  }
  Yan.pollBell = pollBell;
  setInterval(pollBell, 60000);
  setTimeout(pollBell, 2500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollBell(); });
  const BELL_ICON = { update: "sparkle", chat_invite: "t_chat", cal_invite: "t_calendar", album_invite: "t_gallery", org_invite: "t_business", realms_turn: "t_realms" };
  const ago = (ts) => { const m = Math.round((Date.now() / 1000 - ts) / 60); return m < 1 ? T("bell.now") : m < 60 ? T("bell.min", { n: m }) : m < 1440 ? T("bell.hours", { n: Math.round(m / 60) }) : fmtDate(new Date(ts * 1000).toISOString().slice(0, 10)); };
  async function bellSheet() {
    await pollBell();
    const live = [bell.chat ? `<div class="row tappable with-icon" data-bgo="#/a/chat"><span class="row-icon">${svg("t_chat")}</span><div class="body"><div class="name">${esc(T("bell.chats", { n: bell.chat }))}</div></div><div class="value"><i class="count-pill">${bell.chat}</i></div></div>` : "",
      bell.mail ? `<div class="row tappable with-icon" data-bgo="#/a/mail"><span class="row-icon">${svg("t_mail")}</span><div class="body"><div class="name">${esc(T("bell.mail", { n: bell.mail }))}</div></div><div class="value"><i class="count-pill">${bell.mail}</i></div></div>` : ""].join("");
    const items = bell.items.map((it) => `<div class="row tappable with-icon bell-item ${it.read ? "" : "new"}" data-bid="${it.id}" data-burl="${esc(it.url || "")}">
        <span class="row-icon">${svg(BELL_ICON[it.kind] || "bell")}</span><div class="body"><div class="name">${esc(T(`bell.k_${it.kind}`, it.data || {}))}</div><div class="sub">${esc(ago(it.ts))}</div></div>${it.read ? "" : '<i class="bell-dot"></i>'}</div>`).join("");
    await Yan.sheet(`<div class="bell-sheet"><h3>${esc(T("bell.title"))}${bellCount() ? `<button class="link" data-ball>${esc(T("bell.read_all"))}</button>` : ""}</h3>
      ${live ? `<div class="sheet-list">${live}</div>` : ""}
      ${items ? `<div class="sheet-list">${items}</div>` : !live ? `<div class="empty">${esc(T("bell.empty"))}</div>` : ""}
      <div class="bell-foot"><span>YanOS ${esc(versionLabel())}</span><button class="btn flat" data-bcheck>${svg("refresh")}${esc(T("bell.check"))}</button></div></div>`,
    { onOpen: (box, close) => box.addEventListener("click", async (e) => {
      const g = e.target.closest("[data-bgo]");
      if (g) { close(); Yan.go(g.dataset.bgo); return; }
      if (e.target.closest("[data-ball]")) { await api("/api/notices/read", { method: "POST", body: { all: true } }); bell.items.forEach((i) => { i.read = true; }); bell.unread = bell.chat = bell.mail = 0; paintCounts(); close(); return; }
      if (e.target.closest("[data-bcheck]")) { close(); return checkBuild(true); }
      const it = e.target.closest("[data-bid]");
      if (it) {
        api("/api/notices/read", { method: "POST", body: { ids: [Number(it.dataset.bid)] } }).catch(() => {});
        const n = bell.items.find((x) => x.id === Number(it.dataset.bid)); if (n && !n.read) { n.read = true; bell.unread = Math.max(0, bell.unread - 1); paintCounts(); }
        close();
        if (it.dataset.burl) location.hash = it.dataset.burl.replace(/^\/?#/, "#");
      }
    }) });
  }

  // ---- a new version on the server: "Reload now" or "In 5 minutes" ----
  let laterUntil = 0;
  async function checkBuild(manual) {
    if (!manual && (document.hidden || Date.now() < laterUntil || document.getElementById("newver"))) return;
    const r = await fetch("/api/build", { credentials: "same-origin", cache: "no-store" }).then((x) => x.ok ? x.json() : null).catch(() => null);
    if (manual && !r) return snackbar(T("bell.offline"));
    if (!r?.build || r.build === document.body.dataset.build || document.body.dataset.build === "__V__") { if (manual) snackbar(T("bell.latest", { v: versionLabel() })); return; }
    document.getElementById("newver")?.remove();
    const b = document.createElement("div"); b.id = "newver";
    b.innerHTML = `<span>${svg("sparkle")}${esc(T("update.ready"))}</span><button class="btn" data-now>${esc(T("update.now"))}</button><button class="btn flat" data-later>${esc(T("update.later"))}</button>`;
    b.onclick = (e) => {
      if (e.target.closest("[data-now]")) location.reload();
      if (e.target.closest("[data-later]")) { laterUntil = Date.now() + 5 * 60000; b.remove(); }
    };
    document.body.appendChild(b);
  }
  setInterval(checkBuild, 3 * 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkBuild, 1500); });
  // a profile photo that can not be loaded (no Telegram photo, privacy) leaves the letter avatar visible, everywhere
  document.addEventListener("error", (e) => { if (e.target.tagName === "IMG" && e.target.parentElement?.classList.contains("av-wrap")) e.target.remove(); }, true);
  document.addEventListener("click", (e) => { const s = e.target.closest("[data-space]"); if (s) { e.preventDefault(); Yan.setSpace(Number(s.dataset.space)); } });

  function drawNav() {
    const cur = currentTab();
    const tabs = (state.prefs?.tabs || PREF_DEFAULT.tabs).filter((id) => SYS.includes(id) || state.apps.some((a) => a.id === id));
    while (tabs.length < 4) tabs.push(["store", "settings", ...(state.home || [])].find((x) => !tabs.includes(x) && (SYS.includes(x) || state.apps.some((a) => a.id === x))) || "store");
    const item = (id, label, href) => `<a class="tab-item ${cur === id ? "on" : ""}" href="${href}">${svg("t_" + id)}<span>${esc(label)}</span></a>`;
    const tb = [item(tabs[0], labelOf(tabs[0]), targetOf(tabs[0])), item(tabs[1], labelOf(tabs[1]), targetOf(tabs[1])), item("home", T("shell.home"), "#/"),
      item(tabs[2], labelOf(tabs[2]), targetOf(tabs[2])), item(tabs[3], labelOf(tabs[3]), targetOf(tabs[3]))].join("");
    if (tabbar.dataset.html !== tb) { tabbar.innerHTML = tb; tabbar.dataset.html = tb; }
    if (!Yan.wide()) return;
    const byId = Object.fromEntries(state.apps.map((a) => [a.id, a]));
    const order = (state.home || []).filter((id) => byId[id]);     // the same apps and order as on Home; edited with the pencil
    const sb = `<div class="sb-brand"><img src="/_yanos/icon-192.png" alt="">YanOS</div>${spaceSwitch("sb")}
      <a class="sb-item ${cur === "home" ? "on" : ""}" href="#/">${svg("t_home")}${esc(T("shell.home"))}</a>
      <div class="sb-sect">${esc(T("home.apps"))}<button class="sb-edit" data-act="arrange" title="${esc(T("home.arrange"))}" aria-label="${esc(T("home.arrange"))}">${svg("edit")}</button></div>
      ${order.map((id) => `<a class="sb-item ${cur === id ? "on" : ""}" href="#/a/${encodeURIComponent(id)}">${appAvatar(byId[id])}${esc(appTitle(byId[id]))}</a>`).join("")}
      <div class="sb-sect">YanOS</div>
      <a class="sb-item ${cur === "store" ? "on" : ""}" href="#/store">${svg("t_store")}${esc(T("launcher.store"))}</a>
      <a class="sb-item ${cur === "settings" ? "on" : ""}" href="#/settings">${svg("t_settings")}${esc(T("settings.title"))}</a>
      <a class="sb-item ${cur === "help" ? "on" : ""}" href="#/help">${svg("t_help")}${esc(T("help.title"))}</a>
      <a class="sb-item" data-act="support">${svg("send")}${esc(T("support.title"))}</a>
      ${state.me?.is_owner ? `<a class="sb-item" data-act="admin">${svg("t_admin")}${esc(T("launcher.admin"))}</a>` : ""}
      <div class="sb-foot"><span class="where">${svg(inTelegram ? "telegram" : "web")}${esc(where())}</span><br><a data-go="#/about" style="color:inherit;cursor:pointer">YanOS ${esc(versionLabel())}</a></div>`;
    if (sidebar.dataset.html !== sb) { sidebar.innerHTML = sb; sidebar.dataset.html = sb; }
    paintCounts();
  }
  tabbar.addEventListener("click", () => haptic("select"));
  sidebar.addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]"); if (a) { e.preventDefault(); onAction(a.dataset.act); }
    const g = e.target.closest("[data-go]"); if (g) Yan.go(g.dataset.go);
  });
  matchMedia("(min-width: 900px)").addEventListener("change", () => { sidebar.dataset.html = ""; drawNav(); });

  // ---- top menu ----
  const topmenu = document.createElement("div");
  topmenu.id = "topmenu";
  document.body.appendChild(topmenu);
  function openMenu() {
    const me = state.me;
    topmenu.innerHTML = `<div class="tm-scrim" data-close></div><div class="tm-panel">
      <div class="tm-head"><b>YanOS</b><span class="where">${svg(inTelegram ? "telegram" : "web")}${esc(where())}</span>
        <button class="icon-btn tm-close" data-close aria-label="close">${svg("close")}</button></div>
      <button class="tm-me" data-go="#/profile"><div class="av-wrap">${avatar(me.nickname, me.yanos_id, true)}<img src="/api/avatar/${me.tg_id}?v=${avatarV}" alt=""></div>
        <div><b>${esc(me.nickname)}</b><span>YanOS ID ${esc(me.yanos_id)}</span></div>${svg("right")}</button>
      ${spaceSwitch("menu")}
      <div class="tm-list">
        <div class="tm-sect">${esc(T("menu.me"))}</div>
        <button data-go="#/profile">${svg("person")}<span>${esc(T("profile.title"))}</span><small>${esc(T("menu.profile_sub"))}</small></button>
        <button data-go="#/settings/look">${svg("tune")}<span>${esc(T("look.title"))}</span><small>${esc(T("look.sub"))}</small></button>
        <button data-go="#/settings">${svg("t_settings")}<span>${esc(T("settings.title"))}</span><small>${esc(T("menu.settings_sub"))}</small></button>
        ${state.apps.some((a) => a.id === "gamecenter") ? `<button data-go="#/a/gamecenter">${svg("t_gamecenter")}<span>${esc(T("app.gamecenter.title"))}</span><small>${esc(T("app.gamecenter.desc"))}</small></button>` : ""}
        <div class="tm-sect">YanOS</div>
        <button data-go="#/store">${svg("t_store")}<span>${esc(T("launcher.store"))}</span></button>
        <button data-go="#/help">${svg("t_help")}<span>${esc(T("help.title"))}</span></button>
        <button data-act="support">${svg("send")}<span>${esc(T("support.title"))}</span></button>
        <button data-act="switch">${svg(inTelegram ? "web" : "telegram")}<span>${esc(inTelegram ? T("shell.open_web") : T("shell.open_telegram"))}</span></button>
        <button data-go="#/about">${svg("t_about")}<span>${esc(T("about.title"))}</span></button>
        ${me.is_owner ? `<button data-act="admin">${svg("t_admin")}<span>${esc(T("launcher.admin"))}</span></button>` : ""}
      </div>
      <div class="tm-foot"><span>© 2026 Yan Zhaltkevich</span><a data-act="terms">Terms</a></div></div>`;
    requestAnimationFrame(() => topmenu.classList.add("open"));
    document.querySelector(".menu-btn")?.classList.add("open");
  }
  const closeDrawer = () => { topmenu.classList.remove("open"); document.querySelector(".menu-btn")?.classList.remove("open"); };
  topmenu.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { closeDrawer(); Yan.go(go.dataset.go); return; }
    if (e.target.closest("[data-close]")) closeDrawer();
    const act = e.target.closest("[data-act]");
    if (act) { closeDrawer(); onAction(act.dataset.act); }
  });

  // ---- quick add helpers used by the home widgets and apps ----
  const remindAt = (date, time, minutes) => {
    if (minutes === "" || minutes == null || !date) return null;
    return Math.floor(new Date(`${date}T${time || "09:00"}:00`).getTime() / 1000) - Number(minutes) * 60;
  };
  Yan.remindAt = remindAt;
  Yan.remindOptions = () => [["", T("calendar.no_remind")], ["0", T("calendar.at_time")], ["10", T("calendar.min", { n: 10 })],
    ["30", T("calendar.min", { n: 30 })], ["60", T("calendar.hour")], ["1440", T("calendar.day")]];
  async function quickEvent(date) {
    const v = await form(T("calendar.quick"), [
      { key: "title", label: T("calendar.title"), required: true },
      { key: "date", label: T("calendar.date"), type: "date", required: true, half: true },
      { key: "time", label: T("calendar.time"), type: "time", half: true },
      { key: "remind", label: T("calendar.remind"), type: "select", options: Yan.remindOptions() },
    ], { date: date || today(), remind: "" }, { ok: T("common.add") });
    if (!v) return null;
    const ev = await docs("calendar", "events").create({ title: v.title, date: v.date, time: v.time || "", end: "", notes: "", color: "",
      remind: v.remind, remind_at: remindAt(v.date, v.time, v.remind) });
    haptic("ok"); snackbar(T("calendar.added", { date: fmtDate(v.date, { weekday: "short", day: "numeric", month: "short" }) }));
    return ev;
  }
  Yan.quickEvent = quickEvent;
  async function quickTask(list = "") {
    const v = await form(T("todo.new"), [{ key: "title", label: T("todo.title"), required: true },
      { key: "due", label: T("todo.due"), type: "date", half: true }, { key: "priority", label: T("todo.priority"), type: "select", half: true,
        options: [["0", T("todo.p0")], ["1", T("todo.p1")], ["2", T("todo.p2")], ["3", T("todo.p3")]] }], { priority: "0" }, { ok: T("common.add") });
    if (!v) return null;
    const t = await docs("todo", "tasks").create({ title: v.title, due: v.due || "", priority: Number(v.priority) || 0, list, done: false, subtasks: [] });
    haptic("ok"); return t;
  }
  Yan.quickTask = quickTask;

  function miniMonth(first, marks, lang) {
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; })
      .filter((d, i) => i < 35 || d.getMonth() === first.getMonth());
    const dows = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: "narrow" }));
    return `<div class="minical"><div class="mc-title">${esc(first.toLocaleDateString(lang, { month: "long", year: "numeric" }))}</div>
      <div class="mc-grid">${dows.map((d) => `<i class="mc-dow">${esc(d)}</i>`).join("")}
      ${days.map((d) => { const k = isoDay(d); return `<i class="${d.getMonth() !== first.getMonth() ? "o" : ""} ${k === today() ? "t" : ""} ${marks[k] ? "m" : ""}">${d.getDate()}</i>`; }).join("")}</div></div>`;
  }

  // Calendar occurrences (repeating events expand into the days they fall on) — shared with the calendar app.
  function occurs(ev, day) {
    if (ev.date === day) return true;
    if (!ev.repeat || ev.date > day || (ev.until && day > ev.until)) return false;
    const a = new Date(ev.date + "T12:00:00"), b = new Date(day + "T12:00:00");
    if (ev.repeat === "daily") return true;
    if (ev.repeat === "weekdays") return b.getDay() % 6 !== 0;
    if (ev.repeat === "weekly") return Math.round((b - a) / 864e5) % 7 === 0;
    if (ev.repeat === "monthly") return a.getDate() === b.getDate();
    if (ev.repeat === "yearly") return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
    return false;
  }
  Yan.occurs = occurs;
  Yan.eventsOn = (events, day) => events.filter((e) => occurs(e, day)).sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));

  // ---- home: "Today" (widgets) and "Apps" — tabs on top on phones, side by side on computers ----
  const PER_PAGE = 500;      // one "Apps" tab with every icon (several numbered pages only confused people)
  let homePage = 0;
  try { homePage = Number(sessionStorage.getItem("yanos-home-page")) || 0; } catch (e) {}
  const loadDocs = (appId, coll) => Yan.installed(appId) ? docs(appId, coll).list().catch(() => []) : Promise.resolve([]);
  const W_NEED = { links: "links", assistant: "assistant", chat: "chat", tasks: "todo", calendar: "calendar", mail: "mail", books: "books", finance: "finance", nutrition: "calories", sport: "sport" };
  /** The widgets the user switched on, in their order. Nothing appears by itself: new widgets are added in Customize. */
  function widgetOrder() {
    const p = state.prefs || PREF_DEFAULT;
    return (p.widgets || PREF_DEFAULT.widgets).filter((w) => WIDGETS.includes(w));
  }

  const todayHead = () => `<div class="today-head"><div class="d">${esc(new Date().toLocaleDateString(state.me.lang, { weekday: "long", day: "numeric", month: "long" }))}</div>
    <div class="t">${esc(T("home.today"))}</div></div>`;

  async function widgetsHtml() {
    const p = state.prefs, me = state.me, now = new Date(), d0 = today();
    const order = widgetOrder().filter((w) => !W_NEED[w] || Yan.installed(W_NEED[w]));
    const on = (w) => order.includes(w);
    const [events, tasks, tx, meals, workouts, fsettings, mail, shelf] = await Promise.all([
      loadDocs("calendar", "events"), loadDocs("todo", "tasks"), on("finance") ? loadDocs("finance", "tx") : [],
      on("nutrition") ? loadDocs("calories", "meals") : [], on("sport") || on("nutrition") ? loadDocs("sport", "workouts") : [],
      on("finance") ? loadDocs("finance", "settings") : [],
      on("mail") ? api("/api/mail/summary").catch(() => null) : null, on("books") ? loadDocs("books", "shelf") : []]);
    const chats = on("chat") ? (await api("/api/chat").catch(() => ({ chats: [] }))).chats : [];
    let linksHtml = "";
    if (on("links")) { try { await loadApp("links"); linksHtml = await Yan.apps.links.widget(); } catch (e) { /* the widget stays empty */ } }
    const open = tasks.filter((t) => !t.done);
    const W = {};
    W.today = () => {
      const evs = Yan.eventsOn(events, d0);
      const due = open.filter((t) => t.due && t.due <= d0);
      return `${Yan.wide() ? "" : todayHead()}
        ${evs.length || due.length ? `<div class="section">${evs.map((e) => `<div class="widget-row" data-go="#/a/calendar"><span class="time-chip">${esc(e.time || T("calendar.all_day_short"))}</span>
            <span class="bullet" style="background:${esc(e.color || "var(--accent)")}"></span><div class="body"><div class="name">${esc(e.title)}</div>${e.location ? `<div class="sub">${esc(e.location)}</div>` : ""}</div></div>`).join("")}
          ${due.map((t) => `<div class="widget-row"><span class="check-round ${t.priority ? "p" + t.priority : ""}" data-hometask="${esc(t.id)}"></span>
            <div class="body" data-go="#/a/todo"><div class="name">${esc(t.title)}</div><div class="sub" style="color:${t.due < d0 ? "var(--red)" : "var(--text-3)"}">${esc(t.due < d0 ? T("todo.overdue") : T("home.due_today"))}</div></div></div>`).join("")}</div>`
          : `<div class="section"><div class="empty">${esc(T("home.free_day"))}</div></div>`}`;
    };
    W.assistant = () => `<div class="section">${K.sectionHead(T("app.assistant.title"), `<button class="mini-btn" data-go="#/a/assistant">${esc(T("home.open"))}</button>`)}
        <form class="ask-w" data-ask><span>${svg("sparkle")}</span><input name="q" placeholder="${esc(T("assistant.placeholder"))}" autocomplete="off" enterkeyhint="send">
          <button aria-label="send">${svg("send")}</button></form>
        <div class="chips">${["assistant.i_today", "assistant.i_task", "assistant.i_money"].map((k) => `<button class="chip-btn" data-askidea="${esc(T(k))}">${esc(T(k))}</button>`).join("")}</div></div>`;
    W.chat = () => {
      const unread = chats.filter((c) => c.unread), shown = (unread.length ? unread : chats).slice(0, 3);
      if (!chats.length) return "";
      return `<div class="section">${K.sectionHead(T("app.chat.title"), unread.length ? `<span class="count-pill">${unread.reduce((n, c) => n + c.unread, 0)}</span>` : "")}
        ${shown.map((c) => `<div class="widget-row" data-go="#/a/chat/${encodeURIComponent(c.id)}">${avatar(c.title, c.kind === "dm" ? c.peer : c.id)}
          <div class="body"><div class="name">${esc(c.title)}</div><div class="sub">${esc(c.last ? (c.last.mine ? T("chat.you") + ": " : c.kind !== "dm" ? c.last.name + ": " : "") + c.last.text : "")}</div></div>
          ${c.unread ? `<span class="count-pill">${c.unread}</span>` : ""}</div>`).join("")}
        <button class="home-more" data-go="#/a/chat">${esc(T("chat.all"))}</button></div>`;
    };
    W.tasks = () => {
      const cfg = { ...PREF_DEFAULT.taskWidget, ...(p.taskWidget || {}) };
      const list = open.filter((t) => !cfg.list || t.list === cfg.list).filter((t) => !on("today") || !(t.due && t.due <= d0))
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || String(a.due || "9999").localeCompare(String(b.due || "9999")) || (a._created - b._created)).slice(0, cfg.count);
      return `<div class="section">${K.sectionHead(T("app.todo.title"), `<button class="mini-btn" data-quick="task">${svg("add")}${esc(T("todo.task"))}</button>`)}
        ${list.map((t) => { const subs = t.subtasks || [], done = subs.filter((x) => x.done).length;
          return `<div class="widget-row"><span class="check-round ${t.priority ? "p" + t.priority : ""}" data-hometask="${esc(t.id)}"></span>
          <div class="body" data-go="#/a/todo"><div class="name">${esc(t.title)}</div>${t.due || subs.length ? `<div class="sub">${esc([t.due ? fmtDate(t.due) : "", subs.length ? `${done}/${subs.length}` : ""].filter(Boolean).join(" · "))}</div>` : ""}</div></div>
          ${subs.length ? `<div class="w-subs">${subs.map((x, i) => [x, i]).filter(([x]) => !x.done).slice(0, 3).map(([x, i]) => `<div class="sub-row" data-homesub="${esc(t.id)}:${i}"><span class="check-round sm"></span><span>${esc(x.title)}</span></div>`).join("")}</div>` : ""}`; }).join("") || empty(T("todo.empty"))}
        <button class="home-more" data-go="#/a/todo">${esc(T("home.all_tasks"))}${open.length ? ` · ${open.length}` : ""}</button></div>`;
    };
    W.calendar = () => {
      const marks = {};
      const m1 = new Date(now.getFullYear(), now.getMonth(), 1), m2 = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      for (let i = 0; i < 62; i++) { const day = addDays(isoDay(m1), i); if (events.some((e) => occurs(e, day))) marks[day] = 1; }
      const upcoming = [];
      for (let i = 1; i < 14 && upcoming.length < 3; i++) { const day = addDays(d0, i); for (const e of Yan.eventsOn(events, day)) if (upcoming.length < 3) upcoming.push({ ...e, _day: day }); }
      return `<div class="section">${K.sectionHead(T("app.calendar.title"), `<button class="mini-btn" data-quick="event">${svg("add")}${esc(T("calendar.event"))}</button>`)}
        <div class="mc-wrap" data-go="#/a/calendar">${miniMonth(m1, marks, me.lang)}${miniMonth(m2, marks, me.lang)}</div>
        ${upcoming.map((e) => `<div class="widget-row" data-go="#/a/calendar"><span class="time-chip">${esc(fmtDate(e._day, { day: "numeric", month: "short" }))}</span>
          <span class="bullet" style="background:${esc(e.color || "var(--accent)")}"></span><div class="body"><div class="name">${esc(e.title)}</div>${e.time ? `<div class="sub">${esc(e.time)}</div>` : ""}</div></div>`).join("")}</div>`;
    };
    W.mail = () => {
      if (!mail || !mail.accounts.length) return `<div class="section">${K.sectionHead(T("app.mail.title"))}
        <div class="widget-row" data-go="#/a/mail"><div class="body"><div class="name">${esc(T("mail.connect"))}</div><div class="sub">${esc(T("mail.connect_sub"))}</div></div></div></div>`;
      return `<div class="section">${K.sectionHead(T("app.mail.title"), mail.unread ? `<span class="count-pill">${mail.unread}</span>` : "")}
        ${mail.recent.slice(0, 3).map((m) => `<div class="widget-row" data-go="#/a/mail/${encodeURIComponent(m.acc)}/INBOX/${encodeURIComponent(m.uid)}">
          <span class="bullet" style="background:${m.seen ? "transparent" : "var(--accent)"}"></span>
          <div class="body"><div class="name">${esc(m.from)}</div><div class="sub">${esc(m.subject || T("mail.no_subject"))}</div></div></div>`).join("") || empty(T("mail.inbox_empty"))}
        <button class="home-more" data-go="#/a/mail">${esc(T("mail.open_inbox"))}</button></div>`;
    };
    W.links = () => linksHtml;
    W.books = () => {
      const b = shelf.filter((x) => x.opened && !x.finished).sort((a, b) => (b.opened || 0) - (a.opened || 0))[0];
      if (!b) return "";
      const pct = Math.round(100 * (b.progress?.total || 0));
      return `<div class="section">${K.sectionHead(T("books.continue"))}
        <div class="widget-row book-w" data-go="#/a/books/read/${encodeURIComponent(b.id)}">${bookCover(b, "bw-cover")}
          <div class="body"><div class="name">${esc(b.title)}</div><div class="sub">${esc(b.author || "")}</div>
          <div class="meter"><i style="width:${pct}%"></i></div><div class="sub">${pct}%</div></div></div></div>`;
    };
    W.finance = () => {
      const cur = (fsettings.find((s) => s.id === "main") || {}).currency || "PLN";
      const month = d0.slice(0, 7);
      const exp = tx.filter((t) => t.type === "expense" && String(t.date).startsWith(month)).reduce((s, t) => s + Number(t.amount || 0), 0);
      const inc = tx.filter((t) => t.type === "income" && String(t.date).startsWith(month)).reduce((s, t) => s + Number(t.amount || 0), 0);
      const budget = Number((fsettings.find((s) => s.id === "main") || {}).budget || 0);
      return `<div class="section" data-go="#/a/finance">${K.sectionHead(T("app.finance.title"), `<button class="mini-btn" data-quick="tx">${svg("add")}${esc(T("finance.expense"))}</button>`)}
        ${K.statCards([{ k: T("finance.spent_month"), v: K.money(exp, cur), meter: budget ? 100 * exp / budget : null, mcls: budget && exp > budget ? "bad" : "" },
          { k: T("finance.income_month"), v: K.money(inc, cur), color: "var(--green)" }], "cols2")}</div>`;
    };
    W.nutrition = () => {
      const items = meals.filter((m) => m.date === d0).flatMap((m) => m.items || []);
      const kcal = Math.round(items.reduce((s, i) => s + (Number(i.kcal) || 0), 0));
      const burned = Math.round(workouts.filter((w) => w.date === d0).reduce((s, w) => s + (Number(w.kcal) || 0), 0));
      return `<div class="section" data-go="#/a/calories">${K.sectionHead(T("app.calories.title"), `<button class="mini-btn" data-quick="meal">${svg("add")}${esc(T("calories.food_short"))}</button>`)}
        ${K.statCards([{ k: T("calories.eaten"), v: K.num(kcal), unit: "kcal" }, { k: T("sport.burned"), v: K.num(burned), unit: "kcal", color: burned ? "var(--orange)" : "" }], "cols2")}</div>`;
    };
    W.sport = () => {
      const weekStart = addDays(d0, -((now.getDay() + 6) % 7));
      const wk = workouts.filter((w) => w.date >= weekStart && w.date <= d0);
      return `<div class="section" data-go="#/a/sport">${K.sectionHead(T("app.sport.title"), `<button class="mini-btn" data-quick="workout">${svg("add")}${esc(T("sport.workout"))}</button>`)}
        ${K.statCards([{ k: T("sport.this_week"), v: String(wk.length) }, { k: T("sport.minutes"), v: K.num(wk.reduce((s, w) => s + (Number(w.minutes) || 0), 0)) }], "cols2")}</div>`;
    };
    const tip = (p.tips || {}).home ? "" : `<div class="tip"><div class="body"><b>${esc(T("home.tip_t"))}</b>${esc(T(Yan.wide() ? "home.tip_wide" : "home.tip"))}</div>
      <button class="icon-btn" data-tip="home" aria-label="close">${svg("close")}</button></div>`;
    const out = order.map((w) => W[w]?.() || "");
    if (out[0] && order[0] === "today") out.splice(1, 0, tip); else out.unshift(tip);
    out.push(`<button class="home-more" style="border:0" data-act="widgets">${svg("tune")}${esc(T("home.customize"))}</button>`);
    return out.join("");
  }

  /** Generated or real book cover (also used by the Books app). */
  function bookCover(b, cls = "") {
    if (b.cover) return `<div class="bcover ${cls}"><img src="/api/books/${encodeURIComponent(b.id)}/cover" alt="" loading="lazy"></div>`;
    const hue = [...String(b.title || "")].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
    return `<div class="bcover gen ${cls}" style="--h:${hue}"><b>${esc(b.title || "")}</b><small>${esc(b.author || "")}</small></div>`;
  }
  Yan.bookCover = bookCover;

  async function home() {
    const me = state.me;
    const data = await api("/api/apps");
    state.apps = data.apps; state.home = data.home; drawNav();
    const byId = Object.fromEntries(data.apps.map((a) => [a.id, a]));
    const tile = (a) => `<button class="tile" data-app="${esc(a.id)}">${appAvatar(a)}<span>${esc(appTitle(a))}</span><i class="tile-x" data-unpin="${esc(a.id)}">${svg("close")}</i></button>`;
    const byCat = state.prefs?.homeSort === "cat";
    const mine = data.home.map((id) => byId[id]).filter(Boolean);
    const tiles = byCat ? [] : mine.map(tile);
    tiles.push(`<button class="tile fixed" data-go="#/store">${appAvatar({ id: "store" })}<span>${esc(T("launcher.store"))}</span></button>`);
    tiles.push(`<button class="tile fixed" data-go="#/help">${appAvatar({ id: "help" })}<span>${esc(T("help.title"))}</span></button>`);
    if (me.is_owner) tiles.push(`<button class="tile fixed" data-act="admin">${appAvatar({ id: "admin" })}<span>${esc(T("launcher.admin"))}</span></button>`);
    tiles.push(`<button class="tile tile-add" data-pick>${'<div class="avatar ficon tile-plus">' + svg("add") + "</div>"}<span>${esc(T("common.add"))}</span></button>`);
    const widgets = await widgetsHtml();
    const appPages = [];
    if (byCat) appPages.push(tiles); else for (let i = 0; i < tiles.length; i += PER_PAGE) appPages.push(tiles.slice(i, i + PER_PAGE));
    const sortBtn = `<button class="mini-btn hs-sort" data-homesort title="${esc(T("home.sort_hint"))}">${svg(byCat ? "t_menu" : "edit")}<span class="ed-l">${esc(T(byCat ? "home.sort_cat" : "home.sort_mine"))}</span></button>`;
    const editBtns = `<button class="mini-btn" data-editapps>${svg("edit")}<span class="ed-l">${esc(T("home.edit"))}</span></button>
         <button class="mini-btn edit-done" data-editdone>${svg("check")}${esc(T("home.done"))}</button>`;
    const catSections = () => CATS.map((c) => [c, mine.filter((a) => (a.category || "apps") === c)]).filter(([, l]) => l.length)
      .map(([c, l]) => `<div class="hs-cat">${esc(T(`cat.${c}`))}</div><div class="tiles flat">${l.map(tile).join("")}</div>`).join("");
    const pages = [widgets, ...appPages.map((p, i) => `<div class="section">${K.sectionHead(T("home.apps") + (appPages.length > 1 ? ` · ${i + 1}` : ""), sortBtn + editBtns)}
      ${byCat ? catSections() + `<div class="hs-cat">YanOS</div>` : ""}<div class="tiles flat">${p.join("")}</div></div><div class="section-footer edit-hint">${esc(T(byCat ? "home.edit_hint_cat" : "home.edit_hint"))}</div>`)];
    if (!data.apps.length && !me.is_owner) pages[pages.length - 1] += `<div class="section-footer">${esc(T("launcher.no_apps"))}</div>`;
    const labels = [T("home.today"), ...appPages.map((_, i) => T("home.apps") + (appPages.length > 1 ? ` ${i + 1}` : ""))];
    homePage = Math.min(homePage, pages.length - 1);
    const so = Yan.spaceOrg();
    app.innerHTML = `<div class="page home-page">${bar(so ? so.name : T("shell.home"))}
      ${Yan.wide() ? "" : spaceSwitch("home")}
      ${so ? `<div class="org-quick">${orgMark(so)}<div class="oq-t"><b>${esc(so.name)}</b><span>${esc(T("org.space_hint"))}</span></div>
        <div class="oq-btns"><button class="btn flat" data-go="#/a/chat">${svg("t_chat")}${esc(T("org.chats"))}</button><button class="btn flat" data-go="#/a/calendar">${svg("t_calendar")}${esc(T("org.calendar"))}</button>
        <button class="btn flat" data-go="#/a/business">${svg("person")}${esc(T("org.team"))}</button>${so.modules?.time ? `<button class="btn flat" data-go="#/a/business/time">${svg("timer")}${esc(T("org.time"))}</button>` : ""}</div></div>` : ""}
      ${Yan.wide() ? todayHead() : ""}
      <div class="hswitch segmented">${labels.map((l, i) => `<button class="${i === homePage ? "on" : ""}" data-dot="${i}">${esc(l)}</button>`).join("")}</div>
      <div class="hpages">${pages.map((p) => `<section class="hpage">${p}</section>`).join("")}</div>
    </div>`;
    const strip = app.querySelector(".hpages"), hp = [...strip.children];
    const dots = [...app.querySelectorAll("[data-dot]")];
    // The strip is as tall as the page you look at (no empty space under a short page), and switching pages goes back to the top.
    const fit = () => { strip.style.height = Yan.wide() ? "" : hp[homePage].offsetHeight + "px"; };
    const show = (i, user) => {
      dots.forEach((d, k) => d.classList.toggle("on", k === i));
      if (i === homePage) return;
      homePage = i; fit();
      try { sessionStorage.setItem("yanos-home-page", String(i)); } catch (e) {}
      if (user !== false && scrollY > 0) scrollTo({ top: 0, behavior: "smooth" });
    };
    if (!Yan.wide()) strip.scrollLeft = homePage * strip.clientWidth;
    fit();
    const ro = new ResizeObserver(fit); hp.forEach((x) => ro.observe(x));
    Yan.onLeave = () => ro.disconnect();
    let settle;
    strip.addEventListener("scroll", () => {
      const i = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
      dots.forEach((d, k) => d.classList.toggle("on", k === i));
      clearTimeout(settle); settle = setTimeout(() => show(i), 90);
    }, { passive: true });
    if (!byCat) arrangeTiles(strip, () => [...strip.querySelectorAll(".tile[data-app]")].map((t) => t.dataset.app));   // by category the order is the categories
    const page = app.querySelector(".page");
    const ask = (text) => { if (!text.trim()) return; try { sessionStorage.setItem("yanos-ask", text.trim()); } catch (e) {} Yan.go("#/a/assistant"); };
    app.onsubmit = (e) => { if (e.target.matches("[data-ask]")) { e.preventDefault(); ask(e.target.q.value); } };
    app.onclick = async (e) => {
      const idea = e.target.closest("[data-askidea]");
      if (idea) return ask(idea.dataset.askidea);
      if (e.target.closest("[data-homesort]")) { haptic("select"); await savePrefs({ homeSort: byCat ? "" : "cat" }).catch(() => snackbar(T("common.error"))); return home(); }
      if (e.target.closest("[data-editapps]")) { page.classList.add("arranging"); haptic("light"); return; }
      if (e.target.closest("[data-editdone]")) { page.classList.remove("arranging"); haptic("light"); return; }
      const un = e.target.closest("[data-unpin]");
      if (un && page.classList.contains("arranging")) {
        await api(`/api/apps/${encodeURIComponent(un.dataset.unpin)}/uninstall`, { method: "POST", body: {} });
        un.closest(".tile").remove(); state.home = state.home.filter((x) => x !== un.dataset.unpin); drawNav(); haptic("light"); return;
      }
      if (e.target.closest("[data-pick]")) { if (await pickHomeApps()) { await Yan.refresh(); app.querySelector(".page")?.classList.add("arranging"); } return; }
      const dot = e.target.closest("[data-dot]");
      if (dot) { const i = Number(dot.dataset.dot); haptic("select"); strip.scrollTo({ left: i * strip.clientWidth, behavior: "smooth" }); show(i); return; }
      const tp = e.target.closest("[data-tip]");
      if (tp) { tp.closest(".tip").remove(); await savePrefs({ tips: { ...(state.prefs.tips || {}), [tp.dataset.tip]: 1 } }); return; }
      if (page.classList.contains("arranging")) return;   // while editing, taps never open apps
      const a = e.target.closest(".tile[data-app]");
      if (a) return Yan.go(`#/a/${encodeURIComponent(a.dataset.app)}`);
      const q = e.target.closest("[data-quick]");
      if (q) { e.stopPropagation(); if (await quickAdd(q.dataset.quick)) Yan.refresh(); return; }
      const wl = e.target.closest("[data-wlink]");
      if (wl) return Yan.apps.links?.widgetClick(wl.dataset.wlink);
      const hs = e.target.closest("[data-homesub]");
      if (hs) {                                   // a sub-task ticked on Home; the last one finishes the task
        const [id, i] = hs.dataset.homesub.split(":");
        const task = (await docs("todo", "tasks").list()).find((x) => x.id === id);
        if (!task) return;
        const subs = (task.subtasks || []).map((x) => ({ ...x }));
        subs[i].done = true;
        hs.classList.add("done"); hs.querySelector(".check-round").classList.add("on"); haptic("ok");
        const all = subs.every((x) => x.done), sorted = [...subs.filter((x) => !x.done), ...subs.filter((x) => x.done)];   // ticked ones go to the end
        await docs("todo", "tasks").put(task.id, { ...task, subtasks: sorted, ...(all ? { done: true, done_at: Math.floor(Date.now() / 1000) } : {}) });
        if (all) snackbar(T("todo.auto_done", { title: task.title }), 4000, { action: T("todo.undo"), onAction: async () => {
          await docs("todo", "tasks").put(task.id, { ...task, done: false, done_at: null }); Yan.refresh(); } });
        setTimeout(() => Yan.refresh(), 350); return;
      }
      const t = e.target.closest("[data-hometask]");
      if (t) {
        const task = (await docs("todo", "tasks").list()).find((x) => x.id === t.dataset.hometask);
        t.classList.add("on"); haptic("ok");
        await docs("todo", "tasks").put(task.id, { ...task, done: true, done_at: Math.floor(Date.now() / 1000) });
        t.closest(".widget-row").classList.add("row", "leaving");
        setTimeout(() => Yan.refresh(), 300); return;
      }
      const g = e.target.closest("[data-go]");
      if (g) Yan.go(g.dataset.go);
    };
  }

  /** Tick which of your apps live on the home screen (the rest stay in "All apps" with their data). */
  async function pickHomeApps() {
    const onHome = new Set(state.home);
    const res = await Yan.sheet(`<h3>${esc(T("home.add_apps"))}</h3><div class="small" style="margin-bottom:10px">${esc(T("home.pick_hint"))}</div>
      <div class="tiles pick-grid">${state.apps.map((a) => `<button class="tile ${onHome.has(a.id) ? "picked" : ""}" data-p="${esc(a.id)}">${appAvatar(a)}<span>${esc(appTitle(a))}</span>
        <i class="tile-check">${svg("check")}</i></button>`).join("")}</div>
      <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("home.done"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const p = e.target.closest("[data-p]");
      if (p) { p.classList.toggle("picked"); haptic("select"); return; }
      const b = e.target.closest("[data-v]");
      if (b) close(b.dataset.v === "1" ? [...box.querySelectorAll("[data-p].picked")].map((x) => x.dataset.p) : null);
    }) });
    if (!res) return false;
    for (const a of state.apps) {
      const want = res.includes(a.id);
      if (want !== onHome.has(a.id)) await api(`/api/apps/${encodeURIComponent(a.id)}/${want ? "install" : "uninstall"}`, { method: "POST", body: {} });
    }
    haptic("ok"); return true;
  }

  /** Your apps in a list: switch each on or off (Home and the sidebar) and move it up or down. */
  async function arrangeApps() {
    const on = new Set(state.home);
    const list = [...state.home.map((id) => state.apps.find((a) => a.id === id)).filter(Boolean), ...state.apps.filter((a) => !on.has(a.id))];
    const res = await Yan.sheet(`<h3>${esc(T("home.arrange"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("home.arrange_hint"))}</div>
      <div class="sheet-list">${list.map((a) => `<div class="row wcfg with-avatar" data-w="${esc(a.id)}">${appAvatar(a)}<div class="body"><div class="name">${esc(appTitle(a))}</div></div>
        <button class="icon-btn" data-mv="-1" aria-label="up">${svg("up")}</button><button class="icon-btn" data-mv="1" aria-label="down">${svg("down")}</button>
        <label class="switch"><input type="checkbox" ${on.has(a.id) ? "checked" : ""}><i></i></label></div>`).join("")}</div>
      <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const mv = e.target.closest("[data-mv]");
      if (mv) { const r = mv.closest("[data-w]"), sib = Number(mv.dataset.mv) < 0 ? r.previousElementSibling : r.nextElementSibling; if (sib) { Number(mv.dataset.mv) < 0 ? sib.before(r) : sib.after(r); haptic("select"); } return; }
      const b = e.target.closest("[data-v]");
      if (b) close(b.dataset.v === "1" ? [...box.querySelectorAll("[data-w]")].filter((r) => r.querySelector("input").checked).map((r) => r.dataset.w) : null);
    }) });
    if (!res) return;
    for (const a of state.apps) {
      const want = res.includes(a.id);
      if (want !== on.has(a.id)) await api(`/api/apps/${encodeURIComponent(a.id)}/${want ? "install" : "uninstall"}`, { method: "POST", body: {} });
    }
    await api("/api/apps/order", { method: "POST", body: { apps: res } });
    state.home = res; sidebar.dataset.html = ""; drawNav(); haptic("ok"); Yan.refresh();
  }

  async function quickAdd(kind) {
    if (kind === "task") return quickTask();
    if (kind === "event") return quickEvent();
    const mod = { tx: "finance", meal: "calories", workout: "sport" }[kind];
    await loadApp(mod);
    return Yan.apps[mod]?.quick?.();
  }

  /** "Edit" mode: drag icons straight away (no long press, so the phone never shows a link menu). */
  function arrangeTiles(box, order) {
    let drag = null, start = null, moved = false;
    const editing = () => box.closest(".page")?.classList.contains("arranging");
    const begin = (tile, x, y) => {
      const r = tile.getBoundingClientRect();
      const ghost = tile.cloneNode(true);
      ghost.classList.add("tile-ghost");
      Object.assign(ghost.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px" });
      document.body.appendChild(ghost);
      tile.classList.add("tile-hole");
      drag = { tile, ghost, dx: x - r.left, dy: y - r.top };
      haptic("light");
    };
    const move = (x, y) => {
      if (!drag) return;
      drag.ghost.style.left = x - drag.dx + "px"; drag.ghost.style.top = y - drag.dy + "px";
      drag.ghost.style.visibility = "hidden";
      const over = document.elementFromPoint(x, y)?.closest(".tile[data-app]");
      drag.ghost.style.visibility = "";
      if (over && over !== drag.tile && over.parentNode === drag.tile.parentNode) {
        const sib = [...over.parentNode.children];
        over.parentNode.insertBefore(drag.tile, sib.indexOf(drag.tile) < sib.indexOf(over) ? over.nextSibling : over);
        moved = true; haptic("select");
      }
    };
    const end = async () => {
      start = null;
      if (!drag) return;
      drag.ghost.remove(); drag.tile.classList.remove("tile-hole"); drag = null;
      if (moved) {
        moved = false;
        state.home = order();
        await api("/api/apps/order", { method: "POST", body: { apps: state.home } }).catch(() => {});
        drawNav();
      }
    };
    box.addEventListener("touchstart", (e) => {
      if (!editing() || e.target.closest("[data-unpin]")) return;
      const tile = e.target.closest(".tile[data-app]"); if (!tile) return;
      start = { tile, x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    box.addEventListener("touchmove", (e) => {
      if (!start) return;
      const t = e.touches[0];
      if (!drag && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 6) begin(start.tile, start.x, start.y);
      if (drag) { e.preventDefault(); move(t.clientX, t.clientY); }
    }, { passive: false });
    box.addEventListener("touchend", end);
    box.addEventListener("touchcancel", end);
    box.addEventListener("contextmenu", (e) => { if (e.target.closest(".tile")) e.preventDefault(); });
    box.addEventListener("mousedown", (e) => {
      if (!editing() || e.button !== 0 || e.target.closest("[data-unpin]")) return;
      const tile = e.target.closest(".tile[data-app]"); if (!tile) return;
      const sx = e.clientX, sy = e.clientY;
      const mm = (ev) => { if (!drag && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) begin(tile, sx, sy); move(ev.clientX, ev.clientY); };
      const mu = () => { document.removeEventListener("mousemove", mm); document.removeEventListener("mouseup", mu); end(); };
      document.addEventListener("mousemove", mm); document.addEventListener("mouseup", mu);
    });
  }

  /** Widgets on "Today": switch each on or off and move it up or down; the task widget picks a list and a count. */
  async function customizeHome() {
    const p = state.prefs, lists = Yan.has("todo") ? await docs("todo", "lists").list().catch(() => []) : [];
    const names = { today: T("home.today"), assistant: T("app.assistant.title"), chat: T("app.chat.title"), tasks: T("app.todo.title"), calendar: T("app.calendar.title"), mail: T("app.mail.title"), books: T("books.continue"), links: T("links.favs"),
      finance: T("app.finance.title"), nutrition: T("app.calories.title"), sport: T("app.sport.title") };
    const icons = { today: "today", assistant: "t_assistant", chat: "t_chat", tasks: "t_todo", calendar: "t_calendar", mail: "t_mail", books: "t_books", links: "t_links", finance: "t_finance", nutrition: "t_calories", sport: "t_sport" };
    const enabled = new Set(widgetOrder());
    const order = [...widgetOrder(), ...WIDGETS.filter((w) => !enabled.has(w))].filter((w) => !W_NEED[w] || Yan.installed(W_NEED[w]));
    const tw = { ...PREF_DEFAULT.taskWidget, ...(p.taskWidget || {}) };
    const rowHtml = (w) => `<div class="row wcfg" data-w="${w}"><span class="row-icon">${svg(icons[w])}</span><div class="body"><div class="name">${esc(names[w])}</div></div>
      <button class="icon-btn" data-mv="-1" aria-label="up">${svg("up")}</button><button class="icon-btn" data-mv="1" aria-label="down">${svg("down")}</button>
      <label class="switch"><input type="checkbox" ${enabled.has(w) ? "checked" : ""}><i></i></label></div>`;
    const res = await Yan.sheet(`<h3>${esc(T("home.customize"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("home.customize_sheet"))}</div>
      <div class="sheet-list" data-wl>${order.map(rowHtml).join("")}</div>
      ${Yan.has("todo") ? `<div class="field-row"><label class="field"><span>${esc(T("home.task_list"))}</span><select data-tlist><option value="">${esc(T("todo.all"))}</option>
        ${lists.map((l) => `<option value="${esc(l.id)}" ${tw.list === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>
        <label class="field"><span>${esc(T("home.task_count"))}</span><select data-tcount>${[3, 5, 8, 12].map((n) => `<option ${tw.count === n ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>` : ""}
      <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const mv = e.target.closest("[data-mv]");
      if (mv) {
        const r = mv.closest("[data-w]"), sib = Number(mv.dataset.mv) < 0 ? r.previousElementSibling : r.nextElementSibling;
        if (sib) { Number(mv.dataset.mv) < 0 ? sib.before(r) : sib.after(r); haptic("select"); }
        return;
      }
      const b = e.target.closest("[data-v]");
      if (!b) return;
      if (b.dataset.v !== "1") return close(null);
      const rows = [...box.querySelectorAll("[data-w]")];
      close({ on: rows.filter((r) => r.querySelector("input").checked).map((r) => r.dataset.w), off: rows.filter((r) => !r.querySelector("input").checked).map((r) => r.dataset.w),
        list: box.querySelector("[data-tlist]")?.value || "", count: Number(box.querySelector("[data-tcount]")?.value) || tw.count });
    }) });
    if (!res) return;
    const prevOn = p.widgets || PREF_DEFAULT.widgets;
    await savePrefs({ widgets: [...res.on, ...prevOn.filter((w) => !order.includes(w))],      // widgets of apps not on home keep their state
      taskWidget: { list: res.list, count: res.count } });
    haptic("ok"); Yan.refresh();
  }

  const CATS = ["plus", "productivity", "finance", "health", "files", "social", "ai", "web", "games", "business", "apps"];
  /** Appearance: theme, ready-made looks, accent (any colour), app icons, chat background and my bubble colour. */
  async function lookSettings() {
    const p = { ...PREF_DEFAULT, ...state.prefs };
    const look = (v) => `<button class="look-card ${(p.palette || "") === v ? "on" : ""}" data-seg="palette" data-val="${v}"><i class="lk-${v || "default"}"></i>${esc(T(`look.p_${v || "default"}`))}</button>`;
    const bg = (v) => `<button class="${!p.chatPic && (p.chatBg || "") === v ? "on" : ""}" data-chatbg="${v}"><i class="cbg cbg-${v || "none"}"></i><b></b><span>${esc(T(`look.bg_${v || "none"}`))}</span></button>`;
    app.innerHTML = `<div class="page">${bar(T("look.title"), { back: true })}
      <div class="section">${K.sectionHead(T("settings.theme"))}
        <div class="field">${K.segmented("theme", [["auto", T("settings.auto")], ["light", T("settings.light")], ["dark", T("settings.dark")]], p.theme)}</div></div>
      <div class="section">${K.sectionHead(T("look.palette"))}<div class="look-grid">${PALETTES.map(look).join("")}</div></div>
      <div class="section">${K.sectionHead(T("settings.accent"))}
        <div class="field"><div class="swatches">${ACCENTS.map((c) => `<button class="swatch ${p.accent === c ? "on" : ""}" data-seg="accent" data-val="${c}" style="background:${c || "var(--accent)"}" aria-label="${c || "default"}"></button>`).join("")}
          <label class="swatch custom ${p.accent && !ACCENTS.includes(p.accent) ? "on" : ""}" aria-label="custom"><input type="color" data-custom value="${esc(p.accent || "#2f6fed")}"></label></div>
          <div class="hint">${esc(T("look.accent_hint"))}</div></div></div>
      <div class="section">${K.sectionHead(T("look.icons"))}
        <div class="field">${K.segmented("icons", [["", T("look.ic_color")], ["tiles", T("look.ic_tiles")], ["mono", T("look.ic_mono")]], p.icons || "")}</div></div>
      <div class="section">${K.sectionHead(T("look.chat_bg"))}<div class="chatbg-grid">${CHAT_BGS.map(bg).join("")}
        <button class="${p.chatPic && chatPicUrl ? "on" : ""}" data-chatpic>${p.chatPic && chatPicUrl ? `<i class="cbg" style="background:center/cover url('${esc(chatPicUrl)}')"></i>` : `<i class="cbg cbg-none"></i>`}<span>${esc(T("look.bg_pic"))}</span></button></div>
        <div class="field"><span>${esc(T("look.bubble"))}</span><div class="swatches">${BUBBLES.map((c) => `<button class="swatch ${(p.chatBubble || "") === c ? "on" : ""}" data-seg="chatBubble" data-val="${c}" style="background:${c || "var(--accent)"}"></button>`).join("")}</div></div></div>
      <input type="file" accept="image/*" hidden data-picfile></div>`;
    app.onclick = async (e) => {
      const b = e.target.closest("[data-seg]");
      if (b) { savePrefs({ [b.dataset.seg]: b.dataset.val }).catch(() => snackbar(T("common.error"))); haptic("select"); return lookSettings(); }
      const cb = e.target.closest("[data-chatbg]");
      if (cb) { savePrefs({ chatBg: cb.dataset.chatbg, chatPic: "" }).catch(() => {}); haptic("select"); return lookSettings(); }
      if (e.target.closest("[data-chatpic]")) return app.querySelector("[data-picfile]").click();
    };
    app.onchange = async (e) => {
      if (e.target.matches("[data-custom]")) { savePrefs({ accent: e.target.value }).catch(() => {}); return lookSettings(); }
      if (e.target.matches("[data-picfile]") && e.target.files[0]) {       // a small copy kept in the settings (about 100 KB)
        const small = await Yan.compressImage(e.target.files[0], 900, 0.7);
        const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(small); });
        if (url.length > 400000) return snackbar(T("look.pic_big"));
        chatPicUrl = url; prefsDb.put("chatpic", { url }).catch(() => snackbar(T("common.error")));
        savePrefs({ chatPic: "1" }).catch(() => {}); lookSettings();
      }
    };
  }

  async function settings() {
    const p = state.prefs, me = state.me;
    const tabOpts = [["store", T("launcher.store")], ["settings", T("settings.title")], ...state.apps.map((a) => [a.id, appTitle(a)])];
    const canHome = inTelegram && tg.isVersionAtLeast?.("8.0") && tg.addToHomeScreen;
    app.innerHTML = `<div class="page">${bar(T("settings.title"), { back: !Yan.wide() })}
      <div class="section">${me.is_dev || me.is_owner ? row({ icon: "code", name: T("dev.title"), sub: T("dev.settings_sub"), attrs: 'data-go="#/dev"', cls: "accent" })
        : row({ icon: "code", name: T("dev.become"), sub: T("dev.become_sub"), attrs: 'data-act="devrequest"' })}</div>
      <div class="section">${K.sectionHead(T("settings.appearance"))}
        <div class="field"><span>${esc(T("settings.theme"))}</span>${K.segmented("theme", [["auto", T("settings.auto")], ["light", T("settings.light")], ["dark", T("settings.dark")]], p.theme)}</div>
        ${row({ icon: "tune", name: T("look.title"), sub: T("look.sub"), attrs: 'data-go="#/settings/look"' })}
      </div>
      <div class="section">${K.sectionHead(T("settings.tabbar"))}
        <div class="tab-pick">${[0, 1, "home", 2, 3].map((i) => i === "home"
          ? `<div class="tp-slot fixed">${appAvatar({ id: "home" })}<span>${esc(T("shell.home"))}</span></div>`
          : `<button class="tp-slot" data-tabpick="${i}">${appAvatar({ id: p.tabs[i] })}<span>${esc(labelOf(p.tabs[i]))}</span><small>${esc(T("settings.tab_n", { n: i < 2 ? i + 1 : i + 2 }))}</small></button>`).join("")}</div>
        <div class="small" style="padding:0 16px 12px">${esc(T("settings.tabbar_hint"))}</div>
        ${row({ icon: "t_home", name: T("home.customize"), sub: T("home.customize_hint"), attrs: 'data-act="widgets"' })}
      </div>
      <div class="section">${K.sectionHead(T("intro.title"))}
        <div class="field"><span>${esc(T("intro.sound"))}</span>${K.segmented("introSound", [["on", T("intro.on")], ["off", T("intro.off")]], splashSound() ? "on" : "off")}</div>
        <div class="small" style="padding:0 16px 12px">${esc(T("intro.hint"))}</div></div>
      <div class="section" data-notify>${K.sectionHead(T("notify.title"))}
        <div class="field">${K.segmented("notify", [["tg", T("notify.tg")], ["both", T("notify.both")], ["push", T("notify.push")]], "tg")}</div>
        <div class="small" style="padding:0 16px 10px" data-nhint>${esc(T("notify.hint"))}</div>
        ${row({ icon: "alarm", name: T("notify.test"), sub: T("notify.test_sub"), attrs: 'data-act="pushtest"' })}</div>
      <div class="section">${K.sectionHead(T("settings.where"))}
        ${row({ icon: inTelegram ? "telegram" : "web", name: where(), sub: inTelegram ? T("settings.where_tg") : T("settings.where_web") })}
        ${row({ icon: inTelegram ? "web" : "telegram", name: inTelegram ? T("shell.open_web") : T("shell.open_telegram"), sub: inTelegram ? T("settings.web_hint") : "@" + me.bot, attrs: 'data-act="switch"' })}
        ${inTelegram ? row({ icon: "copy", name: T("settings.copy_link"), sub: "https://" + location.host, attrs: 'data-act="copylink"' }) : ""}
        ${canHome ? row({ icon: "t_home", name: T("launcher.homescreen"), sub: T("settings.homescreen_hint"), attrs: 'data-act="homescreen"' }) : ""}
        ${row({ icon: "download", name: T("install.title"), sub: T("install.sub"), attrs: 'data-act="install"' })}
      </div>
      <div class="section">
        ${row({ icon: "person", name: T("profile.title"), sub: me.nickname + " · " + (me.langs[me.lang] || me.lang), attrs: 'data-go="#/profile"' })}
        ${row({ icon: "timer", name: T("stats.title"), sub: T("stats.settings_sub"), attrs: 'data-go="#/stats"' })}
        ${row({ icon: "t_help", name: T("help.title"), sub: T("help.settings_sub"), attrs: 'data-go="#/help"' })}
        ${row({ icon: "send", name: T("support.title"), sub: T("support.hint"), attrs: 'data-act="support"' })}
        ${row({ icon: "t_about", name: T("about.title"), sub: "YanOS " + versionLabel(), attrs: 'data-go="#/about"' })}
      </div>
      <a class="legal-link" data-act="terms">Terms of Use, Privacy & Copyright</a>
    </div>`;
    api("/api/push").then((r) => {                     // where notifications go: Telegram, this device, or both
      app.querySelectorAll('[data-seg="notify"]').forEach((x) => x.classList.toggle("on", x.dataset.val === r.mode));
      const h = app.querySelector("[data-nhint]"); if (h && r.devices) h.textContent = T("notify.devices", { n: r.devices });
    }).catch(() => {});
    app.onclick = async (e) => {
      const ns = e.target.closest('[data-seg="notify"]');
      if (ns) {
        if (ns.dataset.val !== "tg" && !(await enablePush())) return;
        await api("/api/push/mode", { method: "PUT", body: { mode: ns.dataset.val } });
        app.querySelectorAll('[data-seg="notify"]').forEach((x) => x.classList.toggle("on", x === ns)); haptic("select"); snackbar(T("common.saved"));
        return;
      }
      const tp = e.target.closest("[data-tabpick]");
      if (tp) {
        const i = Number(tp.dataset.tabpick);
        const v = await Yan.sheet(`<h3>${esc(T("settings.tab_n", { n: i < 2 ? i + 1 : i + 2 }))}</h3><div class="tiles pick-grid">${tabOpts.map(([id, l]) =>
          `<button class="tile ${p.tabs[i] === id ? "picked" : ""}" data-p="${esc(id)}">${appAvatar(state.apps.find((a) => a.id === id) || { id })}<span>${esc(l)}</span><i class="tile-check">${svg("check")}</i></button>`).join("")}</div>`,
        { onOpen: (box, close) => box.addEventListener("click", (ev) => { const r = ev.target.closest("[data-p]"); if (r) close(r.dataset.p); }) });
        if (!v) return;
        const tabs = [...p.tabs]; tabs[i] = v; await savePrefs({ tabs }); haptic("select"); return settings();
      }
      const b = e.target.closest("[data-seg]");
      if (b) {
        await savePrefs({ [b.dataset.seg]: b.dataset.val }); haptic("select");
        app.querySelectorAll(`[data-seg="${b.dataset.seg}"]`).forEach((x) => x.classList.toggle("on", x === b));
        return;
      }
      const g = e.target.closest("[data-go]");
      if (g) Yan.go(g.dataset.go);
    };
    app.onchange = async (e) => {
      if (e.target.dataset.tab) { const tabs = [...p.tabs]; tabs[Number(e.target.dataset.tab)] = e.target.value; await savePrefs({ tabs }); snackbar(T("common.saved")); }
    };
  }

  /** Ideas, bugs, complaints, questions -> the owner (in the bot and in the admin); the answer comes back in the bot. */
  /** Subscribe this device to notifications (service worker + Web Push). False with an explanation when it can not. */
  async function enablePush() {
    const ios = /iPhone|iPad/.test(navigator.userAgent), standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (inTelegram || !("serviceWorker" in navigator) || !("PushManager" in window) || (ios && !standalone)) {
      await confirmDialog(T("notify.title"), T(inTelegram ? "notify.no_tg" : ios ? "notify.no_ios" : "notify.no_browser"), "OK");
      return false;
    }
    try {
      if (await Notification.requestPermission() !== "granted") { snackbar(T("notify.denied"), 5000); return false; }
      const { key } = await api("/api/push");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4)), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
      await api("/api/push/subscribe", { method: "POST", body: sub.toJSON() });
      return true;
    } catch (e) { snackbar(T("common.error") + ": " + e.message, 5000); return false; }
  }

  /** Not a developer yet: a short note to the owner, who answers yes or no in the bot. */
  async function devRequest() {
    const v = await form(T("dev.become"), [{ key: "about", label: T("dev.become_about"), type: "textarea", rows: 4, hint: T("dev.become_hint") }], {}, { ok: T("dev.become_send") });
    if (!v) return;
    try {
      const r = await api("/api/dev/request", { method: "POST", body: v });
      haptic("ok"); snackbar(T(r.waiting ? "dev.become_waiting" : "dev.become_sent"), 4500);
    } catch (e) { snackbar(T("common.error") + ": " + e.message); }
  }

  async function support() {
    const cur = currentTab(), inApp = state.apps.some((a) => a.id === cur) ? cur : "";
    const v = await form(T("support.title"), [
      { key: "kind", label: T("feedback.kind"), type: "select", options: [["idea", T("feedback.idea")], ["bug", T("feedback.bug")], ["complaint", T("feedback.complaint")], ["other", T("feedback.question")]] },
      { key: "app", label: T("feedback.about"), type: "select", options: [["", T("feedback.whole")], ...state.apps.map((a) => [a.id, appTitle(a)])] },
      { key: "text", label: T("support.label"), type: "textarea", rows: 5, required: true, hint: T("support.hint") }],
    { kind: "idea", app: inApp }, { ok: T("support.send") });
    if (!v) return;
    try { await api("/api/feedback", { method: "POST", body: v }); haptic("ok"); snackbar(T("support.sent"), 4000); }
    catch (e) { snackbar(T("common.error") + ": " + e.message); }
  }

  /** For developers (people the owner gave a developer account): the kit for them and their AI, sending an app (ZIP)
   *  for review, their apps and what happened to every version. */
  async function devPage() {
    const r = await api("/api/dev");
    if (!r.is_dev) return Yan.go("#/settings");
    const ST = { pending: ["dev.st_pending", ""], approved: ["dev.st_approved", "ok"], rejected: ["dev.st_rejected", "bad"], withdrawn: ["dev.st_withdrawn", ""] };
    const tTitle = (t) => (typeof t === "object" ? t[state.me.lang] || t.en || Object.values(t)[0] : t) || "";
    const pending = r.submissions.filter((s) => s.status === "pending").length;
    const dday = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(state.me.lang, { day: "numeric", month: "short", year: "numeric" }) : "");
    app.innerHTML = `<div class="page dev-page">${bar(T("dev.title"), { back: true })}
      <div class="dev-hero"><div class="dev-hero-ico">${svg("t_store")}</div><div><b>${esc(T("dev.hero_t"))}</b><span>${esc(T("dev.hero"))}</span></div></div>
      <div class="section">${K.sectionHead(T("dev.how"))}
        <ol class="dev-steps">${[1, 2, 3, 4].map((n) => `<li><b>${esc(T(`dev.step${n}_t`))}</b><span>${esc(T(`dev.step${n}`))}</span></li>`).join("")}</ol>
        ${row({ icon: "download", name: T("dev.kit"), sub: T("dev.kit_sub"), attrs: 'data-devkit' })}
        ${row({ icon: "upload", name: T("dev.send_new"), sub: pending >= r.pending_limit ? T("dev.too_many", { n: r.pending_limit }) : T("dev.send_new_sub"), attrs: 'data-devsend=""', cls: "accent" })}
      </div>
      ${(r.projects || []).map((p) => { const pr = p.process, max = Math.max(1, ...p.daily.map((d) => d.people));
        return `<div class="section">${K.sectionHead(tOr(`app.${p.app}.title`, p.title || p.app))}
          <div class="dev-kpi"><div><b>${p.today}</b><span>${esc(T("dev.k_today"))}</span></div><div><b>${p.week}</b><span>${esc(T("dev.k_week"))}</span></div>
            <div><b>${p.month}</b><span>${esc(T("dev.k_month"))}</span></div><div><b>${p.minutes_week}</b><span>${esc(T("dev.k_minutes"))}</span></div></div>
          <div class="dev-bars">${p.daily.map((d) => `<i title="${esc(d.day)}: ${d.people}" style="height:${Math.round(8 + 52 * d.people / max)}px"></i>`).join("")}</div>
          <div class="small" style="padding:0 16px 8px">${esc(T("dev.k_hint"))}</div>
          ${pr ? `<div class="dev-proc"><span class="dot ${pr.active === "active" ? "ok" : "bad"}"></span><b>${esc(T(pr.active === "active" ? "dev.p_up" : "dev.p_down"))}</b>
            <span>CPU ${pr.cpu ?? "—"}%</span><span>RAM ${fmtSize(pr.rss)}</span><span>${esc(T("dev.p_restarts", { n: pr.restarts }))}</span></div>` : ""}</div>`; }).join("")}
      <div class="section">${K.sectionHead(T("dev.my_apps"))}
        ${r.apps.map((a) => `<div class="row with-avatar">${appAvatar({ icon: a.icon, icon_url: a.icon_url })}
          <div class="body"><div class="name">${esc(tTitle(a.title))}</div><div class="sub">${a.version ? "v" + esc(a.version) + " · " : ""}${esc(dday(a.updated))}</div></div>
          <button class="btn flat" data-devsend="${esc(a.id)}">${esc(T("dev.send_update"))}</button></div>`).join("") || `<div class="empty">${esc(T("dev.no_apps"))}</div>`}
      </div>
      <div class="section">${K.sectionHead(T("dev.sent"))}
        ${r.submissions.map((s) => { const [k, cls] = ST[s.status] || [s.status, ""];
          return `<div class="row dev-sub"><div class="body"><div class="name">${esc(s.title)}${s.version ? " · v" + esc(s.version) : ""} <span class="dev-st ${cls}">${esc(T(k))}</span></div>
            <div class="sub">${esc(T(s.app_id ? "dev.kind_update" : "dev.kind_new"))} · ${esc(dday(s.created))}${s.reviewed ? " · " + esc(T("dev.reviewed")) + " " + esc(dday(s.reviewed)) : ""}</div>
            ${s.note ? `<div class="dev-note">${esc(s.note)}</div>` : ""}</div>
            ${s.status === "pending" ? `<button class="btn flat danger" data-devwithdraw="${esc(s.id)}">${esc(T("dev.withdraw"))}</button>` : ""}</div>`; }).join("") || `<div class="empty">${esc(T("dev.none_sent"))}</div>`}
      </div>
      <div class="section-footer">${esc(T("dev.footer"))}</div>
      <input type="file" accept=".zip,application/zip" hidden data-devfile></div>`;
    let target = "";
    app.onclick = async (e) => {
      if (e.target.closest("[data-devkit]")) { const l = document.createElement("a"); l.href = "/api/dev/kit.zip"; l.download = "yanos-dev-kit.zip"; document.body.appendChild(l); l.click(); l.remove(); return; }
      const s = e.target.closest("[data-devsend]");
      if (s) { target = s.dataset.devsend; app.querySelector("[data-devfile]").click(); return; }
      const w = e.target.closest("[data-devwithdraw]");
      if (w && await confirmDialog(T("dev.withdraw"), T("dev.withdraw_q"), T("dev.withdraw"), true)) { await api(`/api/dev/submissions/${encodeURIComponent(w.dataset.devwithdraw)}`, { method: "DELETE" }); return devPage(); }
    };
    app.onchange = async (e) => {
      const f = e.target.matches("[data-devfile]") && e.target.files[0]; e.target.value = "";
      if (!f) return;
      try {
        const res = await Yan.upload(`/api/dev/submit${target ? "?app=" + encodeURIComponent(target) : ""}`, f);
        haptic("ok");
        await alertSheet(T("dev.sent_t"), T(res.sdk ? "dev.sent_ok" : "dev.sent_no_sdk", { app: res.title }));
      } catch (err) {
        if (err.cancelled) return devPage();
        const code = err.data?.error || "";
        snackbar(T({ no_index: "dev.err_index", bad_manifest: "dev.err_manifest", bad_zip: "dev.err_zip", too_large: "dev.err_big", too_many: "dev.too_many", bad_path: "dev.err_zip", empty: "dev.err_zip" }[code] || "common.error", { n: r.pending_limit }), 6000);
      }
      devPage();
    };
  }
  const alertSheet = (title, text) => window.YanUI.sheet(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="buttons"><button class="btn" data-v="1">OK</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { if (e.target.closest("[data-v]")) close(true); }) });

  /** Your own time in apps: today, the last 7 days, per app and per day. */
  async function statsPage() {
    const { rows } = await api("/api/usage/me?days=7");
    const hm = (s) => s >= 3600 ? T("stats.hm", { h: Math.floor(s / 3600), m: Math.round((s % 3600) / 60) }) : T("stats.m", { m: Math.max(s ? 1 : 0, Math.round(s / 60)) });
    const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
    const perDay = days.map((d) => rows.filter((r) => r.day === d).reduce((n, r) => n + r.seconds, 0));
    const perApp = {};
    rows.forEach((r) => { const a = perApp[r.app] || (perApp[r.app] = { s: 0, o: 0 }); a.s += r.seconds; a.o += r.opens; });
    const list = Object.entries(perApp).sort((a, b) => b[1].s - a[1].s);
    const total = perDay.reduce((n, x) => n + x, 0);
    app.innerHTML = `<div class="page">${bar(T("stats.title"), { back: true })}
      ${K.statCards([{ k: T("stats.today"), v: hm(perDay[6]) }, { k: T("stats.week"), v: hm(total) }, { k: T("stats.avg"), v: hm(Math.round(total / 7)) }], "cols3")}
      <div class="section">${K.sectionHead(T("stats.by_day"))}<div style="padding:0 16px 12px">${K.bars(perDay.map((x) => Math.round(x / 60)), days.map((d) => new Date(d + "T12:00:00").toLocaleDateString(state.me.lang, { weekday: "narrow" })), { hi: 6 })}</div></div>
      <div class="section">${K.sectionHead(T("stats.by_app"))}
        ${list.map(([id, a]) => `<div class="row with-avatar">${appAvatar(state.apps.find((x) => x.id === id) || { id })}<div class="body"><div class="name">${esc(Yan.appTitle(id))}</div>
          <div class="sub">${esc(T("stats.opens", { n: a.o }))}</div></div><div class="value">${esc(hm(a.s))}</div></div>`).join("") || empty(T("stats.empty"))}</div>
      <div class="section-footer">${esc(T("stats.privacy"))}</div></div>`;
  }

  // ---- store: every app with its state; "Add to YanOS" with progress, buying for Telegram Stars ----
  const storeTitle = (a) => a.kind === "project" ? tOr(`app.${a.id}.title`, a.title || a.id.slice(2)) : a.title || T(`app.${a.id}.title`);
  const storeDesc = (a) => a.kind === "project" ? tOr(`app.${a.id}.desc`, a.description || T("store.project"))
    : a.description || (a.kind === "static" || a.kind === "link" ? T("store.project") : T(`app.${a.id}.desc`));
  /** A flag the owner put on an app: New, Beta, Dev (still unstable), Soon. */
  const badge = (a) => a.badge ? `<span class="sbadge ${esc(a.badge)}">${esc(T(`badge.${a.badge}`))}</span>` : "";
  const stars = (n) => `${n}<span class="star-ico">${svg("star")}</span>`;
  function storeBtn(a, big = false) {
    if (a.state === "open") return a.installed
      ? (big ? `<button class="sbtn big solid" data-sact="open" data-app="${esc(a.id)}">${esc(T("store.open"))}</button>`
        : `<button class="sbtn done" data-sact="open" data-app="${esc(a.id)}">${esc(T("store.open"))}</button>`)
      : `<button class="sbtn ${big ? "big solid" : ""}" data-sact="install" data-app="${esc(a.id)}">${esc(big ? T("store.add_to") : T("store.install"))}</button>`;
    if (a.state === "get") return `<button class="sbtn ${big ? "big solid" : ""}" data-sact="get" data-app="${esc(a.id)}">${esc(T("store.get"))}</button>`;
    if (a.state === "buy") return a.price.buy
      ? `<button class="sbtn buy ${big ? "big" : ""}" data-sact="buy" data-app="${esc(a.id)}">${big ? esc(T("store.buy_for")) + " " : ""}${stars(a.price.buy)}</button>`
      : `<button class="sbtn buy ${big ? "big" : ""}" data-sact="sub" data-app="${esc(a.id)}">${big ? esc(T("store.subscribe")) + " " : ""}${stars(a.price.sub)}<small>/${esc(T("store.month_short"))}</small></button>`;
    return `<span class="sbtn locked ${big ? "big" : ""}">${svg("lock")}${big ? esc(T("store.locked")) : ""}</span>`;
  }
  /** The store: tabs Apps / Games / For business (each with its own carousel and categories) and My apps. */
  async function store(tab = "apps") {
    if (tab === "games") setTimeout(() => Yan.gamePlayer(true), 400);       // games show nicknames, never real names
    const { apps: every } = await api("/api/store");
    state.store = every;
    const apps = every.filter((a) => (a.tab || "apps") === tab);
    const groups = CATS.map((c) => [c, apps.filter((a) => (a.category || "apps") === c)]).filter(([, l]) => l.length);
    const featured = apps.filter((a) => a.featured).sort((a, b) => a.order - b.order);
    const card = (a) => `<div class="promo" data-detail="${esc(a.id)}" style="--tint:${esc(a.tint || "#2f6fed")}">
        <div class="promo-txt"><small>${esc(T(`cat.${a.category || "apps"}`))}${badge(a)}</small><b>${esc(a.promo.title || storeTitle(a))}</b><span>${esc(a.promo.text || storeDesc(a))}</span>
          <div class="promo-btn">${storeBtn(a)}</div></div><div class="promo-ico">${appAvatar(a)}</div></div>`;
    app.innerHTML = `<div class="page">${bar(T("launcher.store"), { back: !Yan.wide() })}${storeTabs(tab)}
      <div class="section">${state.me.is_dev || state.me.is_owner ? row({ icon: "code", name: T("dev.title"), sub: T("dev.store_sub"), attrs: 'data-go="#/dev"', cls: "accent" })
        : row({ icon: "code", name: T("dev.become"), sub: T("dev.become_sub"), attrs: 'data-act="devrequest"' })}</div>
      ${tab === "business" ? `<div class="store-intro">${svg("t_store")}<div><b>${esc(T("store.biz_t"))}</b><span>${esc(T("store.biz"))}</span></div></div>` : ""}
      ${featured.length ? `<div class="promo-wrap"><div class="promos">${featured.map(card).join("")}</div>${featured.length > 1 ? `<div class="promo-dots">${featured.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div>` : ""}</div>` : ""}
      ${groups.map(([c, list]) => `<div class="section">${K.sectionHead(T(`cat.${c}`))}
        ${list.map((a) => `<div class="row tappable with-avatar store-row ${a.state}" data-detail="${esc(a.id)}">${appAvatar(a)}
          <div class="body"><div class="name sname"><span class="nm">${esc(storeTitle(a))}</span>${badge(a)}${a.needs ? `<span class="pill">${esc(T(`needs.badge_${a.needs}`))}</span>` : ""}${a.credits?.edition ? `<span class="pill ed">YanOS Edition</span>` : ""}</div><div class="sub">${esc(storeDesc(a))}</div></div>${storeBtn(a)}</div>`).join("")}</div>`).join("")
        || `<div class="section">${K.emptyState({ icon: "t_store", title: T(`store.empty_${tab}`), text: T("store.soon") })}</div>`}
      <div class="section-footer">${esc(T("store.footer"))}</div></div>`;
    app.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) Yan.go(g.dataset.go); };
    const strip = app.querySelector(".promos"), pd = [...app.querySelectorAll(".promo-dots i")];
    if (strip && pd.length) {
      strip.addEventListener("scroll", () => { const i = Math.round(strip.scrollLeft / Math.max(1, strip.firstElementChild.offsetWidth + 10)); pd.forEach((d, k) => d.classList.toggle("on", k === i)); }, { passive: true });
      let i = 0;
      Yan.every(() => { if (document.hidden || strip.matches(":hover")) return; i = (i + 1) % pd.length; strip.scrollTo({ left: i * (strip.firstElementChild.offsetWidth + 10), behavior: "smooth" }); }, 6000);
    }
  }
  const storeTabs = (on) => `<div class="store-tabs segmented">${[["apps", "#/store", "store.tab_apps"], ["games", "#/store/@games", "store.tab_games"],
    ["business", "#/store/@business", "store.tab_biz"], ["mine", "#/store/mine", "store.tab_mine"]].map(([k, href, l]) => `<button class="${on === k ? "on" : ""}" data-go="${href}">${esc(T(l))}</button>`).join("")}</div>`;
  const longDate = (ts) => new Date(ts * 1000).toLocaleDateString(state.me.lang, { day: "numeric", month: "long", year: "numeric" });
  /** Why an app is open for this person: bought, subscription, gift, free for everyone, a group, personal access. */
  function accessLine(a) {
    const o = a.owned;
    if (o?.kind === "sub") return T(o.canceled ? "store.sub_ends" : "store.sub_renews", { date: longDate(o.until) });
    if (o && o.until) return T("store.gift_until", { date: longDate(o.until) });
    if (o) return T(o.gift ? "store.gift_forever" : "store.bought");
    const v = a.via || [];
    if (v.includes("all")) return T("store.via_all");
    const g = v.find((x) => x.startsWith("group:"));
    if (g) return T("store.via_group", { name: g.slice(6) });
    if (v.includes("personal")) return T("store.via_personal");
    return state.me.is_owner ? T("store.via_owner") : "";
  }

  /** "My apps": everything open on this account and why, plus the history of Stars payments. */
  async function storeMine() {
    const [{ apps }, pays] = await Promise.all([api("/api/store"), api("/api/store/payments").catch(() => ({ items: [] }))]);
    state.store = apps;
    const mine = apps.filter((a) => a.state === "open").sort((a, b) => Number(b.installed) - Number(a.installed) || storeTitle(a).localeCompare(storeTitle(b)));
    const subs = mine.filter((a) => a.owned?.kind === "sub");
    const spent = pays.items.reduce((s, x) => s + (x.stars || 0), 0);
    const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
    const kindName = (x) => T(x.kind === "sub" ? (x.recurring ? "store.pay_renew" : "store.pay_sub") : "store.pay_buy");
    app.innerHTML = `<div class="page">${bar(T("launcher.store"), { back: !Yan.wide() })}${storeTabs("mine")}
      ${K.statCards([{ k: T("store.on_account"), v: String(mine.length) }, { k: T("store.on_home"), v: String(mine.filter((a) => a.installed).length) },
        { k: T("store.spent"), v: K.num(spent), unit: "Stars" }], "cols3")}
      ${subs.length ? `<div class="section">${K.sectionHead(T("store.subs"))}${subs.map((a) => `<div class="row with-avatar" data-detail="${esc(a.id)}">${appAvatar(a)}
        <div class="body"><div class="name">${esc(storeTitle(a))}</div><div class="sub">${esc(accessLine(a))}</div></div>
        <button class="link-btn" data-sact="${a.owned.canceled ? "resume" : "cancel"}" data-app="${esc(a.id)}">${esc(T(a.owned.canceled ? "store.resume" : "store.cancel"))}</button></div>`).join("")}</div>` : ""}
      <div class="section">${K.sectionHead(T("store.on_account"))}
        ${mine.map((a) => `<div class="row tappable with-avatar store-row" data-detail="${esc(a.id)}">${appAvatar(a)}
          <div class="body"><div class="name">${esc(storeTitle(a))}</div><div class="sub">${esc(accessLine(a))}${a.owned?.since ? " · " + esc(T("store.since", { date: longDate(a.owned.since) })) : ""}${a.installed ? " · " + esc(T("store.is_on_home")) : ""}</div></div>${storeBtn(a)}</div>`).join("") || empty(T("launcher.no_apps"))}</div>
      <div class="section">${K.sectionHead(T("store.history"))}
        ${pays.items.map((x) => `<div class="row with-avatar">${appAvatar(byId[x.app] || { id: x.app })}
          <div class="body"><div class="name">${esc(byId[x.app] ? storeTitle(byId[x.app]) : x.app)}</div><div class="sub">${esc(kindName(x))} · ${esc(longDate(x.ts))}</div></div>
          <div class="value">${stars(x.stars)}</div></div>`).join("") || empty(T("store.no_payments"))}</div>
      <div class="section-footer">${esc(T("store.mine_footer"))}</div></div>`;
    app.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) Yan.go(g.dataset.go); };
  }

  async function storeDetail(id) {
    const { apps } = await api("/api/store");
    state.store = apps;
    const a = apps.find((x) => x.id === id);
    if (!a) return Yan.go("#/store");
    const o = a.owned;
    const until = o?.until ? new Date(o.until * 1000).toLocaleDateString(state.me.lang, { day: "numeric", month: "long", year: "numeric" }) : "";
    const ownedLine = !o ? "" : o.kind === "sub"
      ? `${esc(T(o.canceled ? "store.sub_ends" : "store.sub_renews", { date: until }))}<button class="link-btn" data-sact="${o.canceled ? "resume" : "cancel"}" data-app="${esc(a.id)}">${esc(T(o.canceled ? "store.resume" : "store.cancel"))}</button>`
      : o.until ? esc(T("store.gift_until", { date: until })) : esc(T(o.gift ? "store.gift_forever" : "store.bought"));
    const both = a.state === "buy" && a.price.buy && a.price.sub;
    app.innerHTML = `<div class="page">${bar(T("launcher.store"), { back: true })}
      <div class="sdetail section"><div class="sd-head">${appAvatar(a)}<div><div class="sd-title">${esc(storeTitle(a))}${badge(a)}</div>
          <div class="sd-cat">${esc(T(`cat.${a.category || "apps"}`))}</div></div></div>
        <div class="sd-actions">${storeBtn(a, true)}${both ? `<button class="sbtn big ghost" data-sact="sub" data-app="${esc(a.id)}">${esc(T("store.subscribe"))} ${stars(a.price.sub)}<small>/${esc(T("store.month_short"))}</small></button>` : ""}
          ${a.state === "open" && a.installed ? `<button class="sbtn big ghost danger" data-sact="remove" data-app="${esc(a.id)}">${esc(T("store.remove_from"))}</button>` : ""}</div>
        ${ownedLine ? `<div class="sd-owned">${ownedLine}</div>` : !o && a.state === "open" && accessLine(a) ? `<div class="sd-owned">${esc(accessLine(a))}</div>` : ""}
        ${a.state === "locked" ? `<div class="sd-owned">${esc(T("store.locked_hint"))}</div>` : ""}
        ${a.shots.length ? `<div class="sd-shots">${a.shots.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" data-shot="${esc(u)}">`).join("")}</div>` : ""}
        <div class="sd-about">${esc(a.about || (STR[`app.${a.id}.about`] ?? a.description ?? storeDesc(a))).replace(/\n/g, "<br>")}</div>
        ${a.kind === "builtin" ? `<button class="sd-help" data-go="#/help/${esc(a.id)}">${svg("t_help")}${esc(T("help.how_to"))}</button>` : ""}
        ${a.credits ? creditsBlock(a) : ""}
        ${a.state === "buy" ? `<div class="sd-note">${esc(T(a.price.sub_only ? "store.sub_note" : "store.buy_note"))}</div>` : ""}
      </div></div>`;
    app.onclick = (e) => { const l = e.target.closest("[data-link]"); if (l) return openLink(l.dataset.link); const g = e.target.closest("[data-go]"); if (g) Yan.go(g.dataset.go); };
  }
  /** YanOS Edition: who made the original app, under which licence, where its source is (the licence asks for it). */
  function creditsBlock(a) {
    const c = a.credits;
    return `<div class="sd-credits">${c.edition ? `<b>${esc(c.edition)}</b>` : ""}
      <span>${esc(T("edition.based", { by: c.by || "—", license: c.license || "—" }))}</span>
      <span class="sd-links">${c.source ? `<button class="link-btn" data-link="${esc(c.source)}">${esc(T("edition.source"))}</button>` : ""}
        ${c.license_url ? `<button class="link-btn" data-link="${esc(c.license_url)}">${esc(T("edition.license"))}</button>` : ""}</span>
      <small>${esc(T(c.source_zip ? "edition.changes_zip" : "edition.changes"))}</small></div>`;
  }
  async function storeAction(btn) {
    const id = btn.dataset.app, act = btn.dataset.sact;
    if (act === "open") return Yan.go(`#/a/${encodeURIComponent(id)}`);
    if (act === "install" || act === "remove") {
      let purge = false;
      if (act === "remove") {
        const u = await api(`/api/apps/${encodeURIComponent(id)}/usage`).catch(() => ({}));
        const what = [u.docs ? T("store.n_records", { n: u.docs }) : "", u.files ? T("store.n_files", { n: u.files, size: fmtSize(u.bytes) }) : "",
          u.keys ? T("store.n_keys", { n: u.keys }) : ""].filter(Boolean).join(", ");
        const k = await Yan.actionSheet(T("store.remove_q"), [{ key: "keep", label: T("store.remove_keep"), sub: T("store.remove_keep_sub"), icon: K.G.t_home },
          { key: "purge", label: T("store.remove_purge"), sub: what ? T("store.will_delete", { what }) : T("store.nothing_saved"), icon: K.G.del, danger: true }]);
        if (!k) return;
        if (k === "purge" && what && !(await confirmDialog(T("store.remove_purge"), T("store.purge_q", { what }), T("common.delete"), true))) return;
        purge = k === "purge";
      }
      btn.classList.add("busy"); btn.disabled = true; haptic("light");
      const wait = new Promise((r) => setTimeout(r, 500));
      await api(`/api/apps/${encodeURIComponent(id)}/${act === "install" ? "install" : "uninstall"}`, { method: "POST", body: { purge } });
      await wait;
      btn.classList.remove("busy"); btn.classList.add("ok"); haptic("ok");
      btn.innerHTML = act === "install" ? `${svg("check")}${esc(T("store.added"))}` : esc(T("store.removed"));
      const d = await api("/api/apps"); state.apps = d.apps; state.home = d.home; drawNav();
      setTimeout(() => Yan.refresh(), 700); return;
    }
    if (act === "get") {                                    // a free app onto my account (the owner can take it back)
      btn.classList.add("busy"); btn.disabled = true; haptic("light");
      try { await api(`/api/store/${encodeURIComponent(id)}/get`, { method: "POST", body: {} }); }
      catch (e) { btn.classList.remove("busy"); btn.disabled = false; return snackbar(T("common.error")); }
      btn.classList.remove("busy"); btn.classList.add("ok"); haptic("ok"); btn.innerHTML = `${svg("check")}${esc(T("store.added"))}`;
      const d = await api("/api/apps"); state.apps = d.apps; state.home = d.home; drawNav();
      setTimeout(() => Yan.refresh(), 700); return;
    }
    if (act === "buy" || act === "sub") {
      btn.classList.add("busy"); btn.disabled = true;
      try {
        const { link } = await api(`/api/store/${encodeURIComponent(id)}/invoice`, { method: "POST", body: { kind: act } });
        const after = async (status) => {
          btn.classList.remove("busy"); btn.disabled = false;
          if (status !== "paid") return;
          haptic("ok"); snackbar(T("store.thanks"), 4000);
          for (let i = 0; i < 10; i++) {          // the bot receives the payment a moment later
            const it = (await api("/api/store")).apps.find((x) => x.id === id);
            if (it?.state === "open") break;
            await new Promise((r) => setTimeout(r, 800));
          }
          const d = await api("/api/apps"); state.apps = d.apps; state.home = d.home; drawNav(); Yan.refresh();
        };
        if (inTelegram && tg.openInvoice) tg.openInvoice(link, after); else { openLink(link); after("pending"); }
      } catch (e) { btn.classList.remove("busy"); btn.disabled = false; snackbar(T("common.error") + ": " + e.message); }
      return;
    }
    if (act === "cancel" || act === "resume") {
      if (act === "cancel" && !(await confirmDialog(T("store.cancel"), T("store.cancel_q"), T("store.cancel"), true))) return;
      await api(`/api/store/${encodeURIComponent(id)}/renewal`, { method: "POST", body: { cancel: act === "cancel" } });
      snackbar(T("common.saved")); Yan.refresh();
    }
  }

  // ---- help: overview and one article per app (texts: core/help.py) ----
  async function helpPage(id) {
    const { articles } = await api("/api/help");
    const a = id && articles.find((x) => x.id === id);
    if (id && !a) return Yan.go("#/help");
    if (a) {
      const i = articles.indexOf(a), next = articles[i + 1];
      app.innerHTML = `<div class="page">${bar(T("help.title"), { back: true })}
        <div class="section help-article"><div class="help-head">${a.app ? appAvatar({ id: a.app }) : `<span class="row-icon">${svg(a.icon)}</span>`}<h1>${esc(a.title)}</h1></div>
          <div class="md help-body">${md(a.body)}</div>
          ${a.app && Yan.has(a.app) ? `<div class="help-open"><button class="btn" data-go="#/a/${encodeURIComponent(a.app)}">${esc(T("help.open_app", { app: Yan.appTitle(a.app) }))}</button></div>` : ""}</div>
        ${next ? `<div class="section">${row({ icon: "right", name: next.title, sub: T("help.next"), attrs: `data-go="#/help/${next.id}"` })}</div>` : ""}
        <div class="section-footer">${esc(T("help.more"))} <a data-act="support" class="link-btn">${esc(T("support.title"))}</a></div></div>`;
    } else {
      const item = (x) => `<div class="row tappable with-avatar" data-go="#/help/${x.id}">${x.app ? appAvatar({ id: x.app }) : `<div class="avatar ficon help-ico">${svg(x.icon)}</div>`}
        <div class="body"><div class="name">${esc(x.title)}</div><div class="sub">${esc(x.body.replace(/\*\*/g, "").split("\n").map((l) => l.replace(/^(## |- )/, "")).find((l) => l.length > 24) || "")}</div></div></div>`;
      app.innerHTML = `<div class="page">${bar(T("help.title"), { back: !Yan.wide() })}
        <div class="help-hero"><b>${esc(T("help.hero_t"))}</b><span>${esc(T("help.hero"))}</span></div>
        <form class="searchbar" data-hsearch><span>${svg("search")}</span><input name="q" placeholder="${esc(T("help.search"))}" autocomplete="off"></form>
        <div class="section" data-hgroup="basics">${K.sectionHead(T("help.basics"))}${articles.filter((x) => x.group === "basics").map(item).join("")}</div>
        <div class="section" data-hgroup="apps">${K.sectionHead(T("help.apps"))}${articles.filter((x) => x.group === "apps").map(item).join("")}</div>
        <div class="section-footer">${esc(T("help.more"))} <a data-act="support" class="link-btn">${esc(T("support.title"))}</a></div></div>`;
      const box = app.querySelector("[data-hsearch]");
      box.onsubmit = (e) => e.preventDefault();
      box.q.oninput = () => {
        const q = box.q.value.trim().toLowerCase();
        app.querySelectorAll("[data-hgroup] [data-go]").forEach((r) => {
          const x = articles.find((y) => `#/help/${y.id}` === r.dataset.go);
          r.style.display = !q || `${x.title} ${x.body}`.toLowerCase().includes(q) ? "" : "none";
        });
      };
    }
    app.onclick = (e) => { const g = e.target.closest("[data-go]"); if (g) Yan.go(g.dataset.go); };
  }

  // ---- about ----
  const release = () => (state.me?.version?.release || "dev").match(/^r(\d{4})(\d{2})(\d{2})-\d{4}-([0-9a-f]+)$/);
  const versionLabel = () => { const m = release(); return m ? `${m[1]}.${m[2]}.${m[3]}` : "dev"; };
  async function about() {
    const tpl = document.getElementById("about-tpl");
    app.innerHTML = `<div class="page about-page">${bar(T("about.title"), { back: true })}
      <div class="about-card section"><div class="about-stage">${tpl ? tpl.innerHTML : ""}</div>
        <div class="about-credits">Developed by <b>Yan Zhaltkevich</b><br><span>© 2026 Yan Zhaltkevich · MIT License</span></div></div>
      <div class="section">
        ${row({ icon: "star", name: "YanOS " + versionLabel(), sub: T("about.version") })}
        ${row({ icon: "grid", name: release()?.[4] || "dev", sub: T("about.build") })}
        ${row({ icon: inTelegram ? "telegram" : "web", name: where(), sub: T("settings.where") })}
        ${row({ icon: "doc", name: T("about.license"), sub: "Terms of Use, Privacy & Copyright", attrs: 'data-act="terms"' })}
      </div>
    </div>`;
    const stage = app.querySelector(".about-stage");
    const replay = () => { const s = stage.querySelector(".aword"); if (!s) return; const c = s.cloneNode(true); s.replaceWith(c); };
    Yan.every(replay, 6500);
  }

  async function profile() {
    const me = state.me = await api("/api/me");
    const cardDb = docs("prefs", "profile");
    const card = (await cardDb.list().catch(() => [])).find((x) => x.id === "card") || {};
    const show = { bio: "all", ...(card.show || {}) };
    const realName = [me.real_first, me.real_last].filter(Boolean).join(" ");
    const F = [["real_name", "person", realName], ["bio", "file", me.bio], ["city", "t_site", card.city], ["work", "t_work", card.work], ["birthday", "event", card.birthday], ["website", "open", card.website]];
    const vis = (k) => (show[k] || "me") === "all";
    app.innerHTML = `<div class="page">${bar(T("profile.title"), { back: true })}
      <div class="profile pf-head"><div class="av-wrap">${avatar(me.nickname, me.yanos_id, true)}<img src="/api/avatar/${me.tg_id}?v=${avatarV}" alt=""></div><div><div class="pname">${esc(me.nickname)}</div>
        <div class="psub">${me.username ? "@" + esc(me.username) + " · " : ""}YanOS ID ${esc(me.yanos_id)}</div></div>
        <button class="btn flat" data-act="chatprof">${esc(T("profile.photo_status"))}</button></div>
      <div class="section">${K.sectionHead(T("profile.public_t"))}
        <div class="small" style="padding:0 16px 8px">${esc(T("profile.public_hint"))}</div>
        ${row({ icon: "person", name: me.nickname, sub: T("profile.nickname") + " · " + T("profile.vis_all"), attrs: 'data-edit="profile"' })}
        ${F.map(([k, ic, v]) => `<div class="row with-icon pf-row"><span class="row-icon">${svg(ic)}</span><div class="body" data-pf="${k}"><div class="name">${esc(v || T("profile.not_set"))}</div>
          <div class="sub">${esc(T(`profile.f_${k}`))}</div></div><button class="pf-vis ${vis(k) ? "on" : ""}" data-vis="${k}">${svg(vis(k) ? "eye" : "eye_off")}<span>${esc(T(vis(k) ? "profile.vis_all" : "profile.vis_me"))}</span></button></div>`).join("")}
        ${row({ icon: "copy", name: me.yanos_id, sub: T("profile.yanos_id_hint"), attrs: 'data-act="copyid"' })}
      </div>
      <div class="section">${K.sectionHead(T("profile.preview"))}<div class="pf-card">${avatar(me.nickname, me.yanos_id, true)}<b>${esc(me.nickname)}</b>
        ${F.filter(([k, , v]) => v && vis(k)).map(([k, ic, v]) => `<div class="pf-line">${svg(ic)}<span>${esc(v)}</span></div>`).join("") || `<div class="small">${esc(T("profile.preview_empty"))}</div>`}</div></div>
      <div class="section">${K.sectionHead(T("profile.language"))}
        ${Object.entries(me.langs).map(([code, name]) => row({ name, value: code === me.lang ? svg("check") : "", attrs: `data-lang="${code}"` })).join("")}
      </div>
      ${me.groups.length ? `<div class="section">${K.sectionHead(T("profile.groups"))}${me.groups.map((g) => row({ icon: "person", name: g })).join("")}</div>` : ""}
      <div class="section">${row({ icon: "logout", name: T("profile.logout"), cls: "danger", attrs: 'data-act="logout"' })}</div>
    </div>`;
  }

  // ---- separate apps inside YanOS, in tabs ----
  // Every app that runs in a frame (games, YanOS Edition apps, apps with their own server, web pages, the admin) gets a
  // tab of its own: it stays alive while you are in YanOS or in another app, and coming back does not reload it.
  // On a computer the tabs sit in a thin YanOS bar on top; on a phone they are in the YanOS menu (the capsule) and, once
  // two are open, in the bar too. Back in YanOS a small button brings you back to them.
  const frame = document.createElement("div");
  frame.id = "appframe";
  frame.innerHTML = `<div class="af-bar"><div class="af-tabs" role="tablist"></div>
      <button class="af-home" data-af="home" title="YanOS" aria-label="YanOS">${svg("t_home")}</button><span class="af-ed">YanOS Edition</span></div>
    <div class="af-views"></div>
    <button class="af-handle" data-af="menu" aria-label="YanOS"><img src="/_yanos/icon-192.png" alt=""><i class="af-eq"><b></b><b></b><b></b></i>${svg("expand")}</button>
    <div class="af-scrim" data-af="menu"></div><div class="af-menu"></div>`;
  document.body.appendChild(frame);
  const views = frame.querySelector(".af-views");
  const dock = document.createElement("button");         // in YanOS: back to the apps left open
  dock.id = "af-dock"; dock.hidden = true;
  document.body.appendChild(dock);
  const MAX_TABS = 8;                                     // more would only eat the device's memory
  let tabs = [], active = null;
  const tabOf = (win) => win && tabs.find((t) => t.ifr.contentWindow === win);
  const cur = () => tabs.find((t) => t.key === active) || null;
  const lastUsed = () => tabs.slice().sort((a, b) => b.used - a.used)[0] || null;
  const tabFace = (t) => t.avatar ? appAvatar(t.avatar) : `<img class="af-logo" src="/_yanos/icon-192.png" alt="">`;
  Yan.tabs = () => tabs.map((t) => ({ key: t.key, app: t.app, title: t.title }));
  // A page shown in a tab (the admin) can ask to close it: postMessage({yanos: "close"}).
  window.addEventListener("message", (e) => {
    if (e.data?.yanos !== "close") return;
    const t = tabOf(e.source);
    if (t) closeTab(t.key);
  });
  // SDK bridge: an app without a server (its own origin, in its tab) asks YanOS for the user, its saved data, scores.
  // Only messages from one of the tabs AND from that tab's own origin are answered; the app id comes from the tab.
  window.addEventListener("message", async (e) => {
    const d = e.data, t = tabOf(e.source);
    if (!d || d.yanos !== "sdk" || !t || !t.app || !t.origin || e.origin !== t.origin) return;
    const appId = encodeURIComponent(t.app), a = d.args || {};
    const reply = (ok, result, error) => { if (d.id) e.source.postMessage({ yanos: "sdk-reply", id: d.id, ok, result, error }, e.origin); };
    try {
      if (d.method === "hello") return reply(true, { user: { name: (await Yan.gamePlayer(false))?.nick || "Player", lang: state.me.lang }, theme: document.documentElement.classList.contains("dark") ? "dark" : "light" });
      if (d.method === "close") return closeTab(t.key);
      if (d.method === "haptic") return haptic(["light", "ok", "select"].includes(a.kind) ? a.kind : "light");
      if (d.method === "storage.get") return reply(true, (await api(`/api/sdk/${appId}/storage/${encodeURIComponent(a.key)}`)).value);
      if (d.method === "storage.set") return reply(true, await api(`/api/sdk/${appId}/storage/${encodeURIComponent(a.key)}`, { method: "PUT", body: JSON.stringify(a.value ?? null) }));
      if (d.method === "scores.submit") return reply(true, await api(`/api/sdk/${appId}/scores/${encodeURIComponent(a.board)}`, { method: "POST", body: { score: a.score, lower: !!a.lower } }));
      if (d.method === "scores.top") return reply(true, await api(`/api/sdk/${appId}/scores/${encodeURIComponent(a.board)}${a.lower ? "?lower=1" : ""}`));
      // YanOS Drive (Telegram) for the apps: they never see Drive itself, only what the person picks or saves
      if (d.method === "drive.list") return reply(true, { items: (await api("/api/files?kind=drive")).items.map((f) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime, folder: f.folder })) });
      if (d.method === "drive.read") {
        const r = await fetch(`/api/files/${encodeURIComponent(a.id)}/content?download=1`, { credentials: "same-origin" });
        if (!r.ok) throw new Error(r.status === 409 ? "tg_only" : "read_failed");
        return reply(true, await r.blob());
      }
      if (d.method === "drive.save") {
        if (!(a.blob instanceof Blob)) throw new Error("bad_file");
        const name = String(a.name || "file").replace(/[\x00-\x1f/\\]/g, "_").slice(0, 120);
        const folder = `YanOS Edition/${t.title || "App"}`.replace(/[\x00-\x1f\\]/g, "_").slice(0, 200);
        const file = new File([a.blob], name, { type: a.type || a.blob.type || "application/octet-stream" });
        await Yan.upload(`/api/files?kind=drive&name=${encodeURIComponent(name)}&folder=${encodeURIComponent(folder)}`, file);
        return reply(true, { ok: true });
      }
      reply(false, null, "unknown_method");
    } catch (err) { reply(false, null, err.message); }
  });
  /** Open an app in a tab, or bring its tab forward if it is open already (nothing reloads). app: the catalogue entry. */
  function openFrame(url, title, kind = "", app = null, origin = "") {
    const key = app?.id || (kind === "admin" ? "admin" : url);
    if (tabs.some((x) => x.key === key)) return showTab(key);
    if (tabs.length >= MAX_TABS) {                         // the one unused the longest makes room
      const old = tabs.filter((x) => x.key !== active).sort((a, b) => a.used - b.used)[0];
      if (old) { closeTab(old.key, true); snackbar(T("tabs.closed_old", { name: old.title }), 4000); }
    }
    const ifr = document.createElement("iframe");
    ifr.allow = "autoplay; fullscreen; clipboard-write; clipboard-read; web-share";      // web-share: an app may open the share menu (on an iPhone the way to save a picture)
    ifr.referrerPolicy = "same-origin";
    ifr.src = url;
    views.appendChild(ifr);
    tabs.push({ key, app: app?.id || null, avatar: app, title, kind, origin, edition: !!app?.credits?.edition, ifr, used: Date.now() });
    showTab(key);
    if (kind === "app") splash(title, frame, ifr);
  }
  function showTab(key) {
    const t = tabs.find((x) => x.key === key);
    if (!t) return;
    active = key; t.used = Date.now();
    for (const x of tabs) x.ifr.classList.toggle("on", x === t);
    if (!frame.classList.contains("open")) Yan.pushBack(minimizeFrame);
    frame.classList.add("open");
    frame.classList.remove("menu-open");                  // a menu left open in the last app must not dim this one
    frame.querySelector(".af-menu").classList.remove("open");
    frame.classList.toggle("bare", t.kind === "admin");    // the admin has its own exit, no handle on top of it
    frame.classList.toggle("edition", t.edition);
    document.documentElement.classList.add("frame-open");
    if (t.app) Yan.usageStart(t.app); else Yan.usageStop();
    drawTabs();
    try { t.ifr.focus(); } catch (e) { /* not ready */ }
  }
  /** Back to YanOS; the apps stay open in their tabs. */
  function minimizeFrame() {
    if (!frame.classList.contains("open")) return;
    Yan.popBack(minimizeFrame); Yan.usageStop();
    frame.classList.remove("open", "menu-open", "bare", "edition", "bar");
    frame.querySelector(".af-menu").classList.remove("open");
    document.documentElement.classList.remove("frame-open");
    drawTabs(); route();
  }
  function closeTab(key, quiet = false) {
    const i = tabs.findIndex((x) => x.key === key);
    if (i < 0) return;
    const [t] = tabs.splice(i, 1);
    t.ifr.src = "about:blank"; t.ifr.remove();
    if (!quiet && active === key) {
      active = null;
      const next = lastUsed();
      if (next && frame.classList.contains("open")) return showTab(next.key);
      return minimizeFrame();
    }
    drawTabs();
  }
  Yan.closeTab = closeTab;
  function drawTabs() {
    const t = cur(), open = frame.classList.contains("open");
    frame.querySelector(".af-tabs").innerHTML = tabs.map((x) => `<div class="af-tab ${x.key === active ? "on" : ""}" role="tab" aria-selected="${x.key === active}" data-tab="${esc(x.key)}" title="${esc(x.title)}">
        ${tabFace(x)}<span>${esc(x.title)}</span><button class="af-x" data-tabx="${esc(x.key)}" aria-label="${esc(T("tabs.close"))}">${svg("close")}</button></div>`).join("");
    frame.classList.toggle("bar", open && !!t && t.kind !== "admin" && (Yan.wide() || t.edition || tabs.length > 1));
    frame.querySelector(".af-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const last = lastUsed();
    dock.hidden = !last || open;
    if (!dock.hidden) dock.innerHTML = `${tabFace(last)}<span>${esc(tabs.length > 1 ? T("tabs.open_n", { n: tabs.length }) : last.title)}</span>`;
  }
  dock.addEventListener("click", () => { const last = lastUsed(); if (last) { haptic("light"); showTab(last.key); } });
  addEventListener("resize", () => { if (tabs.length) drawTabs(); });
  // ---- "Powered by YanOS": the intro over apps and games that run as their own projects (server, ZIP, game servers) ----
  // Light gathers from the dark into a ring, the logo lights up, a sheen runs over it, the words rise letter by letter,
  // then the whole intro opens into the app. It covers the loading (until the app is ready: 3.4 s at least, 8 s at
  // most), a tap skips it. Sound: a soft whoosh and a chord made here, and the recorded voice /_yanos/intro.mp3 (it
  // starts with silence, so it is played at the very tap that opens the app: phones allow sound only then; the first
  // tap anywhere in YanOS unlocks it for later). The sound button on the intro is remembered; light or dark like YanOS.
  const SPL = "yanos-splash-sound";
  const splashSound = () => {
    const p = state.prefs?.introSound;
    if (p === "on" || p === "off") return p === "on";
    try { return localStorage.getItem(SPL) !== "0"; } catch (e) { return true; }
  };
  let voice = null;
  const voiceEl = () => { if (!voice) { voice = new Audio(`/_yanos/intro.mp3?v=${document.body.dataset.build || 1}`); voice.preload = "auto"; voice.volume = 0.95; } return voice; };
  document.addEventListener("pointerdown", () => {                     // phones: unlock the voice with the first tap
    const v = voiceEl(); v.muted = true;
    v.play().then(() => { v.pause(); v.currentTime = 0; v.muted = false; }).catch(() => { v.muted = false; });
  }, { once: true, capture: true });
  function introSound() {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)(), t = ac.currentTime + 0.03, out = ac.createGain();
      out.gain.value = 0.32; out.connect(ac.destination);
      // a whoosh: filtered noise rising into the moment the logo lights up
      const len = ac.sampleRate * 1.1, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(i / len, 2.2);
      const nz = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain();
      nz.buffer = buf; bp.type = "bandpass"; bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(3200, t + 1.0);
      ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.35, t + 0.95); ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      nz.connect(bp); bp.connect(ng); ng.connect(out); nz.start(t); nz.stop(t + 1.25);
      // the chord when the logo appears: a warm low note and a bright bell on top, with a short echo
      const hit = t + 0.95, echo = ac.createDelay(); echo.delayTime.value = 0.23;
      const fb = ac.createGain(); fb.gain.value = 0.28; echo.connect(fb); fb.connect(echo); echo.connect(out);
      [[130.81, 0.5, "sine", 3.2], [196, 0.32, "sine", 3], [523.25, 0.22, "triangle", 2.2], [783.99, 0.16, "sine", 2.4], [1567.98, 0.07, "sine", 1.6]].forEach(([f, v, type, dur]) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, hit); g.gain.exponentialRampToValueAtTime(v, hit + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, hit + dur);
        o.connect(g); g.connect(out); g.connect(echo); o.start(hit); o.stop(hit + dur + 0.1);
      });
      setTimeout(() => ac.close(), 4500);
    } catch (e) { /* no audio */ }
  }
  function introVoice() {
    try { const v = voiceEl(); v.muted = false; v.currentTime = 0; v.play().catch(() => {}); return true; } catch (e) { return false; }
  }
  /** The light: dust gathers into a ring around the logo, flashes outward when it lights up, then drifts like stars. */
  function introFx(cv, light) {
    const ctx = cv.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
    let W = 0, H = 0, raf = 0;
    const fit = () => { W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    fit();
    const n = Math.min(150, Math.round(W * H / 5200) + 60), t0 = performance.now();
    const P = Array.from({ length: n }, (_, i) => {
      const a = Math.random() * Math.PI * 2, far = Math.max(W, H) * (0.55 + Math.random() * 0.4);
      return { a, far, r: 58 + Math.random() * 30, s: 0.6 + Math.random() * 1.8, sp: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.5),
        hue: 200 + Math.random() * 30, delay: Math.random() * 0.35, tw: Math.random() * 6, out: 1.4 + Math.random() * 2.6 };
    });
    const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.2 + 0.2, tw: Math.random() * 6 }));
    const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    const draw = (now) => {
      const t = (now - t0) / 1000, cx = W / 2, cy = H / 2 - 40;
      ctx.clearRect(0, 0, W, H);
      for (const st of stars) {
        const al = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.6 + st.tw)) * Math.min(1, t / 1.2);
        ctx.fillStyle = light ? `rgba(60,110,190,${al * 0.6})` : `rgba(190,215,255,${al})`; ctx.fillRect(st.x * W, st.y * H, st.s, st.s);
      }
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      for (const p of P) {
        const g = ease((t - p.delay) / 0.85);                          // gathering
        const burst = t > 0.95 ? ease((t - 0.95) / 1.6) : 0;            // after the logo lights up: outward and fading
        const ang = p.a + p.sp * t;
        const rad = p.far + (p.r - p.far) * g + burst * p.r * p.out;
        const x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad * 0.92;
        const al = Math.min(1, t * 2) * (1 - burst * 0.85) * (0.55 + 0.45 * Math.sin(t * 4 + p.tw));
        const rr = p.s * (1 + (1 - g) * 0.8);
        const grd = ctx.createRadialGradient(x, y, 0, x, y, rr * 4);
        grd.addColorStop(0, light ? `hsla(${p.hue},85%,55%,${al * 0.8})` : `hsla(${p.hue},100%,80%,${al})`); grd.addColorStop(1, `hsla(${p.hue},100%,60%,0)`);
        ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, rr * 4, 0, Math.PI * 2); ctx.fill();
      }
      if (t > 0.9 && t < 1.8) {                                         // the flash of light at the moment of the logo
        const k = 1 - Math.abs(t - 1.05) / 0.75, grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, 260);
        grd.addColorStop(0, light ? `rgba(255,255,255,${0.9 * Math.max(0, k)})` : `rgba(140,200,255,${0.35 * Math.max(0, k)})`); grd.addColorStop(1, light ? "rgba(255,255,255,0)" : "rgba(140,200,255,0)");
        ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
      }
      ctx.globalCompositeOperation = "source-over";
      if (cv.isConnected) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    addEventListener("resize", fit);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", fit); };
  }
  let lastSplash = "";
  function splash(title, into = frame, ifr = null) {
    const el = document.createElement("div");
    const light = !document.documentElement.classList.contains("dark");          // the intro follows the YanOS theme
    el.className = "af-splash" + (light ? " light" : "");
    const letters = (s, cls) => [...s].map((ch, i) => `<span class="${cls}" style="--i:${i}">${ch === " " ? "&nbsp;" : esc(ch)}</span>`).join("");
    el.innerHTML = `<canvas class="ys-fx"></canvas><div class="ys-vignette"></div>
      <div class="ys-core"><svg class="ys-ring" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="ysg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fd4ff"/><stop offset="1" stop-color="#3a78d8"/></linearGradient></defs>
          <circle class="r1" cx="100" cy="100" r="92"/><circle class="r2" cx="100" cy="100" r="80"/></svg>
        <div class="ys-logo"><img src="/_yanos/logo.svg" alt=""><i class="ys-sheen"></i></div></div>
      <div class="ys-words"><div class="ys-power">${letters("POWERED BY", "pl")}</div><div class="ys-name">${letters("YanOS", "nl")}</div></div>
      <div class="ys-app">${esc(title || "")}</div><div class="ys-line"><i></i></div>
      <button class="ys-snd ${splashSound() ? "on" : ""}" aria-label="sound">${svg("t_music")}</button>`;
    if (into !== frame) el.classList.add("on-page");
    into.appendChild(el);
    const stop = introFx(el.querySelector(".ys-fx"), light);
    const t0 = Date.now();
    let ready = false, gone = false;
    const least = 3400;
    const end = () => { if (gone) return; gone = true; el.classList.add("out"); setTimeout(() => { stop(); el.remove(); }, 650); };
    const maybe = () => { if (ready && Date.now() - t0 >= least) end(); else if (ready) setTimeout(maybe, least - (Date.now() - t0)); };
    const fr = ifr;
    if (fr) fr.addEventListener("load", () => { ready = true; maybe(); }, { once: true });
    else { ready = true; setTimeout(maybe, least); }
    setTimeout(end, 8000);
    el.addEventListener("click", (e) => {
      const b = e.target.closest(".ys-snd");
      if (!b) return end();
      const on = !splashSound();
      try { localStorage.setItem(SPL, on ? "1" : "0"); } catch (err) { /* private mode */ }
      savePrefs({ introSound: on ? "on" : "off" }).catch(() => {});            // the same switch as in Settings
      b.classList.toggle("on", on);
      if (!on && voice) voice.pause();
    });
    if (splashSound()) { introSound(); introVoice(); }
  }
  /** The card behind the YanOS capsule: what is open, the music, back to YanOS, close the app, start again. */
  function drawFrameMenu() {
    const m = frame.querySelector(".af-menu"), P = window.YanPlayer, f = P.current(), t = cur();
    const a = t?.app ? state.apps.find((x) => x.id === t.app) : null;
    const others = tabs.filter((x) => x !== t);
    m.innerHTML = `<div class="af-head">${t ? tabFace(t) : `<img class="af-logo" src="/_yanos/icon-192.png" alt="">`}<div class="body"><b>${esc(t?.title || "")}</b><small>${esc(T("frame.inside"))}</small></div>
        <button class="icon-btn" data-af="menu" aria-label="close">${svg("close")}</button></div>
      ${others.length ? `<div class="af-open"><small>${esc(T("tabs.also_open"))}</small>${others.map((x) => `<div class="af-orow" data-tab="${esc(x.key)}">${tabFace(x)}<span>${esc(x.title)}</span>
          <button class="icon-btn" data-tabx="${esc(x.key)}" aria-label="${esc(T("tabs.close"))}">${svg("close")}</button></div>`).join("")}</div>` : ""}
      ${f ? `<div class="af-music"><div class="avatar music-art" data-af="music">${P.art(f)}</div>
        <div class="body" data-af="music"><div class="name">${esc(P.title(f))}</div><div class="sub">${esc(P.artist(f))}</div></div>
        <button class="icon-btn" data-af="prev" aria-label="previous">${svg("prev")}</button>
        <button class="icon-btn af-play" data-af="toggle" aria-label="play">${svg(P.playing ? "pause" : "play")}</button>
        <button class="icon-btn" data-af="next" aria-label="next">${svg("next")}</button></div>` : ""}
      ${a?.credits ? `<div class="af-credits"><span>${esc(a.credits.edition || "")}</span> · ${esc(T("edition.based", { by: a.credits.by || "—", license: a.credits.license || "—" }))}
        ${a.credits.source ? `<button class="link-btn" data-af="src">${esc(T("edition.source"))}</button>` : ""}
        ${a.credits.source_zip ? `<button class="link-btn" data-af="srczip">${esc(T("edition.source_zip"))}</button>` : ""}</div>` : ""}
      <div class="af-actions"><button class="btn" data-af="home">${svg("t_home")}${esc(T("tabs.to_yanos"))}</button>
        <button class="btn flat" data-af="closetab">${svg("close")}${esc(T("tabs.close_app"))}</button>
        <button class="btn flat" data-af="reload">${svg("repeat")}${esc(T("frame.reload"))}</button></div>`;
  }
  frame.addEventListener("click", (e) => {
    const x = e.target.closest("[data-tabx]");
    if (x) { e.stopPropagation(); closeTab(x.dataset.tabx); if (frame.querySelector(".af-menu").classList.contains("open")) drawFrameMenu(); return; }
    const tb = e.target.closest("[data-tab]");
    if (tb) { haptic("select"); return showTab(tb.dataset.tab); }
    const a = e.target.closest("[data-af]")?.dataset.af;
    const m = frame.querySelector(".af-menu");
    const shut = () => { m.classList.remove("open"); frame.classList.remove("menu-open"); };
    if (a === "menu") { drawFrameMenu(); m.classList.toggle("open"); frame.classList.toggle("menu-open", m.classList.contains("open")); }
    if (a === "prev") { window.YanPlayer.prev?.(); setTimeout(drawFrameMenu, 50); }
    if (a === "reload") { const t = cur(); if (t) t.ifr.src = t.ifr.src; shut(); }
    if (a === "toggle") { window.YanPlayer.toggle(); setTimeout(drawFrameMenu, 50); }
    if (a === "next") { window.YanPlayer.next(); setTimeout(drawFrameMenu, 50); }
    if (a === "music") { shut(); window.YanPlayer.openFull(); }
    if (a === "home" || a === "exit") minimizeFrame();
    if (a === "closetab") { const t = cur(); if (t) closeTab(t.key); }
    if (a === "src" || a === "srczip") {
      const ap = state.apps.find((y) => y.id === cur()?.app);
      if (ap?.credits) openLink(a === "src" ? ap.credits.source : new URL(ap.credits.source_zip, ap.url).href);
    }
  });
  // the middle mouse button closes a tab, as in a browser
  frame.addEventListener("auxclick", (e) => { const tb = e.button === 1 && e.target.closest("[data-tab]"); if (tb) { e.preventDefault(); closeTab(tb.dataset.tab); } });

  async function loadApp(id) {
    if (Yan.apps[id]) return;
    await new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `/static/apps/${id}.js?v=${document.body.dataset.build || 1}`; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  Yan.loadApp = loadApp;
  async function openApp(id) {
    const a = state.apps.find((x) => x.id === id) || (await api("/api/apps")).apps.find((x) => x.id === id);
    if (!a) return Yan.go(`#/store/${encodeURIComponent(id)}`);
    const needs = a.needs || (state.store || []).find((x) => x.id === id)?.needs;
    if (needs === "desktop" && device.mobile && !(await confirmDialog(T("needs.desktop_t"), T("needs.desktop", { device: where() }), T("needs.anyway")))) { history.replaceState(null, "", "#/"); return route(); }
    if (needs === "landscape" && innerHeight > innerWidth) snackbar(T("needs.landscape"), 5000);
    if (needs === "phone" && !device.mobile) snackbar(T("needs.phone"), 5000);             // made for phones: it still opens
    if (a.kind !== "builtin") Yan.usageStart(a.id);
    if (id === "browser") {       // the owner's browser: its own address (browser.py), a tab like the other apps
      if (!tabs.some((x) => x.key === a.id)) { const { url } = await api("/api/browser/ticket", { method: "POST", body: {} }); openFrame(url, appTitle(a), "", a); }
      else showTab(a.id);
      history.replaceState(null, "", "#/");
      return;
    }
    if (a.kind !== "builtin" && tabs.some((x) => x.key === a.id)) {   // open already: its tab, as it was
      showTab(a.id); history.replaceState(null, "", "#/");
      return;
    }
    if (a.kind === "static") {    // an app without a server (uploaded as a ZIP in the admin), talks to YanOS through the SDK
      const { t } = await api(`/api/sdk/${encodeURIComponent(a.id)}/ticket`, { method: "POST", body: { lang: state.me.lang } });   // only people with access get in
      openFrame(`${a.url}?t=${encodeURIComponent(t)}`, appTitle(a), "app", a, new URL(a.url).origin);
      history.replaceState(null, "", "#/");
      return;
    }
    if (a.kind === "link") {      // a web page added in the admin: inside YanOS, or in the browser if the site forbids frames
      if (a.open_in === "browser") { openLink(a.url); history.replaceState(null, "", "#/"); return route(); }
      openFrame(a.url, appTitle(a), "", a);
      history.replaceState(null, "", "#/");
      return;
    }
    if (a.kind === "project") {   // games / separate apps run inside YanOS, so music and the menu stay with you
      const r = await api("/api/sso", { method: "POST", body: { target: a.id } });
      openFrame(r.url, appTitle(a), "app", a);
      history.replaceState(null, "", "#/");
      return;
    }
    await loadApp(id);
    Yan.usageStart(id);
    if ((a.server || (a.category === "games" && id !== "gamecenter")) && lastSplash !== id) { lastSplash = id; splash(appTitle(a), document.body); }   // a game with its own server: the intro
    const parts = location.hash.replace(/^#\/?/, "").split("/").slice(2).map(decodeURIComponent);
    await Yan.apps[id].render(app, { id, title: appTitle(a), args: parts, app: a });
  }

  // Pages swap instantly (no slide): old content stays until the new one is ready, so nothing flickers.
  let lastKey = null, busy = 0, entering = false;
  async function route() {
    const my = ++busy;
    cleanup();
    closeDrawer();
    drawNav();
    const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    if (parts[0] !== "a" && !frame.classList.contains("open")) Yan.usageStop();
    if (parts[0] !== "a" || parts[1] !== lastSplash) lastSplash = "";          // the game's intro again after leaving it
    const key = parts.slice(0, parts[0] === "a" ? 3 : 2).join("/");
    const moved = key !== lastKey;
    lastKey = key;
    entering = moved;
    try {
      if (!parts[0]) await home();
      else if (parts[0] === "store") await (parts[1] === "mine" ? storeMine() : parts[1]?.startsWith("@") ? store(parts[1].slice(1)) : parts[1] ? storeDetail(parts[1]) : store());
      else if (parts[0] === "help") await helpPage(parts[1]);
      else if (parts[0] === "menu") { history.replaceState(null, "", "#/"); await home(); }   // "All apps" is gone: Home has them all
      else if (parts[0] === "settings") await (parts[1] === "look" ? lookSettings() : settings());
      else if (parts[0] === "profile") await profile();
      else if (parts[0] === "about") await about();
      else if (parts[0] === "a") await openApp(parts[1]);
      else if (parts[0] === "stats") await statsPage();
      else if (parts[0] === "dev") await devPage();
      else Yan.go("#/");
    } catch (e) {
      if (e.message !== "auth") { console.error(e); snackbar(T("common.error") + ": " + e.message); }
    }
    entering = false;
    if (moved && my === busy) scrollTo(0, 0);
  }
  // A new place fades in the moment it replaces the old one (before it is painted); a refresh of the same place never does.
  new MutationObserver(() => {
    if (!entering) return;
    const pg = app.querySelector(":scope > .page");
    if (pg) { pg.classList.add("enter"); entering = false; }
  }).observe(app, { childList: true });
  Yan.route = route;
  Yan.refresh = () => { const y = scrollY; return route().then(() => scrollTo(0, y)); };

  async function onAction(a) {
    if (a === "admin") {   // inside YanOS, like games: the music keeps playing
      const r = await api("/api/sso", { method: "POST", body: { target: "admin" } });
      openFrame(r.url, T("launcher.admin"), "admin");
    }
    if (a === "homescreen") tg.addToHomeScreen();
    if (a === "widgets") return customizeHome();
    if (a === "devrequest") return devRequest();
    if (a === "chatprof") { await loadApp("chat"); if (Yan.editChatProfile && await Yan.editChatProfile()) { avatarV = Date.now(); profile(); } }   // photo (choose the part) and status
    if (a === "arrange") return arrangeApps();
    if (a === "copyid") { navigator.clipboard?.writeText(state.me.yanos_id); snackbar(T("common.copied")); }
    if (a === "switch") {
      if (inTelegram) openLink("https://" + location.host + "/");
      else window.open(`https://t.me/${state.me.bot}?startapp`, "_blank", "noopener");
    }
    if (a === "copylink") { navigator.clipboard?.writeText("https://" + location.host + "/"); snackbar(T("common.copied")); }
    if (a === "terms") openLink(`https://${location.host}/terms`);
    if (a === "pushtest") { const r = await api("/api/push/test", { method: "POST", body: {} }).catch(() => ({})); snackbar(r.ok ? T("notify.test_sent") : T("notify.no_devices"), 4000); }
    if (a === "install") openLink(`https://${location.host}/install?lang=${state.me.lang}`);
    if (a === "support") support();
    if (a === "logout" && await confirmDialog(T("profile.logout"), T("profile.logout_q"), T("profile.logout"), true)) {
      await fetch("/_yanos/auth/logout", { method: "POST", credentials: "same-origin" });
      if (inTelegram) tg.close(); else location.reload();
    }
  }
  Yan.action = onAction;

  // Back: our own history inside YanOS (the arrow in the top bar). Telegram's own button stays "Close".
  let depth = 0;
  window.addEventListener("hashchange", () => { depth++; });
  const goBack = () => { if (depth > 0) { depth -= 2; history.back(); } else Yan.go("#/"); };
  Yan.back = goBack;

  app.addEventListener("click", async (ev) => {
    const nav = ev.target.closest("[data-nav]");
    if (nav && nav.dataset.nav === "back") { goBack(); return; }
    if (nav && nav.dataset.nav === "bell") { bellSheet(); return; }
    if (nav && nav.dataset.nav === "topmenu") { topmenu.classList.contains("open") ? closeDrawer() : openMenu(); return; }
    const act = ev.target.closest("[data-act]");
    if (act) { onAction(act.dataset.act); return; }
    const shot = ev.target.closest("[data-shot]");
    if (shot) {
      const v = document.createElement("div"); v.className = "viewer";
      v.innerHTML = `<div class="viewer-top"><div class="name"></div><button class="icon-btn" aria-label="close">${svg("close")}</button></div><div class="viewer-body"><img src="${esc(shot.dataset.shot)}" alt=""></div>`;
      v.onclick = (e) => { if (!e.target.closest(".viewer-body img")) v.remove(); }; document.body.appendChild(v); return;
    }
    const sact = ev.target.closest("[data-sact]");
    if (sact) { ev.stopPropagation(); storeAction(sact).catch((e) => snackbar(T("common.error") + ": " + e.message)); return; }
    const det = ev.target.closest("[data-detail]");
    if (det) { Yan.go(`#/store/${encodeURIComponent(det.dataset.detail)}`); return; }
    const lang = ev.target.closest("[data-lang]");
    if (lang) {
      await api("/api/me", { method: "PUT", body: { lang_pref: lang.dataset.lang } });
      await loadLang(lang.dataset.lang); sidebar.dataset.html = ""; return Yan.refresh();
    }
    if (ev.target.closest("[data-edit=profile]")) {
      const me = state.me;
      const v = await form(T("profile.edit"), [
        { key: "nickname", label: T("profile.nickname") },
        { key: "real_first", label: T("profile.first_name"), hint: T("profile.real_hint"), half: true },
        { key: "real_last", label: T("profile.last_name"), half: true },
        { key: "bio", label: T("profile.bio"), type: "textarea", rows: 3 },
      ], me);
      if (v) { await api("/api/me", { method: "PUT", body: v }); snackbar(T("common.saved")); Yan.refresh(); }
      return;
    }
    const vb = ev.target.closest("[data-vis]");
    if (vb) {                                       // "everyone in my chats" / "only me" for one field
      const cardDb = docs("prefs", "profile"), card = (await cardDb.list().catch(() => [])).find((x) => x.id === "card") || {};
      const show = { bio: "all", ...(card.show || {}) }; show[vb.dataset.vis] = (show[vb.dataset.vis] || "me") === "all" ? "me" : "all";
      const { id, _created, _updated, ...data } = card;
      await cardDb.put("card", { ...data, show }); haptic("select"); return profile();
    }
    const pf = ev.target.closest("[data-pf]");
    if (pf && ["city", "work", "birthday", "website"].includes(pf.dataset.pf)) {
      const k = pf.dataset.pf, cardDb = docs("prefs", "profile"), card = (await cardDb.list().catch(() => [])).find((x) => x.id === "card") || {};
      const v = await form(T(`profile.f_${k}`), [{ key: "v", label: T(`profile.f_${k}`), type: k === "birthday" ? "date" : k === "website" ? "url" : "text" }], { v: card[k] || "" });
      if (!v) return;
      const { id, _created, _updated, ...data } = card;
      await cardDb.put("card", { ...data, [k]: String(v.v || "").slice(0, 200) }); return profile();
    }
    if (pf) {                                       // real name and "about me" live in the main profile
      const v = await form(T("profile.edit"), [
        { key: "real_first", label: T("profile.first_name"), half: true }, { key: "real_last", label: T("profile.last_name"), half: true },
        { key: "bio", label: T("profile.bio"), type: "textarea", rows: 3 }], state.me);
      if (v) { await api("/api/me", { method: "PUT", body: v }); snackbar(T("common.saved")); profile(); }
      return;
    }
  });

  if (inTelegram) { try { tg.BackButton.hide(); } catch (e) {} }
  window.addEventListener("hashchange", route);
  (async () => {
    try {
      state.me = await api("/api/me");
      await Promise.all([loadLang(state.me.lang), loadPrefs()]);
      const d = await api("/api/apps"); state.apps = d.apps; state.home = d.home;
      await Yan.reloadOrgs();
      if (state.me.audit) showAuditBanner();
      await route();
    } catch (e) { console.error(e); }
    hideSplash();
  })();

  function showAuditBanner() {
    const b = document.createElement("div");
    b.id = "auditbar";
    b.innerHTML = `${esc(T("audit.banner", { name: state.me.nickname || state.me.first_name }))}<button class="btn flat">${esc(T("frame.exit"))}</button>`;
    b.querySelector("button").onclick = async () => {
      await fetch("/_yanos/auth/logout", { method: "POST", credentials: "same-origin" });
      location.href = state.me.admin_url || "/";
    };
    document.body.appendChild(b);
    document.documentElement.classList.add("audit");
  }

  function hideSplash() {
    const splash = document.getElementById("splash");
    if (!splash) return;
    const wait = Math.max(0, 2500 - performance.now());   // let the wordmark draw and shine once
    setTimeout(() => { splash.classList.add("hide"); setTimeout(() => splash.remove(), 600); }, wait);
  }
})();
