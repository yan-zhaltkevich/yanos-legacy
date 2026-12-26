// Sport: workouts (run, gym, cycling, …) with minutes, distance, exercises (sets × reps × kg) and burned kcal
// (MET × your weight from Nutrition). Week summary, 7-day chart, streak, history. Burned kcal show up in Nutrition.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const wDb = Y.docs("sport", "workouts");
  const MET = { run: 9.8, walk: 3.5, cycling: 7.5, gym: 6.0, swim: 8.0, yoga: 3.0, hiit: 8.0, football: 7.0, other: 5.0 };
  const TCOL = { run: "#e5484d", walk: "#1f9d55", cycling: "#e0a030", gym: "#3a86e8", swim: "#0f9f8f", yoga: "#8e4ee0", hiit: "#f06a3d", football: "#5b6ee8", other: "#6b7280" };
  const DIST = new Set(["run", "walk", "cycling", "swim"]);
  const ty = (k) => T(`sport.t_${k}`);

  async function weightKg() {
    if (!Y.has("calories")) return 75;
    const w = (await Y.docs("calories", "weight").list().catch(() => [])).sort((a, b) => a.id.localeCompare(b.id));
    return Number(w[w.length - 1]?.kg) || 75;
  }
  /** "Bench press 3x10x60" lines <-> [{name, sets, reps, kg}] */
  const parseEx = (text) => String(text || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(.*?)\s+(\d+)\s*[x×х*]\s*(\d+)(?:\s*[x×х*@]\s*([\d.,]+))?\s*(?:kg|кг)?$/i);
    return m ? { name: m[1].trim(), sets: +m[2], reps: +m[3], kg: m[4] ? Number(m[4].replace(",", ".")) : 0 } : { name: l, sets: 0, reps: 0, kg: 0 };
  });
  const exText = (ex) => (ex || []).map((e) => e.sets ? `${e.name} ${e.sets}x${e.reps}${e.kg ? "x" + e.kg : ""}` : e.name).join("\n");

  async function render(root, ctx) {
    const all = (await wDb.list()).sort((a, b) => b.date.localeCompare(a.date) || (b._created || 0) - (a._created || 0));
    const d0 = Y.today(), now = new Date();
    const weekStart = Y.addDays(d0, -((now.getDay() + 6) % 7));
    const wk = all.filter((w) => w.date >= weekStart);
    const days = Array.from({ length: 7 }, (_, i) => Y.addDays(weekStart, i));
    const mins = days.map((d) => all.filter((w) => w.date === d).reduce((s, w) => s + (Number(w.minutes) || 0), 0));
    let streak = 0;
    for (let i = 0; i < 365; i++) { const d = Y.addDays(d0, -i); if (all.some((w) => w.date === d)) streak++; else if (i > 0) break; }
    const month = d0.slice(0, 7), inMonth = all.filter((w) => w.date.startsWith(month));
    const byType = Object.keys(MET).map((k) => ({ k, v: inMonth.filter((w) => w.type === k).reduce((s, w) => s + (Number(w.minutes) || 0), 0) })).filter((x) => x.v).sort((a, b) => b.v - a.v);
    const dates = [...new Set(all.slice(0, 80).map((w) => w.date))];
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      ${K.statCards([{ k: T("sport.this_week"), v: String(wk.length), unit: T("sport.workouts_u") }, { k: T("sport.minutes"), v: K.num(wk.reduce((s, w) => s + (Number(w.minutes) || 0), 0)) },
        { k: T("sport.burned"), v: K.num(wk.reduce((s, w) => s + (Number(w.kcal) || 0), 0)), unit: "kcal", color: "var(--orange)" },
        { k: T("sport.streak"), v: String(streak), unit: T("sport.days_u") }], "cols2")}
      <div class="wide-grid">
        <div class="section">${K.sectionHead(T("sport.week_minutes"))}${K.bars(mins, days.map((d) => new Date(d + "T12:00:00").toLocaleDateString(Y.state.me.lang, { weekday: "narrow" })), { hi: days.indexOf(d0) })}</div>
        <div class="section">${K.sectionHead(T("sport.month_types"))}${byType.length ? K.hbars(byType.map((x) => ({ label: ty(x.k), value: x.v, text: x.v + " " + T("sport.min_u"), color: TCOL[x.k] }))) + '<div style="height:8px"></div>' : `<div class="empty">${esc(T("sport.no_month"))}</div>`}</div>
      </div>
      ${dates.length ? dates.map((d) => `<div class="section">${K.sectionHead(d === d0 ? T("home.today") : Y.fmtDate(d, { weekday: "long", day: "numeric", month: "long" }))}
        ${all.filter((w) => w.date === d).map((w) => Y.row({ av: `<div class="avatar" style="background:${TCOL[w.type] || "#6b7280"}">${K.icon("t_sport")}</div>`,
          name: ty(w.type) + (w.notes ? " · " + w.notes : ""), sub: [w.minutes ? w.minutes + " " + T("sport.min_u") : "", w.distance_km ? w.distance_km + " km" : "",
            w.kcal ? w.kcal + " kcal" : "", (w.exercises || []).length ? T("sport.exercises_n", { n: w.exercises.length }) : ""].filter(Boolean).join(" · "), attrs: `data-w="${esc(w.id)}"` })).join("")}</div>`).join("")
        : `<div class="section">${K.emptyState({ icon: "t_sport", title: T("sport.empty"), text: T("sport.empty_hint") })}</div>`}
      <button class="fab" data-add>${Y.svg("add")}<span>${esc(T("sport.workout"))}</span></button></div>`;
    root.onclick = async (e) => {
      if (e.target.closest("[data-add]")) { if (await edit(null)) Y.refresh(); return; }
      const w = e.target.closest("[data-w]"); if (w) { if (await edit(all.find((x) => x.id === w.dataset.w))) Y.refresh(); }
    };
  }

  async function edit(w) {
    const kg = await weightKg();
    const v = await Y.form(w ? T("sport.edit") : T("sport.new"), [
      { key: "type", label: T("sport.type"), type: "select", options: Object.keys(MET).map((k) => [k, ty(k)]) },
      { key: "date", label: T("calendar.date"), type: "date", half: true }, { key: "minutes", label: T("sport.minutes"), type: "number", half: true },
      { key: "distance_km", label: T("sport.distance"), type: "number", step: "0.01", half: true }, { key: "kcal", label: "kcal", type: "number", hint: T("sport.kcal_hint", { kg }), half: true },
      { key: "ex", label: T("sport.exercises"), type: "textarea", rows: 3, placeholder: T("sport.ex_ph") },
      { key: "notes", label: T("sport.notes") },
    ], w ? { ...w, ex: exText(w.exercises) } : { type: "gym", date: Y.today(), minutes: 45 }, { danger: w ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") { await wDb.del(w.id); return true; }
    const minutes = Math.max(1, Number(v.minutes) || 30);
    const data = { type: v.type, date: v.date || Y.today(), minutes, distance_km: DIST.has(v.type) && v.distance_km ? Number(v.distance_km) : null,
      kcal: Number(v.kcal) || Math.round(MET[v.type] * kg * minutes / 60), exercises: parseEx(v.ex), notes: v.notes };
    w ? await wDb.put(w.id, { ...w, ...data }) : await wDb.create(data);
    Y.haptic("ok"); return true;
  }
  Y.apps.sport = { render, quick: () => edit(null) };
})();
