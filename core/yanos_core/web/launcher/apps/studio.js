// Studio: where a person and AI agents make everything a game needs except the code:
// a style per project, asset templates and a prompt builder, generation with the person's own Gemini / ChatGPT through
// the YanOS Studio extension (jobs an agent can queue too), checks, slicing, frame animation and 3D preview, game
// sounds and a composer, a log and export. Connections: the extension, agent keys for the yanos-studio MCP server,
// the kit for a computer (Godot, Blender, local models). window.YanStudio gives an agent in this page the same actions.
// Data: docs studio/projects ({name, style, palette, size, kind}), studio/assets ({project, file, name, template, prompt,
// status}), studio/log ({project, action, file}). Pictures and sounds on Drive in "Studio/<project name>".
(function () {
  const Y = window.Yan, { T, esc } = Y;
  const projects = Y.docs("studio", "projects"), assetsDb = Y.docs("studio", "assets"), log = Y.docs("studio", "log");
  const folder = (p) => `Studio/${p.name}`;

  // ---- templates: how each kind of asset is asked for ----
  const TEMPLATES = {
    tile: { size: 512, ask: "a seamless tileable square texture of {subject}, top-down, even lighting, no shadows, edges match perfectly" },
    sprite: { size: 512, ask: "a single game sprite of {subject}, centered, full object visible, on a plain transparent (or pure white) background, no text" },
    icon: { size: 256, ask: "a mobile game icon of {subject}, bold readable silhouette, centered, rounded square, no text" },
    piece: { size: 256, ask: "a match-3 game piece: {subject}, glossy, centered, same size and perspective as the rest of the set, transparent background" },
    background: { size: 1024, dims: "1080x1920 (9:16)", ask: "a portrait mobile game background of {subject}, 9:16, calm area in the middle for the board, no characters, no text" },
    ui: { size: 512, ask: "a mobile game UI element: {subject}, clean edges, centered, transparent background, no text" },
    character: { size: 1024, ask: "a game character: {subject}, full body, front view, consistent proportions, transparent background" },
    set: { size: 1024, ask: "a sprite sheet grid of {count} game items: {subject}, same style, evenly spaced, transparent background" },
    turnaround: { size: 1024, dims: "2048x1024 (2:1)", ask: "a model reference sheet of {subject}: front, side and back views side by side, neutral A-pose, even flat lighting, plain white background, no text, for building a 3D model" },
    texture: { size: 1024, ask: "a seamless tileable PBR base colour texture of {subject}, flat even lighting, no shadows or highlights baked in, edges match perfectly" },
    item: { size: 512, ask: "an inventory icon of {subject} for an action RPG, centered, readable at small size, dark transparent background, no text" },
    skill: { size: 256, ask: "a skill icon: {subject}, square, strong silhouette, glowing accents, no text" },
    concept: { size: 1024, dims: "1920x1080 (16:9)", ask: "concept art of {subject}, a game location seen from an isometric three-quarter view, strong composition and lighting, no text" },
    free: { size: 1024, ask: "{subject}" },
  };
  const tplName = (k) => T(`studio.tpl_${k}`);

  /** The prompt the generator gets: the template, the subject, then the project's style and palette. */
  function buildPrompt(p, template, subject, opts = {}) {
    const t = TEMPLATES[template] || TEMPLATES.free;
    let s = t.ask.replace("{subject}", subject.trim()).replace("{count}", String(opts.count || 6));
    if (p && p.style) s += `. Art style: ${p.style}`;
    if (p && p.palette) s += `. Colour palette: ${p.palette}`;
    const side = opts.size || (p && p.size) || t.size;
    s += `. ${t.dims || `${side}x${side}`} px`;               // a background keeps its own shape, not the project's square
    if (p && p.kind === "mobile") s += ". Made for a mobile game: clear at small size";
    return s;
  }

  const listAssets = async (p) => {
    const [files, meta] = await Promise.all([Y.api("/api/files?kind=drive"), assetsDb.list()]);
    return files.items.filter((f) => f.folder === folder(p)).map((f) => ({ ...f, info: meta.find((m) => m.file === f.id) || null }));
  };
  const note = (p, action, file = "") => (p ? log.create({ project: p.id, action, file }).catch(() => {}) : null);
  const b64ToBlob = (b64, mime) => new Blob([Uint8Array.from(atob(b64.split(",").pop()), (c) => c.charCodeAt(0))], { type: mime });
  async function upload(p, name, blob, extra = {}) {
    const f = await Y.upload(`/api/files?kind=drive&name=${encodeURIComponent(name)}&folder=${encodeURIComponent(folder(p))}`, blob);
    await assetsDb.create({ project: p.id, file: f.id, name, status: "new", ...extra }).catch(() => {});
    note(p, extra.template ? `save ${extra.template}` : "save", name);
    return f;
  }
  const save = (p, name, dataUrl, extra) => upload(p, name, b64ToBlob(dataUrl, (dataUrl.match(/^data:([^;]+)/) || [])[1] || "image/png"), extra);

  // ---- generators: subscription in a side window, or an API key ----
  const GENERATORS = { gemini: "https://gemini.google.com/app", chatgpt: "https://chatgpt.com/" };
  function openGenerator(which) {
    const w = Math.round(screen.availWidth / 2), h = screen.availHeight;
    const win = window.open(GENERATORS[which] || GENERATORS.gemini, `yanos-gen-${which}`, `popup,width=${w},height=${h},left=${screen.availWidth - w},top=0`);
    return !!win;
  }
  async function byKey(p, prompt, sketchId, extra = {}) {
    let sketch = null;
    if (sketchId) { const buf = new Uint8Array(await (await fetch(`/api/files/${sketchId}/content`, { credentials: "same-origin" })).arrayBuffer()); let s = ""; buf.forEach((b) => { s += String.fromCharCode(b); }); sketch = btoa(s); }
    const r = await Y.api("/api/studio/generate", { method: "POST", body: { prompt, sketch } });
    return upload(p, `${extra.template || "gen"}-${Date.now()}.png`, b64ToBlob(r.image, r.mime), { prompt, ...extra });
  }

  // A Drive picture ready for a canvas (createImageBitmap also works in a background tab, unlike <img>.decode()).
  const bitmap = async (fileId) => createImageBitmap(await (await fetch(`/api/files/${fileId}/content`, { credentials: "same-origin" })).blob());

  // ---- checks: size, transparency, seamless edges ----
  async function check(fileId) {
    const img = await bitmap(fileId);
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
    let transparent = 0; for (let i = 3; i < d.length; i += 16) if (d[i] < 250) transparent++;
    const px = (X, Y2) => { const i = (Y2 * W + X) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    let diff = 0, n = 0;
    for (let y = 0; y < H; y += 4) { const a = px(0, y), b = px(W - 1, y); diff += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); n++; }
    for (let X = 0; X < W; X += 4) { const a = px(X, 0), b = px(X, H - 1); diff += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); n++; }
    const edge = diff / n / 3;            // 0 = identical opposite edges
    return { width: W, height: H, square: W === H, alpha: transparent / (d.length / 16) > 0.02, seamless: edge < 18, edgeDiff: Math.round(edge) };
  }

  // ---- game sounds made right here (no service, no key): short WAVs ----
  const SFX = {
    pop: { f0: 600, f1: 1200, dur: 0.12, wave: "sine", noise: 0 }, match: { f0: 520, f1: 1560, dur: 0.35, wave: "triangle", noise: 0, arp: [1, 1.25, 1.5] },
    coin: { f0: 988, f1: 1319, dur: 0.25, wave: "square", noise: 0, arp: [1, 1.335] }, click: { f0: 1800, f1: 900, dur: 0.05, wave: "square", noise: 0.2 },
    swap: { f0: 300, f1: 500, dur: 0.15, wave: "sine", noise: 0.05 }, boom: { f0: 120, f1: 30, dur: 0.6, wave: "sawtooth", noise: 0.8 },
    powerup: { f0: 300, f1: 1200, dur: 0.5, wave: "square", noise: 0, arp: [1, 1.5, 2, 2.5] }, fail: { f0: 400, f1: 150, dur: 0.45, wave: "sawtooth", noise: 0.1 },
    win: { f0: 523, f1: 1046, dur: 0.9, wave: "triangle", noise: 0, arp: [1, 1.26, 1.5, 2] },
  };
  function sfxWav(name) {
    const s = SFX[name] || SFX.pop, rate = 22050, len = Math.floor(rate * s.dur), out = new Float32Array(len);
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len, step = s.arp ? s.arp[Math.min(s.arp.length - 1, Math.floor(t * s.arp.length))] : 1;
      const f = (s.f0 + (s.f1 - s.f0) * t) * (s.arp ? step / s.arp[0] * (s.f0 / (s.f0 + (s.f1 - s.f0) * t)) : 1) * (s.arp ? 1 : 1);
      ph += (s.arp ? s.f0 * step : f) / rate;
      const w = s.wave === "sine" ? Math.sin(2 * Math.PI * ph) : s.wave === "square" ? (ph % 1 < 0.5 ? 1 : -1) : s.wave === "triangle" ? 4 * Math.abs((ph % 1) - 0.5) - 1 : 2 * (ph % 1) - 1;
      const env = Math.min(1, i / (rate * 0.005)) * Math.pow(1 - t, 1.6);
      out[i] = (w * (1 - s.noise) + (Math.random() * 2 - 1) * s.noise) * env * 0.6;
    }
    const buf = new DataView(new ArrayBuffer(44 + len * 2)), str = (o, v) => [...v].forEach((ch, k) => buf.setUint8(o + k, ch.charCodeAt(0)));
    str(0, "RIFF"); buf.setUint32(4, 36 + len * 2, true); str(8, "WAVEfmt "); buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true);
    buf.setUint32(24, rate, true); buf.setUint32(28, rate * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); str(36, "data"); buf.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, out[i])) * 32767, true);
    return new Blob([buf], { type: "audio/wav" });
  }
  const playBlob = (b) => { const a = new Audio(URL.createObjectURL(b)); a.play().catch(() => {}); };

  // ---- export: every file of the project in one ZIP (stored, no compression) plus a manifest ----
  function crc32(u8) { let c, crc = 0xffffffff; for (let n = 0; n < u8.length; n++) { c = (crc ^ u8[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
  function zip(files) {               // [{name, data: Uint8Array}]
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + f.data.length;
    }
    const size = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
  }
  async function exportZip(p) {
    const as = await listAssets(p), files = [];
    for (const a of as) files.push({ name: a.name, data: new Uint8Array(await (await fetch(`/api/files/${a.id}/content`, { credentials: "same-origin" })).arrayBuffer()) });
    const manifest = { project: p.name, style: p.style || "", palette: p.palette || "", exported: new Date().toISOString(),
      assets: as.map((a) => ({ file: a.name, mime: a.mime, size: a.size, template: a.info?.template || "", prompt: a.info?.prompt || "", status: a.info?.status || "" })) };
    files.push({ name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
    const blob = zip(files), url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `${p.name}.zip`; document.body.appendChild(link); link.click(); link.remove();
    note(p, "export zip", `${files.length} files`);
    return { files: files.length, bytes: blob.size };
  }

  // ---- bringing a picture over from a generator tab (Gemini / ChatGPT allow no requests to other sites) ----
  // The grabber runs in the generator's tab: it takes the newest (last) big picture on the page, and opens this studio with the
  // picture in the address after "#" — which never leaves the browser. The studio saves it and goes back.
  const IMPORT = "~yimg=";
  function grabber(projectId, name = "") {
    return `(async()=>{const all=[...document.querySelectorAll('img')].filter(i=>i.complete&&i.naturalWidth>=256);const im=all[all.length-1];`
      + `if(!im)return'no picture';const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);`
      + `const d=c.toDataURL('image/png').split(',')[1].replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');`
      + `location.href='${location.origin}/#/a/studio/${projectId}${IMPORT}'+encodeURIComponent('${name}')+'~'+d;return'sent'})()`;
  }
  async function importFromHash() {
    const h = location.hash, i = h.indexOf(IMPORT);
    if (i < 0) return null;
    const rest = h.slice(i + IMPORT.length), j = rest.indexOf("~"), name = decodeURIComponent(rest.slice(0, j)) || `gen-${Date.now()}.png`;
    let b64 = rest.slice(j + 1).replace(/-/g, "+").replace(/_/g, "/"); while (b64.length % 4) b64 += "=";
    history.replaceState(null, "", h.slice(0, i));
    return { name: /\.\w+$/.test(name) ? name : `${name}.png`, dataUrl: `data:image/png;base64,${b64}` };
  }

  /** Cut a sprite sheet into its pieces (cols × rows); white around them becomes transparent. */
  async function slice(p, fileId, cols, rows, names = [], opts = {}) {
    const img = await bitmap(fileId);
    const cw = Math.floor(img.width / cols), ch = Math.floor(img.height / rows), out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
      const x = cv.getContext("2d"); x.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
      if (opts.whiteToAlpha !== false) {
        const d = x.getImageData(0, 0, cw, ch), a = d.data, seen = new Uint8Array(cw * ch), stack = [];
        const white = (k) => { const r = a[k * 4], g = a[k * 4 + 1], bl = a[k * 4 + 2], lo = Math.min(r, g, bl);   // white and light neutral grey (guide frames)
          return lo > 212 && Math.max(r, g, bl) - lo < 16; };
        // Generators often draw a thin frame round each cell: seed the fill from a band along the edges, not just the edge,
        // so the white inside such a frame goes too, and the frame lines in that band are dropped.
        const band = Math.max(3, Math.round(Math.min(cw, ch) * 0.05)), inBand = (X, Y2) => X < band || Y2 < band || X >= cw - band || Y2 >= ch - band;
        for (let Y2 = 0; Y2 < ch; Y2++) for (let X = 0; X < cw; X++) if (inBand(X, Y2)) stack.push(Y2 * cw + X);
        const fill = (clear) => { const got = []; while (stack.length) { const k = stack.pop(); if (seen[k] || !white(k)) continue; seen[k] = 1; got.push(k); if (clear) a[k * 4 + 3] = 0; const X = k % cw, Y2 = (k / cw) | 0;
          if (X > 0) stack.push(k - 1); if (X < cw - 1) stack.push(k + 1); if (Y2 > 0) stack.push(k - cw); if (Y2 < ch - 1) stack.push(k + cw); } return got; };
        fill(true);
        // White enclosed by a frame or a shadow ring: any other white patch bigger than 6% of the cell is background too
        // (a highlight on the piece is far smaller).
        for (let k = 0; k < cw * ch; k++) if (!seen[k] && white(k)) { stack.push(k); const g = fill(false); if (g.length > cw * ch * 0.06) for (const q of g) a[q * 4 + 3] = 0; }
        if (opts.frame !== false) for (let Y2 = 0; Y2 < ch; Y2++) for (let X = 0; X < cw; X++) if (inBand(X, Y2)) a[(Y2 * cw + X) * 4 + 3] = 0;
        // Keep the piece itself: opaque bits much smaller than the biggest one (frame lines, specks) go.
        if (opts.keepBits !== true) {
          const lab = new Int32Array(cw * ch), sizes = [0];
          for (let k = 0; k < cw * ch; k++) if (!lab[k] && a[k * 4 + 3] > 10) {
            const id = sizes.length; let n = 0; stack.push(k);
            while (stack.length) { const q = stack.pop(); if (lab[q] || a[q * 4 + 3] <= 10) continue; lab[q] = id; n++; const X = q % cw, Y2 = (q / cw) | 0;
              if (X > 0) stack.push(q - 1); if (X < cw - 1) stack.push(q + 1); if (Y2 > 0) stack.push(q - cw); if (Y2 < ch - 1) stack.push(q + cw); }
            sizes.push(n);
          }
          const big = Math.max(...sizes);
          for (let k = 0; k < cw * ch; k++) if (lab[k] && sizes[lab[k]] < big * 0.15) a[k * 4 + 3] = 0;
        }
        x.putImageData(d, 0, 0);
      }
      let crop = cv;                       // trim to the piece and pad it into a square
      if (opts.trim !== false) {
        const d = cv.getContext("2d").getImageData(0, 0, cw, ch).data; let l = cw, t = ch, rr = 0, bb = 0;
        for (let Y2 = 0; Y2 < ch; Y2++) for (let X = 0; X < cw; X++) if (d[(Y2 * cw + X) * 4 + 3] > 10) { if (X < l) l = X; if (X > rr) rr = X; if (Y2 < t) t = Y2; if (Y2 > bb) bb = Y2; }
        if (rr > l && bb > t) { const side = Math.max(rr - l, bb - t) + 16, sq = document.createElement("canvas"); sq.width = sq.height = side;
          sq.getContext("2d").drawImage(cv, l, t, rr - l + 1, bb - t + 1, (side - (rr - l)) / 2, (side - (bb - t)) / 2, rr - l + 1, bb - t + 1); crop = sq; }
      }
      const n = names[r * cols + c] || `piece-${r * cols + c + 1}`;
      out.push(await upload(p, `${n}.png`, await new Promise((res) => crop.toBlob(res, "image/png")), { template: "piece", from: fileId }));
    }
    note(p, `slice ${cols}x${rows}`, String(out.length));
    return out;
  }

  // ---- jobs: the page (or an agent) asks, the YanOS Studio extension draws in the person's own Gemini / ChatGPT ----
  const jobsDb = Y.docs("studio", "jobs");
  const bridge = () => Y.api("/api/studio/bridge").catch(() => ({ extension: false }));
  const extInstalled = () => document.documentElement.dataset.yanosStudioExt || "";
  async function queueJob(p, body) {
    return Y.api("/api/studio/jobs", { method: "POST", body: { project: p.id, ...body } });
  }
  async function waitJob(id, timeout = 300) {
    const until = Date.now() + timeout * 1000;
    for (;;) {
      const j = (await jobsDb.list()).find((x) => x.id === id);
      if (!j || j.status === "done" || j.status === "failed" || Date.now() > until) return j;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  // ---- extra modules, loaded when first needed ----
  const need3d = () => (window.YanView3D ? Promise.resolve() : Y.loadApp("studio_3d"));
  const needSynth = () => (window.YanSynth ? Promise.resolve() : Y.loadApp("studio_synth"));

  // ---- the agent's handle ----
  let cur = null, sel = new Set(), lastPrompt = "", tab = "make", filter = "all", song = null, songName = "song", track = 0, noteLen = 1;
  const need = () => { if (!cur) throw new Error("open a project first: YanStudio.open(name)"); return cur; };
  window.YanStudio = {
    help: () => ({
      what: "YanOS Studio: art, sounds and music for games and any project. Everything is saved to YanOS Drive → Studio/<project>.",
      best: "On a computer use the yanos-studio MCP server (Studio → Connections): same actions, without a browser tab.",
      flow: ["await YanStudio.open('Dungeon')", "await YanStudio.style({style: 'dark painterly fantasy, isometric', palette: 'ember and slate', kind: 'mobile', size: 512})",
        "await YanStudio.generate('item', 'a rusty iron sword', {name: 'sword'})   // the extension draws it in Gemini; waits; returns the job",
        "await YanStudio.slice(sheetFileId, 3, 2, ['a','b','c','d','e','f'])   // a sheet → pieces with transparent background",
        "await YanStudio.sfx('slash')", "await YanStudio.music('battle', 'boss')   // a preset or a song JSON", "await YanStudio.exportZip()"],
      templates: Object.keys(TEMPLATES), sounds: Object.keys(SFX),
      login: "Pictures come from the person's own Gemini / ChatGPT through the YanOS Studio extension in Chrome (sign in once there).",
    }),
    projects: () => projects.list(),
    project: () => cur,
    open: async (name) => { cur = (await projects.list()).find((x) => x.name === name) || await projects.create({ name: String(name).replace(/[\/\\]/g, "-"), kind: "mobile", size: 512 }); Y.go(`#/a/studio/${cur.id}`); note(cur, "open"); return cur; },
    style: async (s) => { const p = need(); cur = { ...p, ...s }; await projects.put(p.id, cur); note(cur, "style", JSON.stringify(s).slice(0, 80)); return cur; },
    templates: () => Object.fromEntries(Object.keys(TEMPLATES).map((k) => [k, TEMPLATES[k].ask])),
    buildPrompt: (template, subject, opts) => buildPrompt(cur, template, subject, opts),
    generate: async (template, subject, opts = {}) => {
      const j = await queueJob(need(), { template, subject, name: opts.name || template, provider: opts.provider || "gemini", prompt: opts.prompt });
      return opts.wait === false ? j : waitJob(j.id, opts.timeout || 300);
    },
    jobs: async () => (await jobsDb.list()).filter((j) => !cur || j.project === cur.id),
    ask: async (template, subject, opts = {}) => {
      const text = buildPrompt(need(), template, subject, opts); lastPrompt = text; note(cur, `prompt ${template}`, subject.slice(0, 60));
      try { await navigator.clipboard.writeText(text); } catch (e) { /* the agent can read lastPrompt() */ }
      if (opts.open !== false) openGenerator(opts.site || "gemini");
      return text;
    },
    lastPrompt: () => lastPrompt,
    generator: (which = "gemini") => openGenerator(which),
    prompt: async (text) => { lastPrompt = text; note(cur, "prompt", text.slice(0, 80)); try { await navigator.clipboard.writeText(text); } catch (e) {} return text; },
    generateByKey: (prompt, opts = {}) => byKey(need(), prompt, opts.sketch, { template: opts.template || "", prompt }),
    save: (name, dataUrl, extra = {}) => save(need(), name, dataUrl, { prompt: lastPrompt, ...extra }),
    paste: async () => { for (const it of await navigator.clipboard.read()) { const t = it.types.find((x) => x.startsWith("image/")); if (t) return upload(need(), `paste-${Date.now()}.png`, await it.getType(t)); } throw new Error("no_image_in_clipboard"); },
    assets: () => listAssets(need()),
    check,
    approve: async (fileId, status = "ok") => { const m = (await assetsDb.list()).find((x) => x.file === fileId); if (m) await assetsDb.put(m.id, { ...m, status }); return status; },
    sfx: async (name, play = true) => { const b = sfxWav(name); if (play) playBlob(b); return upload(need(), `sfx-${name}.wav`, b, { template: "sound" }); },
    music: async (songOrPreset = "dungeon", name = "") => {
      await needSynth();
      const s = typeof songOrPreset === "string" ? window.YanSynth.PRESETS[songOrPreset] : songOrPreset;
      const n = name || (typeof songOrPreset === "string" ? songOrPreset : "song");
      return saveSong(need(), s, n);
    },
    tool: (id) => { note(cur, `open ${id}`); Y.go(`#/a/${id}`); },
    /** JavaScript to run in the Gemini / ChatGPT tab when the extension is not installed: it brings the newest picture here. */
    grabber: (name = "") => grabber(need().id, name),
    slice: (fileId, cols, rows, names, opts) => slice(need(), fileId, cols, rows, names, opts),
    log: (text) => note(need(), text),
    exportZip: () => exportZip(need()),
  };

  async function saveSong(p, s, name) {
    const x = window.YanSynth, wavBytes = x.wav(x.render(s, 44100), 44100);
    const f = await upload(p, `${name}.wav`, new Blob([wavBytes], { type: "audio/wav" }), { template: "music" });
    await upload(p, `${name}.song.json`, new Blob([JSON.stringify(s)], { type: "application/json" }), { template: "song" });
    return f;
  }

  // ---- the page ----
  const CSS = `<style>
    .st-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px;padding:0 16px}
    .st-cell{position:relative;border-radius:14px;overflow:hidden;background:repeating-conic-gradient(#8882 0 25%,transparent 0 50%) 0/16px 16px;aspect-ratio:1;cursor:pointer}
    .st-cell img{width:100%;height:100%;object-fit:contain;display:block}
    .st-cell.on{outline:3px solid var(--accent);outline-offset:-3px}
    .st-cell .st-tag{position:absolute;left:6px;bottom:6px;right:6px;font-size:11px;background:#000a;color:#fff;border-radius:6px;padding:2px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .st-cell .st-ok{position:absolute;top:6px;right:6px;background:var(--green,#2a2);color:#fff;border-radius:99px;width:20px;height:20px;font-size:13px;display:grid;place-items:center}
    .st-cell .st-kind{display:grid;place-items:center;height:100%;font-size:34px;background:var(--surface-2)}
    .st-bar{display:flex;gap:8px;flex-wrap:wrap;padding:8px 16px;align-items:center}
    .st-job{display:flex;gap:10px;align-items:center;padding:8px 16px;border-top:1px solid var(--divider,#8882)}
    .st-job img{width:44px;height:44px;border-radius:8px;object-fit:cover;background:var(--surface-2)}
    .st-dot{width:9px;height:9px;border-radius:50%;flex:none}
    .st-roll{overflow-x:auto;padding:0 16px 8px}
    .st-roll table{border-collapse:separate;border-spacing:2px}
    .st-roll td{width:22px;min-width:22px;height:20px;border-radius:4px;background:var(--surface-2);cursor:pointer;padding:0}
    .st-roll td.bar{box-shadow:inset 2px 0 0 #8886}
    .st-roll td.on{background:var(--accent)} .st-roll td.tail{background:color-mix(in srgb,var(--accent) 45%,transparent)}
    .st-roll td.now{outline:2px solid #fff8}
    .st-roll th{font:500 11px var(--mono,monospace);color:var(--text-2);padding-right:6px;text-align:right;white-space:nowrap}
    .st-code{font:12px/1.5 var(--mono,monospace);background:var(--surface-2);border-radius:10px;padding:10px 12px;white-space:pre-wrap;word-break:break-all;margin:6px 16px;user-select:all}
    .st-pill{display:inline-flex;gap:6px;align-items:center;font-size:13px;padding:3px 10px;border-radius:99px;background:var(--surface-2)}
    .st-view{height:min(60vh,520px);margin:0 16px}
  </style>`;
  const isImg = (f) => (f.mime || "").startsWith("image/");
  const is3d = (f) => /\.(glb|gltf)$/i.test(f.name) || (f.mime || "").startsWith("model/");
  const isAudio = (f) => (f.mime || "").startsWith("audio/");
  const isSong = (f) => /\.song\.json$/i.test(f.name);
  const statusDot = (s) => ({ queued: "#999", running: "var(--accent)", done: "var(--green,#2a2)", failed: "var(--red,#d33)" }[s] || "#999");
  let pollT = 0;

  async function render(root, ctx) {
    clearTimeout(pollT);
    const [id] = ctx.args;
    if (id === "~connect") return connections(root, ctx);
    const ps = await projects.list();
    cur = ps.find((x) => x.id === (id || "").split("~")[0]) || null;
    if (!cur) return home(root, ctx, ps);
    const inc = await importFromHash();
    if (inc) { await save(cur, inc.name, inc.dataUrl, { template: "import", prompt: lastPrompt }); Y.snackbar(T("studio.saved")); }
    const tabs = [["make", T("studio.t_make")], ["assets", T("studio.assets")], ["sound", T("studio.t_sound")], ["log", T("studio.log")]];
    root.innerHTML = `<div class="page">${CSS}${Y.bar(cur.name, { back: true, actions: Y.iconBtn("tune", `data-connect aria-label="${esc(T("studio.c_title"))}"`) })}
      <div class="segmented" style="margin:8px 16px">${tabs.map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}">${esc(l)}</button>`).join("")}</div>
      <div data-body></div><div class="small" style="padding:8px 16px 28px">${esc(T("studio.agent"))}</div></div>`;
    root.querySelector("[data-connect]").onclick = () => Y.go("#/a/studio/~connect");
    root.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => { tab = b.dataset.tab; sel.clear(); render(root, ctx); }; });
    const body = root.querySelector("[data-body]");
    const again = () => render(root, ctx);
    if (tab === "make") return makeTab(body, again);
    if (tab === "assets") return assetsTab(body, again);
    if (tab === "sound") return soundTab(body, again);
    return logTab(body);
  }

  // ---- Make: style, the prompt, generation through the extension, the job list ----
  async function makeTab(body, again) {
    const [br, allJobs] = await Promise.all([bridge(), jobsDb.list().catch(() => [])]);
    const jobs = allJobs.filter((j) => j.project === cur.id).sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 12);
    const as = jobs.some((j) => j.files?.length) ? await listAssets(cur) : [];
    const thumb = (fid) => (as.find((a) => a.id === fid) ? `<img src="/api/files/${esc(fid)}/thumb" alt="">` : "");
    const tplOptions = Object.keys(TEMPLATES).map((k) => `<option value="${k}">${esc(tplName(k))}</option>`).join("");
    body.innerHTML = `
      <div class="section"><div class="section-title">${esc(T("studio.style_t"))}</div>
        <div class="field"><input data-style value="${esc(cur.style || "")}" placeholder="${esc(T("studio.style_ph"))}"></div>
        <div class="field"><input data-palette value="${esc(cur.palette || "")}" placeholder="${esc(T("studio.palette_ph"))}"></div>
        <div class="st-bar"><select data-kind><option value="mobile" ${cur.kind !== "any" ? "selected" : ""}>${esc(T("studio.kind_mobile"))}</option><option value="any" ${cur.kind === "any" ? "selected" : ""}>${esc(T("studio.kind_any"))}</option></select>
          <select data-size>${[256, 512, 1024].map((n) => `<option ${Number(cur.size || 512) === n ? "selected" : ""}>${n}</option>`).join("")}</select>
          <button class="btn flat" data-savestyle>${esc(T("common.save"))}</button></div></div>
      <div class="section"><div class="section-title">${esc(T("studio.make"))}</div>
        <div class="st-bar"><select data-tpl>${tplOptions}</select><input data-subject placeholder="${esc(T("studio.subject_ph"))}" style="flex:1;min-width:200px">
          <input data-name placeholder="${esc(T("studio.name_ph"))}" style="width:170px"></div>
        <div class="small" data-preview style="padding:4px 16px;white-space:pre-wrap"></div>
        <div class="st-bar"><button class="btn" data-gen="gemini">${esc(T("studio.gen_gemini"))}</button><button class="btn flat" data-gen="chatgpt">${esc(T("studio.gen_chatgpt"))}</button>
          <span class="st-pill"><span class="st-dot" style="background:${br.extension ? "var(--green,#2a2)" : "#999"}"></span>${esc(br.extension ? T("studio.c_ext_online") : T("studio.c_ext_offline"))}</span></div>
        ${br.extension ? "" : `<div class="small" style="padding:0 16px">${esc(T("studio.ext_off"))} <a href="#/a/studio/~connect">${esc(T("studio.c_title"))}</a></div>`}
        <div class="st-bar"><button class="btn flat small" data-hand>${esc(T("studio.by_hand"))}</button><button class="btn flat small" data-bykey>${esc(T("studio.by_key"))}</button>
          <button class="btn flat small" data-paste>${esc(T("studio.paste"))}</button><label class="btn flat small">${esc(T("studio.upload"))}<input type="file" accept="image/*,audio/*,.glb,.gltf,.json" multiple data-file hidden></label></div>
        <div class="small" data-msg style="padding:0 16px;white-space:pre-wrap"></div></div>
      <div class="section"><div class="section-title">${esc(T("studio.jobs"))}</div>
        ${jobs.map((j) => `<div class="st-job"><span class="st-dot" style="background:${statusDot(j.status)}"></span>${(j.files || []).map(thumb).join("")}
          <div style="flex:1;min-width:0"><div class="name" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.name)} · ${esc(j.provider)} · ${esc(T(`studio.job_${j.status}`))}</div>
          <div class="sub small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.error ? `${j.error} · ` : "")}${esc(j.prompt)}</div></div></div>`).join("") || Y.empty(T("studio.no_jobs"))}</div>`;
    const $ = (s) => body.querySelector(s), msg = (t) => { $("[data-msg]").textContent = t; };
    const preview = () => { $("[data-preview]").textContent = $("[data-subject]").value.trim() ? buildPrompt({ ...cur, style: $("[data-style]").value, palette: $("[data-palette]").value }, $("[data-tpl]").value, $("[data-subject]").value) : ""; };
    $("[data-subject]").oninput = preview; $("[data-tpl]").onchange = preview;
    $("[data-file]").onchange = async (e) => { for (const f of e.target.files) await upload(cur, f.name, f); tab = "assets"; again(); };
    body.onpaste = async (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) { await upload(cur, `paste-${Date.now()}.png`, f); again(); } };
    const subj = () => { const s = $("[data-subject]").value.trim(); if (!s) { msg(T("studio.subject_ph")); $("[data-subject]").focus(); } return s; };
    body.onclick = async (e) => {
      const el = (s) => e.target.closest(s);
      if (el("[data-savestyle]")) { cur = { ...cur, style: $("[data-style]").value.trim(), palette: $("[data-palette]").value.trim(), kind: $("[data-kind]").value, size: Number($("[data-size]").value) }; await projects.put(cur.id, cur); return Y.snackbar(T("studio.saved")); }
      const g = el("[data-gen]");
      if (g) {
        const s = subj(); if (!s) return;
        const tpl = $("[data-tpl]").value, name = $("[data-name]").value.trim() || s.split(/\s+/).slice(-1)[0].replace(/[^\p{L}\p{N}_-]/gu, "") || tpl;
        try { await queueJob(cur, { template: tpl, subject: s, name, provider: g.dataset.gen }); Y.snackbar(T("studio.job_queued")); again(); }
        catch (err) { msg(err.message); }
        return;
      }
      if (el("[data-hand]")) { const s = subj(); if (!s) return; const text = await window.YanStudio.ask($("[data-tpl]").value, s, { site: "gemini" }); return msg(`${T("studio.copied")}\n${text}`); }
      if (el("[data-bykey]")) {
        const s = subj(); if (!s) return;
        msg(T("studio.working"));
        try { await byKey(cur, buildPrompt(cur, $("[data-tpl]").value, s), null, { template: $("[data-tpl]").value }); tab = "assets"; again(); }
        catch (err) { msg(err.message === "no_image_key" ? T("studio.no_key") : err.message); }
        return;
      }
      if (el("[data-paste]")) { try { await window.YanStudio.paste(); tab = "assets"; again(); } catch (err) { msg(T("studio.no_clip")); } }
    };
    if (jobs.some((j) => j.status === "queued" || j.status === "running")) pollT = setTimeout(() => { if (body.isConnected && tab === "make") again(); }, 3000);
  }

  // ---- Assets: filter, select, check, approve, animate, slice, 3D preview, export ----
  async function assetsTab(body, again) {
    const all = await listAssets(cur);
    const pass = { all: () => true, img: isImg, "3d": is3d, audio: (f) => isAudio(f) || isSong(f), ok: (f) => f.info?.status === "ok" }[filter] || (() => true);
    const as = all.filter(pass);
    const chips = [["all", T("studio.f_all")], ["img", T("studio.f_img")], ["3d", "3D"], ["audio", T("studio.f_audio")], ["ok", "✓"]];
    const picked = as.filter((f) => sel.has(f.id));
    body.innerHTML = `<div class="st-bar">${chips.map(([k, l]) => `<button class="chip-btn ${filter === k ? "on" : ""}" data-f="${k}">${esc(l)} · ${all.filter({ all: () => true, img: isImg, "3d": is3d, audio: (f) => isAudio(f) || isSong(f), ok: (f) => f.info?.status === "ok" }[k]).length}</button>`).join("")}</div>
      ${as.length ? `<div class="st-grid">${as.map((f) => `<div class="st-cell ${sel.has(f.id) ? "on" : ""}" data-a="${esc(f.id)}" title="${esc(f.info?.prompt || f.name)}">
          ${isImg(f) ? `<img src="/api/files/${esc(f.id)}/thumb" alt="" loading="lazy">` : `<div class="st-kind">${is3d(f) ? "🧊" : isSong(f) ? "🎼" : isAudio(f) ? "🔊" : "📄"}</div>`}
          ${f.info?.status === "ok" ? `<span class="st-ok">✓</span>` : f.info?.status === "rejected" ? `<span class="st-ok" style="background:var(--red,#d33)">✕</span>` : ""}
          <span class="st-tag">${esc(f.name)}</span></div>`).join("")}</div>` : Y.empty(T("studio.no_assets", { name: cur.name }))}
      <div class="st-bar">${picked.length ? `<b>${esc(T("studio.selected", { n: picked.length }))}</b>
          <button class="btn flat small" data-ok>✓ ${esc(T("studio.approve"))}</button><button class="btn flat small" data-no>✕ ${esc(T("studio.reject"))}</button>
          ${picked.filter(isImg).length > 1 ? `<button class="btn flat small" data-anim>${esc(T("studio.animate"))}</button>` : ""}
          ${picked.length === 1 && isImg(picked[0]) ? `<button class="btn flat small" data-slice>${esc(T("studio.slice"))}</button>` : ""}
          ${picked.length === 1 && is3d(picked[0]) ? `<button class="btn flat small" data-3d>${esc(T("studio.view3d"))}</button>` : ""}
          ${picked.length === 1 && (isAudio(picked[0]) || isSong(picked[0])) ? `<button class="btn flat small" data-play>▶</button>` : ""}
          <button class="btn flat small" data-del>${esc(T("studio.del"))}</button><button class="btn flat small" data-none>✕</button>`
        : `<button class="btn flat small" data-check>${esc(T("studio.check"))}</button><button class="btn flat small" data-export>${esc(T("studio.export"))}</button>`}</div>
      <div class="small" data-res style="padding:0 16px;white-space:pre-wrap"></div><div data-stage></div>`;
    const $ = (s) => body.querySelector(s), res = (t) => { $("[data-res]").textContent = t; };
    body.onclick = async (e) => {
      const el = (s) => e.target.closest(s);
      const fb = el("[data-f]"); if (fb) { filter = fb.dataset.f; return again(); }
      const a = el("[data-a]");
      if (a) {
        const f = all.find((x) => x.id === a.dataset.a);
        if (e.detail === 2 && f && is3d(f)) { sel = new Set([f.id]); return show3d(f); }
        sel.has(a.dataset.a) ? sel.delete(a.dataset.a) : sel.add(a.dataset.a); return again();
      }
      if (el("[data-none]")) { sel.clear(); return again(); }
      if (el("[data-ok]") || el("[data-no]")) { for (const fid of sel) await window.YanStudio.approve(fid, el("[data-ok]") ? "ok" : "rejected"); sel.clear(); return again(); }
      if (el("[data-del]")) {
        if (!(await Y.confirmDialog(T("studio.del"), T("studio.del_q"), T("studio.del")))) return;
        for (const fid of sel) { await Y.api(`/api/files/${fid}`, { method: "DELETE" }).catch(() => {}); const m = (await assetsDb.list()).find((x) => x.file === fid); if (m) await assetsDb.del(m.id).catch(() => {}); }
        note(cur, "delete", `${sel.size}`); sel.clear(); return again();
      }
      if (el("[data-check]")) {
        const out = [];
        for (const f of all.filter(isImg).slice(0, 40)) { const r = await check(f.id).catch(() => null); if (r) out.push(`${f.name}: ${r.width}×${r.height}${r.square ? "" : " ≠□"} · ${r.alpha ? T("studio.alpha_yes") : T("studio.alpha_no")} · ${r.seamless ? T("studio.seam_yes") : T("studio.seam_no")}`); }
        return res(out.join("\n"));
      }
      if (el("[data-export]")) { res(T("studio.working")); const r = await exportZip(cur); return res(T("studio.exported", { n: r.files })); }
      if (el("[data-play]")) {
        const f = picked[0];
        if (isSong(f)) { await needSynth(); const s = await (await fetch(`/api/files/${f.id}/content`, { credentials: "same-origin" })).json(); song = s; songName = f.name.replace(/\.song\.json$/i, ""); tab = "sound"; return again(); }
        return new Audio(`/api/files/${f.id}/content`).play();
      }
      if (el("[data-3d]")) return show3d(picked[0]);
      if (el("[data-anim]")) return animate(picked.filter(isImg));
      if (el("[data-slice]")) {
        const v = await Y.form(T("studio.slice"), [{ key: "cols", label: T("studio.cols"), type: "number", required: true }, { key: "rows", label: T("studio.rows"), type: "number", required: true },
          { key: "names", label: T("studio.names") }], { cols: 3, rows: 2 });
        if (!v) return;
        res(T("studio.working"));
        const out = await slice(cur, picked[0].id, Number(v.cols), Number(v.rows), String(v.names || "").split(",").map((s) => s.trim()).filter(Boolean));
        sel.clear(); res(""); Y.snackbar(T("studio.sliced", { n: out.length })); return again();
      }
    };
    async function show3d(f) {
      const stage = $("[data-stage]");
      stage.innerHTML = `<div class="section"><div class="section-title">${esc(f.name)}</div><div class="st-view" data-v></div><div class="small" data-i style="padding:8px 16px"></div></div>`;
      try {
        await need3d();
        const buf = await (await fetch(`/api/files/${f.id}/content`, { credentials: "same-origin" })).arrayBuffer();
        const v = await window.YanView3D.open(stage.querySelector("[data-v]"), buf);
        stage.querySelector("[data-i]").textContent = `${v.stats.meshes} mesh · ${v.stats.triangles.toLocaleString()} ${T("studio.tris")} · ${v.size.join(" × ")} · ${T("studio.anims")}: ${v.animations.join(", ") || T("studio.no_anims")}`;
        const stop = () => { if (!stage.isConnected) { v.destroy(); return; } setTimeout(stop, 1000); }; stop();
      } catch (err) { stage.querySelector("[data-i]").textContent = T("studio.bad3d", { e: err.message }); }
    }
    async function animate(frames) {
      const stage = $("[data-stage]");
      stage.innerHTML = `<div class="section"><div class="section-title">${esc(T("studio.animate"))} · ${frames.length}</div>
        <div style="display:flex;justify-content:center"><canvas width="320" height="320" style="width:320px;max-width:90vw;border-radius:16px;background:repeating-conic-gradient(#8882 0 25%,transparent 0 50%) 0/16px 16px"></canvas></div>
        <div class="st-bar" style="justify-content:center"><input type="range" min="2" max="30" value="10" data-fps> <span data-fv>10</span> ${esc(T("studio.fps"))}
          <label class="small"><input type="checkbox" data-pp> ⇄</label></div></div>`;
      const bms = await Promise.all(frames.map((f) => bitmap(f.id)));
      const cv = stage.querySelector("canvas"), x = cv.getContext("2d");
      let i = 0, dir = 1, last = 0;
      const tick = (t) => {
        if (!cv.isConnected) return;
        const fps = Number(stage.querySelector("[data-fps]").value); stage.querySelector("[data-fv]").textContent = fps;
        if (t - last > 1000 / fps) {
          last = t; const b = bms[i], k = Math.min(320 / b.width, 320 / b.height);
          x.clearRect(0, 0, 320, 320); x.drawImage(b, (320 - b.width * k) / 2, (320 - b.height * k) / 2, b.width * k, b.height * k);
          if (stage.querySelector("[data-pp]").checked) { if (i + dir >= bms.length || i + dir < 0) dir = -dir; i += dir; } else i = (i + 1) % bms.length;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  // ---- Sound: game sounds and the composer ----
  async function soundTab(body, again) {
    await needSynth();
    const S = window.YanSynth;
    song = song || JSON.parse(JSON.stringify(S.PRESETS.dungeon));
    song.tracks = song.tracks?.length ? song.tracks : [{ inst: "kick", vol: 0.9, notes: [] }];
    track = Math.min(track, song.tracks.length - 1);
    const total = (song.steps || 16) * (song.bars || 4), tr = song.tracks[track], drum = S.DRUMS.includes(tr.inst);
    const scaleLen = (S.SCALES[song.scale] || S.SCALES.minor).length, rows = drum ? [0] : Array.from({ length: scaleLen * 2 + 1 }, (_, k) => scaleLen * 2 - k);
    const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const noteName = (deg) => { const sc = S.SCALES[song.scale] || S.SCALES.minor; const o = Math.floor(deg / sc.length); return NAMES[((S.KEYS[song.key] ?? 9) + sc[deg % sc.length]) % 12] + (o ? `'`.repeat(o) : ""); };
    const cell = (r, s) => { const n = (tr.notes || []).find(([st, dg, l]) => (drum || dg === r) && s >= st && s < st + (l || 1)); return n ? (n[0] === s ? "on" : "tail") : ""; };
    body.innerHTML = `<div class="section"><div class="section-title">${esc(T("studio.sounds"))}</div>
        <div class="st-bar">${Object.keys(SFX).map((k) => `<button class="chip-btn" data-sfx="${k}">${esc(k)}</button>`).join("")}</div>
        <div class="small" style="padding:0 16px">${esc(T("studio.sounds_hint"))}</div></div>
      <div class="section"><div class="section-title">${esc(T("studio.composer"))}</div>
        <div class="st-bar"><select data-preset><option value="">${esc(T("studio.preset"))}…</option>${Object.keys(S.PRESETS).map((k) => `<option>${k}</option>`).join("")}</select>
          <label class="small">${esc(T("studio.bpm"))} <input type="number" min="40" max="220" value="${song.bpm || 110}" data-bpm style="width:64px"></label>
          <select data-key>${Object.keys(S.KEYS).map((k) => `<option ${k === song.key ? "selected" : ""}>${k}</option>`).join("")}</select>
          <select data-scale>${Object.keys(S.SCALES).map((k) => `<option ${k === song.scale ? "selected" : ""}>${k}</option>`).join("")}</select>
          <label class="small">${esc(T("studio.bars"))} <input type="number" min="1" max="16" value="${song.bars || 4}" data-bars style="width:52px"></label>
          <label class="small">swing <input type="range" min="0" max="0.4" step="0.02" value="${song.swing || 0}" data-swing style="width:70px"></label></div>
        <div class="st-bar">${song.tracks.map((t, k) => `<button class="chip-btn ${k === track ? "on" : ""}" data-tr="${k}">${esc(t.inst)}</button>`).join("")}
          <select data-addtr><option value="">${esc(T("studio.add_track"))}</option>${S.INSTRUMENTS.map((k) => `<option>${k}</option>`).join("")}</select></div>
        <div class="st-bar"><select data-inst>${S.INSTRUMENTS.map((k) => `<option ${k === tr.inst ? "selected" : ""}>${k}</option>`).join("")}</select>
          <label class="small">vol <input type="range" min="0" max="1" step="0.05" value="${tr.vol ?? 0.8}" data-vol style="width:80px"></label>
          ${drum ? "" : `<label class="small">oct <input type="number" min="1" max="7" value="${tr.oct ?? (tr.inst === "bass" ? 2 : 4)}" data-oct style="width:46px"></label>
            <label class="small">${esc(T("studio.length"))} <select data-len>${[1, 2, 4, 8, 16].map((n) => `<option ${n === noteLen ? "selected" : ""}>${n}</option>`).join("")}</select></label>`}
          <button class="btn flat small" data-cleartr>${esc(T("studio.clear"))}</button><button class="btn flat small" data-deltr>✕</button></div>
        <div class="st-roll"><table>${rows.map((r) => `<tr><th>${drum ? esc(tr.inst) : esc(noteName(r))}</th>${Array.from({ length: total }, (_, s) => `<td class="${cell(r, s)} ${s % (song.steps || 16) === 0 ? "bar" : ""}" data-c="${r}:${s}"></td>`).join("")}</tr>`).join("")}</table></div>
        <div class="st-bar"><button class="btn" data-playsong>${esc(T("studio.play"))}</button><button class="btn flat" data-stopsong>${esc(T("studio.stop"))}</button>
          <input data-songname value="${esc(songName)}" style="width:150px"><button class="btn flat" data-savesong>${esc(T("studio.save_song"))}</button></div>
        <div class="small" style="padding:0 16px 8px">${esc(T("studio.composer_hint"))}</div></div>`;
    const $ = (s) => body.querySelector(s);
    const setNum = (k, el, f = Number) => { el.onchange = () => { song[k] = f(el.value); again(); }; };
    setNum("bpm", $("[data-bpm]")); setNum("bars", $("[data-bars]")); setNum("swing", $("[data-swing]"));
    $("[data-key]").onchange = (e) => { song.key = e.target.value; again(); };
    $("[data-scale]").onchange = (e) => { song.scale = e.target.value; again(); };
    $("[data-preset]").onchange = (e) => { if (e.target.value) { song = JSON.parse(JSON.stringify(S.PRESETS[e.target.value])); songName = e.target.value; track = 0; again(); } };
    $("[data-addtr]").onchange = (e) => { if (e.target.value) { song.tracks.push({ inst: e.target.value, vol: 0.7, notes: [] }); track = song.tracks.length - 1; again(); } };
    $("[data-inst]").onchange = (e) => { tr.inst = e.target.value; again(); };
    $("[data-vol]").onchange = (e) => { tr.vol = Number(e.target.value); };
    if ($("[data-oct]")) $("[data-oct]").onchange = (e) => { tr.oct = Number(e.target.value); };
    if ($("[data-len]")) $("[data-len]").onchange = (e) => { noteLen = Number(e.target.value); };
    let ac = null, srcNode = null;
    const stop = () => { try { srcNode?.stop(); } catch (e) { /* stopped */ } srcNode = null; };
    body.onclick = async (e) => {
      const el = (s) => e.target.closest(s);
      const sx = el("[data-sfx]");
      if (sx) { const b = sfxWav(sx.dataset.sfx); playBlob(b); if (e.shiftKey || confirm(T("studio.sfx_save"))) { await upload(cur, `sfx-${sx.dataset.sfx}.wav`, b, { template: "sound" }); Y.snackbar(T("studio.saved")); } return; }
      const t = el("[data-tr]"); if (t) { track = Number(t.dataset.tr); return again(); }
      if (el("[data-cleartr]")) { tr.notes = []; return again(); }
      if (el("[data-deltr]")) { if (song.tracks.length > 1) { song.tracks.splice(track, 1); track = 0; } return again(); }
      const c = el("[data-c]");
      if (c) {
        const [r, s] = c.dataset.c.split(":").map(Number);
        const i = (tr.notes || []).findIndex(([st, dg, l]) => (drum || dg === r) && s >= st && s < st + (l || 1));
        tr.notes = tr.notes || [];
        if (i >= 0) tr.notes.splice(i, 1); else tr.notes.push([s, drum ? 0 : r, drum ? 1 : noteLen]);
        if (!drum && i < 0) { ac = ac || new AudioContext(); const x = S.render({ bpm: song.bpm, key: song.key, scale: song.scale, steps: 16, bars: 1, reverb: 0, tracks: [{ ...tr, notes: [[0, r, 1]] }] }, 22050).slice(0, 22050 * 0.6); const b = ac.createBuffer(1, x.length, 22050); b.copyToChannel(x, 0); const n = ac.createBufferSource(); n.buffer = b; n.connect(ac.destination); n.start(); }
        return again();
      }
      if (el("[data-playsong]")) {
        stop(); ac = ac || new AudioContext();
        const x = S.render(song, 44100), b = ac.createBuffer(1, x.length, 44100); b.copyToChannel(x, 0);
        srcNode = ac.createBufferSource(); srcNode.buffer = b; srcNode.connect(ac.destination); srcNode.start();
        const t0 = ac.currentTime, stepSec = 60 / (song.bpm || 110) * 4 / (song.steps || 16), node = srcNode;
        const mark = () => { if (!body.isConnected || srcNode !== node) return; const s = Math.floor((ac.currentTime - t0) / stepSec) % total; body.querySelectorAll("td.now").forEach((d) => d.classList.remove("now")); body.querySelectorAll(`td[data-c$=":${s}"]`).forEach((d) => d.classList.add("now")); requestAnimationFrame(mark); };
        mark(); return;
      }
      if (el("[data-stopsong]")) return stop();
      if (el("[data-savesong]")) { songName = ($("[data-songname]").value.trim() || "song").replace(/[\/\\]/g, "-"); await saveSong(cur, song, songName); note(cur, "music", songName); return Y.snackbar(T("studio.song_saved", { name: songName })); }
    };
  }

  async function logTab(body) {
    const ls = await log.list();
    body.innerHTML = `<div class="section">${ls.filter((l) => l.project === cur.id).sort((a, b) => b._created - a._created).slice(0, 60).map((l) => Y.row({ icon: "clock", name: l.action, sub: [l.file, new Date(l._created * 1000).toLocaleString()].filter(Boolean).join(" · ") })).join("") || Y.empty("—")}</div>
      <div class="section"><div class="section-title">${esc(T("studio.tools"))}</div>
        ${[["photostudio", T("studio.t_photo")], ["vectorstudio", T("studio.t_vector")], ["studio3d", T("studio.t_3d")]].map(([a, n]) => Y.row({ icon: "t_store", name: n, attrs: `data-tool="${a}"` })).join("")}</div>`;
    body.onclick = (e) => { const t = e.target.closest("[data-tool]"); if (t) window.YanStudio.tool(t.dataset.tool); };
  }

  // ---- Connections: the extension, the agent key, the kit for a computer ----
  async function connections(root, ctx) {
    const [br, toks, kit] = await Promise.all([bridge(), Y.api("/api/studio/tokens").catch(() => ({ items: [] })), fetch("/studio-kit/toolchain.json").then((r) => r.json()).catch(() => ({ tools: [] }))]);
    const os = /Win/.test(navigator.platform) ? "windows" : /Mac/.test(navigator.platform) ? "mac" : "linux";
    const origin = location.origin, installed = extInstalled();
    const sh = `bash <(curl -fsSL ${origin}/studio-kit/install.sh)`, ps = `irm ${origin}/studio-kit/install.ps1 | iex`;
    root.innerHTML = `<div class="page">${CSS}${Y.bar(T("studio.c_title"), { back: true })}
      <div class="section"><div class="section-title">${esc(T("studio.c_how"))}</div>
        ${[1, 2, 3, 4, 5].map((n) => `<div class="small" style="padding:4px 16px">${n}. ${esc(T(`studio.c_how${n}`))}</div>`).join("")}</div>
      <div class="section"><div class="section-title">${esc(T("studio.c_ext"))}</div>
        <div class="st-bar"><span class="st-pill"><span class="st-dot" style="background:${installed ? "var(--green,#2a2)" : "#999"}"></span>${esc(installed ? `${T("studio.c_ext_installed")} · v${installed}` : T("studio.c_ext_missing"))}</span>
          <span class="st-pill"><span class="st-dot" style="background:${br.extension ? "var(--green,#2a2)" : "#999"}"></span>${esc(br.extension ? T("studio.c_ext_online") : T("studio.c_ext_offline"))}</span></div>
        <div class="small" style="padding:4px 16px;white-space:pre-line">${esc(T("studio.c_ext_steps"))}</div>
        <div class="st-bar"><a class="btn flat" href="/api/studio/extension.zip" download>${esc(T("studio.c_ext_dl"))}</a>
          <button class="btn" data-pair ${installed ? "" : "disabled"}>${esc(T("studio.c_ext_connect"))}</button><span class="small" data-pairmsg></span></div></div>
      <div class="section"><div class="section-title">${esc(T("studio.c_agent"))}</div>
        <div class="small" style="padding:4px 16px">${esc(T("studio.c_agent_hint"))}</div>
        <div class="st-bar"><b>${esc(os === "windows" ? T("studio.c_win") : T("studio.c_mac"))}</b></div><div class="st-code">${esc(os === "windows" ? ps : sh)}</div>
        <div class="st-bar"><button class="btn flat small" data-copy="${esc(os === "windows" ? ps : sh)}">${esc(T("studio.copy"))}</button>
          <span class="small">${esc(os === "windows" ? T("studio.c_mac") : T("studio.c_win"))}:</span><code class="small" style="user-select:all">${esc(os === "windows" ? sh : ps)}</code></div>
        <div class="st-bar"><button class="btn" data-newkey>${esc(T("studio.c_agent_new"))}</button></div><div data-key></div>
        ${toks.items.length ? `<div class="section-title" style="margin-top:8px">${esc(T("studio.c_keys"))}</div>${toks.items.map((t) => Y.row({ icon: t.kind === "ext" ? "web" : "ai", name: `${t.name} · ${t.kind === "ext" ? T("studio.c_ext") : T("studio.c_agent_short")}`, sub: new Date(t.created * 1000).toLocaleString(), value: `<button class="btn flat small" data-revoke="${esc(t.id)}">${esc(T("studio.c_revoke"))}</button>` })).join("")}` : ""}</div>
      <div class="section"><div class="section-title">${esc(T("studio.c_kit"))}</div>
        <div class="small" style="padding:4px 16px">${esc(T("studio.c_kit_hint"))}</div>
        ${(kit.tools || []).map((t) => { const cmd = t.install ? (t.install[os] || t.install.all || "") : ""; return `<div style="padding:8px 16px;border-top:1px solid var(--divider,#8882)">
          <div class="name"><b>${esc(t.name)}</b> <span class="small">· ${esc(t.where || "")}${t.license ? ` · ${esc(t.license)}` : ""}</span></div>
          <div class="small">${esc(t.role)}</div>${cmd ? `<div class="st-code" style="margin:6px 0 0">${esc(cmd)}</div>` : ""}
          ${t.url ? `<a class="small" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.url.replace(/^https:\/\//, ""))}</a>` : ""}${t.note ? `<div class="small">${esc(t.note)}</div>` : ""}</div>`; }).join("")}</div>
      <div style="height:28px"></div></div>`;
    const $ = (s) => root.querySelector(s);
    root.onclick = async (e) => {
      const el = (s) => e.target.closest(s);
      const cp = el("[data-copy]"); if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); Y.snackbar(T("studio.copied2")); } catch (err) { /* select by hand */ } return; }
      if (el("[data-pair]")) {
        const r = await Y.api("/api/studio/tokens", { method: "POST", body: { kind: "ext", name: navigator.userAgent.includes("Edg/") ? "Edge" : "Chrome" } });
        $("[data-pairmsg]").textContent = "…";
        const onMsg = (m) => { if (m.source === window && m.data?.type === "yanos-studio-paired") { removeEventListener("message", onMsg); $("[data-pairmsg]").textContent = m.data.ok ? T("studio.c_ext_paired") : T("common.error"); if (m.data.ok) setTimeout(() => connections(root, ctx), 2500); } };
        addEventListener("message", onMsg);
        window.postMessage({ type: "yanos-studio-pair", token: r.token, project: cur?.id || "" }, location.origin);
        return;
      }
      if (el("[data-newkey]")) {
        const r = await Y.api("/api/studio/tokens", { method: "POST", body: { kind: "agent", name: "Claude Code" } });
        const manual = `claude mcp add yanos-studio --scope user -e YANOS_URL=${r.url} -e YANOS_STUDIO_TOKEN=${r.token} -- node ~/.yanos-studio/mcp/server.mjs`;
        $("[data-key]").innerHTML = `<div class="small" style="padding:4px 16px"><b>${esc(T("studio.c_agent_once"))}</b></div><div class="st-code">${esc(r.token)}</div>
          <div class="st-bar"><button class="btn flat small" data-copy="${esc(r.token)}">${esc(T("studio.copy"))}</button></div>
          <div class="small" style="padding:4px 16px">${esc(T("studio.c_manual"))}</div><div class="st-code">${esc(manual)}</div>`;
        return;
      }
      const rv = el("[data-revoke]"); if (rv) { await Y.api(`/api/studio/tokens/${rv.dataset.revoke}`, { method: "DELETE" }); return connections(root, ctx); }
    };
  }

  function home(root, ctx, ps) {
    root.innerHTML = `<div class="page">${CSS}${Y.bar(ctx.title, { actions: Y.iconBtn("tune", `data-connect aria-label="${esc(T("studio.c_title"))}"`) })}
      <div class="section"><div class="section-title">${esc(T("studio.projects"))}</div>
      ${ps.map((p) => Y.row({ icon: "folder", name: p.name, sub: [p.style, p.palette].filter(Boolean).join(" · "), attrs: `data-p="${esc(p.id)}"` })).join("") || Y.empty(T("studio.empty"))}</div>
      <div class="section">${Y.row({ icon: "tune", name: T("studio.c_title"), sub: T("studio.c_sub"), attrs: "data-connect" })}</div>
      <div class="small" style="padding:0 16px">${esc(T("studio.agent"))}</div><button class="fab" data-new>${Y.svg("add")}</button></div>`;
    root.onclick = async (e) => {
      if (e.target.closest("[data-connect]")) return Y.go("#/a/studio/~connect");
      const r = e.target.closest("[data-p]"); if (r) { tab = "make"; return Y.go(`#/a/studio/${r.dataset.p}`); }
      if (e.target.closest("[data-new]")) {
        const v = await Y.form(T("studio.new"), [{ key: "name", label: T("studio.name"), required: true }, { key: "style", label: T("studio.style_ph") }]);
        if (v) { const p = await projects.create({ name: v.name.replace(/[\/\\]/g, "-"), style: v.style || "", kind: "mobile", size: 512 }); Y.go(`#/a/studio/${p.id}`); }
      }
    };
  }

  Y.apps.studio = { render };
  window.YanStudioInternals = { buildPrompt, sfxWav, zip, crc32, TEMPLATES, grabber };   // for tests
})();
