package com.avyra.music.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.avyra.music.R
import com.avyra.music.data.model.Song
import com.avyra.music.ui.icons.SfIcons

/**
 * Several songs picked on a track list, to act on at once — the detail pages'
 * version of the queue's selection and Downloads'. A song is kept by its
 * playlist entry id where it has one, so a track listed twice is two rows.
 *
 * Started from a row's menu ("Select"); then a tap adds or drops a row, and
 * holding a row and dragging sweeps every row it passes, Google Photos' way.
 */
@Stable
class SongSelectionState {
    var keys by mutableStateOf<Set<String>>(emptySet())
        private set
    val active: Boolean get() = keys.isNotEmpty()

    /** Set by the page while its list can be selected, so the menu offers Select only there. */
    var enabled by mutableStateOf(false)

    fun select(song: Song) {
        keys = keys + song.selectionKey
    }

    fun toggle(song: Song) {
        val key = song.selectionKey
        keys = if (key in keys) keys - key else keys + key
    }

    fun isSelected(song: Song): Boolean = song.selectionKey in keys

    fun selectAll(songs: List<Song>) {
        keys = songs.mapTo(HashSet()) { it.selectionKey }
    }

    /** [base], with [run] added to it or taken out of it — one step of a drag. */
    internal fun sweep(base: Set<String>, run: List<Song>, adding: Boolean) {
        val swept = run.mapTo(HashSet()) { it.selectionKey }
        keys = if (adding) base + swept else base - swept
    }

    fun clear() {
        keys = emptySet()
    }

    /** The selected songs, in the order [songs] lists them. */
    fun selected(songs: List<Song>): List<Song> = songs.filter { it.selectionKey in keys }
}

private val Song.selectionKey: String get() = setVideoId ?: videoId

/**
 * Hold a row and drag: every row between where the finger went down and where
 * it is now joins the selection — or leaves it, when the first row held was
 * already selected. Only while a selection is on; before that, holding a row
 * opens its menu as always.
 *
 * [songForKey] turns a lazy item's key into its song (null for anything that
 * isn't one of the list's rows); [order] is the list as shown, for the runs.
 * ponytail: no auto-scroll at the edges; drag, lift, scroll, drag again.
 */
fun Modifier.dragToSelect(
    listState: LazyListState,
    selection: SongSelectionState,
    order: List<Song>,
    songForKey: (Any) -> Song?,
    onStart: () -> Unit = {},
): Modifier = pointerInput(listState, selection, order) {
    var anchor = -1
    var base = emptySet<String>()
    var adding = true
    fun indexAt(at: Offset): Int {
        // Item offsets count from the viewport's start, which sits a content padding above the list's top.
        val y = at.y.toInt() + listState.layoutInfo.viewportStartOffset
        val item = listState.layoutInfo.visibleItemsInfo.firstOrNull { y >= it.offset && y < it.offset + it.size }
        val song = item?.key?.let(songForKey) ?: return -1
        return order.indexOf(song)
    }
    detectDragGesturesAfterLongPress(
        onDragStart = { at ->
            anchor = indexAt(at)
            if (anchor >= 0) {
                base = selection.keys
                adding = !selection.isSelected(order[anchor])
                selection.sweep(base, listOf(order[anchor]), adding)
                onStart()
            }
        },
        onDrag = { change, _ ->
            if (anchor < 0) return@detectDragGesturesAfterLongPress
            val at = indexAt(change.position)
            if (at >= 0) {
                change.consume()
                selection.sweep(base, order.subList(minOf(anchor, at), maxOf(anchor, at) + 1), adding)
            }
        },
        onDragEnd = { anchor = -1 },
        onDragCancel = { anchor = -1 },
    )
}

enum class SongBulkAction { PLAY_NEXT, QUEUE, PLAYLIST, LIKE, DOWNLOAD, REMOVE }

/**
 * The selection's count and actions, floated under the top bar like the
 * Downloads selection: over the list, so it stays in reach however far down
 * the selection was made. Each action takes the selection with it.
 */
@Composable
fun SongSelectionBar(
    selection: SongSelectionState,
    songs: List<Song>,
    actions: List<SongBulkAction>,
    onAction: (List<Song>, SongBulkAction) -> Unit,
    modifier: Modifier = Modifier,
) {
    val chosen = selection.selected(songs)
    val count = chosen.size
    val allSelected = songs.isNotEmpty() && count == songs.size
    val shape = RoundedCornerShape(16.dp)
    val ink = if (isSystemInDarkTheme()) Color.White else MaterialTheme.colorScheme.onSurfaceVariant
    Column(
        modifier = modifier
            .fillMaxWidth()
            .shadow(10.dp, shape)
            .background(MaterialTheme.colorScheme.surfaceVariant, shape)
            // Taps on the bar's gaps stay on the bar.
            .clickable(enabled = false, onClick = {})
            .padding(horizontal = 4.dp, vertical = 2.dp),
    ) {
        Row(Modifier.fillMaxWidth().height(44.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { selection.selectAll(songs) }, enabled = !allSelected) {
                Icon(
                    SfIcons.Check,
                    contentDescription = stringResource(R.string.select_all),
                    tint = if (allSelected) ink.copy(alpha = 0.38f) else MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(20.dp),
                )
            }
            Text(
                text = "$count ${stringResource(R.string.selected)}",
                style = MaterialTheme.typography.titleSmall,
                color = ink,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = selection::clear) { Text(stringResource(R.string.cancel)) }
        }
        Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            actions.forEach { action ->
                val (icon, label) = when (action) {
                    SongBulkAction.PLAY_NEXT -> SfIcons.PlayNext to stringResource(R.string.play_next)
                    SongBulkAction.QUEUE -> SfIcons.PlayLast to stringResource(R.string.queue)
                    SongBulkAction.PLAYLIST -> SfIcons.AddToPlaylist to stringResource(R.string.queue_add_to_playlist)
                    SongBulkAction.LIKE -> SfIcons.Star to stringResource(R.string.like)
                    SongBulkAction.DOWNLOAD -> SfIcons.Download to stringResource(R.string.download)
                    SongBulkAction.REMOVE -> SfIcons.RemoveFromPlaylist to stringResource(R.string.queue_selection_remove)
                }
                BarAction(icon, label, ink, enabled = count > 0) {
                    onAction(chosen, action)
                    selection.clear()
                }
            }
        }
    }
}

@Composable
private fun RowScope.BarAction(icon: ImageVector, label: String, ink: Color, enabled: Boolean, onClick: () -> Unit) {
    val style = MaterialTheme.typography.labelMedium
    Column(
        modifier = Modifier
            .weight(1f)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .alpha(if (enabled) 1f else 0.38f)
            .padding(horizontal = 2.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(icon, contentDescription = null, tint = ink, modifier = Modifier.size(22.dp))
        // One line on every width and font scale: shrinks a little before it ever ellipsizes.
        BasicText(
            text = label,
            style = style.copy(color = ink, textAlign = TextAlign.Center),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            autoSize = TextAutoSize.StepBased(minFontSize = 9.sp, maxFontSize = style.fontSize),
        )
    }
}
