"""A track's own cover and extra tags (Android client 0.6)."""
from test_android_dl import env  # noqa: F401  (reuses its YanOS fixture)


def test_cover_needs_a_known_file(env):  # noqa: F811
    c, _ = env
    r = c.put("https://os.example.test/api/files/nope/cover", content=b"\xff\xd8\xff" + b"0" * 10, headers={"x-yanos": "1"})
    assert r.status_code in (401, 404)
