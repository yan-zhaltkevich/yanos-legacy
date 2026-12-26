"""Games as their own processes: Blockpost's server runs as projects/blockpost, the core stays the door (login, access,
nickname) and passes the WebSocket through with a signed header; results come back through the internal API, signed
with the project's key; while the game process is down the core runs the rooms itself."""
import importlib.util
import json
import os
import socket
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core.app import YanOS
from yanos_core.auth import COOKIE
from yanos_core.config import Config
from yanos_core.gamehost import SIGN_HEADER, check_call, sign_call
from yanos_core.security import hash_token, new_token, project_key

ROOT = Path(__file__).resolve().parents[2]
APP = "os.example.test"
OWNER = 100000001
MASTER = b"k" * 32
A = 5005


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@pytest.fixture(scope="module")
def game_server(tmp_path_factory):
    """projects/blockpost/serve.py started like on the Pi (env from yanos-apply), in a thread."""
    port = free_port()
    os.environ.update({"YANOS_PROJECT": "blockpost", "YANOS_USER_KEY": project_key(MASTER, "blockpost").hex(),
                       "YANOS_DATA_DIR": str(tmp_path_factory.mktemp("bpdata"))})
    spec = importlib.util.spec_from_file_location("bp_serve", ROOT / "projects/blockpost/serve.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    server = uvicorn.Server(uvicorn.Config(mod.app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(100):
        try:
            socket.create_connection(("127.0.0.1", port), 0.2).close()
            break
        except OSError:
            time.sleep(0.05)
    yield mod, port
    server.should_exit = True


def make_core(tmp_path, port):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": [
        {"name": "blockpost", "title": "Blockpost server", "type": "web", "subdomain": "", "port": port, "internal": True, "app": "blockpost"}]}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=MASTER)
    return YanOS(cfg)


def login(app, tg_id):
    app.db.touch_user({"id": tg_id, "first_name": f"U{tg_id}", "language_code": "en"}, status="approved")
    token = new_token()
    app.db.create_session(hash_token(token), tg_id, APP, 3600)
    return {"cookie": f"{COOKIE}={token}", "x-yanos": "1", "origin": f"https://{APP}"}


@pytest.mark.skipif(not (ROOT / "projects/blockpost").is_dir(), reason="the game projects are not in the public archive")
def test_player_goes_through_to_the_game_process(tmp_path, game_server):
    mod, port = game_server
    app = make_core(tmp_path, port)
    with TestClient(app, base_url=f"https://{APP}") as c:
        app.db.set_access("blockpost", [("all", 0)])
        h = login(app, A)
        c.put("/api/games/me", headers=h, json={"nick": "Sandy"})
        with c.websocket_connect(f"wss://{APP}/api/blockpost/ws?mode=pve&map=yard", headers={"cookie": h["cookie"], "origin": f"https://{APP}"}) as ws:
            hello = json.loads(ws.receive_text())
            assert hello["t"] == "hello" and hello["mode"] == "pve"
            assert not app.launcher.blockpost.rooms                                       # nothing runs in the core
            room = mod.game.rooms[("pve", "yard")]
            assert [q.nick for q in room.players.values()] == ["Sandy"]                    # the nick came in the header
        rooms = c.get("/api/blockpost/rooms", headers=h).json()["rooms"]
        assert any(r["mode"] == "pve" for r in rooms)


def test_game_process_down_core_runs_the_game(tmp_path):
    app = make_core(tmp_path, free_port())                                                # nobody listens there
    with TestClient(app, base_url=f"https://{APP}") as c:
        app.db.set_access("blockpost", [("all", 0)])
        h = login(app, A)
        c.put("/api/games/me", headers=h, json={"nick": "Sandy"})
        with c.websocket_connect(f"wss://{APP}/api/blockpost/ws", headers={"cookie": h["cookie"], "origin": f"https://{APP}"}) as ws:
            assert json.loads(ws.receive_text())["t"] == "hello"
            assert app.launcher.blockpost.rooms                                           # the core took over


def test_internal_api_is_signed_and_local(tmp_path):
    app = make_core(tmp_path, free_port())
    key = project_key(MASTER, "blockpost")
    app.db.touch_user({"id": A, "first_name": "U"}, status="approved")
    app.launcher.games._q("INSERT INTO game_players(tg_id, nick, avatar, created_at, updated_at) VALUES (?, 'Sandy', 'x', 0, 0)", (A,))
    app.db._q("INSERT INTO pve_profile(tg_id, xp, data, updated) VALUES (?, 500, '{}', 1)", (A,))
    body = json.dumps({"call": "games.record", "args": {"uid": A, "game": "blockpost", "board": "kills", "score": 12, "level": 1}}).encode()
    with TestClient(app, base_url="http://127.0.0.1:7000", client=("127.0.0.1", 5555)) as c:
        ok = c.post("/_yanos/internal", content=body, headers={SIGN_HEADER: sign_call(key, "blockpost", body)})
        assert ok.status_code == 200
        assert app.launcher.games._q("SELECT best FROM game_scores WHERE tg_id=? AND board='kills'", (A,))[0][0] == 12
        assert c.post("/_yanos/internal", content=body, headers={SIGN_HEADER: sign_call(b"x" * 32, "blockpost", body)}).status_code == 403
        other = json.dumps({"call": "games.record", "args": {"uid": A, "game": "spider", "board": "s1", "score": 9}}).encode()
        assert c.post("/_yanos/internal", content=other, headers={SIGN_HEADER: sign_call(key, "blockpost", other)}).status_code == 400
        exp = json.dumps({"call": "export", "args": {"table": "pve_profile"}}).encode()
        r = c.post("/_yanos/internal", content=exp, headers={SIGN_HEADER: sign_call(key, "blockpost", exp)}).json()
        assert r["rows"] == [[A, 500, "{}", 1]]
        users = json.dumps({"call": "export", "args": {"table": "users"}}).encode()
        assert c.post("/_yanos/internal", content=users, headers={SIGN_HEADER: sign_call(key, "blockpost", users)}).status_code == 400
        assert c.post("/_yanos/internal", content=body, headers={SIGN_HEADER: sign_call(key, "blockpost", body), "cf-connecting-ip": "1.2.3.4"}).status_code == 404
    with TestClient(app, base_url="http://127.0.0.1:7000", client=("10.0.0.9", 5555)) as c:
        assert c.post("/_yanos/internal", content=body, headers={SIGN_HEADER: sign_call(key, "blockpost", body)}).status_code == 404
    assert check_call(lambda n: key, sign_call(key, "blockpost", body, now=1000), body, now=1000 + 120) is None   # too old


@pytest.mark.skipif(not (ROOT / "projects/blockpost").is_dir(), reason="the game projects are not in the public archive")
def test_manifest_of_the_game_project():
    import importlib.machinery
    loader = importlib.machinery.SourceFileLoader("yanos_apply_g", str(ROOT / "deploy/pi/yanos-apply"))
    spec = importlib.util.spec_from_loader("yanos_apply_g", loader)
    apply = importlib.util.module_from_spec(spec)
    loader.exec_module(apply)
    m = apply.load_manifest(ROOT / "projects/blockpost")
    assert m["internal"] and m["subdomain"] == "" and m["venv"] == "core" and m["app"] == "blockpost" and not m["launcher"]
    assert "/.venvs/core/bin" in apply.run_env(m, 7101, MASTER, "example.test")


def start_game(name, tmp):
    port = free_port()
    os.environ.update({"YANOS_PROJECT": name, "YANOS_USER_KEY": project_key(MASTER, name).hex(), "YANOS_DATA_DIR": str(tmp)})
    spec = importlib.util.spec_from_file_location(f"{name}_serve", ROOT / f"projects/{name}/serve.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    server = uvicorn.Server(uvicorn.Config(mod.app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(100):
        try:
            socket.create_connection(("127.0.0.1", port), 0.2).close()
            break
        except OSError:
            time.sleep(0.05)
    return mod, port, server


def core_with(tmp_path, games):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": [
        {"name": g, "title": g, "type": "web", "subdomain": "", "port": port, "internal": True, "app": g} for g, port in games.items()]}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=OWNER, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path,
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "r.json", background=False,
                 bot_token=BOT_TOKEN, master_key=MASTER)
    return YanOS(cfg)


@pytest.mark.skipif(not (ROOT / "projects/blockpost").is_dir(), reason="the game projects are not in the public archive")
def test_shadow_and_realms_run_in_their_processes(tmp_path):
    sh, sh_port, sh_srv = start_game("shadow", tmp_path / "sh")
    rl, rl_port, rl_srv = start_game("realms", tmp_path / "rl")
    try:
        app = core_with(tmp_path, {"shadow": sh_port, "realms": rl_port})
        with TestClient(app, base_url=f"https://{APP}") as c:
            app.db.set_access("shadow", [("all", 0)])
            app.db.set_access("realms", [("all", 0)])
            h = login(app, A)
            c.put("/api/games/me", headers=h, json={"nick": "Sandy"})
            with c.websocket_connect(f"wss://{APP}/api/duel/ws?create=1", headers={"cookie": h["cookie"], "origin": f"https://{APP}"}) as ws:
                hello = json.loads(ws.receive_text())
                assert hello["t"] == "hello" and hello["code"] in sh.game.private and not app.launcher.duel.private
            r = c.post("/api/realms", headers=h, json={"people": 1, "bots": 1})
            gid = r.json()["id"]
            assert rl.db._q("SELECT COUNT(*) FROM realms_games")[0][0] == 1
            assert app.db._q("SELECT COUNT(*) FROM realms_games")[0][0] == 0                  # the core keeps none
            assert c.get(f"/api/realms/{gid}", headers=h).status_code == 200
            assert c.get("/api/realms", headers=h).json()["games"][0]["id"] == gid
            stranger = login(app, 6006)
            app.db.set_access("realms", [("user", A)])
            assert c.get("/api/realms", headers=stranger).status_code == 404                  # the core checks access first
    finally:
        sh_srv.should_exit = rl_srv.should_exit = True
