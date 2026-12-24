#!/usr/bin/env node
'use strict';

// FooTuner Pro x64 — Official Columns UI v3.7.1 FCL Theme & Layout Generator
// Generates a portable, zero-checksum-hack .fcl file imported via:
//   foobar2000.exe /columnsui:import-quiet "profile/layouts/FooTuner_Pro_x64.fcl"

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2] || 'd:/foobar2000 Radio';
const OUT_FCL = path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64.fcl');
// Same layout with the ESLyric panel in the LYRICS tab (setup's optional ESLyric choice)
const OUT_FCL_ESLYRIC = path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64_ESLyric.fcl');
// Optional native x64 layout presets (switchable from Header -> Layout, zero extra components)
const OUT_FCL_LYRICS = path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64_Lyrics.fcl');
const OUT_FCL_RECORDINGS = path.join(ROOT, 'profile/layouts/FooTuner_Pro_x64_Recordings.fcl');
// Colour-only FCLs imported via /columnsui:import-quiet when switching Classic Slate <-> Warm Tube (zero layout reload)
const OUT_FCL_COLORS_SLATE = path.join(ROOT, 'profile/layouts/FooTuner_Colors_Slate.fcl');
const OUT_FCL_COLORS_WARMTUBE = path.join(ROOT, 'profile/layouts/FooTuner_Colors_WarmTube.fcl');

function guidToBuf(guidStr) {
    const p = guidStr.replace(/[{}]/g, '').split('-');
    const b = Buffer.alloc(16);
    b.writeUInt32LE(parseInt(p[0], 16), 0);
    b.writeUInt16LE(parseInt(p[1], 16), 4);
    b.writeUInt16LE(parseInt(p[2], 16), 6);
    Buffer.from(p[3] + p[4], 'hex').copy(b, 8);
    return b;
}

function u32(v) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0, 0);
    return b;
}

function u8(v) {
    return Buffer.from([v & 0xff]);
}

function lpStr(s) {
    const sb = Buffer.from(String(s || ''), 'utf8');
    return Buffer.concat([u32(sb.length), sb]);
}

function fclItem(id, payloadBuf) {
    return Buffer.concat([u32(id), u32(payloadBuf.length), payloadBuf]);
}

function colorRef(r, g, b) {
    return u32(((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff));
}

const GUIDS = {
    FCL_HEADER: '9FAADFF3-E51A-4A8B-B4A3-D209A36AB301',
    DATASET_COLOURS: '165946E7-6165-4680-A08E-84B5768458E8',
    DATASET_LAYOUT: '2CF00365-F2D7-4E78-9FCA-C1D56E2707D8',
    DATASET_TOOLBARS: '2F802663-0BD1-4D3D-AE7E-0663007A9C2B',
    MENU_TOOLBAR: '76E6DB50-0DE3-4F30-A7E4-93FD628B1401',
    VSPLITTER: '77653A44-66D1-49E0-9A7A-1C71898C0441',
    HSPLITTER: '8FA0BC24-882A-4FFF-8A3B-215EA7FBD07F',
    NG_PLAYLIST: 'FB059406-5F14-4BD0-8A11-4242854CBBA5',
    JSPLITTER: 'B42C29E2-486B-46CF-AA2C-F66FB1201BAD',
    OPENLYRICS: '6E24D0BE-AD68-4BC9-A062-2EC7B353D5BD',
    ESLYRIC: '547ABB10-D8AC-4C39-9F8B-9C7AF989443D', // foo_uie_eslyric 1.0.7.0 x64 (from a Columns UI export)
    DATASET_PV_COLUMNS: '2415AAE7-7F5E-4AD8-94E2-1E730A2139EF',
    DATASET_PV_GROUPS: 'A89F68C6-B40A-4200-BA2A-68999F704FFD',
    DATASET_MISC_LAYOUT: '78AA8894-4B2C-477D-B233-E7A7A7663D24',
};

function fclStr(id, s) {
    return fclItem(id, Buffer.from(String(s || ''), 'utf8'));
}

function i32(v) {
    const b = Buffer.alloc(4);
    b.writeInt32LE(v | 0, 0);
    return b;
}

// Columns UI fcl_titles.cpp PlaylistViewColumnsDataSet (global playlist columns).
// Radio-friendly: what is playing + elapsed time, instead of empty Artist/#/Album/Year/Length.
function buildPlaylistColumnsPayload() {
    const ALIGN_LEFT = 0;
    const ALIGN_RIGHT = 2;
    const columns = [
        { title: 'Stream', display: '[%artist% - ]%title%', width: 420, weight: 1, align: ALIGN_LEFT },
        { title: 'Time', display: '$if(%isplaying%,%playback_time%,)', width: 70, weight: 0, align: ALIGN_RIGHT },
    ];
    const parts = [u32(columns.length)];
    for (const c of columns) {
        const col = Buffer.concat([
            fclStr(0, c.title),          // identifier_name
            fclStr(1, c.display),        // identifier_display
            fclStr(4, ''),               // identifier_style
            fclStr(12, ''),              // identifier_edit_field
            fclStr(9, ''),               // identifier_filter
            fclStr(2, ''),               // identifier_sort
            fclItem(5, u8(0)),           // identifier_use_style
            fclItem(3, u8(0)),           // identifier_use_sort
            fclItem(11, u8(1)),          // identifier_show
            fclItem(8, u32(0)),          // identifier_filter_type = FILTER_NONE
            fclItem(7, u32(c.align)),    // identifier_alignment
            fclItem(10, u32(c.weight)),  // identifier_resize (weight)
            fclItem(6, i32(c.width)),    // identifier_width
            fclItem(13, u32(96)),        // identifier_width_dpi
        ]);
        parts.push(fclItem(0, col));     // identifier_column
    }
    return Buffer.concat(parts);
}

// Columns UI PlaylistViewGroupsDataSet: only turn grouping off (removes the "<no artist>" header).
// Group definitions are not sent, so a user's own group scripts are kept.
function buildPlaylistGroupsPayload() {
    return fclItem(1, u8(0)); // identifier_show_groups = false
}

// Columns UI MiscLayoutDataSet: hide the stock status pane ("1 item selected / Length") that repeats the hero.
// Users can bring it back via View > Status pane.
function buildMiscLayoutPayload() {
    return fclItem(1, u8(0)); // identifier_status_pane = false
}

// One child panel inside a JSplitter panel (JSplitter 4.x). JSplitter's source is not public;
// format notes: https://github.com/CMON1975/foobar2000-plinth/blob/main/docs/fcl-format.md
function buildChildPanel(c, index) {
    const data = c.data || Buffer.alloc(0);
    return Buffer.concat([
        guidToBuf(c.guid),
        u8(index ? 1 : 0),       // hidden: only the first tab starts visible
        u8(0),                   // locked
        u8(0),                   // show caption
        i32(0), i32(28), i32(340), i32(400), // x, y, width, height (footuner_pro_tabs.js resizes it on load)
        Buffer.alloc(12),        // unknown (0), last byte = pseudo transparent
        u32(data.length), u32(0), // 64-bit data size
        data,
        u8(1),                   // use custom title
        lpStr(c.title),          // what window.GetPanel(title) matches
        lpStr(c.name),
        u8(0),                   // erase background
        Buffer.alloc(8, 0xff),   // end marker of the public .fcl format
    ]);
}

function buildJSplitterPanelData(panelGuid, panelName, scriptRelPath, scriptHead = [], children = []) {
    const script = [
        "'use strict';",
        `window.DefinePanel('${panelName}', { author: 'FooTuner Pro x64 (based on smoralis/footuner)' });`,
        ...scriptHead,
        `include(fb.ProfilePath + '${scriptRelPath.replace(/\\/g, '\\\\')}');`,
        '',
    ].join('\r\n');

    const jsonConfig = JSON.stringify({
        edgeStyle: 0,
        id: 'settings',
        isPseudoTransparent: false,
        panelId: panelName,
        payload: { script },
        properties: {
            id: 'properties',
            values: {},
            version: '1',
        },
        scriptType: 1,
        version: '1',
    });

    return Buffer.concat([
        u32(2),          // SettingsType::Json = 2
        lpStr(jsonConfig),
        u32(3),          // JSplitter child table version = 3 (older versions are dropped inside another JSplitter)
        u32(children.length),
        u32(0),
        ...children.map(buildChildPanel),
    ]);
}

function buildFlatSplitter(children) {
    const parts = [u32(0), u32(children.length)];
    for (const c of children) {
        const data = c.data || Buffer.alloc(0);
        parts.push(
            guidToBuf(c.guid),
            u32(0),
            u8(c.locked ? 1 : 0),
            u8(0),
            u8(0),
            u8(0),
            u32(c.size || 200),
            u8(0),
            u32(data.length),
            data,
            u8(c.title ? 1 : 0),
            lpStr(c.title || '')
        );
    }
    for (const c of children) {
        const extra = Buffer.concat([u32(c.size || 200), u32(96)]);
        parts.push(u32(extra.length), extra);
    }
    return Buffer.concat(parts);
}

// Tab bar drawn by footuner_pro_tabs.js in the FooTuner theme, with one child panel per tab.
// id: settings.ini key that remembers the open tab.
function buildTabPanel(id, tabs) {
    const names = { [GUIDS.JSPLITTER]: 'JSplitter', [GUIDS.NG_PLAYLIST]: 'Playlist view', [GUIDS.ESLYRIC]: 'ESLyric' };
    return buildJSplitterPanelData(
        'A1000009-4F54-4750-9A09-000000000009',
        'FooTuner Pro Tabs',
        'themes\\footuner\\js\\pro\\footuner_pro_tabs.js',
        [`const FT_TABS = ${JSON.stringify({ id, tabs: tabs.map((t) => t.title) })};`],
        tabs.map((t) => ({ ...t, name: names[t.guid] }))
    );
}

function buildColoursDatasetPayload(preset = 'slate') {
    const isWarm = preset === 'warm_tube';
    // Global Dark Entry: Classic Slate (#0d1017) or Warm Tube (#120e09) — matches THEME_PRESETS in footuner_pro_theme.js
    const darkEntry = Buffer.concat([
        fclItem(0, Buffer.alloc(16)),                                             // identifier_id = guid_null (global)
        fclItem(1, u32(3)),                                                       // identifier_scheme = Custom (3)
        fclItem(2, isWarm ? colorRef(18, 14, 9) : colorRef(13, 16, 23)),          // background
        fclItem(3, isWarm ? colorRef(45, 34, 20) : colorRef(28, 38, 56)),         // selection_background
        fclItem(4, isWarm ? colorRef(38, 30, 20) : colorRef(26, 32, 48)),         // inactive_selection_background
        fclItem(5, isWarm ? colorRef(247, 240, 230) : colorRef(248, 250, 252)),   // text
        fclItem(6, colorRef(255, 255, 255)),                                      // selection_text: #ffffff
        fclItem(7, isWarm ? colorRef(223, 211, 195) : colorRef(226, 232, 240)),   // inactive_selection_text
        fclItem(8, colorRef(34, 197, 94)),                                        // custom_active_item_frame: #22c55e
        fclItem(9, u8(1)),                                                        // use_custom_active_item_frame = true
    ]);

    return Buffer.concat([
        fclItem(4, u32(1)),       // identifier_mode = DarkModeStatus::Enabled (1)
        fclItem(2, darkEntry),    // identifier_global_dark_entry
    ]);
}

function buildColorsOnlyFcl(preset = 'slate') {
    const coloursData = buildColoursDatasetPayload(preset);
    const dsParts = [
        u32(1), // 1 dataset (Colours only — never reloads layout or panels)
        guidToBuf(GUIDS.DATASET_COLOURS),
        lpStr('Colours (unified)'),
        u32(0), // 0 panel indices
        u32(coloursData.length),
        coloursData,
    ];
    return Buffer.concat([
        guidToBuf(GUIDS.FCL_HEADER),
        u32(2), // fcl_stream_version = 2
        u32(0), // mode = type_public (0)
        u32(0), // 0 required panels
        ...dsParts,
    ]);
}

function buildLayoutDatasetPayload(withESLyric, layoutMode = 'receiver') {
    const headerData = buildJSplitterPanelData(
        'A1000001-4F54-4750-9A01-000000000001',
        'FooTuner Pro Header',
        'themes\\footuner\\js\\pro\\footuner_pro_header.js'
    );
    const stationsData = buildJSplitterPanelData(
        'A1000002-4F54-4750-9A02-000000000002',
        'FooTuner Pro Stations',
        'themes\\footuner\\js\\pro\\footuner_pro_stations.js'
    );
    const heroData = buildJSplitterPanelData(
        'A1000003-4F54-4750-9A03-000000000003',
        'FooTuner Pro Hero',
        'themes\\footuner\\js\\pro\\footuner_pro_hero.js'
    );
    const historyData = buildJSplitterPanelData(
        'A1000004-4F54-4750-9A04-000000000004',
        'FooTuner Pro History',
        'themes\\footuner\\js\\pro\\footuner_pro_history.js'
    );
    const lyricsData = buildJSplitterPanelData(
        'A1000006-4F54-4750-9A06-000000000006',
        'FooTuner Pro Lyrics',
        'themes\\footuner\\js\\pro\\footuner_pro_lyrics.js'
    );
    const artistData = buildJSplitterPanelData(
        'A1000007-4F54-4750-9A07-000000000007',
        'FooTuner Pro Artist',
        'themes\\footuner\\js\\pro\\footuner_pro_artist.js'
    );
    const consoleData = buildJSplitterPanelData(
        'A1000008-4F54-4750-9A08-000000000008',
        'FooTuner Pro Console',
        'themes\\footuner\\js\\pro\\footuner_pro_console.js'
    );
    const presetsData = buildJSplitterPanelData(
        'A1000005-4F54-4750-9A05-000000000005',
        'FooTuner Pro Presets',
        'themes\\footuner\\js\\pro\\footuner_pro_presets.js'
    );

    const lyricsTab = withESLyric
        ? { guid: GUIDS.ESLYRIC, data: Buffer.alloc(0), title: 'LYRICS' }
        : { guid: GUIDS.JSPLITTER, data: lyricsData, title: 'LYRICS' };

    let middleWorkspace;
    let presetName = 'FooTuner Pro x64 (Dark)';
    if (layoutMode === 'lyrics') {
        presetName = 'FooTuner Pro x64 (Lyrics Focus)';
        const leftTabs = buildTabPanel('lyrics_left', [
            { guid: GUIDS.NG_PLAYLIST, data: Buffer.alloc(0), title: 'PLAYLIST' },
            { guid: GUIDS.JSPLITTER, data: stationsData, title: 'STATIONS' },
        ]);
        const leftStage = buildFlatSplitter([
            { guid: GUIDS.JSPLITTER, size: 204, locked: true, data: heroData, title: 'Now Playing' },
            { guid: GUIDS.JSPLITTER, size: 336, locked: false, data: leftTabs, title: 'Streams' },
        ]);
        const wideInspector = buildTabPanel('lyrics_right', [
            lyricsTab,
            { guid: GUIDS.JSPLITTER, data: artistData, title: 'ARTIST' },
            { guid: GUIDS.JSPLITTER, data: historyData, title: 'HISTORY' },
            { guid: GUIDS.JSPLITTER, data: consoleData, title: 'CONSOLE' },
        ]);
        middleWorkspace = buildFlatSplitter([
            { guid: GUIDS.VSPLITTER, size: 680, locked: false, data: leftStage, title: 'Main' },
            { guid: GUIDS.JSPLITTER, size: 640, locked: false, data: wideInspector, title: 'Reading Pane' },
        ]);
    } else if (layoutMode === 'recordings') {
        presetName = 'FooTuner Pro x64 (Recordings View)';
        const leftBrowser = buildTabPanel('recordings_left', [
            { guid: GUIDS.JSPLITTER, data: historyData, title: 'HISTORY' },
            { guid: GUIDS.JSPLITTER, data: stationsData, title: 'STATIONS' },
        ]);
        const centerStage = buildFlatSplitter([
            { guid: GUIDS.JSPLITTER, size: 204, locked: true, data: heroData, title: 'Now Playing' },
            { guid: GUIDS.NG_PLAYLIST, size: 400, locked: false, data: Buffer.alloc(0), title: 'Playlist' },
        ]);
        const rightTabs = buildTabPanel('recordings_right', [
            { guid: GUIDS.JSPLITTER, data: consoleData, title: 'CONSOLE' },
            { guid: GUIDS.JSPLITTER, data: artistData, title: 'ARTIST' },
            lyricsTab,
        ]);
        middleWorkspace = buildFlatSplitter([
            { guid: GUIDS.JSPLITTER, size: 300, locked: false, data: leftBrowser, title: 'Library' },
            { guid: GUIDS.VSPLITTER, size: 680, locked: false, data: centerStage, title: 'Main' },
            { guid: GUIDS.JSPLITTER, size: 340, locked: false, data: rightTabs, title: 'Inspector' },
        ]);
    } else {
        const centerStage = buildFlatSplitter([
            { guid: GUIDS.JSPLITTER, size: 204, locked: true, data: heroData, title: 'Now Playing' },
            { guid: GUIDS.NG_PLAYLIST, size: 400, locked: false, data: Buffer.alloc(0), title: 'Playlist' },
        ]);

        const rightInspector = buildTabPanel('receiver_right', [
            lyricsTab,
            { guid: GUIDS.JSPLITTER, data: artistData, title: 'ARTIST' },
            { guid: GUIDS.JSPLITTER, data: historyData, title: 'HISTORY' },
            { guid: GUIDS.JSPLITTER, data: consoleData, title: 'CONSOLE' },
        ]);

        middleWorkspace = buildFlatSplitter([
            { guid: GUIDS.JSPLITTER, size: 330, locked: false, data: stationsData, title: 'Stations' },
            { guid: GUIDS.VSPLITTER, size: 650, locked: false, data: centerStage, title: 'Main' },
            { guid: GUIDS.JSPLITTER, size: 340, locked: false, data: rightInspector, title: 'Inspector' },
        ]);
    }

    const rootTree = buildFlatSplitter([
        { guid: GUIDS.JSPLITTER, size: 60, locked: true, data: headerData, title: 'Header' },
        { guid: GUIDS.HSPLITTER, size: 540, locked: false, data: middleWorkspace, title: 'Workspace' },
        { guid: GUIDS.JSPLITTER, size: 118, locked: true, data: presetsData, title: 'QuickPresets' },
    ]);

    // LayoutDataSet::get_data: export_config (version=0, active=0, count=1, [guid, name, len, data]) + extra_writer per preset
    const presetExtra = Buffer.concat([u8(0), u8(0)]); // remember_window_placement=false, has_placement=false
    return Buffer.concat([
        u32(0),
        u32(0),
        u32(1),
        guidToBuf(GUIDS.VSPLITTER),
        lpStr(presetName),
        u32(rootTree.length),
        rootTree,
        u32(presetExtra.length),
        presetExtra,
    ]);
}

function buildToolbarsDatasetPayload() {
    // Keep only the slim native dark Menu bar (removes redundant legacy Win32 transport/seekbar/layout row)
    return Buffer.concat([
        u32(0),                       // stream_version = 0
        u32(1),                       // 1 band (Menu)
        guidToBuf(GUIDS.MENU_TOOLBAR),
        u32(400),                     // width
        u8(1),                        // break_before_band = true
        u32(0),                       // empty default config
    ]);
}

function buildFclFile(withESLyric = false, layoutMode = 'receiver') {
    const requiredPanels = [
        [GUIDS.VSPLITTER, 'Vertical splitter'],
        [GUIDS.HSPLITTER, 'Horizontal splitter'],
        [GUIDS.NG_PLAYLIST, 'Playlist view'],
        [GUIDS.JSPLITTER, 'JSplitter'],
        [GUIDS.MENU_TOOLBAR, 'Menu'],
    ];
    if (withESLyric) requiredPanels.push([GUIDS.ESLYRIC, 'ESLyric']);

    const panelListParts = [u32(requiredPanels.length)];
    for (const [g, name] of requiredPanels) {
        panelListParts.push(guidToBuf(g), lpStr(name));
    }

    const coloursData = buildColoursDatasetPayload();
    const layoutData = buildLayoutDatasetPayload(withESLyric, layoutMode);
    const toolbarsData = buildToolbarsDatasetPayload();

    const datasets = [
        { guid: GUIDS.DATASET_COLOURS, name: 'Colours (unified)', panelIndices: [], data: coloursData },
        { guid: GUIDS.DATASET_TOOLBARS, name: 'Toolbars', panelIndices: [4], data: toolbarsData },
        { guid: GUIDS.DATASET_LAYOUT, name: 'Layout', panelIndices: withESLyric ? [0, 1, 2, 3, 5] : [0, 1, 2, 3], data: layoutData },
        { guid: GUIDS.DATASET_PV_COLUMNS, name: 'Columns', panelIndices: [], data: buildPlaylistColumnsPayload() },
        { guid: GUIDS.DATASET_PV_GROUPS, name: 'Groups', panelIndices: [], data: buildPlaylistGroupsPayload() },
        { guid: GUIDS.DATASET_MISC_LAYOUT, name: 'Misc layout', panelIndices: [], data: buildMiscLayoutPayload() },
    ];

    const dsParts = [u32(datasets.length)];
    for (const ds of datasets) {
        dsParts.push(
            guidToBuf(ds.guid),
            lpStr(ds.name),
            u32(ds.panelIndices.length),
            ...ds.panelIndices.map(u32),
            u32(ds.data.length),
            ds.data
        );
    }

    return Buffer.concat([
        guidToBuf(GUIDS.FCL_HEADER),
        u32(2), // fcl_stream_version = 2
        u32(0), // mode = type_public (0)
        ...panelListParts,
        ...dsParts,
    ]);
}

fs.mkdirSync(path.dirname(OUT_FCL), { recursive: true });
const fclBuf = buildFclFile();
fs.writeFileSync(OUT_FCL, fclBuf);
console.log(`Generated official Columns UI v3.7.1 FCL: ${OUT_FCL} (${fclBuf.length} bytes)`);
const eslBuf = buildFclFile(true);
fs.writeFileSync(OUT_FCL_ESLYRIC, eslBuf);
console.log(`Generated ESLyric variant: ${OUT_FCL_ESLYRIC} (${eslBuf.length} bytes)`);
const slateColorsBuf = buildColorsOnlyFcl('slate');
fs.writeFileSync(OUT_FCL_COLORS_SLATE, slateColorsBuf);
console.log(`Generated Slate colours-only FCL: ${OUT_FCL_COLORS_SLATE} (${slateColorsBuf.length} bytes)`);
const warmColorsBuf = buildColorsOnlyFcl('warm_tube');
fs.writeFileSync(OUT_FCL_COLORS_WARMTUBE, warmColorsBuf);
console.log(`Generated Warm Tube colours-only FCL: ${OUT_FCL_COLORS_WARMTUBE} (${warmColorsBuf.length} bytes)`);
const lyricsFclBuf = buildFclFile(false, 'lyrics');
fs.writeFileSync(OUT_FCL_LYRICS, lyricsFclBuf);
console.log(`Generated Lyrics Focus FCL: ${OUT_FCL_LYRICS} (${lyricsFclBuf.length} bytes)`);
const recFclBuf = buildFclFile(false, 'recordings');
fs.writeFileSync(OUT_FCL_RECORDINGS, recFclBuf);
console.log(`Generated Recordings View FCL: ${OUT_FCL_RECORDINGS} (${recFclBuf.length} bytes)`);
