#!/usr/bin/env node
// yanos-studio: YanOS Studio for AI agents on a computer. An MCP server (stdio) for Claude Code, Codex, Cursor…
// and the same tools from a shell:  node server.mjs <tool> '{"json": "args"}'   (node server.mjs help)
//
// Settings: YANOS_URL and YANOS_STUDIO_TOKEN, or ~/.yanos-studio/config.json {"url", "token"} (the installer writes it).
// No dependencies: Node 18+. Optional: kokoro-js (English and other voices, `npm i kokoro-js` here) and piper (Russian,
// Polish, Ukrainian voices, `pip install piper-tts`) for speech.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const VERSION = "1.0.0";

function config() {
  let file = {};
  try { file = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".yanos-studio", "config.json"), "utf8")); } catch { /* none yet */ }
  const url = (process.env.YANOS_URL || file.url || "").replace(/\/+$/, "");
  const token = process.env.YANOS_STUDIO_TOKEN || file.token || "";
  return { url, token };
}

function synth() {
  for (const p of [path.join(HERE, "synth.js"), path.join(HERE, "../../../core/yanos_core/web/launcher/apps/studio_synth.js")]) {
    if (fs.existsSync(p)) return require(p);
  }
  throw new Error("synth.js is missing: download the kit again");
}

async function api(p, opts = {}) {
  const { url, token } = config();
  if (!url || !token) throw new Error("Not connected: in YanOS open Studio → Connections → «Agent key», then run the installer or set YANOS_URL and YANOS_STUDIO_TOKEN");
  const r = await fetch(`${url}/api/studio/v1${p}`, { ...opts, headers: { ...(opts.headers || {}), authorization: `Bearer ${token}` } });
  if (r.status === 401) throw new Error("The agent key is not valid any more: make a new one in Studio → Connections");
  if (!r.ok) { let e = ""; try { e = (await r.json()).error; } catch { /* not json */ } throw new Error(`YanOS ${r.status}${e ? `: ${e}` : ""}`); }
  return r;
}
const json = async (p, opts) => (await api(p, opts)).json();
const post = (p, body, method = "POST") => json(p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".obj": "model/obj", ".fbx": "application/octet-stream", ".json": "application/json", ".mp4": "video/mp4" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => String(s || "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 120);

async function project(name) {
  const ps = (await json("/projects")).items;
  const p = ps.find((x) => x.id === name || x.name === name);
  if (!p) throw new Error(`No project "${name}". Projects: ${ps.map((x) => x.name).join(", ") || "none"} (studio_project creates one)`);
  return p;
}

async function download(fileId, dest) {
  const r = await api(`/files/${fileId}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  return dest;
}

async function upload(p, name, bytes, mime, extra = {}) {
  const q = new URLSearchParams({ name, template: extra.template || "", prompt: (extra.prompt || "").slice(0, 1800) });
  return json(`/projects/${p.id}/assets?${q}`, { method: "POST", headers: { "content-type": mime }, body: bytes });
}

function which(cmd) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : "";
}

// ---- game sounds (the same recipes as the Studio page) ----
const SFX = {
  pop: { f0: 600, f1: 1200, dur: 0.12, wave: "sine", noise: 0 }, match: { f0: 520, f1: 1560, dur: 0.35, wave: "triangle", noise: 0, arp: [1, 1.25, 1.5] },
  coin: { f0: 988, f1: 1319, dur: 0.25, wave: "square", noise: 0, arp: [1, 1.335] }, click: { f0: 1800, f1: 900, dur: 0.05, wave: "square", noise: 0.2 },
  swap: { f0: 300, f1: 500, dur: 0.15, wave: "sine", noise: 0.05 }, boom: { f0: 120, f1: 30, dur: 0.6, wave: "sawtooth", noise: 0.8 },
  powerup: { f0: 300, f1: 1200, dur: 0.5, wave: "square", noise: 0, arp: [1, 1.5, 2, 2.5] }, fail: { f0: 400, f1: 150, dur: 0.45, wave: "sawtooth", noise: 0.1 },
  win: { f0: 523, f1: 1046, dur: 0.9, wave: "triangle", noise: 0, arp: [1, 1.26, 1.5, 2] },
  hit: { f0: 220, f1: 60, dur: 0.18, wave: "sawtooth", noise: 0.6 }, slash: { f0: 2400, f1: 500, dur: 0.16, wave: "sawtooth", noise: 0.75 },
  step: { f0: 140, f1: 90, dur: 0.07, wave: "sine", noise: 0.5 }, magic: { f0: 660, f1: 1980, dur: 0.7, wave: "sine", noise: 0.08, arp: [1, 1.5, 2, 3] },
  pickup: { f0: 880, f1: 1760, dur: 0.18, wave: "triangle", noise: 0, arp: [1, 1.5] },
};
function sfxSamples(name, rate = 22050) {
  const s = SFX[name]; if (!s) throw new Error(`No sound "${name}". Sounds: ${Object.keys(SFX).join(", ")}`);
  const len = Math.floor(rate * s.dur), out = new Float32Array(len); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len, step = s.arp ? s.arp[Math.min(s.arp.length - 1, Math.floor(t * s.arp.length))] : 1;
    ph += (s.arp ? s.f0 * step : s.f0 + (s.f1 - s.f0) * t) / rate;
    const w = s.wave === "sine" ? Math.sin(2 * Math.PI * ph) : s.wave === "square" ? (ph % 1 < 0.5 ? 1 : -1) : s.wave === "triangle" ? 4 * Math.abs((ph % 1) - 0.5) - 1 : 2 * (ph % 1) - 1;
    out[i] = (w * (1 - s.noise) + (Math.random() * 2 - 1) * s.noise) * Math.min(1, i / (rate * 0.005)) * Math.pow(1 - t, 1.6) * 0.6;
  }
  return out;
}

// ---- speech: kokoro-js (local, Apache-2.0) or the piper command (local) ----
async function speak(text, voice, lang) {
  const tmp = path.join(os.tmpdir(), `yanos-tts-${Date.now()}.wav`);
  const slav = /^(ru|pl|uk|cs|sk|bg|sr)/.test(lang || "") || /[а-яёіїєґ]/i.test(text) || /[ąćęłńóśźż]/i.test(text);
  if (!slav) {
    try {
      const { KokoroTTS } = await import(path.join(HERE, "node_modules", "kokoro-js", "dist", "kokoro.js")).catch(() => import("kokoro-js"));
      const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
      const audio = await tts.generate(text, { voice: voice || "af_heart" });
      await audio.save(tmp);
      return { file: tmp, engine: "kokoro", voice: voice || "af_heart" };
    } catch (e) { if (!which("piper")) throw new Error(`Speech needs kokoro-js (cd ${HERE} && npm i kokoro-js) or piper (pip install piper-tts). ${e.message}`); }
  }
  const piper = which("piper");
  if (!piper) throw new Error("Russian / Polish / Ukrainian speech needs piper: pip install piper-tts, then download a voice (see studio_doctor)");
  const vdir = path.join(os.homedir(), ".yanos-studio", "voices");
  const model = voice && fs.existsSync(voice) ? voice : fs.existsSync(vdir) ? fs.readdirSync(vdir).filter((f) => f.endsWith(".onnx")).map((f) => path.join(vdir, f))
    .find((f) => path.basename(f).startsWith((lang || (/[ąćęłńóśźż]/i.test(text) ? "pl" : /[іїєґ]/i.test(text) ? "uk" : "ru")).slice(0, 2))) : "";
  if (!model) throw new Error(`No piper voice for "${lang || "ru"}" in ${vdir}: download one from https://huggingface.co/rhasspy/piper-voices (the .onnx and .onnx.json)`);
  execFileSync(piper, ["--model", model, "--output_file", tmp], { input: text });
  return { file: tmp, engine: "piper", voice: path.basename(model) };
}

// ---- the tools ----
const S = (props, required = []) => ({ type: "object", properties: props, required });
const str = (description) => ({ type: "string", description });
const TOOLS = [
  { name: "studio_status", description: "Who is connected, the Studio projects, and whether the browser extension (Gemini / ChatGPT) is online.", inputSchema: S({}),
    run: async () => json("/me") },
  { name: "studio_project", description: "Open (or create) a Studio project and set its art style. Everything generated later follows this style.",
    inputSchema: S({ name: str("project name, e.g. the game"), style: str("art style, e.g. 'dark painterly fantasy, isometric, soft rim light'"),
      palette: str("colours"), kind: { type: "string", enum: ["mobile", "any"] }, size: { type: "integer", description: "default picture side, px" } }, ["name"]),
    run: async (a) => { const p = await post("/projects", { name: a.name, kind: a.kind, size: a.size }); return (a.style || a.palette || a.kind || a.size) ? post(`/projects/${p.id}`, a, "PUT") : p; } },
  { name: "studio_templates", description: "Asset templates (sprite, tile, texture, turnaround for 3D, item, skill, concept…) the prompt is built from.", inputSchema: S({}),
    run: async () => json("/templates") },
  { name: "studio_generate_image", description: "Draw with the person's own Gemini (nano banana) or ChatGPT in their browser (the YanOS Studio extension does it): the picture lands in the project. Give `prompt`, or `template` + `subject` to build it with the project style. Waits for the result unless wait=false.",
    inputSchema: S({ project: str("project name or id"), prompt: str("full prompt"), template: str("template id, see studio_templates"), subject: str("what to draw (with a template)"),
      name: str("file name for the result, e.g. 'hero_front'"), provider: { type: "string", enum: ["gemini", "chatgpt"] }, count: { type: "integer" },
      wait: { type: "boolean" }, timeout: { type: "integer", description: "seconds, default 300" }, download_to: str("a folder on this computer to save the pictures into") }, ["project"]),
    run: async (a) => {
      const p = await project(a.project);
      let j = await post("/jobs", { project: p.id, prompt: a.prompt, template: a.template, subject: a.subject, name: a.name, provider: a.provider || "gemini", count: a.count });
      if (a.wait === false) return { job: j.id, status: j.status, prompt: j.prompt };
      const until = Date.now() + (a.timeout || 300) * 1000;
      let warned = false;
      while (Date.now() < until && (j.status === "queued" || j.status === "running")) {
        await sleep(3000);
        j = await json(`/jobs/${j.id}`);
        if (j.status === "queued" && !j.extension && !warned && Date.now() > until - (a.timeout || 300) * 1000 + 20000) warned = true;
      }
      const out = { job: j.id, status: j.status, error: j.error || undefined, prompt: j.prompt, answer: j.answer || undefined, files: [] };
      if (j.status === "done") {
        const assets = (await json(`/projects/${p.id}/assets`)).items.filter((x) => (j.files || []).includes(x.id));
        for (const f of assets) out.files.push({ id: f.id, name: f.name, ...(a.download_to ? { path: await download(f.id, path.join(a.download_to, safe(f.name))) } : {}) });
      } else if (j.status === "queued") out.hint = warned ? "The extension is offline: open Chrome with the YanOS Studio extension (signed in to Gemini / ChatGPT). The job stays in the queue." : "Still in the queue";
      return out;
    } },
  { name: "studio_jobs", description: "Recent generation jobs and their state.", inputSchema: S({}), run: async () => json("/jobs") },
  { name: "studio_assets", description: "Files of a project: pictures, sounds, models, with template, prompt and status (new / ok / rejected).", inputSchema: S({ project: str("project") }, ["project"]),
    run: async (a) => { const p = await project(a.project); return (await json(`/projects/${p.id}/assets`)).items.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, template: f.template, status: f.status, prompt: f.prompt })); } },
  { name: "studio_download", description: "Copy the project's files into a folder on this computer (for example a Godot project's assets/yanos/<project>), with manifest.json. Only changed files are fetched again.",
    inputSchema: S({ project: str("project"), dest: str("folder"), only_approved: { type: "boolean" } }, ["project", "dest"]),
    run: async (a) => {
      const p = await project(a.project), items = (await json(`/projects/${p.id}/assets`)).items.filter((f) => !a.only_approved || f.status === "ok");
      fs.mkdirSync(a.dest, { recursive: true });
      const got = [];
      for (const f of items) { const dest = path.join(a.dest, safe(f.name)); if (fs.existsSync(dest) && fs.statSync(dest).size === f.size) { got.push(dest); continue; } got.push(await download(f.id, dest)); }
      fs.writeFileSync(path.join(a.dest, "manifest.json"), JSON.stringify({ project: p.name, style: p.style || "", palette: p.palette || "", synced: new Date().toISOString(),
        files: items.map((f) => ({ file: safe(f.name), id: f.id, mime: f.mime, template: f.template, status: f.status, prompt: f.prompt })) }, null, 2));
      return { dest: a.dest, files: got.length };
    } },
  { name: "studio_upload", description: "Put a file from this computer into the project (a Blender render, a .glb model, music from a local model, a texture…).",
    inputSchema: S({ project: str("project"), path: str("file path"), name: str("name in YanOS"), template: str("what it is, e.g. model, texture, music"), prompt: str("how it was made") }, ["project", "path"]),
    run: async (a) => { const p = await project(a.project); const bytes = fs.readFileSync(a.path); return upload(p, a.name || path.basename(a.path), bytes, MIME[path.extname(a.path).toLowerCase()] || "application/octet-stream", a); } },
  { name: "studio_set_status", description: "Mark an asset ok (approved), rejected or new.", inputSchema: S({ file_id: str("file id"), status: { type: "string", enum: ["ok", "rejected", "new"] }, note: str("why") }, ["file_id", "status"]),
    run: async (a) => post(`/assets/${a.file_id}`, { status: a.status, note: a.note || "" }, "PATCH") },
  { name: "studio_delete", description: "Delete a file of a Studio project.", inputSchema: S({ file_id: str("file id") }, ["file_id"]),
    run: async (a) => json(`/files/${a.file_id}`, { method: "DELETE" }) },
  { name: "studio_sfx", description: `A game sound made here (no service): ${Object.keys(SFX).join(", ")}. Saved into the project as sfx-<name>.wav.`,
    inputSchema: S({ project: str("project"), preset: { type: "string", enum: Object.keys(SFX) }, name: str("file name") }, ["project", "preset"]),
    run: async (a) => { const p = await project(a.project); const x = synth(); return upload(p, a.name || `sfx-${a.preset}.wav`, Buffer.from(x.wav(sfxSamples(a.preset), 22050)), "audio/wav", { template: "sound" }); } },
  { name: "studio_music", description: "Compose music with the Studio synth (the same as the composer on the Studio page): give a song JSON {bpm, key, scale, steps, bars, repeat, swing, reverb, tracks:[{inst, vol, oct, notes:[[step, degree, length]]}]} or a preset (dungeon, battle, menu, happy). Instruments: kick snare hat clap tom bass lead pluck pad bell arp. Saves the WAV and the song (.song.json) so it can be edited later.",
    inputSchema: S({ project: str("project"), song: { type: "object" }, preset: { type: "string", enum: ["dungeon", "battle", "menu", "happy"] }, name: str("file name without extension") }, ["project"]),
    run: async (a) => {
      const p = await project(a.project), x = synth(), song = a.song || x.PRESETS[a.preset || "dungeon"];
      const name = safe(a.name || a.preset || "song");
      const w = await upload(p, `${name}.wav`, Buffer.from(x.wav(x.render(song, 44100), 44100)), "audio/wav", { template: "music" });
      await upload(p, `${name}.song.json`, Buffer.from(JSON.stringify(song, null, 1)), "application/json", { template: "song" });
      return { file: w, seconds: Math.round(w.size / 88200) };
    } },
  { name: "studio_tts", description: "Speech for a game (narration, NPC lines) made on this computer: kokoro-js for English and other Latin-script languages, piper for Russian, Polish, Ukrainian. Saved into the project.",
    inputSchema: S({ project: str("project"), text: str("what to say"), voice: str("kokoro voice id (af_heart, am_michael, bf_emma…) or a piper .onnx path"), lang: str("ru, pl, uk, en…"), name: str("file name") }, ["project", "text"]),
    run: async (a) => { const p = await project(a.project); const r = await speak(a.text, a.voice, a.lang); const f = await upload(p, a.name || `voice-${Date.now()}.wav`, fs.readFileSync(r.file), "audio/wav", { template: "voice", prompt: a.text }); fs.rmSync(r.file, { force: true }); return { ...f, engine: r.engine, voice: r.voice }; } },
  { name: "studio_log", description: "Write a line into the project's log on the Studio page (what the agent did and why).", inputSchema: S({ project: str("project"), action: str("what happened"), file: str("file it is about") }, ["project", "action"]),
    run: async (a) => { const p = await project(a.project); return post(`/projects/${p.id}/log`, { action: a.action, file: a.file }); } },
  { name: "studio_doctor", description: "What is installed on this computer for making games (Godot, Blender, Java, Android SDK, piper, kokoro-js, git…) and what the YanOS kit recommends installing next, with commands.", inputSchema: S({}),
    run: async () => {
      let kit = {}; try { kit = await json("/kit"); } catch (e) { try { kit = JSON.parse(fs.readFileSync(path.join(HERE, "..", "toolchain.json"), "utf8")); } catch { /* none */ } }
      const have = {}; for (const c of ["godot", "godot4", "blender", "java", "adb", "sdkmanager", "piper", "git", "python3", "uvx", "claude"]) have[c] = which(c) || false;
      have["kokoro-js"] = fs.existsSync(path.join(HERE, "node_modules", "kokoro-js"));
      have.godot_app = ["/Applications/Godot.app", path.join(os.homedir(), ".yanos-studio", "godot")].find((x) => fs.existsSync(x)) || false;
      have.blender_app = ["/Applications/Blender.app", "C:\\Program Files\\Blender Foundation"].find((x) => fs.existsSync(x)) || false;
      return { platform: `${process.platform}-${process.arch}`, node: process.version, have, kit };
    } },
];

// ---- MCP over stdio (JSON-RPC 2.0, one message per line) ----
async function call(name, args) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`unknown tool ${name}`);
  return t.run(args || {});
}

function serve() {
  let buf = "";
  const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); continue; }
      handle(m).then((res) => { if (m.id !== undefined && res !== undefined) send({ jsonrpc: "2.0", id: m.id, result: res }); })
        .catch((e) => { if (m.id !== undefined) send({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: String(e.message || e) } }); });
    }
  });
}

async function handle(m) {
  switch (m.method) {
    case "initialize":
      return { protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "yanos-studio", version: VERSION },
        instructions: "YanOS Studio: art, sounds, music and speech for games, kept in the person's YanOS. Pictures are drawn by the person's own Gemini / ChatGPT through their browser extension (studio_generate_image). Start with studio_status, then studio_project with a clear art style; sync files into the game with studio_download; run studio_doctor to see local tools (Godot, Blender…)." };
    case "notifications/initialized": case "notifications/cancelled": return undefined;
    case "ping": return {};
    case "tools/list": return { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
    case "tools/call": {
      try {
        const out = await call(m.params?.name, m.params?.arguments);
        return { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] };
      } catch (e) { return { content: [{ type: "text", text: String(e.message || e) }], isError: true }; }
    }
    default:
      if (m.id === undefined) return undefined;
      throw Object.assign(new Error(`method not found: ${m.method}`), { code: -32601 });
  }
}

// ---- entry ----
const main = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const [cmd, arg] = main ? process.argv.slice(2) : ["--imported"];
if (cmd === "--imported") { /* used as a module (tests) */ }
else if (!cmd || cmd === "serve") serve();
else if (cmd === "help" || cmd === "--help") {
  console.log(`yanos-studio ${VERSION}\n\nnode server.mjs                 MCP server on stdio\nnode server.mjs <tool> '<json>'  call a tool\n\n` +
    TOOLS.map((t) => `  ${t.name.padEnd(22)} ${t.description.split(". ")[0]}`).join("\n"));
} else {
  call(cmd, arg ? JSON.parse(arg) : {}).then((r) => console.log(JSON.stringify(r, null, 2)), (e) => { console.error(String(e.message || e)); process.exit(1); });
}
export { TOOLS, handle, sfxSamples };
