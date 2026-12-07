# BitChord main (2026-11) integration

Upstream reviewed: `kushagrasinghx/BitChord`, branch `main` at `21356206`
(v1.9.2, 2026-11-21), against `8cb7ef1f`, the `v1.8.1` revision the previous
port was taken from (see [UPSTREAM_V1_8_1_INTEGRATION.md](UPSTREAM_V1_8_1_INTEGRATION.md)).
523 commits; 430 of them touch the phone app, its shared modules, the party
server or the native code.

Same method as before: upstream's `shared` and `sharedUi` modules are mapped
onto Avyra's single `app` module (`expect`/`actual` pairs folded into one file,
Compose resources onto Android `R`), package and brand names normalised, then a
three-way merge per file with upstream's `8cb7ef1f` file as the base. Strings
were merged per key per locale. The tree before the merge is kept in the local
ref `refs/backup/pre-upstream-main`.

## Taken

| Upstream change | Notes |
| --- | --- |
| Bit-perfect output: Android 14 USB mixer, AAudio exclusive for built-in DACs, direct USB driver, DAC hardware volume with HUD | `MODIFY_AUDIO_SETTINGS` and optional `usb.host` in the manifest. Watch volume hook removed. |
| AutoMix: loop mix from the web player, artwork dissolve, Canvas blending, mix view, progress glow, working Beat This! model | Slim onnxruntime AAR in `app/libs`. Models bundled - see "Kept from Avyra". |
| Full music-video playback, podcasts, radio / mixes page, live streams over HLS, uploaded songs | |
| Queue: multi-select, swipe to remove/add, undo, bounded album/playlist context, history rotation, open at upcoming songs | |
| Settings redesign: category pages, choice pages, iOS-style switches and menus | Avyra's About group, Check for Updates, coloured icon tiles and group styling re-applied on top. |
| One back stack for every page (`AppNavigator`) | Avyra's push animation into and out of Settings rebuilt on the new routes. |
| Song Info panel and credits, Top Picks shelf, artist signatures, Apple artist photos | |
| Google Drive backup and cross-device Replay sync | Needs a Google Cloud OAuth client for Avyra - see below. |
| Offline player (device playlists, Folders tab, "Open with"), keep liked songs downloaded, playlist auto-sync, convert to audio | |
| Quick Settings tile, sleep timer up to 12 h with fade-out, hide lyrics, total duration, disable Spotify Canvas, content preferences, library-only search, remove from history, YouTube Premium audio | |
| Animated lyrics share video, Vazirmatn for Persian, lyrics fixes (YouTube Music timed lyrics, BiniLyrics, KuGou, emoji entities) | |
| Matcher, addon, cache and download fixes (container sniffing, manifest-aware downloads, complete-sibling cache reuse) | Avyra's runtime-gated `#alt` key and length-checked adoption of existing files kept, upstream's additions folded into them. |
| Notification, Android Auto shuffle and Cast fixes, release log silencing, Korean | |
| Backend: WebSocket token as subprotocol, Caddy client-IP hardening | Cloudflare ranges only apply if the domain is proxied through Cloudflare. |

## Kept from Avyra

| Upstream change | Reason |
| --- | --- |
| In-service Android Auto browse tree rewrite (per-response context tokens) | Avyra has its own tree in `playback/auto/AutoLibrary.kt`, which already plays a tapped row in its list, plus the car resume work. Upstream's tokens are a possible later improvement there. |
| SF Pro typography and the Font setting | Avyra's brand uses Android's sans-serif. `AppFont` is accepted but ignored; its settings row and choice page are removed. |
| SF Symbols for settings and menu icons | Apple licenses SF Symbols for Apple platforms only. `SfIcons` keeps upstream's names, so their screens merge unchanged, but draws Material rounded icons. The `sfsymbols-android` dependency is removed. |
| AutoMix models downloaded from GitHub releases | Avyra keeps them in the APK (`src/main/assets`, the same files as upstream `main`) and unpacks them on first use, so AutoMix works offline with nothing to host. The Settings row for downloading/deleting them is removed. |
| Strict length checks on an untimed row | Upstream treats "strict" with no runtime as not strict. Avyra keeps refusing: an unverifiable match is the wrong song with nothing to catch it. Upstream's late runtime lookup (`lengthLater`) still gives such rows a runtime first. |
| iOS-green switches | `IosSwitch` keeps upstream's motion but fills with Avyra's primary blue. |
| Swipe-right on the player | Still always steps to the previous song (`onPreviousTrack`); upstream's slide transition now follows it. |
| Primary play button on a brand-coloured disc | Kept under upstream's new play/pause and skip animations. |
| List-style Library, no sign-in banner on Home, Avyra onboarding | |
| Search field and filter styling, stop-on-swipe-away defaulting on, music videos playing as audio by default | |
| Backups from BitChord still importable | `SUPPORTED_APP_TAGS` check moved into upstream's new `readFrom`. |
| `isMinifyEnabled = false` | Upstream's `isShrinkResources` needs minify, so it is not turned on. |

Also changed for Avyra: **Liquid Glass is now on by default** (`AppSettings.liquidGlass`, Android 12+).
Anyone who had switched it off keeps it off; Settings > Appearance still turns it back to the classic design.

## Not taken

| Upstream change | Reason |
| --- | --- |
| Hero card shelf on Home | Removed upstream for performance; Avyra's corner tweaks went with it. |
| Wear OS app, watch output and installer | As in the last port. |
| Open-app presence counter and "listening now" badge | As in the last port. |
| Neon, monochrome and other alternate launcher icons | BitChord branding. |
| Addon attestation service (`AddonAuth`) | It only vouches for BitChord's own signed release. `ADDON_AUTH_SERVER` defaults to empty, so an addon that demands it is refused locally with a clear message, and nothing is sent to BitChord's service. |
| Desktop, TV and web player | Not part of Avyra. |

## Verified

- `:app:compileDevDebugKotlin` and `:app:assembleDevDebug` succeed (native code included).
- `:app:testDevDebugUnitTest`: 1594 tests, 1577 pass. The 17 failures are all
  `LocaleStringsTest`: upstream's new strings (Top Picks, moods, Replay year,
  AutoMix artwork, Best Part, ...) are untranslated upstream too, and Korean,
  new in this merge, has none of Avyra's own strings. At runtime they show in
  English.
- Two upstream tests for the desktop JVM (`AutoMixCoverTest`,
  `PlayerArtworkHoldOverTest`) were dropped: they need Skia and desktop Coil.
- Party server: `go test ./...` passes.
- Not yet run on a device.

## Needs action

- **Google Drive backup.** Uses Google Play services' authorization for the
  `drive.appdata` scope. It works only once an Android OAuth client exists in a
  Google Cloud project for package `com.avyra.music` (and `.dev`) with each
  signing certificate's SHA-1, and the Drive API is enabled there.
