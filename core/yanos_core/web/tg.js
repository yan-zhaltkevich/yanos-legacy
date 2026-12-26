// YanOS UI helpers shared by the launcher, the admin and projects (served at /_yanos/tg.js). See DESIGN.md.
// Light/dark follows Telegram (or the system) unless a page forces it with YanUI.setTheme("light" | "dark" | "auto").
(function () {
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTelegram = !!(tg && tg.initData);
  const root = document.documentElement;
  let forced = "auto";

  const PALETTE = { light: { bar: "#f4f4f6", bg: "#f4f4f6" }, dark: { bar: "#0f1012", bg: "#0f1012" } };
  function applyScheme() {
    const auto = inTelegram ? tg.colorScheme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = forced === "dark" || (forced === "auto" && auto);
    root.classList.toggle("dark", dark);
    if (inTelegram) {
      const p = PALETTE[dark ? "dark" : "light"];
      try { tg.setHeaderColor(p.bar); tg.setBackgroundColor(p.bg); tg.setBottomBarColor?.(dark ? "#18191c" : "#ffffff"); } catch (e) { /* old clients */ }
    }
  }
  function setTheme(mode) { forced = mode || "auto"; applyScheme(); }
  applyScheme();
  if (inTelegram) {
    tg.ready();
    tg.expand();
    try { tg.disableVerticalSwipes?.(); } catch (e) { /* keeps scrolling from closing the app */ }
    tg.onEvent("themeChanged", applyScheme);
  } else {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyScheme);
  }
  addEventListener("scroll", () => root.classList.toggle("scrolled", scrollY > 4), { passive: true });

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const L = (key, fallback) => (window.Yan ? window.Yan.T(key) : fallback);

  function haptic(kind) {
    if (!inTelegram || !tg.HapticFeedback) return;
    if (kind === "ok" || kind === "error" || kind === "warning") tg.HapticFeedback.notificationOccurred(kind === "ok" ? "success" : kind);
    else if (kind === "select") tg.HapticFeedback.selectionChanged();
    else tg.HapticFeedback.impactOccurred(kind || "light");
  }

  /** Sheets, menus and messages leave with a short animation instead of vanishing (nothing waits for it). */
  const vanish = (el, ms = 170) => { if (!el || !el.isConnected || el.classList.contains("out")) return; el.classList.add("out"); setTimeout(() => el.remove(), ms); };
  /** A short message at the bottom; with { action, onAction } it gets a button (e.g. "Undo"). */
  function snackbar(text, ms = 2600, opts = {}) {
    document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    const el = document.createElement("div");
    el.className = "snackbar";
    el.textContent = text;
    if (opts.action) {
      const b = document.createElement("button");
      b.className = "sb-action"; b.textContent = opts.action;
      b.onclick = () => { vanish(el); opts.onAction?.(); };
      el.appendChild(b);
    }
    document.body.appendChild(el);
    setTimeout(() => vanish(el), ms);
  }

  // Every sheet has a plain close button (no drag handle: one obvious way to close, no gesture to guess).
  const X_BTN = `<button type="button" class="dlg-x" data-x aria-label="close"><svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>`;
  const CHECK = "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z";

  /** Bottom sheet (phones) / modal (computers) with any content. Resolves with what `close(value)` is called with. */
  function sheet(html, { onOpen } = {}) {
    return new Promise((resolve) => {
      const scrim = document.createElement("div");
      scrim.className = "scrim";
      scrim.innerHTML = `<div class="dialog wide" role="dialog">${X_BTN}${html}</div>`;
      const close = (v) => { vanish(scrim); resolve(v); };
      scrim.addEventListener("click", (e) => { if (e.target === scrim || e.target.closest("[data-x]")?.parentElement?.parentElement === scrim) close(null); });
      document.body.appendChild(scrim);
      onOpen?.(scrim.querySelector(".dialog"), close);
    });
  }

  function confirmDialog(title, text, okText = "OK", danger = false) {
    return new Promise((resolve) => {
      const scrim = document.createElement("div");
      scrim.className = "scrim";
      scrim.innerHTML = `<div class="dialog" role="dialog"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}
        <div class="buttons"><button class="btn flat" data-v="0">${esc(L("common.cancel", "Cancel"))}</button>
        <button class="btn flat ${danger ? "danger" : ""}" data-v="1">${esc(okText)}</button></div></div>`;
      scrim.addEventListener("click", (e) => {
        const v = e.target.closest("[data-v]");
        const own = v && scrim.contains(v) ? v : null;
        if (own || e.target === scrim) { vanish(scrim); resolve(own ? own.dataset.v === "1" : false); }
      });
      document.body.appendChild(scrim);
    });
  }

  /** List of actions in a sheet: items [{key, label, icon (svg path), danger}]; resolves with the key or null. */
  function actionSheet(title, items) {
    const icon = (d) => d ? `<span class="row-icon"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></span>` : "";
    return sheet(`${title ? `<h3>${esc(title)}</h3>` : ""}<div class="sheet-list">${items.map((it) => it === "-" ? "" :
      `<div class="row tappable ${it.icon ? "with-icon" : ""} ${it.danger ? "danger" : ""}" data-k="${esc(it.key)}">${icon(it.icon)}
        <div class="body"><div class="name">${esc(it.label)}</div>${it.sub ? `<div class="sub">${esc(it.sub)}</div>` : ""}</div></div>`).join("")}</div>`,
      { onOpen: (box, close) => box.addEventListener("click", (e) => { const r = e.target.closest("[data-k]"); if (r) { haptic("select"); close(r.dataset.k); } }) });
  }

  /** Small menu next to an element (computers) or as a sheet (phones). */
  function menu(anchor, items) {
    if (!anchor || !matchMedia("(min-width: 700px)").matches) return actionSheet("", items);
    return new Promise((resolve) => {
      document.querySelectorAll(".popmenu").forEach((n) => n.remove());
      const m = document.createElement("div");
      m.className = "popmenu";
      m.innerHTML = items.map((it) => it === "-" ? "<hr>" : `<button class="${it.danger ? "danger" : ""}" data-k="${esc(it.key)}">${it.icon ? `<svg viewBox="0 0 24 24"><path d="${it.icon}"/></svg>` : ""}${esc(it.label)}</button>`).join("");
      document.body.appendChild(m);
      const r = anchor.getBoundingClientRect();
      const left = Math.min(innerWidth - m.offsetWidth - 8, Math.max(8, r.right - m.offsetWidth));
      const top = r.bottom + 6 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6;
      Object.assign(m.style, { left: left + "px", top: Math.max(8, top) + "px" });
      const done = (v) => { m.remove(); removeEventListener("pointerdown", outside, true); resolve(v); };
      const outside = (e) => { if (!m.contains(e.target)) done(null); };
      setTimeout(() => addEventListener("pointerdown", outside, true));
      m.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) done(b.dataset.k); });
    });
  }

  const PEER = 7;
  function avatar(name, key, big) {
    const letters = String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    let h = 0;
    for (const ch of String(key ?? name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `<div class="avatar c${h % PEER}${big ? " big" : ""}">${esc(letters)}</div>`;
  }

  /** Form in a sheet; resolves to values or null ("__delete__" for the danger button).
   *  field: {key, label, type (text|number|date|time|datetime-local|textarea|select|checkbox|color), options, placeholder, hint, list, required, half} */
  function form(title, fields, values = {}, { ok = "OK", cancel = null, danger = null } = {}) {
    return new Promise((resolve) => {
      const scrim = document.createElement("div");
      scrim.className = "scrim";
      const input = (f) => {
        const v = values[f.key] ?? f.value ?? "";
        const common = `name="${f.key}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""} ${f.required ? "required" : ""}`;
        if (f.type === "textarea") return `<textarea ${common} rows="${f.rows || 4}">${esc(v)}</textarea>`;
        if (f.type === "select") return `<select ${common}>${f.options.map(([val, label]) =>
          `<option value="${esc(val)}" ${String(val) === String(v) ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
        if (f.type === "checkbox") return `<input type="checkbox" ${common} ${v ? "checked" : ""}>`;
        if (f.type === "colors") return `<div class="colors">${f.options.map((c) => `<label><input type="radio" name="${f.key}" value="${esc(c)}" ${c === v ? "checked" : ""}><span style="background:${esc(c)}"></span></label>`).join("")}</div>`;
        const dl = f.list ? `<datalist id="dl-${f.key}">${f.list.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>` : "";
        return `<input type="${f.type || "text"}" ${common} value="${esc(v)}" ${f.list ? `list="dl-${f.key}"` : ""} ${f.step ? `step="${f.step}"` : ""} ${f.type === "number" ? 'inputmode="decimal"' : ""}>${dl}`;
      };
      const field = (f) => `<label class="field ${f.type === "checkbox" ? "check" : ""}">${f.type === "checkbox" ? "" : `<span>${esc(f.label)}</span>`}
          ${input(f)}${f.type === "checkbox" ? `<span style="color:var(--text);font-size:15px;margin:0;font-weight:400">${esc(f.label)}</span>` : ""}
          ${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ""}</label>`;
      let html = "";
      for (let i = 0; i < fields.length; i++) {
        if (fields[i].half && fields[i + 1]?.half) { html += `<div class="field-row">${field(fields[i])}${field(fields[i + 1])}</div>`; i++; }
        else html += field(fields[i]);
      }
      scrim.innerHTML = `<form class="dialog wide" novalidate>${X_BTN}<h3>${esc(title)}</h3>${html}
        <div class="buttons">${danger ? `<button type="button" class="btn flat danger" data-v="del" style="margin-right:auto">${esc(danger)}</button>` : ""}
          <button type="button" class="btn flat" data-v="0">${esc(cancel || L("common.cancel", "Cancel"))}</button>
          <button type="submit" class="btn flat">${esc(ok)}</button></div></form>`;
      const f = scrim.querySelector("form");
      const done = (v) => { vanish(scrim); resolve(v); };
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const out = {};
        for (const fl of fields) {
          if (fl.type === "colors") { out[fl.key] = f.querySelector(`[name="${fl.key}"]:checked`)?.value || ""; continue; }
          const el = f.elements[fl.key];
          out[fl.key] = fl.type === "checkbox" ? el.checked : fl.type === "number" ? (el.value === "" ? null : Number(String(el.value).replace(",", "."))) : el.value.trim();
          if (fl.required && !out[fl.key] && out[fl.key] !== 0) { el.focus(); return; }
        }
        done(out);
      });
      scrim.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]");
        if (b && scrim.contains(b)) done(b.dataset.v === "del" ? "__delete__" : null);
        else if (e.target === scrim || e.target.closest("[data-x]")) done(null);
      });
      document.body.appendChild(scrim);
      if (matchMedia("(min-width: 700px)").matches) setTimeout(() => f.querySelector("input,textarea,select")?.focus(), 50);
    });
  }

  /** Drop-down lists open as our own sheet instead of the browser's list (same look in Telegram, browser and on computers).
   *  Works for every <select> on any page: the choice is written back and "input" / "change" events are sent as usual. */
  function pickSelect(sel) {
    const label = sel.closest(".field, .cfield, label")?.querySelector("span")?.textContent?.trim() || "";
    const opts = [...sel.options].filter((o) => !o.disabled && !o.hidden);
    actionSheet(label, opts.map((o) => ({ key: o.value, label: o.textContent, icon: o.value === sel.value ? CHECK : "" }))).then((v) => {
      if (v == null || v === sel.value) return;
      sel.value = v;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  let touch = null, lastTouch = 0;
  const selOf = (e) => { const s = e.target.closest?.("select"); return s && !s.multiple && !s.disabled && !s.dataset.native ? s : null; };
  document.addEventListener("touchstart", (e) => { touch = selOf(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const s = selOf(e);
    if (!s || !touch) return;
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 10) return;   // it was a scroll
    e.preventDefault(); lastTouch = Date.now(); pickSelect(s);
  }, { passive: false });
  document.addEventListener("mousedown", (e) => {
    const s = selOf(e);
    if (!s || e.button !== 0 || Date.now() - lastTouch < 800) return;
    e.preventDefault(); s.focus(); pickSelect(s);
  });

  window.YanUI = { tg, inTelegram, esc, haptic, snackbar, confirmDialog, avatar, form, sheet, actionSheet, menu, setTheme };
})();
