// Storage+: files over 20 MB (up to 2 GB). They are cut into parts of 19 MB, each part is kept in Telegram, and the
// parts are joined again on the YanOS server when the file is opened. Big files live on Drive like any other.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;

  async function render(root, ctx) {
    const [drive, music] = await Promise.all([Y.api("/api/files?kind=drive").catch(() => ({ items: [] })),
      Y.has("music") ? Y.api("/api/files?kind=music").catch(() => ({ items: [] })) : Promise.resolve({ items: [] })]);
    const big = [...drive.items, ...music.items].filter((f) => f.meta?.parts).sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const total = big.reduce((s, f) => s + (f.size || 0), 0);
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { actions: Y.iconBtn("upload", 'data-up aria-label="upload"') })}
      <div class="plus-hero"><div class="plus-ico">${window.YanIcons.svg("storage")}</div><div><b>${esc(T("storage.active"))}</b><span>${esc(T("storage.active_sub"))}</span></div></div>
      ${K.statCards([{ k: T("storage.big_files"), v: String(big.length) }, { k: T("storage.big_size"), v: Y.fmtSize(total) }, { k: T("storage.limit"), v: "2 GB" }], "cols3")}
      <div class="section">${Y.row({ icon: "send", name: T("um.title"), sub: T("um.sub"), attrs: "data-um" })}</div>
      <div class="section">${K.sectionHead(T("storage.files"), `<button class="mini-btn" data-up>${Y.svg("upload")}${esc(T("storage.upload"))}</button>`)}
        ${big.map((f) => Y.row({ icon: "file", name: f.name, sub: `${Y.fmtSize(f.size)} · ${T("storage.parts_n", { n: f.meta.parts.length })}${f.folder ? " · " + f.folder : ""}`, attrs: `data-open="${esc(f.folder || "")}"` })).join("")
          || K.emptyState({ icon: "upload", title: T("storage.none"), text: T("storage.none_hint") })}</div>
      <div class="section">${K.sectionHead(T("storage.how_t"))}
        <div class="ai-can">${K.icon("upload")}<div><b>${esc(T("storage.how1_t"))}</b><span>${esc(T("storage.how1"))}</span></div></div>
        <div class="ai-can">${K.icon("lock")}<div><b>${esc(T("storage.how2_t"))}</b><span>${esc(T("storage.how2"))}</span></div></div>
        <div class="ai-can">${K.icon("download")}<div><b>${esc(T("storage.how3_t"))}</b><span>${esc(T("storage.how3"))}</span></div></div></div>
      ${Y.state.me.is_owner ? "" : `<div class="section">${Y.row({ icon: "star", name: T("storage.manage"), sub: T("storage.manage_sub"), attrs: 'data-go="#/store/storage"' })}</div>`}
      <input type="file" data-file hidden multiple></div>`;
    root.onchange = async (e) => {
      if (!e.target.matches("[data-file]")) return;
      const files = [...e.target.files];
      await Promise.all(files.map((f) => (f.size > 20 * 1024 * 1024 ? Y.uploadBig(f) : Y.upload(`/api/files?kind=drive&name=${encodeURIComponent(f.name)}`, f)).catch(() => null)));
      Y.haptic("ok"); Y.refresh();
    };
    root.onclick = (e) => {
      if (e.target.closest("[data-up]")) return root.querySelector("[data-file]").click();
      if (e.target.closest("[data-um]")) {
        return Y.api("/api/drive/upload-mode", { method: "POST", body: {} }).then((r) => {
          Y.snackbar(T("um.opened"), 5000);
          if (!Y.inTelegram) Y.openLink(`https://t.me/${r.bot}`);         // in Telegram the bot's message is already in the chat behind YanOS
        }).catch(() => Y.snackbar(T("common.error")));
      }
      const g = e.target.closest("[data-go]"); if (g) return Y.go(g.dataset.go);
      if (e.target.closest("[data-open]")) return Y.go("#/a/drive");
    };
  }
  Y.apps.storage = { render };
})();
