// Books: a shelf with covers and a reader. EPUB, FB2, PDF (text), TXT and HTML are converted on the server once
// (core/books.py); the reader turns pages (tap the edges or swipe) or scrolls, remembers where you stopped, keeps
// bookmarks and lets you choose font, size, spacing, margins and a light / sepia / dark / black theme.
// Data: docs books/shelf (one per book, written by the server and the app), books/settings "main".
// Routes: #/a/books · #/a/books/read/<id>
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const shelfDb = Y.docs("books", "shelf"), setDb = Y.docs("books", "settings"), colDb = Y.docs("books", "collections");
  let coll = "";                                  // a chosen collection (series, a shelf of your own)
  const enc = encodeURIComponent;
  const DEF = { size: 19, font: "serif", lh: 1.6, margin: 22, theme: "auto", align: "justify", mode: "pages", dir: "ltr" };
  const FONTS = { serif: 'Georgia, "Noto Serif", "Times New Roman", serif', classic: '"Palatino Linotype", "Book Antiqua", Palatino, "Noto Serif", serif',
    sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', mono: 'ui-monospace, "SF Mono", Consolas, monospace' };
  let filter = "all", sort = "recent", query = "";
  const pendingColl = {};

  async function settings() {
    const s = (await setDb.list().catch(() => [])).find((x) => x.id === "main") || {};
    return { ...DEF, ...s };
  }
  const pct = (b) => Math.round(100 * (b.progress?.total || 0));
  const errText = (c) => T(`books.e_${c}`) !== `books.e_${c}` ? T(`books.e_${c}`) : T("books.e_failed");

  // ---- shelf ----
  async function render(root, ctx) {
    if (ctx.args[0] === "read" && ctx.args[1]) return reader(root, ctx, ctx.args[1]);
    const [all, cols] = await Promise.all([shelfDb.list(), colDb.list().catch(() => [])]);
    cols.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (coll && !cols.some((c) => c.id === coll)) coll = "";
    const busy = all.some((b) => b.status === "processing");
    for (const b of all) if (pendingColl[b.id] && !b.collection) { shelfDb.put(b.id, { ...strip(b), collection: pendingColl[b.id] }).catch(() => {}); b.collection = pendingColl[b.id]; delete pendingColl[b.id]; }
    if (busy) Y.every(async () => { if (document.querySelector(".scrim")) return; const now = await shelfDb.list(); if (!now.some((b) => b.status === "processing") || now.length !== all.length) Y.refresh(); }, 2500);
    const ready = all.filter((b) => b.status !== "error");
    const reading = ready.filter((b) => b.opened && !b.finished && b.status === "ready").sort((a, b) => (b.opened || 0) - (a.opened || 0));
    const sel = { all: () => true, reading: (b) => b.opened && !b.finished, done: (b) => b.finished, new: (b) => !b.opened }[filter];
    const q = query.toLowerCase();
    const byNum = (a, b) => (Number(a.num) || 9999) - (Number(b.num) || 9999) || String(a.title).localeCompare(String(b.title), undefined, { numeric: true });
    const list = all.filter((b) => sel(b) && (!coll || b.collection === coll) && (!q || `${b.title} ${b.author || ""}`.toLowerCase().includes(q))).sort(coll ? byNum : {
      recent: (a, b) => (b.added || 0) - (a.added || 0), opened: (a, b) => (b.opened || 0) - (a.opened || 0),
      title: (a, b) => String(a.title).localeCompare(String(b.title), undefined, { numeric: true }), author: (a, b) => String(a.author || "").localeCompare(String(b.author || "")),
      series: (a, b) => String(cols.find((c) => c.id === a.collection)?.name || "￿").localeCompare(String(cols.find((c) => c.id === b.collection)?.name || "￿")) || byNum(a, b) }[sort]);
    const card = (b) => `<button class="book ${b.status}" data-book="${esc(b.id)}">${Y.bookCover(b)}
        ${b.status === "processing" ? `<span class="book-state"><i class="spin"></i>${esc(T("books.processing"))}</span>` : ""}
        ${b.status === "error" ? `<span class="book-state bad">${esc(errText(b.error))}</span>` : ""}
        <span class="book-t">${b.num ? `<b class="book-num">${esc(b.num)}</b> ` : ""}${esc(b.title)}</span><span class="book-a">${esc(b.format === "comic" ? T("books.comic") : b.author || "")}</span>
        ${b.status === "ready" ? `<span class="meter"><i style="width:${b.finished ? 100 : pct(b)}%"></i></span><i class="book-more" data-more aria-label="more">${Y.svg("more")}</i>` : ""}</button>`;
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { actions: Y.iconBtn("add", 'data-add aria-label="add"') })}
      ${all.length ? `
      ${reading.length ? `<div class="section">${K.sectionHead(T("books.continue"))}
        <div class="book-now">${reading.slice(0, 6).map((b) => `<button class="book-cont" data-book="${esc(b.id)}">${Y.bookCover(b, "small")}
          <div class="body"><div class="name">${esc(b.title)}</div><div class="sub">${esc(b.author || "")}</div>
          <div class="meter"><i style="width:${pct(b)}%"></i></div><div class="sub">${esc(T("books.read_pct", { n: pct(b) }))}</div></div></button>`).join("")}</div></div>` : ""}
      <form class="searchbar" data-search><span>${Y.svg("search")}</span><input name="q" value="${esc(query)}" placeholder="${esc(T("books.search"))}" enterkeyhint="search"></form>
      <div class="chips">${["all", "reading", "new", "done"].map((f) => `<button class="chip-btn ${filter === f ? "on" : ""}" data-filter="${f}">${esc(T(`books.f_${f}`))}</button>`).join("")}
        <select class="chip-select" data-sort>${["recent", "opened", "title", "author", "series"].map((s) => `<option value="${s}" ${sort === s ? "selected" : ""}>${esc(T(`books.s_${s}`))}</option>`).join("")}</select></div>
      <div class="chips cols-chips"><button class="chip-btn ${coll ? "" : "on"}" data-coll="">${esc(T("books.all_shelves"))}</button>
        ${cols.map((c) => `<button class="chip-btn ${coll === c.id ? "on" : ""}" data-coll="${esc(c.id)}">${Y.svg("t_books")}${esc(c.name)} <span class="cnt">${all.filter((b) => b.collection === c.id).length}</span></button>`).join("")}
        <button class="chip-btn" data-newcoll>${Y.svg("add")}${esc(T("books.new_shelf"))}</button>
        ${coll ? `<button class="chip-btn" data-editcoll>${Y.svg("edit")}</button>` : ""}</div>
      <div class="shelf">${list.map(card).join("") || `<div class="empty">${esc(T("books.nothing"))}</div>`}</div>
      <div class="section-footer">${esc(T("books.n_books", { n: ready.length }))} · ${esc(T("books.formats"))}</div>`
      : `<div class="section">${K.emptyState({ icon: "t_books", title: T("books.empty_t"), text: T("books.empty") })}
          <div style="padding:0 16px 16px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn" data-add="device">${esc(T("books.add_device"))}</button>
          <button class="btn flat" data-add="drive">${esc(T("books.add_drive"))}</button></div></div>
        <div class="section-footer">${esc(T("books.formats"))}</div>`}
      <input type="file" data-file hidden multiple accept=".epub,.fb2,.zip,.cbz,.txt,.pdf,.html,.htm,application/epub+zip,application/pdf,application/zip,text/plain"></div>`;
    root.querySelector("[data-search]")?.addEventListener("submit", (e) => { e.preventDefault(); query = e.target.q.value.trim(); Y.refresh(); });
    root.onchange = async (e) => {
      if (e.target.matches("[data-sort]")) { sort = e.target.value; return Y.refresh(); }
      if (!e.target.matches("[data-file]")) return;
      for (const file of e.target.files) {
        try {
          if (file.size > 20 * 1024 * 1024) {              // a big book / manga volume goes up in parts with Drive+, then it is converted
            if (!Y.has("storage")) {
              if (await Y.confirmDialog(T("drive.need_plus_t"), T("books.need_plus", { name: file.name }), T("drive.see_plus"))) Y.go("#/store/storage");
              continue;
            }
            const f = await Y.uploadBig(file, { kind: "books" });
            const r = await Y.api("/api/books/import", { method: "POST", body: { file: f.id } });
            if (coll && r.id) pendingColl[r.id] = coll;
          } else {
            const r = await Y.upload(`/api/books/upload?name=${enc(file.name)}`, file);
            if (coll && r.id) pendingColl[r.id] = coll;
          }
        } catch (err) { Y.snackbar(T("common.error") + ": " + err.message, 6000); }
      }
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      Y.haptic("ok"); Y.refresh();
    };
    root.onclick = async (e) => {
      const f = e.target.closest("[data-filter]");
      if (f) { filter = f.dataset.filter; Y.haptic("select"); return Y.refresh(); }
      const c = e.target.closest("[data-coll]");
      if (c) { coll = c.dataset.coll; Y.haptic("select"); return Y.refresh(); }
      if (e.target.closest("[data-newcoll]")) {
        const v = await Y.form(T("books.new_shelf"), [{ key: "name", label: T("books.shelf_name"), required: true, placeholder: T("books.shelf_ph") }], {}, { ok: T("common.add") });
        if (v) { const n = await colDb.create({ name: v.name }); coll = n.id; Y.refresh(); }
        return;
      }
      if (e.target.closest("[data-editcoll]")) {
        const cur = cols.find((x) => x.id === coll);
        const v = await Y.form(T("books.shelf"), [{ key: "name", label: T("books.shelf_name"), required: true }], cur, { danger: T("common.delete") });
        if (v === "__delete__") {
          for (const b of all.filter((x) => x.collection === coll)) await shelfDb.put(b.id, { ...strip(b), collection: "" });
          await colDb.del(coll); coll = "";
        } else if (v) await colDb.put(coll, { name: v.name });
        return Y.refresh();
      }
      const add = e.target.closest("[data-add]");
      if (add) {
        const how = add.dataset.add || await Y.actionSheet(T("books.add"), [{ key: "device", label: T("books.add_device"), sub: T("books.formats"), icon: K.G.upload },
          { key: "drive", label: T("books.add_drive"), sub: T("books.add_drive_sub"), icon: K.G.t_drive }]);
        if (how === "device") root.querySelector("[data-file]").click();
        if (how === "drive") fromDrive();
        return;
      }
      const b = e.target.closest("[data-book]");
      if (!b) return;
      const book = all.find((x) => x.id === b.dataset.book);
      if (e.target.closest("[data-more]")) return bookMenu(book);
      if (book.status === "ready" && !e.target.closest(".book-state")) return Y.go(`#/a/books/read/${enc(book.id)}`);
      if (book.status === "error" || book.status === "processing") {
        if (await Y.confirmDialog(book.title, book.status === "error" ? errText(book.error) : T("books.processing_hint"), T("common.delete"), true)) {
          await Y.api(`/api/books/${enc(book.id)}`, { method: "DELETE" }); Y.refresh();
        }
      }
    };
  }

  async function fromDrive() {
    const files = (await Y.api("/api/files?kind=drive").catch(() => ({ items: [] }))).items.filter((f) => /\.(epub|fb2|zip|cbz|txt|pdf|html?)$/i.test(f.name));
    if (!files.length) return Y.snackbar(T("books.drive_none"), 5000);
    const id = await Y.sheet(`<h3>${esc(T("books.add_drive"))}</h3><div class="sheet-list">${files.map((f) => `<div class="row tappable with-icon" data-p="${esc(f.id)}">
        <span class="row-icon">${Y.svg("file")}</span><div class="body"><div class="name">${esc(f.name)}</div><div class="sub">${esc([f.folder, Y.fmtSize(f.size)].filter(Boolean).join(" · "))}</div></div></div>`).join("")}</div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { const r = e.target.closest("[data-p]"); if (r) close(r.dataset.p); }) });
    if (!id) return;
    await Y.api("/api/books/import", { method: "POST", body: { file: id } });
    Y.haptic("ok"); Y.refresh();
  }

  async function bookMenu(b) {
    if (!b) return;
    const k = await Y.actionSheet(b.title, [
      { key: "edit", label: T("books.edit"), icon: K.G.edit },
      { key: "shelf", label: T("books.to_shelf"), sub: b.collection ? T("books.in_shelf") : "", icon: K.G.t_books },
      { key: "done", label: b.finished ? T("books.mark_unread") : T("books.mark_done"), icon: K.G.check },
      ...(b.orig && Y.has("chat") ? [{ key: "share", label: T("books.share_chat"), sub: T("books.share_chat_sub"), icon: K.G.t_chat }] : []),
      ...(b.orig ? [{ key: "tg", label: T("books.share_tg"), sub: T("books.share_tg_sub"), icon: K.G.send }] : []),
      ...(b.orig && !Y.inTelegram ? [{ key: "orig", label: T("books.download"), sub: b.name || "", icon: K.G.download }] : []),
      { key: "del", label: T("common.delete"), icon: K.G.del, danger: true }]);
    if (k === "edit") {
      const v = await Y.form(T("books.edit"), [{ key: "title", label: T("books.title"), required: true }, { key: "author", label: T("books.author") },
        { key: "num", label: T("books.num"), type: "number", hint: T("books.num_hint") }], b);
      if (v) { await shelfDb.put(b.id, { ...strip(b), ...v }); Y.refresh(); }
    }
    if (k === "shelf") {
      const cols = await colDb.list().catch(() => []);
      const pick = await Y.actionSheet(T("books.to_shelf"), [...cols.map((c) => ({ key: c.id, label: c.name, icon: c.id === b.collection ? "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" : K.G.t_books })),
        { key: "__new", label: T("books.new_shelf"), icon: K.G.add }, ...(b.collection ? [{ key: "__none", label: T("books.no_shelf"), icon: K.G.close }] : [])]);
      if (!pick) return;
      let id = pick === "__none" ? "" : pick;
      if (pick === "__new") {
        const v = await Y.form(T("books.new_shelf"), [{ key: "name", label: T("books.shelf_name"), required: true, placeholder: T("books.shelf_ph") }], {}, { ok: T("common.add") });
        if (!v) return;
        id = (await colDb.create({ name: v.name })).id;
      }
      await shelfDb.put(b.id, { ...strip(b), collection: id }); Y.refresh();
    }
    if (k === "done") { await shelfDb.put(b.id, { ...strip(b), finished: !b.finished ? Math.floor(Date.now() / 1000) : 0 }); Y.refresh(); }
    if (k === "share") { await Y.loadApp("chat"); await Y.shareToChat(b.orig); }
    if (k === "tg") {
      const r = await Y.api(`/api/files/${enc(b.orig)}/send`, { method: "POST" }).catch(() => ({ ok: false }));
      Y.snackbar(r.ok ? T("books.sent_tg") : T("common.error"), 4000);
    }
    if (k === "orig") window.open(`/api/files/${enc(b.orig)}/content?download=1`, "_blank", "noopener");
    if (k === "del" && await Y.confirmDialog(T("common.delete"), T("books.delete_q", { title: b.title }), T("common.delete"), true)) {
      await Y.api(`/api/books/${enc(b.id)}`, { method: "DELETE" }); Y.refresh();
    }
  }
  const strip = (b) => { const { id, _created, _updated, ...rest } = b; return rest; };

  // ---- reader ----
  async function reader(root, ctx, id) {
    const book = (await shelfDb.list()).find((b) => b.id === id);
    if (!book || book.status !== "ready") return Y.go("#/a/books");
    const st = await settings();
    const chapters = book.chapters || [];
    const sizes = chapters.map((c) => c.n || 1), totalSize = sizes.reduce((s, n) => s + n, 0) || 1;
    const cache = new Map();
    const load = (n) => { if (!cache.has(n)) cache.set(n, Y.api(`/api/books/${enc(id)}/chapter/${n}`)); return cache.get(n); };
    let ch = Math.min(book.progress?.ch || 0, chapters.length - 1), page = 0, pages = 1, ui = true;   // the bar is visible first
    let startPos = book.progress?.pos || 0;
    document.documentElement.classList.add("reading");
    root.innerHTML = `<div class="reader rd-${esc(st.theme)}" data-reader>
      <div class="rd-top"><button class="icon-btn" data-nav="back" aria-label="back">${Y.svg("back")}</button>
        <div class="rd-title"><b>${esc(book.title)}</b><small data-chtitle></small></div>
        <button class="icon-btn" data-r="toc" aria-label="contents">${Y.svg("list")}</button>
        <button class="icon-btn" data-r="mark" aria-label="bookmark">${Y.svg("pin")}</button>
        <button class="icon-btn rd-aa" data-r="aa" aria-label="settings">Aa</button></div>
      <button class="rd-exit" data-nav="back" aria-label="back">${Y.svg("back")}</button>
      <div class="rd-view"><div class="rd-flow"></div></div>
      <div class="rd-hint" data-hint>${esc(T("books.tap_hint"))}</div>
      <div class="rd-foot"><span data-where></span><span data-pct></span></div></div>`;
    const R = root.querySelector("[data-reader]"), view = R.querySelector(".rd-view"), flow = R.querySelector(".rd-flow");
    flow.lang = book.lang || document.documentElement.lang;      // hyphenation follows the language of the book
    const apply = () => {
      const theme = st.theme === "auto" ? (document.documentElement.classList.contains("dark") ? "dark" : "light") : st.theme;
      R.className = `reader rd-${theme} ${st.mode === "scroll" ? "rd-scroll" : "rd-pages"} ${comic ? "rd-comic" : ""} ${ui ? "ui" : ""}`;
      R.style.setProperty("--rd-size", st.size + "px"); R.style.setProperty("--rd-lh", st.lh); R.style.setProperty("--rd-m", Math.max(st.margin, Math.round((window.innerWidth - 760) / 2)) + "px");   // short lines on wide screens
      R.style.setProperty("--rd-font", FONTS[st.font] || FONTS.serif); R.style.setProperty("--rd-align", st.align);
    };
    const comic = book.format === "comic";
    const W = () => view.clientWidth;
    const measure = () => { if (st.mode === "scroll") { pages = 1; return; } flow.style.transform = ""; pages = Math.max(1, Math.round(flow.scrollWidth / W())); };
    const pos = () => st.mode === "scroll" ? (view.scrollTop / Math.max(1, view.scrollHeight - view.clientHeight)) : pages > 1 ? page / (pages - 1) : 0;
    const total = () => (sizes.slice(0, ch).reduce((s, n) => s + n, 0) + pos() * sizes[ch]) / totalSize;
    const draw = () => {
      if (st.mode !== "scroll") flow.style.transform = `translateX(${-page * W()}px)`;
      // pages of the whole book: comics count real pages; for text the pages of this chapter at this size give the rest
      const before = sizes.slice(0, ch).reduce((s, n) => s + n, 0);
      const perPage = comic ? 1 : Math.max(1, sizes[ch] / Math.max(1, pages));
      const cur = comic ? before + page + 1 : Math.min(Math.round((before + pos() * sizes[ch]) / perPage) + 1, Math.round(totalSize / perPage));
      const all = comic ? totalSize : Math.max(cur, Math.round(totalSize / perPage));
      R.querySelector("[data-where]").textContent = st.mode === "scroll" && !comic ? `${T("books.chapter_n", { n: ch + 1, of: chapters.length })}` : T("books.page_of", { n: cur, of: (comic ? "" : "~") + all });
      R.querySelector("[data-pct]").textContent = Math.round(100 * total()) + "%";
      R.querySelector("[data-chtitle]").textContent = chapters[ch]?.t || "";
      save();
    };
    const save = Y.debounce(async () => {
      const done = ch === chapters.length - 1 && (st.mode === "scroll" ? pos() > 0.98 : page >= pages - 1);
      Object.assign(book, { progress: { ch, pos: pos(), total: total() }, opened: Math.floor(Date.now() / 1000), ...(done && !book.finished ? { finished: Math.floor(Date.now() / 1000) } : {}) });
      await shelfDb.put(id, strip(book)).catch(() => {});
    }, 1200);
    async function open(n, where = 0) {      // where: 0..1 position inside the chapter, or "end"
      ch = Math.max(0, Math.min(n, chapters.length - 1));
      let data;
      try { data = await load(ch); } catch (e) { flow.innerHTML = `<p>${esc(T("books.e_load"))}</p>`; return; }
      flow.innerHTML = `${data.html}`;
      flow.querySelectorAll("img").forEach((i) => i.addEventListener("load", () => { const p = pos(); measure(); page = Math.round(p * (pages - 1)); draw(); }, { once: true }));
      view.scrollTop = 0;
      measure();
      if (st.mode === "scroll") requestAnimationFrame(() => { view.scrollTop = where === "end" ? view.scrollHeight : where * (view.scrollHeight - view.clientHeight); draw(); });
      else { page = where === "end" ? pages - 1 : Math.round(where * (pages - 1)); draw(); }
      if (ch + 1 < chapters.length) load(ch + 1);
    }
    const next = () => { if (st.mode === "scroll") return; if (page < pages - 1) { page++; draw(); } else if (ch < chapters.length - 1) open(ch + 1, 0); else Y.snackbar(T("books.the_end")); };
    const prev = () => { if (st.mode === "scroll") return; if (page > 0) { page--; draw(); } else if (ch > 0) open(ch - 1, "end"); };
    const toggleUi = () => { ui = !ui; R.classList.toggle("ui", ui); };
    apply();
    await open(ch, startPos);
    const exit = () => Y.back();
    Y.pushBack(exit);                                    // Telegram: "Back" instead of "Close" while reading
    let firstTime = true;
    try { firstTime = !localStorage.getItem("yanos-rd-hint"); localStorage.setItem("yanos-rd-hint", "1"); } catch (e) {}
    const hint = R.querySelector("[data-hint]");
    if (firstTime) hint.classList.add("show");
    setTimeout(() => { hint.classList.remove("show"); if (ui) toggleUi(); }, firstTime ? 4500 : 2500);
    view.addEventListener("scroll", () => { if (st.mode === "scroll") draw(); }, { passive: true });
    let sx = null, sy = 0, st0 = 0;
    view.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; st0 = Date.now(); }, { passive: true });
    view.addEventListener("touchend", (e) => {
      if (sx === null || st.mode === "scroll") return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) && Date.now() - st0 < 800) { e.preventDefault(); (dx < 0) !== (st.dir === "rtl") ? next() : prev(); }
    });
    view.addEventListener("click", (e) => {
      if (e.target.closest("a")) { e.preventDefault(); return; }
      const x = e.clientX / window.innerWidth;
      if (st.mode === "scroll" || (x > 0.3 && x < 0.7)) return toggleUi();
      (x <= 0.3) !== (st.dir === "rtl") ? prev() : next();           // manga: right-to-left
    });
    const key = (e) => {
      if (e.target.closest("input,textarea,select")) return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); next(); }
      if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); prev(); }
    };
    const resize = Y.debounce(() => { const p = pos(); apply(); measure(); page = Math.round(p * (pages - 1)); draw(); }, 150);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    Y.onLeave = () => { Y.popBack(exit); document.removeEventListener("keydown", key); window.removeEventListener("resize", resize); document.documentElement.classList.remove("reading"); };

    R.querySelector(".rd-top").addEventListener("click", async (e) => {
      const a = e.target.closest("[data-r]")?.dataset.r;
      if (a === "toc") {
        const marks = book.bookmarks || [];
        const n = await Y.sheet(`<h3>${esc(T("books.contents"))}</h3>
          ${marks.length ? `<div class="small" style="margin:4px 0">${esc(T("books.bookmarks"))}</div><div class="sheet-list">${marks.map((m, i) => `<div class="row tappable with-icon" data-bm="${i}">
            <span class="row-icon">${Y.svg("pin")}</span><div class="body"><div class="name">${esc(chapters[m.ch]?.t || "")}</div><div class="sub">${esc(T("books.read_pct", { n: Math.round(100 * (m.total || 0)) }))}</div></div>
            <button class="icon-btn" data-unbm="${i}">${Y.svg("close")}</button></div>`).join("")}</div><div class="small" style="margin:10px 0 4px">${esc(T("books.chapters"))}</div>` : ""}
          <div class="sheet-list">${chapters.map((c, i) => `<div class="row tappable ${i === ch ? "on" : ""}" data-ch="${i}"><div class="body"><div class="name">${esc(c.t)}</div></div>
            <div class="value">${Math.round(100 * sizes.slice(0, i).reduce((s, x) => s + x, 0) / totalSize)}%</div></div>`).join("")}</div>`,
        { onOpen: (box, close) => {
          box.querySelector(".row.on")?.scrollIntoView({ block: "center" });
          box.addEventListener("click", (ev) => {
            const u = ev.target.closest("[data-unbm]");
            if (u) { ev.stopPropagation(); marks.splice(Number(u.dataset.unbm), 1); book.bookmarks = marks; shelfDb.put(id, strip(book)); u.closest(".row").remove(); return; }
            const bm = ev.target.closest("[data-bm]"); if (bm) return close({ bm: marks[Number(bm.dataset.bm)] });
            const r = ev.target.closest("[data-ch]"); if (r) close({ ch: Number(r.dataset.ch) });
          });
        } });
        if (n?.bm) open(n.bm.ch, n.bm.pos); else if (n) open(n.ch, 0);
        return;
      }
      if (a === "mark") {
        book.bookmarks = [...(book.bookmarks || []), { ch, pos: pos(), total: total(), at: Math.floor(Date.now() / 1000) }].slice(-100);
        await shelfDb.put(id, strip(book)); Y.haptic("ok"); Y.snackbar(T("books.marked")); return;
      }
      if (a === "aa") {
        const seg = (k, opts) => `<div class="field"><span>${esc(T(`books.o_${k}`))}</span><div class="segmented">${opts.map(([v, l]) => `<button class="${String(st[k]) === String(v) ? "on" : ""}" data-o="${k}" data-v="${v}">${esc(l)}</button>`).join("")}</div></div>`;
        await Y.sheet(`<h3>${esc(T("books.look"))}</h3>
          <div class="field"><span>${esc(T("books.o_size"))} <b data-sz>${st.size}</b></span><input type="range" min="13" max="32" step="1" value="${st.size}" data-range="size"></div>
          ${seg("font", [["serif", T("books.font_serif")], ["classic", T("books.font_classic")], ["sans", T("books.font_sans")], ["mono", T("books.font_mono")]])}
          ${seg("theme", [["auto", T("settings.auto")], ["light", T("books.th_light")], ["sepia", T("books.th_sepia")], ["dark", T("books.th_dark")], ["black", T("books.th_black")]])}
          ${seg("lh", [["1.35", "S"], ["1.6", "M"], ["1.85", "L"]])}
          ${seg("margin", [["12", "S"], ["22", "M"], ["36", "L"]])}
          ${seg("align", [["justify", T("books.al_justify")], ["left", T("books.al_left")]])}
          ${seg("mode", [["pages", T("books.m_pages")], ["scroll", T("books.m_scroll")]])}
          ${seg("dir", [["ltr", T("books.dir_ltr")], ["rtl", T("books.dir_rtl")]])}
          <div class="buttons"><button class="btn flat" data-v="close">${esc(T("home.done"))}</button></div>`,
        { onOpen: (box, close) => {
          const changed = () => { const p = pos(); apply(); measure(); if (st.mode === "scroll") { view.scrollTop = p * (view.scrollHeight - view.clientHeight); } else page = Math.round(p * (pages - 1)); draw(); saveSt(); };
          box.querySelector("[data-range]").oninput = (e) => { st.size = Number(e.target.value); box.querySelector("[data-sz]").textContent = st.size; changed(); };
          box.addEventListener("click", (e) => {
            const o = e.target.closest("[data-o]");
            if (o) { st[o.dataset.o] = ["lh", "margin"].includes(o.dataset.o) ? Number(o.dataset.v) : o.dataset.v;
              box.querySelectorAll(`[data-o="${o.dataset.o}"]`).forEach((x) => x.classList.toggle("on", x === o)); Y.haptic("select"); changed(); return; }
            if (e.target.closest('[data-v="close"]')) close(true);
          });
        } });
      }
    });
    const saveSt = Y.debounce(() => setDb.put("main", strip(st)).catch(() => {}), 800);
  }

  Y.apps.books = { render };
})();
