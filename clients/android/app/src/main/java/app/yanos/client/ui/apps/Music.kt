package app.yanos.client.ui.apps

import android.content.ComponentName
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.RepeatOne
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.MusicNote
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.yanos.client.PlaybackService
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.arr
import app.yanos.client.data.copyWith
import app.yanos.client.data.str
import app.yanos.client.ui.HyperGroup
import app.yanos.client.ui.HyperRow
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.bytes
import app.yanos.client.ui.date
import app.yanos.client.ui.rememberLoad
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import com.google.common.util.concurrent.MoreExecutors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.abs
import kotlin.math.sin

private fun meta(f: JSONObject) = f.optJSONObject("meta") ?: JSONObject()
private fun trackTitle(f: JSONObject) = meta(f).str("title").ifEmpty { f.str("name").substringBeforeLast('.') }
private fun trackArtist(f: JSONObject) = meta(f).str("performer").ifEmpty { meta(f).str("artist") }
private fun mmss(ms: Long) = if (ms <= 0) "0:00" else "%d:%02d".format(ms / 60000, ms / 1000 % 60)

/** A track's cover (its own one set here, or the one embedded in the file), with a soft placeholder. */
@Composable
fun Cover(api: Api, f: JSONObject?, modifier: Modifier, version: Int = 0) {
    val ctx = LocalContext.current
    Box(modifier.clip(RoundedCornerShape(14.dp)).background(Brush.linearGradient(listOf(MaterialTheme.colorScheme.primary.copy(.85f), MaterialTheme.colorScheme.secondary))),
        contentAlignment = Alignment.Center) {
        Icon(Icons.Outlined.MusicNote, null, tint = Color.White.copy(.9f))
        if (f != null) {
            val req = remember(f.str("id"), version) {
                ImageRequest.Builder(ctx).data("https://${api.launcherHost}/api/files/${f.str("id")}/cover?v=$version")
                    .httpHeaders(NetworkHeaders.Builder().set("cookie", "${Api.COOKIE}=${api.session(api.launcherHost)}").build()).build()
            }
            AsyncImage(req, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
    }
}

/** Bars that dance with the music in the YanOS colours (drawn from the playback, they rest when it is paused). */
@Composable
fun Bars(playing: Boolean, modifier: Modifier, count: Int = 28) {
    val t = rememberInfiniteTransition(label = "bars")
    val phase by t.animateFloat(0f, (2 * Math.PI).toFloat(), infiniteRepeatable(tween(1400)), label = "p")
    val primary = MaterialTheme.colorScheme.primary
    val secondary = MaterialTheme.colorScheme.secondary
    Canvas(modifier) {
        val w = size.width / (count * 1.6f)
        for (i in 0 until count) {
            val v = if (playing) (0.25f + 0.75f * abs(sin(phase * (1 + i % 5 * 0.37f) + i * 0.61f) * sin(phase * 0.5f + i * 0.23f))) else 0.12f
            val h = size.height * v
            drawRoundRect(Brush.verticalGradient(listOf(primary, secondary), startY = size.height - h, endY = size.height),
                Offset(i * w * 1.6f, size.height - h), Size(w, h), CornerRadius(w / 2, w / 2))
        }
    }
}

/**
 * Music: the tracks of Drive with covers and playlists; a mini player and a full-screen player with cover, bars,
 * shuffle and repeat; track details (format, size, bitrate) and editing (title, artist, album, year, genre, note,
 * cover). Playback runs in the system media session (background, lock screen, headphones), cached on the phone.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MusicApp(api: Api, close: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val playlists = remember { Docs(api, "music", "playlists") }
    var tick by remember { mutableStateOf(0) }
    val data = rememberLoad(tick) { api.get(api.launcherHost, "/api/files?kind=music").arr("items") to runCatching { playlists.list() }.getOrDefault(emptyList()) }
    var filter by remember { mutableStateOf("") }
    var controller by remember { mutableStateOf<MediaController?>(null) }
    var playing by remember { mutableStateOf(false) }
    var currentId by remember { mutableStateOf<String?>(null) }
    var pos by remember { mutableFloatStateOf(0f) }
    var dur by remember { mutableStateOf(0L) }
    var shuffle by remember { mutableStateOf(false) }
    var repeat by remember { mutableStateOf(Player.REPEAT_MODE_OFF) }
    var full by remember { mutableStateOf(false) }
    var addTo by remember { mutableStateOf<JSONObject?>(null) }
    var info by remember { mutableStateOf<JSONObject?>(null) }
    var edit by remember { mutableStateOf<JSONObject?>(null) }
    var coverVer by remember { mutableStateOf(0) }
    BackHandler { if (full) full = false else close() }

    DisposableEffect(Unit) {
        val future = MediaController.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))).buildAsync()
        future.addListener({
            val c = future.get()
            controller = c
            playing = c.isPlaying; currentId = c.currentMediaItem?.mediaId; shuffle = c.shuffleModeEnabled; repeat = c.repeatMode
            c.addListener(object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying }
                override fun onMediaItemTransition(item: MediaItem?, reason: Int) { currentId = item?.mediaId }
                override fun onShuffleModeEnabledChanged(s: Boolean) { shuffle = s }
                override fun onRepeatModeChanged(r: Int) { repeat = r }
            })
        }, MoreExecutors.directExecutor())
        onDispose { MediaController.releaseFuture(future) }
    }
    LaunchedEffect(controller) {
        while (true) { controller?.let { c -> dur = c.duration.coerceAtLeast(0); pos = if (dur > 0) c.currentPosition.toFloat() / dur else 0f }; delay(400) }
    }

    LoadedBox(data) { (files, pls) ->
        val byId = files.associateBy { it.str("id") }
        val cur = currentId?.let { byId[it] }
        fun play(list: List<JSONObject>, start: Int) {
            val c = controller ?: return
            c.setMediaItems(list.map { f ->
                MediaItem.Builder().setMediaId(f.str("id")).setUri("https://${api.launcherHost}/api/files/${f.str("id")}/content")
                    .setMediaMetadata(MediaMetadata.Builder().setTitle(trackTitle(f)).setArtist(trackArtist(f)).setAlbumTitle(meta(f).str("album"))
                        .setArtworkUri(Uri.parse("https://${api.launcherHost}/api/files/${f.str("id")}/cover")).build()).build()
            }, start, 0)
            c.prepare(); c.play()
        }
        val pl = pls.firstOrNull { it.str("id") == filter }
        val list = if (pl == null) files else pl.optJSONArray("tracks")?.let { a -> (0 until a.length()).mapNotNull { byId[a.getString(it)] } }.orEmpty()

        Scaffold(topBar = {
            TopAppBar(title = { Text(stringResource(R.string.app_music), fontWeight = FontWeight.Bold) },
                navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
        }, bottomBar = {
            if (cur != null) Surface(Modifier.navigationBarsPadding().padding(12.dp).clip(RoundedCornerShape(22.dp)).clickable { full = true },
                color = MaterialTheme.colorScheme.surfaceContainer, tonalElevation = 2.dp, shadowElevation = 6.dp) {
                Column {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Cover(api, cur, Modifier.size(46.dp), coverVer)
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text(trackTitle(cur), fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(trackArtist(cur), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                        }
                        Bars(playing, Modifier.size(34.dp, 22.dp), 6)
                        IconButton(onClick = { controller?.let { if (it.isPlaying) it.pause() else it.play() } }) { Icon(if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, null) }
                        IconButton(onClick = { controller?.seekToNext() }) { Icon(Icons.Filled.SkipNext, null) }
                    }
                    Box(Modifier.fillMaxWidth().height(2.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest)) {
                        Box(Modifier.fillMaxWidth(pos.coerceIn(0f, 1f)).height(2.dp).background(MaterialTheme.colorScheme.primary))
                    }
                }
            }
        }) { pad ->
            LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(bottom = 16.dp)) {
                item {
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(filter == "", { filter = "" }, { Text(stringResource(R.string.music_all, files.size)) })
                        pls.forEach { p -> FilterChip(filter == p.str("id"), { filter = p.str("id") }, { Text(p.str("name")) }) }
                    }
                }
                if (list.isNotEmpty()) item {
                    Row(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { controller?.shuffleModeEnabled = false; play(list, 0) }) { Icon(Icons.Filled.PlayArrow, null); Text(" " + stringResource(R.string.music_play_all)) }
                        TextButton(onClick = { controller?.shuffleModeEnabled = true; play(list, list.indices.random()) }) { Icon(Icons.Filled.Shuffle, null); Text(" " + stringResource(R.string.music_shuffle)) }
                    }
                }
                items(list.size) { i ->
                    val f = list[i]
                    val now = f.str("id") == currentId
                    ListItem(
                        headlineContent = { Text(trackTitle(f), maxLines = 1, overflow = TextOverflow.Ellipsis, color = if (now) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                            fontWeight = if (now) FontWeight.SemiBold else FontWeight.Normal) },
                        supportingContent = { Text(listOf(trackArtist(f), meta(f).str("album")).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { bytes(f.optLong("size")) }, maxLines = 1) },
                        leadingContent = { Box { Cover(api, f, Modifier.size(48.dp), coverVer); if (now) Bars(playing, Modifier.size(48.dp).padding(10.dp), 5) } },
                        trailingContent = { IconButton(onClick = { addTo = f }) { Icon(Icons.AutoMirrored.Filled.PlaylistAdd, null) } },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        modifier = Modifier.clickable { play(list, i) })
                }
                if (list.isEmpty()) item { Text(stringResource(R.string.music_empty), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }

        if (full && cur != null) Dialog(onDismissRequest = { full = false }, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
            Column(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(MaterialTheme.colorScheme.primary.copy(.35f), MaterialTheme.colorScheme.background, MaterialTheme.colorScheme.background)))
                .statusBarsPadding().navigationBarsPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { full = false }) { Icon(Icons.Filled.KeyboardArrowDown, null) }
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick = { info = cur }) { Icon(Icons.Outlined.Info, null) }
                    IconButton(onClick = { edit = cur }) { Icon(Icons.Outlined.Edit, null) }
                }
                Spacer(Modifier.height(16.dp))
                Cover(api, cur, Modifier.fillMaxWidth(0.86f).aspectRatio(1f), coverVer)
                Spacer(Modifier.height(28.dp))
                Text(trackTitle(cur), style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(listOf(trackArtist(cur), meta(cur).str("album")).filter { it.isNotEmpty() }.joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                Spacer(Modifier.height(18.dp))
                Bars(playing, Modifier.fillMaxWidth().height(44.dp))
                Slider(pos, { pos = it }, onValueChangeFinished = { controller?.seekTo((pos * dur).toLong()) }, modifier = Modifier.padding(top = 8.dp))
                Row(Modifier.fillMaxWidth()) {
                    Text(mmss((pos * dur).toLong()), style = MaterialTheme.typography.labelSmall); Spacer(Modifier.weight(1f)); Text(mmss(dur), style = MaterialTheme.typography.labelSmall)
                }
                Spacer(Modifier.height(12.dp))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceEvenly) {
                    IconButton(onClick = { controller?.shuffleModeEnabled = !shuffle }) {
                        Icon(Icons.Filled.Shuffle, null, tint = if (shuffle) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    IconButton(onClick = { controller?.seekToPrevious() }, Modifier.size(56.dp)) { Icon(Icons.Filled.SkipPrevious, null, Modifier.size(36.dp)) }
                    FilledIconButton(onClick = { controller?.let { if (it.isPlaying) it.pause() else it.play() } }, Modifier.size(76.dp),
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.primary)) {
                        Icon(if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, Modifier.size(40.dp))
                    }
                    IconButton(onClick = { controller?.seekToNext() }, Modifier.size(56.dp)) { Icon(Icons.Filled.SkipNext, null, Modifier.size(36.dp)) }
                    IconButton(onClick = {
                        controller?.repeatMode = when (repeat) { Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL; Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
                    }) {
                        Icon(if (repeat == Player.REPEAT_MODE_ONE) Icons.Filled.RepeatOne else Icons.Filled.Repeat, null,
                            tint = if (repeat != Player.REPEAT_MODE_OFF) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        info?.let { f ->
            AlertDialog(onDismissRequest = { info = null }, title = { Text(trackTitle(f)) }, text = {
                HyperGroup {
                    val m = meta(f)
                    val secs = m.optLong("duration", if (cur?.str("id") == f.str("id")) dur / 1000 else 0)
                    HyperRow(stringResource(R.string.mi_artist), value = trackArtist(f).ifEmpty { "—" }, chevron = false)
                    HyperRow(stringResource(R.string.mi_album), value = m.str("album").ifEmpty { "—" }, chevron = false)
                    HyperRow(stringResource(R.string.mi_format), value = f.str("mime").substringAfter('/').uppercase().ifEmpty { f.str("name").substringAfterLast('.').uppercase() }, chevron = false)
                    HyperRow(stringResource(R.string.mi_size), value = bytes(f.optLong("size")), chevron = false)
                    HyperRow(stringResource(R.string.mi_length), value = if (secs > 0) mmss(secs * 1000) else "—", chevron = false)
                    HyperRow(stringResource(R.string.mi_bitrate), value = if (secs > 0) "${f.optLong("size") * 8 / secs / 1000} kbps" else "—", chevron = false)
                    HyperRow(stringResource(R.string.mi_added), value = date(f.optLong("created_at")), chevron = false)
                    if (m.str("comment").isNotEmpty()) HyperRow(stringResource(R.string.mi_note), m.str("comment"), chevron = false)
                }
            }, confirmButton = { TextButton(onClick = { info = null }) { Text(stringResource(android.R.string.ok)) } })
        }

        edit?.let { f ->
            val m = meta(f)
            var title by remember { mutableStateOf(trackTitle(f)) }
            var artist by remember { mutableStateOf(trackArtist(f)) }
            var album by remember { mutableStateOf(m.str("album")) }
            var year by remember { mutableStateOf(m.str("year")) }
            var genre by remember { mutableStateOf(m.str("genre")) }
            var note by remember { mutableStateOf(m.str("comment")) }
            var msg by remember { mutableStateOf<String?>(null) }
            val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
                if (uri == null) return@rememberLauncherForActivityResult
                scope.launch {
                    msg = try {
                        val jpg = withContext(Dispatchers.IO) {
                            val src = ctx.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it) }
                            val side = minOf(src.width, src.height)
                            val sq = Bitmap.createBitmap(src, (src.width - side) / 2, (src.height - side) / 2, side, side)
                            val out = ByteArrayOutputStream(); Bitmap.createScaledBitmap(sq, 600, 600, true).compress(Bitmap.CompressFormat.JPEG, 85, out); out.toByteArray()
                        }
                        api.text(api.launcherHost, "PUT", "/api/files/${f.str("id")}/cover", jpg, "image/jpeg")
                        coverVer++
                        ctx.getString(R.string.cover_saved)
                    } catch (e: Exception) { e.message }
                }
            }
            AlertDialog(onDismissRequest = { edit = null }, title = { Text(stringResource(R.string.edit_track)) }, text = {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Cover(api, f, Modifier.size(72.dp), coverVer)
                            TextButton(onClick = { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) { Text(stringResource(R.string.change_cover)) }
                        }
                        msg?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                    }
                    item { OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.title)) }, singleLine = true) }
                    item { OutlinedTextField(artist, { artist = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mi_artist)) }, singleLine = true) }
                    item { OutlinedTextField(album, { album = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mi_album)) }, singleLine = true) }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(year, { year = it }, Modifier.weight(1f), label = { Text(stringResource(R.string.mi_year)) }, singleLine = true)
                            OutlinedTextField(genre, { genre = it }, Modifier.weight(1f), label = { Text(stringResource(R.string.mi_genre)) }, singleLine = true)
                        }
                    }
                    item { OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.mi_note)) }, minLines = 2) }
                }
            }, confirmButton = {
                TextButton(onClick = {
                    val body = JSONObject().put("meta", JSONObject().put("title", title).put("performer", artist).put("album", album).put("year", year).put("genre", genre).put("comment", note))
                    edit = null
                    scope.launch { runCatching { api.text(api.launcherHost, "PATCH", "/api/files/${f.str("id")}", body.toString().toByteArray(), "application/json") }; tick++ }
                }) { Text(stringResource(R.string.save)) }
            }, dismissButton = { TextButton(onClick = { edit = null }) { Text(stringResource(android.R.string.cancel)) } })
        }

        addTo?.let { f ->
            var naming by remember { mutableStateOf(false) }
            if (naming) NameDialog(stringResource(R.string.music_new_pl), "", { naming = false; addTo = null }) { name ->
                naming = false; addTo = null
                scope.launch { runCatching { playlists.create(JSONObject().put("name", name).put("tracks", JSONArray().put(f.str("id")))) }; tick++ }
            } else AlertDialog(onDismissRequest = { addTo = null }, title = { Text(stringResource(R.string.music_add_to)) },
                text = {
                    Column {
                        pls.forEach { p ->
                            ListItem(headlineContent = { Text(p.str("name")) }, modifier = Modifier.clickable {
                                val tracks = p.optJSONArray("tracks") ?: JSONArray()
                                addTo = null
                                scope.launch { runCatching { playlists.put(p.str("id"), p.copyWith("tracks" to tracks.put(f.str("id")))) }; tick++ }
                            })
                        }
                    }
                },
                confirmButton = { TextButton(onClick = { naming = true }) { Text(stringResource(R.string.music_new_pl)) } },
                dismissButton = { TextButton(onClick = { addTo = null }) { Text(stringResource(android.R.string.cancel)) } })
        }
    }
}
