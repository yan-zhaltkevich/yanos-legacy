// How to work each site: where the prompt goes, how to send it, how to tell it is still working, and where the
// answer's pictures are. Sites change their pages; when one breaks, fix the selectors here (each list is tried in order).
// Shared by content.js (in the site's tab); also usable on its own for tests (window.YanStudioProviders).
(function () {
  const P = {
    gemini: {
      home: "https://gemini.google.com/app",
      input: ['rich-textarea div.ql-editor[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]', "rich-textarea [contenteditable]", "textarea"],
      send: ["button.send-button", 'button[aria-label*="Send" i]', 'button[aria-label*="Отправ" i]', 'button[aria-label*="Wyślij" i]', 'button[aria-label*="Надіс" i]'],
      busy: ['button[aria-label*="Stop" i]', 'button[aria-label*="Останов" i]', 'button[aria-label*="Zatrzymaj" i]', "button.send-button.stop"],
      answers: ["model-response", ".model-response-text", "message-content"],
    },
    chatgpt: {
      home: "https://chatgpt.com/",
      input: ["#prompt-textarea", 'div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"][role="textbox"]', "textarea"],
      send: ['button[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Отправ" i]'],
      busy: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop" i]'],
      answers: ['[data-message-author-role="assistant"]'],
    },
  };
  const first = (sels, root = document) => { for (const s of sels) { const el = root.querySelector(s); if (el) return el; } return null; };
  const all = (sels, root = document) => { for (const s of sels) { const els = root.querySelectorAll(s); if (els.length) return [...els]; } return []; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const siteOf = (host) => (host.includes("chatgpt") ? "chatgpt" : "gemini");

  /** Big pictures in the answers (not avatars, icons or the person's own uploads); counted even before they load. */
  function pictures(site) {
    const roots = all(P[site].answers);
    const imgs = (roots.length ? roots : [document]).flatMap((r) => [...r.querySelectorAll("img")]);
    return imgs.filter((i) => {
      if (!i.src || i.src.startsWith("data:image/svg")) return false;
      if (i.loading === "lazy") i.loading = "eager";        // a lazy picture may never load in a window that is not in front
      const r = i.getBoundingClientRect();
      return (i.naturalWidth >= 200 && i.naturalHeight >= 200) || (r.width >= 150 && r.height >= 150);
    });
  }
  const loaded = (img, ms = 15000) => (img.complete && img.naturalWidth ? Promise.resolve(true) : new Promise((res) => {
    const t = setTimeout(() => res(false), ms);
    img.addEventListener("load", () => { clearTimeout(t); res(true); }, { once: true });
    img.addEventListener("error", () => { clearTimeout(t); res(false); }, { once: true });
  }));
  /** What the page looked like, for the job's log when no picture came. */
  function diag(site, extra) {
    const imgs = all(P[site].answers).flatMap((r) => [...r.querySelectorAll("img")]);
    return `[${document.visibilityState}; answers ${all(P[site].answers).length}; imgs ${imgs.map((i) => `${i.naturalWidth}x${i.naturalHeight}/${Math.round(i.getBoundingClientRect().width)}`).join(",") || "0"}; ${extra}]`;
  }

  /** Put the text into the site's input as if typed (contenteditable editors listen for input events). */
  async function type(site, text) {
    const el = first(P[site].input);
    if (!el) throw new Error("input_not_found");
    el.focus();
    if (el.tagName === "TEXTAREA") {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      set.call(el, text); el.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("selectAll", false);
      document.execCommand("insertText", false, text);
      if (!el.textContent.trim()) { el.textContent = text; el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text })); }
    }
    await sleep(400);
    return el;
  }

  async function send(site, el) {
    for (let i = 0; i < 20; i++) {                       // the button wakes up a moment after the text is in
      const b = first(P[site].send);
      if (b && !b.disabled && b.getAttribute("aria-disabled") !== "true") { b.click(); return; }
      await sleep(250);
    }
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
  }

  /** Bytes of a picture: through the page (blob:, same site, open CORS), else the extension's background fetches the address. */
  async function grab(img) {
    await loaded(img);
    const src = img.currentSrc || img.src;
    try {
      const r = await fetch(src, { credentials: "include" });
      if (r.ok) { const b = await r.blob(); if (b.size > 2000) return { dataUrl: await toDataUrl(b), mime: b.type || "image/png" }; }
    } catch (e) { /* cross-origin without CORS: try the canvas, then the background */ }
    try {
      if (img.complete && img.naturalWidth) {
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        return { dataUrl: c.toDataURL("image/png"), mime: "image/png" };
      }
    } catch (e) { /* tainted */ }
    return { url: src };
  }
  const toDataUrl = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });

  /** One job on this page: type, send, wait for new pictures to settle, hand them back. */
  async function run(site, job, progress = () => {}) {
    const before = new Set(pictures(site).map((i) => i.currentSrc || i.src));
    const asks = /\b(image|picture|draw|illustration|sprite|icon|texture|render)\b/i.test(job.prompt.slice(0, 80)) || job.kind === "text";
    const text = asks || job.kind === "text" ? job.prompt : `Generate an image: ${job.prompt}`;
    const el = await type(site, text);
    await send(site, el);
    progress("sent");
    const t0 = Date.now(), limit = (job.timeout || 240) * 1000;
    let lastKey = "", stableSince = 0, sawBusy = false, idleSince = 0;
    while (Date.now() - t0 < limit) {
      await sleep(1000);
      const busy = !!first(P[site].busy);
      sawBusy = sawBusy || busy;
      const fresh = pictures(site).filter((i) => !before.has(i.currentSrc || i.src));
      const key = fresh.map((i) => `${i.currentSrc || i.src}|${i.naturalWidth}`).join(",");
      if (key !== lastKey) { lastKey = key; stableSince = Date.now(); }
      if (!busy && !idleSince) idleSince = Date.now();
      if (busy) idleSince = 0;
      if (job.kind === "text" && sawBusy && !busy && Date.now() - idleSince > 2000) break;
      if (fresh.length && !busy && Date.now() - stableSince > (site === "chatgpt" ? 5000 : 2500)) {
        progress("got");
        const out = [];
        for (const img of fresh.slice(0, job.max || 4)) out.push(await grab(img));
        return { images: out, text: lastAnswer(site) };
      }
      if (!fresh.length && !busy && (sawBusy ? Date.now() - idleSince > 40000 : Date.now() - t0 > 60000)) break;   // answered without a picture
      if (Date.now() - t0 > 15000 && Date.now() % 10000 < 1000) progress("waiting");
    }
    const answer = lastAnswer(site);
    if (job.kind === "text" && answer) return { images: [], text: answer };
    return { images: [], text: `${answer} ${diag(site, `busy seen ${sawBusy}`)}`.trim(), error: Date.now() - t0 >= limit ? "timeout" : "no_image" };
  }
  const lastAnswer = (site) => { const a = all(P[site].answers); return a.length ? (a[a.length - 1].innerText || "").trim().slice(0, 2000) : ""; };

  window.YanStudioProviders = { P, siteOf, pictures, type, send, grab, run, lastAnswer, first, diag };
})();
