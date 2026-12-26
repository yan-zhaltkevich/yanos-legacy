const ORIGIN = "__YANOS_ORIGIN__";
const $ = (id) => document.getElementById(id);
const ask = (m) => new Promise((r) => chrome.runtime.sendMessage(m, r));
async function draw() {
  const st = await ask({ type: "status" });
  $("studio").href = `${ORIGIN}/#/a/studio`;
  $("who").textContent = st.paired ? `${st.name || "Подключено"} · ${new URL(ORIGIN).host}` : "Не подключено";
  $("nopair").hidden = st.paired; $("paired").hidden = !st.paired;
  if (!st.paired) return;
  const me = await ask({ type: "projects" });
  $("project").innerHTML = `<option value="">— выберите —</option>` + (me.projects || []).map((p) => `<option value="${p.id}" ${p.id === st.project ? "selected" : ""}>${p.name.replace(/</g, "&lt;")}</option>`).join("");
  $("state").textContent = st.paused ? "На паузе: агент ждёт" : "Включено: задания выполняются в вкладке Gemini / ChatGPT этого браузера";
  $("pause").textContent = st.paused ? "Продолжить" : "Пауза";
  $("pause").onclick = async () => { await ask({ type: "pause", paused: !st.paused }); draw(); };
  const { events = [] } = await chrome.storage.local.get(["events"]);
  $("events").innerHTML = events.map((e) => `<li>${new Date(e.t).toLocaleTimeString()} · ${e.text.replace(/</g, "&lt;")}</li>`).join("") || "<li>Пока ничего</li>";
}
$("project").onchange = (e) => ask({ type: "project", project: e.target.value });
$("unpair").onclick = async () => { await ask({ type: "unpair" }); draw(); };
draw();
