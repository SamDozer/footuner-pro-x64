'use strict';

// FooTuner Pro x64 - Tab bar drawn in the FooTuner theme
//
// Replaces the Columns UI tab stack, whose tabs cannot take our colours. The panels behind the tabs are
// JSplitter child panels of this one: the open tab's panel fills the space below the bar, the rest are hidden.
//
// tools/build_footuner_pro_layout.mjs defines FT_TABS in the panel script before including this file:
//     const FT_TABS = { id: 'receiver_right', tabs: ['LYRICS', 'ARTIST'] };
// id: where the open tab is remembered (user-data/settings.ini, [tabs]). tabs: child panel titles, left to right.

include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, scalePx, makeMonoFont, applyThemePreset, USER_DATA_DIR,
} = FT_PRO;

const BAR_H = scalePx(28);
const SETTINGS_FILE = USER_DATA_DIR + 'settings.ini';
const fTab = makeMonoFont(10.5, true);

// A panel whose component is missing is left out, so its tab never opens onto nothing
const tabs = FT_TABS.tabs.map((name) => {
    let panel = null;
    try { panel = window.GetPanel(name); } catch (e) {}
    return { name: name, panel: panel };
}).filter((t) => t.panel);

let ww = 0, wh = 0;
let active = 0;
let hot = -1;

try {
    const saved = String(utils.ReadINI(SETTINGS_FILE, 'tabs', FT_TABS.id, '') || '');
    active = Math.max(0, tabs.findIndex((t) => t.name === saved));
} catch (e) {}

window.DlgCode = 1; // DLGC_WANTARROWS

function placeActive() {
    const t = tabs[active];
    if (t && ww > 0 && wh > BAR_H) t.panel.Move(0, BAR_H, ww, wh - BAR_H);
}

function showActive() {
    placeActive();
    // Show the new panel before hiding the old one, so the background never flashes between them
    if (tabs[active]) tabs[active].panel.Show(true);
    tabs.forEach((t, i) => { if (i !== active) t.panel.Show(false); });
}

function repaintBar() { window.RepaintRect(0, 0, ww, BAR_H); }

function openTab(i) {
    if (i < 0 || i >= tabs.length || i === active) return;
    active = i;
    showActive();
    repaintBar();
    try { utils.WriteINI(SETTINGS_FILE, 'tabs', FT_TABS.id, tabs[i].name); } catch (e) {}
}

// Rounded edges, so the tabs always add up to the full width
function tabX(i) { return Math.round(i * ww / tabs.length); }

function tabAt(x, y) {
    if (y < 0 || y >= BAR_H || x < 0 || x >= ww) return -1;
    return tabs.findIndex((t, i) => x < tabX(i + 1));
}

function setHot(i) {
    if (i === hot) return;
    hot = i;
    window.SetCursor(i >= 0 ? IDC_HAND : IDC_ARROW);
    repaintBar();
}

function on_paint(gr) {
    if (ww <= 0 || wh <= 0) return;
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    const line = Math.max(1, scalePx(1));
    const pad = scalePx(4);
    tabs.forEach((t, i) => {
        const x = tabX(i), w = tabX(i + 1) - x;
        const on = i === active;
        if (on) {
            gr.FillSolidRect(x, 0, w, scalePx(2), THEME.amber);
        } else {
            gr.FillSolidRect(x, 0, w, BAR_H, THEME.surface2);
            gr.FillSolidRect(x, BAR_H - line, w, line, THEME.border);
        }
        if (i > 0) gr.FillSolidRect(x, 0, line, BAR_H, (on || i - 1 === active) ? THEME.border : THEME.borderSoft);
        gr.GdiDrawText(t.name, fTab, on ? THEME.amber : (i === hot ? THEME.textPrimary : THEME.textMuted), x + pad, line, w - 2 * pad, BAR_H - line,
            DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
    });
}

function on_size() {
    ww = window.Width;
    wh = window.Height;
    placeActive();
}

function on_mouse_move(x, y) { setHot(tabAt(x, y)); }
function on_mouse_leave() { setHot(-1); }
function on_mouse_lbtn_down(x, y) { openTab(tabAt(x, y)); }

function on_key_down(vkey) {
    if (vkey === 37) openTab(active - 1);
    else if (vkey === 39) openTab(active + 1);
}

function on_notify_data(name, info) {
    if (name === 'footuner_theme_changed') { applyThemePreset(info, false); window.Repaint(); }
}

on_size();
showActive();
