'use strict';

// FooTuner Pro x64 — Shared OLED Dark Audio Design System & Station Catalog Helpers
// Attribution: Inspired by smoralis/footuner (zeremy) and modern foobar2000 dark UIs

const FT_PRO = (function () {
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

    function makeFont(size, bold) {
        return gdi.Font(FONT_FAMILY, size, bold ? 1 : 0);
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
        if (w <= 2 || h <= 2) return;
        const maxArc = Math.floor((Math.min(w, h) - 2) / 2);
        const r = Math.max(0, Math.min(Math.floor(radius || 0), maxArc));
        gr.SetSmoothingMode(4);
        if (fillCol !== null && fillCol !== undefined) {
            if (r >= 1) gr.FillRoundRect(x, y, w, h, r, r, fillCol);
            else gr.FillSolidRect(x, y, w, h, fillCol);
        }
        if (borderCol !== null && borderCol !== undefined) {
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

    // Station catalog cache (x64 native: user-data/stations/stations_catalog.json)
    const CATALOG_PATH = fb.FoobarPath + 'user-data\\stations\\stations_catalog.json';
    const MASTER_M3U_PATH = fb.FoobarPath + 'user-data\\stations\\Internet Radio.m3u8';
    const LYRICS_DIR = fb.ProfilePath + 'lyrics\\';

    let _catalogCache = null;
    let _catalogStamp = 0;

    function loadCatalog(force) {
        const now = Date.now();
        if (!force && _catalogCache && (now - _catalogStamp) < 4000) {
            return _catalogCache;
        }
        try {
            if (utils.FileTest(CATALOG_PATH, 'e')) {
                const parsed = JSON.parse(utils.ReadTextFile(CATALOG_PATH));
                if (parsed && Array.isArray(parsed.stations)) {
                    _catalogCache = parsed.stations;
                    _catalogStamp = now;
                    return _catalogCache;
                }
            }
        } catch (e) {}
        _catalogCache = _catalogCache || [];
        _catalogStamp = now;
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
            return true;
        } catch (e) {
            return false;
        }
    }

    function normUrl(u) {
        return String(u || '').trim().toLowerCase().replace(/\/+$/, '');
    }

    function findStation(metadb) {
        if (!metadb) return null;
        const stations = loadCatalog(false);
        if (!stations.length) return null;
        let rawPath = '';
        try {
            rawPath = String(metadb.Path || fb.TitleFormat('[%path%]').EvalWithMetadb(metadb) || '');
        } catch (e) {}
        const nPath = normUrl(rawPath);
        if (nPath) {
            for (let i = 0; i < stations.length; i++) {
                if (normUrl(stations[i].url) === nPath || normUrl(stations[i].m3u8) === nPath) {
                    return stations[i];
                }
            }
            // Hostname/stream fallback match (http vs https)
            const stripped = nPath.replace(/^https?:\/\//, '');
            for (let i = 0; i < stations.length; i++) {
                if (normUrl(stations[i].url).replace(/^https?:\/\//, '') === stripped) {
                    return stations[i];
                }
            }
        }
        return null;
    }

    function playStation(station) {
        if (!station) return;
        const target = (station.m3u8 && utils.FileTest(station.m3u8, 'e')) ? station.m3u8 : station.url;
        if (!target) return;
        // Prefer locating existing entry in Internet Radio playlist for instant zero-CLI switching!
        try {
            let plIdx = plman.FindPlaylist('Internet Radio');
            if (plIdx === -1) plIdx = plman.ActivePlaylist;
            if (plIdx >= 0) {
                const items = plman.GetPlaylistItems(plIdx);
                const want = normUrl(station.url);
                for (let i = 0; i < items.Count; i++) {
                    if (normUrl(items[i].Path) === want) {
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
        try {
            const WshShell = new ActiveXObject('WScript.Shell');
            WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate /add "' + target + '"', 0, false);
        } catch (e) {}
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

    function drawBitmapFit(gr, bmp, x, y, boxW, boxH) {
        if (!bmp || !bmp.Width || !bmp.Height || boxW <= 0 || boxH <= 0) return;
        const scale = Math.min(boxW / bmp.Width, boxH / bmp.Height);
        const dw = Math.max(1, Math.round(bmp.Width * scale));
        const dh = Math.max(1, Math.round(bmp.Height * scale));
        const dx = x + Math.floor((boxW - dw) / 2);
        const dy = y + Math.floor((boxH - dh) / 2);
        gr.SetInterpolationMode(7);
        gr.DrawImage(bmp, dx, dy, dw, dh, 0, 0, bmp.Width, bmp.Height);
    }

    return {
        DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_WORDBREAK, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
        IDC_ARROW, IDC_HAND, MF_STRING, MF_CHECKED, MF_SEPARATOR,
        RGB, RGBA, blendCol, withAlpha, THEME,
        makeFont, extractAccentColor, drawRoundedCard, drawBadgePill, drawBitmapFit,
        CATALOG_PATH, MASTER_M3U_PATH, LYRICS_DIR,
        loadCatalog, saveCatalog, findStation, playStation,
        initialsFromName, colorFromString, ensureDir, sanitizeFilename, cleanRadioMeta,
    };
})();
