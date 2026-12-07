package com.avyra.music.ui.player

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.avyra.music.R
import com.avyra.music.data.model.LikeStatus
import com.avyra.music.data.model.Song
import com.avyra.music.data.settings.PlayerShortcut
import com.avyra.music.download.DownloadState
import com.avyra.music.download.Downloads
import com.avyra.music.playback.SleepTimer
import com.avyra.music.ui.components.menuAnchor
import com.avyra.music.ui.haptics.Haptic
import com.avyra.music.ui.icons.AvyraIcons
import com.avyra.music.ui.icons.SfIcons

/**
 * What the host can do for the playing track, one entry per [PlayerShortcut]
 * that isn't the star (that one is the player's own [onToggleLike]). Null means
 * the action doesn't apply to this track and its disc is left out, the same
 * way the ⋯ menu leaves its row out.
 */
@Immutable
class PlayerShortcutActions(
    val onDownload: (() -> Unit)? = null,
    val onAddToPlaylist: (() -> Unit)? = null,
    val onStartRadio: (() -> Unit)? = null,
    val onShare: (() -> Unit)? = null,
    /** Opens the ⋯ menu on its sleep timer page. */
    val onSleepTimer: (() -> Unit)? = null,
) {
    companion object {
        val None = PlayerShortcutActions()
    }
}

/**
 * The chosen shortcut discs, each followed by the gap before the next disc.
 * Drawn inside [GlassDiscPair], ahead of the ⋯.
 *
 * Download and sleep timer read their own state here, so a download's progress
 * recomposes one disc rather than the screen that hosts the player.
 */
@Composable
internal fun PlayerShortcutGlyphs(
    shortcuts: List<PlayerShortcut>,
    song: Song,
    /** The star's own gate: an account, or a device file liked on the device. */
    canLike: Boolean,
    likeStatus: LikeStatus,
    onToggleLike: () -> Unit,
    actions: PlayerShortcutActions,
    onOpenMenu: () -> Unit,
) {
    shortcuts.forEach { shortcut ->
        key(shortcut) {
            when (shortcut) {
                PlayerShortcut.FAVORITE -> if (canLike) {
                    val liked = likeStatus == LikeStatus.LIKE
                    ShortcutDisc(
                        icon = if (liked) AvyraIcons.StarFilled else AvyraIcons.Star,
                        label = stringResource(if (liked) R.string.remove_from_liked else R.string.like),
                        onClick = onToggleLike,
                        active = liked,
                        haptic = if (liked) Haptic.ToggleOff else Haptic.ToggleOn,
                    )
                }
                PlayerShortcut.DOWNLOAD -> actions.onDownload?.let {
                    DownloadDisc(song, onDownload = it, onOpenMenu = onOpenMenu)
                }
                PlayerShortcut.ADD_TO_PLAYLIST -> actions.onAddToPlaylist?.let {
                    ShortcutDisc(SfIcons.AddToPlaylist, stringResource(R.string.add_to_playlist), it)
                }
                PlayerShortcut.START_RADIO -> actions.onStartRadio?.let {
                    ShortcutDisc(SfIcons.Radio, stringResource(R.string.start_radio), it)
                }
                PlayerShortcut.SHARE -> actions.onShare?.let {
                    ShortcutDisc(SfIcons.Share, stringResource(R.string.share), it)
                }
                PlayerShortcut.SLEEP_TIMER -> actions.onSleepTimer?.let {
                    val minutes by SleepTimer.minutes.collectAsStateWithLifecycle()
                    val afterTrack by SleepTimer.afterTrack.collectAsStateWithLifecycle()
                    ShortcutDisc(
                        icon = SfIcons.SleepTimer,
                        label = stringResource(R.string.sleep_timer),
                        onClick = it,
                        active = minutes != null || afterTrack,
                        // Opens the menu, so the menu hangs off this disc.
                        modifier = Modifier.menuAnchor(),
                    )
                }
            }
        }
    }
}

/**
 * Starts a download; once one is running or saved, opens the ⋯ menu instead,
 * whose download row shows the progress and holds Cancel and Delete. A tap on
 * a small disc shouldn't be able to throw away a finished file.
 */
@Composable
private fun DownloadDisc(song: Song, onDownload: () -> Unit, onOpenMenu: () -> Unit) {
    val context = LocalContext.current
    val active by Downloads.active.collectAsStateWithLifecycle()
    val saved by Downloads.saved.collectAsStateWithLifecycle()
    val recorded = saved[song.videoId]
    // The record is checked against the disk, as the menu's row does: the
    // folder is the user's, and a file deleted there isn't a download any more.
    val onDisk by produceState(recorded != null, song.videoId, recorded) {
        value = recorded != null && Downloads.savedUri(context, song.videoId) != null
    }
    val state = active[song.videoId]
    val busy = state is DownloadState.Queued || state is DownloadState.Running
    // A device file that was never a download has nothing to fetch.
    if (!busy && !onDisk && song.localUri != null) return
    ShortcutDisc(
        icon = if (onDisk && !busy) SfIcons.Downloaded else SfIcons.Download,
        label = stringResource(
            when {
                state is DownloadState.Queued -> R.string.queued
                busy -> R.string.download_notification_title
                onDisk -> R.string.saved_to_downloads
                else -> R.string.download
            },
        ),
        onClick = if (busy || onDisk) onOpenMenu else onDownload,
        active = busy || onDisk,
        modifier = Modifier.menuAnchor(),
    )
}

@Composable
private fun ShortcutDisc(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    active: Boolean = false,
    haptic: Haptic = Haptic.Tap,
    modifier: Modifier = Modifier,
) {
    CircleGlyph(
        icon = icon,
        contentDescription = label,
        onClick = onClick,
        active = active,
        haptic = haptic,
        modifier = modifier,
    )
    Spacer(Modifier.width(DISC_GAP))
}

/** Between two discs in the row; [GlassDiscPair]'s frost is cut to match. */
internal val DISC_GAP = 8.dp
