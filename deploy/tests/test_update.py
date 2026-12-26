import importlib.machinery
import importlib.util
from pathlib import Path

ROOT = Path(__file__).parents[2]
loader = importlib.machinery.SourceFileLoader("yanos_update", str(ROOT / "deploy/pi/yanos-update"))
spec = importlib.util.spec_from_loader("yanos_update", loader)
upd = importlib.util.module_from_spec(spec)
loader.exec_module(upd)


def test_tag_format_matches_workflow():
    assert upd.TAG_RE.match("r20261007-1530-0a1b2c3")
    for bad in ("v2026.10.07-1", "r20261007-1530-0A1B2C3", "r20261007-1530-0a1b2c3; rm", "r2026-1-1"):
        assert not upd.TAG_RE.match(bad)
    workflow = (ROOT / ".github/workflows/release.yml").read_text()
    assert 'tag="r$(date -u +%Y%m%d-%H%M)-${GITHUB_SHA::7}"' in workflow


def test_history_is_bounded():
    state = {"history": [], "failed": []}
    for i in range(150):
        upd.record(state, f"t{i}", "ok", "x" * 500)
    assert len(state["history"]) == 100 and len(state["history"][-1]["note"]) == 300


def test_root_tools_list_covers_installed_tools():
    installed = {p.name for p in (ROOT / "deploy/pi").iterdir() if p.name.startswith("yanos-")}
    assert installed == set(upd.ROOT_TOOLS)
