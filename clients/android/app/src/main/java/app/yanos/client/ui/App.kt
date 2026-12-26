package app.yanos.client.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Apps
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.yanos.client.R
import app.yanos.client.admin.AdminScreen
import app.yanos.client.data.Api
import app.yanos.client.data.ApiError
import app.yanos.client.data.Reports
import app.yanos.client.ui.apps.CalendarApp
import app.yanos.client.ui.apps.GalleryApp
import app.yanos.client.ui.apps.MailApp
import app.yanos.client.ui.apps.MusicApp
import app.yanos.client.ui.apps.NotesApp
import app.yanos.client.ui.apps.TasksApp
import app.yanos.client.ui.apps.VideoApp
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class Tab(val id: String, val label: Int, val on: ImageVector, val off: ImageVector)

private val TABS = listOf(
    Tab("home", R.string.tab_home, Icons.Filled.Home, Icons.Outlined.Home),
    Tab("apps", R.string.tab_apps, Icons.Filled.Apps, Icons.Outlined.Apps),
    Tab("files", R.string.tab_files, Icons.Filled.Folder, Icons.Outlined.Folder),
    Tab("admin", R.string.tab_admin, Icons.Filled.AdminPanelSettings, Icons.Outlined.AdminPanelSettings),
    Tab("profile", R.string.tab_profile, Icons.Filled.Person, Icons.Outlined.Person),
)

/** Native apps of the client, in the side menu: id (= the web app's id, for the same icon), title. */
val NATIVE = listOf(
    "todo" to R.string.app_tasks, "notes" to R.string.app_notes, "calendar" to R.string.app_calendar,
    "mail" to R.string.app_mail, "music" to R.string.app_music, "gallery" to R.string.app_gallery,
    "video" to R.string.app_video, "drive" to R.string.tab_files, "chat" to R.string.app_chat,
    "assistant" to R.string.app_assistant, "finance" to R.string.app_finance, "calories" to R.string.app_calories,
    "sport" to R.string.app_sport, "browser" to R.string.app_browser,
)
val NATIVE_APPS = NATIVE.map { it.first }.toSet()

/** Opens the side menu from any screen's top bar (the "three lines" button). */
val LocalOpenMenu = staticCompositionLocalOf<() -> Unit> { {} }

@Composable
fun App(route: MutableState<String?>) {
    val ctx = LocalContext.current
    val api = remember { Api(ctx.applicationContext) }
    var me by remember { mutableStateOf<JSONObject?>(null) }
    var signedIn by remember { mutableStateOf(api.hasSession(api.launcherHost)) }
    var tab by rememberSaveable { mutableStateOf("home") }
    var native by rememberSaveable { mutableStateOf<String?>(null) }
    var splash by rememberSaveable { mutableStateOf(true) }    // once per launch, like once per session on the web
    val scope = rememberCoroutineScope()
    val drawer = rememberDrawerState(DrawerValue.Closed)

    LaunchedEffect(signedIn) {
        if (!signedIn) return@LaunchedEffect
        try {
            val m = api.get(api.launcherHost, "/api/me")
            me = m
            m.optString("admin_url").takeIf { it.isNotEmpty() }?.let { api.adminHost = it.removePrefix("https://").substringBefore('/') }
            Reports.sendPending(ctx, api)                      // a crash from the last run, if there was one
        } catch (e: ApiError) {
            if (e.status == 401) signedIn = false
        }
    }
    LaunchedEffect(route.value) {
        when (val r = route.value) {
            "updates" -> { native = null; tab = "profile" }
            "home" -> { native = null; tab = "home" }
            null -> {}
            else -> if (r in NATIVE_APPS) native = r
        }
        route.value = null
    }

    if (splash) { SplashScreen { splash = false }; return }
    if (!signedIn) { LoginScreen(api) { signedIn = true }; return }

    fun open(id: String) {
        scope.launch { drawer.close() }
        if (id == "drive") { native = null; tab = "files" } else native = id
    }

    ModalNavigationDrawer(drawerState = drawer, gesturesEnabled = drawer.isOpen, drawerContent = {
        ModalDrawerSheet {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp)) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    AppIcon("home", null, null, 40)
                    Spacer(Modifier.size(12.dp))
                    Column {
                        Text("YanOS", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                        Text(me?.optString("first_name").orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                NATIVE.forEach { (id, label) ->
                    NavigationDrawerItem(icon = { AppIcon(id, null, null, 28) }, label = { Text(stringResource(label)) },
                        selected = native == id || (id == "drive" && native == null && tab == "files"), onClick = { open(id) })
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                NavigationDrawerItem(icon = { AppIcon("store", null, null, 28) }, label = { Text(stringResource(R.string.all_apps)) },
                    selected = native == null && tab == "apps", onClick = { scope.launch { drawer.close() }; native = null; tab = "apps" })
                NavigationDrawerItem(icon = { AppIcon("settings", null, null, 28) }, label = { Text(stringResource(R.string.tab_profile)) },
                    selected = native == null && tab == "profile", onClick = { scope.launch { drawer.close() }; native = null; tab = "profile" })
                Spacer(Modifier.height(24.dp))
            }
        }
    }) {
        CompositionLocalProvider(LocalOpenMenu provides { scope.launch { drawer.open() } }) {
            val id = native
            if (id != null) {
                val back = { native = null }
                when (id) {
                    "notes" -> NotesApp(api, back)
                    "todo" -> TasksApp(api, back)
                    "calendar" -> CalendarApp(api, back)
                    "music" -> MusicApp(api, back)
                    "gallery" -> GalleryApp(api, back)
                    "video" -> VideoApp(api, back)
                    "mail" -> MailApp(api, back)
                    "chat" -> app.yanos.client.ui.apps.ChatApp(api, back)
                    "assistant" -> app.yanos.client.ui.apps.AssistantApp(api, back)
                    "finance" -> app.yanos.client.ui.apps.FinanceApp(api, back)
                    "calories" -> app.yanos.client.ui.apps.CaloriesApp(api, back)
                    "sport" -> app.yanos.client.ui.apps.SportApp(api, back)
                    "browser" -> app.yanos.client.ui.apps.BrowserApp(api, back)
                    else -> native = null
                }
                return@CompositionLocalProvider
            }
            val owner = me?.optBoolean("is_owner") == true
            val tabs = TABS.filter { it.id != "admin" || owner }
            Scaffold(Modifier.fillMaxSize(), containerColor = MaterialTheme.colorScheme.background, bottomBar = {
                HyperBottomBar(tabs.map { HyperTab(it.id, stringResource(it.label), if (tab == it.id) it.on else it.off) }, tab) { tab = it }
            }) { pad ->
                val m = Modifier.padding(pad)
                when (tab) {
                    "home" -> HomeScreen(api, me, m, go = { tab = it }, openApp = { open(it) })
                    "apps" -> AppsScreen(api, m) { open(it) }
                    "files" -> FilesScreen(api, m)
                    "admin" -> AdminScreen(api, m)
                    else -> ProfileScreen(api, me, m) {
                        scope.launch {
                            api.adminHost?.let { api.logout(it) }
                            api.logout(api.launcherHost)
                            me = null
                            signedIn = false
                        }
                    }
                }
            }
        }
    }
}
