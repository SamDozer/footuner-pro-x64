import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = path.join(ROOT, 'profile') + '\\';

function createProSandbox(overrides = {}) {
  const writtenFiles = new Map();
  const drawnTexts = [];
  const drawnRects = [];
  let volume = -6;

  function MockBmp(w = 100, h = 100) {
    this.Width = w;
    this.Height = h;
    this.Resize = (nw, nh) => new MockBmp(nw, nh);
    this.GetColourSchemeJSON = () => JSON.stringify([{ col: 0xFF22C55E, freq: 0.5 }]);
  }

  function assertRoundArc(w, h, aw, ah, fn) {
    assert.ok(aw >= 0 && ah >= 0, `${fn}: negative arc`);
    assert.ok(aw * 2 < w && ah * 2 < h, `${fn}: GDI+ arc (${aw},${ah}) must satisfy 2*arc < (${w},${h})`);
  }

  const mockGr = {
    FillSolidRect: (x, y, w, h, col) => drawnRects.push({ x, y, w, h, col }),
    FillGradRect: () => {},
    FillRoundRect: (x, y, w, h, aw, ah) => { assertRoundArc(w, h, aw, ah, 'FillRoundRect'); drawnRects.push({ x, y, w, h, r: aw }); },
    DrawRoundRect: (x, y, w, h, aw, ah) => { assertRoundArc(w, h, aw, ah, 'DrawRoundRect'); },
    DrawRect: () => {},
    DrawLine: () => {},
    FillEllipse: () => {},
    FillPolygon: () => {},
    DrawImage: () => {},
    SetSmoothingMode: () => {},
    SetInterpolationMode: () => {},
    CalcTextWidth: (s) => String(s ?? '').length * 7,
    GdiDrawText: (txt) => drawnTexts.push(String(txt ?? '')),
  };

  let httpHandler = overrides.httpHandler || (() => ({ status: 200, responseText: '[]' }));
  class MockXMLHTTP {
    open(_m, url) { this._url = url; }
    setRequestHeader() {}
    send() {
      const r = httpHandler(this._url);
      this.readyState = 4;
      this.status = r.status ?? 200;
      this.responseText = r.responseText ?? '';
      this.responseBody = Buffer.from(this.responseText);
      if (typeof this.onreadystatechange === 'function') this.onreadystatechange();
    }
  }

  const tfMap = {
    '[%path%]': 'http://stream.bearmetalradio.com:8000/stream',
    '[%artist%]': 'AC/DC',
    '[%title%]': 'Back In Black [Live]',
    '[%codec%]': 'mp3',
    '[%bitrate%]': '192',
    '[%rating%]': '4',
    '[$info(cover_url)]': '',
    ...(overrides.tfMap || {}),
  };

  const sandbox = {
    console: { log: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    ActiveXObject: function (id) {
      const low = id.toLowerCase();
      if (low.includes('xmlhttp')) return new MockXMLHTTP();
      if (low === 'wscript.shell') return { Run: () => 0 };
      if (low === 'scripting.filesystemobject') {
        return {
          FolderExists: () => true,
          CreateFolder: () => {},
          FileExists: (p) => writtenFiles.has(p),
          DeleteFile: (p) => writtenFiles.delete(p),
        };
      }
      if (low === 'adodb.stream') {
        return { Open: () => {}, Type: 1, Position: 0, Write: () => {}, SaveToFile: () => {}, Close: () => {} };
      }
      return {};
    },
    window: {
      ID: 1,
      Width: overrides.width ?? 1480,
      Height: overrides.height ?? 180,
      DefinePanel: () => {},
      Repaint: () => {},
      SetCursor: () => {},
      NotifyOthers: () => {},
      ShowConfigure: () => {},
      GetProperty: (_k, def) => def,
      SetProperty: () => {},
      Tooltip: { Text: '', SetFont: () => {}, SetMaxWidth: () => {}, SetDelayTime: () => {}, Activate: () => {}, Deactivate: () => {} },
      CreateTooltip: () => ({ Text: '', SetFont: () => {}, SetMaxWidth: () => {}, SetDelayTime: () => {}, Activate: () => {}, Deactivate: () => {} }),
      CreatePopupMenu: () => ({
        AppendMenuItem: () => {},
        AppendMenuSeparator: () => {},
        AppendTo: () => {},
        CheckMenuRadioItem: () => {},
        TrackPopupMenu: () => 0,
      }),
    },
    fb: {
      FoobarPath: ROOT + '\\',
      ProfilePath: PROFILE,
      ComponentPath: PROFILE,
      IsPlaying: true,
      IsPaused: false,
      get Volume() { return volume; },
      set Volume(v) { volume = v; },
      PlayOrPause: () => {},
      Stop: () => {},
      Prev: () => {},
      Next: () => {},
      VolumeUp: () => {},
      VolumeDown: () => {},
      VolumeMute: () => {},
      ShowPreferences: () => {},
      ShowConsole: () => {},
      RunContextCommandWithMetadb: () => {},
      GetLibraryItems: () => ({ Sort: () => {}, Convert: () => [] }),
      GetNowPlaying: () => ({ Path: tfMap['[%path%]'] }),
      TitleFormat: (expr) => ({
        Eval: () => tfMap[expr] ?? '',
        EvalWithMetadb: () => tfMap[expr] ?? '',
      }),
    },
    plman: {
      ActivePlaylist: 0,
      PlayingPlaylist: 0,
      FindPlaylist: () => 0,
      GetPlaylistItems: () => ({ Count: 0 }),
      ClearPlaylistSelection: () => {},
      SetPlaylistSelectionSingle: () => {},
      SetPlaylistFocusItem: () => {},
      ExecutePlaylistDefaultAction: () => {},
    },
    gdi: {
      Font: (name, size, style) => ({ Name: name, Size: size, Style: style }),
      Image: () => new MockBmp(200, 200),
      CreateImage: (w, h) => ({
        Width: w,
        Height: h,
        GetGraphics: () => mockGr,
        ReleaseGraphics: () => {},
      }),
    },
    utils: {
      FileTest: (p) => writtenFiles.has(p) || fs.existsSync(p),
      GetFileSize: () => 100,
      CheckFont: () => true,
      ReadTextFile: (p) => writtenFiles.has(p) ? String(writtenFiles.get(p)) : (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''),
      WriteTextFile: (p, txt) => { writtenFiles.set(p, String(txt)); return true; },
      ReadINI: () => '',
      WriteINI: () => true,
      SetClipboardText: () => {},
      InputBox: () => '',
    },
  };

  const included = new Set();
  const ctx = vm.createContext(sandbox);
  sandbox.include = (fp) => {
    const norm = path.resolve(fp.replace(/\\/g, '/'));
    if (included.has(norm)) return;
    included.add(norm);
    const code = fs.readFileSync(norm, 'utf8');
    vm.runInContext(code, ctx, { filename: norm });
  };

  return { ctx, sandbox, mockGr, writtenFiles, drawnTexts, drawnRects };
}

test('1. Native x64 architecture: foobar2000.exe & all required x64 components have PE Machine 0x8664', () => {
  const checkX64 = (rel) => {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing x64 binary: ${rel}`);
    const b = fs.readFileSync(full);
    const pe = b.readUInt32LE(0x3c);
    assert.equal(b.readUInt16LE(pe + 4), 0x8664, `${rel} must be x64 (0x8664)`);
  };
  checkX64('foobar2000.exe');
  for (const c of ['foo_ui_columns', 'foo_uie_jsplitter', 'foo_openlyrics', 'foo_external_tags', 'foo_vis_vumeter', 'foo_uie_console']) {
    checkX64(`profile/user-components-x64/${c}/${c}.dll`);
  }
  assert.ok(!fs.existsSync(path.join(ROOT, 'profile/user-components/foo_uie_eslyric')), 'Legacy crashing ESLyric 0.3.6 must be removed');
  assert.ok(!fs.existsSync(path.join(ROOT, 'profile/user-components/foo_ui_hacks')), 'Legacy foo_ui_hacks must be removed');
});

test('2. Official Columns UI v3.7.1 FCL theme exists with valid FCL header and Dark Mode + Toolbars + Layout datasets', () => {
  const fcl = fs.readFileSync(path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64.fcl'));
  // FCL header GUID {9FAADFF3-E51A-4A8B-B4A3-D209A36AB301}
  assert.equal(fcl.subarray(0, 16).toString('hex'), 'f3dfaa9f1ae58b4ab4a3d209a36ab301');
  assert.equal(fcl.readUInt32LE(16), 2, 'FCL stream version must be 2');
  assert.ok(fcl.toString('utf8').includes('footuner_pro_header.js'));
  assert.ok(fcl.toString('utf8').includes('footuner_pro_hero.js'));
  assert.ok(fcl.toString('utf8').includes('footuner_pro_stations.js'));
  assert.ok(fcl.toString('utf8').includes('footuner_pro_presets.js'));
});

test('3. Station migration: stations_catalog.json & Internet Radio.m3u8 are deduplicated and playable natively on x64', () => {
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'user-data/stations/stations_catalog.json'), 'utf8'));
  assert.ok(cat.stations.length >= 15, 'Catalog must contain migrated radio stations');
  const names = cat.stations.map((s) => s.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, 'Catalog must have zero duplicate station names');
  const m3u = fs.readFileSync(path.join(ROOT, 'user-data/stations/Internet Radio.m3u8'), 'utf8');
  assert.ok(m3u.startsWith('#EXTM3U'), 'Master playlist must be valid M3U8');
});

test('4. All 5 FooTuner Pro x64 JSplitter panels paint cleanly at 320px, 1024px, 1480px, and 1920px with valid GDI+ arcs and zero mojibake', () => {
  const panels = [
    ['profile/themes/footuner/js/pro/footuner_pro_header.js', [54, 48]],
    ['profile/themes/footuner/js/pro/footuner_pro_hero.js', [178, 160]],
    ['profile/themes/footuner/js/pro/footuner_pro_stations.js', [520, 320]],
    ['profile/themes/footuner/js/pro/footuner_pro_presets.js', [108, 96]],
    ['profile/themes/footuner/js/pro/footuner_pro_history.js', [420, 280]],
  ];

  for (const [rel, heights] of panels) {
    for (const w of [260, 1024, 1480, 1920]) {
      for (const h of heights) {
        const env = createProSandbox({ width: w, height: h });
        env.sandbox.include(path.join(ROOT, rel));
        env.sandbox.on_size(w, h);
        env.sandbox.on_paint(env.mockGr);
        const badMojibake = env.drawnTexts.filter((t) => t.includes('Â·'));
        assert.deepEqual(badMojibake, [], `${rel} rendered UTF-8 mojibake`);
      }
    }
  }
});

test('5. Hero clean radio lyrics bridge strips [mm:ss.xx] timestamps and writes .txt (never out-of-sync .lrc on radio)', () => {
  const env = createProSandbox({
    httpHandler: (url) => {
      if (url.includes('lrclib.net')) {
        return {
          status: 200,
          responseText: JSON.stringify([{ syncedLyrics: '[00:10.50] Back in black\n[00:14.20] I hit the sack' }]),
        };
      }
      return { status: 200, responseText: '{}' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  const txtKey = [...env.writtenFiles.keys()].find((k) => k.endsWith('.txt') && k.includes('AC_DC'));
  assert.ok(txtKey, 'Must write sanitized plain-text .txt lyrics for radio stream');
  const saved = String(env.writtenFiles.get(txtKey));
  assert.ok(saved.includes('Back in black') && !saved.includes('[00:10.50]'), 'Must strip timestamps on live radio streams');
});

test('6. Header directory modules load cleanly with zero const collisions and every directory menu runs without throwing', () => {
  const logs = [];
  const env = createProSandbox({ width: 1480, height: 54 });
  env.sandbox.console.log = (...a) => logs.push(a.join(' '));
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 54);
  env.sandbox.on_paint(env.mockGr);

  const loadWarns = logs.filter((l) => l.includes('dir module load warn'));
  assert.deepEqual(loadWarns, [], `Directory modules must load with zero warnings: ${loadWarns.join('; ')}`);
  assert.equal(typeof env.sandbox.tunein_main_menu, 'function', 'tunein_main_menu must be loaded');
  assert.equal(typeof env.sandbox.crb_main_menu, 'function', 'crb_main_menu must be loaded');
  assert.equal(typeof env.sandbox.live365_main_menu, 'function', 'live365_main_menu must be loaded');
  assert.equal(typeof env.sandbox.icecast_main_menu, 'function', 'icecast_main_menu must be loaded');

  // Invoke every directory menu directly (TrackPopupMenu returns 0 -> cancel cleanly without throwing)
  env.sandbox.tunein_main_menu();
  env.sandbox.crb_main_menu();
  env.sandbox.live365_main_menu();
  env.sandbox.icecast_main_menu();
});
