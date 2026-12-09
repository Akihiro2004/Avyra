package com.avyra.music.ui.screens

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.PersonRemove
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.avyra.music.R
import com.avyra.music.data.listentogether.ListenTogether
import com.avyra.music.data.listentogether.PartyActivity
import com.avyra.music.data.listentogether.PartyMember
import com.avyra.music.data.listentogether.PartyPermissions
import com.avyra.music.data.listentogether.PartyPermissions.Preset
import com.avyra.music.data.listentogether.PartyTrack
import com.avyra.music.ui.components.IosSwitch
import com.avyra.music.ui.components.PillSegmentedControl
import com.avyra.music.ui.icons.SfIcons
import android.widget.Toast

/*
 * The in-party half of Listen together, on the phone: the same order as the
 * desktop's page — the code to share, what's playing and who queued it, who's
 * here and what each of them may do, then the host's settings. Built from the
 * Settings rows (SettingsGroup, SettingsRow, IosSwitch) so it reads like the
 * rest of the app.
 */

// ---- Words --------------------------------------------------------------------------

private data class Capability(
    val label: Int,
    val detail: Int,
    val read: (PartyPermissions) -> Boolean,
    val write: (PartyPermissions, Boolean) -> PartyPermissions,
)

private val CAPABILITIES = listOf(
    Capability(R.string.listen_together_perm_playback, R.string.listen_together_perm_playback_detail, { it.playback }, { p, on -> p.copy(playback = on) }),
    Capability(R.string.listen_together_perm_skip, R.string.listen_together_perm_skip_detail, { it.skip }, { p, on -> p.copy(skip = on) }),
    Capability(R.string.listen_together_perm_queue, R.string.listen_together_perm_queue_detail, { it.queue }, { p, on -> p.copy(queue = on) }),
    Capability(R.string.listen_together_perm_manage, R.string.listen_together_perm_manage_detail, { it.manage }, { p, on -> p.copy(manage = on) }),
    Capability(R.string.listen_together_perm_play_now, R.string.listen_together_perm_play_now_detail, { it.playNow }, { p, on -> p.copy(playNow = on) }),
)

internal fun presetLabel(preset: Preset): Int = when (preset) {
    Preset.LISTEN -> R.string.listen_together_preset_listen
    Preset.CONTRIBUTE -> R.string.listen_together_preset_contribute
    Preset.DJ -> R.string.listen_together_preset_dj
    Preset.CUSTOM -> R.string.listen_together_preset_custom
}

internal fun presetDetail(preset: Preset): Int = when (preset) {
    Preset.LISTEN -> R.string.listen_together_preset_listen_detail
    Preset.CONTRIBUTE -> R.string.listen_together_preset_contribute_detail
    Preset.DJ -> R.string.listen_together_preset_dj_detail
    Preset.CUSTOM -> R.string.listen_together_preset_custom_detail
}

@Composable
private fun roleOf(member: PartyMember): String {
    if (member.isHost) return stringResource(R.string.listen_together_host)
    val role = stringResource(
        when ((member.permissions ?: PartyPermissions.ALL).preset) {
            Preset.LISTEN -> R.string.listen_together_role_listening
            Preset.CONTRIBUTE -> R.string.listen_together_role_contribute
            Preset.DJ -> R.string.listen_together_role_dj
            Preset.CUSTOM -> R.string.listen_together_role_custom
        },
    )
    return if (member.customPermissions) stringResource(R.string.listen_together_role_just_them, role) else role
}

// ---- The code ---------------------------------------------------------------------------

/** The code, large and spaced to read aloud, over a soft glow in the accent. */
@Composable
internal fun PartyCodeCard(state: ListenTogether.State, onCopy: () -> Unit, onShare: () -> Unit) {
    val accent = MaterialTheme.colorScheme.primary
    Box(
        modifier = Modifier
            .padding(horizontal = GROUP_INSET)
            .padding(top = 8.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(26.dp))
            .background(MaterialTheme.colorScheme.surface)
            .background(Brush.radialGradient(listOf(accent.copy(alpha = 0.28f), Color.Transparent), radius = 900f))
            .border(0.5.dp, Color.White.copy(alpha = 0.10f), RoundedCornerShape(26.dp))
            .padding(horizontal = 20.dp, vertical = 22.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            AvatarStack(state.members)
            Spacer(Modifier.size(14.dp))
            Text(
                text = state.code.orEmpty(),
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                fontSize = 40.sp,
                letterSpacing = 10.sp,
                color = MaterialTheme.colorScheme.onBackground,
                textAlign = TextAlign.Center,
                modifier = Modifier.clickable(onClick = onCopy),
            )
            Spacer(Modifier.size(6.dp))
            Text(
                text = connectionText(state),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.size(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                GlassPill(stringResource(R.string.copy_code), onCopy)
                GlassPill(stringResource(R.string.share), onShare, accent = true)
            }
        }
    }
}

@Composable
private fun connectionText(state: ListenTogether.State): String = when {
    state.connection != ListenTogether.Connection.LIVE -> stringResource(R.string.listen_together_reconnecting)
    !state.clockSynced -> stringResource(R.string.listen_together_syncing_clock)
    else -> stringResource(R.string.listen_together_in_sync, state.roundTripMs)
}

@Composable
private fun GlassPill(label: String, onClick: () -> Unit, accent: Boolean = false) {
    val container = if (accent) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.10f)
    val content = if (accent) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onBackground
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(percent = 50))
            .background(container)
            .clickable(onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 9.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = content)
    }
}

@Composable
private fun AvatarStack(members: List<PartyMember>, size: Dp = 30.dp) {
    Row {
        members.take(6).forEachIndexed { i, m ->
            Box(Modifier.offset(x = -(size / 3) * i)) {
                Avatar(m.displayName, m.avatarUrl, size, ring = true)
            }
        }
    }
}

@Composable
private fun Avatar(name: String, url: String?, size: Dp, ring: Boolean = false, connected: Boolean? = null) {
    Box {
        val shape = Modifier
            .size(size)
            .clip(CircleShape)
            .then(if (ring) Modifier.border(2.dp, MaterialTheme.colorScheme.background, CircleShape) else Modifier)
        if (url != null) {
            AsyncImage(model = url, contentDescription = null, contentScale = ContentScale.Crop, modifier = shape)
        } else {
            Box(shape.background(MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)), contentAlignment = Alignment.Center) {
                Text(
                    name.take(1).uppercase(),
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = (size.value * 0.42f).sp,
                )
            }
        }
        if (connected != null) {
            Box(
                Modifier
                    .align(Alignment.BottomEnd)
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.background)
                    .padding(2.dp)
                    .clip(CircleShape)
                    .background(if (connected) Color(0xFF34C759) else MaterialTheme.colorScheme.outline),
            )
        }
    }
}

// ---- Playing ----------------------------------------------------------------------------

@Composable
internal fun PartyNowAndNext(state: ListenTogether.State) {
    val track = state.playback.track
    SettingsGroup(header = stringResource(R.string.listen_together_now_playing)) {
        if (track == null) {
            SettingsRow(title = stringResource(R.string.listen_together_nothing_playing))
            return@SettingsGroup
        }
        TrackLine(track, state.members, now = true)
        state.playback.startedByName?.let {
            Text(
                stringResource(R.string.listen_together_started_by, it),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = ROW_INSET + 58.dp, bottom = 8.dp),
            )
        }
        val at = state.queue.items.indexOfFirst { it.videoId == track.videoId }.let { first ->
            // The playing copy, not an earlier one in history.
            if (state.playback.queueIndex in state.queue.items.indices &&
                state.queue.items[state.playback.queueIndex].videoId == track.videoId
            ) state.playback.queueIndex else first
        }
        val upcoming = if (at >= 0) state.queue.items.drop(at + 1) else emptyList()
        if (upcoming.isNotEmpty()) {
            RowDivider()
            Text(
                stringResource(R.string.listen_together_up_next).uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = ROW_INSET, top = 10.dp, bottom = 2.dp),
            )
            upcoming.take(5).forEach { TrackLine(it, state.members) }
        }
    }
}

@Composable
private fun TrackLine(track: PartyTrack, members: List<PartyMember>, now: Boolean = false) {
    val adder = track.addedBy?.let { id -> members.firstOrNull { it.memberId == id } }
    val by = if (track.fromAutoplay) stringResource(R.string.listen_together_autoplay_source) else adder?.displayName ?: track.addedByName
    val art = if (now) 46.dp else 38.dp
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = ROW_INSET, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AsyncImage(
            model = track.thumbnailUrl,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(art).clip(RoundedCornerShape(7.dp)).background(MaterialTheme.colorScheme.surfaceVariant),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                track.title.ifBlank { track.videoId },
                style = if (now) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onBackground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                track.artist,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (by != null) {
            Spacer(Modifier.width(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                adder?.let { Avatar(it.displayName, it.avatarUrl, 18.dp) }
                Spacer(Modifier.width(5.dp))
                Text(
                    by,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 80.dp),
                )
            }
        }
    }
}

// ---- People -----------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PartyPeople(state: ListenTogether.State) {
    val isHost = state.you?.isHost == true
    var editing by remember { mutableStateOf<PartyMember?>(null) }
    var removing by remember { mutableStateOf<PartyMember?>(null) }
    val members = state.members.sortedWith(compareByDescending<PartyMember> { it.isHost }.thenBy { it.joinedAtMs })

    SettingsGroup(
        header = stringResource(R.string.listen_together_listening, state.members.size, state.maxMembers),
        footer = when {
            state.locked -> stringResource(R.string.listen_together_lock_subtitle)
            state.members.size < state.maxMembers -> stringResource(R.string.listen_together_spots_left, state.maxMembers - state.members.size)
            else -> null
        },
    ) {
        members.forEachIndexed { index, m ->
            if (index > 0) RowDivider()
            val you = m.memberId == state.you?.memberId
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .then(if (isHost && !you) Modifier.clickable { editing = m } else Modifier)
                    .padding(start = ROW_INSET, end = 4.dp, top = 8.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Avatar(m.displayName, m.avatarUrl, 34.dp, connected = m.connected)
                Spacer(Modifier.width(13.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            m.displayName,
                            style = MaterialTheme.typography.bodyLarge,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onBackground,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (you) {
                            Spacer(Modifier.width(8.dp))
                            Badge(stringResource(R.string.listen_together_you))
                        }
                    }
                    Text(
                        if (m.connected) roleOf(m) else "${roleOf(m)} · ${stringResource(R.string.listen_together_away)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (isHost && !you) {
                    IconButton(onClick = { editing = m }) {
                        Icon(Icons.Rounded.MoreHoriz, contentDescription = stringResource(R.string.listen_together_member_access, m.displayName))
                    }
                } else {
                    Spacer(Modifier.width(12.dp))
                }
            }
        }
    }

    editing?.let { member ->
        MemberAccessSheet(
            member = member,
            guest = state.guestPermissions,
            onDismiss = { editing = null },
            onRemove = { editing = null; removing = member },
        )
    }
    removing?.let { member ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text(stringResource(R.string.listen_together_remove_question, member.displayName)) },
            text = { Text(stringResource(R.string.listen_together_remove_body)) },
            confirmButton = {
                TextButton(onClick = { ListenTogether.kick(member.memberId); removing = null }) {
                    Text(stringResource(R.string.listen_together_remove), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MemberAccessSheet(member: PartyMember, guest: PartyPermissions, onDismiss: () -> Unit, onRemove: () -> Unit) {
    val context = LocalContext.current
    val current = member.permissions ?: guest
    var custom by remember { mutableStateOf(member.customPermissions && current.preset == Preset.CUSTOM) }
    var draft by remember { mutableStateOf(current) }
    val choose: (PartyPermissions?) -> Unit = { ListenTogether.setMemberPermissions(member.memberId, it); onDismiss() }
    val hostNow = stringResource(R.string.listen_together_now_host, member.displayName)

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = MaterialTheme.colorScheme.background) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Row(Modifier.padding(horizontal = 24.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(member.displayName, member.avatarUrl, 40.dp)
                Spacer(Modifier.width(12.dp))
                Text(
                    stringResource(R.string.listen_together_member_access, member.displayName),
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onBackground,
                )
            }
            SettingsGroup(topSpacing = 16.dp, footer = stringResource(R.string.listen_together_member_access_footer)) {
                ChoiceRow(
                    title = stringResource(R.string.listen_together_same_as_everyone),
                    subtitle = stringResource(presetLabel(guest.preset)),
                    checked = !member.customPermissions && !custom,
                ) { choose(null) }
                listOf(Preset.LISTEN, Preset.CONTRIBUTE, Preset.DJ).forEach { preset ->
                    RowDivider()
                    ChoiceRow(
                        title = stringResource(presetLabel(preset)),
                        checked = member.customPermissions && !custom && current.preset == preset,
                    ) { choose(PartyPermissions.of(preset)) }
                }
                RowDivider()
                ChoiceRow(title = stringResource(R.string.listen_together_preset_custom), checked = custom) { custom = true }
                if (custom) {
                    PermissionToggles(draft) { draft = it }
                    RowDivider()
                    SettingsRow(title = stringResource(R.string.save), onClick = { choose(draft) })
                }
            }
            SettingsGroup {
                SettingsRow(
                    icon = Icons.Rounded.Star,
                    title = stringResource(R.string.listen_together_make_host),
                    onClick = {
                        ListenTogether.transferHost(member.memberId)
                        Toast.makeText(context, hostNow, Toast.LENGTH_SHORT).show()
                        onDismiss()
                    },
                )
                RowDivider()
                SettingsRow(icon = Icons.Rounded.PersonRemove, title = stringResource(R.string.listen_together_remove), onClick = onRemove)
            }
        }
    }
}

@Composable
private fun ChoiceRow(title: String, subtitle: String? = null, checked: Boolean, onClick: () -> Unit) {
    SettingsRow(
        title = title,
        subtitle = subtitle,
        onClick = onClick,
        trailing = {
            if (checked) Icon(Icons.Rounded.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        },
    )
}

// ---- Permissions -------------------------------------------------------------------------

@Composable
private fun PermissionToggles(value: PartyPermissions, onChange: (PartyPermissions) -> Unit) {
    CAPABILITIES.forEach { c ->
        RowDivider()
        SettingsRow(
            title = stringResource(c.label),
            subtitle = stringResource(c.detail),
            onClick = { onChange(c.write(value, !c.read(value))) },
            trailing = { IosSwitch(checked = c.read(value), onCheckedChange = { onChange(c.write(value, it)) }) },
        )
    }
}

/** The host's settings: what guests may do, then the party's own switches. */
@Composable
internal fun PartyHostSettings(state: ListenTogether.State) {
    val preset = state.guestPermissions.preset
    var customOpen by remember { mutableStateOf(preset == Preset.CUSTOM) }
    val presets = listOf(Preset.LISTEN, Preset.CONTRIBUTE, Preset.DJ, Preset.CUSTOM)
    SettingsGroup(
        header = stringResource(R.string.listen_together_guest_access),
        footer = stringResource(R.string.listen_together_guest_access_footer),
    ) {
        Column(Modifier.padding(horizontal = ROW_INSET, vertical = 12.dp)) {
            Text(
                stringResource(R.string.listen_together_guests_can),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Spacer(Modifier.size(10.dp))
            PillSegmentedControl(
                options = presets.map { stringResource(presetLabel(it)) },
                selectedIndex = presets.indexOf(if (customOpen) Preset.CUSTOM else preset),
                onSelect = { i ->
                    val chosen = presets[i]
                    customOpen = chosen == Preset.CUSTOM
                    PartyPermissions.of(chosen)?.let(ListenTogether::setGuestPermissions)
                },
            )
            Spacer(Modifier.size(8.dp))
            Text(
                stringResource(presetDetail(if (customOpen) Preset.CUSTOM else preset)),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (customOpen || preset == Preset.CUSTOM) {
            PermissionToggles(state.guestPermissions, ListenTogether::setGuestPermissions)
        }
    }

    SettingsGroup(header = stringResource(R.string.listen_together_party_settings)) {
        SettingsRow(
            title = stringResource(R.string.listen_together_autoplay),
            subtitle = stringResource(R.string.listen_together_autoplay_subtitle),
            onClick = { ListenTogether.setAutoplay(!state.playback.autoplayEnabled) },
            trailing = { IosSwitch(checked = state.playback.autoplayEnabled, onCheckedChange = ListenTogether::setAutoplay) },
        )
        RowDivider()
        SettingsRow(
            title = stringResource(R.string.listen_together_lock),
            subtitle = stringResource(R.string.listen_together_lock_subtitle),
            onClick = { ListenTogether.setLocked(!state.locked) },
            trailing = { IosSwitch(checked = state.locked, onCheckedChange = ListenTogether::setLocked) },
        )
        RowDivider()
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = ROW_INSET, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.listen_together_party_size), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(R.string.listen_together_party_size_subtitle), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = { ListenTogether.setMaxMembers(state.maxMembers - 1) }, enabled = state.maxMembers > maxOf(2, state.members.size)) {
                Text("−", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurface)
            }
            Text("${state.maxMembers}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.width(28.dp), textAlign = TextAlign.Center)
            TextButton(onClick = { ListenTogether.setMaxMembers(state.maxMembers + 1) }, enabled = state.maxMembers < 10) {
                Text("+", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

/** A guest's view of what they can and can't do, so nothing is a surprise. */
@Composable
internal fun PartyYourAccess(state: ListenTogether.State) {
    val permissions = state.permissions
    SettingsGroup(
        header = stringResource(R.string.listen_together_what_you_can_do),
        footer = stringResource(R.string.listen_together_what_you_can_do_footer),
    ) {
        CAPABILITIES.forEachIndexed { i, c ->
            if (i > 0) RowDivider()
            val on = c.read(permissions)
            SettingsRow(
                title = stringResource(c.label),
                enabled = on,
                trailing = {
                    Icon(
                        if (on) Icons.Rounded.Check else Icons.Rounded.Close,
                        contentDescription = null,
                        tint = if (on) Color(0xFF34C759) else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
    }
}

// ---- Activity and leaving ----------------------------------------------------------------

@Composable
internal fun PartyActivityFeed(entries: List<PartyActivity>) {
    if (entries.isEmpty()) return
    SettingsGroup(header = stringResource(R.string.listen_together_activity)) {
        Column(Modifier.padding(horizontal = ROW_INSET, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            entries.take(8).forEach { entry ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        buildString {
                            append(entry.by)
                            append(' ')
                            val detail = entry.detail.ifBlank { entry.action }
                            append(detail.replaceFirstChar { it.lowercase() })
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        DateUtils.getRelativeTimeSpanString(entry.atMs, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString(),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/** Leave, and for the host, End for everyone, each behind a question. */
@Composable
internal fun PartyLeaveGroup(state: ListenTogether.State, onLeave: () -> Unit, onEnd: () -> Unit) {
    var asking by remember { mutableStateOf<String?>(null) }
    val isHost = state.you?.isHost == true
    val others = state.members.size - 1
    SettingsGroup {
        SettingsRow(
            title = stringResource(R.string.listen_together_leave),
            subtitle = stringResource(R.string.listen_together_leave_subtitle),
            onClick = { asking = "leave" },
            tint = MaterialTheme.colorScheme.error,
            icon = SfIcons.Logout,
        )
        if (isHost && others > 0) {
            RowDivider()
            SettingsRow(
                title = stringResource(R.string.listen_together_end_for_everyone),
                onClick = { asking = "end" },
                tint = MaterialTheme.colorScheme.error,
                icon = Icons.Rounded.PowerSettingsNew,
            )
        }
    }
    when (asking) {
        "leave" -> AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text(stringResource(R.string.listen_together_leave_question)) },
            text = {
                Text(stringResource(if (isHost && others > 0) R.string.listen_together_leave_body_host else R.string.listen_together_leave_body))
            },
            confirmButton = { TextButton(onClick = { asking = null; onLeave() }) { Text(stringResource(R.string.listen_together_leave), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { asking = null }) { Text(stringResource(R.string.cancel)) } },
        )
        "end" -> AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text(stringResource(R.string.listen_together_end_question)) },
            text = { Text(stringResource(R.string.listen_together_end_body)) },
            confirmButton = { TextButton(onClick = { asking = null; onEnd() }) { Text(stringResource(R.string.listen_together_end_action), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { asking = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}
