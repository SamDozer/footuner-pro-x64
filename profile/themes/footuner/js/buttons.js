//Buttons

include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\helpers.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\panel.js');
include(fb.ProfilePath + 'themes\\footuner\\bin\\he.js');

const userdata_folder = fb.FoobarPath + "user-data\\";

const ffprobe_exe = fb.ProfilePath + 'themes\\footuner\\bin\\ffprobe.exe';
const jq_exe = fb.ProfilePath + 'themes\\footuner\\bin\\jq.exe';
const url2mtag_bat = "\"" + fb.ProfilePath + 'themes\\footuner\\bin\\url2mtag.bat' + "\"";
const mtags_folder = userdata_folder + 'mtags\\';
const m3u_folder = userdata_folder + 'm3u\\';
const temp_folder = fb.ProfilePath + 'themes\\footuner\\temp\\';
const add_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\add.png";
const play_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\play.png";
const pause_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\pause.png";
const stop_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\stop.png";
const previous_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\previous.png";
const next_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\next.png";
const addimage_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\addimage.png";
const webpage_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\webpage.png";
const delete_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\delete.png";
const convert_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\convert.png";

let urlreg = new RegExp("http*.://", "i");

if (!fso.FolderExists(mtags_folder))
    fso.CreateFolder(mtags_folder);
if (!fso.FolderExists(m3u_folder))
    fso.CreateFolder(m3u_folder);
if (!fso.FolderExists(temp_folder))
    fso.CreateFolder(temp_folder);

let makeCRCTable = function () {
    let c;
    let crcTable = [];
    for (let n = 0; n < 256; n++) {
        c = n;
        for (let k = 0; k < 8; k++) {
            c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
        }
        crcTable[n] = c;
    }
    return crcTable;
}

let crc32 = function (str) {
    let crcTable = makeCRCTable();
    let crc = 0 ^ (-1);
    for (let i = 0; i < str.length; i++) {
        crc = (crc >>> 8) ^ crcTable[(crc ^ str.charCodeAt(i)) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
}

let statustext = "Idle";
let panel = new _panel(true);
let buttons = new _buttons();
let bs = 24;

function layoutButtons(defs) {
    buttons.buttons = {};
    const count = defs.length;
    if (!count || panel.w <= 0 || panel.h <= 0) return;
    const padX = Math.max(4, Math.min(10, Math.floor(panel.w * 0.015)));
    const padY = Math.max(2, Math.floor(panel.h * 0.08));
    const availW = Math.max(count * 10, panel.w - padX * 2);
    const maxH = Math.max(12, panel.h - padY * 2);
    bs = Math.max(12, Math.min(maxH, Math.floor(availW / (count * 1.32))));
    const gap = count > 1 ? Math.min(Math.floor(bs * 0.42), Math.max(2, Math.floor((availW - bs * count) / (count - 1)))) : 0;
    const totalW = bs * count + gap * (count - 1);
    const startX = Math.max(2, Math.floor((panel.w - totalW) / 2));
    const posY = Math.max(0, Math.floor((panel.h - bs) / 2));
    for (let i = 0; i < count; i++) {
        const d = defs[i];
        buttons.buttons[d.key] = new _button(startX + i * (bs + gap), posY, bs, bs, d.img, d.fn, d.tip, d.opts);
    }
}

function buttonss() {
    layoutButtons([
        {
            key: 'add',
            img: { normal: add_ico },
            fn: () => { fb.RunMainMenuCommand('File/Add Location...'); },
            tip: 'Add Stream URL...'
        },
        {
            key: 'add2mtag',
            img: { normal: add_ico },
            fn: () => {
                let url = "";
                try {
                    statustext = "Add URL & Convert to mtag - Waiting for input.";
                    window.NotifyOthers("mtagger", statustext);
                    url = utils.InputBox(window.ID, "Enter Stream URL (http:// or https://)", "Add URL & Convert to M-TAG", "", true);
                } catch (e) {
                    statustext = "Add Canceled.";
                    window.NotifyOthers("mtagger", statustext);
                    return;
                }
                if (!url || !url.match(urlreg)) {
                    fb.ShowPopupMessage("Please enter a valid http:// or https:// stream URL.", "mtagger");
                    statustext = "Idle.";
                    window.NotifyOthers("mtagger", statustext);
                    return;
                }
                url2mtag(url.trim());
            },
            tip: 'Add Stream URL & Convert to M-TAG',
            opts: { badge: 'TAG' }
        },
        {
            key: 'stop',
            img: { normal: stop_ico },
            fn: () => { fb.Stop(); },
            tip: 'Stop'
        },
        {
            key: 'play',
            img: { normal: !fb.IsPlaying || fb.IsPaused ? play_ico : pause_ico },
            fn: () => { fb.PlayOrPause(); },
            tip: !fb.IsPlaying || fb.IsPaused ? 'Play' : 'Pause'
        },
        {
            key: 'previous',
            img: { normal: previous_ico },
            fn: () => { fb.Prev(); },
            tip: 'Previous Station'
        },
        {
            key: 'next',
            img: { normal: next_ico },
            fn: () => { fb.Next(); },
            tip: 'Next Station'
        },
        {
            key: 'addimage',
            img: { normal: addimage_ico },
            fn: () => { imagefront(); },
            tip: 'Attach Station Logo to M-TAG(s)'
        },
        {
            key: 'webpage',
            img: { normal: webpage_ico },
            fn: () => {
                let streamurl = fb.TitleFormat("[%stream_ffprobe_webpage%]").Eval();
                if (streamurl) {
                    if (streamurl.match(urlreg)) WshShell.Run(streamurl);
                    else WshShell.Run("https://" + streamurl);
                }
            },
            tip: 'Open Station Webpage'
        },
        {
            key: 'delete',
            img: { normal: delete_ico },
            fn: () => { deletefolder(); },
            tip: 'Delete Selected M-TAG(s) & Folder'
        },
        {
            key: 'convert',
            img: { normal: convert_ico },
            fn: () => { convert(); },
            tip: 'Convert Selected URL(s) to M-TAG(s)',
            opts: { badge: 'TAG' }
        },
        {
            key: 'convert2',
            img: { normal: convert_ico },
            fn: () => { convert2(); },
            tip: 'Export Selected Station(s) to M3U',
            opts: { badge: 'M3U' }
        }
    ]);
}

function url2mtag(url) {

    statustext = "Processing... " + url + "\n";
    window.NotifyOthers("mtagger", statustext);

    let response;
    let stream_name_ffprobe;
    let clean_name;
    let statustext2 = "";
    let statustext3 = "";
    let statustext4 = "";

    let streamid = ('0000000000' + crc32(url)).slice(-10);
    let tempfilename = temp_folder + "!temp" + streamid + ".tags";

    let cmd = url2mtag_bat + " " + "\"" + url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"";
    console.log(cmd);
    WshShell.Run(cmd, 0, false);

    let counter = 0;

    let timer = setInterval(() => {
            counter++;
            statustext2 = "(ffprobe) " + (15 - counter);
            window.NotifyOthers("mtagger", statustext + statustext2);
            try {
                let ffprobe_file = fso.OpenTextFile(tempfilename, 8);
                ffprobe_file.Close();
                clearInterval(timer);
                statustext2 = "(ffprobe) \u221A ";
                window.NotifyOthers("mtagger", statustext + statustext2);
                mtag_it();
            } catch (err) {
                if (counter == 15) {
                    clearInterval(timer);
                    let cmd = 'taskkill.exe /F /IM ffprobe.exe';
                    WshShell.Run(cmd, 0, true);
                    if (utils.FileExists(tempfilename))
                        fso.DeleteFile(tempfilename);
                    statustext = "Process Failed... " + url + "\n";
                    statustext2 = "Failed to ffprobe " + url;
                    window.NotifyOthers("mtagger", statustext + statustext2);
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
            window.NotifyOthers("mtagger", statustext + statustext3);
            console.log(window.Name + " : " + err);
			fso.DeleteFile(tempfilename);
        }

        if (response) {
            statustext3 = "(mtag) ... ";
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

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
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

            if (typeof _ftOpenAddedStation === 'function') {
                _ftOpenAddedStation(filename);
            } else {
                WshShell.Run('"' + fb.FoobarPath + 'foobar2000.exe" /immediate "' + filename + '"', 0, false);
            }

            statustext = "Completed... " + url + "\n";
            statustext4 = " (add) \u221A ";
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3 + statustext4);

        } else {
            fso.DeleteFile(tempfilename);
            statustext = "Process Failed... " + url + "\n";
            statustext4 = "Unable to create mtag ";
            window.NotifyOthers("mtagger", statustext + statustext4);
        }

    }
}

function convert() {
    let items = plman.GetPlaylistSelectedItems(plman.ActivePlaylist);
    let count = items.Count;
    if (count == 1) {
        let gmetadb = items[0];
        statustext = "Processing .... " + fb.TitleFormat("%path%").EvalWithMetadb(gmetadb) + "\n";
        window.NotifyOthers("mtagger", statustext);
        tag_single(gmetadb);
    } else {
        let aplidx = plman.ActivePlaylist;
        plman.RemovePlaylistSelection(aplidx);

        async function includefiles() {
            for (let i = 0; i < count; i++) {
                let gmetadb = items[i];
                statustext = "Processing .... (" + (i + 1) + " of " + count + ") " + fb.TitleFormat("%path%").EvalWithMetadb(gmetadb) + "\n";
                window.NotifyOthers("mtagger", statustext);
                await tag_multiple(gmetadb);

            }
            statustext = "Idle.";
            window.NotifyOthers("mtagger", statustext);
        }

        includefiles();

    }
}

function convert2() {
    let items = plman.GetPlaylistSelectedItems(plman.ActivePlaylist);
    let count = items.Count;
    for (let i = 0; i < count; i++) {
        let gmetadb = items[i];
        statustext = "Processing .... Wait for Idle !!!";
        window.NotifyOthers("mtagger", statustext);
        mtag2m3u(gmetadb);
    }
    statustext = "Idle.";
    window.NotifyOthers("mtagger", statustext);
}

function mtag2m3u(gmetadb) {
    if (!gmetadb) return;
    let url = fb.TitleFormat("$if3([$info(@)],[%stream_url%],[%path%])").EvalWithMetadb(gmetadb);
    let streamid = fb.TitleFormat("[%stream_id_crc32%]").EvalWithMetadb(gmetadb);
    let filename = fb.TitleFormat("$if3([%stream_mtagger_name%],[%stream_crb_name%],[%stream_ffprobe_name%],[$info(@)],[%path%])").EvalWithMetadb(gmetadb);
    if (!streamid)
        streamid = ('0000000000' + crc32(url)).slice(-10);
    let tempfilename = m3u_folder + _fbSanitise(filename) + " - " + streamid + ".m3u";
    utils.WriteTextFile(tempfilename, "#EXTM3U\n#EXTINF:-1," + _fbSanitise(filename) + "\n" + url);
    console.log("Created " + tempfilename);
}

function tag_single(gmetadb) {
    let url = fb.TitleFormat("%path%").EvalWithMetadb(gmetadb);

    if (!url.match(urlreg)) {
        fb.ShowPopupMessage("This is not a URL", "mtagger Error");
        statustext = "Idle.";
        window.NotifyOthers("mtagger", statustext);
        return;
    }

    statustext = "Processing... " + url + "\n";
    window.NotifyOthers("mtagger", statustext);

    let response;
    let stream_name_ffprobe;
    let clean_name;
    let statustext2 = "";
    let statustext3 = "";
    let statustext4 = "";

    let streamid = ('0000000000' + crc32(url)).slice(-10);
    let tempfilename = temp_folder + "!temp" + streamid + ".tags";

    let cmd = url2mtag_bat + " " + "\"" + url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"";
    console.log(cmd);
    WshShell.Run(cmd, 0, false);

    let counter = 0;

    let timer = setInterval(() => {
            counter++;
            statustext2 = "(ffprobe) " + (15 - counter);
            window.NotifyOthers("mtagger", statustext + statustext2);
            try {
                let ffprobe_file = fso.OpenTextFile(tempfilename, 8);
                ffprobe_file.Close();
                clearInterval(timer);
                statustext2 = "(ffprobe) \u221A ";
                window.NotifyOthers("mtagger", statustext + statustext2);
                mtag_it();
            } catch (err) {
                if (counter == 15) {
                    clearInterval(timer);
                    let cmd = 'taskkill.exe /F /IM ffprobe.exe';
                    WshShell.Run(cmd, 0, true);
                    if (utils.FileExists(tempfilename))
                        fso.DeleteFile(tempfilename);
                    statustext = "Process Failed... " + url + "\n";
                    statustext2 = "Failed to ffprobe " + url;
                    window.NotifyOthers("mtagger", statustext + statustext2);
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
            window.NotifyOthers("mtagger", statustext + statustext3);
            console.log(window.Name + " : " + err);
        }

        if (response) {
            statustext3 = "(mtag) ... ";
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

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
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

            let aplidx = plman.ActivePlaylist;
            let idxa = plman.GetPlaylistFocusItemIndex(aplidx);
            plman.RemovePlaylistSelection(aplidx);

            let cmd = "\"" + fb.FoobarPath + "foobar2000.exe\" /add /immediate \"" + filename + "\"";
            WshShell.Run(cmd, 0, false);

            statustext = "Completed... " + url + "\n";
            statustext4 = " (add) \u221A ";
            window.NotifyOthers("mtagger", statustext + statustext2 + statustext3 + statustext4);

            window.SetTimeout(function () {
                let selection = plman.GetPlaylistSelectedItems(aplidx);
                plman.InsertPlaylistItems(aplidx, idxa, selection);
                plman.RemovePlaylistSelection(aplidx);
                plman.SetPlaylistSelectionSingle(aplidx, idxa, true);
                plman.EnsurePlaylistItemVisible(aplidx, idxa);
            }, 100);

        } else {
            fso.DeleteFile(tempfilename);
            statustext = "Process Failed... " + url + "\n";
            statustext4 = "Unable to create mtag ";
            window.NotifyOthers("mtagger", statustext + statustext4);
        }

    }

}

function tag_multiple(gmetadb) {
    return new Promise(resolve => {

        let url = fb.TitleFormat("%path%").EvalWithMetadb(gmetadb);

        if (!url.match(urlreg)) {
            resolve();
			return;
        }

        let response;
        let stream_name_ffprobe;
        let clean_name;
        let statustext2 = "";
        let statustext3 = "";
        let statustext4 = "";

        let streamid = ('0000000000' + crc32(url)).slice(-10);
        let tempfilename = temp_folder + "!temp" + streamid + ".tags";

        let cmd = url2mtag_bat + " " + "\"" + url + "\"" + " " + "\"" + tempfilename + "\"" + " " + streamid + " \"" + ffprobe_exe + "\" \"" + jq_exe + "\"";
        console.log(cmd);
        WshShell.Run(cmd, 0, false);

        let counter = 0;

        let timer = setInterval(() => {
                counter++;
                statustext2 = "(ffprobe) " + (15 - counter);
                window.NotifyOthers("mtagger", statustext + statustext2);
                try {
                    let ffprobe_file = fso.OpenTextFile(tempfilename, 8);
                    ffprobe_file.Close();
                    clearInterval(timer);
                    statustext2 = "(ffprobe) \u221A ";
                    window.NotifyOthers("mtagger", statustext + statustext2);
                    mtag_it();
                } catch (err) {
                    if (counter == 15) {
                        clearInterval(timer);
                        let cmd = 'taskkill.exe /F /IM ffprobe.exe';
                        WshShell.Run(cmd, 0, true);
                        if (utils.FileExists(tempfilename))
                            fso.DeleteFile(tempfilename);
                        statustext = "Process Failed... " + url + "\n";
                        statustext2 = "Failed to ffprobe " + url;
                        window.NotifyOthers("mtagger", statustext + statustext2);
                        resolve();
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
                window.NotifyOthers("mtagger", statustext + statustext3);
                console.log(window.Name + " : " + err);
                resolve();
            }

            if (response) {
                statustext3 = "(mtag) ... ";
                window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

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
                window.NotifyOthers("mtagger", statustext + statustext2 + statustext3);

                let cmd = "\"" + fb.FoobarPath + "foobar2000.exe\" /add /immediate \"" + filename + "\"";
                WshShell.Run(cmd, 0, false);

                statustext = "Completed... " + url + "\n";
                statustext4 = " (add) \u221A ";
                window.NotifyOthers("mtagger", statustext + statustext2 + statustext3 + statustext4);
                resolve();

            } else {
                fso.DeleteFile(tempfilename);
                statustext = "Process Failed... " + url + "\n";
                statustext4 = "Unable to create mtag ";
                window.NotifyOthers("mtagger", statustext + statustext4);
                resolve();
            }
        }

    })
}

function imagefront() {
    let aplidx = plman.ActivePlaylist;
    let g_metadb = plman.GetPlaylistSelectedItems(aplidx);
    fb.RunContextCommandWithMetadb("Tagging/Attach pictures/Front cover", g_metadb);
}

function deletefolder() {
    let items = plman.GetPlaylistSelectedItems(plman.ActivePlaylist);
    let count = items.Count;
    let aplidx = plman.ActivePlaylist;
    plman.RemovePlaylistSelection(aplidx);

    for (let i = 0; i < count; i++) {
        let gmetadb = items[i];
        let folder2delete = fb.TitleFormat("$directory_path(%path%)").EvalWithMetadb(gmetadb);
        if (fso.FolderExists(folder2delete))
            fso.DeleteFolder(folder2delete, true);
    }
}
function on_colours_changed() {
    panel.colours_changed();
    window.Repaint();
}

function on_mouse_lbtn_up(x, y, mask) {
    buttons.lbtn_up(x, y, mask);
}

function on_mouse_leave() {
    buttons.leave();
}

function on_mouse_move(x, y) {
    buttons.move(x, y);
}

function on_mouse_rbtn_up(x, y) {
    return panel.rbtn_up(x, y);
}

function on_paint(gr) {
    panel.paint(gr);
    buttons.paint(gr);
}

function on_playback_pause() {
    buttonss();
    window.Repaint();
}

function on_playback_starting() {
    buttonss();
    window.Repaint();
}

function on_playback_stop() {
    buttonss();
    window.Repaint();
}

function on_size() {
    panel.size();
    buttonss();
}
