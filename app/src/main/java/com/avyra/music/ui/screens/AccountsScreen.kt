package com.avyra.music.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.avyra.music.R
import com.avyra.music.auth.GoogleAccountSession
import com.avyra.music.auth.YouTubeProfile
import com.avyra.music.ui.components.thumbnailBorder
import com.avyra.music.ui.icons.SfIcons

/**
 * Every Google account signed in on this phone and the YouTube channels under
 * each, as a Settings page rather than a popup over Home.
 *
 * One card per account, headed by its address: its channels as rows (a tap
 * listens as that channel, the one in use carries a check), then that
 * account's own sign-out, set apart under a full-width rule. Adding an
 * account is a card of its own underneath, so it reads as a different kind of
 * action from choosing between the ones already here.
 */
@Composable
fun AccountsScreen(
    accounts: List<GoogleAccountSession>,
    activeAccountId: String?,
    activeProfileId: String?,
    onSelect: (GoogleAccountSession, YouTubeProfile) -> Unit,
    onAddAccount: () -> Unit,
    /** Asks first; see the confirmation MainActivity shows for it. */
    onSignOutAccount: (GoogleAccountSession) -> Unit,
    /** Spotify, scrobbling and Discord: the Account & integrations page. */
    onIntegrations: () -> Unit,
    contentPadding: PaddingValues,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            // Opaque and full height for the same reason as every Settings
            // page: while it slides in, the page under it must not show through.
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(contentPadding),
    ) {
        SettingsPageTitle(stringResource(R.string.accounts))

        accounts.forEachIndexed { index, account ->
            SettingsGroup(
                header = account.email.ifBlank { account.name.ifBlank { stringResource(R.string.accounts) } },
                topSpacing = 0.dp,
                footer = if (index == accounts.lastIndex) stringResource(R.string.account_profiles_help) else null,
            ) {
                account.profiles.forEachIndexed { profileIndex, profile ->
                    if (profileIndex > 0) RowDivider()
                    val selected = account.accountId == activeAccountId && profile.profileId == activeProfileId
                    ProfileRow(profile, selected) { if (!selected) onSelect(account, profile) }
                }
                if (account.profiles.isNotEmpty()) {
                    HorizontalDivider(thickness = 0.5.dp, color = MaterialTheme.colorScheme.outline)
                }
                DestructiveRow(
                    label = stringResource(R.string.sign_out_of_account),
                    onClick = { onSignOutAccount(account) },
                )
            }
        }

        // Spotify, scrobbling and Discord: what this profile is connected to, so it lives here
        // rather than as a second profile row on the Settings page.
        SettingsGroup(topSpacing = if (accounts.isEmpty()) 0.dp else 28.dp) {
            SettingsRow(
                icon = SfIcons.Extension,
                title = stringResource(R.string.integrations),
                subtitle = stringResource(R.string.integrations_subtitle),
                onClick = onIntegrations,
            )
        }

        SettingsGroup(
            footer = stringResource(R.string.add_account_footer),
            topSpacing = 28.dp,
        ) {
            SettingsRow(
                icon = SfIcons.Add,
                title = stringResource(R.string.add_account),
                onClick = onAddAccount,
            )
        }
        Spacer(Modifier.height(24.dp))
    }
}

/** One channel: its picture where the icon tile goes, name, handle, and a check when in use. */
@Composable
private fun ProfileRow(profile: YouTubeProfile, selected: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.semantics {
            role = Role.RadioButton
            this.selected = selected
        },
    ) {
        SettingsRow(
            title = profile.name,
            subtitle = profile.handle.ifBlank {
                stringResource(if (profile.isBrandAccount) R.string.brand_account else R.string.personal)
            },
            iconContent = { ProfileAvatar(profile.avatar) },
            onClick = onClick,
            trailing = {
                if (selected) {
                    Icon(
                        Icons.Rounded.Check,
                        contentDescription = stringResource(R.string.selected_account),
                        tint = MaterialTheme.colorScheme.primary,
                    )
                } else {
                    Chevron()
                }
            },
        )
    }
}

@Composable
private fun ProfileAvatar(url: String?) {
    // The icon tile's size, so names and the dividers between rows line up with every other Settings row.
    val size = TILE_SIZE
    if (url != null) {
        AsyncImage(
            model = url,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(size).clip(CircleShape).thumbnailBorder(CircleShape),
        )
    } else {
        Box(
            Modifier.size(size).clip(CircleShape).background(MaterialTheme.colorScheme.outline),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                SfIcons.Person,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(ICON_SIZE),
            )
        }
    }
}
