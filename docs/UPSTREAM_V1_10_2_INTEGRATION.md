# BitChord v1.10.2 integration

Upstream reviewed: `kushagrasinghx/BitChord`, branch `v1.10.2` at `84316ac5`,
against `21356206` (v1.9.2), the revision the previous port was taken from (see
[UPSTREAM_MAIN_2026_11_INTEGRATION.md](UPSTREAM_MAIN_2026_11_INTEGRATION.md)).
150 commits, 208 files. Almost all of it is upstream's security, privacy and
reliability audit (the `SEC-`, `PRIV-`, `DAT-`, `AUD-` and `PBK-` items), with
no new screens.

Same method as before: per-file three-way merge with upstream's v1.9.2 file as
the base, package and brand names normalised on both upstream sides, `shared`
mapped onto `app`. Line endings follow Avyra's file (upstream mixes CRLF and
LF). Strings merged per key per locale; a translation is only added where
Avyra has the English key. The tree before the merge is kept in the local ref
`refs/backup/pre-upstream-v1.10.2`.

## Taken

| Upstream change | Notes |
| --- | --- |
| Credentials: provider, addon and module credentials encrypted, settings and credentials excluded from device backup, WebStorage cleared on disconnect | `backup_rules.xml`, `data_extraction_rules.xml`. |
| Transactional account switching with recovery across process death; a removed account's cached listener data dropped | `AccountTransition`, `AccountTransitionJournal`. |
| Discord token capture bound to Discord origins, Spotify token bridge to Spotify origins | |
| MediaSession: only this app, system/trusted controllers, Android Auto and its companion may connect | Avyra's widget, tile, Auto and Bluetooth controls all pass. |
| Addons and modules: no cleartext sources, no credentials across cross-origin redirects, quoted JavaScript values, bounded QuickJS time and reads, module network sandbox, cancellation propagated | |
| WebDAV: DOCTYPE/XXE refused; stream probes and source transports kept off WebDAV credentials | |
| Downloads: pending jobs persisted and recovered through process death (WorkManager), storage exhaustion detected before and during a write, atomic destination names, collision-resistant offline package folders, orphaned packages and artwork reclaimed, off-main-thread decisions, duplicate-enqueue guard | Debug-only process-death test receiver and `tools/download-process-death-test.sh`. |
| Scrobbling: listens kept in an outbox until Last.fm / ListenBrainz accept them; JSON control characters escaped | |
| Listen Together: rejoin token in a Keystore-backed store and checked by the server, per-server HMAC pseudonyms, party state excluded from backup | Backend: rejoin auth, per-party heartbeat fan-out, proxy-appended `X-Forwarded-For` hop. |
| Playback: stable session facade across crossfade handoffs, standby queue reuse, stale standby tail dropped, repeat-all self-crossfade prevented, crossfade peaks capped, crossfade listener reattached after a version swap, version swaps deferred while a Cast speaker plays, empty-queue widget state, sleep timer through the session, native loop renderer closed on teardown, Automix waveform deferred until shown | |
| Bit-perfect / audio: honest telemetry (only measured status, Bluetooth never bit-exact, lossy codecs never lossless), lossless gate on the active route and codec (LDAC/LHDC/Samsung UHQ kept), dither on real precision loss, DSP peak limiting, DAC volume by serial, idle DAC release, failed-open retry window, short ISO packets, JNI null/bounds checks | `iso_packet_policy_test` CMake target. |
| Update download verified by GitHub's published SHA-256 and size, and the package name checked before install | Folded into Avyra's resumable PackageInstaller flow: the file is hashed once it is whole, because a resumed download only streams its tail. Avyra's asset rules kept (`AvyraTV-` skipped by the phone, ABI split, universal fallback). |
| Copy Log redacts signed URLs and credentials | |
| PaxSenix lyrics providers (Apple, Spotify and Musixmatch routes) removed | Removed upstream from every platform; the API-key row, strings and tests went with them. |
| "Hide lyrics" renamed "Hide Lyrics Preview"; Replay year, AutoMix artwork and Best Part strings translated | |

## Kept from Avyra

| Upstream change | Reason |
| --- | --- |
| Adopting an existing file in Music only when the saved-downloads record already points at it | Avyra adopts a same-named file only when its runtime matches the track (within 3 s), which already rules out a different recording, and still works after a reinstall has lost the record. |
| Upstream's in-service Android Auto browse tree | Avyra's `AutoLibrary` stays. Upstream's bounded resumption window was applied to Avyra's `onPlaybackResumption` instead, as `LastPlayed.resumeWindow` (25 behind, 50 ahead); Avyra's own saved-queue window stays at 200/2000. |
| Version in `build.gradle.kts` (1.10.1 / code 43) | Avyra's version lives in `version.properties`. |
| Removal of the direct Musixmatch lyrics source | Kept at the owner's request: `Musixmatch.kt`, its `LyricsSource` entry, default-order slot, settings search terms and `MusixmatchTest` stay. |

## Not taken

| Upstream change | Reason |
| --- | --- |
| Open-app presence counter changes | Avyra removed presence entirely. |
| Watch, desktop and web player changes | Not part of Avyra. |
| CI and README changes | Avyra's own. |

## Also fixed

- `verifyDevInstall` (and the new test script) named the dev package
  `com.dev.avyra`; it is `com.avyra.music.dev`.

## Verified

- `:app:assembleDevDebug` and `:tv:assembleDevDebug` succeed (native code included).
- `:app:testDevDebugUnitTest`: 1822 tests, 1804 pass, 1 skipped. The 17
  failures are all `LocaleStringsTest`, failing for every locale as before this port: 123
  English keys have no translation (upstream's too), Korean 52. They show in
  English at runtime.
- Party server: `go vet` and `go test ./...` pass.
- Not yet run on a device.

## Worth checking on a device

- Sign-in and account switching (credentials are migrated into encrypted
  storage on first launch).
- A Listen Together rejoin against the updated server — deploy the backend
  together with the app, since rejoin now needs the membership token.
- A download killed mid-way (`tools/download-process-death-test.sh` on the dev build).
- In-app update from a GitHub release (digest check).
