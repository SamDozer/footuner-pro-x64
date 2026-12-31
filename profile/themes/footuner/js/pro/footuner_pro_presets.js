'use strict';

// FooTuner Pro x64 — Modern Dark Responsive QuickPresets Dock (Banks 1-100)
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, scalePx, makeFont, makeMonoFont, drawBevelButton, applyThemePreset,
    getCachedLogo, drawBitmapFit, createPaintCache, saveJsonFile, loadJsonFile, evalTF, ensureDir, STATIONS_DIR,
    loadCatalog, findStation, playStation, handleLocationsAdded, urlsMatch, initialsFromName, colorFromString,
} = FT_PRO;

const PRESETS_PATH = STATIONS_DIR + 'quickpresets_pro.json';
const TOTAL_SLOTS = 100;

let ww = 0, wh = 0;
let bankIdx = 0;
let anchorSlot = 0; // first preset of the page the user opened: stays in view when the window is resized
let keySlot = -1;   // preset chosen with the keyboard
let pageSize = 13;
let presets = new Array(TOTAL_SLOTS).fill(null);
let hotZone = null;
let downZoneKey = '';
let activeUrl = '';

const logoCache = new Map();
let bankZones = [];
let slotZones = [];

const fBank = makeMonoFont(11, true);
const fSlotNum = makeMonoFont(10, true);
const fLabel = makeFont(11, false);
const fLabelBold = makeFont(11, true);
const fInit = makeMonoFont(18, true);
const fPlus = makeMonoFont(18, false);

// All cards without hover; the hovered card or button is drawn on top
const baseCache = createPaintCache((gr) => paintBase(gr));
function repaintAll() {
    baseCache.invalidate();
    window.Repaint();
}

let presetsUnreadable = false;
function loadPresets() {
    let loaded = false;
    try {
        const arr = loadJsonFile(PRESETS_PATH, Array.isArray);
        if (arr) {
            for (let i = 0; i < TOTAL_SLOTS; i++) presets[i] = arr[i] || null;
            loaded = true;
        }
    } catch (e) {
        presetsUnreadable = true; // the file is there: never replace it with the starter presets
        return;
    }

    // Seed first bank with top stations from catalog if completely empty
    if (!loaded || !presets.some(Boolean)) {
        const cat = loadCatalog(false);
        for (let i = 0; i < Math.min(12, cat.length); i++) {
            presets[i] = {
                name: cat[i].name,
                url: cat[i].url,
                m3u8: cat[i].m3u8,
                logo: cat[i].logo,
            };
        }
        savePresets();
    }
}

function savePresets() {
    if (presetsUnreadable) return false;
    try {
        ensureDir(STATIONS_DIR);
        return saveJsonFile(PRESETS_PATH, JSON.stringify(presets, null, 2));
    } catch (e) {
        return false;
    }
}

function setPreset(slotIndex, preset) {
    const old = presets[slotIndex];
    presets[slotIndex] = preset;
    if (!savePresets()) {
        presets[slotIndex] = old;
        window.NotifyOthers('notify', 'Could not save the preset');
    }
    repaintAll();
}

function syncActive() {
    const np = fb.GetNowPlaying();
    const st = findStation(np);
    activeUrl = st ? st.url : (np ? String(np.Path || '') : '');
}

function computeLayout() {
    bankZones = [];
    slotZones = [];
    if (ww < 180 || wh < 32) return;

    const bankBoxW = scalePx(72);
    const padX = 12;
    const startX = padX + bankBoxW + 10;
    const availW = Math.max(80, ww - startX - padX);

    // Spacious card count so every channel logo is large and crisp
    const gap = 8, minCardW = 48;
    const visibleCount = Math.min(availW < scalePx(680) ? 7 : (availW < scalePx(1120) ? 10 : 13),
        Math.floor((availW + gap) / (minCardW + gap)));
    pageSize = visibleCount;
    bankIdx = Math.floor(anchorSlot / pageSize);

    const startSlot = bankIdx * pageSize;
    const endSlot = Math.min(TOTAL_SLOTS, startSlot + pageSize);

    const bankH = Math.max(12, Math.min(scalePx(28), Math.floor((wh - 22) / 2)));
    const topY = Math.floor((wh - (bankH * 2 + 6)) / 2);
    const btnW = Math.floor((bankBoxW - 8) / 2);
    bankZones.push({ kind: 'prev_bank', x: padX, y: topY, w: btnW, h: bankH, label: '\u25C0' });
    bankZones.push({ kind: 'next_bank', x: padX + btnW + 4, y: topY, w: btnW, h: bankH, label: '\u25B6' });
    bankZones.push({ kind: 'bank_label', x: padX, y: topY + bankH + 6, w: btnW * 2 + 4, h: bankH, label: (startSlot + 1) + '-' + endSlot });

    const cardW = Math.max(minCardW, Math.floor((availW - gap * (visibleCount - 1)) / visibleCount));
    const cardH = Math.max(20, Math.min(scalePx(102), wh - 14));
    const cardY = Math.floor((wh - cardH) / 2);

    for (let i = 0; i < visibleCount; i++) {
        const slotIndex = startSlot + i;
        if (slotIndex >= TOTAL_SLOTS) break;
        const x = startX + i * (cardW + gap);
        slotZones.push({
            kind: 'slot',
            slotIndex: slotIndex,
            x: x,
            y: cardY,
            w: cardW,
            h: cardH,
        });
    }
}

function showBank(index) {
    const pages = Math.ceil(TOTAL_SLOTS / pageSize);
    anchorSlot = ((index + pages) % pages) * pageSize;
    computeLayout();
    repaintAll();
}

window.DlgCode = 1; // DLGC_WANTARROWS

function on_key_down(vkey) {
    if (vkey === 13) {
        if (presets[keySlot]) playStation(presets[keySlot]);
        return;
    }
    const step = { 37: -1, 39: 1, 33: -pageSize, 34: pageSize, 36: -TOTAL_SLOTS, 35: TOTAL_SLOTS }[vkey];
    if (!step) return;
    const from = keySlot >= 0 ? keySlot : anchorSlot - (step === 1 ? 1 : 0);
    keySlot = Math.max(0, Math.min(TOTAL_SLOTS - 1, from + step));
    showBank(Math.floor(keySlot / pageSize));
}

function on_focus(focused) {
    if (focused || keySlot < 0) return;
    keySlot = -1;
    window.Repaint();
}

function zoneKey(z) {
    if (!z) return '';
    return z.kind === 'slot' ? ('slot:' + z.slotIndex) : z.kind;
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    computeLayout();
}

function on_paint(gr) {
    baseCache.paint(gr, ww, wh);
    if (ww < 180 || wh < 32) return;
    const keyed = keySlot >= 0 && slotZones.find((z) => z.slotIndex === keySlot);
    if (keyed) drawSlot(gr, keyed, true);
    if (!hotZone) return;
    if (hotZone.kind === 'slot') drawSlot(gr, hotZone, true);
    else drawBankButton(gr, hotZone, true);
}

function paintBase(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    gr.FillSolidRect(0, 0, ww, 1, THEME.borderSoft);
    if (ww < 180 || wh < 32) return;
    if (!slotZones.length) computeLayout();

    // 1. Bank mechanical rocker controls
    gr.SetSmoothingMode(0);
    for (let i = 0; i < bankZones.length; i++) {
        const z = bankZones[i];
        if (z.kind === 'bank_label') {
            gr.FillSolidRect(z.x, z.y, z.w, z.h, THEME.canvas);
            gr.DrawRect(z.x, z.y, z.w - 1, z.h - 1, 1, THEME.border);
            gr.GdiDrawText(z.label, fBank, THEME.amber, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        } else {
            drawBankButton(gr, z, false);
        }
    }

    // 2. Vintage numbered receiver preset push-buttons (large logos + engraved slot number + top LED bar)
    for (let i = 0; i < slotZones.length; i++) drawSlot(gr, slotZones[i], false);
}

function drawBankButton(gr, z, isHot) {
    drawBevelButton(gr, z.x, z.y, z.w, z.h, isHot ? THEME.surface3 : THEME.surface2, isHot ? THEME.textMuted : THEME.border, false, null);
    gr.GdiDrawText(z.label, fBank, isHot ? THEME.textPrimary : THEME.textSecondary, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

function drawSlot(gr, z, isHot) {
    const p = presets[z.slotIndex];
    const isActive = !!(p && activeUrl && p.url && urlsMatch(p.url, activeUrl));

    const bg = isActive ? THEME.surfaceActive : (isHot ? THEME.surface3 : (p ? THEME.surface2 : THEME.canvas));
    const bd = isActive ? THEME.accent : (isHot ? THEME.textMuted : (p ? THEME.border : THEME.borderSoft));
    drawBevelButton(gr, z.x, z.y, z.w, z.h, bg, bd, !!isActive, isActive ? THEME.accent : null);

    const numStr = String(z.slotIndex + 1).padStart(2, '0');
    if (!p) {
        if (z.w >= scalePx(54) && z.h >= scalePx(48)) {
            gr.GdiDrawText(numStr, fSlotNum, THEME.textMuted, z.x + scalePx(5), z.y + scalePx(4), scalePx(22), scalePx(14), DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        }
        gr.GdiDrawText('+', fPlus, isHot ? THEME.amber : THEME.textMuted, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        return;
    }

    const showLabel = z.h >= scalePx(48) && z.w >= scalePx(54);
    const labelH = showLabel ? scalePx(22) : 0;
    const iconSz = Math.max(16, Math.min(scalePx(58), z.h - labelH - scalePx(14), z.w - scalePx(14)));
    const ix = z.x + Math.floor((z.w - iconSz) / 2);
    const iy = showLabel ? z.y + scalePx(7) : z.y + Math.floor((z.h - iconSz) / 2);
    const innerSz = Math.max(8, iconSz - 4);
    const logoEntry = getCachedLogo(logoCache, p.logo, innerSz, innerSz);

    if (logoEntry) {
        gr.FillSolidRect(ix - 1, iy - 1, iconSz + 2, iconSz + 2, THEME.canvas);
        gr.DrawRect(ix - 1, iy - 1, iconSz + 1, iconSz + 1, 1, isActive ? THEME.accent : THEME.border);
        drawBitmapFit(gr, logoEntry, ix + 2, iy + 2, innerSz, innerSz);
    } else {
        const c = colorFromString(p.name);
        gr.FillSolidRect(ix, iy, iconSz, iconSz, THEME.canvas);
        gr.DrawRect(ix, iy, iconSz - 1, iconSz - 1, 1, withAlpha(c, 150));
        gr.GdiDrawText(initialsFromName(p.name), fInit, c, ix, iy, iconSz, iconSz, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }

    // Draw slot number cleanly after logo: open margin when wide, crisp dark corner tag when compact (never clipped)
    if (z.w >= scalePx(54) && z.h >= scalePx(48)) {
        const tagW = scalePx(20), tagH = scalePx(14);
        if (ix < z.x + scalePx(26)) {
            gr.FillSolidRect(z.x + 3, z.y + 4, tagW, tagH, THEME.canvas);
            gr.DrawRect(z.x + 3, z.y + 4, tagW - 1, tagH - 1, 1, isActive ? THEME.accent : THEME.border);
            gr.GdiDrawText(numStr, fSlotNum, isActive ? THEME.accent : THEME.textSecondary, z.x + 3, z.y + 4, tagW, tagH, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        } else {
            gr.GdiDrawText(numStr, fSlotNum, isActive ? THEME.accent : THEME.textSecondary, z.x + scalePx(5), z.y + scalePx(4), scalePx(22), tagH, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        }
    }

    if (showLabel) {
        gr.GdiDrawText(p.name, isActive || isHot ? fLabelBold : fLabel, isActive ? THEME.accent : (isHot ? THEME.textPrimary : THEME.textSecondary),
            z.x + 4, iy + iconSz + 3, z.w - 8, Math.max(12, z.h - (iconSz + 11)), DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }
}

function hitAt(x, y) {
    for (let i = 0; i < bankZones.length; i++) {
        const z = bankZones[i];
        if (z.kind !== 'bank_label' && x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
    }
    for (let i = 0; i < slotZones.length; i++) {
        const z = slotZones[i];
        if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
    }
    return null;
}

function pinCurrentToSlot(slotIndex) {
    const np = fb.GetNowPlaying();
    if (!np) return;
    const st = findStation(np);
    if (st) {
        setPreset(slotIndex, { name: st.name, url: st.url, m3u8: st.m3u8, logo: st.logo });
    } else {
        const url = evalTF('[%path%]', np);
        const name = evalTF('[%title%]') || 'Radio Station';
        setPreset(slotIndex, { name: name, url: url, m3u8: '', logo: '' });
    }
}

function repaintZone(z) {
    if (!z) return;
    if (typeof window.RepaintRect === 'function') window.RepaintRect(Math.max(0, z.x - 2), Math.max(0, z.y - 2), z.w + 4, z.h + 4);
    else window.Repaint();
}

let presetTip = null;
let presetTipText = '';
function setPresetTooltip(txt) {
    const next = String(txt || '');
    if (next === presetTipText) return;
    presetTipText = next;
    try {
        if (!presetTip && typeof window.CreateTooltip === 'function') presetTip = window.CreateTooltip();
        if (!presetTip) return;
        if (next) {
            presetTip.Text = next;
            presetTip.Activate();
        } else {
            presetTip.Deactivate();
        }
    } catch (e) {}
}
function buildPresetTooltip(z) {
    if (!z || z.kind !== 'slot') return '';
    const p = presets[z.slotIndex];
    if (!p) return 'Slot ' + (z.slotIndex + 1) + ' (empty - right-click to pin playing station)';
    const st = (typeof findStation === 'function' && p.url) ? findStation({ Path: p.url }) : null;
    const lines = [String(p.name || 'Radio Station') + '  [#' + (z.slotIndex + 1) + ']'];
    if (st) {
        const meta = [st.genre, st.format ? String(st.format).toUpperCase() : '', st.bitrate ? (st.bitrate + ' kbps') : ''].filter(Boolean);
        if (meta.length) lines.push(meta.join(' \u00B7 '));
    }
    if (p.url) lines.push(String(p.url).split('?')[0]);
    return lines.join('\n');
}

function on_mouse_move(x, y) {
    const h = hitAt(x, y);
    if (zoneKey(h) !== zoneKey(hotZone)) {
        setPresetTooltip(buildPresetTooltip(h));
        const prev = hotZone;
        hotZone = h;
        window.SetCursor(h ? IDC_HAND : IDC_ARROW);
        if (prev || h) { repaintZone(prev); repaintZone(h); }
    }
}

function on_mouse_leave() {
    setPresetTooltip('');
    downZoneKey = '';
    if (hotZone) {
        const prev = hotZone;
        hotZone = null;
        window.SetCursor(IDC_ARROW);
        repaintZone(prev);
    }
}

function on_mouse_lbtn_down(x, y) {
    downZoneKey = zoneKey(hitAt(x, y));
}

function on_mouse_lbtn_up(x, y, mask) {
    const z = hitAt(x, y);
    const wasKey = downZoneKey;
    downZoneKey = '';
    if (!z || !wasKey || zoneKey(z) !== wasKey) return;

    if (z.kind === 'prev_bank') {
        showBank(bankIdx - 1);
        return;
    }
    if (z.kind === 'next_bank') {
        showBank(bankIdx + 1);
        return;
    }
    if (z.kind === 'slot') {
        // Shift+Click (mask & 4) pins the currently playing station to this slot
        if ((mask & 4) || !presets[z.slotIndex]) {
            pinCurrentToSlot(z.slotIndex);
        } else {
            playStation(presets[z.slotIndex]);
        }
    }
}

function on_mouse_rbtn_up(x, y) {
    const z = hitAt(x, y);
    const m = FT_MENU.create();
    if (z && z.kind === 'slot') {
        m.AppendMenuItem(0, 1, 'Pin Currently Playing Station Here');
        if (presets[z.slotIndex]) {
            m.AppendMenuItem(0, 2, 'Rename Preset...');
            m.AppendMenuItem(0, 3, 'Clear Slot');
        }
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 4, 'Configure QuickPresets Panel...');
    m.fitPanel = true; // open at the pointer inside this short dock
    m.show(x, y, '', (c) => {
    if (c === 1 && z) pinCurrentToSlot(z.slotIndex);
    else if (c === 2 && z && presets[z.slotIndex]) {
        try {
            const nm = utils.InputBox(window.ID, 'Preset label:', 'Rename Preset', presets[z.slotIndex].name, true);
            if (nm && nm.trim()) setPreset(z.slotIndex, { ...presets[z.slotIndex], name: nm.trim() });
        } catch (e) {}
    } else if (c === 3 && z) {
        setPreset(z.slotIndex, null);
    } else if (c === 4) {
        window.ShowConfigure();
    }
    });
    return true;
}

function syncPresetLogos(force) {
    loadCatalog(force);
    const before = presets;
    let changed = false;
    const updated = presets.map(p => p ? { ...p } : p);
    for (const preset of updated) {
        if (!preset || !preset.url) continue;
        // A station keeps its file when it moves to a better stream or back
        const station = FT_PRO.savedStation(preset.url, preset.m3u8);
        if (!station) continue;
        if (!urlsMatch(station.url, preset.url)) { preset.url = station.url; changed = true; }
        if ((!force && !station.logo) || (station.logo || '') === (preset.logo || '')) continue;
        preset.logo = station.logo || '';
        changed = true;
    }
    if (changed) {
        presets = updated;
        if (!savePresets()) {
            presets = before;
            window.NotifyOthers('notify', 'Could not save preset updates');
        }
    }
}

function on_notify_data(name, info) {
    if (name === 'footuner_play_intent') { FT_PRO.supersedePlayback(); return; }
    if (name === 'footuner_backup') { FT_PRO.noteBackup(info); return; }
    if (name === 'footuner_reload_stations') {
        syncPresetLogos(true);
        logoCache.clear();
        repaintAll();
        return;
    }
    if (name === 'footuner_theme_changed') {
        applyThemePreset(info, false);
        repaintAll();
        return;
    }
    if (name === 'footuner_pin_preset' && info) {
        try {
            const st = JSON.parse(String(info));
            const target = presets.findIndex((p) => !p);
            if (target < 0) window.NotifyOthers('notify', 'All ' + TOTAL_SLOTS + ' presets are in use. Right-click one and clear it first.');
            else setPreset(target, { name: st.name, url: st.url, m3u8: st.m3u8, logo: st.logo });
        } catch (e) {}
    }
}

function on_playback_new_track() { syncActive(); repaintAll(); }
function on_playback_stop(reason) {
    if (reason === 0 || reason === 3) FT_PRO.supersedePlayback();
    if (reason === 2) return;
    syncActive();
    repaintAll();
}
function on_locations_added(taskId, handles) { handleLocationsAdded(taskId, handles); }
function on_script_unload() { setPresetTooltip(''); logoCache.clear(); }

loadPresets();
syncPresetLogos(false);
syncActive();

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'presets' });
