<p align="center">
  <img src="docs/logo.png" alt="FooTuner Pro x64 Logo" width="128" height="128" />
</p>

<h1 align="center">FooTuner Pro x64 — High-Visibility Dark Internet Radio Console for foobar2000 v2 (64-bit)</h1>

[![Latest Release](https://img.shields.io/github/v/release/SamDozer/footuner-pro-x64?color=22c55e&label=Download%20Release)](https://github.com/SamDozer/footuner-pro-x64/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/SamDozer/footuner-pro-x64/total?color=38bdf8&label=Downloads)](https://github.com/SamDozer/footuner-pro-x64/releases)
[![CI](https://github.com/SamDozer/footuner-pro-x64/actions/workflows/ci.yml/badge.svg)](https://github.com/SamDozer/footuner-pro-x64/actions/workflows/ci.yml)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4?logo=windows)](https://www.foobar2000.org/download)
[![foobar2000 v2.26+ x64](https://img.shields.io/badge/foobar2000-v2.26%2B%20x64-22c55e)](https://www.foobar2000.org/)
[![Columns UI + JSplitter](https://img.shields.io/badge/UI-Columns%20UI%20%2B%20JSplitter%20v4.4-f59e0b)](https://github.com/dima-lur/jsplitter)
[Windows test results](https://github.com/SamDozer/footuner-pro-x64/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-slate.svg)](LICENSE)

> **Windows setup** — [Releases](https://github.com/SamDozer/footuner-pro-x64/releases/latest) · Run `FooTuner-Setup.exe` when available, or extract the ZIP and start `Setup_FooTuner.exe`. A fresh portable installation downloads foobar2000 x64, Columns UI and JSplitter automatically. Internet access is required.

> **Built Together With zeremy (`smoralis`):** Built on top of the original **[FooTuner](https://github.com/smoralis/footuner)** by **[smoralis / zeremy](https://github.com/smoralis/footuner)** — and **v3.0.0** directly incorporates zeremy's own contributed **themed overlay menu engine**, **themed `CONSOLE` tab**, **themed `+ Stream` popup**, and **`foobar2000 Menu...`** integration, alongside his ongoing testing, bug reports, and UX feedback. Huge thank you, zeremy!

In **History**, click **Spotify** (or **SP** on narrow panels) for a saved song. A supplied Spotify track link opens directly. Older entries and songs without a track link open an artist and title search. Right-click for the same action. Clicking the song text still copies it.

### Playback and recovery controls in the 3.7.1 preview

- **Station directory** — Right-click a saved station to lock its address or turn off reconnect for that station. Locking also disables backup addresses. If FooTuner has already upgraded a stream, choose **Restore and lock original address** for the next start.
- **Audio quality** — For an unlocked station with known format and bitrate, choose **Check for higher quality on next play**. This searches in the background. Directory codec and bitrate are estimates. The lower-bitrate sort changes the Radio Browser list only.
- **History** — Use Up, Down, Home or End to select a song, Enter or S for Spotify, Y for YouTube, and Escape to clear keyboard focus. Right-click to undo the last clear during this panel session. New songs stay first, up to 500 entries. Clearing the list does not erase recovery files.
- **Receiver** — Right-click and select **Audio and playback diagnostics**. Session counts and the last 100 request-to-playback samples stay in memory. The first advancing player callback can precede audible output.
- **Scanning** — Stop a quick scan and choose **Resume** on the same search to retry missing replies. Changing the search and starting another scan or selecting Scan all starts a different batch.

See [release checks and future improvements](FUTURE_APPS.md) for limits, native test plans and deferred work.

### Classic Slate — Live Radio, EM34 Magic Eye, Album Art & Themed Console (`v3.0.0`)
![FooTuner Pro x64 v3.0.0 — Classic Slate 1480x820](docs/screenshots/footuner-pro-x64-full.png)

### Warm Tube Night Theme — Themed Overlay Menus, Warm Playlist & Console (`v3.0.0`)
![FooTuner Pro x64 v3.0.0 — Warm Tube + Overlay Menu + Console](docs/screenshots/footuner-v3-warmtube.png)

<details>
<summary>Responsive Compact View (1024x680)</summary>

![FooTuner Pro x64 — Compact 1024x680](docs/screenshots/footuner-pro-x64-compact.png)

</details>

---

## Key Features

- **High-Visibility Dark FM Receiver UI (DPI-Aware, Dual Theme Presets, Interactive Dial & Magic Eye):** Classic Dark Slate (`#0d1017` / `#131722` / `#22c55e` / `#f59e0b`) plus a switchable **Warm Tube** vintage night theme in `☰` (both WCAG 2.2 AA+ ≥ 4.5:1), tactile hardware keycap bevels with status LEDs, a **vintage EM34 Magic Eye** tuning indicator, and an **interactive clickable/draggable/scrollable `88–108 MHz` FM dial** that tunes across your stations — zero fake animation timers.
- **Rich Structured Stream Telemetry & Ad/Stale Filtering:** Color-coded live readout displaying **Station Name**, **Genre / Tags**, full **Audio Spec** (`Codec · Bitrate · Sample Rate · Channels`), and **`Seen HH:MM` / `STALE`** freshness status, with automatic filtering of commercial breaks & station idents plus **Unicode-aware artist-verified cover art** (iTunes + free Deezer fallback).
- **1-Click Track Discovery & Live Song Recognition (ShazamIO + Station Live APIs):**
  - **`ID SONG` + `AUTO:ON` + Windows SMTC / Pano Scrobbler Bridge (`FooTuner_SMTC.exe`) + Last.fm:** Automatically identifies songs on metadata-free streams (**FIP / Radio France**, **NTS**, and universal free `shazamio`), enriches the faceplate with free iTunes genre/album/year (or Last.fm Pro tags), and publishes identified tracks + cover art directly to **Windows 10/11 Media Controls (SMTC)** so free **Pano Scrobbler** (`kawaiiDango/pano-scrobbler`) can scrobble them to **Last.fm**, **ListenBrainz**, and **Discord** with **zero Last.fm Pro subscription or personal API key**! Also supports direct Last.fm API scrobbling & `♥` Love for users with an existing Last.fm key/secret.
  - **`YT SEARCH`** button on the Now Playing faceplate and **`YT`** button on every **Broadcast Log** track row for 1-click YouTube lookup.
  - **`COPY`** button & row-click clipboard copy (`Artist - Title`).
  - **`EXPORT`** button to save detected ICY & identified track history to human-readable **`.txt`** or **`.csv`**.
- **Station scans.** Click SCAN for the next 24 eligible stations. STOP keeps completed results. Right-click the directory to scan the entire eligible catalog or use Light scan (12 stations per batch, two concurrent requests instead of four). A full scan may take minutes. Song results expire after two minutes. Up to 128 recent labels are kept in panel properties with timestamps and hashed station keys.
- **Directory shortcuts.** With focus in the directory, use F5 for a quick scan, Ctrl+F5 for a full scan and Esc to stop. Use Ctrl+F to filter by station, genre or song. Outside the search box, navigate with arrows, Home, End and Page Up/Down. Enter plays a station or expands a group.
- **Station icons.** When you turn on Fetch missing icons on playback in the directory context menu (off by default), playback fetches a missing icon from the Radio Browser favicon URL or the station website over HTTPS. Right-click to fetch an icon, set a local file or remove it. Keep manual files in place. Changes propagate to matching QuickPresets.
- **Receiver.** Spotify stays in the compact action row (SP at very small widths). The ellipsis opens additional actions. Right-click a shared dial frequency to choose a station. The receiver menu toggles automatic reconnection after a live stream ends. Short repeated drops use delays of 2, 4 and 8 seconds. Explicit stops, other selections and playlist advances cancel recovery. RETRY is available for a failed or slow tune.
- **Layouts.** Open `☰` and pick **Layout** to switch between Receiver (the default), Lyrics Focus with a wide reading pane, and Recordings View with the broadcast log on the left.
- **Saved files.** Stations, presets, the broadcast log and the watchlist keep a `.bak` copy. A damaged file is restored from that copy, and the damaged one is kept next to it.
- **Radio Browser.** The optional directory setting lists advertised lossless formats first, then higher bitrates. This changes result ordering only. Identical names do not guarantee identical programs or quality.
- **PyRadio CSV & M3U8 Import / Export (Zero External Binaries Needed):**
  - Paste any direct stream URL (`+ Stream`), add from **all 4 directories** (`RadioBrowser`, `TuneIn`, `Live365`, `Icecast` with pure-JS `yp.xml` parsing), or import **`.m3u` / `.m3u8`** (preserving `group-title`) and **PyRadio `.csv`** files (including `Group,-` dividers) — no `ffprobe.exe`, `jq.exe`, or `xidel.exe` required on a fresh clone.
  - Export your station catalog to **`.m3u8`** or **`.csv`** with one click.
- **Built-In Sleep Timer (Inspired by Tunexori):** Set `15 / 30 / 45 / 60 / 90 min` from the header menu (`☰`) with a live `SLEEP Xm` countdown on the VFD display that cleanly stops playback on expiry.
- **Native Dark `ARTIST` Biography Tab:** Positioned cleanly between `LYRICS` and `HISTORY` (`LYRICS | ARTIST | HISTORY | CONSOLE`). Pulls HD artist photos (Deezer), biographies (Wikipedia REST), and origin/active years/genres (MusicBrainz) with zero Last.fm Pro API paywall — and updates automatically for both ICY tags and live-API/Shazam identified tracks.
- **Watchlist Alerts, Stats Strip, Time-Jump & Local Top 10 Airplay Charts:** Watch favorite artists or song titles (`WATCH` in Broadcast Log or right-click Hero/Artist) for `★` highlights and header alerts whenever they air; view `Total · Unique · Top Artist` stats, jump to tracks around any `HH:MM` timestamp, toggle **`TOP`** for local Top 10 Songs & Artists charts, and pull live metadata from **Radio Paradise** and **SomaFM** alongside FIP, NTS, BBC, and KEXP.
- **In-App Update Checker:** Non-blocking check against `SamDozer/footuner-pro-x64` GitHub Releases from the `☰` menu (with optional silent 24h startup check).
- **100-Slot QuickPresets Hardware Dock & 4 Radio Directories:** Instant access to **RadioBrowser (CRB)**, **TuneIn**, **Live365**, and **Icecast**, plus 100 persistent preset buttons with large crisp station logos.
- **Top-Aligned Lyrics for Every Known Song:** The `LYRICS` tab uses FooTuner's own panel with `A-` / `A+` font controls and scrollbar. It always pins unsynced `.txt` lyrics cleanly to the top (solving the bottom-hanging scroll quirk on live streams with `?` duration).

---

## How FooTuner Pro x64 Compares to Other Open-Source Radio Players

| Feature | **FooTuner Pro x64** | **Traydio** (`TheJoeFin/Traydio`) | **PCRadio** (`poimenov/PCRadio`) | **Tunexori** (`jemontenis/Tunexori`) | **PyRadio** (`coderholic/pyradio`) | **Shortwave** (GNOME) |
|---|---|---|---|---|---|---|
| **Platform** | Windows 10/11 (x64) | Windows 10/11 | Windows, Linux | Windows 10/11 | Linux, macOS, Windows | Linux (GTK4) |
| **Audio Engine** | **foobar2000 x64 + FFmpeg 9** (WASAPI/ASIO/DSP/EQ) | LibVLCSharp | LibVLC / Web | NAudio | MPV / MPlayer / VLC | GStreamer |
| **Ad-Free Direct Streams** | Yes (zero pre-roll ads) | Yes | Yes | Yes | Yes | Yes |
| **RadioBrowser Search** | Built-in + TuneIn, Live365, Icecast | Manual / URL | Built-in | Manual URL | Built-in | Built-in (50k+) |
| **Collapsible Station Groups** | **Yes** (`GRP` / `A-Z` toggle) | **Yes** (with dividers) | By Genre/Country | Flat list | Multiple CSVs | Library view |
| **Track History & Export** | **Yes** (`.txt` & `.csv` + dedup) | Now Playing | Yes | **Yes** (`.txt` export) | Logging | Song save |
| **1-Click YouTube Lookup** | **Yes** (Hero + History rows) | No | **Yes** | No | No | No |
| **CSV / M3U Import & Export** | **Yes** (`.m3u8` + PyRadio `.csv`) | JSON | M3U export | Direct URL | **Yes** (`.csv` & `.m3u`) | — |
| **Sleep Timer** | **Yes** (`15–90m` VFD countdown) | No | No | **Yes** | No | No |
| **Free Shazam / Live Song ID** | **Yes** (FIP/NTS APIs + `shazamio`) | No | No | No | No | No |
| **Live Radio Lyrics & 100 Presets** | **Yes** (lyrics panel + 100 slots) | No | No | No | No | No |

---

## What Changed vs. Classic 32-bit FooTuner

| Area | Classic FooTuner (32-bit x86) | FooTuner Pro x64 (64-bit) |
|---|---|---|
| **Runtime** | foobar2000 32-bit x86 (`foo_spider_monkey_panel`, `foo_ui_hacks`) | **Native foobar2000 v2.26+ x64** (`PE 0x8664`) with **JSplitter v4.4.4** (`mozjs-lur-153`) |
| **Visual Design** | Legacy Win32 light-gray toolbars & WinXP panels | **High-Visibility Dark FM Receiver UI** (`Classic Slate` + `Warm Tube` presets, interactive dial, Magic Eye tube) via Columns UI v3.7+ Dark Mode + 7 custom responsive Pro panels |
| **Clean-Install Resilience** | Required bundled `samples/helpers.js`, `ffprobe.exe`, and `foo_runcmd` | **Self-contained JS fallbacks** (zero TDZ/missing-helper crashes on fresh clones, zero-binary direct URL + all 4 directories + pure-JS Icecast XML parser, native `fb.AddLocationsAsync` & `utils.Run`) |
| **Lyrics** | Legacy `foo_uie_eslyric` v0.3.6 (stuck floating Desktop Lyric, out-of-sync `.lrc` timers) | **FooTuner lyrics panel**, including songs identified by the live APIs or Shazam |
| **Station Playback** | Dependent on 32-bit `foo_tags` wrappers | Native x64 **`.m3u8` & PyRadio `.csv`** catalog (`tools/sync_station_catalog.mjs` + in-app Import/Export) |
| **Theme Portability** | Fragile binary `.dll.cfg` edits | Official Columns UI **`.fcl` theme generator** (`tools/build_footuner_pro_layout.mjs`) imported cleanly via `/columnsui:import-quiet` |

---

## Quick Start (2 Clicks — Standard OR Portable 64-bit foobar2000)

You do **not** need foobar2000 already, PowerShell commands, or manual plugin hunting:

1. Download `FooTuner-Setup.exe` from [Releases](https://github.com/SamDozer/footuner-pro-x64/releases/latest) or unzip the release archive.
2. Run the downloaded installer or the extracted `Setup_FooTuner.exe` and select **Install**.

Check the SHA256SUMS file for your release. Unsigned builds may show a Windows warning.

- **Fresh Portable Copy (recommended).** Setup downloads the official 64-bit foobar2000 from foobar2000.org (it verifies the Authenticode signature), installs it as a *portable* copy in its own folder (`%LOCALAPPDATA%\FooTuner` unless you change it), adds FooTuner to it, and puts a **FooTuner** shortcut on the desktop and in the Start menu. Any existing foobar2000 on your PC stays untouched, and you can remove the dedicated copy through Windows Installed apps. It opens straight into FooTuner with no "choose a user interface" prompt.
- **Update / repair existing** targets a selected foobar2000 installation. Check the path before continuing. Setup checks core DLLs and missing support files tracked since 3.7.0, reinstalls the theme and imports the layout. Back up custom layouts first. Existing catalogs, settings and presets stay in place. A recognized FooTuner copy in the default portable folder is selected for upgrades.

Expand **Options & Extras** to pick your station pack, toggle `foo_utag`, enable optional **Pano Scrobbler**, enable optional Python `shazamio`, or opt into the advanced ESLyric variant. **Missed Shazam or Pano Scrobbler during setup?** You can install Shazam (`shazamio`), install Pano Scrobbler, or run the 1-click **Link & Test Pano Scrobbler (`FooTuner_SMTC`)** helper anytime later from **`☰ → Scrobbling & Song ID`**.

<details>
<summary>Dark FM Setup Installer Preview (Per-Monitor V2 DPI-Aware)</summary>

![FooTuner Pro x64 — Dark Setup Window](docs/screenshots/setup-window-dark.png)

</details>

Setup then:
- Only Columns UI and JSplitter are required plugins. The console and lyrics tabs use the built-in scripts. Optional foo_utag is unchecked by default. New dedicated copies register under Windows Installed apps. Uninstall keeps personal files and modified files. Existing third-party foobar2000 installations are never registered for removal.
- Copies the dark FM receiver theme and the stations you pick in the **Stations** list:
  - **FooTuner starter stations** (22, the default): FIP and five FIP channels, NTS 1 & 2, two NTS Infinite Mixtapes, SomaFM, Radio Paradise, WFMU, KEXP, Worldwide FM, dublab, KCRW Eclectic 24, BBC Radio 6 Music, Radio alHara, Oroko Radio, Le Grigri.
  - **Recommended stations** (470): the hand-picked [recommended-radio-streams](https://github.com/deroverda/recommended-radio-streams) list, sorted into 16 genres. Each station shows its one-line bio in the tuner faceplate.
  - **Both.** The ☰ menu can add or remove the recommended stations at any time. Remove only takes out those stations, never ones you added.
- Installs optional universal Shazam song ID (`shazamio`, needs Python) only if you tick it. FIP & NTS live song ID work without Python.
- Installs the optional ESLyric lyrics panel only if you tick it (see [Lyrics](#lyrics)).
- Imports `FooTuner_Pro_x64.fcl` (or `FooTuner_Pro_x64_ESLyric.fcl` with ESLyric) and launches foobar2000. *(In your own foobar2000, if it asks you to choose a UI module on first boot, pick **Columns UI**.)*

<details>
<summary>Manual Install (for users who prefer installing components by hand)</summary>

1. Install **Columns UI** (`foo_ui_columns` v3.7+) and **JSplitter** (`foo_uie_jsplitter` v4.4+) via `File -> Preferences -> Components -> Install...`.
2. Copy `profile/themes/footuner` and `profile/layouts/FooTuner_Pro_x64.fcl` into your foobar2000 profile folder (`%APPDATA%\foobar2000-v2\` for standard installs, or `.\profile\` for portable).
3. Switch UI to **Columns UI** and import `FooTuner_Pro_x64.fcl` via `File -> Preferences -> Display -> Columns UI -> Main -> Import...`.

</details>

### Adding More Stations (Zero External Binaries Needed)

You can populate your Station Directory in **four ways**:
- **Browse live directories:** Click **`RadioBrowser`**, **`TuneIn`**, **`Live365`**, or **`Icecast`** in the top bar.
- **Paste any direct stream URL:** Click **`+ Stream`** and paste any `http://` or `https://` stream URL (MP3, AAC, FLAC, Ogg, HLS).
- **Import `.m3u8` or PyRadio `.csv`:** Open the top-right **`☰` menu** (or right-click the Station Directory) → **`Import Stations (.m3u8 / PyRadio .csv)...`**.
  Example `stations.csv`:
  ```csv
  Name,URL,Genre
  FIP Radio (HiFi AAC),https://icecast.radiofrance.fr/fip-hifi.aac,Eclectic
  WFMU Freeform,https://stream0.wfmu.org/freeform-128k,Freeform
  NTS Radio 1,https://stream-relay-geo.ntslive.net/stream,Eclectic
  ```
- **Migrate classic FooTuner `.tags` stations (optional):**
  ```powershell
  node .\tools\sync_station_catalog.mjs --check
  ```

### Lyrics

The `LYRICS` tab shows the lyrics FooTuner saves to `profile\lyrics\` for the current song, pinned cleanly to the top with `A-` / `A+` font sizing and a vertical scrollbar. Scroll with the mouse wheel; right-click to copy them or open the file.

> **Using OpenLyrics or ESLyric and unsynced lyrics hang at the bottom?** Live internet radio streams report duration as `?`, so proportional auto-scroll immediately jumps unsynced lyrics to 100% bottom. Either re-import the default `FooTuner_Pro_x64.fcl` (which uses FooTuner's top-aligned lyrics panel), or disable unsynced auto-scrolling in `Preferences > Tools > OpenLyrics > Display > Scrolling` (set to Manual/Off) / ESLyric's Display preferences.

**ESLyric instead (optional).** Tick **Use ESLyric panel** inside **Options & Extras** in the setup window to put [ESLyric](https://github.com/ESLyric/release) in the `LYRICS` tab instead of FooTuner's panel. FooTuner passes it each song it knows or identifies, so ESLyric shows lyrics for radio too. ESLyric is not code-signed, so Windows 11 blocks it when Smart App Control is on. Setup then leaves it out and greys out the checkbox. To go back, run setup again without it.

### Optional Components

None of these are needed to play radio. Install them with `File -> Preferences -> Components -> Install...` if you want the extra feature.

- **Station directory search ([foo_utag](https://github.com/smoralis/foo_utag)):** adds `Search Station Directories (foo_utag)...` to the header menu (`☰`). It opens foo_utag's search window for Radio Browser, TuneIn, Icecast, RCAST and Live365. Stations you pick are saved as `.utag` files and added to a playlist. Setup installs foo_utag; if it is missing, the menu item is greyed out.
- **Recording ([foo_liquidsoap_record](https://github.com/smoralis/foo_liquidsoap_record)):** the `REC` button uses it first. It also needs a `liquidsoap.exe`, ffmpeg/ffprobe and the `record.liq` script; see its README. FooTuner starts the recording, and you stop it in the Liquidsoap Record window. Without it, `REC` falls back to StreamWriter in `themes\footuner\bin\streamwriter\` if you put it there.
- **Shazam song ID for every station:** needs Python 3 and the `shazamio` package. Setup asks before installing it. FIP / Radio France and NTS song ID work without it.

### Light Menus?

FooTuner's menus follow the Columns UI light/dark mode. The layout turns dark mode on, but if it was changed later (or set to follow a light Windows theme), menus show up light. Pick **View -> Mode -> Dark** to fix it.

### Columns UI Settings Changed by the Layout

Importing `FooTuner_Pro_x64.fcl` also sets the Columns UI playlist columns to **Stream / Time**, turns playlist grouping off and hides the status pane. These are global Columns UI settings. If you use Columns UI for your music library too, re-add your columns afterwards, or turn the status pane back on in `View -> Status pane`.

---

## Architecture Overview

```text
├── profile/
│   ├── layouts/
│   │   ├── FooTuner_Pro_x64.fcl           # Official Columns UI v3.7+ Dark Mode + Layout theme
│   │   ├── FooTuner_Pro_x64_Lyrics.fcl    # Optional Lyrics Focus layout
│   │   ├── FooTuner_Pro_x64_Recordings.fcl # Optional Recordings View layout
│   │   └── FooTuner_Pro_x64_ESLyric.fcl   # Same layout with ESLyric in the LYRICS tab
│   └── themes/footuner/
│       ├── bin/                           # Optional station importer scripts (.bat/.vbs) + he.js
│       ├── starter_stations.json          # The 22 FooTuner starter stations
│       ├── recommended_stations.json      # 470 stations from recommended-radio-streams (CC0), with genre and bio
│       ├── images/                        # Theme icons and stubs
│       └── js/pro/
│           ├── footuner_pro_theme.js      # Dual WCAG AA+ themes (Slate/Warm Tube), Watchlist, ad/ident filter, live adapters & dial probes
│           ├── footuner_pro_header.js     # Top command deck, directories, sleep timer, theme switcher & GitHub Releases updater
│           ├── footuner_pro_hero.js       # Interactive 88-108 MHz FM dial, EM34 Magic Eye, Seen/STALE telemetry, cover art & lyrics bridge
│           ├── footuner_pro_stations.js   # Left searchable station sidebar with Live Dial Scan (SCAN) & collapsible genre groups
│           ├── footuner_pro_presets.js    # Bottom responsive 100-slot QuickPresets Pro hardware dock
│           ├── footuner_pro_history.js    # Right Broadcast Log: stats strip, Watchlist, Time-Jump, Top 10 Airplay Charts & export
│           ├── footuner_pro_lyrics.js     # Right LYRICS tab: top-aligned unsynced lyrics with persisted A-/A+ sizing & scrollbar
│           ├── footuner_pro_artist.js     # Right ARTIST tab: zero-key Deezer portraits, Wikipedia bios & MusicBrainz metadata
│           └── footuner_pro_tabs.js       # Themed tab bars; remembers the open tab
├── Setup_FooTuner.ps1                     # Per-Monitor V2 DPI-aware dark FM setup window (WinForms + DWM dark titlebar)
├── tools/
│   ├── build_footuner_pro_layout.mjs      # Generates the FooTuner_Pro_x64 layouts (LYRICS | ARTIST | HISTORY | CONSOLE)
│   ├── build_release.ps1                  # Compiles Setup_FooTuner.exe (with PerMonitorV2 manifest), release zip & SHA256SUMS
│   ├── setup_launcher.manifest            # Windows 10/11 PerMonitorV2 DPI manifest embedded into Setup_FooTuner.exe
│   ├── build_recommended_pack.mjs         # Rebuilds recommended_stations.json from the recommended-radio-streams README
│   ├── portable_seed/config.sqlite        # Starter foobar2000 settings for a new copy (Columns UI picked)
│   └── sync_station_catalog.mjs           # Migrates/deduplicates user-data/mtags -> .m3u8 & stations_catalog.json
├── tests/
│   └── footuner_pro_test_suite.mjs        # automated x64, FCL, TDZ, WCAG contrast, HiDPI, GDI+, setup and feature tests
└── user-data/
    └── settings.example.ini               # Optional Last.fm / Genius API config template
```

---

## Development, Testing & Contributing

Contributions, theme refinements, and station-directory PRs are welcome! See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the full architecture map, JSplitter guardrails, and PR checklist. Development requires only **Node.js 20+** (zero npm dependencies):

```powershell
# 1. Rebuild the portable Columns UI .fcl layout after editing panel heights/colors
node .\tools\build_footuner_pro_layout.mjs

# 2. Re-sync station catalog from user-data/mtags (pass --check to verify live streams)
node .\tools\sync_station_catalog.mjs

# 3. Run all automated tests (x64 PE, FCL schema, clean-install TDZ, WCAG AA contrast, HiDPI, GDI+, Artist/Lyrics, Dial Scan, setup)
node --test .\tests\footuner_pro_test_suite.mjs .\tests\footuner_menu_overlay_test.mjs
```

### Great Places to Contribute
- **Additional Directory Integrations:** Native async RadioBrowser filter dialogs or SomaFM / Radio France curated packs.
- **Keyboard Shortcuts & Accessibility:** Panel focus navigation for the Station Directory and QuickPresets dock.
- **Custom Theme Presets:** Additional high-contrast dark receiver palettes (e.g., Marantz Blue, McIntosh Emerald, Amber Phosphor) built on `footuner_pro_theme.js`.

---

### Performance checks

Run the simulated scan test from PowerShell. It alternates completion and cancellation with 482 synthetic stations. Values are Node heap samples after garbage collection, independent of the player.

```powershell
$env:FOOTUNER_SOAK = '2000'
node --expose-gc --test --test-name-pattern="Scan soak" tests/footuner_pro_test_suite.mjs
Remove-Item Env:FOOTUNER_SOAK
```

With FooTuner open, sample the Windows process for one hour. Add `-PlayerId` if more than one foobar2000 instance is running. CPU is relative to one logical core. Compare private memory and handle counts after warm-up, repeated station changes and an idle period. Working set alone does not establish a leak.

```powershell
.\tools\measure_footuner.ps1 -Samples 720 -IntervalSeconds 5 | Export-Csv -NoTypeInformation -Path ./footuner-samples.csv
```

## Credits & License

- **Original FooTuner Project & v3.0.0 Co-Creator:** **[smoralis/footuner](https://github.com/smoralis/footuner)** by **zeremy (`smoralis`)** — huge thank you not only for creating the original FooTuner internet radio workflow and directory integrations (RadioBrowser, TuneIn, Live365, Icecast), but also for **building and contributing the `v3.0.0` themed overlay menu engine (`footuner_pro_menu.js`), the themed interactive `CONSOLE` tab (`footuner_pro_console.js`), the themed `+ Stream` popup, `foobar2000 Menu...` integration, and 22 overlay tests**, as well as actively testing builds, reporting bugs, and suggesting the Warm Tube playlist colors, inline search-as-you-type filter, 3-row Live Dial Scan cards, and group collapse/expand controls. FooTuner Pro x64 v3.0.0 would not exist without him.
- **Optional components by smoralis / zeremy:** [foo_utag](https://github.com/smoralis/foo_utag) ([MIT](https://github.com/smoralis/foo_utag/blob/main/LICENSE)) for directory search, and [foo_liquidsoap_record](https://github.com/smoralis/foo_liquidsoap_record) ([MIT](https://github.com/smoralis/foo_liquidsoap_record/blob/main/LICENSE)) with [liquidsoap-record](https://github.com/smoralis/liquidsoap-record) ([MIT](https://github.com/smoralis/liquidsoap-record/blob/main/LICENSE)) for recording. Setup downloads `foo_utag` from its official release; FooTuner does not bundle code from any of these components.
- **Upstream foobar2000 x64 Ecosystem:** [foobar2000](https://www.foobar2000.org/), [Columns UI](https://yuo.be/columns-ui) (`musicmusic`), [JSplitter](https://github.com/dima-lur/jsplitter) (`dima-lur`), [OpenLyrics](https://github.com/jacquesh/foo_openlyrics) (`jacquesh`), and the [Console panel](https://www.foobar2000.org/components/view/foo_uie_console) (`musicmusic`).
- **Recommended stations:** the station list, genres and bios come from [recommended-radio-streams](https://github.com/deroverda/recommended-radio-streams) by deroverda, released under [CC0 1.0](https://github.com/deroverda/recommended-radio-streams/blob/main/LICENSE). Thank you for curating it.
- **Inspiration from Open-Source Radio Community:** [Traydio](https://github.com/TheJoeFin/Traydio), [PCRadio](https://github.com/poimenov/PCRadio), [Tunexori](https://github.com/jemontenis/Tunexori), [PyRadio](https://github.com/coderholic/pyradio), and [Shortwave](https://gitlab.gnome.org/World/Shortwave).
- **License:** MIT (see [LICENSE](LICENSE)). Third-party binaries (`foobar2000.exe`, `.fb2k-component` DLLs, `ffprobe`, `jq`, `streamwriter`) are intentionally excluded from this repository and are never required to boot or play direct radio streams.
