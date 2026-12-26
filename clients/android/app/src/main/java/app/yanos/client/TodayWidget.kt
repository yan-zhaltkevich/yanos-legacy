package app.yanos.client

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import app.yanos.client.data.Api
import app.yanos.client.data.Docs
import app.yanos.client.data.str
import app.yanos.client.ui.apps.occursOn
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** Home-screen widget "YanOS · today": the tasks due today (and late) and today's events; a tap opens Tasks. */
class TodayWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try { refresh(ctx) } finally { pending.finish() }
        }
    }

    companion object {
        suspend fun refresh(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            val ids = mgr.getAppWidgetIds(ComponentName(ctx, TodayWidget::class.java))
            if (ids.isEmpty()) return
            val api = Api(ctx)
            val d0 = LocalDate.now()
            val lines = mutableListOf<String>()
            if (api.hasSession(api.launcherHost)) runCatching {
                Docs(api, "calendar", "events").list().filter { occursOn(it, d0) }.sortedBy { it.str("time") }.take(3)
                    .forEach { lines += "📅 " + listOf(it.str("time"), it.str("title")).filter { s -> s.isNotEmpty() }.joinToString("  ") }
                Docs(api, "todo", "tasks").list().filter { !it.optBoolean("done") && it.str("due").isNotEmpty() && it.str("due") <= d0.toString() }
                    .sortedByDescending { it.optInt("priority") }.take(5).forEach { lines += (if (it.optInt("priority") > 0) "★ " else "○ ") + it.str("title") }
            }
            val body = when {
                !api.hasSession(api.launcherHost) -> ctx.getString(R.string.widget_sign_in)
                lines.isEmpty() -> ctx.getString(R.string.w_no_tasks)
                else -> lines.joinToString("\n")
            }
            val tap = PendingIntent.getActivity(ctx, 30, Intent(ctx, MainActivity::class.java).putExtra("route", "todo"),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            ids.forEach { id ->
                val v = RemoteViews(ctx.packageName, R.layout.widget_today)
                v.setTextViewText(R.id.title, d0.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)).replaceFirstChar { it.uppercase() })
                v.setTextViewText(R.id.greet, ctx.getString(R.string.w_today))
                v.setTextViewText(R.id.body, body)
                v.setOnClickPendingIntent(R.id.root, tap)
                mgr.updateAppWidget(id, v)
            }
        }
    }
}
