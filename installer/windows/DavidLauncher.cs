// DAVID 1.0 Windows No-Console GUI Launcher (C# 5 compatible for .NET Framework 4.x csc.exe)
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("DAVID 1.0")]
[assembly: System.Reflection.AssemblyDescription("DAVID 1.0 — Handball Video Analysis Launcher")]
[assembly: System.Reflection.AssemblyProduct("DAVID 1.0")]
[assembly: System.Reflection.AssemblyCompany("Carlos Lucas")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]

namespace DavidLauncher
{
    static class LangText
    {
        public static string DetectLang()
        {
            string name = CultureInfo.CurrentUICulture.Name.ToLowerInvariant();
            if (name.StartsWith("pt-br")) return "pt-BR";
            if (name.StartsWith("pt")) return "pt-PT";
            if (name.StartsWith("en")) return "en";
            return "de";
        }

        public static string Get(string lang, string key)
        {
            if (lang == "en")
            {
                switch (key)
                {
                    case "title": return "DAVID 1.0 — Handball Video Analysis";
                    case "starting": return "Starting DAVID 1.0…";
                    case "running_local": return "Running locally on your PC";
                    case "running_lan": return "Running + Tablet/Phone Wi-Fi active";
                    case "stopped": return "Stopped";
                    case "open_browser": return "Open in Browser";
                    case "lan_on": return "Enable Tablet / Phone Wi-Fi";
                    case "lan_off": return "Switch to Local Only";
                    case "open_data": return "Open Data Folder";
                    case "quit": return "Quit DAVID";
                    case "show": return "Show Window";
                    case "tray_tip": return "DAVID 1.0 is running in the background";
                    case "missing_app": return "DAVID app files could not be found in:\n{0}\n\nPlease run DAVID-Setup.exe again.";
                    case "missing_py": return "Python runtime could not be found.\nPlease run DAVID-Setup.exe again.";
                    case "start_err": return "Could not start DAVID 1.0:\n{0}";
                    case "port_note": return "Ready — keep this small window open (or minimize to tray).";
                    case "error_title": return "DAVID 1.0 — Notice";
                }
            }
            else if (lang == "pt-PT")
            {
                switch (key)
                {
                    case "title": return "DAVID 1.0 — Análise de Vídeo de Andebol";
                    case "starting": return "A iniciar o DAVID 1.0…";
                    case "running_local": return "Em execução localmente no PC";
                    case "running_lan": return "Em execução + Wi-Fi Tablet/Telemóvel ativo";
                    case "stopped": return "Parado";
                    case "open_browser": return "Abrir no Browser";
                    case "lan_on": return "Ativar Wi-Fi Tablet / Telemóvel";
                    case "lan_off": return "Apenas Local";
                    case "open_data": return "Abrir Pasta de Dados";
                    case "quit": return "Fechar DAVID";
                    case "show": return "Mostrar Janela";
                    case "tray_tip": return "O DAVID 1.0 está a correr em segundo plano";
                    case "missing_app": return "Ficheiros da aplicação não encontrados em:\n{0}\n\nExecute novamente o DAVID-Setup.exe.";
                    case "missing_py": return "Ambiente Python não encontrado.\nExecute novamente o DAVID-Setup.exe.";
                    case "start_err": return "Não foi possível iniciar o DAVID 1.0:\n{0}";
                    case "port_note": return "Pronto — mantenha esta janela aberta (ou minimizada).";
                    case "error_title": return "DAVID 1.0 — Aviso";
                }
            }
            else if (lang == "pt-BR")
            {
                switch (key)
                {
                    case "title": return "DAVID 1.0 — Análise de Vídeo de Handebol";
                    case "starting": return "Iniciando o DAVID 1.0…";
                    case "running_local": return "Rodando localmente no PC";
                    case "running_lan": return "Rodando + Wi-Fi Tablet/Celular ativo";
                    case "stopped": return "Parado";
                    case "open_browser": return "Abrir no Navegador";
                    case "lan_on": return "Ativar Wi-Fi Tablet / Celular";
                    case "lan_off": return "Somente Local";
                    case "open_data": return "Abrir Pasta de Dados";
                    case "quit": return "Sair do DAVID";
                    case "show": return "Mostrar Janela";
                    case "tray_tip": return "O DAVID 1.0 está rodando em segundo plano";
                    case "missing_app": return "Arquivos do aplicativo não encontrados em:\n{0}\n\nExecute o DAVID-Setup.exe novamente.";
                    case "missing_py": return "Ambiente Python não encontrado.\nExecute o DAVID-Setup.exe novamente.";
                    case "start_err": return "Não foi possível iniciar o DAVID 1.0:\n{0}";
                    case "port_note": return "Pronto — mantenha esta janela aberta (ou minimizada).";
                    case "error_title": return "DAVID 1.0 — Aviso";
                }
            }
            // German default
            switch (key)
            {
                case "title": return "DAVID 1.0 — Handball Video-Analyse";
                case "starting": return "DAVID 1.0 wird gestartet…";
                case "running_local": return "Läuft lokal auf diesem PC";
                case "running_lan": return "Läuft + Tablet-/Handy-WLAN aktiv";
                case "stopped": return "Gestoppt";
                case "open_browser": return "Im Browser öffnen";
                case "lan_on": return "Tablet-/Handy-WLAN aktivieren";
                case "lan_off": return "Nur lokal nutzen";
                case "open_data": return "Daten-Ordner öffnen";
                case "quit": return "Beenden";
                case "show": return "Fenster anzeigen";
                case "tray_tip": return "DAVID 1.0 läuft im Hintergrund";
                case "missing_app": return "DAVID-Programmdateien wurden nicht gefunden in:\n{0}\n\nBitte führe DAVID-Setup.exe erneut aus.";
                case "missing_py": return "Die Python-Laufzeitumgebung wurde nicht gefunden.\nBitte führe DAVID-Setup.exe erneut aus.";
                case "start_err": return "DAVID 1.0 konnte nicht gestartet werden:\n{0}";
                case "port_note": return "Bereit — dieses kleine Fenster einfach offen lassen (oder minimieren).";
                case "error_title": return "DAVID 1.0 — Hinweis";
                default: return key;
            }
        }
    }

    class LauncherForm : Form
    {
        private readonly string _lang;
        private readonly string _rootDir;
        private readonly string _appDir;
        private readonly string _dataDir;
        private readonly string _logPath;
        private readonly object _logLock = new object();

        private Process _backendProc;
        private bool _lanMode = false;
        private int _port = 8765;
        private bool _exiting = false;
        private bool _browserOpenedOnce = false;

        private Label _lblStatus;
        private Label _lblUrl;
        private Label _lblHint;
        private Button _btnOpen;
        private Button _btnLan;
        private Button _btnData;
        private Button _btnQuit;
        private Panel _dot;
        private NotifyIcon _tray;
        private System.Windows.Forms.Timer _healthTimer;

        public LauncherForm(string lang, string rootDir)
        {
            _lang = lang;
            _rootDir = rootDir;
            _appDir = Path.Combine(rootDir, "app");
            _dataDir = Path.Combine(rootDir, "data");
            _logPath = Path.Combine(_dataDir, "logs", "launcher.log");

            try
            {
                Directory.CreateDirectory(Path.Combine(_dataDir, "logs"));
            }
            catch { }

            BuildUI();
            BuildTray();

            this.Load += delegate { StartBackend(false, true); };
            this.FormClosing += OnFormClosing;
        }

        private string T(string key) { return LangText.Get(_lang, key); }

        private void Log(string line)
        {
            lock (_logLock)
            {
                try
                {
                    File.AppendAllText(
                        _logPath,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + Environment.NewLine,
                        Encoding.UTF8
                    );
                }
                catch { }
            }
        }

        private void BuildUI()
        {
            Color bg = Color.FromArgb(11, 18, 32);
            Color card = Color.FromArgb(17, 28, 51);
            Color cyan = Color.FromArgb(56, 189, 248);
            Color text = Color.FromArgb(241, 245, 249);
            Color muted = Color.FromArgb(148, 163, 184);
            Color danger = Color.FromArgb(127, 29, 29);

            this.Text = T("title");
            this.ClientSize = new Size(440, 315);
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = bg;
            this.ForeColor = text;
            this.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            try { this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Panel header = new Panel();
            header.Location = new Point(0, 0);
            header.Size = new Size(440, 68);
            header.BackColor = card;
            this.Controls.Add(header);

            PictureBox iconBox = new PictureBox();
            iconBox.Location = new Point(18, 14);
            iconBox.Size = new Size(40, 40);
            iconBox.SizeMode = PictureBoxSizeMode.Zoom;
            try
            {
                if (this.Icon != null) iconBox.Image = this.Icon.ToBitmap();
            }
            catch { }
            header.Controls.Add(iconBox);

            Label titleLbl = new Label();
            titleLbl.Text = "DAVID 1.0";
            titleLbl.Font = new Font("Segoe UI", 14.5f, FontStyle.Bold);
            titleLbl.ForeColor = text;
            titleLbl.Location = new Point(68, 12);
            titleLbl.AutoSize = true;
            header.Controls.Add(titleLbl);

            Label subLbl = new Label();
            subLbl.Text = "Dynamic Assessment, Video, Insights & Data";
            subLbl.Font = new Font("Segoe UI", 8.2f, FontStyle.Regular);
            subLbl.ForeColor = cyan;
            subLbl.Location = new Point(69, 39);
            subLbl.AutoSize = true;
            header.Controls.Add(subLbl);

            Panel statusCard = new Panel();
            statusCard.Location = new Point(20, 86);
            statusCard.Size = new Size(400, 74);
            statusCard.BackColor = card;
            this.Controls.Add(statusCard);

            _dot = new Panel();
            _dot.Location = new Point(16, 20);
            _dot.Size = new Size(12, 12);
            _dot.BackColor = Color.FromArgb(245, 158, 11);
            statusCard.Controls.Add(_dot);

            _lblStatus = new Label();
            _lblStatus.Text = T("starting");
            _lblStatus.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            _lblStatus.ForeColor = text;
            _lblStatus.Location = new Point(36, 15);
            _lblStatus.Size = new Size(348, 22);
            statusCard.Controls.Add(_lblStatus);

            _lblUrl = new Label();
            _lblUrl.Text = "http://127.0.0.1:8765";
            _lblUrl.Font = new Font("Consolas", 9.2f, FontStyle.Regular);
            _lblUrl.ForeColor = cyan;
            _lblUrl.Location = new Point(36, 40);
            _lblUrl.Size = new Size(348, 20);
            statusCard.Controls.Add(_lblUrl);

            _btnOpen = MakeButton(T("open_browser"), new Point(20, 176), new Size(400, 42), Color.FromArgb(37, 99, 235), Color.White);
            _btnOpen.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            _btnOpen.Click += delegate { OpenBrowser(); };
            this.Controls.Add(_btnOpen);

            _btnLan = MakeButton(T("lan_on"), new Point(20, 228), new Size(216, 36), card, text);
            _btnLan.Click += delegate { ToggleLanMode(); };
            this.Controls.Add(_btnLan);

            _btnData = MakeButton(T("open_data"), new Point(244, 228), new Size(176, 36), card, text);
            _btnData.Click += delegate { OpenDataFolder(); };
            this.Controls.Add(_btnData);

            _btnQuit = MakeButton(T("quit"), new Point(316, 274), new Size(104, 28), danger, Color.White);
            _btnQuit.Font = new Font("Segoe UI", 8.8f, FontStyle.Bold);
            _btnQuit.Click += delegate { ExitApp(); };
            this.Controls.Add(_btnQuit);

            _lblHint = new Label();
            _lblHint.Text = T("port_note");
            _lblHint.Font = new Font("Segoe UI", 7.8f, FontStyle.Regular);
            _lblHint.ForeColor = muted;
            _lblHint.Location = new Point(20, 276);
            _lblHint.Size = new Size(290, 30);
            this.Controls.Add(_lblHint);

            _healthTimer = new System.Windows.Forms.Timer();
            _healthTimer.Interval = 1200;
            _healthTimer.Tick += delegate { PollHealth(); };
        }

        private Button MakeButton(string label, Point loc, Size sz, Color back, Color fore)
        {
            Button b = new Button();
            b.Text = label;
            b.Location = loc;
            b.Size = sz;
            b.BackColor = back;
            b.ForeColor = fore;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = Color.FromArgb(30, 41, 59);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private void BuildTray()
        {
            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add(T("open_browser"), null, delegate { OpenBrowser(); });
            menu.Items.Add(T("show"), null, delegate { ShowFromTray(); });
            menu.Items.Add(T("open_data"), null, delegate { OpenDataFolder(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(T("quit"), null, delegate { ExitApp(); });

            _tray = new NotifyIcon();
            _tray.Text = "DAVID 1.0";
            try { _tray.Icon = this.Icon ?? SystemIcons.Application; } catch { _tray.Icon = SystemIcons.Application; }
            _tray.ContextMenuStrip = menu;
            _tray.Visible = true;
            _tray.DoubleClick += delegate { OpenBrowser(); };
        }

        private void ShowFromTray()
        {
            this.Show();
            this.WindowState = FormWindowState.Normal;
            this.Activate();
        }

        private string FindPythonExe()
        {
            string embedded = Path.Combine(_rootDir, "python", "python.exe");
            if (File.Exists(embedded)) return embedded;

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] parts = pathEnv.Split(';');
            foreach (string p in parts)
            {
                string trimmed = p.Trim();
                if (trimmed.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(trimmed, "python.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }
            return null;
        }

        private void StartBackend(bool lanMode, bool autoOpen)
        {
            StopBackend();
            _lanMode = lanMode;
            _port = ReadPreferredPort();

            string appPy = Path.Combine(_appDir, "app.py");
            if (!File.Exists(appPy))
            {
                MessageBox.Show(string.Format(T("missing_app"), _appDir), T("error_title"), MessageBoxButtons.OK, MessageBoxIcon.Warning);
                ExitApp();
                return;
            }

            string pyExe = FindPythonExe();
            if (string.IsNullOrEmpty(pyExe))
            {
                MessageBox.Show(T("missing_py"), T("error_title"), MessageBoxButtons.OK, MessageBoxIcon.Warning);
                ExitApp();
                return;
            }

            _lblStatus.Text = T("starting");
            _dot.BackColor = Color.FromArgb(245, 158, 11);
            _btnLan.Text = _lanMode ? T("lan_off") : T("lan_on");

            string args = "\"" + appPy + "\"" + (_lanMode ? " --lan" : "") + (autoOpen ? " --open" : "");
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = pyExe;
                psi.Arguments = args;
                psi.WorkingDirectory = _appDir;
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = Encoding.UTF8;
                psi.StandardErrorEncoding = Encoding.UTF8;

                psi.EnvironmentVariables["DAVID_DATA_DIR"] = _dataDir;
                psi.EnvironmentVariables["PYTHONUTF8"] = "1";
                psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";

                string binDir = Path.Combine(_appDir, "bin");
                string oldPath = Environment.GetEnvironmentVariable("PATH") ?? "";
                if (Directory.Exists(binDir))
                {
                    psi.EnvironmentVariables["PATH"] = binDir + ";" + oldPath;
                }

                _backendProc = new Process();
                _backendProc.StartInfo = psi;
                _backendProc.EnableRaisingEvents = true;
                _backendProc.OutputDataReceived += OnBackendOutput;
                _backendProc.ErrorDataReceived += OnBackendOutput;
                _backendProc.Start();
                _backendProc.BeginOutputReadLine();
                _backendProc.BeginErrorReadLine();

                Log("Started backend pid=" + _backendProc.Id + " py=" + pyExe + " lan=" + _lanMode);
                _healthTimer.Start();
            }
            catch (Exception ex)
            {
                Log("Start error: " + ex.ToString());
                MessageBox.Show(string.Format(T("start_err"), ex.Message), T("error_title"), MessageBoxButtons.OK, MessageBoxIcon.Error);
                _lblStatus.Text = T("stopped");
                _dot.BackColor = Color.FromArgb(239, 68, 68);
            }
        }

        private void OnBackendOutput(object sender, DataReceivedEventArgs e)
        {
            if (string.IsNullOrEmpty(e.Data)) return;
            Log("[py] " + e.Data);
            // Parse actual chosen port if app.py printed a fallback URL
            int idx = e.Data.IndexOf("http://127.0.0.1:", StringComparison.OrdinalIgnoreCase);
            if (idx >= 0)
            {
                string sub = e.Data.Substring(idx + "http://127.0.0.1:".Length);
                int end = 0;
                while (end < sub.Length && char.IsDigit(sub[end])) end++;
                if (end > 0)
                {
                    int parsed;
                    if (int.TryParse(sub.Substring(0, end), out parsed) && parsed >= 1024 && parsed <= 65535)
                    {
                        _port = parsed;
                        try
                        {
                            File.WriteAllText(Path.Combine(_rootDir, "runtime_port.txt"), parsed.ToString(), Encoding.ASCII);
                        }
                        catch { }
                    }
                }
            }
        }

        private void PollHealth()
        {
            if (_backendProc != null && _backendProc.HasExited)
            {
                _healthTimer.Stop();
                _lblStatus.Text = T("stopped");
                _dot.BackColor = Color.FromArgb(239, 68, 68);
                return;
            }
            string url = "http://127.0.0.1:" + _port;
            _lblUrl.Text = url;
            if (Program.ProbeHealth(_port))
            {
                _dot.BackColor = Color.FromArgb(34, 197, 94);
                _lblStatus.Text = _lanMode ? T("running_lan") : T("running_local");
                if (!_browserOpenedOnce)
                {
                    _browserOpenedOnce = true;
                }
            }
        }

        private int ReadPreferredPort()
        {
            try
            {
                string pfile = Path.Combine(_rootDir, "runtime_port.txt");
                if (File.Exists(pfile))
                {
                    int val;
                    if (int.TryParse(File.ReadAllText(pfile).Trim(), out val) && val >= 1024 && val <= 65535)
                        return val;
                }
            }
            catch { }
            return 8765;
        }

        private void OpenBrowser()
        {
            string url = "http://127.0.0.1:" + _port;
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        private void ToggleLanMode()
        {
            _browserOpenedOnce = true;
            StartBackend(!_lanMode, false);
        }

        private void OpenDataFolder()
        {
            try
            {
                Directory.CreateDirectory(_dataDir);
                Process.Start(new ProcessStartInfo("explorer.exe", "\"" + _dataDir + "\"") { UseShellExecute = true });
            }
            catch { }
        }

        private void StopBackend()
        {
            if (_healthTimer != null) _healthTimer.Stop();
            Process proc = _backendProc;
            _backendProc = null;
            if (proc == null) return;
            try
            {
                if (!proc.HasExited)
                {
                    // Kill process tree cleanly on Windows
                    try
                    {
                        ProcessStartInfo k = new ProcessStartInfo("taskkill", "/PID " + proc.Id + " /T /F");
                        k.CreateNoWindow = true;
                        k.UseShellExecute = false;
                        Process kp = Process.Start(k);
                        if (kp != null) kp.WaitForExit(3000);
                    }
                    catch
                    {
                        proc.Kill();
                    }
                }
            }
            catch { }
            try { proc.Dispose(); } catch { }
        }

        private void ExitApp()
        {
            _exiting = true;
            StopBackend();
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
                _tray = null;
            }
            this.Close();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!_exiting && e.CloseReason == CloseReason.UserClosing)
            {
                // Keep running smoothly in tray so closing the small window never kills an export or session
                e.Cancel = true;
                this.Hide();
                if (_tray != null)
                {
                    _tray.ShowBalloonTip(2500, "DAVID 1.0", T("tray_tip"), ToolTipIcon.Info);
                }
                return;
            }
            StopBackend();
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
                _tray = null;
            }
        }
    }

    static class Program
    {
        public static bool ProbeHealth(int port)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
                req.Proxy = null;
                req.Timeout = 700;
                req.ReadWriteTimeout = 700;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private static int ReadExistingPort(string rootDir)
        {
            try
            {
                string f = Path.Combine(rootDir, "runtime_port.txt");
                if (File.Exists(f))
                {
                    int val;
                    if (int.TryParse(File.ReadAllText(f).Trim(), out val) && val >= 1024 && val <= 65535)
                        return val;
                }
            }
            catch { }
            return 8765;
        }

        [STAThread]
        static int Main(string[] args)
        {
            string lang = LangText.DetectLang();
            foreach (string a in args)
            {
                if (a == "--check")
                {
                    Console.WriteLine("OK");
                    return 0;
                }
                if (a.StartsWith("--lang="))
                {
                    string v = a.Substring(7).Trim();
                    if (v == "de" || v == "en" || v == "pt-PT" || v == "pt-BR") lang = v;
                }
            }

            string rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            bool createdNew;
            using (Mutex mutex = new Mutex(true, @"Local\DAVID10LauncherMutex", out createdNew))
            {
                if (!createdNew)
                {
                    int port = ReadExistingPort(rootDir);
                    if (!ProbeHealth(port)) port = 8765;
                    try
                    {
                        Process.Start(new ProcessStartInfo("http://127.0.0.1:" + port) { UseShellExecute = true });
                    }
                    catch { }
                    return 0;
                }

                // Also guard against a manually started DAVID instance already listening
                int existingPort = ReadExistingPort(rootDir);
                if (ProbeHealth(existingPort))
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo("http://127.0.0.1:" + existingPort) { UseShellExecute = true });
                    }
                    catch { }
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new LauncherForm(lang, rootDir));
                return 0;
            }
        }
    }
}
