// Finance: accounts (each in its own currency), expenses / income / transfers by category, a monthly budget, a month
// overview with a category donut and a 6-month chart, and the month plan: regular payments and incomes on their days
// (taxes on the 2nd, salary on the 4th, rent on the 26th...) and loans with their payment schedule, on a time line with
// the balance day by day; "paid" turns a plan item into a transaction.
// Money in other currencies is counted in the main currency (Settings) by the ECB rate of the day.
// Data: docs finance/tx, finance/accounts, finance/settings ("main": currency, budget), finance/plan, finance/loans.
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const txDb = Y.docs("finance", "tx"), accDb = Y.docs("finance", "accounts"), setDb = Y.docs("finance", "settings");
  const planDb = Y.docs("finance", "plan"), loanDb = Y.docs("finance", "loans");
  const EXP = ["food", "transport", "home", "bills", "shopping", "health", "fun", "travel", "education", "gifts", "other"];
  const INC = ["salary", "freelance", "gifts", "other"];
  const CCOL = { food: "#e0a030", transport: "#3a86e8", home: "#8e4ee0", bills: "#6b7280", shopping: "#d6409f", health: "#e5484d", fun: "#0f9f8f",
    travel: "#1f9d55", education: "#5b6ee8", gifts: "#f06a3d", other: "#9898a3", salary: "#1f9d55", freelance: "#0f9f8f" };
  const CURRENCIES = ["PLN", "EUR", "USD", "UAH", "GBP", "CZK", "CHF", "BYN", "RUB", "KZT", "SEK", "NOK", "DKK"];
  let month = Y.today().slice(0, 7), tab = "overview", rates = null, ratesDate = "";

  const cat = (c) => T(`finance.c_${c}`);
  const monthLabel = (m) => new Date(m + "-01T12:00:00").toLocaleDateString(Y.state.me.lang, { month: "long", year: "numeric" });
  const shiftMonth = (m, n) => { const d = new Date(m + "-01T12:00:00"); d.setMonth(d.getMonth() + n); return Y.isoDay(d).slice(0, 7); };
  const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

  async function load() {
    const [tx, accounts, settings, plan, loans] = await Promise.all([txDb.list(), accDb.list(), setDb.list(), planDb.list(), loanDb.list()]);
    const main = { currency: "PLN", budget: 0, ...(settings.find((s) => s.id === "main") || {}) };
    if (!accounts.length) accounts.push({ ...(await accDb.create({ name: T("finance.main_account"), start: 0, color: K.COLORS[0], currency: main.currency })) });
    accounts.sort((a, b) => (a._created || 0) - (b._created || 0));
    if (!rates) {
      const r = await Y.api("/api/rates").catch(() => null);
      rates = r?.rates || { EUR: 1 }; ratesDate = r?.date || "";
    }
    return { tx, accounts, main, plan, loans };
  }
  /** An amount in another currency, counted in `to` by the ECB rate (unknown currency: as is). */
  const conv = (v, from, to) => (!from || from === to || !rates[from] || !rates[to]) ? Number(v) || 0 : (Number(v) || 0) / rates[from] * rates[to];
  const accCur = (accounts, id, main) => accounts.find((a) => a.id === id)?.currency || main.currency;
  /** The balance of one account in its own currency (a transfer between currencies uses the received amount). */
  const balanceOf = (acc, tx) => tx.reduce((s, t) => s + (t.account === acc.id ? (t.type === "income" ? +t.amount : -t.amount) : 0)
    + (t.type === "transfer" && t.to === acc.id ? +(t.to_amount ?? t.amount) : 0), Number(acc.start || 0));

  // ---- loans: an annuity payment every month on its day, the balance that is left ----
  const loanPay = (l) => { const n = Math.max(1, Number(l.months) || 1), P = Number(l.amount) || 0, r = (Number(l.rate) || 0) / 1200; return r ? P * r / (1 - Math.pow(1 + r, -n)) : P / n; };
  const loanLeft = (l, k) => { const P = Number(l.amount) || 0, r = (Number(l.rate) || 0) / 1200, pay = loanPay(l); return Math.max(0, r ? P * Math.pow(1 + r, k) - pay * (Math.pow(1 + r, k) - 1) / r : P - pay * k); };
  const loanEnd = (l) => shiftMonth(l.start, Math.max(1, Number(l.months) || 1) - 1);
  /** Loans become plan items: one payment a month from the first month to the last. */
  const loanItems = (loans) => loans.map((l) => ({ id: `loan:${l.id}`, loan: l, title: l.title, type: "expense", amount: Math.round(loanPay(l) * 100) / 100, day: l.day || 1,
    category: "bills", account: l.account, currency: l.currency, from: l.start, until: loanEnd(l) }));

  async function render(root, ctx) {
    const { tx, accounts, main, plan, loans } = await load();
    const cur = main.currency;
    const inMain = (t) => conv(t.amount, accCur(accounts, t.account, main), cur);
    const inMonth = tx.filter((t) => String(t.date).startsWith(month));
    const exp = inMonth.filter((t) => t.type === "expense"), inc = inMonth.filter((t) => t.type === "income");
    const sum = (l) => l.reduce((s, t) => s + inMain(t), 0);
    const spent = sum(exp), earned = sum(inc);
    const byCat = EXP.map((c) => ({ c, v: sum(exp.filter((t) => (t.category || "other") === c)) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5));
    const accName = (id) => accounts.find((a) => a.id === id)?.name || "";
    const multi = accounts.some((a) => (a.currency || cur) !== cur);
    let body = "";
    if (tab === "plan") body = planHtml(plan, loans, tx, accounts, main);
    else if (tab === "overview") {
      const total = accounts.reduce((s, a) => s + conv(balanceOf(a, tx), a.currency || cur, cur), 0);
      body = `${K.statCards([
          { k: T("finance.spent"), v: K.money(spent, cur), meter: main.budget ? 100 * spent / main.budget : null, mcls: main.budget && spent > main.budget ? "bad" : spent > 0.85 * main.budget ? "warn" : "ok",
            d: main.budget ? T("finance.budget_left", { sum: K.money(Math.max(0, main.budget - spent), cur) }) : "" },
          { k: T("finance.income"), v: K.money(earned, cur), color: "var(--green)", d: T("finance.saved", { sum: K.money(earned - spent, cur) }), dcls: earned - spent >= 0 ? "up" : "down" }], "cols2")}
        <div class="wide-grid">
        <div class="section">${K.sectionHead(T("finance.by_category"))}
          ${byCat.length ? `<div style="display:flex;justify-content:center;padding:6px 0 4px">${K.donut(byCat.map((x) => ({ value: x.v, color: CCOL[x.c] })), K.money(spent, cur), T("finance.spent").toLowerCase())}</div>
            ${K.hbars(byCat.map((x) => ({ label: cat(x.c), value: x.v, text: K.money(x.v, cur), color: CCOL[x.c] })))}<div style="height:8px"></div>`
          : `<div class="empty">${esc(T("finance.no_expenses"))}</div>`}</div>
        <div><div class="section">${K.sectionHead(T("finance.six_months"))}
          ${K.bars(months.map((m) => Math.round(sum(tx.filter((t) => t.type === "expense" && String(t.date).startsWith(m))))),
            months.map((m) => new Date(m + "-01T12:00:00").toLocaleDateString(Y.state.me.lang, { month: "short" })), { goal: main.budget || 0, hi: 5 })}</div>
        <div class="section">${K.sectionHead(T("finance.accounts"), `<button class="mini-btn" data-acc="new">${Y.svg("add")}${esc(T("finance.account"))}</button>`)}
          ${accounts.map((a) => Y.row({ av: `<div class="avatar" style="background:${esc(a.color || K.COLORS[0])}">${K.icon("wallet")}</div>`, name: a.name,
            sub: (a.currency || cur) !== cur ? `≈ ${K.money(conv(balanceOf(a, tx), a.currency, cur), cur)}` : "",
            value: `<b style="color:var(--text)">${esc(K.money(balanceOf(a, tx), a.currency || cur))}</b>`, attrs: `data-acc="${esc(a.id)}"` })).join("")}
          ${accounts.length > 1 ? Y.row({ icon: "wallet", name: T("finance.total"), sub: multi ? T("finance.in_main", { cur, date: ratesDate }) : "", value: `<b>${esc(K.money(total, cur))}</b>` }) : ""}</div></div></div>`;
    } else {
      const days = [...new Set(inMonth.map((t) => t.date))].sort().reverse();
      body = days.length ? days.map((d) => `<div class="section">${K.sectionHead(Y.fmtDate(d, { weekday: "long", day: "numeric", month: "long" }))}
        ${inMonth.filter((t) => t.date === d).sort((a, b) => (b._created || 0) - (a._created || 0)).map((t) => Y.row({
          av: `<div class="avatar" style="background:${esc(t.type === "transfer" ? "#6b7280" : CCOL[t.category] || "#9898a3")}">${K.icon(t.type === "income" ? "up" : t.type === "transfer" ? "repeat" : "down")}</div>`,
          name: t.note || (t.type === "transfer" ? T("finance.transfer") : cat(t.category || "other")), raw: false,
          sub: [t.type === "transfer" ? `${accName(t.account)} → ${accName(t.to)}` : cat(t.category || "other"), accounts.length > 1 && t.type !== "transfer" ? accName(t.account) : ""].filter(Boolean).join(" · "),
          value: `<b style="color:${t.type === "income" ? "var(--green)" : "var(--text)"}">${t.type === "income" ? "+" : t.type === "expense" ? "−" : ""}${esc(K.money(t.amount, accCur(accounts, t.account, main)))}</b>`,
          attrs: `data-tx="${esc(t.id)}"` })).join("")}</div>`).join("")
        : `<div class="section">${K.emptyState({ icon: "t_finance", title: T("finance.no_tx"), text: T("finance.no_tx_hint") })}</div>`;
    }
    root.innerHTML = `<div class="page">${Y.bar(ctx.title, { subtitle: monthLabel(month), actions: Y.iconBtn("left", 'data-m="-1" aria-label="prev"') + Y.iconBtn("right", 'data-m="1" aria-label="next"') + Y.iconBtn("tune", 'data-settings aria-label="settings"') })}
      <div class="chips">${K.segmented("tab", [["overview", T("finance.overview")], ["plan", T("finance.plan")], ["list", T("finance.history")]], tab)}</div>
      ${body}
      <button class="fab" data-add>${Y.svg("add")}<span>${esc(T("finance.add"))}</span></button></div>`;
    root.querySelector(".chips .segmented").style.flex = "1";
    const all = { tx, accounts, main, plan, loans };
    root.onclick = async (e) => {
      const sg = e.target.closest("[data-seg=tab]"); if (sg) { tab = sg.dataset.val; return Y.refresh(); }
      const m = e.target.closest("[data-m]"); if (m) { month = shiftMonth(month, Number(m.dataset.m)); return Y.refresh(); }
      if (e.target.closest("[data-add]")) { if (tab === "plan" ? await addPlanMenu(all) : await editTx(null, accounts, main)) Y.refresh(); return; }
      if (e.target.closest("[data-addloan]")) { if (await editLoan(null, all)) Y.refresh(); return; }
      const ln = e.target.closest("[data-loan]");
      if (ln) { if (await loanSheet(loans.find((x) => x.id === ln.dataset.loan), all)) Y.refresh(); return; }
      const pd = e.target.closest("[data-paid]");
      if (pd) { const it = planItems(plan, loans).find((x) => x.id === pd.dataset.paid); if (it && await markPaid(it, tx, accounts, main)) Y.refresh(); return; }
      const pi = e.target.closest("[data-plan]");
      if (pi) { if (await planItem(planItems(plan, loans).find((x) => x.id === pi.dataset.plan), all)) Y.refresh(); return; }
      if (e.target.closest("[data-settings]")) return settingsForm(main, accounts);
      const t = e.target.closest("[data-tx]"); if (t) { if (await editTx(tx.find((x) => x.id === t.dataset.tx), accounts, main)) Y.refresh(); return; }
      const a = e.target.closest("[data-acc]"); if (a) return editAccount(a.dataset.acc === "new" ? null : accounts.find((x) => x.id === a.dataset.acc), tx, main);
    };
  }

  /** Add / edit a transaction: type, amount (in the account's currency), category chips, account(s), date, note. */
  async function editTx(t, accounts, main) {
    let type = t?.type || "expense", category = t?.category || "food";
    const catChips = () => (type === "income" ? INC : EXP).map((c) => `<button type="button" class="chip-btn ${c === category ? "on" : ""}" data-cat="${c}"><i class="dot" style="background:${CCOL[c]}"></i>${esc(cat(c))}</button>`).join("");
    const opts = (val) => accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === val ? "selected" : ""}>${esc(a.name)}${(a.currency || main.currency) !== main.currency ? " · " + esc(a.currency) : ""}</option>`).join("");
    const curOf = (id) => accCur(accounts, id, main);
    const res = await Y.sheet(`<h3>${esc(t ? T("finance.edit") : T("finance.add"))}</h3>
      ${K.segmented("type", [["expense", T("finance.expense")], ["income", T("finance.income")], ["transfer", T("finance.transfer")]], type)}
      <label class="field"><span>${esc(T("finance.amount"))} · <b data-cur>${esc(curOf(t?.account || accounts[0].id))}</b></span><input name="amount" type="number" inputmode="decimal" step="0.01" value="${esc(t?.amount ?? "")}" style="font-size:24px;font-weight:700;height:54px"></label>
      <div class="field" data-catbox style="${type === "transfer" ? "display:none" : ""}"><span>${esc(T("finance.category"))}</span><div class="chips wrap" style="justify-content:flex-start;padding:0">${catChips()}</div></div>
      <div class="field-row"><label class="field"><span>${esc(T("finance.account"))}</span><select name="account">${opts(t?.account || accounts[0].id)}</select></label>
        <label class="field" data-to style="${type === "transfer" ? "" : "display:none"}"><span>${esc(T("finance.to_account"))}</span><select name="to">${opts(t?.to || accounts[1]?.id || accounts[0].id)}</select></label>
        <label class="field" data-date style="${type === "transfer" ? "display:none" : ""}"><span>${esc(T("calendar.date"))}</span><input type="date" name="date" value="${esc(t?.date || Y.today())}"></label></div>
      <label class="field" data-toamt style="display:none"><span>${esc(T("finance.received"))} · <b data-tocur></b></span><input name="to_amount" type="number" inputmode="decimal" step="0.01" value="${esc(t?.to_amount ?? "")}"></label>
      <label class="field"><span>${esc(T("finance.note"))}</span><input name="note" value="${esc(t?.note || "")}" placeholder="${esc(T("finance.note_ph"))}"></label>
      <div class="buttons">${t ? `<button class="btn flat danger" data-v="del" style="margin-right:auto">${esc(T("common.delete"))}</button>` : ""}
        <button class="btn flat" data-v="0">${esc(T("common.cancel"))}</button><button class="btn flat" data-v="1">${esc(T("common.save"))}</button></div>`,
    { onOpen: (box, close) => {
      const v = (n) => box.querySelector(`[name=${n}]`);
      const sync = () => {                     // currencies follow the chosen accounts; a transfer between currencies asks what arrived
        box.querySelector("[data-cur]").textContent = curOf(v("account").value);
        const diff = type === "transfer" && curOf(v("account").value) !== curOf(v("to").value);
        box.querySelector("[data-toamt]").style.display = diff ? "" : "none";
        box.querySelector("[data-tocur]").textContent = curOf(v("to").value);
        if (diff && !v("to_amount").value && v("amount").value) v("to_amount").value = Math.round(conv(v("amount").value, curOf(v("account").value), curOf(v("to").value)) * 100) / 100;
      };
      sync(); box.addEventListener("change", sync);
      setTimeout(() => v("amount").focus(), 120);
      box.addEventListener("click", (e) => {
        const sg = e.target.closest("[data-seg=type]");
        if (sg) {
          type = sg.dataset.val; box.querySelectorAll("[data-seg=type]").forEach((x) => x.classList.toggle("on", x === sg));
          if (type === "income" && !INC.includes(category)) category = "salary";
          if (type === "expense" && !EXP.includes(category)) category = "food";
          box.querySelector("[data-catbox]").style.display = type === "transfer" ? "none" : "";
          box.querySelector("[data-catbox] .chips").innerHTML = catChips();
          box.querySelector("[data-to]").style.display = type === "transfer" ? "" : "none";
          box.querySelector("[data-date]").style.display = type === "transfer" ? "none" : "";
          sync(); return;
        }
        const c = e.target.closest("[data-cat]");
        if (c) { category = c.dataset.cat; box.querySelectorAll("[data-cat]").forEach((x) => x.classList.toggle("on", x === c)); return; }
        const b = e.target.closest("[data-v]"); if (!b) return;
        if (b.dataset.v === "0") return close(null);
        if (b.dataset.v === "del") return close("__delete__");
        const amount = Math.abs(Number(String(v("amount").value).replace(",", ".")));
        if (!amount) { v("amount").focus(); return; }
        const diff = type === "transfer" && curOf(v("account").value) !== curOf(v("to").value);
        close({ type, amount: Math.round(amount * 100) / 100, category: type === "transfer" ? "" : category, account: v("account").value,
          to: type === "transfer" ? v("to").value : "", date: v("date").value || Y.today(), note: v("note").value.trim(),
          ...(diff ? { to_amount: Math.abs(Number(String(v("to_amount").value).replace(",", "."))) || Math.round(conv(amount, curOf(v("account").value), curOf(v("to").value)) * 100) / 100 } : { to_amount: null }) });
      });
    } });
    if (!res) return false;
    if (res === "__delete__") { await txDb.del(t.id); return true; }
    t ? await txDb.put(t.id, { ...t, ...res }) : await txDb.create(res);
    Y.haptic("ok"); return true;
  }

  async function editAccount(a, tx, main) {
    const v = await Y.form(a ? T("finance.account") : T("finance.new_account"), [{ key: "name", label: T("finance.account_name"), required: true },
      { key: "currency", label: T("finance.acc_currency"), type: "select", options: CURRENCIES.map((c) => [c, c]), hint: T("finance.acc_currency_hint") },
      { key: "start", label: T("finance.start_balance"), type: "number", step: "0.01" }, { key: "color", label: T("todo.color"), type: "colors", options: K.COLORS.slice(0, 8) }],
      a ? { currency: main.currency, ...a } : { color: K.COLORS[1], start: 0, currency: main.currency }, { danger: a ? T("common.delete") : null });
    if (!v) return;
    if (v === "__delete__") {
      if (tx.some((t) => t.account === a.id || t.to === a.id)) { Y.snackbar(T("finance.account_used")); return; }
      await accDb.del(a.id);
    } else a ? await accDb.put(a.id, { ...a, ...v }) : await accDb.create(v);
    Y.refresh();
  }

  /** The finance profile: the main currency (totals, the plan line), the budget, and how other currencies are counted. */
  async function settingsForm(main, accounts) {
    const v = await Y.form(T("finance.settings"), [
      { key: "currency", label: T("finance.main_currency"), type: "select", options: CURRENCIES.map((c) => [c, c]), hint: T("finance.main_currency_hint") },
      { key: "budget", label: T("finance.budget"), type: "number", hint: T("finance.budget_hint") }], main);
    if (!v) return;
    await setDb.put("main", { ...main, ...v, budget: Number(v.budget) || 0 });
    for (const a of accounts.filter((x) => !x.currency)) await accDb.put(a.id, { ...a, currency: main.currency });   // old accounts keep their old currency
    Y.snackbar(T("finance.rates_note", { date: ratesDate || "—" }), 4000); Y.refresh();
  }

  // ---- the month plan ----
  const lastDay = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
  const dayOfPlan = (it, m) => Math.min(Number(it.day) || 1, lastDay(m));
  const active = (it, m) => it.active !== false && (!it.from || it.from <= m) && (!it.until || it.until >= m);
  const paidTx = (it, tx, m) => tx.find((t) => t.plan === it.id && String(t.date).startsWith(m));
  const planItems = (plan, loans) => [...plan, ...loanItems(loans)];

  /** Labels on the line: the items of one day share a card; cards go up in rows so neighbours never cover each other. */
  function lanes(groups, days) {
    const W = 15.5, rows = [];                                // a card is about 15% of the line wide
    return groups.map((g) => {
      const x = 100 * (g.d - 1) / Math.max(1, days - 1);
      let r = rows.findIndex((end) => end < x - W);
      if (r < 0) { rows.push(-Infinity); r = rows.length - 1; }
      rows[r] = x;
      return { ...g, x, row: r };
    });
  }

  function planHtml(plan, loans, tx, accounts, main) {
    const cur = main.currency;
    const items = planItems(plan, loans).filter((it) => active(it, month)).map((it) => ({ ...it, d: dayOfPlan(it, month), paid: paidTx(it, tx, month),
      v: conv(it.amount, it.currency || accCur(accounts, it.account, main), cur) })).sort((a, b) => a.d - b.d || (a.type === "income" ? -1 : 1));
    const loansHtml = loanSection(loans, tx, main);
    if (!plan.length && !loans.length) return `<div class="section">${K.emptyState({ icon: "t_finance", title: T("finance.plan_empty_t"), text: T("finance.plan_empty") })}
      <div style="padding:0 16px 16px;text-align:center;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn" data-add>${esc(T("finance.plan_add"))}</button>
      <button class="btn flat" data-addloan>${esc(T("finance.loan_add"))}</button></div></div>`;
    const days = lastDay(month), today = Y.today(), isNow = today.startsWith(month), todayN = isNow ? Number(today.slice(8, 10)) : month < today ? days + 1 : 0;
    // the money before this month: every account's start and everything before the month, in the main currency
    const start = accounts.reduce((s, a) => s + conv(a.start || 0, a.currency || cur, cur), 0) + tx.filter((t) => String(t.date) < month + "-01" && t.type !== "transfer")
      .reduce((s, t) => s + (t.type === "income" ? 1 : -1) * conv(t.amount, accCur(accounts, t.account, main), cur), 0);
    const done = tx.filter((t) => String(t.date).startsWith(month) && t.type !== "transfer");
    let bal = start, low = { v: Infinity, d: 0 };
    const line = [];
    for (let d = 1; d <= days; d++) {
      const iso = `${month}-${String(d).padStart(2, "0")}`;
      bal += done.filter((t) => t.date === iso).reduce((s, t) => s + (t.type === "income" ? 1 : -1) * conv(t.amount, accCur(accounts, t.account, main), cur), 0);
      bal += items.filter((it) => !it.paid && it.d === d).reduce((s, it) => s + (it.type === "income" ? it.v : -it.v), 0);
      line.push(bal);
      if (bal < low.v) low = { v: bal, d };
    }
    const inc = items.filter((x) => x.type === "income").reduce((s, x) => s + x.v, 0), exp = items.filter((x) => x.type !== "income").reduce((s, x) => s + x.v, 0);
    const lo = Math.min(0, ...line), hi = Math.max(1, ...line), y = (v) => 100 - 100 * (v - lo) / (hi - lo || 1);
    const pts = line.map((v, i) => `${(100 * i / (days - 1)).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
    const group = (type) => {
      const by = {};
      items.filter((x) => (x.type === "income") === (type === "in")).forEach((x) => { (by[x.d] = by[x.d] || []).push(x); });
      return lanes(Object.entries(by).map(([d, list]) => ({ d: Number(d), list })), days);
    };
    const card = (g, side) => `<div class="pl-card ${side} ${g.list.every((x) => x.paid) ? "paid" : g.d < todayN ? "late" : ""}" style="--x:${g.x.toFixed(2)}%;--row:${g.row}">
        <i class="pl-day-tag">${g.d}</i>${g.list.map((x) => `<button data-plan="${esc(x.id)}"><b>${esc(x.title)}</b><span>${x.type === "income" ? "+" : "−"}${esc(K.money(x.amount, x.currency || accCur(accounts, x.account, main)))}</span></button>`).join("")}</div>`;
    const top = group("in"), bot = group("out");
    const rowsTop = Math.max(1, ...top.map((g) => g.row + 1)), rowsBot = Math.max(1, ...bot.map((g) => g.row + 1));
    const step = 30 + 30 * Math.max(1, ...[...top, ...bot].map((g) => g.list.length));         // a row is as tall as the tallest card
    const foreign = items.some((x) => (x.currency || accCur(accounts, x.account, main)) !== cur) || accounts.some((a) => (a.currency || cur) !== cur);
    const dateTag = (it) => `<div class="pl-date ${it.type === "income" ? "in" : "out"}"><b>${it.d}</b><small>${esc(new Date(`${month}-${String(it.d).padStart(2, "0")}T12:00:00`).toLocaleDateString(Y.state.me.lang, { month: "short" }).replace(".", ""))}</small></div>`;
    return `${K.statCards([{ k: T("finance.plan_in"), v: K.money(inc, cur), color: "var(--green)" }, { k: T("finance.plan_out"), v: K.money(exp, cur) },
        { k: T("finance.plan_end"), v: K.money(line[line.length - 1], cur), color: line[line.length - 1] < 0 ? "var(--red)" : "", d: T("finance.plan_start", { sum: K.money(start, cur) }) }], "cols3")}
      ${low.v < 0 ? `<div class="banner warn"><div class="body"><b>${esc(T("finance.plan_short_t", { day: low.d }))}</b>${esc(T("finance.plan_short", { sum: K.money(-low.v, cur) }))}</div></div>` : ""}
      <div class="section pl-wrap"><div class="pl-line" style="--rows-top:${rowsTop};--rows-bot:${rowsBot};--step:${step}px">
        <div class="pl-top">${top.map((g) => card(g, "in")).join("")}</div>
        <div class="pl-axis"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${pts}" fill="none" vector-effect="non-scaling-stroke"/>${lo < 0 ? `<line x1="0" x2="100" y1="${y(0)}" y2="${y(0)}" class="zero" vector-effect="non-scaling-stroke"/>` : ""}</svg>
          <div class="pl-ticks">${Array.from({ length: days }, (_, i) => `<i class="${i + 1 === todayN ? "now" : ""} ${items.some((x) => x.d === i + 1) ? "has" : ""}" style="left:${(100 * i / (days - 1)).toFixed(2)}%">${[1, 5, 10, 15, 20, 25, days].includes(i + 1) || i + 1 === todayN ? `<small>${i + 1}</small>` : ""}</i>`).join("")}</div></div>
        <div class="pl-bot">${bot.map((g) => card(g, "out")).join("")}</div></div></div>
      <div class="section">${K.sectionHead(T("finance.plan_list"), `<button class="mini-btn" data-add>${Y.svg("add")}${esc(T("finance.add"))}</button>`)}
        ${items.map((it) => `<div class="row tappable pl-row" data-plan="${esc(it.id)}">${dateTag(it)}
          <div class="body"><div class="name">${esc(it.title)}${it.loan ? ` <span class="pill">${esc(T("finance.loan"))}</span>` : ""}</div>
            <div class="sub">${esc([it.paid ? T("finance.plan_paid_on", { date: Y.fmtDate(it.paid.date) }) : it.d < todayN ? T("finance.plan_late") : "", it.category ? cat(it.category) : "",
              (it.currency || accCur(accounts, it.account, main)) !== cur ? `≈ ${K.money(it.v, cur)}` : ""].filter(Boolean).join(" · "))}</div></div>
          <div class="value"><b style="color:${it.type === "income" ? "var(--green)" : "var(--text)"}">${it.type === "income" ? "+" : "−"}${esc(K.money(it.amount, it.currency || accCur(accounts, it.account, main)))}</b>
            ${it.paid ? `<i class="pl-ok">${Y.svg("check")}</i>` : `<button class="mini-btn" data-paid="${esc(it.id)}">${esc(T(it.type === "income" ? "finance.plan_got" : "finance.plan_pay"))}</button>`}</div></div>`).join("")
          || `<div class="empty">${esc(T("finance.plan_nothing"))}</div>`}</div>
      ${loansHtml}
      <div class="section-footer">${esc(T("finance.plan_hint"))}${foreign ? " " + esc(T("finance.in_main", { cur, date: ratesDate || "—" })) : ""}</div>`;
  }

  function loanSection(loans, tx, main) {
    return `<div class="section">${K.sectionHead(T("finance.loans"), `<button class="mini-btn" data-addloan>${Y.svg("add")}${esc(T("finance.loan_add"))}</button>`)}
      ${loans.map((l) => {
        const n = Math.max(1, Number(l.months) || 1), paid = Math.min(n, tx.filter((t) => t.plan === `loan:${l.id}`).length), left = loanLeft(l, paid), c = l.currency || main.currency;
        return `<div class="row tappable loan-row" data-loan="${esc(l.id)}"><div class="body"><div class="name">${esc(l.title)}</div>
          <div class="sub">${esc(T("finance.loan_sub", { pay: K.money(loanPay(l), c), n: paid, of: n, end: monthLabel(loanEnd(l)) }))}</div>
          <div class="loan-bar"><i style="width:${(100 * paid / n).toFixed(1)}%"></i></div></div>
          <div class="value"><b>${esc(K.money(left, c))}</b><small>${esc(T("finance.loan_left"))}</small></div></div>`;
      }).join("") || `<div class="empty">${esc(T("finance.loans_empty"))}</div>`}</div>`;
  }

  async function addPlanMenu(all) {
    const k = await Y.actionSheet(T("finance.add"), [{ key: "plan", label: T("finance.plan_add"), sub: T("finance.plan_add_sub"), icon: K.G.repeat },
      { key: "loan", label: T("finance.loan_add"), sub: T("finance.loan_add_sub"), icon: K.G.wallet }, { key: "tx", label: T("finance.add_tx"), sub: T("finance.add_tx_sub"), icon: K.G.add }]);
    if (k === "plan") return editPlan(null, all.accounts, all.main);
    if (k === "loan") return editLoan(null, all);
    if (k === "tx") return editTx(null, all.accounts, all.main);
    return false;
  }

  async function editPlan(it, accounts, main) {
    const v = await Y.form(it ? T("finance.plan_edit") : T("finance.plan_add"), [
      { key: "title", label: T("finance.plan_title"), required: true, placeholder: T("finance.plan_title_ph") },
      { key: "type", label: T("finance.plan_type"), type: "select", options: [["expense", T("finance.expense")], ["income", T("finance.income")]], half: true },
      { key: "day", label: T("finance.plan_day"), type: "number", required: true, half: true, hint: T("finance.plan_day_hint") },
      { key: "amount", label: T("finance.amount"), type: "number", step: "0.01", required: true, half: true },
      { key: "account", label: T("finance.account"), type: "select", options: accounts.map((a) => [a.id, `${a.name} · ${a.currency || main.currency}`]), half: true, hint: T("finance.plan_acc_hint") },
      { key: "category", label: T("finance.category"), type: "select", options: [...EXP, ...INC.filter((c) => !EXP.includes(c))].map((c) => [c, cat(c)]) },
      { key: "until", label: T("finance.plan_until"), type: "month", hint: T("finance.plan_until_hint") },
    ], it || { type: "expense", day: Number(Y.today().slice(8, 10)), category: "bills", account: accounts[0].id }, { danger: it ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") { await planDb.del(it.id); return true; }
    const data = { ...(it || {}), ...v, amount: Math.abs(Number(String(v.amount).replace(",", "."))) || 0, day: Math.max(1, Math.min(31, Math.round(Number(v.day) || 1))),
      currency: accCur(accounts, v.account, main), from: it?.from || month };
    it ? await planDb.put(it.id, data) : await planDb.create(data);
    Y.haptic("ok"); return true;
  }

  /** A loan: amount, yearly interest, how many months, from which month, the payment day — the payment is worked out. */
  async function editLoan(l, all) {
    const { accounts, main } = all;
    const v = await Y.form(l ? l.title : T("finance.loan_add"), [
      { key: "title", label: T("finance.loan_title"), required: true, placeholder: T("finance.loan_title_ph") },
      { key: "amount", label: T("finance.loan_amount"), type: "number", step: "0.01", required: true, half: true },
      { key: "rate", label: T("finance.loan_rate"), type: "number", step: "0.01", half: true, hint: T("finance.loan_rate_hint") },
      { key: "months", label: T("finance.loan_months"), type: "number", required: true, half: true },
      { key: "day", label: T("finance.plan_day"), type: "number", required: true, half: true },
      { key: "start", label: T("finance.loan_start"), type: "month", required: true },
      { key: "account", label: T("finance.loan_account"), type: "select", options: accounts.map((a) => [a.id, `${a.name} · ${a.currency || main.currency}`]) },
    ], l || { start: month, day: 10, months: 12, rate: "", account: accounts[0].id }, { danger: l ? T("common.delete") : null });
    if (!v) return false;
    if (v === "__delete__") { await loanDb.del(l.id); return true; }
    const data = { ...(l || {}), title: v.title, amount: Math.abs(Number(String(v.amount).replace(",", "."))) || 0, rate: Math.max(0, Number(String(v.rate || 0).replace(",", "."))) || 0,
      months: Math.max(1, Math.min(600, Math.round(Number(v.months) || 1))), day: Math.max(1, Math.min(31, Math.round(Number(v.day) || 1))), start: v.start || month,
      account: v.account, currency: accCur(accounts, v.account, main) };
    l ? await loanDb.put(l.id, data) : await loanDb.create(data);
    Y.snackbar(T("finance.loan_pay_is", { pay: K.money(loanPay(data), data.currency) }), 4000);
    return true;
  }

  /** One loan: what is paid and left, total interest, and the month-by-month schedule. */
  async function loanSheet(l, all) {
    if (!l) return false;
    const n = Math.max(1, Number(l.months) || 1), pay = loanPay(l), c = l.currency || all.main.currency, r = (Number(l.rate) || 0) / 1200;
    const paid = Math.min(n, all.tx.filter((t) => t.plan === `loan:${l.id}`).length);
    let rows = "", left = Number(l.amount) || 0;
    for (let k = 1; k <= n; k++) {
      const interest = left * r, princ = Math.min(left, pay - interest);
      left = Math.max(0, left - princ);
      rows += `<tr class="${k <= paid ? "done" : ""}"><td>${esc(monthLabel(shiftMonth(l.start, k - 1)))}</td><td>${esc(K.money(pay, c))}</td><td>${esc(K.money(interest, c))}</td><td>${esc(K.money(left, c))}</td></tr>`;
    }
    const k = await Y.sheet(`<h3>${esc(l.title)}</h3>
      <div class="loan-sum"><div><small>${esc(T("finance.loan_payment"))}</small><b>${esc(K.money(pay, c))}</b></div><div><small>${esc(T("finance.loan_left"))}</small><b>${esc(K.money(loanLeft(l, paid), c))}</b></div>
        <div><small>${esc(T("finance.loan_interest"))}</small><b>${esc(K.money(pay * n - (Number(l.amount) || 0), c))}</b></div></div>
      <div class="small" style="margin:6px 0 10px">${esc(T("finance.loan_sub", { pay: K.money(pay, c), n: paid, of: n, end: monthLabel(loanEnd(l)) }))}</div>
      <div class="loan-table"><table><thead><tr><th>${esc(T("finance.loan_month"))}</th><th>${esc(T("finance.loan_payment"))}</th><th>${esc(T("finance.loan_interest_m"))}</th><th>${esc(T("finance.loan_left"))}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="buttons"><button class="btn flat" data-v="edit">${esc(T("finance.loan_edit"))}</button><button class="btn flat" data-v="0">${esc(T("home.done"))}</button></div>`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) close(b.dataset.v); }) });
    if (k === "edit") return editLoan(l, all);
    return false;
  }

  async function planItem(it, all) {
    if (!it) return false;
    const { tx, accounts, main } = all;
    const paid = paidTx(it, tx, month);
    const k = await Y.actionSheet(it.title, [
      paid ? { key: "unpay", label: T("finance.plan_unpay"), sub: Y.fmtDate(paid.date), icon: K.G.repeat }
        : { key: "pay", label: T(it.type === "income" ? "finance.plan_got" : "finance.plan_pay"), sub: T("finance.plan_pay_sub"), icon: K.G.check },
      it.loan ? { key: "loan", label: T("finance.loan_open"), icon: K.G.wallet } : { key: "edit", label: T("finance.plan_edit"), icon: K.G.edit },
      ...(it.loan ? [] : [{ key: "skip", label: T(it.active === false ? "finance.plan_resume" : "finance.plan_pause"), icon: K.G.alarm }])]);
    if (k === "pay") return markPaid(it, tx, accounts, main);
    if (k === "unpay") { await txDb.del(paid.id); return true; }
    if (k === "edit") return editPlan(it, accounts, main);
    if (k === "loan") return loanSheet(it.loan, all);
    if (k === "skip") { await planDb.put(it.id, { ...it, active: it.active === false }); return true; }
    return false;
  }

  /** "Paid" / "Received": a real transaction on that day (the amount can be corrected), linked to the plan item. */
  async function markPaid(it, tx, accounts, main) {
    const day = `${month}-${String(dayOfPlan(it, month)).padStart(2, "0")}`;
    const c = it.currency || accCur(accounts, it.account, main);
    const v = await Y.form(it.title, [{ key: "amount", label: `${T("finance.amount")} · ${c}`, type: "number", step: "0.01" },
      { key: "date", label: T("calendar.date"), type: "date" }], { amount: it.amount, date: day <= Y.today() ? day : Y.today() }, { ok: T(it.type === "income" ? "finance.plan_got" : "finance.plan_pay") });
    if (!v) return false;
    await txDb.create({ type: it.type === "income" ? "income" : "expense", amount: Math.abs(Number(v.amount)) || it.amount, category: it.category || (it.type === "income" ? "salary" : "bills"),
      account: it.account || accounts[0].id, to: "", date: v.date || Y.today(), note: it.title, plan: it.id });
    Y.haptic("ok"); return true;
  }

  /** Home widget "+": add an expense without opening the app. */
  async function quick() {
    const { accounts, main } = await load();
    return editTx(null, accounts, main);
  }
  Y.apps.finance = { render, quick };
})();
