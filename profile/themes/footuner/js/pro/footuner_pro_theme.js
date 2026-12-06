'use strict';

// FooTuner Pro x64 — Shared OLED Dark Audio Design System & Station Catalog Helpers
// Attribution: Inspired by smoralis/footuner (zeremy) and modern foobar2000 dark UIs

const FT_PRO = (function () {
    // Eliminate GDI background-erase flicker across all opaque FooTuner Pro panels
    try {
        if (typeof window !== 'undefined') window.EraseOnRepaint = false;
    } catch (e) {}

    const DT_LEFT = 0x00000000;
    const DT_CENTER = 0x00000001;
    const DT_RIGHT = 0x00000002;
    const DT_VCENTER = 0x00000004;
    const DT_WORDBREAK = 0x00000010;
    const DT_SINGLELINE = 0x00000020;
    const DT_NOPREFIX = 0x00000800;
    const DT_END_ELLIPSIS = 0x00008000;

    const IDC_ARROW = 32512;
    const IDC_HAND = 32649;

    const MF_STRING = 0x00000000;
    const MF_CHECKED = 0x00000008;
    const MF_SEPARATOR = 0x00000800;

    function RGB(r, g, b) {
        return (0xFF000000 | ((r & 0xFF) << 16) | ((g & 0xFF) << 8) | (b & 0xFF)) >>> 0;
    }

    function RGBA(r, g, b, a) {
        return (((a & 0xFF) << 24) | ((r & 0xFF) << 16) | ((g & 0xFF) << 8) | (b & 0xFF)) >>> 0;
    }

    function blendCol(c1, c2, f) {
        const t = Math.max(0, Math.min(1, f));
        const r1 = (c1 >> 16) & 0xFF, g1 = (c1 >> 8) & 0xFF, b1 = c1 & 0xFF;
        const r2 = (c2 >> 16) & 0xFF, g2 = (c2 >> 8) & 0xFF, b2 = c2 & 0xFF;
        return RGB(
            Math.round(r1 + t * (r2 - r1)),
            Math.round(g1 + t * (g2 - g1)),
            Math.round(b1 + t * (b2 - b1))
        );
    }

    function withAlpha(col, alpha) {
        return (((alpha & 0xFF) << 24) | (col & 0x00FFFFFF)) >>> 0;
    }

    // OLED Dark Audio Tokens (WCAG 2.2 AA verified contrast ratios)
    const THEME = {
        canvas: RGB(13, 16, 23),        // #0d1017
        surface1: RGB(19, 23, 34),      // #131722
        surface2: RGB(26, 32, 48),      // #1a2030
        surface3: RGB(35, 43, 62),      // #232b3e
        surfaceActive: RGB(28, 38, 56), // #1c2638
        border: RGB(40, 49, 70),        // #283146
        borderSoft: RGB(30, 38, 54),    // #1e2636
        textPrimary: RGB(241, 245, 249),// #f1f5f9 (contrast >15:1)
        textSecondary: RGB(148, 163, 184), // #94a3b8 (contrast >6.5:1)
        textMuted: RGB(100, 116, 139),  // #64748b
        accent: RGB(34, 197, 94),       // #22c55e (Audio Play Green)
        accentDim: RGB(22, 163, 74),    // #16a34a
        accentSoft: RGBA(34, 197, 94, 38),
        amber: RGB(245, 158, 11),       // #f59e0b (Gold star rating)
        danger: RGB(239, 68, 68),       // #ef4444 (REC indicator)
        info: RGB(56, 189, 248),        // #38bdf8 (Stream metadata badge)
        white: RGB(255, 255, 255),
        black: RGB(0, 0, 0),
    };

    const FONT_FAMILY = 'Segoe UI';
    const MONO_FAMILY = 'Consolas';

    function makeFont(size, bold) {
        return gdi.Font(FONT_FAMILY, size, bold ? 1 : 0);
    }

    function makeMonoFont(size, bold) {
        return gdi.Font(MONO_FAMILY, size, bold ? 1 : 0);
    }

    // Tactile vintage Hi-Fi receiver hardware push-button (crisp 2px bevel, zero SaaS pill bloat)
    function drawBevelButton(gr, x, y, w, h, fillCol, borderCol, pressed, ledCol) {
        if (w <= 2 || h <= 2) return;
        gr.SetSmoothingMode(0);
        gr.FillSolidRect(x, y, w, h, fillCol);
        if (w > 4 && h > 4) {
            // Subtle machined top highlight / bottom shadow (inverted when pressed)
            const topEdge = pressed ? RGBA(0, 0, 0, 90) : RGBA(255, 255, 255, 22);
            const botEdge = pressed ? RGBA(255, 255, 255, 16) : RGBA(0, 0, 0, 80);
            gr.FillSolidRect(x + 1, y + 1, w - 2, 1, topEdge);
            gr.FillSolidRect(x + 1, y + h - 2, w - 2, 1, botEdge);
        }
        if (ledCol !== null && ledCol !== undefined && w > 8 && h > 6) {
            gr.FillSolidRect(x + 3, y + 2, w - 6, 2, ledCol);
        }
        if (borderCol !== null && borderCol !== undefined) {
            gr.DrawRect(x, y, w - 1, h - 1, 1, borderCol);
        }
    }

    // Deterministic vintage FM dial frequency (88.1 .. 107.9 MHz, odd tenths) per station
    function stationFrequency(station) {
        const key = String((station && (station.url || station.name)) || '');
        if (!key) return null;
        let h = 0;
        for (let i = 0; i < key.length; i++) h = ((h << 5) - h + key.charCodeAt(i)) | 0;
        const step = Math.abs(h) % 100; // 0..99 -> 88.1 .. 107.9 (odd tenths)
        const mhz = 88.1 + step * 0.2;
        return { mhz: mhz, label: mhz.toFixed(1), norm: step / 99 };
    }

    function extractAccentColor(bitmap) {
        if (!bitmap) return THEME.accent;
        try {
            const scheme = bitmap.GetColourSchemeJSON ? JSON.parse(bitmap.GetColourSchemeJSON(5)) : null;
            if (Array.isArray(scheme)) {
                for (let i = 0; i < scheme.length; i++) {
                    const c = scheme[i].col >>> 0;
                    const r = (c >> 16) & 0xFF, g = (c >> 8) & 0xFF, b = c & 0xFF;
                    const max = Math.max(r, g, b), min = Math.min(r, g, b);
                    const sat = max === 0 ? 0 : (max - min) / max;
                    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    if (sat >= 0.25 && lum >= 55 && lum <= 220) {
                        return RGB(r, g, b);
                    }
                }
            }
        } catch (e) {}
        return THEME.accent;
    }

    function drawRoundedCard(gr, x, y, w, h, radius, fillCol, borderCol, strokeW) {
        if (w <= 0 || h <= 0) return;
        const hasFill = (fillCol !== null && fillCol !== undefined);
        const hasBorder = (borderCol !== null && borderCol !== undefined);
        // GDI+ requires strictly 2*arc < width and 2*arc < height; bordered rect uses (w-1, h-1)
        const refMin = hasBorder ? Math.min(w - 1, h - 1) : Math.min(w, h);
        const maxArc = Math.floor((refMin - 1) / 2);
        const r = Math.max(0, Math.min(Math.floor(radius || 0), maxArc));
        gr.SetSmoothingMode(r >= 1 ? 4 : 0);
        if (hasFill) {
            if (r >= 1) gr.FillRoundRect(x, y, w, h, r, r, fillCol);
            else gr.FillSolidRect(x, y, w, h, fillCol);
        }
        if (hasBorder && w > 1 && h > 1) {
            if (r >= 1) gr.DrawRoundRect(x, y, w - 1, h - 1, r, r, strokeW || 1, borderCol);
            else gr.DrawRect(x, y, w - 1, h - 1, strokeW || 1, borderCol);
        }
    }

    function drawBadgePill(gr, text, font, x, y, h, bgCol, textCol, borderCol) {
        const tw = gr.CalcTextWidth(text, font);
        const pw = Math.max(24, Math.ceil(tw) + 14);
        const r = Math.max(1, Math.floor((h - 3) / 2));
        drawRoundedCard(gr, x, y, pw, h, r, bgCol, borderCol || null, 1);
        gr.GdiDrawText(text, font, textCol, x, y, pw, h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        return pw;
    }

    function safePushClip(gr, x, y, w, h) {
        if (gr && typeof gr.PushClip === 'function' && w > 0 && h > 0) {
            gr.PushClip(x, y, w, h);
            return true;
        }
        return false;
    }

    function safePopClip(gr, pushed) {
        if (pushed && gr && typeof gr.PopClip === 'function') {
            gr.PopClip();
        }
    }

    // Cached fb.TitleFormat compiler (zero native object churn in on_paint & hot callbacks)
    const _tfCache = new Map();
    function getTF(expr) {
        let tf = _tfCache.get(expr);
        if (!tf) {
            tf = fb.TitleFormat(expr);
            _tfCache.set(expr, tf);
        }
        return tf;
    }

    function evalTF(expr, metadb) {
        try {
            const tf = getTF(expr);
            return String((metadb ? tf.EvalWithMetadb(metadb) : tf.Eval()) || '');
        } catch (e) {
            return '';
        }
    }

    // Station catalog cache with O(1) URL lookup maps (x64 native: user-data/stations/stations_catalog.json)
    const CATALOG_PATH = fb.FoobarPath + 'user-data\\stations\\stations_catalog.json';
    const MASTER_M3U_PATH = fb.FoobarPath + 'user-data\\stations\\Internet Radio.m3u8';
    const LYRICS_DIR = fb.ProfilePath + 'lyrics\\';

    let _catalogCache = null;
    let _catalogStamp = 0;
    let _byUrl = new Map();
    let _byM3u8 = new Map();
    let _byStripped = new Map();

    function normUrl(u) {
        return String(u || '').trim().toLowerCase().replace(/\/+$/, '');
    }

    function urlsMatch(a, b) {
        const na = normUrl(a);
        const nb = normUrl(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        return na.replace(/^https?:\/\//, '') === nb.replace(/^https?:\/\//, '');
    }

    function rebuildCatalogIndex(stations) {
        _byUrl = new Map();
        _byM3u8 = new Map();
        _byStripped = new Map();
        for (let i = 0; i < stations.length; i++) {
            const s = stations[i];
            if (!s) continue;
            const nu = normUrl(s.url);
            const nm = normUrl(s.m3u8);
            if (nu) {
                _byUrl.set(nu, s);
                _byStripped.set(nu.replace(/^https?:\/\//, ''), s);
            }
            if (nm) _byM3u8.set(nm, s);
        }
    }

    function loadCatalog(force) {
        const now = Date.now();
        if (!force && _catalogCache && (now - _catalogStamp) < 60000) {
            return _catalogCache;
        }
        try {
            if (utils.FileTest(CATALOG_PATH, 'e')) {
                const parsed = JSON.parse(utils.ReadTextFile(CATALOG_PATH));
                if (parsed && Array.isArray(parsed.stations)) {
                    _catalogCache = parsed.stations;
                    _catalogStamp = now;
                    rebuildCatalogIndex(_catalogCache);
                    return _catalogCache;
                }
            }
        } catch (e) {}
        _catalogCache = _catalogCache || [];
        _catalogStamp = now;
        rebuildCatalogIndex(_catalogCache);
        return _catalogCache;
    }

    function saveCatalog(stations) {
        try {
            utils.WriteTextFile(CATALOG_PATH, JSON.stringify({
                version: 2,
                updatedAt: new Date().toISOString(),
                count: stations.length,
                stations: stations,
            }, null, 2), true);
            _catalogCache = stations;
            _catalogStamp = Date.now();
            rebuildCatalogIndex(_catalogCache);
            return true;
        } catch (e) {
            return false;
        }
    }

    function findStation(metadb) {
        if (!metadb) return null;
        loadCatalog(false);
        if (!_byUrl.size && !_byM3u8.size) return null;
        let rawPath = '';
        try {
            rawPath = String(metadb.Path || evalTF('[%path%]', metadb) || '');
        } catch (e) {}
        const nPath = normUrl(rawPath);
        if (!nPath) return null;
        return _byUrl.get(nPath)
            || _byM3u8.get(nPath)
            || _byStripped.get(nPath.replace(/^https?:\/\//, ''))
            || null;
    }

    // Native in-process station switching (zero foobar2000.exe child process spawns) + click debounce
    const _pendingAdds = new Map();
    let _activeAddReq = null;
    let _lastPlayKey = '';
    let _lastPlayStamp = 0;

    function resolveRadioPlaylist() {
        try {
            if (typeof plman.FindOrCreatePlaylist === 'function') {
                return plman.FindOrCreatePlaylist('Internet Radio', true);
            }
            let plIdx = plman.FindPlaylist('Internet Radio');
            if (plIdx === -1) plIdx = plman.ActivePlaylist;
            return plIdx;
        } catch (e) {
            return plman.ActivePlaylist;
        }
    }

    function applyAddedHandles(req, handles) {
        if (!req || !handles || !handles.Count) return false;
        try {
            const plIdx = req.plIdx;
            if (req.replace && typeof plman.ClearPlaylist === 'function') {
                plman.ClearPlaylist(plIdx);
            }
            const base = (typeof plman.PlaylistItemCount === 'function')
                ? plman.PlaylistItemCount(plIdx)
                : plman.GetPlaylistItems(plIdx).Count;
            plman.InsertPlaylistItems(plIdx, base, handles, false);
            plman.ActivePlaylist = plIdx;
            if (req.playOnAdd) {
                plman.PlayingPlaylist = plIdx;
                plman.ClearPlaylistSelection(plIdx);
                plman.SetPlaylistSelectionSingle(plIdx, base, true);
                plman.SetPlaylistFocusItem(plIdx, base);
                plman.ExecutePlaylistDefaultAction(plIdx, base);
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function dispatchAddLocations(paths, req) {
        if (typeof fb.AddLocationsAsync !== 'function' || typeof plman.InsertPlaylistItems !== 'function') {
            return false;
        }
        let handledSync = false;
        _activeAddReq = {
            req: req,
            consume(handles) {
                handledSync = true;
                return applyAddedHandles(req, handles);
            },
        };
        let taskId = -1;
        try {
            taskId = fb.AddLocationsAsync(paths);
        } finally {
            _activeAddReq = null;
        }
        if (handledSync) return true;
        if (typeof taskId === 'number' && taskId >= 0) {
            _pendingAdds.set(taskId, req);
            return true;
        }
        return false;
    }

    function playStation(station) {
        if (!station) return;
        const target = (station.m3u8 && utils.FileTest(station.m3u8, 'e')) ? station.m3u8 : station.url;
        if (!target) return;

        const playKey = normUrl(station.url || target);
        const now = Date.now();
        if (playKey && playKey === _lastPlayKey && (now - _lastPlayStamp) < 350) {
            return;
        }
        _lastPlayKey = playKey;
        _lastPlayStamp = now;

        const plIdx = resolveRadioPlaylist();
        try {
            if (plIdx >= 0) {
                const items = plman.GetPlaylistItems(plIdx);
                const want = normUrl(station.url);
                const wantStripped = want.replace(/^https?:\/\//, '');
                for (let i = 0; i < items.Count; i++) {
                    const itemNorm = normUrl(items[i].Path);
                    if (itemNorm === want || (wantStripped && itemNorm.replace(/^https?:\/\//, '') === wantStripped)) {
                        plman.ActivePlaylist = plIdx;
                        plman.PlayingPlaylist = plIdx;
                        plman.ClearPlaylistSelection(plIdx);
                        plman.SetPlaylistSelectionSingle(plIdx, i, true);
                        plman.SetPlaylistFocusItem(plIdx, i);
                        plman.ExecutePlaylistDefaultAction(plIdx, i);
                        return;
                    }
                }
            }
        } catch (e) {}

        // Native async in-process add + play (no OS process spawn, no focus steal, no stutter)
        try {
            if (plIdx >= 0 && dispatchAddLocations([target], { plIdx: plIdx, playOnAdd: true, replace: false })) {
                return;
            }
        } catch (e) {}

        // Last-resort fallback if AddLocationsAsync is unavailable (NO /add flag so foobar2000 plays immediately)
        try {
            const WshShell = new ActiveXObject('WScript.Shell');
            WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + target + '"', 0, false);
        } catch (e) {}
    }

    function addPlaylistFileNative(filePath, playFirst) {
        if (!filePath || !utils.FileTest(filePath, 'e')) return false;
        const plIdx = resolveRadioPlaylist();
        try {
            if (plIdx >= 0 && dispatchAddLocations([filePath], { plIdx: plIdx, playOnAdd: !!playFirst, replace: true })) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    function openAddedStation(filePath, playlistName) {
        if (!filePath) return false;
        let target = String(filePath);
        let parsedStation = null;

        // If a legacy .tags file was created, generate its native x64 .m3u8 sibling and register it in the catalog
        if (/\.tags$/i.test(target) && utils.FileTest(target, 'e')) {
            try {
                const raw = String(utils.ReadTextFile(target) || '').replace(/^\uFEFF/, '');
                const parsed = JSON.parse(raw);
                const rec = Array.isArray(parsed) ? parsed[0] : parsed;
                if (rec && rec['@']) {
                    const url = String(rec['@']).trim();
                    const folderPath = target.replace(/[\\/][^\\/]+$/, '');
                    const folderBase = folderPath.replace(/^.*[\\/]/, '').replace(/\s*-\s*\d+$/, '').trim();
                    const name = String(rec.STREAM_TUNEIN_NAME || rec.STREAM_CRB_NAME || folderBase || rec.STREAM_FFPROBE_NAME || 'Radio Station').trim();
                    const m3uPath = target.replace(/\.tags$/i, '.m3u8');
                    utils.WriteTextFile(m3uPath, '#EXTM3U\r\n#EXTINF:-1,' + name + '\r\n' + url + '\r\n', true);
                    target = m3uPath;

                    let logo = '';
                    try {
                        const fso = new ActiveXObject('Scripting.FileSystemObject');
                        if (fso.FolderExists(folderPath)) {
                            const files = new Enumerator(fso.GetFolder(folderPath).Files);
                            for (; !files.atEnd(); files.moveNext()) {
                                const fn = String(files.item().Name || '');
                                if (/\.(jpg|jpeg|png|webp|bmp)$/i.test(fn) && !/^temp/i.test(fn)) {
                                    logo = folderPath + '\\' + fn;
                                    break;
                                }
                            }
                        }
                    } catch (e) {}

                    parsedStation = {
                        id: String(rec.STREAM_ID_CRC32 || name),
                        name: name,
                        url: url,
                        genre: String(rec.STREAM_FFPROBE_GENRE || rec.STREAM_CRB_GENRE || rec.GENRE || 'Internet Radio').trim(),
                        format: String(rec.STREAM_FFPROBE_FORMAT || '').trim(),
                        bitrate: String(rec.STREAM_FFPROBE_BITRATE || rec.STREAM_CRB_BITRATE || '').trim(),
                        tuneinId: String(rec.STREAM_TUNEIN_ID || '').trim(),
                        reverse: String(rec.STREAM_REVERSE || '0') === '1' ? 1 : 0,
                        online: true,
                        folder: folderPath,
                        m3u8: m3uPath,
                        logo: logo,
                    };
                }
            } catch (e) {}
        }

        if (parsedStation) {
            try {
                const list = loadCatalog(true).slice();
                const key = parsedStation.name.toLowerCase();
                const idx = list.findIndex((s) => s && (String(s.name || '').toLowerCase() === key || normUrl(s.url) === normUrl(parsedStation.url)));
                if (idx >= 0) list[idx] = parsedStation;
                else list.unshift(parsedStation);
                saveCatalog(list);
                window.NotifyOthers('footuner_reload_stations', '1');
            } catch (e) {}
        }

        let plIdx = -1;
        const targetPl = playlistName || 'New Stations';
        try {
            if (typeof plman.FindOrCreatePlaylist === 'function') {
                plIdx = plman.FindOrCreatePlaylist(targetPl, true);
            } else {
                plIdx = plman.FindPlaylist(targetPl);
                if (plIdx === -1) plIdx = resolveRadioPlaylist();
            }
        } catch (e) {
            plIdx = resolveRadioPlaylist();
        }

        try {
            if (plIdx >= 0 && dispatchAddLocations([target], { plIdx: plIdx, playOnAdd: true, replace: false })) {
                return true;
            }
        } catch (e) {}

        // Valid native x64 CLI fallback (no legacy x86 foo_runcmd flags)
        try {
            const WshShell = new ActiveXObject('WScript.Shell');
            WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + target + '"', 0, false);
            return true;
        } catch (e) {}
        return false;
    }

    function handleLocationsAdded(taskId, handles) {
        if (_activeAddReq) {
            return _activeAddReq.consume(handles);
        }
        const req = _pendingAdds.get(taskId);
        if (!req) return false;
        _pendingAdds.delete(taskId);
        return applyAddedHandles(req, handles);
    }

    function initialsFromName(name) {
        const parts = String(name || 'FM').replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return 'FM';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }

    function colorFromString(str) {
        const palette = [
            RGB(16, 185, 129), RGB(59, 130, 246), RGB(139, 92, 246),
            RGB(236, 72, 153), RGB(245, 158, 11), RGB(6, 182, 212),
            RGB(99, 102, 241), RGB(20, 184, 166),
        ];
        let h = 0;
        const s = String(str || '');
        for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
        return palette[Math.abs(h) % palette.length];
    }

    function ensureDir(dirPath) {
        try {
            const fso = new ActiveXObject('Scripting.FileSystemObject');
            if (!fso.FolderExists(dirPath)) fso.CreateFolder(dirPath);
        } catch (e) {}
    }

    function sanitizeFilename(s) {
        return String(s || '')
            .replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
            .replace(/[\s.]+$/g, '')
            .trim();
    }

    function cleanRadioMeta(raw) {
        if (!raw) return '';
        return String(raw)
            .replace(/\s*\(ft\.?.*?\)/gi, '')
            .replace(/\s*\(feat\.?.*?\)/gi, '')
            .replace(/\[.*?\]/g, '')
            .replace(/\{.*?\}/g, '')
            .replace(/\s+-\s+(remaster(ed)?|radio edit|live).*$/i, '')
            .replace(/[?]+/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function createFittedBitmap(bmp, boxW, boxH) {
        if (!bmp || !bmp.Width || !bmp.Height || boxW <= 0 || boxH <= 0) return null;
        const scale = Math.min(boxW / bmp.Width, boxH / bmp.Height);
        const dw = Math.max(1, Math.round(bmp.Width * scale));
        const dh = Math.max(1, Math.round(bmp.Height * scale));
        let scaled = bmp;
        if (typeof bmp.Resize === 'function' && (bmp.Width !== dw || bmp.Height !== dh)) {
            try { scaled = bmp.Resize(dw, dh, 7) || bmp; } catch (e) { scaled = bmp; }
        }
        return { bmp: scaled, dw: dw, dh: dh };
    }

    function getCachedLogo(cache, filePath, boxW, boxH) {
        if (!filePath || boxW <= 0 || boxH <= 0) return null;
        // Cache decoded raw bitmap by filePath ONLY so resizing never re-reads disk or bloats the cache.
        let rec = cache.get(filePath);
        if (rec === undefined) {
            let raw = null;
            try {
                if (utils.FileTest(filePath, 'e')) {
                    const loaded = gdi.Image(filePath);
                    if (loaded && loaded.Width > 0 && loaded.Height > 0) raw = loaded;
                }
            } catch (e) { raw = null; }
            if (cache.size >= 128) {
                const firstKey = cache.keys().next().value;
                cache.delete(firstKey);
            }
            rec = { raw: raw, boxW: 0, boxH: 0, entry: null };
            cache.set(filePath, rec);
        }
        if (!rec.raw) return null;
        if (!rec.entry || Math.abs(rec.boxW - boxW) >= 8 || Math.abs(rec.boxH - boxH) >= 8) {
            rec.entry = createFittedBitmap(rec.raw, boxW, boxH);
            rec.boxW = boxW;
            rec.boxH = boxH;
        }
        return rec.entry;
    }

    function drawBitmapFit(gr, bmpOrEntry, x, y, boxW, boxH) {
        if (!bmpOrEntry || boxW <= 0 || boxH <= 0) return;
        const isEntry = !!(bmpOrEntry.bmp && bmpOrEntry.dw && bmpOrEntry.dh);
        const bmp = isEntry ? bmpOrEntry.bmp : bmpOrEntry;
        if (!bmp || !bmp.Width || !bmp.Height) return;
        let dw, dh;
        if (isEntry && bmpOrEntry.dw <= boxW && bmpOrEntry.dh <= boxH) {
            dw = bmpOrEntry.dw;
            dh = bmpOrEntry.dh;
        } else {
            const scale = Math.min(boxW / bmp.Width, boxH / bmp.Height);
            dw = Math.max(1, Math.round(bmp.Width * scale));
            dh = Math.max(1, Math.round(bmp.Height * scale));
        }
        const dx = x + Math.floor((boxW - dw) / 2);
        const dy = y + Math.floor((boxH - dh) / 2);
        // Fast 1:1 blit when already pre-scaled; smooth bilinear otherwise (never bicubic-7 in hot paint loop)
        gr.SetInterpolationMode((bmp.Width === dw && bmp.Height === dh) ? 0 : 2);
        gr.DrawImage(bmp, dx, dy, dw, dh, 0, 0, bmp.Width, bmp.Height);
    }

    return {
        DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_WORDBREAK, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
        IDC_ARROW, IDC_HAND, MF_STRING, MF_CHECKED, MF_SEPARATOR,
        RGB, RGBA, blendCol, withAlpha, THEME,
        makeFont, makeMonoFont, extractAccentColor, drawRoundedCard, drawBadgePill, drawBevelButton, stationFrequency,
        safePushClip, safePopClip, createFittedBitmap, getCachedLogo, drawBitmapFit,
        evalTF, CATALOG_PATH, MASTER_M3U_PATH, LYRICS_DIR,
        loadCatalog, saveCatalog, findStation, playStation, addPlaylistFileNative, openAddedStation, handleLocationsAdded,
        urlsMatch, initialsFromName, colorFromString, ensureDir, sanitizeFilename, cleanRadioMeta,
    };
})();
