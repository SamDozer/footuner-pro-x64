'use strict';

// FooTuner Pro x64 — lyrics panel. Shows the lyrics the Hero panel downloads for the current song,
// including songs found by the live song APIs or Shazam, which a normal lyrics component cannot see.
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    THEME, scalePx, makeFont, makeMonoFont, safePushClip, safePopClip,
} = FT_PRO;

const HEADER_H = scalePx(44);
const PAD = scalePx(14);
const LINE_H = scalePx(21);

const fSec = makeMonoFont(11, true);
const fSong = makeFont(13, true);
const fArtist = makeFont(11.5, false);
const fText = makeFont(12, false);

let ww = 0, wh = 0;
let scrollY = 0;
let info = { state: 'idle', artist: '', title: '', path: '' };
let lyricsText = '';
let wrapped = [];
let wrapKey = '';

function readLyricsFile(p) {
    try {
        if (p && utils.FileTest(p, 'e')) return String(utils.ReadTextFile(p) || '').replace(/^\uFEFF/, '').trim();
    } catch (e) {}
    return '';
}

// Word wrap with the panel's own font; a word wider than the panel gets a line of its own
function wrapLines(gr, text, font, width) {
    const out = [];
    for (const para of String(text).replace(/\r/g, '').split('\n')) {
        const words = para.split(/\s+/).filter(Boolean);
        if (!words.length) { out.push(''); continue; }
        let line = '';
        for (const w of words) {
            const next = line ? line + ' ' + w : w;
            if (line && gr.CalcTextWidth(next, font) > width) {
                out.push(line);
                line = w;
            } else {
                line = next;
            }
        }
        out.push(line);
    }
    return out;
}

function message() {
    const song = [info.artist, info.title].filter(Boolean).join(' - ');
    if (info.state === 'searching') return ['Looking for lyrics...', song];
    if (info.state === 'missing') return ['No lyrics found for this song.', song];
    if (info.state === 'error') return ['Could not reach the lyrics site.', 'They will load with the next song.'];
    if (info.state === 'found' && !lyricsText) return ['The lyrics file could not be read.', info.path];
    return ['Lyrics show here once the song is known.', 'On stations without song titles, press ID.'];
}

function contentHeight() {
    return PAD + LINE_H * 2 + scalePx(10) + wrapped.length * LINE_H + PAD;
}

function clampScroll() {
    const maxScroll = Math.max(0, contentHeight() - (wh - HEADER_H));
    scrollY = Math.max(0, Math.min(scrollY, maxScroll));
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    clampScroll();
}

function on_paint(gr) {
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;
    const textW = Math.max(20, ww - PAD * 2);

    gr.GdiDrawText('LYRICS', fSec, THEME.textSecondary, 12, scalePx(10), textW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    const showLyrics = info.state === 'found' && !!lyricsText;
    const key = textW + '|' + lyricsText;
    if (showLyrics && key !== wrapKey) {
        wrapped = wrapLines(gr, lyricsText, fText, textW);
        wrapKey = key;
        clampScroll();
    } else if (!showLyrics) {
        wrapped = [];
        wrapKey = '';
    }

    const clipped = safePushClip(gr, 0, HEADER_H, ww, wh - HEADER_H);
    try {
        let y = HEADER_H + PAD - scrollY;
        const one = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
        if (showLyrics) {
            gr.GdiDrawText(info.title, fSong, THEME.textPrimary, PAD, y, textW, LINE_H, one);
            gr.GdiDrawText(info.artist, fArtist, THEME.accent, PAD, y + LINE_H, textW, LINE_H, one);
            y += LINE_H * 2 + scalePx(10);
            for (const line of wrapped) {
                if (y + LINE_H >= HEADER_H && y <= wh) gr.GdiDrawText(line, fText, THEME.textPrimary, PAD, y, textW, LINE_H, one);
                y += LINE_H;
            }
        } else {
            const [main, sub] = message();
            gr.GdiDrawText(main, fArtist, THEME.textSecondary, PAD, y, textW, LINE_H, one);
            if (sub) gr.GdiDrawText(sub, fArtist, THEME.textMuted, PAD, y + LINE_H, textW, LINE_H, one);
        }
    } finally {
        if (clipped) safePopClip(gr);
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * LINE_H * 3;
    clampScroll();
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const has = info.state === 'found' && !!lyricsText;
    const m = window.CreatePopupMenu();
    m.AppendMenuItem(has ? 0 : 1, 1, 'Copy Lyrics');
    m.AppendMenuItem(has ? 0 : 1, 2, 'Open Lyrics File');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Configure Lyrics Panel...');
    const c = m.TrackPopupMenu(x, y);
    if (c === 1) {
        try { utils.SetClipboardText(lyricsText); } catch (e) {}
    } else if (c === 2) {
        try { utils.Run(info.path); } catch (e) {}
    } else if (c === 3) {
        window.ShowConfigure();
    }
    return true;
}

function on_notify_data(name, data) {
    if (name !== 'footuner_lyrics' || !data) return;
    let next;
    try { next = (typeof data === 'string') ? JSON.parse(data) : data; } catch (e) { return; }
    if (!next || !next.state) return;
    const sameSong = next.artist === info.artist && next.title === info.title;
    // A repeated "searching" for the song already on screen keeps its lyrics instead of blanking them
    if (sameSong && info.state === 'found' && next.state === 'searching') return;
    if (!sameSong) scrollY = 0;
    info = { state: next.state, artist: String(next.artist || ''), title: String(next.title || ''), path: String(next.path || '') };
    lyricsText = info.state === 'found' ? readLyricsFile(info.path) : '';
    window.Repaint();
}

// The Hero panel answers with the current song's lyrics state
try { window.NotifyOthers('footuner_lyrics_request', '1'); } catch (e) {}
