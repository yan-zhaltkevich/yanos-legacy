package app.yanos.client.data

import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.yanos.client.BuildConfigInfo
import app.yanos.client.MainActivity
import app.yanos.client.R
import kotlinx.coroutines.delay
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/** One release of this app on the update server (yanos.<domain>/android/client/latest.json). */
data class Release(val code: Long, val name: String, val changes: String, val sha256: String, val i18n: JSONObject?) {
    /** What changed, in the phone's language when the release has it (en, pl, ru, uk), else in Russian. */
    fun notes(): String = i18n?.optString(java.util.Locale.getDefault().language)?.takeIf { it.isNotEmpty() } ?: changes

    companion object {
        fun pick(j: JSONObject): String = j.optJSONObject("changes_i18n")?.optString(java.util.Locale.getDefault().language)
            ?.takeIf { it.isNotEmpty() } ?: j.str("changes")
    }
}

object Updates {
    const val APP = "client"

    suspend fun latest(api: Api): Release? = runCatching {
        val j = api.get(api.siteHost, "/android/$APP/latest.json")
        Release(j.optLong("versionCode"), j.str("versionName"), j.str("changes"), j.str("sha256"), j.optJSONObject("changes_i18n"))
    }.getOrNull()

    suspend fun history(api: Api): List<JSONObject> = runCatching {
        api.getArray(api.siteHost, "/android/$APP/history.json").objects()
    }.getOrDefault(emptyList())

    fun newer(r: Release?, ctx: Context) = r != null && r.code > BuildConfigInfo.versionCode(ctx)

    /**
     * Downloads the APK with the system downloader, reporting 0..100, then opens the installer.
     * Returns false when the download failed.
     */
    suspend fun install(ctx: Context, api: Api, r: Release, progress: (Int) -> Unit): Boolean {
        val dm = ctx.getSystemService(DownloadManager::class.java)
        val out = File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "yanos-${r.name}.apk")
        out.delete()
        val id = dm.enqueue(DownloadManager.Request(Uri.parse("https://${api.siteHost}/android/$APP.apk"))
            .setTitle("YanOS ${r.name}")
            .setMimeType(APK)
            .setDestinationUri(Uri.fromFile(out))
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE))
        while (true) {
            dm.query(DownloadManager.Query().setFilterById(id)).use { c ->
                if (!c.moveToFirst()) return false
                val st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                val done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                progress(if (total > 0) (done * 100 / total).toInt() else 0)
                when (st) {
                    DownloadManager.STATUS_SUCCESSFUL -> {
                        ctx.startActivity(Intent(Intent.ACTION_VIEW)
                            .setDataAndType(dm.getUriForDownloadedFile(id), APK)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
                        return true
                    }
                    DownloadManager.STATUS_FAILED -> return false
                }
            }
            delay(300)
        }
    }

    /** Checks for new releases and unread notices every few hours, even when the app is closed. */
    fun schedule(ctx: Context) {
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("updates", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<Worker>(3, TimeUnit.HOURS).build())
    }

    const val APK = "application/vnd.android.package-archive"
    const val CHANNEL_RELEASES = "releases"
    const val CHANNEL_NOTICES = "notices"

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_RELEASES, ctx.getString(R.string.ch_releases),
            NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(NotificationChannel(CHANNEL_NOTICES, ctx.getString(R.string.ch_notices),
            NotificationManager.IMPORTANCE_DEFAULT))
    }

    fun notify(ctx: Context, id: Int, channel: String, title: String, text: String, route: String) {
        val tap = PendingIntent.getActivity(ctx, id, Intent(ctx, MainActivity::class.java).putExtra("route", route),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        runCatching { ctx.getSystemService(NotificationManager::class.java).notify(id, n) }
    }

    class Worker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
        override suspend fun doWork(): Result {
            val api = Api(applicationContext)
            val prefs = applicationContext.getSharedPreferences("seen", Context.MODE_PRIVATE)
            latest(api)?.let { r ->
                if (newer(r, applicationContext) && prefs.getLong("release", 0) < r.code) {
                    prefs.edit().putLong("release", r.code).apply()
                    notify(applicationContext, 1, CHANNEL_RELEASES,
                        applicationContext.getString(R.string.update_ready_title, r.name),
                        r.notes().ifEmpty { applicationContext.getString(R.string.update_tap) }, "updates")
                }
            }
            if (api.hasSession(api.launcherHost)) runCatching {
                val unread = api.get(api.launcherHost, "/api/notices").optInt("unread")
                if (unread > prefs.getInt("unread", 0)) {
                    notify(applicationContext, 2, CHANNEL_NOTICES, "YanOS",
                        applicationContext.resources.getQuantityString(R.plurals.unread, unread, unread), "home")
                }
                prefs.edit().putInt("unread", unread).apply()
            }
            runCatching { app.yanos.client.TodayWidget.refresh(applicationContext) }
            return Result.success()
        }
    }
}
