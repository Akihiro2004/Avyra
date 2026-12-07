package com.avyra.music.ui.screens

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.avyra.music.R
import com.avyra.music.data.model.ShelfItem
import com.avyra.music.data.settings.AppSettings
import com.avyra.music.download.Downloads
import com.avyra.music.download.SavedCollection

// The phone's half of the Library page: what sits in its "On Device" section.

/**
 * The phone's "On Device" rows: Downloads and Local Music, the song cache when
 * Settings has it shown, the two remote libraries it can reach, the connected
 * Spotify account, and the playlists downloaded whole.
 *
 * The downloaded playlists belong in that section because they are the same
 * promise everything else in it makes — here, now, without a network.
 *
 * Downloaded *albums* are deliberately not here. An album stamps its name onto
 * each of its tracks, so the Downloads folder groups it back up on its own and
 * a row here would be a second door onto the same list. A playlist has no tag
 * anything can derive it from — its tracks are off forty different releases —
 * so this is the only place it can be reached without going through that
 * folder.
 */
@Composable
fun libraryDeviceItems(downloadedPlaylists: List<SavedCollection>): List<ShelfItem> {
    val webdavConfigured by AppSettings.webdavUrl.collectAsStateWithLifecycle()
    val smbHost by AppSettings.smbHost.collectAsStateWithLifecycle()
    val smbShare by AppSettings.smbShare.collectAsStateWithLifecycle()
    val showCacheFolder by AppSettings.showCacheFolder.collectAsStateWithLifecycle()
    val spotifyConnected by AppSettings.spotifySpdcToken.collectAsStateWithLifecycle()
    fun folder(title: String, subtitle: String, browseId: String) = ShelfItem(
        title = title,
        subtitle = subtitle,
        thumbnailUrl = null,
        videoId = null,
        browseId = browseId,
    )
    val downloadedPlaylist = stringResource(R.string.downloaded_playlist)
    return listOfNotNull(
        folder(
            stringResource(R.string.downloads),
            stringResource(R.string.downloaded_songs),
            "local:downloads",
        ),
        folder(
            stringResource(R.string.local_music),
            stringResource(R.string.audio_files_on_device),
            "local:all",
        ),
        // Opt-in from Settings → Storage: what the song cache is holding from
        // YouTube and JioSaavn. See [com.avyra.music.playback.AudioCache.cachedSongs].
        folder(
            stringResource(R.string.cached_songs),
            stringResource(R.string.cached_songs_subtitle),
            CACHE_FOLDER_BROWSE_ID,
        ).takeIf { showCacheFolder },
        folder(
            stringResource(R.string.webdav),
            if (webdavConfigured.isBlank()) {
                stringResource(R.string.webdav_not_configured)
            } else {
                stringResource(R.string.webdav_subtitle)
            },
            com.avyra.music.data.webdav.WebDavConfig.BROWSE_ID,
        ),
        folder(
            stringResource(R.string.smb),
            if (smbHost.isBlank() || smbShare.isBlank()) {
                stringResource(R.string.smb_not_configured)
            } else {
                stringResource(R.string.smb_subtitle)
            },
            com.avyra.music.data.smb.SmbConfig.BROWSE_ID,
        ),
        // Only while signed in to Spotify in Settings → Accounts; it opens that
        // account's playlists rather than a browse page.
        folder(
            stringResource(R.string.spotify),
            stringResource(R.string.spotify_library_subtitle),
            SPOTIFY_BROWSE_ID,
        ).takeIf { spotifyConnected.isNotBlank() },
    ) + downloadedPlaylists.filter { it.playlist }.map { playlist ->
        ShelfItem(
            title = playlist.title,
            // The credit the playlist was downloaded with, because this is also
            // what the page it opens bills itself by — see `headerLines`, which
            // reads the kind and the owner back out of it. Saying "Downloaded
            // playlist" here instead would make that header read "Downloaded
            // playlist" over "PLAYLIST • 12 SONGS", and the section this row is
            // in already says where it lives.
            subtitle = playlist.subtitle.ifBlank { downloadedPlaylist },
            thumbnailUrl = playlist.thumbnailUrl,
            videoId = null,
            browseId = Downloads.pageIdFor(playlist.id),
        )
    }
}

/**
 * The glyph a device folder is drawn with — its row on the Library page, and
 * the placeholder cover its own page opens on. Null for anything that isn't
 * one of the folders.
 */
fun deviceFolderIcon(browseId: String): ImageVector? = when (browseId) {
    "local:downloads" -> Icons.Rounded.Download
    "local:all" -> Icons.Rounded.Folder
    CACHE_FOLDER_BROWSE_ID -> Icons.Rounded.Storage
    com.avyra.music.data.webdav.WebDavConfig.BROWSE_ID -> Icons.Rounded.Cloud
    com.avyra.music.data.smb.SmbConfig.BROWSE_ID -> Icons.Rounded.Lan
    else -> null
}

/** The Library row that opens the connected Spotify account; handled by the app, not a browse page. */
const val SPOTIFY_BROWSE_ID = "app:spotify"

/** The Cached songs folder's page id — one of the `local:` device folders. */
const val CACHE_FOLDER_BROWSE_ID = "local:cache"
