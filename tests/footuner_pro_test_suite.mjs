import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = path.join(ROOT, 'profile') + '\\';

// Small catalog with logos, used when the local user-data catalog is absent (clean clone / CI) or a test must not depend on it
function stubCatalogJson() {
  const stubLogo = path.join(ROOT, 'profile', 'themes', 'footuner', 'images', 'stub', 'radioonline.png');
  return JSON.stringify({
    version: 2,
    stations: [
      { id: '103fm', name: '103 FM', url: 'https://stream.zeno.fm/hm25xdd8mg0uv', genre: 'Pop', format: 'MP3', bitrate: '128', logo: stubLogo, online: true },
      { id: 'vmfm', name: 'VMFM 91.7', url: 'https://wvmw.streamguys1.com/live', genre: 'Alternative', format: 'AAC', bitrate: '128', logo: stubLogo, online: true },
      { id: 'epic', name: 'Epic Rock Radio', url: 'https://securestreams6.autopo.st:2222/stream', genre: 'Metal', format: 'MP3', bitrate: '128', logo: stubLogo, online: true },
    ],
  });
}

function createProSandbox(overrides = {}) {
  const writtenFiles = new Map();
  const drawnTexts = [];
  const drawnRects = [];
  const drawnImages = [];
  const gradRects = [];
  const metrics = {
    repaintCount: 0,
    repaintRectCalls: [],
    readIniCalls: 0,
    writeIniCalls: [],
    titleFormatCalls: 0,
    wshRunCalls: [],
    utilsRunCalls: [],
    httpXhrCalls: [],
    httpAsyncCalls: [],
    downloadAsyncCalls: [],
    loadImageAsyncCalls: [],
    addLocationsAsyncCalls: [],
    execDefaultActionCalls: [],
    resizeCalls: 0,
    gdiImageCalls: 0,
    gdiCreateImageCalls: 0,
    fillRoundRectCalls: 0,
    gdiDrawTextCalls: 0,
    gdiDrawBitmapCalls: 0,
    setCursorCalls: [],
    inputBoxCalls: 0,
    clipboardCalls: [],
    contextCmdCalls: [],
    popupTrackCalls: [],
    includedFiles: [],
    interpMode7DuringPaint: 0,
    createPopupMenuCount: 0,
    getFileInfoCalls: 0,
    pushClipCount: 0,
    popClipCount: 0,
    activeIntervals: new Map(),
    activeTimeouts: new Map(),
    nextTimerId: 1,
    nextTaskId: overrides.startTaskId ?? 100,
    inPaint: false,
    notifyCalls: [],
  };
  const props = new Map(Object.entries(overrides.properties || {}));
  const iniStore = new Map(Object.entries(overrides.iniValues || {}));
  let volume = -6;
  let lastInterpMode = 0;

  function MockBmp(w = 100, h = 100) {
    this.Width = w;
    this.Height = h;
    this.Resize = (nw, nh) => {
      metrics.resizeCalls++;
      return new MockBmp(Math.max(1, Math.round(nw)), Math.max(1, Math.round(nh)));
    };
    this.GetColourSchemeJSON = () => JSON.stringify([{ col: 0xFF22C55E, freq: 0.5 }]);
  }

  function assertRoundArc(w, h, aw, ah, fn) {
    assert.ok(aw >= 0 && ah >= 0, `${fn}: negative arc`);
    assert.ok(aw * 2 < w && ah * 2 < h, `${fn}: GDI+ arc (${aw},${ah}) must satisfy 2*arc < (${w},${h})`);
  }

  const mockGr = {
    FillSolidRect: (x, y, w, h, col) => drawnRects.push({ x, y, w, h, col }),
    FillGradRect: (x, y, w, h, angle, c1, c2) => { gradRects.push({ x, y, w, h, angle, c1, c2 }); },
    FillRoundRect: (x, y, w, h, aw, ah) => { assertRoundArc(w, h, aw, ah, 'FillRoundRect'); metrics.fillRoundRectCalls++; drawnRects.push({ x, y, w, h, r: aw }); },
    DrawRoundRect: (x, y, w, h, aw, ah) => { assertRoundArc(w, h, aw, ah, 'DrawRoundRect'); },
    DrawRect: () => {},
    DrawLine: () => {},
    FillEllipse: () => {},
    FillPolygon: () => {},
    DrawImage: (img, dx, dy, dw, dh, sx, sy, sw, sh) => {
      if (metrics.inPaint && lastInterpMode === 7) metrics.interpMode7DuringPaint++;
      drawnImages.push({ img, dx, dy, dw, dh, sx, sy, sw, sh, interp: lastInterpMode });
    },
    SetSmoothingMode: () => {},
    SetInterpolationMode: (m) => { lastInterpMode = m; },
    PushClip: () => { metrics.pushClipCount++; },
    PopClip: () => { metrics.popClipCount++; },
    GdiDrawBitmap: (bmp) => { assert.ok(bmp && bmp.raw, 'GdiDrawBitmap needs a raw bitmap'); metrics.gdiDrawBitmapCalls++; },
    CalcTextWidth: (s) => String(s ?? '').length * 7,
    GdiDrawText: (txt, _f, _c, x, y, w, h) => { metrics.gdiDrawTextCalls++; drawnTexts.push(String(txt ?? '')); },
  };

  let httpHandler = overrides.httpHandler || (() => ({ status: 200, responseText: '[]' }));
  class MockXMLHTTP {
    open(_m, url) { this._url = url; metrics.httpXhrCalls.push(url); }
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

  const playlists = overrides.playlists || [{ name: 'Default', items: [] }];
  let activePlaylist = 0;
  let playingPlaylist = 0;

  const libraryCount = overrides.libraryCount ?? 0;

  const sandbox = {
    console: { log: () => {} },
    setTimeout: (fn, ms) => {
      const id = metrics.nextTimerId++;
      metrics.activeTimeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => { metrics.activeTimeouts.delete(id); },
    setInterval: (fn, ms) => {
      const id = metrics.nextTimerId++;
      metrics.activeIntervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => { metrics.activeIntervals.delete(id); },
    ActiveXObject: function (id) {
      const low = id.toLowerCase();
      if (low.includes('xmlhttp')) return new MockXMLHTTP();
      if (low === 'wscript.shell') return { Run: (cmd) => { metrics.wshRunCalls.push(cmd); return 0; } };
      if (low === 'scripting.filesystemobject') {
        return {
          FolderExists: () => true,
          CreateFolder: () => {},
          FileExists: (p) => writtenFiles.has(p) || (overrides.fsoFilesExist ? fs.existsSync(p) : false),
          GetFile: (p) => ({
            DateLastModified: new Date(Date.now() - (overrides.fileAgeMs ?? 0)).toUTCString(),
            Size: writtenFiles.has(p) ? writtenFiles.get(p).length : 0,
          }),
          DeleteFile: (p) => writtenFiles.delete(p),
          CopyFile: (from, to) => { writtenFiles.set(to, String(sandbox.utils.ReadTextFile(from))); },
          MoveFile: (from, to) => { writtenFiles.set(to, writtenFiles.get(from)); writtenFiles.delete(from); },
        };
      }
      if (low === 'adodb.stream') {
        return { Open: () => {}, Type: 1, Position: 0, Write: () => {}, SaveToFile: () => {}, Close: () => {} };
      }
      return {};
    },
    window: {
      ID: 1,
      DPI: overrides.dpi ?? 96,
      Width: overrides.width ?? 1480,
      Height: overrides.height ?? 180,
      IsVisible: overrides.isVisible ?? true,
      EraseOnRepaint: true,
      DefinePanel: () => {},
      Repaint: () => { metrics.repaintCount++; },
      RepaintRect: (x, y, w, h) => { metrics.repaintRectCalls.push({ x, y, w, h }); },
      SetCursor: (id) => { metrics.setCursorCalls.push(id); },
      NotifyOthers: (name, info) => { metrics.notifyCalls.push({ name, info }); },
      ShowConfigure: () => {},
      GetProperty: (k, def) => (props.has(k) ? props.get(k) : def),
      SetProperty: (k, v) => { props.set(k, v); },
      Tooltip: { Text: '', SetFont: () => {}, SetMaxWidth: () => {}, SetDelayTime: () => {}, Activate: () => {}, Deactivate: () => {} },
      CreateTooltip: () => ({ Text: '', SetFont: () => {}, SetMaxWidth: () => {}, SetDelayTime: () => {}, Activate: () => {}, Deactivate: () => {} }),
      CreatePopupMenu: () => {
        metrics.createPopupMenuCount++;
        const items = [];
        return {
          AppendMenuItem: (flags, id, text) => { items.push({ flags, id, text }); },
          AppendMenuSeparator: () => {},
          AppendTo: () => {},
          CheckMenuRadioItem: () => {},
          TrackPopupMenu: (x, y) => {
            metrics.popupTrackCalls.push({ x, y, items });
            return typeof overrides.popupTrackHandler === 'function' ? overrides.popupTrackHandler({ x, y, items }) : 0;
          },
        };
      },
    },
    fb: {
      FoobarPath: overrides.foobarPath ?? (ROOT + '\\'),
      ProfilePath: overrides.profilePath ?? PROFILE,
      ComponentPath: overrides.profilePath ?? PROFILE,
      IsPlaying: overrides.isPlaying ?? true,
      IsPaused: overrides.isPaused ?? false,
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
      RunContextCommandWithMetadb: (cmd) => { metrics.contextCmdCalls.push(cmd); },
      GetLibraryItems: () => ({
        Sort: () => {},
        Convert: () => Array.from({ length: libraryCount }, () => ({
          GetFileInfo: () => {
            metrics.getFileInfoCalls++;
            return { MetaFind: () => -1, MetaValue: () => '' };
          },
        })),
      }),
      GetNowPlaying: () => (overrides.nowPlaying === null ? null : (overrides.nowPlaying || { Path: tfMap['[%path%]'] })),
      AddLocationsAsync: (paths) => {
        const taskId = metrics.nextTaskId++;
        metrics.addLocationsAsyncCalls.push({ taskId, paths });
        if (typeof sandbox.on_locations_added === 'function') {
          const list = paths.map((p) => ({ Path: p }));
          list.Count = list.length;
          sandbox.on_locations_added(taskId, list);
        }
        return taskId;
      },
      TitleFormat: (expr) => {
        metrics.titleFormatCalls++;
        return {
          Eval: () => tfMap[expr] ?? '',
          EvalWithMetadb: () => tfMap[expr] ?? '',
        };
      },
    },
    plman: {
      get ActivePlaylist() { return activePlaylist; },
      set ActivePlaylist(v) { activePlaylist = v; },
      get PlayingPlaylist() { return playingPlaylist; },
      set PlayingPlaylist(v) { playingPlaylist = v; },
      get PlaylistCount() { return playlists.length; },
      FindPlaylist: (name) => playlists.findIndex((p) => p.name.toLowerCase() === String(name).toLowerCase()),
      FindOrCreatePlaylist: (name) => {
        let idx = playlists.findIndex((p) => p.name.toLowerCase() === String(name).toLowerCase());
        if (idx === -1) {
          idx = playlists.length;
          playlists.push({ name, items: [] });
        }
        return idx;
      },
      PlaylistItemCount: (idx) => (playlists[idx] ? playlists[idx].items.length : 0),
      GetPlaylistItems: (idx) => {
        const arr = playlists[idx] ? playlists[idx].items.slice() : [];
        arr.Count = arr.length;
        return arr;
      },
      InsertPlaylistItems: (idx, base, handleList) => {
        if (!playlists[idx]) return;
        const arr = Array.isArray(handleList) ? handleList : [];
        playlists[idx].items.splice(base, 0, ...arr);
      },
      ClearPlaylistSelection: () => {},
      SetPlaylistSelectionSingle: () => {},
      SetPlaylistFocusItem: () => {},
      ExecutePlaylistDefaultAction: (plIdx, itemIdx) => {
        metrics.execDefaultActionCalls.push({ plIdx, itemIdx });
        return true;
      },
    },
    gdi: {
      Font: (name, size, style) => ({ Name: name, Size: size, Style: style }),
      Image: (p) => {
        metrics.gdiImageCalls++;
        if (overrides.imageFactory) return overrides.imageFactory(p);
        return new MockBmp(200, 200);
      },
      LoadImageAsync: (_winId, p) => {
        const cookie = metrics.nextTaskId++;
        metrics.loadImageAsyncCalls.push({ cookie, path: p });
        if (typeof sandbox.on_load_image_done === 'function') {
          const bmp = overrides.imageFactory ? overrides.imageFactory(p) : new MockBmp(200, 200);
          sandbox.on_load_image_done(cookie, bmp, p);
        }
        return cookie;
      },
      CreateImage: (w, h) => {
        metrics.gdiCreateImageCalls++;
        return {
          Width: w,
          Height: h,
          GetGraphics: () => mockGr,
          ReleaseGraphics: () => {},
          CreateRawBitmap: () => ({ raw: true, Width: w, Height: h }),
        };
      },
    },
    utils: {
      FileTest: (p, mode) => {
        if (overrides.fileTestOverride) {
          const r = overrides.fileTestOverride(p, mode);
          if (r !== undefined) return r;
        }
        if (overrides.readFileOverride && overrides.readFileOverride(p) !== undefined) return true;
        if (writtenFiles.has(p) || fs.existsSync(p)) return true;
        // Clean-repo CI fallback when local user-data/stations/stations_catalog.json is gitignored
        if (/[\\/]user-data[\\/]stations[\\/]stations_catalog\.json$/i.test(String(p || ''))) return true;
        return false;
      },
      GetFileSize: () => 100,
      CheckFont: () => true,
      ReadTextFile: (p) => {
        if (overrides.readFileOverride) {
          const r = overrides.readFileOverride(p);
          if (r !== undefined) return r;
        }
        if (writtenFiles.has(p)) return String(writtenFiles.get(p));
        if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
        if (/[\\/]user-data[\\/]stations[\\/]stations_catalog\.json$/i.test(String(p || ''))) {
          return stubCatalogJson();
        }
        return '';
      },
      WriteTextFile: (p, txt) => { writtenFiles.set(p, String(txt)); return true; },
      ReadINI: (_f, sec, k) => {
        metrics.readIniCalls++;
        const key = `${sec}.${k}`;
        return iniStore.has(key) ? String(iniStore.get(key)) : '';
      },
      WriteINI: (f, sec, k, v) => {
        metrics.writeIniCalls.push({ f, sec, k, v });
        iniStore.set(`${sec}.${k}`, String(v));
        return true;
      },
      ...(overrides.enableUtilsRun ? {
        Run: (target) => { metrics.utilsRunCalls.push(target); return { OK: true, Win32Error: 0 }; },
      } : {}),
      SetClipboardText: (t) => { metrics.clipboardCalls.push(String(t)); },
      InputBox: (_winId, prompt, caption, defVal, errOnCancel) => {
        metrics.inputBoxCalls++;
        if (typeof overrides.inputBoxHandler === 'function') {
          return overrides.inputBoxHandler({ prompt, caption, defVal, errOnCancel });
        }
        return '';
      },
      HTTPRequestAsync: (type, url, headers, postData) => {
        const taskId = metrics.nextTaskId++;
        metrics.httpAsyncCalls.push({ taskId, type, url, headers, postData });
        if (!overrides.deferAsyncCallbacks) {
          const r = httpHandler(url, postData, type);
          if (typeof sandbox.on_http_request_done === 'function') {
            sandbox.on_http_request_done(taskId, (r.status ?? 200) === 200, r.responseText ?? '', r.status ?? 200, '{}');
          }
        }
        return taskId;
      },
      DownloadFileAsync: (url, dest) => {
        metrics.downloadAsyncCalls.push({ url, dest });
        writtenFiles.set(dest, 'img');
        if (typeof sandbox.on_download_file_done === 'function') {
          sandbox.on_download_file_done(dest, true, '');
        }
      },
    },
  };

  const included = new Set();
  const ctx = vm.createContext(sandbox);
  sandbox.include = (fp) => {
    let resolved = fp;
    if (overrides.profilePath && String(fp).toLowerCase().startsWith(String(overrides.profilePath).toLowerCase()) && !fs.existsSync(fp)) {
      resolved = PROFILE + String(fp).slice(String(overrides.profilePath).length);
    }
    const norm = path.resolve(resolved.replace(/\\/g, '/'));
    if (included.has(norm)) return;
    included.add(norm);
    metrics.includedFiles.push(path.basename(norm));
    const code = fs.readFileSync(norm, 'utf8');
    vm.runInContext(code, ctx, { filename: norm });
  };

  function runPaint() {
    metrics.inPaint = true;
    try {
      sandbox.on_paint(mockGr);
    } finally {
      metrics.inPaint = false;
    }
  }

  return { ctx, sandbox, mockGr, writtenFiles, drawnTexts, drawnRects, drawnImages, gradRects, metrics, tfMap, playlists, runPaint };
}

test('1. Native x64 architecture: foobar2000.exe & all required x64 components have PE Machine 0x8664', (t) => {
  if (!fs.existsSync(path.join(ROOT, 'foobar2000.exe'))) {
    t.skip('Local portable foobar2000.exe not present in clean repo checkout');
    return;
  }
  const checkX64 = (rel) => {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing x64 binary: ${rel}`);
    const b = fs.readFileSync(full);
    const pe = b.readUInt32LE(0x3c);
    assert.equal(b.readUInt16LE(pe + 4), 0x8664, `${rel} must be x64 (0x8664)`);
  };
  checkX64('foobar2000.exe');
  for (const c of ['foo_ui_columns', 'foo_uie_jsplitter']) {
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
  assert.ok(fcl.toString('utf8').includes('footuner_pro_console.js'), 'CONSOLE tab must be the FooTuner console panel');
  // The stock Console panel {3C85D0A9-19D5-4144-BCC2-949AB764233A} is no longer part of the layout
  assert.equal(fcl.includes(Buffer.from('a9d0853c' + 'd519' + '4441' + 'bcc2949ab764233a', 'hex')), false, 'native foo_uie_console must not be referenced');
});

test('3. Station migration: stations_catalog.json & Internet Radio.m3u8 are deduplicated and playable natively on x64', (t) => {
  const catFile = path.join(ROOT, 'user-data/stations/stations_catalog.json');
  if (!fs.existsSync(catFile)) {
    t.skip('Local user-data/stations/stations_catalog.json not present in clean repo checkout');
    return;
  }
  const cat = JSON.parse(fs.readFileSync(catFile, 'utf8'));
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

test('7. Hero performance guard: EraseOnRepaint=false, zero fake animation intervals, zero TitleFormat churn on dynamic_info', () => {
  const panels = [
    'profile/themes/footuner/js/pro/footuner_pro_header.js',
    'profile/themes/footuner/js/pro/footuner_pro_hero.js',
    'profile/themes/footuner/js/pro/footuner_pro_stations.js',
    'profile/themes/footuner/js/pro/footuner_pro_presets.js',
    'profile/themes/footuner/js/pro/footuner_pro_history.js',
  ];
  for (const rel of panels) {
    const e = createProSandbox({ width: 1200, height: 180 });
    e.sandbox.include(path.join(ROOT, rel));
    assert.equal(e.sandbox.window.EraseOnRepaint, false, `${rel} must set window.EraseOnRepaint = false to eliminate GDI flicker`);
  }

  const env = createProSandbox({ width: 900, height: 178, isVisible: true });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);
  env.runPaint();

  // Zero fake stereo animation timers at any viewport size or playback state
  assert.equal(env.metrics.activeIntervals.size, 0, 'Hero must NOT run any fake animation setInterval timer');
  assert.ok(!env.drawnTexts.some((t) => t.includes('STEREO SIGNAL') || t.includes('AUDIO MONITOR')), 'Fake STEREO SIGNAL visualizer must be removed');

  // Repeated on_playback_dynamic_info with unchanged codec/bitrate must allocate 0 TitleFormat objects and cause 0 repaints
  env.metrics.repaintCount = 0;
  env.metrics.titleFormatCalls = 0;
  for (let i = 0; i < 30; i++) env.sandbox.on_playback_dynamic_info();
  assert.equal(env.metrics.titleFormatCalls, 0, 'on_playback_dynamic_info must reuse cached TitleFormat objects');
  assert.equal(env.metrics.repaintCount, 0, 'on_playback_dynamic_info must not repaint when codec/bitrate unchanged');
});

test('8. Hero duplicate ICY metadata guard & non-blocking native HTTPRequestAsync / DownloadFileAsync', () => {
  const env = createProSandbox({
    width: 900,
    height: 178,
    httpHandler: (url) => {
      if (url.includes('itunes.apple.com')) {
        return { status: 200, responseText: JSON.stringify({ results: [{ artworkUrl100: 'https://example.com/100x100bb.jpg' }] }) };
      }
      if (url.includes('lrclib.net')) {
        return { status: 200, responseText: JSON.stringify([{ plainLyrics: 'Back in black' }]) };
      }
      return { status: 200, responseText: '{}' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);

  assert.equal(env.metrics.httpXhrCalls.length, 0, 'Hero must use native utils.HTTPRequestAsync instead of blocking ActiveX XMLHTTP');
  assert.ok(env.metrics.httpAsyncCalls.length >= 1, 'Hero must call native utils.HTTPRequestAsync');
  assert.ok(env.metrics.downloadAsyncCalls.length >= 1, 'Hero must use native utils.DownloadFileAsync for cover artwork');

  const reqsBefore = env.metrics.httpAsyncCalls.length;
  const dlBefore = env.metrics.downloadAsyncCalls.length;
  // Simulate duplicate ICY metadata packet with identical artist/title
  env.sandbox.on_playback_dynamic_info_track();
  env.sandbox.on_playback_dynamic_info_track();
  assert.equal(env.metrics.httpAsyncCalls.length, reqsBefore, 'Duplicate dynamic_info_track with same track must NOT re-fetch APIs or flash cover art');
  assert.equal(env.metrics.downloadAsyncCalls.length, dlBefore, 'Duplicate dynamic_info_track must NOT re-download cover art');
});

test('9. Header zero disk I/O (ReadINI) & zero TitleFormat allocations during on_paint and unchanged dynamic_info', () => {
  const env = createProSandbox({ width: 1480, height: 54 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 54);
  env.runPaint();

  env.metrics.readIniCalls = 0;
  env.metrics.titleFormatCalls = 0;
  env.metrics.repaintCount = 0;
  for (let i = 0; i < 30; i++) env.runPaint();
  assert.equal(env.metrics.readIniCalls, 0, 'Header on_paint must NEVER call utils.ReadINI synchronously on every frame');
  assert.equal(env.metrics.titleFormatCalls, 0, 'Header on_paint must reuse cached TitleFormat objects');

  for (let i = 0; i < 20; i++) env.sandbox.on_playback_dynamic_info();
  assert.equal(env.metrics.repaintCount, 0, 'Header on_playback_dynamic_info must not repaint when badge text is unchanged');
});

test('10. Header volume drag resets on mouse leave & zero overlapping hit zones across all widths (320px..1920px)', () => {
  const env = createProSandbox({ width: 1480, height: 54 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 54);
  env.runPaint();

  // Start dragging volume near right side (volRect is roughly 1480 - 14 - 28 - 10 - 104 = 1324..1428)
  env.sandbox.on_mouse_lbtn_down(1370, 27);
  const volAfterDown = env.sandbox.fb.Volume;
  env.sandbox.on_mouse_leave();
  // Move back into header WITHOUT mouse button pressed (mask=0)
  env.sandbox.on_mouse_move(1330, 27, 0);
  assert.equal(env.sandbox.fb.Volume, volAfterDown, 'Volume drag must cancel on mouse leave / unpressed move (never stuck dragging)');

  // Verify layout geometry at all widths: zero overlap between interactive zones and volRect
  for (const w of [320, 480, 720, 900, 1024, 1200, 1480, 1920]) {
    env.sandbox.on_size(w, 54);
    const layout = env.sandbox.FT_HEADER.getLayoutDebug ? env.sandbox.FT_HEADER.getLayoutDebug() : null;
    assert.ok(layout, 'FT_HEADER must expose getLayoutDebug() for deterministic layout verification');
    const boxes = layout.hitZones.slice();
    if (layout.volRect && layout.volRect.w > 0) boxes.push({ id: 'volRect', ...layout.volRect });
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
        const overlapY = a.y < b.y + b.h && b.y < a.y + a.h;
        assert.ok(!(overlapX && overlapY), `Header overlap at width ${w}px between ${a.id} (${a.x}..${a.x + a.w}) and ${b.id} (${b.x}..${b.x + b.w})`);
      }
    }
    if (w >= 1200) {
      const dirIds = layout.hitZones.filter((z) => z.kind === 'dir').map((z) => z.id);
      assert.equal(dirIds.length, 5, `All 5 directory buttons must be visible at ${w}px, got: ${dirIds.join(',')}`);
    }
  }
});

test('11. Native in-process station playback (zero foobar2000.exe process spawns) & click debounce', () => {
  const env = createProSandbox({ width: 310, height: 520, playlists: [{ name: 'Default', items: [] }] });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  env.sandbox.on_size(310, 520);
  env.runPaint();

  // Click first station row (HEADER_H=74 -> y=100)
  env.sandbox.on_mouse_lbtn_down(100, 100);
  env.sandbox.on_mouse_lbtn_up(100, 100);

  assert.equal(env.metrics.wshRunCalls.length, 0, 'playStation must NEVER spawn foobar2000.exe via WScript.Shell when native AddLocationsAsync is available');
  assert.equal(env.metrics.addLocationsAsyncCalls.length, 1, 'playStation must resolve missing station natively via fb.AddLocationsAsync');
  assert.equal(env.metrics.execDefaultActionCalls.length, 1, 'on_locations_added must start playback via plman.ExecutePlaylistDefaultAction');

  // Immediate rapid double-click on same station must be debounced
  env.sandbox.on_mouse_lbtn_down(100, 100);
  env.sandbox.on_mouse_lbtn_up(100, 100);
  assert.equal(env.metrics.execDefaultActionCalls.length, 1, 'Rapid double-click on same station must be debounced');
});

test('12. Pre-scaled bitmap caching: zero HighQualityBicubic resampling in on_paint & aspect-ratio preservation in Hero', () => {
  // Stations sidebar: paint 6 times -> logos resized once, never bicubic-scaled inside on_paint
  // Fixed catalog with logos, so the user's own station list cannot change the result
  const stEnv = createProSandbox({
    width: 310, height: 520,
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? stubCatalogJson() : undefined),
  });
  stEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  stEnv.sandbox.on_size(310, 520);
  stEnv.runPaint();
  const resizesAfterFirst = stEnv.metrics.resizeCalls;
  assert.ok(resizesAfterFirst > 0, 'Stations must pre-scale logos once via Resize()');
  stEnv.metrics.interpMode7DuringPaint = 0;
  for (let i = 0; i < 5; i++) stEnv.runPaint();
  assert.equal(stEnv.metrics.resizeCalls, resizesAfterFirst, 'Subsequent station paints must hit pre-scaled cache (0 extra Resize calls)');
  assert.equal(stEnv.metrics.interpMode7DuringPaint, 0, 'Stations on_paint must NOT run SetInterpolationMode(7) bicubic scaling per frame');

  // Hero panel: non-square 400x200 artwork must preserve 2:1 aspect ratio
  const heroEnv = createProSandbox({
    width: 900,
    height: 178,
    imageFactory: () => {
      const b = { Width: 400, Height: 200, GetColourSchemeJSON: () => '[]' };
      b.Resize = (nw, nh) => ({ Width: Math.round(nw), Height: Math.round(nh), GetColourSchemeJSON: () => '[]', Resize: b.Resize });
      return b;
    },
    tfMap: { '[%path%]': 'https://stream.zeno.fm/hm25xdd8mg0uv' },
  });
  heroEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  heroEnv.sandbox.on_size(900, 178);
  heroEnv.runPaint();
  assert.ok(heroEnv.drawnImages.length > 0, 'Hero must draw station artwork');
  const drawn = heroEnv.drawnImages[0];
  const ratio = drawn.dw / drawn.dh;
  assert.ok(Math.abs(ratio - 2.0) < 0.15, `Hero must preserve aspect ratio (~2.0), got ${drawn.dw}x${drawn.dh} (ratio=${ratio.toFixed(2)})`);
});

test('13. No double-header overdraw, safe GDI+ arcs at extreme tiny dimensions, and no buggy angle=0 FillGradRect on Hero', () => {
  const panels = [
    'profile/themes/footuner/js/pro/footuner_pro_header.js',
    'profile/themes/footuner/js/pro/footuner_pro_hero.js',
    'profile/themes/footuner/js/pro/footuner_pro_stations.js',
    'profile/themes/footuner/js/pro/footuner_pro_presets.js',
    'profile/themes/footuner/js/pro/footuner_pro_history.js',
  ];
  for (const rel of panels) {
    for (const [w, h] of [[40, 22], [120, 48], [260, 70], [320, 90]]) {
      const e = createProSandbox({ width: w, height: h });
      e.sandbox.include(path.join(ROOT, rel));
      e.sandbox.on_size(w, h);
      e.runPaint();
    }
  }

  // Stations header must be drawn ONCE per paint (using PushClip/PopClip), not twice
  const st = createProSandbox({ width: 310, height: 520 });
  st.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  st.sandbox.on_size(310, 520);
  st.runPaint();
  const headerDraws = st.drawnTexts.filter((t) => t === 'STATION DIRECTORY').length;
  assert.equal(headerDraws, 1, `Stations header should be drawn once per paint (found ${headerDraws})`);
  assert.equal(st.metrics.pushClipCount, st.metrics.popClipCount, 'PushClip/PopClip must be balanced');

  // History header must be drawn ONCE per paint
  const hi = createProSandbox({ width: 340, height: 420 });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 420);
  hi.runPaint();
  const histDraws = hi.drawnTexts.filter((t) => t === 'BROADCAST LOG').length;
  assert.equal(histDraws, 1, `History header should be drawn once per paint (found ${histDraws})`);
  assert.equal(hi.metrics.pushClipCount, hi.metrics.popClipCount, 'History PushClip/PopClip must be balanced');

  // Hero must not use buggy GDI+ angle=0 FillGradRect overwriting rounded card corners
  const he = createProSandbox({ width: 900, height: 178 });
  he.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  he.sandbox.on_size(900, 178);
  he.runPaint();
  const badGrads = he.gradRects.filter((g) => g.angle === 0);
  assert.equal(badGrads.length, 0, 'Hero must not use buggy GDI+ FillGradRect with angle=0 over rounded card');
});

test('14. Startup non-blocking: no 15MB Icecast yp.xml download at init, no synchronous full-library GetFileInfo scan, resilient fast CRB menu', () => {
  const env = createProSandbox({
    width: 1480,
    height: 54,
    libraryCount: 500,
    fileTestOverride: (p) => {
      if (String(p).endsWith('yp.xml')) return false;
      return undefined;
    },
    readFileOverride: (p) => {
      if (String(p).endsWith('crb_tags.json')) {
        return JSON.stringify([null, { name: 'rock', stationcount: 100 }, { name: 'jazz', stationcount: 50 }, { bad: true }]);
      }
      if (String(p).endsWith('crb_countries.json')) {
        return JSON.stringify([{ name: 'Egypt' }, { name: 'Germany' }]);
      }
      return undefined;
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));

  const ypDownloads = env.metrics.httpXhrCalls.filter((u) => String(u).includes('yp.xml'));
  assert.equal(ypDownloads.length, 0, 'Startup must NOT download 15MB dir.xiph.org/yp.xml automatically');
  assert.equal(env.metrics.getFileInfoCalls, 0, 'Startup must NOT synchronously scan all library GetFileInfo() items on the UI thread');

  // Calling crb_main_menu with malformed entries must not throw AND must skip empty letter submenus (only 2 countries + 2 tags -> far fewer than 67 menus)
  env.metrics.createPopupMenuCount = 0;
  env.sandbox.crb_main_menu();
  assert.ok(env.metrics.createPopupMenuCount < 15, `crb_main_menu must skip empty letter submenus (created ${env.metrics.createPopupMenuCount} menus)`);
});

test('15. History filters station-name-only placeholders and deduplicates across reconnect flickers', () => {
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const env = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? '[]' : undefined),
    tfMap: {
      '[%path%]': 'https://cast5.asurahosting.com/proxy/bear',
      '[%artist%]': '',
      '[%title%]': 'Bear Metal Radio',
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  // Initial connect only has station name and no artist -> must NOT pollute history
  let saved = env.writtenFiles.has(histPath) ? JSON.parse(env.writtenFiles.get(histPath)) : [];
  assert.equal(saved.length, 0, 'Station-name-only placeholder with empty artist must not pollute history');

  // Real song arrives
  env.tfMap['[%artist%]'] = 'Orphaned Land';
  env.tfMap['[%title%]'] = 'Birth Of The Three';
  env.sandbox.on_playback_dynamic_info_track();
  saved = JSON.parse(env.writtenFiles.get(histPath));
  assert.equal(saved.length, 1);

  // Brief reconnect sends station name, then same song again -> must NOT duplicate
  env.tfMap['[%artist%]'] = '';
  env.tfMap['[%title%]'] = 'Bear Metal Radio';
  env.sandbox.on_playback_dynamic_info_track();
  env.tfMap['[%artist%]'] = 'Orphaned Land';
  env.tfMap['[%title%]'] = 'Birth Of The Three';
  env.sandbox.on_playback_dynamic_info_track();
  saved = JSON.parse(env.writtenFiles.get(histPath));
  assert.equal(saved.length, 1, 'Reconnect flicker must NOT create duplicate back-to-back track history entries');
});

test('16. Clean on_script_unload resource teardown clears active timers and keeps zero Hero intervals', () => {
  const heroEnv = createProSandbox({ width: 900, height: 178 });
  heroEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  assert.equal(heroEnv.metrics.activeIntervals.size, 0, 'Hero must not spawn background animation intervals');
  assert.equal(typeof heroEnv.sandbox.on_script_unload, 'function', 'Hero must define on_script_unload');
  heroEnv.sandbox.on_script_unload();
  assert.equal(heroEnv.metrics.activeIntervals.size, 0, 'Hero on_script_unload leaves 0 intervals');

  const hdrEnv = createProSandbox({ width: 1480, height: 54 });
  hdrEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdrEnv.sandbox.FT_HEADER.setTempStatus('Test status');
  assert.ok(hdrEnv.metrics.activeTimeouts.size >= 1, 'Header schedules status timeout');
  assert.equal(typeof hdrEnv.sandbox.on_script_unload, 'function', 'Header must define on_script_unload');
  hdrEnv.sandbox.on_script_unload();
  assert.equal(hdrEnv.metrics.activeTimeouts.size, 0, 'Header on_script_unload must clear status timeout');
});

test('17. Zero startup ActiveX network storm from directory modules & Icecast duplicate download guard', () => {
  const env = createProSandbox({
    width: 1480,
    height: 54,
    fsoFilesExist: true,
    fileAgeMs: 2 * 86400000, // 2 days old -> expired
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  assert.equal(
    env.metrics.httpXhrCalls.length,
    0,
    `Header startup must fire 0 ActiveX XMLHTTP requests even when directory caches are >24h old (fired: ${env.metrics.httpXhrCalls.join(', ')})`
  );

  // Calling icecast_main_menu twice when ic_stations.json is empty/missing must NOT launch duplicate 15MB yp.xml downloads
  const icEnv = createProSandbox({
    width: 1480,
    height: 54,
    deferAsyncCallbacks: true,
    httpHandler: () => ({ status: 0, responseText: '' }),
    readFileOverride: (p) => (String(p).endsWith('ic_stations.json') ? '[]' : undefined),
  });
  // Override MockXMLHTTP to stay in-flight (not finish synchronously)
  icEnv.sandbox.ActiveXObject = function (id) {
    if (String(id).toLowerCase().includes('xmlhttp')) {
      return {
        open(_m, url) { icEnv.metrics.httpXhrCalls.push(url); },
        setRequestHeader() {},
        send() {},
      };
    }
    return { FolderExists: () => true, CreateFolder: () => {}, FileExists: () => true, GetFile: () => ({ DateLastModified: new Date().toUTCString() }), Run: () => 0 };
  };
  icEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  icEnv.metrics.httpXhrCalls.length = 0;
  icEnv.metrics.httpAsyncCalls.length = 0;
  icEnv.sandbox.icecast_main_menu();
  icEnv.sandbox.icecast_main_menu();
  const ypCalls = icEnv.metrics.httpAsyncCalls.map((r) => String(r.url)).concat(icEnv.metrics.httpXhrCalls.map(String)).filter((u) => u.includes('yp.xml'));
  assert.equal(ypCalls.length, 1, `Repeated Icecast clicks while downloading must not spawn duplicate yp.xml downloads (got ${ypCalls.length})`);
});

test('18. Track-switch on_playback_stop(2) must NOT flash Hero/Header/Stations/Presets to Standby/Idle', () => {
  // Hero
  const hero = createProSandbox({ width: 900, height: 178, isPlaying: true });
  hero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  hero.sandbox.on_size(900, 178);
  hero.runPaint();
  hero.metrics.repaintCount = 0;
  hero.sandbox.fb.IsPlaying = false;
  hero.sandbox.fb.GetNowPlaying = () => null;
  hero.sandbox.on_playback_stop(2); // reason 2 = starting another track
  assert.equal(hero.metrics.repaintCount, 0, 'Hero must ignore on_playback_stop(2) so station switches never flash STANDBY');

  // Header
  const hdr = createProSandbox({ width: 1480, height: 54, isPlaying: true });
  hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdr.sandbox.on_size(1480, 54);
  hdr.metrics.repaintCount = 0;
  hdr.sandbox.fb.IsPlaying = false;
  hdr.sandbox.on_playback_stop(2);
  assert.equal(hdr.metrics.repaintCount, 0, 'Header must ignore on_playback_stop(2) so station switches never flash Idle');

  // Real user stop (reason 0) MUST still update and repaint
  hdr.sandbox.on_playback_stop(0);
  assert.ok(hdr.metrics.repaintCount >= 1, 'Header must repaint on real user stop (reason 0)');

  // Stations & Presets
  const st = createProSandbox({ width: 310, height: 520, isPlaying: true });
  st.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  st.metrics.repaintCount = 0;
  st.sandbox.on_playback_stop(2);
  assert.equal(st.metrics.repaintCount, 0, 'Stations must ignore on_playback_stop(2)');

  const pr = createProSandbox({ width: 1480, height: 108, isPlaying: true });
  pr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
  pr.metrics.repaintCount = 0;
  pr.sandbox.on_playback_stop(2);
  assert.equal(pr.metrics.repaintCount, 0, 'Presets must ignore on_playback_stop(2)');
});

test('19. Vintage FM tuner faceplate renders static frequency dial with ZERO intervals and ZERO FillRoundRect bloat', () => {
  const env = createProSandbox({ width: 900, height: 178, isPlaying: true, isPaused: false });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);
  env.runPaint();

  assert.equal(env.metrics.fillRoundRectCalls, 0, `Vintage FM faceplate should use crisp hardware rects, not rounded SaaS pills (got ${env.metrics.fillRoundRectCalls})`);
  assert.ok(env.drawnTexts.some((t) => t === '88' || t.includes('MHz')), 'Vintage FM tuner dial must render frequency scale');

  // Pause -> Resume -> Resize must never spawn any animation interval
  env.sandbox.fb.IsPaused = true;
  env.sandbox.on_playback_pause(true);
  env.sandbox.fb.IsPaused = false;
  env.sandbox.on_playback_pause(false);
  env.sandbox.on_size(460, 178);
  env.sandbox.on_size(900, 178);
  assert.equal(env.metrics.activeIntervals.size, 0, 'Vintage FM faceplate must keep 0 animation intervals across pause/resume/resize');
});

test('20. Resize cache stability: resizing QuickPresets across 15 widths performs ZERO extra gdi.Image() disk reads', () => {
  const env = createProSandbox({ width: 1480, height: 108 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
  env.sandbox.on_size(1480, 108);
  env.runPaint();

  const initialReads = env.metrics.gdiImageCalls;
  assert.ok(initialReads > 0, 'Initial QuickPresets paint loads station logos');

  // Simulate live window drag across 15 widths & heights where iconSz changes pixel-by-pixel
  for (let step = 0; step < 15; step++) {
    const w = 1480 - step * 35;
    const h = 108 - (step % 12);
    env.sandbox.on_size(w, h);
    env.runPaint();
  }
  assert.equal(env.metrics.gdiImageCalls, initialReads, `Resizing QuickPresets must NOT re-read logos from disk on every pixel (initial=${initialReads}, after=${env.metrics.gdiImageCalls})`);
});

test('21. History filters station-name-prefix placeholders (e.g. "VMFM 91.7 - Your Alternative") and raw URLs', () => {
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const env = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? '[]' : undefined),
    tfMap: {
      '[%path%]': 'https://wvmw.streamguys1.com/live',
      '[%artist%]': 'Vanessa Williams',
      '[%title%]': 'What Child is This',
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  let saved = JSON.parse(env.writtenFiles.get(histPath));
  assert.equal(saved.length, 1);

  // Stream sends tagline placeholder "VMFM 91.7 - Your Alternative" with empty artist
  env.tfMap['[%artist%]'] = '';
  env.tfMap['[%title%]'] = 'VMFM 91.7 - Your Alternative';
  env.sandbox.on_playback_dynamic_info_track();

  // Stream sends raw URL as title with empty artist
  env.tfMap['[%title%]'] = 'https://wvmw.streamguys1.com/live';
  env.sandbox.on_playback_dynamic_info_track();

  // Real song resumes -> must NOT create duplicate entry
  env.tfMap['[%artist%]'] = 'Vanessa Williams';
  env.tfMap['[%title%]'] = 'What Child is This';
  env.sandbox.on_playback_dynamic_info_track();

  saved = JSON.parse(env.writtenFiles.get(histPath));
  assert.equal(saved.length, 1, `Station tagline/URL placeholders must not pollute or duplicate history (got: ${JSON.stringify(saved)})`);
});

test('22. Input & async edge cases: Header cursor resets off volRect, Stations/Presets ignore stray mouseup, and Hero handles taskId=0', () => {
  // 1) Header cursor resets to IDC_ARROW (32512) when leaving volRect to empty space
  const hdr = createProSandbox({ width: 1480, height: 54 });
  hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdr.sandbox.on_size(1480, 54);
  const lay = hdr.sandbox.FT_HEADER.getLayoutDebug();
  const vx = lay.volRect.x + 10;
  const vy = lay.volRect.y + 5;
  hdr.sandbox.on_mouse_move(vx, vy, 0);
  assert.equal(hdr.metrics.setCursorCalls.at(-1), 32649, 'Hovering volume slider sets IDC_HAND');
  hdr.sandbox.on_mouse_move(lay.volRect.x - 80, 27, 0); // empty space left of mute
  assert.equal(hdr.metrics.setCursorCalls.at(-1), 32512, 'Moving off volume slider onto empty header space must reset cursor to IDC_ARROW');

  // 2) Stations must NOT play a station on stray lbtn_up without matching lbtn_down on that row
  const st = createProSandbox({ width: 310, height: 520, playlists: [{ name: 'Default', items: [] }] });
  st.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  st.sandbox.on_size(310, 520);
  st.sandbox.on_mouse_lbtn_up(100, 100); // no prior lbtn_down on row 0
  assert.equal(st.metrics.addLocationsAsyncCalls.length, 0, 'Stations must ignore stray lbtn_up without matching lbtn_down');
  assert.equal(st.metrics.execDefaultActionCalls.length, 0);

  // 3) Presets must NOT play a preset on stray lbtn_up without matching lbtn_down on that slot
  const pr = createProSandbox({ width: 1480, height: 108, playlists: [{ name: 'Default', items: [] }] });
  pr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
  pr.sandbox.on_size(1480, 108);
  pr.sandbox.on_mouse_lbtn_up(150, 54, 0); // no prior lbtn_down on slot 0
  assert.equal(pr.metrics.addLocationsAsyncCalls.length, 0, 'Presets must ignore stray lbtn_up without matching lbtn_down');

  // 4) Hero must accept async taskId === 0 without dropping callback or falling back to ActiveX XMLHTTP
  const hero = createProSandbox({
    width: 900,
    height: 178,
    startTaskId: 0,
    deferAsyncCallbacks: true,
    tfMap: { '[%artist%]': 'Pink Floyd', '[%title%]': 'Time' },
  });
  hero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  // Flush any deferred init timeout if present
  for (const { fn } of [...hero.metrics.activeTimeouts.values()]) fn();
  assert.equal(hero.metrics.httpXhrCalls.length, 0, 'Hero must NOT fall back to ActiveX XMLHTTP when HTTPRequestAsync returns taskId 0');
  const firstTask = hero.metrics.httpAsyncCalls.find((c) => c.taskId === 0);
  assert.ok(firstTask, 'Expected a task with taskId === 0');
  // Deliver response for taskId 0 (iTunes or lrclib) and verify it does not drop
  if (firstTask.url.includes('lrclib')) {
    hero.sandbox.on_http_request_done(0, true, JSON.stringify([{ plainLyrics: 'Ticking away the moments' }]), 200, '{}');
    const txtKey = [...hero.writtenFiles.keys()].find((k) => k.endsWith('.txt') && k.includes('Pink Floyd'));
    assert.ok(txtKey, 'Callback for taskId === 0 must be invoked and write lyrics');
  } else {
    hero.sandbox.on_http_request_done(0, true, JSON.stringify({ results: [{ artworkUrl100: 'https://example.com/100x100bb.jpg' }] }), 200, '{}');
    assert.ok(hero.metrics.downloadAsyncCalls.length >= 1, 'Callback for taskId === 0 must be invoked and download artwork');
  }
});

test('23. Hero static card cache: visualizer animation repaints execute ZERO GDI+ FillRoundRect/GdiDrawText calls after initial build', () => {
  const env = createProSandbox({ width: 900, height: 178, isPlaying: true, isPaused: false });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);
  env.runPaint(); // Builds static card cache once

  // Subsequent 10 animation ticks + paints must reuse cached static card bitmap (0 FillRoundRect, 0 GdiDrawText)
  env.metrics.fillRoundRectCalls = 0;
  env.metrics.gdiDrawTextCalls = 0;
  for (let i = 0; i < 10; i++) {
    for (const { fn } of env.metrics.activeIntervals.values()) fn();
    env.runPaint();
  }
  assert.equal(env.metrics.fillRoundRectCalls, 0, `Hero viz animation paints must reuse cached static card (0 FillRoundRect), got ${env.metrics.fillRoundRectCalls}`);
  assert.equal(env.metrics.gdiDrawTextCalls, 0, `Hero viz animation paints must reuse cached static card (0 GdiDrawText), got ${env.metrics.gdiDrawTextCalls}`);
});

test('24. Hero must NOT fire Last.fm/iTunes/LRCLIB API queries using fallback station genre when stream %artist% is empty', () => {
  const env = createProSandbox({
    width: 900,
    height: 178,
    tfMap: {
      '[%path%]': 'https://wvmw.streamguys1.com/live',
      '[%artist%]': '',
      '[%title%]': 'VMFM 91.7 - Your Alternative',
      '[%codec%]': 'aac',
      '[%bitrate%]': '96',
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);
  env.runPaint();
  assert.equal(
    env.metrics.httpAsyncCalls.length,
    0,
    `Hero must NOT query Last.fm/iTunes/LRCLIB when stream %artist% is empty (fired: ${env.metrics.httpAsyncCalls.map((c) => c.url).join(', ')})`
  );
  assert.equal(env.metrics.httpXhrCalls.length, 0);
});

test('25. Hero cursor reset on mouse leave & stray mouseup guard on rating stars and Swap A/T', () => {
  const env = createProSandbox({ width: 900, height: 178, isPlaying: true });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 178);
  env.runPaint();

  // Hover first star (infoX ~= 10 + 14 + 148 + 18 = 190, rowY ~= 8 + 170 - 28 = 150)
  env.sandbox.on_mouse_move(196, 156);
  assert.equal(env.metrics.setCursorCalls.at(-1), 32649, 'Hovering Hero star sets IDC_HAND');

  // Leaving Hero must reset cursor back to IDC_ARROW (32512)
  env.sandbox.on_mouse_leave();
  assert.equal(env.metrics.setCursorCalls.at(-1), 32512, 'Hero on_mouse_leave must reset cursor to IDC_ARROW');

  // Re-hover first star then release mouse WITHOUT prior on_mouse_lbtn_down -> must NOT rate track!
  env.sandbox.on_mouse_move(196, 156);
  env.sandbox.on_mouse_lbtn_up(196, 156);
  assert.equal(env.metrics.contextCmdCalls.length, 0, 'Hero must ignore stray lbtn_up on rating stars without matching lbtn_down');
});

test('26. Header startup lazy-loads legacy directory libs, opt-in legacy + Stream passes all 5 url2mtag.bat args, and directory status surfaces in Header UI', () => {
  const env = createProSandbox({
    width: 1480,
    height: 54,
    inputBoxHandler: () => 'https://stream.example.com/radio.mp3',
    properties: {ft_legacy_probe:true},
    fileTestOverride: (p) => (/(?:ffprobe|jq)\.exe$/i.test(String(p)) ? true : undefined),
    readFileOverride: (p) => (String(p).endsWith('ic_stations.json') ? '[' : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 54);
  env.runPaint();

  // 1) Startup must NOT eagerly include heavy legacy directory scripts (lodash/helpers/he/crb/tunein/live365/icecast)
  const eagerLegacy = env.metrics.includedFiles.filter((f) => ['lodash.min.js', 'helpers.js', 'he.js', 'crb.js', 'tunein.js', 'live365.js', 'icecast.js'].includes(f));
  assert.deepEqual(eagerLegacy, [], `Header must lazy-load legacy directory scripts on demand instead of parsing at startup: ${eagerLegacy.join(', ')}`);

  // 2) Clicking Icecast when ic_stations.json is broken must report the problem
  const lay = env.sandbox.FT_HEADER.getLayoutDebug();
  const iceBtn = lay.hitZones.find((z) => z.id === 'dir_icecast');
  assert.ok(iceBtn, 'Icecast button must exist at 1480px');
  env.sandbox.on_mouse_lbtn_down(iceBtn.x + 5, iceBtn.y + 5);
  env.sandbox.on_mouse_lbtn_up(iceBtn.x + 5, iceBtn.y + 5);
  const iceStatus = env.metrics.notifyCalls.filter((n) => n.name === 'tunein').map((n) => String(n.info));
  assert.ok(iceStatus.some((t) => /icecast directory/i.test(t)), `Icecast must report its directory status, got: ${iceStatus.join(' | ')}`);

  // 3) Clicking + Stream must pass all 5 required args (url, tempfilename, streamid, ffprobe_exe, jq_exe) to url2mtag.bat
  const urlBtn = lay.hitZones.find((z) => z.id === 'dir_url');
  assert.ok(urlBtn, '+ Stream button must exist at 1480px');
  env.metrics.wshRunCalls.length = 0;
  env.sandbox.on_mouse_lbtn_down(urlBtn.x + 5, urlBtn.y + 5);
  env.sandbox.on_mouse_lbtn_up(urlBtn.x + 5, urlBtn.y + 5);
  const batCall = env.metrics.wshRunCalls.find((c) => String(c).includes('url2mtag.bat'));
  assert.ok(batCall, '+ Stream must launch url2mtag.bat');
  assert.ok(String(batCall).includes('ffprobe.exe') && String(batCall).includes('jq.exe'), `+ Stream must pass ffprobe_exe and jq_exe args to url2mtag.bat, got: ${batCall}`);
});

test('27. CRB URL-encodes country/tag queries, emits station paging payload, and aligns overlay under clicked button', () => {
  const env = createProSandbox({
    width: 1480,
    height: 54,
    readFileOverride: (p) => {
      if (String(p).endsWith('crb_countries.json')) return JSON.stringify([{ name: 'United States' }]);
      if (String(p).endsWith('crb_tags.json')) return JSON.stringify([{ name: 'rock & roll', stationcount: 42 }]);
      if (String(p).endsWith('crb_stats.json')) return JSON.stringify({ stations: 100 });
      return undefined;
    },
    httpHandler: () => ({
      status: 200,
      responseText: JSON.stringify(Array.from({ length: 100 }, (_, i) => ({
        name: `Station ${i}`,
        url_resolved: `https://example.com/s${i}`,
        stationuuid: `uuid-${i}`,
        clickcount: 10,
        bitrate: 128,
        codec: 'MP3',
      }))),
    }),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 54);
  const lay = env.sandbox.FT_HEADER.getLayoutDebug();
  const crbBtn = lay.hitZones.find((z) => z.id === 'dir_crb');
  env.sandbox.on_mouse_lbtn_down(crbBtn.x + 5, crbBtn.y + 5);
  env.sandbox.on_mouse_lbtn_up(crbBtn.x + 5, crbBtn.y + 5);

  const openNote = env.metrics.notifyCalls.find((n) => n.name === 'footuner_crb_ui_open');
  assert.ok(openNote, 'Clicking RadioBrowser must dispatch footuner_crb_ui_open');
  assert.ok(Number(openNote.info) >= crbBtn.x && Number(openNote.info) <= crbBtn.x + crbBtn.w,
    `CRB menu must align under clicked button (x=${crbBtn.x}..${crbBtn.x + crbBtn.w}), got ${openNote.info}`);

  // Simulate Stations overlay selecting country "United States" -> Header URL-encodes query and publishes stations
  env.sandbox.on_notify_data('footuner_crb_ui_action', JSON.stringify({ action: 'search', kind: 'country', value: 'United States' }));
  const countryReq = env.metrics.httpAsyncCalls.map((r) => String(r.url)).concat(env.metrics.httpXhrCalls.map(String)).find((u) => u.includes('country='));
  assert.ok(countryReq, 'CRB must request country search');
  assert.ok(String(countryReq).includes('country=United%20States'), `CRB must URL-encode country names, got: ${countryReq}`);
  const stNote = env.metrics.notifyCalls.find((n) => n.name === 'footuner_crb_ui_stations');
  assert.ok(stNote, 'CRB must publish footuner_crb_ui_stations payload to overlay');
  const parsedSt = JSON.parse(stNote.info);
  assert.equal(parsedSt.stations.length, 100, 'CRB station payload must preserve all 100 stations');
});

test('28. Stations/History stray mouseup guards & History filters live ICY stream station bumpers with empty artist', () => {
  // 1) Stations: pressing down on row 0 and releasing over search bar must NOT open InputBox
  const st = createProSandbox({ width: 310, height: 520 });
  st.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  st.sandbox.on_size(310, 520);
  st.runPaint();
  st.sandbox.on_mouse_lbtn_down(100, 100); // row 0
  st.sandbox.on_mouse_lbtn_up(100, 48);    // searchRect (y=34..64)
  assert.equal(st.metrics.inputBoxCalls, 0, 'Stations must NOT open search InputBox on stray mouseup from a station row');

  // 2) History: stray lbtn_up without matching lbtn_down must NOT copy to clipboard
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const hi = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? JSON.stringify([{ time: '07:00', title: 'Time', artist: 'Pink Floyd', station: 'Rock' }]) : undefined),
    tfMap: {
      '[%path%]': 'https://stream.example.com/prog',
      '[%artist%]': '',
      '[%title%]': 'ISKC Rock Radio',
    },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 420);
  hi.sandbox.on_mouse_lbtn_up(100, 60); // stray mouseup on row 0 without lbtn_down
  assert.equal(hi.metrics.clipboardCalls.length, 0, 'History must ignore stray lbtn_up without matching lbtn_down');

  // 3) History: live http(s) stream bumper with empty artist ("ISKC Rock Radio" / "Your Home For The Holidays") must NOT pollute history
  hi.tfMap['[%title%]'] = 'Your Home For The Holidays';
  hi.sandbox.on_playback_dynamic_info_track();
  const saved = hi.writtenFiles.has(histPath) ? JSON.parse(hi.writtenFiles.get(histPath)) : [{ title: 'Time' }];
  assert.equal(saved.length, 1, `Live stream empty-artist bumpers must NOT pollute Track History, got: ${JSON.stringify(saved)}`);
});

test('29. playStation fallback NEVER passes /add (which only enqueues without playing)', () => {
  const env = createProSandbox({ width: 310, height: 520 });
  delete env.sandbox.fb.AddLocationsAsync;
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  vm.runInContext("FT_PRO.playStation({ name: '48FM', url: 'https://stream.48fm.com:8000/public', m3u8: '' });", env.ctx);
  assert.equal(env.metrics.wshRunCalls.length, 1, 'Fallback must invoke foobar2000.exe when AddLocationsAsync is absent');
  const cmd = String(env.metrics.wshRunCalls[0]);
  assert.ok(cmd.includes('/immediate'), `Fallback must use /immediate, got: ${cmd}`);
  assert.ok(!cmd.includes('/add'), `Fallback must NOT use /add (prevents enqueuing without playing), got: ${cmd}`);
});

test('30. Zero legacy x86 /run_main: CLI parameters remain anywhere & openAddedStation adds/plays natively', () => {
  const jsDirs = [
    path.join(ROOT, 'profile/themes/footuner/js'),
    path.join(ROOT, 'profile/themes/footuner/js/pro'),
  ];
  const offenders = [];
  for (const dir of jsDirs) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js')) continue;
      const content = fs.readFileSync(path.join(dir, f), 'utf8');
      if (/\/run_main:/i.test(content)) offenders.push(f);
    }
  }
  assert.deepEqual(offenders, [], `Legacy x86 /run_main: found in: ${offenders.join(', ')}`);

  const tagsPath = path.join(ROOT, 'user-data\\mtags\\Test Radio - 1234567890\\Test Radio - 1234567890.tags');
  const m3uPath = tagsPath.replace(/\.tags$/i, '.m3u8');
  const notifications = [];
  const env = createProSandbox({
    width: 1480,
    height: 54,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(tagsPath)
      ? JSON.stringify([{ '@': 'https://example.com/live.mp3', STREAM_CRB_NAME: 'Test Radio FM', STREAM_CRB_GENRE: 'Jazz', STREAM_CRB_BITRATE: '192' }])
      : undefined),
  });
  env.sandbox.utils.FileTest = (p) => path.resolve(p) === path.resolve(tagsPath) || env.writtenFiles.has(p) || fs.existsSync(p);
  env.sandbox.window.NotifyOthers = (n, info) => notifications.push({ n, info });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));

  const ok = env.sandbox._ftOpenAddedStation(tagsPath);
  assert.equal(ok, true, '_ftOpenAddedStation must succeed');
  assert.equal(env.metrics.wshRunCalls.length, 0, 'Must add/play natively without spawning foobar2000.exe');
  assert.ok(env.writtenFiles.has(m3uPath), 'Must generate native x64 .m3u8 sibling file');
  assert.ok(String(env.writtenFiles.get(m3uPath)).includes('https://example.com/live.mp3'), 'Generated .m3u8 must contain stream URL');
  assert.ok(notifications.some((x) => x.n === 'footuner_reload_stations'), 'Must notify Station Directory sidebar to reload');
});

test('31. Issue #1 regression: clean clone without samples/helpers.js or lodash.min.js boots with ZERO TDZ or fso/_isFile errors', () => {
  const logs = [];
  const env = createProSandbox({
    width: 1480,
    height: 60,
    fileTestOverride: (p) => {
      const s = String(p).toLowerCase();
      if (s.includes('helpers.js') || s.includes('lodash.min.js')) return false;
      return undefined;
    },
  });
  env.sandbox.console.log = (...a) => logs.push(a.join(' '));

  // Header panel must load & render with zero TDZ error
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 60);
  env.runPaint();

  // Trigger all 4 directory modules on a clean install lacking samples/helpers.js & lodash.min.js
  env.sandbox.tunein_main_menu();
  env.sandbox.crb_main_menu();
  env.sandbox.live365_main_menu();
  env.sandbox.icecast_main_menu();

  const loadWarns = logs.filter((l) => l.includes('dir module load warn'));
  assert.deepEqual(loadWarns, [], `Clean install without samples/helpers.js must load all dir modules cleanly: ${loadWarns.join('; ')}`);
  assert.equal(typeof env.sandbox.fso, 'object', 'Fallback shim must provide fso');
  assert.equal(typeof env.sandbox._isFile, 'function', 'Fallback shim must provide _isFile');
  assert.equal(typeof env.sandbox._jsonParse, 'function', 'Fallback shim must provide _jsonParse');
  assert.equal(typeof env.sandbox._.forEach, 'function', 'Fallback shim must provide _.forEach');
});

test('32. Zero-binary direct stream add, PyRadio CSV / M3U8 import & export, and BOM-free JSON writes', () => {
  const env = createProSandbox({
    width: 1480,
    height: 60,
    inputBoxHandler: () => 'https://icecast.radiofrance.fr/fip-hifi.aac',
    fileTestOverride: (p) => {
      const s = String(p).toLowerCase();
      if (s.endsWith('ffprobe.exe') || s.endsWith('jq.exe')) return false;
      return undefined;
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 60);

  // Clicking + Stream without ffprobe.exe / jq.exe must register & play natively via pure JS (zero url2mtag.bat spawn)
  const lay = env.sandbox.FT_HEADER.getLayoutDebug();
  const urlBtn = lay.hitZones.find((z) => z.id === 'dir_url');
  env.sandbox.on_mouse_lbtn_down(urlBtn.x + 5, urlBtn.y + 5);
  env.sandbox.on_mouse_lbtn_up(urlBtn.x + 5, urlBtn.y + 5);
  assert.equal(env.metrics.wshRunCalls.length, 0, 'Zero-binary direct stream add must not require url2mtag.bat/ffprobe.exe');
  assert.ok(env.metrics.addLocationsAsyncCalls.length >= 1, 'Direct stream add must play natively via AddLocationsAsync');

  // Verify BOM-free JSON catalog write
  const catPath = path.join(ROOT, 'user-data\\stations\\stations_catalog.json');
  assert.ok(env.writtenFiles.has(catPath), 'Direct stream add must persist stations_catalog.json');
  const rawCat = env.writtenFiles.get(catPath);
  assert.ok(!rawCat.startsWith('\uFEFF'), 'Saved catalog JSON must NOT have UTF-8 BOM');
  assert.ok(JSON.parse(rawCat).stations.some((s) => s.url === 'https://icecast.radiofrance.fr/fip-hifi.aac'));

  // Export to M3U8 and PyRadio CSV, then import PyRadio CSV with a brand new station
  const csvPath = path.join(ROOT, 'user-data\\stations\\pyradio_import.csv');
  env.writtenFiles.set(csvPath, 'Name,URL,Genre\r\n"FIP Radio, Paris",https://icecast.radiofrance.fr/fip-hifi.aac,Eclectic\r\nWFMU,https://stream0.wfmu.org/freeform-128k,Freeform\r\n');
  const imp = vm.runInContext(`FT_PRO.importStationsFromFile(${JSON.stringify(csvPath)})`, env.ctx);
  assert.equal(imp.ok, true);
  assert.equal(imp.added, 1, 'CSV import must deduplicate existing FIP URL and add WFMU');

  const m3uOut = vm.runInContext('FT_PRO.exportCatalogToM3u()', env.ctx);
  const csvOut = vm.runInContext('FT_PRO.exportCatalogToCsv()', env.ctx);
  assert.equal(m3uOut.ok, true);
  assert.equal(csvOut.ok, true);
  assert.ok(String(env.writtenFiles.get(csvOut.path)).includes('WFMU,https://stream0.wfmu.org/freeform-128k,Freeform'));
});

test('33. iTunes artist-verified cover art rejects mismatches, ICY Artist-Title split works safely, and rich audio telemetry renders', () => {
  // 1) Mismatched iTunes result (My Little Pony for Forgotten Tales) MUST be rejected
  const mismatchEnv = createProSandbox({
    width: 900,
    height: 204,
    tfMap: {
      '[%artist%]': 'Forgotten Tales',
      '[%title%]': 'Far Away',
      '[%codec%]': 'mp3',
      '[%bitrate%]': '128',
      '[%samplerate%]': '44100',
      '[%channels%]': '2',
    },
    httpHandler: (url) => {
      if (url.includes('itunes.apple.com')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            results: [{ artistName: 'My Little Pony', trackName: 'Far Away', artworkUrl100: 'https://example.com/mlp-100x100bb.jpg' }],
          }),
        };
      }
      return { status: 200, responseText: '[]' };
    },
  });
  mismatchEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  mismatchEnv.sandbox.on_size(900, 204);
  mismatchEnv.runPaint();
  assert.equal(mismatchEnv.metrics.downloadAsyncCalls.length, 0, 'Hero must reject unrelated iTunes artwork when artistName does not match');
  assert.ok(mismatchEnv.drawnTexts.some((t) => t.includes('44.1 kHz') && t.includes('Stereo')), 'Hero must display sample rate and channel telemetry');

  // 2) ICY "Artist - Title" splitting: splits real tracks, rejects station callsigns
  const splitOk = vm.runInContext(`FT_PRO.splitIcyArtistTitle('', 'Miles Davis - So What', 'Best Smooth Jazz')`, mismatchEnv.ctx);
  assert.equal(splitOk.artist, 'Miles Davis');
  assert.equal(splitOk.title, 'So What');
  const splitRejected = vm.runInContext(`FT_PRO.splitIcyArtistTitle('', 'WFMU 91.1 FM - Freeform Radio', 'WFMU')`, mismatchEnv.ctx);
  assert.equal(splitRejected.artist, '', 'Station callsign with FM/frequency must not be misparsed as an artist');
});

test('34. Competitor-inspired features: Hero Copy/YT, History YT & Export, Stations collapsible genre groups, Header Sleep Timer', () => {
  // 1) Hero YT Search & Copy buttons
  const hero = createProSandbox({ width: 900, height: 204, tfMap: { '[%artist%]': 'Pink Floyd', '[%title%]': 'Echoes' } });
  hero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  hero.sandbox.on_size(900, 204);
  hero.runPaint();
  assert.equal(vm.runInContext('copyNowPlaying()', hero.ctx), true);
  assert.equal(hero.metrics.clipboardCalls.at(-1), 'Pink Floyd - Echoes');
  assert.equal(vm.runInContext('lookupNowPlayingYouTube()', hero.ctx), true);
  assert.ok(String(hero.metrics.wshRunCalls.at(-1)).includes('youtube.com/results?search_query=Pink%20Floyd%20Echoes'));

  // 2) History Export (.txt & .csv) and YT lookup
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const hi = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? JSON.stringify([{ time: '14:20', title: 'Time', artist: 'Pink Floyd', station: 'Prog FM' }]) : undefined),
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 420);
  hi.runPaint();
  const txtOut = vm.runInContext("exportHistoryToFile('txt')", hi.ctx);
  const csvOut = vm.runInContext("exportHistoryToFile('csv')", hi.ctx);
  assert.ok(txtOut && String(hi.writtenFiles.get(txtOut)).includes('[14:20] Pink Floyd - Time  (Prog FM)'));
  assert.ok(csvOut && String(hi.writtenFiles.get(csvOut)).includes('14:20,Pink Floyd,Time,Prog FM'));
  assert.equal(vm.runInContext('lookupHistoryYouTube(0)', hi.ctx), true);
  assert.ok(String(hi.metrics.wshRunCalls.at(-1)).includes('youtube.com/results?search_query=Pink%20Floyd%20Time'));

  // 3) Stations Traydio-style collapsible genre groups
  const st = createProSandbox({ width: 330, height: 520 });
  st.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  st.sandbox.on_size(330, 520);
  st.runPaint();
  const flatCount = vm.runInContext('displayRows.length', st.ctx);
  vm.runInContext('toggleGroupMode()', st.ctx);
  const groupedCount = vm.runInContext('displayRows.length', st.ctx);
  assert.ok(groupedCount > flatCount, 'Grouped mode must insert collapsible genre header rows');
  // Click first group header at y = HEADER_H + 10 = 84 to collapse it
  st.sandbox.on_mouse_lbtn_down(60, 84);
  st.sandbox.on_mouse_lbtn_up(60, 84);
  const afterCollapseCount = vm.runInContext('displayRows.length', st.ctx);
  assert.ok(afterCollapseCount < groupedCount, 'Clicking a genre group header must collapse its stations');

  // 4) Header Tunexori-style Sleep Timer countdown, stop, and clean unload
  let stopped = false;
  const hdr = createProSandbox({ width: 1480, height: 60, isPlaying: true });
  hdr.sandbox.fb.Stop = () => { stopped = true; };
  hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdr.sandbox.on_size(1480, 60);
  hdr.sandbox.FT_HEADER.setSleepTimer(30);
  assert.ok(hdr.sandbox.FT_HEADER.getSleepRemainingMin() >= 29);
  assert.equal(hdr.metrics.activeIntervals.size, 1, 'Active sleep timer schedules 1 interval');
  hdr.sandbox.on_script_unload();
  assert.equal(hdr.metrics.activeIntervals.size, 0, 'Header unload must clear active sleep timer interval');
  assert.equal(stopped, false);
});

test('35. Typography & WCAG 2.2 AA contrast guard: all primary, secondary, and muted theme tokens achieve >= 4.5:1 against #131722', () => {
  const env = createProSandbox();
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const theme = vm.runInContext('FT_PRO.THEME', env.ctx);

  function relLum(argb) {
    const ch = [(argb >> 16) & 0xFF, (argb >> 8) & 0xFF, argb & 0xFF].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? (s / 12.92) : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function contrastRatio(c1, c2) {
    const l1 = relLum(c1), l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  for (const key of ['textPrimary', 'textSecondary', 'textMuted', 'accent', 'amber', 'info']) {
    const cr = contrastRatio(theme[key], theme.surface1);
    assert.ok(cr >= 4.5, `THEME.${key} contrast vs surface1 (#131722) must be >= 4.5:1 (WCAG AA), got ${cr.toFixed(2)}:1`);
  }
});

test('36. Zero-binary clean-clone directory adding works across ALL 4 directories (CRB, TuneIn, Live365, Icecast) + pure-JS Icecast yp.xml parser', async () => {
  const sampleYpXml = `<?xml version="1.0" encoding="UTF-8"?>
<directory>
  <entry>
    <server_name>FIP &amp; Friends</server_name>
    <listen_url>https://icecast.radiofrance.fr/fip-hifi.aac</listen_url>
    <server_type>audio/aac</server_type>
    <bitrate>192</bitrate>
    <genre>Eclectic &amp; Jazz</genre>
  </entry>
</directory>`;

  const env = createProSandbox({
    width: 1480,
    height: 60,
    fileTestOverride: (p) => {
      const s = String(p).toLowerCase();
      if (s.endsWith('ffprobe.exe') || s.endsWith('jq.exe') || s.endsWith('xidel.exe') || s.endsWith('ic_stations.json')) return false;
      return undefined;
    },
    httpHandler: (url) => {
      if (String(url).includes('yp.xml')) return { status: 200, responseText: sampleYpXml };
      return { status: 200, responseText: '[]' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.ensureDirModulesLoaded();

  // 1) Icecast pure-JS yp.xml parsing without xidel.exe
  env.sandbox.icecast_yp_get();
  const icJsonPath = path.join(ROOT, 'profile\\themes\\footuner\\ic_stations.json');
  assert.ok(env.writtenFiles.has(icJsonPath), 'Icecast must parse yp.xml in pure JS and write ic_stations.json when xidel.exe is absent');
  const parsedIc = JSON.parse(env.writtenFiles.get(icJsonPath));
  assert.equal(parsedIc[0][0].name, 'FIP & Friends');
  assert.equal(parsedIc[0][0].genre, 'Eclectic & Jazz');

  // 2) Zero-binary pure-JS add for TuneIn, Live365, Icecast, and CRB (zero WScript.Shell / ffprobe spawns)
  await env.sandbox.tunein2mtag(0, 'https://stream0.wfmu.org/freeform-128k', 'WFMU Freeform', '', 's12345', 'station');
  env.sandbox.live3652mtag({ name: 'Live365 Chill', url: 'https://streaming.live365.com/a12345', mount_id: 'a12345', genres: 'Chillout' });
  env.sandbox.ic2mtag(parsedIc[0][0]);
  env.sandbox.crb2mtag({ name: 'NTS 1', url: 'https://stream-relay-geo.ntslive.net/stream', stationuuid: 'nts-1', tags: 'Eclectic', codec: 'MP3', bitrate: 128 });

  assert.equal(env.metrics.wshRunCalls.length, 0, 'Zero-binary clean clone must NOT spawn .bat / ffprobe / xidel processes');
  const catPath = path.join(ROOT, 'user-data\\stations\\stations_catalog.json');
  const saved = JSON.parse(env.writtenFiles.get(catPath)).stations;
  assert.ok(saved.some((s) => s.url === 'https://stream0.wfmu.org/freeform-128k' && s.name === 'WFMU Freeform'));
  assert.ok(saved.some((s) => s.url === 'https://streaming.live365.com/a12345' && s.name === 'Live365 Chill'));
  assert.ok(saved.some((s) => s.url === 'https://icecast.radiofrance.fr/fip-hifi.aac' && s.name === 'FIP & Friends'));
  assert.ok(saved.some((s) => s.url === 'https://stream-relay-geo.ntslive.net/stream' && s.name === 'NTS 1'));
});

test('37. Same-host direct streams never overwrite each other; PyRadio Group,- / encoding columns & M3U8 group-title parse accurately', () => {
  const env = createProSandbox({ width: 1480, height: 60 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));

  // Two unnamed streams on the exact same host must stay distinct with unique .m3u8 paths
  const s1 = vm.runInContext(`FT_PRO.addDirectStation({ url: 'https://icecast.radiofrance.fr/fip-hifi.aac' }, false)`, env.ctx);
  const s2 = vm.runInContext(`FT_PRO.addDirectStation({ url: 'https://icecast.radiofrance.fr/fiprock-hifi.aac' }, false)`, env.ctx);
  assert.notEqual(s1.name, s2.name, 'Distinct streams on the same host must derive distinct readable names');
  assert.notEqual(s1.m3u8, s2.m3u8, 'Distinct streams must never overwrite each other\'s .m3u8 files');
  const saved = JSON.parse(env.writtenFiles.get(path.join(ROOT, 'user-data\\stations\\stations_catalog.json'))).stations;
  assert.ok(saved.some((s) => s.url === 'https://icecast.radiofrance.fr/fip-hifi.aac'));
  assert.ok(saved.some((s) => s.url === 'https://icecast.radiofrance.fr/fiprock-hifi.aac'));

  // Real PyRadio CSV with group headers ("Brazil,-") and column-3 encoding ("utf-8") must NOT create a "utf-8" genre
  const pyCsv = [
    '# PyRadio stations',
    'Brazil,-',
    'Radio USP FM,https://flow.emm.usp.br:8008/radiousp-128.mp3,utf-8',
    'Eclectic,-',
    'Worldwide FM,https://worldwidefm.out.airtime.pro/worldwidefm_a,cp1252',
    'Custom Jazz,https://example.com/jazz.mp3,Smooth Jazz',
  ].join('\r\n');
  const parsedCsv = vm.runInContext(`FT_PRO.parseCsvText(${JSON.stringify(pyCsv)})`, env.ctx);
  assert.equal(parsedCsv.length, 3);
  assert.equal(parsedCsv[0].genre, 'Brazil', 'PyRadio group divider must populate station genre and skip utf-8 encoding col');
  assert.equal(parsedCsv[1].genre, 'Eclectic', 'PyRadio group divider must apply and skip cp1252 encoding col');
  assert.equal(parsedCsv[2].genre, 'Smooth Jazz', 'FooTuner 3-column Name,URL,Genre must still preserve explicit genre');

  // M3U8 with group-title attribute must preserve group genre
  const m3u = '#EXTM3U\r\n#EXTINF:-1 group-title="Africa",Oroko Radio\r\nhttps://oroko.out.airtime.pro/oroko_a\r\n';
  const parsedM3u = vm.runInContext(`FT_PRO.parseM3uText(${JSON.stringify(m3u)})`, env.ctx);
  assert.equal(parsedM3u[0].name, 'Oroko Radio');
  assert.equal(parsedM3u[0].genre, 'Africa');
});

test('38. Cancel-safe Import/Rename InputBox (error_on_cancel=true) & REC button guards missing streamwriter.exe cleanly', () => {
  let seenErrOnCancel = [];
  const hdr = createProSandbox({
    width: 1480,
    height: 60,
    fileTestOverride: (p) => (String(p).toLowerCase().includes('streamwriter.exe') ? false : undefined),
    popupTrackHandler: () => 10, // Select "Import Stations..."
    inputBoxHandler: ({ errOnCancel }) => {
      seenErrOnCancel.push(errOnCancel);
      if (errOnCancel) throw new Error('User cancelled');
      return path.join(ROOT, 'user-data\\stations\\stations.csv');
    },
  });
  hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdr.sandbox.on_size(1480, 60);

  // Open menu -> Import Stations -> Cancel must NOT import or crash
  hdr.sandbox.on_mouse_rbtn_up(100, 20);
  assert.equal(seenErrOnCancel[0], true, 'Header Import Stations InputBox must pass error_on_cancel=true');

  // Click REC when streamwriter.exe is absent -> must NOT write recording=1 to settings.ini
  const lay = hdr.sandbox.FT_HEADER.getLayoutDebug();
  const recBtn = lay.hitZones.find((z) => z.id === 'tr_rec');
  hdr.sandbox.on_mouse_lbtn_down(recBtn.x + 5, recBtn.y + 5);
  hdr.sandbox.on_mouse_lbtn_up(recBtn.x + 5, recBtn.y + 5);
  assert.equal(hdr.metrics.wshRunCalls.length, 0, 'REC must not spawn missing streamwriter.exe');
  assert.equal(hdr.metrics.writeIniCalls.length, 0, 'REC must not persist recording=1 when streamwriter.exe is absent');
});

test('39. openUrlExternal prefers native JSplitter utils.Run() and rejects %ENV% injection in WScript.Shell fallback', () => {
  // 1) Native utils.Run path (JSplitter v4.4+ ShellExecuteEx)
  const nativeEnv = createProSandbox({ enableUtilsRun: true });
  nativeEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const ok1 = vm.runInContext(`FT_PRO.openUrlExternal('https://www.youtube.com/results?search_query=Pink%20Floyd')`, nativeEnv.ctx);
  assert.equal(ok1, true);
  assert.equal(nativeEnv.metrics.utilsRunCalls.length, 1, 'Must prefer native utils.Run when available');
  assert.equal(nativeEnv.metrics.wshRunCalls.length, 0, 'Must avoid WScript.Shell when utils.Run succeeds');

  // 2) WScript.Shell fallback blocks %TEMP% / %COMSPEC% environment variable expansion
  const fallbackEnv = createProSandbox({ enableUtilsRun: false });
  fallbackEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const blocked = vm.runInContext(`FT_PRO.openUrlExternal('https://example.com/?q=%TEMP%')`, fallbackEnv.ctx);
  assert.equal(blocked, false, 'WScript.Shell fallback must reject %ENV_VAR% tokens');
  assert.equal(fallbackEnv.metrics.wshRunCalls.length, 0);
});

test('40. Unicode international artist matching (João Gilberto, Björk, Arabic) + short-artist guard + clean genre-free Copy/YT', () => {
  // 1) Accented Latin & Arabic artists must match their own iTunes artwork; "Al" must NOT match "Metallica"
  const env = createProSandbox({
    width: 900,
    height: 204,
    tfMap: { '[%artist%]': 'João Gilberto', '[%title%]': 'Chega de Saudade' },
    httpHandler: (url) => {
      if (url.includes('itunes.apple.com')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            results: [{ artistName: 'Joao Gilberto', trackName: 'Chega de Saudade', artworkUrl100: 'https://example.com/joao-100x100bb.jpg' }],
          }),
        };
      }
      return { status: 200, responseText: '[]' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  assert.equal(env.metrics.downloadAsyncCalls.length, 1, 'Accented Latin artist João Gilberto must match Joao Gilberto artwork');
  assert.equal(vm.runInContext(`artistMatchesCandidate('Björk', 'Bjork')`, env.ctx), true);
  assert.equal(vm.runInContext(`artistMatchesCandidate('فيروز', 'فيروز')`, env.ctx), true, 'Arabic Unicode artist must match cleanly');
  assert.equal(vm.runInContext(`artistMatchesCandidate('Al', 'Metallica')`, env.ctx), false, 'Short artist "Al" must NOT substring-match "Metallica"');

  // 2) When stream sends no %artist%/%title%, COPY/YT must NOT prepend station genre ("Metal - Bear Metal Radio")
  const noMeta = createProSandbox({
    width: 900,
    height: 204,
    tfMap: { '[%path%]': 'http://stream.bearmetalradio.com:8000/stream', '[%artist%]': '', '[%title%]': '' },
  });
  noMeta.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  noMeta.sandbox.on_size(900, 204);
  noMeta.runPaint();
  vm.runInContext('copyNowPlaying()', noMeta.ctx);
  const copied = noMeta.metrics.clipboardCalls.at(-1) || '';
  assert.ok(!copied.includes('Metal - '), `COPY must not prepend station genre when track tags are empty, got: ${copied}`);
});

test('41. Narrow Hero keeps action buttons visible, HiDPI 150% (DPI=144) renders all 5 panels cleanly, and History YT hit-testing tracks mouse wheel scroll', () => {
  // 1) Compact Hero (ww=380, wh=204) must still render SWAP, COPY, and YT buttons
  const narrowHero = createProSandbox({ width: 380, height: 204, tfMap: { '[%artist%]': 'Miles Davis', '[%title%]': 'So What' } });
  narrowHero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  narrowHero.sandbox.on_size(380, 204);
  narrowHero.runPaint();
  const btns = Array.from(vm.runInContext('actionRects.map((r) => r.id)', narrowHero.ctx));
  assert.ok(['swap', 'copy', 'youtube', 'spotify'].every(id => btns.includes(id)), `Compact 380px Hero must keep core actions and Spotify visible, got: ${JSON.stringify(btns)}`);

  // 2) HiDPI 150% (window.DPI = 144) across all 5 panels with 1.5x scaled dimensions
  const dpiPanels = [
    ['profile/themes/footuner/js/pro/footuner_pro_header.js', 2220, 90],
    ['profile/themes/footuner/js/pro/footuner_pro_hero.js', 1050, 306],
    ['profile/themes/footuner/js/pro/footuner_pro_stations.js', 495, 780],
    ['profile/themes/footuner/js/pro/footuner_pro_presets.js', 2220, 177],
    ['profile/themes/footuner/js/pro/footuner_pro_history.js', 510, 630],
  ];
  for (const [rel, w, h] of dpiPanels) {
    const pEnv = createProSandbox({ width: w, height: h, dpi: 144 });
    pEnv.sandbox.include(path.join(ROOT, rel));
    pEnv.sandbox.on_size(w, h);
    pEnv.runPaint();
    assert.ok(pEnv.drawnTexts.length > 0, `${rel} must render cleanly at 150% DPI`);
  }

  // 3) History [YT] hit-testing updates immediately on mouse-wheel scroll (before next on_paint)
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const rows = Array.from({ length: 12 }, (_, i) => ({ time: `12:${String(i).padStart(2, '0')}`, title: `Track ${i}`, artist: `Artist ${i}`, station: 'FM' }));
  const hi = createProSandbox({
    width: 340,
    height: 300,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? JSON.stringify(rows) : undefined),
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 300);
  hi.runPaint();
  // Scroll down by 2 rows WITHOUT calling runPaint() again, then probe YT button in first visible slot
  hi.sandbox.on_mouse_wheel(-2);
  const ytIdx = vm.runInContext('ytIdxAt(305, LIST_TOP + Math.floor(ROW_H / 2))', hi.ctx);
  assert.equal(ytIdx, 2, `ytIdxAt must immediately reflect scrolled row index (2) before repaint, got ${ytIdx}`);
});

test('42. Live metadata detection & station API adapters (Radio France / FIP + NTS) handle valid & malformed payloads', () => {
  const env = createProSandbox({ width: 900, height: 204 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const FT = vm.runInContext('FT_PRO', env.ctx);
  assert.equal(typeof FT.isMissingTrackMeta, 'function', 'FT_PRO.isMissingTrackMeta must exist');
  assert.equal(typeof FT.resolveLiveMetaAdapter, 'function', 'FT_PRO.resolveLiveMetaAdapter must exist');
  assert.equal(typeof FT.parseLiveMetaPayload, 'function', 'FT_PRO.parseLiveMetaPayload must exist');

  // Missing / filename-only metadata must be detected
  assert.equal(FT.isMissingTrackMeta('', 'fipgroove-hifi.aac', 'FIP Groove', 'https://icecast.radiofrance.fr/fipgroove-hifi.aac'), true);
  assert.equal(FT.isMissingTrackMeta('', 'FIP Groove', 'FIP Groove', 'https://icecast.radiofrance.fr/fipgroove-hifi.aac'), true);
  assert.equal(FT.isMissingTrackMeta('', 'stream.mp3', 'Custom FM', 'https://example.com/stream.mp3'), true);
  assert.equal(FT.isMissingTrackMeta('', '', 'Custom FM', 'https://example.com/live'), true);
  // Real track metadata must NOT be flagged as missing
  assert.equal(FT.isMissingTrackMeta('Miles Davis', 'So What', 'FIP Jazz', 'https://icecast.radiofrance.fr/fipjazz-hifi.aac'), false);

  // Radio France & NTS URL adapter matching
  const fipGroove = FT.resolveLiveMetaAdapter('https://icecast.radiofrance.fr/fipgroove-hifi.aac');
  assert.equal(fipGroove?.provider, 'radiofrance');
  assert.equal(fipGroove?.apiUrl, 'https://api.radiofrance.fr/livemeta/pull/66');
  const fipMain = FT.resolveLiveMetaAdapter('https://icecast.radiofrance.fr/fip-hifi.aac');
  assert.equal(fipMain?.apiUrl, 'https://api.radiofrance.fr/livemeta/pull/7');
  const nts2 = FT.resolveLiveMetaAdapter('https://stream-relay-geo.ntslive.net/stream2');
  assert.equal(nts2?.provider, 'nts');
  assert.equal(nts2?.channelIdx, 1);
  assert.equal(FT.resolveLiveMetaAdapter('https://unknown.example.org/radio.mp3'), null);

  // Radio France livemeta JSON parsing
  const nowSec = Math.floor(Date.now() / 1000);
  const rfSample = JSON.stringify({
    levels: [{ position: 0, items: ['step-1'] }],
    steps: {
      'step-1': {
        authors: 'Curtis Mayfield',
        title: 'Move On Up',
        titreAlbum: 'Curtis',
        visual: 'https://cdn.radiofrance.fr/cover.jpg',
        end: nowSec + 95,
      },
    },
  });
  const parsedRf = FT.parseLiveMetaPayload(fipGroove, rfSample);
  assert.equal(parsedRf?.artist, 'Curtis Mayfield');
  assert.equal(parsedRf?.title, 'Move On Up');
  assert.equal(parsedRf?.coverUrl, 'https://cdn.radiofrance.fr/cover.jpg');
  assert.ok(parsedRf.nextRefreshSec >= 20 && parsedRf.nextRefreshSec <= 240);

  // NTS v2 live JSON parsing & malformed JSON resilience
  const ntsSample = JSON.stringify({
    results: [
      { now: { broadcast_title: 'Show 1', embeds: { details: { media: { picture_large: 'https://nts.live/1.jpg' } } } } },
      { now: { broadcast_title: 'Flo Dill - Morning Show', embeds: { details: { media: { picture_large: 'https://nts.live/2.jpg' } } } } },
    ],
  });
  const parsedNts = FT.parseLiveMetaPayload(nts2, ntsSample);
  assert.equal(parsedNts?.artist, 'Flo Dill');
  assert.equal(parsedNts?.title, 'Morning Show');
  assert.equal(parsedNts?.coverUrl, 'https://nts.live/2.jpg');
  assert.equal(FT.parseLiveMetaPayload(fipGroove, '{broken'), null);
});

test('43. Hero ID SONG + AUTO-ID: resolves Radio France API instantly, falls back to shazam_id.py on generic streams, handles missing shazamio, and cleans up timers', () => {
  // Part A: FIP Groove auto-resolves via Radio France livemeta API and broadcasts to History
  const rfEnv = createProSandbox({
    width: 900,
    height: 204,
    tfMap: {
      '[%path%]': 'https://icecast.radiofrance.fr/fipgroove-hifi.aac',
      '[%artist%]': '',
      '[%title%]': 'fipgroove-hifi.aac',
      '[%codec%]': 'AAC',
      '[%bitrate%]': '195',
    },
    httpHandler: (url) => {
      if (url.includes('api.radiofrance.fr/livemeta/pull/66')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            levels: [{ position: 0, items: ['s1'] }],
            steps: { s1: { authors: 'Roy Ayers', title: 'Everybody Loves the Sunshine', visual: 'https://cdn.radiofrance.fr/roy.jpg', end: Math.floor(Date.now() / 1000) + 120 } },
          }),
        };
      }
      return { status: 404, responseText: '' };
    },
  });
  rfEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  rfEnv.sandbox.on_size(900, 204);
  rfEnv.runPaint();

  // Wide Hero must expose ID SONG and AUTO buttons alongside SWAP/COPY/YT
  const wideBtns = Array.from(vm.runInContext('actionRects.map((r) => r.id)', rfEnv.ctx));
  assert.ok(wideBtns.includes('identify') && wideBtns.includes('autoid'), `Wide Hero must render identify and autoid buttons, got: ${JSON.stringify(wideBtns)}`);

  // Trigger manual identify immediately (also verifies Tier-1 API path)
  vm.runInContext('identifyNowPlaying(true)', rfEnv.ctx);
  assert.equal(vm.runInContext('curTrackArtist', rfEnv.ctx), 'Roy Ayers');
  assert.equal(vm.runInContext('curTrackTitle', rfEnv.ctx), 'Everybody Loves the Sunshine');
  const histBroadcast = rfEnv.metrics.notifyCalls.find((n) => n.name === 'footuner_identified_track');
  assert.ok(histBroadcast && String(histBroadcast.info).includes('Roy Ayers'), 'Hero must broadcast identified track to History');
  rfEnv.sandbox.on_script_unload();
  assert.equal(rfEnv.metrics.activeIntervals.size, 0, 'Hero must clear intervals on unload');
  assert.equal(rfEnv.metrics.activeTimeouts.size, 0, 'Hero must clear timeouts on unload');

  // Part B: Generic unknown stream with no metadata launches shazam_id.py and applies Shazam JSON result
  let shazamPayload = undefined;
  const shEnv = createProSandbox({
    width: 900,
    height: 204,
    tfMap: {
      '[%path%]': 'https://radio.example.org/groove.aac',
      '[%artist%]': '',
      '[%title%]': 'groove.aac',
    },
    readFileOverride: (p) => (/shazam_result(?:_\d+)?\.json$/i.test(String(p)) ? shazamPayload : undefined),
  });
  shEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  shEnv.sandbox.on_size(900, 204);
  shEnv.runPaint();
  shEnv.metrics.wshRunCalls.length = 0;
  vm.runInContext('identifyNowPlaying(true)', shEnv.ctx);
  const pyCmd = shEnv.metrics.wshRunCalls.find((c) => String(c).includes('shazam_id.py'));
  assert.ok(pyCmd && String(pyCmd).includes('https://radio.example.org/groove.aac'), `Generic stream must launch shazam_id.py, got: ${JSON.stringify(shEnv.metrics.wshRunCalls)}`);

  // Simulate shazam_id.py writing its matched JSON result, then tick poll interval
  const activeIdTok = vm.runInContext('shazamReqId', shEnv.ctx);
  shazamPayload = JSON.stringify({
    status: 'ok',
    token: String(activeIdTok),
    url: 'https://radio.example.org/groove.aac',
    artist: 'Daft Punk',
    title: 'Around the World',
    album: 'Homework',
    coverUrl: 'https://is1-ssl.mzstatic.com/daft.jpg',
    source: 'shazam',
  });
  for (const t of Array.from(shEnv.metrics.activeIntervals.values())) t.fn();
  assert.equal(vm.runInContext('curTrackArtist', shEnv.ctx), 'Daft Punk');
  assert.equal(vm.runInContext('curTrackTitle', shEnv.ctx), 'Around the World');

  // Verify missing_shazamio error surfaces clean install hint and does NOT loop autoIdTimer
  vm.runInContext('identifyNowPlaying(true)', shEnv.ctx);
  const errTok = vm.runInContext('shazamReqId', shEnv.ctx);
  shazamPayload = JSON.stringify({ status: 'error', code: 'missing_shazamio', token: String(errTok), message: 'Install: pip install shazamio' });
  for (const t of Array.from(shEnv.metrics.activeIntervals.values())) t.fn();
  assert.ok(String(vm.runInContext('idStatus', shEnv.ctx)).includes('pip install shazamio'));
  shEnv.sandbox.on_script_unload();
  assert.equal(shEnv.metrics.activeIntervals.size, 0);
  assert.equal(shEnv.metrics.activeTimeouts.size, 0);
});

test('44. History records & deduplicates Hero identified tracks via on_notify_data, and shazam_id.py rejects unsafe URLs cleanly', () => {
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const hi = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? '[]' : undefined),
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 420);
  hi.runPaint();
  assert.equal(typeof hi.sandbox.on_notify_data, 'function', 'History must define on_notify_data');
  const payload = JSON.stringify({ artist: 'Roy Ayers', title: 'Everybody Loves the Sunshine', station: 'FIP Groove', source: 'radiofrance' });
  hi.sandbox.on_notify_data('footuner_identified_track', payload);
  hi.sandbox.on_notify_data('footuner_identified_track', payload); // duplicate must be ignored
  const count = vm.runInContext('entries.length', hi.ctx);
  assert.equal(count, 1, `History must record and deduplicate identified tracks, got ${count}`);
  assert.equal(vm.runInContext('entries[0].artist', hi.ctx), 'Roy Ayers');
  assert.equal(vm.runInContext('entries[0].station', hi.ctx), 'FIP Groove');

  // Verify shazam_id.py exists and rejects non-HTTP schemes safely
  const scriptPath = path.join(ROOT, 'profile/themes/footuner/tools/shazam_id.py');
  assert.ok(fs.existsSync(scriptPath), 'profile/themes/footuner/tools/shazam_id.py must exist');
  const pySrc = fs.readFileSync(scriptPath, 'utf8');
  assert.ok(pySrc.includes('Shazam') && pySrc.includes('http://') && pySrc.includes('https://'), 'shazam_id.py must validate HTTP(S) URLs and use Shazam');
});

test('45. Standard (non-portable C:\\Program Files) foobar2000 resolves writable ProfilePath\\user-data and auto-seeds curated starter stations', () => {
  // 1) Standard installed foobar2000 (FoobarPath in Program Files, ProfilePath in AppData)
  const stdProfile = 'C:\\Users\\TestUser\\AppData\\Roaming\\foobar2000-v2\\';
  const starterPath = path.join(ROOT, 'profile\\themes\\footuner\\starter_stations.json');
  const stdEnv = createProSandbox({
    foobarPath: 'C:\\Program Files\\foobar2000\\',
    profilePath: stdProfile,
    fileTestOverride: (p) => {
      if (String(p).toLowerCase().endsWith('stations_catalog.json')) return false;
      if (String(p).toLowerCase().endsWith('starter_stations.json')) return fs.existsSync(starterPath);
      return undefined;
    },
    readFileOverride: (p) => {
      if (String(p).toLowerCase().endsWith('starter_stations.json') && fs.existsSync(starterPath)) {
        return fs.readFileSync(starterPath, 'utf8');
      }
      return undefined;
    },
  });
  stdEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const FT = vm.runInContext('FT_PRO', stdEnv.ctx);
  assert.equal(FT.USER_DATA_DIR, stdProfile + 'user-data\\', `Standard install must store user-data under ProfilePath, got: ${FT.USER_DATA_DIR}`);
  assert.equal(FT.STATIONS_DIR, stdProfile + 'user-data\\stations\\');

  // Auto-seed starter stations on fresh install with empty catalog
  const seeded = FT.loadCatalog(true);
  assert.ok(Array.isArray(seeded) && seeded.length >= 10, `Fresh install must auto-seed >= 10 curated starter stations, got ${seeded?.length}`);
  assert.ok(seeded.some((s) => /fip groove/i.test(s.name)), 'Starter catalog must include FIP Groove');
  assert.ok(seeded.some((s) => /nts/i.test(s.name)), 'Starter catalog must include NTS Radio');

  // 2) Portable install keeps existing FoobarPath\\user-data\\ location
  const portEnv = createProSandbox({});
  portEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const FTP = vm.runInContext('FT_PRO', portEnv.ctx);
  assert.equal(FTP.USER_DATA_DIR, ROOT + '\\user-data\\', 'Portable install must preserve FoobarPath\\user-data\\');
});

test('46. Zero-terminal double-click Setup_FooTuner.bat, curated starter_stations.json, and auto-component installer contract', () => {
  const batPath = path.join(ROOT, 'Setup_FooTuner.bat');
  assert.ok(fs.existsSync(batPath), 'Setup_FooTuner.bat must exist in repo root for zero-terminal double-click install');
  const bat = fs.readFileSync(batPath, 'utf8');
  assert.ok(/ExecutionPolicy\s+Bypass/i.test(bat) && /install\.ps1/i.test(bat), 'Setup_FooTuner.bat must invoke install.ps1 with -ExecutionPolicy Bypass');

  const starterPath = path.join(ROOT, 'profile/themes/footuner/starter_stations.json');
  assert.ok(fs.existsSync(starterPath), 'starter_stations.json must exist');
  const starter = JSON.parse(fs.readFileSync(starterPath, 'utf8'));
  assert.ok(Array.isArray(starter.stations) && starter.stations.length >= 10, 'starter_stations.json must contain >= 10 stations');
  const urls = new Set();
  for (const s of starter.stations) {
    assert.ok(s.name && /^https?:\/\//i.test(s.url), `Invalid starter station: ${JSON.stringify(s)}`);
    assert.ok(!urls.has(s.url), `Duplicate starter URL: ${s.url}`);
    urls.add(s.url);
  }

  const ps1 = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  assert.ok(ps1.includes('reupen/columns_ui') && ps1.includes('dima-lur/jsplitter') && !/foo_openlyrics|foo_uie_console/.test(ps1), 'Only Columns UI and JSplitter are required');
  assert.ok(/foobar2000-v2/i.test(ps1) && /Program Files/i.test(ps1), 'install.ps1 must auto-detect standard foobar2000 x64 installs in addition to portable');
});

test('47. Pure-JS Last.fm MD5 (RFC 1321 + UTF-8), canonical api_sig signing, and compact count formatter', () => {
  const env = createProSandbox({});
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const FT = vm.runInContext('FT_PRO', env.ctx);
  assert.equal(typeof FT.md5Hex, 'function', 'FT_PRO.md5Hex must exist');
  assert.equal(typeof FT.signLastFmParams, 'function', 'FT_PRO.signLastFmParams must exist');
  assert.equal(typeof FT.formatCompactCount, 'function', 'FT_PRO.formatCompactCount must exist');

  // Official RFC 1321 vectors + UTF-8 multibyte verification against Node crypto
  for (const sample of ['', 'a', 'abc', 'message digest', 'abcdefghijklmnopqrstuvwxyz', 'Björk - Jóga', 'عبد الحليم حافظ']) {
    const expected = createHash('md5').update(sample, 'utf8').digest('hex');
    assert.equal(FT.md5Hex(sample), expected, `md5Hex mismatch for "${sample}"`);
  }

  // Last.fm canonical api_sig excludes "format" and sorts keys alphabetically
  const params = { method: 'track.scrobble', artist: 'Björk', track: 'Jóga', api_key: 'KEY123', sk: 'SESS99', timestamp: '1700000000', format: 'json' };
  const secret = 'TOPSECRET';
  const expectedSig = createHash('md5')
    .update('api_keyKEY123artistBjörkmethodtrack.scrobbleskSESS99timestamp1700000000trackJógaTOPSECRET', 'utf8')
    .digest('hex');
  assert.equal(FT.signLastFmParams(params, secret), expectedSig, 'signLastFmParams must match Last.fm v2.0 spec');

  assert.equal(FT.formatCompactCount(1450000), '1.5M');
  assert.equal(FT.formatCompactCount(142300), '142K');
  assert.equal(FT.formatCompactCount(950), '950');
});

test('48. Hero Last.fm integration: fetches tags/listeners on identified tracks, scrobbles+NowPlaying via signed POST (no ICY double-scrobble), Love button, and 1-click auth', () => {
  // Part A: Identified FIP Groove track gets Last.fm tags + listener count, Now Playing, Scrobble (with dedup), and Love
  const env = createProSandbox({
    width: 1050,
    height: 204,
    iniValues: {
      'lastfm.apikey': 'TESTKEY1234567890',
      'lastfm.secret': 'TESTSECRET987654',
      'lastfm.session_key': 'SESSKEY_ABC',
      'lastfm.username': 'hossam_fm',
    },
    tfMap: {
      '[%path%]': 'https://icecast.radiofrance.fr/fipgroove-hifi.aac',
      '[%artist%]': '',
      '[%title%]': 'fipgroove-hifi.aac',
    },
    httpHandler: (url, postData) => {
      if (url.includes('api.radiofrance.fr/livemeta/pull/66')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            levels: [{ position: 0, items: ['s1'] }],
            steps: { s1: { authors: 'Jacob Miller', title: 'Baby I love you so', visual: 'https://cdn.radiofrance.fr/dub.jpg', end: Math.floor(Date.now() / 1000) + 180 } },
          }),
        };
      }
      if (url.includes('method=track.getInfo')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            track: {
              listeners: '142500',
              playcount: '890000',
              toptags: { tag: [{ name: 'reggae' }, { name: 'dub' }, { name: 'roots' }] },
              album: { title: 'Dub Anthology' },
            },
          }),
        };
      }
      if (url.includes('ws.audioscrobbler.com/2.0/') && String(postData || '').includes('method=track.updateNowPlaying')) {
        return { status: 200, responseText: JSON.stringify({ nowplaying: { track: { '#text': 'Baby I love you so' } } }) };
      }
      if (url.includes('ws.audioscrobbler.com/2.0/') && String(postData || '').includes('method=track.scrobble')) {
        return { status: 200, responseText: JSON.stringify({ scrobbles: { '@attr': { accepted: 1 } } }) };
      }
      if (url.includes('ws.audioscrobbler.com/2.0/') && String(postData || '').includes('method=track.love')) {
        return { status: 200, responseText: '{}' };
      }
      if (url.includes('method=auth.getToken')) {
        return { status: 200, responseText: JSON.stringify({ token: 'TOK_XYZ' }) };
      }
      if (url.includes('method=auth.getSession')) {
        return { status: 200, responseText: JSON.stringify({ session: { name: 'hossam_fm', key: 'NEW_SK_777' } }) };
      }
      return { status: 404, responseText: '' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(1050, 204);
  env.runPaint();

  // Trigger Live API identification
  vm.runInContext('identifyNowPlaying(true)', env.ctx);

  // 1) Last.fm track.getInfo MUST still run even when Radio France provided coverUrl (populates tags & listener count)
  const getInfoCall = env.metrics.httpAsyncCalls.find((c) => c.url.includes('method=track.getInfo'));
  assert.ok(getInfoCall, 'Hero must query Last.fm track.getInfo even when Radio France/Shazam supplies cover art');
  const tags = Array.from(vm.runInContext('curTags', env.ctx));
  assert.deepEqual(tags, ['reggae', 'dub', 'roots'], `Expected Last.fm top tags, got ${JSON.stringify(tags)}`);
  assert.ok(String(vm.runInContext('curLfmStats', env.ctx)).includes('143K') || String(vm.runInContext('curLfmStats', env.ctx)).includes('142K'), 'Hero must capture Last.fm listener stats');

  // 2) Signed POST track.updateNowPlaying fired immediately for identified metadata-free stream
  const npCall = env.metrics.httpAsyncCalls.find((c) => c.type === 1 && String(c.postData || '').includes('method=track.updateNowPlaying'));
  assert.ok(npCall && String(npCall.postData).includes('api_sig='), 'Must send signed POST track.updateNowPlaying for identified track');

  // 3) Firing scheduled scrobble timeout sends signed POST track.scrobble once (deduped)
  for (const [id, t] of Array.from(env.metrics.activeTimeouts.entries())) {
    if (t.ms >= 30000 && t.ms <= 45000) {
      env.metrics.activeTimeouts.delete(id);
      t.fn();
    }
  }
  const scrobbleCalls = env.metrics.httpAsyncCalls.filter((c) => c.type === 1 && String(c.postData || '').includes('method=track.scrobble'));
  assert.equal(scrobbleCalls.length, 1, `Expected exactly 1 track.scrobble POST, got ${scrobbleCalls.length}`);
  assert.ok(String(scrobbleCalls[0].postData).includes('api_sig='), 'track.scrobble must include api_sig');

  // 4) Love button sends signed POST track.love
  assert.equal(vm.runInContext('loveCurrentTrack()', env.ctx), true);
  const loveCall = env.metrics.httpAsyncCalls.find((c) => c.type === 1 && String(c.postData || '').includes('method=track.love'));
  assert.ok(loveCall && String(loveCall.postData).includes('api_sig='), 'loveCurrentTrack must send signed POST track.love');

  // 5) 1-click desktop auth flow writes session_key + username to settings.ini and cleans up timers
  env.sandbox.FT_PRO_AUTH_TEST = vm.runInContext('startLastFmAuth()', env.ctx);
  assert.ok(env.metrics.wshRunCalls.some((c) => String(c).includes('last.fm/api/auth/?api_key=TESTKEY1234567890&token=TOK_XYZ')), 'Auth must open Last.fm browser authorization URL');
  for (const iv of Array.from(env.metrics.activeIntervals.values())) iv.fn();
  assert.ok(env.metrics.writeIniCalls.some((w) => w.sec === 'lastfm' && w.k === 'session_key' && w.v === 'NEW_SK_777'), 'Auth must persist Last.fm session_key');
  env.sandbox.on_script_unload();
  assert.equal(env.metrics.activeIntervals.size, 0);
  assert.equal(env.metrics.activeTimeouts.size, 0);

  // Part B: Normal ICY-tagged stream must NOT double-scrobble via direct Last.fm API (foo_scrobble handles it)
  const icyEnv = createProSandbox({
    width: 1050,
    height: 204,
    iniValues: {
      'lastfm.apikey': 'TESTKEY1234567890',
      'lastfm.secret': 'TESTSECRET987654',
      'lastfm.session_key': 'SESSKEY_ABC',
    },
    tfMap: {
      '[%path%]': 'https://ice2.somafm.com/groovesalad-256-mp3',
      '[%artist%]': 'Bonobo',
      '[%title%]': 'Kiara',
    },
  });
  icyEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  icyEnv.sandbox.on_size(1050, 204);
  icyEnv.runPaint();
  const icyWrites = icyEnv.metrics.httpAsyncCalls.filter((c) => c.type === 1 && /track\.(updateNowPlaying|scrobble)/.test(String(c.postData || '')));
  assert.equal(icyWrites.length, 0, 'Normal ICY stream must NOT double-scrobble via direct Last.fm API');
  icyEnv.sandbox.on_script_unload();
});

test('49. Responsive Hero action row keeps ID, AUTO, and ♥ Love buttons visible on standard 1280px windows and 125% DPI laptops', () => {
  for (const [w, dpi] of [[600, 96], [640, 96], [770, 120]]) {
    const env = createProSandbox({ width: w, height: 204, dpi });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    env.sandbox.on_size(w, 204);
    env.runPaint();
    const ids = Array.from(vm.runInContext('actionRects.map((r) => r.id)', env.ctx));
    assert.deepEqual(
      ids,
      ['swap', 'copy', 'youtube', 'spotify', 'identify', 'autoid', 'love'],
      `Hero at ${w}px / DPI=${dpi} must keep all 7 buttons visible, got: ${JSON.stringify(ids)}`
    );
    env.sandbox.on_script_unload();
  }
});

test('50. Windows SMTC / Pano Scrobbler bridge source (smtc_bridge.cs) & install.ps1 build hook contract', () => {
  const csPath = path.join(ROOT, 'profile/themes/footuner/tools/smtc_bridge.cs');
  assert.ok(fs.existsSync(csPath), 'profile/themes/footuner/tools/smtc_bridge.cs must exist');
  const cs = fs.readFileSync(csPath, 'utf8');
  assert.ok(cs.includes('DDB0472D-C911-4A1F-86D9-DC3D71A95F5A'), 'smtc_bridge.cs must use ISystemMediaTransportControlsInterop GUID');
  assert.ok(cs.includes('ButtonPressed') && cs.includes('DisplayUpdater') && cs.includes('Mutex'), 'smtc_bridge.cs must hook ButtonPressed, update DisplayUpdater, and enforce singleton Mutex');
  assert.ok(cs.includes('foobar2000'), 'smtc_bridge.cs must auto-exit when foobar2000 closes');

  const ps1 = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  assert.ok(ps1.includes('smtc_bridge.cs') && ps1.includes('FooTuner_SMTC.exe'), 'install.ps1 must compile smtc_bridge.cs into FooTuner_SMTC.exe');
});

test('51. Hero publishes identified tracks + cover art to smtc_now.json for Windows SMTC / Pano Scrobbler and stops SMTC on stop/ICY switch', () => {
  const env = createProSandbox({
    width: 900,
    height: 204,
    fileTestOverride: (p) => (String(p).endsWith('FooTuner_SMTC.exe') ? true : undefined),
    tfMap: {
      '[%path%]': 'https://icecast.radiofrance.fr/fipgroove-hifi.aac',
      '[%artist%]': '',
      '[%title%]': 'fipgroove-hifi.aac',
    },
    httpHandler: (url) => {
      if (url.includes('api.radiofrance.fr/livemeta/pull/66')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            levels: [{ position: 0, items: ['s1'] }],
            steps: { s1: { authors: 'Jacob Miller', title: 'Baby I love you so', titreAlbum: 'Dub Anthology', visual: 'https://cdn.radiofrance.fr/dub.jpg', end: Math.floor(Date.now() / 1000) + 180 } },
          }),
        };
      }
      return { status: 404, responseText: '' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 204);
  env.runPaint();

  env.metrics.wshRunCalls.length = 0;
  vm.runInContext('identifyNowPlaying(true)', env.ctx);

  const smtcKey = Array.from(env.writtenFiles.keys()).find((k) => String(k).endsWith('smtc_now.json'));
  assert.ok(smtcKey, 'Hero must write user-data\\stations\\smtc_now.json when identifying a track');
  const payload = JSON.parse(env.writtenFiles.get(smtcKey));
  assert.equal(payload.status, 'playing');
  assert.equal(payload.artist, 'Jacob Miller');
  assert.equal(payload.title, 'Baby I love you so');
  assert.equal(payload.album, 'Dub Anthology');
  assert.ok(payload.coverPath && payload.coverPath.endsWith('.jpg'), `SMTC payload must include downloaded local coverPath, got: ${payload.coverPath}`);
  assert.ok(env.metrics.wshRunCalls.some((c) => String(c).includes('FooTuner_SMTC.exe')), 'Hero must launch FooTuner_SMTC.exe bridge');

  // Pausing playback updates smtc_now.json status to paused
  env.sandbox.fb.IsPaused = true;
  env.sandbox.on_playback_pause(true);
  const pausedPayload = JSON.parse(env.writtenFiles.get(smtcKey));
  assert.equal(pausedPayload.status, 'paused');

  // Stopping playback clears SMTC status to stopped
  env.sandbox.fb.IsPlaying = false;
  env.sandbox.fb.IsPaused = false;
  env.sandbox.on_playback_stop(0);
  const stoppedPayload = JSON.parse(env.writtenFiles.get(smtcKey));
  assert.equal(stoppedPayload.status, 'stopped');

  env.sandbox.on_script_unload();
});

test('52. Same stream added as http and https stays one station and keeps its name when re-added unnamed', () => {
  const catalogKey = path.join(ROOT, 'user-data\\stations\\stations_catalog.json');
  const m3uPath = path.join(ROOT, 'user-data', 'stations', 'dupe_test.m3u8');
  let env;
  // Isolate from the developer's real local catalog: start from an empty one, then use what the code writes
  env = createProSandbox({
    width: 1480, height: 60,
    readFileOverride: (p) => (p === catalogKey && !env.writtenFiles.has(p) ? JSON.stringify({ version: 2, stations: [] }) : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));

  vm.runInContext(`FT_PRO.addDirectStation({ name: 'FIP Groove', url: 'http://icecast.radiofrance.fr/fipgroove-hifi.aac' }, false)`, env.ctx);
  vm.runInContext(`FT_PRO.addDirectStation({ url: 'https://icecast.radiofrance.fr/fipgroove-hifi.aac/' }, false)`, env.ctx);
  const saved = JSON.parse(env.writtenFiles.get(catalogKey)).stations;
  const groove = saved.filter((s) => /fipgroove-hifi\.aac/i.test(s.url));
  assert.equal(groove.length, 1, 'http and https forms of one stream must not create two catalog entries');
  assert.equal(groove[0].name, 'FIP Groove', 'Re-adding without a name must keep the existing station name');

  env.writtenFiles.set(m3uPath, '#EXTM3U\r\n#EXTINF:-1,Groove Copy\r\nHTTPS://icecast.radiofrance.fr/fipgroove-hifi.aac\r\n');
  const imp = vm.runInContext(`FT_PRO.importStationsFromFile(${JSON.stringify(m3uPath)})`, env.ctx);
  assert.equal(imp.added, 0, 'Importing a scheme/case variant of an existing stream must be skipped');
});

test('53. FCL sets radio playlist columns (Stream, Time), turns grouping off and hides the status pane (Columns UI reader layout)', () => {
  const fcl = fs.readFileSync(path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64.fcl'));
  const guidHex = (g) => {
    const p = g.split('-');
    const b = Buffer.alloc(16);
    b.writeUInt32LE(parseInt(p[0], 16), 0); b.writeUInt16LE(parseInt(p[1], 16), 4); b.writeUInt16LE(parseInt(p[2], 16), 6);
    Buffer.from(p[3] + p[4], 'hex').copy(b, 8);
    return b.toString('hex');
  };
  // Walk header -> panel list -> datasets exactly as Columns UI fcl.cpp does
  let o = 16 + 4 + 4;
  const panelCount = fcl.readUInt32LE(o); o += 4;
  for (let i = 0; i < panelCount; i++) { o += 16; o += 4 + fcl.readUInt32LE(o); }
  const dsCount = fcl.readUInt32LE(o); o += 4;
  const ds = {};
  for (let i = 0; i < dsCount; i++) {
    const g = fcl.subarray(o, o + 16).toString('hex'); o += 16;
    o += 4 + fcl.readUInt32LE(o);                 // name
    o += 4 + 4 * fcl.readUInt32LE(o);             // panel indices
    const len = fcl.readUInt32LE(o); o += 4;
    ds[g] = fcl.subarray(o, o + len); o += len;
  }
  assert.equal(o, fcl.length, 'FCL must be fully consumed with no trailing bytes');
  const items = (buf) => { const out = []; let p = 0; while (p < buf.length) { const id = buf.readUInt32LE(p); const n = buf.readUInt32LE(p + 4); out.push({ id, data: buf.subarray(p + 8, p + 8 + n) }); p += 8 + n; } assert.equal(p, buf.length); return out; };

  const cols = ds[guidHex('2415AAE7-7F5E-4AD8-94E2-1E730A2139EF')];
  assert.ok(cols, 'Columns dataset present');
  assert.equal(cols.readUInt32LE(0), 2);
  const colItems = items(cols.subarray(4)).map((c) => items(c.data));
  const field = (c, id) => c.find((x) => x.id === id).data;
  assert.equal(field(colItems[0], 0).toString('utf8'), 'Stream');
  assert.equal(field(colItems[1], 0).toString('utf8'), 'Time');
  assert.equal(field(colItems[1], 7).readUInt32LE(0), 2, 'Time column right-aligned');
  for (const c of colItems) assert.equal(field(c, 11).length, 1, 'is_shown is a 1-byte bool');

  const groups = items(ds[guidHex('A89F68C6-B40A-4200-BA2A-68999F704FFD')]);
  assert.deepEqual(groups.map((g) => g.id), [1], 'Only show_groups is sent, user group scripts untouched');
  assert.equal(groups[0].data[0], 0);

  const misc = items(ds[guidHex('78AA8894-4B2C-477D-B233-E7A7A7663D24')]);
  assert.deepEqual(misc.map((m) => [m.id, m.data.length, m.data[0]]), [[1, 1, 0]], 'Only status pane off');
});

test('54. REC prefers foo_liquidsoap_record, falls back to StreamWriter, else reports no recorder (no process spawned)', () => {
  const clickRec = (env) => {
    env.sandbox.on_size(1480, 54);
    env.runPaint();
    const z = env.sandbox.FT_HEADER.getLayoutDebug().hitZones.find((h) => h.id === 'tr_rec');
    assert.ok(z, 'REC hit zone present');
    env.sandbox.on_mouse_lbtn_down(z.x + 2, z.y + 2);
    env.sandbox.on_mouse_lbtn_up(z.x + 2, z.y + 2);
  };

  // 1) Liquidsoap component installed: context command succeeds, StreamWriter is never launched
  const ls = createProSandbox({ width: 1480, height: 54 });
  ls.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  ls.sandbox.fb.RunContextCommandWithMetadb = (cmd) => { ls.metrics.contextCmdCalls.push(cmd); return cmd === 'Record with Liquidsoap (start now)'; };
  clickRec(ls);
  assert.deepEqual(ls.metrics.contextCmdCalls, ['Record with Liquidsoap (start now)']);
  assert.equal(ls.metrics.wshRunCalls.length, 0, 'StreamWriter must not start when Liquidsoap handled it');
  ls.sandbox.on_script_unload();

  // 2) Neither recorder installed: no process spawned, recording flag stays off
  const none = createProSandbox({
    width: 1480, height: 54,
    fileTestOverride: (p) => (/streamwriter[\\/]/i.test(String(p)) ? false : undefined),
  });
  none.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  clickRec(none);
  assert.deepEqual(none.metrics.contextCmdCalls, ['Record with Liquidsoap (start now)'], 'Liquidsoap is tried first');
  assert.equal(none.metrics.wshRunCalls.length, 0, 'No recorder process may be spawned');
  assert.ok(!none.metrics.writeIniCalls.some((c) => JSON.stringify(c).includes('"recording",1')), 'Recording flag must stay off');
  none.sandbox.on_script_unload();
});

test('55. Header menu offers foo_utag directory search only when foo_utag is installed', () => {
  const findItem = (env) => env.metrics.popupTrackCalls.flatMap((c) => c.items).find((i) => i.id === 13);

  // Installed: item enabled and runs the foo_utag main menu command
  const mainCmds = [];
  const yes = createProSandbox({
    width: 1480, height: 54,
    fileTestOverride: (p) => (/foo_utag\.dll$/i.test(String(p)) ? true : undefined),
    popupTrackHandler: ({ items }) => (items.some((i) => i.id === 13) ? 13 : 0),
  });
  yes.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  yes.sandbox.fb.RunMainMenuCommand = (cmd) => { mainCmds.push(cmd); return true; };
  yes.sandbox.on_size(1480, 54);
  yes.sandbox.on_mouse_rbtn_up(10, 10);
  const enabled = findItem(yes);
  assert.ok(enabled, 'foo_utag item present');
  assert.equal(enabled.flags, 0, 'Enabled when foo_utag.dll exists');
  assert.deepEqual(mainCmds, ['File/Utag Input/Search Directories...']);
  yes.sandbox.on_script_unload();

  // Not installed: item shown greyed out, command never run
  const no = createProSandbox({
    width: 1480, height: 54,
    fileTestOverride: (p) => (/foo_utag\.dll$/i.test(String(p)) ? false : undefined),
  });
  no.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  let ran = false;
  no.sandbox.fb.RunMainMenuCommand = () => { ran = true; return true; };
  no.sandbox.on_size(1480, 54);
  no.sandbox.on_mouse_rbtn_up(10, 10);
  const greyed = findItem(no);
  assert.equal(greyed.flags, 1, 'Greyed out (MF_GRAYED) without foo_utag');
  assert.match(greyed.text, /needs foo_utag/);
  assert.equal(ran, false);
  no.sandbox.on_script_unload();
});

test('56. YT SEARCH and COPY never use the station name: with no song known they identify first, then search the song', () => {
  const ytCalls = (env) => env.metrics.wshRunCalls.filter((c) => String(c).includes('youtube.com/results'));
  const bbcUrl = 'https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio=320000.norewind.m3u8';

  // A) BBC 6 Music sends no song title. YT SEARCH asks the BBC now-playing API, then opens YouTube for the song.
  const bbc = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': bbcUrl, '[%artist%]': '', '[%title%]': '' },
    httpHandler: (url) => {
      if (url.includes('rms.api.bbc.co.uk/v2/services/bbc_6music/segments/latest')) {
        return { status: 200, responseText: JSON.stringify({ data: [{ segment_type: 'music', titles: { primary: 'Kraftwerk', secondary: 'Tour De France' }, image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0jr7rk8.jpg', offset: { start: 5586, end: 5772, now_playing: true } }] }) };
      }
      return { status: 404, responseText: '' };
    },
  });
  bbc.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  bbc.sandbox.on_size(900, 204);
  bbc.runPaint();
  bbc.metrics.wshRunCalls.length = 0;
  bbc.metrics.clipboardCalls.length = 0;
  vm.runInContext('lookupNowPlayingYouTube()', bbc.ctx);
  const opened = ytCalls(bbc);
  assert.equal(opened.length, 1, `YouTube must open once, for the identified song, got: ${JSON.stringify(opened)}`);
  assert.ok(opened[0].includes('search_query=Kraftwerk%20Tour%20De%20France'), `Must search the song, got: ${opened[0]}`);
  assert.equal(vm.runInContext('copyNowPlaying()', bbc.ctx), true);
  assert.equal(bbc.metrics.clipboardCalls.at(-1), 'Kraftwerk - Tour De France');
  bbc.sandbox.on_script_unload();

  // B) Unknown stream, no song, Shazam finds nothing: nothing is searched or copied.
  let shazamPayload;
  const gen = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': '', '[%title%]': '' },
    readFileOverride: (p) => (/shazam_result(?:_\d+)?\.json$/i.test(String(p)) ? shazamPayload : undefined),
  });
  gen.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  gen.sandbox.on_size(900, 204);
  gen.runPaint();
  gen.metrics.wshRunCalls.length = 0;
  gen.metrics.clipboardCalls.length = 0;
  assert.equal(vm.runInContext('copyNowPlaying()', gen.ctx), false, 'COPY must not copy the station name');
  assert.equal(gen.metrics.clipboardCalls.length, 0);
  vm.runInContext('lookupNowPlayingYouTube()', gen.ctx);
  assert.ok(gen.metrics.wshRunCalls.some((c) => String(c).includes('shazam_id.py')), 'YT SEARCH with no song must start identification');
  assert.equal(ytCalls(gen).length, 0, 'YouTube must not open before a song is known');
  shazamPayload = JSON.stringify({ status: 'nomatch', token: String(vm.runInContext('shazamReqId', gen.ctx)) });
  for (const t of Array.from(gen.metrics.activeIntervals.values())) t.fn();
  assert.equal(ytCalls(gen).length, 0, 'No match must not open YouTube');
  gen.sandbox.on_script_unload();
  assert.equal(gen.metrics.activeIntervals.size, 0);
});

test('57. BBC and KEXP now-playing adapters: URL matching, songs, DJ breaks and malformed payloads', () => {
  const env = createProSandbox({ width: 900, height: 204 });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const FT = vm.runInContext('FT_PRO', env.ctx);

  const six = FT.resolveLiveMetaAdapter('https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d320000.norewind.m3u8');
  assert.equal(six?.provider, 'bbc');
  assert.equal(six?.serviceId, 'bbc_6music');
  assert.ok(six.apiUrl.startsWith('https://rms.api.bbc.co.uk/v2/services/bbc_6music/segments/latest'));
  assert.equal(FT.resolveLiveMetaAdapter('https://lsn.lv/bbcradio.m3u8?station=bbc_radio_two&bitrate=320000')?.serviceId, 'bbc_radio_two');
  assert.equal(FT.resolveLiveMetaAdapter('https://example.org/bbc_6music.mp3'), null, 'BBC ids on other hosts must not match');
  assert.equal(FT.resolveLiveMetaAdapter('https://kexp.streamguys1.com/kexp160.aac')?.provider, 'kexp');
  assert.equal(FT.resolveLiveMetaAdapter('https://kexp-mp3-128.streamguys1.com/kexp128.mp3')?.provider, 'kexp');

  // BBC: only the segment marked now_playing, with the image recipe filled in
  const bbcSong = FT.parseLiveMetaPayload(six, JSON.stringify({ data: [{ segment_type: 'music', titles: { primary: 'Kraftwerk', secondary: 'Tour De France' }, image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0jr7rk8.jpg', offset: { now_playing: true } }] }));
  assert.equal(bbcSong?.artist, 'Kraftwerk');
  assert.equal(bbcSong?.title, 'Tour De France');
  assert.equal(bbcSong?.coverUrl, 'https://ichef.bbci.co.uk/images/ic/400x400/p0jr7rk8.jpg');
  assert.equal(bbcSong?.source, 'bbc');
  assert.equal(FT.parseLiveMetaPayload(six, JSON.stringify({ data: [{ titles: { primary: 'Old', secondary: 'Song' }, offset: { now_playing: false } }] })), null, 'Finished song is not now playing');
  assert.equal(FT.parseLiveMetaPayload(six, JSON.stringify({ data: [] })), null);
  assert.equal(FT.parseLiveMetaPayload(six, '<html>'), null);

  // KEXP: song plays only; an airbreak means the DJ is talking
  const kexp = FT.resolveLiveMetaAdapter('https://kexp.streamguys1.com/kexp160.aac');
  const kSong = FT.parseLiveMetaPayload(kexp, JSON.stringify({ results: [{ play_type: 'trackplay', artist: 'Gladys Knight & the Pips', song: 'On and On', album: 'Claudine', image_uri: 'https://archive.org/thumb500.jpg' }] }));
  assert.equal(kSong?.artist, 'Gladys Knight & the Pips');
  assert.equal(kSong?.title, 'On and On');
  assert.equal(kSong?.album, 'Claudine');
  assert.equal(kSong?.coverUrl, 'https://archive.org/thumb500.jpg');
  assert.equal(FT.parseLiveMetaPayload(kexp, JSON.stringify({ results: [{ play_type: 'airbreak' }] })), null);
  assert.equal(FT.parseLiveMetaPayload(kexp, '{broken'), null);
});

test('58. ID errors read clearly: a network timeout says so and retries once after 20s, other errors keep the normal pace', () => {
  let shazamPayload;
  const env = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': '', '[%title%]': '' },
    readFileOverride: (p) => (/shazam_result(?:_\d+)?\.json$/i.test(String(p)) ? shazamPayload : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 204);
  env.runPaint();
  const failWith = (code, message) => {
    vm.runInContext('identifyNowPlaying(true)', env.ctx);
    shazamPayload = JSON.stringify({ status: 'error', code, message, token: String(vm.runInContext('shazamReqId', env.ctx)) });
    for (const t of Array.from(env.metrics.activeIntervals.values())) t.fn();
    const retry = vm.runInContext('autoIdTimer', env.ctx);
    return { status: String(vm.runInContext('idStatus', env.ctx)), retryMs: retry ? env.metrics.activeTimeouts.get(retry)?.ms : null };
  };

  const first = failWith('network_timeout', 'Network timeout');
  assert.equal(first.status, 'Network timeout, retrying');
  assert.equal(first.retryMs, 20000, 'First network failure retries after 20s');
  const second = failWith('network_timeout', 'Network timeout');
  assert.equal(second.retryMs, 90000, 'Only one quick retry per station');
  const svc = failWith('shazam_error', 'Cannot connect to host amp.shazam.com:443 ssl:default [getaddrinfo failed]');
  assert.equal(svc.status, 'Shazam service error', 'Raw exception text must not reach the hero');
  env.sandbox.on_script_unload();
});

test('59. Lyrics status says only that the file was saved: FooTuner cannot know the lyrics panel shows it', () => {
  const env = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': 'Wings', '[%title%]': 'Maybe Im Amazed' },
    httpHandler: (url) => (url.includes('lrclib.net')
      ? { status: 200, responseText: JSON.stringify([{ plainLyrics: 'Baby, I am amazed at the way you love me all the time' }]) }
      : { status: 200, responseText: '{}' }),
    // No lyric file yet on the first look, so the LRCLIB path runs
    fileTestOverride: (p) => (/Wings - Maybe Im Amazed\.txt$/.test(String(p)) ? false : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 204);
  env.runPaint();
  assert.equal(vm.runInContext('lyricsStatus', env.ctx), 'Lyrics saved');
  env.sandbox.on_script_unload();
});

test('60. Clicking "Lyrics saved" (or the menu item) opens the saved lyrics file; nothing opens without one', () => {
  const run = [];
  const env = createProSandbox({
    width: 1100, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': 'Wings', '[%title%]': 'Maybe Im Amazed' },
    httpHandler: (url) => (url.includes('lrclib.net')
      ? { status: 200, responseText: JSON.stringify([{ plainLyrics: 'Baby, I am amazed at the way you love me all the time' }]) }
      : { status: 200, responseText: '{}' }),
    fileTestOverride: (p) => (/Wings - Maybe Im Amazed\.txt$/.test(String(p)) ? false : undefined),
    popupTrackHandler: ({ items }) => (items.some((i) => i.id === 12) ? 12 : 0),
  });
  env.sandbox.utils.Run = (target) => { run.push(String(target)); return { OK: true }; };
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(1100, 204);
  env.runPaint();
  env.runPaint();
  const r = vm.runInContext('lyricsRect', env.ctx);
  assert.ok(r && r.w > 0, 'A clickable area must cover the lyrics status');
  env.sandbox.on_mouse_lbtn_down(r.x + 2, r.y + 2);
  env.sandbox.on_mouse_lbtn_up(r.x + 2, r.y + 2);
  assert.equal(run.length, 1);
  assert.ok(run[0].endsWith('Wings - Maybe Im Amazed.txt'), `Opens the saved file, got ${run[0]}`);
  // The right-click menu is an overlay drawn by the panel: pick "Open Saved Lyrics" (7th enabled row) by keyboard.
  env.sandbox.window.Height = 900;
  env.sandbox.on_mouse_rbtn_up(10, 10);
  for (let i = 0; i < 7; i++) env.sandbox.on_key_down(40);
  env.sandbox.on_key_down(13);
  assert.equal(run.length, 2, 'Right-click item opens it too');
  env.sandbox.window.Height = 204;
  vm.runInContext("lyricsStatus = ''; invalidateStaticCard()", env.ctx);
  env.runPaint();
  assert.equal(vm.runInContext('lyricsRect', env.ctx), null, 'No click area without saved lyrics');
  assert.equal(vm.runInContext('openSavedLyrics()', env.ctx), false);
  assert.equal(run.length, 2);
  env.sandbox.on_script_unload();
});

test('61. Setup survives a Python without shazamio: the optional Shazam step never stops the layout import', { skip: process.platform !== 'win32' }, () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  const block = ps1.slice(ps1.indexOf('# Optional (opt-in): universal Shazam'), ps1.indexOf('if ($PanoScrobbler -and'));
  assert.ok(block.includes('shazamio'), 'Shazam block found');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft_py_'));
  try {
    // A "py" that behaves like a real Python without the module: writes a traceback to stderr and exits 1
    fs.writeFileSync(path.join(dir, 'py.cmd'), '@echo off\r\necho Traceback (most recent call last): 1>&2\r\nexit /b 1\r\n');
    const run = (nonInteractive, answer, extra = '') => {
      const script = path.join(dir, 'run.ps1');
      fs.writeFileSync(script, '﻿' + [
        "$ErrorActionPreference = 'Stop'",
        '$SkipImport = $false; $SkipDownloads = $false',
        '$NonInteractive = $' + nonInteractive,
        extra,
        "function Read-Host { '" + answer + "' }",
        // Point the script at the stand-in Python instead of whatever is installed on this machine
        "function Get-Command { [pscustomobject]@{ Name = 'py'; Source = '" + path.join(dir, 'py.cmd') + "' } }",
        block,
        "Write-Host 'REACHED-IMPORT'",
      ].join('\r\n'));
      return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      });
    };
    assert.match(run('true', ''), /Skipped optional Shazam ID[\s\S]*REACHED-IMPORT/);
    assert.match(run('false', 'y'), /Skipped optional Shazam install[\s\S]*REACHED-IMPORT/, 'A failing pip must not stop setup either');
    // The setup window's checkbox: -Shazam installs without asking (the failing stand-in pip is reported, not fatal)
    assert.match(run('true', 'no', '$Shazam = $true'), /installing shazamio[\s\S]*Skipped optional Shazam install[\s\S]*REACHED-IMPORT/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('62. Setup window: the .bat opens it with a text-setup fallback, it passes the choices to install.ps1, and -DetectOnly changes nothing', { skip: process.platform !== 'win32' }, () => {
  const bat = fs.readFileSync(path.join(ROOT, 'Setup_FooTuner.bat'), 'utf8');
  assert.match(bat, /-STA -File "%~dp0Setup_FooTuner\.ps1"/);
  assert.match(bat, /if not errorlevel 1 exit \/b[\s\S]*-File "%~dp0install\.ps1"/, 'Text setup runs if the window cannot start');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft gui '));
  try {
    fs.writeFileSync(path.join(dir, 'foobar2000.exe'), 'x');
    const ps = (args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', cwd: dir });
    assert.equal(ps(['-File', path.join(ROOT, 'install.ps1'), '-DetectOnly', '-NonInteractive', '-TargetDir', dir]).trim(), dir);
    assert.deepEqual(fs.readdirSync(dir), ['foobar2000.exe'], '-DetectOnly writes nothing');

    const script = path.join(dir, 'args.ps1');
    fs.writeFileSync(script, '\uFEFF' + [
      ". '" + path.join(ROOT, 'Setup_FooTuner.ps1') + "' -NoShow",
      "Get-SetupArgs 'C:\\a b\\' $true $false",
      "Get-SetupArgs 'C:\\a b' $false $true",
    ].join('\r\n'));
    const [plain, other] = ps(['-STA', '-File', script]).trim().split(/\r?\n/);
    assert.match(plain, /install\.ps1" -NonInteractive -TargetDir "C:\\a b"$/, 'Trailing backslash must not escape the closing quote');
    assert.match(other, /-TargetDir "C:\\a b" -SkipUtag -Shazam$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('63. Setup_FooTuner.exe builds with the Windows compiler, runs the setup script next to it, and falls back to the .bat', { skip: process.platform !== 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft exe '));
  try {
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'build_release.ps1'), '-ExeOnly', '-OutDir', dir], { encoding: 'utf8' });
    const exe = path.join(dir, 'Setup_FooTuner.exe');
    assert.ok(fs.existsSync(exe), 'Launcher compiled');

    // The stand-in script records that it ran and which apartment it got (Windows Forms needs STA)
    fs.writeFileSync(path.join(dir, 'Setup_FooTuner.ps1'), "[Threading.Thread]::CurrentThread.GetApartmentState().ToString() | Out-File (Join-Path $PSScriptRoot 'ran.txt') -Encoding ascii\r\nexit 0\r\n");
    execFileSync(exe, [], { timeout: 60000 });
    assert.equal(fs.readFileSync(path.join(dir, 'ran.txt'), 'utf8').trim(), 'STA');

    // A window that cannot start hands over to the .bat
    fs.writeFileSync(path.join(dir, 'Setup_FooTuner.ps1'), 'exit 2\r\n');
    fs.writeFileSync(path.join(dir, 'Setup_FooTuner.bat'), '@echo off\r\necho fallback> "%~dp0fallback.txt"\r\nexit\r\n');
    assert.throws(() => execFileSync(exe, [], { timeout: 60000 }), (e) => e.status === 2);
    const until = Date.now() + 20000;
    while (!fs.existsSync(path.join(dir, 'fallback.txt')) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    assert.ok(fs.existsSync(path.join(dir, 'fallback.txt')), '.bat fallback ran');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

test('64. Setup window: "Ready to go" installs a separate portable foobar2000 that opens straight into FooTuner', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft new '));
  try {
    fs.mkdirSync(path.join(dir, 'empty'));
    fs.mkdirSync(path.join(dir, 'busy'));
    fs.writeFileSync(path.join(dir, 'busy', 'notes.txt'), 'x');
    const script = path.join(dir, 'run.ps1');
    fs.writeFileSync(script, '\uFEFF' + [
      ". '" + path.join(ROOT, 'Setup_FooTuner.ps1') + "' -NoShow",
      "'args: ' + (Get-SetupArgs 'C:\\a b\\' $true $false $true)",
      "'pack args: ' + (Get-SetupArgs 'C:\\x' $true $false $false 'only')",
      "'pack items: ' + $packBox.Items.Count + ' default ' + $packBox.SelectedIndex",
      "'esl args: ' + (Get-SetupArgs 'C:\\x' $true $false $false '' $true) + ' | box: ' + $eslBox.Checked",
      "'empty ok: ' + (Test-NewCopyFolder '" + path.join(dir, 'empty') + "')",
      "'missing ok: ' + (Test-NewCopyFolder '" + path.join(dir, 'not yet') + "')",
      "'busy ok: ' + (Test-NewCopyFolder '" + path.join(dir, 'busy') + "')",
      "'relative ok: ' + (Test-NewCopyFolder 'FooTuner')",
      "$form.Show(); $newCopy.Checked = $true; $newBox.Text = '" + path.join(dir, 'busy') + "'",
      "$install.PerformClick(); 'busy click: ' + $status.Text + ' | started: ' + [bool]$script:proc",
      "$existing.Checked = $true; 'existing mode boxes: ' + (-not $folderBox.ReadOnly) + '/' + (-not $newBox.ReadOnly)",
      "$form.Close()",
    ].join('\r\n'));
    const out = execFileSync('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', timeout: 120000 });
    assert.match(out, /args: .*install\.ps1" -NonInteractive -NewPortableDir "C:\\a b" -Shortcuts\r?$/m, 'A new copy gets its own folder and shortcuts, no -TargetDir');
    assert.match(out, /pack args: .*-TargetDir "C:\\x" -StationPack only\r?$/m);
    assert.match(out, /pack items: 3 default 0/, 'Starter stations stay the default; the recommended list is a choice');
    assert.match(out, /esl args: .*-TargetDir "C:\\x" -ESLyric \| box: False\r?$/m, 'ESLyric is opt-in');
    assert.match(out, /empty ok: True/);
    assert.match(out, /missing ok: True/);
    assert.match(out, /busy ok: False/, 'Never install into a folder with other files');
    assert.match(out, /relative ok: False/);
    assert.match(out, /busy click: .*empty folder\. \| started: False/);
    assert.match(out, /existing mode boxes: True\/False/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }

  // The installer only accepts the signed official installer, marks the folder portable before running it,
  // and only closes the foobar2000 it installs into
  const ps = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  assert.match(ps, /https:\/\/www\.foobar2000\.org\/files\/\$name/);
  assert.match(ps, /Get-AuthenticodeSignature[\s\S]*Illustrate Ltd/);
  assert.match(ps, /portable_mode_enabled'\) -Force \| Out-Null\s*\n\s*#[^\n]*\n\s*\$p = Start-Process -FilePath \$setup -ArgumentList "\/S \/D=\$Dir"/);
  assert.match(ps, /Get-Process foobar2000[^\n]*Where-Object \{ \$_\.Path -and \(\$_\.Path -ieq \$fbExe\) \}/);

  // Starter settings: Columns UI picked and already known, nothing else
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(ROOT, 'tools', 'portable_seed', 'config.sqlite'), { readOnly: true });
  try {
    const blobs = Object.fromEntries(db.prepare('select name, hex(value) v from configBlobs').all().map((r) => [r.name, r.v]));
    const columnsUi = '240A2DF1A4A8184696596F66DE067524';
    assert.deepEqual(blobs, {
      'cfg_var.094A28DA-C6E8-4392-BAF1-AD0F29E5B303': columnsUi,
      'cfg_var.AD13B1D4-A6F7-425E-A93B-2A3C7DC37A93': '02000000' + columnsUi + 'DEE8BC6E5CA5094E9EFEA8B6A66D69FD',
    });
    assert.deepEqual(db.prepare('select name, value from configInts').all().map((r) => [r.name, r.value]), [['core.configVersion', 2000]]);
    for (const t of ['configStrings', 'configReals']) assert.equal(db.prepare(`select count(*) n from ${t}`).get().n, 0);
  } finally {
    db.close();
  }
});

test('69. Recommended stations pack: built from the CC0 list, added on request, removed without touching the user\'s own stations', async () => {
  const { parseRecommendedReadme } = await import(pathToFileURL(path.join(ROOT, 'tools', 'build_recommended_pack.mjs')).href);
  const md = [
    '## Apps & Players',
    '- [Not a station](https://example.org): An app. [Stream](https://example.org/app)',
    '## The Station Directory <a id="the-station-directory"></a>',
    '### Electronic',
    '- [Bassdrive](https://www.bassdrive.com): Drum and bass since 2001. [Stream](https://www.bassdrive.com/bassdrive.m3u)',
    '- ⭐ [NTS](https://www.nts.live/): Founded in Hackney in 2011. ([1](http://stream-relay-geo.ntslive.net/stream), [2](http://stream-relay-geo.ntslive.net/stream2)) and [mixtapes](https://www.nts.live/infinite-mixtapes).',
    '- [After Hours FM](https://ah.fm): Trance *live* sets. [Stream](http://fr.ah.fm:8000/,)',
    '### Rock, Indie, Alternative, Country & Folk <a id="rock"></a>',
    '- [BBC Radio 6 Music](https://www.bbc.co.uk/6music): Alternative music. [Stream](http://bbc.example/6music.m3u8) ([More BBC streams](https://gist.github.com/x/y))',
    '- [Aaja Music](https://aajamusic.com/): DJ sets. [Channel 1](https://aaja.radiocult.fm/stream) / [Channel 2](https://aaja-2.radiocult.fm/stream)',
    '- [WebSDR](https://www.websdr.org): Web interface for radio receivers.',
    '## Experimental, Nerdy & Scanners <a id="experimental"></a>',
    '- [Sleepbot](https://sleepbot.com/): Ambient since 1999. [Stream](http://primarystream.sleepbot.com:8218/seb)',
    '## Multi-Station Networks',
    '- [SomaFM](https://somafm.com): Many channels. [Stream](https://somafm.com/x.pls)',
  ].join('\n');
  const { stations, skipped } = parseRecommendedReadme(md);
  const byName = Object.fromEntries(stations.map((s) => [s.name, s]));
  assert.deepEqual(stations.map((s) => s.name), ['Bassdrive', 'NTS - 1', 'NTS - 2', 'After Hours FM', 'BBC Radio 6 Music', 'Aaja Music - Channel 1', 'Aaja Music - Channel 2', 'Sleepbot']);
  assert.equal(byName['After Hours FM'].url, 'http://fr.ah.fm:8000/,', 'Stream links are kept exactly as published');
  assert.equal(byName['After Hours FM'].bio, 'Trance live sets.');
  assert.equal(byName['NTS - 1'].starred, true);
  assert.equal(byName['BBC Radio 6 Music'].genre, 'Rock, Indie, Alternative, Country & Folk');
  assert.equal(byName.Sleepbot.genre, 'Experimental, Nerdy & Scanners');
  assert.ok(stations.every((s) => s.pack === 'rrs' && /^rrs_[0-9a-f]{10}$/.test(s.id) && s.homepage && s.bio));
  assert.ok(!stations.some((s) => /gist\.github|infinite-mixtapes|example\.org\/app|somafm/.test(s.url)), 'Pages, apps and other sections are not stations');
  assert.equal(skipped.length, 1, 'An entry without a stream link is skipped');

  // The shipped pack is that format
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'profile', 'themes', 'footuner', 'recommended_stations.json'), 'utf8'));
  assert.equal(shipped.license, 'CC0-1.0');
  assert.ok(shipped.stations.length > 400 && shipped.stations.length === shipped.count);
  assert.equal(new Set(shipped.stations.map((s) => s.id)).size, shipped.stations.length, 'No duplicate streams');

  // In FooTuner: add (twice), "only", remove
  const pack = { stations: [
    { id: 'rrs_aaaaaaaaaa', name: 'Pack One', url: 'https://one.example/live', genre: 'Jazz & Blues', homepage: 'https://one.example', bio: 'One bio.', pack: 'rrs' },
    { id: 'rrs_bbbbbbbbbb', name: 'Pack Copy Of Mine', url: 'http://mine.example/stream/', genre: 'Electronic', bio: 'Dup.', pack: 'rrs' },
  ] };
  const catalog = { stations: [
    { id: 'starter_fip_main', name: 'FIP', url: 'https://icecast.radiofrance.fr/fip-hifi.aac', genre: 'Eclectic' },
    { id: 'direct_1', name: 'My Station', url: 'https://mine.example/stream', genre: 'Mine' },
  ] };
  const holder = {};
  const env = createProSandbox({
    readFileOverride: (p) => {
      const s = String(p);
      if (/recommended_stations\.json$/i.test(s)) return JSON.stringify(pack);
      if (/stations_catalog\.json$/i.test(s) && !(holder.env && holder.env.writtenFiles.has(p))) return JSON.stringify(catalog);
      return undefined;
    },
  });
  holder.env = env;
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const run = (code) => vm.runInContext(code, env.ctx);
  const names = () => run('FT_PRO.loadCatalog(true).map((s) => s.name)');
  assert.equal(run('FT_PRO.applyStationPackRequest()'), null, 'Nothing happens without a request from setup');
  assert.deepEqual(JSON.parse(JSON.stringify(run('FT_PRO.addStationPack()'))), { ok: true, added: 1, total: 3 }, 'A stream the user already has is not added twice (http/https, trailing slash)');
  assert.equal(run('FT_PRO.addStationPack()').added, 0, 'Adding again adds nothing');
  const one = run('FT_PRO.loadCatalog(true).find((s) => s.name === "Pack One")');
  assert.equal(one.bio, 'One bio.');
  assert.equal(one.pack, 'rrs');
  assert.equal(run('FT_PRO.countPackStations()'), 1);
  assert.equal(run('FT_PRO.countMissingPackStations()'), 0, 'The menu offers Add only while something is missing');
  assert.equal(run('FT_PRO.urlsMatch("http://ice.bassdrive.net:80/stream", "http://ice.bassdrive.net/stream")'), true, 'foobar2000 drops a default port');
  assert.equal(run('FT_PRO.urlsMatch("https://a.example:443/x", "https://a.example/x")'), true);
  assert.equal(run('FT_PRO.urlsMatch("http://a.example:8000/x", "http://a.example/x")'), false, 'Other ports are different streams');
  assert.equal(run('FT_PRO.removeStationPack()').removed, 1);
  assert.deepEqual([...names()], ['FIP', 'My Station'], 'Remove keeps the starter and the user\'s own stations');

  // Setup's request: "only" adds the pack and drops just the FooTuner starter stations, then the request is gone
  const flag = run('FT_PRO.STATIONS_DIR') + 'add_recommended_stations.flag';
  env.writtenFiles.set(flag, 'only\r\n');
  assert.equal(run('FT_PRO.applyStationPackRequest()').added, 1);
  assert.deepEqual([...names()], ['My Station', 'Pack One']);
  assert.ok(!env.writtenFiles.has(flag), 'The request is used once');

  // Menu, stations panel, installer and setup window are wired to it
  const header = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'), 'utf8');
  assert.match(header, /idx === 14\)[\s\S]*addStationPack\(\)/);
  assert.match(header, /idx === 15\)[\s\S]*removeStationPack\(\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'), 'utf8'), /\napplyStationPackRequest\(\);[^\n]*\nreloadStations\(true\);/);
  const inst = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  assert.match(inst, /\[ValidateSet\('', 'add', 'only'\)\]\s*\n\s*\[string\]\$StationPack/);
  assert.match(inst, /add_recommended_stations\.flag/);
  const hero = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'), 'utf8');
  assert.match(hero, /const stationBio = \(fb\.IsPlaying && !curArtist && curStation && curStation\.bio\)/);
});

test('70. Optional ESLyric: off by default, skipped under Smart App Control, own layout, and the Hero passes it the song', () => {
  // Setup window: a checkbox, off by default, that adds -ESLyric
  const setup = fs.readFileSync(path.join(ROOT, 'Setup_FooTuner.ps1'), 'utf8');
  assert.match(setup, /if \(\$ESLyric\) \{ \$a \+= ' -ESLyric' \}/);
  assert.match(setup, /\$eslBox = New-Control CheckBox/);
  assert.doesNotMatch(setup, /\$eslBox\.Checked = \$true/, 'ESLyric is never picked for the user');
  assert.match(setup, /VerifiedAndReputablePolicyState[\s\S]*if \(\$sacState -eq 1\) \{\s*\n\s*\$eslBox\.Enabled = \$false/);
  assert.match(setup, /Get-SetupArgs \$folder [^\n]*\$eslBox\.Checked[^\n]*\)/);

  // Installer: skipped when Smart App Control is on, script control switched on, ESLyric layout only after a good install
  const inst = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
  assert.match(inst, /\[switch\]\$ESLyric/);
  assert.match(inst, /if \(\$sac -eq 'on'\) \{\s*\n\s*Write-Host "\[!\] Skipped ESLyric/);
  assert.match(inst, /Repo = 'ESLyric\/release'[^\n]*Optional = \$true/);
  assert.match(inst, /if \(\$ok -and \$c\.Id -eq 'foo_uie_eslyric'\) \{[\s\S]*?'enable_script_control'[\s\S]*?\$useESLyric = \$true/);
  assert.match(inst, /if \(\$useESLyric -and \(Test-Path \$eslFcl\)\) \{ \$dstFcl = \$eslFcl \}/);

  // Layouts: only the ESLyric variant has the ESLyric panel, in place of FooTuner's lyrics panel
  const eslGuid = Buffer.from('10BB7A54ACD8394C9F8B9C7AF989443D', 'hex'); // 547ABB10-D8AC-4C39-9F8B-9C7AF989443D
  const main = fs.readFileSync(path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64.fcl'));
  const esl = fs.readFileSync(path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64_ESLyric.fcl'));
  assert.equal(main.indexOf(eslGuid), -1);
  assert.ok(esl.indexOf(eslGuid) > 0);
  assert.ok(main.includes('footuner_pro_lyrics.js') && !esl.includes('footuner_pro_lyrics.js'));
  for (const f of ['header', 'stations', 'hero', 'history', 'presets']) assert.ok(esl.includes(`footuner_pro_${f}.js`), f);

  // Hero: sends the cleaned song to ESLyric once it is known; a missing or blocked ESLyric is tried once, then left alone
  const hero = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'), 'utf8');
  const fn = hero.match(/let eslControl = null;\r?\nfunction requestESLyric[\s\S]*?\r?\n\}\r?\n/);
  assert.ok(fn, 'requestESLyric is defined');
  assert.match(hero, /publishLyrics\('idle'\);\s*\n\s*return;\s*\n\s*\}\s*\n\s*requestESLyric\(cleanA, cleanT\);/);
  const calls = [];
  let made = 0;
  const ok = vm.createContext({ ActiveXObject: function (id) { made++; assert.equal(id, 'ESLyric'); this.RequestLyric = (t, a) => calls.push([t, a]); } });
  vm.runInContext(fn[0], ok);
  vm.runInContext("requestESLyric('Meimuna & El Duende', 'Aux gens du vide'); requestESLyric('A', 'B');", ok);
  assert.deepEqual(calls, [['Aux gens du vide', 'Meimuna & El Duende'], ['B', 'A']], 'RequestLyric takes title first');
  assert.equal(made, 1, 'One ESLyric object is reused');
  let tries = 0;
  const missing = vm.createContext({ ActiveXObject: function () { tries++; throw new Error('not registered'); } });
  vm.runInContext(fn[0], missing);
  vm.runInContext("requestESLyric('A', 'B'); requestESLyric('C', 'D');", missing);
  assert.equal(tries, 1, 'No ESLyric: no error, and no retry on every song');
});

test('65. Stream links: playlist URLs are resolved when added, Radio Browser keeps the plain url, and a station-name "artist" is not a song', () => {
  const env = createProSandbox({
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? '[]' : undefined),
    httpHandler: (url) => {
      if (url === 'http://radio.example.org/listen.pls') return { status: 200, responseText: '[playlist]\nNumberOfEntries=2\nFile1=http://radio.example.org:8000/live\nTitle1=Example\nFile2=http://backup.example.org/live\n' };
      if (url === 'https://radio.example.org/tune.m3u') return { status: 200, responseText: '#EXTM3U\n#EXTINF:-1,Example\nhttps://radio.example.org/stream.aac\n' };
      if (url === 'http://broken.example.org/x.pls') return { status: 404, responseText: '' };
      return { status: 200, responseText: '[]' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const add = (u) => vm.runInContext(`FT_PRO.addDirectStation({ url: ${JSON.stringify(u)}, name: 'T' }, false)`, env.ctx);
  assert.equal(add('http://radio.example.org/listen.pls').url, 'http://radio.example.org:8000/live', '.pls resolves to its first stream');
  assert.equal(add('https://radio.example.org/tune.m3u').url, 'https://radio.example.org/stream.aac', '.m3u resolves to its stream');
  assert.equal(add('https://hls.example.org/live/master.m3u8').url, 'https://hls.example.org/live/master.m3u8', 'HLS .m3u8 is a stream, never resolved');
  assert.equal(add('http://broken.example.org/x.pls').url, 'http://broken.example.org/x.pls', 'A playlist that cannot be read is kept as given');
  const m3u = [...env.writtenFiles.entries()].find(([k]) => /T_.*\.m3u8$/.test(k) && String(env.writtenFiles.get(k)).includes(':8000/live'));
  assert.ok(m3u, 'The saved station file points at the resolved stream');

  // Radio Browser: url_resolved first unless it carries a volatile auth token, plain url as fallback
  const crb = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/crb.js'), 'utf8');
  assert.match(crb, /url:\s*\(_resolved\s*&&\s*!_hasAuthToken\)\s*\?\s*_resolved\s*:\s*\(_plain\s*\|\|\s*_resolved\)/);
  assert.doesNotMatch(crb, /if \(!json_data\[i\] \|\| !json_data\[i\]\.url_resolved\) continue;/);

  const missing = (a, t, s) => vm.runInContext(`FT_PRO.isMissingTrackMeta(${JSON.stringify(a)}, ${JSON.stringify(t)}, ${JSON.stringify(s)}, '')`, env.ctx);
  assert.equal(missing('KEXP', 'Where the Music Matters', 'KEXP 90.3 FM'), true);
  assert.equal(missing('KEXP 90.3 FM', 'Seattle', 'KEXP'), true);
  assert.equal(missing('Radio Paradise', 'Commercial free', 'Radio Paradise'), true);
  assert.equal(missing('Queen', 'Bohemian Rhapsody', 'Queen FM'), false, 'A band named like the station is still a song');
  assert.equal(missing('Kraftwerk', 'Tour de France', 'KEXP 90.3 FM'), false);

  // History skips the station-name "artist" too
  const hi = createProSandbox({
    width: 340, height: 420,
    readFileOverride: (p) => {
      if (/session_history\.json$/i.test(String(p))) return '[]';
      if (/stations_catalog\.json$/i.test(String(p))) return JSON.stringify({ stations: [{ id: 'rp', name: 'Radio Paradise', url: 'https://stream.radioparadise.com/aac-320', genre: 'Eclectic' }] });
      return undefined;
    },
    tfMap: { '[%artist%]': 'Radio Paradise', '[%title%]': 'Commercial free', '[%path%]': 'https://stream.radioparadise.com/aac-320' },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  assert.equal(vm.runInContext('FT_PRO.findStation(fb.GetNowPlaying()).name', hi.ctx), 'Radio Paradise', 'Test setup: the stream matches the station');
  assert.equal(vm.runInContext('entries.length', hi.ctx), 0);
});

test('66. Lyrics panel shows lyrics for identified songs: Hero publishes searching/found/missing, the panel draws them, and the layout uses it', () => {
  // Hero: an LRCLIB hit publishes searching then found; a miss publishes missing
  let lrclib = [{ plainLyrics: 'Baby, I am amazed at the way you love me all the time' }];
  const hero = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': 'Wings', '[%title%]': 'Maybe Im Amazed' },
    httpHandler: (url) => (url.includes('lrclib.net') ? { status: 200, responseText: JSON.stringify(lrclib) } : { status: 200, responseText: '{}' }),
    fileTestOverride: (p) => (/[\\/]lyrics[\\/]/i.test(String(p)) ? false : undefined),
  });
  hero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  const lyr = () => hero.metrics.notifyCalls.filter((c) => c.name === 'footuner_lyrics').map((c) => JSON.parse(c.info));
  const states = lyr().map((x) => x.state);
  assert.ok(states.includes('searching') && states[states.length - 1] === 'found', `got ${states}`);
  const found = lyr().pop();
  assert.equal(found.artist, 'Wings');
  assert.match(found.path, /Wings - Maybe Im Amazed\.txt$/);

  // Asking again (as the panel does when it loads) repeats the current state
  hero.metrics.notifyCalls.length = 0;
  hero.sandbox.on_notify_data('footuner_lyrics_request', '1');
  assert.equal(lyr()[0].state, 'found');

  lrclib = [];
  hero.metrics.notifyCalls.length = 0;
  vm.runInContext("cacheCleanRadioLyrics('Nobody', 'Unknown Instrumental', reqToken)", hero.ctx);
  assert.equal(lyr().pop().state, 'missing');
  hero.sandbox.on_script_unload();

  // Panel: draws the song and its lyrics, and a message when there are none
  const lyricsFile = 'C:\\fake\\lyrics\\Wings - Maybe Im Amazed.txt';
  const panel = createProSandbox({
    width: 340, height: 420,
    readFileOverride: (p) => (p === lyricsFile ? '\uFEFFBaby, I am amazed at the way you love me all the time\n\nMaybe I am afraid' : undefined),
  });
  panel.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_lyrics.js'));
  assert.ok(panel.metrics.notifyCalls.some((c) => c.name === 'footuner_lyrics_request'), 'Panel asks Hero for the current state');
  panel.sandbox.on_size(340, 420);
  panel.sandbox.on_notify_data('footuner_lyrics', JSON.stringify({ state: 'found', artist: 'Wings', title: 'Maybe Im Amazed', path: lyricsFile }));
  panel.drawnTexts.length = 0;
  panel.runPaint();
  const text = panel.drawnTexts.join('\n');
  assert.match(text, /Maybe Im Amazed/);
  assert.match(text, /Maybe I am afraid/);
  assert.doesNotMatch(text, /\uFEFF/);

  panel.sandbox.on_notify_data('footuner_lyrics', JSON.stringify({ state: 'missing', artist: 'Nobody', title: 'Unknown', path: '' }));
  panel.drawnTexts.length = 0;
  panel.runPaint();
  assert.match(panel.drawnTexts.join('\n'), /No lyrics found/);

  // Layout: the LYRICS tab is the FooTuner panel, and OpenLyrics is no longer required
  const fcl = fs.readFileSync(path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64.fcl'));
  assert.ok(fcl.toString('utf8').includes('footuner_pro_lyrics.js'));
  assert.equal(fcl.indexOf(Buffer.from('OpenLyrics Panel')), -1);
});

test('67. A station that sends its own name as the artist starts auto-ID instead of a lyrics lookup', () => {
  const env = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://kexp.streamguys1.example/kexp160.aac', '[%artist%]': 'KEXP', '[%title%]': 'Where the Music Matters' },
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p))
      ? JSON.stringify({ stations: [{ id: 'k', name: 'KEXP 90.3 FM', url: 'https://kexp.streamguys1.example/kexp160.aac', genre: 'Eclectic' }] })
      : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  vm.runInContext('autoIdEnabled = true; refreshNowPlaying(true)', env.ctx);
  assert.ok([...env.metrics.activeTimeouts.values()].some((t) => t.ms === 2500), 'Auto-ID is scheduled');
  assert.ok(!env.metrics.httpAsyncCalls.some((c) => /lrclib\.net/.test(c.url)), 'No lyrics lookup for the slogan');
  const last = env.metrics.notifyCalls.filter((c) => c.name === 'footuner_lyrics').pop();
  assert.equal(JSON.parse(last.info).state, 'idle');
  env.sandbox.on_script_unload();
});

test('68. Lyrics lookup retries without "(Version ...)" extras and with only the first artist before giving up', () => {
  const asked = [];
  const env = createProSandbox({
    width: 900, height: 204,
    tfMap: { '[%path%]': 'https://radio.example.org/live', '[%artist%]': '', '[%title%]': '' },
    httpHandler: (url) => {
      if (!url.includes('lrclib.net')) return { status: 200, responseText: '{}' };
      const q = new URL(url).searchParams;
      asked.push(q.get('artist_name') + ' | ' + q.get('track_name'));
      const hit = q.get('artist_name') === 'Choklate' && q.get('track_name') === 'Love Yourself';
      return { status: 200, responseText: JSON.stringify(hit ? [{ plainLyrics: 'Love yourself, love yourself, before you love somebody else' }] : []) };
    },
    fileTestOverride: (p) => (/[\\/]lyrics[\\/]/i.test(String(p)) ? false : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.metrics.notifyCalls.length = 0;
  vm.runInContext("cacheCleanRadioLyrics('Choklate, Katalyst', 'Love Yourself (Version francaise)', reqToken)", env.ctx);
  assert.deepEqual(asked, [
    'Choklate, Katalyst | Love Yourself (Version francaise)',
    'Choklate, Katalyst | Love Yourself',
    'Choklate | Love Yourself',
  ]);
  const last = JSON.parse(env.metrics.notifyCalls.filter((c) => c.name === 'footuner_lyrics').pop().info);
  assert.equal(last.state, 'found');
  assert.equal(last.title, 'Love Yourself (Version francaise)', 'The panel keeps the song name as broadcast');

  // A plain miss asks only once
  asked.length = 0;
  vm.runInContext("cacheCleanRadioLyrics('Nobody', 'Unknown', reqToken)", env.ctx);
  assert.equal(asked.length, 1);
  env.sandbox.on_script_unload();
});

test('71. v2.13 shared helpers: APP_VERSION, compareSemver, Watchlist store, and Radio Paradise / SomaFM live adapters', () => {
  const env = createProSandbox({
    readFileOverride: (p) => (/wishlist\.json$/i.test(String(p)) ? undefined : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const run = (code) => vm.runInContext(code, env.ctx);

  assert.match(run('FT_PRO.APP_VERSION'), /^\d+\.\d+\.\d+$/);
  assert.equal(run('FT_PRO.GITHUB_REPO'), 'SamDozer/footuner-pro-x64');
  assert.equal(run('FT_PRO.compareSemver("v2.13.0", "2.12.0")'), 1);
  assert.equal(run('FT_PRO.compareSemver("2.13.0", "v2.13.0")'), 0);
  assert.equal(run('FT_PRO.compareSemver("2.12.9", "2.13.0")'), -1);
  assert.equal(run('FT_PRO.compareSemver("2.13.1-beta.1", "2.13.0")'), 1);
  assert.equal(run('FT_PRO.compareSemver("bad", "2.13.0")'), 0);

  // Watchlist add, dedupe, accent-insensitive match, and remove
  assert.equal(run('FT_PRO.addWatchEntry("Black Sabbath")'), true);
  assert.equal(run('FT_PRO.addWatchEntry("black sabbath")'), false, 'Duplicate watchlist entries must be ignored');
  assert.equal(run('FT_PRO.addWatchEntry("João Gilberto")'), true);
  assert.equal(run('FT_PRO.matchWatchlist("Black Sabbath", "Paranoid")'), 'Black Sabbath');
  assert.equal(run('FT_PRO.matchWatchlist("Joao Gilberto", "Chega de Saudade")'), 'João Gilberto');
  assert.equal(run('FT_PRO.matchWatchlist("Pink Floyd", "Time")'), '');
  assert.equal(run('FT_PRO.removeWatchEntry("black sabbath")'), true);
  assert.equal(run('FT_PRO.matchWatchlist("Black Sabbath", "Paranoid")'), '');

  // Radio Paradise & SomaFM zero-key live metadata adapters
  const rpAd = run('FT_PRO.resolveLiveMetaAdapter("https://stream.radioparadise.com/aac-320")');
  assert.equal(rpAd && rpAd.provider, 'radioparadise');
  const rpParsed = run(`FT_PRO.parseLiveMetaPayload(${JSON.stringify(rpAd)}, JSON.stringify({ artist: 'Radiohead', title: 'Reckoner', album: 'In Rainbows', cover: 'https://img.radioparadise.com/covers/l/123.jpg', time: 180 }))`);
  assert.equal(rpParsed.artist, 'Radiohead');
  assert.equal(rpParsed.title, 'Reckoner');
  assert.equal(rpParsed.album, 'In Rainbows');
  assert.equal(rpParsed.coverUrl, 'https://img.radioparadise.com/covers/l/123.jpg');

  const sfAd = run('FT_PRO.resolveLiveMetaAdapter("https://ice2.somafm.com/groovesalad-128-aac")');
  assert.equal(sfAd && sfAd.provider, 'somafm');
  assert.match(sfAd.apiUrl, /somafm\.com\/songs\/groovesalad\.json$/);
  const sfParsed = run(`FT_PRO.parseLiveMetaPayload(${JSON.stringify(sfAd)}, JSON.stringify({ songs: [{ artist: 'Bonobo', title: 'Kiara', album: 'Black Sands' }] }))`);
  assert.equal(sfParsed.artist, 'Bonobo');
  assert.equal(sfParsed.title, 'Kiara');
  assert.equal(sfParsed.album, 'Black Sands');
});

test('72. Lyrics panel stays top-aligned on new tracks, renders scrollbar, and supports persisted A- / A+ font sizing', () => {
  const longLyrics = Array.from({ length: 45 }, (_, i) => `Line ${i + 1} of unsynced radio lyrics text`).join('\n');
  const f1 = 'C:\\fake\\lyrics\\Band - Song1.txt';
  const f2 = 'C:\\fake\\lyrics\\Band - Song2.txt';
  const env = createProSandbox({
    width: 340,
    height: 360,
    readFileOverride: (p) => (p === f1 ? longLyrics : (p === f2 ? 'First line of song two' : undefined)),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_lyrics.js'));
  env.sandbox.on_size(340, 360);
  env.sandbox.on_notify_data('footuner_lyrics', JSON.stringify({ state: 'found', artist: 'Band', title: 'Song1', path: f1 }));
  env.runPaint();

  // Scroll down manually, then switch to a new song -> scrollY MUST reset to 0 (never hang at bottom)
  env.sandbox.on_mouse_wheel(-5);
  assert.ok(vm.runInContext('scrollY', env.ctx) > 0, 'Manual wheel scroll must move scrollY');
  env.sandbox.on_notify_data('footuner_lyrics', JSON.stringify({ state: 'found', artist: 'Band', title: 'Song2', path: f2 }));
  assert.equal(vm.runInContext('scrollY', env.ctx), 0, 'New unsynced track must always start at top (scrollY === 0)');

  // A+ / A- font sizing persists via window.SetProperty
  const beforeSize = vm.runInContext('fontSize', env.ctx);
  vm.runInContext('adjustFontSize(2)', env.ctx);
  assert.equal(vm.runInContext('fontSize', env.ctx), beforeSize + 2);
  assert.equal(env.sandbox.window.GetProperty('footuner.lyricsFontSize', 0), beforeSize + 2);
  vm.runInContext('adjustFontSize(-20)', env.ctx);
  assert.ok(vm.runInContext('fontSize', env.ctx) >= 9, 'Font size must clamp to readable minimum');
});

test('73. Native dark ARTIST tab fetches Deezer + Wikipedia + MusicBrainz, syncs with live IDs, and ships in both FCL layouts', () => {
  const artistPath = path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_artist.js');
  assert.ok(fs.existsSync(artistPath), 'footuner_pro_artist.js must exist');

  const env = createProSandbox({
    width: 340,
    height: 520,
    tfMap: { '[%path%]': 'https://stream.example.org/rock', '[%artist%]': 'Zzyx Testband', '[%title%]': 'Paranoid' },
    httpHandler: (url) => {
      if (url.includes('api.deezer.com/search/artist')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            data: [{ name: 'Zzyx Testband', nb_fan: 4500000, picture_big: 'https://cdn.example.com/sabbath.jpg' }],
          }),
        };
      }
      if (url.includes('en.wikipedia.org/api/rest_v1/page/summary/')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            title: 'Zzyx Testband',
            type: 'standard',
            description: 'English rock band',
            extract: 'Zzyx Testband were an English rock band formed in Birmingham in 1968.',
            content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Zzyx_Testband' } },
          }),
        };
      }
      if (url.includes('musicbrainz.org/ws/2/artist')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            artists: [{
              name: 'Zzyx Testband',
              area: { name: 'United Kingdom' },
              'begin-area': { name: 'Birmingham' },
              'life-span': { begin: '1968', end: '2017', ended: true },
              tags: [{ name: 'heavy metal', count: 50 }, { name: 'hard rock', count: 30 }],
            }],
          }),
        };
      }
      return { status: 404, responseText: '{}' };
    },
  });
  env.sandbox.include(artistPath);
  env.sandbox.on_size(340, 520);
  env.drawnTexts.length = 0;
  env.runPaint();

  const text = env.drawnTexts.join('\n');
  assert.match(text, /ZZYX TESTBAND/i, 'Artist heading must render');
  assert.match(text, /Birmingham/i, 'MusicBrainz origin must render');
  assert.match(text, /heavy metal/i, 'MusicBrainz genres must render');
  assert.match(text, /formed in Birmingham in 1968/i, 'Wikipedia extract must render');
  assert.ok(env.metrics.downloadAsyncCalls.some((c) => c.url === 'https://cdn.example.com/sabbath.jpg'), 'Deezer portrait must download asynchronously');

  // Must also update when Hero broadcasts footuner_identified_track (e.g. FIP/NTS/Shazam)
  env.sandbox.on_notify_data('footuner_identified_track', JSON.stringify({ artist: 'Miles Davis', title: 'So What', station: 'FIP' }));
  assert.equal(vm.runInContext('curArtistName', env.ctx), 'Miles Davis');

  // Guard against CP1252 mojibake (pure ASCII source using \uXXXX escapes) and unrelated Wikipedia fallback hits
  const artistSrc = fs.readFileSync(artistPath, 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(artistSrc), false, 'footuner_pro_artist.js must stay pure ASCII (\\uXXXX escapes) to prevent JSplitter CP1252 mojibake');
  assert.equal(vm.runInContext('wikiTitleMatchesArtist("Mathias Eick", "Tony Paeleman")', env.ctx), false, 'Wikipedia fallback must reject unrelated artist articles');
  assert.equal(vm.runInContext('wikiTitleMatchesArtist("Zzyx Testband (band)", "Zzyx Testband")', env.ctx), true, 'Wikipedia fallback must accept disambiguated matching artist titles');

  // Both FCL layouts must include footuner_pro_artist.js
  for (const name of ['FooTuner_Pro_x64.fcl', 'FooTuner_Pro_x64_ESLyric.fcl']) {
    const fcl = fs.readFileSync(path.join(ROOT, 'profile/layouts', name));
    assert.ok(fcl.toString('utf8').includes('footuner_pro_artist.js'), `${name} must include ARTIST tab panel`);
  }
});

test('74. Hero Deezer artwork fallback, footuner_artist_ask answer, and Watchlist match notification', () => {
  const watchPath = path.join(ROOT, 'user-data\\stations\\wishlist.json');
  const env = createProSandbox({
    width: 900,
    height: 204,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(watchPath) ? JSON.stringify({ version: 1, items: ['Miles Davis'] }) : undefined),
    tfMap: { '[%path%]': 'https://radio.example.org/jazz', '[%artist%]': 'Miles Davis', '[%title%]': 'So What' },
    httpHandler: (url) => {
      if (url.includes('itunes.apple.com')) return { status: 200, responseText: JSON.stringify({ results: [] }) };
      if (url.includes('api.deezer.com/search')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            data: [{ artist: { name: 'Miles Davis' }, album: { title: 'Kind of Blue', cover_big: 'https://cdn.example.com/kob.jpg' } }],
          }),
        };
      }
      return { status: 200, responseText: '[]' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(900, 204);
  env.runPaint();

  assert.ok(env.metrics.downloadAsyncCalls.some((c) => c.url === 'https://cdn.example.com/kob.jpg'), 'Hero must fall back to Deezer cover when iTunes misses');
  assert.equal(vm.runInContext('curWatchMatch', env.ctx), 'Miles Davis', 'Hero must detect watchlist match');
  assert.ok(env.metrics.notifyCalls.some((c) => c.name === 'notify' && /WATCH/i.test(String(c.info))), 'Hero must notify header on watchlist match');

  env.metrics.notifyCalls.length = 0;
  env.sandbox.on_notify_data('footuner_artist_ask', '1');
  const ans = env.metrics.notifyCalls.find((c) => c.name === 'footuner_identified_track');
  assert.ok(ans && JSON.parse(ans.info).artist === 'Miles Davis', 'Hero must answer footuner_artist_ask with current artist');
  env.sandbox.on_script_unload();
});

test('75. History repeat play counters (x2/x3), watchlist highlight, and 500-entry retention', () => {
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const watchPath = path.join(ROOT, 'user-data\\stations\\wishlist.json');
  const seed = [
    { time: '10:00', title: 'Paranoid', artist: 'Black Sabbath', station: 'KSHE 95' },
    { time: '09:40', title: 'Time', artist: 'Pink Floyd', station: 'Prog FM' },
    { time: '09:10', title: 'Paranoid', artist: 'Black Sabbath', station: 'Rock FM' },
  ];
  const env = createProSandbox({
    width: 340,
    height: 420,
    readFileOverride: (p) => {
      if (path.resolve(p) === path.resolve(histPath)) return JSON.stringify(seed);
      if (path.resolve(p) === path.resolve(watchPath)) return JSON.stringify({ version: 1, items: ['Black Sabbath'] });
      return undefined;
    },
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  env.sandbox.on_size(340, 420);
  env.drawnTexts.length = 0;
  env.runPaint();

  assert.equal(vm.runInContext('getPlayCount("Black Sabbath", "Paranoid")', env.ctx), 2);
  assert.ok(env.drawnTexts.some((t) => /×2|x2/i.test(t)), `History must render repeat play count badge, drew: ${env.drawnTexts.join(' | ')}`);
  assert.ok(env.drawnTexts.some((t) => /★|WATCH/i.test(t)), 'History must highlight watched entries');
});

test('76. Header in-app GitHub Releases update checker detects newer tag, respects 24h cache, and renders update pill', () => {
  const env = createProSandbox({
    width: 1480,
    height: 60,
    httpHandler: (url) => {
      if (url.includes('api.github.com/repos/SamDozer/footuner-pro-x64/releases/latest')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            tag_name: 'v9.9.9',
            html_url: 'https://github.com/SamDozer/footuner-pro-x64/releases/tag/v9.9.9',
          }),
        };
      }
      return { status: 200, responseText: '{}' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  env.sandbox.on_size(1480, 60);
  env.sandbox.FT_HEADER.checkForUpdates(true);

  const upd = env.sandbox.FT_HEADER.getUpdateInfo();
  assert.equal(upd.available, true, 'Update checker must flag v9.9.9 as newer than local APP_VERSION');
  assert.equal(upd.latestTag, 'v9.9.9');
  env.sandbox.on_size(1480, 60);
  const lay = env.sandbox.FT_HEADER.getLayoutDebug();
  assert.ok(lay.hitZones.some((z) => z.id === 'act_update'), 'Header must expose clickable update badge when newer version exists');
  env.sandbox.on_script_unload();
});

test('77. DPI-aware dark installer: PerMonitorV2 manifest embedded in Setup_FooTuner.exe, dark titlebar & collapsible options in Setup_FooTuner.ps1', { skip: process.platform !== 'win32' }, () => {
  const manifestPath = path.join(ROOT, 'tools', 'setup_launcher.manifest');
  assert.ok(fs.existsSync(manifestPath), 'tools/setup_launcher.manifest must exist');
  const manifestXml = fs.readFileSync(manifestPath, 'utf8');
  assert.match(manifestXml, /PerMonitorV2/, 'Manifest must declare PerMonitorV2 DPI awareness');

  const setupPs = fs.readFileSync(path.join(ROOT, 'Setup_FooTuner.ps1'), 'utf8');
  assert.match(setupPs, /SetProcessDpiAwarenessContext/, 'Setup_FooTuner.ps1 must opt into Per-Monitor V2 DPI');
  assert.match(setupPs, /DwmSetWindowAttribute/, 'Setup_FooTuner.ps1 must enable native dark titlebar');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft dpi '));
  try {
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'build_release.ps1'), '-ExeOnly', '-OutDir', dir], { encoding: 'utf8' });
    const exeBuf = fs.readFileSync(path.join(dir, 'Setup_FooTuner.exe'));
    assert.ok(exeBuf.includes('PerMonitorV2'), 'Compiled Setup_FooTuner.exe must embed the PerMonitorV2 manifest');

    const probe = path.join(dir, 'probe.ps1');
    fs.writeFileSync(probe, '\uFEFF' + [
      ". '" + path.join(ROOT, 'Setup_FooTuner.ps1') + "' -NoShow",
      "$form.Show()",
      "'border:' + $form.FormBorderStyle",
      "'collapsed:' + $optionsPanel.Visible",
      "$optionsToggle.PerformClick()",
      "'expanded:' + $optionsPanel.Visible",
      "'fits:' + ($form.Height -le [System.Windows.Forms.Screen]::FromControl($form).WorkingArea.Height)",
      "$form.Close()",
    ].join('\r\n'));
    const out = execFileSync('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', probe], { encoding: 'utf8', timeout: 120000 });
    assert.match(out, /border:Sizable/, 'Installer window must be resizable for DPI/accessibility');
    assert.match(out, /collapsed:False/, 'Options & Extras drawer must start collapsed');
    assert.match(out, /expanded:True/, 'Clicking Options & Extras toggle must expand the drawer');
    assert.match(out, /fits:True/, 'Installer window must fit inside the active screen WorkingArea');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});

test('78. v2.50 theme presets (Classic Slate + Warm Tube WCAG AA contrast) & smart radio ad/ident classifier', () => {
  const env = createProSandbox();
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const run = (code) => vm.runInContext(code, env.ctx);

  // Switch to Warm Tube & verify live THEME mutation + WCAG 2.2 AA contrast (>= 4.5:1)
  assert.equal(run('FT_PRO.getThemePreset()'), 'slate');
  assert.equal(run('FT_PRO.applyThemePreset("warm_tube")'), true);
  assert.equal(run('FT_PRO.getThemePreset()'), 'warm_tube');
  const warm = run('FT_PRO.THEME');
  function relLum(argb) {
    const ch = [(argb >> 16) & 0xFF, (argb >> 8) & 0xFF, argb & 0xFF].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? (s / 12.92) : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  const cr = (a, b) => (Math.max(relLum(a), relLum(b)) + 0.05) / (Math.min(relLum(a), relLum(b)) + 0.05);
  for (const key of ['textPrimary', 'textSecondary', 'textMuted', 'accent', 'amber', 'info']) {
    assert.ok(cr(warm[key], warm.surface1) >= 4.5, `Warm Tube THEME.${key} must meet WCAG AA >= 4.5:1, got ${cr(warm[key], warm.surface1).toFixed(2)}:1`);
  }
  assert.equal(run('FT_PRO.applyThemePreset("slate")'), true);

  // Smart classifier filters ad breaks & station idents without touching real songs
  assert.equal(run('FT_PRO.classifyRadioMeta("", "Commercial Break - Back in 2 mins", "Rock FM")'), 'ad_break');
  assert.equal(run('FT_PRO.classifyRadioMeta("Station ID", "You are listening to Jazz FM", "Jazz FM")'), 'ident');
  assert.equal(run('FT_PRO.classifyRadioMeta("", "News Update & Weather", "City FM")'), 'ad_break');
  assert.equal(run('FT_PRO.classifyRadioMeta("Queen", "Radio Ga Ga", "Classic FM")'), 'song');
  assert.equal(run('FT_PRO.classifyRadioMeta("AC/DC", "Back In Black", "Rock FM")'), 'song');
  assert.equal(run('FT_PRO.isMissingTrackMeta("", "Commercial Break", "Rock FM", "")'), true);
});

test('79. v2.50 Live Dial Scan probe builder & Icecast/SHOUTcast status parsers', () => {
  const env = createProSandbox();
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  const run = (code) => vm.runInContext(code, env.ctx);

  const fipPlan = run('FT_PRO.buildStationProbePlan({ name: "FIP", url: "https://icecast.radiofrance.fr/fip-hifi.aac" })');
  assert.equal(fipPlan.kind, 'adapter');
  assert.equal(fipPlan.adapter.provider, 'radiofrance');

  const icPlan = run('FT_PRO.buildStationProbePlan({ name: "My Ice", url: "https://radio.example.org:8000/live.mp3" })');
  assert.equal(icPlan.kind, 'icecast');
  assert.equal(icPlan.url, 'https://radio.example.org:8000/status-json.xsl');

  const iceJson = JSON.stringify({
    icestats: {
      source: [
        { listenurl: 'http://radio.example.org:8000/other', title: 'Other - Song' },
        { listenurl: 'http://radio.example.org:8000/live.mp3', title: 'Miles Davis - Blue in Green' },
      ],
    },
  });
  const p1 = run(`FT_PRO.parseIcecastStatusText(${JSON.stringify(iceJson)}, "/live.mp3", "My Ice")`);
  assert.equal(p1.artist, 'Miles Davis');
  assert.equal(p1.title, 'Blue in Green');

  const sc7 = '<html><body>42,1,120,200,42,128,Pink Floyd - Wish You Were Here</body></html>';
  const p2 = run(`FT_PRO.parseIcecastStatusText(${JSON.stringify(sc7)}, "/stream", "Prog FM")`);
  assert.equal(p2.artist, 'Pink Floyd');
  assert.equal(p2.title, 'Wish You Were Here');
});

test('80. v2.50 Hero interactive FM dial tuning, Magic Eye tube indicator, and Seen HH:MM / STALE freshness readout', () => {
  const env = createProSandbox({
    width: 960,
    height: 204,
    tfMap: { '[%path%]': 'https://stream.zeno.fm/hm25xdd8mg0uv', '[%artist%]': 'Pink Floyd', '[%title%]': 'Time', '[%codec%]': 'MP3', '[%bitrate%]': '192' },
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? stubCatalogJson() : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  env.sandbox.on_size(960, 204);
  env.drawnTexts.length = 0;
  env.runPaint();

  const dial = vm.runInContext('dialRect', env.ctx);
  assert.ok(dial && dial.w > 100 && dial.h >= 20, 'Hero must expose interactive dialRect');
  assert.ok(env.drawnTexts.some((t) => /Seen \d{2}:\d{2}/.test(t)), `Hero must display Seen HH:MM freshness timestamp, drew: ${env.drawnTexts.join(' | ')}`);
  assert.equal(env.metrics.activeIntervals.size, 0, 'Magic Eye & interactive dial must use ZERO animation intervals');

  // Force stale timestamp (>16 min ago) and verify STALE badge renders cleanly
  vm.runInContext('trackSeenAtMs = Date.now() - 1000000; invalidateStaticCard()', env.ctx);
  env.drawnTexts.length = 0;
  env.runPaint();
  assert.ok(env.drawnTexts.some((t) => /STALE/.test(t)), 'Hero must flag tracks unchanged for >15m as STALE');

  // Clicking on the interactive FM dial tunes the nearest catalog station
  const beforeCalls = env.metrics.addLocationsAsyncCalls.length;
  env.sandbox.on_mouse_lbtn_down(dial.x + Math.floor(dial.w * 0.5), dial.y + Math.floor(dial.h / 2));
  env.sandbox.on_mouse_lbtn_up(dial.x + Math.floor(dial.w * 0.5), dial.y + Math.floor(dial.h / 2));
  assert.ok(env.metrics.addLocationsAsyncCalls.length > beforeCalls || env.metrics.execDefaultActionCalls.length > 0, 'Clicking FM dial must tune nearest station');
  env.sandbox.on_script_unload();
});

test('81. v2.50 Station Directory SCAN DIAL populates live Now Playing tracks and filters stations by playing song', () => {
  const cat = JSON.stringify({
    version: 2,
    stations: [
      { id: 'fip', name: 'FIP Radio', url: 'https://icecast.radiofrance.fr/fip-hifi.aac', genre: 'Eclectic', format: 'AAC', bitrate: '192' },
      { id: 'soma', name: 'SomaFM Groove', url: 'https://ice2.somafm.com/groovesalad-128-aac', genre: 'Ambient', format: 'AAC', bitrate: '128' },
    ],
  });
  const env = createProSandbox({
    width: 330,
    height: 520,
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? cat : undefined),
    httpHandler: (url) => {
      if (url.includes('api.radiofrance.fr')) {
        return {
          status: 200,
          responseText: JSON.stringify({
            levels: [{ position: 0, items: ['s1'] }],
            steps: { s1: { title: 'Teardrop', authors: 'Massive Attack', end: Math.floor(Date.now() / 1000) + 120 } },
          }),
        };
      }
      if (url.includes('somafm.com/songs/groovesalad.json')) {
        return { status: 200, responseText: JSON.stringify({ songs: [{ artist: 'Bonobo', title: 'Kiara' }] }) };
      }
      return { status: 404, responseText: '' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  env.sandbox.on_size(330, 520);
  vm.runInContext('scanLiveDial()', env.ctx);
  env.drawnTexts.length = 0;
  env.runPaint();

  assert.ok(env.drawnTexts.some((t) => t.includes('Massive Attack - Teardrop')), 'Stations must show live playing track from SCAN DIAL');
  assert.ok(env.drawnTexts.some((t) => t.includes('Bonobo - Kiara')), 'Stations must show SomaFM live playing track');

  // Filtering by playing artist ("Massive Attack") must match FIP Radio
  vm.runInContext('filterQuery = "massive attack"; applyFilter()', env.ctx);
  assert.equal(vm.runInContext('filteredStations.length', env.ctx), 1);
  assert.equal(vm.runInContext('filteredStations[0].name', env.ctx), 'FIP Radio');
});

test('82. v2.50 Broadcast Log Today-in-Numbers stats, Time-Jump filter, and TOP 10 Airplay Charts mode', () => {
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const seed = [
    { time: '14:25', title: 'Paranoid', artist: 'Black Sabbath', station: 'KSHE 95' },
    { time: '14:15', title: 'Iron Man', artist: 'Black Sabbath', station: 'KSHE 95' },
    { time: '14:10', title: 'Paranoid', artist: 'Black Sabbath', station: 'Rock FM' },
    { time: '09:05', title: 'Time', artist: 'Pink Floyd', station: 'Prog FM' },
  ];
  const env = createProSandbox({
    width: 340,
    height: 460,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? JSON.stringify(seed) : undefined),
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  env.sandbox.on_size(340, 460);

  const stats = vm.runInContext('computeLogStats()', env.ctx);
  assert.equal(stats.total, 4);
  assert.equal(stats.unique, 3);
  assert.equal(stats.topArtist, 'Black Sabbath');

  // Time-Jump around 14:20 (+-30m) returns the 3 afternoon tracks, excluding 09:05
  vm.runInContext('setTimeFilter("14:20")', env.ctx);
  assert.equal(vm.runInContext('getVisibleEntries().length', env.ctx), 3);
  vm.runInContext('setTimeFilter("")', env.ctx);

  // TOP mode renders local Top 10 Songs & Top 10 Artists charts
  vm.runInContext('toggleChartsMode()', env.ctx);
  assert.equal(vm.runInContext('chartsMode', env.ctx), true);
  env.drawnTexts.length = 0;
  env.runPaint();
  const txt = env.drawnTexts.join('\n');
  assert.match(txt, /TOP SONGS/i);
  assert.match(txt, /TOP ARTISTS/i);
  assert.match(txt, /Black Sabbath/);
});

test('83. v3.7.1 release hygiene: version 3.7.1 across codebase, pure ASCII pro panels, and zero external attribution leak', () => {
  const themeJs = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'), 'utf8');
  assert.match(themeJs, /APP_VERSION\s*=\s*'3\.7\.1'/);
  const setupPs = fs.readFileSync(path.join(ROOT, 'Setup_FooTuner.ps1'), 'utf8');
  assert.match(setupPs, /\$AppVersion\s*=\s*'3\.7\.1'/);
  const manifest = fs.readFileSync(path.join(ROOT, 'tools/setup_launcher.manifest'), 'utf8');
  assert.match(manifest, /version="3\.7\.1\.0"/);

  // Every Pro JS panel must stay pure ASCII (using \uXXXX escapes) to prevent JSplitter CP1252 mojibake
  const proDir = path.join(ROOT, 'profile/themes/footuner/js/pro');
  for (const f of fs.readdirSync(proDir)) {
    if (!f.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(proDir, f), 'utf8');
    // Check code/strings outside comments for non-ASCII, and verify artist/lyrics/history/stations/hero/header have no raw UTF-8 middot/dash
    assert.equal(/[·–★×]/.test(src), false, `${f} must use \\uXXXX escapes instead of raw UTF-8 symbols`);
  }

  // Zero tuneping string in user-facing files
  for (const rel of ['README.md', 'CHANGELOG.md', 'Setup_FooTuner.ps1']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/tuneping/i.test(content), false, `${rel} must not mention tuneping`);
  }
});

test('84. Issue #2: Spotify search button (app URI vs web fallback, identify-first, compact button and right-click, Hero + History)', () => {
  // 1) Theme URL helpers + app vs web detection
  const noApp = createProSandbox({ enableUtilsRun: true });
  noApp.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  assert.equal(vm.runInContext('FT_PRO.spotifySearchUrl("Pink Floyd", "Echoes", false)', noApp.ctx), 'https://open.spotify.com/search/Pink%20Floyd%20Echoes');
  assert.equal(vm.runInContext('FT_PRO.spotifySearchUrl("Pink Floyd", "Echoes", true)', noApp.ctx), 'spotify:search:Pink%20Floyd%20Echoes');
  assert.equal(vm.runInContext('FT_PRO.openSpotifySearch("Pink Floyd", "Echoes")', noApp.ctx), true);
  assert.equal(noApp.metrics.utilsRunCalls.at(-1), 'https://open.spotify.com/search/Pink%20Floyd%20Echoes', 'Falls back to open.spotify.com when Spotify app is not installed');

  // When Spotify protocol handler exists in registry -> opens spotify:search: URI
  const withApp = createProSandbox({ enableUtilsRun: true });
  const origActiveX = withApp.sandbox.ActiveXObject;
  withApp.sandbox.ActiveXObject = function (id) {
    const obj = origActiveX(id);
    if (String(id).toLowerCase() === 'wscript.shell') {
      obj.RegRead = (k) => (String(k).toLowerCase().includes('spotify') ? '"C:\\Users\\Me\\AppData\\Roaming\\Spotify\\Spotify.exe" --uri="%1"' : '');
    }
    return obj;
  };
  withApp.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  assert.equal(vm.runInContext('FT_PRO.openSpotifySearch("Pink Floyd", "Echoes")', withApp.ctx), true);
  assert.equal(withApp.metrics.utilsRunCalls.at(-1), 'spotify:search:Pink%20Floyd%20Echoes', 'Opens spotify: app URI when Spotify desktop app is installed');

  // 2) Hero: SPOTIFY button next to YT SEARCH on wide windows, directly available on narrow windows
  const wide = createProSandbox({ width: 960, height: 204, tfMap: { '[%artist%]': 'Pink Floyd', '[%title%]': 'Echoes' } });
  wide.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  wide.sandbox.on_size(960, 204);
  wide.runPaint();
  const wideIds = Array.from(vm.runInContext('actionRects.map((r) => r.id)', wide.ctx));
  assert.equal(wideIds.indexOf('spotify'), wideIds.indexOf('youtube') + 1, `SPOTIFY must sit right after YT SEARCH on wide windows, got: ${JSON.stringify(wideIds)}`);
  wide.sandbox.window.Height = 900;
  wide.sandbox.on_size(960, 900);
  wide.sandbox.on_mouse_rbtn_up(10, 10);
  wide.drawnTexts.length = 0;
  wide.runPaint();
  assert.ok(wide.drawnTexts.some((t) => /Spotify/i.test(t)), 'Hero right-click overlay menu must include Spotify search');
  wide.sandbox.on_script_unload();

  const narrow = createProSandbox({ width: 600, height: 204, tfMap: { '[%artist%]': 'Pink Floyd', '[%title%]': 'Echoes' } });
  narrow.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  narrow.sandbox.on_size(600, 204);
  narrow.runPaint();
  const narrowIds = Array.from(vm.runInContext('actionRects.map((r) => r.id)', narrow.ctx));
  assert.ok(narrowIds.includes('spotify'), 'Keep Spotify directly accessible on laptops');
  narrow.sandbox.on_script_unload();

  // 3) Identify-first rule: no song known -> identifies first, then opens Spotify; never searches station name
  const bbc = createProSandbox({
    width: 960, height: 204, enableUtilsRun: true,
    tfMap: { '[%path%]': 'https://lsn.lv/bbcradio.m3u8?station=bbc_6music', '[%artist%]': '', '[%title%]': '' },
    httpHandler: (url) => (url.includes('rms.api.bbc.co.uk')
      ? { status: 200, responseText: JSON.stringify({ data: [{ titles: { primary: 'Kraftwerk', secondary: 'Tour De France' }, offset: { now_playing: true } }] }) }
      : { status: 404, responseText: '' }),
  });
  bbc.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
  bbc.sandbox.on_size(960, 204);
  bbc.runPaint();
  bbc.metrics.utilsRunCalls.length = 0;
  vm.runInContext('lookupNowPlayingSpotify()', bbc.ctx);
  assert.ok(bbc.metrics.utilsRunCalls.some((u) => String(u).includes('open.spotify.com/search/Kraftwerk%20Tour%20De%20France')), `Must identify first and search song on Spotify, got: ${JSON.stringify(bbc.metrics.utilsRunCalls)}`);
  bbc.sandbox.on_script_unload();

  // 4) History: lookupHistorySpotify & right-click menu entry
  const histPath = path.join(ROOT, 'user-data\\stations\\session_history.json');
  const hi = createProSandbox({
    width: 340, height: 420, enableUtilsRun: true,
    readFileOverride: (p) => (path.resolve(p) === path.resolve(histPath) ? JSON.stringify([{ time: '14:20', title: 'Time', artist: 'Pink Floyd', station: 'Prog FM' }]) : undefined),
    tfMap: { '[%artist%]': '', '[%title%]': '' },
  });
  hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
  hi.sandbox.on_size(340, 420);
  assert.equal(vm.runInContext('lookupHistorySpotify(0)', hi.ctx), true);
  assert.equal(hi.metrics.utilsRunCalls.at(-1), 'https://open.spotify.com/search/Pink%20Floyd%20Time');
  hi.sandbox.on_mouse_rbtn_up(40, 90);
  hi.drawnTexts.length = 0;
  hi.runPaint();
  assert.ok(hi.drawnTexts.some((t) => /Spotify/i.test(t)), 'History right-click overlay menu must include Search on Spotify');
});

test('85. Setup_FooTuner.ps1 guards empty paths, builds ProcessStartInfo safely, and renders readable dark disabled controls', () => {
  const setupSrc = fs.readFileSync(path.join(ROOT, 'Setup_FooTuner.ps1'), 'utf8');
  assert.doesNotMatch(setupSrc, /if\s*\(\s*Test-Path\s+\$(?:folderBox|newBox)\.Text\s*\)/, 'Browse handlers must guard empty TextBox before calling Test-Path');
  assert.doesNotMatch(setupSrc, /New-Object\s+(?:System\.)?Diagnostics\.ProcessStartInfo\s*\(/, 'Must not use PS5.1 constructor paren syntax with + expressions for ProcessStartInfo');
  assert.match(setupSrc, /UseMnemonic\s*=\s*\$false/, 'Labels/CheckBoxes must disable WinForms mnemonic stripping of &');

  // Dot-source Setup_FooTuner.ps1 -NoShow and verify Test-SafeExistingDir + New-InstallProcessStartInfo work with zero errors
  const out = execFileSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `. '${path.join(ROOT, 'Setup_FooTuner.ps1').replace(/'/g, "''")}' -NoShow; ` +
    `$res1 = Test-SafeExistingDir ''; $res2 = Test-SafeExistingDir '   '; $res3 = Test-SafeExistingDir '${ROOT.replace(/'/g, "''")}'; ` +
    `$psi = New-InstallProcessStartInfo 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' '-NoProfile -File "x.ps1"' 'C:\\temp\\a.log'; ` +
    `Write-Output "$res1|$res2|$res3|$($psi.FileName)|$($psi.Arguments.Contains('a.log'))"`,
  ], { encoding: 'utf8' }).trim();
  assert.equal(out.split(/\r?\n/).at(-1).trim(), 'False|False|True|cmd.exe|True', `Setup helpers must succeed cleanly, got: ${out}`);
});

test('86. Rotating auth-token URLs are never persisted across sessions (resolvePlaylistUrl, crb.js, session-only findStation)', () => {
  const env = createProSandbox({
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? '[]' : undefined),
    httpHandler: (url) => {
      if (url === 'https://radio.example.org/auth.pls') {
        return { status: 200, responseText: '[playlist]\nFile1=https://n0c.radiojar.com/abc123?rj-ttl=5&rj-tok=AAABk8h7iq0AQ2PMSYqqrfwS6A\n' };
      }
      if (url === 'https://radio.example.org/jwt.m3u') {
        return { status: 200, responseText: '#EXTM3U\nhttps://cdn.example.org/live.aac?token=eyJhbGciOiJIUzI1NiJ9&expires=1799999999\n' };
      }
      return { status: 200, responseText: '[]' };
    },
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  assert.equal(vm.runInContext('FT_PRO.hasVolatileAuthToken("https://n0c.radiojar.com/abc?rj-ttl=5&rj-tok=XYZ")', env.ctx), true);
  assert.equal(vm.runInContext('FT_PRO.hasVolatileAuthToken("https://cdn.example.org/stream?token=abc&expires=123")', env.ctx), true);
  assert.equal(vm.runInContext('FT_PRO.hasVolatileAuthToken("https://stream-relay-geo.ntslive.net/stream?client=direct")', env.ctx), false);
  assert.equal(vm.runInContext('FT_PRO.hasVolatileAuthToken("https://icecast.radiofrance.fr/fip-hifi.aac")', env.ctx), false);

  const st1 = vm.runInContext('FT_PRO.addDirectStation({ url: "https://radio.example.org/auth.pls", name: "RadioJar Test" }, false)', env.ctx);
  assert.equal(st1.url, 'https://radio.example.org/auth.pls', 'Must NOT cache tokenized rj-tok resolved URL across sessions');
  const st2 = vm.runInContext('FT_PRO.addDirectStation({ url: "https://radio.example.org/jwt.m3u", name: "JWT Test" }, false)', env.ctx);
  assert.equal(st2.url, 'https://radio.example.org/jwt.m3u', 'Must NOT cache tokenized ?token= resolved URL across sessions');

  // Session-only matching: playing a playlist URL matches its ephemeral redirected URL in-memory during the session
  vm.runInContext('FT_PRO.playStation(FT_PRO.loadCatalog(false)[0])', env.ctx);
  const matched = vm.runInContext('FT_PRO.findStation({ Path: "https://cdn.example.org/live.aac?token=freshSessionTok&expires=999999" })', env.ctx);
  assert.equal(matched && matched.name, 'JWT Test', 'findStation must match session-redirected tokenized stream back to its station in memory');

  // crb.js must skip url_resolved when it carries a volatile auth token and fall back to stable url
  const crb = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/crb.js'), 'utf8');
  assert.match(crb, /rj-tok|hasVolatileAuthToken|_hasAuthToken/, 'crb.js must avoid persisting tokenized url_resolved');
});

test('87. Station Directory: SCAN keeps genre/bitrate/codec visible on its own row + inline search-as-you-type (no InputBox popup)', () => {
  const env = createProSandbox({
    width: 330, height: 600,
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? JSON.stringify({
      version: 2,
      stations: [
        { id: 'fip', name: 'FIP Groove', url: 'https://icecast.radiofrance.fr/fipgroove-hifi.aac', genre: 'Funk / Soul', format: 'aac', bitrate: '192', logo: '', online: true },
        { id: 'bbc6', name: 'BBC Radio 6 Music', url: 'https://lsn.lv/bbcradio.m3u8?station=bbc_6music', genre: 'Alternative', format: 'hls', bitrate: '320', logo: '', online: true },
      ],
    }) : undefined),
  });
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  env.sandbox.on_size(330, 600);

  // 1) Inject a live scanned track and verify BOTH genre/bitrate/codec AND live track render simultaneously
  vm.runInContext('liveNowPlaying.set(liveKeyFor("https://icecast.radiofrance.fr/fipgroove-hifi.aac"), "Marvin Gaye - What\'s Going On"); rebuildDisplayRows();', env.ctx);
  env.drawnTexts.length = 0;
  env.runPaint();
  assert.ok(env.drawnTexts.some((t) => t.includes('Funk / Soul') && t.includes('192 kbps') && t.includes('AAC')),
    `Genre/bitrate/codec must remain visible when SCAN finds a live track, got: ${JSON.stringify(env.drawnTexts)}`);
  assert.ok(env.drawnTexts.some((t) => t.includes('Marvin Gaye - What\'s Going On')),
    `Live Now Playing track must render in its own row, got: ${JSON.stringify(env.drawnTexts)}`);

  // 2) Clicking search box activates inline typing without opening utils.InputBox popup
  env.metrics.inputBoxCalls = 0;
  const sr = vm.runInContext('searchRect', env.ctx);
  env.sandbox.on_mouse_lbtn_down(sr.x + 12, sr.y + 12);
  env.sandbox.on_mouse_lbtn_up(sr.x + 12, sr.y + 12);
  assert.equal(env.metrics.inputBoxCalls, 0, 'Clicking search box must NOT open an InputBox popup');
  assert.equal(vm.runInContext('searchFocused', env.ctx), true, 'Clicking search box must focus inline search');

  // Typing "bbc" filters live on every keystroke
  env.sandbox.on_char('b'.charCodeAt(0));
  env.sandbox.on_char('b'.charCodeAt(0));
  env.sandbox.on_char('c'.charCodeAt(0));
  assert.equal(vm.runInContext('filterQuery', env.ctx), 'bbc');
  assert.equal(vm.runInContext('filteredStations.length', env.ctx), 1);
  assert.equal(vm.runInContext('filteredStations[0].name', env.ctx), 'BBC Radio 6 Music');

  // Backspace updates filter live; Escape clears filter
  env.sandbox.on_key_down(8); // VK_BACK
  assert.equal(vm.runInContext('filterQuery', env.ctx), 'bb');
  env.sandbox.on_key_down(27); // VK_ESCAPE
  assert.equal(vm.runInContext('filterQuery', env.ctx), '');
  assert.equal(vm.runInContext('filteredStations.length', env.ctx), 2);
  env.sandbox.on_script_unload();
});

test('88. Warm Tube theme ships colour-only Columns UI FCLs and applies them when switching themes', () => {
  const warmFcl = path.join(ROOT, 'profile/layouts/FooTuner_Colors_WarmTube.fcl');
  const slateFcl = path.join(ROOT, 'profile/layouts/FooTuner_Colors_Slate.fcl');
  assert.ok(fs.existsSync(warmFcl), 'FooTuner_Colors_WarmTube.fcl must exist');
  assert.ok(fs.existsSync(slateFcl), 'FooTuner_Colors_Slate.fcl must exist');
  const warmBuf = fs.readFileSync(warmFcl);
  // Warm Tube canvas RGB(18, 14, 9) -> COLORREF little-endian bytes: 0x12, 0x0e, 0x09, 0x00
  assert.ok(warmBuf.includes(Buffer.from([18, 14, 9, 0])), 'WarmTube FCL must contain Warm Tube #120e09 background COLORREF');
  // Colour-only FCL must NOT contain DATASET_LAYOUT GUID so switching themes never reloads panels or interrupts playback
  const layoutGuidBytes = Buffer.from('6503f02cd7f2784e9fcac1d56e2707d8', 'hex');
  assert.equal(warmBuf.includes(layoutGuidBytes), false, 'Colour-only FCL must not include Layout dataset');

  // Calling applyThemePreset("warm_tube", true) triggers /columnsui:import-quiet for FooTuner_Colors_WarmTube.fcl
  const env = createProSandbox();
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
  vm.runInContext('FT_PRO.applyThemePreset("warm_tube", true)', env.ctx);
  assert.ok(env.metrics.wshRunCalls.some((c) => String(c).includes('/columnsui:import-quiet') && String(c).includes('FooTuner_Colors_WarmTube.fcl')),
    `Switching to warm_tube must import FooTuner_Colors_WarmTube.fcl, got: ${JSON.stringify(env.metrics.wshRunCalls)}`);
});

test('89. FooTuner console panel: log feeds, command line, filters, scrolling, token-safe stream URLs', () => {
  const env = createProSandbox({ width: 700, height: 420 });
  env.sandbox.window.SetInterval = env.sandbox.setInterval;
  env.sandbox.window.ClearInterval = env.sandbox.clearInterval;
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_console.js'));
  env.sandbox.on_size(700, 420);
  const run = (code) => vm.runInContext(code, env.ctx);
  const typeLine = (s) => { for (const ch of s) env.sandbox.on_char(ch.charCodeAt(0)); env.sandbox.on_key_down(13); };
  const log = () => run('FT_CONSOLE.entries().map((e) => e.level + "|" + e.src + "|" + e.msg + "|" + e.count)').join('\n');

  env.runPaint();
  assert.ok(env.drawnTexts.includes('CONSOLE'));
  assert.equal(env.metrics.pushClipCount, env.metrics.popClipCount, 'clip push/pop must balance');

  // Feeds from other panels + playback callbacks
  for (let i = 0; i < 3; i++) env.sandbox.on_notify_data('notify', 'Copied: X');
  env.sandbox.on_notify_data('footuner_console', JSON.stringify({ level: 'error', src: 'hero', msg: 'bad thing' }));
  env.sandbox.on_notify_data('footuner_identified_track', JSON.stringify({ artist: 'Pink Floyd', title: 'Echoes', source: 'shazam' }));
  env.sandbox.on_playback_stop(1);
  assert.match(log(), /info\|notify\|Copied: X\|3/);
  assert.match(log(), /error\|hero\|bad thing/);
  assert.match(log(), /ok\|id\|Pink Floyd - Echoes/);
  assert.match(log(), /warn\|play\|Stream ended/);

  // Commands
  typeLine('status'); typeLine('tune epic'); typeLine('vol 50'); typeLine('bogus');
  assert.match(log(), /State    PLAYING/);
  assert.match(log(), /info\|tune\|Tuning Epic Rock Radio/);
  assert.ok(Math.abs(run('fb.Volume') + 6.0206) < 0.01);
  assert.match(log(), /error\|\|Unknown command "bogus"/);

  // Level filter hides info but never your own command output
  typeLine('level warn'); env.drawnTexts.length = 0; env.runPaint();
  assert.ok(env.drawnTexts.includes('bad thing'));
  assert.ok(!env.drawnTexts.includes('Copied: X (x3)'));

  // Stream auth tokens are never printed
  const tok = createProSandbox({ width: 700, height: 420, tfMap: { '[%path%]': 'https://a.b/live?rj-tok=SECRET' } });
  tok.sandbox.window.SetInterval = tok.sandbox.setInterval;
  tok.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_console.js'));
  vm.runInContext('FT_CONSOLE.run("status")', tok.ctx);
  assert.doesNotMatch(vm.runInContext('JSON.stringify(FT_CONSOLE.entries())', tok.ctx), /SECRET/);

  // Scrolling: wheel up stops following, LATEST resumes
  typeLine('level all');
  for (let i = 0; i < 300; i++) run(`FT_CONSOLE.info('t', 'line ${i}')`);
  env.runPaint();
  assert.equal(run('tail'), true);
  env.sandbox.on_mouse_wheel(1);
  assert.equal(run('tail'), false);
  env.runPaint();
  const r = run('rects.latest');
  env.sandbox.on_mouse_lbtn_down(r.x + 3, r.y + 3);
  env.sandbox.on_mouse_lbtn_up(r.x + 3, r.y + 3);
  assert.equal(run('tail'), true);
  assert.ok(run('entries.length') <= 1000);
});

test('90. Station Directory: Collapse/Expand All Groups menu & Remove Station from Directory', () => {
  let savedCatalogText = JSON.stringify({
    version: 2,
    stations: [
      { id: 'fip', name: 'FIP Groove', url: 'https://icecast.radiofrance.fr/fipgroove-hifi.aac', genre: 'Funk / Soul', format: 'aac', bitrate: '192', logo: '', online: true },
      { id: 'bbc6', name: 'BBC Radio 6 Music', url: 'https://lsn.lv/bbcradio.m3u8?station=bbc_6music', genre: 'Alternative', format: 'hls', bitrate: '320', logo: '', online: true },
      { id: 'nts1', name: 'NTS 1', url: 'https://stream-relay-geo.ntslive.net/stream', genre: 'Eclectic', format: 'mp3', bitrate: '128', logo: '', online: true },
    ],
  });
  const env = createProSandbox({
    width: 330, height: 600,
    properties: { ft_stations_grouped: true },
    readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? savedCatalogText : undefined),
  });
  const origWrite = env.sandbox.utils.WriteTextFile;
  env.sandbox.utils.WriteTextFile = (p, txt, bom) => {
    if (/stations_catalog\.json\.tmp$/i.test(String(p))) savedCatalogText = String(txt); // saved through a temporary file
    return origWrite(p, txt, bom);
  };
  env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
  env.sandbox.on_size(330, 600);

  // 1) Grouped mode starts expanded (3 group headers + 3 station rows = 6 displayRows)
  assert.equal(vm.runInContext('displayRows.length', env.ctx), 6);

  // Right-click a station row -> overlay menu must include Collapse/Expand All Groups + Remove Station
  const rowY = vm.runInContext('HEADER_H + displayRows[1].y + 10', env.ctx);
  env.sandbox.on_mouse_rbtn_up(40, rowY);
  env.drawnTexts.length = 0;
  env.runPaint();
  assert.ok(env.drawnTexts.some((t) => t === 'Collapse All Groups'), `Menu must offer Collapse All Groups, got: ${JSON.stringify(env.drawnTexts)}`);
  assert.ok(env.drawnTexts.some((t) => t === 'Expand All Groups'), 'Menu must offer Expand All Groups');
  assert.ok(env.drawnTexts.some((t) => /Remove ".*" from Directory/.test(t)), 'Menu must offer Remove Station from Directory');

  // 2) Collapse All -> only 3 group headers remain; Expand All -> back to 6 rows
  vm.runInContext('collapseAllGroups()', env.ctx);
  assert.equal(vm.runInContext('displayRows.length', env.ctx), 3, 'Collapse All Groups hides all station rows');
  vm.runInContext('expandAllGroups()', env.ctx);
  assert.equal(vm.runInContext('displayRows.length', env.ctx), 6, 'Expand All Groups restores all station rows');

  // 3) Remove Station -> removes from catalog & reloads sidebar to 2 stations
  assert.equal(vm.runInContext('removeStationFromCatalog(allStations[0])', env.ctx), true);
  assert.equal(vm.runInContext('allStations.length', env.ctx), 2, 'Removed station must disappear from Station Directory');
  assert.equal(JSON.parse(savedCatalogText).stations.length, 2, 'Catalog JSON must persist station removal');
  env.sandbox.on_script_unload();
});

test('91. v3.0.0 Pano Scrobbler optional install, Link Helper & post-setup Shazam installer in Header menu', () => {
  // 1) Setup_FooTuner.ps1 Get-SetupArgs passes -PanoScrobbler when opted in
  const out = execFileSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `. '${path.join(ROOT, 'Setup_FooTuner.ps1').replace(/'/g, "''")}' -NoShow; ` +
    `$a1 = Get-SetupArgs 'C:\\fb' $true $false $false '' $false $true; ` +
    `$a2 = Get-SetupArgs 'C:\\fb' $true $false $false '' $false $false; ` +
    `Write-Output "$($a1.Contains('-PanoScrobbler'))|$($a2.Contains('-PanoScrobbler'))"`,
  ], { encoding: 'utf8' }).trim();
  assert.equal(out.split(/\r?\n/).at(-1).trim(), 'True|False', `Get-SetupArgs must include -PanoScrobbler only when checked, got: ${out}`);

  // 2) setup_extras.ps1 exists & supports shazam, pano_install, pano_link
  const extrasPath = path.join(ROOT, 'profile/themes/footuner/tools/setup_extras.ps1');
  assert.ok(fs.existsSync(extrasPath), 'setup_extras.ps1 must exist');
  const extrasSrc = fs.readFileSync(extrasPath, 'utf8');
  assert.match(extrasSrc, /pano-scrobbler-windows-x64\.exe/, 'Must download official Pano Scrobbler Windows x64 installer');
  assert.match(extrasSrc, /FooTuner_SMTC/, 'Link helper must guide choosing FooTuner_SMTC');
  assert.match(extrasSrc, /pip install.*shazamio/, 'Post-setup Shazam helper must install shazamio');

  // 3) Header exposes runExtrasHelper for pano_link, pano_install, shazam and menu includes Scrobbling & Song ID
  const hdr = createProSandbox({ width: 1480, height: 54 });
  hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
  hdr.sandbox.on_size(1480, 54);
  assert.equal(vm.runInContext('FT_HEADER.runExtrasHelper("pano_link")', hdr.ctx), true);
  assert.ok(hdr.metrics.wshRunCalls.at(-1).includes('-Action pano_link'), 'pano_link must launch setup_extras.ps1 -Action pano_link');
  assert.equal(vm.runInContext('FT_HEADER.runExtrasHelper("shazam")', hdr.ctx), true);
  assert.ok(hdr.metrics.wshRunCalls.at(-1).includes('-Action shazam'), 'shazam must launch setup_extras.ps1 -Action shazam');
  assert.equal(vm.runInContext('FT_HEADER.runExtrasHelper("pano_install")', hdr.ctx), true);
  assert.ok(hdr.metrics.wshRunCalls.at(-1).includes('-Action pano_install'), 'pano_install must launch setup_extras.ps1 -Action pano_install');
  hdr.sandbox.on_script_unload();
});

function scanFixture(urls) {
    const env = createProSandbox({ deferAsyncCallbacks: true });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    env.sandbox.on_size(330, 520);
    const run = code => vm.runInContext(code, env.ctx);
    env.sandbox.fixtureStations = urls.map((url, i) => ({ name: 'Radio ' + i, url }));
    run('allStations = fixtureStations; applyFilter()');
    const { x, y } = run('scanBtnRect');
    function click() {
        env.sandbox.on_mouse_lbtn_down(x + 5, y + 5);
        env.sandbox.on_mouse_lbtn_up(x + 5, y + 5);
    }
    const reply = (i, source) => env.sandbox.on_http_request_done(
        env.metrics.httpAsyncCalls[i].taskId, true, JSON.stringify({ icestats: { source } }), 200);
    return { env, run, click, reply };
}

test('SCAN toggles STOP, preserves partial results and rejects late callbacks after restart', () => {
    const { env, run, click, reply } = scanFixture(Array.from({ length: 9 }, (_, i) => 'https://radio' + i + '.example/live'));
    click();
    env.runPaint();
    assert.ok(env.drawnTexts.includes('STOP'));
    assert.equal(env.metrics.httpAsyncCalls.length, 4);
    reply(0, { artist: 'Tool', title: 'Schism' });
    assert.equal(env.metrics.httpAsyncCalls.length, 5);
    click();
    assert.equal(run('scanActive'), false);
    assert.equal(run('liveNowPlaying.size'), 1);
    assert.equal(run('pendingScanHttp.size + scanRequests.size'), 0);
    assert.equal(env.metrics.activeTimeouts.size, 0);
    click();
    reply(1, { artist: 'Late', title: 'Ignored' });
    assert.equal(run('liveNowPlaying.size'), 1);
    assert.equal(run('getLiveTrackFor(allStations[0])'), 'Tool - Schism');
    assert.equal(env.metrics.httpAsyncCalls.length, 9);
    env.sandbox.on_script_unload();
    assert.equal(env.metrics.activeTimeouts.size, 0);
});

test('One Icecast request serves two mounts and refreshes an active song filter', () => {
    const { env, run, click, reply } = scanFixture(['https://radio.example/a', 'https://radio.example/b']);
    run('filterQuery = "schism"; applyFilter()');
    click();
    assert.equal(env.metrics.httpAsyncCalls.length, 1);
    reply(0, [
        { listenurl: 'https://radio.example/a', artist: 'Tool', title: 'Schism' },
        { listenurl: 'https://radio.example/b', artist: 'Rush', title: 'Limelight' },
    ]);
    assert.equal(run('liveNowPlaying.size'), 2);
    assert.equal(run('filteredStations.length'), 1);
    assert.equal(run('filteredStations[0].url'), 'https://radio.example/a');
    assert.equal(run('scanActive'), false);
    click();
    assert.equal(run('filteredStations.length'), 1);
    [...env.metrics.activeTimeouts.values()].find(t => t.ms === 10000).fn();
    assert.equal(run('scanActive'), false);
    assert.equal(run('pendingScanHttp.size'), 0);
});

test('Delayed playlist resolution runs asynchronously and ignores duplicate completions', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    let xhr, asyncMode;
    const original = env.sandbox.ActiveXObject;
    env.sandbox.ActiveXObject = function (id) {
        if (!id.includes('XMLHTTP')) return new original(id);
        xhr = { open(method, url, async) { asyncMode = async; }, send() {} };
        return xhr;
    };
    const added = [];
    vm.runInContext('FT_PRO', env.ctx).addDirectStation({ url: 'https://radio.example/a.pls' }, false, st => added.push(st));
    assert.equal(asyncMode, true);
    assert.equal(added.length, 0);
    Object.assign(xhr, { status: 200, readyState: 4, responseText: 'File1=https://radio.example/stream' });
    xhr.onreadystatechange();
    xhr.onreadystatechange();
    assert.equal(added.length, 1);
    assert.equal(added[0].url, 'https://radio.example/stream');
    assert.equal(env.metrics.activeTimeouts.size, 0);
});

test('Large directories preserve scan priority and skip offscreen rows', () => {
    const { run, env } = scanFixture([]);
    for (const size of [500, 2000, 10000]) {
        env.sandbox.size = size;
        run(`allStations = Array.from({length:size}, (_,i) => ({name:'Station '+i, url:'https://example.org/'+i}));
             allStations.push({ name:'FIP', url:'https://icecast.radiofrance.fr/fip-hifi.aac' });
             applyFilter();`);
        assert.equal(run('buildScanQueue(allStations).length'), 24);
        assert.equal(run('buildScanQueue(allStations)[0].station.name'), 'FIP');
        assert.equal(run('firstVisibleRow(displayRows[displayRows.length-1].y)'), run('displayRows.length-1'));
        assert.equal(run('firstVisibleRow(displayRows[0].y + displayRows[0].h)'), 1);
    }
});

test('Narrow scan header reports station progress rather than endpoint count', () => {
    const { env, run, click, reply } = scanFixture(['https://radio.example/a', 'https://radio.example/b', 'https://other.example/live']);
    click();
    reply(0, []);
    env.sandbox.on_size(145, 300);
    env.runPaint();
    assert.ok(env.drawnTexts.includes('2/3'));
    assert.ok(env.drawnTexts.includes('STOP'));
    assert.equal(run('groupBtnRect.w'), 0);
    env.sandbox.on_script_unload();
});

test('Station scrollbar drag and page clicks never play a station', () => {
    const { env, run } = scanFixture(Array.from({length: 50}, (_, i) => 'https://s.example/' + i));
    const p = env.sandbox;
    env.runPaint();
    const y = run('HEADER_H') + 3;
    p.on_mouse_lbtn_down(325, y);
    p.on_mouse_move(260, 519);
    p.on_mouse_lbtn_up(260, 519);
    assert.equal(run('scrollY'), run('totalListH - (wh - HEADER_H)'));
    env.runPaint();
    p.on_mouse_lbtn_down(325, y);
    p.on_mouse_lbtn_up(325, y);
    assert.equal(run('scrollY'), run('totalListH - 2 * (wh - HEADER_H)'));
    assert.equal(env.metrics.addLocationsAsyncCalls.length, 0);
    assert.equal(env.metrics.execDefaultActionCalls.length, 0);
});

test('Station logo assignment, propagation to a pinned preset and removal', () => {
    const file = 'C:\\Radio\\logo.png';
    const catJson = stubCatalogJson();
    const firstSt = JSON.parse(catJson).stations[0];
    const presetJson = JSON.stringify([{ name: firstSt.name, url: firstSt.url, m3u8: '', logo: firstSt.logo }]);
    const env = createProSandbox({
        inputBoxHandler: () => '"' + file + '"',
        fileTestOverride: p => (p === file || /stations_catalog\.json$/i.test(String(p))) ? true : undefined,
        readFileOverride: p => (/stations_catalog\.json$/i.test(String(p)) ? catJson : undefined),
    });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    const run = s => vm.runInContext(s, env.ctx);
    run('editStationLogo(allStations[0], false)');
    assert.equal(run('allStations[0].logo'), file);
    let bankCatalog = catJson;
    const bank = createProSandbox({
        fileTestOverride: p => (/stations_catalog\.json|quickpresets_pro\.json$/i.test(String(p)) ? true : undefined),
        readFileOverride: p => {
            if (/quickpresets_pro\.json$/i.test(String(p))) return presetJson;
            if (/stations_catalog\.json$/i.test(String(p))) return bankCatalog;
            return undefined;
        },
    });
    bank.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
    const sync = () => {
        const catalog = run('FT_PRO.CATALOG_PATH');
        bankCatalog = env.writtenFiles.get(catalog);
        bank.sandbox.on_notify_data('footuner_reload_stations', '1');
        return vm.runInContext('presets[0].logo', bank.ctx);
    };
    assert.equal(sync(), file);
    run('editStationLogo(allStations[0], true)');
    assert.equal(sync(), '');
});

test('Receiver preserves dial collisions and offers retry until playback starts', () => {
    const env = createProSandbox({ deferAsyncCallbacks: true });
    const p = env.sandbox;
    p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    const run = s => vm.runInContext(s, env.ctx);
    p.on_size(900, 200);
    env.runPaint();
    run(`FT_PRO.saveCatalog(Array.from({length:101}, (_,i) => ({name:'R'+i, url:'https://r.example/'+i})));
        refreshDialStations();
        dialHoverEntry = Array.from(dialGroups.values()).find(g => g.length > 1)[1];`);
    assert.equal(run('nearestDialStationAtX(dialScaleX + dialScaleW * dialHoverEntry.norm) === dialHoverEntry'), true);
    run('playStation(dialHoverEntry.station)');
    p.on_playback_starting();
    env.runPaint();
    assert.ok(env.drawnTexts.some(t => t.startsWith('Connecting')));
    run("receiveTuneStatus({state:'failed', id:'old'})");
    assert.equal(run('tune.state'), 'Connecting');
    run('autoReconnect = false; playStation(tune.station, true)');
    [...env.metrics.activeTimeouts.values()].find(t => t.ms === 15000).fn();
    env.runPaint();
    assert.ok(env.drawnTexts.includes('RETRY'));
    const before = run('tune.id');
    const {x,y} = run('retryRect');
    p.on_mouse_lbtn_down(x + 3, y + 3);
    p.on_mouse_lbtn_up(x + 3, y + 3);
    assert.notEqual(run('tune.id'), before);
    p.on_playback_new_track();
    assert.equal(run('tune'), null);
    p.on_script_unload();
});

test('Radio Browser overlay can be dragged in a short panel without choosing a station', () => {
    const { env, run } = scanFixture([]);
    const p = env.sandbox;
    p.on_size(330, 260);
    run(`_crbUiOpen(Array.from({length:30}, (_,i) => _crbUiItem('Item ' + i, 'close')), 'Radio Browser')`);
    env.runPaint();
    const {x,y,w} = run('_crbUi.levels[0]');
    assert.ok(run('_crbUiMax') < 16);
    p.on_mouse_lbtn_down(x + w - 5, y + run('_crbUiHead + _crbUiPad') + 2);
    p.on_mouse_move(x + w - 6, 249);
    p.on_mouse_lbtn_up(x + w - 6, 240);
    assert.equal(run('_crbUi.levels[0].scroll'), run('30 - _crbUiMax'));
    assert.equal(run('_crbUi.open'), true);
    run('_crbUiClose()');
});

test('Only the latest station request can play, including cross-panel selections and Stop', () => {
    const {env,run} = scanFixture(['https://x.example/a','https://x.example/b']);
    const p = env.sandbox;
    let id = 0;
    p.fb.AddLocationsAsync = () => ++id;
    const finish = i => {
        const handles = [{ Path: 'item' + i }];
        handles.Count = 1;
        p.on_locations_added(i, handles);
    };
    run('playStation(allStations[0]); playStation(allStations[1])');
    finish(2); finish(1);
    assert.equal(env.metrics.execDefaultActionCalls.length, 1);
    const call = env.metrics.execDefaultActionCalls[0];
    assert.equal(env.playlists[call.plIdx].items[call.itemIdx].Path, 'item2');
    run('playStation(allStations[0])');
    p.on_notify_data('footuner_play_intent', '1');
    finish(3);
    run('playStation(allStations[1])');
    p.on_playback_stop(0);
    finish(4);
    assert.equal(env.metrics.execDefaultActionCalls.length, 1);
});

test('Quick scans rotate with no gaps, full scans cover all eligible stations and keys navigate', () => {
    const {env,run,reply} = scanFixture(Array.from({length:51}, (_,i) => 'https://s' + i + '.example/live'));
    const p = env.sandbox;
    let next = 0;
    function drain() {
        while (run('scanActive')) {
            assert.ok(env.metrics.httpAsyncCalls.length - next <= 4);
            reply(next++, []);
        }
    }
    for (const size of [24,24,3]) { assert.equal(run('scanLiveDial()'),size); drain(); }
    assert.equal(new Set(env.metrics.httpAsyncCalls.map(r => r.url)).size, 51);
    assert.equal(run('scanLiveDial(true)'),51);
    drain();
    p.on_key_down(116);
    assert.equal(run('scanActive'),true);
    p.on_key_down(27);
    assert.equal(run('scanActive'),false);
    p.on_key_down(35);
    assert.equal(run('keyRow'),run('displayRows.length - 1'));
    p.on_key_down(36);
    p.on_key_down(13);
    assert.equal(env.metrics.addLocationsAsyncCalls.length,1);
});

test('Abortable scan requests are stopped and late completion is harmless', () => {
    const {env,run} = scanFixture(['https://x.example/live']);
    let aborted = 0, request;
    env.sandbox.ActiveXObject = function () {
        request = { open() {}, send() {}, abort() { aborted++; } };
        return request;
    };
    run('scanLiveDial(); stopScan(false)');
    assert.equal(aborted, 1);
    request.readyState = 4;
    request.onreadystatechange();
    assert.equal(run('scanRequests.size + pendingScanHttp.size + liveNowPlaying.size'),0);
});

test('Recent metadata cache is bounded, expires and stores no raw station addresses', () => {
    const {env, run} = scanFixture(['https://private.example/secret']);
    let raw;
    env.sandbox.window.SetProperty = (key, value) => { raw = value; };
    env.sandbox.window.GetProperty = () => raw;
    run(`for (let i=0;i<1000;i++) rememberLive('url'+i, 'a - b', Date.now());
        rememberLive(liveKeyFor(allStations[0].url),'Tool - Schism',Date.now());
        saveRecentTracks()`);
    assert.equal(run('liveSeen.size'),512);
    assert.equal(JSON.parse(raw).length,128);
    assert.ok(!raw.includes('private.example'));
    run('liveNowPlaying.clear(); liveSeen.clear(); restoreRecentTracks()');
    assert.equal(run('getLiveTrackFor(allStations[0])'),'Tool - Schism');
    run('liveSeen.set(liveKeyFor(allStations[0].url),Date.now()-121000)');
    assert.equal(run('getLiveTrackFor(allStations[0])'),'');
});

test('Website icons load lazily and never replace a manual logo', () => {
    const env = createProSandbox();
    const p = env.sandbox;
    p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    const run = code => vm.runInContext(code,env.ctx);
    let job;
    p.utils.DownloadFileAsync = (url,path) => { job = {url,path}; };
    run("allStations[0].homepage='https://radio.example/about'; allStations[0].logo=''; FT_PRO.saveCatalog(allStations); fetchStationLogo(allStations[0],false)");
    assert.equal(job,undefined,'Icon fetching on playback is off by default');
    assert.equal(run("window.GetProperty('ft_fetch_icons', false)"),false);
    run('autoLogos = true; fetchStationLogo(allStations[0],false)');
    assert.equal(job.url,'https://radio.example/favicon.ico');
    env.writtenFiles.set(job.path,'image');
    p.on_download_file_done(job.path,true);
    assert.equal(run('allStations[0].logo'),job.path);
    run("allStations[0].logo='manual.png'; FT_PRO.saveCatalog(allStations)");
    job = null;
    run('fetchStationLogo(allStations[0],false)');
    assert.equal(job,null);
    assert.equal(run("FT_PRO.artworkSource('https://icons.example/image?token=secret')"),'');
    assert.equal(run("FT_PRO.artworkSource('http://localhost/image')"),'');
});

test('EOF recovery respects a user stop, new intent and a three-attempt budget', () => {
    const env = createProSandbox({isPlaying:false,nowPlaying:null});
    const p = env.sandbox;
    p.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    const run = code => vm.runInContext(code, env.ctx);
    const start = () => {
        run("liveRadioTrack=true; curStation={name:'Test',url:'https://radio.example/live'}; connectedAt=Date.now()");
        p.on_playback_stop(1);
    };
    start();
    assert.ok(run('reconnectTimer !== null'));
    p.on_playback_stop(0);
    assert.equal(run('reconnectTimer'),null);
    start();
    p.on_notify_data('footuner_play_intent','1');
    assert.equal(run('reconnectTimer'),null);
    run('reconnectAttempts=0');
    for(const ms of [2000,4000,8000]) {
        start();
        const timer = env.metrics.activeTimeouts.get(run('reconnectTimer'));
        assert.equal(timer.ms,ms);
        run('cancelReconnect()');
    }
    start();
    assert.equal(run('reconnectTimer'),null);
    p.on_script_unload();
});

test('Scan soak: repeated refresh and cancellation release requests and timers', () => {
    const {env, run} = scanFixture(Array.from({length:482}, (_,i) => 'https://radio' + i + '.example/live'));
    const p = env.sandbox, metrics = env.metrics;
    const rounds = Math.max(100, Math.min(10000, Number(process.env.FOOTUNER_SOAK) || 100));
    const sample = new vm.Script('scanLiveDial()');
    const cancel = new vm.Script('stopScan(false)');
    const payload = JSON.stringify({icestats:{source:{artist:'Radiohead',title:'Nude'}}});
    const heap = [];
    for (let i=0; i<rounds; i++) {
        sample.runInContext(env.ctx);
        if (i % 2) cancel.runInContext(env.ctx);
        for (const req of metrics.httpAsyncCalls) p.on_http_request_done(req.taskId,true,payload,200);
        metrics.httpAsyncCalls.length = metrics.notifyCalls.length = 0;
        if (i % 100 === 99 || i === rounds - 1) {
            assert.equal(run('scanRequests.size + pendingScanHttp.size + scanPending'),0);
            assert.ok(run('liveNowPlaying.size <= 482'));
            assert.equal(metrics.activeTimeouts.size,0);
            if (global.gc && process.env.FOOTUNER_SOAK) {
                global.gc();
                heap.push(Math.round(process.memoryUsage().heapUsed / 1024));
            }
        }
    }
    if (heap.length) console.log('Post-GC Node heap in KiB at 100-cycle intervals',heap.join(', '));
    p.on_script_unload();
});

test('Light mode bounds concurrency and quality ranking never changes the original list', () => {
    const {env,run} = scanFixture(Array.from({length:50}, (_,i) => 'https://s' + i + '.example/live'));
    assert.equal(run('lightScan=true; scanLiveDial()'),12);
    assert.equal(env.metrics.httpAsyncCalls.length,2);
    run('stopScan(false)');
    const list = [{codec:'MP3',bitrate:96},{codec:'AAC',bitrate:256},{codec:'FLAC'}];
    env.sandbox.radioList = list;
    assert.equal(run("qualityFirst=true; radioResults(radioList).map(s=>s.codec).join(',')"),'FLAC,AAC,MP3');
    assert.equal(list[0].codec,'MP3');
});

test('Slow playlist resolution can save the station but cannot steal newer playback', () => {
    const {env,run} = scanFixture(['https://fast.example/live']);
    const p = env.sandbox;
    run("FT_PRO.addDirectStation({url:'https://slow.example/list.pls'},true); playStation(allStations[0])");
    const req = env.metrics.httpAsyncCalls.find(r => r.url === 'https://slow.example/list.pls');
    assert.ok(req, 'uses native HTTPRequestAsync for playlist resolution');
    p.on_http_request_done(req.taskId, true, 'File1=https://slow.example/stream', 200);
    assert.equal(env.metrics.addLocationsAsyncCalls.length,1);
    assert.equal(env.metrics.addLocationsAsyncCalls[0].paths[0],'https://fast.example/live');
});

test('A failed automatic retry schedules the next backoff step and the budget ends after three', () => {
    const env = createProSandbox({isPlaying:false,nowPlaying:null});
    const p = env.sandbox;
    p.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    const run = code => vm.runInContext(code, env.ctx);
    run("liveRadioTrack=true; curStation={name:'Test',url:'https://radio.example/live'}; connectedAt=Date.now()-120000");
    const delays = [];
    for (let i = 0; i < 4; i++) {
        p.on_playback_stop(1);
        if (run('reconnectTimer') === null) break;
        const timer = env.metrics.activeTimeouts.get(run('reconnectTimer'));
        delays.push(timer.ms);
        timer.fn();                       // retry fires: playStation sets the connecting status
        assert.ok(run('tune'), 'a retry shows the connecting status');
    }
    assert.deepEqual(delays, [2000, 4000, 8000], 'each failed retry schedules the next step, then stops');
    p.on_playback_new_track();
    assert.equal(run('reconnecting'), false);
    p.on_script_unload();
});

test('TuneIn, Live365 and Icecast adds use the async addDirectStation callback', () => {
    for (const f of ['tunein', 'live365', 'icecast']) {
        const src = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js', f + '.js'), 'utf8');
        assert.ok(!/=\s*FT_PRO\.addDirectStation\(/.test(src), f + '.js must not use a synchronous return value');
        assert.ok(/FT_PRO\.addDirectStation\([\s\S]*?,\s*(?:true|i === 0),\s*added\s*=>/.test(src), f + '.js must pass a completion callback');
    }
});


test('Radio playlist hints verify paths after edits and avoid repeat disk probes', () => {
    const {env,run} = scanFixture(['https://stream.example/4999']);
    let reads = 0, probes = 0;
    const items = Array.from({length:5000}, (_,i) => ({
        get Path() { reads++; return 'https://stream.example/' + i; }
    }));
    env.playlists.push({name:'Internet Radio', items});
    env.sandbox.utils.FileTest = () => { probes++; return true; };
    run("allStations[0].m3u8='local.m3u8'; playStation(allStations[0], true)");
    assert.equal(reads,5000);
    reads = 0;
    run('for (let i=0;i<100;i++) playStation(allStations[0], true)');
    assert.equal(reads,100);
    assert.equal(probes,0);
    items.reverse();
    run('playStation(allStations[0], true)');
    assert.equal(env.metrics.execDefaultActionCalls.at(-1).itemIdx,0);
    items.shift();
    run('playStation(allStations[0], true)');
    assert.equal(env.metrics.addLocationsAsyncCalls.length,1);
    assert.equal(probes,1);
});

test('Native adds coalesce while pending, ignore reentrant stale callbacks and expire', () => {
    const {env,run} = scanFixture(['https://a.example/live','https://b.example/live']);
    const p = env.sandbox, m = env.metrics;
    let now = 1000, id = 0;
    p.Date = {now:()=>now};
    const stale = [{Path:'https://stale.example/live'}];
    stale.Count = 1;
    p.fb.AddLocationsAsync = () => {
        if (id) p.on_locations_added(id,stale);
        return ++id;
    };
    run('playStation(allStations[0])');
    now += 500;
    run('playStation(allStations[0])');
    assert.equal(id,1);
    run('playStation(allStations[0],true)');
    assert.equal(id,2);
    run('for(let i=0;i<2000;i++) playStation(allStations[i%2],true)');
    assert.equal(m.activeTimeouts.size,1);
    assert.equal(m.execDefaultActionCalls.length,0);
    const expiry = [...m.activeTimeouts.values()][0];
    assert.equal(expiry.ms,30000);
    expiry.fn();
    p.on_locations_added(id,stale);
    assert.equal(m.activeTimeouts.size,0);
    assert.equal(m.execDefaultActionCalls.length,0);
    now += 31000;
    run('playStation(allStations[1])');
    p.on_playback_stop(0);
    assert.equal(m.activeTimeouts.size,0);
});

test('Large station logos keep fitted pixels, not 128 full-size source bitmaps', () => {
    const {env,run} = scanFixture([]);
    let loads = 0;
    env.sandbox.utils.FileTest = () => true;
    env.sandbox.gdi.Image = () => {
        loads++;
        return {Width:2048,Height:2048,Resize:(w,h)=>({Width:w,Height:h})};
    };
    run("for(let i=0;i<1000;i++) FT_PRO.getCachedLogo(logoCache,'img'+i,48,48)");
    assert.equal(run('logoCache.size'),128);
    assert.equal(run('Array.from(logoCache.values()).filter(r=>r.raw).length'),0);
    assert.equal(run("FT_PRO.getCachedLogo(logoCache,'img999',48,48).bmp.Width"),48);
    assert.equal(loads,1000);
    assert.equal(run("FT_PRO.getCachedLogo(logoCache,'img999',96,96).bmp.Width"),96);
    assert.equal(loads,1001);
});

test('Failed probes refresh progress without rebuilding station rows or retaining callbacks', () => {
    // Measure in an isolated Node process so the rest of the suite and its
    // mock call histories do not affect the heap samples. Never recurse.
    if (!global.gc && !process.env.FT_PROBE_CHILD) {
        const env = {...process.env, FT_PROBE_CHILD:'1'};
        delete env.NODE_TEST_CONTEXT;
        const output = execFileSync(process.execPath, [
            '--expose-gc', '--test', '--test-reporter=tap',
            '--test-name-pattern=^Failed probes refresh', fileURLToPath(import.meta.url)
        ], {env, encoding:'utf8', timeout:60000});
        const sample = output.split('\n').find(line=>line.includes('Scan heap KiB'));
        assert.ok(sample, 'expected post-GC heap samples from the scan soak');
        console.log(sample);
        return;
    }
    const heap = [];
    const {env,run} = scanFixture(Array.from({length:24},(_,i)=>'https://s'+i+'.example/live'));
    const p = env.sandbox, m = env.metrics;
    const requests = [];
    p.ActiveXObject = function () {
        const req = {open(){},send(){},abort(){}};
        requests.push(req);
        return req;
    };
    run('let layouts=0; const originalFilter=applyFilter; applyFilter=()=>{layouts++; originalFilter()}');
    const scan = new vm.Script('scanLiveDial()'), stop = new vm.Script('stopScan(false)');
    for (let i=0;i<2000;i++) {
        scan.runInContext(env.ctx);
        if (i%2) stop.runInContext(env.ctx);
        for (const req of requests) {
            const handler = req.onreadystatechange;
            Object.assign(req,{readyState:4,status:503,responseText:''});
            handler();
            if (!(i%2)) assert.notEqual(req.onreadystatechange,handler);
            const tick = [...m.activeTimeouts].find(([,v])=>v.ms===100);
            if (tick) {
                m.activeTimeouts.delete(tick[0]);
                tick[1].fn();
            }
        }
        assert.equal(m.activeTimeouts.size,0);
        requests.length = m.notifyCalls.length = m.repaintRectCalls.length = 0;
        if ((i+1)%200===0) {
            global.gc();
            heap.push(Math.round(process.memoryUsage().heapUsed/1024));
        }
    }
    console.log('Scan heap KiB after GC every 200 cycles', heap.join(', '));
    assert.equal(run('layouts'),4000);
    assert.equal(run('scanRequests.size + pendingScanHttp.size + scanPending'),0);
});

test('Console burst layout matches a full rebuild after folds, filters, trim and resize', () => {
    const env = createProSandbox({width:600,height:400});
    env.sandbox.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_console.js'));
    const run = code=>vm.runInContext(code,env.ctx);
    env.sandbox.on_size(600,400);
    run("clearLog(); for(let i=0;i<900;i++) clog('info','test','line '+i)");
    env.runPaint();
    run("const oldWrap=wrapCols; let wraps=0; wrapCols=(...args)=>{wraps++; return oldWrap(...args)}; clog('warn','test','lost')");
    env.runPaint();
    assert.equal(run('wraps'),2);
    const verify = () => {
        env.runPaint();
        assert.equal(run('(()=>{const before=JSON.stringify(rows); rowsDirty=true; rebuildRows(); return before===JSON.stringify(rows)})()'),true);
    };
    run("clog('warn','test','lost')");
    verify();
    run("levelFilter='error'; clog('info','test','hidden')");
    verify();
    run("for(let i=0;i<5000;i++) clog('error','test','failure '+i); clog('error','test','x'.repeat(100000))");
    verify();
    assert.ok(run('entries.length<=1000 && entries[entries.length-1].msg.length<=2049'));
    env.sandbox.on_size(320,400);
    verify();
});

test('Bundled tools do not trigger the legacy processing UI by default', async () => {
    const env = createProSandbox({
        inputBoxHandler: () => 'https://url.example/radio',
        fileTestOverride: p => /(?:ffprobe|jq)\.exe$/i.test(String(p)) ? true : undefined,
        httpHandler: url => ({status:200, responseText: url.endsWith('/pick') ?
            JSON.stringify({body:[{playlist_type:'pls',url:'https://radio.example/playlist'}]}) :
            '[playlist]\nFile1=https://radio.example/main?channel=2\nFile2=https://radio.example/main?channel=2\nFile3=https://radio.example/other'})
    });
    const p = env.sandbox, m = env.metrics;
    p.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    p.on_size(1480,54);
    env.runPaint();
    const btn = p.FT_HEADER.getLayoutDebug().hitZones.find(z=>z.id==='dir_url');
    p.on_mouse_lbtn_down(btn.x+5,btn.y+5);
    p.on_mouse_lbtn_up(btn.x+5,btn.y+5);
    p.ensureDirModulesLoaded();
    p.crb2mtag({name:'CRB',url:'https://crb.example/live'});
    p.live3652mtag({name:'Live',url:'https://live.example/live'});
    p.ic2mtag({name:'Ice',url:'https://ice.example/live'});
    p.process_tune('https://radio.example/pick','Tune','','s123','station');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(m.addLocationsAsyncCalls.length,5);
    assert.equal(m.wshRunCalls.length,0);
    const urls = vm.runInContext('FT_PRO.loadCatalog(false).map(s=>s.url)',env.ctx);
    assert.equal(urls.filter(url=>url==='https://radio.example/main?channel=2').length,1);
    assert.ok(urls.includes('https://radio.example/other'));
    for (const file of ['crb','live365','icecast','tunein']) {
        const src = fs.readFileSync(path.join(ROOT,'profile/themes/footuner/js',file+'.js'),'utf8');
        assert.doesNotMatch(src,/taskkill\.exe|WshShell\.Run\(cmd,\s*0,\s*true\)/i);
    }
});

test('A delayed TuneIn response cannot steal a newer selection', () => {
    // 1) Native utils.HTTPRequestAsync path (JSplitter primary path)
    const env = createProSandbox({ deferAsyncCallbacks: true }), p = env.sandbox;
    p.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    p.ensureDirModulesLoaded();
    p.process_tune('https://tune.example/pick','Slow','','s123','station');
    assert.equal(env.metrics.httpAsyncCalls.length, 1);
    const req = env.metrics.httpAsyncCalls[0];
    p.on_notify_data('footuner_play_intent','1');
    p.on_http_request_done(req.taskId, true, '{"body":[{"url":"https://slow.example/live","is_direct":true}]}', 200);
    assert.equal(env.metrics.addLocationsAsyncCalls.length, 0);

    // 2) ServerXMLHTTP fallback path when utils.HTTPRequestAsync is absent
    const fb = createProSandbox(), fp = fb.sandbox;
    delete fp.utils.HTTPRequestAsync;
    fp.include(path.join(ROOT,'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    fp.ensureDirModulesLoaded();
    let xhr, aborted = 0;
    fp.ActiveXObject = function() {
        xhr = {open(){},send(){},abort(){aborted++}};
        return xhr;
    };
    fp.process_tune('https://tune.example/pick','Slow','','s123','station');
    const late = xhr.onreadystatechange;
    fp.on_notify_data('footuner_play_intent','1');
    assert.equal(aborted,1);
    Object.assign(xhr,{readyState:4,status:200,responseText:'{"body":[{"url":"https://slow.example/live","is_direct":true}]}'});
    late();
    assert.equal(fb.metrics.addLocationsAsyncCalls.length,0);
});

test('Header shows BUFFERING during stream startup and clears on sound or stop', () => {
    const env = createProSandbox({ width: 1480, height: 54 });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    env.sandbox.on_size(1480, 54);
    env.sandbox.on_playback_starting(0, false);
    env.drawnTexts.length = 0;
    env.runPaint();
    assert.ok(env.drawnTexts.some((t) => t.includes('BUFFERING')), `Expected BUFFERING badge, got: ${JSON.stringify(env.drawnTexts)}`);
    const badge = (word) => { env.drawnTexts.length = 0; env.runPaint(); return env.drawnTexts.some((t) => t.includes(word)); };
    // foobar2000 announces the track before the stream is connected
    env.sandbox.on_playback_new_track({});
    assert.equal(badge('ON AIR'), false, 'not on air before there is sound');
    env.sandbox.on_playback_time(1);
    env.sandbox.FT_HEADER.repaintAll();
    assert.ok(badge('BUFFERING'));
    env.sandbox.on_playback_time(2);
    assert.ok(badge('ON AIR'), 'on air, and redrawn, once there is sound');
    env.sandbox.on_playback_starting(0, false);
    env.sandbox.on_playback_stop(0);
    env.drawnTexts.length = 0;
    env.runPaint();
    assert.equal(env.drawnTexts.some((t) => t.includes('BUFFERING')), false, 'BUFFERING must clear on manual stop');
});

test('v3.2.0: STOP during scan preserves existing saved song labels and console uses ASCII \\u2026', () => {
    const { env, run } = scanFixture(['https://ice.example/live']);
    const p = env.sandbox;
    let cb = null;
    p.utils.HTTPRequestAsync = () => { return 55; };
    run("rememberLive(liveKeyFor('https://ice.example/live'), 'Keep Me - Artist', Date.now());");
    assert.equal(run("getLiveTrackFor(allStations[0])"), 'Keep Me - Artist');
    run('scanLiveDial()');
    assert.equal(run("getLiveTrackFor(allStations[0])"), 'Keep Me - Artist', 'Starting scan must NOT wipe existing label');
    run('stopScan(false)');
    assert.equal(run("getLiveTrackFor(allStations[0])"), 'Keep Me - Artist', 'STOP mid-scan must preserve existing label');
    const conSrc = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_console.js'), 'utf8');
    assert.equal(conSrc.includes('…'), false, 'footuner_pro_console.js must use \\u2026 escape instead of raw UTF-8 ellipsis');
});

test('Icecast uses native async yp.xml parsing, filters empty URLs, times out cleanly, and always opens feedback menu', () => {
    const shownMenus = [];
    const env = createProSandbox({
        width: 1480, height: 54, deferAsyncCallbacks: true,
        fileTestOverride: (p) => (/(?:xidel\.exe|ypxml2json\.bat)$/i.test(String(p)) ? true : (String(p).endsWith('ic_stations.json') ? false : undefined)),
    });
    const origCreateMenu = env.sandbox.window.CreatePopupMenu;
    env.sandbox.window.CreatePopupMenu = () => {
        const items = [];
        return {
            AppendMenuItem(flags, id, text) { items.push({ flags, id, text }); },
            AppendMenuSeparator() { items.push({ sep: true }); },
            AppendTo() {},
            CheckMenuItem() {},
            CheckMenuRadioItem() {},
            TrackPopupMenu() { shownMenus.push(items); return 0; },
        };
    };
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    env.sandbox.on_size(1480, 54);

    // 1) Missing ic_stations.json opens a visible status/retry menu and starts native HTTPRequestAsync (no duplicate)
    env.sandbox.icecast_main_menu();
    env.sandbox.icecast_main_menu();
    assert.ok(shownMenus.length >= 1, 'Missing ic_stations.json must still open a status/retry menu instead of silent no-op');
    assert.ok(shownMenus[0].some((it) => /download|retry/i.test(String(it.text || ''))), 'Fallback menu must explain status or offer retry');
    const ypReqs = env.metrics.httpAsyncCalls.filter((r) => String(r.url).includes('dir.xiph.org/yp.xml'));
    assert.equal(ypReqs.length, 1, 'Must use native HTTPRequestAsync once without duplicate yp.xml requests');

    // 2) Timeout clears downloading flag and records an error so user can retry
    const timeoutEntry = [...env.metrics.activeTimeouts.values()].find((t) => t.ms === 30000);
    assert.ok(timeoutEntry, 'Must register a 30s timeout for yp.xml download');
    timeoutEntry.fn();
    assert.equal(vm.runInContext('_icecastDownloading', env.ctx), false, 'Timeout must reset _icecastDownloading');
    assert.ok(/timed out/i.test(String(vm.runInContext('_icecastLastError', env.ctx))), 'Timeout must record human-readable error');

    // 3) Retry succeeds with yp.xml -> always uses pure-JS parser (never xidel/WshShell.Run) and drops empty-URL entries
    env.metrics.wshRunCalls.length = 0;
    env.sandbox.icecast_yp_get();
    const retryReq = env.metrics.httpAsyncCalls.filter((r) => String(r.url).includes('dir.xiph.org/yp.xml')).pop();
    const sampleXml = '<directory>'
        + '<entry><server_name>Broken</server_name><listen_url></listen_url><bitrate>96</bitrate><genre>Pop</genre></entry>'
        + '<entry><server_name>Good Radio &amp; Jazz</server_name><listen_url>https://good.example/live.mp3</listen_url><server_type>audio/mpeg</server_type><bitrate>128</bitrate><genre>Jazz</genre></entry>'
        + '</directory>';
    env.sandbox.on_http_request_done(retryReq.taskId, true, sampleXml, 200);
    assert.equal(env.metrics.wshRunCalls.length, 0, 'Must never spawn xidel.exe / ypxml2json.bat when pure-JS parser handles yp.xml');
    const savedKey = [...env.writtenFiles.keys()].find((k) => String(k).endsWith('ic_stations.json'));
    assert.ok(savedKey, 'Must write parsed ic_stations.json');
    const parsed = JSON.parse(env.writtenFiles.get(savedKey));
    assert.equal(parsed[0].length, 1, 'Pure-JS parser must drop empty listen_url entries');
    assert.equal(parsed[0][0].name, 'Good Radio & Jazz');

    // 4) Reading a legacy xidel cache with empty URLs filters them out of Total Stations and search results
    const legacyEnv = createProSandbox({
        width: 1480, height: 54,
        fileTestOverride: (p) => (String(p).endsWith('ic_stations.json') ? true : undefined),
        readFileOverride: (p) => (String(p).endsWith('ic_stations.json')
            ? JSON.stringify([[
                { name: 'Empty 1', url: '', type: 'audio/aac', bitrate: '96', genre: 'Rock' },
                { name: 'Playable FM', url: 'https://play.example/stream', type: 'audio/mpeg', bitrate: '192', genre: 'Rock' },
            ]])
            : undefined),
    });
    const legacyMenus = [];
    legacyEnv.sandbox.window.CreatePopupMenu = () => {
        const items = [];
        return {
            AppendMenuItem(flags, id, text) { items.push({ flags, id, text }); },
            AppendMenuSeparator() { items.push({ sep: true }); },
            AppendTo() {},
            CheckMenuItem() {},
            CheckMenuRadioItem() {},
            TrackPopupMenu() { legacyMenus.push(items); return 0; },
        };
    };
    legacyEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    legacyEnv.sandbox.on_size(1480, 54);
    legacyEnv.sandbox.icecast_main_menu();
    assert.ok(legacyMenus[0].some((it) => String(it.text || '').includes('Total Stations: 1')), `Expected Total Stations: 1, got: ${JSON.stringify(legacyMenus[0])}`);
    legacyEnv.sandbox.ic_process_menu('Rock', 'Rock', 'g');
    assert.equal(vm.runInContext('ic_stations_results.length', legacyEnv.ctx), 1, 'Search results must exclude empty-URL entries');
    assert.equal(vm.runInContext('ic_stations_results[0].url', legacyEnv.ctx), 'https://play.example/stream');
    assert.ok(origCreateMenu);
    // Second open / search must hit in-memory cache (zero extra ReadTextFile calls on unchanged file)
    let icReads = 0;
    const origRead = legacyEnv.sandbox.utils.ReadTextFile;
    legacyEnv.sandbox.utils.ReadTextFile = (p) => { if (String(p).endsWith('ic_stations.json')) icReads++; return origRead(p); };
    legacyEnv.sandbox.icecast_main_menu();
    legacyEnv.sandbox.ic_process_menu('Rock', 'Rock', 'g');
    assert.equal(icReads, 0, `Cached Icecast directory must not re-read disk (read ${icReads} times)`);
});

test('Bulk + Stream paste accepts 200+ comma/space/newline URLs in one atomic save and keeps FT_PROMPT fast', () => {
    const urls200 = Array.from({ length: 200 }, (_, i) => 'https://radio' + i + '.example.org/live.mp3');
    const mixed = [
        '"' + urls200[0] + '", ' + urls200[1] + '; ' + urls200[2],
        'not-a-url',
        urls200[0] + '/', // duplicate normalized URL
        ...urls200.slice(3),
    ].join('\n');

    const env = createProSandbox({
        width: 1480, height: 54,
        readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? JSON.stringify({ version: 2, stations: [{ id: 'existing', name: 'Existing', url: urls200[199], genre: 'Jazz', online: true }] }) : undefined),
    });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pro = vm.runInContext('FT_PRO', env.ctx);

    const parsed = pro.parseStreamUrlList(mixed);
    assert.equal(parsed.urls.length, 200, 'Must extract all 200 unique valid URLs across comma, semicolon, space, and newline separators');
    assert.equal(parsed.invalid, 1, 'Must count invalid tokens');
    assert.equal(parsed.duplicates, 1, 'Must count duplicate URLs in pasted batch');

    let catalogWrites = 0;
    const origWrite = env.sandbox.utils.WriteTextFile;
    env.sandbox.utils.WriteTextFile = (p, txt, bom) => {
        if (/stations_catalog\.json\.tmp$/i.test(String(p))) catalogWrites++;
        return origWrite(p, txt, bom);
    };
    const res = pro.addDirectStationsBulk(parsed.urls);
    assert.equal(res.added, 199, 'Must add 199 new stations and skip the 1 already in catalog');
    assert.equal(res.skippedExisting, 1);
    assert.equal(catalogWrites, 1, 'Bulk add must save stations_catalog.json exactly once');
    assert.equal(env.metrics.notifyCalls.filter((n) => n.name === 'footuner_reload_stations').length, 1, 'Must broadcast exactly one reload notify');
    assert.equal(env.metrics.addLocationsAsyncCalls.length, 0, 'Bulk add must NOT start 200 simultaneous playbacks');

    // Header + Stream with bulk clipboard text passes multi-line URLs separated by spaces and adds in one batch
    let hdrCatWrites = 0;
    const hdr = createProSandbox({
        width: 1480, height: 54,
        inputBoxHandler: () => urls200.slice(0, 5).join('\r\n'),
        readFileOverride: (p) => (/stations_catalog\.json$/i.test(String(p)) ? JSON.stringify({ version: 2, stations: [] }) : undefined),
    });
    const origHdrWrite = hdr.sandbox.utils.WriteTextFile;
    hdr.sandbox.utils.WriteTextFile = (p, txt, bom) => {
        if (/stations_catalog\.json\.tmp$/i.test(String(p))) hdrCatWrites++;
        return origHdrWrite(p, txt, bom);
    };
    hdr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    hdr.sandbox.on_size(1480, 54);
    const urlBtn = hdr.sandbox.FT_HEADER.getLayoutDebug().hitZones.find((z) => z.id === 'dir_url');
    hdr.sandbox.on_mouse_lbtn_down(urlBtn.x + 5, urlBtn.y + 5);
    hdr.sandbox.on_mouse_lbtn_up(urlBtn.x + 5, urlBtn.y + 5);
    assert.equal(hdrCatWrites, 1, 'Header + Stream bulk paste must write catalog once');
    assert.equal(hdr.metrics.addLocationsAsyncCalls.length, 0, 'Header + Stream bulk paste must not auto-play every pasted station');
    hdr.drawnTexts.length = 0;
    hdr.runPaint();
    assert.ok(hdr.drawnTexts.some((t) => /Added 5 stations/i.test(t)), `Expected bulk summary badge, got: ${hdr.drawnTexts.join(' | ')}`);

    // FT_PROMPT paint caps CalcTextWidth work for huge 200-URL pastes and keeps newline separators
    let calcCalls = 0, ctrlHeld = false;
    const promptEnv = createProSandbox({ width: 500, height: 240 });
    promptEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    promptEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_menu.js'));
    promptEnv.sandbox.utils.GetClipboardText = () => urls200.join('\n');
    promptEnv.sandbox.utils.IsKeyPressed = (k) => (k === 0x11 ? ctrlHeld : false);
    vm.runInContext('FT_PROMPT.install("stations", true); FT_PROMPT.ask({ title: "T", label: "L", multi: true, pattern: "https?://", error: "bad" }, (v) => { globalThis._got = v; })', promptEnv.ctx);
    ctrlHeld = true;
    promptEnv.sandbox.on_key_down(86); // Ctrl+V paste
    ctrlHeld = false;
    const fakeGr = {
        SetSmoothingMode() {}, FillRoundRect() {}, DrawRoundRect() {}, FillSolidRect() {}, GdiDrawText() {},
        CalcTextWidth(s) { calcCalls++; return String(s).length * 7; },
    };
    promptEnv.sandbox.on_paint(fakeGr);
    assert.ok(calcCalls < 200, `FT_PROMPT paint must slice long text before CalcTextWidth loop (called ${calcCalls} times)`);
    promptEnv.sandbox.on_key_down(13); // Enter
    const submitted = vm.runInContext('globalThis._got', promptEnv.ctx);
    assert.ok(submitted && submitted.includes(urls200[0] + ' ' + urls200[1]), 'multi: true must preserve space separator between pasted lines');
});

test('v3.3.0 backend perf: CRB async dedup/timeout, CRB menu cache, overlayEnabled cache, XHR timeout, per-run Shazam output & poll cleanup', () => {
    // 1) CRB search uses native HTTPRequestAsync, drops stale responses, and handles timeout
    const crbEnv = createProSandbox({ width: 1480, height: 54, deferAsyncCallbacks: true });
    crbEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    crbEnv.sandbox.ensureDirModulesLoaded();
    crbEnv.sandbox.crb_process_menu('https://de1.api.radio-browser.info/json/stations/search?name=first', 'First');
    crbEnv.sandbox.crb_process_menu('https://de1.api.radio-browser.info/json/stations/search?name=second', 'Second');
    const crbReqs = crbEnv.metrics.httpAsyncCalls.filter((r) => String(r.url).includes('radio-browser.info/json/stations/search'));
    assert.equal(crbReqs.length, 2, 'CRB searches must use native HTTPRequestAsync per request (no shared global xmlhttp)');
    crbEnv.sandbox.on_http_request_done(crbReqs[0].taskId, true, JSON.stringify([{ name: 'Stale', url: 'https://stale.example/a' }]), 200);
    const uiStationsAfterStale = crbEnv.metrics.notifyCalls.filter((n) => n.name === 'footuner_crb_ui_stations');
    assert.equal(uiStationsAfterStale.length, 0, 'Late earlier CRB search response must be ignored');
    crbEnv.sandbox.on_http_request_done(crbReqs[1].taskId, true, JSON.stringify([{ name: 'Fresh', url: 'https://fresh.example/b' }]), 200);
    const uiStationsAfterFresh = crbEnv.metrics.notifyCalls.filter((n) => n.name === 'footuner_crb_ui_stations');
    assert.equal(uiStationsAfterFresh.length, 1, 'Latest CRB search response must update UI');
    assert.ok(uiStationsAfterFresh[0].info.includes('Fresh'));

    // 2) CRB menu caches JSON reads instead of re-reading unchanged files on every open
    let crbReads = 0;
    const stEnv = createProSandbox({
        width: 340, height: 600,
        readFileOverride: (p) => {
            if (/crb_countries\.json$/i.test(String(p))) { crbReads++; return JSON.stringify([{ name: 'France' }]); }
            if (/crb_tags\.json$/i.test(String(p))) { crbReads++; return JSON.stringify([{ name: 'jazz', stationcount: 10 }]); }
            if (/crb_stats\.json$/i.test(String(p))) { crbReads++; return JSON.stringify({ stations: 1 }); }
            return undefined;
        },
    });
    stEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    vm.runInContext('_crbUiMainItems(); _crbUiMainItems();', stEnv.ctx);
    assert.equal(crbReads, 3, `Second _crbUiMainItems() must hit memory cache (expected 3 reads total, got ${crbReads})`);

    // 3) FT_MENU.overlayEnabled caches settings.ini read + FT_PROMPT reuses fonts across paints
    let iniReads = 0, fontCalls = 0;
    const menuEnv = createProSandbox({ width: 500, height: 240 });
    menuEnv.sandbox.utils.ReadINI = (f, s, k, d) => { if (s === 'menu' && k === 'overlay') iniReads++; return d; };
    menuEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    menuEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_menu.js'));
    vm.runInContext('FT_MENU.overlayEnabled(); FT_MENU.overlayEnabled(); FT_MENU.overlayEnabled();', menuEnv.ctx);
    assert.equal(iniReads, 1, `FT_MENU.overlayEnabled() must cache INI read (got ${iniReads})`);
    vm.runInContext('const _origMake = FT_PRO.makeFont; FT_PRO.makeFont = (...a) => { globalThis._fontCalls = (globalThis._fontCalls || 0) + 1; return _origMake(...a); };', menuEnv.ctx);
    vm.runInContext('FT_PROMPT.install("stations", true); FT_PROMPT.ask({ title: "T", label: "L" }, () => {});', menuEnv.ctx);
    const gr = { SetSmoothingMode() {}, FillRoundRect() {}, DrawRoundRect() {}, FillSolidRect() {}, GdiDrawText() {}, CalcTextWidth: () => 10 };
    menuEnv.sandbox.on_paint(gr);
    menuEnv.sandbox.on_paint(gr);
    fontCalls = vm.runInContext('globalThis._fontCalls || 0', menuEnv.ctx);
    assert.ok(fontCalls <= 2, `FT_PROMPT.paint must reuse cached fonts across repaints (created ${fontCalls} fonts)`);

    // 4) _crbUiClose clears _crbPoll immediately
    vm.runInContext('_crbUiOpen([{ label: "Close", action: "close" }], "Radio Browser");', stEnv.ctx);
    assert.ok(vm.runInContext('_crbPoll', stEnv.ctx) !== null, '_crbPoll should start when menu opens');
    vm.runInContext('_crbUiClose();', stEnv.ctx);
    assert.equal(vm.runInContext('_crbPoll', stEnv.ctx), null, '_crbUiClose must clear _crbPoll immediately');

    // 5) Hero Shazam uses a per-run result file (prevents orphaned Python process overwriting new run)
    const heroEnv = createProSandbox({
        width: 900, height: 190, isPlaying: true,
        tfMap: { '[%path%]': 'https://ice.example/live', '[%artist%]': '', '[%title%]': '' },
        fileTestOverride: (p) => (/shazam_id\.py$/i.test(String(p)) ? true : undefined),
    });
    heroEnv.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    vm.runInContext('identifyNowPlaying(true); identifyNowPlaying(true);', heroEnv.ctx);
    const shazamRuns = heroEnv.metrics.wshRunCalls.filter((c) => String(c).includes('shazam_id.py'));
    assert.equal(shazamRuns.length, 2, 'Expected 2 Shazam runs');
    const out1 = /--out "([^"]+)"/.exec(shazamRuns[0]);
    const out2 = /--out "([^"]+)"/.exec(shazamRuns[1]);
    assert.ok(out1 && out2 && out1[1] !== out2[1], `Each Shazam run must use a distinct output file (got ${out1 && out1[1]} vs ${out2 && out2[1]})`);
    heroEnv.sandbox.on_script_unload();
});

test('Optional native x64 layouts (Lyrics Focus & Recordings View), Header Layout switcher, Ctrl+R swap, and logo tooltips', () => {
    // 1) Both new FCL files exist with valid Columns UI FCL header GUID bytes
    const headerHex = 'f3dfaafa1ae58b4ab4a3d209a36ab301'; // 9FAADFF3-E51A-4A8B-B4A3-D209A36AB301 LE
    for (const [rel, label] of [
        ['profile/layouts/FooTuner_Pro_x64_Lyrics.fcl', 'Lyrics Focus'],
        ['profile/layouts/FooTuner_Pro_x64_Recordings.fcl', 'Recordings View'],
    ]) {
        const full = path.join(ROOT, rel);
        assert.ok(fs.existsSync(full), `${rel} must be generated`);
        const buf = fs.readFileSync(full);
        assert.ok(buf.length > 4000, `${rel} looks too small (${buf.length} bytes)`);
        assert.ok(buf.toString('utf8').includes(label), `${rel} must contain layout preset name "${label}"`);
        assert.equal(buf.subarray(0, 4).readUInt32LE(0), 0x9faadff3, `${rel} must start with official FCL_HEADER GUID`);
    }
    assert.ok(headerHex.length > 0);

    // 2) Header Layout menu imports non-blockingly and NEVER calls export-quiet
    const env = createProSandbox({
        width: 1480, height: 54,
        fileTestOverride: (p) => (/FooTuner_Pro_x64_(?:Lyrics|Recordings)\.fcl$/i.test(String(p)) ? true : undefined),
    });
    const iniWrites = [];
    env.sandbox.utils.WriteINI = (f, s, k, v) => { iniWrites.push({ s, k, v }); return true; };
    const origMenu = env.sandbox.window.CreatePopupMenu;
    env.sandbox.window.CreatePopupMenu = () => {
        const items = [];
        return {
            AppendMenuItem(f, id, t) { items.push({ f, id, t }); },
            AppendMenuSeparator() {},
            AppendTo() {},
            CheckMenuItem() {},
            CheckMenuRadioItem() {},
            TrackPopupMenu() { return 31; }, // Lyrics Focus
        };
    };
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    env.sandbox.on_size(1480, 54);
    env.sandbox.on_mouse_rbtn_up(100, 20);
    const importCmd = env.metrics.wshRunCalls.find((c) => String(c).includes('FooTuner_Pro_x64_Lyrics.fcl'));
    assert.ok(importCmd && String(importCmd).includes('/columnsui:import-quiet'), `Expected import-quiet for Lyrics Focus, got: ${JSON.stringify(env.metrics.wshRunCalls)}`);
    assert.equal(env.metrics.wshRunCalls.some((c) => String(c).includes('export-quiet')), false, 'Layout switch must NEVER overwrite user layout via export-quiet');
    assert.ok(iniWrites.some((w) => w.s === 'ui' && w.k === 'layout' && w.v === 'lyrics'));
    assert.ok(origMenu);

    // 3) Hero Ctrl+R toggles Artist/Title swap and hovering art box sets tooltip
    let ctrlHeld = false;
    const tip = { Text: '', active: 0, inactive: 0, Activate() { this.active++; }, Deactivate() { this.inactive++; } };
    const hero = createProSandbox({ width: 900, height: 204, isPlaying: true });
    hero.sandbox.window.CreateTooltip = () => tip;
    hero.sandbox.utils.IsKeyPressed = (k) => (k === 0x11 ? ctrlHeld : false);
    hero.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    hero.sandbox.on_size(900, 204);
    hero.runPaint();
    const beforeRev = vm.runInContext('curReverse', hero.ctx);
    ctrlHeld = true;
    hero.sandbox.on_key_down(82); // Ctrl+R
    ctrlHeld = false;
    assert.equal(vm.runInContext('curReverse', hero.ctx), beforeRev ? 0 : 1, 'Ctrl+R must toggle curReverse');
    vm.runInContext('curStation = { name: "FIP Groove", genre: "Soul", format: "aac", bitrate: "192", url: "https://ice.example/fip?tok=1" };', hero.ctx);
    const ar = vm.runInContext('artRect', hero.ctx);
    hero.sandbox.on_mouse_move(ar.x + 10, ar.y + 10);
    assert.ok(tip.active >= 1 && tip.Text.includes('FIP Groove') && !tip.Text.includes('tok=1'), `Hero logo tooltip must show station info without tokens, got: ${tip.Text}`);
    hero.sandbox.on_mouse_leave();
    assert.ok(tip.inactive >= 1, 'Hero tooltip must deactivate on mouse leave');

    // 4) QuickPresets slot hover activates tooltip with slot metadata and deactivates on leave
    const ptip = { Text: '', active: 0, inactive: 0, Activate() { this.active++; }, Deactivate() { this.inactive++; } };
    const pr = createProSandbox({ width: 1200, height: 118 });
    pr.sandbox.window.CreateTooltip = () => ptip;
    pr.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
    pr.sandbox.on_size(1200, 118);
    pr.runPaint();
    const z0 = vm.runInContext('slotZones[0]', pr.ctx);
    vm.runInContext('presets[0] = { name: "Test FM", url: "https://test.example/live?sig=abc" };', pr.ctx);
    pr.sandbox.on_mouse_move(z0.x + 5, z0.y + 5);
    assert.ok(ptip.active >= 1 && ptip.Text.includes('Test FM') && !ptip.Text.includes('sig=abc'), `Preset tooltip must show station name without tokens, got: ${ptip.Text}`);
    pr.sandbox.on_mouse_leave();
    assert.ok(ptip.inactive >= 1, 'Preset tooltip must deactivate on mouse leave');
});

test('Hover repaints reuse the cached picture instead of redrawing every row, card and button', () => {
    const panels = {
        stations: { size: [330, 700], from: [40, 150], to: [40, 240], limit: 8 },
        presets: { size: [1480, 118], from: [150, 60], to: [260, 60], limit: 8 },
        header: { size: [1480, 54], from: [200, 27], to: [300, 27], limit: 4 },
        hero: { size: [900, 200], from: [5, 5], to: [6, 6], limit: 0 },
    };
    for (const [name, c] of Object.entries(panels)) {
        const env = createProSandbox({ width: c.size[0], height: c.size[1] });
        const p = env.sandbox;
        p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_' + name + '.js'));
        p.on_size(...c.size);
        env.runPaint();
        const full = env.metrics.gdiDrawTextCalls;
        p.on_mouse_move(...c.from, 0);
        env.runPaint();                       // makes the picture
        env.metrics.gdiDrawTextCalls = env.metrics.gdiDrawBitmapCalls = 0;
        p.on_mouse_move(...c.to, 0);
        env.runPaint();
        assert.equal(env.metrics.gdiDrawBitmapCalls, 1, name + ' blits its cached picture');
        assert.ok(env.metrics.gdiDrawTextCalls <= c.limit && env.metrics.gdiDrawTextCalls < full,
            name + ' drew ' + env.metrics.gdiDrawTextCalls + ' texts on hover, full paint ' + full);
        p.on_script_unload();
    }
});

test('Cached panel pictures are rebuilt when the content changes', () => {
    const env = createProSandbox({ width: 330, height: 700 });
    const p = env.sandbox;
    p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    const run = code => vm.runInContext(code, env.ctx);
    p.on_size(330, 700);
    env.runPaint(); env.runPaint();
    env.drawnTexts.length = 0;
    run("allStations = [{name:'Fresh Station', url:'https://fresh.example/live'}]; applyFilter()");
    env.runPaint();
    assert.ok(env.drawnTexts.includes('Fresh Station'));
    // A song label that got too old disappears although nothing else changed
    run("rememberLive(liveKeyFor('https://fresh.example/live'), 'Tool - Schism', Date.now()); repaintAll()");
    env.drawnTexts.length = 0;
    env.runPaint(); env.runPaint();
    assert.ok(env.drawnTexts.some(t => t.includes('Tool - Schism')));
    run("liveSeen.set(liveKeyFor('https://fresh.example/live'), Date.now() - 121000)");
    env.drawnTexts.length = 0;
    env.runPaint();
    assert.ok(env.drawnTexts.includes('Fresh Station') && !env.drawnTexts.some(t => t.includes('Tool - Schism')));
    p.on_script_unload();
});

test('Variable-rate streams do not repaint for small bitrate changes', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const steady = vm.runInContext('FT_PRO.steadyBitrate', env.ctx);
    assert.equal(steady('192', '199'), '192');
    assert.equal(steady('192', '128'), '128');
    assert.equal(steady('', '96'), '96');
    assert.equal(steady('96', ''), '');
});

function dataFile(env, name) {
    return vm.runInContext('FT_PRO.STATIONS_DIR', env.ctx) + name;
}

test('A damaged station list is restored from its backup, never replaced by an empty one', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pro = vm.runInContext('FT_PRO', env.ctx);
    const file = dataFile(env, 'stations_catalog.json');
    const list = Array.from({ length: 73 }, (_, i) => ({ name: 'S' + i, url: 'https://s.example/' + i }));
    assert.equal(pro.saveCatalog(list), true);
    assert.equal(pro.saveCatalog(list), true);
    assert.equal(JSON.parse(env.writtenFiles.get(file + '.bak')).stations.length, 73);
    assert.ok(!env.writtenFiles.has(file + '.tmp'));
    env.writtenFiles.set(file, '{"version":2,"stations":[{"name":"S0"');
    assert.equal(pro.loadCatalog(true).length, 73);
    assert.equal(JSON.parse(env.writtenFiles.get(file)).stations.length, 73);
    pro.addDirectStation({ url: 'https://new.example/live', name: 'New' }, false);
    assert.equal(JSON.parse(env.writtenFiles.get(file)).stations.length, 74);
    assert.ok([...env.writtenFiles.keys()].some(k => k.startsWith(file + '.damaged-')), 'the damaged file is kept');
});

test('A station list that cannot be read right now is not saved over', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pro = vm.runInContext('FT_PRO', env.ctx);
    const file = dataFile(env, 'stations_catalog.json');
    pro.saveCatalog([{ name: 'Keep', url: 'https://keep.example/live' }]);
    const before = env.writtenFiles.get(file);
    const read = env.sandbox.utils.ReadTextFile;
    env.sandbox.utils.ReadTextFile = () => { throw new Error('sharing violation'); };
    pro.loadCatalog(true);
    assert.equal(pro.saveCatalog([{ name: 'Only', url: 'https://only.example/live' }]), false);
    assert.equal(env.writtenFiles.get(file), before);
    env.sandbox.utils.ReadTextFile = read;
    pro.loadCatalog(true);
    assert.equal(pro.saveCatalog([{ name: 'Only', url: 'https://only.example/live' }]), true, 'saving works again after a good read');
});

test('Damaged presets come back from the backup', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const file = dataFile(env, 'quickpresets_pro.json');
    const mine = JSON.stringify(Array.from({ length: 100 }, (_, i) => (i < 17 ? { name: 'P' + i, url: 'https://p.example/' + i } : null)));
    env.writtenFiles.set(file, '[{"name":"P0","ur');
    env.writtenFiles.set(file + '.bak', mine);
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_presets.js'));
    assert.equal(vm.runInContext('presets.filter(Boolean).length', env.ctx), 17);
    assert.equal(JSON.parse(env.writtenFiles.get(file)).filter(Boolean).length, 17);
    env.sandbox.on_script_unload();
});

test('A station that never connects shows RETRY and does not let the next playlist item start', () => {
    const env = createProSandbox({ width: 900, height: 200 });
    const p = env.sandbox;
    p.fb.StopAfterCurrent = false;
    p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    const run = code => vm.runInContext(code, env.ctx);
    p.on_size(900, 200);
    run("liveRadioTrack = true; curStation = { name: 'Dead', url: 'https://dead.example/live' }; refreshNowPlaying = () => {}");
    p.on_playback_new_track();
    assert.equal(p.fb.StopAfterCurrent, true);
    p.on_playback_time(1);
    assert.equal(p.fb.StopAfterCurrent, true, 'the first second can be reported by a failed connection');
    p.on_playback_stop(1);
    assert.equal(p.fb.StopAfterCurrent, false);
    assert.equal(run('reconnectTimer'), null, 'no automatic retries for a station that never played');
    assert.equal(run('tune.state'), 'Connection failed');
    env.runPaint();
    assert.ok(env.drawnTexts.includes('RETRY'));

    // Once it plays, the setting is released and a later drop reconnects
    p.on_playback_starting();
    p.on_playback_new_track();
    p.on_playback_time(2);
    assert.equal(p.fb.StopAfterCurrent, false);
    p.on_playback_stop(1);
    assert.notEqual(run('reconnectTimer'), null);

    // The user's own "stop after current" is left alone
    p.fb.StopAfterCurrent = true;
    p.on_playback_new_track();
    p.on_playback_time(2);
    assert.equal(p.fb.StopAfterCurrent, true);
    p.on_script_unload();
});

test('NTS mixtapes and FIP stations without a feed have no live schedule lookup', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pro = vm.runInContext('FT_PRO', env.ctx);
    assert.equal(pro.resolveLiveMetaAdapter('https://stream-relay-geo.ntslive.net/stream?client=direct').provider, 'nts');
    assert.equal(pro.resolveLiveMetaAdapter('https://stream-relay-geo.ntslive.net/stream2').provider, 'nts');
    for (const u of ['https://stream-mixtape-geo.ntslive.net/mixtape2', 'https://stream-mixtape-geo.ntslive.net/mixtape',
        'https://icecast.radiofrance.fr/fippop-hifi.aac']) assert.equal(pro.resolveLiveMetaAdapter(u), null, u);
    assert.equal(pro.buildStationProbePlan({ url: 'https://stream-mixtape-geo.ntslive.net/mixtape2' }), null);
});

test('File names are recognised as missing titles', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const isFile = vm.runInContext('FT_PRO.isFileNameTitle', env.ctx);
    assert.equal(isFile('fippop-hifi.aac', 'https://x.example/fippop-hifi.aac'), true);
    assert.equal(isFile('fippop-hifi', 'https://x.example/fippop-hifi.aac?id=1'), true);
    assert.equal(isFile('mixtape2', 'https://x.example/mixtape2'), true);
    assert.equal(isFile('Schism', 'https://x.example/live'), false);
    assert.equal(isFile('', 'https://x.example/live'), false);
});

test('Warm Tube colours are restored only when a layout file brought the Slate ones back', () => {
    const env = createProSandbox();
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pro = vm.runInContext('FT_PRO', env.ctx);
    let bg = 0xff0d1017 | 0;
    env.sandbox.window.GetColourCUI = () => bg;
    const imports = () => env.metrics.wshRunCalls.filter(c => String(c).includes('FooTuner_Colors_WarmTube.fcl')).length;
    pro.applyThemePreset('slate', false);
    pro.restoreThemeColours();
    assert.equal(imports(), 0);
    pro.applyThemePreset('warm_tube', false);
    pro.restoreThemeColours();
    assert.equal(imports(), 1);
    bg = 0xff120e09 | 0;
    pro.restoreThemeColours();
    assert.equal(imports(), 1);
});

test('The add-a-stream button stays visible in a narrow header', () => {
    for (const w of [1480, 1180, 1100, 1000, 900]) {
        const env = createProSandbox({ width: w, height: 54 });
        env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
        env.sandbox.on_size(w, 54);
        const zones = env.sandbox.FT_HEADER.getLayoutDebug().hitZones;
        assert.ok(zones.some(z => z.id === 'dir_url'), 'missing at ' + w);
        env.sandbox.on_script_unload();
    }
});

test('The installer copies every layout and colour file the app can open', () => {
    const js = ['header', 'theme'].map(n => fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_' + n + '.js'), 'utf8')).join('\n');
    const installer = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
    const copied = installer.match(/foreach \(\$fclName in ([^)]*)\)/)[1];
    const used = new Set(js.match(/FooTuner_\w+\.fcl/g));
    assert.ok(used.size >= 5);
    for (const f of used) {
        assert.ok(copied.includes("'" + f + "'"), 'install.ps1 does not copy ' + f);
        assert.ok(fs.existsSync(path.join(ROOT, 'profile/layouts', f)), 'missing ' + f);
    }
});

test('Setup never rebuilds an existing station list, and the sync tool keeps a backup', () => {
    const installer = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8');
    assert.match(installer, /if \(-not \(Test-Path \$catalogFile\) -and \(Test-Path \$mtagsDir\)/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-sync-'));
    try {
        const stations = path.join(dir, 'user-data', 'stations');
        fs.mkdirSync(stations, { recursive: true });
        fs.writeFileSync(path.join(stations, 'stations_catalog.json'), '{"version":2,"stations":[{"name":"Mine"}]}');
        execFileSync(process.execPath, [path.join(ROOT, 'tools/sync_station_catalog.mjs'), dir]);
        assert.match(fs.readFileSync(path.join(stations, 'stations_catalog.json.bak'), 'utf8'), /"Mine"/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('A backup address must have the same name and broadcaster', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_theme.js'));
    const pick = (station, results) => vm.runInContext(`FT_PRO.pickBackupUrl(${JSON.stringify(station)}, ${JSON.stringify(results)})`, env.ctx);
    const fip = { name: 'FIP Groove', url: 'https://icecast.radiofrance.fr/fipgroove-hifi.aac' };
    const other = 'http://direct.radiofrance.fr/live/groove.mp3';
    assert.equal(pick(fip, [{ name: 'FIP  GROOVE', url_resolved: other }]), other);
    assert.equal(pick(fip, [{ name: 'FIP Groove 2', url_resolved: other }]), '', 'another name');
    assert.equal(pick(fip, [{ name: 'FIP Groove', url_resolved: 'http://elsewhere.example/a.mp3' }]), '', 'another broadcaster');
    assert.equal(pick(fip, [{ name: 'FIP Groove', url: 'http://icecast.radiofrance.fr/fipgroove-hifi.aac/' }]), '', 'the same address');
    // Another domain is fine when Radio Browser lists the station's own entry with the same homepage
    const own = { name: 'Fip groove', url: fip.url, homepage: 'https://www.fip.fr/groove' };
    assert.equal(pick(fip, [{ name: 'FIP Groove', url: 'http://cdn.example/g.mp3', homepage: 'http://fip.fr/' }, own]), 'http://cdn.example/g.mp3');
    // Signed links expire, and playlist files hide the real address
    assert.equal(pick(fip, [{ name: 'FIP Groove', url_resolved: other + '?token=1', url: 'http://direct.radiofrance.fr/g.m3u' }]), '');
    // The same address with a tracking tag is no backup, and HLS only stands in for HLS
    assert.equal(pick(fip, [{ name: 'FIP Groove', url: fip.url + '?id=radiofrance' }, { name: 'FIP Groove', url: other }]), other);
    const coded = { name: 'FIP Groove', url: 'https://x.radiofrance.fr/a%3d1.mp3' };
    assert.equal(pick(coded, [{ name: 'FIP Groove', url: 'http://x.radiofrance.fr/a=1.mp3' }]), '');
    const hls = 'https://stream.radiofrance.fr/g/g_hifi.m3u8';
    assert.equal(pick(fip, [{ name: 'FIP Groove', url: hls }]), '');
    assert.equal(pick({ name: 'FIP Groove', url: 'https://stream.radiofrance.fr/g/g.m3u8' }, [{ name: 'FIP Groove', url: hls }]), hls);
    // Names without Latin letters are compared too, and numeric addresses in full
    const quran = { name: '\u0625\u0630\u0627\u0639\u0629', url: 'http://1.2.3.4/a' };
    assert.equal(pick(quran, [{ name: '\u0642\u0646\u0627\u0629', url: 'http://1.2.3.4/b' }]), '');
    assert.equal(pick(quran, [{ name: quran.name, url: 'http://9.9.3.4/b' }]), '');
    assert.equal(pick(quran, [{ name: quran.name, url: 'http://1.2.3.4/b' }]), 'http://1.2.3.4/b');
    assert.equal(pick({ name: 'A', url: 'http://x.co.uk/1' }, [{ name: 'A', url: 'http://y.co.uk/1' }]), '', 'co.uk is not a broadcaster');
    // An address saved as another station is skipped
    vm.runInContext(`FT_PRO.saveCatalog([${JSON.stringify(fip)}, { name: 'FIP Groove (mp3)', url: '${other}' }])`, env.ctx);
    assert.equal(pick(fip, [{ name: 'FIP Groove', url: other }]), '');
    assert.equal(pick(fip, null), '');
});

function backupFixture(items) {
    const playlists = [{ name: 'Internet Radio', items }];
    const env = createProSandbox({ playlists, width: 900, height: 200, deferAsyncCallbacks: true, nowPlaying: { Path: 'http://a.example/1' } });
    const p = env.sandbox;
    let selected = -1;
    p.plman.SetPlaylistSelectionSingle = (pl, i) => { selected = i; };
    p.plman.RemovePlaylistSelection = (pl) => { playlists[pl].items.splice(selected, 1); };
    p.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    const run = code => vm.runInContext(code, env.ctx);
    p.on_size(900, 200);
    run(`FT_PRO.saveCatalog([{ name: 'One', url: 'http://a.example/1' }, { name: 'Two', url: 'http://b.example/2' }]);
        refreshNowPlaying = () => { curStation = findStation(fb.GetNowPlaying()); liveRadioTrack = true; };`);
    const timers = ms => [...env.metrics.activeTimeouts].filter(([, t]) => t.ms === ms);
    const fire = ms => { const [id, t] = timers(ms)[0]; env.metrics.activeTimeouts.delete(id); t.fn(); };
    const answer = body => { const c = env.metrics.httpAsyncCalls.filter(c => c.url.includes('radio-browser')).pop(); p.on_http_request_done(c.taskId, true, body, 200); };
    const playing = url => { p.fb.GetNowPlaying = () => ({ Path: url }); p.on_playback_new_track(); };
    const lookups = () => env.metrics.httpAsyncCalls.filter(c => c.url.includes('radio-browser')).length;
    return { env, p, run, playlists, timers, fire, answer, playing, lookups };
}
const BACKUP = 'http://live.a.example/backup';
const FOUND = JSON.stringify([{ name: 'One', url_resolved: BACKUP }]);

test('A backup plays as the original station and its playlist entry is removed afterwards', () => {
    const f = backupFixture([{ Path: 'http://a.example/1' }, { Path: 'http://b.example/2' }]);
    const saved = JSON.stringify(f.run('FT_PRO.loadCatalog(true)'));
    f.run(`FT_PRO.playStation(FT_PRO.loadCatalog()[0], true, '${BACKUP}')`);
    assert.deepEqual(f.playlists[0].items.map(i => i.Path), ['http://a.example/1', 'http://b.example/2', BACKUP]);
    f.playing(BACKUP);
    assert.equal(f.run('curStation.name'), 'One');
    assert.equal(f.playlists[0].items.length, 3, 'kept while it plays');
    const note = f.env.metrics.notifyCalls.find(n => n.name === 'footuner_backup').info;
    assert.ok(!note.includes('example'), 'panels never pass a stream address');
    const files = { header: [900, 54], console: [400, 400], presets: [300, 400], stations: [300, 500], history: [300, 400], artist: [300, 400] };
    for (const [name, size] of Object.entries(files)) {
        const env = createProSandbox({ width: size[0], height: size[1] });
        env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_' + name + '.js'));
        vm.runInContext(`FT_PRO.saveCatalog([{ name: 'One', url: 'http://a.example/1' }])`, env.ctx);
        env.sandbox.on_notify_data('footuner_backup', note);
        assert.equal(vm.runInContext(`(FT_PRO.findStation({ Path: '${BACKUP}' }) || {}).name`, env.ctx), 'One', name);
        if (env.sandbox.on_script_unload) env.sandbox.on_script_unload();
    }
    f.playing('http://b.example/2');
    assert.deepEqual(f.playlists[0].items.map(i => i.Path), ['http://a.example/1', 'http://b.example/2']);
    assert.equal(JSON.stringify(f.run('FT_PRO.loadCatalog(true)')), saved);
    f.p.on_script_unload();

    // An entry the user already had is not ours to remove
    const g = backupFixture([{ Path: BACKUP }, { Path: 'http://b.example/2' }]);
    g.run(`FT_PRO.playStation(FT_PRO.loadCatalog()[0], true, '${BACKUP}')`);
    g.playing(BACKUP);
    g.playing('http://b.example/2');
    assert.equal(g.playlists[0].items.length, 2);
    g.p.on_script_unload();
});

test('A stuck station is tried again, then its backup plays', () => {
    const f = backupFixture([{ Path: 'http://a.example/1' }]);
    const plays = () => f.env.metrics.execDefaultActionCalls.length;
    f.run('playStation(FT_PRO.loadCatalog()[0])');
    f.p.on_playback_starting();
    f.env.runPaint();
    assert.ok(f.env.drawnTexts.some(t => t.startsWith('Connecting  \u00b7')));
    f.run('tune.since -= 3200');
    f.env.drawnTexts.length = 0;
    f.env.runPaint();
    assert.ok(f.env.drawnTexts.some(t => t.startsWith('Connecting  3 s')));
    assert.equal(f.lookups(), 0, 'nothing is looked up for a normal start');
    f.fire(5000);
    f.p.on_playback_starting();
    assert.equal(f.run('tune.state'), 'Trying again');
    assert.equal(plays(), 2);
    assert.equal(f.lookups(), 1);
    f.answer(FOUND);
    assert.equal(plays(), 2, 'the second try gets its full time');
    f.fire(8000);
    f.p.on_playback_starting();
    assert.equal(f.run('tune.state'), 'Trying backup');
    assert.equal(f.playlists[0].items[plays() - 2].Path, BACKUP);
    f.fire(15000);
    assert.equal(f.run('tune.state'), 'Still waiting');
    assert.equal(f.run('tune.retry'), true);
    f.playing(BACKUP);
    f.p.on_playback_time(2);
    assert.equal(f.run('tune'), null);
    assert.equal(f.run('attempt'), null);
    assert.equal(f.env.metrics.activeIntervals.size, 0);
    f.p.on_script_unload();
});

test('Without a backup the second try is left running', () => {
    const f = backupFixture([{ Path: 'http://a.example/1' }]);
    f.run('playStation(FT_PRO.loadCatalog()[0])');
    f.fire(5000);
    f.answer('[]');
    f.fire(8000);
    assert.equal(f.run('tune.state'), 'Still waiting');
    assert.equal(f.env.metrics.execDefaultActionCalls.length, 2);
    f.playing('http://a.example/1');
    assert.equal(f.run('tune'), null);

    // A slow answer still helps while the listener is waiting, but never interrupts a station that started
    for (const started of [false, true]) {
        const g = backupFixture([{ Path: 'http://a.example/1' }]);
        g.run('playStation(FT_PRO.loadCatalog()[0])');
        g.fire(5000);
        g.fire(8000);
        if (started) g.playing('http://a.example/1');
        g.answer(FOUND);
        assert.equal(g.env.metrics.execDefaultActionCalls.length, started ? 2 : 3);
        g.p.on_script_unload();
    }
    f.p.on_script_unload();
});

test('A start that fails outright moves on at once', () => {
    const f = backupFixture([{ Path: 'http://a.example/1' }]);
    const plays = () => f.env.metrics.execDefaultActionCalls.length;
    const refuse = url => { f.p.on_playback_starting(); f.playing(url); f.p.on_playback_stop(1); };
    f.run('playStation(FT_PRO.loadCatalog()[0])');
    refuse('http://a.example/1');
    assert.equal(f.run('tune.state'), 'Trying again');
    f.fire(100);
    assert.equal(plays(), 2);
    refuse('http://a.example/1');
    assert.equal(plays(), 2, 'waits for the lookup');
    assert.equal(f.run('tune.retry'), false);
    f.answer(FOUND);
    assert.equal(plays(), 3);
    refuse(BACKUP);
    assert.equal(f.run('tune.state'), 'Connection failed');
    assert.equal(f.run('tune.retry'), true);
    assert.equal(f.timers(100).length, 0);
    // RETRY starts from the first step again
    f.run('retryTune()');
    assert.equal(f.run('attempt.step'), 0);
    assert.equal(f.timers(5000).length, 1);
    f.p.on_script_unload();

    const g = backupFixture([{ Path: 'http://a.example/1' }]);
    g.run('playStation(FT_PRO.loadCatalog()[0])');
    g.fire(5000);
    g.p.on_playback_starting(); g.playing('http://a.example/1'); g.p.on_playback_stop(1);
    g.answer('[]');
    assert.equal(g.run('tune.state'), 'Connection failed');
    assert.equal(g.run('tune.retry'), true);
    g.p.on_script_unload();
});

test('Stop, another station or another playlist item ends the tries', () => {
    const ways = {
        stop: f => f.p.on_playback_stop(0),
        'stop before anything plays': f => f.p.on_notify_data('footuner_play_intent', '1'),
        'another playlist item': f => { f.p.on_playback_starting(); f.p.on_playback_starting(); },
    };
    for (const [name, act] of Object.entries(ways)) {
        for (const step of [0, 1]) {
            const f = backupFixture([{ Path: 'http://a.example/1' }]);
            f.run('playStation(FT_PRO.loadCatalog()[0])');
            if (step) f.fire(5000);
            act(f);
            assert.equal(f.run('tune'), null, name);
            assert.equal(f.run('attempt'), null, name);
            assert.equal(f.timers(5000).length + f.timers(8000).length, 0, name);
            const plays = f.env.metrics.execDefaultActionCalls.length;
            if (step) f.answer(FOUND);
            assert.equal(f.env.metrics.execDefaultActionCalls.length, plays, name);
            f.p.on_script_unload();
        }
    }
    const f = backupFixture([{ Path: 'http://a.example/1' }, { Path: 'http://b.example/2' }]);
    f.run('playStation(FT_PRO.loadCatalog()[0])');
    f.fire(5000);
    f.run('playStation(FT_PRO.loadCatalog()[1])');
    assert.equal(f.run('attempt.station.name'), 'Two');
    assert.equal(f.run('attempt.step'), 0);
    assert.equal(f.timers(8000).length, 0);
    f.p.on_script_unload();

    // The station that was just playing must not cancel the tries of the one clicked after it
    for (const act of ['on_playback_time(2)', 'on_playback_stop(1)']) {
        const g = backupFixture([{ Path: 'http://a.example/1' }]);
        g.run('playStation(FT_PRO.loadCatalog()[0])');
        g.p.on_playback_starting();
        g.playing('http://a.example/1');
        g.run('playStation(FT_PRO.loadCatalog()[1])');
        g.run(act);
        assert.equal(g.run('attempt && attempt.station.name'), 'Two', act);
        assert.equal(g.run('tune.name'), 'Two', act);
        assert.equal(g.timers(5000).length, 1, act);
        g.p.on_script_unload();
    }

    // Every Stop command tells the receiver, because foobar2000 reports nothing when nothing was playing
    for (const name of ['header', 'console']) {
        const src = fs.readFileSync(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_' + name + '.js'), 'utf8');
        assert.ok(!src.includes('fb.Stop('), name);
        assert.ok(src.includes('FT_PRO.stopPlayback('), name);
    }
});

test('Switching the setting off restores one plain try', () => {
    const f = backupFixture([{ Path: 'http://a.example/1' }]);
    f.run('autoReconnect = false; playStation(FT_PRO.loadCatalog()[0])');
    assert.equal(f.timers(5000).length, 0);
    f.fire(15000);
    assert.equal(f.run('tune.state'), 'Still waiting');
    assert.equal(f.lookups(), 0);
    assert.equal(f.env.metrics.execDefaultActionCalls.length, 1);
    f.p.on_script_unload();
});

function tabsFixture(opts = {}) {
    const names = opts.tabs || ['LYRICS', 'ARTIST', 'HISTORY', 'CONSOLE'];
    const missing = opts.missing || [];
    const env = createProSandbox({ width: 340, height: 600, ...opts });
    const panels = {};
    for (const n of names) {
        if (!missing.includes(n)) panels[n] = { shown: null, moves: [], Show(v) { this.shown = v; }, Move(...a) { this.moves.push(a); } };
    }
    env.sandbox.window.GetPanel = (n) => { if (!panels[n]) throw new Error('no panel'); return panels[n]; };
    vm.runInContext('const FT_TABS = ' + JSON.stringify({ id: 'receiver_right', tabs: names }) + ';', env.ctx);
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_tabs.js'));
    const shown = () => names.filter((n) => panels[n] && panels[n].shown);
    const saves = () => env.metrics.writeIniCalls.filter((c) => c.sec === 'tabs').map((c) => c.k + '=' + c.v);
    return { env, p: env.sandbox, panels, shown, saves };
}

test('Tab bar opens the remembered tab and falls back to the first one', () => {
    assert.deepEqual(tabsFixture().shown(), ['LYRICS']);
    assert.deepEqual(tabsFixture({ iniValues: { 'tabs.receiver_right': 'HISTORY' } }).shown(), ['HISTORY']);
    assert.deepEqual(tabsFixture({ iniValues: { 'tabs.receiver_right': 'GONE' } }).shown(), ['LYRICS']);
    // A panel whose component is not installed is left out
    const f = tabsFixture({ missing: ['LYRICS'], iniValues: { 'tabs.receiver_right': 'LYRICS' } });
    assert.deepEqual(f.shown(), ['ARTIST']);
    f.env.runPaint();
    assert.ok(!f.env.drawnTexts.includes('LYRICS'));
    const none = tabsFixture({ missing: ['LYRICS', 'ARTIST', 'HISTORY', 'CONSOLE'] });
    none.env.runPaint();
    none.p.on_mouse_lbtn_down(10, 10);
});

test('Tab bar clicks and arrow keys show one panel and remember it', () => {
    const f = tabsFixture();
    assert.deepEqual(f.saves(), [], 'opening the app writes nothing');
    f.p.on_mouse_lbtn_down(200, 10);
    assert.deepEqual(f.shown(), ['HISTORY']);
    assert.deepEqual(f.panels.HISTORY.moves.at(-1), [0, 28, 340, 572]);
    assert.deepEqual(f.saves(), ['receiver_right=HISTORY']);
    const moves = f.panels.HISTORY.moves.length;
    f.p.on_mouse_lbtn_down(200, 10);           // the open tab
    f.p.on_mouse_lbtn_down(200, 300);          // below the bar
    assert.equal(f.panels.HISTORY.moves.length, moves);
    assert.equal(f.saves().length, 1);
    f.p.on_key_down(39);
    f.p.on_key_down(39);
    assert.deepEqual(f.shown(), ['CONSOLE'], 'Right stops at the last tab');
    for (let i = 0; i < 5; i++) f.p.on_key_down(37);
    assert.deepEqual(f.shown(), ['LYRICS'], 'Left stops at the first tab');
});

test('Tab bar follows the size and the theme', () => {
    const f = tabsFixture();
    for (const width of [200, 340, 641]) {
        f.p.window.Width = width;
        f.p.on_size();
        assert.deepEqual(f.panels.LYRICS.moves.at(-1), [0, 28, width, 572]);
        assert.equal(f.panels.ARTIST.moves.length, 0, 'closed panels are sized when they open');
        f.env.drawnRects.length = 0;
        f.env.runPaint();
        const T = vm.runInContext('FT_PRO.THEME', f.env.ctx);
        const open = f.env.drawnRects.find((r) => r.col === T.amber);
        const closed = f.env.drawnRects.filter((r) => r.col === T.surface2);
        assert.equal(closed.length, 3);
        let x = open.w;
        for (const r of closed) { assert.equal(r.x, x); x += r.w; }
        assert.equal(x, width, 'tabs fill the width exactly');
        f.p.on_mouse_move(width - 1, 5);
        assert.equal(vm.runInContext('hot', f.env.ctx), 3);
        f.p.on_mouse_leave();
    }
    const n = f.panels.LYRICS.moves.length;
    for (const [w, h] of [[0, 0], [300, 20]]) { f.p.window.Width = w; f.p.window.Height = h; f.p.on_size(); f.env.runPaint(); }
    assert.equal(f.panels.LYRICS.moves.length, n, 'no negative sizes');
    const repaints = f.env.metrics.repaintCount;
    f.p.on_notify_data('footuner_theme_changed', 'warm_tube');
    assert.equal(vm.runInContext('THEME.surface1 === FT_PRO.RGB(27, 21, 14)', f.env.ctx), true);
    assert.ok(f.env.metrics.repaintCount > repaints);
});

test('Every layout uses the FooTuner tab bar and its child panels parse to the end', () => {
    const JS = 'e2292cb46b48cf46aa2cf66fb1201bad';
    const expected = {
        'FooTuner_Pro_x64.fcl': ['receiver_right'],
        'FooTuner_Pro_x64_ESLyric.fcl': ['receiver_right'],
        'FooTuner_Pro_x64_Lyrics.fcl': ['lyrics_left', 'lyrics_right'],
        'FooTuner_Pro_x64_Recordings.fcl': ['recordings_left', 'recordings_right'],
    };
    for (const [file, ids] of Object.entries(expected)) {
        const fcl = fs.readFileSync(path.join(ROOT, 'profile/layouts', file));
        assert.equal(fcl.indexOf(Buffer.from('9867bc5c7fb72649a79f49d9b21b9705', 'hex')), -1, `${file}: no Columns UI tab stack`);
        const found = [];
        for (let at = fcl.indexOf('const FT_TABS = '); at >= 0; at = fcl.indexOf('const FT_TABS = ', at + 1)) {
            const start = fcl.lastIndexOf('{"edgeStyle"', at);
            const end = start + fcl.readUInt32LE(start - 4);
            const script = JSON.parse(fcl.toString('utf8', start, end)).payload.script;
            const def = JSON.parse(script.match(/const FT_TABS = (.*);/)[1]);
            found.push(def.id);
            let o = end;
            assert.deepEqual([fcl.readUInt32LE(o), fcl.readUInt32LE(o + 4), fcl.readUInt32LE(o + 8)], [3, def.tabs.length, 0]);
            o += 12;
            for (const [i, title] of def.tabs.entries()) {
                const guid = fcl.toString('hex', o, o + 16);
                assert.equal(fcl[o + 16], i ? 1 : 0, 'only the first tab starts visible');
                const size = Number(fcl.readBigUInt64LE(o + 47));
                const data = fcl.subarray(o + 55, o + 55 + size);
                // JSplitter drops an inner JSplitter panel without an error unless it also uses version 3
                if (guid === JS) assert.equal(data.subarray(-12).toString('hex'), '030000000000000000000000', title);
                o += 55 + size;
                assert.equal(fcl[o], 1);
                const tl = fcl.readUInt32LE(o + 1);
                assert.equal(fcl.toString('utf8', o + 5, o + 5 + tl), title);
                o += 5 + tl;
                o += 4 + fcl.readUInt32LE(o) + 1;
                assert.equal(fcl.toString('hex', o, o + 8), 'ffffffffffffffff');
                o += 8;
            }
        }
        assert.deepEqual(found, ids, file);
    }
});

test('Lyrics and artist panels end their clipping, so a menu drawn on top is not cut off', () => {
    for (const name of ['lyrics', 'artist']) {
        const env = createProSandbox({ width: 340, height: 600 });
        env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_' + name + '.js'));
        env.sandbox.on_size();
        env.runPaint();
        assert.ok(env.metrics.pushClipCount > 0, name);
        assert.equal(env.metrics.popClipCount, env.metrics.pushClipCount, name);
    }
});

// Radio France sometimes sends a song with every artist field empty ("Hang 'em high", FIP Metal, 2026-12-24)
function blankArtistEnv(step, answers) {
    const asked = [];
    const env = createProSandbox({
        width: 900,
        height: 204,
        tfMap: { '[%path%]': 'https://icecast.radiofrance.fr/fipmetal-hifi.aac', '[%artist%]': '', '[%title%]': 'fipmetal-hifi.aac' },
        httpHandler: (url) => {
            if (url.includes('livemeta/pull/77')) {
                return { status: 200, responseText: JSON.stringify({ levels: [{ position: 0, items: ['s1'] }], steps: { s1: { authors: '', performers: '', ...step } } }) };
            }
            for (const [host, body] of Object.entries(answers)) {
                if (url.includes(host)) { asked.push(host); return { status: 200, responseText: JSON.stringify(body) }; }
            }
            return { status: 404, responseText: '' };
        },
    });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_hero.js'));
    env.sandbox.on_size(900, 204);
    vm.runInContext('identifyNowPlaying(true)', env.ctx);
    const sent = env.metrics.notifyCalls.filter((n) => n.name === 'footuner_identified_track').map((n) => JSON.parse(n.info));
    return { env, asked, sent, artist: vm.runInContext('curTrackArtist', env.ctx), shown: vm.runInContext('curArtist', env.ctx), title: vm.runInContext('curTitle', env.ctx) };
}
const HANG = { title: "Hang 'em high", titreAlbum: 'Conformicide' };

test('A song sent without an artist gets it from the title and album, once per song', () => {
    const r = blankArtistEnv(HANG, {
        'itunes.apple.com/search': { results: [
            { trackName: "Hang 'Em High", collectionName: 'Western Film Theme Songs', artistName: 'Royal Philharmonic' },
            { trackName: "Hang 'Em High", collectionName: 'Conformicide (Deluxe)', artistName: 'Havok' },
        ] },
    });
    assert.equal(r.artist, 'Havok');
    assert.equal(r.title, "Hang 'em high");
    assert.deepEqual(r.sent.map((t) => t.artist), ['Havok'], 'other panels hear about the song once, with its artist');
    const before = r.asked.length;
    vm.runInContext('identifyNowPlaying(false)', r.env.ctx);
    assert.equal(r.asked.length, before, 'the same song is not looked up again');
    assert.equal(vm.runInContext('curTrackArtist', r.env.ctx), 'Havok');
});

test('The artist lookup falls back to Deezer, then to the composer the station named', () => {
    const deezer = blankArtistEnv(HANG, {
        'itunes.apple.com/search': { results: [] },
        'api.deezer.com/search': { data: [{ title: "Hang 'Em High", artist: { name: 'Havok' }, album: { title: 'Conformicide' } }] },
    });
    assert.equal(deezer.artist, 'Havok');
    const composer = blankArtistEnv({ title: 'Chasend', titreAlbum: 'BOF / Renaissance', composers: 'Plaid' }, {});
    assert.equal(composer.artist, 'Plaid');
});

test('A song whose artist stays unknown is never credited to the station', () => {
    const r = blankArtistEnv(HANG, {
        'itunes.apple.com/search': { results: [{ trackName: "Hang 'Em High", collectionName: 'Something Else', artistName: 'Wrong Band' }] },
    });
    assert.equal(r.artist, '');
    assert.equal(r.shown, '');
    assert.equal(r.title, "Hang 'em high");
    assert.deepEqual(r.sent.map((t) => t.artist), ['']);

    const hi = createProSandbox({ width: 340, height: 420 });
    hi.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_history.js'));
    hi.sandbox.on_size(340, 420);
    vm.runInContext('entries = []; rebuildPlayCounts()', hi.ctx);
    hi.sandbox.on_notify_data('footuner_identified_track', JSON.stringify({ artist: '', title: "Hang 'em high", station: 'FIP Metal' }));
    assert.equal(vm.runInContext('entries[0].artist', hi.ctx), '');
    assert.equal(vm.runInContext('entries[0].station', hi.ctx), 'FIP Metal');
    assert.equal(vm.runInContext('logStats.topArtists.length', hi.ctx), 0, 'the station is not counted as an artist');
    assert.equal(vm.runInContext('songLabel(entries[0])', hi.ctx), "Hang 'em high");
    hi.runPaint();
});

test('Radio Browser servers: both lists match and leave out the retired fr1 and nl1', () => {
    const list = (rel) => (fs.readFileSync(path.join(ROOT, rel), 'utf8').match(/https:\/\/\w+\.api\.radio-browser\.info\/'/g) || []).slice(0, 3);
    const a = list('profile/themes/footuner/js/crb.js');
    assert.equal(a.length, 3);
    assert.deepEqual(a, list('profile/themes/footuner/js/pro/footuner_pro_stations.js'));
    assert.ok(!a.some((u) => /\/\/(fr1|nl1)\./.test(u)), a.join(' '));
});

const THEME_JS = 'profile/themes/footuner/js/pro/footuner_pro_theme.js';

test('A better stream must be the same station, the same address and clearly better', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    const pick = (st, results) => {
        const r = vm.runInContext(`JSON.stringify(FT_PRO.pickBetterStream(${JSON.stringify(st)}, ${JSON.stringify(results)}))`, env.ctx);
        return r === 'null' ? '' : JSON.parse(r).url;
    };
    const inter = { name: 'France Inter', url: 'http://icecast.radiofrance.fr/franceinter-midfi.mp3', bitrate: '128', format: 'MP3' };
    const hifi = { name: 'France Inter', url_resolved: 'https://icecast.radiofrance.fr/franceinter-hifi.aac', bitrate: 192, codec: 'AAC' };
    assert.equal(pick(inter, [hifi]), hifi.url_resolved);
    assert.equal(pick(inter, [{ ...hifi, bitrate: 160 }, hifi]), hifi.url_resolved, 'the best one wins');
    assert.equal(pick(inter, [{ ...hifi, name: 'France Info' }]), '', 'another name');
    assert.equal(pick(inter, [{ ...hifi, url_resolved: 'https://icecast.radiofrance.fr/fbparis-hifi.aac' }]), '', 'another stream of the broadcaster');
    assert.equal(pick(inter, [{ ...hifi, url_resolved: 'https://elsewhere.example/franceinter-hifi.aac' }]), '', 'another site');
    assert.equal(pick(inter, [{ ...hifi, bitrate: 96 }]), '', 'not clearly better');
    assert.equal(pick(inter, [{ ...hifi, bitrate: 0 }]), '', 'unknown quality');
    assert.equal(pick(inter, [{ ...hifi, codec: 'AAC,H.264' }]), '', 'video');
    assert.equal(pick(inter, [{ ...hifi, hls: 1 }]), '', 'HLS');
    assert.equal(pick(inter, [{ ...hifi, url_resolved: hifi.url_resolved + '?token=1' }]), '', 'signed link');
    assert.equal(pick(inter, null), '');
    // Digits that are not a bitrate tell stations apart
    const a = { name: 'Mix', url: 'https://x.example/mixtape2', bitrate: '128', format: 'MP3' };
    assert.equal(pick(a, [{ name: 'Mix', url: 'https://x.example/mixtape27', bitrate: 320, codec: 'MP3' }]), '');
    const k = { name: 'KEXP', url: 'https://kexp.example.com/kexp64.aac', bitrate: '64', format: 'AAC' };
    assert.equal(pick(k, [{ name: 'KEXP', url: 'https://kexp.example.com/kexp160.aac', bitrate: 160, codec: 'AAC' }]), '', 'bare station numbers are ambiguous');
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'Other', url: '${hifi.url_resolved}' }])`, env.ctx);
    assert.equal(pick(inter, [hifi]), '', 'already saved');
});

test('A better stream is found after the station starts, used from the next start on, and dropped if it fails', () => {
    const hifi = 'https://icecast.radiofrance.fr/franceinter-hifi.aac';
    const down = 'de1'; // the first server does not answer
    const picked = 'http://icecast.radiofrance.fr/franceinter-midfi.mp3';
    const asked = [];
    const env = createProSandbox({ httpHandler: (url) => {
        asked.push(String(url));
        if (String(url).includes(down)) return { status: 500, responseText: '' };
        return { status: 200, responseText: JSON.stringify([{ name: 'France Inter', url: hifi, bitrate: 192, codec: 'AAC' }]) };
    } });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([]); var got = [];
        var add = (extra) => FT_PRO.addDirectStation(Object.assign({ name: 'France Inter', url: '${picked}', bitrate: '128', format: 'MP3' }, extra), false, s => got.push(s));
        add();`, env.ctx);
    const list = () => JSON.parse(vm.runInContext('JSON.stringify(FT_PRO.loadCatalog(true))', env.ctx));
    const file = () => env.writtenFiles.get(list()[0].m3u8);
    assert.equal(list()[0].url, picked, 'saved and played as picked');
    assert.deepEqual(list()[0].better, { url: hifi, bitrate: '192', format: 'AAC' });
    assert.equal(vm.runInContext('got.length', env.ctx), 1);
    // A second try of the same start keeps its address; the next start uses the better one
    vm.runInContext('FT_PRO.playStation(FT_PRO.loadCatalog(true)[0], true)', env.ctx);
    assert.equal(list()[0].url, picked);
    vm.runInContext(`FT_PRO.playStation({ name: 'France Inter', url: '${picked}' })`, env.ctx);
    assert.equal(list()[0].url, hifi);
    assert.equal(list()[0].bitrate, '192');
    assert.equal(list()[0].better, undefined);
    assert.deepEqual(list()[0].picked, { url: picked, bitrate: '128', format: 'MP3' });
    assert.ok(file().includes(hifi));
    assert.equal(vm.runInContext(`FT_PRO.findStation({ Path: '${picked}' }).name`, env.ctx), 'France Inter', 'the picked address still belongs to the station');
    // A panel that still holds the old address starts the better stream too
    env.metrics.addLocationsAsyncCalls.length = 0;
    vm.runInContext(`FT_PRO.stopPlayback(); { const real = Date.now, t = real(); Date.now = () => t + 16000; FT_PRO.playStation({ name: 'France Inter', url: '${picked}' }); Date.now = real; }`, env.ctx);
    assert.equal(env.metrics.addLocationsAsyncCalls.at(-1).paths[0], list()[0].m3u8, 'the file of the station, which holds the better address');
    // The same station again: no second copy and no second search
    vm.runInContext('add()', env.ctx);
    assert.equal(list().length, 1);
    assert.equal(asked.length, 2);
    // The picked address is the first backup, without a search
    vm.runInContext('var b = null; FT_PRO.findBackupUrl(FT_PRO.loadCatalog(true)[0], u => { b = u; });', env.ctx);
    assert.equal(vm.runInContext('b', env.ctx), picked);
    assert.equal(asked.length, 2);
    vm.runInContext('FT_PRO.keepPicked(FT_PRO.loadCatalog(true)[0])', env.ctx);
    assert.equal(list()[0].url, picked);
    assert.equal(list()[0].bitrate, '128');
    assert.equal(list()[0].picked, undefined);
    assert.ok(file().includes(picked));
    // A station that is already saved, a pasted link and an unknown bitrate are left alone
    vm.runInContext('add()', env.ctx);
    vm.runInContext(`FT_PRO.saveCatalog([]); add({ name: '' }); add({ bitrate: '' });`, env.ctx);
    assert.equal(asked.length, 2);
    assert.equal(list()[0].url, picked);
});

test('Looking for another address never links it to the playlist-file station played last', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'Pls', url: 'https://x.example/a.pls' }]); FT_PRO.playStation(FT_PRO.loadCatalog()[0]);
        var url = FT_PRO.pickBackupUrl({ name: 'Pls', url: 'https://x.example/a.pls' }, [{ name: 'Pls', url: 'https://x.example/live2' }]);`, env.ctx);
    assert.equal(vm.runInContext('url', env.ctx), 'https://x.example/live2');
});

test('A station plays at once while the search for a better stream is still open', () => {
    const env = createProSandbox({ deferAsyncCallbacks: true });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`function on_http_request_done() {} FT_PRO.saveCatalog([]); var got = [];
        FT_PRO.addDirectStation({ name: 'Slow', url: 'http://a.example/slow-128.mp3', bitrate: '128', format: 'MP3' }, true, s => got.push(s.url));`, env.ctx);
    assert.equal(vm.runInContext('got.join()', env.ctx), 'http://a.example/slow-128.mp3');
    assert.equal(env.metrics.addLocationsAsyncCalls.length, 1, 'playback asked for before any answer');
});

test('Header menu row: drawn only when the layout asks for it, and it opens the foobar2000 menus', () => {
    const open = (row, height) => {
        const env = createProSandbox({ width: 1480, height });
        vm.runInContext(`${row ? 'var FT_MENU_ROW = true;' : ''} var menus = [], ran = [];
            fb.CreateMainMenuManager = () => { let n = ''; return { Init(x) { n = x; }, BuildMenu() {}, ExecuteByID(i) { ran.push(n + i); } }; };`, env.ctx);
        env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
        vm.runInContext(`window.CreatePopupMenu = () => ({ AppendMenuItem() {}, AppendTo() {}, TrackPopupMenu(x, y) { menus.push(y); return 5; } });
            on_size(1480, ${height});`, env.ctx);
        return env;
    };
    const zones = (env) => JSON.parse(vm.runInContext('JSON.stringify(FT_HEADER.getLayoutDebug().hitZones)', env.ctx));
    const plain = zones(open(false, 60));
    const env = open(true, 86);
    const all = zones(env);
    const row = all.filter((z) => z.kind === 'menu');
    assert.deepEqual(row.map((z) => z.label), ['File', 'Edit', 'View', 'Playback', 'Library', 'Help']);
    assert.equal(plain.some((z) => z.kind === 'menu'), false);
    // Everything else only moves down by the height of the row
    assert.deepEqual(all.filter((z) => z.kind !== 'menu').map((z) => ({ ...z, y: z.y - 26 })), plain);
    const v = row[2];
    vm.runInContext(`on_mouse_lbtn_down(${v.x + 3}, ${v.y + 3}); on_mouse_lbtn_up(${v.x + 3}, ${v.y + 3});`, env.ctx);
    assert.equal(vm.runInContext('ran.join()', env.ctx), 'View4');
    assert.equal(vm.runInContext('menus.join()', env.ctx), '26');
    // The click that closes a menu on its own title does not open it again
    vm.runInContext(`on_mouse_lbtn_down(${v.x + 3}, ${v.y + 3})`, env.ctx);
    assert.equal(vm.runInContext('ran.length', env.ctx), 1);
});

test('Layouts leave out the grey toolbar, ask for the menu row and name streams', () => {
    for (const f of ['FooTuner_Pro_x64', 'FooTuner_Pro_x64_ESLyric', 'FooTuner_Pro_x64_Lyrics', 'FooTuner_Pro_x64_Recordings']) {
        const b = fs.readFileSync(path.join(ROOT, `profile/layouts/${f}.fcl`));
        assert.equal(b.includes(Buffer.from('50dbe676' + 'e30d' + '304f' + 'a7e493fd628b1401', 'hex')), false, f + ' toolbar');
        assert.ok(b.toString('utf8').includes('const FT_MENU_ROW = true;'), f);
        assert.ok(b.toString('utf8').includes('$if2(%jsplitter_first_played%,%title%)'), f);
    }
});

test('Playlist items that lost their name get the station name, unless two stations share a file name', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'FIP Metal', url: 'https://a.example/fipmetal.aac' }, { name: 'One', url: 'https://b.example/stream' }, { name: 'Two', url: 'https://c.example/stream' },
            { name: 'D', url: 'https://d.example/x' }, { name: 'FIP Electro', url: 'https://e.example/live/8.mp3' }]);
        var named = {};
        var items = [['https://a.example/fipmetal.aac', 'fipmetal.aac', ''], ['https://b.example/stream', 'stream', 'One'], ['https://c.example/stream', 'stream', ''], ['https://d.example/x', 'A Real Name', ''], ['https://e.example/live/8.mp3', 'fipelectro-midfi.mp3', '']]
            .map(([Path, title, was]) => ({ Path, title, was, SetFirstPlayed(n) { named[Path] = n; } }));
        items.Count = items.length;
        plman.FindPlaylist = (n) => n === 'Internet Radio' ? 0 : -1;
        plman.GetPlaylistItems = () => items;
        fb.TitleFormat = () => ({ Eval: () => '', EvalWithMetadb: (h) => [h.title, h.Path.split('/').pop(), h.was].join('\\u0001') });
        FT_PRO.nameRadioItems();`, env.ctx);
    assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(named)', env.ctx)), { 'https://a.example/fipmetal.aac': 'FIP Metal', 'https://b.example/stream': '', 'https://e.example/live/8.mp3': 'FIP Electro' });
});

test('Logo tiles use warm colours in Warm Tube, and no text is smaller than 10 px', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    const hues = (theme) => JSON.parse(vm.runInContext(`FT_PRO.applyThemePreset('${theme}', false);
        JSON.stringify('abcdefghijklmnopqrstuvwxyz'.split('').map(FT_PRO.colorFromString))`, env.ctx));
    for (const c of hues('warm_tube')) assert.ok(((c >> 16) & 255) > (c & 255), 'more red than blue: ' + (c >>> 0).toString(16));
    assert.ok(hues('slate').some((c) => ((c >> 16) & 255) < (c & 255)));
    const dir = path.join(ROOT, 'profile/themes/footuner/js/pro');
    for (const f of fs.readdirSync(dir)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /make(?:Mono)?Font\([89](?:\.\d)?,/, f);
});

test('The header names a stream that has just played, also when another panel added the station', () => {
    const env = createProSandbox({ width: 1480, height: 86 });
    env.sandbox.include(path.join(ROOT, 'profile/themes/footuner/js/pro/footuner_pro_header.js'));
    vm.runInContext(`FT_PRO.saveCatalog([]); var named = '';
        var item = { Path: 'https://a.example/new.aac', SetFirstPlayed(n) { named = n; } };
        plman.FindPlaylist = (n) => n === 'Internet Radio' ? 0 : -1;
        plman.GetPlaylistItems = () => Object.assign([item], { Count: 1 });
        fb.TitleFormat = () => ({ Eval: () => '', EvalWithMetadb: () => 'new.aac\\u0001new.aac\\u0001' });`, env.ctx);
    const file = [...env.writtenFiles.keys()].find((k) => k.endsWith('stations_catalog.json'));
    env.writtenFiles.set(file, JSON.stringify({ version: 2, stations: [{ name: 'New One', url: 'https://a.example/new.aac' }] }));
    const before = new Set(env.metrics.activeTimeouts.keys());
    vm.runInContext(`on_notify_data('footuner_reload_stations', '1'); { const h = Object.assign([item], { Count: 1 }); on_metadb_changed(h, true); on_metadb_changed(h, false); on_metadb_changed(h, false); }`, env.ctx);
    const added = [...env.metrics.activeTimeouts].filter(([id]) => !before.has(id));
    assert.equal(added.length, 1, 'one check for a burst of changes, none for its own');
    added[0][1].fn();
    assert.equal(vm.runInContext('named', env.ctx), 'New One');
});

const PRO_JS = (n) => path.join(ROOT, `profile/themes/footuner/js/pro/footuner_pro_${n}.js`);
const failSaves = (env) => vm.runInContext(`utils.WriteTextFile = () => false; ActiveXObject = function () { throw new Error('disk'); };`, env.ctx);

test('Stations whose addresses differ only in upper and lower case stay apart', () => {
    const items = [{ Path: 'https://radio.example/ROCK' }, { Path: 'https://radio.example/rock' }];
    const env = createProSandbox({ playlists: [{ name: 'Internet Radio', items }] });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'Big', url: 'https://radio.example/ROCK', m3u8: 'D:\\\\X\\\\Big.m3u8' }, { name: 'Small', url: 'https://radio.example/rock' }]);
        FT_PRO.playStation(FT_PRO.loadCatalog()[1]);`, env.ctx);
    assert.equal(env.metrics.execDefaultActionCalls[0].itemIdx, 1);
    const name = (p) => vm.runInContext(`FT_PRO.findStation({ Path: ${JSON.stringify(p)} }).name`, env.ctx);
    assert.equal(name('https://radio.example/ROCK'), 'Big');
    assert.equal(name('http://RADIO.example/rock/'), 'Small', 'the host has no case');
    assert.equal(name('d:\\x\\big.M3U8'), 'Big', 'nor do Windows files');
    assert.equal(vm.runInContext(`FT_PRO.addDirectStationsBulk(['https://radio.example/Rock']).added`, env.ctx), 1);
});

test('A failed save is reported, and nothing claims the stations were added', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'Old', url: 'https://old.example/x' }]); var got = [];`, env.ctx);
    failSaves(env);
    vm.runInContext(`FT_PRO.addDirectStation({ name: 'New', url: 'https://new.example/x' }, true, s => got.push(s));`, env.ctx);
    assert.equal(vm.runInContext('got.length === 1 && got[0] === null', env.ctx), true);
    assert.equal(env.metrics.addLocationsAsyncCalls.length, 1, 'it still plays');
    assert.ok(env.metrics.notifyCalls.some((c) => c.name === 'notify' && /could not save/i.test(c.info)));
    const bulk = JSON.parse(vm.runInContext(`JSON.stringify(FT_PRO.addDirectStationsBulk(['https://a.example/1', 'https://a.example/2']))`, env.ctx));
    assert.equal(bulk.added, 0);
    assert.equal(bulk.failed, true);
    assert.equal(vm.runInContext('FT_PRO.addStationPack().ok', env.ctx), false);
    assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(FT_PRO.loadCatalog().map(s => s.name))', env.ctx)), ['Old']);
});

test('Presets: every slot can be reached at any width, a full dock is not overwritten, a failed save is undone', () => {
    for (const w of [200, 320, 400, 480, 500, 800, 1480]) {
        const env = createProSandbox({ width: w, height: 118 });
        env.sandbox.include(PRO_JS('presets'));
        const n = vm.runInContext(`on_size(${w}, 118); var seen = new Set();
            for (let i = 0; i < 100; i++) { slotZones.forEach(z => seen.add(z.slotIndex)); const b = bankZones[1]; on_mouse_lbtn_down(b.x + 1, b.y + 1); on_mouse_lbtn_up(b.x + 1, b.y + 1); } seen.size`, env.ctx);
        assert.equal(n, 100, w + ' px');
    }
    const env = createProSandbox({ width: 1480, height: 118 });
    env.sandbox.include(PRO_JS('presets'));
    const pin = `on_notify_data('footuner_pin_preset', JSON.stringify({ name: 'New', url: 'https://new.example/x' }));`;
    vm.runInContext(`for (let i = 0; i < 100; i++) presets[i] = { name: 'P' + i, url: 'https://p.example/' + i }; ${pin}`, env.ctx);
    assert.equal(vm.runInContext(`presets.some(p => p.name === 'New')`, env.ctx), false);
    assert.ok(env.metrics.notifyCalls.some((c) => c.name === 'notify' && /presets are in use/i.test(c.info)));
    vm.runInContext('presets[40] = null', env.ctx);
    failSaves(env);
    vm.runInContext(pin, env.ctx);
    assert.equal(vm.runInContext('presets[40]', env.ctx), null);
    assert.ok(env.metrics.notifyCalls.some((c) => c.name === 'notify' && /could not save/i.test(c.info)));
});

test('Presets follow their station when its address changes', () => {
    const env = createProSandbox({ width: 1480, height: 118 });
    env.sandbox.include(PRO_JS('presets'));
    vm.runInContext(`presets.fill(null); presets[0] = { name: 'Mine', url: 'https://a.example/live-lofi.mp3', m3u8: 'D:\\\\a.m3u8', logo: '' };
        FT_PRO.saveCatalog([{ name: 'A', url: 'https://a.example/live-hifi.aac', m3u8: 'D:\\\\a.m3u8', logo: '' }]); on_notify_data('footuner_reload_stations', '1');`, env.ctx);
    assert.equal(vm.runInContext('presets[0].url', env.ctx), 'https://a.example/live-hifi.aac');
    assert.equal(vm.runInContext('presets[0].name', env.ctx), 'Mine');
});

test('A click acts on the row that was pressed, even if the list moves before the button is released', () => {
    const st = createProSandbox({ width: 365, height: 573 });
    st.sandbox.include(PRO_JS('stations'));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'New', url: 'https://n.example/x' }, { name: 'Wanted', url: 'https://w.example/x' }, { name: 'Other', url: 'https://o.example/x' }]);
        on_size(365, 573); reloadStations(true); filteredStations = allStations.slice(1); rebuildDisplayRows();
        var y = HEADER_H + displayRows[0].y + 10; on_mouse_lbtn_down(60, y);
        filteredStations = allStations.slice(); rebuildDisplayRows(); on_mouse_lbtn_up(60, y);`, st.ctx);
    assert.equal(st.metrics.addLocationsAsyncCalls.length, 1);
    assert.match(String(st.metrics.addLocationsAsyncCalls[0].paths[0]), /w\.example/);
    vm.runInContext(`on_mouse_lbtn_down(60, y); on_mouse_lbtn_up(60, HEADER_H + displayRows[2].y + 10)`, st.ctx);
    assert.equal(st.metrics.addLocationsAsyncCalls.length, 1, 'released on another row');

    const hi = createProSandbox({ width: 340, height: 420 });
    hi.sandbox.include(PRO_JS('history'));
    vm.runInContext(`on_size(340, 420); var copied = ''; utils.SetClipboardText = t => { copied = t; };
        entries = [{ time: '10:00', artist: 'A', title: 'Wanted', station: 'S' }]; rebuildPlayCounts();
        on_mouse_lbtn_down(40, LIST_TOP + 10); entries.unshift({ time: '10:03', artist: 'B', title: 'Newer', station: 'S' }); on_mouse_lbtn_up(40, LIST_TOP + 10);`, hi.ctx);
    assert.match(vm.runInContext('copied', hi.ctx), /Wanted/);
});

test('Stream names: a change to local music files does not go through the radio playlists', () => {
    const env = createProSandbox({ width: 1480, height: 86 });
    env.sandbox.include(PRO_JS('header'));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'One', url: 'https://a.example/one.aac' }]);
        fb.TitleFormat = () => ({ Eval: () => '', EvalWithMetadb: (h) => h.text });
        var timers = 0; setTimeout = () => { timers++; return timers; };
        var change = (Path, text) => { namesTimer = null; timers = 0; on_metadb_changed(Object.assign([{ Path, text }], { Count: 1 }), false); return timers; };`, env.ctx);
    const change = (p, t) => vm.runInContext(`change(${JSON.stringify(p)}, ${JSON.stringify(t)})`, env.ctx);
    assert.equal(change('D:\\Music\\song.mp3', 'song.mp3\u0001song.mp3\u0001'), 0, 'local file');
    assert.equal(change('https://a.example/one.aac', 'One\u0001one.aac\u0001'), 0, 'has a real name');
    assert.equal(change('https://a.example/one.aac', 'one.aac\u0001one.aac\u0001One'), 0, 'already named');
    assert.equal(change('https://a.example/one.aac', 'one.aac\u0001one.aac\u0001'), 1);
});

test('The main menu opens every station directory, also when its button does not fit', () => {
    const env = createProSandbox({ width: 640, height: 86, dpi: 144 });
    env.sandbox.include(PRO_JS('header'));
    vm.runInContext(`on_size(640, 86); var items = [], pick = null, opened = [];
        FT_MENU.create = () => ({ AppendMenuItem(f, id, t) { items.push({ id, t }); }, AppendTo() {} });
        FT_MENU.show = (m, x, y, t, cb) => { pick = cb; }; setTimeout = (fn) => { fn(); return 1; };
        on_mouse_rbtn_up(5, 5); ensureDirModulesLoaded();
        crb_main_menu = () => opened.push('RadioBrowser'); tunein_main_menu = () => opened.push('TuneIn');
        live365_main_menu = () => opened.push('Live365'); icecast_main_menu = () => opened.push('Icecast');`, env.ctx);
    for (const name of ['RadioBrowser', 'TuneIn', 'Live365', 'Icecast']) {
        const id = vm.runInContext(`(items.find(i => i.t === '${name}') || {}).id`, env.ctx);
        assert.ok(id, name);
        vm.runInContext(`pick(${id})`, env.ctx);
    }
    assert.equal(vm.runInContext('opened.join()', env.ctx), 'RadioBrowser,TuneIn,Live365,Icecast');
});

test('Stream names: one changed stream is named without going through the playlists again', () => {
    const items = Array.from({ length: 500 }, (_, i) => ({ Path: `https://s.example/${i}.aac`, title: 'Real ' + i }));
    items.push({ Path: 'https://b.example/live.aac', title: 'live.aac' });
    const env = createProSandbox({ playlists: [{ name: 'Internet Radio', items }] });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'One', url: 'https://a.example/one.aac' }, { name: 'B', url: 'https://b.example/live.aac' }, { name: 'C', url: 'https://c.example/live.aac' }]);
        var evals = 0, stored = {}, named = {}; // JSplitter stores the text per title
        fb.TitleFormat = () => ({ Eval: () => '', EvalWithMetadb: (h) => { evals++; const f = h.Path.split('/').pop(); return [h.title, f, stored[h.title] || ''].join('\\u0001'); } });
        var item = (Path) => ({ Path, title: Path.split('/').pop(), SetFirstPlayed(n) { stored[this.title] = named[Path] = n; } });
        plman.GetPlaylistItems(0)[500].SetFirstPlayed = (n) => { stored['live.aac'] = named.b = n; };
        FT_PRO.nameRadioItems(); var first = evals; evals = 0;
        var change = (h) => FT_PRO.nameRadioItems(FT_PRO.unnamedStreams(Object.assign([h], { Count: 1 })));
        var one = item('https://a.example/one.aac'); change(one);`, env.ctx);
    assert.equal(vm.runInContext('named.b', env.ctx), 'B');
    assert.equal(vm.runInContext(`named['https://a.example/one.aac']`, env.ctx), 'One');
    assert.ok(vm.runInContext('evals', env.ctx) <= 2, 'only the changed item is read');
    vm.runInContext(`change(item('https://c.example/live.aac'))`, env.ctx);
    assert.equal(vm.runInContext(`named['https://c.example/live.aac']`, env.ctx), '', 'two stations share this file name');
});

test('10,000 stations: typing and preset matching stay fast', () => {
    const st = createProSandbox({ width: 365, height: 573 });
    st.sandbox.include(PRO_JS('stations'));
    const ms = (env, code) => { const t = performance.now(); vm.runInContext(code, env.ctx); return performance.now() - t; };
    vm.runInContext(`allStations = Array.from({ length: 10000 }, (_, i) => ({ name: 'Radio ' + i, url: 'https://s' + i + '.example/Live', genre: 'Pop' })); on_size(365, 573);
        for (let i = 0; i < 400; i++) rememberLive(liveKeyFor(allStations[i].url), 'Song ' + i, Date.now());`, st.ctx);
    const pr = createProSandbox({ width: 1480, height: 118 });
    pr.sandbox.include(PRO_JS('presets'));
    vm.runInContext(`var cat = Array.from({ length: 10000 }, (_, i) => ({ name: 'R' + i, url: 'https://s' + i + '.example/Live', logo: 'new' }));
        for (let i = 0; i < 100; i++) presets[i] = { name: 'P', url: cat[9999 - i].url, logo: 'old' }; FT_PRO.saveCatalog(cat);`, pr.ctx);
    // Far above the few milliseconds they need, so a busy computer does not fail the test
    assert.ok(ms(st, `filterQuery = 'song 39'; applyFilter()`) < 500);
    assert.equal(vm.runInContext('filteredStations.length', st.ctx), 11);
    assert.ok(ms(pr, 'syncPresetLogos(false)') < 500, 'preset matching');
    assert.equal(vm.runInContext(`presets.every(p => p.logo === 'new')`, pr.ctx), true);
});

test('SCAN keeps to the stations a search shows; a song search and "scan all" cover the whole list', () => {
    const { env, run } = scanFixture(Array.from({ length: 100 }, (_, i) => 'https://radio' + i + '.example/live'));
    const asked = () => env.metrics.httpAsyncCalls.map((c) => c.url.match(/radio(\d+)/)[1]).join();
    run(`setQuery('Radio 99')`);
    assert.equal(run('scanLiveDial()'), 1);
    assert.equal(asked(), '99');
    run('stopScan(false)');
    assert.equal(run('scanLiveDial(true)'), 100, 'scan all');
    run('stopScan(false)');
    run(`setQuery('nude')`);
    assert.equal(run('scanLiveDial()'), 24, 'no station has this name: it is a song');
    run('stopScan(false)');
    // Cancelling before any reply leaves this batch unfinished, even if a cached song matches
    run(`rememberLive(liveKeyFor(allStations[3].url), 'Radiohead - Nude', Date.now()); applyFilter()`);
    env.metrics.httpAsyncCalls.length = 0;
    assert.equal(run('scanLiveDial()'), 24);
    assert.equal(asked(), '0,1,2,3');
    run('stopScan(false)');
});

test('A new search starts at the top; a song update keeps the scroll position', () => {
    const { env, run } = scanFixture(Array.from({ length: 300 }, (_, i) => 'https://radio' + i + '.example/live'));
    run('scrollY = 3000; applyFilter()');
    assert.equal(run('scrollY'), 3000, 'an update in the background');
    run('setSearchFocus(true)');
    env.sandbox.on_char('r'.charCodeAt(0));
    assert.equal(run('filterQuery'), 'r');
    assert.equal(run('scrollY'), 0);
    run('scrollY = 3000');
    env.sandbox.on_key_down(8);
    assert.equal(run('scrollY'), 0);
});

test('Presets: resizing keeps the same presets in view, and the keyboard reaches and plays them', () => {
    const env = createProSandbox({ width: 1280, height: 118 });
    env.sandbox.include(PRO_JS('presets'));
    const run = (c) => vm.runInContext(c, env.ctx);
    const shown = () => run('slotZones.map(z => z.slotIndex + 1).join()').split(',').map(Number);
    run(`on_size(1280, 118); for (let i = 0; i < 100; i++) presets[i] = { name: 'P' + i, url: 'https://p.example/' + i };`);
    const next = () => run('{ const b = bankZones[1]; on_mouse_lbtn_down(b.x + 1, b.y + 1); on_mouse_lbtn_up(b.x + 1, b.y + 1); }');
    for (let i = 0; i < 4; i++) next();
    const first = shown()[0];
    for (const w of [480, 700, 320]) { run(`on_size(${w}, 118)`); assert.ok(shown().includes(first), `${first} at ${w} px, got ${shown()}`); }
    run('on_size(1280, 118)');
    assert.equal(shown()[0], first, 'back to the same page');
    const key = (k) => run(`on_key_down(${k})`);
    run('on_focus(true)');
    key(36); // Home
    assert.equal(shown()[0], 1);
    for (let i = 0; i < 14; i++) key(39);
    assert.ok(shown().includes(15), 'the page follows');
    key(13);
    assert.equal(env.metrics.addLocationsAsyncCalls.at(-1).paths[0], 'https://p.example/14');
    key(35);
    assert.ok(shown().includes(100));
    env.runPaint();
});

test('A station file that cannot be written never points to another address than the catalog', () => {
    const env = createProSandbox({});
    env.sandbox.include(path.join(ROOT, THEME_JS));
    vm.runInContext(`var write = utils.WriteTextFile; utils.WriteTextFile = (p, ...a) => /direct/.test(p) ? false : write(p, ...a);
        FT_PRO.saveCatalog([]); FT_PRO.addDirectStation({ name: 'A', url: 'https://a.example/x' }, false);`, env.ctx);
    const st = () => JSON.parse(vm.runInContext('JSON.stringify(FT_PRO.loadCatalog(true)[0])', env.ctx));
    assert.equal(st().m3u8, '');
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'A', url: 'https://a.example/live-lofi.mp3', bitrate: '128', format: 'MP3', m3u8: 'D:\\\\direct\\\\a.m3u8', better: { url: 'https://a.example/live-hifi.aac', bitrate: '192', format: 'AAC' } }]);
        FT_PRO.playStation(FT_PRO.loadCatalog()[0]);`, env.ctx);
    assert.equal(st().url, 'https://a.example/live-hifi.aac');
    assert.equal(st().m3u8, '', 'plays the address itself');
    vm.runInContext(`FT_PRO.saveCatalog([{ ...FT_PRO.loadCatalog()[0], m3u8: 'D:\\\\direct\\\\a.m3u8' }]); FT_PRO.keepPicked(FT_PRO.loadCatalog()[0]);`, env.ctx);
    assert.equal(st().url, 'https://a.example/live-lofi.mp3');
    assert.equal(st().m3u8, '');
});

test('A stream that goes silent without ending is connected again, a few times at most', () => {
    const { env, p, run, playing } = backupFixture([{ Path: 'http://a.example/1' }]);
    const starts = () => env.metrics.execDefaultActionCalls.length;
    const wait = () => { const id = run('stallTimer'); const t = env.metrics.activeTimeouts.get(id); env.metrics.activeTimeouts.delete(id); t.fn(); };
    playing('http://a.example/1');
    p.on_playback_time(2);
    const first = run('stallTimer');
    p.on_playback_time(3);
    assert.notEqual(run('stallTimer'), first, 'each second of sound starts the wait again');
    assert.equal(env.metrics.activeTimeouts.has(first), false);
    for (let i = 1; i <= 3; i++) {
        wait();
        assert.equal(starts(), i, 'connects again');
        assert.ok(run('tune && tune.state'), 'and says so');
        p.on_playback_starting();
        playing('http://a.example/1');
        p.on_playback_time(2);
    }
    wait();
    assert.equal(starts(), 3, 'not forever');
    assert.equal(run('tune.state'), 'Connection failed');
    p.on_playback_time(9);
    assert.equal(run('tune'), null, 'sound came back on its own');
    // An hour of good sound gives it a new set of tries
    run('connectedAt = Date.now() - 3600000');
    wait();
    assert.equal(starts(), 4);
    p.on_script_unload();
    assert.equal(run('stallTimer'), null);
});

test('A pause, a stop, a file and a switched-off reconnect are never taken for a silent stream', () => {
    const { p, run, playing } = backupFixture([{ Path: 'http://a.example/1' }]);
    playing('http://a.example/1');
    p.on_playback_time(2);
    p.fb.IsPaused = true;
    p.on_playback_pause(true);
    assert.equal(run('stallTimer'), null, 'paused');
    p.fb.IsPaused = false;
    p.on_playback_pause(false);
    assert.notEqual(run('stallTimer'), null);
    p.on_playback_stop(0);
    assert.equal(run('stallTimer'), null, 'stopped');
    run('liveRadioTrack = false');
    p.on_playback_time(5);
    assert.equal(run('stallTimer'), null, 'a file');
    run('liveRadioTrack = true; autoReconnect = false');
    p.on_playback_time(5);
    assert.equal(run('stallTimer'), null, 'switched off');
});

test('A stream that is announced but never gives sound gets the next try', () => {
    const { env, p, run, playing, lookups } = backupFixture([{ Path: 'http://a.example/1' }]);
    run('playStation(FT_PRO.loadCatalog()[0])');
    p.on_playback_starting();
    playing('http://a.example/1');
    const id = run('stallTimer');
    env.metrics.activeTimeouts.get(id).fn();
    assert.equal(run('tune.state'), 'Trying again');
    run('nextTry()');
    assert.equal(lookups(), 1, 'and looks for a backup address');
    p.on_script_unload();
});

test('Station list: a name that does not fit is shown in full as a tooltip', () => {
    const env = createProSandbox({ width: 365, height: 573 });
    env.sandbox.include(PRO_JS('stations'));
    vm.runInContext(`var tip = { Text: '', on: false, Activate() { this.on = true; }, Deactivate() { this.on = false; } }; window.CreateTooltip = () => tip;
        allStations = [{ name: 'Short', url: 'https://a.example/x' }, { name: 'A very long station name that can never fit in this narrow list', url: 'https://b.example/x' }];
        on_size(365, 573); applyFilter(); var at = (i) => HEADER_H + displayRows[i].y + 20;`, env.ctx);
    env.runPaint();
    const over = (i) => vm.runInContext(`on_mouse_move(60, at(${i})); tip.on ? tip.Text : ''`, env.ctx);
    assert.equal(over(0), '');
    assert.match(over(1), /^A very long station name that can never fit/);
    assert.equal(over(0), '');
    over(1);
    assert.equal(vm.runInContext('on_mouse_leave(); tip.on', env.ctx), false);
});

test('Switching back and forth between new stations opens each address once, and the last one plays', () => {
    const env = createProSandbox({ playlists: [{ name: 'Internet Radio', items: [] }] });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    const asked = [];
    env.sandbox.fb.AddLocationsAsync = (paths) => { asked.push(paths[0]); return asked.length; };
    vm.runInContext(`var a = { name: 'A', url: 'https://a.example/x' }, b = { name: 'B', url: 'https://b.example/x' };
        FT_PRO.saveCatalog([a, b]); for (let i = 0; i < 20; i++) { FT_PRO.playStation(a); FT_PRO.playStation(b); }`, env.ctx);
    assert.deepEqual(asked, ['https://a.example/x', 'https://b.example/x']);
    const added = (id, url) => vm.runInContext(`FT_PRO.handleLocationsAdded(${id}, Object.assign([{ Path: '${url}' }], { Count: 1 }))`, env.ctx);
    added(1, 'https://a.example/x');
    assert.equal(env.metrics.execDefaultActionCalls.length, 0, 'A was left again');
    added(2, 'https://b.example/x');
    assert.equal(env.metrics.execDefaultActionCalls.length, 1);
    // A retry opens the address again
    vm.runInContext(`FT_PRO.saveCatalog([{ name: 'C', url: 'https://c.example/x' }]); var c = FT_PRO.loadCatalog()[0]; FT_PRO.playStation(c); FT_PRO.playStation(c, true);`, env.ctx);
    assert.equal(asked.filter((u) => u.includes('c.example')).length, 2);
});

test('Redrawing a panel reuses its picture: new bitmaps are only freed when the script engine gets to it', () => {
    const env = createProSandbox({ width: 365, height: 573 });
    env.sandbox.include(path.join(ROOT, THEME_JS));
    const r = JSON.parse(vm.runInContext(`(() => {
        let images = 0, raws = 0, blits = 0, draws = 0, base = 0;
        gdi.CreateImage = (w, h) => { images++; return { Width: w, Height: h, GetGraphics: () => ({}), ReleaseGraphics() {}, CreateRawBitmap: () => { raws++; return { raw: true }; } }; };
        const gr = { GdiDrawBitmap() { blits++; }, DrawImage() { draws++; }, SetInterpolationMode() {} };
        const cache = FT_PRO.createPaintCache(() => { base++; });
        for (let i = 0; i < 50; i++) { cache.invalidate(); cache.paint(gr, 365, 573); }
        const changing = { images, raws, draws, base };
        for (let i = 0; i < 50; i++) cache.paint(gr, 365, 573); // the mouse moves over an unchanged panel
        const still = { images, raws, blits, base };
        cache.paint(gr, 400, 573);
        return JSON.stringify({ changing, still, resized: images });
    })()`, env.ctx));
    assert.deepEqual(r.changing, { images: 1, raws: 0, draws: 50, base: 50 });
    assert.deepEqual(r.still, { images: 1, raws: 1, blits: 50, base: 50 });
    assert.equal(r.resized, 2);
});

test('Portable setup bundles tracked files and validates extraction without launching', {skip:process.platform !== 'win32'}, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ft bundle '));
  try {
    execFileSync('powershell', ['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(ROOT,'tools','build_release.ps1'),'-OutDir',out,'-Version','HEAD'], {timeout:120000});
    assert.match(fs.readFileSync(path.join(out,'SHA256SUMS.txt'),'utf8'), /FooTuner-Setup\.exe/);
  } finally { fs.rmSync(out, {recursive:true, force:true, maxRetries:5}); }
});

test('Repair without network preserves station files and only requires the two core components', {skip:process.platform !== 'win32'}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft upgrade '));
  try {
    const write = (rel, value) => {
      const file = path.join(dir,rel);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,value);
    };
    // Real x64 PE headers for installer checks only. Never launch the stand-ins.
    const native = fs.readFileSync(path.join(process.env.SystemRoot,'System32','where.exe'));
    write('foobar2000.exe',native);
    write('portable_mode_enabled','');
    for (const id of ['foo_ui_columns','foo_uie_jsplitter'])
      write('profile/user-components-x64/'+id+'/'+id+'.dll',native);
    const files = ['user-data/settings.ini','user-data/stations/stations_catalog.json','user-data/stations/quickpresets_pro.json','profile/config.sqlite'];
    for (const file of files) write(file,'preserve me');
    const args = ['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(ROOT,'install.ps1'),'-NonInteractive','-SkipDownloads','-SkipImport','-TargetDir',dir];
    const ps = (...extra) => execFileSync('powershell',args.concat(extra),{encoding:'utf8',timeout:60000,stdio:'pipe'});
    ps();
    assert.ok(fs.existsSync(path.join(dir,'profile/themes/footuner/js/pro/footuner_pro_theme.js')));
    assert.ok(!fs.existsSync(path.join(dir,'FooTuner.files.json')));
    for (const file of files) assert.equal(fs.readFileSync(path.join(dir,file),'utf8'),'preserve me');
    for(const name of fs.readdirSync(path.join(ROOT,'profile/layouts')).filter(n=>/^FooTuner_.*\.fcl$/i.test(n))){
        assert.ok(fs.existsSync(path.join(dir,'profile/layouts',name)), 'installed layout '+name);
    }
    // Force a late layout-copy error after the old script has been replaced.
    const rel='profile/themes/footuner/js/pro/footuner_pro_theme.js';
    const layout=path.join(dir,'profile/layouts/FooTuner_Pro_x64.fcl');
    write(rel,'previous installed script');
    fs.unlinkSync(layout);
    fs.mkdirSync(layout);
    assert.throws(()=>ps(),e=>e.status===1);
    assert.equal(fs.readFileSync(path.join(dir,rel),'utf8'),'previous installed script');
    for (const file of files) assert.equal(fs.readFileSync(path.join(dir,file),'utf8'),'preserve me');
    fs.rmdirSync(layout);
    const inv='profile/user-components-x64/foo_uie_jsplitter/.footuner-files.json';
    const hash=createHash('sha256').update(native).digest('hex');
    write(inv,JSON.stringify([{path:'foo_uie_jsplitter.dll',sha256:hash}]));
    ps();
    write(inv,JSON.stringify([{path:'foo_uie_jsplitter.dll',sha256:'0'.repeat(64)}]));
    assert.throws(()=>ps(),e=>e.status===1 && /MISSING.*JSplitter/.test(e.stdout));
    write(inv,'[{"path":"missing.dll"}]');
    assert.throws(()=>ps(),e=>e.status===1 && /MISSING.*JSplitter/.test(e.stdout));
  } finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
});

test('Uninstall preview leaves settings, untracked files and modified files behind', {skip:process.platform !== 'win32'}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ft ownership '));
  try {
    const files = ['foobar2000.exe','modified.txt','profile/config.sqlite','user-data/stations/quickpresets_pro.json','portable_mode_enabled','personal.txt'];
    const records = files.map(rel=>{
      const dst = path.join(dir,rel);
      fs.mkdirSync(path.dirname(dst),{recursive:true});
      fs.writeFileSync(dst,rel==='modified.txt'?'changed':'original');
      return {path:rel.replaceAll('/','\\'),hash:createHash('sha256').update('original').digest('hex')};
    });
    fs.writeFileSync(path.join(dir,'FooTuner.files.json'),JSON.stringify({root:dir,id:'a'.repeat(32),files:records.slice(0,-1)}));
    const result = execFileSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(ROOT,'tools','portable_maintenance.ps1'),'-Directory',dir,'-Preview'],{encoding:'utf8'});
    assert.equal(fs.realpathSync.native(result.trim()),fs.realpathSync.native(path.join(dir,'foobar2000.exe')));
    for (const rel of files) assert.ok(fs.existsSync(path.join(dir,rel)));
  } finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
});

test('A rejected temp write never publishes a stale file', () => {
    const e=createProSandbox(); e.sandbox.include(path.join(ROOT,THEME_JS));
    const file=dataFile(e,'stations_catalog.json');
    e.writtenFiles.set(file,'current'); e.writtenFiles.set(file+'.tmp','stale');
    e.sandbox.utils.WriteTextFile=()=>false;
    assert.equal(vm.runInContext('FT_PRO',e.ctx).saveJsonFile(file,'new'),false);
    assert.equal(e.writtenFiles.get(file),'current');
});
test('A failed fallback save puts the playlist back and sends no reload', () => {
    const e=createProSandbox(); e.sandbox.include(path.join(ROOT,THEME_JS));
    const p=vm.runInContext('FT_PRO',e.ctx);
    const station={url:'https://r.example/new',name:'FM',m3u8:dataFile(e,'x.m3u8'),picked:{url:'https://r.example/old'}};
    assert.ok(p.saveCatalog([station]));
    const write=e.sandbox.utils.WriteTextFile;
    e.sandbox.utils.WriteTextFile=(f,...args)=>f===station.m3u8 && write(f,...args);
    e.metrics.notifyCalls.length=0;
    p.keepPicked(station);
    assert.ok(e.writtenFiles.get(station.m3u8).includes(station.url));
    assert.ok(!e.metrics.notifyCalls.some(c=>c.name==='footuner_reload_stations'));
});
test('Automatic preset sync keeps the saved logo on write failure',()=>{
    const e=createProSandbox(); e.sandbox.include(PRO_JS('presets'));
    vm.runInContext("presets[0]={url:'https://r.example/a',logo:'old'}; FT_PRO.saveCatalog([{...presets[0],logo:'new'}])",e.ctx);
    e.sandbox.utils.WriteTextFile=()=>false;
    assert.equal(vm.runInContext('syncPresetLogos(true);presets[0].logo',e.ctx),'old');
    assert.ok(e.metrics.notifyCalls.some(c=>c.name==='notify'));
});
test('Both directory replies count regardless of response order',()=>{
    for(const pair of [[0,320],[192,320],[320,192],[320,0]]) {
        const e=createProSandbox({httpHandler:()=>{const bitrate=pair.shift();return {status:200,responseText:JSON.stringify(bitrate?[{name:'FM',url:'https://r.example/live-'+bitrate+'.mp3',codec:'MP3',bitrate}]:[])};}});
        e.sandbox.include(path.join(ROOT,THEME_JS));
        vm.runInContext("FT_PRO.saveCatalog([]);FT_PRO.addDirectStation({name:'FM',url:'https://r.example/live-128.mp3',format:'MP3',bitrate:'128'},false,()=>{})",e.ctx);
        assert.equal(vm.runInContext('FT_PRO.loadCatalog(true)[0].better.bitrate',e.ctx),'320');
    }
});
test('Resume retries outstanding requests, including out of order replies',()=>{
    const {env,run,reply}=scanFixture(Array.from({length:25},(_,i)=>'https://s'+i+'.example/live'));
    run('scanLiveDial()'); reply(2,{artist:'A',title:'B'});
    run('stopScan(false)');env.metrics.httpAsyncCalls.length=0;
    assert.equal(run('scanLiveDial()'),23);
    assert.deepEqual(env.metrics.httpAsyncCalls.map(c=>c.url.split('.')[0]),['https://s0','https://s1','https://s3','https://s4']);
});
test('History Spotify opens a known track, searches older songs and follows the pressed entry',()=>{
    for(const width of [210,340,520]){
        const e=createProSandbox({width,height:420,enableUtilsRun:true});
        e.sandbox.include(PRO_JS('history'));e.sandbox.on_size(width,420);
        const run=code=>vm.runInContext(code,e.ctx);
        const add=(title,spotifyUrl)=>e.sandbox.on_notify_data('footuner_identified_track',JSON.stringify({artist:'Rush',title,spotifyUrl}));
        const hit=()=>{const r=run('getRowMetrics(0).spRect');assert.ok(r && r.x>=0 && r.x+r.w<=width);return [r.x+2,r.y+2];};
        const url='https://open.spotify.com/track/0123456789ABCDEFGHIJKL';
        add('Time',url); e.runPaint();
        assert.ok(e.drawnTexts.some(t=>t==='SP'||t==='Spotify'));
        const xy=hit(); e.sandbox.on_mouse_lbtn_down(...xy);add('Next','https://example.org/fake');e.sandbox.on_mouse_lbtn_up(...xy);
        assert.equal(e.metrics.utilsRunCalls.at(-1),url);
        e.sandbox.on_mouse_lbtn_down(...hit());e.sandbox.on_mouse_lbtn_up(...hit());
        assert.equal(e.metrics.utilsRunCalls.at(-1),'https://open.spotify.com/search/Rush%20Next');
    }
});

test('Shazam track links accept only Spotify track identifiers', {skip:process.platform!=='win32'},()=>{
    const helper=path.join(ROOT,'profile/themes/footuner/tools/shazam_id.py');
    const code=[
        'import runpy,sys',
        'extract=runpy.run_path(sys.argv[1])["spotify_track_url"]',
        'key="0123456789ABCDEFGHIJKL"',
        'assert extract({"hub":{"providers":[{"actions":[{"uri":"spotify:track:"+key}]}]}})=="https://open.spotify.com/track/"+key',
        'assert not extract({"hub":{"uri":"spotify:search:artist"}})',
        'assert not extract({"spotifyUrl":"https://example.org/track/"+key})',
    ].join('\n');
    execFileSync('python',['-c',code,helper]);
});

test('Upgrades preserve channel identity across case, query, port and numeric station names',()=>{
    const e=createProSandbox(); e.sandbox.include(path.join(ROOT,THEME_JS));
    const p=vm.runInContext('FT_PRO',e.ctx);
    const score=(a,b)=>p.pickBetterStream({name:'FM',url:'https://x.example'+a,bitrate:'128',format:'MP3'},[{name:'FM',url:'https://x.example'+b,codec:'MP3',bitrate:320}]);
    for(const [a,b] of [['/ROCK','/rock'],['/radio96','/radio128'],['/a/b','/a-b'],['/a','/a?channel=2'],[':8000/a',':8001/a'],['/radio128','/radio320']]) assert.equal(score(a,b),null,a);
    for(let n=0;n<100;n++){
        assert.equal(score('/live?channel='+n,'/live?channel='+(n+1)),null);
        assert.ok(score('/ch'+n+'-128.mp3','/ch'+n+'-320.mp3'));
    }
});
test('Same timestamp cannot indefinitely delay recovery',()=>{
    const {env,p,run,playing}=backupFixture([{Path:'http://a.example/1'}]);
    playing('http://a.example/1'); p.on_playback_time(5);
    const id=run('stallTimer');
    for(let i=0;i<30;i++) p.on_playback_time(5);
    assert.equal(run('stallTimer'),id);
    env.metrics.activeTimeouts.get(id).fn();
    assert.equal(env.metrics.execDefaultActionCalls.length,1);
    p.on_script_unload();
});
function historyPanel(){
    const e=createProSandbox({width:340,height:420,enableUtilsRun:true});
    e.sandbox.include(PRO_JS('history'));e.sandbox.on_size(340,420);
    return {...e,run:code=>vm.runInContext(code,e.ctx)};
}
test('Filtered history never re-filters during pointer movement and reacts to changes',()=>{
    const {run,sandbox}=historyPanel();
    run("let reads=0;entries=Array.from({length:500},()=>({get title(){reads++;return 'Song'},artist:'A'}));filterText='song';rebuildPlayCounts();getVisibleEntries();reads=0");
    for(let x=1;x<=320;x++)sandbox.on_mouse_move(x,90);
    assert.equal(run('reads'),0);
    assert.equal(run("filterText='missing';getVisibleEntries().length"),0);
    run("recordTrackEntry('B','Missing','FM')");
    assert.equal(run('getVisibleEntries().length'),1);
});
test('History clear commits before changing the view and undo preserves newer songs',()=>{
    const {run,sandbox}=historyPanel();
    run("entries=[];recordTrackEntry('A','One','FM')");
    const write=sandbox.utils.WriteTextFile;
    sandbox.utils.WriteTextFile=()=>false;
    assert.equal(run('clearHistory();entries.length'),1);
    sandbox.utils.WriteTextFile=write;
    assert.equal(run('clearHistory();entries.length'),0);
    assert.equal(run("recordTrackEntry('B','Two','FM');undoClearHistory();entries.map(e=>e.title).join()"),'Two,One');
    assert.equal(run('undoClearHistory();entries.length'),2);
});

test('Saved locks reject queued upgrades and backup searches',()=>{
    const e=createProSandbox(); e.sandbox.include(path.join(ROOT,THEME_JS));
    const p=vm.runInContext('FT_PRO',e.ctx);
    const station={name:'Channel',url:'https://r.example/fm-128.mp3',format:'MP3',bitrate:128,better:{url:'https://r.example/fm-320.mp3',format:'MP3',bitrate:320}};
    assert.ok(p.saveCatalog([station]));
    assert.ok(p.updateStationOptions(station,{lockStream:true,disableReconnect:true}));
    const saved=p.loadCatalog(true)[0];
    assert.ok(saved.lockStream && saved.disableReconnect && !saved.better);
    let url=null;
    p.findBackupUrl(station,u=>url=u);
    assert.equal(url,'');
    p.playStation(station);
    assert.equal(p.loadCatalog(true)[0].url,station.url);
});
test('History keyboard follows a song across new arrivals',()=>{
    const {run,sandbox,metrics}=historyPanel();
    run("entries=[];recordTrackEntry('AB','Song','Radio')");
    sandbox.on_key_down(40);
    run("recordTrackEntry('CD','New','Radio')");
    sandbox.on_key_down(13);
    assert.equal(metrics.utilsRunCalls.at(-1),'https://open.spotify.com/search/AB%20Song');
});
test('Resume label, low-data ordering and station filter invalidation',()=>{
    const {env,click,run}=scanFixture(['https://one.example/live','https://two.example/live']);
    click();click();env.runPaint();
    assert.ok(env.drawnTexts.includes('RESUME'));
    assert.equal(run("lowDataFirst=true; radioResults([{bitrate:0},{bitrate:320},{bitrate:64}])[0].bitrate"),64);
    assert.equal(run("setQuery('radio 0');allStations[0].name='Other';applyFilter();filteredStations.length"),0);
});

test('Two generations recover a catalog when primary and newest backup are damaged',()=>{
    const e=createProSandbox();e.sandbox.include(path.join(ROOT,THEME_JS));
    const p=vm.runInContext('FT_PRO',e.ctx);
    const file=dataFile(e,'stations_catalog.json');
    for (const name of ['first','second','third']) assert.ok(p.saveCatalog([{name,url:'https://station.example/fm'}]));
    e.writtenFiles.set(file,'{');
    e.writtenFiles.set(file+'.bak','{');
    assert.equal(p.loadCatalog(true)[0].name,'first');
    assert.equal(JSON.parse(e.writtenFiles.get(file)).stations[0].name,'first');
});
test('Manual quality lookup coalesces requests and locks a restored address',()=>{
    const e=createProSandbox({deferAsyncCallbacks:true});e.sandbox.include(path.join(ROOT,THEME_JS));
    const p=vm.runInContext("function on_http_request_done(){};FT_PRO",e.ctx);
    const st={name:'Stream',url:'https://a.example/radio-hifi.mp3',format:'MP3',bitrate:320};
    p.saveCatalog([st]);
    p.checkStationQuality(st);p.checkStationQuality(st);
    assert.equal(e.metrics.httpAsyncCalls.length,2);
    const flac='https://a.example/radio-hifi.flac';
    for(const req of e.metrics.httpAsyncCalls)p.handlePlaylistHttpDone(req.taskId,true,JSON.stringify([{name:'Stream',url:flac,codec:'FLAC',bitrate:950}]),200);
    assert.equal(p.loadCatalog(true)[0].better.url,flac);
    p.playStation(st);
    assert.ok(p.keepPicked(p.loadCatalog(true)[0],true));
    assert.equal(p.loadCatalog(true)[0].url,st.url);
    assert.equal(p.loadCatalog(true)[0].lockStream,true);
});
test('Diagnostics keep bounded timings and omit stream addresses',()=>{
    const {p,run,playing}=backupFixture([{Path:'http://a.example/1'}]);
    for(let i=0;i<105;i++){
        run("receiveTuneStatus({id:'q',state:'connecting',key:FT_PRO.shortUrlHash('http://a.example/1')})");
        playing('http://a.example/1');p.on_playback_time(1);
    }
    assert.equal(run('playbackStats.delays.length'),100);
    assert.doesNotMatch(run('playbackReport()'),/http|example/);
    assert.match(run('playbackReport()'),/95th percentile/);
    p.on_script_unload();
});

test('Report Windows harness search and dispatch timings separately from stream latency',()=>{
    const samples = (action,n=60) => {
        const times=[];
        for(let i=0;i<n+5;i++){
            const start=performance.now();
            action(i);
            if(i>=5)times.push(performance.now()-start);
        }
        times.sort((a,b)=>a-b);
        return +times[Math.ceil(n*.95)-1].toFixed(3);
    };
    const e=createProSandbox({width:360,height:610});
    e.sandbox.include(PRO_JS('stations'));
    vm.runInContext("on_size(360,610);allStations=Array.from({length:10000},(_,i)=>({name:'Radio '+i,genre:i%2?'Rock':'Jazz',url:'https://s'+i+'.example/live'}));applyFilter()",e.ctx);
    const query = new vm.Script('setQuery(queryText)');
    const search = samples(i=>{
        e.sandbox.queryText=['radio 96','jazz','radio 18','missing','rock'][i%5];
        query.runInContext(e.ctx);
    });
    const p=createProSandbox({deferAsyncCallbacks:true});
    p.sandbox.include(path.join(ROOT,THEME_JS));
    const dispatch = new vm.Script("FT_PRO.playStation({name:'Test',url:'https://r.example/live/'+stationId})");
    const delay = samples(i=>{p.sandbox.stationId=i;dispatch.runInContext(p.ctx)});
    assert.equal(p.metrics.addLocationsAsyncCalls.length,65);
    console.log('Windows mock p95 ms (10k filter, dispatch)', search, delay);
    assert.ok(search<500 && delay<500, 'gross regression in the simulated player');
});
test('Station preferences suppress reconnect without disabling other stations',()=>{
    const {playing,p,run}=backupFixture([{Path:'http://a.example/1'},{Path:'http://b.example/2'}]);
    run("FT_PRO.updateStationOptions(FT_PRO.loadCatalog()[0],{disableReconnect:true})");
    playing('http://a.example/1');p.on_playback_time(2);
    assert.equal(run('stallTimer'),null);
    playing('http://b.example/2');p.on_playback_time(2);
    assert.notEqual(run('stallTimer'),null);
    p.on_script_unload();
});
