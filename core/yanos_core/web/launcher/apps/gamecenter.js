// Game Center (free): your player card with a level (nickname and avatar — the only thing other players see), the games
// you played last, every game you have (also those made by other developers) with records and time, achievements by game
// (every game earns some from play time, so a ZIP game or one with its own server has them too), who is playing now,
// the latest records and the leaderboards.
// Routes: #/a/gamecenter · #/a/gamecenter/top/<game>
(function () {
  const Y = window.Yan, K = Y.ui, { T, esc } = Y;
  const BOARDS = { spider: [["s1", "spider.s1"], ["s2", "spider.s2"], ["s4", "spider.s4"]], match3: [["stars", "match3.stars"]], jani: [["main", "jani.top"]],
    blockpost: [["kills", "bp.top"], ["survival", "bp.top_pve"], ["wins", "games.wins"]] };
  const ago = (ts) => {
    const s = Math.max(60, Date.now() / 1000 - ts), rtf = new Intl.RelativeTimeFormat(Y.state.me.lang, { numeric: "auto" });
    return s < 3600 ? rtf.format(-Math.round(s / 60), "minute") : s < 86400 ? rtf.format(-Math.round(s / 3600), "hour") : rtf.format(-Math.round(s / 86400), "day");
  };

  // every game has its own colour: achievements, icons and rows of that game wear it
  const HUE = { spider: "#1f9d6e", match3: "#d6409f", jani: "#8e4ee0", blockpost: "#e5484d", shadow: "#5856d6", realms: "#d98200" };
  const hue = (g) => HUE[g] || `hsl(${[...String(g)].reduce((s, ch) => s + ch.charCodeAt(0) * 7, 0) % 360} 62% 52%)`;
  const appOf = (id) => (Y.state.apps || []).find((a) => a.id === id);
  const gameIcon = (id) => (appOf(id) ? window.YanIcons.appIcon(appOf(id)) : `<div class="avatar ficon">${K.icon("t_" + id)}</div>`);
  const gameTitle = (id) => (appOf(id) ? Y.appTitle(id) : T(`app.${id}.title`));
  const achT = (a, part) => (a.kind ? T(`ach.gen_${a.kind}.${part}`, { game: gameTitle(a.game) }) : T(`ach.${a.id}.${part}`));
  const mins = (s) => (s >= 3600 ? T("games.hours", { n: Math.round(s / 360) / 10 }) : T("games.minutes", { n: Math.max(1, Math.round(s / 60)) }));
  // the player level: every achievement point counts, each level needs a little more
  const levelOf = (pts) => { let lv = 1, need = 40, left = pts; while (left >= need) { left -= need; lv++; need = Math.round(need * 1.25); } return { lv, left, need }; };

  async function render(root, ctx) {
    const [sub, arg] = ctx.args;
    const player = await Y.gamePlayer(true);
    if (sub === "top" && arg) return board(root, ctx, arg);
    if (sub === "rating") return rating(root, ctx);
    const [c, ach] = await Promise.all([Y.api("/api/games/center"), Y.api("/api/games/achievements").catch(() => ({ list: [], points: 0 }))]);
    const time = c.time || {};
    const builtin = Object.fromEntries(c.games.map((g) => [g.id, g]));
    // my library: the built-in games I can open plus every other game I have (made by other developers too)
    const lib = [...c.games.filter((g) => g.available).map((g) => g.id),
      ...(Y.state.apps || []).filter((a) => (a.category || "") === "games" && !builtin[a.id] && a.id !== "gamecenter").map((a) => a.id)];
    const recent = lib.filter((id) => time[id]).sort((a, b) => (time[b].last || "").localeCompare(time[a].last || "") || time[b].seconds - time[a].seconds).slice(0, 8);
    const L = levelOf(ach.points), got = ach.list.filter((a) => a.got).length;
    const groups = [...new Set(ach.list.map((a) => a.game || ""))].filter((g) => !g || lib.includes(g) || ach.list.some((a) => a.game === g && a.got))
      .map((g) => [g, ach.list.filter((a) => (a.game || "") === g)]);
    const achCard = (a) => `<div class="gc-a ${a.got ? "got" : ""}" style="--g:${hue(a.game || "x")}" title="${esc(achT(a, "d"))}"><div class="gc-ai">${K.icon(a.got ? "star" : "lock")}</div>
      <b>${esc(achT(a, "t"))}</b><small>${esc(achT(a, "d"))}</small><i>${a.points}</i></div>`;
    const stat = (id) => {
      const g = builtin[id], t = time[id], out = [];
      if (g?.mine.length) out.push(T("games.best", { n: Math.max(...g.mine.map((m) => m.best)) }));
      if (g?.mine.some((m) => m.level)) out.push(T("games.level", { n: Math.max(...g.mine.map((m) => m.level)) }));
      if (t) out.push(mins(t.seconds)); else if (!g?.mine.length) out.push(T("games.not_played"));
      if (g?.now) out.push(T("games.now_n", { n: g.now }));
      return out.join(" · ");
    };
    const locked = c.games.filter((g) => !g.available);
    root.innerHTML = `<div class="page">${Y.bar(ctx.title)}
      <div class="gc-card"><div class="gc-big">${Y.gameAv(player?.avatar, 64)}<span class="gc-lv">${L.lv}</span></div><div class="gc-who"><b>${esc(player?.nick || T("games.no_nick"))}</b>
        <span>${esc(T("games.points", { n: ach.points, k: got, all: ach.list.length }))}</span>
        <div class="gc-xp" title="${esc(T("games.next_level", { n: L.need - L.left }))}"><i style="width:${Math.round(100 * L.left / L.need)}%"></i></div></div>
        <button class="btn flat" data-nick>${esc(T("games.change"))}</button></div>
      <div class="gc-intro">${esc(T("games.intro"))}</div>
      ${recent.length ? `<div class="section">${K.sectionHead(T("games.continue"))}<div class="gc-shelf">${recent.map((id) => `<button class="gc-tile" style="--g:${hue(id)}" data-open="${esc(id)}">
        ${gameIcon(id)}<b>${esc(gameTitle(id))}</b><small>${esc(mins(time[id].seconds))}</small></button>`).join("")}</div></div>` : ""}
      <div class="section">${K.sectionHead(T("games.my_games"), `<button class="mini-btn" data-rating>${esc(T("games.rating"))}</button>`)}
        ${lib.map((id) => `<div class="row tappable with-avatar gc-game" style="--g:${hue(id)}" data-open="${esc(id)}">${gameIcon(id)}
          <div class="body"><div class="name">${esc(gameTitle(id))}</div><div class="sub">${esc(stat(id))}</div></div>
          ${builtin[id] ? `<button class="mini-btn" data-top="${esc(id)}">${esc(T("games.top"))}</button>` : ""}</div>`).join("") || `<div class="empty">${esc(T("games.no_games"))}</div>`}
        ${locked.length ? `<div class="gc-more">${locked.map((g) => `<button class="gc-mini" style="--g:${hue(g.id)}" data-open="${g.id}">${K.icon("t_" + g.id)}<span>${esc(gameTitle(g.id))}</span></button>`).join("")}</div>
          <div class="section-footer">${esc(T("games.more_store"))}</div>` : ""}</div>
      <div class="section">${K.sectionHead(T("games.achievements"))}
        ${groups.map(([g, list]) => `<details class="gc-group" style="--g:${hue(g || "x")}" ${list.some((a) => a.got) ? "open" : ""}><summary>${g ? gameIcon(g) : `<div class="avatar ficon">${K.icon("star")}</div>`}
          <b>${esc(g ? gameTitle(g) : T("games.all_games"))}</b><span>${list.filter((a) => a.got).length} / ${list.length}</span></summary>
          <div class="gc-ach">${list.map(achCard).join("")}</div></details>`).join("")}
        <div class="section-footer">${esc(T("games.ach_hint"))}</div></div>
      ${c.playing.length ? `<div class="section">${K.sectionHead(T("games.playing_now"))}<div class="gc-now">${c.playing.map((p) => `<div class="gc-chip"><span>${Y.gameAv(p.avatar, 22)}</span><b>${esc(p.nick)}</b><small>${esc(gameTitle(p.game))}</small></div>`).join("")}</div></div>` : ""}
      <div class="section">${K.sectionHead(T("games.feed"))}
        ${c.feed.map((f) => `<div class="row"><div class="gc-av">${Y.gameAv(f.avatar, 32)}</div><div class="body"><div class="name">${esc(f.nick)}</div>
          <div class="sub">${esc(f.kind === "ach" ? T("games.f_ach", { name: String(f.board).startsWith("g:") ? achT({ kind: String(f.board).split(":").pop(), game: f.game }, "t") : T(`ach.${f.board}.t`) }) : T(f.kind === "record" ? "games.f_record" : "games.f_level", { game: gameTitle(f.game), n: f.value }))} · ${esc(ago(f.ts))}</div></div></div>`).join("")
          || `<div class="empty">${esc(T("games.feed_empty"))}</div>`}</div>
      <div class="section-footer">${esc(T("games.privacy"))}</div></div>`;
    root.onclick = async (e) => {
      if (e.target.closest("[data-nick]")) { if (await Y.editNick()) Y.refresh(); return; }
      if (e.target.closest("[data-rating]")) return Y.go("#/a/gamecenter/rating");
      const t = e.target.closest("[data-top]");
      if (t) return Y.go(`#/a/gamecenter/top/${t.dataset.top}`);
      const o = e.target.closest("[data-open]");
      if (o) {
        const id = o.dataset.open, g = builtin[id];
        return g && !g.available ? Y.go(`#/store/${id}`) : Y.go(`#/a/${encodeURIComponent(id)}`);
      }
    };
  }

  async function board(root, ctx, game) {
    const boards = BOARDS[game] || [["main", "games.top"]];
    let cur = boards[0][0];
    const draw = async () => {
      const top = await Y.gameTop(game, cur);
      root.querySelector("[data-list]").innerHTML = top.length ? top.map((p, n) => `<div class="row ${p.me ? "me-row" : ""}"><div class="gc-rank ${n < 3 ? "m" + n : ""}">${n + 1}</div>
        <div class="gc-av">${Y.gameAv(p.avatar, 32)}</div><div class="body"><div class="name">${esc(p.nick)}</div>${p.level ? `<div class="sub">${esc(T("games.level", { n: p.level }))}</div>` : ""}</div>
        <div class="value"><b>${esc(String(p.score))}</b></div></div>`).join("") : `<div class="empty">${esc(T("spider.no_top"))}</div>`;
    };
    root.innerHTML = `<div class="page">${Y.bar(T(`app.${game}.title`), { back: true, subtitle: T("games.top") })}
      ${boards.length > 1 ? `<div class="chips">${K.segmented("board", boards.map(([k, l]) => [k, T(l)]), cur)}</div>` : ""}
      <div class="section" data-list><div class="empty">${esc(T("common.loading"))}</div></div></div>`;
    await draw();
    root.onclick = (e) => {
      const s = e.target.closest("[data-seg=board]");
      if (s) { cur = s.dataset.val; root.querySelectorAll("[data-seg=board]").forEach((b) => b.classList.toggle("on", b === s)); draw(); }
    };
  }
  async function rating(root, ctx) {
    const r = await Y.api("/api/games/rating");
    root.innerHTML = `<div class="page">${Y.bar(T("games.rating"), { back: true, subtitle: r.my_rank ? T("games.my_rank", { n: r.my_rank }) : "" })}
      <div class="section">${r.top.map((p, n) => `<div class="row ${p.me ? "me-row" : ""}"><div class="gc-rank ${n < 3 ? "m" + n : ""}">${n + 1}</div><div class="gc-av">${Y.gameAv(p.avatar, 32)}</div>
        <div class="body"><div class="name">${esc(p.nick)}</div><div class="sub">${esc(T("games.r_sub", { n: p.n, p: p.plays }))}</div></div><div class="value"><b>${p.score}</b></div></div>`).join("") || `<div class="empty">${esc(T("spider.no_top"))}</div>`}</div>
      <div class="section-footer">${esc(T("games.rating_hint"))}</div></div>`;
  }
  Y.apps.gamecenter = { render };
})();
