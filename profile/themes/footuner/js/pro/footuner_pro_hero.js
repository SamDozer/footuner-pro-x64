'use strict';

// FooTuner Pro x64 — Now Playing Hero Card + Dynamic Cover Art + Clean Radio Lyrics Bridge
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, blendCol, withAlpha, makeFont,
    extractAccentColor, drawRoundedCard, drawBadgePill,
    createFittedBitmap, drawBitmapFit, evalTF,
    findStation, initialsFromName, colorFromString, ensureDir, sanitizeFilename, cleanRadioMeta,
    LYRICS_DIR,
} = FT_PRO;

const userdata_folder = fb.FoobarPath + 'user-data\\';
const settings_file = userdata_folder + 'settings.ini';
const cover_cache_dir = userdata_folder + 'lastfm_cover\\';
ensureDir(cover_cache_dir);
ensureDir(LYRICS_DIR);

let ww = 0, wh = 0;
let curStation = null;
let curArtist = '';
let curTitle = '';
let curTags = [];
let curRating = 0;
let curReverse = 0;
let curBitrate = '';
let curCodec = '';
let coverImg = null;
let logoImg = null;
let coverScaled = null;
let logoScaled = null;
let logoBadgeScaled = null;
let scaledArtSz = 0;
let accentCol = THEME.accent;
let reqToken = 0;
let lastTrackKey = '';
let lastStationUrl = '';
let lyricsStatus = '';
let hotStar = 0;
let hotSwap = false;
let downStar = 0;
let downSwap = false;
let starRects = [];
let swapRect = { x: 0, y: 0, w: 0, h: 0 };
let vizRect = { x: 0, y: 0, w: 0, h: 0 };
let showViz = false;
let staticCardBmp = null;
let staticCardDirty = true;
let staticCardW = 0;
let staticCardH = 0;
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

// Cached Last.fm API key (read once, avoids INI disk I/O per track)
let cachedLastFmKey = null;

// Subtle animated stereo visualizer bars (repaints ONLY vizRect, paused when hidden/narrow)
const BAR_COUNT = 18;
const barLevels = new Array(BAR_COUNT).fill(0.08);
const barTargets = new Array(BAR_COUNT).fill(0.08);
let animTimer = null;

const fEyebrow = makeFont(10, true);
const fTitle = makeFont(18, true);
const fArtist = makeFont(13, false);
const fMeta = makeFont(10, false);
const fTag = makeFont(10, false);
const fStar = makeFont(15, false);
const fInitial = makeFont(28, true);

function getLastFmKey() {
    if (cachedLastFmKey !== null) return cachedLastFmKey;
    try { cachedLastFmKey = String(utils.ReadINI(settings_file, 'lastfm', 'apikey') || '').trim(); } catch (e) { cachedLastFmKey = ''; }
    return cachedLastFmKey;
}

function invalidateStaticCard() {
    staticCardDirty = true;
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

function computeVizLayout() {
    if (ww < 120 || wh < 60) {
        showViz = false;
        vizRect = { x: 0, y: 0, w: 0, h: 0 };
        return;
    }
    const pad = 10;
    const cardX = pad, cardY = pad - 2;
    const cardW = ww - pad * 2, cardH = wh - pad * 2 + 2;
    showViz = cardW > 560 && cardH >= 80;
    if (!showViz) {
        vizRect = { x: 0, y: 0, w: 0, h: 0 };
        return;
    }
    const vizW = Math.min(200, Math.floor(cardW * 0.24));
    if (vizW < 110) {
        showViz = false;
        vizRect = { x: 0, y: 0, w: 0, h: 0 };
        return;
    }
    const vizX = cardX + cardW - vizW - 16;
    const vY = cardY + 18;
    const vH = cardH - 36;
    vizRect = { x: vizX, y: vY, w: vizW, h: vH };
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
            const hdrStr = headers ? JSON.stringify(headers) : 'FooTunerPro-x64/2.26';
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

    // Fallback for hosts without utils.HTTPRequestAsync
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

    // Fallback when DownloadFileAsync is unavailable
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

function fetchItunesArtwork(artist, title, token) {
    const q = encodeURIComponent((artist + ' ' + title).trim());
    if (!q) return;
    const url = 'https://itunes.apple.com/search?term=' + q + '&entity=song&limit=1';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const j = JSON.parse(body);
            if (j && j.results && j.results[0] && j.results[0].artworkUrl100) {
                const hiRes = String(j.results[0].artworkUrl100).replace('100x100bb', '600x600bb');
                downloadImageAsync(hiRes, nextCoverDest('itunes'), token);
            }
        } catch (e) {}
    });
}

function fetchLastFmMeta(artist, title, token) {
    const apiKey = getLastFmKey();
    const cleanA = cleanRadioMeta(artist);
    const cleanT = cleanRadioMeta(title);
    if (!cleanA || !cleanT) return;

    if (!apiKey) {
        fetchItunesArtwork(cleanA, cleanT, token);
        return;
    }
    const url = 'https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=' + encodeURIComponent(apiKey)
        + '&artist=' + encodeURIComponent(cleanA)
        + '&track=' + encodeURIComponent(cleanT)
        + '&autocorrect=1&format=json';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken) return;
        let foundArt = false;
        if (st === 200 && body) {
            try {
                const data = JSON.parse(body);
                const tr = data && data.track;
                if (tr) {
                    const rawTag = tr.toptags && tr.toptags.tag;
                    const arr = Array.isArray(rawTag) ? rawTag : (rawTag ? [rawTag] : []);
                    const tags = [];
                    for (let i = 0; i < arr.length && tags.length < 4; i++) {
                        if (arr[i] && arr[i].name) tags.push(String(arr[i].name));
                    }
                    if (tags.length) {
                        curTags = tags;
                        invalidateStaticCard();
                        window.Repaint();
                    }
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
            } catch (e) {}
        }
        if (!foundArt) fetchItunesArtwork(cleanA, cleanT, token);
    });
}

// Clean radio lyrics bridge: strips [mm:ss.xx] timestamps on live radio so OpenLyrics shows clean full text
function stripLrcTimestamps(text) {
    return String(text || '')
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/g, '')
        .replace(/\[(?:ti|ar|al|by|offset|length|re|ve):[^\]]*\]\r?\n?/gi, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function cacheCleanRadioLyrics(artist, title, token) {
    const cleanA = cleanRadioMeta(artist);
    const cleanT = cleanRadioMeta(title);
    if (!cleanA || !cleanT) return;
    const stem = sanitizeFilename(artist + ' - ' + title);
    if (!stem) return;
    const txtPath = LYRICS_DIR + stem + '.txt';
    const lrcPath = LYRICS_DIR + stem + '.lrc';

    // Remove any stale timed .lrc for radio streams so it never displays out of sync
    try {
        if (typeof utils.RemovePath === 'function' && utils.FileTest(lrcPath, 'e')) {
            utils.RemovePath(lrcPath);
        } else {
            const fso = new ActiveXObject('Scripting.FileSystemObject');
            if (fso.FileExists(lrcPath)) fso.DeleteFile(lrcPath);
        }
    } catch (e) {}

    if (utils.FileTest(txtPath, 'e')) {
        lyricsStatus = 'Lyrics Cached';
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    const url = 'https://lrclib.net/api/search?artist_name=' + encodeURIComponent(cleanA) + '&track_name=' + encodeURIComponent(cleanT);
    httpGetAsync(url, { 'User-Agent': 'FooTunerPro-x64/2.26' }, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const arr = JSON.parse(body);
            if (!Array.isArray(arr) || !arr.length) return;
            let text = '';
            for (let i = 0; i < arr.length; i++) {
                if (arr[i] && arr[i].plainLyrics) { text = String(arr[i].plainLyrics).trim(); break; }
            }
            if (!text) {
                for (let i = 0; i < arr.length; i++) {
                    if (arr[i] && arr[i].syncedLyrics) { text = stripLrcTimestamps(arr[i].syncedLyrics); break; }
                }
            }
            if (text) {
                utils.WriteTextFile(txtPath, text, true);
                lyricsStatus = 'Lyrics Ready';
                invalidateStaticCard();
                window.Repaint();
            }
        } catch (e) {}
    });
}

function refreshNowPlaying(force) {
    const np = fb.GetNowPlaying();
    const rawPath = np ? (String(np.Path || '') || evalTF('[%path%]', np)) : '';
    const rawArtist = np ? evalTF('[%artist%]') : '';
    const rawTitle = np ? evalTF('[%title%]') : '';
    const trackKey = [rawPath.toLowerCase(), rawArtist, rawTitle, String(curReverse)].join('|');

    // Prevent cover flicker & redundant network fetches on duplicate ICY metadata updates
    if (!force && trackKey === lastTrackKey) {
        return;
    }
    lastTrackKey = trackKey;

    const token = ++reqToken;
    curStation = findStation(np);
    const stationUrl = curStation ? String(curStation.url || '').toLowerCase() : '';
    const sameStation = !force && stationUrl && stationUrl === lastStationUrl;
    lastStationUrl = stationUrl;

    coverImg = null;
    coverScaled = null;
    lyricsStatus = '';

    if (!sameStation) {
        logoImg = null;
        logoScaled = null;
        logoBadgeScaled = null;
        if (curStation && curStation.logo && utils.FileTest(curStation.logo, 'e')) {
            try { logoImg = gdi.Image(curStation.logo); } catch (e) { logoImg = null; }
        }
    }

    if (logoImg) {
        accentCol = extractAccentColor(logoImg);
    } else {
        accentCol = curStation ? colorFromString(curStation.name) : THEME.accent;
    }

    if (!np) {
        curArtist = '';
        curTitle = '';
        curTags = [];
        curRating = 0;
        curBitrate = '';
        curCodec = '';
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    const rev = curReverse || (curStation ? curStation.reverse : 0);
    const hasRealTrack = !!(rawArtist.trim() && rawTitle.trim());
    curArtist = rev ? rawTitle : rawArtist;
    curTitle = rev ? rawArtist : rawTitle;
    if (!curTitle && curStation) curTitle = curStation.name;
    if (!curArtist && curStation) curArtist = curStation.genre || 'Internet Radio';

    curCodec = (evalTF('[%codec%]') || (curStation ? curStation.format : '') || '').toUpperCase();
    curBitrate = evalTF('[%bitrate%]') || (curStation ? curStation.bitrate : '') || '';
    const rVal = parseInt(evalTF('[%rating%]', np) || '0', 10);
    curRating = isNaN(rVal) ? 0 : Math.max(0, Math.min(5, rVal));

    if (curStation && curStation.genre) {
        curTags = curStation.genre.split(/[\/,;]+/).map(s => s.trim()).filter(Boolean).slice(0, 3);
    } else {
        curTags = [];
    }

    const streamCover = evalTF('[$info(cover_url)]');
    if (streamCover && /^https?:\/\//i.test(streamCover)) {
        downloadImageAsync(streamCover, nextCoverDest('stream'), token);
    }
    if (hasRealTrack && curArtist && curTitle && curTitle !== (curStation && curStation.name)) {
        fetchLastFmMeta(curArtist, curTitle, token);
        if (/^https?:\/\//i.test(rawPath)) {
            cacheCleanRadioLyrics(curArtist, curTitle, token);
        }
    }
    invalidateStaticCard();
    window.Repaint();
}

function stopAnim() {
    if (animTimer) {
        clearInterval(animTimer);
        animTimer = null;
    }
}

function repaintVizOnly() {
    if (!showViz || vizRect.w <= 0 || vizRect.h <= 0) return;
    if (typeof window.RepaintRect === 'function') {
        window.RepaintRect(vizRect.x, vizRect.y, vizRect.w, vizRect.h);
    } else {
        window.Repaint();
    }
}

function startAnim() {
    if (animTimer) return;
    animTimer = setInterval(() => {
        // Zero CPU when minimized to tray, hidden, or narrow layout without visualizer
        if (window.IsVisible === false) return;
        if (!showViz || vizRect.w < 40 || vizRect.h < 20) return;

        if (!fb.IsPlaying || fb.IsPaused) {
            let any = false;
            for (let i = 0; i < BAR_COUNT; i++) {
                barLevels[i] *= 0.72;
                if (barLevels[i] > 0.04) any = true;
                else barLevels[i] = 0.04;
            }
            if (!any) stopAnim();
            repaintVizOnly();
            return;
        }
        const t = Date.now() * 0.004;
        for (let i = 0; i < BAR_COUNT; i++) {
            const wave = 0.35 + 0.32 * Math.sin(t + i * 0.55) + 0.25 * Math.cos(t * 1.7 + i * 1.15);
            barTargets[i] = Math.max(0.10, Math.min(0.95, wave * (0.68 + 0.32 * Math.random())));
            barLevels[i] += (barTargets[i] - barLevels[i]) * 0.35;
        }
        repaintVizOnly();
    }, 150);
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    computeVizLayout();
    invalidateStaticCard();
    if (!showViz) {
        stopAnim();
    } else if (fb.IsPlaying && !fb.IsPaused) {
        startAnim();
    }
}

function drawStaticHero(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.canvas);
    if (ww < 120 || wh < 60) return;

    const pad = 10;
    const cardX = pad, cardY = pad - 2;
    const cardW = ww - pad * 2, cardH = wh - pad * 2 + 2;
    if (cardW <= 4 || cardH <= 4) return;

    // 1. Clean rounded OLED hero card with subtle ambient left accent bar (no square corner bleed or angle=0 gradient bug)
    const cardSurface = blendCol(THEME.surface1, accentCol, fb.IsPlaying ? 0.04 : 0.01);
    drawRoundedCard(gr, cardX, cardY, cardW, cardH, 12, cardSurface, THEME.border, 1);
    if (cardH > 28) {
        drawRoundedCard(gr, cardX + 2, cardY + 12, 3, cardH - 24, 1, fb.IsPlaying ? accentCol : THEME.border, null, 0);
    }

    // 2. Cover artwork box on left (aspect-ratio safe + pre-scaled 1:1 blit)
    const artSize = Math.max(40, Math.min(cardH - 20, 148));
    const artX = cardX + 14;
    const artY = cardY + Math.floor((cardH - artSize) / 2);
    const activeRaw = coverImg || logoImg;
    const innerArt = Math.max(8, artSize - 6);
    ensureScaledArt(innerArt);
    const activeEntry = coverScaled || logoScaled || activeRaw;

    drawRoundedCard(gr, artX, artY, artSize, artSize, 10, THEME.surface2, activeRaw ? withAlpha(accentCol, 120) : THEME.border, 1);
    if (activeEntry) {
        drawBitmapFit(gr, activeEntry, artX + 3, artY + 3, innerArt, innerArt);
    } else {
        const initTxt = initialsFromName(curStation ? curStation.name : 'FM');
        gr.GdiDrawText(initTxt, fInitial, accentCol, artX, artY, artSize, artSize, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    }

    // Optional mini station badge over bottom-right of album cover when track cover differs from station logo
    if (coverImg && logoImg && artSize >= 100) {
        const bSz = 34;
        const bx = artX + artSize - bSz - 6;
        const by = artY + artSize - bSz - 6;
        drawRoundedCard(gr, bx - 2, by - 2, bSz + 4, bSz + 4, 8, THEME.canvas, THEME.border, 1);
        drawBitmapFit(gr, logoBadgeScaled || logoImg, bx + 1, by + 1, bSz - 2, bSz - 2);
    }

    // 3. Center metadata block
    const infoX = artX + artSize + 18;
    const rightBound = showViz ? (vizRect.x - 16) : (cardX + cardW - 16);
    const infoW = Math.max(60, rightBound - infoX);
    let cy = cardY + 12;

    // Eyebrow row: LIVE badge + Station Name + Codec/Bitrate pill
    let ex = infoX;
    const isLive = fb.IsPlaying && !fb.IsPaused;
    const liveW = drawBadgePill(gr, isLive ? 'LIVE RADIO' : 'STANDBY', fEyebrow, ex, cy, 20,
        isLive ? withAlpha(THEME.accent, 38) : THEME.surface2,
        isLive ? THEME.accent : THEME.textMuted,
        isLive ? withAlpha(THEME.accent, 95) : THEME.border);
    ex += liveW + 8;

    const stName = curStation ? curStation.name : (fb.IsPlaying ? 'Internet Stream' : 'Select a station to listen');
    const metaRight = (curCodec || curBitrate) ? ((curCodec ? curCodec + ' ' : '') + (curBitrate ? curBitrate + ' kbps' : '')).trim() : '';
    const mw = (metaRight && infoW > 240) ? Math.max(24, Math.ceil(gr.CalcTextWidth(metaRight, fMeta)) + 14) : 0;
    const stMaxW = Math.max(24, infoW - (ex - infoX) - (mw ? mw + 8 : 0));
    gr.GdiDrawText(stName, fMeta, THEME.textSecondary, ex, cy, stMaxW, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (mw > 0) {
        drawBadgePill(gr, metaRight, fMeta, infoX + infoW - mw, cy, 20, THEME.surface2, THEME.info, THEME.border);
    }
    cy += 24;

    // Bottom interactive row reserved height so content above never collides with it
    const rowY = Math.max(cy + 22, cardY + cardH - 28);

    // Track Title
    const titleStr = curTitle || (fb.IsPlaying ? stName : 'FooTuner Pro x64');
    gr.GdiDrawText(titleStr, fTitle, THEME.textPrimary, infoX, cy, infoW, 26, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    cy += 26;

    // Artist Subtitle
    if (cy + 20 <= rowY - 2) {
        const artistStr = curArtist || (fb.IsPlaying ? '' : '64-bit Modern Internet Radio Console');
        gr.GdiDrawText(artistStr, fArtist, THEME.textSecondary, infoX, cy, infoW, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        cy += 24;
    }

    // Genre Tag Chips row (only if room above bottom row)
    if (cy + 20 <= rowY - 4 && curTags.length) {
        let tx = infoX;
        for (let i = 0; i < curTags.length; i++) {
            const tagTxt = curTags[i];
            const tw = Math.min(120, Math.ceil(gr.CalcTextWidth(tagTxt, fTag)) + 16);
            if (tx + tw > infoX + infoW) break;
            drawRoundedCard(gr, tx, cy, tw, 20, 10, THEME.surface2, THEME.borderSoft, 1);
            gr.GdiDrawText(tagTxt, fTag, THEME.textSecondary, tx + 6, cy, tw - 12, 20, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            tx += tw + 6;
        }
    }

    // Bottom interactive row: 5-star Rating + Swap A/T pill + Lyrics status
    starRects = [];
    if (rowY + 20 <= cardY + cardH - 2) {
        let sx = infoX;
        for (let s = 1; s <= 5; s++) {
            const r = { idx: s, x: sx, y: rowY, w: 20, h: 22 };
            starRects.push(r);
            const filled = (hotStar > 0 ? s <= hotStar : s <= curRating);
            gr.GdiDrawText(filled ? '\u2605' : '\u2606', fStar, filled ? THEME.amber : THEME.textMuted, r.x, r.y, r.w, r.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            sx += 20;
        }

        sx += 10;
        const swapLabel = curReverse ? 'A/T Swapped' : 'Swap A/T';
        const swW = Math.ceil(gr.CalcTextWidth(swapLabel, fTag)) + 16;
        swapRect = { x: sx, y: rowY + 1, w: swW, h: 20 };
        if (sx + swW < infoX + infoW) {
            drawRoundedCard(gr, swapRect.x, swapRect.y, swapRect.w, swapRect.h, 6,
                curReverse ? withAlpha(THEME.info, 40) : (hotSwap ? THEME.surface3 : THEME.surface2),
                curReverse || hotSwap ? THEME.info : THEME.border, 1);
            gr.GdiDrawText(swapLabel, fTag, curReverse || hotSwap ? THEME.textPrimary : THEME.textSecondary, swapRect.x, swapRect.y, swapRect.w, swapRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
            sx += swW + 10;
        } else {
            swapRect = { x: 0, y: 0, w: 0, h: 0 };
        }

        if (lyricsStatus && sx + 70 < infoX + infoW) {
            gr.GdiDrawText('\u266B ' + lyricsStatus, fTag, THEME.accent, sx, rowY + 1, infoX + infoW - sx, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    } else {
        swapRect = { x: 0, y: 0, w: 0, h: 0 };
    }

    // 4. Right Stereo Spectrum Meter Card static frame (bars are drawn dynamically in on_paint)
    if (showViz && vizRect.w >= 110 && vizRect.h >= 40) {
        const vx = vizRect.x, vy = vizRect.y, vw = vizRect.w, vh = vizRect.h;
        drawRoundedCard(gr, vx, vy, vw, vh, 10, THEME.canvas, THEME.borderSoft, 1);
        gr.GdiDrawText(isLive ? 'STEREO SIGNAL' : 'AUDIO MONITOR', fEyebrow, THEME.textMuted, vx + 10, vy + 6, vw - 20, 16, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    }
}

function drawVizBars(gr) {
    if (!showViz || vizRect.w < 110 || vizRect.h < 40) return;
    const vx = vizRect.x, vy = vizRect.y, vw = vizRect.w, vh = vizRect.h;
    const innerX = vx + 12;
    const innerW = vw - 24;
    const innerBottom = vy + vh - 12;
    const maxBarH = Math.max(16, vh - 38);
    const gap = 3;
    const barW = Math.max(3, Math.floor((innerW - gap * (BAR_COUNT - 1)) / BAR_COUNT));
    // Fast non-AA solid LED bars (zero GDI+ path allocations per animation tick)
    gr.SetSmoothingMode(0);
    for (let b = 0; b < BAR_COUNT; b++) {
        const bh = Math.max(4, Math.round(maxBarH * barLevels[b]));
        const bx = innerX + b * (barW + gap);
        const by = innerBottom - bh;
        const col = barLevels[b] > 0.78 ? THEME.amber : (barLevels[b] > 0.45 ? accentCol : blendCol(THEME.surface3, accentCol, 0.55));
        gr.FillSolidRect(bx, by, barW, bh, col);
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
        staticCardDirty = true;
    }

    if (typeof gdi.CreateImage === 'function') {
        if (!staticCardBmp || staticCardDirty || staticCardW !== ww || staticCardH !== wh) {
            try {
                const bmp = gdi.CreateImage(ww, wh);
                if (bmp && typeof bmp.GetGraphics === 'function') {
                    const sg = bmp.GetGraphics();
                    try {
                        drawStaticHero(sg);
                    } finally {
                        bmp.ReleaseGraphics(sg);
                    }
                    staticCardBmp = bmp;
                    staticCardW = ww;
                    staticCardH = wh;
                    staticCardDirty = false;
                } else {
                    staticCardBmp = null;
                }
            } catch (e) {
                staticCardBmp = null;
            }
        }
    }

    if (staticCardBmp) {
        gr.SetInterpolationMode(0);
        gr.DrawImage(staticCardBmp, 0, 0, ww, wh, 0, 0, ww, wh);
    } else {
        drawStaticHero(gr);
    }
    drawVizBars(gr);
}

function on_http_request_done(taskId, success, responseText, status) {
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

function inSwap(x, y) {
    return swapRect.w > 0 && x >= swapRect.x && x <= swapRect.x + swapRect.w && y >= swapRect.y && y <= swapRect.y + swapRect.h;
}

function on_mouse_move(x, y) {
    const nextStar = starAt(x, y);
    const nextSwap = inSwap(x, y);
    if (nextStar !== hotStar || nextSwap !== hotSwap) {
        hotStar = nextStar;
        hotSwap = nextSwap;
        window.SetCursor((hotStar || hotSwap) ? IDC_HAND : IDC_ARROW);
        invalidateStaticCard();
        window.Repaint();
    }
}

function on_mouse_leave() {
    downStar = 0;
    downSwap = false;
    if (hotStar || hotSwap) {
        hotStar = 0;
        hotSwap = false;
        window.SetCursor(IDC_ARROW);
        invalidateStaticCard();
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    downStar = starAt(x, y);
    downSwap = inSwap(x, y);
}

function on_mouse_lbtn_up(x, y) {
    const wasStar = downStar;
    const wasSwap = downSwap;
    downStar = 0;
    downSwap = false;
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
    if (wasSwap && inSwap(x, y)) {
        curReverse = curReverse ? 0 : 1;
        refreshNowPlaying(true);
    }
}

function on_mouse_rbtn_up(x, y) {
    const m = window.CreatePopupMenu();
    m.AppendMenuItem(0, 1, 'Refresh Cover Art & Lyrics');
    m.AppendMenuItem(curReverse ? 8 : 0, 2, 'Swap Stream Artist / Title');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Configure Hero Panel...');
    const idx = m.TrackPopupMenu(x, y);
    if (idx === 1) refreshNowPlaying(true);
    else if (idx === 2) { curReverse = curReverse ? 0 : 1; refreshNowPlaying(true); }
    else if (idx === 3) window.ShowConfigure();
    return true;
}

function on_playback_new_track() {
    curReverse = 0;
    refreshNowPlaying(false);
    startAnim();
}

function on_playback_dynamic_info_track() {
    refreshNowPlaying(false);
}

function on_playback_dynamic_info() {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const nextCodec = (evalTF('[%codec%]') || curCodec).toUpperCase();
    const nextBitrate = evalTF('[%bitrate%]') || curBitrate;
    if (nextCodec !== curCodec || nextBitrate !== curBitrate) {
        curCodec = nextCodec;
        curBitrate = nextBitrate;
        invalidateStaticCard();
        window.Repaint();
    }
}

function on_playback_pause(state) {
    if (!state && fb.IsPlaying && showViz) startAnim();
    invalidateStaticCard();
    window.Repaint();
}
function on_playback_stop(reason) {
    if (reason === 2) return; // starting another track -> avoid STANDBY flash
    refreshNowPlaying(false);
}
function on_script_unload() {
    stopAnim();
    if (initRetryTimer) { clearTimeout(initRetryTimer); initRetryTimer = null; }
    staticCardBmp = null;
    staticCardDirty = true;
    pendingHttp.clear();
    pendingDownloads.clear();
    pendingImageLoads.clear();
}

refreshNowPlaying(true);
inStartupInit = false;
if (fb.IsPlaying && !fb.IsPaused) startAnim();
