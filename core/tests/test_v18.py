"""Mail: the newest letters by position (no list of every uid), folders kept for a while."""
from yanos_core import mail


class _Box:
    def __init__(self, n):
        self.n, self.calls = n, []

    def select(self, folder, readonly=True):
        return "OK", [str(self.n).encode()]

    def fetch(self, rng, items):
        self.calls.append(("fetch", rng))
        lo, hi = map(int, rng.split(":"))
        return "OK", [(f"{i} (UID {i * 10} FLAGS () RFC822.SIZE 10)".encode(), b"From: a@b.c\r\nSubject: s\r\n\r\n") for i in range(lo, hi + 1)]

    def uid(self, *a):
        self.calls.append(("uid",) + a[:2])
        return "OK", [b""]


def test_list_takes_the_newest_by_position():
    box = _Box(8000)
    r = mail.list_messages(box, "INBOX")
    assert box.calls == [("fetch", "7961:8000")] and r["total"] == 8000 and r["more"] and len(r["items"]) == 40
    assert r["items"][0]["uid"] == 80000                                    # newest first
    box2 = _Box(50)
    r2 = mail.list_messages(box2, "INBOX", page=1)
    assert box2.calls == [("fetch", "1:10")] and not r2["more"]
