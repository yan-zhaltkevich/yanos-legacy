package app.yanos.client.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.min
import kotlin.random.Random

/** The strokes and timing of the web launcher's splash (core/yanos_core/wordmark.py), drawn the same way. */
private val STROKES = listOf(
    "M3 4 L9.5 13.5 L16 4", "M9.5 13.5 L9.5 28",
    "M29 22 A6 6 0 1 1 17 22 A6 6 0 1 1 29 22", "M29 16 L29 28",
    "M35 28 L35 16", "M35 21 A5 5 0 0 1 45 21 L45 28",
    "M68 16 A9 12 0 1 1 50 16 A9 12 0 1 1 68 16",
    "M86 8 C84 5 81.5 4 79.5 4 C75.5 4 73 6.5 73 9.5 C73 13 76 14.5 80 16 C84 17.5 87 19 87 22.5 C87 26 84 28 80 28 C77 28 74 27 73 24",
)
private val DELAYS = listOf(0f, .12f, .28f, .40f, .52f, .62f, .76f, .98f)
private const val DRAW = .62f         // seconds per stroke
private const val RULE_AT = 1.2f      // the thin line under the word
private const val SHEEN_AT = 1.45f    // the light runs over the word
private const val SHEEN = 1.1f
private const val TOTAL = 3.5f
private const val OUT = .45f

private fun ease(x: Float): Float {   // cubic-bezier(.65, 0, .35, 1), close enough
    val t = x.coerceIn(0f, 1f)
    return if (t < .5f) 4 * t * t * t else 1 - Math.pow((-2.0 * t + 2), 3.0).toFloat() / 2
}

/**
 * "YanOS" written stroke by stroke, a sheen over it, stars in the dark, the credits in the corner — the splash of
 * the web launcher. 3.5 s, then it fades; a tap skips it.
 */
@Composable
fun SplashScreen(done: () -> Unit) {
    val dark = isSystemInDarkTheme()
    val t = remember { Animatable(0f) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    LaunchedEffect(Unit) {
        t.animateTo(TOTAL + OUT, tween(((TOTAL + OUT) * 1000).toInt(), easing = LinearEasing))
        done()
    }
    val paths = remember { STROKES.map { PathParser().parsePathString(it).toPath() } }
    val stars = remember { val r = Random(7); List(70) { Triple(r.nextFloat(), r.nextFloat(), r.nextFloat() * 6f) } }
    val ink1 = if (dark) Color(0xFF6CB6F5) else Color(0xFF3A78D8)
    val ink2 = if (dark) Color.White else Color(0xFFA9E3FF)
    val bg = if (dark) Color(0xFF0E1116) else Color(0xFFF7F8FA)
    val hint = if (dark) Color(0xFF8A94A3) else Color(0xFF8A919C)
    val now = t.value
    val fade = if (now > TOTAL) 1f - ((now - TOTAL) / OUT).coerceIn(0f, 1f) else 1f

    Box(Modifier.fillMaxSize().alpha(fade).background(
        if (dark) Brush.radialGradient(listOf(Color(0xFF16263D), bg), radius = 1400f) else Brush.verticalGradient(listOf(bg, bg)))
        .clickable(remember { MutableInteractionSource() }, null) { scope.launch { t.snapTo(TOTAL) } }) {
        if (dark) Canvas(Modifier.fillMaxSize()) {
            stars.forEach { (x, y, tw) ->
                val a = (.15f + .65f * ((kotlin.math.sin((now * 2 + tw).toDouble()) + 1) / 2).toFloat()) * min(1f, now / 1.2f)
                drawCircle(Color.White.copy(alpha = a * .8f), radius = 1.2f + tw / 6f, center = Offset(x * size.width, y * size.height))
            }
        }
        Canvas(Modifier.fillMaxSize()) {
            val w = min(size.width * .62f, 290.dp.toPx())
            val s = w / 90f
            val settle = .97f + .03f * ease(now / 1.6f)
            val ox = size.width / 2 - 45f * s * settle
            val oy = size.height / 2 - 19f * s * settle
            // the sheen: a light band running left to right across the word
            val p = ((now - SHEEN_AT) / SHEEN).coerceIn(0f, 1f)
            val x1 = (-70f + 165f * p) * s
            val brush = Brush.linearGradient(listOf(ink1, ink2, ink1), start = Offset(x1, 0f), end = Offset(x1 + 70f * s, 0f))
            translate(ox, oy) {
                val k = s * settle
                paths.forEachIndexed { i, path ->
                    val prog = ease((now - DELAYS[i]) / DRAW)
                    if (prog <= 0f) return@forEachIndexed
                    val pm = PathMeasure().apply { setPath(path, false) }
                    val part = Path()
                    pm.getSegment(0f, pm.length * prog, part, true)
                    val scaled = Path().apply { addPath(part); transform(androidx.compose.ui.graphics.Matrix().apply { scale(k, k) }) }
                    drawPath(scaled, brush, style = Stroke(3.2f * k, cap = StrokeCap.Round, join = StrokeJoin.Round))
                }
                val r = ease((now - RULE_AT) / .9f)
                if (r > 0f) drawLine(hint.copy(alpha = .45f), Offset((45f - 16f * r) * k, 35f * k), Offset((45f + 16f * r) * k, 35f * k),
                    strokeWidth = .6f * k, cap = StrokeCap.Round)
            }
        }
        Column(Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(18.dp)
            .alpha(.7f * ((now - .9f) / .8f).coerceIn(0f, 1f)), horizontalAlignment = Alignment.End) {
            Text(buildAnnotatedString {
                append("Developed by ")
                withStyle(SpanStyle(fontWeight = FontWeight.Medium, color = if (dark) Color.White else Color(0xFF1C1F24))) { append("Yan Zhaltkevich") }
            }, color = hint, fontSize = 11.sp)
            Text("✦ LLM   { } Python   </> JavaScript   ▣ Node.js", color = hint, fontSize = 11.sp, textAlign = TextAlign.End,
                modifier = Modifier.fillMaxWidth().padding(top = 3.dp))
        }
    }
}
