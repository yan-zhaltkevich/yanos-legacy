package app.yanos.client.admin

import android.content.ClipData
import android.content.ClipboardManager
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.arr
import app.yanos.client.data.str
import app.yanos.client.ui.KeyValue
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.LoginScreen
import app.yanos.client.ui.SectionCard
import app.yanos.client.ui.SectionTitle
import app.yanos.client.ui.Stat
import app.yanos.client.ui.bytes
import app.yanos.client.ui.date
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * The owner's admin, natively: the same API as the web admin (its own host and session, owner only).
 * Overview, projects with logs and restart, people, releases (core and this app), the audit log, feedback.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminScreen(api: Api, modifier: Modifier) {
    val host = api.adminHost
    var signed by remember { mutableStateOf(host != null && api.hasSession(host)) }
    if (host == null) {
        Text(stringResource(R.string.admin_no_host), modifier.padding(24.dp))
        return
    }
    // the admin session may have expired on the server (its /api/me then says 404): sign in again instead of errors
    val check = rememberLoad(signed) { if (signed) runCatching { api.get(host, "/api/me") }.isSuccess else false }
    if (check.value == false && !check.loading) signed = false
    if (!signed) {
        Column(modifier) { LoginScreen(api, host, stringResource(R.string.tab_admin)) { signed = true } }
        return
    }
    val tabs = listOf(R.string.adm_overview, R.string.adm_projects, R.string.adm_people, R.string.adm_groups, R.string.adm_invites,
        R.string.adm_releases, R.string.adm_audit, R.string.adm_feedback, R.string.adm_settings)
    var tab by rememberSaveable { mutableStateOf(0) }
    Column(modifier.fillMaxSize()) {
        PrimaryScrollableTabRow(selectedTabIndex = tab, edgePadding = 12.dp) {
            tabs.forEachIndexed { i, t -> Tab(tab == i, { tab = i }, text = { Text(stringResource(t)) }) }
        }
        when (tab) {
            0 -> Overview(api, host)
            1 -> Projects(api, host)
            2 -> People(api, host)
            3 -> Groups(api, host)
            4 -> Invites(api, host)
            5 -> Releases(api, host)
            6 -> Audit(api, host)
            7 -> Feedback(api, host)
            else -> AdminSettings(api, host)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Overview(api: Api, host: String) {
    val o = rememberLoad { api.get(host, "/api/overview") }
    LoadedBox(o) { j ->
        val s = j.optJSONObject("system") ?: JSONObject()
        PullToRefreshBox(o.loading, onRefresh = o.reload) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    SectionCard {
                        SectionTitle("Raspberry Pi")
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Stat("CPU", "%.0f%%".format(s.optDouble("cpu", 0.0)))
                            Stat(stringResource(R.string.temp), if (s.isNull("temp")) "—" else "%.0f°".format(s.optDouble("temp")))
                            val total = s.optLong("mem_total"); val free = s.optLong("mem_available")
                            Stat("RAM", if (total > 0) "%.0f%%".format(100.0 * (total - free) / total) else "—")
                        }
                        Spacer(Modifier.height(12.dp))
                        val d = s.optJSONObject("disk")
                        if (d != null) KeyValue(stringResource(R.string.disk), "${bytes(d.optLong("used"))} / ${bytes(d.optLong("total"))}")
                        KeyValue(stringResource(R.string.load), s.optJSONArray("load")?.join(" · ") ?: "—")
                        KeyValue(stringResource(R.string.release), j.str("release"))
                    }
                }
                item {
                    SectionCard {
                        SectionTitle(stringResource(R.string.waiting))
                        KeyValue(stringResource(R.string.pending_people), j.optInt("pending").toString())
                        KeyValue(stringResource(R.string.pending_sites), j.optInt("sites_pending").toString())
                        KeyValue(stringResource(R.string.pending_dev), j.optInt("dev_pending").toString())
                    }
                }
                item { SectionTitle(stringResource(R.string.services)) }
                items(j.optJSONObject("core")?.let { c -> c.keys().asSequence().map { k -> k to c.getJSONObject(k) }.toList() }.orEmpty()) { (k, v) ->
                    ListItem(headlineContent = { Text(k) }, supportingContent = { Text(v.str("active")) },
                        leadingContent = { Dot(v.str("active") == "active") })
                }
            }
        }
    }
}

@Composable
private fun Dot(ok: Boolean?) {
    Icon(Icons.Outlined.Circle, null, Modifier.size(14.dp),
        tint = when (ok) { true -> Color(0xFF2E7D32); false -> Color(0xFFC62828); null -> MaterialTheme.colorScheme.outline })
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Projects(api: Api, host: String) {
    val scope = rememberCoroutineScope()
    val o = rememberLoad { api.get(host, "/api/overview") }
    var logs by remember { mutableStateOf<Pair<String, String>?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    LoadedBox(o) { j ->
        PullToRefreshBox(o.loading, onRefresh = o.reload) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    OutlinedButton(onClick = {
                        scope.launch { logs = "YanOS core" to runCatching { api.get(host, "/api/core/logs?lines=300").str("text") }.getOrElse { it.message ?: "" } }
                    }) { Text(stringResource(R.string.core_logs)) }
                }
                items(j.arr("projects"), key = { it.str("name") }) { p ->
                    val st = p.optJSONObject("status")
                    SectionCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(p.str("icon"), fontSize = 22.sp)
                            Spacer(Modifier.size(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.str("title").ifEmpty { p.str("name") }, fontWeight = FontWeight.SemiBold)
                                Text(p.str("url"), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (st != null) Dot(st.str("active") == "active") else Dot(null)
                        }
                        if (p.optBoolean("has_process")) {
                            Spacer(Modifier.height(8.dp))
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("restart", "stop", "start").forEach { a ->
                                    AssistChip(enabled = busy == null, onClick = {
                                        busy = p.str("name")
                                        scope.launch {
                                            runCatching { api.post(host, "/api/projects/${p.str("name")}/$a") }
                                            busy = null; o.reload()
                                        }
                                    }, label = { Text(a) })
                                }
                                AssistChip(onClick = {
                                    scope.launch {
                                        logs = p.str("name") to runCatching { api.get(host, "/api/projects/${p.str("name")}/logs?lines=300").str("text") }
                                            .getOrElse { it.message ?: "" }
                                    }
                                }, label = { Text(stringResource(R.string.logs)) })
                            }
                            if (busy == p.str("name")) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp))
                        }
                    }
                }
            }
        }
    }
    logs?.let { (name, text) ->
        AlertDialog(onDismissRequest = { logs = null }, title = { Text(name) },
            text = {
                SelectionContainer {
                    LazyColumn(Modifier.height(480.dp)) {
                        item {
                            Text(text, fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 14.sp,
                                modifier = Modifier.horizontalScroll(rememberScrollState()))
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { logs = null }) { Text(stringResource(android.R.string.ok)) } })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun People(api: Api, host: String) {
    val scope = rememberCoroutineScope()
    val o = rememberLoad { api.get(host, "/api/users") }
    var person by remember { mutableStateOf<JSONObject?>(null) }
    person?.let { u -> PersonSheet(api, host, u, o.value?.arr("groups").orEmpty()) { person = null; o.reload() } }
    LoadedBox(o) { j ->
        val users = j.arr("users").sortedBy { if (it.str("status") == "pending") 0 else 1 }
        PullToRefreshBox(o.loading, onRefresh = o.reload) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(users, key = { it.optLong("tg_id") }) { u ->
                    val id = u.optLong("tg_id")
                    SectionCard(Modifier.clickable { person = u }) {
                        Text(listOf(u.str("first_name"), u.str("last_name")).filter { it.isNotEmpty() }.joinToString(" "),
                            fontWeight = FontWeight.SemiBold)
                        Text(listOf(u.str("username").let { if (it.isEmpty()) "" else "@$it" }, u.str("status"),
                            if (u.optBoolean("developer")) "dev" else "").filter { it.isNotEmpty() }.joinToString(" · "),
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(8.dp))
                        val actions = when (u.str("status")) {
                            "pending" -> listOf("approve", "reject")
                            "blocked" -> listOf("unblock")
                            else -> listOf("block")
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            actions.forEach { a ->
                                FilledTonalButton(onClick = {
                                    scope.launch { runCatching { api.post(host, "/api/users/$id/$a") }; o.reload() }
                                }) { Text(a) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Releases(api: Api, host: String) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val core = rememberLoad { api.get(host, "/api/releases") }
    val androidApps = rememberLoad { api.get(host, "/api/android-releases") }
    var token by remember { mutableStateOf<Pair<String, String>?>(null) }
    var confirm by remember { mutableStateOf<String?>(null) }
    PullToRefreshBox(core.loading || androidApps.loading, onRefresh = { core.reload(); androidApps.reload() }) {
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            core.value?.let { c ->
                item {
                    SectionCard {
                        SectionTitle(stringResource(R.string.core_releases))
                        KeyValue(stringResource(R.string.current), c.str("current"))
                        tagOf(c.opt("held"))?.let { KeyValue(stringResource(R.string.held), it) }
                        entries(c.optJSONArray("failed")).take(3).forEach { KeyValue(stringResource(R.string.failed), it) }
                        Spacer(Modifier.height(4.dp))
                        entries(c.optJSONArray("history")).takeLast(10).reversed().forEach { h ->
                            Text(h, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(vertical = 2.dp))
                        }
                    }
                }
            }
            items(androidApps.value?.arr("apps").orEmpty(), key = { it.str("id") }) { a ->
                SectionCard {
                    SectionTitle(a.str("title"))
                    val l = a.optJSONObject("latest")
                    if (l != null) {
                        KeyValue(stringResource(R.string.current), "${l.str("versionName")} (${l.optLong("versionCode")})")
                        if (l.has("ts")) KeyValue(stringResource(R.string.date), date(l.optLong("ts")))
                    } else Text(stringResource(R.string.no_release), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    a.arr("history").drop(1).forEach { h -> Text("${h.str("versionName")} · ${date(h.optLong("ts"))}", style = MaterialTheme.typography.bodySmall) }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(onClick = { confirm = a.str("id") }) {
                        Text(stringResource(if (a.optBoolean("has_token")) R.string.token_rotate else R.string.token_create))
                    }
                }
            }
        }
    }
    confirm?.let { app ->
        AlertDialog(onDismissRequest = { confirm = null }, title = { Text(stringResource(R.string.token_create)) },
            text = { Text(stringResource(R.string.token_warn)) },
            confirmButton = {
                TextButton(onClick = {
                    confirm = null
                    scope.launch { token = app to runCatching { api.post(host, "/api/release-token/$app").str("token") }.getOrElse { it.message ?: "" }; androidApps.reload() }
                }) { Text(stringResource(R.string.token_create)) }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text(stringResource(android.R.string.cancel)) } })
    }
    token?.let { (app, t) ->
        AlertDialog(onDismissRequest = { token = null }, title = { Text("$app · token") },
            text = { SelectionContainer { Text(t, fontFamily = FontFamily.Monospace) } },
            confirmButton = {
                TextButton(onClick = {
                    ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("token", t))
                    token = null
                }) { Text(stringResource(R.string.copy)) }
            })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Audit(api: Api, host: String) {
    val o = rememberLoad { api.get(host, "/api/audit") }
    LoadedBox(o) { j ->
        PullToRefreshBox(o.loading, onRefresh = o.reload) {
            LazyColumn(contentPadding = PaddingValues(vertical = 8.dp)) {
                items(j.arr("items"), key = { it.optLong("id") }) { a ->
                    ListItem(headlineContent = { Text(a.str("action")) },
                        supportingContent = {
                            Text(listOf(a.str("target"), a.str("details"), date(a.optLong("ts"))).filter { it.isNotEmpty() }.joinToString(" · "),
                                maxLines = 2, overflow = TextOverflow.Ellipsis)
                        },
                        overlineContent = { Text(a.optLong("tg_id").toString()) })
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Feedback(api: Api, host: String) {
    val o = rememberLoad { api.get(host, "/api/feedback") }
    LoadedBox(o) { j ->
        PullToRefreshBox(o.loading, onRefresh = o.reload) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val items = j.arr("items")
                if (items.isEmpty()) item { Text(stringResource(R.string.nothing), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                items(items, key = { it.optLong("id") }) { f ->
                    SectionCard {
                        Text(listOf(f.str("kind"), f.str("status"), date(f.optLong("ts", f.optLong("created_at")))).filter { it.isNotEmpty() }.joinToString(" · "),
                            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(f.str("text").ifEmpty { f.str("message") })
                    }
                }
            }
        }
    }
}

/** A release entry may be a plain tag or an object ({tag, subject|message, ...}): one line either way. */
private fun tagOf(v: Any?): String? = when (v) {
    null, JSONObject.NULL -> null
    is JSONObject -> listOf(v.str("tag"), v.str("subject").ifEmpty { v.str("message").ifEmpty { v.str("reason") } })
        .filter { it.isNotEmpty() }.joinToString("  ").ifEmpty { null }
    else -> v.toString().ifEmpty { null }
}

private fun entries(a: org.json.JSONArray?): List<String> =
    if (a == null) emptyList() else (0 until a.length()).mapNotNull { tagOf(a.opt(it)) }


/** One person: status, groups (on/off), apps given personally (on/off), with the reasons others are visible. */
@Composable
private fun PersonSheet(api: Api, host: String, u: JSONObject, groups: List<JSONObject>, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val id = u.optLong("tg_id")
    var tick by remember { mutableStateOf(0) }
    val apps = rememberLoad(tick) { api.get(host, "/api/users/$id/apps").arr("apps") }
    val mine = remember { mutableStateOf(u.optJSONArray("groups")?.let { a -> (0 until a.length()).map { a.get(it).toString() } }.orEmpty().toSet()) }
    AlertDialog(onDismissRequest = close, confirmButton = { TextButton(onClick = close) { Text(stringResource(android.R.string.ok)) } },
        title = { Text(listOf(u.str("first_name"), u.str("last_name")).filter { it.isNotEmpty() }.joinToString(" ")) },
        text = {
            LazyColumn(Modifier.height(520.dp)) {
                item { Text(listOf(u.str("username").let { if (it.isEmpty()) "" else "@$it" }, u.str("status"), "id $id").filter { it.isNotEmpty() }.joinToString(" · "),
                    color = MaterialTheme.colorScheme.onSurfaceVariant) }
                item { SectionTitle(stringResource(R.string.adm_groups)) }
                items(groups, key = { "g" + it.optLong("id") }) { g ->
                    val gid = g.optLong("id").toString()
                    val inside = gid in mine.value || g.str("name") in mine.value
                    app.yanos.client.ui.HyperSwitch(g.str("name"), checked = inside, onChange = { on ->
                        mine.value = if (on) mine.value + gid else mine.value - gid - g.str("name")
                        scope.launch { runCatching { api.post(host, "/api/groups/$gid/members", JSONObject().put("tg_id", id).put("member", on)) }; tick++ }
                    })
                }
                if (groups.isEmpty()) item { Text(stringResource(R.string.no_groups), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                item { SectionTitle(stringResource(R.string.adm_apps)) }
                items(apps.value.orEmpty(), key = { "a" + it.str("id") }) { a ->
                    val via = a.optJSONArray("via")?.let { v -> (0 until v.length()).map { v.getString(it) } }.orEmpty()
                    val personal = a.optBoolean("personal") || a.optJSONObject("owned") != null
                    app.yanos.client.ui.HyperSwitch(a.str("title").ifEmpty { a.str("id") },
                        summary = via.joinToString(", ").ifEmpty { null }, checked = personal, onChange = { on ->
                            scope.launch {
                                runCatching { api.post(host, "/api/users/$id/apps", JSONObject().put(if (on) "grant" else "revoke", org.json.JSONArray().put(a.str("id"))).put("term", "forever")) }
                                tick++
                            }
                        })
                }
            }
        })
}

/** Groups of people (for access to apps and invitations): list, create, rename by tapping. */
@Composable
private fun Groups(api: Api, host: String) {
    val scope = rememberCoroutineScope()
    val o = rememberLoad { api.get(host, "/api/groups").arr("groups") }
    var naming by remember { mutableStateOf<JSONObject?>(null) }
    LoadedBox(o) { list ->
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { OutlinedButton(onClick = { naming = JSONObject() }) { Text(stringResource(R.string.group_new)) } }
            items(list, key = { it.optLong("id") }) { g ->
                SectionCard(Modifier.clickable { naming = g }) {
                    Text(g.str("name"), fontWeight = FontWeight.SemiBold)
                    Text(stringResource(R.string.group_members, g.optInt("members")), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    naming?.let { g ->
        app.yanos.client.ui.apps.NameDialog(stringResource(if (g.has("id")) R.string.group_rename else R.string.group_new), g.str("name"), { naming = null }) { name ->
            naming = null
            scope.launch {
                runCatching { if (g.has("id")) api.put(host, "/api/groups/${g.optLong("id")}", JSONObject().put("name", name)) else api.post(host, "/api/groups", JSONObject().put("name", name)) }
                o.reload()
            }
        }
    }
}

/** Invitation links to the bot: how many uses, for how long, straight into a group. */
@Composable
private fun Invites(api: Api, host: String) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val o = rememberLoad { api.get(host, "/api/invites").arr("invites") to api.get(host, "/api/groups").arr("groups") }
    var creating by remember { mutableStateOf(false) }
    LoadedBox(o) { (list, groups) ->
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { OutlinedButton(onClick = { creating = true }) { Text(stringResource(R.string.invite_new)) } }
            items(list, key = { it.str("code") }) { i ->
                SectionCard {
                    Text(i.str("link"), fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                    Text(listOf(stringResource(R.string.invite_uses, i.optInt("used"), i.optInt("uses")), i.str("group_name")).filter { it.isNotEmpty() }.joinToString(" · "),
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row {
                        TextButton(onClick = { ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("invite", i.str("link"))) }) { Text(stringResource(R.string.copy)) }
                        TextButton(onClick = { scope.launch { runCatching { api.delete(host, "/api/invites/${i.str("code")}") }; o.reload() } }) { Text(stringResource(R.string.delete)) }
                    }
                }
            }
        }
        if (creating) {
            var uses by remember { mutableStateOf("1") }
            var days by remember { mutableStateOf("7") }
            var group by remember { mutableStateOf<Long?>(null) }
            AlertDialog(onDismissRequest = { creating = false }, title = { Text(stringResource(R.string.invite_new)) }, text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.compose.material3.OutlinedTextField(uses, { uses = it }, label = { Text(stringResource(R.string.invite_count)) }, singleLine = true)
                    androidx.compose.material3.OutlinedTextField(days, { days = it }, label = { Text(stringResource(R.string.invite_days)) }, singleLine = true)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        androidx.compose.material3.FilterChip(group == null, { group = null }, { Text("—") })
                        groups.forEach { g -> androidx.compose.material3.FilterChip(group == g.optLong("id"), { group = g.optLong("id") }, { Text(g.str("name")) }) }
                    }
                }
            }, confirmButton = {
                TextButton(onClick = {
                    creating = false
                    scope.launch {
                        runCatching { api.post(host, "/api/invites", JSONObject().put("uses", uses.toIntOrNull() ?: 1).put("days", days.toIntOrNull() ?: 7).apply { group?.let { put("group_id", it) } }) }
                        o.reload()
                    }
                }) { Text(stringResource(android.R.string.ok)) }
            }, dismissButton = { TextButton(onClick = { creating = false }) { Text(stringResource(android.R.string.cancel)) } })
        }
    }
}

/** System settings of YanOS: which apps every new person gets on their home screen. */
@Composable
private fun AdminSettings(api: Api, host: String) {
    val scope = rememberCoroutineScope()
    val o = rememberLoad { api.get(host, "/api/default-apps").optJSONArray("apps").let { a -> if (a == null) emptySet() else (0 until a.length()).map { a.getString(it) }.toSet() } to api.get(host, "/api/access").arr("apps") }
    LoadedBox(o) { (defaults, all) ->
        var chosen by remember { mutableStateOf(defaults) }
        LazyColumn(contentPadding = PaddingValues(vertical = 12.dp)) {
            item { app.yanos.client.ui.HyperCaption(stringResource(R.string.default_apps)) }
            item {
                app.yanos.client.ui.HyperGroup {
                    all.forEachIndexed { i, a ->
                        if (i > 0) app.yanos.client.ui.HyperDivider()
                        app.yanos.client.ui.HyperSwitch(a.str("title").ifEmpty { a.str("id") }, checked = a.str("id") in chosen, onChange = { on ->
                            chosen = if (on) chosen + a.str("id") else chosen - a.str("id")
                            scope.launch { runCatching { api.put(host, "/api/default-apps", JSONObject().put("apps", org.json.JSONArray(chosen.toList()))) } }
                        })
                    }
                }
            }
        }
    }
}
