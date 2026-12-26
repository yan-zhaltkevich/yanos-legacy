// Video: your videos from Drive in a library with a player that remembers where you stopped, and Clips — a vertical
// feed of your own short videos (the Drive folder "Clips"), in a new random order every time, swipe up for the next.
// The library is the Drive folder "Videos" with its own folders (a path on top, like on Drive). Over 20 MB needs Storage+.
// Routes: #/a/video · #/a/video/clips
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const isVideo = (f) => (f.mime || "").startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);
  const LIB = "Videos", CLIPS = "Clips";
  const pos = (id) => { try { return Number(localStorage.getItem("yanos-vpos-" + id)) || 0; } catch (e) { return 0; } };
  const savePos = (id, t) => { try { t > 5 ? localStorage.setItem("yanos-vpos-" + id, String(Math.floor(t))) : localStorage.removeItem("yanos-vpos-" + id); } catch (e) {} };

  async function videos() {
    const { items } = await Y.api("/api/files?kind=drive");
    return items.filter(isVideo).sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  }

  async function upload(files, dest) {
    let list = [...files].filter(isVideo);
    if (!list.length) return;
    if (dest === CLIPS) {                     // clips can be made lighter on this device before they go up
      const k = await Y.actionSheet(T("video.compress_q", { n: list.length }), [
        { key: "small", label: T("video.compress"), sub: T("video.compress_sub"), icon: K.G.tune },
        { key: "orig", label: T("upload.original"), sub: T("upload.original_sub"), icon: K.G.file }]);
      if (!k) return;
      if (k === "small") {
        const out = [];
        for (const [n, f] of list.entries()) {
          Y.snackbar(T("video.compressing", { i: n + 1, n: list.length, p: 0 }), 600000);
          out.push(await Y.compressVideo(f, { onProgress: (x) => { const s = document.querySelector(".snackbar"); if (s) s.firstChild.nodeValue = T("video.compressing", { i: n + 1, n: list.length, p: Math.round(100 * x) }); } }));
        }
        document.querySelectorAll(".snackbar").forEach((x) => x.remove());
        list = out;
      }
    }
    const big = list.filter((f) => f.size > 20 * 1024 * 1024);
    if (big.length && !Y.has("storage")) {
      if (await Y.confirmDialog(T("drive.need_plus_t"), T("drive.need_plus", { name: big[0].name }), T("drive.see_plus"))) Y.go("#/store/storage");
    }
    await Promise.all(list.map((f) => (f.size > 20 * 1024 * 1024 ? (Y.has("storage") ? Y.uploadBig(f, { folder: dest }) : null)
      : Y.upload(`/api/files?kind=drive&name=${encodeURIComponent(f.name)}&folder=${encodeURIComponent(dest)}`, f))?.catch?.(() => null)));
    Y.haptic("ok"); Y.refresh();
  }

  // ---- the library: only the Drive folder "Videos", with its own folders (Films, Screen recordings...) ----
  const foldersDb = Y.docs("video", "folders");                 // empty folders are kept as documents until a video goes in
  let path = "", sort = "new";
  try { sort = localStorage.getItem("yanos-video-sort") || "new"; } catch (e) {}
  const inTree = (f, top) => f.folder === top || String(f.folder || "").startsWith(top + "/");
  const rel = (f) => String(f.folder || "").slice(LIB.length + 1);       // "" for Videos itself, "Films/2024" deeper
  const cleanName = (x) => String(x || "").replace(/[\/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, 60);
  const SORTS = { new: (a, b) => (b.created_at || 0) - (a.created_at || 0), name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => (b.size || 0) - (a.size || 0) };

  async function render(root, ctx) {
    if (ctx.args[0] === "clips") return clips(root, ctx);
    const [all, docs] = await Promise.all([videos(), foldersDb.list().catch(() => [])]);
    const lib = all.filter((f) => inTree(f, LIB)), outside = all.filter((f) => !inTree(f, LIB) && !inTree(f, CLIPS));
    const paths = new Set(docs.map((d) => d.path));
    lib.forEach((f) => { const r = rel(f); if (r) r.split("/").forEach((_, i, a) => paths.add(a.slice(0, i + 1).join("/"))); });
    if (path && !paths.has(path)) path = "";
    const depth = path ? path.split("/").length + 1 : 1;
    const children = [...paths].filter((x) => x.split("/").length === depth && (!path || x.startsWith(path + "/"))).sort((a, b) => a.localeCompare(b));
    const here = lib.filter((f) => rel(f) === path).sort(SORTS[sort] || SORTS.new);
    const count = (p) => lib.filter((f) => rel(f) === p || rel(f).startsWith(p + "/")).length;
    const thumb = (f) => f.meta?.thumb ? `<img src="/api/files/${encodeURIComponent(f.id)}/cover" alt="" loading="lazy" decoding="async">` : `<span>${Y.svg("play")}</span>`;
    const crumbs = [["", T("video.f_lib")], ...(path ? path.split("/").map((p, i, a) => [a.slice(0, i + 1).join("/"), p]) : [])];
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { actions: Y.iconBtn("upload", 'data-up aria-label="upload"') })}
      <button class="clips-cta" data-clips><span>${Y.svg("play")}</span><div><b>${esc(T("video.clips"))}</b><small>${esc(T("video.clips_sub", { n: all.filter((f) => inTree(f, CLIPS)).length }))}</small></div>${Y.svg("right")}</button>
      ${outside.length && !path ? `<div class="banner"><div class="body"><b>${esc(T("video.outside_t", { n: outside.length }))}</b>${esc(T("video.outside"))}</div><button class="btn" data-adopt>${esc(T("video.adopt"))}</button></div>` : ""}
      <div class="ln-crumbs">${crumbs.map(([p, n], i) => `${i ? Y.svg("right") : ""}<button class="${p === path ? "here" : ""}" data-path="${esc(p)}">${Y.svg(i ? "folder" : "play")}${esc(n)}</button>`).join("")}</div>
      <div class="ln-folders">${children.map((p) => `<button class="ln-folder" data-path="${esc(p)}">${Y.svg("folder")}<b>${esc(p.split("/").pop())}</b><small>${esc(T("video.n_videos", { n: count(p) }))}</small></button>`).join("")}
        <button class="ln-folder add" data-newfolder>${Y.svg("add")}<b>${esc(T("video.new_folder"))}</b><small>${esc(T("video.new_folder_sub"))}</small></button></div>
      <div class="section">${K.sectionHead(path ? path.split("/").pop() : T("video.f_lib"), `${path ? Y.iconBtn("more", 'data-fmenu aria-label="folder"') : ""}<select class="chip-select" data-sort>${[["new", "video.s_new"], ["name", "video.s_name"], ["size", "video.s_size"]].map(([k, l]) => `<option value="${k}" ${sort === k ? "selected" : ""}>${esc(T(l))}</option>`).join("")}</select>`)}
      ${here.length ? `<div class="vgrid">${here.map((f) => `<button class="vcard" data-v="${esc(f.id)}"><i class="vmore" data-vmore="${esc(f.id)}" aria-label="more">${Y.svg("more")}</i><div class="vthumb">${thumb(f)}${f.meta?.parts ? `<i class="fz-plus ${Y.has("storage") ? "" : "locked"}">${Y.svg(Y.has("storage") ? "star" : "lock")}</i>` : ""}
          ${pos(f.id) ? `<i class="vprog"></i>` : ""}</div><div class="vname">${esc(f.name.replace(/\.[^.]+$/, ""))}</div><div class="vsub">${esc(Y.fmtSize(f.size))}</div></button>`).join("")}</div>`
        : `${K.emptyState({ icon: "play", title: T(children.length ? "video.folder_empty_t" : "video.empty_t"), text: T("video.empty") })}`}</div>
      <div class="section-footer">${esc(T("video.footer_lib"))}</div>
      <input type="file" data-file hidden multiple accept="video/*"></div>`;
    const dest = path ? `${LIB}/${path}` : LIB;
    let upTo = dest;
    root.onchange = (e) => {
      if (e.target.matches("[data-file]")) { upload(e.target.files, upTo); e.target.value = ""; }
      if (e.target.matches("[data-sort]")) { sort = e.target.value; try { localStorage.setItem("yanos-video-sort", sort); } catch (err) {} Y.refresh(); }
    };
    Y.dropFiles(root, (files) => upload(files, dest), T("video.drop"));
    root.onclick = async (e) => {
      if (e.target.closest("[data-up]")) {
        const k = await Y.actionSheet(T("video.upload_to"), [{ key: "here", label: path ? path.split("/").pop() : T("video.f_lib"), sub: T("video.lib_sub"), icon: K.G.folder },
          { key: CLIPS, label: T("video.clips"), sub: T("video.clips_hint"), icon: K.G.play }]);
        if (!k) return;
        upTo = k === CLIPS ? CLIPS : dest;
        return root.querySelector("[data-file]").click();
      }
      if (e.target.closest("[data-clips]")) return Y.go("#/a/video/clips");
      const pth = e.target.closest("[data-path]");
      if (pth) { path = pth.dataset.path; Y.haptic("select"); return Y.refresh(); }
      if (e.target.closest("[data-newfolder]")) {
        const v = await Y.form(T("video.new_folder"), [{ key: "name", label: T("video.folder_name"), required: true, placeholder: T("video.folder_ph") }], {}, { ok: T("common.create") });
        const n = cleanName(v?.name);
        if (n) { await foldersDb.create({ path: path ? `${path}/${n}` : n }); Y.refresh(); }
        return;
      }
      if (e.target.closest("[data-fmenu]")) return folderMenu(path, lib, docs);
      if (e.target.closest("[data-adopt]")) return adopt(outside);
      const more = e.target.closest("[data-vmore]");
      if (more) return videoMenu(all.find((x) => x.id === more.dataset.vmore), [...paths]);
      const v = e.target.closest("[data-v]");
      if (v) play(here, here.findIndex((x) => x.id === v.dataset.v));
    };
  }

  /** Videos lying elsewhere on Drive: move them into Videos (all, or the chosen ones). */
  async function adopt(outside) {
    const on = new Set(outside.map((f) => f.id));
    const ok = await Y.sheet(`<h3>${esc(T("video.adopt_t"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("video.adopt_hint"))}</div>
      <div class="sheet-list">${outside.map((f) => `<div class="row tappable" data-pk="${esc(f.id)}"><div class="body"><div class="name">${esc(f.name)}</div><div class="sub">${esc((f.folder || "/") + " · " + Y.fmtSize(f.size))}</div></div><div class="value">${Y.svg("check")}</div></div>`).join("")}</div>
      <div class="buttons"><button class="btn" data-v>${esc(T("video.adopt"))}</button></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => {
      const r = e.target.closest("[data-pk]");
      if (r) { const id = r.dataset.pk; on.has(id) ? on.delete(id) : on.add(id); r.querySelector(".value").innerHTML = on.has(id) ? Y.svg("check") : ""; return; }
      if (e.target.closest("[data-v]")) close(true);
    }) });
    if (!ok || !on.size) return;
    await Promise.all([...on].map((id) => Y.api(`/api/files/${encodeURIComponent(id)}`, { method: "PATCH", body: { folder: LIB } }).catch(() => null)));
    Y.haptic("ok"); Y.snackbar(T("video.adopted", { n: on.size })); Y.refresh();
  }

  async function folderMenu(p, lib, docs) {
    const name = p.split("/").pop();
    const k = await Y.actionSheet(name, [{ key: "rename", label: T("video.rename"), icon: K.G.edit },
      { key: "del", label: T("video.folder_del"), sub: T("video.folder_del_sub"), icon: K.G.del, danger: true }]);
    const parent = p.split("/").slice(0, -1).join("/");
    const inside = (x) => x === p || x.startsWith(p + "/");
    if (k === "rename") {
      const v = await Y.form(T("video.rename"), [{ key: "name", label: T("video.folder_name"), required: true }], { name });
      const n = cleanName(v?.name);
      if (!n || n === name) return;
      const np = parent ? `${parent}/${n}` : n;
      if (lib.some((f) => inside(rel(f)))) await Y.api("/api/folders/rename", { method: "POST", body: { old: `${LIB}/${p}`, new: `${LIB}/${np}` } });
      for (const d of docs.filter((d) => inside(d.path))) await foldersDb.put(d.id, { ...d, path: np + d.path.slice(p.length) });
      path = np; return Y.refresh();
    }
    if (k === "del" && await Y.confirmDialog(T("video.folder_del"), T("video.folder_del_sub"), T("common.delete"), true)) {
      const target = parent ? `${LIB}/${parent}` : LIB;
      await Promise.all(lib.filter((f) => inside(rel(f))).map((f) => Y.api(`/api/files/${encodeURIComponent(f.id)}`, { method: "PATCH", body: { folder: target } }).catch(() => null)));
      for (const d of docs.filter((d) => inside(d.path))) await foldersDb.del(d.id).catch(() => {});
      path = parent; Y.refresh();
    }
  }

  /** One video: move to a folder or to Clips, rename, send in a chat, delete. */
  async function videoMenu(f, paths = []) {
    if (!f) return;
    const k = await Y.actionSheet(f.name, [
      { key: "move", label: T("video.move"), sub: inTree(f, CLIPS) ? T("video.clips") : rel(f) || T("video.f_lib"), icon: K.G.folder },
      { key: "rename", label: T("video.rename"), icon: K.G.edit },
      ...(Y.has("chat") && !f.meta?.parts ? [{ key: "chat", label: T("books.share_chat"), icon: K.G.t_chat }] : []),
      { key: "del", label: T("common.delete"), icon: K.G.del, danger: true }]);
    if (k === "move") {
      const to = await Y.actionSheet(T("video.move"), [{ key: LIB, label: T("video.f_lib"), icon: K.G.folder }, ...paths.sort().map((p) => ({ key: `${LIB}/${p}`, label: p.replace(/\//g, " › "), icon: K.G.folder })),
        { key: CLIPS, label: T("video.clips"), sub: T("video.clips_hint"), icon: K.G.play }]);
      if (to && to !== f.folder) { await Y.api(`/api/files/${encodeURIComponent(f.id)}`, { method: "PATCH", body: { folder: to } }); Y.snackbar(T("drive.moved", { name: to === CLIPS ? T("video.clips") : to.slice(LIB.length + 1) || T("video.f_lib") })); }
    }
    if (k === "rename") {
      const v = await Y.form(T("video.rename"), [{ key: "name", label: T("drive.name"), required: true }], { name: f.name });
      if (v) await Y.api(`/api/files/${encodeURIComponent(f.id)}`, { method: "PATCH", body: { name: v.name } });
    }
    if (k === "chat") { await Y.loadApp("chat"); await Y.shareToChat(f.id); }
    if (k === "del" && await Y.confirmDialog(T("common.delete"), f.name, T("common.delete"), true)) await Y.api(`/api/files/${encodeURIComponent(f.id)}`, { method: "DELETE" });
    if (k) Y.refresh();
  }

  /** Full-screen player: resumes where you stopped, next / previous, Telegram "Back" closes it. */
  function play(list, i) {
    const f = list[i];
    if (!f) return;
    if (f.meta?.parts && !Y.has("storage")) { Y.snackbar(T("drive.plus_locked_t"), 4000); return; }
    window.YanPlayer?.playing && window.YanPlayer.toggle();          // the music pauses for a video
    const ov = document.createElement("div"); ov.className = "vplayer";
    ov.innerHTML = `<div class="vp-top"><button class="icon-btn" data-x aria-label="close">${Y.svg("back")}</button><div class="name">${esc(f.name)}</div>
        <button class="icon-btn" data-prev aria-label="previous" ${i ? "" : "disabled"}>${Y.svg("prev")}</button><button class="icon-btn" data-next aria-label="next" ${i < list.length - 1 ? "" : "disabled"}>${Y.svg("next")}</button></div>
      <video src="/api/files/${encodeURIComponent(f.id)}/content" controls autoplay playsinline preload="metadata"></video>`;
    document.body.appendChild(ov);
    const v = ov.querySelector("video");
    v.addEventListener("loadedmetadata", () => { const p = pos(f.id); if (p && p < v.duration - 10) v.currentTime = p; }, { once: true });
    v.addEventListener("ended", () => { savePos(f.id, 0); if (i < list.length - 1) { close(); play(list, i + 1); } });
    const tick = setInterval(() => savePos(f.id, v.currentTime), 3000);
    const close = () => { clearInterval(tick); savePos(f.id, v.ended ? 0 : v.currentTime); v.pause(); ov.remove(); Y.popBack(close); };
    Y.pushBack(close);
    ov.addEventListener("click", (e) => {
      if (e.target.closest("[data-x]")) { close(); Y.refresh(); }
      if (e.target.closest("[data-prev]")) { close(); play(list, i - 1); }
      if (e.target.closest("[data-next]")) { close(); play(list, i + 1); }
    });
  }

  /** Clips: one video per screen, swipe up; the visible one plays (looped), the others wait. Tap = sound on / off. */
  async function clips(root, ctx) {
    const all = (await videos()).filter((f) => f.folder === CLIPS && (!f.meta?.parts || Y.has("storage")));
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    let muted = true;
    document.documentElement.classList.add("reading");
    window.YanPlayer?.playing && window.YanPlayer.toggle();
    root.innerHTML = `<div class="clips">
      <div class="clips-top"><button class="icon-btn" data-nav="back" aria-label="back">${Y.svg("back")}</button><b>${esc(T("video.clips"))}</b>
        <button class="icon-btn" data-up aria-label="upload">${Y.svg("upload")}</button></div>
      ${all.length ? all.map((f, n) => `<section class="clip" data-i="${n}" data-id="${esc(f.id)}"><video data-src="/api/files/${encodeURIComponent(f.id)}/content" loop playsinline muted preload="none"></video>
          <div class="clip-name">${esc(f.name.replace(/\.[^.]+$/, ""))}</div><button class="clip-sound" data-sound aria-label="sound">${Y.svg("t_music")}</button></section>`).join("")
        : `<section class="clip empty">${K.emptyState({ icon: "play", title: T("video.clips_empty_t"), text: T("video.clips_hint") })}<button class="btn" data-up>${esc(T("video.add_clips"))}</button></section>`}
      <input type="file" data-file hidden multiple accept="video/*"></div>`;
    const box = root.querySelector(".clips");
    const warmed = new Set();
    const warm = (id) => { if (id && !warmed.has(id)) { warmed.add(id); Y.api(`/api/files/${encodeURIComponent(id)}/warm`, { method: "POST", body: {} }).catch(() => {}); } };
    all.slice(0, 3).forEach((f) => warm(f.id));
    const exit = () => Y.back();
    Y.pushBack(exit);
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      const v = en.target.querySelector("video"); if (!v) return;
      if (en.isIntersecting && en.intersectionRatio > 0.6) {
        if (!v.src) v.src = v.dataset.src;
        v.muted = muted; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
        let sib = en.target;                                                    // the next two are loading already
        for (let k = 0; k < 2; k++) {
          sib = sib?.nextElementSibling;
          const nv = sib?.querySelector("video");
          if (!nv) break;
          if (!nv.src) { nv.preload = k ? "metadata" : "auto"; nv.src = nv.dataset.src; } else if (!k) nv.preload = "auto";
          warm(sib.dataset.id);
        }
      } else v.pause();
    }), { root: box, threshold: [0, 0.6, 1] });
    box.querySelectorAll(".clip").forEach((s) => io.observe(s));
    Y.onLeave = () => { io.disconnect(); box.querySelectorAll("video").forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); }); Y.popBack(exit); document.documentElement.classList.remove("reading"); };
    root.onchange = (e) => { if (e.target.matches("[data-file]")) upload(e.target.files, CLIPS); };
    root.onclick = (e) => {
      if (e.target.closest("[data-up]")) return root.querySelector("[data-file]").click();
      const c = e.target.closest(".clip");
      if (!c || c.classList.contains("empty")) return;
      const v = c.querySelector("video");
      if (e.target.closest("[data-sound]") || v.muted !== false) { muted = !muted; box.querySelectorAll("video").forEach((x) => { x.muted = muted; }); box.classList.toggle("sound", !muted); return; }
      v.paused ? v.play() : v.pause();
    };
  }

  Y.apps.video = { render };
})();
