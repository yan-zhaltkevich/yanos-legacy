package app.yanos.client.ui.apps

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.Card
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.PhotoAlbum
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.yanos.client.R
import app.yanos.client.VideoActivity
import app.yanos.client.data.Api
import app.yanos.client.data.arr
import app.yanos.client.data.str
import app.yanos.client.ui.DriveImage
import app.yanos.client.ui.ImageViewer
import app.yanos.client.ui.LoadedBox
import app.yanos.client.ui.bytes
import app.yanos.client.ui.date
import app.yanos.client.ui.isImage
import app.yanos.client.ui.isVideo
import app.yanos.client.ui.rememberLoad
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Gallery as on the web: all photos from Drive by month, shared albums; full-screen viewer with zoom. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GalleryApp(api: Api, close: () -> Unit) {
    var tab by remember { mutableStateOf(0) }
    var album by remember { mutableStateOf<JSONObject?>(null) }
    var viewing by remember { mutableStateOf<Pair<List<JSONObject>, Int>?>(null) }
    val files = rememberLoad { api.get(api.launcherHost, "/api/files?kind=drive").arr("items").filter(::isImage).sortedByDescending { it.optLong("created_at") } }
    val albums = rememberLoad { runCatching { api.get(api.launcherHost, "/api/albums").arr("albums") }.getOrDefault(emptyList()) }
    BackHandler { if (album != null) album = null else close() }
    val a = album
    if (a != null) {
        val one = rememberLoad(a.str("id")) { api.get(api.launcherHost, "/api/albums/${a.str("id")}").arr("items") }
        Scaffold(topBar = { TopAppBar(title = { Text(a.str("name")) }, navigationIcon = { IconButton(onClick = { album = null }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }) }) { pad ->
            LoadedBox(one, Modifier.padding(pad)) { items -> PhotoGrid(api, items.filter(::isImage), Modifier.padding(pad)) { l, i -> viewing = l to i } }
        }
    } else Scaffold(topBar = {
        Column {
            TopAppBar(title = { Text(stringResource(R.string.app_gallery)) }, navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } })
            PrimaryTabRow(tab) {
                Tab(tab == 0, { tab = 0 }, text = { Text(stringResource(R.string.photos)) })
                Tab(tab == 1, { tab = 1 }, text = { Text(stringResource(R.string.albums)) })
            }
        }
    }) { pad ->
        if (tab == 0) LoadedBox(files, Modifier.padding(pad)) { list -> PhotoGrid(api, list, Modifier.padding(pad), byMonth = true) { l, i -> viewing = l to i } }
        else LoadedBox(albums, Modifier.padding(pad)) { list ->
            LazyVerticalGrid(GridCells.Adaptive(160.dp), Modifier.padding(pad), contentPadding = PaddingValues(12.dp)) {
                items(list, key = { it.str("id") }) { al ->
                    Column(Modifier.padding(6.dp).clip(RoundedCornerShape(20.dp)).clickable { album = al }) {
                        Box(Modifier.fillMaxWidth().aspectRatio(1f).background(MaterialTheme.colorScheme.secondaryContainer), contentAlignment = Alignment.Center) {
                            val c = al.optJSONObject("cover")
                            if (c != null) DriveImage(api, c.str("id"), true, Modifier.fillMaxSize()) else Icon(Icons.Outlined.PhotoAlbum, null)
                        }
                        Text(al.str("name"), Modifier.padding(8.dp, 6.dp, 8.dp, 0.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${al.optInt("n")} · ${al.str("owner_name")}", Modifier.padding(8.dp, 0.dp, 8.dp, 8.dp), style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (list.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Text(stringResource(R.string.no_albums), Modifier.padding(24.dp)) }
            }
        }
    }
    viewing?.let { (l, i) -> ImageViewer(api, l, i) { viewing = null } }
}

@Composable
private fun PhotoGrid(api: Api, list: List<JSONObject>, modifier: Modifier, byMonth: Boolean = false, open: (List<JSONObject>, Int) -> Unit) {
    val fmt = remember { DateTimeFormatter.ofPattern("LLLL yyyy") }
    LazyVerticalGrid(GridCells.Adaptive(108.dp), modifier, contentPadding = PaddingValues(2.dp)) {
        var last = ""
        list.forEachIndexed { i, f ->
            if (byMonth) {
                val m = Instant.ofEpochSecond(f.optLong("created_at")).atZone(ZoneId.systemDefault()).format(fmt).replaceFirstChar { it.uppercase() }
                if (m != last) { last = m; item(span = { GridItemSpan(maxLineSpan) }, key = "m$m$i") { Text(m, Modifier.padding(12.dp, 16.dp, 12.dp, 8.dp), style = MaterialTheme.typography.titleMedium) } }
            }
            item(key = f.str("id")) {
                DriveImage(api, f.str("id"), true, Modifier.padding(1.dp).aspectRatio(1f).clickable { open(list, i) })
            }
        }
        if (list.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Text(stringResource(R.string.no_photos), Modifier.padding(24.dp)) }
    }
}

/** Video: the videos on Drive, played full screen by the system player. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VideoApp(api: Api, close: () -> Unit) {
    val ctx = LocalContext.current
    val files = rememberLoad { api.get(api.launcherHost, "/api/files?kind=drive").arr("items").filter(::isVideo).sortedByDescending { it.optLong("created_at") } }
    var clips by remember { mutableStateOf(false) }
    if (clips) { ClipsScreen(api) { clips = false }; return }
    BackHandler(onBack = close)
    Scaffold(topBar = { TopAppBar(title = { Text(stringResource(R.string.app_video)) }, navigationIcon = { IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }) }) { pad ->
        LoadedBox(files, Modifier.padding(pad)) { list ->
            LazyColumn(Modifier.padding(pad), contentPadding = PaddingValues(12.dp)) {
                item {
                    Card(onClick = { clips = true }, Modifier.fillMaxWidth().padding(bottom = 12.dp), shape = RoundedCornerShape(24.dp),
                        colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primary)) {
                        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.PlayCircle, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(36.dp))
                            Column(Modifier.padding(start = 14.dp).weight(1f)) {
                                Text(stringResource(R.string.clips), color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.titleMedium)
                                Text(stringResource(R.string.clips_sub, list.count { it.str("folder") == "Clips" }), color = MaterialTheme.colorScheme.onPrimary.copy(alpha = .85f),
                                    style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
                items(list.filter { it.str("folder") != "Clips" }, key = { it.str("id") }) { f ->
                    ListItem(headlineContent = { Text(f.str("name"), maxLines = 2, overflow = TextOverflow.Ellipsis) },
                        supportingContent = { Text(bytes(f.optLong("size")) + " · " + date(f.optLong("created_at"))) },
                        leadingContent = {
                            Box(Modifier.size(96.dp, 56.dp).clip(RoundedCornerShape(12.dp)).background(Color.Black), contentAlignment = Alignment.Center) {
                                if (f.optJSONObject("meta")?.has("thumb") == true) DriveImage(api, f.str("id"), true, Modifier.fillMaxSize())
                                Icon(Icons.Filled.PlayCircle, null, tint = Color.White)
                            }
                        },
                        modifier = Modifier.clickable { VideoActivity.open(ctx, api, f.str("id"), f.str("name")) })
                }
                if (list.isEmpty()) item { Column(Modifier.padding(24.dp)) { Icon(Icons.Outlined.Movie, null); Text(stringResource(R.string.no_videos)) } }
            }
        }
    }
}

/**
 * Clips as on the web: the short videos of the Drive folder "Clips", one per screen in a new random order each
 * time; swipe up for the next; the visible one plays looped; a tap turns the sound on or off.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable
fun ClipsScreen(api: Api, back: () -> Unit) {
    val ctx = LocalContext.current
    val files = rememberLoad { api.get(api.launcherHost, "/api/files?kind=drive").arr("items").filter { isVideo(it) && it.str("folder") == "Clips" }.shuffled() }
    BackHandler(onBack = back)
    val player = remember {
        val http = app.yanos.client.data.Caches.mediaSource(ctx, api)
        androidx.media3.exoplayer.ExoPlayer.Builder(ctx).setMediaSourceFactory(androidx.media3.exoplayer.source.DefaultMediaSourceFactory(http)).build()
            .apply { repeatMode = androidx.media3.common.Player.REPEAT_MODE_ONE; volume = 0f }
    }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { player.release() } }
    var muted by remember { mutableStateOf(true) }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        LoadedBox(files) { list ->
            if (list.isEmpty()) { Text(stringResource(R.string.clips_empty), Modifier.align(Alignment.Center).padding(32.dp), color = Color.White); return@LoadedBox }
            val pager = androidx.compose.foundation.pager.rememberPagerState { list.size }
            androidx.compose.runtime.LaunchedEffect(pager.currentPage) {
                player.setMediaItem(androidx.media3.common.MediaItem.fromUri("https://${api.launcherHost}/api/files/${list[pager.currentPage].str("id")}/content"))
                player.prepare(); player.play()
            }
            androidx.compose.foundation.pager.VerticalPager(pager, Modifier.fillMaxSize()) { page ->
                Box(Modifier.fillMaxSize().clickable { muted = !muted; player.volume = if (muted) 0f else 1f }) {
                    if (page == pager.currentPage) androidx.compose.ui.viewinterop.AndroidView({
                        androidx.media3.ui.PlayerView(it).apply { useController = false; resizeMode = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM }
                    }, Modifier.fillMaxSize(), update = { it.player = player })
                    Text(list[page].str("name").substringBeforeLast('.'), Modifier.align(Alignment.BottomStart).padding(20.dp, 0.dp, 20.dp, 48.dp), color = Color.White,
                        style = MaterialTheme.typography.titleMedium)
                }
            }
        }
        Row(Modifier.fillMaxWidth().statusBarsPadding().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null, tint = Color.White) }
            Text(stringResource(R.string.clips), color = Color.White, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Text(if (muted) "🔇" else "🔊", color = Color.White, modifier = Modifier.padding(12.dp))
        }
    }
}
