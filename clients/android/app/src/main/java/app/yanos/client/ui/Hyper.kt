package app.yanos.client.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * HyperOS / MIUI building blocks: a grey page, white rounded groups of rows with thin dividers, a small grey caption
 * above each group, coloured round icons, a chevron on rows that open something, and a floating bottom bar.
 */

@Composable
fun HyperCaption(text: String) {
    Text(text, Modifier.padding(start = 28.dp, top = 18.dp, bottom = 8.dp), style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** A white rounded block holding rows; dividers are drawn by the rows themselves (hyperRows). */
@Composable
fun HyperGroup(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.fillMaxWidth().padding(horizontal = 14.dp).clip(RoundedCornerShape(22.dp)).background(MaterialTheme.colorScheme.surfaceContainer)) {
        content()
    }
}

@Composable
fun HyperDivider() = HorizontalDivider(Modifier.padding(start = 66.dp), thickness = 0.6.dp, color = MaterialTheme.colorScheme.outlineVariant)

/** A row: coloured round icon, title, grey summary, value on the right and a chevron if it opens something. */
@Composable
fun HyperRow(title: String, summary: String? = null, icon: ImageVector? = null, iconTint: Color = MaterialTheme.colorScheme.primary,
             value: String? = null, chevron: Boolean = true, leading: (@Composable () -> Unit)? = null, trailing: (@Composable () -> Unit)? = null,
             onClick: (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically) {
        when {
            leading != null -> { leading(); Spacer(Modifier.width(14.dp)) }
            icon != null -> {
                Box(Modifier.size(36.dp).background(iconTint.copy(alpha = .14f), RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
                    Icon(icon, null, Modifier.size(20.dp), tint = iconTint)
                }
                Spacer(Modifier.width(14.dp))
            }
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            summary?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis) }
        }
        value?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(start = 8.dp)) }
        trailing?.invoke()
        if (chevron && onClick != null && trailing == null) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.outline)
    }
}

@Composable
fun HyperSwitch(title: String, summary: String? = null, icon: ImageVector? = null, checked: Boolean, onChange: (Boolean) -> Unit) {
    HyperRow(title, summary, icon, chevron = false, trailing = {
        Switch(checked, onChange, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary, uncheckedBorderColor = Color.Transparent,
            uncheckedTrackColor = MaterialTheme.colorScheme.surfaceContainerHighest))
    }, onClick = { onChange(!checked) })
}

/** The big HyperOS page title. */
@Composable
fun HyperTitle(text: String, sub: String? = null) {
    Column(Modifier.padding(start = 24.dp, top = 8.dp, bottom = 6.dp)) {
        Text(text, fontSize = 32.sp, fontWeight = FontWeight.Bold)
        sub?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

data class HyperTab(val id: String, val label: String, val icon: ImageVector)

/** A floating, rounded bottom bar: no pill, the chosen item turns orange; sits above the system navigation. */
@Composable
fun HyperBottomBar(tabs: List<HyperTab>, selected: String, onSelect: (String) -> Unit) {
    Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 8.dp)) {
        Row(Modifier.fillMaxWidth().shadow(12.dp, RoundedCornerShape(28.dp), ambientColor = Color.Black.copy(.12f), spotColor = Color.Black.copy(.12f))
            .clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceEvenly) {
            tabs.forEach { t ->
                val on = t.id == selected
                val c by animateColorAsState(if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant, label = "tab")
                Column(Modifier.clip(RoundedCornerShape(18.dp)).clickable { onSelect(t.id) }.padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(t.icon, null, Modifier.size(24.dp), tint = c)
                    Spacer(Modifier.height(2.dp))
                    Text(t.label, fontSize = 11.sp, color = c, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal)
                }
            }
        }
    }
}
