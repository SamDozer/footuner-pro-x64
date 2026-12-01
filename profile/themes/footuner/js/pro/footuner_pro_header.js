'use strict';

// FooTuner Pro x64 — Top Command, Radio Directories, Transport & Volume Bar
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_RIGHT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, blendCol, withAlpha, makeFont, drawRoundedCard, drawBadgePill,
    MASTER_M3U_PATH,
} = FT_PRO;

// Load existing hardened radio directory search modules (crb, tunein, live365, icecast) if present
const WshShell = new ActiveXObject('WScript.Shell');
const fso = new ActiveXObject('Scripting.FileSystemObject');
const userdata_folder = fb.FoobarPath + 'user-data\\';
const mtags_folder = userdata_folder + 'mtags\\';
const recordings_folder = userdata_folder + 'recordings\\';
const settings_file = userdata_folder + 'settings.ini';
const url2mtag_bat = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\url2mtag.bat"';

let _dirModulesLoaded = false;
function ensureDirectoryModules() {
    if (_dirModulesLoaded) return;
    _dirModulesLoaded = true;
    const files = [
        'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js',
        'themes\\footuner\\js\\samples\\complete\\js\\helpers.js',
        'themes\\footuner\\js\\crb.js',
        'themes\\footuner\\js\\tunein.js',
        'themes\\footuner\\js\\live365.js',
        'themes\\footuner\\js\\icecast.js',
    ];
    for (let i = 0; i < files.length; i++) {
        try {
            const p = fb.ProfilePath + files[i];
            if (utils.FileTest(p, 'e')) include(p);
        } catch (e) {
            console.log('FooTuner Pro dir module warn:', files[i], e);
        }
    }
}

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
        url = utils.InputBox(window.ID, 'Enter internet radio stream URL (http/https/m3u/pls):', 'FooTuner Pro — Add Radio Stream', '', true);
    } catch (e) { return; }
    if (!url || !url.trim()) return;
    url = url.trim();
    if (!/^https?:\/\//i.test(url)) {
        setTempStatus('URL must start with http:// or https://');
        return;
    }
    setTempStatus('Probing stream...');
    try {
        WshShell.Run(url2mtag_bat + ' "' + url.replace(/"/g, '') + '"', 0, false);
    } catch (e) {}
}

function toggleRecording() {
    try {
        const rec = String(utils.ReadINI(settings_file, 'streamwriter', 'recording') || '0');
        const swExe = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\streamwriter.exe"';
        const exitSw = '"' + fb.ProfilePath + 'themes\\footuner\\bin\\streamwriter\\ExitSW.exe"';
        if (rec === '1') {
            utils.WriteINI(settings_file, 'streamwriter', 'recording', 0);
            WshShell.Run(exitSw, 0, false);
            setTempStatus('Recording stopped');
        } else {
            const np = fb.GetNowPlaying();
            if (!np) { setTempStatus('Play a station first to record'); return; }
            const streamUrl = fb.TitleFormat('[%path%]').EvalWithMetadb(np);
            utils.WriteINI(settings_file, 'streamwriter', 'recording', 1);
            utils.WriteINI(settings_file, 'streamwriter', 'url', streamUrl);
            WshShell.Run(swExe + ' "' + streamUrl + '"', 1, false);
            setTempStatus('Recording started');
        }
    } catch (e) {
        setTempStatus('Recorder unavailable');
    }
}

function isRecording() {
    try { return String(utils.ReadINI(settings_file, 'streamwriter', 'recording') || '0') === '1'; } catch (e) { return false; }
}

function loadAllRadioPlaylist() {
    try {
        if (utils.FileTest(MASTER_M3U_PATH, 'e')) {
            WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" "' + MASTER_M3U_PATH + '"', 0, false);
            setTempStatus('Loaded Internet Radio playlist');
        }
    } catch (e) {}
}

function layoutZones() {
    hitZones = [];
    if (ww < 100 || wh < 24) return;
    const compact = ww < 1180;
    const ultraCompact = ww < 900;
    const cy = Math.floor(wh / 2);
    const pillH = Math.min(30, wh - 14);
    const pillY = cy - Math.floor(pillH / 2);

    // 1. Left: Brand + Radio Directories
    let lx = 14;
    // Brand area width
    lx += ultraCompact ? 34 : 126;

    const dirs = [
        { id: 'dir_crb', label: compact ? 'CRB' : 'RadioBrowser', tip: 'Search Community Radio Browser' },
        { id: 'dir_tunein', label: compact ? 'TuneIn' : 'TuneIn', tip: 'Browse TuneIn Radio Directory' },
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

    // 2. Center: Transport cluster (Prev, Play/Pause CTA, Stop, Next, REC)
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

    // 3. Right: Volume slider + Mute + Settings menu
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
        const pts = [cx - 4, cy - 6, cx + 7, cy, cx - 4, cy + 6];
        gr.FillPolygon(col, 0, pts);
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
    // Map -60dB..0dB smoothly to 0..1
    const clamped = Math.max(-60, Math.min(0, db));
    return Math.pow((clamped + 60) / 60, 1.6);
}

function normToVol(n) {
    const t = Math.max(0, Math.min(1, n));
    if (t <= 0.01) return -100;
    return -60 + 60 * Math.pow(t, 1 / 1.6);
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    layoutZones();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    // Crisp subtle bottom divider
    gr.FillSolidRect(0, wh - 1, ww, 1, THEME.borderSoft);
    if (ww < 80 || wh < 20) return;
    if (!hitZones.length) layoutZones();

    const cy = Math.floor(wh / 2);

    // 1. Brand mark
    gr.SetSmoothingMode(4);
    const dotCol = fb.IsPlaying && !fb.IsPaused ? THEME.accent : THEME.textMuted;
    gr.FillEllipse(14, cy - 5, 10, 10, dotCol);
    if (ww >= 900) {
        gr.GdiDrawText('FooTuner', fBrand, THEME.textPrimary, 30, 0, 74, wh, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        drawBadgePill(gr, 'x64', fBadge, 100, cy - 8, 16, THEME.accentSoft, THEME.accent, withAlpha(THEME.accent, 90));
    }

    // 2. Interactive buttons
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
            gr.GdiDrawText(z.label, isHot ? fBtnBold : fBtn, fg, z.x + 2, z.y, z.w - 4, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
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
            gr.GdiDrawText('REC', fBadge, fg, z.x + 15, z.y, z.w - 18, z.h, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        } else if (z.kind === 'icon') {
            if (isHot || isDown) {
                drawRoundedCard(gr, z.x, z.y, z.w, z.h, 6, isDown ? THEME.surfaceActive : THEME.surface3, THEME.border, 1);
            }
            drawVectorIcon(gr, z.icon, z.x, z.y, z.w, z.h, isHot ? THEME.textPrimary : THEME.textSecondary);
        }
    }

    // 3. Status pill between transport and volume if space permits
    const trRight = hitZones.reduce((m, z) => (z.id === 'tr_rec' ? z.x + z.w : m), 0);
    const volLeft = hitZones.reduce((m, z) => (z.id === 'act_mute' ? z.x : m), ww);
    const avail = volLeft - trRight - 24;
    if (avail > 110) {
        const badgeTxt = getStreamBadge();
        const bw = Math.min(avail, gr.CalcTextWidth(badgeTxt, fSmall) + 20);
        const bx = trRight + Math.floor((volLeft - trRight - bw) / 2);
        const isLive = fb.IsPlaying && !fb.IsPaused;
        drawRoundedCard(gr, bx, cy - 11, bw, 22, 11, THEME.canvas, isLive ? withAlpha(THEME.accent, 90) : THEME.borderSoft, 1);
        gr.GdiDrawText(badgeTxt, fSmall, isLive ? THEME.accent : THEME.textSecondary, bx + 8, cy - 11, bw - 16, 22, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    // 4. Volume slider
    if (volRect.w > 20) {
        const norm = volToNorm(fb.Volume);
        const trackY = cy - 2;
        drawRoundedCard(gr, volRect.x, trackY, volRect.w, 4, 2, THEME.surface3, null, 0);
        const fillW = Math.max(4, Math.round(volRect.w * norm));
        drawRoundedCard(gr, volRect.x, trackY, fillW, 4, 2, dragVol ? THEME.accent : blendCol(THEME.accent, THEME.info, 0.25), null, 0);
        const knobX = volRect.x + Math.max(0, Math.min(volRect.w - 10, Math.round(volRect.w * norm) - 5));
        gr.FillEllipse(knobX, cy - 5, 10, 10, THEME.textPrimary);
    }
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

function on_mouse_move(x, y) {
    if (dragVol) {
        applyVolAt(x);
        return;
    }
    const z = hitTest(x, y);
    const nextHot = z ? z.id : '';
    if (nextHot !== hotId) {
        hotId = nextHot;
        window.SetCursor((z || inVol(x, y)) ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    } else if (inVol(x, y)) {
        window.SetCursor(IDC_HAND);
    }
}

function on_mouse_leave() {
    if (hotId || downId) {
        hotId = '';
        downId = '';
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (inVol(x, y)) {
        dragVol = true;
        applyVolAt(x);
        return;
    }
    const z = hitTest(x, y);
    if (z) {
        downId = z.id;
        window.Repaint();
    }
}

function on_mouse_lbtn_up(x, y) {
    if (dragVol) {
        dragVol = false;
        window.Repaint();
        return;
    }
    const z = hitTest(x, y);
    const wasDown = downId;
    downId = '';
    window.Repaint();
    if (!z || z.id !== wasDown) return;

    switch (z.id) {
        case 'tr_play': fb.PlayOrPause(); break;
        case 'tr_stop': fb.Stop(); break;
        case 'tr_prev': fb.Prev(); break;
        case 'tr_next': fb.Next(); break;
        case 'tr_rec': toggleRecording(); break;
        case 'act_mute': fb.VolumeMute(); break;
        case 'dir_url': addStreamByUrl(); break;
        case 'dir_crb':
            ensureDirectoryModules();
            if (typeof crb_main_menu === 'function') crb_main_menu();
            break;
        case 'dir_tunein':
            ensureDirectoryModules();
            if (typeof tunein_main_menu === 'function') tunein_main_menu();
            break;
        case 'dir_live365':
            ensureDirectoryModules();
            if (typeof live365_main_menu === 'function') live365_main_menu();
            break;
        case 'dir_icecast':
            ensureDirectoryModules();
            if (typeof ic_main_menu === 'function') ic_main_menu();
            break;
        case 'act_menu':
            showAppMenu(z.x, z.y + z.h);
            break;
    }
}

function on_mouse_wheel(step) {
    if (step > 0) fb.VolumeUp();
    else fb.VolumeDown();
}

function showAppMenu(x, y) {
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
}

function on_mouse_rbtn_up(x, y) {
    showAppMenu(x, y);
    return true;
}

function on_volume_change() { window.Repaint(); }
function on_playback_starting() { window.Repaint(); }
function on_playback_new_track() { window.Repaint(); }
function on_playback_pause() { window.Repaint(); }
function on_playback_stop() { window.Repaint(); }
function on_playback_dynamic_info() { window.Repaint(); }
function on_playback_dynamic_info_track() { window.Repaint(); }
function on_notify_data(name, info) {
    if (name === 'notify' && info) setTempStatus(String(info));
}
