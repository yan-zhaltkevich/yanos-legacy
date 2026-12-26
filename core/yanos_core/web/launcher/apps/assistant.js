// YanOS assistant: chat with an AI that can see and change your tasks, calendar, notes, money, food, workouts and mail.
// Uses your own AI key (the "AI keys" app). Several chats (docs assistant/threads: "main" and newer ones), each keeps its
// last 60 messages. Opens on the latest message; the input stays at the bottom; photos can be attached (button, paste or
// drag and drop) — they go to the AI with that one question and are not stored.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const threads = Y.docs("assistant", "threads");
  const BIG = 30000, FULL = 60000;             // the length of a chat (tokens): amber, then red — a new chat is faster and cheaper
  const kfmt = (n) => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n);
  const QUICK = [["ai.q_plan", "ai.q_plan_p", "todo"], ["ai.q_mail", "mail.ai_prompt", "mail"], ["ai.q_week", "ai.q_week_p", ""], ["ai.q_money", "ai.q_money_p", "finance"], ["ai.q_task", "ai.q_task_p", "todo", true]];
  const KIND = { task: "t_todo", event: "t_calendar", note: "t_notes", expense: "t_finance", income: "t_finance", meal: "t_calories", workout: "t_sport", mail: "t_mail" };
  const CAN = [["todo", "t_todo"], ["calendar", "t_calendar"], ["notes", "t_notes"], ["finance", "t_finance"], ["calories", "t_calories"], ["sport", "t_sport"], ["mail", "t_mail"]];
  let list = null, cur = null, busy = false, photo = null;      // all chats, the open one, a photo waiting to be sent
  try { cur = localStorage.getItem("yanos-assist-thread"); } catch (e) {}

  const fmt = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^- (.+)$/gm, "• $1");
  const estimate = (msgs) => Math.round(msgs.reduce((s, m) => s + (m.text || "").length, 0) / 4) + 900;   // + the instructions
  const bubble = (m, i, msgs) => `<div class="bubble ${m.role === "user" ? "me" : ""}">${m.img ? `<span class="tag">${K.icon("camera")}${esc(T("assistant.photo"))}</span> ` : ""}${fmt(m.text)}
    ${(m.changed || []).length ? `<div class="bubble-done">${m.changed.map((c) => { const [k, ...rest] = c.split(":"); return `<span class="tag">${K.icon(KIND[k] || "check")}${esc(rest.join(":"))}</span>`; }).join("")}</div>` : ""}
    ${m.role === "assistant" ? `<div class="b-acts"><button data-copy="${i}">${K.icon("copy")}${esc(T("ai.copy"))}</button>${i === msgs.length - 1 ? `<button data-retry>${K.icon("repeat")}${esc(T("ai.retry"))}</button>` : ""}${m.cost ? `<span class="b-cost">${esc(T("assistant.cost", { n: kfmt(m.cost) }))}</span>` : ""}</div>` : ""}</div>`;
  const intro = () => `<div class="assist-intro">
      <div class="ai-hero">${K.icon("sparkle")}<div><b>${esc(T("assistant.intro_t"))}</b><span>${esc(T("assistant.intro"))}</span></div></div>
      <div class="ai-block"><h4>${esc(T("assistant.can_t"))}</h4>${CAN.filter(([a]) => Y.has(a)).map(([a, ic]) => `<div class="ai-can">${K.icon(ic)}<div><b>${esc(Y.appTitle(a))}</b><span>${esc(T(`assistant.can_${a}`))}</span></div></div>`).join("")}</div>
      <div class="ai-block"><h4>${esc(T("assistant.how_t"))}</h4><div class="ai-tip">${esc(T("assistant.how_1"))}</div><div class="ai-tip">${esc(T("assistant.how_2"))}</div><div class="ai-tip">${esc(T("assistant.how_3"))}</div></div>
      <div class="ai-block ai-safe"><h4>${K.icon("lock")}${esc(T("assistant.safe_t"))}</h4><p>${esc(T("assistant.safe_1"))}</p><p>${esc(T("assistant.safe_2"))}</p><p>${esc(T("assistant.safe_3"))}</p></div></div>`;

  async function loadAll() {
    list = (await threads.list()).map((t) => ({ ...t, messages: t.messages || [] })).sort((a, b) => (b.at || b._updated || 0) - (a.at || a._updated || 0));
    if (!list.length) list = [{ id: "main", messages: [], title: "" }];
    if (!list.some((t) => t.id === cur)) cur = list[0].id;
  }
  const thread = () => list.find((t) => t.id === cur);
  async function save(t) {
    const { id, _created, _updated, ...data } = t;
    await threads.put(id, { ...data, messages: t.messages.slice(-60), at: Date.now() });
  }
  const titleOf = (t) => t.title || (t.messages.find((m) => m.role === "user")?.text || T("assistant.new_chat")).slice(0, 48);

  async function render(root, ctx) {
    if (!list) await loadAll();
    const hasKey = await Y.api("/api/ai/keys").then((r) => r.keys.length > 0).catch(() => false);
    document.documentElement.classList.add("room-open");                  // a full-height chat: the tab bar steps aside
    const prev = Y.onLeave; Y.onLeave = () => { prev && prev(); document.documentElement.classList.remove("room-open"); };
    const t = thread(), msgs = t.messages;
    const ideas = ["assistant.i_today", "assistant.i_plan", "assistant.i_money", "assistant.i_task", "assistant.i_meal", "assistant.i_week"];
    const len = msgs.length ? estimate(msgs) : 0;
    root.innerHTML = `<div class="page as-page">${Y.bar(ctx.title, { back: true, subtitle: msgs.length ? titleOf(t) : T("assistant.sub"),
        actions: Y.iconBtn("list", 'data-threads aria-label="chats"') + Y.iconBtn("add", 'data-new aria-label="new chat"') + Y.iconBtn("t_about", 'data-intro aria-label="about"') })}
      ${hasKey ? "" : `<div class="banner"><div class="body"><b>${esc(T("assistant.need_key"))}</b>${esc(T("assistant.need_key_hint"))}</div><button class="btn" data-keys>${esc(T("assistant.add_key"))}</button></div>`}
      <div class="as-msgs" data-msgs>${msgs.length ? `<div class="bubbles">${msgs.map((m, i) => bubble(m, i, msgs)).join("")}${busy ? `<div class="bubble typing"><i></i><i></i><i></i></div>` : ""}</div>`
        : `<div class="assist-hello">${intro()}<div class="small" style="text-align:center;margin:14px 0 8px">${esc(T("assistant.try"))}</div>
          <div class="chips wrap">${ideas.map((k) => `<button class="chip-btn" data-idea="${esc(T(k))}">${esc(T(k))}</button>`).join("")}</div>
          ${hasKey ? `<div class="small" style="text-align:center;margin:16px 0 8px">${esc(T("assistant.quick"))}</div><div class="chips wrap">${QUICK.filter(([, , app]) => !app || Y.has(app)).map(([l, p, , edit]) => `<button class="chip-btn" data-quick="${esc(T(p))}" ${edit ? "data-edit" : ""}>${esc(T(l))}</button>`).join("")}</div>` : ""}</div>`}</div>
      <div class="as-foot">
        ${len ? `<div class="as-len ${len >= FULL ? "full" : len >= BIG ? "big" : ""}"><span>${esc(T("assistant.length", { n: kfmt(len) }))}</span>${len >= BIG ? `<button class="link" data-new>${esc(T("assistant.start_new"))}</button>` : ""}</div>` : ""}
        ${photo ? `<div class="as-photo"><img src="${photo.url}" alt=""><span>${esc(T("assistant.photo_ready"))}</span><button class="icon-btn" data-unphoto aria-label="remove">${Y.svg("close")}</button></div>` : ""}
        <form class="chat-input as-input" data-send>
          <button type="button" class="ci-btn" data-attach aria-label="photo" ${hasKey ? "" : "disabled"}>${Y.svg("camera")}</button>
          <textarea name="q" rows="1" placeholder="${esc(T("assistant.placeholder"))}" ${hasKey && !busy ? "" : "disabled"} enterkeyhint="send"></textarea>
          ${msgs.length && hasKey ? `<button type="button" class="ci-btn" data-quickmenu aria-label="quick">${Y.svg("sparkle")}</button>` : ""}
          <button class="ci-btn send" aria-label="send" ${hasKey && !busy ? "" : "disabled"}>${Y.svg("send")}</button>
          <input type="file" accept="image/*" hidden data-photo></form></div></div>`;
    const box = root.querySelector("[data-msgs]"), ta = root.querySelector("textarea");
    const bottom = () => { box.scrollTop = box.scrollHeight; };
    bottom(); requestAnimationFrame(bottom);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; };
    ta.oninput = grow;
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); root.querySelector("[data-send]").requestSubmit(); } };
    if (!busy && hasKey && Y.wide()) ta.focus();

    const setPhoto = async (file) => {
      if (!file || !/^image\//.test(file.type)) return;
      const small = await Y.compressImage(file, 1280, 0.8);
      const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(small); });
      photo = { url: data, b64: data.split(",")[1], mime: small.type || "image/jpeg" };
      Y.refresh();
    };
    Y.dropFiles?.(root, (files) => setPhoto(files.find((f) => /^image\//.test(f.type))), T("assistant.drop"));
    ta.onpaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); setPhoto(f); } };
    root.querySelector("[data-photo]").onchange = (e) => setPhoto(e.target.files[0]);

    const send = async (text) => {
      if (!text || busy) return;
      const th = thread(), withPhoto = photo;
      th.messages.push({ role: "user", text, ...(withPhoto ? { img: true } : {}) });
      photo = null; busy = true; await Y.refresh();
      try {
        const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        const body = th.messages.map(({ role, text: x }) => ({ role, text: x }));
        if (withPhoto) Object.assign(body[body.length - 1], { image: withPhoto.b64, mime: withPhoto.mime });
        const r = await Y.api("/api/assistant/chat", { method: "POST", body: { messages: body, now: now.toISOString().slice(0, 16) } });
        const changed = r.changed || [];
        const reply = r.reply || (changed.length ? T("assistant.done_changes") : T("assistant.empty"));
        th.messages.push({ role: "assistant", text: reply, changed, cost: r.usage?.spent || 0 });
        if (changed.length) Y.haptic("ok");
      } catch (e) {
        const code = e.data?.error || e.message;
        const text = code === "no_key" ? T("assistant.need_key") : code === "rate_limit" ? T("assistant.rate")
          : /HTTP 404|not found|does not exist|unsupported/i.test(code) ? T("ai.err_model") : /HTTP (400|401|403)/.test(code) && /key|auth|API_KEY/i.test(code) ? T("ai.err_key")
          : /HTTP 429|quota/i.test(code) ? T("ai.err_quota") : T("common.error") + ": " + code;
        th.messages.push({ role: "assistant", text });
      }
      busy = false; await save(th);
      list.sort((a, b) => (a.id === th.id ? -1 : b.id === th.id ? 1 : 0));
      Y.refresh();
    };
    let asked = null;                                   // a question typed in the home widget
    try { asked = sessionStorage.getItem("yanos-ask"); sessionStorage.removeItem("yanos-ask"); } catch (e) {}
    if (asked && hasKey) setTimeout(() => send(asked), 0);
    root.querySelector("[data-send]").onsubmit = (e) => { e.preventDefault(); const v = ta.value.trim(); ta.value = ""; send(v); };
    root.onclick = async (e) => {
      const idea = e.target.closest("[data-idea]");
      if (idea) return send(idea.dataset.idea);
      const q = e.target.closest("[data-quick]");
      if (q) { if (q.hasAttribute("data-edit")) { ta.value = q.dataset.quick; ta.focus(); grow(); return; } return send(q.dataset.quick); }
      if (e.target.closest("[data-quickmenu]")) {
        const k = await Y.actionSheet(T("assistant.quick"), QUICK.filter(([, , app]) => !app || Y.has(app)).map(([l, p, , edit]) => ({ key: (edit ? "e:" : "s:") + T(p), label: T(l), icon: K.G.sparkle })));
        if (k?.startsWith("e:")) { ta.value = k.slice(2); ta.focus(); grow(); } else if (k) send(k.slice(2));
        return;
      }
      if (e.target.closest("[data-attach]")) return root.querySelector("[data-photo]").click();
      if (e.target.closest("[data-unphoto]")) { photo = null; return Y.refresh(); }
      const cp = e.target.closest("[data-copy]");
      if (cp) { try { await navigator.clipboard.writeText(thread().messages[Number(cp.dataset.copy)].text); Y.snackbar(T("ai.copied")); } catch (err) { Y.snackbar(T("common.error")); } return; }
      if (e.target.closest("[data-retry]") && !busy) {      // drop the last answer and ask the same question again
        const th = thread();
        while (th.messages.length && th.messages[th.messages.length - 1].role === "assistant") th.messages.pop();
        const last = th.messages.pop(); if (last) return send(last.text);
        return;
      }
      if (e.target.closest("[data-new]")) {
        const empty = list.find((x) => !x.messages.length);
        if (empty) cur = empty.id;
        else { const id = "t" + Date.now().toString(36); list.unshift({ id, messages: [], title: "" }); cur = id; }
        try { localStorage.setItem("yanos-assist-thread", cur); } catch (err) {}
        photo = null; return Y.refresh();
      }
      if (e.target.closest("[data-threads]")) return threadsSheet();
      if (e.target.closest("[data-keys]")) return Y.go("#/a/ai");
      if (e.target.closest("[data-intro]")) return Y.sheet(`${intro()}<div class="buttons"><button class="btn flat" data-close>${esc(T("home.done"))}</button></div>`,
        { onOpen: (b, close) => b.addEventListener("click", (ev) => { if (ev.target.closest("[data-close]")) close(); }) });
    };
  }

  /** All chats: open one, rename, delete. */
  async function threadsSheet() {
    const shown = list.filter((t) => t.messages.length || t.id === cur);
    const k = await Y.sheet(`<h3>${esc(T("assistant.chats"))}</h3><div class="sheet-list">${shown.map((t) => `<div class="row tappable ${t.id === cur ? "me-row" : ""}" data-th="${esc(t.id)}">
        <div class="body"><div class="name">${esc(titleOf(t))}</div><div class="sub">${esc(T("assistant.n_msgs", { n: t.messages.length }))}${t.at ? " · " + esc(new Date(t.at).toLocaleDateString(Y.state.me.lang, { day: "numeric", month: "short" })) : ""}</div></div>
        ${Y.iconBtn("edit", `data-ren="${esc(t.id)}"`)}${Y.iconBtn("del", `data-delth="${esc(t.id)}"`)}</div>`).join("")}</div>
      <div class="buttons"><button class="btn" data-v="new">${esc(T("assistant.new_chat"))}</button></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => {
      const r = e.target.closest("[data-ren]"), d = e.target.closest("[data-delth]"), o = e.target.closest("[data-th]"), n = e.target.closest("[data-v]");
      if (r) return close("ren:" + r.dataset.ren);
      if (d) return close("del:" + d.dataset.delth);
      if (o) return close("open:" + o.dataset.th);
      if (n) return close("new");
    }) });
    if (!k) return;
    const [act, id] = k.split(/:(.+)/);
    const t = list.find((x) => x.id === id);
    if (act === "open") cur = id;
    if (act === "new") { const nid = "t" + Date.now().toString(36); list.unshift({ id: nid, messages: [], title: "" }); cur = nid; }
    if (act === "ren" && t) { const v = await Y.form(T("assistant.rename"), [{ key: "title", label: T("assistant.rename"), required: true }], { title: titleOf(t) }); if (v) { t.title = String(v.title).slice(0, 60); await save(t); } }
    if (act === "del" && t && await Y.confirmDialog(T("assistant.delete_chat"), titleOf(t), T("common.delete"), true)) {
      await threads.del(t.id).catch(() => {}); list = list.filter((x) => x.id !== t.id);
      if (!list.length) list = [{ id: "main", messages: [], title: "" }];
      if (cur === t.id) cur = list[0].id;
    }
    try { localStorage.setItem("yanos-assist-thread", cur); } catch (err) {}
    Y.refresh();
  }
  Y.apps.assistant = { render };
})();
