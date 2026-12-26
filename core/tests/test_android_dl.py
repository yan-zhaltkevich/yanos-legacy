"""Public Android downloads at yanos.<domain>/android/ (core/yanos_core/android_dl.py)."""
import json

import pytest
from starlette.testclient import TestClient

from helpers import BOT_TOKEN
from yanos_core.app import YanOS
from yanos_core.config import Config

SITE = "https://yanos.example.test"


@pytest.fixture
def env(tmp_path):
    (tmp_path / "projects.json").write_text(json.dumps({"projects": []}))
    cfg = Config(domain="example.test", admin_host="yanos-abc12345.example.test", owner_id=1, bot_username="yan_os_bot",
                 data_dir=tmp_path / "data", projects_file=tmp_path / "projects.json", projects_root=tmp_path / "projects",
                 ctl_socket=tmp_path / "none.sock", releases_file=tmp_path / "releases.json",
                 background=False, bot_token=BOT_TOKEN, master_key=b"k" * 32)
    root = tmp_path / "data" / "android"
    with TestClient(YanOS(cfg), base_url=SITE) as client:
        yield client, root


def publish(root, app="launcher", code=5, file="launcher-1.4.apk"):
    d = root / app
    d.mkdir(parents=True, exist_ok=True)
    (d / file).write_bytes(b"PK-apk")
    (d / "latest.json").write_text(json.dumps({"versionCode": code, "versionName": "1.4", "file": file,
                                               "sha256": "ab", "changes": "Проверка обновлений"}))


def test_nothing_published_is_404(env):
    c, _ = env
    assert c.get(f"{SITE}/android/launcher/latest.json").status_code == 404
    assert c.get(f"{SITE}/android/launcher.apk").status_code == 404


def test_latest_and_download(env):
    c, root = env
    publish(root)
    r = c.get(f"{SITE}/android/launcher/latest.json")
    assert r.status_code == 200 and r.json() == {"versionCode": 5, "versionName": "1.4", "sha256": "ab",
                                                 "changes": "Проверка обновлений"}
    r = c.get(f"{SITE}/android/launcher.apk")
    assert r.status_code == 200 and r.content == b"PK-apk"
    assert r.headers["content-type"] == "application/vnd.android.package-archive"
    assert "launcher-1.4.apk" in r.headers["content-disposition"] and "set-cookie" not in r.headers


def test_unknown_app_and_traversal_are_refused(env):
    c, root = env
    publish(root, app="other")
    publish(root, file="../../x.apk")
    for p in ("/android/other.apk", "/android/launcher.apk", "/android/../projects.json", "/android/launcher/x"):
        assert c.get(f"{SITE}{p}").status_code == 404
    assert c.post(f"{SITE}/android/launcher.apk").status_code == 405


def test_site_has_other_products(env):
    c, _ = env
    assert 'href="/launcher/"' in c.get(f"{SITE}/").text
    page = c.get(f"{SITE}/launcher/")
    assert page.status_code == 200 and "AOSP Launcher MDL" in page.text and 'href="/android/launcher.apk"' in page.text
    assert "/launcher.css?v=" in page.text and "/launcher.js?v=" in page.text


def apk_bytes():
    import io
    import zipfile
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("AndroidManifest.xml", b"x")
        z.writestr("classes.dex", b"dex")
    return b.getvalue()


def test_client_upload_with_token(env, monkeypatch):
    from yanos_core import android_dl
    from yanos_core.security import hash_token
    c, root = env
    app = c.app
    app.db.kv_set(android_dl.token_key("client"), hash_token("secret-token"))
    sent = []

    async def fake_notify(text):
        sent.append(text)
    monkeypatch.setattr(app.bot, "notify", fake_notify)
    h = {"authorization": "Bearer secret-token", "x-version-code": "3", "x-version-name": "0.3.0",
         "x-changes": "%D0%9D%D0%BE%D0%B2%D0%BE%D0%B5", "x-changes-i18n": "%7B%22en%22%3A%22New%22%7D"}
    assert c.post(f"{SITE}/android/client/upload", content=apk_bytes(), headers={**h, "authorization": "Bearer nope"}).status_code == 403
    assert c.post(f"{SITE}/android/client/upload", content=b"not a zip", headers=h).status_code == 400
    r = c.post(f"{SITE}/android/client/upload", content=apk_bytes(), headers=h)
    assert r.status_code == 200 and r.json()["versionName"] == "0.3.0"
    assert c.get(f"{SITE}/android/client/latest.json").json()["changes"] == "Новое"
    assert c.get(f"{SITE}/android/client/latest.json").json()["changes_i18n"] == {"en": "New"}
    assert c.get(f"{SITE}/android/client.apk").content == apk_bytes()
    assert c.post(f"{SITE}/android/client/upload", content=apk_bytes(), headers=h).status_code == 409   # same code again
    assert len(c.get(f"{SITE}/android/client/history.json").json()) == 1
    assert sent and "YanOS for Android 0.3.0" in sent[0]
