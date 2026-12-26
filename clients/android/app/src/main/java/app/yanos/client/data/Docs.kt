package app.yanos.client.data

import android.net.Uri
import org.json.JSONObject

/**
 * One collection of an app's documents, exactly as the web launcher keeps them (`/api/docs/<app>/<coll>`): notes,
 * tasks, calendar events, playlists. The same data shows on the web and here, edits go both ways.
 * Every item carries its `id`, `_created` and `_updated` (seconds) besides its own fields.
 */
class Docs(private val api: Api, private val app: String, private val coll: String) {
    private val base get() = "/api/docs/$app/$coll"

    suspend fun list(): List<JSONObject> = api.get(api.launcherHost, base).arr("items")

    suspend fun create(data: JSONObject): JSONObject = api.post(api.launcherHost, base, clean(data))

    suspend fun put(id: String, data: JSONObject): JSONObject =
        api.put(api.launcherHost, "$base/${Uri.encode(id)}", clean(data))

    suspend fun delete(id: String) {
        api.delete(api.launcherHost, "$base/${Uri.encode(id)}")
    }

    /** The server adds id/_created/_updated itself; sending them back would store them inside the data. */
    private fun clean(d: JSONObject): JSONObject {
        val c = JSONObject(d.toString())
        listOf("id", "_created", "_updated").forEach { c.remove(it) }
        return c
    }
}

fun JSONObject.copyWith(vararg pairs: Pair<String, Any?>): JSONObject {
    val c = JSONObject(toString())
    pairs.forEach { (k, v) -> if (v == null) c.put(k, JSONObject.NULL) else c.put(k, v) }
    return c
}
