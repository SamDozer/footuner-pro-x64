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
| `profile/themes/footuner/js/pro/footuner_pro_theme.js` | Shared WCAG AA dark slate/emerald/amber tokens, `DPI_SCALE`/`scalePx()`, beveled hardware controls, `playStation()` / `openAddedStation()` / `addDirectStation()`, PyRadio CSV & M3U8 parsers, bitmap caching |
| `profile/themes/footuner/js/pro/footuner_pro_header.js` | Top receiver command deck, lazy-loaded directory modules (`crb.js`, `tunein.js`, `live365.js`, `icecast.js`), transport keys, sleep timer, VFD status window, linear volume fader |
| `profile/themes/footuner/js/pro/footuner_pro_hero.js` | Static vintage FM tuning dial (`88..108 MHz`), artist-verified cover art, audio telemetry, `SWAP A/T` / `COPY` / `YT SEARCH`, plain-text `.txt` radio lyrics bridge for OpenLyrics |
| `profile/themes/footuner/js/pro/footuner_pro_stations.js` | Searchable station directory with collapsible `[A-Z]` / `[GRP]` genre groups & `58×58` framed logos |
| `profile/themes/footuner/js/pro/footuner_pro_presets.js` | Bottom 100-slot mechanical numbered preset push-buttons (`01`–`13` per bank) |
| `profile/themes/footuner/js/pro/footuner_pro_history.js` | Broadcast Log timeline with 1-click copy, `[YT]` lookup, and `.txt` export |
| `tools/build_footuner_pro_layout.mjs` | Generates the official portable Columns UI v3.7+ `profile/layouts/FooTuner_Pro_x64.fcl` |
| `tools/sync_station_catalog.mjs` | Syncs `user-data/mtags/*/*.tags` → `.m3u8` + `stations_catalog.json` (supports `--check` live stream probing) |
| `tests/footuner_pro_test_suite.mjs` | 41 automated VM/unit regression tests |

## Engineering Guardrails (Read Before Opening a PR)

1. **Zero Fake Animations / Zero Idle Timers:** Never add decorative `setInterval` animation loops to JSplitter panels. Keep repaints strictly event-driven (`window.EraseOnRepaint = false`).
2. **JSplitter (`mozjs-lur-153`) Compatibility:**
   - Use JS Unicode escapes (`\u00B7`, `\u2605`, `\u266B`) instead of raw UTF-8 punctuation in JSplitter scripts (JSplitter `include()` may read BOM-less UTF-8 as ANSI).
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
