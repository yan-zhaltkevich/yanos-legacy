// Link library: categories with sub-categories (a path at the top, like on Drive), favourites, tags, search, sorting
// by name / recently added / most opened, and a Home widget with the favourite links.
// Data: docs links/cats ({name, parent}), links/links ({url, title, cat, tags, note, fav, opens, last}).
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const cats = Y.docs("links", "cats"), links = Y.docs("links", "links");
  let cat = "", tag = "", q = "", sort = "name";
  try { sort = localStorage.getItem("yanos-links-sort") || "name"; } catch (e) {}

  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
  const chain = (c, all) => { const out = []; let x = c, guard = 0; while (x && guard++ < 10) { out.unshift(x); x = all.find((y) => y.id === x.parent); } return out; };
  const path = (c, all) => chain(c, all).map((x) => x.name).join(" › ");
  const descendants = (id, all) => { const out = new Set([id]); let added = true; while (added) { added = false; for (const c of all) if (c.parent && out.has(c.parent) && !out.has(c.id)) { out.add(c.id); added = true; } } return out; };
  const tagsOf = (l) => (l.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
  const letter = (l) => `<div class="avatar ln-av c${(host(l.url).length) % 7}">${esc((host(l.url)[0] || "?").toUpperCase())}</div>`;

  async function render(root, ctx) {
    const [cs, ls] = await Promise.all([cats.list(), links.list()]);
    if (cat && !cs.some((c) => c.id === cat)) cat = "";
    const inCat = cat ? descendants(cat, cs) : null;
    const tags = [...new Set(ls.flatMap(tagsOf))].sort();
    const order = { name: (a, b) => (a.title || a.url).localeCompare(b.title || b.url), recent: (a, b) => (b._created || 0) - (a._created || 0), opens: (a, b) => (b.opens || 0) - (a.opens || 0) || (b.last || 0) - (a.last || 0) };
    const shown = ls.filter((l) => (!inCat || inCat.has(l.cat)) && (!tag || tagsOf(l).includes(tag))
      && (!q || `${l.title} ${l.url} ${l.note || ""} ${l.tags || ""}`.toLowerCase().includes(q.toLowerCase()))).sort(order[sort] || order.name);
    const favs = !cat && !q && !tag ? ls.filter((l) => l.fav).sort(order.name) : [];
    const children = cs.filter((c) => (c.parent || "") === cat).sort((a, b) => a.name.localeCompare(b.name));
    const current = cs.find((c) => c.id === cat);
    const count = (c) => ls.filter((l) => descendants(c.id, cs).has(l.cat)).length;
    const row = (l) => `<div class="row tappable with-avatar ln-row" data-link="${esc(l.id)}">${letter(l)}
        <div class="body"><div class="name">${esc(l.title || host(l.url))}</div>
        <div class="sub">${esc([host(l.url), !cat && l.cat ? path(cs.find((c) => c.id === l.cat) || {}, cs) : "", tagsOf(l).length ? "#" + tagsOf(l).join(" #") : ""].filter(Boolean).join(" · "))}</div></div>
        <button class="icon-btn ln-fav ${l.fav ? "on" : ""}" data-fav="${esc(l.id)}" aria-label="favourite">${Y.svg("star")}</button>${Y.iconBtn("edit", `data-edit="${esc(l.id)}"`)}</div>`;
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: T("links.count", { n: ls.length }), actions: current ? Y.iconBtn("edit", 'data-editcat aria-label="edit"') : "" })}
      <form class="searchbar" data-s><span>${Y.svg("search")}</span><input name="q" value="${esc(q)}" placeholder="${esc(T("links.search"))}"></form>
      <div class="ln-crumbs"><button class="${cat ? "" : "here"}" data-cat="">${Y.svg("t_links")}${esc(ctx.title)}</button>
        ${current ? chain(current, cs).map((c) => `${Y.svg("right")}<button class="${c.id === cat ? "here" : ""}" data-cat="${esc(c.id)}" title="${esc(c.name)}">${Y.svg("folder")}${esc(c.name)}</button>`).join("") : ""}</div>
      ${children.length || true ? `<div class="ln-folders">${children.map((c) => `<button class="ln-folder" data-cat="${esc(c.id)}">${Y.svg("folder")}<b>${esc(c.name)}</b><small>${esc(T("links.n", { n: count(c) }))}</small></button>`).join("")}
        <button class="ln-folder add" data-newcat>${Y.svg("add")}<b>${esc(T("links.category"))}</b><small>${esc(current ? T("links.inside", { name: current.name }) : T("links.top"))}</small></button></div>` : ""}
      ${tags.length ? `<div class="chips" style="padding-top:0">${tags.map((t) => `<button class="chip-btn ${tag === t ? "on" : ""}" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>` : ""}
      ${favs.length ? `<div class="section">${Y.ui.sectionHead(T("links.favs"))}${favs.map(row).join("")}</div>` : ""}
      <div class="section">${Y.ui.sectionHead(current ? current.name : T("links.all"), `<select class="chip-select" data-sort>${[["name", "links.s_name"], ["recent", "links.s_recent"], ["opens", "links.s_opens"]].map(([k, l]) => `<option value="${k}" ${sort === k ? "selected" : ""}>${esc(T(l))}</option>`).join("")}</select>`)}
        ${shown.map(row).join("") || Y.empty(T("links.empty"))}</div>
      <button class="fab" data-new>${Y.svg("add")}</button></div>`;
    root.querySelector("[data-s]").onsubmit = (e) => { e.preventDefault(); q = e.target.q.value.trim(); render(root, ctx); };
    root.onchange = (e) => { if (e.target.matches("[data-sort]")) { sort = e.target.value; try { localStorage.setItem("yanos-links-sort", sort); } catch (err) {} render(root, ctx); } };
    const catOptions = [["", "—"], ...cs.map((c) => [c.id, path(c, cs)]).sort((a, b) => a[1].localeCompare(b[1]))];
    const linkForm = (title, v, del) => Y.form(title, [
      { key: "url", label: "URL", type: "url", required: true, placeholder: "https://" },
      { key: "title", label: T("links.title") }, { key: "cat", label: T("links.category"), type: "select", options: catOptions },
      { key: "tags", label: T("links.tags"), hint: T("links.tags_hint") }, { key: "note", label: T("links.note"), type: "textarea", rows: 2 },
      { key: "fav", label: T("links.fav"), type: "checkbox" },
    ], v, { danger: del ? T("common.delete") : null });
    root.onclick = async (e) => {
      const c = e.target.closest("[data-cat]");
      if (c) { cat = c.dataset.cat; tag = ""; Y.haptic("select"); return render(root, ctx); }
      const t = e.target.closest("[data-tag]");
      if (t) { tag = tag === t.dataset.tag ? "" : t.dataset.tag; return render(root, ctx); }
      const fv = e.target.closest("[data-fav]");
      if (fv) { const l = ls.find((x) => x.id === fv.dataset.fav); await links.put(l.id, { ...l, fav: !l.fav }); Y.haptic("select"); return render(root, ctx); }
      const ed = e.target.closest("[data-edit]");
      if (ed) {
        const l = ls.find((x) => x.id === ed.dataset.edit);
        const v = await linkForm(T("links.edit"), l, true);
        if (v === "__delete__") await links.del(l.id); else if (v) await links.put(l.id, { ...l, ...v, url: fixUrl(v.url) });
        return render(root, ctx);
      }
      const ln = e.target.closest("[data-link]");
      if (ln) { const l = ls.find((x) => x.id === ln.dataset.link); open(l); return; }
      if (e.target.closest("[data-new]")) {
        const v = await linkForm(T("links.add"), { cat });
        if (v) { await links.create({ ...v, url: fixUrl(v.url) }); Y.haptic("ok"); render(root, ctx); }
      }
      if (e.target.closest("[data-newcat]")) {
        const v = await Y.form(T("links.new_category"), [{ key: "name", label: T("links.category_name"), required: true }]);
        if (v) { await cats.create({ name: v.name, parent: cat }); render(root, ctx); }
      }
      if (e.target.closest("[data-editcat]")) {
        const v = await Y.form(T("links.category"), [{ key: "name", label: T("links.category_name"), required: true }], current, { danger: T("common.delete") });
        if (v === "__delete__") {
          if (await Y.confirmDialog(T("links.delete_category"), T("links.delete_category_q"), T("common.delete"), true)) {
            for (const l of ls.filter((x) => x.cat === current.id)) await links.put(l.id, { ...l, cat: current.parent || "" });
            for (const ch of cs.filter((x) => x.parent === current.id)) await cats.put(ch.id, { ...ch, parent: current.parent || "" });
            await cats.del(current.id); cat = current.parent || "";
          }
        } else if (v) await cats.put(current.id, { ...current, name: v.name });
        render(root, ctx);
      }
    };
  }
  /** Open a link and count it (for "most opened"). */
  function open(l) {
    Y.openLink(l.url);
    links.put(l.id, { ...l, opens: (l.opens || 0) + 1, last: Math.floor(Date.now() / 1000) }).catch(() => {});
  }
  /** The Home widget: favourite links (or the most opened ones) as tiles. */
  async function widget() {
    const ls = await links.list().catch(() => []);
    let pick = ls.filter((l) => l.fav);
    if (!pick.length) pick = ls.filter((l) => l.opens).sort((a, b) => (b.opens || 0) - (a.opens || 0));
    pick = pick.slice(0, 8);
    if (!pick.length) return "";
    return `<div class="section">${Y.ui.sectionHead(T("links.favs"))}<div class="ln-tiles">${pick.map((l) => `<button class="ln-tile" data-wlink="${esc(l.id)}">${letter(l)}<span>${esc(l.title || host(l.url))}</span></button>`).join("")}</div>
      <button class="home-more" data-go="#/a/links">${esc(T("links.open_all"))}</button></div>`;
  }
  async function widgetClick(id) { const l = (await links.list()).find((x) => x.id === id); if (l) open(l); }
  const fixUrl = (u) => (/^https?:\/\//i.test(u) ? u : "https://" + u);
  Y.apps.links = { render, widget, widgetClick };
})();
