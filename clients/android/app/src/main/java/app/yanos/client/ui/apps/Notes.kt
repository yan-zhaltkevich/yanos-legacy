package app.yanos.client.ui.apps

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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.FormatListBulleted
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckBox
import androidx.compose.material.icons.filled.FormatBold
import androidx.compose.material.icons.filled.FormatItalic
import androidx.compose.material.icons.filled.HorizontalRule
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Title
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.copyWith
import app.yanos.client.data.str
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.date
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Notebook colours of the web app (c0..c6). */
val NOTE_COLORS = listOf(0xFF5B8DEF, 0xFF34A853, 0xFFF4B400, 0xFFE8710A, 0xFFD93025, 0xFFA142F4, 0xFF12B5CB).map { Color(it) }

/**
 * Notes as on the web: notebooks → pages (pinned first, newest first), an editor with the same markup toolbar
 * (# heading, **bold**, _italic_, - list, - [ ] checkbox, link, ---), autosave, search over everything.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotesApp(api: Api, close: () -> Unit) {
    val books = remember { Docs(api, "notes", "notebooks") }
    val pages = remember { Docs(api, "notes", "pages") }
    var book by remember { mutableStateOf<JSONObject?>(null) }
    var page by remember { mutableStateOf<JSONObject?>(null) }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { books.list() to pages.list() }
    BackHandler { if (page != null) { page = null; tick++ } else if (book != null) book = null else close() }

    val p = page
    val b = book
    when {
        p != null -> NoteEditor(pages, p) { page = null; tick++ }
        b != null -> LoadedBox(data) { (_, ps) -> BookPages(b, ps.filter { it.str("notebook") == b.str("id") }, pages, back = { book = null }, open = { page = it }, reload = { tick++ }) }
        else -> LoadedBox(data) { (bs, ps) -> NotesHome(bs, ps, books, close, openBook = { book = it }, openPage = { page = it }, reload = { tick++ }) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NotesHome(bs: List<JSONObject>, ps: List<JSONObject>, books: Docs, close: () -> Unit,
                      openBook: (JSONObject) -> Unit, openPage: (JSONObject) -> Unit, reload: () -> Unit) {
    val scope = rememberCoroutineScope()
    var q by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf(false) }
    Scaffold(topBar = {
        TopAppBar(title = { Text(stringResource(R.string.app_notes)) },
            navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
    }, floatingActionButton = { FloatingActionButton(onClick = { creating = true }) { Icon(Icons.Filled.Add, null) } }) { pad ->
        LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.notes_search)) },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) }, singleLine = true, shape = RoundedCornerShape(28.dp))
            }
            if (q.isNotBlank()) {
                val found = ps.filter { (it.str("title") + " " + it.str("body")).contains(q, true) }
                items(found, key = { "f" + it.str("id") }) { pg -> PageRow(pg) { openPage(pg) } }
                if (found.isEmpty()) item { Text(stringResource(R.string.nothing), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            } else {
                item { Text(stringResource(R.string.notes_books), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp)) }
                items(bs.sortedBy { it.str("name").lowercase() }, key = { it.str("id") }) { nb ->
                    val n = ps.count { it.str("notebook") == nb.str("id") }
                    ListItem(headlineContent = { Text(nb.str("name"), fontWeight = FontWeight.Medium) },
                        supportingContent = { Text(stringResource(R.string.notes_pages_n, n)) },
                        leadingContent = {
                            Box(Modifier.size(40.dp).background(NOTE_COLORS[nb.optInt("color") % 7], RoundedCornerShape(12.dp)),
                                contentAlignment = androidx.compose.ui.Alignment.Center) {
                                Icon(Icons.AutoMirrored.Filled.FormatListBulleted, null, tint = Color.White)
                            }
                        },
                        modifier = Modifier.clickable { openBook(nb) })
                }
                if (bs.isEmpty()) item { Text(stringResource(R.string.notes_no_books), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
    }
    if (creating) NameDialog(stringResource(R.string.notes_new_book), "", { creating = false }) { name ->
        creating = false
        scope.launch { runCatching { books.create(JSONObject().put("name", name).put("color", bs.size % 7)) }; reload() }
    }
}

@Composable
private fun PageRow(pg: JSONObject, open: () -> Unit) {
    ListItem(
        headlineContent = { Text(pg.str("title").ifEmpty { stringResource(R.string.notes_untitled) }, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = {
            Text(date(pg.optLong("_updated")) + " · " + pg.str("body").replace('\n', ' ').take(80), maxLines = 2, overflow = TextOverflow.Ellipsis)
        },
        leadingContent = { Icon(if (pg.optBoolean("pinned")) Icons.Filled.PushPin else Icons.Outlined.Description, null) },
        modifier = Modifier.clickable(onClick = open))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BookPages(b: JSONObject, ps: List<JSONObject>, pages: Docs, back: () -> Unit, open: (JSONObject) -> Unit, reload: () -> Unit) {
    val scope = rememberCoroutineScope()
    val sorted = ps.sortedWith(compareByDescending<JSONObject> { it.optBoolean("pinned") }.thenByDescending { it.optLong("_updated") })
    Scaffold(topBar = {
        TopAppBar(title = { Text(b.str("name")) }, navigationIcon = { IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
    }, floatingActionButton = {
        FloatingActionButton(onClick = {
            scope.launch {
                runCatching { pages.create(JSONObject().put("notebook", b.str("id")).put("title", "").put("body", "").put("pinned", false)) }
                    .onSuccess { open(it) }
                reload()
            }
        }) { Icon(Icons.Filled.Add, null) }
    }) { pad ->
        LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(vertical = 8.dp)) {
            items(sorted, key = { it.str("id") }) { pg -> PageRow(pg) { open(pg) } }
            if (sorted.isEmpty()) item { Text(stringResource(R.string.notes_no_pages), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

private data class Tool(val icon: ImageVector, val kind: String, val text: String)

private val TOOLS = listOf(
    Tool(Icons.Filled.Title, "line", "# "), Tool(Icons.Filled.FormatBold, "wrap", "**"), Tool(Icons.Filled.FormatItalic, "wrap", "_"),
    Tool(Icons.AutoMirrored.Filled.FormatListBulleted, "line", "- "), Tool(Icons.Filled.CheckBox, "line", "- [ ] "),
    Tool(Icons.Filled.Link, "insert", "https://"), Tool(Icons.Filled.HorizontalRule, "insert", "\n---\n"),
)

/** The web toolbar's three kinds of action: prefix the line, wrap the selection, insert at the caret. */
private fun applyTool(v: TextFieldValue, t: Tool): TextFieldValue {
    val s = v.text
    val a = v.selection.min
    val e = v.selection.max
    return when (t.kind) {
        "wrap" -> TextFieldValue(s.substring(0, a) + t.text + s.substring(a, e) + t.text + s.substring(e), TextRange(a + t.text.length, e + t.text.length))
        "line" -> {
            val ls = s.lastIndexOf('\n', (a - 1).coerceAtLeast(0)).let { if (a == 0) 0 else if (it < 0) 0 else it + 1 }
            TextFieldValue(s.substring(0, ls) + t.text + s.substring(ls), TextRange(a + t.text.length))
        }
        else -> TextFieldValue(s.substring(0, a) + t.text + s.substring(e), TextRange(a + t.text.length))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NoteEditor(pages: Docs, start: JSONObject, back: () -> Unit) {
    val scope = rememberCoroutineScope()
    var doc by remember { mutableStateOf(start) }
    var title by remember { mutableStateOf(start.str("title")) }
    var body by remember { mutableStateOf(TextFieldValue(start.str("body"))) }
    var saved by remember { mutableStateOf(true) }
    var askDelete by remember { mutableStateOf(false) }
    suspend fun save() {
        val d = doc.copyWith("title" to title, "body" to body.text)
        runCatching { pages.put(doc.str("id"), d) }.onSuccess { doc = d; saved = true }
    }
    LaunchedEffect(title, body.text) {                     // autosave, like the web editor
        if (title == doc.str("title") && body.text == doc.str("body")) return@LaunchedEffect
        saved = false
        delay(800)
        save()
    }
    BackHandler { scope.launch { if (!saved) save(); back() } }
    Scaffold(topBar = {
        TopAppBar(title = { Text(if (saved) stringResource(R.string.saved) else stringResource(R.string.saving), style = MaterialTheme.typography.labelLarge) },
            navigationIcon = { IconButton(onClick = { scope.launch { if (!saved) save(); back() } }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
            actions = {
                IconButton(onClick = {
                    val d = doc.copyWith("pinned" to !doc.optBoolean("pinned"), "title" to title, "body" to body.text)
                    scope.launch { runCatching { pages.put(doc.str("id"), d) }.onSuccess { doc = d } }
                }) { Icon(if (doc.optBoolean("pinned")) Icons.Filled.PushPin else Icons.Outlined.PushPin, null) }
                IconButton(onClick = { askDelete = true }) { Icon(Icons.Outlined.Delete, null) }
            })
    }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding()) {
            val colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent)
            TextField(title, { title = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.notes_untitled)) },
                textStyle = MaterialTheme.typography.headlineSmall, colors = colors, singleLine = true)
            TextField(body, { body = it }, Modifier.fillMaxWidth().weight(1f), textStyle = MaterialTheme.typography.bodyLarge.copy(lineHeight = 24.sp),
                colors = colors, placeholder = { Text(stringResource(R.string.notes_body_hint)) })
            Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).horizontalScroll(rememberScrollState()).padding(horizontal = 4.dp)) {
                TOOLS.forEach { t -> IconButton(onClick = { body = applyTool(body, t) }) { Icon(t.icon, null) } }
            }
        }
    }
    if (askDelete) AlertDialog(onDismissRequest = { askDelete = false }, title = { Text(stringResource(R.string.delete_q_page)) },
        confirmButton = { TextButton(onClick = { askDelete = false; scope.launch { runCatching { pages.delete(doc.str("id")) }; back() } }) { Text(stringResource(R.string.delete)) } },
        dismissButton = { TextButton(onClick = { askDelete = false }) { Text(stringResource(android.R.string.cancel)) } })
}

@Composable
fun NameDialog(title: String, initial: String, dismiss: () -> Unit, ok: (String) -> Unit) {
    var v by remember { mutableStateOf(initial) }
    AlertDialog(onDismissRequest = dismiss, title = { Text(title) },
        text = { OutlinedTextField(v, { v = it }, singleLine = true, modifier = Modifier.fillMaxWidth()) },
        confirmButton = { TextButton(enabled = v.isNotBlank(), onClick = { ok(v.trim()) }) { Text(stringResource(android.R.string.ok)) } },
        dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(android.R.string.cancel)) } })
}
