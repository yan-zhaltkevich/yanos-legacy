// The owner's browser (browser.py): Scramjet proxies the sites; a file a site sends as a download does not go to the
// device — its real address and the site's cookies go to the browser page, which asks where in YanOS Drive to keep it,
// and the Pi fetches it itself. The navigation that asked for the file is answered with 204: the page stays where it was.
importScripts("/vendor/scramjet/scramjet.all.js");

const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker();
const PREFIX = "/scramjet/";
const FILE_TYPES = /^(application\/(octet-stream|zip|x-zip-compressed|x-rar-compressed|vnd\.rar|x-7z-compressed|x-tar|gzip|x-gzip|x-bittorrent|x-matroska|x-msdownload|vnd\.android\.package-archive)|video\/|audio\/)/i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

function realUrl(u) {
  try {
    const url = new URL(u);
    if (!url.pathname.startsWith(PREFIX)) return "";
    return decodeURIComponent(url.href.slice(url.origin.length + PREFIX.length));
  } catch (e) { return ""; }
}

function fileName(res, url) {
  const cd = res.headers.get("content-disposition") || "";
  let m = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) { /* as is */ } }
  m = cd.match(/filename="?([^";]+)"?/i);
  if (m) return m[1];
  try { return decodeURIComponent(new URL(url).pathname.split("/").pop()) || "file"; } catch (e) { return "file"; }
}

async function handle(event) {
  // the browser page's own requests (its files, its download list) never touch Scramjet
  const own = new URL(event.request.url);
  if (own.origin === self.location.origin && !own.pathname.startsWith(PREFIX)) {
    const c = event.clientId ? await self.clients.get(event.clientId) : null;
    if (!c || !new URL(c.url).pathname.startsWith(PREFIX)) return fetch(event.request);
  }
  await scramjet.loadConfig();
  if (!scramjet.route(event)) return fetch(event.request);
  const res = await scramjet.fetch(event);
  try {
    const dest = event.request.destination;
    const nav = event.request.mode === "navigate" || dest === "document" || dest === "iframe";
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    const attachment = /^\s*attachment/i.test(res.headers.get("content-disposition") || "");
    if (nav && res.status === 200 && (attachment || FILE_TYPES.test(type))) {
      const url = realUrl(event.request.url);
      if (url) {
        let cookie = "";
        try { cookie = scramjet.cookieStore.getCookies(new URL(url), false) || ""; } catch (e) { /* no cookies */ }
        const info = { type: "yanos-download", url, cookie, referer: realUrl(event.request.referrer || ""), name: fileName(res, url),
          size: Number(res.headers.get("content-length") || 0), mime: type };
        try { res.body?.cancel(); } catch (e) { /* already closed */ }
        const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const c of pages) if (!new URL(c.url).pathname.startsWith(PREFIX)) c.postMessage(info);
        return new Response(null, { status: 204 });
      }
    }
  } catch (e) { /* show the response as it is */ }
  return res;
}

self.addEventListener("fetch", (event) => event.respondWith(handle(event)));
