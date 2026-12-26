package app.yanos.client.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.yanos.client.R
import app.yanos.client.data.Api
import app.yanos.client.data.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Sign in the way the web launcher does: the server gives a code, Telegram opens the YanOS bot, the person taps
 * "confirm" there (the 4 digits shown here must match), and this screen picks up the session.
 */
@Composable
fun LoginScreen(api: Api, host: String = api.launcherHost, title: String? = null, done: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var match by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var domain by remember { mutableStateOf(api.domain) }
    var editDomain by remember { mutableStateOf(false) }

    fun start(s: CoroutineScope) = s.launch {
        error = null
        try {
            if (host == api.launcherHost && domain != api.domain) api.domain = domain
            val h = if (host == api.launcherHost) api.launcherHost else host
            val r = api.loginStart(h)
            match = r.getString("match")
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(r.getString("link"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            val until = System.currentTimeMillis() + r.optInt("ttl", 300) * 1000L
            while (System.currentTimeMillis() < until) {
                delay(2000)
                if (api.loginPoll(h, r.getString("code"), r.getString("secret"))) {
                    done()
                    return@launch
                }
            }
            error = ctx.getString(R.string.login_expired)
            match = null
        } catch (e: ApiError) {
            error = if (e.status == 0) ctx.getString(R.string.offline)
            else if (e.status == 404) ctx.getString(R.string.login_denied) else e.message
            match = null
        }
    }

    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center) {
        Surface(shape = RoundedCornerShape(32.dp), color = MaterialTheme.colorScheme.primaryContainer,
            modifier = Modifier.size(104.dp)) {
            Column(verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Y", fontSize = 56.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
        }
        Spacer(Modifier.height(24.dp))
        Text(title ?: "YanOS", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp))
        Text(stringResource(R.string.login_sub), textAlign = TextAlign.Center,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(32.dp))
        if (match != null) {
            Text(stringResource(R.string.login_match), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(match!!, style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold, letterSpacing = 8.sp)
            Spacer(Modifier.height(16.dp))
            LinearProgressIndicator(Modifier.fillMaxWidth(0.6f))
            Spacer(Modifier.height(8.dp))
            Text(stringResource(R.string.login_wait), color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Button(onClick = { start(scope) }, modifier = Modifier.fillMaxWidth().height(56.dp)) {
                Icon(Icons.AutoMirrored.Filled.Send, null)
                Spacer(Modifier.size(10.dp))
                Text(stringResource(R.string.login_tg), style = MaterialTheme.typography.titleMedium)
            }
        }
        error?.let {
            Spacer(Modifier.height(16.dp))
            Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
        }
        if (host == api.launcherHost) {
            Spacer(Modifier.height(24.dp))
            if (editDomain) OutlinedTextField(domain, { domain = it }, label = { Text(stringResource(R.string.server)) },
                singleLine = true, modifier = Modifier.fillMaxWidth())
            else TextButton(onClick = { editDomain = true }) { Text(stringResource(R.string.server) + ": " + domain) }
        }
    }
}
