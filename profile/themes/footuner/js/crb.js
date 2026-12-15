//Crb

const crb2mtag_bat = fb.ProfilePath + "themes\\footuner\\bin\\crb2mtag.bat";
const radio_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\radio.png";

let crb_servers = ['https://de1.api.radio-browser.info/', 'https://fr1.api.radio-browser.info/', 'https://nl1.api.radio-browser.info/'];
let crb_server = window.GetProperty('crb_server', 0);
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
    statustext = "CRB Main Menu....  ";
    window.NotifyOthers("tunein", statustext);
    _crbMaybeRefreshCaches();
    let _menu = window.CreatePopupMenu();
    let _csubmenu = window.CreatePopupMenu();
    let _tsubmenu = window.CreatePopupMenu();
    let _submenu = window.CreatePopupMenu();

    _menu.AppendMenuItem(MF_GRAYED, 0, "CRB Main Menu");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 1, "Search by Name");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 2, "Stations by recently changed/added");
    _menu.AppendMenuItem(MF_STRING, 3, "Stations by clicks");
    _menu.AppendMenuItem(MF_STRING, 4, "Stations by votes");
    _menu.AppendMenuItem(MF_STRING, 5, "Stations by recent click");
    _menu.AppendMenuSeparator();
    _csubmenu.AppendTo(_menu, MF_STRING, "Search by Country");
    _tsubmenu.AppendTo(_menu, MF_STRING, "Search by Tag");

    const countryLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    if (!_crbCountriesBuckets) _crbCountriesBuckets = _crbLoadBuckets(crb_countries_file, countryLetters, true);
    let results_countries_idx = [];
    let idz = -1;

    _csubmenu.AppendMenuItem(MF_STRING, 999, "Input Country...");
    _csubmenu.AppendMenuSeparator();

    for (let i = 0; i < countryLetters.length; i++) {
        const letter = countryLetters[i];
        const list = _crbCountriesBuckets.get(letter);
        if (!list || !list.length) continue;
        const submenuname = window.CreatePopupMenu();
        submenuname.AppendTo(_csubmenu, MF_STRING, letter);
        submenuname.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 10000, letter);
        submenuname.AppendMenuSeparator();
        for (let j = 0; j < list.length; j++) {
            idz++;
            submenuname.AppendMenuItem(MF_STRING, idz + 1000, list[j].name);
            results_countries_idx.push(list[j].name);
        }
    }

    const tagLetters = '#1234567890abcdefghijklmnopqrstuvwxyz'.split('');
    if (!_crbTagsBuckets) _crbTagsBuckets = _crbLoadBuckets(crb_tags_file, tagLetters, false);
    let results_tags_idx = [];
    idz = -1;

    _tsubmenu.AppendMenuItem(MF_STRING, 1999, "Input Tag...");
    _tsubmenu.AppendMenuSeparator();
    for (let i = 0; i < tagLetters.length; i++) {
        const letter = tagLetters[i];
        const list = _crbTagsBuckets.get(letter);
        if (!list || !list.length) continue;
        const submenuname = window.CreatePopupMenu();
        submenuname.AppendTo(_tsubmenu, MF_STRING, letter);
        submenuname.AppendMenuItem(MF_GRAYED, i + 10000, letter);
        submenuname.AppendMenuSeparator();
        for (let j = 0; j < list.length; j++) {
            idz++;
            submenuname.AppendMenuItem(MF_STRING, idz + 2000, list[j].name + ' (' + (list[j].stationcount || 0) + ')');
            results_tags_idx.push(list[j].name);
        }
    }
    _menu.AppendMenuSeparator();
    _submenu.AppendTo(_menu, MF_STRING, "CRB Server");
    _.forEach(crb_servers, (item, i) => {
        _submenu.AppendMenuItem(MF_STRING, i + 100, item);
    });
    _submenu.CheckMenuRadioItem(100, 102, crb_server + 100);

    _menu.AppendMenuSeparator();

    if (!_crbStatsCache) _crbStatsCache = _jsonParse(utils.ReadTextFile(crb_stats_file)) || {};
    _menu.AppendMenuItem(MF_GRAYED, 0, "Total Stations: " + (_crbStatsCache.stations != null ? _crbStatsCache.stations : 0));
    _menu.AppendMenuSeparator();

    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    let idx = _menu.TrackPopupMenu((typeof dirMenuX === 'number' ? dirMenuX : 0), bs);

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
            crb_selection = crb_servers[crb_server] + 'json/stations/search?name=' + encodeURIComponent(s_input) + "&order=name";
            crb_back = crb_selection;
            crb_process_menu(crb_selection, s_input);
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }
        break;
    case idx == 2:
        statustext = "Stations by recently changed/added";
        window.NotifyOthers("tunein", statustext);
        crb_selection = crb_servers[crb_server] + 'json/stations/lastchange/500';
        crb_back = crb_selection;
        crb_process_menu(crb_selection, statustext);
        break;
    case idx == 3:
        statustext = "Stations by clicks";
        window.NotifyOthers("tunein", statustext);
        crb_selection = crb_servers[crb_server] + 'json/stations/topclick/500';
        crb_back = crb_selection;
        crb_process_menu(crb_selection, statustext);
        break;
    case idx == 4:
        statustext = "Stations by votes";
        window.NotifyOthers("tunein", statustext);
        crb_selection = crb_servers[crb_server] + 'json/stations/topvote/500';
        crb_back = crb_selection;
        crb_process_menu(crb_selection, statustext);
        break;
    case idx == 5:
        statustext = "Stations by recent click";
        window.NotifyOthers("tunein", statustext);
        crb_selection = crb_servers[crb_server] + 'json/stations/lastclick/500';
        crb_back = crb_selection;
        crb_process_menu(crb_selection, statustext);
        break;
    case idx >= 100 && idx <= 102:
        crb_server = idx - 100;
        window.SetProperty("crb_server", idx - 100);
        statustext = "Server set to " + crb_servers[crb_server];
        window.NotifyOthers("tunein", statustext);
        let n_timer = setTimeout(() => {
                statustext = "Idle.";
                window.NotifyOthers("tunein", statustext);
            }, 2000);
        break;
    case idx == 999:
        let c_input = "";
        try {
            statustext = "Search Country - Waiting for input.";
            window.NotifyOthers("tunein", statustext);
            c_input = utils.InputBox(window.ID, "ENTER Country", "Search for Country", "", true);
            crb_selection = crb_servers[crb_server] + 'json/stations/search?country=' + encodeURIComponent(c_input) + "&order=name";
            crb_back = crb_selection;
            crb_process_menu(crb_selection, c_input);
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }
        break;
    case idx >= 1000 && idx < 1999:
        crb_selection = crb_servers[crb_server] + 'json/stations/search?country=' + encodeURIComponent(results_countries_idx[idx - 1000]) + "&order=name";
        crb_back = crb_selection;
        crb_process_menu(crb_selection, results_countries_idx[idx - 1000]);
        break;
    case idx == 1999:
        let t_input = "";
        try {
            statustext = "Search Tag - Waiting for input.";
            window.NotifyOthers("tunein", statustext);
            t_input = utils.InputBox(window.ID, "ENTER Tag", "Search for Tag", "", true);
            crb_selection = crb_servers[crb_server] + 'json/stations/search?tag=' + encodeURIComponent(t_input) + "&order=name";
            crb_back = crb_selection;
            crb_process_menu(crb_selection, t_input);
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }
        break;
    case idx >= 2000:
        crb_selection = crb_servers[crb_server] + 'json/stations/search?tag=' + encodeURIComponent(results_tags_idx[idx - 2000]) + "&order=name";
        crb_back = crb_selection;
        crb_process_menu(crb_selection, results_tags_idx[idx - 2000]);
        break;
    default:
        break;
    }
}

function crb_process_menu(selection, title) {
    statustext = "Awaiting Response....  " + selection;
    window.NotifyOthers("tunein", statustext);
    xmlhttp.open('GET', selection);
    xmlhttp.setRequestHeader('User-Agent', "foobar2000/spider_monkey_panel_footuner");

    xmlhttp.onreadystatechange = () => {
        if (xmlhttp.readyState == 4) {
            if (xmlhttp.status == 200) {
                statustext = "Menu of .... " + selection;
                window.NotifyOthers("tunein", statustext);
                let json_data = _jsonParse(xmlhttp.responseText);
                if (!Array.isArray(json_data)) json_data = [];

                let counter = 0;

                crb_stations_results = [];

                for (let i = 0; i < json_data.length; i++) {
                    // url_resolved skips resolving, but rotating auth tokens (rj-tok/token/expires/sig) expire across sessions:
                    // fall back to the stable plain url whenever url_resolved is missing or carries a volatile auth token.
                    if (!json_data[i] || !(json_data[i].url_resolved || json_data[i].url)) continue;
                    const _resolved = String(json_data[i].url_resolved || '').trim();
                    const _plain = String(json_data[i].url || '').trim();
                    const _hasAuthToken = /[?&](?:rj-tok|rj-ttl|token|access_token|auth|auth_token|sig|signature|expires|exp|hdnts|hdnea|wmsauthsign|session|sessionid|sid|jwt|x-amz-signature)=/i.test(_resolved);
                    crb_stations_results.push({
                        name: String(json_data[i].name || 'Unknown').substring(0, 50),
                        url: (_resolved && !_hasAuthToken) ? _resolved : (_plain || _resolved),
                        stationuuid: json_data[i].stationuuid,
                        clickcount: json_data[i].clickcount,
                        logo: json_data[i].favicon,
                        country: json_data[i].country,
                        language: json_data[i].language,
                        tags: json_data[i].tags,
                        bitrate: json_data[i].bitrate,
                        codec: json_data[i].codec,
                    });
                }

                let _menu = window.CreatePopupMenu();

                _menu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + crb_stations_results.length + ")" + " 0+");
                _menu.AppendMenuSeparator();

                for (let i = 0; i < 100; i++) {
                    if (i < crb_stations_results.length) {
                        let n = i / 35;
                        if ((n != Math.floor(n) == false) && (n != 0)) {
                            _menu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                            _menu.AppendMenuSeparator();
                        }
                        _menu.AppendMenuItem(ml_arr.includes(crb_stations_results[i].stationuuid) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(crb_stations_results[i].name) + ' [' + crb_stations_results[i].bitrate + " " + crb_stations_results[i].codec + ']' + ' (clicks: ' + crb_stations_results[i].clickcount + ')');
                    }
                }

                if (crb_stations_results.length > 100) {
                    _menu.AppendMenuSeparator();
                    _menu.AppendMenuItem(MF_STRING, 10000, 'Next 100 stations');
                }

                _menu.AppendMenuSeparator();
                _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

                window.SetCursor(32649);

                let idx = _menu.TrackPopupMenu((typeof dirMenuX === 'number' ? dirMenuX : 0), bs);

                switch (idx) {

                case 0:
                    statustext = "Idle.";
                    window.NotifyOthers("tunein", statustext);
                    break;
                case 10000:
                    statustext = "Next 100 stations";
                    window.NotifyOthers("tunein", statustext);
                    counter++;
                    crb_process_menu_next_prev(counter, title);
                    break;
                default:
                    if (idx > 0 && crb_stations_results[idx - 1]) {
                        crb_count(crb_stations_results[idx - 1].stationuuid);
                        crb2mtag(crb_stations_results[idx - 1]);
                    }
                    break;
                }
            }
        }
    }
    xmlhttp.send("");
}

function crb_process_menu_next_prev(counter, title) {
    let _pmenu = window.CreatePopupMenu();

    _pmenu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + crb_stations_results.length + ") " + (counter * 100) + '+');
    _pmenu.AppendMenuSeparator();

    let x;

    for (let i = (counter * 100); i < (counter * 100) + 100; i++) {
        x = i;
        if (i < crb_stations_results.length) {
            let n = (i - (counter * 100)) / 35;
            if ((n != Math.floor(n) == false) && (n != 0)) {
                _pmenu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                _pmenu.AppendMenuSeparator();
            }
            _pmenu.AppendMenuItem(ml_arr.includes(crb_stations_results[i].stationuuid) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(crb_stations_results[i].name) + ' [' + crb_stations_results[i].bitrate + " " + crb_stations_results[i].codec + ']' + ' (' + crb_stations_results[i].clickcount + ' clicks)');
        }
    }

    if (crb_stations_results.length > (counter + 1) * 100) {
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

    let idx = _pmenu.TrackPopupMenu((typeof dirMenuX === 'number' ? dirMenuX : 0), bs);

    switch (idx) {

    case 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case 10000:
        statustext = "Next 100 stations";
        window.NotifyOthers("tunein", statustext);
        counter++;
        crb_process_menu_next_prev(counter, title);
        break;
    case 10001:
        statustext = "Previous 100 stations";
        window.NotifyOthers("tunein", statustext);
        crb_process_menu_next_prev(counter - 1, title);
        break;
    default:
        if (idx > 0 && crb_stations_results[idx - 1]) {
            crb_count(crb_stations_results[idx - 1].stationuuid);
            crb2mtag(crb_stations_results[idx - 1]);
        }
        break;
    }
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
    let req = new ActiveXObject("Microsoft.XMLHTTP");
    let selection = crb_servers[crb_server] + 'json/countries';
    req.open('GET', selection, true);
    req.setRequestHeader('User-Agent', "spider_monkey_panel_footuner");
    req.onreadystatechange = () => {
        if (req.readyState == 4) {
            if (req.status == 200) {
                let json_data = _jsonParse(req.responseText);
                if (Array.isArray(json_data) && json_data.length > 0) {
                    utils.WriteTextFile(crb_countries_file, JSON.stringify(json_data, null, 2));
                    _crbCountriesBuckets = null;
                }
            }
        }
    };
    req.send("");
}

function crb_tags_get() {
    let req = new ActiveXObject("Microsoft.XMLHTTP");
    let selection = crb_servers[crb_server] + 'json/tags';
    req.open('GET', selection, true);
    req.setRequestHeader('User-Agent', "spider_monkey_panel_footuner");
    req.onreadystatechange = () => {
        if (req.readyState == 4) {
            if (req.status == 200) {
                let json_data = _jsonParse(req.responseText);
                if (Array.isArray(json_data) && json_data.length > 0) {
                    utils.WriteTextFile(crb_tags_file, JSON.stringify(json_data, null, 2));
                    _crbTagsBuckets = null;
                }
            }
        }
    };
    req.send("");
}

function crb_stats_get() {
    let req = new ActiveXObject("Microsoft.XMLHTTP");
    let selection = crb_servers[crb_server] + 'json/stats';
    req.open('GET', selection, true);
    req.setRequestHeader('User-Agent', "spider_monkey_panel_footuner");
    req.onreadystatechange = () => {
        if (req.readyState == 4) {
            if (req.status == 200) {
                let json_data = _jsonParse(req.responseText);
                if (json_data && typeof json_data.stations !== 'undefined') {
                    utils.WriteTextFile(crb_stats_file, JSON.stringify(json_data, null, 2));
                    _crbStatsCache = json_data;
                }
            }
        }
    };
    req.send("");
}

function crb2mtag(station) {
    if (!station || !station.url) return;
    // Zero-binary pure-JS fallback for clean GitHub clones without optional ffprobe.exe / jq.exe
    if ((!utils.FileTest(ffprobe_exe, 'e') || !utils.FileTest(jq_exe, 'e')) && typeof FT_PRO !== 'undefined' && typeof FT_PRO.addDirectStation === 'function') {
        const added = FT_PRO.addDirectStation({
            id: station.stationuuid || '',
            name: station.name || 'Radio Station',
            url: station.url,
            genre: station.tags || station.country || 'Internet Radio',
            format: station.codec || '',
            bitrate: station.bitrate ? String(station.bitrate) : '',
            logo: '',
        }, true);
        if (added) {
            statustext = "Added: " + added.name;
            window.NotifyOthers("tunein", statustext);
            return;
        }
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
                    let cmd = 'taskkill.exe /F /IM ffprobe.exe';
                    WshShell.Run(cmd, 0, true);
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
