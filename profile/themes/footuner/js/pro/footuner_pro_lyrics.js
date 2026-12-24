'use strict';

// FooTuner Pro x64 — Top-Aligned Radio Lyrics Panel (never auto-scrolls unsynced radio lyrics to the bottom)
// Displays lyrics fetched by Hero for both ICY tracks and live-API/Shazam identified tracks.
include(fb.ProfilePath + 'themes\\footuner\\js\\pro\\footuner_pro_theme.js');

const {
    DT_LEFT, DT_CENTER, DT_VCENTER, DT_SINGLELINE, DT_NOPREFIX, DT_END_ELLIPSIS,
    IDC_ARROW, IDC_HAND, THEME, scalePx, makeFont, makeMonoFont, drawBevelButton, applyThemePreset,
    safePushClip, safePopClip,
} = FT_PRO;

const HEADER_H = scalePx(44);
const PAD = scalePx(14);
const FONT_MIN = 9;
const FONT_MAX = 22;

let fontSize = 12;
try {
    const saved = Number(window.GetProperty('footuner.lyricsFontSize', 12));
    if (Number.isFinite(saved) && saved >= FONT_MIN && saved <= FONT_MAX) fontSize = Math.round(saved);
} catch (e) {}

const fSec = makeMonoFont(11, true);
const fBtn = makeMonoFont(10.5, true);
let fSong = makeFont(fontSize + 1, true);
let fArtist = makeFont(Math.max(10, fontSize - 0.5), false);
let fText = makeFont(fontSize, false);
let lineH = scalePx(Math.round(fontSize * 1.75));

let ww = 0, wh = 0;
let scrollY = 0;
let info = { state: 'idle', artist: '', title: '', path: '' };
let lyricsText = '';
let wrapped = [];
let wrapKey = '';
let hotBtn = '';
let downBtn = '';
let btnMinusRect = { x: 0, y: 0, w: 0, h: 0 };
let btnPlusRect = { x: 0, y: 0, w: 0, h: 0 };

function rebuildFonts() {
    fSong = makeFont(fontSize + 1, true);
    fArtist = makeFont(Math.max(10, fontSize - 0.5), false);
    fText = makeFont(fontSize, false);
    lineH = scalePx(Math.max(16, Math.round(fontSize * 1.75)));
    wrapKey = '';
}

function adjustFontSize(delta) {
    const next = Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(fontSize + (Number(delta) || 0))));
    if (next === fontSize) return fontSize;
    fontSize = next;
    try { window.SetProperty('footuner.lyricsFontSize', fontSize); } catch (e) {}
    rebuildFonts();
    clampScroll();
    window.Repaint();
    return fontSize;
}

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
    return PAD + lineH * 2 + scalePx(10) + wrapped.length * lineH + PAD;
}

function clampScroll() {
    const maxScroll = Math.max(0, contentHeight() - Math.max(0, wh - HEADER_H));
    scrollY = Math.max(0, Math.min(scrollY, maxScroll));
}

function layoutHeaderBtns() {
    const bw = scalePx(26);
    const bh = scalePx(22);
    const by = Math.floor((HEADER_H - bh) / 2);
    btnPlusRect = { x: Math.max(10, ww - bw - 10), y: by, w: bw, h: bh };
    btnMinusRect = { x: Math.max(10, btnPlusRect.x - bw - 4), y: by, w: bw, h: bh };
}

function hitHeaderBtn(x, y) {
    if (ww < scalePx(150)) return '';
    if (x >= btnMinusRect.x && x <= btnMinusRect.x + btnMinusRect.w && y >= btnMinusRect.y && y <= btnMinusRect.y + btnMinusRect.h) return 'minus';
    if (x >= btnPlusRect.x && x <= btnPlusRect.x + btnPlusRect.w && y >= btnPlusRect.y && y <= btnPlusRect.y + btnPlusRect.h) return 'plus';
    return '';
}

function on_size(w, h) {
    ww = w || window.Width;
    wh = h || window.Height;
    layoutHeaderBtns();
    clampScroll();
}

const panelScroll = FT_PRO.createScrollbar(value => {
    scrollY = value;
});

function on_paint(gr) {
    panelScroll.reset();
    gr.FillSolidRect(0, 0, ww, wh, THEME.surface1);
    if (ww < 60 || wh < 60) return;

    const showBtns = ww >= scalePx(150);
    const titleW = Math.max(20, (showBtns ? btnMinusRect.x - 18 : ww - 24));
    gr.SetSmoothingMode(0);
    gr.GdiDrawText('LYRICS', fSec, THEME.textSecondary, 12, scalePx(10), titleW, scalePx(24), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);

    if (showBtns) {
        drawBevelButton(gr, btnMinusRect.x, btnMinusRect.y, btnMinusRect.w, btnMinusRect.h,
            hotBtn === 'minus' ? THEME.surface3 : THEME.surface2,
            hotBtn === 'minus' ? THEME.textSecondary : THEME.border, downBtn === 'minus', null);
        gr.GdiDrawText('A-', fBtn, hotBtn === 'minus' ? THEME.textPrimary : THEME.textSecondary,
            btnMinusRect.x, btnMinusRect.y, btnMinusRect.w, btnMinusRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

        drawBevelButton(gr, btnPlusRect.x, btnPlusRect.y, btnPlusRect.w, btnPlusRect.h,
            hotBtn === 'plus' ? THEME.surface3 : THEME.surface2,
            hotBtn === 'plus' ? THEME.textSecondary : THEME.border, downBtn === 'plus', null);
        gr.GdiDrawText('A+', fBtn, hotBtn === 'plus' ? THEME.textPrimary : THEME.textSecondary,
            btnPlusRect.x, btnPlusRect.y, btnPlusRect.w, btnPlusRect.h, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    }
    gr.FillSolidRect(0, HEADER_H - 1, ww, 1, THEME.border);

    const viewH = wh - HEADER_H;
    if (viewH <= 10) return;
    const showLyrics = info.state === 'found' && !!lyricsText;
    const textW = Math.max(20, ww - PAD * 2 - 8);
    const key = textW + '|' + fontSize + '|' + lyricsText;
    if (showLyrics && key !== wrapKey) {
        wrapped = wrapLines(gr, lyricsText, fText, textW);
        wrapKey = key;
        clampScroll();
    } else if (!showLyrics) {
        wrapped = [];
        wrapKey = '';
    }

    const clipped = safePushClip(gr, 0, HEADER_H, ww, viewH);
    try {
        let y = HEADER_H + PAD - scrollY;
        const one = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
        if (showLyrics) {
            gr.GdiDrawText(info.title, fSong, THEME.textPrimary, PAD, y, textW, lineH, one);
            gr.GdiDrawText(info.artist, fArtist, THEME.accent, PAD, y + lineH, textW, lineH, one);
            y += lineH * 2 + scalePx(10);
            for (const line of wrapped) {
                if (y + lineH >= HEADER_H && y <= wh) gr.GdiDrawText(line, fText, THEME.textPrimary, PAD, y, textW, lineH, one);
                y += lineH;
            }
        } else {
            const [main, sub] = message();
            gr.GdiDrawText(main, fArtist, THEME.textSecondary, PAD, y, textW, lineH, one);
            if (sub) gr.GdiDrawText(sub, fArtist, THEME.textMuted, PAD, y + lineH, textW, lineH, one);
        }
    } finally {
        if (clipped) safePopClip(gr, clipped);
    }

    const totalH = contentHeight();
    if (showLyrics && totalH > viewH) {
        panelScroll.draw(gr, ww, HEADER_H, viewH, viewH, totalH, scrollY);
    }
}

function on_mouse_move(x, y) {
    if (panelScroll.move(x, y)) return;
    const hb = hitHeaderBtn(x, y);
    if (hb !== hotBtn) {
        hotBtn = hb;
        window.SetCursor(hb ? IDC_HAND : IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_leave() {
    panelScroll.up();
    downBtn = '';
    if (hotBtn) {
        hotBtn = '';
        window.SetCursor(IDC_ARROW);
        window.Repaint();
    }
}

function on_mouse_lbtn_down(x, y) {
    if (panelScroll.down(x, y)) return;
    downBtn = hitHeaderBtn(x, y);
    if (downBtn) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    if (panelScroll.up()) return;
    const was = downBtn;
    downBtn = '';
    if (!was) return;
    const now = hitHeaderBtn(x, y);
    if (was === now) {
        if (was === 'minus') adjustFontSize(-1);
        else if (was === 'plus') adjustFontSize(1);
    } else {
        window.Repaint();
    }
}

function on_mouse_wheel(step) {
    scrollY -= step * lineH * 3;
    clampScroll();
    window.Repaint();
}

function on_mouse_rbtn_up(x, y) {
    const has = info.state === 'found' && !!lyricsText;
    const m = FT_MENU.create();
    m.AppendMenuItem(has ? 0 : 1, 1, 'Copy Lyrics');
    m.AppendMenuItem(has ? 0 : 1, 2, 'Open Lyrics File');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(fontSize < FONT_MAX ? 0 : 1, 4, 'Increase Font Size (A+)');
    m.AppendMenuItem(fontSize > FONT_MIN ? 0 : 1, 5, 'Decrease Font Size (A-)');
    m.AppendMenuItem(fontSize !== 12 ? 0 : 1, 6, 'Reset Font Size');
    m.AppendMenuItem(0x800, 0, '');
    m.AppendMenuItem(0, 3, 'Configure Lyrics Panel...');
    m.show(x, y, '', (c) => {
    if (c === 1) {
        try { utils.SetClipboardText(lyricsText); } catch (e) {}
    } else if (c === 2) {
        try { utils.Run(info.path); } catch (e) {}
    } else if (c === 4) {
        adjustFontSize(1);
    } else if (c === 5) {
        adjustFontSize(-1);
    } else if (c === 6) {
        adjustFontSize(12 - fontSize);
    } else if (c === 3) {
        window.ShowConfigure();
    }
    });
    return true;
}

function on_notify_data(name, data) {
    if (name === 'footuner_theme_changed') { applyThemePreset(data, false); window.Repaint(); return; }
    if (name !== 'footuner_lyrics' || !data) return;
    let next;
    try { next = (typeof data === 'string') ? JSON.parse(data) : data; } catch (e) { return; }
    if (!next || !next.state) return;
    const sameSong = next.artist === info.artist && next.title === info.title;
    // A repeated "searching" for the song already on screen keeps its lyrics instead of blanking them
    if (sameSong && info.state === 'found' && next.state === 'searching') return;
    // Always pin unsynced radio lyrics cleanly to the top on every new song
    if (!sameSong) scrollY = 0;
    info = { state: next.state, artist: String(next.artist || ''), title: String(next.title || ''), path: String(next.path || '') };
    lyricsText = info.state === 'found' ? readLyricsFile(info.path) : '';
    wrapKey = '';
    window.Repaint();
}

// The Hero panel answers with the current song's lyrics state
try { window.NotifyOthers('footuner_lyrics_request', '1'); } catch (e) {}

// Overlay popup menus (see footuner_pro_menu.js)
FT_OVL.install({ name: 'lyrics', host: true });
