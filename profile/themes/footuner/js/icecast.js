//Icecast

const icecast_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\icecast.png";
const url2mtag_bat = "\"" + fb.ProfilePath + 'themes\\footuner\\bin\\url2mtag.bat' + "\"";

let icecast_xml = fb.ProfilePath + 'themes\\footuner\\yp.xml';
let ic_stations = fb.ProfilePath + 'themes\\footuner\\ic_stations.json';
let xidel_exe = fb.ProfilePath + "themes\\footuner\\bin\\xidel.exe";
let ypxml2json_bat = fb.ProfilePath + "themes\\footuner\\bin\\ypxml2json.bat";

let ic_stations_results = [];
let _icecastDownloading = false;
let _icecastTaskId = -1;
let _icecastTimer = null;
let _icecastLastError = '';
let _icecastXhr = null;
let _icecastEarly = null;
const ICECAST_YP_URL = 'http://dir.xiph.org/yp.xml';
const ICECAST_TIMEOUT_MS = 30000;

function _decodeXmlEntities(s) {
    return String(s || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'");
}

function _parseIcecastYpXml(xmlText) {
    const out = [];
    const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    let m;
    while ((m = entryRe.exec(String(xmlText || ''))) !== null) {
        const block = m[1];
        const tagVal = (tag) => {
            const tm = block.match(new RegExp('<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
            return tm ? _decodeXmlEntities(tm[1].trim()) : '';
        };
        const url = tagVal('listen_url');
        if (!/^https?:\/\//i.test(url)) continue;
        out.push({
            name: tagVal('server_name') || 'Icecast Stream',
            url: url,
            type: tagVal('server_type') || '',
            bitrate: tagVal('bitrate') || '',
            genre: tagVal('genre') || 'Icecast',
        });
    }
    return [out];
}

let _icecastStationsCache = null;
let _icecastStationsSig = '';
let _icecastCacheFso = null;

function _icecastFileSig() {
    try {
        if (!_icecastCacheFso) _icecastCacheFso = new ActiveXObject('Scripting.FileSystemObject');
        if (!_icecastCacheFso || !_icecastCacheFso.FileExists(ic_stations)) return '';
        const f = _icecastCacheFso.GetFile(ic_stations);
        return String(f.DateLastModified) + ':' + f.Size;
    } catch (e) { return ''; }
}

function _loadIcecastStations() {
    if (!utils.FileTest(ic_stations, 'e')) {
        _icecastStationsCache = null;
        _icecastStationsSig = '';
        return [];
    }
    const sig = _icecastFileSig();
    if (_icecastStationsCache && ((sig && _icecastStationsSig === sig) || (!sig && _icecastStationsSig === 'mem'))) {
        return _icecastStationsCache;
    }
    let raw = '';
    try { raw = utils.ReadTextFile(ic_stations); } catch (e) { return []; }
    const json_data = _jsonParse(raw);
    if (!Array.isArray(json_data) || !Array.isArray(json_data[0])) return [];
    const out = [];
    for (let i = 0; i < json_data[0].length; i++) {
        const entry = json_data[0][i];
        if (!entry || !/^https?:\/\//i.test(String(entry.url || '').trim())) continue;
        out.push(entry);
    }
    _icecastStationsCache = out;
    _icecastStationsSig = sig || 'mem';
    return out;
}

function _clearIcecastTimer() {
    if (_icecastTimer !== null) {
        try { clearTimeout(_icecastTimer); } catch (e) {}
        _icecastTimer = null;
    }
}

function _failIcecastDownload(msg) {
    _clearIcecastTimer();
    _icecastDownloading = false;
    _icecastTaskId = -1;
    if (_icecastXhr) {
        try { _icecastXhr.onreadystatechange = function () {}; } catch (e) {}
        try { _icecastXhr.abort(); } catch (e) {}
        _icecastXhr = null;
    }
    _icecastLastError = String(msg || 'Icecast download failed');
    statustext = _icecastLastError;
    window.NotifyOthers("tunein", statustext);
    console.log('FooTuner Icecast:', _icecastLastError);
}

function _finishIcecastYp(ok, status, body) {
    _clearIcecastTimer();
    _icecastDownloading = false;
    _icecastTaskId = -1;
    _icecastXhr = null;
    const text = String(body || '');
    if (!ok || (status && (status < 200 || status >= 300)) || text.length < 50) {
        _icecastLastError = 'Icecast directory download failed' + (status ? (' (HTTP ' + status + ')') : '');
        statustext = _icecastLastError;
        window.NotifyOthers("tunein", statustext);
        return false;
    }
    // Always use the pure-JS parser so stale xidel.exe output (empty URLs / bad UTF-8 bytes) is never written.
    const parsed = _parseIcecastYpXml(text);
    if (!parsed[0].length) {
        _icecastLastError = 'Icecast directory returned no playable streams';
        statustext = _icecastLastError;
        window.NotifyOthers("tunein", statustext);
        return false;
    }
    try {
        utils.WriteTextFile(ic_stations, JSON.stringify(parsed), false);
    } catch (e) {
        _icecastLastError = 'Could not save Icecast directory cache';
        statustext = _icecastLastError;
        window.NotifyOthers("tunein", statustext);
        return false;
    }
    _icecastStationsCache = parsed[0];
    _icecastStationsSig = _icecastFileSig() || 'mem';
    _icecastLastError = '';
    statustext = "Icecast directory ready (" + parsed[0].length + " stations)";
    window.NotifyOthers("tunein", statustext);
    return true;
}

function handleIcecastHttpDone(taskId, success, responseText, status) {
    if (_icecastEarly && _icecastTaskId < 0) {
        if (!_icecastEarly.has(taskId)) {
            _icecastEarly.set(taskId, { ok: !!success, status: success ? (status || 200) : (status || 0), body: String(responseText || '') });
            return true;
        }
    }
    if (!_icecastDownloading || _icecastTaskId < 0 || taskId !== _icecastTaskId) return false;
    const st = success ? (status || 200) : (status || 0);
    _finishIcecastYp(!!success, st, responseText || '');
    return true;
}

function icecast_yp_get() {
    if (_icecastDownloading) return;
    _icecastDownloading = true;
    _icecastLastError = '';
    _clearIcecastTimer();
    _icecastTimer = setTimeout(() => {
        if (_icecastDownloading) _failIcecastDownload('Icecast directory download timed out');
    }, ICECAST_TIMEOUT_MS);

    statustext = "Icecast directory downloading...";
    window.NotifyOthers("tunein", statustext);

    if (typeof on_http_request_done === 'function' && typeof utils.HTTPRequestAsync === 'function') {
        const early = new Map();
        const prevEarly = _icecastEarly;
        _icecastEarly = early;
        let tid = -1;
        try {
            const ua = 'FooTunerPro/' + ((typeof FT_PRO !== 'undefined' && FT_PRO.APP_VERSION) ? FT_PRO.APP_VERSION : '3.2.0');
            tid = utils.HTTPRequestAsync(0, ICECAST_YP_URL, JSON.stringify({ 'User-Agent': ua }));
        } catch (e) {
            tid = -1;
        } finally {
            _icecastEarly = prevEarly;
        }
        if (early.has(tid)) {
            const res = early.get(tid);
            _finishIcecastYp(res.ok, res.status, res.body);
            return;
        }
        if (typeof tid === 'number' && tid >= 0) {
            _icecastTaskId = tid;
            return;
        }
    }

    try {
        let request = new ActiveXObject("Microsoft.XMLHTTP");
        _icecastXhr = request;
        request.open("GET", ICECAST_YP_URL, true);
        request.onreadystatechange = function () {
            if (request.readyState == 4) {
                if (!_icecastDownloading || _icecastXhr !== request) return;
                _finishIcecastYp(request.status == 200, request.status, request.responseText);
            }
        };
        request.send();
    } catch (e) {
        _failIcecastDownload('Icecast download error: ' + (e && e.message ? e.message : String(e)));
    }
}

function _showIcecastStatusMenu(msg) {
    let _menu = FT_MENU.create();
    _menu.AppendMenuItem(MF_GRAYED, 0, "Icecast Main Menu");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_GRAYED, 0, _menuEscape(msg));
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(_icecastDownloading ? MF_GRAYED : MF_STRING, 1, _icecastDownloading ? "Downloading Icecast Directory..." : "Retry / Download Icecast Directory");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");
    window.SetCursor(32649);
    FT_MENU.show(_menu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Icecast', (idx) => {
        if (idx === 1) {
            icecast_yp_get();
        } else {
            statustext = "Idle.";
            window.NotifyOthers("tunein", statustext);
        }
    });
}

function icecast_main_menu() {
    const ic_stations_j = _loadIcecastStations();
    if (!ic_stations_j.length) {
        const hadFile = _isFile(ic_stations);
        const msg = _icecastLastError
            ? _icecastLastError
            : (hadFile
                ? "Icecast directory empty/invalid - downloading now..."
                : "Icecast directory downloading - try again shortly...");
        statustext = msg;
        window.NotifyOthers("tunein", statustext);
        try { icecast_yp_get(); } catch (e) {}
        _showIcecastStatusMenu(_icecastLastError || msg);
        return;
    }
    statustext = "Icecast Main Menu....  ";
    window.NotifyOthers("tunein", statustext);

    let items = ic_stations_j.length;

    let _menu = FT_MENU.create();

    _menu.AppendMenuItem(MF_GRAYED, 0, "Icecast Main Menu");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 1, "Search by Name");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 2, "Search by Genre");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 3, "Add a Random Station");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(_icecastDownloading ? MF_GRAYED : MF_STRING, 4, _icecastDownloading ? "Refreshing Icecast Directory..." : "Refresh Icecast Directory");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_GRAYED, 0, "Total Stations: " + items);
    _menu.AppendMenuSeparator();

    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    window.SetCursor(32649);

    FT_MENU.show(_menu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Icecast', (idx) => {

    switch (true) {
    case idx == 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case idx == 1:
        let s_input = "";
        try {
            statustext = "Search Station - Waiting for input.";
            window.NotifyOthers("tunein", statustext);
            s_input = utils.InputBox(window.ID, "ENTER Station name", "Search for Stations", "", true);
            ic_process_menu(s_input, s_input, "n");
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }
        break;
    case idx == 2:
        let g_input = "";
        try {
            statustext = "Search Station - Waiting for input.";
            window.NotifyOthers("tunein", statustext);
            g_input = utils.InputBox(window.ID, "ENTER Station genre", "Search for Stations", "", true);
            ic_process_menu(g_input, g_input, "g");
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }
        break;
    case idx == 3:
        const randList = _loadIcecastStations();
        if (randList.length) ic2mtag(randList[Math.floor(Math.random() * randList.length)]);
        break;
    case idx == 4:
        icecast_yp_get();
        break;
    default:
        break;
    }
    });
}

function ic_process_menu(selection, title, method) {
    statustext = "Building menu....  " + selection;
    window.NotifyOthers("tunein", statustext);

    ic_stations_results = [];

    const ic_stations_j = _loadIcecastStations();
    let items = ic_stations_j.length;

    let counter = 0;
    let escaped = String(selection || "").replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let regex_match = new RegExp(escaped, "i");

    for (let i = 0; i < items; i++) {
        let entry = ic_stations_j[i];
        if (!entry) continue;
        let eName = String(entry.name || "");
        let eGenre = String(entry.genre || "");
        if (method == "n" && eName.match(regex_match)) {
            ic_stations_results.push({
                name: eName.substring(0, 50),
                url: entry.url || "",
                type: String(entry.type || ""),
                bitrate: entry.bitrate || "",
                genre: eGenre
            });
        }
        if (method == "g" && eGenre.match(regex_match)) {
            ic_stations_results.push({
                name: eName,
                url: entry.url || "",
                type: String(entry.type || ""),
                bitrate: entry.bitrate || "",
                genre: eGenre
            });
        }
    }

    let _menu = FT_MENU.create();

    _menu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + ic_stations_results.length + ")" + " 0+");
    _menu.AppendMenuSeparator();

    for (let i = 0; i < 100; i++) {
        if (i < ic_stations_results.length) {
            let n = i / 35;
            if ((n != Math.floor(n) == false) && (n != 0)) {
                _menu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                _menu.AppendMenuSeparator();
            }
            _menu.AppendMenuItem(ml_arr.includes(('0000000000' + crc32(ic_stations_results[i].url)).slice(-10)) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(ic_stations_results[i].name.substring(0, 50) + " [" + ic_stations_results[i].bitrate + " " + ic_stations_results[i].type.split('/').pop() + "]"));
        }
    }

    if (ic_stations_results.length > 100) {
        _menu.AppendMenuSeparator();
        _menu.AppendMenuItem(MF_STRING, 10000, 'Next 100 stations');
    }

    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    window.SetCursor(32649);

    FT_MENU.show(_menu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Icecast', (idx) => {

    switch (idx) {

    case 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case 10000:
        statustext = "Next 100 stations";
        window.NotifyOthers("tunein", statustext);
        counter++;
        ic_process_menu_next_prev(counter, title);
        break;
    default:
        if (idx > 0 && ic_stations_results[idx - 1]) {
            ic2mtag(ic_stations_results[idx - 1]);
        }
        break;
    }
    });
}

function ic_process_menu_next_prev(counter, title) {
    let _pmenu = FT_MENU.create();
    _pmenu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + ic_stations_results.length + ") " + (counter * 100) + '+');
    _pmenu.AppendMenuSeparator();

    let x = 0;

    for (let i = (counter * 100); i < (counter * 100) + 100; i++) {
        x = i;
        if (i < ic_stations_results.length) {
            let n = (i - (counter * 100)) / 35;
            if ((n != Math.floor(n) == false) && (n != 0)) {
                _pmenu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                _pmenu.AppendMenuSeparator();
            }
            _pmenu.AppendMenuItem(ml_arr.includes(('0000000000' + crc32(ic_stations_results[i].url)).slice(-10)) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(ic_stations_results[i].name.substring(0, 50) + " [" + ic_stations_results[i].bitrate + " " + ic_stations_results[i].type.split('/').pop() + "]"));
        }
    }

    if (ic_stations_results.length > x + 1) {
        _pmenu.AppendMenuSeparator();
        _pmenu.AppendMenuItem(MF_STRING, 10000, 'Next 100 stations');

    }
    if (counter != 0) {
        _pmenu.AppendMenuSeparator();
        _pmenu.AppendMenuItem(MF_STRING, 10001, 'Previous 100 stations');
    }

    _pmenu.AppendMenuSeparator();
    _pmenu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    window.SetCursor(32649);

    FT_MENU.show(_pmenu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Icecast', (idx) => {

    switch (idx) {

    case 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case 10000:
        statustext = "Next 100 stations";
        window.NotifyOthers("tunein", statustext);
        counter++;
        ic_process_menu_next_prev(counter, title);
        break;
    case 10001:
        statustext = "Previous 100 stations";
        window.NotifyOthers("tunein", statustext);
        ic_process_menu_next_prev(counter - 1, title);
        break;
    default:
        if (idx > 0 && ic_stations_results[idx - 1]) {
            ic2mtag(ic_stations_results[idx - 1]);
        }
        break;
    }
    });
}

function ic2mtag(urlOrStation) {
    const stationObj = (urlOrStation && typeof urlOrStation === 'object') ? urlOrStation : null;
    const url = stationObj ? String(stationObj.url || '').trim() : String(urlOrStation || '').trim();
    if (!url) return;
    // The Pro player registers stations directly unless legacy probing is explicitly enabled.
    if (typeof FT_PRO !== 'undefined' && typeof FT_PRO.addDirectStation === 'function' && !FT_PRO.useLegacyProbe()) {
        const rawType = stationObj && stationObj.type ? String(stationObj.type).split('/').pop() : '';
        FT_PRO.addDirectStation({
            name: stationObj && stationObj.name ? stationObj.name : '',
            url: url,
            genre: (stationObj && stationObj.genre) ? stationObj.genre : 'Icecast',
            format: rawType,
            bitrate: (stationObj && stationObj.bitrate) ? String(stationObj.bitrate) : '',
            logo: '',
        }, true, added => {
            statustext = added ? "Added: " + added.name : "Failed to add station";
            window.NotifyOthers("tunein", statustext);
        });
        return;
    }
    statustext = "Processing... " + url + "\n";
    window.NotifyOthers("tunein", statustext);

    let response;
    let stream_name_ffprobe;
    let clean_name;
    let statustext2 = "";
    let statustext3 = "";
    let statustext4 = "";

    let streamid = ('0000000000' + crc32(url)).slice(-10);
    let tempfilename = temp_folder + "!temp" + streamid + ".tags";

    let cmd = url2mtag_bat + " " + "\"" + url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"";
    WshShell.Run(cmd, 0, false);

    let counter = 0;

    let timer = setInterval(() => {
            counter++;
            statustext2 = "(ffprobe) " + (15 - counter);
            window.NotifyOthers("tunein", statustext + statustext2);
            try {
                let ffprobe_file = fso.OpenTextFile(tempfilename, 8);
                ffprobe_file.Close();
                clearInterval(timer);
                statustext2 = "(ffprobe) \u221A ";
                window.NotifyOthers("tunein", statustext + statustext2);
                mtag_it();
            } catch (err) {
                if (counter == 15) {
                    clearInterval(timer);
                    // Never terminate other applications' FFprobe processes.
                    if (utils.FileExists(tempfilename))
                        fso.DeleteFile(tempfilename);
                    statustext = "Process Failed... " + url + "\n";
                    statustext2 = "Failed to ffprobe " + url;
                    window.NotifyOthers("tunein", statustext + statustext2);
                }
            }
        }, 1000);

    function mtag_it() {

        try {
            let temptagarray = utils.ReadTextFile(tempfilename);
            let json_data = _jsonParse(temptagarray);
            json_data = json_data[0];
            response = json_data["@"];
            stream_name_ffprobe = json_data["STREAM_FFPROBE_NAME"];
        } catch (err) {
            statustext = "Process Failed... " + url + "\n";
            statustext3 = "Failed to mtag " + url;
            window.NotifyOthers("tunein", statustext + statustext3);
            console.log(window.Name + " : " + err);
        }

        if (response) {
            statustext3 = "(mtag) ... ";
            window.NotifyOthers("tunein", statustext + statustext2 + statustext3);

            if (!stream_name_ffprobe) {
                clean_name = "Unknown"
            } else {
                clean_name = _fbSanitise(stream_name_ffprobe);
            }

            let folder = mtags_folder + clean_name + " - " + streamid + "\\";
            if (!fso.FolderExists(folder))
                fso.CreateFolder(folder);
            let filename = folder + clean_name + " - " + streamid + ".tags";
            let mtag = utils.ReadTextFile(tempfilename);
            utils.WriteTextFile(filename, he.decode(mtag));
            fso.DeleteFile(tempfilename);

            statustext3 = " (mtag) \u221A ";
            window.NotifyOthers("tunein", statustext + statustext2 + statustext3);

            if (typeof _ftOpenAddedStation === 'function') {
                _ftOpenAddedStation(filename);
            } else {
                WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + filename + '"', 0, false);
            }

            statustext = "Completed... " + url + "\n";
            statustext4 = " (add) \u221A ";
            window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4);

        } else {
            fso.DeleteFile(tempfilename);
            statustext = "Process Failed... " + url + "\n";
            statustext4 = "Unable to create mtag ";
            window.NotifyOthers("tunein", statustext + statustext4);
        }
    }
}
