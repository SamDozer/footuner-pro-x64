// Overlay popup menus: FT_MENU routing (local / host panel / native) and the FT_OVL engine
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_menu.js'), 'utf8');

function makePanel(name, { w = 800, h = 600, host = false, bus = [], visible } = {}) {
  const keys = new Set();
  const sent = [];
  const native = [];
  const gr = { calls: [] };
  for (const fn of ['SetSmoothingMode', 'GdiDrawText', 'FillSolidRect', 'DrawLine']) gr[fn] = (...a) => gr.calls.push([fn, ...a]);
  // JSplitter throws "Arc argument has invalid value" when the radius exceeds half the width/height.
  gr.FillRoundRect = (x, y, w, h, aw, ah, c) => {
    if (!(aw >= 1 && ah >= 1 && aw <= w / 2 && ah <= h / 2)) throw new Error('Arc argument has invalid value: ' + [w, h, aw, ah]);
    gr.calls.push(['FillRoundRect', x, y, w, h, aw, ah, c]);
  };
  gr.DrawRoundRect = (x, y, w, h, aw, ah, lw, c) => {
    if (!(aw >= 1 && ah >= 1 && aw <= w / 2 && ah <= h / 2)) throw new Error('Arc argument has invalid value: ' + [w, h, aw, ah]);
    gr.calls.push(['DrawRoundRect', x, y, w, h, aw, ah, lw, c]);
  };
  const timers = [];
  const sb = {
    console,
    FT_PRO: { scalePx: (n) => n, makeFont: () => ({}), THEME: new Proxy({}, { get: () => 0xff000000 }), USER_DATA_DIR: 'C:\\u\\' },
    utils: { ReadINI: (a, b, c, d) => d, IsKeyPressed: (vk) => keys.has(vk) },
    gdi: { CreateImage: () => ({ GetGraphics: () => ({ CalcTextWidth: (s) => String(s).length * 7 }), ReleaseGraphics() {} }) },
    window: {
      Width: w, Height: h, Repaint() {}, ...(visible === undefined ? {} : { IsVisible: visible }),
      NotifyOthers: (n, i) => { sent.push([n, i]); bus.push({ from: name, n, i }); },
      CreatePopupMenu: () => {
        const items = [];
        return { AppendMenuItem: (f, id, t) => items.push([f, id, t]), AppendTo() {}, CheckMenuRadioItem() {}, TrackPopupMenu: () => { native.push(items); return 5; } };
      },
    },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  };
  vm.createContext(sb);
  vm.runInContext(SRC + '\n;this.FT_MENU = FT_MENU; this.FT_OVL = FT_OVL; FT_OVL.install({ name: ' + JSON.stringify(name) + ', host: ' + host + ' });', sb);
  return { sb, sent, native, timers, gr, keys };
}

function deliver(bus, panels) {
  while (bus.length) {
    const m = bus.shift();
    for (const [name, p] of Object.entries(panels)) if (name !== m.from) p.sb.on_notify_data(m.n, m.i);
  }
}

function sample(menuApi) {
  const m = menuApi.create();
  m.AppendMenuItem(0, 1, 'First');
  m.AppendMenuSeparator();
  m.AppendMenuItem(1, 2, 'Disabled');
  m.AppendMenuItem(8, 3, 'Checked && more');
  return m;
}

test('tree conversion: mnemonics, checks, separators, column-break markers', () => {
  const p = makePanel('x');
  const m = p.sb.FT_MENU.create();
  const sub = p.sb.FT_MENU.create();
  m.AppendMenuItem(8, 1, 'A&B && C');
  m.AppendMenuSeparator();
  sub.AppendMenuItem(0, 20, 'x');
  sub.AppendTo(m, 0, 'Sub');
  m.AppendMenuItem(0x20 | 1, 9, ' (+)');
  const t = p.sb.FT_MENU.toTree(m);
  assert.equal(JSON.stringify(t.map((i) => (i.sep ? '-' : i.label))), JSON.stringify(['AB & C', '-', 'Sub']));
  assert.equal(t[0].checked, true);
  assert.equal(t[2].sub.items[0].id, 20);
});

test('small panel without a host falls back to the native menu synchronously', () => {
  const p = makePanel('header', { w: 900, h: 54 });
  let got = null;
  sample(p.sb.FT_MENU).show(10, 20, 'T', (id) => { got = id; });
  assert.equal(got, 5);
  assert.equal(p.native.length, 1);
});

test('tall panel draws the menu locally; clicking an item returns its id', () => {
  const p = makePanel('lyrics', { w: 500, h: 600 });
  let got = null;
  sample(p.sb.FT_MENU).show(50, 50, '', (id) => { got = id; });
  assert.equal(p.native.length, 0);
  assert.equal(p.sb.FT_OVL.isOpen(), true);
  p.sb.on_paint(p.gr);
  assert.ok(p.gr.calls.some((c) => c[0] === 'GdiDrawText' && c[1] === 'First'));
  p.sb.on_mouse_move(60, 50 + 6 + 14);
  p.sb.on_mouse_lbtn_up(60, 50 + 6 + 14);
  assert.equal(got, 1);
  assert.equal(p.sb.FT_OVL.isOpen(), false);
});

test('local menu: disabled item ignored, outside click and Esc cancel with 0', () => {
  const p = makePanel('lyrics', { w: 500, h: 600 });
  let got = null;
  sample(p.sb.FT_MENU).show(50, 50, '', (id) => { got = id; });
  // rows: First (28), separator (11), Disabled (28)
  p.sb.on_mouse_lbtn_up(60, 50 + 6 + 28 + 11 + 14);
  assert.equal(got, null);
  assert.equal(p.sb.FT_OVL.isOpen(), true);
  p.sb.on_mouse_lbtn_up(490, 590);
  assert.equal(got, 0);
  got = null;
  sample(p.sb.FT_MENU).show(50, 50, '', (id) => { got = id; });
  p.sb.on_key_down(40);
  p.sb.on_key_down(27);
  assert.equal(got, 0);
});

test('local menu: submenu opens on click and its item is returned', () => {
  const p = makePanel('history', { w: 600, h: 600 });
  const m = p.sb.FT_MENU.create();
  const sub = p.sb.FT_MENU.create();
  m.AppendMenuItem(0, 1, 'Top');
  sub.AppendMenuItem(0, 30, 'Deep');
  sub.AppendTo(m, 0, 'More');
  let got = null;
  m.show(20, 20, '', (id) => { got = id; });
  p.sb.on_mouse_lbtn_up(30, 20 + 6 + 28 + 14); // "More"
  assert.equal(got, null);
  p.sb.on_mouse_lbtn_up(20 + 190 + 10, 20 + 6 + 28 + 6 + 14); // inside submenu, first row
  assert.equal(got, 30);
});

test('small panel draws the menu in a host panel, aligned to the button, and gets the result back', () => {
  const bus = [];
  const header = makePanel('header', { w: 1400, h: 54, bus });
  const stations = makePanel('stations', { w: 700, h: 500, host: true, bus });
  const panels = { header, stations };
  deliver(bus, panels); // hello / ready handshake
  let got = null;
  sample(header.sb.FT_MENU).show(120, 54, 'TuneIn', (id) => { got = id; });
  const open = header.sent.find((s) => s[0] === 'footuner_menu_open');
  assert.ok(open, 'open request sent');
  assert.equal(JSON.parse(open[1]).ax, 120);
  deliver(bus, panels);
  assert.equal(stations.sb.FT_OVL.isOpen(), true);
  // title row 34 + pad 6, first item row is 28 high; menu x == 120
  stations.sb.on_mouse_lbtn_up(130, 4 + 34 + 6 + 14);
  deliver(bus, panels);
  assert.equal(got, 1);
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
});

test('clicking in the asking panel dismisses its menu in the host with a 0 result', () => {
  const bus = [];
  const header = makePanel('header', { w: 1400, h: 54, bus });
  const stations = makePanel('stations', { w: 700, h: 500, host: true, bus });
  const panels = { header, stations };
  deliver(bus, panels);
  let got = null;
  sample(header.sb.FT_MENU).show(10, 54, 'T', (id) => { got = id; });
  deliver(bus, panels);
  header.sb.on_mouse_lbtn_down(5, 5);
  assert.equal(got, 0);
  deliver(bus, panels);
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
});

test('an unanswered host request falls back to the native menu after the timeout', () => {
  const bus = [];
  const header = makePanel('header', { w: 1400, h: 54, bus });
  header.sb.FT_MENU.onNotify('footuner_menu_ready', 'stations');
  let got = null;
  sample(header.sb.FT_MENU).show(10, 54, 'T', (id) => { got = id; });
  assert.equal(got, null);
  header.timers[header.timers.length - 1]();
  assert.equal(got, 5);
});

test('painting a scrolling, checked, radio menu never passes an invalid corner arc', () => {
  const p = makePanel('lyrics', { w: 500, h: 600 });
  const m = p.sb.FT_MENU.create();
  for (let i = 0; i < 60; i++) m.AppendMenuItem(i === 3 ? 8 : 0, i + 1, 'Station number ' + i);
  m.CheckMenuRadioItem(1, 60, 5);
  m.show(20, 20, 'Many', () => {});
  p.sb.on_mouse_move(40, 80);
  p.sb.on_paint(p.gr);
  p.sb.on_mouse_wheel(-1);
  p.sb.on_paint(p.gr);
  assert.ok(p.gr.calls.some((c) => c[0] === 'FillRoundRect'));
});

test('the mouse pointer is the top-left corner; the menu only flips when it would not fit', () => {
  const p = makePanel('lyrics', { w: 500, h: 600 });
  let got = null;
  sample(p.sb.FT_MENU).show(100, 100, '', (id) => { got = id; });
  p.sb.on_paint(p.gr);
  const body = p.gr.calls.filter((c) => c[0] === 'FillRoundRect' && c[7] !== 0x66000000)[0];
  assert.equal(body[1], 100);
  assert.equal(body[2], 100);
  p.sb.on_mouse_rbtn_up(1, 1); // close
  assert.equal(got, 0);
  // near the bottom-right corner: opens to the left of / above the pointer instead of being shifted
  p.gr.calls.length = 0;
  sample(p.sb.FT_MENU).show(480, 590, '', () => {});
  p.sb.on_paint(p.gr);
  const b2 = p.gr.calls.filter((c) => c[0] === 'FillRoundRect' && c[7] !== 0x66000000)[0];
  assert.ok(b2[1] + b2[3] <= 480 + 1 && b2[2] + b2[4] <= 590 + 1, 'menu lies left of and above the pointer');
});

test('Esc closes a menu even when the panel has no keyboard focus (global key polling)', () => {
  const p = makePanel('hero', { w: 840, h: 245 });
  let got = null;
  sample(p.sb.FT_MENU).show(100, 60, '', (id) => { got = id; });
  assert.equal(p.sb.FT_OVL.isOpen(), true, 'a 245 px tall panel draws its own menu');
  p.keys.add(0x1B);
  p.timers[p.timers.length - 1]();
  assert.equal(got, 0);
  assert.equal(p.sb.FT_OVL.isOpen(), false);
});

test('Esc closes a submenu first, then the menu', () => {
  const p = makePanel('hero', { w: 840, h: 400 });
  const m = p.sb.FT_MENU.create();
  const sub = p.sb.FT_MENU.create();
  sub.AppendMenuItem(0, 30, 'Deep');
  sub.AppendTo(m, 0, 'More');
  let got = null;
  m.show(20, 20, '', (id) => { got = id; });
  p.sb.on_mouse_lbtn_up(30, 20 + 6 + 14);
  p.keys.add(0x1B);
  p.timers[p.timers.length - 1]();
  assert.equal(got, null);
  assert.equal(p.sb.FT_OVL.isOpen(), true);
  p.keys.delete(0x1B);
  p.timers[p.timers.length - 1]();
  p.keys.add(0x1B);
  p.timers[p.timers.length - 1]();
  assert.equal(got, 0);
});

test('clicking anywhere outside the host panel dismisses a menu drawn there', () => {
  const bus = [];
  const header = makePanel('header', { w: 1731, h: 54, bus });
  const stations = makePanel('stations', { w: 430, h: 700, host: true, bus });
  const panels = { header, stations };
  deliver(bus, panels);
  let got = null;
  sample(header.sb.FT_MENU).show(200, 30, 'TuneIn', (id) => { got = id; });
  deliver(bus, panels);
  assert.equal(stations.sb.FT_OVL.isOpen(), true);
  stations.keys.add(0x01); // mouse button pressed while the pointer is not over the host panel
  stations.timers[stations.timers.length - 1]();
  deliver(bus, panels);
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
  assert.equal(got, 0);
});

test('header menu button uses the right-hand host and lines up with the pointer', () => {
  const bus = [];
  const header = makePanel('header', { w: 1731, h: 54, bus });
  const stations = makePanel('stations', { w: 430, h: 700, host: true, bus });
  const history = makePanel('history', { w: 444, h: 700, host: true, bus });
  const panels = { header, stations, history };
  deliver(bus, panels);
  sample(header.sb.FT_MENU).show(1700, 30, 'FooTuner', () => {});
  deliver(bus, panels);
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
  assert.equal(history.sb.FT_OVL.isOpen(), true);
  history.sb.on_paint(history.gr);
  const body = history.gr.calls.filter((c) => c[0] === 'FillRoundRect' && c[7] !== 0x66000000)[0];
  // pointer at x = 1700 - 1287 = 413 inside the history panel; menu opens to its left, ending at the pointer
  assert.ok(body[1] + body[3] <= 413 + 1 && body[1] + body[3] >= 413 - 8, 'right edge of the menu is at the pointer');
});

test('a hidden host (inactive tab) is skipped and the next host draws the menu', () => {
  const bus = [];
  const header = makePanel('header', { w: 1731, h: 54, bus });
  const history = makePanel('history', { w: 444, h: 700, host: true, bus, visible: false });
  const lyrics = makePanel('lyrics', { w: 444, h: 700, host: true, bus });
  const panels = { header, history, lyrics };
  deliver(bus, panels);
  sample(header.sb.FT_MENU).show(1700, 30, 'FooTuner', () => {});
  deliver(bus, panels);
  assert.equal(history.sb.FT_OVL.isOpen(), false);
  assert.equal(lyrics.sb.FT_OVL.isOpen(), true);
});

test('Radio Browser overlay: Esc and click-away close it without keyboard focus; server choice is shared', () => {
  const root = path.join(ROOT, 'profile/themes/footuner/js/');
  const stations = fs.readFileSync(root + 'pro/footuner_pro_stations.js', 'utf8');
  const a = stations.indexOf('let _crbPoll=null');
  const b = stations.indexOf('function _crbUiReadArray');
  assert.ok(a > 0 && b > a, 'poll code present');
  const keys = new Set();
  const timers = [];
  const sb = {
    _crbUi: { open: true, levels: [{}, {}], hover: -1 },
    window: { Repaint() {} },
    utils: { IsKeyPressed: (vk) => keys.has(vk) },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
  };
  vm.createContext(sb);
  // _crbUiClose also touches the globals above; keep the real implementation under test.
  vm.runInContext(stations.slice(a, b) + ';this.start=_crbUiStartPoll;this.setInside=(v)=>{_crbInside=v;};', sb);
  sb.start();
  keys.add(0x1B);
  timers.pop()();
  assert.equal(sb._crbUi.levels.length, 1, 'Esc first closes the submenu');
  keys.delete(0x1B);
  timers.pop()();
  keys.add(0x1B);
  timers.pop()();
  assert.equal(sb._crbUi.open, false, 'Esc then closes the menu');

  sb._crbUi.open = true; sb._crbUi.levels = [{}];
  keys.clear();
  sb.start();
  sb.setInside(true);
  keys.add(1);
  timers.pop()();
  assert.equal(sb._crbUi.open, true, 'click inside the menu panel keeps it open');
  keys.delete(1);
  timers.pop()();
  sb.setInside(false);
  keys.add(1);
  timers.pop()();
  assert.equal(sb._crbUi.open, false, 'click elsewhere closes it');

  // server selection is stored in settings.ini, which both the header and the Stations panel read
  assert.match(fs.readFileSync(root + 'pro/footuner_pro_header.js', 'utf8'), /WriteINI\(FT_PRO\.USER_DATA_DIR \+ 'settings\.ini', 'crb', 'server'/);
  assert.match(stations, /ReadINI\(FT_PRO\.USER_DATA_DIR\+'settings\.ini','crb','server'/);
  assert.match(fs.readFileSync(root + 'crb.js', 'utf8'), /ReadINI\(FT_PRO\.USER_DATA_DIR \+ 'settings\.ini', 'crb', 'server'/);
});

test('click-only submenus: hover does nothing, click opens and closes', () => {
  const p = makePanel('x');
  const m = p.sb.FT_MENU.create();
  m.clickSubmenus = true;
  const sub = p.sb.FT_MENU.create();
  sub.AppendMenuItem(0, 20, 'x');
  sub.AppendTo(m, 0, 'Genre');
  let got = null;
  m.show(10, 10, '', (id) => { got = id; });
  const before = p.timers.length;
  p.sb.on_mouse_move(30, 30);
  assert.equal(p.timers.length, before, 'no hover timer armed');
  p.sb.on_mouse_lbtn_up(30, 30);
  p.sb.on_mouse_lbtn_up(30, 30);
  p.sb.on_mouse_lbtn_up(30, 30);
  p.sb.on_key_down(40);
  p.sb.on_key_down(13);
  assert.equal(got, 20);
});

test('fitPanel menu opens inside a 118px dock with every row visible', () => {
  const p = makePanel('presets', { w: 1600, h: 118 });
  const m = p.sb.FT_MENU.create();
  m.fitPanel = true;
  m.AppendMenuItem(0, 1, 'Pin');
  m.AppendMenuItem(0, 2, 'Rename');
  m.AppendMenuItem(0, 3, 'Clear');
  m.AppendMenuSeparator();
  m.AppendMenuItem(0, 4, 'Configure');
  let got = null;
  m.show(300, 60, '', (id) => { got = id; });
  assert.equal(p.sb.FT_OVL.isOpen(), true);
  assert.equal(p.native.length, 0);
  p.sb.on_paint(p.gr);
  const labels = p.gr.calls.filter((c) => c[0] === 'GdiDrawText').map((c) => c[1]);
  assert.deepEqual(labels, ['Pin', 'Rename', 'Clear', 'Configure']);
  p.sb.on_key_down(35);
  p.sb.on_key_down(13);
  assert.equal(got, 4);
});

test('header menu: hidden History tab hands over to the visible right-column tab, never Stations', () => {
  const bus = [];
  const header = makePanel('header', { w: 1730, h: 60, bus });
  const stations = makePanel('stations', { w: 430, h: 720, host: true, bus });
  const history = makePanel('history', { w: 445, h: 700, host: true, bus, visible: false });
  const lyrics = makePanel('lyrics', { w: 445, h: 700, host: true, bus, visible: true });
  const panels = { header, stations, history, lyrics };
  deliver(bus, panels);
  const m = header.sb.FT_MENU.create();
  m.AppendMenuItem(0, 1, 'Preferences...');
  header.sb.FT_MENU.show(m, 1680, 40, 'FooTuner', () => {});
  deliver(bus, panels);
  assert.equal(lyrics.sb.FT_OVL.isOpen(), true);
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
});

test('header menu: Console tab visible hosts the overlay instead of falling back to the standard Windows menu', () => {
  const bus = [];
  const header = makePanel('header', { w: 1730, h: 60, bus });
  const stations = makePanel('stations', { w: 430, h: 720, host: true, bus });
  const history = makePanel('history', { w: 445, h: 700, host: true, bus, visible: false });
  const lyrics = makePanel('lyrics', { w: 445, h: 700, host: true, bus, visible: false });
  const artist = makePanel('artist', { w: 445, h: 700, host: true, bus, visible: false });
  const consolePanel = makePanel('console', { w: 445, h: 700, host: true, bus, visible: true });
  const panels = { header, stations, history, lyrics, artist, console: consolePanel };
  deliver(bus, panels);
  const m = header.sb.FT_MENU.create();
  m.AppendMenuItem(0, 1, 'Preferences...');
  header.sb.FT_MENU.show(m, 1680, 40, 'FooTuner', () => {});
  deliver(bus, panels);
  assert.equal(consolePanel.sb.FT_OVL.isOpen(), true, 'Console tab must draw the header menu');
  assert.equal(stations.sb.FT_OVL.isOpen(), false);
});

test('overlay menus turned off: every panel size uses the standard menu', () => {
  for (const size of [{ w: 800, h: 600 }, { w: 1600, h: 54 }]) {
    const p = makePanel('x', size);
    p.sb.utils.ReadINI = (file, section, key, def) => (key === 'overlay' ? '0' : def);
    const m = p.sb.FT_MENU.create();
    m.AppendMenuItem(0, 5, 'Item');
    let got = null;
    m.show(10, 10, '', (id) => { got = id; });
    assert.equal(p.sb.FT_OVL.isOpen(), false);
    assert.equal(p.native.length, 1);
    assert.equal(got, 5);
  }
});

test('stream popup: header asks, Stations draws it, header keys are passed on, bad URL stays open', () => {
  const bus = [];
  const header = makePanel('header', { w: 1730, h: 60, bus });
  const stations = makePanel('stations', { w: 430, h: 700, host: true, bus });
  const panels = { header, stations };
  stations.gr.CalcTextWidth = (s) => String(s).length * 7;
  header.sb.utils.GetClipboardText = stations.sb.utils.GetClipboardText = () => 'example.com/live';
  deliver(bus, panels);
  let got = null;
  vm.runInContext('this.FT_PROMPT = FT_PROMPT;', header.sb);
  vm.runInContext('this.FT_PROMPT = FT_PROMPT;', stations.sb);
  header.sb.FT_PROMPT.ask({ title: 'T', label: 'L', x: 600, pattern: '^https?://', error: 'bad' }, (v) => { got = v; });
  deliver(bus, panels);
  assert.equal(stations.sb.FT_PROMPT.isOpen(), true);
  stations.sb.on_paint(stations.gr);
  for (const c of 'x') header.sb.on_char(c.charCodeAt(0));
  header.sb.on_key_down(13);
  deliver(bus, panels);
  assert.equal(stations.sb.FT_PROMPT.isOpen(), true, 'invalid URL keeps the popup open');
  header.sb.on_key_down(8);
  for (const c of 'http://') header.sb.on_char(c.charCodeAt(0));
  header.keys.add(0x11);
  header.sb.on_key_down(86);
  header.keys.clear();
  header.sb.on_key_down(13);
  deliver(bus, panels);
  assert.equal(got, 'http://example.com/live');
  assert.equal(stations.sb.FT_PROMPT.isOpen(), false);
});
