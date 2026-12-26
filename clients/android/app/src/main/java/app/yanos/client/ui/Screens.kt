package app.yanos.client.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.outlined.BugReport
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.DeleteSweep
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.LibraryMusic
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.yanos.client.BuildConfigInfo
import app.yanos.client.R
import app.yanos.client.WebAppActivity
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.Release
import app.yanos.client.data.Reports
import app.yanos.client.data.Updates
import app.yanos.client.data.arr
import app.yanos.client.data.copyWith
import app.yanos.client.data.str
import app.yanos.client.ui.apps.occursOn
import app.yanos.client.ui.apps.today
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** The top bar of the main tabs: the menu button (side menu with the native apps), a title, actions. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainBar(title: String, actions: @Composable () -> Unit = {}) {
    val openMenu = LocalOpenMenu.current
    TopAppBar(title = { Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold) },
        navigationIcon = { IconButton(onClick = openMenu) { Icon(Icons.Filled.Menu, null) } }, actions = { actions() },
        windowInsets = androidx.compose.foundation.layout.WindowInsets(0),
        colors = androidx.compose.material3.TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background))
}

// ---------------------------------------------------------------- Home (the YanOS home: greeting and widgets)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(api: Api, me: JSONObject?, modifier: Modifier, go: (String) -> Unit, openApp: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val tasks = remember { Docs(api, "todo", "tasks") }
    val events = remember { Docs(api, "calendar", "events") }
    val notices = rememberLoad { api.get(api.launcherHost, "/api/notices") }
    val update = rememberLoad { Updates.latest(api) ?: Release(0, "", "", "", null) }
    val ts = rememberLoad { runCatching { tasks.list() }.getOrDefault(emptyList()) }
    val evs = rememberLoad { runCatching { events.list() }.getOrDefault(emptyList()) }
    val apps = rememberLoad { api.get(api.launcherHost, "/api/apps") }
    val hour = java.time.LocalTime.now().hour
    val greet = stringResource(when (hour) { in 5..11 -> R.string.morning; in 12..17 -> R.string.afternoon; in 18..22 -> R.string.evening; else -> R.string.night })
    val name = me?.str("nickname")?.ifEmpty { null } ?: me?.str("first_name").orEmpty()
    Column(modifier.fillMaxSize()) {
        MainBar("YanOS")
        PullToRefreshBox(notices.loading, onRefresh = { notices.reload(); update.reload(); ts.reload(); evs.reload() }) {
            LazyColumn(contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    Column(Modifier.padding(horizontal = 4.dp, vertical = 8.dp)) {
                        Text(LocalDate.now().format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)).replaceFirstChar { it.uppercase() },
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("$greet, $name", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                    }
                }
                val r = update.value
                if (r != null && Updates.newer(r, ctx)) item {
                    SectionCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Outlined.SystemUpdate, null, tint = MaterialTheme.colorScheme.primary)
                            Spacer(Modifier.size(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(R.string.update_ready_title, r.name), fontWeight = FontWeight.SemiBold)
                                Text(r.notes(), maxLines = 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                            }
                            FilledTonalButton(onClick = { go("profile") }) { Text(stringResource(R.string.update_open)) }
                        }
                    }
                }
                apps.value?.let { j ->
                    val home = j.optJSONArray("home")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
                    val list = j.arr("apps").filter { it.str("id") in home }.take(8)
                    if (list.isNotEmpty()) item {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            list.forEach { a -> AppTile(a, api) { if (a.str("id") in NATIVE_APPS) openApp(a.str("id")) else openWeb(ctx, api, a) } }
                        }
                    }
                }
                item {
                    SectionCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            AppIcon("todo", null, null, 24); Spacer(Modifier.size(8.dp))
                            Text(stringResource(R.string.w_today), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                            TextButton(onClick = { openApp("todo") }) { Text(stringResource(R.string.open)) }
                        }
                        val d0 = today()
                        val due = ts.value.orEmpty().filter { !it.optBoolean("done") && it.str("due").isNotEmpty() && it.str("due") <= d0 }.take(6)
                        if (due.isEmpty()) Text(stringResource(R.string.w_no_tasks), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        due.forEach { t ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(false, {
                                    scope.launch { runCatching { tasks.put(t.str("id"), t.copyWith("done" to true, "done_at" to System.currentTimeMillis() / 1000)) }; ts.reload() }
                                })
                                Text(t.str("title"), Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                                    color = if (t.str("due") < d0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
                            }
                        }
                    }
                }
                item {
                    SectionCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            AppIcon("calendar", null, null, 24); Spacer(Modifier.size(8.dp))
                            Text(stringResource(R.string.w_upcoming), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                            TextButton(onClick = { openApp("calendar") }) { Text(stringResource(R.string.open)) }
                        }
                        val upcoming = (0..6).flatMap { i -> val d = LocalDate.now().plusDays(i.toLong()); evs.value.orEmpty().filter { occursOn(it, d) }.map { d to it } }
                            .sortedWith(compareBy({ it.first }, { it.second.str("time") })).take(5)
                        if (upcoming.isEmpty()) Text(stringResource(R.string.w_no_events), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        upcoming.forEach { (d, e) ->
                            Row(Modifier.padding(vertical = 4.dp)) {
                                Text(if (d == LocalDate.now()) stringResource(R.string.cal_today) else d.format(DateTimeFormatter.ofPattern("EE d")),
                                    Modifier.width(72.dp), color = MaterialTheme.colorScheme.primary)
                                Text(listOf(e.str("time"), e.str("title")).filter { it.isNotEmpty() }.joinToString("  "), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                val items = notices.value?.arr("items").orEmpty().take(6)
                if (items.isNotEmpty()) item {
                    SectionCard {
                        SectionTitle(stringResource(R.string.notices))
                        items.forEach { n ->
                            Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).clickable {
                                scope.launch { runCatching { api.post(api.launcherHost, "/api/notices/read", JSONObject().put("ids", JSONArray().put(n.optLong("id")))) }; notices.reload() }
                                n.str("url").takeIf { it.isNotEmpty() }?.let { WebAppActivity.open(ctx, api, "https://${api.launcherHost}$it", "YanOS") }
                            }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Outlined.Notifications, null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.size(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(n.str("text").ifEmpty { n.str("kind") }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Text(date(n.optLong("ts")), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (!n.optBoolean("read")) Box(Modifier.size(8.dp).background(MaterialTheme.colorScheme.primary, CircleShape))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AppTile(a: JSONObject, api: Api, onClick: () -> Unit) {
    val title = a.str("title").ifEmpty { appTitle(a.str("id")) }
    Column(Modifier.width(80.dp).clip(MaterialTheme.shapes.medium).clickable(onClick = onClick).padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally) {
        AppIcon(a.str("id"), a.str("icon_url").ifEmpty { null }?.let { if (it.startsWith("http")) it else "https://${api.launcherHost}$it" }, a.str("icon"), 52)
        Spacer(Modifier.height(6.dp))
        Text(title, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

/** A web app with the session: its own address if it has one (no YanOS intro), else its page in the launcher. */
fun openWeb(ctx: android.content.Context, api: Api, a: JSONObject) {
    val url = a.str("url")
    val full = when {
        url.startsWith("http") -> url
        url.isNotEmpty() -> "https://${api.launcherHost}$url"
        else -> "https://${api.launcherHost}/#/a/${a.str("id")}"
    }
    WebAppActivity.open(ctx, api, full, a.str("title").ifEmpty { a.str("id").replaceFirstChar { it.uppercase() } })
}

private val TITLES = mapOf("chat" to "Chat", "ai" to "AI", "finance" to "Finance", "calories" to "Calories", "books" to "Books",
    "links" to "Links", "site" to "Site", "storage" to "Storage+", "assistant" to "Assistant", "sport" to "Sport", "work" to "Work")

@Composable
fun appTitle(id: String): String {
    val res = NATIVE.firstOrNull { it.first == id }?.second
    return if (res != null) stringResource(res) else TITLES[id] ?: id.replaceFirstChar { it.uppercase() }
}

// ---------------------------------------------------------------- Apps

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppsScreen(api: Api, modifier: Modifier, openNative: (String) -> Unit) {
    val ctx = LocalContext.current
    val apps = rememberLoad { api.get(api.launcherHost, "/api/apps") }
    Column(modifier.fillMaxSize()) {
        MainBar(stringResource(R.string.tab_apps))
        LoadedBox(apps) { j ->
            val list = j.arr("apps").filter { it.optBoolean("installed") || it.str("kind") == "link" || it.str("kind") == "static" }
            val (native, web) = list.partition { it.str("id") in NATIVE_APPS }
            PullToRefreshBox(apps.loading, onRefresh = apps.reload) {
                LazyVerticalGrid(GridCells.Adaptive(84.dp), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (native.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { SectionTitle(stringResource(R.string.apps_native)) }
                    items(native, key = { "n" + it.str("id") }) { a -> AppTile(a, api) { openNative(a.str("id")) } }
                    if (web.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { SectionTitle(stringResource(R.string.apps_more)) }
                    items(web, key = { "w" + it.str("id") }) { a -> AppTile(a, api) { openWeb(ctx, api, a) } }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- Profile, updates, bug reports

@Composable
fun ProfileScreen(api: Api, me: JSONObject?, modifier: Modifier, logout: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val latest = rememberLoad { Updates.latest(api) ?: Release(0, "", "", "", null) }
    val history = rememberLoad { Updates.history(api) }
    var progress by remember { mutableStateOf<Int?>(null) }
    var failed by remember { mutableStateOf(false) }
    var reporting by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf<String?>(null) }
    var cacheTick by remember { mutableStateOf(0) }
    var picking by remember { mutableStateOf<String?>(null) }
    var showHistory by remember { mutableStateOf(false) }
    val mediaUsed = remember(cacheTick) { app.yanos.client.data.Caches.size(app.yanos.client.data.Caches.mediaDir(ctx)) }
    val imageUsed = remember(cacheTick) { app.yanos.client.data.Caches.size(app.yanos.client.data.Caches.imageDir(ctx)) }
    Column(modifier.fillMaxSize()) {
        MainBar(stringResource(R.string.tab_profile))
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                HyperGroup {
                    HyperRow(listOf(me?.str("first_name"), me?.str("last_name")).filterNot { it.isNullOrEmpty() }.joinToString(" ").ifEmpty { "YanOS" },
                        listOfNotNull(me?.str("username")?.takeIf { it.isNotEmpty() }?.let { "@$it" }, if (me?.optBoolean("is_owner") == true) stringResource(R.string.role_owner) else null).joinToString(" · "),
                        leading = { AppIcon("home", null, null, 52) }, chevron = false)
                    HyperDivider()
                    HyperRow(stringResource(R.string.server), value = api.domain, icon = Icons.Outlined.Dns, chevron = false)
                    me?.let { HyperDivider(); HyperRow("YanOS ID", value = it.str("yanos_id"), icon = Icons.Outlined.Badge, chevron = false) }
                }
            }
            item { HyperCaption(stringResource(R.string.updates)) }
            item {
                val r = latest.value
                HyperGroup {
                    HyperRow(stringResource(R.string.installed), value = BuildConfigInfo.versionName(ctx), icon = Icons.Outlined.PhoneAndroid, chevron = false)
                    HyperDivider()
                    when {
                        latest.loading -> LinearProgressIndicator(Modifier.fillMaxWidth().padding(16.dp))
                        r != null && Updates.newer(r, ctx) -> {
                            HyperRow(stringResource(R.string.update_install, r.name), r.notes(), Icons.Outlined.SystemUpdate, onClick = {
                                if (progress != null) return@HyperRow
                                if (!ctx.packageManager.canRequestPackageInstalls()) {
                                    ctx.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))); return@HyperRow
                                }
                                failed = false; progress = 0
                                scope.launch { failed = !Updates.install(ctx, api, r) { progress = it }; progress = null }
                            })
                            progress?.let { LinearProgressIndicator({ it / 100f }, Modifier.fillMaxWidth().padding(16.dp, 0.dp, 16.dp, 12.dp)) }
                            if (failed) Text(stringResource(R.string.update_failed), Modifier.padding(16.dp, 0.dp, 16.dp, 12.dp), color = MaterialTheme.colorScheme.error)
                        }
                        else -> HyperRow(stringResource(R.string.update_check), stringResource(R.string.update_none), Icons.Outlined.SystemUpdate, onClick = { latest.reload(); history.reload() })
                    }
                    if (history.value.orEmpty().isNotEmpty()) {
                        HyperDivider()
                        HyperRow(stringResource(R.string.release_history), icon = Icons.Outlined.History, onClick = { showHistory = !showHistory })
                        if (showHistory) history.value.orEmpty().forEach { x ->
                            Column(Modifier.padding(start = 66.dp, end = 16.dp, bottom = 10.dp)) {
                                Text("${x.str("versionName")} · ${date(x.optLong("ts"))}", fontWeight = FontWeight.Medium)
                                Text(Release.pick(x), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
            item { HyperCaption(stringResource(R.string.cache)) }
            item {
                HyperGroup {
                    val mb = app.yanos.client.data.Caches.mediaMb(ctx)
                    HyperRow(stringResource(R.string.cache_media), stringResource(R.string.cache_used, bytes(mediaUsed)), Icons.Outlined.LibraryMusic,
                        value = if (mb == 0) stringResource(R.string.off) else "$mb MB", onClick = { picking = "media" })
                    HyperDivider()
                    HyperRow(stringResource(R.string.cache_images), stringResource(R.string.cache_used, bytes(imageUsed)), Icons.Outlined.Image,
                        value = "${app.yanos.client.data.Caches.imageMb(ctx)} MB", onClick = { picking = "images" })
                    HyperDivider()
                    HyperRow(stringResource(R.string.cache_clear), icon = Icons.Outlined.DeleteSweep, iconTint = MaterialTheme.colorScheme.error, chevron = false, onClick = {
                        app.yanos.client.data.Caches.clearMedia(ctx); app.yanos.client.data.Caches.clearImages(ctx); cacheTick++
                    })
                }
                Text(stringResource(R.string.cache_hint), Modifier.padding(28.dp, 8.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item { HyperCaption(stringResource(R.string.report_title)) }
            item {
                HyperGroup {
                    HyperRow(stringResource(R.string.report_bug), sent ?: stringResource(R.string.report_sub), Icons.Outlined.BugReport, onClick = { reporting = true })
                }
            }
            item {
                Spacer(Modifier.height(16.dp))
                HyperGroup { HyperRow(stringResource(R.string.logout), icon = Icons.AutoMirrored.Filled.Logout, iconTint = MaterialTheme.colorScheme.error, chevron = false, onClick = logout) }
            }
        }
    }
    picking?.let { which ->
        val options = if (which == "media") app.yanos.client.data.Caches.MEDIA_SIZES else app.yanos.client.data.Caches.IMAGE_SIZES
        AlertDialog(onDismissRequest = { picking = null }, title = { Text(stringResource(if (which == "media") R.string.cache_media else R.string.cache_images)) },
            text = {
                Column {
                    options.forEach { mb ->
                        Text(if (mb == 0) stringResource(R.string.off) else "$mb MB", Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).clickable {
                            if (which == "media") app.yanos.client.data.Caches.setMediaMb(ctx, mb) else app.yanos.client.data.Caches.setImageMb(ctx, mb)
                            picking = null; cacheTick++
                        }.padding(14.dp))
                    }
                    Text(stringResource(R.string.cache_restart), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }, confirmButton = { TextButton(onClick = { picking = null }) { Text(stringResource(android.R.string.cancel)) } })
    }
    if (reporting) {
        var text by remember { mutableStateOf("") }
        var withLog by remember { mutableStateOf(true) }
        AlertDialog(onDismissRequest = { reporting = false }, title = { Text(stringResource(R.string.report_bug)) },
            text = {
                Column {
                    OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), minLines = 4, placeholder = { Text(stringResource(R.string.report_hint)) })
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(withLog, { withLog = it }); Text(stringResource(R.string.report_log)) }
                }
            },
            confirmButton = {
                TextButton(enabled = text.isNotBlank(), onClick = {
                    reporting = false
                    scope.launch { sent = ctx.getString(if (Reports.bug(ctx, api, text, withLog)) R.string.report_sent else R.string.report_failed) }
                }) { Text(stringResource(R.string.send)) }
            },
            dismissButton = { TextButton(onClick = { reporting = false }) { Text(stringResource(android.R.string.cancel)) } })
    }
}
