// Gems — match three: swipe a gem (or tap two) to swap neighbours; three or more of a kind disappear, the rest fall down.
// Four in a row make a line gem (clears its row or column), an L / T makes a bomb (3×3), five make a rainbow gem
// (clears every gem of one colour); two special gems swapped together make a bigger blast.
// Levels are generated from their number (a seeded generator): board size and shape, colours, moves, a target score
// and goals — collect a colour, clear the jelly, break the stones — on a difficulty curve with easier breathers.
// Twenty levels make a location (meadow, lagoon, dunes…), the map scrolls through thousands of them, drawn on demand.
// Endless: Relax (no move limit) and Time chase (matches add time), each with its own best score.
// Results go to the Games leaderboard under the player's nickname. Saves: docs match3/state ("progress").
(function () {
  // ======================= the engine: levels and rules, no DOM (node can load this file to test it) =======================
  const M3 = (() => {
    const WORLD = 20, THEMES = 10, MAX_LEVEL = 10000;
    /** mulberry32: the same level number always gives the same level. */
    const rngFor = (seed) => { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];
    const round50 = (x) => Math.max(50, Math.round(x / 50) * 50);

    // ---- level generator ----
    const SHAPES = ["corners", "diamond", "center", "notch", "pillars", "squares", "ring", "sprinkle", "hourglass", "steps"];
    /** Holes are mirrored left-right, so every board looks drawn on purpose. */
    function holesFor(R, C, shape, rnd) {
      const h = new Uint8Array(R * C), mr = (R - 1) / 2, mc = (C - 1) / 2;
      const set = (r, c) => { if (r >= 0 && r < R && c >= 0 && c < C) { h[r * C + c] = 1; h[r * C + (C - 1 - c)] = 1; } };
      const each = (fn) => { for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (fn(r, c)) set(r, c); };
      switch (shape) {
        case "corners": { const k = 1 + Math.floor(rnd() * 2); each((r, c) => r < k && c < k - r || R - 1 - r < k && c < k - (R - 1 - r)); break; }
        case "diamond": { const rad = Math.max(mr, mc) + 0.9 + rnd() * 0.8; each((r, c) => Math.abs(r - mr) + Math.abs(c - mc) > rad); break; }
        case "center": { const w = rnd() < 0.5 ? 0.5 : 0.1; each((r, c) => Math.abs(r - mr) <= w && Math.abs(c - mc) <= w); break; }
        case "ring": { each((r, c) => Math.abs(r - mr) <= 1 && Math.abs(c - mc) <= 1 && !(Math.abs(r - mr) < 0.6 && Math.abs(c - mc) < 0.6) && (Math.abs(r - mr) + Math.abs(c - mc) <= 1.6)); break; }
        case "notch": { const k = 1 + Math.floor(rnd() * 2); each((r, c) => (r < k || r > R - 1 - k) && Math.abs(c - mc) < 0.6); break; }
        case "pillars": { const c0 = C >= 8 ? 2 : 1; each((r, c) => c === c0 && Math.abs(r - mr) <= 1.1); break; }
        case "squares": each((r, c) => c < 2 && (r < 2 || r > R - 3)); break;
        case "sprinkle": each((r, c) => r > 0 && r < R - 1 && c > 0 && c < C / 2 && rnd() < 0.09); break;
        case "hourglass": each((r, c) => (c === 0 && Math.abs(r - mr) <= 1.6) || (c === 1 && Math.abs(r - mr) <= 0.6)); break;
        case "steps": each((r, c) => r < 3 && c < 3 - r); break;
      }
      let free = 0; for (let i = 0; i < h.length; i++) free += !h[i];
      return free >= 42 ? h : new Uint8Array(R * C);
    }
    /** Cells for jelly or stones: a mirrored pattern on cells that hold gems. */
    function patternCells(R, C, want, kind, rnd, taken) {
      const out = new Set(), mc = (C - 1) / 2, mr = (R - 1) / 2;
      const ok = (r, c) => r >= 0 && r < R && c >= 0 && c < C && !taken[r * C + c];
      const add = (r, c) => { if (ok(r, c) && ok(r, C - 1 - c)) { out.add(r * C + c); out.add(r * C + C - 1 - c); } };
      const cand = [];
      for (let r = 0; r < R; r++) for (let c = 0; c <= Math.floor(mc); c++) {
        let w = 1;
        if (kind === "center") w = 1 / (1 + Math.abs(r - mr) + Math.abs(c - mc));
        if (kind === "bottom") w = (r + 1) / R;
        if (kind === "edges") w = c === 0 || r === 0 || r === R - 1 ? 3 : 0.2;
        if (kind === "rows") w = r % 3 === 1 ? 3 : 0.05;
        cand.push([r, c, w * (0.3 + rnd())]);
      }
      cand.sort((a, b) => b[2] - a[2]);
      for (const [r, c] of cand) { if (out.size >= want) break; add(r, c); }
      return out;
    }
    // what an average player gets per move (measured with a bot on generated boards), by number of colours
    const PPM = { 4: 1100, 5: 420, 6: 200 }, CPM = { 4: 3.2, 5: 1.6, 6: 1.1 };
    function levelConf(n) {
      n = clamp(Math.floor(n) || 1, 1, MAX_LEVEL);
      const rnd = rngFor(Math.imul(n, 2654435761) ^ 0x5bd1e995);
      const world = Math.floor((n - 1) / WORLD), pos = (n - 1) % WORLD;
      const easy = n > 8 && (pos === 0 || pos === 6 || pos === 13);               // breathers between the harder ones
      const hard = n > 12 && (pos === 19 || pos === 9);                            // the end of a location, and its middle
      let d = 0.12 + 0.6 * (1 - Math.exp(-n / 450)) + 0.18 * (pos / 19) + (rnd() - 0.5) * 0.08;
      if (easy) d -= 0.3; if (hard) d += 0.06;
      d = clamp(n <= 12 ? Math.min(d, 0.02 * n) : d, 0, 1);
      const [R, C] = n <= 8 ? [8, 8] : pick(rnd, [[8, 8], [8, 8], [9, 8], [9, 9], [8, 7], [9, 7], [7, 8], [9, 9]]);
      const shape = n < 6 ? "none" : rnd() < Math.min(0.8, 0.25 + n / 80) ? pick(rnd, SHAPES) : "none";
      const hole = holesFor(R, C, shape, rnd);
      let free = 0; for (let i = 0; i < hole.length; i++) free += !hole[i];
      const kinds = n <= 3 ? 4 : n <= 15 || easy ? 5 : d > 0.5 && rnd() < 0.3 + d * 0.4 ? 6 : 5;
      const moves = clamp(Math.round(20 + rnd() * 8 - d * 4 + (easy ? 4 : 0) + (hard ? 2 : 0)), 15, 32);
      const f = 0.48 + 0.3 * d;                                                     // how much of a good player's pace the level asks
      const stone = new Int8Array(R * C), jelly = new Int8Array(R * C), goals = [];
      const avail = ["collect"]; if (n >= 8) avail.push("jelly", "jelly"); if (n >= 14) avail.push("stone", "stone");
      const types = n <= 3 ? [] : [n === 8 ? "jelly" : n === 14 ? "stone" : pick(rnd, avail)];
      if (types.length && n >= 30 && !easy && rnd() < 0.2 + 0.35 * d) { const t2 = pick(rnd, avail.filter((t) => t !== types[0])); if (t2) types.push(t2); }
      const share = types.length > 1 ? 0.62 : 1;
      for (const t of types) {
        if (t === "collect") {
          const two = n >= 20 && rnd() < 0.3, k1 = Math.floor(rnd() * kinds);
          const cnt = Math.max(8, Math.round(moves * CPM[kinds] * f * share * (two ? 0.62 : 1)));
          goals.push({ t: "collect", kind: k1, count: cnt });
          if (two) goals.push({ t: "collect", kind: (k1 + 1 + Math.floor(rnd() * (kinds - 1))) % kinds, count: cnt });
        } else if (t === "stone") {
          const two = d > 0.45 && rnd() < d, cells = patternCells(R, C, Math.round(clamp(moves * 0.36 * f * share / (two ? 1.5 : 1), 4, free * 0.3)), pick(rnd, ["center", "bottom", "edges", "rows", "any"]), rnd, Uint8Array.from(hole, (x, i) => x || jelly[i]));
          cells.forEach((i) => { stone[i] = two && rnd() < 0.6 ? 2 : 1; });
          let s = 0; stone.forEach((x) => (s += x)); goals.push({ t: "stone", count: s });
        } else {
          const two = d > 0.4 && rnd() < d, taken = Uint8Array.from(hole, (x, i) => x || stone[i]);
          const cells = patternCells(R, C, Math.round(clamp(moves * (kinds > 5 ? 0.55 : 0.75) * f * share / (two ? 1.4 : 1), 6, free * 0.75)), pick(rnd, ["center", "bottom", "edges", "rows", "any"]), rnd, taken);
          cells.forEach((i) => { jelly[i] = two && rnd() < 0.5 ? 2 : 1; });
          let s = 0; jelly.forEach((x) => (s += x)); goals.push({ t: "jelly", count: s });
        }
      }
      let open = 0; for (let i = 0; i < hole.length; i++) open += !hole[i] && !stone[i];
      const target = round50(moves * PPM[kinds] * f * (goals.length ? 0.85 : 1) * clamp(Math.pow(open / 64, 1.4), 0.45, 1.15));
      return { n, world, theme: world % THEMES, pos, R, C, hole, stone, jelly, kinds, moves, target, goals, easy, hard, d };
    }
    const endlessConf = (mode) => ({ n: 0, mode, theme: mode === "timed" ? 5 : 1, R: 8, C: 8, kinds: mode === "timed" ? 5 : 6, moves: Infinity, target: 0, goals: [] });
    const starsFor = (s, t) => (s >= t * 2 ? 3 : s >= t * 1.5 ? 2 : s >= t ? 1 : 0);

    // ---- the board ----
    function newGame(conf, rnd) {
      const n = conf.R * conf.C;
      const S = { R: conf.R, C: conf.C, hole: conf.hole || new Uint8Array(n), stone: Int8Array.from(conf.stone || new Int8Array(n)), jelly: Int8Array.from(conf.jelly || new Int8Array(n)),
        gem: new Array(n).fill(null), kinds: conf.kinds, rnd: rnd || Math.random, id: 1, moves: conf.moves, score: 0, got: [0, 0, 0, 0, 0, 0], conf };
      fillBoard(S);
      return S;
    }
    const holds = (S, i) => !S.hole[i] && !S.stone[i];
    const gemAt = (S, r, c) => (r >= 0 && r < S.R && c >= 0 && c < S.C ? S.gem[r * S.C + c] : null);
    const newGem = (S, kind, sp = null) => ({ id: S.id++, kind, sp });
    const sameAt = (S, r, c, k) => { const g = gemAt(S, r, c); return !!g && g.kind === k && g.sp !== "r"; };
    function fillBoard(S) {
      for (let tries = 0; ; tries++) {
        for (let r = 0; r < S.R; r++) for (let c = 0; c < S.C; c++) {
          const i = r * S.C + c;
          if (!holds(S, i)) { S.gem[i] = null; continue; }
          let k, guard = 0;
          do { k = Math.floor(S.rnd() * S.kinds); } while (guard++ < 30 && ((sameAt(S, r, c - 1, k) && sameAt(S, r, c - 2, k)) || (sameAt(S, r - 1, c, k) && sameAt(S, r - 2, c, k))));
          S.gem[i] = newGem(S, k);
        }
        if ((!findRuns(S).length && hasMove(S)) || tries > 300) return;
      }
    }
    function lineLen(S, r, c, dr, dc) {
      const g = gemAt(S, r, c);
      if (!g || g.sp === "r") return 0;
      let n = 1;
      for (let k = 1; sameAt(S, r + dr * k, c + dc * k, g.kind); k++) n++;
      for (let k = 1; sameAt(S, r - dr * k, c - dc * k, g.kind); k++) n++;
      return n;
    }
    const makesMatch = (S, i) => { const r = Math.floor(i / S.C), c = i % S.C; return lineLen(S, r, c, 0, 1) >= 3 || lineLen(S, r, c, 1, 0) >= 3; };
    function swapOk(S, a, b) {
      const A = S.gem[a], B = S.gem[b];
      if (!A || !B) return false;
      if (A.sp === "r" || B.sp === "r" || (A.sp && B.sp)) return true;
      S.gem[a] = B; S.gem[b] = A;
      const ok = makesMatch(S, a) || makesMatch(S, b);
      S.gem[a] = A; S.gem[b] = B;
      return ok;
    }
    function allMoves(S, first = false) {
      const out = [];
      for (let i = 0; i < S.gem.length; i++) {
        if (!S.gem[i]) continue;
        const c = i % S.C;
        if (c < S.C - 1 && swapOk(S, i, i + 1)) { out.push([i, i + 1]); if (first) return out; }
        if (i + S.C < S.gem.length && swapOk(S, i, i + S.C)) { out.push([i, i + S.C]); if (first) return out; }
      }
      return out;
    }
    const hasMove = (S) => allMoves(S, true).length > 0;
    /** A good move to show: one that makes a special gem if there is one. */
    function findHint(S) {
      const all = allMoves(S);
      if (!all.length) return null;
      const score = ([a, b]) => {
        const A = S.gem[a], B = S.gem[b];
        if (A.sp && B.sp || A.sp === "r" || B.sp === "r") return 10;
        S.gem[a] = B; S.gem[b] = A;
        let best = 0;
        for (const i of [a, b]) { const r = Math.floor(i / S.C), c = i % S.C; best = Math.max(best, lineLen(S, r, c, 0, 1), lineLen(S, r, c, 1, 0)); }
        S.gem[a] = A; S.gem[b] = B;
        return best + Math.random() * 0.5;
      };
      return all.map((m) => [score(m), m]).sort((x, y) => y[0] - x[0])[0][1];
    }
    /** Runs of three or more along rows and columns (holes, stones and rainbow gems break a run). */
    function findRuns(S) {
      const runs = [], { R, C } = S;
      for (let r = 0; r < R; r++) for (let c = 0; c < C;) {
        const g = S.gem[r * C + c]; let e = c + 1;
        if (g && g.sp !== "r") while (e < C && sameAt(S, r, e, g.kind)) e++;
        if (g && g.sp !== "r" && e - c >= 3) runs.push({ cells: Array.from({ length: e - c }, (_, k) => r * C + c + k), dir: "h" });
        c = e;
      }
      for (let c = 0; c < C; c++) for (let r = 0; r < R;) {
        const g = S.gem[r * C + c]; let e = r + 1;
        if (g && g.sp !== "r") while (e < R && sameAt(S, e, c, g.kind)) e++;
        if (g && g.sp !== "r" && e - r >= 3) runs.push({ cells: Array.from({ length: e - r }, (_, k) => (r + k) * C + c), dir: "v" });
        r = e;
      }
      return runs;
    }
    /** Which cells go, and which special gems are born: five → rainbow, a cross → bomb, four → a line gem. */
    function planRuns(S, runs, swapped) {
      const kill = new Set(), make = [], count = {};
      runs.forEach((run) => run.cells.forEach((i) => { count[i] = (count[i] || 0) + 1; kill.add(i); }));
      for (const run of runs) {
        const cross = run.cells.find((i) => count[i] > 1);
        const pos = cross ?? (swapped && run.cells.find((i) => swapped.includes(i))) ?? run.cells[Math.floor(run.cells.length / 2)];
        const kind = S.gem[run.cells[0]].kind, taken = make.some((m) => m.i === pos);
        if (taken) continue;
        if (run.cells.length >= 5) make.push({ i: pos, kind: -1, sp: "r" });
        else if (cross !== undefined) make.push({ i: pos, kind, sp: "b" });
        else if (run.cells.length === 4) make.push({ i: pos, kind, sp: run.dir === "h" ? "v" : "h" });
      }
      return { kill, make };
    }
    const rowCells = (S, r) => Array.from({ length: S.C }, (_, c) => r * S.C + c).filter((i) => r >= 0 && r < S.R && !S.hole[i]);
    const colCells = (S, c) => Array.from({ length: S.R }, (_, r) => r * S.C + c).filter((i) => c >= 0 && c < S.C && !S.hole[i]);
    function areaCells(S, r0, c0, rad) {
      const out = [];
      for (let r = r0 - rad; r <= r0 + rad; r++) for (let c = c0 - rad; c <= c0 + rad; c++) if (r >= 0 && r < S.R && c >= 0 && c < S.C && !S.hole[r * S.C + c]) out.push(r * S.C + c);
      return out;
    }
    /** Two special gems swapped together (or a rainbow with anything). */
    function combo(S, p, q) {
      const A = S.gem[p], B = S.gem[q], kill = new Set([p, q]), fx = [], fired = new Set([p, q]);
      const r = Math.floor(p / S.C), c = p % S.C;
      if (A.sp === "r" && B.sp === "r") {
        S.gem.forEach((g, i) => g && kill.add(i));
        fx.push({ t: "zap", i: p, to: [...kill] }, { t: "area", r, c, rad: Math.max(S.R, S.C) });
      } else if (A.sp === "r" || B.sp === "r") {
        const [ri, oi] = A.sp === "r" ? [p, q] : [q, p], o = S.gem[oi], to = [];
        S.gem.forEach((g, i) => {
          if (!g || g.sp === "r" || g.kind !== o.kind) return;
          to.push(i); kill.add(i);
          if (o.sp && i !== oi) g.sp = o.sp === "b" ? "b" : S.rnd() < 0.5 ? "h" : "v";
        });
        if (o.sp) fired.delete(oi);
        fx.push({ t: "zap", i: ri, to });
      } else {
        const lines = (A.sp !== "b") + (B.sp !== "b");
        let area = [];
        if (lines === 2) { area = [...rowCells(S, r), ...colCells(S, c)]; fx.push({ t: "row", r }, { t: "col", c }); }
        else if (lines === 1) { for (let k = -1; k <= 1; k++) { area.push(...rowCells(S, r + k), ...colCells(S, c + k)); if (r + k >= 0 && r + k < S.R) fx.push({ t: "row", r: r + k }); if (c + k >= 0 && c + k < S.C) fx.push({ t: "col", c: c + k }); } }
        else { area = areaCells(S, r, c, 2); fx.push({ t: "area", r, c, rad: 2 }); }
        area.forEach((i) => kill.add(i));
      }
      return { kill, fx, fired };
    }
    const sum = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
    const snap = (S) => ({ score: S.score, moves: S.moves, got: S.got.slice(), jellyLeft: sum(S.jelly), stoneLeft: sum(S.stone) });
    /** One clearing: blasts of special gems spread, jelly and stones take a hit, points, then everything falls. */
    function clearStep(S, kill, make, chain, fx, fired) {
      const queue = [...kill];
      for (let n = 0; n < queue.length; n++) {
        const i = queue[n], g = S.gem[i];
        if (!g || !g.sp || fired.has(i)) continue;
        fired.add(i);
        const r = Math.floor(i / S.C), c = i % S.C;
        let area;
        if (g.sp === "h") { area = rowCells(S, r); fx.push({ t: "row", r }); }
        else if (g.sp === "v") { area = colCells(S, c); fx.push({ t: "col", c }); }
        else if (g.sp === "b") { area = areaCells(S, r, c, 1); fx.push({ t: "area", r, c, rad: 1 }); }
        else {                                                         // a rainbow caught in a blast takes the commonest colour
          const cnt = new Array(6).fill(0); S.gem.forEach((h) => h && h.sp !== "r" && cnt[h.kind]++);
          const k = cnt.indexOf(Math.max(...cnt)); area = [];
          S.gem.forEach((h, j) => h && h.sp !== "r" && h.kind === k && area.push(j));
          fx.push({ t: "zap", i, to: area.slice() });
        }
        area.forEach((j) => { if (!kill.has(j)) { kill.add(j); queue.push(j); } });
      }
      make.forEach((m) => kill.delete(m.i));
      const removed = [], jelly = [], hit = new Set();
      const hitStone = (i) => { if (S.stone[i] > 0 && !hit.has(i)) hit.add(i); };
      kill.forEach((i) => {
        if (S.stone[i] > 0) return hitStone(i);
        const g = S.gem[i];
        if (!g) return;
        removed.push({ i, g }); S.gem[i] = null;
        if (g.kind >= 0) S.got[g.kind]++;
        if (S.jelly[i] > 0) { S.jelly[i]--; jelly.push({ i, left: S.jelly[i] }); }
        const r = Math.floor(i / S.C), c = i % S.C;
        if (c > 0) hitStone(i - 1); if (c < S.C - 1) hitStone(i + 1); if (r > 0) hitStone(i - S.C); if (r < S.R - 1) hitStone(i + S.C);
      });
      const stones = [...hit].map((i) => ({ i, left: --S.stone[i] }));
      const made = [];
      make.forEach((m) => { const g = S.gem[m.i]; if (g) { g.sp = m.sp; g.kind = m.kind; made.push({ i: m.i, g, sp: m.sp, kind: m.kind }); } });
      const pts = removed.length * 20 * Math.max(1, chain) + made.length * 60 + jelly.length * 40 + stones.length * 60;
      S.score += pts;
      const bonus = chain === 4 && Number.isFinite(S.moves);
      if (bonus) S.moves++;
      const fall = gravity(S);
      return { kill: removed, made, fx, jelly, stones, pts, chain, bonus, fall, ...snap(S) };
    }
    /** Every column falls along its cells (holes and stones are skipped); new gems come from above the board. */
    function gravity(S) {
      const fall = [];
      for (let c = 0; c < S.C; c++) {
        const cells = [];
        for (let r = 0; r < S.R; r++) if (holds(S, r * S.C + c)) cells.push(r * S.C + c);
        const have = cells.filter((i) => S.gem[i]).map((i) => ({ g: S.gem[i], from: Math.floor(i / S.C) }));
        cells.forEach((i) => (S.gem[i] = null));
        let k = cells.length - 1;
        for (let j = have.length - 1; j >= 0; j--, k--) {
          S.gem[cells[k]] = have[j].g;
          if (cells[k] !== have[j].from * S.C + c) fall.push({ g: have[j].g, i: cells[k], from: have[j].from });
        }
        for (let t = k; t >= 0; t--) { const g = newGem(S, Math.floor(S.rnd() * S.kinds)); S.gem[cells[t]] = g; fall.push({ g, i: cells[t], from: t - (k + 1) }); }
      }
      return fall;
    }
    function reshuffle(S) {
      const cells = []; S.gem.forEach((g, i) => g && cells.push(i));
      for (let tries = 0; tries < 1000; tries++) {
        const gs = cells.map((i) => S.gem[i]);
        for (let i = gs.length - 1; i > 0; i--) { const j = Math.floor(S.rnd() * (i + 1)); [gs[i], gs[j]] = [gs[j], gs[i]]; }
        if (tries > 60) gs.forEach((g) => { if (!g.sp) g.kind = Math.floor(S.rnd() * S.kinds); });
        cells.forEach((i, n) => (S.gem[i] = gs[n]));
        if (!findRuns(S).length && hasMove(S)) break;
      }
      return { shuffle: cells.map((i) => ({ i, g: S.gem[i] })), ...snap(S) };
    }
    function resolve(S, steps, first, swapped) {
      let chain = 1;
      if (first) { steps.push(clearStep(S, first.kill, [], chain++, first.fx, first.fired)); swapped = null; }
      for (let guard = 0; guard < 200; guard++) {
        const runs = findRuns(S);
        if (!runs.length) break;
        const { kill, make } = planRuns(S, runs, swapped);
        steps.push(clearStep(S, kill, make, chain++, [], new Set()));
        swapped = null;
      }
      if (!hasMove(S)) steps.push(reshuffle(S));
      return steps;
    }
    /** A move: null if it isn't one; otherwise the list of steps for the screen to play back. */
    function swap(S, a, b) {
      const ra = Math.floor(a / S.C), rb = Math.floor(b / S.C), adj = Math.abs(ra - rb) + Math.abs((a % S.C) - (b % S.C)) === 1;
      if (!(S.moves > 0) || !adj || !swapOk(S, a, b)) return null;
      const A = S.gem[a], B = S.gem[b];
      S.gem[a] = B; S.gem[b] = A; S.moves--;
      const steps = [{ swap: [a, b], ga: B, gb: A, ...snap(S) }];
      const first = A.sp === "r" || B.sp === "r" || (A.sp && B.sp) ? combo(S, b, a) : null;
      return resolve(S, steps, first, [a, b]);
    }
    /** Moves left at the end become line gems that go off one after another. */
    function finale(S, count) {
      const cand = []; S.gem.forEach((g, i) => g && !g.sp && cand.push(i));
      for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(S.rnd() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
      const picks = cand.slice(0, count);
      picks.forEach((i) => (S.gem[i].sp = S.rnd() < 0.5 ? "h" : "v"));
      S.moves = 0;
      const steps = [{ made: picks.map((i) => ({ i, g: S.gem[i], sp: S.gem[i].sp, kind: S.gem[i].kind })), kill: [], fall: [], fx: [], jelly: [], stones: [], pts: 0, chain: 0, ...snap(S) }];
      return resolve(S, steps, { kill: new Set(picks), fx: [], fired: new Set() }, null);
    }
    const goalLeft = (g, st) => Math.max(0, g.t === "collect" ? g.count - st.got[g.kind] : g.t === "jelly" ? st.jellyLeft : st.stoneLeft);
    const passed = (conf, st) => st.score >= conf.target && conf.goals.every((g) => goalLeft(g, st) === 0);
    const clone = (S, rnd) => ({ ...S, stone: S.stone.slice(), jelly: S.jelly.slice(), gem: S.gem.map((g) => g && { ...g }), got: S.got.slice(), rnd: rnd || S.rnd });
    return { WORLD, THEMES, MAX_LEVEL, rngFor, levelConf, endlessConf, starsFor, newGame, swap, allMoves, hasMove, findRuns, findHint, finale, goalLeft, passed, snap, clone };
  })();
  if (typeof window === "undefined") { globalThis.M3 = M3; return; }      // node: the engine alone, for tests

  // ======================= the screen =======================
  const Y = window.Yan, { T, esc } = Y;
  const db = Y.docs("match3", "state");
  const LOOK = [                                       // the six gems: colour, its light and shade, and the outline
    { c: "#e5405a", hi: "#ffb8c2", lo: "#7a0d22" },
    { c: "#3a7fe3", hi: "#b9d8ff", lo: "#123883" },
    { c: "#25ad68", hi: "#aef5cb", lo: "#0a5631" },
    { c: "#f2b322", hi: "#fff1b8", lo: "#9a5c00" },
    { c: "#9a52e3", hi: "#e5ccff", lo: "#481983" },
    { c: "#d3dde8", hi: "#ffffff", lo: "#6f7d8f" },
  ];
  const poly = (n, rad, rot = -90) => Array.from({ length: n }, (_, i) => { const a = (rot + i * 360 / n) * Math.PI / 180; return [50 + rad * Math.cos(a), 50 + rad * Math.sin(a)]; });
  const starPts = (n, ro, ri) => Array.from({ length: n * 2 }, (_, i) => { const a = (-90 + i * 180 / n) * Math.PI / 180, r = i % 2 ? ri : ro; return [50 + r * Math.cos(a), 52 + r * Math.sin(a)]; });
  const SHAPE = [
    { pts: poly(6, 46), table: 0.5 },                                                                     // ruby: a hexagon
    { pts: [[50, 3], [93, 50], [50, 97], [7, 50]], table: 0.48 },                                         // sapphire: a rhombus
    { pts: [[30, 8], [70, 8], [91, 29], [91, 71], [70, 92], [30, 92], [9, 71], [9, 29]], table: 0.6 },   // emerald cut
    { pts: starPts(5, 48, 23), table: 0.46 },                                                             // topaz: a star
    { pts: [[24, 9], [76, 9], [93, 38], [50, 95], [7, 38]], table: 0.52 },                                // amethyst: a shield
    { pts: poly(12, 45, -75), table: 0.56 },                                                              // diamond: a brilliant
  ];
  const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * t)).join(",")})`; };
  const P = (pts) => "M" + pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L") + "Z";
  /** A faceted gem: every facet lit by its angle to a light at the top left, a bright table, a highlight, a sparkle. */
  function gemSymbol(k) {
    const { c, hi, lo } = LOOK[k], { pts, table } = SHAPE[k];
    const tp = pts.map(([x, y]) => [50 + (x - 50) * table - 2, 50 + (y - 50) * table - 3]);
    let facets = "";
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length, mx = (pts[i][0] + pts[j][0]) / 2 - 50, my = (pts[i][1] + pts[j][1]) / 2 - 50;
      const len = Math.hypot(mx, my) || 1, s = (mx / len) * -0.6 + (my / len) * -0.8;
      facets += `<path d="${P([pts[i], pts[j], tp[j], tp[i]])}" fill="${s >= 0 ? mix(c, hi, s * 0.7) : mix(c, lo, -s * 0.65)}"/>`;
    }
    const xs = tp.map((p) => p[0]), ys = tp.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    return `<symbol id="m3k${k}" viewBox="0 0 100 100" overflow="visible">
      <path d="${P(pts)}" transform="translate(1.5 4.5)" fill="#000" opacity=".22"/>
      <path d="${P(pts)}" fill="${c}"/>${facets}
      <path d="${P(tp)}" fill="url(#m3t${k})"/>
      <path d="${P(pts)}" fill="none" stroke="${lo}" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="${P(tp)}" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="1.2" stroke-linejoin="round"/>
      <ellipse cx="${x0 + w * 0.32}" cy="${y0 + h * 0.3}" rx="${w * 0.2}" ry="${h * 0.09}" transform="rotate(-32 ${x0 + w * 0.32} ${y0 + h * 0.3})" fill="#fff" opacity=".7"/>
      <path d="M${x0 + w * 0.72} ${y0 + h * 0.62}l2 -6l2 6l6 2l-6 2l-2 6l-2 -6l-6 -2z" fill="#fff" opacity=".55"/></symbol>`;
  }
  const defsSvg = () => `<svg class="m3-defs" width="0" height="0" aria-hidden="true"><defs>
      ${LOOK.map((g, k) => `<linearGradient id="m3t${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${g.hi}"/><stop offset=".55" stop-color="${mix(g.c, g.hi, 0.25)}"/><stop offset="1" stop-color="${g.c}"/></linearGradient>`).join("")}
      <radialGradient id="m3rb" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#4a3b7a"/><stop offset=".7" stop-color="#1d1438"/><stop offset="1" stop-color="#0e0a1e"/></radialGradient>
      <radialGradient id="m3core" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff6c8"/><stop offset="1" stop-color="#ffb84a" stop-opacity="0"/></radialGradient>
      <linearGradient id="m3stone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9b3a8"/><stop offset="1" stop-color="#7c766c"/></linearGradient>
      ${LOOK.map((_, k) => gemSymbol(k)).join("")}${Object.keys(MOTIF).map((m) => `<symbol id="m3m-${m}" viewBox="0 0 24 24">${MOTIF[m]}</symbol>`).join("")}</defs></svg>`;
  const LINE = '<g class="m3-ln"><rect x="5" y="37" width="90" height="8" rx="4"/><rect x="5" y="55" width="90" height="8" rx="4"/><path d="M1 50 L11 41 L11 59 Z M99 50 L89 41 L89 59 Z"/></g>';
  function gemSvg(kind, sp) {
    if (sp === "r") return `<svg viewBox="0 0 100 100" overflow="visible"><circle cx="51" cy="54" r="43" fill="#000" opacity=".22"/><circle cx="50" cy="50" r="43" fill="url(#m3rb)" stroke="#0b0716" stroke-width="2.5"/>
      <g class="m3-rbw">${LOOK.map((g, i) => { const a0 = i * 60 * Math.PI / 180, a1 = (i + 1) * 60 * Math.PI / 180, p = (a, r) => `${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
        return `<path d="M${p(a0, 15)}L${p(a0, 36)}A36 36 0 0 1 ${p(a1, 36)}L${p(a1, 15)}A15 15 0 0 0 ${p(a0, 15)}Z" fill="${g.c}" opacity=".95"/>`; }).join("")}</g>
      <circle cx="50" cy="50" r="14" fill="url(#m3core)"/><ellipse cx="36" cy="27" rx="13" ry="6" transform="rotate(-30 36 27)" fill="#fff" opacity=".45"/></svg>`;
    const over = sp === "h" ? LINE : sp === "v" ? LINE.replace('class="m3-ln"', 'class="m3-ln" transform="rotate(90 50 50)"')
      : sp === "b" ? '<circle class="m3-ring" cx="50" cy="50" r="33" fill="none" stroke="#fff" stroke-width="4.5" stroke-dasharray="8 6"/><circle cx="50" cy="50" r="17" fill="url(#m3core)"/>' : "";
    const art = skin && skin.gems[kind] ? `<image href="${skin.gems[kind]}" x="4" y="4" width="92" height="92" preserveAspectRatio="xMidYMid meet"/>` : `<use href="#m3k${kind}" width="100" height="100"/>`;
    return `<svg viewBox="0 0 100 100" overflow="visible">${art}${over}</svg>`;
  }
  const jellySvg = () => '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="#f58fc0" opacity=".85"/><rect x="5" y="4.5" width="9" height="3" rx="1.5" fill="#fff" opacity=".6"/></svg>';
  const stoneSvg = (hp) => `<svg viewBox="0 0 100 100"><path d="M14 30 L34 10 L70 8 L92 30 L90 72 L68 92 L30 92 L8 70 Z" fill="url(#m3stone)" stroke="#5d584f" stroke-width="3" stroke-linejoin="round"/>
    <path d="M24 32 L38 18 L66 16" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/>
    ${hp >= 2 ? '<path d="M16 50 L84 50 M50 12 L50 90" stroke="#5d584f" stroke-opacity=".5" stroke-width="5"/><circle cx="50" cy="50" r="10" fill="#8a8478" stroke="#5d584f" stroke-width="3"/>' : '<path d="M30 30 L46 48 L40 66 L58 80 M46 48 L66 44" fill="none" stroke="#4a463f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'}</svg>`;

  // ---- locations: calm procedural scenes ----
  const MOTIF = {
    tree: '<circle cx="12" cy="9" r="7" fill="currentColor"/><rect x="11" y="14" width="2" height="8" fill="currentColor"/>',
    wave: '<path d="M1 14 Q6 8 12 14 T23 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    sun: '<circle cx="12" cy="12" r="6" fill="currentColor"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4M4 4l3 3M17 17l3 3M20 4l-3 3M7 17l-3 3" stroke="currentColor" stroke-width="1.6"/>',
    blossom: '<g fill="currentColor">' + [0, 72, 144, 216, 288].map((a) => `<ellipse cx="12" cy="6.5" rx="3.6" ry="5" transform="rotate(${a} 12 12)"/>`).join("") + '</g><circle cx="12" cy="12" r="2.4" fill="#fff" opacity=".7"/>',
    flake: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9 4l3 2 3-2M9 20l3-2 3 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    rock: '<path d="M2 20 L6 9 L11 12 L15 5 L22 20 Z" fill="currentColor"/>',
    pine: '<path d="M12 1 L19 10 H15 L21 17 H3 L9 10 H5 Z" fill="currentColor"/><rect x="11" y="17" width="2" height="5" fill="currentColor"/>',
    bubble: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="9" r="2" fill="currentColor"/>',
    star: '<path d="M12 1 L14 10 L23 12 L14 14 L12 23 L10 14 L1 12 L10 10 Z" fill="currentColor"/>',
    cloud: '<path d="M6 18a4.5 4.5 0 0 1 0-9 6 6 0 0 1 11.3-1.6A4.6 4.6 0 0 1 18.5 18Z" fill="currentColor"/>',
  };
  const THEME = [
    { sky: ["#d8ecfb", "#eef7e6"], far: "#bcdcb2", near: "#93c78c", acc: "#4f9a5a", motif: "tree", land: "hills" },
    { sky: ["#d3f0f2", "#eaf8f5"], far: "#a5d8db", near: "#69b8c2", acc: "#2f8f9c", motif: "wave", land: "waves" },
    { sky: ["#fde8cc", "#fff5e4"], far: "#f1cd96", near: "#e1b072", acc: "#c47c2c", motif: "sun", land: "dunes" },
    { sky: ["#fbe3ec", "#fff3f6"], far: "#f2c3d4", near: "#e3a1ba", acc: "#c25a86", motif: "blossom", land: "hills" },
    { sky: ["#e1ecf9", "#f5f9fe"], far: "#c6d6e9", near: "#a1b9d4", acc: "#4f78a8", motif: "flake", land: "peaks" },
    { sky: ["#fadfcd", "#fff0e5"], far: "#e7ad8f", near: "#c9805f", acc: "#a8543a", motif: "rock", land: "mesas" },
    { sky: ["#1e2a44", "#2b4646"], far: "#23443f", near: "#17322f", acc: "#7cc4a4", motif: "pine", land: "pines", dark: true },
    { sky: ["#123d5c", "#1b6878"], far: "#1f5d6c", near: "#2a7a76", acc: "#7fd6d0", motif: "bubble", land: "waves", dark: true },
    { sky: ["#191e3b", "#2a224d"], far: "#2b3463", near: "#1e2549", acc: "#a99cff", motif: "star", land: "peaks", dark: true, aurora: true },
    { sky: ["#e8e2fa", "#f7f4ff"], far: "#d7cef3", near: "#c1b4ea", acc: "#7a62c9", motif: "cloud", land: "clouds" },
  ];
  function ridge(rnd, land, y, amp) {
    let d = `M0 200 L0 ${y}`;
    if (land === "peaks") { for (let x = 0; x < 400;) { const w = 40 + rnd() * 60; d += ` L${x + w / 2} ${y - amp * (0.5 + rnd())} L${x + w} ${y}`; x += w; } }
    else if (land === "mesas") { for (let x = 0; x < 400;) { const w = 50 + rnd() * 70, h = amp * (0.4 + rnd()); d += ` L${x + 8} ${y - h} L${x + w - 8} ${y - h} L${x + w} ${y}`; x += w + rnd() * 30; d += ` L${x} ${y}`; } }
    else if (land === "pines") { for (let x = 0; x < 400;) { const w = 14 + rnd() * 16, h = amp * (0.6 + rnd()); d += ` L${x + w / 2} ${y - h} L${x + w} ${y}`; x += w; } }
    else if (land === "clouds") { for (let x = 0; x < 400;) { const w = 30 + rnd() * 50; d += ` A${w / 2} ${w / 2.4} 0 0 1 ${x + w} ${y}`; x += w; } }
    else { const f1 = 0.01 + rnd() * 0.01, f2 = 0.025 + rnd() * 0.02, p = rnd() * 6, k = land === "waves" ? 0.35 : land === "dunes" ? 1.2 : 1;
      for (let x = 0; x <= 400; x += 10) d += ` L${x} ${(y - amp * k * (0.6 * Math.sin(x * f1 + p) + 0.4 * Math.sin(x * f2 + p * 2))).toFixed(1)}`; }
    return d + " L400 200 Z";
  }
  const sceneCache = new Map();
  /** A location's landscape: sky, two ridges, a few motifs; the same world always looks the same. */
  function sceneSvg(theme, seed) {
    const key = theme + ":" + seed;
    if (sceneCache.has(key)) return sceneCache.get(key);
    const th = THEME[theme], rnd = M3.rngFor(seed * 977 + theme);
    let extra = "";
    if (th.dark) for (let i = 0; i < 26; i++) extra += `<circle cx="${(rnd() * 400).toFixed(0)}" cy="${(rnd() * 120).toFixed(0)}" r="${(0.6 + rnd()).toFixed(1)}" fill="#fff" opacity="${(0.3 + rnd() * 0.5).toFixed(2)}"/>`;
    if (th.aurora) extra += `<path d="M-10 70 C 90 20, 180 100, 260 40 S 380 50, 420 20" fill="none" stroke="#7df0c0" stroke-width="18" opacity=".18"/><path d="M-10 90 C 120 50, 200 120, 300 60 S 400 80, 420 50" fill="none" stroke="#b58cff" stroke-width="14" opacity=".16"/>`;
    if (!th.dark) extra += `<circle cx="${60 + rnd() * 280}" cy="${30 + rnd() * 30}" r="${14 + rnd() * 8}" fill="#fff" opacity=".55"/>`;
    for (let i = 0; i < 4; i++) extra += `<use href="#m3m-${th.motif}" x="${(rnd() * 380).toFixed(0)}" y="${(20 + rnd() * 70).toFixed(0)}" width="${(10 + rnd() * 10).toFixed(0)}" height="20" style="color:${th.dark ? "#fff" : th.acc}" opacity=".22"/>`;
    const svg = `<svg class="m3-scene" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs><linearGradient id="m3sky${key.replace(":", "_")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${th.sky[0]}"/><stop offset="1" stop-color="${th.sky[1]}"/></linearGradient></defs>
      <rect width="400" height="200" fill="url(#m3sky${key.replace(":", "_")})"/>${extra}
      <path d="${ridge(rnd, th.land, 140, 34)}" fill="${th.far}"/><path d="${ridge(rnd, th.land, 172, 22)}" fill="${th.near}"/></svg>`;
    sceneCache.set(key, svg);
    return svg;
  }
  const ROMAN = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  const roman = (n) => { let s = ""; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; } return s; };
  const worldName = (w) => T(`match3.loc${w % M3.THEMES}`) + (w >= M3.THEMES ? " " + roman(Math.floor(w / M3.THEMES) + 1) : "");

  // ---- state ----
  let root = null, boardEl = null, S = null, conf = null, size = 40, busy = false, sel = null, mode = "level";
  let progress = { v: 2, reached: 1, stars: {}, best: {}, endless: { relax: 0, timed: 0 } };
  let timeLeft = 0, timerT = 0, twinkleT = 0, hintT = 0, mapObs = null;
  const els = new Map();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const alive = () => !!root && !!boardEl?.isConnected;
  const rc = (i) => [Math.floor(i / conf.C), i % conf.C];
  const save = () => db.put("progress", progress).catch(() => {});
  const totalStars = () => Object.values(progress.stars).reduce((s, x) => s + (x || 0), 0);

  // ---- drawing the board ----
  function draw(g, i, fromRow = null, dur = 0) {
    let el = els.get(g.id);
    if (!el) { el = document.createElement("div"); el.className = "m3-gem"; boardEl.appendChild(el); els.set(g.id, el); }
    const key = g.kind + ":" + (g.sp || "");
    if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = gemSvg(g.kind, g.sp); el.classList.toggle("special", !!g.sp); }
    const [r, c] = rc(i);
    if (fromRow !== null) { el.style.transition = "none"; el.style.transform = `translate3d(${c * size}px,${fromRow * size}px,0)`; void el.offsetWidth; }
    el.style.transition = dur ? `transform ${dur}ms cubic-bezier(.42,0,.62,1.16)` : "";
    el.style.transform = `translate3d(${c * size}px,${r * size}px,0)`;
  }
  function drawTiles() {
    const t = boardEl.querySelector(".m3-tiles"), st = boardEl.querySelector(".m3-stones");
    let tiles = "", stones = "";
    for (let i = 0; i < conf.R * conf.C; i++) {
      if (S.hole[i]) continue;
      const [r, c] = rc(i);
      tiles += `<i class="m3-tile ${(r + c) % 2 ? "alt" : ""} ${S.jelly[i] ? "j" + S.jelly[i] : ""}" data-t="${i}" style="left:${c * size}px;top:${r * size}px"></i>`;
      if (S.stone[i]) stones += `<i class="m3-stone" data-s="${i}" style="left:${c * size}px;top:${r * size}px">${stoneSvg(S.stone[i])}</i>`;
    }
    t.innerHTML = tiles; st.innerHTML = stones;
  }
  function drawAll() { S.gem.forEach((g, i) => g && draw(g, i)); }
  function fit() {
    const w = root.querySelector(".m3-wrap");
    if (!w || !boardEl) return;
    size = Math.max(24, Math.floor(Math.min((w.clientWidth - 16) / conf.C, (w.clientHeight - 16) / conf.R, 70)));
    boardEl.style.width = size * conf.C + "px"; boardEl.style.height = size * conf.R + "px";
    boardEl.style.setProperty("--s", size + "px");
  }

  // ---- effects ----
  function fxEl(cls, css, ms) { const e = document.createElement("i"); e.className = cls; e.style.cssText = css; boardEl.appendChild(e); setTimeout(() => e.remove(), ms); return e; }
  function shards(i, color, n) {
    const [r, c] = rc(i);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, d = size * (0.45 + Math.random() * 0.7);
      fxEl("m3-spark", `left:${c * size + size / 2}px;top:${r * size + size / 2}px;background:${color};--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d).toFixed(0)}px;--rot:${(Math.random() * 360).toFixed(0)}deg`, 560);
    }
  }
  function playFx(fx) {
    for (const f of fx) {
      if (f.t === "row") fxEl("m3-beam h", `top:${f.r * size}px;height:${size}px`, 520);
      else if (f.t === "col") fxEl("m3-beam v", `left:${f.c * size}px;width:${size}px`, 520);
      else if (f.t === "area") { const s = (f.rad * 2 + 1) * size; fxEl("m3-boom", `left:${(f.c + 0.5) * size - s / 2}px;top:${(f.r + 0.5) * size - s / 2}px;width:${s}px;height:${s}px`, 560); }
      else if (f.t === "zap") {
        const [r0, c0] = rc(f.i), x0 = (c0 + 0.5) * size, y0 = (r0 + 0.5) * size;
        const lines = f.to.slice(0, 40).map((j) => { const [r, c] = rc(j); return `<line x1="${x0}" y1="${y0}" x2="${(c + 0.5) * size}" y2="${(r + 0.5) * size}"/>`; }).join("");
        const z = fxEl("m3-zap", "", 520); z.innerHTML = `<svg width="${conf.C * size}" height="${conf.R * size}">${lines}</svg>`;
      }
    }
  }
  function floatText(pts, kill) {
    if (!kill.length || !pts) return;
    let r = 0, c = 0; kill.forEach(({ i }) => { const [a, b] = rc(i); r += a; c += b; });
    const t = document.createElement("b"); t.className = "m3-pts"; t.textContent = `+${pts}`;
    t.style.cssText = `left:${(c / kill.length + 0.5) * size}px;top:${(r / kill.length + 0.5) * size}px`;
    boardEl.appendChild(t); setTimeout(() => t.remove(), 800);
  }
  function floatMsg(text) {
    if (!boardEl) return;
    const t = document.createElement("div"); t.className = "m3-msg"; t.textContent = text;
    boardEl.appendChild(t); setTimeout(() => t.remove(), 1000);
  }
  // ---- skins from Studio: a Studio project's approved pictures become the gems, its background the backdrop,
  //      its sfx-*.wav the sounds. Anything missing stays the built-in look. ----
  let skin = null;
  const SFX_FOR = { swap: ["swap", "click"], pop: ["pop", "match"], combo: ["match", "pop"], blast: ["boom", "powerup"], win: ["win"], lose: ["fail"] };
  async function loadSkin(name) {
    skin = null;
    if (!name) return null;
    const [files, meta] = await Promise.all([Y.api("/api/files?kind=drive"), Y.docs("studio", "assets").list().catch(() => [])]);
    const mine = files.items.filter((f) => f.folder === `Studio/${name}`);
    const info = (f) => meta.find((m) => m.file === f.id) || {};
    const url = (f) => `/api/files/${encodeURIComponent(f.id)}/content`;
    const imgs = mine.filter((f) => (f.mime || "").startsWith("image/") && !/sheet/i.test(f.name) && info(f).status !== "rejected");
    const isBg = (f) => info(f).template === "background" || /^(bg|background)/i.test(f.name);
    const gemsAll = imgs.filter((f) => !isBg(f)), approved = gemsAll.filter((f) => info(f).status === "approved");
    const gems = (approved.length >= 4 ? approved : gemsAll).slice(0, LOOK.length).map(url);
    if (gems.length < LOOK.length) return null;                      // a board needs a picture for every colour
    const bg = imgs.find(isBg), sfx = {};
    for (const [k, names] of Object.entries(SFX_FOR)) {
      const f = names.map((n) => mine.find((x) => x.name === `sfx-${n}.wav`)).find(Boolean);
      if (f) { sfx[k] = new Audio(url(f)); sfx[k].preload = "auto"; }
    }
    skin = { name, gems, bg: bg ? url(bg) : "", sfx };
    return skin;
  }
  async function skinMenu() {
    const ps = (await Y.docs("studio", "projects").list().catch(() => [])).map((x) => x.name).filter(Boolean);
    const cur = progress.skin || "";
    const v = await Y.sheet(`<h3>${esc(T("match3.skin"))}</h3><div class="small" style="margin-bottom:10px">${esc(T("match3.skin_hint"))}</div>
      <div class="list">${[["", T("match3.skin_builtin")], ...ps.map((n) => [n, n])].map(([id, l]) => `<button class="row" data-v="${esc(id)}" style="width:100%"><div class="body"><div class="name">${id === cur ? "✓ " : ""}${esc(l)}</div></div></button>`).join("")}</div>`,
      { onOpen: (box, close) => box.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) close(b.dataset.v); }) });
    if (v === null || v === undefined) return;
    const ok = await loadSkin(v).catch(() => null);
    if (v && !ok) { Y.snackbar(T("match3.skin_bad")); progress.skin = ""; skin = null; }
    else { progress.skin = v; Y.snackbar(v ? T("match3.skin_on", { name: v }) : T("match3.skin_builtin")); }
    save();
    els.forEach((el) => { el.dataset.k = ""; });
    if (alive() && S) { drawAll(); const bg = root.querySelector(".m3-bg"); if (bg && skin && skin.bg) bg.outerHTML = bgHtml(0, 0); }
  }

  let actx = null;
  function sound(kind, chain = 1) {
    if (progress.mute) return;
    const own = skin && skin.sfx[kind];
    if (own) { try { const a = own.cloneNode(); a.volume = 0.7; a.playbackRate = kind === "pop" || kind === "combo" ? Math.min(2, Math.pow(1.06, chain - 1)) : 1; a.play().catch(() => {}); } catch (e) { /* no audio */ } return; }
    const up = Math.pow(1.1225, Math.min(8, chain - 1));                  // a whole tone higher with every step of a chain
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (kind === "blast") {                                              // a soft whoosh for line gems and bombs
        const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime;
        o.type = "triangle"; o.frequency.setValueAtTime(220, t0); o.frequency.exponentialRampToValueAtTime(880, t0 + 0.18);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
        o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.32); return;
      }
      const seq = { swap: [[440, 0.04]], pop: [[660, 0.05], [880, 0.05]], combo: [[660, 0.05], [880, 0.05], [1100, 0.07]], win: [[523, 0.1], [659, 0.1], [784, 0.12], [1046, 0.25]], lose: [[392, 0.15], [330, 0.25]] }[kind] || [];
      let t0 = actx.currentTime;
      for (const [f, d] of seq) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = f * (kind === "pop" || kind === "combo" ? up : 1);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.1, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.12);
        o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + d + 0.14);
        const o2 = actx.createOscillator(), g2 = actx.createGain();      // a soft bell an octave up: the gems ring
        o2.type = "triangle"; o2.frequency.value = o.frequency.value * 2;
        g2.gain.setValueAtTime(0.0001, t0); g2.gain.exponentialRampToValueAtTime(0.025, t0 + 0.005); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.3);
        o2.connect(g2).connect(actx.destination); o2.start(t0); o2.stop(t0 + d + 0.32); t0 += d * 0.75;
      }
    } catch (e) { /* silent device */ }
  }

  /** Play the engine's steps back: swaps, blasts, pops, jelly and stones, falling gems. */
  async function playSteps(steps) {
    for (const st of steps) {
      if (!alive()) return;
      if (st.swap) {
        const [a, b] = st.swap; draw(st.ga, a, null, 160); draw(st.gb, b, null, 160);
        sound("swap"); hud(st); await sleep(170); continue;
      }
      if (st.shuffle) {
        floatMsg(T("match3.shuffle")); await sleep(300);
        st.shuffle.forEach(({ i, g }) => draw(g, i, null, 380)); await sleep(420); continue;
      }
      if (st.fx.length) { playFx(st.fx); sound("blast"); }
      const many = st.kill.length > 24;
      st.kill.forEach(({ i, g }) => {
        const el = els.get(g.id);
        if (el) { if (g.sp) el.innerHTML = gemSvg(g.kind, g.sp); el.classList.add("pop"); els.delete(g.id); setTimeout(() => el.remove(), 300); }
        shards(i, g.kind >= 0 ? LOOK[g.kind].c : "#fff", many ? 1 : 3);
      });
      st.made.forEach(({ i, g, sp, kind }) => { const cur = [g.sp, g.kind]; g.sp = sp; g.kind = kind; draw(g, i); [g.sp, g.kind] = cur; els.get(g.id)?.classList.add("born"); });
      st.jelly.forEach(({ i, left }) => { const t = boardEl.querySelector(`[data-t="${i}"]`); if (t) { t.classList.remove("j1", "j2"); if (left) t.classList.add("j" + left); t.classList.add("hit"); } });
      st.stones.forEach(({ i, left }) => {
        const s = boardEl.querySelector(`[data-s="${i}"]`);
        if (!s) return;
        shards(i, "#9a948a", 4);
        if (left > 0) { s.innerHTML = stoneSvg(left); s.classList.remove("hit"); void s.offsetWidth; s.classList.add("hit"); } else { s.classList.add("gone"); setTimeout(() => s.remove(), 320); }
      });
      if (timeLeft > 0) timeLeft = Math.min(60, timeLeft + st.kill.length * 0.12);
      if (st.chain >= 2) floatMsg(`${st.chain >= 3 ? T(st.chain >= 5 ? "match3.amazing" : st.chain >= 4 ? "match3.great" : "match3.good") + " " : ""}${T("match3.combo")} ×${st.chain}`);
      if (st.bonus) setTimeout(() => floatMsg(T("match3.bonus_move")), 500);
      floatText(st.pts, st.kill);
      if (st.kill.length) { sound(st.chain > 1 ? "combo" : "pop", st.chain); Y.haptic(st.chain > 2 || st.fx.length ? "medium" : "light"); }
      hud(st);
      await sleep(st.kill.length ? 230 : 300);
      let longest = 0;
      st.fall.forEach(({ g, i, from }) => {
        const dist = rc(i)[0] - from, dur = Math.min(560, 160 + 55 * Math.sqrt(Math.max(1, dist)) * 1.6);
        longest = Math.max(longest, dur);
        draw(g, i, els.has(g.id) ? null : from, dur);
      });
      await sleep(longest * 0.9 + 20);
    }
  }

  // ---- the HUD ----
  function goalIcon(g) { return g.t === "collect" ? gemSvg(g.kind) : g.t === "jelly" ? jellySvg() : stoneSvg(1); }
  function hud(st) {
    if (!root || !S) return;
    const q = (s) => root.querySelector(s);
    if (mode === "level") {
      q("[data-moves]").textContent = st.moves;
      q("[data-score]").textContent = st.score;
      q(".m3-fill").style.width = Math.min(100, 100 * st.score / (conf.target * 2)) + "%";
      root.querySelectorAll(".m3-star").forEach((s, i) => s.classList.toggle("on", st.score >= conf.target * [1, 1.5, 2][i]));
      conf.goals.forEach((g, k) => {
        const left = M3.goalLeft(g, st), b = q(`[data-goal="${k}"]`);
        if (b) { b.textContent = left ? left : "✓"; b.parentElement.classList.toggle("done", !left); }
      });
    } else {
      q("[data-score]").textContent = st.score;
      if (mode === "relax") q("[data-moves]").textContent = "∞";
    }
  }
  function armHint() {
    clearTimeout(hintT);
    boardEl?.querySelectorAll(".hint").forEach((e) => e.classList.remove("hint"));
    hintT = setTimeout(() => {
      if (!alive() || busy || !(S.moves > 0)) return;
      const h = M3.findHint(S);
      if (h) h.forEach((i) => S.gem[i] && els.get(S.gem[i].id)?.classList.add("hint"));
    }, 7000);
  }
  function twinkle() {
    clearInterval(twinkleT);
    twinkleT = setInterval(() => {
      if (!alive()) return clearInterval(twinkleT);
      const all = [...els.values()];
      const el = all[Math.floor(Math.random() * all.length)];
      if (!el || el.classList.contains("tw")) return;
      el.classList.add("tw"); setTimeout(() => el.classList.remove("tw"), 900);
    }, 700);
  }

  async function trySwap(a, b) {
    if (busy || !S || !(S.moves > 0)) return;
    armHint();
    sel = null; boardEl.querySelectorAll(".sel").forEach((e) => e.classList.remove("sel"));
    const ra = rc(a), rb = rc(b);
    if (Math.abs(ra[0] - rb[0]) + Math.abs(ra[1] - rb[1]) !== 1 || !S.gem[a] || !S.gem[b]) return;
    busy = true;
    const steps = M3.swap(S, a, b);
    if (!steps) {                                                        // no match: they go there and back
      const A = S.gem[a], B = S.gem[b];
      draw(A, b, null, 150); draw(B, a, null, 150); sound("swap"); await sleep(160);
      draw(A, a, null, 150); draw(B, b, null, 150); Y.haptic("error"); await sleep(160);
      busy = false; return;
    }
    await playSteps(steps);
    busy = false;
    if (!alive()) return;
    armHint();
    checkEnd();
  }
  function checkEnd() {
    if (busy || mode !== "level") return;
    const st = M3.snap(S);
    if (st.moves <= 0) return finish(M3.passed(conf, st));
    if (M3.passed(conf, st) && st.score >= conf.target * 2) finish(true);   // three stars already: the moves left go off as a bonus
  }

  // ---- a level ----
  function boardHtml() {
    return `<div class="m3-wrap"><div class="m3-board" data-board><div class="m3-tiles"></div><div class="m3-stones"></div></div></div>`;
  }
  function setupBoard() {
    boardEl = root.querySelector("[data-board]");
    els.clear();
    fit(); drawTiles(); drawAll(); armHint(); twinkle();
    let start = null;
    const cellAt = (e) => { const r = boardEl.getBoundingClientRect(), c = Math.floor((e.clientX - r.left) / size), rr = Math.floor((e.clientY - r.top) / size); return rr >= 0 && rr < conf.R && c >= 0 && c < conf.C ? rr * conf.C + c : -1; };
    boardEl.onpointerdown = (e) => {
      if (busy) return;
      const i = cellAt(e);
      if (i < 0 || !S.gem[i]) return;
      start = { i, x: e.clientX, y: e.clientY };
      boardEl.setPointerCapture?.(e.pointerId);
    };
    boardEl.onpointermove = (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < size * 0.33) return;
      const [r, c] = rc(start.i), [r2, c2] = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
      const s = start; start = null;
      if (r2 >= 0 && r2 < conf.R && c2 >= 0 && c2 < conf.C && S.gem[r2 * conf.C + c2]) trySwap(s.i, r2 * conf.C + c2);
    };
    boardEl.onpointerup = boardEl.onpointercancel = (e) => {
      if (!start || e.type === "pointercancel") { start = null; return; }
      const s = start; start = null;
      if (sel !== null && sel !== s.i) { const [a, b] = [rc(sel), rc(s.i)]; if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) return trySwap(sel, s.i); }
      boardEl.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel"));
      if (sel === s.i) { sel = null; return; }
      sel = s.i; els.get(S.gem[s.i]?.id)?.classList.add("sel");
    };
  }
  function bgHtml(theme, seed) {
    if (skin && skin.bg) return `<div class="m3-bg" style="background:url('${skin.bg}') center/cover"></div>`;   // the Studio project's own backdrop
    return `<div class="m3-bg ${THEME[theme].dark ? "dark" : ""}">${sceneSvg(theme, seed)}</div>`;
  }
  function play(n) {
    stopTimer();
    mode = "level"; conf = M3.levelConf(n); S = M3.newGame(conf); sel = null; busy = false;
    const goals = conf.goals.map((g, k) => `<div class="m3-goal"><div class="m3-mini">${goalIcon(g)}</div><b data-goal="${k}"></b></div>`).join("");
    root.querySelector("[data-view]").innerHTML = `<div class="m3-play ${THEME[conf.theme].dark ? "dark" : ""}">${bgHtml(conf.theme, conf.world)}<div class="m3-hud">
        <div class="m3-box"><small>${esc(T("match3.moves"))}</small><b data-moves>${S.moves}</b></div>
        <div class="m3-prog"><div class="m3-lvl">${esc(T("match3.level_n", { n }))}</div><div class="m3-bar"><i class="m3-fill"></i>${[50, 75, 100].map((p) => `<span class="m3-star" style="left:${p}%">★</span>`).join("")}</div>
          <div class="m3-sc"><b data-score>0</b> / ${conf.target}</div></div>
        ${goals ? `<div class="m3-goals">${goals}</div>` : ""}</div>${boardHtml()}</div>`;
    setupBoard(); hud(M3.snap(S));
    intro();
    root.querySelector("[data-back]").style.display = "";
  }
  function intro() {
    const tag = conf.hard ? `<span class="m3-tag hard">${esc(T("match3.hard"))}</span>` : conf.easy ? `<span class="m3-tag">${esc(T("match3.easy"))}</span>` : "";
    const lines = [`<div class="m3-gl"><span class="m3-mini">★</span>${esc(T("match3.goal_score", { n: conf.target }))}</div>`,
      ...conf.goals.map((g) => `<div class="m3-gl"><span class="m3-mini">${goalIcon(g)}</span>${esc(g.t === "collect" ? T("match3.goal_collect", { n: g.count }) : T(g.t === "jelly" ? "match3.goal_jelly" : "match3.goal_stone"))}</div>`)];
    const el = document.createElement("div"); el.className = "m3-intro";
    el.innerHTML = `<div class="m3-card"><h3>${esc(T("match3.level_n", { n: conf.n }))}</h3>${tag}<div class="m3-gls">${lines.join("")}</div></div>`;
    root.querySelector(".m3-wrap").appendChild(el);
    setTimeout(() => el.classList.add("out"), 1900); setTimeout(() => el.remove(), 2400);
  }
  async function finish(win) {
    busy = true;
    if (win && S.moves > 0) {
      floatMsg(T("match3.bonus")); await sleep(600);
      await playSteps(M3.finale(S, Math.min(S.moves, 12)));
      if (!root) return;
    }
    const score = S.score, level = conf.n, stars = win ? M3.starsFor(score, conf.target) : 0;
    if (win) {
      progress.stars[level] = Math.max(progress.stars[level] || 0, stars);
      progress.best[level] = Math.max(progress.best[level] || 0, score);
      progress.reached = Math.max(progress.reached, Math.min(M3.MAX_LEVEL, level + 1));
      await save();
      sound("win");
      Y.gameScore("match3", "stars", totalStars(), progress.reached);
      Y.gameScore("match3", `l${level}`, score, level);
    } else sound("lose");
    const v = await Y.sheet(`<div class="m3-end"><h3>${esc(T(win ? "match3.win" : "match3.lose"))}</h3>
      <div class="m3-stars-big">${[1, 2, 3].map((i) => `<span class="${i <= stars ? "on" : ""}">★</span>`).join("")}</div>
      <div class="big">${score}</div><p>${esc(win ? T("match3.level_n", { n: level }) : T("match3.lose_hint"))}</p>
      <div class="buttons"><button class="btn flat" data-v="map">${esc(T("match3.map"))}</button>
        <button class="btn" data-v="${win && level < M3.MAX_LEVEL ? "next" : "again"}">${esc(T(win && level < M3.MAX_LEVEL ? "match3.next" : "match3.again"))}</button></div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { const x = e.target.closest("[data-v]"); if (x) close(x.dataset.v); }) });
    busy = false;
    if (!root) return;
    if (v === "next") return play(level + 1);
    if (v === "again") return play(level);
    showMap();
  }

  // ---- endless ----
  function stopTimer() { clearInterval(timerT); timerT = 0; timeLeft = 0; }
  function playEndless(m) {
    stopTimer();
    mode = m; conf = M3.endlessConf(m); S = M3.newGame(conf); sel = null; busy = false;
    const best = progress.endless[m] || 0;
    root.querySelector("[data-view]").innerHTML = `<div class="m3-play ${THEME[conf.theme].dark ? "dark" : ""}">${bgHtml(conf.theme, 7)}<div class="m3-hud">
        <div class="m3-box"><small>${esc(T(m === "timed" ? "match3.time" : "match3.moves"))}</small><b data-moves>${m === "timed" ? 60 : "∞"}</b></div>
        <div class="m3-prog"><div class="m3-lvl">${esc(T(m === "timed" ? "match3.timed" : "match3.relax"))}</div>
          ${m === "timed" ? '<div class="m3-bar"><i class="m3-fill time" style="width:100%"></i></div>' : ""}
          <div class="m3-sc"><b data-score>0</b> · ${esc(T("match3.best_n", { n: best }))}</div></div>
        ${m === "relax" ? `<button class="btn flat m3-fin" data-fin>${esc(T("match3.finish"))}</button>` : ""}</div>${boardHtml()}</div>`;
    setupBoard();
    root.querySelector("[data-back]").style.display = "";
    if (m === "timed") {
      timeLeft = 60;
      let last = performance.now();
      timerT = setInterval(() => {
        if (!alive()) return stopTimer();
        const now = performance.now(); timeLeft = Math.max(0, timeLeft - (now - last) / 1000); last = now;
        const b = root.querySelector("[data-moves]"), f = root.querySelector(".m3-fill.time");
        if (b) b.textContent = Math.ceil(timeLeft);
        if (f) { f.style.width = (timeLeft / 60 * 100) + "%"; f.classList.toggle("low", timeLeft < 10); }
        if (timeLeft <= 0 && !busy) { stopTimer(); endEndless(); }
      }, 100);
    }
  }
  /** The end of an endless game: the best score is kept and sent to the leaderboard. */
  async function endEndless(silent = false) {
    if (!S || mode === "level") return;
    const m = mode, score = Math.min(S.score, 9_999_999), rec = score > (progress.endless[m] || 0);
    stopTimer(); busy = true; clearTimeout(hintT);
    if (rec) { progress.endless[m] = score; save(); }
    if (score > 0) Y.gameScore("match3", m === "timed" ? "timed" : "endless", score, 0);
    if (silent) { busy = false; return; }
    sound(rec ? "win" : "lose");
    const v = await Y.sheet(`<div class="m3-end"><h3>${esc(T(m === "timed" ? "match3.time_up" : "match3.relax"))}</h3>
      <div class="big">${score}</div><p>${esc(rec && score ? T("match3.new_best") : T("match3.best_n", { n: progress.endless[m] || 0 }))}</p>
      <div class="buttons"><button class="btn flat" data-v="map">${esc(T("match3.map"))}</button><button class="btn" data-v="again">${esc(T("match3.again"))}</button></div></div>`,
    { onOpen: (b, close) => b.addEventListener("click", (e) => { const x = e.target.closest("[data-v]"); if (x) close(x.dataset.v); }) });
    busy = false;
    if (!root) return;
    if (v === "again") return playEndless(m);
    S = null; showMap();
  }
  async function endlessMenu() {
    const e = progress.endless;
    const v = await Y.sheet(`<h3>${esc(T("match3.endless"))}</h3><div class="m3-modes">
      ${["relax", "timed"].map((m) => `<button class="m3-mode" data-v="${m}"><div class="m3-mode-ic">${Y.svg(m === "timed" ? "timer" : "repeat")}</div>
        <div class="body"><b>${esc(T(m === "timed" ? "match3.timed" : "match3.relax"))}</b><span>${esc(T(m === "timed" ? "match3.timed_d" : "match3.relax_d"))}</span></div><em>${esc(T("match3.best_n", { n: e[m] || 0 }))}</em></button>`).join("")}</div>`,
    { onOpen: (b, close) => b.addEventListener("click", (ev) => { const x = ev.target.closest("[data-v]"); if (x) close(x.dataset.v); }) });
    if (v && root) playEndless(v);
  }

  // ---- the map: locations of twenty levels, drawn when they come near the screen ----
  const NODE_Y = 78, HEAD_H = 132, WORLD_H = HEAD_H + M3.WORLD * NODE_Y + 24;
  const nodeX = (w, i) => 50 + 30 * Math.sin(i * 0.72 + w * 1.3);
  function worldHtml(w) {
    const th = THEME[w % M3.THEMES], a = w * M3.WORLD + 1, b = a + M3.WORLD - 1;
    let got = 0, path = "", nodes = "";
    for (let i = 0; i < M3.WORLD; i++) {
      const n = a + i, st = progress.stars[n] || 0, open = n <= progress.reached, x = nodeX(w, i), y = HEAD_H + i * NODE_Y + NODE_Y / 2;
      got += st;
      path += (i ? " L" : "M") + `${x.toFixed(1)} ${y}`;
      nodes += `<button class="m3-node ${open ? "open" : "locked"} ${n === progress.reached ? "cur" : ""} ${st ? "done" : ""}" data-lv="${n}" style="left:${x.toFixed(1)}%;top:${y}px">
        <b>${open ? n : Y.svg("lock")}</b>${open ? `<span>${[1, 2, 3].map((k) => `<i class="${k <= st ? "on" : ""}">★</i>`).join("")}</span>` : ""}</button>`;
    }
    const rnd = M3.rngFor(w * 31 + 7);
    let motifs = "";
    for (let k = 0; k < 9; k++) { const side = k % 2 ? 4 + rnd() * 14 : 82 + rnd() * 14; motifs += `<use href="#m3m-${th.motif}" x="${side.toFixed(1)}%" y="${(HEAD_H + rnd() * (WORLD_H - HEAD_H - 40)).toFixed(0)}" width="22" height="22"/>`; }
    return `<div class="m3-wtop">${sceneSvg(w % M3.THEMES, w)}<div class="m3-whead"><b>${esc(worldName(w))}</b><span>${esc(T("match3.levels_range", { a, b }))} · ★ ${got}/${M3.WORLD * 3}</span></div></div>
      <svg class="m3-wdeco" width="100%" height="${WORLD_H}" style="color:${th.dark ? "#fff" : th.acc}">${motifs}</svg>
      <svg class="m3-wpath" viewBox="0 0 100 ${WORLD_H}" preserveAspectRatio="none" width="100%" height="${WORLD_H}"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>${nodes}`;
  }
  function showMap() {
    stopTimer(); clearInterval(twinkleT); clearTimeout(hintT); boardEl = null; mode = "level";
    root.querySelector("[data-back]").style.display = "none";
    const count = Math.min(M3.MAX_LEVEL / M3.WORLD, Math.max(100, Math.ceil(progress.reached / M3.WORLD) + 10));
    root.querySelector("[data-view]").innerHTML = `<div class="m3-map" data-map>
      <div class="m3-mtop"><div class="m3-total">★ ${totalStars()}</div><button class="btn flat" data-endless>${esc(T("match3.endless"))}</button>
        <button class="btn" data-lv="${progress.reached}">${esc(T("match3.play_n", { n: progress.reached }))}</button></div>
      ${Array.from({ length: count }, (_, w) => `<section class="m3-world t${w % M3.THEMES} ${THEME[w % M3.THEMES].dark ? "dark" : ""}" data-w="${w}" style="height:${WORLD_H}px;--acc:${THEME[w % M3.THEMES].acc};background:linear-gradient(${THEME[w % M3.THEMES].sky[1]}, ${THEME[w % M3.THEMES].far})"></section>`).join("")}</div>`;
    const map = root.querySelector("[data-map]");
    mapObs?.disconnect();
    mapObs = new IntersectionObserver((list) => list.forEach((e) => {
      const s = e.target;
      if (e.isIntersecting && !s.dataset.on) { s.dataset.on = "1"; s.innerHTML = worldHtml(Number(s.dataset.w)); }
      else if (!e.isIntersecting && s.dataset.on) { delete s.dataset.on; s.innerHTML = ""; }       // far away: dropped again
    }), { root: map, rootMargin: "1200px 0px" });
    map.querySelectorAll(".m3-world").forEach((s) => mapObs.observe(s));
    const n = progress.reached, w = Math.floor((n - 1) / M3.WORLD), sec = map.querySelector(`[data-w="${w}"]`);
    if (sec) map.scrollTop = sec.offsetTop + HEAD_H + ((n - 1) % M3.WORLD) * NODE_Y - map.clientHeight / 2;
  }

  async function showTop() {
    const boards = [["stars", "match3.stars"], ["endless", "match3.relax"], ["timed", "match3.timed"]];
    const list = async (b) => {
      const top = await Y.gameTop("match3", b);
      return top.length ? `<div class="sheet-list">${top.slice(0, 30).map((x, n) => `<div class="row ${x.me ? "me-row" : ""}"><div class="gc-rank">${n + 1}</div><div class="gc-av">${Y.gameAv(x.avatar, 32)}</div>
        <div class="body"><div class="name">${esc(x.nick)}</div>${b === "stars" ? `<div class="sub">${esc(T("match3.level_n", { n: x.level || 1 }))}</div>` : ""}</div><div class="value"><b>${b === "stars" ? "★ " : ""}${x.score}</b></div></div>`).join("")}</div>`
        : `<div class="empty">${esc(T("spider.no_top"))}</div>`;
    };
    const first = await list("stars");
    Y.sheet(`<h3>${esc(T("match3.top"))}</h3><div class="m3-tabs">${boards.map(([b, k], i) => `<button class="chip-btn ${i ? "" : "on"}" data-tb="${b}">${esc(T(k))}</button>`).join("")}</div><div data-tl>${first}</div>`,
      { onOpen: (body) => body.addEventListener("click", async (e) => {
        const c = e.target.closest("[data-tb]"); if (!c) return;
        body.querySelectorAll("[data-tb]").forEach((x) => x.classList.toggle("on", x === c));
        body.querySelector("[data-tl]").innerHTML = await list(c.dataset.tb);
      }) });
  }

  async function open(rootEl, ctx) {
    root = rootEl; S = null; mode = "level";
    root.innerHTML = `<div class="page m3-page">${Y.bar(ctx.title, { back: true, actions: Y.iconBtn("left", 'data-back aria-label="map" style="display:none"') + Y.iconBtn("event", 'data-top aria-label="top"') + Y.iconBtn("sparkle", 'data-skin aria-label="skin"') + Y.iconBtn("alarm", 'data-mute aria-label="sound"') })}
      <div class="m3-view" data-view></div>${defsSvg()}</div>`;
    Y.gameMode("match3");
    Y.gamePlayer(true);
    const p = (await db.list().catch(() => [])).find((x) => x.id === "progress");
    if (p) {                                                             // older saves: the same level numbers, now on the new map
      const { id, ...rest } = p;
      progress = { ...progress, ...rest, stars: rest.stars || {}, best: rest.best || {}, endless: { relax: 0, timed: 0, ...(rest.endless || {}) } };
      progress.reached = Math.max(1, Math.min(M3.MAX_LEVEL, Number(progress.reached) || 1));
      if (progress.v !== 2) { progress.v = 2; save(); }
    }
    if (!root) return;
    if (progress.skin) await loadSkin(progress.skin).catch(() => null);
    if (!root) return;
    showMap();
    const music = () => (progress.mute ? Y.music?.stop() : Y.music?.play("gems"));   // our own music, composed in the browser
    music();
    const onResize = () => { if (alive() && S) { fit(); drawTiles(); drawAll(); } };
    addEventListener("resize", onResize);
    const prev = Y.onLeave;
    Y.onLeave = () => {
      prev && prev(); Y.music?.stop(); removeEventListener("resize", onResize);
      if (S && mode !== "level" && S.score > 0) endEndless(true);
      stopTimer(); clearInterval(twinkleT); clearTimeout(hintT); mapObs?.disconnect(); root = null;
    };
    root.onclick = async (e) => {
      const lv = e.target.closest("[data-lv]");
      if (lv && !lv.classList.contains("locked")) return play(Number(lv.dataset.lv));
      if (e.target.closest("[data-endless]")) return endlessMenu();
      if (e.target.closest("[data-fin]")) { if (!busy) endEndless(); return; }
      if (e.target.closest("[data-back]")) {
        if (busy) return;
        if (S && mode !== "level") { if (S.score > 0) await endEndless(true); S = null; }
        showMap(); return;
      }
      if (e.target.closest("[data-mute]")) { progress.mute = !progress.mute; music(); save(); return Y.snackbar(T(progress.mute ? "match3.sound_off" : "match3.sound_on")); }
      if (e.target.closest("[data-top]")) showTop();
      if (e.target.closest("[data-skin]")) { if (!busy) skinMenu(); return; }
    };
  }
  Y.apps.match3 = { render: open };
})();
