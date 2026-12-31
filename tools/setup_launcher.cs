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
    static int Main(string[] args)
    {
#if BUNDLE
        string temp = Path.Combine(Path.GetTempPath(), "FooTuner-" + Guid.NewGuid().ToString("N"));
        try {
            Directory.CreateDirectory(temp);
            using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("FooTuner.zip"))
            using (var archive = new System.IO.Compression.ZipArchive(payload))
                System.IO.Compression.ZipFileExtensions.ExtractToDirectory(archive, temp);
            string[] roots = Directory.GetDirectories(temp);
            if (roots.Length != 1 || !File.Exists(Path.Combine(roots[0], "install.ps1")))
                throw new InvalidDataException("Invalid setup archive.");
            if (args.Length == 1 && args[0] == "--verify")
                return File.Exists(Path.Combine(roots[0], "Setup_FooTuner.ps1")) ? 0 : 1;
            return Run(roots[0]);
        } catch (Exception ex) {
            if (args.Length == 0) MessageBox.Show(ex.Message, "FooTuner setup");
            return 1;
        } finally {
            try { Directory.Delete(temp, true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
#else
        return Run(AppDomain.CurrentDomain.BaseDirectory);
#endif
    }

    static int Run(string dir)
    {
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
                using (Process fallback = Process.Start(new ProcessStartInfo(bat) { WorkingDirectory = dir })) fallback.WaitForExit();
            return p.ExitCode;
        }
    }
}
