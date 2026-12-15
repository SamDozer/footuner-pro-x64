'use strict';

// FooTuner Pro x64 — Modern Dark Scrollable Radio Station Browser Sidebar
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, scalePx, makeFont, makeMonoFont, drawBevelButton, applyThemePreset,
    safePushClip, safePopClip, getCachedLogo, drawBitmapFit,
    loadCatalog, findStation, playStation, handleLocationsAdded, urlsMatch, initialsFromName, colorFromString,
    buildStationProbePlan, parseLiveMetaPayload, parseIcecastStatusText,
    exportCatalogToM3u, exportCatalogToCsv, importStationsFromFile, STATIONS_DIR, applyStationPackRequest,
} = FT_PRO;

let ww = 0, wh = 0;
let allStations = [];
let filteredStations = [];
let displayRows = [];
let totalListH = 0;
let filterQuery = '';
let groupMode = !!window.GetProperty('ft_stations_grouped', false);
const collapsedGroups = new Set();
let scrollY = 0;
let hotRowIdx = -1;
let downTarget = '';
let hotSearch = false;
let hotClear = false;
let hotGroupBtn = false;
let hotScanBtn = false;
let searchFocused = false;
let caretVisible = true;
let caretTimer = null;
let lastMouseX = -1;
let lastMouseY = -1;
let activeUrl = '';
let scanActive = false;
let scanPending = 0;
let scanSeq = 0;
const liveNowPlaying = new Map();
const pendingScanHttp = new Map();
let activeSyncScanCb = null;

const logoCache = new Map();

const HEADER_H = scalePx(74);
const ROW_H = scalePx(80);
const ROW_H_LIVE = scalePx(96);
const GROUP_H = scalePx(30);
const THUMB_SZ = scalePx(60);

const fSection = makeMonoFont(11, true);
const fGroupBtn = makeMonoFont(9.5, true);
const fGroupHdr = makeMonoFont(10.5, true);
const fSearch = makeFont(12, false);
const fName = makeFont(13.5, true);
const fSub = makeFont(11, false);
const fInit = makeMonoFont(17, true);

let searchRect = { x: 10, y: 34, w: 180, h: 32 };
let clearRect = { x: 0, y: 0, w: 0, h: 0 };
let groupBtnRect = { x: 0, y: 6, w: 42, h: 22 };
let scanBtnRect = { x: 0, y: 6, w: 44, h: 22 };

function liveKeyFor(url) {
    return String(url || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

function getLiveTrackFor(station) {
    if (!station || !station.url) return '';
    return liveNowPlaying.get(liveKeyFor(station.url)) || '';
}

function scanHttpGet(url, cb) {
    const hdrStr = JSON.stringify({ 'User-Agent': 'FooTunerPro/2.50' });
    try {
        if (typeof utils.HTTPRequestAsync === 'function') {
            let handledSync = false;
            const prev = activeSyncScanCb;
            activeSyncScanCb = (st, body) => { handledSync = true; cb(st, body); };
            let taskId = -1;
            try { taskId = utils.HTTPRequestAsync(0, url, hdrStr); } finally { activeSyncScanCb = prev; }
            if (handledSync) return;
            if (typeof taskId === 'number' && taskId >= 0) {
                pendingScanHttp.set(taskId, cb);
                return;
            }
        }
    } catch (e) {}
    try {
        let xhr;
        try { xhr = new ActiveXObject('MSXML2.ServerXMLHTTP.6.0'); } catch (err) { xhr = new ActiveXObject('Microsoft.XMLHTTP'); }
        xhr.open('GET', url, true);
        let done = false;
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                let st = 0, txt = '';
                try { st = xhr.status; txt = xhr.responseText || ''; } catch (e) {}
                cb(st, txt);
            }
        };
        xhr.send();
    } catch (e) {
        cb(0, '');
    }
}

function scanLiveDial() {
    scanSeq++;
    const mySeq = scanSeq;
    const queue = [];
    const seenPlans = new Set();
    const sorted = allStations.slice().sort((a, b) => {
        const pa = buildStationProbePlan(a);
        const pb = buildStationProbePlan(b);
        return (pa && pa.kind === 'adapter' ? 0 : 1) - (pb && pb.kind === 'adapter' ? 0 : 1);
    });
    for (let i = 0; i < sorted.length && queue.length < 24; i++) {
        const st = sorted[i];
        const plan = buildStationProbePlan(st);
        if (!plan || !plan.url) continue;
        const k = liveKeyFor(st.url);
        if (seenPlans.has(k)) continue;
        seenPlans.add(k);
        queue.push({ station: st, plan: plan, key: k });
    }
    if (!queue.length) return 0;
    scanActive = true;
    scanPending = queue.length;
    window.Repaint();

    let cursor = 0;
    const pump = () => {
        while (cursor < queue.length && (cursor - (queue.length - scanPending)) < 4) {
            const job = queue[cursor++];
            scanHttpGet(job.plan.url, (stCode, body) => {
                if (mySeq !== scanSeq) return;
                let rec = null;
                if (stCode >= 200 && stCode < 300 && body) {
                    if (job.plan.kind === 'adapter') rec = parseLiveMetaPayload(job.plan.adapter, body);
                    else rec = parseIcecastStatusText(body, job.plan.mount, job.station.name);
                }
                if (rec && (rec.artist || rec.title)) {
                    const label = (rec.artist && rec.title) ? (rec.artist + ' - ' + rec.title) : (rec.title || rec.artist);
                    liveNowPlaying.set(job.key, label);
                    rebuildDisplayRows();
                    clampScroll();
                }
                scanPending = Math.max(0, scanPending - 1);
                if (scanPending === 0) {
                    scanActive = false;
                    try { window.NotifyOthers('notify', 'Dial scan found ' + liveNowPlaying.size + ' live tracks'); } catch (e) {}
                }
                window.Repaint();
                if (cursor < queue.length) pump();
            });
        }
    };
    pump();
    return queue.length;
}

function normalizeGroupName(genre) {
    const raw = String(genre || '').split(/[,/|;]+/)[0].trim();
    if (!raw || /^audio$/i.test(raw)) return 'Internet Radio';
    return raw.length > 28 ? (raw.slice(0, 26).trim() + '\u2026') : raw;
}

function rebuildDisplayRows() {
    displayRows = [];
    let y = 0;
    if (!groupMode) {
        for (let i = 0; i < filteredStations.length; i++) {
            const st = filteredStations[i];
            const rh = getLiveTrackFor(st) ? ROW_H_LIVE : ROW_H;
            displayRows.push({ kind: 'station', station: st, y: y, h: rh });
            y += rh;
        }
        totalListH = y;
        return;
    }

    const groups = new Map();
    for (let i = 0; i < filteredStations.length; i++) {
        const s = filteredStations[i];
        const g = normalizeGroupName(s && s.genre);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(s);
    }
    const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b));
    for (let k = 0; k < keys.length; k++) {
        const name = keys[k];
        const items = groups.get(name);
        const isCollapsed = collapsedGroups.has(name);
        displayRows.push({ kind: 'group', name: name, count: items.length, collapsed: isCollapsed, y: y, h: GROUP_H });
        y += GROUP_H;
        if (!isCollapsed) {
            for (let j = 0; j < items.length; j++) {
                const st = items[j];
                const rh = getLiveTrackFor(st) ? ROW_H_LIVE : ROW_H;
                displayRows.push({ kind: 'station', station: st, y: y, h: rh });
                y += rh;
            }
        }
    }
    totalListH = y;
}

function setSearchFocus(focused) {
    const next = !!focused;
    if (next === searchFocused) return;
    searchFocused = next;
    caretVisible = true;
    if (caretTimer) {
        try { window.ClearInterval(caretTimer); } catch (e) {}
        caretTimer = null;
    }
    if (searchFocused) {
        try {
            caretTimer = window.SetInterval(() => {
                caretVisible = !caretVisible;
                window.Repaint();
            }, 530);
        } catch (e) {}
    }
    window.Repaint();
}

function reloadStations(force) {
    allStations = loadCatalog(!!force);
    applyFilter();
}

function applyFilter() {
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
        filteredStations = allStations.slice();
    } else {
        filteredStations = allStations.filter((s) => {
            const liveTxt = getLiveTrackFor(s);
            return (s.name && s.name.toLowerCase().indexOf(q) !== -1) ||
                (s.genre && s.genre.toLowerCase().indexOf(q) !== -1) ||
                (liveTxt && liveTxt.toLowerCase().indexOf(q) !== -1);
        });
    }
    rebuildDisplayRows();
    clampScroll();
    window.Repaint();
}

function clampScroll() {
    const viewH = Math.max(0, wh - HEADER_H);
    const maxScroll = Math.max(0, totalListH - viewH);
    scrollY = Math.max(0, Math.min(maxScroll, scrollY));
}

function toggleGroupMode() {
    groupMode = !groupMode;
    try { window.SetProperty('ft_stations_grouped', groupMode); } catch (e) {}
    rebuildDisplayRows();
    clampScroll();
    window.Repaint();
}

function syncActiveUrl() {
    const np = fb.GetNowPlaying();
    const st = findStation(np);
    activeUrl = st ? st.url.toLowerCase() : (np ? String(np.Path || '').toLowerCase() : '');
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    searchRect = { x: 10, y: scalePx(34), w: Math.max(40, ww - 20), h: scalePx(32) };
    clearRect = { x: searchRect.x + searchRect.w - scalePx(28), y: searchRect.y + 3, w: scalePx(24), h: Math.max(16, searchRect.h - 6) };
    groupBtnRect = { x: Math.max(10, ww - scalePx(52)), y: scalePx(7), w: scalePx(42), h: scalePx(21) };
    scanBtnRect = { x: Math.max(10, groupBtnRect.x - scalePx(48)), y: scalePx(7), w: scalePx(44), h: scalePx(21) };
    clampScroll();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    gr.FillSolidRect(ww - 1, 0, 1, wh, THEME.borderSoft);
    if (ww < 60 || wh < 60) return;

    // 1. Header section title + count + SCAN + collapsible-groups toggle + recessed search bay
    gr.SetSmoothingMode(0);
    const showScan = ww >= 210;
    const countRight = (showScan ? scanBtnRect.x : groupBtnRect.x) - 6;
    const countW = ww >= 255 ? 54 : 0;
    const titleW = Math.max(20, countRight - countW - 14);
    gr.GdiDrawText('STATION DIRECTORY', fSection, THEME.textSecondary, 12, 8, titleW, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
    if (countW > 0) {
        gr.GdiDrawText(filteredStations.length + '/' + allStations.length, fSection, THEME.amber, countRight - countW, 8, countW, 20, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    }
    if (showScan) {
        const hasLive = liveNowPlaying.size > 0;
        drawBevelButton(
            gr,
            scanBtnRect.x, scanBtnRect.y, scanBtnRect.w, scanBtnRect.h,
            scanActive ? THEME.surfaceActive : (hotScanBtn ? THEME.surface3 : THEME.surface2),
            scanActive ? THEME.amber : (hasLive ? THEME.accent : (hotScanBtn ? THEME.textSecondary : THEME.border)),
            scanActive,
            scanActive ? THEME.amber : (hasLive ? THEME.accent : null)
        );
        gr.GdiDrawText(scanActive ? '...' : 'SCAN', fGroupBtn, scanActive ? THEME.amber : (hasLive || hotScanBtn ? THEME.textPrimary : THEME.textSecondary), scanBtnRect.x, scanBtnRect.y, scanBtnRect.w, scanBtnRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    if (ww >= 150) {
        drawBevelButton(
            gr,
            groupBtnRect.x, groupBtnRect.y, groupBtnRect.w, groupBtnRect.h,
            groupMode ? THEME.surfaceActive : (hotGroupBtn ? THEME.surface3 : THEME.surface2),
            groupMode ? THEME.accent : (hotGroupBtn ? THEME.textSecondary : THEME.border),
            groupMode,
            groupMode ? THEME.accent : null
        );
        gr.GdiDrawText(groupMode ? 'GRP' : 'A-Z', fGroupBtn, groupMode || hotGroupBtn ? THEME.textPrimary : THEME.textSecondary, groupBtnRect.x, groupBtnRect.y, groupBtnRect.w, groupBtnRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    gr.FillSolidRect(searchRect.x, searchRect.y, searchRect.w, searchRect.h, (searchFocused || hotSearch) ? THEME.surface2 : THEME.canvas);
    gr.DrawRect(searchRect.x, searchRect.y, searchRect.w - 1, searchRect.h - 1, 1,
        (searchFocused || filterQuery) ? THEME.accent : (hotSearch ? THEME.textSecondary : THEME.border));
    const searchTextW = Math.max(10, searchRect.w - (filterQuery ? 34 : 18));
    const searchTxt = filterQuery ? filterQuery : (searchFocused ? '' : 'Filter stations or genres...');
    if (searchTxt) {
        gr.GdiDrawText(searchTxt, fSearch, filterQuery ? THEME.textPrimary : THEME.textMuted,
            searchRect.x + 10, searchRect.y, searchTextW, searchRect.h,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }
    if (searchFocused && caretVisible) {
        const qW = filterQuery ? Math.min(searchTextW - 2, Math.ceil(gr.CalcTextWidth(filterQuery, fSearch))) : 0;
        const cxCaret = searchRect.x + 10 + qW;
        const cyCaret = searchRect.y + scalePx(7);
        const chCaret = Math.max(8, searchRect.h - scalePx(14));
        gr.FillSolidRect(cxCaret, cyCaret, 1, chCaret, THEME.accent);
    }
    if (filterQuery) {
        gr.GdiDrawText('\u2715', fSub, hotClear ? THEME.textPrimary : THEME.textSecondary,
            clearRect.x, clearRect.y, clearRect.w, clearRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    // 2. Scrollable station cards & optional collapsible genre headers (clipped strictly below header)
    const viewY = HEADER_H;
    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;

    if (!displayRows.length) {
        const emptyMsg = allStations.length ? 'No matching stations' : 'No stations yet \u2014 click RadioBrowser or + Stream';
        gr.GdiDrawText(emptyMsg, fSub, THEME.textSecondary, 12, viewY + 24, Math.max(20, ww - 24), 24, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
        return;
    }

    const hasScroll = totalListH > viewH;
    const cardRightPad = hasScroll ? 14 : 10;
    const thumbInner = THUMB_SZ - 4;

    const clipped = safePushClip(gr, 0, viewY, Math.max(1, ww - 1), viewH);
    try {
        for (let i = 0; i < displayRows.length; i++) {
            const row = displayRows[i];
            const ry = viewY + row.y - scrollY;
            if (ry + row.h < viewY) continue;
            if (ry > wh) break;

            const isHot = (i === hotRowIdx);
            const cx = 8;
            const cw = Math.max(20, ww - cx - cardRightPad);

            if (row.kind === 'group') {
                const gy = ry + 3;
                const gh = row.h - 6;
                gr.SetSmoothingMode(0);
                gr.FillSolidRect(cx, gy, cw, gh, isHot ? THEME.surface3 : THEME.surface2);
                gr.DrawRect(cx, gy, cw - 1, gh - 1, 1, isHot ? THEME.textSecondary : THEME.border);
                gr.FillSolidRect(cx, gy, 3, gh, row.collapsed ? THEME.textMuted : THEME.amber);
                const caret = row.collapsed ? '\u25B8 ' : '\u25BE ';
                gr.GdiDrawText(caret + row.name.toUpperCase(), fGroupHdr, THEME.textPrimary, cx + 10, gy, Math.max(16, cw - 48), gh, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
                gr.GdiDrawText('(' + row.count + ')', fGroupBtn, THEME.amber, cx + cw - 38, gy, 30, gh, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
                continue;
            }

            const s = row.station;
            const isActive = !!(activeUrl && urlsMatch(s.url, activeUrl));
            const cy = ry + 4;
            const ch = row.h - 8;

            const bg = isActive ? THEME.surfaceActive : (isHot ? THEME.surface2 : THEME.surface1);
            const bd = isActive ? THEME.accent : (isHot ? THEME.textMuted : THEME.borderSoft);
            gr.SetSmoothingMode(0);
            gr.FillSolidRect(cx, cy, cw, ch, bg);
            gr.DrawRect(cx, cy, cw - 1, ch - 1, 1, bd);

            if (isActive) {
                gr.FillSolidRect(cx, cy, 3, ch, THEME.accent);
            }

            // Large crisp pre-scaled station logo frame (60x60)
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
                gr.DrawRect(thumbX, thumbY, THUMB_SZ - 1, THUMB_SZ - 1, 1, withAlpha(c, 150));
                gr.GdiDrawText(initialsFromName(s.name), fInit, c, thumbX, thumbY, THUMB_SZ, THUMB_SZ, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            }

            // Name + Genre/Bitrate/Format subtitle (high-visibility typography)
            const tx = thumbX + THUMB_SZ + 12;
            const tw = Math.max(20, cx + cw - tx - 10);
            const subParts = [];
            if (s.online === false) subParts.push('Offline');
            if (s.genre) subParts.push(s.genre);
            if (s.bitrate) subParts.push(s.bitrate + ' kbps');
            if (s.format) subParts.push(s.format.toUpperCase());
            const liveTrack = getLiveTrackFor(s);
            const nameCol = isActive ? THEME.accent : (s.online === false ? THEME.textMuted : THEME.textPrimary);
            const subLine = subParts.join(' \u00B7 ') || 'Internet Radio';
            const subCol = s.online === false ? THEME.textMuted : THEME.textSecondary;
            if (liveTrack) {
                gr.GdiDrawText(s.name, fName, nameCol, tx, cy + scalePx(7), tw, scalePx(22), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
                gr.GdiDrawText(subLine, fSub, subCol, tx, cy + scalePx(33), tw, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
                gr.GdiDrawText('\u266B ' + liveTrack, fSub, THEME.accent, tx, cy + scalePx(56), tw, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            } else {
                gr.GdiDrawText(s.name, fName, nameCol, tx, cy + scalePx(10), tw, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
                gr.GdiDrawText(subLine, fSub, subCol, tx, cy + scalePx(38), tw, scalePx(20), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            }
        }
    } finally {
        safePopClip(gr, clipped);
    }

    // 3. Sleek dark scrollbar thumb
    if (hasScroll) {
        const thumbH = Math.max(24, Math.min(viewH, Math.round((viewH / totalListH) * viewH)));
        const thumbY = viewY + Math.round((scrollY / Math.max(1, totalListH - viewH)) * Math.max(0, viewH - thumbH));
        gr.FillSolidRect(ww - 7, thumbY, 4, thumbH, THEME.textMuted);
    }
}

function rowIndexAt(x, y) {
    if (y < HEADER_H || x < 4 || x > ww - 8) return -1;
    const contentY = y - HEADER_H + scrollY;
    for (let i = 0; i < displayRows.length; i++) {
        const r = displayRows[i];
        if (contentY >= r.y && contentY < r.y + r.h) return i;
    }
    return -1;
}

function inSearchRect(x, y) {
    return x >= searchRect.x && x <= searchRect.x + searchRect.w && y >= searchRect.y && y <= searchRect.y + searchRect.h;
}

function inClearRect(x, y) {
    return !!(filterQuery && x >= clearRect.x && x <= clearRect.x + clearRect.w && y >= clearRect.y && y <= clearRect.y + clearRect.h);
}

function inGroupBtnRect(x, y) {
    return ww >= 150 && x >= groupBtnRect.x && x <= groupBtnRect.x + groupBtnRect.w && y >= groupBtnRect.y && y <= groupBtnRect.y + groupBtnRect.h;
}

function inScanBtnRect(x, y) {
    return ww >= 210 && x >= scanBtnRect.x && x <= scanBtnRect.x + scanBtnRect.w && y >= scanBtnRect.y && y <= scanBtnRect.y + scanBtnRect.h;
}

function on_mouse_move(x, y) {
    lastMouseX = x;
    lastMouseY = y;
    const inS = inSearchRect(x, y);
    const inC = inClearRect(x, y);
    const inG = inGroupBtnRect(x, y);
    const inSc = inScanBtnRect(x, y);
    const idx = rowIndexAt(x, y);
    if (inS !== hotSearch || inC !== hotClear || inG !== hotGroupBtn || inSc !== hotScanBtn || idx !== hotRowIdx) {
        hotSearch = inS;
        hotClear = inC;
        hotGroupBtn = inG;
        hotScanBtn = inSc;
        hotRowIdx = idx;
        window.SetCursor((inS || inC || inG || inSc || idx >= 0) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    downTarget = '';
    lastMouseX = -1;
    lastMouseY = -1;
    if (hotSearch || hotClear || hotGroupBtn || hotScanBtn || hotRowIdx !== -1) {
        hotSearch = false;
        hotClear = false;
        hotGroupBtn = false;
        hotScanBtn = false;
        hotRowIdx = -1;
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (inClearRect(x, y)) { downTarget = 'clear'; return; }
    if (inSearchRect(x, y)) { downTarget = 'search'; return; }
    if (inScanBtnRect(x, y)) { downTarget = 'scan_dial'; return; }
    if (inGroupBtnRect(x, y)) { downTarget = 'group_toggle'; return; }
    const idx = rowIndexAt(x, y);
    downTarget = idx >= 0 ? ('row:' + idx) : '';
}

function on_mouse_lbtn_up(x, y) {
    const wasTarget = downTarget;
    downTarget = '';
    if (wasTarget === 'clear' && inClearRect(x, y)) {
        filterQuery = '';
        applyFilter();
        return;
    }
    if (wasTarget === 'search' && inSearchRect(x, y)) {
        setSearchFocus(true);
        return;
    }
    if (searchFocused) setSearchFocus(false);
    if (wasTarget === 'scan_dial' && inScanBtnRect(x, y)) {
        scanLiveDial();
        return;
    }
    if (wasTarget === 'group_toggle' && inGroupBtnRect(x, y)) {
        toggleGroupMode();
        return;
    }
    const idx = rowIndexAt(x, y);
    if (idx >= 0 && wasTarget === ('row:' + idx)) {
        const row = displayRows[idx];
        if (row.kind === 'group') {
            if (collapsedGroups.has(row.name)) collapsedGroups.delete(row.name);
            else collapsedGroups.add(row.name);
            rebuildDisplayRows();
            clampScroll();
            window.Repaint();
        } else if (row.station) {
            playStation(row.station);
        }
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * ROW_H;
    clampScroll();
    if (lastMouseX >= 0 && lastMouseY >= 0) {
        hotRowIdx = rowIndexAt(lastMouseX, lastMouseY);
    }
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const idx = rowIndexAt(x, y);
    const row = idx >= 0 ? displayRows[idx] : null;
    const st = (row && row.kind === 'station') ? row.station : null;
    const m = window.CreatePopupMenu();
    if (st) {
        m.AppendMenuItem(0, 1, 'Play "' + st.name + '"');
        m.AppendMenuItem(0, 2, 'Pin to QuickPresets');
        m.AppendMenuItem(0, 6, 'Copy Stream URL');
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 11, 'Scan Dial (What\'s On Air Now)');
    m.AppendMenuItem(groupMode ? 8 : 0, 7, 'Group Stations by Genre (Collapsible)');
    m.AppendMenuItem(0, 8, 'Import Stations (.m3u8 / PyRadio .csv)...');
    m.AppendMenuItem(0, 9, 'Export Catalog to M3U8');
    m.AppendMenuItem(0, 10, 'Export Catalog to CSV (PyRadio format)');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Reload Station Catalog');
    if (filterQuery) m.AppendMenuItem(0, 4, 'Clear Filter');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 5, 'Configure Station Browser...');
    const choice = m.TrackPopupMenu(x, y);
    if (choice === 1 && st) playStation(st);
    else if (choice === 2 && st) window.NotifyOthers('footuner_pin_preset', JSON.stringify(st));
    else if (choice === 6 && st) {
        try {
            utils.SetClipboardText(st.url);
            window.NotifyOthers('notify', 'Copied URL: ' + st.name);
        } catch (e) {}
    } else if (choice === 11) scanLiveDial();
    else if (choice === 7) toggleGroupMode();
    else if (choice === 8) {
        try {
            const fp = utils.InputBox(window.ID, 'Path to .m3u / .m3u8 or PyRadio .csv (Name,URL):', 'Import Stations', STATIONS_DIR + 'stations.csv', true);
            if (fp && fp.trim()) {
                const res = importStationsFromFile(fp);
                window.NotifyOthers('notify', res.ok ? ('Imported ' + res.added + ' stations') : 'Import failed');
                reloadStations(true);
            }
        } catch (e) {}
    } else if (choice === 9) {
        const r = exportCatalogToM3u();
        window.NotifyOthers('notify', r.ok ? ('Exported ' + r.count + ' stations -> M3U8') : 'Export failed');
    } else if (choice === 10) {
        const r = exportCatalogToCsv();
        window.NotifyOthers('notify', r.ok ? ('Exported ' + r.count + ' stations -> stations.csv') : 'Export failed');
    } else if (choice === 3) reloadStations(true);
    else if (choice === 4) { filterQuery = ''; applyFilter(); }
    else if (choice === 5) window.ShowConfigure();
    return true;
}

function on_char(code) {
    if (!searchFocused) return;
    if (typeof code !== 'number' || code < 32 || code === 127) return;
    filterQuery += String.fromCharCode(code);
    caretVisible = true;
    applyFilter();
}

function on_key_down(vkey) {
    const ctrl = (typeof utils.IsKeyPressed === 'function') ? !!utils.IsKeyPressed(0x11) : false;
    if (!searchFocused) {
        if ((ctrl && vkey === 70) || vkey === 191) {
            setSearchFocus(true);
        }
        return;
    }
    if (vkey === 8) { // Backspace
        if (filterQuery) {
            filterQuery = ctrl ? filterQuery.replace(/\s*\S+\s*$/, '') : filterQuery.slice(0, -1);
            caretVisible = true;
            applyFilter();
        }
    } else if (vkey === 27) { // Escape
        if (filterQuery) {
            filterQuery = '';
            caretVisible = true;
            applyFilter();
        } else {
            setSearchFocus(false);
        }
    } else if (vkey === 13) { // Enter
        setSearchFocus(false);
    } else if (ctrl && vkey === 86) { // Ctrl+V paste
        try {
            const clip = String(utils.GetClipboardText() || '').replace(/[\r\n]+/g, ' ').trim();
            if (clip) {
                filterQuery += clip;
                caretVisible = true;
                applyFilter();
            }
        } catch (e) {}
    } else if (ctrl && vkey === 46) { // Ctrl+Delete clear
        if (filterQuery) {
            filterQuery = '';
            caretVisible = true;
            applyFilter();
        }
    }
}

function on_focus(is_focused) {
    if (!is_focused && searchFocused) setSearchFocus(false);
}

function on_playback_new_track() { syncActiveUrl(); window.Repaint(); }
function on_playback_stop(reason) {
    if (reason === 2) return;
    syncActiveUrl();
    window.Repaint();
}
function on_locations_added(taskId, handles) { handleLocationsAdded(taskId, handles); }
function on_http_request_done(taskId, success, responseText, status) {
    const st = success ? (status || 200) : (status || 0);
    if (activeSyncScanCb) { activeSyncScanCb(st, responseText || ''); return; }
    const cb = pendingScanHttp.get(taskId);
    if (!cb) return;
    pendingScanHttp.delete(taskId);
    cb(st, responseText || '');
}
function on_notify_data(name, info) {
    if (name === 'footuner_reload_stations') reloadStations(true);
    else if (name === 'footuner_theme_changed') { applyThemePreset(info, false); window.Repaint(); }
}
function on_script_unload() {
    if (caretTimer) {
        try { window.ClearInterval(caretTimer); } catch (e) {}
        caretTimer = null;
    }
    scanSeq++;
    pendingScanHttp.clear();
    logoCache.clear();
}

applyStationPackRequest();   // setup asked for the recommended stations
reloadStations(true);
syncActiveUrl();
