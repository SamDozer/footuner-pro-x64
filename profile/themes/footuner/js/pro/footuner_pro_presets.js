'use strict';

// FooTuner Pro x64 — Modern Dark Responsive QuickPresets Dock (Banks 1-100)
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, withAlpha, makeFont, drawRoundedCard,
    loadCatalog, findStation, playStation, initialsFromName, colorFromString,
} = FT_PRO;

const PRESETS_PATH = fb.FoobarPath + 'user-data\\stations\\quickpresets_pro.json';
const TOTAL_SLOTS = 100;

let ww = 0, wh = 0;
let bankIdx = 0; // 0..4 (each bank shows up to 20 slots)
let presets = new Array(TOTAL_SLOTS).fill(null);
let hotZone = null;
let activeUrl = '';

const logoCache = new Map();
let bankZones = [];
let slotZones = [];

const fBank = makeFont(9.5, true);
const fLabel = makeFont(9, false);
const fInit = makeFont(11, true);
const fPlus = makeFont(14, false);

function loadPresets() {
    let loaded = false;
    try {
        if (utils.FileTest(PRESETS_PATH, 'e')) {
            const arr = JSON.parse(utils.ReadTextFile(PRESETS_PATH));
            if (Array.isArray(arr)) {
                for (let i = 0; i < TOTAL_SLOTS; i++) presets[i] = arr[i] || null;
                loaded = true;
            }
        }
    } catch (e) {}

    // Seed first bank with top stations from catalog if completely empty so dock looks rich out-of-the-box!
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
    try {
        utils.WriteTextFile(PRESETS_PATH, JSON.stringify(presets, null, 2), true);
    } catch (e) {}
}

function getLogo(p) {
    if (!p || !p.logo) return null;
    if (logoCache.has(p.logo)) return logoCache.get(p.logo);
    let img = null;
    try {
        if (utils.FileTest(p.logo, 'e')) {
            const raw = gdi.Image(p.logo);
            if (raw) img = raw.Resize(28, 28, 7);
        }
    } catch (e) { img = null; }
    logoCache.set(p.logo, img);
    return img;
}

function syncActive() {
    const np = fb.GetNowPlaying();
    const st = findStation(np);
    activeUrl = st ? st.url.toLowerCase() : (np ? String(np.Path || '').toLowerCase() : '');
}

function computeLayout() {
    bankZones = [];
    slotZones = [];
    if (ww < 180 || wh < 32) return;

    // Left bank switcher pill column (compact 2-row or vertical bank selector)
    const bankBoxW = 68;
    const padX = 10;
    const bankH = Math.min(22, Math.floor((wh - 14) / 2));
    const topY = Math.floor((wh - (bankH * 2 + 4)) / 2);
    bankZones.push({ kind: 'prev_bank', x: padX, y: topY, w: 30, h: bankH, label: '\u25C0' });
    bankZones.push({ kind: 'next_bank', x: padX + 34, y: topY, w: 30, h: bankH, label: '\u25B6' });
    bankZones.push({ kind: 'bank_label', x: padX, y: topY + bankH + 4, w: 64, h: bankH, label: ((bankIdx * 20) + 1) + '-' + ((bankIdx + 1) * 20) });

    // Responsive visible card count based on available width (cards always >= 60px wide!)
    const startX = padX + bankBoxW + 8;
    const availW = Math.max(80, ww - startX - padX);
    const visibleCount = availW < 700 ? 10 : (availW < 1120 ? 14 : 20);
    const gap = 6;
    const cardW = Math.max(36, Math.floor((availW - gap * (visibleCount - 1)) / visibleCount));
    const cardH = Math.min(50, wh - 14);
    const cardY = Math.floor((wh - cardH) / 2);

    for (let i = 0; i < visibleCount; i++) {
        const slotIndex = bankIdx * 20 + i;
        slotZones.push({
            kind: 'slot',
            slotIndex: slotIndex,
            x: startX + i * (cardW + gap),
            y: cardY,
            w: cardW,
            h: cardH,
        });
    }
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    computeLayout();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    gr.FillSolidRect(0, 0, ww, 1, THEME.borderSoft);
    if (ww < 180 || wh < 32) return;
    if (!slotZones.length) computeLayout();

    // 1. Bank controls
    for (let i = 0; i < bankZones.length; i++) {
        const z = bankZones[i];
        const isHot = hotZone && hotZone.kind === z.kind;
        if (z.kind === 'bank_label') {
            drawRoundedCard(gr, z.x, z.y, z.w, z.h, 5, THEME.canvas, THEME.borderSoft, 1);
            gr.GdiDrawText(z.label, fBank, THEME.accent, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        } else {
            drawRoundedCard(gr, z.x, z.y, z.w, z.h, 5, isHot ? THEME.surface3 : THEME.surface2, isHot ? THEME.accent : THEME.border, 1);
            gr.GdiDrawText(z.label, fBank, isHot ? THEME.textPrimary : THEME.textSecondary, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }
    }

    // 2. Preset cards
    for (let i = 0; i < slotZones.length; i++) {
        const z = slotZones[i];
        const p = presets[z.slotIndex];
        const isHot = hotZone && hotZone.kind === 'slot' && hotZone.slotIndex === z.slotIndex;
        const isActive = p && activeUrl && p.url && p.url.toLowerCase() === activeUrl;

        const bg = isActive ? THEME.surfaceActive : (isHot ? THEME.surface3 : (p ? THEME.surface2 : THEME.canvas));
        const bd = isActive ? THEME.accent : (isHot ? withAlpha(THEME.accent, 140) : (p ? THEME.border : THEME.borderSoft));
        drawRoundedCard(gr, z.x, z.y, z.w, z.h, 8, bg, bd, isActive ? 1.5 : 1);

        if (!p) {
            gr.GdiDrawText('+', fPlus, isHot ? THEME.accent : THEME.textMuted, z.x, z.y, z.w, z.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            continue;
        }

        const bmp = getLogo(p);
        const showLabel = z.h >= 42 && z.w >= 46;
        const iconSz = showLabel ? 24 : Math.min(28, z.h - 10);
        const ix = z.x + Math.floor((z.w - iconSz) / 2);
        const iy = showLabel ? z.y + 5 : z.y + Math.floor((z.h - iconSz) / 2);

        if (bmp) {
            gr.SetInterpolationMode(7);
            gr.DrawImage(bmp, ix, iy, iconSz, iconSz, 0, 0, bmp.Width, bmp.Height);
        } else {
            const c = colorFromString(p.name);
            drawRoundedCard(gr, ix, iy, iconSz, iconSz, 6, withAlpha(c, 42), withAlpha(c, 110), 1);
            gr.GdiDrawText(initialsFromName(p.name), fInit, c, ix, iy, iconSz, iconSz, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }

        if (showLabel) {
            gr.GdiDrawText(p.name, fLabel, isActive ? THEME.accent : (isHot ? THEME.textPrimary : THEME.textSecondary),
                z.x + 3, iy + iconSz + 2, z.w - 6, z.h - (iconSz + 8), DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        }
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
        presets[slotIndex] = { name: st.name, url: st.url, m3u8: st.m3u8, logo: st.logo };
    } else {
        const url = fb.TitleFormat('[%path%]').EvalWithMetadb(np);
        const name = fb.TitleFormat('[%title%]').Eval() || 'Radio Station';
        presets[slotIndex] = { name: name, url: url, m3u8: '', logo: '' };
    }
    savePresets();
    window.Repaint();
}

function on_mouse_move(x, y) {
    const h = hitAt(x, y);
    const changed = (h && !hotZone) || (!h && hotZone) || (h && hotZone && (h.kind !== hotZone.kind || h.slotIndex !== hotZone.slotIndex));
    if (changed) {
        hotZone = h;
        window.SetCursor(h ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (hotZone) {
        hotZone = null;
        window.Repaint();
    }
}

function on_mouse_lbtn_up(x, y, mask) {
    const z = hitAt(x, y);
    if (!z) return;
    if (z.kind === 'prev_bank') {
        bankIdx = (bankIdx + 4) % 5;
        computeLayout();
        window.Repaint();
        return;
    }
    if (z.kind === 'next_bank') {
        bankIdx = (bankIdx + 1) % 5;
        computeLayout();
        window.Repaint();
        return;
    }
    if (z.kind === 'slot') {
        // Shift+Click (mask & 4) pins the currently playing station to this slot!
        if ((mask & 4) || !presets[z.slotIndex]) {
            pinCurrentToSlot(z.slotIndex);
        } else {
            playStation(presets[z.slotIndex]);
        }
    }
}

function on_mouse_rbtn_up(x, y) {
    const z = hitAt(x, y);
    const m = window.CreatePopupMenu();
    if (z && z.kind === 'slot') {
        m.AppendMenuItem(0, 1, 'Pin Currently Playing Station Here');
        if (presets[z.slotIndex]) {
            m.AppendMenuItem(0, 2, 'Rename Preset...');
            m.AppendMenuItem(0, 3, 'Clear Slot');
        }
        m.AppendMenuItem(0x800, 0, '');
    }
    m.AppendMenuItem(0, 4, 'Configure QuickPresets Panel...');
    const c = m.TrackPopupMenu(x, y);
    if (c === 1 && z) pinCurrentToSlot(z.slotIndex);
    else if (c === 2 && z && presets[z.slotIndex]) {
        try {
            const nm = utils.InputBox(window.ID, 'Preset label:', 'Rename Preset', presets[z.slotIndex].name, false);
            if (nm && nm.trim()) { presets[z.slotIndex].name = nm.trim(); savePresets(); window.Repaint(); }
        } catch (e) {}
    } else if (c === 3 && z) {
        presets[z.slotIndex] = null;
        savePresets();
        window.Repaint();
    } else if (c === 4) {
        window.ShowConfigure();
    }
    return true;
}

function on_notify_data(name, info) {
    if (name === 'footuner_pin_preset' && info) {
        try {
            const st = JSON.parse(String(info));
            let target = presets.findIndex((p) => !p);
            if (target < 0) target = 0;
            presets[target] = { name: st.name, url: st.url, m3u8: st.m3u8, logo: st.logo };
            savePresets();
            window.Repaint();
        } catch (e) {}
    }
}

function on_playback_new_track() { syncActive(); window.Repaint(); }
function on_playback_stop() { syncActive(); window.Repaint(); }

loadPresets();
syncActive();
