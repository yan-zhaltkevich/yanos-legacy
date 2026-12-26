// AI keys: the user's own keys (encrypted on the server, never shown again). Adding a key checks it with the provider
// and lists the models it can use; the model of a key can be changed later. Plus a quick chat to try a key.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  let chat = [];
  const friendly = (err) => {
    const m = String(err.data?.error || err.message || "");
    if (/HTTP (400|401|403)/.test(m) && /key|auth|permission|API_KEY/i.test(m)) return T("ai.err_key");
    if (/HTTP 404|not found|does not exist|unsupported/i.test(m)) return T("ai.err_model");
    if (/HTTP 429|quota|rate/i.test(m)) return T("ai.err_quota");
    return T("common.error") + ": " + m.slice(0, 200);
  };

  async function pickModel(title, models, current) {
    if (!models.length) { Y.snackbar(T("ai.no_models")); return null; }
    return Y.sheet(`<h3>${esc(title)}</h3><div class="small" style="margin-bottom:8px">${esc(T("ai.models_hint"))}</div>
      <input class="input" data-q placeholder="${esc(T("ai.search_model"))}" style="margin-bottom:8px">
      <div class="sheet-list" data-list>${models.map((m, i) => `<div class="row tappable" data-m="${esc(m)}"><div class="body"><div class="name">${esc(m)}</div>
        ${i === 0 ? `<div class="sub">${esc(T("ai.recommended"))}</div>` : ""}</div>${m === current ? `<div class="value">${Y.svg("check")}</div>` : ""}</div>`).join("")}</div>`,
    { onOpen: (box, close) => {
      box.querySelector("[data-q]").oninput = (e) => {
        const q = e.target.value.toLowerCase();
        box.querySelectorAll("[data-m]").forEach((r) => { r.style.display = r.dataset.m.toLowerCase().includes(q) ? "" : "none"; });
      };
      box.addEventListener("click", (e) => { const r = e.target.closest("[data-m]"); if (r) close(r.dataset.m); });
    } });
  }

  async function addKey(providers, keys) {
    const prov = await Y.actionSheet(T("ai.add"), Object.entries(providers).map(([k, p]) => ({ key: k, label: p.title, sub: k === "gemini" ? T("ai.gemini_free") : "", icon: K.G.t_ai })));
    if (!prov) return;
    const p = providers[prov];
    const v = await Y.form(p.title, [{ key: "key", label: T("ai.key"), type: "password", required: true, hint: T("ai.key_hint", { url: p.key_url }) }], {}, { ok: T("ai.check_key") });
    if (!v) return;
    Y.snackbar(T("ai.checking"), 20000);
    let models;
    try { models = (await Y.api("/api/ai/models", { method: "POST", body: { provider: prov, key: v.key } })).models; }
    catch (err) { Y.snackbar(friendly(err), 7000); return; }
    document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    const model = await pickModel(T("ai.pick_model"), models, models[0]);
    if (!model) return;
    try {
      await Y.api("/api/ai/keys", { method: "POST", body: { provider: prov, key: v.key, model, name: keys.some((k) => k.name === p.title) ? `${p.title} ${keys.length + 1}` : p.title, default: !keys.length } });
      Y.haptic("ok"); Y.snackbar(T("ai.saved"));
    } catch (err) { Y.snackbar(friendly(err)); }
  }

  async function render(root, ctx) {
    if (ctx.args[0] === "chat") return chatView(root, ctx);
    const [{ keys }, { providers }] = await Promise.all([Y.api("/api/ai/keys"), Y.api("/api/ai/providers")]);
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      <div class="section">${K.sectionHead(T("ai.keys"))}
        ${keys.map((k) => Y.row({ av: `<div class="avatar c${k.provider.length % 7}">${Y.svg(k.is_default ? "star" : "lock")}</div>`, name: k.name,
          sub: `${providers[k.provider]?.title || k.provider} · ${k.model || T("ai.default_model")} · ${k.hint}`, attrs: `data-key="${esc(k.name)}"`,
          value: k.is_default ? `<span class="chip on">${esc(T("ai.default"))}</span>` : "" })).join("")
          || K.emptyState({ icon: "t_ai", title: T("ai.no_keys"), text: T("ai.no_keys_hint") })}
      </div>
      ${keys.length ? `<div class="section">${Y.row({ icon: "send", name: T("ai.try_chat"), sub: T("ai.try_chat_hint"), attrs: "data-chat" })}</div>` : ""}
      <div class="section ai-explain">${K.sectionHead(T("ai.what_t"))}
        <div class="ai-can">${K.icon("t_ai")}<div><b>${esc(T("ai.what_key_t"))}</b><span>${esc(T("ai.what_key"))}</span></div></div>
        <div class="ai-can">${K.icon("sparkle")}<div><b>${esc(T("ai.what_use_t"))}</b><span>${esc(T("ai.what_use"))}</span></div></div>
        <div class="ai-can">${K.icon("star")}<div><b>${esc(T("ai.what_free_t"))}</b><span>${esc(T("ai.what_free"))}</span></div></div>
        <div class="ai-can">${K.icon("lock")}<div><b>${esc(T("ai.what_safe_t"))}</b><span>${esc(T("ai.what_safe"))}</span></div></div>
        <button class="home-more" data-help>${esc(T("help.open_article"))}</button></div>
      <div class="section-footer">${esc(T("ai.footer"))}</div>
      <button class="fab" data-add>${Y.svg("add")}<span>${esc(T("ai.add_short"))}</span></button></div>`;
    root.onclick = async (e) => {
      if (e.target.closest("[data-chat]")) return Y.go("#/a/ai/chat");
      if (e.target.closest("[data-help]")) return Y.go("#/help/ai");
      if (e.target.closest("[data-add]")) { await addKey(providers, keys); return Y.refresh(); }
      const kEl = e.target.closest("[data-key]");
      if (!kEl) return;
      const k = keys.find((x) => x.name === kEl.dataset.key), enc = encodeURIComponent(k.name);
      const act = await Y.actionSheet(k.name, [{ key: "test", label: T("ai.test"), icon: K.G.send }, { key: "model", label: T("ai.change_model"), sub: k.model || T("ai.default_model"), icon: K.G.tune },
        ...(k.is_default ? [] : [{ key: "default", label: T("ai.make_default"), icon: K.G.star }]), { key: "delete", label: T("common.delete"), icon: K.G.del, danger: true }]);
      if (act === "test") {
        Y.snackbar(T("ai.testing"), 20000);
        try { const r = await Y.api(`/api/ai/keys/${enc}/test`, { method: "POST" }); Y.snackbar(T("ai.works", { answer: r.answer.slice(0, 80) }), 4000); }
        catch (err) { Y.snackbar(friendly(err), 7000); }
      }
      if (act === "model") {
        Y.snackbar(T("ai.checking"), 20000);
        try {
          const r = await Y.api(`/api/ai/keys/${enc}/models`);
          document.querySelectorAll(".snackbar").forEach((n) => n.remove());
          const m = await pickModel(T("ai.change_model"), r.models, r.current);
          if (m) { await Y.api(`/api/ai/keys/${enc}`, { method: "PUT", body: { model: m } }); Y.haptic("ok"); Y.snackbar(T("common.saved")); }
        } catch (err) { Y.snackbar(friendly(err), 7000); }
      }
      if (act === "default") await Y.api(`/api/ai/keys/${enc}/default`, { method: "POST" });
      if (act === "delete" && await Y.confirmDialog(T("ai.delete_q"), k.name, T("common.delete"), true)) await Y.api(`/api/ai/keys/${enc}`, { method: "DELETE" });
      Y.refresh();
    };
  }

  function chatView(root, ctx) {
    const draw = (busy) => {
      root.innerHTML = `<div class="page">${Y.bar(T("ai.try_chat"), { back: true, actions: Y.iconBtn("del", "data-clear") })}
        <div class="bubbles">${chat.map((m) => `<div class="bubble ${m.role === "user" ? "me" : ""}">${esc(m.text)}</div>`).join("")
          || `<div class="empty">${esc(T("ai.chat_empty"))}</div>`}${busy ? `<div class="bubble typing"><i></i><i></i><i></i></div>` : ""}</div>
        <form class="quick-add" data-send><input name="t" placeholder="${esc(T("ai.ask"))}" autocomplete="off" ${busy ? "disabled" : ""}><button>${Y.svg("send")}</button></form></div>`;
      root.querySelector("[data-send]").onsubmit = async (e) => {
        e.preventDefault();
        const text = e.target.t.value.trim();
        if (!text) return;
        chat.push({ role: "user", text }); draw(true); scrollTo(0, document.body.scrollHeight);
        try { const r = await Y.api("/api/ai/chat", { method: "POST", body: { messages: chat } }); chat.push({ role: "assistant", text: r.text }); }
        catch (err) { chat.push({ role: "assistant", text: friendly(err) }); }
        draw(false); scrollTo(0, document.body.scrollHeight);
      };
      root.querySelector("[data-clear]").onclick = () => { chat = []; draw(false); };
    };
    draw(false);
  }
  Y.apps.ai = { render };
})();
