// YanOS admin — single page, hash routing, same glass look as the launcher, 4 languages (strings "adm.*").
(function () {
  const { tg, inTelegram, esc, haptic, snackbar, confirmDialog, avatar } = window.YanUI;
  const app = document.getElementById("app");
  let STR = {};
  const T = (key, vars) => { let s = STR[key] ?? key; if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v); return s; };
  const form = (title, fields, values, o = {}) => window.YanUI.form(title, fields, values || {}, { ok: T("common.save"), cancel: T("common.cancel"), ...o });

  const I = {
    back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
    play: "M8 5v14l11-7z", stop: "M6 6h12v12H6z",
    restart: "M17.65 6.35A7.958 7.958 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
    logs: "M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z",
    people: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
    link: "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z",
    history: "M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z",
    logout: "M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z",
    terminal: "M20 4H4c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.89-2-2-2zm0 14H4V8h16v10zm-2-1h-6v-2h6v2zM7.5 17l-1.41-1.41L8.67 13l-2.59-2.59L7.5 9l4 4-4 4z",
    personAdd: "M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
    eye: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z",
    apps: "M4 8h4V4H4v4zm6 12h4v-4h-4v4zm-6 0h4v-4H4v4zm0-6h4v-4H4v4zm6 0h4v-4h-4v4zm6-10v4h4V4h-4zm-6 4h4V4h-4v4zm6 6h4v-4h-4v4zm0 6h4v-4h-4v4z",
    chart: "M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z",
    mail: "M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V8l8 5 8-5v10zm-8-7L4 6h16l-8 5z",
    del: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
    upload: "M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z", save: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
    folder: "M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
  };
  const appIco = (a) => (window.YanIcons ? window.YanIcons.appIcon(a) : `<div class="avatar c${a.color}">${esc(a.icon || "")}</div>`);
  const svg = (name) => `<svg viewBox="0 0 24 24"><path d="${I[name]}"/></svg>`;

  // ---- formatting ----
  const size = (n) => { if (!n) return "0 B"; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i < 2 ? n.toFixed(0) : n.toFixed(1)) + " " + u[i]; };
  const dur = (s) => { if (s == null) return "—"; s = Math.floor(s); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return d ? T("adm.dur_dh", { d, h }) : h ? T("adm.dur_hm", { h, m }) : T("adm.dur_m", { m }); };
  const hours = (h) => h >= 48 ? T("adm.dur_dh", { d: Math.floor(h / 24), h: Math.round(h % 24) }) : `${(+h).toFixed(1)} ${T("adm.h")}`;
  const STATE = (a) => T(`adm.state.${a}`) === `adm.state.${a}` ? a : T(`adm.state.${a}`);
  const dotClass = (a) => ({ active: "on", failed: "bad", activating: "mid", deactivating: "mid" }[a] || "off");
  const pct = (a, b) => (b ? Math.round(100 * a / b) : 0);
  const meterClass = (p, warn, bad) => (p >= bad ? "bad" : p >= warn ? "warn" : "");
  const money = (v) => "$" + (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(4));
  let LOCALE = "ru";
  const fmtBytes = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB";
  const dt = (ts, o) => new Date(ts * 1000).toLocaleString(LOCALE, o);

  // ---- api ----
  async function api(path, opts = {}) {
    const r = await fetch(path, { credentials: "same-origin", ...opts,
      headers: { ...(opts.method && opts.method !== "GET" ? { "x-yanos": "1" } : {}), ...(opts.headers || {}) } });
    if (r.status === 404 && path === "/api/me") { location.reload(); throw new Error("auth"); }
    const body = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    if (!r.ok) { const e = new Error(body?.output || body?.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return body;
  }
  const post = (path) => api(path, { method: "POST" });
  const jpost = (path, body, method = "POST") => api(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });

  // ---- shell ----
  let timer = null, me = null;
  const every = (fn, ms) => { clearInterval(timer); fn(); timer = setInterval(fn, ms); };
  const LAUNCHER = "https://os." + location.host.split(".").slice(1).join(".") + "/";
  const framed = window.parent !== window;   // opened inside YanOS: "exit" closes the frame (music keeps playing)
  document.addEventListener("click", (e) => {
    const a = e.target.closest(`a[href="${LAUNCHER}"]`);
    if (a && framed) { e.preventDefault(); window.parent.postMessage({ yanos: "close" }, LAUNCHER.slice(0, -1)); }
  });
  function bar(title, subtitle, back) {
    const lead = back ? `<button class="icon-btn" data-go="back" aria-label="${esc(T("common.back"))}">${svg("back")}</button>`
      : `<a class="icon-btn" href="${LAUNCHER}" aria-label="YanOS">${svg("back")}</a>`;
    return `<div class="appbar has-back">${lead}
      <div class="title"><span class="brand">YanOS</span> <span class="sect">${esc(title || T("launcher.admin"))}</span>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</div>
      <a class="btn flat" href="${LAUNCHER}" style="margin-right:4px">${esc(T("adm.exit"))}</a></div>`;
  }
  const row = ({ icon, av, name, sub, value, href, cls = "", attrs = "" }) =>
    `<${href ? `a href="${href}"` : "div"} class="row tappable ${av ? "with-avatar" : icon ? "with-icon" : ""} ${cls}" ${attrs}>
      ${av || (icon ? `<span class="row-icon">${svg(icon)}</span>` : "")}
      <div class="body"><div class="name">${name}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>
      ${value != null ? `<div class="value">${value}</div>` : ""}</${href ? "a" : "div"}>`;
  const empty = (key) => `<div class="empty">${esc(T(key))}</div>`;
  function spark(points, idx, max) {
    if (!points || points.length < 2) return "";
    const w = 300, h = 44, n = points.length;
    const xs = (i) => (i / (n - 1)) * w, ys = (v) => h - 2 - (Math.min(v, max) / max) * (h - 4);
    const d = points.map((p, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${ys(p[idx]).toFixed(1)}`).join("");
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path class="area" d="${d}L${w},${h}L0,${h}Z"/><path class="line" d="${d}"/></svg>`;
  }

  // ---- home ----
  async function home() {
    let hist = [];
    const render = async () => {
      const [o, h] = await Promise.all([api("/api/overview"), api("/api/history?span=1h").catch(() => ({ points: hist }))]);
      hist = h.points;
      const s = o.system || {};
      const memUsed = (s.mem_total || 0) - (s.mem_available || 0);
      const memP = pct(memUsed, s.mem_total), diskP = pct(s.disk?.used, s.disk?.total);
      const thr = s.throttled?.now?.length ? ` · ⚠️ ${esc(s.throttled.now.join(", "))}` : "";
      const projects = o.projects.map((p) => {
        const st = p.status;
        const sub = st ? `<span class="dot ${dotClass(st.active)}"></span> ${esc(STATE(st.active))}${st.rss ? " · " + size(st.rss) : ""}${p.subdomain ? " · " + esc(p.subdomain) : ""}`
          : `${esc(T("adm.static_site"))}${p.subdomain ? " · " + esc(p.subdomain) : ""}`;
        return row({ av: avatar(p.title || p.name, p.name), name: esc(p.title || p.name), sub, href: `#/p/${encodeURIComponent(p.name)}` });
      }).join("") || empty("adm.no_projects");
      const svc = Object.entries(o.units || {}).map(([unit, title]) => {
        const st = o.core[unit] || o.external.find((e) => e.unit === unit) || o.projects.find((p) => p.status && `yanos-app@${p.name}.service` === unit)?.status || {};
        return row({ icon: "chart", name: esc(title), sub: `<span class="dot ${dotClass(st.active)}"></span> ${esc(STATE(st.active || "unknown"))}${st.rss ? " · " + size(st.rss) : ""}${st.cpu != null ? " · CPU " + st.cpu + "%" : ""}`,
          href: `#/svc/${encodeURIComponent(unit)}` });
      }).join("");
      app.innerHTML = `<div class="page">${bar(T("launcher.admin"), `Raspberry Pi · ${T("adm.uptime")} ${dur(s.uptime)}`)}
        <div class="section"><div class="section-title">Raspberry Pi</div>
          <div class="grid2">
            <div class="stat"><div class="k">CPU</div><div class="v">${s.cpu ?? "—"}<small> %</small></div>${spark(hist, 1, 100)}</div>
            <div class="stat"><div class="k">${esc(T("adm.temp"))}${thr}</div><div class="v">${s.temp ?? "—"}<small> °C</small></div>${spark(hist, 2, 85)}</div>
            <div class="stat"><div class="k">${esc(T("adm.memory"))}</div><div class="v">${size(memUsed)}<small> / ${size(s.mem_total)}</small></div>
              <div class="meter ${meterClass(memP, 75, 90)}"><i style="width:${memP}%"></i></div></div>
            <div class="stat"><div class="k">${esc(T("adm.disk"))}</div><div class="v">${size(s.disk?.used)}<small> / ${size(s.disk?.total)}</small></div>
              <div class="meter ${meterClass(diskP, 80, 92)}"><i style="width:${diskP}%"></i></div></div>
          </div>
          <div class="small" style="padding:0 21px 12px">load ${(s.load || []).join(" / ")} · ${esc(T("adm.net"))} ↓${size(s.net_rx_bps)}/s ↑${size(s.net_tx_bps)}/s</div></div>
        <div class="section"><div class="section-title">${esc(T("adm.projects"))}</div>${projects}</div>
        <div class="section"><div class="section-title">${esc(T("adm.services"))}</div>${svc}</div>
        <div class="section"><div class="section-title">${esc(T("adm.system"))}</div>
          ${row({ icon: "personAdd", name: esc(T("adm.requests")), value: o.pending ? `<span class="chip on">${o.pending}</span>` : "", href: "#/users" })}
          ${row({ icon: "people", name: esc(T("adm.users")), href: "#/users/approved" })}
          ${row({ icon: "apps", name: esc(T("adm.access")), sub: esc(T("adm.access_sub")), href: "#/access" })}
          ${row({ icon: "link", name: esc(T("adm.invites")), sub: esc(T("adm.invites_sub")), href: "#/invites" })}
          ${row({ icon: "logs", name: esc(T("adm.forms")), sub: esc(T("adm.forms_sub")), href: "#/forms" })}
          ${row({ icon: "apps", name: esc(T("adm.prices")), sub: esc(T("adm.prices_sub")), href: "#/prices" })}
          ${row({ icon: "chart", name: esc(T("adm.analytics")), sub: esc(T("adm.analytics_sub")), href: "#/analytics" })}
          ${row({ icon: "mail", name: esc(T("adm.feedback")), sub: esc(T("adm.feedback_sub")), href: "#/feedback" })}
          ${row({ icon: "eye", name: esc(T("adm.sites")), value: o.sites_pending ? `<span class="chip on">${o.sites_pending}</span>` : "", href: "#/sites" })}
          ${row({ icon: "apps", name: esc(T("adm.review")), sub: esc(T("adm.review_sub")), value: o.dev_pending ? `<span class="chip on">${o.dev_pending}</span>` : "", href: "#/review" })}
          ${row({ icon: "folder", name: esc(T("adm.storage")), sub: esc(me.storage ? T("adm.storage_on") : T("adm.storage_off")), href: "#/storage" })}
          ${row({ icon: "restart", name: esc(T("adm.releases")), sub: o.release ? esc(o.release) : "—", href: "#/releases" })}
          ${row({ icon: "terminal", name: esc(T("adm.core_logs")), href: "#/core" })}
          ${row({ icon: "history", name: esc(T("adm.audit")), href: "#/audit" })}
          ${row({ icon: "logout", name: esc(T("profile.logout")), cls: "danger", attrs: 'data-act="logout"' })}</div>
      </div>`;
    };
    every(() => render().catch(showError), 5000);
  }

  // ---- service: totals, cloud cost, heat map ----
  async function service(unit) {
    clearInterval(timer);
    const s = await api(`/api/service/${encodeURIComponent(unit)}`);
    const t = s.totals, st = s.status || {};
    const days = [1, 2, 3, 4, 5, 6, 0];   // Mon..Sun
    const dayName = (d) => new Date(2024, 0, d === 0 ? 7 : d).toLocaleDateString(LOCALE, { weekday: "short" });
    const heat = Object.fromEntries(s.heat.map((x) => [`${x.d}-${x.h}`, x.cpu]));
    const maxHeat = Math.max(1, ...s.heat.map((x) => x.cpu));
    const cell = (d, h) => { const v = heat[`${d}-${h}`]; return `<i title="${dayName(d)} ${h}:00 — ${v != null ? v.toFixed(1) + "%" : "—"}" style="${v != null ? `opacity:${(0.12 + 0.88 * v / maxHeat).toFixed(2)}` : "opacity:.05"}"></i>`; };
    const maxDay = Math.max(1, ...s.day.map((x) => x.cpu));
    const noData = !t.minutes;
    app.innerHTML = `<div class="page">${bar(s.title, unit, true)}
      <div class="profile">${avatar(s.title, unit, true)}<div><div class="pname">${esc(s.title)}</div>
        <div class="psub"><span class="dot ${dotClass(st.active)}"></span> ${esc(STATE(st.active || "unknown"))}${st.rss ? " · " + size(st.rss) : ""}${st.cpu != null ? " · CPU " + st.cpu + "%" : ""}</div></div></div>
      ${noData ? `<div class="section-footer">${esc(T("adm.no_journal"))}</div>` : `
      <div class="kpi"><div><div class="v">${hours(t.up_hours)}</div><div class="k">${esc(T("adm.up_total"))}</div></div>
        <div><div class="v">${hours(t.down_hours)}</div><div class="k">${esc(T("adm.down_total"))}</div></div>
        <div><div class="v">${(+t.cpu_hours).toFixed(2)}</div><div class="k">${esc(T("adm.cpu_hours"))}</div></div>
        <div><div class="v">${(+t.gb_hours).toFixed(2)}</div><div class="k">${esc(T("adm.gb_hours"))}</div></div></div>
      <div class="section"><div class="section-title">${esc(T("adm.cloud_cost"))}</div>
        ${row({ name: `<b>${money(s.cost.usage)}</b> · ${esc(T("adm.per_month"))} ${money(s.cost.per_month_usage)}`, sub: esc(T("adm.cost_usage")) })}
        ${row({ name: `<b>${money(s.cost.task)}</b> · ${esc(T("adm.per_month"))} ${money(s.cost.per_month_task)}`, sub: esc(T("adm.cost_task", { cpu: s.rates.task_vcpu, gb: s.rates.task_gb })) })}
        ${row({ icon: "chart", name: esc(T("adm.rates")), sub: `vCPU-h $${s.rates.vcpu_hour} · GB-h $${s.rates.gb_hour}`, attrs: "data-rates" })}
        <div class="small" style="padding:0 21px 12px">${esc(T("adm.cost_hint", { days: t.days, since: t.first ? dt(t.first, { day: "numeric", month: "short", year: "numeric" }) : "—" }))}</div></div>
      <div class="section"><div class="section-title">${esc(T("adm.heatmap"))}</div>
        <div class="heat"><span></span>${Array.from({ length: 24 }, (_, h) => `<b>${h % 6 ? "" : h}</b>`).join("")}
        ${days.map((d) => `<span>${esc(dayName(d))}</span>${Array.from({ length: 24 }, (_, h) => cell(d, h)).join("")}`).join("")}</div>
        <div class="small" style="padding:0 21px 12px">${esc(T("adm.heatmap_hint"))}</div></div>
      <div class="section"><div class="section-title">${esc(T("adm.last24"))}</div>
        <div class="bars">${s.day.map((x) => `<i title="${dt(x.hour, { hour: "2-digit", minute: "2-digit" })} · ${x.cpu.toFixed(1)}%" style="height:${Math.round(100 * x.cpu / maxDay)}%;${x.up ? "" : "background:var(--destructive)"}"></i>`).join("")}</div>
        ${row({ name: `${(+t.peak_cpu).toFixed(1)}% · ${size(t.peak_rss)}`, sub: esc(T("adm.peak")) })}</div>`}
    </div>`;
    app.onclick = async (e) => {
      if (!e.target.closest("[data-rates]")) return;
      const v = await form(T("adm.rates"), [{ key: "vcpu_hour", label: "$ / vCPU-hour", type: "number", step: "0.00001" },
        { key: "gb_hour", label: "$ / GB-hour", type: "number", step: "0.00001" }, { key: "task_vcpu", label: T("adm.task_vcpu"), type: "number", step: "0.25" },
        { key: "task_gb", label: T("adm.task_gb"), type: "number", step: "0.5" }], s.rates);
      if (v) { await jpost("/api/rates", v, "PUT"); service(unit); }
    };
  }

  // ---- project ----
  async function project(name) {
    const render = async () => {
      const p = await api(`/api/projects/${encodeURIComponent(name)}`);
      const st = p.status, running = st && st.active === "active";
      const info = [
        p.url && row({ icon: "link", name: `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url.replace("https://", "").replace(/\/$/, ""))}</a>`, sub: esc(T("adm.address")) }),
        st && row({ name: st.rss ? size(st.rss) : "—", sub: esc(T("adm.memory")) }),
        st && row({ name: st.cpu != null ? `${st.cpu} %` : "—", sub: "CPU" }),
        st && row({ name: dur(st.uptime), sub: esc(T("adm.running_for")) }),
        st && row({ name: String(st.restarts), sub: esc(T("adm.restarts")) }),
        p.port && row({ name: `127.0.0.1:${p.port}`, sub: esc(T("adm.port")) }),
        st && row({ icon: "chart", name: esc(T("adm.load_journal")), href: `#/svc/${encodeURIComponent("yanos-app@" + p.name + ".service")}` }),
      ].filter(Boolean).join("");
      app.innerHTML = `<div class="page">${bar(p.title || p.name, null, true)}
        <div class="profile">${avatar(p.title || p.name, p.name, true)}<div><div class="pname">${esc(p.title || p.name)}</div>
          <div class="psub">${st ? `<span class="dot ${dotClass(st.active)}"></span> ${esc(STATE(st.active))}` : esc(T(p.type === "external" ? "adm.external" : "adm.static_site"))}</div>
          ${p.description ? `<div class="psub">${esc(p.description)}</div>` : ""}</div></div>
        ${p.has_process ? `<div class="actions">
          <button class="action" data-act="start" ${running ? "disabled" : ""}>${svg("play")}${esc(T("adm.start"))}</button>
          <button class="action" data-act="restart">${svg("restart")}${esc(T("adm.restart"))}</button>
          <button class="action danger" data-act="stop" ${running ? "" : "disabled"}>${svg("stop")}${esc(T("adm.stop"))}</button>
          <a class="action" href="#/p/${encodeURIComponent(p.name)}/logs">${svg("logs")}${esc(T("adm.logs"))}</a></div>` : ""}
        ${(p.all_developers || []).length ? `<div class="section"><div class="section-title">${esc(T("adm.proj_devs"))}</div>
          <div class="hint" style="padding:0 16px 8px">${esc(T("adm.proj_devs_hint"))}</div>
          ${p.all_developers.map((d) => `<label class="row" style="cursor:pointer"><div class="body"><div class="name">${esc(d.name)}</div></div>
            <input type="checkbox" data-pdev="${d.tg_id}" ${p.developers.includes(d.tg_id) ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)"></label>`).join("")}</div>` : ""}
        ${p.type === "external" ? `<div class="section"><div class="section-title">${esc(T("adm.ext_key_t"))}</div>
          <div class="hint" style="padding:0 16px 10px">${esc(T("adm.ext_key_hint"))}</div>
          <div style="padding:0 16px 14px"><button class="btn" data-extkey>${esc(T("adm.ext_key_copy"))}</button></div></div>` : ""}
        <div class="section"><div class="section-title">${esc(T("adm.info"))}</div>${info}</div></div>`;
      app.dataset.project = p.name;
      app.onchange = async (e) => {
        if (!e.target.matches("[data-pdev]")) return;
        await jpost(`/api/projects/${encodeURIComponent(p.name)}/developers`, { developers: [...app.querySelectorAll("[data-pdev]:checked")].map((x) => Number(x.dataset.pdev)) });
        snackbar(T("common.saved"));
      };
      const kb = app.querySelector("[data-extkey]");
      if (kb) kb.onclick = async () => { const r = await api(`/api/projects/${encodeURIComponent(p.name)}/key`); await navigator.clipboard.writeText(r.key); kb.textContent = T("adm.ext_key_done"); };
    };
    every(() => render().catch(showError), 5000);
  }

  function logsPage(title, url) {
    let first = true;
    const render = async () => {
      const r = await api(url);
      let pre = document.querySelector(".logs");
      if (!pre) { app.innerHTML = `<div class="page">${bar(title, T("adm.logs_refresh"), true)}<pre class="logs"></pre></div>`; pre = document.querySelector(".logs"); }
      const atBottom = innerHeight + scrollY >= document.body.scrollHeight - 40;
      pre.textContent = r.text || "—";
      if (first || atBottom) scrollTo(0, document.body.scrollHeight);
      first = false;
    };
    every(() => render().catch(showError), 3000);
  }

  // ---- users: requests, approve into groups, bans, moving to a new account, support mode ----
  async function users(tab) {
    tab = tab || "pending";
    const render = async () => {
      const { users } = await api("/api/users");
      const by = (s) => users.filter((u) => u.status === s);
      const tabs = ["pending", "approved", "blocked", "rejected", "merged"];
      const nm = (u) => [u.first_name, u.last_name].filter(Boolean).join(" ") || (u.username ? "@" + u.username : String(u.tg_id));
      const btns = {
        pending: [["approve", "adm.approve"], ["link", "adm.link_existing"], ["reject", "adm.reject"], ["ban", "adm.ban", true]],
        approved: [["apps", "adm.apps"], ["groups", "adm.groups"], ["support", "adm.support_mode"], ["move", "adm.move_account"], ["ban", "adm.ban", true]],
        blocked: [["unblock", "adm.unblock"]],
        rejected: [["approve", "adm.approve"], ["ban", "adm.ban", true]],
        merged: [],
      }[tab];
      const list = by(tab).map((u) => { const ub = tab === "approved" ? [...btns.slice(0, 2), ["dev", u.developer ? "adm.dev_off" : "adm.dev_on"], ...btns.slice(2)] : btns;
        return `<div class="row with-avatar">${avatar(nm(u), u.tg_id)}
          <div class="body"><div class="name">${esc(nm(u))}${u.developer ? ` <span class="chip on">${esc(T("adm.dev_badge"))}</span>` : ""}</div>
          <div class="sub">${u.username ? "@" + esc(u.username) + " · " : ""}ID ${u.tg_id}${u.yanos_id ? " · YanOS " + esc(u.yanos_id) : ""}${u.ban_reason ? " · " + esc(u.ban_reason) : ""}</div></div></div>
        ${ub.length ? `<div class="row-buttons">${ub.map(([d, key, danger]) => `<button class="btn flat ${danger ? "danger" : ""}" data-user="${u.tg_id}" data-decision="${d}">${esc(T(key))}</button>`).join("")}</div>` : ""}`; }).join("")
        || empty("adm.empty");
      app.innerHTML = `<div class="page">${bar(T("adm.users"), null, true)}
        <div class="tabs">${tabs.map((k) => `<a class="tab ${k === tab ? "active" : ""}" href="#/users/${k}">${esc(T(`adm.tab.${k}`))}${
          k === "pending" && by("pending").length ? `<span class="count">${by("pending").length}</span>` : ""}</a>`).join("")}</div>
        <div class="section">${list}</div>
        ${tab === "pending" ? `<div class="section-footer">${esc(T("adm.pending_hint"))}</div>` : ""}
        ${tab === "approved" ? `<div class="section-footer">${esc(T("adm.support_hint"))}</div>` : ""}</div>`;
      app.dataset.users = JSON.stringify(users.map((u) => [u.tg_id, nm(u), u.status]));
    };
    every(() => render().catch(showError), 10000);
  }

  async function userAction(id, d) {
    const all = JSON.parse(app.dataset.users || "[]");
    if (d === "groups") {
      const { users, groups } = await api("/api/users");
      const user = users.find((x) => x.tg_id === id);
      if (!groups.length) { snackbar(T("adm.create_group_first")); return; }
      const v = await form(T("adm.groups"), groups.map((g) => ({ key: "g" + g.id, label: g.name, type: "checkbox" })),
        Object.fromEntries(groups.map((g) => ["g" + g.id, user.groups.includes(g.id)])));
      if (v) for (const g of groups) await jpost(`/api/groups/${g.id}/members`, { tg_id: id, member: v["g" + g.id] });
      return;
    }
    if (d === "apps") { location.hash = `#/u/${id}`; return; }
    if (d === "dev") {                                   // a developer account: may send apps (ZIP) for review
      const { users } = await api("/api/users");
      const on = !users.find((x) => x.tg_id === id)?.developer;
      if (!(await confirmDialog(T(on ? "adm.dev_on" : "adm.dev_off"), T(on ? "adm.dev_on_q" : "adm.dev_off_q"), T("common.ok"), !on))) return;
      await jpost(`/api/users/${id}/developer`, { on }); haptic("ok"); snackbar(T("common.saved"));
      return route();
    }
    if (d === "give") {
      const [{ apps }, { items }] = await Promise.all([api("/api/prices"), api(`/api/users/${id}/owned`)]);
      const name = (a) => STR[`app.${a.id}.title`] || a.title || a.id;
      const now = Date.now() / 1000;
      const owned = items.filter((x) => x.until == null || x.until > now)
        .map((x) => `${name(apps.find((a) => a.id === x.app) || { id: x.app })}: ${x.until ? dt(x.until, { day: "numeric", month: "short" }) : T("adm.forever")}`).join(", ");
      const v = await form(T("adm.give_app"), [
        { key: "app", label: T("adm.app"), type: "select", options: apps.map((a) => [a.id, name(a) + (a.buy || a.sub ? " · ⭐" : "")]) },
        { key: "term", label: T("adm.term"), type: "select", options: [["forever", T("adm.forever")], ["30", T("adm.days_n", { n: 30 })],
          ["90", T("adm.days_n", { n: 90 })], ["365", T("adm.days_n", { n: 365 })], ["revoke", T("adm.revoke_app")]], hint: owned ? T("adm.has_now", { list: owned }) : "" },
      ], {}, { ok: T("common.ok") });
      if (v) { await jpost(`/api/users/${id}/grant`, v); haptic("ok"); snackbar(T("common.saved")); }
      return;
    }
    if (d === "ban") {
      const v = await form(T("adm.ban"), [{ key: "reason", label: T("adm.ban_reason"), type: "textarea", rows: 2 }], {}, { ok: T("adm.ban") });
      if (v) { await jpost(`/api/users/${id}/ban`, v); haptic("ok"); }
      return;
    }
    if (d === "support") {
      if (!(await confirmDialog(T("adm.support_mode"), T("adm.support_confirm"), T("common.next")))) return;
      const r = await post(`/api/users/${id}/support`);
      location.href = r.url;
      return;
    }
    if (d === "link" || d === "move") {
      // link: this pending request is an existing user's new account; move: this user moved to a pending account
      const candidates = all.filter(([tid, , st]) => tid !== id && (d === "link" ? st === "approved" : st === "pending"));
      if (!candidates.length) { snackbar(T("adm.no_candidates")); return; }
      const v = await form(T(d === "link" ? "adm.link_existing" : "adm.move_account"), [{ key: "other", label: T(d === "link" ? "adm.pick_old" : "adm.pick_new"),
        type: "select", options: candidates.map(([tid, n]) => [tid, `${n} · ${tid}`]) }], {}, { ok: T("common.next"), hint: "" });
      if (!v) return;
      const [oldId, newId] = d === "link" ? [Number(v.other), id] : [id, Number(v.other)];
      if (!(await confirmDialog(T("adm.transfer_q"), T("adm.transfer_hint"), T("common.ok"), true))) return;
      await jpost(`/api/users/${oldId}/transfer`, { to: newId }); haptic("ok"); snackbar(T("adm.transferred"));
      return;
    }
    await post(`/api/users/${id}/${d}`); haptic("ok"); snackbar(T("common.saved"));
    if (d === "approve") location.hash = `#/u/${id}`;   // right away: tick which apps the new person gets
  }

  async function storage() {
    clearInterval(timer);
    me = await api("/api/me");
    app.innerHTML = `<div class="page">${bar(T("adm.storage"), null, true)}
      <div class="section">${row({ icon: "folder", name: esc(me.storage ? T("adm.storage_on") : T("adm.storage_off")), sub: esc(T("adm.storage_hint")) })}
        ${me.storage ? row({ icon: "restart", name: esc(T("adm.storage_migrate")), sub: esc(T("adm.storage_migrate_hint")), cls: "accent", attrs: "data-migrate" }) : ""}</div></div>`;
    app.onclick = async (e) => {
      if (!e.target.closest("[data-migrate]")) return;
      snackbar(T("adm.storage_migrating"), 60000);
      try { const r = await post("/api/storage/migrate"); snackbar(T("adm.storage_done", { n: r.copied })); } catch (err) { showError(err); }
    };
  }

  async function releases() {
    const ICON = { ok: "✅", failed: "❌", rolled_back: "↩️", held: "✋", rollback_failed: "🆘" };
    const render = async () => {
      const r = await api("/api/releases");
      const hist = [...(r.history || [])].reverse().map((h) => row({ name: `${ICON[h.status] || "•"} ${esc(h.tag)}`,
        sub: `${esc(T(`adm.rel.${h.status}`))} · ${dt(h.ts)}${h.subject ? " · " + esc(h.subject) : ""}${h.note ? " · " + esc(h.note) : ""}` })).join("") || empty("adm.empty");
      app.innerHTML = `<div class="page">${bar(T("adm.releases"), r.checked ? T("adm.checked_at", { t: dt(r.checked, { hour: "2-digit", minute: "2-digit" }) }) : null, true)}
        <div class="section"><div class="section-title">${esc(T("adm.running_now"))}</div>
          ${row({ icon: "restart", name: esc(r.current || "—"), sub: esc(T("adm.updates_every")) })}
          ${r.held ? row({ name: `✋ ${esc(r.held.tag)}`, sub: esc(T("adm.held_hint")) }) : ""}</div>
        <div class="actions"><button class="action" data-rel="update">${svg("restart")}${esc(T("adm.check_now"))}</button>
          <button class="action danger" data-rel="rollback">${svg("history")}${esc(T("adm.rollback"))}</button></div>
        <div class="section"><div class="section-title">${esc(T("adm.history"))}</div>${hist}</div></div>`;
    };
    every(() => render().catch(showError), 10000);
  }

  async function access() {
    clearInterval(timer);
    const a = await api("/api/access");
    const gname = Object.fromEntries(a.groups.map((g) => [g.id, g.name]));
    const uname = Object.fromEntries(a.users.map((u) => [u.tg_id, u.name || "@" + u.username]));
    const who = (rules) => rules.length ? rules.map((r) => r.kind === "all" ? T("adm.all_approved") : r.kind === "group" ? "👥 " + (gname[r.target] || "?") : "👤 " + (uname[r.target] || r.target)).join(", ") : T("adm.only_you");
    app.innerHTML = `<div class="page">${bar(T("adm.access"), null, true)}
      <div class="section"><div class="section-title">${esc(T("adm.groups"))}</div>
        ${a.groups.map((g) => row({ icon: "people", name: esc(g.name), sub: esc(T("adm.members_n", { n: g.members })), attrs: `data-group="${g.id}"` })).join("") || empty("adm.no_groups")}
        ${row({ icon: "personAdd", name: esc(T("adm.new_group")), cls: "accent", attrs: "data-newgroup" })}</div>
      <div class="section"><div class="section-title">${esc(T("adm.apps"))}</div>
        ${a.apps.map((x) => `<div class="row tappable with-avatar" data-app="${esc(x.id)}">${appIco(x)}
          <div class="body"><div class="name">${esc(STR[`app.${x.id}.title`] || x.title || x.id)}</div>
            <div class="sub">${esc(T("adm.acc_use"))}: ${esc(who(x.rules))}</div>
            <div class="sub">${esc(T("adm.acc_see"))}: ${esc(x.visible.length ? who(x.visible) : T("adm.acc_see_all"))}</div>
            <div class="sub">${esc(T("adm.acc_get"))}: ${esc(x.acquire.length ? who(x.acquire) : T("adm.acc_get_default"))}</div></div></div>`).join("")}</div>
      <div class="section-footer">${esc(T("adm.access_hint2"))}</div></div>`;
    app.onclick = async (e) => {
      if (e.target.closest("[data-newgroup]")) {
        const v = await form(T("adm.new_group"), [{ key: "name", label: T("adm.group_name"), required: true }]);
        if (v) { try { await jpost("/api/groups", v); } catch (err) { snackbar(T("adm.group_exists")); } }
        return access();
      }
      const g = e.target.closest("[data-group]");
      if (g) {
        const grp = a.groups.find((x) => String(x.id) === g.dataset.group);
        const v = await form(T("adm.group"), [{ key: "name", label: T("adm.group_name"), required: true }], grp, { danger: T("common.delete") });
        if (v === "__delete__") { if (await confirmDialog(T("adm.delete_group_q"), T("adm.delete_group_hint"), T("common.delete"), true)) await api(`/api/groups/${grp.id}`, { method: "DELETE" }); }
        else if (v) await jpost(`/api/groups/${grp.id}`, v, "PUT");
        return access();
      }
      const ap = e.target.closest("[data-app]");
      if (ap) {
        const x = a.apps.find((y) => y.id === ap.dataset.app);
        const what = await window.YanUI.actionSheet(STR[`app.${x.id}.title`] || x.title || x.id, [
          { key: "use", label: T("adm.acc_use_t"), sub: T("adm.acc_use_sub") },
          { key: "see", label: T("adm.acc_see_t"), sub: T("adm.acc_see_sub") },
          { key: "get", label: T("adm.acc_get_t"), sub: T("adm.acc_get_sub") }]);
        if (!what) return;
        const list = what === "use" ? x.rules : what === "see" ? x.visible : x.acquire;
        const has = (k, t) => list.some((r) => r.kind === k && (k === "all" || r.target === t));
        const fields = [{ key: "all", label: T("adm.all_approved"), type: "checkbox" },
          ...a.groups.map((g) => ({ key: "g" + g.id, label: "👥 " + g.name, type: "checkbox" })),
          ...a.users.map((u) => ({ key: "u" + u.tg_id, label: "👤 " + (u.name || "@" + u.username), type: "checkbox" }))];
        const vals = { all: has("all") };
        a.groups.forEach((g) => { vals["g" + g.id] = has("group", g.id); });
        a.users.forEach((u) => { vals["u" + u.tg_id] = has("user", u.tg_id); });
        const v = await form(T(`adm.acc_${what}_t`), fields, vals, { hint: T(what === "use" ? "adm.acc_use_sub" : what === "see" ? "adm.acc_see_sub2" : "adm.acc_get_sub2") });
        if (!v) return;
        const rules = [];
        if (v.all) rules.push({ kind: "all" });
        a.groups.forEach((g) => v["g" + g.id] && rules.push({ kind: "group", target: g.id }));
        a.users.forEach((u) => v["u" + u.tg_id] && rules.push({ kind: "user", target: u.tg_id }));
        await jpost(`/api/access/${encodeURIComponent(x.id)}`, what === "use" ? { rules } : what === "see" ? { visible: rules } : { acquire: rules }, "PUT");
        haptic("ok"); snackbar(T("common.saved")); return access();
      }
    };
  }

  async function invites() {
    clearInterval(timer);
    const r = await api("/api/invites");
    const gname = Object.fromEntries(r.groups.map((g) => [g.id, g.name]));
    app.innerHTML = `<div class="page">${bar(T("adm.invites"), null, true)}
      <div class="section">${r.invites.map((i) => row({ icon: "link", name: esc(i.link.replace("https://", "")),
        sub: `${i.group_id ? "👥 " + esc(gname[i.group_id] || "?") + " · " : ""}${esc(T("adm.uses_left", { n: i.uses_left }))} · ${dt(i.expires_at, { day: "numeric", month: "short" })}`,
        attrs: `data-inv="${esc(i.code)}"` })).join("") || empty("adm.no_invites")}
        ${row({ icon: "personAdd", name: esc(T("adm.new_invite")), cls: "accent", attrs: "data-newinv" })}</div>
      <div class="section-footer">${esc(T("adm.invites_hint"))}</div></div>`;
    app.onclick = async (e) => {
      if (e.target.closest("[data-newinv]")) {
        const v = await form(T("adm.new_invite"), [{ key: "group_id", label: T("adm.group"), type: "select", options: [["", T("adm.no_group")], ...r.groups.map((g) => [g.id, g.name])] },
          { key: "uses", label: T("adm.uses"), type: "number", value: 1 }, { key: "days", label: T("adm.days"), type: "number", value: 7 }], {}, { ok: T("common.add") });
        if (v) { const n = await jpost("/api/invites", v); navigator.clipboard?.writeText(n.link); snackbar(T("common.copied")); }
        return invites();
      }
      const i = e.target.closest("[data-inv]");
      if (i) {
        const inv = r.invites.find((x) => x.code === i.dataset.inv);
        const v = await form(T("adm.invites"), [{ key: "link", label: "URL" }], { link: inv.link }, { ok: T("settings.copy_link"), danger: T("adm.revoke") });
        if (v === "__delete__") await api(`/api/invites/${inv.code}`, { method: "DELETE" });
        else if (v) { navigator.clipboard?.writeText(inv.link); snackbar(T("common.copied")); }
        return invites();
      }
    };
  }

  /** Questionnaires (forms.py): links to the forms in forms/, their answers as JSON. */
  async function formsPage() {
    clearInterval(timer);
    const r = await api("/api/forms");
    const day = (ts) => dt(ts, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    app.innerHTML = `<div class="page">${bar(T("adm.forms"), null, true)}
      <div class="section">${r.links.map((l) => row({ icon: "logs", name: esc(l.label || l.title), href: `#/forms/${encodeURIComponent(l.id)}`,
        sub: `${l.label ? esc(l.title) + " · " : ""}${esc(T("adm.form_answers", { n: l.answers, max: l.max_answers }))} · ${
          l.state === "open" ? esc(T("adm.form_until", { date: day(l.expires) })) : esc(T("adm.form_state." + l.state))}`,
        value: l.state === "open" ? `<span class="chip on">${esc(T("adm.form_state.open"))}</span>` : "" })).join("") || empty("adm.no_forms")}
        ${row({ icon: "personAdd", name: esc(T("adm.form_new")), cls: "accent", attrs: "data-newform" })}</div>
      <div class="section-footer">${esc(T("adm.forms_hint"))}</div></div>`;
    app.onclick = async (e) => {
      if (!e.target.closest("[data-newform]")) return;
      const v = await form(T("adm.form_new"), [
        { key: "form", label: T("adm.form_form"), type: "select", options: r.forms.map((f) => [f.id, `${f.title} · ${f.langs.join("/").toUpperCase()}`]) },
        { key: "label", label: T("adm.form_label") },
        { key: "days", label: T("adm.form_days"), type: "number", value: 3, half: true },
        { key: "max_answers", label: T("adm.form_max"), type: "number", value: 5, half: true }], {}, { ok: T("common.add") });
      if (!v) return;
      const n = await jpost("/api/forms", v);
      navigator.clipboard?.writeText(n.url); snackbar(T("common.copied"));
      location.hash = `#/forms/${encodeURIComponent(n.id)}`;
    };
  }

  async function formLink(id) {
    clearInterval(timer);
    const l = await api(`/api/forms/${encodeURIComponent(id)}`);
    const base = `/api/forms/${encodeURIComponent(id)}`;
    app.innerHTML = `<div class="page">${bar(l.label || l.title, `${l.title} · ${T("adm.form_state." + l.state)}`, true)}
      <div class="section">${row({ icon: "link", name: esc(l.url.replace("https://", "")), sub: esc(T("adm.form_answers", { n: l.answers, max: l.max_answers })) + " · " +
        esc(T("adm.form_until", { date: dt(l.expires, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })), attrs: "data-copy" })}</div>
      <div class="section">${l.subs.map((s) => row({ icon: "save", name: esc(T("adm.form_answer", { n: s.n })), href: `${base}/${s.n}.json`, attrs: "download",
        sub: `${dt(s.created)} · ${esc((s.language || "").toUpperCase())} · ${esc(T("adm.form_min", { n: s.minutes }))} · ${s.answered}/${s.questions}` })).join("") || empty("adm.empty")}</div>
      <div class="actions"><button class="action" data-copy>${svg("link")}${esc(T("settings.copy_link"))}</button>
        ${l.subs.length ? `<a class="action" href="${base}/all.json" download>${svg("save")}${esc(T("adm.form_all"))}</a>` : ""}
        ${l.state === "open" ? `<button class="action" data-closeform>${svg("stop")}${esc(T("adm.form_close"))}</button>` : ""}
        <button class="action" data-delform>${svg("del")}${esc(T("common.delete"))}</button></div></div>`;
    app.onclick = async (e) => {
      if (e.target.closest("[data-copy]")) { navigator.clipboard?.writeText(l.url); snackbar(T("common.copied")); return; }
      if (e.target.closest("[data-closeform]")) { await post(`${base}/close`); return formLink(id); }
      if (e.target.closest("[data-delform]") && await confirmDialog(T("adm.form_delete_q"), l.label || l.title, T("common.delete"), true)) {
        await api(base, { method: "DELETE" }); location.hash = "#/forms";
      }
    };
  }

  async function sitesPage() {
    clearInterval(timer);
    const { sites } = await api("/api/sites");
    app.innerHTML = `<div class="page">${bar(T("adm.sites"), null, true)}
      <div class="section">${sites.map((s) => row({ icon: "eye", name: esc(s.slug), sub: `${esc(s.name)} · ${esc(T(`adm.site.${s.status}`))}${s.published ? "" : " · " + esc(T("adm.not_published"))}`, attrs: `data-site="${esc(s.slug)}"` })).join("") || empty("adm.no_sites")}</div>
      <div class="section-footer">${esc(T("adm.sites_hint"))}</div></div>`;
    app.onclick = async (e) => {
      const el = e.target.closest("[data-site]");
      if (!el) return;
      const s = sites.find((x) => x.slug === el.dataset.site);
      const v = await form(s.slug, [{ key: "action", label: T("adm.action"), type: "select", options: [
        ["open", T("adm.open_site")], ["approve", T("adm.approve")], ["reject", T("adm.reject")], ["disable", T("adm.disable")]] }], {}, { ok: T("common.ok") });
      if (!v) return;
      if (v.action === "open") { inTelegram ? tg.openLink(s.url) : window.open(s.url, "_blank", "noopener"); return; }
      await jpost(`/api/sites/${s.slug}/${v.action}`); haptic("ok"); sitesPage();
    };
  }

  // ---- store: every app's page (price, carousel promo, texts per language, screenshots) + link apps ----
  const appName = (a) => STR[`app.${a.id}.title`] || a.title || a.id;
  const priceLabel = (a) => !a.listed ? T("adm.hidden") : !(a.buy || a.sub) ? T("adm.free")
    : [a.buy && !a.sub_only ? `${a.buy} ⭐` : "", a.sub ? `${a.sub} ⭐ / ${T("adm.month")}` : ""].filter(Boolean).join(" · ");
  async function prices() {
    clearInterval(timer);
    const r = await api("/api/prices");
    const total = r.payments.reduce((n, x) => n + x.stars, 0);
    const feat = r.apps.filter((a) => a.meta?.featured);
    app.innerHTML = `<div class="page">${bar(T("adm.prices"), null, true)}
      <div class="section"><div class="section-title">${esc(T("adm.apps"))}</div>
        ${r.apps.map((a) => row({ av: `${appIco(a)}`, name: esc(appName(a)),
          sub: esc([T(`adm.kind_${a.category === "plus" ? "plus" : a.kind}`), priceLabel(a), a.meta?.featured ? T("adm.in_carousel") : "", (a.meta?.shots || []).length ? T("adm.shots_n", { n: a.meta.shots.length }) : "",
            a.kind === "link" ? T("adm.link_app") : ""].filter(Boolean).join(" · ")), href: `#/app/${encodeURIComponent(a.id)}` })).join("")}
        ${row({ icon: "personAdd", name: esc(T("adm.add_link_app")), sub: esc(T("adm.add_link_app_sub")), cls: "accent", attrs: "data-newapp" })}
        <label class="row tappable with-icon accent" style="cursor:pointer"><span class="row-icon">${svg("upload")}</span><div class="body"><div class="name">${esc(T("adm.upload_app"))}</div>
          <div class="sub">${esc(T("adm.upload_app_sub"))}</div></div><input type="file" accept=".zip,application/zip" multiple hidden data-zip></label>
        ${row({ icon: "apps", name: esc(T("adm.defaults")), sub: esc(T("adm.defaults_sub")), href: "#/defaults" })}</div>
      <div class="section-footer">${esc(T("adm.store_hint", { n: feat.length }))}</div>
      <div class="section"><div class="section-title">${esc(T("adm.sales"))} · ${total} ⭐</div>
        ${r.payments.map((x) => row({ name: `${esc(appName({ id: x.app }))} · ${x.stars} ⭐`, sub: `${dt(x.ts)} · ID ${x.tg_id} · ${esc(T(x.kind === "sub" ? (x.recurring ? "adm.renewal" : "adm.subscription") : "adm.purchase"))}` })).join("") || empty("adm.empty")}</div></div>`;
    app.onchange = async (e) => {
      if (!e.target.matches("[data-zip]") || !e.target.files[0]) return;
      const files = [...e.target.files];
      if (files.length === 1) {
        const r2 = await uploadZip(files[0], "");
        if (r2) location.hash = `#/app/${encodeURIComponent(r2.id)}`;
        return;
      }
      // several ZIPs at once (e.g. the YanOS Edition apps): one after another; one already here gets a new version
      let ok = 0, fresh = 0;
      for (const [i, f] of files.entries()) {
        snackbar(T("adm.zips_progress", { i: i + 1, n: files.length, name: f.name }), 120000);
        try {
          const r2 = await api("/api/static-apps", { method: "POST", body: f, headers: { "content-type": "application/zip" } });
          ok++; if (!r2.updated) fresh++;
        } catch (err) { snackbar(`${f.name}: ${T(`adm.zip_${err.message}`) !== `adm.zip_${err.message}` ? T(`adm.zip_${err.message}`) : err.message}`, 6000); await new Promise((r) => setTimeout(r, 1500)); }
      }
      haptic("ok"); snackbar(T("adm.zips_done", { ok, n: files.length, fresh }), 6000);
      route();
    };
    app.onclick = async (e) => {
      if (!e.target.closest("[data-newapp]")) return;
      const v = await linkAppForm(null);
      if (v) { const n = await jpost("/api/custom-apps", v); haptic("ok"); location.hash = `#/app/${encodeURIComponent(n.id)}`; }
    };
  }

  const LANGS4 = ["en", "pl", "ru", "uk"];
  const CATS = ["productivity", "finance", "health", "files", "social", "ai", "web", "games", "business", "apps"];
  async function linkAppForm(c) {
    const v = await form(c ? T("adm.link_app") : T("adm.add_link_app"), [
      ...LANGS4.map((l) => ({ key: "t_" + l, label: `${T("adm.app_title")} · ${l.toUpperCase()}`, half: true })),
      { key: "icon", label: T("adm.app_icon"), half: true, placeholder: "🔗" }, { key: "category", label: T("adm.category"), type: "select", half: true, options: CATS.map((k) => [k, STR[`cat.${k}`] || k]) },
      { key: "url", label: "URL", type: "url", placeholder: "https://", required: true },
      { key: "open_in", label: T("adm.open_in"), type: "select", options: [["frame", T("adm.open_frame")], ["browser", T("adm.open_browser")]], hint: T("adm.open_hint") },
    ], c ? { ...Object.fromEntries(LANGS4.map((l) => ["t_" + l, c.title?.[l] || ""])), icon: c.icon, category: c.category, url: c.url, open_in: c.open_in }
      : { icon: "🔗", category: "apps", open_in: "frame" }, c ? { danger: T("common.delete") } : {});
    if (!v || v === "__delete__") return v;
    const title = Object.fromEntries(LANGS4.map((l) => [l, v["t_" + l]]).filter(([, t]) => t));
    if (!Object.keys(title).length) { snackbar(T("adm.need_title")); return null; }
    return { title, icon: v.icon || "🔗", category: v.category, url: v.url, open_in: v.open_in };
  }

  /** A ZIP of an app without a server: new (id "") or a new version of an existing one. */
  async function uploadZip(file, id) {
    snackbar(T("adm.uploading_app"), 60000);
    try {
      const r = await api(`/api/static-apps${id ? "?id=" + encodeURIComponent(id) : ""}`, { method: "POST", body: file, headers: { "content-type": "application/zip" } });
      haptic("ok"); snackbar(T("adm.app_uploaded"));
      return r;
    } catch (err) { snackbar(T(`adm.zip_${err.message}`) !== `adm.zip_${err.message}` ? T(`adm.zip_${err.message}`) : T("common.error") + ": " + err.message, 8000); return null; }
  }

  async function appEditor(id) {
    clearInterval(timer);
    const r = await api("/api/prices");
    const a = r.apps.find((x) => x.id === id);
    if (!a) { location.hash = "#/prices"; return; }
    const m = { featured: false, order: 0, color: "", promo: { title: {}, text: {} }, desc: {}, about: {}, shots: [], ...(a.meta || {}) };
    m.promo = { title: {}, text: {}, ...(m.promo || {}) };
    let lang = me.lang && LANGS4.includes(me.lang) ? me.lang : "en";
    const draw = () => {
      app.innerHTML = `<div class="page">${bar(appName(a), a.kind === "link" ? a.custom?.url : null, true)}
        <div class="section"><div class="section-title">${esc(T("adm.price"))}</div>
          ${row({ name: esc(priceLabel(a)), sub: esc(T("adm.price_tap")), attrs: "data-editprice" })}</div>
        <div class="section"><div class="section-title">${esc(T("adm.showcase"))}</div>
          <label class="field check"><input type="checkbox" data-m="featured" ${m.featured ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("adm.in_carousel_q"))}</span></label>
          <label class="field"><span>${esc(T("adm.needs"))}</span><select data-m="needs">${[["", T("adm.needs_auto")], ["both", STR["needs.badge_both"]], ["phone", STR["needs.badge_phone"]], ["desktop", STR["needs.badge_desktop"]], ["landscape", STR["needs.badge_landscape"]]]
            .map(([v, l]) => `<option value="${v}" ${(m.needs || "") === v ? "selected" : ""}>${esc(l || v)}</option>`).join("")}</select><div class="hint">${esc(T("adm.needs_hint"))}</div></label>
          <label class="field"><span>${esc(T("adm.badge"))}</span><select data-m="badge">${["", "new", "beta", "dev", "soon"]
            .map((v) => `<option value="${v}" ${(m.badge ?? a.badge ?? "") === v ? "selected" : ""}>${esc(v ? STR[`badge.${v}`] || v : T("adm.badge_none"))}</option>`).join("")}</select><div class="hint">${esc(T("adm.badge_hint"))}</div></label>
          <label class="field"><span>${esc(T("adm.store_tab"))}</span><select data-m="tab">${[["", T("adm.tab_auto")], ["apps", STR["store.tab_apps"] || "Apps"], ["games", STR["store.tab_games"] || "Games"], ["business", STR["store.tab_biz"] || "Business"]]
            .map(([v, l]) => `<option value="${v}" ${(m.tab || "") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><div class="hint">${esc(T("adm.store_tab_hint"))}</div></label>
          <div class="field-row"><label class="field"><span>${esc(T("adm.order"))}</span><input type="number" data-m="order" value="${m.order || 0}"></label>
            <label class="field"><span>${esc(T("adm.banner_color"))}</span><input type="color" data-m="color" value="${esc(m.color || "#2f6fed")}" style="height:42px;padding:4px"></label></div></div>
        <div class="section"><div class="section-title">${esc(T("adm.texts"))}</div>
          <div class="tabs" style="margin:4px 16px 8px">${LANGS4.map((l) => `<a class="tab ${l === lang ? "active" : ""}" data-lang="${l}">${l.toUpperCase()}</a>`).join("")}</div>
          <label class="field"><span>${esc(T("adm.promo_title"))}</span><input data-t="promo.title" value="${esc(m.promo.title[lang] || "")}" maxlength="80"></label>
          <label class="field"><span>${esc(T("adm.promo_text"))}</span><input data-t="promo.text" value="${esc(m.promo.text[lang] || "")}" maxlength="200"></label>
          <label class="field"><span>${esc(T("adm.short_desc"))}</span><input data-t="desc" value="${esc(m.desc[lang] || "")}" maxlength="160" placeholder="${esc(a.kind === "builtin" ? STR[`app.${a.id}.desc`] || "" : "")}"></label>
          <label class="field"><span>${esc(T("adm.long_desc"))}</span><textarea data-t="about" rows="5" placeholder="${esc(a.kind === "builtin" ? STR[`app.${a.id}.about`] || "" : "")}">${esc(m.about[lang] || "")}</textarea>
            <div class="hint">${esc(T("adm.texts_hint"))}</div></label></div>
        <div class="section"><div class="section-title">${esc(T("adm.screenshots"))} · ${m.shots.length}/10</div>
          <div class="shots-edit">${m.shots.map((s, i) => `<div><img src="/api/store-shot/${esc(s)}" alt=""><button class="icon-btn" data-delshot="${i}">${svg("del")}</button></div>`).join("")}
            ${m.shots.length < 10 ? `<label class="shot-add">${svg("upload")}<span>${esc(T("adm.add_shot"))}</span><input type="file" accept="image/*" multiple hidden data-upshot></label>` : ""}</div></div>
        ${a.kind === "link" ? `<div class="section">${row({ icon: "link", name: esc(T("adm.link_app")), sub: esc(a.custom?.url || ""), attrs: "data-editlink" })}</div>` : ""}
        ${a.kind === "static" ? `<div class="section"><div class="section-title">${esc(T("adm.static_app"))}</div>
          ${row({ icon: "link", name: esc(a.url), sub: esc(T("adm.static_version", { v: a.custom?.app_version || "—", date: a.custom?.version ? a.custom.version.slice(6, 8) + "." + a.custom.version.slice(4, 6) + "." + a.custom.version.slice(0, 4) : "" })) })}
          <label class="row tappable with-icon accent" style="cursor:pointer"><span class="row-icon">${svg("upload")}</span><div class="body"><div class="name">${esc(T("adm.new_version"))}</div>
            <div class="sub">${esc(T("adm.new_version_sub"))}</div></div><input type="file" accept=".zip,application/zip" hidden data-zipv></label>
          <label class="row tappable with-avatar" style="cursor:pointer">${appIco(a)}<div class="body"><div class="name">${esc(T("adm.app_icon_pic"))}</div>
            <div class="sub">${esc(T("adm.app_icon_pic_sub"))}</div></div><input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" hidden data-icon></label>
          ${(a.custom?.versions || []).length > 1 ? `<div class="section-title" style="margin-top:8px">${esc(T("adm.versions"))}</div>
            ${[...a.custom.versions].reverse().map((x) => row({ icon: "history", name: esc((x.app_version ? x.app_version + " · " : "") + dt(x.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })),
              sub: esc(x.v === a.custom.version ? T("adm.version_live") : fmtBytes(x.size)), value: x.v === a.custom.version ? "" : `<button class="btn flat" data-rollback="${esc(x.v)}">${esc(T("adm.rollback"))}</button>` })).join("")}` : ""}
          ${row({ icon: "del", name: esc(T("adm.delete_app")), cls: "danger", attrs: "data-delstatic" })}</div>` : ""}
        <div class="actions"><button class="action" data-save>${svg("save")}${esc(T("common.save"))}</button></div></div>`;
    };
    const collect = () => {
      app.querySelectorAll("[data-t]").forEach((el) => {
        const [k, sub] = el.dataset.t.split(".");
        const target = sub ? m[k][sub] : m[k];
        if (el.value.trim()) target[lang] = el.value; else delete target[lang];
      });
      m.featured = app.querySelector('[data-m="featured"]').checked;
      m.order = Number(app.querySelector('[data-m="order"]').value) || 0;
      m.tab = app.querySelector('[data-m="tab"]').value;
      m.badge = app.querySelector('[data-m="badge"]').value;
      m.needs = app.querySelector('[data-m="needs"]').value;
      m.color = app.querySelector('[data-m="color"]').value;
    };
    const save = async () => { collect(); await jpost(`/api/store-meta/${encodeURIComponent(id)}`, m, "PUT"); };
    draw();
    app.onclick = async (e) => {
      const lg = e.target.closest("[data-lang]");
      if (lg) { collect(); lang = lg.dataset.lang; return draw(); }
      if (e.target.closest("[data-save]")) { await save(); haptic("ok"); snackbar(T("common.saved")); return; }
      const ds = e.target.closest("[data-delshot]");
      if (ds) { collect(); m.shots.splice(Number(ds.dataset.delshot), 1); await save(); return draw(); }
      if (e.target.closest("[data-editprice]")) {
        const v = await form(appName(a), [
          { key: "buy", label: T("adm.price_buy"), type: "number", hint: T("adm.price_zero") }, { key: "sub", label: T("adm.price_sub"), type: "number" },
          { key: "sub_only", label: T("adm.sub_only"), type: "checkbox" }, { key: "listed", label: T("adm.listed"), type: "checkbox" }], { ...a, sub_only: !!a.sub_only, listed: !!a.listed });
        if (v) { await jpost(`/api/prices/${encodeURIComponent(a.id)}`, v, "PUT"); Object.assign(a, v); haptic("ok"); collect(); draw(); }
        return;
      }
      const rb = e.target.closest("[data-rollback]");
      if (rb) {
        if (await confirmDialog(T("adm.rollback"), T("adm.app_rollback_q"), T("adm.rollback"))) { await jpost(`/api/static-apps/${encodeURIComponent(id)}/rollback`, { version: rb.dataset.rollback }); haptic("ok"); appEditor(id); }
        return;
      }
      if (e.target.closest("[data-delstatic]")) {
        if (await confirmDialog(T("adm.delete_app_q"), appName(a), T("common.delete"), true)) { await api(`/api/custom-apps/${encodeURIComponent(id)}`, { method: "DELETE" }); location.hash = "#/prices"; }
        return;
      }
      if (e.target.closest("[data-editlink]")) {
        const v = await linkAppForm(a.custom);
        if (v === "__delete__") {
          if (await confirmDialog(T("adm.delete_app_q"), appName(a), T("common.delete"), true)) { await api(`/api/custom-apps/${encodeURIComponent(id)}`, { method: "DELETE" }); location.hash = "#/prices"; }
        } else if (v) { await jpost(`/api/custom-apps/${encodeURIComponent(id)}`, v, "PUT"); haptic("ok"); appEditor(id); }
      }
    };
    app.onchange = async (e) => {
      if (e.target.matches("[data-zipv]") && e.target.files[0]) { if (await uploadZip(e.target.files[0], id)) appEditor(id); return; }
      if (e.target.matches("[data-icon]") && e.target.files[0]) {
        const f = e.target.files[0];
        try { await api(`/api/static-apps/${encodeURIComponent(id)}/icon`, { method: "POST", body: f, headers: { "content-type": f.type } }); haptic("ok"); snackbar(T("common.saved")); appEditor(id); }
        catch (err) { snackbar(T("adm.icon_bad")); }
        return;
      }
      if (!e.target.matches("[data-upshot]")) return;
      collect(); await save();
      for (const f of [...e.target.files].slice(0, 10 - m.shots.length)) {
        snackbar(T("adm.uploading", { name: f.name }), 30000);
        try { const res = await fetch(`/api/store-meta/${encodeURIComponent(id)}/shot?name=${encodeURIComponent(f.name)}`, { method: "POST", credentials: "same-origin",
          headers: { "x-yanos": "1", "content-type": f.type || "image/jpeg" }, body: f }).then((x) => x.json()); if (res.id) m.shots.push(res.id); else snackbar(T("common.error") + ": " + (res.error || "")); }
        catch (err) { showError(err); }
      }
      snackbar(T("common.saved")); draw();
    };
  }

  // ---- one user's apps: tick what they may use, for how long ----
  const hm = (s) => s >= 3600 ? `${Math.floor(s / 3600)} ${T("adm.h")} ${Math.round((s % 3600) / 60)} ${T("adm.min")}` : `${Math.round(s / 60)} ${T("adm.min")}`;
  /** Which apps people use: people, opens and time per app, who spends the most time, people active per day. */
  async function analyticsPage(days) {
    clearInterval(timer);
    const d = await api(`/api/analytics?days=${days}`);
    const name = (a) => STR[`app.${a.app}.title`] || a.title || a.app;
    const maxDay = Math.max(1, ...d.daily.map((x) => x.users));
    app.innerHTML = `<div class="page">${bar(T("adm.analytics"), null, true)}
      <div class="field"><div class="segmented">${[7, 30, 90].map((n) => `<button class="${n === days ? "on" : ""}" data-days="${n}">${esc(T("adm.days_n", { n }))}</button>`).join("")}</div></div>
      <div class="section"><div class="section-title">${esc(T("adm.an_total"))}</div>
        ${row({ icon: "people", name: String(d.people), sub: esc(T("adm.an_people")) })}${row({ icon: "chart", name: esc(hm(d.seconds)), sub: esc(T("adm.an_time")) })}
        <div class="an-days">${d.daily.map((x) => `<i title="${x.day}: ${x.users}" style="height:${Math.round(100 * x.users / maxDay)}%"></i>`).join("")}</div>
        <div class="small" style="padding:0 16px 10px">${esc(T("adm.an_daily"))}</div></div>
      <div class="section"><div class="section-title">${esc(T("adm.apps"))}</div>
        ${d.apps.map((a) => `<details class="an-app"><summary>${row({ av: appIco({ id: a.app, icon: "" }), name: esc(name(a)),
            sub: esc(T("adm.an_line", { users: a.users, opens: a.opens })), value: esc(hm(a.seconds)) })}</summary>
          ${a.top.map((u) => row({ name: esc(u.name), sub: `ID ${u.tg_id}`, value: esc(hm(u.seconds)), href: `#/u/${u.tg_id}` })).join("")}</details>`).join("") || empty("adm.empty")}</div>
      <div class="section-footer">${esc(T("adm.an_hint"))}</div></div>`;
    app.onclick = (e) => { const b = e.target.closest("[data-days]"); if (b) location.hash = `#/analytics/${b.dataset.days}`; };
  }

  /** Ideas, bugs and complaints from people: answer (goes to them in the bot) or mark as done. */
  /** Apps developers sent: look inside (download the ZIP), publish or send back with a note; who has a developer account. */
  async function reviewPage() {
    clearInterval(timer);
    const { submissions, developers } = await api("/api/dev-review");
    const ST = { pending: "adm.rv_pending", approved: "adm.rv_approved", rejected: "adm.rv_rejected", withdrawn: "adm.rv_withdrawn" };
    const card = (s) => { const m = s.manifest || {}, desc = m.description && (m.description.ru || m.description.en || Object.values(m.description)[0]);
      return `<div class="row rv-item ${s.status}"><div class="body">
        <div class="name">${esc(m.icon || "🧩")} ${esc(s.title)}${m.version ? ` · v${esc(String(m.version))}` : ""} <span class="chip ${s.status === "pending" ? "on" : ""}">${esc(T(ST[s.status] || s.status))}</span></div>
        <div class="sub">${esc(s.who)} · ${esc(T(s.app_id ? "adm.rv_update" : "adm.rv_new"))} · ${size(s.size)} · ${s.files} ${esc(T("adm.rv_files"))} · ${dt(s.created)}</div>
        ${desc ? `<div class="fb-text">${esc(String(desc))}</div>` : ""}${s.note ? `<div class="sub">${esc(T("adm.rv_note"))}: ${esc(s.note)}</div>` : ""}
        ${s.status === "pending" ? `<div class="fb-actions"><a class="btn flat" href="/api/dev-review/${encodeURIComponent(s.id)}/zip" download>${esc(T("adm.rv_download"))}</a>
          <button class="btn flat" data-rv="${esc(s.id)}" data-d="approve">${esc(T("adm.rv_publish"))}</button>
          <button class="btn flat danger" data-rv="${esc(s.id)}" data-d="reject">${esc(T("adm.rv_reject"))}</button></div>` : ""}
        ${s.status === "approved" && s.result_app ? `<div class="fb-actions"><a class="btn flat" href="#/app/${encodeURIComponent(s.result_app)}">${esc(T("adm.rv_open_card"))}</a></div>` : ""}</div></div>`; };
    const pending = submissions.filter((s) => s.status === "pending"), rest = submissions.filter((s) => s.status !== "pending");
    app.innerHTML = `<div class="page">${bar(T("adm.review"), null, true)}
      <div class="section"><div class="section-title">${esc(T("adm.rv_waiting"))}</div>${pending.map(card).join("") || empty("adm.rv_none")}</div>
      <div class="section-footer">${esc(T("adm.rv_hint"))}</div>
      <div class="section"><div class="section-title">${esc(T("adm.rv_devs"))}</div>${developers.map((d) => row({ av: avatar(d.name, d.tg_id), name: esc(d.name), sub: "ID " + d.tg_id,
        value: `<button class="btn flat danger" data-undev="${d.tg_id}">${esc(T("adm.dev_off"))}</button>` })).join("") || empty("adm.rv_no_devs")}</div>
      <div class="section-footer">${esc(T("adm.rv_devs_hint"))}</div>
      ${rest.length ? `<div class="section"><div class="section-title">${esc(T("adm.rv_history"))}</div>${rest.slice(0, 40).map(card).join("")}</div>` : ""}</div>`;
    app.onclick = async (e) => {
      const b = e.target.closest("[data-rv]");
      if (b) {
        const approve = b.dataset.d === "approve";
        const v = await form(T(approve ? "adm.rv_publish" : "adm.rv_reject"), [{ key: "note", label: T(approve ? "adm.rv_note_opt" : "adm.rv_note_req"), type: "textarea", rows: 3, required: !approve }],
          {}, { ok: T(approve ? "adm.rv_publish" : "adm.rv_reject") });
        if (!v) return;
        try {
          const r = await jpost(`/api/dev-review/${encodeURIComponent(b.dataset.rv)}`, { decision: b.dataset.d, note: v.note || "" });
          haptic("ok"); snackbar(T(approve ? "adm.rv_published" : "adm.rv_sent_back"), 4000);
          if (approve && r.app) { location.hash = `#/app/${encodeURIComponent(r.app)}`; return; }      // prices, carousel, who may use it
        } catch (err) { showError(err); }
        return reviewPage();
      }
      const u = e.target.closest("[data-undev]");
      if (u && await confirmDialog(T("adm.dev_off"), T("adm.dev_off_q"), T("common.ok"), true)) { await jpost(`/api/users/${u.dataset.undev}/developer`, { on: false }); reviewPage(); }
    };
  }

  async function feedbackPage() {
    clearInterval(timer);
    const { items } = await api("/api/feedback");
    const kind = { idea: T("adm.fb_idea"), bug: T("adm.fb_bug"), complaint: T("adm.fb_complaint"), other: T("adm.fb_other") };
    app.innerHTML = `<div class="page">${bar(T("adm.feedback"), null, true)}
      <div class="section">${items.map((f) => `<div class="row fb-item ${f.status}"><div class="body"><div class="name">${esc(kind[f.kind] || f.kind)} · ${esc(f.name)}${f.app ? ` · ${esc(STR[`app.${f.app}.title`] || f.app)}` : ""}</div>
          <div class="fb-text">${esc(f.text)}</div><div class="sub">${dt(f.created_at)} · ID ${f.tg_id}</div>
          <div class="fb-actions"><button class="btn flat" data-reply="${f.id}">${esc(T("adm.fb_reply"))}</button>
            <button class="btn flat" data-done="${f.id}" data-st="${f.status === "done" ? "new" : "done"}">${esc(T(f.status === "done" ? "adm.fb_reopen" : "adm.fb_done"))}</button></div></div></div>`).join("") || empty("adm.empty")}</div></div>`;
    app.onclick = async (e) => {
      const d = e.target.closest("[data-done]");
      if (d) { await jpost(`/api/feedback/${d.dataset.done}`, { status: d.dataset.st }); return feedbackPage(); }
      const r = e.target.closest("[data-reply]");
      if (r) {
        const v = await form(T("adm.fb_reply"), [{ key: "reply", label: T("adm.fb_answer"), type: "textarea", rows: 5, required: true }], {}, { ok: T("adm.fb_send") });
        if (v) { await jpost(`/api/feedback/${r.dataset.reply}`, { reply: v.reply }); haptic("ok"); snackbar(T("adm.fb_sent")); feedbackPage(); }
      }
    };
  }

  /** Starter apps: what every newly approved person gets (personal access and an icon on their home screen). */
  async function defaultApps() {
    clearInterval(timer);
    const [r, d] = await Promise.all([api("/api/prices"), api("/api/default-apps")]);
    const on = new Set(d.apps);
    app.innerHTML = `<div class="page">${bar(T("adm.defaults"), null, true)}
      <div class="section"><div class="section-title">${esc(T("adm.apps"))}</div>
        ${r.apps.map((a) => `<label class="row with-avatar" style="cursor:pointer">${appIco(a)}<div class="body"><div class="name">${esc(appName(a))}</div>
          <div class="sub">${esc(priceLabel(a))}</div></div>
          <input type="checkbox" data-app="${esc(a.id)}" ${on.has(a.id) ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)"></label>`).join("")}</div>
      <div class="section-footer">${esc(T("adm.defaults_hint"))}</div>
      <div class="actions"><button class="action" data-save>${svg("save")}${esc(T("common.save"))}</button></div></div>`;
    app.onclick = async (e) => {
      if (!e.target.closest("[data-save]")) return;
      await jpost("/api/default-apps", { apps: [...app.querySelectorAll("[data-app]:checked")].map((x) => x.dataset.app) }, "PUT");
      haptic("ok"); snackbar(T("common.saved"));
    };
  }

  async function userApps(id) {
    clearInterval(timer);
    const [{ apps, installed }, { users }] = await Promise.all([api(`/api/users/${id}/apps`), api("/api/users")]);
    const u = users.find((x) => x.tg_id === id) || { tg_id: id };
    const nm = [u.first_name, u.last_name].filter(Boolean).join(" ") || (u.username ? "@" + u.username : String(id));
    const usable = (a) => a.via.length || a.personal || a.owned;
    const why = (a) => [a.via.includes("all") ? T("adm.via_all") : "", ...a.via.filter((v) => v.startsWith("group:")).map((v) => T("adm.via_group", { name: v.slice(6) })),
      a.personal ? T("adm.via_personal") : "", a.owned ? (a.owned.until ? T("adm.via_until", { date: dt(a.owned.until, { day: "numeric", month: "short", year: "numeric" }) }) : a.owned.kind === "free" ? T("adm.via_got") : a.owned.gift ? T("adm.via_gift") : T("adm.via_bought")) : ""]
      .filter(Boolean).join(" · ");
    const name = (a) => STR[`app.${a.id}.title`] || a.title || a.id;
    app.innerHTML = `<div class="page">${bar(nm, `ID ${id}${u.yanos_id ? " · YanOS " + u.yanos_id : ""}`, true)}
      <div class="section"><div class="section-title">${esc(T("adm.term_for_new"))}</div>
        <div class="field"><div class="segmented">${[["forever", T("adm.forever")], ["30", T("adm.days_n", { n: 30 })], ["90", T("adm.days_n", { n: 90 })], ["365", T("adm.days_n", { n: 365 })]]
          .map(([v, l], i) => `<button class="${i ? "" : "on"}" data-term="${v}">${esc(l)}</button>`).join("")}</div></div></div>
      <div class="section"><div class="section-title">${esc(T("adm.apps"))}</div>
        ${apps.map((a) => `<label class="row with-avatar" style="cursor:pointer">${appIco(a)}
          <div class="body"><div class="name">${esc(name(a))}${installed.includes(a.id) ? ` <span class="pill">${esc(T("adm.on_home"))}</span>` : ""}</div>
          <div class="sub">${esc(why(a) || T("adm.no_access"))}</div></div>
          <input type="checkbox" data-app="${esc(a.id)}" ${usable(a) ? "checked" : ""} ${a.via.length && !a.personal && !a.owned ? "disabled" : ""} style="width:22px;height:22px;accent-color:var(--accent)"></label>`).join("")}</div>
      <div class="section-footer">${esc(T("adm.user_apps_hint"))}</div>
      <div class="actions"><button class="action" data-saveapps>${svg("save")}${esc(T("common.save"))}</button>
        <a class="action" href="#/users/approved">${svg("people")}${esc(T("adm.users"))}</a></div></div>`;
    let term = "forever";
    app.onclick = async (e) => {
      const t = e.target.closest("[data-term]");
      if (t) { term = t.dataset.term; app.querySelectorAll("[data-term]").forEach((x) => x.classList.toggle("on", x === t)); return; }
      if (!e.target.closest("[data-saveapps]")) return;
      const grant = [], revoke = [];
      app.querySelectorAll("[data-app]").forEach((cb) => {
        const a = apps.find((x) => x.id === cb.dataset.app);
        if (cb.checked && !usable(a)) grant.push(a.id);
        if (!cb.checked && (a.personal || a.owned)) revoke.push(a.id);
      });
      if (!grant.length && !revoke.length) { snackbar(T("adm.nothing_changed")); return; }
      await jpost(`/api/users/${id}/apps`, { grant, revoke, term });
      haptic("ok"); snackbar(T("adm.apps_saved", { plus: grant.length, minus: revoke.length })); userApps(id);
    };
  }

  async function audit() {
    clearInterval(timer);
    const { items } = await api("/api/audit");
    app.innerHTML = `<div class="page">${bar(T("adm.audit"), null, true)}<div class="section">${
      items.map((a) => row({ name: esc(a.action) + (a.target ? " · " + esc(a.target) : ""),
        sub: `${dt(a.ts)}${a.tg_id ? " · " + a.tg_id : ""}${a.details ? " · " + esc(a.details) : ""}` })).join("") || empty("adm.empty")}</div></div>`;
  }

  // Same appearance as the launcher: forced light / dark theme and accent colour from the owner's settings.
  function applyPrefs(p) {
    window.YanUI.setTheme(p.theme || "auto");
    if (p.accent) document.documentElement.style.setProperty("--accent", p.accent);
  }

  function showError(e) { if (e.message !== "auth") snackbar(T("common.error") + ": " + e.message); }

  // ---- events ----
  app.addEventListener("click", async (ev) => {
    if (ev.target.closest("[data-go]")) { history.length > 1 ? history.back() : (location.hash = "#/"); return; }
    const act = ev.target.closest("[data-act]");
    if (act) {
      const a = act.dataset.act;
      if (a === "logout") {
        if (await confirmDialog(T("profile.logout"), T("profile.logout_q"), T("profile.logout"), true)) {
          await fetch("/_yanos/auth/logout", { method: "POST", credentials: "same-origin" }); location.reload();
        }
        return;
      }
      const name = app.dataset.project;
      if (a === "stop" && !(await confirmDialog(T("adm.stop_q"), name, T("adm.stop"), true))) return;
      haptic("medium");
      try { await post(`/api/projects/${encodeURIComponent(name)}/${a}`); haptic("ok"); snackbar(T("common.saved")); }
      catch (e) { haptic("error"); showError(e); }
      route(); return;
    }
    const rel = ev.target.closest("[data-rel]");
    if (rel) {
      const a = rel.dataset.rel;
      if (a === "rollback" && !(await confirmDialog(T("adm.rollback_q"), T("adm.rollback_hint"), T("adm.rollback"), true))) return;
      try { await post(`/api/releases/${a}`); haptic("ok"); snackbar(T(a === "update" ? "adm.checking" : "adm.rollback_started")); } catch (e) { showError(e); }
      return;
    }
    const u = ev.target.closest("[data-decision]");
    if (u) {
      try { await userAction(Number(u.dataset.user), u.dataset.decision); } catch (e) { showError(e); }
      route();
    }
  });

  // The admin re-draws its pages every few seconds: only the first draw after navigating slides in.
  let stillTimer = 0;
  function route() {
    app.onclick = null;
    clearTimeout(stillTimer);
    document.documentElement.classList.remove("still");
    stillTimer = setTimeout(() => document.documentElement.classList.add("still"), 400);
    const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    if (inTelegram) tg.BackButton.hide();   // Telegram keeps its Close button; back is the arrow in our top bar
    if (!parts[0]) return home();
    if (parts[0] === "p" && parts[2] === "logs") return logsPage(`${T("adm.logs")} · ${parts[1]}`, `/api/projects/${encodeURIComponent(parts[1])}/logs?lines=300`);
    if (parts[0] === "p") return project(parts[1]);
    if (parts[0] === "svc") return service(parts[1]);
    if (parts[0] === "users") return users(parts[1]);
    if (parts[0] === "core") return logsPage(T("adm.core_logs"), "/api/core/logs?lines=300");
    if (parts[0] === "audit") return audit();
    if (parts[0] === "releases") return releases();
    if (parts[0] === "access") return access();
    if (parts[0] === "invites") return invites();
    if (parts[0] === "forms") return parts[1] ? formLink(parts[1]) : formsPage();
    if (parts[0] === "sites") return sitesPage();
    if (parts[0] === "storage") return storage();
    if (parts[0] === "prices") return prices();
    if (parts[0] === "app") return appEditor(parts[1]);
    if (parts[0] === "u") return userApps(Number(parts[1]));
    if (parts[0] === "defaults") return defaultApps();
    if (parts[0] === "analytics") return analyticsPage(Number(parts[1]) || 30);
    if (parts[0] === "feedback") return feedbackPage();
    if (parts[0] === "review") return reviewPage();
    location.hash = "#/";
  }

  if (inTelegram) tg.BackButton.onClick(() => history.back());
  window.addEventListener("hashchange", route);
  api("/api/me").then(async (m) => {
    me = m; LOCALE = m.lang;
    applyPrefs(m.prefs || {});
    STR = await fetch(`/_yanos/i18n/${m.lang}.json?v=${document.body.dataset.build || 1}`, { credentials: "same-origin" }).then((r) => r.json());
    document.documentElement.lang = m.lang;
    route();
  }).catch(showError);
})();
