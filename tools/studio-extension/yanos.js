// On the YanOS page: tell the Studio that the extension is here, and take the key when the person presses
// "Connect the extension" (the page sends it with window.postMessage; only this very page can).
document.documentElement.dataset.yanosStudioExt = chrome.runtime.getManifest().version;
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  const d = e.data || {};
  if (d.type === "yanos-studio-pair" && typeof d.token === "string" && d.token.startsWith("ys_")) {
    chrome.runtime.sendMessage({ type: "pair", token: d.token, project: d.project || "" }, (r) =>
      window.postMessage({ type: "yanos-studio-paired", ok: !!(r && r.ok), name: (r && r.name) || "" }, location.origin));
  } else if (d.type === "yanos-studio-project" && typeof d.project === "string") {
    chrome.runtime.sendMessage({ type: "project", project: d.project });
  } else if (d.type === "yanos-studio-ping") {
    chrome.runtime.sendMessage({ type: "status" }, (r) => window.postMessage({ type: "yanos-studio-status", ...(r || {}) }, location.origin));
  }
});
