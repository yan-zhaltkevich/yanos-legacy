// Work: your jobs, shifts and paid tasks — what you have earned this month and what will come by its end.
// A job is paid by the hour, by the task or with a monthly salary, in its own currency, on its pay day. Shifts (several
// jobs a day are fine) come from a weekly schedule or are added by hand; sick leave (0 / 80 / 100 %), holidays, day and
// month bonuses and extra income count in. On the pay day the money goes into Finance by itself (converted with the
// ECB rate when the currency differs). Shifts and task deadlines show up in the Calendar.
// No taxes: the amounts you enter are what you get. Data: docs work/jobs, work/shifts, work/tasks, work/extras.
// Routes: #/a/work · #/a/work/shifts · #/a/work/tasks · #/a/work/jobs
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const jobsDb = Y.docs("work", "jobs"), shiftsDb = Y.docs("work", "shifts"), tasksDb = Y.docs("work", "tasks"), extrasDb = Y.docs("work", "extras");
  const CURRENCIES = ["PLN", "EUR", "USD", "UAH", "GBP", "CZK", "CHF", "BYN", "RUB", "KZT", "SEK", "NOK", "DKK"];
  const KINDS = ["work", "sick", "vacation", "off"];
  let month = Y.today().slice(0, 7), tab = "month";
  let rates = null;

  const pad = (n) => String(n).padStart(2, "0");
  const lastDay = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
  const monthDays = (m) => Array.from({ length: lastDay(m) }, (_, i) => `${m}-${pad(i + 1)}`);
  const shiftMonth = (m, n) => { const d = new Date(m + "-01T12:00:00"); d.setMonth(d.getMonth() + n); return Y.isoDay(d).slice(0, 7); };
  const monthLabel = (m) => new Date(m + "-01T12:00:00").toLocaleDateString(Y.state.me.lang, { month: "long", year: "numeric" });
  const weekday = (iso) => (new Date(iso + "T12:00:00").getDay() + 6) % 7 + 1;           // 1 = Monday … 7 = Sunday
  const mins = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
  /** Hours of a shift (a night shift over midnight counts too), the break taken off. */
  const hoursOf = (s) => { if (!s.start || !s.end) return Number(s.hours) || 0; let d = mins(s.end) - mins(s.start); if (d <= 0) d += 1440; return Math.max(0, (d - (Number(s.break) || 0)) / 60); };
  const fmtH = (h) => (Math.round(h * 10) / 10).toLocaleString(Y.state.me.lang) + " " + T("work.h");
  const money = (v, c) => K.money(Math.round(v * 100) / 100, c);

  async function load() {
    const [jobs, shifts, tasks, extras] = await Promise.all([jobsDb.list(), shiftsDb.list(), tasksDb.list(), extrasDb.list()]);
    return { jobs: jobs.sort((a, b) => (a._created || 0) - (b._created || 0)), shifts, tasks, extras };
  }
  async function getRates() {
    if (!rates) rates = await Y.api("/api/rates").then((r) => r.rates).catch(() => ({ EUR: 1 }));
    return rates;
  }
  const convert = (v, from, to) => { if (from === to || !rates?.[from] || !rates?.[to]) return from === to ? v : null; return v / rates[from] * rates[to]; };

  // ---- the schedule and the days ----
  /** The planned shift of a job on a day, from its weekly schedule (null when the job does not work that day). */
  function planned(job, iso) {
    const s = job.schedule;
    if (!s || !s.days?.length || job.active === false) return null;
    if ((s.from && iso < s.from) || (job.until && iso > job.until)) return null;
    if (!s.days.includes(weekday(iso))) return null;
    return { job: job.id, date: iso, start: s.start, end: s.end, break: s.break || 0, kind: "work", planned: true };
  }
  /** Everything of a day: shifts written down, plus planned ones of jobs that have nothing written for that day. */
  function dayItems(iso, data) {
    const real = data.shifts.filter((s) => s.date === iso);
    const plan = data.jobs.map((j) => (real.some((s) => s.job === j.id) ? null : planned(j, iso))).filter(Boolean);
    return [...real, ...plan].sort((a, b) => String(a.start || "").localeCompare(String(b.start || "")));
  }
  const workdays = (job, m) => monthDays(m).filter((d) => planned(job, d)).length || 21;

  /** Money of one job in a month: up to `upto` (earned so far) or the whole month (what will come). */
  function earnings(job, m, data, upto) {
    const days = monthDays(m).filter((d) => !upto || d <= upto);
    const rate = Number(job.rate) || 0, out = { hours: 0, sickDays: 0, vacDays: 0, money: 0, bonus: 0, tasks: 0, shifts: 0 };
    const items = days.flatMap((d) => dayItems(d, data).filter((s) => s.job === job.id));
    for (const s of items) {
      const h = s.kind === "work" ? hoursOf(s) : hoursOf(s.start ? s : planned(job, s.date) || s);
      if (s.kind === "work") { out.hours += h; out.shifts++; }
      if (s.kind === "sick") out.sickDays++;
      if (s.kind === "vacation") out.vacDays++;
      if (job.pay === "hour") {
        if (s.kind === "work") out.money += h * rate;
        if (s.kind === "sick") out.money += h * rate * (Number(s.pct ?? job.sick_pct ?? 80) / 100);
        if (s.kind === "vacation" && s.paid !== false) out.money += h * rate;
      }
    }
    if (job.pay === "month") {
      const all = workdays(job, m), dayRate = rate / all;
      const elapsed = upto ? monthDays(m).filter((d) => d <= upto && planned(job, d)).length : all;
      out.money = upto ? rate * Math.min(1, elapsed / all) : rate;
      for (const s of items) {
        if (s.kind === "sick") out.money -= dayRate * (1 - Number(s.pct ?? job.sick_pct ?? 80) / 100);
        if (s.kind === "vacation" && s.paid === false) out.money -= dayRate;
      }
    }
    const inMonth = (d) => String(d || "").startsWith(m) && (!upto || d <= upto);
    for (const t of data.tasks.filter((t) => t.job === job.id)) {
      if (t.done && inMonth(t.done_at)) out.tasks += Number(t.price) || 0;
      else if (!upto && !t.done && String(t.deadline || "").startsWith(m)) out.tasks += Number(t.price) || 0;    // will come when done
    }
    out.bonus = data.extras.filter((x) => x.job === job.id && inMonth(x.date)).reduce((s, x) => s + (Number(x.amount) || 0), 0);
    out.total = Math.max(0, out.money) + out.tasks + out.bonus;
    return out;
  }

  // ---- pay day -> Finance ----
  /** The first Finance account (where incomes from work land). */
  async function finAccount() {
    const acc = await Y.docs("finance", "accounts").list().catch(() => []);
    return acc.sort((a, b) => (a._created || 0) - (b._created || 0))[0]?.id || "";
  }
  /** On a job's pay day its money goes into Finance once (the month it pays for: the previous one or the same one). */
  async function syncFinance(data) {
    if (!Y.has("finance")) return 0;
    const fin = Y.docs("finance", "tx");
    const [tx, settings] = await Promise.all([fin.list(), Y.docs("finance", "settings").list()]);
    const cur = (settings.find((s) => s.id === "main") || {}).currency || "PLN";
    const today = Y.today();
    let n = 0;
    for (const job of data.jobs.filter((j) => j.finance !== false && j.payday && j.active !== false && j.pay !== "task")) {
      for (let back = 0; back < 3; back++) {                                   // the last few months, never before the job started
        const payMonth = shiftMonth(today.slice(0, 7), -back);
        const period = job.pays_for === "this" ? payMonth : shiftMonth(payMonth, -1);
        const payDate = `${payMonth}-${pad(Math.min(Number(job.payday), lastDay(payMonth)))}`;
        const since = (job.since || Y.isoDay(new Date((job._created || 0) * 1000))).slice(0, 7);
        if (payDate > today || period < since) continue;
        const key = `${job.id}:${period}`;
        if (tx.some((t) => t.work === key)) continue;
        const e = earnings(job, period, data);
        if (e.total <= 0) continue;
        await getRates();
        const amount = convert(e.total, job.currency || cur, cur);
        if (amount == null) continue;
        await fin.create({ type: "income", amount: Math.round(amount * 100) / 100, category: "salary", account: await finAccount(), to: "", date: payDate, work: key,
          note: `${job.name} · ${monthLabel(period)}${(job.currency || cur) !== cur ? ` (${money(e.total, job.currency)})` : ""}` });
        n++;
      }
    }
    return n;
  }
  async function taskToFinance(t, job) {
    if (!Y.has("finance") || job?.finance === false) return;
    const fin = Y.docs("finance", "tx");
    const cur = ((await Y.docs("finance", "settings").list()).find((s) => s.id === "main") || {}).currency || "PLN";
    if ((await fin.list()).some((x) => x.work === `task:${t.id}`)) return;
    await getRates();
    const amount = convert(Number(t.price) || 0, job?.currency || cur, cur);
    if (!amount) return;
    await fin.create({ type: "income", amount: Math.round(amount * 100) / 100, category: "freelance", account: await finAccount(), to: "", date: Y.today(), work: `task:${t.id}`,
      note: `${t.title}${job ? " · " + job.name : ""}` });
  }

  // ---- the page ----
  async function render(root, ctx) {
    const sub = ctx.args[0];
    tab = ["shifts", "tasks", "jobs"].includes(sub) ? sub : "month";
    const data = await load();
    await getRates();
    if (tab === "month") {
      const added = await syncFinance(data).catch(() => 0);
      if (added) Y.snackbar(T("work.to_finance", { n: added }), 4000);
    }
    const jobOf = (id) => data.jobs.find((j) => j.id === id);
    const color = (id) => jobOf(id)?.color || "var(--accent)";
    const today = Y.today(), isNow = today.startsWith(month), upto = isNow ? today : month < today ? null : `${month}-00`;
    let body = "";
    if (!data.jobs.length) {
      body = `<div class="section">${K.emptyState({ icon: "t_work", title: T("work.empty_t"), text: T("work.empty") })}
        <div style="padding:0 16px 16px;text-align:center"><button class="btn" data-newjob>${esc(T("work.add_job"))}</button></div></div>`;
    } else if (tab === "month") {
      const per = data.jobs.filter((j) => j.active !== false || data.shifts.some((s) => s.job === j.id && s.date.startsWith(month)))
        .map((j) => ({ j, now: earnings(j, month, data, upto), all: earnings(j, month, data) }));
      const extra = data.extras.filter((x) => !x.job && String(x.date).startsWith(month));
      const byCur = {};
      const add = (c, k, v) => { byCur[c] = byCur[c] || { now: 0, all: 0 }; byCur[c][k] += v; };
      per.forEach(({ j, now, all }) => { add(j.currency || "PLN", "now", now.total); add(j.currency || "PLN", "all", all.total); });
      extra.forEach((x) => { add(x.currency || "PLN", "all", +x.amount || 0); if (!upto || x.date <= upto) add(x.currency || "PLN", "now", +x.amount || 0); });
      const curs = Object.keys(byCur).sort((a, b) => byCur[b].all - byCur[a].all), main = curs[0] || "PLN";   // the biggest one leads
      const sumIn = (k) => curs.reduce((s, c) => s + (convert(byCur[c][k], c, main) ?? 0), 0);
      const todays = isNow ? dayItems(today, data) : [];
      body = `${K.statCards([
          { k: T("work.earned"), v: curs.length > 1 ? "≈ " + money(sumIn("now"), main) : money(byCur[main]?.now || 0, main), color: "var(--green)",
            d: curs.length > 1 ? curs.map((c) => money(byCur[c].now, c)).join(" · ") : T("work.so_far") },
          { k: T("work.will_be"), v: curs.length > 1 ? "≈ " + money(sumIn("all"), main) : money(byCur[main]?.all || 0, main),
            d: curs.length > 1 ? curs.map((c) => money(byCur[c].all, c)).join(" · ") : T("work.by_month_end") }], "cols2")}
        ${todays.length ? `<div class="section">${K.sectionHead(T("work.today"))}${todays.map((s) => shiftRow(s, jobOf(s.job))).join("")}</div>` : ""}
        <div class="section">${K.sectionHead(T("work.by_job"))}
          ${per.map(({ j, now, all }) => `<div class="row tappable with-avatar wk-job" data-jobsum="${esc(j.id)}">
            <div class="avatar" style="background:${esc(j.color || K.COLORS[0])}">${K.icon("t_work")}</div>
            <div class="body"><div class="name">${esc(j.name)}${j.org ? ` <span class="pill">${esc(T("work.company"))}</span>` : ""}</div>
              <div class="sub">${esc([j.pay === "task" ? T("work.n_tasks", { n: data.tasks.filter((t) => t.job === j.id && t.done && String(t.done_at).startsWith(month)).length }) : fmtH(now.hours) + (all.hours > now.hours ? " / " + fmtH(all.hours) : ""),
                now.sickDays ? T("work.sick_n", { n: now.sickDays }) : "", now.vacDays ? T("work.vac_n", { n: now.vacDays }) : "", now.bonus ? T("work.bonus_sum", { sum: money(now.bonus, j.currency) }) : "",
                j.payday ? T("work.payday", { n: j.payday }) : ""].filter(Boolean).join(" · "))}</div></div>
            <div class="value"><b style="color:var(--text)">${esc(money(now.total, j.currency))}</b><small>${esc(T("work.of", { sum: money(all.total, j.currency) }))}</small></div></div>`).join("")}
          ${extra.length ? Y.row({ icon: "trend", name: T("work.extras"), sub: extra.map((x) => x.note || T("work.extra")).join(", "), value: `<b>${esc(extra.map((x) => money(+x.amount, x.currency || "PLN")).join(" + "))}</b>` }) : ""}</div>
        <div class="section-footer">${esc(T("work.month_hint"))}</div>`;
    } else if (tab === "shifts") {
      const days = monthDays(month);
      const html = days.map((d) => {
        const items = dayItems(d, data);
        if (!items.length) return "";
        return `<div class="wk-dayhead ${d === today ? "today" : ""}"><span>${esc(Y.fmtDate(d, { weekday: "short", day: "numeric", month: "short" }))}</span>
          <button class="icon-btn" data-addshift="${d}" aria-label="add">${Y.svg("add")}</button></div>${items.map((s) => shiftRow(s, jobOf(s.job))).join("")}`;
      }).join("");
      body = html ? `<div class="section wk-days">${html}</div>` : `<div class="section">${K.emptyState({ icon: "t_calendar", title: T("work.no_shifts_t"), text: T("work.no_shifts") })}</div>`;
    } else if (tab === "tasks") {
      const open = data.tasks.filter((t) => !t.done).sort((a, b) => String(a.deadline || "9").localeCompare(String(b.deadline || "9")));
      const unpaid = data.tasks.filter((t) => t.done && !t.paid), paid = data.tasks.filter((t) => t.paid).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at))).slice(0, 30);
      const trow = (t) => `<div class="row tappable with-icon wk-task" data-task="${esc(t.id)}"><span class="check-round ${t.done ? "on" : ""}" data-tdone="${esc(t.id)}" style="border-color:${esc(color(t.job))}"></span>
        <div class="body"><div class="name">${esc(t.title)}</div><div class="sub">${esc([jobOf(t.job)?.name, t.deadline ? T("work.deadline", { date: Y.fmtDate(t.deadline) }) : "", t.paid ? T("work.paid") : t.done ? T("work.done_unpaid") : ""].filter(Boolean).join(" · "))}</div></div>
        <div class="value"><b>${esc(money(+t.price || 0, jobOf(t.job)?.currency || "PLN"))}</b>${t.done && !t.paid ? `<button class="mini-btn" data-tpaid="${esc(t.id)}">${esc(T("work.mark_paid"))}</button>` : ""}</div></div>`;
      body = `${open.length ? `<div class="section">${K.sectionHead(T("work.t_open"))}${open.map(trow).join("")}</div>` : ""}
        ${unpaid.length ? `<div class="section">${K.sectionHead(T("work.t_unpaid"))}${unpaid.map(trow).join("")}</div>` : ""}
        ${paid.length ? `<div class="section">${K.sectionHead(T("work.t_paid"))}${paid.map(trow).join("")}</div>` : ""}
        ${!data.tasks.length ? `<div class="section">${K.emptyState({ icon: "check", title: T("work.no_tasks_t"), text: T("work.no_tasks") })}</div>` : ""}`;
    } else {
      body = `<div class="section">${data.jobs.map((j) => Y.row({ av: `<div class="avatar" style="background:${esc(j.color || K.COLORS[0])}">${K.icon("t_work")}</div>`, name: j.name + (j.active === false ? " · " + T("work.ended") : ""),
          sub: [T(`work.pay_${j.pay || "hour"}`) + (j.pay !== "task" ? ": " + money(+j.rate || 0, j.currency || "PLN") : ""), j.schedule?.days?.length ? scheduleText(j.schedule) : "", j.payday ? T("work.payday", { n: j.payday }) : ""].filter(Boolean).join(" · "),
          attrs: `data-job="${esc(j.id)}"` })).join("")}
        ${Y.row({ icon: "add", name: T("work.add_job"), cls: "accent", attrs: "data-newjob" })}</div>
        <div class="section-footer">${esc(T("work.jobs_hint"))}</div>`;
    }
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: monthLabel(month), actions: Y.iconBtn("left", 'data-m="-1" aria-label="prev"') + Y.iconBtn("right", 'data-m="1" aria-label="next"') })}
      <div class="chips">${K.segmented("tab", [["month", T("work.t_month")], ["shifts", T("work.t_shifts")], ["tasks", T("work.t_tasks")], ["jobs", T("work.t_jobs")]], tab)}</div>
      ${body}${data.jobs.length ? `<button class="fab" data-add>${Y.svg("add")}<span>${esc(T("work.add"))}</span></button>` : ""}</div>`;
    root.querySelector(".chips .segmented").style.flex = "1";
    root.onclick = async (e) => {
      const t = e.target;
      const sg = t.closest("[data-seg=tab]");
      if (sg) return Y.go(sg.dataset.val === "month" ? "#/a/work" : `#/a/work/${sg.dataset.val}`);
      const m = t.closest("[data-m]");
      if (m) { month = shiftMonth(month, Number(m.dataset.m)); return Y.refresh(); }
      if (t.closest("[data-newjob]")) { if (await editJob(null)) Y.refresh(); return; }
      const jb = t.closest("[data-job]");
      if (jb) { if (await editJob(jobOf(jb.dataset.job), data)) Y.refresh(); return; }
      if (t.closest("[data-jobsum]")) return Y.go("#/a/work/shifts");
      const as = t.closest("[data-addshift]");
      if (as) { if (await editShift({ date: as.dataset.addshift }, data)) Y.refresh(); return; }
      const sh = t.closest("[data-shift]");
      if (sh) {
        const s = sh.dataset.shift.startsWith("plan:") ? (() => { const [, job, date] = sh.dataset.shift.split(":"); return planned(jobOf(job), date); })() : data.shifts.find((x) => x.id === sh.dataset.shift);
        if (s && await editShift(s, data)) Y.refresh();
        return;
      }
      const td = t.closest("[data-tdone]");
      if (td) { const x = data.tasks.find((y) => y.id === td.dataset.tdone); await tasksDb.put(x.id, { ...x, done: !x.done, done_at: x.done ? null : Y.today() }); Y.haptic("ok"); return Y.refresh(); }
      const tp = t.closest("[data-tpaid]");
      if (tp) { const x = data.tasks.find((y) => y.id === tp.dataset.tpaid); await tasksDb.put(x.id, { ...x, paid: true }); await taskToFinance(x, jobOf(x.job)); Y.snackbar(T("work.paid_finance")); return Y.refresh(); }
      const tk = t.closest("[data-task]");
      if (tk) { if (await editTask(data.tasks.find((y) => y.id === tk.dataset.task), data)) Y.refresh(); return; }
      if (t.closest("[data-add]")) return addMenu(data);
    };
  }

  const scheduleText = (s) => {
    const names = s.days.map((d) => new Date(2024, 0, d).toLocaleDateString(Y.state.me.lang, { weekday: "short" }));
    return `${names.join(", ")} ${s.start || ""}–${s.end || ""}`;
  };
  function shiftRow(s, job) {
    const kind = s.kind || "work";
    return `<div class="row tappable wk-shift ${s.planned ? "planned" : ""} k-${kind}" data-shift="${s.planned ? `plan:${s.job}:${s.date}` : esc(s.id)}">
      <span class="wk-bar" style="background:${esc(job?.color || "var(--accent)")}"></span>
      <div class="body"><div class="name">${esc(job?.name || "—")}${kind !== "work" ? ` · ${esc(T(`work.k_${kind}`))}${kind === "sick" ? ` ${s.pct ?? job?.sick_pct ?? 80}%` : ""}` : ""}</div>
        <div class="sub">${esc([s.start && s.end ? `${s.start}–${s.end}` : "", kind === "work" ? fmtH(hoursOf(s)) : "", s.planned ? T("work.planned") : "", s.note || ""].filter(Boolean).join(" · "))}</div></div></div>`;
  }

  async function addMenu(data) {
    const k = await Y.actionSheet(T("work.add"), [
      { key: "shift", label: T("work.add_shift"), sub: T("work.add_shift_sub"), icon: K.G.timer },
      { key: "task", label: T("work.add_task"), sub: T("work.add_task_sub"), icon: K.G.check },
      { key: "sick", label: T("work.add_sick"), sub: T("work.add_sick_sub"), icon: K.G.health || K.G.alarm },
      { key: "vacation", label: T("work.add_vac"), sub: T("work.add_vac_sub"), icon: K.G.event },
      { key: "bonus", label: T("work.add_bonus"), sub: T("work.add_bonus_sub"), icon: K.G.trend },
      { key: "job", label: T("work.add_job"), icon: K.G.t_work }]);
    let ok = false;
    if (k === "shift") ok = await editShift({ date: Y.today() }, data);
    if (k === "task") ok = await editTask(null, data);
    if (k === "sick" || k === "vacation") ok = await leave(k, data);
    if (k === "bonus") ok = await editExtra(data);
    if (k === "job") ok = await editJob(null, data);
    if (ok) Y.refresh();
  }

  const jobOptions = (data) => data.jobs.filter((j) => j.active !== false).map((j) => [j.id, j.name]);

  async function editJob(j, data) {
    const s = j?.schedule || { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", break: 30 };
    const v = await Y.form(j ? j.name : T("work.add_job"), [
      { key: "name", label: T("work.job_name"), required: true, placeholder: T("work.job_ph") },
      { key: "pay", label: T("work.pay"), type: "select", options: [["hour", T("work.pay_hour")], ["task", T("work.pay_task")], ["month", T("work.pay_month")]], half: true },
      { key: "rate", label: T("work.rate"), type: "number", step: "0.01", half: true, hint: T("work.rate_hint") },
      { key: "currency", label: T("finance.currency"), type: "select", options: CURRENCIES.map((c) => [c, c]), half: true },
      { key: "payday", label: T("work.payday_f"), type: "number", half: true, hint: T("work.payday_hint") },
      { key: "pays_for", label: T("work.pays_for"), type: "select", options: [["prev", T("work.pays_prev")], ["this", T("work.pays_this")]] },
      { key: "days", label: T("work.sched_days"), hint: T("work.sched_days_hint"), placeholder: "1,2,3,4,5" },
      { key: "start", label: T("work.start"), type: "time", half: true }, { key: "end", label: T("work.end"), type: "time", half: true },
      { key: "break", label: T("work.break"), type: "number", half: true }, { key: "sick_pct", label: T("work.sick_pct"), type: "select", options: [["80", "80%"], ["100", "100%"], ["0", "0%"]], half: true },
      { key: "color", label: T("todo.color"), type: "colors", options: K.COLORS.slice(0, 8) },
      { key: "finance", label: T("work.to_finance_f"), type: "checkbox" },
      ...(j ? [{ key: "active", label: T("work.still_working"), type: "checkbox" }] : []),
    ], { name: "", pay: "hour", rate: "", currency: "PLN", payday: 10, pays_for: "prev", color: K.COLORS[2], finance: true, active: true, sick_pct: "80", ...(j || {}),
      days: s.days.join(","), start: s.start, end: s.end, break: s.break }, { danger: j ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") {
      if (!(await Y.confirmDialog(T("work.delete_job"), T("work.delete_job_q", { name: j.name }), T("common.delete"), true))) return false;
      await jobsDb.del(j.id);
      for (const x of (data?.shifts || []).filter((y) => y.job === j.id)) await shiftsDb.del(x.id);
      return true;
    }
    const days = [...new Set(String(v.days || "").split(/[\s,;]+/).map(Number).filter((n) => n >= 1 && n <= 7))].sort();
    const doc = { ...(j || {}), name: v.name.trim(), pay: v.pay, rate: Number(String(v.rate).replace(",", ".")) || 0, currency: v.currency, payday: Math.max(0, Math.min(31, Number(v.payday) || 0)),
      pays_for: v.pays_for, color: v.color, finance: !!v.finance, active: j ? !!v.active : true, sick_pct: Number(v.sick_pct),
      schedule: days.length ? { days, start: v.start, end: v.end, break: Number(v.break) || 0, from: j?.schedule?.from || Y.today() } : null,
      since: j?.since || Y.today(), until: j && !v.active ? (j.until || Y.today()) : null };
    j ? await jobsDb.put(j.id, doc) : await jobsDb.create(doc);
    Y.haptic("ok"); return true;
  }

  async function editShift(s, data) {
    const job = data.jobs.find((j) => j.id === s.job) || data.jobs.find((j) => j.active !== false);
    const plan = job ? planned(job, s.date) : null;
    const v = await Y.form(s.id ? T("work.shift") : T("work.add_shift"), [
      { key: "job", label: T("work.job"), type: "select", options: jobOptions(data) },
      { key: "date", label: T("calendar.date"), type: "date", required: true },
      { key: "kind", label: T("work.kind"), type: "select", options: KINDS.map((k) => [k, T(`work.k_${k}`)]) },
      { key: "start", label: T("work.start"), type: "time", half: true }, { key: "end", label: T("work.end"), type: "time", half: true },
      { key: "break", label: T("work.break"), type: "number", half: true },
      { key: "pct", label: T("work.sick_pct"), type: "select", options: [["", T("work.as_job")], ["80", "80%"], ["100", "100%"], ["0", "0%"]], half: true },
      { key: "note", label: T("finance.note") },
    ], { kind: "work", ...(plan || {}), ...s, job: s.job || job?.id, pct: s.pct ?? "" }, { danger: s.id ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") { await shiftsDb.del(s.id); return true; }
    const doc = { job: v.job, date: v.date, kind: v.kind, start: v.start, end: v.end, break: Number(v.break) || 0, note: v.note || "", ...(v.pct !== "" ? { pct: Number(v.pct) } : {}) };
    s.id && !s.planned ? await shiftsDb.put(s.id, doc) : await shiftsDb.create(doc);
    Y.haptic("ok"); return true;
  }

  /** Sick leave or holidays for a range of days: every planned working day in it gets that mark. */
  async function leave(kind, data) {
    const v = await Y.form(T(kind === "sick" ? "work.add_sick" : "work.add_vac"), [
      { key: "job", label: T("work.job"), type: "select", options: [["*", T("work.all_jobs")], ...jobOptions(data)] },
      { key: "from", label: T("work.from"), type: "date", required: true, half: true }, { key: "to", label: T("work.to"), type: "date", required: true, half: true },
      ...(kind === "sick" ? [{ key: "pct", label: T("work.sick_pct"), type: "select", options: [["", T("work.as_job")], ["80", "80%"], ["100", "100%"], ["0", "0%"]] }]
        : [{ key: "paid", label: T("work.vac_paid"), type: "checkbox" }]),
    ], { job: "*", from: Y.today(), to: Y.today(), paid: true, pct: "" });
    if (!v || v.to < v.from) return false;
    const jobs = data.jobs.filter((j) => j.active !== false && (v.job === "*" || j.id === v.job));
    let n = 0;
    for (let d = v.from; d <= v.to; d = Y.addDays(d, 1)) {
      for (const j of jobs) {
        const p = planned(j, d);
        if (!p && j.schedule) continue;                       // not a working day of that job
        const old = data.shifts.find((s) => s.job === j.id && s.date === d);
        const doc = { job: j.id, date: d, kind, start: p?.start || "", end: p?.end || "", break: p?.break || 0, ...(kind === "sick" && v.pct !== "" ? { pct: Number(v.pct) } : {}), ...(kind === "vacation" ? { paid: !!v.paid } : {}) };
        old ? await shiftsDb.put(old.id, { ...old, ...doc }) : await shiftsDb.create(doc);
        n++;
      }
    }
    Y.snackbar(T("work.leave_set", { n })); return n > 0;
  }

  async function editTask(t, data) {
    const v = await Y.form(t ? T("work.task") : T("work.add_task"), [
      { key: "title", label: T("work.task_title"), required: true },
      { key: "job", label: T("work.job"), type: "select", options: jobOptions(data) },
      { key: "price", label: T("work.price"), type: "number", step: "0.01", half: true }, { key: "deadline", label: T("work.deadline_f"), type: "date", half: true },
      { key: "done", label: T("work.task_done"), type: "checkbox" },
    ], t || { job: (data.jobs.find((j) => j.pay === "task" && j.active !== false) || data.jobs[0])?.id, deadline: "" }, { danger: t ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") { await tasksDb.del(t.id); return true; }
    const doc = { ...(t || {}), title: v.title, job: v.job, price: Number(String(v.price).replace(",", ".")) || 0, deadline: v.deadline || "", done: !!v.done,
      done_at: v.done ? (t?.done_at || Y.today()) : null };
    t ? await tasksDb.put(t.id, doc) : await tasksDb.create(doc);
    return true;
  }

  async function editExtra(data) {
    const v = await Y.form(T("work.add_bonus"), [
      { key: "kind", label: T("work.kind"), type: "select", options: [["bonus_day", T("work.bonus_day")], ["bonus_month", T("work.bonus_month")], ["extra", T("work.extra")]] },
      { key: "job", label: T("work.job"), type: "select", options: [["", T("work.no_job")], ...jobOptions(data)] },
      { key: "amount", label: T("finance.amount"), type: "number", step: "0.01", required: true, half: true },
      { key: "currency", label: T("finance.currency"), type: "select", options: CURRENCIES.map((c) => [c, c]), half: true },
      { key: "date", label: T("calendar.date"), type: "date" }, { key: "note", label: T("finance.note") },
    ], { kind: "bonus_day", job: data.jobs[0]?.id || "", currency: data.jobs[0]?.currency || "PLN", date: Y.today() });
    if (!v) return false;
    const day = v.kind === "bonus_month" ? `${(v.date || Y.today()).slice(0, 7)}-${pad(lastDay((v.date || Y.today()).slice(0, 7)))}` : v.date || Y.today();
    await extrasDb.create({ kind: v.kind, job: v.job || "", amount: Number(String(v.amount).replace(",", ".")) || 0, currency: v.job ? data.jobs.find((j) => j.id === v.job)?.currency : v.currency,
      date: day, note: v.note || "" });
    if (!v.job && Y.has("finance")) {                  // extra income without a job: straight into Finance
      await getRates();
      const cur = ((await Y.docs("finance", "settings").list()).find((s) => s.id === "main") || {}).currency || "PLN";
      const amount = convert(Number(v.amount) || 0, v.currency, cur);
      if (amount) await Y.docs("finance", "tx").create({ type: "income", amount: Math.round(amount * 100) / 100, category: "other", account: await finAccount(), to: "", date: day, note: v.note || T("work.extra") });
    }
    return true;
  }

  /** For the Calendar: shifts (written down and planned) and task deadlines between two days. */
  async function events(from, to) {
    const data = await load();
    const out = [];
    for (let d = from; d <= to; d = Y.addDays(d, 1)) {
      for (const s of dayItems(d, data)) {
        const j = data.jobs.find((x) => x.id === s.job);
        out.push({ id: `work:${s.id || s.job + ":" + d}`, work: true, title: (j?.name || T("app.work.title")) + (s.kind !== "work" ? " · " + T(`work.k_${s.kind}`) : ""),
          date: d, time: s.kind === "work" ? s.start || "" : "", end: s.kind === "work" ? s.end || "" : "", color: j?.color || "", notes: s.note || "" });
      }
    }
    for (const t of data.tasks.filter((x) => !x.done && x.deadline && x.deadline >= from && x.deadline <= to)) {
      out.push({ id: `work:task:${t.id}`, work: true, title: T("work.deadline_of", { title: t.title }), date: t.deadline, time: "", end: "", color: data.jobs.find((x) => x.id === t.job)?.color || "" });
    }
    return out;
  }

  Y.apps.work = { render, events, earnings, planned };
})();
