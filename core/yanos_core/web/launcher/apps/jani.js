// Jani in the Magic Forest — a puzzle adventure in voxel 2.5D. Every night Jani follows the firefly Spark into a dream:
// gather every yummy on the level and the door to the next dream opens. Four worlds of six levels: the magic forest
// (boxes make bridges in water), the frosted forest (ice — you slide until something stops you), the starlight castle
// (plates switch the gates, spikes rise in turn) and heaven's shore (wind arrows, magic rings). Enemies walk their
// rounds; the magic hat lets Jani chase them away for a few seconds.
// Everything is drawn by code (boxes on a canvas), the levels are our own. Each level is checked by a solver in the
// tests (tests/jani_rules.py follows the same rules). Saves: docs jani/state ("progress"); results go to the Games board.
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const db = Y.docs("jani", "state");
  const LEVELS = /*LEVELS*/[
    {"t":90,"map":["#########","#J..o...#","#.##.##.#","#o#...#o#","#...#...#","#o#...#.#","#.##.##.#","#...o..D#","#########"],"enemies":[]},
    {"t":100,"map":["##########","#J.o.~~..#","#.##.~~.o#","#..o.....#","#~~.R.##o#","#o~...#D.#","#....R..##","##########"],"enemies":[{"k":"fox","r":3,"c":4,"p":"RRRRLLLL"}]},
    {"t":100,"map":["##########","#J...~..o#","#.B..~.#.#","#....~...#","#.B..~.#.#","#o...~..D#","##########"],"enemies":[]},
    {"t":120,"map":["###########","#J..~..#..#","#.B.~.B~.o#","#...~..~..#","#o..~..~.D#","#..R~o.~..#","###########"],"enemies":[{"k":"fox","r":3,"c":5,"p":"DDUU"}]},
    {"t":120,"map":["###########","#J.......o#","#.###.###.#","#.#o...o#.#","#...#H#...#","#.#o...o#.#","#.###.###.#","#o...D...o#","###########"],"enemies":[{"k":"fox","r":3,"c":3,"p":"RRRRLLLL"},{"k":"fox","r":5,"c":7,"p":"LLLLRRRR"}]},
    {"t":150,"map":["###########","#J..B..~.o#","#.#.##.~.##","#.#o.B.~..#","#...##.~#.#","#o#..B.~..#","#.##.#.##.#","#o...#..D.#","###########"],"enemies":[{"k":"fox","r":4,"c":6,"p":"UUUDDD"},{"k":"fox","r":5,"c":3,"p":"RL"}]},
    {"t":90,"map":["#########","#J.iiio.#","#.#iiii##","#..iiii.#","#o#iiii.#","#..ii#i.#","##.....D#","#########"],"enemies":[]},
    {"t":110,"map":["##########","#J..iiiio#","#.##iiii.#","#..iiRii.#","#o.iiiii.#","#.#iiiRi.#","#o.iiiiiD#","##########"],"enemies":[{"k":"snow","r":2,"c":8,"p":"DDDUUU"}]},
    {"t":130,"map":["###########","#J.......o#","#.iiiiiii.#","#.iRiiiii.#","#.iiiiiRi.#","#.iiioiii.#","#.iRiiiii.#","#.iiiiiii.#","#D.......o#","###########"],"enemies":[{"k":"snow","r":8,"c":2,"p":"RRRRRRLLLLLL"}]},
    {"t":130,"map":["###########","#J.#iiii.o#","#.B#i##i..#","#..~iiiii.#","#.B~i#R#i.#","#o.~iiiiiD#","###########"],"enemies":[{"k":"snow","r":2,"c":9,"p":"DDUU"}]},
    {"t":140,"map":["###########","#J.i..iio.#","#.#i#i#i#.#","#.iiiiiii.#","#.#i#i#i#.#","#oiiiiiiio#","#.#i#i#i#.#","#..iiiii..#","#o#i#D#i#o#","###########"],"enemies":[{"k":"snow","r":3,"c":2,"p":"RRRRRRLLLLLL"},{"k":"snow","r":7,"c":8,"p":"LLLLLLRRRRRR"}]},
    {"t":160,"map":["############","#J..iiii#..#","#.B.iRii#.o#","#...iiii~..#","###.iiii~###","#o..iiHi~.o#","#.B.iiii~..#","#o..iiii#.D#","############"],"enemies":[{"k":"snow","r":1,"c":9,"p":"DDUU"}]},
    {"t":110,"map":["##########","#J..#...o#","#.K.G.##.#","#...#..#.#","###G####.#","#o..#....#","#..K#.D#o#","##########"],"enemies":[]},
    {"t":110,"map":["###########","#J.A.a.A.o#","#.#######.#","#.aAaAaAa.#","#.#######.#","#o.A.a.A.D#","###########"],"enemies":[]},
    {"t":130,"map":["###########","#J...#...o#","#.##.G.##.#","#.#o.#.o#.#","#.#..K..#.#","#.##.#.##.#","#o...g...D#","###########"],"enemies":[{"k":"knight","r":3,"c":4,"p":"DDUU"},{"k":"knight","r":3,"c":6,"p":"DDUU"}]},
    {"t":140,"map":["###########","#J..B..G.o#","#.###.##..#","#.K.A...#.#","#.#.#.B.#.#","#o..a...#D#","###########"],"enemies":[{"k":"knight","r":3,"c":5,"p":"RRLL"}]},
    {"t":160,"map":["#############","#J.A..#..a.o#","#.###.#.###.#","#..K..G..K..#","###.#####.###","#o.a.B..A..o#","#.#.#.#.#.#.#","#o...A.D.a..#","#############"],"enemies":[{"k":"knight","r":5,"c":6,"p":"RRLL"},{"k":"knight","r":7,"c":1,"p":"RRRLLL"}]},
    {"t":180,"map":["#############","#J....#....o#","#.##A.G.A##.#","#.#o..#..o#.#","#.#.#K.K#.#.#","#...#.H.#...#","#.#.##.##.#.#","#o..a.D.a..o#","#############"],"enemies":[{"k":"knight","r":5,"c":1,"p":"UUUUDDDD"},{"k":"knight","r":5,"c":11,"p":"UUUUDDDD"}]},
    {"t":100,"map":["          "," J..>>>.o "," .     v  "," .  o..v  "," ......   "," .>>>>.D  ","          "],"enemies":[]},
    {"t":110,"map":["             "," J..T   T..o "," .  .   .  . "," o..o   .D.. ","             "],"enemies":[]},
    {"t":130,"map":["            "," J..>>>...o "," .....D   . "," o....o...v "," ^.....   v "," ^..<<<<... ","            "],"enemies":[{"k":"storm","r":3,"c":2,"p":"RRRLLL"}]},
    {"t":140,"map":["            "," J.T.>>>o.. "," ..     .v. "," o.......v  ","        .v. "," T.>>>..o.D ","            "],"enemies":[{"k":"storm","r":1,"c":8,"p":"RRLL"}]},
    {"t":150,"map":["             "," J...  ...o  "," .#.>>>.#.   "," ..o  H  o.  "," .#.<<<.#.   "," o...  ...D  ","             "],"enemies":[{"k":"storm","r":1,"c":7,"p":"RRLL"},{"k":"storm","r":5,"c":2,"p":"RRLL"}]},
    {"t":180,"map":["              "," J..>>>..T  o "," .##   ##.  . "," .o.   .o.  . "," .##   ##.... "," T..<<<..K..G "," .          . "," o....g.....D ","              "],"enemies":[{"k":"storm","r":7,"c":2,"p":"RRRLLL"},{"k":"storm","r":5,"c":10,"p":"RL"}]}
  ]/*END*/;
  const PER_WORLD = 6, HEARTS = 3, HAT_TIME = 8, WALK = 0.17, SLIDE = 0.09;
  const DIRS = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };
  const ARROW = { ">": [0, 1], "<": [0, -1], "^": [-1, 0], "v": [1, 0] };
  const ENEMY_WALK = ".oiJ*Aa=";
  const BOX_ON = ".Ji=";
  const FLOOR_ONLY = ".~ =i><^vKT";
  const SPEED = { fox: 2.3, snow: 1.6, knight: 1.9, storm: 2.1 };
  const WORLDS = [
    { sky: ["#ffd8b0", "#ffc2d4"], floor: ["#93d273", "#86c766"], side: "#7a5a3a", wall: "tree", water: "#5bbcf0", fx: "petal" },
    { sky: ["#d6ecff", "#f6fbff"], floor: ["#f4f8fc", "#e9f1f8"], side: "#a3b7cc", wall: "pine", water: "#3f97d6", fx: "snow" },
    { sky: ["#2e2350", "#6d4a93"], floor: ["#bdb6cc", "#b0a8c1"], side: "#6c6485", wall: "stone", water: "#4a6fd1", fx: "stars" },
    { sky: ["#74c3ff", "#e2f4ff"], floor: ["#ffffff", "#f1f7ff"], side: "#c9def3", wall: "cloud", water: "#9fd8ff", fx: "clouds" },
  ];

  let root = null, cv = null, ctx = null, raf = 0, last = 0, W = 0, H = 0, dpr = 1;
  let hw = 20, hh = 10, V = 20, ox = 0, oy = 0;
  let progress = { reached: 1, stars: {}, best: {}, seen: {}, mute: false };
  let G = null;                      // the level being played
  let held = null, paused = false, actx = null;

  // ---------- colours ----------
  const shadeCache = new Map();
  function shade(hex, k) {
    const key = hex + k;
    let v = shadeCache.get(key);
    if (v) return v;
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = (x) => Math.round(k >= 0 ? x + (255 - x) * k : x * (1 + k));
    v = `rgb(${f(r)},${f(g)},${f(b)})`;
    shadeCache.set(key, v);
    return v;
  }

  // ---------- voxel drawing ----------
  const P = (x, y, z) => [ox + (x - y) * hw, oy + (x + y) * hh - z * V];
  function poly(pts, fill) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  /** A box from (x, y, z) of size (sx, sy, sz) in tile units: the top, the face toward +y and the face toward +x. */
  function box(x, y, z, sx, sy, sz, col, f) {
    const zt = z + sz;
    poly([P(x, y + sy, zt), P(x + sx, y + sy, zt), P(x + sx, y + sy, z), P(x, y + sy, z)], f?.l || shade(col, -0.1));
    poly([P(x + sx, y, zt), P(x + sx, y + sy, zt), P(x + sx, y + sy, z), P(x + sx, y, z)], f?.r || shade(col, -0.24));
    poly([P(x, y, zt), P(x + sx, y, zt), P(x + sx, y + sy, zt), P(x, y + sy, zt)], f?.t || shade(col, 0.1));
  }
  /** A box by its centre on the ground plane. */
  const cbox = (cx, cy, z, sx, sy, sz, col, f) => box(cx - sx / 2, cy - sy / 2, z, sx, sy, sz, col, f);
  /** Several boxes of one model, the far ones first. part: [dx, dy, z, sx, sy, sz, colour, faces?] */
  function model(cx, cy, z0, parts, k = 1) {
    parts.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]) || a[2] - b[2]);
    for (const p of parts) cbox(cx + p[0] * k, cy + p[1] * k, z0 + p[2] * k, p[3] * k, p[4] * k, p[5] * k, p[6], p[7]);
  }
  const K = 1.35;                                      // creatures are drawn bigger than the world, to read well
  function shadow(cx, cy, r, a = 0.18) {
    const [x, y] = P(cx, cy, 0);
    ctx.fillStyle = `rgba(20,20,40,${a})`;
    ctx.beginPath(); ctx.ellipse(x, y, r * hw * 1.4, r * hh * 1.4, 0, 0, Math.PI * 2); ctx.fill();
  }
  const hash = (r, c) => ((r * 73856093) ^ (c * 19349663)) >>> 0;

  // ---------- the level ----------
  function load(n) {
    const L = LEVELS[n - 1];
    const w = Math.max(...L.map.map((r) => r.length));
    const grid = L.map.map((r) => r.padEnd(w, " ").split(""));
    const g = { n, world: Math.floor((n - 1) / PER_WORLD), grid, h: grid.length, w, boxes: [], tps: [], left: 0, total: 0,
      gates: false, hearts: HEARTS, time: L.t, limit: L.t, score: 0, hat: 0, inv: 0, clock: 0, over: false, fx: [], texts: [], doorFlash: 0 };
    for (let r = 0; r < g.h; r++) for (let c = 0; c < w; c++) {
      const t = grid[r][c];
      if (t === "J") { g.start = [r, c]; grid[r][c] = "."; }
      if (t === "B") { g.boxes.push({ r, c, fr: r, fc: c, t: 1, sink: false }); grid[r][c] = "."; }
      if (t === "o") g.left++;
      if (t === "T") g.tps.push([r, c]);
    }
    g.total = g.left;
    g.jan = { r: g.start[0], c: g.start[1], fr: g.start[0], fc: g.start[1], t: 1, dur: WALK, dir: [1, 0], ph: 0, tele: false, bump: 0 };
    g.enemies = (L.enemies || []).map((e) => ({ k: e.k, r: e.r, c: e.c, fr: e.r, fc: e.c, t: 1, p: e.p, i: 0, dir: [0, 1], alive: true, ph: Math.random() * 6 }));
    return g;
  }
  const tile = (r, c) => (G && r >= 0 && r < G.h && c >= 0 && c < G.w ? G.grid[r][c] : " ");
  const boxAt = (r, c) => G.boxes.find((b) => !b.sink && b.r === r && b.c === c);
  function free(r, c) {                          // may Jani step here (boxes are checked on their own)?
    const t = tile(r, c);
    if ("#R~ ".includes(t) || boxAt(r, c)) return false;
    if (t === "G") return G.gates;
    if (t === "g") return !G.gates;
    if (t === "D") return G.left === 0;
    return true;
  }
  const pos = (e) => { const k = ease(Math.min(1, e.t)); return [e.fc + (e.c - e.fc) * k + 0.5, e.fr + (e.r - e.fr) * k + 0.5]; };
  const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  /** Jani tries a step (a push when a box is in the way). */
  function step(d, slide) {
    const j = G.jan;
    if (G.over || j.t < 1) return false;
    const [dr, dc] = d, r = j.r + dr, c = j.c + dc;
    j.dir = d;
    const b = boxAt(r, c);
    if (b) {
      if (slide) return false;
      const br = r + dr, bc = c + dc, bt = tile(br, bc);
      if (boxAt(br, bc) || !(BOX_ON.includes(bt) || bt === "~") || G.enemies.some((e) => e.alive && e.r === br && e.c === bc)) { j.bump = 1; return false; }
      Object.assign(b, { fr: b.r, fc: b.c, r: br, c: bc, t: 0, sink: false, toWater: bt === "~" });
      sound("push");
    } else if (!free(r, c)) { if (!slide) j.bump = 1; return false; }
    Object.assign(j, { fr: j.r, fc: j.c, r, c, t: 0, dur: slide ? SLIDE : WALK, tele: false, slide: !!slide });
    return true;
  }
  /** Jani has come to a cell: yummies, the door, plates, rings, wind and ice. */
  function arrive() {
    const j = G.jan, t = tile(j.r, j.c);
    if (t === "D") return win();
    if (t === "o") {
      G.grid[j.r][j.c] = "."; G.left--; G.score += 100; burst(j.c + 0.5, j.r + 0.5, "#ffd34d", 10); float(j, "+100");
      sound(G.left ? "pick" : "door");
      if (!G.left) { G.doorFlash = 1.2; Y.snackbar(T("jani.door_open")); }
    }
    if (t === "*") { G.grid[j.r][j.c] = "."; G.score += 500; G.time += 10; burst(j.c + 0.5, j.r + 0.5, "#fff08a", 16); float(j, "+500"); sound("star"); }
    if (t === "H") { G.grid[j.r][j.c] = "."; G.hat = HAT_TIME; burst(j.c + 0.5, j.r + 0.5, "#b48cff", 16); sound("magic"); }
    if (t === "K") { G.gates = !G.gates; sound("plate"); }
    if (t === "T" && !j.tele && G.tps.length === 2) {
      const [a, b] = G.tps, to = a[0] === j.r && a[1] === j.c ? b : a;
      burst(j.c + 0.5, j.r + 0.5, "#c59bff", 14);
      Object.assign(j, { r: to[0], c: to[1], fr: to[0], fc: to[1], t: 1, tele: true });
      burst(j.c + 0.5, j.r + 0.5, "#c59bff", 14); sound("tele");
      return;
    }
    if (ARROW[t]) { if (step(ARROW[t], true)) return; }
    else if (t === "i") { if (step(j.dir, true)) return; }
    j.slide = false;
    if (held) step(DIRS[held]);
  }

  function hurt() {
    if (G.inv > 0 || G.over) return;
    G.hearts--; G.inv = 1.8;
    const j = G.jan;
    burst(pos(j)[0], pos(j)[1], "#ffffff", 18); sound("hurt"); Y.haptic?.("error");
    if (G.hearts <= 0) return lose("hearts");
    if (!boxAt(G.start[0], G.start[1])) Object.assign(j, { r: G.start[0], c: G.start[1], fr: G.start[0], fc: G.start[1], t: 1, slide: false });
  }

  // ---------- one frame ----------
  function update(dt) {
    if (!G || paused) return;
    if (!G.over) play1(dt);
    for (const p of G.fx) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= 3 * dt; p.life -= dt; }
    G.fx = G.fx.filter((p) => p.life > 0);
    for (const t of G.texts) { t.z += dt * 0.8; t.life -= dt; }
    G.texts = G.texts.filter((t) => t.life > 0);
    hud();
  }
  function play1(dt) {
    G.clock += dt; G.time -= dt; G.inv = Math.max(0, G.inv - dt); G.hat = Math.max(0, G.hat - dt); G.doorFlash = Math.max(0, G.doorFlash - dt);
    if (G.time <= 0) { G.time = 0; return lose("time"); }
    for (const b of G.boxes) if (b.t < 1) {                 // boxes first: a box that sinks makes the bridge Jani may slide onto now
      b.t = Math.min(1, b.t + dt / WALK);
      if (b.t >= 1 && b.toWater) { b.sink = true; b.toWater = false; G.grid[b.r][b.c] = "="; burst(b.c + 0.5, b.r + 0.5, "#cfeeff", 12); sound("splash"); }
    }
    const j = G.jan;
    if (j.t < 1) {
      j.t = Math.min(1, j.t + dt / j.dur); j.ph += dt * 14;
      if (j.t >= 1) arrive();
    } else if (held) step(DIRS[held]);
    j.bump = Math.max(0, j.bump - dt * 5);
    for (const e of G.enemies) {
      if (!e.alive) continue;
      e.ph += dt * 10;
      if (e.t < 1) { e.t = Math.min(1, e.t + dt * SPEED[e.k]); continue; }
      const d = DIRS[e.p[e.i]], r = e.r + d[0], c = e.c + d[1], t = tile(r, c);
      const blocked = !ENEMY_WALK.includes(t) || boxAt(r, c) || G.enemies.some((o) => o !== e && o.alive && o.r === r && o.c === c);
      if (blocked) continue;
      Object.assign(e, { fr: e.r, fc: e.c, r, c, t: 0, dir: d });
      e.i = (e.i + 1) % e.p.length;
    }
    // spikes and enemies
    const [jx, jy] = pos(j), cell = [Math.floor(jy), Math.floor(jx)], st = tile(cell[0], cell[1]);
    if ((st === "A" && spikesUp(0)) || (st === "a" && spikesUp(1))) hurt();
    for (const e of G.enemies) {
      if (!e.alive) continue;
      const [ex, ey] = pos(e);
      if (Math.abs(ex - jx) + Math.abs(ey - jy) < 0.62) {
        if (G.hat > 0) { e.alive = false; G.score += 250; burst(ex, ey, "#ffffff", 20); float({ c: ex - 0.5, r: ey - 0.5 }, "+250"); sound("poof"); }
        else hurt();
      }
    }
  }
  const spikesUp = (k) => Math.floor(G.clock / 1.3) % 2 === k;
  function burst(x, y, col, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 1.4;
      G.fx.push({ x, y, z: 0.4, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 1 + Math.random() * 1.5, life: 0.5 + Math.random() * 0.4, col });
    }
  }
  const float = (at, text) => G.texts.push({ x: at.c + 0.5, y: at.r + 0.5, z: 0.9, text, life: 0.9 });

  // ---------- drawing ----------
  function fit() {
    const box = root.querySelector(".jn-stage");
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = box.clientWidth; H = box.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    if (!G) return;
    const n = G.w + G.h;
    hw = Math.min((W - 16) / n, (H - 20) / (n / 2 + 1.7)); hh = hw / 2; V = hw * 1.05;
    ox = W / 2 - (G.w - G.h) / 2 * hw;
    oy = (H - n * hh) / 2 + 0.75 * V;
  }
  function drawBack(world) {
    const wd = WORLDS[world];
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, wd.sky[0]); g.addColorStop(1, wd.sky[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const t = G ? G.clock : performance.now() / 1000;
    ctx.save();
    for (let i = 0; i < 26; i++) {
      const s = (i * 97) % 100 / 100, x = ((s * W * 1.7 + t * (8 + i % 5 * 3)) % (W + 40)) - 20;
      const y = (((i * 53) % 100) / 100 * H + (wd.fx === "snow" ? t * 18 * (1 + i % 3) : 0)) % H;
      if (wd.fx === "stars") { ctx.fillStyle = `rgba(255,255,230,${0.35 + 0.35 * Math.sin(t * 2 + i)})`; ctx.fillRect((s * W * 3) % W, (i * 37) % (H * 0.7), 2, 2); }
      else if (wd.fx === "snow") { ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(x, y, 1.5 + i % 3, 0, 7); ctx.fill(); }
      else if (wd.fx === "petal") { ctx.fillStyle = "rgba(255,150,190,.55)"; ctx.fillRect(x, (y + t * 12) % H, 4, 3); }
      else if (i < 7) { ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.beginPath(); ctx.ellipse(x * 1.1 % W, 30 + (i * 71) % (H * 0.8), 40 + i * 6, 14 + i, 0, 0, 7); ctx.fill(); }
    }
    if (wd.fx === "stars") { ctx.fillStyle = "#fff6c8"; ctx.beginPath(); ctx.arc(W - 50, 50, 22, 0, 7); ctx.fill(); ctx.fillStyle = wd.sky[0]; ctx.beginPath(); ctx.arc(W - 41, 44, 19, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  function drawFloor(r, c, t, wd) {
    const x = c, y = r, alt = (r + c) % 2, top = wd.floor[alt];
    if (t === " ") return;
    if (t === "~") {
      box(x, y, -0.45, 1, 1, 0.28, wd.water, { t: shade(wd.water, 0.05 + 0.04 * Math.sin(G.clock * 2 + r + c)), l: shade(wd.water, -0.2), r: shade(wd.water, -0.32) });
      const [a, b] = P(x + 0.3, y + 0.5, -0.17); ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1.2;
      const k = Math.sin(G.clock * 2.4 + c * 1.7 + r) * hw * 0.15;
      ctx.beginPath(); ctx.moveTo(a - hw * 0.25 + k, b); ctx.lineTo(a + hw * 0.25 + k, b); ctx.stroke();
      return;
    }
    if (t === "=") { box(x, y, -0.45, 1, 1, 0.28, wd.water); box(x + 0.08, y + 0.08, -0.2, 0.84, 0.84, 0.16, "#b98a55"); return; }
    let col = top;
    if (t === "i") col = alt ? "#c9ecff" : "#bfe7ff";
    if (ARROW[t]) col = wd.wall === "cloud" ? "#8fc8f2" : shade(top, -0.1);
    if (t === "A" || t === "a") col = shade(top, -0.12);
    box(x, y, -0.35, 1, 1, 0.35, col, { l: shade(wd.side, 0), r: shade(wd.side, -0.18), t: col });
    if (t === "i") {                                     // a glint on the ice
      ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.5;
      const [a1, b1] = P(x + 0.25, y + 0.55, 0), [a2, b2] = P(x + 0.55, y + 0.25, 0);
      ctx.beginPath(); ctx.moveTo(a1, b1); ctx.lineTo(a2, b2); ctx.stroke();
    }
    if (ARROW[t]) {                                      // wind: a chevron that moves along
      const [dr, dc] = ARROW[t], k = (G.clock * 1.6) % 1 - 0.5;
      const cx = x + 0.5 + dc * k * 0.4, cy = y + 0.5 + dr * k * 0.4;
      const tip = [cx + dc * 0.25, cy + dr * 0.25], s1 = [cx - dc * 0.05 - dr * 0.25, cy - dr * 0.05 + dc * 0.25], s2 = [cx - dc * 0.05 + dr * 0.25, cy - dr * 0.05 - dc * 0.25];
      poly([P(s1[0], s1[1], 0.01), P(tip[0], tip[1], 0.01), P(s2[0], s2[1], 0.01), P(cx, cy, 0.01)], "rgba(255,255,255,.95)");
    }
    if (t === "K") cbox(x + 0.5, y + 0.5, 0, 0.5, 0.5, G.gates ? 0.03 : 0.07, G.gates ? "#b23a48" : "#e2505f");
    if (t === "T") {
      const [a, b] = P(x + 0.5, y + 0.5, 0.02), pulse = 1 + 0.08 * Math.sin(G.clock * 4);
      ctx.strokeStyle = "#9b6bff"; ctx.lineWidth = Math.max(2, hw * 0.12);
      ctx.beginPath(); ctx.ellipse(a, b, hw * 0.62 * pulse, hh * 0.62 * pulse, 0, 0, 7); ctx.stroke();
      ctx.strokeStyle = "rgba(220,200,255,.8)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(a, b, hw * 0.4 * pulse, hh * 0.4 * pulse, 0, 0, 7); ctx.stroke();
    }
  }

  /** Walls, things and creatures, each by its depth (x + y of its centre). */
  function drawThing(r, c, t, wd) {
    const x = c + 0.5, y = r + 0.5, hs = hash(r, c);
    if (t === "#") {
      if (wd.wall === "tree") {
        shadow(x, y, 0.38);
        model(x, y, 0, [[0, 0, 0, 0.2, 0.2, 0.3, "#8a5a33"], [0, 0, 0.26, 0.84, 0.84, 0.3, hs % 3 ? "#4fae5a" : "#ff9fc4"], [0, 0, 0.56, 0.5, 0.5, 0.18, hs % 3 ? "#5cbf66" : "#ffb3d1"]]);
      } else if (wd.wall === "pine") {
        model(x, y, 0, [[0, 0, 0, 0.2, 0.2, 0.16, "#7a5236"], [0, 0, 0.14, 0.82, 0.82, 0.22, "#2f7d5a"], [0, 0, 0.36, 0.58, 0.58, 0.2, "#368a63"], [0, 0, 0.56, 0.34, 0.34, 0.16, "#3e9670"], [0, 0, 0.72, 0.18, 0.18, 0.08, "#ffffff"]]);
      } else if (wd.wall === "stone") {
        box(c, r, 0, 1, 1, 0.62, hs % 4 ? "#7a7196" : "#71688d");
        for (const [a, b] of [[0.05, 0.05], [0.6, 0.6]]) box(c + a, r + b, 0.62, 0.35, 0.35, 0.14, "#9a92b1");
      } else {
        model(x, y, 0, [[0, 0, 0, 0.9, 0.9, 0.4, "#ffffff"], [-0.1, -0.05, 0.4, 0.6, 0.6, 0.2, "#f6faff"], [0.12, 0.1, 0.36, 0.5, 0.5, 0.16, "#ffffff"]]);
      }
      return;
    }
    if (t === "R") { shadow(x, y, 0.36); model(x, y, 0, [[0, 0, 0, 0.72, 0.68, 0.36, "#9aa3ad"], [-0.08, -0.06, 0.36, 0.42, 0.42, 0.2, "#aab3bd"]]); return; }
    const bob = Math.sin(G.clock * 3 + hs % 7) * 0.05;
    if (t === "o") { shadow(x, y, 0.2); yummy(x, y, 0.18 + bob, (hs >> 3) % 5); return; }
    if (t === "*") { shadow(x, y, 0.16); model(x, y, 0.25 + bob, [[0, 0, 0, 0.2, 0.2, 0.2, "#ffd84a"], [0.17, 0, 0.05, 0.14, 0.1, 0.1, "#ffe16a"], [-0.17, 0, 0.05, 0.14, 0.1, 0.1, "#ffe16a"], [0, 0.17, 0.05, 0.1, 0.14, 0.1, "#ffe16a"], [0, -0.17, 0.05, 0.1, 0.14, 0.1, "#ffe16a"], [0, 0, 0.2, 0.1, 0.1, 0.12, "#ffe16a"]]); return; }
    if (t === "H") { shadow(x, y, 0.2); hat(x, y, 0.15 + bob); return; }
    if (t === "D") return door(c, r);
    if (t === "G" || t === "g") {
      const shut = t === "G" ? !G.gates : G.gates, hgt = shut ? 0.85 : 0.08;
      for (const k of [0.2, 0.5, 0.8]) cbox(c + k, y, 0, 0.08, 0.08, hgt, "#d4ae4a");
      cbox(x, y, hgt, 0.84, 0.1, 0.06, "#c09a3a");
      return;
    }
    if (t === "A" || t === "a") {
      const up = spikesUp(t === "A" ? 0 : 1), soon = !up && (G.clock / 1.3) % 1 > 0.7;
      for (const [a, b] of [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]]) cbox(c + a, r + b, 0, 0.08, 0.08, up ? 0.32 : soon ? 0.08 : 0.02, "#e6e9f0");
    }
  }
  function yummy(x, y, z, k) {
    const m = (parts) => model(x, y, z, parts, 1.3);
    if (k === 0) m([[0, 0, 0, 0.26, 0.26, 0.24, "#e9433f"], [0, 0, 0.24, 0.04, 0.04, 0.08, "#6b4226"], [0.06, 0, 0.27, 0.1, 0.05, 0.04, "#4caf50"]]);
    else if (k === 1) m([[0, 0, 0, 0.24, 0.24, 0.12, "#f2b65a"], [0, 0, 0.12, 0.28, 0.28, 0.1, "#ff9ec8"], [0, 0, 0.22, 0.08, 0.08, 0.08, "#e0283a"]]);
    else if (k === 2) m([[0, 0, 0.06, 0.26, 0.14, 0.14, "#ff6fb1"], [0.19, 0, 0.08, 0.1, 0.1, 0.1, "#ffd1e6"], [-0.19, 0, 0.08, 0.1, 0.1, 0.1, "#ffd1e6"]]);
    else if (k === 3) m([[0, 0, 0, 0.08, 0.08, 0.1, "#d9a35b"], [0, 0, 0.1, 0.14, 0.14, 0.1, "#e2ae66"], [0, 0, 0.2, 0.24, 0.24, 0.2, "#8fd3ff"]]);
    else m([[-0.07, -0.05, 0, 0.13, 0.13, 0.13, "#6a5cff"], [0.08, -0.03, 0, 0.13, 0.13, 0.13, "#7d6cff"], [0, 0.08, 0.1, 0.13, 0.13, 0.13, "#5b4ce0"]]);
  }
  function hat(x, y, z) {
    model(x, y, z, [[0, 0, 0, 0.4, 0.4, 0.05, "#5b3fb5"], [0, 0, 0.05, 0.26, 0.26, 0.1, "#6a4cd0"], [0, 0, 0.15, 0.27, 0.27, 0.04, "#ffd34d"], [0, 0, 0.19, 0.18, 0.18, 0.12, "#6a4cd0"], [0.02, 0.02, 0.31, 0.1, 0.1, 0.1, "#7a5ce0"]]);
  }
  function door(c, r) {
    const open = G.left === 0, glow = open ? 0.75 + 0.25 * Math.sin(G.clock * 5) : 0;
    box(c + 0.1, r + 0.1, 0, 0.8, 0.8, 0.06, "#cbbfa7");
    box(c + 0.12, r + 0.42, 0.06, 0.16, 0.16, 0.95, "#a68bd8");
    box(c + 0.72, r + 0.42, 0.06, 0.16, 0.16, 0.95, "#a68bd8");
    box(c + 0.28, r + 0.46, 0.06, 0.44, 0.08, 0.8, open ? shade("#ffe27a", glow * 0.4) : "#5d3a96", open ? { l: shade("#ffe27a", glow * 0.5) } : null);
    box(c + 0.08, r + 0.4, 1.0, 0.84, 0.2, 0.14, "#b79be6");
    if (open && Math.random() < 0.3) G.fx.push({ x: c + 0.3 + Math.random() * 0.4, y: r + 0.5, z: 0.2 + Math.random() * 0.6, vx: 0, vy: 0, vz: 0.6, life: 0.6, col: "#fff2a8" });
  }
  function janModel(x, y, z, j, moving) {
    const [fy, fx] = j.dir;                              // facing: x along the columns, y along the rows
    const side = [fy === 0 ? 0 : 1, fy === 0 ? 1 : 0];
    const sw = moving ? Math.sin(j.ph) * 0.07 : 0, lift = moving ? Math.abs(Math.sin(j.ph)) * 0.04 : 0;
    const W2 = (a, b) => (fy === 0 ? [b, a] : [a, b]);    // a part's width / depth turned with the facing
    const tunic = G.hat > 0 ? "#6a4cd0" : "#3aa36a", away = fx < 0 || fy < 0, skin = "#f6cba3", hair = "#7a4a24";
    const fwd = (k) => [fx * k, fy * k], sd = (k) => [side[0] * k, side[1] * k];
    const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
    const parts = [
      [...add(sd(0.07), fwd(sw)), Math.max(0, sw) * 0.3, ...W2(0.1, 0.1), 0.18, "#30508f"],
      [...add(sd(-0.07), fwd(-sw)), Math.max(0, -sw) * 0.3, ...W2(0.1, 0.1), 0.18, "#30508f"],
      [0, 0, 0.17, ...W2(0.3, 0.2), 0.24, tunic],
      [0, 0, 0.17, ...W2(0.32, 0.22), 0.04, "#7b4b25"],
      [...add(sd(0.2), fwd(-sw)), 0.2, ...W2(0.08, 0.08), 0.2, shade(tunic, -0.1)],
      [...add(sd(-0.2), fwd(sw)), 0.2, ...W2(0.08, 0.08), 0.2, shade(tunic, -0.1)],
      [0, 0, 0.41, 0.3, 0.3, 0.28, skin, away ? { l: fy < 0 ? hair : shade(skin, -0.1), r: fx < 0 ? hair : shade(skin, -0.24) } : null],
      [0, 0, 0.69, 0.33, 0.33, 0.07, hair],
      [...fwd(-0.12), 0.5, ...W2(0.33, 0.1), 0.2, hair],
    ];
    if (!away) parts.push([...add(fwd(0.151), sd(0.07)), 0.52, ...W2(0.05, 0.02), 0.06, "#2b2b3a"], [...add(fwd(0.151), sd(-0.07)), 0.52, ...W2(0.05, 0.02), 0.06, "#2b2b3a"]);
    model(x, y, z + lift, parts, K);
    if (G.hat > 0) hat(x, y, z + lift + 0.74 * K);
  }
  function enemyModel(e, x, y) {
    const [fy, fx] = e.dir, fwd = (k) => [fx * k, fy * k], W2 = (a, b) => (fy === 0 ? [a, b] : [b, a]);
    const bob = Math.abs(Math.sin(e.ph)) * 0.04, side = fy === 0 ? [0, 1] : [1, 0];
    const eye = (k) => [fx * 0.12 + side[0] * k, fy * 0.12 + side[1] * k];
    if (e.k === "fox") {
      model(x, y, bob, [[...fwd(-0.05), 0.08, ...W2(0.34, 0.2), 0.17, "#f08a2c"], [...fwd(0.16), 0.16, 0.22, 0.22, 0.2, "#f39a3c"], [...fwd(0.29), 0.17, ...W2(0.08, 0.1), 0.08, "#fff2e2"],
        [...fwd(-0.27), 0.18, ...W2(0.14, 0.08), 0.08, "#fff2e2"], [...fwd(0.16).map((v, i) => v + side[i] * 0.07), 0.36, 0.06, 0.06, 0.08, "#c95f12"], [...fwd(0.16).map((v, i) => v - side[i] * 0.07), 0.36, 0.06, 0.06, 0.08, "#c95f12"],
        [...fwd(0.1), 0, 0.07, 0.07, 0.1, "#5b3415"], [...fwd(-0.15), 0, 0.07, 0.07, 0.1, "#5b3415"]], K);
      if (fx > 0 || fy > 0) model(x, y, bob, [[...eye(0.06).map((v, i) => v + [fx, fy][i] * 0.16), 0.27, 0.04, 0.04, 0.05, "#222"], [...eye(-0.06).map((v, i) => v + [fx, fy][i] * 0.16), 0.27, 0.04, 0.04, 0.05, "#222"]], K);
    } else if (e.k === "snow") {
      model(x, y, bob * 0.5, [[0, 0, 0, 0.36, 0.36, 0.3, "#ffffff"], [0, 0, 0.3, 0.28, 0.28, 0.24, "#f7fbff"], [0, 0, 0.54, 0.22, 0.22, 0.2, "#ffffff"], [0, 0, 0.74, 0.16, 0.16, 0.12, "#33363f"], [...fwd(0.14), 0.62, 0.06, 0.06, 0.05, "#ff8a1f"]], K);
      if (fx > 0 || fy > 0) model(x, y, bob * 0.5, [[...eye(0.05).map((v, i) => v - [fx, fy][i] * 0.01), 0.67, 0.035, 0.035, 0.04, "#222"], [...eye(-0.05).map((v, i) => v - [fx, fy][i] * 0.01), 0.67, 0.035, 0.035, 0.04, "#222"]], K);
    } else if (e.k === "knight") {
      const sw = Math.sin(e.ph) * 0.05;
      model(x, y, bob, [[...fwd(sw).map((v, i) => v + side[i] * 0.07), 0, 0.1, 0.1, 0.18, "#7d8796"], [...fwd(-sw).map((v, i) => v - side[i] * 0.07), 0, 0.1, 0.1, 0.18, "#7d8796"],
        [0, 0, 0.17, ...W2(0.22, 0.3), 0.26, "#aab3c2"], [0, 0, 0.43, 0.26, 0.26, 0.24, "#c3cad6"], [0, 0, 0.67, 0.06, 0.16, 0.12, "#d23c4b"],
        [side[0] * 0.22, side[1] * 0.22, 0.05, 0.04, 0.04, 0.78, "#8a5a33"], [side[0] * 0.22, side[1] * 0.22, 0.83, 0.07, 0.07, 0.1, "#dfe3ea"]], K);
      if (fx > 0 || fy > 0) model(x, y, bob, [[fx * 0.135, fy * 0.135, 0.53, ...(fy === 0 ? [0.02, 0.18] : [0.18, 0.02]), 0.04, "#2a2f3a"]], K);
    } else {
      const z = 0.5 + Math.sin(e.ph * 0.4) * 0.05;
      shadow(x, y, 0.36, 0.12);
      model(x, y, z, [[0, 0, 0, 0.46, 0.34, 0.16, "#727e93"], [0.06, 0.02, 0.14, 0.26, 0.24, 0.12, "#7f8ba0"], [-0.14, 0, 0.04, 0.2, 0.22, 0.12, "#6a7589"]], K);
      if (Math.sin(G.clock * 9 + e.ph) > 0.3) {
        const [a, b] = P(x, y, z), k = hw * 0.2;
        ctx.strokeStyle = "#ffe14d"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(a - k * 0.6, b + k * 1.2); ctx.lineTo(a + k * 0.3, b + k * 1.3); ctx.lineTo(a - k * 0.2, b + k * 2.4); ctx.stroke();
      }
      model(x, y, z, [[0.18 * (fx || 0.5), 0.18 * (fy || 0.5), 0.1, 0.05, 0.05, 0.05, "#ffffff"]], K);
    }
  }

  function draw() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBack(G ? G.world : 0);
    if (!G) return;
    const wd = WORLDS[G.world];
    for (let s = 0; s < G.w + G.h; s++) for (let r = 0; r < G.h; r++) { const c = s - r; if (c >= 0 && c < G.w) drawFloor(r, c, G.grid[r][c], wd); }
    const list = [];
    for (let r = 0; r < G.h; r++) for (let c = 0; c < G.w; c++) {
      const t = G.grid[r][c];
      if (!FLOOR_ONLY.includes(t)) list.push([r + c + 1, () => drawThing(r, c, t, wd)]);
    }
    for (const b of G.boxes) {
      if (b.sink) continue;
      const [x, y] = pos(b), sinkZ = b.toWater ? -0.25 * Math.max(0, b.t * 2 - 1) : 0;
      list.push([x + y, () => { shadow(x, y, 0.42, 0.14); box(x - 0.42, y - 0.42, sinkZ, 0.84, 0.84, 0.7, "#c08a4e"); box(x - 0.44, y - 0.44, sinkZ + 0.3, 0.88, 0.88, 0.08, "#9c6b38"); }]);
    }
    for (const e of G.enemies) if (e.alive) { const [x, y] = pos(e); list.push([x + y + 0.01, () => { if (e.k !== "storm") shadow(x, y, 0.3); enemyModel(e, x, y); }]); }
    const j = G.jan, [jx, jy] = pos(j);
    const blink = G.inv > 0 && Math.floor(G.clock * 12) % 2;
    if (!blink) list.push([jx + jy + 0.02, () => { shadow(jx, jy, 0.28); janModel(jx + j.dir[1] * j.bump * 0.06, jy + j.dir[0] * j.bump * 0.06, 0, j, j.t < 1 && !j.slide); }]);
    list.sort((a, b) => a[0] - b[0]);
    for (const [, f] of list) f();
    for (const p of G.fx) { const [a, b] = P(p.x, p.y, Math.max(0, p.z)); ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.col; ctx.fillRect(a - 2, b - 2, 4, 4); }
    ctx.globalAlpha = 1;
    ctx.font = `700 ${Math.max(12, hw * 0.55)}px system-ui, sans-serif`; ctx.textAlign = "center";
    for (const t of G.texts) { const [a, b] = P(t.x, t.y, t.z); ctx.globalAlpha = Math.min(1, t.life * 2); ctx.lineWidth = 3; ctx.strokeStyle = "rgba(40,30,60,.6)"; ctx.strokeText(t.text, a, b); ctx.fillStyle = "#fff"; ctx.fillText(t.text, a, b); }
    ctx.globalAlpha = 1;
    if (G.doorFlash > 0) { ctx.fillStyle = `rgba(255,240,170,${G.doorFlash * 0.25})`; ctx.fillRect(0, 0, W, H); }
  }
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
    if (document.hidden) return;
    update(dt); draw();
  }

  // ---------- sound ----------
  function sound(kind) {
    if (progress.mute) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const seq = { pick: [[880, 0.05], [1175, 0.06]], door: [[660, 0.08], [880, 0.08], [1320, 0.16]], star: [[988, 0.06], [1319, 0.06], [1568, 0.1]],
        magic: [[523, 0.06], [784, 0.06], [1046, 0.06], [1568, 0.12]], plate: [[220, 0.05], [330, 0.05]], tele: [[1200, 0.05], [600, 0.08]],
        push: [[150, 0.05]], splash: [[300, 0.05], [200, 0.08]], hurt: [[330, 0.08], [220, 0.15]], poof: [[700, 0.04], [500, 0.06]],
        win: [[523, 0.1], [659, 0.1], [784, 0.12], [1046, 0.25]], lose: [[392, 0.15], [330, 0.25]] }[kind] || [];
      let t0 = actx.currentTime;
      for (const [f, d] of seq) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = kind === "push" || kind === "splash" ? "triangle" : "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.05);
        o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + d + 0.06); t0 += d * 0.8;
      }
    } catch (e) { /* a silent device */ }
  }

  // ---------- the end of a level ----------
  const starsFor = (g) => g.hearts === HEARTS && g.time >= g.limit * 0.5 ? 3 : g.time >= g.limit * 0.25 ? 2 : 1;
  async function win() {
    G.over = true;
    const bonus = Math.floor(G.time) * 10, score = G.score + bonus, stars = starsFor(G), n = G.n;
    sound("win"); burst(G.jan.c + 0.5, G.jan.r + 0.5, "#ffe27a", 30);
    progress.stars[n] = Math.max(progress.stars[n] || 0, stars);
    progress.best[n] = Math.max(progress.best[n] || 0, score);
    progress.reached = Math.max(progress.reached, Math.min(LEVELS.length, n + 1));
    await db.put("progress", progress).catch(() => {});
    const total = Object.values(progress.best).reduce((s, x) => s + x, 0);
    Y.gameScore("jani", "main", total, progress.reached);
    await new Promise((r) => setTimeout(r, 700));
    const last = n === LEVELS.length;
    if (last) await story("jani.end");
    endSheet(true, { score, bonus, stars });
  }
  async function lose(why) {
    G.over = true; sound("lose");
    await new Promise((r) => setTimeout(r, 600));
    endSheet(false, { why });
  }
  async function endSheet(won, x) {
    const n = G.n, more = won && n < LEVELS.length;
    const v = await Y.sheet(`<div class="m3-end jn-end"><h3>${esc(T(won ? "jani.win" : "jani.lose"))}</h3>
      ${won ? `<div class="m3-stars-big">${[1, 2, 3].map((i) => `<span class="${i <= x.stars ? "on" : ""}">★</span>`).join("")}</div>
        <div class="big">${x.score}</div><p>${esc(T("jani.bonus", { n: x.bonus }))}</p>` : `<p>${esc(T(x.why === "time" ? "jani.lose_time" : "jani.lose_hearts"))}</p>`}
      <div class="buttons"><button class="btn flat" data-v="map">${esc(T("jani.map"))}</button>
        <button class="btn" data-v="${more ? "next" : "again"}">${esc(T(more ? "jani.next" : "jani.again"))}</button></div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { const k = e.target.closest("[data-v]"); if (k) close(k.dataset.v); }) });
    if (!root) return;
    if (v === "next") return play(n + 1);
    if (v === "again") return play(n);
    showMap();
  }
  function story(key) {
    return Y.sheet(`<div class="jn-story"><div class="jn-spark"></div><p>${esc(T(key))}</p>
      <div class="buttons"><button class="btn" data-v="1">${esc(T("jani.go"))}</button></div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { if (e.target.closest("[data-v]")) close(1); }) });
  }

  // ---------- screens ----------
  const icon = {
    heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.6 5c2 0 3.4 1.1 4.4 2.5C12 6.1 13.4 5 15.4 5 19 5 21 8.6 19.6 11.8 17.5 16.4 12 21 12 21z"/></svg>',
    yum: '<svg viewBox="0 0 24 24"><path d="M12 7c1.6-1.6 4.6-2 6.4.2 2.2 2.6.8 7.8-2.2 11-1.3 1.4-2.6 1.6-4.2.9-1.6.7-2.9.5-4.2-.9-3-3.2-4.4-8.4-2.2-11C7.4 5 10.4 5.4 12 7z"/><path d="M12 7c0-2 .8-3.4 2.4-4.2" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
    time: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  };
  function hud() {
    if (!root || !G) return;
    const el = root.querySelector(".jn-hud");
    if (!el) return;
    const s = Math.max(0, Math.ceil(G.time)), mm = Math.floor(s / 60), ss = String(s % 60).padStart(2, "0");
    const html = `<span class="jn-chip">${T("jani.level_short", { w: G.world + 1, n: (G.n - 1) % PER_WORLD + 1 })}</span>
      <span class="jn-chip hearts">${Array.from({ length: HEARTS }, (_, i) => `<i class="${i < G.hearts ? "on" : ""}">${icon.heart}</i>`).join("")}</span>
      <span class="jn-chip">${icon.yum}<b>${G.total - G.left}/${G.total}</b></span>
      <span class="jn-chip ${s <= 15 ? "warn" : ""}">${icon.time}<b>${mm}:${ss}</b></span>
      <span class="jn-chip score"><b>${G.score}</b></span>${G.hat > 0 ? `<span class="jn-chip hat">${Math.ceil(G.hat)}</span>` : ""}`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }
  async function play(n) {
    if (!root) return;
    paused = false; held = null;
    const world = Math.floor((n - 1) / PER_WORLD);
    if (!progress.seen[world]) {
      progress.seen[world] = 1; db.put("progress", progress).catch(() => {});
      await story(`jani.story${world}`);
      if (!root) return;
    }
    G = load(n);
    root.querySelector("[data-view]").innerHTML = `<div class="jn-hud"></div><div class="jn-stage"><canvas></canvas>
      ${n === 1 ? `<div class="jn-tip">${esc(T("jani.tip_move"))}</div>` : ""}${TIPS[n] ? `<div class="jn-tip">${esc(T(TIPS[n]))}</div>` : ""}</div>`;
    cv = root.querySelector("canvas"); ctx = cv.getContext("2d");
    root.querySelector("[data-back]").style.display = "";
    fit(); hud(); input();
    setTimeout(() => root?.querySelectorAll(".jn-tip").forEach((t) => t.classList.add("gone")), 6000);
  }
  const TIPS = { 3: "jani.tip_box", 5: "jani.tip_hat", 7: "jani.tip_ice", 13: "jani.tip_gate", 14: "jani.tip_spikes", 19: "jani.tip_wind", 20: "jani.tip_ring" };

  function showMap() {
    G = null; held = null;
    if (!root) return;
    root.querySelector("[data-back]").style.display = "none";
    const total = Object.values(progress.best).reduce((s, x) => s + x, 0);
    const starsAll = Object.values(progress.stars).reduce((s, x) => s + x, 0);
    root.querySelector("[data-view]").innerHTML = `<div class="jn-map"><div class="jn-total"><span>★ ${starsAll} / ${LEVELS.length * 3}</span><span>${esc(T("jani.total"))}: <b>${total}</b></span></div>
      ${WORLDS.map((wd, w) => `<section class="jn-world" style="--a:${wd.sky[0]};--b:${wd.sky[1]}"><h4>${esc(T(`jani.w${w}`))}</h4><div class="jn-nodes">
        ${Array.from({ length: PER_WORLD }, (_, i) => { const n = w * PER_WORLD + i + 1, open = n <= progress.reached, st = progress.stars[n] || 0;
          return `<button class="jn-node ${open ? "" : "locked"} ${n === progress.reached ? "cur" : ""}" data-lv="${n}"><b>${open ? i + 1 : Y.svg("lock")}</b>
            <span>${[1, 2, 3].map((k) => `<i class="${k <= st ? "on" : ""}">★</i>`).join("")}</span></button>`; }).join("")}</div></section>`).join("")}
      <p class="jn-how">${esc(T("jani.tip_move"))}</p></div>`;
    cv = root.querySelector("canvas"); ctx = null;
    root.querySelector(".jn-node.cur")?.scrollIntoView({ block: "center" });
  }

  // ---------- input: swipes (hold to keep walking), taps around Jani, keys ----------
  function dirFrom(dx, dy) {                    // the screen is turned 45°: up-right is up the rows, down-right is along the columns
    if (dx >= 0 && dy < 0) return "U";
    if (dx >= 0 && dy >= 0) return "R";
    if (dx < 0 && dy >= 0) return "D";
    return "L";
  }
  function input() {
    const st = root.querySelector(".jn-stage");
    let start = null;
    st.onpointerdown = (e) => {
      if (!G || G.over || paused) return;
      start = { x: e.clientX, y: e.clientY, moved: false };
      st.setPointerCapture(e.pointerId);
    };
    st.onpointermove = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) < 18) return;
      const d = dirFrom(dx, dy);
      if (d !== held) { held = d; step(DIRS[d]); }
      start = { x: e.clientX, y: e.clientY, moved: true };
    };
    const up = (e) => {
      if (start && !start.moved && G && !G.over) {          // a tap: walk toward where you tapped
        const r = st.getBoundingClientRect(), [jx, jy] = P(...pos(G.jan), 0.3);
        step(DIRS[dirFrom(e.clientX - r.left - jx, e.clientY - r.top - jy)]);
      }
      start = null; held = null;
    };
    st.onpointerup = up; st.onpointercancel = up;
  }
  const KEYS = { ArrowUp: "U", KeyW: "U", ArrowDown: "D", KeyS: "D", ArrowLeft: "L", KeyA: "L", ArrowRight: "R", KeyD: "R" };
  function onKey(e) {
    if (!G || !root) return;
    if (e.code === "Escape" || e.code === "KeyP") { if (e.type === "keydown") pause(); return; }
    const d = KEYS[e.code];
    if (!d) return;
    e.preventDefault();
    if (e.type === "keydown") { if (held !== d) { held = d; step(DIRS[d]); } }
    else if (held === d) held = null;
  }
  async function pause() {
    if (!G || G.over || paused) return;
    paused = true;
    const v = await Y.actionSheet(T("jani.pause"), [{ key: "go", label: T("jani.resume"), icon: Y.ui.G.play || Y.ui.G.check },
      { key: "again", label: T("jani.restart"), icon: Y.ui.G.refresh || Y.ui.G.check }, { key: "map", label: T("jani.map"), icon: Y.ui.G.left || Y.ui.G.back }]);
    paused = false; last = 0;
    if (v === "again") play(G.n);
    if (v === "map") showMap();
  }

  async function open(rootEl, ctx0) {
    root = rootEl;
    root.innerHTML = `<div class="page jn-page">${Y.bar(ctx0.title, { back: true, actions: Y.iconBtn("pause", 'data-back aria-label="pause" style="display:none"') + Y.iconBtn("event", 'data-top aria-label="top"') + Y.iconBtn("alarm", 'data-mute aria-label="sound"') })}
      <div class="jn-view" data-view></div></div>`;
    Y.gameMode("jani");
    Y.gamePlayer(true);
    const p = (await db.list().catch(() => [])).find((x) => x.id === "progress");
    if (p) progress = { reached: 1, stars: {}, best: {}, seen: {}, ...p };
    showMap();
    const music = () => (progress.mute ? Y.music?.stop() : Y.music?.play("jani"));   // our own music, composed in the browser
    music();
    const onResize = () => { if (G && cv) fit(); };
    addEventListener("resize", onResize); addEventListener("keydown", onKey); addEventListener("keyup", onKey);
    const onHide = () => { if (document.hidden && G && !G.over) pause(); };
    document.addEventListener("visibilitychange", onHide);
    last = 0; raf = requestAnimationFrame(loop);
    const prev = Y.onLeave;
    Y.onLeave = () => { prev && prev(); Y.music?.stop(); cancelAnimationFrame(raf); removeEventListener("resize", onResize); removeEventListener("keydown", onKey); removeEventListener("keyup", onKey); document.removeEventListener("visibilitychange", onHide); root = null; G = null; ctx = null; };
    root.onclick = async (e) => {
      const lv = e.target.closest("[data-lv]");
      if (lv && !lv.classList.contains("locked")) return play(Number(lv.dataset.lv));
      if (e.target.closest("[data-back]")) return pause();
      if (e.target.closest("[data-mute]")) { progress.mute = !progress.mute; music(); db.put("progress", progress).catch(() => {}); return Y.snackbar(T(progress.mute ? "match3.sound_off" : "match3.sound_on")); }
      if (e.target.closest("[data-top]")) {
        if (G && !G.over) paused = true;
        const top = await Y.gameTop("jani", "main");
        await Y.sheet(`<h3>${esc(T("jani.top"))}</h3>${top.length ? `<div class="sheet-list">${top.slice(0, 30).map((x, n) => `<div class="row ${x.me ? "me-row" : ""}"><div class="gc-rank">${n + 1}</div><div class="gc-av">${Y.gameAv(x.avatar, 32)}</div>
          <div class="body"><div class="name">${esc(x.nick)}</div><div class="sub">${esc(T("jani.level_n", { n: x.level || 1 }))}</div></div><div class="value"><b>${x.score}</b></div></div>`).join("")}</div>` : `<div class="empty">${esc(T("spider.no_top"))}</div>`}`);
        paused = false; last = 0;
      }
    };
  }
  Y.apps.jani = { render: open, _t: { get G() { return G; }, step, update, draw, play } };   // _t: for checks in a browser
})();
