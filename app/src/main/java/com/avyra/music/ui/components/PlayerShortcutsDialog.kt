package com.avyra.music.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.avyra.music.R
import com.avyra.music.data.settings.AppSettings
import com.avyra.music.data.settings.PlayerShortcut
import com.avyra.music.ui.icons.SfIcons
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.materials.ExperimentalHazeMaterialsApi
import dev.chrisbanes.haze.materials.HazeMaterials

/**
 * Which buttons sit beside the player's ⋯, up to [PlayerShortcut.MAX].
 *
 * Same frosted alert as [LyricsSourcesDialog]. Tapping a row adds it at the
 * end or takes it out; the number on a picked row is its place, left to right.
 * With the row full the rest read disabled rather than silently ignoring a tap.
 */
@OptIn(ExperimentalHazeMaterialsApi::class)
@Composable
fun PlayerShortcutsDialog(
    hazeState: HazeState,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val reduceDynamicBlur by AppSettings.reduceDynamicBlur.collectAsStateWithLifecycle()
    val selected by AppSettings.playerShortcuts.collectAsStateWithLifecycle()
    val shape = RoundedCornerShape(ALERT_CORNER)

    Box(
        modifier = modifier
            .fillMaxSize()
            .scrimMotion()
            .background(SCRIM_COLOR)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() },
                onClick = onDismiss,
            )
            .padding(horizontal = 20.dp, vertical = 24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .alertMotion()
                .widthIn(min = ALERT_WIDTH, max = 320.dp)
                .fillMaxWidth(0.88f)
                .clip(shape)
                .then(
                    if (reduceDynamicBlur) {
                        Modifier.background(MaterialTheme.colorScheme.surface)
                    } else {
                        Modifier.optimizedHazeEffect(
                            state = hazeState,
                            style = HazeMaterials.regular(MaterialTheme.colorScheme.surface),
                        )
                    },
                )
                // Swallows the tap so touching the card never dismisses it.
                .clickable(
                    indication = null,
                    interactionSource = remember { MutableInteractionSource() },
                    onClick = {},
                ),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 19.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = stringResource(R.string.player_shortcuts),
                    style = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp, fontWeight = FontWeight.W600),
                    color = MaterialTheme.colorScheme.onSurface,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = stringResource(R.string.player_shortcuts_hint, PlayerShortcut.MAX),
                    modifier = Modifier.padding(top = 4.dp),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp, lineHeight = 17.sp),
                    color = MaterialTheme.colorScheme.onSurface,
                    textAlign = TextAlign.Center,
                )
            }

            PlayerShortcut.entries.forEach { shortcut ->
                val place = selected.indexOf(shortcut)
                val enabled = place >= 0 || selected.size < PlayerShortcut.MAX
                AlertRule()
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ACTION_HEIGHT)
                        .clickable(
                            enabled = enabled,
                            indication = null,
                            interactionSource = remember { MutableInteractionSource() },
                            onClick = {
                                AppSettings.setPlayerShortcuts(PlayerShortcut.toggle(selected, shortcut))
                            },
                        )
                        .padding(horizontal = 16.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val tint = MaterialTheme.colorScheme.onSurface.copy(alpha = if (enabled) 1f else 0.4f)
                    Icon(
                        imageVector = shortcut.icon(),
                        contentDescription = null,
                        tint = tint,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(12.dp))
                    Text(
                        text = shortcut.label(),
                        style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp),
                        color = tint,
                        modifier = Modifier.weight(1f),
                    )
                    if (place >= 0) {
                        Box(
                            modifier = Modifier
                                .size(22.dp)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primary),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "${place + 1}",
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.W600),
                                color = MaterialTheme.colorScheme.onPrimary,
                            )
                        }
                    }
                }
            }

            AlertRule()
            AlertAction(
                label = stringResource(R.string.reset_to_default),
                emphasised = false,
                onClick = { AppSettings.setPlayerShortcuts(PlayerShortcut.DEFAULT) },
            )
            AlertRule()
            AlertAction(label = stringResource(R.string.done), emphasised = true, onClick = onDismiss)
        }
    }
}

/** The menu row's own label, so a shortcut is named the way its row is. */
@Composable
fun PlayerShortcut.label(): String = stringResource(
    when (this) {
        PlayerShortcut.FAVORITE -> R.string.like
        PlayerShortcut.DOWNLOAD -> R.string.download
        PlayerShortcut.ADD_TO_PLAYLIST -> R.string.add_to_playlist
        PlayerShortcut.START_RADIO -> R.string.start_radio
        PlayerShortcut.SHARE -> R.string.share
        PlayerShortcut.SLEEP_TIMER -> R.string.sleep_timer
    },
)

private fun PlayerShortcut.icon(): ImageVector = when (this) {
    PlayerShortcut.FAVORITE -> SfIcons.Star
    PlayerShortcut.DOWNLOAD -> SfIcons.Download
    PlayerShortcut.ADD_TO_PLAYLIST -> SfIcons.AddToPlaylist
    PlayerShortcut.START_RADIO -> SfIcons.Radio
    PlayerShortcut.SHARE -> SfIcons.Share
    PlayerShortcut.SLEEP_TIMER -> SfIcons.SleepTimer
}
