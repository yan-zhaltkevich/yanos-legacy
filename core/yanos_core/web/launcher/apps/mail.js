// Mail: your own mailboxes (Gmail, iCloud, Yandex, Mail.ru, WP, Onet, Interia and any IMAP/SMTP server) inside YanOS.
// Folders, search, unread, reading (HTML letters in a sandbox without scripts, remote pictures only on request),
// attachments (preview, save to Drive), reply / reply all / forward, compose with attachments from Drive or the device.
// Routes: #/a/mail · #/a/mail/<acc>/<folder> · #/a/mail/<acc>/<folder>/<uid> · #/a/mail/compose
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const S = { acc: null, folder: "INBOX", folders: {}, lists: {}, q: "", unread: false, draft: null, seen: new Set(), sel: new Set(), selKey: "" };
  const FRESH = 60000;                       // a list older than this is loaded again when the folder is opened
  const enc = encodeURIComponent;
  try { S.acc = localStorage.getItem("yanos-mail-acc"); } catch (e) {}
  const ROLE_ICON = { inbox: "inbox", sent: "send", drafts: "edit", trash: "del", junk: "flag", archive: "folder", all: "folder", flagged: "star" };

  const errText = (e) => {
    const c = e.data?.error || e.message || "";
    return T(`mail.e_${c}`) !== `mail.e_${c}` ? T(`mail.e_${c}`) : T("common.error") + ": " + c;
  };
  const when = (ts) => {
    if (!ts) return "";
    const d = new Date(ts * 1000), now = new Date(), lang = Y.state.me.lang;
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
    return d.toLocaleDateString(lang, d.getFullYear() === now.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  };
  const folderTitle = (f) => f.role && f.role !== "flagged" && f.role !== "all" ? T(`mail.f_${f.role}`) : f.title;
  const initials = (s) => (String(s || "?").trim()[0] || "?").toUpperCase();
  const who = (list) => (list || []).map((a) => a.name || a.email).join(", ");
  const addr = (list) => (list || []).map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(", ");

  async function accounts() { return (await Y.api("/api/mail/accounts")).accounts; }
  async function folders(acc, fresh) {
    if (!S.folders[acc] || fresh) S.folders[acc] = (await Y.api(`/api/mail/${enc(acc)}/folders${fresh ? "?fresh=1" : ""}`)).folders;
    return S.folders[acc];
  }

  // ---- adding a mailbox: choose the service -> its instructions with links -> address and password ----
  const PROVIDERS = [
    { k: "gmail", t: "Gmail", ph: "name@gmail.com", c: "#ea4335", app: true, steps: 3,
      links: [["mail.l_2sv", "https://myaccount.google.com/signinoptions/twosv"], ["mail.l_apppw", "https://myaccount.google.com/apppasswords"]] },
    { k: "icloud", t: "iCloud", ph: "name@icloud.com", c: "#3a8ee6", app: true, steps: 2, links: [["mail.l_apple", "https://account.apple.com/account/manage"]] },
    { k: "yandex", t: "Yandex", ph: "name@yandex.ru", c: "#fc3f1d", app: true, steps: 2,
      links: [["mail.l_imap", "https://mail.yandex.ru/#setup/client"], ["mail.l_apppw", "https://id.yandex.ru/security/app-passwords"]] },
    { k: "mailru", t: "Mail.ru", ph: "name@mail.ru", c: "#0077ff", app: true, steps: 2, links: [["mail.l_apppw", "https://account.mail.ru/user/2-step-auth/passwords"]] },
    { k: "yahoo", t: "Yahoo", ph: "name@yahoo.com", c: "#6001d2", app: true, steps: 2, links: [["mail.l_apppw", "https://login.yahoo.com/account/security"]] },
    { k: "outlook", t: "Outlook", ph: "name@outlook.com", c: "#0f6cbd", steps: 1, links: [] },
    { k: "wp", t: "WP", ph: "name@wp.pl", c: "#e4002b", steps: 1, links: [["mail.l_settings", "https://poczta.wp.pl"]] },
    { k: "onet", t: "Onet", ph: "name@onet.pl", c: "#ff4b00", steps: 1, links: [["mail.l_settings", "https://poczta.onet.pl"]] },
    { k: "interia", t: "Interia", ph: "name@interia.pl", c: "#e30613", steps: 1, links: [["mail.l_settings", "https://poczta.interia.pl"]] },
    { k: "other", t: "", ph: "name@example.com", c: "#6b7280", steps: 1, links: [] },
  ];
  const pTitle = (p) => p.t || T("mail.other");

  async function addAccount() {
    const k = await Y.sheet(`<h3>${esc(T("mail.add"))}</h3><div class="small" style="margin-bottom:12px">${esc(T("mail.choose"))}</div>
      <div class="prov-grid">${PROVIDERS.map((p) => `<button class="prov" data-p="${p.k}"><span class="prov-ic" style="background:${p.c}">${esc(pTitle(p)[0])}</span><span>${esc(pTitle(p))}</span></button>`).join("")}</div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) close(b.dataset.p); }) });
    if (!k) return false;
    const p = PROVIDERS.find((x) => x.k === k);
    const go = await Y.sheet(`<h3>${esc(pTitle(p))}</h3>
      <ol class="prov-steps">${Array.from({ length: p.steps }, (_, i) => `<li>${esc(T(`mail.s_${p.k}_${i + 1}`))}</li>`).join("")}</ol>
      ${p.links.length ? `<div class="prov-links">${p.links.map(([lk, url]) => `<button class="btn flat" data-url="${esc(url)}">${Y.svg("open")}${esc(T(lk))}</button>`).join("")}</div>` : ""}
      <div class="buttons"><button class="btn flat" data-v="1">${esc(T(p.app ? "mail.have_password" : "common.next"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const u = e.target.closest("[data-url]"); if (u) { Y.openLink(u.dataset.url); return; }
      if (e.target.closest('[data-v="1"]')) close(true);
    }) });
    if (!go) return false;
    const other = p.k === "other";
    const v = await Y.form(pTitle(p), [
      { key: "email", label: T("mail.address"), type: "email", required: true, placeholder: p.ph },
      { key: "password", label: T(p.app ? "mail.app_pw_label" : "mail.password"), type: "password", required: true, hint: p.app ? T("mail.app_pw_hint") : "" },
      { key: "name", label: T("mail.your_name") },
      ...(other ? [{ key: "imap_host", label: "IMAP", placeholder: "imap.example.com", half: true }, { key: "imap_port", label: T("mail.port"), type: "select", options: [["993", "993 SSL"], ["143", "143 STARTTLS"]], half: true },
        { key: "smtp_host", label: "SMTP", placeholder: "smtp.example.com", half: true }, { key: "smtp_port", label: T("mail.port"), type: "select", options: [["465", "465 SSL"], ["587", "587 STARTTLS"], ["2525", "2525 STARTTLS"]], half: true },
        { key: "login", label: T("mail.login"), hint: T("mail.login_hint") }] : []),
    ], { name: Y.state.me.nickname, imap_port: "993", smtp_port: "465" }, { ok: T("mail.connect_btn") });
    if (!v) return false;
    const body = { ...v };
    if (!other) { delete body.imap_port; delete body.smtp_port; }
    Y.snackbar(T("mail.checking"), 30000);
    try {
      const r = await Y.api("/api/mail/accounts", { method: "POST", body });
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      S.acc = r.id; try { localStorage.setItem("yanos-mail-acc", r.id); } catch (e) {}
      Y.haptic("ok"); Y.snackbar(T("mail.connected")); return true;
    } catch (e) {
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      await Y.confirmDialog(T("mail.cant_connect"), errText(e) + (e.data?.error === "auth" && p.app ? " " + T("mail.app_pw_again") : ""), "OK");
      return false;
    }
  }

  async function editAccount(a) {
    const k = await Y.actionSheet(a.email, [
      { key: "edit", label: T("mail.settings"), sub: T("mail.settings_sub"), icon: K.G.tune },
      { key: "notify", label: a.notify ? T("mail.notify_off") : T("mail.notify_on"), sub: T("mail.notify_sub"), icon: K.G.alarm },
      { key: "del", label: T("mail.remove"), sub: T("mail.remove_sub"), icon: K.G.del, danger: true }]);
    if (k === "notify") { await Y.api(`/api/mail/accounts/${enc(a.id)}`, { method: "PUT", body: { notify: !a.notify } }); Y.snackbar(T("common.saved")); return true; }
    if (k === "del") {
      if (!(await Y.confirmDialog(T("mail.remove"), T("mail.remove_q", { email: a.email }), T("common.delete"), true))) return false;
      await Y.api(`/api/mail/accounts/${enc(a.id)}`, { method: "DELETE" }); S.acc = null; return true;
    }
    if (k !== "edit") return false;
    const v = await Y.form(a.email, [
      { key: "name", label: T("mail.your_name") }, { key: "signature", label: T("mail.signature"), type: "textarea", rows: 3 },
      { key: "password", label: T("mail.new_password"), type: "password", hint: T("mail.new_password_hint") },
      { key: "imap_host", label: "IMAP", half: true }, { key: "imap_port", label: T("mail.port"), type: "select", options: [["993", "993 SSL"], ["143", "143 STARTTLS"]], half: true },
      { key: "smtp_host", label: "SMTP", half: true }, { key: "smtp_port", label: T("mail.port"), type: "select", options: [["465", "465 SSL"], ["587", "587 STARTTLS"], ["2525", "2525 STARTTLS"]], half: true },
      { key: "login", label: T("mail.login"), hint: T("mail.login_hint") },
    ], { ...a, imap_port: String(a.imap_port), smtp_port: String(a.smtp_port), login: a.login || "" });
    if (!v) return false;
    try { await Y.api(`/api/mail/accounts/${enc(a.id)}`, { method: "PUT", body: v }); Y.snackbar(T("common.saved")); return true; }
    catch (e) { Y.snackbar(errText(e), 8000); return false; }
  }

  // ---- list ----
  async function render(root, ctx) {
    const [sub, folderArg, uidArg] = ctx.args;
    if (sub === "compose") return compose(root, ctx);
    const accs = await accounts();
    if (!accs.length) {
      root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
        <div class="section">${K.emptyState({ icon: "t_mail", title: T("mail.empty_t"), text: T("mail.empty") })}
          <div style="padding:0 16px 16px;text-align:center"><button class="btn" data-add>${esc(T("mail.add"))}</button></div></div>
        <div class="section-footer">${esc(T("mail.privacy"))}</div></div>`;
      root.onclick = async (e) => { if (e.target.closest("[data-add]") && await addAccount()) Y.refresh(); };
      return;
    }
    if (sub && accs.some((a) => a.id === sub)) S.acc = sub;
    if (!accs.some((a) => a.id === S.acc)) S.acc = accs[0].id;
    try { localStorage.setItem("yanos-mail-acc", S.acc); } catch (e) {}
    if (folderArg) S.folder = folderArg;
    const acc = accs.find((a) => a.id === S.acc);
    if (uidArg && !Y.wide()) return readView(root, ctx, acc, S.folder, Number(uidArg));
    const key = `${S.acc}|${S.folder}|${S.q}|${S.unread}`;
    let fl = [], data = S.lists[key], error = "";
    const stale = data && Date.now() - (data._at || 0) > FRESH && !data.page;     // shown at once, refreshed right after
    if (S.selKey !== key) { S.sel.clear(); S.selKey = key; }
    try {
      [fl, data] = await Promise.all([folders(S.acc, S.forceFolders), data ? Promise.resolve(data)
        : Y.api(`/api/mail/${enc(S.acc)}/messages?folder=${enc(S.folder)}&q=${enc(S.q)}${S.unread ? "&unread=1" : ""}`)]);
      if (!data._at) data._at = Date.now();
      S.forceFolders = false;
      S.lists[key] = data;
    } catch (e) { error = errText(e); data = { items: [], total: 0 }; }
    const selBar = S.sel.size ? `<div class="mail-bulk">${Y.iconBtn("close", 'data-bulk="clear" aria-label="close"')}
        <b>${esc(T("mail.selected", { n: S.sel.size }))}</b><button class="btn flat" data-bulk="all">${esc(T("mail.select_all"))}</button>
        <span class="mb-acts">${Y.iconBtn("check", `data-bulk="read" title="${esc(T("mail.mark_read"))}"`)}${Y.iconBtn("mail", `data-bulk="unread" title="${esc(T("mail.mark_unread"))}"`)}
        ${Y.iconBtn("folder", `data-bulk="move" title="${esc(T("mail.move_to"))}"`)}${Y.iconBtn("del", `data-bulk="del" title="${esc(T("common.delete"))}"`)}</span></div>` : "";
    data.items.forEach((m) => m.from_email && S.seen.add(m.from_email));
    const cur = fl.find((f) => f.name === S.folder) || { name: S.folder, title: S.folder };
    const wide = Y.wide();
    const navHtml = `<aside class="mail-nav">${accs.map((a) => `<button class="mn-acc ${a.id === S.acc ? "on" : ""}" data-acc="${esc(a.id)}">
        <span class="mail-av sm" style="--h:${[...a.email].reduce((s, c) => s + c.charCodeAt(0), 0) % 360}">${esc(initials(a.email))}</span>
        <span class="mn-name">${esc(a.email)}</span>${a.unread ? `<b>${a.unread}</b>` : ""}</button>
        ${a.id === S.acc ? fl.map((f) => `<button class="mn-f ${f.name === S.folder ? "on" : ""}" data-folder="${esc(f.name)}">${Y.svg(ROLE_ICON[f.role] || "folder")}<span>${esc(folderTitle(f))}</span></button>`).join("") : ""}`).join("")}
        <button class="mn-f mn-add" data-addacc>${Y.svg("add")}<span>${esc(T("mail.add"))}</span></button></aside>`;
    const accChips = !wide && accs.length > 1 ? `<div class="chips mail-accs">${accs.map((a) => `<button class="chip-btn ${a.id === S.acc ? "on" : ""}" data-acc="${esc(a.id)}">${esc(a.email)}${a.unread ? ` <span class="cnt">${a.unread}</span>` : ""}</button>`).join("")}</div>` : "";
    const listHtml = `${accChips}
      <form class="searchbar" data-search><span>${Y.svg("search")}</span><input name="q" value="${esc(S.q)}" placeholder="${esc(T("mail.search"))}" enterkeyhint="search"></form>
      <div class="chips mail-folders">${wide ? "" : fl.map((f) => `<button class="chip-btn ${f.name === S.folder ? "on" : ""}" data-folder="${esc(f.name)}">${esc(folderTitle(f))}</button>`).join("")}
        <button class="chip-btn ${S.unread ? "on" : ""}" data-unread>${esc(T("mail.unread"))}</button></div>
      ${error ? `<div class="banner"><div class="body"><b>${esc(T("mail.cant_load"))}</b>${esc(error)}</div><button class="btn flat" data-retry>${esc(T("common.retry"))}</button></div>` : ""}
      ${acc.error && !error ? `<div class="banner"><div class="body"><b>${esc(T("mail.check_failed"))}</b>${esc(T(`mail.e_${acc.error}`))}</div><button class="btn flat" data-accset="${esc(acc.id)}">${esc(T("mail.settings"))}</button></div>` : ""}
      ${selBar}
      <div class="section mail-list ${S.sel.size ? "selecting" : ""}">${data.items.map((m) => `<div class="row tappable mail-row ${m.seen ? "" : "unread"} ${String(m.uid) === uidArg ? "on" : ""} ${S.sel.has(m.uid) ? "sel" : ""}" data-open="${m.uid}">
          <div class="mail-av" data-pick="${m.uid}" style="--h:${[...m.from].reduce((s, c) => s + c.charCodeAt(0), 0) % 360}"><span>${esc(initials(m.from))}</span>${Y.svg("check")}</div>
          <div class="body"><div class="mail-top"><span class="name">${esc(cur.role === "sent" || cur.role === "drafts" ? m.to.join(", ") || "—" : m.from || "—")}</span><span class="mail-date">${esc(when(m.date))}</span></div>
            <div class="sub">${m.flagged ? `<i class="mail-flag">${Y.svg("star")}</i>` : ""}${m.attach ? `<i class="mail-clip">${Y.svg("file")}</i>` : ""}${esc(m.subject || T("mail.no_subject"))}</div></div></div>`).join("")
        || (error ? "" : K.emptyState({ icon: "inbox", title: S.q ? T("mail.nothing_found") : T("mail.folder_empty") }))}
        ${data.more ? `<button class="home-more" data-more>${esc(T("mail.more"))}</button>` : ""}</div>
      <div class="section-footer">${esc(data.total ? T("mail.n_letters", { n: data.total }) : "")}</div>`;
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: acc.email, actions: Y.iconBtn("repeat", 'data-reload aria-label="refresh"') + (Y.wide() ? Y.iconBtn("edit", 'data-compose aria-label="compose"') : "") + Y.iconBtn("more", 'data-accounts aria-label="accounts"') })}
      ${wide ? `<div class="mail-split">${navHtml}<div class="mail-col">${listHtml}</div><div class="mail-read" data-reader>${uidArg ? "" : `<div class="section">${K.emptyState({ icon: "t_mail", title: T("mail.pick") })}</div>`}</div></div>` : listHtml}
      <button class="fab" data-compose aria-label="compose">${Y.svg("edit")}</button></div>`;
    if (Y.wide() && uidArg) readInto(root.querySelector("[data-reader]"), acc, S.folder, Number(uidArg));
    root.querySelector("[data-search]").onsubmit = (e) => { e.preventDefault(); S.q = e.target.q.value.trim(); Y.refresh(); };
    if (stale) setTimeout(async () => {
      try {
        const fresh = await Y.api(`/api/mail/${enc(S.acc)}/messages?folder=${enc(S.folder)}&q=${enc(S.q)}${S.unread ? "&unread=1" : ""}`);
        if (S.lists[key] !== data) return;
        S.lists[key] = { ...fresh, _at: Date.now() };
        if (JSON.stringify(fresh.items.map((m) => [m.uid, m.seen, m.flagged])) !== JSON.stringify(data.items.map((m) => [m.uid, m.seen, m.flagged]))) Y.refresh();
      } catch (err) { /* keep the old list */ }
    }, 0);
    if (!S.q && !error) Y.every(async () => {        // new letters show up without pressing "refresh"
      if (document.hidden || S.sel.size || S.lists[key] !== data) return;
      try {
        const fresh = await Y.api(`/api/mail/${enc(S.acc)}/messages?folder=${enc(S.folder)}${S.unread ? "&unread=1" : ""}`);
        const sig2 = (d) => d.items.slice(0, 30).map((m) => `${m.uid}${m.seen ? 1 : 0}${m.flagged ? 1 : 0}`).join(",");
        if (sig2(fresh) === sig2(data) || S.lists[key] !== data) return;
        S.lists[key] = { ...fresh, _at: Date.now() }; Y.refresh();
      } catch (err) { /* offline: try again next time */ }
    }, 45000);
    const bulk = async (what) => {
      const uids = [...S.sel], body = { folder: S.folder, uids };
      try {
        if (what === "read" || what === "unread") await Y.api(`/api/mail/${enc(S.acc)}/flags`, { method: "POST", body: { ...body, flag: "seen", on: what === "read" } });
        else if (what === "del") {
          if (!(await Y.confirmDialog(T("common.delete"), T("mail.selected", { n: uids.length }), T("common.delete"), true))) return;
          await Y.api(`/api/mail/${enc(S.acc)}/delete`, { method: "POST", body });
        } else if (what === "move") {
          const dest = await Y.actionSheet(T("mail.move_to"), fl.filter((f) => f.name !== S.folder && f.role !== "all" && f.role !== "flagged")
            .map((f) => ({ key: f.name, label: folderTitle(f), icon: K.G[ROLE_ICON[f.role]] || K.G.folder })));
          if (!dest) return;
          await Y.api(`/api/mail/${enc(S.acc)}/move`, { method: "POST", body: { ...body, dest } });
        }
      } catch (err) { return Y.snackbar(errText(err), 6000); }
      Y.haptic("ok"); Y.snackbar(T("mail.done_n", { n: uids.length }));
      S.sel.clear(); S.lists = {}; Y.refresh();
    };
    root.onclick = async (e) => {
      const t = e.target;
      const bk = t.closest("[data-bulk]");
      if (bk) {
        const w = bk.dataset.bulk;
        if (w === "clear") { S.sel.clear(); return Y.refresh(); }
        if (w === "all") { data.items.forEach((m) => S.sel.add(m.uid)); return Y.refresh(); }
        return bulk(w);
      }
      const pk = t.closest("[data-pick]") || (S.sel.size && t.closest("[data-open]"));
      if (pk) {                                         // the circle (or any row while choosing) selects letters
        const u = Number(pk.dataset.pick || pk.dataset.open);
        S.sel.has(u) ? S.sel.delete(u) : S.sel.add(u); Y.haptic("select"); return Y.refresh();
      }
      const o = t.closest("[data-open]");
      if (o) {
        const item = data.items.find((m) => String(m.uid) === o.dataset.open); if (item) item.seen = true;
        return Y.go(`#/a/mail/${enc(S.acc)}/${enc(S.folder)}/${o.dataset.open}`);
      }
      const ac = t.closest("[data-acc]");
      if (ac) { S.acc = ac.dataset.acc; S.folder = "INBOX"; S.q = ""; Y.haptic("select"); return Y.go(`#/a/mail/${enc(S.acc)}`); }
      if (t.closest("[data-addacc]")) { if (await addAccount()) { S.lists = {}; Y.go("#/a/mail"); Y.refresh(); } return; }
      const f = t.closest("[data-folder]");
      if (f) { S.folder = f.dataset.folder; S.q = ""; Y.haptic("select"); return Y.go(`#/a/mail/${enc(S.acc)}/${enc(S.folder)}`); }
      if (t.closest("[data-unread]")) { S.unread = !S.unread; return Y.refresh(); }
      if (t.closest("[data-reload]") || t.closest("[data-retry]")) { S.lists = {}; S.folders = {}; S.forceFolders = true; Y.haptic("light"); return Y.refresh(); }
      if (t.closest("[data-compose]")) { S.draft = { acc: S.acc, to: "", cc: "", bcc: "", subject: "", text: sig(acc), files: [] }; return Y.go("#/a/mail/compose"); }
      if (t.closest("[data-more]")) {
        const next = await Y.api(`/api/mail/${enc(S.acc)}/messages?folder=${enc(S.folder)}&q=${enc(S.q)}&page=${(data.page || 0) + 1}${S.unread ? "&unread=1" : ""}`);
        S.lists[key] = { ...next, items: [...data.items, ...next.items] }; return Y.refresh();
      }
      const set = t.closest("[data-accset]");
      if (set) { if (await editAccount(acc)) { S.lists = {}; Y.refresh(); } return; }
      if (t.closest("[data-accounts]")) {
        const k = await Y.actionSheet(T("mail.accounts"), [...accs.map((a) => ({ key: "a:" + a.id, label: a.email, sub: a.id === S.acc ? T("mail.current") : a.unread ? T("mail.n_unread", { n: a.unread }) : "", icon: K.G.t_mail })),
          ...(Y.has("assistant") ? [{ key: "ai", label: T("mail.ai_tidy"), icon: K.G.t_assistant }] : []), { key: "set", label: T("mail.settings_of", { email: acc.email }), icon: K.G.tune }, { key: "add", label: T("mail.add"), icon: K.G.add }]);
        if (k === "ai") { try { sessionStorage.setItem("yanos-ask", T("mail.ai_prompt")); } catch (err) {} return Y.go("#/a/assistant"); }
        if (!k) return;
        if (k === "add") { if (await addAccount()) { S.lists = {}; Y.go("#/a/mail"); Y.refresh(); } return; }
        if (k === "set") { if (await editAccount(acc)) { S.lists = {}; Y.refresh(); } return; }
        S.acc = k.slice(2); S.folder = "INBOX"; return Y.go(`#/a/mail/${enc(S.acc)}`);
      }
    };
  }
  const sig = (acc) => acc?.signature ? `\n\n-- \n${acc.signature}` : "";

  // ---- reading ----
  async function readView(root, ctx, acc, folder, uid) {
    root.innerHTML = `<div class="page">${Y.bar(Y.appTitle("mail"), { back: true, actions: Y.iconBtn("del", 'data-mact="delete" aria-label="delete"') + Y.iconBtn("more", 'data-mact="more" aria-label="more"') })}
      <div data-reader><div class="section"><div class="empty">${esc(T("common.loading"))}</div></div></div></div>`;
    await readInto(root.querySelector("[data-reader]"), acc, folder, uid);
  }

  async function readInto(box, acc, folder, uid) {
    let m;
    try { m = await Y.api(`/api/mail/${enc(acc.id)}/message?folder=${enc(folder)}&uid=${uid}`); }
    catch (e) { box.innerHTML = `<div class="banner"><div class="body"><b>${esc(T("mail.cant_open"))}</b>${esc(errText(e))}</div></div>`; return; }
    Object.values(S.lists).forEach((l) => l.items?.forEach((x) => { if (x.uid === uid) x.seen = true; }));
    const from = m.from[0] || { name: "", email: "" };
    const remote = /<img[^>]+src=["']?https?:|url\(\s*["']?https?:/i.test(m.html || "");
    box.innerHTML = `<div class="section mail-msg">
        <div class="mail-subject">${esc(m.subject || T("mail.no_subject"))}</div>
        <div class="mail-from"><div class="mail-av big" style="--h:${[...(from.name || from.email)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360}">${esc(initials(from.name || from.email))}</div>
          <div class="body"><div class="name">${esc(from.name || from.email)}</div><div class="sub">${esc(from.email)}</div>
            <div class="sub">${esc(T("mail.to"))}: ${esc(who(m.to) || "—")}${m.cc.length ? ` · ${esc(T("mail.cc"))}: ${esc(who(m.cc))}` : ""}</div></div>
          <div class="mail-date">${esc(new Date(m.date * 1000).toLocaleString(Y.state.me.lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</div></div>
        <div class="mail-actions"><button class="btn flat" data-mact="reply">${Y.svg("back")}${esc(T("mail.reply"))}</button>
          ${m.to.length + m.cc.length > 1 ? `<button class="btn flat" data-mact="replyall">${esc(T("mail.reply_all"))}</button>` : ""}
          <button class="btn flat" data-mact="forward">${Y.svg("send")}${esc(T("mail.forward"))}</button>
          ${Y.wide() ? `<button class="btn flat" data-mact="delete">${Y.svg("del")}${esc(T("common.delete"))}</button><button class="btn flat" data-mact="more">${Y.svg("more")}</button>` : ""}</div>
        ${m.truncated ? `<div class="banner"><div class="body">${esc(T("mail.too_big"))}</div></div>` : ""}
        ${remote ? `<div class="mail-imgs"><span>${esc(T("mail.images_hidden"))}</span><button class="link-btn" data-mact="images">${esc(T("mail.show_images"))}</button></div>` : ""}
        <div class="mail-body">${m.html ? `<iframe class="mail-frame" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe>` : `<div class="mail-text">${linkify(m.text)}</div>`}</div>
        ${m.attachments.length ? `<div class="mail-atts">${m.attachments.map((a) => `<button class="mail-att" data-att="${a.i}">${Y.svg("file")}<span>${esc(a.name)}</span><small>${esc(Y.fmtSize(a.size))}</small></button>`).join("")}</div>` : ""}
      </div>`;
    const frame = box.querySelector(".mail-frame");
    const show = (images) => { if (frame) drawFrame(frame, m.html, images); };
    show(false);
    box.closest(".page").onclick = async (e) => {
      const nav = e.target.closest("[data-nav]"); if (nav) return;
      const a = e.target.closest("[data-mact]")?.dataset.mact;
      const att = e.target.closest("[data-att]");
      if (att) return attachmentMenu(acc, folder, uid, m.attachments.find((x) => String(x.i) === att.dataset.att));
      if (!a) return;
      if (a === "images") { e.target.closest(".mail-imgs").remove(); return show(true); }
      if (a === "reply" || a === "replyall" || a === "forward") {
        const quoted = `\n\n${T("mail.wrote", { date: new Date(m.date * 1000).toLocaleString(Y.state.me.lang), who: from.name || from.email })}\n` +
          (m.text || htmlText(m.html)).split("\n").map((l) => "> " + l).join("\n");
        const subj = (p) => (new RegExp(`^${p}:`, "i").test(m.subject) ? m.subject : `${p}: ${m.subject}`);
        if (a === "forward") S.draft = { acc: acc.id, to: "", cc: "", bcc: "", subject: subj("Fwd"), text: sig(acc) + quoted, files: [], forward: { folder, uid }, fwdAtts: m.attachments.map((x) => x.name) };
        else {
          const me = acc.email.toLowerCase();
          const to = addr(m.reply_to.length ? m.reply_to : m.from);
          const cc = a === "replyall" ? addr([...m.to, ...m.cc].filter((x) => x.email.toLowerCase() !== me && !m.from.some((f) => f.email === x.email))) : "";
          S.draft = { acc: acc.id, to, cc, bcc: "", subject: subj("Re"), text: sig(acc) + quoted, files: [], reply: { folder, uid } };
        }
        return Y.go("#/a/mail/compose");
      }
      if (a === "delete") {
        await Y.api(`/api/mail/${enc(acc.id)}/delete`, { method: "POST", body: { folder, uids: [uid] } });
        Y.haptic("ok"); Y.snackbar(T("mail.deleted")); S.lists = {}; return Y.go(`#/a/mail/${enc(acc.id)}/${enc(folder)}`);
      }
      if (a === "more") {
        const fl = await folders(acc.id);
        const k = await Y.actionSheet("", [{ key: "unread", label: T("mail.mark_unread"), icon: K.G.inbox },
          { key: "flag", label: m.flagged ? T("mail.unflag") : T("mail.flag"), icon: K.G.star },
          { key: "move", label: T("mail.move"), icon: K.G.move },
          ...(fl.some((f) => f.role === "junk") && folder !== fl.find((f) => f.role === "junk").name ? [{ key: "junk", label: T("mail.to_junk"), icon: K.G.flag }] : [])]);
        if (k === "unread" || k === "flag") {
          await Y.api(`/api/mail/${enc(acc.id)}/flags`, { method: "POST", body: { folder, uids: [uid], flag: k === "unread" ? "seen" : "flagged", on: k === "flag" ? !m.flagged : false } });
          S.lists = {}; Y.snackbar(T("common.saved"));
          if (k === "unread") Y.go(`#/a/mail/${enc(acc.id)}/${enc(folder)}`); else Y.refresh();
        }
        if (k === "move" || k === "junk") {
          const dest = k === "junk" ? fl.find((f) => f.role === "junk").name
            : await Y.actionSheet(T("mail.move_to"), fl.filter((f) => f.name !== folder).map((f) => ({ key: f.name, label: folderTitle(f), sub: f.path !== f.title ? f.path : "", icon: K.G[ROLE_ICON[f.role] || "folder"] })));
          if (!dest) return;
          await Y.api(`/api/mail/${enc(acc.id)}/move`, { method: "POST", body: { folder, uids: [uid], dest } });
          Y.snackbar(T("mail.moved")); S.lists = {}; Y.go(`#/a/mail/${enc(acc.id)}/${enc(folder)}`);
        }
      }
    };
  }

  /** HTML letter in a frame without scripts; our CSP inside it blocks remote content until the user asks for pictures. */
  function drawFrame(frame, html, images) {
    const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:${images ? " https:" : ""}; img-src data:${images ? " https:" : ""}`;
    const dark = document.documentElement.classList.contains("dark");
    // parsed in an inert document first: no scripts, frames, forms, refresh / base / link tags reach the frame
    const src = new DOMParser().parseFromString(html, "text/html");
    src.querySelectorAll("script,iframe,frame,frameset,object,embed,form,meta,link,base,audio,video,applet").forEach((n) => n.remove());
    html = [...src.querySelectorAll("style")].map((n) => n.outerHTML).join("") + (src.body?.innerHTML || "");
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
      <meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">
      <style>html,body{margin:0;padding:0;background:#fff;color:#111;font:15px/1.5 -apple-system,system-ui,Segoe UI,Roboto,sans-serif;overflow-wrap:anywhere}
      body{padding:2px}img{max-width:100%;height:auto}${images ? "" : "img:not([src^='data:']){visibility:hidden}"}table{max-width:100%!important}pre{white-space:pre-wrap}a{color:#2f6fed}</style></head><body>${html}</body></html>`;
    frame.onload = () => {
      const doc = frame.contentDocument; if (!doc) return;
      doc.querySelectorAll("script,iframe,object,embed,form").forEach((n) => n.remove());
      const fit = () => { frame.style.height = Math.max(120, doc.documentElement.scrollHeight + 4) + "px"; };
      fit(); setTimeout(fit, 400); setTimeout(fit, 1500);
      doc.querySelectorAll("img").forEach((i) => i.addEventListener("load", fit));
      doc.addEventListener("click", (ev) => {
        const a = ev.target.closest("a[href]"); if (!a) return;
        ev.preventDefault();
        const href = a.getAttribute("href") || "";
        if (/^mailto:/i.test(href)) { S.draft = { acc: S.acc, to: decodeURIComponent(href.slice(7).split("?")[0]), cc: "", bcc: "", subject: "", text: "", files: [] }; Y.go("#/a/mail/compose"); }
        else if (/^https?:/i.test(href)) Y.openLink(href);
      });
      if (dark) frame.classList.add("on-dark");
    };
  }
  const htmlText = (h) => { const d = new DOMParser().parseFromString(h || "", "text/html"); return d.body?.innerText || ""; };
  const linkify = (t) => esc(t || "").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  async function attachmentMenu(acc, folder, uid, a) {
    const url = `/api/mail/${enc(acc.id)}/attachment?folder=${enc(folder)}&uid=${uid}&i=${a.i}`;
    const preview = /^image\//.test(a.mime) || /^text\/plain/.test(a.mime);
    const k = await Y.actionSheet(a.name, [
      ...(preview ? [{ key: "view", label: T("mail.preview"), icon: K.G.eye }] : []),
      { key: "drive", label: T("mail.save_drive"), sub: T("mail.save_drive_sub"), icon: K.G.t_drive },
      ...(Y.inTelegram ? [] : [{ key: "dl", label: T("mail.download"), icon: K.G.download }])]);
    if (k === "view") {
      const v = document.createElement("div"); v.className = "viewer";
      v.innerHTML = `<div class="viewer-top"><div class="name">${esc(a.name)}</div><button class="icon-btn" aria-label="close">${Y.svg("close")}</button></div>
        <div class="viewer-body">${/^image\//.test(a.mime) ? `<img src="${esc(url)}" alt="">` : `<iframe src="${esc(url)}" sandbox style="width:100%;height:100%;border:0;background:#fff"></iframe>`}</div>`;
      v.querySelector("button").onclick = () => v.remove(); document.body.appendChild(v);
    }
    if (k === "drive") {
      Y.snackbar(T("mail.saving"), 20000);
      try { await Y.api(`/api/mail/${enc(acc.id)}/attachment/save`, { method: "POST", body: { folder, uid, i: a.i } }); document.querySelectorAll(".snackbar").forEach((n) => n.remove()); Y.haptic("ok"); Y.snackbar(T("mail.saved_drive")); }
      catch (e) { Y.snackbar(errText(e)); }
    }
    if (k === "dl") window.open(url + "&download=1", "_blank", "noopener");
  }

  // ---- compose ----
  async function compose(root, ctx) {
    const accs = await accounts();
    if (!accs.length) return Y.go("#/a/mail");
    const d = S.draft || (S.draft = { acc: S.acc || accs[0].id, to: "", cc: "", bcc: "", subject: "", text: sig(accs.find((a) => a.id === S.acc)), files: [] });
    root.innerHTML = `<div class="page">${Y.bar(T("mail.new"), { back: true, actions: `<button class="btn" data-send>${esc(T("mail.send"))}</button>` })}
      <div class="section compose">
        ${accs.length > 1 ? `<label class="cfield"><span>${esc(T("mail.from"))}</span><select data-k="acc">${accs.map((a) => `<option value="${esc(a.id)}" ${a.id === d.acc ? "selected" : ""}>${esc(a.email)}</option>`).join("")}</select></label>` : ""}
        <label class="cfield"><span>${esc(T("mail.to"))}</span><input data-k="to" value="${esc(d.to)}" list="mail-known" autocomplete="off" inputmode="email"><button class="link-btn" data-ccbtn>${esc(T("mail.cc_bcc"))}</button></label>
        <label class="cfield cc ${d.cc || d.bcc ? "" : "hidden"}"><span>${esc(T("mail.cc"))}</span><input data-k="cc" value="${esc(d.cc)}" list="mail-known" autocomplete="off" inputmode="email"></label>
        <label class="cfield cc ${d.cc || d.bcc ? "" : "hidden"}"><span>${esc(T("mail.bcc"))}</span><input data-k="bcc" value="${esc(d.bcc)}" list="mail-known" autocomplete="off" inputmode="email"></label>
        <label class="cfield"><span>${esc(T("mail.subject"))}</span><input data-k="subject" value="${esc(d.subject)}"></label>
        <textarea data-k="text" class="compose-text" placeholder="${esc(T("mail.write"))}">${esc(d.text)}</textarea>
        <div class="mail-atts">${(d.fwdAtts || []).map((n) => `<span class="mail-att">${Y.svg("file")}<span>${esc(n)}</span></span>`).join("")}
          ${d.files.map((f) => `<span class="mail-att">${Y.svg("file")}<span>${esc(f.name)}</span><button class="icon-btn" data-unatt="${esc(f.id)}">${Y.svg("close")}</button></span>`).join("")}</div>
        <div class="compose-tools"><button class="btn flat" data-attach="device">${Y.svg("upload")}${esc(T("mail.attach_device"))}</button>
          <button class="btn flat" data-attach="drive">${Y.svg("t_drive")}${esc(T("mail.attach_drive"))}</button></div>
      </div><datalist id="mail-known">${[...S.seen].slice(0, 200).map((a) => `<option value="${esc(a)}">`).join("")}</datalist>
      <input type="file" data-file hidden multiple></div>`;
    const ta = root.querySelector(".compose-text");
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.max(220, ta.scrollHeight) + "px"; };
    grow();
    root.oninput = (e) => { const k = e.target.dataset.k; if (k) { d[k] = e.target.value; if (k === "text") grow(); } };
    root.onchange = async (e) => {
      if (e.target.dataset.k === "acc") d.acc = e.target.value;
      if (e.target.matches("[data-file]")) {
        for (const file of e.target.files) {
          if (file.size > 20 * 1024 * 1024) { Y.snackbar(T("mail.e_too_large")); continue; }
          try {
            const f = await Y.upload(`/api/files?kind=drive&folder=Mail&name=${enc(file.name)}`, file);
            d.files.push({ id: f.id, name: f.name });
          } catch (err) { Y.snackbar(T("common.error") + ": " + err.message); }
        }
        document.querySelectorAll(".snackbar").forEach((n) => n.remove()); Y.refresh();
      }
    };
    root.onclick = async (e) => {
      if (e.target.closest("[data-nav]")) return;
      if (e.target.closest("[data-ccbtn]")) { e.preventDefault(); root.querySelectorAll(".cfield.cc").forEach((n) => n.classList.remove("hidden")); return; }
      const un = e.target.closest("[data-unatt]");
      if (un) { d.files = d.files.filter((f) => f.id !== un.dataset.unatt); return Y.refresh(); }
      const at = e.target.closest("[data-attach]");
      if (at && at.dataset.attach === "device") return root.querySelector("[data-file]").click();
      if (at) {
        const files = (await Y.api("/api/files?kind=drive").catch(() => ({ items: [] }))).items.filter((f) => f.size <= 20 * 1024 * 1024);
        if (!files.length) return Y.snackbar(T("mail.drive_empty"));
        const picked = await Y.sheet(`<h3>${esc(T("mail.attach_drive"))}</h3><div class="sheet-list">${files.slice(0, 300).map((f) => `<div class="row tappable with-icon" data-p="${esc(f.id)}" data-n="${esc(f.name)}">
            <span class="row-icon">${Y.svg("file")}</span><div class="body"><div class="name">${esc(f.name)}</div><div class="sub">${esc([f.folder, Y.fmtSize(f.size)].filter(Boolean).join(" · "))}</div></div><div class="value"></div></div>`).join("")}</div>
          <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.add"))}</button></div>`,
        { onOpen: (box, close) => box.addEventListener("click", (ev) => {
          const r = ev.target.closest("[data-p]");
          if (r) { r.classList.toggle("picked"); r.querySelector(".value").innerHTML = r.classList.contains("picked") ? Y.svg("check") : ""; return; }
          const b = ev.target.closest("[data-v]");
          if (b) close(b.dataset.v === "1" ? [...box.querySelectorAll(".picked")].map((x) => ({ id: x.dataset.p, name: x.dataset.n })) : null);
        }) });
        if (picked) { d.files.push(...picked.filter((p) => !d.files.some((f) => f.id === p.id))); Y.refresh(); }
        return;
      }
      const send = e.target.closest("[data-send]");
      if (send) {
        if (!d.to.trim() && !d.cc.trim() && !d.bcc.trim()) return Y.snackbar(T("mail.e_no_recipient"));
        if (!d.subject.trim() && !(await Y.confirmDialog(T("mail.no_subject"), T("mail.no_subject_q"), T("mail.send")))) return;
        send.disabled = true; send.classList.add("busy");
        try {
          await Y.api(`/api/mail/${enc(d.acc)}/send`, { method: "POST", body: { to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, text: d.text,
            files: d.files.map((f) => f.id), reply: d.reply, forward: d.forward } });
          Y.haptic("ok"); Y.snackbar(T("mail.sent")); S.draft = null; S.lists = {};
          Y.back();
        } catch (err) { send.disabled = false; send.classList.remove("busy"); Y.snackbar(errText(err), 8000); }
      }
    };
  }

  Y.apps.mail = { render };
})();
