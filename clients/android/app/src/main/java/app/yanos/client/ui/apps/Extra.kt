package app.yanos.client.ui.apps

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.ApiError
import app.yanos.client.data.Docs
import app.yanos.client.data.arr
import app.yanos.client.data.str
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.SectionCard
import app.yanos.client.ui.Stat
import app.yanos.client.ui.date
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AppScaffold(title: String, close: () -> Unit, actions: @Composable () -> Unit = {}, fab: @Composable () -> Unit = {},
                        content: @Composable (PaddingValues) -> Unit) {
    BackHandler(onBack = close)
    Scaffold(topBar = {
        TopAppBar(title = { Text(title, fontWeight = FontWeight.SemiBold) }, navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
            actions = { actions() })
    }, floatingActionButton = fab, content = content)
}

@Composable
private fun Bubble(text: String, mine: Boolean, name: String? = null) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 3.dp), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Column(Modifier.widthIn(max = 300.dp).background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
            RoundedCornerShape(20.dp, 20.dp, if (mine) 6.dp else 20.dp, if (mine) 20.dp else 6.dp)).padding(12.dp, 8.dp)) {
            name?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary) }
            Text(text, color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
        }
    }
}

@Composable
private fun InputBar(hint: String, busy: Boolean, send: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().padding(8.dp).imePadding(), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(text, { text = it }, Modifier.weight(1f), placeholder = { Text(hint) }, shape = RoundedCornerShape(28.dp), maxLines = 5)
        IconButton(enabled = text.isNotBlank() && !busy, onClick = { val t = text.trim(); text = ""; send(t) }) { Icon(Icons.AutoMirrored.Filled.Send, null) }
    }
}

// ---------------------------------------------------------------- Assistant

/** The YanOS assistant: writes in plain words, it acts on tasks, calendar, notes and money (the same agent as on the web). */
@Composable
fun AssistantApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val msgs = remember { mutableStateListOf<JSONObject>() }
    var busy by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    LaunchedEffect(msgs.size) { if (msgs.isNotEmpty()) list.animateScrollToItem(msgs.size - 1) }
    AppScaffold(stringResource(R.string.app_assistant), close, actions = { IconButton(onClick = { msgs.clear() }) { Icon(Icons.Filled.Refresh, null) } }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            LazyColumn(Modifier.weight(1f), state = list, contentPadding = PaddingValues(vertical = 8.dp)) {
                if (msgs.isEmpty()) item {
                    Column(Modifier.padding(24.dp)) {
                        Text(stringResource(R.string.assistant_hello), style = MaterialTheme.typography.titleLarge)
                        Text(stringResource(R.string.assistant_examples), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
                    }
                }
                items(msgs.size) { i -> val m = msgs[i]; Bubble(m.str("text"), m.str("role") == "user") }
                if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth().padding(24.dp)) }
            }
            InputBar(stringResource(R.string.assistant_hint), busy) { t ->
                msgs += JSONObject().put("role", "user").put("text", t)
                busy = true
                scope.launch {
                    val reply = try {
                        val r = api.post(api.launcherHost, "/api/assistant/chat", JSONObject().put("messages", JSONArray(msgs.toList()))
                            .put("now", java.time.LocalDateTime.now().toString().take(16)))
                        r.str("reply").ifEmpty { "…" }
                    } catch (e: ApiError) { "⚠ " + e.message }
                    msgs += JSONObject().put("role", "assistant").put("text", reply)
                    busy = false
                }
            }
        }
    }
}

// ---------------------------------------------------------------- Chat

/** Chats of YanOS: the list with the last message, a conversation that refreshes by itself, sending. */
@Composable
fun ChatApp(api: Api, close: () -> Unit) {
    var open by remember { mutableStateOf<JSONObject?>(null) }
    val chats = rememberLoad(open == null) { api.get(api.launcherHost, "/api/chat").arr("chats") }
    val o = open
    if (o != null) { Conversation(api, o) { open = null }; return }
    AppScaffold(stringResource(R.string.app_chat), close) { pad ->
        LoadedBox(chats, Modifier.padding(pad)) { list ->
            LazyColumn(Modifier.padding(pad)) {
                items(list, key = { it.str("id") }) { c ->
                    val last = c.optJSONObject("last")
                    ListItem(headlineContent = { Text(c.str("title"), fontWeight = FontWeight.Medium) },
                        supportingContent = { last?.let { Text((if (it.optBoolean("mine")) "→ " else it.str("name") + ": ") + it.str("text"), maxLines = 1, overflow = TextOverflow.Ellipsis) } },
                        leadingContent = {
                            Box(Modifier.size(48.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                                Text(c.str("title").take(1).uppercase(), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.titleMedium)
                            }
                        },
                        trailingContent = { if (c.optInt("unread") > 0) Box(Modifier.background(MaterialTheme.colorScheme.primary, CircleShape).padding(8.dp, 2.dp)) { Text("${c.optInt("unread")}", color = MaterialTheme.colorScheme.onPrimary) } },
                        modifier = Modifier.clickable { open = c })
                }
                if (list.isEmpty()) item { Text(stringResource(R.string.nothing), Modifier.padding(24.dp)) }
            }
        }
    }
}

@Composable
private fun Conversation(api: Api, chat: JSONObject, back: () -> Unit) {
    val scope = rememberCoroutineScope()
    val cid = Uri.encode(chat.str("id"))
    val msgs = remember { mutableStateListOf<JSONObject>() }
    val list = rememberLazyListState()
    LaunchedEffect(cid) {
        while (true) {
            val after = msgs.lastOrNull()?.optLong("id") ?: 0
            runCatching { api.get(api.launcherHost, "/api/chat/$cid/messages?after=$after").arr("messages") }.getOrNull()?.let { new ->
                val known = msgs.map { it.optLong("id") }.toSet()
                msgs += new.filter { it.optLong("id") !in known }
            }
            delay(3000)
        }
    }
    LaunchedEffect(msgs.size) { if (msgs.isNotEmpty()) list.animateScrollToItem(msgs.size - 1) }
    AppScaffold(chat.str("title"), back) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            LazyColumn(Modifier.weight(1f), state = list, contentPadding = PaddingValues(vertical = 8.dp)) {
                items(msgs.size) { i -> val m = msgs[i]; Bubble(m.str("text").ifEmpty { "📎" }, m.optBoolean("mine"), if (m.optBoolean("mine")) null else m.str("name")) }
            }
            InputBar(stringResource(R.string.chat_hint), false) { t ->
                scope.launch { runCatching { api.post(api.launcherHost, "/api/chat/$cid/messages", JSONObject().put("text", t)) } }
            }
        }
    }
}

// ---------------------------------------------------------------- Finance

/** Money as on the web: accounts with balances, income and expenses by month, quick add. Same data as the web (finance accounts and tx). */
@Composable
fun FinanceApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val accDb = remember { Docs(api, "finance", "accounts") }
    val txDb = remember { Docs(api, "finance", "tx") }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { accDb.list() to txDb.list() }
    var adding by remember { mutableStateOf(false) }
    AppScaffold(stringResource(R.string.app_finance), close, fab = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, null) } }) { pad ->
        LoadedBox(data, Modifier.padding(pad)) { (accs, txs) ->
            val month = java.time.LocalDate.now().toString().take(7)
            val inM = txs.filter { it.str("date").startsWith(month) }
            val income = inM.filter { it.str("type") == "income" }.sumOf { it.optDouble("amount", 0.0) }
            val spent = inM.filter { it.str("type") == "expense" }.sumOf { it.optDouble("amount", 0.0) }
            fun bal(a: JSONObject) = a.optDouble("start", 0.0) + txs.filter { it.str("account") == a.str("id") }.sumOf {
                when (it.str("type")) { "income" -> it.optDouble("amount", 0.0); "expense" -> -it.optDouble("amount", 0.0)
                    "transfer" -> -it.optDouble("amount", 0.0); else -> 0.0 } } + txs.filter { it.str("type") == "transfer" && it.str("to") == a.str("id") }.sumOf { it.optDouble("amount", 0.0) }
            LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    SectionCard {
                        Text(stringResource(R.string.fin_this_month), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Stat(stringResource(R.string.fin_income), "%.2f".format(income)); Stat(stringResource(R.string.fin_spent), "%.2f".format(spent)); Stat(stringResource(R.string.fin_left), "%.2f".format(income - spent))
                        }
                    }
                }
                item {
                    SectionCard {
                        Text(stringResource(R.string.fin_accounts), style = MaterialTheme.typography.titleMedium)
                        accs.forEach { a -> Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) { Text(a.str("name"), Modifier.weight(1f)); Text("%.2f %s".format(bal(a), a.str("currency")), fontWeight = FontWeight.SemiBold) } }
                    }
                }
                items(txs.sortedByDescending { it.str("date") + it.optLong("_created") }.take(80), key = { it.str("id") }) { t ->
                    val exp = t.str("type") == "expense"
                    ListItem(headlineContent = { Text(t.str("note").ifEmpty { t.str("category") }) },
                        supportingContent = { Text(t.str("date") + " · " + (accs.firstOrNull { it.str("id") == t.str("account") }?.str("name") ?: "")) },
                        trailingContent = { Text((if (exp) "−" else "+") + "%.2f".format(t.optDouble("amount", 0.0)), fontWeight = FontWeight.SemiBold,
                            color = if (exp) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary) })
                }
            }
            if (adding) {
                var amount by remember { mutableStateOf("") }
                var note by remember { mutableStateOf("") }
                var income2 by remember { mutableStateOf(false) }
                var acc by remember { mutableStateOf(accs.firstOrNull()?.str("id").orEmpty()) }
                AlertDialog(onDismissRequest = { adding = false }, title = { Text(stringResource(R.string.fin_add)) }, text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(!income2, { income2 = false }, { Text(stringResource(R.string.fin_expense)) }); FilterChip(income2, { income2 = true }, { Text(stringResource(R.string.fin_income)) })
                        }
                        OutlinedTextField(amount, { amount = it.replace(',', '.') }, label = { Text(stringResource(R.string.fin_amount)) }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                        OutlinedTextField(note, { note = it }, label = { Text(stringResource(R.string.notes_field)) }, singleLine = true)
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            accs.forEach { a -> FilterChip(acc == a.str("id"), { acc = a.str("id") }, { Text(a.str("name")) }) }
                        }
                    }
                }, confirmButton = {
                    TextButton(enabled = amount.toDoubleOrNull() != null, onClick = {
                        adding = false
                        scope.launch {
                            runCatching { txDb.create(JSONObject().put("type", if (income2) "income" else "expense").put("amount", amount.toDouble()).put("account", acc)
                                .put("category", if (income2) "salary" else "other").put("note", note).put("date", java.time.LocalDate.now().toString())) }
                            tick++
                        }
                    }) { Text(stringResource(android.R.string.ok)) }
                }, dismissButton = { TextButton(onClick = { adding = false }) { Text(stringResource(android.R.string.cancel)) } })
            }
        }
    }
}

// ---------------------------------------------------------------- Calories & Sport

/** Calories as on the web: today's meals and totals, add a meal in plain words (the AI counts it), days back and forth. */
@Composable
fun CaloriesApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val meals = remember { Docs(api, "calories", "meals") }
    var tick by remember { mutableStateOf(0) }
    var day by remember { mutableStateOf(java.time.LocalDate.now()) }
    val data = rememberLoad(tick) { meals.list() }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AppScaffold(stringResource(R.string.app_calories), close) { pad ->
        LoadedBox(data, Modifier.padding(pad)) { all ->
            val today = all.filter { it.str("date") == day.toString() }.sortedBy { it.str("time") }
            fun sum(k: String) = today.sumOf { m -> m.optJSONArray("items")?.let { a -> (0 until a.length()).sumOf { a.getJSONObject(it).optDouble(k, 0.0) } } ?: 0.0 }
            Column(Modifier.padding(pad).fillMaxSize()) {
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = { day = day.minusDays(1) }) { Text("‹") }
                            Text(if (day == java.time.LocalDate.now()) stringResource(R.string.cal_today) else day.toString(), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                            TextButton(onClick = { day = day.plusDays(1) }) { Text("›") }
                        }
                    }
                    item {
                        SectionCard {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Stat("kcal", "%.0f".format(sum("kcal"))); Stat(stringResource(R.string.protein), "%.0f".format(sum("protein")))
                                Stat(stringResource(R.string.fat), "%.0f".format(sum("fat"))); Stat(stringResource(R.string.carbs), "%.0f".format(sum("carbs")))
                            }
                        }
                    }
                    items(today, key = { it.str("id") }) { m ->
                        SectionCard {
                            Row { Text(m.str("time") + "  " + m.str("type"), Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                IconButton(onClick = { scope.launch { runCatching { meals.delete(m.str("id")) }; tick++ } }, Modifier.size(24.dp)) { Icon(Icons.Outlined.Delete, null) } }
                            m.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }?.forEach { x ->
                                Row(Modifier.fillMaxWidth()) { Text(x.str("name"), Modifier.weight(1f)); Text("%.0f kcal".format(x.optDouble("kcal", 0.0))) }
                            }
                        }
                    }
                    error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
                    if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                }
                InputBar(stringResource(R.string.calories_hint), busy) { t ->
                    busy = true; error = null
                    scope.launch {
                        try {
                            val r = api.post(api.launcherHost, "/api/calories/estimate", JSONObject().put("text", t))
                            meals.create(JSONObject().put("date", day.toString()).put("time", java.time.LocalTime.now().toString().take(5))
                                .put("type", "meal").put("items", r.optJSONArray("items") ?: JSONArray()).put("note", t))
                            tick++
                        } catch (e: ApiError) { error = e.message }
                        busy = false
                    }
                }
            }
        }
    }
}

/** Sport: workouts by date with minutes, distance and calories; add one quickly. */
@Composable
fun SportApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val db = remember { Docs(api, "sport", "workouts") }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { db.list() }
    var adding by remember { mutableStateOf(false) }
    val types = listOf("run", "walk", "bike", "gym", "swim", "yoga", "other")
    AppScaffold(stringResource(R.string.app_sport), close, fab = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, null) } }) { pad ->
        LoadedBox(data, Modifier.padding(pad)) { list ->
            val week = list.filter { it.str("date") >= java.time.LocalDate.now().minusDays(6).toString() }
            LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    SectionCard {
                        Text(stringResource(R.string.sport_week), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Stat(stringResource(R.string.sport_workouts), "${week.size}"); Stat(stringResource(R.string.sport_minutes), "${week.sumOf { it.optInt("minutes") }}")
                            Stat("km", "%.1f".format(week.sumOf { it.optDouble("distance_km", 0.0).let { d -> if (d.isNaN()) 0.0 else d } }))
                        }
                    }
                }
                items(list.sortedByDescending { it.str("date") }, key = { it.str("id") }) { w ->
                    ListItem(headlineContent = { Text(w.str("type").replaceFirstChar { it.uppercase() } + " · ${w.optInt("minutes")} min") },
                        supportingContent = { Text(listOfNotNull(w.str("date"), w.optDouble("distance_km", Double.NaN).takeIf { !it.isNaN() }?.let { "%.1f km".format(it) }, w.str("note").ifEmpty { null }).joinToString(" · ")) },
                        trailingContent = { IconButton(onClick = { scope.launch { runCatching { db.delete(w.str("id")) }; tick++ } }) { Icon(Icons.Outlined.Delete, null) } })
                }
            }
            if (adding) {
                var type by remember { mutableStateOf("run") }
                var minutes by remember { mutableStateOf("30") }
                var km by remember { mutableStateOf("") }
                AlertDialog(onDismissRequest = { adding = false }, title = { Text(stringResource(R.string.sport_add)) }, text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { types.forEach { t -> FilterChip(type == t, { type = t }, { Text(t) }) } }
                        OutlinedTextField(minutes, { minutes = it }, label = { Text(stringResource(R.string.sport_minutes)) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                        OutlinedTextField(km, { km = it.replace(',', '.') }, label = { Text("km") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    }
                }, confirmButton = {
                    TextButton(onClick = {
                        adding = false
                        scope.launch {
                            runCatching { db.create(JSONObject().put("type", type).put("date", java.time.LocalDate.now().toString()).put("minutes", minutes.toIntOrNull() ?: 0)
                                .put("distance_km", km.toDoubleOrNull() ?: JSONObject.NULL).put("note", "")) }
                            tick++
                        }
                    }) { Text(stringResource(android.R.string.ok)) }
                }, dismissButton = { TextButton(onClick = { adding = false }) { Text(stringResource(android.R.string.cancel)) } })
            }
        }
    }
}

// ---------------------------------------------------------------- Browser

/** A simple, fast browser: address or search, back, reload. Downloads go to the system downloader. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun BrowserApp(api: Api, close: () -> Unit) {
    var address by remember { mutableStateOf("https://www.google.com") }
    var web by remember { mutableStateOf<WebView?>(null) }
    var progress by remember { mutableStateOf(0) }
    var pending by remember { mutableStateOf<Array<String>?>(null) }
    var toast by remember { mutableStateOf<String?>(null) }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    BackHandler { web?.let { if (it.canGoBack()) it.goBack() else close() } ?: close() }
    pending?.let { (url, ua, name, mime) ->
        AlertDialog(onDismissRequest = { pending = null }, title = { Text(name) }, text = { Text(stringResource(R.string.dl_where)) },
            confirmButton = {
                TextButton(onClick = {
                    pending = null
                    // the Pi fetches it itself, with this page's cookies, straight into Drive → Downloads
                    scope.launch {
                        toast = runCatching {
                            api.post(api.launcherHost, "/api/browser/save", JSONObject().put("url", url).put("name", name).put("folder", "Downloads")
                                .put("cookie", android.webkit.CookieManager.getInstance().getCookie(url) ?: "").put("referer", web?.url ?: ""))
                            ctx.getString(R.string.dl_to_yanos_ok)
                        }.getOrElse { ctx.getString(R.string.dl_to_yanos_fail) + " " + it.message }
                    }
                }) { Text(stringResource(R.string.dl_to_yanos)) }
            },
            dismissButton = {
                TextButton(onClick = {
                    pending = null
                    ctx.getSystemService(android.app.DownloadManager::class.java).enqueue(android.app.DownloadManager.Request(Uri.parse(url)).setTitle(name)
                        .setDescription("YanOS").addRequestHeader("user-agent", ua).addRequestHeader("cookie", android.webkit.CookieManager.getInstance().getCookie(url) ?: "")
                        .setMimeType(mime).setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, "YanOS/$name")
                        .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED))
                }) { Text(stringResource(R.string.dl_to_phone)) }
            })
    }
    toast?.let { t -> LaunchedEffect(t) { delay(3500); toast = null } }
    Scaffold(topBar = {
        Column(Modifier.statusBarsPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) }
                OutlinedTextField(address, { address = it }, Modifier.weight(1f), singleLine = true, shape = RoundedCornerShape(28.dp),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = androidx.compose.ui.text.input.ImeAction.Go),
                    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onGo = {
                        val a = address.trim()
                        web?.loadUrl(if (a.contains(".") && !a.contains(" ")) (if (a.startsWith("http")) a else "https://$a") else "https://www.google.com/search?q=" + Uri.encode(a))
                    }))
                IconButton(onClick = { web?.reload() }) { Icon(Icons.Filled.Refresh, null) }
            }
            if (progress in 1..99) LinearProgressIndicator({ progress / 100f }, Modifier.fillMaxWidth())
            toast?.let { Text(it, Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.primaryContainer).padding(12.dp), color = MaterialTheme.colorScheme.onPrimaryContainer) }
        }
    }) { pad ->
        AndroidView({ ctx ->
            WebView(ctx).apply {
                web = this
                settings.javaScriptEnabled = true; settings.domStorageEnabled = true
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) { progress = 100; url?.let { address = it } }
                }
                webChromeClient = object : android.webkit.WebChromeClient() { override fun onProgressChanged(view: WebView?, p: Int) { progress = p } }
                setDownloadListener { url, ua, cd, mime, _ -> pending = arrayOf(url, ua, android.webkit.URLUtil.guessFileName(url, cd, mime), mime ?: "") }
                loadUrl(address)
            }
        }, Modifier.padding(pad).fillMaxSize().imePadding())
    }
}

