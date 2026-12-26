package app.yanos.client

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.yanos.client.data.Api
import app.yanos.client.ui.YanTheme

/**
 * A YanOS app that has no native screen yet, inside the client: a native top bar (title, reload, close), the
 * person's session, and no second YanOS splash (the launcher's intro is marked as already shown for this page).
 */
class WebAppActivity : ComponentActivity() {
    private var web: WebView? = null

    @OptIn(ExperimentalMaterial3Api::class)
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val url = intent.getStringExtra("url")!!
        val title = intent.getStringExtra("title") ?: "YanOS"
        setContent {
            YanTheme {
                var progress by remember { mutableIntStateOf(0) }
                BackHandler { web?.let { if (it.canGoBack()) it.goBack() else finish() } ?: finish() }
                androidx.compose.material3.Scaffold(topBar = {
                    Column {
                        TopAppBar(title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            navigationIcon = { IconButton(onClick = { finish() }) { Icon(Icons.Filled.Close, null) } },
                            actions = { IconButton(onClick = { web?.reload() }) { Icon(Icons.Filled.Refresh, null) } })
                        if (progress in 1..99) LinearProgressIndicator({ progress / 100f }, Modifier.fillMaxWidth())
                    }
                }) { pad ->
                    AndroidView({ ctx ->
                        WebView(ctx).apply {
                            web = this
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.mediaPlaybackRequiresUserGesture = false
                            settings.userAgentString = settings.userAgentString + " YanOS-Android"
                            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) runCatching {
                                // the launcher shows its splash once per session: say it was shown, and keep sound off
                                WebViewCompat.addDocumentStartJavaScript(this, "try{sessionStorage.setItem('yanos-splash','1');" +
                                    "localStorage.setItem('yanos-splash-sound','0')}catch(e){}", setOf("https://" + (android.net.Uri.parse(url).host ?: "localhost")))
                            }
                            webViewClient = object : WebViewClient() {
                                override fun onPageStarted(view: WebView?, u: String?, favicon: Bitmap?) { progress = 5 }
                                override fun onPageFinished(view: WebView?, u: String?) { progress = 100 }
                            }
                            webChromeClient = object : WebChromeClient() {
                                override fun onProgressChanged(view: WebView?, p: Int) { progress = p }
                            }
                            if (savedInstanceState == null) loadUrl(url) else restoreState(savedInstanceState)
                        }
                    }, Modifier.fillMaxSize().padding(pad).imePadding())
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web?.saveState(outState)
    }

    override fun onDestroy() { web?.destroy(); web = null; super.onDestroy() }

    companion object {
        fun open(ctx: Context, api: Api, url: String, title: String) {
            val host = android.net.Uri.parse(url).host ?: api.launcherHost
            val cm = CookieManager.getInstance()
            cm.setAcceptCookie(true)
            (api.session(host) ?: api.session(api.launcherHost).takeIf { host == api.launcherHost })?.let {
                cm.setCookie("https://$host", "${Api.COOKIE}=$it; Path=/; Secure; HttpOnly; SameSite=None")
            }
            cm.flush()
            ctx.startActivity(Intent(ctx, WebAppActivity::class.java).putExtra("url", url).putExtra("title", title))
        }
    }
}
