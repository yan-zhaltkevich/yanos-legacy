// Drive: a Finder-like file system on top of Telegram storage — Inbox (what you sent to the bot: keep it in a folder
// and the bot chat is tidied up), folders, the pinned Music folder, grid or list, search, sorting, previews,
// a viewer for photos / video / audio / PDF / text, drag & drop (hold and drag onto a folder or a path crumb),
// selection of several files to move / send / delete at once.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const MUSIC = "__music__", INBOX = "__inbox__", BOOKS = "__books__";
  // Folders YanOS itself fills: their own icon, a translated name; they can not be renamed, moved or deleted.
  const SYSTEM = () => ({ Photos: ["p", T("drive.f_photos")], Videos: ["v", T("drive.f_videos")], Clips: ["c", T("drive.f_clips")], Mail: ["mail", T("drive.f_mail")],
    Store: ["s", T("drive.f_store")], [T("site.folder")]: ["w", T("site.folder")] });
  const ALWAYS = ["Photos", "Videos", "Clips"];
  const foldersDb = Y.docs("drive", "folders"), tagsDb = Y.docs("drive", "tags");
  let tagFilter = "";
  const TAGC = ["#2f6fed", "#1f9d55", "#d98200", "#e5484d", "#8e4ee0", "#0f9f8f", "#d6409f", "#6b7785"];
  let path = "", view = "grid", sortBy = "name", query = "", selecting = false;
  const selected = new Set();
  try { const s = JSON.parse(localStorage.getItem("yanos-drive") || "{}"); view = s.view || view; sortBy = s.sortBy || sortBy; } catch (e) {}
  const remember = () => { try { localStorage.setItem("yanos-drive", JSON.stringify({ view, sortBy })); } catch (e) {} };
  const parent = (p) => p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
  const base = (p) => p.slice(p.lastIndexOf("/") + 1);
  const ext = (n) => (n.match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toUpperCase();
  const isAudio = (f) => (f.mime || "").startsWith("audio/") || /\.(mp3|m4a|ogg|opus|flac|wav|aac)$/i.test(f.name);
  const isImage = (f) => (f.mime || "").startsWith("image/") || /\.(jpe?g|png|gif|webp|heic)$/i.test(f.name);
  const isVideo = (f) => (f.mime || "").startsWith("video/") || /\.(mp4|mov|webm|mkv)$/i.test(f.name);
  const isPdf = (f) => /pdf/i.test(f.mime || "") || /\.pdf$/i.test(f.name);
  const isText = (f) => (f.mime || "").startsWith("text/") || /\.(txt|md|csv|json|log|xml|yml|yaml|ini|py|js|css|html)$/i.test(f.name);
  const KIND = (f) => { const e = ext(f.name);
    if (isAudio(f)) return ["#d07ae0", "#a24fd0"]; if (isImage(f)) return ["#5fc98a", "#1f9d55"]; if (isVideo(f)) return ["#f07a72", "#e5484d"];
    if (/PDF/.test(e)) return ["#f07a72", "#c93b3b"]; if (/ZIP|RAR|7Z|TAR|GZ/.test(e)) return ["#c8b08a", "#9a7b4f"];
    if (/DOC|TXT|MD|RTF|ODT/.test(e)) return ["#6aa6f0", "#3a78d8"]; if (/XLS|CSV|ODS/.test(e)) return ["#5fc98a", "#1f8a4c"]; return ["#aab3bd", "#7a8794"]; };
  const folderSvg = (kind) => `<svg class="fz-folder" viewBox="0 0 64 50"><path d="M3 7a4 4 0 0 1 4-4h15l5 5h30a4 4 0 0 1 4 4v4H3z" class="back ${kind || ""}"/>
    <path d="M3 14h58a3 3 0 0 1 3 3v27a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" class="front ${kind || ""}"/>${kind === "m"
      ? '<path d="M29 39V25l10-2v12" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="27" cy="39" r="2.6" fill="#fff"/><circle cx="37" cy="35" r="2.6" fill="#fff"/>'
      : kind === "i" ? '<path d="M22 30h7l2 4h2l2-4h7v8H22z" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>'
      : kind === "mail" ? '<rect x="22" y="24" width="20" height="15" rx="2.5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M23 26l9 7 9-7" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>'
      : kind === "b" ? '<path d="M32 27c-2.5-2-6-2.5-9.5-2v13c3.5-.5 7 0 9.5 2 2.5-2 6-2.5 9.5-2V25c-3.5-.5-7 0-9.5 2zM32 27v13" fill="none" stroke="#fff" stroke-width="2.3" stroke-linejoin="round"/>'
      : kind === "p" ? '<rect x="22" y="25" width="20" height="14" rx="2.5" fill="none" stroke="#fff" stroke-width="2.4"/><circle cx="28" cy="30" r="2" fill="#fff"/><path d="M23 38l6-5 4 3 3-2 5 4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>'
      : kind === "c" ? '<rect x="25" y="22" width="14" height="20" rx="3" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M30 28v8l6-4z" fill="#fff"/>'
      : kind === "v" ? '<rect x="22" y="25" width="20" height="14" rx="2.5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M30 29v6l5-3z" fill="#fff"/>'
      : kind === "s" ? '<path d="M24 28h16l-1.4 11H25.4zM28 28v-2a4 4 0 0 1 8 0v2" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>'
      : kind === "w" ? '<circle cx="32" cy="32" r="8" fill="none" stroke="#fff" stroke-width="2.3"/><path d="M24 32h16M32 24c2.5 2.5 2.5 13.5 0 16M32 24c-2.5 2.5-2.5 13.5 0 16" fill="none" stroke="#fff" stroke-width="1.8"/>' : ""}</svg>`;
  // Storage+ files carry a star; without an active Storage+ they are kept but locked until it is renewed.
  const plusBadge = (f) => f.meta?.parts ? `<i class="fz-plus ${Y.has("storage") ? "" : "locked"}">${Y.svg(Y.has("storage") ? "star" : "lock")}</i>` : "";
  // Your own folders: a colour and a picture from ready-made sets (kept in docs drive/folders next to the path).
  const FCOLORS = { blue: ["#3f86e6", "#69a8f2"], green: ["#1f9d55", "#4cc07e"], orange: ["#e0702f", "#f59a5c"], red: ["#e5484d", "#f07a72"],
    purple: ["#8e4ee0", "#ad7cf0"], pink: ["#d6409f", "#ea6dbd"], teal: ["#0f9f8f", "#3cc2b2"], yellow: ["#d99a00", "#f2bf3b"], gray: ["#6b7785", "#9aa5b1"] };
  const FICONS = {
    android: "M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85a.637.637 0 0 0-.83.22l-1.88 3.24a11.463 11.463 0 0 0-8.94 0L5.65 5.67a.643.643 0 0 0-.87-.2c-.28.18-.37.54-.22.83L6.4 9.48A10.78 10.78 0 0 0 1 18h22a10.78 10.78 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z",
    download: K.G.download, doc: K.G.doc,
    work: "M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z",
    game: "M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H8v3H6v-3H3v-2h3V8h2v3h3v2zm4.5 2c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4-3c-.83 0-1.5-.67-1.5-1.5S18.67 9 19.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z",
    code: "M9.4 16.6 4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0 4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z",
    archive: "M20.54 5.23l-1.39-1.68C18.88 3.21 18.47 3 18 3H6c-.47 0-.88.21-1.16.55L3.46 5.23C3.17 5.57 3 6.02 3 6.5V19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6.5c0-.48-.17-.93-.46-1.27zM12 17.5 6.5 12H10v-2h4v2h3.5L12 17.5zM5.12 5l.81-1h12l.94 1H5.12z",
    money: K.G.wallet, star: K.G.star,
    heart: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
    music: K.G.t_music, photo: K.G.camera, video: K.G.play, book: K.G.t_books,
    school: "M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3 1 9l11 6 9-4.91V17h2V9L12 3z",
    travel: "M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
  };
  const customFolder = (st) => { const [b, f] = FCOLORS[st.color] || FCOLORS.blue;
    return `<svg class="fz-folder" viewBox="0 0 64 50"><path d="M3 7a4 4 0 0 1 4-4h15l5 5h30a4 4 0 0 1 4 4v4H3z" fill="${b}"/>
      <path d="M3 14h58a3 3 0 0 1 3 3v27a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="${f}"/>${st.icon && FICONS[st.icon] ? `<g transform="translate(23 21.5) scale(.75)" fill="#fff"><path d="${FICONS[st.icon]}"/></g>` : ""}</svg>`; };
  /** Name, colour and picture of a folder. */
  async function folderForm(title, cur = {}) {
    let color = cur.color || "blue", icon = cur.icon || "";
    return Y.sheet(`<h3>${esc(title)}</h3>
      <label class="field"><span>${esc(T("drive.folder_name"))}</span><input data-fname value="${esc(cur.name || "")}" autocomplete="off"></label>
      <div class="field"><span>${esc(T("drive.folder_color"))}</span><div class="swatches">${Object.entries(FCOLORS).map(([k, [b]]) => `<button class="swatch ${k === color ? "on" : ""}" data-fc="${k}" style="background:${b}" aria-label="${k}"></button>`).join("")}</div></div>
      <div class="field"><span>${esc(T("drive.folder_icon"))}</span><div class="ficon-grid"><button class="${icon ? "" : "on"}" data-fi="">—</button>${Object.entries(FICONS).map(([k, d]) => `<button class="${k === icon ? "on" : ""}" data-fi="${k}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></button>`).join("")}</div></div>
      <div class="fpreview" data-fprev>${customFolder({ color, icon })}</div>
      <div class="buttons">${cur.del ? `<button class="btn flat" data-v="del" style="margin-right:auto">${esc(T("common.delete"))}</button>` : ""}
        <button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => {
      const prev = () => { box.querySelector("[data-fprev]").innerHTML = customFolder({ color, icon }); };
      setTimeout(() => box.querySelector("[data-fname]").focus(), 50);
      box.addEventListener("click", (e) => {
        const c = e.target.closest("[data-fc]"); if (c) { color = c.dataset.fc; box.querySelectorAll("[data-fc]").forEach((x) => x.classList.toggle("on", x === c)); return prev(); }
        const i = e.target.closest("[data-fi]"); if (i) { icon = i.dataset.fi; box.querySelectorAll("[data-fi]").forEach((x) => x.classList.toggle("on", x === i)); return prev(); }
        const b = e.target.closest("[data-v]"); if (!b) return;
        if (b.dataset.v === "del") return close("__delete__");
        if (b.dataset.v !== "1") return close(null);
        const name = box.querySelector("[data-fname]").value.trim().replace(/\//g, "-");
        if (!name) return box.querySelector("[data-fname]").focus();
        close({ name, color, icon });
      });
    } });
  }
  const fstyle = (d) => ({ color: d?.color || "", icon: d?.icon || "" });

  const fileIcon = (f) => (f.meta?.thumb && (isImage(f) || isVideo(f))) || (isImage(f) && !f.meta?.parts && !f.meta?.tg_only) ? `<img class="fz-thumb" src="/api/files/${f.id}/thumb" alt="" loading="lazy" decoding="async">`
    : (() => { const [a, b] = KIND(f); return `<div class="fz-file" style="--a:${a};--b:${b}"><span>${esc(ext(f.name) || "•")}</span></div>`; })();

  async function render(root, ctx) {
    const hasMusic = Y.has("music") || Y.state.me.is_owner, hasBooks = Y.has("books");
    const [drive, music, folderDocs, bookFiles, tags] = await Promise.all([Y.api("/api/files?kind=drive"),
      hasMusic ? Y.api("/api/files?kind=music") : Promise.resolve({ items: [] }), foldersDb.list(),
      hasBooks ? Y.api("/api/files?kind=books").then((r) => r.items.filter((f) => f.folder !== ".read")).catch(() => []) : Promise.resolve([]),
      tagsDb.list().catch(() => [])]);
    if (tagFilter && !tags.some((t) => t.id === tagFilter)) tagFilter = "";
    const sys = SYSTEM();
    const inbox = drive.items.filter((f) => f.meta?.inbox);
    const filed = drive.items.filter((f) => !f.meta?.inbox);
    const inMusic = path === MUSIC, inInbox = path === INBOX, inBooks = path === BOOKS;
    if (inInbox && !inbox.length) path = "";
    const allPaths = new Set([...folderDocs.map((f) => f.path), ...ALWAYS]);
    filed.forEach((f) => { let p = f.folder; while (p) { allPaths.add(p); p = parent(p); } });
    const sorter = (a, b) => sortBy === "date" ? (b.created_at || 0) - (a.created_at || 0) : sortBy === "size" ? (b.size || 0) - (a.size || 0) : a.name.localeCompare(b.name);
    let subfolders = [], files;
    if (tagFilter) files = [...drive.items, ...music.items].filter((f) => (f.meta?.tags || []).includes(tagFilter));
    else if (query) {
      const q = query.toLowerCase();
      files = [...drive.items, ...music.items].filter((f) => f.name.toLowerCase().includes(q) || String(f.meta?.title || "").toLowerCase().includes(q));
    } else if (inMusic) files = music.items;
    else if (inBooks) files = bookFiles;
    else if (inInbox) files = inbox;
    else {
      subfolders = [...allPaths].filter((p) => parent(p) === path).sort((a, b) => Number(!!sys[b] && !path) - Number(!!sys[a] && !path) || base(a).localeCompare(base(b)));
      files = filed.filter((f) => (f.folder || "") === path);
    }
    files = [...files].sort(sorter);
    const crumbs = query ? [["", T("app.drive.title")]] : inMusic ? [["", T("app.drive.title")], [MUSIC, T("drive.music_folder")]] : inInbox ? [["", T("app.drive.title")], [INBOX, T("drive.inbox")]]
      : inBooks ? [["", T("app.drive.title")], [BOOKS, T("app.books.title")]]
      : [["", T("app.drive.title")], ...path.split("/").filter(Boolean).map((_, i, a) => [a.slice(0, i + 1).join("/"), i === 0 && sys[a[i]] ? sys[a[i]][1] : a[i]])];
    const countIn = (p) => filed.filter((f) => f.folder === p || (f.folder || "").startsWith(p + "/")).length;
    const items = [
      ...(!path && !query && inbox.length ? [{ type: "folder", path: INBOX, name: T("drive.inbox"), sub: T("drive.items_n", { n: inbox.length }), kind: "i", fixed: true }] : []),
      ...(!path && !query && hasMusic ? [{ type: "folder", path: MUSIC, name: T("drive.music_folder"), sub: T("music.count", { n: music.items.length }), kind: "m", fixed: true }] : []),
      ...(!path && !query && hasBooks && bookFiles.length ? [{ type: "folder", path: BOOKS, name: T("app.books.title"), sub: T("drive.items_n", { n: bookFiles.length }), kind: "b", fixed: true }] : []),
      ...subfolders.map((p) => !path && sys[p] ? { type: "folder", path: p, name: sys[p][1], sub: T("drive.items_n", { n: countIn(p) }), kind: sys[p][0], fixed: true }
        : { type: "folder", path: p, name: base(p), sub: T("drive.items_n", { n: countIn(p) }), style: folderDocs.find((d) => d.path === p) }),
      ...files.map((f) => ({ type: "file", f, name: f.kind === "music" ? (f.meta?.title || f.name) : f.name, sub: Y.fmtSize(f.size) })),
    ];
    const drop = (it) => it.type === "folder" && it.path !== INBOX && it.path !== BOOKS ? `data-drop="${esc(it.path)}"` : "";
    const dragAttr = (it) => it.type === "folder" ? (it.fixed ? "" : `data-drag="folder:${esc(it.path)}"`) : `data-drag="file:${esc(it.f.id)}"`;
    const open = (it) => it.type === "folder" ? `data-open="${esc(it.path)}"` : `data-file="${esc(it.f.id)}"`;
    const selCls = (it) => it.type === "file" && selected.has(it.f.id) ? "fz-sel" : "";
    const grid = `<div class="finder ${selecting ? "selecting" : ""}">${items.map((it) => `<div class="fz-item ${selCls(it)}" ${open(it)} ${drop(it)} ${dragAttr(it)}>
        ${it.type === "folder" ? (it.style && (it.style.color || it.style.icon) ? customFolder(it.style) : folderSvg(it.kind)) : fileIcon(it.f) + plusBadge(it.f)}<div class="fz-name">${esc(it.name)}</div>${it.type === "file" && (it.f.meta?.tags || []).length ? `<div class="fz-tags">${it.f.meta.tags.map((id) => tags.find((t) => t.id === id)).filter(Boolean).map((t) => `<i style="background:${esc(t.color)}" title="${esc(t.name)}"></i>`).join("")}</div>` : ""}<div class="fz-sub">${esc(it.sub)}</div></div>`).join("")}</div>`;
    const list = items.map((it) => `<div class="row tappable with-avatar fz-row ${selCls(it)}" ${open(it)} ${drop(it)} ${dragAttr(it)}>
        <div class="fz-mini">${it.type === "folder" ? (it.style && (it.style.color || it.style.icon) ? customFolder(it.style) : folderSvg(it.kind)) : fileIcon(it.f) + plusBadge(it.f)}</div>
        <div class="body"><div class="name">${esc(it.name)}</div><div class="sub">${esc(it.sub)}${it.type === "file" && it.f.created_at ? " · " + esc(new Date(it.f.created_at * 1000).toLocaleDateString(Y.state.me.lang)) : ""}</div></div></div>`).join("");
    const inboxBar = inInbox ? `<div class="banner"><div class="body"><b>${esc(T("drive.inbox_title"))}</b>${esc(T("drive.inbox_hint"))}</div>
      <button class="btn" data-keepall>${esc(T("drive.keep_all"))}</button></div>` : "";
    const sysHere = !path.includes("/") && sys[path];
    root.innerHTML = `<div class="page">${Y.bar(inMusic ? T("drive.music_folder") : inInbox ? T("drive.inbox") : inBooks ? T("app.books.title") : sysHere ? sys[path][1] : path ? base(path) : T("app.drive.title"), {
        subtitle: T("drive.usage", { size: Y.fmtSize(drive.usage), n: drive.items.length + music.items.length }),
        actions: Y.iconBtn("upload", 'data-up aria-label="upload"') })}
      <form class="searchbar" data-search><input name="q" value="${esc(query)}" placeholder="${esc(T("drive.search"))}" enterkeyhint="search"></form>
      <div class="drive-tools"><div class="crumb-path">${crumbs.map(([p, n], i) => `<button class="chip-btn ${i === crumbs.length - 1 ? "on" : ""}" data-open="${esc(p)}" ${p !== INBOX ? `data-drop="${esc(p)}"` : ""}>${esc(n)}</button>`).join("")}</div>
        ${path && !inMusic && !inInbox && !inBooks && !sysHere ? Y.iconBtn("edit", 'data-editfolder aria-label="rename"') : ""}${inMusic || inInbox || inBooks ? "" : Y.iconBtn("folder", 'data-newfolder aria-label="new folder"')}
        ${Y.iconBtn("sort", 'data-sort aria-label="sort"')}${Y.iconBtn(view === "grid" ? "list" : "t_menu", 'data-view aria-label="view"')}
        <button class="icon-btn ${selecting ? "on" : ""}" data-select aria-label="select">${Y.svg("select")}</button></div>
      ${tags.length ? `<div class="chips tag-chips"><button class="chip-btn ${tagFilter ? "" : "on"}" data-tag="">${esc(T("drive.all_files"))}</button>
        ${tags.map((t) => `<button class="chip-btn ${tagFilter === t.id ? "on" : ""}" data-tag="${esc(t.id)}"><i class="dot" style="background:${esc(t.color)}"></i>${esc(t.name)}</button>`).join("")}</div>` : ""}
      ${inboxBar}
      <div class="section ${view === "grid" ? "finder-wrap" : ""}">${items.length ? (view === "grid" ? grid : list)
        : K.emptyState({ icon: query ? "search" : "t_drive", title: query ? T("drive.nothing_found") : T("drive.empty"), text: query ? "" : T("drive.empty_hint") })}</div>
      ${selecting ? `<div class="selbar"><span>${esc(T("drive.selected_n", { n: selected.size }))}</span>
        <button data-selall>${Y.svg(selected.size && items.filter((it) => it.type === "file").every((it) => selected.has(it.f.id)) ? "close" : "done_all")}<small>${esc(T(selected.size && items.filter((it) => it.type === "file").every((it) => selected.has(it.f.id)) ? "drive.select_none" : "drive.select_all"))}</small></button>
        <button data-bulk="move" ${selected.size ? "" : "disabled"}>${Y.svg("move")}<small>${esc(T("drive.move"))}</small></button>
        <button data-bulk="send" ${selected.size ? "" : "disabled"}>${Y.svg("send")}<small>${esc(T("drive.send_short"))}</small></button>
        <button data-bulk="delete" class="danger" ${selected.size ? "" : "disabled"}>${Y.svg("del")}<small>${esc(T("common.delete"))}</small></button>
        <button data-select>${Y.svg("close")}</button></div>` : ""}
      <input type="file" id="drv-up" hidden multiple ${inMusic ? 'accept="audio/*"' : ""}></div>`;

    root.querySelector(".tag-chips")?.addEventListener("click", (e) => { const t = e.target.closest("[data-tag]"); if (t) { e.stopPropagation(); tagFilter = t.dataset.tag; Y.haptic("select"); Y.refresh(); } });
    root.querySelector("[data-search]").onsubmit = (e) => { e.preventDefault(); query = e.target.q.value.trim(); Y.refresh(); };
    root.querySelector("#drv-up").onchange = (e) => { upFiles([...e.target.files]); e.target.value = ""; };
    Y.dropFiles(root, (files) => upFiles(inMusic ? files.filter((f) => /^audio\//.test(f.type) || /\.(mp3|m4a|flac|ogg|wav|opus)$/i.test(f.name)) : files));
    async function upFiles(picked) {
      if (!picked.length) return;
      const list = inMusic ? picked : await Y.preparePhotos(picked), dest = inMusic || inInbox || inBooks ? "" : path;
      if (!list.length) return;
      const big = list.filter((f) => f.size > 20 * 1024 * 1024);
      if (big.length && !Y.has("storage")) {                     // over 20 MB needs Storage+
        if (await Y.confirmDialog(T("drive.need_plus_t"), T("drive.need_plus", { name: big[0].name }), T("drive.see_plus"))) Y.go("#/store/storage");
      }
      const jobs = list.map((f) => f.size > 20 * 1024 * 1024
        ? (Y.has("storage") ? Y.uploadBig(f, { folder: dest, kind: inMusic ? "music" : "drive" }).catch(() => null) : null)
        : Y.upload(`/api/files?kind=${inMusic ? "music" : "drive"}&name=${encodeURIComponent(f.name)}&folder=${encodeURIComponent(dest)}`, f).catch(() => null));
      const done = await Promise.all(jobs);
      if (done.some(Boolean)) { Y.haptic("ok"); Y.refresh(); }
    }

    // ---- moving (drag & drop, the Move action, keeping inbox files) ----
    const all = [...drive.items, ...music.items, ...bookFiles];
    async function moveTo(dragKey, target) {
      const [kind, id] = dragKey.split(/:(.+)/);
      if (kind === "file") {
        const f = all.find((x) => x.id === id);
        if (!f) return false;
        if (target === MUSIC) { if (!isAudio(f)) { Y.snackbar(T("drive.only_audio")); return false; } await Y.api(`/api/files/${f.id}`, { method: "PATCH", body: { kind: "music", folder: "" } }); }
        else if (f.meta?.inbox) await Y.api(`/api/files/${f.id}/keep`, { method: "POST", body: { folder: target } });
        else await Y.api(`/api/files/${f.id}`, { method: "PATCH", body: { kind: "drive", folder: target } });
      } else {
        if (target === MUSIC || target === id || target.startsWith(id + "/") || parent(id) === target) return false;
        const np = (target ? target + "/" : "") + base(id);
        await Y.api("/api/folders/rename", { method: "POST", body: { old: id, new: np } });
        for (const d of folderDocs.filter((d) => d.path === id || d.path.startsWith(id + "/"))) await foldersDb.put(d.id, { ...fstyle(d), path: np + d.path.slice(id.length) });
      }
      return true;
    }
    const folderOptions = () => [["", "/ " + T("app.drive.title")], ...[...allPaths].sort().map((p) => [p, "/ " + p])];

    // ---- drag & drop: long-press on touch, drag on mouse ----
    let drag = null, pressTimer = null, start = null, suppressClick = false;
    const targetAt = (x, y) => document.elementFromPoint(x, y)?.closest("[data-drop]");
    function begin(el, x, y) {
      const r = el.getBoundingClientRect();
      const ghost = el.cloneNode(true);
      ghost.classList.add("fz-item", "fz-ghost");
      const id = el.dataset.drag.split(/:(.+)/)[1];
      if (selected.size > 1 && selected.has(id)) ghost.insertAdjacentHTML("beforeend", `<b class="fz-count">${selected.size}</b>`);
      document.body.appendChild(ghost);
      drag = { key: el.dataset.drag, el, ghost, over: null, dx: Math.min(x - r.left, 90), dy: Math.min(y - r.top, 90) };
      el.classList.add("fz-dragging");
      Y.haptic("medium");
      move(x, y);
    }
    function move(x, y) {
      if (!drag) return;
      drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
      const t = targetAt(x, y);
      if (drag.over !== t) { drag.over?.classList.remove("fz-over"); drag.over = t && t !== drag.el ? t : null; drag.over?.classList.add("fz-over"); }
    }
    async function end() {
      clearTimeout(pressTimer);
      if (!drag) return;
      const { key, el, ghost, over } = drag;
      drag = null; suppressClick = true;
      ghost.remove(); el.classList.remove("fz-dragging"); over?.classList.remove("fz-over");
      const id = key.split(/:(.+)/)[1];
      const keys = key.startsWith("file:") && selected.has(id) ? [...selected].map((x) => "file:" + x) : [key];
      let ok = false;
      if (over) for (const k of keys) ok = (await moveTo(k, over.dataset.drop)) || ok;
      if (ok) {
        selected.clear(); Y.haptic("ok");
        Y.snackbar(T("drive.moved", { name: over.dataset.drop === MUSIC ? T("drive.music_folder") : (base(over.dataset.drop) || T("app.drive.title")) }));
        Y.refresh();
      }
    }
    const zone = root.querySelector(".page");
    zone.addEventListener("touchstart", (e) => {
      const el = e.target.closest("[data-drag]"); if (!el) return;
      const t = e.touches[0]; start = [t.clientX, t.clientY];
      pressTimer = setTimeout(() => begin(el, start[0], start[1]), 320);
    }, { passive: true });
    zone.addEventListener("touchmove", (e) => {
      const t = e.touches[0];
      if (drag) { e.preventDefault(); move(t.clientX, t.clientY); return; }
      if (start && Math.hypot(t.clientX - start[0], t.clientY - start[1]) > 10) clearTimeout(pressTimer);
    }, { passive: false });
    zone.addEventListener("touchend", end);
    zone.addEventListener("touchcancel", end);
    zone.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-drag]")) e.preventDefault(); });
    zone.addEventListener("mousedown", (e) => {
      const el = e.target.closest("[data-drag]"); if (!el || e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY;
      const mm = (ev) => { if (!drag && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) begin(el, ev.clientX, ev.clientY); else move(ev.clientX, ev.clientY); };
      const mu = () => { document.removeEventListener("mousemove", mm); document.removeEventListener("mouseup", mu); end(); };
      document.addEventListener("mousemove", mm); document.addEventListener("mouseup", mu);
    });

    root.onclick = async (e) => {
      if (suppressClick) { suppressClick = false; return; }
      if (e.target.closest("[data-up]")) return root.querySelector("#drv-up").click();
      if (e.target.closest("[data-select]")) { selecting = !selecting; selected.clear(); Y.haptic("light"); return Y.refresh(); }
      if (e.target.closest("[data-selall]")) {                   // every file in this folder (or nothing, when all are chosen)
        const ids = items.filter((it) => it.type === "file").map((it) => it.f.id);
        const all = ids.length && ids.every((id) => selected.has(id));
        selected.clear(); if (!all) ids.forEach((id) => selected.add(id));
        Y.haptic("select"); return Y.refresh();
      }
      if (e.target.closest("[data-view]")) { view = view === "grid" ? "list" : "grid"; remember(); return Y.refresh(); }
      if (e.target.closest("[data-sort]")) {
        const k = await Y.menu(e.target.closest("button"), [["name", T("drive.by_name")], ["date", T("drive.by_date")], ["size", T("drive.by_size")]].map(([key, label]) => ({ key, label: (sortBy === key ? "✓ " : "") + label })));
        if (k) { sortBy = k; remember(); Y.refresh(); }
        return;
      }
      if (e.target.closest("[data-keepall]")) {
        const n = await Y.form(T("drive.keep_all"), [{ key: "folder", label: T("drive.folder"), type: "select", options: folderOptions() }], { folder: "" }, { ok: T("drive.keep") });
        if (!n) return;
        for (const f of inbox) await Y.api(`/api/files/${f.id}/keep`, { method: "POST", body: { folder: n.folder } });
        Y.haptic("ok"); Y.snackbar(T("drive.kept_n", { n: inbox.length })); path = n.folder; return Y.refresh();
      }
      const bulk = e.target.closest("[data-bulk]");
      if (bulk) {
        const chosen = all.filter((f) => selected.has(f.id));
        if (bulk.dataset.bulk === "move") {
          const n = await Y.form(T("drive.move"), [{ key: "folder", label: T("drive.folder"), type: "select", options: folderOptions() }], { folder: path === INBOX || path === MUSIC ? "" : path });
          if (!n) return;
          for (const f of chosen) await moveTo("file:" + f.id, n.folder);
          Y.snackbar(T("drive.moved", { name: base(n.folder) || T("app.drive.title") }));
        }
        if (bulk.dataset.bulk === "send") { for (const f of chosen) await Y.api(`/api/files/${f.id}/send`, { method: "POST" }); Y.snackbar(T("drive.sent")); }
        if (bulk.dataset.bulk === "delete") {
          if (!(await Y.confirmDialog(T("drive.delete_q"), T("drive.selected_n", { n: chosen.length }), T("common.delete"), true))) return;
          for (const f of chosen) await Y.api(`/api/files/${f.id}`, { method: "DELETE" });
        }
        Y.haptic("ok"); selected.clear(); selecting = false; return Y.refresh();
      }
      if (selecting) {
        const pick = e.target.closest("[data-file]");
        if (pick) { const id = pick.dataset.file; selected.has(id) ? selected.delete(id) : selected.add(id); Y.haptic("select"); return Y.refresh(); }
      }
      if (e.target.closest("[data-newfolder]")) {
        const v = await folderForm(T("drive.new_folder"));
        if (v) { await foldersDb.create({ path: (path ? path + "/" : "") + v.name, color: v.color, icon: v.icon }); Y.refresh(); }
        return;
      }
      if (e.target.closest("[data-editfolder]")) return editFolder(folderDocs, countIn);
      const op = e.target.closest("[data-open]");
      if (op) { path = op.dataset.open; query = ""; selected.clear(); return Y.refresh(); }
      const el = e.target.closest("[data-file]");
      if (el) return openFile(all.find((x) => x.id === el.dataset.file), { music: music.items, moveTo, folderOptions, tags });
    };
  }

  async function editFolder(folderDocs, countIn) {
    const doc = folderDocs.find((d) => d.path === path);
    const v = await folderForm(base(path), { name: base(path), ...fstyle(doc), del: true });
    if (v === "__delete__") {
      const n = countIn(path);
      if (n && !(await Y.confirmDialog(T("drive.delete_folder_q"), T("drive.delete_folder_hint", { n }), T("common.delete"), true))) return;
      await Y.api("/api/folders/rename", { method: "POST", body: { old: path, new: parent(path) } });   // contents move one level up
      for (const d of folderDocs.filter((d) => d.path === path)) await foldersDb.del(d.id);
      for (const d of folderDocs.filter((d) => d.path.startsWith(path + "/"))) await foldersDb.put(d.id, { ...fstyle(d), path: (parent(path) ? parent(path) + "/" : "") + d.path.slice(path.length + 1) });
      path = parent(path);
    } else if (v) {
      const np = (parent(path) ? parent(path) + "/" : "") + v.name;
      if (np !== path) await Y.api("/api/folders/rename", { method: "POST", body: { old: path, new: np } });
      for (const d of folderDocs.filter((d) => d.path === path || d.path.startsWith(path + "/"))) await foldersDb.put(d.id, { ...(d.path === path ? { color: v.color, icon: v.icon } : fstyle(d)), path: np + d.path.slice(path.length) });
      if (!doc) await foldersDb.create({ path: np, color: v.color, icon: v.icon });      // a folder that existed only through its files
      path = np;
    }
    Y.refresh();
  }

  /** Viewer with actions: photos, video, audio (the music player), PDF and text inline; anything else downloads. */
  /** Tags of a file: tick the ones it has, or make a new one (name + colour). */
  async function editTags(f, tags) {
    let on = new Set(f.meta?.tags || []);
    const res = await Y.sheet(`<h3>${esc(T("drive.tags"))}</h3><div class="small" style="margin-bottom:8px">${esc(T("drive.tags_hint"))}</div>
      <div class="sheet-list" data-tl>${tags.map((t) => `<div class="row tappable" data-t="${esc(t.id)}"><i class="dot big" style="background:${esc(t.color)}"></i><div class="body"><div class="name">${esc(t.name)}</div></div>
        <div class="value">${on.has(t.id) ? Y.svg("check") : ""}</div></div>`).join("")}</div>
      <form class="tag-new" data-new><input name="n" placeholder="${esc(T("drive.new_tag"))}" maxlength="24" autocomplete="off">
        <div class="swatches">${TAGC.map((c, i) => `<button type="button" class="swatch ${i ? "" : "on"}" data-c="${c}" style="background:${c}"></button>`).join("")}</div><button class="btn">${esc(T("common.add"))}</button></form>
      <div class="buttons"><button class="btn flat" data-v="1">${esc(T("home.done"))}</button></div>`,
    { onOpen: (box, close) => {
      let color = TAGC[0];
      box.addEventListener("click", (e) => {
        const c = e.target.closest("[data-c]"); if (c) { color = c.dataset.c; box.querySelectorAll("[data-c]").forEach((x) => x.classList.toggle("on", x === c)); return; }
        const r = e.target.closest("[data-t]"); if (r) { on.has(r.dataset.t) ? on.delete(r.dataset.t) : on.add(r.dataset.t); r.querySelector(".value").innerHTML = on.has(r.dataset.t) ? Y.svg("check") : ""; Y.haptic("select"); return; }
        if (e.target.closest('[data-v="1"]')) close([...on]);
      });
      box.querySelector("[data-new]").onsubmit = async (e) => {
        e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return;
        const t = await tagsDb.create({ name: n, color }); tags.push({ id: t.id, name: n, color }); on.add(t.id);
        box.querySelector("[data-tl]").insertAdjacentHTML("beforeend", `<div class="row tappable" data-t="${esc(t.id)}"><i class="dot big" style="background:${esc(color)}"></i><div class="body"><div class="name">${esc(n)}</div></div><div class="value">${Y.svg("check")}</div></div>`);
        e.target.n.value = "";
      };
    } });
    if (!res) return false;
    await Y.api(`/api/files/${f.id}`, { method: "PATCH", body: { meta: { tags: res } } });
    return true;
  }

  async function openFile(f, { music, moveTo, folderOptions, tags = [] }) {
    if (f.meta?.tg_only) {                          // over 20 MB sent through the bot: Telegram keeps it, YanOS can send it back
      const k = await Y.actionSheet(f.name, [{ key: "tg", label: T("books.share_tg"), sub: T("drive.tg_only"), icon: K.G.send },
        { key: "tags", label: T("drive.tags"), icon: K.G.flag }, { key: "del", label: T("common.delete"), icon: K.G.del, danger: true }]);
      if (k === "tg") { const r = await Y.api(`/api/files/${f.id}/send`, { method: "POST" }); Y.snackbar(r.ok ? T("books.sent_tg") : T("drive.plus_locked_t")); }
      if (k === "tags" && await editTags(f, tags)) Y.refresh();
      if (k === "del" && await Y.confirmDialog(T("drive.delete_q"), f.name, T("common.delete"), true)) { await Y.api(`/api/files/${f.id}`, { method: "DELETE" }); Y.refresh(); }
      return;
    }
    if (f.meta?.parts && !Y.has("storage")) {
      if (await Y.confirmDialog(T("drive.plus_locked_t"), T("drive.plus_locked", { name: f.name }), T("drive.see_plus"))) Y.go("#/store/storage");
      return;
    }
    if (f.kind === "books") {                      // a book opens in the reader (where it was left)
      const b = (await Y.docs("books", "shelf").list().catch(() => [])).find((x) => x.orig === f.id && x.status === "ready");
      if (b) return Y.go(`#/a/books/read/${encodeURIComponent(b.id)}`);
    }
    if (!f) return;
    if (f.kind === "music" || (isAudio(f) && !f.meta?.inbox)) {
      const list = f.kind === "music" ? music : [f];
      window.YanPlayer.setQueue(list, Math.max(0, list.findIndex((x) => x.id === f.id))); return;
    }
    const url = `/api/files/${f.id}/content`;
    let inner = "";
    if (isImage(f)) inner = `<img src="${url}" alt="">`;
    else if (isVideo(f)) inner = `<video src="${url}" controls playsinline autoplay></video>`;
    else if (isPdf(f)) inner = `<iframe src="${url}" title="pdf"></iframe>`;
    else if (isText(f) && f.size < 2e6) inner = `<pre>${esc(await fetch(url, { credentials: "same-origin" }).then((r) => r.text()).catch(() => ""))}</pre>`;
    const v = document.createElement("div");
    v.className = "viewer";
    v.innerHTML = `<div class="viewer-top"><div class="name">${esc(f.name)}<div class="small">${esc(Y.fmtSize(f.size))}</div></div>
      ${f.meta?.inbox ? `<button class="btn" data-va="keep">${esc(T("drive.keep"))}</button>` : ""}
      <button class="icon-btn" data-va="download" aria-label="download">${K.icon("download")}</button>
      <button class="icon-btn" data-va="more" aria-label="more">${K.icon("more")}</button>
      <button class="icon-btn" data-va="close" aria-label="close">${K.icon("close")}</button></div>
      <div class="viewer-body">${inner || K.emptyState({ icon: "note", title: f.name, text: T("drive.no_preview") })}</div>`;
    document.body.appendChild(v);
    const close = () => { v.remove(); Y.popBack(close); };
    Y.pushBack(close);
    v.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-va]")?.dataset.va;
      if (!a) { if (e.target === v.querySelector(".viewer-body")) close(); return; }
      if (a === "close") return close();
      if (a === "download") {
        const full = location.origin + url + "?download=1";
        if (Y.inTelegram && Y.tg.downloadFile) { try { Y.tg.downloadFile({ url: full, file_name: f.name }); return; } catch (er) { /* old client */ } }
        Y.openLink(full); return;
      }
      if (a === "keep") {
        const n = await Y.form(T("drive.keep"), [{ key: "folder", label: T("drive.folder"), type: "select", options: folderOptions() }], { folder: "" }, { ok: T("drive.keep") });
        if (!n) return;
        await moveTo("file:" + f.id, n.folder); close(); Y.haptic("ok"); Y.snackbar(T("drive.kept_n", { n: 1 })); return Y.refresh();
      }
      if (a === "more") {
        const k = await Y.menu(e.target.closest("button"), [{ key: "send", label: T("drive.send"), icon: K.G.send },
          ...(Y.has("chat") && !f.meta?.parts ? [{ key: "chat", label: T("books.share_chat"), icon: K.G.t_chat }] : []),
          { key: "tags", label: T("drive.tags"), icon: K.G.flag }, { key: "rename", label: T("drive.rename"), icon: K.G.edit },
          { key: "move", label: T("drive.move"), icon: K.G.move }, "-", { key: "delete", label: T("common.delete"), icon: K.G.del, danger: true }]);
        if (k === "send") { const r = await Y.api(`/api/files/${f.id}/send`, { method: "POST" }); Y.snackbar(r.ok === false ? T("drive.too_big_tg") : T("drive.sent")); }
        if (k === "chat") { await Y.loadApp("chat"); await Y.shareToChat(f.id); }
        if (k === "tags" && await editTags(f, tags)) { close(); Y.refresh(); }
        if (k === "rename") {
          const n = await Y.form(T("drive.rename"), [{ key: "name", label: T("drive.name"), required: true }], f);
          if (n) { await Y.api(`/api/files/${f.id}`, { method: "PATCH", body: n }); close(); Y.refresh(); }
        }
        if (k === "move") {
          const n = await Y.form(T("drive.move"), [{ key: "folder", label: T("drive.folder"), type: "select", options: folderOptions() }], { folder: f.folder });
          if (n) { await moveTo("file:" + f.id, n.folder); close(); Y.refresh(); }
        }
        if (k === "delete" && await Y.confirmDialog(T("drive.delete_q"), f.name, T("common.delete"), true)) {
          await Y.api(`/api/files/${f.id}`, { method: "DELETE" }); close(); Y.refresh();
        }
      }
    });
  }
  Y.apps.drive = { render };
})();
