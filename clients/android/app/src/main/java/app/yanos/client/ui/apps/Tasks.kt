package app.yanos.client.ui.apps

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.copyWith
import app.yanos.client.data.str
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

fun today(): String = LocalDate.now().toString()

/** The next date of a repeating task or event: daily, weekly, monthly, yearly (as the web app counts them). */
fun nextDate(d: String, repeat: String): String {
    val x = runCatching { LocalDate.parse(d) }.getOrElse { LocalDate.now() }
    return when (repeat) {
        "daily" -> x.plusDays(1); "weekly" -> x.plusWeeks(1); "monthly" -> x.plusMonths(1); "yearly" -> x.plusYears(1)
        else -> x
    }.toString()
}

/**
 * Tasks as on the web: smart views (Today, Important, Planned, All) and the person's lists, quick add, due date,
 * importance, subtasks, repeats (a done repeating task moves to its next date), completed ones at the bottom.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TasksApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val lists = remember { Docs(api, "todo", "lists") }
    val tasks = remember { Docs(api, "todo", "tasks") }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { lists.list() to tasks.list() }
    var view by remember { mutableStateOf("today") }
    var quick by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<JSONObject?>(null) }
    BackHandler { if (editing != null) editing = null else close() }

    fun save(t: JSONObject) = scope.launch { runCatching { tasks.put(t.str("id"), t) }; tick++ }
    fun toggle(t: JSONObject) {
        val rep = t.str("repeat")
        if (!t.optBoolean("done") && rep.isNotEmpty() && t.str("due").isNotEmpty()) {
            val subs = t.optJSONArray("subtasks") ?: JSONArray()
            for (i in 0 until subs.length()) subs.getJSONObject(i).put("done", false)
            save(t.copyWith("due" to nextDate(t.str("due"), rep), "subtasks" to subs))
        } else save(t.copyWith("done" to !t.optBoolean("done"), "done_at" to if (t.optBoolean("done")) null else System.currentTimeMillis() / 1000))
    }

    Scaffold(topBar = {
        TopAppBar(title = { Text(stringResource(R.string.app_tasks)) },
            navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
    }) { pad ->
        LoadedBox(data, Modifier.padding(pad)) { (ls, ts) ->
            val d0 = today()
            val shown = ts.filter { t ->
                when (view) {
                    "today" -> t.str("due").isNotEmpty() && t.str("due") <= d0
                    "important" -> t.optInt("priority") > 0
                    "planned" -> t.str("due").isNotEmpty()
                    "all" -> true
                    else -> t.str("list") == view
                }
            }.sortedWith(compareBy<JSONObject> { it.optBoolean("done") }.thenByDescending { it.optInt("priority") }
                .thenBy { it.str("due").ifEmpty { "9999" } }.thenByDescending { it.optLong("_created") })
            Column(Modifier.padding(pad).imePadding()) {
                Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("today" to R.string.tasks_today, "important" to R.string.tasks_important, "planned" to R.string.tasks_planned, "all" to R.string.tasks_all)
                        .forEach { (id, label) -> FilterChip(view == id, { view = id }, { Text(stringResource(label)) }) }
                    ls.forEach { l -> FilterChip(view == l.str("id"), { view = l.str("id") }, { Text(l.str("name")) }) }
                }
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(vertical = 8.dp)) {
                    items(shown, key = { it.str("id") }) { t ->
                        val subs = t.optJSONArray("subtasks")
                        Row(Modifier.fillMaxWidth().clickable { editing = t }.padding(horizontal = 8.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(t.optBoolean("done"), { toggle(t) })
                            Column(Modifier.weight(1f)) {
                                Text(t.str("title"), textDecoration = if (t.optBoolean("done")) TextDecoration.LineThrough else null,
                                    color = if (t.optBoolean("done")) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                                val meta = listOfNotNull(t.str("due").ifEmpty { null }?.let { if (it < d0 && !t.optBoolean("done")) "⚠ $it" else it },
                                    t.str("repeat").ifEmpty { null }?.let { "↻" },
                                    subs?.let { s -> if (s.length() > 0) "${(0 until s.length()).count { s.getJSONObject(it).optBoolean("done") }}/${s.length()}" else null })
                                if (meta.isNotEmpty()) Text(meta.joinToString(" · "), style = MaterialTheme.typography.bodySmall,
                                    color = if (t.str("due").let { it.isNotEmpty() && it < d0 } && !t.optBoolean("done")) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = { save(t.copyWith("priority" to if (t.optInt("priority") > 0) 0 else 1)) }) {
                                Icon(if (t.optInt("priority") > 0) Icons.Filled.Star else Icons.Outlined.StarOutline, null,
                                    tint = if (t.optInt("priority") > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline)
                            }
                        }
                    }
                    if (shown.isEmpty()) item { Text(stringResource(R.string.tasks_empty), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                OutlinedTextField(quick, { quick = it }, Modifier.fillMaxWidth().padding(12.dp), placeholder = { Text(stringResource(R.string.tasks_add)) },
                    singleLine = true, trailingIcon = {
                        IconButton(enabled = quick.isNotBlank(), onClick = {
                            val title = quick.trim(); quick = ""
                            val listId = if (view in listOf("today", "important", "planned", "all")) "" else view
                            scope.launch {
                                runCatching {
                                    tasks.create(JSONObject().put("title", title).put("due", if (view == "today") d0 else "")
                                        .put("priority", if (view == "important") 1 else 0).put("list", listId).put("done", false)
                                        .put("subtasks", JSONArray()).put("repeat", ""))
                                }
                                tick++
                            }
                        }) { Icon(Icons.AutoMirrored.Filled.Send, null) }
                    })
            }
        }
    }
    editing?.let { t -> TaskSheet(t, dismiss = { editing = null }, save = { save(it); editing = null },
        delete = { scope.launch { runCatching { tasks.delete(t.str("id")) }; tick++ }; editing = null }) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TaskSheet(t: JSONObject, dismiss: () -> Unit, save: (JSONObject) -> Unit, delete: () -> Unit) {
    var title by remember { mutableStateOf(t.str("title")) }
    var due by remember { mutableStateOf(t.str("due")) }
    var repeat by remember { mutableStateOf(t.str("repeat")) }
    var notes by remember { mutableStateOf(t.str("notes")) }
    val subs = remember { mutableStateOf((t.optJSONArray("subtasks") ?: JSONArray()).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }) }
    var newSub by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest = dismiss, confirmButton = {
        TextButton(onClick = {
            save(t.copyWith("title" to title, "due" to due, "repeat" to repeat, "notes" to notes, "subtasks" to JSONArray(subs.value)))
        }) { Text(stringResource(android.R.string.ok)) }
    }, dismissButton = { IconButton(onClick = delete) { Icon(Icons.Outlined.Delete, null) } }, text = {
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.title)) }) }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { picking = true }) { Icon(Icons.Outlined.Event, null); Text("  " + due.ifEmpty { stringResource(R.string.tasks_no_date) }) }
                    if (due.isNotEmpty()) TextButton(onClick = { due = "" }) { Text("✕") }
                }
            }
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("" to R.string.repeat_none, "daily" to R.string.repeat_daily, "weekly" to R.string.repeat_weekly,
                        "monthly" to R.string.repeat_monthly, "yearly" to R.string.repeat_yearly).forEach { (id, l) ->
                        FilterChip(repeat == id, { repeat = id }, { Text(stringResource(l)) })
                    }
                }
            }
            items(subs.value.size) { i ->
                val s = subs.value[i]
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(s.optBoolean("done"), { subs.value = subs.value.mapIndexed { j, x -> if (j == i) x.copyWith("done" to it) else x } })
                    Text(s.str("title"), Modifier.weight(1f))
                    IconButton(onClick = { subs.value = subs.value.filterIndexed { j, _ -> j != i } }) { Icon(Icons.Outlined.Delete, null) }
                }
            }
            item {
                OutlinedTextField(newSub, { newSub = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.tasks_add_sub)) }, singleLine = true,
                    trailingIcon = {
                        IconButton(enabled = newSub.isNotBlank(), onClick = {
                            subs.value = subs.value + JSONObject().put("id", java.util.UUID.randomUUID().toString().take(9)).put("title", newSub.trim()).put("done", false)
                            newSub = ""
                        }) { Icon(Icons.AutoMirrored.Filled.Send, null) }
                    })
            }
            item { OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.notes_field)) }, minLines = 2) }
        }
    })
    if (picking) {
        val st = rememberDatePickerState(initialSelectedDateMillis = runCatching { LocalDate.parse(due).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli() }.getOrNull())
        DatePickerDialog(onDismissRequest = { picking = false }, confirmButton = {
            TextButton(onClick = {
                st.selectedDateMillis?.let { due = Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString() }
                picking = false
            }) { Text(stringResource(android.R.string.ok)) }
        }) { DatePicker(st) }
    }
}
