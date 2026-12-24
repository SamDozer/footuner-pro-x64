# Contributing to FooTuner Pro x64

Contributions, bug reports, station workflow improvements, and UI polish are welcome! This project has **zero npm dependencies** and uses Node.js's built-in test runner so anyone can hack on it in seconds.

## Quick Dev Setup

1. **Prerequisites:** [Node.js 20+](https://nodejs.org/) (no `npm install` required) and optionally a portable [foobar2000 v2.26+ x64](https://www.foobar2000.org/download) install with Columns UI, JSplitter, and OpenLyrics for live visual testing.
2. **Clone & run tests:**
   ```powershell
   git clone https://github.com/SamDozer/footuner-pro-x64.git
   cd footuner-pro-x64
   node --test .\tests\footuner_pro_test_suite.mjs
   ```
   *(Tests 1 & 3 automatically skip on clean repo checkouts without local foobar2000 binaries; all remaining panel, directory, contrast, HiDPI, CSV/M3U8, and security tests run everywhere.)*

## Architecture Map

| File | Responsibility |
|---|---|
| `profile/themes/footuner/js/pro/footuner_pro_theme.js` | Shared WCAG AA+ dual palettes (`Classic Slate` / `Warm Tube`), `DPI_SCALE`/`scalePx()`, tactile keycap bevels, Watchlist store, ad/ident classifier, live adapters (Radio France/NTS/BBC/KEXP/Radio Paradise/SomaFM), Icecast/SHOUTcast dial probes, PyRadio CSV & M3U8 parsers |
| `profile/themes/footuner/js/pro/footuner_pro_header.js` | Top receiver command deck, lazy-loaded directory modules (`crb.js`, `tunein.js`, `live365.js`, `icecast.js`), transport keys, sleep timer, theme switcher, GitHub Releases update checker, VFD status window, linear volume fader |
| `profile/themes/footuner/js/pro/footuner_pro_hero.js` | Interactive clickable/scrollable FM dial (`88..108 MHz`), EM34 Magic Eye tuning tube, `Seen HH:MM` / `STALE` freshness telemetry, iTunes + Deezer cover art, Live API/Shazam ID, SMTC bridge, plain-text `.txt` lyrics bridge |
| `profile/themes/footuner/js/pro/footuner_pro_stations.js` | Searchable station directory with `SCAN` Live Dial probing, collapsible `[A-Z]` / `[GRP]` genre groups & `60×60` framed logos |
| `profile/themes/footuner/js/pro/footuner_pro_presets.js` | Bottom 100-slot mechanical numbered preset push-buttons (`01`–`13` per bank) |
| `profile/themes/footuner/js/pro/footuner_pro_history.js` | Broadcast Log (`500` cap) with stats strip, `WATCH` alerts, repeat play counts (`×N`), Time-Jump (`HH:MM`), `TOP` 10 Airplay Charts, 1-click copy, `[YT]` lookup & `.txt`/`.csv` export |
| `profile/themes/footuner/js/pro/footuner_pro_lyrics.js` | Top-aligned radio lyrics panel with persisted `A-`/`A+` font controls and vertical scrollbar |
| `profile/themes/footuner/js/pro/footuner_pro_console.js` | Themed `CONSOLE` tab: live playback / stream / notification log, command line (`help`, `tune`, `vol`, `eval`, ...), level + text filters, token-safe stream URLs. Other panels log to it via `NotifyOthers('footuner_console', ...)` |
| `profile/themes/footuner/js/pro/footuner_pro_tabs.js` | Tab bar in the FooTuner theme. Holds the tabbed panels as JSplitter child panels and remembers the open tab in `user-data/settings.ini` (`[tabs]`) |
| `profile/themes/footuner/js/pro/footuner_pro_artist.js` | Native dark `ARTIST` biography panel (Deezer portraits + artist-verified Wikipedia summaries + MusicBrainz origin/active/genres + 7-day local cache) |
| `Setup_FooTuner.ps1` + `tools/setup_launcher.manifest` | Per-Monitor V2 DPI-aware dark WinForms setup window with DWM dark titlebar, 2-card mode selector, and collapsible `Options & Extras` |
| `tools/build_footuner_pro_layout.mjs` | Generates both official portable Columns UI v3.7+ `.fcl` layouts (`LYRICS \| ARTIST \| HISTORY \| CONSOLE`) |
| `tools/build_release.ps1` | Compiles `Setup_FooTuner.exe` (embedding `PerMonitorV2` manifest), packages release zip, and writes `SHA256SUMS.txt` |
| `tools/sync_station_catalog.mjs` | Syncs `user-data/mtags/*/*.tags` → `.m3u8` + `stations_catalog.json` (supports `--check` live stream probing) |
| `tests/footuner_pro_test_suite.mjs` | 83 automated VM/unit/installer regression tests |

## Engineering Guardrails (Read Before Opening a PR)

1. **Zero Fake Animations / Zero Idle Timers:** Never add decorative `setInterval` animation loops to JSplitter panels. Keep repaints strictly event-driven (`window.EraseOnRepaint = false`).
2. **JSplitter (`mozjs-lur-153`) Compatibility:**
   - Use JS Unicode escapes (`\u00B7`, `\u2605`, `\u266B`) instead of raw UTF-8 punctuation in JSplitter scripts (JSplitter `include()` reads BOM-less UTF-8 as CP1252/ANSI — enforced by Test 83).
   - Defer initial `utils.HTTPRequestAsync()` / `utils.DownloadFileAsync()` calls past top-level script evaluation (via `setTimeout` / `inStartupInit` retry), as JSplitter v4.4 rejects async worker calls fired synchronously during panel startup.
   - Guard all GDI+ round-rect arcs so `2 * arc < min(w, h)` (or prefer crisp `FillSolidRect`/`DrawRect` hardware styling).
   - Never assume `samples/complete/js/helpers.js`, `ffprobe.exe`, `jq.exe`, `xidel.exe`, or `streamwriter.exe` exist on a clean clone.
   - Never introduce legacy x86 `/run_main:` CLI flags or `/add` on `playStation()`.
3. **Never Edit `.dll.cfg` Directly:** To change Columns UI layout/colors, edit `tools/build_footuner_pro_layout.mjs`, regenerate `profile/layouts/FooTuner_Pro_x64.fcl`, and import via `/columnsui:import-quiet`.
4. **WCAG 2.2 AA Contrast & HiDPI:** All text tokens must maintain `>= 4.5:1` contrast against `#131722` (verified by Test 35), and new UI dimensions/fonts should scale via `scalePx()`.
5. **No Binaries or Secrets:** Never commit `.exe`, `.dll`, `.sqlite`, `settings.ini`, API tokens, or personal `user-data/stations/` files.

## Pull Request Checklist

- [ ] Added or updated a regression test in `tests/footuner_pro_test_suite.mjs`
- [ ] `node --test .\tests\footuner_pro_test_suite.mjs` passes with 0 failures
- [ ] If layout dimensions changed, rebuilt `profile/layouts/FooTuner_Pro_x64.fcl` via `node .\tools\build_footuner_pro_layout.mjs`
- [ ] Verified visually in `foobar2000.exe` (100% and compact widths) if changing panel rendering
