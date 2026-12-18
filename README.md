<div align="center">
  <img src="Logo.png" alt="Avyra" width="120" />

  # Avyra

  **One music player for your phone, your TV and your PC.**<br />
  YouTube Music's whole catalogue, the files you already own, and lossless sources you choose, all in one place.

  [![Latest release](https://img.shields.io/github/v/release/Akihiro2004/Avyra?label=release&color=C93672)](https://github.com/Akihiro2004/Avyra/releases/latest)
  [![Downloads](https://img.shields.io/github/downloads/Akihiro2004/Avyra/total?color=FF7A45)](https://github.com/Akihiro2004/Avyra/releases)
  [![Android CI](https://github.com/Akihiro2004/Avyra/actions/workflows/android.yml/badge.svg)](https://github.com/Akihiro2004/Avyra/actions/workflows/android.yml)
  [![License: GPL v3](https://img.shields.io/badge/license-GPLv3-5B173F.svg)](LICENSE)

  **[Download](https://github.com/Akihiro2004/Avyra/releases/latest)** · [What's new](CHANGELOG.md) · [Report a bug](https://github.com/Akihiro2004/Avyra/issues/new?template=bug_report.yml) · [Request a feature](https://github.com/Akihiro2004/Avyra/issues/new?template=feature_request.yml)

  <br />

  <img src="docs/screenshots/desktop-home.png" alt="Avyra for Windows, Home" width="88%" />
</div>

<br />

## Get Avyra

| Device | File in the [latest release](https://github.com/Akihiro2004/Avyra/releases/latest) | Updates |
| --- | --- | --- |
| **Android phone** | `app-prod-release.apk` | In the app, from Settings |
| **Android TV / Google TV** | `AvyraTV-<version>-universal.apk`, or the build for your TV's processor | In the app |
| **Windows** | `Avyra-Setup-<version>.exe` | In the app: Settings → Updates |
| **Mac** | `Avyra-Setup-<version>-mac-arm64.dmg` (Apple silicon) or `-mac-x64.dmg` (Intel) | In the app: Settings → Updates |
| **Linux** | `Avyra-<version>-linux-x86_64.AppImage` (most distros), or `Avyra-<version>-linux-amd64.deb` (Ubuntu, Debian) | Download each new version from the releases |

Each device is only told about a release that includes its own installer. Every file's SHA-256 is listed in `SHA256SUMS.txt`, and the desktop app checks the hash before it installs an update.

Avyra for Mac isn't signed with an Apple Developer ID yet. The first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/desktop-multi-select.png" alt="Selecting several songs and acting on them at once" /></td>
    <td width="50%"><img src="docs/screenshots/desktop-playlist.png" alt="A playlist kept on this computer" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Select several songs, then play, queue, download or add them to a playlist</sub></td>
    <td align="center"><sub>Your own playlists, which can mix YouTube songs with your local files</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/desktop-equalizer.png" alt="Pro parametric equaliser" /></td>
    <td width="50%"><img src="docs/screenshots/desktop-search.png" alt="Search" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Pro parametric EQ with up to 24 bands, A/B comparison and AutoEQ import</sub></td>
    <td align="center"><sub>Search across artists, songs, albums and playlists</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone-home.png" alt="Avyra on Android, Home" width="26%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-features.png" alt="What Avyra does" width="26%" />
</p>

## Features

### Listening
- **YouTube Music, signed in or not.** Search, browse, radio, podcasts, music videos, and your own library when you sign in.
- **Your own files.** Avyra plays MP3, FLAC, ALAC, Opus, Dolby (AC-3, E-AC-3, AC-4, TrueHD), DTS and DSD (DSF/DFF), with tags and cover art, grouped by album and artist.
- **Lossless sources you configure.** Optional addons can supply higher-quality copies, with YouTube Music as the fallback.
- **Playback.** Gapless playback, crossfade, **Automix** with beat-matched transitions, playback speed, skip silence and a sleep timer. On Android it also supports bit-perfect USB DAC output.
- **Lyrics.** Line-synced and word-synced lyrics from several providers, plus lyrics stored in your files' tags or `.lrc` files. Sync each song yourself, or open the full **Lyrics Editor** on desktop.

### Your library
- **Multi-select.** On desktop: click, Ctrl-click, Shift-click, or Ctrl+A for the whole list. On the phone: hold a song and tap Select. Act on all of them at once.
- **Your own playlists.** Save a playlist to YouTube Music, or keep it on this computer, where it can mix YouTube songs with your Local Music files.
- **Your own albums.** Group local files under a name, artist, year and cover without changing the files.
- **Downloads** with artwork, tags and embedded lyrics, which play offline.
- **Replay.** Your listening history and stats, all kept on your device.

### Sound
- **Pro parametric equaliser** on desktop: bell, shelf, cut, notch and band-pass bands. Each band can be dynamic, or work on left, right, mid or side. Imports Equalizer APO / AutoEQ `ParametricEQ.txt`.
- **Sound profiles and effects** on every device: Clarity, Bass, Ambience, Surround and Dynamic Boost, with a live spectrum.

### Everywhere else
- **Listen Together.** Start a party, share a link or QR code, and up to five people hear the same thing in sync.
- **Chromecast and Android Auto.** In the car, Avyra resumes the song you were on.
- **Desktop extras:** a mini player that floats above other windows, a tray icon with playback controls, right-click menus everywhere, and in-app updates.
- **Optional integrations:** Spotify playlist import, Last.fm, ListenBrainz and Discord Rich Presence.

## How Avyra talks to YouTube Music

Avyra is an **unofficial YouTube Music client**. It talks to Google's own YouTube Music service through InnerTube, the same API that the official YouTube Music web and Android apps use (client names such as `WEB_REMIX` and `ANDROID_MUSIC`). It is built on open-source libraries like [YouTube.js](https://github.com/LuanRT/YouTube.js) and [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor).

- **No Avyra server sits in between.** Every request goes straight from your device to YouTube. The only server Avyra runs is the optional Listen Together party server, and it never handles your account.
- **Signing in is optional.** Search, playback, downloads, local files and the equaliser all work without an account. If you sign in, you do it on Google's own sign-in page, and the session stays on your device.
- **Each account stands alone.** Nothing links one user's account to another's. Avyra only makes requests for things you open or play, never in the background.

> [!IMPORTANT]
> Avyra is not affiliated with or endorsed by Google, YouTube, Spotify, Discord or any other service it connects to. Third-party clients are not allowed under YouTube's Terms of Service, so if you are cautious, sign in with a secondary Google account. You are responsible for following the terms of the services you use and the laws where you live. Avyra does not host any music.
>
> The Discord connection uses an account token for unofficial Rich Presence, which carries its own risk. Leave it off if you are unsure.

## Building from source

<details>
<summary><b>Android phone and TV</b></summary>

You need Android Studio with Android SDK 36, JDK 17, NDK `27.0.12077973`, CMake `3.22.1` and Git.

```bash
git clone https://github.com/Akihiro2004/Avyra.git
cd Avyra
./gradlew testProdReleaseUnitTest assembleDevDebug     # Windows: .\gradlew.bat …
```

The debug APK is written to `app/build/outputs/apk/dev/debug/`. Development builds install as `com.avyra.music.dev`, next to the release app `com.avyra.music`.

The app builds without any service keys. Optional settings go in `local.properties` (see [`local.properties.example`](local.properties.example)):

| Name | Used for |
| --- | --- |
| `MODULE_INDEX_URL` | Default index for optional audio sources |
| `AVYRA_UPDATE_API_URL` | GitHub release endpoint for update checks |
| `AVYRA_DISCORD_APPLICATION_ID` | Discord Rich Presence |
| `LASTFM_API_KEY`, `LASTFM_SECRET` | Last.fm scrobbling |

For a signed release build, see [`keystore.properties.example`](keystore.properties.example). Never commit cookies, tokens, signing passwords or API secrets.
</details>

<details>
<summary><b>Windows desktop</b></summary>

You need Node 22 or newer. pnpm comes through corepack.

```bash
corepack pnpm --dir web install
corepack pnpm --dir web/desktop start      # build and run
corepack pnpm --dir web/desktop dist       # build the installer into web/desktop/release/
```

The desktop app is the web player (`web/app`) running inside Electron. [`web/README.md`](web/README.md) and [`web/desktop/README.md`](web/desktop/README.md) cover the details.
</details>

## Project layout

| Path | What's there |
| --- | --- |
| `app/` | Android phone app (Kotlin, Jetpack Compose, Media3) |
| `app/src/main/cpp/` | Native beat and vocal analysis for Automix |
| `tv/` | Android TV / Google TV app |
| `web/app/` | The player UI shared by desktop and web (React 19, TypeScript, Tailwind) |
| `web/desktop/` | Windows app (Electron), with tray, mini player and updater |
| `web/extension/` | Browser extension used by the web build |
| `brand/` | Logo, icons and brand kit ([`BRAND.md`](BRAND.md)) |

## Contributing

Bug reports and small fixes are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a pull request. Questions go to [`SUPPORT.md`](SUPPORT.md), and security problems to [`SECURITY.md`](SECURITY.md), not a public issue.

When something breaks, please include your device, the Avyra version and steps to reproduce it. YouTube can change its service without warning, and logs help a lot.

## Credits and license

Avyra started as a fork of [BitChord](https://github.com/kushagrasinghx/BitChord) by Kushagra Singh and contributors, and has since grown into its own project. It also builds on Orchard, Beat This!, Open-Unmix, Kizzy, NewPipeExtractor, YouTube.js, AndroidX, Media3, Electron and others. Their authors and licenses are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Avyra's own code is licensed under the [GNU General Public License v3](LICENSE). Some Automix files come from Orchard and remain under the AGPL-3.0-or-later, whose section 13 applies to the combined program. The file headers mark the exact boundaries. The name and logo policy is in [`TRADEMARKS.md`](TRADEMARKS.md).
