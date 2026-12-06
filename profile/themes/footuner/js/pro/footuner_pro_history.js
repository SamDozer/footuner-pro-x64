'use strict';

// FooTuner Pro x64 — Modern Dark Session Track History Timeline
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, makeFont, makeMonoFont,
    safePushClip, safePopClip, evalTF,
    findStation, ensureDir,
} = FT_PRO;

const HISTORY_FILE = fb.FoobarPath + 'user-data\\stations\\session_history.json';
ensureDir(fb.FoobarPath + 'user-data\\stations\\');

let ww = 0, wh = 0;
let entries = [];
let scrollY = 0;
let hotIdx = -1;
let downIdx = -1;
let lastMouseY = -1;
let lastKey = '';

const HEADER_H = 40;
const ROW_H = 54;

const fSec = makeMonoFont(9.5, true);
const fTitle = makeFont(11, true);
const fSub = makeFont(9.5, false);
const fTime = makeMonoFont(9, false);

function loadHistory() {
    try {
        if (utils.FileTest(HISTORY_FILE, 'e')) {
            const arr = JSON.parse(utils.ReadTextFile(HISTORY_FILE));
            if (Array.isArray(arr)) entries = arr.slice(0, 150);
        }
    } catch (e) {}
}

function saveHistory() {
    try {
        utils.WriteTextFile(HISTORY_FILE, JSON.stringify(entries.slice(0, 150), null, 2), true);
    } catch (e) {}
}

function entryKey(artist, title) {
    return (String(artist || '').trim() + '|' + String(title || '').trim()).toLowerCase();
}

function recordCurrentTrack() {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const st = findStation(np);
    const artist = evalTF('[%artist%]').trim();
    const title = evalTF('[%title%]').trim();
    if (!title && !artist) return;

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
    const key = entryKey(effArtist, effTitle);
    if (key === lastKey) return;
    if (entries.length > 0 && entryKey(entries[0].artist, entries[0].title) === key) {
        lastKey = key;
        return;
    }
    lastKey = key;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    entries.unshift({
        time: hh + ':' + mm,
        title: effTitle,
        artist: effArtist,
        station: st ? st.name : 'Stream',
    });
    if (entries.length > 150) entries.length = 150;
    saveHistory();
    window.Repaint();
}

function clampScroll() {
    const viewH = Math.max(0, wh - HEADER_H);
    const maxS = Math.max(0, entries.length * ROW_H - viewH);
    scrollY = Math.max(0, Math.min(maxS, scrollY));
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    clampScroll();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;

    // 1. Header drawn ONCE cleanly
    gr.SetSmoothingMode(0);
    gr.GdiDrawText('BROADCAST LOG', fSec, THEME.textMuted, 12, 10, Math.max(20, ww - 80), 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(entries.length + ' tracks', fTime, THEME.textMuted, ww - 72, 10, 60, 20, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;
    if (!entries.length) {
        gr.GdiDrawText('Tracks will appear here as you listen', fSub, THEME.textMuted, 12, HEADER_H + 24, Math.max(20, ww - 24), 24, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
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
            const ry = HEADER_H + i * ROW_H - scrollY;
            if (ry + ROW_H < HEADER_H || ry > wh) continue;
            const cx = 8, cy = ry + 4, cw = Math.max(24, ww - (hasScroll ? 22 : 16)), ch = ROW_H - 8;
            const isTop = (i === 0);
            const isHot = (i === hotIdx);
            gr.SetSmoothingMode(0);
            gr.FillSolidRect(cx, cy, cw, ch, isTop ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1));
            gr.DrawRect(cx, cy, cw - 1, ch - 1, 1, isTop ? THEME.accent : (isHot ? THEME.border : THEME.borderSoft));
            if (isTop) gr.FillSolidRect(cx, cy, 3, ch, THEME.accent);

            const titleW = Math.max(16, cw - 62);
            gr.GdiDrawText(e.title, fTitle, isTop ? THEME.accent : THEME.textPrimary, cx + 10, cy + 5, titleW, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            if (cw >= 80) {
                gr.GdiDrawText(e.time, fTime, THEME.textMuted, cx + cw - 48, cy + 5, 38, 18, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
            }
            gr.GdiDrawText(e.artist + '  \u00B7  ' + e.station, fSub, THEME.textSecondary, cx + 10, cy + 24, Math.max(16, cw - 20), 16, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    } finally {
        safePopClip(gr, clipped);
    }

    if (hasScroll) {
        const totalH = entries.length * ROW_H;
        const thumbH = Math.max(24, Math.min(viewH, Math.round((viewH / totalH) * viewH)));
        const thumbY = HEADER_H + Math.round((scrollY / Math.max(1, totalH - viewH)) * Math.max(0, viewH - thumbH));
        gr.FillSolidRect(ww - 7, thumbY, 4, thumbH, THEME.border);
    }
}

function rowAt(y) {
    if (y < HEADER_H) return -1;
    const idx = Math.floor((y - HEADER_H + scrollY) / ROW_H);
    return (idx >= 0 && idx < entries.length) ? idx : -1;
}

function on_mouse_move(x, y) {
    lastMouseY = y;
    const idx = rowAt(y);
    if (idx !== hotIdx) {
        hotIdx = idx;
        window.SetCursor(idx >= 0 ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    lastMouseY = -1;
    downIdx = -1;
    if (hotIdx !== -1) { hotIdx = -1; window.SetCursor(IDC_ARROW); window.Repaint(); }
}

function on_mouse_lbtn_down(x, y) {
    downIdx = rowAt(y);
}

function on_mouse_lbtn_up(x, y) {
    const wasDown = downIdx;
    downIdx = -1;
    const idx = rowAt(y);
    if (idx >= 0 && idx === wasDown) {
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
    if (lastMouseY >= 0) hotIdx = rowAt(lastMouseY);
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowAt(y);
    const m = window.CreatePopupMenu();
    if (idx >= 0) {
        m.AppendMenuItem(0, 1, 'Copy Artist - Title');
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 2, 'Clear History');
    m.AppendMenuItem(0, 3, 'Configure History Panel...');
    const c = m.TrackPopupMenu(x, y);
    if (c === 1 && idx >= 0) {
        try { utils.SetClipboardText(entries[idx].artist + ' - ' + entries[idx].title); } catch (e) {}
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

loadHistory();
recordCurrentTrack();
