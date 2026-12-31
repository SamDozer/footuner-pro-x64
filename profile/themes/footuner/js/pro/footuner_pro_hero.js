'use strict';

// FooTuner Vintage FM Tuner Dial & Now Playing Faceplate + Clean Radio Lyrics Bridge
// Zero fake animation timers; pure static hardware receiver readout that repaints only on real state changes.
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, RGBA, blendCol, withAlpha, scalePx, makeFont, makeMonoFont,
    extractAccentColor, drawBevelButton, stationFrequency, applyThemePreset,
    createFittedBitmap, getCachedLogo, drawBitmapFit, createPaintCache, steadyBitrate, evalTF,
    loadCatalog, findStation, playStation, handleLocationsAdded, initialsFromName, ensureDir, sanitizeFilename, cleanRadioMeta,
    openUrlExternal, youtubeSearchUrl, openSpotifySearch, splitIcyArtistTitle, formatSampleRate,
    isMissingTrackMeta, isFileNameTitle, resolveLiveMetaAdapter, parseLiveMetaPayload,
    md5Hex, signLastFmParams, formatCompactCount,
    matchWatchlist, addWatchEntry, removeWatchEntry,
    USER_DATA_DIR, STATIONS_DIR, LYRICS_DIR,
} = FT_PRO;

const userdata_folder = USER_DATA_DIR;
const settings_file = userdata_folder + 'settings.ini';
const cover_cache_dir = userdata_folder + 'lastfm_cover\\';
const shazam_script = fb.ProfilePath + 'themes\\footuner\\tools\\shazam_id.py';
const shazam_result_file = STATIONS_DIR + 'shazam_result.json';
const smtc_state_file = STATIONS_DIR + 'smtc_now.json';
const smtc_exe_path = STATIONS_DIR + 'FooTuner_SMTC.exe';
ensureDir(cover_cache_dir);
ensureDir(STATIONS_DIR);
ensureDir(LYRICS_DIR);

let ww = 0, wh = 0;
let curStation = null;
let curArtist = '';
let curTitle = '';
let curTrackArtist = '';
let curTrackTitle = '';
let curTags = [];
let curRating = 0;
let curReverse = 0;
let curBitrate = '';
let curCodec = '';
let curSampleRate = '';
let curChannels = '';
let coverImg = null;
let logoImg = null;
const stationLogoCache = new Map();
let coverScaled = null;
let logoScaled = null;
let logoBadgeScaled = null;
const standbyLogoCache = new Map();
const STANDBY_LOGO_PATH = fb.ProfilePath + 'themes\\footuner\\images\\footuner_logo.png';
let scaledArtSz = 0;
let artRect = { x: 0, y: 0, w: 0, h: 0 };
let heroTip = null;
let heroTipText = '';
function setHeroTooltip(txt) {
    const next = String(txt || '');
    if (next === heroTipText) return;
    heroTipText = next;
    try {
        if (!heroTip && typeof window.CreateTooltip === 'function') heroTip = window.CreateTooltip();
        if (!heroTip) return;
        if (next) {
            heroTip.Text = next;
            heroTip.Activate();
        } else {
            heroTip.Deactivate();
        }
    } catch (e) {}
}
function buildHeroLogoTooltip() {
    if (!curStation) return '';
    const lines = [curStation.name || 'Radio Station'];
    const meta = [curStation.genre, curStation.format ? String(curStation.format).toUpperCase() : '', curStation.bitrate ? (curStation.bitrate + ' kbps') : ''].filter(Boolean);
    if (meta.length) lines.push(meta.join(' \u00B7 '));
    if (curTrackTitle || curTrackArtist) lines.push([curTrackArtist, curTrackTitle].filter(Boolean).join(' - '));
    if (curStation.url) lines.push(String(curStation.url).split('?')[0]);
    return lines.join('\n');
}
let accentCol = THEME.accent;
let reqToken = 0;
let lastTrackKey = '';
let lastStationUrl = '';
let lyricsStatus = '';
let idStatus = '';
let idBusy = false;
let curIdSource = '';
let curAlbum = '';
let curCoverPath = '';
let curLfmStats = '';
let curLoved = false;
let curWatchMatch = '';
let lastWatchAlertKey = '';
let lastScrobbledKey = '';
let trackSeenAtMs = 0;
let trackSeenLabel = '';
let dialRect = null, tuneArea = null;
let dialGroups = new Map();
let dialScaleX = 0;
let dialScaleW = 0;
let dialStations = [];
let dialMarkers = [];
let dialHoverEntry = null;
let dialDragging = false;
const STALE_TRACK_MS = 15 * 60 * 1000;

function formatSeenTime(ms) {
    const d = new Date(ms || Date.now());
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function markTrackSeen() {
    trackSeenAtMs = Date.now();
    trackSeenLabel = formatSeenTime(trackSeenAtMs);
}

function refreshDialStations() {
    const list = loadCatalog(false);
    const out = [];
    for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!s || !s.url) continue;
        const f = stationFrequency(s);
        if (f) out.push({ station: s, norm: f.norm, label: f.label });
    }
    out.sort((a, b) => a.norm - b.norm);
    dialStations = out;
    dialGroups = new Map();
    for (const entry of out) {
        if (!dialGroups.has(entry.norm)) dialGroups.set(entry.norm, []);
        const group = dialGroups.get(entry.norm);
        entry.position = group.length + 1;
        group.push(entry);
    }
    dialMarkers = Array.from(dialGroups.keys());
    dialHoverEntry = null;
}

function nearestDialStationAtX(x) {
    if (!dialStations.length) refreshDialStations();
    if (!dialStations.length || dialScaleW <= 0) return null;
    const norm = Math.max(0, Math.min(1, (x - dialScaleX) / dialScaleW));
    let nearest = dialMarkers[0];
    for (const marker of dialMarkers) {
        if (Math.abs(marker - norm) < Math.abs(nearest - norm)) nearest = marker;
    }
    const group = dialGroups.get(nearest);
    const best = dialHoverEntry && dialHoverEntry.norm === nearest ? dialHoverEntry :
        group.find(entry => curStation && entry.station.url === curStation.url) || group[0];
    return best;
}

function inDialRect(x, y) {
    return !!(dialRect && x >= dialRect.x && x <= dialRect.x + dialRect.w && y >= dialRect.y && y <= dialRect.y + dialRect.h);
}
let shazamReqId = 0;
// reqToken of a YT SEARCH or SPOTIFY lookup waiting for the song to be identified (0 = none)
let pendingYtToken = 0;
let pendingSpotifyToken = 0;
// reqToken that already used its one quick retry after a network error
let netRetryToken = 0;
let autoIdEnabled = true;
try { autoIdEnabled = !!window.GetProperty('footuner.autoId', true); } catch (e) {}
let smtcEnabled = true;
try { smtcEnabled = !!window.GetProperty('footuner.smtcBridge', true); } catch (e) {}
let smtcLaunched = false;
let idDebounceTimer = null;
let idPollTimer = null;
let autoIdTimer = null;
let lfmScrobbleTimer = null;
let lfmAuthTimer = null;
let hotStar = 0;
let hotBtn = '';
let downStar = 0;
let downBtn = '';
let starRects = [];
let actionRects = [];
// Click area of the "Lyrics saved" note, and the file it opens
let lyricsRect = null;
let lyricsPath = '';
let downLyrics = false;
// Faceplate without hover states; the hovered star, button and dial are drawn on top
const cardCache = createPaintCache((gr) => drawStaticHero(gr));
let staticCardIsLive = false;

// Native async request tracking maps (keeps COM STA off the UI thread)
const pendingHttp = new Map();
const pendingDownloads = new Map();
const pendingImageLoads = new Map();
let activeSyncHttpCb = null;
let activeSyncImageInfo = null;
let coverFileSeq = 0;
let initRetryTimer = null;
let inStartupInit = true;

let cachedLastFmCfg = null;

const fDial = makeMonoFont(10.5, true);
const fDialBold = makeMonoFont(11.5, true);
const fTitle = makeFont(20, true);
const fArtist = makeFont(14.5, false);
const fMeta = makeMonoFont(11, false);
const fMetaBold = makeMonoFont(11, true);
const fBtn = makeMonoFont(10.5, true);
const fStar = makeFont(17, false);
const fInitial = makeMonoFont(28, true);

function getLastFmConfig(force) {
    if (!force && cachedLastFmCfg !== null) return cachedLastFmCfg;
    const read = (k) => {
        try { return String(utils.ReadINI(settings_file, 'lastfm', k) || '').trim(); } catch (e) { return ''; }
    };
    cachedLastFmCfg = {
        apiKey: read('apikey') || read('api_key'),
        secret: read('secret') || read('api_secret'),
        sessionKey: read('session_key') || read('sk'),
        username: read('username'),
    };
    return cachedLastFmCfg;
}

function getLastFmKey() {
    return getLastFmConfig(false).apiKey;
}

function invalidateStaticCard() {
    cardCache.invalidate();
}

function pruneMap(m, maxSize) {
    while (m.size > maxSize) {
        const firstKey = m.keys().next().value;
        m.delete(firstKey);
    }
}

function invalidateScaledArt() {
    coverScaled = null;
    logoScaled = null;
    logoBadgeScaled = null;
    scaledArtSz = 0;
    invalidateStaticCard();
}

function ensureScaledArt(innerSz) {
    if (innerSz <= 4) return;
    if (scaledArtSz !== innerSz) {
        scaledArtSz = innerSz;
        coverScaled = coverImg ? createFittedBitmap(coverImg, innerSz, innerSz) : null;
        logoScaled = logoImg ? createFittedBitmap(logoImg, innerSz, innerSz) : null;
        logoBadgeScaled = logoImg ? createFittedBitmap(logoImg, 32, 32) : null;
    } else {
        if (coverImg && !coverScaled) coverScaled = createFittedBitmap(coverImg, innerSz, innerSz);
        if (logoImg && !logoScaled) logoScaled = createFittedBitmap(logoImg, innerSz, innerSz);
        if (logoImg && !logoBadgeScaled) logoBadgeScaled = createFittedBitmap(logoImg, 32, 32);
    }
}

function nextCoverDest(tag) {
    coverFileSeq = (coverFileSeq + 1) % 16;
    return cover_cache_dir + 'hero_cover_' + tag + '_' + coverFileSeq + '.jpg';
}

function scheduleInitRetry() {
    if (initRetryTimer) return;
    initRetryTimer = setTimeout(() => {
        initRetryTimer = null;
        inStartupInit = false;
        refreshNowPlaying(true);
    }, 80);
}

function httpGetAsync(url, headers, cb) {
    try {
        if (typeof utils.HTTPRequestAsync === 'function') {
            const hdrStr = headers ? JSON.stringify(headers) : 'FooTuner-x64/2.26';
            let handledSync = false;
            const prevSync = activeSyncHttpCb;
            activeSyncHttpCb = (st, body) => {
                handledSync = true;
                cb(st, body);
            };
            let taskId = -1;
            try {
                taskId = utils.HTTPRequestAsync(0, url, hdrStr);
            } finally {
                activeSyncHttpCb = prevSync;
            }
            if (handledSync) return;
            if (typeof taskId === 'number' && taskId >= 0) {
                pruneMap(pendingHttp, 32);
                pendingHttp.set(taskId, cb);
                return;
            }
        }
    } catch (e) {
        if (inStartupInit) {
            scheduleInitRetry();
            return;
        }
    }

    try {
        const xhr = new ActiveXObject('Microsoft.XMLHTTP');
        xhr.open('GET', url, true);
        if (headers) {
            const ks = Object.keys(headers);
            for (let i = 0; i < ks.length; i++) {
                try { xhr.setRequestHeader(ks[i], headers[ks[i]]); } catch (e) {}
            }
        }
        let done = false;
        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            try { xhr.onreadystatechange = function () {}; xhr.abort(); } catch (e) {}
            cb(0, '');
        }, 15000);
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                try { clearTimeout(timer); } catch (e) {}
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

function applyLoadedCover(bmp, token) {
    if (token !== reqToken || !bmp || bmp.Width <= 20) return;
    coverImg = bmp;
    coverScaled = null;
    accentCol = extractAccentColor(bmp);
    invalidateStaticCard();
    window.Repaint();
}

function loadCoverFromDiskAsync(destPath, token) {
    try {
        if (typeof gdi.LoadImageAsync === 'function') {
            let handledSync = false;
            const info = { token: token, kind: 'cover' };
            const prevSync = activeSyncImageInfo;
            activeSyncImageInfo = (img) => {
                handledSync = true;
                applyLoadedCover(img, info.token);
            };
            let cookie = -1;
            try {
                cookie = gdi.LoadImageAsync(window.ID, destPath);
            } finally {
                activeSyncImageInfo = prevSync;
            }
            if (handledSync) return;
            if (typeof cookie === 'number' && cookie >= 0) {
                pruneMap(pendingImageLoads, 32);
                pendingImageLoads.set(cookie, info);
                return;
            }
        }
    } catch (e) {}
    try {
        const bmp = gdi.Image(destPath);
        applyLoadedCover(bmp, token);
    } catch (e) {}
}

function downloadImageAsync(url, destPath, token) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    try {
        if (typeof utils.DownloadFileAsync === 'function') {
            pruneMap(pendingDownloads, 32);
            pendingDownloads.set(destPath.toLowerCase(), { token: token, destPath: destPath });
            utils.DownloadFileAsync(url, destPath);
            return;
        }
    } catch (e) {
        pendingDownloads.delete(destPath.toLowerCase());
        if (inStartupInit) {
            scheduleInitRetry();
            return;
        }
    }

    try {
        const xhr = new ActiveXObject('Microsoft.XMLHTTP');
        xhr.open('GET', url, true);
        let done = false;
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                if (token !== reqToken) return;
                if (xhr.status === 200) {
                    try {
                        const stm = new ActiveXObject('ADODB.Stream');
                        stm.Open();
                        stm.Type = 1;
                        stm.Write(xhr.responseBody);
                        stm.Position = 0;
                        stm.SaveToFile(destPath, 2);
                        stm.Close();
                        loadCoverFromDiskAsync(destPath, token);
                    } catch (e) {}
                }
            }
        };
        xhr.send();
    } catch (e) {}
}

function normalizeMatchText(s) {
    let txt = String(s || '');
    try {
        if (typeof txt.normalize === 'function') {
            txt = txt.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
    } catch (e) {}
    txt = txt.toLowerCase();
    try {
        txt = txt.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    } catch (e) {
        txt = txt.replace(/[^a-z0-9\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\s]/g, ' ');
    }
    return txt.replace(/\s+/g, ' ').trim();
}

function artistMatchesCandidate(wantArtist, candArtist) {
    const wa = normalizeMatchText(wantArtist);
    const ca = normalizeMatchText(candArtist);
    if (!wa || !ca) return false;
    if (wa === ca) return true;
    const stop = new Set(['the', 'and', 'feat', 'ft', 'with', 'band', 'trio', 'quartet', 'orchestra']);
    const wAll = wa.split(' ').filter(Boolean);
    const cAll = ca.split(' ').filter(Boolean);
    const cSet = new Set(cAll);
    // Require whole-phrase boundary or >=4 chars for substring containment (prevents "al" matching "metallica")
    if (wa.length >= 4 && ca.indexOf(wa) !== -1) return true;
    if (ca.length >= 4 && wa.indexOf(ca) !== -1) return true;
    // Exact short-token match as a standalone word (e.g. "U2" in "U2 & Green Day" or CJK/Arabic single tokens)
    if (wAll.length === 1 && wAll[0].length >= 2 && cSet.has(wAll[0])) return true;
    const wTokens = wAll.filter((w) => w.length >= 3 && !stop.has(w));
    if (!wTokens.length) return false;
    let hits = 0;
    for (let i = 0; i < wTokens.length; i++) {
        if (cSet.has(wTokens[i])) hits++;
    }
    return hits >= Math.min(2, wTokens.length);
}

function fetchDeezerArtwork(artist, title, token, skipCover) {
    const q = encodeURIComponent((artist + ' ' + title).trim());
    if (!q) return;
    const url = 'https://api.deezer.com/search?q=' + q + '&limit=5';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const j = JSON.parse(body);
            const results = (j && Array.isArray(j.data)) ? j.data : [];
            for (let i = 0; i < results.length; i++) {
                const item = results[i];
                if (!item || !item.album) continue;
                const candArtist = item.artist && item.artist.name ? String(item.artist.name) : '';
                if (candArtist && !artistMatchesCandidate(artist, candArtist)) continue;
                if (!curLfmStats && item.album.title) {
                    curLfmStats = String(item.album.title).trim().slice(0, 38);
                    invalidateStaticCard();
                    window.Repaint();
                }
                const cover = String(item.album.cover_xl || item.album.cover_big || item.album.cover_medium || '').trim();
                if (!skipCover && /^https?:\/\//i.test(cover)) {
                    downloadImageAsync(cover, nextCoverDest('deezer'), token);
                }
                return;
            }
        } catch (e) {}
    });
}

function evaluateWatchMatch(artist, title) {
    const hit = matchWatchlist(artist, title);
    curWatchMatch = hit || '';
    if (hit) {
        const key = (String(artist || '') + '|' + String(title || '')).toLowerCase();
        if (key !== lastWatchAlertKey) {
            lastWatchAlertKey = key;
            const label = [artist, title].filter(Boolean).join(' - ');
            try { window.NotifyOthers('notify', '\u2605 WATCH MATCH: ' + label); } catch (e) {}
        }
    }
    return curWatchMatch;
}

function fetchItunesArtwork(artist, title, token, skipCover) {
    const q = encodeURIComponent((artist + ' ' + title).trim());
    if (!q) return;
    const url = 'https://itunes.apple.com/search?term=' + q + '&entity=song&limit=5';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken) return;
        let matched = false;
        if (st === 200 && body) {
            try {
                const j = JSON.parse(body);
                const results = (j && Array.isArray(j.results)) ? j.results : [];
                for (let i = 0; i < results.length; i++) {
                    const item = results[i];
                    if (!item) continue;
                    // Require matching artistName whenever provided so unrelated tracks never overwrite station art
                    if (item.artistName && !artistMatchesCandidate(artist, item.artistName)) continue;
                    matched = true;
                    let changed = false;
                    if (item.primaryGenreName && (!curTags.length || curTags[0] === 'Internet Radio')) {
                        curTags = [String(item.primaryGenreName).trim()];
                        changed = true;
                    }
                    if (!curLfmStats) {
                        const yr = String(item.releaseDate || '').slice(0, 4);
                        const alb = String(item.collectionName || '').trim();
                        const infoStr = (alb && /^\d{4}$/.test(yr)) ? (alb + ' (' + yr + ')') : (alb || (/^\d{4}$/.test(yr) ? yr : ''));
                        if (infoStr) {
                            curLfmStats = infoStr.slice(0, 38);
                            changed = true;
                        }
                    }
                    if (changed) {
                        invalidateStaticCard();
                        window.Repaint();
                    }
                    if (!skipCover && item.artworkUrl100) {
                        const hiRes = String(item.artworkUrl100).replace('100x100bb', '600x600bb');
                        downloadImageAsync(hiRes, nextCoverDest('itunes'), token);
                    }
                    return;
                }
            } catch (e) {}
        }
        // Multi-API fallback: if iTunes returned no matching track, try free Deezer search
        if (!matched && !skipCover) fetchDeezerArtwork(artist, title, token, skipCover);
    });
}

// Same name, or one is the start of the other ("Conformicide" / "Conformicide (Deluxe)")
function sameName(a, b) {
    const x = normalizeMatchText(a), y = normalizeMatchText(b);
    if (!x || !y) return false;
    if (x === y) return true;
    return Math.min(x.length, y.length) >= 4 && ((x + ' ').indexOf(y + ' ') === 0 || (y + ' ').indexOf(x + ' ') === 0);
}

// Some stations send a song without its artist. Title and album together name it: iTunes first, then Deezer.
// The last answer is kept, because the station's feed is read again while the song plays.
let foundArtist = { key: '', artist: '' };
function findArtistByAlbum(title, album, cb) {
    const key = title + '|' + album;
    if (foundArtist.key === key) { cb(foundArtist.artist); return; }
    const finish = (artist) => { foundArtist = { key: key, artist: artist }; cb(artist); };
    const q = encodeURIComponent(title + ' ' + album);
    const pick = (st, body, listKey, read) => {
        if (st !== 200 || !body) return '';
        try {
            for (const item of (JSON.parse(body)[listKey] || [])) {
                const c = read(item);
                if (c.artist && sameName(title, c.title) && sameName(album, c.album)) return String(c.artist).trim();
            }
        } catch (e) {}
        return '';
    };
    httpGetAsync('https://itunes.apple.com/search?term=' + q + '&entity=song&limit=5', null, (st, body) => {
        const hit = pick(st, body, 'results', (r) => ({ artist: r.artistName, title: r.trackName, album: r.collectionName }));
        if (hit) { finish(hit); return; }
        // Without a language, Deezer writes artist names in the script of the listener's country
        httpGetAsync('https://api.deezer.com/search?q=' + q + '&limit=5', { 'Accept-Language': 'en' }, (st2, body2) => {
            finish(pick(st2, body2, 'data', (r) => ({ artist: r.artist && r.artist.name, title: r.title, album: r.album && r.album.title })));
        });
    });
}

function httpPostAsync(url, postData, headers, cb) {
    const hdrObj = Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'FooTunerPro/2.3' }, headers || {});
    try {
        if (typeof utils.HTTPRequestAsync === 'function') {
            const hdrStr = JSON.stringify(hdrObj);
            let handledSync = false;
            const prevSync = activeSyncHttpCb;
            activeSyncHttpCb = (st, body) => {
                handledSync = true;
                cb(st, body);
            };
            let taskId = -1;
            try {
                taskId = utils.HTTPRequestAsync(1, url, hdrStr, String(postData || ''));
            } finally {
                activeSyncHttpCb = prevSync;
            }
            if (handledSync) return;
            if (typeof taskId === 'number' && taskId >= 0) {
                pruneMap(pendingHttp, 32);
                pendingHttp.set(taskId, cb);
                return;
            }
        }
    } catch (e) {}
    try {
        const xhr = new ActiveXObject('Microsoft.XMLHTTP');
        xhr.open('POST', url, true);
        const ks = Object.keys(hdrObj);
        for (let i = 0; i < ks.length; i++) {
            try { xhr.setRequestHeader(ks[i], hdrObj[ks[i]]); } catch (e) {}
        }
        let done = false;
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                let st = 0, txt = '';
                try { st = xhr.status; txt = xhr.responseText || ''; } catch (e) {}
                cb(st, txt);
            }
        };
        xhr.send(String(postData || ''));
    } catch (e) {
        cb(0, '');
    }
}

function encodeFormBody(params) {
    return Object.keys(params)
        .filter((k) => params[k] != null)
        .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k])))
        .join('&');
}

function callLastFmWrite(method, extraParams, cb) {
    const cfg = getLastFmConfig(false);
    if (!cfg.apiKey || !cfg.secret || !cfg.sessionKey) {
        if (cb) cb(false, 'not_connected');
        return false;
    }
    const params = Object.assign({ method: method, api_key: cfg.apiKey, sk: cfg.sessionKey }, extraParams || {});
    params.api_sig = signLastFmParams(params, cfg.secret);
    params.format = 'json';
    httpPostAsync('https://ws.audioscrobbler.com/2.0/', encodeFormBody(params), null, (st, body) => {
        let ok = false;
        let err = '';
        if (st >= 200 && st < 300 && body) {
            try {
                const j = JSON.parse(body);
                if (j && j.error) err = String(j.message || ('Error ' + j.error));
                else ok = true;
            } catch (e) { ok = true; }
        }
        if (cb) cb(ok, err);
    });
    return true;
}

function syncLastFmForIdentifiedTrack(artist, title, album, token) {
    if (lfmScrobbleTimer) { clearTimeout(lfmScrobbleTimer); lfmScrobbleTimer = null; }
    const cfg = getLastFmConfig(false);
    if (!cfg.apiKey || !cfg.secret || !cfg.sessionKey || !artist || !title) return false;

    const cleanA = cleanRadioMeta(artist) || artist;
    const cleanT = cleanRadioMeta(title) || title;
    const npParams = { artist: cleanA, track: cleanT };
    if (album) npParams.album = album;
    callLastFmWrite('track.updateNowPlaying', npParams, (ok) => {
        if (!ok || token !== reqToken) return;
        if (!idStatus || idStatus === 'LIVE API' || idStatus === 'SHAZAM ID') {
            idStatus = (idStatus ? (idStatus + ' \u00B7 ') : '') + 'LFM';
            invalidateStaticCard();
            window.Repaint();
        }
    });

    const startTs = Math.floor(Date.now() / 1000);
    const scrobbleKey = (cleanA + '|' + cleanT).toLowerCase();
    lfmScrobbleTimer = setTimeout(() => {
        lfmScrobbleTimer = null;
        if (token !== reqToken || !fb.IsPlaying || fb.IsPaused) return;
        if (lastScrobbledKey === scrobbleKey) return;
        const scParams = { artist: cleanA, track: cleanT, timestamp: String(startTs), chosenByUser: '0' };
        if (album) scParams.album = album;
        callLastFmWrite('track.scrobble', scParams, (ok) => {
            if (!ok || token !== reqToken) return;
            lastScrobbledKey = scrobbleKey;
            idStatus = 'SCROBBLED';
            invalidateStaticCard();
            window.Repaint();
        });
    }, 35000);
    return true;
}

function loveCurrentTrack() {
    const a = cleanRadioMeta(curTrackArtist) || curTrackArtist;
    const t = cleanRadioMeta(curTrackTitle) || curTrackTitle;
    if (!a || !t) {
        try { window.NotifyOthers('notify', 'Identify or play a tagged track first to love on Last.fm'); } catch (e) {}
        return false;
    }
    const cfg = getLastFmConfig(false);
    if (!cfg.apiKey || !cfg.secret || !cfg.sessionKey) {
        startLastFmAuth();
        return false;
    }
    const method = curLoved ? 'track.unlove' : 'track.love';
    const nextLoved = !curLoved;
    const token = reqToken;
    return callLastFmWrite(method, { artist: a, track: t }, (ok) => {
        if (!ok || token !== reqToken) return;
        curLoved = nextLoved;
        invalidateStaticCard();
        window.Repaint();
        try { window.NotifyOthers('notify', (curLoved ? 'Loved on Last.fm: ' : 'Unloved on Last.fm: ') + a + ' - ' + t); } catch (e) {}
    });
}

function startLastFmAuth() {
    if (lfmAuthTimer) { clearInterval(lfmAuthTimer); lfmAuthTimer = null; }
    let cfg = getLastFmConfig(true);
    try {
        if (!cfg.apiKey) {
            openUrlExternal('https://www.last.fm/api/accounts');
            const enteredKey = String(utils.InputBox(window.ID, 'Enter your Last.fm API Key (from last.fm/api/accounts):', 'FooTuner Pro - Connect Last.fm', '', true) || '').trim();
            if (!enteredKey) return false;
            utils.WriteINI(settings_file, 'lastfm', 'apikey', enteredKey);
            cfg = getLastFmConfig(true);
        }
        if (!cfg.secret) {
            const enteredSec = String(utils.InputBox(window.ID, 'Enter your Last.fm Shared Secret (from last.fm/api/accounts):', 'FooTuner Pro - Connect Last.fm', '', true) || '').trim();
            if (!enteredSec) return false;
            utils.WriteINI(settings_file, 'lastfm', 'secret', enteredSec);
            cfg = getLastFmConfig(true);
        }
    } catch (e) {
        return false;
    }

    const tokParams = { method: 'auth.getToken', api_key: cfg.apiKey };
    tokParams.api_sig = signLastFmParams(tokParams, cfg.secret);
    tokParams.format = 'json';
    const tokUrl = 'https://ws.audioscrobbler.com/2.0/?' + encodeFormBody(tokParams);
    httpGetAsync(tokUrl, null, (st, body) => {
        if (st < 200 || st >= 300 || !body) {
            idStatus = 'Last.fm token failed';
            invalidateStaticCard();
            window.Repaint();
            return;
        }
        let authToken = '';
        try { authToken = String((JSON.parse(body) || {}).token || '').trim(); } catch (e) {}
        if (!authToken) return;
        openUrlExternal('https://www.last.fm/api/auth/?api_key=' + encodeURIComponent(cfg.apiKey) + '&token=' + encodeURIComponent(authToken));
        idStatus = 'Approve Last.fm in browser...';
        invalidateStaticCard();
        window.Repaint();

        let attempts = 0;
        lfmAuthTimer = setInterval(() => {
            attempts++;
            if (attempts > 30) {
                clearInterval(lfmAuthTimer);
                lfmAuthTimer = null;
                idStatus = 'Last.fm sign-in timed out';
                invalidateStaticCard();
                window.Repaint();
                return;
            }
            const sParams = { method: 'auth.getSession', api_key: cfg.apiKey, token: authToken };
            sParams.api_sig = signLastFmParams(sParams, cfg.secret);
            sParams.format = 'json';
            httpGetAsync('https://ws.audioscrobbler.com/2.0/?' + encodeFormBody(sParams), null, (sst, sbody) => {
                if (sst < 200 || sst >= 300 || !sbody) return;
                try {
                    const data = JSON.parse(sbody);
                    const sess = data && data.session;
                    if (sess && sess.key) {
                        if (lfmAuthTimer) { clearInterval(lfmAuthTimer); lfmAuthTimer = null; }
                        utils.WriteINI(settings_file, 'lastfm', 'session_key', String(sess.key));
                        utils.WriteINI(settings_file, 'lastfm', 'username', String(sess.name || ''));
                        getLastFmConfig(true);
                        idStatus = 'LFM: ' + (sess.name || 'Connected');
                        invalidateStaticCard();
                        window.Repaint();
                        try { window.NotifyOthers('notify', 'Connected Last.fm account: ' + (sess.name || 'OK')); } catch (e) {}
                    }
                } catch (e) {}
            });
        }, 3000);
    });
    return true;
}

function disconnectLastFm() {
    if (lfmAuthTimer) { clearInterval(lfmAuthTimer); lfmAuthTimer = null; }
    if (lfmScrobbleTimer) { clearTimeout(lfmScrobbleTimer); lfmScrobbleTimer = null; }
    try {
        utils.WriteINI(settings_file, 'lastfm', 'session_key', '');
        utils.WriteINI(settings_file, 'lastfm', 'username', '');
    } catch (e) {}
    getLastFmConfig(true);
    idStatus = 'Last.fm disconnected';
    invalidateStaticCard();
    window.Repaint();
}

function fetchLastFmMeta(artist, title, token, skipCover) {
    const apiKey = getLastFmKey();
    const cleanA = cleanRadioMeta(artist);
    const cleanT = cleanRadioMeta(title);
    if (!cleanA || !cleanT) return;

    if (!apiKey) {
        fetchItunesArtwork(cleanA, cleanT, token, skipCover);
        return;
    }
    const url = 'https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=' + encodeURIComponent(apiKey)
        + '&artist=' + encodeURIComponent(cleanA)
        + '&track=' + encodeURIComponent(cleanT)
        + '&autocorrect=1&format=json';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken) return;
        let foundArt = !!skipCover;
        let foundMeta = false;
        if (st === 200 && body) {
            try {
                const data = JSON.parse(body);
                const tr = data && data.track;
                if (tr) {
                    let changed = false;
                    const rawTag = tr.toptags && tr.toptags.tag;
                    const arr = Array.isArray(rawTag) ? rawTag : (rawTag ? [rawTag] : []);
                    const tags = [];
                    for (let i = 0; i < arr.length && tags.length < 3; i++) {
                        if (arr[i] && arr[i].name) tags.push(String(arr[i].name));
                    }
                    if (tags.length) {
                        curTags = tags;
                        changed = true;
                        foundMeta = true;
                    }
                    const lCount = formatCompactCount(tr.listeners);
                    if (lCount) {
                        curLfmStats = lCount + ' listeners';
                        changed = true;
                        foundMeta = true;
                    }
                    if (changed) {
                        invalidateStaticCard();
                        window.Repaint();
                    }
                    if (!skipCover) {
                        const imgs = tr.album && Array.isArray(tr.album.image) ? tr.album.image : [];
                        for (let k = imgs.length - 1; k >= 0; k--) {
                            const u = imgs[k] && imgs[k]['#text'];
                            if (u && /^https?:\/\//i.test(u) && !u.includes('2a96cbd8b46e442fc41c2b86b821562f')) {
                                foundArt = true;
                                downloadImageAsync(u, nextCoverDest('lfm'), token);
                                break;
                            }
                        }
                    }
                }
            } catch (e) {}
        }
        // Fallback to free iTunes metadata/art when Last.fm returns 403 Pro Required or no tags
        if (!foundArt || !foundMeta) fetchItunesArtwork(cleanA, cleanT, token, foundArt);
    });
}

// Strip [mm:ss.xx] timestamps on live radio streams so docked OpenLyrics displays clean static text
function stripLrcTimestamps(text) {
    return String(text || '')
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/g, '')
        .replace(/\[(?:ti|ar|al|by|offset|length|re|ve):[^\]]*\]\r?\n?/gi, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

// Tells the FooTuner lyrics panel what to show: idle (no song), searching, found (path) or missing
let lyricsState = { state: 'idle', artist: '', title: '', path: '' };
function publishLyrics(state, artist, title, path) {
    lyricsState = { state: state, artist: artist || '', title: title || '', path: path || '' };
    try { window.NotifyOthers('footuner_lyrics', JSON.stringify(lyricsState)); } catch (e) {}
}

// Optional ESLyric panel (setup's ESLyric choice): give it the song too, since it cannot see
// songs found by the live APIs or Shazam. Missing, blocked or script control off: stays quiet.
let eslControl = null;
function requestESLyric(artist, title) {
    if (eslControl === false) return;
    try {
        if (!eslControl) eslControl = new ActiveXObject('ESLyric');
        eslControl.RequestLyric(title, artist);
    } catch (e) {
        eslControl = false;
    }
}

function cacheCleanRadioLyrics(artist, title, token) {
    const cleanA = cleanRadioMeta(artist);
    const cleanT = cleanRadioMeta(title);
    const stem = sanitizeFilename(artist + ' - ' + title);
    if (!cleanA || !cleanT || !stem) {
        publishLyrics('idle');
        return;
    }
    requestESLyric(cleanA, cleanT);
    const txtPath = LYRICS_DIR + stem + '.txt';
    const lrcPath = LYRICS_DIR + stem + '.lrc';

    try {
        const fso = new ActiveXObject('Scripting.FileSystemObject');
        if (fso.FileExists(lrcPath)) fso.DeleteFile(lrcPath);
    } catch (e) {}

    if (utils.FileTest(txtPath, 'e')) {
        lyricsStatus = 'Lyrics saved';
        lyricsPath = txtPath;
        publishLyrics('found', artist, title, txtPath);
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    publishLyrics('searching', artist, title, '');
    // Radio titles often carry extras LRCLIB does not ("(Version francaise)", "Artist A, Artist B"):
    // on a miss, retry without anything in brackets, then with the first artist only
    const plainT = cleanT.replace(/\s*[(\[][^)\]]*[)\]]/g, '').trim() || cleanT;
    const firstA = cleanA.split(/\s*(?:,|&|\bx\b|\band\b|\bwith\b)\s*/i)[0].trim() || cleanA;
    const queries = [[cleanA, cleanT]];
    if (plainT !== cleanT) queries.push([cleanA, plainT]);
    if (firstA !== cleanA) queries.push([firstA, plainT]);
    lookupLyrics(0);

    function lookupLyrics(qi) {
        const url = 'https://lrclib.net/api/search?artist_name=' + encodeURIComponent(queries[qi][0]) + '&track_name=' + encodeURIComponent(queries[qi][1]);
        httpGetAsync(url, { 'User-Agent': 'FooTuner-x64/2.26' }, (st, body) => {
            if (token !== reqToken) return;
            let text = '';
            try {
                const arr = (st === 200 && body) ? JSON.parse(body) : [];
                for (let i = 0; Array.isArray(arr) && i < arr.length; i++) {
                    if (arr[i] && arr[i].plainLyrics && String(arr[i].plainLyrics).trim().length > 25) {
                        text = String(arr[i].plainLyrics).trim();
                        break;
                    }
                    if (arr[i] && arr[i].syncedLyrics && String(arr[i].syncedLyrics).trim().length > 25) {
                        text = stripLrcTimestamps(arr[i].syncedLyrics);
                        break;
                    }
                }
                if (text) {
                    utils.WriteTextFile(txtPath, text + '\n', true);
                    lyricsStatus = 'Lyrics saved';
                    lyricsPath = txtPath;
                    invalidateStaticCard();
                    window.Repaint();
                }
            } catch (e) {}
            if (text) publishLyrics('found', artist, title, txtPath);
            else if (st === 200 && qi + 1 < queries.length) lookupLyrics(qi + 1);
            else publishLyrics(st === 200 ? 'missing' : 'error', artist, title, '');
        });
    }
}

function clearIdentifyTimers() {
    if (idDebounceTimer) { clearTimeout(idDebounceTimer); idDebounceTimer = null; }
    if (idPollTimer) { clearInterval(idPollTimer); idPollTimer = null; }
    if (autoIdTimer) { clearTimeout(autoIdTimer); autoIdTimer = null; }
    if (lfmScrobbleTimer) { clearTimeout(lfmScrobbleTimer); lfmScrobbleTimer = null; }
    idBusy = false;
    pendingYtToken = 0;
    pendingSpotifyToken = 0;
}

function getActiveStreamUrl() {
    const np = fb.GetNowPlaying();
    const p = np ? String(evalTF('[%path%]', np) || np.Path || '').trim() : '';
    if (/^https?:\/\//i.test(p)) return p;
    if (curStation && curStation.url && /^https?:\/\//i.test(curStation.url)) return String(curStation.url).trim();
    return '';
}

function scheduleAutoId(delayMs, token) {
    if (!autoIdEnabled || token !== reqToken) return;
    if (autoIdTimer) { clearTimeout(autoIdTimer); autoIdTimer = null; }
    const wait = Math.max(15000, Math.min(240000, Number(delayMs) || 65000));
    autoIdTimer = setTimeout(() => {
        autoIdTimer = null;
        if (token !== reqToken || !fb.IsPlaying || fb.IsPaused || !autoIdEnabled) return;
        identifyNowPlaying(false);
    }, wait);
}

function publishSmtcState(statusOverride) {
    if (!smtcEnabled && statusOverride !== 'stopped') return false;
    const st = String(statusOverride || (fb.IsPlaying ? (fb.IsPaused ? 'paused' : 'playing') : 'stopped')).toLowerCase();
    const isStopped = (st === 'stopped' || !curIdSource || (!curTrackArtist && !curTrackTitle));
    const payload = isStopped ? {
        status: 'stopped',
        artist: '',
        title: '',
        album: '',
        station: '',
        coverPath: '',
        source: '',
        ts: Math.floor(Date.now() / 1000),
    } : {
        status: st,
        artist: curTrackArtist,
        title: curTrackTitle,
        album: curAlbum,
        station: curStation ? curStation.name : 'Internet Radio',
        coverPath: curCoverPath,
        source: curIdSource,
        ts: Math.floor(Date.now() / 1000),
    };
    try {
        ensureDir(STATIONS_DIR);
        utils.WriteTextFile(smtc_state_file, JSON.stringify(payload, null, 2), false);
    } catch (e) {
        return false;
    }
    if (!isStopped && !smtcLaunched && utils.FileTest(smtc_exe_path, 'e')) {
        try {
            const sh = new ActiveXObject('WScript.Shell');
            sh.Run('"' + smtc_exe_path + '" "' + smtc_state_file + '" "' + fb.FoobarPath + 'foobar2000.exe"', 0, false);
            smtcLaunched = true;
        } catch (e) {}
    }
    return true;
}

function toggleSmtcBridge() {
    smtcEnabled = !smtcEnabled;
    try { window.SetProperty('footuner.smtcBridge', smtcEnabled); } catch (e) {}
    if (!smtcEnabled) {
        publishSmtcState('stopped');
    } else if (curIdSource && fb.IsPlaying) {
        smtcLaunched = false;
        publishSmtcState(fb.IsPaused ? 'paused' : 'playing');
    }
    try { window.NotifyOthers('notify', smtcEnabled ? 'Windows Media / Pano Scrobbler bridge enabled' : 'Windows Media bridge disabled'); } catch (e) {}
}

function applyIdentifiedTrack(rec, token) {
    if (!rec || token !== reqToken) return false;
    const artist = String(rec.artist || '').trim();
    const title = String(rec.title || '').trim();
    if (!artist && !title) return false;

    const prevKey = (curTrackArtist + '|' + curTrackTitle).toLowerCase();
    const nextKey = (artist + '|' + title).toLowerCase();
    curIdSource = String(rec.source || 'shazam');
    idBusy = false;
    idStatus = (curIdSource === 'radiofrance' || curIdSource === 'bbc' || curIdSource === 'kexp' || curIdSource === 'radioparadise' || curIdSource === 'somafm') ? 'LIVE API' : (curIdSource === 'nts' ? 'NTS LIVE' : 'SHAZAM ID');

    if (nextKey !== prevKey) {
        curTrackArtist = artist;
        curTrackTitle = title;
        curAlbum = String(rec.album || '').trim();
        curCoverPath = '';
        curArtist = artist;
        curTitle = title || (curStation ? curStation.name : 'Live Stream');
        curLfmStats = '';
        curLoved = false;
        lyricsStatus = '';
        markTrackSeen();
        evaluateWatchMatch(artist, title);
        const hasDirectCover = !!(rec.coverUrl && /^https?:\/\//i.test(rec.coverUrl));
        if (hasDirectCover) {
            downloadImageAsync(rec.coverUrl, nextCoverDest('id'), token);
        }
        if (artist && title) {
            // Always fetch Last.fm tags & listener stats (preserving direct cover art when already present)
            fetchLastFmMeta(artist, title, token, hasDirectCover);
            syncLastFmForIdentifiedTrack(artist, title, curAlbum, token);
        }
        if (artist && title && artist.toLowerCase() !== title.toLowerCase()) {
            cacheCleanRadioLyrics(artist, title, token);
        } else {
            publishLyrics('idle');
        }
        publishSmtcState(fb.IsPaused ? 'paused' : 'playing');
    }
    if (nextKey !== prevKey || rec.spotifyUrl) {
        try {
            window.NotifyOthers('footuner_identified_track', JSON.stringify({
                artist: artist,
                title: title,
                station: curStation ? curStation.name : 'Stream',
                source: curIdSource,
                spotifyUrl: rec.spotifyUrl,
                url: getActiveStreamUrl(),
            }));
        } catch (e) {}
    }

    invalidateStaticCard();
    window.Repaint();
    if (pendingYtToken && pendingYtToken === token) {
        pendingYtToken = 0;
        openYouTubeForSong();
    }
    if (pendingSpotifyToken && pendingSpotifyToken === token) {
        pendingSpotifyToken = 0;
        openSpotifyForSong();
    }
    if (autoIdEnabled) {
        scheduleAutoId((rec.nextRefreshSec || 65) * 1000, token);
    }
    return true;
}

function launchShazamIdentify(streamUrl, token) {
    const cleanUrl = String(streamUrl || '').trim();
    if (!/^https?:\/\/[^\s"'<>|&^`]+$/i.test(cleanUrl) || /%[A-Za-z_][A-Za-z0-9_]*%/.test(cleanUrl)) {
        idBusy = false;
        idStatus = 'Unsupported stream URL';
        cancelPendingYouTube();
        invalidateStaticCard();
        window.Repaint();
        return false;
    }
    if (!utils.FileTest(shazam_script, 'e')) {
        idBusy = false;
        idStatus = 'shazam_id.py missing';
        cancelPendingYouTube();
        invalidateStaticCard();
        window.Repaint();
        return false;
    }

    if (idPollTimer) { clearInterval(idPollTimer); idPollTimer = null; }
    shazamReqId++;
    const myId = shazamReqId;
    const runResultFile = shazam_result_file.replace(/\.json$/i, '') + '_' + myId + '.json';
    idBusy = true;
    idStatus = 'Shazam listening...';
    invalidateStaticCard();
    window.Repaint();

    const pyExe = utils.FileTest('C:\\Windows\\pyw.exe', 'e') ? '"C:\\Windows\\pyw.exe"' : 'py';
    const cmd = pyExe + ' "' + shazam_script + '" --url "' + cleanUrl + '" --out "' + runResultFile + '" --duration 10 --token ' + myId;
    try {
        const sh = new ActiveXObject('WScript.Shell');
        sh.Run(cmd, 0, false);
    } catch (e) {
        idBusy = false;
        idStatus = 'Python unavailable';
        cancelPendingYouTube();
        invalidateStaticCard();
        window.Repaint();
        return false;
    }

    function cleanupRunResult() {
        try {
            const fso = new ActiveXObject('Scripting.FileSystemObject');
            if (fso.FileExists(runResultFile)) fso.DeleteFile(runResultFile, true);
        } catch (e) {}
    }

    let ticks = 0;
    idPollTimer = setInterval(() => {
        ticks++;
        if (token !== reqToken || myId !== shazamReqId) {
            if (idPollTimer) { clearInterval(idPollTimer); idPollTimer = null; }
            cleanupRunResult();
            return;
        }
        if (utils.FileTest(runResultFile, 'e')) {
            try {
                const raw = String(utils.ReadTextFile(runResultFile) || '').replace(/^\uFEFF/, '').trim();
                const data = raw ? JSON.parse(raw) : null;
                if (data && String(data.token || '') === String(myId)) {
                    clearInterval(idPollTimer);
                    idPollTimer = null;
                    cleanupRunResult();
                    idBusy = false;
                    if (data.status === 'ok' && (data.artist || data.title)) {
                        applyIdentifiedTrack({
                            artist: data.artist,
                            title: data.title,
                            album: data.album,
                            coverUrl: data.coverUrl,
                            spotifyUrl: data.spotifyUrl,
                            source: 'shazam',
                            nextRefreshSec: 65,
                        }, token);
                        return;
                    }
                    if (data.status === 'nomatch') {
                        idStatus = 'No Shazam match';
                        cancelPendingYouTube();
                        invalidateStaticCard();
                        window.Repaint();
                        if (autoIdEnabled) scheduleAutoId(65000, token);
                        return;
                    }
                    const isNet = data.code === 'network_timeout' || data.code === 'network_error';
                    const quickRetry = isNet && autoIdEnabled && netRetryToken !== token;
                    if (isNet) idStatus = String(data.message || 'Network error') + (quickRetry ? ', retrying' : '');
                    else if (data.code === 'shazam_error') idStatus = 'Shazam service error';
                    else idStatus = String(data.message || 'Shazam failed').slice(0, 38);
                    cancelPendingYouTube();
                    invalidateStaticCard();
                    window.Repaint();
                    if (quickRetry) {
                        netRetryToken = token;
                        scheduleAutoId(20000, token);
                    } else if (autoIdEnabled && data.code !== 'missing_shazamio' && data.code !== 'invalid_url') {
                        scheduleAutoId(90000, token);
                    }
                    return;
                }
            } catch (e) {}
        }
        if (ticks >= 20) {
            clearInterval(idPollTimer);
            idPollTimer = null;
            idBusy = false;
            idStatus = 'ID timed out';
            cancelPendingYouTube();
            invalidateStaticCard();
            window.Repaint();
            if (autoIdEnabled) scheduleAutoId(75000, token);
        }
    }, 1200);
    return true;
}

function identifyNowPlaying(manual) {
    if (!fb.IsPlaying || fb.IsPaused) return false;
    const streamUrl = getActiveStreamUrl();
    if (!streamUrl) {
        if (manual) {
            idStatus = 'No live HTTP stream';
            invalidateStaticCard();
            window.Repaint();
        }
        return false;
    }
    if (idBusy && !manual) return false;

    const token = reqToken;
    const adapter = resolveLiveMetaAdapter(streamUrl);
    // For Radio France / FIP: always try instant live JSON first. For NTS: manual click after show-name runs Shazam for the exact track!
    const useStationApi = adapter && !(manual && adapter.provider === 'nts' && curIdSource === 'nts');
    if (useStationApi) {
        idBusy = true;
        idStatus = 'Checking live API...';
        invalidateStaticCard();
        window.Repaint();
        httpGetAsync(adapter.apiUrl, { 'User-Agent': 'FooTunerPro/2.1' }, (st, body) => {
            if (token !== reqToken) return;
            const parsed = (st >= 200 && st < 300) ? parseLiveMetaPayload(adapter, body) : null;
            if (parsed && !parsed.artist && parsed.title && parsed.album) {
                findArtistByAlbum(parsed.title, parsed.album, (artist) => {
                    applyIdentifiedTrack(Object.assign({}, parsed, { artist: artist || parsed.composer }), token);
                });
                return;
            }
            if (parsed && applyIdentifiedTrack(parsed, token)) return;
            idBusy = false;
            if (manual) {
                launchShazamIdentify(streamUrl, token);
            } else {
                launchShazamIdentify(streamUrl, token);
            }
        });
        return true;
    }

    return launchShazamIdentify(streamUrl, token);
}

function toggleAutoId() {
    autoIdEnabled = !autoIdEnabled;
    try { window.SetProperty('footuner.autoId', autoIdEnabled); } catch (e) {}
    if (!autoIdEnabled) {
        if (idDebounceTimer) { clearTimeout(idDebounceTimer); idDebounceTimer = null; }
        if (autoIdTimer) { clearTimeout(autoIdTimer); autoIdTimer = null; }
    } else if (fb.IsPlaying && !fb.IsPaused && isMissingTrackMeta(curTrackArtist, curTrackTitle, curStation ? curStation.name : '', getActiveStreamUrl())) {
        identifyNowPlaying(false);
    }
    invalidateStaticCard();
    window.Repaint();
    try { window.NotifyOthers('notify', autoIdEnabled ? 'Auto-ID enabled for metadata-free streams' : 'Auto-ID disabled'); } catch (e) {}
}

function refreshNowPlaying(force) {
    const np = fb.GetNowPlaying();
    if (!np || !fb.IsPlaying) {
        reqToken++;
        clearIdentifyTimers();
        curStation = null;
        curArtist = '';
        curTitle = '';
        curTrackArtist = '';
        curTrackTitle = '';
        curTags = [];
        curRating = 0;
        curCodec = '';
        curBitrate = '';
        curSampleRate = '';
        curChannels = '';
        coverImg = null;
        logoImg = null;
        invalidateScaledArt();
        accentCol = THEME.accent;
        const wasIdActive = !!curIdSource;
        lyricsStatus = '';
        publishLyrics('idle');
        idStatus = '';
        curIdSource = '';
        curAlbum = '';
        curCoverPath = '';
        curLfmStats = '';
        curLoved = false;
        curWatchMatch = '';
        trackSeenAtMs = 0;
        trackSeenLabel = '';
        lastTrackKey = '';
        lastStationUrl = '';
        if (wasIdActive) publishSmtcState('stopped');
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    const nextStation = findStation(np);
    let rawA = evalTF('[%artist%]').trim();
    let rawT = evalTF('[%title%]').trim();
    if (!rawA && rawT) {
        const split = splitIcyArtistTitle(rawA, rawT, nextStation ? nextStation.name : '');
        rawA = split.artist;
        rawT = split.title;
    }
    if (curReverse && rawA && rawT) {
        const tmp = rawA; rawA = rawT; rawT = tmp;
    }

    const stKey = nextStation ? String(nextStation.url || nextStation.name || '') : String(np.Path || '');
    const newTrackKey = stKey + ('|' + rawA + '|' + rawT + '|' + curReverse).toLowerCase();
    const nextCodec = (evalTF('[%codec%]') || (nextStation && nextStation.format) || '').toUpperCase();
    let nextBitrate = evalTF('[%bitrate%]') || (nextStation && nextStation.bitrate) || '';
    const nextSampleRate = formatSampleRate(evalTF('[%samplerate%]'));
    const rawCh = evalTF('[%channels%]').trim();
    const nextChannels = rawCh ? (rawCh === '2' ? 'Stereo' : (rawCh === '1' ? 'Mono' : rawCh)) : '';
    const nextRating = parseInt(evalTF('[%rating%]', np) || '0', 10) || 0;

    if (!force && newTrackKey === lastTrackKey) {
        nextBitrate = steadyBitrate(curBitrate, nextBitrate);
        if (nextCodec !== curCodec || nextBitrate !== curBitrate || nextSampleRate !== curSampleRate || nextChannels !== curChannels || nextRating !== curRating) {
            curCodec = nextCodec;
            curBitrate = nextBitrate;
            curSampleRate = nextSampleRate;
            curChannels = nextChannels;
            curRating = nextRating;
            invalidateStaticCard();
            window.Repaint();
        }
        return;
    }

    lastTrackKey = newTrackKey;
    curStation = nextStation;
    liveRadioTrack = !!nextStation && !(Number(fb.PlaybackLength) > 0);
    const stationChanged = (stKey !== lastStationUrl);
    lastStationUrl = stKey;

    curArtist = rawA || (curStation ? curStation.genre : '');
    curTitle = (rawT && !(curStation && isFileNameTitle(rawT, np.Path))) ? rawT : (curStation ? curStation.name : 'Live Stream');
    curTrackArtist = rawA;
    curTrackTitle = rawT;
    curCodec = nextCodec;
    curBitrate = nextBitrate;
    curSampleRate = nextSampleRate;
    curChannels = nextChannels;
    curRating = nextRating;
    curTags = curStation && curStation.genre ? curStation.genre.split(/[,/]+/).map((s) => s.trim()).filter(Boolean).slice(0, 3) : [];
    const hadIdSource = !!curIdSource;
    lyricsStatus = '';
    idStatus = '';
    curIdSource = '';
    curAlbum = '';
    curCoverPath = '';
    curLfmStats = '';
    curLoved = false;
    curWatchMatch = '';
    trackSeenAtMs = 0;
    trackSeenLabel = '';
    clearIdentifyTimers();
    if (hadIdSource) publishSmtcState('stopped');

    reqToken++;
    const token = reqToken;

    if (stationChanged || force) {
        logoImg = null;
        logoScaled = null;
        logoBadgeScaled = null;
        if (curStation && curStation.logo) {
            const cached = typeof stationLogoCache !== 'undefined' ? stationLogoCache.get(curStation.logo) : undefined;
            if (cached !== undefined) {
                logoImg = cached;
            } else if (utils.FileTest(curStation.logo, 'e')) {
                try { logoImg = gdi.Image(curStation.logo); } catch (e) {}
                if (typeof stationLogoCache !== 'undefined') {
                    if (stationLogoCache.size >= 16) {
                        const oldest = stationLogoCache.keys().next().value;
                        stationLogoCache.delete(oldest);
                    }
                    stationLogoCache.set(curStation.logo, logoImg);
                }
            }
        }
    }
    coverImg = null;
    coverScaled = null;
    accentCol = THEME.accent;
    invalidateStaticCard();
    window.Repaint();

    const coverTag = evalTF('[$info(cover_url)]', np).trim();
    if (coverTag && /^https?:\/\//i.test(coverTag)) {
        downloadImageAsync(coverTag, nextCoverDest('tag'), token);
    }

    const stationName = curStation ? curStation.name : '';
    if (rawA && rawT && rawA.toLowerCase() !== rawT.toLowerCase() && !isMissingTrackMeta(rawA, rawT, stationName, getActiveStreamUrl())) {
        markTrackSeen();
        evaluateWatchMatch(rawA, rawT);
        fetchLastFmMeta(rawA, rawT, token);
        cacheCleanRadioLyrics(rawA, rawT, token);
        return;
    }
    publishLyrics('idle');
    if (autoIdEnabled && !fb.IsPaused && isMissingTrackMeta(rawA, rawT, stationName, getActiveStreamUrl())) {
        // Settle 2.5s before identifying so rapid station zapping never wastes lookups
        idDebounceTimer = setTimeout(() => {
            idDebounceTimer = null;
            if (token !== reqToken || !fb.IsPlaying || fb.IsPaused || !autoIdEnabled) return;
            identifyNowPlaying(false);
        }, 2500);
    }
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    dialRect = tuneArea = retryRect = null;
    invalidateStaticCard();
}

// Classic EM34 / EM84 glowing green Magic Eye tube tuning indicator (pure static state, zero timers)
function drawMagicEye(gr, cx, cy, sz, isLive, isBusy) {
    if (sz < 10) return;
    const x = Math.round(cx - sz / 2);
    const y = Math.round(cy - sz / 2);
    gr.SetSmoothingMode(4);
    gr.FillEllipse(x, y, sz, sz, THEME.surface2);
    const glowCol = isBusy ? THEME.amber : (isLive ? THEME.accent : THEME.borderSoft);
    const innerPad = Math.max(2, Math.round(sz * 0.14));
    gr.FillEllipse(x + innerPad, y + innerPad, sz - innerPad * 2, sz - innerPad * 2, glowCol);
    const slitW = isLive ? Math.max(2, Math.round(sz * 0.14)) : Math.max(4, Math.round(sz * 0.36));
    gr.SetSmoothingMode(0);
    gr.FillSolidRect(Math.round(cx - slitW / 2), y + innerPad, slitW, sz - innerPad * 2, THEME.canvas);
    const capSz = Math.max(4, Math.round(sz * 0.34));
    gr.SetSmoothingMode(4);
    gr.FillEllipse(Math.round(cx - capSz / 2), Math.round(cy - capSz / 2), capSz, capSz, THEME.surface1);
    gr.SetSmoothingMode(0);
}

// Draw interactive vintage backlit FM Receiver Frequency Dial Scale (88..108 MHz + Magic Eye + clickable tuning)
function drawFmTunerDial(gr, x, y, w, h, isLive, hover) {
    if (w < 120 || h < 22) {
        dialRect = null;
        return;
    }
    dialRect = { x: x, y: y, w: w, h: h };
    if (!dialStations.length) refreshDialStations();
    gr.SetSmoothingMode(0);
    gr.FillSolidRect(x, y, w, h, THEME.canvas);
    gr.DrawRect(x, y, w - 1, h - 1, 1, hover ? THEME.amber : THEME.border);
    gr.FillSolidRect(x + 1, y + 1, w - 2, 1, RGBA(0, 0, 0, 120));

    const showEye = w >= 220;
    const eyeSz = showEye ? Math.max(14, Math.min(h - 6, scalePx(20))) : 0;
    if (showEye) {
        drawMagicEye(gr, x + 8 + Math.floor(eyeSz / 2), y + Math.floor(h / 2), eyeSz, isLive, idBusy);
    }

    const freq = hover ? { label: hover.label, norm: hover.norm } : stationFrequency(curStation);
    const leftPad = showEye ? (eyeSz + 20) : 16;
    const rightReadoutW = w >= 380 ? 172 : (w >= 240 ? 96 : 0);
    const scaleX = x + leftPad;
    const scaleW = Math.max(40, w - leftPad - rightReadoutW - 18);
    dialScaleX = scaleX;
    dialScaleW = scaleW;
    const railY = y + h - 6;

    gr.FillSolidRect(scaleX, railY, scaleW, 1, THEME.border);
    for (let s = 0; s < dialMarkers.length; s++) {
        const sx = scaleX + Math.round(dialMarkers[s] * scaleW);
        gr.FillSolidRect(sx, railY + 1, 1, 3, THEME.borderSoft);
    }

    if (freq) {
        const nx = scaleX + Math.round(freq.norm * scaleW);
        const needleCol = hover ? THEME.amber : (isLive ? THEME.amber : THEME.textMuted);
        gr.FillSolidRect(nx - 1, y + 14, 3, Math.max(6, h - 16), needleCol);
        gr.FillSolidRect(nx, y + 2, 1, 12, withAlpha(needleCol, 130));
    }

    const ticks = 20;
    for (let i = 0; i <= ticks; i++) {
        const tx = scaleX + Math.round((i / ticks) * scaleW);
        const isMajor = (i % 4 === 0);
        const isMid = (i % 2 === 0);
        const tickH = isMajor ? 8 : (isMid ? 5 : 3);
        gr.FillSolidRect(tx, railY - tickH, 1, tickH, isMajor ? THEME.textSecondary : THEME.textMuted);
        if (isMajor && scaleW >= 140) {
            const label = String(88 + i);
            gr.GdiDrawText(label, fDial, THEME.textSecondary, tx - 14, y + 2, 28, 13, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }
    }

    if (rightReadoutW > 0) {
        const rx = x + w - rightReadoutW - 8;
        gr.FillSolidRect(rx - 5, y + 4, 1, h - 8, THEME.borderSoft);
        if (hover) {
            const count = dialGroups.get(hover.norm).length;
            const prefix = count > 1 ? hover.position + '/' + count + ' ' : '';
            const pTxt = prefix + (rightReadoutW >= 150 ? hover.label + ' \u00B7 ' : '') + hover.station.name;
            gr.GdiDrawText(pTxt, fDialBold, THEME.amber, rx, y, rightReadoutW, h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        } else if (isLive && freq) {
            const txt = rightReadoutW >= 150 ? (freq.label + ' MHz \u00B7 STEREO') : (freq.label + ' FM');
            gr.GdiDrawText(txt, fDialBold, THEME.accent, rx, y, rightReadoutW, h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        } else {
            const txt = freq ? (freq.label + ' MHz') : 'FM STANDBY';
            gr.GdiDrawText(txt, fDialBold, THEME.textSecondary, rx, y, rightReadoutW, h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        }
    }
}

function drawStars(gr, count) {
    for (const r of starRects) {
        const filled = r.idx <= count;
        gr.GdiDrawText(filled ? '\u2605' : '\u2606', fStar, filled ? THEME.amber : THEME.textMuted, r.x, r.y, r.w, r.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
}

function drawActionButton(gr, btn, isHot) {
    const bg = btn.active ? THEME.surfaceActive : (isHot ? THEME.surface3 : THEME.surface2);
    const bd = btn.active ? btn.activeCol : (isHot ? THEME.textSecondary : THEME.border);
    const fg = btn.active || isHot ? THEME.textPrimary : THEME.textSecondary;
    drawBevelButton(gr, btn.x, btn.y, btn.w, btn.h, bg, bd, btn.active, btn.active ? btn.activeCol : null);
    gr.GdiDrawText(btn.label, fBtn, fg, btn.x, btn.y, btn.w, btn.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
}

function drawStaticHero(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.canvas);
    if (ww < 120 || wh < 60) return;

    const pad = scalePx(8);
    const cardX = pad, cardY = pad - 2;
    const cardW = ww - pad * 2, cardH = wh - pad * 2 + 2;
    if (cardW <= 4 || cardH <= 4) return;

    // 1. Machined dark receiver faceplate chassis (crisp 1px bevel, zero soft web-card bloat)
    gr.SetSmoothingMode(0);
    gr.FillSolidRect(cardX, cardY, cardW, cardH, THEME.surface1);
    gr.FillSolidRect(cardX + 1, cardY + 1, cardW - 2, 1, RGBA(255, 255, 255, 18));
    gr.DrawRect(cardX, cardY, cardW - 1, cardH - 1, 1, THEME.border);

    // 2. Recessed album / station sleeve bay on left (responsive width cap + aspect-ratio safe 1:1 blit)
    const showArt = cardW >= scalePx(260) && cardH >= scalePx(64);
    const maxArtByW = cardW < scalePx(560) ? Math.floor(cardW * 0.28) : scalePx(162);
    const artSize = Math.max(scalePx(40), Math.min(cardH - scalePx(16), scalePx(162), maxArtByW));
    const artX = cardX + scalePx(12);
    const artY = cardY + Math.floor((cardH - artSize) / 2);
    artRect = { x: artX, y: artY, w: artSize, h: artSize };
    if (showArt) {
        const activeRaw = coverImg || logoImg;
        const innerArt = Math.max(8, artSize - 6);
        ensureScaledArt(innerArt);
        const activeEntry = coverScaled || logoScaled || activeRaw;

        gr.FillSolidRect(artX, artY, artSize, artSize, THEME.canvas);
        gr.DrawRect(artX, artY, artSize - 1, artSize - 1, 1, activeRaw ? THEME.border : THEME.borderSoft);
        if (activeEntry) {
            drawBitmapFit(gr, activeEntry, artX + 3, artY + 3, innerArt, innerArt);
        } else if (!curStation) {
            const standbyLogo = getCachedLogo(standbyLogoCache, STANDBY_LOGO_PATH, innerArt, innerArt);
            if (standbyLogo) {
                drawBitmapFit(gr, standbyLogo, artX + 3, artY + 3, innerArt, innerArt);
            } else {
                gr.GdiDrawText('FM', fInitial, THEME.textMuted, artX, artY, artSize, artSize, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
            }
        } else {
            const initTxt = initialsFromName(curStation ? curStation.name : 'FM');
            gr.GdiDrawText(initTxt, fInitial, THEME.textMuted, artX, artY, artSize, artSize, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        }

        if (coverImg && logoImg && artSize >= scalePx(100)) {
            const bSz = scalePx(36);
            const bx = artX + artSize - bSz - 5;
            const by = artY + artSize - bSz - 5;
            gr.FillSolidRect(bx - 1, by - 1, bSz + 2, bSz + 2, THEME.canvas);
            gr.DrawRect(bx - 1, by - 1, bSz + 1, bSz + 1, 1, THEME.border);
            drawBitmapFit(gr, logoBadgeScaled || logoImg, bx + 1, by + 1, bSz - 2, bSz - 2);
        }
    }

    // 3. Right receiver bay: FM Tuning Dial strip + high-contrast broadcast typography + tactile controls
    const infoX = showArt ? artX + artSize + scalePx(16) : cardX + scalePx(8);
    const infoW = Math.max(1, cardX + cardW - scalePx(14) - infoX);
    const isLive = fb.IsPlaying && !fb.IsPaused;
    let cy = cardY + scalePx(10);

    dialRect = null;
    const roomy = cardH >= scalePx(175);
    const dialH = roomy ? scalePx(30) : scalePx(26);
    if (cardH >= scalePx(110) && infoW >= scalePx(140)) {
        drawFmTunerDial(gr, infoX, cy, infoW, dialH, isLive, null);
        cy += dialH + (roomy ? scalePx(10) : scalePx(7));
    }

    const rowH = scalePx(24);
    const rowY = Math.max(cy + scalePx(24), cardY + cardH - scalePx(30));

    // Track Title (20px bold #f8fafc, 32px descender-safe line height)
    const titleStr = curTitle || (fb.IsPlaying ? (curStation ? curStation.name : 'Live Broadcast') : 'TUNER STANDBY');
    const titleH = Math.min(scalePx(32), Math.max(1, rowY - cy));
    tuneArea = { x: infoX, y: cy, w: infoW, h: titleH };
    gr.GdiDrawText(titleStr, fTitle, THEME.textPrimary, infoX, cy, infoW, titleH, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    cy += (roomy ? scalePx(32) : scalePx(27));

    // Artist Subtitle (14.5px crisp #cbd5e1)
    if (cy + scalePx(20) <= rowY - 2) {
        // No artist from the stream: a station from the recommended pack shows its one-line bio instead
        const stationBio = (fb.IsPlaying && !curArtist && curStation && curStation.bio) ? String(curStation.bio) : '';
        const artistStr = curArtist || stationBio || (fb.IsPlaying ? '' : 'Select a station, preset, or RadioBrowser to tune in');
        gr.GdiDrawText(artistStr, stationBio ? fMeta : fArtist, stationBio ? THEME.textMuted : THEME.textSecondary, infoX, cy, infoW, scalePx(23), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        cy += (roomy ? scalePx(25) : scalePx(21));
    }

    // High-Visibility Color-Coded Broadcast Telemetry Line (Station | Genre | Audio Spec)
    if (cy + scalePx(18) <= rowY - 2) {
        let mx = infoX;
        const maxRight = infoX + infoW;
        const stationLabel = (curStation && curStation.name) ? curStation.name : '';
        const genreLabel = curTags.length ? curTags.slice(0, 2).join(' / ') : '';
        const specParts = [];
        if (curCodec) specParts.push(curCodec);
        if (curBitrate) specParts.push(curBitrate + ' kbps');
        if (curSampleRate) specParts.push(curSampleRate);
        if (curChannels) specParts.push(curChannels);
        const specLabel = specParts.join(' \u00B7 ');

        const segs = [];
        if (stationLabel) segs.push({ text: stationLabel, col: THEME.amber, font: fMetaBold });
        if (genreLabel) segs.push({ text: genreLabel, col: THEME.textSecondary, font: fMeta });
        if (specLabel) segs.push({ text: specLabel, col: THEME.info, font: fMetaBold });
        if (curLfmStats) segs.push({ text: curLfmStats, col: THEME.textSecondary, font: fMeta });
        if (trackSeenLabel && fb.IsPlaying) {
            const isStale = trackSeenAtMs > 0 && (Date.now() - trackSeenAtMs) > STALE_TRACK_MS;
            segs.push({ text: isStale ? ('Seen ' + trackSeenLabel + ' \u00B7 STALE') : ('Seen ' + trackSeenLabel), col: isStale ? THEME.amber : THEME.textMuted, font: isStale ? fMetaBold : fMeta });
        }

        for (let i = 0; i < segs.length; i++) {
            if (mx >= maxRight - 24) break;
            if (i > 0) {
                const sepW = scalePx(18);
                if (mx + sepW >= maxRight - 16) break;
                gr.GdiDrawText('\u00B7', fMeta, THEME.textMuted, mx, cy, sepW, scalePx(18), DT_CENTER | DT_VCENTER | DT_SINGLELINE);
                mx += sepW;
            }
            const seg = segs[i];
            const needW = Math.ceil(gr.CalcTextWidth(seg.text, seg.font)) + 4;
            const drawW = Math.min(needW, maxRight - mx);
            gr.GdiDrawText(seg.text, seg.font, seg.col, mx, cy, drawW, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            mx += drawW;
        }
    }

    // Station bio under the telemetry line, when the card has room and the artist line is not already showing it
    const bioY = cy + scalePx(22);
    if (curArtist && curStation && curStation.bio && bioY + scalePx(18) <= rowY - 2) {
        gr.GdiDrawText(String(curStation.bio), fMeta, THEME.textMuted, infoX, bioY, infoW, scalePx(18), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    // Bottom tactile row: 5-star Rating + SWAP + COPY + YT + ID + AUTO + Last.fm Love (responsive across 100%-150% DPI)
    starRects = [];
    actionRects = [];
    lyricsRect = null;
    if (rowY + rowH <= cardY + cardH - 2) {
        const tightRow = infoW < scalePx(560);
        const veryTight = infoW < scalePx(280);
        const starW = veryTight ? scalePx(17) : (tightRow ? scalePx(18) : scalePx(22));
        let sx = infoX;
        for (let s = 1; s <= 5 && infoW >= scalePx(370); s++) {
            starRects.push({ idx: s, x: sx, y: rowY, w: starW, h: rowH });
            sx += starW;
        }
        drawStars(gr, curRating);

        if (starRects.length) sx += tightRow ? scalePx(6) : scalePx(10);
        const buttons = [
            { id: 'swap', label: tightRow ? 'SWAP' : (curReverse ? 'A/T SWAPPED' : 'SWAP A/T'), active: !!curReverse, activeCol: THEME.amber },
            { id: 'copy', label: 'COPY', active: false, activeCol: THEME.accent },
            { id: 'youtube', label: tightRow ? 'YT' : 'YT SEARCH', active: false, activeCol: THEME.danger },
        ];
        buttons.push({ id: 'spotify', label: 'SPOTIFY', active: false, activeCol: THEME.accent });
        buttons.push(
            { id: 'identify', label: idBusy ? 'ID...' : (tightRow ? 'ID' : 'ID SONG'), active: !!idBusy, activeCol: THEME.accent },
            { id: 'autoid', label: tightRow ? 'AUTO' : (autoIdEnabled ? 'AUTO:ON' : 'AUTO:OFF'), active: !!autoIdEnabled, activeCol: THEME.amber },
            { id: 'love', label: (!tightRow && curLoved) ? '\u2665 LOVED' : '\u2665', active: !!curLoved, activeCol: THEME.danger }
        );
        const btnPad = tightRow ? scalePx(10) : scalePx(14);
        const btnGap = tightRow ? scalePx(4) : scalePx(7);
        const widthOf = btn => Math.ceil(gr.CalcTextWidth(btn.label, fBtn)) + btnPad;
        const available = infoX + infoW - sx;
        if (buttons.reduce((w, btn) => w + widthOf(btn) + btnGap, -btnGap) > available) {
            const more = { id: 'more', label: '...', active: false, activeCol: THEME.accent };
            const spotify = buttons[3];
            if (widthOf(spotify) + btnGap + widthOf(more) > available) spotify.label = 'SP';
            let space = available - widthOf(more) - widthOf(spotify) - btnGap;
            const keep = new Set(['spotify']);
            for (const i of [2, 1, 0, 4, 5, 6]) {
                const needed = widthOf(buttons[i]) + btnGap;
                if (space >= needed) { keep.add(buttons[i].id); space -= needed; }
            }
            buttons.splice(0, buttons.length, ...buttons.filter(btn => keep.has(btn.id)), more);
        }
        for (let b = 0; b < buttons.length; b++) {
            const btn = buttons[b];
            const bw = Math.ceil(gr.CalcTextWidth(btn.label, fBtn)) + btnPad;
            if (sx + bw > infoX + infoW) break;
            const rect = { ...btn, x: sx, y: rowY, w: bw, h: rowH };
            actionRects.push(rect);
            drawActionButton(gr, rect, false);
            sx += bw + btnGap;
        }

        const watchTag = curWatchMatch ? '\u2605 WATCH' : '';
        const lyricsNote = lyricsStatus ? (lyricsStatus + ' \u2197') : '';
        const noteParts = [watchTag, idStatus, lyricsNote ? (idStatus || watchTag ? lyricsNote : ('\u266B ' + lyricsNote)) : ''].filter(Boolean);
        const rightNote = noteParts.join(' \u00B7 ');
        if (rightNote && sx + scalePx(60) < infoX + infoW) {
            const noteCol = (curWatchMatch || idBusy) ? THEME.amber : THEME.accent;
            gr.GdiDrawText(rightNote, fMetaBold, noteCol, sx + 4, rowY, infoX + infoW - sx - 4, rowH, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            if (lyricsNote) {
                const noteW = Math.min(infoX + infoW - sx - 4, Math.ceil(gr.CalcTextWidth(rightNote, fMetaBold)));
                lyricsRect = { x: sx + 4, y: rowY, w: noteW, h: rowH };
            }
        }
    }
}

function on_paint(gr) {
    if (ww < 120 || wh < 60) {
        gr.FillSolidRect(0, 0, ww, wh, THEME.canvas);
        return;
    }
    const isLiveNow = !!(fb.IsPlaying && !fb.IsPaused);
    if (staticCardIsLive !== isLiveNow) {
        staticCardIsLive = isLiveNow;
        invalidateStaticCard();
    }
    cardCache.paint(gr, ww, wh);
    // Draw the interactive parts independently of the cached faceplate.
    if (hotStar > 0 && starRects.length) {
        const first = starRects[0], last = starRects[starRects.length - 1];
        gr.FillSolidRect(first.x, first.y, last.x + last.w - first.x, first.h, THEME.surface1);
        drawStars(gr, hotStar);
    }
    const hotAction = hotBtn && actionRects.find((r) => r.id === hotBtn);
    if (hotAction) drawActionButton(gr, hotAction, true);
    drawTuneStatus(gr);
    if (dialRect && dialHoverEntry) drawFmTunerDial(gr, dialRect.x, dialRect.y, dialRect.w, dialRect.h, isLiveNow, dialHoverEntry);
}

function on_http_request_done(taskId, success, responseText, status) {
    if (FT_PRO.handlePlaylistHttpDone(taskId, success, responseText, status)) return;
    const st = success ? (status || 200) : (status || 0);
    const body = String(responseText || '');
    if (activeSyncHttpCb) {
        const fn = activeSyncHttpCb;
        activeSyncHttpCb = null;
        try { fn(st, body); } catch (e) {}
        return;
    }
    const cb = pendingHttp.get(taskId);
    if (!cb) return;
    pendingHttp.delete(taskId);
    try { cb(st, body); } catch (e) {}
}

function on_download_file_done(filePath, success) {
    const key = String(filePath || '').toLowerCase();
    const info = pendingDownloads.get(key);
    if (!info) return;
    pendingDownloads.delete(key);
    if (!success || info.token !== reqToken) return;
    if (curIdSource && info.destPath) {
        curCoverPath = info.destPath;
        publishSmtcState(fb.IsPaused ? 'paused' : 'playing');
    }
    loadCoverFromDiskAsync(info.destPath, info.token);
}

function on_load_image_done(cookie, image) {
    if (activeSyncImageInfo) {
        const fn = activeSyncImageInfo;
        activeSyncImageInfo = null;
        try { fn(image); } catch (e) {}
        return;
    }
    const info = pendingImageLoads.get(cookie);
    if (!info) return;
    pendingImageLoads.delete(cookie);
    if (info.kind === 'cover') applyLoadedCover(image, info.token);
}

function starAt(x, y) {
    for (let i = 0; i < starRects.length; i++) {
        const r = starRects[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.idx;
    }
    return 0;
}

function lyricsAt(x, y) {
    const r = lyricsRect;
    return !!(r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

// Opens the saved .txt in the default text editor (the lyrics panel may not have loaded it)
function openSavedLyrics() {
    if (!lyricsStatus || !lyricsPath) return false;
    try {
        const res = utils.Run(lyricsPath);
        return !!(res && res.OK !== false);
    } catch (e) {
        return false;
    }
}

function actionAt(x, y) {
    for (let i = 0; i < actionRects.length; i++) {
        const r = actionRects[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id;
    }
    return '';
}

// True when the stream or an ID gave a real song, not the station name, a file name or nothing
function hasSongInfo() {
    return !isMissingTrackMeta(curTrackArtist, curTrackTitle, curStation ? curStation.name : '', getActiveStreamUrl());
}

function copyNowPlaying() {
    // Only real song metadata: never the station name or "Live Stream"
    if (!hasSongInfo()) {
        window.NotifyOthers('notify', 'No song info yet: press ID SONG');
        return false;
    }
    const a = curTrackArtist;
    const t = curTrackTitle;
    const label = (a && t && a.toLowerCase() !== t.toLowerCase()) ? (a + ' - ' + t) : (t || a || '');
    if (!label) return false;
    try {
        utils.SetClipboardText(label);
        window.NotifyOthers('notify', 'Copied: ' + label);
        return true;
    } catch (e) {
        return false;
    }
}

function openYouTubeForSong() {
    const url = youtubeSearchUrl(curTrackArtist, curTrackTitle);
    if (!url) return false;
    const ok = openUrlExternal(url);
    if (ok) window.NotifyOthers('notify', 'Opening YouTube lookup...');
    return ok;
}

function lookupNowPlayingYouTube() {
    if (hasSongInfo()) return openYouTubeForSong();
    // No song yet: identify it first, then open YouTube (never search the station name)
    pendingYtToken = reqToken;
    if (!identifyNowPlaying(true)) {
        if (pendingYtToken) {
            pendingYtToken = 0;
            window.NotifyOthers('notify', 'No song info yet');
        }
        return false;
    }
    if (pendingYtToken) window.NotifyOthers('notify', 'Identifying the song for YouTube...');
    return true;
}

function openSpotifyForSong() {
    const ok = openSpotifySearch(curTrackArtist, curTrackTitle);
    if (ok) window.NotifyOthers('notify', 'Opening Spotify search...');
    return ok;
}

function lookupNowPlayingSpotify() {
    if (hasSongInfo()) return openSpotifyForSong();
    // Same rule as YT SEARCH: identify first, never search the station name
    pendingSpotifyToken = reqToken;
    if (!identifyNowPlaying(true)) {
        if (pendingSpotifyToken) {
            pendingSpotifyToken = 0;
            window.NotifyOthers('notify', 'No song info yet');
        }
        return false;
    }
    if (pendingSpotifyToken) window.NotifyOthers('notify', 'Identifying the song for Spotify...');
    return true;
}

// An ID attempt ended without a song: drop any waiting YT SEARCH / SPOTIFY lookup
function cancelPendingYouTube() {
    const hadYt = !!pendingYtToken;
    const hadSp = !!pendingSpotifyToken;
    if (!hadYt && !hadSp) return;
    pendingYtToken = 0;
    pendingSpotifyToken = 0;
    window.NotifyOthers('notify', hadSp && !hadYt ? 'No song info yet, Spotify search skipped' : 'No song info yet, YouTube search skipped');
}

function on_mouse_move(x, y) {
    if (dialDragging || inDialRect(x, y)) {
        const nextEntry = nearestDialStationAtX(x);
        if (nextEntry !== dialHoverEntry || hotStar || hotBtn) {
            dialHoverEntry = nextEntry;
            hotStar = 0;
            hotBtn = '';
            window.SetCursor(IDC_HAND);
            window.Repaint();
        }
        return;
    }
    const hadDial = !!dialHoverEntry;
    dialHoverEntry = null;
    const nextStar = starAt(x, y);
    const nextBtn = inRetry(x, y) ? 'retry' : (nextStar ? '' : actionAt(x, y));
    const overArt = artRect.w > 0 && x >= artRect.x && x <= artRect.x + artRect.w && y >= artRect.y && y <= artRect.y + artRect.h;
    setHeroTooltip(overArt ? buildHeroLogoTooltip() : '');
    if (hadDial || nextStar !== hotStar || nextBtn !== hotBtn) {
        hotStar = nextStar;
        hotBtn = nextBtn;
        window.SetCursor((hotStar || hotBtn || lyricsAt(x, y)) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    setHeroTooltip('');
    downStar = 0;
    downBtn = '';
    const hadDial = !!(dialHoverEntry || dialDragging);
    dialHoverEntry = null;
    dialDragging = false;
    if (hadDial || hotStar || hotBtn) {
        hotStar = 0;
        hotBtn = '';
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    retryDown = null;
    if (inRetry(x, y)) { retryDown = tune; return; }
    if (inDialRect(x, y)) {
        dialDragging = true;
        dialHoverEntry = nearestDialStationAtX(x);
        window.Repaint();
        return;
    }
    downStar = starAt(x, y);
    downBtn = downStar ? '' : actionAt(x, y);
    downLyrics = lyricsAt(x, y);
}

function on_mouse_lbtn_up(x, y) {
    if (retryDown) {
        const retry = retryDown === tune && inRetry(x, y);
        retryDown = null;
        if (retry) retryTune();
        return;
    }
    if (dialDragging) {
        dialDragging = false;
        const pick = nearestDialStationAtX(x) || dialHoverEntry;
        dialHoverEntry = null;
        window.Repaint();
        if (pick && pick.station) {
            playStation(pick.station);
            try { window.NotifyOthers('notify', 'Tuned ' + pick.label + ' MHz: ' + pick.station.name); } catch (e) {}
        }
        return;
    }
    const wasStar = downStar;
    const wasBtn = downBtn;
    downStar = 0;
    downBtn = '';
    const curStar = starAt(x, y);
    if (curStar > 0 && curStar === wasStar) {
        const np = fb.GetNowPlaying();
        if (np) {
            const nextVal = (curStar === curRating) ? 0 : curStar;
            curRating = nextVal;
            try {
                fb.RunContextCommandWithMetadb('Playback Statistics/Rating/' + (nextVal ? String(nextVal) : '<not set>'), np);
            } catch (e) {}
            invalidateStaticCard();
            window.Repaint();
        }
        return;
    }
    const wasLyrics = downLyrics;
    downLyrics = false;
    if (wasLyrics && lyricsAt(x, y)) {
        openSavedLyrics();
        return;
    }
    const curBtn = actionAt(x, y);
    if (wasBtn && curBtn === wasBtn) {
        if (curBtn === 'more') on_mouse_rbtn_up(x, y);
        else if (curBtn === 'swap') {
            curReverse = curReverse ? 0 : 1;
            refreshNowPlaying(true);
        } else if (curBtn === 'copy') {
            copyNowPlaying();
        } else if (curBtn === 'youtube') {
            lookupNowPlayingYouTube();
        } else if (curBtn === 'spotify') {
            lookupNowPlayingSpotify();
        } else if (curBtn === 'identify') {
            identifyNowPlaying(true);
        } else if (curBtn === 'autoid') {
            toggleAutoId();
        } else if (curBtn === 'love') {
            loveCurrentTrack();
        }
    }
}

function on_mouse_rbtn_up(x, y) {
    if (inDialRect(x, y)) {
        const entry = nearestDialStationAtX(x);
        const group = entry && dialGroups.get(entry.norm);
        if (group && group.length > 1) {
            const choices = FT_MENU.create();
            group.forEach((item, i) => choices.AppendMenuItem(item === entry ? 8 : 0, i + 1, item.station.name));
            choices.show(x, y, entry.label + ' MHz', id => {
                if (group[id - 1]) playStation(group[id - 1].station);
            });
            return true;
        }
    }
    const m = FT_MENU.create();
    const lfmCfg = getLastFmConfig(false);
    const lfmConnected = !!(lfmCfg.apiKey && lfmCfg.secret && lfmCfg.sessionKey);
    m.AppendMenuItem(0, 6, 'Identify Playing Song (Live API / Shazam)');
    m.AppendMenuItem(autoIdEnabled ? 8 : 0, 7, 'Auto-Identify Missing Stream Metadata');
    m.AppendMenuItem(smtcEnabled ? 8 : 0, 11, 'Windows Media / Pano Scrobbler Bridge (SMTC)');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(curLoved ? 8 : 0, 8, curLoved ? 'Unlove Track on Last.fm' : 'Love Track on Last.fm (\u2665)');
    if (lfmConnected) {
        m.AppendMenuItem(0, 10, 'Disconnect Last.fm (' + (lfmCfg.username || 'Connected') + ')');
    } else {
        m.AppendMenuItem(0, 9, 'Connect Last.fm Account (Scrobble Identified Tracks)...');
    }
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 1, 'Refresh Cover Art & Lyrics');
    m.AppendMenuItem(lyricsStatus ? 0 : 1, 12, 'Open Saved Lyrics');
    const canWatch = !!(curTrackArtist && curTrackArtist.trim());
    m.AppendMenuItem(canWatch ? 0 : 1, 13, curWatchMatch ? ('Unwatch "' + curWatchMatch + '"') : (canWatch ? ('Watch Artist "' + curTrackArtist + '" (Alert)') : 'Watch Artist (No Track)'));
    m.AppendMenuItem(0, 4, 'Copy Artist - Title');
    m.AppendMenuItem(0, 5, 'Search Playing Track on YouTube');
    m.AppendMenuItem(0, 14, 'Search Playing Track on Spotify');
    m.AppendMenuItem(curReverse ? 8 : 0, 2, 'Swap Stream Artist / Title');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(autoReconnect ? 8 : 0, 15, 'Reconnect interrupted live radio');
    m.AppendMenuItem(0, 16, 'Audio and playback diagnostics...');
    m.AppendMenuItem(0, 3, 'Configure Tuner Faceplate...');
    m.show(x, y, '', (idx) => {
    if (idx === 16) { showPlaybackReport(); return; }
    if (idx === 15) {
            autoReconnect = !autoReconnect;
            window.SetProperty('ft_auto_reconnect', autoReconnect);
            if (!autoReconnect) { cancelReconnect(); endAttempt(); stopSilenceWatch(); }
            else watchForSilence();
        } else if (idx === 12) openSavedLyrics();
    else if (idx === 13 && curTrackArtist) {
        if (curWatchMatch) {
            removeWatchEntry(curWatchMatch);
            curWatchMatch = '';
            try { window.NotifyOthers('notify', 'Removed from Watchlist'); } catch (e) {}
        } else {
            addWatchEntry(curTrackArtist);
            curWatchMatch = curTrackArtist;
            try { window.NotifyOthers('notify', 'Watching artist: ' + curTrackArtist); } catch (e) {}
        }
        invalidateStaticCard();
        window.Repaint();
    }
    else if (idx === 1) refreshNowPlaying(true);
    else if (idx === 2) { curReverse = curReverse ? 0 : 1; refreshNowPlaying(true); }
    else if (idx === 4) copyNowPlaying();
    else if (idx === 5) lookupNowPlayingYouTube();
    else if (idx === 14) lookupNowPlayingSpotify();
    else if (idx === 6) identifyNowPlaying(true);
    else if (idx === 7) toggleAutoId();
    else if (idx === 8) loveCurrentTrack();
    else if (idx === 9) startLastFmAuth();
    else if (idx === 10) disconnectLastFm();
    else if (idx === 11) toggleSmtcBridge();
    else if (idx === 3) window.ShowConfigure();
    });
    return true;
}

let autoReconnect = window.GetProperty('ft_auto_reconnect', true);
let reconnectTimer = null, reconnectAttempts = 0, connectedAt = 0, reconnectKey = '', liveRadioTrack = false;
// True while an automatic retry is the tune in progress, so a failed retry can schedule the next one.
let reconnecting = false, reconnectStarting = false, reconnectStation = null;

// Session-only measurements. Do not retain URLs, titles or station identifiers.
const playbackStats = { starts: 0, stalls: 0, delays: [] };
let measuringStart = null;
function playbackReport() {
    const values = playbackStats.delays.slice().sort((a,b) => a - b);
    const percentile = p => values.length ? values[Math.ceil(values.length * p) - 1] + ' ms' : 'pending';
    const fmt = [curCodec, curBitrate && curBitrate + ' kbps', curSampleRate, curChannels].filter(Boolean).join(' / ');
    return [
        'Current format: ' + (fmt || 'unknown'),
        'Playback: ' + (fb.IsPaused ? 'paused' : tune ? tune.state : fb.IsPlaying ? 'playing' : 'idle'),
        'Reconnect: ' + (autoReconnect && !(curStation && curStation.disableReconnect) ? 'on' : 'off'),
        'Tune attempts: ' + playbackStats.starts + '    Stalls: ' + playbackStats.stalls,
        'Request to first advancing playback callback (' + values.length + ' samples, includes buffering)',
        'Median: ' + percentile(0.5) + '    95th percentile: ' + percentile(0.95),
        'Format may include directory metadata. Timings reset on panel reload.'
    ].join('\n');
}
function showPlaybackReport() {
    try { fb.ShowPopupMessage(playbackReport(), 'FooTuner | Playback diagnostics'); }
    catch (e) { window.NotifyOthers('notify', playbackReport()); }
}

function cancelReconnect() {
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    reconnectTimer = null;
}

// Only retry a live catalog stream at EOF. Respect user stops and playlist changes.
function scheduleReconnect(station) {
    if (!station && reconnecting) station = reconnectStation; // a failed retry leaves no station in the panel
    if (!autoReconnect || !station || station.disableReconnect || !/^https?:\/\//i.test(station.url) || (tune && !reconnecting) || reconnectTimer !== null) return;
    if (!reconnecting && (station.url !== reconnectKey || Date.now() - connectedAt > 60000)) reconnectAttempts = 0;
    reconnectKey = station.url;
    reconnectStation = station;
    if (reconnectAttempts >= 3) { reconnecting = false; return; }
    const delay = 2000 * (1 << reconnectAttempts++);
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!autoReconnect || station.disableReconnect || (tune && !reconnecting) || fb.IsPlaying || fb.IsPaused) return;
        reconnectStarting = true;
        try { playStation(station, true); } finally { reconnectStarting = false; }
    }, delay);
}

// A stream can go silent without ending. foobar2000 then still says it is playing, but its playback time stands still.
const STALL_MS = 15000;
let stallTimer = null, lastProgress = -1;
function stopSilenceWatch() {
    if (stallTimer !== null) clearTimeout(stallTimer);
    stallTimer = null;
}

function watchForSilence() {
    stopSilenceWatch();
    if (autoReconnect && !(curStation && curStation.disableReconnect) && liveRadioTrack && fb.IsPlaying && !fb.IsPaused) stallTimer = setTimeout(onSilence, STALL_MS);
}

function onSilence() {
    stallTimer = null;
    const station = curStation;
    if (!autoReconnect || !station || station.disableReconnect || !fb.IsPlaying || fb.IsPaused || tune || reconnectTimer !== null) return;
    playbackStats.stalls++;
    if (pendingStation && attempt) { startFailed(station); return; } // never had sound: go on with the next try
    if (station.url !== reconnectKey || Date.now() - connectedAt > 60000) reconnectAttempts = 0;
    reconnectKey = station.url;
    if (reconnectAttempts >= 3) { showTuneFailed(station); return; }
    reconnectAttempts++;
    reconnectStarting = true;
    try { playStation(station, true); } finally { reconnectStarting = false; }
}

let tune = null, tuneTimer = null, tuneTick = null, retryRect = null, retryDown = null;

// A start that gets stuck or fails is tried again, then from a backup address (see FT_PRO.pickBackupUrl).
// attempt: { station, step: index into TRY_MS, backup: undefined while looking, '' if none, waiting: lookup is all that is left }
const TRY_MS = [5000, 8000, 15000];
const TRY_LABELS = ['Connecting', 'Trying again', 'Trying backup'];
let attempt = null, tryStarting = false;

function endAttempt() {
    if (attempt && attempt.cancel) attempt.cancel();
    attempt = null;
}

function nextTry() {
    const a = attempt;
    if (!a || a.step >= 2 || (a.step === 1 && !a.backup)) return false;
    a.step++;
    a.waiting = false;
    if (a.step === 1) {
        a.cancel = FT_PRO.findBackupUrl(a.station, (url) => {
            if (attempt !== a) return;
            a.cancel = null;
            a.backup = url;
            if (!a.waiting) return;
            a.waiting = false;
            if (!nextTry() && tune && !tune.retry) showTuneFailed(a.station);
        });
    }
    tryStarting = true;
    try { playStation(a.station, true, a.step === 2 ? a.backup : ''); } finally { tryStarting = false; }
    return true;
}

// The connection ended without any sound.
function startFailed(station) {
    const a = attempt;
    if (!a || a.step === 2 || a.backup === '') { showTuneFailed(station); return; }
    clearTuneStatus();
    a.waiting = a.step === 1 && a.backup === undefined;
    tune = { id: '', name: station.name || 'Radio', key: '', station, state: TRY_LABELS[a.waiting ? 1 : a.step + 1], retry: false, started: true };
    if (!a.waiting) tuneTimer = setTimeout(nextTry, 100); // let foobar2000 finish stopping first
}

// foobar2000 reports a new track before the stream is connected. If the connection then fails it plays the next
// playlist item, which is another station. So until sound has really played, hold "stop after current" and
// remember the station, to show the failure with RETRY instead.
let pendingStation = null, pendingRetry = false, heldStop = false;

function holdPlaylist(on) {
    try {
        if (on) {
            if (heldStop || fb.StopAfterCurrent) return;
            fb.StopAfterCurrent = true;
            heldStop = true;
        } else if (heldStop) {
            heldStop = false;
            fb.StopAfterCurrent = false;
        }
    } catch (e) {}
}

function showTuneFailed(station) {
    endAttempt();
    clearTuneStatus();
    tune = { id: '', name: station.name || 'Radio', key: '', station, state: 'Connection failed', retry: true, started: true };
}

function clearTuneStatus() {
    if (tuneTimer !== null) clearTimeout(tuneTimer);
    tuneTimer = null;
    if (tuneTick !== null) clearInterval(tuneTick);
    tuneTick = null;
    tune = retryRect = retryDown = null;
    window.Repaint();
}

function receiveTuneStatus(data, station) {
    if (!data || !data.id) return;
    if (data.state === 'connecting') {
        playbackStats.starts++;
        measuringStart = { time: Date.now(), key: data.key, active: false };
        cancelReconnect();
        reconnecting = reconnectStarting;
        if (!tryStarting) {
            endAttempt();
            const known = station || loadCatalog(false).find(s => s && FT_PRO.shortUrlHash(s.url) === data.key);
            if (autoReconnect && !reconnecting && known && !known.disableReconnect) attempt = { station: known, step: 0 };
        }
        clearTuneStatus();
        tune = { id: data.id, name: data.name, key: data.key, station, state: TRY_LABELS[attempt ? attempt.step : 0], since: Date.now() };
        tuneTimer = setTimeout(() => {
            if (tune && tune.id === data.id) receiveTuneStatus({ id: data.id, state: 'timeout' });
        }, attempt ? TRY_MS[attempt.step] : 15000);
        if (tune.state === TRY_LABELS[0]) tuneTick = setInterval(() => window.Repaint(), 1000);
    } else if (tune && tune.id === data.id) {
        if (tuneTimer !== null) clearTimeout(tuneTimer);
        tuneTimer = null;
        if (attempt && data.state === 'failed') { startFailed(attempt.station); return; }
        if (nextTry()) return;
        if (attempt) attempt.waiting = attempt.step === 1 && attempt.backup === undefined;
        if (tuneTick !== null) clearInterval(tuneTick);
        tuneTick = null;
        tune.state = data.state === 'timeout' ? 'Still waiting' : 'Connection failed';
        tune.retry = true;
    }
    window.Repaint();
}

function drawTuneStatus(gr) {
    retryRect = null;
    if (!tune || !tuneArea) return;
    const { x, y, w, h } = tuneArea;
    const col = tune.retry ? THEME.danger : THEME.amber;
    gr.FillSolidRect(x, y, w, h, THEME.surface1);
    const actionW = tune.retry ? Math.min(w, scalePx(58)) : 0;
    if (w > actionW + scalePx(12)) {
        const secs = tune.state === TRY_LABELS[0] ? Math.floor((Date.now() - tune.since) / 1000) : 0;
        gr.GdiDrawText(tune.state + (secs >= 2 ? '  ' + secs + ' s' : '') + '  \u00B7  ' + tune.name, fMetaBold, col, x, y, w - actionW - scalePx(6), h,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }
    if (actionW) {
        const rx = x + w - actionW;
        retryRect = { x: rx, y, w: actionW, h };
        drawBevelButton(gr, rx, y, actionW, h, THEME.surface2, col, false, null);
        gr.GdiDrawText('RETRY', fMetaBold, THEME.textPrimary, rx, y, actionW, h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
}

function inRetry(x, y) {
    const r = retryRect;
    return r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

function retryTune() {
    const station = tune.station || loadCatalog(true).find(s => s && FT_PRO.shortUrlHash(s.url) === tune.key && s.name === tune.name);
    if (station) playStation(station, true);
    else {
        clearTuneStatus();
        window.NotifyOthers('notify', 'Station unavailable. Select it again from the directory.');
    }
}

function on_playback_starting() {
    cancelReconnect();
    stopSilenceWatch();
    pendingStation = null;
    holdPlaylist(false);
    if (!tune) return;
    // Each try starts once. A second start is another playlist item, chosen by the user.
    if (tune.started) { endAttempt(); clearTuneStatus(); return; }
    tune.started = true;
}

function on_playback_time(time) {
    if (!Number.isFinite(time) || time < 0 || fb.IsPaused || time === lastProgress) return;
    if (time < lastProgress) { lastProgress = time; return; }
    lastProgress = time;
    if (time > 0 && measuringStart && measuringStart.active) {
        playbackStats.delays.push(Math.max(0, Date.now() - measuringStart.time));
        if (playbackStats.delays.length > 100) playbackStats.delays.shift();
        measuringStart = null;
    }
    watchForSilence();
    if (tune && tune.retry && time >= 2 && curStation === tune.station) clearTuneStatus(); // the sound came back
    if (!pendingStation || time < 2) return; // a failed connection can still report the first second
    pendingStation = null;
    holdPlaylist(false);
    const a = attempt;
    if (a && a.step === 2 && a.station.picked && a.backup === a.station.picked.url) FT_PRO.keepPicked(a.station);
    if (!tune) endAttempt(); // another station may already be starting
}

function on_playback_new_track() {
    lastProgress = -1;
    cancelReconnect();
    pendingRetry = reconnecting;
    reconnecting = false;
    connectedAt = Date.now();
    if (tune) clearTuneStatus();
    curReverse = 0;
    refreshNowPlaying(false);
    if (attempt) attempt.waiting = false;
    if (attempt && !(curStation && FT_PRO.urlsMatch(curStation.url, attempt.station.url))) endAttempt();
    const np = fb.GetNowPlaying();
    if (np) FT_PRO.dropBackupItem(np.Path);
    pendingStation = liveRadioTrack ? curStation : null;
    if (measuringStart && pendingStation && measuringStart.key === FT_PRO.shortUrlHash(pendingStation.url)) measuringStart.active = true;
    else measuringStart = null;
    holdPlaylist(!!pendingStation);
    watchForSilence();
}

function on_playback_dynamic_info_track() {
    refreshNowPlaying(false);
}

function on_playback_dynamic_info() {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const nextCodec = (evalTF('[%codec%]') || curCodec).toUpperCase();
    const nextBitrate = steadyBitrate(curBitrate, evalTF('[%bitrate%]') || curBitrate);
    const nextSampleRate = formatSampleRate(evalTF('[%samplerate%]')) || curSampleRate;
    const rawCh = evalTF('[%channels%]').trim();
    const nextChannels = rawCh ? (rawCh === '2' ? 'Stereo' : (rawCh === '1' ? 'Mono' : rawCh)) : curChannels;
    if (nextCodec !== curCodec || nextBitrate !== curBitrate || nextSampleRate !== curSampleRate || nextChannels !== curChannels) {
        curCodec = nextCodec;
        curBitrate = nextBitrate;
        curSampleRate = nextSampleRate;
        curChannels = nextChannels;
        invalidateStaticCard();
        window.Repaint();
    }
}

function on_playback_pause() {
    measuringStart = null;
    watchForSilence();
    if (curIdSource) publishSmtcState(fb.IsPaused ? 'paused' : 'playing');
    invalidateStaticCard();
    window.Repaint();
}

function on_playback_stop(reason) {
    if (reason !== 2) measuringStart = null;
    if (reason === 0 || reason === 3) FT_PRO.supersedePlayback();
    cancelReconnect();
    stopSilenceWatch();
    const failed = reason === 1 ? pendingStation : null;
    pendingStation = null;
    holdPlaylist(false);
    if (reason === 0 || reason === 3) {
        reconnectAttempts = 0;
        reconnecting = false;
        endAttempt();
        if (tune) clearTuneStatus();
    }
    // A station that never connected gets RETRY; only one that was playing is reconnected automatically.
    if (reason === 1 && liveRadioTrack && (!failed || pendingRetry)) scheduleReconnect(curStation);
    if (reason === 2) return; // starting another track -> avoid STANDBY flash
    refreshNowPlaying(false);
    if (failed && reconnectTimer === null && !tune) startFailed(failed);
}

// The lyrics and artist panels ask for the current state when they load
function on_mouse_wheel(step) {
    if (!dialHoverEntry) return;
    if (!dialStations.length) refreshDialStations();
    if (!dialStations.length) return;
    const curIdx = dialStations.indexOf(dialHoverEntry);
    const nextIdx = (curIdx < 0) ? 0 : ((curIdx + (step > 0 ? 1 : -1) + dialStations.length) % dialStations.length);
    dialHoverEntry = dialStations[nextIdx];
    window.Repaint();
    if (dialHoverEntry && dialHoverEntry.station) {
        playStation(dialHoverEntry.station);
    }
}

function on_locations_added(taskId, handles) {
    handleLocationsAdded(taskId, handles);
}

function on_notify_data(name, info) {
    if (name === 'footuner_play_intent') { FT_PRO.supersedePlayback(); cancelReconnect(); reconnecting = false; endAttempt(); if (tune) clearTuneStatus(); return; }
    if (name === 'footuner_tuning') {
        try { receiveTuneStatus(JSON.parse(info)); } catch (e) {}
        return;
    }
    if (name === 'footuner_lyrics_request') {
        publishLyrics(lyricsState.state, lyricsState.artist, lyricsState.title, lyricsState.path);
    } else if (name === 'footuner_artist_ask' && curTrackArtist) {
        try {
            window.NotifyOthers('footuner_identified_track', JSON.stringify({
                artist: curTrackArtist,
                title: curTrackTitle,
                station: curStation ? curStation.name : 'Stream',
                source: curIdSource || 'icy',
                url: getActiveStreamUrl(),
            }));
        } catch (e) {}
    } else if (name === 'footuner_watchlist_changed') {
        curWatchMatch = (curTrackArtist || curTrackTitle) ? matchWatchlist(curTrackArtist, curTrackTitle) : '';
        invalidateStaticCard();
        window.Repaint();
    } else if (name === 'footuner_reload_stations') {
        loadCatalog(true);
        if (curStation) {
            const updated = FT_PRO.savedStation(curStation.url, curStation.m3u8);
            if (updated) {
                const changed = !!updated.disableReconnect !== !!curStation.disableReconnect;
                curStation = updated;
                if (changed) {
                    if (updated.disableReconnect) { cancelReconnect(); endAttempt(); }
                    watchForSilence();
                }
            }
        }
        refreshDialStations();
        invalidateStaticCard();
        window.Repaint();
    } else if (name === 'footuner_theme_changed') {
        applyThemePreset(info, false);
        invalidateStaticCard();
        window.Repaint();
    }
}

function on_key_down(vkey) {
    // Ctrl+R flips Artist / Title for streams that broadcast them reversed.
    if (vkey === 82) {
        let ctrl = false;
        try { ctrl = !!utils.IsKeyPressed(0x11); } catch (e) {}
        if (ctrl) {
            curReverse = curReverse ? 0 : 1;
            refreshNowPlaying(true);
            try { window.NotifyOthers('notify', curReverse ? 'Artist / Title swapped' : 'Artist / Title restored'); } catch (e) {}
        }
    }
}

function on_script_unload() {
    stopSilenceWatch();
    holdPlaylist(false);
    setHeroTooltip('');
    stationLogoCache.clear();
    cancelReconnect();
    endAttempt();
    clearTuneStatus();
    if (initRetryTimer) { clearTimeout(initRetryTimer); initRetryTimer = null; }
    if (lfmAuthTimer) { clearInterval(lfmAuthTimer); lfmAuthTimer = null; }
    clearIdentifyTimers();
    cardCache.clear();
    pendingHttp.clear();
    pendingDownloads.clear();
    pendingImageLoads.clear();
}

refreshNowPlaying(true);
inStartupInit = false;

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'hero', host: true });
