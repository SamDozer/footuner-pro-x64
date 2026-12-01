'use strict';

// FooTuner Pro x64 — Modern Dark Session Track History Timeline
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, makeFont, drawRoundedCard,
    findStation, ensureDir,
} = FT_PRO;

const HISTORY_FILE = fb.FoobarPath + 'user-data\\stations\\session_history.json';
ensureDir(fb.FoobarPath + 'user-data\\stations\\');

let ww = 0, wh = 0;
let entries = [];
let scrollY = 0;
let hotIdx = -1;
let lastKey = '';

const HEADER_H = 40;
const ROW_H = 54;

const fSec = makeFont(10, true);
const fTitle = makeFont(11, true);
const fSub = makeFont(9.5, false);
const fTime = makeFont(9, false);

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

function recordCurrentTrack() {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const st = findStation(np);
    const artist = fb.TitleFormat('[%artist%]').Eval() || '';
    const title = fb.TitleFormat('[%title%]').Eval() || '';
    if (!title && !artist) return;
    const key = (artist + '|' + title).toLowerCase();
    if (key === lastKey) return;
    lastKey = key;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    entries.unshift({
        time: hh + ':' + mm,
        title: title || (st ? st.name : 'Unknown Track'),
        artist: artist || (st ? st.name : 'Internet Radio'),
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

    gr.GdiDrawText('RECENTLY PLAYED', fSec, THEME.textMuted, 12, 10, ww - 80, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(entries.length + ' tracks', fTime, THEME.textMuted, ww - 72, 10, 60, 20, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    gr.FillSolidRect(10, HEADER_H - 1, ww - 20, 1, THEME.borderSoft);

    const viewH = wh - HEADER_H;
    if (!entries.length) {
        gr.GdiDrawText('Tracks will appear here as you listen', fSub, THEME.textMuted, 12, HEADER_H + 24, ww - 24, 24, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        return;
    }

    const start = Math.max(0, Math.floor(scrollY / ROW_H));
    const end = Math.min(entries.length - 1, Math.ceil((scrollY + viewH) / ROW_H));
    const hasScroll = entries.length * ROW_H > viewH;

    for (let i = start; i <= end; i++) {
        const e = entries[i];
        const ry = HEADER_H + i * ROW_H - scrollY;
        const cx = 8, cy = ry + 4, cw = ww - (hasScroll ? 22 : 16), ch = ROW_H - 8;
        const isTop = (i === 0);
        const isHot = (i === hotIdx);
        drawRoundedCard(gr, cx, cy, cw, ch, 8,
            isTop ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1),
            isTop ? withAlpha(THEME.accent, 90) : (isHot ? THEME.border : THEME.borderSoft), 1);

        gr.GdiDrawText(e.title, fTitle, isTop ? THEME.accent : THEME.textPrimary, cx + 10, cy + 5, cw - 62, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        gr.GdiDrawText(e.time, fTime, THEME.textMuted, cx + cw - 48, cy + 5, 38, 18, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
        gr.GdiDrawText(e.artist + '  \u00B7  ' + e.station, fSub, THEME.textSecondary, cx + 10, cy + 24, cw - 20, 16, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    gr.FillSolidRect(0, 0, ww, HEADER_H - 1, THEME.surface1);
    gr.GdiDrawText('RECENTLY PLAYED', fSec, THEME.textMuted, 12, 10, ww - 80, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(entries.length + ' tracks', fTime, THEME.textMuted, ww - 72, 10, 60, 20, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    gr.FillSolidRect(10, HEADER_H - 1, ww - 20, 1, THEME.borderSoft);

    if (hasScroll) {
        const totalH = entries.length * ROW_H;
        const thumbH = Math.max(24, Math.round((viewH / totalH) * viewH));
        const thumbY = HEADER_H + Math.round((scrollY / (totalH - viewH)) * (viewH - thumbH));
        gr.FillRoundRect(ww - 7, thumbY, 4, thumbH, 1, 1, THEME.border);
    }
}

function rowAt(y) {
    if (y < HEADER_H) return -1;
    const idx = Math.floor((y - HEADER_H + scrollY) / ROW_H);
    return (idx >= 0 && idx < entries.length) ? idx : -1;
}

function on_mouse_move(x, y) {
    const idx = rowAt(y);
    if (idx !== hotIdx) {
        hotIdx = idx;
        window.SetCursor(idx >= 0 ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (hotIdx !== -1) { hotIdx = -1; window.Repaint(); }
}

function on_mouse_lbtn_up(x, y) {
    const idx = rowAt(y);
    if (idx >= 0) {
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
