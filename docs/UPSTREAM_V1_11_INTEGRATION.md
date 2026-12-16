# BitChord v1.11 → Avyra integration

Upstream: `kushagrasinghx/BitChord` tag/branch `v1.11` (`5bb53891`).
Merged with `git merge-file --diff3` per file; the pre-port tree is kept at `refs/backup/pre-upstream-v1.11`.

## Taken from upstream

- **Avyra Connect** (phone ↔ computer on the same network): Android `connect/`, desktop `web/desktop/src/connect/`, page `web/app/src/connect/`, shared protocol `web/shared/src/connect/`. Discovery uses `_avyra._tcp`. The key-derivation labels stay `bitchord-connect/v1 …` because they're wire constants shared with the test vectors.
- **Karaoke** (vocal removal, ONNX): Android `playback/karaoke/`, desktop `web/app/src/playback/karaoke/`. The stems model is downloaded on first use from the pinned upstream release URL and checked against its SHA-256.
- **Bit-Perfect** (WASAPI Exclusive, Windows desktop): `web/desktop/src/exclusiveAudio.ts` and `web/desktop/native/`. The build skips the native module with a warning when MSVC is missing.
- Queue redesign, Android Auto library, proxy settings (`docs/PROXY.md`), Resonance scrobbling, Swedish and Persian translations, home layout, speed dial, playlist suggestions.
- Desktop: album sort and search, artist share, raw LRC handling, Discord button-label fix, SABR fallback in `fetchAudio.ts`, Connect row in Settings.
- Backend: party permission changes (`backend/party`).

## Kept from Avyra (upstream's version not taken)

- App updater (Android and desktop), theme, player glyphs and frosted discs.
- Desktop downloads, local lyrics (import, export, per-song offset) and the track menu. `playback/downloadedStore.ts` is a thin adapter over Avyra's `localAudio` so upstream callers still compile.
- Desktop tray: Avyra's native menu. Upstream's HTML tray popup (`tray.html`, `trayPreload.ts`) was left out. Its Bit-Perfect settings fields were added to `tray.ts`.
- Lyrics offset: Avyra's per-song offset is added on top of upstream's global offset (`LyricsPanel.tsx`).
- Settings page: Avyra's layout and rows, plus Connect and Bit-Perfect search terms. Upstream's BitChord colophon links were dropped.

## Not taken

- Wear OS module and its settings.
- Upstream's addon authentication (disabled).
- Upstream's media tagger, animated-art downloads and HTML tray, and the tests for them.

## Lyrics sources added alongside the port

- **PaxSenix** (keyless Apple Music word timing): Android (restored from `refs/backup/pre-upstream-v1.10.2`) and desktop (`paxSenix` in `web/app/src/lyrics/providers.ts`, Apple id from the iTunes search API).
- **PaxSenix: Musixmatch** (needs the listener's own PaxSenix API key): Android and desktop. Desktop stores the key under `avyra:paxsenix-key`, outside the lyric settings, so a backup never carries it.
- **PaxSenix: Spotify**: Android only.
- **Musixmatch (direct)**: Android only, unchanged. Musixmatch now answers anonymous clients with a captcha (mobile API) or scrambled placeholder lyrics (desktop API), so this source may return nothing. Use PaxSenix: Musixmatch with a key instead.
