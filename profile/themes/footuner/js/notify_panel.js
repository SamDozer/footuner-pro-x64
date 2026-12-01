//Notify Panel

const DT_LEFT = 0x00000000;
const DT_CENTER = 0x00000001;
const DT_VCENTER = 0x00000004;
const DT_WORDBREAK = 0x00000010;
const DT_SINGLELINE = 0x00000020;
const DT_NOPREFIX = 0x00000800;
const DT_END_ELLIPSIS = 0x00008000;

const ColourTypeCUI = {
    text: 0,
    selection_text: 1,
    inactive_selection_text: 2,
    background: 3,
    selection_background: 4,
    inactive_selection_background: 5,
    active_item_frame: 6
};

const FontTypeCUI = {
    items: 0,
    labels: 1
};

const ColourTypeDUI = {
    text: 0,
    background: 1,
    highlight: 2,
    selection: 3
};

const FontTypeDUI = {
    defaults: 0,
    tabs: 1,
    lists: 2,
    playlists: 3,
    statusbar: 4,
    console: 5
};

function RGB(r, g, b) {
    return 0xFF000000 | (r << 16) | (g << 8) | b;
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

let g_is_default_ui = window.InstanceType;
let g_font = null;
let g_text = 'Idle.';
let g_textcolour = 0;
let g_textcolour_hl = 0;
let g_backcolour = 0;
let g_color = 0;
let g_border = 0;
let g_hot = false;
let ww = 0;
let wh = 0;

get_font();
get_colours();

function statusDotColor(txt) {
    const low = String(txt || '').toLowerCase();
    if (!low || low === 'idle.' || low === 'idle') return blendCol(g_backcolour, g_textcolour, 0.42);
    if (low.includes('fail') || low.includes('error') || low.includes('unable') || low.includes('cancel')) return RGB(239, 68, 68);
    if (low.includes('completed') || low.includes('\u221a')) return RGB(34, 197, 94);
    return RGB(56, 189, 248);
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, g_color);
    if (ww <= 4 || wh <= 4) return;
    gr.SetSmoothingMode(4);
    const dotSize = Math.max(6, Math.min(8, Math.floor(wh * 0.28)));
    const dotX = 10;
    const dotY = Math.floor((wh - dotSize) / 2);
    gr.FillEllipse(dotX, dotY, dotSize, dotSize, statusDotColor(g_text));

    const cleanTxt = String(g_text || 'Idle.').replace(/\r?\n+/g, '  \u2022  ').trim();
    const tx = dotX + dotSize + 8;
    const tw = Math.max(10, ww - tx - 8);
    gr.GdiDrawText(
        cleanTxt,
        g_font,
        g_hot ? g_textcolour_hl : g_textcolour,
        tx,
        0,
        tw,
        wh,
        DT_VCENTER | DT_LEFT | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX
    );
}

function on_size(width, height) {
    ww = width || window.Width;
    wh = height || window.Height;
}

function on_mouse_lbtn_up(x, y) {}

function on_mouse_move() {
    if (!g_hot) {
        g_hot = true;
        window.Repaint();
    }
}

function on_mouse_leave() {
    if (g_hot) {
        g_hot = false;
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
    if (g_is_default_ui) {
        g_font = window.GetFontDUI(FontTypeDUI.defaults);
    } else {
        g_font = window.GetFontCUI(FontTypeCUI.items);
    }
}

function get_colours() {
    if (g_is_default_ui) {
        g_textcolour = window.GetColourDUI(ColourTypeDUI.text);
        g_textcolour_hl = window.GetColourDUI(ColourTypeDUI.highlight);
        g_backcolour = window.GetColourDUI(ColourTypeDUI.background);
        g_color = g_backcolour;
    } else {
        g_textcolour = window.GetColourCUI(ColourTypeCUI.text);
        g_backcolour = window.GetColourCUI(ColourTypeCUI.background);
        const inact = window.GetColourCUI(ColourTypeCUI.inactive_selection_background);
        g_color = inact || g_backcolour;
        const sel = window.GetColourCUI(ColourTypeCUI.selection_background);
        g_textcolour_hl = blendCol(g_textcolour, sel || g_textcolour, 0.35);
    }
    g_border = blendCol(g_color, g_textcolour, 0.16);
}

function on_notify_data(name, data) {
    if (name == "tunein" || name == "mtagger") {
        g_text = data || "Idle.";
        window.Repaint();
    }
}
