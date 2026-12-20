'use strict';

// FooTuner Pro x64 - Overlay popup menus (GDI drawn, no helper program)
//
// FT_MENU: same menu-building API as window.CreatePopupMenu() (AppendMenuItem, AppendMenuSeparator,
//          AppendTo, CheckMenuItem, CheckMenuRadioItem, TrackPopupMenu) plus an asynchronous
//          FT_MENU.show(menu, x, y, title, (id) => {...}) / menu.show(x, y, title, cb).
// FT_OVL:  the overlay engine. Every panel loads it and calls FT_OVL.install() at the end of its script.
//
// Where a menu is drawn:
//   1. Panel at least 200 x 120 px -> drawn inside the panel that asked, with the mouse pointer as top-left corner
//      (long menus scroll).
//   2. Panel too small (e.g. the 54 px header) -> drawn in a "host" panel that sits below it. user-data/settings.ini:
//        [menu] host=stations        ; directory menus (TuneIn, Live365, Icecast, ...)
//               host_main=history    ; the header menu button
//               offset_<panel>=N     ; optional: x position of that host panel relative to the header's left edge
//   3. No host panel present or it stops answering -> the standard Windows menu at (x, y).

const FT_MENU = (function () {
    const MF_GRAYED = 0x1;
    const MF_DISABLED = 0x2;
    const MF_CHECKED = 0x8;
    const MF_MENUBARBREAK = 0x20;
    const MF_SEPARATOR = 0x800;
    const ACK_TIMEOUT_MS = 500;
    const pending = {};
    const hosts = {};
    let seq = 0;

    function toNative(m) {
        const nm = window.CreatePopupMenu();
        m._items.forEach((it) => {
            if (it.sub) {
                toNative(it.sub).AppendTo(nm, it.flags, it.text);
            } else if (it.flags & MF_SEPARATOR) {
                nm.AppendMenuItem(MF_SEPARATOR, 0, 0);
            } else {
                nm.AppendMenuItem(it.flags, it.id, it.text);
            }
        });
        if (m._radio) nm.CheckMenuRadioItem(m._radio[0], m._radio[1], m._radio[2]);
        return nm;
    }

    function plainText(s) {
        // Native menus use & for mnemonics (&& = literal &); the overlay does not.
        return String(s == null ? '' : s).replace(/&&/g, '\u0001').replace(/&/g, '').replace(/\u0001/g, '&').replace(/\t/g, '   ').replace(/[\r\n]+/g, ' ');
    }

    function toTree(m, clickOnly) {
        const click = !!(clickOnly || m.clickSubmenus);
        const out = [];
        m._items.forEach((it) => {
            if (it.sub) {
                const label = plainText(it.text);
                const node = { label: label, sub: { items: toTree(it.sub, click) }, disabled: !!(it.flags & (MF_GRAYED | MF_DISABLED)) };
                if (click) node.click = true;
                out.push(node);
            } else if (it.flags & MF_SEPARATOR) {
                if (out.length && !out[out.length - 1].sep) out.push({ sep: true });
            } else {
                const label = plainText(it.text);
                // "(+)" rows only existed to start a new column in native menus.
                if ((it.flags & MF_MENUBARBREAK) && label.trim() === '(+)') return;
                out.push({
                    label: label,
                    id: it.id,
                    checked: !!(it.flags & MF_CHECKED) || !!it.radio,
                    radio: !!it.radio,
                    disabled: !!(it.flags & (MF_GRAYED | MF_DISABLED)),
                });
            }
        });
        while (out.length && out[out.length - 1].sep) out.pop();
        return out;
    }

    function finish(token, id) {
        const entry = pending[token];
        if (!entry || entry.done) return;
        entry.done = true;
        if (entry.timer) { try { clearTimeout(entry.timer); } catch (e) {} }
        delete pending[token];
        try { entry.cb(id | 0); } catch (e) { console.log('FooTuner menu callback error:', String(e)); }
    }

    function candidates(title) {
        const main = (title === 'FooTuner');
        let pref = main ? 'history' : 'stations';
        try {
            const v = String(utils.ReadINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'menu', main ? 'host_main' : 'host', pref) || pref).toLowerCase();
            if (v) pref = v;
        } catch (e) {}
        // The header menu button is at the far right, so only right-column tabs (History, Lyrics, Artist, Console) may
        // host it (else native at the button). Directory buttons are on the left and never use the Lyrics / Artist tabs.
        const fallback = main ? ['history', 'lyrics', 'artist', 'console'] : ['stations', 'hero', 'history'];
        return [pref].concat(fallback).filter((n, i, all) => hosts[n] && all.indexOf(n) === i);
    }

    // Saved in settings.ini ([menu] overlay=0 turns overlays off); cache briefly to avoid disk INI reads on every open.
    let _overlayCache = null;
    let _overlayStamp = 0;
    function overlayEnabled() {
        const now = Date.now();
        if (_overlayCache !== null && (now - _overlayStamp) < 5000) return _overlayCache;
        try { _overlayCache = String(utils.ReadINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'menu', 'overlay', '1')) !== '0'; } catch (e) { _overlayCache = true; }
        _overlayStamp = now;
        return _overlayCache;
    }

    function setOverlayEnabled(on) {
        _overlayCache = !!on;
        _overlayStamp = Date.now();
        try { utils.WriteINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'menu', 'overlay', on ? '1' : '0'); } catch (e) {}
    }

    function show(menu, x, y, title, cb) {
        const token = 'm' + (++seq) + '_' + Date.now();
        const entry = { cb: cb, done: false, remote: false, acked: false, timer: null };
        pending[token] = entry;
        const useNative = () => {
            if (entry.done) return;
            let id = 0;
            try { id = toNative(menu).TrackPopupMenu(x | 0, y | 0) | 0; } catch (e) {}
            finish(token, id);
        };
        if (!overlayEnabled()) { useNative(); return; }
        let tree;
        try { tree = toTree(menu); } catch (e) { useNative(); return; }

        const fit = !!menu.fitPanel && FT_OVL.canFit();
        if (fit || FT_OVL.canLocal()) {
            try {
                FT_OVL.openLocal(tree, title || '', x | 0, y | 0, (id) => finish(token, id), fit);
                return;
            } catch (e) { console.log('FooTuner overlay menu error:', String(e)); }
        }
        const cands = candidates(title);
        if (cands.length) {
            entry.remote = true;
            // Try each host in turn: a host that is hidden (inactive tab) or silent is skipped.
            const attempt = (i) => {
                if (entry.done) return;
                if (entry.timer) { try { clearTimeout(entry.timer); } catch (e) {} entry.timer = null; }
                if (i >= cands.length) { useNative(); return; }
                entry.acked = false;
                entry.next = () => attempt(i + 1);
                try {
                    window.NotifyOthers('footuner_menu_open', JSON.stringify({ token: token, host: cands[i], ax: x | 0, hw: window.Width, title: title || 'Menu', items: tree }));
                } catch (e) { attempt(i + 1); return; }
                entry.timer = setTimeout(() => { if (!entry.acked && !entry.done) attempt(i + 1); }, ACK_TIMEOUT_MS);
            };
            attempt(0);
            return;
        }
        useNative();
    }

    // Close any menu this panel has open in a host panel (called on clicks in this panel).
    function cancelRemote() {
        Object.keys(pending).forEach((token) => {
            if (pending[token].remote) {
                try { window.NotifyOthers('footuner_menu_cancel', token); } catch (e) {}
                finish(token, 0);
            }
        });
    }

    // Returns true when the message belonged to the menu system.
    function onNotify(name, info) {
        if (name === 'footuner_menu_ready') { hosts[String(info)] = true; return true; }
        if (name === 'footuner_menu_ack') {
            const e = pending[String(info)];
            if (e) e.acked = true;
            return true;
        }
        if (name === 'footuner_menu_nack') {
            const e = pending[String(info)];
            if (e && !e.done && e.next) e.next();
            return true;
        }
        if (name === 'footuner_menu_result') {
            let d = null;
            try { d = JSON.parse(String(info)); } catch (e) {}
            if (d && d.token) {
                const e = pending[d.token];
                if (e) e.acked = true;
                finish(d.token, d.id);
            }
            return true;
        }
        return false;
    }

    function create() {
        const items = [];
        const menu = {
            _items: items,
            _radio: null,
            // true: submenus open and close on click only, never on hover.
            clickSubmenus: false,
            // true: draw inside this panel even when it is short, with tighter rows.
            fitPanel: false,
            AppendMenuItem(flags, id, text) {
                items.push({ flags: flags | 0, id: id | 0, text: String(text == null ? '' : text), radio: false });
            },
            AppendMenuSeparator() {
                items.push({ flags: MF_SEPARATOR, id: 0, text: '', radio: false });
            },
            AppendTo(parent, flags, text) {
                if (parent && parent._items) parent._items.push({ flags: flags | 0, sub: menu, text: String(text == null ? '' : text) });
            },
            CheckMenuItem(id, check) {
                items.forEach((it) => {
                    if (!it.sub && it.id === id) it.flags = check ? (it.flags | MF_CHECKED) : (it.flags & ~MF_CHECKED);
                });
            },
            CheckMenuRadioItem(first, last, selected) {
                menu._radio = [first, last, selected];
                items.forEach((it) => {
                    if (!it.sub && it.id >= first && it.id <= last) it.radio = (it.id === selected);
                });
            },
            // Synchronous standard Windows menu (use show() for the overlay).
            TrackPopupMenu(x, y) {
                return toNative(menu).TrackPopupMenu(x, y);
            },
            show(x, y, title, cb) {
                show(menu, x, y, title, cb);
            },
        };
        return menu;
    }

    return { create, show, candidates, cancelRemote, onNotify, toTree, overlayEnabled, setOverlayEnabled };
})();

const FT_OVL = (function () {
    const DT_LEFT = 0, DT_RIGHT = 2, DT_VCENTER = 4, DT_SINGLELINE = 0x20, DT_NOPREFIX = 0x800, DT_END_ELLIPSIS = 0x8000;
    const TEXT_FLAGS = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
    const HOVER_OPEN_MS = 260;

    const st = {
        open: false, levels: [], cb: null, token: null, remote: false,
        host: false, name: '', hoverTimer: null, pollTimer: null, inside: false, mx: -1, my: -1,
    };
    let fN = null;
    let fB = null;

    const S = (n) => FT_PRO.scalePx(n);
    const W = () => window.Width;
    const H = () => window.Height;

    function fonts() {
        if (!fN) { fN = FT_PRO.makeFont(11, false); fB = FT_PRO.makeFont(11, true); }
    }

    // Draw inside the asking panel whenever it is big enough for a few rows (longer menus scroll).
    function canLocal() {
        return W() >= S(200) && H() >= S(120);
    }

    function measurer() {
        let img = null, g = null;
        try { img = gdi.CreateImage(1, 1); g = img.GetGraphics(); } catch (e) { g = null; }
        return {
            width(s, bold) {
                if (g) { try { return Math.ceil(g.CalcTextWidth(String(s), bold ? fB : fN)); } catch (e) {} }
                return Math.ceil(String(s).length * S(7));
            },
            done() { try { if (img && g) img.ReleaseGraphics(g); } catch (e) {} },
        };
    }

    // JSplitter rejects corner radii larger than half the width/height, so always clamp them.
    function fillRR(gr, x, y, w, h, arc, col) {
        w = Math.round(w); h = Math.round(h);
        if (w < 1 || h < 1) return;
        const a = Math.max(1, Math.min(Math.round(arc), Math.floor(Math.min(w, h) / 2)));
        gr.FillRoundRect(Math.round(x), Math.round(y), w, h, a, a, col);
    }

    function drawRR(gr, x, y, w, h, arc, lineW, col) {
        w = Math.round(w); h = Math.round(h);
        if (w < 2 || h < 2) return;
        const a = Math.max(1, Math.min(Math.round(arc), Math.floor(Math.min(w, h) / 2)));
        gr.DrawRoundRect(Math.round(x), Math.round(y), w, h, a, a, lineW, col);
    }

    function canFit() {
        return W() >= S(200) && H() >= S(60);
    }

    function rowH(it, lv) {
        if (it.sep) return lv && lv.sepPx ? lv.sepPx : S(9);
        return lv && lv.rowPx ? lv.rowPx : S(26);
    }

    // flip: the pointer is the menu's top-left corner; only when there is no room is it opened to the left / above the pointer.
    function buildLevel(items, title, x, y, flip, fit) {
        fonts();
        const m = measurer();
        const padX = S(12), checkW = S(22), arrowW = S(18), pad = fit ? S(3) : S(4);
        const head = title ? S(30) : 0;
        let textMax = title ? m.width(title, true) + 2 * padX : 0;
        let contentH = 0;
        // Short panel: shrink the rows just enough for the whole menu to fit (never below a readable size).
        const size = { rowPx: 0, sepPx: 0 };
        if (fit) {
            const seps = items.filter((it) => it.sep).length;
            const rows = Math.max(1, items.length - seps);
            size.sepPx = S(5);
            size.rowPx = Math.max(S(18), Math.min(S(28), Math.floor((H() - S(8) - head - 2 * pad - seps * size.sepPx) / rows)));
        }
        items.forEach((it) => {
            contentH += rowH(it, size);
            if (it.sep) return;
            textMax = Math.max(textMax, m.width(it.label) + checkW + padX + (it.sub ? arrowW : 0) + (it.sub ? 0 : S(8)));
        });
        m.done();
        const w = Math.max(S(190), Math.min(S(560), W() - S(16), textMax + padX));
        const avail = fit ? H() - S(8) - head - 2 * pad : Math.max(S(28) * 3, H() - S(16) - head - 2 * pad);
        const viewH = Math.min(contentH, avail);
        const h = head + viewH + 2 * pad;
        let px = x, py = y;
        if (flip) {
            if (px + w > W() - S(4)) px = x - w;
            if (py + h > H() - S(4)) py = y - h;
        }
        const lx = Math.max(S(4), Math.min(W() - w - S(4), px));
        const ly = Math.max(S(4), Math.min(H() - h - S(4), py));
        return { items: items, title: title || '', x: lx, y: ly, w: w, h: h, head: head, pad: pad, padX: padX, checkW: checkW,
            contentH: contentH, viewH: viewH, top: 0, hover: -1, rowPx: size.rowPx, sepPx: size.sepPx };
    }

    function visibleRows(lv) {
        const out = [];
        let y = 0;
        for (let i = lv.top; i < lv.items.length; i++) {
            const rh = rowH(lv.items[i], lv);
            if (y + rh > lv.viewH && out.length) break;
            out.push({ i: i, y: y, h: rh });
            y += rh;
        }
        return out;
    }

    function maxTop(lv) {
        let y = 0, top = lv.items.length;
        while (top > 0) {
            const rh = rowH(lv.items[top - 1], lv);
            if (y + rh > lv.viewH) break;
            y += rh; top--;
        }
        return top;
    }

    function clearTimers() {
        if (st.hoverTimer) { try { clearTimeout(st.hoverTimer); } catch (e) {} st.hoverTimer = null; }
        if (st.pollTimer) { try { clearTimeout(st.pollTimer); } catch (e) {} st.pollTimer = null; }
    }

    function keyDown(vk) {
        try { return !!utils.IsKeyPressed(vk); } catch (e) { return false; }
    }

    function escape() {
        if (st.levels.length > 1) { st.levels.length -= 1; window.Repaint(); } else close(0);
    }

    // Panels only receive key / click events while they have focus or the pointer is over them. Menus need
    // Esc and click-away to work everywhere, so poll the global key / button state while a menu is open.
    function startPoll() {
        if (st.pollTimer) { try { clearTimeout(st.pollTimer); } catch (e) {} }
        let prevEsc = keyDown(0x1B);
        let prevBtn = keyDown(0x01) || keyDown(0x02) || keyDown(0x04);
        const tick = () => {
            st.pollTimer = null;
            if (!st.open) return;
            const esc = keyDown(0x1B);
            if (esc && !prevEsc) { prevEsc = esc; escape(); if (!st.open) return; }
            prevEsc = esc;
            const btn = keyDown(0x01) || keyDown(0x02) || keyDown(0x04);
            if (btn && !prevBtn && !st.inside) { close(0); return; }
            prevBtn = btn;
            st.pollTimer = setTimeout(tick, 40);
        };
        st.pollTimer = setTimeout(tick, 40);
    }

    function close(id, silent) {
        menuGrab = null;
        if (!st.open) return;
        const cb = st.cb, token = st.token, remote = st.remote;
        st.open = false; st.levels = []; st.cb = null; st.token = null; st.remote = false;
        clearTimers();
        window.Repaint();
        if (remote) {
            if (!silent) { try { window.NotifyOthers('footuner_menu_result', JSON.stringify({ token: token, id: id | 0 })); } catch (e) {} }
        } else if (cb) {
            try { cb(id | 0); } catch (e) { console.log('FooTuner overlay callback error:', String(e)); }
        }
    }

    function openLocal(items, title, x, y, cb, fit) {
        if (st.open) close(0);
        st.remote = false; st.cb = cb; st.token = null;
        st.levels = [buildLevel(items, title, x, y, true, fit)];
        st.open = true;
        st.inside = true;
        st.mx = x; st.my = y;
        startPoll();
        window.Repaint();
    }

    // x position of this panel's left edge relative to the header's left edge (the clicked button's coordinates).
    function hostOffset(hw) {
        try {
            const v = String(utils.ReadINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'menu', 'offset_' + st.name, '') || '');
            if (v !== '' && !isNaN(Number(v))) return Number(v);
        } catch (e) {}
        if (!(hw > 0)) return 0;
        if (st.name === 'stations') return 0;                       // left column
        if (st.name === 'hero') return Math.round((hw - W()) / 2);  // middle column
        return Math.max(0, hw - W());                               // right-hand column
    }

    function openRemote(d) {
        if (typeof window.IsVisible === 'boolean' && !window.IsVisible) {
            try { window.NotifyOthers('footuner_menu_nack', String(d.token)); } catch (e) {}
            return;
        }
        if (st.open) close(0);
        st.remote = true; st.cb = null; st.token = d.token;
        st.levels = [buildLevel(d.items || [], d.title || 'Menu', (d.ax | 0) - hostOffset(d.hw | 0), S(4), true)];
        st.open = true;
        st.inside = false;
        st.mx = -1; st.my = -1;
        try { window.NotifyOthers('footuner_menu_ack', String(d.token)); } catch (e) {}
        startPoll();
        window.Repaint();
    }

    function openSub(l, idx) {
        const lv = st.levels[l];
        const it = lv && lv.items[idx];
        if (!it || !it.sub || it.disabled) return;
        st.levels.length = l + 1;
        const rows = visibleRows(lv);
        const r = rows.filter((q) => q.i === idx)[0];
        const ry = lv.y + lv.head + lv.pad + (r ? r.y : 0) - lv.pad;
        const sub = buildLevel(it.sub.items || [], '', lv.x + lv.w - S(2), ry);
        sub.parentIdx = idx;
        if (sub.x + sub.w > W() - S(8) || sub.x < lv.x + lv.w - S(2)) {
            sub.x = Math.max(S(4), lv.x - sub.w + S(2));
        }
        st.levels.push(sub);
        window.Repaint();
    }

    function hit(x, y) {
        for (let l = st.levels.length - 1; l >= 0; l--) {
            const lv = st.levels[l];
            if (x < lv.x || x > lv.x + lv.w || y < lv.y || y > lv.y + lv.h) continue;
            const ry = y - lv.y - lv.head - lv.pad;
            let idx = -1;
            if (ry >= 0 && ry < lv.viewH) {
                const rows = visibleRows(lv);
                for (let k = 0; k < rows.length; k++) {
                    if (ry >= rows[k].y && ry < rows[k].y + rows[k].h) { idx = rows[k].i; break; }
                }
            }
            return { l: l, idx: idx };
        }
        return null;
    }

    function paint(gr) {
        if (!st.open) return;
        fonts();
        const T = FT_PRO.THEME;
        gr.SetSmoothingMode(2);
        for (let l = 0; l < st.levels.length; l++) {
            const lv = st.levels[l];
            const x = lv.x, y = lv.y, w = lv.w, h = lv.h, arc = S(6);
            const rowRule = (typeof FT_PRO.withAlpha === 'function') ? FT_PRO.withAlpha(T.borderSoft, 120) : T.borderSoft;
            const hotFill = T.surfaceActive || T.surface3;
            fillRR(gr, x + S(2), y + S(3), w, h, arc, 0x66000000);
            fillRR(gr, x, y, w, h, arc, T.surface2);
            if (lv.head) {
                gr.FillSolidRect(x + 1, y + 1, Math.max(1, w - 2), lv.head - 1, T.surface3);
                gr.GdiDrawText(lv.title, fB, T.textPrimary, x + lv.padX, y + S(1), w - 2 * lv.padX, lv.head - S(2), TEXT_FLAGS);
                gr.FillSolidRect(x + 1, y + lv.head - 1, Math.max(1, w - 2), 1, T.border);
            }
            drawRR(gr, x, y, w, h, arc, 1, T.border);
            const rows = visibleRows(lv);
            const baseY = y + lv.head + lv.pad;
            for (let k = 0; k < rows.length; k++) {
                const it = lv.items[rows[k].i];
                const ry = baseY + rows[k].y, rh = rows[k].h;
                if (it.sep) { gr.FillSolidRect(x + S(8), ry + Math.floor(rh / 2), w - S(16), 1, T.border); continue; }
                const hot = (rows[k].i === lv.hover) && !it.disabled;
                const open = it.sub && st.levels[l + 1] && st.levels[l + 1].parentIdx === rows[k].i;
                if (hot || open) {
                    gr.FillSolidRect(x + S(4), ry + 1, Math.max(1, w - S(8)), Math.max(1, rh - 2), hotFill);
                    if (typeof gr.DrawRect === 'function') {
                        gr.DrawRect(x + S(4), ry + 1, Math.max(1, w - S(8) - 1), Math.max(1, rh - 3), 1, T.border);
                    }
                    gr.FillSolidRect(x + S(4), ry + 1, 3, Math.max(1, rh - 2), T.accent);
                } else {
                    const nextIt = (k + 1 < rows.length) ? lv.items[rows[k + 1].i] : null;
                    if (nextIt && !nextIt.sep) {
                        gr.FillSolidRect(x + S(10), ry + rh - 1, Math.max(1, w - S(20)), 1, rowRule);
                    }
                }
                const col = it.disabled ? T.textMuted : ((hot || open) ? T.textPrimary : (T.textSecondary || T.textPrimary));
                if (it.checked) {
                    const cx = x + S(14), cy = ry + Math.floor(rh / 2);
                    if (it.radio) {
                        fillRR(gr, cx - S(3), cy - S(3), S(6), S(6), S(3), T.accent);
                    } else {
                        gr.DrawLine(cx - S(4), cy, cx - S(1), cy + S(3), 1.6, T.accent);
                        gr.DrawLine(cx - S(1), cy + S(3), cx + S(5), cy - S(3), 1.6, T.accent);
                    }
                }
                const arrow = it.sub ? S(20) : 0;
                gr.GdiDrawText(it.label, fN, col, x + lv.checkW + S(6), ry, w - lv.checkW - S(6) - lv.padX - arrow, rh, TEXT_FLAGS);
                if (it.sub) {
                    const ax = x + w - S(16), ay = ry + Math.floor(rh / 2);
                    gr.DrawLine(ax - S(2), ay - S(4), ax + S(2), ay, 1.5, col);
                    gr.DrawLine(ax + S(2), ay, ax - S(2), ay + S(4), 1.5, col);
                }
            }
            const bar = menuTrack(lv);
            if (bar) fillRR(gr, x + w - S(6), bar.y, S(3), bar.size, S(2), menuGrab && menuGrab.lv === lv ? T.accent : T.textMuted);
        }
    }

    let menuGrab = null;
    function menuTrack(lv) {
        if (lv.contentH <= lv.viewH || lv.viewH < 4) return null;
        const top = lv.y + lv.head + lv.pad;
        const size = Math.min(lv.viewH - 1, Math.max(S(18), Math.floor(lv.viewH * lv.viewH / lv.contentH)));
        const travel = lv.viewH - size;
        return { top, size, travel, y: top + Math.round(travel * lv.top / Math.max(1, maxTop(lv))) };
    }

    function menuDown(x, y) {
        menuGrab = null;
        const h = hit(x, y);
        if (!h) return;
        const lv = st.levels[h.l], bar = menuTrack(lv);
        if (!bar || x < lv.x + lv.w - S(11) || y < bar.top || y >= bar.top + lv.viewH) return;
        if (st.hoverTimer) { clearTimeout(st.hoverTimer); st.hoverTimer = null; }
        st.levels.length = h.l + 1;
        lv.hover = -1;
        menuGrab = { lv, bar, offset: y - bar.y };
        if (y < bar.y || y >= bar.y + bar.size) {
            const page = Math.max(1, visibleRows(lv).length - 1);
            lv.top = Math.max(0, Math.min(maxTop(lv), lv.top + (y < bar.y ? -page : page)));
            menuGrab.offset = null;
        }
        window.Repaint();
    }

    function armHover(l, idx) {
        if (st.hoverTimer) { try { clearTimeout(st.hoverTimer); } catch (e) {} st.hoverTimer = null; }
        st.hoverTimer = setTimeout(() => {
            st.hoverTimer = null;
            if (!st.open || !st.levels[l]) return;
            const it = st.levels[l].items[idx];
            if (st.levels[l].hover !== idx) return;
            if (st.levels.length > l + 1) st.levels.length = l + 1;
            if (it && it.sub && !it.disabled) openSub(l, idx);
            window.Repaint();
        }, HOVER_OPEN_MS);
    }

    function clickOpened(l) {
        const parent = st.levels[l - 1], child = st.levels[l];
        const it = parent && child && parent.items[child.parentIdx];
        return !!(it && it.click);
    }

    function onMove(x, y) {
        if (menuGrab) {
            const { lv, bar, offset } = menuGrab;
            if (offset !== null) {
                const next = Math.round((y - bar.top - offset) * maxTop(lv) / bar.travel);
                lv.top = Math.max(0, Math.min(maxTop(lv), next));
                window.Repaint();
            }
            return;
        }
        st.inside = true;
        st.mx = x; st.my = y;
        const h = hit(x, y);
        if (!h) {
            const top = st.levels[st.levels.length - 1];
            if (top.hover !== -1 && st.levels.length === 1) { top.hover = -1; window.Repaint(); }
            return;
        }
        const lv = st.levels[h.l];
        if (h.idx < 0 || lv.items[h.idx].sep) return;
        if (lv.hover !== h.idx) {
            lv.hover = h.idx;
            const it = lv.items[h.idx];
            const deeper = st.levels.length > h.l + 1;
            // Click-only submenus: hovering neither opens one nor closes the one that is open.
            if (!it.click && !(deeper && clickOpened(h.l + 1))) {
                if ((it.sub && !it.disabled) || deeper) armHover(h.l, h.idx);
            }
            window.Repaint();
        }
    }

    function selectItem(l, idx) {
        const it = st.levels[l].items[idx];
        if (!it || it.sep || it.disabled) return;
        if (it.sub) {
            const next = st.levels[l + 1];
            // A second click on an open click-only submenu's row closes it.
            if (it.click && next && next.parentIdx === idx) { st.levels.length = l + 1; window.Repaint(); return; }
            openSub(l, idx);
            return;
        }
        close(it.id);
    }

    function onUp(x, y) {
        if (menuGrab) { menuGrab = null; window.Repaint(); return; }
        const h = hit(x, y);
        if (!h) { close(0); return; }
        if (h.idx >= 0) selectItem(h.l, h.idx);
    }

    function onWheel(step) {
        let l = st.levels.length - 1;
        // A click-opened submenu stays put, so scroll whichever list is under the pointer.
        const h = hit(st.mx, st.my);
        if (h && h.l < l && clickOpened(h.l + 1)) { l = h.l; st.levels.length = l + 1; window.Repaint(); }
        const lv = st.levels[l];
        if (!lv || lv.contentH <= lv.viewH) return;
        lv.top = Math.max(0, Math.min(maxTop(lv), lv.top - (step > 0 ? 3 : -3)));
        lv.hover = -1;
        window.Repaint();
    }

    function onLeave() {
        menuGrab = null;
        st.inside = false;
    }

    function moveHover(lv, dir) {
        const n = lv.items.length;
        let i = lv.hover;
        for (let k = 0; k < n; k++) {
            i = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
            const it = lv.items[i];
            if (!it.sep && !it.disabled) {
                lv.hover = i;
                const mt = maxTop(lv);
                if (i < lv.top) lv.top = i;
                else {
                    const rows = visibleRows(lv);
                    if (!rows.some((r) => r.i === i)) lv.top = Math.min(mt, i - rows.length + 1 > 0 ? i - rows.length + 1 : i);
                }
                window.Repaint();
                return;
            }
        }
    }

    function onKey(vkey) {
        const l = st.levels.length - 1;
        const lv = st.levels[l];
        if (vkey === 27) escape();
        else if (vkey === 40) moveHover(lv, 1);
        else if (vkey === 38) moveHover(lv, -1);
        else if (vkey === 36) { lv.hover = -1; moveHover(lv, 1); }
        else if (vkey === 35) { lv.hover = -1; moveHover(lv, -1); }
        else if (vkey === 34) { for (let k = 0; k < 8; k++) moveHover(lv, 1); }
        else if (vkey === 33) { for (let k = 0; k < 8; k++) moveHover(lv, -1); }
        else if (vkey === 37) { if (l > 0) { st.levels.length = l; window.Repaint(); } }
        else if (vkey === 39) {
            const it = lv.items[lv.hover];
            if (it && it.sub && !it.disabled) { openSub(l, lv.hover); if (st.levels[l + 1]) moveHover(st.levels[l + 1], 1); }
        }
        else if (vkey === 13 || vkey === 32) { if (lv.hover >= 0) selectItem(l, lv.hover); }
    }

    function onNotify(name, info) {
        if (FT_PROMPT.onNotify(name, info) || FT_MENU.onNotify(name, info)) return;
        if (name === 'footuner_menu_hello') {
            if (st.host) { try { window.NotifyOthers('footuner_menu_ready', st.name); } catch (e) {} }
        } else if (name === 'footuner_menu_open') {
            if (!st.host) return;
            let d = null;
            try { d = JSON.parse(String(info)); } catch (e) {}
            if (d && d.host === st.name) openRemote(d);
        } else if (name === 'footuner_menu_cancel') {
            if (st.open && st.remote && st.token === String(info)) close(0, true);
        }
    }

    // Wrap the panel's mouse / paint callbacks. Call once, at the end of each panel script.
    function install(opts) {
        opts = opts || {};
        st.name = opts.name || '';
        st.host = !!opts.host;
        const g = Function('return this')();
        const wrap = (name, make) => {
            const orig = g[name];
            g[name] = make(typeof orig === 'function' ? orig : null);
        };
        wrap('on_paint', (o) => function () { if (o) o.apply(this, arguments); paint(arguments[0]); });
        wrap('on_mouse_move', (o) => function (x, y) { if (st.open) { onMove(x, y); return; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_mouse_leave', (o) => function () { if (st.open) { onLeave(); return; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_mouse_lbtn_down', (o) => function (x, y) { if (st.open) { menuDown(x, y); return; } FT_MENU.cancelRemote(); return o ? o.apply(this, arguments) : undefined; });
        wrap('on_mouse_lbtn_up', (o) => function (x, y) { if (st.open) { onUp(x, y); return; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_mouse_rbtn_up', (o) => function (x, y) { if (st.open) { close(0); return true; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_mouse_wheel', (o) => function (step) { if (st.open) { onWheel(step); return; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_key_down', (o) => function (vkey) { if (st.open) { onKey(vkey); return; } return o ? o.apply(this, arguments) : undefined; });
        wrap('on_size', (o) => function () { if (st.open) close(0); return o ? o.apply(this, arguments) : undefined; });
        wrap('on_focus', (o) => function (focused) { if (st.open && !st.remote && !focused) close(0); return o ? o.apply(this, arguments) : undefined; });
        wrap('on_notify_data', (o) => function (name) {
            if (typeof name === 'string' && name.indexOf('footuner_menu_') === 0) { onNotify(name, arguments[1]); return; }
            return o ? o.apply(this, arguments) : undefined;
        });
        if (st.host) { try { window.NotifyOthers('footuner_menu_ready', st.name); } catch (e) {} }
        try { window.NotifyOthers('footuner_menu_hello', '1'); } catch (e) {}
        FT_PROMPT.install(st.name, st.host);
    }

    return { install, canLocal, canFit, openLocal, isOpen: () => st.open };
})();

// FT_PROMPT: themed one-line text popup. FT_PROMPT.ask({ title, label, ok, x, pattern, error }, (text) => {...}).
// Drawn in the asking panel when it is big enough, otherwise in a host panel. Standard input box when overlay
// menus are off or no panel can draw it. The callback is only called when the text is confirmed.
const FT_PROMPT = (function () {
    const PRE = 'footuner_menu_prompt_';
    const FMT = 4 | 0x20 | 0x800;           // DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX
    const CENTER = 1;
    let name = '', isHost = false, seq = 0;
    let view = null;                        // popup drawn by this panel
    let ask_ = null;                        // request made by this panel
    let blink = null, oldDlgCode = 0;
    let fPrompt = null, fPromptBold = null;

    const S = (n) => FT_PRO.scalePx(n);
    const fits = () => window.Width >= S(260) && window.Height >= S(190);
    const send = (n, d) => { try { window.NotifyOthers(PRE + n, JSON.stringify(d)); } catch (e) {} };
    const clean = (s, multi) => String(s || '').replace(/[\r\n\t]+/g, multi ? ' ' : '').replace(/"/g, '').trim();

    // Take every key while typing, so foobar2000 shortcuts do not react to the letters.
    function grabKeys(on) {
        try {
            if (on) { oldDlgCode = window.DlgCode || 0; window.DlgCode = 4; } else window.DlgCode = oldDlgCode;
        } catch (e) {}
    }

    function tick() {
        if (!view) return;
        view.caret = !view.caret;
        window.Repaint();
        blink = setTimeout(tick, 530);
    }

    function openView(d, done) {
        closeView(null);
        view = { d: d, text: '', error: '', caret: true, done: done, hot: '' };
        grabKeys(true);
        blink = setTimeout(tick, 530);
        window.Repaint();
    }

    // value: confirmed text, or null when cancelled.
    function closeView(value) {
        if (!view) return;
        const done = view.done;
        view = null;
        if (blink) { try { clearTimeout(blink); } catch (e) {} blink = null; }
        grabKeys(false);
        window.Repaint();
        done(value);
    }

    function submit() {
        const value = clean(view.text, !!(view.d && view.d.multi));
        if (!value) return;
        if (view.d.pattern && !new RegExp(view.d.pattern, 'i').test(value)) {
            view.error = view.d.error || 'Invalid value';
            window.Repaint();
            return;
        }
        closeView(value);
    }

    function type(s) {
        view.text += s;
        view.error = '';
        view.caret = true;
        window.Repaint();
    }

    function paste() {
        let clip = '';
        try { clip = clean(utils.GetClipboardText(), !!(view && view.d && view.d.multi)); } catch (e) {}
        if (clip) type(clip);
    }

    function key(vkey, ctrl) {
        if (vkey === 27) closeView(null);
        else if (vkey === 13) submit();
        else if (vkey === 8) { view.text = ctrl ? '' : view.text.slice(0, -1); type(''); }
        else if (ctrl && vkey === 86) paste();
    }

    function layout() {
        const w = Math.min(S(460), window.Width - S(16)), h = S(172);
        const x = Math.max(S(8), Math.min(window.Width - w - S(8), view.d.ax | 0));
        const y = S(8), pad = S(14), bw = S(78), bh = S(28), by = y + h - pad - bh;
        return {
            x: x, y: y, w: w, h: h, pad: pad,
            field: { x: x + pad, y: y + S(62), w: w - 2 * pad, h: S(32) },
            paste: { x: x + pad, y: by, w: bw, h: bh },
            cancel: { x: x + w - pad - 2 * bw - S(8), y: by, w: bw, h: bh },
            ok: { x: x + w - pad - bw, y: by, w: bw, h: bh },
        };
    }

    function paint(gr) {
        if (!view) return;
        if (!fPrompt) { fPrompt = FT_PRO.makeFont(11, false); fPromptBold = FT_PRO.makeFont(11, true); }
        const T = FT_PRO.THEME, L = layout(), f = fPrompt, fb_ = fPromptBold;
        const box = (r, fill, line) => {
            gr.FillRoundRect(r.x, r.y, r.w, r.h, S(5), S(5), fill);
            gr.DrawRoundRect(r.x, r.y, r.w, r.h, S(5), S(5), 1, line);
        };
        gr.SetSmoothingMode(2);
        box(L, T.surface2, T.border);
        gr.GdiDrawText(view.d.title, fb_, T.textPrimary, L.x + L.pad, L.y + S(8), L.w - 2 * L.pad, S(24), FMT);
        gr.GdiDrawText(view.d.label, f, T.textSecondary, L.x + L.pad, L.y + S(36), L.w - 2 * L.pad, S(22), FMT | 0x8000);
        const F = L.field;
        box(F, T.canvas, view.error ? T.amber : T.accent);
        // Show the end of long text, where typing happens (cap before measuring so 200+ pasted URLs stay instant).
        const room = F.w - S(20);
        let shown = view.text.length > 160 ? view.text.slice(-160) : view.text;
        while (shown.length > 1 && gr.CalcTextWidth(shown, f) > room) shown = shown.slice(1);
        gr.GdiDrawText(shown, f, T.textPrimary, F.x + S(8), F.y, F.w - S(12), F.h, FMT);
        if (view.caret) {
            const cx = F.x + S(8) + (shown ? Math.ceil(gr.CalcTextWidth(shown, f)) : 0) + 1;
            gr.FillSolidRect(cx, F.y + S(7), 1, F.h - S(14), T.textPrimary);
        }
        if (view.error) gr.GdiDrawText(view.error, f, T.amber, F.x, F.y + F.h + S(2), F.w, S(20), FMT | 0x8000);
        [['paste', 'Paste'], ['cancel', 'Cancel'], ['ok', view.d.ok || 'OK']].forEach((b) => {
            box(L[b[0]], view.hot === b[0] ? T.surface3 : T.surface2, b[0] === 'ok' ? T.accent : T.border);
            gr.GdiDrawText(b[1], b[0] === 'ok' ? fb_ : f, T.textPrimary, L[b[0]].x, L[b[0]].y, L[b[0]].w, L[b[0]].h, FMT | CENTER);
        });
    }

    function buttonAt(x, y) {
        const L = layout();
        return ['paste', 'cancel', 'ok'].filter((k) => x >= L[k].x && x <= L[k].x + L[k].w && y >= L[k].y && y <= L[k].y + L[k].h)[0] || '';
    }

    function click(x, y) {
        const b = buttonAt(x, y);
        if (b === 'paste') paste();
        else if (b === 'cancel') closeView(null);
        else if (b === 'ok') submit();
    }

    function native(o, cb) {
        let v = '';
        try { v = utils.InputBox(window.ID, o.label, o.title, '', true); } catch (e) { return; }
        v = clean(v, !!o.multi);
        if (v) cb(v);
    }

    function finish(value) {
        const a = ask_;
        ask_ = null;
        if (!a) return;
        if (a.timer) { try { clearTimeout(a.timer); } catch (e) {} }
        if (a.remote) grabKeys(false);
        if (value !== null) a.cb(value);
    }

    function ask(o, cb) {
        if (ask_ && ask_.remote) { send('cancel', ask_.token); finish(null); }
        if (!FT_MENU.overlayEnabled()) { native(o, cb); return; }
        const d = { title: o.title, label: o.label, ok: o.ok, ax: o.x | 0, pattern: o.pattern, error: o.error, multi: !!o.multi };
        if (fits()) { openView(d, (v) => { if (v !== null) cb(v); }); return; }
        d.token = name + '_' + (++seq) + '_' + Date.now();
        const hosts = FT_MENU.candidates('');
        const a = ask_ = { token: d.token, cb: cb, remote: false, acked: false, timer: null };
        const attempt = (i) => {
            if (ask_ !== a) return;
            if (a.timer) { try { clearTimeout(a.timer); } catch (e) {} a.timer = null; }
            if (i >= hosts.length) { finish(null); native(o, cb); return; }
            a.next = () => attempt(i + 1);
            d.host = hosts[i];
            send('open', d);
            a.timer = setTimeout(() => { if (!a.acked) attempt(i + 1); }, 500);
        };
        attempt(0);
    }

    function onNotify(n, info) {
        if (n.indexOf(PRE) !== 0) return false;
        let d = null;
        try { d = JSON.parse(String(info)); } catch (e) { return true; }
        const what = n.slice(PRE.length);
        if (what === 'open') {
            if (!isHost || d.host !== name) return true;
            if (window.IsVisible === false || !fits()) { send('nack', d.token); return true; }
            openView(d, (v) => send('result', { token: d.token, value: v }));
            send('ack', d.token);
        } else if (what === 'cancel') {
            if (view && view.d.token === d) closeView(null);
        } else if (what === 'key') {
            if (view && view.d.token === d.token) { if (d.text) type(d.text); else key(d.vkey, d.ctrl); }
        } else if (ask_ && what === 'ack' && d === ask_.token) {
            // The clicked panel usually keeps keyboard focus: it passes the keys on to the popup.
            ask_.acked = true; ask_.remote = true; grabKeys(true);
        } else if (ask_ && what === 'nack' && d === ask_.token) {
            ask_.next();
        } else if (ask_ && what === 'result' && d.token === ask_.token) {
            finish(d.value);
        }
        return true;
    }

    function install(panelName, host) {
        name = panelName; isHost = host;
        const g = Function('return this')();
        const wrap = (fn, make) => { const o = typeof g[fn] === 'function' ? g[fn] : null; g[fn] = make(o); };
        const pass = (o, self, args) => (o ? o.apply(self, args) : undefined);
        const ctrl = () => !!utils.IsKeyPressed(0x11);
        wrap('on_paint', (o) => function (gr) { pass(o, this, arguments); paint(gr); });
        wrap('on_char', (o) => function (code) {
            const printable = code >= 32 && code !== 127;
            if (view) { if (printable) type(String.fromCharCode(code)); return; }
            if (ask_ && ask_.remote) { if (printable) send('key', { token: ask_.token, text: String.fromCharCode(code) }); return; }
            return pass(o, this, arguments);
        });
        wrap('on_key_down', (o) => function (vkey) {
            if (view) { key(vkey, ctrl()); return; }
            if (ask_ && ask_.remote) { send('key', { token: ask_.token, vkey: vkey, ctrl: ctrl() }); return; }
            return pass(o, this, arguments);
        });
        wrap('on_mouse_move', (o) => function (x, y) {
            if (!view) return pass(o, this, arguments);
            const hot = buttonAt(x, y);
            if (hot !== view.hot) { view.hot = hot; window.Repaint(); }
        });
        wrap('on_mouse_lbtn_up', (o) => function (x, y) { if (view) { click(x, y); return; } return pass(o, this, arguments); });
        ['on_mouse_lbtn_down', 'on_mouse_wheel'].forEach((fn) => wrap(fn, (o) => function () { if (view) return; return pass(o, this, arguments); }));
        wrap('on_mouse_rbtn_up', (o) => function () { if (view) return true; return pass(o, this, arguments); });
    }

    return { ask, install, onNotify, isOpen: () => !!view };
})();
