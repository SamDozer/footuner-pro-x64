//Crb

const crb2mtag_bat = fb.ProfilePath + "themes\\footuner\\bin\\crb2mtag.bat";
const radio_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\radio.png";

let crb_servers = ['https://de1.api.radio-browser.info/', 'https://fi1.api.radio-browser.info/', 'https://all.api.radio-browser.info/'];
// The server choice is shared between panels (the Stations overlay shows it), so it lives in settings.ini.
let crb_server = (function () {
    let v = window.GetProperty('crb_server', 0);
    try { if (typeof FT_PRO !== 'undefined') v = utils.ReadINI(FT_PRO.USER_DATA_DIR + 'settings.ini', 'crb', 'server', v); } catch (e) {}
    v = Number(v) || 0;
    return Math.max(0, Math.min(crb_servers.length - 1, v));
})();
let crb_countries_file = fb.ProfilePath + 'themes\\footuner\\crb_countries.json';
let crb_tags_file = fb.ProfilePath + 'themes\\footuner\\crb_tags.json';
let crb_stats_file = fb.ProfilePath + 'themes\\footuner\\crb_stats.json';
let crb_back;
let crb_selection;
let crb_stations_results = [];

let _crbCountriesBuckets = null;
let _crbTagsBuckets = null;
let _crbStatsCache = null;
let _crbRefreshChecked = false;
let _crbSearchSeq = 0;
let _crbSearchTimer = null;
let _crbSearchXhr = null;
let _crbSearchEarly = null;
const _crbPendingHttp = new Map();
const CRB_TIMEOUT_MS = 15000;

function _crbClearSearchTimer() {
    if (_crbSearchTimer !== null) {
        try { clearTimeout(_crbSearchTimer); } catch (e) {}
        _crbSearchTimer = null;
    }
}

function _crbHandleSearchResponse(seq, ok, status, responseText, selection, title) {
    if (seq !== _crbSearchSeq) return;
    _crbClearSearchTimer();
    _crbSearchXhr = null;
    if (ok && status >= 200 && status < 300) {
        statustext = "Menu of .... " + selection;
        window.NotifyOthers("tunein", statustext);
        let json_data = _jsonParse(responseText);
        if (!Array.isArray(json_data)) json_data = [];
        crb_stations_results = [];
        for (let i = 0; i < json_data.length; i++) {
            const d = json_data[i];
            if (!d || !(d.url_resolved || d.url)) continue;
            // url_resolved skips resolving, but rotating auth tokens (rj-tok/token/expires/sig) expire across sessions:
            // fall back to the stable plain url whenever url_resolved is missing or carries a volatile auth token.
            const _resolved = String(d.url_resolved || '').trim();
            const _plain = String(d.url || '').trim();
            const _hasAuthToken = /[?&](?:rj-tok|rj-ttl|token|access_token|auth|auth_token|sig|signature|expires|exp|hdnts|hdnea|wmsauthsign|session|sessionid|sid|jwt|x-amz-signature)=/i.test(_resolved);
            crb_stations_results.push({
                name: String(d.name || 'Unknown').substring(0, 80),
                url: (_resolved && !_hasAuthToken) ? _resolved : (_plain || _resolved), stationuuid: d.stationuuid,
                clickcount: d.clickcount, logo: d.favicon,
                country: d.country, language: d.language,
                tags: d.tags, bitrate: d.bitrate, codec: d.codec
            });
        }
        window.NotifyOthers('footuner_crb_ui_stations', JSON.stringify({
            title: title || 'Radio Browser', stations: crb_stations_results
        }));
    } else {
        window.NotifyOthers('footuner_crb_ui_error', 'Radio Browser request failed: ' + (status ? ('HTTP ' + status) : 'timed out'));
    }
}

function handleCrbHttpDone(taskId, success, responseText, status) {
    if (_crbSearchEarly && !_crbPendingHttp.has(taskId)) {
        if (!_crbSearchEarly.has(taskId)) {
            _crbSearchEarly.set(taskId, { ok: !!success, status: success ? (status || 200) : (status || 0), body: String(responseText || '') });
            return true;
        }
    }
    const entry = _crbPendingHttp.get(taskId);
    if (!entry) return false;
    _crbPendingHttp.delete(taskId);
    _crbHandleSearchResponse(entry.seq, !!success, success ? (status || 200) : (status || 0), responseText || '', entry.selection, entry.title);
    return true;
}

function _crbFetchCacheJson(url, onOk) {
    let req;
    try { req = new ActiveXObject("Microsoft.XMLHTTP"); } catch (e) { return; }
    let done = false;
    const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { req.onreadystatechange = function () {}; req.abort(); } catch (e) {}
    }, CRB_TIMEOUT_MS);
    try {
        req.open('GET', url, true);
        req.setRequestHeader('User-Agent', "FooTunerPro/" + ((typeof FT_PRO !== 'undefined' && FT_PRO.APP_VERSION) ? FT_PRO.APP_VERSION : '3.2.0'));
        req.onreadystatechange = () => {
            if (done || req.readyState != 4) return;
            done = true;
            try { clearTimeout(timer); } catch (e) {}
            if (req.status == 200) onOk(req.responseText);
        };
        req.send("");
    } catch (e) {
        done = true;
        try { clearTimeout(timer); } catch (err) {}
    }
}

function _crbMaybeRefreshCaches() {
    if (_crbRefreshChecked) return;
    _crbRefreshChecked = true;
    try {
        if (_isFile(crb_countries_file) == false || _fileExpired(crb_countries_file, ONE_DAY)) crb_countries_get();
        if (_isFile(crb_tags_file) == false || _fileExpired(crb_tags_file, ONE_DAY)) crb_tags_get();
        if (_isFile(crb_stats_file) == false || _fileExpired(crb_stats_file, ONE_DAY)) crb_stats_get();
    } catch (e) {}
}

function _crbLoadBuckets(filePath, alphabet, upperCase) {
    let json_data = _jsonParse(utils.ReadTextFile(filePath));
    if (!Array.isArray(json_data)) json_data = [];
    const buckets = new Map();
    for (let i = 0; i < alphabet.length; i++) buckets.set(alphabet[i], []);
    for (let j = 0; j < json_data.length; j++) {
        const item = json_data[j];
        if (!item || typeof item.name !== 'string' || !item.name.length) continue;
        const ch = upperCase ? item.name.charAt(0).toUpperCase() : item.name.charAt(0).toLowerCase();
        const arr = buckets.get(ch);
        if (arr) arr.push(item);
    }
    return buckets;
}

function crb_main_menu() {
    statustext = "CRB Main Menu....";
    window.NotifyOthers("tunein", statustext);
    _crbMaybeRefreshCaches();
    // The graphical menu is rendered by the standard layout's Stations panel.
    window.NotifyOthers("footuner_crb_ui_open", String(typeof dirMenuX === 'number' ? dirMenuX : 0));
}

function crb_process_menu(selection, title) {
    const seq = ++_crbSearchSeq;
    _crbClearSearchTimer();
    if (_crbSearchXhr) {
        try { _crbSearchXhr.onreadystatechange = function () {}; _crbSearchXhr.abort(); } catch (e) {}
        _crbSearchXhr = null;
    }
    statustext = "Awaiting Response....  " + selection;
    window.NotifyOthers("tunein", statustext);
    _crbSearchTimer = setTimeout(() => {
        if (seq === _crbSearchSeq) {
            if (_crbSearchXhr) { try { _crbSearchXhr.abort(); } catch (e) {} _crbSearchXhr = null; }
            window.NotifyOthers('footuner_crb_ui_error', 'Radio Browser request timed out');
        }
    }, CRB_TIMEOUT_MS);

    if (typeof on_http_request_done === 'function' && typeof utils.HTTPRequestAsync === 'function') {
        const early = new Map();
        const prev = _crbSearchEarly;
        _crbSearchEarly = early;
        let tid = -1;
        try {
            const ua = 'FooTunerPro/' + ((typeof FT_PRO !== 'undefined' && FT_PRO.APP_VERSION) ? FT_PRO.APP_VERSION : '3.2.0');
            tid = utils.HTTPRequestAsync(0, selection, JSON.stringify({ 'User-Agent': ua }));
        } catch (e) {
            tid = -1;
        } finally {
            _crbSearchEarly = prev;
        }
        if (early.has(tid)) {
            const res = early.get(tid);
            _crbHandleSearchResponse(seq, res.ok, res.status, res.body, selection, title);
            return;
        }
        if (typeof tid === 'number' && tid >= 0) {
            _crbPendingHttp.set(tid, { seq: seq, selection: selection, title: title });
            return;
        }
    }

    try {
        const req = new ActiveXObject("Microsoft.XMLHTTP");
        _crbSearchXhr = req;
        req.open('GET', selection, true);
        req.setRequestHeader('User-Agent', "foobar2000/spider_monkey_panel_footuner");
        req.onreadystatechange = () => {
            if (req.readyState == 4) {
                if (seq !== _crbSearchSeq) return;
                _crbHandleSearchResponse(seq, req.status == 200, req.status, req.responseText, selection, title);
            }
        };
        req.send("");
    } catch (e) {
        _crbHandleSearchResponse(seq, false, 0, '', selection, title);
    }
}

function crb_process_menu_next_prev(counter, title) {
    window.NotifyOthers('footuner_crb_ui_page', String(counter));
}

function crb_count(stationuuid) {
    let xmlhttp = new ActiveXObject("Microsoft.XMLHTTP");
    let selection = crb_servers[crb_server] + 'json/url/' + stationuuid;
    xmlhttp.open('GET', selection);
    xmlhttp.setRequestHeader('User-Agent', "foobar2000/spider_monkey_panel_footuner");
    xmlhttp.onreadystatechange = () => {
        if (xmlhttp.readyState == 4) {
            if (xmlhttp.status == 200) {
                console.log(xmlhttp.responseText);
            }
        }
    }
    xmlhttp.send("");
}

function crb_countries_get() {
    _crbFetchCacheJson(crb_servers[crb_server] + 'json/countries', (body) => {
        const json_data = _jsonParse(body);
        if (Array.isArray(json_data) && json_data.length > 0) {
            utils.WriteTextFile(crb_countries_file, JSON.stringify(json_data, null, 2));
            _crbCountriesBuckets = null;
        }
    });
}

function crb_tags_get() {
    _crbFetchCacheJson(crb_servers[crb_server] + 'json/tags', (body) => {
        const json_data = _jsonParse(body);
        if (Array.isArray(json_data) && json_data.length > 0) {
            utils.WriteTextFile(crb_tags_file, JSON.stringify(json_data, null, 2));
            _crbTagsBuckets = null;
        }
    });
}

function crb_stats_get() {
    _crbFetchCacheJson(crb_servers[crb_server] + 'json/stats', (body) => {
        const json_data = _jsonParse(body);
        if (json_data && typeof json_data.stations !== 'undefined') {
            utils.WriteTextFile(crb_stats_file, JSON.stringify(json_data, null, 2));
            _crbStatsCache = json_data;
        }
    });
}

function crb2mtag(station) {
    if (!station || !station.url) return;
    // The Pro player registers stations directly unless legacy probing is explicitly enabled.
    if (typeof FT_PRO !== 'undefined' && typeof FT_PRO.addDirectStation === 'function' && !FT_PRO.useLegacyProbe()) {
        FT_PRO.addDirectStation({
            id: station.stationuuid || '',
            name: station.name || 'Radio Station',
            url: station.url,
            genre: station.tags || station.country || 'Internet Radio',
            format: station.codec || '',
            bitrate: station.bitrate ? String(station.bitrate) : '',
            logo: '', logoSource: station.logo || '',
        }, true, added => {
            statustext = added ? "Added: " + added.name : "Failed to add station";
            window.NotifyOthers("tunein", statustext);
        });
        return;
    }
    statustext = "Processing... " + station.url + "\n";
    window.NotifyOthers("tunein", statustext);

    let response;
    let stream_name_ffprobe;
    let streamid = ('0000000000' + crc32(station.url)).slice(-10);
    let tempfilename = temp_folder + "!temp" + streamid + ".tags";
    let clean_name;
    let statustext2 = "";
    let statustext3 = "";
    let statustext4 = "";
    let statustext5 = "";

    let cmd = "\"" + crb2mtag_bat + "\"" + " " + "\"" + station.url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"" + " " + "\"" + _batEscape(station.name || "Unknown") + "\"" + " " + (station.stationuuid || "");
    //console.log(cmd);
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
                    statustext = "Process Failed... " + station.url + "\n";
                    statustext2 = "Failed to ffprobe " + station.url;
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
            statustext = "Process Failed... " + station.url + "\n";
            statustext3 = "Failed to mtag " + station.url;
            window.NotifyOthers("tunein", statustext + statustext3);
            console.log(window.Name + " : " + err);
        }
        if (response) {
            statustext3 = "(mtag) ... ";
            window.NotifyOthers("tunein", statustext + statustext2 + statustext3);
            if (station.name) {
                clean_name = _fbSanitise(station.name);
            } else if (stream_name_ffprobe) {
                clean_name = _fbSanitise(stream_name_ffprobe);
            } else
                clean_name = "Unknown";

            let folder = mtags_folder + clean_name + " - " + streamid + "\\";
            if (!fso.FolderExists(folder))
                fso.CreateFolder(folder);

            let filename_info_json = folder + _fbSanitise(station.name) + " - " + streamid + ".info.json";

            let info = "{\"body\": [{\"name\": \"" + clean_name + "\"";
            if (station.country)
                info += ",\"location\": \"" + station.country + "\"";
            if (station.language)
                info += ",\"language\":\"" + station.language + "\"";
            if (station.tags)
                info += ",\"genre_name\":\"" + station.tags + "\"";
            info += "}]}";
            utils.WriteTextFile(filename_info_json, info);

            let filename = folder + clean_name + " - " + streamid + ".tags";
            let mtag = utils.ReadTextFile(tempfilename);

            utils.WriteTextFile(filename, he.decode(mtag));

            fso.DeleteFile(tempfilename);

            statustext3 = " (mtag) \u221A ";
            window.NotifyOthers("tunein", statustext + statustext2 + statustext3);

            if (station.logo) {

                let imagefile = folder + _fbSanitise(clean_name) + " - " + streamid;
                let logoext = station.logo.split('?')[0];
                logoext = logoext.split('.').pop();

                cmd = "cscript //nologo \"" + download_vbs + "\" \"" + station.logo + "\" \"" + imagefile + "." + logoext + "\"";
				//console.log(cmd);
                WshShell.Run(cmd, 0, false);

                counter = 0;

                let timer2 = setInterval(() => {
                        counter++;
                        statustext4 = " (logo) " + (15 - counter);
                        window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4);

                        if (utils.IsFile(imagefile + "." + logoext)) {
                            clearInterval(timer2);
                            statustext4 = " (logo) \u221A ";
                            window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4);
                            add_mtag();

                        } else if (counter == 15) {
                            clearInterval(timer2);
                            statustext4 = " (logo) x";
                            console.log(window.Name + " : Logo download failed. URL: " + station.logo);
                            window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4);
                            add_mtag();
                        }

                    }, 1000);
            } else {
                statustext4 = " (logo) N/A ";
                window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4);
                add_mtag();

            }

            function add_mtag() {
                if (typeof _ftOpenAddedStation === 'function') {
                    _ftOpenAddedStation(filename);
                } else {
                    WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + filename + '"', 0, false);
                }
                statustext = "Completed... " + station.url + "\n";
                statustext5 = " (add) \u221A ";
                window.NotifyOthers("tunein", statustext + statustext2 + statustext3 + statustext4 + statustext5);

            }

        } else {
            fso.DeleteFile(tempfilename);
            console.log(window.Name + " : " + "Unable to create mtag");
            statustext = "Process Failed... " + station.url + "\n";
            statustext4 = "Unable to create mtag ";
            window.NotifyOthers("tunein", statustext + statustext4);
            return;
        }

    }
}

// CRB caches are refreshed lazily on menu open rather than firing ActiveX HTTP at startup.
