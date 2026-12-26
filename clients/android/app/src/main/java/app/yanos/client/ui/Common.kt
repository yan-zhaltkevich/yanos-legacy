package app.yanos.client.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.yanos.client.R
import app.yanos.client.data.ApiError
import java.text.DateFormat
import java.util.Date

/** Something loaded from the server: shows a spinner, the error with a retry button, or the content. */
class Loaded<T>(val value: T?, val error: String?, val loading: Boolean, val reload: () -> Unit)

@Composable
fun <T> rememberLoad(vararg keys: Any?, load: suspend () -> T): Loaded<T> {
    var tick by remember { mutableIntStateOf(0) }
    var value by remember { mutableStateOf<T?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(tick, *keys) {
        loading = true
        try {
            value = load()
            error = null
        } catch (e: ApiError) {
            error = if (e.status == 0) "offline" else e.message
        } catch (e: Exception) {
            error = e.message ?: "error"
        }
        loading = false
    }
    return Loaded(value, error, loading) { tick++ }
}

@Composable
fun <T> LoadedBox(l: Loaded<T>, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    val v = l.value
    when {
        v != null -> content(v)
        l.loading -> Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        else -> ErrorState(l.error ?: "error", modifier, l.reload)
    }
}

@Composable
fun ErrorState(error: String, modifier: Modifier = Modifier, retry: () -> Unit) {
    Column(modifier.fillMaxSize().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center) {
        Icon(Icons.Outlined.CloudOff, null, Modifier.size(48.dp), tint = MaterialTheme.colorScheme.outline)
        Spacer(Modifier.padding(8.dp))
        Text(if (error == "offline") stringResource(R.string.offline) else error,
            style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.padding(8.dp))
        Button(onClick = retry) { Text(stringResource(R.string.retry)) }
    }
}

@Composable
fun SectionCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Card(modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        elevation = CardDefaults.cardElevation(0.dp)) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 16.dp)) { content() }
    }
}

@Composable
fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(bottom = 8.dp))
}

@Composable
fun Stat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Medium)
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun KeyValue(key: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Text(key, Modifier.width(140.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value)
    }
}

fun bytes(n: Long): String = when {
    n >= 1L shl 30 -> "%.1f GB".format(n / (1L shl 30).toDouble())
    n >= 1L shl 20 -> "%.1f MB".format(n / (1L shl 20).toDouble())
    n >= 1L shl 10 -> "%.0f KB".format(n / 1024.0)
    else -> "$n B"
}

fun date(ts: Long): String = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(ts * 1000))

/**
 * An app's icon exactly as on the web launcher: the YanOS drawing (exported from icons.js into assets/icons by
 * tools/android/export-icons.js), else the app's own picture (icon_url), else its emoji. No tile behind it.
 */
@Composable
fun AppIcon(id: String, url: String?, emoji: String?, size: Int) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val asset = remember(id) { runCatching { ctx.assets.open("icons/$id.svg").close(); true }.getOrDefault(false) }
    Box(Modifier.size(size.dp), contentAlignment = Alignment.Center) {
        when {
            asset -> coil3.compose.AsyncImage("file:///android_asset/icons/$id.svg", null, Modifier.size(size.dp))
            url != null -> coil3.compose.AsyncImage(url, null, Modifier.size(size.dp).clip(MaterialTheme.shapes.medium))
            else -> Text(emoji?.takeIf { it.isNotEmpty() && !Regex("^[\\w.\\-/]+$").matches(it) } ?: "🧩",
                fontSize = (size * 0.62).sp)
        }
    }
}
