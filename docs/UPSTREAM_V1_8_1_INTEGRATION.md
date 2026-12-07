# BitChord v1.8.1 integration

Upstream reviewed: `kushagrasinghx/BitChord`, branch `v1.8.1`, against the
`v1.7.1` commit Avyra 1.1.0 was ported from (`666af2e4`). 223 commits, 623
files, of which the Android-relevant ones were merged.

Avyra flattens upstream's `app`, `shared` and `sharedUi` modules into one
`app` module, so this was a three-way merge per file — upstream's 1.7.1 file as
the base, its 1.8.1 file as theirs, Avyra's as ours — with the package,
resource and icon names normalised on both upstream sides first. Conflicts were
resolved by hand; files upstream added were taken and rebranded. String
resources were merged the same way per key, so no translation Avyra changed was
overwritten.

The compatibility rules from the earlier ports still apply: Avyra's package,
branding, update channel and signing; `Music/Avyra`; YouTube-canonical identity,
JioSaavn ranked below YouTube and the wrong-recording duration checks; the
Android Auto browse tree; and Avyra's own library layout and onboarding.

## Taken

| Upstream change | Notes |
| --- | --- |
| Chromecast (Cast framework + mediarouter) | Manifest options provider points at `com.avyra.music`. Swiping the app away still leaves a car alone, and now also ends a cast session. |
| Spotify library and playlist import | Playlist rows match to YouTube Music as they play. Local playlist fallback stored under `avyra_local_playlists`. |
| FFmpeg decoder (ALAC, AC-4, E-AC-3/AC-3, TrueHD, DTS) | `libffmpegJNI.so` for arm64-v8a and x86_64 only (the build's ABIs); `native/ffmpeg/build.sh` rebuilds it from librempeg. |
| DSD (DSF/DFF, DST) | Native libraries renamed `avyra_dsd` / `avyra_dst`, JNI symbols moved to `com.avyra.music`. |
| Local and Downloads folder redesign (`LocalFolder`) | Replaces `LocalMusicScreen`, which Avyra had not changed. |
| Cached songs folder, unlimited cache, purge of addon copies | The cache's `avyra://` scheme checks were corrected from upstream's `bitchord`. Avyra's `#alt` YouTube cache key is unchanged. |
| Lyrics share card, lrc.red, RTL and word-sync fixes | Share card and file names use Avyra. |
| Album/playlist header, artist page, held context menu, playlist reorder, multi-playlist add | Avyra's accent-coloured credit and 26dp sleeve kept on the new header. |
| Queue history, Replay "This week", addon search, addon download/lossless policy | |
| Manifest assembly for downloads (`ManifestFile`) | An exported lossless download is now a real `.flac` in `Music/Avyra` instead of falling back to YouTube. |
| Matcher, Automix gap, EQ, Discord and sign-out fixes; anonymous search | |
| Traditional Chinese | Avyra's own keys translated for the new locales; five strings upstream left English-only were translated for every language. |
| Backend: invite origin, repeated-track queue index, autoplay de-duplication, rate-limit sweep, Caddy `/healthz`, setup hardening | Deploy-user hook and Render config left out. |

## Kept from Avyra

| Upstream change | Reason |
| --- | --- |
| Library page as a grid with Replay cards | Avyra's list-style Library is kept. Cached songs, Spotify and Spotify import were added to it as rows. |
| Welcome screen asking for a party name | Avyra's onboarding is kept; showing both would have doubled the first launch. |
| Updater matching `BitChord-*.apk` assets | Avyra's releases ship `app-prod-release.apk`; the upstream filter would have stopped updates. |
| Discord application id and fallback artwork | Avyra's `AVYRA_DISCORD_APPLICATION_ID` and launcher-icon fallback stay. |
| Addon user agent | `Avyra/v<version>`. |

## Not taken

| Upstream change | Reason |
| --- | --- |
| Wear OS app and phone bridge | Ships a second app inside the phone APK and an in-app ADB installer (libadb, Conscrypt, BouncyCastle). Left for a separate change. The player's watch-output hooks stay as inert defaults so a later port is a smaller merge. |
| Android TV app, desktop app, PIN profiles (TV only) | Not part of Avyra. |
| Open-app presence counter | Sends a heartbeat to the server for a public "listening now" badge. Removed from the app and the backend. |
| Alternate BitChord launcher icons | BitChord branding. |
| `zh-Hant` locale migration | Only for early BitChord builds; Avyra never stored those tags. |

## Android Auto resume (Avyra)

Not from upstream. The restored queue was loaded unprepared, and Media3 reports
an idle player to Android Auto as `STATE_NONE`, which shows no now-playing card.
The service now prepares the restored queue, paused, when a car controller
connects, so the car opens on the last song. It also answers the `isRecent`
root with the track the queue was left on, and a car tapping that track resumes
the held queue at its position instead of starting a queue of one.
