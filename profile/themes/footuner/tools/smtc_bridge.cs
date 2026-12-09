// FooTuner Pro x64 — Native Windows 10/11 SMTC & Pano Scrobbler Bridge
// Compiles cleanly with Windows' built-in .NET Framework 4.x csc.exe (zero third-party dependencies).
// Publishes FIP/NTS/Shazam identified track metadata + cover art to Windows System Media Transport Controls
// so Pano Scrobbler (free Last.fm / ListenBrainz / Discord), Windows 11 media flyout, and media keys work seamlessly.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Windows.Media;
using Windows.Storage;
using Windows.Storage.Streams;

[ComImport, Guid("DDB0472D-C911-4A1F-86D9-DC3D71A95F5A"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
internal interface ISystemMediaTransportControlsInterop {
    [PreserveSig]
    int GetForWindow(IntPtr appWindow, ref Guid riid, [MarshalAs(UnmanagedType.IInspectable)] out object mediaTransportControl);
}

internal sealed class SmtcBridgeForm : Form {
    [DllImport("api-ms-win-core-winrt-l1-1-0.dll", PreserveSig = false)]
    private static extern void RoGetActivationFactory(
        [MarshalAs(UnmanagedType.HString)] string activatableClassId,
        ref Guid iid,
        [MarshalAs(UnmanagedType.IUnknown)] out object factory);

    private readonly string _jsonPath;
    private readonly string _foobarExe;
    private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
    private SystemMediaTransportControls _smtc;
    private System.Windows.Forms.Timer _pollTimer;
    private DateTime _lastWriteUtc = DateTime.MinValue;
    private string _lastThumbPath = "";
    private int _tickCount = 0;

    public SmtcBridgeForm(string jsonPath, string foobarExe) {
        _jsonPath = jsonPath;
        _foobarExe = foobarExe;

        this.Text = "FooTuner Pro Radio";
        this.FormBorderStyle = FormBorderStyle.None;
        this.ShowInTaskbar = false;
        this.StartPosition = FormStartPosition.Manual;
        this.Location = new Point(-32000, -32000);
        this.Size = new Size(1, 1);
        this.Opacity = 0.0;

        this.Load += OnFormLoad;
        this.FormClosed += (s, e) => {
            if (_pollTimer != null) { _pollTimer.Stop(); _pollTimer.Dispose(); }
            try { if (_smtc != null) _smtc.PlaybackStatus = MediaPlaybackStatus.Closed; } catch {}
        };
    }

    private void OnFormLoad(object sender, EventArgs e) {
        try {
            Guid interopIid = new Guid("DDB0472D-C911-4A1F-86D9-DC3D71A95F5A");
            object factory;
            RoGetActivationFactory("Windows.Media.SystemMediaTransportControls", ref interopIid, out factory);
            var interop = (ISystemMediaTransportControlsInterop)factory;
            Guid smtcIid = new Guid("99FA3FF4-1742-42A6-902E-087D41F965EC");
            object obj;
            int hr = interop.GetForWindow(this.Handle, ref smtcIid, out obj);
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);

            _smtc = (SystemMediaTransportControls)obj;
            _smtc.ButtonPressed += OnButtonPressed;
            _smtc.IsEnabled = true;
            _smtc.IsPlayEnabled = true;
            _smtc.IsPauseEnabled = true;
            _smtc.IsStopEnabled = true;
            _smtc.IsNextEnabled = true;
            _smtc.IsPreviousEnabled = true;
        } catch {
            this.Close();
            return;
        }

        _pollTimer = new System.Windows.Forms.Timer();
        _pollTimer.Interval = 1200;
        _pollTimer.Tick += OnPollTick;
        _pollTimer.Start();
        SyncNow();
    }

    private void OnButtonPressed(SystemMediaTransportControls sender, SystemMediaTransportControlsButtonPressedEventArgs args) {
        string flag = "";
        switch (args.Button) {
            case SystemMediaTransportControlsButton.Play:
            case SystemMediaTransportControlsButton.Pause: flag = "/playpause"; break;
            case SystemMediaTransportControlsButton.Stop: flag = "/stop"; break;
            case SystemMediaTransportControlsButton.Next: flag = "/next"; break;
            case SystemMediaTransportControlsButton.Previous: flag = "/prev"; break;
        }
        if (string.IsNullOrEmpty(flag) || string.IsNullOrEmpty(_foobarExe) || !File.Exists(_foobarExe)) return;
        try {
            var psi = new ProcessStartInfo(_foobarExe, flag) { UseShellExecute = false, CreateNoWindow = true };
            Process.Start(psi);
        } catch {}
    }

    private void OnPollTick(object sender, EventArgs e) {
        _tickCount++;
        // Auto-exit cleanly as soon as foobar2000 closes (never linger in background)
        if (_tickCount % 4 == 0) {
            try {
                if (Process.GetProcessesByName("foobar2000").Length == 0) {
                    this.Close();
                    return;
                }
            } catch {}
        }
        SyncNow();
    }

    private static string GetStr(Dictionary<string, object> d, string key) {
        object v;
        return (d != null && d.TryGetValue(key, out v) && v != null) ? v.ToString().Trim() : "";
    }

    private void SyncNow() {
        if (_smtc == null || string.IsNullOrEmpty(_jsonPath) || !File.Exists(_jsonPath)) return;
        try {
            DateTime wt = File.GetLastWriteTimeUtc(_jsonPath);
            if (wt == _lastWriteUtc) return;
            _lastWriteUtc = wt;

            string raw = File.ReadAllText(_jsonPath);
            var data = _json.Deserialize<Dictionary<string, object>>(raw);
            if (data == null) return;

            string status = GetStr(data, "status").ToLowerInvariant();
            string artist = GetStr(data, "artist");
            string title = GetStr(data, "title");
            string album = GetStr(data, "album");
            string station = GetStr(data, "station");
            string coverPath = GetStr(data, "coverPath");

            if (status == "stopped" || status == "closed" || (string.IsNullOrEmpty(artist) && string.IsNullOrEmpty(title))) {
                _smtc.PlaybackStatus = MediaPlaybackStatus.Stopped;
                _smtc.DisplayUpdater.ClearAll();
                _smtc.DisplayUpdater.Update();
                _lastThumbPath = "";
                return;
            }

            var u = _smtc.DisplayUpdater;
            u.Type = MediaPlaybackType.Music;
            u.MusicProperties.Artist = artist;
            u.MusicProperties.Title = title;
            u.MusicProperties.AlbumTitle = !string.IsNullOrEmpty(album) ? album : station;

            if (!string.IsNullOrEmpty(coverPath) && File.Exists(coverPath) && !string.Equals(coverPath, _lastThumbPath, StringComparison.OrdinalIgnoreCase)) {
                try {
                    var op = StorageFile.GetFileFromPathAsync(coverPath);
                    int waited = 0;
                    while (op.Status == Windows.Foundation.AsyncStatus.Started && waited < 2000) {
                        Thread.Sleep(20);
                        waited += 20;
                    }
                    if (op.Status == Windows.Foundation.AsyncStatus.Completed) {
                        var sf = op.GetResults();
                        if (sf != null) {
                            u.Thumbnail = RandomAccessStreamReference.CreateFromFile(sf);
                            _lastThumbPath = coverPath;
                        }
                    }
                } catch {}
            } else if (string.IsNullOrEmpty(coverPath)) {
                u.Thumbnail = null;
                _lastThumbPath = "";
            }

            u.Update();
            _smtc.PlaybackStatus = (status == "paused") ? MediaPlaybackStatus.Paused : MediaPlaybackStatus.Playing;
        } catch {}
    }

    [STAThread]
    private static void Main(string[] args) {
        if (args.Length < 1 || string.IsNullOrWhiteSpace(args[0])) return;
        bool createdNew;
        using (var mutex = new Mutex(true, "Local\\FooTunerProSmtcBridge", out createdNew)) {
            if (!createdNew) return;
            string jsonPath = args[0];
            string fbExe = args.Length >= 2 ? args[1] : "";
            Application.Run(new SmtcBridgeForm(jsonPath, fbExe));
        }
    }
}
