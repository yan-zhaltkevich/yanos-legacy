// Messages: personal chats and groups (with channels) in one list, pictures and files, emoji. Telegram brings a
// notification for every personal message — answering it with Reply in Telegram sends the answer here.
// Phones: the list, then a chat full screen. Computers: the list on the left, the open chat on the right.
// Live: the list and the open chat refresh by themselves; reactions, read marks (✓ sent, ✓✓ read), "online" and a status.
// Routes: #/a/chat · #/a/chat/<id> · #/a/chat/<id>/settings
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const enc = encodeURIComponent;
  const channelOf = {};
  let filter = "all", query = "";
  const EMOJI = ["😀", "😂", "🙂", "😉", "😍", "😘", "😎", "🤔", "😅", "😢", "😭", "😡", "😴", "🤯", "🥳", "😇", "🙃", "😬", "🤗", "🤝",
    "👍", "👎", "👌", "👏", "🙏", "💪", "👋", "✌️", "🤞", "👀", "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💔", "🔥", "✨",
    "⭐", "🎉", "🎁", "🎂", "☕", "🍕", "🍔", "🍺", "🍷", "⚽", "🎮", "🎵", "📚", "💼", "💻", "📱", "📷", "✈️", "🚗", "🏠",
    "🌞", "🌙", "🌧️", "❄️", "🌸", "🐶", "🐱", "✅", "❌", "❓", "❗", "💯", "💰", "📌", "⏰", "📅", "🎯", "🚀", "💡", "🙈"];

  const when = (ts) => {
    if (!ts) return "";
    const d = new Date(ts * 1000), now = new Date(), lang = Y.state.me.lang;
    return d.toDateString() === now.toDateString() ? d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString(lang, { day: "numeric", month: "short" });
  };
  const dayOf = (ts) => new Date(ts * 1000).toLocaleDateString(Y.state.me.lang, { weekday: "long", day: "numeric", month: "long" });
  const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "👏", "🙏", "🎉", "👌"];
  const STATUSES = [["💼", "chat.st_work"], ["🏠", "chat.st_home"], ["🚗", "chat.st_road"], ["📅", "chat.st_meeting"], ["⛔", "chat.st_busy"], ["🌴", "chat.st_rest"], ["🤒", "chat.st_sick"]];
  const ago = (ts) => {
    const s = Math.max(60, Date.now() / 1000 - ts), rtf = new Intl.RelativeTimeFormat(Y.state.me.lang, { numeric: "auto" });
    return s < 3600 ? rtf.format(-Math.round(s / 60), "minute") : s < 86400 ? rtf.format(-Math.round(s / 3600), "hour") : rtf.format(-Math.round(s / 86400), "day");
  };
  const statusText = (p) => p ? [p.emoji, p.status].filter(Boolean).join(" ") : "";
  /** "💼 At work · online" / "seen 5 minutes ago" */
  const presText = (p) => !p ? "" : [statusText(p), p.online ? T("chat.online") : p.seen ? T("chat.seen", { t: ago(p.seen) }) : ""].filter(Boolean).join(" · ");
  /** An avatar: the profile photo when there is one, otherwise the coloured letter; a green dot when online. */
  const ava = (name, key, p, tg) => `<div class="av-wrap">${Y.avatar(name, key)}${p?.av && tg ? `<img src="/api/avatar/${tg}?v=${p.av}" alt="" loading="lazy">` : ""}${p?.online ? '<i class="av-on"></i>' : ""}</div>`;
  /** A photo that can not be loaded (no Telegram photo, privacy) leaves the letter avatar visible. */
  function quietAvatars(root) {
    if (root.dataset.quietAv) return;
    root.dataset.quietAv = "1";
    root.addEventListener("error", (e) => { if (e.target.tagName === "IMG" && e.target.parentElement?.classList.contains("av-wrap")) e.target.remove(); }, true);
  }

  async function render(root, ctx) {
    const [cid, view] = ctx.args;
    quietAvatars(root);
    if (cid && view === "settings") return settings(root, ctx, cid);
    const [{ chats, invites = [] }, me] = await Promise.all([Y.api("/api/chat"), Y.api("/api/chat-me").catch(() => null)]);
    myProfile = me; myInvites = invites;
    const listHtml = listOf(chats, cid);
    if (!cid || !Y.wide()) {
      if (cid) return room(root, ctx, cid, null);
      root.innerHTML = `<div class="page">${Y.bar(ctx.title, { actions: Y.iconBtn("add", 'data-new aria-label="new"') })}${listHtml}
        <button class="fab" data-new aria-label="new">${Y.svg("edit")}</button></div>`;
      wireList(root, chats);
      liveList(root, chats, null);
      if (Y.wide() && chats.length) Y.go(`#/a/chat/${enc(chats[0].id)}`);
      return;
    }
    const three = innerWidth >= 1500;                    // the side panel only when the open chat still gets enough room
    const split = root.querySelector(".chat-split");
    if (split && split.classList.contains("three") === three && root.querySelector(".chat-col .chat-list")) {
      // another chat on a computer: the list stays where it is (scroll, search), only the open chat changes
      const tmp = document.createElement("div"); tmp.innerHTML = listOf(chats, cid);
      root.querySelector(".chat-col .chat-list").replaceWith(tmp.querySelector(".chat-list"));
      for (const sel of ["[data-room]", "[data-side]"]) { const old = root.querySelector(sel); if (old) old.replaceWith(old.cloneNode(false)); }
    } else {
      root.innerHTML = `<div class="page chat-wide">${Y.bar(ctx.title, { actions: Y.iconBtn("add", 'data-new aria-label="new"') })}
      <div class="chat-split ${three ? "three" : ""}"><div class="chat-col">${listHtml}</div><div class="chat-room" data-room></div>${three ? '<aside class="chat-side" data-side></aside>' : ""}</div></div>`;
    }
    wireList(root, chats);
    liveList(root, chats, cid);
    await room(root, ctx, cid, root.querySelector("[data-room]"));
  }

  let myProfile = null, myInvites = [];
  /** The list follows new messages by itself: it is asked again every few seconds and redrawn only when it changed. */
  function liveList(root, chats, current) {
    const sig = (l) => l.map((c) => `${c.id}:${c.unread}:${c.last_ts}:${c.last?.text}:${c.pres?.online ? 1 : 0}:${statusText(c.pres)}`).join("|");
    let was = sig(chats);
    Y.every(async () => {
      if (document.hidden) return;
      const fresh = await Y.api("/api/chat").catch(() => null);
      if (!fresh || sig(fresh.chats) === was) return;
      was = sig(fresh.chats); chats.splice(0, chats.length, ...fresh.chats);
      const box = root.querySelector(".chat-list"); if (!box) return;
      const tmp = document.createElement("div"); tmp.innerHTML = listOf(chats, current);
      box.replaceWith(tmp.querySelector(".chat-list"));
    }, 5000);
  }

  function listOf(chats, current) {
    const q = query.toLowerCase();
    const sp = Y.space();                              // personal chats and company chats never mix
    const shown = chats.filter((c) => (c.org || 0) === sp && (filter === "all" || (filter === "dm" ? c.kind === "dm" : c.kind !== "dm")) && (!q || c.title.toLowerCase().includes(q)));
    return `${Y.spaceSwitch ? Y.spaceSwitch("home") : ""}<form class="searchbar" data-csearch><span>${Y.svg("search")}</span><input name="q" value="${esc(query)}" placeholder="${esc(T("chat.search"))}"></form>
      <div class="chips">${["all", "dm", "group"].map((f) => `<button class="chip-btn ${filter === f ? "on" : ""}" data-filter="${f}">${esc(T(`chat.f_${f}`))}</button>`).join("")}</div>
      ${myProfile ? `<button class="chat-me" data-me>${ava(Y.state.me.nickname, Y.state.me.yanos_id, myProfile, Y.state.me.tg_id)}
        <div><b>${esc(myProfile.name)}</b><span>${esc(statusText(myProfile) || T("chat.set_status"))}</span></div>${Y.svg("edit")}</button>` : ""}
      ${myInvites.length && !sp ? `<div class="section">${K.sectionHead(T("chat.invites"))}${myInvites.map((i) => `<div class="row with-avatar">${Y.avatar(i.name, i.chat)}
        <div class="body"><div class="name">${esc(i.name)}</div><div class="sub">${esc(T("chat.invited_by", { name: i.by, n: i.members }))}</div></div>
        <div class="value inv-btns"><button class="btn flat" data-inv="${esc(i.chat)}:0">${esc(T("chat.decline"))}</button><button class="btn" data-inv="${esc(i.chat)}:1">${esc(T("chat.accept"))}</button></div></div>`).join("")}</div>` : ""}
      <div class="section chat-list">${shown.map((c) => `<div class="row tappable with-avatar chat-row ${c.id === current ? "on" : ""}" data-chat="${esc(c.id)}">
          ${ava(c.title, c.kind === "dm" ? c.peer : c.id, c.pres, c.peer)}
          <div class="body"><div class="mail-top"><span class="name">${esc(c.title)}</span><span class="mail-date">${esc(when(c.last_ts))}</span></div>
            <div class="sub">${c.muted ? `<i class="chat-muted">${Y.svg("alarm")}</i>` : ""}${c.last ? esc((c.last.mine ? T("chat.you") + ": " : c.kind !== "dm" ? c.last.name + ": " : "") + c.last.text)
              : esc(c.kind === "dm" ? T("chat.dm_empty") : T("chat.members_n", { n: c.members }))}</div></div>
          ${c.unread ? `<span class="count-pill">${c.unread}</span>` : ""}</div>`).join("")
        || K.emptyState({ icon: "t_chat", title: T("chat.empty_t"), text: T("chat.empty") })}</div>
      <div class="section-footer">${sp ? esc(T("org.chats_hint")) : `${esc(T("chat.your_id", { id: Y.state.me.yanos_id }))} · ${esc(T("chat.hidden_hint"))}`}</div>`;
  }

  function wireList(root, chats) {
    root.querySelector("[data-csearch]").onsubmit = (e) => e.preventDefault();
    root.querySelector("[data-csearch] input").oninput = Y.debounce((e) => { query = e.target.value; const box = root.querySelector(".chat-list");
      const tmp = document.createElement("div"); tmp.innerHTML = listOf(chats, null); box.replaceWith(tmp.querySelector(".chat-list")); }, 150);
    root.onclick = async (e) => {
      const f = e.target.closest("[data-filter]");
      if (f) { filter = f.dataset.filter; return Y.refresh(); }
      const c = e.target.closest("[data-chat]");
      if (c) return Y.go(`#/a/chat/${enc(c.dataset.chat)}`);
      if (e.target.closest("[data-new]")) return newChat();
      if (e.target.closest("[data-me]")) { if (await editProfile()) Y.refresh(); }
      const inv = e.target.closest("[data-inv]");
      if (inv) {
        const [c, yes] = inv.dataset.inv.split(":");
        const r = await Y.api(`/api/chat/invites/${enc(c)}`, { method: "POST", body: { accept: yes === "1" } }).catch(() => null);
        if (r?.id) return Y.go(`#/a/chat/${enc(r.id)}`);
        return Y.refresh();
      }
    };
  }

  /** My face in chats: the name people see, a status with how long it stays, "online" visibility, the photo. */
  async function editProfile() {
    const p = await Y.api("/api/chat-me");
    let emoji = p.emoji || "";
    const res = await Y.sheet(`<h3>${esc(T("chat.my_profile"))}</h3>
      <div class="chat-prof">${ava(p.name, Y.state.me.yanos_id, { ...p, online: false }, Y.state.me.tg_id)}<div class="cp-btns">
        <button class="btn flat" data-ph="tg">${esc(T("chat.photo_tg"))}</button><button class="btn flat" data-ph="own">${esc(T("chat.photo_own"))}</button>
        <button class="btn flat" data-ph="none">${esc(T("chat.photo_none"))}</button></div></div>
      <label class="field"><span>${esc(T("chat.shown_name"))}</span><input name="name" value="${esc(p.name)}" maxlength="32"><div class="hint">${esc(T("chat.shown_name_hint"))}</div></label>
      <div class="field"><span>${esc(T("chat.status"))}</span><div class="chips wrap st-presets">${STATUSES.map(([e, k]) => `<button type="button" class="chip-btn ${p.status === T(k) ? "on" : ""}" data-st="${e}|${esc(T(k))}">${e} ${esc(T(k))}</button>`).join("")}</div>
        <div class="st-row"><button type="button" class="st-emo" data-emopick>${esc(emoji) || Y.svg("mood")}</button><input name="status" value="${esc(p.status)}" maxlength="60" placeholder="${esc(T("chat.status_ph"))}"></div>
        <div class="emo-grid" data-emogrid hidden><button type="button" data-emo="">${Y.svg("close")}</button>${EMOJI.map((x) => `<button type="button" data-emo="${x}">${x}</button>`).join("")}</div></div>
      <label class="field"><span>${esc(T("chat.status_for"))}</span><select name="hours">${[["0", "chat.for_ever"], ["1", "chat.for_1h"], ["4", "chat.for_4h"], ["today", "chat.for_today"], ["168", "chat.for_week"]]
        .map(([v, k]) => `<option value="${v}">${esc(T(k))}</option>`).join("")}</select></label>
      <label class="field check"><input type="checkbox" name="online" ${p.show_online ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("chat.show_online"))}</span></label>
      <div class="buttons"><button class="btn flat" data-clear>${esc(T("chat.clear_status"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>
      <input type="file" accept="image/*" hidden data-phfile>`,
    { onOpen: (box, close) => {
      box.addEventListener("click", async (e) => {
        const st = e.target.closest("[data-st]");
        const setEmo = (x) => { emoji = x; box.querySelector("[data-emopick]").innerHTML = x ? esc(x) : Y.svg("mood"); };
        if (st) { const [em, txt] = st.dataset.st.split("|"); setEmo(em); box.querySelector("[name=status]").value = txt; return; }
        if (e.target.closest("[data-emopick]")) { const g = box.querySelector("[data-emogrid]"); g.hidden = !g.hidden; return; }
        const eb = e.target.closest("[data-emo]");
        if (eb) { setEmo(eb.dataset.emo); box.querySelector("[data-emogrid]").hidden = true; return; }
        const ph = e.target.closest("[data-ph]");
        if (ph) {
          if (ph.dataset.ph === "own") return box.querySelector("[data-phfile]").click();
          await Y.api("/api/chat-me", { method: "PUT", body: { avatar: ph.dataset.ph } }); Y.snackbar(T("common.saved")); return close(true);
        }
        if (e.target.closest("[data-clear]")) { await Y.api("/api/chat-me", { method: "PUT", body: { status: "", emoji: "" } }); return close(true); }
        if (!e.target.closest("[data-v]")) return;
        const v = (n) => box.querySelector(`[name=${n}]`);
        const h = v("hours").value, end = new Date(); end.setHours(23, 59, 0, 0);
        await Y.api("/api/chat-me", { method: "PUT", body: { name: v("name").value, status: v("status").value, emoji,
          hours: h === "today" ? (end - Date.now()) / 3600000 : Number(h), show_online: v("online").checked } }).catch(() => null);
        close(true);
      });
      box.querySelector("[data-phfile]").onchange = async (e) => {
        const f = e.target.files[0]; e.target.value = ""; if (!f) return;
        const small = await Y.cropImage(f, { size: 512 });          // choose which part of the photo people see
        if (!small) return;
        await fetch("/api/chat-me/photo", { method: "POST", credentials: "same-origin", headers: { "x-yanos": "1", "content-type": small.type || "image/jpeg" }, body: small })
          .then((r) => { if (!r.ok) throw new Error(); Y.snackbar(T("common.saved")); close(true); }).catch(() => Y.snackbar(T("common.error")));
      };
    } });
    return !!res;
  }

  async function newChat() {
    const sp = Y.space();
    if (sp) {                                          // in a company: write to a colleague, or (admins) a new company chat
      const org = await Y.api(`/api/orgs/${sp}`);
      const admin = org.role === "owner" || org.role === "admin";
      const pick = await Y.sheet(`<h3>${esc(org.name)}</h3>${admin ? `<div class="row tappable with-icon accent" data-p="@new"><span class="row-icon">${Y.svg("add")}</span><div class="body"><div class="name">${esc(T("org.new_chat"))}</div><div class="sub">${esc(T("org.new_chat_sub"))}</div></div></div>` : ""}
        <div class="sheet-list">${org.members.filter((m) => m.tg_id !== org.me).map((m) => `<div class="row tappable with-avatar" data-p="${m.tg_id}">${Y.avatar(m.name, m.tg_id)}
          <div class="body"><div class="name">${esc(m.name)}</div><div class="sub">${esc(m.title || "")}</div></div></div>`).join("")}</div>`,
      { onOpen: (box, close) => box.addEventListener("click", (e) => { const r = e.target.closest("[data-p]"); if (r) close(r.dataset.p); }) });
      if (!pick) return;
      if (pick === "@new") {
        const v = await Y.form(T("org.new_chat"), [{ key: "name", label: T("chat.name"), required: true }]);
        if (v) { const r = await Y.api(`/api/orgs/${sp}/chats`, { method: "POST", body: v }); Y.go(`#/a/chat/${enc(r.id)}`); }
        return;
      }
      const r = await Y.api("/api/chat/dm", { method: "POST", body: { tg_id: Number(pick), org: sp } });
      return Y.go(`#/a/chat/${enc(r.id)}`);
    }
    const k = await Y.actionSheet(T("chat.new_t"), [{ key: "dm", label: T("chat.new_dm"), sub: T("chat.new_dm_sub"), icon: K.G.person },
      { key: "group", label: T("chat.new_group"), sub: T("chat.new_group_sub"), icon: K.G.t_chat }]);
    if (k === "group") {
      const v = await Y.form(T("chat.new_group"), [{ key: "name", label: T("chat.name"), required: true }], {}, { ok: T("common.add") });
      if (v) { const r = await Y.api("/api/chat", { method: "POST", body: v }); Y.go(`#/a/chat/${enc(r.id)}/settings`); }
    }
    if (k === "dm") {
      const { people } = await Y.api("/api/chat/people").catch(() => ({ people: [] }));
      const pick = await Y.sheet(`<h3>${esc(T("chat.new_dm"))}</h3>
        <form class="searchbar" data-yid style="margin:0 0 10px"><input name="id" placeholder="${esc(T("chat.yanos_id"))}" autocomplete="off" style="text-transform:uppercase"><button class="btn" style="height:34px">${esc(T("chat.write"))}</button></form>
        ${people.length ? `<div class="small" style="margin-bottom:4px">${esc(T("chat.people"))}</div><div class="sheet-list">${people.map((p) => `<div class="row tappable with-avatar" data-p="${p.tg_id}">${Y.avatar(p.name, p.tg_id)}
          <div class="body"><div class="name">${esc(p.name)}</div><div class="sub">${esc(presText(p.pres) || "YanOS ID " + (p.yanos_id || "—"))}</div></div></div>`).join("")}</div>` : `<div class="small">${esc(T("chat.dm_hint"))}</div>`}`,
      { onOpen: (box, close) => {
        box.querySelector("[data-yid]").onsubmit = (e) => { e.preventDefault(); const v = e.target.id.value.trim(); if (v) close({ yanos_id: v }); };
        box.addEventListener("click", (e) => { const r = e.target.closest("[data-p]"); if (r) close({ tg_id: Number(r.dataset.p) }); });
      } });
      if (!pick) return;
      try { const r = await Y.api("/api/chat/dm", { method: "POST", body: pick }); Y.go(`#/a/chat/${enc(r.id)}`); }
      catch (err) { Y.snackbar(T("chat.not_found"), 5000); }
    }
  }

  // ---- one chat ----
  async function room(root, ctx, cid, box) {
    const info = await Y.api(`/api/chat/${enc(cid)}`).catch(() => null);
    if (!info) return Y.go("#/a/chat");
    const wide = !!box;
    let channel = channelOf[cid] && info.channels.includes(channelOf[cid]) ? channelOf[cid] : info.channels[0];
    let last = 0, lastDay = "";
    const peerOf = info.kind === "dm" ? info.members.find((m) => m.tg_id !== info.me) : null;
    const sub = info.kind === "dm" ? presText(peerOf?.pres) || T("chat.personal") : T("chat.members_n", { n: info.members.length });
    const actions = Y.iconBtn("list", 'data-clist aria-label="list"') + Y.iconBtn("sparkle", 'data-ai aria-label="AI"') + Y.iconBtn(info.kind === "dm" ? "more" : "settings", 'data-settings aria-label="settings"');
    const inner = `${wide ? `<div class="room-head">${peerOf ? ava(info.name, peerOf.tg_id, peerOf.pres, peerOf.tg_id) : ""}<div class="body"><div class="name">${esc(info.name)}</div><div class="sub" data-presence>${esc(sub)}</div></div>${actions}</div>` : ""}
      ${info.channels.length > 1 ? `<div class="chips">${info.channels.map((ch) => `<button class="chip-btn ${ch === channel ? "on" : ""}" data-ch="${esc(ch)}">#${esc(ch)}</button>`).join("")}</div>` : ""}
      <button class="pin-bar" data-pinbar hidden></button>
      <div class="bubbles msgs" data-msgs><div class="empty">${esc(T("common.loading"))}</div></div>
      <form class="quick-add chat-input" data-send>
        <div class="emoji-panel pop" data-emopanel hidden>${EMOJI.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join("")}</div>
        <button type="button" class="ci-btn" data-emo aria-label="emoji">${Y.svg("mood")}</button>
        <button type="button" class="ci-btn" data-att aria-label="attach">${Y.svg("attach")}</button>
        <button type="button" class="ci-btn" data-mic aria-label="voice">${Y.svg("mic")}</button>
        <textarea name="t" rows="1" placeholder="${esc(T("chat.message"))}${info.channels.length > 1 ? " #" + esc(channel) : ""}" enterkeyhint="send"></textarea>
        <button aria-label="send">${Y.svg("send")}</button></form>
      <input type="file" data-file hidden accept="image/*,application/pdf,.epub,.fb2,.zip,.txt,.doc,.docx,.xls,.xlsx">`;
    if (wide) box.innerHTML = inner;
    else root.innerHTML = `<div class="page chat-page room-page">${Y.bar(info.name, { back: true, subtitle: sub, actions })}${inner}</div>`;
    const host = wide ? box : root;
    const list = host.querySelector("[data-msgs]");
    // On phones the chat fills the screen: the messages scroll inside, the input stays at the bottom and rises with the keyboard.
    if (!wide) { document.documentElement.classList.add("room-open"); Y.onLeave = () => document.documentElement.classList.remove("room-open"); }
    const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const toBottom = () => { list.scrollTop = list.scrollHeight; };
    if (window.visualViewport && !wide) {
      let was = true;
      const vv = () => { if (!document.documentElement.classList.contains("room-open")) return; was = was || atBottom(); scrollTo(0, 0); if (was) requestAnimationFrame(toBottom); };
      visualViewport.addEventListener("resize", vv);
      const prev = Y.onLeave; Y.onLeave = () => { prev && prev(); visualViewport.removeEventListener("resize", vv); };
      list.addEventListener("scroll", () => { was = atBottom(); }, { passive: true });
    }
    const bubble = (m) => {
      const a = m.attach;
      const media = !a ? "" : a.t === "voice" ? `<div class="voice" data-voice="${esc(a.url)}"><button class="vplay" data-vplay aria-label="play">${Y.svg("play")}</button>
          <div class="vbar"><i></i></div><small>${mmss(a.dur || 0)}</small></div>` : a.t === "image" ? `<img class="chat-img" src="${esc(a.url)}" alt="" loading="lazy" data-view="${esc(a.url)}">`
        : /^video\//.test(a.mime || "") ? `<div class="chat-video"><video src="${esc(a.url)}" controls playsinline preload="metadata"></video><div class="chat-file" data-fileof="${m.id}">${Y.svg("play")}<div><b>${esc(a.name)}</b><small>${esc(Y.fmtSize(a.size))}</small></div></div></div>`
        : /^audio\//.test(a.mime || "") ? `<div class="chat-audio"><audio src="${esc(a.url)}" controls preload="none"></audio><small>${esc(a.name)}</small></div>`
        : `<div class="chat-file" data-fileof="${m.id}">${Y.svg("file")}<div><b>${esc(a.name)}</b><small>${esc(Y.fmtSize(a.size))}${a.book ? " · " + esc(T("chat.book")) : ""}</small></div></div>`;
      return `<div class="bubble ${m.mine ? "me" : ""} ${a && !m.text ? "media" : ""} ${(m.re || []).length ? "has-re" : ""}" data-mid="${m.id}">
        <div class="b-quick">${QUICK_RE.map((e) => `<button data-react="${m.id}" data-emoji="${e}">${e}</button>`).join("")}<button data-qr aria-label="more">${Y.svg("more")}</button></div>
        ${!m.mine && info.kind !== "dm" ? `<div class="b-name">${esc(m.name)}</div>` : ""}
        ${media}${m.text ? `<div class="b-text">${linkify(m.text)}</div>` : ""}<div class="b-react" data-re>${reHtml(m)}</div>
        <div class="b-time">${esc(new Date(m.ts * 1000).toLocaleTimeString(Y.state.me.lang, { hour: "2-digit", minute: "2-digit" }))}${m.mine ? `<i class="b-tick ${m.id <= readUpto ? "read" : ""}">${Y.svg(m.id <= readUpto ? "done_all" : "check")}</i>` : ""}</div></div>`;
    };
    const reHtml = (m) => (m.re || []).map((r) => `<button class="re-chip ${r.mine ? "mine" : ""}" data-react="${m.id}" data-emoji="${esc(r.e)}">${esc(r.e)}${r.n > 1 ? ` <b>${r.n}</b>` : ""}</button>`).join("");
    let readUpto = 0, rev = null, pins = [];
    const pinBar = host.querySelector("[data-pinbar]");
    const drawPins = () => {
      pinBar.hidden = !pins.length;
      if (pins.length) pinBar.innerHTML = `${Y.svg("pin")}<div><b>${esc(T("chat.pinned"))}${pins.length > 1 ? ` · ${pins.length}` : ""}</b><span>${esc(pins[0].name)}: ${esc(pins[0].text)}</span></div>`;
      list.querySelectorAll(".bubble.pinned").forEach((b) => b.classList.remove("pinned"));
      pins.forEach((p) => list.querySelector(`[data-mid="${p.id}"]`)?.classList.add("pinned"));
      side?.refresh("pins");
    };
    const side = wide ? sidePanel(root.querySelector("[data-side]"), cid, info, () => pins, (id) => jumpTo(id)) : null;
    function jumpTo(id) {
      const el = list.querySelector(`[data-mid="${id}"]`);
      if (!el) return Y.snackbar(T("chat.not_loaded"));
      el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200);
    }
    /** Read marks, reactions and deleted messages of what is already on the screen; the header shows the peer's presence. */
    const applyLive = async (live) => {
      if (live.pins && JSON.stringify(live.pins) !== JSON.stringify(pins)) { pins = live.pins; drawPins(); }
      if (live.read !== readUpto) {
        readUpto = live.read;
        list.querySelectorAll(".bubble.me[data-mid]").forEach((b) => { const ok = Number(b.dataset.mid) <= readUpto, t = b.querySelector(".b-tick");
          if (t && ok !== t.classList.contains("read")) { t.classList.toggle("read", ok); t.innerHTML = Y.svg(ok ? "done_all" : "check"); } });
      }
      if (live.peer) { const el = host.querySelector("[data-presence]") || (!wide && root.querySelector(".appbar .title small")); if (el) el.textContent = presText(live.peer) || T("chat.personal"); }
      if (rev === null) { rev = live.rev; return; }
      if (live.rev === rev || !msgs.size) return;
      rev = live.rev;
      const first = Math.min(...[...msgs.keys()].map(Number));
      const st = await Y.api(`/api/chat/${enc(cid)}/state?from=${first}&channel=${enc(channel)}`).catch(() => null);
      if (!st) return;
      const alive = new Set(st.ids.map(String));
      for (const [id, m] of msgs) {
        const el = list.querySelector(`[data-mid="${id}"]`);
        if (!alive.has(id)) { el?.remove(); msgs.delete(id); continue; }
        const re = st.re[id] || [];
        if (JSON.stringify(re) !== JSON.stringify(m.re || [])) { m.re = re; const box2 = el?.querySelector("[data-re]"); if (box2) box2.innerHTML = reHtml(m); el?.classList.toggle("has-re", re.length > 0); }
      }
    };
    const msgs = new Map();
    let loading = null;
    /** One load at a time (the timer, a send and an upload never fetch the same messages twice). */
    const load = () => loading || (loading = loadNow().finally(() => { loading = null; }));
    const loadNow = async () => {
      if (last && document.hidden) return;
      const res = await Y.api(`/api/chat/${enc(cid)}/messages?channel=${enc(channel)}&after=${last}`);
      const messages = res.messages.filter((m) => !msgs.has(String(m.id)));     // already on the screen: never twice
      if (!last) { readUpto = res.read || 0; list.innerHTML = messages.length ? "" : `<div class="empty">${esc(T(info.kind === "dm" ? "chat.say_hi" : "chat.no_messages"))}</div>`; }
      if (!messages.length) return applyLive(res);
      const stick = atBottom() || !last;
      let html = "";
      for (const m of messages) {
        msgs.set(String(m.id), m);
        const d = dayOf(m.ts);
        if (d !== lastDay) { html += `<div class="day-sep">${esc(d)}</div>`; lastDay = d; }
        html += bubble(m);
      }
      list.querySelector(".empty")?.remove();
      list.insertAdjacentHTML("beforeend", html);
      const fresh = !!last;                                  // messages arriving while the chat is open slide in softly
      if (fresh) messages.forEach((m) => list.querySelector(`[data-mid="${m.id}"]`)?.classList.add("new"));
      last = messages[messages.length - 1].id;
      if (stick || messages.some((m) => m.mine)) fresh ? list.scrollTo({ top: list.scrollHeight, behavior: "smooth" }) : toBottom();
      applyLive(res);
    };
    await load(); toBottom();
    Y.every(() => load().catch(() => {}), 3000);
    const form = host.querySelector("[data-send]"), ta = form.t;
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; };
    ta.oninput = grow;
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); form.requestSubmit(); } };
    let sending = false;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text || sending) return;                   // a quick second tap (or the keyboard putting the text back) sends nothing
      sending = true; form.classList.add("sending");
      ta.value = ""; grow();
      try { await Y.api(`/api/chat/${enc(cid)}/messages`, { method: "POST", body: { text, channel } }); Y.haptic("light"); }
      catch (err) { ta.value = text; grow(); Y.snackbar(T("common.error")); }
      finally { sending = false; form.classList.remove("sending"); if (ta.value.trim() === text) { ta.value = ""; grow(); } }
      load();
    };
    host.querySelector("[data-file]").onchange = async (e) => { await sendFiles([...e.target.files]); e.target.value = ""; };
    Y.dropFiles(host, (files) => sendFiles(files), T("chat.drop"));
    async function sendFiles(files) {
      for (const raw of files) {
        const f = /^image\//.test(raw.type) ? await Y.compressImage(raw, 1920, 0.85) : raw;     // pictures in chats are sent lighter
        if (f.size > 20 * 1024 * 1024) { Y.snackbar(T("upload.too_large")); continue; }
        try { await Y.upload(`/api/chat/${enc(cid)}/upload?name=${enc(f.name)}&channel=${enc(channel)}&caption=${enc(ta.value.trim())}`, f); ta.value = ""; }
        catch (err) { /* the upload tray shows the error */ }
      }
      load();
    }
    const panel = host.querySelector("[data-emopanel]");     // not [data-emoji]: the quick reactions carry that
    const clickHandler = async (e) => {
      const t = e.target;
      if (t.closest("[data-emo]")) { panel.hidden = !panel.hidden; return; }
      if (!panel.hidden && !t.closest("[data-emopanel]")) panel.hidden = true;     // a click elsewhere closes the emoji panel
      if (t.closest("[data-pinbar]")) return pinsSheet(pins, jumpTo);
      if (peerOf && t.closest(".room-head .body, .room-head .av-wrap, .appbar .title")) return personCard(peerOf.tg_id);
      const em = t.closest("[data-e]");
      if (em) { const p = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, p) + em.dataset.e + ta.value.slice(p); ta.focus(); ta.selectionStart = ta.selectionEnd = p + em.dataset.e.length; return; }
      if (t.closest("[data-att]")) {                    // from the device, or any of my files on Drive (music, books, documents)
        const k = await Y.actionSheet(T("chat.attach"), [{ key: "dev", label: T("chat.from_device"), icon: K.G.upload }, { key: "drive", label: T("chat.from_drive"), sub: T("chat.from_drive_sub"), icon: K.G.t_drive }]);
        if (k === "dev") return host.querySelector("[data-file]").click();
        if (k === "drive") { if (await sendFromDrive(cid, channel)) load(); }
        return;
      }
      if (t.closest("[data-clist]")) return listSheet(cid);
      if (t.closest("[data-ai]")) return aiSheet(cid, ta);
      if (t.closest("[data-mic]")) return recordVoice(host, async (file, dur) => {
        try { await Y.upload(`/api/chat/${enc(cid)}/upload?name=${enc(file.name)}&channel=${enc(channel)}&voice=1&dur=${Math.round(dur)}`, file); Y.haptic("ok"); load(); }
        catch (err) { /* the upload tray shows it */ }
      });
      const vp = t.closest("[data-vplay]");
      if (vp) return playVoice(vp.closest("[data-voice]"));
      const qr = t.closest("[data-qr]");
      if (qr) { const b = qr.closest("[data-mid]"); return messageMenu(msgs.get(b.dataset.mid), cid, () => { b.remove(); }, info, react, b); }
      const rc = t.closest("[data-react]");
      if (rc) return react(rc.dataset.react, rc.dataset.emoji);
      const ch = t.closest("[data-ch]");
      if (ch) { channelOf[cid] = ch.dataset.ch; return Y.refresh(); }
      if (t.closest("[data-settings]")) {
        const k = await Y.actionSheet(info.name, [
          { key: "pins", label: T("chat.pinned"), sub: pins.length ? String(pins.length) : "", icon: K.G.pin },
          { key: "media", label: T("chat.media"), icon: K.G.camera }, { key: "tpl", label: T("chat.templates"), icon: K.G.note },
          { key: "saved", label: T("chat.saved"), icon: K.G.star },
          ...(info.kind !== "dm" ? [{ key: "settings", label: T("chat.settings"), icon: K.G.settings || K.G.tune }]
            : [{ key: "mute", label: info.muted ? T("chat.unmute") : T("chat.mute_short"), sub: T("chat.mute_sub"), icon: K.G.alarm },
              { key: "leave", label: T("chat.delete_dm"), icon: K.G.del, danger: true }])]);
        if (k === "settings") return Y.go(`#/a/chat/${enc(cid)}/settings`);
        if (k === "pins") return pinsSheet(pins, jumpTo);
        if (k === "media" || k === "tpl" || k === "saved") return panelSheet(k, cid, ta, jumpTo);
        if (k === "mute") { await Y.api(`/api/chat/${enc(cid)}`, { method: "PUT", body: { muted: !info.muted } }); info.muted = !info.muted; Y.snackbar(T("common.saved")); }
        if (k === "leave" && await Y.confirmDialog(T("chat.delete_dm"), T("chat.delete_dm_q"), T("common.delete"), true)) {
          await Y.api(`/api/chat/${enc(cid)}/members/${info.me}`, { method: "DELETE" }); Y.go("#/a/chat");
        }
        return;
      }
      const img = t.closest("[data-view]");
      if (img) {
        const v = document.createElement("div"); v.className = "viewer";
        v.innerHTML = `<div class="viewer-top"><div class="name"></div><button class="icon-btn" aria-label="close">${Y.svg("close")}</button></div><div class="viewer-body"><img src="${esc(img.dataset.view)}" alt=""></div>`;
        v.onclick = (e) => { if (!e.target.closest(".viewer-body img")) v.remove(); }; document.body.appendChild(v); return;
      }
      const b = t.closest("[data-mid]");
      if (b && !t.closest("a")) return messageMenu(msgs.get(b.dataset.mid), cid, () => { b.remove(); }, info, react, b);
    };
    // right click on a computer opens the same menu at the message
    list.addEventListener("contextmenu", (e) => {
      const b = e.target.closest("[data-mid]"); if (!b || e.target.closest("a, img")) return;
      e.preventDefault(); messageMenu(msgs.get(b.dataset.mid), cid, () => { b.remove(); }, info, react, b);
    });
    async function react(mid, emoji) {
      const m = msgs.get(String(mid)); if (!m) return;
      const r = await Y.api(`/api/chat/${enc(cid)}/messages/${mid}/react`, { method: "POST", body: { emoji } }).catch(() => null);
      if (!r) return;
      m.re = r.re; rev = null; Y.haptic("select");
      const b = list.querySelector(`[data-mid="${mid}"]`), el = b?.querySelector("[data-re]");
      if (el) { el.innerHTML = reHtml(m); b.classList.toggle("has-re", m.re.length > 0); el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
    }
    (wide ? box : root).onclick = clickHandler;
    Y.chatPins = (p) => { pins = p; drawPins(); };
    Y.chatInsert = (text) => { const p = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, p) + text + ta.value.slice(p); ta.focus(); ta.dispatchEvent(new Event("input")); };
  }

  /** Someone's card as they chose to show it (fields marked "everyone in my chats"). */
  async function personCard(tg) {
    const p = await Y.api(`/api/people/${tg}`).catch(() => null);
    if (!p) return;
    const IC = { real_name: "person", bio: "file", city: "t_site", work: "t_work", birthday: "event", website: "open" };
    Y.sheet(`<div class="pf-card big">${ava(p.name, tg, p.pres, tg)}<b>${esc(p.name)}</b>${p.pres ? `<small>${esc(presText(p.pres))}</small>` : ""}
      ${Object.entries(p.fields).map(([k, v]) => `<div class="pf-line">${Y.svg(IC[k] || "note")}<span>${k === "birthday" ? esc(Y.fmtDate(v, { day: "numeric", month: "long" })) : esc(v)}</span></div>`).join("")}
      <div class="pf-line muted">${Y.svg("copy")}<span>YanOS ID ${esc(p.yanos_id || "")}</span></div></div>`);
  }

  // ---- pinned, files, templates and saved messages: a side panel on big screens, sheets on phones ----
  const QUICK_RE = ["👍", "❤️", "😂", "😮", "🔥"];
  function pinsSheet(pins, jumpTo) {
    if (!pins.length) return Y.snackbar(T("chat.no_pins"));
    Y.sheet(`<h3>${esc(T("chat.pinned"))}</h3><div class="sheet-list">${pins.map((p) => `<div class="row tappable with-icon" data-jump="${p.id}"><span class="row-icon">${Y.svg("pin")}</span>
      <div class="body"><div class="name">${esc(p.name)}</div><div class="sub">${esc(p.text)}</div></div></div>`).join("")}</div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { const r = e.target.closest("[data-jump]"); if (r) { close(); jumpTo(r.dataset.jump); } }) });
  }
  const tplDb = Y.docs("prefs", "templates"), savedDb = Y.docs("prefs", "saved");
  /** The body of one panel part (shared by the side panel and the phone sheets). */
  async function partHtml(kind, cid, pins) {
    if (kind === "pins") return pins.length ? pins.map((p) => `<div class="cs-item" data-jump="${p.id}">${Y.svg("pin")}<div><b>${esc(p.name)}</b><span>${esc(p.text)}</span></div></div>`).join("")
      : `<div class="empty">${esc(T("chat.no_pins"))}</div>`;
    if (kind === "media") {
      const { items } = await Y.api(`/api/chat/${enc(cid)}/media`).catch(() => ({ items: [] }));
      const pics = items.filter((x) => x.t === "image"), files = items.filter((x) => x.t !== "image");
      return (pics.length ? `<div class="cs-grid">${pics.map((x) => `<img src="${esc(x.url)}" alt="" loading="lazy" data-view="${esc(x.url)}">`).join("")}</div>` : "")
        + files.map((x) => `<div class="cs-item" data-jump="${x.id}">${Y.svg(x.t === "voice" ? "mic" : "file")}<div><b>${esc(x.t === "voice" ? T("chat.voice") : x.name)}</b><span>${esc(x.from)} · ${esc(Y.fmtSize(x.size))}</span></div></div>`).join("")
        || `<div class="empty">${esc(T("chat.no_media"))}</div>`;
    }
    if (kind === "tpl") {
      const list = (await tplDb.list().catch(() => [])).sort((a, b) => (a._created || 0) - (b._created || 0));
      return `<form class="cl-add" data-tpladd><input name="t" placeholder="${esc(T("chat.tpl_ph"))}" autocomplete="off"><button class="btn">${Y.svg("add")}</button></form>
        ${list.map((x) => `<div class="cs-item tpl" data-tpl="${esc(x.text)}">${Y.svg("note")}<div><span>${esc(x.text)}</span></div><button class="icon-btn" data-tpldel="${esc(x.id)}">${Y.svg("close")}</button></div>`).join("")
        || `<div class="empty">${esc(T("chat.tpl_empty"))}</div>`}`;
    }
    const all = (await savedDb.list().catch(() => [])).sort((a, b) => (b._created || 0) - (a._created || 0));
    const labels = [...new Set(all.map((x) => x.label).filter(Boolean))];
    return `${labels.length ? `<div class="chips wrap" style="justify-content:flex-start">${labels.map((l) => `<span class="chip-btn">#${esc(l)}</span>`).join("")}</div>` : ""}
      ${all.map((x) => `<div class="cs-item" data-savedgo="${esc(x.cid)}:${x.mid}">${Y.svg("star")}<div><b>${esc(x.name)}${x.label ? ` · #${esc(x.label)}` : ""}</b><span>${esc(x.text)}</span></div>
        <button class="icon-btn" data-saveddel="${esc(x.id)}">${Y.svg("close")}</button></div>`).join("") || `<div class="empty">${esc(T("chat.saved_empty"))}</div>`}`;
  }
  async function partClick(e, kind, cid, rerender, jumpTo, close) {
    const j = e.target.closest("[data-jump]"); if (j) { close && close(); return jumpTo(j.dataset.jump); }
    const tp = e.target.closest("[data-tpl]");
    if (tp && !e.target.closest("[data-tpldel]")) { close && close(); return Y.chatInsert && Y.chatInsert(tp.dataset.tpl); }
    const td = e.target.closest("[data-tpldel]"); if (td) { await tplDb.del(td.dataset.tpldel); return rerender(); }
    const sd = e.target.closest("[data-saveddel]"); if (sd) { await savedDb.del(sd.dataset.saveddel); return rerender(); }
    const sg = e.target.closest("[data-savedgo]");
    if (sg) { const [c, mid] = sg.dataset.savedgo.split(":"); close && close(); if (c === cid) return jumpTo(mid); return Y.go(`#/a/chat/${enc(c)}`); }
    const img = e.target.closest("[data-view]");
    if (img) { const v = document.createElement("div"); v.className = "viewer"; v.innerHTML = `<div class="viewer-top"><div class="name"></div><button class="icon-btn">${Y.svg("close")}</button></div><div class="viewer-body"><img src="${esc(img.dataset.view)}" alt=""></div>`; v.onclick = (e) => { if (!e.target.closest(".viewer-body img")) v.remove(); }; document.body.appendChild(v); }
  }
  function partSubmit(box, rerender) {
    box.addEventListener("submit", async (e) => {
      if (!e.target.matches("[data-tpladd]")) return;
      e.preventDefault(); const v = e.target.t.value.trim(); if (!v) return;
      await tplDb.create({ text: v.slice(0, 500) }); rerender();
    });
  }
  async function panelSheet(kind, cid, ta, jumpTo) {
    await Y.sheet(`<h3>${esc(T({ media: "chat.media", tpl: "chat.templates", saved: "chat.saved" }[kind]))}</h3><div class="cs-body" data-part></div>`,
    { onOpen: async (box, close) => {
      const part = box.querySelector("[data-part]");
      const rerender = async () => { part.innerHTML = await partHtml(kind, cid, []); };
      await rerender(); partSubmit(box, rerender);
      box.addEventListener("click", (e) => partClick(e, kind, cid, rerender, jumpTo, close));
    } });
  }
  function sidePanel(el, cid, info, getPins, jumpTo) {
    if (!el) return null;
    let tab = sessionStorage.getItem("yanos-chat-side") || "pins";
    const draw = async () => {
      el.innerHTML = `<div class="cs-tabs">${[["pins", "pin"], ["media", "camera"], ["tpl", "note"], ["saved", "star"]].map(([k, ic]) => `<button class="${tab === k ? "on" : ""}" data-cstab="${k}" title="${esc(T({ pins: "chat.pinned", media: "chat.media", tpl: "chat.templates", saved: "chat.saved" }[k]))}">${Y.svg(ic)}</button>`).join("")}</div>
        <h4>${esc(T({ pins: "chat.pinned", media: "chat.media", tpl: "chat.templates", saved: "chat.saved" }[tab]))}</h4><div class="cs-body" data-part>${await partHtml(tab, cid, getPins())}</div>`;
    };
    el.onclick = (e) => {
      const t = e.target.closest("[data-cstab]");
      if (t) { tab = t.dataset.cstab; try { sessionStorage.setItem("yanos-chat-side", tab); } catch (err) {} return draw(); }
      partClick(e, tab, cid, draw, jumpTo);
    };
    partSubmit(el, draw);
    draw();
    return { refresh: (k) => { if (!k || k === tab) draw(); } };
  }

  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  let playing = null;
  /** Play a voice message inside its bubble (one at a time); the bar shows how far it got. */
  function playVoice(box) {
    if (playing && playing.box === box) { playing.audio.paused ? playing.audio.play() : playing.audio.pause(); return; }
    if (playing) { playing.audio.pause(); playing.box.classList.remove("on"); }
    const audio = new Audio(box.dataset.voice);
    playing = { box, audio };
    box.classList.add("on");
    const btn = box.querySelector("[data-vplay]"), bar = box.querySelector(".vbar i"), t = box.querySelector("small");
    audio.ontimeupdate = () => { bar.style.width = (100 * audio.currentTime / (audio.duration || 1)) + "%"; t.textContent = mmss(audio.currentTime); };
    audio.onplay = () => { btn.innerHTML = Y.svg("pause"); }; audio.onpause = () => { btn.innerHTML = Y.svg("play"); };
    audio.onended = () => { bar.style.width = "0"; box.classList.remove("on"); playing = null; };
    audio.play().catch(() => Y.snackbar(T("common.error")));
  }

  /** Record a voice message: tap the microphone, talk, tap Send (or Cancel). */
  async function recordVoice(host, onSend) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return Y.snackbar(T("chat.no_mic"), 4000);
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return Y.snackbar(T("chat.no_mic"), 4000); }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
    const chunks = [], started = Date.now();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const bar = document.createElement("div"); bar.className = "rec-bar";
    bar.innerHTML = `<i class="rec-dot"></i><span data-t>0:00</span><span class="rec-hint">${esc(T("chat.recording"))}</span>
      <button class="btn flat" data-rc="cancel">${esc(T("common.cancel"))}</button><button class="btn" data-rc="send">${Y.svg("send")}</button>`;
    host.querySelector("[data-send]").before(bar);
    const tick = setInterval(() => { bar.querySelector("[data-t]").textContent = mmss((Date.now() - started) / 1000); if (Date.now() - started > 300000) bar.querySelector('[data-rc="send"]').click(); }, 250);
    rec.start(250);
    bar.onclick = (e) => {
      const b = e.target.closest("[data-rc]"); if (!b) return;
      clearInterval(tick);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); bar.remove();
        if (b.dataset.rc !== "send" || !chunks.length) return;
        const mime = (rec.mimeType || "audio/webm").split(";")[0];
        onSend(new File(chunks, `voice.${mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm"}`, { type: mime }), (Date.now() - started) / 1000);
      };
      rec.stop();
    };
  }

  const linkify = (t) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  /** Where to keep a file from a chat: a folder that fits its type first, then every folder you have. */
  async function pickFolder(a) {
    const ext = (a.name.split(".").pop() || "").toLowerCase(), mime = a.mime || "";
    const { items } = await Y.api("/api/files?kind=drive").catch(() => ({ items: [] }));
    const docs = await Y.docs("drive", "folders").list().catch(() => []);
    const all = new Set(["Photos", "Videos", "Clips", ...docs.map((d) => d.path), ...items.map((f) => f.folder).filter((x) => x && !items.find((f) => f.meta?.inbox && f.folder === x))]);
    const findLike = (...names) => [...all].find((p) => names.some((n) => p.toLowerCase() === n || p.toLowerCase().endsWith("/" + n)));
    const guess = mime.startsWith("image/") ? "Photos" : mime.startsWith("video/") ? "Videos"
      : ext === "apk" ? (findLike("android", "apk", "apps") || "Android") : /^(zip|rar|7z|tar|gz)$/.test(ext) ? (findLike("archives", "архивы", "archiwa") || "")
      : /^(pdf|docx?|odt|rtf|txt|xlsx?|pptx?)$/.test(ext) ? (findLike("documents", "docs", "документы", "dokumenty") || "") : "";
    const sys = { Photos: T("drive.f_photos"), Videos: T("drive.f_videos"), Clips: T("drive.f_clips") };
    const label = (p) => (p ? sys[p] || p : "/ " + T("app.drive.title"));
    const list = [...new Set([guess, "", ...[...all].sort()])].filter((p, i, arr) => p !== undefined && arr.indexOf(p) === i);
    return Y.sheet(`<h3>${esc(T("chat.save_where"))}</h3><div class="small" style="margin-bottom:6px">${esc(a.name)}</div>
      <div class="sheet-list">${list.map((p) => `<div class="row tappable with-icon" data-f="${esc(p)}"><span class="row-icon">${Y.svg("folder")}</span>
        <div class="body"><div class="name">${esc(label(p))}</div>${p === guess && guess ? `<div class="sub">${esc(T("chat.suggested"))}</div>` : ""}</div></div>`).join("")}</div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { const r = e.target.closest("[data-f]"); if (r) close(r.dataset.f); }) });
  }

  /** The message menu opens right at the message: a row of reactions on top, the actions under it (like Telegram). */
  async function messageMenu(m, cid, removed, info, react, el) {
    if (!m) return;
    document.querySelectorAll(".msg-ctx, .msg-ctx-scrim").forEach((n) => n.remove());
    const a = m.attach;
    const mine = (m.re || []).find((r) => r.mine)?.e;
    const items = [
      ...(m.text ? [{ key: "copy", label: T("chat.copy"), icon: "copy" }, { key: "translate", label: T("chat.ai_translate"), icon: "sparkle" },
        ...(!m.mine ? [{ key: "explain", label: T("chat.ai_explain"), icon: "t_about" }] : [])] : []),
      ...(m.mine && info?.kind !== "dm" ? [{ key: "reads", label: T("chat.who_read"), icon: "eye" }] : []),
      ...(info?.kind === "dm" || info?.is_admin ? [{ key: "pin", label: T(el?.classList.contains("pinned") ? "chat.unpin" : "chat.pin"), icon: "pin" }] : []),
      { key: "save", label: T("chat.save_msg"), icon: "star" },
      ...(a && Y.has("books") && (a.book || /\.(epub|fb2|pdf|txt)$/i.test(a.name)) ? [{ key: "books", label: T("chat.to_books"), icon: "t_books" }] : []),
      ...(a ? [{ key: "drive", label: T("chat.to_drive"), icon: "t_drive" }, { key: "tg", label: T("books.share_tg"), icon: "send" }] : []),
      ...(a && !Y.inTelegram ? [{ key: "dl", label: T("mail.download"), icon: "download" }] : []),
      ...(m.mine ? [{ key: "del", label: T("common.delete"), icon: "del", danger: true }] : []),
    ];
    const scrim = Object.assign(document.createElement("div"), { className: "msg-ctx-scrim" });
    const box = Object.assign(document.createElement("div"), { className: "msg-ctx" });
    box.innerHTML = `<div class="mc-re">${REACTIONS.map((e) => `<button class="${e === mine ? "on" : ""}" data-pick="${e}">${e}</button>`).join("")}</div>
      ${items.length ? `<div class="mc-acts">${items.map((i) => `<button class="${i.danger ? "danger" : ""}" data-pick="@${i.key}">${Y.svg(i.icon)}<span>${esc(i.label)}</span></button>`).join("")}</div>` : ""}`;
    document.body.append(scrim, box);
    el?.classList.add("ctx-on");
    const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2 - 150, right: innerWidth / 2 + 150, top: innerHeight / 2, bottom: innerHeight / 2 };
    const w = Math.min(box.offsetWidth, innerWidth - 16), h = box.offsetHeight;
    let left = m.mine ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = r.top - h - 6;                    // no room below: above the message
    if (top < 8) top = Math.max(8, (innerHeight - h) / 2);
    Object.assign(box.style, { left: left + "px", top: top + "px" });
    Y.haptic("select");
    const pick = await new Promise((res) => {
      const done = (v) => { scrim.remove(); box.remove(); el?.classList.remove("ctx-on"); removeEventListener("keydown", esc_); Y.popBack(back); res(v); };
      const esc_ = (e) => { if (e.key === "Escape") done(null); };
      const back = () => done(null);
      addEventListener("keydown", esc_); Y.pushBack(back);
      scrim.onclick = () => done(null); scrim.oncontextmenu = (e) => { e.preventDefault(); done(null); };
      box.onclick = (e) => { const b = e.target.closest("[data-pick]"); if (b) done(b.dataset.pick); };
    });
    if (!pick) return;
    if (!pick.startsWith("@")) return react(m.id, pick);
    const k = pick.slice(1);
    if (k === "reads") {
      const { people } = await Y.api(`/api/chat/${enc(cid)}/messages/${m.id}/reads`).catch(() => ({ people: [] }));
      return Y.sheet(`<h3>${esc(T("chat.who_read"))}</h3>${people.length ? `<div class="sheet-list">${people.map((p) => `<div class="row with-avatar">${ava(p.name, p.tg_id, p, p.tg_id)}
        <div class="body"><div class="name">${esc(p.name)}</div></div><div class="value">${esc(p.emoji || "")}</div></div>`).join("")}</div>` : `<div class="small">${esc(T("chat.nobody_read"))}</div>`}`);
    }
    if (k === "copy") { navigator.clipboard?.writeText(m.text); Y.snackbar(T("common.copied")); }
    if (k === "pin") { const r = await Y.api(`/api/chat/${enc(cid)}/messages/${m.id}/pin`, { method: "POST", body: {} }).catch(() => null); if (!r) return Y.snackbar(T("common.error")); Y.chatPins && Y.chatPins(r.pins); Y.haptic("ok"); return; }
    if (k === "save") {
      const v = await Y.form(T("chat.save_msg"), [{ key: "label", label: T("chat.save_label"), placeholder: T("chat.save_label_ph") }], {}, { ok: T("common.save") });
      if (!v) return;
      await Y.docs("prefs", "saved").create({ cid, mid: m.id, name: m.name, text: (m.text || m.attach?.name || "").slice(0, 400), label: String(v.label || "").replace(/^#/, "").trim().slice(0, 24) });
      Y.snackbar(T("chat.saved_ok")); return;
    }
    if (k === "translate" || k === "explain") {
      Y.snackbar(T("chat.ai_thinking"), 20000);
      const r = await Y.api(`/api/chat/${enc(cid)}/ai`, { method: "POST", body: { action: k, text: m.text } }).catch((e) => ({ error: e.data?.error || e.message }));
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      return r.error ? aiError(r.error) : Y.sheet(`<h3>${esc(T(k === "translate" ? "chat.ai_translate" : "chat.ai_explain"))}</h3><div class="ai-out">${esc(r.text)}</div>`);
    }
    if (k === "tg") { const r2 = await Y.api(`/api/chat/${enc(cid)}/messages/${m.id}/send`, { method: "POST", body: {} }).catch(() => ({})); Y.snackbar(r2.ok ? T("books.sent_tg") : T("common.error"), 4000); }
    if (k === "books" || k === "drive") {
      const folder = k === "drive" ? await pickFolder(a) : "";
      if (folder === null) return;
      try { await Y.api(`/api/chat/${enc(cid)}/messages/${m.id}/save`, { method: "POST", body: { to: k, folder } }); Y.haptic("ok"); Y.snackbar(T(k === "books" ? "chat.saved_books" : "chat.saved_drive")); }
      catch (err) { Y.snackbar(T("common.error") + ": " + err.message); }
    }
    if (k === "dl") window.open(a.url + "?download=1", "_blank", "noopener");
    if (k === "del" && await Y.confirmDialog(T("chat.delete_msg_q"), "", T("common.delete"), true)) {
      await Y.api(`/api/chat/${enc(cid)}/messages/${m.id}`, { method: "DELETE" }); removed();
    }
  }

  function aiError(code) {
    if (/no_key/.test(code)) return Y.confirmDialog(T("chat.ai_t"), T("chat.ai_need_key"), T("assistant.add_key")).then((ok) => { if (ok) Y.go("#/a/ai"); });
    Y.snackbar(/429|quota/i.test(code) ? T("ai.err_quota") : T("common.error") + ": " + code, 6000);
  }

  /** AI in a chat: reply ideas, make my draft better or translate it, sum up the chat. Uses the person's own AI key. */
  async function aiSheet(cid, ta) {
    const draft = ta.value.trim();
    const k = await Y.actionSheet(T("chat.ai_t"), [
      { key: "replies", label: T("chat.ai_replies"), sub: T("chat.ai_replies_sub"), icon: K.G.send },
      ...(draft ? [{ key: "rewrite", label: T("chat.ai_rewrite"), sub: T("chat.ai_rewrite_sub"), icon: K.G.edit }, { key: "translate", label: T("chat.ai_translate_mine"), icon: K.G.sparkle }] : []),
      { key: "summary", label: T("chat.ai_summary"), sub: T("chat.ai_summary_sub"), icon: K.G.note }]);
    if (!k) return;
    let to = "";
    if (k === "translate") { to = await Y.actionSheet(T("chat.ai_to"), ["English", "Polski", "Русский", "Українська", "Deutsch", "Español", "Français", "Italiano"].map((l) => ({ key: l, label: l }))); if (!to) return; }
    Y.snackbar(T("chat.ai_thinking"), 30000);
    const r = await Y.api(`/api/chat/${enc(cid)}/ai`, { method: "POST", body: { action: k, text: draft, to } }).catch((e) => ({ error: e.data?.error || e.message }));
    document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    if (r.error) return aiError(r.error);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; };
    if (k === "replies") {
      if (!r.replies?.length) return Y.snackbar(T("chat.ai_nothing"));
      const pick = await Y.actionSheet(T("chat.ai_replies"), r.replies.map((x, i) => ({ key: String(i), label: x })));
      if (pick != null) { ta.value = r.replies[Number(pick)]; grow(); ta.focus(); }
      return;
    }
    if (k === "summary") return Y.sheet(`<h3>${esc(T("chat.ai_summary"))}</h3><div class="ai-out">${esc(r.text)}</div>`);
    const ok = await Y.confirmDialog(T(k === "rewrite" ? "chat.ai_rewrite" : "chat.ai_translate_mine"), r.text, T("chat.ai_use"));
    if (ok) { ta.value = r.text; grow(); ta.focus(); }
  }

  /** The chat's shared list: everyone in the chat adds, ticks and removes items (shopping, packing...). */
  async function listSheet(cid) {
    let items = (await Y.api(`/api/chat/${enc(cid)}/list`).catch(() => ({ items: [] }))).items;
    let timer = null;
    await Y.sheet(`<h3>${esc(T("chat.list_t"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("chat.list_hint"))}</div>
      <form class="cl-add" data-add><input name="t" placeholder="${esc(T("chat.list_ph"))}" autocomplete="off" enterkeyhint="done"><button class="btn">${Y.svg("add")}</button></form>
      <div class="cl-items" data-items></div><div class="buttons"><button class="btn flat" data-clear>${esc(T("chat.list_clear"))}</button></div>`,
    { onOpen: (box) => {
      const draw = () => {
        box.querySelector("[data-items]").innerHTML = items.map((i) => `<div class="cl-item ${i.done ? "done" : ""}"><button class="check-round ${i.done ? "on" : ""}" data-tick="${i.id}"></button>
          <div class="cl-txt"><b>${esc(i.text)}</b><small>${esc(i.done ? T("chat.list_done_by", { name: i.done_by }) : i.by)}</small></div><button class="icon-btn" data-del="${i.id}">${Y.svg("close")}</button></div>`).join("")
          || `<div class="empty">${esc(T("chat.list_empty"))}</div>`;
      };
      draw();
      const put = async (r) => { items = (await r).items; draw(); };
      box.querySelector("[data-add]").onsubmit = (e) => { e.preventDefault(); const v = e.target.t.value.trim(); if (!v) return; e.target.t.value = ""; put(Y.api(`/api/chat/${enc(cid)}/list`, { method: "POST", body: { text: v } })); };
      box.addEventListener("click", (e) => {
        const tk = e.target.closest("[data-tick]");
        if (tk) { const it = items.find((x) => String(x.id) === tk.dataset.tick); Y.haptic("select"); return put(Y.api(`/api/chat/${enc(cid)}/list/${tk.dataset.tick}`, { method: "PUT", body: { done: !it.done } })); }
        const dl = e.target.closest("[data-del]");
        if (dl) return put(Y.api(`/api/chat/${enc(cid)}/list/${dl.dataset.del}`, { method: "DELETE" }));
        if (e.target.closest("[data-clear]")) return put(Y.api(`/api/chat/${enc(cid)}/list/0`, { method: "DELETE" }));
      });
      timer = setInterval(async () => { if (!box.isConnected) return clearInterval(timer); const r = await Y.api(`/api/chat/${enc(cid)}/list`).catch(() => null); if (r && JSON.stringify(r.items) !== JSON.stringify(items)) { items = r.items; draw(); } }, 4000);
    } });
    clearInterval(timer);
  }

  /** Send my Drive files: folders with a path at the top, picture previews, search, several files at once. */
  async function sendFromDrive(cid, channel) {
    const [d, m] = await Promise.all([Y.api("/api/files?kind=drive").catch(() => ({ items: [] })), Y.has("music") ? Y.api("/api/files?kind=music").catch(() => ({ items: [] })) : { items: [] }]);
    const files = [...d.items, ...m.items.map((f) => ({ ...f, folder: "♪" + (f.folder ? "/" + f.folder : "") }))]
      .filter((f) => !f.meta?.parts && !f.meta?.tg_only && !f.meta?.inbox).sort((x, y) => (y.created_at || 0) - (x.created_at || 0));
    const sys = { Photos: T("drive.f_photos"), Videos: T("drive.f_videos"), Clips: T("drive.f_clips"), "♪": T("app.music.title") };
    let path = "", q = "";
    const chosen = new Set();
    const ids = await Y.sheet(`<h3>${esc(T("chat.from_drive"))}</h3>
      <form class="searchbar" data-q style="margin:0 0 8px"><span>${Y.svg("search")}</span><input name="q" placeholder="${esc(T("chat.search_files"))}" autocomplete="off"></form>
      <div class="dp-crumbs" data-crumbs></div><div class="dp-list" data-fl></div>
      <div class="buttons"><button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn" data-v="1" data-sendn disabled>${esc(T("chat.send_n", { n: 0 }))}</button></div>`,
    { onOpen: (box, close) => {
      const draw = () => {
        const parts = path ? path.split("/") : [];
        box.querySelector("[data-crumbs]").innerHTML = `<button data-go-path="">${Y.svg("t_drive")}${esc(T("app.drive.title"))}</button>` + parts.map((p2, i) =>
          `${Y.svg("right")}<button data-go-path="${esc(parts.slice(0, i + 1).join("/"))}">${esc(sys[p2] || p2)}</button>`).join("");
        let html = "";
        if (q) {
          html = files.filter((f) => (f.meta?.title || f.name).toLowerCase().includes(q)).slice(0, 100).map(fileRow).join("");
        } else {
          const subs = [...new Set(files.map((f) => f.folder || "").filter((f) => path ? f.startsWith(path + "/") : f).map((f) => (path ? f.slice(path.length + 1) : f).split("/")[0]))].sort();
          html = subs.map((x) => `<div class="dp-row" data-open-path="${esc(path ? path + "/" + x : x)}"><span class="dp-ic folder">${Y.svg("folder")}</span><div class="body"><div class="name">${esc(sys[x] || x)}</div>
            <div class="sub">${esc(T("chat.n_files", { n: files.filter((f) => (f.folder || "") === (path ? path + "/" + x : x) || (f.folder || "").startsWith((path ? path + "/" + x : x) + "/")).length }))}</div></div>${Y.svg("right")}</div>`).join("")
            + files.filter((f) => (f.folder || "") === path).slice(0, 200).map(fileRow).join("");
        }
        box.querySelector("[data-fl]").innerHTML = html || `<div class="empty">${esc(T("chat.no_files"))}</div>`;
        const btn = box.querySelector("[data-sendn]"); btn.disabled = !chosen.size; btn.textContent = T("chat.send_n", { n: chosen.size });
      };
      const fileRow = (f) => `<div class="dp-row ${chosen.has(f.id) ? "on" : ""}" data-f="${esc(f.id)}">${(f.mime || "").startsWith("image/") && !f.meta?.parts ? `<img class="dp-ic" src="/api/files/${esc(f.id)}/thumb" alt="" loading="lazy" decoding="async">`
          : `<span class="dp-ic">${Y.svg(f.kind === "music" ? "t_music" : (f.mime || "").startsWith("video/") ? "play" : f.kind === "books" ? "t_books" : "file")}</span>`}
        <div class="body"><div class="name">${esc(f.meta?.title || f.name)}</div><div class="sub">${esc([Y.fmtSize(f.size), f.meta?.performer].filter(Boolean).join(" · "))}</div></div>
        <span class="check-round ${chosen.has(f.id) ? "on" : ""}"></span></div>`;
      draw();
      box.querySelector("[data-q]").onsubmit = (e) => e.preventDefault();
      box.querySelector("[data-q] input").oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
      box.addEventListener("click", (e) => {
        const gp = e.target.closest("[data-go-path]"); if (gp) { path = gp.dataset.goPath; return draw(); }
        const op = e.target.closest("[data-open-path]"); if (op) { path = op.dataset.openPath; return draw(); }
        const r = e.target.closest("[data-f]"); if (r) { chosen.has(r.dataset.f) ? chosen.delete(r.dataset.f) : chosen.add(r.dataset.f); Y.haptic("select"); return draw(); }
        const v = e.target.closest("[data-v]"); if (v) close(v.dataset.v === "1" ? [...chosen] : null);
      });
    } });
    if (!ids?.length) return false;
    let ok = 0;
    for (const id of ids) {
      try { await Y.api("/api/chat/share", { method: "POST", body: { chat: cid, file: id, channel } }); ok++; } catch (e) { /* a Drive+ file stays with its owner */ }
    }
    Y.haptic("ok"); if (ok < ids.length) Y.snackbar(T("chat.some_not_sent"), 5000);
    return ok > 0;
  }

  async function settings(root, ctx, cid) {
    const info = await Y.api(`/api/chat/${enc(cid)}`);
    root.innerHTML = `<div class="page">${Y.bar(T("chat.settings"), { back: true, subtitle: info.name })}
      ${info.is_admin ? `<div class="section" style="padding:6px 0">
        <label class="field"><span>${esc(T("chat.name"))}</span><input data-k="name" value="${esc(info.name)}"></label>
        <label class="field"><span>${esc(T("chat.channels"))}</span><input data-k="channels" value="${esc(info.channels.join(", "))}"><div class="hint">${esc(T("chat.channels_hint"))}</div></label></div>` : ""}
      <div class="section">${K.sectionHead(T("chat.members"))}
        ${info.members.map((m) => `<div class="row with-avatar">${ava(m.name, m.tg_id, m.pres, m.tg_id)}<div class="body"><div class="name">${esc(m.name)}${m.role === "owner" ? ` <span class="pill">${esc(T("chat.admin"))}</span>` : ""}</div>
          <div class="sub">${esc(presText(m.pres) || "YanOS ID " + (m.yanos_id || "—"))}</div></div>
          ${m.tg_id !== info.me ? Y.iconBtn("send", `data-dm="${m.tg_id}" aria-label="write"`) : ""}
          ${info.is_admin && m.role !== "owner" ? Y.iconBtn("del", `data-rm="${m.tg_id}" aria-label="remove"`) : ""}</div>`).join("")}
        ${info.is_admin ? Y.row({ icon: "add", name: T("chat.add_member"), sub: T("chat.add_member_sub"), cls: "accent", attrs: "data-add" }) : ""}</div>
      <div class="section">${Y.row({ icon: "alarm", name: info.muted ? T("chat.unmute") : T("chat.mute_short"), sub: T("chat.mute_sub"), attrs: "data-mute" })}
        ${Y.row({ icon: "logout", name: T("chat.leave"), cls: "danger", attrs: "data-leave" })}</div></div>`;
    root.onchange = async (e) => {
      const k = e.target.dataset.k;
      if (k === "name") await Y.api(`/api/chat/${enc(cid)}`, { method: "PUT", body: { name: e.target.value } });
      if (k === "channels") await Y.api(`/api/chat/${enc(cid)}`, { method: "PUT", body: { channels: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } });
      Y.snackbar(T("common.saved"));
    };
    root.onclick = async (e) => {
      if (e.target.closest("[data-mute]")) { await Y.api(`/api/chat/${enc(cid)}`, { method: "PUT", body: { muted: !info.muted } }); Y.snackbar(T("common.saved")); return settings(root, ctx, cid); }
      const dm = e.target.closest("[data-dm]");
      if (dm) { const r = await Y.api("/api/chat/dm", { method: "POST", body: { tg_id: Number(dm.dataset.dm) } }); return Y.go(`#/a/chat/${enc(r.id)}`); }
      if (e.target.closest("[data-add]")) {
        const { people } = await Y.api("/api/chat/people").catch(() => ({ people: [] }));
        const known = people.filter((p) => !info.members.some((m) => m.tg_id === p.tg_id));
        const pick = await Y.sheet(`<h3>${esc(T("chat.add_member"))}</h3>
          <form class="searchbar" data-yid style="margin:0 0 10px"><input name="id" placeholder="${esc(T("chat.yanos_id"))}" autocomplete="off" style="text-transform:uppercase"><button class="btn" style="height:34px">${esc(T("common.add"))}</button></form>
          ${known.length ? `<div class="sheet-list">${known.map((p) => `<div class="row tappable with-avatar" data-p="${p.tg_id}">${Y.avatar(p.name, p.tg_id)}<div class="body"><div class="name">${esc(p.name)}</div></div></div>`).join("")}</div>` : ""}`,
        { onOpen: (b, close) => {
          b.querySelector("[data-yid]").onsubmit = (ev) => { ev.preventDefault(); const v = ev.target.id.value.trim(); if (v) close({ yanos_id: v }); };
          b.addEventListener("click", (ev) => { const r = ev.target.closest("[data-p]"); if (r) close({ tg_id: Number(r.dataset.p) }); });
        } });
        if (!pick) return;
        try { const r = await Y.api(`/api/chat/${enc(cid)}/members`, { method: "POST", body: pick }); Y.haptic("ok"); if (r.invited) Y.snackbar(T("chat.invite_sent", { name: r.name }), 4000); }
        catch (err) { Y.snackbar(T("chat.not_found")); }
        return settings(root, ctx, cid);
      }
      const rm = e.target.closest("[data-rm]");
      if (rm && await Y.confirmDialog(T("chat.remove_q"), "", T("common.delete"), true)) {
        await Y.api(`/api/chat/${enc(cid)}/members/${rm.dataset.rm}`, { method: "DELETE" }); return settings(root, ctx, cid);
      }
      if (e.target.closest("[data-leave]") && await Y.confirmDialog(T("chat.leave_q"), info.name, T("chat.leave"), true)) {
        await Y.api(`/api/chat/${enc(cid)}/members/${info.me}`, { method: "DELETE" }); Y.go("#/a/chat");
      }
    };
  }

  /** Share a file of yours (a book, a Drive file) into one of your chats. Used by Books. */
  Y.shareToChat = async (fileId) => {
    const { chats } = await Y.api("/api/chat").catch(() => ({ chats: [] }));
    if (!chats.length) { Y.snackbar(T("chat.no_chats"), 5000); return false; }
    const cid = await Y.actionSheet(T("chat.share_to"), chats.map((c) => ({ key: c.id, label: c.title, sub: c.kind === "dm" ? T("chat.personal") : T("chat.members_n", { n: c.members }), icon: c.kind === "dm" ? K.G.person : K.G.t_chat })));
    if (!cid) return false;
    await Y.api("/api/chat/share", { method: "POST", body: { chat: cid, file: fileId } });
    Y.haptic("ok"); Y.snackbar(T("chat.shared")); return true;
  };

  Y.editChatProfile = editProfile;
  Y.apps.chat = { render };
})();
