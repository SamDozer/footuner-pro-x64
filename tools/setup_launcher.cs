// Setup_FooTuner.exe: opens the setup window without a console. All the work is in the scripts next to it.
// Built by tools/build_release.ps1 with the C# compiler that ships with Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("FooTuner Pro x64 Setup")]
[assembly: AssemblyProduct("FooTuner Pro x64")]

static class SetupLauncher
{
    [STAThread]
    static int Main()
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(dir, "Setup_FooTuner.ps1");
        if (!File.Exists(script))
        {
            // Typical cause: the exe was run from inside the zip
            MessageBox.Show("Unzip the whole FooTuner folder first, then run Setup_FooTuner.exe from inside it.", "FooTuner Pro x64 Setup");
            return 1;
        }

        string powershell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        var start = new ProcessStartInfo(powershell, "-NoProfile -ExecutionPolicy Bypass -STA -File \"" + script + "\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = dir
        };
        using (Process p = Process.Start(start))
        {
            p.WaitForExit();
            // The window could not start: show the .bat, which falls back to the text setup
            string bat = Path.Combine(dir, "Setup_FooTuner.bat");
            if (p.ExitCode != 0 && File.Exists(bat))
                Process.Start(new ProcessStartInfo(bat) { WorkingDirectory = dir });
            return p.ExitCode;
        }
    }
}
