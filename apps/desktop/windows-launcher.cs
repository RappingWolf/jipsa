using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class Launcher
{
    [STAThread]
    static int Main()
    {
        string versions = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "versions");
        string current = Path.Combine(versions, "current");
        string build = File.Exists(current) ? File.ReadAllText(current).Trim() : "";
        string app = Path.Combine(Path.Combine(versions, build), "Jipsa.exe");
        if (build.Length == 0 || !File.Exists(app))
        {
            MessageBox.Show("Jipsa is not installed completely. Run the install command again.", "Jipsa");
            return 1;
        }
        string line = Environment.CommandLine.TrimStart();
        int end = line.StartsWith("\"") ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
        Process.Start(new ProcessStartInfo(app, end <= 0 ? "" : line.Substring(end).TrimStart())
        {
            UseShellExecute = false
        });
        return 0;
    }
}
