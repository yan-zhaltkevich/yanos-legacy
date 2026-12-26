// A questionnaire by link (forms.<domain>/<id>, core/yanos_core/forms.py): the start screen (language, terms, Start),
// then the form's sections one screen at a time, then Send. Answers are kept in this browser while it is being
// filled in, so a closed tab or a language switch loses nothing; the server only gets them on Send.
(function () {
  "use strict";
  const UI = {
    en: { badge: "Questionnaire", minutes: "about {m} min", questions: "Questions: {n}", accept: "I accept the {terms}",
      terms: "terms of use", start: "Start", resume: "Continue", next: "Next", back: "Back", send: "Send", sending: "Sending…",
      left: "Open for", days: "d", step: "Section {i} of {n}", task: "Skill check", rec: "≈ {s} s", idk: "I don't know",
      other: "Other (write your own)", skip: "You can skip any question.", final: "All done",
      finalText: "Answered: {a} of {n}. You can go back and add more, or send it now.",
      thanks: "Thank you!", thanksText: "Your answers have been sent.",
      expired: "This questionnaire is no longer open", full: "This questionnaire has collected all its answers",
      closed: "This questionnaire is closed", missing: "There is no such questionnaire", busy: "Too many attempts, try again later",
      sendErr: "Could not send. Check the connection and try again.", empty: "Answer at least one question first.",
      number: "Number" },
    pl: { badge: "Ankieta", minutes: "ok. {m} min", questions: "Pytania: {n}", accept: "Akceptuję {terms}",
      terms: "warunki korzystania", start: "Start", resume: "Kontynuuj", next: "Dalej", back: "Wstecz", send: "Wyślij", sending: "Wysyłanie…",
      left: "Dostępna jeszcze", days: "d", step: "Sekcja {i} z {n}", task: "Sprawdzian", rec: "≈ {s} s", idk: "Nie wiem",
      other: "Inne (wpisz)", skip: "Każde pytanie można pominąć.", final: "Gotowe",
      finalText: "Odpowiedzi: {a} z {n}. Możesz wrócić i uzupełnić albo wysłać teraz.",
      thanks: "Dziękujemy!", thanksText: "Odpowiedzi zostały wysłane.",
      expired: "Ta ankieta jest już niedostępna", full: "Ta ankieta zebrała już wszystkie odpowiedzi",
      closed: "Ta ankieta jest zamknięta", missing: "Nie ma takiej ankiety", busy: "Zbyt wiele prób, spróbuj później",
      sendErr: "Nie udało się wysłać. Sprawdź połączenie i spróbuj ponownie.", empty: "Najpierw odpowiedz choć na jedno pytanie.",
      number: "Liczba" },
    ru: { badge: "Анкета", minutes: "≈ {m} мин", questions: "Вопросов: {n}", accept: "Я принимаю {terms}",
      terms: "условия использования", start: "Начать", resume: "Продолжить", next: "Дальше", back: "Назад", send: "Отправить", sending: "Отправляем…",
      left: "Доступна ещё", days: "д", step: "Раздел {i} из {n}", task: "Проверка навыка", rec: "≈ {s} сек", idk: "Не знаю",
      other: "Другое (напишите)", skip: "Любой вопрос можно пропустить.", final: "Всё готово",
      finalText: "Отвечено: {a} из {n}. Можно вернуться и дополнить или отправить сейчас.",
      thanks: "Спасибо!", thanksText: "Ответы отправлены.",
      expired: "Срок этой анкеты закончился", full: "Анкета уже собрала все ответы",
      closed: "Анкета закрыта", missing: "Такой анкеты нет", busy: "Слишком много попыток, попробуйте позже",
      sendErr: "Не получилось отправить. Проверьте интернет и попробуйте ещё раз.", empty: "Сначала ответьте хотя бы на один вопрос.",
      number: "Число" },
    uk: { badge: "Анкета", minutes: "≈ {m} хв", questions: "Питань: {n}", accept: "Я приймаю {terms}",
      terms: "умови використання", start: "Почати", resume: "Продовжити", next: "Далі", back: "Назад", send: "Надіслати", sending: "Надсилаємо…",
      left: "Доступна ще", days: "д", step: "Розділ {i} з {n}", task: "Перевірка навички", rec: "≈ {s} с", idk: "Не знаю",
      other: "Інше (напишіть)", skip: "Будь-яке питання можна пропустити.", final: "Усе готово",
      finalText: "Відповіли: {a} з {n}. Можна повернутися й доповнити або надіслати зараз.",
      thanks: "Дякуємо!", thanksText: "Відповіді надіслано.",
      expired: "Термін цієї анкети закінчився", full: "Анкета вже зібрала всі відповіді",
      closed: "Анкету закрито", missing: "Такої анкети немає", busy: "Забагато спроб, спробуйте пізніше",
      sendErr: "Не вдалося надіслати. Перевірте інтернет і спробуйте ще раз.", empty: "Спершу дайте відповідь хоча б на одне питання.",
      number: "Число" },
  };
  const LANG_NAMES = { en: "EN", pl: "PL", ru: "RU", uk: "UA" };
  const $ = (id) => document.getElementById(id);
  const app = $("app");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lid = location.pathname.replace(/^\/+|\/+$/g, "");
  const KEY = "yform:" + lid;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: kept in memory only */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* nothing kept */ } },
  };

  let F = null, D = null, skew = 0;
  let S = { lang: null, accepted: false, page: null, A: {}, TM: {}, ticket: null, switches: 0 };
  let shownAt = 0;

  const L = () => UI[S.lang] || UI.ru;
  const t = (k, vars) => { let s = L()[k] ?? k; for (const [a, b] of Object.entries(vars || {})) s = s.split("{" + a + "}").join(b); return s; };
  // a text of the form: a string, {lang: text}, or [text, …] in the order of the form's languages
  const tr = (v) => (Array.isArray(v) ? v[F.langs.indexOf(S.lang)] ?? v[0] ?? ""
    : v && typeof v === "object" ? v[S.lang] ?? v[F.langs[0]] ?? Object.values(v)[0] : v ?? "");
  const save = () => store.set(KEY, S);

  // ---- branching: which sections and items are shown for the answers so far ----
  function matches(cond) {
    if (!cond) return true;
    if (Array.isArray(cond)) return cond.some(matches);
    return Object.entries(cond).every(([k, want]) => {
      const v = S.A[k], w = Array.isArray(want) ? want : [want];
      return (Array.isArray(v) ? v : [v]).some((x) => w.includes(x));
    });
  }
  const visibleItems = (s) => (s.items || []).filter((it) => matches(it.show_if));
  const visibleSections = () => F.sections.filter((s) => matches(s.show_if) && visibleItems(s).length);
  function pages() {
    const out = [];
    for (const s of visibleSections()) {
      if (s.one_by_one) visibleItems(s).forEach((it, i) => out.push({ id: "i:" + it.key, s, items: [it], first: i === 0 }));
      else out.push({ id: "s:" + s.id, s, items: visibleItems(s), first: true });
    }
    out.push({ id: "final" });
    return out;
  }
  const answered = (it) => { const v = S.A[it.key]; return (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) || !!(S.A[it.key + "__other"] || "").trim(); };
  const questionItems = () => visibleSections().flatMap(visibleItems).filter((it) => it.type !== "info");

  // ---- top bar: the clock, the languages, the progress ----
  function clock() {
    const el = $("clock");
    if (!D || D.state !== "open") { el.hidden = true; return; }
    const left = Math.max(0, Math.floor(D.expires - (Date.now() / 1000 + skew)));
    if (!left) { D.state = "expired"; render(); return; }
    const d = Math.floor(left / 86400), h = Math.floor(left % 86400 / 3600), m = Math.floor(left % 3600 / 60), s = left % 60;
    const p2 = (n) => String(n).padStart(2, "0");
    el.hidden = false;
    el.classList.toggle("low", left < 3600);
    el.innerHTML = `${esc(t("left"))} <b>${d ? d + " " + esc(t("days")) + " " : ""}${p2(h)}:${p2(m)}:${p2(s)}</b>`;
  }
  function langs() {
    const el = $("langs");
    if (!F || F.langs.length < 2) { el.innerHTML = ""; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = F.langs.map((l) => `<button data-lang="${l}" class="${l === S.lang ? "on" : ""}">${LANG_NAMES[l] || l.toUpperCase()}</button>`).join("");
  }
  function progress(i, n) {
    const el = $("progress");
    el.hidden = i == null;
    if (i != null) el.firstElementChild.style.width = Math.round(100 * i / n) + "%";
  }

  // ---- one item ----
  function itemHtml(it) {
    const v = S.A[it.key];
    const q = `<p class="q">${esc(tr(it.q))}</p>${it.hint ? `<p class="hint">${esc(tr(it.hint))}</p>` : ""}${it.code ? `<pre class="code">${esc(it.code)}</pre>` : ""}`;
    const kind = it.type === "task" ? it.kind : it.type;
    let body = "";
    if (it.type === "info") return `<div class="card"><p class="q">${esc(tr(it.q))}</p>${it.hint ? `<p class="hint flush">${esc(tr(it.hint))}</p>` : ""}</div>`;
    if (kind === "single" || kind === "multi") {
      const on = (o) => (kind === "multi" ? (v || []).includes(o.v) : v === o.v);
      body = `<div class="opts ${kind}">${it.options.map((o) => `<button type="button" class="opt ${on(o) ? "on" : ""}" data-k="${esc(it.key)}" data-v="${esc(o.v)}">${esc(tr(o.t))}</button>`).join("")}</div>`;
      if (it.other) body += `<input class="in other" data-other="${esc(it.key)}" maxlength="2000" placeholder="${esc(t("other"))}" value="${esc(S.A[it.key + "__other"] || "")}">`;
    } else if (kind === "scale") {
      const lo = it.min ?? 1, hi = it.max ?? 5, nums = [];
      for (let n = lo; n <= hi; n++) nums.push(n);
      body = `<div class="scale">${nums.map((n) => `<button type="button" class="${v === n ? "on" : ""}" data-k="${esc(it.key)}" data-n="${n}">${n}</button>`).join("")}</div>
        ${it.lo || it.hi ? `<div class="scale-ends"><span>${esc(tr(it.lo))}</span><span>${esc(tr(it.hi))}</span></div>` : ""}`;
    } else if (kind === "number") {
      body = `<input class="in" data-in="${esc(it.key)}" inputmode="decimal" maxlength="20" placeholder="${esc(tr(it.placeholder) || t("number"))}" value="${esc(v ?? "")}">`;
    } else {
      body = `<textarea data-in="${esc(it.key)}" rows="${it.rows || 3}" maxlength="4000" placeholder="${esc(tr(it.placeholder))}">${esc(v === "__idk__" ? "" : v ?? "")}</textarea>`;
    }
    if (it.type === "task") {
      return `<div class="card task"><div class="task-head"><span>${esc(t("task"))}</span>${it.sec ? `<span>${esc(t("rec", { s: it.sec }))}</span>` : ""}</div>
        ${q}${body}<button type="button" class="idk ${v === "__idk__" ? "on" : ""}" data-idk="${esc(it.key)}">${esc(t("idk"))}</button></div>`;
    }
    return `<div class="card">${q}${body}</div>`;
  }

  // ---- screens ----
  function startScreen() {
    progress(null);
    const resume = S.accepted && Object.keys(S.A).length;
    app.innerHTML = `<span class="badge">${esc(t("badge"))}</span>
      <h1>${esc(tr(F.title))}</h1>
      ${F.intro ? `<p class="lead">${esc(tr(F.intro))}</p>` : ""}
      <div class="meta">${F.minutes ? `<span>${esc(t("minutes", { m: F.minutes }))}</span>` : ""}<span>${esc(t("questions", { n: questionItems().length }))}</span><span>${esc(t("skip"))}</span></div>
      ${F.langs.length > 1 ? `<div class="opts pick n${Math.min(F.langs.length, 4)}">${F.langs.map((l) =>
        `<button type="button" class="opt ${l === S.lang ? "on" : ""}" data-lang="${l}">${esc({ en: "English", pl: "Polski", ru: "Русский", uk: "Українська" }[l] || l)}</button>`).join("")}</div>` : ""}
      <label class="check"><input type="checkbox" id="accept" ${S.accepted ? "checked" : ""}><span>${esc(t("accept")).replace("{terms}",
        `<a href="/terms" target="_blank" rel="noopener">${esc(t("terms"))}</a>`)}</span></label>
      <div class="nav"><button class="btn" id="go" ${S.accepted ? "" : "disabled"}>${esc(t(resume ? "resume" : "start"))}</button></div>`;
    $("accept").onchange = (e) => { S.accepted = e.target.checked; $("go").disabled = !S.accepted; save(); };
    $("go").onclick = () => { if (!S.accepted) return; const ps = pages(); go(S.page && ps.some((p) => p.id === S.page) ? S.page : ps[0].id); };
  }

  function pageScreen(p, ps) {
    const idx = ps.indexOf(p), sections = visibleSections();
    const si = sections.indexOf(p.s) + 1;
    progress(idx, ps.length - 1);
    const head = p.first || !p.s.one_by_one
      ? `<div class="step">${esc(t("step", { i: si, n: sections.length }))}</div><h2>${esc(tr(p.s.title))}</h2>${p.s.note ? `<p class="lead">${esc(tr(p.s.note))}</p>` : ""}`
      : `<div class="step">${esc(t("step", { i: si, n: sections.length }))} · ${esc(tr(p.s.title))}</div><div class="gap"></div>`;
    app.innerHTML = `${head}${p.items.map(itemHtml).join("")}
      <div class="nav"><button class="btn alt" id="back">${esc(t("back"))}</button><button class="btn" id="next">${esc(t("next"))}</button></div>`;
    $("back").onclick = () => go(idx ? ps[idx - 1].id : null);
    $("next").onclick = () => go(ps[idx + 1].id);
  }

  function finalScreen(ps) {
    progress(1, 1);
    const qs = questionItems();
    app.innerHTML = `<h2>${esc(t("final"))}</h2><p class="lead">${esc(t("finalText", { a: qs.filter(answered).length, n: qs.length }))}</p>
      <div class="hp" aria-hidden="true"><input id="website" tabindex="-1" autocomplete="off"></div>
      <div class="nav"><button class="btn alt" id="back">${esc(t("back"))}</button><button class="btn" id="send">${esc(t("send"))}</button></div>
      <div class="err" id="err" hidden></div>`;
    $("back").onclick = () => go(ps[ps.length - 2]?.id || null);
    $("send").onclick = send;
  }

  function message(kind) {
    progress(null);
    const ok = kind === "thanks";
    app.innerHTML = `<div class="big-ico">${ok ? "✓" : "⏳"}</div><h1>${esc(t(kind))}</h1>
      ${ok ? `<p class="lead">${esc((F && tr(F.done)) || t("thanksText"))}</p>` : ""}`;
  }

  function render() {
    langs(); clock();
    document.documentElement.lang = S.lang || "ru";
    if (!D) return;
    if (D.state === "sent") return message("thanks");
    if (D.state !== "open") return message(D.state === "missing" || D.state === "busy" ? D.state : D.state);
    if (!S.page) return startScreen();
    const ps = pages();
    const p = ps.find((x) => x.id === S.page) || ps[0];
    if (p.id === "final") return finalScreen(ps);
    pageScreen(p, ps);
  }

  // time spent on a screen goes to the tasks on it (one task per screen in task sections)
  function leave() {
    if (!S.page || !shownAt) return;
    const p = pages().find((x) => x.id === S.page);
    const sec = (Date.now() - shownAt) / 1000;
    for (const it of p?.items || []) if (it.type === "task") S.TM[it.key] = Math.round((S.TM[it.key] || 0) + sec);
  }
  function go(id) {
    leave();
    S.page = id; shownAt = Date.now(); save();
    render();
    window.scrollTo(0, 0);
  }

  async function send() {
    const btn = $("send"), err = $("err");
    const qs = questionItems();
    if (!qs.some(answered)) { err.hidden = false; err.textContent = t("empty"); return; }
    btn.disabled = true; btn.textContent = t("sending"); err.hidden = true;
    const ans = {};
    for (const s of visibleSections()) for (const it of visibleItems(s)) {
      if (S.A[it.key] !== undefined) ans[it.key] = S.A[it.key];
      if (S.A[it.key + "__other"]) ans[it.key + "__other"] = S.A[it.key + "__other"];
    }
    const body = { ticket: S.ticket, lang: S.lang, answers: ans, time: S.TM, website: $("website").value,
      meta: { device: matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop", screen: `${innerWidth}x${innerHeight}`, lang_switches: S.switches } };
    try {
      const r = await fetch("/api/" + lid, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { store.del(KEY); store.set(KEY + ":sent", 1); D.state = "sent"; return render(); }
      if (r.status === 410) { D.state = j.error || "expired"; return render(); }
      if (r.status === 429) throw new Error(t("busy"));
      if (j.error === "ticket") { S.ticket = null; await load(); }
      throw new Error(j.error === "empty" ? t("empty") : t("sendErr"));
    } catch (e) {
      btn.disabled = false; btn.textContent = t("send");
      err.hidden = false; err.textContent = e.message && !/fetch|network/i.test(e.message) ? e.message : t("sendErr");
    }
  }

  // ---- input ----
  document.addEventListener("click", (e) => {
    const l = e.target.closest("[data-lang]");
    if (l && F) { if (l.dataset.lang !== S.lang) { S.lang = l.dataset.lang; S.switches++; save(); render(); } return; }
    const o = e.target.closest(".opt[data-k]");
    if (o) {
      const it = findItem(o.dataset.k), kind = it.type === "task" ? it.kind : it.type, v = o.dataset.v;
      if (kind === "multi") {
        const cur = Array.isArray(S.A[it.key]) ? S.A[it.key] : [];
        const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
        S.A[it.key] = it.max && next.length > it.max ? next.slice(1) : next;
      } else S.A[it.key] = S.A[it.key] === v ? null : v;
      return changed();
    }
    const n = e.target.closest("[data-n]");
    if (n) { const k = n.dataset.k, v = Number(n.dataset.n); S.A[k] = S.A[k] === v ? null : v; return changed(); }
    const idk = e.target.closest("[data-idk]");
    if (idk) { const k = idk.dataset.idk; S.A[k] = S.A[k] === "__idk__" ? null : "__idk__"; return changed(); }
  });
  document.addEventListener("input", (e) => {
    const k = e.target.dataset.in, ok = e.target.dataset.other;
    if (k) { S.A[k] = e.target.value; save(); }
    if (ok) { S.A[ok + "__other"] = e.target.value; save(); }
  });
  function changed() {
    save();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }
  function findItem(key) {
    for (const s of F.sections) for (const it of s.items || []) if (it.key === key) return it;
    return null;
  }

  // ---- start ----
  async function load() {
    const r = await fetch("/api/" + lid, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { D = { state: r.status === 429 ? "busy" : "missing" }; return render(); }
    D = j; F = j.form; skew = j.now - Date.now() / 1000;
    if (!F.langs.includes(S.lang)) {
      const want = (navigator.languages || [navigator.language || ""]).map((x) => x.slice(0, 2).toLowerCase().replace("ua", "uk"));
      S.lang = want.find((x) => F.langs.includes(x)) || F.langs[0];
    }
    if (D.state === "open" && store.get(KEY + ":sent") && !Object.keys(S.A).length) D.state = "sent";
    if (D.state === "open" && !S.ticket) S.ticket = j.ticket;
    save();
    shownAt = Date.now();
    render();
  }

  const host = location.host.split(".").slice(1).join(".");
  for (const a of [$("powered"), $("site")]) a.href = "https://yanos." + host + "/";
  $("site").textContent = "yanos." + host;
  Object.assign(S, store.get(KEY) || {});
  setInterval(clock, 1000);
  load().catch(() => { D = { state: "missing" }; render(); });
})();
