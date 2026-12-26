package app.yanos.client.ui

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.AudioFile
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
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
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import app.yanos.client.R
import app.yanos.client.VideoActivity
import app.yanos.client.data.Api
import app.yanos.client.data.Updates
import app.yanos.client.data.arr
import app.yanos.client.data.str
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/** A picture from YanOS Drive, with the person's session (thumb = the small preview for grids). */
@Composable
fun DriveImage(api: Api, id: String, thumb: Boolean, modifier: Modifier, crop: Boolean = true) {
    val ctx = LocalContext.current
    val req = remember(id, thumb) {
        ImageRequest.Builder(ctx).data("https://${api.launcherHost}/api/files/$id/${if (thumb) "thumb" else "content"}")
            .httpHeaders(NetworkHeaders.Builder().set("cookie", "${Api.COOKIE}=${api.session(api.launcherHost)}").build()).build()
    }
    AsyncImage(req, null, modifier, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit)
}

fun isImage(f: JSONObject) = f.str("mime").startsWith("image/")
fun isVideo(f: JSONObject) = f.str("mime").startsWith("video/")
fun isAudio(f: JSONObject) = f.str("mime").startsWith("audio/")

/** Saves a Drive file into Downloads with the system downloader (shows in the notification and in Downloads). */
fun download(ctx: Context, api: Api, f: JSONObject) {
    val req = DownloadManager.Request(Uri.parse("https://${api.launcherHost}/api/files/${f.str("id")}/content"))
        .setTitle(f.str("name")).setDescription("YanOS")
        .addRequestHeader("cookie", "${Api.COOKIE}=${api.session(api.launcherHost)}")
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "YanOS/" + f.str("name"))
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
    ctx.getSystemService(DownloadManager::class.java).enqueue(req)
}

/**
 * Drive as on the web: folders, search, picture previews, open photos and videos right here, music, save to the
 * phone (system downloads, with a list of them), upload in the background (keeps going when the app is closed).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FilesScreen(api: Api, modifier: Modifier) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tick by remember { mutableStateOf(0) }
    val files = rememberLoad(tick) { api.get(api.launcherHost, "/api/files?kind=drive") }
    var folder by remember { mutableStateOf("") }
    var q by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<JSONObject?>(null) }
    var viewing by remember { mutableStateOf<Pair<List<JSONObject>, Int>?>(null) }
    var downloads by remember { mutableStateOf(false) }
    BackHandler(enabled = folder.isNotEmpty()) { folder = folder.substringBeforeLast('/', "") }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        uris.forEach { Uploads.start(ctx, it, folder) }
        if (uris.isNotEmpty()) scope.launch { delay(4000); tick++ }
    }
    if (downloads) { DownloadsScreen(modifier) { downloads = false }; return }
    Scaffold(modifier, topBar = {
        Column {
            MainBar(if (folder.isEmpty()) stringResource(R.string.tab_files) else folder.substringAfterLast('/')) {
                IconButton(onClick = { searching = !searching; q = "" }) { Icon(Icons.Outlined.Search, null) }
                IconButton(onClick = { downloads = true }) { Icon(Icons.Outlined.DownloadForOffline, null) }
            }
            if (searching) OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), singleLine = true,
                placeholder = { Text(stringResource(R.string.search)) }, shape = RoundedCornerShape(28.dp))
        }
    }, floatingActionButton = {
        ExtendedFloatingActionButton(onClick = { pick.launch(arrayOf("*/*")) }, icon = { Icon(Icons.Filled.Add, null) }, text = { Text(stringResource(R.string.upload)) })
    }) { pad ->
        LoadedBox(files, Modifier.padding(pad)) { j ->
            val all = j.arr("items")
            val usage = j.optJSONObject("usage")
            val sub = all.map { it.str("folder") }.filter { folder.isEmpty() && it.isNotEmpty() || it.startsWith("$folder/") }
                .map { it.removePrefix(if (folder.isEmpty()) "" else "$folder/").substringBefore('/') }.distinct().sorted()
            val here = if (q.isNotBlank()) all.filter { it.str("name").contains(q, true) } else all.filter { it.str("folder") == folder }
            PullToRefreshBox(files.loading, onRefresh = { tick++ }, Modifier.padding(pad)) {
                LazyColumn(contentPadding = PaddingValues(bottom = 96.dp)) {
                    usage?.let { u -> item { Text(bytes(u.optLong("bytes", u.optLong("size"))) + " · " + all.size, Modifier.padding(16.dp, 4.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) } }
                    if (q.isBlank()) items(sub, key = { "d$it" }) { d ->
                        ListItem(headlineContent = { Text(d) }, leadingContent = { Icon(Icons.Outlined.Folder, null, tint = MaterialTheme.colorScheme.primary) },
                            supportingContent = { Text("${all.count { it.str("folder") == (if (folder.isEmpty()) d else "$folder/$d") || it.str("folder").startsWith((if (folder.isEmpty()) d else "$folder/$d") + "/") }}") },
                            modifier = Modifier.clickable { folder = if (folder.isEmpty()) d else "$folder/$d" })
                    }
                    items(here.sortedByDescending { it.optLong("created_at") }, key = { it.str("id") }) { f ->
                        ListItem(
                            headlineContent = { Text(f.str("name"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            supportingContent = { Text(listOf(bytes(f.optLong("size")), date(f.optLong("created_at"))).joinToString(" · ")) },
                            leadingContent = {
                                Box(Modifier.size(48.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.secondaryContainer), contentAlignment = Alignment.Center) {
                                    when {
                                        isImage(f) -> DriveImage(api, f.str("id"), true, Modifier.fillMaxSize())
                                        isVideo(f) -> Icon(Icons.Outlined.Movie, null)
                                        isAudio(f) -> Icon(Icons.Outlined.AudioFile, null)
                                        else -> Icon(Icons.Outlined.Description, null)
                                    }
                                }
                            },
                            trailingContent = {
                                Row {
                                    IconButton(onClick = { download(ctx, api, f) }) { Icon(Icons.Outlined.Download, null) }
                                    IconButton(onClick = { deleting = f }) { Icon(Icons.Outlined.Delete, null) }
                                }
                            },
                            modifier = Modifier.clickable {
                                when {
                                    isImage(f) -> { val imgs = here.filter(::isImage); viewing = imgs to imgs.indexOf(f) }
                                    isVideo(f) -> VideoActivity.open(ctx, api, f.str("id"), f.str("name"))
                                    else -> download(ctx, api, f)
                                }
                            })
                    }
                }
            }
        }
    }
    viewing?.let { (list, i) -> ImageViewer(api, list, i) { viewing = null } }
    deleting?.let { f ->
        AlertDialog(onDismissRequest = { deleting = null }, title = { Text(stringResource(R.string.delete_q)) }, text = { Text(f.str("name")) },
            confirmButton = { TextButton(onClick = { deleting = null; scope.launch { runCatching { api.delete(api.launcherHost, "/api/files/${f.str("id")}") }; tick++ } }) { Text(stringResource(R.string.delete)) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(android.R.string.cancel)) } })
    }
}

/** Full-screen photos: swipe between them, pinch to zoom, double-tap-free and simple; save or close. */
@Composable
fun ImageViewer(api: Api, list: List<JSONObject>, start: Int, close: () -> Unit) {
    val ctx = LocalContext.current
    var i by remember { mutableStateOf(start.coerceIn(0, (list.size - 1).coerceAtLeast(0))) }
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        var scale by remember(i) { mutableFloatStateOf(1f) }
        var off by remember(i) { mutableStateOf(Offset.Zero) }
        var drag by remember(i) { mutableFloatStateOf(0f) }
        Box(Modifier.fillMaxSize().background(Color.Black).pointerInput(i) {
            detectTransformGestures { _, pan, zoom, _ ->
                scale = (scale * zoom).coerceIn(1f, 6f)
                if (scale > 1.01f) off += pan else {
                    drag += pan.x
                    if (drag < -180 && i < list.size - 1) { i++; drag = 0f } else if (drag > 180 && i > 0) { i--; drag = 0f }
                }
            }
        }) {
            list.getOrNull(i)?.let { f ->
                DriveImage(api, f.str("id"), false, Modifier.fillMaxSize().graphicsLayer(scaleX = scale, scaleY = scale, translationX = off.x, translationY = off.y), crop = false)
                Row(Modifier.align(Alignment.TopCenter).fillMaxWidth().safeDrawingPadding().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = close) { Icon(Icons.Filled.Close, null, tint = Color.White) }
                    Text("${i + 1} / ${list.size}  ·  ${f.str("name")}", Modifier.weight(1f), color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    IconButton(onClick = { download(ctx, api, f) }) { Icon(Icons.Outlined.Download, null, tint = Color.White) }
                }
            }
        }
    }
}

/** What the system downloader is doing for YanOS: progress, done, failed; tap a finished one to open it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DownloadsScreen(modifier: Modifier, back: () -> Unit) {
    val ctx = LocalContext.current
    val dm = ctx.getSystemService(DownloadManager::class.java)
    var rows by remember { mutableStateOf(emptyList<Triple<Long, String, Pair<Int, Int>>>()) }
    BackHandler(onBack = back)
    LaunchedEffect(Unit) {
        while (true) {
            val out = mutableListOf<Triple<Long, String, Pair<Int, Int>>>()
            dm.query(DownloadManager.Query()).use { c ->
                while (c.moveToNext()) {
                    if (c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_DESCRIPTION)) != "YanOS") continue
                    val done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                    out += Triple(c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)), c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)),
                        c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) to (if (total > 0) (done * 100 / total).toInt() else 0))
                }
            }
            rows = out.sortedByDescending { it.first }
            delay(700)
        }
    }
    Scaffold(modifier, topBar = {
        TopAppBar(title = { Text(stringResource(R.string.downloads)) }, navigationIcon = { IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
    }) { pad ->
        LazyColumn(Modifier.padding(pad)) {
            if (rows.isEmpty()) item { Text(stringResource(R.string.downloads_empty), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(rows, key = { it.first }) { (id, title, st) ->
                val (status, pct) = st
                ListItem(headlineContent = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    supportingContent = {
                        Column {
                            Text(stringResource(when (status) { DownloadManager.STATUS_SUCCESSFUL -> R.string.dl_done; DownloadManager.STATUS_FAILED -> R.string.dl_failed
                                DownloadManager.STATUS_PAUSED -> R.string.dl_paused; else -> R.string.dl_running }) + if (status == DownloadManager.STATUS_RUNNING) " · $pct%" else "")
                            if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING) LinearProgressIndicator({ pct / 100f }, Modifier.fillMaxWidth().padding(top = 4.dp))
                        }
                    },
                    trailingContent = { IconButton(onClick = { dm.remove(id) }) { Icon(Icons.Outlined.Delete, null) } },
                    modifier = Modifier.clickable(enabled = status == DownloadManager.STATUS_SUCCESSFUL) {
                        dm.getUriForDownloadedFile(id)?.let { u ->
                            runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, dm.getMimeTypeForDownloadedFile(id)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        }
                    })
            }
        }
    }
}

/** Uploads to Drive in the background, one worker per file, with a progress notification. Up to 20 MB per file. */
object Uploads {
    fun start(ctx: Context, uri: Uri, folder: String) {
        ctx.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION).runCatching { }
        WorkManager.getInstance(ctx).enqueue(OneTimeWorkRequestBuilder<Worker>()
            .setInputData(workDataOf("uri" to uri.toString(), "folder" to folder)).build())
    }

    class Worker(ctx: Context, p: WorkerParameters) : CoroutineWorker(ctx, p) {
        override suspend fun getForegroundInfo(): ForegroundInfo {
            val n = androidx.core.app.NotificationCompat.Builder(applicationContext, Updates.CHANNEL_NOTICES).setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(applicationContext.getString(R.string.uploading)).setProgress(0, 0, true).build()
            return if (android.os.Build.VERSION.SDK_INT >= 34) ForegroundInfo(7, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else ForegroundInfo(7, n)
        }

        override suspend fun doWork(): Result {
            val api = Api(applicationContext)
            val uri = Uri.parse(inputData.getString("uri") ?: return Result.failure())
            val folder = inputData.getString("folder").orEmpty()
            val cr = applicationContext.contentResolver
            runCatching { setForeground(getForegroundInfo()) }
            val name = cr.query(uri, null, null, null, null)?.use { c -> c.moveToFirst(); c.getString(c.getColumnIndexOrThrow(android.provider.OpenableColumns.DISPLAY_NAME)) } ?: "file"
            return try {
                val bytes = cr.openInputStream(uri)!!.use { it.readBytes() }
                if (bytes.size > 20 * 1024 * 1024) {
                    Updates.notify(applicationContext, name.hashCode(), Updates.CHANNEL_NOTICES, name, applicationContext.getString(R.string.too_big), "home")
                    return Result.failure()
                }
                api.upload(api.launcherHost, "/api/files?kind=drive&name=" + Uri.encode(name) + "&folder=" + Uri.encode(folder), bytes, cr.getType(uri) ?: "application/octet-stream")
                Updates.notify(applicationContext, name.hashCode(), Updates.CHANNEL_NOTICES, applicationContext.getString(R.string.uploaded, name), folder.ifEmpty { "YanOS" }, "home")
                Result.success()
            } catch (e: Exception) {
                if (runAttemptCount < 3) Result.retry() else Result.failure()
            }
        }
    }
}

@Suppress("unused") private fun keep(f: File) = f
