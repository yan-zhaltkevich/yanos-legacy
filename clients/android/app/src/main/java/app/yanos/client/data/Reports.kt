package app.yanos.client.data

import android.content.Context
import android.os.Build
import app.yanos.client.BuildConfigInfo
import org.json.JSONObject
import java.io.File

/**
 * Bug reports and crashes of the client go to YanOS (/api/feedback, kinds "bug" and "crash"): the owner sees them
 * in the admin (Feedback) and in Telegram, with the device, version and the app's recent log.
 * A crash is written to a file by the uncaught-exception handler and sent on the next start.
 */
object Reports {
    private fun crashFile(ctx: Context) = File(ctx.filesDir, "last-crash.txt")

    fun install(ctx: Context) {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            runCatching { crashFile(ctx).writeText("thread ${t.name}\n" + e.stackTraceToString().take(3200)) }
            prev?.uncaughtException(t, e)
        }
    }

    private fun device(ctx: Context) = "YanOS ${BuildConfigInfo.versionName(ctx)} (${BuildConfigInfo.versionCode(ctx)}) · " +
        "${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})"

    private fun log(): String = runCatching {
        val p = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-t", "120", "--pid", android.os.Process.myPid().toString()))
        p.inputStream.bufferedReader().readText().takeLast(1800)
    }.getOrDefault("")

    suspend fun sendPending(ctx: Context, api: Api) {
        val f = crashFile(ctx)
        if (!f.exists()) return
        val ok = runCatching {
            api.post(api.launcherHost, "/api/feedback", JSONObject().put("kind", "crash").put("app", "android")
                .put("text", device(ctx) + "\n\n" + f.readText()))
        }.isSuccess
        if (ok) f.delete()
    }

    suspend fun bug(ctx: Context, api: Api, text: String, withLog: Boolean): Boolean = runCatching {
        val body = text.trim() + "\n\n— " + device(ctx) + if (withLog) "\n\n" + log() else ""
        api.post(api.launcherHost, "/api/feedback", JSONObject().put("kind", "bug").put("app", "android").put("text", body.take(4000)))
    }.isSuccess
}
