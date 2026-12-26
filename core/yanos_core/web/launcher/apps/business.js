// My company: a space for a team inside YanOS. The owner (with the "My company" subscription) creates the company and
// adds people by YanOS ID or an invitation link; members get the company's chats and calendar in the company space
// (switch "Personal / Company"), and — with the time tracking module — a company job in Work whose hours the admins see.
// Removing someone only ends their company part: their personal YanOS stays as it was. There is no public company list.
// Routes: #/a/business · #/a/business/people · #/a/business/chats · #/a/business/time · #/a/business/settings · #/a/business/join/<code>
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const enc = encodeURIComponent;
  let month = Y.today().slice(0, 7);
  const shiftMonth = (m, n) => { const d = new Date(m + "-01T12:00:00"); d.setMonth(d.getMonth() + n); return Y.isoDay(d).slice(0, 7); };
  const monthLabel = (m) => new Date(m + "-01T12:00:00").toLocaleDateString(Y.state.me.lang, { month: "long", year: "numeric" });
  const ROLE = { owner: "org.r_owner", admin: "org.r_admin", member: "org.r_member" };

  async function render(root, ctx) {
    const [sub, arg] = ctx.args;
    if (sub === "join" && arg) return join(arg);
    const { orgs, can_create, subscribed, requests = [] } = await Y.api("/api/orgs");
    await Y.reloadOrgs();
    if (requests.length) {                             // invitations into a company: the person decides
      const q = requests[0];
      const yes = await Y.confirmDialog(T("org.request_t", { org: q.name }), T("org.request", { name: q.by, org: q.name, role: T(ROLE[q.role] || "org.r_member") }), T("chat.accept"));
      const r = await Y.api(`/api/orgs/requests/${q.org}`, { method: "POST", body: { accept: !!yes } }).catch(() => null);
      if (r?.id) { await Y.reloadOrgs(); Y.setSpace(r.id); }
      return Y.refresh();
    }
    const cur = orgs.find((o) => o.id === Y.space()) || orgs.find((o) => o.role === "owner") || orgs[0];
    if (!cur) return empty(root, ctx, can_create, subscribed);
    const org = await Y.api(`/api/orgs/${cur.id}`);
    const admin = org.role === "owner" || org.role === "admin";
    const tab = ["people", "chats", "time", "settings"].includes(sub) ? sub : "people";
    const tabs = [["people", T("org.team")], ["chats", T("org.chats")], ...(org.modules.time && admin ? [["time", T("org.time")]] : []), ...(admin ? [["settings", T("org.settings")]] : [])];
    let body = "";
    if (!org.live) body += `<div class="banner warn"><div class="body"><b>${esc(T("org.paused_t"))}</b>${esc(T(org.role === "owner" ? "org.paused_owner" : "org.paused"))}</div>
      ${org.role === "owner" ? `<button class="btn" data-go="#/store/business">${esc(T("org.renew"))}</button>` : ""}</div>`;
    if (tab === "people") body += peopleHtml(org, admin);
    if (tab === "chats") body += `<div class="section">${org.chats.map((c) => Y.row({ icon: "t_chat", name: c.name, sub: T("org.everyone_in"), attrs: `data-chat="${esc(c.id)}"` })).join("")}
        ${admin ? Y.row({ icon: "add", name: T("org.new_chat"), sub: T("org.new_chat_sub"), cls: "accent", attrs: "data-newchat" }) : ""}</div>
      <div class="section-footer">${esc(T("org.chats_hint"))}</div>`;
    if (tab === "time") body += await timeHtml(org);
    if (tab === "settings") body += settingsHtml(org);
    root.innerHTML = `<div class="page">${Y.bar(org.name, { subtitle: T(ROLE[org.role]) + (org.role !== "owner" ? " · " + org.owner_name : "") })}
      <div class="org-head">${Y.orgMark(org)}<div><b>${esc(org.name)}</b>${org.about ? `<span>${esc(org.about)}</span>` : ""}</div></div>
      ${orgs.length > 1 ? `<div class="chips">${orgs.map((o) => `<button class="chip-btn ${o.id === org.id ? "on" : ""}" data-space="${o.id}">${esc(o.name)}</button>`).join("")}</div>` : ""}
      <div class="chips">${K.segmented("otab", tabs, tab)}</div>${body}<input type="file" accept="image/*" hidden data-logo></div>`;
    root.querySelector("[data-seg=otab]").parentElement.style.flex = "1";
    if (Y.space() !== org.id && org.live) { try { localStorage.setItem("yanos-space", String(org.id)); } catch (e) {} }
    root.onchange = async (e) => {
      if (!e.target.matches("[data-logo]") || !e.target.files[0]) return;
      const small = await Y.compressImage(e.target.files[0], 256, 0.85);
      const r = await fetch(`/api/orgs/${org.id}/logo`, { method: "POST", credentials: "same-origin", headers: { "x-yanos": "1", "content-type": small.type || "image/jpeg" }, body: small });
      Y.snackbar(r.ok ? T("common.saved") : T("common.error")); await Y.reloadOrgs(); Y.refresh();
    };
    root.onclick = async (e) => {
      const t = e.target;
      const go = t.closest("[data-go]");
      if (go) return Y.go(go.dataset.go);
      const sg = t.closest("[data-seg=otab]");
      if (sg) return Y.go(sg.dataset.val === "people" ? "#/a/business" : `#/a/business/${sg.dataset.val}`);
      if (t.closest("[data-addm]")) return addMember(org);
      if (t.closest("[data-link]")) return inviteLink(org);
      const rv = t.closest("[data-revoke]");
      if (rv) { await Y.api(`/api/orgs/${org.id}/invites/${enc(rv.dataset.revoke)}`, { method: "DELETE" }); Y.snackbar(T("org.revoked")); return Y.refresh(); }
      const m = t.closest("[data-member]");
      if (m) return memberMenu(org, org.members.find((x) => String(x.tg_id) === m.dataset.member), admin);
      const ch = t.closest("[data-chat]");
      if (ch) { Y.setSpace(org.id); return Y.go(`#/a/chat/${enc(ch.dataset.chat)}`); }
      if (t.closest("[data-newchat]")) {
        const v = await Y.form(T("org.new_chat"), [{ key: "name", label: T("chat.name"), required: true, placeholder: T("org.chat_ph") }]);
        if (v) { await Y.api(`/api/orgs/${org.id}/chats`, { method: "POST", body: v }); Y.refresh(); }
        return;
      }
      const tm = t.closest("[data-tm]");
      if (tm) { month = shiftMonth(month, Number(tm.dataset.tm)); return Y.refresh(); }
      const person = t.closest("[data-tperson]");
      if (person) return personSheet(JSON.parse(decodeURIComponent(person.dataset.tperson)));
      if (t.closest("[data-csv]")) return csv(org);
      if (t.closest("[data-editorg]")) {
        const v = await Y.form(T("org.settings"), [{ key: "name", label: T("org.name"), required: true }, { key: "about", label: T("org.about"), type: "textarea", rows: 3 },
          { key: "color", label: T("todo.color"), type: "colors", options: K.COLORS.slice(0, 8) }], org);
        if (v) { await Y.api(`/api/orgs/${org.id}`, { method: "PUT", body: v }); await Y.reloadOrgs(); Y.refresh(); }
        return;
      }
      if (t.closest("[data-uplogo]")) return root.querySelector("[data-logo]").click();
      if (t.closest("[data-delorg]")) {
        if (!(await Y.confirmDialog(T("org.delete"), T("org.delete_q", { name: org.name }), T("common.delete"), true))) return;
        await Y.api(`/api/orgs/${org.id}`, { method: "DELETE" }); Y.setSpace(0); return Y.go("#/a/business");
      }
    };
  }

  function empty(root, ctx, canCreate, subscribed) {
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      <div class="org-promo">${K.icon("t_work")}<div><b>${esc(T("org.promo_t"))}</b><span>${esc(T("org.promo"))}</span></div></div>
      <div class="section">${[["t_chat", "org.f_chats"], ["t_calendar", "org.f_calendar"], ["person", "org.f_people"], ["timer", "org.f_time"], ["lock", "org.f_private"]]
        .map(([ic, k]) => Y.row({ icon: ic, name: T(k), sub: T(k + "_sub") })).join("")}</div>
      <div class="section" style="padding:14px 16px;display:flex;gap:8px;flex-wrap:wrap">
        ${canCreate ? `<button class="btn" data-create>${esc(T("org.create"))}</button>` : subscribed ? "" : `<button class="btn" data-go="#/store/business">${esc(T("org.see_store"))}</button>`}
        <button class="btn flat" data-code>${esc(T("org.have_code"))}</button></div>
      <div class="section-footer">${esc(T("org.promo_hint"))}</div></div>`;
    root.onclick = async (e) => {
      const go = e.target.closest("[data-go]");
      if (go) return Y.go(go.dataset.go);
      if (e.target.closest("[data-create]")) {
        const v = await Y.form(T("org.create"), [{ key: "name", label: T("org.name"), required: true, placeholder: T("org.name_ph") }, { key: "about", label: T("org.about"), type: "textarea", rows: 2 }], {}, { ok: T("common.create") });
        if (!v) return;
        try { const r = await Y.api("/api/orgs", { method: "POST", body: v }); await Y.reloadOrgs(); Y.setSpace(r.id); Y.haptic("ok"); }
        catch (err) { Y.snackbar(T(`org.e_${err.data?.error}`) !== `org.e_${err.data?.error}` ? T(`org.e_${err.data?.error}`) : T("common.error"), 5000); }
        return;
      }
      if (e.target.closest("[data-code]")) {
        const v = await Y.form(T("org.have_code"), [{ key: "code", label: T("org.code"), required: true, hint: T("org.code_hint") }]);
        if (v) join(String(v.code).trim().split("/").pop());
      }
    };
  }

  async function join(code) {
    try {
      const r = await Y.api("/api/orgs/join", { method: "POST", body: { code } });
      await Y.reloadOrgs(); Y.snackbar(T("org.joined", { name: r.name }), 4000); Y.setSpace(r.id); Y.go("#/a/business");
    } catch (e) { Y.snackbar(T("org.bad_code"), 5000); Y.go("#/a/business"); }
  }

  function peopleHtml(org, admin) {
    const ava = (m) => `<div class="av-wrap">${Y.avatar(m.name, m.tg_id)}${m.pres?.av ? `<img src="/api/avatar/${m.tg_id}?v=${m.pres.av}" alt="" loading="lazy">` : ""}${m.pres?.online ? '<i class="av-on"></i>' : ""}</div>`;
    return `<div class="section">${K.sectionHead(T("org.n_people", { n: org.members.length }))}
        ${org.members.map((m) => `<div class="row tappable with-avatar" data-member="${m.tg_id}">${ava(m)}
          <div class="body"><div class="name">${esc(m.name)}${m.role !== "member" ? ` <span class="pill">${esc(T(ROLE[m.role]))}</span>` : ""}</div>
            <div class="sub">${esc([m.title, m.pres?.status ? [m.pres.emoji, m.pres.status].filter(Boolean).join(" ") : "", m.pres?.online ? T("chat.online") : ""].filter(Boolean).join(" · ") || "YanOS ID " + (m.yanos_id || ""))}</div></div></div>`).join("")}
        ${admin && org.live ? Y.row({ icon: "add", name: T("org.add_person"), sub: T("org.add_person_sub"), cls: "accent", attrs: "data-addm" }) + Y.row({ icon: "copy", name: T("org.invite_link"), sub: T("org.invite_link_sub"), attrs: "data-link" }) : ""}</div>
      ${admin && org.invites.length ? `<div class="section">${K.sectionHead(T("org.active_links"))}${org.invites.map((i) => Y.row({ icon: "copy", name: `…${i.code.slice(-6)}`,
        sub: T("org.link_info", { role: T(ROLE[i.role]), uses: i.uses, date: new Date(i.expires * 1000).toLocaleDateString(Y.state.me.lang, { day: "numeric", month: "short" }) }),
        value: `<button class="mini-btn" data-revoke="${esc(i.code)}">${esc(T("org.revoke"))}</button>` })).join("")}</div>` : ""}
      <div class="section-footer">${esc(T(org.modules.time ? "org.people_hint_time" : "org.people_hint"))}</div>`;
  }

  async function addMember(org) {
    const v = await Y.form(T("org.add_person"), [{ key: "yanos_id", label: T("chat.yanos_id"), required: true, hint: T("org.add_hint") },
      ...(org.role === "owner" ? [{ key: "role", label: T("org.role"), type: "select", options: [["member", T("org.r_member")], ["admin", T("org.r_admin")]] }] : [])], { role: "member" }, { ok: T("common.add") });
    if (!v) return;
    try { const r = await Y.api(`/api/orgs/${org.id}/members`, { method: "POST", body: v }); Y.snackbar(T(r.invited ? "org.invite_sent" : "org.added", { name: r.name }), 4000); Y.refresh(); }
    catch (e) { Y.snackbar(T("chat.not_found"), 5000); }
  }

  async function inviteLink(org) {
    const role = org.role === "owner" ? await Y.actionSheet(T("org.invite_link"), [{ key: "member", label: T("org.r_member"), icon: K.G.person }, { key: "admin", label: T("org.r_admin"), icon: K.G.tune }]) : "member";
    if (!role) return;
    const { code } = await Y.api(`/api/orgs/${org.id}/invite`, { method: "POST", body: { role } });
    const link = `${location.origin}/#/a/business/join/${code}`;
    try { await navigator.clipboard.writeText(link); } catch (e) {}
    Y.sheet(`<h3>${esc(T("org.invite_link"))}</h3><div class="small" style="margin-bottom:10px">${esc(T("org.invite_ready"))}</div>
      <div class="org-code">${esc(link)}</div><div class="small" style="margin-top:8px">${esc(T("org.code_is", { code }))}</div>`);
  }

  async function memberMenu(org, m, admin) {
    if (!m) return;
    const me = m.tg_id === org.me;
    const items = [
      ...(!me ? [{ key: "dm", label: T("org.write"), icon: K.G.send }] : []),
      ...(admin && m.role !== "owner" ? [{ key: "title", label: T("org.job_title"), sub: m.title || "", icon: K.G.edit }] : []),
      ...(org.role === "owner" && m.role === "member" ? [{ key: "admin", label: T("org.make_admin"), icon: K.G.tune }] : []),
      ...(org.role === "owner" && m.role === "admin" ? [{ key: "member", label: T("org.make_member"), icon: K.G.person }] : []),
      ...(admin && !me && m.role !== "owner" && (m.role !== "admin" || org.role === "owner") ? [{ key: "remove", label: T("org.remove"), sub: T("org.remove_sub"), icon: K.G.del, danger: true }] : []),
      ...(me && m.role !== "owner" ? [{ key: "leave", label: T("org.leave"), icon: K.G.logout || K.G.del, danger: true }] : []),
    ];
    if (!items.length) return;
    const k = await Y.actionSheet(m.name, items);
    if (k === "dm") { const r = await Y.api("/api/chat/dm", { method: "POST", body: { tg_id: m.tg_id, org: org.id } }); Y.setSpace(org.id); return Y.go(`#/a/chat/${enc(r.id)}`); }
    if (k === "title") { const v = await Y.form(T("org.job_title"), [{ key: "title", label: T("org.job_title"), placeholder: T("org.title_ph") }], m); if (v) { await Y.api(`/api/orgs/${org.id}/members/${m.tg_id}`, { method: "PUT", body: v }); Y.refresh(); } }
    if (k === "admin" || k === "member") { await Y.api(`/api/orgs/${org.id}/members/${m.tg_id}`, { method: "PUT", body: { role: k } }); Y.refresh(); }
    if (k === "remove" && await Y.confirmDialog(T("org.remove"), T("org.remove_q", { name: m.name }), T("org.remove"), true)) { await Y.api(`/api/orgs/${org.id}/members/${m.tg_id}`, { method: "DELETE" }); Y.refresh(); }
    if (k === "leave" && await Y.confirmDialog(T("org.leave"), T("org.leave_q", { name: org.name }), T("org.leave"), true)) {
      await Y.api(`/api/orgs/${org.id}/members/${m.tg_id}`, { method: "DELETE" }); await Y.reloadOrgs(); Y.setSpace(0); Y.go("#/");
    }
  }

  async function timeHtml(org) {
    const r = await Y.api(`/api/orgs/${org.id}/time?month=${month}`).catch(() => ({ people: [] }));
    const total = r.people.reduce((s, p) => s + p.hours, 0);
    return `<div class="section">${K.sectionHead(monthLabel(month), `${Y.iconBtn("left", 'data-tm="-1" aria-label="prev"')}${Y.iconBtn("right", 'data-tm="1" aria-label="next"')}`)}
        ${r.people.map((p) => Y.row({ av: Y.avatar(p.name, p.tg_id), name: p.name, sub: [p.title, T("org.days_n", { n: p.days }), p.sick ? T("work.sick_n", { n: p.sick }) : "", p.vacation ? T("work.vac_n", { n: p.vacation }) : ""].filter(Boolean).join(" · "),
          value: `<b>${esc((Math.round(p.hours * 10) / 10).toLocaleString(Y.state.me.lang))} ${esc(T("work.h"))}</b>`, attrs: `data-tperson="${enc(JSON.stringify(p))}"` })).join("")}
        <div class="row"><div class="body"><div class="name"><b>${esc(T("org.total"))}</b></div></div><div class="value"><b>${esc((Math.round(total * 10) / 10).toLocaleString(Y.state.me.lang))} ${esc(T("work.h"))}</b></div></div></div>
      <div class="section">${Y.row({ icon: "download", name: T("org.csv"), sub: T("org.csv_sub"), attrs: "data-csv" })}</div>
      <div class="section-footer">${esc(T("org.time_hint"))}</div>`;
  }

  function personSheet(p) {
    Y.sheet(`<h3>${esc(p.name)}</h3><div class="small" style="margin-bottom:8px">${esc(monthLabel(month))} · ${esc((Math.round(p.hours * 10) / 10) + " " + T("work.h"))}</div>
      <div class="sheet-list">${p.shifts.map((s) => `<div class="row"><div class="body"><div class="name">${esc(Y.fmtDate(s.date, { weekday: "short", day: "numeric", month: "short" }))}</div>
        <div class="sub">${esc([s.kind !== "work" ? T(`work.k_${s.kind}`) : "", s.start && s.end ? `${s.start}–${s.end}` : "", s.planned ? T("work.planned") : ""].filter(Boolean).join(" · "))}</div></div>
        <div class="value">${s.kind === "work" ? esc(s.hours + " " + T("work.h")) : ""}</div></div>`).join("") || `<div class="empty">${esc(T("work.no_shifts_t"))}</div>`}</div>`);
  }

  async function csv(org) {
    const r = await Y.api(`/api/orgs/${org.id}/time?month=${month}`);
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [[T("org.csv_name"), T("org.job_title"), T("org.csv_date"), T("work.kind"), T("work.start"), T("work.end"), T("work.h")].map(q).join(";")];
    r.people.forEach((p) => p.shifts.forEach((s) => lines.push([p.name, p.title, s.date, T(`work.k_${s.kind}`), s.start, s.end, String(s.hours).replace(".", ",")].map(q).join(";"))));
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${org.name}-${month}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  function settingsHtml(org) {
    return `<div class="section">${Y.row({ icon: "edit", name: T("org.name_about"), sub: org.name, attrs: "data-editorg" })}
        ${Y.row({ av: Y.orgMark(org), name: T("org.logo"), sub: T("org.logo_sub"), attrs: "data-uplogo" })}</div>
      <div class="section">${K.sectionHead(T("org.modules"))}
        ${Y.row({ icon: "t_work", name: T("app.business.title"), sub: T(org.live ? "org.m_on" : "org.m_off"), value: org.live ? Y.svg("check") : "", attrs: 'data-go="#/store/business"' })}
        ${Y.row({ icon: "timer", name: T("app.biz_time.title"), sub: T(org.modules.time ? "org.m_on" : "org.m_buy"), value: org.modules.time ? Y.svg("check") : "", attrs: 'data-go="#/store/biz_time"' })}
        ${Y.row({ icon: "t_store", name: T("org.more_modules"), sub: T("org.more_modules_sub"), attrs: 'data-go="#/store/@business"' })}</div>
      ${org.role === "owner" ? `<div class="section">${Y.row({ icon: "del", name: T("org.delete"), sub: T("org.delete_sub"), cls: "danger", attrs: "data-delorg" })}</div>` : ""}`;
  }

  Y.apps.business = { render };
})();
