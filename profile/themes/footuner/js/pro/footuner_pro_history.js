'use strict';

// FooTuner Pro x64 — Modern Dark Session Track History Timeline + 1-Click YouTube Lookup & Export
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, scalePx, makeFont, makeMonoFont, drawBevelButton, applyThemePreset,
    safePushClip, safePopClip, createPaintCache, saveJsonFile, loadJsonFile, evalTF,
    findStation, ensureDir, openUrlExternal, youtubeSearchUrl, openSpotifySearch, splitIcyArtistTitle, isStationNameArtist, classifyRadioMeta,
    loadWatchlist, addWatchEntry, removeWatchEntry, matchWatchlist, STATIONS_DIR,
} = FT_PRO;

const HISTORY_FILE = STATIONS_DIR + 'session_history.json';
const MAX_HISTORY_ENTRIES = 500;
ensureDir(STATIONS_DIR);

let ww = 0, wh = 0;
let entries = [], clearedHistory = null, visibleCache = null;
let focusedSong = null, actionTip = null, tipLabel = '';
let playCounts = new Map();
let logStats = { total: 0, unique: 0, topArtist: '', topArtistCount: 0, topSongs: [], topArtists: [] };
let filterText = '';
let timeFilterMin = -1;
let timeFilterLabel = '';
let chartsMode = false;
let scrollY = 0;
let hotIdx = -1;
let hotYtIdx = -1, hotSpIdx = -1;
let hotExport = false;
let hotWatch = false;
let hotCharts = false;
let downTarget = '';
let downEntry = null; // the log can get a new song on top before the button is released
let lastMouseX = -1;
let lastMouseY = -1;
let lastKey = '';

const HEADER_H = scalePx(44);
const STATS_H = scalePx(24);
const LIST_TOP = HEADER_H + STATS_H;
const ROW_H = scalePx(62);
const CHART_ROW_H = scalePx(34);

const fSec = makeMonoFont(11, true);
const fTitle = makeFont(12.5, true);
const fSub = makeFont(11, false);
const fTime = makeMonoFont(10.5, false);
const fBtn = makeMonoFont(10.5, true);

let exportRect = { x: 0, y: scalePx(10), w: scalePx(58), h: scalePx(24) };
let watchRect = { x: 0, y: scalePx(10), w: scalePx(54), h: scalePx(24) };
let chartsRect = { x: 0, y: scalePx(10), w: scalePx(40), h: scalePx(24) };

// Everything without hover states; the hovered row and buttons are drawn on top
const baseCache = createPaintCache((gr) => paintBase(gr));
function repaintAll() {
    baseCache.invalidate();
    window.Repaint();
}

function parseHHMMToMin(s) {
    const m = String(s || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return -1;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return -1;
    return hh * 60 + mm;
}

function setTimeFilter(hhmm) {
    const mins = parseHHMMToMin(hhmm);
    if (mins < 0) {
        timeFilterMin = -1;
        timeFilterLabel = '';
    } else {
        timeFilterMin = mins;
        timeFilterLabel = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
    }
    scrollY = 0;
    clampScroll();
    repaintAll();
}

function toggleChartsMode() {
    chartsMode = !chartsMode;
    scrollY = 0;
    clampScroll();
    repaintAll();
}

function rebuildPlayCounts() {
    visibleCache = null;
    playCounts = new Map();
    const songMeta = new Map();
    const artistCounts = new Map();
    const artistLabels = new Map();
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const k = entryKey(e.artist, e.title);
        playCounts.set(k, (playCounts.get(k) || 0) + 1);
        if (!songMeta.has(k)) songMeta.set(k, { artist: e.artist, title: e.title });
        const ak = String(e.artist || '').trim().toLowerCase();
        if (ak && ak !== 'internet radio' && ak !== 'unknown') {
            artistCounts.set(ak, (artistCounts.get(ak) || 0) + 1);
            if (!artistLabels.has(ak)) artistLabels.set(ak, e.artist);
        }
    }
    const topSongs = [];
    for (const [k, cnt] of playCounts.entries()) {
        const meta = songMeta.get(k);
        topSongs.push({ artist: meta.artist, title: meta.title, count: cnt });
    }
    topSongs.sort((a, b) => b.count - a.count);

    const topArtists = [];
    for (const [ak, cnt] of artistCounts.entries()) {
        topArtists.push({ artist: artistLabels.get(ak), count: cnt });
    }
    topArtists.sort((a, b) => b.count - a.count);

    logStats = {
        total: entries.length,
        unique: playCounts.size,
        topArtist: topArtists.length ? topArtists[0].artist : '',
        topArtistCount: topArtists.length ? topArtists[0].count : 0,
        topSongs: topSongs.slice(0, 10),
        topArtists: topArtists.slice(0, 10),
    };
}

function computeLogStats() {
    return logStats;
}

function getPlayCount(artist, title) {
    return playCounts.get(entryKey(artist, title)) || 0;
}

function getVisibleEntries() {
    if (visibleCache && visibleCache.source === entries && visibleCache.count === entries.length &&
        visibleCache.query === filterText && visibleCache.minute === timeFilterMin) return visibleCache.rows;
    let list = entries;
    if (timeFilterMin >= 0) {
        list = list.filter((e) => {
            const m = parseHHMMToMin(e.time);
            if (m < 0) return false;
            const diff = Math.abs(m - timeFilterMin);
            return Math.min(diff, 1440 - diff) <= 30;
        });
    }
    if (filterText) {
        const q = filterText.toLowerCase();
        list = list.filter((e) =>
            String(e.title || '').toLowerCase().includes(q)
            || String(e.artist || '').toLowerCase().includes(q)
            || String(e.station || '').toLowerCase().includes(q)
        );
    }
    visibleCache = { source: entries, count: entries.length, query: filterText, minute: timeFilterMin, rows: list };
    return list;
}

let historyUnreadable = false;
function loadHistory() {
    try {
        const arr = loadJsonFile(HISTORY_FILE, Array.isArray);
        if (arr) entries = arr.slice(0, MAX_HISTORY_ENTRIES);
    } catch (e) {
        historyUnreadable = true; // the file is there: never save over it
    }
    rebuildPlayCounts();
}

function saveHistory(rows = entries) {
    if (!historyUnreadable) {
        try {
            ensureDir(STATIONS_DIR);
            if (saveJsonFile(HISTORY_FILE, JSON.stringify(rows.slice(0, MAX_HISTORY_ENTRIES), null, 2))) return true;
        } catch (e) {}
    }
    window.NotifyOthers('notify', 'Could not save History. Check folder permissions and free space.');
    return false;
}

function replaceHistory(rows) {
    if (!saveHistory(rows)) return false;
    entries = rows;
    lastKey = rows.length ? entryKey(rows[0].artist, rows[0].title) : '';
    focusedSong = null;
    hotIdx = hotSpIdx = hotYtIdx = -1;
    scrollY = 0;
    rebuildPlayCounts();
    repaintAll();
    return true;
}

function clearHistory() {
    const previous = entries;
    if (!previous.length || !replaceHistory([])) return false;
    clearedHistory = previous;
    window.NotifyOthers('notify', 'History cleared. Right-click History to undo.');
    return true;
}

function undoClearHistory() {
    if (!clearedHistory || !replaceHistory(entries.concat(clearedHistory).slice(0, MAX_HISTORY_ENTRIES))) return false;
    clearedHistory = null;
    return true;
}

function exportHistoryToFile(format) {
    if (!entries.length) {
        try { window.NotifyOthers('notify', 'Track history is empty'); } catch (e) {}
        return null;
    }
    const now = new Date();
    const stamp = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const isCsv = (format === 'csv');
    const dest = STATIONS_DIR + 'track_history_' + stamp + (isCsv ? '.csv' : '.txt');
    let body = '';
    if (isCsv) {
        const q = (v) => {
            const s = String(v || '').replace(/\r?\n/g, ' ');
            return /[",]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
        };
        const lines = ['Time,Artist,Title,Station'];
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            lines.push([q(e.time), q(e.artist), q(e.title), q(e.station)].join(','));
        }
        body = lines.join('\r\n') + '\r\n';
    } else {
        const lines = ['# FooTuner Pro x64 — Detected Radio Track History (' + stamp + ')'];
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            lines.push('[' + (e.time || '--:--') + '] ' + (e.artist || 'Unknown') + ' - ' + (e.title || 'Unknown') + '  (' + (e.station || 'Stream') + ')');
        }
        body = lines.join('\r\n') + '\r\n';
    }
    try {
        ensureDir(STATIONS_DIR);
        utils.WriteTextFile(dest, body, false);
        window.NotifyOthers('notify', 'Exported ' + entries.length + ' tracks -> ' + (isCsv ? 'track_history_' + stamp + '.csv' : 'track_history_' + stamp + '.txt'));
        return dest;
    } catch (e) {
        return null;
    }
}

function entryKey(artist, title) {
    return (String(artist || '').trim() + '|' + String(title || '').trim()).toLowerCase();
}

// "Artist - Title", or just the title when the station did not name the artist
function songLabel(e) { return [e.artist, e.title].filter(Boolean).join(' - '); }

function spotifyTrackUrl(value) {
    const match = /^(?:https:\/\/open\.spotify\.com\/track\/|spotify:track:)([A-Za-z0-9]{22})(?:[?#].*)?$/i.exec(String(value || '').trim());
    return match ? 'https://open.spotify.com/track/' + match[1] : '';
}

function recordTrackEntry(effArtist, effTitle, stationName, link) {
    const a = String(effArtist || '').trim();
    const t = String(effTitle || '').trim();
    if (!a && !t) return false;
    const key = entryKey(a, t);
    const spotifyUrl = spotifyTrackUrl(link);
    if (spotifyUrl && entries.length && entryKey(entries[0].artist, entries[0].title) === key && !entries[0].spotifyUrl) {
        entries[0].spotifyUrl = spotifyUrl;
        saveHistory();
        repaintAll();
    }
    if (key === lastKey) return false;
    if (entries.length > 0 && entryKey(entries[0].artist, entries[0].title) === key) {
        lastKey = key;
        return false;
    }
    lastKey = key;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    entries.unshift({
        time: hh + ':' + mm,
        title: t || (stationName || 'Unknown Track'),
        artist: a,
        station: stationName || 'Stream',
        ...(spotifyUrl ? { spotifyUrl } : {}),
    });
    if (entries.length > MAX_HISTORY_ENTRIES) entries.length = MAX_HISTORY_ENTRIES;
    rebuildPlayCounts();
    saveHistory();
    repaintAll();
    return true;
}

function recordCurrentTrack() {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const st = findStation(np);
    let artist = evalTF('[%artist%]').trim();
    let title = evalTF('[%title%]').trim();
    if (!title && !artist) return;

    // Smart ICY "Artist - Title" split for streams that pack both into %title% (rejects station bumpers/callsigns)
    if (!artist && title) {
        const split = splitIcyArtistTitle(artist, title, st ? st.name : '');
        artist = split.artist;
        title = split.title;
    }

    // Filter out ad breaks, station idents, and station-name slogans
    if (classifyRadioMeta(artist, title, st ? st.name : '') !== 'song') return;
    if (artist && st && isStationNameArtist(artist, st.name)) return;

    // Filter out station bumpers/taglines and raw URLs on live radio streams when stream hasn't sent an artist tag
    if (!artist) {
        const rawPath = String(np.Path || evalTF('[%path%]', np) || '');
        if (/^https?:\/\//i.test(title) || /^https?:\/\//i.test(rawPath)) return;
        if (st && st.name) {
            const tl = title.toLowerCase();
            const sl = st.name.trim().toLowerCase();
            if (sl && (tl === sl || tl.indexOf(sl) === 0 || sl.indexOf(tl) === 0)) {
                return;
            }
        }
    }

    const effTitle = title || (st ? st.name : 'Unknown Track');
    recordTrackEntry(artist, effTitle, st ? st.name : 'Stream');
}

function buildChartRows() {
    const rows = [];
    if (logStats.topSongs.length) {
        rows.push({ kind: 'sec', label: 'TOP SONGS' });
        const maxS = Math.max(1, logStats.topSongs[0].count);
        for (let i = 0; i < logStats.topSongs.length; i++) {
            const s = logStats.topSongs[i];
            rows.push({ kind: 'song', rank: i + 1, label: songLabel(s), filter: s.artist || s.title, count: s.count, ratio: s.count / maxS });
        }
    }
    if (logStats.topArtists.length) {
        rows.push({ kind: 'sec', label: 'TOP ARTISTS' });
        const maxA = Math.max(1, logStats.topArtists[0].count);
        for (let i = 0; i < logStats.topArtists.length; i++) {
            const a = logStats.topArtists[i];
            rows.push({ kind: 'artist', rank: i + 1, label: a.artist, filter: a.artist, count: a.count, ratio: a.count / maxA });
        }
    }
    return rows;
}

function clampScroll() {
    const viewH = Math.max(0, wh - LIST_TOP);
    const totalH = chartsMode ? (buildChartRows().length * CHART_ROW_H) : (getVisibleEntries().length * ROW_H);
    const maxS = Math.max(0, totalH - viewH);
    scrollY = Math.max(0, Math.min(maxS, scrollY));
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    const expW = scalePx(54);
    const watW = scalePx(52);
    const topW = scalePx(38);
    const btnH = scalePx(24);
    const by = Math.floor((HEADER_H - btnH) / 2);
    exportRect = { x: Math.max(10, ww - expW - 10), y: by, w: expW, h: btnH };
    watchRect = { x: Math.max(10, exportRect.x - watW - 5), y: by, w: watW, h: btnH };
    chartsRect = { x: Math.max(10, watchRect.x - topW - 5), y: by, w: topW, h: btnH };
    clampScroll();
}

function getRowMetrics(i, visCount) {
    const viewH = Math.max(0, wh - LIST_TOP);
    const total = (typeof visCount === 'number') ? visCount : getVisibleEntries().length;
    const hasScroll = total * ROW_H > viewH;
    const ry = LIST_TOP + i * ROW_H - scrollY;
    const cx = 8, cy = ry + 4, cw = Math.max(24, ww - (hasScroll ? 22 : 16)), ch = ROW_H - 8;
    const showYt = cw >= scalePx(160);
    const ytW = showYt ? scalePx(30) : 0;
    const ytH = scalePx(24);
    const ytRect = showYt ? { idx: i, x: cx + cw - ytW - 6, y: cy + Math.floor((ch - ytH) / 2), w: ytW, h: ytH } : null;
    const spW = cw >= scalePx(275) ? scalePx(62) : scalePx(30);
    const spRight = ytRect ? ytRect.x - scalePx(4) : cx + cw - 6;
    const spRect = cw >= scalePx(110) ? { x: spRight - spW, y: cy + Math.floor((ch - ytH) / 2), w: spW, h: ytH } : null;
    const actionsW = spRect ? cx + cw - spRect.x : 0;
    return { ry, cx, cy, cw, ch, showYt, ytW, ytRect, spRect, actionsW };
}

const panelScroll = FT_PRO.createScrollbar(value => {
    scrollY = value;
    baseCache.invalidate();
});

function on_paint(gr) {
    baseCache.paint(gr, ww, wh);
    panelScroll.reset();
    if (ww < 60 || wh < 60) return;
    drawHeaderButtons(gr, true);

    const viewH = wh - LIST_TOP;
    if (viewH <= 10) return;
    const rows = chartsMode ? buildChartRows() : getVisibleEntries();
    if (!rows.length) return;
    const totalH = rows.length * (chartsMode ? CHART_ROW_H : ROW_H);
    if (rows[hotIdx]) {
        const clipped = safePushClip(gr, 0, LIST_TOP, ww, viewH);
        try {
            if (chartsMode) drawChartRow(gr, rows, hotIdx, true);
            else drawEntry(gr, rows, hotIdx, true);
        } finally {
            safePopClip(gr, clipped);
        }
    }
    if (totalH > viewH) panelScroll.draw(gr, ww, LIST_TOP, viewH, viewH, totalH, scrollY);
}

// The title and the TOP, WATCH and EXPORT buttons. hotOnly draws just the hovered button.
function drawHeaderButtons(gr, hotOnly) {
    const watchCount = loadWatchlist(false).length;
    const showExport = ww >= scalePx(190);
    const showWatch = ww >= scalePx(245);
    const showCharts = ww >= scalePx(295);
    if (!hotOnly) {
        const titleRight = showCharts ? (chartsRect.x - 8) : (showWatch ? (watchRect.x - 8) : (showExport ? (exportRect.x - 8) : (ww - 10)));
        const titleW = Math.max(20, titleRight - 14);
        const hdrLabel = chartsMode ? 'AIRPLAY CHARTS' : (filterText ? ('LOG: ' + filterText) : (timeFilterLabel ? ('AT ~' + timeFilterLabel) : 'BROADCAST LOG'));
        gr.GdiDrawText(hdrLabel, fSec, (chartsMode || filterText || timeFilterLabel) ? THEME.amber : THEME.textSecondary, 12, scalePx(10), titleW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
    }
    if (showCharts && (!hotOnly || hotCharts)) {
        drawBevelButton(
            gr,
            chartsRect.x, chartsRect.y, chartsRect.w, chartsRect.h,
            chartsMode ? THEME.surfaceActive : (hotOnly ? THEME.surface3 : THEME.surface2),
            chartsMode ? THEME.accent : (hotOnly ? THEME.textSecondary : THEME.border),
            chartsMode,
            chartsMode ? THEME.accent : null
        );
        gr.GdiDrawText('TOP', fBtn, chartsMode ? THEME.accent : (hotOnly ? THEME.textPrimary : THEME.textSecondary), chartsRect.x, chartsRect.y, chartsRect.w, chartsRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    if (showWatch && (!hotOnly || hotWatch)) {
        drawBevelButton(
            gr,
            watchRect.x, watchRect.y, watchRect.w, watchRect.h,
            hotOnly ? THEME.surface3 : (watchCount ? THEME.surfaceActive : THEME.surface2),
            watchCount ? THEME.amber : (hotOnly ? THEME.textSecondary : THEME.border),
            false,
            watchCount ? THEME.amber : null
        );
        gr.GdiDrawText(watchCount ? ('\u2605 ' + watchCount) : 'WATCH', fBtn, watchCount ? THEME.amber : (hotOnly ? THEME.textPrimary : THEME.textSecondary), watchRect.x, watchRect.y, watchRect.w, watchRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    if (showExport && (!hotOnly || hotExport)) {
        drawBevelButton(
            gr,
            exportRect.x, exportRect.y, exportRect.w, exportRect.h,
            hotOnly ? THEME.surface3 : THEME.surface2,
            hotOnly ? THEME.textSecondary : THEME.border,
            false,
            null
        );
        gr.GdiDrawText('EXPORT', fBtn, hotOnly ? THEME.textPrimary : THEME.textSecondary, exportRect.x, exportRect.y, exportRect.w, exportRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
}

function paintBase(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;

    const vis = getVisibleEntries();

    // 1. Header drawn ONCE cleanly (Title + TOP + WATCH + EXPORT buttons)
    gr.SetSmoothingMode(0);
    drawHeaderButtons(gr, false);
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.borderSoft);

    // 2. Slim "Today in Numbers" Stats Strip
    gr.FillSolidRect(0, HEADER_H, ww, STATS_H, THEME.canvas);
    const statsParts = [logStats.total + ' PLAYS', logStats.unique + ' UNIQUE'];
    if (logStats.topArtist) statsParts.push('TOP: ' + logStats.topArtist);
    gr.GdiDrawText(statsParts.join(' \u00B7 '), fBtn, THEME.textMuted, 12, HEADER_H, Math.max(20, ww - 24), STATS_H, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    gr.FillSolidRect(0, LIST_TOP - 1, ww, 1, THEME.border);

    const viewH = wh - LIST_TOP;
    if (viewH <= 10) return;

    if (chartsMode) {
        const cRows = buildChartRows();
        if (!cRows.length) {
            gr.GdiDrawText('Listen to radio tracks to build local Top 10 charts', fSub, THEME.textSecondary, 12, LIST_TOP + scalePx(24), Math.max(20, ww - 24), scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
            return;
        }
        const clippedC = safePushClip(gr, 0, LIST_TOP, ww, viewH);
        try {
            for (let i = 0; i < cRows.length; i++) drawChartRow(gr, cRows, i, false);
        } finally {
            safePopClip(gr, clippedC);
        }
        return;
    }

    if (!vis.length) {
        const emptyMsg = filterText ? ('No log matches for "' + filterText + '"') : (timeFilterLabel ? ('No tracks near ' + timeFilterLabel) : 'Detected radio tracks appear here');
        gr.GdiDrawText(emptyMsg, fSub, THEME.textSecondary, 12, LIST_TOP + scalePx(24), Math.max(20, ww - 24), scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
        return;
    }

    const start = Math.max(0, Math.floor(scrollY / ROW_H));
    const end = Math.min(vis.length - 1, Math.ceil((scrollY + viewH) / ROW_H));

    // 3. Clipped scrollable list
    const clipped = safePushClip(gr, 0, LIST_TOP, ww, viewH);
    try {
        for (let i = start; i <= end; i++) drawEntry(gr, vis, i, false);
    } finally {
        safePopClip(gr, clipped);
    }
}

function drawChartRow(gr, rows, i, isHot) {
    const r = rows[i];
    const hasScroll = rows.length * CHART_ROW_H > wh - LIST_TOP;
    const barMaxW = Math.max(40, ww - (hasScroll ? 28 : 20));
    const ry = LIST_TOP + i * CHART_ROW_H - scrollY;
    if (ry + CHART_ROW_H < LIST_TOP || ry > wh) return;
    if (r.kind === 'sec') {
        gr.GdiDrawText(r.label, fSec, THEME.amber, 12, ry + 4, barMaxW, CHART_ROW_H - 8, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    } else {
        const bx = 10, bw = barMaxW, bh = CHART_ROW_H - 6, by = ry + 3;
        gr.FillSolidRect(bx, by, bw, bh, isHot ? THEME.surface2 : THEME.surface1);
        gr.DrawRect(bx, by, bw - 1, bh - 1, 1, isHot ? THEME.textMuted : THEME.borderSoft);
        const fillW = Math.max(4, Math.round((bw - 4) * r.ratio));
        gr.FillSolidRect(bx + 2, by + bh - 4, fillW, 2, r.kind === 'song' ? THEME.accent : THEME.amber);
        const cntStr = '\u00D7' + r.count;
        const cntW = scalePx(32);
        gr.GdiDrawText(r.rank + '. ' + r.label, fSub, THEME.textPrimary, bx + 8, by, Math.max(20, bw - cntW - 14), bh - 3, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        gr.GdiDrawText(cntStr, fBtn, r.kind === 'song' ? THEME.accent : THEME.amber, bx + bw - cntW - 6, by, cntW, bh - 3, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    }
}

function drawEntry(gr, vis, i, isHot) {
    const e = vis[i];
    const rm = getRowMetrics(i, vis.length);
    if (rm.ry + ROW_H < LIST_TOP || rm.ry > wh) return;
    const { cx, cy, cw, ch, ytRect, spRect, actionsW } = rm;
    const isTop = (i === 0 && !filterText && !timeFilterLabel);
    const isWatched = !!matchWatchlist(e.artist, e.title);
    const plays = getPlayCount(e.artist, e.title);
    gr.SetSmoothingMode(0);
    gr.FillSolidRect(cx, cy, cw, ch, isTop ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1));
    gr.DrawRect(cx, cy, cw - 1, ch - 1, 1, isWatched ? THEME.amber : (isTop ? THEME.accent : (isHot ? THEME.textMuted : THEME.borderSoft)));
    if (isWatched) gr.FillSolidRect(cx, cy, 3, ch, THEME.amber);
    else if (isTop) gr.FillSolidRect(cx, cy, 3, ch, THEME.accent);

    if (focusedSong === e) gr.DrawRect(cx + 2, cy + 2, cw - 5, ch - 5, scalePx(2), THEME.accent);
    const timeW = scalePx(40);
    const cntLabel = plays > 1 ? ('\u00D7' + plays) : '';
    const cntW = cntLabel ? scalePx(26) : 0;
    const showTime = cw - actionsW >= scalePx(100) + cntW;
    const rightMetaW = (showTime ? timeW + cntW + 4 : 0) + actionsW;
    const rowTitleW = Math.max(16, cw - rightMetaW - 18);

    const displayTitle = isWatched ? ('\u2605 ' + e.title) : e.title;
    gr.GdiDrawText(displayTitle, fTitle, isWatched ? THEME.amber : (isTop ? THEME.accent : THEME.textPrimary), cx + 10, cy + scalePx(6), rowTitleW, scalePx(20), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (showTime) {
        const timeX = cx + cw - actionsW - timeW - 5;
        gr.GdiDrawText(e.time, fTime, THEME.textMuted, timeX, cy + scalePx(6), timeW, scalePx(20), DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
        if (cntLabel) {
            gr.GdiDrawText(cntLabel, fBtn, THEME.amber, timeX - cntW - 2, cy + scalePx(6), cntW, scalePx(20), DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
        }
    }
    if (ytRect) {
        const ytHot = isHot && hotYtIdx === i;
        drawBevelButton(gr, ytRect.x, ytRect.y, ytRect.w, ytRect.h, ytHot ? THEME.surface3 : THEME.surface2, ytHot ? THEME.danger : THEME.border, false, null);
        gr.GdiDrawText('YT', fBtn, ytHot ? THEME.textPrimary : THEME.textSecondary, ytRect.x, ytRect.y, ytRect.w, ytRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    if (spRect) {
        const hot = isHot && hotSpIdx === i;
        const { x, y, w, h } = spRect;
        drawBevelButton(gr, x, y, w, h, hot ? THEME.surface3 : THEME.surface2, hot ? THEME.accent : THEME.border, false, null);
        gr.GdiDrawText(w >= scalePx(60) ? 'Spotify' : 'SP', fBtn, THEME.accent, x, y, w, h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    const subW = Math.max(16, cw - actionsW - 20);
    gr.GdiDrawText([e.artist, e.station].filter(Boolean).join('  \u00B7  '), fSub, THEME.textSecondary, cx + 10, cy + scalePx(29), subW, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
}

function rowAt(y) {
    if (y < LIST_TOP) return -1;
    if (chartsMode) {
        const cRows = buildChartRows();
        const idx = Math.floor((y - LIST_TOP + scrollY) / CHART_ROW_H);
        return (idx >= 0 && idx < cRows.length && cRows[idx].kind !== 'sec') ? idx : -1;
    }
    const vis = getVisibleEntries();
    const idx = Math.floor((y - LIST_TOP + scrollY) / ROW_H);
    return (idx >= 0 && idx < vis.length) ? idx : -1;
}

function ytIdxAt(x, y, spotify = false) {
    if (chartsMode) return -1;
    const idx = rowAt(y);
    if (idx < 0) return -1;
    const metrics = getRowMetrics(idx);
    const r = spotify ? metrics.spRect : metrics.ytRect;
    if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return idx;
    return -1;
}

function inExportRect(x, y) {
    return ww >= scalePx(190) && x >= exportRect.x && x <= exportRect.x + exportRect.w && y >= exportRect.y && y <= exportRect.y + exportRect.h;
}

function inWatchRect(x, y) {
    return ww >= scalePx(245) && x >= watchRect.x && x <= watchRect.x + watchRect.w && y >= watchRect.y && y <= watchRect.y + watchRect.h;
}

function inChartsRect(x, y) {
    return ww >= scalePx(295) && x >= chartsRect.x && x <= chartsRect.x + chartsRect.w && y >= chartsRect.y && y <= chartsRect.y + chartsRect.h;
}

function showWatchlistMenu(x, y) {
    try {
        const list = loadWatchlist(true);
        const m = FT_MENU.create();
        m.AppendMenuItem(0, 1, '+ Add Artist or Track to Watchlist...');
        if (list.length) {
            m.AppendMenuItem(0x800, 0, '');
            for (let i = 0; i < Math.min(list.length, 25); i++) {
                m.AppendMenuItem(0, 100 + i, 'Remove: ' + list[i]);
            }
        }
        m.show(x, y, '', (c) => {
        if (c === 1) {
            const term = utils.InputBox(window.ID, 'Artist or song title to alert when it airs on any station:', 'FooTuner Pro - Watchlist Alert', '', true);
            if (term && String(term).trim()) {
                if (addWatchEntry(term)) window.NotifyOthers('notify', 'Watching: ' + String(term).trim());
                repaintAll();
            }
        } else if (c >= 100 && c < 100 + list.length) {
            const rem = list[c - 100];
            removeWatchEntry(rem);
            window.NotifyOthers('notify', 'Removed watch: ' + rem);
            repaintAll();
        }
    
        });} catch (e) {}
}

function lookupHistoryYouTube(idx) {
    const e = getVisibleEntries()[idx];
    if (!e) return false;
    const url = youtubeSearchUrl(e.artist, e.title);
    if (!url) return false;
    const ok = openUrlExternal(url);
    if (ok) window.NotifyOthers('notify', 'YouTube: ' + songLabel(e));
    return ok;
}

function lookupHistorySpotify(idx) {
    const e = getVisibleEntries()[idx];
    if (!e) return false;
    const link = spotifyTrackUrl(e.spotifyUrl);
    const ok = (link && openUrlExternal(link)) || openSpotifySearch(e.artist, e.title);
    if (ok) window.NotifyOthers('notify', 'Spotify: ' + songLabel(e));
    return ok;
}

function historyTip(text) {
    if (tipLabel === text) return;
    tipLabel = text;
    try {
        if (!actionTip) actionTip = window.CreateTooltip();
        if (text) { actionTip.Text = text; actionTip.Activate(); }
        else actionTip.Deactivate();
    } catch (e) {}
}

function on_mouse_move(x, y) {
    if (panelScroll.move(x, y)) return;
    lastMouseX = x;
    lastMouseY = y;
    const inExp = inExportRect(x, y);
    const inWat = inWatchRect(x, y);
    const inCh = inChartsRect(x, y);
    const idx = rowAt(y);
    const metrics = !chartsMode && idx >= 0 ? getRowMetrics(idx) : null;
    const hit = r => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    const spI = metrics && hit(metrics.spRect) ? idx : -1;
    const ytI = metrics && hit(metrics.ytRect) ? idx : -1;
    historyTip(spI >= 0 ? (spotifyTrackUrl(getVisibleEntries()[idx].spotifyUrl) ? 'Open track on Spotify' : 'Search Spotify by artist and title') :
        (ytI >= 0 ? 'Search YouTube' : ''));
    if (inExp !== hotExport || inWat !== hotWatch || inCh !== hotCharts || spI !== hotSpIdx || ytI !== hotYtIdx || idx !== hotIdx) {
        hotExport = inExp;
        hotWatch = inWat;
        hotCharts = inCh;
        hotSpIdx = spI;
        hotYtIdx = ytI;
        hotIdx = idx;
        window.SetCursor((inExp || inWat || inCh || ytI >= 0 || idx >= 0) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    historyTip('');
    panelScroll.up();
    lastMouseX = -1;
    lastMouseY = -1;
    downTarget = '';
    if (hotIdx !== -1 || hotYtIdx !== -1 || hotExport || hotWatch || hotCharts) {
        hotIdx = -1;
        hotSpIdx = -1;
        hotYtIdx = -1;
        hotExport = false;
        hotWatch = false;
        hotCharts = false;
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (panelScroll.down(x, y)) return;
    if (inChartsRect(x, y)) { downTarget = 'charts'; return; }
    if (inWatchRect(x, y)) { downTarget = 'watch'; return; }
    if (inExportRect(x, y)) { downTarget = 'export'; return; }
    downEntry = getVisibleEntries()[rowAt(y)];
    const ytI = ytIdxAt(x, y);
    if (ytIdxAt(x, y, true) >= 0) { downTarget = 'spotify'; return; }
    if (ytI >= 0) { downTarget = 'yt:' + ytI; return; }
    const idx = rowAt(y);
    downTarget = idx >= 0 ? ('row:' + idx) : '';
}

function on_mouse_lbtn_up(x, y) {
    if (panelScroll.up()) return;
    const wasTarget = downTarget;
    downTarget = '';
    if (!wasTarget) return;
    if (wasTarget === 'charts' && inChartsRect(x, y)) {
        toggleChartsMode();
        return;
    }
    if (wasTarget === 'watch' && inWatchRect(x, y)) {
        showWatchlistMenu(watchRect.x, watchRect.y + watchRect.h);
        return;
    }
    if (wasTarget === 'export' && inExportRect(x, y)) {
        exportHistoryToFile('txt');
        return;
    }
    const ytI = ytIdxAt(x, y);
    if (wasTarget === 'spotify') {
        if (ytIdxAt(x, y, true) >= 0) lookupHistorySpotify(getVisibleEntries().indexOf(downEntry));
        return;
    }
    if (ytI >= 0 && wasTarget === ('yt:' + ytI)) {
        lookupHistoryYouTube(getVisibleEntries().indexOf(downEntry));
        return;
    }
    const idx = rowAt(y);
    if (chartsMode && idx >= 0 && wasTarget === ('row:' + idx)) {
        const cRows = buildChartRows();
        if (cRows[idx] && cRows[idx].filter) {
            filterText = cRows[idx].filter;
            chartsMode = false;
            scrollY = 0;
            clampScroll();
            repaintAll();
        }
        return;
    }
    const vis = getVisibleEntries();
    if (idx >= 0 && idx < vis.length && wasTarget === ('row:' + idx)) {
        const e = downEntry;
        try {
            utils.SetClipboardText(songLabel(e));
            window.NotifyOthers('notify', 'Copied: ' + songLabel(e));
        } catch (err) {}
    }
}

// Keep focus attached to the song if a new recognition arrives.
function on_key_down(key) {
    if (chartsMode) return;
    const rows = getVisibleEntries();
    if (!rows.length) return;
    let index = rows.indexOf(focusedSong);
    if (key === 27) { focusedSong = null; repaintAll(); return; }
    if (key === 13 || key === 83 || key === 89) {
        if (index < 0) return;
        if (key === 89) lookupHistoryYouTube(index);
        else lookupHistorySpotify(index);
        return;
    }
    if (key === 36) index = 0;
    else if (key === 35) index = rows.length - 1;
    else if (key === 38 || key === 40) index = Math.max(0, Math.min(rows.length - 1, index + (key === 40 ? 1 : -1)));
    else return;
    focusedSong = rows[index];
    const height = Math.max(ROW_H, wh - LIST_TOP);
    scrollY = Math.max((index + 1) * ROW_H - height, Math.min(scrollY, index * ROW_H));
    clampScroll();
    repaintAll();
}

function on_mouse_wheel(step) {
    const before = scrollY;
    scrollY -= step * ROW_H;
    clampScroll();
    if (scrollY === before) return;
    if (lastMouseY >= 0) {
        on_mouse_move(lastMouseX, lastMouseY);
    }
    repaintAll();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowAt(y);
    const vis = getVisibleEntries();
    const row = (!chartsMode && idx >= 0 && idx < vis.length) ? vis[idx] : null;
    const m = FT_MENU.create();
    if (row) {
        m.AppendMenuItem(0, 1, 'Copy Artist - Title');
        m.AppendMenuItem(0, 4, 'Search on YouTube');
        m.AppendMenuItem(0, 13, spotifyTrackUrl(row.spotifyUrl) ? 'Open track on Spotify' : 'Search on Spotify');
        if (row.artist) m.AppendMenuItem(0, 7, 'Watch Artist "' + row.artist + '" (Alert)');
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(chartsMode ? 8 : 0, 12, 'Top 10 Airplay Charts (Songs & Artists)');
    m.AppendMenuItem(0, 8, filterText ? ('Filter History ("' + filterText + '")...') : 'Filter History...');
    m.AppendMenuItem(0, 11, timeFilterLabel ? ('Jump to Time (~' + timeFilterLabel + ')...') : 'Jump to Time (What Played At HH:MM)...');
    if (filterText || timeFilterLabel) m.AppendMenuItem(0, 9, 'Clear Active Filters');
    m.AppendMenuItem(0, 10, 'Manage Watchlist Alerts...');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 5, 'Export Track History (.txt)');
    m.AppendMenuItem(0, 6, 'Export Track History (.csv)');
    m.AppendMenuItem(0x800, 0, '');
    if (clearedHistory) m.AppendMenuItem(0, 14, 'Undo Clear History');
    m.AppendMenuItem(entries.length ? 0 : 1, 2, 'Clear History');
    m.AppendMenuItem(0, 3, 'Configure History Panel...');
    m.show(x, y, '', (c) => {
    if (c === 1 && row) {
        try { utils.SetClipboardText(songLabel(row)); } catch (e) {}
    } else if (c === 4 && row) {
        lookupHistoryYouTube(getVisibleEntries().indexOf(row));
    } else if (c === 13 && row) {
        lookupHistorySpotify(getVisibleEntries().indexOf(row));
    } else if (c === 7 && row) {
        if (addWatchEntry(row.artist)) window.NotifyOthers('notify', 'Watching artist: ' + row.artist);
        repaintAll();
    } else if (c === 8) {
        try {
            const q = utils.InputBox(window.ID, 'Filter broadcast log by artist, title, or station (blank to clear):', 'FooTuner Pro - Filter History', filterText, true);
            filterText = String(q || '').trim();
            scrollY = 0;
            clampScroll();
            repaintAll();
        } catch (e) {}
    } else if (c === 12) {
        toggleChartsMode();
    } else if (c === 11) {
        try {
            const t = utils.InputBox(window.ID, 'Enter time (HH:MM, 24-hour) to show tracks around that minute (blank to clear):', 'What Played At...', timeFilterLabel, true);
            setTimeFilter(t);
        } catch (e) {}
    } else if (c === 9) {
        filterText = '';
        setTimeFilter('');
    } else if (c === 10) {
        showWatchlistMenu(x, y);
    } else if (c === 5) {
        exportHistoryToFile('txt');
    } else if (c === 6) {
        exportHistoryToFile('csv');
    } else if (c === 2) {
        clearHistory();
    } else if (c === 14) {
        undoClearHistory();
    } else if (c === 3) {
        window.ShowConfigure();
    }
    });
    return true;
}

function on_playback_new_track() { recordCurrentTrack(); }
function on_playback_dynamic_info_track() { recordCurrentTrack(); }

function on_notify_data(name, info) {
    if (name === 'footuner_backup') { FT_PRO.noteBackup(info); return; }
    if (name === 'footuner_watchlist_changed') {
        repaintAll();
        return;
    }
    if (name === 'footuner_theme_changed') {
        applyThemePreset(info, false);
        repaintAll();
        return;
    }
    if (name !== 'footuner_identified_track' || !info) return;
    try {
        const data = (typeof info === 'string') ? JSON.parse(info) : info;
        if (!data || (!data.artist && !data.title)) return;
        recordTrackEntry(data.artist, data.title, data.station || 'Stream', data.spotifyUrl);
    } catch (e) {}
}

loadHistory();
recordCurrentTrack();

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'history', host: true });
