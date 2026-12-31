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

    // Dual Dark Receiver Palettes (Classic Slate default + Warm Tube vintage night; both WCAG 2.2 AA+ >= 4.5:1)
    const THEME_PRESETS = {
        slate: {
            canvas: RGB(13, 16, 23),        // #0d1017
            surface1: RGB(19, 23, 34),      // #131722
            surface2: RGB(26, 32, 48),      // #1a2030
            surface3: RGB(35, 43, 62),      // #232b3e
            surfaceActive: RGB(28, 38, 56), // #1c2638
            border: RGB(51, 65, 85),        // #334155
            borderSoft: RGB(38, 50, 70),    // #263246
            textPrimary: RGB(248, 250, 252),// #f8fafc
            textSecondary: RGB(203, 213, 225), // #cbd5e1
            textMuted: RGB(148, 163, 184),  // #94a3b8
            accent: RGB(34, 197, 94),       // #22c55e
            accentDim: RGB(22, 163, 74),    // #16a34a
            accentSoft: RGBA(34, 197, 94, 38),
            amber: RGB(245, 158, 11),       // #f59e0b
            danger: RGB(239, 68, 68),       // #ef4444
            info: RGB(56, 189, 248),        // #38bdf8
            white: RGB(255, 255, 255),
            black: RGB(0, 0, 0),
        },
        warm_tube: {
            canvas: RGB(18, 14, 9),         // #120e09
            surface1: RGB(27, 21, 14),      // #1b150e
            surface2: RGB(38, 30, 20),      // #261e14
            surface3: RGB(52, 41, 28),      // #34291c
            surfaceActive: RGB(45, 34, 20), // #2d2214
            border: RGB(88, 70, 50),        // #584632
            borderSoft: RGB(60, 47, 33),    // #3c2f21
            textPrimary: RGB(247, 240, 230),// #f7f0e6
            textSecondary: RGB(223, 211, 195), // #dfd3c3
            textMuted: RGB(181, 164, 143),  // #b5a48f
            accent: RGB(34, 197, 94),       // #22c55e (Magic-eye phosphor green)
            accentDim: RGB(22, 163, 74),    // #16a34a
            accentSoft: RGBA(34, 197, 94, 42),
            amber: RGB(245, 158, 11),       // #f59e0b (Tungsten dial glow)
            danger: RGB(239, 68, 68),       // #ef4444
            info: RGB(56, 189, 248),        // #38bdf8
            white: RGB(255, 255, 255),
            black: RGB(0, 0, 0),
        },
    };
    let _activeThemePreset = 'slate';
    const THEME = Object.assign({}, THEME_PRESETS.slate);

    const FONT_FAMILY = 'Segoe UI';
    const MONO_FAMILY = 'Consolas';
    const DPI_SCALE = Math.max(1, Math.min(2.5, (typeof window !== 'undefined' && typeof window.DPI === 'number' && window.DPI > 0 ? window.DPI : 96) / 96));

    function scalePx(n) {
        return Math.round(n * DPI_SCALE);
    }

    function makeFont(size, bold) {
        const px = Math.round(size * DPI_SCALE * 10) / 10;
        return gdi.Font(FONT_FAMILY, px, bold ? 1 : 0);
    }

    function makeMonoFont(size, bold) {
        const px = Math.round(size * DPI_SCALE * 10) / 10;
        return gdi.Font(MONO_FAMILY, px, bold ? 1 : 0);
    }

    // Tactile vintage Hi-Fi receiver hardware keycap button (2px machined bevel + optional glowing LED jewel)
    function drawBevelButton(gr, x, y, w, h, fillCol, borderCol, pressed, ledCol) {
        if (w <= 2 || h <= 2) return;
        gr.SetSmoothingMode(0);
        gr.FillSolidRect(x, y, w, h, fillCol);
        if (w > 4 && h > 5) {
            // Subtle machined top highlight & recessed 2px keycap lower lip (inverts cleanly when pressed)
            const topEdge = pressed ? RGBA(0, 0, 0, 115) : RGBA(255, 255, 255, 30);
            const botEdge = pressed ? RGBA(255, 255, 255, 18) : RGBA(0, 0, 0, 105);
            gr.FillSolidRect(x + 1, y + 1, w - 2, 1, topEdge);
            gr.FillSolidRect(x + 1, y + 1, 1, h - 2, pressed ? RGBA(0, 0, 0, 75) : RGBA(255, 255, 255, 16));
            gr.FillSolidRect(x + 1, y + h - 2, w - 2, 1, botEdge);
            if (!pressed && h > 10) gr.FillSolidRect(x + 1, y + h - 3, w - 2, 1, RGBA(0, 0, 0, 48));
        }
        if (ledCol !== null && ledCol !== undefined && w > 8 && h > 6) {
            gr.FillSolidRect(x + 3, y + 2, w - 6, 2, ledCol);
            if (w >= 26 && h >= 18) {
                gr.FillSolidRect(x + 4, y + 5, 3, 3, ledCol);
            }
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

    // Keeps the finished picture of a panel. drawBase must cover the whole panel and must not draw hover states: those
    // go on top. Bitmaps cannot be freed from a script, only by its garbage collector, which does not know how big they
    // are. So one picture is reused for every redraw, and the raw copy (0.03 ms to draw instead of 1.2 ms) is only made
    // once an unchanged picture is drawn again, as when the mouse moves over the panel.
    function createPaintCache(drawBase) {
        let bmp = null, raw = null, w = 0, h = 0, dirty = true;
        let usable = typeof gdi.CreateImage === 'function';
        function render(nw, nh) {
            if (!bmp || nw !== w || nh !== h) bmp = gdi.CreateImage(nw, nh);
            w = nw;
            h = nh;
            const g = bmp.GetGraphics();
            try { drawBase(g); } finally { bmp.ReleaseGraphics(g); }
        }
        return {
            invalidate() { dirty = true; },
            clear() { bmp = raw = null; dirty = true; },
            paint(gr, nw, nh) {
                if (usable) {
                    try {
                        if (!bmp || dirty || nw !== w || nh !== h) {
                            dirty = false;
                            raw = null;
                            render(nw, nh);
                            gr.SetInterpolationMode(0);
                            gr.DrawImage(bmp, 0, 0, w, h, 0, 0, w, h);
                        } else {
                            if (!raw) raw = bmp.CreateRawBitmap();
                            gr.GdiDrawBitmap(raw, 0, 0, w, h, 0, 0, w, h);
                        }
                        return;
                    } catch (e) {
                        bmp = raw = null;
                        usable = false;
                    }
                }
                drawBase(gr);
            },
        };
    }

    function repaintArea(x, y, w, h) {
        if (typeof window.RepaintRect === 'function') window.RepaintRect(Math.max(0, x), Math.max(0, y), w, h);
        else window.Repaint();
    }

    // Variable-rate streams report a new bitrate several times a minute. Keep the shown value until it really changes.
    function steadyBitrate(shown, next) {
        const a = parseInt(shown, 10), b = parseInt(next, 10);
        return a > 0 && b > 0 && Math.abs(a - b) <= Math.max(8, a * 0.1) ? shown : next;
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

    // Station catalog cache with O(1) URL lookup maps (works on BOTH Portable & Standard C:\Program Files installs)
    const _fbRootLow = String(fb.FoobarPath || '').toLowerCase();
    const _profLow = String(fb.ProfilePath || '').toLowerCase();
    const IS_PORTABLE_LAYOUT = !!(_fbRootLow && _profLow.indexOf(_fbRootLow) === 0);
    const APP_VERSION = '3.7.1';
    const GITHUB_REPO = 'SamDozer/footuner-pro-x64';
    const USER_DATA_DIR = IS_PORTABLE_LAYOUT ? (fb.FoobarPath + 'user-data\\') : (fb.ProfilePath + 'user-data\\');
    const SETTINGS_INI_PATH = USER_DATA_DIR + 'settings.ini';
    const STATIONS_DIR = USER_DATA_DIR + 'stations\\';
    const CATALOG_PATH = STATIONS_DIR + 'stations_catalog.json';
    const WISHLIST_PATH = STATIONS_DIR + 'wishlist.json';
    const ARTIST_CACHE_DIR = STATIONS_DIR + 'artist_cache\\';
    const STARTER_CATALOG_PATH = fb.ProfilePath + 'themes\\footuner\\starter_stations.json';
    const MASTER_M3U_PATH = STATIONS_DIR + 'Internet Radio.m3u8';
    const LYRICS_DIR = fb.ProfilePath + 'lyrics\\';

    function getThemePreset() {
        return _activeThemePreset;
    }

    function applyThemePreset(name, persist) {
        const key = (String(name || '').toLowerCase() === 'warm_tube') ? 'warm_tube' : 'slate';
        _activeThemePreset = key;
        const src = THEME_PRESETS[key];
        for (const k of Object.keys(src)) THEME[k] = src[k];
        if (persist) {
            try { utils.WriteINI(SETTINGS_INI_PATH, 'ui', 'theme', key); } catch (e) {}
            try { window.NotifyOthers('footuner_theme_changed', key); } catch (e) {}
            importThemeColours(key);
        }
        return true;
    }

    // The playlist and menu bar take their colours from Columns UI, not from THEME
    function importThemeColours(key) {
        try {
            const fclName = (key === 'warm_tube') ? 'FooTuner_Colors_WarmTube.fcl' : 'FooTuner_Colors_Slate.fcl';
            const fclPath = fb.ProfilePath + 'layouts\\' + fclName;
            if (utils.FileTest(fclPath, 'e')) {
                const WshShell = new ActiveXObject('WScript.Shell');
                WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /columnsui:import-quiet "' + fclPath + '"', 0, false);
            }
        } catch (e) {}
    }

    // Layout files carry the Slate colours, so switching layout or reinstalling turns a Warm Tube playlist blue
    function restoreThemeColours() {
        if (_activeThemePreset !== 'warm_tube' || typeof window.GetColourCUI !== 'function') return;
        const background = window.GetColourCUI(3) & 0xffffff;
        if (background === 0x0d1017) importThemeColours('warm_tube');
    }

    // Restore persisted theme preset once on startup (zero I/O during paint)
    try {
        const savedTheme = String(utils.ReadINI(SETTINGS_INI_PATH, 'ui', 'theme') || '').trim().toLowerCase();
        if (savedTheme === 'warm_tube') applyThemePreset('warm_tube', false);
    } catch (e) {}

    function compareSemver(a, b) {
        const parse = (v) => {
            const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
            return m ? [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)] : null;
        };
        const pa = parse(a);
        const pb = parse(b);
        if (!pa || !pb) return 0;
        for (let i = 0; i < 3; i++) {
            if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
        }
        return 0;
    }

    let _watchCache = null;
    let _watchStamp = 0;

    function normalizeWatchText(s) {
        let txt = String(s || '');
        try {
            if (typeof txt.normalize === 'function') {
                txt = txt.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            }
        } catch (e) {}
        return txt.toLowerCase().replace(/\s+/g, ' ').trim();
    }

    function loadWatchlist(force) {
        const now = Date.now();
        if (!force && _watchCache && (now - _watchStamp) < 15000) return _watchCache;
        try {
            const parsed = loadJsonFile(WISHLIST_PATH, (d) => Array.isArray(d) || !!(d && Array.isArray(d.items)));
            if (parsed) {
                const list = Array.isArray(parsed) ? parsed : parsed.items;
                _watchCache = list.map((x) => String(x || '').trim()).filter(Boolean);
                _watchStamp = now;
                return _watchCache;
            }
        } catch (e) {}
        _watchCache = _watchCache || [];
        _watchStamp = now;
        return _watchCache;
    }

    function saveWatchlist(items) {
        const clean = [];
        const seen = new Set();
        const arr = Array.isArray(items) ? items : [];
        for (let i = 0; i < arr.length; i++) {
            const raw = String(arr[i] || '').trim();
            const key = normalizeWatchText(raw);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            clean.push(raw);
        }
        try {
            ensureDir(STATIONS_DIR);
            saveJsonFile(WISHLIST_PATH, JSON.stringify({
                version: 1,
                updatedAt: new Date().toISOString(),
                items: clean,
            }, null, 2));
            _watchCache = clean;
            _watchStamp = Date.now();
            try { window.NotifyOthers('footuner_watchlist_changed', '1'); } catch (e) {}
            return true;
        } catch (e) {
            return false;
        }
    }

    function addWatchEntry(term) {
        const clean = String(term || '').trim();
        const key = normalizeWatchText(clean);
        if (!key || key.length < 2) return false;
        const list = loadWatchlist(true).slice();
        if (list.some((x) => normalizeWatchText(x) === key)) return false;
        list.unshift(clean);
        return saveWatchlist(list);
    }

    function removeWatchEntry(term) {
        const key = normalizeWatchText(term);
        if (!key) return false;
        const list = loadWatchlist(true);
        const next = list.filter((x) => normalizeWatchText(x) !== key);
        if (next.length === list.length) return false;
        return saveWatchlist(next);
    }

    function matchWatchlist(artist, title) {
        const list = loadWatchlist(false);
        if (!list.length) return '';
        const a = normalizeWatchText(artist);
        const t = normalizeWatchText(title);
        if (!a && !t) return '';
        const combo = (a && t) ? (a + ' - ' + t) : (a || t);
        for (let i = 0; i < list.length; i++) {
            const term = normalizeWatchText(list[i]);
            if (!term || term.length < 2) continue;
            if (term.length < 4) {
                if (a === term || t === term) return list[i];
                continue;
            }
            if ((a && a.indexOf(term) !== -1) || (t && t.indexOf(term) !== -1) || combo.indexOf(term) !== -1) {
                return list[i];
            }
        }
        return '';
    }

    let _sharedFso = null;
    function sharedFso() {
        if (!_sharedFso) _sharedFso = new ActiveXObject('Scripting.FileSystemObject');
        return _sharedFso;
    }

    // Saves through a temporary file and keeps the previous version as .bak, so a crash or power cut during a
    // save cannot destroy the only copy.
    function saveJsonFile(filePath, text) {
        const tmp = filePath + '.tmp';
        const bak = filePath + '.bak';
        let fso, removed = false;
        try { fso = sharedFso(); } catch (e) {
            // Native-only installations cannot stage a rename.
            try { return utils.WriteTextFile(filePath, text, false) !== false; } catch (err) { return false; }
        }
        try {
            if (fso.FileExists(tmp)) fso.DeleteFile(tmp, true);
            if (utils.WriteTextFile(tmp, text, false) === false ||
                !fso.FileExists(tmp) || !fso.GetFile(tmp).Size) return false;
            if (fso.FileExists(filePath)) {
                // Rotate by rename so large catalogs need only one full backup copy.
                if (fso.FileExists(bak)) {
                    if (fso.FileExists(bak + '.2')) fso.DeleteFile(bak + '.2', true);
                    fso.MoveFile(bak, bak + '.2');
                }
                fso.CopyFile(filePath, bak, true);
                fso.DeleteFile(filePath, true);
                removed = true;
            }
            fso.MoveFile(tmp, filePath);
            return true;
        } catch (e) {
            try { if (removed && !fso.FileExists(filePath)) fso.CopyFile(bak, filePath, false); } catch (err) {}
            return false;
        }
    }


    function parseJsonFile(filePath, isValid) {
        const raw = String(utils.ReadTextFile(filePath) || '').replace(/^\uFEFF/, '');
        try {
            const data = JSON.parse(raw);
            return isValid(data) ? data : null;
        } catch (e) {
            return null;
        }
    }

    // Returns the parsed file, or null when there is nothing to load. A damaged file is replaced by its .bak copy;
    // without one it is set aside as .damaged-<time> so the next save cannot overwrite it.
    // Throws when the file exists but cannot be read right now: callers must not save over it.
    function loadJsonFile(filePath, isValid) {
        const bak = filePath + '.bak';
        const exists = utils.FileTest(filePath, 'e');
        if (exists) {
            const data = parseJsonFile(filePath, isValid);
            if (data) {
                try { if (!utils.FileTest(bak, 'e')) sharedFso().CopyFile(filePath, bak, true); } catch (e) {}
                return data;
            }
            sharedFso().CopyFile(filePath, filePath + '.damaged-' + Date.now(), true);
        }
        for (const snapshot of [bak, bak + '.2']) {
            if (!utils.FileTest(snapshot, 'e')) continue;
            const data = parseJsonFile(snapshot, isValid);
            if (data) {
                sharedFso().CopyFile(snapshot, filePath, true);
                if (snapshot !== bak) sharedFso().CopyFile(snapshot, bak, true);
                console.log('FooTuner: restored ' + filePath + ' from its backup');
                return data;
            }
        }
        if (exists) {
            sharedFso().DeleteFile(filePath, true);
            console.log('FooTuner: ' + filePath + ' was damaged and has been set aside');
        }
        return null;
    }

    let _catalogCache = null;
    let _catalogStamp = 0;
    let catalogRevision = '';
    let catalogUnreadable = false;
    function readCatalogRevision() {
        try {
            const file = sharedFso().GetFile(CATALOG_PATH);
            const changed = new Date(file.DateLastModified).getTime();
            if (isFinite(changed)) return changed + ':' + file.Size;
        } catch (e) {}
        return '';
    }
    let _byUrl = new Map();
    let _byM3u8 = new Map();
    let _byStripped = new Map();

    function normUrl(u) {
        // Only the host ignores case: /ROCK and /rock can be two stations. Windows file paths ignore it everywhere.
        // A default port is the same address (foobar2000 reports http://host:80/x as http://host/x)
        const s = String(u || '').trim();
        const host = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(s);
        return (host ? host[0].toLowerCase() + s.slice(host[0].length) : s.toLowerCase())
            .replace(/^(http:\/\/[^/?#]+):80(?=[/?#]|$)/, '$1')
            .replace(/^(https:\/\/[^/?#]+):443(?=[/?#]|$)/, '$1')
            .replace(/\/+$/, '');
    }

    // Same stream regardless of http/https or trailing slash (prevents duplicate catalog entries)
    function stationKey(u) {
        return normUrl(u).replace(/^https?:\/\//, '');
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
        // The address a station had before its better stream still belongs to it
        for (const s of stations) {
            const key = stationKey(s && s.picked && s.picked.url);
            if (key && !_byStripped.has(key)) _byStripped.set(key, s);
        }
    }

    // Unlike findStation, never links an unknown address to the station played last
    function isSavedAddress(url) {
        loadCatalog(false);
        return _byStripped.has(stationKey(url));
    }

    // The saved station with this address, or else with this station file
    function savedStation(url, m3u8) {
        loadCatalog(false);
        return _byStripped.get(stationKey(url)) || (m3u8 && _byM3u8.get(normUrl(m3u8))) || null;
    }

    function loadCatalog(force) {
        const now = Date.now();
        if (!force && _catalogCache && (now - _catalogStamp) < 60000) {
            return _catalogCache;
        }
        try {
            const revision = readCatalogRevision();
            if (!force && revision && revision === catalogRevision && _catalogCache) {
                _catalogStamp = now;
                return _catalogCache;
            }
            catalogUnreadable = true;
            const parsed = loadJsonFile(CATALOG_PATH, (d) => !!d && Array.isArray(d.stations));
            catalogUnreadable = false;
            if (parsed) {
                _catalogCache = parsed.stations;
                catalogRevision = readCatalogRevision();
                _catalogStamp = now;
                rebuildCatalogIndex(_catalogCache);
                return _catalogCache;
            }
            if (utils.FileTest(STARTER_CATALOG_PATH, 'e')) {
                const rawSeed = String(utils.ReadTextFile(STARTER_CATALOG_PATH) || '').replace(/^\uFEFF/, '');
                const parsedSeed = JSON.parse(rawSeed);
                if (parsedSeed && Array.isArray(parsedSeed.stations) && parsedSeed.stations.length) {
                    _catalogCache = parsedSeed.stations.slice();
                    _catalogStamp = now;
                    rebuildCatalogIndex(_catalogCache);
                    saveCatalog(_catalogCache);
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
        if (catalogUnreadable) return false; // never replace a list we could not read
        try {
            ensureDir(STATIONS_DIR);
            if (!saveJsonFile(CATALOG_PATH, JSON.stringify({
                version: 2,
                updatedAt: new Date().toISOString(),
                count: stations.length,
                stations: stations,
            }, null, 2))) return false;
            _catalogCache = stations;
            catalogRevision = readCatalogRevision();
            _catalogStamp = Date.now();
            rebuildCatalogIndex(_catalogCache);
            return true;
        } catch (e) {
            return false;
        }
    }

    // NotifyOthers skips the sender, so a message from the header's own panel is set there directly.
    function tellUser(text) {
        if (typeof FT_HEADER !== 'undefined') FT_HEADER.setTempStatus(text);
        else window.NotifyOthers('notify', text);
    }

    // The backup address in use, as hashes: { alt: its address, key: the station it stands in for }
    let backupAlias = null;
    function noteBackup(json) {
        try { backupAlias = JSON.parse(json); } catch (e) {}
    }

    const _sessionUrlToStation = new Map();
    let _lastPlayedStation = null;

    function findStation(metadb) {
        if (!metadb) return null;
        loadCatalog(false);
        if (!_byUrl.size && !_byM3u8.size && !_sessionUrlToStation.size) return null;
        let rawPath = '';
        try {
            rawPath = String(metadb.Path || evalTF('[%path%]', metadb) || '');
        } catch (e) {}
        const nPath = normUrl(rawPath);
        if (!nPath) return null;
        const direct = _byUrl.get(nPath)
            || _byM3u8.get(nPath)
            || _byStripped.get(nPath.replace(/^https?:\/\//, ''))
            || _sessionUrlToStation.get(nPath)
            || null;
        if (direct) return direct;
        if (backupAlias && shortUrlHash(nPath) === backupAlias.alt) {
            const original = loadCatalog(false).find(s => s && shortUrlHash(s.url) === backupAlias.key);
            if (original) return original;
        }
        // Session-only alias: if user just played a playlist/redirect URL and foobar2000 resolved an ephemeral tokenized stream,
        // bind it in memory for this session only (never persisted to disk).
        if (_lastPlayedStation && _lastPlayedStation.station && (Date.now() - _lastPlayedStation.ts) < 15000) {
            const playedUrl = String(_lastPlayedStation.station.url || '');
            if (/\.(pls|m3u|asx|xspf)(\?.*)?$/i.test(playedUrl.split('#')[0]) || hasVolatileAuthToken(rawPath)) {
                if (_sessionUrlToStation.size >= 128) _sessionUrlToStation.delete(_sessionUrlToStation.keys().next().value);
                _sessionUrlToStation.set(nPath, _lastPlayedStation.station);
                return _lastPlayedStation.station;
            }
        }
        return null;
    }

    // Native in-process station switching (zero foobar2000.exe child process spawns) + click debounce
    const _pendingAdds = new Map();
    // Index hints only. Never retain a native handle or trust the index after edits.
    const radioPositions = new Map();
    function rememberPosition(key, index) {
        if (!key || hasVolatileAuthToken(key)) return;
        if (radioPositions.size >= 512 && !radioPositions.has(key))
            radioPositions.delete(radioPositions.keys().next().value);
        radioPositions.set(key, index);
    }

    function findRadioItem(items, key) {
        if (!key) return -1;
        const count = items.Count;
        const hint = radioPositions.get(key);
        if (hint !== undefined && hint < count && stationKey(items[hint].Path) === key) return hint;
        radioPositions.delete(key);
        for (let i = 0; i < count; i++) {
            if (stationKey(items[i].Path) === key) {
                rememberPosition(key, i);
                return i;
            }
        }
        return -1;
    }

    function releaseAdd(id) {
        const req = _pendingAdds.get(id);
        if (!req) return;
        _pendingAdds.delete(id);
        clearTimeout(req.timer);
        return req;
    }

    let cancelDirectoryTune = null;
    let playGeneration = 0;
    function supersedePlayback() {
        playGeneration++;
        if (cancelDirectoryTune) { cancelDirectoryTune(); cancelDirectoryTune = null; }
        _lastPlayKey = '';
        _lastPlayedStation = null;
        for (const [id, req] of _pendingAdds) {
            if (req.playOnAdd) releaseAdd(id);
        }
    }

    function beginPlayback() {
        supersedePlayback();
        try { window.NotifyOthers('footuner_play_intent', '1'); } catch (e) {}
        return playGeneration;
    }

    // foobar2000 reports no stop when nothing was playing yet, so tell the panels as well.
    function stopPlayback() {
        beginPlayback();
        fb.Stop();
    }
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
        if (req && req.playOnAdd && req.generation !== playGeneration) return false;
        if (!req || !handles || !handles.Count) {
            if (req) tuningEvent('failed', req.ticket);
            return false;
        }
        try {
            const plIdx = req.plIdx;
            if (req.replace && typeof plman.ClearPlaylist === 'function') {
                plman.ClearPlaylist(plIdx);
            }
            const base = (typeof plman.PlaylistItemCount === 'function')
                ? plman.PlaylistItemCount(plIdx)
                : plman.GetPlaylistItems(plIdx).Count;
            plman.InsertPlaylistItems(plIdx, base, handles, false);
            if (req.ticket) rememberPosition(stationKey(req.ticket.address), base);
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
            tuningEvent('failed', req.ticket);
            return false;
        }
    }

    const _openTasks = new Map(); // task ID -> { opening: file and address, at }
    function waitForAdd(taskId, req) {
        // A missing native callback must not retain requests or start playback much later.
        if (_pendingAdds.has(taskId)) releaseAdd(taskId);
        req.timer = setTimeout(() => {
            if (_pendingAdds.get(taskId) !== req) return;
            releaseAdd(taskId);
            tuningEvent('failed', req.ticket);
        }, req.replace ? 120000 : 30000);
        _pendingAdds.set(taskId, req);
    }

    function dispatchAddLocations(paths, req) {
        if (req.playOnAdd) req.generation = playGeneration;
        if (typeof fb.AddLocationsAsync !== 'function' || typeof plman.InsertPlaylistItems !== 'function') {
            return false;
        }
        // foobar2000 cannot cancel an address it is opening. Going back to a station asked for a moment ago joins that
        // task, or quick switching piles up tasks and memory. A retry always opens the address again.
        const opening = req.ticket ? paths[0] + '\n' + req.ticket.address : '';
        for (const [id, task] of _openTasks) {
            if (Date.now() - task.at >= 15000) _openTasks.delete(id);
            else if (opening && !req.retry && task.opening === opening) {
                waitForAdd(id, req);
                return true;
            }
        }
        // The host can re-enter the panel before it returns our task ID.
        // A stale callback must never become the result for the new click.
        const previous = _activeAddReq;
        const early = new Map();
        _activeAddReq = early;
        let taskId = -1;
        try {
            taskId = fb.AddLocationsAsync(paths);
        } finally {
            _activeAddReq = previous;
        }
        if (req.playOnAdd && req.generation !== playGeneration) return true;
        if (early.has(taskId)) {
            applyAddedHandles(req, early.get(taskId));
            return true;
        }
        if (typeof taskId === 'number' && taskId >= 0) {
            if (opening) _openTasks.set(taskId, { opening: opening, at: Date.now() });
            waitForAdd(taskId, req);
            return true;
        }
        return false;
    }

    // NotifyOthers skips the sender, so dial clicks also need the local hero callback.
    // Only pass a display name and catalog key between panels, never a stream URL.
    let tuneSerial = 0;
    function tuningEvent(state, ticket) {
        if (!ticket) return;
        const data = { state, id: ticket.id, key: ticket.key, name: ticket.name };
        if (typeof receiveTuneStatus === 'function') receiveTuneStatus(data, ticket.station);
        try { window.NotifyOthers('footuner_tuning', JSON.stringify(data)); } catch (e) {}
    }

    // backupUrl plays another address of the same station. It keeps the station's name and logo and is never saved.
    function playStation(station, retry, backupUrl) {
        if (!station) return;
        if (retry !== true) station = useBetterStream(station);
        else if (backupUrl && (savedStation(station.url, station.m3u8) || station).lockStream) backupUrl = '';
        const playKey = normUrl(station.url || station.m3u8);
        if (!playKey) return;
        const now = Date.now();
        if (retry !== true && playKey === _lastPlayKey && now - _lastPlayStamp < 15000) {
            if (now - _lastPlayStamp < 350) return;
            for (const req of _pendingAdds.values()) {
                if (req.ticket && req.generation === playGeneration) return;
            }
        }
        beginPlayback();
        _lastPlayedStation = { station, ts: now };
        _lastPlayKey = playKey;
        _lastPlayStamp = now;
        const address = backupUrl || station.url;
        if (backupUrl) {
            const note = JSON.stringify({ alt: shortUrlHash(normUrl(backupUrl)), key: shortUrlHash(station.url) });
            noteBackup(note);
            try { window.NotifyOthers('footuner_backup', note); } catch (e) {}
        }
        const ticket = { id: now + ':' + (++tuneSerial) + ':' + window.ID, station, address,
            name: station.name || 'Radio', key: shortUrlHash(station.url) };
        tuningEvent('connecting', ticket);

        const plIdx = resolveRadioPlaylist();
        try {
            if (plIdx >= 0) {
                const items = plman.GetPlaylistItems(plIdx);
                const i = findRadioItem(items, stationKey(address));
                if (i >= 0) {
                    plman.ActivePlaylist = plIdx;
                    plman.PlayingPlaylist = plIdx;
                    plman.ClearPlaylistSelection(plIdx);
                    plman.SetPlaylistSelectionSingle(plIdx, i, true);
                    plman.SetPlaylistFocusItem(plIdx, i);
                    plman.ExecutePlaylistDefaultAction(plIdx, i);
                    return;
                }
            }
        } catch (e) {}

        // Only touch the local playlist file on a miss. Network drives can be slow.
        const volatile = hasVolatileAuthToken(address);
        let target = (station.playlistUrl && volatile) ? station.playlistUrl : address;
        if (backupUrl) window.SetProperty('ft_backup_item', backupUrl);
        try {
            if (!backupUrl && station.m3u8 && !volatile && utils.FileTest(station.m3u8, 'e')) target = station.m3u8;
        } catch (e) {}
        if (!target) { tuningEvent('failed', ticket); return; }

        // Resolve missing locations asynchronously through the host.
        try {
            if (plIdx >= 0 && dispatchAddLocations([target], { plIdx: plIdx, playOnAdd: true, replace: false, ticket, retry: retry === true })) {
                return;
            }
        } catch (e) {}

        // Last-resort fallback if AddLocationsAsync is unavailable (NO /add flag so foobar2000 plays immediately)
        try {
            const WshShell = new ActiveXObject('WScript.Shell');
            WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + target + '"', 0, false);
        } catch (e) { tuningEvent('failed', ticket); }
    }

    // Once a stream without a name of its own has played, foobar2000 shows its file name. The Stream column of our
    // layouts then shows JSplitter's "first played" text, the only text a panel can store for an item. JSplitter
    // keeps it per title, so two stations with the same file name get none.
    const STREAM_NAME_TF = '%title%$char(1)%filename_ext%$char(1)[%jsplitter_first_played%]';
    function streamNameParts(tf, item) {
        const text = String(tf.EvalWithMetadb(item) || '').split('\u0001');
        // After a redirect the file name is not the one in the address
        const lost = text.length >= 3 && (text[0] === text[1] || /^\S+\.(?:mp3|aacp?|ogg|opus|flac|m3u8?|pls)$/i.test(text[0]));
        return lost ? text : null;
    }

    // The changed items that are streams showing their file name
    function unnamedStreams(items) {
        const found = [];
        try {
            const tf = fb.TitleFormat(STREAM_NAME_TF);
            for (let i = 0; i < items.Count; i++) {
                if (!/^https?:/i.test(items[i].Path)) continue;
                const text = streamNameParts(tf, items[i]);
                if (!text) continue;
                const station = findStation(items[i]);
                if (!station || station.name !== text[2]) found.push(items[i]);
            }
        } catch (e) { console.log('FooTuner stream names:', String(e)); }
        return found;
    }

    // File name -> station name; '' while the station is unknown, null when two stations share the file name.
    // Kept until the catalog changes, so naming one stream does not read both playlists again.
    let streamNames = null, streamNamesFor = null;
    function nameRadioItems(changed) {
        try {
            const tf = fb.TitleFormat(STREAM_NAME_TF);
            const catalog = loadCatalog(false);
            const all = !changed || streamNamesFor !== catalog;
            if (all) {
                streamNames = new Map();
                streamNamesFor = catalog;
            }
            const seen = new Map();
            const add = (item) => {
                const text = streamNameParts(tf, item);
                if (!text) return;
                const station = findStation(item);
                const name = station ? station.name : '';
                const key = text[0].toLowerCase();
                const known = streamNames.get(key);
                streamNames.set(key, known !== undefined && known !== name && (all || known !== '') ? null : name);
                if (!seen.has(key)) seen.set(key, { item: item, old: text[2] });
            };
            for (const list of all ? ['Internet Radio', 'New Stations'] : []) {
                const plIdx = plman.FindPlaylist(list);
                if (plIdx < 0) continue;
                const items = plman.GetPlaylistItems(plIdx);
                for (let i = 0; i < items.Count; i++) add(items[i]);
            }
            if (changed) changed.forEach(add);
            for (const [key, e] of seen) {
                const name = streamNames.get(key) || '';
                if (e.old !== name) e.item.SetFirstPlayed(name);
            }
        } catch (e) { console.log('FooTuner stream names:', String(e)); }
    }

    // Remove the playlist entry added for a backup once something else plays.
    function dropBackupItem(playingPath) {
        const url = String(window.GetProperty('ft_backup_item', '') || '');
        if (!url || urlsMatch(url, playingPath)) return;
        window.SetProperty('ft_backup_item', '');
        dropRadioItem(url, playingPath);
    }

    function dropRadioItem(url, playingPath) {
        try {
            const plIdx = plman.FindPlaylist('Internet Radio');
            if (plIdx < 0) return;
            const i = findRadioItem(plman.GetPlaylistItems(plIdx), stationKey(url));
            if (i < 0) return;
            plman.ClearPlaylistSelection(plIdx);
            plman.SetPlaylistSelectionSingle(plIdx, i, true);
            plman.RemovePlaylistSelection(plIdx);
            const now = findRadioItem(plman.GetPlaylistItems(plIdx), stationKey(playingPath));
            if (now >= 0) plman.SetPlaylistSelectionSingle(plIdx, now, true);
        } catch (e) {}
    }

    function plainName(s) {
        return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
    }

    // "radiofrance.fr" for icecast.radiofrance.fr. Numeric addresses are kept whole.
    function siteOf(url) {
        const m = /^https?:\/\/(?:[^\/?#@]*@)?([^\/?#:]+)/i.exec(String(url || '').trim());
        if (!m) return '';
        const parts = m[1].toLowerCase().split('.');
        if (/^\d+$/.test(parts[parts.length - 1])) return m[1];
        const shared = parts.length > 2 && /^(?:co|com|org|net|gov|edu|ac)$/.test(parts[parts.length - 2]);
        return parts.slice(shared ? -3 : -2).join('.');
    }

    // Another address for this station from Radio Browser results, or ''. A name alone could be a different
    // station, so the stream or the homepage must also belong to the same site.
    function pickBackupUrl(station, results) {
        const name = plainName(station && station.name);
        if (!name || station.lockStream || !Array.isArray(results)) return '';
        const list = results.filter(r => r && plainName(r.name) === name);
        const own = list.find(r => urlsMatch(r.url, station.url) || urlsMatch(r.url_resolved, station.url));
        const home = siteOf(own && own.homepage);
        const bare = (u) => {
            const s = stationKey(String(u || '').split(/[?#]/)[0]);
            try { return decodeURIComponent(s); } catch (e) { return s; }
        };
        const isHls = (u) => /\.m3u8(?:[?#]|$)/i.test(String(u || ''));
        for (const r of list) {
            for (const raw of [r.url_resolved, r.url]) {
                const url = String(raw || '').trim();
                const site = siteOf(url);
                if (!site || (site !== siteOf(station.url) && !(home && home === siteOf(r.homepage)))) continue;
                if (hasVolatileAuthToken(url) || /\.(?:pls|m3u|asx|xspf)(?:[?#]|$)/i.test(url)) continue;
                if (isHls(url) && !isHls(station.url)) continue; // foobar2000 may not play it
                const original = bare(station.url), alternative = bare(url);
                if (alternative.toLowerCase() === original.toLowerCase() || isSavedAddress(url)) continue;
                const channel = u => String(u).split('#')[0].split('?').slice(1).join('?');
                if (channel(url) !== channel(station.url)) continue;
                // A numbered mount on the same server may be an entirely different channel.
                if (alternative.split('/')[0] === original.split('/')[0] &&
                    /\d/.test(original.slice(original.indexOf('/')).replace(/\.[a-z0-9]+$/i, '')) &&
                    !sameChannel(station, { url, bitrate: r.bitrate })) continue;
                return url;
            }
        }
        return '';
    }

    // Directory metadata ranks candidates, never promises perceived sound quality.
    // Prefer an explicitly lossless format; otherwise compare declared bitrates.
    function streamScore(codec, bitrate) {
        const c = String(codec || '').trim();
        const rate = parseInt(bitrate, 10) || 0;
        if (rate < 16 || rate > 1500 || !/^(?:mp3|aac\+?|he-?aac|ogg|vorbis|opus|flac)$/i.test(c)) return 0;
        return /^flac$/i.test(c) ? 2000 + rate : rate;
    }

    // Only strip an explicit final encoding/quality suffix. Path case, host, port,
    // query, channel digits and path separators are part of the station identity.
    function streamStem(url, rate) {
        const m = /^https?:\/\/([^/?#@]+)(\/[^?#]*)(\?[^#]*)?$/i.exec(String(url || '').trim());
        if (!m) return '';
        let path = m[2].replace(/\.(?:mp3|aacp?|ogg|opus|flac)$/i, '');
        path = path.replace(/[-_.](?:hifi|midfi|lofi|high|medium|low|hq|lq)$/i, '')
            .replace(/[-_.](\d{2,4})(?:k|kbps|kbit)?$/i, (all, value) =>
                Number(value) === Number(rate) ? '' : all);
        return path && !path.endsWith('/') ? m[1].toLowerCase() + path + (m[3] || '') : '';
    }

    function sameChannel(station, candidate) {
        const id = streamStem(station.url, station.bitrate);
        return !!id && id === streamStem(candidate.url, candidate.bitrate) &&
            !hasVolatileAuthToken(candidate.url) && !hasVolatileAuthToken(station.url);
    }


    // A clearly better stream of the same station from Radio Browser results, or null when that is not certain.
    // This one is saved, so the checks are stricter than for a backup.
    function pickBetterStream(station, results) {
        const name = plainName(station.name);
        const site = siteOf(station.url);
        const stem = streamStem(station.url, station.bitrate);
        let best = null;
        const current = streamScore(station.format, station.bitrate);
        if (current >= 2000) return null;
        let top = current * 1.25;
        if (station.lockStream || hasVolatileAuthToken(station.url) || !name || !site || !stem || !top || !Array.isArray(results)) return null;
        for (const r of results) {
            if (!r || Number(r.hls) || plainName(r.name) !== name) continue;
            const url = String(r.url_resolved || r.url || '').trim();
            const score = streamScore(r.codec, r.bitrate);
            if (score < top || (best && score === top) || siteOf(url) !== site || streamStem(url, r.bitrate) !== stem) continue;
            if (hasVolatileAuthToken(url) || /\.(?:pls|m3u8?|asx|xspf)(?:[?#]|$)/i.test(url) || isSavedAddress(url)) continue;
            best = { url: url, bitrate: String(r.bitrate), format: String(r.codec) };
            top = score;
        }
        return best;
    }

    // Calls done(better or null) within 10 seconds. The station is already saved and playing by then. Both Radio
    // Browser servers are asked at once, because one of them sometimes hangs.
    const qualityRequests = new Map();
    function findBetterStream(station, done, manual = false) {
        const key = stationKey(station.url);
        const pending = qualityRequests.get(key);
        if (pending) { pending.push(done); return; }
        // Keep automatic work bounded per JSplitter panel. Playback never waits.
        if (qualityRequests.size >= 2 || station.lockStream) { done(null); return; }
        const score = streamScore(station.format, station.bitrate);
        if (!station.name || !score || score >= 2000 || (!manual && score >= 256) || hasVolatileAuthToken(station.url)) { done(null); return; }
        const cancels = [];
        const listeners = [done];
        qualityRequests.set(key, listeners);
        let open = 2, best = null;
        const finish = (better) => {
            open = 0;
            clearTimeout(timer);
            for (const cancel of cancels) if (cancel) cancel();
            qualityRequests.delete(key);
            for (const callback of listeners) callback(better);
        };
        const timer = setTimeout(() => finish(best), 10000);
        for (const server of ['de1', 'fi1']) {
            if (!open) break;
            cancels.push(getPlaylistText('https://' + server + '.api.radio-browser.info/json/stations/search?hidebroken=true&limit=60&order=bitrate&reverse=true&name='
                + encodeURIComponent(String(station.name)), (body) => {
                if (!open) return;
                open--;
                let results = null;
                try { results = JSON.parse(body); } catch (e) {}
                const candidate = pickBetterStream(station, results);
                if (candidate && (!best || streamScore(candidate.format, candidate.bitrate) > streamScore(best.format, best.bitrate))) best = candidate;
                if (!open) finish(best);
            }));
        }
    }

    // Keep a better stream for later, so the search never delays or interrupts what is playing.
    function rememberBetterStream(key, better) {
        if (!better) return false;
        const list = loadCatalog(true).slice();
        const i = list.findIndex(s => s && stationKey(s.url) === key);
        if (i < 0 || list[i].picked || list[i].lockStream || !sameChannel(list[i], better)) return;
        list[i] = { ...list[i], better };
        return saveCatalog(list);
    }

    function checkStationQuality(station) {
        findBetterStream(station, better => {
            if (!better) { tellUser('No verified higher-quality alternative found'); return; }
            if (rememberBetterStream(stationKey(station.url), better)) {
                tellUser('Next start: ' + better.format + ' ' + better.bitrate + ' kbps');
                window.NotifyOthers('footuner_reload_stations', '1');
            } else tellUser('Could not save alternative. Check the station and its lock.');
        }, true);
    }

    function updateStationOptions(station, options) {
        const list = loadCatalog(true).slice();
        const index = list.findIndex(s => s && urlsMatch(s.url, station.url));
        if (index < 0) return false;
        const copy = { ...list[index] };
        for (const key of ['lockStream', 'disableReconnect']) {
            if (typeof options[key] === 'boolean') copy[key] = options[key];
        }
        if (copy.lockStream) delete copy.better;
        list[index] = copy;
        if (!saveCatalog(list)) return false;
        window.NotifyOthers('footuner_reload_stations', '1');
        return true;
    }

    // A new start of a station switches it to the better stream found earlier.
    function useBetterStream(station) {
        _catalogStamp = 0; // another panel may have saved it a moment ago
        loadCatalog(false);
        const known = _byStripped.get(stationKey(station.url));
        if (known && known.picked && !urlsMatch(known.url, station.url)) return known; // switched already
        if (known && known.lockStream) return known;
        if (!known || !known.better || !sameChannel(known, known.better) || isSavedAddress(known.better.url)) return station;
        const list = loadCatalog(true).slice();
        const i = list.findIndex(s => s && s.better && stationKey(s.url) === stationKey(station.url));
        if (i < 0) return station;
        const { better, ...was } = list[i];
        if (was.lockStream || !sameChannel(was, better)) return was;
        const next = { ...was, ...better, picked: { url: was.url, bitrate: was.bitrate, format: was.format } };
        list[i] = next;
        if (!writeStationFile(next.m3u8, next.name, next.url)) next.m3u8 = '';
        if (!saveCatalog(list)) {
            writeStationFile(was.m3u8, was.name, was.url);
            return station;
        }
        const np = fb.GetNowPlaying();
        dropRadioItem(was.url, np ? np.Path : '');
        try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        if (typeof on_notify_data === 'function') on_notify_data('footuner_reload_stations', '1');
        return next;
    }

    // The better stream failed and the address the user picked works: go back to it.
    function keepPicked(station, lockOriginal = false) {
        const list = loadCatalog(true).slice();
        const i = list.findIndex(s => s && s.picked && stationKey(s.url) === stationKey(station.url));
        if (i < 0) return;
        const back = { ...list[i], ...list[i].picked };
        delete back.picked;
        if (lockOriginal) back.lockStream = true;
        const previous = list[i];
        const written = writeStationFile(back.m3u8, back.name, back.url);
        if (!written) back.m3u8 = '';
        list[i] = back;
        if (!saveCatalog(list)) {
            const restored = !written || writeStationFile(previous.m3u8, previous.name, previous.url);
            window.NotifyOthers('notify', restored ? 'Could not save the original stream' : 'Could not restore the station playlist. Check the station address.');
            return false;
        }
        window.SetProperty('ft_backup_item', previous.url);
        try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        return true;
    }

    // False when the file could not be written. It may then hold an older address, so the station must not refer to it:
    // without a file, its address is played directly.
    function writeStationFile(path, name, url) {
        try {
            return !!path && utils.WriteTextFile(path, '#EXTM3U\r\n#EXTINF:-1,' + name + '\r\n' + url + '\r\n', false) !== false;
        } catch (e) {
            return false;
        }
    }

    function findBackupUrl(station, done) {
        if (station.lockStream || (savedStation(station.url, station.m3u8) || {}).lockStream) { done(''); return null; }
        if (station.picked && station.picked.url) { done(station.picked.url); return null; }
        return getPlaylistText('https://de1.api.radio-browser.info/json/stations/search?hidebroken=true&limit=30&order=votes&reverse=true&name='
            + encodeURIComponent(String(station.name || '')), (body) => {
            let results = null;
            try { results = JSON.parse(body); } catch (e) {}
            done(pickBackupUrl(station, results));
        });
    }

    function addPlaylistFileNative(filePath, playFirst) {
        if (!filePath || !utils.FileTest(filePath, 'e')) return false;
        if (playFirst) beginPlayback();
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
        beginPlayback();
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
                    utils.WriteTextFile(m3uPath, '#EXTM3U\r\n#EXTINF:-1,' + name + '\r\n' + url + '\r\n', false);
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
                if (saveCatalog(list)) window.NotifyOthers('footuner_reload_stations', '1');
                else tellUser('Could not save ' + parsedStation.name);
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
        _openTasks.delete(taskId);
        if (_activeAddReq && !_pendingAdds.has(taskId)) {
            if (!_activeAddReq.has(taskId)) _activeAddReq.set(taskId, handles);
            return true;
        }
        const req = releaseAdd(taskId);
        if (!req) return false;
        return applyAddedHandles(req, handles);
    }

    function initialsFromName(name) {
        const parts = String(name || 'FM').replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return 'FM';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }

    function colorFromString(str) {
        const palette = _activeThemePreset === 'warm_tube' ? [
            RGB(245, 158, 11), RGB(234, 120, 50), RGB(214, 160, 90), RGB(222, 184, 65),
            RGB(226, 110, 90), RGB(176, 176, 80), RGB(205, 140, 105), RGB(240, 180, 120),
        ] : [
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
            if (!dirPath) return;
            const fso = new ActiveXObject('Scripting.FileSystemObject');
            const norm = String(dirPath).replace(/\//g, '\\').replace(/\\+$/, '');
            if (!norm || fso.FolderExists(norm)) return;
            const parts = norm.split('\\');
            let acc = parts[0];
            if (acc && acc.endsWith(':')) acc += '\\';
            for (let i = 1; i < parts.length; i++) {
                if (!parts[i]) continue;
                acc = acc.endsWith('\\') ? (acc + parts[i]) : (acc + '\\' + parts[i]);
                if (!fso.FolderExists(acc)) fso.CreateFolder(acc);
            }
        } catch (e) {}
    }

    function openUrlExternal(url) {
        const clean = String(url || '').trim();
        if (!/^https?:\/\/[^\s"'<>|^`;]+$/i.test(clean)) return false;
        // Prefer JSplitter's native ShellExecuteEx utils.Run() (zero ActiveX & zero Windows %ENV% expansion)
        try {
            if (typeof utils !== 'undefined' && typeof utils.Run === 'function') {
                const res = utils.Run(clean);
                if (res && res.OK !== false) return true;
            }
        } catch (e) {}
        // Safe WScript.Shell fallback: reject literal %ENV_VAR% tokens to prevent environment expansion
        if (/%[A-Za-z_][A-Za-z0-9_]*%/.test(clean)) return false;
        try {
            const sh = new ActiveXObject('WScript.Shell');
            sh.Run('"' + clean + '"', 1, false);
            return true;
        } catch (e) {
            return false;
        }
    }

    function shortUrlHash(str) {
        let h = 2166136261 >>> 0;
        const s = String(str || '');
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h.toString(16).padStart(8, '0');
    }

    function deriveStationNameFromUrl(url) {
        const raw = String(url || '').trim();
        try {
            const noProto = raw.replace(/^https?:\/\//i, '').split(/[?#]/)[0];
            const parts = noProto.split('/').filter(Boolean);
            const host = (parts[0] || '').replace(/:\d+$/, '');
            const tail = parts.length > 1 ? parts[parts.length - 1].replace(/\.(mp3|aac|aacp|ogg|opus|flac|m3u8?|pls)$/i, '') : '';
            const cleanTail = tail.replace(/[^A-Za-z0-9._-]+/g, ' ').trim();
            if (cleanTail && !/^(stream|live|radio|listen|audio|icecast|play|index|;)$/i.test(cleanTail)) {
                return host ? (cleanTail + ' (' + host + ')') : cleanTail;
            }
            if (host && parts.length > 1) {
                return host + '/' + parts.slice(1).join('/');
            }
            if (host) return host;
        } catch (e) {}
        return 'Radio Station';
    }

    function youtubeSearchUrl(artist, title) {
        const a = cleanRadioMeta(artist);
        const t = cleanRadioMeta(title);
        const q = (a && t && a.toLowerCase() !== t.toLowerCase()) ? (a + ' ' + t) : (t || a);
        if (!q || !q.trim()) return '';
        return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q.trim());
    }

    let _spotifyInstalledCache = null;
    function isSpotifyAppInstalled() {
        if (_spotifyInstalledCache !== null) return _spotifyInstalledCache;
        let found = false;
        try {
            const sh = new ActiveXObject('WScript.Shell');
            if (sh && typeof sh.RegRead === 'function') {
                const cmd = String(sh.RegRead('HKCR\\spotify\\shell\\open\\command\\') || '').trim();
                if (cmd) found = true;
            }
            if (!found && sh && typeof sh.ExpandEnvironmentStrings === 'function') {
                const appData = String(sh.ExpandEnvironmentStrings('%APPDATA%') || '').trim();
                if (appData && appData !== '%APPDATA%' && utils.FileTest(appData + '\\Spotify\\Spotify.exe', 'e')) {
                    found = true;
                }
            }
        } catch (e) {}
        _spotifyInstalledCache = found;
        return found;
    }

    function spotifySearchUrl(artist, title, useAppUri) {
        const a = cleanRadioMeta(artist);
        const t = cleanRadioMeta(title);
        const q = (a && t && a.toLowerCase() !== t.toLowerCase()) ? (a + ' ' + t) : (t || a);
        if (!q || !q.trim()) return '';
        const enc = encodeURIComponent(q.trim());
        return useAppUri ? ('spotify:search:' + enc) : ('https://open.spotify.com/search/' + enc);
    }

    function openSpotifySearch(artist, title) {
        const useApp = isSpotifyAppInstalled();
        const target = spotifySearchUrl(artist, title, useApp);
        if (!target) return false;
        if (!useApp) return openUrlExternal(target);
        if (!/^spotify:search:[^\s"'<>|^`;]+$/i.test(target)) return false;
        try {
            if (typeof utils !== 'undefined' && typeof utils.Run === 'function') {
                const res = utils.Run(target);
                if (res && res.OK !== false) return true;
            }
        } catch (e) {}
        if (/%[A-Za-z_][A-Za-z0-9_]*%/.test(target)) return false;
        try {
            const sh = new ActiveXObject('WScript.Shell');
            sh.Run('"' + target + '"', 1, false);
            return true;
        } catch (e) {
            return openUrlExternal(spotifySearchUrl(artist, title, false));
        }
    }

    function splitIcyArtistTitle(rawArtist, rawTitle, stationName) {
        const a = String(rawArtist || '').trim();
        const t = String(rawTitle || '').trim();
        if (a || !t || /^https?:\/\//i.test(t)) return { artist: a, title: t };
        const sep = t.indexOf(' - ');
        if (sep <= 1 || sep >= t.length - 3) return { artist: '', title: t };
        const left = t.slice(0, sep).trim();
        const right = t.slice(sep + 3).trim();
        if (!left || !right) return { artist: '', title: t };
        const stLow = String(stationName || '').trim().toLowerCase();
        const leftLow = left.toLowerCase();
        if (stLow && (leftLow === stLow || stLow.indexOf(leftLow) === 0 || leftLow.indexOf(stLow) === 0)) {
            return { artist: '', title: t };
        }
        if (/^(now playing|on air|live|radio|fm|am)\b/i.test(leftLow)) {
            return { artist: '', title: t };
        }
        // Reject radio station callsigns/frequencies (e.g. "VMFM 91.7 - Your Alternative", "WFMU 91.1 FM - Freeform")
        if (/\b(?:8[7-9]|9\d|10[0-8])\.\d\b/.test(leftLow) || /\b(fm|am)\b/.test(leftLow) || /^your\s+/i.test(right)) {
            return { artist: '', title: t };
        }
        return { artist: left, title: right };
    }

    function formatSampleRate(sr) {
        const n = parseInt(String(sr || ''), 10);
        if (!n || n <= 0) return '';
        return (n % 1000 === 0) ? ((n / 1000) + ' kHz') : ((n / 1000).toFixed(1) + ' kHz');
    }

    // Detect short-lived rotating auth tokens in redirected stream URLs so we never cache them across sessions.
    function hasVolatileAuthToken(url) {
        const s = String(url || '').trim();
        if (!s || s.indexOf('?') === -1) return false;
        return /[?&](?:rj-tok|rj-ttl|token|access_token|auth|auth_token|sig|signature|expires|exp|hdnts|hdnea|wmsauthsign|session|sessionid|sid|jwt|x-amz-signature|x-amz-security-token)=/i.test(s);
    }

    // Direct streams complete immediately. Playlist requests finish through the callback.
    // Prefer native utils.HTTPRequestAsync (reliable in JSplitter); fall back to ServerXMLHTTP when unavailable.
    function noopRequest() {}
    const pendingPlaylists = new Set();
    const pendingPlaylistHttp = new Map();
    let activePlaylistEarly = null;
    function cancelPlaylists() {
        for (const cancel of pendingPlaylists) cancel();
    }

    function handlePlaylistHttpDone(taskId, success, responseText, status) {
        if (activePlaylistEarly && !pendingPlaylistHttp.has(taskId)) {
            if (!activePlaylistEarly.has(taskId)) {
                activePlaylistEarly.set(taskId, { ok: !!success, status: status || 0, body: String(responseText || '') });
                return true;
            }
        }
        const finish = pendingPlaylistHttp.get(taskId);
        if (!finish) return false;
        pendingPlaylistHttp.delete(taskId);
        const ok = (success !== false) && (status === undefined || status === 0 || (status >= 200 && status < 300));
        finish(ok ? String(responseText || '') : '');
        return true;
    }

    function getPlaylistText(u, complete) {
        if (!/^https?:\/\//i.test(u)) return complete('');
        let xhr = null, taskId = -1, done = false;
        const cancel = () => finish('', true);
        const timer = setTimeout(() => finish(''), 10000);
        pendingPlaylists.add(cancel);
        function finish(body, cancelled) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            pendingPlaylists.delete(cancel);
            if (taskId >= 0 && pendingPlaylistHttp.get(taskId) === finish) pendingPlaylistHttp.delete(taskId);
            if (xhr) {
                try { xhr.onreadystatechange = noopRequest; } catch (e) {}
                if (!body) { try { xhr.abort(); } catch (e) {} }
                xhr = null;
            }
            if (cancelled) return;
            complete(body);
        }
        if (typeof on_http_request_done === 'function' && typeof utils.HTTPRequestAsync === 'function') {
            const previous = activePlaylistEarly;
            const early = new Map();
            activePlaylistEarly = early;
            try {
                taskId = utils.HTTPRequestAsync(0, u, JSON.stringify({ 'User-Agent': 'FooTunerPro/' + APP_VERSION }));
            } catch (e) {
                taskId = -1;
            } finally {
                activePlaylistEarly = previous;
            }
            if (early.has(taskId)) {
                const res = early.get(taskId);
                const ok = res.ok && (res.status === 0 || (res.status >= 200 && res.status < 300));
                finish(ok ? res.body : '');
                return cancel;
            }
            if (typeof taskId === 'number' && taskId >= 0) {
                pendingPlaylistHttp.set(taskId, finish);
                return cancel;
            }
        }
        try {
            xhr = new ActiveXObject('MSXML2.ServerXMLHTTP.6.0');
            xhr.open('GET', u, true);
            try { xhr.setRequestHeader('User-Agent', 'FooTunerPro/' + APP_VERSION); } catch (e) {}
            xhr.onreadystatechange = function () {
                if (done || xhr.readyState !== 4) return;
                let body = '';
                try { if (xhr.status === 200) body = String(xhr.responseText || ''); } catch (e) {}
                finish(body);
            };
            xhr.send();
        } catch (e) { finish(''); }
        return cancel;
    }

    function resolvePlaylistUrl(u, depth, complete) {
        if (!/\.(pls|m3u|asx|xspf)(\?.*)?$/i.test(u.split('#')[0])) return complete(u);
        getPlaylistText(u, body => {
            const found = body.match(/(?:^|[\s="'>])(https?:\/\/[^\s"'<>]+)/im);
            if (!found || hasVolatileAuthToken(found[1])) return complete(u);
            const inner = found[1].trim();
            if (depth || inner === u) return complete(inner);
            resolvePlaylistUrl(inner, 1, complete);
        });
    }

    // TuneIn's directory reply may land after a newer station click or Stop.
    function requestDirectoryTune(url, complete) {
        const generation = beginPlayback();
        const cancel = getPlaylistText(url, body => {
            if (generation !== playGeneration) return;
            cancelDirectoryTune = null;
            complete(body, () => generation === playGeneration);
        });
        if (generation === playGeneration && pendingPlaylists.has(cancel)) cancelDirectoryTune = cancel;
    }

    function useLegacyProbe() {
        return typeof ffprobe_exe !== 'undefined' && typeof jq_exe !== 'undefined' &&
            window.GetProperty('ft_legacy_probe', false) === true &&
            utils.FileTest(ffprobe_exe, 'e') && utils.FileTest(jq_exe, 'e');
    }

    function addDirectStation(info, playNow, onAdded) {
        let added = null;
        const url = String((info && info.url) || '').trim();
        if (!/^https?:\/\//i.test(url)) {
            if (onAdded) onAdded(null);
            return null;
        }
        const generation = playNow ? beginPlayback() : null;
        const save = (details, address) => {
            added = saveDirectStation(details, playNow && generation === playGeneration, address);
            if (onAdded) onAdded(added);
        };
        resolvePlaylistUrl(url, 0, resolved => {
            const key = stationKey(resolved);
            const saved = loadCatalog(true).find(s => s && (stationKey(s.url) === key || (s.picked && stationKey(s.picked.url) === key)));
            if (saved && saved.picked) save({ ...info, bitrate: saved.bitrate, format: saved.format }, saved.url);
            else if (saved) save(info, resolved);
            else {
                save(info, resolved);
                if (added) findBetterStream({ name: info.name, url: resolved, bitrate: info.bitrate, format: info.format },
                    better => rememberBetterStream(key, better));
            }
        });
        return added;
    }

    // Never persist signed URLs or credentials as artwork sources.
    function artworkSource(url) {
        const s = String(url || '').trim();
        if (!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}\/[^\s\\]*$/i.test(s) ||
            /^https:\/\/[^/]+\.(?:local|internal|localhost|lan)\//i.test(s) || hasVolatileAuthToken(s)) return '';
        return s.split('#')[0];
    }

    function saveDirectStation(info, playNow, url) {
        const nu = normUrl(url);
        const hash = shortUrlHash(nu);
        const fallbackName = deriveStationNameFromUrl(url);
        const name = String(info.name || fallbackName).trim() || fallbackName;
        const genre = String(info.genre || 'Internet Radio').trim() || 'Internet Radio';
        const directDir = STATIONS_DIR + 'direct\\';
        ensureDir(directDir);
        const safeStem = sanitizeFilename(name) || 'station';
        const m3uPath = directDir + safeStem + '_' + hash + '.m3u8';
        const written = writeStationFile(m3uPath, name, url);

        const station = {
            id: String(info.id || ('direct_' + hash)),
            name: name,
            url: url,
            genre: genre,
            format: String(info.format || '').trim(),
            bitrate: String(info.bitrate || '').trim(),
            tuneinId: String(info.tuneinId || '').trim(),
            reverse: info.reverse ? 1 : 0,
            online: true,
            folder: directDir.replace(/\\+$/, ''),
            m3u8: written ? m3uPath : '',
            logo: String(info.logo || '').trim(),
            logoSource: artworkSource(info.logoSource),
        };
        const list = loadCatalog(true).slice();
        // Deduplicate strictly by normalized URL so two stations on the same host never overwrite each other
        const key = stationKey(url);
        const idx = list.findIndex((s) => s && stationKey(s.url) === key);
        if (idx >= 0) {
            // Keep the existing station name when re-added without an explicit name
            const keepName = !String(info.name || '').trim() && list[idx].name;
            list[idx] = { ...list[idx], ...station, logo: station.logo || list[idx].logo || '',
                logoSource: station.logoSource || list[idx].logoSource || '' };
            if (keepName) list[idx].name = keepName;
        }
        else list.unshift(station);
        const saved = saveCatalog(list);
        if (saved) try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        if (playNow) playStation(station);
        if (!saved) tellUser('Could not save ' + name + '. It will not be in your list.');
        return saved ? station : null;
    }

    function parseStreamUrlList(input) {
        const raw = String(input || '').trim();
        const out = [];
        const seen = new Set();
        let invalid = 0;
        let duplicates = 0;
        if (!raw) return { urls: out, invalid: 0, duplicates: 0 };
        const tokens = raw.split(/[\s,;]+/);
        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i].replace(/^["'<(\[]+/, '').replace(/["'>)\]]+$/, '').trim();
            if (!tok) continue;
            if (!/^https?:\/\/[^/\s]+/i.test(tok)) {
                invalid++;
                continue;
            }
            const key = stationKey(tok);
            if (seen.has(key)) {
                duplicates++;
                continue;
            }
            seen.add(key);
            out.push(tok);
        }
        return { urls: out, invalid: invalid, duplicates: duplicates };
    }

    function addDirectStationsBulk(urls) {
        const list = loadCatalog(true).slice();
        const existing = new Set();
        for (let i = 0; i < list.length; i++) {
            if (list[i] && list[i].url) existing.add(stationKey(list[i].url));
        }
        const directDir = STATIONS_DIR + 'direct\\';
        const folder = directDir.replace(/\\+$/, '');
        const newStations = [];
        let skippedExisting = 0;
        const arr = Array.isArray(urls) ? urls : [];
        for (let i = 0; i < arr.length; i++) {
            const url = String(arr[i] || '').trim();
            if (!/^https?:\/\/[^/\s]+/i.test(url)) continue;
            const key = stationKey(url);
            if (existing.has(key)) {
                skippedExisting++;
                continue;
            }
            existing.add(key);
            const hash = shortUrlHash(normUrl(url));
            const name = deriveStationNameFromUrl(url) || 'Radio Station';
            const safeStem = sanitizeFilename(name) || 'station';
            const m3uPath = directDir + safeStem + '_' + hash + '.m3u8';
            if (!newStations.length) ensureDir(directDir);
            const written = writeStationFile(m3uPath, name, url);
            newStations.push({
                id: 'direct_' + hash,
                name: name,
                url: url,
                genre: 'Internet Radio',
                format: '',
                bitrate: '',
                tuneinId: '',
                reverse: 0,
                online: true,
                folder: folder,
                m3u8: written ? m3uPath : '',
                logo: '',
                logoSource: '',
            });
        }
        if (newStations.length) {
            if (!saveCatalog(newStations.concat(list))) return { added: 0, skippedExisting: skippedExisting, firstStation: null, failed: true };
            try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        }
        return {
            added: newStations.length,
            skippedExisting: skippedExisting,
            firstStation: newStations[0] || null,
        };
    }

    function csvCell(val) {
        const s = String(val === null || val === undefined ? '' : val).replace(/\r?\n/g, ' ');
        return /[",]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
    }

    function exportCatalogToM3u(outPath) {
        const dest = outPath || MASTER_M3U_PATH;
        const list = loadCatalog(false);
        const lines = ['#EXTM3U'];
        for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (!s || !s.url) continue;
            lines.push('#EXTINF:-1,' + (s.name || 'Radio Station'));
            lines.push(s.url);
        }
        try {
            ensureDir(dest.replace(/[\\/][^\\/]+$/, ''));
            utils.WriteTextFile(dest, lines.join('\r\n') + '\r\n', false);
            return { ok: true, count: list.length, path: dest };
        } catch (e) {
            return { ok: false, count: 0, path: dest };
        }
    }

    function exportCatalogToCsv(outPath) {
        const dest = outPath || (STATIONS_DIR + 'stations.csv');
        const list = loadCatalog(false);
        // PyRadio-compatible 2-column base (Name,URL) plus Genre column
        const lines = ['Name,URL,Genre'];
        for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (!s || !s.url) continue;
            lines.push(csvCell(s.name || 'Radio Station') + ',' + csvCell(s.url) + ',' + csvCell(s.genre || 'Internet Radio'));
        }
        try {
            ensureDir(dest.replace(/[\\/][^\\/]+$/, ''));
            utils.WriteTextFile(dest, lines.join('\r\n') + '\r\n', false);
            return { ok: true, count: list.length, path: dest };
        } catch (e) {
            return { ok: false, count: 0, path: dest };
        }
    }

    function parseCsvLine(line) {
        const out = [];
        let cur = '';
        let inQ = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQ) {
                if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                else if (ch === '"') inQ = false;
                else cur += ch;
            } else {
                if (ch === '"') inQ = true;
                else if (ch === ',') { out.push(cur.trim()); cur = ''; }
                else cur += ch;
            }
        }
        out.push(cur.trim());
        return out;
    }

    function parseM3uText(text) {
        const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
        const results = [];
        let pendingName = '';
        let pendingGenre = '';
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i].trim();
            if (!l) continue;
            if (/^#EXTINF:/i.test(l)) {
                const comma = l.indexOf(',');
                const metaPart = comma >= 0 ? l.slice(0, comma) : l;
                const grpMatch = metaPart.match(/group-title\s*=\s*"([^"]+)"/i);
                pendingGenre = grpMatch ? grpMatch[1].trim() : '';
                pendingName = comma >= 0 ? l.slice(comma + 1).trim() : '';
            } else if (/^#EXTGRP:/i.test(l)) {
                pendingGenre = l.slice(8).trim();
            } else if (l.startsWith('#')) {
                continue;
            } else if (/^https?:\/\//i.test(l)) {
                results.push({ name: pendingName, url: l, genre: pendingGenre || 'Internet Radio' });
                pendingName = '';
                pendingGenre = '';
            }
        }
        return results;
    }

    function parseCsvText(text) {
        const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
        const results = [];
        let currentGroup = '';
        const encodingRe = /^(utf-?8|utf-?16|utf-?32|ascii|latin-?1|iso-?8859-\d+|cp\d{3,4}|windows-\d{3,4})$/i;
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i].trim();
            if (!l || l.startsWith('#')) continue;
            const cols = parseCsvLine(l);
            if (cols.length < 2) continue;
            if (/^name$/i.test(cols[0]) && /^url$/i.test(cols[1])) continue;
            // PyRadio group header syntax: "Group Name,-"
            if (cols[1] === '-' && cols[0]) {
                currentGroup = cols[0];
                continue;
            }
            const name = cols[0];
            const url = cols[1];
            const rawCol2 = String(cols[2] || '').trim();
            // Do not misclassify PyRadio column 3 (character encoding or icon URL) as a Genre name
            const genre = (rawCol2 && !encodingRe.test(rawCol2) && !/^https?:\/\//i.test(rawCol2))
                ? rawCol2
                : (currentGroup || 'Internet Radio');
            if (/^https?:\/\//i.test(url)) {
                results.push({ name: name, url: url, genre: genre });
            }
        }
        return results;
    }

    function importStationsFromFile(filePath) {
        const fp = String(filePath || '').trim().replace(/^"|"$/g, '');
        if (!fp || !utils.FileTest(fp, 'e')) return { ok: false, added: 0 };
        let raw = '';
        try { raw = String(utils.ReadTextFile(fp) || ''); } catch (e) { return { ok: false, added: 0 }; }
        const parsed = /\.csv$/i.test(fp) ? parseCsvText(raw) : parseM3uText(raw);
        if (!parsed.length) return { ok: false, added: 0 };

        const list = loadCatalog(true).slice();
        const seenUrls = new Set(list.map((s) => stationKey(s && s.url)));
        const directDir = STATIONS_DIR + 'direct\\';
        ensureDir(directDir);
        let added = 0;

        for (let i = 0; i < parsed.length; i++) {
            const item = parsed[i];
            const nu = normUrl(item.url);
            const key = stationKey(item.url);
            if (!nu || seenUrls.has(key)) continue;
            seenUrls.add(key);
            const hash = shortUrlHash(nu);
            const fallbackName = deriveStationNameFromUrl(item.url);
            const name = String(item.name || fallbackName).trim() || fallbackName;
            const safeStem = sanitizeFilename(name) || ('station_' + i);
            const m3uPath = directDir + safeStem + '_' + hash + '.m3u8';
            const written = writeStationFile(m3uPath, name, item.url);
            list.push({
                id: 'imp_' + hash,
                name: name,
                url: item.url,
                genre: String(item.genre || 'Internet Radio').trim() || 'Internet Radio',
                format: '',
                bitrate: '',
                tuneinId: '',
                reverse: 0,
                online: true,
                folder: directDir.replace(/\\+$/, ''),
                m3u8: written ? m3uPath : '',
                logo: '',
            });
            added++;
        }

        if (added > 0) {
            list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
            if (!saveCatalog(list)) return { ok: false, added: 0, failed: true };
            try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        }
        return { ok: true, added: added, total: list.length };
    }

    // Optional station pack from deroverda/recommended-radio-streams (CC0). Every pack station carries pack: 'rrs',
    // so removing the pack never touches the user's own stations. Setup asks for it with a flag file.
    const STATION_PACK_ID = 'rrs';
    const STATION_PACK_PATH = fb.ProfilePath + 'themes\\footuner\\recommended_stations.json';
    const STATION_PACK_REQUEST = STATIONS_DIR + 'add_recommended_stations.flag';

    function readStationPack() {
        try {
            const raw = String(utils.ReadTextFile(STATION_PACK_PATH) || '').replace(/^\uFEFF/, '');
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.stations)) return parsed.stations.filter((s) => s && /^https?:\/\//i.test(String(s.url || '')));
        } catch (e) {}
        return [];
    }

    function countPackStations() {
        return loadCatalog(false).filter((s) => s && s.pack === STATION_PACK_ID).length;
    }

    // Pack stations not in the catalog yet (some share a stream with a starter or user station)
    function countMissingPackStations() {
        const have = new Set(loadCatalog(false).map((s) => stationKey(s && s.url)));
        return readStationPack().filter((p) => !have.has(stationKey(p.url))).length;
    }

    function addStationPack() {
        const pack = readStationPack();
        if (!pack.length) return { ok: false, added: 0 };
        const list = loadCatalog(true).slice();
        const seen = new Set(list.map((s) => stationKey(s && s.url)));
        let added = 0;
        for (let i = 0; i < pack.length; i++) {
            const p = pack[i];
            const key = stationKey(p.url);
            if (seen.has(key)) continue;   // already there (one of the user's own or a starter station): leave it as is
            seen.add(key);
            list.push({
                id: String(p.id || ('rrs_' + shortUrlHash(normUrl(p.url)))),
                name: String(p.name || deriveStationNameFromUrl(p.url)),
                url: String(p.url),
                genre: String(p.genre || 'Internet Radio'),
                format: '', bitrate: '', tuneinId: '', reverse: 0, online: true, logo: '',
                homepage: String(p.homepage || ''),
                bio: String(p.bio || ''),
                pack: STATION_PACK_ID,
            });
            added++;
        }
        if (added > 0) {
            if (!saveCatalog(list)) return { ok: false, added: 0, failed: true };
            try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        }
        return { ok: true, added: added, total: list.length };
    }

    function removeStationPack() {
        const list = loadCatalog(true);
        const kept = list.filter((s) => !(s && s.pack === STATION_PACK_ID));
        const removed = list.length - kept.length;
        if (removed > 0) {
            if (!saveCatalog(kept)) return { ok: false, removed: 0 };
            try { window.NotifyOthers('footuner_reload_stations', '1'); } catch (e) {}
        }
        return { ok: true, removed: removed, total: kept.length };
    }

    // Setup leaves a flag file when the user picked the pack ("add", or "only" to drop the FooTuner starter
    // stations); add it once, then remove the flag
    function applyStationPackRequest() {
        try {
            if (!utils.FileTest(STATION_PACK_REQUEST, 'e')) return null;
            const mode = String(utils.ReadTextFile(STATION_PACK_REQUEST) || '').trim().toLowerCase();
            const res = addStationPack();
            if (res.failed) return res; // keep the request for the next start
            if (res.ok && mode === 'only') {
                const list = loadCatalog(true);
                const kept = list.filter((s) => !(s && /^starter_/.test(String(s.id || ''))));
                if (kept.length && kept.length !== list.length) saveCatalog(kept);
            }
            try { new ActiveXObject('Scripting.FileSystemObject').DeleteFile(STATION_PACK_REQUEST, true); } catch (e) {}
            return res;
        } catch (e) {
            return null;
        }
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

    // True when the "artist" is really the station's own name, as in "KEXP - Where the Music Matters".
    // Only a frequency may differ ("KEXP" vs "KEXP 90.3 FM"), so a band like Queen on "Queen FM" still counts as a song.
    function isStationNameArtist(artist, stationName) {
        const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
        const a = norm(artist);
        const s = norm(stationName);
        if (!a || !s || a.length < 3) return false;
        if (a === s) return true;
        const freqOnly = (rest) => /^\d+(\.\d+)?( ?(fm|am))?$/.test(rest.trim());
        if (s.indexOf(a + ' ') === 0) return freqOnly(s.slice(a.length));
        if (a.indexOf(s + ' ') === 0) return freqOnly(a.slice(s.length));
        return false;
    }

    const AD_BREAK_RE = /\b(commercial\s*break|advertisement|advert|ad\s*break|sponsor(?:ed\s+by)?|back\s+after\s+these\s+messages|news\s+update|weather\s+update|traffic\s+update|hourly\s+news|promo(?:tion)?|jingle)\b/i;
    const IDENT_RE = /\b(station\s*id(?:ent)?|you(?:'re|\s+are)\s+listening\s+to|now\s+streaming|tuned\s+to|call\s+us\s+at|text\s+the\s+studio|visit\s+our\s+website)\b/i;

    function classifyRadioMeta(artist, title, stationName) {
        const a = String(artist || '').trim();
        const t = String(title || '').trim();
        if (!a && !t) return 'empty';
        const combo = (a + ' ' + t).trim();
        if (AD_BREAK_RE.test(combo)) return 'ad_break';
        if (IDENT_RE.test(combo)) return 'ident';
        if (a && isStationNameArtist(a, stationName)) return 'ident';
        if (!a && stationName) {
            const tl = t.toLowerCase();
            const sl = String(stationName).trim().toLowerCase();
            if (sl && (tl === sl || tl.indexOf(sl) === 0 || sl.indexOf(tl) === 0)) return 'ident';
        }
        return 'song';
    }

    // foobar2000 shows the file name of the stream when the station sends no title
    function isFileNameTitle(title, streamUrl) {
        const tl = String(title || '').trim().toLowerCase();
        if (!tl) return false;
        if (/^https?:\/\//.test(tl) || /\.(aac|aacp|mp3|ogg|opus|flac|m3u8?|pls|asx|xspf|wav)(\?.*)?$/.test(tl)) return true;
        const slug = String(streamUrl || '').split('?')[0].split('/').filter(Boolean).pop() || '';
        return !!slug && (tl === slug.toLowerCase() || tl === slug.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, ''));
    }

    function isMissingTrackMeta(artist, title, stationName, streamUrl) {
        const a = String(artist || '').trim();
        const t = String(title || '').trim();
        const cls = classifyRadioMeta(a, t, stationName);
        if (cls === 'empty' || cls === 'ad_break' || cls === 'ident') return true;
        if (a) return false;
        const tl = t.toLowerCase();
        if (isFileNameTitle(tl, streamUrl)) return true;
        if (/^(live|stream|radio|icecast|shoutcast|listen|play|audio|hifi|midfi|lofi|live\s+stream|internet\s+radio)$/i.test(tl)) return true;
        return false;
    }

    function buildStationProbePlan(station) {
        const u = String((station && station.url) || '').trim();
        if (!/^https?:\/\//i.test(u)) return null;
        const adapter = resolveLiveMetaAdapter(u);
        if (adapter) return { kind: 'adapter', adapter: adapter, url: adapter.apiUrl };
        if (/ntslive\.net\/mixtape/i.test(u)) return null; // no song information to probe
        const m = u.match(/^(https?:\/\/[^/?#]+)(\/[^?#]*)?/i);
        if (!m) return null;
        const origin = m[1];
        const mount = m[2] || '/';
        if (/\.m3u8(\?|$)/i.test(u)) return null;
        return { kind: 'icecast', url: origin + '/status-json.xsl', fallbackUrl: origin + '/7.html', mount: mount };
    }

    function parseIcecastStatusText(bodyText, mountPath, stationName) {
        const raw = String(bodyText || '').trim();
        if (!raw) return null;
        let titleLine = '';
        if (raw.charAt(0) === '{') {
            try {
                const j = JSON.parse(raw);
                const src = j && j.icestats && j.icestats.source;
                const list = Array.isArray(src) ? src : (src ? [src] : []);
                const wantMount = String(mountPath || '').toLowerCase();
                let hit = list.find((s) => s && s.listenurl && wantMount && String(s.listenurl).toLowerCase().endsWith(wantMount));
                if (!hit && list.length === 1) hit = list[0];
                if (hit) {
                    const a = String(hit.artist || '').trim();
                    const t = String(hit.title || hit.yp_currently_playing || '').trim();
                    if (a && t) {
                        if (classifyRadioMeta(a, t, stationName) !== 'song') return null;
                        return { artist: a, title: t };
                    }
                    titleLine = t;
                }
            } catch (e) { return null; }
        } else {
            // SHOUTcast /7.html format: <body>listeners,status,peak,max,unique,bitrate,StreamTitle</body>
            const stripped = raw.replace(/<[^>]+>/g, '').trim();
            const parts = stripped.split(',');
            if (parts.length >= 7) {
                titleLine = parts.slice(6).join(',').trim();
            }
        }
        if (!titleLine) return null;
        const split = splitIcyArtistTitle('', titleLine, stationName);
        if (classifyRadioMeta(split.artist, split.title, stationName) !== 'song') return null;
        if (!split.artist && isMissingTrackMeta('', split.title, stationName, '')) return null;
        return { artist: split.artist, title: split.title };
    }

    const RADIOFRANCE_IDS = {
        fip: 7,
        fiprock: 64,
        fipjazz: 65,
        fipgroove: 66,
        fipworld: 69,
        fipnouveautes: 70,
        fipreggae: 71,
        fipelectro: 74,
        fipmetal: 77,
        francemusique: 4,
        mouv: 6,
    };

    function resolveLiveMetaAdapter(streamUrl) {
        const u = String(streamUrl || '').trim();
        if (!/^https?:\/\//i.test(u)) return null;
        const low = u.toLowerCase();
        if (low.includes('radiofrance.fr/')) {
            const m = low.match(/\/([a-z0-9]+?)(?:[-_](?:hifi|midfi|lofi|direct))?\.(?:aac|mp3|m3u8)/i)
                || low.match(/radiofrance\.fr\/([a-z0-9]+)/i);
            if (m && m[1]) {
                const key = m[1].replace(/[^a-z0-9]/g, '');
                const sid = RADIOFRANCE_IDS[key];
                if (sid) {
                    return { provider: 'radiofrance', stationId: sid, apiUrl: 'https://api.radiofrance.fr/livemeta/pull/' + sid };
                }
            }
        }
        // Only NTS 1 and 2 have a live schedule. The mixtapes do not, so they must not show the NTS 1 programme.
        if (/ntslive\.net\/stream2?(?:[\/?#]|$)/.test(low)) {
            const ch = /stream2/i.test(low) ? 1 : 0;
            return { provider: 'nts', channelIdx: ch, apiUrl: 'https://www.nts.live/api/v2/live' };
        }
        // BBC radio (HLS on akamaized.net, or proxies that keep the service id such as station=bbc_6music)
        const bbc = low.match(/(?:^|[\/=])(bbc_[a-z0-9_]+?)(?=\.isml|[\/&?.-]|$)/);
        if (bbc && /akamaized\.net|bbc\.co\.uk|bbci\.co\.uk|lsn\.lv/.test(low)) {
            return { provider: 'bbc', serviceId: bbc[1], apiUrl: 'https://rms.api.bbc.co.uk/v2/services/' + bbc[1] + '/segments/latest?experience=domestic&offset=0&limit=1' };
        }
        if (/kexp[a-z0-9.-]*\.streamguys1\.com\//.test(low)) {
            return { provider: 'kexp', apiUrl: 'https://api.kexp.org/v2/plays/?limit=1' };
        }
        if (low.includes('radioparadise.com/')) {
            let chan = 0;
            if (/mellow/i.test(low)) chan = 1;
            else if (/rock/i.test(low)) chan = 2;
            else if (/global|world|eclectic/i.test(low)) chan = 3;
            else if (/beyond/i.test(low)) chan = 5;
            return { provider: 'radioparadise', chan: chan, apiUrl: 'https://api.radioparadise.com/api/now_playing?chan=' + chan };
        }
        if (low.includes('somafm.com/')) {
            const sm = low.match(/somafm\.com\/([a-z0-9]+?)(?:-\d+|\.(?:pls|m3u|aac|mp3)|$)/i);
            if (sm && sm[1]) {
                return { provider: 'somafm', channel: sm[1], apiUrl: 'https://somafm.com/songs/' + sm[1] + '.json' };
            }
        }
        return null;
    }

    function parseLiveMetaPayload(adapter, bodyText) {
        if (!adapter || !bodyText) return null;
        let data;
        try { data = JSON.parse(String(bodyText)); } catch (e) { return null; }
        if (!data || typeof data !== 'object') return null;

        if (adapter.provider === 'radiofrance') {
            const lvl = Array.isArray(data.levels) && data.levels[0];
            if (!lvl || !Array.isArray(lvl.items)) return null;
            const uid = lvl.items[lvl.position || 0];
            const step = (uid && data.steps && data.steps[uid]) ? data.steps[uid] : null;
            if (!step) return null;
            const title = String(step.title || '').trim();
            const artist = String(step.authors || step.performers || '').trim();
            if (!title && !artist) return null;
            const endTs = Number(step.end || 0);
            const nowSec = Math.floor(Date.now() / 1000);
            const nextRefreshSec = endTs > nowSec ? Math.max(20, Math.min(240, (endTs - nowSec) + 4)) : 45;
            return {
                artist: artist,
                title: title,
                composer: String(step.composers || '').trim(),
                album: String(step.titreAlbum || '').trim(),
                coverUrl: String(step.visual || '').trim(),
                nextRefreshSec: nextRefreshSec,
                source: 'radiofrance',
            };
        }

        if (adapter.provider === 'nts') {
            const results = Array.isArray(data.results) ? data.results : [];
            const ch = results[adapter.channelIdx || 0];
            const now = ch && ch.now;
            if (!now) return null;
            const rawTitle = String(now.broadcast_title || '').trim();
            if (!rawTitle) return null;
            const split = splitIcyArtistTitle('', rawTitle, 'NTS');
            const media = now.embeds && now.embeds.details && now.embeds.details.media;
            const coverUrl = String((media && (media.picture_large || media.picture_medium_large || media.picture_medium)) || '').trim();
            return {
                artist: split.artist || 'NTS Radio',
                title: split.title || rawTitle,
                album: '',
                coverUrl: coverUrl,
                nextRefreshSec: 90,
                source: 'nts',
            };
        }

        if (adapter.provider === 'bbc') {
            // Only a segment the BBC marks as now playing (speech and news have none)
            const items = Array.isArray(data.data) ? data.data : [];
            const seg = items.find((it) => it && it.offset && it.offset.now_playing && it.titles);
            if (!seg) return null;
            const artist = String(seg.titles.primary || '').trim();
            const title = String(seg.titles.secondary || '').trim();
            if (!artist && !title) return null;
            const img = String(seg.image_url || '').trim();
            return {
                artist: artist,
                title: title,
                album: '',
                coverUrl: /^https?:\/\//i.test(img) ? img.replace('{recipe}', '400x400') : '',
                nextRefreshSec: 60,
                source: 'bbc',
            };
        }

        if (adapter.provider === 'kexp') {
            // Latest play only counts when it is a song (an "airbreak" means the DJ is talking)
            const play = Array.isArray(data.results) ? data.results[0] : null;
            if (!play || play.play_type !== 'trackplay') return null;
            const artist = String(play.artist || '').trim();
            const title = String(play.song || '').trim();
            if (!artist && !title) return null;
            return {
                artist: artist,
                title: title,
                album: String(play.album || '').trim(),
                coverUrl: String(play.image_uri || play.thumbnail_uri || '').trim(),
                nextRefreshSec: 60,
                source: 'kexp',
            };
        }

        if (adapter.provider === 'radioparadise') {
            const artist = String(data.artist || '').trim();
            const title = String(data.title || '').trim();
            if (!artist && !title) return null;
            const rem = Number(data.time || 0);
            const cover = String(data.cover || data.cover_med || '').trim();
            return {
                artist: artist,
                title: title,
                album: String(data.album || '').trim(),
                coverUrl: /^https?:\/\//i.test(cover) ? cover : '',
                nextRefreshSec: rem > 15 ? Math.max(20, Math.min(240, rem + 4)) : 60,
                source: 'radioparadise',
            };
        }

        if (adapter.provider === 'somafm') {
            const song = Array.isArray(data.songs) ? data.songs[0] : null;
            if (!song) return null;
            const artist = String(song.artist || '').trim();
            const title = String(song.title || '').trim();
            if (!artist && !title) return null;
            return {
                artist: artist,
                title: title,
                album: String(song.album || '').trim(),
                coverUrl: '',
                nextRefreshSec: 60,
                source: 'somafm',
            };
        }
        return null;
    }

    function formatCompactCount(n) {
        const num = Number(n);
        if (!Number.isFinite(num) || num <= 0) return '';
        if (num >= 1000000) return (Math.round(num / 100000) / 10).toFixed(1).replace(/\.0$/, '') + 'M';
        if (num >= 1000) return Math.round(num / 1000) + 'K';
        return String(Math.round(num));
    }

    // Compact pure-JS RFC 1321 MD5 (UTF-8 safe) for Last.fm v2.0 api_sig signing (zero external dependencies)
    function md5Hex(input) {
        const s = unescape(encodeURIComponent(String(input == null ? '' : input)));
        const n = s.length;
        const words = [];
        for (let i = 0; i < n; i++) {
            words[i >> 2] = (words[i >> 2] || 0) | (s.charCodeAt(i) << ((i % 4) * 8));
        }
        words[n >> 2] = (words[n >> 2] || 0) | (0x80 << ((n % 4) * 8));
        const bitLen = n * 8;
        const totalWords = (((n + 8) >> 6) + 1) * 16;
        while (words.length < totalWords) words.push(0);
        words[totalWords - 2] = bitLen >>> 0;
        words[totalWords - 1] = Math.floor(bitLen / 0x100000000) >>> 0;

        const K = [
            0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
            0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
            0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
            0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
            0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
            0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
            0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
            0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
        ];
        const S = [
            7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
            5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
            4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
            6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
        ];

        let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
        for (let i = 0; i < words.length; i += 16) {
            let A = a0, B = b0, C = c0, D = d0;
            for (let j = 0; j < 64; j++) {
                let F, g;
                if (j < 16) { F = (B & C) | ((~B) & D); g = j; }
                else if (j < 32) { F = (D & B) | ((~D) & C); g = (5 * j + 1) % 16; }
                else if (j < 48) { F = B ^ C ^ D; g = (3 * j + 5) % 16; }
                else { F = C ^ (B | (~D)); g = (7 * j) % 16; }
                const tmp = (A + F + K[j] + (words[i + g] || 0)) | 0;
                A = D; D = C; C = B;
                B = (B + ((tmp << S[j]) | (tmp >>> (32 - S[j])))) | 0;
            }
            a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
        }
        const toHex = (v) => {
            let out = '';
            for (let k = 0; k < 4; k++) out += ((v >>> (k * 8)) & 0xff).toString(16).padStart(2, '0');
            return out;
        };
        return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
    }

    function signLastFmParams(params, secret) {
        const keys = Object.keys(params || {}).filter((k) => k !== 'format' && k !== 'callback' && params[k] != null).sort();
        let raw = '';
        for (let i = 0; i < keys.length; i++) {
            raw += keys[i] + String(params[keys[i]]);
        }
        return md5Hex(raw + String(secret || ''));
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
        // Keep only a fitted copy of oversized sources. A 2048-square source
        // otherwise costs roughly 16 MiB even when drawn as a tiny icon.
        let rec = cache.get(filePath);
        if (rec && rec.fittedOnly) {
            if (Math.abs(rec.boxW - boxW) < 8 && Math.abs(rec.boxH - boxH) < 8) return rec.entry;
            rec = undefined; // refit from the original, never upscale a thumbnail
        }
        if (rec === undefined) {
            let raw = null;
            try {
                if (utils.FileTest(filePath, 'e')) {
                    const loaded = gdi.Image(filePath);
                    if (loaded && loaded.Width > 0 && loaded.Height > 0) raw = loaded;
                }
            } catch (e) { raw = null; }
            if (cache.size >= 128 && !cache.has(filePath)) {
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
            if (rec.raw.Width * rec.raw.Height > 256 * 256 && rec.entry) {
                if (rec.entry.bmp === rec.raw) {
                    // A failed resize must still draw, but should not pin a huge source.
                    cache.delete(filePath);
                } else {
                    rec.fittedOnly = true;
                    rec.raw = null;
                }
            }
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

    // Share geometry between painting and hit testing. The 12px gutter is easier to grab
    // than the visible thumb, and the value can be in pixels or console rows.
    function createScrollbar(setValue) {
        let track = null, grab = null, pressed = false;
        function draw(gr, right, top, height, page, total, value) {
            if (height < 4 || total <= page || page <= 0) return;
            const size = Math.min(Math.floor(height * 0.9),
                Math.max(scalePx(22), Math.round(height * page / total)));
            const range = total - page;
            const travel = height - size;
            const y = top + Math.round(travel * Math.max(0, Math.min(1, value / range)));
            track = { right, top, height, page, value, range, travel, y, size };
            const width = scalePx(grab === null ? 5 : 7);
            gr.FillSolidRect(right - width - scalePx(3), top, width, height, THEME.borderSoft);
            gr.FillSolidRect(right - width - scalePx(3), y, width, size, grab === null ? THEME.textMuted : THEME.accent);
        }
        function set(next) {
            const value = Math.max(0, Math.min(track.range, Math.round(next)));
            if (value !== track.value) {
                track.value = value;
                setValue(value);
                window.Repaint();
            }
        }
        function down(x, y) {
            pressed = false;
            grab = null;
            if (!track || x < track.right - scalePx(12) || x >= track.right ||
                y < track.top || y >= track.top + track.height) return false;
            pressed = true;
            if (y < track.y || y >= track.y + track.size) {
                set(track.value + (y < track.y ? -track.page : track.page));
            } else {
                grab = y - track.y;
                window.Repaint();
            }
            return true;
        }
        function move(x, y) {
            if (track && grab !== null) set((y - track.top - grab) * track.range / track.travel);
            return pressed;
        }
        function up() {
            const consumed = pressed;
            pressed = false;
            if (grab !== null) { grab = null; window.Repaint(); }
            return consumed;
        }
        return { draw, down, move, up, reset() { track = null; } };
    }

    return {
        createScrollbar, createPaintCache, repaintArea, steadyBitrate, saveJsonFile, loadJsonFile, supersedePlayback, artworkSource,
        DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_WORDBREAK, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
        IDC_ARROW, IDC_HAND, MF_STRING, MF_CHECKED, MF_SEPARATOR,
        RGB, RGBA, blendCol, withAlpha, THEME, getThemePreset, applyThemePreset, restoreThemeColours, DPI_SCALE, scalePx,
        makeFont, makeMonoFont, extractAccentColor, drawRoundedCard, drawBadgePill, drawBevelButton, stationFrequency,
        safePushClip, safePopClip, createFittedBitmap, getCachedLogo, drawBitmapFit,
        evalTF, APP_VERSION, GITHUB_REPO, compareSemver,
        USER_DATA_DIR, STATIONS_DIR, CATALOG_PATH, WISHLIST_PATH, ARTIST_CACHE_DIR, MASTER_M3U_PATH, LYRICS_DIR,
        loadWatchlist, saveWatchlist, addWatchEntry, removeWatchEntry, matchWatchlist,
        loadCatalog, saveCatalog, updateStationOptions, checkStationQuality, findStation, shortUrlHash, playStation, stopPlayback, noteBackup, dropBackupItem, pickBackupUrl, findBackupUrl, pickBetterStream, keepPicked, nameRadioItems, unnamedStreams, stationKey, savedStation, addPlaylistFileNative, openAddedStation, handleLocationsAdded,
        urlsMatch, initialsFromName, colorFromString, ensureDir, sanitizeFilename, cleanRadioMeta,
        openUrlExternal, youtubeSearchUrl, spotifySearchUrl, openSpotifySearch, splitIcyArtistTitle, formatSampleRate, deriveStationNameFromUrl,
        useLegacyProbe, requestDirectoryTune, getPlaylistText, handlePlaylistHttpDone, addDirectStation, parseStreamUrlList, addDirectStationsBulk, cancelPlaylists, hasVolatileAuthToken, exportCatalogToM3u, exportCatalogToCsv, parseM3uText, parseCsvText, importStationsFromFile,
        readStationPack, countPackStations, countMissingPackStations, addStationPack, removeStationPack, applyStationPackRequest,
        classifyRadioMeta, isFileNameTitle, isMissingTrackMeta, isStationNameArtist, resolveLiveMetaAdapter, parseLiveMetaPayload,
        buildStationProbePlan, parseIcecastStatusText,
        md5Hex, signLastFmParams, formatCompactCount,
    };
})();

// Overlay popup menus: FT_MENU (menu API) and FT_OVL (GDI overlay engine), shared by all panels
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_menu.js');
