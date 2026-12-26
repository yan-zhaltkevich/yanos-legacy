// Blockpost survival — the part of the page only survival needs: the shop by categories (weapons, ammunition, gear,
// supplies), enemies (a voxel figure per kind, bodies that fall, pixel blood, sparks and acid), and later bosses, buildings, classes, perks, events, lights and skins.
// blockpost.js loads this file for survival and gives it a small api (send, S, ME, W, GEAR, root, note...).
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const RAR = { common: "#c9cdd3", uncommon: "#5fd068", rare: "#4da3ff", epic: "#b36bff", legendary: "#ffb020" };
  const WCATS = ["pistol", "smg", "rifle", "shotgun", "sniper", "lmg", "heavy", "energy", "melee", "special"];
  let tab = "weapons";
  const CLASSES = ["assault", "tank", "medic", "engineer"], BUILDS = ["barricade", "turret", "trap"];
  const CLS_COL = { assault: "#e0473c", tank: "#4da3ff", medic: "#5fd068", engineer: "#ffb020" };
  let ghost = null, eHeld = false, lastUse = 0, grot = 0;          // grot: quarter turns added to where I look (R / the rotate button)
  const QUARTER = Math.PI / 2, ghostYaw = (api) => Math.round((api.P.yaw + grot * QUARTER) / QUARTER) * QUARTER;
  const rarOf = (ME, W, k) => ME?.wi?.[k]?.rarity || W[k]?.rar || "common";

  /** The shop: tabs on top (weapons, upgrades, ammunition, gear, supplies, class, buildings, skins), a grid of cards
   *  with pictures, numbers and prices. A tap or the card's number buys; arrows change the tab; what you cannot afford is
   *  dimmed, what you have is marked. */
  const TABS = ["weapons", "upgrades", "ammo", "gear", "supply", "class", "build", "skins"];
  let wcat = "all";
  function shopTab(api, dir) { tab = TABS[(TABS.indexOf(tab) + dir + TABS.length) % TABS.length]; shop(api, true); }
  function shop(api, keep) {
    const ME = api.ME, S = api.S, W = api.W, GEAR = api.GEAR;
    const el = api.root.querySelector(".bp-buy");
    if (!ME?.alive || !S?.buy) { el.style.display = "none"; api.setBuy(false); if (!keep) api.note(T("bp.m_no_buy_pve")); return; }
    api.setBuy(true);
    const carried = Object.values(ME.w || {}), owned = new Set(carried), hand = ME.w?.[ME.slot], money = ME.$, lv = ME.lv || 1, PV = api.PVE || {};
    let n = 0;
    const num = (on) => (on && n < 10 ? (++n) % 10 : null);
    const card = (o) => { const dis = !!(o.off || (o.price > money)); return api.shopCard({ ...o, disabled: dis, state: o.state || (dis && o.price > money && !o.off ? "poor" : ""), n: num(true) }); };
    const grid = (cards) => `<div class="bp-grid">${cards}</div>`;
    let body = "";
    if (tab === "weapons") {
      const cats = WCATS.filter((c) => Object.values(W).some((w) => w.cat === c && w.price > 0 && !w.unique));
      body = `<div class="bp-chips">${["all", ...cats].map((c) => `<button class="${wcat === c ? "on" : ""}" data-wcat="${c}">${esc(c === "all" ? T("bp.all") : T(`pve.cat_${c}`))}</button>`).join("")}</div>`;
      body += (wcat === "all" ? cats : cats.filter((c) => c === wcat)).map((cat) => {
        const list = Object.entries(W).filter(([, w]) => w.cat === cat && w.price > 0 && !w.unique).sort((a, b) => a[1].price - b[1].price);
        return `<h4 class="bp-sgrp">${esc(T(`pve.cat_${cat}`))}</h4>` + grid(list.map(([k, w]) => {
          const lock = (w.lvl || 0) > lv, have = owned.has(k);
          return card({ data: `data-buy="${esc(k)}"`, icon: api.wIcon(k), title: T(`pve.w_${k}`), sub: T(`pve.r_${w.rar || "common"}`), stats: api.wStats(k, w), price: w.price, off: have || lock,
            label: hand === k ? T("bp.in_hand") : have ? T("pve.owned") : lock ? T("pve.lv", { n: w.lvl }) : "", state: hand === k ? "on" : have ? "owned" : lock ? "locked" : "", col: RAR[w.rar || "common"] });
        }).join(""));
      }).join("");
    } else if (tab === "upgrades") {
      const R = PV.rar || Object.keys(RAR), UP = PV.up || [0.45, 0.65, 0.9, 1.3];
      const mine = [...new Set(carried)].filter((k) => k !== "he" && W[k]);
      body = mine.map((k) => {
        const r = rarOf(ME, W, k), i = R.indexOf(r), next = R[i + 1];
        const price = next ? Math.max(PV.upmin || 350, Math.floor((W[k].price || 1500) * UP[i])) : 0;
        const have = ME.wi?.[k]?.mods || [], melee = W[k].type === "melee";
        const mods = Object.entries(PV.mods || {}).filter(([m]) => melee ? (PV.mmods || []).includes(m) : !(["mag", "fast"].includes(m) && !W[k].mag));
        return `<h4 class="bp-sgrp bp-wrow" style="--rc:${RAR[r]}">${api.wIcon(k)}<span>${esc(T(`pve.w_${k}`))} · ${esc(T(`pve.r_${r}`))}</span></h4>` + grid(
          card({ data: `data-buy="up:${esc(k)}"`, icon: api.wIcon("up:" + k), title: next ? T(`pve.r_${next}`) : T("pve.max"),
            sub: next ? `${T("pve.dmg")} +${Math.round(((PV.rdmg?.[next] || 1) / (PV.rdmg?.[r] || 1) - 1) * 100)}%` : T(`pve.r_${r}`), price, off: !next, label: next ? "" : T("pve.max"), col: RAR[next || r] }) +
          mods.map(([m, M]) => { const got = have.includes(m), lock = M.lvl > lv; return card({ data: `data-buy="mod:${esc(k)}:${m}"`, icon: api.wIcon(`mod:${k}:${m}`), title: T(`pve.m_${m}`), sub: T(`pve.md_${m}`), price: M.price,
            off: got || lock, label: got ? T("pve.installed") : lock ? T("pve.lv", { n: M.lvl }) : "", state: got ? "owned" : lock ? "locked" : "", col: "#8fb7c9" }); }).join(""));
      }).join("") + `<p class="bp-note">${esc(T("pve.up_hint"))}</p>`;
    } else if (tab === "class") {
      body = grid(CLASSES.map((k) => { const need = PV.clv?.[k] || 0, lock = need > lv; return card({ data: `data-buy="cls:${k}"`, icon: api.wIcon("cls:" + k), title: T(`pve.c_${k}`), sub: T(`pve.cd_${k}`), price: 0,
        off: ME.cls === k || S.ph === "wave" || lock, label: ME.cls === k ? T("pve.c_yours") : lock ? T("pve.lv", { n: need }) : T("pve.c_take"), state: ME.cls === k ? "on" : lock ? "locked" : "", col: CLS_COL[k] }); }).join(""))
        + `<p class="bp-note">${esc(T("pve.class_hint"))}</p>`;
    } else if (tab === "skins") {
      const have = new Set(ME.wsks || []), SKS = PV.wskins || {};
      body = grid(card({ data: 'data-buy="wskin:"', icon: api.wIcon("wskin:"), title: T("pve.s_none"), sub: T("pve.s_none_d"), price: 0, off: !ME.wsk, label: !ME.wsk ? T("pve.equipped") : T("pve.equip"), state: !ME.wsk ? "on" : "", col: "#8fb7c9" })
        + Object.entries(SKS).map(([k, sk]) => { const got = have.has(k); return card({ data: `data-buy="wskin:${k}"`, icon: api.wIcon("wskin:" + k, sk), title: T(`pve.s_${k}`), sub: got ? T(`pve.r_${sk.rar}`) : T(`pve.sh_${sk.how}`), price: 0,
          off: !got || ME.wsk === k, label: ME.wsk === k ? T("pve.equipped") : got ? T("pve.equip") : T("pve.locked"), state: ME.wsk === k ? "on" : got ? "" : "locked", col: RAR[sk.rar] }); }).join(""))
        + `<p class="bp-note">${esc(T("pve.skins_hint"))}</p>`;
    } else if (tab === "build") {
      body = grid(BUILDS.map((k) => {
        const cnt = ME.bl?.[k] || 0, lim = ME.blim?.[k] || 0, pr = ME.bpr?.[k] || 0;
        return card({ data: `data-ghost="${k}"`, icon: api.wIcon("b:" + k), title: T(`pve.b_${k}`), sub: `${T(`pve.bd_${k}`)} · ${cnt}/${lim}`, price: pr, off: cnt >= lim, col: "#8fb7c9" });
      }).join("")) + `<p class="bp-note">${esc(T("pve.build_hint"))}</p>`;
    } else if (tab === "ammo") {
      const mine = Object.entries(ME.ams || {}).filter(([k]) => W[k]?.res > 0);
      const all = Math.floor(mine.reduce((s, [k, a]) => s + (a[1] >= W[k].res ? 0 : W[k].ammo), 0) * 0.85);
      body = grid((all ? card({ data: 'data-buy="ammo_all"', icon: api.wIcon("ammo_all"), title: T("pve.ammo_all"), sub: T("pve.ammo_all_d"), price: all }) : "")
        + mine.map(([k, a]) => { const full = a[1] >= W[k].res; return card({ data: `data-buy="ammo:${esc(k)}"`, icon: api.wIcon("ammo:" + k), title: T(`pve.w_${k}`), sub: `${a[1]} / ${W[k].res}`,
          stats: `<span class="bp-stats"><i><em>${esc(T("bp.st_res"))}</em><u><s style="width:${Math.round(Math.min(1, a[1] / W[k].res) * 100)}%"></s></u></i></span>`,
          price: full ? 0 : W[k].ammo, off: full, label: full ? T("pve.full") : "", state: full ? "owned" : "" }); }).join(""))
        + `<p class="bp-note">${esc(T("pve.ammo_hint"))}</p>`;
    } else if (tab === "gear") {
      const arBar = `<span class="bp-stats"><i><em>${esc(T("bp.st_armor"))}</em><u><s style="width:${Math.min(100, ME.ar)}%"></s></u></i></span>`;
      body = grid(card({ data: 'data-buy="armor"', icon: api.wIcon("armor"), title: T("bp.w_armor"), sub: T("pve.armor_d"), stats: arBar, price: GEAR.armor, off: ME.ar >= 100, label: ME.ar >= 100 ? T("pve.full") : "", state: ME.ar >= 100 ? "owned" : "" })
        + card({ data: 'data-buy="helmet"', icon: api.wIcon("helmet"), title: T("bp.w_helmet"), sub: T("bp.d_helmet"), stats: arBar, price: GEAR.helmet, off: ME.ar >= 100 && ME.hm, label: ME.ar >= 100 && ME.hm ? T("bp.owned") : "", state: ME.ar >= 100 && ME.hm ? "owned" : "" }));
    } else {
      const hpBar = `<span class="bp-stats"><i><em>${esc(T("bp.st_hp"))}</em><u><s style="width:${Math.round(Math.min(1, ME.hp / (ME.max || 100)) * 100)}%"></s></u></i></span>`;
      body = grid(card({ data: 'data-buy="medkit"', icon: api.wIcon("medkit"), title: T("bp.p_medkit"), sub: T("pve.medkit_d"), stats: hpBar, price: GEAR.medkit, off: ME.hp >= ME.max, label: ME.hp >= ME.max ? T("pve.full") : "" })
        + card({ data: 'data-buy="he"', icon: api.wIcon("he"), title: T("bp.w_he"), sub: T("pve.he_d", { n: ME.nades }), stats: api.wStats("he", W.he), price: W.he.price, off: ME.nades >= 4, label: ME.nades >= 4 ? T("pve.full") : "" }));
    }
    const perks = (ME.po || []).length ? `<div class="bp-perks"><h4>${esc(T("pve.perk_title"))}</h4>${grid(ME.po.map((k) =>
      api.shopCard({ data: `data-perk="${k}"`, icon: api.wIcon("perk:" + k), title: `${T(`pve.p_${k}`)} ${"I".repeat((ME.perks?.[k] || 0) + 1)}`, sub: T(`pve.pd_${k}`), label: T("pve.c_take"), col: "#ffb020" })).join(""))}</div>` : "";
    el.innerHTML = `${api.shopHead(T("bp.buy"), `<span class="bp-lvl">${esc(T("pve.lv", { n: lv }))}</span>`)}
      <div class="bp-tabs" role="tablist">${TABS.map((t) => `<button class="${tab === t ? "on" : ""}" data-pvtab="${t}" role="tab">${esc(T(`pve.tab_${t}`))}</button>`).join("")}</div>
      <div class="bp-sbody">${perks}${body}</div><p class="bp-note">${esc(T("pve.shop_hint"))} ${esc(T("bp.shop_keys"))}</p>`;
    el.style.display = "";
    el.onclick = (e) => {
      const t = e.target.closest("[data-pvtab]"); if (t) { e.stopPropagation(); tab = t.dataset.pvtab; shop(api, true); return; }
      const c = e.target.closest("[data-wcat]"); if (c) { e.stopPropagation(); wcat = c.dataset.wcat; shop(api, true); return; }
      const pk = e.target.closest("[data-perk]"); if (pk) { e.stopPropagation(); api.send({ t: "perk", k: pk.dataset.perk }); api.sound("win"); setTimeout(() => shop(api, true), 180); return; }
      const g = e.target.closest("[data-ghost]"); if (g && !g.disabled) { e.stopPropagation(); ghost = g.dataset.ghost; el.style.display = "none"; api.setBuy(false); api.note(T("pve.build_hint")); }
    };
  }
  // ---------- enemies: one voxel figure per kind ----------
  const ZS = { walker: 1, runner: 0.9, crawler: 0.8, armored: 1.1, exploder: 1.05, spitter: 1, screamer: 1.1, brute: 1.35, stalker: 0.95, butcher: 1.8, queen: 1.9, colossus: 2.4 };
  const BOSS = new Set(["butcher", "queen", "colossus"]);
  const LOOK = {
    walker: { skin: [0.42, 0.56, 0.34], cloth: [0.33, 0.3, 0.26], pants: [0.24, 0.24, 0.27] },
    runner: { skin: [0.52, 0.62, 0.4], cloth: [0.48, 0.18, 0.17], pants: [0.2, 0.2, 0.22] },
    crawler: { skin: [0.46, 0.5, 0.36], cloth: [0.28, 0.26, 0.24], pants: [0.22, 0.2, 0.2] },
    armored: { skin: [0.4, 0.5, 0.33], cloth: [0.2, 0.24, 0.2], pants: [0.18, 0.2, 0.18], plate: [0.46, 0.48, 0.5] },
    exploder: { skin: [0.62, 0.55, 0.3], cloth: [0.4, 0.3, 0.2], pants: [0.25, 0.2, 0.15], glow: [1, 0.55, 0.12] },
    spitter: { skin: [0.5, 0.62, 0.22], cloth: [0.26, 0.3, 0.18], pants: [0.2, 0.22, 0.16], glow: [0.6, 1, 0.2] },
    screamer: { skin: [0.7, 0.72, 0.66], cloth: [0.3, 0.28, 0.32], pants: [0.2, 0.2, 0.24] },
    brute: { skin: [0.36, 0.46, 0.28], cloth: [0.24, 0.24, 0.29], pants: [0.18, 0.18, 0.2] },
    stalker: { skin: [0.25, 0.3, 0.26], cloth: [0.12, 0.13, 0.14], pants: [0.1, 0.1, 0.12], glow: [0.7, 1, 0.3] },
    butcher: { skin: [0.62, 0.42, 0.36], cloth: [0.78, 0.74, 0.68], pants: [0.2, 0.17, 0.16], glow: [1, 0.2, 0.15] },
    queen: { skin: [0.4, 0.58, 0.2], cloth: [0.18, 0.3, 0.12], pants: [0.14, 0.22, 0.1], glow: [0.6, 1, 0.2] },
    colossus: { skin: [0.42, 0.42, 0.4], cloth: [0.3, 0.3, 0.3], pants: [0.24, 0.24, 0.25], plate: [0.55, 0.56, 0.58], glow: [1, 0.45, 0.1] },
  };
  const EYE = [0.95, 0.18, 0.1], ACID = [0.55, 1, 0.15], BLOOD = [0.42, 0.05, 0.04], ZBLOOD = [0.3, 0.42, 0.08];
  const FIRE = [[1, 0.55, 0.1], [1, 0.8, 0.25], [0.95, 0.3, 0.05]], ZAP = [[0.55, 0.8, 1], [0.85, 0.95, 1]], PLASMA = [[0.4, 0.95, 1], [0.75, 0.5, 1], [0.9, 1, 1]];
  const bolts = [];                               // lightning: points and when it fades
  const glows = [];                               // short local lights: muzzle flashes, explosions
  const ph = {}, flash = {};                     // walking phase and "just hit" flash per zombie
  const parts = [], corpses = [];
  const MAX_PARTS = 360, MAX_CORPSES = 26;
  const mulc = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

  const za = {};                                  // per zombie: walking phase, step amplitude, when last hit
  /** A zombie: jointed legs that shamble (a walker drags one), a body that leans and sways, a lolling head, arms that
   *  reach and claw; a hit makes it flinch back; the kinds differ in build, colours and parts. */
  function zFigure(api, q, dt, now) {
    const L = LOOK[q.kind] || LOOK.walker, s = (ZS[q.kind] || 1) * (q.el ? 1.12 : 1);
    const k = q.kind, st = q.st, t = now / 1000, A = za[q.id] || (za[q.id] = { ph: Math.random() * 6, amp: 0, hit: 0 });
    const mps = q.speed * 15, moving = mps > 0.15;
    A.amp += ((moving ? Math.min(1, mps / 3) : 0) - A.amp) * Math.min(1, dt * 6);
    A.ph += dt * (moving ? 2.4 + mps * 1.7 : 0.6) * (st === "charge" ? 1.6 : 1);
    if (flash[q.id] && now < flash[q.id] && now - A.hit > 200) A.hit = now;
    const hitK = flash[q.id] && now < flash[q.id] ? 1.9 : 1, flinch = Math.max(0, 1 - (now - A.hit) / 260);
    let lean = k === "runner" || k === "stalker" ? 0.25 : 0.06;
    if (st === "stagger") lean = -0.35; else if (st === "charge") lean = 0.5; else if (st === "leap") lean = 0.65;
    const fuse = st === "fuse" && Math.floor(now / 90) % 2;
    const C = (col) => {
      let c = hitK > 1 ? mulc(col, hitK) : col;
      if (fuse) c = [1, 0.9, 0.5];
      else if (q.fl?.includes("e")) c = [c[0] * 0.7 + 0.25, c[1] * 0.7 + 0.3, Math.min(1, c[2] * 0.7 + 0.5)];
      return c;
    };
    const bx = (f, x, y, z, sx, sy, sz, col) => api.bx(f, x, y, z, sx, sy, sz, C(col));
    if (q.fl?.includes("b") && Math.random() < 0.5) burst([q.x + (Math.random() - 0.5) * 0.5 * s, q.y + (0.3 + Math.random() * 1.4) * s, q.z + (Math.random() - 0.5) * 0.5 * s], 1, FIRE, 0.4, 0.09, 0.4, -2, 0.6);
    if (q.fl?.includes("e") && Math.random() < 0.6) burst([q.x, q.y + (0.4 + Math.random() * 1.3) * s, q.z], 1, ZAP, 3, 0.05, 0.15, 0, 0);
    const R = api.root3(q.x, q.y, q.z, q.yaw, s);
    if (k === "crawler") {                                         // low on the ground, pulling itself forward arm over arm
      const sw = Math.sin(A.ph) * 0.5;
      bx(R, 0, 0.22, 0.1, 0.46, 0.26, 0.8, L.cloth);
      const hd = api.fr(R, 0, 0.32, -0.32, -0.2 + flinch * 0.4, 0, Math.sin(t * 2 + q.id) * 0.1);
      bx(hd, 0, 0.02, -0.12, 0.3, 0.28, 0.3, L.skin); bx(hd, -0.08, 0.06, -0.275, 0.07, 0.05, 0.02, EYE); bx(hd, 0.08, 0.06, -0.275, 0.07, 0.05, 0.02, EYE);
      for (const side of [-1, 1]) {
        const ar = api.fr(R, 0.3 * side, 0.26, -0.3, Math.PI / 2 - 0.35 + sw * side, 0, 0);
        bx(ar, 0, -0.25, 0, 0.12, 0.5, 0.12, L.skin);
        const lg = api.fr(R, 0.12 * side, 0.15, 0.45, -Math.PI / 2 + 0.1 - sw * side * 0.4, 0, 0);
        bx(lg, 0, -0.25, 0, 0.16, 0.5, 0.14, L.pants);
      }
      return;
    }
    if (BOSS.has(k)) return bossFigure(api, q, R, bx, L, A, flinch, lean, now);
    const wide = k === "brute" ? 1.25 : k === "exploder" ? 1.45 : k === "screamer" || k === "stalker" ? 0.82 : 1;
    // legs: thigh and shin; a walker drags its right leg
    for (const side of [-1, 1]) {
      const amp = A.amp * (k === "walker" && side > 0 ? 0.55 : 1), ph = A.ph + (side > 0 ? 0 : Math.PI);
      const th = api.fr(R, 0.12 * side * Math.min(1.2, wide), 0.84, 0, Math.sin(ph) * 0.5 * amp, 0, side * 0.04);
      bx(th, 0, -0.21, 0, 0.18, 0.44, 0.2, L.pants);
      const sh = api.fr(th, 0, -0.42, 0, -Math.max(0, Math.sin(ph + 1.3)) * 0.75 * amp);
      bx(sh, 0, -0.2, 0, 0.17, 0.42, 0.19, mulc(L.pants, 0.85)); bx(sh, 0, -0.41, -0.04, 0.18, 0.06, 0.25, mulc(L.pants, 0.6));
    }
    const sway = Math.sin(t * 0.9 + q.id) * 0.07, roll = Math.sin(A.ph) * 0.07 * A.amp + Math.sin(t * 0.7 + q.id * 2) * 0.04;
    const up = api.fr(R, 0, 0.84 + Math.abs(Math.sin(A.ph)) * 0.03 * A.amp, 0, -lean + flinch * 0.5 + Math.sin(t * 1.7 + q.id) * 0.02, sway, roll);
    bx(up, 0, 0.29, 0.02, 0.52 * wide, 0.6, 0.3 * (k === "exploder" ? 1.6 : 1), L.cloth);
    bx(up, 0.12 * wide, 0.38, -0.155 * (k === "exploder" ? 1.6 : 1), 0.12, 0.14, 0.02, mulc(L.cloth, 0.6));          // a torn patch
    const hd = api.fr(up, 0, 0.6, -0.02, flinch * 0.45 + (k === "screamer" ? -0.3 : 0.12), Math.sin(t * 1.1 + q.id) * 0.2, Math.sin(t * 1.3 + q.id) * 0.14);
    bx(hd, 0, 0.16, -0.02, 0.32, 0.32, 0.32, L.skin);
    bx(hd, -0.08, 0.2, -0.185, 0.07, 0.05, 0.02, EYE); bx(hd, 0.08, 0.2, -0.185, 0.07, 0.05, 0.02, EYE);
    bx(hd, 0, 0.06, -0.18, 0.18, 0.05 + (k === "screamer" ? 0.08 : Math.max(0, Math.sin(t * 3 + q.id)) * 0.03), 0.02, [0.15, 0.03, 0.03]);   // the jaw works
    const armY = 0.5, armL = k === "stalker" ? 0.7 : k === "brute" ? 0.6 : 0.55, armW = k === "brute" ? 0.18 : 0.12;
    for (const side of [-1, 1]) {
      let rx = Math.PI / 2 - 0.18 + Math.sin(A.ph + (side > 0 ? 0 : Math.PI)) * 0.22 * A.amp + Math.sin(t * 2.6 + q.id + side) * 0.08, rz = side * 0.08;
      if (st === "charge") { rx = 0.4; rz = side * 0.3; }
      if (k === "screamer") { rx = Math.PI - 0.25 + Math.sin(t * 8 + side) * 0.1; rz = side * 0.25; }
      const ar = api.fr(up, 0.25 * wide * side, armY, 0, rx, 0, rz);
      bx(ar, 0, -armL / 2, 0, armW, armL, armW, L.skin); bx(ar, 0, -armL, 0, armW * 1.15, 0.1, armW * 1.15, mulc(L.skin, 0.85));
      if (k === "stalker") bx(ar, 0, -armL - 0.12, 0, 0.04, 0.2, 0.04, [0.85, 0.85, 0.8]);
      if (k === "armored") bx(ar, 0, -0.08, 0, 0.16, 0.16, 0.18, L.plate);
      if (q.el) bx(ar, 0, -0.12, 0, armW + 0.03, 0.05, armW + 0.03, mulc([1, 0.78, 0.25], 0.75 + 0.25 * Math.sin(now / 200 + q.id)));
    }
    if (k === "armored") { bx(up, 0, 0.3, -0.17, 0.58, 0.56, 0.06, L.plate); bx(hd, 0, 0.34, -0.02, 0.36, 0.1, 0.36, L.plate); }
    if (L.glow) {                                                  // glowing growths
      const g = mulc(L.glow, 0.7 + 0.3 * Math.sin(now / 160 + q.id));
      if (k === "exploder") { bx(up, -0.2, 0.38, -0.26, 0.12, 0.12, 0.08, g); bx(up, 0.16, 0.18, -0.27, 0.14, 0.14, 0.08, g); bx(up, 0.05, 0.5, 0.26, 0.12, 0.12, 0.08, g); }
      else if (k === "spitter") { bx(up, 0, 0.62, -0.16, 0.24, 0.12, 0.12, g); bx(hd, 0, 0.06, -0.2, 0.1, 0.06, 0.04, g); }
      else { bx(hd, -0.08, 0.2, -0.19, 0.07, 0.05, 0.02, g); bx(hd, 0.08, 0.2, -0.19, 0.07, 0.05, 0.02, g); }
    }
    if (q.el) bx(hd, 0, 0.33, -0.02, 0.34, 0.03, 0.34, mulc([1, 0.78, 0.25], 0.75 + 0.25 * Math.sin(now / 200 + q.id)));
  }

  /** Bosses: the butcher (an apron, a cleaver in the right hand, a glowing wound on the back), the acid queen (a crown of
   *  spikes, a sac in front), the colossus (stone, plates in front until the last phase, a burning core on the back). */
  function bossFigure(api, q, R, bx, L, A, flinch, lean, now) {
    const k = q.kind, pulse = 0.65 + 0.35 * Math.sin(now / 140), g = mulc(L.glow, pulse), t = now / 1000;
    const ph = api.S?.boss?.[0] === q.id ? api.S.boss[3] : 0;
    for (const side of [-1, 1]) {
      const p2 = A.ph + (side > 0 ? 0 : Math.PI);
      const th = api.fr(R, 0.16 * side, 0.84, 0, Math.sin(p2) * 0.42 * A.amp, 0, side * 0.05);
      bx(th, 0, -0.21, 0, 0.25, 0.44, 0.27, L.pants);
      const sh = api.fr(th, 0, -0.42, 0, -Math.max(0, Math.sin(p2 + 1.3)) * 0.6 * A.amp);
      bx(sh, 0, -0.2, 0, 0.24, 0.42, 0.26, mulc(L.pants, 0.85)); bx(sh, 0, -0.41, -0.05, 0.26, 0.07, 0.32, mulc(L.pants, 0.6));
    }
    const up = api.fr(R, 0, 0.84 + Math.abs(Math.sin(A.ph)) * 0.04 * A.amp, 0, -lean - 0.06 + flinch * 0.25 + Math.sin(t * 1.4) * 0.03, Math.sin(t * 0.6) * 0.05, Math.sin(A.ph) * 0.06 * A.amp);
    const hd = api.fr(up, 0, 0.62, 0, flinch * 0.3 + 0.08, Math.sin(t * 0.8) * 0.15, 0);
    const arm = (side, rx, rz, w, len, col) => { const a = api.fr(up, side, 0.46, 0, rx, 0, rz); bx(a, 0, -len / 2, 0, w, len, w, col); return a; };
    const swingR = Math.PI / 2 - 0.2 + Math.sin(A.ph) * 0.3 * A.amp, swingL = Math.PI / 2 - 0.2 - Math.sin(A.ph) * 0.3 * A.amp;
    if (k === "butcher") {
      bx(up, 0, 0.27, 0.02, 0.72, 0.66, 0.42, L.skin);
      bx(up, 0, 0.18, -0.22, 0.6, 0.62, 0.04, L.cloth);                                  // the apron, stained
      bx(up, 0.1, 0.06, -0.245, 0.16, 0.2, 0.02, [0.5, 0.06, 0.05]); bx(up, -0.15, 0.31, -0.245, 0.12, 0.12, 0.02, [0.45, 0.05, 0.04]);
      bx(hd, 0, 0.16, -0.02, 0.36, 0.34, 0.36, L.skin);
      bx(hd, -0.09, 0.2, -0.21, 0.08, 0.05, 0.02, EYE); bx(hd, 0.09, 0.2, -0.21, 0.08, 0.05, 0.02, EYE);
      bx(hd, 0, 0.36, 0, 0.38, 0.06, 0.38, [0.3, 0.26, 0.24]);
      if (ph >= 1) bx(hd, 0, 0.2, -0.215, 0.24, 0.03, 0.02, [1, 0.2, 0.1]);
      arm(-0.46, swingL, -0.12, 0.2, 0.62, L.skin);
      const ar = arm(0.46, swingR + 0.3, 0.12, 0.2, 0.62, L.skin);                        // the cleaver in the right hand
      const cl = api.fr(ar, 0, -0.62, 0, -Math.PI / 2);
      bx(cl, 0, 0, 0.04, 0.06, 0.07, 0.2, [0.3, 0.18, 0.1]); bx(cl, 0, 0.12, -0.24, 0.04, 0.34, 0.34, [0.75, 0.77, 0.8]); bx(cl, 0, -0.02, -0.24, 0.042, 0.04, 0.32, [0.5, 0.08, 0.06]);
      bx(up, 0, 0.31, 0.27, 0.26, 0.26, 0.08, g);                                         // the weak zone
    } else if (k === "queen") {
      bx(up, 0, 0.26, 0.04, 0.56, 0.7, 0.34, L.cloth);
      bx(up, 0, 0.16, -0.26, 0.32, 0.32, 0.16, g);                                         // the sac in front
      bx(hd, 0, 0.16, -0.02, 0.34, 0.36, 0.34, L.skin);
      bx(hd, -0.09, 0.2, -0.2, 0.08, 0.05, 0.02, ACID); bx(hd, 0.09, 0.2, -0.2, 0.08, 0.05, 0.02, ACID);
      for (let i = 0; i < 5; i++) bx(hd, -0.16 + i * 0.08, 0.42 + (i % 2) * 0.06 + Math.sin(t * 3 + i) * 0.02, -0.02, 0.05, 0.16 + (i % 2) * 0.1, 0.05, L.glow.map((c) => c * 0.7));
      arm(-0.34, swingL, -0.2, 0.12, 0.55, L.skin); arm(0.34, swingR, 0.2, 0.12, 0.55, L.skin);
      for (const side of [-1, 1]) { const sp = api.fr(up, 0.24 * side, 0.46, 0.3, -0.5 + Math.sin(t * 2 + side) * 0.15, 0, side * 0.2); bx(sp, 0, 0.25, 0, 0.06, 0.5, 0.06, L.skin); }   // spines on the back
    } else {
      bx(up, 0, 0.28, 0.02, 0.8, 0.72, 0.46, L.cloth);
      if (ph < 2) { bx(up, 0, 0.3, -0.25, 0.86, 0.68, 0.08, L.plate); bx(hd, 0, 0.34, -0.02, 0.4, 0.1, 0.42, L.plate); }
      bx(hd, 0, 0.16, -0.02, 0.36, 0.32, 0.36, L.skin);
      bx(hd, -0.09, 0.2, -0.2, 0.08, 0.05, 0.02, g); bx(hd, 0.09, 0.2, -0.2, 0.08, 0.05, 0.02, g);
      for (const side of [-1, 1]) {
        const a = arm(0.52 * side, side < 0 ? swingL : swingR, side * 0.1, 0.26, 0.6, L.skin);
        bx(a, 0, -0.7, 0, 0.32, 0.24, 0.32, mulc(L.skin, 0.85));                          // stone fists
        if (ph < 2) bx(a, 0, -0.1, 0, 0.3, 0.24, 0.3, L.plate);
      }
      bx(up, 0, 0.31, 0.28, 0.24, 0.24, 0.08, g);                                         // the core on the back
      if (ph >= 2 && Math.random() < 0.3) burst([q.x, q.y + 1.2 * 2.4, q.z], 1, FIRE, 1, 0.08, 0.5, -1, 0.5);
    }
  }

  // ---------- bodies: they fall, lie a while, then sink ----------
  function corpseDraw(api, c, now) {
    const age = (now - c.t0) / 1000, L = LOOK[c.kind] || LOOK.walker, s = ZS[c.kind] || 1;
    const fall = Math.min(1, age / 0.45) ** 2 * (Math.PI / 2 - 0.06) * c.dir, sink = Math.max(0, age - 5) * 0.25;
    const R = api.root3(c.x, c.y - sink + Math.min(1, age / 0.45) * 0.1 * s, c.z, c.yaw, s, fall);
    if (c.kind === "crawler") { api.bx(R, 0, 0.12, 0, 0.46, 0.2, 0.8, L.cloth); if (!c.head) api.bx(R, 0, 0.18, -0.45, 0.28, 0.24, 0.28, L.skin); return; }
    const big = BOSS.has(c.kind), lw = big ? 0.24 : 0.18;
    for (const side of [-1, 1]) { const th = api.fr(R, (big ? 0.15 : 0.12) * side, 0.84, 0, 0.12 * side); api.bx(th, 0, -0.42, 0, lw, 0.84, lw + 0.02, L.pants); }
    const up = api.fr(R, 0, 0.84, 0, -0.1 * c.dir);
    api.bx(up, 0, 0.28, 0, big ? 0.74 : 0.52, big ? 0.7 : 0.6, big ? 0.44 : 0.3, c.kind === "butcher" ? L.skin : L.cloth);
    if (!c.head) api.bx(up, 0, 0.76, 0, big ? 0.36 : 0.32, big ? 0.34 : 0.32, big ? 0.36 : 0.32, L.skin);
    for (const side of [-1, 1]) { const a = api.fr(up, (big ? 0.46 : 0.26) * side, 0.5, 0, 0.5 + c.dir * 0.9 + side * 0.2, 0, side * 0.6); api.bx(a, 0, -0.28, 0, big ? 0.2 : 0.12, 0.55, big ? 0.2 : 0.12, L.skin); }
    if (age > 0.4) api.cube(api.boxM(c.x - Math.sin(c.yaw) * c.dir * 0.8 * s, c.y + 0.015 - sink * 0.2, c.z + Math.cos(c.yaw) * c.dir * 0.8 * s, 0.9 * s, 0.02, 1.0 * s, c.yaw), c.kind === "spitter" || c.kind === "exploder" ? ZBLOOD : BLOOD);
  }

  // ---------- pixel particles: blood, sparks, acid, smoke, shells ----------
  function burst(p, n, col, sp = 3, size = 0.07, life = 0.6, g = 9, up = 1.5) {
    for (let i = 0; i < n && parts.length < MAX_PARTS; i++) {
      const c = typeof col[0] === "number" ? col : col[i % col.length];
      parts.push({ p: [p[0], p[1], p[2]], v: [(Math.random() - 0.5) * sp, Math.random() * sp * 0.6 + up, (Math.random() - 0.5) * sp], c, s: size * (0.6 + Math.random() * 0.8), t: life * (0.6 + Math.random() * 0.6), g });
    }
  }
  function partsDraw(api, dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.t -= dt;
      if (q.t <= 0) { parts.splice(i, 1); continue; }
      q.v[1] -= q.g * dt;
      q.p[0] += q.v[0] * dt; q.p[1] += q.v[1] * dt; q.p[2] += q.v[2] * dt;
      const gy = api.groundAt(q.p[0], q.p[2]);
      if (q.p[1] < gy + q.s / 2) { q.p[1] = gy + q.s / 2; q.v[1] *= -0.25; q.v[0] *= 0.6; q.v[2] *= 0.6; }
      if (q.grow) q.s += q.grow * dt;
      api.cube(api.boxM(q.p[0], q.p[1], q.p[2], q.s, q.s, q.s), q.c);
    }
  }
  const zPos = (api, id) => api.interpZ().find((q) => q.id === id);

  /** Effects the server sent with a snapshot. */
  function onFx(api, fx) {
    const now = performance.now();
    for (const f of fx || []) {
      const k = f[0];
      if (k === "b") { burst([f[1], f[2], f[3]], f[4] === 2 ? 12 : 6, [BLOOD, [0.55, 0.08, 0.05], ZBLOOD], 3.2, 0.07, 0.55); flash[f[5]] = now + 70; }
      else if (k === "s") { burst([f[1], f[2], f[3]], 7, [[1, 0.85, 0.4], [1, 0.6, 0.2], [1, 1, 0.8]], 5, 0.04, 0.3, 12); flash[f[5]] = now + 50; }
      else if (k === "a") { burst([f[1], f[2], f[3]], 14, [ACID, [0.35, 0.8, 0.1]], 3, 0.08, 0.7); api.sound("splat", api.dist3([f[1], f[2], f[3]])); }
      if (k === "x") glows.push({ p: [f[1], f[2] + 0.5, f[3]], r: (f[4] || 3) * 2.2, c: f[5] === "plasma" ? [0.4, 0.8, 1.2] : f[5] === "rock" ? [0.2, 0.18, 0.15] : [1.3, 0.7, 0.25], until: now + 320 });
      if (k === "x" && f[5] === "plasma") { burst([f[1], f[2], f[3]], 34, PLASMA, 9, 0.1, 0.5, 3); api.sound("plasma", api.dist3([f[1], f[2], f[3]])); }
      else if (k === "x" && f[5] === "rock") { burst([f[1], f[2], f[3]], 22, [[0.45, 0.4, 0.34], [0.35, 0.32, 0.28], [0.55, 0.5, 0.42]], 6, 0.14, 0.9); }
      else if (k === "x") {
        burst([f[1], f[2], f[3]], 30, [[1, 0.6, 0.15], [1, 0.85, 0.3], [0.9, 0.3, 0.1]], 9, 0.12, 0.6);
        const sm = parts.length; burst([f[1], f[2], f[3]], 10, [[0.22, 0.22, 0.2], [0.3, 0.3, 0.28]], 1.5, 0.3, 1.4, -0.6, 0.6);
        for (let i = sm; i < parts.length; i++) parts[i].grow = 0.5;
        burst([f[1], f[2], f[3]], 10, [ZBLOOD, BLOOD], 7, 0.1, 0.9);
      }
      else if (k === "d") {
        const kind = f[2], cause = f[3], at = [f[4], f[5], f[6]];
        if (at[0] == null) continue;
        const s = ZS[kind] || 1;
        if (cause === "head") burst([at[0], at[1] + 1.6 * s, at[2]], 16, [[0.55, 0.08, 0.05], BLOOD, (LOOK[kind] || LOOK.walker).skin], 4, 0.09, 0.8);
        else burst([at[0], at[1] + 1.0 * s, at[2]], 10, [BLOOD, ZBLOOD], 3, 0.08, 0.6);
        if (kind === "spitter") burst([at[0], at[1] + 1.2, at[2]], 12, ACID, 3, 0.08, 0.8);
        if (cause !== "boom") { corpses.push({ kind, x: at[0], y: at[1], z: at[2], yaw: f[7] || 0, head: cause === "head", t0: now, dir: Math.random() < 0.7 ? 1 : -1 }); if (corpses.length > MAX_CORPSES) corpses.shift(); }
      }
      else if (k === "w") { burst([f[1], f[2], f[3]], 14, [[1, 0.95, 0.4], [1, 0.6, 0.2], [1, 1, 1]], 5, 0.07, 0.4, 6); flash[f[5]] = now + 90; }
      else if (k === "e") {
        const pts = []; for (let i = 1; i + 2 < f.length; i += 3) pts.push([f[i], f[i + 1], f[i + 2]]);
        bolts.push({ pts, until: now + 160, seed: Math.random() * 100 });
        for (const q of pts.slice(1)) burst(q, 5, ZAP, 3, 0.05, 0.25, 4);
        api.sound("zap", api.dist3(pts[0]));
      }
      else if (k === "slam") {
        const r = f[4];
        for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; burst([f[1] + Math.cos(a) * r * 0.5, f[2] + 0.1, f[3] + Math.sin(a) * r * 0.5], 1, [[0.5, 0.45, 0.36], [0.4, 0.36, 0.3]], 1, 0.16, 0.7, 4, 2); }
        api.sound("boom", api.dist3([f[1], f[2], f[3]])); api.shake(Math.max(0, 1 - api.dist3([f[1], f[2], f[3]]) / 14));
      }
      else if (k === "ph") { const q = zPos(api, f[1]); if (q) burst([q.x, q.y + 2, q.z], 30, [[1, 0.3, 0.2], [1, 0.7, 0.2]], 6, 0.09, 0.7); api.sound("roar"); api.shake(0.5); }
      else if (k === "roar") { const q = zPos(api, f[1]); if (q) api.sound("roar", api.dist3([q.x, q.y, q.z])); }
      else if (k === "t") { api.tracer([f[1], f[2], f[3]], [f[4], f[5], f[6]]); glows.push({ p: [f[1], f[2], f[3]], r: 3, c: [0.8, 0.6, 0.3], until: now + 50 }); if (Math.random() < 0.5) api.sound("pistol", api.dist3([f[1], f[2], f[3]]) + 8); }
      else if (k === "bx") { const col = f[1] === "barricade" ? [WOOD, mulc(WOOD, 0.7)] : [METAL, DARK]; burst([f[2], f[3] + 0.5, f[4]], 18, col, 4, 0.12, 0.9); api.sound("boom", api.dist3([f[2], f[3], f[4]]) + 10); }
      else if (k === "bd") api.sound("throw");
      else if (k === "ab") {
        const at = [f[3], f[4] + 1, f[5]], col = { heal: [[0.4, 1, 0.5], [0.8, 1, 0.8]], fortify: [[0.4, 0.7, 1], [0.8, 0.9, 1]], adrenaline: [[1, 0.35, 0.25], [1, 0.7, 0.3]], overdrive: [[1, 0.8, 0.2], [1, 1, 0.6]] }[f[2]] || ZAP;
        if (f[2] === "heal") for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; burst([f[3] + Math.cos(a) * 3, f[4] + 0.3, f[5] + Math.sin(a) * 3], 1, col, 0.5, 0.08, 0.9, -1.5, 0.6); }
        else burst(at, 24, col, 3, 0.07, 0.7, -1, 1);
        api.sound(f[2] === "heal" ? "win" : "head");
      }
      else if (k === "pg") api.sound("boom", 0);
      else if (k === "sp") { burst([f[1], f[2] + 0.2, f[3]], 8, ZAP, 4, 0.05, 0.25, 6, 2); api.sound("zap", api.dist3([f[1], f[2], f[3]])); }
      else if (k === "f") { const q = zPos(api, f[1]); if (q) api.sound("beep", api.dist3([q.x, q.y, q.z])); }
      else if (k === "dg") { const q = zPos(api, f[1]); if (q) burst([q.x, q.y + 0.1, q.z], 6, [[0.5, 0.46, 0.38], [0.4, 0.37, 0.3]], 2, 0.1, 0.5, 2, 0.4); }
      else if (k === "scream") { api.sound("scream", api.dist3([f[1], f[2], f[3]])); burst([f[1], f[2] + 1.6, f[3]], 8, [0.8, 0.8, 0.75], 2, 0.05, 0.6, 0, 0.5); }
    }
  }

  const WOOD = [0.45, 0.32, 0.18], METAL = [0.34, 0.36, 0.38], DARK = [0.16, 0.17, 0.18];
  function buildDraw(api, b, now) {
    const [, k, x, y, z, hp, aim, ammo] = b, wear = 0.55 + 0.45 * hp, by = k === "barricade" ? +b[9] || 0 : 0;
    const C = (dx, dy, dz, sx, sy, sz, col, yaw = 0) => api.cube(api.boxM(x + dx, y + dy, z + dz, sx, sy, sz, yaw + by, x, z), col);
    if (k === "barricade") {
      C(-0.42, 0.55, 0, 0.12, 1.1, 0.14, mulc(WOOD, 0.8 * wear)); C(0.42, 0.55, 0, 0.12, 1.1, 0.14, mulc(WOOD, 0.8 * wear));
      const boards = hp > 0.66 ? 4 : hp > 0.33 ? 3 : 2;
      for (let i = 0; i < boards; i++) C(0, 0.2 + i * 0.26, 0.04, 1.0, 0.16, 0.06, mulc(WOOD, wear * (i % 2 ? 0.9 : 1.05)), (i % 2 ? 0.06 : -0.05));
      C(0, 0.6, -0.02, 0.9, 0.06, 0.04, mulc(METAL, wear), 0.7);
    } else if (k === "door") {
      const M = api.MAP, c = Math.floor(x), r = Math.floor(z), wallX = M && (M[r]?.[c - 1] === "#" || M[r]?.[c + 1] === "#" || (api.S?.bd || []).some((o) => o[1] === "door" && Math.floor(o[4]) === r && Math.abs(Math.floor(o[2]) - c) === 1));
      const yaw = wallX ? 0 : Math.PI / 2, D2 = (dx, dy, sx, sy, sz, col) => api.cube(api.boxM(x + (wallX ? dx : 0), y + dy, z + (wallX ? 0 : dx), sx, sy, sz, yaw, x, z), col);
      D2(0, 1.1, 1.0, 2.2, 0.12, mulc([0.36, 0.38, 0.4], wear)); D2(0, 1.1, 0.9, 0.1, 0.14, mulc([0.25, 0.27, 0.28], wear)); D2(0, 0.55, 0.9, 0.1, 0.14, mulc([0.25, 0.27, 0.28], wear));
      D2(0.32, 1.1, 0.08, 0.08, 0.16, [0.8, 0.7, 0.2]);
      if (hp < 0.5) D2(-0.2, 1.5, 0.3, 0.25, 0.14, [0.08, 0.08, 0.08]);
    } else if (k === "generator") {
      C(0, 0.45, 0, 0.9, 0.9, 0.7, [0.55, 0.5, 0.2]); C(0, 0.92, 0, 0.7, 0.06, 0.5, DARK); C(0.3, 1.1, 0.15, 0.08, 0.35, 0.08, DARK);
      const on = hp > 0.3 || Math.floor(now / 200) % 2; C(-0.2, 0.6, -0.36, 0.2, 0.12, 0.02, on ? [0.5, 1, 0.4] : [0.3, 0.1, 0.1]); C(0.2, 0.6, -0.36, 0.2, 0.12, 0.02, on ? [1, 0.85, 0.3] : [0.3, 0.1, 0.1]);
      if (Math.random() < 0.05 * (1 - hp)) burst([x, y + 1, z], 2, [[1, 0.9, 0.5], [1, 0.6, 0.2]], 3, 0.04, 0.3, 8);
    } else if (k === "turret") {
      C(0, 0.2, 0, 0.6, 0.4, 0.6, DARK); C(0, 0.55, 0, 0.18, 0.3, 0.18, METAL);
      const hx = x, hz = z, c = Math.cos(aim), s2 = Math.sin(aim);
      api.cube(api.boxM(hx, y + 0.85, hz, 0.36, 0.26, 0.42, aim), mulc(METAL, wear));
      api.cube(api.boxM(hx + s2 * 0.38, y + 0.88, hz - c * 0.38, 0.07, 0.07, 0.5, aim), DARK);
      api.cube(api.boxM(hx - s2 * 0.08, y + 1.02, hz + c * 0.08, 0.08, 0.05, 0.08, aim), ammo > 0.2 ? [0.4, 1, 0.45] : [1, 0.3, 0.25]);
    } else {
      C(0, 0.03, 0, 0.9, 0.06, 0.9, mulc(METAL, 0.7 * wear));
      for (let i = 0; i < 9; i++) C(-0.3 + (i % 3) * 0.3, 0.14, -0.3 + Math.floor(i / 3) * 0.3, 0.06, 0.18 * wear, 0.06, [0.72, 0.72, 0.7]);
    }
  }
  function ghostAt(api) {
    const P = api.P, d = 2.2, x = P.pos[0] + Math.sin(P.yaw) * d, z = P.pos[2] - Math.cos(P.yaw) * d;
    const cx = Math.floor(x) + 0.5, cz = Math.floor(z) + 0.5, gy = api.groundAt(cx, cz), ME = api.ME;
    const taken = (api.S?.bd || []).some((b) => Math.floor(b[2]) === Math.floor(cx) && Math.floor(b[4]) === Math.floor(cz));
    const ok = !taken && Math.abs(gy - P.pos[1]) <= 0.6 && (ME?.bl?.[ghost] || 0) < (ME?.blim?.[ghost] || 0) && (ME?.bpr?.[ghost] || 0) <= (ME?.$ || 0);
    return { x: cx, z: cz, y: gy, ok, yaw: ghostYaw(api) };
  }
  function ghostDraw(api, now) {
    const g = ghostAt(api), col = g.ok ? [0.35, 1, 0.5] : [1, 0.3, 0.25], h = ghost === "trap" ? 0.1 : ghost === "turret" ? 1.1 : 1.1, pulse = 0.7 + 0.3 * Math.sin(now / 150);
    for (const [dx, dz] of [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]]) api.cube(api.boxM(g.x + dx, g.y + h / 2, g.z + dz, 0.05, h, 0.05), mulc(col, pulse));
    if (ghost === "barricade") for (const yy of [0.35, 0.75]) api.cube(api.boxM(g.x, g.y + yy, g.z, 0.96, 0.14, 0.06, g.yaw), mulc(col, pulse * 0.85));   // which way it will stand
    for (const yy of [0.02, h]) { api.cube(api.boxM(g.x, g.y + yy, g.z - 0.48, 1, 0.04, 0.04), mulc(col, pulse)); api.cube(api.boxM(g.x, g.y + yy, g.z + 0.48, 1, 0.04, 0.04), mulc(col, pulse)); api.cube(api.boxM(g.x - 0.48, g.y + yy, g.z, 0.04, 0.04, 1), mulc(col, pulse)); api.cube(api.boxM(g.x + 0.48, g.y + yy, g.z, 0.04, 0.04, 1), mulc(col, pulse)); }
  }

  /** Light and air for this frame: the map's own air (night falls every few waves on open maps), darkness in a
   *  blackout, a red sky in the final wave, flickering lamps in the lab, the nearest four lights. */
  function env(api, now) {
    const S = api.S, P = api.P, ev = S?.ev || "", A = api.ATMO || {};
    const night = A.night && Math.floor(((S?.wave || 1) - 1) / 5) % 2 === 1;
    let e = A.sky ? { sky: [...A.sky], fog: [...A.fog], fg: [...A.fg], dk: A.dk, lr: A.lr } : { sky: [0.5, 0.54, 0.52], fog: [0.47, 0.5, 0.47], fg: [24, 40], dk: 0.92, lr: 30 };
    if (night) e = { sky: e.sky.map((c) => c * 0.18), fog: e.fog.map((c) => c * 0.2), fg: [10, 28], dk: Math.min(e.dk, 0.28), lr: 17 };
    if (ev === "blackout") e = { sky: [0.03, 0.04, 0.05], fog: [0.02, 0.03, 0.03], fg: [5, 18], dk: 0.12, lr: 13 };
    else if (ev === "final") e = { sky: [0.32, 0.16, 0.14], fog: [0.3, 0.15, 0.12], fg: [16, 40], dk: Math.min(e.dk, 0.7), lr: Math.max(e.lr, 24) };
    if (A.flicker && Math.sin(now / 97) * Math.sin(now / 41) > 0.93) e.dk *= 0.5;
    for (let i = glows.length - 1; i >= 0; i--) if (now > glows[i].until) glows.splice(i, 1);
    const cand = glows.map((g) => ({ p: g.p, r: g.r, c: g.c }));
    for (const pl of S?.pools || []) cand.push({ p: [pl[0], pl[1] + 0.3, pl[2]], r: 3, c: [0.25, 0.6, 0.08] });
    for (const q of api.interpZ()) if (q.fl?.includes("b")) cand.push({ p: [q.x, q.y + 1, q.z], r: 3, c: [0.7, 0.35, 0.08] });
    for (const b of S?.bd || []) if (b[1] === "generator") cand.push({ p: [b[2], b[3] + 1.4, b[4]], r: 7, c: [0.6, 0.55, 0.3] });
    if (S?.heli) cand.push({ p: [S.heli[0], S.heli[1] - 8, S.heli[2]], r: 10, c: [0.5, 0.5, 0.45] });
    const dark = 1 - e.dk;
    for (const pr of api.PROPS || []) {
      if (pr.k === "lamp" && dark > 0.1 && ev !== "blackout") cand.push({ p: [pr.x, 2.6, pr.z], r: 9, c: pr.col.map((c) => c * (0.18 + dark * 0.32) * (A.flicker && Math.sin(now / 53 + pr.id) > 0.97 ? 0.2 : 1)) });
      else if (pr.k === "car") cand.push({ p: [pr.x, 1.8, pr.z], r: 6, c: [0.9 * (0.8 + 0.2 * Math.sin(now / 70 + pr.id)), 0.42, 0.12] });
    }
    const d = (c) => (c.p[0] - P.pos[0]) ** 2 + (c.p[2] - P.pos[2]) ** 2;
    cand.sort((a, b) => d(a) - d(b));
    e.L = new Float32Array(16); e.LC = new Float32Array(12);
    cand.slice(0, 4).forEach((c, i) => { e.L.set([c.p[0], c.p[1], c.p[2], c.r], i * 4); e.LC.set(c.c, i * 3); });
    return e;
  }
  function heliDraw(api, h, now) {
    const [x, y, z, yaw] = h, B = (dx, dy, dz, sx, sy, sz, col, ry = 0) => api.cube(api.boxM(x + dx, y + dy, z + dz, sx, sy, sz, yaw + ry, x, z), col);
    const body = [0.22, 0.27, 0.2], dark = [0.12, 0.13, 0.12];
    B(0, 0, 0, 1.4, 1.1, 2.6, body); B(0, 0.1, -1.25, 1.1, 0.7, 0.4, [0.3, 0.45, 0.55]); B(0, 0.25, 2.6, 0.3, 0.3, 2.8, body); B(0, 0.7, 3.9, 0.1, 1.0, 0.5, body);
    B(-0.9, -0.75, 0, 0.1, 0.1, 2.2, dark); B(0.9, -0.75, 0, 0.1, 0.1, 2.2, dark); B(0.75, -0.3, -0.9, 0.18, 0.18, 0.7, dark);
    const a = now / 45;
    api.cube(api.boxM(x, y + 0.75, z, 7.5, 0.05, 0.25, a), dark); api.cube(api.boxM(x, y + 0.75, z, 0.25, 0.05, 7.5, a), dark);
    if (Math.floor(now / 160) % 2) B(0, -0.6, -1.1, 0.12, 0.08, 0.08, [1, 0.2, 0.15]);
    if (now - heliSound > 150) { heliSound = now; api.sound("rotor", api.dist3([x, y, z])); }
  }
  let heliSound = 0;

  // ---------- map objects: burning cars, barrels, lamps; sludge and live rails; rain ----------
  function carDraw(api, pr, now) {
    const { x, z } = pr, yaw = pr.yaw || 0, y = api.groundAt(x - 2, z - 2) > 2 ? 0 : 0;
    const B = (dx, dy, dz, sx, sy, sz, col) => api.cube(api.boxM(x + dx, y + dy, z + dz, sx, sy, sz, yaw, x, z), col);
    B(0, 0.45, 0, 1.9, 0.55, 0.95, [0.22, 0.2, 0.19]); B(0.15, 0.95, 0, 1.0, 0.45, 0.85, [0.16, 0.15, 0.15]); B(-0.6, 0.95, 0, 0.25, 0.4, 0.8, [0.08, 0.08, 0.08]);
    for (const [wx, wz] of [[-0.62, -0.5], [0.62, -0.5], [-0.62, 0.5], [0.62, 0.5]]) B(wx, 0.2, wz, 0.38, 0.38, 0.12, [0.06, 0.06, 0.06]);
    if (Math.random() < 0.7) burst([x + (Math.random() - 0.5) * 1.2, y + 1.3, z + (Math.random() - 0.5) * 0.6], 1, FIRE, 0.6, 0.14, 0.6, -2.5, 0.8);
    if (Math.random() < 0.25) { const n = parts.length; burst([x, y + 1.9, z], 1, [[0.15, 0.14, 0.13], [0.22, 0.21, 0.2]], 0.4, 0.3, 2.2, -0.8, 0.6); if (parts[n]) parts[n].grow = 0.4; }
  }
  let vMap = null, vCells = [];
  function crateCells(api) {
    const M = api.MAP;
    if (vMap === M) return vCells;
    vMap = M; vCells = [];
    if (!M) return vCells;
    const cars = (api.PROPS || []).filter((p) => p.k === "car");
    for (let r = 0; r < M.length; r++) for (let c = 0; c < M[0].length; c++) {
      if (M[r][c] !== "v" || cars.some((p) => Math.abs(p.x - (c + 0.5)) < 1.6 && Math.abs(p.z - (r + 0.5)) < 1.6)) continue;
      vCells.push([c + 0.5, r + 0.5, ((r * 7 + c * 13) % 5) / 5]);
    }
    return vCells;
  }
  const CRATE = [0.4, 0.42, 0.26], CRATE_D = [0.3, 0.32, 0.19];
  function cratesDraw(api) {
    for (const [x, z, n] of crateCells(api)) {
      api.cube(api.boxM(x, 0.38, z, 0.96, 0.76, 0.96, n * 0.2), CRATE); api.cube(api.boxM(x, 0.4, z, 0.98, 0.08, 0.98, n * 0.2), CRATE_D);
      api.cube(api.boxM(x + (n - 0.5) * 0.1, 1.12, z, 0.8, 0.72, 0.8, n * 0.5 - 0.1), mulc(CRATE, 0.92)); api.cube(api.boxM(x + (n - 0.5) * 0.1, 1.14, z, 0.82, 0.08, 0.82, n * 0.5 - 0.1), CRATE_D);
    }
  }
  function propsDraw(api, now) {
    const S = api.S, alive = new Set(S?.brl || []);
    cratesDraw(api);
    for (const pr of api.PROPS || []) {
      if (pr.k === "car") carDraw(api, pr, now);
      else if (pr.k === "barrel" && alive.has(pr.id)) {
        const y = api.groundAt(pr.x, pr.z);
        api.cube(api.boxM(pr.x, y + 0.45, pr.z, 0.5, 0.9, 0.5), [0.62, 0.12, 0.1]);
        api.cube(api.boxM(pr.x, y + 0.6, pr.z, 0.52, 0.1, 0.52), [0.9, 0.75, 0.15]); api.cube(api.boxM(pr.x, y + 0.92, pr.z, 0.4, 0.04, 0.4), [0.3, 0.08, 0.06]);
      } else if (pr.k === "lamp") {
        const y = api.groundAt(pr.x, pr.z);
        api.cube(api.boxM(pr.x, y + 1.3, pr.z, 0.1, 2.6, 0.1), [0.18, 0.18, 0.19]);
        api.cube(api.boxM(pr.x, y + 2.65, pr.z, 0.3, 0.16, 0.3), pr.col.map((c) => Math.min(1, c * 1.1)));
      }
    }
    hazardFx(api);
    if (api.ATMO?.rain && api.S?.ev !== "blackout") rain(api);
  }
  let hz = null, hzMap = null;
  function hazardFx(api) {
    const M = api.MAP, P = api.P;
    if (!M) return;
    if (hzMap !== M) { hzMap = M; hz = []; for (let r = 0; r < M.length; r++) for (let c = 0; c < M[0].length; c++) if (M[r][c] === "x" || M[r][c] === "e") hz.push([c + 0.5, r + 0.5, M[r][c]]); }
    for (let i = 0; i < 3 && hz.length; i++) {
      const h = hz[Math.floor(Math.random() * hz.length)];
      if ((h[0] - P.pos[0]) ** 2 + (h[1] - P.pos[2]) ** 2 > 400) continue;
      if (h[2] === "x") burst([h[0] + (Math.random() - 0.5) * 0.8, 0.06, h[1] + (Math.random() - 0.5) * 0.8], 1, ACID, 0.3, 0.09, 0.8, -0.6, 0.3);
      else if (Math.random() < 0.3) burst([h[0] + (Math.random() - 0.5), 0.1, h[1]], 3, ZAP, 2.5, 0.04, 0.2, 6, 1);
    }
  }
  const drops = [];
  function rain(api) {
    const P = api.P;
    while (drops.length < 140) drops.push([P.pos[0] + (Math.random() - 0.5) * 24, P.pos[1] + Math.random() * 12, P.pos[2] + (Math.random() - 0.5) * 24]);
    for (const d of drops) {
      d[1] -= 0.38;
      if (d[1] < api.groundAt(d[0], d[2]) || Math.abs(d[0] - P.pos[0]) > 13 || Math.abs(d[2] - P.pos[2]) > 13) { d[0] = P.pos[0] + (Math.random() - 0.5) * 24; d[2] = P.pos[2] + (Math.random() - 0.5) * 24; d[1] = P.pos[1] + 9 + Math.random() * 4; }
      api.cube(api.boxM(d[0], d[1], d[2], 0.015, 0.4, 0.015), [0.55, 0.6, 0.68]);
    }
  }

  /** The survival part of a frame: enemies, bodies, flying acid, pools, buildings, particles. */
  function render(api, dt, now) {
    propsDraw(api, now);
    if (eHeld && now - lastUse > 200 && api.ME?.alive) { lastUse = now; api.send({ t: "use" }); }
    for (const b of api.S?.bd || []) buildDraw(api, b, now);
    if (api.S?.heli) heliDraw(api, api.S.heli, now);
    if (ghost && api.ME?.alive && !api.ME.down) ghostDraw(api, now);
    for (let i = corpses.length - 1; i >= 0; i--) if (now - corpses[i].t0 > 9000) corpses.splice(i, 1);
    for (const c of corpses) corpseDraw(api, c, now);
    const zl = api.interpZ();
    for (const q of zl) zFigure(api, q, dt, now);
    if (Math.random() < 0.01) { const ids = new Set(zl.map((q) => String(q.id))); for (const m of [za, flash, ph]) for (const id in m) if (!ids.has(id)) delete m[id]; }
    const S = api.S;
    for (const pl of S?.pools || []) {                                   // acid on the ground: flat, flickering blocks
      const fade = Math.min(1, pl[4] / 1.2), r = pl[3];
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9 + pl[0], d = i ? r * 0.55 : 0, x = pl[0] + Math.cos(a) * d, z = pl[2] + Math.sin(a) * d;
        const fl = 0.75 + 0.25 * Math.sin(now / 120 + i);
        api.cube(api.boxM(x, pl[1] + 0.03 + i * 0.002, z, r * (i ? 0.7 : 1.1) * fade, 0.04, r * (i ? 0.6 : 1.0) * fade, a), mulc(ACID, fl * 0.8));
      }
      if (Math.random() < dt * 6) burst([pl[0] + (Math.random() - 0.5) * r, pl[1] + 0.1, pl[2] + (Math.random() - 0.5) * r], 1, ACID, 0.4, 0.05, 0.7, -1, 0.3);
    }
    for (let i = bolts.length - 1; i >= 0; i--) {                     // lightning: jagged pixel lines between the points
      const b = bolts[i];
      if (now > b.until) { bolts.splice(i, 1); continue; }
      for (let j = 0; j + 1 < b.pts.length; j++) {
        const a = b.pts[j], c = b.pts[j + 1], len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]), n = Math.max(2, Math.ceil(len / 0.22));
        for (let t = 0; t <= n; t++) {
          const k = t / n, jit = t && t < n ? 0.18 : 0, rr = () => (Math.random() - 0.5) * jit * 2;
          api.cube(api.boxM(a[0] + (c[0] - a[0]) * k + rr(), a[1] + (c[1] - a[1]) * k + rr(), a[2] + (c[2] - a[2]) * k + rr(), 0.07, 0.07, 0.07), t % 3 ? ZAP[0] : ZAP[1]);
        }
      }
    }
    for (const pr of S?.pr || []) {
      if (pr[0] === "gren") api.cube(api.boxM(pr[1], pr[2], pr[3], 0.14, 0.14, 0.22, now / 60), [0.25, 0.32, 0.2]);
      else if (pr[0] === "plasma") { api.cube(api.boxM(pr[1], pr[2], pr[3], 0.3, 0.3, 0.3, now / 50), PLASMA[2]); api.cube(api.boxM(pr[1], pr[2], pr[3], 0.42, 0.42, 0.42, -now / 70), PLASMA[0]); burst([pr[1], pr[2], pr[3]], 1, PLASMA, 0.5, 0.07, 0.3, 0, 0); }
      else if (pr[0] === "cleaver") api.cube(api.boxM(pr[1], pr[2], pr[3], 0.06, 0.4, 0.34, now / 40), [0.75, 0.77, 0.8]);
      else if (pr[0] === "supply") {
        api.cube(api.boxM(pr[1], pr[2] + 0.35, pr[3], 0.8, 0.7, 0.8), [0.2, 0.42, 0.7]); api.cube(api.boxM(pr[1], pr[2] + 0.35, pr[3], 0.82, 0.12, 0.82), [0.85, 0.85, 0.85]);
        api.cube(api.boxM(pr[1], pr[2] + 3.2, pr[3], 2.6, 0.12, 2.6, now / 2000), [0.9, 0.9, 0.86]); api.cube(api.boxM(pr[1], pr[2] + 3.0, pr[3], 2.0, 0.2, 2.0, now / 2000), [0.8, 0.3, 0.2]);
        for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) api.cube(api.boxM(pr[1] + dx * 0.6, pr[2] + 1.8, pr[3] + dz * 0.6, 0.02, 2.4, 0.02), [0.85, 0.85, 0.85]);
      }
      else if (pr[0] === "rock") api.cube(api.boxM(pr[1], pr[2], pr[3], 0.6, 0.55, 0.6, now / 300), [0.42, 0.38, 0.33]);
      else if (pr[0] === "acid") { api.cube(api.boxM(pr[1], pr[2], pr[3], 0.22, 0.22, 0.22, now / 100), ACID); if (Math.random() < 0.5) burst([pr[1], pr[2], pr[3]], 1, ACID, 0.3, 0.06, 0.4, 3, 0); }
    }
    partsDraw(api, dt);
  }

  /** My shot: a shell flying out to the right and a little screen shake for heavy guns. */
  function onFire(api, w) {
    const spec = api.W[w] || {}, P = api.P;
    if (spec.type === "melee" || spec.type === "nade") return;
    if (spec.type === "cone") {                                          // a tongue of flame, no shell
      const fw = [Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch)], rr = [Math.cos(P.yaw), 0, Math.sin(P.yaw)];
      const o = [P.pos[0] + rr[0] * 0.2 + fw[0] * 0.6, P.eyeY - 0.18 + fw[1] * 0.6, P.pos[2] + rr[2] * 0.2 + fw[2] * 0.6];
      for (let i = 0; i < 4 && parts.length < MAX_PARTS; i++) {
        const sp = 7 + Math.random() * 4, j = () => (Math.random() - 0.5) * 2.2;
        parts.push({ p: [...o], v: [fw[0] * sp + j(), fw[1] * sp + j() + 0.5, fw[2] * sp + j()], c: FIRE[i % 3], s: 0.08, t: 0.5 + Math.random() * 0.25, g: -1.5, grow: 0.5 });
      }
      return;
    }
    const r = [Math.cos(P.yaw), 0, Math.sin(P.yaw)], f = [Math.sin(P.yaw), 0, -Math.cos(P.yaw)];
    const o = [P.pos[0] + r[0] * 0.22 + f[0] * 0.35, P.eyeY - 0.15, P.pos[2] + r[2] * 0.22 + f[2] * 0.35];
    if (parts.length < MAX_PARTS) parts.push({ p: o, v: [r[0] * 2.2 + (Math.random() - 0.5), 2 + Math.random(), r[2] * 2.2 + (Math.random() - 0.5)], c: spec.cat === "shotgun" ? [0.75, 0.15, 0.12] : [0.85, 0.66, 0.25], s: 0.035, t: 1.2, g: 12 });
    api.shake({ shotgun: 0.35, sniper: 0.45, lmg: 0.18, heavy: 0.3 }[spec.cat] || (spec.dmg >= 60 ? 0.25 : 0.06));
    const SK = api.ME?.wsk && api.PVE?.wskins?.[api.ME.wsk];
    if (SK?.fx) {                                                        // the skin's own sparks at the muzzle
      const mz = [o[0] + f[0] * 0.5, o[1] + 0.08, o[2] + f[2] * 0.5];
      const cols = { drip: [[0.6, 0.04, 0.03], [0.85, 0.1, 0.08]], glow: [[0.5, 1, 0.15], [0.3, 0.8, 0.1]], glitch: [[0.2, 1, 1], [1, 0.2, 0.8], [1, 1, 1]], shine: [[1, 0.8, 0.25], [1, 0.95, 0.6]], void: [[0.6, 0.3, 1], [0.2, 0.05, 0.35]] }[SK.fx];
      if (cols) burst(mz, SK.fx === "void" ? 5 : 3, cols, SK.fx === "drip" ? 0.8 : 1.6, 0.035, SK.fx === "void" ? 0.6 : 0.35, SK.fx === "drip" ? 9 : SK.fx === "void" ? -1 : 2, 0.3);
    }
    glows.push({ p: [o[0] + f[0] * 0.4, o[1] + 0.1, o[2] + f[2] * 0.4], r: spec.cat === "energy" ? 6 : 5, c: spec.cat === "energy" ? [0.4, 0.7, 1] : [0.9, 0.65, 0.3], until: performance.now() + 55 });
  }

  /** Keys of survival; true when used here. */
  function key(e, down, api) {
    if (e.code === "KeyE") { eHeld = down; if (down && !e.repeat) { lastUse = 0; } return true; }
    if (!down || e.repeat) return false;
    if (e.code === "KeyV") { const i = ghost ? BUILDS.indexOf(ghost) + 1 : 0; ghost = BUILDS[i] || null; return true; }
    if (e.code === "KeyF") { api.send({ t: "ability" }); return true; }
    if (e.code === "Escape" && ghost) { ghost = null; return true; }
    if (e.code === "KeyR" && ghost) { rotate(); return true; }
    return false;
  }
  /** Turn the building being placed a quarter (R, or the button on a phone). */
  function rotate() { if (!ghost) return false; grot = (grot + 1) % 4; return true; }
  const placing = () => ghost;
  /** A click while placing a building puts it down. */
  function click(api) {
    if (!ghost || !api.ME?.alive || api.ME.down) return false;
    const g = ghostAt(api);
    if (!g.ok) { api.sound("empty"); return true; }
    api.send({ t: "build", k: ghost, p: [g.x, g.z], yaw: g.yaw });
    if ((api.ME.bl?.[ghost] || 0) + 1 >= (api.ME.blim?.[ghost] || 0)) ghost = null;
    return true;
  }
  const cancel = () => { if (!ghost) return false; ghost = null; return true; };

  /** Custom figures for some weapons in my hand; false for the usual box gun. */
  function viewModel(G, wn, ky, kz, now, flashOn) {
    const t = now / 1000;
    if (wn === "guitar") {
      G(0.22, ky - 0.04, -0.42 + kz, 0.2, 0.16, 0.05, [0.7, 0.08, 0.1]); G(0.16, ky - 0.06, -0.42 + kz, 0.1, 0.12, 0.052, [0.85, 0.85, 0.82]);
      G(0.32, ky + 0.04, -0.62 + kz, 0.04, 0.04, 0.34, [0.25, 0.16, 0.1]); G(0.36, ky + 0.06, -0.82 + kz, 0.06, 0.06, 0.08, [0.12, 0.12, 0.12]);
      if (flashOn) G(0.22, ky + 0.02, -0.6 + kz, 0.24, 0.02, 0.02, [0.6, 0.85, 1]);
      return true;
    }
    if (wn === "minigun" || wn === "reaper") {
      const col = wn === "reaper" ? [0.2, 0.16, 0.08] : [0.16, 0.16, 0.17], spin = now - firingSince < 300 ? t * 30 : t * 2;
      G(0.2, ky - 0.04, -0.4 + kz, 0.16, 0.16, 0.3, col);
      for (let i = 0; i < 6; i++) { const a = spin + i * Math.PI / 3; G(0.2 + Math.cos(a) * 0.045, ky - 0.04 + Math.sin(a) * 0.045, -0.78 + kz, 0.025, 0.025, 0.5, wn === "reaper" ? [0.75, 0.6, 0.2] : [0.3, 0.3, 0.32]); }
      if (flashOn) G(0.2, ky - 0.04, -1.04 + kz, 0.14, 0.14, 0.05, [1, 0.85, 0.3]);
      return true;
    }
    if (wn === "flamer") {
      G(0.2, ky, -0.55 + kz, 0.07, 0.08, 0.6, [0.2, 0.2, 0.2]); G(0.26, ky - 0.1, -0.36 + kz, 0.1, 0.18, 0.1, [0.6, 0.15, 0.1]);
      G(0.2, ky, -0.87 + kz, 0.03, 0.03, 0.03, [1, 0.6 + 0.3 * Math.sin(t * 20), 0.2]);
      return true;
    }
    if (wn === "tesla" || wn === "plasma") {
      const glow = wn === "tesla" ? ZAP[0] : PLASMA[1], pulse = 0.6 + 0.4 * Math.sin(t * 8);
      G(0.2, ky, -0.5 + kz, 0.1, 0.11, 0.48, [0.22, 0.23, 0.28]);
      G(0.2, ky + 0.07, -0.5 + kz, 0.04, 0.04, 0.32, mulc(glow, pulse));
      G(0.2, ky, -0.76 + kz, 0.08, 0.08, 0.04, mulc(glow, flashOn ? 1.4 : pulse));
      return true;
    }
    if (wn === "gl") { G(0.2, ky, -0.48 + kz, 0.12, 0.12, 0.44, [0.24, 0.28, 0.2]); G(0.2, ky - 0.03, -0.42 + kz, 0.16, 0.16, 0.14, [0.18, 0.18, 0.18]); return true; }
    return false;
  }
  let firingSince = 0;
  const spinning = (v) => { firingSince = v; };

  /** The boss bar at the top: name, health, phase marks. */
  function hud(c, W2, H2, api) {
    const ME = api.ME, S = api.S, now = performance.now();
    if (ME?.lv) {                                                        // the level and its experience
      const [into, need] = ME.xp || [0, 0];
      c.font = "700 11px system-ui"; c.textAlign = "left"; c.fillStyle = "rgba(0,0,0,.45)"; c.fillRect(12, 12, 112, 18);
      if (need) { c.fillStyle = "rgba(255,176,32,.85)"; c.fillRect(12, 27, 112 * into / need, 3); }
      c.fillStyle = "#fff"; c.fillText(T("pve.lv", { n: ME.lv }), 18, 25);
      const pk = Object.entries(ME.perks || {}).map(([k, n]) => T(`pve.p_${k}`) + " " + "I".repeat(n)).join(" · ");
      if (pk) { c.font = "600 10px system-ui"; c.fillStyle = "rgba(255,255,255,.75)"; c.fillText(pk, 12, 44); }
    }
    if (S?.ev) { c.font = "700 12px system-ui"; c.textAlign = "center"; c.fillStyle = S.ev === "blackout" ? "#8fb7ff" : S.ev === "final" ? "#ff6b5e" : "#ffc65a"; c.fillText(T(`pve.ev_${S.ev}`), W2 / 2, 80); }
    if (S?.hunt) { const q = api.interpZ().find((z) => z.id === S.hunt); const sp = q && api.project([q.x, q.y + 3, q.z]); if (sp) { const dpr = api.dpr(); c.fillStyle = "#ff3b30"; c.beginPath(); c.moveTo(sp[0] / dpr, sp[1] / dpr + 8); c.lineTo(sp[0] / dpr - 7, sp[1] / dpr - 4); c.lineTo(sp[0] / dpr + 7, sp[1] / dpr - 4); c.fill(); } }
    if ((ME?.po || []).length) { c.font = "700 13px system-ui"; c.textAlign = "center"; c.fillStyle = "#ffb020"; c.fillText(T("pve.perk_hint"), W2 / 2, 116); }
    if (ME?.cls) {                                                       // the ability: F, a bar that fills while it cools down
      const cd = ME.cd || 0, full = { assault: 30, tank: 30, medic: 25, engineer: 35 }[ME.cls] || 30, x = W2 - 156, y = H2 - 104;
      c.fillStyle = "rgba(0,0,0,.45)"; c.fillRect(x, y, 140, 18);
      c.fillStyle = CLS_COL[ME.cls]; c.fillRect(x, y, 140 * (1 - cd / full), 18);
      c.font = "600 11px system-ui"; c.textAlign = "center"; c.fillStyle = "#fff";
      c.fillText(`F · ${T(`pve.a_${ME.cls}`)}${cd ? " · " + Math.ceil(cd) : ""}`, x + 70, y + 13);
    }
    for (const b of S?.bd || []) if (b[5] < 1) {                         // health of damaged buildings
      const s = api.project([b[2], b[3] + 1.4, b[4]]); if (!s) continue;
      const dpr = api.dpr(); c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(s[0] / dpr - 18, s[1] / dpr, 36, 4); c.fillStyle = "#8fd1ff"; c.fillRect(s[0] / dpr - 18, s[1] / dpr, 36 * b[5], 4);
    }
    for (const [id, left] of S?.dn || []) {                              // fallen friends: where they are, how long they have
      if (id === ME?.id) continue;
      const q = api.players().find((x) => x.id === id); if (!q) continue;
      const s = api.project([q.x, q.y + 1.0, q.z]); if (!s) continue;
      const dpr = api.dpr(); c.font = "700 12px system-ui"; c.textAlign = "center"; c.fillStyle = "#ff6b5e";
      c.fillText(`${T("pve.help_e")} · ${Math.ceil(left)}`, s[0] / dpr, s[1] / dpr);
    }
    if (ME?.rev) { c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(W2 / 2 - 60, H2 / 2 + 30, 120, 8); c.fillStyle = "#5fd068"; c.fillRect(W2 / 2 - 60, H2 / 2 + 30, 120 * ME.rev, 8); }
    if (ME?.down) {
      const g = c.createRadialGradient(W2 / 2, H2 / 2, Math.min(W2, H2) * 0.2, W2 / 2, H2 / 2, Math.max(W2, H2) * 0.7);
      g.addColorStop(0, "rgba(120,0,0,0)"); g.addColorStop(1, `rgba(150,0,0,${0.55 + 0.1 * Math.sin(now / 300)})`); c.fillStyle = g; c.fillRect(0, 0, W2, H2);
      c.font = "700 18px system-ui"; c.textAlign = "center"; c.fillStyle = "#fff"; c.fillText(T("pve.you_down", { s: Math.ceil(ME.down) }), W2 / 2, H2 / 2 - 40);
    }
    if (ghost && ME?.alive) { c.font = "600 12px system-ui"; c.textAlign = "center"; c.fillStyle = "rgba(255,255,255,.9)"; c.fillText(`${T(`pve.b_${ghost}`)} ${ME.bl?.[ghost] || 0}/${ME.blim?.[ghost] || 0} · $ ${ME.bpr?.[ghost] || 0} · ${T(api.touch ? "pve.build_keys_t" : "pve.build_keys2")}`, W2 / 2, 96); }
    const b = S?.boss;
    if (!b) return;
    const w = Math.min(420, W2 - 40), x = (W2 - w) / 2, y = 62;
    c.fillStyle = "rgba(0,0,0,.55)"; c.fillRect(x - 2, y - 2, w + 4, 12);
    c.fillStyle = ["#e0473c", "#ff7a2f", "#ffc640"][b[3]] || "#e0473c"; c.fillRect(x, y, w * b[2], 8);
    c.fillStyle = "rgba(255,255,255,.55)";
    for (const t of { butcher: [0.6, 0.25], queen: [0.66, 0.33], colossus: [0.6, 0.3] }[b[1]] || []) c.fillRect(x + w * t - 1, y - 2, 2, 12);
    c.font = "700 13px system-ui"; c.textAlign = "center"; c.fillStyle = "rgba(0,0,0,.5)"; c.fillText(T(`pve.boss_${b[1]}`), W2 / 2 + 1, y - 7);
    c.fillStyle = "#fff"; c.fillText(T(`pve.boss_${b[1]}`), W2 / 2, y - 8);
  }

  function onMsg(m, api) {
    if (m.t === "wave" && m.boss) { api.centerText(T("pve.boss_wave", { n: m.n, k: T(`pve.boss_${m.boss}`) }), 3500); api.sound("roar"); return true; }
    if (m.t === "boss_phase") { api.centerText(T("pve.boss_phase", { k: T(`pve.boss_${m.k}`), n: m.ph }), 2200); return true; }
    if (m.t === "boss_down") { api.centerText(T("pve.boss_down", { k: T(`pve.boss_${m.k}`) }), 3500); api.note(T("pve.boss_bonus", { v: m.bonus })); api.sound("win"); return true; }
    if (m.t === "upgraded") { api.note(T("pve.upgraded", { w: T(`pve.w_${m.w}`), r: T(`pve.r_${m.r}`) })); api.sound("head"); return true; }
    if (m.t === "gotw") { api.note(T("pve.got_weapon", { w: T(`pve.w_${m.w}`) }) + (m.s ? " · " + T("bp.in_slot", { n: m.s }) : "")); api.sound("win"); return true; }
    if (m.t === "hit" && m.wk) { api.sound("crit"); return false; }
    if (m.t === "event") {
      if (m.k === "heli_end") { api.note(T("pve.ev_heli_end")); return true; }
      api.centerText(T(`pve.ev_${m.k}`), 2600); if (m.k !== "supply") api.note(T(`pve.evd_${m.k}`)); api.sound(m.k === "supply" || m.k === "heli" ? "head" : "roar");
      return true;
    }
    if (m.t === "victory") { api.centerText(T("pve.victory"), 9000); api.sound("win"); return true; }
    if (m.t === "levelup") {
      api.centerText(T("pve.levelup", { n: m.lv }), 3000); api.sound("win");
      if (m.open?.length) api.note(T("pve.opened") + ": " + m.open.map((u) => u.startsWith("w:") ? T(`pve.w_${u.slice(2)}`) : u.startsWith("c:") ? T(`pve.c_${u.slice(2)}`) : T(`pve.m_${u.slice(2)}`)).join(", "));
      return true;
    }
    if (m.t === "wskin") { api.centerText(T("pve.wskin_new", { k: T(`pve.s_${m.k}`) }), 3500); api.sound("win"); return true; }
    if (m.t === "perks") { api.note(T("pve.perk_hint")); api.sound("head"); return true; }
    if (m.t === "hit" && m.cr) { api.sound("crit"); return false; }
    if (m.t === "downed") { api.note(T("pve.downed", { n: m.n })); api.sound("lose"); return true; }
    if (m.t === "lifted") { api.note(T("pve.lifted", { n: m.n })); api.sound("win"); return true; }
    if (m.t === "s") { if (m.fx?.length) onFx(api, m.fx); return false; }
    if (m.t === "hit" && m.a) { api.sound("clank"); return false; }
    if (m.t === "push") { const P = api.P; P.vel[0] += m.v[0]; P.vel[1] = Math.max(P.vel[1], m.v[1]); P.vel[2] += m.v[2]; P.ground = false; api.shake(0.6); return true; }
    if (m.t === "wave" && m.new?.length) { api.note(T("pve.new_enemy", { k: m.new.map((k) => T(`bp.w_z_${k}`)).join(", ") })); return false; }
    if (m.t === "wave_end" && m.extra?.length) { api.note(m.extra.map((x) => T(`pve.bonus_${x}`)).join(" · ")); return false; }
    if (m.t === "bonus") { api.note(T(`pve.bonus_${m.k}`) + ` +$${m.v}`); api.sound("head"); return true; }
    return false;
  }
  function reset() { parts.length = 0; corpses.length = 0; ghost = null; eHeld = false; grot = 0; vMap = null; for (const k in za) delete za[k]; }

  Y.apps.bp_pve = { shop, shopTab, onMsg, render, onFire, reset, viewModel, hud, spinning, rarOf, key, click, cancel, rotate, placing, env, RAR, ZS };
})();
