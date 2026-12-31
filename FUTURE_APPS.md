# FooTuner release checks and future improvements

This is the backlog for the desktop player. Numbers below are proposed targets, not native benchmarks. Record the version, machine, Windows build, display scaling and test input with each result.

## Before promoting the preview

| Priority | Work | Acceptance test |
|---|---|---|
| P0 | Validate recovery on an isolated profile | On Windows 10 and 11 x64, install with only Columns UI and JSplitter. Add stations, presets and history, upgrade, interrupt a layout copy, reopen the previous version, then repair. Compare station URLs, preset slots and user settings. Uninstall a dedicated copy and verify personal files remain. |
| P0 | Verify identity with real broadcasters | Use a fixture with multiple channels on a shared host, numeric callsigns, HLS, redirects and signed URLs. Compare the actual programme with the selected station. An ambiguous candidate must leave the original address unchanged. Confirm a locked station never substitutes a backup. |
| P0 | Exercise live recovery | Simulate no callbacks, repeated timestamps, missing internet, network recovery, Windows sleep, pause, Stop and a new selection during retry. Expect recovery after 15–20 seconds without progress on a playing live stream. No unattended retry after Stop. Keep the three-attempt limit. A timer cannot detect silent audio with a moving clock. |
| P0 | Check UI and audio on hardware | At 100%, 125%, 150% and 200% scaling, use a narrow laptop layout and a large display. Verify scrollbar dragging, keyboard focus, tooltips, scan resume, Spotify and YouTube. Check the audio output and the decoder values on actual hardware. |
| P0 | Confirm stability | Run the 24-hour procedure below. Review growing private memory, handles, threads and repeated errors. Repeat with a low-memory laptop. Investigate sustained growth after warm-up before release. |

### Reproducible checks

Run from a checkout with Node 22 and a disposable Windows profile.

~~~powershell
node --test tests/footuner_pro_test_suite.mjs tests/footuner_menu_overlay_test.mjs
$env:FOOTUNER_SOAK = '1000'
node --expose-gc --test --test-name-pattern='Scan soak' tests/footuner_pro_test_suite.mjs
Remove-Item Env:FOOTUNER_SOAK
.\tools\measure_footuner.ps1 -Samples 17280 -IntervalSeconds 5 | Export-Csv -NoTypeInformation -Path ./footuner-24h.csv
~~~

Use -PlayerId for multiple players. The sampler observes a running player. It does not generate clicks or start playback. Keep identifiable listening data local. Run comparable idle, playback, scan and switching intervals. Save a separate report of dropped playback and application errors. In the receiver menu, Audio and playback diagnostics measures up to 100 recent request-to-callback intervals. Compare like-for-like streams. That metric includes buffering.

## Next engineering work

1. **Storage and updates.** Build a persistent recovery journal for power loss, plugin replacement, configuration migration and first launch. Current rollback covers caught theme/layout copy errors. Test terminating setup at each phase. Preserve a known-good version, reject incomplete downloads, verify publisher signatures where available, and test signed distributions when credentials are available. Keep user-owned files outside rollback. Retain safe write support without ActiveX.
2. **Native performance.** Measure 10,000 stations over at least 100 searches and 1,000 rapid switches. Target p95 below 50 ms for search and 100 ms from selection to player request, with a 16.7 ms scrolling frame budget at 60 Hz. Separate directory and network latency. CI mock results are regression signals only.
3. **Playback and requests.** Extract playback transitions, station storage, quality ranking, network scheduling and diagnostics incrementally. Keep playback independent of logo, lyrics and recognition requests. Bound concurrent work across panels and test cancellation after every transition. No raw URLs, tokens or song names in exported diagnostics.
4. **Broader testing.** Generate combinations of 10,000 URLs and permutations of save failures, scans, out-of-order replies, screen sizes and malformed metadata. Record the seed and smallest failure. Require the last selected station to win and no abandoned callbacks after unload.
5. **More audio controls.** Compare original, automatic, highest quality, lossless preferred, fastest connection and data saver with a manual override. Rank by measured reliability and codec information. Directory ordering alone is not a playback preference. Add station-specific volume and metadata choices, decoder bit depth and output device only when exposed by the player.
6. **Accessible Windows interface.** Extend keyboard navigation and focus indication across all panels. Test with Narrator. Provide non-colour status cues, station health and last successful connection, high contrast, reduced motion, a unified settings window and an optional compact always-on-top player.
7. **Support and release.** Provide opt-in diagnostics export, restore controls and a stable/preview channel. Verify a clean update and rollback before tagging. Publish checksums, support notes and a compatibility matrix. Keep website and promotion work separate from the release checks.
