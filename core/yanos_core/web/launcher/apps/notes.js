// Notes: notebooks -> pages (like OneNote), a formatting toolbar over simple markup, autosave, search.
// On a wide screen (computer) a notebook shows its pages on the left and the open page on the right.
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const books = Y.docs("notes", "notebooks"), pages = Y.docs("notes", "pages");
  const COLORS = ["c0", "c1", "c2", "c3", "c4", "c5", "c6"];
  const G = {   // toolbar glyphs (24x24)
    h: "M5 4v3h5.5v12h3V7H19V4z",
    b: "M15.6 10.79c.97-.67 1.65-1.77 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.09 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42zM10 6.5h3c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5h-3v-3zm3.5 9H10v-3h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5z",
    i: "M10 4v3h2.21l-3.42 8H6v3h8v-3h-2.21l3.42-8H18V4z",
    li: "M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-8v2h14V5H7z",
    ck: "M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-9 14-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z",
    link: "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z",
    hr: "M3 11h18v2H3z",
    undo: "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z",
  };
  const gl = (k) => `<svg viewBox="0 0 24 24"><path d="${G[k]}"/></svg>`;
  const TOOLS = [["h", "line", "# "], ["b", "wrap", "**"], ["i", "wrap", "_"], ["li", "line", "- "], ["ck", "line", "- [ ] "], ["link", "insert", "https://"], ["hr", "insert", "\n---\n"]];

  async function render(root, ctx) {
    const [bookId, pageId] = ctx.args;
    if (bookId && Y.wide()) return split(root, ctx, bookId, pageId);
    if (pageId) return editor(root, ctx, bookId, pageId);
    if (bookId) return bookView(root, ctx, bookId);
    return home(root, ctx);
  }

  async function home(root, ctx, q = "") {
    const [bs, ps] = await Promise.all([books.list(), pages.list()]);
    const found = q ? ps.filter((p) => (p.title + " " + p.body).toLowerCase().includes(q.toLowerCase())) : [];
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      <form class="searchbar" data-s><input name="q" value="${esc(q)}" placeholder="${esc(T("notes.search"))}"></form>
      ${q ? `<div class="section"><div class="section-title">${esc(T("notes.found", { n: found.length }))}</div>
        ${found.map((p) => Y.row({ icon: "file", name: p.title || T("notes.untitled"), sub: (p.body || "").slice(0, 80), attrs: `data-open="${esc(p.notebook)}/${esc(p.id)}"` })).join("") || Y.empty(T("notes.nothing"))}</div>` : ""}
      <div class="section"><div class="section-title">${esc(T("notes.notebooks"))}</div>
        ${bs.sort((a, b) => a.name.localeCompare(b.name)).map((b) => `<div class="row tappable with-avatar" data-book="${esc(b.id)}">
          <div class="avatar nb ${COLORS[(b.color || 0) % 7]}">${gl("li")}</div><div class="body"><div class="name">${esc(b.name)}</div>
          <div class="sub">${esc(T("notes.pages_n", { n: ps.filter((p) => p.notebook === b.id).length }))}</div></div></div>`).join("") || Y.empty(T("notes.no_books"))}
      </div><button class="fab" data-new>${Y.svg("add")}</button></div>`;
    root.querySelector("[data-s]").onsubmit = (e) => { e.preventDefault(); home(root, ctx, e.target.q.value.trim()); };
    root.onclick = async (e) => {
      const b = e.target.closest("[data-book]");
      if (b) return Y.go(`#/a/notes/${b.dataset.book}`);
      const o = e.target.closest("[data-open]");
      if (o) return Y.go(`#/a/notes/${o.dataset.open}`);
      if (e.target.closest("[data-new]")) {
        const v = await Y.form(T("notes.new_book"), [{ key: "name", label: T("notes.book_name"), required: true }]);
        if (v) { const nb = await books.create({ name: v.name, color: bs.length % 7 }); Y.go(`#/a/notes/${nb.id}`); }
      }
    };
  }

  const pageRows = (list, active) => list.map((p) => Y.row({ icon: p.pinned ? "pin" : "file", name: p.title || T("notes.untitled"),
    sub: new Date(p._updated * 1000).toLocaleDateString(Y.state.me.lang) + " · " + (p.body || "").replace(/\n/g, " ").slice(0, 70),
    attrs: `data-page="${esc(p.id)}"`, cls: p.id === active ? "accent sel" : "" })).join("") || Y.empty(T("notes.no_pages"));
  const sorted = (ps, bookId) => ps.filter((p) => p.notebook === bookId).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b._updated - a._updated);

  async function bookActions(root, ctx, book, list, e) {
    const p = e.target.closest("[data-page]");
    if (p) { Y.go(`#/a/notes/${book.id}/${p.dataset.page}`); return true; }
    if (e.target.closest("[data-new]")) { const np = await pages.create({ notebook: book.id, title: "", body: "" }); Y.go(`#/a/notes/${book.id}/${np.id}`); return true; }
    if (e.target.closest("[data-rename]")) {
      const v = await Y.form(T("notes.book"), [{ key: "name", label: T("notes.book_name"), required: true }], book, { danger: T("common.delete") });
      if (v === "__delete__") {
        if (await Y.confirmDialog(T("notes.delete_book"), T("notes.delete_book_q"), T("common.delete"), true)) {
          for (const pg of list) await pages.del(pg.id);
          await books.del(book.id); Y.go("#/a/notes");
        }
      } else if (v) { await books.put(book.id, { ...book, name: v.name }); render(root, ctx); }
      return true;
    }
    return false;
  }

  async function bookView(root, ctx, bookId) {
    const [bs, ps] = await Promise.all([books.list(), pages.list()]);
    const book = bs.find((b) => b.id === bookId);
    if (!book) return Y.go("#/a/notes");
    const list = sorted(ps, bookId);
    root.innerHTML = `<div class="page">${Y.bar(book.name, { back: true, actions: Y.iconBtn("edit", "data-rename") })}
      <div class="section">${pageRows(list)}</div><button class="fab" data-new>${Y.svg("add")}</button></div>`;
    root.onclick = (e) => bookActions(root, ctx, book, list, e);
  }

  /** Wide screens: pages on the left, the editor on the right. */
  async function split(root, ctx, bookId, pageId) {
    const [bs, ps] = await Promise.all([books.list(), pages.list()]);
    const book = bs.find((b) => b.id === bookId);
    if (!book) return Y.go("#/a/notes");
    const list = sorted(ps, bookId);
    root.innerHTML = `<div class="page wide-page">${Y.bar(book.name, { back: true, actions: Y.iconBtn("edit", "data-rename") + Y.iconBtn("add", "data-new") })}
      <div class="split"><aside class="section">${pageRows(list, pageId)}</aside><main class="split-main"></main></div></div>`;
    const main = root.querySelector(".split-main");
    root.onclick = async (e) => { if (!e.target.closest(".split-main")) await bookActions(root, ctx, book, list, e); };
    const page = ps.find((p) => p.id === pageId);
    if (page) editorInto(main, page, bookId, (pg) => {   // keep the left list in sync while typing
      const r = root.querySelector(`[data-page="${pg.id}"] .name`); if (r) r.textContent = pg.title || T("notes.untitled");
    });
    else main.innerHTML = `<div class="section">${Y.empty(list.length ? T("notes.pick_page") : T("notes.no_pages"))}</div>`;
  }

  async function editor(root, ctx, bookId, pageId) {
    const ps = await pages.list();
    const page = ps.find((p) => p.id === pageId);
    if (!page) return Y.go(`#/a/notes/${bookId}`);
    root.innerHTML = `<div class="page"><div class="ed-host"></div></div>`;
    editorInto(root.querySelector(".ed-host"), page, bookId, null, true);
  }

  /** The page editor: title, toolbar (heading, bold, italic, list, checklist, link, rule), text or preview. */
  function editorInto(host, page, bookId, onChange, withBar = false) {
    let preview = false;
    const history = [];
    const save = Y.debounce(async () => {
      await pages.put(page.id, page);
      const s = host.querySelector(".ed-saved"); if (s) s.textContent = T("common.saved");
    }, 700);
    const draw = () => {
      const pageBtns = `<button data-pin class="ed-btn ${page.pinned ? "on" : ""}" aria-label="pin">${Y.svg("pin")}</button>
            <button data-preview class="ed-btn ${preview ? "on" : ""}" aria-label="preview">${Y.svg("eye")}</button>
            <button data-del class="ed-btn" aria-label="delete">${Y.svg("del")}</button>`;
      host.innerHTML = `${withBar ? Y.bar("", { back: true, actions: `<span class="ed-bar">${pageBtns}</span>` }) : ""}
        <div class="section editor">
          <div class="ed-tools">${preview ? `<span class="small" style="padding:8px">${esc(T("notes.preview"))}</span>` : TOOLS.map(([k]) => `<button data-tool="${k}" aria-label="${k}">${gl(k)}</button>`).join("") + `<button data-tool="undo" aria-label="undo">${gl("undo")}</button>`}
            ${withBar ? "" : `<span class="ed-space"></span>${pageBtns}`}</div>
          <input class="editor-title" value="${esc(page.title)}" placeholder="${esc(T("notes.untitled"))}">
          ${preview ? `<div class="preview">${Y.md(page.body)}</div>` :
            `<textarea class="editor-body" placeholder="${esc(T("notes.body_placeholder"))}">${esc(page.body)}</textarea>`}
          <div class="small ed-saved" style="padding:6px 21px 10px"></div></div>`;
      host.querySelector(".editor-title").oninput = (e) => { page.title = e.target.value; save(); onChange?.(page); };
      const body = host.querySelector(".editor-body");
      if (body) body.oninput = (e) => { page.body = e.target.value; save(); };
    };
    function apply(tool) {
      const ta = host.querySelector(".editor-body");
      if (!ta) return;
      if (tool === "undo") { if (history.length) { ta.value = history.pop(); page.body = ta.value; save(); } return; }
      history.push(ta.value); if (history.length > 50) history.shift();
      const [, mode, mark] = TOOLS.find((t) => t[0] === tool);
      const { selectionStart: a, selectionEnd: b, value: v } = ta;
      let nv, ca, cb;
      if (mode === "wrap") {
        const sel = v.slice(a, b) || T("notes.text");
        nv = v.slice(0, a) + mark + sel + mark + v.slice(b); ca = a + mark.length; cb = ca + sel.length;
      } else if (mode === "line") {
        const ls = v.lastIndexOf("\n", a - 1) + 1, le = v.indexOf("\n", b) < 0 ? v.length : v.indexOf("\n", b);
        const lines = v.slice(ls, le).split("\n");
        const on = lines.every((l) => l.startsWith(mark));
        const out = lines.map((l) => on ? l.slice(mark.length) : (tool === "h" ? l.replace(/^#+ /, "") : l.replace(/^- (\[[ x]\] )?/i, "")).replace(/^/, mark)).join("\n");
        nv = v.slice(0, ls) + out + v.slice(le); ca = ls; cb = ls + out.length;
      } else {
        nv = v.slice(0, a) + mark + v.slice(b); ca = cb = a + mark.length;
      }
      ta.value = nv; page.body = nv; save();
      ta.focus(); ta.setSelectionRange(ca, cb);
    }
    draw();
    host.onclick = async (e) => {
      const t = e.target.closest("[data-tool]");
      if (t) { e.preventDefault(); apply(t.dataset.tool); Y.haptic("light"); return; }
      const ck = e.target.closest(".md-check");
      if (ck) {   // tick a checklist line right in the preview
        const i = [...host.querySelectorAll(".md-check")].indexOf(ck);
        let n = -1;
        page.body = page.body.split("\n").map((l) => /^- \[( |x)\] /i.test(l) && ++n === i ? (/^- \[x\]/i.test(l) ? "- [ ] " : "- [x] ") + l.slice(6) : l).join("\n");
        save(); draw(); return;
      }
      if (e.target.closest("[data-preview]")) { preview = !preview; draw(); }
      if (e.target.closest("[data-pin]")) { page.pinned = !page.pinned; await pages.put(page.id, page); draw(); }
      if (e.target.closest("[data-del]") && await Y.confirmDialog(T("notes.delete_page"), T("notes.delete_page_q"), T("common.delete"), true)) {
        await pages.del(page.id); Y.go(`#/a/notes/${bookId}`);
      }
    };
    host.addEventListener("mousedown", (e) => { if (e.target.closest("[data-tool]")) e.preventDefault(); });   // keep the text selection
  }
  Y.apps.notes = { render };
})();
