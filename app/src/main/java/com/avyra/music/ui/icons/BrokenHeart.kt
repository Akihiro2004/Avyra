package com.avyra.music.ui.icons

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.HeartBroken
import androidx.compose.material.icons.rounded.HeartBroken
import androidx.compose.ui.graphics.vector.ImageVector

/**
 * A broken heart, for Dislike. Avyra: Material's own glyph rather than
 * upstream's cut-up SF Symbols heart - see [SfIcons].
 */
object BrokenHeart {
    val Outline: ImageVector get() = Icons.Outlined.HeartBroken
    val Fill: ImageVector get() = Icons.Rounded.HeartBroken
}
