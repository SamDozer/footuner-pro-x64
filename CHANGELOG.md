# Changelog

All notable changes to **FooTuner Pro x64** are documented here.

## [v3.7.1] - 2026-12-31

- Automatic upgrades preserve path case, channel queries, ports and ambiguous station numbers. Unmarked numeric suffixes such as kexp64 and kexp160 no longer qualify automatically. Keep the preferred URL with the station lock.
- Added manual high-quality checks, lower-bitrate directory sorting, per-station reconnect settings and local playback diagnostics. Repeated identical timestamps no longer postpone stall recovery.
- History caches filter results, supports keyboard shortcuts and tooltips, and can undo the last successful clear within the session. Failed clears leave the list visible.
- Setup restores previously changed theme and layout files on copy errors. JSON saves with Windows filesystem support retain two rolling recovery copies.

- History adds a Spotify button for recognized songs, including previous sessions. Exact provider track links are kept when available, otherwise the button searches.
- Setup tracks newly installed files on upgrades and checks hashes for newly installed plugin binaries during repair.
- Interrupted batch scans resume unfinished stations. Stream upgrades compare both directory responses within the existing timeout.
- Failed saves no longer promote stale temporary files. Presets revert on failed sync and a failed stream restoration rolls back its playlist change.

## [v3.7.0] - 2026-12-31 (released together with v3.7.1)

- Setup needs only Columns UI and JSplitter in addition to foobar2000 x64. Existing plugins are left installed.
- Prefer a dedicated portable copy, with explicit repair for existing installations. Station directory plugin is opt-in.
- Added a single-file online setup build, optional Authenticode signing, and per-user uninstall for newly created portable copies.

## [v3.6.2] - 2026-12-28

FooTuner uses much less memory, and a station that goes silent is connected again.

### Added
- **A station that goes silent is connected again.** Sometimes a stream freezes without ending, and FooTuner used to stay silent. After 15 seconds without sound it now reconnects, up to 3 times, then offers `RETRY`. "Reconnect interrupted live radio" in the receiver menu turns this off.
- QuickPresets work with the keyboard: arrows, Page Up / Page Down, Home / End and Enter.
- Station names that are cut off are shown in full when you point at them.

### Changed
- **Memory stays low.** Every redraw used to leave a full-size picture of each panel behind until the script engine cleaned up. In a test with 150 redraws in a row, FooTuner now stays at 71 MB instead of growing to 911 MB.
- **SCAN keeps to the stations you searched for.** When your search matches a station name or genre, only those stations are scanned. A search for a song still covers the whole list, and so does "Scan all eligible stations" in the right-click menu.
- **Much less work with big station lists.** Matching 100 presets to 10,000 stations took 4.3 seconds and now takes about 2 ms (measured outside foobar2000). Naming one stream no longer reads both radio playlists again.

### Fixed
- A new search starts at the top of the list instead of where you had scrolled to.
- QuickPresets keep the same presets in view when you resize the window.
- Switching quickly between stations that are not in the playlist yet no longer opens the same stream many times at once.
- If a station's playlist file can't be written, FooTuner plays the station's address directly instead of an outdated file.

## [v3.6.1] - 2026-12-28

New stations start at once, and presets, clicks and saves are safer.

### Changed
- **A new station starts at once.** The search for a better stream now runs while the station plays, and the better stream is used the next time you start it. In v3.6.0 the search could hold up the start by up to 3 seconds.
- `☰` has a new **Station Directories** menu, so RadioBrowser, TuneIn, Live365 and Icecast stay within reach when the window is too narrow for their buttons.
- The header says `BUFFERING` until there is sound. Before, it could say `ON AIR` while the station was still connecting.

### Fixed
- **Pinning a station no longer replaces your first preset** when all 100 are in use. FooTuner tells you to clear one first.
- **A click plays the station you pressed**, even if a scan result moves the list before you let go of the button. The history list had the same problem.
- **Failed saves are reported.** If stations or presets can't be written to disk, FooTuner says so instead of "Added".
- **Stations whose addresses differ only in upper and lower case** (`/ROCK` and `/rock`) are no longer mixed up.
- In narrow windows, some presets could not be reached with the ◀ ▶ buttons.
- Presets follow their station when it moves to a better stream or back.
- Changes to local music files no longer make FooTuner check every station in the radio playlists.

## [v3.6.0] - 2026-12-25

New stations use the best stream FooTuner can find, missing artist names are looked up, and the menu bar matches your theme.

### Added
- **Better stream when you add a station.** For stations added from Radio Browser or Icecast, FooTuner looks for a clearly better stream of the same station from the same broadcaster, and saves that one. If it isn't sure, it keeps the one you picked. If the better stream stops working, it goes back to the one you picked. Saved stations, pasted links, imports and station packs are not changed.

### Changed
- **The File / Edit / View menu bar now matches your theme.** The lists that open are still foobar2000's own menus, and Alt still opens the menu from the keyboard. To get it in an existing install, run Setup again or pick a layout from **☰ > Layout**. Both load the new layout file, which resets panels you moved or resized.
- The smallest text is slightly bigger.
- Stations without a logo get warm tile colours in Warm Tube.

### Fixed
- **The playlist shows station names instead of file names** such as `fipmetal-hifi.aac`. This needs the new layout too. If two stations share the same file name, the file name stays.
- **Songs sent without an artist no longer show the station name instead.** FooTuner looks the artist up from the song title and album (iTunes, then Deezer). If it finds none, the artist stays blank, in the history too.
- **Radio Browser server list.** Two of the three servers no longer exist. They are replaced with working ones.
- The menu item "Scrobbling & Song ID" was missing its "&".

## [v3.5.0] - 2026-12-24

Stations that get stuck now retry on their own, and the tabs match your theme.

### Added
- **Stuck stations try again without a click.** After 5 seconds without a connection, FooTuner reconnects to the same address. If that also fails and Radio Browser lists another address from the same broadcaster, it plays that one under the station's own name and logo. Your saved stations are not changed. The receiver shows `Connecting 3 s`, `Trying again` or `Trying backup`. To turn this off, untick "Reconnect interrupted live radio" in the receiver menu.
- **Tabs in the FooTuner theme.** LYRICS, ARTIST, HISTORY and CONSOLE, and the left-hand tabs in Lyrics Focus and Recordings View, now use the Classic Slate or Warm Tube colours. Each tab bar reopens on the tab you used last, and Left / Right switch tabs after you click one. To get the new tabs in an existing install, run Setup again or pick a layout from **☰ > Layout**. Both load the new layout file, which resets panels you moved or resized (issue #3).

### Fixed
- The main menu's title is no longer hidden when the LYRICS tab is open.
- **Stop** now also cancels a station that is still connecting when nothing else is playing.

## [v3.4.0] - 2026-12-22

Faster drawing, safer station and preset files, better handling of dead stations, and the two optional layouts from **PR #14**.

### Performance
- **Panels no longer redraw everything on each mouse move.** The receiver, header, presets, station list and broadcast log keep a finished picture and draw only the hovered part on top. Average time per redraw, measured in foobar2000 with the same mouse and scroll test, two runs each:

| Panel | v3.3.0 | v3.4.0 |
| --- | --- | --- |
| Receiver | 7.4 ms | 0.4 ms |
| Header | 4.9 ms | 0.5 ms |
| QuickPresets | 2.7 ms | 0.2 ms |
| Station list | 4.5 ms | 1.8 ms |

- Processor time for the whole test fell from 5.2 s to 1.7 s on average. While a station plays it fell from 0.8 s to 0.4 s per 20 seconds.
- Small bitrate changes on variable-rate streams no longer trigger a redraw.

### Added
- **Lyrics Focus and Recordings View layouts (PR #14).** Switch from `☰` > Layout. The default Receiver layout is unchanged.
- **Ctrl+R** swaps artist and title, like the SWAP button (PR #14).
- **Tooltips** on station logos in the receiver and QuickPresets (PR #14).

### Fixed
- **A damaged file could wipe your stations or presets.** Stations, presets, the broadcast log and the watchlist are now written to a temporary file first and keep a `.bak` copy. A damaged file is restored from that copy and kept as `.damaged-<time>`. A file that cannot be read is never saved over.
- **Running Setup again could replace your station list.** If you had classic FooTuner stations and Node.js installed, Setup rebuilt the list from the old ones and dropped stations added since. It now does this only when there is no station list yet.
- **Dead stations** now show "Connection failed" with RETRY. foobar2000 used to move on to the next station in the playlist, or FooTuner kept retrying.
- **NTS mixtapes** no longer show the NTS 1 live show.
- **Station names** replace raw file names such as `fippop-hifi.aac` in the receiver.
- **Warm Tube** keeps its playlist colours after a layout switch or reinstall.
- **FIP Pop, FIP Hip Hop and FIP Sacré Français** no longer ask for a song feed that has no data. They go straight to song ID.
- **`+ Stream`** stays visible in narrow windows.

### Known limits
- The playlist and the window title can still show the file name while a station plays.
- foobar2000 still opens its own "Playback error" window for a dead station.

### Tests
- 159 automated tests. Dead stations, damaged files, NTS mixtapes and layout switching were also checked in a running foobar2000.

## [v3.3.0] - 2026-12-20

Combines **PR #11** (Icecast directory fix), **PR #12** (bulk pasting 50–200+ stream URLs), **PR #13** (backend performance & reliability), plus Icecast in-memory caching and QuickPresets/Hero UI polish.

### Added
- **Bulk `+ Stream` pasting (PR #12):** Paste 1, 50, or 200+ radio URLs at once separated by **commas, spaces, semicolons, or new lines**. Single URLs keep tuning immediately; multi-URL batches save atomically in a single `stations_catalog.json` write and one reload notify without starting 200 simultaneous playbacks.
- **Icecast status/retry menu & manual refresh (PR #11):** Clicking **Icecast** when `ic_stations.json` is missing, empty, invalid, downloading, or failed now opens a visible status/retry menu instead of doing nothing. Added **`Refresh Icecast Directory`** to the main Icecast menu.

### Fixed
- **Icecast directory silent failures & broken empty URLs (PR #11):**
  - Switched `icecast_yp_get()` to native `utils.HTTPRequestAsync` (with early-callback re-entrancy handling, `30 s` timeout, explicit non-200 error tracking, and guaranteed cleanup).
  - Always parses `yp.xml` with pure-JS `_parseIcecastYpXml()` instead of spawning `xidel.exe` / `ypxml2json.bat` (eliminating caches where 20,111 of 33,097 entries had empty `url: ""` and 135 invalid UTF-8 bytes).
  - Filters out empty/non-HTTP URLs across menu, Random, and search.
- **Radio Browser search race & missing timeouts (PR #13):** Replaced the single shared global `xmlhttp` with per-request native `utils.HTTPRequestAsync`, `_crbSearchSeq` stale-response guard, `15 s` timeout, and `abort()` cleanup across search and cache refreshes.
- **Orphaned Shazam result race (PR #13):** `runShazamId()` writes to a per-run `shazam_result_<reqId>.json` and deletes it on read/cancel so a leftover Python process cannot overwrite a newer track.
- **Hung XHR fallback requests & leaked poll timers (PR #13):** Added `15 s` timeout + `abort()` to `footuner_pro_hero.js`'s `Microsoft.XMLHTTP` fallback; `_crbUiClose()` and `on_script_unload()` immediately clear the `40 ms` `_crbPoll` timer.

### Performance & UI Polish
- **Icecast in-memory cache:** Caches filtered `ic_stations.json` (`5.32 MB` / `33,097` entries) by `DateLastModified:Size` — **10× directory opens dropped from `386.6 ms` to `34.6 ms` (`11.2×` faster)**.
- **Fast long-paste rendering in `+ Stream` (PR #12):** Slices visible tail to `160` characters before `CalcTextWidth` trimming — **200-URL paste (`7,489` chars) dropped from `7,432` to `103` text measurements (`72.2×` fewer)** per paint/caret blink.
- **CRB menu, `overlayEnabled`, `fso`, font & logo caching (PR #13 + polish):** Cached CRB JSONs (`74.8 KB`) by file sig, cached `FT_MENU.overlayEnabled()` (`5 s` TTL), reused lazy `_sharedFso` in `readCatalogRevision()`, cached `FT_PROMPT` GDI fonts across caret blinks, and added a bounded 16-entry `stationLogoCache` in Hero so switching stations avoids repeat synchronous `gdi.Image()` disk reads.
- **QuickPresets hover & DPI scaling:** Uses `window.RepaintRect(...)` for old/new hovered slots instead of repainting the entire bar, and applies `scalePx(...)` to slot badges, thresholds, and icon margins.

### Tests
- Expanded automated suite to **145 tests** covering Icecast async parsing/empty-URL filtering, 200-URL bulk paste, async CRB dedup, CRB/menu caching, XHR timeout, and per-run Shazam output.

## [v3.2.0] - 2026-12-20

Performance, reliability and polish release merging **PR #9**, **PR #10**, and the remaining **PR #8** review follow-ups.

### Added
- **Live `BUFFERING` status in the Header (PR #9):** Switching stations now shows an amber `BUFFERING` readout on the header status bar during stream startup until the track opens or playback stops.

### Fixed
- **Async playlist links now use native `utils.HTTPRequestAsync` first (PR #8 follow-up):** `getPlaylistText()` prefers JSplitter's native async HTTP API (with re-entrancy handling, cancellation cleanup, and `on_http_request_done` routing in both the Header and Stations panels), falling back to async `ServerXMLHTTP` only when unavailable.
- **`STOP` or restarting a scan preserves existing saved song labels (PR #8 follow-up):** `scanLiveDial()` no longer clears the current batch's cached song labels up front, so stopping mid-scan or hitting transient errors keeps previously found tracks visible until replaced or expired.
- **No more process-wide `ffprobe.exe` termination (PR #10):** Removed `taskkill.exe /F /IM ffprobe.exe` so cancelling a directory action never kills unrelated `ffprobe` processes on your PC.
- **Console truncation encoding safety (PR #8 follow-up):** Replaced a raw UTF-8 ellipsis in `footuner_pro_console.js` with pure ASCII `\u2026` to prevent CP1252 mojibake under JSplitter. Replaced curly apostrophes in directory script comments with ASCII.
- **Isolated station-logo test (PR #8 follow-up):** The station logo propagation test now runs cleanly inside real checkouts that already have a populated `user-data/stations/stations_catalog.json`.

### Changed & Improved
- **Direct station registration is now the default across all 4 directories + `+ Stream` (PR #10):** Radio Browser, Icecast, Live365, TuneIn, and `+ Stream` register streams directly without spawning external `ffprobe`/`jq` by default. Set the panel property `ft_legacy_probe` to `true` to opt back into legacy external probing.
- **Faster Station Directory startup, search & logo lookup (PR #9):** Restores cached song labels before the initial layout, skips URL normalization when the cache is empty, short-circuits text search, and reuses `findStation` lookups for logos.
- **Async TuneIn playlist fetching & verified pending adds (PR #10):** TuneIn resolves playlist links asynchronously with stale-response cancellation, playlist position hints re-verify paths after edits, and pending native adds coalesce with 30s/120s expiry.
- **Lower memory usage & smoother scans/logs (PR #10):** Oversized station logos (`> 256×256`) drop their full-size source bitmaps after scaling; Console updates its tail incrementally with a 2,048-char per-message bound; failed scan probes refresh progress only when no song labels changed.

### Tests
- Expanded automated test suite to **142 passing tests** (0 failed, 0 skipped), including native `HTTPRequestAsync` playlist resolution, `BUFFERING` header state, scan label preservation on `STOP`, and ASCII encoding checks.

## [v3.1.1] - 2026-12-18

### Changed
- **Station icons are no longer fetched on first play unless you turn it on.** v3.1.0 fetched a missing icon from the Radio Browser favicon URL or the station website the first time you played a station, which contacts those sites without being asked. The setting is now off. Turn it on with `Fetch missing icons on playback` in the directory right-click menu. `Fetch directory or website icon` still fetches one icon on request, and the setting resets to off for everyone who ran v3.1.0.

## [v3.1.0] - 2026-12-18

Stability release. Station switching, reconnects, scans, station logos and small laptop windows are fixed, and FooTuner has a new logo.

### New logo
- A new vector FooTuner logo replaces the old badge. It appears in the header, on the Hero standby screen, in the Setup window and on the Desktop and Start Menu shortcuts. The source files are `docs/logo.svg` and `docs/logo-small.svg`.

### Fixed
- **The last station you pick is the one that plays.** A slow add, a playlist link or a preset click that finishes late can no longer start a station you already moved on from. This holds across the directory, QuickPresets, the receiver, the console and the header. Stop now cancels anything still waiting to start.
- **Adding a `.pls` / `.m3u` link no longer freezes the panel.** The link is read in the background. TuneIn, Live365, Icecast, Radio Browser and `+ Stream` all use the same path.
- **Live streams reconnect after an unexpected end.** FooTuner retries up to three times, after 2, 4 and 8 seconds. Stop, picking another station or a playlist advance cancels the retry. Turn it off with `Reconnect interrupted live radio` in the receiver right-click menu.
- **SCAN can be stopped, and it no longer piles up requests.** STOP keeps the results already found and aborts the pending requests where Windows allows it. Stations that share one metadata address share one request. Song labels expire after two minutes.
- **Spotify stays reachable on laptops.** It now has a place in the receiver's action row at narrow widths (`SP` when space is very tight), and a `...` button opens the actions that no longer fit.
- **Dial stations that share a frequency can all be chosen.** Right-click the dial to pick one. The readout shows which one you are on, for example `2/3`.
- **Scrollbars can be dragged** in the directory, Radio Browser, History and Charts, Lyrics, Artist, Console and the overlay menus. Clicking the track pages up and down, and neither action starts a station.
- **Small windows no longer clip the directory header or the receiver.** The directory header, search box and list shrink cleanly, and the Radio Browser list fits short panels.

### Added
- **Connecting, buffering and retry feedback.** The receiver shows each state and a `RETRY` button if the station is slow or fails.
- **Scan choices.** SCAN covers the next 24 eligible stations. Right-click the directory for a full scan or Light scan (12 stations, two requests at a time). In the directory, `F5` runs a quick scan, `Ctrl+F5` a full scan and `Esc` stops it. A progress bar and `done/total` count show how far a scan has got.
- **Keyboard control in the directory.** Arrows, Home, End, Page Up/Down and Enter.
- **Station logos you control.** Right-click a station to set, change or remove its logo, or to fetch its icon from the Radio Browser favicon or the station website. Missing icons are also fetched on first play over HTTPS. Turn that off with `Fetch missing icons on playback`. Your own logo is never replaced, and matching QuickPresets follow.
- **Radio Browser ranking option.** List lossless formats first, then higher bitrates. Only the result order changes.
- **Performance tools.** `tools/measure_footuner.ps1` samples a running FooTuner for CPU, memory and handles. A Node soak test runs thousands of simulated scan and cancel cycles.

### Changed
- The station catalog is no longer re-read when its file has not changed.

## [v3.0.0] - 2026-12-16

**Major community collaboration release!** A massive thank you to **zeremy (`smoralis`)** — creator of the original FooTuner — who built and contributed the themed overlay menu engine, the new themed `CONSOLE` tab, the themed `+ Stream` popup, the `foobar2000 Menu...` integration, and 22 automated overlay tests, plus the UX review that shaped `v3.0.0`.

### Added (Contributed by zeremy / `smoralis`)
- **Themed Overlay Popup Menus (`footuner_pro_menu.js`, optional — on by default):** Every FooTuner Pro menu (`RadioBrowser`, `TuneIn`, `Live365`, `Icecast`, `☰`, Hero, History, Artist, Lyrics, Stations, QuickPresets) now renders in the active **Classic Slate** or **Warm Tube** palette with keyboard navigation, scrollbars, click-only submenus where appropriate, and global `Esc`/click-away dismiss. Toggle anytime via `☰ > Overlay Menus` to fall back to standard Windows menus.
- **New Themed `CONSOLE` Tab (`footuner_pro_console.js`):** Replaces the stock `foo_uie_console` panel in both FCL layouts. Logs track/ICY changes, playback events, stream URLs (with query strings stripped so auth tokens never appear in logs), lyrics, song IDs, volume, and theme switches — complete with `CLR`, `A-`/`A+`, `LATEST`, `(xN)` repeat folding, and an interactive command line (`help`, `now`, `status`, `play`, `pause`, `stop`, `vol`, `stations`, `tune`, `theme`, `level`, `filter`, `eval`, `copy`, `save`, `native`).
- **Themed `+ Stream` Popup & `foobar2000 Menu...` in `☰`:** Replaces the raw Windows `+ Stream` input box with a themed Paste/Cancel/Add dialog, and puts the native `File / Edit / View / Playback / Library / Help` menus inside `☰ > foobar2000 Menu...` so users can hide the stock top menu bar cleanly.

### Added (v3.0.0 Polish & Scrobbling / Extras)
- **Optional Pano Scrobbler Installer (`Setup_FooTuner.ps1` + `install.ps1`):** Added an opt-in checkbox in Setup (`Options & Extras`) to download and launch the official Windows x64 installer from `kawaiiDango/pano-scrobbler`.
- **1-Click Guided Pano Scrobbler Link Helper & Post-Setup Shazam Installer (`☰ > Scrobbling & Song ID`):**
  - **`Link & Test Pano Scrobbler (Choose FooTuner_SMTC)...`** auto-builds `FooTuner_SMTC.exe` if missing, broadcasts a live test track so **`FooTuner_SMTC`** appears immediately in Pano Scrobbler's *Choose Apps* picker, launches Pano Scrobbler, and clears the test track when finished.
  - **`Install / Enable Shazam Song ID (shazamio)...`** lets any user enable universal Shazam song ID after installation even if they unticked it during Setup.
  - **`Install Pano Scrobbler for Windows...`** downloads and launches the official Windows x64 installer anytime from inside the app.
- **Station Directory Group Collapse/Expand & Delete Station:** Right-clicking in the Station Directory now offers **`Collapse All Groups`**, **`Expand All Groups`**, **`Collapse/Expand "<Group>"`** (no more scrolling to hunt for group headers), and **`Remove "<Station>" from Directory`**.
- **Official FooTuner Pro x64 Brand Logo (`docs/logo.png`):** Custom dark machined hardware badge merging minimalist headphones, vintage analog FM tuning dial with amber needle, broadcast arcs, and phosphor-green EM34 Magic Eye soundwave.

### Changed
- **Overlay Menu Anti-Slop Polish:** Tightened row height (`26px`) and separator spacing (`9px`) across both `FT_OVL` and the `Radio Browser` overlay, removed duplicate `>` chevrons, added subtle 1px row boundaries between items, and added a crisp bordered hover highlight with a 3px phosphor-green left accent bar.

## [v2.50.2] - 2026-12-15

### Fixed
- **Setup Installer `ProcessStartInfo` Crash on Install (`Setup_FooTuner.ps1`):** Replaced PowerShell 5.1's `New-Object Diagnostics.ProcessStartInfo('cmd.exe', ... + ...)` call (which PS 5.1 command-mode parser split on `+` into 8 arguments, throwing `Cannot find an overload for "ProcessStartInfo" and the argument count: "8"`) with explicit `New-InstallProcessStartInfo` property assignment.
- **Unreadable Dark-Mode Disabled Text in Setup Installer:** Added custom dark-mode paint for disabled `CheckBox`/`RadioButton` controls (rendering crisp WCAG AA `#94a3b8` text instead of WinForms' unreadable dark-gray white-embossed disabled text), switched inactive folder `TextBox` controls to `ReadOnly` with readable muted text, and set `UseMnemonic = $false` so `&` in status text (`components & layout...`) is never stripped.

## [v2.50.1] - 2026-12-15

Special thanks to **zeremy (`smoralis`)** — creator of the original FooTuner — and our community testers for the bug reports and UX feedback that shaped this release.

### Added
- **1-Click Spotify Song Search (Issue #2):** Added a `SPOTIFY` button right next to `YT SEARCH` on the Now Playing faceplate (plus right-click entries in Hero, History, and Artist tabs). Automatically detects whether the Spotify desktop app is installed (`spotify:search:`) or falls back to `open.spotify.com/search/`, obeys the identify-first guard (never searches station names), and stays right-click-only on narrow windows.
- **Inline Search-as-You-Type Station Filter:** Clicking the Station Directory filter box (or pressing `/` or `Ctrl+F`) now lets you type directly in-place with a live blinking caret (`Backspace`, `Ctrl+Backspace`, `Ctrl+V`, `Esc` to clear/blur) — no popup `InputBox` window.
- **Colour-Only Columns UI Theme FCLs (`Warm Tube` & `Classic Slate`):** Switching to **Warm Tube** in `☰` now also imports a lightweight 226-byte colour-only FCL (`FooTuner_Colors_WarmTube.fcl`) via `/columnsui:import-quiet`, matching the center NG Playlist background (`#120e09`), selection highlight (`#2d2214`), and Console panel with zero layout reload or audio interruption.

### Changed
- **Station Directory `SCAN` Cards Preserve Metadata:** When `SCAN` discovers a live track, station cards now expand cleanly to 3 rows (`Name` / `Genre · Bitrate · Codec` / `♪ Artist - Title`) instead of overwriting codec/bitrate info.

### Fixed
- **Setup Installer Empty-Path Crash (`Setup_FooTuner.ps1`):** Guarded `Browse...` handlers with `Test-SafeExistingDir` (`-LiteralPath` + null/whitespace check) so clicking Browse on an empty **Existing foobar2000** field never throws `Cannot bind argument to parameter 'Path' because it is an empty string`.
- **Rotating Auth-Token Stream URLs Never Cached Across Sessions:** `resolvePlaylistUrl()`, `crb.js`, and `build_recommended_pack.mjs` now detect short-lived auth/session query parameters (`rj-tok`, `rj-ttl`, `token`, `auth`, `sig`, `expires`, `hdnts`, `wmsauthsign`, `session`, `jwt`, etc.) and keep the stable playlist/canonical URL on disk while matching redirected tokenized streams in memory for the current session only.

## [v2.50.0] - 2026-12-14

### Added
- **Interactive FM Frequency Dial & Magic Eye Indicator:** The `88–108 MHz` dial in the Now Playing faceplate now plots your catalog stations and lets you hover to preview, click/drag the amber needle, or scroll the mouse wheel over the dial to tune stations directly. Added a state-driven vintage green **EM34 Magic Eye** tuning tube on the left of the dial (emerald on live lock, amber when identifying, dim on standby — zero animation timers).
- **Native Dark `ARTIST` Biography Tab:** Added an `ARTIST` tab between `LYRICS` and `HISTORY` (`LYRICS | ARTIST | HISTORY | CONSOLE`) in both FCL layouts. Fetches HD artist portraits (Deezer), artist-verified biographies (Wikipedia REST), and origin, active years, and genres (MusicBrainz) with zero API keys, local 7-day caching, and full sync for both ICY tags and live-API/Shazam identified tracks.
- **Live Dial Scan (`SCAN`) in Station Directory:** Probes up to 24 catalog stations asynchronously (zero-key live station APIs + Icecast `/status-json.xsl` & SHOUTcast `/7.html`) to display **`♪ Artist - Title`** currently playing on each station and lets you filter stations by currently playing track/artist.
- **Broadcast Log Watchlist Alerts, Stats Strip, Time-Jump & Local Top 10 Charts:**
  - Watch favorite artists or tracks (`WATCH` button or right-click Hero/Artist/History) for amber `★` highlights and header notifications whenever they air.
  - Compact stats strip (`PLAYS · UNIQUE · TOP ARTIST`), repeat play counters (`×2`, `×3`), 500-entry retention, and right-click `Jump to Time (HH:MM)` filtering (±30 min window).
  - Toggle **`TOP`** in Broadcast Log to view local **Top 10 Most-Played Songs & Top 10 Artists** with comparison bars.
- **Smart Ad-Break / Ident Filtering, `Seen HH:MM` & `STALE` Indicator:** Filters commercial breaks, station IDs, promos, and news/weather bumpers before they pollute History/Lyrics/Artist; shows `Seen HH:MM` in Hero telemetry and flags unchanged live stream titles after 15 minutes as `STALE`.
- **More Zero-Key Live Metadata & Artwork:** Added native live now-playing adapters for **Radio Paradise** and **SomaFM**, plus a free **Deezer** album-artwork fallback behind iTunes.
- **Warm Tube Vintage Night Theme & Tactile Keycap Bevels:** Switch cleanly between **Classic Slate** (default) and **Warm Tube** (`#120e09` charcoal + warm cream + amber) from the `☰` menu (both WCAG 2.2 AA+ ≥ 4.5:1), paired with deeper machined keycap button bevels and active LED jewels across all panels.
- **In-App GitHub Releases Update Checker:** Non-blocking check against `SamDozer/footuner-pro-x64/releases/latest` from `☰ > Check for Updates`, plus optional 24-hour startup check with a subtle clickable amber `UPD` button when a newer release is available.

### Changed
- **Per-Monitor V2 DPI-Aware Dark FM Setup Installer:** Redesigned `Setup_FooTuner.ps1` and embedded a `PerMonitorV2` DPI manifest in `Setup_FooTuner.exe` with native Windows 10/11 dark titlebar (`DwmSetWindowAttribute`), 2-card mode selector, collapsible `Options & Extras` drawer, custom dark progress track, collapsible log drawer, and `AutoScroll` sizing that never clips at 125%–200% display scaling.
- **Top-Aligned Lyrics Panel Polish:** Added persisted `A-` / `A+` font-size buttons and a vertical scrollbar to `footuner_pro_lyrics.js`, keeping unsynced radio lyrics pinned to the top on every track change.

### Fixed
- **Unsynced lyrics hanging at the bottom on live radio streams:** Pinned `footuner_pro_lyrics.js` strictly to `scrollY = 0` on every track change and documented the 1-setting fix for OpenLyrics / ESLyric proportional auto-scroll when radio stream duration is `?`.
- **Artist panel startup network deferral:** Fixed `utils.HTTPRequestAsync()` throwing when invoked synchronously during first-open JSplitter tab initialization (`inStartupInit` + `setTimeout` retry + `MSXML2.ServerXMLHTTP.6.0` fallback).
- **Wikipedia artist bio accuracy:** Added normalized artist-title verification (`wikiTitleMatchesArtist`) on Wikipedia REST and fallback search results so artists without an English Wikipedia article never display an unrelated musician's biography.
- **JSplitter CP1252 mojibake guard:** Replaced raw UTF-8 middots/dashes/stars with `\uXXXX` escapes across all Pro JS panels and added an automated pure-ASCII regression test.
- **Installer DPI clipping & dark UI defects:** Fixed fixed-pixel 730px WinForms window clipping off-screen at 150% DPI on 1080p displays, bright white Win32 titlebar, clipped mode-card subtitles, `&` mnemonic stripping on the Options toggle, and unreadable black-on-dark disabled `Browse...` button labels.
- **History scroll hit-testing offset:** Updated Broadcast Log `YT` hit-testing and Test 41 to account cleanly for the new stats strip (`LIST_TOP = HEADER_H + STATS_H`).

## [v2.12.0] - 2026-12-11

### Added
- **Optional ESLyric lyrics panel.** A new setup checkbox, off by default, puts [ESLyric](https://github.com/ESLyric/release) 1.0.7.0 in the LYRICS tab instead of FooTuner's panel. FooTuner passes it each song it knows or identifies (live APIs or Shazam), so ESLyric shows lyrics for radio streams too. ESLyric is not code-signed: when Windows Smart App Control is on, setup greys out the checkbox and skips it. Suggested by smoralis.

### Fixed
- **Setup no longer stops another FooTuner's Windows media-controls helper.** Installing into one foobar2000 used to close `FooTuner_SMTC.exe` for every FooTuner on the PC; it now closes only the copy it installs into.

## [v2.11.0] - 2026-12-11

### Added
- **Recommended stations.** 470 hand-picked stations from the [recommended-radio-streams](https://github.com/deroverda/recommended-radio-streams) list (CC0), sorted into 16 genres, each with a one-line bio. The setup window's new **Stations** list offers the FooTuner starter stations (the default), the recommended stations, or both. The ☰ menu adds or removes them later; Remove only takes out those stations.
- **Station bio in the tuner faceplate.** A recommended station shows its bio when the stream sends no artist, or on its own line when there is room.

### Fixed
- **New copies no longer stop on Columns UI's "Quick setup".** Setup closes it the way Cancel does, because its OK replaced the FooTuner layout with a stock one.
- **Stations whose link has a default port** (`http://host:80/...`) are now recognised while playing, so the faceplate shows their name, genre and bio.

## [v2.10.0] - 2026-12-11

### Changed
- **Setup works without foobar2000.** The setup window now asks one question. **Ready to go** (the default) downloads the official foobar2000 from foobar2000.org, checks its signature, installs it as a portable copy in its own folder with FooTuner, and adds FooTuner shortcuts to the desktop and Start menu. Any other foobar2000 on the PC is left alone. **Add it to a foobar2000 I already use** works as before. The window lists what it installs and why. This replaces the v2.8.0 **Install foobar2000** button.
- **A new copy opens straight into FooTuner.** Setup picks Columns UI for it, so the first start no longer asks "New user interface module(s) found", where pressing OK kept the plain look.

### Fixed
- **Setup no longer closes another foobar2000.** It only closes the copy it is installing into.

## [v2.9.0] - 2026-12-11

### Added
- **FooTuner lyrics panel.** The LYRICS tab now shows lyrics for songs identified by the live song APIs or Shazam, which OpenLyrics could not see. It says when it is looking, when no lyrics exist, and when the lyrics site is unreachable. Suggested by smoralis.
- **Lyrics lookup retries** without extras like "(Version francaise)" and with only the first artist, so more songs find their lyrics.

### Fixed
- **Playlist links.** Adding a `.pls`, `.m3u`, `.asx` or `.xspf` link now saves the stream inside it instead of the playlist file.
- **Radio Browser** stations without a resolved link were left out of search results. They now use the station's own link.
- **Station name shown as a song.** Streams that send "Station - slogan" (for example "KEXP - Where the Music Matters") are no longer treated as a song: auto-ID runs, and history, YT SEARCH and COPY skip it. A band named like the station still counts.

## [v2.8.0] - 2026-12-10

### Added
- **Install foobar2000 from the setup window.** If you don't have it, the button runs the official 64-bit installer through `winget` (or opens the download page when `winget` is missing). You see foobar2000's own installer and licence.

### Fixed
- Typing a drive that doesn't exist in the folder box showed a script error instead of a message.

## [v2.7.0] - 2026-12-10

### Added
- **`Setup_FooTuner.exe`** in the release zip opens the setup window without a console. It is built from `tools/setup_launcher.cs` by `tools/build_release.ps1` and is not code-signed, so Windows SmartScreen may warn. `Setup_FooTuner.bat` still works.

## [v2.6.0] - 2026-12-10

### Added
- **Setup window.** `Setup_FooTuner.bat` now opens a window: pick the foobar2000 folder, tick foo_utag and Shazam, press Install, and copy the log if something fails. If the window cannot start, the text setup runs as before.

## [v2.5.3] - 2026-12-10

### Fixed
- **Setup crashed on PCs with Python but without shazamio.** The check for the optional Shazam package stopped setup with a `NativeCommandError` before the layout was imported. Run `Setup_FooTuner.bat` again after updating.

## [v2.5.2] - 2026-12-10

### Fixed
- **"Lyrics Ready" showed when the lyrics panel had nothing.** The label meant only that FooTuner saved a lyrics file. It now says "Lyrics saved", and clicking it (or right-click, "Open Saved Lyrics") opens the file, including for songs FooTuner identified itself, which the lyrics panel cannot find.
- **Setup's closing message said 14 starter stations.** It now counts the real list.

## [v2.5.1] - 2026-12-10

### Added
- **8 more starter stations** for new installs: dublab, KCRW Eclectic 24, BBC Radio 6 Music, Radio alHara (Bethlehem), Oroko Radio (Accra), Le Grigri (Paris), and the NTS Infinite Mixtapes Slow Focus and Expansions. Fresh installs now start with 22 stations.
- **Live song info for BBC radio and KEXP.** When the stream sends no song title, FooTuner asks the station's own now-playing API, so the hero, YT SEARCH, COPY, lyrics and scrobbling get the song without Shazam or Python.

### Fixed
- **Worldwide FM starter station** used an old airtime.pro link that no longer resolves. It now uses the stream link from the station's own site.
- **YT SEARCH and COPY used the station name** (or "Live Stream") when no song was known. Now YT SEARCH identifies the song first and then opens YouTube, and COPY copies nothing until a song is known.
- **Shazam ID failed on HLS streams** such as BBC 6 Music when ffmpeg was not installed: it read the playlist text instead of audio. It now downloads the newest audio segments itself.
- **ID error messages** were raw Python errors. They now say "Network timeout, retrying", "Stream unreachable" or "Shazam service error", and a network failure is retried once after 20 seconds.
- **Test 12** read the user's own station list and failed when the first stations had no logos. It now uses its own sample list. 58 tests.

## [v2.5.0] - 2026-12-10

### Fixed
- **Layout import failed on clean PCs** with "required panel not installed: Console". Setup now installs the x64 Console panel (`foo_uie_console`) from foobar2000.org, with a pinned fallback link.
- **Duplicate stations for http/https:** adding or importing the same stream with a different scheme (or a trailing slash) no longer creates a second catalog entry. Re-adding a stream without a name keeps its existing name, so the hero shows "FIP Groove" rather than "fipgroove-hifi.aac".

### Changed
- **Python is never installed silently.** Setup asks `Install shazamio now? [y/N]` (default No) and skips it in non-interactive runs.
- **Cleaner playlist area:** the layout sets the playlist columns to **Stream / Time**, turns off grouping (no `<no artist>` header; your group scripts are kept) and hides the stock status pane. Setup prints a note because these are global Columns UI settings.
- **Inspector tabs** use short labels: `LYRICS`, `HISTORY`, `CONSOLE`.
- **`REC` button:** uses the optional `foo_liquidsoap_record` component when it is installed, falls back to StreamWriter, and otherwise says no recorder is installed.

### Added
- **foo_utag directory search** in the header menu (`☰`). Setup installs foo_utag (x64, from smoralis/foo_utag releases, pinned fallback 1.0.20). It is optional: if the download fails, setup still finishes and the menu item is greyed out.
- README sections on optional components, light menus, and the Columns UI settings the layout changes. Credits for smoralis's components with license links.
- **55 automated tests.**

## [v2.4.0] - 2026-12-09

### Added
- **Native Windows 10/11 SMTC & Pano Scrobbler Bridge (`smtc_bridge.cs` -> `FooTuner_SMTC.exe`):**
  - Publishes FIP/NTS/Shazam identified **Artist, Title, Album, Cover Art thumbnail, and Playing/Paused/Stopped status** directly to Windows System Media Transport Controls (SMTC) via `ISystemMediaTransportControlsInterop::GetForWindow`.
  - Enables **100% free Last.fm, ListenBrainz, and Discord Rich Presence scrobbling** of metadata-free radio streams through **Pano Scrobbler** (`kawaiiDango/pano-scrobbler`) with **zero Last.fm Pro subscription and zero personal API key/secret**.
  - Compiled automatically from auditable C# source (`profile/themes/footuner/tools/smtc_bridge.cs`) by `Setup_FooTuner.bat` (`install.ps1`) using Windows' built-in `.NET` compiler (`csc.exe`, ~10 KB binary, singleton Mutex, forwards media keys to foobar2000, and auto-exits when foobar2000 closes).
  - Toggleable anytime from Hero right-click menu (`Windows Media / Pano Scrobbler Bridge (SMTC)`).
- **Responsive Hero Action Row:** Automatically switches to compact labels (`SWAP`, `COPY`, `YT`, `ID`, `AUTO`, `♥`) below `560px` so all 6 buttons stay visible on 1280px windows and 125% DPI laptops.
- **51 Automated Tests** passing in GitHub Actions CI.

## [v2.3.0] - 2026-12-09

### Added
- **Direct Last.fm Integration for Identified Streams (Pure JS, Zero Extra Plugins):**
  - **Now Playing + Auto-Scrobble (`track.updateNowPlaying` & `track.scrobble`):** When FIP/NTS Live API or Shazam identifies a song on a metadata-free stream (where `foo_scrobble` only sees the raw filename), FooTuner automatically updates Last.fm "Now Playing" and scrobbles after 35s with deduplication — without double-scrobbling normal ICY-tagged streams.
  - **`♥` Love Button & 1-Click Last.fm Browser Sign-In:** Click `♥` (or right-click Hero → `Connect Last.fm Account...`) for guided OAuth session setup saved cleanly in gitignored `user-data/settings.ini`.
  - **Always-On Metadata Enrichment:** Populates Hero with Last.fm top genre tags & listener counts when available, and automatically falls back to free iTunes genre + album + release year whenever Last.fm read methods return `403 Pro Required` (`error 33`) or no API key is configured.
  - **Pure-JS RFC 1321 MD5 & Canonical `api_sig` Signing** (`FT_PRO.md5Hex` + `FT_PRO.signLastFmParams`), plus `&`-safe query URL support in `openUrlExternal`.
- **48 Automated Tests** passing in GitHub Actions CI.

## [v2.2.0] - 2026-12-09

### Added & Improved
- **Zero-Terminal 2-Click Setup (`Setup_FooTuner.bat`):** Unzip anywhere and double-click `Setup_FooTuner.bat` — no PowerShell commands, no `-ExecutionPolicy Bypass` typing, and no manual plugin hunting.
- **Standard AND Portable 64-bit foobar2000 Support:** Automatically detects existing Standard installs (`C:\Program Files\foobar2000` + `%APPDATA%\foobar2000-v2`) as well as Portable installs; `FT_PRO.USER_DATA_DIR` automatically resolves a writable data directory on both layouts.
- **Automatic Official x64 Component Installer:** `install.ps1` automatically downloads, extracts native x64 (`PE 0x8664`) DLLs for **Columns UI**, **JSplitter**, and **OpenLyrics** from their official GitHub Releases if missing, and auto-enables `shazamio` if Python is installed.
- **14 Curated Ad-Free Starter Stations:** Fresh installs now auto-seed `profile/themes/footuner/starter_stations.json` (FIP, FIP Groove, FIP Jazz, FIP Rock, FIP Electro, FIP World, NTS 1 & 2, SomaFM Groove Salad & Drone Zone, Radio Paradise, WFMU, KEXP, Worldwide FM) so music plays immediately on first launch.
- **46 Automated Tests** passing in GitHub Actions CI.

## [v2.1.0] - 2026-12-08

### Added
- **Live Song Recognition (`ID SONG` + `AUTO:ON`):**
  - **Tier 1 (Zero-Dependency Instant Station APIs):** Automatic live track + artwork + end-time sync for **Radio France / FIP** (`fip`, `fipgroove`, `fipjazz`, `fiprock`, `fipworld`, `fipelectro`, `fippop`, `fipmetal`, `fiphiphop`, `fipreggae`, `fipnouveautes`, `fipsacrefrancais`, `francemusique`, `mouv`) and **NTS Radio 1 & 2**.
  - **Tier 2 (Free Zero-API-Key Shazam Audio Fingerprinting):** Added [shazam_id.py](profile/themes/footuner/tools/shazam_id.py) powered by `shazamio` + `shazamio-core` (samples live HTTP/HTTPS streams directly via `ffmpeg` or ADTS/MP3 fallback with zero microphone needed and zero console flash).
  - **Broadcast Log Integration:** Identified tracks automatically sync to `footuner_pro_history.js` via `footuner_identified_track` with deduplication, 1-click YouTube lookup, and `.txt`/`.csv` export.
- **FM Dial Polish:** Inset `88–108 MHz` tuning needle behind numerals so edge frequencies (`88.1` / `108`) stay crisp and unclipped.
- **Automated Tests:** Expanded to **44 automated tests** covering live metadata detection, Radio France/NTS payload parsing, Shazam polling & error handling, History sync, and safe URL validation.

## [v2.0.0] - 2026-12-08

First public x64 release modernizing **[smoralis/footuner](https://github.com/smoralis/footuner)** for native 64-bit **foobar2000 v2.26+**.

### Highlights
- **Native 64-bit (`x64`) Architecture:** Built for `foobar2000 v2.26+ x64`, `Columns UI v3.7+`, `JSplitter v4.4+`, and docked `OpenLyrics v1.14+` (eliminates legacy 32-bit `foo_spider_monkey_panel`, `foo_uie_eslyric` v0.3.6, `foo_ui_hacks`, `foo_runcmd` `/run_main:` errors, and `foo_tags`).
- **Nostalgic Dark FM Receiver UI (Zero Fake Animations):** High-visibility WCAG 2.2 AA dark slate (`#0d1017` / `#131722`), phosphor emerald (`#22c55e`), and warm amber (`#f59e0b`) hardware aesthetic with a static backlit `88..108 MHz` tuning dial, engraved `FOO-TUNER FM` nameplate, beveled push-buttons, linear volume fader, `58×58` framed station logos, numbered preset keys (`01`–`13`), and HiDPI (`window.DPI`) scaling.
- **Docked Clean Radio Lyrics:** Zero floating desktop lyric popups; automatic timestamp-stripped `.txt` radio lyrics caching into `profile/lyrics/` for OpenLyrics.
- **Zero-Binary Clean-Clone Support (Fixes #1):** All 4 radio directories (`RadioBrowser`, `TuneIn`, `Live365`, `Icecast` with pure-JS `yp.xml` parser) and `+ Stream` work out of the box on a clean clone without external `.exe` tools or `samples/` folders.
- **Discovery & Portability Features:** Collapsible genre groups (`[A-Z]` / `[GRP]`), PyRadio `.csv` (`Group,-` + encoding-column safe) and `.m3u8` (`group-title`) import/export, 1-click `COPY` & `YT SEARCH` on Hero and Broadcast Log, `.txt` Broadcast Log export, Sleep Timer (`15 / 30 / 60 / 90m`), artist-verified Unicode cover art matching, and native in-process station switching (`fb.AddLocationsAsync`).
- **Release & Contributor Tooling:** Added `install.ps1`, `CONTRIBUTING.md`, GitHub Actions CI, Issue Templates, and 41 automated tests (`node --test tests/footuner_pro_test_suite.mjs`).
