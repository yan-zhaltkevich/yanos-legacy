package app.yanos.client.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** YanOS accents: a warm orange with a clear blue beside it (the old Opera feel), the same on every phone. */
val YanOrange = Color(0xFFFF6A13)
val YanBlue = Color(0xFF2F7CF6)

/**
 * The look of HyperOS: its own fixed colours (not the wallpaper's), a soft grey page with white cards in the light
 * theme and true black with dark grey cards in the dark one, big bold titles, very round corners.
 */
@Composable
fun YanTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val colors = if (dark) darkColorScheme(
        primary = YanOrange, onPrimary = Color.White, primaryContainer = Color(0xFF4A2410), onPrimaryContainer = Color(0xFFFFD9C7),
        secondary = YanBlue, onSecondary = Color.White, secondaryContainer = Color(0xFF1B2F55), onSecondaryContainer = Color(0xFFD6E3FF),
        tertiary = YanBlue, background = Color(0xFF000000), onBackground = Color(0xFFF2F2F2),
        surface = Color(0xFF000000), onSurface = Color(0xFFF2F2F2), onSurfaceVariant = Color(0xFF9A9A9F),
        surfaceContainerLowest = Color(0xFF0A0A0A), surfaceContainerLow = Color(0xFF141416), surfaceContainer = Color(0xFF1C1C1E),
        surfaceContainerHigh = Color(0xFF242426), surfaceContainerHighest = Color(0xFF2C2C2E),
        outline = Color(0xFF3A3A3C), outlineVariant = Color(0xFF2C2C2E), error = Color(0xFFFF5449),
    ) else lightColorScheme(
        primary = YanOrange, onPrimary = Color.White, primaryContainer = Color(0xFFFFE3D3), onPrimaryContainer = Color(0xFF5A2200),
        secondary = YanBlue, onSecondary = Color.White, secondaryContainer = Color(0xFFDDE8FF), onSecondaryContainer = Color(0xFF0B2A66),
        tertiary = YanBlue, background = Color(0xFFF5F5F7), onBackground = Color(0xFF111111),
        surface = Color(0xFFF5F5F7), onSurface = Color(0xFF111111), onSurfaceVariant = Color(0xFF7A7A80),
        surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFFAFAFA), surfaceContainer = Color.White,
        surfaceContainerHigh = Color(0xFFEFEFF2), surfaceContainerHighest = Color(0xFFE8E8EC),
        outline = Color(0xFFD9D9DE), outlineVariant = Color(0xFFE8E8EC), error = Color(0xFFE5342B),
    )
    val base = Typography()
    val d = androidx.compose.ui.platform.LocalDensity.current
    androidx.compose.runtime.CompositionLocalProvider(
        androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(d.density * 0.88f, d.fontScale * 0.96f)) {
    MaterialTheme(
        colorScheme = colors,
        typography = base.copy(
            headlineMedium = base.headlineMedium.copy(fontWeight = FontWeight.Bold, fontSize = 30.sp),
            headlineSmall = base.headlineSmall.copy(fontWeight = FontWeight.Bold),
            titleLarge = base.titleLarge.copy(fontWeight = FontWeight.SemiBold),
            titleMedium = base.titleMedium.copy(fontWeight = FontWeight.SemiBold),
        ),
        shapes = Shapes(
            extraSmall = RoundedCornerShape(10.dp), small = RoundedCornerShape(14.dp),
            medium = RoundedCornerShape(20.dp), large = RoundedCornerShape(26.dp),
            extraLarge = RoundedCornerShape(34.dp),
        ),
        content = content,
    )
    }
}
