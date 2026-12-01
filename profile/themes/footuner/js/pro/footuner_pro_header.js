// FooTuner Pro x64 — Top Command, Radio Directories, Transport & Volume Bar
// Load shared theme + legacy FooTuner directory modules cleanly ONCE at script init (zero const collisions, zero click-time include crashes)
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

// Load directory dependencies in the exact order expected by smoralis/footuner (helpers.js declares WshShell, fso, MF_*, DT_*, IDC_*, _jsonParse, _isFile, ONE_DAY)
(function loadLegacyDirLibs() {
    const libs = [
        'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js',
        'themes\\footuner\\js\\samples\\complete\\js\\helpers.js',
        'themes\\footuner\\bin\\he.js',
    ];
    for (let i = 0; i < libs.length; i++) {
        const p = fb.ProfilePath + libs[i];
        if (utils.FileTest(p, 'e')) include(p);
    }
})();

// Shared globals required by tunein.js, crb.js, live365.js, and icecast.js
let bs = 54;
let statustext = 'Idle';
let xmlhttp = new ActiveXObject('Microsoft.XMLHTTP');
let ml_arr = [];

const ffprobe_exe = fb.ProfilePath + 'themes\\footuner\\bin\\ffprobe.exe';
const jq_exe = fb.ProfilePath + 'themes\\footuner\\bin\\jq.exe';
const download_vbs = fb.ProfilePath + 'themes\\footuner\\bin\\download.vbs';
const temp_folder = fb.ProfilePath + 'themes\\footuner\\temp\\';

function makeCRCTable() {
    const crcTable = [];
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
        }
        crcTable[n] = c;
    }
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

function ml_get_ids() {
    ml_arr = [];
    try {
        const media = fb.GetLibraryItems();
        if (!media) return;
        const arr = media.Convert();
        for (let i = 0; i < arr.length; i++) {
            const f = arr[i].GetFileInfo();
            if (!f) continue;
            const tags = ['STREAM_TUNEIN_ID', 'STREAM_CRB_ID', 'STREAM_LIVE365_MOUNT_ID', 'STREAM_ID_CRC32'];
            for (let t = 0; t < tags.length; t++) {
                const idx = f.MetaFind(tags[t]);
                if (idx !== -1) ml_arr.push(f.MetaValue(idx, 0));
            }
        }
    } catch (e) {}
}

// Now include the 4 radio directory modules cleanly at startup (tunein.js declares userdata_folder & settings_file; icecast.js declares url2mtag_bat)
(function loadDirectoryModules() {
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
})();

// Ensure folders exist after tunein.js defines userdata_folder
const mtags_folder = (typeof userdata_folder !== 'undefined' ? userdata_folder : (fb.FoobarPath + 'user-data\\')) + 'mtags\\';
const recordings_folder = (typeof userdata_folder !== 'undefined' ? userdata_folder : (fb.FoobarPath + 'user-data\\')) + 'recordings\\';
try {
    if (typeof fso !== 'undefined') {
        if (!fso.FolderExists(mtags_folder)) fso.CreateFolder(mtags_folder);
        if (!fso.FolderExists(temp_folder)) fso.CreateFolder(temp_folder);
    }
} catch (e) {}

// Encapsulate all Header UI state inside a strict closure so nothing collides with directory globals
const FT_HEADER = (function () {
    'use strict';

    const {
        DT_LEFT: H_LEFT, DT_CENTER: H_CENTER, DT_VCENTER: H_VCENTER, DT_SINGLELINE: H_SINGLE,
        DT_NOPREFIX: H_NOPREFIX, DT_END_ELLIPSIS: H_ELLIPSIS,
        IDC_ARROW: H_ARROW, IDC_HAND: H_HAND,
        THEME, blendCol, withAlpha, makeFont, drawRoundedCard, drawBadgePill,
        MASTER_M3U_PATH,
    } = FT_PRO;

    const hdrSettingsFile = (typeof settings_file !== 'undefined') ? settings_file : (fb.FoobarPath + 'user-data\\settings.ini');
    const hdrUrlBat = (typeof url2mtag_bat !== 'undefined') ? url2mtag_bat : ('"' + fb.ProfilePath + 'themes\\footuner\\bin\\url2mtag.bat"');

    let ww = 0, wh = 0;
    let hotId = '';
    let downId = '';
    let dragVol = false;
    let statusNote = '';
    let statusTimer = null;

    const fBrand = makeFont(13, true);
    const fBadge = makeFont(9, true);
    const fBtn = makeFont(11, false);
    const fBtnBold = makeFont(11, true);
    const fSmall = makeFont(10, false);

    let hitZones = [];
    let volRect = { x: 0, y: 0, w: 0, h: 0 };

    function setTempStatus(msg) {
        statusNote = String(msg || '');
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (statusNote) {
            statusTimer = setTimeout(() => { statusNote = ''; window.Repaint(); }, 4500);
        }
        window.Repaint();
    }

    function getStreamBadge() {
        if (statusNote) return statusNote;
        if (!fb.IsPlaying) return 'Idle \u00B7 Ready';
        if (fb.IsPaused) return 'Paused';
        try {
            const codec = fb.TitleFormat('[%codec%]').Eval() || '';
            const br = fb.TitleFormat('[%bitrate%]').Eval() || '';
            if (codec && br) return 'LIVE \u00B7 ' + codec.toUpperCase() + ' ' + br + ' kbps';
            if (codec) return 'LIVE \u00B7 ' + codec.toUpperCase();
        } catch (e) {}
        return 'LIVE STREAM';
    }

    function addStreamByUrl() {
        let url = '';
        try {
            url = utils.InputBox(window.ID, 'Enter internet radio stream URL (http/https/m3u/pls):', 'FooTuner Pro - Add Radio Stream', '', true);
        } catch (e) { return; }
        if (!url || !String(url).trim()) return;
        url = String(url).trim();
        if (!/^https?:\/\//i.test(url)) {
            setTempStatus('URL must start with http:// or https://');
            return;
        }
        setTempStatus('Probing stream...');
        try {
            WshShell.Run(hdrUrlBat + ' "' + url.replace(/"/g, '') + '"', 0, false);
        } catch (e) {
            setTempStatus('Failed to run url2mtag');
        }
    }

    function toggleRecording() {
        try {
            const rec = String(utils.ReadINI(hdrSettingsFile, 'streamwriter', 'recording') || '0');
            const swExe = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\streamwriter.exe"';
            const exitSw = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\ExitSW.exe"';
            if (rec === '1') {
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'recording', 0);
                WshShell.Run(exitSw, 0, false);
                setTempStatus('Recording stopped');
            } else {
                const np = fb.GetNowPlaying();
                if (!np) { setTempStatus('Play a station first to record'); return; }
                const streamUrl = fb.TitleFormat('[%path%]').EvalWithMetadb(np);
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'recording', 1);
                utils.WriteINI(hdrSettingsFile, 'streamwriter', 'url', streamUrl);
                WshShell.Run(swExe + ' "' + streamUrl + '"', 1, false);
                setTempStatus('Recording started');
            }
        } catch (e) {
            setTempStatus('Recorder unavailable');
        }
    }

    function isRecording() {
        try { return String(utils.ReadINI(hdrSettingsFile, 'streamwriter', 'recording') || '0') === '1'; } catch (e) { return false; }
    }

    function loadAllRadioPlaylist() {
        try {
            if (utils.FileTest(MASTER_M3U_PATH, 'e')) {
                WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" "' + MASTER_M3U_PATH + '"', 0, false);
                setTempStatus('Loaded Internet Radio playlist');
            }
        } catch (e) {}
    }

    function runDirectoryMenu(name, fn) {
        try {
            bs = Math.max(32, wh || 54);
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

    function layoutZones() {
        hitZones = [];
        if (ww < 100 || wh < 24) return;
        const compact = ww < 1180;
        const ultraCompact = ww < 900;
        const cy = Math.floor(wh / 2);
        const pillH = Math.min(30, wh - 14);
        const pillY = cy - Math.floor(pillH / 2);

        let lx = 14 + (ultraCompact ? 34 : 126);

        const dirs = [
            { id: 'dir_crb', label: compact ? 'CRB' : 'RadioBrowser', tip: 'Search Community Radio Browser' },
            { id: 'dir_tunein', label: 'TuneIn', tip: 'Browse TuneIn Radio Directory' },
            { id: 'dir_live365', label: compact ? 'L365' : 'Live365', tip: 'Browse Live365 Directory' },
            { id: 'dir_icecast', label: compact ? 'Ice' : 'Icecast', tip: 'Search Icecast Directory' },
            { id: 'dir_url', label: compact ? '+ URL' : '+ Stream', tip: 'Add custom radio URL' },
        ];
        for (let i = 0; i < dirs.length; i++) {
            const d = dirs[i];
            const w = compact ? 48 : (d.label.length * 7 + 22);
            if (lx + w < ww * 0.44) {
                hitZones.push({ id: d.id, x: lx, y: pillY, w: w, h: pillH, label: d.label, kind: 'dir', tip: d.tip });
                lx += w + 6;
            }
        }

        const playSz = Math.min(36, wh - 10);
        const smSz = Math.min(28, wh - 14);
        const recW = compact ? 42 : 52;
        const clusterW = smSz + 8 + playSz + 8 + smSz + 8 + smSz + 12 + recW;
        let cx = Math.max(lx + 10, Math.floor((ww - clusterW) / 2));

        hitZones.push({ id: 'tr_prev', x: cx, y: cy - Math.floor(smSz / 2), w: smSz, h: smSz, kind: 'icon', icon: 'prev', tip: 'Previous Station' });
        cx += smSz + 8;
        hitZones.push({ id: 'tr_play', x: cx, y: cy - Math.floor(playSz / 2), w: playSz, h: playSz, kind: 'play', tip: 'Play / Pause' });
        cx += playSz + 8;
        hitZones.push({ id: 'tr_stop', x: cx, y: cy - Math.floor(smSz / 2), w: smSz, h: smSz, kind: 'icon', icon: 'stop', tip: 'Stop Playback' });
        cx += smSz + 8;
        hitZones.push({ id: 'tr_next', x: cx, y: cy - Math.floor(smSz / 2), w: smSz, h: smSz, kind: 'icon', icon: 'next', tip: 'Next Station' });
        cx += smSz + 12;
        hitZones.push({ id: 'tr_rec', x: cx, y: pillY, w: recW, h: pillH, kind: 'rec', label: 'REC', tip: 'Record Stream with StreamWriter' });

        let rx = ww - 14;
        const menuSz = smSz;
        rx -= menuSz;
        hitZones.push({ id: 'act_menu', x: rx, y: cy - Math.floor(menuSz / 2), w: menuSz, h: menuSz, kind: 'icon', icon: 'menu', tip: 'FooTuner Menu & Preferences' });
        rx -= 10;

        const volW = compact ? 76 : 104;
        rx -= volW;
        volRect = { x: rx, y: cy - 10, w: volW, h: 20 };
        rx -= 6;

        const muteSz = smSz;
        rx -= muteSz;
        hitZones.push({ id: 'act_mute', x: rx, y: cy - Math.floor(muteSz / 2), w: muteSz, h: muteSz, kind: 'icon', icon: 'vol', tip: 'Mute / Unmute' });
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
            gr.FillRoundRect(cx - 5, cy - 5, 10, 10, 2, 2, col);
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
        return x >= volRect.x - 4 && x <= volRect.x + volRect.w + 4 && y >= volRect.y && y <= volRect.y + volRect.h;
    }

    function applyVolAt(x) {
        const norm = (x - volRect.x) / Math.max(1, volRect.w);
        fb.Volume = normToVol(norm);
        window.Repaint();
    }

    function showAppMenu(x, y) {
        try {
            const m = window.CreatePopupMenu();
            m.AppendMenuItem(0, 1, 'Load All Internet Radio Stations (.m3u8)');
            m.AppendMenuItem(0, 2, 'Add Radio Stream by URL...');
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(0, 3, 'Preferences...');
            m.AppendMenuItem(0, 4, 'View Console');
            m.AppendMenuItem(0x800, 0, '');
            m.AppendMenuItem(0, 5, 'Configure Header Panel...');
            const idx = m.TrackPopupMenu(x, y);
            if (idx === 1) loadAllRadioPlaylist();
            else if (idx === 2) addStreamByUrl();
            else if (idx === 3) fb.ShowPreferences();
            else if (idx === 4) fb.ShowConsole();
            else if (idx === 5) window.ShowConfigure();
        } catch (e) {}
    }

    return {
        setTempStatus,
        on_size(w, h) {
            ww = w || window.Width;
            wh = h || window.Height;
            bs = Math.max(32, wh);
            layoutZones();
        },
        on_paint(gr) {
            gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
            gr.FillSolidRect(0, wh - 1, ww, 1, THEME.borderSoft);
            if (ww < 80 || wh < 20) return;
            if (!hitZones.length) layoutZones();

            const cy = Math.floor(wh / 2);

            gr.SetSmoothingMode(4);
            const dotCol = fb.IsPlaying && !fb.IsPaused ? THEME.accent : THEME.textMuted;
            gr.FillEllipse(14, cy - 5, 10, 10, dotCol);
            if (ww >= 900) {
                gr.GdiDrawText('FooTuner', fBrand, THEME.textPrimary, 30, 0, 74, wh, H_LEFT | H_VCENTER | H_SINGLE | H_NOPREFIX);
                drawBadgePill(gr, 'x64', fBadge, 100, cy - 8, 16, THEME.accentSoft, THEME.accent, withAlpha(THEME.accent, 90));
            }

            const recActive = isRecording();
            for (let i = 0; i < hitZones.length; i++) {
                const z = hitZones[i];
                const isHot = (hotId === z.id);
                const isDown = (downId === z.id);
                if (z.kind === 'dir') {
                    const bg = isDown ? THEME.surfaceActive : (isHot ? THEME.surface3 : THEME.surface2);
                    const bd = isHot ? THEME.accent : THEME.border;
                    const fg = isHot ? THEME.textPrimary : THEME.textSecondary;
                    drawRoundedCard(gr, z.x, z.y, z.w, z.h, 6, bg, bd, 1);
                    gr.GdiDrawText(z.label, isHot ? fBtnBold : fBtn, fg, z.x + 2, z.y, z.w - 4, z.h, H_CENTER | H_VCENTER | H_SINGLE | H_ELLIPSIS | H_NOPREFIX);
                } else if (z.kind === 'play') {
                    const bg = isDown ? THEME.accentDim : (isHot ? blendCol(THEME.accent, THEME.white, 0.14) : THEME.accent);
                    gr.FillEllipse(z.x, z.y, z.w, z.h, bg);
                    const iconName = (fb.IsPlaying && !fb.IsPaused) ? 'pause' : 'play';
                    drawVectorIcon(gr, iconName, z.x, z.y, z.w, z.h, THEME.canvas);
                } else if (z.kind === 'rec') {
                    const bg = recActive ? withAlpha(THEME.danger, 45) : (isHot ? THEME.surface3 : THEME.surface2);
                    const bd = recActive ? THEME.danger : (isHot ? THEME.danger : THEME.border);
                    const fg = recActive ? THEME.danger : (isHot ? THEME.textPrimary : THEME.textSecondary);
                    drawRoundedCard(gr, z.x, z.y, z.w, z.h, 6, bg, bd, 1);
                    gr.FillEllipse(z.x + 7, z.y + Math.floor(z.h / 2) - 3, 6, 6, recActive ? THEME.danger : THEME.textMuted);
                    gr.GdiDrawText('REC', fBadge, fg, z.x + 15, z.y, z.w - 18, z.h, H_LEFT | H_VCENTER | H_SINGLE | H_NOPREFIX);
                } else if (z.kind === 'icon') {
                    if (isHot || isDown) {
                        drawRoundedCard(gr, z.x, z.y, z.w, z.h, 6, isDown ? THEME.surfaceActive : THEME.surface3, THEME.border, 1);
                    }
                    drawVectorIcon(gr, z.icon, z.x, z.y, z.w, z.h, isHot ? THEME.textPrimary : THEME.textSecondary);
                }
            }

            const trRight = hitZones.reduce((m, z) => (z.id === 'tr_rec' ? z.x + z.w : m), 0);
            const volLeft = hitZones.reduce((m, z) => (z.id === 'act_mute' ? z.x : m), ww);
            const avail = volLeft - trRight - 24;
            if (avail > 110) {
                const badgeTxt = getStreamBadge();
                const bw = Math.min(avail, gr.CalcTextWidth(badgeTxt, fSmall) + 20);
                const bx = trRight + Math.floor((volLeft - trRight - bw) / 2);
                const isLive = fb.IsPlaying && !fb.IsPaused;
                drawRoundedCard(gr, bx, cy - 11, bw, 22, 11, THEME.canvas, isLive ? withAlpha(THEME.accent, 90) : THEME.borderSoft, 1);
                gr.GdiDrawText(badgeTxt, fSmall, isLive ? THEME.accent : THEME.textSecondary, bx + 8, cy - 11, bw - 16, 22, H_CENTER | H_VCENTER | H_SINGLE | H_ELLIPSIS | H_NOPREFIX);
            }

            if (volRect.w > 20) {
                const norm = volToNorm(fb.Volume);
                const trackY = cy - 2;
                drawRoundedCard(gr, volRect.x, trackY, volRect.w, 4, 2, THEME.surface3, null, 0);
                const fillW = Math.max(4, Math.round(volRect.w * norm));
                drawRoundedCard(gr, volRect.x, trackY, fillW, 4, 2, dragVol ? THEME.accent : blendCol(THEME.accent, THEME.info, 0.25), null, 0);
                const knobX = volRect.x + Math.max(0, Math.min(volRect.w - 10, Math.round(volRect.w * norm) - 5));
                gr.FillEllipse(knobX, cy - 5, 10, 10, THEME.textPrimary);
            }
        },
        on_mouse_move(x, y) {
            if (dragVol) { applyVolAt(x); return; }
            const z = hitTest(x, y);
            const nextHot = z ? z.id : '';
            if (nextHot !== hotId) {
                hotId = nextHot;
                window.SetCursor((z || inVol(x, y)) ? H_HAND : H_ARROW);
                window.Repaint();
            } else if (inVol(x, y)) {
                window.SetCursor(H_HAND);
            }
        },
        on_mouse_leave() {
            if (hotId || downId) { hotId = ''; downId = ''; window.Repaint(); }
        },
        on_mouse_lbtn_down(x, y) {
            if (inVol(x, y)) { dragVol = true; applyVolAt(x); return; }
            const z = hitTest(x, y);
            if (z) { downId = z.id; window.Repaint(); }
        },
        on_mouse_lbtn_up(x, y) {
            if (dragVol) { dragVol = false; window.Repaint(); return; }
            const z = hitTest(x, y);
            const wasDown = downId;
            downId = '';
            window.Repaint();
            if (!z || z.id !== wasDown) return;

            try {
                switch (z.id) {
                    case 'tr_play': fb.PlayOrPause(); break;
                    case 'tr_stop': fb.Stop(); break;
                    case 'tr_prev': fb.Prev(); break;
                    case 'tr_next': fb.Next(); break;
                    case 'tr_rec': toggleRecording(); break;
                    case 'act_mute': fb.VolumeMute(); break;
                    case 'dir_url': addStreamByUrl(); break;
                    case 'dir_crb':
                        runDirectoryMenu('RadioBrowser', typeof crb_main_menu === 'function' ? crb_main_menu : null);
                        break;
                    case 'dir_tunein':
                        runDirectoryMenu('TuneIn', typeof tunein_main_menu === 'function' ? tunein_main_menu : null);
                        break;
                    case 'dir_live365':
                        runDirectoryMenu('Live365', typeof live365_main_menu === 'function' ? live365_main_menu : null);
                        break;
                    case 'dir_icecast':
                        runDirectoryMenu('Icecast', typeof icecast_main_menu === 'function' ? icecast_main_menu : null);
                        break;
                    case 'act_menu':
                        showAppMenu(z.x, z.y + z.h);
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
function on_mouse_move(x, y) { FT_HEADER.on_mouse_move(x, y); }
function on_mouse_leave() { FT_HEADER.on_mouse_leave(); }
function on_mouse_lbtn_down(x, y) { FT_HEADER.on_mouse_lbtn_down(x, y); }
function on_mouse_lbtn_up(x, y) { FT_HEADER.on_mouse_lbtn_up(x, y); }
function on_mouse_rbtn_up(x, y) { return FT_HEADER.on_mouse_rbtn_up(x, y); }
function on_mouse_wheel(step) { FT_HEADER.on_mouse_wheel(step); }
function on_volume_change() { window.Repaint(); }
function on_playback_starting() { window.Repaint(); }
function on_playback_new_track() { window.Repaint(); }
function on_playback_pause() { window.Repaint(); }
function on_playback_stop() { window.Repaint(); }
function on_playback_dynamic_info() { window.Repaint(); }
function on_playback_dynamic_info_track() { window.Repaint(); }
function on_library_items_added() { ml_get_ids(); window.NotifyOthers('footuner_reload_stations', '1'); }
function on_library_items_removed() { ml_get_ids(); window.NotifyOthers('footuner_reload_stations', '1'); }
function on_notify_data(name, info) {
    if ((name === 'notify' || name === 'tunein') && info) FT_HEADER.setTempStatus(String(info));
}

ml_get_ids();
