//Lastfm Notify

// Use with GdiDrawText()
const DT_LEFT = 0x00000000;
const DT_RIGHT = 0x00000002;
const DT_CENTER = 0x00000001;
const DT_VCENTER = 0x00000004;
const DT_WORDBREAK = 0x00000010;
const DT_SINGLELINE = 0x00000020;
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

let g_is_default_ui = window.InstanceType;
let g_font = null;
let g_compact_font = null;
let g_text = "";
let g_textcolour = 0;
let g_textcolour_hl = 0;
let g_muted = 0;
let g_backcolour = 0;
let g_hot = false;

let ww = 0;
let wh = 0;

get_font();
get_colours();

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, g_backcolour);
    if (ww <= 4 || wh <= 4) return;
    const displayTxt = g_text ? g_text : (fb.IsPlaying ? "Genre Tags..." : "");
    if (!displayTxt) return;
    const col = g_text ? (g_hot ? g_textcolour_hl : g_textcolour) : g_muted;
    const fontToUse = (wh < 19 && g_compact_font) ? g_compact_font : g_font;
    const yOff = wh < 18 ? -1 : 0;
    gr.GdiDrawText(displayTxt, fontToUse, col, 6, yOff, Math.max(1, ww - 12), wh - yOff, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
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
    try {
        g_compact_font = g_font ? gdi.Font(g_font.Name, Math.max(9, g_font.Size - 2), g_font.Style) : null;
    } catch (e) {
        g_compact_font = g_font;
    }
}

function get_colours() {
    if (g_is_default_ui) {
        g_textcolour = window.GetColourDUI(ColourTypeDUI.text);
        g_textcolour_hl = window.GetColourDUI(ColourTypeDUI.highlight);
        g_backcolour = window.GetColourDUI(ColourTypeDUI.background);
    } else {
        g_textcolour = window.GetColourCUI(ColourTypeCUI.text);
        g_backcolour = window.GetColourCUI(ColourTypeCUI.background);
        const sel = window.GetColourCUI(ColourTypeCUI.selection_background);
        g_textcolour_hl = blendCol(g_textcolour, sel || g_textcolour, 0.4);
    }
    g_muted = blendCol(g_backcolour, g_textcolour, 0.48);
}

function on_notify_data(p, info) {
    if (p == "lastfm2") {
        g_text = info;
        window.Repaint();
    }
}

