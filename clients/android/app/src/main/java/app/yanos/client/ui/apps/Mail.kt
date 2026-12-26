package app.yanos.client.ui.apps

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Reply
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.yanos.client.R
import app.yanos.client.WebAppActivity
import app.yanos.client.data.Api
import app.yanos.client.data.arr
import app.yanos.client.data.objects
import app.yanos.client.data.str
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.bytes
import app.yanos.client.ui.date
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private fun addr(a: JSONArray?): String = a?.objects()?.joinToString(", ") { it.str("name").ifEmpty { it.str("email") } }.orEmpty()

/**
 * Mail as on the web (the same accounts, IMAP through YanOS): accounts and folders, the list with unread and
 * starred, search, reading (the letter's own HTML), attachments, reply, a new letter. Adding an account stays in
 * the web app (server settings), opened from here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MailApp(api: Api, close: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val accounts = rememberLoad { api.get(api.launcherHost, "/api/mail/accounts").arr("accounts") }
    var acc by remember { mutableStateOf<String?>(null) }
    var folder by remember { mutableStateOf("INBOX") }
    var q by remember { mutableStateOf("") }
    var tick by remember { mutableStateOf(0) }
    var reading by remember { mutableStateOf<Long?>(null) }
    var compose by remember { mutableStateOf<JSONObject?>(null) }
    BackHandler { when { compose != null -> compose = null; reading != null -> reading = null; else -> close() } }

    LoadedBox(accounts) { list ->
        if (list.isEmpty()) {
            Scaffold(topBar = { TopAppBar(title = { Text(stringResource(R.string.app_mail)) }, navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }) }) { pad ->
                Column(Modifier.padding(pad).padding(24.dp)) {
                    Text(stringResource(R.string.mail_no_accounts))
                    TextButton(onClick = { WebAppActivity.open(ctx, api, "https://${api.launcherHost}/#/a/mail", "Mail") }) { Text(stringResource(R.string.mail_add)) }
                }
            }
            return@LoadedBox
        }
        val a = acc ?: list.first().str("id").also { acc = it }
        val c = compose
        val r = reading
        when {
            c != null -> Compose(api, a, c) { sent -> compose = null; if (sent) tick++ }
            r != null -> Letter(api, a, folder, r, back = { reading = null; tick++ }, reply = { compose = it })
            else -> {
                val folders = rememberLoad(a) { runCatching { api.get(api.launcherHost, "/api/mail/${Uri.encode(a)}/folders").arr("folders") }.getOrDefault(emptyList()) }
                val msgs = rememberLoad(a, folder, tick, q) {
                    api.get(api.launcherHost, "/api/mail/${Uri.encode(a)}/messages?folder=${Uri.encode(folder)}&q=${Uri.encode(q)}").arr("items")
                }
                var searching by remember { mutableStateOf(false) }
                Scaffold(topBar = {
                    Column {
                        TopAppBar(title = { Text(list.firstOrNull { it.str("id") == a }?.str("email") ?: stringResource(R.string.app_mail), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
                            actions = { IconButton(onClick = { searching = !searching }) { Icon(Icons.Outlined.Search, null) } })
                        if (searching) OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), singleLine = true,
                            placeholder = { Text(stringResource(R.string.search)) })
                        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (list.size > 1) list.forEach { x -> FilterChip(a == x.str("id"), { acc = x.str("id"); folder = "INBOX" }, { Text(x.str("email")) }) }
                            folders.value.orEmpty().forEach { f -> FilterChip(folder == f.str("name"), { folder = f.str("name") }, { Text(folderTitle(f)) }) }
                        }
                    }
                }, floatingActionButton = {
                    ExtendedFloatingActionButton(onClick = { compose = JSONObject() }, icon = { Icon(Icons.Filled.Edit, null) }, text = { Text(stringResource(R.string.mail_write)) })
                }) { pad ->
                    LoadedBox(msgs, Modifier.padding(pad)) { items ->
                        PullToRefreshBox(msgs.loading, onRefresh = { tick++ }, Modifier.padding(pad)) {
                            LazyColumn(contentPadding = PaddingValues(bottom = 96.dp)) {
                                items(items, key = { it.optLong("uid") }) { m ->
                                    val unread = !m.optBoolean("seen")
                                    ListItem(
                                        headlineContent = { Text(m.str("from"), fontWeight = if (unread) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                        supportingContent = { Text(m.str("subject").ifEmpty { "—" }, maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = if (unread) FontWeight.SemiBold else FontWeight.Normal) },
                                        overlineContent = { Text(date(m.optLong("date")) + if (m.optBoolean("attach")) "  📎" else "") },
                                        leadingContent = {
                                            Box(Modifier.size(40.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                                                Text(m.str("from").take(1).uppercase(), color = MaterialTheme.colorScheme.onPrimaryContainer)
                                            }
                                        },
                                        trailingContent = {
                                            IconButton(onClick = {
                                                scope.launch {
                                                    runCatching { api.post(api.launcherHost, "/api/mail/${Uri.encode(a)}/flags", JSONObject().put("folder", folder).put("uids", JSONArray().put(m.optLong("uid")))
                                                        .put("flag", "flagged").put("on", !m.optBoolean("flagged"))) }
                                                    tick++
                                                }
                                            }) { Icon(if (m.optBoolean("flagged")) Icons.Filled.Star else Icons.Outlined.StarOutline, null) }
                                        },
                                        modifier = Modifier.clickable { reading = m.optLong("uid") })
                                }
                                if (items.isEmpty()) item { Text(stringResource(R.string.mail_empty), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun folderTitle(f: JSONObject): String = when (f.str("role")) {
    "inbox" -> stringResource(R.string.mail_inbox); "sent" -> stringResource(R.string.mail_sent); "drafts" -> stringResource(R.string.mail_drafts)
    "trash" -> stringResource(R.string.mail_trash); "junk", "spam" -> stringResource(R.string.mail_spam); "archive" -> stringResource(R.string.mail_archive)
    else -> f.str("title").ifEmpty { f.str("name") }
}

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Letter(api: Api, acc: String, folder: String, uid: Long, back: () -> Unit, reply: (JSONObject) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val m = rememberLoad(uid) { api.get(api.launcherHost, "/api/mail/${Uri.encode(acc)}/message?folder=${Uri.encode(folder)}&uid=$uid") }
    Scaffold(topBar = {
        TopAppBar(title = {}, navigationIcon = { IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }, actions = {
            m.value?.let { x -> IconButton(onClick = { reply(JSONObject().put("reply", JSONObject().put("uid", uid).put("folder", folder)).put("to", x.optJSONArray("reply_to")?.takeIf { it.length() > 0 }?.let { addrEmails(it) } ?: addrEmails(x.optJSONArray("from")))
                .put("subject", "Re: " + x.str("subject").removePrefix("Re: "))) }) { Icon(Icons.AutoMirrored.Filled.Reply, null) } }
            IconButton(onClick = {
                scope.launch { runCatching { api.post(api.launcherHost, "/api/mail/${Uri.encode(acc)}/delete", JSONObject().put("folder", folder).put("uids", JSONArray().put(uid))) }; back() }
            }) { Icon(Icons.Outlined.Delete, null) }
        })
    }) { pad ->
        LoadedBox(m, Modifier.padding(pad)) { x ->
            Column(Modifier.padding(pad).fillMaxSize()) {
                Column(Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp)) {
                    Text(x.str("subject").ifEmpty { "—" }, style = MaterialTheme.typography.titleLarge)
                    Text(addr(x.optJSONArray("from")), fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 8.dp))
                    Text(stringResource(R.string.mail_to) + " " + addr(x.optJSONArray("to")) + " · " + date(x.optLong("date")),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    x.optJSONArray("attachments")?.objects()?.forEach { at ->
                        TextButton(onClick = {
                            val req = android.app.DownloadManager.Request(Uri.parse("https://${api.launcherHost}/api/mail/${Uri.encode(acc)}/attachment?folder=${Uri.encode(folder)}&uid=$uid&i=${at.optInt("i")}"))
                                .setTitle(at.str("name")).setDescription("YanOS").addRequestHeader("cookie", "${Api.COOKIE}=${api.session(api.launcherHost)}")
                                .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "YanOS/" + at.str("name"))
                                .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                            ctx.getSystemService(android.app.DownloadManager::class.java).enqueue(req)
                        }) { Icon(Icons.Outlined.AttachFile, null); Text(" ${at.str("name")} · ${bytes(at.optLong("size"))}") }
                    }
                }
                val html = x.str("html").ifEmpty { "<pre style='white-space:pre-wrap;font-family:sans-serif'>" + android.text.TextUtils.htmlEncode(x.str("text")) + "</pre>" }
                AndroidView({ WebView(it).apply { settings.javaScriptEnabled = false; settings.loadWithOverviewMode = true; settings.useWideViewPort = true } },
                    Modifier.fillMaxWidth().weight(1f), update = { it.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'>$html", "text/html", "utf-8", null) })
            }
        }
    }
}

private fun addrEmails(a: JSONArray?) = a?.objects()?.joinToString(", ") { it.str("email") }.orEmpty()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Compose(api: Api, acc: String, start: JSONObject, done: (Boolean) -> Unit) {
    val scope = rememberCoroutineScope()
    var to by remember { mutableStateOf(start.str("to")) }
    var cc by remember { mutableStateOf("") }
    var subject by remember { mutableStateOf(start.str("subject")) }
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    Scaffold(topBar = {
        TopAppBar(title = { Text(stringResource(R.string.mail_new)) }, navigationIcon = { IconButton(onClick = { done(false) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
            actions = {
                IconButton(enabled = !sending && to.isNotBlank(), onClick = {
                    sending = true
                    scope.launch {
                        val body = JSONObject().put("to", to).put("cc", cc).put("subject", subject).put("text", text)
                        start.optJSONObject("reply")?.let { body.put("reply", it) }
                        runCatching { api.post(api.launcherHost, "/api/mail/${Uri.encode(acc)}/send", body) }
                            .onSuccess { done(true) }.onFailure { error = it.message; sending = false }
                    }
                }) { Icon(Icons.AutoMirrored.Filled.Send, null) }
            })
    }) { pad ->
        Column(Modifier.padding(pad).padding(16.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            OutlinedTextField(to, { to = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mail_to)) }, singleLine = true)
            OutlinedTextField(cc, { cc = it }, Modifier.fillMaxWidth(), label = { Text("Cc") }, singleLine = true)
            OutlinedTextField(subject, { subject = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mail_subject)) }, singleLine = true)
            OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth().weight(1f), label = { Text(stringResource(R.string.mail_text)) })
        }
    }
}
