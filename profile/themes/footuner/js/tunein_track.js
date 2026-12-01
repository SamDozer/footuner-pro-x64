//Tunein Track History

let fso_tt = new ActiveXObject("Scripting.FileSystemObject");

function _jsonParse(value) {
    try {
        let data = JSON.parse(value);
        return data;
    } catch (e) {
        return [];
    }
}

const DT_LEFT = 0x00000000;
const DT_CENTER = 0x00000001;
const DT_RIGHT = 0x00000002;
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
let g_header_font = null;
let g_text = "";
let g_rows = [];
let g_scroll = 0;
let g_req_id = 0;
let g_textcolour = 0;
let g_textcolour_hl = 0;
let g_muted = 0;
let g_backcolour = 0;
let g_alt_row = 0;
let g_accent = 0;
let g_hot = false;

let ww = 0;
let wh = 0;

get_font();
get_colours();

function getRowHeight() {
    const fh = (g_font && g_font.Height) ? g_font.Height : 15;
    return Math.max(18, fh + 6);
}

function getVisibleRows() {
    const headerH = 24;
    return Math.max(1, Math.floor(Math.max(18, wh - headerH - 6) / getRowHeight()));
}

function clampScroll() {
    const maxScroll = Math.max(0, g_rows.length - getVisibleRows());
    if (g_scroll > maxScroll) g_scroll = maxScroll;
    if (g_scroll < 0) g_scroll = 0;
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, g_backcolour);
    if (ww <= 8 || wh <= 8) return;

    const headerH = 24;
    const padX = 8;
    const hdrTitle = g_rows.length ? ("TuneIn Airplay (" + g_rows.length + ")") : "TuneIn Airplay";
    gr.GdiDrawText(hdrTitle, g_header_font || g_font, g_accent, padX, 0, Math.max(1, ww - padX * 2), headerH, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    gr.DrawLine(padX, headerH, ww - padX, headerH, 1, blendCol(g_backcolour, g_accent, 0.45));

    if (!g_rows.length) {
        const msg = g_text || "No TuneIn airplay history for this station";
        gr.GdiDrawText(msg, g_font, g_muted, padX, headerH, Math.max(1, ww - padX * 2), Math.max(1, wh - headerH), DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
        return;
    }

    clampScroll();
    const rowH = getRowHeight();
    const vis = getVisibleRows();
    const hasSb = g_rows.length > vis;
    const sbW = hasSb ? 5 : 0;
    const contentW = Math.max(10, ww - padX * 2 - sbW - (hasSb ? 4 : 0));

    for (let i = 0; i < vis && (i + g_scroll) < g_rows.length; i++) {
        const idx = i + g_scroll;
        const ry = headerH + 3 + i * rowH;
        if (idx % 2 === 1) {
            gr.FillSolidRect(padX - 2, ry, contentW + 4, rowH, g_alt_row);
        }
        const entry = g_rows[idx];
        const rowCol = idx === 0 ? g_textcolour_hl : g_textcolour;
        gr.GdiDrawText(entry, g_font, rowCol, padX + 2, ry, contentW - 4, rowH, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);
    }

    if (hasSb) {
        const trackY = headerH + 4;
        const trackH = Math.max(12, wh - trackY - 4);
        const thumbH = Math.max(16, Math.floor(trackH * (vis / g_rows.length)));
        const maxScroll = Math.max(1, g_rows.length - vis);
        const thumbY = trackY + Math.floor((trackH - thumbH) * (g_scroll / maxScroll));
        gr.FillSolidRect(ww - padX - sbW, trackY, sbW, trackH, g_alt_row);
        gr.FillSolidRect(ww - padX - sbW, thumbY, sbW, thumbH, blendCol(g_backcolour, g_textcolour, 0.38));
    }
}

function on_size(width, height) {
    ww = width || window.Width;
    wh = height || window.Height;
    clampScroll();
}

function on_mouse_wheel(step) {
    if (!g_rows.length) return;
    g_scroll -= step * 2;
    clampScroll();
    window.Repaint();
}

function on_key_down(vkey) {
    if (vkey === 0x26) { on_mouse_wheel(1); }
    else if (vkey === 0x28) { on_mouse_wheel(-1); }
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
    const fname = (g_font && g_font.Name) ? g_font.Name : "Segoe UI";
    g_header_font = gdi.Font(fname, 12, 1);
}

function get_colours() {
    if (g_is_default_ui) {
        g_textcolour = window.GetColourDUI(ColourTypeDUI.text);
        g_accent = window.GetColourDUI(ColourTypeDUI.highlight);
        g_textcolour_hl = g_accent;
        g_backcolour = window.GetColourDUI(ColourTypeDUI.background);
    } else {
        g_textcolour = window.GetColourCUI(ColourTypeCUI.text);
        const bg = window.GetColourCUI(ColourTypeCUI.background);
        const inact = window.GetColourCUI(ColourTypeCUI.inactive_selection_background);
        g_backcolour = bg || inact;
        const sel = window.GetColourCUI(ColourTypeCUI.selection_background);
        g_accent = blendCol(g_textcolour, sel || g_textcolour, 0.45);
        g_textcolour_hl = blendCol(g_textcolour, sel || g_textcolour, 0.35);
    }
    g_muted = blendCol(g_backcolour, g_textcolour, 0.46);
    g_alt_row = blendCol(g_backcolour, g_textcolour, 0.05);
}

function on_playback_new_track(metadb) {
    g_text = "";
    g_rows = [];
    g_scroll = 0;
    window.Repaint();
    download(metadb);
}

function on_playback_dynamic_info_track() {
    download(fb.GetNowPlaying());
}

function on_playback_stop(reason) {
    if (reason !== 2) {
        g_req_id++;
        g_rows = [];
        g_scroll = 0;
        g_text = "No station playing";
        window.Repaint();
    }
}

function download(metadb) {
    if (!metadb) {
        return;
    }

    const tuneinId = fb.IsPlaying ? fb.TitleFormat("[%stream_tunein_id%]").EvalWithMetadb(metadb) : "";
    if (tuneinId) {
        const reqId = ++g_req_id;
        const xhttp = new ActiveXObject("Microsoft.XMLHTTP");
        let url = "http://opml.radiotime.com/Browse.ashx?c=playlist&id=" + encodeURIComponent(tuneinId) + "&partnerId=1&render=json&junk=" + Math.random();
        xhttp.open('GET', url);
        xhttp.setRequestHeader('User-Agent', "spider_monkey_panel_footuner");
        xhttp.onreadystatechange = () => {
            if (xhttp.readyState == 4 && reqId === g_req_id) {
                if (xhttp.status == 200) {
                    try {
                        let json_data = _jsonParse(xhttp.responseText);
                        if (json_data && Array.isArray(json_data.body) && json_data.body.length > 0) {
                            const dirName = fb.TitleFormat('%directory%').EvalWithMetadb(metadb);
                            const fileName = fb.TitleFormat('%filename%').EvalWithMetadb(metadb);
                            const mtagDir = fb.FoobarPath + 'user-data\\mtags\\' + dirName;
                            if (!fso_tt.FolderExists(mtagDir)) {
                                try { fso_tt.CreateFolder(mtagDir); } catch (e) {}
                            }
                            let json_file = mtagDir + "\\" + fileName + '.tracks.json';
                            utils.WriteTextFile(json_file, JSON.stringify(json_data, null, 2));
                            let tracks = [];
                            let items = Math.min(30, json_data.body.length);
                            for (let i = 0; i < items; i++) {
                                const row = json_data.body[i];
                                if (!row) continue;
                                const artistPart = row.subtext ? String(row.subtext).trim() : "";
                                const titlePart = row.text ? String(row.text).trim() : "";
                                if (artistPart && titlePart) tracks.push(artistPart + "  \u2014  " + titlePart);
                                else if (titlePart || artistPart) tracks.push(titlePart || artistPart);
                            }
                            g_rows = tracks;
                            g_text = tracks.join("\n");
                            g_scroll = 0;
                            window.Repaint();
                        } else {
                            g_rows = [];
                            g_text = "No TuneIn airplay info";
                            window.Repaint();
                        }
                    } catch (err) {
                        g_rows = [];
                        g_text = "No TuneIn airplay info";
                        window.Repaint();
                    }
                }
            }
        };
        try {
            xhttp.send();
        } catch (e) {}
    } else {
        g_rows = [];
        g_text = "No TuneIn airplay info";
        window.Repaint();
    }
}

if (fb.IsPlaying)
    on_playback_new_track(fb.GetNowPlaying());
