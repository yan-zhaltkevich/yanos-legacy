// YanOS SDK for apps without a server (games, small tools). Add to index.html:
//   <script src="/_yanos/sdk.js"></script>
// then:  const { user, theme } = await YanOS.ready();
//        await YanOS.storage.set("progress", { level: 3 });   const p = await YanOS.storage.get("progress");
//        await YanOS.scores.submit("main", 1200);             const { top } = await YanOS.scores.top("main");
//        YanOS.haptic("light");  YanOS.close();
// Inside YanOS the data is kept per person on the YanOS server; opened on its own (testing) it uses localStorage.
// Full guide: APPS.md in the YanOS repository.
(function () {
  const inYanOS = window.parent !== window;
  let seq = 0;
  const waiting = {};
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const d = e.data;
    if (!d || d.yanos !== "sdk-reply" || !waiting[d.id]) return;
    const w = waiting[d.id];
    delete waiting[d.id];
    d.ok ? w.resolve(d.result) : w.reject(new Error(d.error || "error"));
  });
  function call(method, args) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waiting[id] = { resolve, reject };
      window.parent.postMessage({ yanos: "sdk", id, method, args: args || {} }, "*");
      setTimeout(() => { if (waiting[id]) { delete waiting[id]; reject(new Error("timeout")); } }, 15000);
    });
  }
  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem("yanos:" + k)); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem("yanos:" + k) : localStorage.setItem("yanos:" + k, JSON.stringify(v)); } catch (e) { /* private mode */ } return { ok: true }; },
  };
  const guest = () => ({ user: { name: "Guest", lang: (navigator.language || "en").slice(0, 2) },
    theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", inYanOS: false });
  window.YanOS = {
    inYanOS,
    ready: () => inYanOS ? call("hello").then((r) => ({ ...r, inYanOS: true })).catch(guest) : Promise.resolve(guest()),
    storage: {
      get: (key) => inYanOS ? call("storage.get", { key }) : Promise.resolve(local.get(key)),
      set: (key, value) => inYanOS ? call("storage.set", { key, value }) : Promise.resolve(local.set(key, value)),
    },
    scores: {
      submit: (board, score, opts = {}) => inYanOS ? call("scores.submit", { board, score, lower: !!opts.lower })
        : Promise.resolve({ best: Math[opts.lower ? "min" : "max"](score, local.get("best:" + board) ?? score) }).then((r) => { local.set("best:" + board, r.best); return r; }),
      top: (board, opts = {}) => inYanOS ? call("scores.top", { board, lower: !!opts.lower }) : Promise.resolve({ top: [] }),
    },
    haptic: (kind = "light") => { if (inYanOS) window.parent.postMessage({ yanos: "sdk", id: 0, method: "haptic", args: { kind } }, "*"); },
    close: () => { if (inYanOS) window.parent.postMessage({ yanos: "sdk", id: 0, method: "close" }, "*"); },
  };
})();
