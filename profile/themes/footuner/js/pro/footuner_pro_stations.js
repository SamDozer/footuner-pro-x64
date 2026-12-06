'use strict';

// FooTuner Pro x64 — Modern Dark Scrollable Radio Station Browser Sidebar
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, makeFont, makeMonoFont,
    safePushClip, safePopClip, getCachedLogo, drawBitmapFit,
    loadCatalog, findStation, playStation, handleLocationsAdded, initialsFromName, colorFromString,
} = FT_PRO;

let ww = 0, wh = 0;
let allStations = [];
let filteredStations = [];
let filterQuery = '';
let scrollY = 0;
let hotIdx = -1;
let downIdx = -1;
let downTarget = '';
let hotSearch = false;
let hotClear = false;
let lastMouseX = -1;
let lastMouseY = -1;
let activeUrl = '';

const logoCache = new Map();

const HEADER_H = 74;
const ROW_H = 76;
const THUMB_SZ = 58;

const fSection = makeMonoFont(9.5, true);
const fSearch = makeFont(10.5, false);
const fName = makeFont(12, true);
const fSub = makeFont(9.5, false);
const fInit = makeMonoFont(15, true);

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

    // 1. Header section title + count + recessed search bay (drawn ONCE cleanly)
    gr.SetSmoothingMode(0);
    gr.GdiDrawText('STATION DIRECTORY', fSection, THEME.textMuted, 12, 10, Math.max(20, ww - 84), 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    gr.GdiDrawText(filteredStations.length + ' / ' + allStations.length, fSection, THEME.textMuted, ww - 76, 10, 64, 18, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);

    gr.FillSolidRect(searchRect.x, searchRect.y, searchRect.w, searchRect.h, hotSearch ? THEME.surface2 : THEME.canvas);
    gr.DrawRect(searchRect.x, searchRect.y, searchRect.w - 1, searchRect.h - 1, 1,
        filterQuery ? THEME.accent : (hotSearch ? THEME.textMuted : THEME.border));
    const searchTxt = filterQuery ? filterQuery : 'Filter stations or genres...';
    gr.GdiDrawText(searchTxt, fSearch, filterQuery ? THEME.textPrimary : THEME.textMuted,
        searchRect.x + 9, searchRect.y, Math.max(10, searchRect.w - (filterQuery ? 32 : 16)), searchRect.h,
        DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (filterQuery) {
        gr.GdiDrawText('\u2715', fSub, hotClear ? THEME.textPrimary : THEME.textSecondary,
            clearRect.x, clearRect.y, clearRect.w, clearRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    // 2. Scrollable station cards (clipped strictly below header -> zero bleed, zero double-header overdraw)
    const viewY = HEADER_H;
    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;

    if (!filteredStations.length) {
        gr.GdiDrawText(allStations.length ? 'No matching stations' : 'No stations in catalog', fSearch, THEME.textMuted, 12, viewY + 24, Math.max(20, ww - 24), 24, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        return;
    }

    const startIdx = Math.max(0, Math.floor(scrollY / ROW_H));
    const endIdx = Math.min(filteredStations.length - 1, Math.ceil((scrollY + viewH) / ROW_H));
    const hasScroll = (filteredStations.length * ROW_H) > viewH;
    const cardRightPad = hasScroll ? 14 : 10;
    const thumbInner = THUMB_SZ - 4;

    const clipped = safePushClip(gr, 0, viewY, Math.max(1, ww - 1), viewH);
    try {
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
            const bd = isActive ? THEME.accent : (isHot ? THEME.border : THEME.borderSoft);
            gr.SetSmoothingMode(0);
            gr.FillSolidRect(cx, cy, cw, ch, bg);
            gr.DrawRect(cx, cy, cw - 1, ch - 1, 1, bd);

            if (isActive) {
                gr.FillSolidRect(cx, cy, 3, ch, THEME.accent);
            }

            // Large crisp pre-scaled station logo frame (58x58)
            const thumbX = cx + 10;
            const thumbY = cy + Math.floor((ch - THUMB_SZ) / 2);
            const logoEntry = getCachedLogo(logoCache, s.logo, thumbInner, thumbInner);
            if (logoEntry) {
                gr.FillSolidRect(thumbX - 1, thumbY - 1, THUMB_SZ + 2, THUMB_SZ + 2, THEME.canvas);
                gr.DrawRect(thumbX - 1, thumbY - 1, THUMB_SZ + 1, THUMB_SZ + 1, 1, isActive ? THEME.accent : THEME.border);
                drawBitmapFit(gr, logoEntry, thumbX + 2, thumbY + 2, thumbInner, thumbInner);
            } else {
                const c = colorFromString(s.name);
                gr.FillSolidRect(thumbX, thumbY, THUMB_SZ, THUMB_SZ, THEME.canvas);
                gr.DrawRect(thumbX, thumbY, THUMB_SZ - 1, THUMB_SZ - 1, 1, withAlpha(c, 120));
                gr.GdiDrawText(initialsFromName(s.name), fInit, c, thumbX, thumbY, THUMB_SZ, THUMB_SZ, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            }

            // Name + Genre/Bitrate subtitle
            const tx = thumbX + THUMB_SZ + 12;
            const tw = Math.max(20, cx + cw - tx - 10);
            const subParts = [];
            if (s.online === false) subParts.push('Offline');
            if (s.genre) subParts.push(s.genre);
            if (s.bitrate) subParts.push(s.bitrate + 'k');
            else if (s.format) subParts.push(s.format.toUpperCase());
            const nameCol = isActive ? THEME.accent : (s.online === false ? THEME.textMuted : THEME.textPrimary);
            gr.GdiDrawText(s.name, fName, nameCol, tx, cy + 12, tw, 22, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            gr.GdiDrawText(subParts.join(' \u00B7 ') || 'Internet Radio', fSub, s.online === false ? THEME.textMuted : THEME.textSecondary, tx, cy + 38, tw, 18, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    } finally {
        safePopClip(gr, clipped);
    }

    // 3. Sleek thin dark scrollbar thumb (arc-safe)
    if (hasScroll) {
        const totalH = filteredStations.length * ROW_H;
        const thumbH = Math.max(24, Math.min(viewH, Math.round((viewH / totalH) * viewH)));
        const thumbY = viewY + Math.round((scrollY / Math.max(1, totalH - viewH)) * Math.max(0, viewH - thumbH));
        gr.FillSolidRect(ww - 7, thumbY, 4, thumbH, THEME.border);
    }
}

function rowIndexAt(x, y) {
    if (y < HEADER_H || x < 4 || x > ww - 8) return -1;
    const idx = Math.floor((y - HEADER_H + scrollY) / ROW_H);
    return (idx >= 0 && idx < filteredStations.length) ? idx : -1;
}

function inSearchRect(x, y) {
    return x >= searchRect.x && x <= searchRect.x + searchRect.w && y >= searchRect.y && y <= searchRect.y + searchRect.h;
}

function inClearRect(x, y) {
    return !!(filterQuery && x >= clearRect.x && x <= clearRect.x + clearRect.w && y >= clearRect.y && y <= clearRect.y + clearRect.h);
}

function on_mouse_move(x, y) {
    lastMouseX = x;
    lastMouseY = y;
    const inS = inSearchRect(x, y);
    const inC = inClearRect(x, y);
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
    downIdx = -1;
    downTarget = '';
    lastMouseX = -1;
    lastMouseY = -1;
    if (hotSearch || hotClear || hotIdx !== -1) {
        hotSearch = false;
        hotClear = false;
        hotIdx = -1;
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (inClearRect(x, y)) { downTarget = 'clear'; downIdx = -1; return; }
    if (inSearchRect(x, y)) { downTarget = 'search'; downIdx = -1; return; }
    downIdx = rowIndexAt(x, y);
    downTarget = downIdx >= 0 ? ('row:' + downIdx) : '';
}

function on_mouse_lbtn_up(x, y) {
    const wasDown = downIdx;
    const wasTarget = downTarget;
    downIdx = -1;
    downTarget = '';
    if (wasTarget === 'clear' && inClearRect(x, y)) {
        filterQuery = '';
        applyFilter();
        return;
    }
    if (wasTarget === 'search' && inSearchRect(x, y)) {
        try {
            const q = utils.InputBox(window.ID, 'Filter stations by name or genre (leave empty to show all):', 'Filter Radio Stations', filterQuery, false);
            filterQuery = String(q || '');
            applyFilter();
        } catch (e) {}
        return;
    }
    const idx = rowIndexAt(x, y);
    if (idx >= 0 && wasTarget === ('row:' + idx) && wasDown === idx) {
        playStation(filteredStations[idx]);
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * ROW_H;
    clampScroll();
    if (lastMouseX >= 0 && lastMouseY >= 0) {
        hotIdx = rowIndexAt(lastMouseX, lastMouseY);
    }
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowIndexAt(x, y);
    const st = idx >= 0 ? filteredStations[idx] : null;
    const m = window.CreatePopupMenu();
    if (st) {
        m.AppendMenuItem(0, 1, 'Play "' + st.name + '"');
        m.AppendMenuItem(0, 2, 'Pin to QuickPresets');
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
function on_playback_stop(reason) {
    if (reason === 2) return;
    syncActiveUrl();
    window.Repaint();
}
function on_locations_added(taskId, handles) { handleLocationsAdded(taskId, handles); }
function on_notify_data(name) {
    if (name === 'footuner_reload_stations') reloadStations(true);
}
function on_script_unload() {
    logoCache.clear();
}

reloadStations(true);
syncActiveUrl();
