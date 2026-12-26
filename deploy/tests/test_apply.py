import importlib.machinery
import importlib.util
from pathlib import Path

import pytest

from yanos_core.security import project_key

ROOT = Path(__file__).parents[2]
loader = importlib.machinery.SourceFileLoader("yanos_apply", str(ROOT / "deploy/pi/yanos-apply"))
spec = importlib.util.spec_from_loader("yanos_apply", loader)
apply = importlib.util.module_from_spec(spec)
loader.exec_module(apply)


def project(tmp_path, name, toml):
    d = tmp_path / "projects" / name
    d.mkdir(parents=True)
    (d / "yanos.toml").write_text(toml, encoding="utf-8")
    return d


def test_repo_projects_are_valid():
    names = [m["name"] for m in apply.load_all(ROOT)]
    assert "hello" not in names                                    # the demo is gone; it lives on as an example
    assert apply.load_manifest(ROOT / "docs/examples/server-app")["name"] == "server-app"


def test_manifest_defaults(tmp_path):
    m = apply.load_manifest(project(tmp_path, "shop", 'start = "python -m app"'))
    assert m["type"] == "web" and m["subdomain"] == "shop" and m["memory_max"] == "256M"


@pytest.mark.parametrize("toml, msg", [
    ('start = "bash -c evil"', "start must begin"),
    ('start = "python app.py; rm -rf /"', "unsupported characters"),
    ('start = "python app.py"\nsubdomain = "www"', "reserved"),
    ('start = "python app.py"\nsubdomain = "yanos-admin"', "reserved"),
    ('start = "node app.js"', "does not match runtime"),
    ('type = "static"\nruntime = "python"', "runtime"),
    ('start = "python a.py"\nmemory_max = "lots"', "memory_max"),
])
def test_manifest_rejects(tmp_path, toml, msg):
    with pytest.raises(apply.ManifestError, match=msg):
        apply.load_manifest(project(tmp_path, "bad", toml))


def test_admin_subdomain_reserved(tmp_path):
    with pytest.raises(apply.ManifestError, match="reserved"):
        apply.load_manifest(project(tmp_path, "x", 'start = "python a.py"\nsubdomain = "secret1"'), "secret1.example.test")


def test_duplicate_subdomains(tmp_path):
    project(tmp_path, "a", 'start = "python a.py"\nsubdomain = "same"')
    project(tmp_path, "b", 'start = "python a.py"\nsubdomain = "same"')
    with pytest.raises(apply.ManifestError, match="duplicate"):
        apply.load_all(tmp_path)


def test_ports_stable_and_lowest_free():
    ms = [{"name": n, "type": t} for n, t in [("a", "web"), ("b", "web"), ("c", "static"), ("d", "worker"), ("e", "bot-module")]]
    ports = apply.assign_ports(ms, {"b": 7100, "gone": 7101})
    assert ports == {"b": 7100, "a": 7101, "e": 7102}


def test_exec_start_and_env(tmp_path):
    m = apply.load_manifest(project(tmp_path, "svc", 'start = "python -m app --x 1"'))
    assert apply.exec_start(m, tmp_path) == "/usr/bin/python3 -m app --x 1"
    (tmp_path / ".venvs/svc").mkdir(parents=True)
    assert apply.exec_start(m, tmp_path).startswith("/opt/yanos/current/.venvs/svc/bin/python ")
    env = apply.run_env(m, 7105, b"m" * 32, "example.test")
    assert "PORT=7105" in env and "YANOS_PUBLIC_URL=https://svc.example.test" in env
    assert f"YANOS_USER_KEY={project_key(b'm' * 32, 'svc').hex()}" in env


def test_name_fits_dynamic_user(tmp_path):
    apply.load_manifest(project(tmp_path, "a" * 28, 'start = "python a.py"\nsubdomain = "ok"'))
    with pytest.raises(apply.ManifestError, match="folder name"):
        apply.load_manifest(project(tmp_path, "b" * 29, 'start = "python a.py"\nsubdomain = "ok2"'))
