// Login gate: Mini App -> initData; browser -> confirm in the bot. Unknown users just get a blank page.
(async function () {
  const { inTelegram, tg, snackbar } = window.YanUI;
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" },
                                           body: JSON.stringify(body || {}), credentials: "same-origin" });

  if (inTelegram) {
    const r = await post("/_yanos/auth/telegram", { initData: tg.initData });
    if (r.ok) location.reload();
    return; // not approved: stay blank (silence)
  }

  const root = document.getElementById("root");
  root.hidden = false;
  const $ = (id) => document.getElementById(id);
  const remember = (who) => { try { localStorage.setItem("yanos_login_who", who); } catch (e) { /* private mode */ } };
  const remembered = () => { try { return localStorage.getItem("yanos_login_who") || ""; } catch (e) { return ""; } };
  $("login").addEventListener("click", async () => {
    const r = await post("/_yanos/auth/start");
    if (!r.ok) { snackbar(r.status === 429 ? "Слишком много попыток, подождите" : "Вход сейчас недоступен"); return; }
    const s = await r.json();
    $("start").style.display = "none";
    $("wait").style.display = "block";
    $("match").textContent = s.match;
    $("open").href = s.link;
    // The QR code and "send to my phone" make Telegram on this device unnecessary (a browser inside an app, a computer).
    if (s.qr && !matchMedia("(pointer: coarse)").matches) { $("qr").src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s.qr); $("qrbox").hidden = false; }
    if (s.push) {
      $("pushf").hidden = false;
      $("who").value = remembered();
      $("pushf").addEventListener("submit", async (e) => {
        e.preventDefault();
        const who = $("who").value.trim();
        if (!who) return $("who").focus();
        $("pushb").disabled = true;
        const p = await post("/_yanos/auth/push", { code: s.code, secret: s.secret, who });
        $("pushb").disabled = false;
        if (p.status === 429) { $("pushmsg").textContent = "Слишком много попыток, подождите"; return; }
        if (!p.ok) { location.reload(); return; }
        remember(who);
        $("pushmsg").textContent = `Если такой человек есть в YanOS, запрос уже в его Telegram. Нажмите там код ${s.match}.`;
      });
    } else {
      window.open(s.link, "_blank", "noopener");
    }
    const until = Date.now() + s.ttl * 1000;
    const timer = setInterval(async () => {
      if (Date.now() > until) { clearInterval(timer); location.reload(); return; }
      const p = await post("/_yanos/auth/poll", { code: s.code, secret: s.secret });
      if (p.status === 200) {
        const body = await p.json();
        if (body.ok) { clearInterval(timer); location.reload(); }
      } else {
        clearInterval(timer);
        if (p.status === 410) return location.reload();       // cancelled on the phone: start again
        document.body.innerHTML = "";
      }
    }, 2000);
  });
})();
