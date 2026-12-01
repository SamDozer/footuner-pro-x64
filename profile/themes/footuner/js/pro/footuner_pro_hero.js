'use strict';

// FooTuner Pro x64 — Now Playing Hero Card + Dynamic Cover Art + Clean Radio Lyrics Bridge
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, RGB, RGBA, blendCol, withAlpha, makeFont,
    extractAccentColor, drawRoundedCard, drawBadgePill,
    findStation, initialsFromName, colorFromString, ensureDir, sanitizeFilename, cleanRadioMeta,
    LYRICS_DIR,
} = FT_PRO;

const userdata_folder = fb.FoobarPath + 'user-data\\';
const settings_file = userdata_folder + 'settings.ini';
const cover_cache_dir = userdata_folder + 'lastfm_cover\\';
const genius_token_file = userdata_folder + 'GeniusClientAccessToken.txt';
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
let accentCol = THEME.accent;
let reqToken = 0;
let lyricsStatus = '';
let hotStar = 0;
let hotSwap = false;
let starRects = [];
let swapRect = { x: 0, y: 0, w: 0, h: 0 };

// Subtle animated stereo spectrum visualizer bars (visual pulse when playing)
const BAR_COUNT = 18;
const barLevels = new Array(BAR_COUNT).fill(0.12);
const barTargets = new Array(BAR_COUNT).fill(0.12);
let animTimer = null;

const fEyebrow = makeFont(10, true);
const fTitle = makeFont(18, true);
const fArtist = makeFont(13, false);
const fMeta = makeFont(10, false);
const fTag = makeFont(10, false);
const fStar = makeFont(15, false);
const fInitial = makeFont(28, true);

function getLastFmKey() {
    try { return String(utils.ReadINI(settings_file, 'lastfm', 'apikey') || '').trim(); } catch (e) { return ''; }
}

function httpGetAsync(url, headers, cb) {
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

function downloadImageAsync(url, destPath, token) {
    if (!url || !/^https?:\/\//i.test(url)) return;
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
                        const bmp = gdi.Image(destPath);
                        if (bmp && bmp.Width > 20) {
                            coverImg = bmp;
                            accentCol = extractAccentColor(bmp);
                            window.Repaint();
                        }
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
                const dest = cover_cache_dir + 'hero_cover_' + (token % 4) + '.jpg';
                downloadImageAsync(hiRes, dest, token);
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
                    // Extract genre tags (handles array or single-object Last.fm response)
                    const rawTag = tr.toptags && tr.toptags.tag;
                    const arr = Array.isArray(rawTag) ? rawTag : (rawTag ? [rawTag] : []);
                    const tags = [];
                    for (let i = 0; i < arr.length && tags.length < 4; i++) {
                        if (arr[i] && arr[i].name) tags.push(String(arr[i].name));
                    }
                    if (tags.length) {
                        curTags = tags;
                        window.Repaint();
                    }
                    // Extract album artwork if non-blank
                    const imgs = tr.album && Array.isArray(tr.album.image) ? tr.album.image : [];
                    for (let k = imgs.length - 1; k >= 0; k--) {
                        const u = imgs[k] && imgs[k]['#text'];
                        if (u && /^https?:\/\//i.test(u) && !u.includes('2a96cbd8b46e442fc41c2b86b821562f')) {
                            foundArt = true;
                            downloadImageAsync(u, cover_cache_dir + 'hero_cover_' + (token % 4) + '.jpg', token);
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

    // Remove any stale timed .lrc for radio streams so it never displays out of sync!
    try {
        const fso = new ActiveXObject('Scripting.FileSystemObject');
        if (fso.FileExists(lrcPath)) fso.DeleteFile(lrcPath);
    } catch (e) {}

    if (utils.FileTest(txtPath, 'e')) {
        lyricsStatus = 'Lyrics Cached';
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
                window.Repaint();
            }
        } catch (e) {}
    });
}

function refreshNowPlaying() {
    const np = fb.GetNowPlaying();
    const token = ++reqToken;
    curStation = findStation(np);
    coverImg = null;
    logoImg = null;
    lyricsStatus = '';

    if (curStation && curStation.logo && utils.FileTest(curStation.logo, 'e')) {
        try { logoImg = gdi.Image(curStation.logo); } catch (e) { logoImg = null; }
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
        window.Repaint();
        return;
    }

    const rawArtist = fb.TitleFormat('[%artist%]').Eval() || '';
    const rawTitle = fb.TitleFormat('[%title%]').Eval() || '';
    const rev = curReverse || (curStation ? curStation.reverse : 0);
    curArtist = rev ? rawTitle : rawArtist;
    curTitle = rev ? rawArtist : rawTitle;
    if (!curTitle && curStation) curTitle = curStation.name;
    if (!curArtist && curStation) curArtist = curStation.genre || 'Internet Radio';

    curCodec = (fb.TitleFormat('[%codec%]').Eval() || (curStation ? curStation.format : '') || '').toUpperCase();
    curBitrate = fb.TitleFormat('[%bitrate%]').Eval() || (curStation ? curStation.bitrate : '') || '';
    const rVal = parseInt(fb.TitleFormat('[%rating%]').EvalWithMetadb(np) || '0', 10);
    curRating = isNaN(rVal) ? 0 : Math.max(0, Math.min(5, rVal));

    // Seed genre tags from station catalog until Last.fm updates them
    if (curStation && curStation.genre) {
        curTags = curStation.genre.split(/[\/,;]+/).map(s => s.trim()).filter(Boolean).slice(0, 3);
    } else {
        curTags = [];
    }

    // Check embedded/stream cover_url first
    const streamCover = fb.TitleFormat('[$info(cover_url)]').Eval() || '';
    if (streamCover && /^https?:\/\//i.test(streamCover)) {
        downloadImageAsync(streamCover, cover_cache_dir + 'hero_cover_' + (token % 4) + '.jpg', token);
    }
    if (curArtist && curTitle && curTitle !== (curStation && curStation.name)) {
        fetchLastFmMeta(curArtist, curTitle, token);
        const p = fb.TitleFormat('[%path%]').EvalWithMetadb(np) || '';
        if (/^https?:\/\//i.test(p)) {
            cacheCleanRadioLyrics(curArtist, curTitle, token);
        }
    }
    window.Repaint();
}

function startAnim() {
    if (animTimer) return;
    animTimer = setInterval(() => {
        if (!fb.IsPlaying || fb.IsPaused) {
            let any = false;
            for (let i = 0; i < BAR_COUNT; i++) {
                barLevels[i] *= 0.78;
                if (barLevels[i] > 0.04) any = true;
                else barLevels[i] = 0.04;
            }
            if (!any) {
                clearInterval(animTimer);
                animTimer = null;
            }
            window.Repaint();
            return;
        }
        const t = Date.now() * 0.004;
        for (let i = 0; i < BAR_COUNT; i++) {
            const wave = 0.35 + 0.32 * Math.sin(t + i * 0.55) + 0.25 * Math.cos(t * 1.7 + i * 1.15);
            barTargets[i] = Math.max(0.10, Math.min(0.95, wave * (0.65 + 0.35 * Math.random())));
            barLevels[i] += (barTargets[i] - barLevels[i]) * 0.32;
        }
        window.Repaint();
    }, 85);
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.canvas);
    if (ww < 120 || wh < 60) return;

    const pad = 10;
    const cardX = pad, cardY = pad - 2;
    const cardW = ww - pad * 2, cardH = wh - pad * 2 + 2;

    // 1. Dynamic dominant-color ambient hero card
    const tintLeft = blendCol(THEME.surface1, accentCol, fb.IsPlaying ? 0.16 : 0.04);
    gr.SetSmoothingMode(4);
    gr.FillRoundRect(cardX, cardY, cardW, cardH, 12, 12, THEME.surface1);
    gr.FillGradRect(cardX + 1, cardY + 1, Math.min(cardW - 2, 420), cardH - 2, 0, withAlpha(tintLeft, 210), withAlpha(THEME.surface1, 0));
    gr.DrawRoundRect(cardX, cardY, cardW - 1, cardH - 1, 12, 12, 1, THEME.border);

    // 2. Cover artwork box on left
    const artSize = Math.max(64, Math.min(cardH - 24, 148));
    const artX = cardX + 14;
    const artY = cardY + Math.floor((cardH - artSize) / 2);
    const activeArt = coverImg || logoImg;

    drawRoundedCard(gr, artX, artY, artSize, artSize, 10, THEME.surface2, THEME.border, 1);
    if (activeArt) {
        gr.SetInterpolationMode(7);
        gr.DrawImage(activeArt, artX + 2, artY + 2, artSize - 4, artSize - 4, 0, 0, activeArt.Width, activeArt.Height, 0, 255);
        gr.DrawRoundRect(artX, artY, artSize - 1, artSize - 1, 10, 10, 1, withAlpha(accentCol, 120));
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
        gr.DrawImage(logoImg, bx, by, bSz, bSz, 0, 0, logoImg.Width, logoImg.Height);
    }

    // 3. Right-hand animated audio level meter (only when wide enough)
    const showViz = cardW > 560;
    const vizW = showViz ? Math.min(200, Math.floor(cardW * 0.24)) : 0;
    const vizX = cardX + cardW - vizW - 16;

    // 4. Center metadata block
    const infoX = artX + artSize + 18;
    const infoW = Math.max(80, (showViz ? vizX - 16 : cardX + cardW - 16) - infoX);
    let cy = cardY + 14;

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
    const stMaxW = Math.max(40, infoW - (ex - infoX) - (metaRight ? 96 : 0));
    gr.GdiDrawText(stName, fMeta, THEME.textSecondary, ex, cy, stMaxW, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    if (metaRight && infoW > 240) {
        const mw = gr.CalcTextWidth(metaRight, fMeta) + 14;
        drawBadgePill(gr, metaRight, fMeta, infoX + infoW - mw, cy, 20, THEME.surface2, THEME.info, THEME.border);
    }
    cy += 26;

    // Track Title
    const titleStr = curTitle || (fb.IsPlaying ? stName : 'FooTuner Pro x64');
    gr.GdiDrawText(titleStr, fTitle, THEME.textPrimary, infoX, cy, infoW, 28, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    cy += 28;

    // Artist Subtitle
    const artistStr = curArtist || (fb.IsPlaying ? '' : '64-bit Modern Internet Radio Console');
    gr.GdiDrawText(artistStr, fArtist, THEME.textSecondary, infoX, cy, infoW, 22, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    cy += 28;

    // Genre Tag Chips row
    if (cy + 22 < cardY + cardH - 26 && curTags.length) {
        let tx = infoX;
        for (let i = 0; i < curTags.length; i++) {
            const tagTxt = curTags[i];
            const tw = Math.min(120, gr.CalcTextWidth(tagTxt, fTag) + 16);
            if (tx + tw > infoX + infoW) break;
            drawRoundedCard(gr, tx, cy, tw, 20, 10, THEME.surface2, THEME.borderSoft, 1);
            gr.GdiDrawText(tagTxt, fTag, THEME.textSecondary, tx + 6, cy, tw - 12, 20, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
            tx += tw + 6;
        }
        cy += 26;
    }

    // Bottom interactive row: 5-star Rating + Swap A<->T pill + Lyrics status
    const rowY = Math.min(cy + 2, cardY + cardH - 30);
    starRects = [];
    let sx = infoX;
    for (let s = 1; s <= 5; s++) {
        const r = { idx: s, x: sx, y: rowY, w: 20, h: 22 };
        starRects.push(r);
        const filled = (hotStar > 0 ? s <= hotStar : s <= curRating);
        gr.GdiDrawText(filled ? '\u2605' : '\u2606', fStar, filled ? THEME.amber : THEME.textMuted, r.x, r.y, r.w, r.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        sx += 20;
    }

    sx += 12;
    const swapLabel = curReverse ? 'A\u21C4T Swapped' : 'Swap A/T';
    const swW = gr.CalcTextWidth(swapLabel, fTag) + 16;
    swapRect = { x: sx, y: rowY + 1, w: swW, h: 20 };
    if (sx + swW < infoX + infoW) {
        drawRoundedCard(gr, swapRect.x, swapRect.y, swapRect.w, swapRect.h, 6,
            curReverse ? withAlpha(THEME.info, 40) : (hotSwap ? THEME.surface3 : THEME.surface2),
            curReverse || hotSwap ? THEME.info : THEME.border, 1);
        gr.GdiDrawText(swapLabel, fTag, curReverse || hotSwap ? THEME.textPrimary : THEME.textSecondary, swapRect.x, swapRect.y, swapRect.w, swapRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        sx += swW + 10;
    }

    if (lyricsStatus && sx + 80 < infoX + infoW) {
        gr.GdiDrawText('\u266B ' + lyricsStatus, fTag, THEME.accent, sx, rowY + 1, infoX + infoW - sx, 20, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    // 5. Right Stereo Spectrum Meter Card
    if (showViz && vizW >= 110) {
        const vY = cardY + 18;
        const vH = cardH - 36;
        drawRoundedCard(gr, vizX, vY, vizW, vH, 10, THEME.canvas, THEME.borderSoft, 1);
        gr.GdiDrawText(isLive ? 'STEREO SIGNAL' : 'AUDIO MONITOR', fEyebrow, THEME.textMuted, vizX + 10, vY + 6, vizW - 20, 16, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

        const innerX = vizX + 12;
        const innerW = vizW - 24;
        const innerBottom = vY + vH - 12;
        const maxBarH = Math.max(20, vH - 38);
        const gap = 3;
        const barW = Math.max(3, Math.floor((innerW - gap * (BAR_COUNT - 1)) / BAR_COUNT));
        for (let b = 0; b < BAR_COUNT; b++) {
            const bh = Math.max(4, Math.round(maxBarH * barLevels[b]));
            const bx = innerX + b * (barW + gap);
            const by = innerBottom - bh;
            const col = barLevels[b] > 0.78 ? THEME.amber : (barLevels[b] > 0.45 ? accentCol : blendCol(THEME.surface3, accentCol, 0.55));
            const br = Math.max(0, Math.min(2, Math.floor((Math.min(barW, bh) - 2) / 2)));
            if (br >= 1) gr.FillRoundRect(bx, by, barW, bh, br, br, col);
            else gr.FillSolidRect(bx, by, barW, bh, col);
        }
    }
}

function on_mouse_move(x, y) {
    let nextStar = 0;
    for (let i = 0; i < starRects.length; i++) {
        const r = starRects[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { nextStar = r.idx; break; }
    }
    const nextSwap = (x >= swapRect.x && x <= swapRect.x + swapRect.w && y >= swapRect.y && y <= swapRect.y + swapRect.h);
    if (nextStar !== hotStar || nextSwap !== hotSwap) {
        hotStar = nextStar;
        hotSwap = nextSwap;
        window.SetCursor((hotStar || hotSwap) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (hotStar || hotSwap) {
        hotStar = 0;
        hotSwap = false;
        window.Repaint();
    }
}

function on_mouse_lbtn_up(x, y) {
    if (hotStar > 0) {
        const np = fb.GetNowPlaying();
        if (np) {
            const nextVal = (hotStar === curRating) ? 0 : hotStar;
            curRating = nextVal;
            try {
                fb.RunContextCommandWithMetadb('Playback Statistics/Rating/' + (nextVal ? String(nextVal) : '<not set>'), np);
            } catch (e) {}
            window.Repaint();
        }
        return;
    }
    if (hotSwap) {
        curReverse = curReverse ? 0 : 1;
        refreshNowPlaying();
    }
}

function on_mouse_rbtn_up(x, y) {
    const m = window.CreatePopupMenu();
    m.AppendMenuItem(0, 1, 'Refresh Cover Art & Lyrics');
    m.AppendMenuItem(curReverse ? 8 : 0, 2, 'Swap Stream Artist / Title');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Configure Hero Panel...');
    const idx = m.TrackPopupMenu(x, y);
    if (idx === 1) refreshNowPlaying();
    else if (idx === 2) { curReverse = curReverse ? 0 : 1; refreshNowPlaying(); }
    else if (idx === 3) window.ShowConfigure();
    return true;
}

function on_playback_new_track() {
    curReverse = 0;
    refreshNowPlaying();
    startAnim();
}

function on_playback_dynamic_info_track() {
    refreshNowPlaying();
}

function on_playback_dynamic_info() {
    const np = fb.GetNowPlaying();
    if (np) {
        curCodec = (fb.TitleFormat('[%codec%]').Eval() || curCodec).toUpperCase();
        curBitrate = fb.TitleFormat('[%bitrate%]').Eval() || curBitrate;
        window.Repaint();
    }
}

function on_playback_pause() { window.Repaint(); }
function on_playback_stop() { refreshNowPlaying(); }

refreshNowPlaying();
if (fb.IsPlaying && !fb.IsPaused) startAnim();
