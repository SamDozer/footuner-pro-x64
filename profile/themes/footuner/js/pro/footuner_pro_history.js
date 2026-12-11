'use strict';

// FooTuner Pro x64 — Modern Dark Session Track History Timeline + 1-Click YouTube Lookup & Export
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, scalePx, makeFont, makeMonoFont, drawBevelButton,
    safePushClip, safePopClip, evalTF,
    findStation, ensureDir, openUrlExternal, youtubeSearchUrl, splitIcyArtistTitle, isStationNameArtist, STATIONS_DIR,
} = FT_PRO;

const HISTORY_FILE = STATIONS_DIR + 'session_history.json';
ensureDir(STATIONS_DIR);

let ww = 0, wh = 0;
let entries = [];
let scrollY = 0;
let hotIdx = -1;
let hotYtIdx = -1;
let hotExport = false;
let downTarget = '';
let lastMouseX = -1;
let lastMouseY = -1;
let lastKey = '';

const HEADER_H = scalePx(44);
const ROW_H = scalePx(62);

const fSec = makeMonoFont(11, true);
const fTitle = makeFont(12.5, true);
const fSub = makeFont(11, false);
const fTime = makeMonoFont(10.5, false);
const fBtn = makeMonoFont(9.5, true);

let exportRect = { x: 0, y: scalePx(10), w: scalePx(58), h: scalePx(24) };

function loadHistory() {
    try {
        if (utils.FileTest(HISTORY_FILE, 'e')) {
            const raw = String(utils.ReadTextFile(HISTORY_FILE) || '').replace(/^\uFEFF/, '');
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) entries = arr.slice(0, 150);
        }
    } catch (e) {}
}

function saveHistory() {
    try {
        ensureDir(STATIONS_DIR);
        utils.WriteTextFile(HISTORY_FILE, JSON.stringify(entries.slice(0, 150), null, 2), false);
    } catch (e) {}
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

function recordTrackEntry(effArtist, effTitle, stationName) {
    const a = String(effArtist || '').trim();
    const t = String(effTitle || '').trim();
    if (!a && !t) return false;
    const key = entryKey(a, t);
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
        artist: a || (stationName || 'Internet Radio'),
        station: stationName || 'Stream',
    });
    if (entries.length > 150) entries.length = 150;
    saveHistory();
    window.Repaint();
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

    // "Station Name - slogan" sent as artist and title is not a song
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
    const effArtist = artist || (st ? st.name : 'Internet Radio');
    recordTrackEntry(effArtist, effTitle, st ? st.name : 'Stream');
}

function clampScroll() {
    const viewH = Math.max(0, wh - HEADER_H);
    const maxS = Math.max(0, entries.length * ROW_H - viewH);
    scrollY = Math.max(0, Math.min(maxS, scrollY));
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    const expW = scalePx(58);
    const expH = scalePx(24);
    exportRect = { x: Math.max(10, ww - expW - 10), y: Math.floor((HEADER_H - expH) / 2), w: expW, h: expH };
    clampScroll();
}

function getRowMetrics(i) {
    const viewH = Math.max(0, wh - HEADER_H);
    const hasScroll = entries.length * ROW_H > viewH;
    const ry = HEADER_H + i * ROW_H - scrollY;
    const cx = 8, cy = ry + 4, cw = Math.max(24, ww - (hasScroll ? 22 : 16)), ch = ROW_H - 8;
    const showYt = cw >= scalePx(160);
    const ytW = showYt ? scalePx(30) : 0;
    const ytH = scalePx(22);
    const ytRect = showYt ? { idx: i, x: cx + cw - ytW - 6, y: cy + Math.floor((ch - ytH) / 2), w: ytW, h: ytH } : null;
    return { ry, cx, cy, cw, ch, showYt, ytW, ytRect };
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;

    // 1. Header drawn ONCE cleanly (Title + count + 1-click EXPORT .txt button)
    gr.SetSmoothingMode(0);
    const showExport = ww >= scalePx(190);
    const countRight = showExport ? (exportRect.x - 8) : (ww - 10);
    const countW = ww >= scalePx(160) ? scalePx(52) : 0;
    const titleW = Math.max(20, countRight - countW - 14);
    gr.GdiDrawText('BROADCAST LOG', fSec, THEME.textSecondary, 12, scalePx(10), titleW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
    if (countW > 0) {
        gr.GdiDrawText(String(entries.length), fSec, THEME.amber, countRight - countW, scalePx(10), countW, scalePx(24), DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    }
    if (showExport) {
        drawBevelButton(
            gr,
            exportRect.x, exportRect.y, exportRect.w, exportRect.h,
            hotExport ? THEME.surface3 : THEME.surface2,
            hotExport ? THEME.textSecondary : THEME.border,
            false,
            null
        );
        gr.GdiDrawText('EXPORT', fBtn, hotExport ? THEME.textPrimary : THEME.textSecondary, exportRect.x, exportRect.y, exportRect.w, exportRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;
    if (!entries.length) {
        gr.GdiDrawText('Detected radio tracks appear here', fSub, THEME.textSecondary, 12, HEADER_H + scalePx(24), Math.max(20, ww - 24), scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
        return;
    }

    const start = Math.max(0, Math.floor(scrollY / ROW_H));
    const end = Math.min(entries.length - 1, Math.ceil((scrollY + viewH) / ROW_H));
    const hasScroll = entries.length * ROW_H > viewH;

    // 2. Clipped scrollable list (zero header bleed, zero double-overdraw)
    const clipped = safePushClip(gr, 0, HEADER_H, ww, viewH);
    try {
        for (let i = start; i <= end; i++) {
            const e = entries[i];
            const rm = getRowMetrics(i);
            if (rm.ry + ROW_H < HEADER_H || rm.ry > wh) continue;
            const { cx, cy, cw, ch, showYt, ytW, ytRect } = rm;
            const isTop = (i === 0);
            const isHot = (i === hotIdx);
            gr.SetSmoothingMode(0);
            gr.FillSolidRect(cx, cy, cw, ch, isTop ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1));
            gr.DrawRect(cx, cy, cw - 1, ch - 1, 1, isTop ? THEME.accent : (isHot ? THEME.textMuted : THEME.borderSoft));
            if (isTop) gr.FillSolidRect(cx, cy, 3, ch, THEME.accent);

            const timeW = scalePx(40);
            const rightMetaW = (cw >= 80 ? (timeW + 4) : 0) + (showYt ? (ytW + 6) : 0);
            const rowTitleW = Math.max(16, cw - rightMetaW - 18);

            gr.GdiDrawText(e.title, fTitle, isTop ? THEME.accent : THEME.textPrimary, cx + 10, cy + scalePx(6), rowTitleW, scalePx(20), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            if (cw >= 80) {
                const timeX = showYt ? (cx + cw - ytW - timeW - 10) : (cx + cw - timeW - 8);
                gr.GdiDrawText(e.time, fTime, THEME.textMuted, timeX, cy + scalePx(6), timeW, scalePx(20), DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
            }
            if (ytRect) {
                const ytHot = (hotYtIdx === i);
                drawBevelButton(gr, ytRect.x, ytRect.y, ytRect.w, ytRect.h, ytHot ? THEME.surface3 : THEME.surface2, ytHot ? THEME.danger : THEME.border, false, null);
                gr.GdiDrawText('YT', fBtn, ytHot ? THEME.textPrimary : THEME.textSecondary, ytRect.x, ytRect.y, ytRect.w, ytRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            }

            const subW = Math.max(16, cw - (showYt ? (ytW + 22) : 20));
            gr.GdiDrawText(e.artist + '  \u00B7  ' + e.station, fSub, THEME.textSecondary, cx + 10, cy + scalePx(29), subW, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    } finally {
        safePopClip(gr, clipped);
    }

    if (hasScroll) {
        const totalH = entries.length * ROW_H;
        const thumbH = Math.max(24, Math.min(viewH, Math.round((viewH / totalH) * viewH)));
        const thumbY = HEADER_H + Math.round((scrollY / Math.max(1, totalH - viewH)) * Math.max(0, viewH - thumbH));
        gr.FillSolidRect(ww - 7, thumbY, 4, thumbH, THEME.textMuted);
    }
}

function rowAt(y) {
    if (y < HEADER_H) return -1;
    const idx = Math.floor((y - HEADER_H + scrollY) / ROW_H);
    return (idx >= 0 && idx < entries.length) ? idx : -1;
}

function ytIdxAt(x, y) {
    const idx = rowAt(y);
    if (idx < 0) return -1;
    const r = getRowMetrics(idx).ytRect;
    if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return idx;
    return -1;
}

function inExportRect(x, y) {
    return ww >= scalePx(190) && x >= exportRect.x && x <= exportRect.x + exportRect.w && y >= exportRect.y && y <= exportRect.y + exportRect.h;
}

function lookupHistoryYouTube(idx) {
    const e = entries[idx];
    if (!e) return false;
    const url = youtubeSearchUrl(e.artist, e.title);
    if (!url) return false;
    const ok = openUrlExternal(url);
    if (ok) window.NotifyOthers('notify', 'YouTube: ' + e.artist + ' - ' + e.title);
    return ok;
}

function on_mouse_move(x, y) {
    lastMouseX = x;
    lastMouseY = y;
    const inExp = inExportRect(x, y);
    const ytI = ytIdxAt(x, y);
    const idx = rowAt(y);
    if (inExp !== hotExport || ytI !== hotYtIdx || idx !== hotIdx) {
        hotExport = inExp;
        hotYtIdx = ytI;
        hotIdx = idx;
        window.SetCursor((inExp || ytI >= 0 || idx >= 0) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    lastMouseX = -1;
    lastMouseY = -1;
    downTarget = '';
    if (hotIdx !== -1 || hotYtIdx !== -1 || hotExport) {
        hotIdx = -1;
        hotYtIdx = -1;
        hotExport = false;
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (inExportRect(x, y)) { downTarget = 'export'; return; }
    const ytI = ytIdxAt(x, y);
    if (ytI >= 0) { downTarget = 'yt:' + ytI; return; }
    const idx = rowAt(y);
    downTarget = idx >= 0 ? ('row:' + idx) : '';
}

function on_mouse_lbtn_up(x, y) {
    const wasTarget = downTarget;
    downTarget = '';
    if (!wasTarget) return;
    if (wasTarget === 'export' && inExportRect(x, y)) {
        exportHistoryToFile('txt');
        return;
    }
    const ytI = ytIdxAt(x, y);
    if (ytI >= 0 && wasTarget === ('yt:' + ytI)) {
        lookupHistoryYouTube(ytI);
        return;
    }
    const idx = rowAt(y);
    if (idx >= 0 && wasTarget === ('row:' + idx)) {
        const e = entries[idx];
        try {
            utils.SetClipboardText(e.artist + ' - ' + e.title);
            window.NotifyOthers('notify', 'Copied: ' + e.artist + ' - ' + e.title);
        } catch (err) {}
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * ROW_H;
    clampScroll();
    if (lastMouseY >= 0) {
        hotIdx = rowAt(lastMouseY);
        hotYtIdx = ytIdxAt(lastMouseX, lastMouseY);
    }
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowAt(y);
    const m = window.CreatePopupMenu();
    if (idx >= 0) {
        m.AppendMenuItem(0, 1, 'Copy Artist - Title');
        m.AppendMenuItem(0, 4, 'Search on YouTube');
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 5, 'Export Track History (.txt)');
    m.AppendMenuItem(0, 6, 'Export Track History (.csv)');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 2, 'Clear History');
    m.AppendMenuItem(0, 3, 'Configure History Panel...');
    const c = m.TrackPopupMenu(x, y);
    if (c === 1 && idx >= 0) {
        try { utils.SetClipboardText(entries[idx].artist + ' - ' + entries[idx].title); } catch (e) {}
    } else if (c === 4 && idx >= 0) {
        lookupHistoryYouTube(idx);
    } else if (c === 5) {
        exportHistoryToFile('txt');
    } else if (c === 6) {
        exportHistoryToFile('csv');
    } else if (c === 2) {
        entries = [];
        lastKey = '';
        saveHistory();
        window.Repaint();
    } else if (c === 3) {
        window.ShowConfigure();
    }
    return true;
}

function on_playback_new_track() { recordCurrentTrack(); }
function on_playback_dynamic_info_track() { recordCurrentTrack(); }

function on_notify_data(name, info) {
    if (name !== 'footuner_identified_track' || !info) return;
    try {
        const data = (typeof info === 'string') ? JSON.parse(info) : info;
        if (!data || (!data.artist && !data.title)) return;
        recordTrackEntry(data.artist, data.title, data.station || 'Stream');
    } catch (e) {}
}

loadHistory();
recordCurrentTrack();
