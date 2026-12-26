package app.yanos.client.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** A request that did not succeed: HTTP status (0 = no network) and the server's short error, if any. */
class ApiError(val status: Int, message: String) : Exception(message)

/**
 * Talks to a YanOS server the same way its web launcher does: one session cookie per host (`__Host-yanos`),
 * the header `x-yanos: 1` on every change. There is no Origin header from an app, which the server accepts.
 *
 * Hosts: the launcher (`os.<domain>`), the owner's admin (its own secret host, from /api/me) and the public site
 * (`yanos.<domain>`, updates of this app).
 */
class Api(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    var domain: String
        get() = prefs.getString("domain", DEFAULT_DOMAIN)!!
        set(v) = prefs.edit().putString("domain", v.trim().lowercase().removePrefix("https://").trimEnd('/')).apply()

    val launcherHost get() = "os.$domain"
    val siteHost get() = "yanos.$domain"
    var adminHost: String?
        get() = prefs.getString("admin_host", null)
        set(v) = prefs.edit().putString("admin_host", v).apply()

    fun session(host: String): String? = prefs.getString("cookie:$host", null)
    fun hasSession(host: String) = session(host) != null
    fun forget(host: String) = prefs.edit().remove("cookie:$host").apply()
    fun forgetAll() = prefs.edit().clear().putString("domain", domain).apply()

    suspend fun get(host: String, path: String): JSONObject = JSONObject(text(host, "GET", path, null))
    suspend fun getArray(host: String, path: String): JSONArray = JSONArray(text(host, "GET", path, null))
    suspend fun post(host: String, path: String, body: JSONObject = JSONObject()): JSONObject =
        JSONObject(text(host, "POST", path, body.toString().toByteArray(), "application/json").ifEmpty { "{}" })
    suspend fun put(host: String, path: String, body: JSONObject): JSONObject =
        JSONObject(text(host, "PUT", path, body.toString().toByteArray(), "application/json").ifEmpty { "{}" })
    suspend fun delete(host: String, path: String): JSONObject =
        JSONObject(text(host, "DELETE", path, null).ifEmpty { "{}" })
    suspend fun upload(host: String, path: String, bytes: ByteArray, mime: String): JSONObject =
        JSONObject(text(host, "POST", path, bytes, mime))

    suspend fun text(host: String, method: String, path: String, body: ByteArray?, type: String? = null): String =
        if (method == "PATCH") patch(host, path, body ?: ByteArray(0), type ?: "application/json") else withContext(Dispatchers.IO) {
            val c = URL("https://$host$path").openConnection() as HttpURLConnection
            try {
                c.requestMethod = method
                c.connectTimeout = 15000
                c.readTimeout = 60000
                c.instanceFollowRedirects = false
                c.setRequestProperty("accept", "application/json")
                c.setRequestProperty("user-agent", "YanOS-Android")
                session(host)?.let { c.setRequestProperty("cookie", "$COOKIE=$it") }
                if (method != "GET") c.setRequestProperty("x-yanos", "1")
                if (body != null) {
                    c.doOutput = true
                    type?.let { c.setRequestProperty("content-type", it) }
                    c.setFixedLengthStreamingMode(body.size)
                    c.outputStream.use { it.write(body) }
                }
                val code = c.responseCode
                c.headerFields["Set-Cookie"]?.forEach { saveCookie(host, it) }
                val stream = if (code in 200..299) c.inputStream else c.errorStream
                val txt = stream?.use { read(it) } ?: ""
                if (code == 401 || (code == 404 && host == adminHost && path == "/api/me")) forget(host)
                if (code !in 200..299) {
                    val err = runCatching { JSONObject(txt).optString("error") }.getOrNull().orEmpty()
                    throw ApiError(code, err.ifEmpty { "HTTP $code" })
                }
                txt
            } catch (e: java.io.IOException) {
                throw ApiError(0, e.message ?: "network")
            } finally {
                c.disconnect()
            }
        }

    /** HttpURLConnection has no PATCH: OkHttp (already in the app for images) sends it. */
    private suspend fun patch(host: String, path: String, body: ByteArray, type: String): String = withContext(Dispatchers.IO) {
        val req = okhttp3.Request.Builder().url("https://$host$path")
            .patch(body.toRequestBody(type.toMediaTypeOrNull()))
            .header("x-yanos", "1").header("user-agent", "YanOS-Android")
            .apply { session(host)?.let { header("cookie", "$COOKIE=$it") } }.build()
        try {
            http.newCall(req).execute().use { r ->
                val txt = r.body?.string().orEmpty()
                if (!r.isSuccessful) throw ApiError(r.code, "HTTP ${r.code}")
                txt
            }
        } catch (e: java.io.IOException) { throw ApiError(0, e.message ?: "network") }
    }


    private fun saveCookie(host: String, header: String) {
        val first = header.substringBefore(';')
        if (!first.startsWith("$COOKIE=")) return
        val value = first.substringAfter('=')
        if (value.isEmpty() || header.contains("Max-Age=0")) forget(host)
        else prefs.edit().putString("cookie:$host", value).apply()
    }

    /** The bot login of the web launcher: start → the person confirms in Telegram → poll gives the session. */
    suspend fun loginStart(host: String): JSONObject = JSONObject(text(host, "POST", "/_yanos/auth/start",
        "{}".toByteArray(), "application/json"))

    /** true once the person confirmed in the bot (the session cookie is then saved). */
    suspend fun loginPoll(host: String, code: String, secret: String): Boolean {
        val r = JSONObject(text(host, "POST", "/_yanos/auth/poll",
            JSONObject().put("code", code).put("secret", secret).toString().toByteArray(), "application/json"))
        return r.optBoolean("ok")
    }

    suspend fun logout(host: String) {
        runCatching { text(host, "POST", "/_yanos/auth/logout", "{}".toByteArray(), "application/json") }
        forget(host)
    }

    companion object {
        private val http by lazy { okhttp3.OkHttpClient() }
        const val COOKIE = "__Host-yanos"
        const val DEFAULT_DOMAIN = "example.com"

        fun read(s: InputStream): String {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16384)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
            }
            return out.toString("UTF-8")
        }
    }
}

fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
fun JSONObject.arr(name: String): List<JSONObject> = optJSONArray(name)?.objects() ?: emptyList()
fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name, "")
