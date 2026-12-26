// Realms — a turn-based strategy on a block map (rules on the server: realms.py). Your castle hires warriors, archers,
// knights and catapults; villages give gold; whoever loses the castle is out. Against the computer or with friends
// online, turn by turn whenever people have time (the bell says when it is your turn).
// Routes: #/a/realms · #/a/realms/<game id>
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const UNIT_LOOK = { warrior: "#c9cdd3", archer: "#8bbf5a", knight: "#d9b25c", catapult: "#9c6b38" };
  let root = null, cv = null, cx = null, S = null, sel = null, poll = 0, raf = 0, busy = false;
  let hw = 20, hh = 10, V = 18, ox = 0, oy = 0, W = 0, H = 0, dpr = 1;

  // ---------- drawing (the same block style as Jani) ----------
  const P = (x, y, z) => [ox + (x - y) * hw, oy + (x + y) * hh - z * V];
  const sc = new Map();
  function shade(hex, k) { const key = hex + k; if (sc.has(key)) return sc.get(key); const n = parseInt(hex.slice(1), 16), f = (x) => Math.round(k >= 0 ? x + (255 - x) * k : x * (1 + k)); const v = `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; sc.set(key, v); return v; }
  function poly(pts, fill) { cx.beginPath(); cx.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) cx.lineTo(...pts[i]); cx.closePath(); cx.fillStyle = fill; cx.fill(); }
  function box(x, y, z, sx, sy, sz, col) {
    const zt = z + sz;
    poly([P(x, y + sy, zt), P(x + sx, y + sy, zt), P(x + sx, y + sy, z), P(x, y + sy, z)], shade(col, -0.12));
    poly([P(x + sx, y, zt), P(x + sx, y + sy, zt), P(x + sx, y + sy, z), P(x + sx, y, z)], shade(col, -0.26));
    poly([P(x, y, zt), P(x + sx, y, zt), P(x + sx, y + sy, zt), P(x, y + sy, zt)], shade(col, 0.08));
  }
  const cbox = (cxp, cyp, z, sx, sy, sz, col) => box(cxp - sx / 2, cyp - sy / 2, z, sx, sy, sz, col);
  const cb = cbox;
  function fit() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const n = 24;
    hw = Math.min((W - 16) / n, (H - 30) / (n / 2 + 2)); hh = hw / 2; V = hw * 0.9;
    ox = W / 2; oy = (H - n * hh) / 2 + V * 0.9;
  }
  const owner = (o) => (o >= 0 ? S.players[o].color : "#9aa0a6");
  function drawTile(x, y, t) {
    const alt = (x + y) % 2;
    if (t === "w") { box(x, y, -0.5, 1, 1, 0.3, alt ? "#4aa3df" : "#56acdf"); return; }
    box(x, y, -0.4, 1, 1, 0.4, t === "m" ? "#8f949b" : alt ? "#8fcf6d" : "#86c766");
  }
  function drawThing(x, y, t, now) {
    const m = S.map, c = m.castles.find((q) => q.x === x && q.y === y), v = m.villages.find((q) => q.x === x && q.y === y);
    if (t === "f" && !c && !v) { cb(x + 0.5, y + 0.5, 0, 0.18, 0.18, 0.3, "#7a5236"); cb(x + 0.5, y + 0.5, 0.25, 0.7, 0.7, 0.32, "#2f7d5a"); cb(x + 0.5, y + 0.5, 0.57, 0.42, 0.42, 0.22, "#3e9670"); }
    if (t === "m" && !c && !v) { cb(x + 0.5, y + 0.5, 0, 0.8, 0.8, 0.45, "#7d828a"); cb(x + 0.45, y + 0.45, 0.45, 0.45, 0.45, 0.35, "#9aa0a8"); cb(x + 0.42, y + 0.42, 0.8, 0.2, 0.2, 0.12, "#f2f4f7"); }
    if (v) { cb(x + 0.5, y + 0.5, 0, 0.55, 0.45, 0.32, "#d9c9a8"); cb(x + 0.5, y + 0.5, 0.32, 0.6, 0.5, 0.14, owner(v.owner)); }
    if (c) {
      const col = owner(c.owner);
      cb(x + 0.5, y + 0.5, 0, 0.85, 0.85, 0.45, "#b9b2a5");
      for (const [a, b] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) cb(x + a, y + b, 0.45, 0.2, 0.2, 0.32, "#cfc8ba");
      cb(x + 0.5, y + 0.5, 0.45, 0.04, 0.04, 0.7, "#5b4636"); cb(x + 0.62, y + 0.5, 0.95, 0.24, 0.03, 0.16, col);
      void now;
    }
  }
  function drawUnit(u, now) {
    const col = owner(u.owner), body = UNIT_LOOK[u.kind], x = u.x + 0.5, y = u.y + 0.5;
    const cb = (px, py, z, sx, sy, sz, c) => cbox(x + (px - x) * 1.6, y + (py - y) * 1.6, z * 1.6, sx * 1.6, sy * 1.6, sz * 1.6, c);   // units are drawn bigger than the land
    const bob = sel && sel.id === u.id ? Math.abs(Math.sin(now / 160)) * 0.08 : 0, done = u.owner === S.turn && u.moved && u.attacked;
    if (u.kind === "knight") { cb(x, y, bob, 0.5, 0.22, 0.25, "#6b4a2e"); cb(x + 0.2, y, bob + 0.18, 0.16, 0.16, 0.2, "#6b4a2e"); }
    if (u.kind === "catapult") { cb(x, y, 0, 0.55, 0.42, 0.18, body); cb(x, y, 0.18, 0.08, 0.08, 0.38, "#7a5236"); cb(x, y, 0.5, 0.3, 0.08, 0.06, "#7a5236"); }
    else {
      const z0 = u.kind === "knight" ? 0.25 : 0;
      cb(x, y, z0 + bob, 0.22, 0.16, 0.26, done ? "#7a7a7a" : col); cb(x, y, z0 + 0.26 + bob, 0.18, 0.18, 0.16, "#f0c8a0"); cb(x, y, z0 + 0.4 + bob, 0.2, 0.2, 0.05, body);
      if (u.kind === "archer") cb(x + 0.14, y, z0 + 0.1 + bob, 0.03, 0.03, 0.4, "#7a5236");
      if (u.kind === "warrior" || u.kind === "knight") cb(x + 0.15, y, z0 + 0.15 + bob, 0.03, 0.03, 0.36, "#d7dee8");
    }
    const [a, b] = P(x, y, 1.15 + (u.kind === "knight" ? 0.4 : 0));               // health
    const max = S.units_info[u.kind][1];
    cx.fillStyle = "rgba(0,0,0,.5)"; cx.fillRect(a - 12, b, 24, 4); cx.fillStyle = col; cx.fillRect(a - 12, b, 24 * Math.max(0, u.hp) / max, 4);
  }
  function mark(x, y, col) { poly([P(x + 0.06, y + 0.06, 0.01), P(x + 0.94, y + 0.06, 0.01), P(x + 0.94, y + 0.94, 0.01), P(x + 0.06, y + 0.94, 0.01)], col); }
  function draw(now) {
    raf = requestAnimationFrame(draw);
    if (!S || !cv) return;
    if (cv.clientWidth !== W || cv.clientHeight !== H) fit();            // the page finished its layout or the window changed
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = cx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#cfe8ff"); g.addColorStop(1, "#eef7ff"); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    const t = S.map.terrain, N = t.length;
    for (let s = 0; s < 2 * N; s++) for (let y = 0; y < N; y++) { const x = s - y; if (x >= 0 && x < N) drawTile(x, y, t[y][x]); }
    if (sel) {
      for (const k of sel.cells) { const [x, y] = k.split(",").map(Number); mark(x, y, "rgba(255,255,255,.45)"); }
      for (const o of sel.targets) mark(o.x, o.y, "rgba(229,72,77,.55)");
    }
    const list = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) list.push([x + y + 1, () => drawThing(x, y, t[y][x], now)]);
    for (const u of S.units) list.push([u.x + u.y + 1.2, () => drawUnit(u, now)]);
    list.sort((a, b) => a[0] - b[0]); list.forEach(([, f]) => f());
  }

  // ---------- the rules the page needs to show choices (the server checks everything again) ----------
  const at = (x, y) => S.units.find((u) => u.x === x && u.y === y);
  const cost = (x, y) => (x < 0 || y < 0 || x >= S.map.terrain.length || y >= S.map.terrain.length ? 99 : S.terrain_info[S.map.terrain[y][x]][0]);
  function reach(u) {
    if (u.moved) return new Set();
    const mv = S.units_info[u.kind][4], best = { [`${u.x},${u.y}`]: 0 }, q = [[u.x, u.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, c = best[`${x},${y}`] + cost(nx, ny), k = `${nx},${ny}`;
        if (c > mv || (best[k] ?? 99) <= c) continue;
        const o = at(nx, ny); if (o && o.owner !== u.owner) continue;
        best[k] = c; q.push([nx, ny]);
      }
    }
    return new Set(Object.keys(best).filter((k) => { const [x, y] = k.split(",").map(Number); return !at(x, y); }));
  }
  function targets(u) {
    if (u.attacked || (u.kind === "catapult" && u.moved)) return [];
    const [lo, hi] = [S.units_info[u.kind][5], S.units_info[u.kind][6]];
    return S.units.filter((o) => o.owner !== u.owner && Math.abs(o.x - u.x) + Math.abs(o.y - u.y) >= lo && Math.abs(o.x - u.x) + Math.abs(o.y - u.y) <= hi);
  }
  function pick(px, py) {                                       // the screen point -> the cell (the top of the ground)
    const a = (px - ox) / hw, b = (py - oy) / hh;              // a = x - y, b = x + y
    return [Math.floor((a + b) / 2), Math.floor((b - a) / 2)];
  }

  // ---------- one game ----------
  async function act(a) {
    if (busy) return;
    busy = true;
    try { S = await Y.api(`/api/realms/${S.id}/act`, { method: "POST", body: { acts: [a] } }); }
    catch (e) { if (e.data?.id) S = e.data; Y.snackbar(T(`rl.e_${e.data?.error || "x"}`)); }
    busy = false; sel = null; hud();
  }
  function hud() {
    if (!root || !S) return;
    const el = root.querySelector(".rl-hud"); if (!el) return;
    const mine = S.me >= 0 ? S.players[S.me] : null, myTurn = S.status === "play" && S.turn === S.me;
    el.innerHTML = `<div class="rl-players">${S.players.map((p, i) => `<span class="rl-p ${i === S.turn && S.status === "play" ? "turn" : ""} ${p.alive ? "" : "out"}"><i style="background:${p.color}"></i>${esc(p.nick || T("rl.waiting"))}</span>`).join("")}</div>
      <div class="rl-bar">${S.status === "over" ? `<b>${esc(S.winner === S.me ? T("rl.you_won") : T("rl.won", { name: S.players[S.winner]?.nick || "" }))}</b>`
        : S.status === "lobby" ? `<b>${esc(T("rl.lobby", { code: S.code }))}</b>`
        : `<span>${esc(T("rl.round", { n: S.round }))}</span>${mine ? `<span class="rl-gold">◆ ${mine.gold}</span>` : ""}<b>${esc(myTurn ? T("rl.your_turn") : T("rl.their_turn", { name: S.players[S.turn].nick }))}</b>
          ${myTurn ? `<button class="btn" data-end>${esc(T("rl.end_turn"))}</button>` : ""}`}</div>
      ${sel ? `<div class="rl-sel">${esc(T(`rl.u_${sel.unit.kind}`))} · ${sel.unit.hp}/${S.units_info[sel.unit.kind][1]} · ${esc(T("rl.sel_hint"))}</div>` : myTurn ? `<div class="rl-sel">${esc(T("rl.turn_hint"))}</div>` : ""}`;
  }
  async function recruit(castle) {
    const me = S.players[S.me];
    const k = await Y.actionSheet(T("rl.recruit", { g: me.gold }), Object.entries(S.units_info).map(([kind, u]) => ({ key: kind, label: `${T(`rl.u_${kind}`)} · ◆ ${u[0]}`,
      sub: T("rl.stats", { hp: u[1], a: u[2], d: u[3], m: u[4], r: u[5] === u[6] ? u[6] : `${u[5]}–${u[6]}` }), icon: K.G.t_realms || K.G.star, disabled: me.gold < u[0] })));
    if (k) act({ t: "recruit", kind: k });
    void castle;
  }
  async function game(id) {
    S = await Y.api(`/api/realms/${id}`).catch(() => null);
    if (!S) { Y.snackbar(T("common.error")); return Y.go("#/a/realms"); }
    root.querySelector("[data-view]").innerHTML = `<div class="rl-game"><div class="rl-hud"></div><div class="rl-stage"><canvas></canvas></div></div>`;
    cv = root.querySelector("canvas"); cx = cv.getContext("2d"); fit(); hud();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
    clearInterval(poll);
    poll = setInterval(async () => {
      if (document.hidden || !S || busy || (S.status === "play" && S.turn === S.me) || S.status === "over") return;
      const n = await Y.api(`/api/realms/${S.id}`).catch(() => null);
      if (n && JSON.stringify([n.turn, n.round, n.status, n.units.length, n.players.map((p) => p.nick)]) !== JSON.stringify([S.turn, S.round, S.status, S.units.length, S.players.map((p) => p.nick)])) { S = n; hud(); if (n.turn === n.me && n.status === "play") { Y.haptic("ok"); Y.snackbar(T("rl.your_turn")); } }
    }, 4000);
    cv.onclick = (e) => {
      if (!S || S.status !== "play" || S.turn !== S.me || busy) return;
      const r = cv.getBoundingClientRect(), [x, y] = pick(e.clientX - r.left, e.clientY - r.top), u = at(x, y);
      if (sel) {
        const tg = sel.targets.find((o) => o.x === x && o.y === y);
        if (tg) return act({ t: "attack", u: sel.unit.id, target: tg.id });
        if (sel.cells.has(`${x},${y}`)) return act({ t: "move", u: sel.unit.id, x, y });
      }
      if (u && u.owner === S.me) { sel = { id: u.id, unit: u, cells: reach(u), targets: targets(u) }; Y.haptic("select"); return hud(); }
      const castle = S.map.castles.find((c) => c.x === x && c.y === y && c.owner === S.me);
      sel = null; hud();
      if (castle && !u) recruit(castle);
    };
    root.querySelector(".rl-hud").onclick = (e) => { if (e.target.closest("[data-end]")) act({ t: "end" }); };
  }

  // ---------- the list of games ----------
  async function list() {
    clearInterval(poll); cancelAnimationFrame(raf); S = null; cv = null;
    const r = await Y.api("/api/realms").catch(() => ({ games: [] }));
    root.querySelector("[data-view]").innerHTML = `<div class="rl-list">
      <div class="rl-hero"><h2>${esc(T("app.realms.title"))}</h2><p>${esc(T("rl.lead"))}</p>
        <div class="buttons"><button class="btn" data-new="ai">${esc(T("rl.vs_ai"))}</button><button class="btn flat" data-new="friends">${esc(T("rl.with_friends"))}</button><button class="btn flat" data-join>${esc(T("rl.join"))}</button></div></div>
      <div class="section">${K.sectionHead(T("rl.my_games"))}${r.games.length ? r.games.map((g) => `<div class="row tappable" data-g="${esc(g.id)}">
          <div class="body"><div class="name">${g.players.map((p) => `<i class="rl-dot" style="background:${p.color}"></i>${esc(p.nick || "…")}`).join(" ")}</div>
          <div class="sub">${esc(g.waiting ? T("rl.lobby", { code: g.code }) : g.status === "over" ? (g.winner === g.me ? T("rl.you_won") : T("rl.lost")) : T("rl.round", { n: g.round }))}</div></div>
          ${g.my_turn ? `<span class="count-pill">${esc(T("rl.your_turn_short"))}</span>` : ""}${Y.iconBtn("del", `data-del="${esc(g.id)}"`)}</div>`).join("") : `<div class="empty">${esc(T("rl.none"))}</div>`}</div>
      <div class="section-footer">${esc(T("rl.rules"))}</div></div>`;
  }

  async function render(rootEl, ctx) {
    root = rootEl;
    root.innerHTML = `<div class="page rl-page">${Y.bar(ctx.title, { back: true, actions: Y.iconBtn("event", 'data-top aria-label="top"') })}<div class="rl-view" data-view></div></div>`;
    if (ctx.args[0]) Y.gameMode("realms");                // the list of games keeps the normal bar and menu: always a way out
    const prev = Y.onLeave;
    Y.onLeave = () => { prev && prev(); clearInterval(poll); cancelAnimationFrame(raf); root = null; cv = null; };
    const onResize = () => cv && fit(); addEventListener("resize", onResize);
    const prev2 = Y.onLeave; Y.onLeave = () => { prev2(); removeEventListener("resize", onResize); };
    if (ctx.args[0]) await game(ctx.args[0]); else await list();
    root.onclick = async (e) => {
      const g = e.target.closest("[data-g]"), del = e.target.closest("[data-del]");
      if (del) { e.stopPropagation(); if (await Y.confirmDialog(T("rl.leave_q"), "", T("common.delete"), true)) { await Y.api(`/api/realms/${del.dataset.del}`, { method: "DELETE" }); list(); } return; }
      if (g) return Y.go(`#/a/realms/${g.dataset.g}`);
      const n = e.target.closest("[data-new]");
      if (n) {
        if (!(await Y.gamePlayer(true))) return;
        let body;
        if (n.dataset.new === "ai") { const k = await Y.actionSheet(T("rl.vs_ai"), [1, 2, 3].map((b) => ({ key: String(b), label: T("rl.bots_n", { n: b }) }))); if (!k) return; body = { people: 1, bots: Number(k) }; }
        else { const k = await Y.actionSheet(T("rl.with_friends"), [["2", 0], ["3", 0], ["2", 1], ["2", 2], ["4", 0]].map(([p, b]) => ({ key: `${p}:${b}`, label: T("rl.people_n", { p, b }) }))); if (!k) return; const [p, b] = k.split(":").map(Number); body = { people: p, bots: b }; }
        const r = await Y.api("/api/realms", { method: "POST", body }).catch(() => null);
        if (!r) return Y.snackbar(T("common.error"));
        if (r.code) await Y.sheet(`<div class="m3-end"><h3>${esc(T("rl.code_t"))}</h3><div class="sh-code">${esc(r.code)}</div><p>${esc(T("rl.code_hint"))}</p></div>`);
        return Y.go(`#/a/realms/${r.id}`);
      }
      if (e.target.closest("[data-join]")) {
        if (!(await Y.gamePlayer(true))) return;
        const v = await Y.form(T("rl.join"), [{ key: "code", label: T("rl.code_t"), required: true, placeholder: "ABCDE" }]);
        if (!v) return;
        const r = await Y.api("/api/realms/join", { method: "POST", body: { code: v.code } }).catch((err) => ({ error: err.data?.error || "x" }));
        return r.id ? Y.go(`#/a/realms/${r.id}`) : Y.snackbar(T(r.error === "full" ? "rl.full" : "rl.no_game"));
      }
      if (e.target.closest("[data-top]")) {
        const top = await Y.gameTop("realms", "wins");
        Y.sheet(`<h3>${esc(T("rl.top"))}</h3>${top.length ? `<div class="sheet-list">${top.slice(0, 30).map((x, i) => `<div class="row ${x.me ? "me-row" : ""}"><div class="gc-rank">${i + 1}</div><div class="gc-av">${Y.gameAv(x.avatar, 32)}</div><div class="body"><div class="name">${esc(x.nick)}</div></div><div class="value"><b>${x.score}</b></div></div>`).join("")}</div>` : `<div class="empty">${esc(T("spider.no_top"))}</div>`}`);
      }
    };
  }
  Y.apps.realms = { render };
})();
