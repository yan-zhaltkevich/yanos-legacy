// The extension's background: asks YanOS for work (a long poll), runs each job in a Gemini / ChatGPT tab of this
// browser (where the person is signed in), and sends the pictures to the project. Also sends pictures by hand.
const ORIGIN = "__YANOS_ORIGIN__";
const ports = new Map();           // tabId -> port of the site's content script
let polling = false;

const store = (keys) => chrome.storage.local.get(keys);
async function note(text) {
  const { events = [] } = await store(["events"]);
  events.unshift({ t: Date.now(), text });
  await chrome.storage.local.set({ events: events.slice(0, 20) });
}
async function api(path, opts = {}) {
  const { token } = await store(["token"]);
  if (!token) throw new Error("not_paired");
  const r = await fetch(`${ORIGIN}/api/studio/v1${path}`, { ...opts, headers: { ...(opts.headers || {}), authorization: `Bearer ${token}` } });
  if (r.status === 401) { await chrome.storage.local.set({ token: "", name: "" }); await note("Ключ больше не действует — подключите расширение в Студии заново"); throw new Error("token"); }
  return r;
}

// ---- the work loop: woken by an alarm every 30 s (and right after pairing); each wake polls for about a minute ----
async function loop() {
  if (polling) return;
  polling = true;
  try {
    for (let i = 0; i < 3; i++) {
      const { token, paused } = await store(["token", "paused"]);
      if (!token || paused) break;
      const r = await api("/bridge/next?wait=20");
      if (!r.ok) break;
      const { job, project } = await r.json();
      if (job) await runJob(job, project);
    }
  } catch (e) { /* offline or not paired: the next alarm tries again */ }
  polling = false;
}
chrome.alarms.create("poll", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(loop);
chrome.runtime.onStartup.addListener(loop);
chrome.runtime.onInstalled.addListener(loop);

// ---- content scripts say hello from each Gemini / ChatGPT tab ----
chrome.runtime.onConnect.addListener((port) => {
  if (!port.name.startsWith("site:") || !port.sender.tab) return;
  ports.set(port.sender.tab.id, port);
  port.onDisconnect.addListener(() => { if (ports.get(port.sender.tab.id) === port) ports.delete(port.sender.tab.id); });
});

function waitPort(tabId, ms = 30000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function check() {
      if (ports.has(tabId)) return resolve(ports.get(tabId));
      if (Date.now() - t0 > ms) return reject(new Error("site_not_ready"));
      setTimeout(check, 300);
    })();
  });
}

// Jobs run in a window of their own that comes to the front for the job: Chrome hardly draws a page that is not
// visible (a background tab), so Gemini would not show the picture. Focus goes back to the person's window after.
async function siteTab(provider) {
  const home = provider === "chatgpt" ? "https://chatgpt.com/" : "https://gemini.google.com/app";
  const key = `win:${provider}`;
  const saved = (await chrome.storage.session.get([key]))[key];
  let tab = saved ? await chrome.tabs.get(saved).catch(() => null) : null;
  if (tab) {
    ports.delete(tab.id);                            // a fresh chat for every job: the old page's script goes away
    await chrome.tabs.update(tab.id, { url: home, active: true });
  } else {
    const win = await chrome.windows.create({ url: home, focused: true, width: 820, height: 900, type: "normal" });
    tab = win.tabs[0];
    await chrome.storage.session.set({ [key]: tab.id });
  }
  await chrome.windows.update(tab.windowId, { focused: true, state: "normal" });
  await new Promise((r) => setTimeout(r, 1500));
  return { tab, port: await waitPort(tab.id) };
}

async function toBlob(pic) {
  if (pic.dataUrl) return (await fetch(pic.dataUrl)).blob();
  const r = await fetch(pic.url, { credentials: "include" });       // the extension may read the site's picture hosts
  if (!r.ok) throw new Error(`picture ${r.status}`);
  return r.blob();
}

async function runJob(job, project) {
  await note(`▶ ${job.provider}: ${job.name} (${project.name || ""})`);
  let result;
  const back = await chrome.windows.getLastFocused().catch(() => null);      // the person's window, to give focus back
  try {
    const { port } = await siteTab(job.provider);
    result = await new Promise((resolve) => {
      const onMsg = (m) => { if (m.id === job.id && m.type === "result") { port.onMessage.removeListener(onMsg); resolve(m); } };
      port.onMessage.addListener(onMsg);
      port.onDisconnect.addListener(() => resolve({ images: [], error: "tab_closed" }));
      port.postMessage({ type: "run", job });
    });
  } catch (e) { result = { images: [], error: String(e.message || e) }; }
  if (back && back.id !== undefined) chrome.windows.update(back.id, { focused: true }).catch(() => {});
  let sent = 0;
  for (const pic of result.images || []) {
    try {
      const blob = await toBlob(pic);
      const r = await api(`/bridge/jobs/${job.id}/file`, { method: "POST", headers: { "content-type": blob.type || "image/png" }, body: blob });
      if (r.ok) sent++;
    } catch (e) { result.error = result.error || String(e.message || e); }
  }
  await api(`/bridge/jobs/${job.id}/done`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ error: sent ? "" : (result.error || "no_image"), text: result.text || "" }) }).catch(() => {});
  await note(sent ? `✓ ${job.name}: ${sent} → YanOS` : `✕ ${job.name}: ${result.error || "no_image"}`);
}

// ---- messages from the YanOS page (pairing), the popup and the "→ YanOS" button ----
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  (async () => {
    if (m.type === "pair") {
      await chrome.storage.local.set({ token: m.token, ...(m.project ? { project: m.project } : {}) });
      try {
        const me = await (await api("/me")).json();
        await chrome.storage.local.set({ name: me.name || "" });
        await note(`Подключено к YanOS (${me.name || ""})`);
        reply({ ok: true, name: me.name });
        loop();
      } catch (e) { reply({ ok: false }); }
    } else if (m.type === "project") {
      await chrome.storage.local.set({ project: m.project }); reply({ ok: true });
    } else if (m.type === "status") {
      const s = await store(["token", "name", "project", "paused"]);
      reply({ paired: !!s.token, name: s.name || "", project: s.project || "", paused: !!s.paused, version: chrome.runtime.getManifest().version });
    } else if (m.type === "send") {
      const { project } = await store(["project"]);
      if (!project) return reply({ ok: false, error: "no_project" });
      try {
        const blob = await toBlob(m.pic);
        const q = new URLSearchParams({ project, site: m.site, prompt: m.prompt || "", name: `${m.site}-${Date.now()}.${(blob.type.split("/")[1] || "png").replace("jpeg", "jpg")}` });
        const r = await api(`/bridge/send?${q}`, { method: "POST", headers: { "content-type": blob.type || "image/png" }, body: blob });
        await note(r.ok ? `✓ вручную → YanOS (${m.site})` : `✕ вручную: ${r.status}`);
        reply({ ok: r.ok });
      } catch (e) { reply({ ok: false, error: String(e.message || e) }); }
    } else if (m.type === "projects") {
      try { reply({ ok: true, ...(await (await api("/me")).json()) }); } catch (e) { reply({ ok: false }); }
    } else if (m.type === "unpair") {
      await chrome.storage.local.set({ token: "", name: "" }); reply({ ok: true });
    } else if (m.type === "pause") {
      await chrome.storage.local.set({ paused: !!m.paused }); if (!m.paused) loop(); reply({ ok: true });
    }
  })();
  return true;      // the reply comes later
});
