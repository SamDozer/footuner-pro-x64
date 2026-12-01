//js tabs_qp


const MF_STRING = 0x00000000;
const MF_CHECKED = 0x00000008;

// Use with GdiDrawText()
const DT_CENTER = 0x00000001;
const DT_VCENTER = 0x00000004;
const DT_WORDBREAK = 0x00000010;
const DT_SINGLELINE = 0x00000020;
const DT_CALCRECT = 0x00000400;
const DT_NOPREFIX = 0x00000800;
const DT_END_ELLIPSIS = 0x00008000;

// Used in window.GetColorCUI()
const ColourTypeCUI = {
    text: 0,
    selection_text: 1,
    inactive_selection_text: 2,
    background: 3,
    selection_background: 4,
    inactive_selection_background: 5,
    active_item_frame: 6
};

// Used in window.GetFontCUI()
const FontTypeCUI = {
    items: 0,
    labels: 1
};

// Used in window.GetColourDUI()
const ColourTypeDUI = {
    text: 0,
    background: 1,
    highlight: 2,
    selection: 3
};

// Used in window.GetFontDUI()
const FontTypeDUI = {
    defaults: 0,
    tabs: 1,
    lists: 2,
    playlists: 3,
    statusbar: 4,
    console: 5
};

// Used in window.SetCursor()
const IDC_HAND = 32649;

let g_is_default_ui = window.InstanceType;
let g_font = null;
let g_textcolour = 0;
let g_textcolour_hl = 0;
let g_backcolour = 0;
let g_backcolour2 = 0;
let g_backcolour3 = 0;
let g_backcolour4 = 0;
let g_border = 0;
let g_hot_zone = null;

let ww = 0;
let wh = 0;
let bw = 28;
let bh = 16;

let active = window.GetProperty("active", 0);

function RGB(r, g, b) {
    return 0xFF000000 | r << 16 | g << 8 | b;
}

function blendCol(c1, c2, f) {
    const r1 = (c1 >> 16) & 0xff, g1 = (c1 >> 8) & 0xff, b1 = c1 & 0xff;
    const r2 = (c2 >> 16) & 0xff, g2 = (c2 >> 8) & 0xff, b2 = c2 & 0xff;
    return RGB(
        Math.round(r1 + f * (r2 - r1)),
        Math.round(g1 + f * (g2 - g1)),
        Math.round(b1 + f * (b2 - b1))
    );
}

get_font();
get_colours();

let presets_nums = [["01", "20"], ["21", "40"], ["41", "60"], ["61", "80"], ["81", "100"]];

function drawRailBtn(gr, x, y, w, h, label, isHot, isDisabled) {
    if (w <= 2 || h <= 2) return;
    const fill = isHot && !isDisabled ? g_backcolour3 : g_backcolour4;
    const txtCol = isDisabled ? blendCol(g_backcolour, g_textcolour, 0.35) : (isHot ? g_textcolour_hl : g_textcolour);
    gr.SetSmoothingMode(4);
    if (w >= 10 && h >= 10) {
        gr.FillRoundRect(x, y, w, h, 4, 4, fill);
        gr.DrawRoundRect(x, y, w - 1, h - 1, 4, 4, 1, isHot && !isDisabled ? g_backcolour3 : g_border);
    } else {
        gr.FillSolidRect(x, y, w, h, fill);
    }
    gr.GdiDrawText(label, g_font, txtCol, x, y, w, h, DT_VCENTER | DT_CENTER | DT_SINGLELINE | DT_NOPREFIX);
}

function on_paint(gr) {
    if (ww <= 0 || wh <= 0) {
        on_size();
    }
    gr.FillSolidRect(0, 0, ww, wh, g_backcolour);
    if (ww <= 4 || wh <= 4) return;

    if (active < 0) active = 0;
    if (p_array.length && active >= p_array.length) active = p_array.length - 1;
    const range = presets_nums[active] || ["01", "20"];

    drawRailBtn(gr, 3, 2, bw - 6, Math.max(4, bh - 3), "P", g_hot_zone === 'menu', false);
    drawRailBtn(gr, 3, bh + 1, bw - 6, Math.max(4, bh - 2), "\u25C0", g_hot_zone === 'prev', active === 0);
    gr.GdiDrawText(String(range[0]), g_font, g_textcolour, 2, bh * 2, bw - 4, bh, DT_VCENTER | DT_CENTER | DT_SINGLELINE | DT_NOPREFIX);

    const rx = Math.max(bw, ww - bw);
    drawRailBtn(gr, rx + 3, bh + 1, bw - 6, Math.max(4, bh - 2), "\u25B6", g_hot_zone === 'next', !p_array.length || active >= p_array.length - 1);
    gr.GdiDrawText(String(range[1]), g_font, g_textcolour, rx + 2, bh * 2, bw - 4, bh, DT_VCENTER | DT_CENTER | DT_SINGLELINE | DT_NOPREFIX);

    if (p_array.length && this[p_array[active]]) {
        this[p_array[active]].Move(bw, 0, Math.max(10, ww - bw * 2), wh);
        this[p_array[active]].Show(true);
    }
}

function on_size() {
    ww = window.Width || 0;
    wh = window.Height || 0;
    bw = Math.max(24, Math.min(44, Math.floor(ww * 0.042)));
    bh = Math.max(10, Math.floor(wh / 3));
}

function hitZone(x, y) {
    if (x < bw && y < bh) return 'menu';
    if (x < bw && y >= bh && y < bh * 2 && active > 0) return 'prev';
    if (x > ww - bw && y >= bh && y < bh * 2 && p_array.length && active < p_array.length - 1) return 'next';
    return null;
}

function on_mouse_lbtn_up(x, y) {
    const zone = hitZone(x, y);
    if (zone === 'menu') {
        let _menu = window.CreatePopupMenu();
        const maxBanks = Math.min(presets_nums.length, Math.max(1, p_array.length));
        for (let i = 0; i < maxBanks; i++) {
            _menu.AppendMenuItem(i == active ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, "Presets " + presets_nums[i].join("\u2013"));
        }

        let idx = _menu.TrackPopupMenu(0, bh);
        if (idx > 0) {
            active = idx - 1;
            window.SetProperty("active", active);
            hide_panels();
            window.Repaint();
        }
    } else if (zone === 'prev') {
        active = active - 1;
        window.SetProperty("active", active);
        hide_panels();
        window.Repaint();
    } else if (zone === 'next') {
        active = active + 1;
        window.SetProperty("active", active);
        hide_panels();
        window.Repaint();
    }
}

function on_mouse_move(x, y) {
    const z = hitZone(x, y);
    if (g_hot_zone !== z) {
        g_hot_zone = z;
        window.SetCursor(z ? 32649 : 32512);
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (g_hot_zone !== null) {
        g_hot_zone = null;
        window.SetCursor(32512);
        window.Repaint();
    }
}

function on_font_changed() {
    get_font();
    window.Repaint();
}

function on_colours_changed() {
    get_colours();
    window.Repaint();
}

function get_font() {
    if (g_is_default_ui) { // DUI
        g_font = window.GetFontDUI(FontTypeDUI.defaults);
    } else { // CUI
        g_font = window.GetFontCUI(FontTypeCUI.items);
    }
}

function get_colours() {
    if (g_is_default_ui) {
        g_textcolour = window.GetColourDUI(ColourTypeDUI.text);
        g_textcolour_hl = window.GetColourDUI(ColourTypeDUI.highlight);
        g_backcolour = window.GetColourDUI(ColourTypeDUI.background);
        g_backcolour3 = g_textcolour_hl;
    } else {
        g_textcolour = window.GetColourCUI(ColourTypeCUI.text);
        g_textcolour_hl = window.GetColourCUI(ColourTypeCUI.selection_text);
        g_backcolour = window.GetColourCUI(ColourTypeCUI.background);
        g_backcolour2 = window.GetColourCUI(ColourTypeCUI.active_item_frame);
        g_backcolour3 = window.GetColourCUI(ColourTypeCUI.selection_background);
    }
    g_backcolour4 = blendCol(g_backcolour, g_textcolour, 0.09);
    g_border = blendCol(g_backcolour, g_textcolour, 0.22);
}

function hide_panels() {
    for (var k = 0; k < p_array.length; k++) {
        this[p_array[k]].Show(false);
    }
}

let p_array = [];
try {
    for (var i = 0; i < 150; i++) {
        let p_name = window.GetPanelByIndex(i).Text;
        p_array.push(p_name);
        p_array.sort();
    }
} catch (err) {}

for (var j = 0; j < p_array.length; j++) {
    this[p_array[j]] = window.GetPanel(p_array[j]);
    this[p_array[j]].Locked = false;
    this[p_array[j]].ShowCaption = false;
    this[p_array[j]].Hidden = true;
}
