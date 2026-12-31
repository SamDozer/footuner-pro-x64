'use strict';

// FooTuner Pro x64 — Modern Dark Scrollable Radio Station Browser Sidebar
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, scalePx, makeFont, makeMonoFont, drawBevelButton, applyThemePreset,
    safePushClip, safePopClip, getCachedLogo, drawBitmapFit, createPaintCache, repaintArea,
    loadCatalog, saveCatalog, findStation, playStation, handleLocationsAdded, urlsMatch, initialsFromName, colorFromString,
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
let downRow = null;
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
let scanTotal = 0, scanCompleted = 0;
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
const fGroupBtn = makeMonoFont(10.5, true);
const fGroupHdr = makeMonoFont(10.5, true);
const fSearch = makeFont(12, false);
const fName = makeFont(13.5, true);
const fSub = makeFont(11, false);
const fInit = makeMonoFont(17, true);

let searchRect = { x: 10, y: 34, w: 180, h: 32 };
let clearRect = { x: 0, y: 0, w: 0, h: 0 };
let groupBtnRect = { x: 0, y: 6, w: 42, h: 22 };
let scanBtnRect = { x: 0, y: 6, w: 44, h: 22 };

// Header, search box and visible rows without any hover state. Hover, caret and menus are drawn on top of it.
const baseCache = createPaintCache((gr) => paintBase(gr));
function repaintAll() {
    baseCache.invalidate();
    window.Repaint();
}

function liveKeyFor(url) {
    return FT_PRO.stationKey(url);
}

const liveKeys = new WeakMap(); // asked for every station on each typed letter
function stationLiveKey(station) {
    let key = liveKeys.get(station);
    if (key === undefined) liveKeys.set(station, key = liveKeyFor(station.url));
    return key;
}

function getLiveTrackFor(station) {
    if (!liveNowPlaying.size || !station || !station.url) return '';
    const key = stationLiveKey(station);
    if (liveSeen.has(key) && Date.now() - liveSeen.get(key) >= LIVE_TTL) forgetLive(key);
    return liveNowPlaying.get(key) || '';
}

const liveSeen = new Map();
const LIVE_TTL = 120000, LIVE_LIMIT = 512;
let lightScan = window.GetProperty('ft_light_scan', false);
let lowDataFirst = window.GetProperty('ft_low_data_first', false);
let qualityFirst = window.GetProperty('ft_quality_first', false);
let unfinishedScan = null, unfinishedQuery = '';
function canResumeScan() {
    return !scanActive && unfinishedScan && unfinishedScan.size && filterQuery.trim().toLowerCase() === unfinishedQuery;
}
let scanOffset = 0, keyRow = -1, scanPlan = null, planSource = null;
const cacheProperty = 'ft_recent_live_v1';

function rememberLive(key, label, timestamp) {
    liveSeen.delete(key);
    liveSeen.set(key, timestamp);
    liveNowPlaying.set(key, label.slice(0, 240));
    while (liveSeen.size > LIVE_LIMIT) forgetLive(liveSeen.keys().next().value);
}

function forgetLive(key) {
    liveSeen.delete(key);
    liveNowPlaying.delete(key);
    baseCache.invalidate();
}

function saveRecentTracks() {
    const rows = [];
    for (const [key, time] of liveSeen) {
        const label = liveNowPlaying.get(key);
        if (Date.now() - time >= LIVE_TTL) { forgetLive(key); continue; }
        if (label && !/https?:\/\//i.test(label) && !FT_PRO.hasVolatileAuthToken(label)) {
            rows.push([FT_PRO.shortUrlHash(key), time, label]);
        }
    }
    try { window.SetProperty(cacheProperty, JSON.stringify(rows.slice(-128))); } catch (e) {}
}

function restoreRecentTracks() {
    try {
        const rows = JSON.parse(window.GetProperty(cacheProperty, '[]'));
        if (!Array.isArray(rows) || !rows.length) return;
        const keys = new Map();
        for (const s of allStations) {
            const key = liveKeyFor(s.url);
            keys.set(FT_PRO.shortUrlHash(key), key);
        }
        for (const [hash, time, label] of rows.slice(-128)) {
            const age = Date.now() - time;
            if (keys.has(hash) && age >= 0 && age < LIVE_TTL && typeof label === 'string') {
                rememberLive(keys.get(hash), label, time);
            }
        }
    } catch (e) {}
}

const scanRequests = new Set();
let scanFlushTimer = null;

function emptyScanHandler() {}
function scanHttpGet(url, cb) {
    let xhr = null, taskId = -1, done = false;
    const cancel = () => finish(0, '', true);
    const timer = setTimeout(() => finish(0, ''), 10000);
    function finish(status, body, cancelled) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        scanRequests.delete(cancel);
        if (pendingScanHttp.get(taskId) === finish) pendingScanHttp.delete(taskId);
        if (xhr) {
            try { xhr.onreadystatechange = emptyScanHandler; } catch (e) {}
            if (!status) { try { xhr.abort(); } catch (e) {} }
            xhr = null;
        }
        if (!cancelled) cb(status, body);
    }
    scanRequests.add(cancel);
    // Prefer a transport with real abort support. JSplitter native requests can
    // only be detached on hosts that expose no cancellation method.
    try { xhr = new ActiveXObject('MSXML2.ServerXMLHTTP.6.0'); } catch (e) {}
    if ((!xhr || typeof xhr.abort !== 'function') && typeof utils.HTTPRequestAsync === 'function') {
        const prev = activeSyncScanCb;
        activeSyncScanCb = finish;
        try {
            taskId = utils.HTTPRequestAsync(0, url, JSON.stringify({ 'User-Agent': 'FooTunerPro/' + FT_PRO.APP_VERSION }));
        } catch (e) {} finally { activeSyncScanCb = prev; }
        if (done) return;
        if (typeof taskId === 'number' && taskId >= 0) {
            pendingScanHttp.set(taskId, finish);
            return;
        }
    }
    try {
        if (!xhr) xhr = new ActiveXObject('Microsoft.XMLHTTP');
        xhr.open('GET', url, true);
        try { xhr.setRequestHeader('User-Agent', 'FooTunerPro/' + FT_PRO.APP_VERSION); } catch (e) {}
        xhr.onreadystatechange = function () {
            if (done || xhr.readyState !== 4) return;
            let status = 0, body = '';
            try { status = xhr.status; body = xhr.responseText || ''; } catch (e) {}
            finish(status, body);
        };
        xhr.send();
    } catch (e) { finish(0, ''); }
}

// Keep adapter priority and catalog order, evaluating each candidate at most once.
function buildScanQueue(stations, limit = 24) {
    const queue = [], fallback = [], seen = new Set();
    function add(job) {
        if (seen.has(job.key)) return;
        seen.add(job.key);
        queue.push(job);
    }
    for (const station of stations) {
        const plan = buildStationProbePlan(station);
        if (!plan || !plan.url) continue;
        const job = { station, plan, key: liveKeyFor(station.url) };
        if (plan.kind === 'adapter') add(job);
        else fallback.push(job);
        if (queue.length === limit) break;
    }
    for (const job of fallback) {
        if (queue.length === limit) break;
        add(job);
    }
    return queue;
}

function flushScanRows() {
    if (scanFlushTimer !== null) clearTimeout(scanFlushTimer);
    scanFlushTimer = null;
    applyFilter();
}

function stopScan(unloading) {
    scanSeq++;
    scanActive = false;
    scanPending = 0;
    // Abort XHRs and detach any outstanding JSplitter callbacks.
    for (const cancel of scanRequests) cancel();
    if (scanFlushTimer !== null) clearTimeout(scanFlushTimer);
    scanFlushTimer = null;
    saveRecentTracks();
    if (!unloading) flushScanRows();
}

function scanLiveDial(full = false) {
    if (scanActive) { stopScan(false); return 0; }
    // A search for stations scans just those. When no station has that name or genre it is a song search, and the
    // song can be on any station.
    const q = full ? '' : filterQuery.trim().toLowerCase();
    const found = q ? allStations.filter((s) => matchesText(s, q)) : [];
    const source = found.length ? q : allStations;
    if (planSource !== source || full || unfinishedQuery !== q) {
        unfinishedScan = null;
        scanOffset = 0;
    }
    unfinishedQuery = q;
    if (planSource !== source) {
        scanPlan = buildScanQueue(found.length ? found : allStations, Infinity);
        planSource = source;
        scanOffset = 0;
    }
    const eligible = scanPlan;
    if (full || scanOffset >= eligible.length) scanOffset = 0;
    const concurrency = lightScan ? 2 : 4;
    // Interrupted batches retain only unanswered requests, in their original order.
    const resume = unfinishedScan && unfinishedScan.size;
    const queue = resume ? Array.from(unfinishedScan.values()).flat() :
        (full ? eligible : eligible.slice(scanOffset, scanOffset + (lightScan ? 12 : 24)));
    if (!resume) scanOffset = (scanOffset + queue.length) % Math.max(1, eligible.length);
    const groups = new Map();
    for (const job of queue) {
        if (!groups.has(job.plan.url)) groups.set(job.plan.url, []);
        groups.get(job.plan.url).push(job);
    }
    unfinishedScan = full ? null : groups;
    const requests = Array.from(groups.entries());
    const mySeq = ++scanSeq;
    // Keep existing song labels until a fresh probe returns a new track, so STOP or transient errors never blank them out.
    scanTotal = queue.length;
    scanCompleted = 0;
    scanPending = requests.length;
    scanActive = scanPending > 0;
    flushScanRows();
    let cursor = 0, running = 0, pumping = false, songs = 0, rendered = 0;
    function showProgress() {
        scanFlushTimer = null;
        if (mySeq !== scanSeq) return;
        if (rendered !== songs) {
            rendered = songs;
            applyFilter();
        } else {
            // No new labels. Only the progress bar/count can have changed.
            baseCache.invalidate();
            repaintArea(0, 0, ww, HEADER_H);
        }
    }
    function pump() {
        if (pumping) return;
        pumping = true;
        while (mySeq === scanSeq && cursor < requests.length && running < concurrency) {
            const [url, jobs] = requests[cursor++];
            running++;
            scanHttpGet(url, (status, body) => {
                if (mySeq !== scanSeq) return;
                running--;
                groups.delete(url);
                scanCompleted += jobs.length;
                if (status >= 200 && status < 300 && body) {
                    for (const { plan, station, key } of jobs) {
                        try {
                            const rec = plan.kind === 'adapter' ? parseLiveMetaPayload(plan.adapter, body)
                                : parseIcecastStatusText(body, plan.mount, station.name);
                            if (rec && (rec.artist || rec.title)) {
                                songs++;
                                rememberLive(key, [rec.artist, rec.title].filter(Boolean).join(' - '), Date.now());
                            }
                        } catch (e) { /* A malformed station must not stall the queue. */ }
                    }
                }
                if (--scanPending === 0) {
                    scanActive = false;
                    saveRecentTracks();
                    flushScanRows();
                    try { window.NotifyOthers('notify', 'Dial scan found ' + songs + ' live tracks'); } catch (e) {}
                } else {
                    if (scanFlushTimer === null) scanFlushTimer = setTimeout(showProgress, lightScan ? 250 : 100);
                    pump();
                }
            });
        }
        pumping = false;
    }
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
                repaintArea(searchRect.x, searchRect.y, searchRect.w, searchRect.h);
            }, 530);
        } catch (e) {}
    }
    repaintAll();
}

let restoreLiveOnStartup = true;
function reloadStations(force) {
    if (scanActive) stopScan(true);
    scanOffset = 0;
    unfinishedScan = scanPlan = planSource = null;
    allStations = loadCatalog(!!force);
    // Restore cached labels once, before the first layout pass.
    if (restoreLiveOnStartup) {
        restoreLiveOnStartup = false;
        restoreRecentTracks();
    }
    applyFilter();
}

const searchLabels = new WeakMap();
function matchesText(s, q) {
    let label = searchLabels.get(s);
    if (!label || label.name !== s.name || label.genre !== s.genre) {
        label = { name: s.name, genre: s.genre, text: String(s.name || '').toLowerCase() + '\n' + String(s.genre || '').toLowerCase() };
        searchLabels.set(s, label);
    }
    return label.text.includes(q);
}

// A search the user changes starts at the top. Updates in the background call applyFilter and stay where they are.
function setQuery(text) {
    filterQuery = text;
    scrollY = 0;
    applyFilter();
}

function applyFilter() {
    const selected = displayRows[keyRow];
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
        filteredStations = allStations.slice();
    } else {
        filteredStations = allStations.filter((s) => {
            if (matchesText(s, q)) return true;
            const liveTxt = getLiveTrackFor(s);
            return liveTxt && liveTxt.toLowerCase().indexOf(q) !== -1;
        });
    }
    rebuildDisplayRows();
    keyRow = selected ? displayRows.findIndex(r => r.kind === selected.kind &&
        (r.kind === 'group' ? r.name === selected.name : r.station === selected.station)) : -1;
    clampScroll();
    repaintAll();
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
    repaintAll();
}

function syncActiveUrl() {
    const np = fb.GetNowPlaying();
    const st = findStation(np);
    activeUrl = st ? st.url : (np ? String(np.Path || '') : '');
    return st;
}


// -----------------------------------------------------------------------------
// Radio Browser custom overlay menu (rendered in the standard layout's Stations panel)
// Header owns network / station-processing actions; this panel owns the graphics.
// -----------------------------------------------------------------------------
const _crbUi = { open:false, levels:[], hover:-1, stations:[], title:'Radio Browser', page:0, scroll:0, stationMode:false, error:'' };
const _crbUiMinW = scalePx(236), _crbUiMaxW = scalePx(560), _crbUiRow = scalePx(26), _crbUiSep = scalePx(9), _crbUiHead = scalePx(32), _crbUiPad = scalePx(4);
let _crbUiMax = 16;
const _crbUiFont = makeFont(11, false);
const _crbUiBold = makeFont(11, true);
function _crbUiRowH(it) { return (it && it.separator) ? _crbUiSep : _crbUiRow; }
function _crbUiSliceHeight(items, scroll) {
    const start = scroll || 0, end = Math.min(items.length, start + _crbUiMax);
    let total = _crbUiHead + _crbUiPad * 2;
    for (let i = start; i < end; i++) total += _crbUiRowH(items[i]);
    if (items.length > _crbUiMax) total += scalePx(16);
    return total;
}
function _crbUiSend(action, data) { try { window.NotifyOthers('footuner_crb_ui_action', JSON.stringify(Object.assign({action:action}, data || {}))); } catch(e) {} }
function _crbUiItem(label, action, data, sub, hint, disabled) { return {label:String(label), action:action||'', data:data||{}, submenu:sub||null, hint:hint||'', disabled:!!disabled}; }
// Estimate Segoe UI 11px text width before a graphics context is available.
// This sizes each menu to its contents instead of clipping everything to a fixed 318px.
function _crbUiTextEstimate(value) {
    const s=String(value==null?'':value); let width=0;
    for(let i=0;i<s.length;i++) {
        const c=s.charAt(i), code=s.charCodeAt(i);
        if(c===' ') width+=3.5;
        else if("ilI.,:;!|'`".indexOf(c)>=0) width+=3.2;
        else if('MW@%&'.indexOf(c)>=0) width+=9.2;
        else if(/[A-Z0-9]/.test(c)) width+=7.1;
        else if(code>255) width+=8.0;
        else width+=6.2;
    }
    return width;
}
function _crbUiMeasureWidth(items,title) {
    let wanted=_crbUiTextEstimate(title)+44;
    for(let i=0;i<items.length;i++) {
        const it=items[i]; if(!it||it.separator) continue;
        let row=_crbUiTextEstimate(it.label)+48+(it.submenu?22:0);
        if(it.hint) row+=Math.min(190,_crbUiTextEstimate(it.hint))+14;
        if(row>wanted) wanted=row;
    }
    const available=Math.max(120,ww-16);
    return Math.max(Math.min(_crbUiMinW,available),Math.min(_crbUiMaxW,available,Math.ceil(wanted)));
}
function _crbUiOpen(items, title) { if(typeof FT_MENU!=='undefined'&&!FT_MENU.overlayEnabled()){_crbNativeOpen(items,title);return;} const t=title||'Radio Browser',w=_crbUiMeasureWidth(items,t); const h=_crbUiSliceHeight(items,0); const x=Math.max(8,Math.min(ww-w-8,12)); const y=Math.max(8,Math.min(wh-h-8,8)); _crbUi.open=true; _crbUiStartPoll(); _crbUi.stationMode=false; _crbUi.error=''; _crbUi.hover=-1; _crbUi.levels=[{items:items,title:t,x:x,y:y,w:w,scroll:0}]; window.Repaint(); }
let _crbPoll=null,_crbInside=false;
function _crbUiKey(vk){try{return !!utils.IsKeyPressed(vk);}catch(e){return false;}}
function _crbUiStartPoll(){if(_crbPoll)return;let pe=_crbUiKey(0x1B),pb=_crbUiKey(1)||_crbUiKey(2)||_crbUiKey(4);const tick=function(){_crbPoll=null;if(!_crbUi.open)return;const e=_crbUiKey(0x1B);if(e&&!pe){pe=e;if(_crbUi.levels.length>1){_crbUi.levels.length-=1;window.Repaint();}else{_crbUiClose();return;}}pe=e;const b=_crbUiKey(1)||_crbUiKey(2)||_crbUiKey(4);if(b&&!pb&&!_crbInside){_crbUiClose();return;}pb=b;_crbPoll=setTimeout(tick,40);};_crbPoll=setTimeout(tick,40);}
function _crbUiClose() { _crbUi.open=false; _crbUi.levels=[]; _crbUi.hover=-1; if(_crbPoll){try{clearTimeout(_crbPoll);}catch(e){}_crbPoll=null;} window.Repaint(); }
const _crbJsonCache = new Map();
let _crbCacheFso = null;
function _crbFileSig(path) {
    try {
        if (!_crbCacheFso) _crbCacheFso = new ActiveXObject('Scripting.FileSystemObject');
        if (!_crbCacheFso || !_crbCacheFso.FileExists(path)) return '';
        const f = _crbCacheFso.GetFile(path);
        return String(f.DateLastModified) + ':' + f.Size;
    } catch (e) { return ''; }
}
function _crbReadCachedJson(path, fallback) {
    const sig = _crbFileSig(path);
    const hit = _crbJsonCache.get(path);
    if (hit && sig && hit.sig === sig) return hit.data;
    if (hit && !sig) return hit.data;
    let data = fallback;
    try { const parsed = JSON.parse(utils.ReadTextFile(path)); if (parsed !== null && parsed !== undefined) data = parsed; } catch (e) {}
    _crbJsonCache.set(path, { sig: sig || 'mem', data: data });
    return data;
}
function _crbUiReadArray(path) { const a = _crbReadCachedJson(path, []); return Array.isArray(a) ? a : []; }
function _crbUiBuckets(list, lower) { const map={}; for(let i=0;i<list.length;i++){const n=String(list[i]&&list[i].name||'');if(!n)continue;const c=lower?n.charAt(0).toLowerCase():n.charAt(0).toUpperCase();(map[c]||(map[c]=[])).push(list[i]);}return map; }
function _crbUiMainItems() {
    const base=fb.ProfilePath+'themes\\footuner\\';
    const countries=_crbUiReadArray(base+'crb_countries.json'), tags=_crbUiReadArray(base+'crb_tags.json');
    const cb=_crbUiBuckets(countries,false), tb=_crbUiBuckets(tags,true);
    const country=[_crbUiItem('Enter country...','search_country_input'),{separator:true}];
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(c=>{if(cb[c]&&cb[c].length)country.push(_crbUiItem(c,'',{}, {title:'Countries - '+c,items:cb[c].map(v=>_crbUiItem(v.name,'search',{kind:'country',value:v.name}))}));});
    const tag=[_crbUiItem('Enter tag...','search_tag_input'),{separator:true}];
    '#1234567890abcdefghijklmnopqrstuvwxyz'.split('').forEach(c=>{if(tb[c]&&tb[c].length)tag.push(_crbUiItem(c.toUpperCase(),'',{}, {title:'Tags - '+c.toUpperCase(),items:tb[c].map(v=>_crbUiItem(v.name+'  ('+(v.stationcount||0)+')','search',{kind:'tag',value:v.name}))}));});
    const servers=['https://de1.api.radio-browser.info/','https://fi1.api.radio-browser.info/','https://all.api.radio-browser.info/'];
    let current=0;try{current=Number(utils.ReadINI(FT_PRO.USER_DATA_DIR+'settings.ini','crb','server',window.GetProperty('crb_server',0)))||0;}catch(e){}
    const server=servers.map((v,i)=>_crbUiItem((i===current?'[x] ':'    ')+v,'server',{index:i}));
    const st=_crbReadCachedJson(base+'crb_stats.json',{});
    const total=(st&&st.stations)||0;
    return [
        _crbUiItem('Search by station name','search_name'),{separator:true},
        _crbUiItem('Recently changed / added','list',{kind:'changed'}),
        _crbUiItem('Most clicked stations','list',{kind:'clicks'}),
        _crbUiItem('Most voted stations','list',{kind:'votes'}),
        _crbUiItem('Recently clicked stations','list',{kind:'recent'}),{separator:true},
        _crbUiItem('Search by country','',{}, {title:'Search by country',items:country}),
        _crbUiItem('Search by tag','',{}, {title:'Search by tag',items:tag}),{separator:true},
        _crbUiItem('Radio Browser server','',{}, {title:'Select server',items:server}),{separator:true},
        _crbUiItem('Total stations: '+total,'',{},null,'',true),
        _crbUiItem('Close menu','close')
    ];
}
function _crbUiViewRoot() { let root=0; for(let i=1;i<_crbUi.levels.length;i++) if(_crbUi.levels[i].overlay) root=i; return root; }
function _crbUiOpenSub(levelIndex,index) {
    const lev=_crbUi.levels[levelIndex],it=lev&&lev.items[index];
    if(!it||!it.submenu)return;
    let anchorY=lev.y+_crbUiHead+_crbUiPad;
    for(let i=(lev.scroll||0);i<index&&i<lev.items.length;i++) anchorY+=_crbUiRowH(lev.items[i]);
    const sub=it.submenu, subW=_crbUiMeasureWidth(sub.items,sub.title);
    const h=_crbUiSliceHeight(sub.items,0);
    const parentW=lev.w||_crbUiMinW, gap=6, rightX=lev.x+parentW+gap, leftX=lev.x-subW-gap;
    let x, y, overlay=false, w=subW;
    if(rightX+subW<=ww-8) { x=rightX; y=anchorY; }
    else if(leftX>=8) { x=leftX; y=anchorY; }
    else { overlay=true; w=Math.min(subW,Math.max(120,ww-16)); x=Math.max(8,Math.min(ww-w-8,lev.x)); y=lev.y; }
    y=Math.max(8,Math.min(wh-h-8,y));
    _crbUi.levels.length=levelIndex+1;
    _crbUi.levels.push({items:sub.items,title:(overlay?'\u25C2 ':'')+sub.title,x:x,y:y,w:w,scroll:0,hover:-1,overlay:overlay});
}
function _crbUiHit(x,y) {
    const root=_crbUiViewRoot();
    for(let l=_crbUi.levels.length-1;l>=root;l--) {
        const a=_crbUi.levels[l],w=a.w||_crbUiMinW,scroll=a.scroll||0,n=Math.min(_crbUiMax,a.items.length-scroll),h=_crbUiSliceHeight(a.items,scroll);
        if(x>=a.x&&x<=a.x+w&&y>=a.y&&y<=a.y+h) {
            if(y<a.y+_crbUiHead+_crbUiPad) return {level:l,index:-1,item:null};
            let ry=a.y+_crbUiHead+_crbUiPad;
            for(let j=0;j<n;j++) {
                const ix=scroll+j, it=a.items[ix], rh=_crbUiRowH(it);
                if(y>=ry&&y<ry+rh) return {level:l,index:ix,item:it};
                ry+=rh;
            }
            return {level:l,index:-1,item:null};
        }
    }
    return null;
}
const browserScroll = FT_PRO.createScrollbar(value => {
    const level = _crbUi.levels[_crbUi.levels.length - 1];
    if (level) { level.scroll = value; level.hover = -1; }
});

function _crbUiPaint(gr) {
    browserScroll.reset();
    if(!_crbUi.open)return;
    const root=_crbUiViewRoot();
    const rowRule=withAlpha(THEME.borderSoft,120);
    for(let l=root;l<_crbUi.levels.length;l++) {
        const a=_crbUi.levels[l],w=a.w||_crbUiMinW,scroll=a.scroll||0,n=Math.min(_crbUiMax,a.items.length-scroll),h=_crbUiSliceHeight(a.items,scroll),x=a.x,y=a.y;
        gr.SetSmoothingMode(0);
        gr.FillSolidRect(x+3,y+3,w,h,0x55000000);
        gr.FillSolidRect(x,y,w,h,THEME.surface2);
        gr.FillSolidRect(x+1,y+1,w-2,_crbUiHead-1,THEME.surface3);
        gr.FillSolidRect(x+1,y+_crbUiHead-1,w-2,1,THEME.border);
        gr.DrawRect(x,y,w-1,h-1,1,THEME.border);
        gr.GdiDrawText(a.title,_crbUiBold,THEME.textPrimary,x+12,y+1,w-24,_crbUiHead-2,DT_LEFT|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS|DT_NOPREFIX);
        let ry=y+_crbUiHead+_crbUiPad;
        for(let j=0;j<n;j++) {
            const ix=scroll+j, it=a.items[ix], rh=_crbUiRowH(it);
            if(!it){ry+=rh;continue;}
            if(it.separator) {
                gr.FillSolidRect(x+8,ry+Math.floor(rh/2),w-16,1,THEME.border);
                ry+=rh;
                continue;
            }
            const isHot=(l===_crbUi.levels.length-1&&ix===a.hover&&!it.disabled);
            if(isHot) {
                gr.FillSolidRect(x+4,ry+1,w-8,rh-2,THEME.surfaceActive);
                gr.DrawRect(x+4,ry+1,w-9,rh-3,1,THEME.border);
                gr.FillSolidRect(x+4,ry+1,3,rh-2,THEME.accent);
            } else {
                const nextIt=(j+1<n)?a.items[ix+1]:null;
                if(nextIt&&!nextIt.separator) {
                    gr.FillSolidRect(x+10,ry+rh-1,w-20,1,rowRule);
                }
            }
            const arrowW=it.submenu?20:0, hintW=it.hint?Math.min(190,Math.ceil(_crbUiTextEstimate(it.hint))+4):0;
            const hintGap=hintW?8:0, labelW=Math.max(24,w-24-arrowW-hintW-hintGap);
            gr.GdiDrawText(it.label,_crbUiFont,it.disabled?THEME.textMuted:(isHot?THEME.textPrimary:THEME.textSecondary),x+12,ry,labelW,rh,DT_LEFT|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS|DT_NOPREFIX);
            if(it.hint)gr.GdiDrawText(it.hint,_crbUiFont,THEME.textMuted,x+w-12-arrowW-hintW,ry,hintW,rh,DT_RIGHT|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS|DT_NOPREFIX);
            if(it.submenu)gr.GdiDrawText('\u25B8',_crbUiBold,isHot?THEME.accent:THEME.amber,x+w-24,ry,16,rh,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX);
            ry+=rh;
        }
        if (l === _crbUi.levels.length - 1 && a.items.length > _crbUiMax) {
            const top = y + _crbUiHead + _crbUiPad;
            browserScroll.draw(gr, x + w, top, ry - top, _crbUiMax, a.items.length, scroll);
        }
        if(a.items.length>_crbUiMax)gr.GdiDrawText('Scroll for more ('+(scroll+1)+'-'+(scroll+n)+'/'+a.items.length+')',_crbUiFont,THEME.textMuted,x+10,y+h-scalePx(16),w-20,scalePx(14),DT_RIGHT|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX);
    }
}
function _crbUiPaintStations(gr) { const page=_crbUi.page,start=page*100,end=Math.min(start+100,_crbUi.stations.length);const items=[];for(let i=start;i<end;i++){const s=_crbUi.stations[i],details=[s.bitrate?s.bitrate+' kbps':'',s.codec||'',s.clickcount!=null?s.clickcount+' clicks':''].filter(Boolean).join(' - ');items.push(_crbUiItem(s.name,'station',{station:s},null,details));}if(end<_crbUi.stations.length)items.push(_crbUiItem('Next 100 stations   >','page',{page:page+1}));if(page>0)items.push(_crbUiItem('Previous 100 stations','page',{page:page-1}));items.push({separator:true},_crbUiItem('Back to Radio Browser menu','back'),_crbUiItem('Close','close'));_crbUiOpen(items,_crbUi.title+' - '+_crbUi.stations.length+' stations - '+(start+1)+'-'+end);_crbUi.stationMode=true;}
function _crbUiClick(hit) { if(!hit||!hit.item)return;const it=hit.item;if(it.disabled||it.separator)return;if(it.submenu){_crbUiOpenSub(hit.level,hit.index);window.Repaint();return;}if(it.action==='close'){_crbUiClose();return;}if(it.action==='back'){_crbUiOpen(_crbUiMainItems(),'Radio Browser');return;}if(it.action==='page'){_crbUi.page=it.data.page;_crbUiPaintStationsFromState();return;}if(it.action==='station'){_crbUiSend('station',{station:it.data.station});_crbUiClose();return;}if(it.action){_crbUiSend(it.action,it.data);if(it.action==='server'){_crbUiOpen(_crbUiMainItems(),'Radio Browser');}else _crbUiClose();}}
// Standard Windows version of the Radio Browser menu, used when overlay menus are turned off.
let _crbAnchorX = 0;
function _crbNativeOpen(items, title) {
    const picks = [];
    const build = (list) => {
        const menu = FT_MENU.create();
        let rows = 0;
        list.forEach((it) => {
            if (it.separator) { menu.AppendMenuSeparator(); return; }
            let label = it.label.replace(/\s+>$/, '').replace(/&/g, '&&');
            const checked = label.indexOf('[x] ') === 0;
            label = label.replace(/^(\[x\] | {4})/, '');
            if (it.submenu) { build(it.submenu.items).AppendTo(menu, 0, label); rows++; return; }
            picks.push(it);
            // Start a new column every 35 rows so long station lists stay on screen.
            const column = rows && rows % 35 === 0 ? 0x20 : 0;
            menu.AppendMenuItem((it.disabled ? 1 : 0) | (checked ? 8 : 0) | column, picks.length, label);
            rows++;
        });
        return menu;
    };
    const menu = build(items);
    _crbUiClose();
    // Deferred so the modal menu does not run inside the notification handler.
    setTimeout(() => {
        menu.show(_crbAnchorX, 0, title || 'Radio Browser', (id) => { if (picks[id - 1]) _crbUiClick({ item: picks[id - 1] }); });
    }, 10);
}
function _crbUiPaintStationsFromState(){const p=_crbUi.page,start=p*100,end=Math.min(start+100,_crbUi.stations.length),items=[];for(let i=start;i<end;i++){const s=_crbUi.stations[i],d=[s.bitrate?s.bitrate+' kbps':'',s.codec||'',s.clickcount!=null?s.clickcount+' clicks':''].filter(Boolean).join(' - ');items.push(_crbUiItem(s.name,'station',{station:s},null,d));}if(end<_crbUi.stations.length)items.push(_crbUiItem('Next 100 stations   >','page',{page:p+1}));if(p>0)items.push(_crbUiItem('Previous 100 stations','page',{page:p-1}));items.push({separator:true},_crbUiItem('Back to Radio Browser menu','back'),_crbUiItem('Close','close'));_crbUiOpen(items,_crbUi.title+' - '+_crbUi.stations.length+' stations - '+(start+1)+'-'+end);_crbUi.stationMode=true;}
function _crbUiMouseMove(x,y){_crbInside=true;const h=_crbUiHit(x,y);if(!h){_crbUi.hover=-1;for(let i=0;i<_crbUi.levels.length;i++)_crbUi.levels[i].hover=-1;window.Repaint();return true;}for(let i=0;i<_crbUi.levels.length;i++)_crbUi.levels[i].hover=-1;const lev=_crbUi.levels[h.level];if(lev)lev.hover=h.index;_crbUi.hover=h.index;window.Repaint();return true;}
function _crbUiMouseUp(x,y){const h=_crbUiHit(x,y);if(!h){_crbUiClose();return true;}if(h.index===-1&&h.level>0&&_crbUi.levels[h.level].overlay){_crbUi.levels.length=h.level;window.Repaint();return true;}if(h.index>=0)_crbUiClick(h);return true;}
function _crbUiWheel(step){const a=_crbUi.levels[_crbUi.levels.length-1],max=Math.max(0,a.items.length-_crbUiMax);a.scroll=Math.max(0,Math.min(max,(a.scroll||0)-(step>0?3:-3)));_crbUi.hover=-1;window.Repaint();return true;}
// Rank advertised formats on request. Names alone cannot prove two streams are the same station.
function radioResults(items) {
    if (lowDataFirst) {
        const cost = item => Number(item.bitrate) > 0 ? Number(item.bitrate) : Infinity;
        return items.slice().sort((a,b) => cost(a) - cost(b));
    }
    if (!qualityFirst) return items;
    const lossless = s => /^(?:flac|alac|wav|pcm)$/i.test(String(s.codec || '')) ? 1 : 0;
    const rate = s => Math.max(0, Number(s.bitrate) || 0);
    return items.slice().sort((a, b) => lossless(b) - lossless(a) || rate(b) - rate(a));
}

function _crbUiNotify(name,info){if(name==='footuner_crb_ui_open'){_crbInside=false;_crbAnchorX=Number(info)||0;_crbUiOpen(_crbUiMainItems(),'Radio Browser');return true;}if(name==='footuner_crb_ui_stations'){try{const d=JSON.parse(info);_crbUi.stations=radioResults(d.stations || []);_crbUi.title=d.title||'Stations';_crbUi.page=0;_crbUiPaintStationsFromState();}catch(e){}return true;}if(name==='footuner_crb_ui_page'){_crbUi.page=Math.max(0,Number(info)||0);_crbUiPaintStationsFromState();return true;}if(name==='footuner_crb_ui_error'){_crbUiOpen([_crbUiItem(String(info),'',{},null,'',true),_crbUiItem('Close','close')],'Radio Browser error');return true;}return false;}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    _crbUiMax = Math.max(1, Math.min(16, Math.floor((wh - _crbUiHead - 2 * _crbUiPad - scalePx(16) - 16) / _crbUiRow)));
    for (const level of _crbUi.levels) {
        level.scroll = Math.min(level.scroll || 0, Math.max(0, level.items.length - _crbUiMax));
    }
    const inset = scalePx(10);
    searchRect = { x: inset, y: scalePx(34), w: Math.max(1, ww - 2 * inset), h: scalePx(32) };
    clearRect = { x: searchRect.x + searchRect.w - scalePx(28), y: searchRect.y + 3, w: scalePx(24), h: Math.max(16, searchRect.h - 6) };
    const showGroup = ww >= scalePx(172);
    groupBtnRect = { x: ww - inset - (showGroup ? scalePx(42) : 0), y: scalePx(7), w: showGroup ? scalePx(42) : 0, h: scalePx(21) };
    scanBtnRect = { x: groupBtnRect.x - scalePx(showGroup ? 60 : 56), y: scalePx(6), w: scalePx(56), h: scalePx(24) };
    clampScroll();
}

const panelScroll = FT_PRO.createScrollbar(value => {
    scrollY = value;
    baseCache.invalidate();
});

function _ftStationsBasePaint(gr) {
    // Oldest first: drop song labels that are too old, so the cached picture never shows them
    for (const [key, time] of liveSeen) {
        if (Date.now() - time < LIVE_TTL) break;
        forgetLive(key);
    }
    baseCache.paint(gr, ww, wh);
    panelScroll.reset();
    if (ww < 60 || wh < 60) return;
    if (hotScanBtn && scanBtnRect.x >= scalePx(8)) drawScanButton(gr, true);
    if (hotGroupBtn && groupBtnRect.w > 0) drawGroupButton(gr, true);
    if (hotSearch || hotClear) drawSearchBox(gr, hotSearch, hotClear);
    if (searchFocused && caretVisible) drawSearchCaret(gr);

    const viewH = wh - HEADER_H;
    if (viewH <= 10 || !displayRows.length) return;
    if (displayRows[hotRowIdx] || displayRows[keyRow]) {
        const clipped = safePushClip(gr, 0, HEADER_H, Math.max(1, ww - 1), viewH);
        try {
            if (displayRows[hotRowIdx]) drawRow(gr, hotRowIdx, true);
            if (keyRow !== hotRowIdx && displayRows[keyRow]) drawRow(gr, keyRow, true);
        } finally {
            safePopClip(gr, clipped);
        }
    }
    if (totalListH > viewH) panelScroll.draw(gr, ww, HEADER_H, viewH, viewH, totalListH, scrollY);
}

function drawScanButton(gr, hot) {
    const hasLive = liveNowPlaying.size > 0;
    drawBevelButton(
        gr,
        scanBtnRect.x, scanBtnRect.y, scanBtnRect.w, scanBtnRect.h,
        scanActive ? THEME.surfaceActive : (hot ? THEME.surface3 : THEME.surface2),
        scanActive ? THEME.amber : (hasLive ? THEME.accent : (hot ? THEME.textSecondary : THEME.border)),
        scanActive,
        scanActive ? THEME.amber : (hasLive ? THEME.accent : null)
    );
    gr.GdiDrawText(scanActive ? 'STOP' : canResumeScan() ? 'RESUME' : 'SCAN', fGroupBtn, scanActive ? THEME.amber : (hasLive || hot ? THEME.textPrimary : THEME.textSecondary), scanBtnRect.x, scanBtnRect.y, scanBtnRect.w, scanBtnRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

function drawGroupButton(gr, hot) {
    drawBevelButton(
        gr,
        groupBtnRect.x, groupBtnRect.y, groupBtnRect.w, groupBtnRect.h,
        groupMode ? THEME.surfaceActive : (hot ? THEME.surface3 : THEME.surface2),
        groupMode ? THEME.accent : (hot ? THEME.textSecondary : THEME.border),
        groupMode,
        groupMode ? THEME.accent : null
    );
    gr.GdiDrawText(groupMode ? 'GRP' : 'A-Z', fGroupBtn, groupMode || hot ? THEME.textPrimary : THEME.textSecondary, groupBtnRect.x, groupBtnRect.y, groupBtnRect.w, groupBtnRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

function searchTextWidth() {
    return Math.max(10, searchRect.w - (filterQuery ? 34 : 18));
}

function drawSearchBox(gr, hot, clearHot) {
    gr.FillSolidRect(searchRect.x, searchRect.y, searchRect.w, searchRect.h, (searchFocused || hot) ? THEME.surface2 : THEME.canvas);
    gr.DrawRect(searchRect.x, searchRect.y, searchRect.w - 1, searchRect.h - 1, 1,
        (searchFocused || filterQuery) ? THEME.accent : (hot ? THEME.textSecondary : THEME.border));
    const searchTxt = filterQuery ? filterQuery : (searchFocused ? '' : (ww < scalePx(240) ? 'Filter...' : 'Station, genre or song...'));
    if (searchTxt) {
        gr.GdiDrawText(searchTxt, fSearch, filterQuery ? THEME.textPrimary : THEME.textMuted,
            searchRect.x + 10, searchRect.y, searchTextWidth(), searchRect.h,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }
    if (filterQuery) {
        gr.GdiDrawText('\u2715', fSub, clearHot ? THEME.textPrimary : THEME.textSecondary,
            clearRect.x, clearRect.y, clearRect.w, clearRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
}

function drawSearchCaret(gr) {
    const qW = filterQuery ? Math.min(searchTextWidth() - 2, Math.ceil(gr.CalcTextWidth(filterQuery, fSearch))) : 0;
    gr.FillSolidRect(searchRect.x + 10 + qW, searchRect.y + scalePx(7), 1, Math.max(8, searchRect.h - scalePx(14)), THEME.accent);
}

function paintBase(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    gr.FillSolidRect(ww - 1, 0, 1, wh, THEME.borderSoft);
    if (ww < 60 || wh < 60) return;

    // 1. Header section title + count + SCAN + collapsible-groups toggle + recessed search bay
    gr.SetSmoothingMode(0);
    const showScan = scanBtnRect.x >= scalePx(8);
    const left = searchRect.x;
    const right = showScan ? scanBtnRect.x - scalePx(6) : ww - left;
    const count = scanActive ? scanCompleted + '/' + scanTotal : filteredStations.length + '/' + allStations.length;
    const countW = Math.ceil(gr.CalcTextWidth(count, fSection)) + scalePx(4);
    const showCount = right - left >= countW + (scanActive ? 0 : scalePx(70));
    const titleW = right - left - (showCount ? countW + scalePx(6) : 0);
    const title = titleW >= gr.CalcTextWidth('STATION DIRECTORY', fSection) ? 'STATION DIRECTORY' : 'STATIONS';
    if (titleW >= gr.CalcTextWidth(title, fSection)) {
        gr.GdiDrawText(title, fSection, THEME.textSecondary, left, scanBtnRect.y, titleW, scanBtnRect.h, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    }
    if (showCount) {
        gr.GdiDrawText(count, fSection, THEME.amber, right - countW, scanBtnRect.y, countW, scanBtnRect.h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
    }
    if (scanActive && scanTotal) {
        const y = searchRect.y - scalePx(4);
        gr.FillSolidRect(left, y, searchRect.w, scalePx(2), THEME.border);
        gr.FillSolidRect(left, y, Math.floor(searchRect.w * scanCompleted / scanTotal), scalePx(2), THEME.amber);
    }
    if (showScan) drawScanButton(gr, false);
    if (groupBtnRect.w > 0) drawGroupButton(gr, false);
    drawSearchBox(gr, false, false);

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

    const clipped = safePushClip(gr, 0, viewY, Math.max(1, ww - 1), viewH);
    try {
        for (let i = firstVisibleRow(scrollY); i < displayRows.length; i++) {
            if (viewY + displayRows[i].y - scrollY > wh) break;
            drawRow(gr, i, false);
        }
    } finally {
        safePopClip(gr, clipped);
    }
}

function drawRow(gr, i, isHot) {
    const row = displayRows[i];
    const ry = HEADER_H + row.y - scrollY;
    if (ry + row.h < HEADER_H || ry > wh) return;
    const thumbInner = THUMB_SZ - 4;
    const cardRightPad = totalListH > wh - HEADER_H ? 14 : 10;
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
        return;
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
    const showLogo = cw >= scalePx(180);
    const logoEntry = showLogo && getCachedLogo(logoCache, s.logo, thumbInner, thumbInner);
    if (logoEntry) {
        gr.FillSolidRect(thumbX - 1, thumbY - 1, THUMB_SZ + 2, THUMB_SZ + 2, THEME.canvas);
        gr.DrawRect(thumbX - 1, thumbY - 1, THUMB_SZ + 1, THUMB_SZ + 1, 1, isActive ? THEME.accent : THEME.border);
        drawBitmapFit(gr, logoEntry, thumbX + 2, thumbY + 2, thumbInner, thumbInner);
    } else if (showLogo) {
        const c = colorFromString(s.name);
        gr.FillSolidRect(thumbX, thumbY, THUMB_SZ, THUMB_SZ, THEME.canvas);
        gr.DrawRect(thumbX, thumbY, THUMB_SZ - 1, THUMB_SZ - 1, 1, withAlpha(c, 150));
        gr.GdiDrawText(initialsFromName(s.name), fInit, c, thumbX, thumbY, THUMB_SZ, THUMB_SZ, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    // Name + Genre/Bitrate/Format subtitle (high-visibility typography)
    const tx = showLogo ? thumbX + THUMB_SZ + scalePx(12) : thumbX;
    const tw = Math.max(20, cx + cw - tx - 10);
    const subParts = [];
    if (s.online === false) subParts.push('Offline');
    if (s.genre) subParts.push(s.genre);
    if (s.bitrate) subParts.push(s.bitrate + ' kbps');
    if (s.format) subParts.push(s.format.toUpperCase());
    row.cut = gr.CalcTextWidth(s.name, fName) > tw;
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


function on_paint(gr) { _ftStationsBasePaint(gr); _crbUiPaint(gr); }
function on_mouse_move(x,y) { if(_crbUi.open){if (!browserScroll.move(x,y)) _crbUiMouseMove(x,y);return;} _ftStationsBaseMouseMove(x,y); }
function on_mouse_leave() { if(_crbUi.open){browserScroll.up();_crbInside=false;return;} _ftStationsBaseMouseLeave(); }
function on_mouse_lbtn_down(x,y) { if(_crbUi.open){browserScroll.down(x,y);return;} _ftStationsBaseMouseDown(x,y); }
function on_mouse_lbtn_up(x,y) { if(_crbUi.open){if (!browserScroll.up()) _crbUiMouseUp(x,y);return;} _ftStationsBaseMouseUp(x,y); }
function on_mouse_wheel(step) { if(_crbUi.open){_crbUiWheel(step);return;} _ftStationsBaseMouseWheel(step); }
function on_mouse_rbtn_up(x,y) { if(_crbUi.open){_crbUiClose();return true;} return _ftStationsBaseMouseRight(x,y); }

function firstVisibleRow(y) {
    let lo = 0, hi = displayRows.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const row = displayRows[mid];
        if (row.y + row.h <= y) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function rowIndexAt(x, y) {
    if (y < HEADER_H || x < 4 || x > ww - 8) return -1;
    const contentY = y - HEADER_H + scrollY;
    const i = firstVisibleRow(contentY);
    return i < displayRows.length && displayRows[i].y <= contentY ? i : -1;
}

function inSearchRect(x, y) {
    return x >= searchRect.x && x <= searchRect.x + searchRect.w && y >= searchRect.y && y <= searchRect.y + searchRect.h;
}

function inClearRect(x, y) {
    return !!(filterQuery && x >= clearRect.x && x <= clearRect.x + clearRect.w && y >= clearRect.y && y <= clearRect.y + clearRect.h);
}

function inGroupBtnRect(x, y) {
    return groupBtnRect.w > 0 && x >= groupBtnRect.x && x <= groupBtnRect.x + groupBtnRect.w && y >= groupBtnRect.y && y <= groupBtnRect.y + groupBtnRect.h;
}

function inScanBtnRect(x, y) {
    return scanBtnRect.x >= scalePx(8) && x >= scanBtnRect.x && x <= scanBtnRect.x + scanBtnRect.w && y >= scanBtnRect.y && y <= scanBtnRect.y + scanBtnRect.h;
}

function _ftStationsBaseMouseMove(x, y) {
    if (panelScroll.move(x, y)) return;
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
        showRowTip(displayRows[idx]);
        window.SetCursor((inS || inC || inG || inSc || idx >= 0) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

// Full name of a station whose name is cut off
let rowTip = null, rowTipText = '';
function showRowTip(row) {
    const text = row && row.cut ? row.station.name : '';
    if (text === rowTipText) return;
    rowTipText = text;
    try {
        if (!rowTip) rowTip = window.CreateTooltip();
        if (text) {
            rowTip.Text = text;
            rowTip.Activate();
        } else {
            rowTip.Deactivate();
        }
    } catch (e) {}
}

function _ftStationsBaseMouseLeave() {
    showRowTip(null);
    panelScroll.up();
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

function _ftStationsBaseMouseDown(x, y) {
    if (panelScroll.down(x, y)) return;
    if (inClearRect(x, y)) { downTarget = 'clear'; return; }
    if (inSearchRect(x, y)) { downTarget = 'search'; return; }
    if (inScanBtnRect(x, y)) { downTarget = scanActive ? 'stop_dial' : 'scan_dial'; return; }
    if (inGroupBtnRect(x, y)) { downTarget = 'group_toggle'; return; }
    const idx = rowIndexAt(x, y);
    downTarget = idx >= 0 ? ('row:' + idx) : '';
    downRow = displayRows[idx];
}

function _ftStationsBaseMouseUp(x, y) {
    if (panelScroll.up()) return;
    const wasTarget = downTarget;
    downTarget = '';
    if (wasTarget === 'clear' && inClearRect(x, y)) {
        setQuery('');
        return;
    }
    if (wasTarget === 'search' && inSearchRect(x, y)) {
        setSearchFocus(true);
        return;
    }
    if (searchFocused) setSearchFocus(false);
    if ((wasTarget === 'scan_dial' || wasTarget === 'stop_dial') && inScanBtnRect(x, y)) {
        if (wasTarget === 'stop_dial') { if (scanActive) stopScan(false); }
        else if (!scanActive) scanLiveDial();
        return;
    }
    if (wasTarget === 'group_toggle' && inGroupBtnRect(x, y)) {
        toggleGroupMode();
        return;
    }
    const idx = rowIndexAt(x, y);
    if (idx >= 0 && wasTarget === ('row:' + idx)) {
        activateDirectoryRow(downRow); // a scan result may have moved another row here since the press
    }
}

function activateDirectoryRow(row) {
    if (row.kind === 'group') {
        if (collapsedGroups.has(row.name)) collapsedGroups.delete(row.name);
        else collapsedGroups.add(row.name);
        rebuildDisplayRows();
        clampScroll();
        repaintAll();
    } else if (row.station) {
        playStation(row.station);
    }
}

function _ftStationsBaseMouseWheel(step) {
    showRowTip(null);
    const before = scrollY;
    scrollY -= step * ROW_H;
    clampScroll();
    if (scrollY === before) return;
    if (lastMouseX >= 0 && lastMouseY >= 0) {
        hotRowIdx = rowIndexAt(lastMouseX, lastMouseY);
    }
    repaintAll();
}

function collapseAllGroups() {
    for (let i = 0; i < filteredStations.length; i++) {
        collapsedGroups.add(normalizeGroupName(filteredStations[i] && filteredStations[i].genre));
    }
    rebuildDisplayRows();
    clampScroll();
    repaintAll();
}

function expandAllGroups() {
    collapsedGroups.clear();
    rebuildDisplayRows();
    clampScroll();
    repaintAll();
}

function removeStationFromCatalog(st) {
    if (!st) return false;
    const list = loadCatalog(true);
    const next = list.filter((s) => {
        if (!s) return false;
        if (st.id && s.id && String(s.id) === String(st.id)) return false;
        if (st.url && s.url && urlsMatch(s.url, st.url)) return false;
        return true;
    });
    if (next.length === list.length) return false;
    if (!saveCatalog(next)) return false;
    try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
    try { window.NotifyOthers('notify', 'Removed station: ' + st.name); } catch (e) {}
    reloadStations(true);
    return true;
}

// Fetch only selected stations, never the entire catalog at startup.
let autoLogos = window.GetProperty('ft_fetch_icons', false);
const logoJobs = new Map(), missedLogos = new Set();
function fetchStationLogo(st, manual) {
    if (!st || st.logo || (!manual && (!autoLogos || st.logoDisabled)) || logoJobs.size >= 3) return;
    const site = /^https?:\/\/([^/?#]+)/i.exec(String(st.homepage || ''));
    const source = FT_PRO.artworkSource(st.logoSource) ||
        (site ? FT_PRO.artworkSource('https://' + site[1] + '/favicon.ico') : '');
    if (!source || typeof utils.DownloadFileAsync !== 'function') {
        if (manual) window.NotifyOthers('notify', 'No directory icon available. Use Set station logo.');
        return;
    }
    const dir = STATIONS_DIR + 'logos\\';
    const path = dir + FT_PRO.shortUrlHash(source) + '.img';
    if (logoJobs.has(path) || (!manual && missedLogos.has(path))) return;
    const timer = setTimeout(() => { logoJobs.delete(path); }, 20000);
    logoJobs.set(path, { url: st.url, manual, timer });
    try {
        FT_PRO.ensureDir(dir);
        if (utils.FileTest(path, 'e') && !manual) on_download_file_done(path, true);
        else utils.DownloadFileAsync(source, path);
    } catch (e) { on_download_file_done(path, false); }
}

function on_download_file_done(path, success) {
    const job = logoJobs.get(path);
    if (!job) return;
    clearTimeout(job.timer);
    logoJobs.delete(path);
    let image = null;
    try {
        if (success && utils.FileTest(path, 'e') && utils.GetFileSize(path) <= 2097152) image = gdi.Image(path);
    } catch (e) {}
    if (!image || !image.Width || !image.Height || image.Width > 2048 || image.Height > 2048) {
        if (missedLogos.size >= 128) missedLogos.clear();
        missedLogos.add(path);
        if (job.manual) window.NotifyOthers('notify', 'No readable icon found. Use Set station logo.');
        return;
    }
    const list = loadCatalog(true).slice();
    const i = list.findIndex(s => s && urlsMatch(s.url, job.url));
    if (i < 0 || list[i].logo || (list[i].logoDisabled && !job.manual)) return;
    list[i] = { ...list[i], logo: path, logoDisabled: false };
    if (!saveCatalog(list)) return;
    const local = allStations.find(s => s && urlsMatch(s.url, job.url));
    if (local) local.logo = path;
    logoCache.delete(path);
    missedLogos.delete(path);
    window.NotifyOthers('footuner_reload_stations', '1');
    repaintAll();
}

function editStationLogo(st, remove) {
    let path = '';
    if (!remove) {
        try {
            path = String(utils.InputBox(window.ID, 'Paste the full path of a local PNG or JPG. Keep the file in this location.',
                'Station logo - ' + st.name, st.logo || '', true) || '').trim().replace(/^"|"$/g, '');
        } catch (e) { return; }
        if (!path) return;
        let image;
        try {
            if (/^[a-z]:[\\/].+\.(png|jpe?g|bmp|webp)$/i.test(path) && utils.FileTest(path, 'e')) image = gdi.Image(path);
        } catch (e) {}
        if (!image || !image.Width || !image.Height) {
            window.NotifyOthers('notify', 'Cannot open that image. Choose a local PNG or JPG.');
            return;
        }
    }
    const list = loadCatalog(true).slice();
    const index = list.findIndex(s => s && urlsMatch(s.url, st.url));
    if (index < 0) return;
    list[index] = { ...list[index], logo: path, logoDisabled: remove };
    if (!saveCatalog(list)) {
        window.NotifyOthers('notify', 'Could not save the station logo.');
        return;
    }
    logoCache.delete(st.logo);
    logoCache.delete(path);
    reloadStations(false);
    window.NotifyOthers('footuner_reload_stations', '1');
    window.NotifyOthers('notify', (remove ? 'Logo removed: ' : 'Logo updated: ') + st.name);
}

function _ftStationsBaseMouseRight(x, y) {
    const idx = rowIndexAt(x, y);
    const row = idx >= 0 ? displayRows[idx] : null;
    const st = (row && row.kind === 'station') ? row.station : null;
    const grpName = groupMode ? (row && row.kind === 'group' ? row.name : (st ? normalizeGroupName(st.genre) : '')) : '';
    const m = FT_MENU.create();
    if (st) {
        m.AppendMenuItem(0, 1, 'Play "' + st.name + '"');
        m.AppendMenuItem(0, 2, 'Pin to QuickPresets');
        m.AppendMenuItem(0, 6, 'Copy Stream URL');
        if (st.picked) m.AppendMenuItem(0, 27, 'Restore and lock original address');
        else if (!st.lockStream && st.bitrate && st.format) m.AppendMenuItem(0, 26, 'Check for higher quality on next play');
        m.AppendMenuItem(st.lockStream ? 8 : 0, 23, 'Lock current address (no upgrades or backups)');
        m.AppendMenuItem(st.disableReconnect ? 8 : 0, 24, 'Disable reconnect for this station');
        m.AppendMenuItem(0, 16, st.logo ? 'Change station logo...' : 'Set station logo...');
        if (!st.logo) m.AppendMenuItem(0, 19, 'Fetch directory or website icon');
        if (st.logo) m.AppendMenuItem(0, 17, 'Remove station logo');
        m.AppendMenuItem(0, 15, 'Remove "' + st.name + '" from Directory');
        m.AppendMenuItem(0x800, 0, '');
    }
    const text = filterQuery.trim().toLowerCase();
    const scanFound = text ? allStations.filter((s) => matchesText(s, text)).length : 0;
    m.AppendMenuItem(0, 11, scanActive ? 'Stop scan' : canResumeScan() ? 'Resume unfinished scan' : (scanFound ? 'Scan the ' + scanFound + ' stations found' : 'Scan Dial (What\'s On Air Now)'));
    if (!scanActive) m.AppendMenuItem(0, 18, 'Scan all eligible stations');
    m.AppendMenuItem(groupMode ? 8 : 0, 7, 'Group Stations by Genre (Collapsible)');
    if (groupMode) {
        if (grpName) {
            const isCol = collapsedGroups.has(grpName);
            m.AppendMenuItem(0, 14, (isCol ? 'Expand "' : 'Collapse "') + grpName + '"');
        }
        m.AppendMenuItem(0, 12, 'Collapse All Groups');
        m.AppendMenuItem(0, 13, 'Expand All Groups');
    }
    m.AppendMenuItem(0, 8, 'Import Stations (.m3u8 / PyRadio .csv)...');
    m.AppendMenuItem(0, 9, 'Export Catalog to M3U8');
    m.AppendMenuItem(0, 10, 'Export Catalog to CSV (PyRadio format)');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Reload Station Catalog');
    if (filterQuery) m.AppendMenuItem(0, 4, 'Clear Filter');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(lightScan ? 8 : 0, 21, 'Light scan (12 stations, 2 requests at a time)');
    m.AppendMenuItem(qualityFirst ? 8 : 0, 22, 'Radio Browser: list lossless and high bitrates first');
    m.AppendMenuItem(lowDataFirst ? 8 : 0, 25, 'Radio Browser: lower bitrates first');
    m.AppendMenuItem(autoLogos ? 8 : 0, 20, 'Fetch missing icons on playback');
    m.AppendMenuItem(0, 5, 'Configure Station Browser...');
    m.show(x, y, '', (choice) => {
    if (choice === 1 && st) playStation(st);
    else if (choice === 2 && st) window.NotifyOthers('footuner_pin_preset', JSON.stringify(st));
    else if (choice === 26 && st) FT_PRO.checkStationQuality(st);
    else if (choice === 27 && st && FT_PRO.keepPicked(st, true)) reloadStations(true);
    else if ((choice === 23 || choice === 24) && st) {
        const key = choice === 23 ? 'lockStream' : 'disableReconnect';
        if (FT_PRO.updateStationOptions(st, { [key]: !st[key] })) reloadStations(true);
        else window.NotifyOthers('notify', 'Could not save station preferences');
    }
    else if (choice === 6 && st) {
        try {
            utils.SetClipboardText(st.url);
            window.NotifyOthers('notify', 'Copied URL: ' + st.name);
        } catch (e) {}
    } else if (choice === 15 && st) removeStationFromCatalog(st);
    else if ((choice === 16 || choice === 17) && st) editStationLogo(st, choice === 17);
    else if (choice === 21) {
        lightScan = !lightScan;
        window.SetProperty('ft_light_scan', lightScan);
    } else if (choice === 22 || choice === 25) {
        lowDataFirst = choice === 25 && !lowDataFirst;
        qualityFirst = choice === 22 && !qualityFirst;
        window.SetProperty('ft_low_data_first', lowDataFirst);
        window.SetProperty('ft_quality_first', qualityFirst);
    }
    else if (choice === 19 && st) fetchStationLogo(st, true);
    else if (choice === 20) {
        autoLogos = !autoLogos;
        window.SetProperty('ft_fetch_icons', autoLogos);
    }
    else if (choice === 11) scanLiveDial();
    else if (choice === 18 && !scanActive) scanLiveDial(true);
    else if (choice === 7) toggleGroupMode();
    else if (choice === 12) collapseAllGroups();
    else if (choice === 13) expandAllGroups();
    else if (choice === 14 && grpName) {
        if (collapsedGroups.has(grpName)) collapsedGroups.delete(grpName);
        else collapsedGroups.add(grpName);
        rebuildDisplayRows();
        clampScroll();
        repaintAll();
    } else if (choice === 8) {
        try {
            const fp = utils.InputBox(window.ID, 'Path to .m3u / .m3u8 or PyRadio .csv (Name,URL):', 'Import Stations', STATIONS_DIR + 'stations.csv', true);
            if (fp && fp.trim()) {
                const res = importStationsFromFile(fp);
                window.NotifyOthers('notify', res.ok ? ('Imported ' + res.added + ' stations') : (res.failed ? 'Could not save the stations' : 'Import failed'));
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
    else if (choice === 4) setQuery('');
    else if (choice === 5) window.ShowConfigure();
    });
    return true;
}

function on_char(code) {
    if (!searchFocused) return;
    if (typeof code !== 'number' || code < 32 || code === 127) return;
    caretVisible = true;
    setQuery(filterQuery + String.fromCharCode(code));
}

function on_key_down(vkey) {
    const ctrl = (typeof utils.IsKeyPressed === 'function') ? !!utils.IsKeyPressed(0x11) : false;
    if (_crbUi.open) return;
    if (vkey === 27 && scanActive && !searchFocused) { stopScan(false); return; }
    if (!searchFocused) {
        if (vkey === 116) { scanLiveDial(ctrl); return; } // F5 / Ctrl+F5
        if (!ctrl && [38, 40, 36, 35, 33, 34].includes(vkey) && displayRows.length) {
            const page = Math.max(1, Math.floor((wh - HEADER_H) / ROW_H));
            const delta = vkey === 33 ? -page : vkey === 34 ? page : vkey === 38 ? -1 : 1;
            keyRow = vkey === 36 ? 0 : vkey === 35 ? displayRows.length - 1 :
                Math.max(0, Math.min(displayRows.length - 1, keyRow + delta));
            const row = displayRows[keyRow];
            if (row.y < scrollY) scrollY = row.y;
            else if (row.y + row.h > scrollY + wh - HEADER_H) scrollY = row.y + row.h - wh + HEADER_H;
            clampScroll();
            repaintAll();
            return;
        }
        if (vkey === 13 && displayRows[keyRow]) {
            activateDirectoryRow(displayRows[keyRow]);
            return;
        }
        if ((ctrl && vkey === 70) || vkey === 191) {
            setSearchFocus(true);
        }
        return;
    }
    if (vkey === 8) { // Backspace
        if (filterQuery) {
            caretVisible = true;
            setQuery(ctrl ? filterQuery.replace(/\s*\S+\s*$/, '') : filterQuery.slice(0, -1));
        }
    } else if (vkey === 27) { // Escape
        if (filterQuery) {
            caretVisible = true;
            setQuery('');
        } else {
            setSearchFocus(false);
        }
    } else if (vkey === 13) { // Enter
        setSearchFocus(false);
    } else if (ctrl && vkey === 86) { // Ctrl+V paste
        try {
            const clip = String(utils.GetClipboardText() || '').replace(/[\r\n]+/g, ' ').trim();
            if (clip) {
                caretVisible = true;
                setQuery(filterQuery + clip);
            }
        } catch (e) {}
    } else if (ctrl && vkey === 46) { // Ctrl+Delete clear
        if (filterQuery) {
            caretVisible = true;
            setQuery('');
        }
    }
}

function on_focus(is_focused) {
    if (!is_focused && keyRow >= 0) { keyRow = -1; window.Repaint(); }
    if (!is_focused && searchFocused) setSearchFocus(false);
}

function on_playback_new_track() {
    const station = syncActiveUrl();
    fetchStationLogo(station, false);
    repaintAll();
}
function on_playback_stop(reason) {
    if (reason === 0 || reason === 3) FT_PRO.supersedePlayback();
    if (reason === 2) return;
    syncActiveUrl();
    repaintAll();
}
function on_locations_added(taskId, handles) { handleLocationsAdded(taskId, handles); }
function on_http_request_done(taskId, success, responseText, status) {
    if (FT_PRO.handlePlaylistHttpDone(taskId, success, responseText, status)) return;
    const st = success ? (status || 200) : (status || 0);
    if (activeSyncScanCb) { activeSyncScanCb(st, responseText || ''); return; }
    const cb = pendingScanHttp.get(taskId);
    if (!cb) return;
    pendingScanHttp.delete(taskId);
    cb(st, responseText || '');
}
function on_notify_data(name, info) {
    if (name === 'footuner_play_intent') { FT_PRO.supersedePlayback(); return; }
    if (name === 'footuner_backup') { FT_PRO.noteBackup(info); return; }
    if (_crbUiNotify(name, info)) return;
    if (name === 'footuner_reload_stations') reloadStations(true);
    else if (name === 'footuner_theme_changed') { applyThemePreset(info, false); repaintAll(); }
}
function on_script_unload() {
    showRowTip(null);
    if (_crbPoll) {
        try { clearTimeout(_crbPoll); } catch (e) {}
        _crbPoll = null;
    }
    if (caretTimer) {
        try { window.ClearInterval(caretTimer); } catch (e) {}
        caretTimer = null;
    }
    stopScan(true);
    for (const job of logoJobs.values()) clearTimeout(job.timer);
    logoJobs.clear();
    logoCache.clear();
}

applyStationPackRequest();   // setup asked for the recommended stations
reloadStations(true);
syncActiveUrl();

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'stations', host: true });
