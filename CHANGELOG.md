# Changelog

All notable changes to **FooTuner Pro x64** are documented here.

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
