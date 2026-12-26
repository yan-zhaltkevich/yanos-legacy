// Calendar: month grid with the day's agenda, or a 45-day agenda; colours, repeating events, place, reminders
// (the bot sends them), quick add, .ics import and a private subscription link for Google / Apple / Outlook.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const events = Y.docs("calendar", "events");
  let cursor = new Date(); cursor.setDate(1);
  let selected = Y.today(), mode = "month";
  try { mode = localStorage.getItem("yanos-cal-mode") || "month"; } catch (e) {}
  const COLORS = K.COLORS.slice(0, 8);
  const REPEAT = () => [["", T("todo.r_none")], ["daily", T("todo.r_daily")], ["weekdays", T("calendar.r_weekdays")], ["weekly", T("todo.r_weekly")],
    ["monthly", T("todo.r_monthly")], ["yearly", T("todo.r_yearly")]];

  /** Minimal iCalendar (.ics) reader: VEVENT summary/start/end/location/description; RRULE FREQ is kept. */
  function parseICS(text) {
    const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
    const out = []; let ev = null;
    const unesc = (v) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
    const when = (value) => {
      const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
      if (!m) return null;
      if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: "" };
      let d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      if (m[7]) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
      const p2 = (n) => String(n).padStart(2, "0");
      return { date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` };
    };
    for (const line of lines) {
      if (line === "BEGIN:VEVENT") { ev = {}; continue; }
      if (line === "END:VEVENT") { if (ev?.date && ev.title) out.push(ev); ev = null; continue; }
      if (!ev) continue;
      const i = line.indexOf(":"); if (i < 0) continue;
      const key = line.slice(0, i).split(";")[0].toUpperCase(), value = line.slice(i + 1);
      if (key === "SUMMARY") ev.title = unesc(value).slice(0, 200);
      if (key === "DESCRIPTION") ev.notes = unesc(value).slice(0, 2000);
      if (key === "LOCATION") ev.location = unesc(value).slice(0, 200);
      if (key === "DTSTART") Object.assign(ev, when(value) || {});
      if (key === "DTEND") { const w = when(value); if (w?.time && w.date === ev.date) ev.end = w.time; }
      if (key === "RRULE") { const f = (value.match(/FREQ=(\w+)/) || [])[1]; ev.repeat = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[f] || ""; }
    }
    return out;
  }

  async function syncDialog() {
    const r = await Y.api("/api/calendar/feed", { method: "POST", body: {} });
    const v = await Y.form(T("calendar.sync"), [{ key: "url", label: "URL", hint: T("calendar.sync_hint") }],
      { url: r.url }, { ok: T("calendar.copy_feed"), danger: T("calendar.new_feed") });
    if (v === "__delete__") {
      const n = await Y.api("/api/calendar/feed", { method: "POST", body: { rotate: true } });
      navigator.clipboard?.writeText(n.url); Y.snackbar(T("common.copied"));
    } else if (v) { navigator.clipboard?.writeText(r.url); Y.snackbar(T("common.copied")); }
  }

  const evRow = (e, day) => `<div class="ev" data-ev="${esc(e.id)}" data-evday="${esc(day)}">
      <div class="time">${e.time ? esc(e.time) + (e.end ? `<small>${esc(e.end)}</small>` : "") : `<small>${esc(T("calendar.all_day_short"))}</small>`}</div>
      <span class="bar" style="background:${esc(e.color || "var(--accent)")}"></span>
      <div class="body"><div class="name">${esc(e.title)}</div>
        <div class="sub">${[e.invite ? T("calendar.from", { name: e.from || "" }) + " · " + T(`calendar.go_${e.going || "yes"}`) : "",
          e.location, e.repeat ? T("calendar.repeats") : "", e.remind_at ? T("calendar.remind_on") : "", e.notes ? e.notes.split("\n")[0] : ""].filter(Boolean).map(esc).join(" · ")}</div></div>
      ${e.invite || e.work || e.org ? "" : `<button class="icon-btn ev-guests ${(e.guests || []).length ? "on" : ""}" data-guests="${esc(e.id)}" aria-label="guests">${Y.svg("person")}${(e.guests || []).length ? `<b>${e.guests.length}</b>` : ""}</button>`}</div>`;

  async function render(root, ctx) {
    const sp = Y.space();                              // a company space shows the company calendar instead of the personal one
    const [all, inv] = sp ? [(await Y.api(`/api/orgs/${sp}/events`).catch(() => ({ events: [] }))).events.map((e) => ({ ...e, org: sp })), { invites: [] }]
      : await Promise.all([events.list(), Y.api("/api/calendar/invites").catch(() => ({ invites: [] }))]);
    if (Y.has("work") && !sp) {                        // shifts and task deadlines from Work, read-only here
      try {
        await Y.loadApp("work");
        const from = new Date(cursor); from.setDate(1); from.setDate(from.getDate() - 7);
        all.push(...await Y.apps.work.events(Y.isoDay(from) < Y.today() ? Y.isoDay(from) : Y.today(), Y.addDays(Y.today() > Y.isoDay(from) ? Y.today() : Y.isoDay(from), 50)));
      } catch (e) { /* Work is optional */ }
    }
    const pending = inv.invites.filter((x) => x.status === "pending");
    const lang = Y.state.me.lang;
    const first = new Date(cursor); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const dows = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: "short" }));
    const dayLabel = (iso) => new Date(iso + "T00:00:00").toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long" });
    let body;
    if (mode === "month") {
      const dots = (iso) => Y.eventsOn(all, iso).slice(0, 3).map((e) => `<b style="background:${esc(e.color || "var(--accent)")}"></b>`).join("");
      const list = Y.eventsOn(all, selected);
      body = `<div class="wide-grid"><div class="month"><div class="head">${Y.iconBtn("left", "data-m='-1'")}
          <span>${esc(first.toLocaleDateString(lang, { month: "long", year: "numeric" }))}</span>${Y.iconBtn("right", "data-m='1'")}</div>
          <div class="grid7">${dows.map((d) => `<div class="dow">${esc(d)}</div>`).join("")}
          ${days.map((d) => { const k = Y.isoDay(d); return `<div class="day ${d.getMonth() !== first.getMonth() ? "other" : ""} ${k === Y.today() ? "today" : ""} ${k === selected ? "sel" : ""}" data-day="${k}">
            ${d.getDate()}<i>${dots(k)}</i></div>`; }).join("")}</div></div>
        <div class="section">${K.sectionHead(dayLabel(selected), `<button class="mini-btn" data-new>${Y.svg("add")}${esc(T("calendar.event"))}</button>`)}
          ${list.map((e) => evRow(e, selected)).join("") || `<div class="empty">${esc(T("calendar.free"))}</div>`}</div></div>`;
    } else {
      const out = [];
      for (let i = 0; i < 45; i++) {
        const day = Y.addDays(Y.today(), i), list = Y.eventsOn(all, day);
        if (list.length) out.push(`<div class="agenda-day">${esc(i === 0 ? T("home.today") : i === 1 ? T("todo.g_tomorrow") : dayLabel(day))}</div>${list.map((e) => evRow(e, day)).join("")}`);
      }
      body = `<div class="section">${out.join("") || K.emptyState({ icon: "t_calendar", title: T("calendar.nothing_soon"), text: T("calendar.nothing_soon_hint") })}</div>`;
    }
    root.innerHTML = `<div class="page">${Y.bar(sp ? Y.spaceOrg()?.name || ctx.title : ctx.title, { actions: Y.iconBtn("today", 'data-today aria-label="today"') + Y.iconBtn("more", 'data-more aria-label="more"') })}
      ${pending.length ? `<button class="banner cal-inv" data-invites><div class="body"><b>${esc(T("calendar.invites_n", { n: pending.length }))}</b>${esc(pending.map((x) => `${x.from}: ${x.event.title}`).slice(0, 2).join(" · "))}</div>${Y.svg("right")}</button>` : ""}
      ${Y.spaceSwitch ? Y.spaceSwitch("home") : ""}
      <div class="chips">${K.segmented("mode", [["month", T("calendar.month")], ["agenda", T("calendar.agenda")]], mode)}</div>
      ${body}
      <button class="fab" data-new>${Y.svg("add")}<span>${esc(T("calendar.event"))}</span></button>
      <input type="file" id="ics-in" accept=".ics,text/calendar" hidden></div>`;
    root.querySelector(".chips .segmented").style.flex = "1";

    root.querySelector("#ics-in").onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const found = parseICS(await file.text());
      const have = new Set(all.map((x) => `${x.title}|${x.date}|${x.time || ""}`));
      let n = 0;
      for (const ev of found) {
        if (have.has(`${ev.title}|${ev.date}|${ev.time || ""}`)) continue;
        await events.create({ title: ev.title, date: ev.date, time: ev.time || "", end: ev.end || "", notes: ev.notes || "", location: ev.location || "", repeat: ev.repeat || "", color: "" });
        n++;
      }
      Y.haptic("ok"); Y.snackbar(T("calendar.imported", { n })); Y.refresh();
    };
    root.onclick = async (e) => {
      const sg = e.target.closest("[data-seg=mode]");
      if (sg) { mode = sg.dataset.val; try { localStorage.setItem("yanos-cal-mode", mode); } catch (er) {} return Y.refresh(); }
      if (e.target.closest("[data-today]")) { cursor = new Date(); cursor.setDate(1); selected = Y.today(); return Y.refresh(); }
      if (e.target.closest("[data-more]")) {
        const k = await Y.menu(e.target.closest("button"), [{ key: "import", label: T("calendar.import"), icon: K.G.download }, { key: "sync", label: T("calendar.sync"), icon: K.G.repeat }]);
        if (k === "import" && await Y.confirmDialog(T("calendar.import"), T("calendar.import_hint"), T("common.next"))) root.querySelector("#ics-in").click();
        if (k === "sync") syncDialog();
        return;
      }
      const m = e.target.closest("[data-m]");
      if (m) { cursor.setMonth(cursor.getMonth() + Number(m.dataset.m)); return Y.refresh(); }
      if (e.target.closest("[data-invites]")) { if (await invitesSheet(inv.invites)) Y.refresh(); return; }
      const gb = e.target.closest("[data-guests]");
      if (gb) { if (await guestsSheet(all.find((y) => y.id === gb.dataset.guests))) Y.refresh(); return; }
      const ev = e.target.closest("[data-ev]");
      if (ev) {
        const x = all.find((y) => y.id === ev.dataset.ev);
        if (x?.work) return Y.go("#/a/work/shifts");
        if (x?.org) return orgEvent(x, sp);
        if (x?.invite) { const i = inv.invites.find((y) => y.id === x.invite); if (i && await invitesSheet([i])) Y.refresh(); return; }
        return editEvent(x);
      }
      const d = e.target.closest(".day[data-day]");
      if (d) { selected = d.dataset.day; Y.haptic("select"); return Y.refresh(); }
      if (e.target.closest("[data-new]")) return sp ? orgEvent({ date: selected }, sp) : newEvent(selected);
    };
  }

  async function newEvent(date) {
    const ev = await Y.quickEvent(date);
    if (ev) { selected = ev.date; Y.refresh(); }
  }
  async function editEvent(x) {
    const v = await Y.form(T("calendar.edit"), [
      { key: "title", label: T("calendar.title"), required: true },
      { key: "date", label: T("calendar.date"), type: "date", required: true },
      { key: "time", label: T("calendar.time"), type: "time", half: true }, { key: "end", label: T("calendar.end"), type: "time", half: true },
      { key: "location", label: T("calendar.location") },
      { key: "repeat", label: T("todo.repeat"), type: "select", options: REPEAT(), half: true }, { key: "until", label: T("calendar.until"), type: "date", half: true },
      { key: "remind", label: T("calendar.remind"), type: "select", options: Y.remindOptions() },
      { key: "color", label: T("todo.color"), type: "colors", options: COLORS },
      { key: "notes", label: T("calendar.notes"), type: "textarea", rows: 2 },
    ], { ...x, remind: x.remind ?? "", color: x.color || COLORS[0] }, { danger: T("common.delete") });
    if (v === "__delete__") {
      if (await Y.confirmDialog(T("calendar.delete_q"), x.title + ((x.guests || []).length ? " · " + T("calendar.guests_told") : x.repeat ? " · " + T("calendar.all_repeats") : ""), T("common.delete"), true)) {
        await events.del(x.id);
        if ((x.guests || []).length) await Y.api(`/api/calendar/invite/${encodeURIComponent(x.id)}`, { method: "DELETE" }).catch(() => null);
      }
    } else if (v) {
      await events.put(x.id, { ...x, ...v, remind_at: Y.remindAt(v.date, v.time, v.remind) });
      if ((x.guests || []).length) await Y.api(`/api/calendar/invite/${encodeURIComponent(x.id)}`, { method: "POST", body: { guests: x.guests } }).catch(() => null);  // guests get the change
    }
    Y.refresh();
  }

  /** A company event: everyone in the company sees it; the author and the admins can change it. */
  async function orgEvent(x, sp) {
    const editable = !x.id || x.can_edit;
    if (!editable) {
      return Y.sheet(`<h3>${esc(x.title)}</h3><div class="inv-card"><span>${esc([Y.fmtDate(x.date, { weekday: "long", day: "numeric", month: "long" }), x.time ? x.time + (x.end ? "–" + x.end : "") : "", x.location].filter(Boolean).join(" · "))}</span>
        <small>${esc(T("calendar.from", { name: x.author_name || "" }))}</small>${x.notes ? `<span>${esc(x.notes)}</span>` : ""}</div>`);
    }
    const v = await Y.form(x.id ? T("calendar.edit") : T("org.new_event"), [
      { key: "title", label: T("calendar.title"), required: true }, { key: "date", label: T("calendar.date"), type: "date", required: true },
      { key: "time", label: T("calendar.time"), type: "time", half: true }, { key: "end", label: T("calendar.end"), type: "time", half: true },
      { key: "location", label: T("calendar.location") }, { key: "color", label: T("todo.color"), type: "colors", options: COLORS },
      { key: "notes", label: T("calendar.notes"), type: "textarea", rows: 2 },
    ], { color: COLORS[0], ...x }, { danger: x.id ? T("common.delete") : null });
    if (!v) return;
    if (v === "__delete__") await Y.api(`/api/orgs/${sp}/events/${encodeURIComponent(x.id)}`, { method: "DELETE" });
    else if (x.id) await Y.api(`/api/orgs/${sp}/events/${encodeURIComponent(x.id)}`, { method: "PUT", body: v });
    else await Y.api(`/api/orgs/${sp}/events`, { method: "POST", body: v });
    Y.haptic("ok"); Y.refresh();
  }

  const GO = { yes: "calendar.go_yes", maybe: "calendar.go_maybe", no: "calendar.go_no", pending: "calendar.go_pending" };
  /** Who comes to my event: people I share a chat with; each gets an invitation and answers Going / Maybe / Not going. */
  async function guestsSheet(x) {
    if (!x) return false;
    const [{ people }, { guests }] = await Promise.all([Y.api("/api/chat/people").catch(() => ({ people: [] })),
      Y.api(`/api/calendar/invite/${encodeURIComponent(x.id)}`).catch(() => ({ guests: [] }))]);
    const status = Object.fromEntries(guests.map((g) => [g.tg_id, g.status]));
    const on = new Set((x.guests || []).filter((t) => people.some((p) => p.tg_id === t) || status[t]));
    const all = [...people, ...guests.filter((g) => !people.some((p) => p.tg_id === g.tg_id))];
    const res = await Y.sheet(`<h3>${esc(T("calendar.guests"))}</h3><div class="small" style="margin-bottom:8px">${esc(x.title)} · ${esc(T("calendar.guests_hint"))}</div>
      ${all.length ? `<div class="sheet-list">${all.map((p) => `<div class="row tappable with-avatar" data-g="${p.tg_id}">${Y.avatar(p.name, p.tg_id)}
        <div class="body"><div class="name">${esc(p.name)}</div>${status[p.tg_id] ? `<div class="sub go-${status[p.tg_id]}">${esc(T(GO[status[p.tg_id]]))}</div>` : ""}</div>
        <div class="value">${on.has(p.tg_id) ? Y.svg("check") : ""}</div></div>`).join("")}</div>` : `<div class="small">${esc(T("calendar.no_people"))}</div>`}
      <div class="buttons"><button class="btn flat" data-v="1">${esc(T("calendar.send_invites"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const r = e.target.closest("[data-g]");
      if (r) { const t = Number(r.dataset.g); on.has(t) ? on.delete(t) : on.add(t); r.querySelector(".value").innerHTML = on.has(t) ? Y.svg("check") : ""; Y.haptic("select"); return; }
      if (e.target.closest("[data-v]")) close([...on]);
    }) });
    if (!res) return false;
    await events.put(x.id, { ...x, guests: res });
    const r = await Y.api(`/api/calendar/invite/${encodeURIComponent(x.id)}`, { method: "POST", body: { guests: res } }).catch(() => null);
    Y.haptic("ok"); Y.snackbar(r ? T("calendar.invites_sent", { n: r.guests.length }) : T("common.error"));
    return true;
  }

  /** Invitations to me: the event, who invites, and my answer. */
  async function invitesSheet(list) {
    let changed = false;
    await Y.sheet(`<h3>${esc(T("calendar.invites"))}</h3>${list.map((i) => `<div class="inv-card" data-inv="${esc(i.id)}">
        <b>${esc(i.event.title)}</b><span>${esc([i.event.date && new Date(i.event.date + "T00:00:00").toLocaleDateString(Y.state.me.lang, { weekday: "long", day: "numeric", month: "long" }),
          i.event.time ? i.event.time + (i.event.end ? "–" + i.event.end : "") : "", i.event.location].filter(Boolean).join(" · "))}</span>
        <small>${esc(T("calendar.from", { name: i.from }))}${i.event.notes ? " · " + esc(i.event.notes.split("\n")[0]) : ""}</small>
        <div class="segmented">${["yes", "maybe", "no"].map((s) => `<button class="${i.status === s ? "on" : ""}" data-ans="${s}">${esc(T(GO[s]))}</button>`).join("")}</div></div>`).join("")}`,
    { onOpen: (box) => box.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-ans]"); if (!b) return;
      const card = b.closest("[data-inv]");
      await Y.api(`/api/calendar/invites/${encodeURIComponent(card.dataset.inv)}`, { method: "POST", body: { status: b.dataset.ans } });
      card.querySelectorAll("[data-ans]").forEach((x) => x.classList.toggle("on", x === b)); changed = true; Y.haptic("ok");
    }) });
    return changed;
  }
  Y.apps.calendar = { render };
})();
