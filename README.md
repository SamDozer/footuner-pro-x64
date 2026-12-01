# FooTuner Pro x64 — Modern Dark Internet Radio Console for foobar2000 v2 (64-bit)

> **Upstream Attribution:** Built on top of the original **[FooTuner](https://github.com/smoralis/footuner)** project by **[smoralis / zeremy](https://github.com/smoralis/footuner)**. This repository modernizes FooTuner for **native 64-bit foobar2000 v2.26+**, replaces deprecated 32-bit components (`foo_spider_monkey_panel`, `foo_uie_eslyric`, `foo_uie_panel_splitter`, `foo_ui_hacks`, `foo_tags`), introduces an **OLED Dark Pro UI** built for **Columns UI v3.7+ & JSplitter v4.4+**, and permanently fixes live-radio lyrics sync and floating desktop-overlay issues using **OpenLyrics**.

![FooTuner Pro x64 — Desktop 1480x820](docs/screenshots/footuner-pro-x64-full.png)

<details>
<summary>Responsive Compact View (1024x680)</summary>

![FooTuner Pro x64 — Compact 1024x680](docs/screenshots/footuner-pro-x64-compact.png)

</details>

---

## What Changed vs. Classic 32-bit FooTuner

| Area | Classic FooTuner (32-bit x86) | FooTuner Pro x64 (64-bit) |
|---|---|---|
| **Runtime** | foobar2000 32-bit x86 (`foo_spider_monkey_panel`, `foo_ui_hacks`) | **Native foobar2000 v2.26+ x64** (`PE 0x8664`) with **JSplitter v4.4.4** (`mozjs-lur-153`) |
| **Visual Design** | Legacy Win32 light-gray toolbars & WinXP panels | **OLED Dark Mode** (`#0d1017` / `#131722` / `#22c55e`) via Columns UI v3.7+ Dark Mode + 5 custom responsive Pro panels |
| **Lyrics** | Legacy `foo_uie_eslyric` v0.3.6 (stuck floating Desktop Lyric even when minimized, out-of-sync `.lrc` karaoke timers on live radio, frequent crashes) | **Docked OpenLyrics v1.14 (x64 C++)** — zero floating desktop popups + built-in **clean `.txt` radio lyrics bridge** that strips `[mm:ss.xx]` timestamps on live streams |
| **Station Playback** | Dependent on 32-bit `foo_tags` `.tags` wrappers | Native x64 **`.m3u8` station catalog** (`tools/sync_station_catalog.mjs`) with deduplication + updated directory `.bat` importers |
| **Responsiveness** | Fixed layout; clipped controls on narrow windows | Adaptive header buttons (`RadioBrowser` -> `CRB`), auto-hiding audio monitor, responsive 10–20 card QuickPresets dock |
| **Theme Portability** | Fragile binary `.dll.cfg` edits | Official Columns UI **`.fcl` theme generator** (`tools/build_footuner_pro_layout.mjs`) imported cleanly via `/columnsui:import-quiet` |

---

## Architecture Overview

```text
├── profile/
│   ├── layouts/
│   │   └── FooTuner_Pro_x64.fcl           # Official Columns UI v3.7+ Dark Mode + Layout theme
│   └── themes/footuner/
│       ├── bin/                           # Station importer scripts (.bat/.vbs, dual .tags + .m3u8)
│       ├── images/                        # Theme icons and stubs
│       └── js/pro/
│           ├── footuner_pro_theme.js      # Shared OLED dark tokens, GDI+-safe drawing, catalog loader
│           ├── footuner_pro_header.js     # Top command bar, directory launchers, transport & volume
│           ├── footuner_pro_hero.js       # Dynamic cover-art hero card, signal meter & clean .txt lyrics bridge
│           ├── footuner_pro_stations.js   # Left sidebar searchable station browser
│           ├── footuner_pro_presets.js    # Bottom responsive QuickPresets Pro dock (100 slots / 5 banks)
│           └── footuner_pro_history.js    # Right inspector Track History tab with 1-click copy
├── tools/
│   ├── build_footuner_pro_layout.mjs      # Generates portable FooTuner_Pro_x64.fcl
│   └── sync_station_catalog.mjs           # Migrates/deduplicates user-data/mtags -> .m3u8 & stations_catalog.json
├── tests/
│   └── footuner_pro_test_suite.mjs        # Automated x64 PE, FCL, responsive GDI+, and lyrics tests
└── user-data/
    └── settings.example.ini               # Optional Last.fm / Genius API config template
```

---

## Quick Start (foobar2000 v2.26+ x64 Portable)

### 1. Install foobar2000 x64 & Required Components

1. Download and install **foobar2000 v2.26+ (64-bit / x64)** in **Portable mode** from [foobar2000.org](https://www.foobar2000.org/download).
2. Install these native **x64** `.fb2k-component` packages (`File -> Preferences -> Components -> Install...`):

| Component | Purpose | Source |
|---|---|---|
| **Columns UI** (`foo_ui_columns` v3.7+) | Native Windows 11 Dark Mode & modular layout host | [yuo.be/columns-ui](https://yuo.be/columns-ui) |
| **JSplitter** (`foo_uie_jsplitter` v4.4+) | Native x64 SpiderMonkey JS panel engine | [github.com/dima-lur/jsplitter](https://github.com/dima-lur/jsplitter) |
| **OpenLyrics** (`foo_openlyrics` v1.14+) | Native x64 docked dark lyrics panel (zero desktop popups) | [github.com/jacquesh/foo_openlyrics](https://github.com/jacquesh/foo_openlyrics/releases) |
| **External Tags** (`foo_external_tags`) | Native x64 `.tags` metadata support | [foobar2000.org/components](https://www.foobar2000.org/components/view/foo_external_tags) |
| **Console Panel** (`foo_uie_console` v3.1+) | Optional docked Console inspector tab | [yuo.be/columns-ui](https://yuo.be/columns-ui) |

### 2. Copy Theme Files & Import the Official `.fcl` Layout

1. Clone this repository into your portable foobar2000 x64 folder (or copy `profile/`, `tools/`, `tests/`, and `user-data/settings.example.ini` into it).
2. *(Optional)* Copy `user-data/settings.example.ini` to `user-data/settings.ini` and add a free Last.fm API key (if omitted, `footuner_pro_hero.js` automatically falls back to iTunes 600×600 cover art).
3. Launch foobar2000 once, select **Columns UI** as your User Interface Module, and import the portable theme cleanly with one command:

```powershell
.\foobar2000.exe /columnsui:import-quiet "$PWD\profile\layouts\FooTuner_Pro_x64.fcl"
```

### 3. Migrate Existing FooTuner Stations (Optional)

If you already have classic FooTuner stations in `user-data/mtags/`, generate native x64 `.m3u8` streams and the deduplicated sidebar catalog:

```powershell
node .\tools\sync_station_catalog.mjs
```

### 4. Recommended OpenLyrics Setting for Live Radio

To keep plain-text radio lyrics readable from Line 1 without scrolling from the bottom:
- Open `File -> Preferences -> Tools -> OpenLyrics -> Display` and set **Unsynced lyrics scrolling** to **Manual / Static**.
- Keep **Local file** (`$profile_path()\lyrics\%artist% - %title%`) at the top of OpenLyrics's search sources so it immediately picks up the timestamp-stripped `.txt` files cached by `footuner_pro_hero.js`.

---

## Development & Verification

Requires **Node.js 20+** (zero npm dependencies):

```powershell
# Rebuild the portable Columns UI .fcl layout after editing panel config
node .\tools\build_footuner_pro_layout.mjs

# Re-sync station catalog from user-data/mtags
node .\tools\sync_station_catalog.mjs

# Run automated verification suite (x64 PE binaries, FCL schema, multi-viewport GDI+ arc & mojibake checks, lyrics sanitizer)
node --test .\tests\footuner_pro_test_suite.mjs
```

---

## Credits & License

- **Original FooTuner Project:** **[smoralis/footuner](https://github.com/smoralis/footuner)** by `zeremy` — thank you for creating the original FooTuner internet radio workflow and directory integrations (RadioBrowser, TuneIn, Live365, Icecast).
- **Upstream foobar2000 x64 Ecosystem:** [foobar2000](https://www.foobar2000.org/), [Columns UI](https://yuo.be/columns-ui) (`musicmusic`), [JSplitter](https://github.com/dima-lur/jsplitter) (`dima-lur`), and [OpenLyrics](https://github.com/jacquesh/foo_openlyrics) (`jacquesh`).
- **License:** MIT (see [LICENSE](LICENSE)). Third-party binaries (`foobar2000.exe`, `.fb2k-component` DLLs, `ffprobe`, `streamwriter`) are intentionally excluded from this repository and must be downloaded from their official authors.
