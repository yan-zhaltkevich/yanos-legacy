// Site Studio: your personal site from blocks. Computers: three panes — blocks / live preview (desktop, tablet,
// phone widths) / properties of the selected block or the design. Phones: the same as pages and sheets.
// Changes save themselves (debounced) and the preview follows; "Publish" puts the draft online.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const GLYPH = { hero: "person", about: "note", ad: "trend", features: "t_menu", stats: "trend", experience: "timer", skills: "sort", services: "t_store",
    pricing: "wallet", portfolio: "t_drive", gallery: "camera", testimonials: "t_chat", faq: "t_about", quote: "note", video: "play",
    cta: "send", links: "t_links", text: "note", blog: "t_notes", contacts: "t_chat", divider: "drag", yanos: "t_home", ai: "sparkle" };
  const ORDER = ["hero", "about", "features", "stats", "services", "pricing", "experience", "skills", "portfolio", "gallery",
    "testimonials", "faq", "quote", "video", "cta", "text", "links", "blog", "contacts", "divider", "yanos", "ai"];
  let S = null, lang = null, tab = "blocks", sel = null, device = "desktop", saving = 0, root = null, ctxRef = null;

  const bdata = (b, l = lang) => (b.data[l] ||= JSON.parse(JSON.stringify(b.data[S.draft.default_lang] || {})));
  const blockTitle = (b) => { const d = b.data[lang] || b.data[S.draft.default_lang] || {}; return d.title || d.name || d.text?.slice(0, 40) || T(`site.block.${b.type}`); };

  // ---- saving + live preview ----
  const preview = Y.debounce(async () => {
    const fr = root?.querySelector(".st-frame iframe");
    if (!fr) return;
    const html = await fetch("/api/site/render", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-yanos": "1" },
      body: JSON.stringify({ draft: S.draft, lang }) }).then((r) => r.text()).catch(() => "");
    const y = fr.contentWindow?.scrollY || 0;   // keep the reader's place while the page is rebuilt
    fr.onload = () => { try { fr.contentWindow.scrollTo(0, y); } catch (e) { /* not ready */ } };
    fr.srcdoc = html;
  }, 350);
  const persist = Y.debounce(async () => {
    saving++; mark();
    try { const r = await Y.api("/api/site/draft", { method: "PUT", body: S.draft }); S.site.dirty = true; void r; }
    catch (e) { Y.snackbar(T("common.error") + ": " + e.message); }
    saving--; mark();
  }, 600);
  const changed = () => { persist(); preview(); };
  function mark() {
    const b = root?.querySelector("[data-publish]");
    if (b) b.textContent = saving ? T("site.saving") : S.site.dirty ? T("site.publish") : T("site.published");
  }

  async function render(rootEl, ctx) {
    root = rootEl; ctxRef = ctx;
    S = await Y.api("/api/site");
    if (!S.site) return intro(ctx);
    lang = lang && S.draft.langs.includes(lang) ? lang : S.draft.default_lang;
    if (ctx.args[0] === "post") return postEditor(ctx, ctx.args[1]);
    if (!Y.wide() && ctx.args[0] === "block") return mobileBlock(ctx, ctx.args[1]);
    return Y.wide() ? studio(ctx) : mobile(ctx);
  }

  function statusBanner() {
    const st = S.site.status;
    return st === "approved" ? "" : `<div class="banner"><div class="body"><b>${esc(T(`site.status.${st}`))}</b>${esc(T(`site.status.${st}_hint`))}</div></div>`;
  }
  const tabsHtml = () => K.segmented("stab", [["blocks", T("site.tab.blocks")], ["design", T("site.tab.design")], ["seo", "SEO"], ["blog", T("site.tab.blog")], ["stats", T("site.tab.stats")]], tab);
  const langChips = () => S.draft.langs.length > 1 ? `<div class="chips">${S.draft.langs.map((l) => `<button class="chip-btn ${l === lang ? "on" : ""}" data-lang="${l}">${l.toUpperCase()}</button>`).join("")}</div>` : "";

  // ---- computer: three panes ----
  function studio(ctx) {
    root.innerHTML = `<div class="page studio">${Y.bar(ctx.title, { subtitle: S.site.url.replace("https://", "").replace(/\/$/, ""),
        actions: `<button class="btn secondary" data-open-site style="height:34px">${K.icon("open")}${esc(T("site.open_site"))}</button>
          <button class="btn" data-publish style="height:34px;margin-left:6px">${esc(S.site.dirty ? T("site.publish") : T("site.published"))}</button>` })}
      ${statusBanner()}
      <div class="st-grid">
        <aside class="st-left">${tabsHtml()}<div class="st-pane" data-left></div></aside>
        <main class="st-center"><div class="st-devices">${K.segmented("device", [["desktop", T("site.device.desktop")], ["tablet", T("site.device.tablet")], ["phone", T("site.device.phone")]], device)}
            ${langChips()}</div>
          <div class="st-frame ${device}"><iframe title="preview" sandbox="allow-same-origin allow-popups"></iframe></div></main>
        <aside class="st-right" data-right></aside>
      </div></div>`;
    drawLeft(); drawRight(); preview();
    root.onclick = onClick;
    root.oninput = onInput;
    root.onchange = onInput;
  }
  function drawLeft() {
    const box = root.querySelector("[data-left]");
    if (tab === "blocks") box.innerHTML = blocksList();
    else if (tab === "design") box.innerHTML = designPanel();
    else if (tab === "seo") box.innerHTML = seoPanel();
    else if (tab === "blog") box.innerHTML = blogPanel();
    else { box.innerHTML = `<div class="empty">…</div>`; statsPanel(box); }
    if (tab === "blocks") enableDrag(box);
  }
  function drawRight() {
    const box = root.querySelector("[data-right]");
    if (!box) return;
    const b = S.draft.blocks.find((x) => x.id === sel);
    box.innerHTML = b ? blockForm(b) : `<div class="section">${K.emptyState({ icon: "edit", title: T("site.pick_block"), text: T("site.pick_block_hint") })}</div>`;
  }

  // ---- phone: tabs as pages ----
  function mobile(ctx) {
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: S.site.url.replace("https://", "").replace(/\/$/, ""), actions: Y.iconBtn("eye", "data-preview aria-label=preview") })}
      ${statusBanner()}<div class="chips">${tabsHtml()}</div>${["blocks", "seo"].includes(tab) ? langChips() : ""}<div data-left></div>
      <div class="quick-add"><button class="btn block" data-publish style="height:44px">${esc(S.site.dirty ? T("site.publish") : T("site.published"))}</button></div></div>`;
    root.querySelector(".chips .segmented").style.flex = "1";
    drawLeft();
    root.onclick = onClick; root.oninput = onInput; root.onchange = onInput;
  }
  function mobileBlock(ctx, id) {
    const b = S.draft.blocks.find((x) => x.id === id);
    if (!b) return Y.go("#/a/site");
    sel = id;
    root.innerHTML = `<div class="page">${Y.bar(T(`site.block.${b.type}`), { back: true, subtitle: lang.toUpperCase(), actions: Y.iconBtn("eye", "data-preview aria-label=preview") })}
      ${langChips()}<div data-right>${blockForm(b)}</div></div>`;
    root.onclick = onClick; root.oninput = onInput; root.onchange = onInput;
  }

  // ---- panels ----
  function blocksList() {
    return `<div class="section st-blocks">${S.draft.blocks.map((b) => `<div class="row tappable with-icon ${b.hidden ? "done" : ""} ${b.id === sel ? "sel" : ""}" data-sel="${esc(b.id)}" data-drag="${esc(b.id)}">
        <span class="row-icon">${K.icon(GLYPH[b.type] || "note")}</span>
        <div class="body"><div class="name">${esc(blockTitle(b))}</div><div class="sub">${esc(T(`site.block.${b.type}`))}${b.hidden ? " · " + esc(T("site.hidden")) : ""}</div></div>
        <button class="icon-btn" data-hide="${esc(b.id)}" aria-label="hide">${K.icon(b.hidden ? "eye_off" : "eye")}</button>
        <span class="st-handle">${K.icon("drag")}</span></div>`).join("")}</div>
      <button class="btn secondary block" data-add style="margin:0 0 12px">${Y.svg("add")}${esc(T("site.add_block"))}</button>
      <div class="small" style="padding:0 4px 12px">${esc(T("site.blocks_hint2"))}</div>`;
  }
  function designPanel() {
    const th = S.draft.theme, d = S.draft;
    const sw = ["#2f6fed", "#1f9d55", "#e5484d", "#d98200", "#8e4ee0", "#0f9f8f", "#d6409f", "#121216"];
    return `<div class="section" style="padding:6px 0">
      <div class="field"><span>${esc(T("site.accent"))}</span><div class="swatches">${sw.map((c) => `<button class="swatch ${th.accent === c ? "on" : ""}" data-theme="accent" data-val="${c}" style="background:${c}"></button>`).join("")}
        <label class="swatch" style="background:${esc(th.accent)};display:grid;place-items:center;overflow:hidden"><input type="color" data-themein="accent" value="${esc(th.accent)}" style="opacity:0;width:100%;height:100%"></label></div></div>
      <div class="field"><span>${esc(T("site.mode"))}</span>${K.segmented("t_mode", ["auto", "light", "dark"].map((m) => [m, T(`site.mode.${m}`)]), th.mode)}</div>
      <div class="field"><span>${esc(T("site.look"))}</span>${K.segmented("t_look", [["cards", T("site.look.cards")], ["flat", T("site.look.flat")]], th.look)}</div>
      <div class="field"><span>${esc(T("site.width"))}</span>${K.segmented("t_width", ["narrow", "normal", "wide"].map((m) => [m, T(`site.width.${m}`)]), th.width)}</div>
      <div class="field"><span>${esc(T("site.radius"))}</span>${K.segmented("t_radius", [[0, "0"], [8, "8"], [16, "16"], [24, "24"]], th.radius)}</div>
      <div class="field"><span>${esc(T("site.hero_layout"))}</span>${K.segmented("t_hero", [["split", T("site.hero.split")], ["center", T("site.hero.center")]], th.hero)}</div>
      <label class="field"><span>${esc(T("site.font"))}</span><select data-themein="font">${["system", "grotesk", "rounded", "serif", "mono"].map((m) => `<option value="${m}" ${th.font === m ? "selected" : ""}>${esc(T(`site.font.${m}`))}</option>`).join("")}</select></label>
      <label class="field check"><input type="checkbox" data-themein="nav" ${th.nav ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("site.nav"))}</span></label>
    </div>
    <div class="section" style="padding:6px 0">${K.sectionHead(T("site.languages"))}
      ${Object.entries(Y.state.me.langs).map(([code, name]) => `<label class="field check"><input type="checkbox" data-l="${code}" ${d.langs.includes(code) ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(name)}</span></label>`).join("")}
      <label class="field"><span>${esc(T("site.default_lang"))}</span><select data-k="default_lang">${d.langs.map((l) => `<option value="${l}" ${d.default_lang === l ? "selected" : ""}>${l.toUpperCase()}</option>`).join("")}</select></label></div>`;
  }
  /** SEO checks shown as a list with what to do (the same rules the site follows). */
  function seoChecks() {
    const d = S.draft, i = d.integrations || {}, t = (d.seo.title[lang] || "").trim(), s = (d.seo.description[lang] || "").trim();
    return [[t.length >= 15 && t.length <= 60, "title"], [s.length >= 70 && s.length <= 160, "desc"], [!!i.og_image, "og"], [!!i.google_verify, "gsc"],
      [d.blocks.filter((b) => !b.hidden).length >= 4, "content"], [!i.noindex, "index"]];
  }
  function seoPanel() {
    const d = S.draft, i = d.integrations || {}, checks = seoChecks(), good = checks.filter(([ok]) => ok).length;
    const inp = (k, ph, help) => `<label class="field"><span>${esc(T(`site.int_${k}`))}</span><input data-int="${k}" value="${esc(i[k] || "")}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false">${help ? `<small class="hint">${esc(help)}</small>` : ""}</label>`;
    return `<div class="section seo-score">${K.sectionHead(T("site.seo_check"), `<span class="pill ${good === checks.length ? "ok" : ""}">${good} / ${checks.length}</span>`)}
        ${checks.map(([ok, k]) => `<div class="seo-row ${ok ? "ok" : ""}">${Y.svg(ok ? "check" : "t_about")}<span>${esc(T(`site.chk_${k}${ok ? "_ok" : ""}`))}</span></div>`).join("")}</div>
      <div class="section" style="padding:6px 0">
      <label class="field"><span>${esc(T("site.seo_title"))} <small>${(d.seo.title[lang] || "").length}/60</small></span><input data-seo="title" value="${esc(d.seo.title[lang] || "")}"></label>
      <label class="field"><span>${esc(T("site.seo_description"))} <small>${(d.seo.description[lang] || "").length}/160</small></span><textarea data-seo="description" rows="3">${esc(d.seo.description[lang] || "")}</textarea></label>
      <label class="field"><span>${esc(T("site.int_keywords"))}</span><input data-kw value="${esc((i.keywords || {})[lang] || "")}" placeholder="${esc(T("site.int_keywords_ph"))}"></label>
      <div style="padding:0 16px 10px"><button class="btn flat" data-aiseo>${Y.svg("sparkle")}${esc(T("site.ai_seo"))}</button></div></div>
      <div class="section">${K.sectionHead(T("site.og_t"))}<div class="small" style="padding:0 16px 8px">${esc(T("site.og_hint"))}</div>
        <div class="st-og">${i.og_image ? `<span>${esc(String(i.og_image).startsWith("media:") ? T("site.og_set") : i.og_image)}</span>` : ""}
          <button class="btn flat" data-img="@og" data-how="drive">${esc(T("site.from_drive"))}</button><button class="btn flat" data-img="@og" data-how="upload">${esc(T("site.upload"))}</button>
          ${i.og_image ? `<button class="btn flat" data-img="@og" data-how="clear">${esc(T("common.delete"))}</button>` : ""}</div></div>
      <div class="section">${K.sectionHead(T("site.int_t"))}<div class="small" style="padding:0 16px 8px">${esc(T("site.int_hint"))}</div>
        ${inp("google_verify", "abc123…", T("site.int_google_help"))}${inp("bing_verify", "0123ABCD…", "")}${inp("yandex_verify", "0a1b2c…", "")}
        ${inp("ga4", "G-XXXXXXXXXX", T("site.int_ga4_help"))}${inp("adsense", "ca-pub-0000000000000000", T("site.int_adsense_help"))}
        <label class="field check"><input type="checkbox" data-noindex ${i.noindex ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("site.int_noindex"))}</span></label>
        <div class="small" style="padding:0 16px 10px">${esc(T("site.int_privacy"))}</div>
        ${Y.row({ icon: "t_links", name: S.site.url + "sitemap.xml", sub: T("site.sitemap"), attrs: `data-ext="${esc(S.site.url)}sitemap.xml"` })}</div>
      <div class="section">${K.sectionHead(T("site.ai_title"))}
        <div class="small" style="padding:0 16px 8px">${esc(T("site.ai_explain"))}</div>
        <label class="field check"><input type="checkbox" data-aiinline ${d.ai_inline ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("site.ai_inline"))}</span></label>
        <div class="small" style="padding:0 16px 10px">${esc(T("site.ai_inline_warn"))}</div>
        ${Y.row({ icon: "t_links", name: S.site.url + "llms.txt", sub: T("site.llms"), attrs: `data-ext="${esc(S.site.url)}llms.txt"` })}</div>`;
  }
  /** The AI writes a search title and description in every language of the site from what the blocks say. */
  async function aiSeo() {
    const d = S.draft, text = d.blocks.filter((b) => !b.hidden).map((b) => JSON.stringify(b.data[d.default_lang] || Object.values(b.data)[0] || {})).join("\n").slice(0, 6000);
    Y.snackbar(T("site.ai_seo_wait"), 30000);
    try {
      const r = await Y.api("/api/ai/chat", { method: "POST", body: { json: true, system: "You write SEO meta tags for a personal website. Answer with one JSON object only.",
        messages: [{ role: "user", text: `Site content (JSON per block):\n${text}\n\nWrite for languages ${d.langs.join(", ")}: {"<lang>": {"title": "up to 60 characters", "description": "120-155 characters, concrete, no clickbait", "keywords": "5-8 comma separated"}}` }] } });
      const out = JSON.parse(String(r.text).replace(/^```[a-z]*\s*|\s*```$/g, ""));
      for (const lg of d.langs) {
        if (!out[lg]) continue;
        d.seo.title[lg] = String(out[lg].title || "").slice(0, 70); d.seo.description[lg] = String(out[lg].description || "").slice(0, 170);
        const i = d.integrations = { ...(d.integrations || {}) }; i.keywords = { ...(i.keywords || {}), [lg]: String(out[lg].keywords || "").slice(0, 200) };
      }
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      changed(); drawLeft(); Y.haptic("ok"); Y.snackbar(T("site.ai_seo_done"));
    } catch (e) { document.querySelectorAll(".snackbar").forEach((n) => n.remove()); Y.snackbar(e.data?.error === "no_key" ? T("assistant.need_key") : T("common.error") + ": " + (e.data?.error || e.message), 6000); }
  }
  function blogPanel() {
    const pick = (p, k) => (p[k] || {})[lang] || (p[k] || {})[S.draft.default_lang] || Object.values(p[k] || {}).find(Boolean) || "";
    return `<div class="section">${S.posts.map((p) => Y.row({ icon: "t_notes", name: pick(p, "title") || T("notes.untitled"),
        sub: (p.status === "published" ? T("site.post_published") : T("site.post_draft")) + " · /" + p.slug, attrs: `data-post="${esc(p.id)}"` })).join("")
      || K.emptyState({ icon: "t_notes", title: T("site.no_posts"), text: T("site.blog_hint") })}</div>
      <button class="btn secondary block" data-newpost>${Y.svg("add")}${esc(T("site.new_post"))}</button>`;
  }
  async function statsPanel(box) {
    const s = await Y.api("/api/site/stats?days=30");
    const total = s.days.reduce((a, d) => a + d.views, 0), visitors = s.days.reduce((a, d) => a + d.visitors, 0);
    box.innerHTML = `${K.statCards([{ k: T("site.views"), v: K.num(total) }, { k: T("site.visitors"), v: K.num(visitors) }], "cols2")}
      <div class="section">${K.sectionHead(T("site.last30"))}${s.days.length ? K.bars(s.days.map((d) => d.views), null) : `<div class="empty">${esc(T("site.no_data"))}</div>`}</div>
      <div class="section">${K.sectionHead(T("site.top_pages"))}${s.pages.map((p) => Y.row({ name: p.path, value: p.views })).join("") || Y.empty(T("site.no_data"))}</div>
      <div class="section">${K.sectionHead(T("site.referrers"))}${s.refs.map((r) => Y.row({ name: r.ref, value: r.visitors })).join("") || Y.empty(T("site.no_data"))}</div>
      <div class="small" style="padding:0 4px 12px">${esc(T("site.stats_hint"))}</div>`;
  }

  // ---- block properties ----
  function fieldHtml(f, value, path) {
    const label = `<span>${esc(T(`site.f.${f.key}`))}</span>`, attr = `data-path="${esc(path)}"`;
    if (f.kind === "textarea") return `<label class="field">${label}<textarea ${attr} rows="4">${esc(value || "")}</textarea></label>`;
    if (f.kind === "tags") return `<label class="field">${label}<input ${attr} value="${esc(value || "")}"><div class="hint">${esc(T("site.tags_hint"))}</div></label>`;
    if (f.kind === "image") {
      const src = String(value || "").startsWith("media:") ? `/api/files/${String(value).slice(6)}/content` : value;
      return `<div class="field">${label}<div class="st-img">${src ? `<img src="${esc(src)}" alt="">` : `<div class="st-img-empty">${K.icon("camera")}</div>`}
        <div class="st-img-btns"><button class="btn secondary" data-img="${esc(path)}" data-how="upload">${K.icon("upload")}${esc(T("site.upload"))}</button>
          <button class="btn secondary" data-img="${esc(path)}" data-how="drive">${K.icon("t_drive")}${esc(T("site.from_drive"))}</button>
          <button class="btn flat" data-img="${esc(path)}" data-how="link">${esc(T("site.link"))}</button>${value ? `<button class="btn flat danger" data-img="${esc(path)}" data-how="clear">${esc(T("common.delete"))}</button>` : ""}</div></div></div>`;
    }
    return `<label class="field">${label}<input ${attr} type="${f.kind === "url" ? "url" : "text"}" value="${esc(value || "")}" ${f.kind === "url" ? 'placeholder="https://"' : ""}></label>`;
  }
  function blockForm(b) {
    const schema = S.schema[b.type] || [], d = bdata(b), st = b.style || {};
    const fields = schema.map((f) => {
      if (f.kind !== "list") return fieldHtml(f, d[f.key], f.key);
      const items = d[f.key] ||= [];
      return `<div class="field"><span>${esc(T(`site.f.${f.key}`))} · ${items.length}</span>${items.map((it, i) => `<div class="st-item">
          ${f.fields.map((sf) => fieldHtml(sf, it[sf.key], `${f.key}.${i}.${sf.key}`)).join("")}
          <div class="st-item-bar">${Y.iconBtn("up", `data-imv="${f.key}:${i}:-1" aria-label=up`)}${Y.iconBtn("down", `data-imv="${f.key}:${i}:1" aria-label=down`)}
            <button class="btn flat danger" data-irm="${f.key}:${i}">${esc(T("common.delete"))}</button></div></div>`).join("")}
        <button class="btn secondary" data-iadd="${f.key}">${Y.svg("add")}${esc(T("site.add_item"))}</button></div>`;
    }).join("");
    return `<div class="section" style="padding:6px 0">${K.sectionHead(T(`site.block.${b.type}`), `<span class="small">${lang.toUpperCase()}</span>`)}
        ${b.type === "ai" ? `<div class="small" style="padding:0 16px 8px">${esc(T("site.ai_hint"))}</div>` : ""}
        ${fields || `<div class="empty">${esc(T("site.no_fields"))}</div>`}
        ${S.schema[b.type]?.some((f) => f.kind === "textarea") ? `<div class="small" style="padding:0 16px 10px">${esc(T("site.markup_hint"))}</div>` : ""}</div>
      ${["ai", "divider"].includes(b.type) ? "" : `<div class="section" style="padding:6px 0">${K.sectionHead(T("site.style"))}
        <div class="field"><span>${esc(T("site.bg"))}</span>${K.segmented("s_bg", ["auto", "card", "plain", "soft", "accent"].map((m) => [m, T(`site.bg.${m}`)]), st.bg || "auto")}</div>
        <div class="field"><span>${esc(T("site.align"))}</span>${K.segmented("s_align", [["left", T("site.align.left")], ["center", T("site.align.center")]], st.align || "left")}</div></div>`}
      <div class="actions"><button class="action" data-dup>${Y.svg("copy")}${esc(T("site.duplicate"))}</button>
        ${S.draft.langs.length > 1 ? `<button class="action" data-copylang>${K.icon("t_site")}${esc(T("site.copy_from"))}</button>` : ""}
        <button class="action danger" data-delblock>${Y.svg("del")}${esc(T("common.delete"))}</button></div>`;
  }
  function setPath(path, value) {
    if (path === "@og") { S.draft.integrations = { ...(S.draft.integrations || {}), og_image: value }; return; }
    const b = S.draft.blocks.find((x) => x.id === sel), d = bdata(b), p = path.split(".");
    if (p.length === 1) d[p[0]] = value; else d[p[0]][Number(p[1])][p[2]] = value;
  }
  const getPath = (path) => { if (path === "@og") return S.draft.integrations?.og_image || ""; const b = S.draft.blocks.find((x) => x.id === sel), d = bdata(b), p = path.split("."); return p.length === 1 ? d[p[0]] : d[p[0]][Number(p[1])][p[2]]; };

  async function pickImage(path, how) {
    if (how === "clear") { setPath(path, ""); changed(); return path === "@og" ? drawLeft() : drawRight(); }
    if (how === "link") {
      const v = await Y.form(T("site.link"), [{ key: "url", label: "URL", type: "url", placeholder: "https://" }], { url: String(getPath(path) || "").startsWith("media:") ? "" : getPath(path) });
      if (v) { setPath(path, v.url); changed(); path === "@og" ? drawLeft() : drawRight(); }
      return;
    }
    let fileId = null;
    if (how === "upload") {
      const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
      const f = await new Promise((res) => { inp.onchange = () => res(inp.files[0]); inp.click(); });
      if (!f) return;
      if (f.size > 20 * 1024 * 1024) { Y.snackbar(T("drive.too_big", { name: f.name })); return; }
      Y.snackbar(T("drive.uploading_n", { name: f.name, i: 1, n: 1 }), 30000);
      try { fileId = (await Y.upload(`/api/files?kind=drive&name=${encodeURIComponent(f.name)}&folder=${encodeURIComponent(T("site.folder"))}`, f)).id; }
      catch (e) { Y.snackbar(T("common.error") + ": " + e.message); return; }
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    } else {
      const { items } = await Y.api("/api/files?kind=drive");
      const imgs = items.filter((f) => (f.mime || "").startsWith("image/") || /\.(jpe?g|png|gif|webp)$/i.test(f.name));
      fileId = await Y.sheet(`<h3>${esc(T("site.from_drive"))}</h3>${imgs.length ? `<div class="st-pick">${imgs.map((f) =>
        `<button data-f="${esc(f.id)}"><img src="/api/files/${f.id}/thumb" alt="" loading="lazy"><span>${esc(f.name)}</span></button>`).join("")}</div>`
        : `<div class="empty">${esc(T("site.no_images"))}</div>`}`, { onOpen: (box, close) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) close(b.dataset.f); }) });
      if (!fileId) return;
    }
    try { const r = await Y.api("/api/site/media", { method: "POST", body: { file_id: fileId } }); setPath(path, r.value); changed(); path === "@og" ? drawLeft() : drawRight(); }
    catch (e) { Y.snackbar(T("common.error") + ": " + (e.data?.error || e.message)); }
  }

  async function addBlock() {
    const types = ORDER.filter((t) => S.schema[t] && (t !== "yanos" || S.owner_blocks.includes(t)));
    const t = await Y.sheet(`<h3>${esc(T("site.add_block"))}</h3><div class="st-types">${types.map((t) => `<button data-t="${t}">${K.icon(GLYPH[t] || "note")}
        <b>${esc(T(`site.block.${t}`))}</b><small>${esc(T(`site.bd.${t}`))}</small></button>`).join("")}</div>`,
      { onOpen: (box, close) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) close(b.dataset.t); }) });
    if (!t) return;
    const b = { id: "b" + Y.uid(), type: t, hidden: false, style: { bg: "auto", align: "left" }, data: { [lang]: { title: ["divider", "quote", "ai", "hero"].includes(t) ? "" : T(`site.block.${t}`) } } };
    const i = S.draft.blocks.findIndex((x) => x.id === sel);
    S.draft.blocks.splice(i >= 0 ? i + 1 : S.draft.blocks.length, 0, b);
    sel = b.id; changed();
    if (Y.wide()) { drawLeft(); drawRight(); } else Y.go(`#/a/site/block/${b.id}`);
  }

  /** Reorder blocks by dragging the handle (touch or mouse). */
  function enableDrag(box) {
    let drag = null;
    const start = (row, y) => { drag = { row, y0: y }; row.classList.add("st-dragging"); };
    const move = (y) => {
      if (!drag) return;
      const rows = [...box.querySelectorAll("[data-drag]")];
      const over = rows.find((r) => { const b = r.getBoundingClientRect(); return y > b.top && y < b.bottom; });
      if (over && over !== drag.row) {
        const a = rows.indexOf(drag.row), b = rows.indexOf(over);
        over.parentNode.insertBefore(drag.row, a < b ? over.nextSibling : over); Y.haptic("select");
      }
    };
    const end = () => {
      if (!drag) return;
      drag.row.classList.remove("st-dragging"); drag = null;
      const ids = [...box.querySelectorAll("[data-drag]")].map((r) => r.dataset.drag);
      const before = S.draft.blocks.map((b) => b.id).join();
      S.draft.blocks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      if (S.draft.blocks.map((b) => b.id).join() !== before) changed();
    };
    box.querySelectorAll(".st-handle").forEach((h) => {
      h.addEventListener("touchstart", (e) => { e.preventDefault(); start(h.closest("[data-drag]"), e.touches[0].clientY); }, { passive: false });
      h.addEventListener("mousedown", (e) => { e.preventDefault(); start(h.closest("[data-drag]"), e.clientY);
        const mm = (ev) => move(ev.clientY), mu = () => { document.removeEventListener("mousemove", mm); document.removeEventListener("mouseup", mu); end(); };
        document.addEventListener("mousemove", mm); document.addEventListener("mouseup", mu); });
    });
    box.addEventListener("touchmove", (e) => { if (drag) { e.preventDefault(); move(e.touches[0].clientY); } }, { passive: false });
    box.addEventListener("touchend", end);
  }

  // ---- events ----
  async function onClick(e) {
    const t = e.target;
    const seg = t.closest("[data-seg]");
    if (seg) {
      const k = seg.dataset.seg, v = seg.dataset.val;
      if (k === "stab") { tab = v; return Y.wide() ? (root.querySelectorAll("[data-seg=stab]").forEach((x) => x.classList.toggle("on", x === seg)), drawLeft()) : Y.refresh(); }
      if (k === "device") { device = v; root.querySelectorAll("[data-seg=device]").forEach((x) => x.classList.toggle("on", x === seg)); root.querySelector(".st-frame").className = `st-frame ${v}`; return; }
      if (k.startsWith("t_")) { S.draft.theme[k.slice(2)] = k === "t_radius" ? Number(v) : v; }
      if (k.startsWith("s_")) { const b = S.draft.blocks.find((x) => x.id === sel); b.style = { ...(b.style || {}), [k.slice(2)]: v }; }
      root.querySelectorAll(`[data-seg="${k}"]`).forEach((x) => x.classList.toggle("on", x === seg));
      return changed();
    }
    const th = t.closest("[data-theme]");
    if (th) { S.draft.theme[th.dataset.theme] = th.dataset.val; changed(); return drawLeft(); }
    const lg = t.closest("[data-lang]");
    if (lg) { lang = lg.dataset.lang; return Y.refresh(); }
    if (t.closest("[data-publish]")) {
      persist.flush?.();
      await Y.api("/api/site/draft", { method: "PUT", body: S.draft });
      const r = await Y.api("/api/site/publish", { method: "POST" });
      S.site.dirty = false; mark(); Y.haptic("ok"); Y.snackbar(r.live ? T("site.published_live") : T("site.published_wait")); return;
    }
    if (t.closest("[data-open-site]")) return Y.openLink(S.site.url);
    if (t.closest("[data-preview]")) return showPreview();
    const ext = t.closest("[data-ext]"); if (ext) return Y.openLink(ext.dataset.ext);
    const hide = t.closest("[data-hide]");
    if (hide) { const b = S.draft.blocks.find((x) => x.id === hide.dataset.hide); b.hidden = !b.hidden; changed(); return drawLeft(); }
    if (t.closest("[data-add]")) return addBlock();
    if (t.closest(".st-handle")) return;
    const s = t.closest("[data-sel]");
    if (s) { sel = s.dataset.sel; if (!Y.wide()) return Y.go(`#/a/site/block/${sel}`); root.querySelectorAll("[data-sel]").forEach((r) => r.classList.toggle("sel", r === s)); return drawRight(); }
    const img = t.closest("[data-img]"); if (img) return pickImage(img.dataset.img, img.dataset.how);
    if (t.closest("[data-aiseo]")) return aiSeo();
    const b = S.draft.blocks.find((x) => x.id === sel);
    const add = t.closest("[data-iadd]"); if (add) { bdata(b)[add.dataset.iadd].push({}); changed(); return drawRight(); }
    const rm = t.closest("[data-irm]"); if (rm) { const [k, i] = rm.dataset.irm.split(":"); bdata(b)[k].splice(Number(i), 1); changed(); return drawRight(); }
    const imv = t.closest("[data-imv]");
    if (imv) { const [k, i, d] = imv.dataset.imv.split(":"); const a = bdata(b)[k], x = Number(i), y = x + Number(d); if (y >= 0 && y < a.length) [a[x], a[y]] = [a[y], a[x]]; changed(); return drawRight(); }
    if (t.closest("[data-dup]")) {
      const c = JSON.parse(JSON.stringify(b)); c.id = "b" + Y.uid();
      S.draft.blocks.splice(S.draft.blocks.indexOf(b) + 1, 0, c); sel = c.id; changed();
      return Y.wide() ? (drawLeft(), drawRight()) : Y.go(`#/a/site/block/${c.id}`);
    }
    if (t.closest("[data-copylang]")) {
      const others = S.draft.langs.filter((l) => l !== lang && b.data[l]);
      if (!others.length) return;
      const v = await Y.form(T("site.copy_from"), [{ key: "from", label: T("site.language"), type: "select", options: others.map((l) => [l, l.toUpperCase()]) }]);
      if (v) { b.data[lang] = JSON.parse(JSON.stringify(b.data[v.from])); changed(); drawRight(); }
      return;
    }
    if (t.closest("[data-delblock]") && await Y.confirmDialog(T("site.delete_block"), T(`site.block.${b.type}`), T("common.delete"), true)) {
      S.draft.blocks = S.draft.blocks.filter((x) => x !== b); sel = null; changed();
      return Y.wide() ? (drawLeft(), drawRight()) : Y.back();
    }
    const p = t.closest("[data-post]"); if (p) return Y.go(`#/a/site/post/${p.dataset.post}`);
    if (t.closest("[data-newpost]")) return Y.go("#/a/site/post/new");
  }
  function onInput(e) {
    const t = e.target;
    if (t.dataset.path) { setPath(t.dataset.path, t.value); changed(); if (Y.wide()) { const r = root.querySelector(`[data-sel="${sel}"] .name`); const b = S.draft.blocks.find((x) => x.id === sel); if (r && b) r.textContent = blockTitle(b); } return; }
    if (t.dataset.themein) { S.draft.theme[t.dataset.themein] = t.type === "checkbox" ? t.checked : t.value; return changed(); }
    if (t.dataset.seo) { S.draft.seo[t.dataset.seo][lang] = t.value; return changed(); }
    if (t.hasAttribute?.("data-aiinline")) { S.draft.ai_inline = t.checked; return changed(); }
    if (t.dataset.int) { S.draft.integrations = { ...(S.draft.integrations || {}), [t.dataset.int]: t.value.trim() }; return changed(); }
    if (t.hasAttribute?.("data-kw")) { const i = S.draft.integrations = { ...(S.draft.integrations || {}) }; i.keywords = { ...(i.keywords || {}), [lang]: t.value }; return changed(); }
    if (t.hasAttribute?.("data-noindex")) { S.draft.integrations = { ...(S.draft.integrations || {}), noindex: t.checked }; changed(); return drawLeft(); }
    if (e.type !== "change") return;
    if (t.dataset.k === "default_lang") { S.draft.default_lang = t.value; return changed(); }
    if (t.dataset.l) {
      const d = S.draft, l = t.dataset.l;
      d.langs = t.checked ? [...new Set([...d.langs, l])] : d.langs.filter((x) => x !== l);
      if (!d.langs.length) d.langs = [l];
      if (!d.langs.includes(d.default_lang)) d.default_lang = d.langs[0];
      changed(); drawLeft();
    }
  }

  async function showPreview() {
    await Y.api("/api/site/draft", { method: "PUT", body: S.draft });
    const v = document.createElement("div");
    v.className = "viewer";
    v.innerHTML = `<div class="viewer-top"><div class="name">${esc(T("site.preview"))} · ${lang.toUpperCase()}</div>
      <button class="icon-btn" data-x aria-label="close">${K.icon("close")}</button></div><div class="viewer-body" style="padding:0"><iframe style="border-radius:0" sandbox="allow-same-origin allow-popups"></iframe></div>`;
    document.body.appendChild(v);
    v.querySelector("iframe").src = `/site-preview?lang=${lang}`;
    v.querySelector("[data-x]").onclick = () => v.remove();
  }

  function intro(ctx) {
    const me = Y.state.me;
    const named = me.real_first && me.real_last;
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      <div class="section">${K.emptyState({ icon: "t_site", title: T("site.intro_title"), text: T("site.intro_text"),
        action: named ? `<p><b>${esc(me.suggested_slug)}.${esc(me.domain)}</b></p><button class="btn" data-req>${esc(T("site.request"))}</button>`
          : `<p class="small">${esc(T("site.need_name"))}</p><a class="btn" href="#/profile">${esc(T("profile.title"))}</a>` })}</div></div>`;
    root.querySelector("[data-req]")?.addEventListener("click", async () => {
      try { await Y.api("/api/site/request", { method: "POST" }); Y.haptic("ok"); Y.refresh(); }
      catch (e) { Y.snackbar(T("common.error") + ": " + e.message); }
    });
  }

  function postEditor(ctx, id) {
    const p = S.posts.find((x) => x.id === id) || { title: {}, body: {}, cover: "", status: "draft" };
    p.title ||= {}; p.body ||= {};
    const draw = () => {
      root.innerHTML = `<div class="page">${Y.bar(T("site.post"), { back: true, subtitle: lang.toUpperCase(), actions: p.id ? Y.iconBtn("del", "data-del") : "" })}
        ${S.draft.langs.length > 1 ? `<div class="chips">${S.draft.langs.map((l) => `<button class="chip-btn ${l === lang ? "on" : ""}" data-plang="${l}">${l.toUpperCase()}</button>`).join("")}</div>` : ""}
        <div class="section" style="padding:6px 0">
          <label class="field"><span>${esc(T("site.post_title"))}</span><input data-pt value="${esc(p.title[lang] || "")}"></label>
          <label class="field"><span>${esc(T("site.post_body"))}</span><textarea data-pb rows="14">${esc(p.body[lang] || "")}</textarea><div class="hint">${esc(T("site.markup_hint"))}</div></label>
          <label class="field"><span>${esc(T("site.post_cover"))}</span><input data-pc type="url" placeholder="https://" value="${esc(String(p.cover || "").startsWith("media:") ? "" : p.cover || "")}"></label>
          <label class="field check"><input type="checkbox" data-pp ${p.status === "published" ? "checked" : ""}><span style="color:var(--text);font-size:15px;font-weight:400">${esc(T("site.post_publish"))}</span></label>
        </div><div class="quick-add"><button class="btn block" data-psave style="height:44px">${esc(T("common.save"))}</button></div></div>`;
    };
    const collect = () => {
      p.title[lang] = root.querySelector("[data-pt]").value; p.body[lang] = root.querySelector("[data-pb]").value;
      const c = root.querySelector("[data-pc]").value; if (c || !String(p.cover || "").startsWith("media:")) p.cover = c;
      p.status = root.querySelector("[data-pp]").checked ? "published" : "draft";
    };
    draw();
    root.oninput = null; root.onchange = null;
    root.onclick = async (e) => {
      const pl = e.target.closest("[data-plang]");
      if (pl) { collect(); lang = pl.dataset.plang; return draw(); }
      if (e.target.closest("[data-psave]")) {
        collect();
        const r = await Y.api("/api/site/posts", { method: "POST", body: { ...p, id: p.id } });
        p.id = r.id; Y.haptic("ok"); Y.snackbar(T("common.saved")); tab = "blog"; return Y.back();
      }
      if (e.target.closest("[data-del]") && await Y.confirmDialog(T("site.delete_post"), p.title[lang] || "", T("common.delete"), true)) {
        await Y.api(`/api/site/posts/${p.id}`, { method: "DELETE" }); tab = "blog"; Y.back();
      }
    };
  }
  Y.apps.site = { render };
})();
