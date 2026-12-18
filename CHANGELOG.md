# Changelog

This file records user-facing changes. Development details still live in the Git history.

## 1.1.18

Avyra now runs on Linux too. Plus a new sidebar and a player in the tray on Windows and Mac, lyrics that load much faster there, and cleaner romanized lyrics.

### New

- **Avyra for Linux.** The desktop app now comes for Linux as well, with everything Windows and Mac have: the new sidebar, lyrics, Listen Together and more. Pick the AppImage for most distros or the `.deb` for Ubuntu and Debian (see Downloads).

### New on Windows and Mac

- **A player in the tray.** Right-click Avyra's tray icon (menu bar icon on Mac) for a small player: artwork, play/pause, skip, shuffle, repeat, like, mute and the mini player.
- **Collection.** Artists, Albums and Songs are now one page: liked songs in rows, albums as covers, artists as circles. Each heading opens the full list.
- **Playlists you play most come first.** The sidebar shows your 7 most played playlists, with their covers; Show More opens the rest. Recent plays count more than old ones.

### Changed on Windows and Mac

- **Home comes first.** Search is now **Explore**, after Home, and New is now **New Releases**.
- **Neater sidebar.** Every icon is the same size and lines up, and your account sits a little lower.
- **Menus move.** Opening a part of the ⋯ menu (like Connect to a Device) now resizes the menu smoothly, and picking something shrinks it back into its button.
- **Quieter like and download buttons.** On the player bar they show their state in the icon alone, without a grey plate.

### Fixed

- **Lyrics load fast on Windows and Mac.** With romanization on, lyrics could sit on grey loading bars for a long time, because each line's romanization was blocked and retried one by one. Lines are now romanized several at a time, and a line already done is never asked for again.
- **The tray player opens cleanly.** Right-clicking the tray icon no longer makes the player flicker before it settles.
- **The equaliser works with AutoMix off.** Avyra Sound (equaliser and effects) only reached the music while AutoMix was on; now it always does.
- **No more boxes in romanized lyrics.** On the phone, romanized lines showed a small box at the start and end. They're gone, including on songs you romanized before.
- **Listen Together lines up.** On the full Listen Together page, People now sits level with Playing.
- **A calmer sync badge.** It shows whole milliseconds ("In sync · 34 ms") and no longer has a green dot when everything is in sync.
- **One Listen Together at a time.** Opening the full Listen Together page from the sidebar now closes the sidebar.

### Downloads

- **Windows:** `Avyra-Setup-1.1.18.exe`. Avyra 1.1.14 and later for Windows update themselves from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.18-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.18-mac-x64.dmg` (Intel). Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Linux:** `Avyra-1.1.18-linux-x86_64.AppImage` runs on most distros: make it executable (`chmod +x`) and open it. On Ubuntu or Debian, `Avyra-1.1.18-linux-amd64.deb` installs Avyra with a menu entry (`sudo apt install ./Avyra-1.1.18-linux-amd64.deb`). Linux doesn't update itself yet: download each new version from here.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.18-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.17

Karaoke is one tap on the phone now, and it stays on from song to song.

### Changed

- **Karaoke in the player, no setup.** Karaoke no longer has to be switched on in Settings first. The phone player's output pill has a third button, the same microphone as on Windows and Mac. Tap it to take the vocals out, and tap it again to bring them back.
- **Simpler Karaoke on the phone.** The vocals, drums, bass and instruments sliders are gone. Karaoke takes the vocals out and leaves everything else as recorded.
- **You can see what Karaoke is doing.** While it gets a song ready, a ring spins around the microphone and the line under the pill says so. When the vocals go, the button pops. If Karaoke can't work on a song or an output, the button shakes and the line says why.
- **Tapping the lyrics on a phone shows the controls.** On a phone, a tap anywhere on the lyrics brings the player controls back instead of jumping the song to that line. Use the seek bar to jump. In landscape, on TV and on Windows and Mac, tapping a line still jumps to it.
- **A cleaner phone player.** The lyrics are a little smaller. The playback buttons are smaller and sit in one row with the lyrics and queue buttons. The volume slider is gone from the portrait player.
- **Translation and romanization stay on.** Turning on lyrics translation or romanization keeps it on for the next songs, on the phone, Windows and Mac, until you turn it off.

### Fixed

- **Karaoke keeps going.** Karaoke used to switch itself off when the next song started. It now stays on and starts preparing the next song while the current one plays.
- **The song menu opens from its button.** The ⋯ menu in the player now grows out of the button you tapped.

### Downloads

- **Windows:** `Avyra-Setup-1.1.17.exe`. Avyra 1.1.14 and later for Windows update themselves from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.17-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.17-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.17-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.16

Karaoke works on more phones, and skipping around a song no longer brings the singer back.

### Changed

- **Karaoke on more phones.** Karaoke used to turn away any phone that couldn't run its stem model at nearly twice playback speed. Now it starts within a couple of seconds on any phone, with a lighter vocal model, then swaps in the full stem model wherever the phone can keep up. Only phones with very little memory are left out.
- **Karaoke fits itself to your device.** The first time Karaoke runs, it times the full model once and remembers the result. A fast phone or computer goes straight to the full model. A mid-range one starts on the lighter model and switches as the full one catches up. One too slow for the full model stays on the lighter one, without running hot for nothing.
- **A song you sing again starts clean.** The parts the full model works out are kept on the phone (a few songs' worth), so the next play of the same song uses them right away.

### Fixed

- **Skipping around keeps the vocals out.** Tapping a lyric or dragging to another moment played the original song, singer and all, for a few seconds while Karaoke caught up. Karaoke now covers the whole song early on and keeps what it has done, so a jump forward or back stays cut. On Windows and Mac this uses a second, lighter model alongside the full one.

### Downloads

- **Windows:** `Avyra-Setup-1.1.16.exe`. Avyra 1.1.14 and later for Windows update themselves from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.16-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.16-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.16-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.15

Karaoke works on phones now, and takes the vocals out much more cleanly.

### Fixed

- **Karaoke on phones.** Turning Karaoke on said "Karaoke couldn’t read this song" for every song: the app shipped without part of what the vocal model needs to run. It runs now. The first time, Karaoke downloads its model (about 27 MB) once.

### Changed

- **Cleaner karaoke on Windows and Mac.** Karaoke on the computer now uses the same stem model as the phone, which takes far more of the singer out than the old one. On a computer too slow for it to keep up, Avyra notices within a few seconds and switches to the old, lighter model for good, so the song never stutters.
- **The vocal starts fully out.** Karaoke used to leave 20% of the original vocal in. It now starts at 0%; drag the vocal slider up for a guide voice. If you already moved the slider, your setting stays.
- **Karaoke for any song with lyrics.** On Windows and Mac the mic appeared only for lyrics timed word by word. It now appears for any song with lyrics, timed or not, as on the phone.

### Downloads

- **Windows:** `Avyra-Setup-1.1.15.exe`. Avyra 1.1.14 for Windows updates itself from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.15-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.15-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.15-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.14

A smoother update on Windows, and a tidier player bar.

### Changed

- **Devices is in the ⋯ menu.** The phone button left the player bar: open ⋯ in the player and choose **Devices** to play on a paired phone or pair a new one. It shows up once Connect to Phone is on, and says which phone is playing.

### Fixed

- **Updating on Windows no longer looks stuck.** After you press Update, Avyra closes and installs the new version in the background, then opens again by itself after about 20 seconds. A notification now says so. Opening Avyra during those seconds used to show the old version asking to update again; now it says the update is still installing and steps aside.

### Downloads

- **Windows:** `Avyra-Setup-1.1.14.exe`. Avyra 1.1.13 for Windows updates itself from Settings → Updates: press Update once and give it about 20 seconds to reopen.
- **Mac:** `Avyra-Setup-1.1.14-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.14-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.14-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.13

Your phone and computer work together now. Also new: karaoke, Bit-Perfect audio on Windows, and more lyrics sources.

### Added

- **Avyra Connect.** Pair your phone with Avyra on your computer when both are on the same Wi-Fi: on the computer, open Settings → Connect to Phone and choose **Pair**, then check that the code matches and accept it on the phone. Once paired, either one can control what's playing, and the computer can use lyrics your phone already found. Everything between the two is encrypted, and nothing goes through a server.
- **Karaoke.** Turn the singer down and sing along, on the phone and the computer. The first time, Avyra downloads its vocal model (about 27 MB).
- **Bit-Perfect audio (Windows).** Send music straight to your DAC or audio interface, untouched, using WASAPI Exclusive mode. Turn it on in Settings → Playback.
- **New lyrics sources:**
  - **PaxSenix:** Apple Music's word-by-word timing, with no account or key needed. On the phone and the computer.
  - **PaxSenix: Musixmatch:** Musixmatch's timing, using your own PaxSenix API key. On the phone and the computer: add the key in Lyrics Sources.
  - **PaxSenix: Spotify:** Spotify's lyrics, using your own PaxSenix API key. Phone only.
- **Phone:**
  - **Choose what Home shows.** Hide or show each row on Home.
  - **Suggestions for your own playlists**, even ones YouTube has nothing to suggest for.
  - **Scrobble to your own Resonance server.**
  - **A proxy for Avyra's traffic**, HTTP or SOCKS.
  - **Swedish and Persian.**
- **Android Auto.** A rebuilt library with Quick picks, Liked, Recent and Library tabs, plus Listen Together controls in the car.
- **Desktop:** sort and search an album's songs, and share an artist.

### Changed

- **Phone:** a redesigned queue.
- **Desktop:** Connect to Phone and Bit-Perfect are listed in Settings, and Settings search finds them.

### Fixed

- **Mac:**
  - Signing in with Google no longer gets stuck at the passkey step. Avyra now asks for your password or phone instead.
  - The full-screen player's close button sits next to the window buttons, and the duplicate full-screen button is gone.
- **Phone:** **Pronounce** works again for Chinese, Japanese and Korean lyrics longer than one line.
- **Discord:** the buttons on your profile show the right labels again.

### Downloads

- **Windows:** `Avyra-Setup-1.1.13.exe`. Avyra 1.1.12 for Windows updates itself from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.13-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.13-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.13-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.12

Avyra for Mac, and Listen Together from any song, album or playlist.

### Added

- **Avyra for Mac.** A DMG for Apple silicon and one for Intel Macs, with the Mac's own window buttons, menu bar (Cmd+C, Cmd+Q, Cmd+W and the rest) and a menu bar icon that follows light and dark mode. It checks for updates like the Windows app: **Install** opens the new version, then drag Avyra to Applications and choose Replace.
- **Start Listen Together** from any song, album or playlist: in the right-click menu and ⋯ on the desktop, and from a long-press or ⋯ on the phone. It plays what you picked and opens the party.
- In a party, menus speak party: **Play for everyone**, **Shuffle for everyone**, **Play next in party** and **Add to party queue**. Anything the host hasn't allowed is greyed out and says so.

### Changed

- Desktop: the Listen Together button moved from the player bar into the player's ⋯ menu. While you're in a party, a green badge with the number of listeners shows on ⋯ and on the menu item.
- Every language now has all of Avyra's text translated.

### Fixed

- Desktop: switches turn on and off with a click or a tap again; dragging still works.
- Windows: the Listen Together side panel no longer sits under the window's minimise, maximise and close buttons.

### Downloads

- **Windows:** `Avyra-Setup-1.1.12.exe`. Avyra 1.1.11 for Windows updates itself from Settings → Updates.
- **Mac:** `Avyra-Setup-1.1.12-mac-arm64.dmg` (Apple silicon) or `Avyra-Setup-1.1.12-mac-x64.dmg` (Intel). They're added to the release a few minutes after it's published. Avyra isn't signed with an Apple Developer ID yet, so the first time you open it, macOS stops it: go to System Settings → Privacy & Security, choose **Open Anyway**, then open Avyra again.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.12-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.11

Listen together, rebuilt: easy to reach, simpler to read, and the host decides what each person can do.

### Added

- Choose what guests can do. **Listen** (only the host changes the music), **Add songs** (guests add to the queue), **DJ** (everyone can play, skip and pick what's next), or **Custom**: play and pause, skip, add songs, edit the queue, and play something new (a song, album or playlist) each switch on or off.
- Give one person their own access. Tap ⋯ beside their name: same as everyone, Listen, Add songs, DJ or a custom set, just for them. Make someone else the host, or remove them, from the same menu.
- **Lock party** stops new people joining; anyone already in can still rejoin.
- **End for everyone** closes the party for the whole room, not just you.
- Every queued song shows who added it (or AutoPlay), and Now Playing shows who started the song.
- Guests see **What you can do**, and pressing something the host hasn't allowed says so instead of silently snapping back.
- Desktop: a **Listen together** button in the player bar (or press **J**) opens the party beside the music, with the code, what's playing, who's here and recent activity. **Start Listen Together** / **Open Listen Together** is in the player's ⋯ and right-click menus too, and the full page is under **Listen together** in the sidebar.
- Pick what guests can do when you start a party, on the phone and the desktop.

### Changed

- Listen together, redesigned on the phone and the desktop: the code to share up top, then what's playing and up next, the people in the party with what each can do, then the host's settings (guest access, AutoPlay, lock, party size).

### Fixed

- Desktop: joining or starting a party no longer sits on "Reconnecting…". The party server has to be updated for this (the desktop app signs in to the live connection in a way older servers refused); if it still happens, the app now says the server needs updating instead of retrying forever.

### Downloads

- **Windows:** `Avyra-Setup-1.1.11.exe`. Avyra 1.1.10 for Windows updates itself from Settings → Updates.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.11-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.10

Pick several songs at once, on the phone and the desktop app.

### Added

- Select several songs and act on them together.
  - Desktop: click a song to select it, Ctrl-click to add or drop one, Shift-click to take a run, Ctrl+A for the whole list, Esc to let go. Right-click the selection for Play, Shuffle, Play next, Add to queue, Add to playlist, Like all, Remove from this playlist and Download. A bar above the player shows how many are picked, with the common actions.
  - Phone: on an album or playlist, hold a song and tap **Select**. Tap songs to add or drop them, or hold one and drag to sweep a run. The bar at the top plays them next, queues, adds to a playlist, likes, downloads, or removes them from your playlist. Back lets go.
- Removing or adding many songs to a playlist goes in a few requests instead of one per song.
- Desktop: make your own playlists. **New Playlist** is the + next to Playlists in the sidebar, the button on All Playlists, and the first choice under **Add to playlist**. Save it to YouTube Music (YouTube songs only, on every device) or to this computer, where a playlist can mix YouTube songs with your Local Music files. Playlists on this computer sit in the same list as YouTube Music's, open like them, and can be renamed or deleted; adding to them never contacts YouTube.
- Desktop: make albums from your Local Music files. **New Album** on Local Music → Albums, or select songs and right-click → **New Album from These Songs…**. Give it a name, artist, year and cover, and pick the songs in order. Albums are kept in Avyra; your files aren't changed.

### Fixed

- Desktop: choosing Mini Player from the tray while Avyra was minimised no longer brings the window back at the wrong size, with the full app cut off inside the mini player (or the other way round).
- Desktop: the time in the Lyrics Editor no longer shifts the speed buttons beside it as it ticks.
- Desktop: the strip across the top of the window that drags it no longer blocks what's under it. The search box, buttons and the update card can be clicked all the way to their top edge; only the empty space around them drags the window.

### Downloads

- **Windows:** `Avyra-Setup-1.1.10.exe`. Avyra 1.1.9 for Windows updates itself from Settings → Updates.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.10-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.9

A full Lyrics Editor and a professional parametric equaliser for the desktop app, and updates that only reach the devices they're for.

### Added

- Lyrics Editor on desktop, for songs the Earlier/Later sync can't fix. Open it with **Advanced** in the Sync control, or **Edit Lyrics…** in the lyrics provider menu. It takes the whole window and starts from the lyrics you're seeing, with your sync offset already applied.
  - Lines: tap Space as each line starts. Backspace takes the last tap back, Alt+←/→ nudges a line by 50 ms (add Shift to move it and every line after it), and Enter plays from the selected line.
  - Words: tap Space as each word starts, and Shift+Space where the singing stops. This saves word-by-word lyrics in enhanced LRC.
  - Text: edit the LRC directly, or paste plain lyrics to sync them.
  - Translation lines in the ESLyric style (a second line on the same timestamp) move with the line above them. Press T to make a line one.
  - Play at 0.5×, 0.75× or 1× speed, and set a tap delay to make up for your reaction time. Undo and redo work.
  - Save makes the lyrics this song's imported lyrics. Export .lrc saves a file; for Local Music it suggests `song.lrc` next to the song, where foobar2000 looks.
  - Opens LRC, enhanced LRC, SRT, TTML, QRC/YRC and plain text.
- `.srt` caption files can be imported as lyrics.
- Pro parametric equaliser in Sound settings, in place of the 10-band graphic one. Your old settings and profiles carry over.
  - Up to 24 bands: bell, low/high shelf, low/high cut (6–48 dB/oct), notch and band-pass. Drag them on the graph, scroll to change width, or type exact values.
  - Each band can work on both channels, left, right, mid or side, and can be dynamic: it moves only when that range gets loud, for de-essing or taming boomy bass.
  - Analog-matched filters keep high bands the right shape up to 20 kHz. Classic Digital is still there if you prefer it.
  - Solo a band to hear what it touches, compare two settings with A/B, bypass, and let Auto preamp stop the boost from clipping. Live in/out meters and a before/after spectrum.
  - Import and export Equalizer APO / AutoEQ `ParametricEQ.txt`, so headphone corrections from AutoEQ work as they are. Save your own presets.

### Changed

- Update notices only appear on the devices a release is for. The phone, TV and desktop apps each offer a new version only once that release carries their own installer, so a desktop-only release no longer tells phones to update, and adding the phone APK to a release later offers it then.
- The phone and TV look for updates each time you open Avyra or come back to it, not only at a cold start. The desktop app looks at launch and then every hour. Check for Updates always looks right away.

### Fixed

- Phone: opening Integrations from your profile slides in like any deeper page, instead of sliding back out. Spotify and Discord, opened from Integrations, now slide in too.

### Downloads

- **Windows:** `Avyra-Setup-1.1.9.exe`. Avyra 1.1.8 for Windows updates itself from Settings → Updates.
- **Phone:** `app-prod-release.apk`.
- **Android TV:** `AvyraTV-1.1.9-universal.apk`, or the build for your TV's processor.

Every file's SHA-256 is in `SHA256SUMS.txt`.

## 1.1.8

Right-click menus, a mini player and a tray icon for the desktop app, and lyrics from your own files everywhere.

### Added

- Right-click menus across the desktop app:
  - Songs (lists, shelves, search, Up Next): Play, then everything in the song's ⋯ menu.
  - Albums, playlists (in the sidebar too) and artists: Play, Shuffle, Play next, Add to queue, Download all, Open, Copy link.
  - The player bar and the full-screen player: Play/Pause, Previous and Next above the song's menu.
  - Text fields and selected text keep the usual Cut, Copy and Paste.
- Mini player on desktop: a small window with the artwork, the song, Previous/Play/Next and a progress line. Pin it to float above other apps, and turn on lyrics to see the line being sung. Open it from the button beside Minimize or from the tray.
- Tray icon on desktop. Left-click opens Avyra. Right-click controls playback without opening the window: the song, Play/Pause, Previous, Next, Shuffle, Repeat, Volume, Mini Player, Check for Updates and Quit. Hover it to see what's playing.
- A small card when Avyra opens and a new version is out, with Update and Later.
- Lyrics from your own files, on the phone, TV and desktop. Avyra reads the lyrics saved inside a song's tags, the same ones foobar2000 shows:
  - MP3: `TXXX:LYRICS`, `SYLT` and `USLT`.
  - FLAC, Ogg and Opus: `LYRICS`, `UNSYNCEDLYRICS` and `SYNCEDLYRICS`.
  - M4A: `©lyr`.
  - A `song.lrc` or `song.txt` saved next to `song.mp3`.
  Timed lyrics are used straight away. Untimed words show until a lyrics provider finds timed ones.
- Import lyrics for any song, streamed or local, from an `.lrc` or `.txt` file. Imported lyrics replace every provider until you remove them.
  - Desktop: in the lyrics provider menu.
  - Phone: in the player's ⋯ menu, as Import lyrics and Remove imported lyrics.
- Sync each song's lyrics on its own: push them earlier or later when a provider is a little off.
  - Desktop: the Sync button next to the lyrics provider picker. Steps are 0.1 s, or 0.5 s with Shift, and the arrow keys work.
  - Phone: the Lyrics offset sheet now has This song and All songs. TV uses the same settings.
- LRC files' `[offset:]` tag is honoured.

### Changed

- Desktop: the window works at any size. The player bar drops controls as it narrows instead of overlapping, and Lyrics and Up Next float above it in small windows.
- Phone: Account & integrations moved into your profile page, as Integrations, with its own icon.

## 1.1.7

Avyra Desktop (Windows) arrives, from the same releases as the phone.

### Added

- Avyra for Windows (`web/`), built on BitChord's desktop app and installed with `Avyra-Setup-<version>.exe`. It updates itself from GitHub releases after checking each installer's SHA-256.
- Sound: equaliser, Sound Profiles, and the Clarity, Bass, Ambience, Surround and Dynamic Boost effects, with a live spectrum. The numbers match the phone.
- Player shortcuts beside ⋯ in the player bar and the full-screen player. Set them in Settings → Playback.
- Download all beside Play on playlists and albums: saves every song not yet downloaded, one after another, with a progress ring. Press it again to stop.
- Downloads are kept per song, play offline, and appear under Library → Downloads. Each song's ⋯ menu has Remove download.
- Song cache: songs you play are kept on disk, up to a limit you choose, so replays start at once and work offline. Settings → Storage shows the song cache and image cache, each with a Clear button.
- Local Music: your own files from folders you choose, with tags and cover art, shown by song, album and artist, with search.
- Settings → Updates: check for a new version, watch it download, and restart to install, all inside the app. It uses the same GitHub releases as the phone, and a toast offers Restart when an update is ready.
- Page titles stay at the top and fade softly as you scroll. On albums, playlists and artists, a compact bar keeps the back button and shows the title once it scrolls away.

### Fixed

- Avyra Desktop opening to a black window, then showing "Failed to get 'music' path" on quitting, on PCs where Windows can't find the Music folder. It now keeps its files in Documents (or its own data folder) instead.

### Changed

- The accent colour is now Avyra's maroon, in place of blue. Wide buttons and chips have rounded ends in place of ovals.

## 1.1.6

### Added

- Player shortcuts: choose up to two buttons to sit beside ⋯ in the player, from Like, Download, Add to playlist, Start radio, Share and Sleep timer. Set them in Settings → Player shortcuts. The default is Like alone, as before.

## 1.1.5

### Changed

- Everything useful from BitChord 1.10.2, a security and reliability release: sign-in tokens and addon credentials are stored encrypted and left out of device backups, account switching recovers if the app is killed halfway, downloads survive the app being closed and stop cleanly when storage runs out, scrobbles are kept until Last.fm or ListenBrainz accepts them, Listen Together rejoins are verified, and in-app updates are checked against the release's checksum before installing.
- Steadier playback around crossfades, Android Auto resume and USB DACs, and more honest bit-perfect status in the audio pipeline view.
- "Hide lyrics" is now "Hide Lyrics Preview".
- Top Picks and Find Your Mood cards open a page listing their songs instead of starting playback straight away.
- The Switch account popup is gone. The avatar opens Settings, which starts with your profile card; tapping it opens an Accounts page to switch channels, add an account or sign out of one (with a confirmation).

### Removed

- PaxSenix lyrics sources, as upstream did. Musixmatch stays.

## 1.1.4

### Added

- Avyra TV: a separate Android TV / Google TV app (ported from BitChord's TV interface), with on-screen play, pause and skip controls.
- Sound: a 10-band equaliser with a live spectrum graph and draggable bands, one-tap Sound Profiles, and five effects: Clarity, Bass, Ambience, Surround strength and Dynamic Boost.

### Changed

- Server, addon, token and sign-in popups are now full pages; alerts, menus and Software Update animate in and out.

## 1.1.3

### Added

- Everything useful from BitChord 1.9.2, on top of Avyra's own changes: bit-perfect output to USB DACs, music videos, podcasts and a radio page, queue multi-select with swipe and undo, Song Info, Top Picks, offline playlists and folders, "Open with" for audio files, a Quick Settings tile, a longer sleep timer with fade-out, Korean, and many lyrics, matching and download fixes.
- Settings are now organised into category pages, keeping Avyra's About section and update check.

### Changed

- Liquid Glass is the default look on Android 12 and later. Settings > Appearance switches back to the classic design.
- AutoMix uses BitChord's newer beat-detection model, still bundled with the app.

## 1.1.2 - 2026-10-30

### Changed

- Refined the Avyra logo and launcher icons while preserving the original color palette.
- Added matching solid-white, monochrome, and icon-with-title brand assets.

## 1.1.1 - 2026-10-14

### Added

- Everything worth having from BitChord 1.8.1, on top of Avyra's own changes. The Wear OS app, the TV app and BitChord's alternate icons were left out.
- Android Auto opens on the last song. Get in the car and the media card already shows the track you were on, with its artwork and position, paused and ready; one press of play carries on from the same second and the rest of the queue follows. Before, the queue was there but the car was told nothing was playing, so it showed an empty screen until something was picked by hand.
- Chromecast. Cast to a Chromecast, a Google TV or a Google speaker from the audio output sheet; the phone keeps the queue and the controls.
- Spotify. Sign in under Accounts to see your Spotify playlists and Liked Songs in Library, each row matched to YouTube Music as it plays, and import a whole Spotify playlist into YouTube Music with one tap (past Spotify's 100-track limit).
- More of your own files play: ALAC, Dolby (AC-4, E-AC-3, AC-3), TrueHD and DTS through a built-in FFmpeg decoder, and DSD (DSF and DFF, including DST-compressed SACD rips). Local albums now keep their track order.
- Downloads and Local Music are redesigned, with albums and artists grouped and a cover drawn for anything that has none.
- A Cached songs folder (Settings → Storage) lists what the song cache is holding, and the cache can be set to unlimited.
- Share lyrics: pick lines and share them as a card. lrc.red is a new lyrics source, and right-to-left lyrics align and sweep correctly.
- Album and playlist pages have a new header with Play, Shuffle and Add to Library, and artist pages lead with the latest release. Every artist name in the player opens that artist.
- Long-press a song, album or playlist for a lifted context menu.
- Reorder songs in your own playlists, add a song to several playlists at once, and see each playlist's length.
- Optional queue history ("Previously played") above the queue.
- Replay has a This week view.
- Search your addons directly, and addons can now limit downloads or ask for a lossless output before they are used.
- Options to hide the status bar in the player and to skip loudness normalisation on the phone speaker.
- Traditional Chinese.

### Changed

- Searches are anonymous by default, and only a search you actually submit is added to your YouTube Music history.
- Songs an addon served are dropped from the cache once they are played past, so large lossless files no longer crowd out the YouTube and JioSaavn copies that start playback instantly.

### Fixed

- Matching finds the right recording more often for non-Latin titles, romanised Japanese and album-only version markers.
- A short gap between songs with Automix, a Chromecast crash, the equalizer on some phones, Discord presence, and signing out leaving Spotify and Discord connected.

## 1.1.0 - 2026-09-30

### Added

- Everything from BitChord 1.7.1: the new player, multiple YouTube accounts, the reworked equalizer (your old 10-band curve carries over), the faster stream resolver, the liquid-glass look option and Replay.
- The app picks up where you left off. The last song, the whole queue and the position are saved, so after closing the app (or the phone killing it) the mini player shows the song and one tap on play carries on from the same second. Shuffle order is kept too.
- Listen Together is back: start a party, share the link or QR code, and up to five people hear the same thing in sync and can add to the queue. Works out of the box; you can also point it at your own party server (see backend/README.md).

### Fixed

- Switching a song to its music-only version no longer leaves it paused after the switch.

## 1.0.8 - 2026-09-06

### Added

- Updates install inside the app again. 1.0.6 removed this as a precaution and sent you to the releases page in a browser instead; the round trip turned out to cost more than the precaution was worth. The download runs in the app with a progress bar and resumes itself if the connection drops partway through, and the finished file is handed to Android's own installer — which still asks you to confirm, and still honours the per-app "install unknown apps" switch. Neither of those can be skipped by the app, which is the point. 1.0.6 and 1.0.7 have no installer, so this build has to be fetched from the browser once.

## 1.0.7 - 2026-09-06

### Fixed

- Swiping right on the player to go back a song did nothing once you were more than ten seconds into a track. The gesture shared its action with the back button beside it, and back deliberately restarts the current song rather than stepping when you are that far in — right for a button you press to hear the intro again, wrong for a swipe, whose whole vocabulary is that left is the next song and right is the previous one. Swiping back now always steps to the previous track, and the back button keeps restarting as it did.

## 1.0.5 - 2026-08-31

### Fixed

- Songs played the wrong recording. JioSaavn shipped ranked above YouTube, which meant every track you tapped was offered to it first and whatever it returned was played instead — and a match is made on title, artist and runtime alone, which a cover, a re-recording or an unrelated song of the same name all satisfy. The row went on showing the right title, artist, artwork, runtime and lyrics while the audio was somebody else's. JioSaavn is now tried only when YouTube cannot serve a track, so nothing stands in for the track you chose. Sources you add yourself are unaffected and still take priority.

- A song that plays a different recording than the one on its row is now caught while it is playing, whatever caused it. The row states how long the track runs and the player knows how long what it is playing runs; two recordings of one song are almost never the same length, so when those disagree the audio is not what was asked for. The saved copy is thrown away and the track is fetched again from the top. Once per track, so a row whose own stated length is simply wrong cannot put it in a loop.

### Changed

- Settings now slides in from the edge and back out the way it came, instead of fading. A fade has no direction, so opening Settings and closing it looked the same; the page underneath now shifts and dims as the new one covers it, and returns as it uncovers. The screens inside Settings push the same way.
- Closing the app from the recent apps list now stops playback. It always could, but the switch for it was off by default and easy never to find; it is on by default now and still in Settings for anyone who wants music to carry on. Playback in a car is unaffected — a swipe on the phone is ignored while anything in a car is listening, and the queue is saved before stopping so the car picks up where it left off.

### Fixed

- Some downloaded songs played a different recording — the right title, artist and album on the row, someone else's audio every time. A download is saved as `Artist - Title`, and a file already in Music under that name was taken to be the same track, so a remaster, a live take, or the same song from another album quietly adopted the first one's audio and recorded itself against it. A file is now only reused when its length agrees with the track's as well, and a name already taken by a different recording is left alone rather than written over.
- A streamed track could play a different recording than the one on the row, on and off rather than every time. Audio is cached per track, and the entry it goes in was chosen from whether the settings ranked another source above YouTube — a fact about the settings, not about the track. A play that ended up on YouTube after all wrote its audio into the entry holding a substituted copy, so the next play of either got whichever had been written last.
- Downloads already recorded against the wrong file are checked once on this update and forgotten, so the affected songs play correctly again after being downloaded a second time.

## 1.0.4 - 2026-08-31

### Added

- Android Auto. Avyra now appears in the car and is browsed there directly: Downloads first, so it works with no signal, then Recent, and — when signed in — Library and Quick picks. Tapping a song plays the list it came from rather than that song alone, voice search reaches downloads before the network, and the steering-wheel play button resumes the last queue even when the app was never opened on the phone.

## 1.0.3 - 2026-08-31

### Changed

- Redesigned the update screen. It was built as a system alert — the narrow, two-button kind meant for a single sentence — and was being asked to show a whole release changelog, so the notes came out cramped and their headings were set larger than the screen's own title. It is now a full-screen page in the shape of iOS Software Update: the version and its state at the top, the release notes in a panel sized to be read, and the actions along the bottom.
- A download now shows its percentage as well as its progress bar.

## 1.0.2 - 2026-08-31

### Fixed

- In-app updates failed partway through the download, usually reporting "software caused connection abort". The download ran on the screen that started it, so anything that rebuilt that screen — leaving the app during a download long enough for Android to reclaim the activity, or a rotation — cancelled the transfer and closed the connection out from under it.
- Asking for an update from Settings started one download and opened a dialog offering a second; taking the dialog up on it deleted the first download's half-finished file while it was still being written.
- An interrupted update download now resumes from where it stopped and retries a few times, rather than failing outright. A hundred-megabyte download over mobile data rarely survives being restarted from zero on every dropped connection.
- An update whose download ended early is now reported as a failed download instead of being handed to the installer as a corrupt package.

## 1.0.1 - 2026-08-31

### Fixed

- Some songs played a completely different recording than the one on the row, every time. A track offered to a higher-ranked source was matched on title and artist alone, so another recording of the same song under the same name could be served in its place — and once its audio was cached, every later play repeated it. A replacement now has to agree on runtime as well, and a row that carries no runtime is left with the source it came from.
- The equalizer's fader handle and its fill were invisible as soon as a band left the centre.
- Moving one equalizer band silently reset the other nine, so a curve could never be built up across several bands.
- Equalizer presets took back exactly as much level as they added, which made every one of them a net cut — "Bass" left the bass where it was and turned everything else down. Presets now keep half their boost.

### Changed

- Redesigned the settings screen: grouped panels with coloured icon tiles, quieter section headings, and rows aligned to a single text column.
- Finished the active Avyra package, source namespace, native library, resources, and internal identity migration.
- Added compatibility readers for settings, source configuration, account storage, backups, embedded lyrics, and downloads made by earlier builds.
- Reworked the public README and added contribution, security, support, conduct, trademark, and third-party documentation.
- Added Android CI, issue forms, pull request guidance, and dependency update configuration.

### Removed

- Removed a stale maintainer funding link.
- Removed an unused hidden screenshot left from the old project identity.

## 1.0.0 - 2026-08-30

- First Avyra release.
- Introduced the independent `com.avyra.music` application ID and Avyra release signing identity.
- Added the Avyra visual system and the initial public release build.
