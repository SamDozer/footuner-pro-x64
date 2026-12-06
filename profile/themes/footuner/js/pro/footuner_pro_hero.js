'use strict';

// FooTuner Vintage FM Tuner Dial & Now Playing Faceplate + Clean Radio Lyrics Bridge
// Zero fake animation timers; pure static hardware receiver readout that repaints only on real state changes.
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, RGBA, blendCol, withAlpha, makeFont, makeMonoFont,
    extractAccentColor, drawBevelButton, stationFrequency,
    createFittedBitmap, drawBitmapFit, evalTF,
    findStation, initialsFromName, ensureDir, sanitizeFilename, cleanRadioMeta,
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

let cachedLastFmKey = null;

const fDial = makeMonoFont(9, false);
const fDialBold = makeMonoFont(10, true);
const fTitle = makeFont(17, true);
const fArtist = makeFont(12.5, false);
const fMeta = makeMonoFont(9.5, false);
const fTag = makeFont(10, false);
const fStar = makeFont(14, false);
const fInitial = makeMonoFont(24, true);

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
                    for (let i = 0; i < arr.length && tags.length < 3; i++) {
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

// Strip [mm:ss.xx] timestamps on live radio streams so docked OpenLyrics displays clean static text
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

    try {
        const fso = new ActiveXObject('Scripting.FileSystemObject');
        if (fso.FileExists(lrcPath)) fso.DeleteFile(lrcPath);
    } catch (e) {}

    if (utils.FileTest(txtPath, 'e')) {
        lyricsStatus = 'Lyrics Cached';
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    const url = 'https://lrclib.net/api/search?artist_name=' + encodeURIComponent(cleanA) + '&track_name=' + encodeURIComponent(cleanT);
    httpGetAsync(url, { 'User-Agent': 'FooTuner-x64/2.26' }, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const arr = JSON.parse(body);
            if (!Array.isArray(arr) || !arr.length) return;
            let text = '';
            for (let i = 0; i < arr.length; i++) {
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
                lyricsStatus = 'Lyrics Ready';
                invalidateStaticCard();
                window.Repaint();
            }
        } catch (e) {}
    });
}

function refreshNowPlaying(force) {
    const np = fb.GetNowPlaying();
    if (!np || !fb.IsPlaying) {
        reqToken++;
        curStation = null;
        curArtist = '';
        curTitle = '';
        curTags = [];
        curRating = 0;
        curCodec = '';
        curBitrate = '';
        coverImg = null;
        logoImg = null;
        invalidateScaledArt();
        accentCol = THEME.accent;
        lyricsStatus = '';
        lastTrackKey = '';
        lastStationUrl = '';
        invalidateStaticCard();
        window.Repaint();
        return;
    }

    const nextStation = findStation(np);
    let rawA = evalTF('[%artist%]').trim();
    let rawT = evalTF('[%title%]').trim();
    if (curReverse && rawA && rawT) {
        const tmp = rawA; rawA = rawT; rawT = tmp;
    }

    const stKey = nextStation ? String(nextStation.url || nextStation.name || '').toLowerCase() : String(np.Path || '').toLowerCase();
    const newTrackKey = (stKey + '|' + rawA + '|' + rawT + '|' + curReverse).toLowerCase();
    const nextCodec = (evalTF('[%codec%]') || (nextStation && nextStation.format) || '').toUpperCase();
    const nextBitrate = evalTF('[%bitrate%]') || (nextStation && nextStation.bitrate) || '';
    const nextRating = parseInt(evalTF('[%rating%]', np) || '0', 10) || 0;

    if (!force && newTrackKey === lastTrackKey) {
        if (nextCodec !== curCodec || nextBitrate !== curBitrate || nextRating !== curRating) {
            curCodec = nextCodec;
            curBitrate = nextBitrate;
            curRating = nextRating;
            invalidateStaticCard();
            window.Repaint();
        }
        return;
    }

    lastTrackKey = newTrackKey;
    curStation = nextStation;
    const stationChanged = (stKey !== lastStationUrl);
    lastStationUrl = stKey;

    curArtist = rawA || (curStation ? curStation.genre : '');
    curTitle = rawT || (curStation ? curStation.name : 'Live Stream');
    curCodec = nextCodec;
    curBitrate = nextBitrate;
    curRating = nextRating;
    curTags = curStation && curStation.genre ? curStation.genre.split(/[,/]+/).map((s) => s.trim()).filter(Boolean).slice(0, 3) : [];
    lyricsStatus = '';

    reqToken++;
    const token = reqToken;

    if (stationChanged || force) {
        logoImg = null;
        logoScaled = null;
        logoBadgeScaled = null;
        if (curStation && curStation.logo && utils.FileTest(curStation.logo, 'e')) {
            try { logoImg = gdi.Image(curStation.logo); } catch (e) {}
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

    if (rawA && rawT && rawA.toLowerCase() !== rawT.toLowerCase()) {
        fetchLastFmMeta(rawA, rawT, token);
        cacheCleanRadioLyrics(rawA, rawT, token);
    }
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    invalidateStaticCard();
}

// Draw authentic vintage backlit FM Receiver Frequency Dial Scale (88..108 MHz, static tungsten needle)
function drawFmTunerDial(gr, x, y, w, h, isLive) {
    if (w < 120 || h < 22) return;
    gr.SetSmoothingMode(0);
    // Sunken dial glass bezel
    gr.FillSolidRect(x, y, w, h, THEME.canvas);
    gr.DrawRect(x, y, w - 1, h - 1, 1, THEME.border);
    gr.FillSolidRect(x + 1, y + 1, w - 2, 1, RGBA(0, 0, 0, 120));

    const freq = stationFrequency(curStation);
    const leftPad = 10;
    const rightReadoutW = w >= 340 ? 132 : (w >= 240 ? 78 : 0);
    const scaleX = x + leftPad;
    const scaleW = Math.max(40, w - leftPad - rightReadoutW - 10);
    const railY = y + h - 7;

    // Subtle horizontal scale rail
    gr.FillSolidRect(scaleX, railY, scaleW, 1, THEME.border);

    // Graduated vintage FM ticks (88, 90, 92 ... 108 MHz -> 21 ticks, major every 2nd = 88, 92, 96, 100, 104, 108)
    const ticks = 20;
    for (let i = 0; i <= ticks; i++) {
        const tx = scaleX + Math.round((i / ticks) * scaleW);
        const isMajor = (i % 4 === 0);
        const isMid = (i % 2 === 0);
        const tickH = isMajor ? 7 : (isMid ? 5 : 3);
        gr.FillSolidRect(tx, railY - tickH, 1, tickH, isMajor ? THEME.textMuted : THEME.border);
        if (isMajor && scaleW >= 140) {
            const label = String(88 + i);
            gr.GdiDrawText(label, fDial, THEME.textMuted, tx - 12, y + 2, 24, 12, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }
    }

    // Parked warm tungsten-amber tuning needle (static at station's FM frequency)
    if (freq) {
        const nx = scaleX + Math.round(freq.norm * scaleW);
        gr.FillSolidRect(nx - 1, y + 2, 2, h - 4, isLive ? THEME.amber : THEME.textMuted);
    }

    // Right engraved digital frequency & STEREO lamp inside dial glass
    if (rightReadoutW > 0) {
        const rx = x + w - rightReadoutW - 6;
        gr.FillSolidRect(rx - 4, y + 4, 1, h - 8, THEME.borderSoft);
        if (isLive && freq) {
            const txt = rightReadoutW >= 120 ? (freq.label + ' MHz  STEREO') : (freq.label + ' FM');
            gr.GdiDrawText(txt, fDialBold, THEME.accent, rx, y, rightReadoutW, h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        } else {
            const txt = freq ? (freq.label + ' MHz') : 'FM STANDBY';
            gr.GdiDrawText(txt, fDialBold, THEME.textMuted, rx, y, rightReadoutW, h, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        }
    }
}

function drawStaticHero(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.canvas);
    if (ww < 120 || wh < 60) return;

    const pad = 8;
    const cardX = pad, cardY = pad - 2;
    const cardW = ww - pad * 2, cardH = wh - pad * 2 + 2;
    if (cardW <= 4 || cardH <= 4) return;

    // 1. Machined dark receiver faceplate chassis (crisp 1px bevel, zero soft web-card bloat)
    gr.SetSmoothingMode(0);
    gr.FillSolidRect(cardX, cardY, cardW, cardH, THEME.surface1);
    gr.FillSolidRect(cardX + 1, cardY + 1, cardW - 2, 1, RGBA(255, 255, 255, 16));
    gr.DrawRect(cardX, cardY, cardW - 1, cardH - 1, 1, THEME.border);

    // 2. Recessed album / station sleeve bay on left (aspect-ratio safe + pre-scaled 1:1 blit)
    const artSize = Math.max(40, Math.min(cardH - 18, 148));
    const artX = cardX + 12;
    const artY = cardY + Math.floor((cardH - artSize) / 2);
    const activeRaw = coverImg || logoImg;
    const innerArt = Math.max(8, artSize - 6);
    ensureScaledArt(innerArt);
    const activeEntry = coverScaled || logoScaled || activeRaw;

    gr.FillSolidRect(artX, artY, artSize, artSize, THEME.canvas);
    gr.DrawRect(artX, artY, artSize - 1, artSize - 1, 1, activeRaw ? THEME.border : THEME.borderSoft);
    if (activeEntry) {
        drawBitmapFit(gr, activeEntry, artX + 3, artY + 3, innerArt, innerArt);
    } else {
        const initTxt = initialsFromName(curStation ? curStation.name : 'FM');
        gr.GdiDrawText(initTxt, fInitial, THEME.textMuted, artX, artY, artSize, artSize, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    }

    if (coverImg && logoImg && artSize >= 100) {
        const bSz = 32;
        const bx = artX + artSize - bSz - 5;
        const by = artY + artSize - bSz - 5;
        gr.FillSolidRect(bx - 1, by - 1, bSz + 2, bSz + 2, THEME.canvas);
        gr.DrawRect(bx - 1, by - 1, bSz + 1, bSz + 1, 1, THEME.border);
        drawBitmapFit(gr, logoBadgeScaled || logoImg, bx + 1, by + 1, bSz - 2, bSz - 2);
    }

    // 3. Right receiver bay: FM Tuning Dial strip + crisp broadcast typography + tactile controls
    const infoX = artX + artSize + 16;
    const infoW = Math.max(60, cardX + cardW - 14 - infoX);
    const isLive = fb.IsPlaying && !fb.IsPaused;
    let cy = cardY + 10;

    // Vintage FM Frequency Scale Strip (static hardware dial, zero animation)
    const dialH = 26;
    if (cardH >= 110 && infoW >= 140) {
        drawFmTunerDial(gr, infoX, cy, infoW, dialH, isLive);
        cy += dialH + 10;
    }

    const rowY = Math.max(cy + 24, cardY + cardH - 28);

    // Track Title
    const titleStr = curTitle || (fb.IsPlaying ? (curStation ? curStation.name : 'Live Broadcast') : 'TUNER STANDBY');
    gr.GdiDrawText(titleStr, fTitle, THEME.textPrimary, infoX, cy, infoW, 24, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    cy += 25;

    // Artist Subtitle
    if (cy + 18 <= rowY - 2) {
        const artistStr = curArtist || (fb.IsPlaying ? '' : 'Select a station or preset to tune in');
        gr.GdiDrawText(artistStr, fArtist, THEME.textSecondary, infoX, cy, infoW, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        cy += 22;
    }

    // Technical Broadcast Metadata Line (monospace hardware readout, zero pill-tag spam)
    if (cy + 16 <= rowY - 4) {
        const parts = [];
        if (curStation && curStation.name) parts.push(curStation.name);
        if (curTags.length) parts.push(curTags.slice(0, 2).join(' / '));
        if (curCodec || curBitrate) parts.push(((curCodec ? curCodec + ' ' : '') + (curBitrate ? curBitrate + ' kbps' : '')).trim());
        const metaLine = parts.join('  \u00B7  ');
        if (metaLine) {
            gr.GdiDrawText(metaLine, fMeta, THEME.textMuted, infoX, cy, infoW, 16, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    }

    // Bottom tactile row: 5-star Rating + Swap A/T mechanical toggle + Lyrics indicator
    starRects = [];
    if (rowY + 20 <= cardY + cardH - 2) {
        let sx = infoX;
        for (let s = 1; s <= 5; s++) {
            const r = { idx: s, x: sx, y: rowY, w: 19, h: 20 };
            starRects.push(r);
            const filled = (hotStar > 0 ? s <= hotStar : s <= curRating);
            gr.GdiDrawText(filled ? '\u2605' : '\u2606', fStar, filled ? THEME.amber : THEME.textMuted, r.x, r.y, r.w, r.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            sx += 19;
        }

        sx += 10;
        const swapLabel = curReverse ? 'A/T SWAPPED' : 'SWAP A/T';
        const swW = Math.ceil(gr.CalcTextWidth(swapLabel, fMeta)) + 14;
        swapRect = { x: sx, y: rowY, w: swW, h: 20 };
        if (sx + swW < infoX + infoW) {
            drawBevelButton(
                gr,
                swapRect.x, swapRect.y, swapRect.w, swapRect.h,
                curReverse ? THEME.surfaceActive : (hotSwap ? THEME.surface3 : THEME.surface2),
                curReverse ? THEME.amber : (hotSwap ? THEME.textMuted : THEME.border),
                !!curReverse,
                curReverse ? THEME.amber : null
            );
            gr.GdiDrawText(swapLabel, fMeta, curReverse || hotSwap ? THEME.textPrimary : THEME.textSecondary, swapRect.x, swapRect.y, swapRect.w, swapRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
            sx += swW + 12;
        } else {
            swapRect = { x: 0, y: 0, w: 0, h: 0 };
        }

        if (lyricsStatus && sx + 70 < infoX + infoW) {
            gr.GdiDrawText('\u266B ' + lyricsStatus, fMeta, THEME.accent, sx, rowY, infoX + infoW - sx, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
    } else {
        swapRect = { x: 0, y: 0, w: 0, h: 0 };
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
    m.AppendMenuItem(0, 3, 'Configure Tuner Faceplate...');
    const idx = m.TrackPopupMenu(x, y);
    if (idx === 1) refreshNowPlaying(true);
    else if (idx === 2) { curReverse = curReverse ? 0 : 1; refreshNowPlaying(true); }
    else if (idx === 3) window.ShowConfigure();
    return true;
}

function on_playback_new_track() {
    curReverse = 0;
    refreshNowPlaying(false);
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

function on_playback_pause() {
    invalidateStaticCard();
    window.Repaint();
}

function on_playback_stop(reason) {
    if (reason === 2) return; // starting another track -> avoid STANDBY flash
    refreshNowPlaying(false);
}

function on_script_unload() {
    if (initRetryTimer) { clearTimeout(initRetryTimer); initRetryTimer = null; }
    staticCardBmp = null;
    staticCardDirty = true;
    pendingHttp.clear();
    pendingDownloads.clear();
    pendingImageLoads.clear();
}

refreshNowPlaying(true);
inStartupInit = false;
