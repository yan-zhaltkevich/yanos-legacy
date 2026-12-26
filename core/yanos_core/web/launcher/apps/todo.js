// Tasks: smart views (Inbox, Today, Upcoming, Important), lists with colours, priorities, sub-tasks, repeating tasks,
// reminders from the bot, grouping by date, sorting, quick add with "today / tomorrow / !1" shortcuts.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const tasksDb = Y.docs("todo", "tasks"), listsDb = Y.docs("todo", "lists");
  let view = "all", sortBy = "due", showDone = false;
  const folded = new Set();          // tasks whose sub-tasks are hidden in the list
  try { const s = JSON.parse(localStorage.getItem("yanos-todo") || "{}"); view = s.view || view; sortBy = s.sortBy || sortBy; } catch (e) {}
  const remember = () => { try { localStorage.setItem("yanos-todo", JSON.stringify({ view, sortBy })); } catch (e) {} };

  const PRIO = () => [[0, T("todo.p0")], [1, T("todo.p1")], [2, T("todo.p2")], [3, T("todo.p3")]];
  const PCOL = ["", "var(--red)", "var(--orange)", "var(--accent)"];   // 1 = high
  const prioRank = (p) => (p ? 4 - p : 0);                               // high first
  const toLocalInput = (sec) => { if (!sec) return ""; const d = new Date(sec * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const fromLocalInput = (v) => v ? Math.floor(new Date(v).getTime() / 1000) : null;
  const words = { today: ["today", "сегодня", "dziś", "dzisiaj", "сьогодні"], tomorrow: ["tomorrow", "завтра", "jutro"] };

  /** "Buy milk tomorrow !1" -> {title: "Buy milk", due: <tomorrow>, priority: 1} */
  function parseQuick(text) {
    let title = text, due = "", priority = 0;
    const m = title.match(/(^|\s)!([1-3])(?=\s|$)/); if (m) { priority = Number(m[2]); title = title.replace(m[0], " "); }
    for (const [k, list] of Object.entries(words)) for (const w of list) {
      const re = new RegExp(`(^|\\s)${w}(?=\\s|$)`, "i");
      if (re.test(title)) { due = k === "today" ? Y.today() : Y.addDays(Y.today(), 1); title = title.replace(re, " "); }
    }
    return { title: title.replace(/\s+/g, " ").trim(), due, priority };
  }
  const nextDue = (t) => {
    const d = new Date((t.due || Y.today()) + "T12:00:00");
    if (t.repeat === "daily") d.setDate(d.getDate() + 1);
    if (t.repeat === "weekly") d.setDate(d.getDate() + 7);
    if (t.repeat === "monthly") d.setMonth(d.getMonth() + 1);
    if (t.repeat === "yearly") d.setFullYear(d.getFullYear() + 1);
    return Y.isoDay(d);
  };

  function groupOf(t, d0) {
    if (!t.due) return "nodate";
    if (t.due < d0) return "overdue";
    if (t.due === d0) return "today";
    if (t.due === Y.addDays(d0, 1)) return "tomorrow";
    if (t.due <= Y.addDays(d0, 7)) return "week";
    return "later";
  }
  const GROUPS = ["overdue", "today", "tomorrow", "week", "later", "nodate"];

  function sorter(a, b) {
    if (sortBy === "priority") return prioRank(b.priority) - prioRank(a.priority) || String(a.due || "9999").localeCompare(String(b.due || "9999"));
    if (sortBy === "created") return (b._created || 0) - (a._created || 0);
    if (sortBy === "title") return String(a.title).localeCompare(String(b.title));
    return String(a.due || "9999").localeCompare(String(b.due || "9999")) || String(a.time || "99").localeCompare(String(b.time || "99")) || prioRank(b.priority) - prioRank(a.priority);
  }

  function taskRow(t, lists, showList) {
    const d0 = Y.today(), subs = t.subtasks || [], doneSubs = subs.filter((s) => s.done).length;
    const list = lists.find((l) => l.id === t.list);
    const meta = [
      t.due ? `<span class="${!t.done && t.due < d0 ? "od" : t.due === d0 ? "td" : ""}">${K.icon("today")}${esc(t.due === d0 ? T("home.today") : Y.fmtDate(t.due, { weekday: "short", day: "numeric", month: "short" }))}${t.time ? " " + esc(t.time) : ""}</span>` : "",
      subs.length ? `<span>${K.icon("list")}${doneSubs}/${subs.length}</span>` : "",
      t.repeat ? `<span>${K.icon("repeat")}</span>` : "",
      t.remind_at && !t.done ? `<span>${K.icon("alarm")}</span>` : "",
      showList && list ? `<span><i class="dot" style="background:${esc(list.color || "var(--text-3)")}"></i>${esc(list.name)}</span>` : "",
      t.notes ? `<span>${K.icon("note")}</span>` : "",
    ].filter(Boolean).join("");
    const open = subs.length && !t.done && !folded.has(t.id);
    return `<div class="row tappable task-row ${t.done ? "done" : ""}" data-id="${esc(t.id)}">
      <span class="check-round ${t.done ? "on" : t.priority ? "p" + t.priority : ""}" data-toggle="${esc(t.id)}"></span>
      <div class="body"><div class="name">${esc(t.title)}</div>${meta ? `<div class="task-meta">${meta}</div>` : ""}
        ${subs.length && !t.done ? `<div class="sub-meter"><i style="width:${Math.round(100 * doneSubs / subs.length)}%"></i></div>` : ""}</div>
      ${subs.length && !t.done ? `<button class="icon-btn sub-fold ${open ? "open" : ""}" data-fold="${esc(t.id)}" aria-label="sub-tasks">${K.icon("expand")}</button>` : ""}</div>
      ${open ? `<div class="sub-rows">${subs.map((s, i) => `<div class="sub-row ${s.done ? "done" : ""}" data-subtoggle="${esc(t.id)}:${i}"><span class="check-round sm ${s.done ? "on" : ""}"></span><span>${esc(s.title)}</span></div>`).join("")}
        <button class="sub-add" data-subadd="${esc(t.id)}">${K.icon("add")}${esc(T("todo.add_sub_btn"))}</button></div>` : ""}`;
  }

  async function render(root, ctx) {
    const [tasks, lists] = await Promise.all([tasksDb.list(), listsDb.list()]);
    lists.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(b.name));
    if (!["all", "today", "upcoming", "important"].includes(view) && !lists.some((l) => l.id === view)) view = "all";
    const d0 = Y.today();
    const inView = (t) => view === "all" ? true : view === "today" ? (t.due && t.due <= d0) : view === "upcoming" ? !!t.due
      : view === "important" ? t.priority > 0 : t.list === view;
    const open = tasks.filter((t) => !t.done && inView(t)).sort(sorter);
    const done = tasks.filter((t) => t.done && inView(t)).sort((a, b) => (b.done_at || 0) - (a.done_at || 0));
    const count = (fn) => tasks.filter((t) => !t.done && fn(t)).length;
    const chip = (id, label, n, color) => `<button class="chip-btn ${view === id ? "on" : ""}" data-v="${esc(id)}">${color ? `<i class="dot" style="background:${esc(color)}"></i>` : ""}${esc(label)}${n ? ` <span class="cnt">${n}</span>` : ""}</button>`;
    const cur = lists.find((l) => l.id === view);
    const showList = !cur;
    let body;
    if (!open.length && !done.length) {
      body = `<div class="section">${K.emptyState({ icon: "t_todo", title: T("todo.empty"), text: T("todo.empty_hint") })}</div>`;
    } else if (sortBy === "due" && view !== "today") {
      body = GROUPS.map((g) => [g, open.filter((t) => groupOf(t, d0) === g)]).filter(([, l]) => l.length).map(([g, l]) =>
        `<div class="section">${K.sectionHead(T(`todo.g_${g}`) + ` · ${l.length}`)}${l.map((t) => taskRow(t, lists, showList)).join("")}</div>`).join("");
    } else {
      body = open.length ? `<div class="section">${open.map((t) => taskRow(t, lists, showList)).join("")}</div>` : "";
    }
    if (done.length) body += `<div class="section"><button class="collapse-head ${showDone ? "open" : ""}" data-t="done">${esc(T("todo.done_n", { n: done.length }))}<span style="flex:1"></span>${K.icon("expand")}</button>
      ${showDone ? done.slice(0, 100).map((t) => taskRow(t, lists, showList)).join("") + `<button class="home-more" data-t="clear">${esc(T("todo.clear_done"))}</button>` : ""}</div>`;

    root.innerHTML = `<div class="page">
      ${Y.bar(cur ? cur.name : ctx.title, { subtitle: T("todo.left", { n: count(() => true) }),
        actions: Y.iconBtn("sort", 'data-t="sort" aria-label="sort"') + (cur ? Y.iconBtn("more", 'data-t="list" aria-label="list"') : "") })}
      <div class="chips">${chip("all", T("todo.inbox"), count(() => true))}${chip("today", T("home.today"), count((t) => t.due && t.due <= d0))}
        ${chip("upcoming", T("todo.upcoming"), 0)}${chip("important", T("todo.important"), count((t) => t.priority > 0))}
        ${lists.map((l) => chip(l.id, l.name, count((t) => t.list === l.id), l.color || "var(--text-3)")).join("")}
        <button class="chip-btn" data-t="newlist">${Y.svg("add")}${esc(T("todo.list"))}</button></div>
      ${body}
      <form class="quick-add" data-t="add"><input name="title" placeholder="${esc(T("todo.add_placeholder"))}" autocomplete="off" enterkeyhint="done">
        <button type="button" class="qa-opt" data-t="addfull" aria-label="details">${K.icon("tune")}</button><button aria-label="add">${Y.svg("add")}</button></form></div>`;

    root.querySelector("[data-t=add]").onsubmit = async (e) => {
      e.preventDefault();
      const q = parseQuick(e.target.title.value);
      if (!q.title) return;
      await tasksDb.create({ title: q.title, due: q.due || (view === "today" ? d0 : ""), priority: q.priority || (view === "important" ? 1 : 0),
        list: cur ? cur.id : "", done: false, subtasks: [] });
      Y.haptic("light"); Y.refresh().then(() => root.querySelector("[data-t=add] input")?.focus());
    };
    root.onclick = async (e) => {
      const v = e.target.closest("[data-v]");
      if (v) { view = v.dataset.v; remember(); return Y.refresh(); }
      const fold = e.target.closest("[data-fold]");
      if (fold) { folded.has(fold.dataset.fold) ? folded.delete(fold.dataset.fold) : folded.add(fold.dataset.fold); return Y.refresh(); }
      const st = e.target.closest("[data-subtoggle]");
      if (st) {                                  // tick a sub-task right in the list; the last one finishes the task
        const [id, i] = st.dataset.subtoggle.split(":");
        const t = tasks.find((x) => x.id === id), subs = (t.subtasks || []).map((s) => ({ ...s }));
        subs[i].done = !subs[i].done;
        st.classList.toggle("done", subs[i].done); st.querySelector(".check-round").classList.toggle("on", subs[i].done);
        Y.haptic(subs[i].done ? "ok" : "light");
        // a ticked item goes to the end of the list (a shopping list: what is in the basket moves down), unticked back up
        const ch = subs[i], sorted = [...subs.filter((x) => !x.done), ...subs.filter((x) => x.done)];
        if (subs[i].done) st.classList.add("leaving");
        await saveSubs(t, sorted, sorted.indexOf(ch));
        return setTimeout(() => Y.refresh(), 260);
      }
      const sa = e.target.closest("[data-subadd]");
      if (sa) {
        const t = tasks.find((x) => x.id === sa.dataset.subadd);
        const v = await Y.form(t.title, [{ key: "title", label: T("todo.add_sub"), required: true }], {}, { ok: T("common.add") });
        if (v) { await tasksDb.put(t.id, { ...t, subtasks: [...(t.subtasks || []), { id: Y.uid(), title: v.title, done: false }] }); Y.refresh(); }
        return;
      }
      const tog = e.target.closest("[data-toggle]");
      if (tog) {
        const t = tasks.find((x) => x.id === tog.dataset.toggle);
        tog.classList.toggle("on", !t.done); Y.haptic(t.done ? "light" : "ok");
        await toggleTask(t);
        setTimeout(() => Y.refresh(), t.done ? 0 : 250); return;
      }
      const act = e.target.closest("[data-t]")?.dataset.t;
      if (act === "done") { showDone = !showDone; return Y.refresh(); }
      if (act === "clear") {
        if (await Y.confirmDialog(T("todo.clear_done"), T("todo.clear_done_q", { n: done.length }), T("common.delete"), true)) {
          for (const t of done) await tasksDb.del(t.id);
          Y.refresh();
        }
        return;
      }
      if (act === "sort") {
        const k = await Y.menu(e.target.closest("button"), [["due", T("todo.sort_due")], ["priority", T("todo.sort_priority")], ["created", T("todo.sort_created")], ["title", T("todo.sort_title")]]
          .map(([key, label]) => ({ key, label: (sortBy === key ? "✓ " : "") + label })));
        if (k) { sortBy = k; remember(); Y.refresh(); }
        return;
      }
      if (act === "newlist" || (act === "list" && cur)) return editList(cur && act === "list" ? cur : null, tasks);
      if (act === "addfull") { const t = { title: root.querySelector("[data-t=add] input").value.trim(), list: cur ? cur.id : "", due: view === "today" ? d0 : "", priority: 0, done: false, subtasks: [] }; return editTask(t, lists, true); }
      const rowEl = e.target.closest("[data-id]");
      if (rowEl) editTask(tasks.find((x) => x.id === rowEl.dataset.id), lists);
    };
  }

  /** Save sub-tasks; when the last one is ticked the task is done (with Undo), unticking one reopens it. */
  async function saveSubs(t, subs, changed) {
    const all = subs.length && subs.every((s) => s.done);
    if (all && !t.done) {
      const before = { ...t, subtasks: subs.map((s) => ({ ...s })) };
      await toggleTask({ ...t, subtasks: subs });
      Y.snackbar(T("todo.auto_done", { title: t.title }), 5000, { action: T("todo.undo"), onAction: async () => {
        await tasksDb.put(t.id, { ...before, done: false, done_at: null, subtasks: before.subtasks.map((s, i) => (i === changed ? { ...s, done: false } : s)) });
        Y.refresh();
      } });
      return;
    }
    await tasksDb.put(t.id, { ...t, subtasks: subs, ...(t.done && !all ? { done: false, done_at: null } : {}) });
  }

  async function toggleTask(t) {
    if (!t.done && t.repeat) {   // a repeating task moves to its next date instead of being finished
      await tasksDb.put(t.id, { ...t, due: nextDue(t), subtasks: (t.subtasks || []).map((s) => ({ ...s, done: false })),
        remind_at: t.remind_at ? t.remind_at + (new Date(nextDue(t)) - new Date(t.due || Y.today())) / 1000 : null });
      Y.snackbar(T("todo.next_on", { date: Y.fmtDate(nextDue(t), { weekday: "short", day: "numeric", month: "short" }) }));
      return;
    }
    await tasksDb.put(t.id, { ...t, done: !t.done, done_at: t.done ? null : Math.floor(Date.now() / 1000) });
  }

  /** Full task editor in a sheet: title, notes, list, date & time, priority, repeat, reminder, sub-tasks. */
  async function editTask(t, lists, isNew = false) {
    let subs = (t.subtasks || []).map((s) => ({ ...s }));
    const subHtml = () => subs.map((s, i) => `<div class="row"><span class="check-round sm ${s.done ? "on" : ""}" data-sub="${i}"></span>
      <input class="inline" data-subt="${i}" value="${esc(s.title)}"><button class="icon-btn" data-subdel="${i}" style="width:32px;height:32px">${Y.svg("close")}</button></div>`).join("");
    const opt = (pairs, val) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? "") ? "selected" : ""}>${esc(l)}</option>`).join("");
    const res = await Y.sheet(`<h3>${esc(isNew ? T("todo.new") : T("todo.edit"))}</h3>
      <label class="field"><span>${esc(T("todo.title"))}</span><input name="title" value="${esc(t.title)}"></label>
      <div class="field-row"><label class="field"><span>${esc(T("todo.due"))}</span><input type="date" name="due" value="${esc(t.due || "")}"></label>
        <label class="field"><span>${esc(T("calendar.time"))}</span><input type="time" name="time" value="${esc(t.time || "")}"></label></div>
      <label class="field"><span>${esc(T("todo.priority"))}</span>${K.segmented("prio", PRIO(), t.priority || 0)}</label>
      <div class="field-row"><label class="field"><span>${esc(T("todo.list"))}</span><select name="list">${opt([["", T("todo.inbox")], ...lists.map((l) => [l.id, l.name])], t.list)}</select></label>
        <label class="field"><span>${esc(T("todo.repeat"))}</span><select name="repeat">${opt([["", T("todo.r_none")], ["daily", T("todo.r_daily")], ["weekly", T("todo.r_weekly")], ["monthly", T("todo.r_monthly")], ["yearly", T("todo.r_yearly")]], t.repeat)}</select></label></div>
      <label class="field"><span>${esc(T("todo.remind"))}</span><input type="datetime-local" name="remind" value="${esc(toLocalInput(t.remind_at))}"><div class="hint">${esc(T("todo.remind_hint"))}</div></label>
      <div class="field"><span>${esc(T("todo.subtasks"))}</span><div class="section sub-list" style="margin:0"><div data-subs>${subHtml()}</div>
        <div class="row"><span style="width:18px"></span><input class="inline" data-newsub placeholder="${esc(T("todo.add_sub"))}" enterkeyhint="done"></div></div></div>
      <label class="field"><span>${esc(T("todo.notes"))}</span><textarea name="notes" rows="3">${esc(t.notes || "")}</textarea></label>
      <div class="buttons">${isNew ? "" : `<button class="btn flat danger" data-v="del" style="margin-right:auto">${esc(T("common.delete"))}</button>`}
        <button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => {
      let prio = t.priority || 0;
      const redraw = () => { box.querySelector("[data-subs]").innerHTML = subHtml(); };
      box.addEventListener("click", (e) => {
        const sg = e.target.closest("[data-seg=prio]");
        if (sg) { prio = Number(sg.dataset.val); box.querySelectorAll("[data-seg=prio]").forEach((x) => x.classList.toggle("on", x === sg)); return; }
        const sb = e.target.closest("[data-sub]"); if (sb) { subs[sb.dataset.sub].done = !subs[sb.dataset.sub].done; redraw(); return; }
        const sd = e.target.closest("[data-subdel]"); if (sd) { subs.splice(Number(sd.dataset.subdel), 1); redraw(); return; }
        const b = e.target.closest("[data-v]"); if (!b) return;
        if (b.dataset.v === "0") return close(null);
        if (b.dataset.v === "del") return close("__delete__");
        const f = (n) => box.querySelector(`[name=${n}]`).value.trim();
        if (!f("title")) { box.querySelector("[name=title]").focus(); return; }
        const pending = box.querySelector("[data-newsub]").value.trim();
        if (pending) subs.push({ id: Y.uid(), title: pending, done: false });
        close({ title: f("title"), due: f("due"), time: f("time"), list: f("list"), repeat: f("repeat"), notes: f("notes"),
          remind_at: fromLocalInput(f("remind")), priority: prio, subtasks: subs.filter((s) => s.title) });
      });
      box.addEventListener("input", (e) => { const i = e.target.dataset.subt; if (i != null) subs[i].title = e.target.value; });
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target.matches("[data-newsub]")) {
          e.preventDefault(); const v = e.target.value.trim(); if (!v) return;
          subs.push({ id: Y.uid(), title: v, done: false }); e.target.value = ""; redraw();
        }
      });
    } });
    if (!res) return;
    if (res === "__delete__") {
      if (await Y.confirmDialog(T("todo.delete_q"), t.title, T("common.delete"), true)) { await tasksDb.del(t.id); Y.refresh(); }
      return;
    }
    const finished = res.subtasks.length && res.subtasks.every((s) => s.done) && !t.done;   // all sub-tasks ticked in the editor
    if (isNew) await tasksDb.create({ ...t, ...res, done: !!finished, done_at: finished ? Math.floor(Date.now() / 1000) : null });
    else if (finished) { await toggleTask({ ...t, ...res }); Y.snackbar(T("todo.auto_done", { title: res.title }), 3500); }
    else await tasksDb.put(t.id, { ...t, ...res });
    Y.haptic("ok"); Y.refresh();
  }

  async function editList(l, tasks) {
    const colors = K.COLORS.slice(0, 8);
    const v = await Y.form(l ? T("todo.list") : T("todo.new_list"), [{ key: "name", label: T("todo.list_name"), required: true },
      { key: "color", label: T("todo.color"), type: "colors", options: colors }], l || { color: colors[0] }, { danger: l ? T("todo.delete_list") : null });
    if (!v) return;
    if (v === "__delete__") {
      const mine = tasks.filter((t) => t.list === l.id);
      const k = mine.length ? await Y.actionSheet(T("todo.delete_list"), [{ key: "move", label: T("todo.move_to_inbox", { n: mine.length }), icon: K.G.inbox },
        { key: "all", label: T("todo.delete_with_tasks", { n: mine.length }), icon: K.G.del, danger: true }]) : "all";
      if (!k) return;
      for (const t of mine) k === "move" ? await tasksDb.put(t.id, { ...t, list: "" }) : await tasksDb.del(t.id);
      await listsDb.del(l.id); view = "all"; remember();
    } else if (l) await listsDb.put(l.id, { ...l, ...v });
    else { const n = await listsDb.create(v); view = n.id; remember(); }
    Y.refresh();
  }

  Y.apps.todo = { render };
})();
