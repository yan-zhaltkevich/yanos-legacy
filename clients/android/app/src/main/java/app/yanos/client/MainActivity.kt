package app.yanos.client

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.mutableStateOf
import app.yanos.client.data.Updates
import app.yanos.client.ui.App
import app.yanos.client.ui.YanTheme

class MainActivity : ComponentActivity() {
    /** Where a notification asked to go ("updates", "home"); read once by the app shell. */
    val route = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        app.yanos.client.data.Reports.install(applicationContext)
        app.yanos.client.data.Caches.installImages(applicationContext)
        Updates.channels(this)
        Updates.schedule(this)
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        route.value = intent?.getStringExtra("route")
        setContent { YanTheme { App(route) } }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        route.value = intent.getStringExtra("route")
    }
}

object BuildConfigInfo {
    fun versionCode(ctx: Context): Long =
        runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).longVersionCode }.getOrDefault(0)

    fun versionName(ctx: Context): String =
        runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull() ?: "?"
}
