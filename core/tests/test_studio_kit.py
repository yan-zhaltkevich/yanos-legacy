"""The kit for a computer: the yanos-studio MCP server speaks MCP over stdio, and the shared synth renders songs."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node not installed (the Pi has none; CI has it)")

ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "tools/studio-kit/mcp/server.mjs"
SYNTH = ROOT / "core/yanos_core/web/launcher/apps/studio_synth.js"


def test_mcp_over_stdio(tmp_path):
    msgs = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "studio_status", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 4, "method": "nope"}]
    env = {**os.environ, "HOME": str(tmp_path), "USERPROFILE": str(tmp_path), "YANOS_URL": "", "YANOS_STUDIO_TOKEN": ""}
    out = subprocess.run(["node", str(SERVER)], input="".join(json.dumps(m) + "\n" for m in msgs), capture_output=True, text=True, timeout=20, env=env).stdout
    replies = {r["id"]: r for r in map(json.loads, out.strip().splitlines())}
    assert set(replies) == {1, 2, 3, 4}                                            # nothing for the notification
    assert replies[1]["result"]["serverInfo"]["name"] == "yanos-studio" and "tools" in replies[1]["result"]["capabilities"]
    tools = {t["name"]: t for t in replies[2]["result"]["tools"]}
    for name in ("studio_status", "studio_project", "studio_generate_image", "studio_download", "studio_upload", "studio_sfx",
                 "studio_music", "studio_tts", "studio_doctor"):
        assert name in tools and tools[name]["inputSchema"]["type"] == "object"
    assert tools["studio_generate_image"]["inputSchema"]["required"] == ["project"]
    assert replies[3]["result"]["isError"] is True and "Not connected" in replies[3]["result"]["content"][0]["text"]
    assert replies[4]["error"]["code"] == -32603 or replies[4]["error"]["code"] == -32601


def test_cli_help():
    out = subprocess.run(["node", str(SERVER), "help"], capture_output=True, text=True, timeout=20).stdout
    assert "studio_generate_image" in out and "MCP server on stdio" in out


def test_synth_renders_every_preset_the_same_way():
    code = r"""
const S = require(process.argv[1]);
const out = {};
for (const [k, song] of Object.entries(S.PRESETS)) {
  const a = S.render(song, 22050), b = S.render(song, 22050), w = S.wav(a, 22050);
  let peak = 0, bad = 0, same = a.length === b.length;
  for (let i = 0; i < a.length; i++) { if (!isFinite(a[i])) bad++; peak = Math.max(peak, Math.abs(a[i])); if (a[i] !== b[i]) same = false; }
  out[k] = { seconds: a.length / 22050, peak, bad, same, riff: String.fromCharCode(...w.slice(0, 4)), bytes: w.length };
}
console.log(JSON.stringify(out));
"""
    out = json.loads(subprocess.run(["node", "-e", code, str(SYNTH)], capture_output=True, text=True, check=True, timeout=60).stdout)
    assert set(out) == {"dungeon", "battle", "menu", "happy"}
    for k, r in out.items():
        assert r["bad"] == 0 and r["same"] and 0.8 < r["peak"] <= 0.9 and r["riff"] == "RIFF" and r["seconds"] > 3, k


def _cube_glb() -> bytes:
    import struct
    pos = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
    idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3]
    pb = b"".join(struct.pack("<3f", *p) for p in pos)
    ib = b"".join(struct.pack("<H", i) for i in idx)
    ib += b"\0" * (-len(ib) % 4)
    gltf = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0, "translation": [0, 1, 0], "scale": [0.5, 0.5, 0.5]}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": 0}]}],
            "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [1, 0.4, 0.1, 1]}}],
            "animations": [{"name": "Armature|Run", "channels": [], "samplers": []}],
            "buffers": [{"byteLength": len(pb) + len(ib)}],
            "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(pb)}, {"buffer": 0, "byteOffset": len(pb), "byteLength": 72}],
            "accessors": [{"bufferView": 0, "componentType": 5126, "count": 8, "type": "VEC3", "min": [-1, -1, -1], "max": [1, 1, 1]},
                          {"bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR"}]}
    js = json.dumps(gltf).encode()
    js += b" " * (-len(js) % 4)
    binc = pb + ib
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(binc), 0x004E4942) + binc
    return struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body


def test_glb_parser(tmp_path):
    glb = tmp_path / "cube.glb"
    glb.write_bytes(_cube_glb())
    code = r"""
const fs = require('fs'); const window = {};
new Function('window', fs.readFileSync(process.argv[1], 'utf8'))(window);
const b = fs.readFileSync(process.argv[2]);
window.YanView3D.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).then((m) => console.log(JSON.stringify({
  stats: m.stats, anims: m.animations, color: m.meshes[0].color, normals: m.meshes[0].nrm.length, ty: m.meshes[0].matrix[13], sx: m.meshes[0].matrix[0] })));
"""
    out = json.loads(subprocess.run(["node", "-e", code, str(ROOT / "core/yanos_core/web/launcher/apps/studio_3d.js"), str(glb)],
                                    capture_output=True, text=True, check=True, timeout=30).stdout)
    assert out["stats"] == {"meshes": 1, "triangles": 12, "skins": 0} and out["anims"] == ["Armature|Run"]
    assert out["color"] == [1, 0.4, 0.1, 1] and out["normals"] == 24 and out["ty"] == 1 and out["sx"] == 0.5    # normals made, node moved and scaled
