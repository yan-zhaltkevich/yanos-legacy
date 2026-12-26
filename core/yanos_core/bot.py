"""The single YanOS bot (long polling).

Policy: a first /start from an unknown person creates a join request for the owner (approve into a group /
reject / block) and the person gets one "request sent" message in their language; after that the bot is silent
until approval. An invite link (/start inv_<code>) approves at once. Approved users get the launcher; files they
send to the bot land in their Drive / Music. Owner gets admin commands and alerts.
The token never reaches logs: httpx logging is muted in __main__ and every error text is redacted.
"""
from __future__ import annotations

import asyncio
import json
import secrets
import logging
import time

import httpx

from . import fmt, i18n
from .apps import catalogue, price_of
from .config import Config
from .db import DB
from .files import file_row_from_incoming
from .fmt import esc
from .metrics import Metrics
from .projects import Ctl, Registry, read_releases
from .security import new_token

log = logging.getLogger("yanos.bot")

NOTIFY_LIMIT_PER_HOUR = 10
OWNER_COMMANDS = [
    ("status", "Состояние Pi и проектов"),
    ("projects", "Список проектов"),
    ("restart", "Перезапустить проект: /restart имя"),
    ("stop", "Остановить проект: /stop имя"),
    ("run", "Запустить проект: /run имя"),
    ("logs", "Логи проекта: /logs имя"),
    ("requests", "Заявки на доступ"),
    ("releases", "Релизы и обновления"),
    ("update", "Проверить обновления сейчас"),
    ("rollback", "Откатить на предыдущий релиз"),
    ("admin", "Открыть YanOS и админку"),
    ("invite", "Одноразовое приглашение"),
    ("upload", "Загрузить файлы в Диск"),
]


class BotError(Exception):
    pass


class Bot:
    def __init__(self, cfg: Config, db: DB, registry: Registry, ctl: Ctl, metrics: Metrics | None = None):
        self.cfg, self.db, self.registry, self.ctl, self.metrics = cfg, db, registry, ctl, metrics
        self.reply_hooks: list = []          # async (user, text, ref) -> bool, see on_reply
        from .uploadmode import UploadMode
        self.upload_mode = UploadMode(self, db)   # Drive+: /upload, files go straight into a chosen folder
        self._cmds_done: set[int] = set()
        self.dev_decide = self.dev_grant = None                    # Devs.decide: a submission published or sent back from the buttons         # people whose command menu was set since the start
        self.enabled = bool(cfg.bot_token)
        self._client: httpx.AsyncClient | None = None
        self._notify_times: list[float] = []
        self._suppressed = 0

    @property
    def launcher_url(self) -> str:
        return f"https://{self.cfg.launcher}/"

    def open_button(self, lang: str) -> dict:
        return {"inline_keyboard": [[{"text": i18n.t("bot.open", lang), "web_app": {"url": self.launcher_url}}]]}

    async def set_menu(self, chat_id: int) -> None:
        try:
            await self.api("setChatMenuButton", chat_id=chat_id, menu_button={
                "type": "web_app", "text": "YanOS", "web_app": {"url": self.launcher_url}})
        except BotError as e:
            log.warning("menu button: %s", e)

    # --- Bot API ---------------------------------------------------------------
    @property
    def client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(base_url=f"https://api.telegram.org/bot{self.cfg.bot_token}/",
                                             timeout=httpx.Timeout(70, connect=10))
        return self._client

    def _redact(self, text: str) -> str:
        return text.replace(self.cfg.bot_token, "***") if self.cfg.bot_token else text

    async def api(self, method: str, **params) -> object:
        try:
            r = await self.client.post(method, json={k: v for k, v in params.items() if v is not None})
            data = r.json()
        except (httpx.HTTPError, ValueError) as e:
            raise BotError(self._redact(f"{method}: {type(e).__name__}: {e}")) from None
        if not data.get("ok"):
            raise BotError(self._redact(f"{method}: {data.get('error_code')} {data.get('description')}"))
        return data["result"]

    async def send_get(self, chat_id: int, text: str, **kw) -> int | None:
        """Like send(), returns the id of the sent message (to recognise a Reply to it later)."""
        try:
            r = await self.api("sendMessage", chat_id=chat_id, text=text[:4096], parse_mode="HTML",
                               link_preview_options={"is_disabled": True}, **kw)
            return r.get("message_id") if isinstance(r, dict) else None
        except BotError as e:
            log.warning("send failed: %s", e)
            return None

    async def notify_user(self, uid: int, text: str, *, title: str = "YanOS", url: str = "/", reply_markup=None) -> int | None:
        """A notification for a person: Telegram, the device (Web Push), or both — as they chose in Settings.
        Returns the Telegram message id (for Reply), None when it went to the device only."""
        import html as _html
        import re as _re
        push = getattr(self, "push", None)
        mode = push.mode(uid) if push else "tg"
        if push and mode != "tg" and push.subs(uid):
            push.later(uid, title, _html.unescape(_re.sub(r"<[^>]+>", "", text)).split("\n\n")[0], url)
            if mode == "push":
                return None
        return await self.send_get(uid, text, reply_markup=reply_markup)

    async def on_reply(self, user: dict, msg: dict) -> bool:
        """A Reply to one of our notifications (a chat message, a letter): hand it to the app that sent it."""
        ref_id = (msg.get("reply_to_message") or {}).get("message_id")
        text = (msg.get("text") or "").strip()
        raw = self.db.kv_get(f"reply:{user['tg_id']}:{ref_id}") if ref_id else None
        if not raw or not text:
            return False
        ref = json.loads(raw)
        lang = i18n.user_lang(user)
        for hook in self.reply_hooks:
            try:
                ok = await hook(user, text, ref)
            except Exception:  # noqa: BLE001
                log.exception("reply hook failed")
                ok = False
            if ok:
                await self.send(user["tg_id"], i18n.t("bot.reply_sent", lang), reply_to_message_id=msg.get("message_id"))
                return True
        await self.send(user["tg_id"], i18n.t("bot.reply_failed", lang), reply_to_message_id=msg.get("message_id"))
        return True

    async def send(self, chat_id: int, text: str, **kw) -> None:
        try:
            await self.api("sendMessage", chat_id=chat_id, text=text[:4096], parse_mode="HTML",
                           link_preview_options={"is_disabled": True}, **kw)
        except BotError as e:
            log.warning("send failed: %s", e)

    async def notify(self, text: str) -> None:
        """Alert to the owner (used by metrics and other subsystems)."""
        if self.enabled:
            await self.send(self.cfg.owner_id, text)

    # --- lifecycle -------------------------------------------------------------
    async def setup(self) -> None:
        owner_scope = {"type": "chat", "chat_id": self.cfg.owner_id}
        await self.api("setMyCommands", commands=[{"command": c, "description": d} for c, d in OWNER_COMMANDS],
                       scope=owner_scope)
        await self.api("deleteMyCommands")  # default scope: nothing for strangers
        await self.set_menu(self.cfg.owner_id)
        for lang in i18n.LANGS:  # profile texts in every language (Telegram picks the user's)
            code = None if lang == i18n.DEFAULT else lang
            try:
                await self.api("setMyDescription", description=i18n.t("bot.description", lang), language_code=code)
                await self.api("setMyShortDescription", short_description=i18n.t("bot.short_description", lang),
                               language_code=code)
            except BotError as e:
                log.warning("bot description (%s): %s", lang, e)

    async def run(self) -> None:
        if not self.enabled:
            log.warning("BOT_TOKEN is not set — bot disabled (set it: sudo yanos-set-secret core BOT_TOKEN)")
            return
        while True:
            try:
                await self.setup()
                break
            except BotError as e:
                log.error("bot setup failed: %s", e)
                await asyncio.sleep(30)
        offset = int(self.db.kv_get("bot_offset", "0") or 0)
        log.info("bot polling started")
        while True:
            try:
                updates = await self.api("getUpdates", offset=offset, timeout=50,
                                         allowed_updates=["message", "callback_query", "my_chat_member", "pre_checkout_query"])
            except BotError as e:
                log.warning("getUpdates: %s", e)
                await asyncio.sleep(5)
                continue
            for upd in updates:
                offset = upd["update_id"] + 1
                try:
                    await self.handle(upd)
                except Exception:
                    log.exception("update %s failed", upd.get("update_id"))
            if updates:
                self.db.kv_set("bot_offset", str(offset))

    # --- routing ---------------------------------------------------------------
    async def handle(self, upd: dict) -> None:
        if "callback_query" in upd:
            return await self.on_callback(upd["callback_query"])
        if "my_chat_member" in upd:
            return await self.on_chat_member(upd["my_chat_member"])
        if "pre_checkout_query" in upd:
            return await self.on_pre_checkout(upd["pre_checkout_query"])
        msg = upd.get("message") or {}
        if msg.get("successful_payment") and msg.get("from"):
            return await self.on_paid(msg["from"], msg["successful_payment"])
        frm, chat = msg.get("from"), msg.get("chat", {})
        if not frm or chat.get("type") != "private" or frm.get("is_bot"):
            return
        text = (msg.get("text") or "").strip()
        uid = frm["id"]
        has_file = any(k in msg for k in ("document", "audio", "photo", "video"))
        if text and not text.startswith("/") and self.upload_mode.naming(uid):     # the name of a new upload folder
            return await self.upload_mode.new_folder(self.db.get_user(uid), msg)

        if uid == self.cfg.owner_id:
            self.db.touch_user(frm, status="approved")
            if has_file:
                return await self.on_file(self.db.get_user(uid), msg)
            if msg.get("reply_to_message") and (await self.owner_reply(msg) or await self.on_reply(self.db.get_user(uid), msg)):
                return
            return await self.on_owner(frm, text)

        user = self.db.get_user(uid)
        if user is None:
            if text.startswith("/start"):
                arg = text.split(maxsplit=1)[1] if " " in text else ""
                invite = self.db.use_invite(arg[4:]) if arg.startswith("inv_") else None
                user, _ = self.db.touch_user(frm, status="pending")
                if invite:
                    self.db.audit(uid, "join_invite", arg[4:])
                    await self.approve(None, uid, invite.get("group_id"))
                    return
                self.db.audit(uid, "join_request")
                lang = i18n.pick(frm.get("language_code"))
                await self.send(uid, i18n.t("bot.request_sent", lang, url=f"https://{self.cfg.launcher}/terms"))
                await self.request_to_owner(user)
            return  # otherwise silence
        if user["status"] != "approved":
            return  # pending / rejected / blocked: silence
        self.db.touch_user(frm)
        if has_file:
            return await self.on_file(user, msg)
        if msg.get("reply_to_message") and await self.on_reply(user, msg):
            return
        await self.on_member(user, text)

    async def member_commands(self, uid: int, lang: str) -> None:
        """People let in get the bot's menu of commands (/upload), in their language; strangers still see none."""
        if uid in self._cmds_done:
            return
        self._cmds_done.add(uid)
        try:
            await self.api("setMyCommands", scope={"type": "chat", "chat_id": uid},
                           commands=[{"command": "upload", "description": i18n.t("um.cmd", lang)}, {"command": "app", "description": i18n.t("bot.open", lang)}])
        except BotError as e:
            log.warning("member commands: %s", e)

    async def on_member(self, user: dict, text: str) -> None:
        await self.member_commands(user["tg_id"], i18n.user_lang(user))
        arg = text.split(maxsplit=1)[1] if text.startswith("/start ") else ""
        if arg.startswith("login_"):
            return await self.login_prompt(user["tg_id"], arg[6:])
        if text.split("@")[0] == "/upload":
            return await self.upload_mode.start(user)
        if text.startswith("/start") or text in ("/app", "/menu"):
            lang = i18n.user_lang(user)
            await self.send(user["tg_id"], i18n.t("bot.welcome", lang), reply_markup=self.open_button(lang))

    # --- owner commands ----------------------------------------------------------
    async def on_owner(self, frm: dict, text: str) -> None:
        cmd, _, arg = text.partition(" ")
        cmd, arg = cmd.split("@")[0].lower(), arg.strip()
        uid = frm["id"]
        if cmd == "/start" and arg.startswith("login_"):
            return await self.login_prompt(uid, arg[6:])
        if cmd == "/upload":
            return await self.upload_mode.start(self.db.get_user(uid))
        if cmd in ("/start", "/help", "/admin"):
            return await self.send(uid, "<b>YanOS</b>", reply_markup={"inline_keyboard": [
                [{"text": "🏠 YanOS", "web_app": {"url": self.launcher_url}}],
                [{"text": "⚙️ Админка", "web_app": {"url": self.cfg.admin_url}}]]})
        if cmd == "/invite":
            code = new_token(9)
            self.db.create_invite(code, None, 1, 7 * 86400, uid)
            return await self.send(uid, "Одноразовое приглашение на 7 дней:\n"
                                        f"https://t.me/{self.cfg.bot_username}?start=inv_{code}")
        if cmd == "/status":
            return await self.send(uid, self.status_text())
        if cmd == "/projects":
            return await self.send(uid, self.projects_text())
        if cmd == "/requests":
            pending = self.db.list_users("pending")
            if not pending:
                return await self.send(uid, "Заявок нет.")
            for u in pending[:10]:
                await self.request_to_owner(u, force=True)
            return
        if cmd in ("/restart", "/stop", "/run"):
            action = {"/restart": "restart", "/stop": "stop", "/run": "start"}[cmd]
            p = self.registry.get(arg)
            if not p or not p.has_process:
                return await self.send(uid, f"Нет такого проекта с процессом: <code>{esc(arg) or '—'}</code>")
            code, out = await self.ctl.action(p.name, action)
            self.db.audit(uid, f"project_{action}", p.name, f"bot exit={code}")
            return await self.send(uid, f"{'✅' if code == 0 else '❌'} {action} <b>{esc(p.name)}</b>"
                                        + (f"\n<pre>{esc(out[-1500:])}</pre>" if code and out else ""))
        if cmd == "/releases":
            return await self.send(uid, self.releases_text())
        if cmd == "/update":
            code, _ = await self.ctl.update_now()
            self.db.audit(uid, "release_update", "", f"bot exit={code}")
            return await self.send(uid, "🔄 Проверяю обновления — результат придёт сообщением." if code == 0
                                   else "❌ Не удалось запустить проверку.")
        if cmd == "/rollback":
            cur = read_releases(self.cfg.releases_file).get("current") or "—"
            return await self.send(uid, f"Откатить <b>{esc(cur)}</b> на предыдущий рабочий релиз?",
                                   reply_markup={"inline_keyboard": [[{"text": "↩️ Откатить", "callback_data": "rb:yes"},
                                                                      {"text": "Отмена", "callback_data": "rb:no"}]]})
        if cmd == "/logs":
            p = self.registry.get(arg)
            if not p or not p.has_process:
                return await self.send(uid, f"Нет такого проекта с процессом: <code>{esc(arg) or '—'}</code>")
            out = await self.ctl.logs(p.name, 40)
            return await self.send(uid, f"<b>{esc(p.name)}</b>\n<pre>{esc(out[-3500:]) or '(пусто)'}</pre>")
        await self.send(uid, "Команды: /status /projects /restart /stop /run /logs /requests /releases /update /rollback /admin")

    def releases_text(self) -> str:
        r = read_releases(self.cfg.releases_file)
        icons = {"ok": "✅", "failed": "❌", "rolled_back": "↩️", "held": "✋", "rollback_failed": "🆘"}
        lines = [f"<b>Релиз:</b> {esc(r.get('current') or '—')}"]
        if r.get("held"):
            lines.append(f"✋ Ждёт ручной установки: {esc(r['held']['tag'])}")
        for h in list(reversed(r.get("history", [])))[:8]:
            lines.append(f"{icons.get(h['status'], '•')} {esc(h['tag'])} {esc(h.get('subject') or h.get('note') or '')[:80]}")
        return "\n".join(lines)

    def status_text(self) -> str:
        if not self.metrics or not self.metrics.system:
            return "Метрики ещё собираются…"
        s = self.metrics.system
        mem_used = s["mem_total"] - s["mem_available"]
        d = s["disk"]
        lines = [
            "<b>Raspberry Pi</b>",
            f"🌡 {s['temp']} °C" + (f" ⚠️ {', '.join(s['throttled']['now'])}" if s.get("throttled") and s["throttled"]["now"] else ""),
            f"⚙️ CPU {s['cpu']}% · load {' / '.join(map(str, s['load']))}",
            f"🧠 RAM {fmt.size(mem_used)} из {fmt.size(s['mem_total'])}",
            f"💾 Диск {fmt.size(d['used'])} из {fmt.size(d['total'])}",
            f"⏱ Аптайм {fmt.duration(s['uptime'])}",
            "",
            self.projects_text(),
        ]
        ext = [(e, self.metrics.units.get(e.unit, {})) for e in self.cfg.externals]
        if ext:
            lines += ["", "<b>Внешние (только наблюдение)</b>"]
            for e, st in ext:
                h = self.metrics.health.get(e.unit, {})
                lines.append(f"{fmt.dot(st.get('active', 'unknown'))} {esc(e.title)} · {fmt.state(st.get('active', 'unknown'))}"
                             f" · {fmt.size(st.get('rss'))}" + (" · health ✅" if h.get("ok") else " · health ❌" if h.get("ok") is False else ""))
        return "\n".join(lines)

    def projects_text(self) -> str:
        projects = self.registry.all()
        if not projects:
            return "<b>Проекты</b>\nпока нет"
        units = self.metrics.units if self.metrics else {}
        out = ["<b>Проекты</b>"]
        for p in projects:
            if p.has_process:
                st = units.get(p.unit, {})
                out.append(f"{fmt.dot(st.get('active', 'unknown'))} {esc(p.name)} · {fmt.state(st.get('active', 'unknown'))}"
                           + (f" · {fmt.size(st.get('rss'))}" if st.get("rss") else ""))
            else:
                out.append(f"📄 {esc(p.name)} · статический")
        return "\n".join(out)

    # --- join requests -------------------------------------------------------------
    async def request_to_owner(self, user: dict, force: bool = False) -> None:
        now = time.time()
        self._notify_times = [t for t in self._notify_times if now - t < 3600]
        if not force and len(self._notify_times) >= NOTIFY_LIMIT_PER_HOUR:
            self._suppressed += 1
            return
        self._notify_times.append(now)
        extra = ""
        if self._suppressed:
            extra, self._suppressed = f"\n\n(+{self._suppressed} заявок без уведомления — см. админку)", 0
        uid = user["tg_id"]
        text = (f"🙋 <b>Заявка на доступ</b>\n{esc(fmt.display_name(user))}"
                + (f" · @{esc(user['username'])}" if user.get("username") else "")
                + f"\nID: <code>{uid}</code>" + (f" · язык: {esc(user['lang'])}" if user.get("lang") else "") + extra)
        await self.send(self.cfg.owner_id, text, reply_markup={"inline_keyboard": [[
            {"text": "✅ Одобрить", "callback_data": f"jr:a:{uid}"},
            {"text": "✖ Отклонить", "callback_data": f"jr:r:{uid}"},
            {"text": "⛔ Блок", "callback_data": f"jr:b:{uid}"},
        ]]})

    # --- store: Telegram Stars ---------------------------------------------------------
    SUB_PERIOD = 30 * 86400   # Telegram Stars subscriptions are always 30 days

    async def invoice_link(self, uid: int, app: str, kind: str, stars: int, title: str, description: str) -> str:
        return await self.api("createInvoiceLink", title=title[:32] or app, description=(description or title)[:255],
                              payload=f"app:{app}:{kind}:{uid}:{stars}", currency="XTR",
                              prices=[{"label": title[:32] or app, "amount": stars}],
                              subscription_period=self.SUB_PERIOD if kind == "sub" else None)

    def _check_payload(self, payload: str, uid: int, amount: int, currency: str) -> tuple[str, str] | None:
        """(app, kind) if this payment is still valid: same user, the app exists, the price did not change."""
        try:
            tag, app, kind, for_uid, stars = payload.split(":")
            for_uid, stars = int(for_uid), int(stars)
        except ValueError:
            return None
        user = self.db.get_user(uid)
        if tag != "app" or kind not in ("buy", "sub") or for_uid != uid or currency != "XTR" or amount != stars:
            return None
        if not user or (user["status"] != "approved" and uid != self.cfg.owner_id):
            return None
        if app not in {a.id for a in catalogue(self.registry)}:
            return None
        price = price_of(self.db.app_price(app))
        return (app, kind) if price and price[kind] == stars else None

    async def on_pre_checkout(self, q: dict) -> None:
        ok = self._check_payload(q.get("invoice_payload", ""), q["from"]["id"], q.get("total_amount", 0), q.get("currency", ""))
        lang = i18n.pick(q["from"].get("language_code"))
        await self.api("answerPreCheckoutQuery", pre_checkout_query_id=q["id"], ok=bool(ok),
                       error_message=None if ok else i18n.t("bot.pay_changed", lang))

    async def on_paid(self, frm: dict, sp: dict) -> None:
        uid, charge = frm["id"], sp.get("telegram_payment_charge_id", "")
        try:
            _, app, kind, _, stars = sp["invoice_payload"].split(":")
        except (KeyError, ValueError):
            log.warning("payment with an unknown payload from %s", uid)
            return
        recurring = bool(sp.get("is_recurring")) and not sp.get("is_first_recurring")
        if not self.db.add_payment(charge, uid, app, kind, int(stars), recurring):
            return  # delivered twice
        until = None if kind == "buy" else int(sp.get("subscription_expiration_date") or time.time() + self.SUB_PERIOD)
        self.db.grant(uid, app, kind, until, charge_id=charge)
        self.db.install(uid, app)
        self.db.audit(uid, "store_paid", app, f"{kind} {stars}⭐{' renew' if recurring else ''}")
        user = self.db.get_user(uid) or {}
        lang = i18n.user_lang(user) if user else i18n.pick(frm.get("language_code"))
        if not recurring:
            await self.send(uid, i18n.t("bot.paid", lang, app=i18n.t(f"app.{app}.title", lang) if not app.startswith("p.") else app[2:]))
        await self.notify(f"⭐ <b>{esc(fmt.display_name(user or frm))}</b>: {esc(app)} — "
                          f"{'подписка' if kind == 'sub' else 'покупка'}{' (продление)' if recurring else ''}, {int(stars)} ⭐")

    async def cancel_subscription(self, uid: int, charge_id: str, cancel: bool) -> None:
        await self.api("editUserStarSubscription", user_id=uid, telegram_payment_charge_id=charge_id, is_canceled=cancel)

    async def decide(self, actor: int, uid: int, decision: str) -> str:
        status = {"a": "approved", "r": "rejected", "b": "blocked", "u": "approved"}[decision]
        if status == "approved":
            await self.approve(actor, uid, None)
            return status
        self.db.set_status(uid, status)
        self.db.audit(actor, f"user_{status}", str(uid))
        return status

    async def approve(self, actor: int | None, uid: int, group_id: int | None) -> None:
        self.db.set_status(uid, "approved")
        if group_id:
            self.db.set_member(group_id, uid, True)
        self.db.ensure_yanos_id(uid)
        for app in self.db.default_apps():
            self.db.user_rule(app, uid, True)
            self.db.install(uid, app)
        self.db.audit(actor, "user_approved", str(uid), f"group={group_id or '-'}")
        lang = i18n.user_lang(self.db.get_user(uid))
        await self.set_menu(uid)
        await self.send(uid, i18n.t("bot.approved", lang), reply_markup=self.open_button(lang))

    # --- support -------------------------------------------------------------------------
    async def support_to_owner(self, user: dict, text: str) -> bool:
        who = esc(fmt.display_name(user)) + (f" · @{esc(user['username'])}" if user.get("username") else "")
        try:
            msg = await self.api("sendMessage", chat_id=self.cfg.owner_id, parse_mode="HTML",
                                 text=f"📨 <b>Поддержка</b> · {who} · YanOS ID <code>{esc(user.get('yanos_id') or '')}</code>\n\n"
                                      f"{esc(text)}\n\n↩️ <i>Ответьте на это сообщение (Reply) — ответ уйдёт пользователю.</i>")
        except BotError as e:
            log.warning("support: %s", e)
            return False
        self.db.kv_set(f"support_msg:{msg['message_id']}", str(user["tg_id"]))
        return True

    async def owner_reply(self, msg: dict) -> bool:
        """The owner answered a support message with Reply -> deliver the answer to that user."""
        ref = (msg.get("reply_to_message") or {}).get("message_id")
        target = self.db.kv_get(f"support_msg:{ref}") if ref else None
        text = (msg.get("text") or "").strip()
        if not target or not text:
            return False
        user = self.db.get_user(int(target))
        lang = i18n.user_lang(user)
        await self.send(int(target), i18n.t("bot.support_reply", lang, text=esc(text)))
        await self.send(self.cfg.owner_id, "✅ Ответ отправлен.", reply_to_message_id=msg.get("message_id"))
        self.db.audit(self.cfg.owner_id, "support_reply", target, text[:100])
        return True

    # --- storage channel ------------------------------------------------------------------
    @property
    def storage_chat(self) -> int | None:
        v = self.db.kv_get("storage_chat")
        return int(v) if v else None

    async def on_chat_member(self, upd: dict) -> None:
        """The owner adds the bot as an admin of a private channel/group -> it becomes the file + backup storage."""
        chat, frm = upd.get("chat", {}), upd.get("from", {})
        status = upd.get("new_chat_member", {}).get("status")
        if chat.get("type") not in ("channel", "supergroup") or frm.get("id") != self.cfg.owner_id:
            return
        if status == "administrator":
            self.db.kv_set("storage_chat", str(chat["id"]))
            self.db.audit(self.cfg.owner_id, "storage_set", str(chat["id"]), chat.get("title", ""))
            await self.notify(f"🗄 Хранилище подключено: <b>{esc(chat.get('title', ''))}</b>\n"
                              "Новые файлы Диска и Музыки и ночные бэкапы будут сохраняться туда, без уведомлений в чате.")
        elif status in ("left", "kicked", "member") and self.storage_chat == chat["id"]:
            self.db.kv_set("storage_chat", "")
            await self.notify("⚠️ Бот больше не админ канала-хранилища — файлы снова сохраняются в чат с ботом.")

    # --- files sent to the bot -> Drive / Music ---------------------------------------------
    async def on_file(self, user: dict, msg: dict) -> None:
        if await self.upload_mode.take(user, msg):
            return
        uid, lang = user["tg_id"], i18n.user_lang(user)
        row = file_row_from_incoming(msg, uid)
        if not row or not (uid == self.cfg.owner_id or self.db.can_use(row["kind"], uid)):
            return
        if self.storage_chat:   # keep a copy in the owner's storage channel: survives the user deleting their account
            try:
                await self.api("copyMessage", chat_id=self.storage_chat, from_chat_id=uid, message_id=msg["message_id"],
                               disable_notification=True)
                row["meta"] = json.dumps({**json.loads(row["meta"]), "s": 1}, ensure_ascii=False)
            except BotError as e:
                log.warning("storage copy: %s", e)
        key = "bot.saved_music" if row["kind"] == "music" else "bot.saved_drive"
        meta = {**json.loads(row["meta"]), "chat": [msg.get("message_id")], **({"inbox": 1} if row["kind"] == "drive" else {})}
        try:   # the reply's id is kept too, so "Keep" in YanOS can tidy both messages out of the chat
            sent = await self.api("sendMessage", chat_id=uid, text=i18n.t(key, lang, name=esc(row["name"])), parse_mode="HTML",
                                  reply_to_message_id=msg.get("message_id"), reply_markup=self.open_button(lang))
            meta["chat"].append(sent["message_id"])
        except (BotError, KeyError, TypeError) as e:
            log.warning("file reply: %s", e)
        row["meta"] = json.dumps(meta, ensure_ascii=False)
        self.db.add_file(row)

    async def clean_chat(self, chat_id: int, message_ids: list) -> None:
        """Delete messages of a filed-away upload from the private chat (bots may delete them within 48 hours)."""
        for mid in message_ids or []:
            try:
                await self.api("deleteMessage", chat_id=chat_id, message_id=int(mid))
            except (BotError, ValueError, TypeError):
                pass

    async def upload(self, chat_id: int, kind: str, name: str, content: bytes, mime: str) -> dict:
        method, field = ("sendAudio", "audio") if kind == "music" else ("sendDocument", "document")
        target = self.storage_chat or chat_id
        for attempt in range(4):
            # Telegram lets a bot post about 20 messages a minute into one channel: when it says "wait", we wait and
            # send again (many photos at once used to fail here), and a network hiccup gets another try too.
            try:
                r = await self.client.post(method, data={"chat_id": str(target), "disable_notification": "true",
                                                         "caption": f"YanOS · {name}"[:200]},
                                           files={field: (name, content, mime)}, timeout=httpx.Timeout(300, connect=10))
                data = r.json()
            except (httpx.HTTPError, ValueError) as e:
                if attempt < 3:
                    await asyncio.sleep(2 + attempt * 3)
                    continue
                raise BotError(self._redact(f"{method}: {type(e).__name__}")) from None
            if data.get("ok"):
                return data["result"]
            wait = (data.get("parameters") or {}).get("retry_after")
            if data.get("error_code") == 429 and wait is not None and attempt < 3:
                await asyncio.sleep(min(float(wait), 45) + 0.5)
                continue
            raise BotError(self._redact(f"{method}: {data.get('description')}"))
        raise BotError(f"{method}: busy")

    async def send_file(self, chat_id: int, name: str, content: bytes, mime: str, caption: str = "") -> None:
        """A file from YanOS itself (not a stored one) into a chat, with an HTML caption."""
        r = await self.client.post("sendDocument", data={"chat_id": str(chat_id), "caption": caption[:1024], "parse_mode": "HTML"},
                                   files={"document": (name, content, mime)}, timeout=httpx.Timeout(60, connect=10))
        data = r.json()
        if not data.get("ok"):
            raise BotError(self._redact(f"sendDocument: {data.get('description')}"))

    async def migrate_files_to_storage(self) -> int:
        """Re-send every file that is not yet in the storage channel (by file_id, no download)."""
        n = 0
        for f in self.db._q("SELECT id, kind, tg_file_id, meta FROM files"):
            meta = json.loads(f["meta"] or "{}")
            if meta.get("s"):
                continue
            method, field = ("sendAudio", "audio") if f["kind"] == "music" else ("sendDocument", "document")
            try:
                await self.api(method, chat_id=self.storage_chat, disable_notification=True, **{field: f["tg_file_id"]})
            except BotError as e:
                log.warning("migrate %s: %s", f["id"], e)
                continue
            meta["s"] = 1
            self.db._q("UPDATE files SET meta=? WHERE id=?", (json.dumps(meta, ensure_ascii=False), f["id"]))
            n += 1
            await asyncio.sleep(0.4)   # stay far below Telegram's rate limits
        return n

    async def file_url(self, file_id: str) -> str:
        f = await self.api("getFile", file_id=file_id)
        return f"https://api.telegram.org/file/bot{self.cfg.bot_token}/{f['file_path']}"

    async def send_stored(self, chat_id: int, kind: str, file_id: str, name: str) -> bool:
        method, field = ("sendAudio", "audio") if kind == "music" else ("sendDocument", "document")
        try:
            await self.api(method, chat_id=chat_id, **{field: file_id})
            return True
        except BotError as e:
            log.warning("send stored file: %s", e)
            return False

    # --- personal sites -------------------------------------------------------------------
    async def site_request_to_owner(self, user: dict, slug: str) -> None:
        await self.send(self.cfg.owner_id,
                        f"🌐 <b>Запрос на сайт</b>\n{esc(fmt.display_name(user))} — "
                        f"<code>{esc(slug)}.{esc(self.cfg.domain)}</code>",
                        reply_markup={"inline_keyboard": [[{"text": "✅ Открыть сайт", "callback_data": f"sa:{slug}"},
                                                           {"text": "✖ Отклонить", "callback_data": f"sr:{slug}"}]]})

    async def site_decide(self, actor: int, slug: str, approve: bool) -> bool:
        site = self.db.site(slug)
        if not site:
            return False
        self.db.set_site_status(slug, "approved" if approve else "rejected")
        self.db.audit(actor, "site_approved" if approve else "site_rejected", slug)
        lang = i18n.user_lang(self.db.get_user(site["owner"]))
        await self.send(site["owner"], i18n.t("bot.site_approved" if approve else "bot.site_rejected", lang,
                                              url=f"https://{slug}.{self.cfg.domain}/"))
        return True

    # --- browser login confirmed in the bot ---------------------------------------
    async def login_prompt(self, uid: int, code: str) -> None:
        row = self.db.get_login_code(code)
        if not row or row["used"]:
            return await self.send(uid, "Ссылка для входа устарела. Нажмите «Войти» на странице ещё раз.")
        await self.send(uid, f"🔐 <b>Вход на {esc(row['host'])}</b>\nКод на странице: <b>{esc(row['match'])}</b>\n\n"
                             "Подтверждайте, только если вы сами только что нажали «Войти» и код совпадает.",
                        reply_markup={"inline_keyboard": [[{"text": "✅ Войти", "callback_data": f"li:{code}"},
                                                           {"text": "✖ Отмена", "callback_data": f"lc:{code}"}]]})

    async def login_push(self, uid: int, code: str, device: str = "") -> None:
        """The login page asked to confirm on the phone: the person taps the code shown on the page among four."""
        row = self.db.get_login_code(code)
        if not row or row["used"]:
            return
        lang = i18n.user_lang(self.db.get_user(uid))
        codes = {row["match"]}
        while len(codes) < 4:
            codes.add(f"{secrets.randbelow(10000):04d}")
        opts = sorted(codes, key=lambda _: secrets.randbelow(1000))
        await self.send(uid, i18n.t("bot.login_push", lang, host=esc(row["host"]), device=esc(device or "?")),
                        reply_markup={"inline_keyboard": [[{"text": c, "callback_data": f"lm:{code}:{c}"} for c in opts],
                                                          [{"text": i18n.t("bot.login_not_me", lang), "callback_data": f"lx:{code}"}]]})

    # --- callbacks -------------------------------------------------------------------
    async def on_callback(self, cq: dict) -> None:
        uid, data = cq["from"]["id"], cq.get("data", "")
        user = self.db.get_user(uid)
        allowed = uid == self.cfg.owner_id or (user and user["status"] == "approved")
        if not allowed:
            return  # silence, not even answerCallbackQuery
        note, new_text = "", None
        if data.startswith("jr:") and uid == self.cfg.owner_id:
            _, decision, target = data.split(":", 2)
            target_user = self.db.get_user(int(target))
            groups = self.db.groups()
            if target_user and decision == "a" and groups:
                rows = [[{"text": f"👥 {g['name']}", "callback_data": f"jg:{target}:{g['id']}"}] for g in groups[:12]]
                rows.append([{"text": "Без группы", "callback_data": f"jg:{target}:0"}])
                try:
                    await self.api("answerCallbackQuery", callback_query_id=cq["id"])
                    await self.api("editMessageReplyMarkup", chat_id=cq["message"]["chat"]["id"],
                                   message_id=cq["message"]["message_id"], reply_markup={"inline_keyboard": rows})
                except BotError as e:
                    log.warning("group choice: %s", e)
                return
            if target_user:
                status = await self.decide(uid, int(target), decision)
                label = {"approved": "✅ одобрен", "rejected": "✖ отклонён", "blocked": "⛔ заблокирован"}[status]
                new_text = f"{esc(fmt.display_name(target_user))} (<code>{target}</code>) — {label}"
        elif data.startswith("jg:") and uid == self.cfg.owner_id:
            _, target, gid = data.split(":", 2)
            target_user = self.db.get_user(int(target))
            if target_user:
                await self.approve(uid, int(target), int(gid) or None)
                gname = next((g["name"] for g in self.db.groups() if g["id"] == int(gid)), "без группы")
                new_text = f"{esc(fmt.display_name(target_user))} (<code>{target}</code>) — ✅ одобрен · {esc(gname)}"
        elif data[:3] in ("sa:", "sr:") and uid == self.cfg.owner_id:
            ok = await self.site_decide(uid, data[3:], data.startswith("sa:"))
            if ok:
                new_text = f"🌐 {esc(data[3:])} — " + ("✅ открыт" if data.startswith("sa:") else "✖ отклонён")
        elif data.startswith("dv:") and uid == self.cfg.owner_id and self.dev_decide:
            _, d, sid = data.split(":", 2)
            out, _code = await self.dev_decide(sid, "approve" if d == "a" else "reject", "", uid)
            head = (cq.get("message") or {}).get("text", "").split("\n")[0]
            new_text = esc(head) + "\n" + ("✅ Опубликовано — пока видно только разработчику; доступ и цену задайте в админке." if out.get("ok") and d == "a"
                                            else "✖ Возвращено разработчику. Комментарий можно добавить в админке в следующий раз." if out.get("ok")
                                            else f"Не получилось: {esc(str(out.get('error')))}")
        elif data.startswith("dr:") and uid == self.cfg.owner_id and self.dev_grant:
            _, d, who = data.split(":", 2)
            await self.dev_grant(int(who), d == "a", uid)
            head = (cq.get("message") or {}).get("text", "").split("\n")[0]
            new_text = esc(head) + "\n" + ("✅ Теперь разработчик." if d == "a" else "✖ Отказано.")
        elif data.startswith("li:"):
            code = data[3:]
            row = self.db.get_login_code(code)
            if row and not row["used"]:
                self.db.confirm_login_code(code, uid)
                self.db.audit(uid, "login_confirmed", row["host"])
                new_text = f"✅ Вход на {esc(row['host'])} подтверждён. Вернитесь на страницу."
            else:
                note = "Ссылка устарела"
        elif data.startswith("lm:"):
            _, code, guess = (data.split(":", 2) + ["", ""])[:3]
            row = self.db.get_login_code(code)
            lang = i18n.user_lang(user)
            if not row or row["used"] or row["tg_id"] is not None:
                note = i18n.t("bot.login_old", lang)
            elif secrets.compare_digest(guess, row["match"]):
                self.db.confirm_login_code(code, uid)
                self.db.audit(uid, "login_confirmed", row["host"], "phone")
                new_text = i18n.t("bot.login_ok", lang, host=esc(row["host"]))
            else:
                self.db.cancel_login_code(code)
                self.db.audit(uid, "login_wrong_code", row["host"])
                new_text = i18n.t("bot.login_wrong", lang)
        elif data.startswith("lx:"):
            self.db.cancel_login_code(data[3:])
            self.db.audit(uid, "login_denied", "")
            new_text = i18n.t("bot.login_denied", i18n.user_lang(user))
        elif data.startswith("um:"):
            new_text = await self.upload_mode.choose(uid, data, cq.get("message"))
        elif data.startswith("lc:"):
            new_text = "Вход отменён."
        elif data == "rb:yes" and uid == self.cfg.owner_id:
            code, _ = await self.ctl.rollback()
            self.db.audit(uid, "release_rollback", "", f"bot exit={code}")
            new_text = "↩️ Откат запущен — результат придёт сообщением." if code == 0 else "❌ Не удалось запустить откат."
        elif data == "rb:no":
            new_text = "Откат отменён."
        try:
            await self.api("answerCallbackQuery", callback_query_id=cq["id"], text=note or None)
            if new_text and cq.get("message"):
                await self.api("editMessageText", chat_id=cq["message"]["chat"]["id"],
                               message_id=cq["message"]["message_id"], text=new_text, parse_mode="HTML")
        except BotError as e:
            log.warning("callback reply failed: %s", e)

    async def close(self) -> None:
        if self._client:
            await self._client.aclose()
