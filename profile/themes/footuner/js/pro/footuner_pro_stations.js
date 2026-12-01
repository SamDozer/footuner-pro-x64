'use strict';

// FooTuner Pro x64 — Modern Dark Scrollable Radio Station Browser Sidebar
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, blendCol, withAlpha, makeFont, drawRoundedCard, drawBitmapFit,
    loadCatalog, findStation, playStation, initialsFromName, colorFromString,
} = FT_PRO;

let ww = 0, wh = 0;
let allStations = [];
let filteredStations = [];
let filterQuery = '';
let scrollY = 0;
let hotIdx = -1;
let hotSearch = false;
let hotClear = false;
let activeUrl = '';

const logoCache = new Map();

const HEADER_H = 74;
const ROW_H = 76;
const THUMB_SZ = 58;

const fSection = makeFont(10, true);
const fSearch = makeFont(11, false);
const fName = makeFont(12.5, true);
const fSub = makeFont(10, false);
const fInit = makeFont(16, true);

let searchRect = { x: 10, y: 34, w: 180, h: 30 };
let clearRect = { x: 0, y: 0, w: 0, h: 0 };

function reloadStations(force) {
    allStations = loadCatalog(!!force);
    applyFilter();
}

function applyFilter() {
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
        filteredStations = allStations.slice();
    } else {
        filteredStations = allStations.filter((s) =>
            (s.name && s.name.toLowerCase().indexOf(q) !== -1) ||
            (s.genre && s.genre.toLowerCase().indexOf(q) !== -1)
        );
    }
    clampScroll();
    window.Repaint();
}

function clampScroll() {
    const viewH = Math.max(0, wh - HEADER_H);
    const totalH = filteredStations.length * ROW_H;
    const maxScroll = Math.max(0, totalH - viewH);
    scrollY = Math.max(0, Math.min(maxScroll, scrollY));
}

function getLogoBitmap(station) {
    if (!station || !station.logo) return null;
    if (logoCache.has(station.logo)) return logoCache.get(station.logo);
    let img = null;
    try {
        if (utils.FileTest(station.logo, 'e')) {
            img = gdi.Image(station.logo);
        }
    } catch (e) { img = null; }
    logoCache.set(station.logo, img);
    return img;
}

function syncActiveUrl() {
    const np = fb.GetNowPlaying();
    const st = findStation(np);
    activeUrl = st ? st.url.toLowerCase() : (np ? String(np.Path || '').toLowerCase() : '');
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    searchRect = { x: 10, y: 34, w: Math.max(40, ww - 20), h: 30 };
    clearRect = { x: searchRect.x + searchRect.w - 26, y: searchRect.y + 3, w: 22, h: 24 };
    clampScroll();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    gr.FillSolidRect(ww - 1, 0, 1, wh, THEME.borderSoft);
    if (ww < 60 || wh < 60) return;

    // 1. Header section title + count
    gr.GdiDrawText('RADIO STATIONS', fSection, THEME.textMuted, 12, 10, ww - 84, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(filteredStations.length + ' / ' + allStations.length, fSub, THEME.textMuted, ww - 76, 10, 64, 18, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);

    // 2. Search bar pill
    drawRoundedCard(gr, searchRect.x, searchRect.y, searchRect.w, searchRect.h, 8,
        hotSearch ? THEME.surface3 : THEME.canvas,
        filterQuery ? THEME.accent : (hotSearch ? THEME.border : THEME.borderSoft), 1);
    const searchTxt = filterQuery ? filterQuery : 'Filter stations or genres...';
    gr.GdiDrawText(searchTxt, fSearch, filterQuery ? THEME.textPrimary : THEME.textMuted,
        searchRect.x + 10, searchRect.y, searchRect.w - (filterQuery ? 34 : 18), searchRect.h,
        DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (filterQuery) {
        gr.GdiDrawText('\u2715', fSub, hotClear ? THEME.textPrimary : THEME.textSecondary,
            clearRect.x, clearRect.y, clearRect.w, clearRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    gr.FillSolidRect(10, HEADER_H - 1, ww - 20, 1, THEME.borderSoft);

    // 3. Scrollable station cards
    const viewY = HEADER_H;
    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;

    if (!filteredStations.length) {
        gr.GdiDrawText(allStations.length ? 'No matching stations' : 'No stations in catalog', fSearch, THEME.textMuted, 12, viewY + 24, ww - 24, 24, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        return;
    }

    const startIdx = Math.max(0, Math.floor(scrollY / ROW_H));
    const endIdx = Math.min(filteredStations.length - 1, Math.ceil((scrollY + viewH) / ROW_H));
    const hasScroll = (filteredStations.length * ROW_H) > viewH;
    const cardRightPad = hasScroll ? 14 : 10;

    for (let i = startIdx; i <= endIdx; i++) {
        const s = filteredStations[i];
        const ry = viewY + i * ROW_H - scrollY;
        if (ry + ROW_H < viewY || ry > wh) continue;

        const isActive = activeUrl && s.url.toLowerCase() === activeUrl;
        const isHot = (i === hotIdx);
        const cx = 8;
        const cy = ry + 4;
        const cw = Math.max(20, ww - cx - cardRightPad);
        const ch = ROW_H - 8;

        const bg = isActive ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1);
        const bd = isActive ? withAlpha(THEME.accent, 110) : (isHot ? THEME.border : null);
        drawRoundedCard(gr, cx, cy, cw, ch, 8, bg, bd, 1);

        if (isActive) {
            gr.FillSolidRect(cx + 1, cy + 8, 3, Math.max(6, ch - 16), THEME.accent);
        }

        // Large crisp station logo thumbnail or colored monogram badge (58x58)
        const thumbX = cx + 10;
        const thumbY = cy + Math.floor((ch - THUMB_SZ) / 2);
        const bmp = getLogoBitmap(s);
        if (bmp) {
            drawRoundedCard(gr, thumbX - 1, thumbY - 1, THUMB_SZ + 2, THUMB_SZ + 2, 10, THEME.canvas, isActive ? withAlpha(THEME.accent, 140) : THEME.border, 1);
            drawBitmapFit(gr, bmp, thumbX + 2, thumbY + 2, THUMB_SZ - 4, THUMB_SZ - 4);
        } else {
            const c = colorFromString(s.name);
            drawRoundedCard(gr, thumbX, thumbY, THUMB_SZ, THUMB_SZ, 10, withAlpha(c, 38), withAlpha(c, 110), 1);
            gr.GdiDrawText(initialsFromName(s.name), fInit, c, thumbX, thumbY, THUMB_SZ, THUMB_SZ, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }

        // Name + Genre/Bitrate subtitle
        const tx = thumbX + THUMB_SZ + 12;
        const tw = Math.max(20, cx + cw - tx - 10);
        gr.GdiDrawText(s.name, fName, isActive ? THEME.accent : THEME.textPrimary, tx, cy + 12, tw, 22, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        const subParts = [];
        if (s.genre) subParts.push(s.genre);
        if (s.bitrate) subParts.push(s.bitrate + 'k');
        else if (s.format) subParts.push(s.format.toUpperCase());
        gr.GdiDrawText(subParts.join(' \u00B7 ') || 'Internet Radio', fSub, THEME.textSecondary, tx, cy + 38, tw, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    // Mask any slight top card bleed behind header
    gr.FillSolidRect(0, 0, ww - 1, HEADER_H - 1, THEME.surface1);
    gr.GdiDrawText('RADIO STATIONS', fSection, THEME.textMuted, 12, 10, ww - 84, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(filteredStations.length + ' / ' + allStations.length, fSub, THEME.textMuted, ww - 76, 10, 64, 18, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    drawRoundedCard(gr, searchRect.x, searchRect.y, searchRect.w, searchRect.h, 8,
        hotSearch ? THEME.surface3 : THEME.canvas,
        filterQuery ? THEME.accent : (hotSearch ? THEME.border : THEME.borderSoft), 1);
    gr.GdiDrawText(searchTxt, fSearch, filterQuery ? THEME.textPrimary : THEME.textMuted,
        searchRect.x + 10, searchRect.y, searchRect.w - (filterQuery ? 34 : 18), searchRect.h,
        DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (filterQuery) {
        gr.GdiDrawText('\u2715', fSub, hotClear ? THEME.textPrimary : THEME.textSecondary,
            clearRect.x, clearRect.y, clearRect.w, clearRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    gr.FillSolidRect(10, HEADER_H - 1, ww - 20, 1, THEME.borderSoft);

    // 4. Sleek thin dark scrollbar thumb
    if (hasScroll) {
        const totalH = filteredStations.length * ROW_H;
        const thumbH = Math.max(24, Math.round((viewH / totalH) * viewH));
        const thumbY = viewY + Math.round((scrollY / (totalH - viewH)) * (viewH - thumbH));
        gr.FillRoundRect(ww - 7, thumbY, 4, thumbH, 1, 1, THEME.border);
    }
}

function rowIndexAt(x, y) {
    if (y < HEADER_H || x < 4 || x > ww - 8) return -1;
    const idx = Math.floor((y - HEADER_H + scrollY) / ROW_H);
    return (idx >= 0 && idx < filteredStations.length) ? idx : -1;
}

function on_mouse_move(x, y) {
    const inS = x >= searchRect.x && x <= searchRect.x + searchRect.w && y >= searchRect.y && y <= searchRect.y + searchRect.h;
    const inC = filterQuery && x >= clearRect.x && x <= clearRect.x + clearRect.w && y >= clearRect.y && y <= clearRect.y + clearRect.h;
    const idx = rowIndexAt(x, y);
    if (inS !== hotSearch || inC !== hotClear || idx !== hotIdx) {
        hotSearch = inS;
        hotClear = inC;
        hotIdx = idx;
        window.SetCursor((inS || inC || idx >= 0) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (hotSearch || hotClear || hotIdx !== -1) {
        hotSearch = false;
        hotClear = false;
        hotIdx = -1;
        window.Repaint();
    }
}

function on_mouse_lbtn_up(x, y) {
    if (hotClear) {
        filterQuery = '';
        applyFilter();
        return;
    }
    if (hotSearch) {
        try {
            const q = utils.InputBox(window.ID, 'Filter stations by name or genre (leave empty to show all):', 'Filter Radio Stations', filterQuery, false);
            filterQuery = String(q || '');
            applyFilter();
        } catch (e) {}
        return;
    }
    const idx = rowIndexAt(x, y);
    if (idx >= 0) {
        playStation(filteredStations[idx]);
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * ROW_H;
    clampScroll();
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowIndexAt(x, y);
    const st = idx >= 0 ? filteredStations[idx] : null;
    const m = window.CreatePopupMenu();
    if (st) {
        m.AppendMenuItem(0, 1, 'Play "' + st.name + '"');
        m.AppendMenuItem(0, 2, 'Pin to QuickPresets Slot 1');
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 3, 'Reload Station Catalog');
    if (filterQuery) m.AppendMenuItem(0, 4, 'Clear Filter');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 5, 'Configure Station Browser...');
    const choice = m.TrackPopupMenu(x, y);
    if (choice === 1 && st) playStation(st);
    else if (choice === 2 && st) window.NotifyOthers('footuner_pin_preset', JSON.stringify(st));
    else if (choice === 3) reloadStations(true);
    else if (choice === 4) { filterQuery = ''; applyFilter(); }
    else if (choice === 5) window.ShowConfigure();
    return true;
}

function on_playback_new_track() { syncActiveUrl(); window.Repaint(); }
function on_playback_stop() { syncActiveUrl(); window.Repaint(); }
function on_notify_data(name) {
    if (name === 'footuner_reload_stations') reloadStations(true);
}

reloadStations(true);
syncActiveUrl();
