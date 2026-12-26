// Nutrition: meals of the day (breakfast / lunch / dinner / snacks) with kcal and macros, AI estimate from text or a
// photo (your AI key), recent foods for one-tap repeats, water, weight log with a chart, a goal calculator
// (Mifflin–St Jeor) and burned kcal from Sport added to the day's budget.
// Data: calories/meals {date,time,type,items[]}, calories/settings "goal" + "profile", calories/water {id: date, ml},
// calories/weight {id: date, kg}.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const meals = Y.docs("calories", "meals"), settings = Y.docs("calories", "settings"), water = Y.docs("calories", "water"), weight = Y.docs("calories", "weight");
  const TYPES = ["breakfast", "lunch", "dinner", "snack"];
  let day = Y.today(), tab = "day";

  const sum = (items, k) => Math.round(items.reduce((s, i) => s + (Number(i[k]) || 0), 0));
  const guessType = () => { const h = new Date().getHours(); return h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 21 ? "dinner" : "snack"; };
  // Food as cards with fields (name, grams, kcal, protein, fat, carbs, fiber, sugar) instead of text lines.
  // Changing the grams scales the other numbers of that food, so a portion is easy to correct.
  const NUM = ["grams", "kcal", "protein", "fat", "carbs", "fiber", "sugar"];
  const numLabel = (k) => k === "kcal" ? "kcal" : k === "grams" ? T("calories.grams") : T(`calories.${k}`);
  async function itemsEditor(title, items, { type = null, note = "", danger = false } = {}) {
    let rows = items.map((i) => ({ ...Object.fromEntries(NUM.map((k) => [k, Math.round((Number(i[k]) || 0) * 10) / 10])), name: i.name || "" }));
    if (!rows.length) rows = [{ name: "", ...Object.fromEntries(NUM.map((k) => [k, 0])) }];
    let curType = type;
    const card = (r, n) => `<div class="it-card" data-row="${n}"><div class="it-top"><input class="input" data-f="name" value="${esc(r.name)}" placeholder="${esc(T("calories.food"))}">
        <button type="button" class="icon-btn" data-rm="${n}" aria-label="remove">${Y.svg("close")}</button></div>
      <div class="it-nums">${NUM.map((k) => `<label><span>${esc(numLabel(k))}</span><input data-f="${k}" type="number" inputmode="decimal" step="any" value="${r[k] || ""}"></label>`).join("")}</div></div>`;
    const totals = () => `<div class="it-total">${["kcal", "protein", "fat", "carbs"].map((k) => `<span><b>${Math.round(rows.reduce((s2, r) => s2 + (Number(r[k]) || 0), 0))}</b> ${esc(k === "kcal" ? "kcal" : T(`calories.${k[0]}_short`))}</span>`).join("")}</div>`;
    return Y.sheet(`<h3>${esc(title)}</h3>
      ${type ? `<div class="segmented" style="margin-bottom:10px">${TYPES.map((t) => `<button type="button" class="${t === type ? "on" : ""}" data-type="${t}">${esc(T(`calories.m_${t}`))}</button>`).join("")}</div>` : ""}
      ${note ? `<div class="small" style="margin-bottom:8px">${esc(note)}</div>` : ""}
      <div data-rows>${rows.map(card).join("")}</div>
      <button type="button" class="home-more" data-addrow>${Y.svg("add")}${esc(T("calories.add_row"))}</button>
      <div data-total>${totals()}</div>
      <div class="buttons">${danger ? `<button class="btn flat" data-v="del" style="margin-right:auto">${esc(T("common.delete"))}</button>` : ""}
        <button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => {
      const redraw = () => { box.querySelector("[data-rows]").innerHTML = rows.map(card).join(""); box.querySelector("[data-total]").innerHTML = totals(); };
      box.addEventListener("input", (e) => {
        const f = e.target.dataset.f, el = e.target.closest("[data-row]"); if (!f || !el) return;
        const r = rows[Number(el.dataset.row)];
        if (f === "name") { r.name = e.target.value; return; }
        const v = Number(String(e.target.value).replace(",", ".")) || 0;
        if (f === "grams" && r.grams > 0 && v > 0) {          // a new portion: scale the rest
          const ratio = v / r.grams;
          for (const k of NUM.slice(1)) { r[k] = Math.round(r[k] * ratio * 10) / 10; const inp = el.querySelector(`[data-f="${k}"]`); if (inp) inp.value = r[k] || ""; }
        }
        r[f] = v;
        box.querySelector("[data-total]").innerHTML = totals();
      });
      box.addEventListener("click", (e) => {
        const t = e.target.closest("[data-type]");
        if (t) { curType = t.dataset.type; box.querySelectorAll("[data-type]").forEach((x) => x.classList.toggle("on", x === t)); return; }
        const rm = e.target.closest("[data-rm]");
        if (rm) { rows.splice(Number(rm.dataset.rm), 1); redraw(); return; }
        if (e.target.closest("[data-addrow]")) { rows.push({ name: "", ...Object.fromEntries(NUM.map((k) => [k, 0])) }); redraw(); box.querySelector("[data-row]:last-child input")?.focus(); return; }
        const b = e.target.closest("[data-v]");
        if (!b) return;
        if (b.dataset.v === "del") return close("__delete__");
        if (b.dataset.v !== "1") return close(null);
        close({ type: curType, items: rows.filter((r) => r.name.trim()).map((r) => ({ ...r, name: r.name.trim().slice(0, 120) })) });
      });
    } });
  }

  async function load() {
    const [all, conf, wat, wts, burned] = await Promise.all([meals.list(), settings.list(), water.list(), weight.list(),
      Y.has("sport") ? Y.docs("sport", "workouts").list().catch(() => []) : []]);
    const goal = { kcal: 2000, protein: 100, fat: 70, carbs: 250, water: 2000, add_burned: true, ...(conf.find((c) => c.id === "goal") || {}) };
    const profile = conf.find((c) => c.id === "profile") || {};
    return { all, goal, profile, wat, wts: wts.sort((a, b) => a.id.localeCompare(b.id)), burned };
  }

  async function render(root, ctx) {
    const { all, goal, profile, wat, wts, burned } = await load();
    const todays = all.filter((m) => m.date === day);
    const items = todays.flatMap((m) => m.items || []);
    const kcal = sum(items, "kcal");
    const burnedToday = Math.round(burned.filter((w) => w.date === day).reduce((s, w) => s + (Number(w.kcal) || 0), 0));
    const budget = goal.kcal + (goal.add_burned ? burnedToday : 0);
    const left = budget - kcal;
    const ml = Number(wat.find((w) => w.id === day)?.ml || 0);
    const macro = (k, label, color) => `<div class="stat-card"><div class="k">${esc(label)}</div><div class="v">${sum(items, k)}<small> / ${goal[k]} g</small></div>
      <div class="meter"><i style="width:${Math.min(100, 100 * sum(items, k) / (goal[k] || 1))}%;background:${color}"></i></div></div>`;
    const dayLabel = day === Y.today() ? T("home.today") : Y.fmtDate(day, { weekday: "short", day: "numeric", month: "short" });
    let body;
    if (tab === "day") {
      body = `<div class="wide-grid"><div>
        <div class="section" style="padding:14px 0 6px"><div style="display:flex;align-items:center;justify-content:space-around;gap:8px;padding:0 12px">
          <div style="text-align:center"><div class="small">${esc(T("calories.eaten"))}</div><b style="font-size:20px">${K.num(kcal)}</b></div>
          ${K.ring(kcal / (budget || 1), K.num(Math.abs(left)), left >= 0 ? T("calories.left") : T("calories.over"), left >= 0 ? "var(--green)" : "var(--red)", 128)}
          <div style="text-align:center"><div class="small">${esc(T("sport.burned"))}</div><b style="font-size:20px;color:var(--orange)">${K.num(burnedToday)}</b></div></div>
          <div class="small" style="text-align:center;padding:6px 16px 8px">${esc(T("calories.budget_line", { goal: goal.kcal, burned: goal.add_burned ? burnedToday : 0 }))}</div></div>
        <div class="cards cols3">${macro("protein", T("calories.protein"), "var(--accent)")}${macro("fat", T("calories.fat"), "var(--orange)")}${macro("carbs", T("calories.carbs"), "var(--green)")}</div>
        ${sum(items, "fiber") || sum(items, "sugar") ? `<div class="small" style="padding:0 16px 12px">${esc(T("calories.fiber"))}: ${sum(items, "fiber")} g · ${esc(T("calories.sugar"))}: ${sum(items, "sugar")} g</div>` : ""}
        <div class="section">${K.sectionHead(T("calories.water"), `<span class="small">${(ml / 1000).toFixed(2).replace(/0$/, "")} / ${(goal.water / 1000).toFixed(1)} L</span>`)}
          <div style="display:flex;align-items:center;gap:10px;padding:4px 16px 14px">
            <button class="icon-btn" data-water="-250" aria-label="minus">${K.icon("down")}</button>
            <div class="meter" style="flex:1;height:10px;margin:0"><i style="width:${Math.min(100, 100 * ml / (goal.water || 2000))}%;background:#3a9be8"></i></div>
            <button class="btn secondary" data-water="250" style="height:36px">${K.icon("water")}+250</button></div></div></div>
        <div>${TYPES.map((t) => {
          const ms = todays.filter((m) => (m.type || guessTypeOf(m)) === t);
          const its = ms.flatMap((m) => (m.items || []).map((i, n) => ({ ...i, _m: m.id, _n: n })));
          return `<div class="section">${K.sectionHead(T(`calories.m_${t}`) + (its.length ? ` · ${sum(its, "kcal")} kcal` : ""), `<button class="mini-btn" data-add="${t}">${Y.svg("add")}${esc(T("common.add"))}</button>`)}
            ${its.map((i) => Y.row({ name: i.name, sub: [i.grams ? i.grams + " g" : "", `${T("calories.p_short")} ${Math.round(i.protein || 0)} · ${T("calories.f_short")} ${Math.round(i.fat || 0)} · ${T("calories.c_short")} ${Math.round(i.carbs || 0)}`].filter(Boolean).join(" · "),
              value: `${Math.round(i.kcal || 0)} kcal`, attrs: `data-meal="${esc(i._m)}"` })).join("")}</div>`;
        }).join("")}</div></div>`;
    } else {
      const days = Array.from({ length: 14 }, (_, i) => Y.addDays(Y.today(), i - 13));
      const kc = days.map((d) => sum(all.filter((m) => m.date === d).flatMap((m) => m.items || []), "kcal"));
      const logged = kc.filter((v) => v > 0);
      const w30 = Array.from({ length: 60 }, (_, i) => Y.addDays(Y.today(), i - 59)).map((d) => { const r = wts.find((w) => w.id === d); return r ? Number(r.kg) : null; });
      const lastW = wts[wts.length - 1], firstW = wts.find((w) => w.id >= Y.addDays(Y.today(), -59));
      body = `${K.statCards([{ k: T("calories.avg_14"), v: K.num(logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : 0), unit: "kcal" },
          { k: T("calories.weight"), v: lastW ? String(lastW.kg) : "—", unit: "kg", d: lastW && firstW && firstW !== lastW ? `${(lastW.kg - firstW.kg > 0 ? "+" : "")}${(lastW.kg - firstW.kg).toFixed(1)} kg · 60 ${T("sport.days_u")}` : "" }], "cols2")}
        <div class="wide-grid"><div class="section">${K.sectionHead(T("calories.week"))}${K.bars(kc, days.map((d) => new Date(d + "T12:00:00").getDate()), { goal: goal.kcal })}</div>
        <div class="section">${K.sectionHead(T("calories.weight"), `<button class="mini-btn" data-weight>${Y.svg("add")}${esc(T("calories.log_weight"))}</button>`)}
          ${K.line(w30, { color: "var(--accent)" }) || `<div class="empty">${esc(T("calories.weight_hint"))}</div>`}<div style="height:10px"></div></div></div>
        <div class="section">${Y.row({ icon: "tune", name: T("calories.goal"), sub: `${goal.kcal} kcal · ${T("calories.protein")} ${goal.protein} · ${T("calories.fat")} ${goal.fat} · ${T("calories.carbs")} ${goal.carbs}`, attrs: "data-goal" })}
          ${Y.row({ icon: "scale", name: T("calories.calc"), sub: profile.weight ? `${profile.weight} kg · ${profile.height} cm · ${profile.age}` : T("calories.calc_hint"), attrs: "data-calc" })}</div>`;
    }
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: tab === "day" ? dayLabel : "", actions: tab === "day" ? Y.iconBtn("left", "data-d='-1' aria-label='prev'") + Y.iconBtn("right", "data-d='1' aria-label='next'") : "" })}
      <div class="chips">${K.segmented("tab", [["day", T("calories.day")], ["progress", T("calories.progress")]], tab)}</div>
      ${body}
      ${tab === "day" ? `<button class="fab" data-add="${guessType()}">${Y.svg("add")}<span>${esc(T("calories.food_short"))}</span></button>` : ""}
      <input type="file" accept="image/*" capture="environment" id="cal-photo" hidden></div>`;
    root.querySelector(".chips .segmented").style.flex = "1";

    root.querySelector("#cal-photo").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const img = await shrink(f);
      const note = await Y.form(T("calories.photo"), [{ key: "text", label: T("calories.photo_hint") }], {}, { ok: T("calories.estimate") });
      if (note) estimate({ image: img, mime: "image/jpeg", text: note.text }, root.dataset.mealType || guessType());
    };
    root.onclick = async (e) => {
      const sg = e.target.closest("[data-seg=tab]"); if (sg) { tab = sg.dataset.val; return Y.refresh(); }
      const d = e.target.closest("[data-d]"); if (d) { day = Y.addDays(day, Number(d.dataset.d)); return Y.refresh(); }
      const wb = e.target.closest("[data-water]");
      if (wb) { await water.put(day, { ml: Math.max(0, ml + Number(wb.dataset.water)) }); Y.haptic("light"); return Y.refresh(); }
      const add = e.target.closest("[data-add]");
      if (add) { root.dataset.mealType = add.dataset.add; return addFood(add.dataset.add, all, root); }
      const m = e.target.closest("[data-meal]");
      if (m) return editMeal(todays.find((x) => x.id === m.dataset.meal));
      if (e.target.closest("[data-goal]")) return goalForm(goal);
      if (e.target.closest("[data-calc]")) return calcForm(profile, goal);
      if (e.target.closest("[data-weight]")) return weightForm(wts);
    };
  }
  const guessTypeOf = (m) => { const h = Number(String(m.time || "12").slice(0, 2)); return h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 21 ? "dinner" : "snack"; };

  async function saveMeal(type, itemsIn, existing) {
    if (!itemsIn.length) return;
    const data = { date: existing?.date || day, time: existing?.time || new Date().toTimeString().slice(0, 5), type, items: itemsIn };
    existing ? await meals.put(existing.id, { ...existing, ...data }) : await meals.create(data);
    Y.haptic("ok"); Y.refresh();
  }

  /** Choose how to add food: AI from text / photo, a recent food, or by hand. */
  async function addFood(type, all, root) {
    const recent = [];
    const seen = new Set();
    for (const m of all.sort((a, b) => (b._created || 0) - (a._created || 0))) for (const i of m.items || []) {
      const k = String(i.name).toLowerCase(); if (!seen.has(k) && recent.length < 8) { seen.add(k); recent.push(i); }
    }
    const k = await Y.actionSheet(T(`calories.m_${type}`), [
      { key: "ai", label: T("calories.describe"), sub: T("calories.describe_sub"), icon: K.G.sparkle },
      { key: "photo", label: T("calories.photo"), sub: T("calories.photo_sub"), icon: K.G.t_assistant },
      { key: "manual", label: T("calories.manual"), icon: K.G.edit },
      ...recent.map((i, n) => ({ key: "r" + n, label: i.name, sub: `${Math.round(i.kcal)} kcal${i.grams ? " · " + i.grams + " g" : ""}`, icon: K.G.repeat })),
    ]);
    if (!k) return;
    if (k === "photo") return root.querySelector("#cal-photo").click();
    if (k === "ai") {
      const v = await Y.form(T("calories.describe"), [{ key: "text", label: T("calories.describe_hint"), type: "textarea", rows: 3, required: true }], {}, { ok: T("calories.estimate") });
      if (v) estimate({ text: v.text }, type);
      return;
    }
    if (k === "manual") {
      const v = await Y.form(T("calories.manual"), [{ key: "name", label: T("calories.food"), required: true },
        { key: "grams", label: T("calories.grams"), type: "number", half: true }, { key: "kcal", label: "kcal", type: "number", required: true, half: true },
        { key: "protein", label: T("calories.protein"), type: "number", half: true }, { key: "fat", label: T("calories.fat"), type: "number", half: true },
        { key: "carbs", label: T("calories.carbs"), type: "number" }], {}, { ok: T("common.add") });
      if (v) saveMeal(type, [{ ...v, grams: v.grams || 0 }]);
      return;
    }
    const base = recent[Number(k.slice(1))];
    const v = await Y.form(base.name, [{ key: "portion", label: T("calories.portion"), type: "select", options: [["0.5", "½"], ["1", "1"], ["1.5", "1½"], ["2", "2"]] }], { portion: "1" }, { ok: T("common.add") });
    if (!v) return;
    const f = Number(v.portion);
    saveMeal(type, [{ name: base.name, grams: Math.round((base.grams || 0) * f), kcal: Math.round(base.kcal * f), protein: Math.round((base.protein || 0) * f), fat: Math.round((base.fat || 0) * f), carbs: Math.round((base.carbs || 0) * f) }]);
  }

  async function estimate(body, type) {
    Y.snackbar(T("calories.thinking"), 9000);
    try {
      const est = await Y.api("/api/calories/estimate", { method: "POST", body });
      document.querySelectorAll(".snackbar").forEach((n) => n.remove());
      const v = await itemsEditor(T("calories.check"), est.items, { type, note: est.note });
      if (v) saveMeal(v.type || type, v.items);
    } catch (err) {
      const code = err.data?.error || err.message;
      Y.snackbar(code === "no_key" ? T("calories.need_key") : T("common.error") + ": " + code, 6000);
    }
  }

  async function editMeal(meal) {
    const v = await itemsEditor(T("calories.edit_meal"), meal.items || [], { type: meal.type || guessTypeOf(meal), danger: true });
    if (v === "__delete__") { await meals.del(meal.id); return Y.refresh(); }
    if (v) saveMeal(v.type, v.items, meal);
  }

  async function goalForm(goal) {
    const v = await Y.form(T("calories.goal"), [{ key: "kcal", label: "kcal", type: "number", half: true }, { key: "water", label: T("calories.water_ml"), type: "number", half: true },
      { key: "protein", label: T("calories.protein"), type: "number", half: true }, { key: "fat", label: T("calories.fat"), type: "number", half: true },
      { key: "carbs", label: T("calories.carbs"), type: "number" }, { key: "add_burned", label: T("calories.add_burned"), type: "checkbox" }], goal);
    if (v) { await settings.put("goal", { ...goal, ...v }); Y.refresh(); }
  }

  /** Daily needs from the Mifflin–St Jeor formula × activity, adjusted for the goal; macros: protein 1.8 g/kg, fat 0.9 g/kg. */
  async function calcForm(profile, goal) {
    const v = await Y.form(T("calories.calc"), [
      { key: "sex", label: T("calories.sex"), type: "select", options: [["m", T("calories.male")], ["f", T("calories.female")]], half: true },
      { key: "age", label: T("calories.age"), type: "number", half: true },
      { key: "height", label: T("calories.height"), type: "number", half: true }, { key: "weight", label: T("calories.weight_kg"), type: "number", half: true },
      { key: "activity", label: T("calories.activity"), type: "select", options: [["1.2", T("calories.a1")], ["1.375", T("calories.a2")], ["1.55", T("calories.a3")], ["1.725", T("calories.a4")]] },
      { key: "aim", label: T("calories.aim"), type: "select", options: [["-0.2", T("calories.lose")], ["0", T("calories.keep")], ["0.1", T("calories.gain")]] },
    ], { sex: "m", activity: "1.375", aim: "0", ...profile }, { ok: T("calories.calc_ok") });
    if (!v || !v.weight || !v.height || !v.age) return;
    const bmr = 10 * v.weight + 6.25 * v.height - 5 * v.age + (v.sex === "f" ? -161 : 5);
    const kcal = Math.round(bmr * Number(v.activity) * (1 + Number(v.aim)) / 10) * 10;
    const protein = Math.round(1.8 * v.weight), fat = Math.round(0.9 * v.weight), carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
    await settings.put("profile", v);
    if (await Y.confirmDialog(T("calories.calc_result", { kcal }), T("calories.calc_apply", { p: protein, f: fat, c: carbs }), T("calories.apply"))) {
      await settings.put("goal", { ...goal, kcal, protein, fat, carbs });
      await weight.put(Y.today(), { kg: v.weight });
    }
    Y.refresh();
  }

  async function weightForm(wts) {
    const last = wts[wts.length - 1];
    const v = await Y.form(T("calories.log_weight"), [{ key: "kg", label: T("calories.weight_kg"), type: "number", step: "0.1", required: true },
      { key: "date", label: T("calendar.date"), type: "date" }], { kg: last?.kg || "", date: Y.today() });
    if (v) { await weight.put(v.date || Y.today(), { kg: v.kg }); Y.haptic("ok"); Y.refresh(); }
  }

  /** Downscale a photo to ~1280px JPEG (base64) — keeps uploads small and AI calls cheap. */
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL("image/jpeg", 0.82).split(",")[1]); URL.revokeObjectURL(img.src);
      };
      img.onerror = reject; img.src = URL.createObjectURL(file);
    });
  }

  /** Home widget "+": add food right away. */
  async function quick() {
    const host = document.createElement("div"); host.innerHTML = '<input type="file" accept="image/*" capture="environment" id="cal-photo" hidden>';
    document.body.appendChild(host);
    const { all } = await load();
    host.querySelector("#cal-photo").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      estimate({ image: await shrink(f), mime: "image/jpeg", text: "" }, guessType());
    };
    await addFood(guessType(), all, host);
    setTimeout(() => host.remove(), 60000);
    return false;
  }
  Y.apps.calories = { render, quick };
})();
