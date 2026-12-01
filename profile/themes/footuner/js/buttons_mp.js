//Buttons

include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\lodash.min.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\helpers.js');
include(fb.ProfilePath + 'themes\\footuner\\js\\samples\\complete\\js\\panel.js');
include(fb.ProfilePath + 'themes\\footuner\\bin\\he.js');

const userdata_folder = fb.FoobarPath + "user-data\\";
const mp3DirectCut_bat = fb.ProfilePath + "themes\\footuner\\bin\\mp3DirectCut\\mp3DirectCut.bat";
const mp3DirectCut_exe = fb.ProfilePath + "themes\\footuner\\bin\\mp3DirectCut\\mp3DirectCut.exe";
const play_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\play.png";
const pause_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\pause.png";
const stop_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\stop.png";
const previous_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\previous.png";
const next_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\next.png";
const delete_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\delete.png";
const convert_ico = fb.ProfilePath + "themes\\footuner\\images\\buttons\\convert.png";

let panel = new _panel(true);
let buttons = new _buttons();
let bs = 24;

function buttonss() {
    buttons.buttons = {};
    const defs = [
        { key: 'stop', img: { normal: stop_ico }, fn: () => { fb.Stop(); }, tip: 'Stop' },
        { key: 'play', img: { normal: !fb.IsPlaying || fb.IsPaused ? play_ico : pause_ico }, fn: () => { fb.PlayOrPause(); }, tip: !fb.IsPlaying || fb.IsPaused ? 'Play' : 'Pause' },
        { key: 'previous', img: { normal: previous_ico }, fn: () => { fb.Prev(); }, tip: 'Previous' },
        { key: 'next', img: { normal: next_ico }, fn: () => { fb.Next(); }, tip: 'Next' },
        {
            key: 'delete',
            img: { normal: delete_ico },
            fn: () => {
                let selections = fb.GetSelections();
                if (!selections || selections.Count === 0) return;
                if (selections.Count == 1)
                    fb.RunContextCommandWithMetadb("File Operations/Delete File", selections);
                if (selections.Count > 1)
                    fb.RunContextCommandWithMetadb("File Operations/Delete Files", selections);
            },
            tip: 'Delete Selected File(s)'
        },
        {
            key: 'edit',
            img: { normal: convert_ico },
            fn: () => {
                let sel = fb.GetSelection() || fb.GetNowPlaying();
                if (!sel) return;
                let filePath = fb.TitleFormat("%path%").EvalWithMetadb(sel);
                if (!filePath) return;
                let cmd = "\"" + mp3DirectCut_bat + "\" \"" + mp3DirectCut_exe + "\" \"" + filePath + "\"";
                console.log(cmd);
                WshShell.Run(cmd, 0, false);
                fb.Stop();
            },
            tip: 'Edit in mp3DirectCut',
            opts: { badge: 'CUT' }
        }
    ];
    const count = defs.length;
    if (panel.w <= 0 || panel.h <= 0) return;
    const padX = Math.max(4, Math.floor(panel.w * 0.02));
    const maxH = Math.max(12, panel.h - Math.max(4, Math.floor(panel.h * 0.16)));
    bs = Math.max(12, Math.min(maxH, Math.floor((panel.w - padX * 2) / (count * 1.4))));
    const gap = Math.min(Math.floor(bs * 0.45), Math.max(2, Math.floor((panel.w - padX * 2 - bs * count) / (count - 1))));
    const startX = Math.max(2, Math.floor((panel.w - (bs * count + gap * (count - 1))) / 2));
    const posY = Math.max(0, Math.floor((panel.h - bs) / 2));
    for (let i = 0; i < count; i++) {
        const d = defs[i];
        buttons.buttons[d.key] = new _button(startX + i * (bs + gap), posY, bs, bs, d.img, d.fn, d.tip, d.opts);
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
