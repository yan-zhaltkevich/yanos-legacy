// Shadow Duel — a side-view fighting game of block shadows with glowing eyes. Fists, sword, staff or axe; a quick blow,
// a heavy one that breaks a block, a low sweep, a block, a jump and a special when the energy bar is full.
// Against the computer: a ladder of ten masters. Online (duel.py): 1 vs 1 or 2 vs 2, quick match or a room by code —
// the page of the room's host runs the fight, the others send their buttons. Everything is drawn here on a canvas.
// Keys: A/D move, W or Space jump, J quick, K heavy, I sweep, L block (hold), U special. Phones: buttons on screen.
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const db = Y.docs("shadow", "state");
  const W = {
    fists: { reach: 0.95, len: 0, col: null, speed: 1.0,
      light: { dmg: 6, s: 0.07, a: 0.08, r: 0.15, kb: 2.5 }, heavy: { dmg: 14, s: 0.24, a: 0.1, r: 0.32, kb: 6, guard: 1 }, sweep: { dmg: 8, s: 0.14, a: 0.1, r: 0.3, kb: 3, low: 1 } },
    sword: { reach: 1.5, len: 1.0, col: "#d7dee8", speed: 0.95,
      light: { dmg: 9, s: 0.1, a: 0.09, r: 0.2, kb: 3 }, heavy: { dmg: 19, s: 0.3, a: 0.11, r: 0.38, kb: 7, guard: 1 }, sweep: { dmg: 11, s: 0.17, a: 0.1, r: 0.32, kb: 3, low: 1 } },
    staff: { reach: 1.9, len: 1.55, col: "#b07a45", speed: 0.92,
      light: { dmg: 7, s: 0.11, a: 0.1, r: 0.2, kb: 3.5 }, heavy: { dmg: 16, s: 0.3, a: 0.12, r: 0.38, kb: 8, guard: 1 }, sweep: { dmg: 10, s: 0.16, a: 0.12, r: 0.3, kb: 4, low: 1 } },
    axe: { reach: 1.35, len: 0.9, col: "#a7b0bb", speed: 0.85,
      light: { dmg: 12, s: 0.16, a: 0.09, r: 0.26, kb: 4 }, heavy: { dmg: 25, s: 0.42, a: 0.12, r: 0.45, kb: 9, guard: 1 }, sweep: { dmg: 13, s: 0.2, a: 0.1, r: 0.36, kb: 4, low: 1 } },
  };
  const SPECIAL = { dmg: 26, s: 0.18, a: 0.32, r: 0.35, kb: 10 };
  const COLORS = ["#ff4d5e", "#4dc3ff", "#ffd34d", "#6dff8a", "#c58bff", "#ff9f40"];
  const LADDER = [
    ["l1", "fists", 1, 0], ["l2", "staff", 2, 1], ["l3", "fists", 3, 2], ["l4", "sword", 4, 3], ["l5", "axe", 5, 0],
    ["l6", "staff", 6, 1], ["l7", "sword", 7, 2], ["l8", "axe", 8, 3], ["l9", "staff", 9, 0], ["l10", "sword", 10, 3]];
  const ARENAS = [
    { sky: ["#2b1d3a", "#c2523c"], far: "#1c1426", near: "#120d19", sun: "#ffb35c" },
    { sky: ["#0e2236", "#3f7aa1"], far: "#0c1b29", near: "#08121c", sun: "#e8f4ff" },
    { sky: ["#13261b", "#6d9a52"], far: "#0f1f15", near: "#08130c", sun: "#f3ffb0" },
    { sky: ["#1a1a1f", "#7a6b5a"], far: "#141418", near: "#0b0b0e", sun: "#ffe7c2" }];
  const ARENA_W = 14, GROUND = 0, GRAV = 26, SPEED = 3.4, JUMP = 9.2, ROUND_TIME = 60;

  let root = null, cv = null, cx = null, raf = 0, last = 0, ws = null;
  let G = null;                     // the fight
  let prog = { level: 1, weapon: "sword", color: 0, wins: 0 };
  const keys = {}, touch = {};

  // ---------- fighters ----------
  function fighter(team, x, wpn, color, ai, name) {
    return { team, x, y: GROUND, vx: 0, vy: 0, face: team ? -1 : 1, hp: 100, en: 0, wpn, color, ai, name, act: null, at: 0, hitDone: false,
      stun: 0, block: false, ko: false, walk: 0, flash: 0, inp: {}, prev: {}, aiT: 0, aiHold: null };
  }
  function newFight(opts) {
    G = { ...opts, f: opts.fighters, round: 1, score: [0, 0], time: ROUND_TIME, over: false, pause: 0, sparks: [], msg: "", msgT: 0, sendT: 0 };
    startRound();
  }
  function startRound() {
    G.f.forEach((f) => {
      const side = f.team ? 1 : -1, k = G.f.filter((x) => x.team === f.team).indexOf(f);
      Object.assign(f, { x: ARENA_W / 2 + side * (3 + k * 1.4), y: GROUND, vx: 0, vy: 0, face: -side, hp: 100, act: null, stun: 0, block: false, ko: false, hitDone: false });
    });
    G.time = ROUND_TIME; G.pause = 1.4; G.msg = T("sh.round_n", { n: G.round }); G.msgT = 1.4;
  }
  const enemies = (f) => G.f.filter((o) => o.team !== f.team && !o.ko);

  // ---------- one step of the fight ----------
  function step(dt) {
    if (!G || G.over) return;
    G.msgT = Math.max(0, G.msgT - dt);
    for (const s of G.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy -= 9 * dt; s.life -= dt; }
    G.sparks = G.sparks.filter((s) => s.life > 0);
    if (G.pause > 0) { G.pause -= dt; return; }
    G.time -= dt;
    for (const f of G.f) {
      f.flash = Math.max(0, f.flash - dt);
      if (f.ai) think(f, dt);
      const inp = f.inp, w = W[f.wpn];
      const pressed = (k) => inp[k] && !f.prev[k];
      if (f.ko) { f.vx *= 0.9; physics(f, dt); f.prev = { ...inp }; continue; }
      if (f.stun > 0) f.stun -= dt;
      // face the nearest enemy
      const en = enemies(f);
      if (en.length && !f.act) { const t = en.reduce((a, b) => (Math.abs(a.x - f.x) < Math.abs(b.x - f.x) ? a : b)); f.face = t.x >= f.x ? 1 : -1; }
      const ground = f.y <= GROUND + 0.001;
      f.block = !!inp.block && ground && !f.act && f.stun <= 0;
      if (f.act) {
        f.at += dt;
        const a = f.act === "special" ? SPECIAL : w[f.act], spd = w.speed;
        const tA = a.s / spd, tB = tA + a.a, tC = tB + a.r / spd;
        if (f.act === "special" && f.at > tA && f.at < tB) f.vx = f.face * 9;
        if (f.at >= tA && f.at <= tB && !f.hitDone) hitCheck(f, a);
        if (f.act === "special" && f.at > tB) f.vx *= 0.8;
        if (f.at >= tC) { f.act = null; f.vx = 0; }
      } else if (f.stun <= 0) {
        const move = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
        f.vx = ground ? move * SPEED * (f.block ? 0.35 : 1) * (W[f.wpn].speed * 0.15 + 0.85) : f.vx;
        if (move && ground) f.walk += dt * 10 * move * f.face;
        if (pressed("up") && ground) f.vy = JUMP;
        const start = (name) => { f.act = name; f.at = 0; f.hitDone = false; f.vx = ground ? 0 : f.vx; };
        if (pressed("special") && f.en >= 100) { f.en = 0; start("special"); }
        else if (pressed("heavy")) start("heavy");
        else if (pressed("sweep") && ground) start("sweep");
        else if (pressed("light")) start("light");
      }
      physics(f, dt);
      f.prev = { ...inp };
    }
    // fighters do not walk through each other
    for (const a of G.f) for (const b of G.f) {
      if (a === b || a.ko || b.ko || Math.abs(a.y - b.y) > 1.2) continue;
      const d = b.x - a.x;
      if (Math.abs(d) < 0.6) { const push = (0.6 - Math.abs(d)) / 2 * Math.sign(d || 1); a.x -= push; b.x += push; }
    }
    // the end of a round
    const alive = [0, 1].map((t) => G.f.some((f) => f.team === t && !f.ko));
    if (!alive[0] || !alive[1] || G.time <= 0) {
      let win = !alive[0] ? 1 : !alive[1] ? 0 : null;
      if (win === null) { const hp = [0, 1].map((t) => G.f.filter((f) => f.team === t).reduce((s, f) => s + f.hp, 0)); win = hp[0] === hp[1] ? -1 : hp[0] > hp[1] ? 0 : 1; }
      if (win >= 0) G.score[win]++;
      sound(win === G.myTeam ? "win" : "lose");
      if (G.score[0] >= 2 || G.score[1] >= 2) return endMatch(G.score[0] >= 2 ? 0 : 1);
      G.round++; G.msg = win < 0 ? T("sh.draw") : T(win === G.myTeam ? "sh.round_won" : "sh.round_lost"); G.msgT = 1.6;
      setTimeout(() => G && !G.over && startRound(), 1600);
      G.pause = 99;
    }
  }
  function physics(f, dt) {
    f.vy -= GRAV * dt;
    f.y += f.vy * dt; f.x += f.vx * dt;
    if (f.y <= GROUND) { f.y = GROUND; f.vy = 0; if (f.stun <= 0 && !f.act && !f.ko) f.vx *= 0.7; }
    f.x = Math.max(0.6, Math.min(ARENA_W - 0.6, f.x));
  }
  function hitCheck(f, a) {
    const w = W[f.wpn], reach = f.act === "special" ? 1.3 : w.reach;
    for (const o of enemies(f)) {
      const dx = (o.x - f.x) * f.face;
      if (dx < -0.2 || dx > reach + 0.35) continue;
      if (a.low && o.y > GROUND + 0.4) continue;                         // a sweep misses a jumping enemy
      if (!a.low && Math.abs(o.y - f.y) > 1.3) continue;
      f.hitDone = f.act !== "special";
      const facing = o.face === -f.face;
      if (o.block && facing && !a.guard && !a.low && f.act !== "special") {
        o.hp -= a.dmg * 0.12; o.vx = f.face * 2; f.vx = -f.face * 1.5; o.en = Math.min(100, o.en + 6);
        spark(o.x - f.face * 0.3, o.y + 1.3, "#9ad7ff", 6); sound("block");
      } else {
        const dmg = a.dmg * (o.block && a.guard ? 0.8 : 1);
        o.hp -= dmg; o.stun = a.guard ? 0.5 : 0.28; o.block = false; o.act = null; o.vx = f.face * a.kb; o.flash = 0.15;
        if (a.guard || f.act === "special") o.vy = 4;
        f.en = Math.min(100, f.en + dmg * 1.4); o.en = Math.min(100, o.en + dmg * 0.8);
        spark(o.x - f.face * 0.2, o.y + (a.low ? 0.4 : 1.3), f.color, 12); sound(a.guard ? "heavy" : "hit");
        if (o.hp <= 0) { o.hp = 0; o.ko = true; o.vy = 5; o.vx = f.face * 5; sound("ko"); }
      }
      if (f.act === "special") f.hitDone = true;
    }
  }
  function spark(x, y, col, n) { for (let i = 0; i < n; i++) G.sparks.push({ x, y, vx: (Math.random() - 0.5) * 6, vy: Math.random() * 5, life: 0.35 + Math.random() * 0.3, col }); }

  // ---------- the computer ----------
  function think(f, dt) {
    const lv = f.ai.level, inp = f.inp;
    f.aiT -= dt;
    if (f.aiHold) { f.aiHold.t -= dt; if (f.aiHold.t <= 0) { inp[f.aiHold.k] = false; f.aiHold = null; } }
    if (f.aiT > 0) return;
    f.aiT = Math.max(0.06, 0.32 - lv * 0.025) * (0.7 + Math.random() * 0.6);
    for (const k of ["l", "r", "up", "light", "heavy", "sweep", "special"]) inp[k] = false;
    const en = enemies(f);
    if (!en.length || f.act) return;
    const t = en.reduce((a, b) => (Math.abs(a.x - f.x) < Math.abs(b.x - f.x) ? a : b));
    const d = Math.abs(t.x - f.x), w = W[f.wpn], toward = t.x > f.x ? "r" : "l", away = toward === "r" ? "l" : "r";
    const threat = t.act && d < W[t.wpn].reach + 0.5;
    if (threat && Math.random() < 0.12 + lv * 0.075) { inp.block = true; f.aiHold = { k: "block", t: 0.35 }; return; }
    inp.block = false;
    if (f.en >= 100 && d < 3 && Math.random() < 0.5) { inp.special = true; return; }
    if (d > w.reach * 0.95) { inp[toward] = true; if (lv > 3 && Math.random() < 0.06) inp.up = true; return; }
    if (d < w.reach * 0.45 && Math.random() < 0.3) { inp[away] = true; return; }
    if (Math.random() < 0.25 + lv * 0.06) {
      const r = Math.random();
      if (t.block && lv > 2) inp[r < 0.6 ? "heavy" : "sweep"] = true;
      else inp[r < 0.6 ? "light" : r < 0.8 ? "heavy" : "sweep"] = true;
    } else if (Math.random() < 0.3) inp[away] = true;
  }

  // ---------- drawing ----------
  let scale = 40, ox = 0, gy = 0, VW = 0, VH = 0;
  const X = (x) => ox + x * scale, Yp = (y) => gy - y * scale;
  function background() {
    const A = ARENAS[(G?.arena || 0) % ARENAS.length];
    const g = cx.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, A.sky[0]); g.addColorStop(1, A.sky[1]);
    cx.fillStyle = g; cx.fillRect(0, 0, VW, VH);
    cx.fillStyle = A.sun; cx.globalAlpha = 0.85; cx.beginPath(); cx.arc(VW * 0.72, VH * 0.3, Math.min(VW, VH) * 0.09, 0, 7); cx.fill(); cx.globalAlpha = 1;
    cx.fillStyle = A.far;                                                     // far blocks: mountains and towers of cubes
    for (let i = 0; i < 14; i++) { const w = VW / 9, h = (Math.sin(i * 2.3) * 0.5 + 0.8) * VH * 0.22; cx.fillRect(i * w * 0.8 - 20, gy - h - VH * 0.05, w * 0.9, h + VH * 0.05); }
    cx.fillStyle = A.near;
    cx.fillRect(VW * 0.08, gy - VH * 0.32, VW * 0.07, VH * 0.32); cx.fillRect(VW * 0.05, gy - VH * 0.36, VW * 0.13, VH * 0.04);
    cx.fillRect(VW * 0.86, gy - VH * 0.26, VW * 0.06, VH * 0.26); cx.fillRect(VW * 0.83, gy - VH * 0.29, VW * 0.12, VH * 0.035);
    cx.fillStyle = "#07070a"; cx.fillRect(0, gy, VW, VH - gy);
    cx.fillStyle = "rgba(255,255,255,.06)"; for (let i = 0; i < 20; i++) cx.fillRect(i * VW / 20, gy, VW / 40, 4);
  }
  /** A limb: a thick block from (x,y) at an angle, with a slightly lighter edge for depth. */
  function limb(x, y, ang, len, th, col = "#0b0b10") {
    cx.save(); cx.translate(x, y); cx.rotate(ang);
    cx.fillStyle = "#24242c"; cx.fillRect(-th / 2 + 1.5, -1.5, th, len + 3);
    cx.fillStyle = col; cx.fillRect(-th / 2, 0, th, len);
    cx.restore();
    return [x + Math.sin(-ang) * len, y + Math.cos(ang) * len];
  }
  function pose(f, now) {
    // angles (radians, 0 = straight down) for: torso lean, front arm (upper, lower), back arm, front leg, back leg
    const P = { lean: 0.05, fa: [0.6, -1.3], ba: [-0.3, -1.5], fl: [-0.25, 0.2], bl: [0.35, 0.15], low: 0 };
    const t = now / 1000;
    if (f.ko) return { ...P, lean: -1.4, fa: [2.6, 0.2], ba: [2.2, 0.2], fl: [-1.2, 0], bl: [-1.4, 0], ko: 1 };
    if (f.y > GROUND + 0.05) return { ...P, fl: [-0.9, 1.4], bl: [-0.5, 1.6], fa: [1.2, -1.2] };
    if (f.stun > 0) return { ...P, lean: -0.35, fa: [-0.6, -0.4], ba: [-0.9, -0.3] };
    if (f.block) return { ...P, lean: 0.1, fa: [1.9, -2.4], ba: [1.6, -2.3] };
    if (f.act) {
      const a = f.act === "special" ? SPECIAL : W[f.wpn][f.act], spd = W[f.wpn].speed;
      const tA = a.s / spd, k = f.at < tA ? f.at / tA : Math.max(0, 1 - (f.at - tA - a.a) / (a.r / spd)), wind = f.at < tA;
      if (f.act === "light") return { ...P, lean: 0.15, fa: wind ? [0.2, -2] : [1.55 * k + 0.2, -0.15], ba: [-0.4, -1.4] };
      if (f.act === "heavy") return { ...P, lean: wind ? -0.25 : 0.35 * k, fa: wind ? [-2.4, -0.8] : [2.6 * k, -0.2], ba: wind ? [-2.0, -1] : [1.6 * k, -0.3], fl: [-0.6 * k, 0.4], bl: [0.6, 0.1] };
      if (f.act === "sweep") return { ...P, lean: 0.5, low: 0.35 * k, fl: [-1.5 * k - 0.1, 0.1], bl: [0.9, 1.2], fa: [0.9, -0.6], ba: [-0.6, -1] };
      if (f.act === "special") return { ...P, lean: 0.55, fa: [1.6, -0.1], ba: [1.5, -0.2], fl: [-0.9, 0.5], bl: [0.9, 0.4] };
    }
    if (Math.abs(f.vx) > 0.3) { const s = Math.sin(f.walk); return { ...P, fl: [-0.55 * s, 0.25 + Math.max(0, s) * 0.5], bl: [0.55 * s, 0.25 + Math.max(0, -s) * 0.5], fa: [0.6 + 0.3 * s, -1.3] }; }
    const b = Math.sin(t * 3 + f.x) * 0.04;
    return { ...P, lean: 0.05 + b };
  }
  function drawFighter(f, now) {
    const p = pose(f, now), d = f.face, s = scale;
    const hipX = X(f.x), hipY = Yp(f.y + (p.ko ? 0.25 : 0.95 - p.low)), th = s * 0.16;
    const A = (a) => a * d;                                                   // body and legs: angles mirrored by facing
    const AR = (a) => -a * d;                                                 // arms: a positive angle raises the arm forward
    cx.globalAlpha = f.flash > 0 ? 0.55 : 1;
    // shadow on the ground
    cx.fillStyle = "rgba(0,0,0,.35)"; cx.beginPath(); cx.ellipse(hipX, gy + 3, s * 0.45, s * 0.08, 0, 0, 7); cx.fill();
    // legs (back first)
    let k1 = limb(hipX - d * s * 0.06, hipY, A(p.bl[0]), s * 0.45, th); limb(k1[0], k1[1], A(p.bl[0] - p.bl[1]), s * 0.45, th);
    const shX = hipX + Math.sin(A(p.lean)) * s * 0.62, shY = hipY - Math.cos(p.lean) * s * 0.62;
    // back arm
    let e1 = limb(shX - d * s * 0.05, shY + s * 0.03, AR(p.ba[0]), s * 0.32, th * 0.85); limb(e1[0], e1[1], AR(p.ba[0] - p.ba[1] * 0.5), s * 0.3, th * 0.8);
    // torso: a block between hips and shoulders
    cx.save(); cx.translate(hipX, hipY); cx.rotate(A(p.lean)); cx.fillStyle = "#24242c"; cx.fillRect(-s * 0.17 + 2, -s * 0.66, s * 0.34, s * 0.7);
    cx.fillStyle = "#0b0b10"; cx.fillRect(-s * 0.17, -s * 0.68, s * 0.34, s * 0.72); cx.fillStyle = f.color; cx.fillRect(-s * 0.17, -s * 0.1, s * 0.34, s * 0.07); cx.restore();
    // head
    const hx = shX + Math.sin(A(p.lean)) * s * 0.18, hy = shY - s * 0.2;
    cx.fillStyle = "#24242c"; cx.fillRect(hx - s * 0.15 + 2, hy - s * 0.15 + 2, s * 0.3, s * 0.3);
    cx.fillStyle = "#0b0b10"; cx.fillRect(hx - s * 0.15, hy - s * 0.15, s * 0.3, s * 0.3);
    cx.fillStyle = f.color; cx.fillRect(hx - s * 0.16, hy - s * 0.1, s * 0.32, s * 0.05);                // headband
    if (!p.ko) { cx.fillStyle = "#ffffff"; cx.shadowColor = f.color; cx.shadowBlur = 8; cx.fillRect(hx + d * s * 0.04, hy - s * 0.01, s * 0.06, s * 0.035); cx.fillRect(hx + d * s * 0.11, hy - s * 0.01, s * 0.04, s * 0.035); cx.shadowBlur = 0; }
    // front leg
    k1 = limb(hipX + d * s * 0.06, hipY, A(p.fl[0]), s * 0.45, th); limb(k1[0], k1[1], A(p.fl[0] - p.fl[1]), s * 0.45, th);
    // front arm with the weapon
    e1 = limb(shX + d * s * 0.05, shY + s * 0.03, AR(p.fa[0]), s * 0.32, th * 0.85);
    const handAng = AR(p.fa[0] - p.fa[1] * 0.5), hand = limb(e1[0], e1[1], handAng, s * 0.3, th * 0.8);
    const w = W[f.wpn];
    if (w.len) {
      const wa = Math.PI + 0.7 * d + (handAng - AR(1.25)) * 0.8;               // forward and up at rest, follows the swing
      cx.save(); cx.translate(hand[0], hand[1]); cx.rotate(wa);
      const L = w.len * s;
      if (f.act && !f.hitDone) { cx.fillStyle = f.color; cx.globalAlpha = 0.25; cx.beginPath(); cx.moveTo(0, 0); cx.arc(0, 0, L, -0.2, 1.1); cx.fill(); cx.globalAlpha = 1; }
      cx.fillStyle = "#3a2a1c"; cx.fillRect(-th * 0.25, -s * 0.12, th * 0.5, s * 0.3);
      cx.fillStyle = w.col; cx.fillRect(-th * 0.22, s * 0.12, th * 0.44, L);
      if (f.wpn === "axe") { cx.fillRect(-th * 0.22, L - s * 0.05, s * 0.32 * (d > 0 ? 1 : -1), s * 0.3); }
      cx.restore();
    }
    cx.globalAlpha = 1;
  }
  function hud(now) {
    const pad = 12, bw = Math.min(VW * 0.36, 360);
    const teams = [0, 1].map((t) => G.f.filter((f) => f.team === t));
    teams.forEach((list, t) => list.forEach((f, i) => {
      const x = t ? VW - pad - bw : pad, y = pad + i * 30;
      cx.fillStyle = "rgba(0,0,0,.55)"; cx.fillRect(x, y, bw, 16);
      cx.fillStyle = f.hp > 30 ? "#e8e2d4" : "#ff5a4e"; const w = bw * Math.max(0, f.hp) / 100; cx.fillRect(t ? x + bw - w : x, y, w, 16);
      cx.fillStyle = f.en >= 100 ? f.color : "rgba(255,255,255,.35)"; const ew = bw * 0.6 * f.en / 100; cx.fillRect(t ? x + bw - ew : x, y + 18, ew, 4);
      cx.fillStyle = "#fff"; cx.font = "600 12px system-ui"; cx.textAlign = t ? "right" : "left"; cx.fillText(f.name, t ? x + bw : x, y + 36 + (list.length > 1 ? -6 : 0));
    }));
    cx.textAlign = "center"; cx.fillStyle = "#fff"; cx.font = "700 22px system-ui"; cx.fillText(String(Math.max(0, Math.ceil(G.time))), VW / 2, pad + 16);
    for (let t = 0; t < 2; t++) for (let i = 0; i < 2; i++) { cx.fillStyle = G.score[t] > i ? "#ffd34d" : "rgba(255,255,255,.25)"; cx.fillRect(VW / 2 + (t ? 22 + i * 12 : -30 - i * 12), pad + 24, 8, 8); }
    if (G.msgT > 0) { cx.globalAlpha = Math.min(1, G.msgT * 2); cx.font = "800 34px system-ui"; cx.fillStyle = "#fff"; cx.fillText(G.msg, VW / 2, VH * 0.36); cx.globalAlpha = 1; }
    void now;
  }
  function draw(now) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    VW = cv.clientWidth; VH = cv.clientHeight;
    if (cv.width !== Math.round(VW * dpr)) { cv.width = Math.round(VW * dpr); cv.height = Math.round(VH * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gy = VH * 0.82;
    if (G?.preview) { scale = VH / 2.6; ox = VW / 2 - (ARENA_W / 2) * scale; }
    else {                                                                    // the camera follows the fighters and comes closer
      const xs = (G?.f || []).map((f) => f.x), lo = Math.min(...xs, ARENA_W / 2), hi = Math.max(...xs, ARENA_W / 2);
      const visW = Math.max(7, Math.min(ARENA_W + 1, hi - lo + 5)), center = (lo + hi) / 2;
      const want = Math.min(VW / visW, VH / 4.4);
      scale = scale ? scale + (want - scale) * 0.08 : want;
      const minOx = VW - (ARENA_W + 0.5) * scale, maxOx = 0.5 * scale;
      const tox = Math.max(Math.min(VW / 2 - center * scale, maxOx), Math.min(minOx, maxOx));
      ox = ox ? ox + (tox - ox) * 0.12 : tox;
    }
    background();
    if (!G) return;
    for (const f of [...G.f].sort((a, b) => a.ko - b.ko)) drawFighter(f, now);
    for (const s of G.sparks) { cx.globalAlpha = Math.min(1, s.life * 3); cx.fillStyle = s.col; cx.fillRect(X(s.x) - 3, Yp(s.y) - 3, 6, 6); }
    cx.globalAlpha = 1;
    if (!G.preview) hud(now);
  }

  // ---------- input ----------
  const KEYMAP = { KeyA: "l", ArrowLeft: "l", KeyD: "r", ArrowRight: "r", KeyW: "up", Space: "up", ArrowUp: "up", KeyJ: "light", KeyK: "heavy", KeyI: "sweep", KeyL: "block", KeyU: "special" };
  function myInput() { const o = {}; for (const k of ["l", "r", "up", "light", "heavy", "sweep", "block", "special"]) o[k] = !!(keys[k] || touch[k]); return o; }
  function onKey(e) {
    const k = KEYMAP[e.code]; if (!k || !G) return;
    e.preventDefault(); keys[k] = e.type === "keydown";
  }

  // ---------- the loop ----------
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
    if (!G || !cv) return;
    if (G.online && !G.host) {                                               // a guest: draw what the host sends, send my buttons
      const inp = myInput(), sig = JSON.stringify(inp);
      if (sig !== G.lastIn || ts - G.sendT > 150) { G.lastIn = sig; G.sendT = ts; send({ t: "in", k: inp }); }
      for (const s of G.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy -= 9 * dt; s.life -= dt; }
      G.sparks = G.sparks.filter((s) => s.life > 0); G.msgT = Math.max(0, G.msgT - dt);
    } else {
      if (G.me) G.me.inp = myInput();
      step(dt);
      if (G.online && ts - G.sendT > 50) { G.sendT = ts; send({ t: "state", f: G.f.map((f) => [+f.x.toFixed(2), +f.y.toFixed(2), f.face, Math.round(f.hp), Math.round(f.en), f.act, +f.at.toFixed(3), +f.stun.toFixed(2), f.ko ? 1 : 0, f.block ? 1 : 0, +f.vx.toFixed(1), f.flash > 0 ? 1 : 0, +f.walk.toFixed(2)]), sc: G.score, tm: +G.time.toFixed(1), rd: G.round, msg: G.msgT > 0 ? G.msg : "" }); }
    }
    draw(ts);
  }

  // ---------- online ----------
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  function online(mode, code, create) {
    stopFight();
    const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + `/api/duel/ws?mode=${mode}${code ? "&code=" + encodeURIComponent(code) : ""}${create ? "&create=1" : ""}`;
    ws = new WebSocket(url);
    let me = null, roster = [];
    const lobby = (text) => { root.querySelector("[data-view]").innerHTML = `<div class="sh-wait"><div class="sh-spin"></div><p>${text}</p>
      ${roster.length ? `<div class="sh-roster">${roster.map((r, i) => `<div class="${r ? "" : "free"}">${r ? Y.gameAv(r.avatar, 28) + esc(r.nick) : esc(T("sh.waiting_slot", { n: i + 1 }))}</div>`).join("")}</div>` : ""}
      <button class="btn flat" data-menu>${esc(T("sh.cancel"))}</button></div>`; };
    lobby(esc(T("sh.connecting")));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "nocode") { Y.snackbar(T("sh.no_room")); return menu(); }
      if (m.t === "hello") { me = m; send({ t: "pick", w: prog.weapon, skin: String(prog.color) }); lobby(m.code ? `${esc(T("sh.room_code"))} <b class="sh-code">${esc(m.code)}</b><br>${esc(T("sh.room_hint"))}` : esc(T("sh.searching"))); }
      if (m.t === "roster") { roster = m.r; if (!G) lobby(me?.code ? `${esc(T("sh.room_code"))} <b class="sh-code">${esc(me.code)}</b><br>${esc(T("sh.room_hint"))}` : esc(T("sh.searching"))); }
      if (m.t === "start") {
        roster = m.r;
        const size = roster.length, fighters = roster.map((r, i) => fighter(i < size / 2 ? 0 : 1, 0, W[r?.pick?.w] ? r.pick.w : "fists", COLORS[Number(r?.pick?.skin) % COLORS.length] || COLORS[i], null, r?.nick || "?"));
        fight(fighters, { online: true, host: me.host, mySlot: me.slot, myTeam: me.slot < size / 2 ? 0 : 1, arena: Math.floor(Math.random() * 4), mode });
      }
      if (m.t === "in" && G?.host) { const f = G.f[m.s]; if (f) f.inp = m.k || {}; }
      if (m.t === "state" && G && !G.host) {
        m.f.forEach((a, i) => { const f = G.f[i]; if (!f) return; const wasHp = f.hp; Object.assign(f, { x: a[0], y: a[1], face: a[2], hp: a[3], en: a[4], act: a[5], at: a[6], stun: a[7], ko: !!a[8], block: !!a[9], vx: a[10], flash: a[11] ? 0.1 : 0, walk: a[12] }); if (a[3] < wasHp) { spark(f.x, f.y + 1.2, "#fff", 6); sound("hit"); } });
        G.score = m.sc; G.time = m.tm; G.round = m.rd; if (m.msg) { G.msg = m.msg; G.msgT = 0.3; }
      }
      if (m.t === "end" && G && !G.host) showEnd((m.winners || []).includes(G.mySlot));
      if (m.t === "left" && G) { const f = G.f[m.s]; if (f) { f.ko = true; f.hp = 0; } }
      if (m.t === "closed") { Y.snackbar(T("sh.host_left")); stopFight(); menu(); }
    };
    ws.onclose = (e) => { if (e.code === 4402) Y.snackbar(T("bp.need_nick")); if (e.code === 4404) Y.snackbar(T("bp.no_access")); };
  }

  // ---------- screens ----------
  function fight(fighters, opts) {
    root.querySelector("[data-view]").innerHTML = `<div class="sh-stage"><canvas></canvas>
      <div class="sh-pad left"><button data-t="l">◀</button><button data-t="r">▶</button><button data-t="up">▲</button></div>
      <div class="sh-pad right"><button data-t="block" class="blk">${esc(T("sh.k_block"))}</button><button data-t="sweep">${esc(T("sh.k_sweep"))}</button><button data-t="heavy">${esc(T("sh.k_heavy"))}</button><button data-t="light" class="big">${esc(T("sh.k_light"))}</button><button data-t="special" class="sp">${esc(T("sh.k_special"))}</button></div>
      <div class="sh-help">${esc(T("sh.keys"))}</div></div>`;
    cv = root.querySelector("canvas"); cx = cv.getContext("2d");
    const pad = root.querySelector(".sh-stage");
    const set = (e, v) => { const b = e.target.closest("[data-t]"); if (!b) return; e.preventDefault(); touch[b.dataset.t] = v; b.classList.toggle("on", v); };
    pad.addEventListener("pointerdown", (e) => set(e, true)); pad.addEventListener("pointerup", (e) => set(e, false)); pad.addEventListener("pointercancel", (e) => set(e, false));
    pad.addEventListener("pointerleave", () => { for (const k in touch) touch[k] = false; pad.querySelectorAll(".on").forEach((b) => b.classList.remove("on")); }, true);
    const me = fighters[opts.mySlot ?? 0];
    newFight({ fighters, me, ...opts, myTeam: opts.myTeam ?? 0 });
  }
  function ladderFight(level) {
    const [id, wpn, lv, arena] = LADDER[level - 1];
    const me = fighter(0, 0, prog.weapon, COLORS[prog.color], null, Y.state.me.nickname || "You");
    const foe = fighter(1, 0, wpn, ["#ff4d5e", "#ffd34d", "#c58bff", "#6dff8a"][level % 4], { level: lv }, T(`sh.${id}`));
    fight([me, foe], { ladder: level, arena, myTeam: 0, mySlot: 0 });
  }
  async function endMatch(team) {
    G.over = true;
    const won = team === G.myTeam;
    if (G.online && G.host) send({ t: "end", winners: G.f.map((f, i) => (f.team === team ? i : -1)).filter((i) => i >= 0) });
    if (G.ladder && won) {
      prog.level = Math.max(prog.level, Math.min(LADDER.length + 1, G.ladder + 1)); prog.wins++;
      await db.put("progress", prog).catch(() => {});
      Y.gameScore("shadow", "ladder", G.ladder, prog.level);
    }
    setTimeout(() => showEnd(won), 900);
  }
  async function showEnd(won) {
    if (!root || !G) return;
    const ladder = G.ladder, more = ladder && won && ladder < LADDER.length;
    const v = await Y.sheet(`<div class="m3-end"><h3>${esc(T(won ? "sh.victory" : "sh.defeat"))}</h3>
      <p>${esc(ladder ? (won ? (ladder === LADDER.length ? T("sh.champion") : T("sh.next_foe", { name: T(`sh.${LADDER[ladder][0]}`) })) : T("sh.try_again")) : T(won ? "sh.online_won" : "sh.online_lost"))}</p>
      <div class="buttons"><button class="btn flat" data-v="menu">${esc(T("sh.menu"))}</button>${ladder ? `<button class="btn" data-v="${more ? "next" : "again"}">${esc(T(more ? "sh.next" : "sh.again"))}</button>` : ""}</div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { const x = e.target.closest("[data-v]"); if (x) close(x.dataset.v); }) });
    if (!root) return;
    if (v === "next") return ladderFight(ladder + 1);
    if (v === "again") return ladderFight(ladder);
    stopFight(); menu();
  }
  function stopFight() { G = null; if (ws) { try { ws.close(); } catch (e) { /* closed */ } ws = null; } for (const k in touch) touch[k] = false; }
  function menu() {
    if (!root) return;
    G = null;
    const wbtn = (k) => `<button class="sh-w ${prog.weapon === k ? "on" : ""}" data-w="${k}"><b>${esc(T(`sh.w_${k}`))}</b><small>${esc(T(`sh.wd_${k}`))}</small></button>`;
    root.querySelector("[data-view]").innerHTML = `<div class="sh-menu">
      <div class="sh-hero"><canvas class="sh-mini"></canvas><div><h2>${esc(T("app.shadow.title"))}</h2><p>${esc(T("sh.lead"))}</p></div></div>
      <h4>${esc(T("sh.weapon"))}</h4><div class="sh-ws">${Object.keys(W).map(wbtn).join("")}</div>
      <h4>${esc(T("sh.color"))}</h4><div class="sh-cs">${COLORS.map((c, i) => `<button class="${prog.color === i ? "on" : ""}" data-c="${i}" style="background:${c}"></button>`).join("")}</div>
      <h4>${esc(T("sh.ladder"))}</h4><div class="sh-ladder">${LADDER.map(([id, wpn], i) => { const n = i + 1, open = n <= prog.level;
        return `<button class="sh-l ${open ? "" : "locked"} ${n < prog.level ? "done" : ""}" data-l="${n}"><b>${n}</b><span>${esc(T(`sh.${id}`))}</span><small>${esc(T(`sh.w_${wpn}`))}</small></button>`; }).join("")}</div>
      <h4>${esc(T("sh.online"))}</h4><div class="sh-on">
        <button class="btn" data-on="1v1">${esc(T("sh.quick_1v1"))}</button><button class="btn" data-on="2v2">${esc(T("sh.quick_2v2"))}</button>
        <button class="btn flat" data-room="create">${esc(T("sh.room_new"))}</button><button class="btn flat" data-room="join">${esc(T("sh.room_join"))}</button></div>
      <p class="sh-keys">${esc(T("sh.keys"))}</p></div>`;
    // a still fighter in the header
    const mini = root.querySelector(".sh-mini");
    if (mini) { cv = mini; cx = mini.getContext("2d"); G = { f: [fighter(0, ARENA_W / 2, prog.weapon, COLORS[prog.color], null, "")], sparks: [], score: [0, 0], time: 0, msgT: 0, arena: 0, over: true, preview: true }; }
  }

  async function open(rootEl, ctx) {
    root = rootEl;
    root.innerHTML = `<div class="page sh-page">${Y.bar(ctx.title, { back: true, actions: Y.iconBtn("event", 'data-top aria-label="top"') + Y.iconBtn("t_menu", 'data-menu aria-label="menu"') })}<div class="sh-view" data-view></div></div>`;
    Y.gameMode("shadow");
    const p = (await db.list().catch(() => [])).find((x) => x.id === "progress");
    if (p) prog = { ...prog, ...p };
    menu();
    addEventListener("keydown", onKey); addEventListener("keyup", onKey);
    last = 0; raf = requestAnimationFrame(loop);
    const prev = Y.onLeave;
    Y.onLeave = () => { prev && prev(); cancelAnimationFrame(raf); stopFight(); removeEventListener("keydown", onKey); removeEventListener("keyup", onKey); root = null; cv = null; };
    root.onclick = async (e) => {
      const w = e.target.closest("[data-w]"); if (w) { prog.weapon = w.dataset.w; db.put("progress", prog).catch(() => {}); return menu(); }
      const c = e.target.closest("[data-c]"); if (c) { prog.color = Number(c.dataset.c); db.put("progress", prog).catch(() => {}); return menu(); }
      const l = e.target.closest("[data-l]"); if (l && !l.classList.contains("locked")) { if (!(await Y.gamePlayer(true))) return; return ladderFight(Number(l.dataset.l)); }
      const on = e.target.closest("[data-on]"); if (on) { if (!(await Y.gamePlayer(true))) return; return online(on.dataset.on, "", false); }
      const rm = e.target.closest("[data-room]");
      if (rm) {
        if (!(await Y.gamePlayer(true))) return;
        if (rm.dataset.room === "create") { const k = await Y.actionSheet(T("sh.room_new"), [{ key: "1v1", label: "1 × 1" }, { key: "2v2", label: "2 × 2" }]); if (k) online(k, "", true); return; }
        const v = await Y.form(T("sh.room_join"), [{ key: "code", label: T("sh.room_code"), required: true, placeholder: "ABCD" }]);
        if (v) online("1v1", String(v.code).trim().toUpperCase(), false);
        return;
      }
      if (e.target.closest("[data-menu]")) { stopFight(); return menu(); }
      if (e.target.closest("[data-top]")) {
        const top = await Y.gameTop("shadow", "wins");
        Y.sheet(`<h3>${esc(T("sh.top"))}</h3>${top.length ? `<div class="sheet-list">${top.slice(0, 30).map((x, n) => `<div class="row ${x.me ? "me-row" : ""}"><div class="gc-rank">${n + 1}</div><div class="gc-av">${Y.gameAv(x.avatar, 32)}</div>
          <div class="body"><div class="name">${esc(x.nick)}</div></div><div class="value"><b>${x.score}</b></div></div>`).join("")}</div>` : `<div class="empty">${esc(T("spider.no_top"))}</div>`}`);
      }
    };
  }

  // ---------- sound ----------
  let actx = null;
  function sound(kind) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime, g = actx.createGain();
      const noise = (len, f) => { const b = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2; const s = actx.createBufferSource(); s.buffer = b; const fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = f; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); };
      g.gain.value = 0.35;
      if (kind === "hit") noise(0.12, 1800);
      else if (kind === "heavy") noise(0.22, 700);
      else if (kind === "block") noise(0.08, 4000);
      else if (kind === "ko") noise(0.6, 300);
      else { const o = actx.createOscillator(); o.frequency.value = kind === "win" ? 660 : 220; g.gain.setValueAtTime(0.15, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4); o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.4); }
    } catch (e) { /* silent */ }
  }
  Y.apps.shadow = { render: open };
})();
