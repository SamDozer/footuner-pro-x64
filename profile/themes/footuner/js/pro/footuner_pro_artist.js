'use strict';

// FooTuner Pro x64 -- Native Dark Artist Biography Panel (Zero Last.fm Pro Paywall)
// Fetches HD artist photo (Deezer), biography (Wikipedia REST), and origin/active/genres (MusicBrainz)
// Syncs with both ICY radio tags and live-API / Shazam identified tracks from Hero.
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_RIGHT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    THEME, scalePx, makeFont, makeMonoFont, applyThemePreset,
    safePushClip, safePopClip, createFittedBitmap, drawBitmapFit, evalTF,
    findStation, ensureDir, sanitizeFilename, cleanRadioMeta, openUrlExternal, youtubeSearchUrl, openSpotifySearch,
    splitIcyArtistTitle, isStationNameArtist, formatCompactCount,
    addWatchEntry, removeWatchEntry, matchWatchlist, ARTIST_CACHE_DIR,
} = FT_PRO;

const HEADER_H = scalePx(44);
const PAD = scalePx(14);
const LINE_H = scalePx(20);
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const UA = 'FooTunerPro/2.13 (https://github.com/SamDozer/footuner-pro-x64)';

ensureDir(ARTIST_CACHE_DIR);

const fSec = makeMonoFont(11, true);
const fSrc = makeMonoFont(10.5, true);
const fName = makeFont(14, true);
const fMeta = makeFont(11, false);
const fGenres = makeFont(11, true);
const fBody = makeFont(11.5, false);

let ww = 0, wh = 0;
let scrollY = 0;
let reqToken = 0;
let curArtistName = '';
let curArtistKey = '';
let artistState = 'idle'; // idle | loading | ready | missing
let bioData = {
    name: '',
    bio: '',
    wikiUrl: '',
    genres: [],
    origin: '',
    active: '',
    fans: '',
    photoUrl: '',
    photoPath: '',
    sources: [],
};
let photoBmp = null;
let photoScaled = null;
let photoScaledBox = 0;
let wrappedBio = [];
let wrapKey = '';
let contentH = 0;

const pendingHttp = new Map();
const pendingDownloads = new Map();
const pendingImages = new Map();
let activeSyncHttpCb = null;
let activeSyncImageCb = null;
let inStartupInit = true;
let initRetryTimer = null;

function scheduleInitRetry() {
    if (initRetryTimer) return;
    initRetryTimer = setTimeout(() => {
        initRetryTimer = null;
        inStartupInit = false;
        if (curArtistName) {
            loadArtist(curArtistName, true);
        } else {
            syncFromNowPlaying();
            try { window.NotifyOthers('footuner_artist_ask', '1'); } catch (e) {}
        }
    }, 80);
}

function pruneMap(m, max) {
    while (m.size > max) m.delete(m.keys().next().value);
}

function httpGetAsync(url, headers, cb) {
    const hdrObj = Object.assign({ 'User-Agent': UA }, headers || {});
    try {
        if (typeof utils.HTTPRequestAsync === 'function') {
            let handledSync = false;
            const prev = activeSyncHttpCb;
            activeSyncHttpCb = (st, body) => { handledSync = true; cb(st, body); };
            let taskId = -1;
            try {
                taskId = utils.HTTPRequestAsync(0, url, JSON.stringify(hdrObj));
            } finally {
                activeSyncHttpCb = prev;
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
        let xhr;
        try { xhr = new ActiveXObject('MSXML2.ServerXMLHTTP.6.0'); } catch (err) { xhr = new ActiveXObject('Microsoft.XMLHTTP'); }
        xhr.open('GET', url, true);
        for (const k of Object.keys(hdrObj)) {
            try { xhr.setRequestHeader(k, hdrObj[k]); } catch (e) {}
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

function applyPhoto(bmp, token) {
    if (token !== reqToken || !bmp || bmp.Width <= 20) return;
    photoBmp = bmp;
    photoScaled = null;
    photoScaledBox = 0;
    window.Repaint();
}

function loadPhotoAsync(filePath, token) {
    if (!filePath) return;
    try {
        if (typeof gdi.LoadImageAsync === 'function') {
            let handledSync = false;
            const prev = activeSyncImageCb;
            activeSyncImageCb = (img) => { handledSync = true; applyPhoto(img, token); };
            let cookie = -1;
            try {
                cookie = gdi.LoadImageAsync(window.ID, filePath);
            } finally {
                activeSyncImageCb = prev;
            }
            if (handledSync) return;
            if (typeof cookie === 'number' && cookie >= 0) {
                pruneMap(pendingImages, 16);
                pendingImages.set(cookie, { token: token });
                return;
            }
        }
    } catch (e) {}
    try {
        applyPhoto(gdi.Image(filePath), token);
    } catch (e) {}
}

function downloadPhotoAsync(url, destPath, token) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    try {
        if (typeof utils.DownloadFileAsync === 'function') {
            pruneMap(pendingDownloads, 16);
            pendingDownloads.set(destPath.toLowerCase(), { token: token, destPath: destPath });
            utils.DownloadFileAsync(url, destPath);
            return;
        }
    } catch (e) {
        pendingDownloads.delete(destPath.toLowerCase());
    }
    try {
        const xhr = new ActiveXObject('Microsoft.XMLHTTP');
        xhr.open('GET', url, true);
        let done = false;
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                if (token !== reqToken || xhr.status !== 200) return;
                try {
                    const stm = new ActiveXObject('ADODB.Stream');
                    stm.Open(); stm.Type = 1;
                    stm.Write(xhr.responseBody);
                    stm.Position = 0;
                    stm.SaveToFile(destPath, 2);
                    stm.Close();
                    loadPhotoAsync(destPath, token);
                } catch (e) {}
            }
        };
        xhr.send();
    } catch (e) {}
}

function cachePathsFor(artist) {
    const stem = sanitizeFilename(artist).toLowerCase() || 'artist';
    return {
        json: ARTIST_CACHE_DIR + stem + '.json',
        img: ARTIST_CACHE_DIR + stem + '.jpg',
    };
}

function saveArtistCache(artist, data) {
    try {
        ensureDir(ARTIST_CACHE_DIR);
        const paths = cachePathsFor(artist);
        utils.WriteTextFile(paths.json, JSON.stringify(Object.assign({}, data, { cachedAt: Date.now() }), null, 2), false);
    } catch (e) {}
}

function loadArtistCache(artist) {
    try {
        const paths = cachePathsFor(artist);
        if (!utils.FileTest(paths.json, 'e')) return null;
        const raw = String(utils.ReadTextFile(paths.json) || '').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.name) return null;
        if (parsed.cachedAt && (Date.now() - Number(parsed.cachedAt)) > CACHE_TTL_MS) return null;
        return parsed;
    } catch (e) {
        return null;
    }
}

function addSource(tag) {
    if (tag && bioData.sources.indexOf(tag) === -1) bioData.sources.push(tag);
}

function primaryArtistQuery(raw) {
    const cleaned = cleanRadioMeta(raw) || String(raw || '').trim();
    return cleaned.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)[0].trim() || cleaned;
}

function fetchDeezerArtist(artist, token) {
    const url = 'https://api.deezer.com/search/artist?q=' + encodeURIComponent(artist) + '&limit=3';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const j = JSON.parse(body);
            const arr = (j && Array.isArray(j.data)) ? j.data : [];
            const low = artist.toLowerCase();
            const hit = arr.find((a) => a && a.name && a.name.toLowerCase() === low) || arr[0];
            if (!hit) return;
            const fans = formatCompactCount(hit.nb_fan);
            if (fans) bioData.fans = fans + ' fans';
            const pic = String(hit.picture_xl || hit.picture_big || hit.picture_medium || '').trim();
            if (pic && /^https?:\/\//i.test(pic)) {
                const paths = cachePathsFor(artist);
                bioData.photoUrl = pic;
                bioData.photoPath = paths.img;
                downloadPhotoAsync(pic, paths.img, token);
            }
            addSource('DEEZER');
            saveArtistCache(artist, bioData);
            window.Repaint();
        } catch (e) {}
    });
}

function wikiTitleMatchesArtist(wikiTitle, artist) {
    const norm = (s) => {
        let t = String(s || '');
        try { if (typeof t.normalize === 'function') t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
        return t.toLowerCase().replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    };
    const wt = norm(wikiTitle);
    const wa = norm(artist);
    if (!wt || !wa) return false;
    if (wt === wa) return true;
    if (wa.length >= 4 && (wt.indexOf(wa) !== -1 || wa.indexOf(wt) !== -1)) return true;
    return false;
}

function fetchWikipediaSummary(titleSlug, artist, token, allowFallback) {
    const url = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(titleSlug.replace(/\s+/g, '_'));
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken) return;
        if (st === 200 && body) {
            try {
                const j = JSON.parse(body);
                const isDisambig = j && j.type === 'disambiguation';
                const extract = String((j && j.extract) || '').trim();
                const resTitle = String((j && j.title) || titleSlug);
                if (!isDisambig && extract.length >= 40 && wikiTitleMatchesArtist(resTitle, artist)) {
                    bioData.bio = extract;
                    bioData.wikiUrl = String((j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '').trim();
                    addSource('WIKIPEDIA');
                    artistState = 'ready';
                    wrapKey = '';
                    saveArtistCache(artist, bioData);
                    window.Repaint();
                    return;
                }
            } catch (e) {}
        }
        if (allowFallback) {
            const searchUrl = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch='
                + encodeURIComponent('"' + artist + '" musician OR band OR singer')
                + '&format=json&srlimit=3';
            httpGetAsync(searchUrl, null, (sst, sbody) => {
                if (token !== reqToken) return;
                try {
                    const sj = (sst === 200 && sbody) ? JSON.parse(sbody) : null;
                    const hits = (sj && sj.query && Array.isArray(sj.query.search)) ? sj.query.search : [];
                    const matched = hits.find((h) => h && h.title && h.title.toLowerCase() !== titleSlug.toLowerCase() && wikiTitleMatchesArtist(h.title, artist));
                    if (matched) {
                        fetchWikipediaSummary(matched.title, artist, token, false);
                        return;
                    }
                } catch (e) {}
                if (!bioData.bio && artistState === 'loading') {
                    artistState = (bioData.origin || bioData.genres.length || photoBmp) ? 'ready' : 'missing';
                    window.Repaint();
                }
            });
        } else if (!bioData.bio && artistState === 'loading') {
            artistState = (bioData.origin || bioData.genres.length || photoBmp) ? 'ready' : 'missing';
            window.Repaint();
        }
    });
}

function fetchMusicBrainzArtist(artist, token) {
    const url = 'https://musicbrainz.org/ws/2/artist/?query=' + encodeURIComponent('artist:"' + artist + '"') + '&fmt=json&limit=3';
    httpGetAsync(url, null, (st, body) => {
        if (token !== reqToken || st !== 200 || !body) return;
        try {
            const j = JSON.parse(body);
            const arr = (j && Array.isArray(j.artists)) ? j.artists : [];
            const low = artist.toLowerCase();
            const hit = arr.find((a) => a && a.name && a.name.toLowerCase() === low) || arr[0];
            if (!hit) return;
            const beginArea = hit['begin-area'] && hit['begin-area'].name ? String(hit['begin-area'].name).trim() : '';
            const area = hit.area && hit.area.name ? String(hit.area.name).trim() : '';
            if (beginArea && area && beginArea.toLowerCase() !== area.toLowerCase()) {
                bioData.origin = beginArea + ', ' + area;
            } else {
                bioData.origin = beginArea || area || '';
            }
            const ls = hit['life-span'] || {};
            const startY = String(ls.begin || '').slice(0, 4);
            const endY = String(ls.end || '').slice(0, 4);
            if (/^\d{4}$/.test(startY)) {
                bioData.active = /^\d{4}$/.test(endY) ? (startY + '\u2013' + endY) : (startY + '\u2013present');
            }
            const rawTags = Array.isArray(hit.tags) ? hit.tags.slice() : [];
            rawTags.sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0));
            const genres = [];
            for (let i = 0; i < rawTags.length && genres.length < 5; i++) {
                const tn = String((rawTags[i] && rawTags[i].name) || '').trim();
                if (tn) genres.push(tn.replace(/\b\w/g, (c) => c.toUpperCase()));
            }
            if (genres.length) bioData.genres = genres;
            addSource('MB');
            if (artistState === 'loading') artistState = 'ready';
            saveArtistCache(artist, bioData);
            window.Repaint();
        } catch (e) {}
    });
}

function loadArtist(rawArtist, forceRefresh) {
    const clean = primaryArtistQuery(rawArtist);
    if (!clean) {
        reqToken++;
        curArtistName = '';
        curArtistKey = '';
        artistState = 'idle';
        photoBmp = null;
        photoScaled = null;
        wrappedBio = [];
        wrapKey = '';
        scrollY = 0;
        window.Repaint();
        return;
    }
    const key = clean.toLowerCase();
    if (!forceRefresh && key === curArtistKey && artistState !== 'idle') return;

    reqToken++;
    const token = reqToken;
    curArtistName = clean;
    curArtistKey = key;
    scrollY = 0;
    photoBmp = null;
    photoScaled = null;
    photoScaledBox = 0;
    wrappedBio = [];
    wrapKey = '';

    if (!forceRefresh) {
        const cached = loadArtistCache(clean);
        if (cached) {
            bioData = {
                name: cached.name || clean,
                bio: String(cached.bio || ''),
                wikiUrl: String(cached.wikiUrl || ''),
                genres: Array.isArray(cached.genres) ? cached.genres : [],
                origin: String(cached.origin || ''),
                active: String(cached.active || ''),
                fans: String(cached.fans || ''),
                photoUrl: String(cached.photoUrl || ''),
                photoPath: String(cached.photoPath || ''),
                sources: Array.isArray(cached.sources) ? cached.sources : [],
            };
            artistState = (bioData.bio || bioData.origin || bioData.genres.length) ? 'ready' : 'missing';
            if (bioData.photoPath && utils.FileTest(bioData.photoPath, 'e')) {
                loadPhotoAsync(bioData.photoPath, token);
            } else if (bioData.photoUrl) {
                downloadPhotoAsync(bioData.photoUrl, cachePathsFor(clean).img, token);
            }
            window.Repaint();
            return;
        }
    }

    artistState = 'loading';
    bioData = { name: clean, bio: '', wikiUrl: '', genres: [], origin: '', active: '', fans: '', photoUrl: '', photoPath: '', sources: [] };
    window.Repaint();

    fetchDeezerArtist(clean, token);
    fetchWikipediaSummary(clean, clean, token, true);
    fetchMusicBrainzArtist(clean, token);
}

function syncFromNowPlaying() {
    const np = fb.GetNowPlaying();
    if (!np || !fb.IsPlaying) {
        loadArtist('', false);
        return;
    }
    const st = findStation(np);
    let artist = evalTF('[%artist%]').trim();
    const title = evalTF('[%title%]').trim();
    if (!artist && title) {
        artist = splitIcyArtistTitle('', title, st ? st.name : '').artist;
    }
    if (artist && st && isStationNameArtist(artist, st.name)) artist = '';
    if (artist) loadArtist(artist, false);
}

function wrapLines(gr, text, font, width) {
    const out = [];
    for (const para of String(text || '').replace(/\r/g, '').split('\n')) {
        const words = para.split(/\s+/).filter(Boolean);
        if (!words.length) { out.push(''); continue; }
        let line = '';
        for (const w of words) {
            const next = line ? line + ' ' + w : w;
            if (line && gr.CalcTextWidth(next, font) > width) {
                out.push(line);
                line = w;
            } else {
                line = next;
            }
        }
        out.push(line);
    }
    return out;
}

function clampScroll() {
    const viewH = Math.max(0, wh - HEADER_H);
    const maxS = Math.max(0, contentH - viewH);
    scrollY = Math.max(0, Math.min(maxS, scrollY));
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    clampScroll();
}

const panelScroll = FT_PRO.createScrollbar(value => {
    scrollY = value;
});

function on_paint(gr) {
    panelScroll.reset();
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;

    gr.SetSmoothingMode(0);
    const srcText = bioData.sources.length ? bioData.sources.join(' \u00B7 ') : '';
    const srcW = srcText && ww >= scalePx(170) ? Math.min(scalePx(140), Math.ceil(gr.CalcTextWidth(srcText, fSrc)) + 8) : 0;
    const headW = Math.max(20, ww - srcW - 24);
    gr.GdiDrawText('ARTIST', fSec, THEME.textSecondary, 12, scalePx(10), headW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    if (srcW > 0) {
        gr.GdiDrawText(srcText, fSrc, THEME.amber, ww - srcW - 10, scalePx(10), srcW, scalePx(24), DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    }
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;
    const textW = Math.max(20, ww - PAD * 2 - 8);
    const one = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;

    if (artistState === 'idle') {
        gr.GdiDrawText('Artist biography appears once a track plays.', fMeta, THEME.textSecondary, PAD, HEADER_H + PAD, textW, LINE_H, one);
        gr.GdiDrawText('Works with ICY tags, live APIs & Shazam ID.', fMeta, THEME.textMuted, PAD, HEADER_H + PAD + LINE_H, textW, LINE_H, one);
        contentH = 0;
        return;
    }

    const bioKey = textW + '|' + bioData.bio;
    if (bioKey !== wrapKey) {
        wrappedBio = bioData.bio ? wrapLines(gr, bioData.bio, fBody, textW) : [];
        wrapKey = bioKey;
    }

    const photoBox = photoBmp ? Math.max(scalePx(72), Math.min(textW, scalePx(200), Math.floor(viewH * 0.42))) : 0;
    if (photoBmp && photoBox > 0 && (!photoScaled || Math.abs(photoScaledBox - photoBox) >= 8)) {
        photoScaled = createFittedBitmap(photoBmp, photoBox, photoBox);
        photoScaledBox = photoBox;
    }

    const facts = [];
    if (bioData.origin) facts.push('Origin: ' + bioData.origin);
    if (bioData.active) facts.push('Active: ' + bioData.active);
    if (bioData.fans) facts.push(bioData.fans);
    const genresStr = bioData.genres.join(' \u00B7 ');
    const factsStr = facts.join(' \u00B7 ');
    const isWatched = !!(curArtistName && matchWatchlist(curArtistName, ''));

    // Measure total scrollable content height
    let measureY = PAD;
    if (photoBox > 0) measureY += photoBox + scalePx(12);
    measureY += scalePx(28) + scalePx(8); // Artist name + divider
    if (genresStr) measureY += LINE_H;
    if (factsStr) measureY += LINE_H;
    if (genresStr || factsStr) measureY += scalePx(8);
    if (wrappedBio.length) measureY += wrappedBio.length * LINE_H;
    else measureY += LINE_H;
    contentH = measureY + PAD;
    clampScroll();

    const clipped = safePushClip(gr, 0, HEADER_H, ww, viewH);
    try {
        let y = HEADER_H + PAD - scrollY;
        if (photoBox > 0 && photoScaled) {
            const px = PAD + Math.floor((textW - photoBox) / 2);
            gr.FillSolidRect(px, y, photoBox, photoBox, THEME.canvas);
            drawBitmapFit(gr, photoScaled, px + 1, y + 1, photoBox - 2, photoBox - 2);
            gr.DrawRect(px, y, photoBox - 1, photoBox - 1, 1, THEME.border);
            y += photoBox + scalePx(12);
        }

        const heading = (bioData.name || curArtistName).toUpperCase() + (isWatched ? '  \u2605' : '');
        gr.GdiDrawText(heading, fName, isWatched ? THEME.amber : THEME.textPrimary, PAD, y, textW, scalePx(24), one);
        y += scalePx(28);
        gr.FillSolidRect(PAD, y, textW, 1, THEME.borderSoft);
        y += scalePx(8);

        if (genresStr) {
            gr.GdiDrawText(genresStr, fGenres, THEME.accent, PAD, y, textW, LINE_H, one);
            y += LINE_H;
        }
        if (factsStr) {
            gr.GdiDrawText(factsStr, fMeta, THEME.textMuted, PAD, y, textW, LINE_H, one);
            y += LINE_H;
        }
        if (genresStr || factsStr) y += scalePx(8);

        if (wrappedBio.length) {
            for (const line of wrappedBio) {
                if (y + LINE_H >= HEADER_H && y <= wh) {
                    gr.GdiDrawText(line, fBody, THEME.textSecondary, PAD, y, textW, LINE_H, one);
                }
                y += LINE_H;
            }
        } else if (artistState === 'loading') {
            gr.GdiDrawText('Loading artist biography...', fMeta, THEME.textMuted, PAD, y, textW, LINE_H, one);
        } else {
            gr.GdiDrawText('No biography found for this artist.', fMeta, THEME.textMuted, PAD, y, textW, LINE_H, one);
        }
    } finally {
        if (clipped) safePopClip(gr, clipped);
    }

    if (contentH > viewH) {
        panelScroll.draw(gr, ww, HEADER_H, viewH, viewH, contentH, scrollY);
    }
}

function on_mouse_move(x, y) {
    if (panelScroll.move(x, y)) return;
}

function on_mouse_lbtn_down(x, y) {
    if (panelScroll.down(x, y)) return;
}

function on_mouse_lbtn_up(x, y) {
    if (panelScroll.up()) return;
}

function on_mouse_leave() {
    panelScroll.up();
}

function on_mouse_wheel(step) {
    scrollY -= step * LINE_H * 3;
    clampScroll();
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const m = FT_MENU.create();
    const hasArtist = !!curArtistName;
    const watched = hasArtist ? matchWatchlist(curArtistName, '') : '';
    m.AppendMenuItem(bioData.wikiUrl ? 0 : 1, 1, 'Open on Wikipedia');
    m.AppendMenuItem(hasArtist ? 0 : 1, 2, 'Search Artist on YouTube');
    m.AppendMenuItem(hasArtist ? 0 : 1, 7, 'Search Artist on Spotify');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(hasArtist ? 0 : 1, 3, watched ? ('Unwatch "' + watched + '"') : ('Watch Artist "' + curArtistName + '" (Alert)'));
    m.AppendMenuItem(bioData.bio ? 0 : 1, 4, 'Copy Biography');
    m.AppendMenuItem(hasArtist ? 0 : 1, 5, 'Refresh Artist Info');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 6, 'Configure Artist Panel...');
    m.show(x, y, '', (c) => {
    if (c === 1 && bioData.wikiUrl) openUrlExternal(bioData.wikiUrl);
    else if (c === 2 && hasArtist) openUrlExternal(youtubeSearchUrl(curArtistName, ''));
    else if (c === 7 && hasArtist) openSpotifySearch(curArtistName, '');
    else if (c === 3 && hasArtist) {
        if (watched) {
            removeWatchEntry(watched);
            try { window.NotifyOthers('notify', 'Removed watch: ' + watched); } catch (e) {}
        } else {
            addWatchEntry(curArtistName);
            try { window.NotifyOthers('notify', 'Watching artist: ' + curArtistName); } catch (e) {}
        }
        window.Repaint();
    } else if (c === 4 && bioData.bio) {
        try { utils.SetClipboardText(bioData.name + '\r\n\r\n' + bioData.bio); } catch (e) {}
    } else if (c === 5 && hasArtist) {
        loadArtist(curArtistName, true);
    } else if (c === 6) {
        window.ShowConfigure();
    }
    });
    return true;
}

function on_http_request_done(taskId, success, responseText, status) {
    const st = success ? (status || 200) : (status || 0);
    if (activeSyncHttpCb) { activeSyncHttpCb(st, responseText || ''); return; }
    const cb = pendingHttp.get(taskId);
    if (!cb) return;
    pendingHttp.delete(taskId);
    cb(st, responseText || '');
}

function on_download_file_done(filePath, success) {
    if (!filePath) return;
    const key = String(filePath).toLowerCase();
    const rec = pendingDownloads.get(key);
    if (!rec) return;
    pendingDownloads.delete(key);
    if (!success || rec.token !== reqToken) return;
    loadPhotoAsync(rec.destPath, rec.token);
}

function on_load_image_done(cookie, image) {
    if (activeSyncImageCb) { activeSyncImageCb(image); return; }
    const rec = pendingImages.get(cookie);
    if (!rec) return;
    pendingImages.delete(cookie);
    applyPhoto(image, rec.token);
}

function on_playback_new_track() { syncFromNowPlaying(); }
function on_playback_dynamic_info_track() { syncFromNowPlaying(); }
function on_playback_stop(reason) { if (reason !== 2) loadArtist('', false); }

function on_notify_data(name, info) {
    if (name === 'footuner_backup') { FT_PRO.noteBackup(info); return; }
    if (name === 'footuner_watchlist_changed') {
        window.Repaint();
        return;
    }
    if (name === 'footuner_theme_changed') {
        applyThemePreset(info, false);
        window.Repaint();
        return;
    }
    if (name !== 'footuner_identified_track' || !info) return;
    try {
        const data = (typeof info === 'string') ? JSON.parse(info) : info;
        if (data && data.artist) loadArtist(data.artist, false);
    } catch (e) {}
}

function on_script_unload() {
    if (initRetryTimer) { clearTimeout(initRetryTimer); initRetryTimer = null; }
    pendingHttp.clear();
    pendingDownloads.clear();
    pendingImages.clear();
}

syncFromNowPlaying();
inStartupInit = false;
setTimeout(() => {
    if (!curArtistName) syncFromNowPlaying();
    try { window.NotifyOthers('footuner_artist_ask', '1'); } catch (e) {}
}, 80);

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'artist', host: true });
