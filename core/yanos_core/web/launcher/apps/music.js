// Music: your own tracks (kept in Telegram), playlists; playback is the shell's global player (YanPlayer).
(function () {
  const Y = window.Yan, { T, esc } = Y, P = window.YanPlayer;
  const playlists = Y.docs("music", "playlists");
  let q = "", playlist = "";

  async function render(root, ctx) {
    const [{ items }, pls] = await Promise.all([Y.api("/api/files?kind=music"), playlists.list()]);
    const pl = pls.find((x) => x.id === playlist);
    if (playlist && !pl) playlist = "";
    const inPl = pl ? (pl.tracks || []).map((id) => items.find((f) => f.id === id)).filter(Boolean) : items;
    const list = inPl.filter((f) => !q || `${P.title(f)} ${P.artist(f)}`.toLowerCase().includes(q.toLowerCase()));
    if (ctx.args[0] === "play" && ctx.args[1]) {           // opened from the Drive "Music" folder
      const i = items.findIndex((f) => f.id === ctx.args[1]);
      ctx.args = [];
      if (i >= 0) { P.setQueue(items, i); P.openFull(); }
    }
    const nowId = P.current()?.id;
    const mmss = (s) => s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "";
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: T("music.count", { n: items.length }),
        actions: Y.iconBtn("upload", 'data-up aria-label="upload"') })}
      <form class="searchbar" data-s><input name="q" value="${esc(q)}" placeholder="${esc(T("music.search"))}"></form>
      <div class="chips"><button class="chip-btn ${!playlist ? "on" : ""}" data-pl="">${esc(T("music.all"))}</button>
        ${pls.map((x) => `<button class="chip-btn ico ${x.id === playlist ? "on" : ""}" data-pl="${esc(x.id)}">${Y.svg("playlist")}${esc(x.name)}</button>`).join("")}
        <button class="chip-btn ico" data-newpl>${Y.svg("add")}${esc(T("music.playlist"))}</button>
        ${pl ? `<button class="chip-btn ico" data-editpl aria-label="edit">${Y.svg("edit")}</button>` : ""}</div>
      ${list.length ? (P.current() ? `<div class="listen on">
          <div class="avatar music-art" data-full>${P.art(P.current())}</div>
          <div class="body" data-full><div class="name">${esc(P.title(P.current()))}</div><div class="sub">${esc(T("player.now"))}</div></div>
          <button class="sbtn" data-full>${esc(T("music.open_player"))}</button><button class="icon-btn" data-off aria-label="off">${Y.svg("close")}</button></div>`
        : `<div class="listen"><button class="listen-main" data-all>${Y.svg("play")}<span>${esc(T("music.listen"))}<small>${esc(T("music.listen_hint", { n: list.length }))}</small></span></button>
          <button class="listen-alt" data-shuffle>${Y.svg("shuffle")}${esc(T("music.shuffle"))}</button></div>`) : ""}
      <div class="section">${list.map((f, i) => `<div class="row tappable with-avatar ${f.id === nowId ? "accent" : ""}" data-i="${i}">
          <div class="avatar music-art">${P.art(f)}</div><div class="body"><div class="name">${esc(P.title(f))}</div>
          <div class="sub">${esc([P.artist(f), mmss(f.meta?.duration), Y.fmtSize(f.size)].filter(Boolean).join(" · "))}</div></div>
          ${Y.iconBtn("more", `data-more="${esc(f.id)}"`)}</div>`).join("") || Y.empty(T("music.empty"))}</div>
      <input type="file" id="mus-up" accept="audio/*" hidden multiple></div>`;
    root.querySelector("[data-s]").onsubmit = (e) => { e.preventDefault(); q = e.target.q.value.trim(); render(root, ctx); };
    root.querySelector("#mus-up").onchange = async (e) => {
      const files = [...e.target.files];
      for (const [i, f] of files.entries()) {
        if (f.size > 20 * 1024 * 1024) { Y.snackbar(T("drive.too_big", { name: f.name })); continue; }
        Y.snackbar(T("drive.uploading_n", { name: f.name, i: i + 1, n: files.length }), 60000);
        try { await Y.upload(`/api/files?kind=music&name=${encodeURIComponent(f.name)}`, f); }
        catch (err) { Y.snackbar(T("common.error") + ": " + err.message); }
      }
      Y.snackbar(T("common.saved")); render(root, ctx);
    };
    Y.onLeave?.();   // a re-draw replaces the previous listener
    let had = !!P.current();
    const off = P.onChange(() => {
      const id = P.current()?.id;
      if (!!id !== had) { had = !!id; render(root, ctx); return; }   // the "listen" card switches between play and now-playing
      root.querySelectorAll("[data-i]").forEach((el) => el.classList.toggle("accent", list[Number(el.dataset.i)]?.id === id));
    });
    Y.onLeave = off;
    root.onclick = async (e) => {
      if (e.target.closest("[data-up]")) return root.querySelector("#mus-up").click();
      if (e.target.closest("[data-all]")) { P.setQueue(list, 0); return; }
      if (e.target.closest("[data-shuffle]")) return P.setQueue([...list].sort(() => Math.random() - 0.5), 0);
      if (e.target.closest("[data-full]")) return P.openFull();
      if (e.target.closest("[data-off]")) { P.stop(); return render(root, ctx); }
      const plb = e.target.closest("[data-pl]");
      if (plb) { playlist = plb.dataset.pl; return render(root, ctx); }
      if (e.target.closest("[data-newpl]")) {
        const v = await Y.form(T("music.new_playlist"), [{ key: "name", label: T("music.playlist_name"), required: true }]);
        if (v) { const n = await playlists.create({ name: v.name, tracks: [] }); playlist = n.id; render(root, ctx); }
        return;
      }
      if (e.target.closest("[data-editpl]")) {
        const v = await Y.form(T("music.playlist"), [{ key: "name", label: T("music.playlist_name"), required: true }], pl, { danger: T("common.delete") });
        if (v === "__delete__") { await playlists.del(pl.id); playlist = ""; } else if (v) await playlists.put(pl.id, { ...pl, name: v.name });
        return render(root, ctx);
      }
      const more = e.target.closest("[data-more]");
      if (more) {
        const f = items.find((x) => x.id === more.dataset.more);
        const v = await Y.form(P.title(f), [{ key: "title", label: T("music.title") }, { key: "performer", label: T("music.artist") },
          { key: "addto", label: T("music.add_to_playlist"), type: "select", options: [["", "—"], ...pls.map((x) => [x.id, x.name])] },
          ...(pl ? [{ key: "remove", label: T("music.remove_from", { name: pl.name }), type: "checkbox" }] : [])],
          { title: P.title(f), performer: P.artist(f) }, { danger: T("common.delete") });
        if (v === "__delete__") {
          if (await Y.confirmDialog(T("drive.delete_q"), f.name, T("common.delete"), true)) await Y.api(`/api/files/${f.id}`, { method: "DELETE" });
        } else if (v) {
          await Y.api(`/api/files/${f.id}`, { method: "PATCH", body: { meta: { ...f.meta, title: v.title, performer: v.performer } } });
          const target = pls.find((x) => x.id === v.addto);
          if (target && !(target.tracks || []).includes(f.id)) await playlists.put(target.id, { ...target, tracks: [...(target.tracks || []), f.id] });
          if (pl && v.remove) await playlists.put(pl.id, { ...pl, tracks: (pl.tracks || []).filter((id) => id !== f.id) });
        }
        return render(root, ctx);
      }
      const tr = e.target.closest("[data-i]");
      if (tr) { const i = Number(tr.dataset.i); if (list[i].id === P.current()?.id) P.openFull(); else P.setQueue(list, i); }
    };
  }
  Y.apps.music = { render };
})();
