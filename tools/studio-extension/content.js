// In the Gemini / ChatGPT tab: carry out jobs the background hands over, and offer "→ YanOS" on every big picture.
(function () {
  const S = window.YanStudioProviders, site = S.siteOf(location.host);
  let port = null;
  function connect() {
    port = chrome.runtime.connect({ name: `site:${site}` });
    port.onMessage.addListener(async (m) => {
      if (m.type !== "run") return;
      const beat = setInterval(() => port && port.postMessage({ type: "beat", id: m.job.id }), 10000);   // keeps the background awake
      try {
        const r = await S.run(site, m.job, (stage) => port.postMessage({ type: "stage", id: m.job.id, stage }));
        port.postMessage({ type: "result", id: m.job.id, ...r });
      } catch (e) {
        port.postMessage({ type: "result", id: m.job.id, images: [], error: String(e && e.message || e) });
      } finally { clearInterval(beat); }
    });
    port.onDisconnect.addListener(() => { port = null; setTimeout(connect, 1000); });   // the background slept: say hello again
  }
  connect();

  // ---- "→ YanOS" on hover: one floating button that follows the picture under the mouse ----
  const btn = document.createElement("button");
  btn.textContent = "→ YanOS";
  btn.style.cssText = "position:fixed;z-index:2147483647;display:none;padding:6px 12px;border:0;border-radius:999px;background:#ff6a13;color:#fff;font:600 13px system-ui;box-shadow:0 2px 10px #0004;cursor:pointer";
  document.documentElement.appendChild(btn);
  let target = null, hideT = 0;
  document.addEventListener("mouseover", (e) => {
    const img = e.target.closest && e.target.closest("img");
    if (img && S.pictures(site).includes(img)) {
      target = img; clearTimeout(hideT);
      const r = img.getBoundingClientRect();
      btn.style.left = `${Math.max(4, r.right - 110)}px`; btn.style.top = `${Math.max(4, r.top + 8)}px`; btn.style.display = "block";
    } else if (e.target !== btn) { hideT = setTimeout(() => { btn.style.display = "none"; }, 600); }
  }, true);
  btn.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!target) return;
    btn.textContent = "…";
    const pic = await S.grab(target);
    chrome.runtime.sendMessage({ type: "send", site, pic, prompt: lastPrompt() }, (r) => {
      btn.textContent = r && r.ok ? "✓ YanOS" : (r && r.error === "no_project" ? "Выберите проект ↗" : "✕ YanOS");
      setTimeout(() => { btn.textContent = "→ YanOS"; }, 2500);
    });
  });
  function lastPrompt() {
    const q = document.querySelectorAll(site === "chatgpt" ? '[data-message-author-role="user"]' : "user-query, .user-query-container");
    return q.length ? (q[q.length - 1].innerText || "").trim().slice(0, 1500) : "";
  }
})();
