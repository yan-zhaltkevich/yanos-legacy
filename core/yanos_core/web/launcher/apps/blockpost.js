// Blockpost — a small online shooter for a computer. Blocky 3D drawn here with WebGL (no libraries), the rules on the
// server (blockpost.py): two teams, one bomb site, a buy menu at the start of every round, no bots. Three maps, and
// Survival (blockpost_pve.py): endless waves of zombies for one player or a whole company, with drops and boosts.
// Controls: WASD, mouse, Space jump, Ctrl crouch, Shift walk, LMB fire, RMB scope, R reload, 1-4 / wheel / Q weapons,
// B buy, E plant / defuse, Tab score, Y / U chat, Esc pause.
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const SPEED = { knife: 5.4, pistol: 5.2, deagle: 5.0, smg: 5.0, shotgun: 4.8, rifle: 4.7, sniper: 4.2, he: 5.2 };
  const SPREAD = { knife: 0, pistol: 0.011, deagle: 0.018, smg: 0.026, shotgun: 0, rifle: 0.009, sniper: 0.085, he: 0 };
  const KICK = { knife: 0, pistol: 0.018, deagle: 0.05, smg: 0.009, shotgun: 0.05, rifle: 0.013, sniper: 0.06, he: 0 };
  const AUTO = { smg: 1, rifle: 1 };
  // the match shop by groups (the number keys follow this order)
  const BUY = [["deagle", "pistols"], ["smg", "main"], ["shotgun", "main"], ["rifle", "main"], ["sniper", "main"], ["armor", "gear"], ["helmet", "gear"], ["kit", "gear"], ["he", "extra"], ["ammo", "extra"]];
  // skins: shirt, trousers, head (hat / hair / helmet); a team band on the arm keeps teams apart
  const SKINS = { classic: ["#b5884f", "#3f3d38", "#8b2b2b"], soldier: ["#5f6b3a", "#4a4f33", "#3b4226"], ninja: ["#26262b", "#1b1b1f", "#111114"],
    medic: ["#eef0f2", "#c9cdd3", "#d23c3c"], knight: ["#a9b1bd", "#6f7782", "#c3cad6"], pirate: ["#7a1f22", "#2a2422", "#1d1a19"],
    robot: ["#c9d2dc", "#7d8794", "#5fb3ff"], farmer: ["#3d6fb0", "#6e5a3a", "#d9b25c"] };
  const hexc = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  let skin = "classic";
  try { skin = localStorage.getItem("yanos-bp-skin") || "classic"; } catch (e) {}
  const TEAM_COL = { t: [0.71, 0.53, 0.31], ct: [0.24, 0.35, 0.54] };

  let root = null, ws = null, cv = null, gl = null, hud = null, hx = null, prog = null, raf = 0;
  let MAP = null, UNIT = 0.5, W = {}, GEAR = {}, myId = 0, mapBuf = null, mapN = 0, cubeBuf = null, lineBuf = null;
  let snaps = [], S = null, ME = null;                 // snapshots (with arrival time), the latest one, my part of it
  const P = { pos: [18, 0, 30], vel: [0, 0, 0], yaw: 0, pitch: 0, crouch: false, ground: true, eyeY: 1.62, walkT: 0 };
  const keys = new Set();
  let locked = false, firing = false, lastFire = 0, recoil = 0, kickAnim = 0, flashUntil = 0, scoped = false;
  let buyOpen = false, boardOpen = false, chatOpen = false, specIdx = 0, lastSend = 0, lastStep = 0, beepAt = 0;
  let localAmmo = null, hitMark = 0, hurtFlash = 0, hurtFrom = null, shake = 0, spinStart = 0, flameSound = 0;
  const tracers = [], booms = [], feed = [], msgs = [];
  // how the weapon in hand moves: walking bob, sway when turning, a kick per shot, a reload dip, a landing dip, the raise after a switch
  const vm = { kick: 0, swayX: 0, swayY: 0, lastYaw: 0, lastPitch: 0, bobT: 0, bobA: 0, land: 0, rlStart: 0, rlEnd: 0, switchT: 0, lastW: "", heavy: false };
  let eyeH = 1.62, stepOff = 0, VMmat = null, heavyAt = 0;
  const touch = { on: false, mx: 0, mz: 0 };            // the phone controls: a stick on the left, looking by dragging on the right
  const anim = {};                                       // per figure: walking phase, step amplitude, last shot, last hit
  const bodies = [], wasAlive = {}, lastPose = {};       // players who fell: they topple over and lie a while
  const RARC = { common: "#c9cdd3", uncommon: "#5fd068", rare: "#4da3ff", epic: "#b36bff", legendary: "#ffb020" };
  const rgbOf = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  let center = null, centerUntil = 0, matchTable = null, actx = null, MODE = "pvp", overTable = null;
  const sel = { mode: "pvp", map: "sands" };
  try { Object.assign(sel, JSON.parse(localStorage.getItem("yanos-bp-sel") || "{}")); } catch (e) {}
  const MAP_KEYS = ["sands", "yard", "depot"], PVE_KEYS = ["yard", "depot", "city", "factory", "metro", "base", "lab"];
  const mapKeys = () => sel.mode === "pve" ? PVE_KEYS : MAP_KEYS;
  const Z_LOOK = { walker: { skin: [0.45, 0.62, 0.36], cloth: [0.36, 0.33, 0.28] }, runner: { skin: [0.55, 0.68, 0.42], cloth: [0.5, 0.2, 0.2] },
    brute: { skin: [0.38, 0.5, 0.3], cloth: [0.25, 0.25, 0.3] }, boss: { skin: [0.6, 0.25, 0.22], cloth: [0.15, 0.12, 0.12] } };
  const Z_SIZE = { walker: 1, runner: 0.9, brute: 1.35, boss: 1.9 };
  const PICK_COL = { medkit: [0.9, 0.2, 0.22], armor: [0.25, 0.45, 0.85], ammo: [0.3, 0.42, 0.22], money: [0.95, 0.78, 0.2], stash: [0.5, 0.34, 0.16], supply: [0.2, 0.42, 0.7], upgrade: [1, 0.72, 0.12], ammo_crate: [0.36, 0.42, 0.24], damage: [1, 0.45, 0.1], rapid: [1, 0.9, 0.2], maxhp: [0.95, 0.4, 0.75] };

  // ---------- small vector / matrix helpers ----------
  const wSpread = (w) => W[w]?.spread ?? SPREAD[w] ?? 0.02;
  const wKick = (w) => W[w]?.kick ?? KICK[w] ?? 0.01;
  const wAuto = (w) => !!(W[w]?.auto ?? AUTO[w]);
  const wSpeed = (w) => (W[w]?.cat && PVE.speed?.[W[w].cat]) || SPEED[w] || 5;
  const wScope = (w) => !!(W[w]?.scope || w === "sniper");
  const wMelee = (w) => W[w]?.type === "melee" || w === "knife";
  const NAMED_SOUND = { guitar: "guitar", flamer: "flame", gl: "gl", plasma: "plasma", tesla: "zap", minigun: "smg", reaper: "smg" };
  const gunSound = (w) => { if (NAMED_SOUND[w] && W[w]?.cat) return NAMED_SOUND[w]; const c = W[w]?.cat; if (!c || c === w) return w; return c === "pistol" ? (W[w].dmg >= 50 ? "deagle" : "pistol") : c === "melee" ? "knife" : c === "lmg" ? "rifle" : c === "heavy" ? "shotgun" : c; };
  let PVE = {}, PROPS = [], ATMO = {}, PAL = {};
  const fwd = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), m = new Float32Array(16); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m; }
  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  function view(eye, yaw, pitch) {
    const f = fwd(yaw, pitch), r = [Math.cos(yaw), 0, Math.sin(yaw)];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const m = new Float32Array(16);
    m[0] = r[0]; m[4] = r[1]; m[8] = r[2]; m[1] = u[0]; m[5] = u[1]; m[9] = u[2]; m[2] = -f[0]; m[6] = -f[1]; m[10] = -f[2];
    m[12] = -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]); m[13] = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]); m[14] = f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2]; m[15] = 1;
    return m;
  }
  /** A box: centre (x, y, z), size, turned by yaw around the point (px, pz). */
  function boxM(x, y, z, sx, sy, sz, yaw = 0, px = x, pz = z) {
    const c = Math.cos(yaw), s = Math.sin(yaw), dx = x - px, dz = z - pz;
    const m = new Float32Array(16);
    m[0] = c * sx; m[2] = s * sx; m[5] = sy; m[8] = -s * sz; m[10] = c * sz; m[15] = 1;
    m[12] = px + dx * c - dz * s; m[13] = y; m[14] = pz + dx * s + dz * c;
    return m;
  }
  /** A box turned in every direction (pitch rx, yaw ry, roll rz): for held weapons that point up or swing. */
  function boxR(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    const cx = Math.cos(rx), snx = Math.sin(rx), cy = Math.cos(ry), sny = Math.sin(ry), cz = Math.cos(rz), snz = Math.sin(rz);
    const m = new Float32Array(16);
    m[0] = (cy * cz + sny * snx * snz) * sx; m[1] = cx * snz * sx; m[2] = (-sny * cz + cy * snx * snz) * sx;
    m[4] = (-cy * snz + sny * snx * cz) * sy; m[5] = cx * cz * sy; m[6] = (sny * snz + cy * snx * cz) * sy;
    m[8] = sny * cx * sz; m[9] = -snx * sz; m[10] = cy * cx * sz;
    m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
    return m;
  }
  // ---------- jointed figures: a frame is a matrix (parent * move * turn), a part is a box inside a frame ----------
  const M4 = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
  const mT = (x, y, z) => { const m = M4(); m[12] = x; m[13] = y; m[14] = z; return m; };
  const mRy = (a) => { const m = M4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = s; m[8] = -s; m[10] = c; return m; };   // the same turn as boxM's yaw
  const mRx = (a) => { const m = M4(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; };   // + tips the top backward
  const mRz = (a) => { const m = M4(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; };   // + turns -y toward +x
  /** A child frame: moved to (px, py, pz) inside the parent, then turned (yaw ry, pitch rx, roll rz). */
  function fr(parent, px, py, pz, rx = 0, ry = 0, rz = 0) {
    let m = mul(parent, mT(px, py, pz));
    if (ry) m = mul(m, mRy(ry));
    if (rx) m = mul(m, mRx(rx));
    if (rz) m = mul(m, mRz(rz));
    return m;
  }
  /** A figure's root: standing at (x, y, z), facing yaw, scaled; fall tips it over around the feet (+ backward). */
  const root3 = (x, y, z, yaw, s = 1, fall = 0) => { let m = mul(mT(x, y, z), mRy(yaw)); if (fall) m = mul(m, mRx(fall)); if (s !== 1) { for (let i = 0; i < 12; i++) m[i] *= s; } return m; };
  const SCR = new Float32Array(16);
  /** A box of size (sx, sy, sz) centred at (x, y, z) in a frame. */
  function bx(f, x, y, z, sx, sy, sz, col) {
    for (let i = 0; i < 3; i++) { SCR[i] = f[i] * sx; SCR[4 + i] = f[4 + i] * sy; SCR[8 + i] = f[8 + i] * sz; SCR[12 + i] = f[i] * x + f[4 + i] * y + f[8 + i] * z + f[12 + i]; }
    SCR[3] = SCR[7] = SCR[11] = 0; SCR[15] = 1;
    cube(SCR, col);
  }
  const mulc3 = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
  /** Where the muzzle of a held weapon is, in the view (right, up, forward), so shots start from the barrel. */
  const GUN_LEN = { pistol: 0.25, deagle: 0.3, smg: 0.44, shotgun: 0.66, rifle: 0.72, sniper: 0.92, lmg: 0.8 };
  const gunLen = (wn) => GUN_LEN[wn] || GUN_LEN[W[wn]?.cat] || 0.6;
  const muzzleOf = (wn) => [0.2, -0.19, 0.3 + gunLen(wn)];
  const FOV = 1.25, FOV_VM = 1.0, VM_K = Math.tan(FOV / 2) / Math.tan(FOV_VM / 2);
  /** The muzzle in the world now: the barrel end through the hand's motion (VMmat), brought from the weapon's own
   *  projection to the world's (same spot on the screen), from the camera as it is drawn this moment. */
  function muzzleWorld(eye, yaw, pitch, wn) {
    const [mx, my, mzf] = muzzleOf(wn), m = VMmat || IDENT, p = [mx, my, -mzf];
    let x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
    x *= VM_K; y *= VM_K;
    const f = fwd(yaw, pitch), r = [Math.cos(yaw), 0, Math.sin(yaw)], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return [0, 1, 2].map((i) => eye[i] + r[i] * x + u[i] * y - f[i] * z);
  }
  /** A side-view picture of a weapon or an item for the shops, the inventory and the labels (drawn here: the same look
   *  everywhere). Keys: a weapon, a category, an item (medkit, plate, money...), "ammo:<w>", "up:<w>", "mod:<w>:<m>",
   *  "cls:<k>", "perk:<k>", "w:<w>", "wskin:<k>" (then sk gives its colours), "b:<k>" a building. */
  const ICON_ART = (() => {
    const M = "#2b2f38", L = "#4a505c", A = "#8a919e", WD = "#8a5a32", GR = "#5d6b3e", TN = "#b59a6a", GD = "#d9a83a";
    const r = (x, y, w, h, c, rx = 1.5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c}"/>`;
    const pa = (d, c) => `<path d="${d}" fill="${c}"/>`, st = (d, c, w = 2) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    const ci = (x, y, rr, c) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${c}"/>`;
    const grip = (x, c = M) => pa(`M${x} 18h8l-3 12h-8z`, c);
    const bullet = (x, y, c = GD) => r(x, y + 3, 4, 7, c, 0.6) + pa(`M${x} ${y + 3.5}q2 -4 4 0z`, "#e8c46a");
    return {
      pistol: r(14, 9, 30, 8, L) + r(16, 16, 24, 4, M) + grip(18) + r(42, 10, 3, 3, A, 0.5) + st("M26 20q1 5 6 4", M, 1.6),
      p9: r(14, 9, 30, 8, L) + r(15, 10, 28, 2, A, 0.6) + r(16, 16, 24, 4, M) + grip(18) + st("M26 20q1 5 6 4", M, 1.6),
      revolver: r(24, 10, 30, 5, A) + r(14, 8, 12, 10, L) + r(19, 9, 10, 9, M, 2.5) + r(21, 11, 6, 1, A, 0.5) + r(21, 14, 6, 1, A, 0.5) + pa("M14 17h8l-3 13h-8z", WD) + r(11, 6, 4, 4, M, 1) + st("M22 18q1 5 6 4", M, 1.6),
      deagle: r(10, 8, 38, 10, A) + r(12, 9, 34, 2, "#b9bec7", 0.6) + r(12, 17, 30, 4, M) + pa("M16 20h11l-3 13h-10z", M) + r(46, 9, 4, 4, L, 0.5),
      smg: r(14, 10, 26, 9, M) + r(40, 12, 16, 5, L) + r(26, 19, 6, 12, M) + pa("M17 18h7l-2 9h-6z", M) + r(4, 11, 11, 4, L),
      uzi: r(14, 9, 34, 10, M) + r(48, 12, 8, 4, L) + r(16, 10, 30, 2, L, 0.6) + pa("M24 19h8l-1 13h-8z", M) + r(25, 25, 6, 6, L, 0.8) + r(6, 11, 9, 3, L) + st("M33 19q1 4 5 3", M, 1.6),
      vector: pa("M10 10h34l6 4v5H30l-4 12h-7l2-12h-9z", "#3a3d45") + r(50, 13, 8, 4, M) + r(16, 6, 22, 4, M) + r(4, 11, 8, 6, L) + r(30, 19, 6, 13, M) + r(18, 11, 26, 2, "#7d8794", 0.6),
      rifle: r(4, 11, 14, 7, M) + r(18, 9, 22, 10, M) + r(40, 11, 14, 6, L) + r(54, 12, 8, 3, M) + pa("M30 19h6l3 11h-6z", M) + pa("M21 18h6l-2 9h-6z", M) + r(24, 5, 9, 4, M) + r(31, 6, 2, 2, "#ff4b3e", 1),
      ak: pa("M2 12h16v6l-12 4H2z", WD) + r(18, 9, 22, 9, M) + r(40, 11, 10, 6, WD) + r(50, 12, 12, 3, M) + r(40, 8, 18, 2, M, 0.6) + pa("M30 18h6q2 6 6 11h-6q-4-4-6-11z", M) + pa("M21 17h6l-2 9h-6z", WD) + r(58, 9, 2, 3, M, 0.4),
      scar: r(3, 11, 15, 8, TN) + r(18, 8, 24, 11, TN) + r(42, 11, 12, 6, M) + r(54, 12, 8, 3, M) + r(18, 6, 26, 3, M, 0.8) + pa("M30 19h7l1 10h-7z", M) + pa("M21 18h6l-2 9h-6z", M) + r(22, 11, 16, 2, "#8f7a52", 0.6),
      shotgun: r(2, 13, 16, 7, WD) + r(18, 10, 14, 9, L) + r(32, 10, 30, 4, M) + r(34, 15, 22, 4, M) + r(38, 14, 12, 6, WD) + pa("M20 19h6l-2 8h-6z", M),
      pump: r(2, 13, 16, 7, WD) + r(18, 10, 14, 9, L) + r(32, 10, 30, 4, M) + r(34, 15, 22, 4, M) + r(38, 14, 12, 6, WD) + r(40, 15, 1, 4, "#5e3c20", 0.3) + r(44, 15, 1, 4, "#5e3c20", 0.3) + pa("M20 19h6l-2 8h-6z", M),
      saiga: r(2, 12, 16, 7, M) + r(18, 9, 18, 10, L) + r(36, 10, 26, 4, M) + r(36, 15, 16, 4, M) + pa("M26 19h8l2 11h-9z", M) + pa("M20 18h6l-2 9h-6z", M) + r(18, 7, 14, 2, M, 0.6),
      sniper: r(2, 13, 18, 7, GR) + r(20, 11, 18, 8, GR) + r(38, 13, 24, 3, M) + r(20, 4, 20, 5, M) + r(17, 3, 4, 7, M) + r(39, 3, 4, 7, M) + pa("M24 19h5l-2 8h-6z", M) + r(44, 16, 1.5, 10, M, 0.5) + r(48, 16, 1.5, 10, M, 0.5),
      bolt: r(2, 13, 18, 7, GR) + r(20, 11, 18, 8, GR) + r(38, 13, 24, 3, M) + r(20, 4, 20, 5, M) + r(17, 3, 4, 7, M) + r(39, 3, 4, 7, M) + ci(19, 4.5, 1.2, "#5ee0ff") + pa("M24 19h5l-2 8h-6z", M) + st("M33 12l3 -3", A, 1.6) + ci(36.5, 8.5, 1.4, A),
      dmr: r(2, 12, 18, 8, TN) + r(20, 10, 20, 9, M) + r(40, 12, 22, 4, M) + r(22, 3, 18, 5, M) + r(20, 2, 3, 7, M) + r(38, 2, 3, 7, M) + pa("M30 19h6l1 9h-7z", M) + pa("M23 18h5l-2 9h-6z", M) + r(42, 16, 12, 3, TN),
      lmg: r(4, 12, 14, 7, M) + r(18, 9, 22, 11, M) + r(40, 11, 18, 6, L) + r(58, 12, 4, 3, M) + r(22, 20, 12, 9, GR) + r(28, 5, 12, 4, L) + r(48, 17, 1.5, 11, M, 0.5) + r(53, 17, 1.5, 11, M, 0.5),
      m249: r(3, 12, 15, 7, M) + r(18, 9, 22, 11, M) + r(40, 11, 18, 6, L) + r(58, 12, 4, 3, M) + r(20, 20, 14, 10, GR, 2) + r(22, 22, 10, 1, "#7c8a55", 0.4) + r(28, 5, 12, 4, L) + st("M47 17l-4 11M51 17l4 11", M, 1.6) + st("M34 20q6 3 6 -2", GD, 1.4),
      heavy: r(8, 9, 26, 13, M) + r(34, 10, 24, 3, L) + r(34, 14, 24, 3, L) + r(34, 18, 24, 3, L) + r(14, 22, 8, 7, M),
      minigun: r(6, 9, 24, 14, M) + r(30, 9, 28, 3, L) + r(30, 13.5, 28, 3, A) + r(30, 18, 28, 3, L) + r(56, 8, 4, 14, M, 1) + r(30, 7, 3, 17, M, 1) + r(12, 23, 8, 7, M) + r(14, 5, 10, 4, L) + st("M10 23q-4 6 2 9", GD, 1.6),
      gl: r(6, 12, 14, 7, M) + r(20, 8, 12, 14, L, 3) + ci(26, 15, 4.5, M) + ci(26, 15, 1.6, A) + r(32, 10, 26, 8, GR, 3) + r(56, 9, 4, 10, M, 1) + pa("M14 19h6l-2 9h-6z", M) + r(36, 6, 8, 4, M),
      flamer: r(4, 8, 12, 18, "#a3392c", 4) + r(6, 6, 8, 3, M, 1) + r(16, 13, 30, 6, M) + r(46, 14, 8, 4, L) + pa("M54 16q6-6 8 0q-2 6-8 0z", "#ff9a2a") + pa("M55 16q3-3 5 0q-2 3-5 0z", "#ffe08a") + pa("M24 19h6l-2 9h-6z", M) + st("M16 22q4 6 10 2", L, 1.6),
      energy: r(8, 10, 34, 11, "#3a3f4d") + r(14, 13, 22, 4, "#5ee0ff") + r(42, 12, 14, 7, "#3a3f4d") + r(56, 13, 4, 5, "#9be8ff") + pa("M16 21h6l-2 8h-6z", M),
      tesla: r(8, 11, 26, 10, "#3a3f4d") + r(34, 13, 10, 6, M) + [44, 48, 52].map((x) => r(x, 10, 2.5, 12, "#b87333", 1)).join("") + r(55, 12, 5, 8, "#3a3f4d", 1) + st("M57 9l3-4-3 1 2-4", "#9be8ff", 1.4) + r(12, 14, 18, 3, "#5ee0ff") + pa("M16 21h6l-2 8h-6z", M),
      plasma: r(6, 10, 30, 12, "#2e3240", 3) + ci(40, 16, 7, "#3a3f4d") + ci(40, 16, 4, "#b47cff") + ci(40, 16, 2, "#efe2ff") + r(46, 13, 12, 6, "#3a3f4d", 2) + r(10, 13, 20, 3, "#8fe8ff") + pa("M14 22h6l-2 8h-6z", M),
      guitar: pa("M6 17q0-9 9-8q5 0 7 3h22v6H22q-2 3-7 3q-9 1-9-4z", "#b8282e") + ci(15, 16, 3, "#2a1a14") + r(44, 13, 14, 4, "#3a2416") + r(56, 11, 6, 8, "#1d1f24", 1) + st("M20 15h38M20 17h38", "#e6e6e6", 0.5),
      reaper: r(6, 9, 24, 14, "#3b2e12") + r(30, 9, 28, 3, GD) + r(30, 13.5, 28, 3, "#a7822a") + r(30, 18, 28, 3, GD) + r(56, 8, 4, 14, "#2a2208", 1) + r(12, 23, 8, 7, "#3b2e12") + st("M8 12l6 6M8 18l6-6", "#ff5a3a", 1.6),
      melee: pa("M8 22l40-14 4 2-40 15z", A) + pa("M48 8l8-3-4 5z", A) + r(4, 20, 9, 6, M),
      knife: pa("M22 18h26q8 0 12-4l-1 6q-5 3-11 3H22z", "#c9cfd8") + st("M24 19h24", "#eef1f5", 0.8) + r(18, 15, 4, 11, M, 1) + r(4, 18, 15, 6, "#1d1f24", 2) + r(6, 20, 11, 1, L, 0.4),
      katana: pa("M14 21q24-12 46-17l1 2q-22 6-45 17z", "#d7dbe2") + st("M15 22q23-11 45-16", "#fff", 0.8) + r(10, 19, 7, 7, "#c9a24a", 3) + pa("M2 27l9-5 2 3-9 5z", "#1d1f24") + st("M4 27l2-1M7 25l2-1", "#c9a24a", 1),
      hammer: r(6, 15, 40, 4, WD, 2) + r(6, 15, 8, 4, "#3a2416", 1.5) + r(44, 6, 14, 22, "#5a5f68", 2) + r(44, 6, 14, 4, "#7d838d", 1.5) + r(42, 13, 3, 8, M, 0.8),
      cleaver: pa("M24 6h30q4 0 4 4v12q0 4-4 4H28l-4-4z", "#c3c8d0") + r(26, 8, 28, 2, "#e8ebef", 0.8) + ci(52, 10, 1.6, "#3a3f4d") + r(6, 14, 20, 6, "#4a2a18", 2) + r(9, 16, 2, 2, GD, 1) + r(16, 16, 2, 2, GD, 1) + r(40, 18, 10, 3, "#8a1c1c", 1),
      nade: ci(32, 19, 9, GR) + r(29, 7, 6, 5, M) + st("M35 9q6 0 6 6", A) + r(24, 17, 16, 1.4, "#4a5632", 0.4) + r(24, 21, 16, 1.4, "#4a5632", 0.4),
      armor: pa("M20 5h24l5 7v16l-17 5-17-5V12z", "#4c6a8a") + pa("M28 5h8v28h-8z", "#3b5571") + r(18, 14, 8, 6, "#5f7fa1", 1) + r(38, 14, 8, 6, "#5f7fa1", 1),
      helmet: pa("M14 24q0-16 18-16t18 16z", "#56603f") + r(12, 23, 40, 4, "#454e33") + st("M18 22q2-9 10-11", "#6b7650", 1.6),
      plate: pa("M18 4h28l4 5v14q0 6-18 10Q14 29 14 23V9z", "#5d7fa8") + pa("M22 8h20l2 3v11q0 4-12 7q-12-3-12-7V11z", "#7a9cc4") + [20, 44].map((x) => ci(x, 8, 1.5, "#d6e2ef")).join("") + ci(32, 17, 3.5, "#d6e2ef") + st("M28 17h8M32 13v8", "#5d7fa8", 1.4),
      kit: r(12, 12, 40, 16, "#3d4a5c", 3) + r(26, 8, 12, 5, "none", 2) + st("M26 12v-3h12v3", "#2b2f38", 2) + st("M20 18l8 6M28 18l-8 6", "#ffcf4d", 2) + r(36, 17, 10, 6, "#ffcf4d", 1.5),
      medkit: r(14, 9, 36, 20, "#e8eaed", 3) + r(14, 9, 36, 4, "#c9cdd3", 2) + r(28, 13, 8, 14, "#d23c3c", 1) + r(25, 16, 14, 8, "#d23c3c", 1) + st("M26 9v-3h12v3", "#9aa0a8", 2),
      ammo: r(16, 14, 32, 14, GR, 2) + bullet(20, 4) + bullet(26, 4) + bullet(32, 4) + bullet(38, 4) + r(18, 19, 28, 2, "#4a5632", 0.6),
      ammo_w: r(18, 15, 28, 13, "#6b5a2e", 2) + bullet(22, 5) + bullet(28, 5) + bullet(34, 5) + bullet(40, 5) + r(20, 20, 24, 3, "#4a3d1e", 0.8),
      ammo_all: r(8, 18, 24, 11, GR, 2) + r(32, 18, 24, 11, GR, 2) + r(20, 8, 24, 10, "#6b5a2e", 2) + bullet(24, 0) + bullet(30, 0) + bullet(36, 0),
      ammo_crate: r(10, 10, 44, 20, "#4d5b34", 2) + r(10, 10, 44, 4, "#5d6b3e", 2) + r(14, 16, 36, 1.2, "#3d4a28", 0.4) + r(14, 22, 36, 1.2, "#3d4a28", 0.4) + bullet(24, 9) + bullet(30, 9) + bullet(36, 9),
      money: r(12, 14, 40, 14, "#3f8f4e", 2) + r(14, 10, 40, 14, "#4fae60", 2) + ci(34, 17, 4, "#3f8f4e") + r(16, 12, 4, 10, "#3f8f4e", 1) + r(48, 12, 4, 10, "#3f8f4e", 1),
      damage: pa("M32 3l5 9 10-3-5 9 9 5-10 2 2 10-9-6-7 8-1-10-10 1 7-8-7-7 10 1z", "#ff7a2a") + ci(32, 17, 5, "#ffd36b"),
      rapid: pa("M14 8l12 9-12 9z", "#e6b800") + pa("M28 8l12 9-12 9z", "#ffd84a") + pa("M42 8l12 9-12 9z", "#e6b800"),
      maxhp: pa("M32 30L14 15q-5-6 0-10 6-4 11 0l7 6 7-6q5-4 11 0 5 4 0 10z", "#e2557a") + st("M32 11v10M27 16h10", "#fff", 2.4),
      upgrade: r(14, 8, 36, 22, "#3a3f4d", 3) + r(14, 8, 36, 5, "#ffb020", 2) + pa("M32 13l8 8h-5v6h-6v-6h-5z", "#ffd36b"),
      up: pa("M32 4l12 12h-7v12H27V16h-7z", "#ffb020") + r(18, 29, 28, 3, "#ffd36b", 1.5),
      stash: r(10, 12, 44, 18, "#7a5230", 2) + r(10, 8, 44, 7, "#8f6239", 3) + r(10, 15, 44, 2, "#5e3c20", 0.6) + r(29, 13, 6, 7, GD, 1),
      supply: r(18, 18, 28, 14, "#33689f", 2) + r(18, 23, 28, 2, "#d8d8d8", 0.6) + pa("M10 10q22-14 44 0z", "#cf4b36") + st("M12 10l8 8M52 10l-8 8M32 4v14", "#d8d8d8", 1),
      mag: r(26, 2, 12, 30, M, 2) + r(28, 4, 8, 3, GD, 1) + r(28, 9, 8, 1.4, L, 0.4) + r(28, 13, 8, 1.4, L, 0.4) + r(28, 17, 8, 1.4, L, 0.4) + r(28, 21, 8, 1.4, L, 0.4) + st("M40 8h6M43 5v6", "#5fd068", 2),
      fast: ci(32, 19, 12, "#3a3f4d") + ci(32, 19, 9, "#e8eaed") + st("M32 19V13M32 19l5 3", M, 2) + r(29, 3, 6, 4, "#3a3f4d", 1),
      ap: pa("M24 12h14q10 0 14 5-4 5-14 5H24z", GD) + r(14, 12, 10, 10, "#b8862a", 1) + pa("M8 8l6 4v10l-6 4z", "#4c6a8a"),
      crit: ci(32, 17, 12, "none") + st("M32 3v8M32 23v8M18 17h8M38 17h8", "#ff5a4e", 2.2) + `<circle cx="32" cy="17" r="10" stroke="#ff5a4e" stroke-width="2" fill="none"/>` + ci(32, 17, 2.4, "#ff5a4e"),
      fire: pa("M32 3q10 10 8 19-1 8-8 9-8-1-9-9-1-6 5-11 0 6 4 7 2-8-0-15z", "#ff7a2a") + pa("M32 16q5 5 4 9-1 3-4 3-4 0-4-4 0-4 4-8z", "#ffd36b"),
      shock: pa("M36 2L20 19h10l-4 13 16-18H32z", "#5ee0ff") + pa("M34 6l-8 10h7l-2 7", "#e6fbff"),
      assault: r(8, 12, 40, 8, "#6a3a34", 2) + r(48, 14, 10, 4, M) + st("M18 26l6-4 6 4M32 26l6-4 6 4", "#e0473c", 2.2),
      tank: pa("M32 2l14 5v10q0 9-14 15Q18 26 18 17V7z", "#4da3ff") + pa("M32 7l9 3v7q0 6-9 10z", "#8fc6ff"),
      medic: r(14, 4, 36, 26, "#5fd068", 5) + r(28, 8, 8, 18, "#fff", 1.5) + r(23, 13, 18, 8, "#fff", 1.5),
      engineer: st("M18 28l16-16", "#ffb020", 5) + pa("M34 6q8-4 13 2l-6 2-1 4 4 2 5-3q2 8-6 11-6 2-10-3z", "#ffb020"),
      barricade: r(8, 6, 6, 26, WD, 1) + r(50, 6, 6, 26, WD, 1) + `<rect x="4" y="10" width="56" height="6" rx="1" fill="#a06b3c" transform="rotate(-5 32 13)"/>` + r(4, 20, 56, 6, "#93623a", 1),
      turret: r(22, 26, 20, 6, M, 1) + r(29, 18, 6, 9, L) + r(20, 9, 20, 11, "#5a5f68", 2) + r(40, 12, 18, 4, M, 1) + ci(26, 14, 1.8, "#5fd068"),
      trap: r(8, 26, 48, 4, "#5a5f68", 1) + [12, 20, 28, 36, 44, 52].map((x) => pa(`M${x - 3} 26l3-14 3 14z`, "#c9cdd3")).join(""),
      p_dmg: bullet(22, 4) + bullet(30, 4) + st("M44 10v12M38 16h12", "#ff7a2a", 2.4) + r(18, 24, 18, 4, "#3a3f4d", 1),
      p_speed: pa("M14 22h20l6-8h8l-6 14H14z", "#4da3ff") + st("M6 12h14M2 17h12M8 7h10", "#8fc6ff", 2),
      p_leech: pa("M32 30L16 17q-5-6 0-10 5-4 10 0l6 5 6-5q5-4 10 0 5 4 0 10z", "#b03050") + pa("M44 4q4 6 0 9-4-3 0-9z", "#e2557a"),
      p_reload: `<path d="M44 12a13 13 0 1 0 2 9" stroke="#5fd068" stroke-width="3" fill="none"/>` + pa("M40 6l8 1-2 8z", "#5fd068") + r(29, 11, 6, 12, M, 1),
      skin: r(4, 11, 14, 7, "#COL") + r(18, 9, 22, 10, "#COL") + r(40, 11, 14, 6, "#ACC") + r(54, 12, 8, 3, "#COL") + pa("M30 19h6l3 11h-6z", "#COL") + pa("M21 18h6l-2 9h-6z", "#COL") + r(24, 5, 9, 4, "#ACC") + r(20, 12, 18, 2, "#ACC", 0.6),
      bomb: r(14, 10, 36, 18, "#7a2420", 2) + r(18, 14, 14, 9, "#1d1f24", 1) + r(20, 16, 10, 5, "#ff4b3e", 0.6) + st("M36 13v12M40 13v12M44 13v12", "#c9a24a", 1.6),
      box: r(14, 8, 36, 22, "#6b5a2e", 2) + r(14, 8, 36, 5, "#7c6a38", 2) + st("M32 8v22", "#4a3d1e", 1.4),
    };
  })();
  const ICON_ALIAS = { "he": "nade", "kit": "kit", "ammo_all": "ammo_all", "wskin:": "skin", "dmg": "p_dmg", "speed": "p_speed", "leech": "p_leech", "reload": "p_reload", "turret_perk": "turret" };
  const hexOf = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
  function iconKey(key) {
    key = String(key || "");
    if (key.startsWith("ammo:")) return "ammo_w";
    if (key.startsWith("up:")) return "up";
    if (key.startsWith("mod:")) return key.split(":")[2] || "mag";
    if (key.startsWith("cls:")) return key.slice(4);
    if (key.startsWith("b:")) return key.slice(2);
    if (key.startsWith("wskin:")) return "skin";
    if (key.startsWith("perk:")) { const k = key.slice(5); return ICON_ALIAS[k] || (ICON_ART[k] ? k : "upgrade"); }
    if (key.startsWith("w:")) key = key.slice(2);
    if (ICON_ALIAS[key] && !ICON_ART[key]) return ICON_ALIAS[key];
    if (ICON_ART[key]) return key;
    if (W[key]?.type === "nade") return "nade";
    const cat = W[key]?.cat;
    if (cat && ICON_ART[cat]) return cat;
    if (cat === "melee" || W[key]?.type === "melee") return "melee";
    return W[key] ? "rifle" : "box";
  }
  function wIcon(key, sk) {
    const k = iconKey(key);
    let art = ICON_ART[k];
    if (k === "skin") art = art.replaceAll("#COL", sk?.col ? hexOf(sk.col) : "#2b2f38").replaceAll("#ACC", sk?.acc ? hexOf(sk.acc) : "#8a919e");
    return `<svg class="bp-wico" viewBox="0 0 64 34" aria-hidden="true">${art}</svg>`;
  }
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  // ---------- the map ----------
  const cellH = (ch) => ch === "#" ? 9 : /\d/.test(ch) ? +ch : ch === "a" ? 1 : ch === "v" ? 3 : 0;
  function groundAt(x, z) {
    const c = Math.floor(x), r = Math.floor(z);
    if (!MAP || r < 0 || r >= MAP.length || c < 0 || c >= MAP[0].length) return 9 * UNIT;
    return cellH(MAP[r][c]) * UNIT;
  }
  const zoneAt = (x, z) => { const c = Math.floor(x), r = Math.floor(z); return MAP?.[r]?.[c] || "#"; };
  function wallDist(o, d, limit) {                       // the same walk as on the server
    let c = Math.floor(o[0]), r = Math.floor(o[2]);
    const sc = d[0] > 0 ? 1 : -1, sr = d[2] > 0 ? 1 : -1;
    const tdc = d[0] ? Math.abs(1 / d[0]) : Infinity, tdr = d[2] ? Math.abs(1 / d[2]) : Infinity;
    let tc = d[0] ? (d[0] > 0 ? c + 1 - o[0] : o[0] - c) * tdc : Infinity, tr = d[2] ? (d[2] > 0 ? r + 1 - o[2] : o[2] - r) * tdr : Infinity, t = 0;
    for (let i = 0; i < 400; i++) {
      if (r < 0 || r >= MAP.length || c < 0 || c >= MAP[0].length) return t;
      const top = cellH(MAP[r][c]) * UNIT, tn = Math.min(tc, tr, limit);
      if (Math.min(o[1] + d[1] * t, o[1] + d[1] * tn) < top) return o[1] + d[1] * t < top ? t : d[1] < 0 ? t + (top - (o[1] + d[1] * t)) / d[1] : tn;
      if (tn >= limit) return limit;
      t = tn;
      if (tc < tr) { c += sc; tc += tdc; } else { r += sr; tr += tdr; }
    }
    return t;
  }
  const A_LETTER = ["..X..", ".X.X.", ".XXX.", "X...X", "X...X"];
  // surfaces for the procedural textures (the fragment shader draws them from world coordinates): 1 ground, 2 bricks,
  // 3 planks, 4 grass, 5 metal plates, 6 tiles; the face's axis picks which two coordinates make the picture
  const MAT = { ground: 1, brick: 2, plank: 3, grass: 4, metal: 5, tiles: 6 };
  function buildMap() {
    const v = [], H = MAP.length, Wd = MAP[0].length;
    const rnd = (r, c, k = 0) => (((r * 73856093) ^ (c * 19349663) ^ (k * 83492791)) >>> 0) % 1000 / 1000;
    const quad = (a, b, c2, d, col, axis, mat) => { for (const p of [a, b, c2, a, c2, d]) v.push(p[0], p[1], p[2], col[0], col[1], col[2], axis, mat, 0); };
    const shade = (col, k) => col.map((x) => Math.min(1, x * k));
    let zr0 = 99, zc0 = 99;
    for (let r = 0; r < H; r++) for (let c = 0; c < Wd; c++) if (MAP[r][c] === "a") { zr0 = Math.min(zr0, r); zc0 = Math.min(zc0, c); }
    const PL = PAL && PAL.floor ? PAL : null, FLOOR = PL && { r: PL.road, g: PL.grass, m: PL.metal, k: PL.tiles, h: PL.rails, e: PL.live, x: PL.sludge };
    const FLOOR_MAT = { r: MAT.ground, g: MAT.grass, m: MAT.metal, k: MAT.tiles, h: MAT.metal, e: MAT.metal, x: MAT.ground, a: MAT.tiles };
    const sides = (r, c, h, base, k0, mat) => {                                  // the sides toward lower neighbours, one band per height step
      for (const [dr, dc, k] of [[-1, 0, 0.88], [1, 0, 0.74], [0, -1, 0.8], [0, 1, 0.68]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= H || nc < 0 || nc >= Wd) continue;
        const nh = MAP[nr][nc] === "v" ? 0 : cellH(MAP[nr][nc]);
        if (nh >= h) continue;
        for (let l = nh; l < h; l++) {
          const y0 = l * UNIT, y1 = (l + 1) * UNIT, col = shade(base, k * (k0 + (1 - k0) * (l + 1) / h) * (0.93 + rnd(r, c, l) * 0.12) * (l === nh ? 0.86 : 1));   // darker at the foot
          if (dr === -1) quad([c + 1, y0, r], [c, y0, r], [c, y1, r], [c + 1, y1, r], col, 1, mat);
          if (dr === 1) quad([c, y0, r + 1], [c + 1, y0, r + 1], [c + 1, y1, r + 1], [c, y1, r + 1], col, 1, mat);
          if (dc === -1) quad([c, y0, r], [c, y0, r + 1], [c, y1, r + 1], [c, y1, r], col, 2, mat);
          if (dc === 1) quad([c + 1, y0, r + 1], [c + 1, y0, r], [c + 1, y1, r], [c + 1, y1, r + 1], col, 2, mat);
        }
      }
    };
    for (let r = 0; r < H; r++) for (let c = 0; c < Wd; c++) {
      const ch = MAP[r][c], h = cellH(ch), y = h * UNIT, n = rnd(r, c);
      if (ch === "v") continue;                                                    // cars and crates are drawn as objects
      let top, mat;
      if (PL) {
        top = hex(ch === "#" ? PL.wall : h === 0 ? (FLOOR[ch] || PL.floor) : h === 1 ? PL.low : PL.high);
        if (ch === "e" && (c % 2)) top = shade(top, 1.25);
        top = shade(top, 0.92 + n * 0.14);
        mat = ch === "#" ? MAT.ground : h === 0 ? (FLOOR_MAT[ch] || MAT.ground) : h === 1 ? MAT.ground : MAT.metal;
        quad([c, y, r], [c, y, r + 1], [c + 1, y, r + 1], [c + 1, y, r], top, 0, mat);
        sides(r, c, h, hex(ch === "#" ? PL.wall_side : PL.side), 0.82, ch === "#" ? MAT.brick : h === 1 ? MAT.brick : MAT.metal);
        continue;
      }
      if (ch === "#") top = hex("#c8a874");
      else if (ch === "a") {
        const lr = r - zr0, lc = c - zc0 - 1, edge = ["a"].includes(MAP[r - 1][c]) + ["a"].includes(MAP[r + 1][c]) + ["a"].includes(MAP[r][c - 1]) + ["a"].includes(MAP[r][c + 1]) < 4;
        top = A_LETTER[lr]?.[lc] === "X" ? hex("#9b3b2c") : edge ? hex("#b9604a") : hex("#c9a27c");
      } else if (h === 0) top = hex(ch === "t" ? "#dcc08a" : ch === "c" ? "#d3c194" : "#d9c18e");
      else if (h === 1) top = hex("#cdbb98");
      else top = hex(h >= 4 && h <= 4 && MAP[r][c - 1] === "4" && MAP[r][c + 1] === "4" ? "#a37a4a" : "#b5824a");
      top = shade(top, 0.95 + n * 0.08);
      mat = ch === "a" ? MAT.tiles : h >= 2 && ch !== "#" ? MAT.plank : MAT.ground;
      quad([c, y, r], [c, y, r + 1], [c + 1, y, r + 1], [c + 1, y, r], top, 0, mat);
      sides(r, c, h, ch === "#" ? hex("#d4b47e") : h === 1 ? hex("#b8a47e") : hex("#9c6b38"), 0.86, ch === "#" || h === 1 ? MAT.brick : MAT.plank);
    }
    mapBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mapBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    mapN = v.length / 9;
  }
  function buildCube() {
    const v = [], F = [[[0, 1, 0], 1], [[0, -1, 0], 0.55], [[1, 0, 0], 0.72], [[-1, 0, 0], 0.84], [[0, 0, 1], 0.78], [[0, 0, -1], 0.9]];
    for (const [n, k] of F) {
      const a = n.findIndex((x) => x), s = n[a], u = (a + 1) % 3, w = (a + 2) % 3;
      const pt = (i, j) => { const p = [0, 0, 0]; p[a] = s * 0.5; p[u] = i * 0.5; p[w] = j * 0.5; return p; };
      const q = s > 0 ? [pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)] : [pt(-1, -1), pt(-1, 1), pt(1, 1), pt(1, -1)];
      for (const p of [q[0], q[1], q[2], q[0], q[2], q[3]]) v.push(...p, k, k, k);
    }
    cubeBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    lineBuf = gl.createBuffer();
  }

  // ---------- WebGL ----------
  // fog (start and length), darkness away from the camera (a lantern of radius uLr) and four local lights; the map's
  // surfaces get a pixel texture made here from world coordinates (aM: face axis, surface kind) — no image files
  const VS = "attribute vec3 aP;attribute vec3 aC;attribute vec3 aM;uniform mat4 uVP;uniform mat4 uM;uniform vec3 uT;uniform vec3 uE;varying vec3 vC;varying float vD;varying vec3 vW;varying vec3 vM;" +
    "void main(){vec4 w=uM*vec4(aP,1.);vC=aC*uT;vD=distance(w.xyz,uE);vW=w.xyz;vM=aM;gl_Position=uVP*w;}";
  const FS = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n" +
    "varying vec3 vC;varying float vD;varying vec3 vW;varying vec3 vM;uniform vec3 uF;uniform float uFo;uniform vec2 uFg;uniform float uDk;uniform float uLr;uniform float uA;" +
    "uniform vec4 uL[4];uniform vec3 uLC[4];" +
    "float hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}" +
    "float tex(){if(vM.y<.5)return 1.;vec2 uv=vM.x<.5?vW.xz:(vM.x<1.5?vW.xy:vW.zy);float m=vM.y;vec2 px=floor(uv*16.);float n=hs(px);float k=1.+(n-.5)*.1;" +
    "if(m<1.5){k*=.95+hs(floor(uv*4.+.5))*.08;if(n>.94)k*=.86;}" +
    "else if(m<2.5){vec2 q=vec2(uv.x*2.,uv.y*4.);q.x+=mod(floor(q.y),2.)*.5;vec2 f=fract(q);k*=(f.x<.05||f.y<.09)?.8:(.93+hs(floor(q)+7.)*.12);}" +
    "else if(m<3.5){float row=floor(uv.y*4.);float f=fract(uv.y*4.);k*=(f<.07?.74:1.)*(.92+hs(vec2(row,floor(uv.x*1.3+row*.7)))*.13)*(.97+.03*sin(uv.x*37.+row*5.));}" +
    "else if(m<4.5){k*=.9+n*.18;if(hs(px+3.)>.85)k*=1.12;}" +
    "else if(m<5.5){vec2 f=fract(uv*2.);k*=(f.x<.03||f.y<.03)?.72:1.;vec2 rv=abs(f-.1);if(max(rv.x,rv.y)<.025)k*=1.22;k*=.97+n*.06;}" +
    "else{vec2 f=fract(uv*2.);k*=(f.x<.04||f.y<.04)?.82:(.96+hs(floor(uv*2.)+3.)*.08);}" +
    "vec2 e=vM.x<.5?fract(uv):vec2(fract(uv.x),fract(uv.y*2.));float ed=min(min(e.x,1.-e.x),min(e.y,1.-e.y));return k*(.87+.13*smoothstep(0.,.035,ed));}" +
    "void main(){float lit=mix(uDk,1.,clamp(1.-vD/uLr,0.,1.));vec3 add=vec3(0.);" +
    "for(int i=0;i<4;i++){add+=uLC[i]*clamp(1.-distance(vW,uL[i].xyz)/max(uL[i].w,.001),0.,1.);}" +
    "vec3 b=vC*tex();vec3 c=b*lit+b*add;float f=clamp((vD-uFg.x)/uFg.y,0.,1.)*uFo;gl_FragColor=vec4(mix(c,uF,f),uA);}";
  const NO_LIGHTS = new Float32Array(16), NO_LC = new Float32Array(12);
  let U = {};
  function initGL() {
    gl = cv.getContext("webgl", { antialias: true });
    if (!gl) return false;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, "aP");                                     // attribute 0 always fed from a buffer
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    for (const n of ["uVP", "uM", "uT", "uE", "uF", "uFo", "uFg", "uDk", "uLr", "uL", "uLC", "uA"]) U[n] = gl.getUniformLocation(prog, n);
    U.aP = gl.getAttribLocation(prog, "aP"); U.aC = gl.getAttribLocation(prog, "aC"); U.aM = gl.getAttribLocation(prog, "aM");
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.enableVertexAttribArray(U.aP); gl.enableVertexAttribArray(U.aC);
    gl.uniform1f(U.uA, 1);
    buildCube();
    return true;
  }
  /** Boxes and lines: position and colour, no texture. */
  function bind(buf) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(U.aP, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(U.aC, 3, gl.FLOAT, false, 24, 12);
    if (U.aM >= 0) { gl.disableVertexAttribArray(U.aM); gl.vertexAttrib3f(U.aM, 0, 0, 0); }
  }
  /** The map: position, colour and the surface for its texture. */
  function bindMap() {
    gl.bindBuffer(gl.ARRAY_BUFFER, mapBuf); gl.vertexAttribPointer(U.aP, 3, gl.FLOAT, false, 36, 0); gl.vertexAttribPointer(U.aC, 3, gl.FLOAT, false, 36, 12);
    if (U.aM >= 0) { gl.enableVertexAttribArray(U.aM); gl.vertexAttribPointer(U.aM, 3, gl.FLOAT, false, 36, 24); }
  }
  const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  function cube(m, col) { gl.uniformMatrix4fv(U.uM, false, m); gl.uniform3fv(U.uT, col); gl.drawArrays(gl.TRIANGLES, 0, 36); }
  /** Soft light around things (drops, muzzle glow): see-through boxes added on top of the picture. */
  function glowOn(a) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false); gl.uniform1f(U.uA, a); }
  function glowOff() { gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(U.uA, 1); }
  // ---------- other players ----------
  function interp() {
    const t = performance.now() - 110;
    let a = null, b = null;
    for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= t) { a = snaps[i]; b = snaps[i + 1] || a; break; }
    if (!a) { a = b = snaps[0]; }
    if (!a) return [];
    const k = b === a ? 0 : Math.min(1, (t - a.at) / (b.at - a.at));
    const out = [];
    for (const q of b.ps) {
      const p = a.ps.find((x) => x[0] === q[0]) || q;
      let dy = q[6] - p[6]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
      out.push({ id: q[0], team: q[1], alive: q[2], x: p[3] + (q[3] - p[3]) * k, y: p[4] + (q[4] - p[4]) * k, z: p[5] + (q[5] - p[5]) * k,
        yaw: p[6] + dy * k, pitch: p[7] + (q[7] - p[7]) * k, crouch: q[8], w: q[9], nick: q[10], skin: q[11], wsk: q[12] || "", hurt: q[13] || 0, speed: Math.hypot(q[3] - p[3], q[5] - p[5]) });
    }
    return out;
  }
  function interpZ() {
    const t = performance.now() - 110;
    let a = null, b = null;
    for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= t) { a = snaps[i]; b = snaps[i + 1] || a; break; }
    if (!a) { a = b = snaps[0]; }
    if (!a?.z) return [];
    const k = b === a ? 0 : Math.min(1, (t - a.at) / (b.at - a.at));
    return b.z.map((q) => { const p = (a.z || []).find((x) => x[0] === q[0]) || q; return { id: q[0], kind: q[1], x: p[2] + (q[2] - p[2]) * k, y: p[3] + (q[3] - p[3]) * k, z: p[4] + (q[4] - p[4]) * k, yaw: q[5], hp: q[6], st: q[7] || "", el: q[8] || 0, fl: q[9] || "", speed: Math.hypot(q[2] - p[2], q[4] - p[4]) }; });
  }
  function drawZombie(q, dt) {
    const L = Z_LOOK[q.kind] || Z_LOOK.walker, s = Z_SIZE[q.kind] || 1;
    walkPh["z" + q.id] = (walkPh["z" + q.id] || 0) + dt * (q.kind === "runner" ? 14 : 8);
    const sw = Math.sin(walkPh["z" + q.id]) * 0.16 * s, bob = Math.abs(Math.sin(walkPh["z" + q.id])) * 0.04 * s;
    const B = (x, y, z, sx, sy, sz, col) => cube(boxM(q.x + x * s, q.y + y * s + bob, q.z + z * s, sx * s, sy * s, sz * s, q.yaw, q.x, q.z), col);
    B(-0.12, 0.42, sw, 0.18, 0.84, 0.2, L.cloth.map((c) => c * 0.8));
    B(0.12, 0.42, -sw, 0.18, 0.84, 0.2, L.cloth.map((c) => c * 0.8));
    B(0, 1.12, 0.02, 0.52, 0.6, 0.3, L.cloth);
    B(0, 1.6, -0.04, 0.32, 0.32, 0.32, L.skin);
    B(-0.08, 1.64, -0.21, 0.07, 0.05, 0.02, [0.9, 0.15, 0.1]); B(0.08, 1.64, -0.21, 0.07, 0.05, 0.02, [0.9, 0.15, 0.1]);   // red eyes
    B(-0.24, 1.32, -0.3 - sw * 0.3, 0.12, 0.12, 0.55, L.skin);                                                              // arms reach forward
    B(0.24, 1.32, -0.3 + sw * 0.3, 0.12, 0.12, 0.55, L.skin);
    if (q.kind === "boss") B(0, 1.86, -0.04, 0.4, 0.1, 0.4, [0.2, 0.18, 0.15]);
  }
  const walkPh = {};
  const GUN_COL = { ak: [0.43, 0.27, 0.14], pump: [0.43, 0.27, 0.14], shotgun: [0.43, 0.27, 0.14], scar: [0.62, 0.53, 0.37], dmr: [0.62, 0.53, 0.37], sniper: [0.26, 0.31, 0.2], bolt: [0.26, 0.31, 0.2],
    m249: [0.27, 0.32, 0.19], gl: [0.26, 0.31, 0.2], deagle: [0.55, 0.57, 0.6], revolver: [0.6, 0.62, 0.66], reaper: [0.75, 0.6, 0.2], guitar: [0.7, 0.08, 0.1], flamer: [0.6, 0.15, 0.1], tesla: [0.22, 0.23, 0.28], plasma: [0.22, 0.23, 0.28] };
  /** A weapon as a small model in a frame: the grip at the origin, -z forward, +y up (in a hand, on the ground, in the air). */
  function weaponModel(f, wn, sk) {
    const cat = W[wn]?.cat || wn, len = gunLen(wn), MET = [0.14, 0.14, 0.16], POL = [0.09, 0.09, 0.1], STEEL = [0.8, 0.82, 0.86];
    const body = sk?.col || GUN_COL[wn] || [0.16, 0.16, 0.17], acc = sk?.acc || MET;
    if (wn === "katana") { bx(f, 0, 0, 0.06, 0.035, 0.035, 0.2, [0.1, 0.09, 0.1]); bx(f, 0, 0, -0.05, 0.09, 0.09, 0.015, [0.75, 0.6, 0.3]); bx(f, 0, 0.01, -0.44, 0.012, 0.045, 0.76, STEEL); return; }
    if (wn === "hammer") { bx(f, 0, 0, -0.18, 0.04, 0.04, 0.62, [0.35, 0.25, 0.16]); bx(f, 0, 0, -0.5, 0.11, 0.2, 0.12, [0.32, 0.33, 0.36]); return; }
    if (wn === "cleaver") { bx(f, 0, 0, 0.05, 0.04, 0.05, 0.16, [0.3, 0.18, 0.1]); bx(f, 0, 0.04, -0.2, 0.025, 0.18, 0.32, STEEL); bx(f, 0, -0.04, -0.2, 0.027, 0.03, 0.3, [0.5, 0.08, 0.06]); return; }
    if (cat === "melee" || W[wn]?.type === "melee") { bx(f, 0, 0, 0.03, 0.035, 0.045, 0.11, [0.12, 0.1, 0.09]); bx(f, 0, 0.005, -0.13, 0.012, 0.04, 0.2, STEEL); return; }
    if (wn === "he" || W[wn]?.type === "nade") { bx(f, 0, 0.02, 0, 0.09, 0.11, 0.09, [0.25, 0.35, 0.2]); bx(f, 0, 0.09, 0, 0.04, 0.03, 0.04, [0.2, 0.2, 0.2]); return; }
    if (cat === "pistol") {
      const big = wn === "deagle" ? 1.2 : 1;
      bx(f, 0, 0.05, -0.07 * big, 0.05, 0.05, 0.2 * big, body); bx(f, 0, -0.03, 0, 0.045, 0.11, 0.06, POL);
      if (wn === "revolver") bx(f, 0, 0.04, -0.04, 0.065, 0.065, 0.07, MET);
      return;
    }
    if (wn === "minigun" || wn === "reaper") {
      bx(f, 0, 0.02, -0.12, 0.16, 0.16, 0.32, body);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + performance.now() / 300; bx(f, Math.cos(a) * 0.045, 0.02 + Math.sin(a) * 0.045, -0.5, 0.025, 0.025, 0.5, acc); }
      return;
    }
    if (wn === "guitar") { bx(f, 0, 0, 0, 0.22, 0.05, 0.18, body); bx(f, 0, 0, -0.32, 0.05, 0.03, 0.46, [0.25, 0.16, 0.1]); return; }
    // long guns: receiver, barrel, magazine, stock, sights
    bx(f, 0, 0.03, -0.08, 0.065, 0.09, 0.3, cat === "energy" ? [0.22, 0.23, 0.28] : POL);
    bx(f, 0, 0.035, -0.23 - len * 0.35, cat === "shotgun" ? 0.04 : 0.03, cat === "shotgun" ? 0.04 : 0.03, len * 0.7, acc);
    if (cat !== "shotgun" && cat !== "energy" && cat !== "heavy") bx(f, 0, -0.07, -0.13, 0.05, 0.13, 0.06, cat === "lmg" ? [0.27, 0.32, 0.19] : MET);
    if (cat === "shotgun") bx(f, 0, 0.0, -0.32, 0.055, 0.05, 0.16, body);
    if (cat === "energy") bx(f, 0, 0.09, -0.12, 0.03, 0.03, 0.26, wn === "tesla" ? [0.55, 0.8, 1] : [0.7, 0.5, 1]);
    bx(f, 0, 0.0, 0.14, 0.05, 0.09, 0.2, body);
    bx(f, 0, -0.05, -0.02, 0.04, 0.1, 0.05, POL);
    if (wScope(wn)) bx(f, 0, 0.12, -0.1, 0.045, 0.045, 0.24, MET);
  }

  /** Another player: two-part legs that step, a body that breathes and leans when running, a head that looks where they
   *  aim, arms that hold the weapon (and kick back when they shoot, swing when they cut), a flinch when hit. */
  function drawPlayer(q, dt, now) {
    const team = TEAM_COL[q.team] || [0.6, 0.6, 0.6];
    const sk = (SKINS[q.skin] || SKINS.classic).map(hexc), A = anim[q.id] || (anim[q.id] = { ph: 0, amp: 0, shot: 0, hurt: 0, hv: 0 });
    const mps = q.speed * 15, moving = mps > 0.4;
    A.amp += ((moving ? Math.min(1, mps / 5) : 0) - A.amp) * Math.min(1, dt * 8);
    A.ph += dt * (moving ? 3 + mps * 1.5 : 0);
    if (q.hurt && now - A.hurt > 300) A.hurt = now;
    const t = now / 1000, crouch = !!q.crouch, sw = Math.sin(A.ph) * 0.55 * A.amp;
    const flinch = Math.max(0, 1 - (now - A.hurt) / 260), shotK = Math.max(0, 1 - (now - A.shot) / (wMelee(q.w) ? 380 : 120));
    const thigh = crouch ? 1.15 : 0, shin = crouch ? -1.95 : 0, legL = 0.42;
    const hipY = crouch ? legL * (Math.cos(thigh) + Math.cos(thigh + shin)) + 0.04 : 0.84 + Math.abs(Math.cos(A.ph)) * 0.03 * A.amp;
    const R = root3(q.x, q.y, q.z, q.yaw);
    for (const side of [-1, 1]) {                                         // legs: the thigh swings, the knee bends on the step
      const a = thigh + sw * side, b = shin - Math.max(0, Math.sin(A.ph + (side > 0 ? 0 : Math.PI) + 1.3)) * 0.8 * A.amp;
      const th = fr(R, 0.11 * side, hipY, 0, a);
      bx(th, 0, -0.21, 0, 0.17, 0.44, 0.19, sk[1]);
      const sh = fr(th, 0, -legL, 0, b);
      bx(sh, 0, -0.2, 0, 0.16, 0.42, 0.18, mulc3(sk[1], 0.88));
      bx(sh, 0, -0.42, -0.04, 0.17, 0.07, 0.25, [0.13, 0.12, 0.11]);
    }
    const breathe = Math.sin(t * 2.1 + q.id) * 0.012, lean = A.amp * 0.16 + (crouch ? 0.25 : 0);
    const up = fr(R, 0, hipY, 0, -lean + flinch * 0.45);
    bx(up, 0, 0.31 + breathe, 0, 0.5, 0.62, 0.28, sk[0]);
    bx(up, 0, 0.03, 0, 0.52, 0.07, 0.3, mulc3(sk[1], 0.7));                // the belt
    const hd = fr(up, 0, 0.62 + breathe, 0, Math.max(-0.5, Math.min(0.5, q.pitch * 0.5)) + lean * 0.6 + flinch * 0.3);
    bx(hd, 0, 0.16, 0, 0.3, 0.3, 0.3, q.skin === "robot" ? [0.78, 0.82, 0.86] : [0.88, 0.69, 0.54]);
    bx(hd, 0.07, 0.18, -0.152, 0.05, 0.04, 0.01, [0.08, 0.08, 0.1]); bx(hd, -0.07, 0.18, -0.152, 0.05, 0.04, 0.01, [0.08, 0.08, 0.1]);
    bx(hd, 0, q.skin === "ninja" ? 0.16 : 0.31, 0, 0.34, q.skin === "ninja" ? 0.3 : 0.12, 0.34, sk[2]);
    if (q.skin === "ninja") bx(hd, 0, 0.18, -0.17, 0.3, 0.06, 0.02, [0.88, 0.69, 0.54]);
    // arms: both forward on a gun, the right one swings a blade; the weapon kicks back a little per shot
    const aim = Math.PI / 2 + q.pitch + lean, melee = wMelee(q.w), nade = q.w === "he" || W[q.w]?.type === "nade";
    let ra = aim - shotK * 0.25, rz = 0, la = aim - 0.1, lz = 0.55;
    if (melee) { const p = 1 - shotK; ra = shotK > 0 ? aim + 1.0 - p * 1.7 : aim + 0.25; rz = shotK > 0 ? -Math.sin(p * Math.PI) * (A.hv ? 1.1 : 0.7) : 0; la = 0.35 + sw * 0.4; lz = -0.15; }
    if (nade) { ra = aim + 0.3 - shotK; la = 0.3; lz = -0.1; }
    const ar = fr(up, 0.27, 0.56 + breathe, 0, ra, 0, rz);
    bx(ar, 0, -0.2, 0, 0.11, 0.42, 0.11, mulc3(sk[0], 0.85)); bx(ar, 0, -0.1, 0, 0.125, 0.08, 0.125, team); bx(ar, 0, -0.43, 0, 0.1, 0.09, 0.1, [0.88, 0.69, 0.54]);
    const al = fr(up, -0.27, 0.56 + breathe, 0, la, 0, lz);
    bx(al, 0, -0.2, 0, 0.11, 0.42, 0.11, mulc3(sk[0], 0.85)); bx(al, 0, -0.1, 0, 0.125, 0.08, 0.125, team); bx(al, 0, -0.43, 0, 0.1, 0.09, 0.1, [0.88, 0.69, 0.54]);
    if (q.w) weaponModel(fr(ar, 0, -0.44, 0.02 + shotK * 0.03, -Math.PI / 2), q.w, PVE.wskins?.[q.wsk]);
  }
  /** A player who fell: the figure topples (backward or forward), lies a few seconds and sinks. */
  function drawBody(b, now) {
    const age = (now - b.t0) / 1000, fall = Math.min(1, age / 0.55) ** 2 * (Math.PI / 2 - 0.08) * b.dir, sink = Math.max(0, age - 6) * 0.3;
    const sk = (SKINS[b.skin] || SKINS.classic).map(hexc), team = TEAM_COL[b.team] || [0.6, 0.6, 0.6];
    const R = root3(b.x, b.y - sink + Math.min(1, age / 0.55) * 0.12, b.z, b.yaw, 1, fall);
    for (const side of [-1, 1]) { const th = fr(R, 0.11 * side, 0.84, 0, 0.1 * side * b.dir); bx(th, 0, -0.42, 0, 0.17, 0.84, 0.19, sk[1]); }
    const up = fr(R, 0, 0.84, 0, -0.15 * b.dir);
    bx(up, 0, 0.31, 0, 0.5, 0.62, 0.28, sk[0]);
    bx(up, 0, 0.78, 0, 0.3, 0.3, 0.3, b.skin === "robot" ? [0.78, 0.82, 0.86] : [0.88, 0.69, 0.54]); bx(up, 0, 0.93, 0, 0.34, 0.12, 0.34, sk[2]);
    for (const side of [-1, 1]) { const a = fr(up, 0.27 * side, 0.56, 0, 0.6 + b.dir * 0.8, 0, side * 0.5); bx(a, 0, -0.2, 0, 0.11, 0.42, 0.11, mulc3(sk[0], 0.85)); bx(a, 0, -0.1, 0, 0.125, 0.08, 0.125, team); }
  }
  // ---------- my movement ----------
  function hits(x, y, z) {
    for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3], [0, 0]]) if (groundAt(x + dx, z + dz) > y + 0.01) return true;
    return false;
  }
  const floorUnder = (x, z) => Math.max(...[[-0.29, -0.29], [0.29, -0.29], [-0.29, 0.29], [0.29, 0.29]].map(([dx, dz]) => groundAt(x + dx, z + dz)));
  function physics(dt) {
    const alive = ME?.alive && !ME.down, frozen = !S || S.ph === "freeze" || S.ph === "starting";
    if (!alive) return;
    const w = ME.w[ME.slot] || "knife";
    let speed = wSpeed(w);
    if (scoped) speed = 2.5;
    if (MODE === "pve") speed *= ME.spd || 1;
    P.crouch = keys.has("ControlLeft") || keys.has("ControlRight") || keys.has("KeyC");
    if (keys.has("ShiftLeft")) speed *= 0.52;
    if (P.crouch) speed *= 0.42;
    let mx = 0, mz = 0;
    if (!frozen && !chatOpen) {
      if (keys.has("KeyW")) mz -= 1; if (keys.has("KeyS")) mz += 1; if (keys.has("KeyA")) mx -= 1; if (keys.has("KeyD")) mx += 1;
      if (touch.on && (touch.mx || touch.mz)) { mx = touch.mx; mz = touch.mz; }        // the stick: as far as it is pushed
    }
    const n = Math.max(1, Math.hypot(mx, mz)), c = Math.cos(P.yaw), s = Math.sin(P.yaw);
    const wx = (mx * c - mz * s) / n * speed, wz = (mx * s + mz * c) / n * speed;
    const acc = P.ground ? 14 : 2.5;
    P.vel[0] += (wx - P.vel[0]) * Math.min(1, acc * dt); P.vel[2] += (wz - P.vel[2]) * Math.min(1, acc * dt);
    if (keys.has("Space") && P.ground && !frozen && !chatOpen) { P.vel[1] = 6.4; P.ground = false; }
    P.vel[1] -= 18 * dt;
    for (const ax of [0, 2]) {                                   // one axis at a time, stepping up one block when on the ground
      const np = [...P.pos]; np[ax] += P.vel[ax] * dt;
      if (!hits(np[0], P.pos[1], np[2])) { P.pos[ax] = np[ax]; continue; }
      const up = floorUnder(np[0], np[2]);
      if (P.ground && up - P.pos[1] <= UNIT + 0.01 && !hits(np[0], up, np[2])) { P.pos[ax] = np[ax]; stepOff -= up - P.pos[1]; P.pos[1] = up; continue; }
      P.vel[ax] = 0;
    }
    P.pos[1] += P.vel[1] * dt;
    const g = floorUnder(P.pos[0], P.pos[2]);
    if (P.pos[1] <= g) {
      if (!P.ground && P.vel[1] < -9) sound("land");
      if (!P.ground && P.vel[1] < -3) vm.land = Math.min(0.13, vm.land - P.vel[1] * 0.011);      // the weapon and the view dip on landing
      P.pos[1] = g; P.vel[1] = 0; P.ground = true;
    } else P.ground = P.pos[1] - g < 0.02;
    // the eye follows the body exactly in the air (shots start where the camera is); only crouching and steps are smoothed
    eyeH += ((P.crouch ? 1.2 : 1.62) - eyeH) * Math.min(1, dt * 14);
    stepOff *= Math.max(0, 1 - dt * 12);
    P.eyeY = P.pos[1] + eyeH + stepOff - vm.land * 0.3;
    const hs = Math.hypot(P.vel[0], P.vel[2]);
    if (hs > 3 && P.ground && !keys.has("ShiftLeft") && !P.crouch) { P.walkT += dt * hs; if (P.walkT > 2.1) { P.walkT = 0; sound("step"); } }
  }
  function sendState() { lastSend = performance.now(); send({ t: "st", p: P.pos.map((x) => +x.toFixed(3)), a: [+P.yaw.toFixed(3), +P.pitch.toFixed(3)], c: P.crouch ? 1 : 0 }); }

  // ---------- shooting ----------
  /** A shot (or a cut; heavy: a slower, harder cut on RMB that lunges forward). Everything starts from the camera as it
   *  is drawn at this moment, so a shot while jumping or falling leaves from the barrel you see. */
  function fire(now, heavy = false) {
    if (!ME?.alive || ME.down || buyOpen || chatOpen || !S || S.ph === "freeze" || S.ph === "starting") return;
    const w = ME.w[ME.slot]; if (!w) return;
    const spec = W[w], melee = wMelee(w);
    heavy = heavy && melee;
    let rate = spec.rate * (ME.boost?.rapid ? 0.66 : 1) * (ME.boost?.adren ? 0.7 : 1) * (heavy ? 1.6 : 1);
    if (spec.spin) {
      if (now - lastFire > 350) spinStart = now;
      const spun = (now - spinStart) / 1000;
      rate *= spun < spec.spin * 0.5 ? 3 : spun < spec.spin ? 1.8 : 1;
      Y.apps.bp_pve?.spinning?.(now);
    }
    if (ME.rl > 0 || now - lastFire < rate * 1000) return;
    if (w === "he") {
      const f = fwd(P.yaw, P.pitch);
      send({ t: "nade", v: [f[0] * 15, f[1] * 15 + 3, f[2] * 15] }); lastFire = now; sound("throw"); kickAnim = 1; return;
    }
    const am = localAmmo ?? ME.am;
    if (spec.mag && am[0] <= 0) { sound("empty"); lastFire = now; send({ t: "reload" }); return; }
    lastFire = now;
    if (spec.mag) localAmmo = [am[0] - 1, am[1]];
    if (heavy && P.ground) {                                                // the lunge of a heavy cut
      const f = fwd(P.yaw, 0), boost = spec.dash ? 7 : 4.5;
      P.vel[0] += f[0] * boost; P.vel[2] += f[2] * boost;
      const hsp = Math.hypot(P.vel[0], P.vel[2]); if (hsp > 11.5) { P.vel[0] *= 11.5 / hsp; P.vel[2] *= 11.5 / hsp; }
    }
    sendState();                                                            // the server checks the shot against where I am now
    const hs = Math.hypot(P.vel[0], P.vel[2]);
    let sp = wSpread(w) * (1 + (hs > 1 ? hs / 2 : 0) + (P.ground ? 0 : 4)) * (P.crouch ? 0.6 : 1) + recoil * 0.004;
    if (wScope(w) && scoped) sp = 0.0015 * (1 + hs);
    if (wScope(w) && !scoped) sp = Math.max(sp, 0.06);
    const f = fwd(P.yaw, P.pitch), rnd = () => (Math.random() * 2 - 1) * sp;
    const d = [f[0] + rnd(), f[1] + rnd(), f[2] + rnd()];
    const o = [P.pos[0], P.eyeY, P.pos[2]];
    send({ t: "fire", o: o.map((x) => +x.toFixed(3)), d: d.map((x) => +x.toFixed(4)), ...(heavy ? { hv: 1 } : {}) });
    if (!melee) {
      P.pitch = Math.min(1.45, P.pitch + wKick(w) * (0.7 + Math.random() * 0.6));
      P.yaw += (Math.random() - 0.5) * wKick(w) * 0.5;
      vm.kick = Math.min(1.6, vm.kick + 0.45 + wKick(w) * 9);
    }
    recoil = Math.min(12, recoil + (wAuto(w) ? 1 : 2));
    kickAnim = 1; vm.heavy = heavy; flashUntil = now + 50;
    if (!melee && (!spec.type || spec.type === "ray" || spec.type === "pellets")) {
      const n = Math.hypot(...d), dd = d.map((x) => x / n), L = wallDist(o, dd, spec.range);
      // the tracer keeps to the barrel while it flies (the start is worked out again every frame from the camera)
      tracers.push({ own: w, b: o.map((x, i) => x + dd[i] * L), t0: now, until: now + Math.max(60, Math.min(140, L * 2.2)) });
    }
    if (melee) heavyAt = now;
    sound(gunSound(w), 0);
    if (MODE === "pve") Y.apps.bp_pve?.onFire?.(api, w);
    if (wScope(w)) scoped = false;
  }
  // ---------- network ----------
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  function connect() {
    const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + `/api/blockpost/ws?mode=${encodeURIComponent(sel.mode)}&map=${encodeURIComponent(sel.map)}&skin=${encodeURIComponent(skin)}`;
    ws = new WebSocket(url);
    ws.onmessage = (e) => onMsg(JSON.parse(e.data));
    ws.onclose = (e) => { if (!root) return; ws = null; lobby(e.code === 4402 ? T("bp.need_nick") : e.code === 4404 ? T("bp.no_access") : e.code === 1000 ? "" : T("bp.lost")); };
  }
  function onMsg(m) {
    const now = performance.now();
    if (m.t === "hello") { myId = m.id; MAP = m.map; UNIT = m.unit; W = m.weapons; GEAR = m.gear; MODE = m.mode || "pvp"; PVE = m.pve || {}; PROPS = m.props || []; ATMO = m.atmo || {}; PAL = m.pal || {}; buildMap(); return; }
    if (MODE === "pve" && Y.apps.bp_pve?.onMsg?.(m, api)) return;
    if (m.t === "full") return lobby(T(m.why === "twice" ? "bp.twice" : "bp.full"));
    if (m.t === "wave") { centerText(T(m.boss ? "bp.wave_boss" : "bp.wave_n", { n: m.n }), 2500); sound("lose"); return; }
    if (m.t === "wave_end") { centerText(T("bp.wave_done", { n: m.n, b: m.bonus }), 3000); sound("win"); return; }
    if (m.t === "gameover") { overTable = m; centerText(T("bp.gameover", { n: m.wave }), 9000); sound("lose"); return; }
    if (m.t === "got" && (m.m || m.a || m.am || m.n || m.u)) {
      const parts = [m.m ? `+$${m.m}` : "", m.a ? T("bp.got_armor", { n: m.a }) : "", m.am ? T("bp.pd_ammo") : "", m.n ? T("bp.got_nades", { n: m.n }) : "", m.u ? T("bp.p_upgrade") : ""].filter(Boolean);
      centerText(T(`bp.p_${m.k}`), 2200); note(T(`bp.p_${m.k}`) + ": " + parts.join(" · ")); sound("head"); return;
    }
    if (m.t === "got") { note(T(`bp.p_${m.k}`) + " · " + T(`bp.pd_${m.k}`)); sound(m.k === "plate" || m.k === "armor" ? "clank" : "head"); return; }
    if (m.t === "zdead") return;
    if (m.t === "s") {
      m.at = now; snaps.push(m); if (snaps.length > 8) snaps.shift();
      const was = ME;
      S = m; ME = m.me;
      if (!was || was.alive !== ME.alive) { if (ME.alive) { scoped = false; } }
      if (localAmmo && (ME.am[0] <= localAmmo[0] || now - lastFire > 400)) localAmmo = null;
      if (ME.alive && was && !was.alive) P.vel = [0, 0, 0];
      const wn = ME.w[ME.slot] || "";
      if (wn !== vm.lastW) { vm.lastW = wn; vm.switchT = now; vm.rlEnd = 0; scoped = false; }        // a new weapon comes up from below
      if (ME.rl > 0 && !(vm.rlEnd > now)) { vm.rlStart = now; vm.rlEnd = now + ME.rl * 1000; }       // the reload animation runs on my clock
      if (!(ME.rl > 0)) vm.rlEnd = 0;
      for (const q of m.ps || []) {                                       // players who just fell topple over where they stood
        if (wasAlive[q[0]] && !q[2] && q[0] !== myId && lastPose[q[0]]) {
          const lp = lastPose[q[0]];
          bodies.push({ x: lp.x, y: lp.y, z: lp.z, yaw: lp.yaw, skin: lp.skin, team: lp.team, t0: now, dir: Math.random() < 0.6 ? 1 : -1 });
          if (bodies.length > 12) bodies.shift();
        }
        wasAlive[q[0]] = q[2];
      }
      if (S.ph === "planted" && S.b.p) { const iv = Math.max(0.12, Math.min(1, S.tl / 35)); if (now - beepAt > iv * 1000) { beepAt = now; sound("beep", dist3(S.b.p)); } }
      return;
    }
    if (m.t === "pos") { P.pos = [...m.p]; P.vel = [0, 0, 0]; if (m.sp) { P.yaw = m.yaw; P.pitch = 0; eyeH = 1.62; stepOff = 0; P.eyeY = P.pos[1] + 1.62; } return; }
    if (m.t === "shot") {                                                 // someone else fired: their figure kicks or swings, a tracer from their barrel
      const A = anim[m.id] || (anim[m.id] = { ph: 0, amp: 0, shot: 0, hurt: 0, hv: 0 }); A.shot = now; A.hv = m.hv || 0;
      const e = m.e?.[0], ty = W[m.w]?.type, q = lastPose[m.id];
      if (e && !wMelee(m.w) && (!ty || ty === "ray" || ty === "pellets")) {
        const yaw = q ? q.yaw : 0, a = [m.o[0] + Math.cos(yaw) * 0.22, m.o[1] - 0.3, m.o[2] + Math.sin(yaw) * 0.22];
        for (const end of m.e.slice(0, 3)) tracers.push({ a, b: end, t0: now, until: now + Math.max(50, Math.min(130, Math.hypot(end[0] - a[0], end[1] - a[1], end[2] - a[2]) * 2.2)) });
      }
      sound(gunSound(m.w), dist3(m.o)); return;
    }
    if (m.t === "picked") { note(T("bp.picked", { w: T(`bp.w_${m.w}`) })); sound("clank"); return; }
    if (m.t === "hit") { hitMark = now + 180; sound(m.k ? "kill" : m.hs ? "head" : "hit"); return; }
    if (m.t === "hurt") { hurtFlash = now + 350; hurtFrom = m.from; return; }
    if (m.t === "kill") { feed.push({ ...m, until: now + 6000 }); if (feed.length > 6) feed.shift(); return; }
    if (m.t === "boom") { booms.push({ p: m.p, t0: now, small: m.small }); sound(m.small ? "nade" : "boom", dist3(m.p)); shake = Math.max(shake, Math.max(0, 1 - dist3(m.p) / (m.small ? 12 : 30))); return; }
    if (m.t === "round") { centerText(T("bp.round_n", { n: m.n }), 2000); return; }
    if (m.t === "end") { centerText(T(`bp.win_${m.w}`) + " · " + T(`bp.why_${m.why}`), 4500); sound(ME && m.w === ME.team ? "win" : "lose"); return; }
    if (m.t === "match") { matchTable = m; centerText(T(`bp.match_${m.w}`), 9000); return; }
    if (m.t === "msg") { if (m.k === "planted") centerText(T("bp.m_planted"), 2500); else note(T(`bp.m_${m.k}`, { n: m.n || "" })); return; }
    if (m.t === "say") { note(`${m.tm ? "[" + T("bp.team") + "] " : ""}${m.n}: ${m.x}`, m.team); return; }
  }
  const dist3 = (p) => Math.hypot(p[0] - P.pos[0], (p[1] || 0) - P.pos[1], p[2] - P.pos[2]);
  function centerText(t, ms) { center = t; centerUntil = performance.now() + ms; }
  function note(t, team) { msgs.push({ t, team, until: performance.now() + 7000 }); if (msgs.length > 6) msgs.shift(); }

  // ---------- sound (made here, no files) ----------
  function sound(kind, dist = 0) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const vol = Math.max(0, 1 - dist / 60) * 0.5;
      if (vol <= 0.01) return;
      const t0 = actx.currentTime, g = actx.createGain(), noise = (len) => { const b = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2; const s = actx.createBufferSource(); s.buffer = b; return s; };
      const tone = (f, len, type = "sine", v = 0.2) => { const o = actx.createOscillator(), gg = actx.createGain(); o.type = type; o.frequency.value = f; gg.gain.setValueAtTime(v * vol, t0); gg.gain.exponentialRampToValueAtTime(0.0001, t0 + len); o.connect(gg).connect(actx.destination); o.start(t0); o.stop(t0 + len); };
      const GUN = { pistol: [1800, 0.12], deagle: [900, 0.2], smg: [2200, 0.08], shotgun: [700, 0.3], rifle: [1300, 0.14], sniper: [600, 0.4], knife: [4000, 0.05] };
      if (GUN[kind]) {
        const [f, len] = GUN[kind], s = noise(len), fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = dist ? f * 0.5 : f;
        g.gain.value = vol * (kind === "knife" ? 0.3 : 0.9); s.connect(fl).connect(g).connect(actx.destination); s.start(t0);
        if (kind === "knife") return;
        const th = actx.createOscillator(), tg = actx.createGain();             // the body of the shot
        th.type = "sine"; th.frequency.setValueAtTime(kind === "sniper" || kind === "shotgun" || kind === "deagle" ? 120 : 170, t0); th.frequency.exponentialRampToValueAtTime(45, t0 + 0.16);
        tg.gain.setValueAtTime(vol * (kind === "sniper" ? 0.9 : 0.55), t0); tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        th.connect(tg).connect(actx.destination); th.start(t0); th.stop(t0 + 0.22);
        const tail = noise(len * 3.2), tf = actx.createBiquadFilter(), tg2 = actx.createGain();   // the echo off the walls
        tf.type = "lowpass"; tf.frequency.value = 900; tg2.gain.value = vol * 0.18;
        tail.connect(tf).connect(tg2).connect(actx.destination); tail.start(t0 + 0.03); return;
      }
      if (kind === "groan") {                                                  // a zombie: a low voice through a throat
        const o = actx.createOscillator(), lfo = actx.createOscillator(), lg = actx.createGain(), bp = actx.createBiquadFilter(), gg = actx.createGain(), f0 = 70 + Math.random() * 50, len = 0.9 + Math.random() * 0.8;
        o.type = "sawtooth"; o.frequency.setValueAtTime(f0, t0); o.frequency.linearRampToValueAtTime(f0 * (0.7 + Math.random() * 0.2), t0 + len);
        lfo.frequency.value = 5 + Math.random() * 4; lg.gain.value = 6; lfo.connect(lg).connect(o.frequency);
        bp.type = "bandpass"; bp.frequency.value = 420 + Math.random() * 300; bp.Q.value = 3;
        gg.gain.setValueAtTime(0.0001, t0); gg.gain.exponentialRampToValueAtTime(0.12 * vol, t0 + 0.15); gg.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        o.connect(bp).connect(gg).connect(actx.destination); o.start(t0); lfo.start(t0); o.stop(t0 + len); lfo.stop(t0 + len); return;
      }
      if (kind === "boom" || kind === "nade") { const s = noise(kind === "boom" ? 1.4 : 0.7), fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 380; g.gain.value = vol * 1.6; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "step") { const s = noise(0.05), fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 500; g.gain.value = 0.12; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "land") return tone(90, 0.12, "triangle", 0.3);
      if (kind === "hit") return tone(1300, 0.05, "square", 0.08);
      if (kind === "head") return tone(1900, 0.08, "square", 0.1);
      if (kind === "kill") { tone(880, 0.1, "sine", 0.2); setTimeout(() => sound("hit"), 90); return; }
      if (kind === "empty") return tone(2400, 0.03, "square", 0.05);
      if (kind === "beep") return tone(1500, 0.08, "square", 0.12);
      if (kind === "throw") return tone(300, 0.1, "triangle", 0.1);
      if (kind === "flame") { if (performance.now() - flameSound < 220) return; flameSound = performance.now(); const s = noise(0.3), fl = actx.createBiquadFilter(); fl.type = "bandpass"; fl.frequency.value = 600; g.gain.value = vol * 0.6; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "rotor") { const s = noise(0.09), fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 160; g.gain.value = vol * 1.2; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "zap") { const o = actx.createOscillator(), gg = actx.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(1800, t0); o.frequency.exponentialRampToValueAtTime(300, t0 + 0.14); gg.gain.setValueAtTime(0.1 * vol, t0); gg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15); o.connect(gg).connect(actx.destination); o.start(t0); o.stop(t0 + 0.15); return; }
      if (kind === "plasma") { tone(220, 0.35, "sawtooth", 0.14); return tone(660, 0.18, "square", 0.06); }
      if (kind === "gl") { const s = noise(0.18), fl = actx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 300; g.gain.value = vol * 1.1; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "guitar") { for (const f of [164.8, 207.7, 246.9, 329.6]) tone(f, 0.6, "sawtooth", 0.05); return; }
      if (kind === "crit") { tone(2600, 0.06, "square", 0.08); return tone(1700, 0.12, "triangle", 0.1); }
      if (kind === "roar") { const o = actx.createOscillator(), gg = actx.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(140, t0); o.frequency.linearRampToValueAtTime(70, t0 + 1.1); gg.gain.setValueAtTime(0.16 * vol, t0); gg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1); o.connect(gg).connect(actx.destination); o.start(t0); o.stop(t0 + 1.1); return; }
      if (kind === "clank") { tone(3100, 0.05, "square", 0.06); return tone(2300, 0.09, "triangle", 0.08); }
      if (kind === "splat") { const s = noise(0.18), fl = actx.createBiquadFilter(); fl.type = "bandpass"; fl.frequency.value = 900; g.gain.value = vol * 0.8; s.connect(fl).connect(g).connect(actx.destination); s.start(t0); return; }
      if (kind === "scream") { const o = actx.createOscillator(), gg = actx.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(260, t0 + 0.9); gg.gain.setValueAtTime(0.12 * vol, t0); gg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9); o.connect(gg).connect(actx.destination); o.start(t0); o.stop(t0 + 0.9); return; }
      if (kind === "win") { tone(660, 0.2); setTimeout(() => tone(880, 0.3), 160); return; }
      if (kind === "lose") { tone(330, 0.3); return; }
    } catch (e) { /* no sound */ }
  }

  // ---------- one frame ----------
  let lastT = 0;
  let nextGroan = 0;
  const musicOn = () => { try { return localStorage.getItem("yanos-bp-music") !== "0"; } catch (e) { return true; } };
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ts - (lastT || ts)) / 1000); lastT = ts;
    if (!gl || !MAP || !mapBuf) return;
    const now = performance.now();
    physics(dt);
    if (firing && ME?.alive && wAuto(ME.w[ME.slot])) fire(now);             // automatic weapons keep firing while the button is down
    if (MODE === "pve" && now > nextGroan) {
      nextGroan = now + 1800 + Math.random() * 2600;
      const zs = interpZ().filter((q) => q.hp > 0).map((q) => [q, dist3([q.x, q.y, q.z])]).filter(([, dd]) => dd < 26).sort((a, b) => a[1] - b[1]);
      if (zs.length) sound("groan", zs[Math.floor(Math.random() * Math.min(3, zs.length))][1]);
    }
    recoil = Math.max(0, recoil - dt * 9); kickAnim = Math.max(0, kickAnim - dt * 8); shake = Math.max(0, shake - dt * 2);
    if (ME?.alive && now - lastSend > 50) sendState();
    render(dt, now);
    drawHud(now);
  }
  function camera() {
    if (ME?.alive) return { eye: [P.pos[0], ME.down ? P.pos[1] + 0.45 : P.eyeY, P.pos[2]], yaw: P.yaw, pitch: ME.down ? Math.min(P.pitch, 0.3) : P.pitch, own: true };
    const mates = interp().filter((q) => q.alive && q.team === ME?.team && q.id !== myId);
    if (mates.length) { const q = mates[specIdx % mates.length]; return { eye: [q.x, q.y + (q.crouch ? 1.2 : 1.62), q.z], yaw: q.yaw, pitch: q.pitch, own: false, who: q.nick }; }
    const t = performance.now() / 9000;
    return { eye: [MAP[0].length / 2 + Math.cos(t) * 16, 22, MAP.length / 2 + Math.sin(t) * 16], yaw: -t - Math.PI / 2 + Math.PI, pitch: -0.9, own: false };
  }
  let VPm = null, camNow = null;
  // ---------- things on the ground: real little models that float, turn and glow ----------
  const ITEM_GLOW = { medkit: [1, 0.3, 0.3], armor: [0.35, 0.6, 1], plate: [0.45, 0.7, 1], ammo: [0.95, 0.8, 0.35], ammo_crate: [0.95, 0.8, 0.35], money: [0.4, 1, 0.5],
    damage: [1, 0.5, 0.15], rapid: [1, 0.9, 0.2], maxhp: [1, 0.4, 0.7], upgrade: [1, 0.7, 0.15], stash: [1, 0.8, 0.4], supply: [0.5, 0.75, 1] };
  const STATIC_ITEM = new Set(["stash", "supply", "ammo_crate"]);
  const BRASS = [0.85, 0.66, 0.25];
  /** The items on the ground now: [{id, kind, x, y, z, rar, taken}] — survival drops and gifts, or weapons in a match. */
  function groundItems() {
    const out = [];
    for (const it of S?.pk || []) out.push({ id: it[0], kind: it[1], x: it[2], y: it[3], z: it[4], rar: it[5] || "", taken: Array.isArray(it[6]) && it[6].includes(myId) });
    for (const it of S?.gi || []) out.push({ id: it[0], kind: "w:" + it[1], x: it[2], y: it[3], z: it[4], rar: "", taken: false, pvp: true });
    return out;
  }
  function drawItem(it, now, glows) {
    const t = now / 1000, k = it.kind, stat = STATIC_ITEM.has(k);
    const yy = it.y + (stat ? 0 : 0.5 + Math.sin(t * 2.4 + it.id) * 0.07), rot = stat ? it.id * 0.7 : t * 1.3 + it.id;
    const f = root3(it.x, yy, it.z, rot);
    let gc = ITEM_GLOW[k];
    if (k.startsWith("w:")) {                                               // a weapon: lying flat in the air, turning
      const wn = k.slice(2), len = gunLen(wn);
      weaponModel(fr(f, 0, 0, len * 0.35, 0, 0, 0.25), wn);
      gc = rgbOf(RARC[it.rar || W[wn]?.rar || "common"] || RARC.common);
    } else if (k === "medkit") {
      bx(f, 0, 0, 0, 0.44, 0.3, 0.32, [0.92, 0.93, 0.95]); bx(f, 0, 0.16, 0, 0.18, 0.04, 0.07, [0.5, 0.52, 0.55]);
      for (const zz of [-0.165, 0.165]) { bx(f, 0, 0, zz, 0.09, 0.22, 0.01, [0.85, 0.15, 0.15]); bx(f, 0, 0, zz, 0.24, 0.08, 0.01, [0.85, 0.15, 0.15]); }
    } else if (k === "armor") {
      bx(f, 0, 0, 0, 0.42, 0.46, 0.16, [0.3, 0.42, 0.56]); bx(f, 0, 0, -0.085, 0.12, 0.44, 0.02, [0.24, 0.34, 0.46]);
      for (const sx of [-0.13, 0.13]) { bx(f, sx, 0.27, 0, 0.09, 0.08, 0.17, [0.22, 0.3, 0.4]); bx(f, sx * 0.8, -0.1, -0.09, 0.12, 0.12, 0.02, [0.38, 0.52, 0.68]); }
    } else if (k === "plate") {
      bx(f, 0, 0, 0, 0.44, 0.52, 0.06, [0.42, 0.56, 0.76]); bx(f, 0, 0, -0.035, 0.34, 0.42, 0.012, [0.6, 0.74, 0.92]);
      for (const [px, py] of [[-0.17, 0.21], [0.17, 0.21], [-0.17, -0.21], [0.17, -0.21]]) bx(f, px, py, -0.04, 0.04, 0.04, 0.02, [0.85, 0.9, 0.96]);
      bx(f, 0, 0.02, -0.045, 0.12, 0.03, 0.01, [0.3, 0.42, 0.6]); bx(f, 0, 0.02, -0.045, 0.03, 0.12, 0.01, [0.3, 0.42, 0.6]);
    } else if (k === "ammo" || k === "ammo_crate") {
      const s = k === "ammo_crate" ? 1.8 : 1, g = fr(f, 0, k === "ammo_crate" ? 0.22 : 0, 0);
      bx(g, 0, 0, 0, 0.42 * s, 0.24 * s, 0.28 * s, [0.33, 0.4, 0.22]); bx(g, 0, 0.13 * s, 0, 0.44 * s, 0.03, 0.3 * s, [0.27, 0.33, 0.18]);
      bx(g, 0, 0, -0.142 * s, 0.2 * s, 0.06 * s, 0.01, [0.85, 0.75, 0.3]);
      for (let i = 0; i < 3; i++) { bx(g, (-0.1 + i * 0.1) * s, 0.2 * s, 0, 0.05, 0.12, 0.05, BRASS); bx(g, (-0.1 + i * 0.1) * s, 0.28 * s, 0, 0.035, 0.04, 0.035, [0.75, 0.5, 0.25]); }
    } else if (k === "money") {
      bx(f, 0, -0.05, 0, 0.4, 0.05, 0.22, [0.22, 0.5, 0.28]); bx(f, 0.02, 0, 0.01, 0.4, 0.05, 0.22, [0.3, 0.62, 0.36]); bx(f, -0.02, 0.05, -0.01, 0.4, 0.05, 0.22, [0.38, 0.72, 0.44]);
      bx(f, 0, 0, 0, 0.08, 0.16, 0.235, [0.92, 0.86, 0.6]);
    } else if (k === "damage" || k === "rapid") {
      const c = k === "damage" ? [0.85, 0.3, 0.1] : [0.95, 0.8, 0.15];
      bx(f, 0, 0, 0, 0.26, 0.4, 0.26, c); bx(f, 0, 0.23, 0, 0.14, 0.06, 0.14, [0.18, 0.18, 0.2]); bx(f, 0, 0, 0, 0.27, 0.08, 0.27, k === "damage" ? [1, 0.8, 0.3] : [0.2, 0.2, 0.22]);
    } else if (k === "maxhp") {
      const h = fr(f, 0, -0.03, 0, 0, 0, Math.PI / 4), pink = [0.9, 0.33, 0.48];
      bx(h, 0, 0, 0, 0.22, 0.22, 0.12, pink); bx(h, 0, 0.11, 0, 0.22, 0.1, 0.12, pink); bx(h, -0.11, 0, 0, 0.1, 0.22, 0.12, pink);
      bx(f, 0, 0.02, -0.07, 0.04, 0.14, 0.01, [1, 1, 1]); bx(f, 0, 0.02, -0.07, 0.14, 0.04, 0.01, [1, 1, 1]);
    } else if (k === "upgrade") {
      bx(f, 0, 0, 0, 0.4, 0.28, 0.3, [0.22, 0.24, 0.28]); bx(f, 0, 0.1, 0, 0.41, 0.05, 0.31, [1, 0.7, 0.15]);
      bx(f, 0, 0.24, 0, 0.06, 0.14, 0.06, [1, 0.85, 0.4]); bx(f, 0, 0.31, 0, 0.18, 0.05, 0.06, [1, 0.85, 0.4]);
    } else if (k === "stash") {
      bx(f, 0, 0.2, 0, 0.8, 0.4, 0.5, [0.48, 0.32, 0.19]); bx(f, 0, 0.45, 0, 0.82, 0.12, 0.52, [0.4, 0.26, 0.15]);
      bx(f, 0, 0.36, -0.26, 0.1, 0.12, 0.02, [0.85, 0.66, 0.23]); bx(f, -0.3, 0.25, -0.255, 0.06, 0.44, 0.02, [0.3, 0.3, 0.32]); bx(f, 0.3, 0.25, -0.255, 0.06, 0.44, 0.02, [0.3, 0.3, 0.32]);
    } else if (k === "supply") {
      bx(f, 0, 0.35, 0, 0.8, 0.7, 0.8, [0.2, 0.42, 0.7]); bx(f, 0, 0.35, 0, 0.82, 0.12, 0.82, [0.85, 0.85, 0.85]); bx(f, 0, 0.35, 0, 0.12, 0.72, 0.82, [0.85, 0.85, 0.85]);
    } else {
      bx(f, 0, 0, 0, 0.34, 0.34, 0.34, PICK_COL[k] || [1, 1, 1]);
    }
    if (gc) glows.push([it.x, it.y, it.z, gc, stat ? 1.4 : 1, it.id]);
  }
  function drawGlows(glows, now) {
    if (!glows.length) return;
    gl.disable(gl.CULL_FACE);
    for (const [x, y, z, c, s, id] of glows) {
      const p = 0.75 + 0.25 * Math.sin(now / 260 + id), r0 = root3(x, y + 0.02, z, now / 1400 + id);
      glowOn(0.16 * p); bx(r0, 0, 0, 0, 0.95 * s, 0.012, 0.95 * s, c); bx(r0, 0, 0, 0, 0.62 * s, 0.014, 0.62 * s, c);
      glowOn(0.05 * p); bx(r0, 0, 0.55, 0, 0.55 * s, 1.1, 0.55 * s, c); bx(r0, 0, 0.45, 0, 0.36 * s, 0.9, 0.36 * s, c);
    }
    glowOff();
    gl.enable(gl.CULL_FACE);
  }

  // ---------- the weapon in hand: how it moves ----------
  /** The hand's motion as one matrix for every part of the view model (turns around the grip). */
  function vmUpdate(dt, now) {
    const hs = Math.hypot(P.vel[0], P.vel[2]), moving = P.ground && hs > 0.6;
    vm.bobA += ((moving ? Math.min(1, hs / 5) : 0) - vm.bobA) * Math.min(1, dt * 8);
    vm.bobT += dt * (2.2 + hs * 1.3);
    let dy = P.yaw - vm.lastYaw; dy = (dy + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const dp = P.pitch - vm.lastPitch; vm.lastYaw = P.yaw; vm.lastPitch = P.pitch;
    const k = Math.min(1, dt * 9), ddt = Math.max(dt, 0.004);
    vm.swayX += (Math.max(-0.06, Math.min(0.06, -dy / ddt * 0.01)) - vm.swayX) * k;
    vm.swayY += (Math.max(-0.05, Math.min(0.05, -dp / ddt * 0.01)) - vm.swayY) * k;
    vm.kick *= Math.exp(-dt * 13); vm.land *= Math.exp(-dt * 7);
    const breathe = Math.sin(now / 820) * 0.0045 * (1 - vm.bobA);
    let x = Math.sin(vm.bobT) * 0.016 * vm.bobA + vm.swayX * 0.4, y = -Math.abs(Math.cos(vm.bobT)) * 0.014 * vm.bobA + breathe + vm.swayY * 0.35 - vm.land * 0.55;
    if (!P.ground) y += Math.max(-0.035, Math.min(0.03, -P.vel[1] * 0.004));        // the weapon rises a little falling, sinks jumping
    let z = vm.kick * 0.055, rx = vm.kick * 0.13 - vm.swayY * 0.8, ry = vm.swayX * 1.2, rz = vm.swayX * 1.4 + Math.sin(vm.bobT) * 0.02 * vm.bobA;
    if (vm.rlEnd > now) {                                                       // reload: down, tilted, and back up
      const p = Math.min(1, (now - vm.rlStart) / Math.max(1, vm.rlEnd - vm.rlStart)), a = Math.sin(p * Math.PI), jig = p > 0.45 && p < 0.65 ? Math.sin((p - 0.45) * Math.PI * 10) * 0.02 : 0;
      y -= a * 0.15 + jig; rx -= a * 0.45; rz += a * 0.55; x -= a * 0.03;
    }
    const sw = Math.max(0, 1 - (now - vm.switchT) / 260);                       // a new weapon comes up from below
    y -= sw * sw * 0.3; rx -= sw * 0.6;
    const pv = [0.2, -0.26, -0.36];
    VMmat = mul(mul(mul(mul(mul(mT(pv[0] + x, pv[1] + y, pv[2] + z), mRy(ry)), mRx(rx)), mRz(rz)), mT(-pv[0], -pv[1], -pv[2])), IDENT);
  }
  /** A melee swing in the view: wind up to the right, cut across down to the left, back to rest (heavy: bigger, slower). */
  function meleePose(p, heavy) {
    const REST = [0.27, -0.27, -0.4, 0.75, -0.35, 0.3], K0 = heavy ? [0.42, 0.0, -0.26, 1.6, 0.7, -0.5] : [0.36, -0.08, -0.32, 1.25, 0.5, -0.4];
    const K1 = heavy ? [-0.22, -0.4, -0.5, -0.1, -1.5, 1.0] : [-0.12, -0.33, -0.46, 0.1, -1.3, 0.9];
    const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), ease = (k) => k * k * (3 - 2 * k);
    if (p >= 1 || p < 0) return REST;
    if (p < 0.18) return lerp(REST, K0, ease(p / 0.18));
    if (p < 0.5) return lerp(K0, K1, ((p - 0.18) / 0.32) ** 1.6);
    return lerp(K1, REST, ease((p - 0.5) / 0.5));
  }
  function render(dt, now) {
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1) * (touch.on ? 0.8 : 1);       // (phones: a little fewer pixels)
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); hud.width = cv.width; hud.height = cv.height; }
    gl.viewport(0, 0, cv.width, cv.height);
    const env = (MODE === "pve" && Y.apps.bp_pve?.env?.(api, now)) || null, sky = env?.sky || [0.62, 0.8, 0.93];
    gl.clearColor(sky[0], sky[1], sky[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const cam = camNow = camera();
    vmUpdate(dt, now);
    const sh = shake ? [(Math.random() - 0.5) * shake * 0.2, (Math.random() - 0.5) * shake * 0.2] : [0, 0];
    const fov = scoped && cam.own ? 0.42 : FOV;
    VPm = mul(persp(fov, w / h, 0.05, 140), view([cam.eye[0] + sh[0], cam.eye[1] + sh[1], cam.eye[2]], cam.yaw, cam.pitch));
    gl.uniformMatrix4fv(U.uVP, false, VPm); gl.uniform3fv(U.uE, cam.eye); gl.uniform3fv(U.uF, env?.fog || [0.75, 0.85, 0.93]); gl.uniform1f(U.uFo, 1);
    gl.uniform2fv(U.uFg, env?.fg || [30, 45]); gl.uniform1f(U.uDk, env?.dk ?? 1); gl.uniform1f(U.uLr, env?.lr || 1);
    gl.uniform4fv(U.uL, env?.L || NO_LIGHTS); gl.uniform3fv(U.uLC, env?.LC || NO_LC);
    gl.disable(gl.CULL_FACE);                                                  // the map is drawn from both sides
    bindMap(); gl.uniformMatrix4fv(U.uM, false, IDENT); gl.uniform3fv(U.uT, [1, 1, 1]); gl.drawArrays(gl.TRIANGLES, 0, mapN);
    gl.enable(gl.CULL_FACE);
    bind(cubeBuf);
    const others = interp();
    for (const q of others) if (q.alive && q.id !== myId) { lastPose[q.id] = q; if (cam.who !== q.nick) drawPlayer(q, dt, now); }
    for (let i = bodies.length - 1; i >= 0; i--) { if (now - bodies[i].t0 > 9000) { bodies.splice(i, 1); continue; } drawBody(bodies[i], now); }
    const glows = [];
    if (MODE === "pve") { if (Y.apps.bp_pve?.render) Y.apps.bp_pve.render(api, dt, now); else for (const q of interpZ()) drawZombie(q, dt); }
    for (const it of groundItems()) if (!it.taken) drawItem(it, now, glows);
    if (S?.b?.p && (S.b.st === "dropped" || S.b.st === "planted")) {
      const [x, y, z] = S.b.p, f = root3(x, y, z, 0.4);
      bx(f, 0, 0.1, 0, 0.36, 0.2, 0.26, [0.55, 0.15, 0.12]); bx(f, -0.06, 0.205, 0, 0.14, 0.01, 0.12, [0.1, 0.1, 0.12]); bx(f, 0.11, 0.21, 0, 0.06, 0.02, 0.2, [0.8, 0.65, 0.3]);
      if (S.b.st === "planted" && Math.floor(now / (S.tl < 10 ? 150 : 450)) % 2) { bx(f, -0.06, 0.22, 0, 0.08, 0.03, 0.06, [1, 0.1, 0.1]); glows.push([x, y, z, [1, 0.15, 0.1], 0.8, 0]); }
    }
    for (const g of S?.n || []) cube(boxM(g[0], g[1], g[2], 0.14, 0.18, 0.14, now / 90), [0.25, 0.35, 0.2]);
    for (let i = booms.length - 1; i >= 0; i--) {
      const b = booms[i], age = (now - b.t0) / 1000, R = (b.small ? 3.5 : 9) * Math.min(1, age * 4);
      if (age > 0.6) { booms.splice(i, 1); continue; }
      gl.disable(gl.CULL_FACE);
      cube(boxM(b.p[0], b.p[1] + R * 0.3, b.p[2], R, R * 0.7, R), [1, 0.6 - age * 0.6, 0.15]);
      gl.enable(gl.CULL_FACE);
    }
    drawGlows(glows, now);
    // tracers: a bright streak flying from the barrel to where the shot ended; my own keep to my barrel as I move
    const lv = [], wnow = ME?.w?.[ME.slot];
    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i]; if (now > t.until) { tracers.splice(i, 1); continue; }
      const a = t.own && cam.own ? muzzleWorld(cam.eye, cam.yaw, cam.pitch, wnow || t.own) : t.a;
      if (!a) continue;
      const k = t.t0 ? Math.min(1, (now - t.t0) / Math.max(1, t.until - t.t0)) : 0.5, hd = Math.min(1, k * 1.5 + 0.12), tl = Math.max(0, k * 1.5 - 0.45);
      const at = (u) => [a[0] + (t.b[0] - a[0]) * u, a[1] + (t.b[1] - a[1]) * u, a[2] + (t.b[2] - a[2]) * u];
      lv.push(...at(tl), 1, 0.85, 0.45, ...at(hd), 1, 0.97, 0.75);
    }
    if (lv.length) { gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lv), gl.DYNAMIC_DRAW); gl.vertexAttribPointer(U.aP, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(U.aC, 3, gl.FLOAT, false, 24, 12); gl.uniformMatrix4fv(U.uM, false, IDENT); gl.uniform3fv(U.uT, [1, 1, 1]); gl.drawArrays(gl.LINES, 0, lv.length / 6); bind(cubeBuf); }
    // my weapon, in front of the camera
    if (cam.own && ME?.alive && !ME.down && !scoped) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(U.uVP, false, mul(persp(FOV_VM, w / h, 0.01, 10), VMmat)); gl.uniform3fv(U.uE, [0, 0, 0]); gl.uniform1f(U.uFo, 0);
      gl.uniform1f(U.uDk, env ? Math.max(0.45, env.dk ?? 1) : 1); gl.uniform1f(U.uLr, 0.0001); gl.uniform4fv(U.uL, NO_LIGHTS);
      const wn = ME.w[ME.slot] || "knife", ky = -0.2, kz = 0;
      const team = TEAM_COL[ME.team] || [0.5, 0.5, 0.5];
      const SK = MODE === "pve" && ME.wsk && PVE.wskins?.[ME.wsk], t = now / 1000;
      // a weapon skin: dark parts take the skin's body colour, light and coloured parts its accent; effects on top
      const skinCol = (col) => {
        if (!SK) return col;
        const lum = (col[0] + col[1] + col[2]) / 3, team = col === TEAM_COL[ME.team] || Math.max(...col) - Math.min(...col) > 0.25;
        let c = lum < 0.3 && !team ? SK.col.map((v) => v * (0.8 + lum * 1.6)) : SK.acc;
        if (SK.fx === "glow" && c === SK.acc) c = c.map((v) => v * (0.7 + 0.3 * Math.sin(t * 6)));
        if (SK.fx === "shine") c = c.map((v, i) => Math.min(1, v + 0.25 * Math.max(0, Math.sin(t * 2 - lum * 6)) * (i < 2 ? 1 : 0.4)));
        if (SK.fx === "glitch" && Math.random() < 0.04) c = [Math.random(), Math.random(), Math.random()];
        if (SK.fx === "void") c = c.map((v) => v * (0.75 + 0.25 * Math.sin(t * 3)));
        return c;
      };
      const gx = SK?.fx === "glitch" && Math.random() < 0.03 ? (Math.random() - 0.5) * 0.03 : 0;
      const G = (x, y, z, sx, sy, sz, col) => cube(boxM(x + gx, y, z, sx, sy, sz), skinCol(col));
      const cat = W[wn]?.cat || wn;
      if (MODE === "pve" && Y.apps.bp_pve?.viewModel?.(G, wn, ky, kz, now, now < flashUntil)) { /* drawn there */ }
      else if (wMelee(wn) || wn === "he" || W[wn]?.type === "nade") {
        // a blade (or a grenade) in a hand: the swing follows a path, with a faint trail of the blade while it cuts
        const nade = !wMelee(wn), dur = nade ? 300 : vm.heavy ? 520 : 330, p = (now - (nade ? lastFire : heavyAt)) / dur;
        const pose = nade ? (p >= 0 && p < 1 ? [0.27 - Math.sin(p * Math.PI) * 0.1, -0.22 + Math.sin(p * Math.PI) * 0.2, -0.42 - Math.sin(p * Math.PI) * 0.15, -0.3 + p * 1.2, 0, 0] : [0.27, -0.25, -0.42, -0.2, 0, 0]) : meleePose(p, vm.heavy);
        const hand = fr(IDENT, pose[0] + gx, pose[1], pose[2], pose[3], pose[4], pose[5]);
        bx(hand, 0, -0.01, 0.05, 0.085, 0.085, 0.12, team);
        weaponModel(hand, wn, SK ? { col: SK.col, acc: SK.acc } : null);
        if (!nade && p > 0.16 && p < 0.55) {
          const len = wn === "katana" ? 0.8 : wn === "hammer" ? 0.6 : wn === "cleaver" ? 0.4 : 0.3;
          for (let i = 1; i <= 4; i++) {
            const q = meleePose(p - i * 0.03, vm.heavy), hf = fr(IDENT, q[0], q[1], q[2], q[3], q[4], q[5]);
            glowOn(0.2 - i * 0.04); bx(hf, 0, 0.01, -0.05 - len * 0.5, 0.01, 0.05, len, [0.85, 0.9, 1]);
          }
          glowOff();
        }
      }
      else {
        // guns: built from the parts a real one has (receiver, barrel, magazine, grip, sights, stock), the hand on the grip
        const P = (dx, dy, dz, sx, sy, sz, col) => G(0.2 + dx, ky + dy, -0.3 + kz + dz, sx, sy, sz, col);
        const PR = (dx, dy, dz, sx, sy, sz, rx, col) => cube(boxR(0.2 + dx + gx, ky + dy, -0.3 + kz + dz, sx, sy, sz, rx, 0, 0), skinCol(col));
        const MET = [0.13, 0.13, 0.15], MID = [0.26, 0.27, 0.3], POL = [0.08, 0.08, 0.09], WOOD = [0.43, 0.27, 0.14], OLV = [0.22, 0.26, 0.17], len = gunLen(wn);
        const kind = { deagle: "pistol" }[wn] || (["pistol", "smg", "shotgun", "rifle", "sniper", "lmg"].includes(wn) ? wn : cat);
        if (kind === "pistol") {
          const big = wn === "deagle" ? 1.18 : 1;
          P(0, 0.035, -0.12 * big, 0.05 * big, 0.045 * big, 0.24 * big, wn === "deagle" ? [0.55, 0.57, 0.6] : MID);
          P(0, -0.005, -0.1 * big, 0.046 * big, 0.032, 0.2 * big, POL);
          PR(0, -0.075, -0.035, 0.044, 0.11, 0.058, -0.28, POL);
          P(0, -0.036, -0.13, 0.012, 0.03, 0.06, POL);
          P(0, 0.064 * big, -0.225 * big, 0.01, 0.014, 0.012, [0.9, 0.9, 0.9]); P(0, 0.064 * big, -0.03, 0.03, 0.014, 0.012, MET);
          P(0, 0.03 * big, -0.245 * big, 0.026, 0.026, 0.012, [0.05, 0.05, 0.05]);
        } else if (kind === "smg") {
          P(0, 0, -0.12, 0.06, 0.075, 0.24, POL); P(0, 0.045, -0.13, 0.035, 0.014, 0.22, MET);
          P(0, 0.008, -0.34, 0.04, 0.04, 0.2, MET); P(0, 0.008, -0.44, 0.03, 0.03, 0.02, [0.05, 0.05, 0.05]);
          P(0, -0.12, -0.17, 0.04, 0.15, 0.05, MET); PR(0, -0.075, -0.04, 0.042, 0.1, 0.05, -0.28, POL);
          P(0, 0.0, 0.07, 0.03, 0.045, 0.14, POL);
        } else if (kind === "shotgun") {
          P(0, 0, -0.08, 0.062, 0.075, 0.2, MID); P(0, 0.026, -0.42, 0.032, 0.032, 0.5, MET); P(0, -0.014, -0.36, 0.03, 0.03, 0.4, MET);
          P(0, -0.016, -0.42 + kickAnim * 0.08, 0.055, 0.05, 0.17, WOOD); P(0, -0.035, 0.1, 0.052, 0.08, 0.22, WOOD);
          PR(0, -0.07, -0.02, 0.04, 0.09, 0.05, -0.3, WOOD); P(0, 0.05, -0.62, 0.008, 0.012, 0.01, [0.95, 0.85, 0.3]);
        } else if (kind === "sniper") {
          P(0, 0, -0.1, 0.06, 0.07, 0.26, OLV); P(0, 0.01, -0.55, 0.026, 0.026, 0.62, MET); P(0, 0.01, -0.88, 0.036, 0.036, 0.06, MET);
          P(0, 0.082, -0.15, 0.04, 0.04, 0.3, MET); P(0, 0.082, -0.31, 0.056, 0.056, 0.04, MET); P(0, 0.082, 0.0, 0.05, 0.05, 0.04, MET);
          P(0, 0.082, -0.332, 0.038, 0.038, 0.004, [0.35, 0.65, 1]); P(0.045, 0.018, -0.02, 0.05, 0.014, 0.014, MID);
          P(0, -0.03, 0.12, 0.054, 0.085, 0.24, OLV); P(0, -0.036, -0.62, 0.012, 0.012, 0.22, MET); PR(0, -0.07, -0.02, 0.04, 0.09, 0.05, -0.3, OLV);
        } else if (kind === "lmg") {
          P(0, 0, -0.12, 0.07, 0.09, 0.28, MET); P(0, 0.015, -0.5, 0.05, 0.05, 0.42, MID); P(0, 0.015, -0.8, 0.026, 0.026, 0.18, MET);
          P(0, -0.11, -0.18, 0.085, 0.1, 0.11, [0.27, 0.32, 0.19]); P(0, 0.075, -0.18, 0.02, 0.03, 0.16, MID);
          P(0.03, -0.05, -0.7, 0.012, 0.11, 0.012, MET); P(-0.03, -0.05, -0.7, 0.012, 0.11, 0.012, MET); PR(0, -0.08, -0.03, 0.044, 0.1, 0.055, -0.28, POL);
          P(0, -0.01, 0.12, 0.055, 0.08, 0.22, POL);
        } else {                                                                // rifles (and anything new): an assault rifle
          P(0, 0, -0.12, 0.062, 0.08, 0.26, POL); P(0, 0.05, -0.16, 0.04, 0.016, 0.3, MET);
          P(0, 0.006, -0.42, 0.066, 0.072, 0.3, MID); P(0, 0.01, -0.64, 0.022, 0.022, 0.16, MET); P(0, 0.01, -0.73, 0.032, 0.032, 0.04, MET);
          PR(0, -0.1, -0.2, 0.046, 0.12, 0.062, 0.25, POL); PR(0, -0.18, -0.17, 0.045, 0.07, 0.06, 0.45, POL);
          PR(0, -0.08, -0.04, 0.042, 0.1, 0.052, -0.3, POL); P(0, -0.01, 0.12, 0.05, 0.075, 0.22, POL);
          P(0, 0.088, -0.17, 0.036, 0.036, 0.07, MET); P(0, 0.088, -0.2, 0.014, 0.014, 0.002, [1, 0.15, 0.1]);
        }
        P(0.06, -0.075, -0.05, 0.08, 0.08, 0.14, team);                         // the hand on the grip
        if (wScope(wn) && kind !== "sniper") P(0, 0.08, -0.12, 0.05, 0.05, 0.2, [0.1, 0.1, 0.1]);
        if (now < flashUntil) { const fs = kind === "shotgun" || kind === "sniper" ? 0.17 : 0.11, mz = -len; P(0, 0.012, mz - 0.03, fs, fs, 0.05, [1, 0.85, 0.3]); P(0, 0.012, mz - 0.07, fs * 0.5, fs * 0.5, 0.08, [1, 1, 0.8]); P(0, 0.012, mz - 0.02, fs * 1.5, 0.02, 0.02, [1, 0.7, 0.25]); }
        if (now < flashUntil) { glowOn(0.35); const mz = -gunLen(wn); P(0, 0.012, mz - 0.05, 0.3, 0.3, 0.2, [1, 0.7, 0.3]); glowOff(); }
      }
    }
  }

  // ---------- HUD ----------
  const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  function project(p) {
    const m = VPm, x = p[0], y = p[1], z = p[2];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.1) return null;
    return [(cx / cw * 0.5 + 0.5) * hud.width, (1 - (cy / cw * 0.5 + 0.5)) * hud.height];
  }
  // ---------- the inventory and things on the ground ----------
  const STARTER = () => MODE === "pve" ? { 2: "p9", 3: "knife" } : { 3: "knife" };
  const wName = (k) => T(MODE === "pve" ? `pve.w_${k}` : `bp.w_${k}`);
  const SLOTS = () => MODE === "pve" ? [1, 5, 2, 3, 4] : [1, 2, 3, 4];
  /** The slot a weapon from the ground would take, and what (other than a starter) is in it now. */
  function slotFor(wn) {
    let s = W[wn]?.slot || 1;
    if (MODE === "pve" && s === 1) s = !ME.w[1] ? 1 : !ME.w[5] ? 5 : (ME.slot === 1 || ME.slot === 5 ? ME.slot : 1);
    const cur = ME.w[s];
    return { s, cur: cur && cur !== STARTER()[s] ? cur : "" };
  }
  /** What a thing on the ground is called, what it gives, and whether it needs E. */
  function itemInfo(it) {
    const k = it.kind;
    if (k.startsWith("w:")) {
      const wn = k.slice(2), rar = it.rar || "", name = wName(wn), have = Object.values(ME?.w || {}).includes(wn);
      const sub = rar && MODE === "pve" ? T(`pve.r_${rar}`) : "";
      if (have) return { name, sub, col: RARC[rar] || "#fff", prompt: "", weapon: true };
      const { cur } = slotFor(wn);
      return { name, sub, col: RARC[rar] || "#fff", weapon: true, needE: !!cur, prompt: cur ? T("bp.swap", { w: name, o: wName(cur) }) : T("bp.take", { w: name }) };
    }
    const crate = STATIC_ITEM.has(k) && MODE === "pve";
    return { name: T(`bp.p_${k}`), sub: T(`bp.pd_${k}`), prompt: crate ? T("bp.take", { w: T(`bp.p_${k}`) }) : "", crate, col: "#" + (ITEM_GLOW[k] || [1, 1, 1]).map((v) => Math.round(Math.min(1, v * 0.6 + 0.4) * 255).toString(16).padStart(2, "0")).join("") };
  }
  /** The nearest thing I could take with E (a weapon), or null. */
  function nearItem() {
    if (!ME?.alive || ME.down) return null;
    let best = null;
    for (const it of groundItems()) {
      if (it.taken || !(it.kind.startsWith("w:") || (MODE === "pve" && STATIC_ITEM.has(it.kind)))) continue;
      const d = Math.hypot(it.x - P.pos[0], it.z - P.pos[2]);
      if (d < 2.1 && Math.abs(it.y - P.pos[1]) < 1.6 && (!best || d < best.d)) best = { ...it, d };
    }
    return best && itemInfo(best).prompt ? best : null;
  }
  function tryPick() {
    const it = nearItem();
    if (!it) return false;
    send({ t: "pick", id: it.id }); sound("clank");
    return true;
  }
  /** Names over things on the ground near me; the one E would take gets the key. */
  function itemLabels(c, dpr) {
    const near = nearItem();
    for (const it of groundItems()) {
      if (it.taken) continue;
      const d = Math.hypot(it.x - P.pos[0], it.z - P.pos[2]);
      if (d > 9) continue;
      const s = project([it.x, it.y + (STATIC_ITEM.has(it.kind) ? 1.2 : 1.05), it.z]);
      if (!s) continue;
      const inf = itemInfo(it), x = s[0] / dpr, y = s[1] / dpr, isNear = near && near.id === it.id;
      const a = Math.max(0.25, Math.min(1, (9 - d) / 4)), line = inf.name + (inf.sub ? " · " + inf.sub : "");
      c.font = "600 12px system-ui"; c.textAlign = "center";
      const tw = c.measureText(line).width + (isNear ? 26 : 0) + 14;
      c.globalAlpha = a; c.fillStyle = "rgba(16,18,24,.62)";
      c.beginPath(); c.roundRect ? c.roundRect(x - tw / 2, y - 15, tw, 20, 6) : c.rect(x - tw / 2, y - 15, tw, 20); c.fill();
      if (isNear) { c.fillStyle = "#fff"; c.fillRect(x - tw / 2 + 5, y - 12, 16, 14); c.fillStyle = "#111"; c.font = "700 11px system-ui"; c.fillText("E", x - tw / 2 + 13, y - 1); c.font = "600 12px system-ui"; }
      c.fillStyle = inf.col; c.fillText(line, x + (isNear ? 13 : 0), y);
      c.globalAlpha = 1;
    }
  }
  /** The weapon slots at the bottom: what is in each, what is in hand (tap or the number to take it). */
  function invHtml() {
    if (!ME?.alive) return "";
    return SLOTS().map((s) => {
      const k = ME.w[s];
      if (!k && s === 5) return "";
      const rar = MODE === "pve" && k && Y.apps.bp_pve ? Y.apps.bp_pve.rarOf(ME, W, k) : "";
      const cnt = s === 4 && k ? (MODE === "pve" ? ME.nades : 1) : 0;
      return `<button class="bp-slot ${ME.slot === s ? "on" : ""} ${k ? "" : "empty"}" data-slot="${s}" ${rar ? `style="--rc:${RARC[rar]}"` : ""}><kbd>${s}</kbd>${k ? wIcon(k) : ""}${cnt > 1 ? `<em>${cnt}</em>` : ""}</button>`;
    }).join("");
  }
  /** A weapon's numbers as short bars for the shops: damage, fire rate, range, magazine (melee: damage, speed, reach). */
  function wStats(wn, w = W[wn]) {
    if (!w) return "";
    const rows = w.type === "melee" || wMelee(wn) ? [["st_dmg", w.dmg / 180], ["st_rate", 0.35 / w.rate], ["st_reach", (w.range || 2) / 3.2]]
      : w.type === "nade" || wn === "he" ? [["st_dmg", w.dmg / 250], ["st_radius", (w.radius || 6) / 8]]
      : [["st_dmg", w.dmg * (w.pellets || 1) / 240], ["st_rate", 1 / w.rate / 16], ["st_range", w.range / 140], ["st_mag", Math.sqrt((w.mag || 1) / 200)]];
    return `<span class="bp-stats">${rows.map(([k, v]) => `<i><em>${esc(T(`bp.${k}`))}</em><u><s style="width:${Math.round(Math.max(0.06, Math.min(1, v)) * 100)}%"></s></u></i>`).join("")}</span>`;
  }
  /** One card of a shop: picture, name, a line, numbers, the price or the state; data is the button's data attribute. */
  function shopCard(o) {
    return `<button class="bp-card ${o.state || ""}" ${o.data} ${o.n != null ? `data-n="${o.n}"` : ""} ${o.disabled ? "disabled" : ""} ${o.col ? `style="--rc:${o.col}"` : ""}>
      ${o.n != null ? `<kbd>${o.n}</kbd>` : ""}<span class="bp-cico">${o.icon || ""}</span>
      <span class="bp-ctx"><b>${esc(o.title)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</span>${o.stats || ""}
      <span class="bp-cft">${o.label ? `<em>${esc(o.label)}</em>` : ""}${o.price != null && !o.label ? `<strong>${o.price ? "$ " + o.price : esc(T("pve.free"))}</strong>` : ""}</span></button>`;
  }
  /** The head of a shop: the title, money, a close button. */
  const shopHead = (title, extra = "") => `<div class="bp-shead"><h3>${esc(title)}</h3><span class="bp-cash">$ ${ME.$}</span>${extra}<button class="bp-x" data-closebuy aria-label="${esc(T("bp.close"))}">&#x2715;</button></div>`;
  let shopSig = "", shopAt = 0;
  function drawHud(now) {
    const c = hx, w = hud.width, h = hud.height, dpr = w / Math.max(1, hud.clientWidth);
    c.clearRect(0, 0, w, h);
    if (!S || !ME) return;
    c.save(); c.scale(dpr, dpr);
    const W2 = w / dpr, H2 = h / dpr;
    // nicknames of my team
    for (const q of interp()) if (q.alive && q.team === ME.team && q.id !== myId) {
      const s = project([q.x, q.y + 2.05, q.z]);
      if (s) { c.font = "600 12px system-ui"; c.textAlign = "center"; c.fillStyle = "rgba(0,0,0,.45)"; c.fillText(q.nick, s[0] / dpr + 1, s[1] / dpr + 1); c.fillStyle = "#fff"; c.fillText(q.nick, s[0] / dpr, s[1] / dpr); }
    }
    if (MODE === "pve") for (const q of interpZ()) if ((q.el || q.kind === "brute" || q.kind === "boss" || q.kind === "armored" || q.kind === "screamer") && q.hp < 1) {     // health of the big ones and elites
      const zs = (Y.apps.bp_pve?.ZS?.[q.kind] || Z_SIZE[q.kind] || 1) * (q.el ? 1.12 : 1);
      const s = project([q.x, q.y + 2.1 * zs, q.z]);
      if (s) { const w = q.kind === "boss" ? 80 : 44; c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(s[0] / dpr - w / 2, s[1] / dpr, w, 5); c.fillStyle = q.kind === "boss" ? "#ff5a4e" : q.el ? "#ffc640" : "#ffb347"; c.fillRect(s[0] / dpr - w / 2, s[1] / dpr, w * q.hp, 5); }
    }
    if (MODE === "pve") Y.apps.bp_pve?.hud?.(c, W2, H2, api);
    if (ME.alive && !scoped) itemLabels(c, dpr);
    if (scoped && ME.alive) {                                                   // the scope
      c.fillStyle = "#000"; const r = Math.min(W2, H2) * 0.45;
      c.beginPath(); c.rect(0, 0, W2, H2); c.arc(W2 / 2, H2 / 2, r, 0, Math.PI * 2, true); c.fill();
      c.strokeStyle = "#000"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(W2 / 2 - r, H2 / 2); c.lineTo(W2 / 2 + r, H2 / 2); c.moveTo(W2 / 2, H2 / 2 - r); c.lineTo(W2 / 2, H2 / 2 + r); c.stroke();
    } else if (ME.alive) {                                                      // the cross-hair opens with movement
      const hs = Math.hypot(P.vel[0], P.vel[2]), gap = 4 + hs * 1.6 + recoil * 1.2 + (P.ground ? 0 : 10);
      c.strokeStyle = "rgba(120,255,140,.95)"; c.lineWidth = 2;
      c.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(W2 / 2 + dx * gap, H2 / 2 + dy * gap); c.lineTo(W2 / 2 + dx * (gap + 7), H2 / 2 + dy * (gap + 7)); }
      c.stroke();
      if (now < hitMark) { c.strokeStyle = "#fff"; c.beginPath(); for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.moveTo(W2 / 2 + dx * 6, H2 / 2 + dy * 6); c.lineTo(W2 / 2 + dx * 12, H2 / 2 + dy * 12); } c.stroke(); }
    }
    if (now < hurtFlash) {
      c.fillStyle = `rgba(200,20,20,${(hurtFlash - now) / 350 * 0.25})`; c.fillRect(0, 0, W2, H2);
      if (hurtFrom) {                                                           // where it came from
        const a = Math.atan2(hurtFrom[0] - P.pos[0], -(hurtFrom[1] - P.pos[2])) - P.yaw;
        c.save(); c.translate(W2 / 2, H2 / 2); c.rotate(a); c.fillStyle = "rgba(230,40,40,.8)";
        c.beginPath(); c.moveTo(0, -90); c.lineTo(-14, -66); c.lineTo(14, -66); c.fill(); c.restore();
      }
    }
    c.restore();
    // HTML parts
    const top = root.querySelector(".bp-top"), me = root.querySelector(".bp-me");
    const time = S.ph === "planted" ? `<b class="bp-bombt">${fmtT(S.tl)}</b>` : S.ph === "warmup" ? `<b>${esc(T("bp.warmup"))}</b>` : `<b>${fmtT(S.tl)}</b>`;
    const topHtml = MODE === "pve" ? (S.ph === "prep" ? `<b>${esc(T("bp.next_wave", { n: (S.wave || 0) + 1 }))} · ${fmtT(S.tl)}</b>` : S.ph === "gameover" ? `<b>${esc(T("bp.gameover_t"))}</b>`
        : `<b>${esc(T("bp.wave_n", { n: S.wave }))}</b><span class="bp-left">${esc(T("bp.left", { n: S.left }))}</span>`)
      : `<span class="bp-sc t">${S.sc.t}</span>${time}<span class="bp-sc ct">${S.sc.ct}</span>`;
    if (top._h !== topHtml) { top.innerHTML = topHtml; top._h = topHtml; }
    const wn = ME.w[ME.slot] || "", am = localAmmo ?? ME.am;
    const boosts = Object.entries(ME.boost || {}).map(([k, t]) => `<i class="bp-boost ${k}">${esc(T(`bp.p_${k}`))} ${Math.ceil(t)}</i>`).join("");
    const meHtml = ME.alive ? `<div class="bp-hp"><span>+</span><b>${ME.hp}</b>${ME.max && ME.max > 100 ? `<small>/${ME.max}</small>` : ""}<span class="bp-ar">${ME.hm ? "◆" : "◇"}</span><b>${ME.ar}</b>${boosts}</div>
      <div class="bp-money">$ ${ME.$}${ME.bomb ? ` <i class="bp-tag">${esc(T("bp.bomb"))}</i>` : ""}${ME.kit ? ` <i class="bp-tag">${esc(T("bp.kit"))}</i>` : ""}</div>
      <div class="bp-ammo"><small ${MODE === "pve" && Y.apps.bp_pve && W[wn] ? `style="color:${Y.apps.bp_pve.RAR[Y.apps.bp_pve.rarOf(ME, W, wn)]}"` : ""}>${wn ? esc(MODE === "pve" ? T(`pve.w_${wn}`) : T(`bp.w_${wn}`)) : ""}</small>${wn === "he" && MODE === "pve" ? `<b>${ME.nades}</b>` : W[wn]?.mag ? `<b>${am[0]}</b> / ${am[1] < 0 ? "∞" : am[1]}` : ""}${ME.rl > 0 ? ` <i>${esc(T("bp.reloading"))}</i>` : ""}</div>`
      : `<div class="bp-dead">${esc(T("bp.dead"))}${camNow?.who ? " · " + esc(camNow.who) : ""}</div>`;
    if (me._h !== meHtml) { me.innerHTML = meHtml; me._h = meHtml; }
    const fd = root.querySelector(".bp-feed"), fdHtml = feed.filter((f) => f.until > now).map((f) => `<div><span class="${f.bt}">${esc(f.by || "")}</span> <em>${esc(T(`bp.w_${f.w}`))}${f.hs ? " ⌖" : ""}</em> <span class="${f.tt}">${esc(f.to)}</span></div>`).join("");
    if (fd._h !== fdHtml) { fd.innerHTML = fdHtml; fd._h = fdHtml; }
    const ms = root.querySelector(".bp-msgs"), msHtml = msgs.filter((x) => x.until > now).map((x) => `<div class="${x.team || ""}">${esc(x.t)}</div>`).join("");
    if (ms._h !== msHtml) { ms.innerHTML = msHtml; ms._h = msHtml; }
    const ct = root.querySelector(".bp-center"), ctHtml = now < centerUntil ? esc(center) : "";
    if (ct._h !== ctHtml) { ct.innerHTML = ctHtml; ct._h = ctHtml; }
    const pl = root.querySelector(".bp-plant");
    pl.style.display = ME.pl > 0 ? "" : "none"; pl.firstElementChild.style.width = Math.round(ME.pl * 100) + "%";
    const inv = root.querySelector(".bp-inv"), iv = invHtml();
    if (inv._h !== iv) { inv.innerHTML = iv; inv._h = iv; }
    if (buyOpen && !S.buy) buyMenu(false);                                // the buying time is over
    if (buyOpen && now - shopAt > 250) {                                   // the open shop follows money and what I carry
      const sig = [ME.$, JSON.stringify(ME.w), ME.ar, ME.hm, ME.kit, ME.nades, JSON.stringify(ME.wi || {}), ME.cls, ME.wsk, (ME.po || []).join()].join("|");
      if (sig !== shopSig) { shopSig = sig; shopAt = now; refreshShop(); }
    }
    const touchUse = root.querySelector('.bp-touch [data-tk="KeyE"]'), nearIt = nearItem();
    if (touchUse) touchUse.classList.toggle("hot", !!nearIt);
    const rotB = root.querySelector('.bp-touch [data-tk="rot"]');
    if (rotB) rotB.classList.toggle("show", MODE === "pve" && !!Y.apps.bp_pve?.placing?.());
    const hint = root.querySelector(".bp-hint");
    const h1 = nearIt ? (touch.on ? "" : "E — ") + itemInfo(nearIt).prompt : ME.alive && S.buy && !touch.on && (MODE === "pve" || (ME.zone === "t" && ME.team === "t") || (ME.zone === "c" && ME.team === "ct")) ? T("bp.hint_buy") :
      ME.bomb && ME.zone === "a" && S.ph === "live" ? T("bp.hint_plant") : ME.team === "ct" && S.ph === "planted" && S.b.p && dist3(S.b.p) < 1.8 ? T("bp.hint_defuse") : "";
    if (hint._h !== h1) { hint.textContent = h1; hint._h = h1; }
    if (boardOpen) board(); else root.querySelector(".bp-board").style.display = "none";
  }
  function board() {
    const el = root.querySelector(".bp-board"); el.style.display = "";
    const ps = (S.ps || []).map((p) => { const tb = (S.tb || []).find((x) => x[0] === p[0]) || []; return { id: p[0], team: p[1], alive: p[2], nick: p[10], k: tb[1] || 0, d: tb[2] || 0, $: tb[3], hp: tb[4] }; });
    const side = (team) => `<div class="bp-side ${team}"><h4>${esc(T(`bp.team_${team}`))} · ${S.sc[team]}</h4>
      <table>${ps.filter((p) => p.team === team).sort((a, b) => b.k - a.k).map((p) => `<tr class="${p.alive ? "" : "dead"} ${p.id === myId ? "me" : ""}"><td>${esc(p.nick)}</td><td>${p.k}</td><td>${p.d}</td><td>${p.$ >= 0 ? "$" + p.$ : ""}</td></tr>`).join("")}</table></div>`;
    const html = MODE === "pve" ? `<div class="bp-bh"><span>${esc(T("bp.wave_n", { n: S.wave || 0 }))}</span><span>${esc(T("bp.kd_pve"))}</span></div>${side("ct").replace(esc(T("bp.team_ct")) + " · " + S.sc.ct, esc(T("bp.survivors")))}`
      : `<div class="bp-bh"><span>${esc(T("bp.round_n", { n: S.rd || 0 }))}</span><span>${esc(T("bp.kd"))}</span></div>${side("t")}${side("ct")}`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }
  function refreshShop() {
    const el = root?.querySelector(".bp-buy .bp-sbody"), top = el ? el.scrollTop : 0;
    if (MODE === "pve" && Y.apps.bp_pve) Y.apps.bp_pve.shop(api, true); else buyMenu(true, true);
    const el2 = root?.querySelector(".bp-buy .bp-sbody"); if (el2) el2.scrollTop = top;
  }
  /** The match shop: groups of cards (pistols, main weapons, gear, extras) with pictures, numbers and prices; a tap or
   *  the number buys; what you have is marked. */
  function buyMenu(open, keep) {
    buyOpen = open;
    const el = root.querySelector(".bp-buy");
    if (!open) { el.style.display = "none"; return; }
    if (!(ME?.alive && S?.buy && (MODE === "pve" || (ME.zone === "t" && ME.team === "t") || (ME.zone === "c" && ME.team === "ct")))) { buyOpen = false; el.style.display = "none"; if (!keep) note(T(MODE === "pve" ? "bp.m_no_buy_pve" : "bp.m_no_buy")); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    const price = (k) => W[k]?.price ?? GEAR[k];
    const carried = Object.values(ME.w);
    const owned = (k) => k === "armor" ? ME.ar >= 100 : k === "helmet" ? ME.ar >= 100 && ME.hm : k === "kit" ? !!ME.kit : k === "ammo" ? false : carried.includes(k);
    const list = BUY.filter(([k]) => k !== "kit" || ME.team === "ct");
    let html = "";
    for (const g of ["pistols", "main", "gear", "extra"]) {
      const cards = list.map(([k, gg], i) => [k, gg, i]).filter(([, gg]) => gg === g).map(([k, , i]) => {
        const have = owned(k), inHand = ME.w[ME.slot] === k, pr = price(k);
        return shopCard({ data: `data-buy="${k}"`, n: (i + 1) % 10, icon: wIcon(k), title: T(`bp.w_${k}`), sub: T(`bp.d_${k}`), stats: W[k] && k !== "he" ? wStats(k) : "",
          price: pr, label: inHand ? T("bp.in_hand") : have ? T("bp.owned") : ME.$ < pr ? "" : "", state: inHand ? "on" : have ? "owned" : ME.$ < pr ? "poor" : "", disabled: have || ME.$ < pr });
      }).join("");
      if (cards) html += `<h4 class="bp-sgrp">${esc(T(`bp.grp_${g}`))}</h4><div class="bp-grid">${cards}</div>`;
    }
    el.innerHTML = `${shopHead(T("bp.buy"))}<div class="bp-sbody">${html}</div><p class="bp-note">${esc(T("bp.buy_hint2"))}</p>`;
    el.style.display = "";
  }

  // ---------- input ----------
  const closeShop = () => { buyMenu(false); };
  function onKey(e) {
    if (!root || !MAP) return;
    if (chatOpen) return;
    const down = e.type === "keydown";
    if (["Tab", "Space", "ControlLeft", "KeyB", "KeyE", "KeyG"].includes(e.code) || e.code.startsWith("Digit")) e.preventDefault?.();
    if (down) keys.add(e.code); else keys.delete(e.code);
    if (e.code === "Tab") boardOpen = down;
    if (buyOpen && down && !e.repeat) {                                    // in a shop: numbers buy the numbered cards, arrows change the tab
      if (e.code.startsWith("Digit")) { const b = root.querySelector(`.bp-buy [data-n="${e.code.slice(5)}"]`); if (b && !b.disabled) b.click(); return; }
      if ((e.code === "ArrowRight" || e.code === "ArrowLeft") && MODE === "pve") { Y.apps.bp_pve?.shopTab?.(api, e.code === "ArrowRight" ? 1 : -1); return; }
      if (e.code === "Escape") return closeShop();
    }
    if (down && !e.repeat && e.code === "KeyE" && !buyOpen && !(ME?.bomb && ME.zone === "a") && tryPick()) return;      // E near a weapon: take it
    if (MODE === "pve" && Y.apps.bp_pve?.key?.(e, down, api)) { e.preventDefault?.(); return; }
    if (!down || e.repeat) { if (!down && e.code === "KeyE") { send({ t: "plant", on: false }); send({ t: "defuse", on: false }); } return; }
    if (e.code === "KeyM") {                                               // music on / off (remembered)
      const on = !musicOn(); try { localStorage.setItem("yanos-bp-music", on ? "1" : "0"); } catch (err) { /* private mode */ }
      on ? Y.music?.play(MODE === "pve" ? "survival" : "blockpost") : Y.music?.stop(); return note(T(on ? "bp.music_on" : "bp.music_off"));
    }
    if (e.code === "KeyB") return MODE === "pve" && Y.apps.bp_pve ? (buyOpen ? buyMenu(false) : Y.apps.bp_pve.shop(api)) : buyMenu(!buyOpen);
    if (e.code === "Escape" && buyOpen) return buyMenu(false);
    if (e.code.startsWith("Digit")) { const s = +e.code.slice(5); if (ME?.w[s]) { send({ t: "slot", s }); scoped = false; localAmmo = null; } return; }
    if (e.code === "KeyQ") { const s = ME?.slot === 1 ? 2 : ME?.w[1] ? 1 : 3; send({ t: "slot", s }); scoped = false; return; }
    if (e.code === "KeyR") { send({ t: "reload" }); scoped = false; return; }
    if (e.code === "KeyG") {                                               // drop the weapon in hand (a starter knife or pistol stays)
      const wn = ME?.w[ME.slot];
      if (ME?.alive && wn && wn !== STARTER()[ME.slot] && wn !== "he") { send({ t: "drop" }); sound("throw"); scoped = false; localAmmo = null; }
      return;
    }
    if (e.code === "KeyE") { if (ME?.bomb) send({ t: "plant", on: true }); else send({ t: "defuse", on: true }); return; }
    if (e.code === "KeyY" || e.code === "KeyU") { e.preventDefault?.(); return chat(e.code === "KeyU"); }
  }
  /** RMB: a sniper scope, or a heavy cut with a blade. */
  function altFire(now) {
    const wn = ME?.w[ME.slot];
    if (!ME?.alive) return;
    if (wMelee(wn)) fire(now, true);
    else if (wScope(wn)) scoped = !scoped;
  }
  function chat(team) {
    chatOpen = true; keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    const box = root.querySelector(".bp-chat");
    box.style.display = ""; box.innerHTML = `<span>${esc(T(team ? "bp.say_team" : "bp.say_all"))}</span><input maxlength="120">`;
    const inp = box.querySelector("input"); inp.focus();
    inp.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && inp.value.trim()) send({ t: "say", x: inp.value.trim(), team: team ? 1 : 0 });
      if (e.key === "Enter" || e.key === "Escape") { chatOpen = false; box.style.display = "none"; }
    };
  }
  function onMouse(e) {
    if (!locked) return;
    if (e.type === "mousemove") {
      const k = scoped ? 0.0008 : 0.0022;
      P.yaw += e.movementX * k; P.pitch = Math.max(-1.5, Math.min(1.5, P.pitch - e.movementY * k));
      return;
    }
    if (e.type === "mousedown") {
      if (e.button === 0 && MODE === "pve" && Y.apps.bp_pve?.click?.(api)) return;
      if (e.button === 2 && MODE === "pve" && Y.apps.bp_pve?.cancel?.()) return;
      if (e.button === 0) { firing = true; if (!ME?.alive) specIdx++; else fire(performance.now()); }
      if (e.button === 2) altFire(performance.now());
    }
    if (e.type === "mouseup" && e.button === 0) firing = false;
  }
  function onWheel(e) {
    if (!locked || !ME) return;
    const slots = Object.keys(ME.w).map(Number).sort();
    const i = slots.indexOf(ME.slot), n = slots[(i + (e.deltaY > 0 ? 1 : -1) + slots.length) % slots.length];
    send({ t: "slot", s: n }); scoped = false; localAmmo = null;
  }

  // ---------- phone controls: a stick where the left thumb lands, looking with the right thumb, buttons ----------
  const TBTN = { fire: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5" stroke="currentColor" stroke-width="2"/>',
    aim: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
    Space: '<path d="M5 15l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    crouch: '<path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    KeyR: '<path d="M18 8a7 7 0 1 0 1 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M14 4l5 4-5 3z" fill="currentColor"/>',
    KeyE: '<text x="12" y="16.5" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor" font-family="system-ui">E</text>',
    KeyG: '<path d="M12 4v11M7 11l5 5 5-5M6 20h12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    KeyQ: '<path d="M4 9h13l-3-3M20 15H7l3 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    KeyB: '<text x="12" y="17" text-anchor="middle" font-size="15" font-weight="700" fill="currentColor" font-family="system-ui">$</text>',
    Tab: '<path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
    rot: '<path d="M6 12a6 6 0 1 1 2 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M4 18l4-1.5-1-4z" fill="currentColor"/>' };
  const touchDevice = () => (Y.device?.touch || "ontouchstart" in window) && !Y.device?.mouse;
  function touchHtml() {
    const b = (k, cls = "") => `<button class="bp-tb ${cls}" data-tk="${k}" aria-label="${esc(T(`bp.t_${k.toLowerCase()}`))}"><svg viewBox="0 0 24 24" aria-hidden="true">${TBTN[k]}</svg></button>`;
    return `<div class="bp-touch"><div class="bp-tzone l"><i class="bp-stick"><b></b></i></div><div class="bp-tzone r"></div>
      <div class="bp-tbtns">${b("fire", "big")}${b("aim")}${b("Space")}${b("crouch")}${b("KeyR")}${b("KeyE")}${b("KeyG")}${b("KeyQ")}${b("rot")}</div>
      <div class="bp-ttop">${b("KeyB")}${b("Tab")}${b("pause")}</div></div>`;
  }
  function touchSetup(game) {
    const tc = root.querySelector(".bp-touch");
    if (!tc || touch.on) return;
    touch.on = true; game.classList.add("touch");
    const stick = tc.querySelector(".bp-stick"), knob = stick.firstElementChild, lz = tc.querySelector(".bp-tzone.l"), rz = tc.querySelector(".bp-tzone.r");
    let sid = null, sx = 0, sy = 0, lid = null, lx = 0, ly = 0;
    lz.addEventListener("pointerdown", (e) => { sid = e.pointerId; sx = e.clientX; sy = e.clientY; lz.setPointerCapture?.(e.pointerId); stick.style.left = sx + "px"; stick.style.top = sy + "px"; stick.classList.add("on"); e.preventDefault(); });
    lz.addEventListener("pointermove", (e) => {
      if (e.pointerId !== sid) return;
      let dx = e.clientX - sx, dy = e.clientY - sy; const m = Math.hypot(dx, dy), R = 46;
      if (m > R) { dx *= R / m; dy *= R / m; }
      touch.mx = Math.abs(dx) < 6 ? 0 : dx / R; touch.mz = Math.abs(dy) < 6 ? 0 : dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    const endS = (e) => { if (e.pointerId !== sid) return; sid = null; touch.mx = touch.mz = 0; knob.style.transform = ""; stick.classList.remove("on"); };
    lz.addEventListener("pointerup", endS); lz.addEventListener("pointercancel", endS);
    rz.addEventListener("pointerdown", (e) => { lid = e.pointerId; lx = e.clientX; ly = e.clientY; rz.setPointerCapture?.(e.pointerId); if (!ME?.alive) specIdx++; e.preventDefault(); });
    rz.addEventListener("pointermove", (e) => {
      if (e.pointerId !== lid) return;
      const k = scoped ? 0.0022 : 0.0058;
      P.yaw += (e.clientX - lx) * k; P.pitch = Math.max(-1.5, Math.min(1.5, P.pitch - (e.clientY - ly) * k)); lx = e.clientX; ly = e.clientY;
    });
    const endL = (e) => { if (e.pointerId === lid) lid = null; };
    rz.addEventListener("pointerup", endL); rz.addEventListener("pointercancel", endL);
    const key = (code, d) => onKey({ type: d ? "keydown" : "keyup", code, repeat: false, preventDefault() {} });
    const held = new Map();                                              // fire / scope fingers: dragging them looks around too
    tc.addEventListener("pointermove", (e) => {
      const h = held.get(e.pointerId); if (!h) return;
      const k = scoped ? 0.0022 : 0.0058;
      P.yaw += (e.clientX - h.x) * k; P.pitch = Math.max(-1.5, Math.min(1.5, P.pitch - (e.clientY - h.y) * k)); h.x = e.clientX; h.y = e.clientY;
    });
    tc.addEventListener("pointerdown", (e) => {
      const btn = e.target.closest("[data-tk]"); if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      const k = btn.dataset.tk, now = performance.now();
      btn.classList.add("press"); btn.setPointerCapture?.(e.pointerId);
      if (k === "fire" || k === "aim") held.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (k === "rot") { Y.apps.bp_pve?.rotate?.(); return; }
      if (k === "fire") { firing = true; if (!ME?.alive) specIdx++; else if (!(MODE === "pve" && Y.apps.bp_pve?.click?.(api))) fire(now); }
      else if (k === "aim") { if (!(MODE === "pve" && Y.apps.bp_pve?.cancel?.())) altFire(now); }
      else if (k === "crouch") { if (keys.has("KeyC")) keys.delete("KeyC"); else keys.add("KeyC"); btn.classList.toggle("on", keys.has("KeyC")); }
      else if (k === "pause") root.querySelector(".bp-pause")?.classList.add("on");
      else if (k === "Tab") boardOpen = !boardOpen;
      else key(k, true);
    });
    const up = (e) => {
      const btn = e.target.closest("[data-tk]"); if (!btn) return;
      btn.classList.remove("press"); held.delete(e.pointerId);
      const k = btn.dataset.tk;
      if (k === "rot") return;
      if (k === "fire") firing = false;
      else if (!["aim", "crouch", "pause", "Tab"].includes(k)) key(k, false);
    };
    tc.addEventListener("pointerup", up); tc.addEventListener("pointercancel", up);
  }

  // ---------- screens ----------
  function lobby(err) {
    stop();
    if (!mapKeys().includes(sel.map)) sel.map = mapKeys()[0];
    const mobile = Y.device?.mobile || !Y.device?.mouse, phone = touchDevice();
    root.innerHTML = `<div class="page bp-lobby">${Y.bar(T("app.blockpost.title"), { back: true, actions: Y.iconBtn("event", 'data-top aria-label="top"') })}
      <div class="bp-hero"><div class="bp-logo">${Y.svg("t_blockpost")}</div><h2>${esc(T("app.blockpost.title"))}</h2><p>${esc(T("bp.lead"))}</p>
        ${err ? `<div class="bp-err">${esc(err)}</div>` : ""}${phone ? `<div class="bp-tip">${esc(T("bp.touch_hint"))}</div>` : mobile ? `<div class="bp-err">${esc(T("bp.desktop_only"))}</div>` : ""}
        <div class="segmented bp-modes">${["pvp", "pve"].map((k) => `<button class="${sel.mode === k ? "on" : ""}" data-mode="${k}">${esc(T(`bp.mode_${k}`))}</button>`).join("")}</div>
        <p class="bp-mode-sub">${esc(T(`bp.mode_${sel.mode}_sub`))}</p>
        <div class="bp-maps">${mapKeys().map((k) => `<button class="bp-map ${sel.map === k ? "on" : ""}" data-map="${k}"><span class="bp-mini" data-mini="${k}"></span><b>${esc(T(`bp.map_${k}`))}</b><small data-room="${k}">…</small></button>`).join("")}</div>
        <h4 class="bp-h">${esc(T("bp.skin"))}</h4>
        <div class="bp-skins">${Object.entries(SKINS).map(([k, [a, b, c]]) => `<button class="bp-skin ${skin === k ? "on" : ""}" data-skin="${k}" title="${esc(T(`bp.sk_${k}`))}">
          <i style="background:${c}"></i><i style="background:#e0b08a"></i><i style="background:${a}"></i><i style="background:${b}"></i><small>${esc(T(`bp.sk_${k}`))}</small></button>`).join("")}</div>
        <button class="btn" data-play>${esc(T(sel.mode === "pve" ? "bp.play_pve" : "bp.play"))}</button>
        <p class="bp-mode-sub">${esc(T("bp.join_how"))}</p></div>
      <div class="section"><div class="bp-keys">${(sel.mode === "pve" ? ["move", "jump", "crouch", "fire", "heavy", "scope", "reload", "slots", "buy", "pick", "drop", "build", "ability", "use", "score", "chat"] : ["move", "jump", "crouch", "walk", "fire", "heavy", "scope", "reload", "slots", "buy", "pick", "drop", "plant", "score", "chat"]).map((k) => `<div><kbd>${esc(T(`bp.k_${k}`))}</kbd><span>${esc(T(`bp.a_${k}`))}</span></div>`).join("")}</div></div>
      <div class="section-footer">${esc(T(sel.mode === "pve" ? "bp.rules_pve" : "bp.rules"))}</div></div>`;
    Y.api("/api/blockpost/rooms").then((r) => {
      for (const x of r.rooms.filter((x) => x.mode === sel.mode)) {
        const el = root?.querySelector(`[data-room="${x.map}"]`);
        if (el) el.textContent = x.players ? T(sel.mode === "pve" ? "bp.room_pve" : "bp.room_pvp", { n: x.players, w: x.wave }) + (x.nicks?.length ? ": " + x.nicks.join(", ") : "") : T("bp.room_empty");
      }
    }).catch(() => {});
  }
  async function start() {
    if (!(await Y.gamePlayer(true))) return;
    root.innerHTML = `<div class="bp-game"><canvas class="bp-gl"></canvas><canvas class="bp-hud"></canvas>
      <div class="bp-top"></div><div class="bp-feed"></div><div class="bp-msgs"></div><div class="bp-center"></div><div class="bp-hint"></div>
      <div class="bp-me"></div><div class="bp-inv"></div><div class="bp-plant" style="display:none"><i></i></div>${touchDevice() ? touchHtml() : ""}<div class="bp-buy" style="display:none"></div>
      <div class="bp-board" style="display:none"></div><div class="bp-chat" style="display:none"></div>
      <div class="bp-pause"><div><h3>${esc(T("app.blockpost.title"))}</h3><p>${esc(T("bp.click"))}</p>
        <div class="buttons"><button class="btn flat" data-team="t">${esc(T("bp.join_t"))}</button><button class="btn flat" data-team="ct">${esc(T("bp.join_ct"))}</button><button class="btn flat" data-quit>${esc(T("bp.quit"))}</button></div></div></div></div>`;
    cv = root.querySelector(".bp-gl"); hud = root.querySelector(".bp-hud"); hx = hud.getContext("2d");
    if (!initGL()) return lobby(T("bp.no_webgl"));
    snaps = []; S = ME = null; MAP = null; mapBuf = null; keys.clear(); Y.apps.bp_pve?.reset?.();
    if (sel.mode === "pve") { try { await Y.loadApp("bp_pve"); } catch (e) { /* the shop falls back to the match menu */ } }
    connect();
    if (musicOn()) Y.music?.play(sel.mode === "pve" ? "survival" : "blockpost");
    lastT = 0; raf = requestAnimationFrame(frame);
    const game = root.querySelector(".bp-game");
    touch.on = false; touch.mx = touch.mz = 0;
    if (touchDevice()) touchSetup(game);
    game.addEventListener("click", (e) => {
      const b = e.target.closest("[data-buy]");
      if (b) { if (b.disabled) return; send({ t: "buy", i: b.dataset.buy }); sound("throw"); b.classList.add("bought"); setTimeout(() => buyOpen && refreshShop(), 180); return; }
      if (e.target.closest("[data-closebuy]")) return buyMenu(false);
      const sl = e.target.closest("[data-slot]");
      if (sl) { const s = +sl.dataset.slot; if (ME?.w[s]) { send({ t: "slot", s }); scoped = false; localAmmo = null; } return; }
      if (e.target.closest("[data-quit]")) { ws?.close(1000); return lobby(); }
      const tm = e.target.closest("[data-team]");
      if (tm) { send({ t: "team", team: tm.dataset.team }); return; }
      if (buyOpen) return;
      if (touch.on) {                                                    // phones: a tap outside the pause menu closes it
        const pz = root.querySelector(".bp-pause");
        if (pz?.classList.contains("on") && !e.target.closest(".bp-pause > div")) pz.classList.remove("on");
        if (!document.fullscreenElement && game.requestFullscreen) game.requestFullscreen().catch(() => {});
        return;
      }
      if (!document.fullscreenElement && game.requestFullscreen) {        // full screen lets the game keep Ctrl (crouch) away from the browser
        game.requestFullscreen().then(() => navigator.keyboard?.lock?.(["ControlLeft", "ControlRight", "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyR", "KeyE", "Tab", "Space"])).catch(() => {});
      }
      cv.requestPointerLock?.();
    });
    hud.style.pointerEvents = "none";
  }
  function onLock() {
    locked = document.pointerLockElement === cv;
    root?.querySelector(".bp-pause")?.classList.toggle("on", !locked && !buyOpen && !chatOpen);
    if (!locked) { firing = false; keys.clear(); }
  }
  function stop() {
    Y.music?.stop();
    cancelAnimationFrame(raf); raf = 0;
    if (ws) { try { ws.close(1000); } catch (e) { /* closed */ } ws = null; }
    if (document.pointerLockElement) document.exitPointerLock();
    try { navigator.keyboard?.unlock?.(); if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* not in full screen */ }
    gl = null; MAP = null; mapBuf = null; buyOpen = boardOpen = chatOpen = false;
    touch.on = false; touch.mx = touch.mz = 0; bodies.length = 0; tracers.length = 0;
  }

  async function open(rootEl) {
    root = rootEl;
    Y.gameMode("blockpost");
    lobby();
    addEventListener("keydown", onKey); addEventListener("keyup", onKey);
    addEventListener("mousemove", onMouse); addEventListener("mousedown", onMouse); addEventListener("mouseup", onMouse);
    addEventListener("wheel", onWheel, { passive: true }); document.addEventListener("pointerlockchange", onLock);
    const ctxMenu = (e) => { if (root?.querySelector(".bp-game")) e.preventDefault(); };
    addEventListener("contextmenu", ctxMenu);
    const prev = Y.onLeave;
    Y.onLeave = () => { prev && prev(); stop(); removeEventListener("keydown", onKey); removeEventListener("keyup", onKey); removeEventListener("mousemove", onMouse); removeEventListener("mousedown", onMouse); removeEventListener("mouseup", onMouse); removeEventListener("wheel", onWheel); removeEventListener("contextmenu", ctxMenu); document.removeEventListener("pointerlockchange", onLock); root = null; };
    root.onclick = async (e) => {
      if (e.target.closest("[data-play]")) return start();
      const sk = e.target.closest("[data-skin]");
      if (sk) { skin = sk.dataset.skin; try { localStorage.setItem("yanos-bp-skin", skin); } catch (err) {} return lobby(); }
      const md = e.target.closest("[data-mode]"), mp = e.target.closest("[data-map]");
      if (md || mp) { if (md) sel.mode = md.dataset.mode; if (mp) sel.map = mp.dataset.map; if (!mapKeys().includes(sel.map)) sel.map = mapKeys()[0]; try { localStorage.setItem("yanos-bp-sel", JSON.stringify(sel)); } catch (err) {} return lobby(); }
      if (e.target.closest("[data-top]")) {
        const top = await Y.gameTop("blockpost", sel.mode === "pve" ? "survival" : "kills");
        Y.sheet(`<h3>${esc(T(sel.mode === "pve" ? "bp.top_pve" : "bp.top"))}</h3>${top.length ? `<div class="sheet-list">${top.slice(0, 30).map((x, n) => `<div class="row ${x.me ? "me-row" : ""}"><div class="gc-rank">${n + 1}</div><div class="gc-av">${Y.gameAv(x.avatar, 32)}</div>
          <div class="body"><div class="name">${esc(x.nick)}</div></div><div class="value"><b>${x.score}</b></div></div>`).join("")}</div>` : `<div class="empty">${esc(T("spider.no_top"))}</div>`}`);
      }
    };
  }
  // what the survival part (bp_pve.js) may use from here
  const api = { send, get S() { return S; }, get ME() { return ME; }, get touch() { return touch.on; }, get W() { return W; }, get GEAR() { return GEAR; }, get root() { return root; }, note, centerText, sound,
    cube, boxM, interpZ, groundAt, dist3, shake: (v) => { shake = Math.max(shake, v); }, get PVE() { return PVE; }, get MAP() { return MAP; }, get PROPS() { return PROPS; }, get ATMO() { return ATMO; },
    tracer: (a, b) => tracers.push({ a, b, t0: performance.now(), until: performance.now() + 70 }), wIcon, wStats, shopCard, shopHead, fr, bx, root3, mulc3, weaponModel, glowOn, glowOff, project, dpr: () => hud.width / Math.max(1, hud.clientWidth), players: () => interp(),
    setBuy: (v) => { buyOpen = v; if (v && document.pointerLockElement) document.exitPointerLock(); }, get P() { return P; } };
  Y.apps.blockpost = { render: open, _t: { P, get S() { return S; }, get snaps() { return snaps; }, fire: () => fire(performance.now()), get api() { return api; } } };   // _t: for checks in a browser
})();
