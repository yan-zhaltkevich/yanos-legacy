// YanOS music player: lives in the shell, so music keeps playing across apps (and over games).
// Mini player above the bottom bar ("–" folds it into a chip in the top bar, "×" turns music off); full-screen player
// with the cover, seek, shuffle/repeat, volume (where the phone allows it) and the queue as a sheet.
// Reliability: the server keeps a local copy of each track (fast start, proper seeking); the next track is warmed
// up in advance; a track that fails to load is retried once and then skipped.
(function () {
  const { esc, haptic, snackbar } = window.YanUI;
  const audio = new Audio();
  audio.preload = "auto";
  let queue = [], index = -1, shuffle = false, repeat = "off", folded = false, drawnId = null, fullId = null, retried = null;
  const listeners = new Set();
  const T = (k, v) => (window.Yan ? window.Yan.T(k, v) : k);
  const root = document.documentElement;

  const title = (f) => f?.meta?.title || (f?.name || "").replace(/\.[a-z0-9]+$/i, "");
  const artist = (f) => f?.meta?.performer || "";
  const mmss = (s) => isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00";
  const hue = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
  const art = (f) => f.meta?.thumb ? `<img src="/api/files/${f.id}/cover" alt="" loading="lazy">`
    : `<div class="art-gen" style="--h:${hue(f.id)}"><svg viewBox="0 0 24 24" fill="#fff" fill-opacity=".94"><path d="M8.4 6.4 19.4 3.6v2.9L8.4 9.3z"/><rect x="8.1" y="7" width="2" height="10.6" rx="1"/><rect x="17.4" y="4.6" width="2" height="10.6" rx="1"/><ellipse cx="6.9" cy="17.6" rx="3" ry="2.3" transform="rotate(-18 6.9 17.6)"/><ellipse cx="16.2" cy="15.2" rx="3" ry="2.3" transform="rotate(-18 16.2 15.2)"/></svg></div>`;

  // iOS ignores audio.volume (hardware buttons only) — then the slider is not shown.
  const volumeWorks = (() => { try { audio.volume = 0.5; const ok = audio.volume === 0.5; audio.volume = 1; return ok; } catch (e) { return false; } })();
  try { const v = Number(localStorage.getItem("yanos-volume")); if (volumeWorks && v > 0 && v <= 1) audio.volume = v; } catch (e) {}

  const mini = document.createElement("div"); mini.id = "miniplayer";
  const full = document.createElement("div"); full.id = "fullplayer";
  document.body.append(mini, full);

  const cur = () => queue[index];
  function emit() { listeners.forEach((fn) => fn()); syncMini(); syncFull(); document.documentElement.classList.toggle("playing", !audio.paused); }
  const setLoading = (on) => { mini.classList.toggle("loading", on); full.classList.toggle("loading", on); };

  // ---- media session: lock screen / headphones / volume keys treat this as music ----
  const ms = "mediaSession" in navigator ? navigator.mediaSession : null;
  function mediaMeta(f) {
    if (!ms) return;
    try {
      ms.metadata = new MediaMetadata({ title: title(f), artist: artist(f), album: "YanOS",
        artwork: f.meta?.thumb ? [{ src: `${location.origin}/api/files/${f.id}/cover`, sizes: "320x320", type: "image/jpeg" }] : [] });
    } catch (e) {}
  }
  function mediaState() {
    if (!ms) return;
    try {
      ms.playbackState = !cur() ? "none" : audio.paused ? "paused" : "playing";
      if (audio.duration && isFinite(audio.duration)) ms.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 });
    } catch (e) {}
  }
  if (ms) {
    const on = (a, fn) => { try { ms.setActionHandler(a, fn); } catch (e) {} };
    on("play", () => audio.play()); on("pause", () => audio.pause());
    on("nexttrack", () => next(false)); on("previoustrack", () => prev());
    on("seekto", (d) => { audio.currentTime = d.seekTime; });
    on("stop", () => stop());
  }

  /** Ask the server to make its local copy of the next track now, so it starts instantly. */
  function warm(i) {
    const f = queue[(i + queue.length) % queue.length];
    if (f) fetch(`/api/files/${f.id}/content`, { headers: { range: "bytes=0-1" }, credentials: "same-origin" }).catch(() => {});
  }
  function play(i) {
    if (!queue.length) return;
    index = (i + queue.length) % queue.length;
    const f = cur();
    setLoading(true);
    audio.src = `/api/files/${f.id}/content`;
    audio.play().catch(() => {});
    mediaMeta(f);
    emit();
    if (queue.length > 1) setTimeout(() => warm(index + 1), 4000);
  }
  function next(auto) {
    if (!queue.length) return;
    if (auto && repeat === "one") return play(index);
    if (shuffle && queue.length > 1) { let j; do { j = Math.floor(Math.random() * queue.length); } while (j === index); return play(j); }
    if (auto && repeat === "off" && index === queue.length - 1) { audio.pause(); emit(); return; }
    play(index + 1);
  }
  const prev = () => (audio.currentTime > 4 ? (audio.currentTime = 0) : play(index - 1));
  const toggle = () => { if (!cur()) return; audio.paused ? audio.play().catch(() => {}) : audio.pause(); };
  function stop() { audio.pause(); audio.removeAttribute("src"); audio.load(); queue = []; index = -1; folded = false; setLoading(false); closeFull(); emit(); }

  audio.addEventListener("ended", () => next(true));
  audio.addEventListener("play", emit);
  audio.addEventListener("pause", emit);
  audio.addEventListener("waiting", () => setLoading(true));
  audio.addEventListener("playing", () => { setLoading(false); retried = null; });
  audio.addEventListener("canplay", () => setLoading(false));
  audio.addEventListener("loadedmetadata", () => { mediaState(); syncFull(); });
  audio.addEventListener("error", () => {
    const f = cur(); if (!f) return;
    setLoading(false);
    if (retried !== f.id) { retried = f.id; setTimeout(() => { if (cur()?.id === f.id) play(index); }, 1200); return; }   // one retry
    snackbar(T("player.failed", { name: title(f) }), 3500);
    if (queue.length > 1) next(false); else emit();
  });
  audio.addEventListener("timeupdate", () => {
    const pct = audio.duration ? (100 * audio.currentTime / audio.duration) : 0;
    mini.querySelector(".mp-progress i")?.style.setProperty("width", pct + "%");
    const seek = full.querySelector("[data-seek]");
    if (seek && !seek.matches(":active")) { seek.max = Math.round(audio.duration || 0); seek.value = Math.round(audio.currentTime); seek.style.setProperty("--p", pct + "%"); }
    const t = full.querySelector("[data-t]"); if (t) t.textContent = mmss(audio.currentTime);
    const d = full.querySelector("[data-d]"); if (d) d.textContent = mmss(audio.duration);
  });

  const ic = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const P = { play: "M8 5v14l11-7z", pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z", next: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z",
              prev: "M6 6h2v12H6zm3.5 6l8.5 6V6z", down: "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z",
              fold: "M19 13H5v-2h14v2z", close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
              shuffle: "M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z",
              repeat: "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z",
              queue: "M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z",
              vol: "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" };

  // ---- mini player: built once per track, only the play icon / progress change afterwards (no flicker) ----
  function syncMini() {
    const f = cur();
    root.classList.toggle("has-player", !!f && !folded);
    root.classList.toggle("player-folded", !!f && folded);
    root.classList.toggle("music-playing", !!f && !audio.paused);
    mini.classList.toggle("show", !!f && !folded);
    if (!f) { mini.innerHTML = ""; drawnId = null; mediaState(); return; }
    if (drawnId !== f.id) {
      drawnId = f.id;
      mini.innerHTML = `<div class="mp-art" data-open>${art(f)}</div>
        <div class="mp-body" data-open><div class="mp-title">${esc(title(f))}</div><div class="mp-artist">${esc(artist(f) || T("app.music.title"))}</div></div>
        <button class="icon-btn" data-a="toggle"></button>
        <button class="icon-btn" data-a="next">${ic(P.next)}</button>
        <button class="icon-btn" data-a="fold" aria-label="${esc(T("player.hide"))}">${ic(P.fold)}</button>
        <button class="icon-btn" data-a="stop" aria-label="${esc(T("player.stop"))}">${ic(P.close)}</button>
        <div class="mp-progress"><i></i></div>`;
    }
    const tb = mini.querySelector('[data-a="toggle"]');
    const want = audio.paused ? "play" : "pause";
    if (tb.dataset.icon !== want) { tb.dataset.icon = want; tb.innerHTML = ic(P[want]); }
    mediaState();
  }

  // ---- full player ----
  function buildFull(f) {
    fullId = f.id;
    full.style.setProperty("--h", hue(f.id));
    full.innerHTML = `<div class="fp-bg">${f.meta?.thumb ? `<img src="/api/files/${f.id}/cover" alt="">` : ""}</div>
      <div class="fp-inner">
        <div class="fp-top"><button class="icon-btn" data-a="close-full" aria-label="${esc(T("common.back"))}">${ic(P.down)}</button>
          <span>${esc(T("player.now"))}</span>
          <span><button class="icon-btn" data-a="queue" aria-label="${esc(T("player.queue"))}">${ic(P.queue)}</button>
          <button class="icon-btn" data-a="stop" aria-label="${esc(T("player.stop"))}">${ic(P.close)}</button></span></div>
        <div class="fp-cover"><div>${art(f)}</div></div>
        <div class="fp-meta"><div class="fp-names"><div class="fp-title">${esc(title(f))}</div><div class="fp-artist">${esc(artist(f) || T("app.music.title"))}</div></div><span class="fp-loading"></span></div>
        <input type="range" class="fp-seek" min="0" max="${Math.round(audio.duration || f.meta?.duration || 0)}" value="${Math.round(audio.currentTime)}" data-seek>
        <div class="fp-times"><span data-t>${mmss(audio.currentTime)}</span><span data-d>${mmss(audio.duration || f.meta?.duration)}</span></div>
        <div class="fp-controls">
          <button class="icon-btn" data-a="shuffle" aria-label="shuffle">${ic(P.shuffle)}</button>
          <button class="icon-btn big" data-a="prev" aria-label="previous">${ic(P.prev)}</button>
          <button class="fp-play" data-a="toggle"></button>
          <button class="icon-btn big" data-a="next" aria-label="next">${ic(P.next)}</button>
          <button class="icon-btn" data-a="repeat" aria-label="repeat">${ic(P.repeat)}<b></b></button>
        </div>
        ${volumeWorks ? `<div class="fp-vol">${ic(P.vol)}<input type="range" min="0" max="100" value="${Math.round(audio.volume * 100)}" data-vol style="--p:${Math.round(audio.volume * 100)}%"></div>` : ""}
      </div>
      <div class="fp-sheet"><div class="fp-sheet-head"><div class="fp-qh"></div><button class="icon-btn" data-a="queue" aria-label="close">${ic(P.close)}</button></div><div class="fp-qlist"></div></div>`;
    full.querySelector("[data-seek]").oninput = (e) => { audio.currentTime = Number(e.target.value); };
    const vol = full.querySelector("[data-vol]");
    if (vol) vol.oninput = (e) => { audio.volume = Number(e.target.value) / 100; e.target.style.setProperty("--p", e.target.value + "%"); try { localStorage.setItem("yanos-volume", String(audio.volume)); } catch (er) {} };
  }
  function syncFull() {
    if (!full.classList.contains("open")) return;
    const f = cur();
    if (!f) { closeFull(); return; }
    if (fullId !== f.id) buildFull(f);
    full.classList.toggle("paused", audio.paused);
    const pb = full.querySelector(".fp-play"), want = audio.paused ? "play" : "pause";
    if (pb.dataset.icon !== want) { pb.dataset.icon = want; pb.innerHTML = ic(P[want]); }
    full.querySelector('[data-a="shuffle"]').classList.toggle("on", shuffle);
    const rb = full.querySelector('[data-a="repeat"]');
    rb.classList.toggle("on", repeat !== "off"); rb.querySelector("b").textContent = repeat === "one" ? "1" : "";
    full.querySelector(".fp-qh").textContent = `${T("player.queue")} · ${index + 1}/${queue.length}`;
    full.querySelector(".fp-qlist").innerHTML = queue.map((q, i) => `<div class="fp-q ${i === index ? "on" : ""}" data-q="${i}">
      <span>${i === index && !audio.paused ? '<i class="eqm"><b></b><b></b><b></b></i>' : i + 1}</span><div>${esc(title(q))}<small>${esc(artist(q))}</small></div></div>`).join("");
  }
  function openFull() {
    if (!cur()) return;
    full.classList.add("open"); root.classList.add("fp-open");
    fullId = null; syncFull();
  }
  function closeFull() { full.classList.remove("open", "q-open"); root.classList.remove("fp-open"); }

  function onClick(e) {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a) {
      haptic("light");
      if (a === "toggle") toggle();
      if (a === "next") next(false);
      if (a === "prev") prev();
      if (a === "fold") { folded = true; emit(); }
      if (a === "close-full") closeFull();
      if (a === "stop") stop();
      if (a === "queue") full.classList.toggle("q-open");
      if (a === "shuffle") { shuffle = !shuffle; emit(); }
      if (a === "repeat") { repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off"; emit(); }
      return;
    }
    const q = e.target.closest("[data-q]");
    if (q) return play(Number(q.dataset.q));
    if (e.target.closest("[data-open]")) openFull();
    if (full.classList.contains("q-open") && !e.target.closest(".fp-sheet")) full.classList.remove("q-open");
  }
  mini.addEventListener("click", onClick);
  full.addEventListener("click", onClick);
  full.addEventListener("touchmove", (e) => { if (!e.target.closest(".fp-qlist, input")) e.preventDefault(); }, { passive: false });
  // swipe the full player down to close it
  let sy = null;
  full.addEventListener("touchstart", (e) => { sy = e.target.closest(".fp-qlist, input, .fp-sheet") ? null : e.touches[0].clientY; }, { passive: true });
  full.addEventListener("touchend", (e) => { if (sy != null && e.changedTouches[0].clientY - sy > 90) closeFull(); sy = null; });
  // the equalizer chip in the top bar (see Yan.bar) unfolds the mini player
  document.addEventListener("click", (e) => { if (e.target.closest("[data-np]")) { folded = false; haptic("light"); emit(); } });

  window.YanPlayer = {
    setQueue(list, i) { queue = list.slice(); folded = false; play(i); },
    play, toggle, next: () => next(false), prev, stop, openFull,
    current: cur, get playing() { return !audio.paused; },
    get queueIds() { return queue.map((f) => f.id); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    title, artist, art,
  };
})();
