//Live365

const live3652mtag_bat = fb.ProfilePath + "themes\\footuner\\bin\\live3652mtag.bat";
const live365_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\live365.png";

let live365_stations_results = [];

let live365_genres_file = fb.ProfilePath + 'themes\\footuner\\live365_genres.json';

let _live365GenresFetching = false;
function live365_genres_get() {
    if (_live365GenresFetching) return;
    _live365GenresFetching = true;
    try {
        let req = new ActiveXObject("Microsoft.XMLHTTP");
        let selection = 'https://api.live365.com/v2/genres';
        req.open('GET', selection, true);
        req.setRequestHeader('User-Agent', "spider_monkey_panel_footuner");
        req.onreadystatechange = () => {
            if (req.readyState == 4) {
                _live365GenresFetching = false;
                if (req.status == 200) {
                    let json_data = _jsonParse(req.responseText);
                    if (Array.isArray(json_data) && json_data.length > 0) {
                        utils.WriteTextFile(live365_genres_file, JSON.stringify(json_data, null, 2));
                    }
                }
            }
        };
        req.send("");
    } catch (e) {
        _live365GenresFetching = false;
    }
}

function live365_main_menu() {
    statustext = "Live365 Main Menu....  ";
    window.NotifyOthers("tunein", statustext);

    if (_isFile(live365_genres_file) == false) {
        statustext = "Live365 Genre List downloading - try again shortly...";
        window.NotifyOthers("tunein", statustext);
        try { live365_genres_get(); } catch (e) {}
        return;
    }
    if (_fileExpired(live365_genres_file, ONE_DAY)) {
        try { live365_genres_get(); } catch (e) {}
    }

    let json_data = _jsonParse(utils.ReadTextFile(live365_genres_file));
    if (!Array.isArray(json_data) || !json_data.length) {
        statustext = "Live365 genres empty - refreshing...";
        window.NotifyOthers("tunein", statustext);
        try { live365_genres_get(); } catch (e) {}
        return;
    }
    let items = json_data.length;

    let subgenres_id_arr = [];
    let subgenres_names_arr = [];

    let _menu = FT_MENU.create();
    _menu.clickSubmenus = true;

    _menu.AppendMenuItem(MF_GRAYED, 0, "Live365 Main Menu");
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 10000, "Search by Name");
    _menu.AppendMenuSeparator();

    let count = 0;
    for (let i = 0; i < json_data.length; i++) {
        count += json_data[i]['playing-stations-count'];
        let subgenrename = "_genre" + i;
        subgenrename = FT_MENU.create();
        subgenrename.AppendTo(_menu, MF_STRING, json_data[i].name + " (" + json_data[i]['playing-stations-count'] + ")");
        for (let j = 0; j < json_data[i]['sub-genres'].length; j++) {
            subgenrename.AppendMenuItem(MF_STRING, json_data[i]['sub-genres'][j].id, json_data[i]['sub-genres'][j].name + " (" + json_data[i]['sub-genres'][j]['playing-stations-count'] + ")");
            subgenres_id_arr.push(json_data[i]['sub-genres'][j].id);
            subgenres_names_arr.push(json_data[i]['sub-genres'][j].name);
        }
    }

    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_GRAYED, 0, "Stations Count: " + count);
    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    FT_MENU.show(_menu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Live365', (idx) => {

    switch (true) {
    case idx == 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case idx == 10000:
        let n_input = "";
        try {
            statustext = "Search Name - Waiting for input.";
            window.NotifyOthers("tunein", statustext);
            n_input = utils.InputBox(window.ID, "ENTER Name", "Search for Name", "", true);
            let selection = 'https://api.live365.com/v2/search';
            let data = {
                "title": n_input
            };
            xmlhttp.open('POST', selection);
            xmlhttp.setRequestHeader('Content-type', 'application/json; charset=UTF-8');
            xmlhttp.setRequestHeader('User-Agent', 'foobar2000');
            xmlhttp.onreadystatechange = () => {
                if (xmlhttp.readyState == 4) {
                    if (xmlhttp.status == 200) {
                        live365_process_menu(xmlhttp.responseText, n_input);
                    }
                }
            }
            xmlhttp.send(JSON.stringify(data));
        } catch (e) {
            statustext = "Search Canceled.";
            window.NotifyOthers("tunein", statustext);
        }

        break;
    default: {
        statustext = "Awaiting Response....  ";
        window.NotifyOthers("tunein", statustext);
        let selection = 'https://api.live365.com/v2/search';
        let data = {
            "genres": [idx]
        };
        xmlhttp.open('POST', selection);
        xmlhttp.setRequestHeader('Content-type', 'application/json; charset=UTF-8');
        xmlhttp.setRequestHeader('User-Agent', 'foobar2000');
        xmlhttp.onreadystatechange = () => {
            if (xmlhttp.readyState == 4) {
                if (xmlhttp.status == 200) {
                    live365_process_menu(xmlhttp.responseText, subgenres_names_arr[subgenres_id_arr.indexOf(idx)]);
                }
            }
        }
        xmlhttp.send(JSON.stringify(data));
        break;
    }
    }
    });
}

function live365_process_menu(selection, title) {
    statustext = "Menu of .... " + title;
    window.NotifyOthers("tunein", statustext);
    let parsed = _jsonParse(selection);
    let json_data = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.stations) ? parsed.stations : []);

    let counter = 0;

    live365_stations_results = [];

    for (let i = 0; i < json_data.length; i++) {
        if (!json_data[i]) continue;
        let station_genres = [];
        let gList = Array.isArray(json_data[i]['genres']) ? json_data[i]['genres'] : [];
        for (let j = 0; j < gList.length; j++) {
            if (gList[j] && gList[j]['name']) {
                station_genres.push(gList[j]['name']);
            }
        }
        let sUrls = Array.isArray(json_data[i]['stream_urls']) ? json_data[i]['stream_urls'] : [];
        let firstUrl = (sUrls[0] && sUrls[0]['url']) ? sUrls[0]['url'] : (json_data[i]['stream-url'] || "");
        if (!firstUrl) continue;

        live365_stations_results.push({
            name: String(json_data[i]['station-name'] || 'Unknown').substring(0, 50),
            url: firstUrl,
            mount_id: json_data[i]['mount-id'] || "",
            logo: json_data[i]['logo'] || "",
            description: json_data[i]['description'] || "",
            genres: station_genres.join(),
        });
    }

    let _menu = FT_MENU.create();
    _menu.clickSubmenus = true;

    _menu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + live365_stations_results.length + ")" + " 0+");
    _menu.AppendMenuSeparator();

    for (let i = 0; i < 100; i++) {
        if (i < live365_stations_results.length) {
            let n = i / 35;
            if ((n != Math.floor(n) == false) && (n != 0)) {
                _menu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                _menu.AppendMenuSeparator();
            }
            _menu.AppendMenuItem(ml_arr.includes(live365_stations_results[i].mount_id) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(live365_stations_results[i].name));
        }
    }

    if (live365_stations_results.length > 100) {
        _menu.AppendMenuSeparator();
        _menu.AppendMenuItem(MF_STRING, 10000, 'Next 100 stations');
    }

    _menu.AppendMenuSeparator();
    _menu.AppendMenuItem(MF_STRING, 0, "<< Close Menu >>");

    window.SetCursor(32649);

    FT_MENU.show(_menu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Live365', (idx) => {

    switch (idx) {

    case 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case 10000:
        statustext = "Next 100 stations";
        window.NotifyOthers("tunein", statustext);
        counter++;
        live365_process_menu_next_prev(counter, title);
        break;
    default:
        if (idx > 0 && live365_stations_results[idx - 1]) {
            live3652mtag(live365_stations_results[idx - 1]);
        }
        break;
    }
    });
}

function live365_process_menu_next_prev(counter, title) {
    let _pmenu = FT_MENU.create();
    _pmenu.clickSubmenus = true;

    _pmenu.AppendMenuItem(MF_GRAYED, 0, (title ? title : "") + " (Total : " + live365_stations_results.length + ") " + (counter * 100) + '+');
    _pmenu.AppendMenuSeparator();

    let x = 0;

    for (let i = (counter * 100); i < (counter * 100) + 100; i++) {
        x = i;

        if (i < live365_stations_results.length) {
            let n = (i - (counter * 100)) / 35;
            if ((n != Math.floor(n) == false) && (n != 0)) {
                _pmenu.AppendMenuItem(MF_GRAYED | MF_MENUBARBREAK, i + 9000, " (+)");
                _pmenu.AppendMenuSeparator();
            }
            _pmenu.AppendMenuItem(ml_arr.includes(live365_stations_results[i].mount_id) ? MF_STRING | MF_CHECKED : MF_STRING, i + 1, _menuEscape(live365_stations_results[i].name));
        }
    }

    if (live365_stations_results.length > x + 1) {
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

    FT_MENU.show(_pmenu, (typeof dirMenuX === 'number' ? dirMenuX : 0), bs, 'Live365', (idx) => {

    switch (idx) {

    case 0:
        statustext = "Idle.";
        window.NotifyOthers("tunein", statustext);
        break;
    case 10000:
        statustext = "Next 100 stations";
        window.NotifyOthers("tunein", statustext);
        counter++;
        live365_process_menu_next_prev(counter, title);
        break;
    case 10001:
        statustext = "Previous 100 stations";
        window.NotifyOthers("tunein", statustext);
        live365_process_menu_next_prev(counter - 1, title);
        break;
    default:
        if (idx > 0 && live365_stations_results[idx - 1]) {
            live3652mtag(live365_stations_results[idx - 1]);
        }
        break;
    }
    });
}

function live3652mtag(station) {
    if (!station || !station.url) return;
    // Zero-binary pure-JS fallback for clean GitHub clones without optional ffprobe.exe / jq.exe
    if ((!utils.FileTest(ffprobe_exe, 'e') || !utils.FileTest(jq_exe, 'e')) && typeof FT_PRO !== 'undefined' && typeof FT_PRO.addDirectStation === 'function') {
        FT_PRO.addDirectStation({
            id: station.mount_id || '',
            name: station.name || 'Radio Station',
            url: station.url,
            genre: station.genres || 'Live365',
            logo: '',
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

    let cmd = "\"" + live3652mtag_bat + "\"" + " " + "\"" + station.url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"" + " " + "\"" + _batEscape(station.name || "Unknown") + "\"" + " " + (station.mount_id || "");
    //console.log(window.Name + " : " + cmd);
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
            if (station.description)
                info += ",\"description\": \"" + station.description.replace(/[\r\n]+/gm, "").replace(/\"/g, "''") + "\"";
            if (station.genres)
                info += ",\"genre_name\":\"" + station.genres + "\"";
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

// Live365 genres cache is refreshed lazily on menu open rather than firing ActiveX HTTP at startup.
