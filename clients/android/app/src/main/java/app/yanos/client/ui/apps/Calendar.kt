package app.yanos.client.ui.apps

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.copyWith
import app.yanos.client.data.str
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.rememberLoad
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale

/** Does a (possibly repeating) event fall on this day? */
fun occursOn(e: JSONObject, day: LocalDate): Boolean {
    val start = runCatching { LocalDate.parse(e.str("date")) }.getOrNull() ?: return false
    if (day.isBefore(start)) return false
    return when (e.str("repeat")) {
        "daily" -> true
        "weekly" -> start.dayOfWeek == day.dayOfWeek
        "monthly" -> start.dayOfMonth == day.dayOfMonth
        "yearly" -> start.dayOfMonth == day.dayOfMonth && start.month == day.month
        else -> start == day
    }
}

/**
 * The calendar as on the web: a month with dots under busy days, the chosen day's events and tasks below,
 * new and edited events with time, end, place, notes and repeat. Same data as the web app (calendar/events).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarApp(api: Api, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val events = remember { Docs(api, "calendar", "events") }
    val tasks = remember { Docs(api, "todo", "tasks") }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { events.list() to runCatching { tasks.list() }.getOrDefault(emptyList()) }
    var month by remember { mutableStateOf(YearMonth.now()) }
    var day by remember { mutableStateOf(LocalDate.now()) }
    var editing by remember { mutableStateOf<JSONObject?>(null) }
    BackHandler { if (editing != null) editing = null else close() }
    val loc = Locale.getDefault()

    Scaffold(topBar = {
        TopAppBar(title = { Text(stringResource(R.string.app_calendar)) },
            navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
            actions = { TextButton(onClick = { month = YearMonth.now(); day = LocalDate.now() }) { Text(stringResource(R.string.cal_today)) } })
    }, floatingActionButton = {
        FloatingActionButton(onClick = { editing = JSONObject().put("date", day.toString()).put("title", "") }) { Icon(Icons.Filled.Add, null) }
    }) { pad ->
        LoadedBox(data, Modifier.padding(pad)) { (evs, ts) ->
            LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(bottom = 96.dp)) {
                item {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { month = month.minusMonths(1) }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null) }
                        Text(month.month.getDisplayName(TextStyle.FULL_STANDALONE, loc).replaceFirstChar { it.uppercase() } + " " + month.year,
                            Modifier.weight(1f), textAlign = TextAlign.Center, style = MaterialTheme.typography.titleLarge)
                        IconButton(onClick = { month = month.plusMonths(1) }) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null) }
                    }
                }
                item {
                    Column(Modifier.padding(horizontal = 8.dp)) {
                        Row {
                            (1..7).forEach { i ->
                                Text(java.time.DayOfWeek.of(i).getDisplayName(TextStyle.SHORT_STANDALONE, loc), Modifier.weight(1f),
                                    textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        val first = month.atDay(1)
                        val lead = first.dayOfWeek.value - 1
                        val cells = lead + month.lengthOfMonth()
                        (0 until (cells + 6) / 7).forEach { w ->
                            Row {
                                (0 until 7).forEach { c ->
                                    val n = w * 7 + c - lead + 1
                                    Box(Modifier.weight(1f).aspectRatio(1f), contentAlignment = Alignment.Center) {
                                        if (n in 1..month.lengthOfMonth()) {
                                            val d = month.atDay(n)
                                            val sel = d == day
                                            val isToday = d == LocalDate.now()
                                            val busy = evs.any { occursOn(it, d) } || ts.any { it.str("due") == d.toString() && !it.optBoolean("done") }
                                            Column(Modifier.size(42.dp).background(if (sel) MaterialTheme.colorScheme.primary else Color.Transparent, CircleShape)
                                                .clickable { day = d }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                                                Text("$n", fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                                                    color = if (sel) MaterialTheme.colorScheme.onPrimary else if (isToday) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                                                if (busy) Box(Modifier.size(4.dp).background(if (sel) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary, CircleShape))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                item {
                    Text(day.dayOfWeek.getDisplayName(TextStyle.FULL_STANDALONE, loc).replaceFirstChar { it.uppercase() } + ", " + day.dayOfMonth + " " +
                        day.month.getDisplayName(TextStyle.FULL, loc), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(16.dp, 16.dp, 16.dp, 4.dp))
                }
                val dayEvents = evs.filter { occursOn(it, day) }.sortedBy { it.str("time").ifEmpty { "00:00" } }
                items(dayEvents, key = { "e" + it.str("id") }) { e ->
                    ListItem(headlineContent = { Text(e.str("title")) },
                        supportingContent = {
                            Text(listOf(listOf(e.str("time"), e.str("end")).filter { it.isNotEmpty() }.joinToString("–").ifEmpty { stringResource(R.string.cal_all_day) },
                                e.str("location"), if (e.str("repeat").isNotEmpty()) "↻" else "").filter { it.isNotEmpty() }.joinToString(" · "))
                        },
                        leadingContent = { Box(Modifier.size(10.dp).background(MaterialTheme.colorScheme.primary, CircleShape)) },
                        modifier = Modifier.clickable { editing = e })
                }
                val dayTasks = ts.filter { it.str("due") == day.toString() }
                items(dayTasks, key = { "t" + it.str("id") }) { t ->
                    ListItem(headlineContent = { Text((if (t.optBoolean("done")) "✓ " else "○ ") + t.str("title")) },
                        supportingContent = { Text(stringResource(R.string.app_tasks)) })
                }
                if (dayEvents.isEmpty() && dayTasks.isEmpty()) item {
                    Text(stringResource(R.string.cal_free), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    editing?.let { e ->
        EventDialog(e, dismiss = { editing = null }, save = { v ->
            editing = null
            scope.launch { runCatching { if (v.has("id") && v.str("id").isNotEmpty()) events.put(v.str("id"), v) else events.create(v) }; tick++ }
        }, delete = if (e.str("id").isNotEmpty()) ({ editing = null; scope.launch { runCatching { events.delete(e.str("id")) }; tick++ } }) else null)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EventDialog(e: JSONObject, dismiss: () -> Unit, save: (JSONObject) -> Unit, delete: (() -> Unit)?) {
    var title by remember { mutableStateOf(e.str("title")) }
    var date by remember { mutableStateOf(e.str("date")) }
    var time by remember { mutableStateOf(e.str("time")) }
    var end by remember { mutableStateOf(e.str("end")) }
    var place by remember { mutableStateOf(e.str("location")) }
    var notes by remember { mutableStateOf(e.str("notes")) }
    var repeat by remember { mutableStateOf(e.str("repeat")) }
    AlertDialog(onDismissRequest = dismiss,
        title = { Text(stringResource(if (e.str("id").isEmpty()) R.string.cal_new else R.string.cal_edit)) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.title)) }, singleLine = true) }
                item { OutlinedTextField(date, { date = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.cal_date)) }, singleLine = true) }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(time, { time = it }, Modifier.weight(1f), label = { Text(stringResource(R.string.cal_time)) }, singleLine = true, placeholder = { Text("09:00") })
                        OutlinedTextField(end, { end = it }, Modifier.weight(1f), label = { Text(stringResource(R.string.cal_end)) }, singleLine = true, placeholder = { Text("10:00") })
                    }
                }
                item { OutlinedTextField(place, { place = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.cal_place)) }, singleLine = true) }
                item {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("" to R.string.repeat_none, "daily" to R.string.repeat_daily, "weekly" to R.string.repeat_weekly,
                            "monthly" to R.string.repeat_monthly, "yearly" to R.string.repeat_yearly).forEach { (id, l) ->
                            FilterChip(repeat == id, { repeat = id }, { Text(stringResource(l)) })
                        }
                    }
                }
                item { OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.notes_field)) }, minLines = 2) }
            }
        },
        confirmButton = {
            TextButton(enabled = title.isNotBlank() && runCatching { LocalDate.parse(date) }.isSuccess, onClick = {
                save(e.copyWith("title" to title.trim(), "date" to date, "time" to time, "end" to end, "location" to place, "notes" to notes,
                    "repeat" to repeat, "color" to e.str("color")))
            }) { Text(stringResource(android.R.string.ok)) }
        },
        dismissButton = { Row { delete?.let { IconButton(onClick = it) { Icon(Icons.Outlined.Delete, null) } }; TextButton(onClick = dismiss) { Text(stringResource(android.R.string.cancel)) } } })
}
