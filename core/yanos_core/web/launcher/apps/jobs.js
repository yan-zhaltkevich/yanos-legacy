// Job search, stage 1: search hh.ru by country, remote and salary; save vacancies;
// track applications (saved → applied → interview → offer / refused) with notes.
// Data: docs jobs/saved ({vid, title, company, city, salary, url, source, status, note}).
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const saved = Y.docs("jobs", "saved");
  const AREAS = [["", "all"], ["113", "ru"], ["40", "kz"], ["16", "by"], ["5", "ua"], ["9", "az"], ["28", "ge"], ["48", "kg"], ["97", "uz"]];
  const STATUS = ["saved", "applied", "interview", "offer", "refused"];
  let tab = "search", q = { text: "", area: "", remote: false, salary: "" }, res = null, page = 0;

  const card = (v, mine) => `<div class="row with-icon" style="align-items:flex-start">
      <div class="body"><div class="name">${esc(v.title)}</div>
        <div class="sub">${esc([v.company, v.city, v.salary, v.remote ? T("jobs.remote") : ""].filter(Boolean).join(" · "))}</div>
        ${v.snippet ? `<div class="sub" style="margin-top:4px">${esc(v.snippet)}</div>` : ""}
        ${mine ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${STATUS.map((s) => `<button class="chip ${mine.status === s ? "on" : ""}" data-st="${s}" data-id="${esc(mine.id)}">${esc(T(`jobs.s_${s}`))}</button>`).join("")}</div>
          ${mine.note ? `<div class="sub">📝 ${esc(mine.note)}</div>` : ""}` : ""}
      </div>
      <div class="value" style="display:flex;flex-direction:column;gap:6px">
        <a class="btn flat small" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(T("jobs.open"))}</a>
        ${mine ? `<button class="btn flat small" data-note="${esc(mine.id)}">${esc(T("jobs.note"))}</button><button class="btn flat small" data-del="${esc(mine.id)}">✕</button>`
               : `<button class="btn small" data-save="${esc(v.id)}">${esc(T("jobs.save"))}</button>`}
      </div></div>`;

  async function render(root, ctx) {
    const mine = await saved.list();
    const savedIds = new Set(mine.map((m) => m.vid));
    const tabs = `<div class="segmented" style="margin:8px 16px">${["search", "tracker"].map((t) => `<button class="${tab === t ? "on" : ""}" data-tab="${t}">${esc(T(`jobs.t_${t}`))}${t === "tracker" ? ` (${mine.length})` : ""}</button>`).join("")}</div>`;
    let body = "";
    if (tab === "search") {
      body = `<form data-f class="section" style="padding:0 16px">
          <div class="field"><input name="text" value="${esc(q.text)}" placeholder="${esc(T("jobs.query"))}"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <select name="area">${AREAS.map(([id, k]) => `<option value="${id}" ${q.area === id ? "selected" : ""}>${esc(T(`jobs.a_${k}`))}</option>`).join("")}</select>
            <input name="salary" type="number" min="0" value="${esc(q.salary)}" placeholder="${esc(T("jobs.salary_from"))}" style="width:140px">
            <label class="small"><input type="checkbox" name="remote" ${q.remote ? "checked" : ""}> ${esc(T("jobs.remote"))}</label>
            <button class="btn">${esc(T("jobs.find"))}</button></div></form>
        ${res ? `<div class="section"><div class="section-title">${esc(T("jobs.found", { n: res.found }))} · hh.ru</div>
          ${res.items.filter((v) => !savedIds.has(v.id)).map((v) => card(v)).join("") || Y.empty(T("jobs.nothing"))}
          ${res.pages > page + 1 ? `<button class="home-more" data-more>${esc(T("jobs.more"))}</button>` : ""}</div>` : `<div class="small" style="padding:8px 16px">${esc(T("jobs.hint"))}</div>`}`;
    } else {
      body = STATUS.map((s) => { const l = mine.filter((m) => (m.status || "saved") === s); return l.length ? `<div class="section"><div class="section-title">${esc(T(`jobs.s_${s}`))} · ${l.length}</div>${l.map((m) => card(m, m)).join("")}</div>` : ""; }).join("")
        || Y.empty(T("jobs.no_saved"));
    }
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}${tabs}${body}</div>`;
    const f = root.querySelector("[data-f]");
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      q = { text: f.text.value.trim(), area: f.area.value, remote: f.remote.checked, salary: f.salary.value };
      page = 0;
      try { res = await search(); } catch (err) { res = null; Y.snackbar(err.message === "hh_token_needed" ? T("jobs.token_needed") : err.message, 6000); }
      render(root, ctx);
    };
    root.onclick = async (e) => {
      const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; return render(root, ctx); }
      if (e.target.closest("[data-more]")) { page++; const r = await search(); res = { ...r, items: res.items.concat(r.items) }; return render(root, ctx); }
      const sv = e.target.closest("[data-save]");
      if (sv) { const v = res.items.find((x) => x.id === sv.dataset.save); await saved.create({ vid: v.id, title: v.title, company: v.company, city: v.city, salary: v.salary, url: v.url, source: v.source, remote: v.remote, snippet: v.snippet, status: "saved", note: "" }); Y.snackbar(T("jobs.saved")); return render(root, ctx); }
      const st = e.target.closest("[data-st]");
      if (st) { const m = mine.find((x) => x.id === st.dataset.id); await saved.put(m.id, { ...m, status: st.dataset.st, [`at_${st.dataset.st}`]: Math.floor(Date.now() / 1000) }); return render(root, ctx); }
      const n = e.target.closest("[data-note]");
      if (n) { const m = mine.find((x) => x.id === n.dataset.note); const v = await Y.form(T("jobs.note"), [{ key: "note", label: T("jobs.note"), value: m.note || "", multiline: true }]); if (v) { await saved.put(m.id, { ...m, note: v.note }); render(root, ctx); } return; }
      const d = e.target.closest("[data-del]"); if (d) { await saved.del(d.dataset.del); return render(root, ctx); }
    };
  }
  const search = () => Y.api(`/api/jobs/search?text=${encodeURIComponent(q.text)}&area=${q.area}&remote=${q.remote ? 1 : 0}&salary=${encodeURIComponent(q.salary || 0)}&page=${page}`);
  Y.apps.jobs = { render };
})();
