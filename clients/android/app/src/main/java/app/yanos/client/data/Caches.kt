package app.yanos.client.data

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import java.io.File

/**
 * What the client keeps on the phone so it does not fetch it again: music and video (played parts), pictures.
 * The sizes are settings (Profile → Cache); each can be emptied. Limits apply on the next start of the app.
 */
@OptIn(UnstableApi::class)
object Caches {
    private const val PREFS = "cache"
    val MEDIA_SIZES = listOf(0, 256, 512, 1024, 2048, 4096)      // MB; 0 = off
    val IMAGE_SIZES = listOf(64, 128, 256, 512, 1024)

    fun mediaMb(ctx: Context) = ctx.getSharedPreferences(PREFS, 0).getInt("media", 1024)
    fun imageMb(ctx: Context) = ctx.getSharedPreferences(PREFS, 0).getInt("images", 256)
    fun setMediaMb(ctx: Context, mb: Int) = ctx.getSharedPreferences(PREFS, 0).edit().putInt("media", mb).apply()
    fun setImageMb(ctx: Context, mb: Int) = ctx.getSharedPreferences(PREFS, 0).edit().putInt("images", mb).apply()

    private var media: SimpleCache? = null
    fun mediaDir(ctx: Context) = File(ctx.cacheDir, "media")
    fun imageDir(ctx: Context) = File(ctx.cacheDir, "images")

    @Synchronized
    fun media(ctx: Context): SimpleCache? {
        if (mediaMb(ctx) == 0) return null
        return media ?: SimpleCache(mediaDir(ctx), LeastRecentlyUsedCacheEvictor(mediaMb(ctx) * 1024L * 1024L),
            StandaloneDatabaseProvider(ctx.applicationContext)).also { media = it }
    }

    /** HTTP with the session cookie, read through the media cache when it is on. */
    fun mediaSource(ctx: Context, api: Api): DataSource.Factory {
        val http = DefaultHttpDataSource.Factory().setUserAgent("YanOS-Android").setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(api.session(api.launcherHost)?.let { mapOf("cookie" to "${Api.COOKIE}=$it") } ?: emptyMap())
        val c = media(ctx) ?: return http
        return CacheDataSource.Factory().setCache(c).setUpstreamDataSourceFactory(http).setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    }

    fun installImages(ctx: Context) {
        SingletonImageLoader.setSafe { c ->
            ImageLoader.Builder(c)
                .memoryCache { MemoryCache.Builder().maxSizePercent(c, 0.2).build() }
                .diskCache { DiskCache.Builder().directory(imageDir(c)).maxSizeBytes(imageMb(c) * 1024L * 1024L).build() }
                .build()
        }
    }

    fun size(dir: File): Long = dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    @Synchronized
    fun clearMedia(ctx: Context) {
        media?.let { c -> c.keys.toList().forEach { runCatching { c.removeResource(it) } } }
        if (media == null) mediaDir(ctx).deleteRecursively()
    }

    fun clearImages(ctx: Context) {
        runCatching { SingletonImageLoader.get(ctx).diskCache?.clear(); SingletonImageLoader.get(ctx).memoryCache?.clear() }
        imageDir(ctx).listFiles()?.forEach { it.deleteRecursively() }
    }
}
