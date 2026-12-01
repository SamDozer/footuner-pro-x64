//eslyrics_helper

"use strict";

// Use with GdiDrawText()
const DT_LEFT = 0x00000000;
const DT_CENTER = 0x00000001;
const DT_VCENTER = 0x00000004;
const DT_WORDBREAK = 0x00000010;
const DT_SINGLELINE = 0x00000020;
const DT_NOPREFIX = 0x00000800;
const DT_END_ELLIPSIS = 0x00008000;
const MF_STRING = 0x00000000;
const MF_CHECKED = 0x00000008;
const MF_SEPARATOR = 0x00000800;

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

function blendCol(c1, c2, f) {
    const r1 = (c1 >> 16) & 0xff, g1 = (c1 >> 8) & 0xff, b1 = c1 & 0xff;
    const r2 = (c2 >> 16) & 0xff, g2 = (c2 >> 8) & 0xff, b2 = c2 & 0xff;
    const r = Math.round(r1 + f * (r2 - r1));
    const g = Math.round(g1 + f * (g2 - g1));
    const b = Math.round(b1 + f * (b2 - b1));
    return (0xff000000 | (r << 16) | (g << 8) | b);
}

let g_is_default_ui = window.InstanceType;
let g_font = null;
let g_text = "Lyrics Ready";
let g_textcolour = 0;
let g_textcolour_hl = 0;
let g_backcolour = 0;
let g_accent = 0;
let g_surface = 0;
let g_border = 0;
let g_hot = false;
let g_reverse_override = null;
let g_cur_reverse = 0;

let ww = 0;
let wh = 0;

get_font();
get_colours();

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, g_backcolour);
    if (ww <= 4 || wh <= 4) return;
    const padX = Math.max(4, Math.min(8, Math.floor(ww * 0.03)));
    const padY = Math.max(2, Math.min(4, Math.floor(wh * 0.12)));
    const cardW = Math.max(2, ww - padX * 2);
    const cardH = Math.max(2, wh - padY * 2);
    gr.SetSmoothingMode(4);
    const pillBg = g_hot ? blendCol(g_surface, g_accent, 0.22) : g_surface;
    const pillBorder = g_hot ? g_accent : g_border;
    if (cardH >= 14 && cardW >= 24) {
        gr.FillRoundRect(padX, padY, cardW, cardH, 5, 5, pillBg);
        gr.DrawRoundRect(padX, padY, cardW - 1, cardH - 1, 5, 5, 1, pillBorder);
    } else {
        gr.FillSolidRect(padX, padY, cardW, cardH, pillBg);
    }
    const revBadge = g_cur_reverse ? "[A\u21C4T] " : "";
    const label = "\u266B " + revBadge + g_text;
    gr.GdiDrawText(
        label,
        g_font,
        g_hot ? g_textcolour_hl : g_textcolour,
        padX + 6,
        0,
        Math.max(1, cardW - 12),
        wh,
        DT_VCENTER | DT_CENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX
    );
}

function on_size(width, height) {
    ww = width || window.Width;
    wh = height || window.Height;
}

function on_mouse_lbtn_up(x, y) {
    trigger_lyric_fetch(fb.GetNowPlaying(), true);
}

function on_mouse_rbtn_up(x, y) {
    const m = window.CreatePopupMenu();
    m.AppendMenuItem(MF_STRING, 1, "Reload Lyrics Now");
    m.AppendMenuItem(g_cur_reverse ? MF_STRING | MF_CHECKED : MF_STRING, 2, "Swap Stream Artist / Title (Session)");
    let deskOn = false;
    try { deskOn = !!(esl && esl.ShowDesktopLyric); } catch (e) {}
    m.AppendMenuItem(deskOn ? MF_STRING | MF_CHECKED : MF_STRING, 4, "Show Desktop Lyric Overlay");
    m.AppendMenuItem(MF_SEPARATOR, 0, "");
    m.AppendMenuItem(MF_STRING, 3, "Configure Panel...");
    const idx = m.TrackPopupMenu(x, y);
    if (idx === 1) {
        trigger_lyric_fetch(fb.GetNowPlaying(), true);
    } else if (idx === 2) {
        g_reverse_override = g_cur_reverse ? 0 : 1;
        g_cur_reverse = g_reverse_override;
        try {
            utils.WriteTextFile(stream_reverse, String(g_cur_reverse), false);
        } catch (e) {}
        trigger_lyric_fetch(fb.GetNowPlaying(), true);
    } else if (idx === 4 && esl) {
        try {
            esl.LockDesktopLyric = false;
            esl.DesktopLyricAlwaysOnTop = false;
            esl.ShowDesktopLyric = !deskOn;
        } catch (e) {}
    } else if (idx === 3) {
        window.ShowConfigure();
    }
    return true;
}

function on_mouse_move() {
    if (!g_hot) {
        g_hot = true;
        window.SetCursor(IDC_HAND);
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
        g_accent = window.GetColourDUI(ColourTypeDUI.highlight);
        g_textcolour_hl = g_accent;
        g_backcolour = window.GetColourDUI(ColourTypeDUI.background);
    } else {
        g_textcolour = window.GetColourCUI(ColourTypeCUI.text);
        g_backcolour = window.GetColourCUI(ColourTypeCUI.background);
        const selBg = window.GetColourCUI(ColourTypeCUI.selection_background);
        g_accent = selBg || blendCol(g_textcolour, g_backcolour, 0.35);
        g_textcolour_hl = blendCol(g_textcolour, g_accent, 0.35);
    }
    g_surface = blendCol(g_backcolour, g_textcolour, 0.07);
    g_border = blendCol(g_backcolour, g_textcolour, 0.18);
}

const userdata_folder = fb.FoobarPath + "user-data\\";
const access_token_file = userdata_folder + "GeniusClientAccessToken.txt";
const lyrics_folder = fb.ProfilePath + "lyrics\\";

if (!utils.FileTest(access_token_file, "e")) {
    utils.WriteTextFile(access_token_file, "74kICtH7KOvyhQxuA_gzJjuR4EH4eTdvHPvrI5wzCgvUgcRIyf6yEzOBavRe8zgU");
}

try {
    const fso = new ActiveXObject("Scripting.FileSystemObject");
    if (!fso.FolderExists(lyrics_folder)) {
        fso.CreateFolder(lyrics_folder);
    }
} catch (e) {}

let esl = null;
try {
    esl = new ActiveXObject("ESLyric");
    // Ensure desktop floating overlay is hidden & unlocked by default so it never blocks desktop or minimized apps
    try { esl.ShowDesktopLyric = false; } catch (e) {}
    try { esl.LockDesktopLyric = false; } catch (e) {}
    try { esl.DesktopLyricAlwaysOnTop = false; } catch (e) {}
} catch (e) {
    esl = null;
}

let title = null;
let artist = null;
let reload_timer = null;
let g_req_token = 0;
let stream_reverse = fb.ProfilePath + "themes\\footuner\\reverse";

function sanitizeFilename(s) {
    return String(s || "")
        .replace(/[\\/:*?"<>|\x00-\x1F]/g, "_")
        .replace(/[\s.]+$/g, "")
        .trim();
}

function cleanRadioTrackMeta(raw) {
    if (!raw) return "";
    return String(raw)
        .replace(/\s*\(ft\.?.*?\)/gi, "")
        .replace(/\s*\(feat\.?.*?\)/gi, "")
        .replace(/\[.*?\]/g, "")
        .replace(/\{.*?\}/g, "")
        .replace(/\s+-\s+(remaster(ed)?|radio edit|live).*$/i, "")
        .replace(/[?]+/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeArtist(s) {
    const low = String(s || "").toLowerCase();
    return low.normalize ? low.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : low;
}

function decodeHtmlEntities(str) {
    const named = {
        amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
        rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201D", ldquo: "\u201C",
        ndash: "\u2013", mdash: "\u2014", hellip: "\u2026"
    };
    return String(str || "")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
        .replace(/&([a-z]+);/gi, (m, k) => (k.toLowerCase() in named ? named[k.toLowerCase()] : m));
}

function extractGeniusLyricsFromHtml(html) {
    if (!html || typeof html !== "string") return "";
    const out = [];
    const containerRe = /<div\b[^>]*(?:data-lyrics-container=["']true["']|class=["'][^"']*Lyrics__Container[^"']*["'])[^>]*>/gi;
    let match;
    while ((match = containerRe.exec(html)) !== null) {
        const startIdx = match.index + match[0].length;
        let pos = startIdx;
        let depth = 1;
        const tagRe = /<\/?div\b[^>]*>/gi;
        tagRe.lastIndex = pos;
        let tagMatch;
        while (depth > 0 && (tagMatch = tagRe.exec(html)) !== null) {
            if (tagMatch[0].charAt(1) === "/") {
                depth--;
                if (depth === 0) {
                    pos = tagMatch.index;
                    break;
                }
            } else if (tagMatch[0].slice(-2) !== "/>") {
                depth++;
            }
        }
        if (depth === 0 && pos >= startIdx) {
            let block = html.slice(startIdx, pos);
            block = block.replace(/<div\b[^>]*data-exclude-from-selection=["']true["'][^>]*>[\s\S]*?<\/div>/gi, "");
            block = block.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
            block = block.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
            block = block.replace(/<br\s*\/?>/gi, "\n");
            block = block.replace(/<\/(p|div|li|h[1-6])>/gi, "\n");
            block = block.replace(/<[^>]+>/g, "");
            out.push(block);
        }
    }
    const joined = out.join("\n");
    if (!joined) return "";
    return decodeHtmlEntities(joined).replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function httpGetAsync(url, headers, callback) {
    try {
        const xhr = new ActiveXObject("Microsoft.XMLHTTP");
        xhr.open("GET", url, true);
        if (headers) {
            for (const k of Object.keys(headers)) {
                try { xhr.setRequestHeader(k, headers[k]); } catch (e) {}
            }
        }
        let done = false;
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4 && !done) {
                done = true;
                let st = 0;
                let body = "";
                try {
                    st = xhr.status;
                    body = xhr.responseText || "";
                } catch (e) {}
                callback(st, body);
            }
        };
        xhr.send();
    } catch (e) {
        callback(0, "");
    }
}

function resolve_reverse(metadb) {
    if (g_reverse_override !== null) return g_reverse_override;
    if (!metadb) return 0;
    try {
        const evalVal = fb.TitleFormat("[%stream_reverse%]").EvalWithMetadb(metadb);
        return evalVal ? 1 : 0;
    } catch (e) {
        return 0;
    }
}

function set_reverse(metadb) {
    g_cur_reverse = resolve_reverse(metadb);
    try {
        utils.WriteTextFile(stream_reverse, String(g_cur_reverse), false);
    } catch (e) {}
    return g_cur_reverse;
}

function schedule_lyric_reload(delayMs, statusLabel) {
    if (reload_timer !== null) {
        clearTimeout(reload_timer);
        reload_timer = null;
    }
    if (statusLabel) {
        g_text = statusLabel;
        window.Repaint();
    }
    reload_timer = setTimeout(() => {
        reload_timer = null;
        try {
            if (esl) {
                esl.RunPanelContextMenu("Reload lyric");
            }
            if (!statusLabel) {
                g_text = title ? title : "Lyrics Synced";
            }
            window.Repaint();
        } catch (e) {}
    }, delayMs || 250);
}

function stripLrcTimestamps(text) {
    return String(text || "")
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/g, "")
        .replace(/\[(?:ti|ar|al|by|offset|length|re|ve):[^\]]*\]\r?\n?/gi, "")
        .replace(/\r\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function isLiveRadioStream(metadb) {
    if (!metadb) return true;
    try {
        const p = fb.TitleFormat("[%path%]").EvalWithMetadb(metadb) || String(metadb.Path || "");
        if (/^https?:\/\//i.test(p) || /\.tags$/i.test(p)) return true;
        const len = fb.TitleFormat("[%length_seconds%]").EvalWithMetadb(metadb);
        return !len || Number(len) <= 0;
    } catch (e) {
        return true;
    }
}

function fetch_lyrics_into_cache(reqToken, rawArtist, rawTitle, expectedStem, forceRefresh, isRadio) {
    const songTitle = cleanRadioTrackMeta(rawTitle).replace(/'/g, "");
    const artistName = cleanRadioTrackMeta(rawArtist).replace(/'/g, "");
    const stem = sanitizeFilename(expectedStem || (artistName + " - " + songTitle));

    if (!songTitle || !artistName || !stem) {
        schedule_lyric_reload(250, rawTitle || "Lyrics Synced");
        return;
    }

    const lrcPath = lyrics_folder + stem + ".lrc";
    const txtPath = lyrics_folder + stem + ".txt";

    // Live internet radio streams have arbitrary elapsed stream clocks (never 0:00 of the song),
    // so remove any stale timed .lrc for radio tracks and always serve clean plain-text .txt lyrics.
    if (isRadio) {
        try {
            const fso = new ActiveXObject("Scripting.FileSystemObject");
            if (fso.FileExists(lrcPath)) fso.DeleteFile(lrcPath);
        } catch (e) {}
        if (!forceRefresh && utils.FileTest(txtPath, "e")) {
            schedule_lyric_reload(200, "[Lyrics] " + songTitle);
            return;
        }
    } else if (!forceRefresh && utils.FileTest(lrcPath, "e")) {
        schedule_lyric_reload(200, "[LRC] " + songTitle);
        return;
    }

    g_text = "Searching: " + songTitle;
    window.Repaint();

    const lrcUrl = "https://lrclib.net/api/search?artist_name=" + encodeURIComponent(artistName) + "&track_name=" + encodeURIComponent(songTitle);
    httpGetAsync(lrcUrl, { "User-Agent": "foobar2000_footuner/2.24" }, (st, body) => {
        if (reqToken !== g_req_token) return;
        let plainFallback = "";
        let syncedHit = "";
        if (st === 200 && body) {
            try {
                const arr = JSON.parse(body);
                if (Array.isArray(arr)) {
                    for (let i = 0; i < arr.length; i++) {
                        if (!syncedHit && arr[i] && arr[i].syncedLyrics) {
                            syncedHit = arr[i].syncedLyrics;
                        }
                        if (!plainFallback && arr[i] && arr[i].plainLyrics) {
                            plainFallback = arr[i].plainLyrics;
                        }
                    }
                }
            } catch (e) {}
        }

        if (!isRadio && syncedHit) {
            utils.WriteTextFile(lrcPath, syncedHit, true);
            schedule_lyric_reload(200, "[LRC] " + songTitle);
            return;
        }
        if (isRadio && (plainFallback || syncedHit)) {
            const cleanText = plainFallback ? plainFallback.trim() : stripLrcTimestamps(syncedHit);
            if (cleanText) {
                utils.WriteTextFile(txtPath, cleanText, true);
                schedule_lyric_reload(200, "[Lyrics] " + songTitle);
                return;
            }
        }

        let token = "";
        try {
            token = String(utils.ReadTextFile(access_token_file) || "").trim();
        } catch (e) {}
        if (!token) {
            if (plainFallback) {
                try { utils.WriteTextFile(txtPath, plainFallback, true); } catch (e) {}
                schedule_lyric_reload(200, "[Lyrics] " + songTitle);
            } else {
                schedule_lyric_reload(200, songTitle);
            }
            return;
        }

        const normTargetArtist = normalizeArtist(artistName);
        const searchUrl = "https://api.genius.com/search?q=" + encodeURIComponent(songTitle + " " + normTargetArtist) + "&page=1";
        const gHeaders = { "Authorization": "Bearer " + token, "User-Agent": "foobar2000_footuner/2.24" };

        httpGetAsync(searchUrl, gHeaders, (gst, gbody) => {
            if (reqToken !== g_req_token) return;
            let songPath = "";
            if (gst === 200 && gbody) {
                try {
                    const parsed = JSON.parse(gbody);
                    const hits = (parsed && parsed.response && Array.isArray(parsed.response.hits)) ? parsed.response.hits : [];
                    let exactHit = null;
                    let subHit = null;
                    for (let i = 0; i < hits.length; i++) {
                        const r = hits[i] && hits[i].result;
                        if (!r || !r.primary_artist || !r.primary_artist.name) continue;
                        const cand = normalizeArtist(r.primary_artist.name);
                        if (cand === normTargetArtist) {
                            exactHit = r;
                            break;
                        } else if (!subHit && (cand.indexOf(normTargetArtist) !== -1 || normTargetArtist.indexOf(cand) !== -1)) {
                            subHit = r;
                        }
                    }
                    const chosen = exactHit || subHit;
                    if (chosen && chosen.path) songPath = chosen.path;
                } catch (e) {}
            }

            if (!songPath) {
                if (plainFallback) {
                    try { utils.WriteTextFile(txtPath, plainFallback, true); } catch (e) {}
                    schedule_lyric_reload(200, "[Lyrics] " + songTitle);
                } else {
                    schedule_lyric_reload(200, songTitle);
                }
                return;
            }

            httpGetAsync("https://genius.com" + songPath, { "User-Agent": "foobar2000_footuner/2.24" }, (pst, pbody) => {
                if (reqToken !== g_req_token) return;
                const extracted = (pst === 200 && pbody) ? extractGeniusLyricsFromHtml(pbody) : "";
                const finalLyrics = extracted || plainFallback;
                if (finalLyrics) {
                    const header = "Lyrics for \"" + songTitle + "\" by \"" + artistName + "\"\n" + "-".repeat(44) + "\n\n";
                    try { utils.WriteTextFile(txtPath, extracted ? (header + extracted) : finalLyrics, true); } catch (e) {}
                    schedule_lyric_reload(200, "[Genius] " + songTitle);
                } else {
                    schedule_lyric_reload(200, songTitle);
                }
            });
        });
    });
}

function trigger_lyric_fetch(metadb, forceRefresh) {
    if (!metadb) return;
    const reverse_status = set_reverse(metadb);
    const cur_title = reverse_status ? fb.TitleFormat("%artist%").Eval() : fb.TitleFormat("%title%").Eval();
    const cur_artist = reverse_status ? fb.TitleFormat("%title%").Eval() : fb.TitleFormat("%artist%").Eval();
    if (!forceRefresh && cur_title === title && cur_artist === artist) return;
    title = cur_title;
    artist = cur_artist;
    const expectedStem = fb.TitleFormat("$ifequal(%stream_reverse%,1,[%title% - ]%artist%,[%artist% - ]%title%)").Eval();
    const token = ++g_req_token;
    fetch_lyrics_into_cache(token, cur_artist, cur_title, expectedStem, Boolean(forceRefresh), isLiveRadioStream(metadb));
}

function check_and_reload(metadb) {
    trigger_lyric_fetch(metadb, false);
}

function on_playback_new_track(metadb) {
    g_reverse_override = null;
    ++g_req_token;
    if (!metadb) return;
    set_reverse(metadb);
    title = null;
    artist = null;
    g_text = "Lyrics Ready";
    window.Repaint();
    try {
        const pathVal = fb.TitleFormat("[%path%]").EvalWithMetadb(metadb);
        if (pathVal.includes("recordings") || !/^https?:\/\//i.test(pathVal)) {
            trigger_lyric_fetch(metadb, false);
        }
    } catch (e) {}
}

function on_playback_edited(metadb) {
    check_and_reload(metadb || fb.GetNowPlaying());
}

function on_playback_dynamic_info_track() {
    check_and_reload(fb.GetNowPlaying());
}

function on_playback_stop(reason) {
    if (reason !== 2) {
        ++g_req_token;
        if (reload_timer !== null) {
            clearTimeout(reload_timer);
            reload_timer = null;
        }
        g_text = "Lyrics Idle";
        window.Repaint();
    }
}

