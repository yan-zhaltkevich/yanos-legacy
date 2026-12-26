"""The Studio page's own logic (web/launcher/apps/studio.js) run in Node: prompts, sounds, ZIP export."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

JS = Path(__file__).resolve().parents[1] / "yanos_core" / "web" / "launcher" / "apps" / "studio.js"

HARNESS = r"""
const src = require('fs').readFileSync(process.argv[2], 'utf8');
const window = { Yan: { T: (k) => k, esc: (s) => s, docs: () => ({}), apps: {} } };
new Function('window', 'screen', src)(window, { availWidth: 1000, availHeight: 800 });
const I = window.YanStudioInternals;
const p = { style: 'cute glossy', palette: 'pastel', kind: 'mobile', size: 512 };
const prompt = I.buildPrompt(p, 'piece', 'a red gem');
const bg = I.buildPrompt(p, 'background', 'hills');
const wav = I.sfxWav('match');
const z = I.zip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]);
z.arrayBuffer().then((b) => {
  const u = new Uint8Array(b);
  console.log(JSON.stringify({ prompt, bg, wavType: wav.type, wavSize: wav.size, zipStart: [u[0], u[1], u[2], u[3]], zipLen: u.length,
    crc: I.crc32(new TextEncoder().encode('hello')), api: Object.keys(window.YanStudio).sort() }));
});
"""


@pytest.mark.skipif(not shutil.which("node"), reason="node not installed")
def test_studio_logic_in_node(tmp_path):
    h = tmp_path / "h.js"
    h.write_text(HARNESS)
    out = json.loads(subprocess.run(["node", str(h), str(JS)], capture_output=True, text=True, check=True).stdout)
    assert "match-3 game piece: a red gem" in out["prompt"] and "cute glossy" in out["prompt"] and "512x512" in out["prompt"]
    assert "1080x1920" in out["bg"] and "512x512" not in out["bg"]
    assert out["wavType"] == "audio/wav" and out["wavSize"] > 44
    assert out["zipStart"] == [0x50, 0x4B, 0x03, 0x04]
    assert out["crc"] == 0x3610A686                     # crc32("hello")
    for name in ("help", "open", "ask", "save", "paste", "check", "sfx", "exportZip", "style", "generator", "assets"):
        assert name in out["api"]
