package app.yanos.client

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import app.yanos.client.data.Api

/** A video from Drive in the system player: full screen, rotates, seek, keeps its place when turned. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class VideoActivity : ComponentActivity() {
    private var player: ExoPlayer? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val api = Api(this)
        val http = app.yanos.client.data.Caches.mediaSource(this, api)
        val p = ExoPlayer.Builder(this).setMediaSourceFactory(DefaultMediaSourceFactory(http)).build()
        player = p
        val view = PlayerView(this).apply { this.player = p; keepScreenOn = true; setShowNextButton(false); setShowPreviousButton(false) }
        setContentView(view)
        p.setMediaItem(MediaItem.Builder().setUri("https://${api.launcherHost}/api/files/${intent.getStringExtra("id")}/content")
            .setMediaMetadata(MediaMetadata.Builder().setTitle(intent.getStringExtra("title")).build()).build())
        p.seekTo(savedInstanceState?.getLong("pos") ?: 0)
        p.prepare()
        p.playWhenReady = true
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        player?.let { outState.putLong("pos", it.currentPosition) }
    }

    override fun onStop() { super.onStop(); player?.pause() }

    override fun onDestroy() { player?.release(); player = null; super.onDestroy() }

    companion object {
        fun open(ctx: Context, api: Api, id: String, title: String) {
            api.launcherHost
            ctx.startActivity(Intent(ctx, VideoActivity::class.java).putExtra("id", id).putExtra("title", title))
        }
    }
}
