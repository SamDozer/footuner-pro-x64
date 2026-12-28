// FooTuner Pro x64 — Top Command, Radio Directories, Transport & Volume Bar
// Load shared theme cleanly; legacy directory modules are lazy-loaded on first directory click (~5ms startup vs ~104ms eager).
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

// Shared globals required by tunein.js, crb.js, live365.js, and icecast.js
let bs = 54;
let dirMenuX = 0;
let statustext = 'Idle';
let xmlhttp = null;
let ml_arr = [];
let ml_dirty = true;
let _dirModulesLoaded = false;

const ffprobe_exe = fb.ProfilePath + 'themes\\footuner\\bin\\ffprobe.exe';
const jq_exe = fb.ProfilePath + 'themes\\footuner\\bin\\jq.exe';
const download_vbs = fb.ProfilePath + 'themes\\footuner\\bin\\download.vbs';
const temp_folder = fb.ProfilePath + 'themes\\footuner\\temp\\';
const mtags_folder = FT_PRO.USER_DATA_DIR + 'mtags\\';
const recordings_folder = FT_PRO.USER_DATA_DIR + 'recordings\\';

function _ftReportStatus(msg) {
    statustext = String(msg || '');
    try {
        if (typeof FT_HEADER !== 'undefined' && FT_HEADER && typeof FT_HEADER.setTempStatus === 'function') {
            FT_HEADER.setTempStatus(statustext);
        }
    } catch (e) {}
    try { window.NotifyOthers('tunein', statustext); } catch (e) {}
}

let _crcTableCache = null;
function makeCRCTable() {
    if (_crcTableCache) return _crcTableCache;
    const crcTable = [];
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
        }
        crcTable[n] = c;
    }
    _crcTableCache = crcTable;
    return crcTable;
}

function crc32(str) {
    const crcTable = makeCRCTable();
    let crc = 0 ^ (-1);
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        crc = (crc >>> 8) ^ crcTable[(crc ^ s.charCodeAt(i)) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
}

function _batEscape(value) {
    return String(value || '')
        .replace(/\^/g, '^^')
        .replace(/\|/g, '^|')
        .replace(/\\/g, '^\\')
        .replace(/&/g, '^&')
        .replace(/>/g, '^>')
        .replace(/</g, '^<')
        .replace(/"/g, "''");
}

function _menuEscape(value) {
    return String(value || '')
        .replace(/\^/g, '^^')
        .replace(/\|/g, '||')
        .replace(/\\/g, '\\\\')
        .replace(/&/g, '&&')
        .replace(/>/g, '>>')
        .replace(/</g, '<<');
}

function compareValues(key, order) {
    const dir = order || 'asc';
    return function innerSort(a, b) {
        if (!a || !b || !Object.prototype.hasOwnProperty.call(a, key) || !Object.prototype.hasOwnProperty.call(b, key)) {
            return 0;
        }
        const varA = (typeof a[key] === 'string') ? a[key].toUpperCase() : a[key];
        const varB = (typeof b[key] === 'string') ? b[key].toUpperCase() : b[key];
        let comparison = 0;
        if (varA > varB) comparison = 1;
        else if (varA < varB) comparison = -1;
        return (dir === 'desc') ? (comparison * -1) : comparison;
    };
}

// Deferred library scan: never blocks startup UI thread; refreshed lazily when opening a directory menu
function _ftOpenAddedStation(filename) {
    return FT_PRO.openAddedStation(filename, 'New Stations');
}

function ml_get_ids() {
    ml_arr = [];
    ml_dirty = false;
    try {
        const media = fb.GetLibraryItems();
        if (!media) return;
        const arr = media.Convert();
        const limit = Math.min(arr.length, 4000);
        const tags = ['STREAM_TUNEIN_ID', 'STREAM_CRB_ID', 'STREAM_LIVE365_MOUNT_ID', 'STREAM_ID_CRC32'];
        for (let i = 0; i < limit; i++) {
            const p = arr[i] && arr[i].Path ? String(arr[i].Path) : '';
            if (p && !/^https?:\/\//i.test(p) && !/\.tags?$/i.test(p) && !/\.m3u8?$/i.test(p)) continue;
            const f = arr[i].GetFileInfo();
            if (!f) continue;
            for (let t = 0; t < tags.length; t++) {
                const idx = f.MetaFind(tags[t]);
                if (idx !== -1) ml_arr.push(f.MetaValue(idx, 0));
            }
        }
    } catch (e) {}
}

// Self-contained fallback shims so legacy directory modules (tunein/crb/live365/icecast)
// work reliably on clean GitHub clones even when profile/themes/footuner/js/samples/ is absent.
function ensureLegacyHelperGlobals() {
    const g = (typeof globalThis !== 'undefined') ? globalThis : this;
    if (typeof g.ONE_DAY === 'undefined') g.ONE_DAY = 86400000;
    if (typeof g.MF_STRING === 'undefined') g.MF_STRING = 0x00000000;
    if (typeof g.MF_GRAYED === 'undefined') g.MF_GRAYED = 0x00000001;
    if (typeof g.MF_CHECKED === 'undefined') g.MF_CHECKED = 0x00000008;
    if (typeof g.MF_MENUBARBREAK === 'undefined') g.MF_MENUBARBREAK = 0x00000020;
    let hasFso = false;
    try { hasFso = (typeof fso !== 'undefined' && !!fso); } catch (e) {}
    if (!hasFso && typeof g.fso === 'undefined') {
        try { g.fso = new ActiveXObject('Scripting.FileSystemObject'); } catch (e) {}
    }
    let hasWsh = false;
    try { hasWsh = (typeof WshShell !== 'undefined' && !!WshShell); } catch (e) {}
    if (!hasWsh && typeof g.WshShell === 'undefined') {
        try { g.WshShell = new ActiveXObject('WScript.Shell'); } catch (e) {}
    }
    if (typeof g._isFile !== 'function') {
        g._isFile = function (file) {
            try { return !!(file && utils.FileTest(file, 'e')); } catch (e) { return false; }
        };
    }
    if (typeof g._fileExpired !== 'function') {
        g._fileExpired = function (file, period) {
            try {
                if (!file || !g._isFile(file)) return true;
                const activeFso = (typeof fso !== 'undefined' && fso) ? fso : g.fso;
                if (activeFso && typeof activeFso.GetFile === 'function') {
                    const lastMod = Date.parse(String(activeFso.GetFile(file).DateLastModified));
                    if (!isNaN(lastMod)) return (Date.now() - lastMod) > (period || g.ONE_DAY);
                }
            } catch (e) {}
            return false;
        };
    }
    if (typeof g._jsonParse !== 'function') {
        g._jsonParse = function (value) {
            try {
                return JSON.parse(String(value || '').replace(/^\uFEFF/, ''));
            } catch (e) {
                return [];
            }
        };
    }
    if (typeof g._fbSanitise !== 'function') {
        g._fbSanitise = function (value) {
            return FT_PRO.sanitizeFilename(value);
        };
    }
    if (typeof g.he === 'undefined') {
        g.he = {
            decode: function (s) {
                return String(s || '')
                    .replace(/&amp;/g, '&')
                    .replace(/&lt;/g, '<')
                    .replace(/&gt;/g, '>')
                    .replace(/&quot;/g, '"')
                    .replace(/&#39;|&apos;/g, "'");
            },
        };
    }
    if (typeof g._ === 'undefined') {
        g._ = {
            forEach: function (collection, iteratee) {
                if (!collection || typeof iteratee !== 'function') return collection;
                if (Array.isArray(collection)) {
                    for (let i = 0; i < collection.length; i++) {
                        if (iteratee(collection[i], i, collection) === false) break;
                    }
                } else {
                    const ks = Object.keys(collection);
                    for (let i = 0; i < ks.length; i++) {
                        if (iteratee(collection[ks[i]], ks[i], collection) === false) break;
                    }
                }
                return collection;
            },
        };
    }
}

// Lazy loader for legacy directory libraries + 4 directory modules (zero startup parse overhead)
function ensureDirModulesLoaded() {
    if (_dirModulesLoaded) return true;
    _dirModulesLoaded = true;
    if (!xmlhttp) {
        try { xmlhttp = new ActiveXObject('Microsoft.XMLHTTP'); } catch (e) {}
    }
    const compBase = (typeof fb.ComponentPath === 'string' && fb.ComponentPath) ? fb.ComponentPath : '';
    const libGroups = [
        [
            fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js',
            compBase ? (compBase + 'samples\\complete\\js\\lodash.min.js') : '',
        ],
        [
            fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\helpers.js',
            compBase ? (compBase + 'samples\\complete\\js\\helpers.js') : '',
        ],
        [
            fb.ProfilePath + 'themes\\footuner\\bin\\he.js',
        ],
    ];
    for (let i = 0; i < libGroups.length; i++) {
        const candidates = libGroups[i];
        for (let k = 0; k < candidates.length; k++) {
            const p = candidates[k];
            if (p && utils.FileTest(p, 'e')) {
                try { include(p); } catch (e) {}
                break;
            }
        }
    }
    // Re-bind Header's cleanup immediately so helpers.js's function on_script_unload() cannot clobber it
    if (typeof _headerScriptUnload === 'function') on_script_unload = _headerScriptUnload;

    // Guarantee all required helper globals exist even if both profile & component samples folders are absent
    ensureLegacyHelperGlobals();
    FT_PRO.ensureDir(mtags_folder);
    FT_PRO.ensureDir(temp_folder);
    FT_PRO.ensureDir(FT_PRO.STATIONS_DIR);

    const mods = [
        'themes\\footuner\\js\\tunein.js',
        'themes\\footuner\\js\\crb.js',
        'themes\\footuner\\js\\live365.js',
        'themes\\footuner\\js\\icecast.js',
    ];
    for (let i = 0; i < mods.length; i++) {
        try {
            const p = fb.ProfilePath + mods[i];
            if (utils.FileTest(p, 'e')) include(p);
        } catch (e) {
            console.log('FooTuner Pro dir module load warn:', mods[i], String(e));
        }
    }
    return true;
}

// Lazy global entry-point shims: calling any directory menu directly loads modules on first invocation
var tunein_main_menu = function _lazyTunein() {
    ensureDirModulesLoaded();
    if (tunein_main_menu !== _lazyTunein) return tunein_main_menu();
};
var crb_main_menu = function _lazyCrb() {
    ensureDirModulesLoaded();
    if (crb_main_menu !== _lazyCrb) return crb_main_menu();
};
var live365_main_menu = function _lazyLive365() {
    ensureDirModulesLoaded();
    if (live365_main_menu !== _lazyLive365) return live365_main_menu();
};
var icecast_main_menu = function _lazyIcecast() {
    ensureDirModulesLoaded();
    if (icecast_main_menu !== _lazyIcecast) return icecast_main_menu();
};

// Encapsulate all Header UI state inside a strict closure so nothing collides with directory globals
var FT_HEADER = (function () {
    'use strict';

    const {
        DT_LEFT: H_LEFT, DT_CENTER: H_CENTER, DT_VCENTER: H_VCENTER, DT_SINGLELINE: H_SINGLE,
        DT_NOPREFIX: H_NOPREFIX, DT_END_ELLIPSIS: H_ELLIPSIS,
        IDC_ARROW: H_ARROW, IDC_HAND: H_HAND,
        THEME, RGBA, blendCol, withAlpha, scalePx, makeFont, makeMonoFont, drawBevelButton, getThemePreset, applyThemePreset,
        getCachedLogo, drawBitmapFit, createPaintCache, steadyBitrate, restoreThemeColours,
        evalTF, APP_VERSION, GITHUB_REPO, compareSemver, openUrlExternal,
        addPlaylistFileNative, addDirectStation, formatSampleRate,
        exportCatalogToM3u, exportCatalogToCsv, importStationsFromFile,
        countPackStations, countMissingPackStations, addStationPack, removeStationPack,
        MASTER_M3U_PATH, STATIONS_DIR,
    } = FT_PRO;

    // Derive paths directly (never inspect tunein.js/icecast.js lexical consts -> eliminates SpiderMonkey TDZ risk)
    const hdrSettingsFile = FT_PRO.USER_DATA_DIR + 'settings.ini';
    const hdrUrlBat = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\url2mtag.bat"';

    let ww = 0, wh = 0;
    // Layouts without the grey Columns UI menu bar set FT_MENU_ROW and give this panel 86 px instead of 60.
    // mh is the height of the menu row on top, wh the height of the bar below it.
    const MENU_ROW = typeof FT_MENU_ROW !== 'undefined' && FT_MENU_ROW === true;
    let mh = 0;
    let menuShut = { id: '', at: 0 };
    let hotId = '';
    let hotVol = false;
    let downId = '';
    let dragVol = false;
    const brandLogoCache = new Map();
    const BRAND_LOGO_PATH = fb.ProfilePath + 'themes\\footuner\\images\\footuner_logo_sm.png';
    let statusNote = '';
    let statusTimer = null;
    let sleepEndMs = 0;
    let sleepTimer = null;
    let updateBootTimer = null;
    let coloursTimer = null;
    let recordingActive = false;
    let badgeBitrate = '';
    // Everything except the volume slider and the hovered or pressed button, which are drawn on top
    const baseCache = createPaintCache((gr) => paintBase(gr));
    let basePlaying = false;
    let baseMuted = false;
    function repaintAll() {
        baseCache.invalidate();
        window.Repaint();
    }
    let cachedStreamBadge = 'STANDBY';
    // IsPlaying becomes true before the decoder opens a network stream.
    let buffering = false;
    let updateInfo = { available: false, latestTag: '', releaseUrl: 'https://github.com/' + GITHUB_REPO + '/releases/latest', checking: false };
    const pendingHdrHttp = new Map();
    let activeSyncHdrHttp = null;

    function isAutoUpdateEnabled() {
        try { return String(utils.ReadINI(hdrSettingsFile, 'updater', 'auto_check') || '1') !== '0'; } catch (e) { return true; }
    }

    function hdrHttpGetAsync(url, cb) {
        const hdrs = { 'User-Agent': 'FooTunerPro/' + APP_VERSION, 'Accept': 'application/vnd.github+json' };
        try {
            if (typeof utils.HTTPRequestAsync === 'function') {
                let handledSync = false;
                const prev = activeSyncHdrHttp;
                activeSyncHdrHttp = (st, body) => { handledSync = true; cb(st, body); };
                let taskId = -1;
                try {
                    taskId = utils.HTTPRequestAsync(0, url, JSON.stringify(hdrs));
                } finally {
                    activeSyncHdrHttp = prev;
                }
                if (handledSync) return;
                if (typeof taskId === 'number' && taskId >= 0) {
                    pendingHdrHttp.set(taskId, cb);
                    return;
                }
            }
        } catch (e) {}
        try {
            const xhr = new ActiveXObject('Microsoft.XMLHTTP');
            xhr.open('GET', url, true);
            try { xhr.setRequestHeader('User-Agent', 'FooTunerPro/' + APP_VERSION); } catch (e) {}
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

    function checkForUpdates(manual) {
        if (!manual) {
            if (!isAutoUpdateEnabled()) return false;
            try {
                const lastTs = parseInt(String(utils.ReadINI(hdrSettingsFile, 'updater', 'last_check_ts') || '0'), 10) || 0;
                const cachedTag = String(utils.ReadINI(hdrSettingsFile, 'updater', 'latest_tag') || '').trim();
                const nowSec = Math.floor(Date.now() / 1000);
                if (lastTs > 0 && (nowSec - lastTs) < 86400) {
                    if (cachedTag && compareSemver(cachedTag, APP_VERSION) > 0) {
                        updateInfo.available = true;
                        updateInfo.latestTag = cachedTag;
                        layoutZones();
                        repaintAll();
                    }
                    return false;
                }
            } catch (e) {}
        }
        if (updateInfo.checking) return false;
        updateInfo.checking = true;
        if (manual) setTempStatus('Checking GitHub releases...');
        const apiUrl = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest';
        hdrHttpGetAsync(apiUrl, (st, body) => {
            updateInfo.checking = false;
            if (st < 200 || st >= 300 || !body) {
                if (manual) setTempStatus('Update check failed (check internet)');
                return;
            }
            try {
                const data = JSON.parse(body);
                const tag = String((data && data.tag_name) || '').trim();
                const url = String((data && data.html_url) || '').trim();
                const nowSec = Math.floor(Date.now() / 1000);
                try {
                    utils.WriteINI(hdrSettingsFile, 'updater', 'last_check_ts', String(nowSec));
                    if (tag) utils.WriteINI(hdrSettingsFile, 'updater', 'latest_tag', tag);
                } catch (e) {}
                if (tag && compareSemver(tag, APP_VERSION) > 0) {
                    updateInfo.available = true;
                    updateInfo.latestTag = tag;
                    if (/^https?:\/\//i.test(url)) updateInfo.releaseUrl = url;
                    layoutZones();
                    setTempStatus('Update available: ' + tag + ' (click UPDATE)');
                } else {
                    updateInfo.available = false;
                    updateInfo.latestTag = tag || ('v' + APP_VERSION);
                    layoutZones();
                    if (manual) setTempStatus('FooTuner Pro v' + APP_VERSION + ' is up to date');
                }
            } catch (e) {
                if (manual) setTempStatus('Could not parse release info');
            }
        });
        return true;
    }

    function openUpdateRelease() {
        const url = updateInfo.releaseUrl || ('https://github.com/' + GITHUB_REPO + '/releases/latest');
        if (openUrlExternal(url)) setTempStatus('Opened GitHub Releases (' + (updateInfo.latestTag || 'latest') + ')');
    }

    try {
        recordingActive = String(utils.ReadINI(hdrSettingsFile, 'streamwriter', 'recording') || '0') === '1';
    } catch (e) {
        recordingActive = false;
    }

    const fBrand = makeMonoFont(13.5, true);
    const fBadge = makeMonoFont(11, true);
    const fBtn = makeFont(11.5, false);
    const fBtnBold = makeFont(11.5, true);
    const fSmall = makeMonoFont(11, true);

    let hitZones = [];
    let volRect = { x: 0, y: 0, w: 0, h: 0 };

    function getSleepRemainingMin() {
        if (!sleepEndMs) return 0;
        const rem = sleepEndMs - Date.now();
        return rem > 0 ? Math.ceil(rem / 60000) : 0;
    }

    function clearSleepTimer() {
        sleepEndMs = 0;
        if (sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
    }

    function setSleepTimer(minutes) {
        clearSleepTimer();
        const mins = Math.max(0, Math.floor(Number(minutes) || 0));
        if (!mins) {
            setTempStatus('Sleep timer off');
            return;
        }
        sleepEndMs = Date.now() + mins * 60000;
        sleepTimer = setInterval(() => {
            if (!sleepEndMs) { clearSleepTimer(); return; }
            if (Date.now() >= sleepEndMs) {
                clearSleepTimer();
                try { FT_PRO.stopPlayback(); } catch (e) {}
                setTempStatus('Sleep timer stopped playback');
                return;
            }
            refreshStreamBadge(true);
        }, 15000);
        setTempStatus('Sleep timer: ' + mins + 'm');
    }

    function computeStreamBadge() {
        if (statusNote) return statusNote;
        const sleepMin = getSleepRemainingMin();
        const sleepPrefix = sleepMin > 0 ? ('SLEEP ' + sleepMin + 'm \u00B7 ') : '';
        if (fb.IsPlaying && fb.IsPaused) return sleepPrefix + 'PAUSED';
        if (buffering) return sleepPrefix + 'BUFFERING';
        if (!fb.IsPlaying) return sleepPrefix + 'STANDBY';
        const codec = evalTF('[%codec%]');
        const br = badgeBitrate = steadyBitrate(badgeBitrate, evalTF('[%bitrate%]'));
        const sr = formatSampleRate(evalTF('[%samplerate%]'));
        const parts = ['ON AIR'];
        if (codec && br) parts.push(codec.toUpperCase() + ' ' + br + 'K');
        else if (codec) parts.push(codec.toUpperCase());
        if (sr) parts.push(sr);
        return sleepPrefix + parts.join(' \u00B7 ');
    }

    function refreshStreamBadge(repaintIfChanged, pending) {
        if (pending !== undefined) { buffering = pending; badgeBitrate = ''; }
        const next = computeStreamBadge();
        if (next !== cachedStreamBadge) {
            cachedStreamBadge = next;
            if (repaintIfChanged) repaintAll();
            return true;
        }
        return false;
    }

    function soundStarted() {
        if (buffering) refreshStreamBadge(true, false);
    }

    function setTempStatus(msg) {
        statusNote = String(msg || '');
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (statusNote) {
            statusTimer = setTimeout(() => {
                statusTimer = null;
                statusNote = '';
                cachedStreamBadge = computeStreamBadge();
                repaintAll();
            }, 4500);
        }
        cachedStreamBadge = computeStreamBadge();
        repaintAll();
    }

    function getShell() {
        if (typeof WshShell !== 'undefined' && WshShell) return WshShell;
        return new ActiveXObject('WScript.Shell');
    }

    function addStreamByUrl(x) {
        FT_PROMPT.ask({
            title: 'Add Radio Stream(s)',
            label: 'Paste 1 or 200+ URLs (comma, space, or new line between links)',
            ok: 'Add',
            x: x,
            multi: true,
            pattern: 'https?://',
            error: 'Paste at least one http:// or https:// stream URL',
        }, registerStream);
    }

    function registerStream(rawInput) {
        const parsed = FT_PRO.parseStreamUrlList(rawInput);
        if (!parsed.urls.length) {
            setTempStatus('Paste at least one http:// or https:// stream URL');
            return;
        }
        // Multiple pasted links (or mixed valid/skipped): save in one atomic catalog batch without starting playback for each.
        if (parsed.urls.length > 1 || parsed.invalid > 0 || parsed.duplicates > 0) {
            const res = FT_PRO.addDirectStationsBulk(parsed.urls);
            const skipped = res.skippedExisting + parsed.invalid + parsed.duplicates;
            const suffix = skipped ? (' (' + skipped + ' skipped)') : '';
            setTempStatus(res.failed ? 'Could not save the stations' : res.added
                ? ('Added ' + res.added + ' station' + (res.added === 1 ? '' : 's') + suffix)
                : ('All ' + parsed.urls.length + ' streams already in catalog' + suffix));
            console.log('FooTuner bulk add:', JSON.stringify({ added: res.added, existing: res.skippedExisting, duplicates: parsed.duplicates, invalid: parsed.invalid }));
            return;
        }
        const url = parsed.urls[0];
        if (!FT_PRO.useLegacyProbe()) {
            setTempStatus('Adding station...');
            addDirectStation({ url: url }, true, added => {
                setTempStatus(added ? ('Added & tuning: ' + added.name) : 'Could not save the station');
            });
            return;
        }
        setTempStatus('Probing stream...');
        try {
            ensureDirModulesLoaded();
            if (typeof ic2mtag === 'function') {
                ic2mtag(url);
                return;
            }
            const streamid = ('0000000000' + crc32(url)).slice(-10);
            const tempfilename = temp_folder + '!temp' + streamid + '.tags';
            const cmd = hdrUrlBat + ' "' + url + '" "' + tempfilename + '" ' + streamid + ' "' + ffprobe_exe + '" "' + jq_exe + '"';
            getShell().Run(cmd, 0, false);
        } catch (e) {
            setTempStatus('Failed to run url2mtag');
        }
    }

    function importStationsDialog() {
        let fp = '';
        try {
            fp = utils.InputBox(
                window.ID,
                'Path to .m3u / .m3u8 playlist or PyRadio .csv (Name,URL):',
                'FooTuner Pro - Import Stations',
                STATIONS_DIR + 'stations.csv',
                true
            );
        } catch (e) { return; }
        if (!fp || !String(fp).trim()) return;
        const res = importStationsFromFile(fp);
        if (res.ok) {
            setTempStatus(res.added ? ('Imported ' + res.added + ' stations') : 'All stations already in catalog');
        } else {
            setTempStatus(res.failed ? 'Could not save the stations' : 'No valid streams found in file');
        }
    }

    function toggleRecording() {
        try {
            const sh = getShell();
            const swPath = fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\streamwriter.exe';
            const exitSwPath = fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\ExitSW.exe';
            if (recordingActive) {
                recordingActive = false;
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'recording', 0);
                if (utils.FileTest(exitSwPath, 'e')) {
                    sh.Run('"' + exitSwPath + '"', 0, false);
                }
                setTempStatus('Recording stopped');
            } else {
                const np = fb.GetNowPlaying();
                if (!np) { setTempStatus('Play a station first to record'); return; }
                // Preferred: optional foo_liquidsoap_record component (its own window has Stop and settings)
                let lsOk = false;
                try { lsOk = !!fb.RunContextCommandWithMetadb('Record with Liquidsoap (start now)', np); } catch (e) {}
                if (lsOk) {
                    setTempStatus('Recording with Liquidsoap (stop it in its window)');
                    return;
                }
                if (!utils.FileTest(swPath, 'e')) {
                    setTempStatus('No recorder installed (see README: Recording)');
                    return;
                }
                const streamUrl = evalTF('[%path%]', np);
                sh.Run('"' + swPath + '" "' + streamUrl + '"', 1, false);
                recordingActive = true;
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'recording', 1);
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'url', streamUrl);
                setTempStatus('Recording started');
            }
        } catch (e) {
            recordingActive = false;
            try { utils.WriteINI(hdrSettingsFile, 'streamwriter', 'recording', 0); } catch (err) {}
            setTempStatus('Recorder unavailable');
        }
    }

    function loadAllRadioPlaylist() {
        try {
            if (addPlaylistFileNative(MASTER_M3U_PATH, true)) {
                setTempStatus('Loaded Internet Radio playlist');
                return;
            }
            if (utils.FileTest(MASTER_M3U_PATH, 'e')) {
                getShell().Run('"' + fb.FoobarPath + 'foobar2000.exe" "' + MASTER_M3U_PATH + '"', 0, false);
                setTempStatus('Loaded Internet Radio playlist');
            }
        } catch (e) {}
    }

    function runDirectoryMenu(name, fn, anchorX, anchorY) {
        try {
            // Menus open with the mouse pointer as their top-left corner.
            bs = Math.max(0, Math.floor(anchorY || 0));
            dirMenuX = Math.max(0, Math.floor(anchorX || 0));
            ensureDirModulesLoaded();
            if (ml_dirty) ml_get_ids();
            if (typeof fn !== 'function') {
                setTempStatus(name + ' module unavailable');
                return;
            }
            fn();
        } catch (e) {
            console.log('FooTuner Pro ' + name + ' error:', String(e));
            setTempStatus(name + ' error: ' + (e && e.message ? e.message : String(e)));
        }
    }

    const DIRECTORIES = [
        { id: 'dir_crb', name: 'RadioBrowser', open: () => crb_main_menu() },
        { id: 'dir_tunein', name: 'TuneIn', open: () => tunein_main_menu() },
        { id: 'dir_live365', name: 'Live365', open: () => live365_main_menu() },
        { id: 'dir_icecast', name: 'Icecast', open: () => icecast_main_menu() },
    ];
    function openDirectory(id, x, y) {
        const d = DIRECTORIES.find((e) => e.id === id);
        runDirectoryMenu(d.name, d.open, x, y);
    }

    function layoutZones() {
        hitZones = [];
        volRect = { x: 0, y: 0, w: 0, h: 0 };
        if (ww < 100 || wh < 20) return;

        if (mh) {
            let mx = 4;
            for (const name of FOOBAR_MENUS) {
                const w = scalePx(16 + 6 * name.length);
                if (mx + w > ww) break;
                hitZones.push({ id: 'menu_' + name, x: mx, y: 0, w: w, h: mh - 1, kind: 'menu', label: name });
                mx += w;
            }
        }

        const compact = ww < scalePx(1180);
        const ultraCompact = ww < scalePx(900);
        const cy = mh + Math.floor(wh / 2);
        const pillH = Math.max(20, Math.min(scalePx(34), wh - 14));
        const pillY = cy - Math.floor(pillH / 2);
        const playSz = Math.max(22, Math.min(scalePx(38), wh - 10));
        const smSz = Math.max(20, Math.min(scalePx(30), wh - 14));

        // 1. Right cluster FIRST (guarantees zero overlap with transport at any width)
        let rx = ww - 12;
        const menuSz = smSz;
        rx -= menuSz;
        const rightZones = [];
        rightZones.push({ id: 'act_menu', x: rx, y: cy - Math.floor(menuSz / 2), w: menuSz, h: menuSz, kind: 'icon', icon: 'menu', tip: 'FooTuner Menu & Preferences' });
        rx -= 8;

        if (updateInfo.available && ww >= 520) {
            const updW = compact ? scalePx(56) : scalePx(72);
            rx -= updW;
            rightZones.push({
                id: 'act_update',
                x: rx,
                y: pillY,
                w: updW,
                h: pillH,
                kind: 'update',
                label: compact ? 'UPD' : ('UPD ' + updateInfo.latestTag.replace(/^v/i, '')),
                tip: 'New release available: ' + updateInfo.latestTag + ' (click to download)',
            });
            rx -= 8;
        }

        const showVolSlider = ww >= 420;
        if (showVolSlider) {
            const volW = ww < 620 ? 54 : (compact ? scalePx(76) : scalePx(104));
            rx -= volW;
            volRect = { x: rx, y: cy - 10, w: volW, h: 20 };
            rx -= 6;
        }

        const showMute = ww >= 340;
        if (showMute) {
            rx -= smSz;
            rightZones.push({ id: 'act_mute', x: rx, y: cy - Math.floor(smSz / 2), w: smSz, h: smSz, kind: 'icon', icon: 'vol', tip: 'Mute / Unmute' });
            rx -= 10;
        }
        const rightStartX = rx;

        // 2. Left brand area
        const brandEndX = 14 + (ultraCompact ? scalePx(20) : scalePx(130));

        // 3. Center transport cluster (clamped strictly inside [brandEndX, rightStartX])
        const showRec = ww >= 460;
        const recW = compact ? scalePx(46) : scalePx(54);
        const gapSm = ww < 400 ? 4 : 8;
        const clusterW = smSz + gapSm + playSz + gapSm + smSz + gapSm + smSz + (showRec ? (10 + recW) : 0);

        // Reserve directory buttons budget on wide/medium widths so all 5 buttons fit at >= 1200px
        const dirs = [
            { id: 'dir_crb', label: compact ? 'CRB' : 'RadioBrowser', w: compact ? scalePx(44) : scalePx(102), tip: 'Search Community Radio Browser' },
            { id: 'dir_tunein', label: 'TuneIn', w: compact ? scalePx(52) : scalePx(64), tip: 'Browse TuneIn Radio Directory' },
            { id: 'dir_live365', label: compact ? 'L365' : 'Live365', w: compact ? scalePx(44) : scalePx(68), tip: 'Browse Live365 Directory' },
            { id: 'dir_icecast', label: compact ? 'Ice' : 'Icecast', w: compact ? scalePx(40) : scalePx(64), tip: 'Browse Icecast Directory' },
            { id: 'dir_url', label: compact ? '+ URL' : '+ Stream', w: compact ? scalePx(48) : scalePx(76), tip: 'Add custom radio URL' },
        ];
        const totalDirW = dirs.reduce((s, d) => s + d.w, 0) + (dirs.length - 1) * 5;
        const preferredCenterX = Math.floor((ww - clusterW) / 2);
        const minTransportX = (ww >= scalePx(1180))
            ? Math.min(brandEndX + totalDirW + 12, rightStartX - clusterW)
            : brandEndX + 6;
        let cx = Math.max(minTransportX, preferredCenterX);
        if (cx + clusterW > rightStartX) {
            cx = Math.max(brandEndX + 4, rightStartX - clusterW);
        }

        // 4. Directory buttons strictly to the left of transport (zero overlap guaranteed)
        let lx = brandEndX;
        const dirMaxRight = cx - 10;
        // When space is short, keep the "add a stream" button and drop a directory instead
        const addBtn = dirs[dirs.length - 1];
        for (let i = 0; i < dirs.length; i++) {
            const d = dirs[i];
            const reserve = d === addBtn ? 0 : addBtn.w + 5;
            if (lx + d.w + reserve <= dirMaxRight) {
                hitZones.push({ id: d.id, x: lx, y: pillY, w: d.w, h: pillH, label: d.label, kind: 'dir', tip: d.tip });
                lx += d.w + 5;
            }
        }

        // 5. Push transport buttons (only those that fit strictly left of rightStartX)
        let tx = cx;
        const trItems = [
            { id: 'tr_prev', w: smSz, h: smSz, kind: 'icon', icon: 'prev', tip: 'Previous Station', gap: gapSm },
            { id: 'tr_play', w: playSz, h: playSz, kind: 'play', tip: 'Play / Pause', gap: gapSm },
            { id: 'tr_stop', w: smSz, h: smSz, kind: 'icon', icon: 'stop', tip: 'Stop Playback', gap: gapSm },
            { id: 'tr_next', w: smSz, h: smSz, kind: 'icon', icon: 'next', tip: 'Next Station', gap: 10 },
        ];
        if (showRec) {
            trItems.push({ id: 'tr_rec', w: recW, h: pillH, kind: 'rec', label: 'REC', tip: 'Record stream (Liquidsoap Record or StreamWriter)', gap: 0 });
        }
        for (let i = 0; i < trItems.length; i++) {
            const item = trItems[i];
            if (tx + item.w > rightStartX) break;
            const iy = item.kind === 'rec' ? pillY : (cy - Math.floor(item.h / 2));
            hitZones.push({ id: item.id, x: tx, y: iy, w: item.w, h: item.h, kind: item.kind, icon: item.icon, label: item.label, tip: item.tip });
            tx += item.w + item.gap;
        }

        // 6. Append right cluster zones
        for (let i = rightZones.length - 1; i >= 0; i--) {
            hitZones.push(rightZones[i]);
        }
    }

    function drawVectorIcon(gr, icon, x, y, w, h, col) {
        const cx = x + w / 2;
        const cy = y + h / 2;
        gr.SetSmoothingMode(4);
        if (icon === 'play') {
            gr.FillPolygon(col, 0, [cx - 4, cy - 6, cx + 7, cy, cx - 4, cy + 6]);
        } else if (icon === 'pause') {
            gr.FillSolidRect(cx - 5, cy - 6, 3.5, 12, col);
            gr.FillSolidRect(cx + 1.5, cy - 6, 3.5, 12, col);
        } else if (icon === 'stop') {
            gr.FillSolidRect(Math.round(cx - 5), Math.round(cy - 5), 10, 10, col);
        } else if (icon === 'prev') {
            gr.FillSolidRect(cx - 6, cy - 5, 2, 10, col);
            gr.FillPolygon(col, 0, [cx + 5, cy - 5, cx - 3, cy, cx + 5, cy + 5]);
        } else if (icon === 'next') {
            gr.FillPolygon(col, 0, [cx - 5, cy - 5, cx + 3, cy, cx - 5, cy + 5]);
            gr.FillSolidRect(cx + 4, cy - 5, 2, 10, col);
        } else if (icon === 'vol') {
            gr.FillPolygon(col, 0, [cx - 6, cy - 2.5, cx - 2, cy - 2.5, cx + 2, cy - 6, cx + 2, cy + 6, cx - 2, cy + 2.5, cx - 6, cy + 2.5]);
            if (fb.Volume > -99) {
                gr.DrawLine(cx + 5, cy - 3, cx + 5, cy + 3, 1.5, col);
            } else {
                gr.DrawLine(cx + 4, cy - 4, cx + 8, cy + 4, 1.5, THEME.danger);
                gr.DrawLine(cx + 8, cy - 4, cx + 4, cy + 4, 1.5, THEME.danger);
            }
        } else if (icon === 'menu') {
            gr.FillSolidRect(cx - 6, cy - 5, 12, 1.8, col);
            gr.FillSolidRect(cx - 6, cy - 0.8, 12, 1.8, col);
            gr.FillSolidRect(cx - 6, cy + 3.4, 12, 1.8, col);
        }
    }

    function volToNorm(db) {
        const clamped = Math.max(-60, Math.min(0, db));
        return Math.pow((clamped + 60) / 60, 1.6);
    }

    function normToVol(n) {
        const t = Math.max(0, Math.min(1, n));
        if (t <= 0.01) return -100;
        return -60 + 60 * Math.pow(t, 1 / 1.6);
    }

    function hitTest(x, y) {
        for (let i = 0; i < hitZones.length; i++) {
            const z = hitZones[i];
            if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
        }
        return null;
    }

    function inVol(x, y) {
        return volRect.w > 0 && x >= volRect.x - 4 && x <= volRect.x + volRect.w + 4 && y >= volRect.y && y <= volRect.y + volRect.h;
    }

    function applyVolAt(x) {
        if (volRect.w <= 0) return;
        const norm = (x - volRect.x) / Math.max(1, volRect.w);
        const nextVol = normToVol(norm);
        if (Math.abs(fb.Volume - nextVol) >= 0.05) {
            fb.Volume = nextVol;
            if (typeof window.RepaintRect === 'function') {
                window.RepaintRect(Math.max(0, volRect.x - 8), 0, volRect.w + 16, mh + wh);
            } else {
                repaintAll();
            }
        }
    }

    // Optional foo_utag (smoralis/foo_utag): its Search window covers Radio Browser, TuneIn, Icecast, RCAST and Live365
    const UTAG_SEARCH_CMD = 'File/Utag Input/Search Directories...';
    function isUtagInstalled() {
        const candidates = [
            fb.ProfilePath + 'user-components-x64\\foo_utag\\foo_utag.dll',
            fb.ProfilePath + 'user-components\\foo_utag\\foo_utag.dll',
            fb.FoobarPath + 'components\\foo_utag.dll',
        ];
        for (let i = 0; i < candidates.length; i++) {
            try { if (utils.FileTest(candidates[i], 'e')) return true; } catch (e) {}
        }
        return false;
    }

    function openUtagSearch() {
        let ok = false;
        try { ok = !!fb.RunMainMenuCommand(UTAG_SEARCH_CMD); } catch (e) {}
        if (!ok) setTempStatus('foo_utag search unavailable');
    }

    const FOOBAR_MENUS = ['File', 'Edit', 'View', 'Playback', 'Library', 'Help'];

    function openMenuRow(z) {
        // The click that closes an open menu arrives here too. On its own title it should only close it.
        if (menuShut.id === z.id && Date.now() - menuShut.at < 250) return;
        try {
            const menu = window.CreatePopupMenu();
            const mm = fb.CreateMainMenuManager();
            mm.Init(z.label);
            mm.BuildMenu(menu, 1, 10000);
            const id = menu.TrackPopupMenu(z.x, mh);
            if (id > 0) mm.ExecuteByID(id - 1);
        } catch (e) { console.log('FooTuner menu row:', String(e)); }
        menuShut = { id: z.id, at: Date.now() };
        downId = '';
        window.Repaint();
    }

    // foobar2000's own main menu. Its items can only be built into a standard Windows menu, so it is never an overlay.
    function showFoobarMenu(x, y) {
        const RANGE = 10000;
        try {
            const root = window.CreatePopupMenu();
            const managers = FOOBAR_MENUS.map((name, i) => {
                const sub = window.CreatePopupMenu();
                const mm = fb.CreateMainMenuManager();
                mm.Init(name);
                mm.BuildMenu(sub, 1 + i * RANGE, RANGE);
                sub.AppendTo(root, 0, name);
                return mm;
            });
            const id = root.TrackPopupMenu(x, y);
            if (id > 0) managers[Math.floor((id - 1) / RANGE)].ExecuteByID((id - 1) % RANGE);
        } catch (e) { console.log('FooTuner foobar2000 menu:', String(e)); }
    }

    function runExtrasHelper(action) {
        const scriptPath = fb.ProfilePath + 'themes\\footuner\\tools\\setup_extras.ps1';
        if (!utils.FileTest(scriptPath, 'e')) {
            setTempStatus('Setup extras helper missing');
            return false;
        }
        try {
            const prof = String(fb.ProfilePath || '').replace(/\\+$/, '');
            const udir = String(FT_PRO.USER_DATA_DIR || '').replace(/\\+$/, '');
            const cmd = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + scriptPath + '" -Action ' + action + ' -ProfileDir "' + prof + '" -UserDataDir "' + udir + '"';
            const WshShell = new ActiveXObject('WScript.Shell');
            WshShell.Run(cmd, 1, false);
            if (action === 'pano_link') setTempStatus('Pano Scrobbler helper opened (select FooTuner_SMTC)');
            else if (action === 'pano_install') setTempStatus('Launching Pano Scrobbler installer...');
            else if (action === 'shazam') setTempStatus('Opening Shazam (shazamio) installer...');
            return true;
        } catch (e) {
            setTempStatus('Could not launch extras helper');
            return false;
        }
    }

    const LAYOUT_FILES = {
        receiver: 'FooTuner_Pro_x64.fcl',
        lyrics: 'FooTuner_Pro_x64_Lyrics.fcl',
        recordings: 'FooTuner_Pro_x64_Recordings.fcl',
    };
    function getSavedLayout() {
        try {
            const v = String(utils.ReadINI(hdrSettingsFile, 'ui', 'layout', 'receiver') || 'receiver').trim().toLowerCase();
            return LAYOUT_FILES[v] ? v : 'receiver';
        } catch (e) { return 'receiver'; }
    }
    function switchLayout(key) {
        const file = LAYOUT_FILES[key];
        if (!file) return false;
        const fclPath = fb.ProfilePath + 'layouts\\' + file;
        if (!utils.FileTest(fclPath, 'e')) {
            setTempStatus('Layout file missing: ' + file);
            return false;
        }
        try { utils.WriteINI(hdrSettingsFile, 'ui', 'layout', key); } catch (e) {}
        try {
            // Non-blocking import only; never runs export-quiet so user-saved layouts are never overwritten.
            const exe = fb.FoobarPath + 'foobar2000.exe';
            const cmd = '"' + exe + '" /columnsui:import-quiet "' + fclPath + '"';
            getShell().Run(cmd, 0, false);
            setTempStatus('Switching layout: ' + (key === 'lyrics' ? 'Lyrics Focus' : (key === 'recordings' ? 'Recordings View' : 'Receiver')));
            return true;
        } catch (e) {
            setTempStatus('Could not switch layout');
            return false;
        }
    }

    function showAppMenu(x, y) {
        try {
            const m = FT_MENU.create();
            const sleepSub = FT_MENU.create();
            const rem = getSleepRemainingMin();
            sleepSub.AppendMenuItem(rem === 0 ? 8 : 0, 20, 'Off');
            sleepSub.AppendMenuItem(0, 21, '15 minutes');
            sleepSub.AppendMenuItem(0, 22, '30 minutes');
            sleepSub.AppendMenuItem(0, 23, '45 minutes');
            sleepSub.AppendMenuItem(0, 24, '60 minutes');
            sleepSub.AppendMenuItem(0, 25, '90 minutes');

            m.AppendMenuItem(0, 1, 'Load All Internet Radio Stations (.m3u8)');
            const dirSub = FT_MENU.create();
            DIRECTORIES.forEach((d, i) => dirSub.AppendMenuItem(0, 40 + i, d.name));
            dirSub.AppendTo(m, 0, 'Station Directories');
            m.AppendMenuItem(0, 2, 'Add Radio Stream by URL...');
            const hasUtag = isUtagInstalled();
            m.AppendMenuItem(hasUtag ? 0 : 1, 13, hasUtag ? 'Search Station Directories (foo_utag)...' : 'Search Station Directories (needs foo_utag)');
            m.AppendMenuItem(0, 10, 'Import Stations (.m3u8 / PyRadio .csv)...');
            m.AppendMenuItem(0, 11, 'Export Stations to M3U8');
            m.AppendMenuItem(0, 12, 'Export Stations to CSV (PyRadio format)');
            const packCount = countPackStations();
            const packMissing = countMissingPackStations();
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(packMissing ? 0 : 1, 14, packMissing ? ('Add ' + packMissing + ' Recommended Stations (recommended-radio-streams)') : 'Recommended Stations Added');
            m.AppendMenuItem(packCount ? 0 : 1, 15, packCount ? ('Remove the ' + packCount + ' Recommended Stations') : 'Remove Recommended Stations');
            m.AppendMenuItem(0x800, 0, '');
            sleepSub.AppendTo(m, 0, rem > 0 ? ('Sleep Timer (' + rem + 'm left)') : 'Sleep Timer');
            const extrasSub = FT_MENU.create();
            extrasSub.AppendMenuItem(0, 27, 'Link & Test Pano Scrobbler (Choose FooTuner_SMTC)...');
            extrasSub.AppendMenuItem(0, 28, 'Install Pano Scrobbler for Windows...');
            extrasSub.AppendMenuItem(0x800, 0, '');
            extrasSub.AppendMenuItem(0, 29, 'Install / Enable Shazam Song ID (shazamio)...');
            extrasSub.AppendTo(m, 0, 'Scrobbling && Song ID');
            const layoutSub = FT_MENU.create();
            const curLayout = getSavedLayout();
            layoutSub.AppendMenuItem(curLayout === 'receiver' ? 8 : 0, 30, 'Receiver (Default)');
            layoutSub.AppendMenuItem(curLayout === 'lyrics' ? 8 : 0, 31, 'Lyrics Focus');
            layoutSub.AppendMenuItem(curLayout === 'recordings' ? 8 : 0, 32, 'Recordings View');
            layoutSub.AppendTo(m, 0, 'Layout');
            m.AppendMenuItem(getThemePreset() === 'warm_tube' ? 8 : 0, 18, 'Theme: Warm Tube (Vintage Night)');
            m.AppendMenuItem(FT_MENU.overlayEnabled() ? 8 : 0, 19, 'Overlay Menus');
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(0, 16, updateInfo.available ? ('Download Update (' + updateInfo.latestTag + ')...') : ('Check for Updates (v' + APP_VERSION + ')...'));
            m.AppendMenuItem(isAutoUpdateEnabled() ? 8 : 0, 17, 'Auto-Check for Updates on Startup');
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(0, 26, 'foobar2000 Menu...');
            m.AppendMenuItem(0, 3, 'Preferences...');
            m.AppendMenuItem(0, 4, 'View Console');
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(0, 5, 'Configure Header Panel...');
            FT_MENU.show(m, x, y, 'FooTuner', (idx) => {
            if (idx === 1) loadAllRadioPlaylist();
            else if (idx === 2) addStreamByUrl();
            else if (idx === 13) openUtagSearch();
            else if (idx === 14) {
                const r = addStationPack();
                setTempStatus(r.ok ? ('Added ' + r.added + ' recommended stations') : (r.failed ? 'Could not save the stations' : 'Recommended stations file is missing'));
            } else if (idx === 15) {
                const r = removeStationPack();
                setTempStatus(r.ok ? ('Removed ' + r.removed + ' recommended stations') : 'Could not save the station list');
            }
            else if (idx === 10) importStationsDialog();
            else if (idx === 11) {
                const r = exportCatalogToM3u();
                setTempStatus(r.ok ? ('Exported ' + r.count + ' stations -> Internet Radio.m3u8') : 'M3U8 export failed');
            } else if (idx === 12) {
                const r = exportCatalogToCsv();
                setTempStatus(r.ok ? ('Exported ' + r.count + ' stations -> stations.csv') : 'CSV export failed');
            } else if (idx === 20) setSleepTimer(0);
            else if (idx === 21) setSleepTimer(15);
            else if (idx === 22) setSleepTimer(30);
            else if (idx === 23) setSleepTimer(45);
            else if (idx === 24) setSleepTimer(60);
            else if (idx === 25) setSleepTimer(90);
            else if (idx === 16) {
                if (updateInfo.available) openUpdateRelease();
                else checkForUpdates(true);
            } else if (idx === 17) {
                const nextAuto = !isAutoUpdateEnabled();
                try { utils.WriteINI(hdrSettingsFile, 'updater', 'auto_check', nextAuto ? '1' : '0'); } catch (e) {}
                setTempStatus(nextAuto ? 'Startup update check enabled' : 'Startup update check disabled');
            } else if (idx === 18) {
                const nextTheme = (getThemePreset() === 'warm_tube') ? 'slate' : 'warm_tube';
                applyThemePreset(nextTheme, true);
                setTempStatus(nextTheme === 'warm_tube' ? 'Theme: Warm Tube' : 'Theme: Classic Slate');
                repaintAll();
            }
            else if (idx === 19) {
                const on = !FT_MENU.overlayEnabled();
                FT_MENU.setOverlayEnabled(on);
                setTempStatus(on ? 'Overlay menus enabled' : 'Overlay menus disabled');
            }
            else if (idx === 27) runExtrasHelper('pano_link');
            else if (idx === 28) runExtrasHelper('pano_install');
            else if (idx === 29) runExtrasHelper('shazam');
            else if (idx === 30) switchLayout('receiver');
            else if (idx === 31) switchLayout('lyrics');
            else if (idx === 32) switchLayout('recordings');
            // Deferred so the overlay has closed before the modal menu opens.
            else if (idx === 26) setTimeout(() => showFoobarMenu(x, y), 10);
            else if (DIRECTORIES[idx - 40]) setTimeout(() => openDirectory(DIRECTORIES[idx - 40].id, x, y), 10);
            else if (idx === 3) fb.ShowPreferences();
            else if (idx === 4) fb.ShowConsole();
            else if (idx === 5) window.ShowConfigure();
            });
} catch (e) {}
    }

    function paintBase(gr) {
        gr.SetSmoothingMode(0);
        gr.FillSolidRect(0, 0, ww, mh + wh, THEME.surface1);
        gr.FillSolidRect(0, 0, ww, 1, RGBA(255, 255, 255, 14));
        if (mh) gr.FillSolidRect(0, mh - 1, ww, 1, THEME.borderSoft);
        gr.FillSolidRect(0, mh + wh - 1, ww, 1, THEME.border);
        if (ww < 80 || wh < 20) return;
        if (!hitZones.length) layoutZones();

        const cy = mh + Math.floor(wh / 2);

        // Engraved vintage receiver silkscreen nameplate + FooTuner vector badge & power LED jewel
        const isPlaying = basePlaying;
        const logoSz = scalePx(26);
        const brandLogo = getCachedLogo(brandLogoCache, BRAND_LOGO_PATH, logoSz, logoSz);
        if (brandLogo) {
            const lx = scalePx(8);
            const ly = mh + Math.floor((wh - logoSz) / 2);
            drawBitmapFit(gr, brandLogo, lx, ly, logoSz, logoSz);
            // Live power status jewel at bottom-right corner of badge
            const jx = lx + logoSz - scalePx(6);
            const jy = ly + logoSz - scalePx(6);
            gr.FillSolidRect(jx - 1, jy - 1, scalePx(7), scalePx(7), THEME.canvas);
            gr.FillSolidRect(jx, jy, scalePx(5), scalePx(5), isPlaying ? THEME.accent : THEME.textMuted);
        } else {
            gr.FillSolidRect(12, cy - 4, 8, 8, THEME.canvas);
            gr.FillSolidRect(13, cy - 3, 6, 6, isPlaying ? THEME.accent : THEME.textMuted);
            gr.DrawRect(12, cy - 4, 7, 7, 1, THEME.border);
        }
        if (ww >= scalePx(900)) {
            const txBrand = brandLogo ? scalePx(39) : scalePx(26);
            gr.GdiDrawText('FOO-TUNER', fBrand, THEME.textPrimary, txBrand, mh, scalePx(80), wh, H_LEFT | H_VCENTER | H_SINGLE | H_NOPREFIX);
            gr.GdiDrawText('FM', fBadge, THEME.amber, txBrand + scalePx(77), mh, scalePx(22), wh, H_LEFT | H_VCENTER | H_SINGLE | H_NOPREFIX);
            gr.FillSolidRect(scalePx(140), mh + 12, 1, wh - 24, THEME.borderSoft);
        }

        for (let i = 0; i < hitZones.length; i++) drawZone(gr, hitZones[i], false, false);

        // Recessed VFD monospace status display window (zero TitleFormat allocation in on_paint)
        let trRight = 0;
        let volLeft = ww;
        for (let i = 0; i < hitZones.length; i++) {
            const z = hitZones[i];
            if (z.id === 'tr_rec' || z.id === 'tr_next') trRight = Math.max(trRight, z.x + z.w);
            if (z.id === 'act_mute' || z.id === 'act_update' || z.id === 'act_menu') volLeft = Math.min(volLeft, z.x);
        }
        if (volRect.w > 0) volLeft = Math.min(volLeft, volRect.x);
        const avail = volLeft - trRight - 24;
        if (avail > 100 && wh >= 34) {
            const badgeTxt = cachedStreamBadge;
            const bw = Math.min(avail, Math.max(96, Math.ceil(gr.CalcTextWidth(badgeTxt, fSmall)) + 22));
            const bx = trRight + Math.floor((volLeft - trRight - bw) / 2);
            const bh = Math.min(28, wh - 14);
            const by = cy - Math.floor(bh / 2);
            const highlightBadge = buffering || getSleepRemainingMin() > 0;
            gr.SetSmoothingMode(0);
            gr.FillSolidRect(bx, by, bw, bh, THEME.canvas);
            gr.DrawRect(bx, by, bw - 1, bh - 1, 1, highlightBadge ? THEME.amber : (isPlaying ? withAlpha(THEME.accent, 140) : THEME.border));
            gr.GdiDrawText(badgeTxt, fSmall, highlightBadge ? THEME.amber : (isPlaying ? THEME.accent : THEME.textSecondary), bx + 8, by, bw - 16, bh, H_CENTER | H_VCENTER | H_SINGLE | H_ELLIPSIS | H_NOPREFIX);
        }
    }

    function drawZone(gr, z, isHot, isDown) {
        const isPlaying = basePlaying;
        const recActive = recordingActive;
        if (z.kind === 'dir') {
            const bg = isDown ? THEME.canvas : (isHot ? THEME.surface3 : THEME.surface2);
            const bd = isHot ? THEME.textMuted : THEME.border;
            const fg = isHot ? THEME.textPrimary : THEME.textSecondary;
            drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, bd, isDown, null);
            gr.GdiDrawText(z.label, isHot ? fBtnBold : fBtn, fg, z.x + 2, z.y, z.w - 4, z.h, H_CENTER | H_VCENTER | H_SINGLE | H_ELLIPSIS | H_NOPREFIX);
        } else if (z.kind === 'menu') {
            if (isHot || isDown) gr.FillSolidRect(z.x, z.y, z.w, z.h, THEME.surface3);
            gr.GdiDrawText(z.label, fBtn, isHot || isDown ? THEME.textPrimary : THEME.textSecondary, z.x, z.y, z.w, z.h, H_CENTER | H_VCENTER | H_SINGLE | H_NOPREFIX);
        } else if (z.kind === 'play') {
            const bg = isDown ? THEME.canvas : (isHot ? THEME.surface3 : THEME.surface2);
            const bd = isPlaying ? THEME.accent : (isHot ? THEME.textMuted : THEME.border);
            drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, bd, isDown, isPlaying ? THEME.accent : null);
            const iconName = isPlaying ? 'pause' : 'play';
            drawVectorIcon(gr, iconName, z.x, z.y + 1, z.w, z.h, isPlaying ? THEME.accent : THEME.textPrimary);
        } else if (z.kind === 'rec') {
            const bg = recActive ? THEME.surfaceActive : (isHot ? THEME.surface3 : THEME.surface2);
            const bd = recActive ? THEME.danger : (isHot ? THEME.danger : THEME.border);
            const fg = recActive ? THEME.danger : (isHot ? THEME.textPrimary : THEME.textSecondary);
            drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, bd, isDown || recActive, recActive ? THEME.danger : null);
            gr.FillSolidRect(z.x + 7, z.y + Math.floor(z.h / 2) - 2, 5, 5, recActive ? THEME.danger : THEME.textMuted);
            gr.GdiDrawText('REC', fBadge, fg, z.x + 15, z.y, z.w - 18, z.h, H_LEFT | H_VCENTER | H_SINGLE | H_NOPREFIX);
        } else if (z.kind === 'update') {
            const bg = isDown ? THEME.canvas : (isHot ? THEME.surface3 : THEME.surfaceActive);
            drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, THEME.amber, isDown, THEME.amber);
            gr.GdiDrawText(z.label, fBadge, THEME.amber, z.x + 2, z.y, z.w - 4, z.h, H_CENTER | H_VCENTER | H_SINGLE | H_ELLIPSIS | H_NOPREFIX);
        } else if (z.kind === 'icon') {
            const bg = isDown ? THEME.canvas : (isHot ? THEME.surface3 : THEME.surface2);
            drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, isHot ? THEME.textMuted : THEME.border, isDown, null);
            drawVectorIcon(gr, z.icon, z.x, z.y, z.w, z.h, isHot ? THEME.textPrimary : THEME.textSecondary);
        }
    }

    function drawVolume(gr) {
        const cy = mh + Math.floor(wh / 2);
        // Vintage linear attenuator fader slider with scale tick marks
        if (volRect.w > 20) {
            gr.SetSmoothingMode(0);
            const norm = volToNorm(fb.Volume);
            const trackY = cy - 2;
            gr.FillSolidRect(volRect.x, trackY, volRect.w, 4, THEME.canvas);
            gr.DrawRect(volRect.x, trackY, volRect.w - 1, 3, 1, THEME.border);
            const fillW = Math.max(0, Math.round((volRect.w - 2) * norm));
            if (fillW > 0) {
                gr.FillSolidRect(volRect.x + 1, trackY + 1, fillW, 2, dragVol ? THEME.amber : THEME.accent);
            }
            for (let t = 0; t <= 8; t++) {
                const tx = volRect.x + Math.round((t / 8) * (volRect.w - 1));
                gr.FillSolidRect(tx, cy + 5, 1, (t % 4 === 0) ? 4 : 2, THEME.border);
            }
            const capW = 9;
            const capH = 14;
            const capX = volRect.x + Math.max(0, Math.min(volRect.w - capW, Math.round(volRect.w * norm) - Math.floor(capW / 2)));
            drawBevelButton(gr, capX, cy - Math.floor(capH / 2), capW, capH, THEME.surface3, THEME.textMuted, dragVol, null);
            gr.FillSolidRect(capX + 4, cy - 3, 1, 6, dragVol ? THEME.amber : THEME.textPrimary);
        }
    }

    refreshStreamBadge(false);
    coloursTimer = setTimeout(() => {
        coloursTimer = null;
        restoreThemeColours();
        FT_PRO.nameRadioItems();
    }, 1000);
    // Delayed non-blocking startup update check (respects 24h cache & user toggle)
    if (isAutoUpdateEnabled()) {
        updateBootTimer = setTimeout(() => {
            updateBootTimer = null;
            checkForUpdates(false);
        }, 8000);
    }

    return {
        setTempStatus,
        refreshStreamBadge,
        soundStarted,
        repaintAll,
        setSleepTimer,
        getSleepRemainingMin,
        runExtrasHelper,
        checkForUpdates,
        getUpdateInfo() { return { ...updateInfo }; },
        on_http_request_done(taskId, success, responseText, status) {
            const st = success ? (status || 200) : (status || 0);
            if (activeSyncHdrHttp) { activeSyncHdrHttp(st, responseText || ''); return; }
            const cb = pendingHdrHttp.get(taskId);
            if (!cb) return;
            pendingHdrHttp.delete(taskId);
            cb(st, responseText || '');
        },
        getLayoutDebug() {
            return { hitZones: hitZones.slice(), volRect: { ...volRect }, ww, wh, mh };
        },
        unload() {
            if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
            if (updateBootTimer) { clearTimeout(updateBootTimer); updateBootTimer = null; }
            if (coloursTimer) { clearTimeout(coloursTimer); coloursTimer = null; }
            pendingHdrHttp.clear();
            brandLogoCache.clear();
            clearSleepTimer();
            dragVol = false;
        },
        on_size(w, h) {
            ww = w || window.Width;
            wh = h || window.Height;
            mh = MENU_ROW && wh >= 70 ? Math.round(wh * 26 / 86) : 0;
            wh -= mh;
            bs = Math.max(32, wh);
            layoutZones();
        },
        on_paint(gr) {
            const isPlaying = fb.IsPlaying && !fb.IsPaused;
            const muted = fb.Volume <= -99;
            if (isPlaying !== basePlaying || muted !== baseMuted) {
                basePlaying = isPlaying;
                baseMuted = muted;
                baseCache.invalidate();
            }
            baseCache.paint(gr, ww, mh + wh);
            if (ww < 80 || wh < 20) return;
            for (let i = 0; i < hitZones.length; i++) {
                const z = hitZones[i];
                if (z.id === hotId || z.id === downId) drawZone(gr, z, z.id === hotId, z.id === downId);
            }
            drawVolume(gr);
        },
        on_mouse_move(x, y, mask) {
            if (dragVol) {
                if (typeof mask === 'number' && (mask & 1) === 0) {
                    dragVol = false;
                    window.Repaint();
                } else {
                    applyVolAt(x);
                    return;
                }
            }
            const z = hitTest(x, y);
            const nextHot = z ? z.id : '';
            const nextVol = !z && inVol(x, y);
            if (nextHot !== hotId || nextVol !== hotVol) {
                const buttonChanged = (nextHot !== hotId);
                hotId = nextHot;
                hotVol = nextVol;
                window.SetCursor((z || nextVol) ? H_HAND : H_ARROW);
                if (buttonChanged) window.Repaint();
            }
        },
        on_mouse_leave() {
            const hadState = !!(hotId || downId || dragVol);
            const hadCursor = !!(hotId || hotVol || dragVol);
            hotId = '';
            hotVol = false;
            downId = '';
            dragVol = false;
            if (hadCursor) window.SetCursor(H_ARROW);
            if (hadState) window.Repaint();
        },
        on_mouse_lbtn_down(x, y) {
            if (inVol(x, y)) { dragVol = true; applyVolAt(x); return; }
            const z = hitTest(x, y);
            if (z) { downId = z.id; window.Repaint(); }
            if (z && z.kind === 'menu') openMenuRow(z);
        },
        on_mouse_lbtn_up(x, y) {
            if (dragVol) { dragVol = false; window.Repaint(); return; }
            const z = hitTest(x, y);
            const wasDown = downId;
            downId = '';
            if (wasDown) window.Repaint();
            if (!z || z.id !== wasDown) return;

            try {
                switch (z.id) {
                    case 'tr_play': fb.PlayOrPause(); break;
                    case 'tr_stop': FT_PRO.stopPlayback(); break;
                    case 'tr_prev': fb.Prev(); break;
                    case 'tr_next': fb.Next(); break;
                    case 'tr_rec': toggleRecording(); break;
                    case 'act_mute': fb.VolumeMute(); break;
                    case 'dir_url': addStreamByUrl(x); break;
                    case 'dir_crb':
                    case 'dir_tunein':
                    case 'dir_live365':
                    case 'dir_icecast':
                        openDirectory(z.id, x, y);
                        break;
                    case 'act_update':
                        openUpdateRelease();
                        break;
                    case 'act_menu':
                        showAppMenu(x, y);
                        break;
                }
            } catch (err) {
                console.log('FooTuner Pro button error:', z.id, String(err));
                setTempStatus('Action failed safely');
            }
        },
        on_mouse_rbtn_up(x, y) { showAppMenu(x, y); return true; },
        on_mouse_wheel(step) { if (step > 0) fb.VolumeUp(); else fb.VolumeDown(); },
    };
})();

function on_size(w, h) { FT_HEADER.on_size(w, h); }
function on_paint(gr) { FT_HEADER.on_paint(gr); }
function on_mouse_move(x, y, mask) { FT_HEADER.on_mouse_move(x, y, mask); }
function on_mouse_leave() { FT_HEADER.on_mouse_leave(); }
function on_mouse_lbtn_down(x, y) { FT_HEADER.on_mouse_lbtn_down(x, y); }
function on_mouse_lbtn_up(x, y) { FT_HEADER.on_mouse_lbtn_up(x, y); }
function on_mouse_rbtn_up(x, y) { return FT_HEADER.on_mouse_rbtn_up(x, y); }
function on_mouse_wheel(step) { FT_HEADER.on_mouse_wheel(step); }
function on_volume_change() { window.Repaint(); }
function on_playback_starting() { FT_HEADER.refreshStreamBadge(false, true); FT_HEADER.repaintAll(); }
function on_playback_new_track() {
    // foobar2000 announces a stream before it is connected: it is on air once there is sound
    const np = fb.GetNowPlaying();
    FT_HEADER.refreshStreamBadge(false, !!np && /^https?:/i.test(np.Path));
    FT_HEADER.repaintAll();
}
function on_playback_time(time) { if (time >= 2) FT_HEADER.soundStarted(); } // a failed connection can report the first second
function on_playback_pause() { FT_HEADER.refreshStreamBadge(false); FT_HEADER.repaintAll(); }
function on_playback_stop(reason) {
    if (reason === 0 || reason === 3) FT_PRO.supersedePlayback();
    if (reason === 2) return; // starting another track -> avoid Idle flash
    FT_HEADER.refreshStreamBadge(false, false);
    FT_HEADER.repaintAll();
}
function on_playback_dynamic_info() { FT_HEADER.refreshStreamBadge(true); }
function on_playback_dynamic_info_track() { FT_HEADER.refreshStreamBadge(true); }
let namesTimer = null, streamsToName = [];
function on_metadb_changed(handles, fromhook) {
    if (fromhook) return;
    streamsToName.push(...FT_PRO.unnamedStreams(handles));
    if (!streamsToName.length || namesTimer !== null) return;
    namesTimer = setTimeout(() => {
        namesTimer = null;
        const items = streamsToName;
        streamsToName = [];
        FT_PRO.nameRadioItems(items);
    }, 1000);
}
function on_library_items_added() { ml_dirty = true; window.NotifyOthers('footuner_reload_stations', '1'); }
function on_library_items_removed() { ml_dirty = true; window.NotifyOthers('footuner_reload_stations', '1'); }
function on_locations_added(taskId, handles) { FT_PRO.handleLocationsAdded(taskId, handles); }
function on_http_request_done(taskId, success, responseText, status) {
    if (FT_PRO.handlePlaylistHttpDone(taskId, success, responseText, status)) return;
    if (typeof handleIcecastHttpDone === 'function' && handleIcecastHttpDone(taskId, success, responseText, status)) return;
    if (typeof handleCrbHttpDone === 'function' && handleCrbHttpDone(taskId, success, responseText, status)) return;
    FT_HEADER.on_http_request_done(taskId, success, responseText, status);
}

function _ftHandleCrbUiAction(info) {
    // The custom Stations-panel menu can be opened before the legacy directory
    // modules are loaded. Load crb.js before handling actions that use its globals.
    try { ensureDirModulesLoaded(); } catch (e) { console.log('FooTuner CRB module load:', String(e)); }
    let a;
    try { a = JSON.parse(String(info || '{}')); } catch (e) { return; }
    if (!a || !a.action) return;
    try {
        if (a.action === 'search_name' || a.action === 'search_country_input' || a.action === 'search_tag_input') {
            const isName = a.action === 'search_name';
            const isCountry = a.action === 'search_country_input';
            const prompt = isName ? 'ENTER Station name' : (isCountry ? 'ENTER Country' : 'ENTER Tag');
            const caption = isName ? 'Search for Stations' : (isCountry ? 'Search for Country' : 'Search for Tag');
            const value = utils.InputBox(window.ID, prompt, caption, '', true);
            if (!value) return;
            const key = isName ? 'name' : (isCountry ? 'country' : 'tag');
            crb_selection = crb_servers[crb_server] + 'json/stations/search?' + key + '=' + encodeURIComponent(value) + '&order=name';
            crb_back = crb_selection;
            crb_process_menu(crb_selection, value);
        } else if (a.action === 'list') {
            const paths = {
                changed: ['json/stations/lastchange/500', 'Recently changed / added'],
                clicks: ['json/stations/topclick/500', 'Most clicked stations'],
                votes: ['json/stations/topvote/500', 'Most voted stations'],
                recent: ['json/stations/lastclick/500', 'Recently clicked stations']
            };
            const p = paths[a.kind];
            if (!p) return;
            crb_selection = crb_servers[crb_server] + p[0]; crb_back = crb_selection;
            crb_process_menu(crb_selection, p[1]);
        } else if (a.action === 'search') {
            const key = a.kind === 'country' ? 'country' : 'tag';
            crb_selection = crb_servers[crb_server] + 'json/stations/search?' + key + '=' + encodeURIComponent(a.value || '') + '&order=name';
            crb_back = crb_selection;
            crb_process_menu(crb_selection, a.value || 'Radio Browser');
        } else if (a.action === 'server') {
            const i = Math.max(0, Math.min(crb_servers.length - 1, Number(a.index) || 0));
            crb_server = i; window.SetProperty('crb_server', i);
            try { utils.WriteINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'crb', 'server', String(i)); } catch (e) {}
            statustext = 'Server set to ' + crb_servers[i]; window.NotifyOthers('tunein', statustext);
        } else if (a.action === 'station') {
            const st = a.station;
            if (st && st.url) { crb_count(st.stationuuid); crb2mtag(st); }
        }
    } catch (e) {
        console.log('FooTuner CRB menu action:', String(e));
        window.NotifyOthers('tunein', 'Radio Browser action failed: ' + String(e));
    }
}

function on_notify_data(name, info) {
    if (name === 'footuner_play_intent') { FT_PRO.supersedePlayback(); return; }
    if (name === 'footuner_backup') { FT_PRO.noteBackup(info); return; }
    if (FT_MENU.onNotify(name, info)) return;
    if (name === 'footuner_crb_ui_action') _ftHandleCrbUiAction(info);
    else if ((name === 'notify' || name === 'tunein') && info) FT_HEADER.setTempStatus(String(info));
    else if (name === 'footuner_reload_stations') FT_PRO.loadCatalog(true);
    else if (name === 'footuner_theme_changed') { FT_PRO.applyThemePreset(info, false); FT_HEADER.repaintAll(); }
}
function _headerScriptUnload() {
    FT_PRO.cancelPlaylists();
    if (namesTimer !== null) { clearTimeout(namesTimer); namesTimer = null; }
    FT_HEADER.unload();
    try { if (typeof _tt === 'function') _tt(''); } catch (e) {}
    try { if (typeof _bmp !== 'undefined' && _bmp && typeof _gr !== 'undefined' && _gr) _bmp.ReleaseGraphics(_gr); } catch (e) {}
}
// Assign after any helpers.js include so helpers.js's function declaration cannot overwrite our cleanup
var on_script_unload = _headerScriptUnload;

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'header' });
