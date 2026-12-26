// Spider Solitaire (built in): drag or tap to move, 1 / 2 / 4 suits, a daily game, undo and hints. Court cards are drawn
// like real ones (a king with a crown and beard, a queen with a flower, a jack with a feathered cap — mirrored top and
// bottom). Card styles, backs, tables, animation speed, sound and a left-handed layout. Results go to the Games
// leaderboard under the player's nickname. Saves: docs spider/state ("game", "prefs", "stats").
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const db = Y.docs("spider", "state");
  const SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const felt = (a, b, c) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .09 0'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E"), radial-gradient(120% 90% at 50% 0%, ${a} 0%, ${b} 60%, ${c} 100%)`;
  const TABLES = { green: felt("#2f8a5a", "#1d6b43", "#155535"), blue: felt("#2f6aa8", "#1e4f86", "#173d68"), wine: felt("#8a2f45", "#6b2033", "#521827"),
    graphite: felt("#3a3d44", "#2a2c31", "#1f2024"), teal: felt("#2b8a8a", "#1d6a6b", "#155354"), sand: felt("#e6d6b4", "#d4c096", "#c2ab7c"),
    violet: felt("#6a4aa8", "#523888", "#3d296a"), rust: felt("#b5623a", "#944a28", "#723719"), night: felt("#22304a", "#182339", "#10182a"),
    mint: felt("#7fcfb0", "#5fb393", "#469777"), ivory: felt("#f2ece0", "#e3d9c4", "#d2c4a8") };
  const BACKS = ["yanos", "navy", "crimson", "emerald", "wood", "graphite", "violet", "gold"];
  const FACES = ["classic", "modern", "mini"];
  const DEF = { suits: 1, face: "classic", back: "yanos", table: "green", speed: "normal", sound: true, left: false, size: "m", timer: true, autohint: true };
  let prefs = { ...DEF }, stats = {}, G = null, els = [], cardById = {}, undo = [], geo = null, timer = null, root = null, board = null, actx = null;

  const rng = (seed) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  const colorCls = (suit) => prefs.face === "modern" ? ["c-black", "c-red", "c-blue", "c-green"][suit] : suit === 1 || suit === 2 ? "c-red" : "c-black";
  const ink = (suit) => ({ "c-black": "#1b1b1f", "c-red": "#c62828", "c-blue": "#1f5fc2", "c-green": "#1d8a4a" })[colorCls(suit)];

  // ---------- drawn court cards ----------
  /** Half of a court card (the other half is the same, turned around): crown / cap, face, hair, robe in the suit's colour. */
  function courtHalf(rank, suit) {
    const c = ink(suit), gold = "#d9a536", skin = "#f4d4b8", hair = rank === 12 ? "#b9822f" : "#5a3b26", s = SUITS[suit];
    const cloth = c === "#1b1b1f" ? "#2b3a58" : c;           // black suits wear deep blue, like on printed cards
    const robe = `<path d="M8 42 C9 33 14 28 21 27 L39 27 C46 28 51 33 52 42 Z" fill="${cloth}"/>
      <path d="M21 27 L30 36 L39 27" fill="#fff" stroke="${gold}" stroke-width="1.2"/>
      <path d="M12 42 L16 33 M48 42 L44 33 M20 42 L22 35 M40 42 L38 35" stroke="${gold}" stroke-width="1.4" opacity=".85"/>
      <path d="M8 42 C9 33 14 28 21 27" fill="none" stroke="${gold}" stroke-width="1.6"/><path d="M52 42 C51 33 46 28 39 27" fill="none" stroke="${gold}" stroke-width="1.6"/>`;
    const face = `<ellipse cx="30" cy="17.5" rx="6.6" ry="7.6" fill="${skin}" stroke="#7a5a44" stroke-width=".6"/>
      <circle cx="27.6" cy="16.6" r=".9" fill="#2a2a2a"/><circle cx="32.4" cy="16.6" r=".9" fill="#2a2a2a"/><path d="M28.4 21.2 Q30 22.3 31.6 21.2" fill="none" stroke="#9a4a3a" stroke-width=".8"/>`;
    let head = "", item = "";
    if (rank === 13) {                       // king: tall crown, beard, sword
      head = `<path d="M22 11 L22 5 L25.5 8 L30 3 L34.5 8 L38 5 L38 11 Z" fill="${gold}" stroke="#8a6a1a" stroke-width=".6"/><circle cx="30" cy="6" r="1.1" fill="${c}"/>
        <path d="M23 12 Q22 20 24 24 M37 12 Q38 20 36 24" stroke="${hair}" stroke-width="2.4" fill="none"/>`;
      item = `<path d="M24 22 Q30 30 36 22 Q35 27 30 28.5 Q25 27 24 22" fill="${hair}"/><path d="M47 9 L47 30" stroke="#9aa3ad" stroke-width="2"/><path d="M44 12 L50 12" stroke="${gold}" stroke-width="2"/>`;
    } else if (rank === 12) {                // queen: rounded crown, long hair, flower
      head = `<path d="M22.5 11 Q22 6 25 7.5 Q27 3.5 30 6 Q33 3.5 35 7.5 Q38 6 37.5 11 Z" fill="${gold}" stroke="#8a6a1a" stroke-width=".6"/>
        <circle cx="25" cy="7.5" r="1" fill="#fff"/><circle cx="30" cy="5.5" r="1" fill="#fff"/><circle cx="35" cy="7.5" r="1" fill="#fff"/>
        <path d="M23 11 Q19.5 20 21 30 M37 11 Q40.5 20 39 30" stroke="${hair}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
      item = `<path d="M12 30 Q12 22 14 17" stroke="#3d7a3a" stroke-width="1.4" fill="none"/><circle cx="14" cy="15.5" r="2.6" fill="${c}"/><circle cx="14" cy="15.5" r="1" fill="${gold}"/>`;
    } else {                                 // jack: cap with a feather, short hair, halberd
      head = `<path d="M22 12 Q23 6 30 6 Q37 6 38 12 Z" fill="${c}" stroke="${gold}" stroke-width=".8"/><path d="M36 8 Q44 2 46 6 Q41 6 37.5 10" fill="${gold}"/>
        <path d="M23.5 13 Q23 17 24.5 19 M36.5 13 Q37 17 35.5 19" stroke="${hair}" stroke-width="2.2" fill="none"/>`;
      item = `<path d="M13 6 L13 32" stroke="#8a6a3a" stroke-width="1.6"/><path d="M13 6 L9.5 10 L13 9 L16.5 10 Z" fill="#9aa3ad"/>`;
    }
    return `${robe}${item}${face}${head}<text x="49" y="40" font-size="8" fill="${c}" text-anchor="middle">${s}</text>`;
  }
  const courtSvg = (rank, suit) => `<svg class="court-art" viewBox="0 0 60 84" preserveAspectRatio="xMidYMid meet">
      <rect x="1" y="1" width="58" height="82" rx="4" fill="#fffdf6" stroke="${ink(suit)}" stroke-width="1.2"/>
      <g>${courtHalf(rank, suit)}</g><g transform="rotate(180 30 42)">${courtHalf(rank, suit)}</g>
      <path d="M2 42 L58 42" stroke="${ink(suit)}" stroke-width=".7" opacity=".5"/></svg>`;

  // ---------- the game ----------
  function newGame(suits = prefs.suits, daily = false, again = null) {
    const seed = again ?? (daily ? hash(`${Y.today()}:${suits}`) : (Math.random() * 2 ** 31) | 0), rand = rng(seed);
    const use = suits === 1 ? [0] : suits === 2 ? [0, 1] : [0, 1, 2, 3];
    const cards = [];
    for (let i = 0; i < 104; i++) cards.push({ id: i, rank: i % 13 + 1, suit: use[Math.floor(i / 13) % use.length], up: false });
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    const cols = Array.from({ length: 10 }, () => []);
    let k = 0;
    for (let c = 0; c < 10; c++) for (let n = 0; n < (c < 4 ? 6 : 5); n++) cols[c].push(cards[k++]);
    cols.forEach((c) => { c[c.length - 1].up = true; });
    G = { cols, stock: cards.slice(k), done: [], suits, daily: daily ? Y.today() : "", score: 500, moves: 0, time: 0, won: false, started: false, seed, lastMove: null, stuckAt: -1 };
    undo = [];
    stats[suits] = stats[suits] || { played: 0, won: 0, best: 0, streak: 0, fastest: 0 };
    buildCards(true); save();
  }
  const runFrom = (col, i) => {
    const c = G.cols[col];
    if (i < 0 || i >= c.length || !c[i].up) return false;
    for (let j = i; j < c.length - 1; j++) if (c[j + 1].suit !== c[j].suit || c[j + 1].rank !== c[j].rank - 1) return false;
    return true;
  };
  const canDrop = (card, to) => { const c = G.cols[to]; return !c.length || c[c.length - 1].rank === card.rank + 1; };
  const snapshot = () => JSON.stringify({ cols: G.cols, stock: G.stock, done: G.done, score: G.score, moves: G.moves });
  const pushUndo = () => { undo.push(snapshot()); if (undo.length > 300) undo.shift(); };
  function move(from, i, to) {
    if (from === to || !runFrom(from, i) || !canDrop(G.cols[from][i], to)) return false;
    pushUndo();
    G.lastMove = { id: G.cols[from][i].id, from };
    G.cols[to].push(...G.cols[from].splice(i));
    flipTop(from);
    G.moves++; G.score = Math.max(0, G.score - 1); start();
    collect(to); sound("move"); Y.haptic("light");
    render(); save(); checkWin(); checkStuck();
    return true;
  }
  function flipTop(col) { const c = G.cols[col]; if (c.length && !c[c.length - 1].up) c[c.length - 1].up = true; }
  function collect(col) {
    const c = G.cols[col];
    if (c.length < 13) return;
    const i = c.length - 13;
    if (c[i].rank !== 13 || !runFrom(col, i)) return;
    G.done.push(c.splice(i)); G.score += 100; flipTop(col); sound("suit"); Y.haptic("ok");
  }
  function deal() {
    if (G.won) return;
    if (!G.stock.length) return Y.snackbar(T("spider.no_stock"));
    if (G.cols.some((c) => !c.length)) return Y.snackbar(T("spider.empty_deal"));
    pushUndo();
    G.stock.splice(G.stock.length - 10).forEach((card, n) => { card.up = true; G.cols[n].push(card); });
    G.moves++; start();
    for (let c = 0; c < 10; c++) collect(c);
    G.lastMove = null;
    sound("deal"); Y.haptic("medium"); render(true); save(); checkWin(); checkStuck();
  }
  function doUndo() {
    if (!undo.length || G.won) return;
    const s = JSON.parse(undo.pop());
    Object.assign(G, s, { score: Math.max(0, s.score - 1) });
    relink(); render(); save();
  }
  function relink() { [...G.cols.flat(), ...G.stock, ...G.done.flat()].forEach((c) => { cardById[c.id] = c; }); }
  function moves() {
    const out = [];
    for (let f = 0; f < 10; f++) {
      const c = G.cols[f];
      for (let i = c.length - 1; i >= 0; i--) {
        if (!runFrom(f, i)) break;
        const card = c[i];
        for (let to = 0; to < 10; to++) {
          if (to === f || !canDrop(card, to)) continue;
          const dst = G.cols[to], below = c[i - 1];
          if (!dst.length && i === 0) continue;
          let v = 0;
          if (dst.length && dst[dst.length - 1].suit === card.suit) v += 20 + (13 - card.rank);
          if (below && !below.up) v += 15;
          if (below && below.up && below.rank === card.rank + 1 && below.suit === card.suit) v -= 30;
          if (i === 0) v += 8;
          if (!dst.length) v -= 6;
          out.push({ from: f, i, to, v });
        }
      }
    }
    return out.sort((a, b) => b.v - a.v);
  }
  /** Moves that change something: open a card, empty a column, build in suit... and never just the last move undone. */
  function useful() {
    return moves().filter((m) => m.v > 0 && !(G.lastMove && G.cols[m.from][m.i]?.id === G.lastMove.id && m.to === G.lastMove.from));
  }
  function hint() {
    clearHint();
    const best = useful()[0];
    if (!best) {
      if (G.stock.length) { board.querySelector(".slot.stock")?.classList.add("hint"); setTimeout(clearHint, 1600); return Y.snackbar(T("spider.hint_deal")); }
      return stuckSheet(true);
    }
    G.cols[best.from].slice(best.i).forEach((c) => els[c.id].classList.add("hint"));
    const dst = G.cols[best.to];
    if (dst.length) els[dst[dst.length - 1].id].classList.add("hint"); else board.querySelector(`.slot[data-col="${best.to}"]`)?.classList.add("hint");
    setTimeout(clearHint, 1400);
  }
  const clearHint = () => board?.querySelectorAll(".hint").forEach((e) => e.classList.remove("hint"));
  /** No cards left to deal and nothing useful to do: the game is lost — say so and offer a way on. */
  function checkStuck() {
    if (!G || G.won || G.stock.length || useful().length || G.stuckAt === G.moves) return;
    G.stuckAt = G.moves;
    setTimeout(() => stuckSheet(false), 500);
  }
  async function stuckSheet(asked) {
    stopTimer();
    const v = await Y.sheet(`<div class="m3-end"><h3>${esc(T("spider.stuck_t"))}</h3><p>${esc(T(asked && moves().length ? "spider.stuck_some" : "spider.stuck"))}</p>
      <div class="buttons sp-stuck">${undo.length ? `<button class="btn flat" data-v="undo">${esc(T("spider.undo_more"))}</button>` : ""}
        <button class="btn flat" data-v="again">${esc(T("spider.replay"))}</button><button class="btn" data-v="new">${esc(T("spider.new"))}</button>
        <button class="btn flat" data-v="keep">${esc(T("spider.keep"))}</button></div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { const x = e.target.closest("[data-v]"); if (x) close(x.dataset.v); }) });
    if (v === "undo") { for (let n = 0; n < 5 && undo.length; n++) doUndo(); }
    if (v === "again" || v === "new") { const st = stats[G.suits]; if (st && G.started) { st.streak = 0; saveStats(); } newGame(G.suits, false, v === "again" ? G.seed : null); }
    if (!v || v === "keep" || v === "undo") start();
  }
  function autoMove(col, i) {
    if (!runFrom(col, i)) return shake(G.cols[col][i]);
    const card = G.cols[col][i], opts = [];
    for (let to = 0; to < 10; to++) {
      if (to === col || !canDrop(card, to)) continue;
      const d = G.cols[to];
      opts.push({ to, v: !d.length ? (i === 0 ? -99 : 1) : d[d.length - 1].suit === card.suit ? 10 : 5 });
    }
    opts.sort((a, b) => b.v - a.v);
    if (!opts.length || opts[0].v < 0) return shake(card);
    move(col, i, opts[0].to);
  }
  function shake(card) { const e = els[card.id]; e.classList.remove("shake"); void e.offsetWidth; e.classList.add("shake"); Y.haptic("error"); }
  async function checkWin() {
    if (G.done.length < 8 || G.won) return;
    G.won = true; stopTimer();
    const lv = stats[G.suits];
    lv.won++; lv.streak = (lv.streak || 0) + 1; lv.best = Math.max(lv.best || 0, G.score); lv.fastest = lv.fastest ? Math.min(lv.fastest, G.time) : G.time;
    if (G.daily) stats.daily = { ...(stats.daily || {}), [`${G.daily}:${G.suits}`]: true };
    saveStats(); save(); sound("win"); celebrate();
    const r = await Y.gameScore("spider", `s${G.suits}`, G.score);
    setTimeout(() => {
      Y.sheet(`<div class="sp-win"><h3>${esc(T("spider.won"))}</h3><div class="big">${G.score}</div><p>${esc(T("spider.won_p", { moves: G.moves, time: fmt(G.time) }))}</p>
        ${r?.record ? `<p class="rec">${esc(T("spider.record", { rank: r.rank }))}</p>` : r?.rank ? `<p>${esc(T("spider.rank", { rank: r.rank }))}</p>` : ""}
        <div class="buttons"><button class="btn flat" data-v="top">${esc(T("spider.top"))}</button><button class="btn" data-v="again">${esc(T("spider.again"))}</button></div></div>`,
      { onOpen: (b, close) => b.addEventListener("click", (e) => { const x = e.target.closest("[data-v]"); if (x) close(x.dataset.v); }) }).then((v) => {
        if (v === "again") { countPlay(); newGame(); }
        if (v === "top") topSheet(G.suits);
      });
    }, 1600);
  }
  function celebrate() {
    G.done.flat().forEach((c, n) => setTimeout(() => {
      const e = els[c.id]; e.style.zIndex = 800 + n;
      e.style.setProperty("--to", `${e.style.transform} translate(${(Math.random() - .5) * geo.W * 1.2}px, ${geo.H * (0.6 + Math.random() * 0.6)}px) rotate(${(Math.random() - .5) * 720}deg)`);
      e.classList.add("fly");
    }, n * 12));
  }

  // ---------- sound (made on the device, no files) ----------
  function sound(kind) {
    if (!prefs.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = { move: [[520, 0.03]], deal: [[300, 0.04], [360, 0.04]], suit: [[660, 0.06], [880, 0.08]], win: [[523, 0.1], [659, 0.1], [784, 0.1], [1046, 0.2]] }[kind] || [];
      let t0 = actx.currentTime;
      for (const [f, d] of notes) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = kind === "move" ? "triangle" : "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.05);
        o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + d + 0.06); t0 += d * 0.8;
      }
    } catch (e) { /* no sound on this device */ }
  }

  // ---------- drawing ----------
  function layout() {
    const W = board.clientWidth, H = board.clientHeight;
    const gap = Math.max(4, Math.min(12, W * 0.01));
    const big = { s: [96, 3.8], m: [118, 3.4], l: [150, 2.9] }[prefs.size] || [118, 3.4];
    const cw = Math.min(big[0], (W - gap * 11) / 10, H / (big[1] * 1.4));
    const ch = cw * 1.4, r = Math.max(4, cw * 0.09);
    board.style.setProperty("--cw", cw + "px"); board.style.setProperty("--ch", ch + "px"); board.style.setProperty("--r", r + "px");
    const x = (c) => gap + (prefs.left ? 9 - c : c) * (cw + gap);
    geo = { W, H, gap, cw, ch, x, tabY: ch + gap * 2, stockX: prefs.left ? gap : gap + 9 * (cw + gap), doneX: prefs.left ? gap + 9 * (cw + gap) : gap };
  }
  function faceHtml(card) {
    const s = SUITS[card.suit], r = RANKS[card.rank - 1], col = colorCls(card.suit);
    const court = card.rank > 10;
    const center = court ? (prefs.face === "classic" ? courtSvg(card.rank, card.suit) : `<div class="court ${col}">${r}<small>${s}</small></div>`)
      : card.rank === 1 ? `<div class="pip ace ${col}">${s}</div>` : `<div class="pip ${col}">${s}</div>`;
    return `<div class="face"><div class="idx tl ${col}"><span class="r">${r}</span><span class="s">${s}</span></div>${center}<div class="idx br ${col}"><span class="r">${r}</span><span class="s">${s}</span></div></div><div class="back"></div>`;
  }
  function buildCards(dealAnim = false) {
    layout(); relink();
    board.className = `sp-board f-${prefs.face} b-${prefs.back} speed-${prefs.speed}`;
    board.style.background = TABLES[prefs.table] || TABLES.green;
    const { x, gap, ch, cw, tabY, stockX } = geo;
    board.innerHTML = `<div class="slot stock" data-deal style="left:${stockX}px;top:${gap}px;width:${cw}px;height:${ch}px"></div>` +
      Array.from({ length: 10 }, (_, c) => `<div class="slot" data-col="${c}" style="left:${x(c)}px;top:${tabY}px;width:${cw}px;height:${ch}px"></div>`).join("");
    els = [];
    const all = [...G.cols.flat(), ...G.stock, ...G.done.flat()];
    for (const card of all) {
      const e = document.createElement("div");
      e.className = "card noanim"; e.dataset.id = card.id; e.innerHTML = faceHtml(card);
      els[card.id] = e; board.appendChild(e);
    }
    if (dealAnim && prefs.speed !== "off") {
      all.forEach((c) => { els[c.id].style.transform = `translate(${stockX}px, ${gap}px)`; els[c.id].classList.add("down"); });
      requestAnimationFrame(() => requestAnimationFrame(() => { all.forEach((c) => els[c.id].classList.remove("noanim")); render(true); }));
    } else { render(); requestAnimationFrame(() => els.forEach((e) => e && e.classList.remove("noanim"))); }
  }
  function render(stagger = false) {
    const { x, gap, ch, cw, tabY, H, stockX, doneX } = geo;
    let order = 0;
    const span = cw * 2.4, dir = prefs.left ? -1 : 1;
    G.done.forEach((run, n) => run.forEach((c, k) => place(c, doneX + dir * n * Math.min(cw * 0.3, span / 8), gap, true, 100 + n * 13 + k, 0)));
    G.stock.forEach((c, k) => place(c, stockX - dir * Math.floor(k / 10) * Math.min(10, cw * 0.12), gap, false, 50 + k, 0));
    const ss = board.querySelector(".slot.stock"); if (ss) ss.textContent = G.stock.length ? "" : "↺";
    const avail = H - tabY - gap;
    G.cols.forEach((col, ci) => {
      const down = col.filter((c) => !c.up).length, up = col.length - down;
      let fd = ch * 0.11, fu = ch * 0.28;
      const need = down * fd + Math.max(0, up - 1) * fu + ch;
      if (need > avail) { const k = (avail - ch) / Math.max(1, down * fd + Math.max(0, up - 1) * fu); fd = Math.max(3, fd * k); fu = Math.max(9, fu * k); }
      let y = tabY;
      col.forEach((c, i) => { place(c, x(ci), y, c.up, 200 + i, stagger ? order++ : 0); y += c.up ? fu : fd; });
    });
    updateBar();
  }
  function place(card, px, py, up, z, delayN) {
    const e = els[card.id]; if (!e) return;
    e.style.zIndex = z; e.dataset.x = px; e.dataset.y = py;
    e.style.transitionDelay = delayN ? `${Math.min(delayN, 60) * (prefs.speed === "fast" ? 7 : 14)}ms` : "0ms";
    e.style.transform = `translate(${px}px, ${py}px)`;
    e.classList.toggle("down", !up);
  }
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  function updateBar() {
    if (!root) return;
    root.querySelector("[data-score]").textContent = G.score;
    root.querySelector("[data-moves]").textContent = G.moves;
    root.querySelector("[data-time]").textContent = fmt(G.time);
    root.querySelector("[data-time]").parentElement.style.display = prefs.timer ? "" : "none";
    root.querySelector("[data-undo]").disabled = !undo.length || G.won;
  }
  let idle = 0;
  function start() { if (!G.started) { G.started = true; countPlay(); } idle = 0; if (!timer && !G.won) timer = setInterval(() => { if (document.hidden) return; G.time++; idle++; updateBar(); if (G.time % 15 === 0) save(); if (prefs.autohint && idle === 25 && useful().length) hint(); }, 1000); }
  function stopTimer() { clearInterval(timer); timer = null; }
  function countPlay() { if (G && G.started && !G.counted) { G.counted = true; (stats[G.suits] = stats[G.suits] || { played: 0, won: 0, best: 0, streak: 0, fastest: 0 }).played++; saveStats(); } }
  const save = () => db.put("game", { g: JSON.stringify({ ...G, undo: undo.slice(-60) }) }).catch(() => {});
  const savePrefs = () => db.put("prefs", prefs).catch(() => {});
  const saveStats = () => db.put("stats", { s: JSON.stringify(stats) }).catch(() => {});

  // ---------- pointer ----------
  function wire() {
    let drag = null;
    board.addEventListener("pointerdown", (e) => {
      if (G.won) return;
      if (e.target.closest("[data-deal]")) return deal();
      const el = e.target.closest(".card"); if (!el) return;
      const card = cardById[el.dataset.id], col = G.cols.findIndex((c) => c.includes(card));
      if (col < 0) { if (G.stock.includes(card)) deal(); return; }
      const i = G.cols[col].indexOf(card);
      clearHint();
      drag = { col, i, x0: e.clientX, y0: e.clientY, moved: false, ok: runFrom(col, i), cards: G.cols[col].slice(i) };
      board.setPointerCapture(e.pointerId);
    });
    board.addEventListener("pointermove", (e) => {
      if (!drag || !drag.ok) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) < 7) return;
      if (!drag.moved) { drag.moved = true; drag.cards.forEach((c, k) => { const el = els[c.id]; el.classList.add("drag"); el.style.zIndex = 900 + k; }); }
      drag.cards.forEach((c) => { const el = els[c.id]; el.style.transform = `translate(${+el.dataset.x + dx}px, ${+el.dataset.y + dy}px) scale(1.04)`; });
    });
    board.addEventListener("pointerup", (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.moved) return autoMove(d.col, d.i);
      d.cards.forEach((c) => els[c.id].classList.remove("drag"));
      const cx = +els[d.cards[0].id].dataset.x + (e.clientX - d.x0) + geo.cw / 2;
      let to = -1, best = Infinity;
      for (let c = 0; c < 10; c++) { const dist = Math.abs(geo.x(c) + geo.cw / 2 - cx); if (dist < best) { best = dist; to = c; } }
      if (best > geo.cw * 1.1 || !move(d.col, d.i, to)) { render(); if (to !== d.col && best <= geo.cw * 1.1) Y.haptic("error"); }
    });
    board.addEventListener("pointercancel", () => { if (drag) { drag.cards.forEach((c) => els[c.id].classList.remove("drag")); drag = null; render(); } });
  }

  // ---------- menu ----------
  async function topSheet(suits) {
    const top = await Y.gameTop("spider", `s${suits}`);
    Y.sheet(`<h3>${esc(T("spider.top"))} · ${esc(T(`spider.s${suits}`))}</h3>${top.length ? `<div class="sheet-list">${top.slice(0, 30).map((p, n) => `<div class="row ${p.me ? "me-row" : ""}">
      <div class="gc-rank">${n + 1}</div><div class="gc-av">${esc(p.avatar || "🎮")}</div><div class="body"><div class="name">${esc(p.nick)}</div></div><div class="value"><b>${p.score}</b></div></div>`).join("")}</div>`
      : `<div class="empty">${esc(T("spider.no_top"))}</div>`}`);
  }
  function askNew(suits, daily) {
    const go = () => { if (G.started && !G.won) { stats[G.suits].streak = 0; saveStats(); } stopTimer(); prefs.suits = suits; savePrefs(); newGame(suits, daily); };
    if (!G.started || G.won) return go();
    Y.confirmDialog(T("spider.new"), T("spider.sure"), T("spider.new")).then((ok) => { if (ok) go(); });
  }
  function menu() {
    let pick = prefs.suits;
    const lv = stats[prefs.suits] || {};
    const sw = (kind, list) => list.map((v) => kind === "table" ? `<button class="sp-sw table ${prefs.table === v ? "on" : ""}" data-set="table:${v}" style="background:${esc(TABLES[v])}"></button>`
      : `<button class="sp-sw ${prefs[kind] === v ? "on" : ""} ${kind === "back" ? "b-" + v : "f-" + v}" data-set="${kind}:${v}"><div class="card ${kind === "back" ? "down" : ""}">${faceHtml({ rank: kind === "back" ? 1 : 13, suit: 1 })}</div></button>`).join("");
    const seg = (k, opts) => `<div class="segmented">${opts.map(([v, l]) => `<button class="${String(prefs[k]) === String(v) ? "on" : ""}" data-opt="${k}:${v}">${esc(l)}</button>`).join("")}</div>`;
    Y.sheet(`<h3>${esc(T("app.spider.title"))}</h3>
      <div class="segmented sp-lv">${[1, 2, 4].map((n) => `<button class="${pick === n ? "on" : ""}" data-lv="${n}">${esc(T(`spider.s${n}`))}</button>`).join("")}</div>
      <div class="buttons" style="margin-top:10px"><button class="btn" data-x="new">${esc(T("spider.new"))}</button><button class="btn flat" data-x="daily">${esc(T("spider.daily"))}</button><button class="btn flat" data-x="top">${esc(T("spider.top"))}</button></div>
      <h4 class="sp-h">${esc(T("spider.faces"))}</h4><div class="sp-sws">${sw("face", FACES)}</div>
      <h4 class="sp-h">${esc(T("spider.backs"))}</h4><div class="sp-sws">${sw("back", BACKS)}</div>
      <h4 class="sp-h">${esc(T("spider.table"))}</h4><div class="sp-sws">${sw("table", Object.keys(TABLES))}</div>
      <h4 class="sp-h">${esc(T("spider.options"))}</h4>
      <div class="field"><span>${esc(T("spider.speed"))}</span>${seg("speed", [["normal", T("spider.sp_normal")], ["fast", T("spider.sp_fast")], ["off", T("spider.sp_off")]])}</div>
      <div class="field"><span>${esc(T("spider.sound"))}</span>${seg("sound", [["true", T("spider.on")], ["false", T("spider.off")]])}</div>
      <div class="field"><span>${esc(T("spider.hand"))}</span>${seg("left", [["false", T("spider.right")], ["true", T("spider.left")]])}</div>
      <div class="field"><span>${esc(T("spider.size"))}</span>${seg("size", [["s", T("spider.sz_s")], ["m", T("spider.sz_m")], ["l", T("spider.sz_l")]])}</div>
      <div class="field"><span>${esc(T("spider.timer_show"))}</span>${seg("timer", [["true", T("spider.on")], ["false", T("spider.off")]])}</div>
      <div class="field"><span>${esc(T("spider.autohint"))}</span>${seg("autohint", [["true", T("spider.on")], ["false", T("spider.off")]])}</div>
      <h4 class="sp-h">${esc(T("spider.stats"))} · ${esc(T(`spider.s${prefs.suits}`))}</h4>
      ${[["played", lv.played || 0], ["wins", `${lv.won || 0}${lv.played ? ` · ${Math.round(100 * (lv.won || 0) / lv.played)}%` : ""}`], ["best", lv.best || "—"], ["streak", lv.streak || 0], ["fastest", lv.fastest ? fmt(lv.fastest) : "—"]]
        .map(([k, v]) => `<div class="row"><div class="body"><div class="name">${esc(T(`spider.st_${k}`))}</div></div><div class="value">${esc(String(v))}</div></div>`).join("")}`,
    { onOpen: (box, close) => box.addEventListener("click", (e) => {
      const lvb = e.target.closest("[data-lv]");
      if (lvb) { pick = Number(lvb.dataset.lv); box.querySelectorAll("[data-lv]").forEach((b) => b.classList.toggle("on", b === lvb)); return; }
      const s = e.target.closest("[data-set]");
      if (s) { const [k, v] = s.dataset.set.split(":"); prefs[k] = v; savePrefs(); box.querySelectorAll(`[data-set^="${k}:"]`).forEach((b) => b.classList.toggle("on", b === s)); buildCards(); return; }
      const o = e.target.closest("[data-opt]");
      if (o) { const [k, v] = o.dataset.opt.split(":"); prefs[k] = v === "true" ? true : v === "false" ? false : v; savePrefs(); box.querySelectorAll(`[data-opt^="${k}:"]`).forEach((b) => b.classList.toggle("on", b === o)); buildCards(); updateBar(); return; }
      const x = e.target.closest("[data-x]")?.dataset.x;
      if (x === "new") { close(); askNew(pick, false); }
      if (x === "daily") { if (stats.daily?.[`${Y.today()}:${pick}`]) return Y.snackbar(T("spider.daily_done")); close(); askNew(pick, true); }
      if (x === "top") { close(); topSheet(pick); }
    }) });
  }

  async function open(rootEl, ctx) {
    root = rootEl;
    root.innerHTML = `<div class="page sp-page">${Y.bar(ctx.title, { back: true, actions: Y.iconBtn("tune", 'data-menu aria-label="menu"') })}
      <div class="sp-bar"><span>${esc(T("spider.score"))} <b data-score>500</b></span><span>${esc(T("spider.moves"))} <b data-moves>0</b></span><span data-time>0:00</span>
        <span class="sp-gap"></span><button class="btn flat" data-undo>${Y.svg("repeat")}<span>${esc(T("spider.undo"))}</span></button><button class="btn flat" data-hint>${Y.svg("sparkle")}<span>${esc(T("spider.hint"))}</span></button></div>
      <div class="sp-board" data-board></div></div>`;
    board = root.querySelector("[data-board]");
    Y.gameMode("spider");
    Y.gamePlayer(true);                          // the leaderboard needs a nickname (asked once)
    const [p, s, g] = await Promise.all(["prefs", "stats", "game"].map((id) => db.list().then((l) => l.find((x) => x.id === id)).catch(() => null)));
    if (p) prefs = { ...DEF, ...p };
    if (s?.s) try { stats = JSON.parse(s.s); } catch (e) {}
    let saved = null;
    if (g?.g) try { saved = JSON.parse(g.g); } catch (e) {}
    wire();
    if (saved && saved.cols && !saved.won) { G = saved; undo = Array.isArray(saved.undo) ? saved.undo : []; delete G.undo; buildCards(); if (G.started) start(); }
    else newGame(prefs.suits);
    const onResize = Y.debounce(() => { if (G && root.isConnected) buildCards(); }, 150);
    addEventListener("resize", onResize);
    const key = (e) => {
      if (document.querySelector(".scrim")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); doUndo(); }
      else if (e.key === "h" || e.key === "H") hint();
      else if (e.key === "d" || e.key === "D") deal();
      else if (e.key === "n" || e.key === "N") askNew(prefs.suits, false);
    };
    addEventListener("keydown", key);
    const prev = Y.onLeave; Y.onLeave = () => { prev && prev(); stopTimer(); save(); removeEventListener("resize", onResize); removeEventListener("keydown", key); root = null; };
    root.onclick = (e) => {
      if (e.target.closest("[data-undo]")) return doUndo();
      if (e.target.closest("[data-hint]")) return hint();
      if (e.target.closest("[data-menu]")) return menu();
    };
  }
  Y.apps.spider = { render: open };
})();
