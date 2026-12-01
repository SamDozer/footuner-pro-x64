//Station Logo & Info

include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\helpers.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\panel.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\albumart.js');

let panel = new _panel(true);
let albumart = new _albumart(0, 0, 0, 0);

panel.item_focus_change();

function on_colours_changed() {
    panel.colours_changed();
    window.Repaint();
}

function on_font_changed() {
    panel.font_changed();
    window.Repaint();
}

function on_item_focus_change() {
    panel.item_focus_change();
}

function on_key_down(k) {
    albumart.key_down(k);
}

function on_metadb_changed() {
    albumart.metadb_changed();
}

function on_mouse_lbtn_dblclk(x, y) {
    albumart.lbtn_dblclk(x, y);
}

function on_mouse_move(x, y) {
    albumart.move(x, y);
}

function on_mouse_rbtn_up(x, y) {
    return panel.rbtn_up(x, y, albumart);
}

function on_mouse_wheel(s) {
    albumart.wheel(s);
}

function on_paint(gr) {
    panel.paint(gr);
    albumart.paint(gr);
    if (!albumart.img && panel.w >= 40 && panel.h >= 30) {
        gr.SetSmoothingMode(4);
        const pad = Math.max(4, Math.min(10, Math.floor(Math.min(panel.w, panel.h) * 0.08)));
        const cw = panel.w - pad * 2;
        const ch = panel.h - pad * 2;
        const surfCol = _blendColours(panel.colours.background, panel.colours.text, 0.06);
        const brdCol = _blendColours(panel.colours.background, panel.colours.text, 0.18);
        gr.FillRoundRect(pad, pad, cw, ch, 6, 6, surfCol);
        gr.DrawRoundRect(pad, pad, cw - 1, ch - 1, 6, 6, 1, brdCol);
        const stName = panel.metadb
            ? (panel.tf("$if3([%stream_tunein_name%],[%stream_crb_name%],[%stream_live365_name%],[%stream_ffprobe_name%],[%title%])") || "Radio Station")
            : "No Station Selected";
        gr.GdiDrawText(stName, panel.fonts.title, panel.colours.text, pad + 6, pad + 4, Math.max(1, cw - 12), Math.max(1, ch - 8), DT_CENTER | DT_VCENTER | DT_WORDBREAK | DT_END_ELLIPSIS | DT_NOPREFIX);
    }
}

function on_playback_dynamic_info_track() {
    panel.item_focus_change();
}

function on_playback_new_track() {
    panel.item_focus_change();
}

function on_playback_stop(reason) {
    if (reason != 2) {
        panel.item_focus_change();
    }
}

function on_playlist_switch() {
    panel.item_focus_change();
}

function on_size() {
    panel.size();
    albumart.w = panel.w;
    albumart.h = panel.h;
}
