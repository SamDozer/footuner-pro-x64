'use strict';

// FooTuner Pro x64 - Themed Console Panel
//
// A dark, monospace activity log with a built-in command line, styled like the other Pro panels.
// It replaces the stock foobar2000 Console tab with something that understands FooTuner:
//
//   * Live log of playback events (track changes, ICY metadata, pause / stop / stream drops, volume)
//     and of FooTuner notifications (toasts, Radio Browser / TuneIn status, Shazam / API song IDs,
//     lyrics lookups, theme changes, station reloads).
//   * Command line at the bottom: type `help`. Tune stations, control playback, evaluate title
//     formatting, switch theme, filter and save the log.
//   * Auto-follow ("tail") with a LATEST button when you scroll up, wheel / PgUp / PgDn scrolling,
//     A- / A+ font size, repeat folding ("(x3)"), level + text filters, right-click menu.
//
// Other panels run in their own script context, so they feed the console through a notification:
//
//     window.NotifyOthers('footuner_console', JSON.stringify({ level: 'warn', src: 'hero', msg: 'text' }));
//     window.NotifyOthers('footuner_console', 'plain text is logged as info');
//
// level is one of: info | ok | warn | error. src is a short tag (max 8 characters shown).
//
// Wiring (JSplitter panel script, e.g. in the CONSOLE tab, see footuner_pro_tabs.js):
//
//     'use strict';
//     window.DefinePanel('FooTuner Pro Console', { author: 'FooTuner Pro x64' });
//     include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_console.js');
//
// Note: panels in a Columns UI tab stack may only be created when their tab is first opened, so events
// that happened before that are not captured. The console says so in its first line.

include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, MF_CHECKED, THEME, scalePx, makeMonoFont, drawBevelButton, applyThemePreset,
    safePushClip, safePopClip, evalTF, findStation, loadCatalog, playStation, getThemePreset,
    USER_DATA_DIR, ensureDir, APP_VERSION,
} = FT_PRO;

// ---------------------------------------------------------------------------------------------
// Constants and state
// ---------------------------------------------------------------------------------------------

const HEADER_H = scalePx(44);
const INPUT_H = scalePx(36);
const PAD = scalePx(12);
const FONT_MIN = 8;
const FONT_MAX = 18;
const FONT_DEFAULT = 11;
const MAX_ENTRIES = 1000;
const MAX_HISTORY = 50;
const TAG_COLS = 8;
const LOG_FILE = 'console_log.txt';
const LEVEL_RANK = { info: 0, ok: 0, warn: 1, error: 2 };
const LEVEL_FILTERS = ['all', 'warn', 'error'];
const START_TS = Date.now();

let fontSize = FONT_DEFAULT;
let levelFilter = 'all';
try {
    const savedSize = Number(window.GetProperty('footuner.consoleFontSize', FONT_DEFAULT));
    if (Number.isFinite(savedSize) && savedSize >= FONT_MIN && savedSize <= FONT_MAX) fontSize = Math.round(savedSize);
    const savedLevel = String(window.GetProperty('footuner.consoleLevel', 'all'));
    if (LEVEL_FILTERS.indexOf(savedLevel) >= 0) levelFilter = savedLevel;
} catch (e) {}

let fMono = makeMonoFont(fontSize, false);
let fTag = makeMonoFont(fontSize, true);
const fSec = makeMonoFont(11, true);
const fBtn = makeMonoFont(10.5, true);
const fSub = makeMonoFont(10.5, false);
let lineH = scalePx(Math.round(fontSize * 1.6));
let charW = 7;

let ww = 0, wh = 0;
let entries = [];          // { ts, level, src, msg, count, key }
let rows = [];             // wrapped visual lines { e, text, first }
let rowsDirty = true;
// Appends and repeat folding only change the tail. Filters, resize and trim
// invalidate the entire layout, including this checkpoint.
let renderedCount = 0, lastRowStart = 0, tailDirty = false;
let rowsKey = '';
let scrollTop = 0;         // first visible row
let tail = true;           // follow newest output
let textFilter = '';

let input = '';
let cursor = 0;
let cmdHist = [];
let histIdx = 0;
let draft = '';
let focused = false;
let caretVisible = true;
let caretTimer = null;

let hotBtn = '';
let downBtn = '';
const rects = { minus: null, plus: null, clear: null, latest: null };

let lastIcy = '';
let lastTrackKey = '';

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function clockText(ts) {
    const d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function stampText(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + clockText(ts);
}

function durationText(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + 'h ' : '') + (h || m ? pad2(m) + 'm ' : '') + pad2(sec) + 's';
}

// Streams may carry auth tokens in the query string: never print them
function safeUrl(u) {
    const s = String(u || '');
    const q = s.indexOf('?');
    return q >= 0 ? s.slice(0, q) + '?...' : s;
}

function joinTrack(artist, title) {
    return [artist, title].filter(Boolean).join(' - ');
}

function volPercent(db) {
    const v = Number(db);
    return (!Number.isFinite(v) || v <= -99.9) ? 0 : Math.round(Math.pow(10, v / 20) * 100);
}

function rect(x, y, w, h) { return { x: x, y: y, w: w, h: h }; }
function inRect(r, x, y) { return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

function formatEntry(e) {
    return stampText(e.ts) + ' [' + e.level.toUpperCase() + '] ' + (e.src ? e.src + ': ' : '') + e.msg + (e.count > 1 ? ' (x' + e.count + ')' : '');
}

// ---------------------------------------------------------------------------------------------
// Log model
// ---------------------------------------------------------------------------------------------

function entryVisible(e) {
    if (e.level === 'cmd' || e.level === 'out') return true;   // your own commands and their answers always show
    if ((LEVEL_RANK[e.level] || 0) < LEVEL_RANK[levelFilter === 'all' ? 'info' : levelFilter]) return false;
    if (textFilter) {
        const hay = ((e.src || '') + ' ' + e.msg).toLowerCase();
        if (hay.indexOf(textFilter.toLowerCase()) < 0) return false;
    }
    return true;
}

function trimEntries() {
    if (entries.length > MAX_ENTRIES) {
        entries.splice(0, entries.length - MAX_ENTRIES + 100);
        rowsDirty = true;
    }
}

function addOne(level, src, text, key) {
    const now = Date.now();
    const last = entries.length ? entries[entries.length - 1] : null;
    const plain = level === 'cmd' || level === 'out';
    if (last && !plain && last.level === level && last.src === src && last.msg === text && now - last.ts < 5000) {
        last.count++;                                  // fold quick repeats into "(xN)"
        last.ts = now;
    } else if (last && key && last.key === key && now - last.ts < 2000) {
        last.msg = text;                               // coalesce bursts (volume wheel, etc.)
        last.ts = now;
    } else {
        entries.push({ ts: now, level: level, src: String(src || ''), msg: text, count: 1, key: key || '' });
        trimEntries();
    }
}

function clog(level, src, msg, key) {
    const lvl = (LEVEL_RANK.hasOwnProperty(level) || level === 'cmd' || level === 'out') ? level : 'info';
    // Bound a single provider/error payload as well as the number of entries.
    const raw = String(msg == null ? '' : msg);
    const text = (raw.length > 2048 ? raw.slice(0, 2048) + '\u2026' : raw).replace(/\t/g, '    ');
    src = String(src || '').slice(0, 64);
    const parts = text.split(/\r?\n/);
    for (let i = 0; i < parts.length; i++) addOne(lvl, i === 0 ? src : '', parts[i], key);
    tailDirty = true;
    try { window.Repaint(); } catch (e) {}
}

function clearLog() {
    entries = [];
    rows = [];
    scrollTop = 0;
    tail = true;
    rowsDirty = true;
    window.Repaint();
}

function out(msg) { clog('out', '', msg); }
function outOk(msg) { clog('ok', '', msg); }
function outWarn(msg) { clog('warn', '', msg); }
function outErr(msg) { clog('error', '', msg); }

// Word wrap for a monospace font, by character count (continuation lines keep leading indent)
function wrapCols(text, cols) {
    const s0 = String(text);
    const width = Math.max(4, cols | 0);
    if (s0.length <= width) return [s0];
    const indent = Math.min((/^ */.exec(s0) || [''])[0].length, 6, width - 2);
    const lead = ' '.repeat(indent);
    const lines = [];
    let s = s0;
    while (s.length > width) {
        let cut = s.lastIndexOf(' ', width);
        if (cut <= indent) cut = width;            // no usable space: hard break
        lines.push(s.slice(0, cut).replace(/\s+$/, ''));
        s = lead + s.slice(cut).replace(/^ +/, '');
    }
    lines.push(s);
    return lines;
}

function layoutMetrics() {
    const showTime = ww >= scalePx(300);
    const showTag = ww >= scalePx(220);
    const timeCols = showTime ? 9 : 0;
    const tagCols = showTag ? TAG_COLS + 1 : 0;
    const msgX = PAD + Math.round((timeCols + tagCols) * charW);
    const cols = Math.max(12, Math.floor((ww - msgX - PAD - scalePx(10)) / charW));
    return { showTime: showTime, showTag: showTag, timeCols: timeCols, tagCols: tagCols, msgX: msgX, cols: cols };
}

function rebuildRows() {
    const lm = layoutMetrics();
    const start = rowsDirty ? 0 : Math.max(0, renderedCount - 1);
    rows.length = start ? lastRowStart : 0;
    for (let i = start; i < entries.length; i++) {
        lastRowStart = rows.length;
        const e = entries[i];
        if (!entryVisible(e)) continue;
        const text = e.msg + (e.count > 1 ? ' (x' + e.count + ')' : '');
        const parts = wrapCols(text, lm.cols);
        for (let j = 0; j < parts.length; j++) rows.push({ e: e, text: parts[j], first: j === 0 });
    }
    renderedCount = entries.length;
    tailDirty = false;
    rowsDirty = false;
}

function visibleLines() {
    const logH = Math.max(0, wh - HEADER_H - INPUT_H - scalePx(8));
    return Math.max(1, Math.floor(logH / lineH));
}

function maxScrollTop() { return Math.max(0, rows.length - visibleLines()); }

function clampScroll() {
    const max = maxScrollTop();
    if (tail) scrollTop = max;
    scrollTop = Math.max(0, Math.min(scrollTop, max));
}

function scrollBy(delta) {
    const max = maxScrollTop();
    scrollTop = Math.max(0, Math.min(max, scrollTop + delta));
    tail = scrollTop >= max;
    window.Repaint();
}

function setFontSize(next) {
    const n = Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(next)));
    if (n === fontSize) return fontSize;
    fontSize = n;
    try { window.SetProperty('footuner.consoleFontSize', fontSize); } catch (e) {}
    fMono = makeMonoFont(fontSize, false);
    fTag = makeMonoFont(fontSize, true);
    lineH = scalePx(Math.round(fontSize * 1.6));
    rowsDirty = true;
    window.Repaint();
    return fontSize;
}

function setLevelFilter(next) {
    if (LEVEL_FILTERS.indexOf(next) < 0) return false;
    levelFilter = next;
    try { window.SetProperty('footuner.consoleLevel', levelFilter); } catch (e) {}
    rowsDirty = true;
    window.Repaint();
    return true;
}

function setTextFilter(text) {
    textFilter = String(text || '').trim();
    rowsDirty = true;
    window.Repaint();
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

function isPlaying() { try { return !!fb.IsPlaying; } catch (e) { return false; } }
function isPaused() { try { return !!fb.IsPaused; } catch (e) { return false; } }

function nowParts() {
    const artist = evalTF('[%artist%]');
    const title = evalTF('[%title%]');
    let station = null;
    try { station = findStation(fb.GetNowPlaying()); } catch (e) {}
    return { artist: artist, title: title, station: station, path: evalTF('[%path%]') };
}

function cmdHelp(args) {
    const want = String(args || '').trim().toLowerCase();
    if (want) {
        const c = findCommand(want);
        if (!c) { outErr('No such command: ' + want); return; }
        out(c.usage + '  -  ' + c.desc);
        if (c.alias && c.alias.length) out('aliases: ' + c.alias.join(', '));
        return;
    }
    out('Commands (Tab completes, Up / Down recalls history):');
    for (let i = 0; i < COMMANDS.length; i++) {
        const c = COMMANDS[i];
        out('  ' + c.usage + ' '.repeat(Math.max(2, 24 - c.usage.length)) + c.desc);
    }
}

function cmdClear() { clearLog(); }

function cmdNow() {
    if (!isPlaying()) { out('Nothing is playing.'); return; }
    const n = nowParts();
    if (n.station) out('Station  ' + n.station.name + (n.station.genre ? '  (' + n.station.genre + ')' : ''));
    const track = joinTrack(n.artist, n.title);
    out('Track    ' + (track || '(no song info yet)'));
}

function cmdStatus() {
    const playing = isPlaying();
    out('State    ' + (playing ? (isPaused() ? 'PAUSED' : 'PLAYING') : 'STOPPED'));
    if (playing) {
        const n = nowParts();
        if (n.station) out('Station  ' + n.station.name);
        out('Track    ' + (joinTrack(n.artist, n.title) || '(no song info yet)'));
        if (n.path) out('Source   ' + safeUrl(n.path));
        const fmt = [evalTF('[%codec%]'), evalTF('[%bitrate%]') ? evalTF('[%bitrate%]') + ' kbps' : '', evalTF('[%samplerate%]') ? evalTF('[%samplerate%]') + ' Hz' : ''].filter(Boolean).join('  ');
        if (fmt) out('Format   ' + fmt);
        const t = evalTF('%playback_time%');
        if (t) out('Time     ' + t);
    }
    let vol = -100;
    try { vol = fb.Volume; } catch (e) {}
    out('Volume   ' + volPercent(vol) + '% (' + (Math.round(Number(vol) * 10) / 10) + ' dB)');
    out('Theme    ' + (getThemePreset() === 'warm_tube' ? 'Warm Tube' : 'Classic Slate'));
    let warns = 0, errs = 0;
    for (let i = 0; i < entries.length; i++) {
        if (entries[i].level === 'warn') warns++;
        else if (entries[i].level === 'error') errs++;
    }
    out('Log      ' + entries.length + ' lines, ' + warns + ' warnings, ' + errs + ' errors');
}

function cmdPlay() {
    if (isPlaying() && !isPaused()) { out('Already playing.'); return; }
    fb.PlayOrPause();
}

function cmdPause() {
    if (!isPlaying()) { out('Nothing is playing.'); return; }
    if (isPaused()) { out('Already paused.'); return; }
    fb.PlayOrPause();
}

function cmdStop() { FT_PRO.stopPlayback(); }
function cmdNext() { fb.Next(); }
function cmdPrev() { fb.Prev(); }

function cmdVol(args) {
    const a = String(args || '').trim().toLowerCase();
    if (!a) {
        let vol = -100;
        try { vol = fb.Volume; } catch (e) {}
        out('Volume ' + volPercent(vol) + '% (' + (Math.round(Number(vol) * 10) / 10) + ' dB)');
    } else if (a === '+' || a === 'up') {
        fb.VolumeUp();
    } else if (a === '-' || a === 'down') {
        fb.VolumeDown();
    } else if (a === 'mute') {
        fb.VolumeMute();
    } else if (/^\d{1,3}%?$/.test(a)) {
        const pct = Math.min(100, parseInt(a, 10));
        fb.Volume = pct <= 0 ? -100 : 20 * Math.log(pct / 100) / Math.LN10;
    } else {
        outErr('Usage: vol [0-100 | + | - | mute]');
    }
}

function stationMatches(query) {
    const q = String(query || '').trim().toLowerCase();
    let cat = [];
    try { cat = loadCatalog(false) || []; } catch (e) {}
    if (!q) return cat.slice();
    const byName = cat.filter((s) => s && String(s.name || '').toLowerCase().indexOf(q) >= 0);
    byName.sort((a, b) => {
        const an = String(a.name).toLowerCase(), bn = String(b.name).toLowerCase();
        const as = an === q ? 0 : (an.indexOf(q) === 0 ? 1 : 2);
        const bs = bn === q ? 0 : (bn.indexOf(q) === 0 ? 1 : 2);
        return as - bs || an.localeCompare(bn);
    });
    if (byName.length) return byName;
    return cat.filter((s) => s && String(s.genre || '').toLowerCase().indexOf(q) >= 0);
}

function stationLine(s) {
    const meta = [s.genre, [s.format, s.bitrate ? s.bitrate + 'k' : ''].filter(Boolean).join(' ')].filter(Boolean).join(' \u00b7 ');
    return '  ' + s.name + (meta ? '  (' + meta + ')' : '');
}

function cmdStations(args) {
    const q = String(args || '').trim();
    const list = stationMatches(q);
    if (!q) { out(list.length + ' stations in the catalog. Use "stations <text>" to search, "tune <name>" to play.'); return; }
    if (!list.length) { outWarn('No stations match "' + q + '".'); return; }
    out(list.length + ' match' + (list.length === 1 ? '' : 'es') + ' for "' + q + '":');
    const shown = list.slice(0, 12);
    for (let i = 0; i < shown.length; i++) out(stationLine(shown[i]));
    if (list.length > shown.length) out('  ... and ' + (list.length - shown.length) + ' more');
}

function cmdTune(args) {
    const q = String(args || '').trim();
    if (!q) { outErr('Usage: tune <station name or part of it>'); return; }
    const list = stationMatches(q);
    if (!list.length) { outWarn('No station matches "' + q + '". Try "stations ' + q + '".'); return; }
    const pick = list[0];
    clog('info', 'tune', 'Tuning ' + pick.name + (list.length > 1 ? '  (+' + (list.length - 1) + ' more match' + (list.length === 2 ? '' : 'es') + ', see "stations ' + q + '")' : ''));
    playStation(pick);
}

function cmdTheme(args) {
    const a = String(args || '').trim().toLowerCase();
    if (!a) { out('Theme: ' + (getThemePreset() === 'warm_tube' ? 'warm (Warm Tube)' : 'slate (Classic Slate)') + '. Use "theme slate" or "theme warm".'); return; }
    if (a === 'slate' || a === 'warm' || a === 'warm_tube' || a === 'warmtube') {
        applyThemePreset(a === 'slate' ? 'slate' : 'warm_tube', true);
        rowsDirty = true;
        window.Repaint();
        clog('ok', 'theme', 'Switched to ' + (a === 'slate' ? 'Classic Slate' : 'Warm Tube'));
    } else {
        outErr('Usage: theme [slate | warm]');
    }
}

function cmdLevel(args) {
    const a = String(args || '').trim().toLowerCase();
    const map = { all: 'all', info: 'all', warn: 'warn', warning: 'warn', warnings: 'warn', error: 'error', errors: 'error', err: 'error' };
    if (!a) { out('Level filter: ' + levelFilter + '. Use "level all | warn | error".'); return; }
    if (!map[a]) { outErr('Usage: level [all | warn | error]'); return; }
    setLevelFilter(map[a]);
    out('Showing ' + (map[a] === 'all' ? 'everything' : (map[a] === 'warn' ? 'warnings and errors' : 'errors only')) + '.');
}

function cmdFilter(args) {
    const a = String(args || '').trim();
    setTextFilter(a);
    out(a ? 'Showing only lines containing "' + a + '". Type "filter" alone to clear.' : 'Text filter cleared.');
}

function exportText(count) {
    const list = count > 0 ? entries.slice(-count) : entries;
    return list.map(formatEntry).join('\r\n');
}

function cmdCopy(args) {
    const n = parseInt(String(args || '').trim(), 10);
    const text = exportText(Number.isFinite(n) && n > 0 ? n : 0);
    if (!text) { out('The log is empty.'); return; }
    try { utils.SetClipboardText(text); outOk('Copied ' + (Number.isFinite(n) && n > 0 ? Math.min(n, entries.length) : entries.length) + ' lines to the clipboard.'); }
    catch (e) { outErr('Could not copy: ' + String(e)); }
}

function cmdSave() {
    if (!entries.length) { out('The log is empty.'); return; }
    try {
        ensureDir(USER_DATA_DIR);
        const p = USER_DATA_DIR + LOG_FILE;
        utils.WriteTextFile(p, exportText(0) + '\r\n');
        outOk('Saved ' + entries.length + ' lines to ' + p);
    } catch (e) {
        outErr('Could not save: ' + String(e));
    }
}

function cmdNative() {
    try { fb.ShowConsole(); outOk('Opened the foobar2000 console.'); }
    catch (e) { outErr('Could not open the foobar2000 console: ' + String(e)); }
}

function cmdEval(args) {
    const expr = String(args || '').trim();
    if (!expr) { outErr('Usage: eval <title formatting expression>   e.g. eval %codec% %bitrate%'); return; }
    if (!isPlaying()) { outWarn('Nothing is playing, so there is nothing to evaluate against.'); return; }
    const res = evalTF(expr);
    out(res ? res : '(empty)');
}

function cmdVer() {
    out('FooTuner Pro x64 v' + APP_VERSION + '  -  console panel');
}

function cmdUptime() {
    out('Console running for ' + durationText(Date.now() - START_TS));
}

const COMMANDS = [
    { name: 'help', alias: ['?', 'h'], usage: 'help [command]', desc: 'List commands, or help for one', run: cmdHelp },
    { name: 'now', alias: ['np'], usage: 'now', desc: 'Current station and track', run: cmdNow },
    { name: 'status', alias: ['st'], usage: 'status', desc: 'Playback, format, volume, theme, log summary', run: cmdStatus },
    { name: 'play', alias: [], usage: 'play', desc: 'Start or resume playback', run: cmdPlay },
    { name: 'pause', alias: [], usage: 'pause', desc: 'Pause playback', run: cmdPause },
    { name: 'stop', alias: [], usage: 'stop', desc: 'Stop playback', run: cmdStop },
    { name: 'next', alias: [], usage: 'next', desc: 'Next item in the playlist', run: cmdNext },
    { name: 'prev', alias: ['previous'], usage: 'prev', desc: 'Previous item in the playlist', run: cmdPrev },
    { name: 'vol', alias: ['volume'], usage: 'vol [0-100|+|-|mute]', desc: 'Show or set the volume', run: cmdVol },
    { name: 'stations', alias: ['ls'], usage: 'stations [text]', desc: 'Count or search catalog stations', run: cmdStations },
    { name: 'tune', alias: [], usage: 'tune <name>', desc: 'Play the best matching station', run: cmdTune },
    { name: 'theme', alias: [], usage: 'theme [slate|warm]', desc: 'Show or switch the colour theme', run: cmdTheme },
    { name: 'level', alias: [], usage: 'level [all|warn|error]', desc: 'Filter the log by severity', run: cmdLevel },
    { name: 'filter', alias: ['grep'], usage: 'filter [text]', desc: 'Only show lines containing text', run: cmdFilter },
    { name: 'eval', alias: ['tf'], usage: 'eval <expr>', desc: 'Evaluate title formatting on the playing track', run: cmdEval },
    { name: 'copy', alias: [], usage: 'copy [lines]', desc: 'Copy the log (or the last N lines)', run: cmdCopy },
    { name: 'save', alias: [], usage: 'save', desc: 'Write the log to user-data/' + LOG_FILE, run: cmdSave },
    { name: 'clear', alias: ['cls'], usage: 'clear', desc: 'Clear the log', run: cmdClear },
    { name: 'native', alias: ['fbconsole'], usage: 'native', desc: 'Open the stock foobar2000 console', run: cmdNative },
    { name: 'uptime', alias: [], usage: 'uptime', desc: 'How long this panel has been running', run: cmdUptime },
    { name: 'ver', alias: ['version'], usage: 'ver', desc: 'FooTuner Pro version', run: cmdVer },
];

function findCommand(token) {
    const t = String(token || '').toLowerCase();
    if (!t) return null;
    for (let i = 0; i < COMMANDS.length; i++) {
        if (COMMANDS[i].name === t || COMMANDS[i].alias.indexOf(t) >= 0) return COMMANDS[i];
    }
    const pref = COMMANDS.filter((c) => c.name.indexOf(t) === 0);
    return pref.length === 1 ? pref[0] : null;
}

function runLine(line) {
    const text = String(line || '').trim();
    if (!text) return;
    clog('cmd', 'cmd', text);
    const m = /^(\S+)\s*([\s\S]*)$/.exec(text);
    const cmd = findCommand(m[1]);
    if (!cmd) {
        const t = m[1].toLowerCase();
        const near = COMMANDS.filter((c) => c.name.indexOf(t.slice(0, 2)) === 0).map((c) => c.name);
        outErr('Unknown command "' + m[1] + '".' + (near.length ? ' Did you mean: ' + near.join(', ') + '?' : ' Type help.'));
        return;
    }
    try { cmd.run(m[2]); } catch (e) { outErr(cmd.name + ' failed: ' + String(e)); }
}

function completeInput() {
    if (/\s/.test(input.replace(/^\s+/, '')) || !input) return;
    const t = input.trim().toLowerCase();
    const names = [];
    for (let i = 0; i < COMMANDS.length; i++) {
        if (COMMANDS[i].name.indexOf(t) === 0) names.push(COMMANDS[i].name);
    }
    if (!names.length) return;
    if (names.length === 1) { input = names[0] + ' '; cursor = input.length; return; }
    let common = names[0];
    for (let i = 1; i < names.length; i++) {
        while (names[i].indexOf(common) !== 0) common = common.slice(0, -1);
    }
    if (common.length > t.length) { input = common; cursor = input.length; }
    out(names.join('   '));
}

// ---------------------------------------------------------------------------------------------
// Input line
// ---------------------------------------------------------------------------------------------

function setFocused(next) {
    const on = !!next;
    if (on === focused && (!on || caretTimer)) return;
    focused = on;
    caretVisible = true;
    if (caretTimer) {
        try { (window.ClearInterval || clearInterval)(caretTimer); } catch (e) {}
        caretTimer = null;
    }
    if (focused) {
        try {
            const fn = (typeof window.SetInterval === 'function') ? window.SetInterval : setInterval;
            caretTimer = fn(() => { caretVisible = !caretVisible; window.Repaint(); }, 530);
        } catch (e) {}
    }
    window.Repaint();
}

function insertText(s) {
    const t = String(s || '');
    if (!t) return;
    input = input.slice(0, cursor) + t + input.slice(cursor);
    cursor += t.length;
    caretVisible = true;
    window.Repaint();
}

function loadHistory() {
    try {
        const raw = JSON.parse(String(window.GetProperty('footuner.consoleHistory', '[]')));
        if (Array.isArray(raw)) cmdHist = raw.filter((s) => typeof s === 'string').slice(-MAX_HISTORY);
    } catch (e) { cmdHist = []; }
    histIdx = cmdHist.length;
}

function pushHistory(line) {
    if (!line || cmdHist[cmdHist.length - 1] === line) { histIdx = cmdHist.length; return; }
    cmdHist.push(line);
    if (cmdHist.length > MAX_HISTORY) cmdHist = cmdHist.slice(-MAX_HISTORY);
    histIdx = cmdHist.length;
    try { window.SetProperty('footuner.consoleHistory', JSON.stringify(cmdHist)); } catch (e) {}
}

function recallHistory(dir) {
    if (!cmdHist.length) return;
    if (histIdx === cmdHist.length) draft = input;
    histIdx = Math.max(0, Math.min(cmdHist.length, histIdx + dir));
    input = histIdx === cmdHist.length ? draft : cmdHist[histIdx];
    cursor = input.length;
    window.Repaint();
}

function submitInput() {
    const line = input;
    input = '';
    cursor = 0;
    draft = '';
    pushHistory(line.trim());
    tail = true;
    runLine(line);
}

// ---------------------------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------------------------

function levelColor(level) {
    if (level === 'error') return THEME.danger;
    if (level === 'warn') return THEME.amber;
    if (level === 'ok') return THEME.accent;
    if (level === 'cmd') return THEME.info;
    return THEME.textMuted;
}

function messageColor(level) {
    if (level === 'error') return THEME.danger;
    if (level === 'warn') return THEME.amber;
    if (level === 'ok') return THEME.accent;
    if (level === 'out') return THEME.textSecondary;
    return THEME.textPrimary;
}

function layoutRects() {
    const bw = scalePx(26), bh = scalePx(22), cw = scalePx(40);
    const by = Math.floor((HEADER_H - bh) / 2);
    const showBtns = ww >= scalePx(200);
    if (!showBtns) { rects.minus = rects.plus = rects.clear = null; }
    else {
        const plusX = Math.max(10, ww - bw - 10);
        const minusX = Math.max(10, plusX - bw - 4);
        const clearX = Math.max(10, minusX - cw - 8);
        rects.plus = rect(plusX, by, bw, bh);
        rects.minus = rect(minusX, by, bw, bh);
        rects.clear = rect(clearX, by, cw, bh);
    }
    const lw = scalePx(96), lh = scalePx(22);
    rects.latest = rect(Math.max(8, ww - lw - scalePx(18)), wh - INPUT_H - lh - scalePx(8), lw, lh);
}

function measure(gr) {
    let w = 7;
    try { w = gr.CalcTextWidth('MMMMMMMMMM', fMono) / 10; } catch (e) {}
    w = Math.max(4, w);
    const key = ww + 'x' + wh + '|' + fontSize + '|' + w + '|' + levelFilter + '|' + textFilter;
    if (Math.abs(w - charW) > 0.01) charW = w;
    if (key !== rowsKey) { rowsKey = key; rowsDirty = true; }
}

function drawButton(gr, r, label, key) {
    if (!r) return;
    const hot = hotBtn === key;
    drawBevelButton(gr, r.x, r.y, r.w, r.h,
        hot ? THEME.surface3 : THEME.surface2,
        hot ? THEME.textSecondary : THEME.border, downBtn === key, null);
    gr.GdiDrawText(label, fBtn, hot ? THEME.textPrimary : THEME.textSecondary, r.x, r.y, r.w, r.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
}

function drawHeader(gr) {
    gr.SetSmoothingMode(0);
    const titleW = scalePx(76);
    gr.GdiDrawText('CONSOLE', fSec, THEME.textSecondary, 12, scalePx(10), titleW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);

    const limit = rects.clear ? rects.clear.x - 8 : ww - 12;
    const subX = 12 + titleW;
    if (limit - subX > scalePx(40)) {
        const bits = [entries.length + ' lines'];
        if (levelFilter !== 'all') bits.push(levelFilter === 'warn' ? 'WARN+' : 'ERRORS');
        if (textFilter) bits.push('/' + textFilter + '/');
        const warnish = levelFilter !== 'all' || !!textFilter;
        gr.GdiDrawText(bits.join(' \u00b7 '), fSub, warnish ? THEME.amber : THEME.textMuted, subX, scalePx(10), limit - subX, scalePx(24),
            DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
    }
    drawButton(gr, rects.clear, 'CLR', 'clear');
    drawButton(gr, rects.minus, 'A-', 'minus');
    drawButton(gr, rects.plus, 'A+', 'plus');
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);
}

function drawLog(gr) {
    const logTop = HEADER_H;
    const logH = Math.max(0, wh - HEADER_H - INPUT_H);
    if (logH <= 4) return;
    gr.FillSolidRect(0, logTop, ww, logH, THEME.canvas);

    if (rowsDirty || tailDirty) rebuildRows();
    clampScroll();

    const lm = layoutMetrics();
    const flags = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
    const vis = visibleLines();
    const clipped = safePushClip(gr, 0, logTop, ww, logH);
    try {
        const y0 = logTop + scalePx(6);
        const timeW = Math.round(8 * charW) + 2;
        const tagW = Math.round(TAG_COLS * charW) + 2;
        const msgW = Math.max(20, ww - lm.msgX - PAD);
        if (!rows.length) {
            const text = entries.length ? 'No lines match the current filter.' : 'Nothing logged yet.';
            gr.GdiDrawText(text, fMono, THEME.textMuted, PAD, y0, Math.max(20, ww - PAD * 2), lineH, flags);
        }
        for (let i = 0; i < vis; i++) {
            const r = rows[scrollTop + i];
            if (!r) break;
            const y = y0 + i * lineH;
            const e = r.e;
            if (r.first) {
                if (lm.showTime) gr.GdiDrawText(clockText(e.ts), fMono, THEME.textMuted, PAD, y, timeW, lineH, flags);
                if (lm.showTag && e.src) gr.GdiDrawText(e.src.slice(0, TAG_COLS), fTag, levelColor(e.level), PAD + Math.round(lm.timeCols * charW), y, tagW, lineH, flags);
            }
            gr.GdiDrawText(r.text, fMono, messageColor(e.level), lm.msgX, y, msgW, lineH, flags);
        }
    } finally {
        if (clipped) safePopClip(gr, clipped);
    }

    // Scrollbar thumb
    if (rows.length > vis) {
        const trackH = logH - scalePx(8);
        panelScroll.draw(gr, ww, logTop + scalePx(4), trackH, vis, rows.length, scrollTop);
    }

    // Jump-to-newest button while scrolled up
    if (!tail && rows.length > vis) drawButton(gr, rects.latest, '\u2193 LATEST', 'latest');
}

function drawInput(gr) {
    const y = wh - INPUT_H;
    gr.FillSolidRect(0, y, ww, INPUT_H, THEME.surface2);
    gr.FillSolidRect(0, y, ww, 1, focused ? THEME.accentDim : THEME.border);

    const flags = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;
    const promptW = Math.round(2 * charW);
    gr.GdiDrawText('>', fTag, THEME.accent, PAD, y, promptW, INPUT_H, flags);

    const textX = PAD + promptW;
    const cols = Math.max(4, Math.floor((ww - textX - PAD) / charW));
    let start = 0;
    if (cursor >= cols) start = cursor - cols + 1;
    const view = input.slice(start, start + cols);
    if (!input && !focused) {
        gr.GdiDrawText('Click here and type a command (try help)', fMono, THEME.textMuted, textX, y, Math.max(20, ww - textX - PAD), INPUT_H, flags | DT_END_ELLIPSIS);
    } else if (view) {
        gr.GdiDrawText(view, fMono, THEME.textPrimary, textX, y, Math.max(20, ww - textX - PAD), INPUT_H, flags);
    }
    if (focused && caretVisible) {
        const cx = textX + Math.round((cursor - start) * charW);
        const ch = Math.min(INPUT_H - scalePx(10), lineH);
        gr.FillSolidRect(cx, y + Math.floor((INPUT_H - ch) / 2), 2, ch, THEME.accent);
    }
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    layoutRects();
    rowsDirty = true;
}

const panelScroll = FT_PRO.createScrollbar(value => {
    scrollTop = value;
    tail = scrollTop >= maxScrollTop();
});

function on_paint(gr) {
    panelScroll.reset();
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < HEADER_H + INPUT_H + 10) return;
    layoutRects();
    measure(gr);
    drawHeader(gr);
    drawLog(gr);
    drawInput(gr);
}

// ---------------------------------------------------------------------------------------------
// Mouse and keyboard
// ---------------------------------------------------------------------------------------------

function hitButton(x, y) {
    if (inRect(rects.clear, x, y)) return 'clear';
    if (inRect(rects.minus, x, y)) return 'minus';
    if (inRect(rects.plus, x, y)) return 'plus';
    if (!tail && rows.length > visibleLines() && inRect(rects.latest, x, y)) return 'latest';
    return '';
}

function on_mouse_move(x, y) {
    if (panelScroll.move(x, y)) return;
    const hb = hitButton(x, y);
    if (hb !== hotBtn) {
        hotBtn = hb;
        window.SetCursor(hb ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    panelScroll.up();
    downBtn = '';
    if (hotBtn) {
        hotBtn = '';
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (panelScroll.down(x, y)) return;
    setFocused(true);
    downBtn = hitButton(x, y);
    if (downBtn) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    if (panelScroll.up()) return;
    const was = downBtn;
    downBtn = '';
    if (!was) return;
    if (was !== hitButton(x, y)) { window.Repaint(); return; }
    if (was === 'minus') setFontSize(fontSize - 1);
    else if (was === 'plus') setFontSize(fontSize + 1);
    else if (was === 'clear') clearLog();
    else if (was === 'latest') { tail = true; clampScroll(); window.Repaint(); }
}

function on_mouse_wheel(step) {
    scrollBy(-step * 3);
}

function on_mouse_rbtn_up(x, y) {
    const has = entries.length > 0;
    const m = FT_MENU.create();
    m.AppendMenuItem(has ? 0 : 1, 1, 'Copy Log');
    m.AppendMenuItem(has ? 0 : 1, 2, 'Save Log to user-data...');
    m.AppendMenuItem(has ? 0 : 1, 3, 'Clear Log');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(levelFilter === 'all' ? MF_CHECKED : 0, 10, 'Show Everything');
    m.AppendMenuItem(levelFilter === 'warn' ? MF_CHECKED : 0, 11, 'Show Warnings and Errors');
    m.AppendMenuItem(levelFilter === 'error' ? MF_CHECKED : 0, 12, 'Show Errors Only');
    m.AppendMenuItem(textFilter ? 0 : 1, 13, 'Clear Text Filter');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(fontSize < FONT_MAX ? 0 : 1, 4, 'Increase Font Size (A+)');
    m.AppendMenuItem(fontSize > FONT_MIN ? 0 : 1, 5, 'Decrease Font Size (A-)');
    m.AppendMenuItem(fontSize !== FONT_DEFAULT ? 0 : 1, 6, 'Reset Font Size');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 7, 'Open foobar2000 Console');
    m.AppendMenuItem(0, 8, 'Configure Console Panel...');
    m.show(x, y, '', (c) => {
        if (c === 1) cmdCopy('');
        else if (c === 2) cmdSave();
        else if (c === 3) clearLog();
        else if (c === 10) setLevelFilter('all');
        else if (c === 11) setLevelFilter('warn');
        else if (c === 12) setLevelFilter('error');
        else if (c === 13) setTextFilter('');
        else if (c === 4) setFontSize(fontSize + 1);
        else if (c === 5) setFontSize(fontSize - 1);
        else if (c === 6) setFontSize(FONT_DEFAULT);
        else if (c === 7) cmdNative();
        else if (c === 8) window.ShowConfigure();
    });
    return true;
}

function on_focus(is_focused) {
    setFocused(is_focused);
}

function on_char(code) {
    if (typeof code !== 'number' || code < 32 || code === 127) return;
    insertText(String.fromCharCode(code));
}

function on_key_down(vkey) {
    const ctrl = (typeof utils.IsKeyPressed === 'function') ? !!utils.IsKeyPressed(0x11) : false;
    caretVisible = true;
    switch (vkey) {
        case 13: submitInput(); return;                                                    // Enter
        case 27: input = ''; cursor = 0; histIdx = cmdHist.length; window.Repaint(); return; // Esc
        case 9: completeInput(); window.Repaint(); return;                                 // Tab
        case 8:                                                                            // Backspace
            if (cursor > 0) {
                const from = ctrl ? input.slice(0, cursor).replace(/\s*\S+\s*$/, '').length : cursor - 1;
                input = input.slice(0, from) + input.slice(cursor);
                cursor = from;
                window.Repaint();
            }
            return;
        case 46:                                                                           // Delete
            if (cursor < input.length) { input = input.slice(0, cursor) + input.slice(cursor + 1); window.Repaint(); }
            return;
        case 37: cursor = Math.max(0, cursor - 1); window.Repaint(); return;              // Left
        case 39: cursor = Math.min(input.length, cursor + 1); window.Repaint(); return;   // Right
        case 38: recallHistory(-1); return;                                                // Up
        case 40: recallHistory(1); return;                                                 // Down
        case 36:                                                                           // Home
            if (ctrl) { tail = false; scrollTop = 0; window.Repaint(); } else { cursor = 0; window.Repaint(); }
            return;
        case 35:                                                                           // End
            if (ctrl) { tail = true; clampScroll(); window.Repaint(); } else { cursor = input.length; window.Repaint(); }
            return;
        case 33: scrollBy(-Math.max(1, visibleLines() - 1)); return;                       // Page Up
        case 34: scrollBy(Math.max(1, visibleLines() - 1)); return;                        // Page Down
        default: break;
    }
    if (ctrl && vkey === 76) { clearLog(); return; }                                       // Ctrl+L
    if (ctrl && vkey === 85) { input = input.slice(cursor); cursor = 0; window.Repaint(); return; }   // Ctrl+U
    if (ctrl && vkey === 86) {                                                             // Ctrl+V
        try { insertText(String(utils.GetClipboardText() || '').split(/\r?\n/)[0]); } catch (e) {}
    }
}

// ---------------------------------------------------------------------------------------------
// Event feeds
// ---------------------------------------------------------------------------------------------

function on_playback_starting(cmd, is_paused) {
    clog('info', 'play', is_paused ? 'Starting (paused)' : 'Starting playback');
}

function on_playback_new_track(metadb) {
    const artist = evalTF('[%artist%]', metadb);
    const title = evalTF('[%title%]', metadb);
    const path = evalTF('[%path%]', metadb);
    const track = joinTrack(artist, title);
    const key = path + '|' + track;
    if (key === lastTrackKey) return;
    lastTrackKey = key;
    lastIcy = track;
    let station = null;
    try { station = findStation(metadb); } catch (e) {}
    if (station) clog('info', 'play', 'Station: ' + station.name);
    if (track) clog('info', 'play', 'Track: ' + track);
    if (/^https?:\/\//i.test(path)) clog('info', 'stream', safeUrl(path));
    else if (!track && path) clog('info', 'play', path);
}

function on_playback_dynamic_info_track() {
    const track = joinTrack(evalTF('[%artist%]'), evalTF('[%title%]'));
    if (!track || track === lastIcy) return;
    lastIcy = track;
    clog('info', 'icy', track);
}

function on_playback_pause(state) {
    clog('info', 'play', state ? 'Paused' : 'Resumed');
}

function on_playback_stop(reason) {
    if (reason === 0 || reason === 3) FT_PRO.supersedePlayback();
    if (reason === 2) return;                  // starting another track
    lastTrackKey = '';
    lastIcy = '';
    if (reason === 1) clog('warn', 'play', 'Stream ended (end of stream or connection dropped)');
    else clog('info', 'play', 'Stopped');
}

function on_locations_added(taskId, handles) { FT_PRO.handleLocationsAdded(taskId, handles); }

function on_volume_change(val) {
    clog('info', 'vol', 'Volume ' + volPercent(val) + '% (' + (Math.round(Number(val) * 10) / 10) + ' dB)', 'vol');
}

function levelForNotice(text) {
    return /fail|error|could not|couldn't|unable|unreachable|timed? out|no song info|not found/i.test(String(text)) ? 'warn' : 'info';
}

function parseJson(data) {
    try { return (typeof data === 'string') ? JSON.parse(data) : data; } catch (e) { return null; }
}

function on_notify_data(name, data) {
    if (name === 'footuner_play_intent') { FT_PRO.supersedePlayback(); return; }
    if (name === 'footuner_backup') { FT_PRO.noteBackup(data); return; }
    if (name === 'footuner_theme_changed') {
        applyThemePreset(data, false);
        rowsDirty = true;
        window.Repaint();
        clog('info', 'theme', 'Theme is now ' + (String(data) === 'warm_tube' ? 'Warm Tube' : 'Classic Slate'));
    } else if (name === 'footuner_console') {
        const obj = parseJson(data);
        if (obj && typeof obj === 'object' && obj.msg !== undefined) clog(String(obj.level || 'info').toLowerCase(), String(obj.src || 'app'), obj.msg);
        else if (data !== undefined && data !== null && String(data).length) clog('info', 'app', String(data));
    } else if (name === 'notify') {
        const t = String(data || '');
        if (t) clog(levelForNotice(t), 'notify', t);
    } else if (name === 'tunein') {
        const t = String(data || '');
        if (t) clog(levelForNotice(t), 'tunein', t);
    } else if (name === 'footuner_identified_track') {
        const o = parseJson(data);
        if (o && (o.artist || o.title)) {
            clog('ok', 'id', joinTrack(o.artist, o.title) + (o.source ? '  [' + o.source + ']' : ''));
        }
    } else if (name === 'footuner_lyrics') {
        const o = parseJson(data);
        if (!o || !o.state || o.state === 'idle') return;
        const song = joinTrack(o.artist, o.title);
        if (o.state === 'searching') clog('info', 'lyrics', 'Looking up: ' + song);
        else if (o.state === 'found') clog('ok', 'lyrics', 'Found: ' + song);
        else if (o.state === 'missing') clog('info', 'lyrics', 'None found: ' + song);
        else if (o.state === 'error') clog('warn', 'lyrics', 'Lyrics site unreachable');
    } else if (name === 'footuner_reload_stations') {
        clog('info', 'stations', 'Station catalog reloaded');
    }
}

function on_script_unload() {
    if (caretTimer) {
        try { (window.ClearInterval || clearInterval)(caretTimer); } catch (e) {}
        caretTimer = null;
    }
}

// Public API for code that shares this script context (tests, future panels)
const FT_CONSOLE = {
    log: clog,
    info: (src, msg) => clog('info', src, msg),
    ok: (src, msg) => clog('ok', src, msg),
    warn: (src, msg) => clog('warn', src, msg),
    error: (src, msg) => clog('error', src, msg),
    clear: clearLog,
    run: runLine,
    entries: () => entries.slice(),
};

// ---------------------------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------------------------

loadHistory();
clog('ok', 'console', 'FooTuner Pro console v' + APP_VERSION + ' ready. Type help for commands.');
clog('info', 'console', 'Events from before this panel was opened are not shown.');
if (isPlaying()) {
    try { on_playback_new_track(fb.GetNowPlaying()); } catch (e) {}
}

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'console', host: true });
