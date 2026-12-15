using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;

static class Launcher
{
    [STAThread]
    static int Main(string[] args)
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
        Process.Start(new ProcessStartInfo(app, string.Join(" ", args.Select(arg => "\"" + arg.Replace("\"", "\\\"") + "\"")))
        {
            UseShellExecute = false
        });
        return 0;
    }
}
