// Studio 3D preview: a .glb model (glTF 2.0 binary) on a WebGL2 canvas, turned with the mouse or a finger, zoomed with
// the wheel or a pinch. Meshes, base colours and base colour textures are drawn; skinned models show their bind pose.
// The list of the model's animations is shown so the person can see what came from Mixamo / Blender.
// No library: the page's CSP allows only our own scripts.
(function (root) {
  const M = {
    mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
    ident() { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
    look(e, c, u) {
      const z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross(u, z)), y = cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
    },
    trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
      const [x, y, z, w] = q, o = new Float32Array(16);
      o[0] = (1 - 2 * (y * y + z * z)) * s[0]; o[1] = 2 * (x * y + z * w) * s[0]; o[2] = 2 * (x * z - y * w) * s[0];
      o[4] = 2 * (x * y - z * w) * s[1]; o[5] = (1 - 2 * (x * x + z * z)) * s[1]; o[6] = 2 * (y * z + x * w) * s[1];
      o[8] = 2 * (x * z + y * w) * s[2]; o[9] = 2 * (y * z - x * w) * s[2]; o[10] = (1 - 2 * (x * x + y * y)) * s[2];
      o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1; return o;
    },
  };
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  const apply = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

  /** glTF binary → { meshes: [{pos, nrm, uv, idx, matrix, color, image}], animations, stats } */
  async function parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a .glb file");
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      if (type === 0x004e4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len;
    }
    if (!json) throw new Error("no JSON chunk");
    if ((json.extensionsRequired || []).length) throw new Error(`needs ${json.extensionsRequired.join(", ")} (export without compression)`);
    const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
    function accessor(i) {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView], T = TYPE[a.componentType], n = SIZE[a.type];
      const start = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 0, el = n * T.BYTES_PER_ELEMENT;
      if (!stride || stride === el) return new T(bin, start, a.count * n);
      const out = new T(a.count * n), src = new DataView(bin);
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
        const p = start + k * stride + c * T.BYTES_PER_ELEMENT;
        out[k * n + c] = T === Float32Array ? src.getFloat32(p, true) : T === Uint16Array ? src.getUint16(p, true) : T === Uint32Array ? src.getUint32(p, true) : src.getUint8(p);
      }
      return out;
    }
    const images = {};
    async function image(texIndex) {
      const tex = json.textures?.[texIndex]; if (!tex || tex.source == null) return null;
      if (images[tex.source]) return images[tex.source];
      const im = json.images[tex.source]; if (im.bufferView == null) return null;
      const bv = json.bufferViews[im.bufferView];
      return (images[tex.source] = await createImageBitmap(new Blob([new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength)], { type: im.mimeType || "image/png" }), { imageOrientation: "none" }));
    }
    const meshes = [], scene = json.scenes?.[json.scene || 0] || { nodes: (json.nodes || []).map((_, i) => i) };
    let tris = 0;
    async function walk(ni, parent) {
      const nd = json.nodes[ni], local = nd.matrix ? new Float32Array(nd.matrix) : M.trs(nd.translation, nd.rotation, nd.scale), m = M.mul(parent, local);
      if (nd.mesh != null) for (const pr of json.meshes[nd.mesh].primitives) {
        if (pr.mode != null && pr.mode !== 4) continue;
        const pos = accessor(pr.attributes.POSITION);
        const idx = pr.indices != null ? accessor(pr.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, k) => k);
        let nrm = pr.attributes.NORMAL != null ? accessor(pr.attributes.NORMAL) : null;
        if (!nrm) { nrm = new Float32Array(pos.length); for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]]; const e1 = [0, 1, 2].map((d) => pos[b * 3 + d] - pos[a * 3 + d]), e2 = [0, 1, 2].map((d) => pos[c * 3 + d] - pos[a * 3 + d]), f = cross(e1, e2); for (const v of [a, b, c]) for (let d = 0; d < 3; d++) nrm[v * 3 + d] += f[d]; } }
        const mat = json.materials?.[pr.material]?.pbrMetallicRoughness || {};
        meshes.push({ pos, nrm, uv: pr.attributes.TEXCOORD_0 != null ? accessor(pr.attributes.TEXCOORD_0) : null, idx: idx instanceof Uint32Array ? idx : Uint32Array.from(idx),
          matrix: m, color: mat.baseColorFactor || [0.8, 0.8, 0.82, 1], image: mat.baseColorTexture ? await image(mat.baseColorTexture.index) : null });
        tris += idx.length / 3;
      }
      for (const c of nd.children || []) await walk(c, m);
    }
    for (const n of scene.nodes || []) await walk(n, M.ident());
    return { meshes, animations: (json.animations || []).map((a, i) => a.name || `#${i + 1}`), stats: { meshes: meshes.length, triangles: tris, skins: (json.skins || []).length } };
  }

  const VS = `#version 300 es
  in vec3 p; in vec3 n; in vec2 t; uniform mat4 vp, m; out vec3 vn; out vec2 vt;
  void main() { vn = mat3(m) * n; vt = t; gl_Position = vp * m * vec4(p, 1.0); }`;
  const FS = `#version 300 es
  precision mediump float; in vec3 vn; in vec2 vt; uniform vec4 col; uniform sampler2D tex; uniform bool hasTex; out vec4 o;
  void main() { vec3 N = normalize(vn); float d = max(dot(N, normalize(vec3(0.5, 0.9, 0.6))), 0.0) * 0.75 + max(dot(N, normalize(vec3(-0.6, 0.2, -0.7))), 0.0) * 0.25;
    vec4 c = col * (hasTex ? texture(tex, vt) : vec4(1.0)); if (c.a < 0.4) discard; o = vec4(c.rgb * (0.38 + d), 1.0); }`;

  async function open(container, buf) {
    const model = await parse(buf);
    const cv = document.createElement("canvas");
    cv.style.cssText = "width:100%;height:100%;display:block;touch-action:none;cursor:grab;border-radius:16px;background:radial-gradient(#3a3d48,#15161b)";
    container.innerHTML = ""; container.appendChild(cv);
    const gl = cv.getContext("webgl2", { antialias: true });
    if (!gl) throw new Error("WebGL2 is off in this browser");
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    const loc = (n) => gl.getUniformLocation(prog, n), attr = (n) => gl.getAttribLocation(prog, n);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const draws = model.meshes.map((m) => {
      for (let k = 0; k < m.pos.length; k += 3) { const w = apply(m.matrix, [m.pos[k], m.pos[k + 1], m.pos[k + 2]]); for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], w[d]); hi[d] = Math.max(hi[d], w[d]); } }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const buf2 = (data, a, n) => { if (a < 0) return; const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, 0, 0); };
      buf2(m.pos instanceof Float32Array ? m.pos : Float32Array.from(m.pos), attr("p"), 3); buf2(m.nrm instanceof Float32Array ? m.nrm : Float32Array.from(m.nrm), attr("n"), 3);
      if (m.uv) buf2(m.uv instanceof Float32Array ? m.uv : Float32Array.from(m.uv), attr("t"), 2); else if (attr("t") >= 0) gl.vertexAttrib2f(attr("t"), 0, 0);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      let tex = null;
      if (m.image) { tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m.image); gl.generateMipmap(gl.TEXTURE_2D); }
      return { vao, count: m.idx.length, m: m.matrix, color: m.color, tex };
    });
    const center = [0, 1, 2].map((d) => (lo[d] + hi[d]) / 2), radius = Math.max(0.001, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
    let yaw = 0.6, pitch = 0.25, dist = radius * 2.6, raf = 0, auto = true;
    function frame() {
      const w = cv.clientWidth * devicePixelRatio, h = cv.clientHeight * devicePixelRatio;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      if (auto) yaw += 0.004;
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
      gl.useProgram(prog);
      const eye = [center[0] + dist * Math.cos(pitch) * Math.sin(yaw), center[1] + dist * Math.sin(pitch), center[2] + dist * Math.cos(pitch) * Math.cos(yaw)];
      gl.uniformMatrix4fv(loc("vp"), false, M.mul(M.persp(0.8, cv.width / Math.max(1, cv.height), radius / 100, radius * 50), M.look(eye, center, [0, 1, 0])));
      for (const d of draws) {
        gl.bindVertexArray(d.vao); gl.uniformMatrix4fv(loc("m"), false, d.m); gl.uniform4fv(loc("col"), d.color);
        gl.uniform1i(loc("hasTex"), d.tex ? 1 : 0); if (d.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.tex); gl.uniform1i(loc("tex"), 0); }
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0);
      }
      raf = requestAnimationFrame(frame);
    }
    const pts = new Map(); let pinch = 0;
    cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); auto = false; cv.style.cursor = "grabbing"; };
    cv.onpointermove = (e) => {
      if (!pts.has(e.pointerId)) return;
      const [x, y] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) dist = Math.max(radius * 0.5, Math.min(radius * 20, dist * pinch / d)); pinch = d; return; }
      yaw -= (e.clientX - x) * 0.01; pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - y) * 0.01));
    };
    cv.onpointerup = cv.onpointercancel = (e) => { pts.delete(e.pointerId); pinch = 0; cv.style.cursor = "grab"; };
    cv.onwheel = (e) => { e.preventDefault(); dist = Math.max(radius * 0.5, Math.min(radius * 20, dist * Math.exp(e.deltaY * 0.001))); };
    frame();
    return { ...model, size: hi.map((v, d) => +(v - lo[d]).toFixed(3)), destroy() { cancelAnimationFrame(raf); gl.getExtension("WEBGL_lose_context")?.loseContext(); } };
  }

  root.YanView3D = { open, parse };
})(window);
