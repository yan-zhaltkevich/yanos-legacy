// Gallery: the photos and videos of the Drive folder "Photos" (nothing from other folders). An album is a folder inside it.
// A photo book is made from an album by a layout script (1, 2 or 3 photos a page, a cover, an end page) and is read
// page by page. The AI can name an album, choose its cover and write captions: the photos go as ONE numbered contact
// sheet of small previews per ~20 photos — one cheap request, fine for a free Gemini key.
// Shared albums live on the server (/api/albums): members add photos from their own Gallery and see everyone's.
// Routes: #/a/gallery · #/a/gallery/albums · #/a/gallery/books · #/a/gallery/album/<name> · #/a/gallery/book/<id> · #/a/gallery/shared/<id>
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const ROOT = "Photos", SHEET = 20, PAGE_LIMIT = 240;
  const albumsDb = Y.docs("gallery", "albums"), booksDb = Y.docs("gallery", "books");
  const enc = encodeURIComponent;
  const isImage = (f) => (f.mime || "").startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name);
  const isVideo = (f) => (f.mime || "").startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  const thumb = (f) => f.meta?.thumb ? `/api/files/${enc(f.id)}/cover` : isImage(f) && !f.meta?.parts ? `/api/files/${enc(f.id)}/thumb` : "";   // small previews made on the Pi
  const full = (f) => `/api/files/${enc(f.id)}/content`;
  const lang = () => Y.state.me.lang;
  let tab = "photos", limit = PAGE_LIMIT, sel = null, data = null;

  // ---- data: media on Drive, albums = folders in Photos (+ empty ones kept as documents) ----
  async function load() {
    const [{ items }, docs] = await Promise.all([Y.api("/api/files?kind=drive"), albumsDb.list()]);
    const inGallery = (f) => f.folder === ROOT || String(f.folder || "").startsWith(ROOT + "/");      // only the Photos folder, never the rest of Drive
    const media = items.filter((f) => inGallery(f) && (isImage(f) || isVideo(f)) && !f.meta?.tg_only).sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const names = new Set(docs.map((d) => d.path));
    media.forEach((f) => { const n = albumOf(f); if (n) names.add(n); });
    const albums = [...names].map((name) => {
      const doc = docs.find((d) => d.path === name) || null;
      const list = media.filter((f) => albumOf(f) === name);
      const cover = list.find((f) => f.id === doc?.cover) || list.find(isImage) || list[0] || null;
      return { name, doc, list, cover, last: Math.max(0, ...list.map((f) => f.created_at || 0)) };
    }).sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));
    data = { media, albums, docs };
    return data;
  }
  /** "Photos/Trip" and "Photos/Trip/day 2" both belong to the album "Trip". */
  function albumOf(f) {
    const p = String(f.folder || "");
    if (!p.startsWith(ROOT + "/")) return "";
    return p.slice(ROOT.length + 1).split("/")[0];
  }
  async function albumDoc(name) {
    const d = (await albumsDb.list()).find((x) => x.path === name);
    return d || { ...(await albumsDb.create({ path: name, captions: {} })), path: name, captions: {} };
  }
  const cleanName = (s) => String(s || "").replace(/[\/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, 60);
  const monthTitle = (ts) => { const m = new Date((ts || 0) * 1000).toLocaleDateString(lang(), { month: "long", year: "numeric" }); return m.charAt(0).toUpperCase() + m.slice(1); };
  const dayRange = (list) => {
    const ts = list.map((f) => f.created_at || 0).filter(Boolean);
    if (!ts.length) return "";
    const o = { day: "numeric", month: "short", year: "numeric" };
    const a = new Date(Math.min(...ts) * 1000).toLocaleDateString(lang(), o), b = new Date(Math.max(...ts) * 1000).toLocaleDateString(lang(), o);
    return a === b ? a : `${a} – ${b}`;
  };
  const cell = (f, i) => `<button class="g-cell ${sel?.has(f.id) ? "sel" : ""}" data-ph="${esc(f.id)}" data-i="${i}">
      ${thumb(f) ? `<img src="${thumb(f)}" alt="" loading="lazy" decoding="async">` : `<span class="g-ph">${Y.svg(isVideo(f) ? "play" : "camera")}</span>`}
      ${isVideo(f) ? `<i class="g-vid">${Y.svg("play")}${f.meta?.duration ? Math.floor(f.meta.duration / 60) + ":" + String(f.meta.duration % 60).padStart(2, "0") : ""}</i>` : ""}
      ${sel ? `<i class="g-tick">${Y.svg("check")}</i>` : ""}</button>`;

  // ---- main page ----
  /** A preview that can not be loaded becomes a calm placeholder instead of a broken picture. */
  function noBroken(root) {
    if (root.dataset.noBroken) return;
    root.dataset.noBroken = "1";
    root.addEventListener("error", (e) => {
      const im = e.target;
      if (im.tagName === "IMG" && im.closest(".g-mem")) return im.remove();      // no photo: the letter avatar stays
      if (im.tagName !== "IMG" || !im.closest(".g-cell, .g-acover")) return;
      im.replaceWith(Object.assign(document.createElement("span"), { className: "g-ph", innerHTML: Y.svg("camera") }));
    }, true);
  }

  async function render(root, ctx) {
    const [sub, arg] = ctx.args;
    noBroken(root);
    if (sub === "album" && arg) return albumPage(root, ctx, decodeURIComponent(arg));
    if (sub === "book" && arg) return bookPage(root, ctx, arg);
    if (sub === "shared" && arg) return sharedPage(root, ctx, arg);
    tab = sub === "albums" || sub === "books" ? sub : "photos";
    const { media, albums } = await load();
    const books = tab === "books" ? (await booksDb.list()).sort((a, b) => (b._created || 0) - (a._created || 0)) : [];
    const shared = tab === "albums" ? await Y.api("/api/albums").catch(() => ({ albums: [], invites: [] })) : null;
    const tabs = `<div class="segmented g-tabs">${[["photos", "gallery.photos"], ["albums", "gallery.albums"], ["books", "gallery.books"]]
      .map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}">${esc(T(l))}</button>`).join("")}</div>`;
    let body = "";
    if (tab === "photos") {
      const shown = media.slice(0, limit);
      let cur = "", html = "";
      shown.forEach((f, i) => {
        const m = monthTitle(f.created_at);
        if (m !== cur) { html += `${cur ? "</div>" : ""}<div class="g-month">${esc(m)}</div><div class="g-grid">`; cur = m; }
        html += cell(f, i);
      });
      body = media.length ? html + "</div>" + (media.length > limit ? `<button class="home-more" data-more>${esc(T("gallery.more", { n: media.length - limit }))}</button>` : "")
        : `<div class="section">${K.emptyState({ icon: "camera", title: T("gallery.empty_t"), text: T("gallery.empty") })}
          <div style="padding:0 16px 16px;text-align:center"><button class="btn" data-up>${esc(T("gallery.add"))}</button></div></div>`;
    } else if (tab === "albums") {
      body = `<div class="g-albums">${albums.map((a) => `<button class="g-album" data-album="${esc(a.name)}">
          <div class="g-acover">${a.cover && thumb(a.cover) ? `<img src="${thumb(a.cover)}" alt="" loading="lazy">` : `<span>${Y.svg("camera")}</span>`}</div>
          <b>${esc(a.name)}</b><small>${esc(T("gallery.n_items", { n: a.list.length }))}</small></button>`).join("")}
        <button class="g-album g-new" data-newalbum><div class="g-acover"><span>${Y.svg("add")}</span></div><b>${esc(T("gallery.new_album"))}</b><small>${esc(T("gallery.new_album_sub"))}</small></button></div>
        <div class="section-footer">${esc(T("gallery.albums_hint"))}</div>
        <div class="g-month">${esc(T("gallery.shared"))}</div>
        ${shared.invites.map((i) => `<div class="inv-card g-inv" data-sinv="${esc(i.id)}"><b>${esc(i.name)}</b><small>${esc(T("gallery.invite_t"))} · ${esc(T("gallery.from_who", { name: i.from }))}</small>
          <div class="buttons"><button class="btn" data-yes="1">${esc(T("gallery.join"))}</button><button class="btn flat" data-yes="">${esc(T("gallery.decline"))}</button></div></div>`).join("")}
        <div class="g-albums">${shared.albums.map((a) => `<button class="g-album" data-shared="${esc(a.id)}">
            <div class="g-acover">${a.cover && thumb(fileOf(a.cover)) ? `<img src="${thumb(fileOf(a.cover))}" alt="" loading="lazy">` : `<span>${Y.svg("camera")}</span>`}<i class="g-people">${Y.svg("person")}${a.people}</i></div>
            <b>${esc(a.name)}</b><small>${esc(T("gallery.n_items", { n: a.n }))}${a.mine ? "" : " · " + esc(a.owner_name)}</small></button>`).join("")}
          <button class="g-album g-new" data-newshared><div class="g-acover"><span>${Y.svg("add")}</span></div><b>${esc(T("gallery.new_shared"))}</b><small>${esc(T("gallery.new_shared_sub"))}</small></button></div>
        <div class="section-footer">${esc(T("gallery.shared_hint"))}</div>`;
    } else {
      body = books.length ? `<div class="g-books">${books.map((b) => { const c = media.find((f) => f.id === b.cover);
        return `<button class="g-bookcard theme-${esc(b.theme || "light")}" data-book="${esc(b.id)}"><div class="g-bc">${c && thumb(c) ? `<img src="${thumb(c)}" alt="" loading="lazy">` : ""}
          <div class="g-bct"><b>${esc(b.title || b.album)}</b>${b.subtitle ? `<small>${esc(b.subtitle)}</small>` : ""}</div></div>
          <span class="g-bmeta">${esc(T("gallery.n_pages", { n: (b.pages || []).length + 2 }))}</span></button>`; }).join("")}</div>`
        : `<div class="section">${K.emptyState({ icon: "t_books", title: T("gallery.books_empty_t"), text: T("gallery.books_empty") })}</div>`;
    }
    const selBar = sel ? `<div class="g-selbar">${Y.iconBtn("close", 'data-sel="clear" aria-label="close"')}<b>${esc(T("mail.selected", { n: sel.size }))}</b>
        <span class="mb-acts">${Y.iconBtn("folder", `data-sel="album" title="${esc(T("gallery.to_album"))}"`)}${Y.iconBtn("del", `data-sel="del" title="${esc(T("common.delete"))}"`)}</span></div>` : "";
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { actions: (tab === "photos" && media.length ? Y.iconBtn("check", 'data-select aria-label="select"') : "") + Y.iconBtn("add", 'data-up aria-label="add"') })}
      ${tabs}${selBar}${body}<input type="file" data-file hidden multiple accept="image/*,video/*"></div>`;
    root.onchange = (e) => { if (e.target.matches("[data-file]")) upload([...e.target.files], ROOT); };
    Y.dropFiles(root, (files) => upload(files, ROOT));
    longPress(root, (c) => { if (!sel) { sel = new Set([c.dataset.ph]); Y.haptic("select"); Y.refresh(); } });
    root.onclick = async (e) => {
      const t = e.target;
      const tb = t.closest("[data-tab]");
      if (tb) { tab = tb.dataset.tab; sel = null; return Y.go(tab === "photos" ? "#/a/gallery" : `#/a/gallery/${tab}`); }
      if (t.closest("[data-more]")) { limit += PAGE_LIMIT; return Y.refresh(); }
      if (t.closest("[data-up]")) return root.querySelector("[data-file]").click();
      if (t.closest("[data-select]")) { sel = sel ? null : new Set(); return Y.refresh(); }
      const sb = t.closest("[data-sel]");
      if (sb) return selection(sb.dataset.sel, media);
      const c = t.closest("[data-ph]");
      if (c) {
        if (sel) { sel.has(c.dataset.ph) ? sel.delete(c.dataset.ph) : sel.add(c.dataset.ph); Y.haptic("select"); return Y.refresh(); }
        return viewer(media.slice(0, limit), Number(c.dataset.i));
      }
      const al = t.closest("[data-album]");
      if (al) return Y.go(`#/a/gallery/album/${enc(al.dataset.album)}`);
      if (t.closest("[data-newalbum]")) { const n = await newAlbum(); if (n) Y.go(`#/a/gallery/album/${enc(n)}`); return; }
      const sh = t.closest("[data-shared]");
      if (sh) return Y.go(`#/a/gallery/shared/${enc(sh.dataset.shared)}`);
      if (t.closest("[data-newshared]")) {
        const v = await Y.form(T("gallery.new_shared"), [{ key: "name", label: T("gallery.album_name"), required: true, placeholder: T("gallery.album_ph") }], {}, { ok: T("common.create") });
        const name = cleanName(v?.name);
        if (!name) return;
        const r = await Y.api("/api/albums", { method: "POST", body: { name } }).catch(() => null);
        if (r) Y.go(`#/a/gallery/shared/${enc(r.id)}`); else Y.snackbar(T("common.error"));
        return;
      }
      const yes = t.closest("[data-yes]"), inv = t.closest("[data-sinv]");
      if (yes && inv) {
        await Y.api(`/api/albums/${enc(inv.dataset.sinv)}/answer`, { method: "POST", body: { yes: !!yes.dataset.yes } });
        Y.haptic("ok");
        return yes.dataset.yes ? Y.go(`#/a/gallery/shared/${enc(inv.dataset.sinv)}`) : Y.refresh();
      }
      const bk = t.closest("[data-book]");
      if (bk) return Y.go(`#/a/gallery/book/${enc(bk.dataset.book)}`);
    };
  }

  /** Hold a photo to start choosing (like on a phone). */
  function longPress(root, fn) {
    let timer = null;
    root.onpointerdown = (e) => { const c = e.target.closest("[data-ph]"); if (!c) return; timer = setTimeout(() => { timer = null; root.dataset.held = "1"; fn(c); }, 450); };
    const stop = () => { clearTimeout(timer); timer = null; };
    root.onpointerup = stop; root.onpointercancel = stop; root.onpointermove = (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) stop(); };
    root.addEventListener("click", (e) => { if (root.dataset.held) { delete root.dataset.held; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  async function selection(what, media) {
    if (what === "clear") { sel = null; return Y.refresh(); }
    const ids = [...sel];
    if (!ids.length) return;
    if (what === "album") { const n = await pickAlbum(); if (!n) return; await moveTo(ids, `${ROOT}/${n}`); Y.snackbar(T("gallery.moved", { n: ids.length, album: n })); }
    if (what === "del") {
      if (!(await Y.confirmDialog(T("gallery.delete_q", { n: ids.length }), T("gallery.delete_sub"), T("common.delete"), true))) return;
      await Promise.all(ids.map((id) => Y.api(`/api/files/${enc(id)}`, { method: "DELETE" }).catch(() => null)));
    }
    sel = null; Y.haptic("ok"); Y.refresh();
  }
  const moveTo = (ids, folder) => Promise.all(ids.map((id) => Y.api(`/api/files/${enc(id)}`, { method: "PATCH", body: { folder } }).catch(() => null)));

  async function newAlbum() {
    const v = await Y.form(T("gallery.new_album"), [{ key: "name", label: T("gallery.album_name"), required: true, placeholder: T("gallery.album_ph") }], {}, { ok: T("common.create") });
    const name = cleanName(v?.name);
    if (!name) return null;
    await albumDoc(name);
    return name;
  }
  async function pickAlbum() {
    const k = await Y.actionSheet(T("gallery.to_album"), [...(data?.albums || []).map((a) => ({ key: "a:" + a.name, label: a.name, sub: T("gallery.n_items", { n: a.list.length }), icon: K.G.folder })),
      { key: "new", label: T("gallery.new_album"), icon: K.G.add }]);
    if (!k) return null;
    return k === "new" ? newAlbum() : k.slice(2);
  }

  async function upload(files, dest) {
    let list = files.filter((f) => isImage(f) || isVideo(f));
    if (!list.length) return;
    list = await Y.preparePhotos(list);
    if (!list.length) return;
    const big = list.filter((f) => f.size > 20 * 1024 * 1024);
    if (big.length && !Y.has("storage")) {
      if (await Y.confirmDialog(T("drive.need_plus_t"), T("drive.need_plus", { name: big[0].name }), T("drive.see_plus"))) Y.go("#/store/storage");
      list = list.filter((f) => f.size <= 20 * 1024 * 1024);
    }
    for (const f of list) {                                  // one after another: the Pi and the phone network stay calm
      await (f.size > 20 * 1024 * 1024 ? Y.uploadBig(f, { folder: dest }) : Y.upload(`/api/files?kind=drive&name=${enc(f.name)}&folder=${enc(dest)}`, f)).catch(() => null);
    }
    Y.haptic("ok"); Y.refresh();
  }

  // ---- one album ----
  async function albumPage(root, ctx, name) {
    const { albums } = await load();
    const a = albums.find((x) => x.name === name) || { name, doc: null, list: [], cover: null };
    const caps = a.doc?.captions || {};
    const books = (await booksDb.list()).filter((b) => b.album === name);
    root.innerHTML = `<div class="page">${Y.bar(name, { back: true, subtitle: T("gallery.n_items", { n: a.list.length }), actions: Y.iconBtn("add", 'data-up aria-label="add"') + Y.iconBtn("more", 'data-amenu aria-label="more"') })}
      <div class="g-hero">${a.cover && isImage(a.cover) ? `<img src="${full(a.cover)}" alt="" style="background:center/cover url('${thumb(a.cover)}')">` : ""}<div class="g-hero-t"><b>${esc(name)}</b>
        ${a.doc?.subtitle ? `<span>${esc(a.doc.subtitle)}</span>` : ""}<small>${esc(dayRange(a.list))}</small></div></div>
      <div class="g-actions">
        <button class="btn" data-mkbook ${a.list.some(isImage) ? "" : "disabled"}>${Y.svg("t_books")}${esc(books.length ? T("gallery.open_book") : T("gallery.make_book"))}</button>
        <button class="btn flat" data-ai ${a.list.some(isImage) ? "" : "disabled"}>${Y.svg("sparkle")}${esc(T("gallery.ai"))}</button></div>
      ${a.list.length ? `<div class="g-grid">${a.list.map((f, i) => cell(f, i)).join("")}</div>`
        : `<div class="section">${K.emptyState({ icon: "camera", title: T("gallery.album_empty_t"), text: T("gallery.album_empty") })}</div>`}
      ${Object.keys(caps).length ? `<div class="section-footer">${esc(T("gallery.caps_n", { n: Object.keys(caps).length }))}</div>` : ""}
      <input type="file" data-file hidden multiple accept="image/*,video/*"></div>`;
    root.onchange = (e) => { if (e.target.matches("[data-file]")) upload([...e.target.files], `${ROOT}/${name}`); };
    Y.dropFiles(root, (files) => upload(files, `${ROOT}/${name}`));
    root.onclick = async (e) => {
      const t = e.target;
      if (t.closest("[data-up]")) return root.querySelector("[data-file]").click();
      const c = t.closest("[data-ph]");
      if (c) return viewer(a.list, Number(c.dataset.i), name);
      if (t.closest("[data-mkbook]")) {
        if (books.length) return Y.go(`#/a/gallery/book/${enc(books[0].id)}`);
        const id = await makeBook(a);
        if (id) Y.go(`#/a/gallery/book/${enc(id)}`);
        return;
      }
      if (t.closest("[data-ai]")) { if (await aiAlbum(a)) Y.refresh(); return; }
      if (t.closest("[data-amenu]")) return albumMenu(a);
    };
  }

  async function albumMenu(a) {
    const k = await Y.actionSheet(a.name, [
      { key: "rename", label: T("gallery.rename"), icon: K.G.edit }, { key: "sub", label: T("gallery.subtitle"), sub: a.doc?.subtitle || "", icon: K.G.note },
      { key: "remove", label: T("gallery.remove_album"), sub: T("gallery.remove_album_sub"), icon: K.G.del, danger: true }]);
    if (k === "rename") {
      const v = await Y.form(T("gallery.rename"), [{ key: "name", label: T("gallery.album_name"), required: true }], { name: a.name });
      const n = cleanName(v?.name);
      if (!n || n === a.name) return;
      if (data.albums.some((x) => x.name === n)) return Y.snackbar(T("gallery.exists"));
      if (a.list.length) await Y.api("/api/folders/rename", { method: "POST", body: { old: `${ROOT}/${a.name}`, new: `${ROOT}/${n}` } });
      const d = await albumDoc(a.name); await albumsDb.put(d.id, { ...d, path: n });
      for (const b of (await booksDb.list()).filter((x) => x.album === a.name)) await booksDb.put(b.id, { ...b, album: n });
      return Y.go(`#/a/gallery/album/${enc(n)}`);
    }
    if (k === "sub") {
      const v = await Y.form(T("gallery.subtitle"), [{ key: "subtitle", label: T("gallery.subtitle"), placeholder: T("gallery.subtitle_ph") }], { subtitle: a.doc?.subtitle || "" });
      if (!v) return;
      const d = await albumDoc(a.name); await albumsDb.put(d.id, { ...d, subtitle: String(v.subtitle || "").slice(0, 120) }); return Y.refresh();
    }
    if (k === "remove") {
      if (!(await Y.confirmDialog(T("gallery.remove_album"), T("gallery.remove_album_q", { name: a.name }), T("common.delete"), true))) return;
      await moveTo(a.list.map((f) => f.id), ROOT);
      if (a.doc) await albumsDb.del(a.doc.id);
      Y.go("#/a/gallery/albums");
    }
  }

  // ---- a shared album ----
  /** A file row from the server (meta comes as a JSON string). */
  function fileOf(r) { let meta = r.meta; if (typeof meta === "string") { try { meta = JSON.parse(meta || "{}"); } catch (e) { meta = {}; } } return { ...r, meta: meta || {} }; }

  async function sharedPage(root, ctx, id) {
    const a = await Y.api(`/api/albums/${enc(id)}`).catch(() => null);
    if (!a) { root.innerHTML = `<div class="page">${Y.bar(T("gallery.shared"), { back: true })}${Y.empty(T("common.error"))}</div>`; return; }
    const me = Y.state.me.tg_id, list = a.items.map(fileOf);
    const inside = a.members.filter((m) => m.status === "in");
    const cover = list.find((f) => f.id === a.cover?.id) || list.find(isImage);
    root.innerHTML = `<div class="page">${Y.bar(a.name, { back: true, subtitle: `${T("gallery.n_items", { n: list.length })} · ${T("gallery.people_n", { n: inside.length })}`,
        actions: Y.iconBtn("add", 'data-addmine aria-label="add"') + Y.iconBtn("more", 'data-smenu aria-label="more"') })}
      <div class="g-hero">${cover ? `<img src="${full(cover)}" alt="" style="background:center/cover url('${thumb(cover)}')">` : ""}<div class="g-hero-t"><b>${esc(a.name)}</b>
        <span>${esc(T("gallery.shared_one"))}</span><small>${esc(dayRange(list))}</small></div></div>
      <div class="g-members" data-members>${inside.slice(0, 8).map((m) => `<span class="g-mem" title="${esc(m.name)}"><span class="av-wrap">${Y.avatar(m.name, m.tg_id)}<img src="/api/avatar/${m.tg_id}" alt=""></span></span>`).join("")}
        ${inside.length > 8 ? `<span class="g-more">+${inside.length - 8}</span>` : ""}<button class="btn flat" data-sinvite>${Y.svg("person")}${esc(T("gallery.invite"))}</button></div>
      <div class="g-actions"><button class="btn" data-addmine>${Y.svg("add")}${esc(T("gallery.add_mine"))}</button></div>
      ${list.length ? `<div class="g-grid">${list.map((f, i) => cell(f, i)).join("")}</div>`
        : `<div class="section">${K.emptyState({ icon: "camera", title: T("gallery.album_empty_t"), text: T("gallery.shared_empty") })}</div>`}</div>`;
    root.onchange = null;
    Y.dropFiles(root, null);
    root.onclick = async (e) => {
      const t = e.target;
      if (t.closest("[data-addmine]")) { if (await pickMine(a, list)) Y.refresh(); return; }
      if (t.closest("[data-sinvite]")) { if (await invitePeople(a)) Y.refresh(); return; }
      if (t.closest("[data-members]")) return membersSheet(a, me);
      const c = t.closest("[data-ph]");
      if (c) return viewer(list, Number(c.dataset.i), null, { album: a, me });
      if (t.closest("[data-smenu]")) return sharedMenu(a, me);
    };
  }

  /** Choose photos from my Gallery for a shared album (the ones already there are marked). */
  async function pickMine(a, list) {
    const { media } = await load();
    const have = new Set(list.map((f) => f.id)), on = new Set();
    const shown = media.slice(0, 600);
    const ids = await Y.sheet(`<h3>${esc(T("gallery.pick_t"))}</h3>${shown.length ? `<div class="g-grid g-pick">${shown.map((f) => `<button class="g-cell ${have.has(f.id) ? "had" : ""}" data-pk="${esc(f.id)}" ${have.has(f.id) ? "disabled" : ""}>
        ${thumb(f) ? `<img src="${thumb(f)}" alt="" loading="lazy" decoding="async">` : `<span class="g-ph">${Y.svg(isVideo(f) ? "play" : "camera")}</span>`}<i class="g-tick">${Y.svg("check")}</i></button>`).join("")}</div>`
      : `<div class="small">${esc(T("gallery.empty"))}</div>`}
      <div class="buttons"><button class="btn" data-v>${esc(T("gallery.add_mine"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const c = e.target.closest("[data-pk]");
      if (c) { const k = c.dataset.pk; on.has(k) ? on.delete(k) : on.add(k); c.classList.toggle("sel", on.has(k)); Y.haptic("select"); return; }
      if (e.target.closest("[data-v]")) close([...on]);
    }) });
    if (!ids?.length) return false;
    const r = await Y.api(`/api/albums/${enc(a.id)}/items`, { method: "POST", body: { ids } }).catch(() => null);
    Y.haptic("ok"); Y.snackbar(r ? T("gallery.added_n", { n: r.added }) : T("common.error"));
    return !!r;
  }

  async function invitePeople(a) {
    const { people } = await Y.api("/api/chat/people").catch(() => ({ people: [] }));
    const have = new Set(a.members.map((m) => m.tg_id)), on = new Set();
    const free = people.filter((p) => !have.has(p.tg_id));
    const res = await Y.sheet(`<h3>${esc(T("gallery.invite"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("gallery.invite_hint"))}</div>
      ${free.length ? `<div class="sheet-list">${free.map((p) => `<div class="row tappable with-avatar" data-g="${p.tg_id}">${Y.avatar(p.name, p.tg_id)}
        <div class="body"><div class="name">${esc(p.name)}</div></div><div class="value"></div></div>`).join("")}</div>` : `<div class="small">${esc(T("calendar.no_people"))}</div>`}
      <div class="buttons"><button class="btn" data-v>${esc(T("gallery.invite"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const r = e.target.closest("[data-g]");
      if (r) { const t = Number(r.dataset.g); on.has(t) ? on.delete(t) : on.add(t); r.querySelector(".value").innerHTML = on.has(t) ? Y.svg("check") : ""; Y.haptic("select"); return; }
      if (e.target.closest("[data-v]")) close([...on]);
    }) });
    if (!res?.length) return false;
    const r = await Y.api(`/api/albums/${enc(a.id)}/members`, { method: "POST", body: { people: res } }).catch(() => null);
    Y.haptic("ok"); Y.snackbar(r ? T("gallery.invited_n", { n: r.sent }) : T("common.error"));
    return !!r;
  }

  async function membersSheet(a, me) {
    const owner = a.owner === me;
    await Y.sheet(`<h3>${esc(T("gallery.members"))}</h3><div class="sheet-list">${a.members.map((m) => `<div class="row with-avatar">${Y.avatar(m.name, m.tg_id)}
        <div class="body"><div class="name">${esc(m.name)}</div><div class="sub">${esc(m.owner ? T("gallery.owner") : m.status === "invited" ? T("gallery.waiting") : "")}</div></div>
        ${owner && !m.owner ? Y.iconBtn("close", `data-kick="${m.tg_id}" title="${esc(T("gallery.remove_person"))}"`) : ""}</div>`).join("")}</div>`,
    { onOpen: (box) => box.addEventListener("click", async (e) => {
      const k = e.target.closest("[data-kick]");
      if (!k) return;
      await Y.api(`/api/albums/${enc(a.id)}/members/${k.dataset.kick}`, { method: "DELETE" });
      k.closest(".row").remove(); Y.haptic("ok"); Y.refresh();
    }) });
  }

  async function sharedMenu(a, me) {
    const owner = a.owner === me;
    const k = await Y.actionSheet(a.name, [
      ...(owner ? [{ key: "rename", label: T("gallery.rename"), icon: K.G.edit }] : []),
      { key: "people", label: T("gallery.members"), sub: T("gallery.people_n", { n: a.people }), icon: K.G.person || K.G.chat },
      owner ? { key: "delete", label: T("gallery.remove_album"), sub: T("gallery.delete_shared_q"), icon: K.G.del, danger: true }
        : { key: "leave", label: T("gallery.leave"), sub: T("gallery.leave_q"), icon: K.G.del, danger: true }]);
    if (k === "people") return membersSheet(a, me);
    if (k === "rename") {
      const v = await Y.form(T("gallery.rename"), [{ key: "name", label: T("gallery.album_name"), required: true }], { name: a.name });
      const n = cleanName(v?.name);
      if (n && n !== a.name) { await Y.api(`/api/albums/${enc(a.id)}`, { method: "PATCH", body: { name: n } }); Y.refresh(); }
    }
    if (k === "delete" && await Y.confirmDialog(T("gallery.remove_album"), T("gallery.delete_shared_q"), T("common.delete"), true)) {
      await Y.api(`/api/albums/${enc(a.id)}`, { method: "DELETE" }); Y.go("#/a/gallery/albums");
    }
    if (k === "leave" && await Y.confirmDialog(T("gallery.leave"), T("gallery.leave_q"), T("gallery.leave"), true)) {
      await Y.api(`/api/albums/${enc(a.id)}/members/${me}`, { method: "DELETE" }); Y.go("#/a/gallery/albums");
    }
  }

  // ---- viewer: swipe between photos, caption at the bottom ----
  function viewer(list, i, album, shared) {
    if (!list.length) return;
    const v = document.createElement("div");
    v.className = "viewer g-viewer";
    document.body.appendChild(v);
    const capOf = (f) => (data?.albums.find((x) => x.name === albumOf(f))?.doc?.captions || {})[f.id] || "";
    const draw = () => {
      const f = list[i];
      v.innerHTML = `<div class="viewer-top"><div class="name">${i + 1} / ${list.length}<div class="small">${esc([new Date((f.created_at || 0) * 1000).toLocaleDateString(lang(), { day: "numeric", month: "long", year: "numeric" }), shared && f.by_name].filter(Boolean).join(" · "))}</div></div>
          <button class="icon-btn" data-va="more" aria-label="more">${K.icon("more")}</button><button class="icon-btn" data-va="close" aria-label="close">${K.icon("close")}</button></div>
        <div class="viewer-body g-stage">${isVideo(f) ? `<video src="${full(f)}" controls playsinline autoplay></video>`
          : `<img class="g-full" src="${full(f)}" alt="" style="${thumb(f) ? `background-image:url('${thumb(f)}')` : ""}">`}
          ${i > 0 ? `<button class="g-nav prev" data-va="prev" aria-label="previous">${K.icon("back")}</button>` : ""}
          ${i < list.length - 1 ? `<button class="g-nav next" data-va="next" aria-label="next">${K.icon("back")}</button>` : ""}</div>
        ${capOf(f) ? `<div class="g-cap">${esc(capOf(f))}</div>` : ""}`;
      if (list[i + 1] && isImage(list[i + 1])) { const n = new Image(); n.src = full(list[i + 1]); }   // the next one is ready when you swipe
    };
    const go = (d) => { const n = i + d; if (n < 0 || n >= list.length) return; i = n; draw(); };
    const close = () => { v.remove(); Y.popBack(close); removeEventListener("keydown", key); };
    const key = (e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    addEventListener("keydown", key);
    Y.pushBack(close);
    let x0 = null, y0 = 0;
    v.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    v.addEventListener("touchend", (e) => {
      if (x0 == null || e.touches.length) return;
      if (v.querySelector("img[data-zoomed]")) { x0 = null; return; }      // a zoomed photo is moved with the finger, not swiped
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
      else if (dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.4) close();              // swipe down closes, like on a phone
    }, { passive: true });
    v.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-va]")?.dataset.va;
      if (a === "close") return close();
      if (a === "prev") return go(-1);
      if (a === "next") return go(1);
      if (a !== "more") return;
      if (shared) {                                   // somebody's photo in a shared album: download, or take it out
        const f = list[i], mayDrop = f.by === shared.me || shared.album.owner === shared.me;
        const k = await Y.actionSheet(f.name, [{ key: "dl", label: T("gallery.download"), icon: K.G.download },
          ...(shared.album.owner === shared.me && isImage(f) ? [{ key: "cover", label: T("gallery.make_cover"), icon: K.G.star }] : []),
          ...(mayDrop ? [{ key: "out", label: T("gallery.take_out"), icon: K.G.del, danger: true }] : [])]);
        if (k === "dl") { const l = document.createElement("a"); l.href = full(f) + "?download=1"; l.download = f.name; document.body.appendChild(l); l.click(); l.remove(); }
        if (k === "cover") { await Y.api(`/api/albums/${enc(shared.album.id)}`, { method: "PATCH", body: { cover: f.id } }); Y.snackbar(T("common.saved")); }
        if (k === "out") {
          await Y.api(`/api/albums/${enc(shared.album.id)}/items/${enc(f.id)}`, { method: "DELETE" }); list.splice(i, 1);
          if (!list.length) { close(); return Y.refresh(); }
          i = Math.min(i, list.length - 1); draw(); Y.refresh();
        }
        return;
      }
      const f = list[i], inAlbum = albumOf(f);
      const k = await Y.actionSheet(f.name, [
        ...(inAlbum ? [{ key: "cap", label: T("gallery.caption"), sub: capOf(f), icon: K.G.edit }, { key: "cover", label: T("gallery.make_cover"), icon: K.G.star }] : []),
        { key: "album", label: T("gallery.to_album"), sub: inAlbum || "", icon: K.G.folder },
        { key: "dl", label: T("gallery.download"), icon: K.G.download }, { key: "del", label: T("common.delete"), icon: K.G.del, danger: true }]);
      if (k === "cap") {
        const val = await Y.form(T("gallery.caption"), [{ key: "c", label: T("gallery.caption"), type: "textarea", rows: 2 }], { c: capOf(f) });
        if (!val) return;
        const d = await albumDoc(inAlbum); const captions = { ...(d.captions || {}) };
        if (String(val.c || "").trim()) captions[f.id] = String(val.c).trim().slice(0, 200); else delete captions[f.id];
        await albumsDb.put(d.id, { ...d, captions }); await load(); draw();
      }
      if (k === "cover") { const d = await albumDoc(inAlbum); await albumsDb.put(d.id, { ...d, cover: f.id }); Y.snackbar(T("common.saved")); }
      if (k === "album") { const n = await pickAlbum(); if (n) { await moveTo([f.id], `${ROOT}/${n}`); Y.snackbar(T("gallery.moved", { n: 1, album: n })); close(); Y.refresh(); } }
      if (k === "dl") { const l = document.createElement("a"); l.href = full(f) + "?download=1"; l.download = f.name; document.body.appendChild(l); l.click(); l.remove(); }
      if (k === "del" && await Y.confirmDialog(T("gallery.delete_q", { n: 1 }), f.name, T("common.delete"), true)) {
        await Y.api(`/api/files/${enc(f.id)}`, { method: "DELETE" }); list.splice(i, 1);
        if (!list.length) { close(); return Y.refresh(); }
        i = Math.min(i, list.length - 1); draw(); Y.refresh();
      }
    });
    draw();
  }

  // ---- AI: name, cover and captions from numbered contact sheets ----
  function loadImg(src) {
    return new Promise((res) => { const im = new Image(); const t = setTimeout(() => res(null), 15000); im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); }; im.src = src; });
  }
  /** Up to 20 small previews in a 5-column grid with big numbers: one picture, one request. */
  async function contactSheet(files, start) {
    const cols = 5, cellW = 230, rows = Math.ceil(files.length / cols);
    const c = document.createElement("canvas"); c.width = cols * cellW; c.height = rows * cellW;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    const imgs = await Promise.all(files.map((f) => loadImg(thumb(f) || full(f))));
    imgs.forEach((im, k) => {
      const x = (k % cols) * cellW, y = Math.floor(k / cols) * cellW;
      if (im) { const s = Math.max((cellW - 6) / im.width, (cellW - 6) / im.height), w = im.width * s, h = im.height * s;
        g.save(); g.beginPath(); g.rect(x + 3, y + 3, cellW - 6, cellW - 6); g.clip(); g.drawImage(im, x + 3 + (cellW - 6 - w) / 2, y + 3 + (cellW - 6 - h) / 2, w, h); g.restore(); }
      g.fillStyle = "rgba(0,0,0,.72)"; g.fillRect(x + 6, y + 6, 44, 34);
      g.fillStyle = "#fff"; g.font = "bold 24px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(start + k + 1), x + 28, y + 24);
    });
    return c.toDataURL("image/jpeg", 0.7).split(",")[1];
  }

  async function aiAlbum(a) {
    const photos = a.list.filter(isImage).slice(0, 60);
    const sheets = Math.ceil(photos.length / SHEET);
    const has = await Y.api("/api/ai/keys").then((r) => r.keys.length > 0).catch(() => false);
    if (!has) { if (await Y.confirmDialog(T("gallery.ai"), T("gallery.ai_need_key"), T("assistant.add_key"))) Y.go("#/a/ai"); return false; }
    const k = await Y.actionSheet(T("gallery.ai"), [
      { key: "all", label: T("gallery.ai_all"), sub: T("gallery.ai_cost", { n: sheets, p: photos.length }), icon: K.G.sparkle },
      { key: "title", label: T("gallery.ai_title"), sub: T("gallery.ai_cost", { n: 1, p: Math.min(SHEET, photos.length) }), icon: K.G.edit }]);
    if (!k) return false;
    const out = { captions: {} };
    try {
      for (let s = 0; s < (k === "all" ? sheets : 1); s++) {
        Y.snackbar(T("gallery.ai_working", { i: s + 1, n: k === "all" ? sheets : 1 }), 120000);
        const part = photos.slice(s * SHEET, (s + 1) * SHEET);
        const r = await Y.api("/api/gallery/describe", { method: "POST", body: { image: await contactSheet(part, s * SHEET), n: part.length, start: s * SHEET,
          album: a.name, mode: s === 0 ? (k === "all" ? "album" : "title") : "captions" } });
        if (s === 0) Object.assign(out, { title: r.title, subtitle: r.subtitle, cover: r.cover });
        Object.entries(r.captions || {}).forEach(([n, text]) => { const f = photos[Number(n) - 1]; if (f && text) out.captions[f.id] = text; });
      }
    } catch (err) {
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      const code = err.data?.error || err.message;
      Y.snackbar(code === "no_key" ? T("gallery.ai_need_key") : /HTTP 429|quota/i.test(code) ? T("ai.err_quota") : T("common.error") + ": " + code, 6000);
      return false;
    }
    document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    const v = await Y.form(T("gallery.ai_result"), [
      { key: "name", label: T("gallery.album_name"), hint: T("gallery.ai_name_hint") }, { key: "subtitle", label: T("gallery.subtitle") },
      ...(Object.keys(out.captions).length ? [{ key: "caps", label: T("gallery.ai_caps", { n: Object.keys(out.captions).length }), type: "checkbox" }] : [])],
    { name: out.title || a.name, subtitle: out.subtitle || "", caps: true }, { ok: T("common.save") });
    if (!v) return false;
    const d = await albumDoc(a.name);
    const cover = photos[Number(out.cover) - 1]?.id;
    await albumsDb.put(d.id, { ...d, subtitle: String(v.subtitle || "").slice(0, 120), ...(cover ? { cover } : {}),
      captions: v.caps ? { ...(d.captions || {}), ...out.captions } : d.captions || {} });
    const n = cleanName(v.name);
    if (n && n !== a.name && !data.albums.some((x) => x.name === n)) {
      if (a.list.length) await Y.api("/api/folders/rename", { method: "POST", body: { old: `${ROOT}/${a.name}`, new: `${ROOT}/${n}` } });
      await albumsDb.put(d.id, { ...(await albumDoc(a.name)), path: n });
      Y.go(`#/a/gallery/album/${enc(n)}`);
    }
    Y.haptic("ok");
    return true;
  }

  // ---- photo book: a layout script turns an album into pages ----
  async function ratios(files) {
    const ims = await Promise.all(files.map((f) => thumb(f) ? loadImg(thumb(f)) : Promise.resolve(null)));
    return ims.map((im) => (im && im.height ? im.width / im.height : 1.4));
  }
  /** Pages from photos in time order: a calm rhythm of full pages, pairs and trios chosen by the photos' shapes. */
  function layout(ids, ar, seed = 0) {
    const pages = [];
    let i = 0, n = 0;
    const land = (k) => ar[k] > 1.15, port = (k) => ar[k] < 0.9;
    while (i < ids.length) {
      const left = ids.length - i, beat = (n + seed) % 5;
      if (left === 1 || beat === 0) { pages.push({ l: "1", ids: [ids[i]] }); i += 1; }
      else if (left >= 3 && land(i) && !land(i + 1) && !land(i + 2) && beat !== 3) { pages.push({ l: "3", ids: ids.slice(i, i + 3) }); i += 3; }
      else if (port(i) && port(i + 1)) { pages.push({ l: "2v", ids: ids.slice(i, i + 2) }); i += 2; }
      else if (land(i) && land(i + 1)) { pages.push({ l: "2h", ids: ids.slice(i, i + 2) }); i += 2; }
      else if (left >= 3 && beat === 3) { pages.push({ l: "3", ids: ids.slice(i, i + 3) }); i += 3; }
      else { pages.push({ l: "1", ids: [ids[i]] }); i += 1; }
      n++;
    }
    return pages;
  }
  async function makeBook(a, existing = null) {
    const photos = a.list.filter(isImage).slice().sort((x, y) => (x.created_at || 0) - (y.created_at || 0)).slice(0, 200);
    if (!photos.length) return null;
    Y.snackbar(T("gallery.book_making"), 20000);
    const ar = await ratios(photos);
    const seed = existing ? ((existing.seed || 0) + 1) % 5 : 0;
    const doc = { album: a.name, title: existing?.title || a.name, subtitle: existing?.subtitle ?? (a.doc?.subtitle || dayRange(photos)),
      cover: (a.cover && isImage(a.cover) ? a.cover.id : photos[0].id), theme: existing?.theme || "light", seed,
      pages: layout(photos.map((f) => f.id), ar, seed), made: Math.floor(Date.now() / 1000) };
    document.querySelectorAll(".snackbar").forEach((n) => n.remove());
    if (existing) { await booksDb.put(existing.id, { ...existing, ...doc }); return existing.id; }
    return (await booksDb.create(doc)).id;
  }

  async function bookPage(root, ctx, id) {
    const b = (await booksDb.list()).find((x) => x.id === id);
    if (!b) return Y.go("#/a/gallery/books");
    const { media, albums } = await load();
    const byId = Object.fromEntries(media.map((f) => [f.id, f]));
    const caps = albums.find((x) => x.name === b.album)?.doc?.captions || {};
    const pages = (b.pages || []).map((p) => ({ ...p, ids: p.ids.filter((x) => byId[x]) })).filter((p) => p.ids.length);
    const total = pages.length + 2;
    let at = 0;
    try { at = Math.min(total - 1, Number(sessionStorage.getItem("yanos-gbook-" + id)) || 0); } catch (e) {}
    const img = (fid, cls = "") => `<img class="${cls}" src="${full(byId[fid])}" alt="" loading="lazy" decoding="async" style="background-image:url('${thumb(byId[fid])}')">`;
    const pageHtml = (k) => {
      if (k === 0) return `<div class="bp bp-cover">${byId[b.cover] ? img(b.cover) : ""}<div class="bp-title"><b>${esc(b.title)}</b>${b.subtitle ? `<span>${esc(b.subtitle)}</span>` : ""}</div></div>`;
      if (k === total - 1) return `<div class="bp bp-end"><div><b>${esc(b.title)}</b><span>${esc(dayRange(pages.flatMap((p) => p.ids).map((x) => byId[x])))}</span>
        <small>${esc(T("gallery.n_photos", { n: pages.reduce((s, p) => s + p.ids.length, 0) }))}</small></div></div>`;
      const p = pages[k - 1];
      const text = p.ids.map((x) => caps[x]).filter(Boolean);
      return `<div class="bp bp-l${p.l}"><div class="bp-photos">${p.ids.map((x) => `<figure>${img(x)}</figure>`).join("")}</div>
        ${text.length ? `<div class="bp-cap">${text.map(esc).join(" · ")}</div>` : ""}<i class="bp-no">${k}</i></div>`;
    };
    /** On a wide screen pages go in spreads like a real book: the cover alone, then 1–2, 3–4, ... */
    const spreads = () => {
      if ((root.querySelector(".book-stage")?.clientWidth || 0) < 900) return Array.from({ length: total }, (_, k) => [k]);
      const out = [[0]];
      for (let k = 1; k < total; k += 2) out.push(k + 1 < total ? [k, k + 1] : [k]);
      return out;
    };
    const draw = (dir = "") => {
      const sp = spreads(), si = Math.max(0, sp.findIndex((x) => x.includes(at))), show = sp[si];
      const box = root.querySelector("[data-spread]");
      box.innerHTML = show.map(pageHtml).join("");
      box.className = `book-spread theme-${esc(b.theme || "light")} ${show.length > 1 ? "two" : ""} ${dir ? "in-" + dir : ""}`;
      root.querySelector("[data-pno]").textContent = `${show.map((k) => k + 1).join("–")} / ${total}`;
      root.querySelector("[data-prev]").disabled = si === 0; root.querySelector("[data-next]").disabled = si >= sp.length - 1;
      try { sessionStorage.setItem("yanos-gbook-" + id, String(at)); } catch (e) {}
      (sp[si + 1] || []).filter((k) => k > 0 && k < total - 1).forEach((k) => pages[k - 1].ids.forEach((x) => { const im = new Image(); im.src = full(byId[x]); }));
    };
    const step = (d) => {
      const sp = spreads(), si = sp.findIndex((x) => x.includes(at)) + d;
      if (si < 0 || si >= sp.length) return;
      at = sp[si][0]; draw(d > 0 ? "next" : "prev"); Y.haptic("select");
    };
    root.innerHTML = `<div class="page g-bookpage">${Y.bar(b.title, { back: true, subtitle: b.album, actions: Y.iconBtn("more", 'data-bmenu aria-label="more"') })}
      <div class="book-stage"><div data-spread></div></div>
      <div class="book-nav"><button class="btn flat" data-prev>${Y.svg("back")}</button><span data-pno></span><button class="btn flat g-flip" data-next>${Y.svg("back")}</button></div></div>`;
    draw();
    const stage = root.querySelector(".book-stage");
    let x0 = null;
    stage.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1); }, { passive: true });
    const key = (e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); };
    addEventListener("keydown", key); Y.onLeave = () => removeEventListener("keydown", key);
    root.onclick = async (e) => {
      const t = e.target;
      if (t.closest("[data-prev]")) return step(-1);
      if (t.closest("[data-next]")) return step(1);
      if (t.closest(".book-stage") && !t.closest("button")) { const r = stage.getBoundingClientRect(); return step(e.clientX - r.left > r.width / 2 ? 1 : -1); }
      if (!t.closest("[data-bmenu]")) return;
      const k = await Y.actionSheet(b.title, [
        { key: "edit", label: T("gallery.book_edit"), sub: T("gallery.book_edit_sub"), icon: K.G.edit },
        { key: "remake", label: T("gallery.book_remake"), sub: T("gallery.book_remake_sub"), icon: K.G.repeat },
        { key: "album", label: T("gallery.book_album"), sub: b.album, icon: K.G.folder },
        { key: "del", label: T("gallery.book_delete"), sub: T("gallery.book_delete_sub"), icon: K.G.del, danger: true }]);
      if (k === "edit") {
        const v = await Y.form(T("gallery.book_edit"), [{ key: "title", label: T("gallery.book_title"), required: true }, { key: "subtitle", label: T("gallery.subtitle") },
          { key: "theme", label: T("gallery.book_theme"), type: "select", options: [["light", T("gallery.t_light")], ["cream", T("gallery.t_cream")], ["dark", T("gallery.t_dark")]] }], b);
        if (v) { await booksDb.put(b.id, { ...b, title: String(v.title).slice(0, 80), subtitle: String(v.subtitle || "").slice(0, 120), theme: v.theme }); Y.refresh(); }
      }
      if (k === "remake") { const a = albums.find((x) => x.name === b.album); if (!a) return Y.snackbar(T("gallery.book_no_album")); await makeBook(a, b); at = 0; Y.refresh(); }
      if (k === "album") Y.go(`#/a/gallery/album/${enc(b.album)}`);
      if (k === "del" && await Y.confirmDialog(T("gallery.book_delete"), T("gallery.book_delete_sub"), T("common.delete"), true)) { await booksDb.del(b.id); Y.go("#/a/gallery/books"); }
    };
  }

  Y.apps.gallery = { render };
})();
