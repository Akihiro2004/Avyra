# Review of the linked BitChord update

Reviewed on 2026-10-30 (Asia/Jakarta).

## Decision

The useful Android changes in the requested branch are already present in this
working tree. No additional application-code port is needed from this branch.
Keep Avyra's current implementation, including its newer fixes and custom UI.

Requested source:
[`fix/linux-mpris-pause-1.8.1`](https://github.com/kushagrasinghx/BitChord/tree/fix/linux-mpris-pause-1.8.1),
pinned for this review to `522b92130ab61df0342bcc6c497c11e232e60a3e`.

The fetched `upstream/v1.8.1` revision is
`8cb7ef1ffc2325aadc6ef81f825147bfa62d448f`. Git's merge base is the requested
branch tip itself, and there are 43 commits between it and that newer revision.
The existing [v1.8.1 integration](UPSTREAM_V1_8_1_INTEGRATION.md) includes newer
Android changes such as `LocalFolder` and the later sign-out handling. Replacing
those files with the linked branch would undo changes already present.

The linked branch's final commit changes only `desktopApp`'s `DesktopMpris.kt`
and its tests. It publishes changes to Linux desktop media-control capabilities
so a desktop shell notices that a newly loaded track can be paused. Avyra builds
one Android `app` module, uses Media3 sessions and its own Android Auto browse
implementation, and has no Linux MPRIS service to patch.

## Comparison and preservation plan

1. Save the current uncommitted files and a binary tracked diff before editing.
2. Fetch and pin the requested branch, then establish its relationship to the
   version already integrated.
3. Map upstream Android, shared logic, and shared UI sources into Avyra's single
   module, accounting for package renames and Android platform implementations.
4. Compare the useful features with their current callers and tests. Preserve
   Avyra's implementation wherever it adds behavior or intentionally differs.
5. Port only an identified omission. None was found from this requested branch.
6. Validate the current app, test APK, production build, and party backend.

The review covered the UI → `MainViewModel` → Media3 controller →
`PlaybackService` → source resolver/cache → audio-output path, alongside
authentication, settings, downloads, lyrics, Spotify, casting, Replay, and the
Listen Together backend. Source comparison and passing tests do not establish
that every external service or physical audio route works on a device.

## Feature decisions

| Area in the linked branch | Current Avyra decision |
| --- | --- |
| Spotify library, playlist import, per-track matching | Already integrated; retain Avyra's account handling and YouTube-canonical track identity. |
| Chromecast and remote playback | Already integrated; retain Avyra's additional cast error handling and Android Auto behavior. |
| FFmpeg/DSD support and manifest downloads | Already integrated; retain Avyra JNI names, ABIs, and `Music/Avyra` exports. |
| Cached songs and cache controls | Already integrated; retain Avyra's recording-specific cache safeguards and read-ahead changes. |
| Lyrics cards, lrc.red, RTL and word synchronization | Already integrated; retain Avyra's player typography, lyric gestures, and additional boundary fixes. |
| Optional queue history | Already integrated; retain duplicate-row key protection and current queue controls. |
| Weekly Replay and daily statistics | Already integrated; retain Avyra's Replay presentation and sharing. |
| Artist/album pages, playlist ordering and multi-playlist actions | Already integrated/adapted; retain the current Library, navigation, layout, and controls. |
| Matcher and Automix corrections | Already integrated; retain Avyra's duration checks, canonical recording safeguards, and DSP chain. |
| Listen Together reconnect and backend fixes | Already integrated; retain Avyra's self-hosted server configuration and invite scheme. |
| Traditional Chinese | Already integrated; retain Avyra strings and existing translations. |
| Linux MPRIS pause fix | Desktop-only; no corresponding Android module. |
| Upstream onboarding and Library replacements | Keep Avyra's existing onboarding and Library. |
| Open-app presence counter | Keep the earlier decision to omit this heartbeat feature. |
| Hard-coded BitChord invite host, updater, branding and launcher icons | Keep Avyra's configured server, release channel, package identity, signing setup, and new brand assets. |

The two upstream presence sources are intentional exclusions. The older
`LocalMusicScreen` has been replaced by the newer integrated `LocalFolder`.
Upstream's standalone `JamInvite` helper is covered by Avyra's configurable
`JamInviteLink` flow; copying its fixed BitChord host would break Avyra routing.
Platform `expect`/`actual` files are flattened into Android implementations.

## Validation

- `testProdReleaseUnitTest assembleDevDebug assembleDevDebugAndroidTest --offline`:
  passed. 1,085 test cases, 1,084 passed, one skipped, zero failures/errors.
  The skipped live Genius test is explicitly opt-in.
- Backend `go test ./...`: passed.
- `assembleProdRelease --offline`: passed, including release resource
  optimization, vital lint, signing validation, and APK packaging.
- Existing local files: compared against the pre-review SHA-256 manifest;
  no content changes detected before adding this review document.
- Device checks: no ADB device/emulator connected. Instrumentation tests were
  compiled and packaged, not executed. Physical playback, Chromecast, Android
  Auto, account/provider access, USB audio, and live party sessions remain
  unverified in this review.

The snapshot is local under `.git/codex-snapshots/20261030-101716-upstream-review/`.
It contains the changed/untracked file archive, tracked binary patch, status,
and SHA-256 manifest. It is not part of the app or a published backup.

No upstream branch was merged, no existing app file was replaced, and nothing
was committed, pushed, deployed, or published as part of this review.
