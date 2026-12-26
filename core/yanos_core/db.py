"""SQLite storage of the core: users, sessions, login codes, audit log, small key/value store."""
from __future__ import annotations

import json
import re
import logging
import secrets
import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    tg_id       INTEGER PRIMARY KEY,
    first_name  TEXT NOT NULL DEFAULT '',
    last_name   TEXT NOT NULL DEFAULT '',
    username    TEXT NOT NULL DEFAULT '',
    lang        TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected | blocked
    role        TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT PRIMARY KEY,
    tg_id       INTEGER NOT NULL,
    host        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_tg ON sessions(tg_id);
CREATE TABLE IF NOT EXISTS login_codes (
    code \
        TEXT PRIMARY KEY,
    host \
        TEXT NOT NULL,
    match        TEXT NOT NULL,
    secret_hash  TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL,
    tg_id        INTEGER,
    used \
        INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    ts      INTEGER NOT NULL,
    tg_id   INTEGER,
    action  TEXT NOT NULL,
    target  TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

# Append-only list: migration N brings the schema from version N to N+1.
MIGRATIONS = [
    # 1: profiles, groups, per-app access, installed apps, invites
    """
    ALTER TABLE users ADD COLUMN yanos_id TEXT;
    ALTER TABLE users ADD COLUMN real_first TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN real_last TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN lang_pref TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT '';
    CREATE UNIQUE INDEX IF NOT EXISTS users_yanos_id ON users(yanos_id);
    CREATE TABLE groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, color INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
    );
    CREATE TABLE group_members (group_id INTEGER NOT NULL, tg_id INTEGER NOT NULL, PRIMARY KEY (group_id, tg_id));
    CREATE TABLE access (app TEXT NOT NULL, kind TEXT NOT NULL, target INTEGER NOT NULL DEFAULT 0,
                         PRIMARY KEY (app, kind, target));
    CREATE TABLE installed (tg_id INTEGER NOT NULL, app TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
                            PRIMARY KEY (tg_id, app));
    CREATE TABLE invites (code TEXT PRIMARY KEY, group_id INTEGER, uses_left INTEGER NOT NULL DEFAULT 1,
                          expires_at INTEGER NOT NULL, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE sso (token_hash TEXT PRIMARY KEY, tg_id INTEGER NOT NULL, host TEXT NOT NULL, expires_at INTEGER NOT NULL);
    """,
    # 2: generic per-user documents for built-in apps, encrypted user secrets (AI keys), files in Telegram
    """
    CREATE TABLE docs (app TEXT NOT NULL, owner INTEGER NOT NULL, coll TEXT NOT NULL, id TEXT NOT NULL,
                       data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                       PRIMARY KEY (app, owner, coll, id));
    CREATE TABLE user_secrets (owner INTEGER NOT NULL, name TEXT NOT NULL, provider TEXT NOT NULL,
                               model TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '', ciphertext BLOB NOT NULL,
                               is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
                               PRIMARY KEY (owner, name));
    CREATE TABLE files (id TEXT PRIMARY KEY, owner INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
                        size INTEGER NOT NULL DEFAULT 0, mime TEXT NOT NULL DEFAULT '', folder TEXT NOT NULL DEFAULT '',
                        tg_file_id TEXT NOT NULL, tg_unique_id TEXT NOT NULL DEFAULT '', meta TEXT NOT NULL DEFAULT '{}',
                        public INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE INDEX files_owner ON files(owner, kind);
    """,
    # 3: personal public sites, blog posts, cookieless analytics
    """
    CREATE TABLE sites (slug TEXT PRIMARY KEY, owner INTEGER NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
                        draft TEXT NOT NULL DEFAULT '{}', published TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER);
    CREATE TABLE posts (id TEXT PRIMARY KEY, site TEXT NOT NULL, slug TEXT NOT NULL, data TEXT NOT NULL,
                        status TEXT NOT NULL DEFAULT 'draft', published_at INTEGER, created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL, UNIQUE (site, slug));
    CREATE TABLE pageviews (site TEXT NOT NULL, day TEXT NOT NULL, path TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0,
                            PRIMARY KEY (site, day, path));
    CREATE TABLE visitors (site TEXT NOT NULL, day TEXT NOT NULL, vhash TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '',
                           lang TEXT NOT NULL DEFAULT '', PRIMARY KEY (site, day, vhash));
    """,
    # 4: chat groups (Discord-like): hidden groups, members added by YanOS ID, channels, messages
    """
    CREATE TABLE chats (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner INTEGER NOT NULL,
                        channels TEXT NOT NULL DEFAULT '["general"]', created_at INTEGER NOT NULL);
    CREATE TABLE chat_members (chat TEXT NOT NULL, tg_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member',
                               last_read INTEGER NOT NULL DEFAULT 0, notified_at INTEGER NOT NULL DEFAULT 0,
                               muted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (chat, tg_id));
    CREATE TABLE chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, channel TEXT NOT NULL,
                                tg_id INTEGER NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
    CREATE INDEX chat_messages_by_channel ON chat_messages(chat, channel, id);
    """,
    # 5: load journal (one row per unit per minute), bans with a reason, support-mode (audit) sessions
    """
    CREATE TABLE load (unit TEXT NOT NULL, ts INTEGER NOT NULL, active INTEGER NOT NULL, cpu REAL NOT NULL,
                       rss INTEGER NOT NULL, PRIMARY KEY (unit, ts));
    CREATE TABLE sysload (ts INTEGER PRIMARY KEY, cpu REAL NOT NULL, temp REAL NOT NULL, mem REAL NOT NULL);
    ALTER TABLE users ADD COLUMN ban_reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE sessions ADD COLUMN audit_by INTEGER;
    ALTER TABLE sso ADD COLUMN audit_by INTEGER;
    """,
    # 6: store — Telegram Stars prices per app, what each user owns (purchase / subscription / gift), payments
    """
    CREATE TABLE app_prices (app TEXT PRIMARY KEY, buy INTEGER NOT NULL DEFAULT 0, sub INTEGER NOT NULL DEFAULT 0,
                             sub_only INTEGER NOT NULL DEFAULT 0, listed INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE entitlements (tg_id INTEGER NOT NULL, app TEXT NOT NULL, kind TEXT NOT NULL, until INTEGER,
                               charge_id TEXT NOT NULL DEFAULT '', granted_by INTEGER, canceled INTEGER NOT NULL DEFAULT 0,
                               created_at INTEGER NOT NULL, PRIMARY KEY (tg_id, app, kind));
    CREATE TABLE payments (charge_id TEXT PRIMARY KEY, tg_id INTEGER NOT NULL, app TEXT NOT NULL, kind TEXT NOT NULL,
                           stars INTEGER NOT NULL, ts INTEGER NOT NULL, recurring INTEGER NOT NULL DEFAULT 0);
    """,
    # 7: store pages (promo, descriptions per language, screenshots) and link apps added from the admin
    """
    CREATE TABLE store_meta (app TEXT PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL);
    CREATE TABLE custom_apps (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    """,
    # 8: mailboxes of the Mail app (server settings + the encrypted password; nothing of the mail itself is stored)
    """
    CREATE TABLE mail_accounts (id TEXT PRIMARY KEY, owner INTEGER NOT NULL, data TEXT NOT NULL, ciphertext BLOB NOT NULL,
                                created_at INTEGER NOT NULL);
    CREATE INDEX mail_accounts_owner ON mail_accounts(owner);
    """,
    # 9: personal chats next to groups, pictures / files in chats, scores of apps without a server (leaderboards)
    """
    ALTER TABLE chats ADD COLUMN kind TEXT NOT NULL DEFAULT 'group';
    ALTER TABLE chat_messages ADD COLUMN attach TEXT NOT NULL DEFAULT '';
    CREATE TABLE app_scores (app TEXT NOT NULL, owner INTEGER NOT NULL, board TEXT NOT NULL, score REAL NOT NULL, ts INTEGER NOT NULL,
                             PRIMARY KEY (app, owner, board));
    """,
    # 10: time spent in apps (per day, person, app) and ideas / bug reports from people
    """
    CREATE TABLE app_time (day TEXT NOT NULL, tg_id INTEGER NOT NULL, app TEXT NOT NULL, seconds INTEGER NOT NULL DEFAULT 0,
                           opens INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, tg_id, app));
    CREATE INDEX app_time_app ON app_time(app, day);
    CREATE TABLE feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
                           app TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL);
    """,
    # 11: Web Push subscriptions (notifications on the phone / computer)
    """
    CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, tg_id INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
                            created_at INTEGER NOT NULL);
    CREATE INDEX push_subs_user ON push_subs(tg_id);
    """,
    # 12: chats — reactions, a revision counter (deleted messages / reactions changed), presence, status, profile photo; calendar invitations
    """
    CREATE TABLE chat_reactions (msg INTEGER NOT NULL, chat TEXT NOT NULL, tg_id INTEGER NOT NULL, emoji TEXT NOT NULL, ts INTEGER NOT NULL,
                                 PRIMARY KEY (msg, tg_id));
    CREATE INDEX chat_reactions_chat ON chat_reactions(chat, msg);
    ALTER TABLE chats ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE presence (tg_id INTEGER PRIMARY KEY, seen INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT '',
                           emoji TEXT NOT NULL DEFAULT '', until INTEGER NOT NULL DEFAULT 0, show_online INTEGER NOT NULL DEFAULT 1,
                           avatar TEXT NOT NULL DEFAULT 'tg', photo BLOB, photo_v INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE cal_invites (id TEXT PRIMARY KEY, owner INTEGER NOT NULL, event TEXT NOT NULL, guest INTEGER NOT NULL,
                              status TEXT NOT NULL DEFAULT 'pending', data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                              UNIQUE (owner, event, guest));
    CREATE INDEX cal_invites_guest ON cal_invites(guest);
    """,
    # 13: companies — members with roles, invitation links, company chats
    """
    CREATE TABLE orgs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '',
                       color TEXT NOT NULL DEFAULT '', logo BLOB, logo_v INTEGER NOT NULL DEFAULT 0, comp INTEGER NOT NULL DEFAULT 0,
                       created_at INTEGER NOT NULL);
    CREATE TABLE org_members (org INTEGER NOT NULL, tg_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', title TEXT NOT NULL DEFAULT '',
                              joined_at INTEGER NOT NULL, PRIMARY KEY (org, tg_id));
    CREATE INDEX org_members_user ON org_members(tg_id);
    CREATE TABLE org_invites (code TEXT PRIMARY KEY, org INTEGER NOT NULL, created_by INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member',
                              expires INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0);
    ALTER TABLE chats ADD COLUMN org INTEGER NOT NULL DEFAULT 0;
    """,
    # 14: games — one nickname per player, best results per game and board, a small feed, who is playing now
    """
    CREATE TABLE game_players (tg_id INTEGER PRIMARY KEY, nick TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX game_players_nick ON game_players(nick COLLATE NOCASE);
    CREATE TABLE game_scores (game TEXT NOT NULL, board TEXT NOT NULL, tg_id INTEGER NOT NULL, best REAL NOT NULL, plays INTEGER NOT NULL DEFAULT 0,
                              level INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL, PRIMARY KEY (game, board, tg_id));
    CREATE INDEX game_scores_top ON game_scores(game, board, best);
    CREATE TABLE game_events (id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, game TEXT NOT NULL, kind TEXT NOT NULL, board TEXT NOT NULL DEFAULT '',
                              value REAL NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
    CREATE TABLE game_presence (tg_id INTEGER PRIMARY KEY, game TEXT NOT NULL, ts INTEGER NOT NULL);
    """,
    # 15: a shared list in every chat (shopping, packing, to-dos for two)
    """
    CREATE TABLE chat_list (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
                            by INTEGER NOT NULL, done_by INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
    CREATE INDEX chat_list_chat ON chat_list(chat);
    """,
    # 16: pinned messages of a chat
    """
    CREATE TABLE chat_pins (chat TEXT NOT NULL, msg INTEGER NOT NULL, by INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (chat, msg));
    """,
    # 17: nobody is put into a group or a company without saying yes
    """
    CREATE TABLE chat_invites (chat TEXT NOT NULL, tg_id INTEGER NOT NULL, by INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (chat, tg_id));
    CREATE TABLE org_requests (org INTEGER NOT NULL, tg_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', by INTEGER NOT NULL, ts INTEGER NOT NULL,
                               PRIMARY KEY (org, tg_id));
    """,
    # 18: shared albums in Gallery (photos stay on their owners' Drive, the album links them)
    """
    CREATE TABLE shared_albums (id TEXT PRIMARY KEY, owner INTEGER NOT NULL, name TEXT NOT NULL, cover TEXT NOT NULL DEFAULT '',
                                created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE shared_album_members (album TEXT NOT NULL, tg_id INTEGER NOT NULL, status TEXT NOT NULL, by INTEGER NOT NULL, at INTEGER NOT NULL,
                                       PRIMARY KEY (album, tg_id));
    CREATE INDEX shared_album_members_tg ON shared_album_members(tg_id);
    CREATE TABLE shared_album_items (album TEXT NOT NULL, file_id TEXT NOT NULL, by INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (album, file_id));
    CREATE INDEX shared_album_items_file ON shared_album_items(file_id);
    """,
    # 19: the bell — notices that stay until seen
    """
    CREATE TABLE notices (id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
                          url TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
    CREATE INDEX notices_tg ON notices(tg_id, ts);
    CREATE TABLE notice_reads (tg_id INTEGER NOT NULL, notice_id INTEGER NOT NULL, PRIMARY KEY (tg_id, notice_id));
    """,
    # 20: game achievements
    """
    CREATE TABLE game_achievements (tg_id INTEGER NOT NULL, ach TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (tg_id, ach));
    """,
    # 21: Realms (turn-based strategy): one row per game, the state as JSON; players as ",tg,tg," for "my games"
    """
    CREATE TABLE realms_games (id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, players TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX realms_status ON realms_games(status);
    """,
    # 22: Blockpost survival: the player level kept between runs (experience, and small totals as JSON)
    """
    CREATE TABLE pve_profile (tg_id INTEGER PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', updated INTEGER NOT NULL);
    """,
    # 23: developer accounts (the owner gives and takes them) and the apps they send for review (ZIP, see devs.py)
    """
    CREATE TABLE developers (tg_id INTEGER PRIMARY KEY, granted_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE dev_submissions (id TEXT PRIMARY KEY, tg_id INTEGER NOT NULL, app_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL,
        manifest TEXT NOT NULL, size INTEGER NOT NULL, files INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
        created INTEGER NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0, result_app TEXT NOT NULL DEFAULT '');
    CREATE INDEX dev_sub_user ON dev_submissions(tg_id, created);
    CREATE INDEX dev_sub_status ON dev_submissions(status, created);
    """,
    # 24: who SEES an app in the store (separate from who may use it); which developer looks after which project
    """
    CREATE TABLE store_visibility (app TEXT NOT NULL, kind TEXT NOT NULL, target INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app, kind, target));
    CREATE TABLE dev_projects (app TEXT NOT NULL, tg_id INTEGER NOT NULL, PRIMARY KEY (app, tg_id));
    """,
    # 25: who may GET an app from the store (buy it, or take a free one onto their account) — between seeing and using
    """
    CREATE TABLE store_acquire (app TEXT NOT NULL, kind TEXT NOT NULL, target INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app, kind, target));
    """,
]

USER_FIELDS = ("first_name", "last_name", "username", "lang")
FILE_APPS = ("drive", "music", "books")     # apps whose files (kind = app id) belong to them
APP_FOLDERS = {"mail": "Mail"}               # system folders on Drive that belong to an app (deleted with its data)


def _like_prefix(path: str) -> str:
    """LIKE pattern for "everything inside this folder" ('!' is the escape character)."""
    return path.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "/%"


class DB:
    def __init__(self, path: Path | str):
        t0 = time.monotonic()
        self.path = str(path)
        if self.path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            # Writes never copy the write-ahead log into the database themselves (on an SD card a big copy took most of a
            # minute and a release missed its health check); checkpoint() does it in the background instead.
            self._conn.execute("PRAGMA wal_autocheckpoint=0")
            self._conn.executescript(SCHEMA)
            self._migrate()
        logging.getLogger("yanos.db").info("database ready in %.1f s", time.monotonic() - t0)

    def checkpoint(self, truncate: bool = False) -> None:
        """Copy the write-ahead log into the database from a separate connection: PASSIVE never waits for or blocks
        anybody (what it can not copy now waits for the next time); TRUNCATE also shrinks the log file when it can."""
        if self.path == ":memory:":
            return
        try:
            c = sqlite3.connect(self.path, timeout=1)
            c.execute(f"PRAGMA wal_checkpoint({'TRUNCATE' if truncate else 'PASSIVE'})")
            c.close()
        except sqlite3.Error as e:
            logging.getLogger("yanos.db").info("checkpoint skipped: %s", e)

    def _migrate(self) -> None:
        version = self._conn.execute("PRAGMA user_version").fetchone()[0]
        for n, script in enumerate(MIGRATIONS[version:], start=version):
            self._conn.executescript(f"BEGIN; {script}; PRAGMA user_version={n + 1}; COMMIT;")

    def _q(self, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._conn.execute(sql, args).fetchall()

    def _one(self, sql: str, args: tuple = ()) -> dict | None:
        rows = self._q(sql, args)
        return dict(rows[0]) if rows else None

    # --- users ---------------------------------------------------------------
    def get_user(self, tg_id: int) -> dict | None:
        return self._one("SELECT * FROM users WHERE tg_id=?", (tg_id,))

    def touch_user(self, tg: dict, status: str = "pending") -> tuple[dict, bool]:
        """Create the user if unknown (with `status`) or refresh profile fields. Returns (user, created)."""
        now = int(time.time())
        vals = (tg.get("first_name", ""), tg.get("last_name", ""), tg.get("username", ""), tg.get("language_code", ""))
        existing = self.get_user(tg["id"])
        if existing is None:
            self._q("INSERT INTO users(tg_id, first_name, last_name, username, lang, status, created_at, updated_at)"
                    " VALUES (?,?,?,?,?,?,?,?)", (tg["id"], *vals, status, now, now))
        else:
            self._q("UPDATE users SET first_name=?, last_name=?, username=?, lang=? WHERE tg_id=?", (*vals, tg["id"]))
        return self.get_user(tg["id"]), existing is None

    def set_status(self, tg_id: int, status: str, role: str | None = None) -> None:
        if role is None:
            self._q("UPDATE users SET status=?, updated_at=? WHERE tg_id=?", (status, int(time.time()), tg_id))
        else:
            self._q("UPDATE users SET status=?, role=?, updated_at=? WHERE tg_id=?", (status, role, int(time.time()), tg_id))
        if status in ("blocked", "rejected"):
            self._q("DELETE FROM sessions WHERE tg_id=?", (tg_id,))

    def list_users(self, status: str | None = None) -> list[dict]:
        if status:
            return [dict(r) for r in self._q("SELECT * FROM users WHERE status=? ORDER BY updated_at DESC", (status,))]
        return [dict(r) for r in self._q("SELECT * FROM users ORDER BY updated_at DESC")]

    def count_pending(self) -> int:
        return self._q("SELECT COUNT(*) FROM users WHERE status='pending'")[0][0]

    # --- sessions ------------------------------------------------------------
    def create_session(self, token_hash: str, tg_id: int, host: str, ttl: int, audit_by: int | None = None) -> None:
        now = int(time.time())
        self._q("INSERT INTO sessions(token_hash, tg_id, host, created_at, expires_at, audit_by) VALUES (?,?,?,?,?,?)",
                (token_hash, tg_id, host, now, now + ttl, audit_by))

    def get_session(self, token_hash: str, host: str) -> dict | None:
        return self._one("SELECT * FROM sessions WHERE token_hash=? AND host=? AND expires_at>?",
                         (token_hash, host, int(time.time())))

    def delete_session(self, token_hash: str) -> None:
        self._q("DELETE FROM sessions WHERE token_hash=?", (token_hash,))

    def purge_expired(self) -> None:
        now = int(time.time())
        self._q("DELETE FROM sessions WHERE expires_at<?", (now,))
        self._q("DELETE FROM login_codes WHERE expires_at<?", (now - 3600,))

    # --- login codes (browser login confirmed in the bot) -----------------------
    def create_login_code(self, code: str, host: str, match: str, secret_hash: str, ttl: int) -> None:
        now = int(time.time())
        self._q("INSERT INTO login_codes(code, host, match, secret_hash, created_at, expires_at) VALUES (?,?,?,?,?,?)",
                (code, host, match, secret_hash, now, now + ttl))

    def get_login_code(self, code: str) -> dict | None:
        return self._one("SELECT * FROM login_codes WHERE code=? AND expires_at>?", (code, int(time.time())))

    def find_login_user(self, who: str, owner_id: int) -> int | None:
        """An approved person by Telegram @username or YanOS ID (the login page's "send to my Telegram")."""
        who = who.strip().lstrip("@")
        if not re.fullmatch(r"[A-Za-z0-9_]{3,40}", who):
            return None
        row = self._one("SELECT tg_id, status FROM users WHERE lower(username)=lower(?) OR yanos_id=upper(?)", (who, who))
        if not row:
            return None
        return row["tg_id"] if row["tg_id"] == owner_id or row["status"] == "approved" else None

    def cancel_login_code(self, code: str) -> None:
        self._q("UPDATE login_codes SET used=1 WHERE code=?", (code,))

    def confirm_login_code(self, code: str, tg_id: int) -> None:
        self._q("UPDATE login_codes SET tg_id=? WHERE code=? AND used=0", (tg_id, code))

    def use_login_code(self, code: str) -> bool:
        with self._lock:
            cur = self._conn.execute("UPDATE login_codes SET used=1 WHERE code=? AND used=0 AND tg_id IS NOT NULL", (code,))
            return cur.rowcount == 1

    # --- audit / kv ----------------------------------------------------------
    def audit(self, tg_id: int | None, action: str, target: str = "", details: str = "") -> None:
        self._q("INSERT INTO audit(ts, tg_id, action, target, details) VALUES (?,?,?,?,?)",
                (int(time.time()), tg_id, action, target, details))

    def recent_audit(self, limit: int = 50) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM audit ORDER BY id DESC LIMIT ?", (limit,))]

    def kv_get(self, key: str, default: str | None = None) -> str | None:
        row = self._one("SELECT value FROM kv WHERE key=?", (key,))
        return row["value"] if row else default

    def default_apps(self) -> list[str]:
        """Apps every newly approved person gets (set by the owner in the admin)."""
        try:
            return [a for a in json.loads(self.kv_get("default_apps") or "[]") if isinstance(a, str)]
        except ValueError:
            return []

    def kv_set(self, key: str, value: str) -> None:
        self._q("INSERT INTO kv(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))

    # --- profiles ------------------------------------------------------------
    def ensure_yanos_id(self, tg_id: int) -> str:
        """Short public ID used to find people (groups, sharing). Never reveals the Telegram ID."""
        user = self.get_user(tg_id)
        if user and user.get("yanos_id"):
            return user["yanos_id"]
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        while True:
            yid = "".join(secrets.choice(alphabet) for _ in range(6))
            try:
                self._q("UPDATE users SET yanos_id=? WHERE tg_id=?", (yid, tg_id))
                return yid
            except sqlite3.IntegrityError:
                continue

    def update_profile(self, tg_id: int, **fields) -> dict:
        allowed = {"real_first", "real_last", "lang_pref", "bio", "nickname"}
        sets = {k: v for k, v in fields.items() if k in allowed}
        if sets:
            cols = ", ".join(f"{k}=?" for k in sets)
            self._q(f"UPDATE users SET {cols}, updated_at=? WHERE tg_id=?", (*sets.values(), int(time.time()), tg_id))
        return self.get_user(tg_id)

    def find_by_yanos_id(self, yid: str) -> dict | None:
        return self._one("SELECT * FROM users WHERE yanos_id=? AND status='approved'", (yid.strip().upper(),))

    # --- groups & access -------------------------------------------------------
    def groups(self) -> list[dict]:
        rows = self._q("SELECT g.*, (SELECT COUNT(*) FROM group_members m WHERE m.group_id=g.id) AS members "
                       "FROM groups g ORDER BY g.name")
        return [dict(r) for r in rows]

    def create_group(self, name: str, color: int = 0) -> int:
        with self._lock:
            cur = self._conn.execute("INSERT INTO groups(name, color, created_at) VALUES (?,?,?)",
                                     (name.strip()[:40], color, int(time.time())))
            return cur.lastrowid

    def rename_group(self, gid: int, name: str) -> None:
        self._q("UPDATE groups SET name=? WHERE id=?", (name.strip()[:40], gid))

    def delete_group(self, gid: int) -> None:
        self._q("DELETE FROM group_members WHERE group_id=?", (gid,))
        self._q("DELETE FROM access WHERE kind='group' AND target=?", (gid,))
        self._q("DELETE FROM groups WHERE id=?", (gid,))

    def set_member(self, gid: int, tg_id: int, member: bool) -> None:
        if member:
            self._q("INSERT OR IGNORE INTO group_members VALUES (?,?)", (gid, tg_id))
        else:
            self._q("DELETE FROM group_members WHERE group_id=? AND tg_id=?", (gid, tg_id))

    def user_groups(self, tg_id: int) -> list[int]:
        return [r[0] for r in self._q("SELECT group_id FROM group_members WHERE tg_id=?", (tg_id,))]

    def access_rules(self, app: str | None = None) -> list[dict]:
        if app:
            return [dict(r) for r in self._q("SELECT * FROM access WHERE app=?", (app,))]
        return [dict(r) for r in self._q("SELECT * FROM access")]

    def set_access(self, app: str, rules: list[tuple[str, int]]) -> None:
        """Replace the access list of an app: [('all', 0) | ('group', id) | ('user', tg_id), ...]."""
        with self._lock:
            self._conn.execute("BEGIN")
            self._conn.execute("DELETE FROM access WHERE app=?", (app,))
            self._conn.executemany("INSERT OR IGNORE INTO access VALUES (?,?,?)", [(app, k, t) for k, t in rules])
            self._conn.execute("COMMIT")

    def visibility_rules(self, app: str | None = None) -> list[dict]:
        if app:
            return [dict(r) for r in self._q("SELECT * FROM store_visibility WHERE app=?", (app,))]
        return [dict(r) for r in self._q("SELECT * FROM store_visibility")]

    def set_visibility(self, app: str, rules: list[tuple[str, int]]) -> None:
        """Who sees an app in the store: [('all', 0) | ('group', id) | ('user', tg_id)]; none = everybody sees it."""
        with self._lock:
            self._conn.execute("BEGIN")
            self._conn.execute("DELETE FROM store_visibility WHERE app=?", (app,))
            self._conn.executemany("INSERT OR IGNORE INTO store_visibility VALUES (?,?,?)", [(app, k, t) for k, t in rules])
            self._conn.execute("COMMIT")

    def acquire_rules(self, app: str | None = None) -> list[dict]:
        if app:
            return [dict(r) for r in self._q("SELECT * FROM store_acquire WHERE app=?", (app,))]
        return [dict(r) for r in self._q("SELECT * FROM store_acquire")]

    def set_acquire(self, app: str, rules: list[tuple[str, int]]) -> None:
        """Who may get an app in the store (buy it, or take it for free onto their account)."""
        with self._lock:
            self._conn.execute("BEGIN")
            self._conn.execute("DELETE FROM store_acquire WHERE app=?", (app,))
            self._conn.executemany("INSERT OR IGNORE INTO store_acquire VALUES (?,?,?)", [(app, k, t) for k, t in rules])
            self._conn.execute("COMMIT")

    def may_get(self, app: str, tg_id: int, priced: bool, rules: list[dict] | None = None, groups: set | None = None) -> bool:
        """Nobody listed: a paid app may be bought by whoever sees it, a free one may not be taken (it shows a lock)."""
        rules = self.acquire_rules(app) if rules is None else rules
        if not rules:
            return priced
        groups = set(self.user_groups(tg_id)) if groups is None else groups
        return any(r["kind"] == "all" or (r["kind"] == "group" and r["target"] in groups) or (r["kind"] == "user" and r["target"] == tg_id) for r in rules)

    def sees(self, app: str, tg_id: int, rules: list[dict] | None = None, groups: set | None = None) -> bool:
        rules = self.visibility_rules(app) if rules is None else rules
        if not rules:
            return True
        groups = set(self.user_groups(tg_id)) if groups is None else groups
        return any(r["kind"] == "all" or (r["kind"] == "group" and r["target"] in groups) or (r["kind"] == "user" and r["target"] == tg_id) for r in rules)

    def can_use(self, app: str, tg_id: int) -> bool:
        groups = self.user_groups(tg_id)
        marks = ",".join("?" * len(groups)) or "NULL"
        row = self._q(f"SELECT 1 FROM access WHERE app=? AND (kind='all' OR (kind='user' AND target=?) "
                      f"OR (kind='group' AND target IN ({marks}))) LIMIT 1", (app, tg_id, *groups))
        return bool(row)

    # --- installed apps ----------------------------------------------------------
    def installed(self, tg_id: int) -> list[str]:
        return [r[0] for r in self._q("SELECT app FROM installed WHERE tg_id=? ORDER BY position, app", (tg_id,))]

    def install(self, tg_id: int, app: str) -> None:
        pos = self._q("SELECT COALESCE(MAX(position), 0) + 1 FROM installed WHERE tg_id=?", (tg_id,))[0][0]
        self._q("INSERT OR IGNORE INTO installed VALUES (?,?,?)", (tg_id, app, pos))

    def uninstall(self, tg_id: int, app: str) -> None:
        self._q("DELETE FROM installed WHERE tg_id=? AND app=?", (tg_id, app))

    def reorder(self, tg_id: int, apps: list[str]) -> None:
        for i, app in enumerate(apps):
            self._q("UPDATE installed SET position=? WHERE tg_id=? AND app=?", (i, tg_id, app))

    # --- invites & single sign-on --------------------------------------------------
    def create_invite(self, code: str, group_id: int | None, uses: int, ttl: int, by: int) -> None:
        now = int(time.time())
        self._q("INSERT INTO invites VALUES (?,?,?,?,?,?)", (code, group_id, uses, now + ttl, by, now))

    def use_invite(self, code: str) -> dict | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM invites WHERE code=? AND uses_left>0 AND expires_at>?",
                                     (code, int(time.time()))).fetchone()
            if not row:
                return None
            self._conn.execute("UPDATE invites SET uses_left=uses_left-1 WHERE code=?", (code,))
            return dict(row)

    def invites(self) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM invites WHERE uses_left>0 AND expires_at>? "
                                         "ORDER BY created_at DESC", (int(time.time()),))]

    def delete_invite(self, code: str) -> None:
        self._q("DELETE FROM invites WHERE code=?", (code,))

    def create_sso(self, token_hash: str, tg_id: int, host: str, ttl: int = 60, audit_by: int | None = None) -> None:
        self._q("INSERT INTO sso(token_hash, tg_id, host, expires_at, audit_by) VALUES (?,?,?,?,?)",
                (token_hash, tg_id, host, int(time.time()) + ttl, audit_by))

    def use_sso(self, token_hash: str, host: str) -> tuple[int, int | None] | None:
        with self._lock:
            now = int(time.time())
            row = self._conn.execute("SELECT tg_id, audit_by FROM sso WHERE token_hash=? AND host=? AND expires_at>?",
                                     (token_hash, host, now)).fetchone()
            self._conn.execute("DELETE FROM sso WHERE token_hash=? OR expires_at<?", (token_hash, now))
            return (row[0], row[1]) if row else None

    # --- docs (generic per-user storage of built-in apps) ---------------------------------
    def docs(self, app: str, owner: int, coll: str, limit: int = 2000) -> list[dict]:
        rows = self._q("SELECT id, data, created_at, updated_at FROM docs WHERE app=? AND owner=? AND coll=? "
                       "ORDER BY updated_at DESC LIMIT ?", (app, owner, coll, limit))
        return [dict(r) for r in rows]

    def doc(self, app: str, owner: int, coll: str, doc_id: str) -> dict | None:
        return self._one("SELECT id, data, created_at, updated_at FROM docs WHERE app=? AND owner=? AND coll=? AND id=?",
                         (app, owner, coll, doc_id))

    def count_docs(self, app: str, owner: int) -> int:
        return self._q("SELECT COUNT(*) FROM docs WHERE app=? AND owner=?", (app, owner))[0][0]

    def put_doc(self, app: str, owner: int, coll: str, doc_id: str, data: str) -> None:
        now = int(time.time())
        self._q("INSERT INTO docs VALUES (?,?,?,?,?,?,?) ON CONFLICT(app, owner, coll, id) "
                "DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at",
                (app, owner, coll, doc_id, data, now, now))

    def delete_doc(self, app: str, owner: int, coll: str, doc_id: str) -> bool:
        with self._lock:
            return self._conn.execute("DELETE FROM docs WHERE app=? AND owner=? AND coll=? AND id=?",
                                      (app, owner, coll, doc_id)).rowcount == 1

    def app_usage(self, app: str, owner: int) -> dict:
        """What an app keeps for one user: documents and (Drive / Music) files."""
        files = self._q("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE owner=? AND kind=?", (owner, app))[0] \
            if app in FILE_APPS else self._q("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE owner=? AND kind='drive' AND (folder=? OR folder LIKE ? ESCAPE '!')",
                                             (owner, APP_FOLDERS[app], _like_prefix(APP_FOLDERS[app])))[0] if app in APP_FOLDERS else (0, 0)
        secrets = self._q("SELECT COUNT(*) FROM user_secrets WHERE owner=?", (owner,))[0][0] if app == "ai" else \
            self._q("SELECT COUNT(*) FROM mail_accounts WHERE owner=?", (owner,))[0][0] if app == "mail" else 0
        return {"docs": self.count_docs(app, owner), "files": files[0], "bytes": files[1], "keys": secrets}

    def purge_app(self, app: str, owner: int) -> list[str]:
        """Delete everything an app keeps for one user; returns ids of deleted files (for the cache)."""
        ids = [r[0] for r in self._q("SELECT id FROM files WHERE owner=? AND kind=?", (owner, app))] if app in FILE_APPS else \
            [r[0] for r in self._q("SELECT id FROM files WHERE owner=? AND kind='drive' AND (folder=? OR folder LIKE ? ESCAPE '!')",
                                    (owner, APP_FOLDERS[app], _like_prefix(APP_FOLDERS[app])))] if app in APP_FOLDERS else []
        with self._lock:
            c = self._conn
            c.execute("BEGIN")
            c.execute("DELETE FROM docs WHERE app=? AND owner=?", (app, owner))
            if ids:
                c.executemany("DELETE FROM files WHERE owner=? AND id=?", [(owner, i) for i in ids])
            if app == "ai":
                c.execute("DELETE FROM user_secrets WHERE owner=?", (owner,))
            if app == "mail":
                c.execute("DELETE FROM mail_accounts WHERE owner=?", (owner,))
            c.execute("COMMIT")
        return ids

    def all_docs(self, app: str, coll: str) -> list[dict]:
        """Every user's docs of one collection (used by the reminder scanner)."""
        return [dict(r) for r in self._q("SELECT owner, id, data FROM docs WHERE app=? AND coll=?", (app, coll))]

    # --- user secrets (AI keys; encrypted by the caller) -------------------------------------
    def secrets_of(self, owner: int) -> list[dict]:
        rows = self._q("SELECT name, provider, model, hint, is_default, created_at FROM user_secrets WHERE owner=? "
                       "ORDER BY is_default DESC, name", (owner,))
        return [dict(r) for r in rows]

    def secret_blob(self, owner: int, name: str | None) -> dict | None:
        if name:
            return self._one("SELECT * FROM user_secrets WHERE owner=? AND name=?", (owner, name))
        return self._one("SELECT * FROM user_secrets WHERE owner=? ORDER BY is_default DESC, created_at LIMIT 1", (owner,))

    def put_secret(self, owner: int, name: str, provider: str, model: str, hint: str, blob: bytes,
                   default: bool) -> None:
        with self._lock:
            self._conn.execute("BEGIN")
            if default:
                self._conn.execute("UPDATE user_secrets SET is_default=0 WHERE owner=?", (owner,))
            self._conn.execute("INSERT INTO user_secrets VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner, name) DO UPDATE SET "
                               "provider=excluded.provider, model=excluded.model, hint=excluded.hint, "
                               "ciphertext=excluded.ciphertext, is_default=excluded.is_default",
                               (owner, name, provider, model, hint, blob, int(default), int(time.time())))
            self._conn.execute("COMMIT")

    def set_secret_model(self, owner: int, name: str, model: str) -> None:
        self._q("UPDATE user_secrets SET model=? WHERE owner=? AND name=?", (model, owner, name))

    def set_default_secret(self, owner: int, name: str) -> None:
        self._q("UPDATE user_secrets SET is_default=(name=?) WHERE owner=?", (name, owner))

    def delete_secret(self, owner: int, name: str) -> None:
        self._q("DELETE FROM user_secrets WHERE owner=? AND name=?", (owner, name))

    # --- files stored in Telegram ------------------------------------------------------
    FILE_COLS = ("id", "owner", "kind", "name", "size", "mime", "folder", "tg_file_id", "tg_unique_id", "meta",
                 "public", "created_at")

    def add_file(self, row: dict) -> None:
        row = {"size": 0, "mime": "", "folder": "", "tg_unique_id": "", "meta": "{}", "public": 0,
               "created_at": int(time.time()), **row}
        self._q(f"INSERT INTO files({', '.join(self.FILE_COLS)}) VALUES ({', '.join('?' * len(self.FILE_COLS))})",
                tuple(row[c] for c in self.FILE_COLS))

    def files(self, owner: int, kind: str) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM files WHERE owner=? AND kind=? ORDER BY created_at DESC",
                                         (owner, kind))]

    def file(self, file_id: str) -> dict | None:
        return self._one("SELECT * FROM files WHERE id=?", (file_id,))

    def update_file(self, file_id: str, owner: int, **fields) -> None:
        allowed = {k: v for k, v in fields.items() if k in ("name", "folder", "meta", "public", "kind")}
        if allowed:
            self._q(f"UPDATE files SET {', '.join(f'{k}=?' for k in allowed)} WHERE id=? AND owner=?",
                    (*allowed.values(), file_id, owner))

    def delete_file(self, file_id: str, owner: int) -> None:
        self._q("DELETE FROM files WHERE id=? AND owner=?", (file_id, owner))

    def rename_folder(self, owner: int, old: str, new: str) -> None:
        """Move a folder (and everything below it) in one go; folders are just path prefixes."""
        where = "WHERE owner=? AND kind='drive' AND (folder=? OR folder LIKE ? ESCAPE '!')"
        if new:
            self._q(f"UPDATE files SET folder=? || substr(folder, ?) {where}", (new, len(old) + 1, owner, old, _like_prefix(old)))
        else:  # move to the root
            self._q(f"UPDATE files SET folder=CASE WHEN folder=? THEN '' ELSE substr(folder, ?) END {where}",
                    (old, len(old) + 2, owner, old, _like_prefix(old)))

    def files_usage(self, owner: int) -> int:
        return self._q("SELECT COALESCE(SUM(size), 0) FROM files WHERE owner=?", (owner,))[0][0]

    # --- sites ---------------------------------------------------------------------
    def site_by_owner(self, owner: int) -> dict | None:
        return self._one("SELECT * FROM sites WHERE owner=?", (owner,))

    def site(self, slug: str) -> dict | None:
        return self._one("SELECT * FROM sites WHERE slug=?", (slug,))

    def sites(self, status: str | None = None) -> list[dict]:
        if status:
            return [dict(r) for r in self._q("SELECT * FROM sites WHERE status=? ORDER BY updated_at DESC", (status,))]
        return [dict(r) for r in self._q("SELECT * FROM sites ORDER BY updated_at DESC")]

    def create_site(self, slug: str, owner: int, draft: str, status: str) -> None:
        now = int(time.time())
        self._q("INSERT INTO sites(slug, owner, status, draft, created_at, updated_at) VALUES (?,?,?,?,?,?)",
                (slug, owner, status, draft, now, now))

    def save_site_draft(self, owner: int, draft: str) -> None:
        self._q("UPDATE sites SET draft=?, updated_at=? WHERE owner=?", (draft, int(time.time()), owner))

    def publish_site(self, owner: int) -> None:
        now = int(time.time())
        self._q("UPDATE sites SET published=draft, published_at=?, updated_at=? WHERE owner=?", (now, now, owner))

    def set_site_status(self, slug: str, status: str) -> None:
        self._q("UPDATE sites SET status=?, updated_at=? WHERE slug=?", (status, int(time.time()), slug))

    def posts(self, site: str, published_only: bool = False) -> list[dict]:
        q = "SELECT * FROM posts WHERE site=?" + (" AND status='published'" if published_only else "")
        return [dict(r) for r in self._q(q + " ORDER BY COALESCE(published_at, created_at) DESC", (site,))]

    def post(self, site: str, post_id: str) -> dict | None:
        return self._one("SELECT * FROM posts WHERE site=? AND id=?", (site, post_id))

    def post_by_slug(self, site: str, slug: str) -> dict | None:
        return self._one("SELECT * FROM posts WHERE site=? AND slug=? AND status='published'", (site, slug))

    def put_post(self, site: str, post_id: str, slug: str, data: str, status: str) -> None:
        now = int(time.time())
        self._q("INSERT INTO posts(id, site, slug, data, status, published_at, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, data=excluded.data, "
                "status=excluded.status, updated_at=excluded.updated_at, "
                "published_at=COALESCE(posts.published_at, excluded.published_at) WHERE posts.site=excluded.site",
                (post_id, site, slug, data, status, now if status == "published" else None, now, now))

    def delete_post(self, site: str, post_id: str) -> None:
        self._q("DELETE FROM posts WHERE site=? AND id=?", (site, post_id))

    # --- analytics (no cookies, no IPs stored; daily-salted visitor hash) -----------------------
    def hit(self, site: str, day: str, path: str, vhash: str, ref: str, lang: str) -> None:
        self._q("INSERT INTO pageviews VALUES (?,?,?,1) ON CONFLICT(site, day, path) DO UPDATE SET views=views+1",
                (site, day, path[:200]))
        self._q("INSERT OR IGNORE INTO visitors VALUES (?,?,?,?,?)", (site, day, vhash, ref[:100], lang))

    def stats(self, site: str, since_day: str) -> dict:
        days = [dict(r) for r in self._q(
            "SELECT p.day, SUM(p.views) AS views, (SELECT COUNT(*) FROM visitors v WHERE v.site=p.site AND v.day=p.day) "
            "AS visitors FROM pageviews p WHERE p.site=? AND p.day>=? GROUP BY p.day ORDER BY p.day", (site, since_day))]
        pages = [dict(r) for r in self._q("SELECT path, SUM(views) AS views FROM pageviews WHERE site=? AND day>=? "
                                          "GROUP BY path ORDER BY views DESC LIMIT 20", (site, since_day))]
        refs = [dict(r) for r in self._q("SELECT ref, COUNT(*) AS visitors FROM visitors WHERE site=? AND day>=? "
                                         "AND ref!='' GROUP BY ref ORDER BY visitors DESC LIMIT 20", (site, since_day))]
        langs = [dict(r) for r in self._q("SELECT lang, COUNT(*) AS visitors FROM visitors WHERE site=? AND day>=? "
                                          "GROUP BY lang ORDER BY visitors DESC", (site, since_day))]
        return {"days": days, "pages": pages, "refs": refs, "langs": langs}

    # --- load journal ---------------------------------------------------------------------
    def record_load(self, ts: int, rows: list[tuple[str, int, float, int]], system: tuple[float, float, float] | None) -> None:
        with self._lock:
            self._conn.executemany("INSERT OR REPLACE INTO load VALUES (?,?,?,?,?)",
                                   [(unit, ts, active, cpu, rss) for unit, active, cpu, rss in rows])
            if system:
                self._conn.execute("INSERT OR REPLACE INTO sysload VALUES (?,?,?,?)", (ts, *system))

    def service_stats(self, unit: str, since_heat: int) -> dict:
        tot = self._one("SELECT MIN(ts) AS first, MAX(ts) AS last, COUNT(*) AS minutes, COALESCE(SUM(active), 0) AS up, "
                        "COALESCE(SUM(cpu), 0) / 100.0 / 60 AS cpu_hours, "
                        "COALESCE(SUM(CASE WHEN active THEN rss ELSE 0 END), 0) / 1073741824.0 / 60 AS gb_hours, "
                        "COALESCE(MAX(cpu), 0) AS peak_cpu, COALESCE(MAX(rss), 0) AS peak_rss FROM load WHERE unit=?", (unit,))
        heat = [dict(r) for r in self._q(
            "SELECT CAST(strftime('%w', ts, 'unixepoch', 'localtime') AS INT) AS d, "
            "CAST(strftime('%H', ts, 'unixepoch', 'localtime') AS INT) AS h, AVG(cpu) AS cpu, AVG(rss) AS rss "
            "FROM load WHERE unit=? AND ts>=? AND active=1 GROUP BY d, h", (unit, since_heat))]
        day = [dict(r) for r in self._q(
            "SELECT (ts / 3600) * 3600 AS hour, AVG(cpu) AS cpu, AVG(rss) AS rss, MIN(active) AS up "
            "FROM load WHERE unit=? AND ts>=? GROUP BY hour ORDER BY hour", (unit, int(time.time()) - 86400))]
        return {"totals": tot, "heat": heat, "day": day}

    # --- account transfer / bans -------------------------------------------------------------
    def set_ban(self, tg_id: int, reason: str) -> None:
        self.set_status(tg_id, "blocked")
        self._q("UPDATE users SET ban_reason=? WHERE tg_id=?", (reason[:300], tg_id))

    # --- store: prices, entitlements (buy = forever, sub = until a date), payments ------------
    def app_price(self, app: str) -> dict | None:
        return self._one("SELECT * FROM app_prices WHERE app=?", (app,))

    def app_prices(self) -> dict[str, dict]:
        return {r["app"]: dict(r) for r in self._q("SELECT * FROM app_prices")}

    def set_app_price(self, app: str, buy: int, sub: int, sub_only: bool, listed: bool) -> None:
        self._q("INSERT INTO app_prices VALUES (?,?,?,?,?) ON CONFLICT(app) DO UPDATE SET buy=excluded.buy, sub=excluded.sub, "
                "sub_only=excluded.sub_only, listed=excluded.listed", (app, buy, sub, int(sub_only), int(listed)))

    def entitlements(self, tg_id: int) -> dict[str, dict]:
        """app -> the best valid entitlement (forever beats a date, a later date beats an earlier one)."""
        now, out = int(time.time()), {}
        for r in self._q("SELECT * FROM entitlements WHERE tg_id=? AND (until IS NULL OR until>?)", (tg_id, now)):
            r = dict(r)
            best = out.get(r["app"])
            if best is None or best["until"] is not None and (r["until"] is None or r["until"] > best["until"]):
                out[r["app"]] = r
        return out

    ORG_APPS = ("chat", "calendar", "work")      # what every member of a working company gets for its space

    def org_grants(self, tg_id: int, app: str) -> bool:
        """A member of a company may use the company's things: its chats / calendar / Work, and business apps the owner pays for."""
        for owner, comp in self._q("SELECT o.owner, o.comp FROM org_members m JOIN orgs o ON o.id=m.org WHERE m.tg_id=?", (tg_id,)):
            if not (comp or self.entitled(owner, "business")):
                continue
            if app in self.ORG_APPS:
                return True
            if owner != tg_id and (app.startswith("biz_") or self.store_meta().get(app, {}).get("tab") == "business") and (comp or self.entitled(owner, app)):
                return True
        return False

    def entitled(self, tg_id: int, app: str) -> bool:
        return bool(self._q("SELECT 1 FROM entitlements WHERE tg_id=? AND app=? AND (until IS NULL OR until>?) LIMIT 1",
                            (tg_id, app, int(time.time()))))

    def grant(self, tg_id: int, app: str, kind: str, until: int | None, charge_id: str = "", by: int | None = None) -> None:
        self._q("INSERT INTO entitlements(tg_id, app, kind, until, charge_id, granted_by, canceled, created_at) VALUES (?,?,?,?,?,?,0,?) "
                "ON CONFLICT(tg_id, app, kind) DO UPDATE SET until=excluded.until, charge_id=excluded.charge_id, "
                "granted_by=excluded.granted_by, canceled=0", (tg_id, app, kind, until, charge_id, by, int(time.time())))

    def revoke(self, tg_id: int, app: str) -> None:
        self._q("DELETE FROM entitlements WHERE tg_id=? AND app=?", (tg_id, app))

    def set_sub_canceled(self, tg_id: int, app: str, canceled: bool) -> None:
        self._q("UPDATE entitlements SET canceled=? WHERE tg_id=? AND app=? AND kind='sub'", (int(canceled), tg_id, app))

    def add_payment(self, charge_id: str, tg_id: int, app: str, kind: str, stars: int, recurring: bool) -> bool:
        """False if this charge was already recorded (Telegram may deliver an update twice)."""
        with self._lock:
            cur = self._conn.execute("INSERT OR IGNORE INTO payments VALUES (?,?,?,?,?,?,?)",
                                     (charge_id, tg_id, app, kind, stars, int(time.time()), int(recurring)))
            return cur.rowcount == 1

    def payments(self, limit: int = 200) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM payments ORDER BY ts DESC LIMIT ?", (limit,))]

    def user_payments(self, tg_id: int, limit: int = 100) -> list[dict]:
        return [dict(r) for r in self._q("SELECT app, kind, stars, ts, recurring FROM payments WHERE tg_id=? ORDER BY ts DESC LIMIT ?",
                                         (tg_id, limit))]

    def user_entitlements_all(self, tg_id: int) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM entitlements WHERE tg_id=? ORDER BY app", (tg_id,))]

    # --- mail accounts (Mail app) -------------------------------------------------------------
    def mail_accounts(self, owner: int) -> list[dict]:
        return [{"id": r["id"], **json.loads(r["data"])} for r in self._q("SELECT id, data FROM mail_accounts WHERE owner=? ORDER BY created_at", (owner,))]

    def mail_account(self, acc_id: str, owner: int) -> tuple[dict, bytes] | None:
        r = self._one("SELECT id, data, ciphertext FROM mail_accounts WHERE id=? AND owner=?", (acc_id, owner))
        return ({"id": r["id"], **json.loads(r["data"])}, r["ciphertext"]) if r else None

    def all_mail_accounts(self) -> list[dict]:
        return [{"id": r["id"], "owner": r["owner"], **json.loads(r["data"])} for r in self._q("SELECT id, owner, data FROM mail_accounts")]

    def put_mail_account(self, acc_id: str, owner: int, data: dict, ciphertext: bytes | None = None) -> None:
        data = {k: v for k, v in data.items() if k not in ("id", "owner")}
        if ciphertext is None:
            self._q("UPDATE mail_accounts SET data=? WHERE id=? AND owner=?", (json.dumps(data, ensure_ascii=False), acc_id, owner))
        else:
            self._q("INSERT INTO mail_accounts VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, ciphertext=excluded.ciphertext "
                    "WHERE mail_accounts.owner=excluded.owner", (acc_id, owner, json.dumps(data, ensure_ascii=False), ciphertext, int(time.time())))

    def delete_mail_account(self, acc_id: str, owner: int) -> None:
        self._q("DELETE FROM mail_accounts WHERE id=? AND owner=?", (acc_id, owner))

    # --- store pages & link apps -----------------------------------------------------------
    def store_meta(self) -> dict[str, dict]:
        return {r["app"]: json.loads(r["data"]) for r in self._q("SELECT app, data FROM store_meta")}

    def set_store_meta(self, app: str, data: dict) -> None:
        self._q("INSERT INTO store_meta VALUES (?,?,?) ON CONFLICT(app) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at",
                (app, json.dumps(data, ensure_ascii=False), int(time.time())))

    def custom_apps(self) -> list[dict]:
        return [{"id": r["id"], **json.loads(r["data"])} for r in self._q("SELECT id, data FROM custom_apps ORDER BY created_at")]

    def put_custom_app(self, app_id: str, data: dict) -> None:
        self._q("INSERT INTO custom_apps VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
                (app_id, json.dumps(data, ensure_ascii=False), int(time.time())))

    def delete_custom_app(self, app_id: str) -> None:
        with self._lock:
            c = self._conn
            c.execute("BEGIN")
            for sql in ("DELETE FROM custom_apps WHERE id=?", "DELETE FROM store_meta WHERE app=?", "DELETE FROM access WHERE app=?",
                        "DELETE FROM installed WHERE app=?", "DELETE FROM app_prices WHERE app=?"):
                c.execute(sql, (app_id,))
            c.execute("COMMIT")

    def user_rule(self, app: str, tg_id: int, on: bool) -> None:
        """Personal access to one app (kind 'user'), next to group / everyone rules."""
        if on:
            self._q("INSERT OR IGNORE INTO access VALUES (?,?,?)", (app, "user", tg_id))
        else:
            self._q("DELETE FROM access WHERE app=? AND kind='user' AND target=?", (app, tg_id))

    def transfer_user(self, old: int, new: int) -> None:
        """Move everything of `old` to `new` (the same person on a new Telegram account). Secrets are re-keyed by the
        caller (they are bound to the owner id). The old row keeps no data and is marked 'merged'."""
        o = self.get_user(old)
        with self._lock:
            c = self._conn
            c.execute("BEGIN")
            for sql in ("UPDATE docs SET owner=? WHERE owner=?", "UPDATE files SET owner=? WHERE owner=?",
                        "UPDATE OR IGNORE installed SET tg_id=? WHERE tg_id=?", "UPDATE OR IGNORE group_members SET tg_id=? WHERE tg_id=?",
                        "UPDATE OR IGNORE chat_members SET tg_id=? WHERE tg_id=?", "UPDATE chat_messages SET tg_id=? WHERE tg_id=?",
                        "UPDATE chats SET owner=? WHERE owner=?", "UPDATE sites SET owner=? WHERE owner=?",
                        "UPDATE OR IGNORE entitlements SET tg_id=? WHERE tg_id=?"):
                c.execute(sql, (new, old))
            c.execute("UPDATE OR IGNORE access SET target=? WHERE kind='user' AND target=?", (new, old))
            c.execute("DELETE FROM sessions WHERE tg_id=?", (old,))
            yid = o.get("yanos_id")
            c.execute("UPDATE users SET yanos_id=NULL, status='merged', updated_at=? WHERE tg_id=?", (int(time.time()), old))
            c.execute("UPDATE users SET yanos_id=COALESCE(?, yanos_id), real_first=?, real_last=?, nickname=?, bio=?, lang_pref=?, "
                      "status='approved', updated_at=? WHERE tg_id=?",
                      (yid, o.get("real_first", ""), o.get("real_last", ""), o.get("nickname", ""), o.get("bio", ""),
                       o.get("lang_pref", ""), int(time.time()), new))
            c.execute("COMMIT")

    def move_secrets(self, old: int, new: int, rekey) -> int:
        rows = self._q("SELECT * FROM user_secrets WHERE owner=?", (old,))
        for r in rows:
            r = dict(r)
            self._q("INSERT OR REPLACE INTO user_secrets VALUES (?,?,?,?,?,?,?,?)",
                    (new, r["name"], r["provider"], r["model"], r["hint"], rekey(r["ciphertext"]), r["is_default"], r["created_at"]))
        self._q("DELETE FROM user_secrets WHERE owner=?", (old,))
        return len(rows)
