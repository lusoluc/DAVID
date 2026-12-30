// DAVID 1.0 Foolproof Windows 1-Click Installer & Uninstaller (C# 5 compatible for .NET Framework 4.x csc.exe)
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("DAVID 1.0 Setup")]
[assembly: System.Reflection.AssemblyDescription("DAVID 1.0 — 1-Click Installer for Windows")]
[assembly: System.Reflection.AssemblyProduct("DAVID 1.0")]
[assembly: System.Reflection.AssemblyCompany("Carlos Lucas")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]

namespace DavidSetup
{
    class SetupOptions
    {
        public bool Silent = false;
        public bool Uninstall = false;
        public bool NoShortcuts = false;
        public bool NoRegistry = false;
        public bool NoLaunch = false;
        public bool UseSystemPython = false;
        public string InstallDir = null;
        public string SourceZip = null;
        public string OfflineDir = null;
        public string Lang = null;
    }

    static class SetupI18n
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
                    case "win_title": return "DAVID 1.0 — Setup";
                    case "headline": return "DAVID 1.0";
                    case "subline": return "Handball Video Analysis — Free & Local";
                    case "bullet1": return "✓  100% free — no account, no cloud, no videos uploaded";
                    case "bullet2": return "✓  No administrator rights required";
                    case "bullet3": return "✓  Python & FFmpeg are installed automatically for you";
                    case "install_btn": return "Install Now";
                    case "cancel_btn": return "Cancel";
                    case "progress_title": return "Installing DAVID 1.0…";
                    case "progress_wait": return "Please wait a moment. Everything runs automatically.";
                    case "step1": return "Step 1/5 — Checking disk space & folders…";
                    case "step2": return "Step 2/5 — Downloading DAVID 1.0…";
                    case "step2_offline": return "Step 2/5 — Extracting DAVID 1.0…";
                    case "step3": return "Step 3/5 — Setting up Python runtime…";
                    case "step3_pip": return "Step 3/5 — Installing required components…";
                    case "step3_skip": return "Step 3/5 — Using existing Python runtime…";
                    case "step4": return "Step 4/5 — Setting up FFmpeg video engine…";
                    case "step5": return "Step 5/5 — Creating desktop icon & launcher…";
                    case "done_title": return "All done! DAVID 1.0 is ready.";
                    case "done_desc": return "A DAVID 1.0 icon is now on your Desktop and Start Menu. Click below to start right away.";
                    case "launch_btn": return "Start DAVID 1.0";
                    case "close_btn": return "Close";
                    case "err_title": return "Installation could not be completed";
                    case "err_hint": return "Please check your internet connection or firewall and try again. Your personal videos and data were not touched.";
                    case "copy_log": return "Copy Error Log";
                    case "log_copied": return "Copied!";
                    case "retry_btn": return "Try Again";
                    case "disk_low": return "Not enough free disk space on drive {0}. Please free up at least 450 MB and try again.";
                    case "uninst_title": return "Uninstall DAVID 1.0";
                    case "uninst_keep": return "Do you want to KEEP your personal videos, teams and database?\n\nYes = Keep data (recommended)\nNo = Delete everything";
                    case "uninst_done": return "DAVID 1.0 has been removed cleanly.";
                    case "uninst_lnk": return "Uninstall DAVID 1.0";
                    case "already_running": return "DAVID 1.0 Setup is already running.";
                }
            }
            else if (lang == "pt-PT")
            {
                switch (key)
                {
                    case "win_title": return "DAVID 1.0 — Instalação";
                    case "headline": return "DAVID 1.0";
                    case "subline": return "Análise de Vídeo de Andebol — Gratuito e Local";
                    case "bullet1": return "✓  100% gratuito — sem conta, sem nuvem, vídeos sempre locais";
                    case "bullet2": return "✓  Não precisa de permissões de administrador";
                    case "bullet3": return "✓  Python e FFmpeg são instalados automaticamente";
                    case "install_btn": return "Instalar Agora";
                    case "cancel_btn": return "Cancelar";
                    case "progress_title": return "A instalar o DAVID 1.0…";
                    case "progress_wait": return "Por favor aguarde um momento. Tudo decorre automaticamente.";
                    case "step1": return "Passo 1/5 — A verificar espaço em disco…";
                    case "step2": return "Passo 2/5 — A transferir o DAVID 1.0…";
                    case "step2_offline": return "Passo 2/5 — A extrair o DAVID 1.0…";
                    case "step3": return "Passo 3/5 — A configurar o ambiente Python…";
                    case "step3_pip": return "Passo 3/5 — A instalar os componentes necessários…";
                    case "step3_skip": return "Passo 3/5 — A usar o Python existente…";
                    case "step4": return "Passo 4/5 — A configurar o motor de vídeo FFmpeg…";
                    case "step5": return "Passo 5/5 — A criar atalho no ambiente de trabalho…";
                    case "done_title": return "Concluído! O DAVID 1.0 está pronto.";
                    case "done_desc": return "O ícone DAVID 1.0 está agora no seu Ambiente de Trabalho e Menu Iniciar.";
                    case "launch_btn": return "Iniciar DAVID 1.0";
                    case "close_btn": return "Fechar";
                    case "err_title": return "Não foi possível concluir a instalação";
                    case "err_hint": return "Verifique a sua ligação à Internet ou firewall e tente novamente. Os seus vídeos e dados não foram alterados.";
                    case "copy_log": return "Copiar Registo de Erros";
                    case "log_copied": return "Copiado!";
                    case "retry_btn": return "Tentar Novamente";
                    case "disk_low": return "Espaço insuficiente no disco {0}. Liberte pelo menos 450 MB e tente novamente.";
                    case "uninst_title": return "Desinstalar DAVID 1.0";
                    case "uninst_keep": return "Deseja MANTER os seus vídeos, equipas e base de dados?\n\nSim = Manter dados (recomendado)\nNão = Apagar tudo";
                    case "uninst_done": return "O DAVID 1.0 foi removido com sucesso.";
                    case "uninst_lnk": return "Desinstalar DAVID 1.0";
                    case "already_running": return "O instalador do DAVID 1.0 já está aberto.";
                }
            }
            else if (lang == "pt-BR")
            {
                switch (key)
                {
                    case "win_title": return "DAVID 1.0 — Instalação";
                    case "headline": return "DAVID 1.0";
                    case "subline": return "Análise de Vídeo de Handebol — Gratuito e Local";
                    case "bullet1": return "✓  100% gratuito — sem conta, sem nuvem, vídeos sempre locais";
                    case "bullet2": return "✓  Não precisa de permissões de administrador";
                    case "bullet3": return "✓  Python e FFmpeg são instalados automaticamente";
                    case "install_btn": return "Instalar Agora";
                    case "cancel_btn": return "Cancelar";
                    case "progress_title": return "Instalando o DAVID 1.0…";
                    case "progress_wait": return "Por favor aguarde um momento. Tudo roda automaticamente.";
                    case "step1": return "Passo 1/5 — Verificando espaço em disco…";
                    case "step2": return "Passo 2/5 — Baixando o DAVID 1.0…";
                    case "step2_offline": return "Passo 2/5 — Extraindo o DAVID 1.0…";
                    case "step3": return "Passo 3/5 — Configurando o ambiente Python…";
                    case "step3_pip": return "Passo 3/5 — Instalando os componentes necessários…";
                    case "step3_skip": return "Passo 3/5 — Usando o Python existente…";
                    case "step4": return "Passo 4/5 — Configurando o motor de vídeo FFmpeg…";
                    case "step5": return "Passo 5/5 — Criando atalho na Área de Trabalho…";
                    case "done_title": return "Pronto! O DAVID 1.0 está instalado.";
                    case "done_desc": return "O ícone DAVID 1.0 já está na sua Área de Trabalho e no Menu Iniciar.";
                    case "launch_btn": return "Iniciar DAVID 1.0";
                    case "close_btn": return "Fechar";
                    case "err_title": return "Não foi possível concluir a instalação";
                    case "err_hint": return "Verifique sua conexão com a internet ou firewall e tente novamente. Seus vídeos e dados não foram alterados.";
                    case "copy_log": return "Copiar Log de Erros";
                    case "log_copied": return "Copiado!";
                    case "retry_btn": return "Tentar Novamente";
                    case "disk_low": return "Espaço insuficiente no disco {0}. Libere pelo menos 450 MB e tente novamente.";
                    case "uninst_title": return "Desinstalar DAVID 1.0";
                    case "uninst_keep": return "Deseja MANTER seus vídeos, equipes e banco de dados?\n\nSim = Manter dados (recomendado)\nNão = Apagar tudo";
                    case "uninst_done": return "O DAVID 1.0 foi removido com sucesso.";
                    case "uninst_lnk": return "Desinstalar DAVID 1.0";
                    case "already_running": return "O instalador do DAVID 1.0 já está aberto.";
                }
            }
            // German default
            switch (key)
            {
                case "win_title": return "DAVID 1.0 — Installation";
                case "headline": return "DAVID 1.0";
                case "subline": return "Handball Video-Analyse — Kostenlos & Lokal";
                case "bullet1": return "✓  100 % kostenlos — kein Konto, keine Cloud, Videos bleiben lokal";
                case "bullet2": return "✓  Keine Admin-Rechte erforderlich";
                case "bullet3": return "✓  Python & FFmpeg werden automatisch für dich eingerichtet";
                case "install_btn": return "Jetzt installieren";
                case "cancel_btn": return "Abbrechen";
                case "progress_title": return "DAVID 1.0 wird installiert…";
                case "progress_wait": return "Bitte kurz warten — alles läuft vollautomatisch.";
                case "step1": return "Schritt 1/5 — Prüfe freien Speicherplatz…";
                case "step2": return "Schritt 2/5 — Lade DAVID 1.0 herunter…";
                case "step2_offline": return "Schritt 2/5 — Entpacke DAVID 1.0…";
                case "step3": return "Schritt 3/5 — Richte Laufzeitumgebung Python ein…";
                case "step3_pip": return "Schritt 3/5 — Installiere benötigte Bausteine…";
                case "step3_skip": return "Schritt 3/5 — Nutze vorhandenes Python…";
                case "step4": return "Schritt 4/5 — Richte FFmpeg Videoschnitt ein…";
                case "step5": return "Schritt 5/5 — Erstelle Desktop-Symbol & Starter…";
                case "done_title": return "Fertig! DAVID 1.0 ist startklar.";
                case "done_desc": return "Du findest DAVID 1.0 jetzt auf deinem Desktop und im Startmenü. Klicke unten, um direkt loszulegen.";
                case "launch_btn": return "DAVID 1.0 starten";
                case "close_btn": return "Schließen";
                case "err_title": return "Installation konnte nicht abgeschlossen werden";
                case "err_hint": return "Bitte prüfe deine Internetverbindung oder Firewall und versuche es erneut. Deine eigenen Videos und Daten bleiben unverändert.";
                case "copy_log": return "Fehlerprotokoll kopieren";
                case "log_copied": return "Kopiert!";
                case "retry_btn": return "Erneut versuchen";
                case "disk_low": return "Nicht genug freier Speicher auf Laufwerk {0}. Bitte mindestens 450 MB frei machen und erneut versuchen.";
                case "uninst_title": return "DAVID 1.0 deinstallieren";
                case "uninst_keep": return "Möchtest du deine eigenen Videos, Teams und Datenbank BEHALTEN?\n\nJa = Daten behalten (empfohlen)\nNein = Alles löschen";
                case "uninst_done": return "DAVID 1.0 wurde sauber entfernt.";
                case "uninst_lnk": return "DAVID 1.0 deinstallieren";
                case "already_running": return "DAVID 1.0 Setup läuft bereits.";
                default: return key;
            }
        }
    }

    class InstallerEngine
    {
        public const string APP_ZIP_URL = "https://github.com/lusoluc/DAVID/archive/refs/heads/main.zip";
        public const string PYTHON_EMBED_URL = "https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip";
        public const string GET_PIP_URL = "https://bootstrap.pypa.io/get-pip.py";
        public const string FFMPEG_ZIP_URL = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip";
        public const string REG_KEY_PATH = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\DAVID10";
        private const long MIN_FREE_BYTES = 450L * 1024L * 1024L;

        private readonly SetupOptions _opts;
        private readonly string _installDir;
        private readonly string _payloadDir;
        private readonly string _logPath;
        private readonly Action<int, string> _onProgress;
        private string _lang;

        public string InstallDir { get { return _installDir; } }
        public string LogPath { get { return _logPath; } }

        public InstallerEngine(SetupOptions opts, string lang, Action<int, string> onProgress)
        {
            _opts = opts;
            _lang = lang;
            _onProgress = onProgress;

            string defaultRoot = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DAVID"
            );
            _installDir = string.IsNullOrEmpty(opts.InstallDir) ? defaultRoot : Path.GetFullPath(opts.InstallDir);

            string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (!string.IsNullOrEmpty(opts.OfflineDir) && Directory.Exists(opts.OfflineDir))
            {
                _payloadDir = Path.GetFullPath(opts.OfflineDir);
            }
            else
            {
                _payloadDir = Path.Combine(exeDir, "payload");
            }
            _logPath = Path.Combine(_installDir, "install.log");
        }

        public void SetLang(string lang) { _lang = lang; }

        private string T(string key) { return SetupI18n.Get(_lang, key); }

        private void Log(string msg)
        {
            try
            {
                Directory.CreateDirectory(_installDir);
                File.AppendAllText(
                    _logPath,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + msg + Environment.NewLine,
                    Encoding.UTF8
                );
            }
            catch { }
        }

        private void Report(int pct, string text)
        {
            Log(string.Format("[{0}%] {1}", pct, text));
            if (_onProgress != null) _onProgress(Math.Max(0, Math.Min(100, pct)), text);
        }

        private string PayloadFile(string name)
        {
            if (string.IsNullOrEmpty(_payloadDir) || !Directory.Exists(_payloadDir)) return null;
            string p = Path.Combine(_payloadDir, name);
            return File.Exists(p) ? p : null;
        }

        public void RunInstall()
        {
            // Enforce TLS 1.2+ for GitHub, python.org, gyan.dev
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls12;

            Directory.CreateDirectory(_installDir);
            Directory.CreateDirectory(Path.Combine(_installDir, "data"));
            string tempDir = Path.Combine(_installDir, "_tmp_setup");
            if (Directory.Exists(tempDir)) SafeDeleteDir(tempDir);
            Directory.CreateDirectory(tempDir);

            try
            {
                // Step 1: Check free disk space
                Report(5, T("step1"));
                CheckDiskSpace();

                // Step 2: App source files (never touches data\)
                string localAppZip = (!string.IsNullOrEmpty(_opts.SourceZip) && File.Exists(_opts.SourceZip))
                    ? Path.GetFullPath(_opts.SourceZip)
                    : PayloadFile("app.zip");

                string appZipPath;
                if (localAppZip != null)
                {
                    Report(14, T("step2_offline"));
                    appZipPath = localAppZip;
                }
                else
                {
                    Report(10, T("step2"));
                    appZipPath = Path.Combine(tempDir, "app.zip");
                    DownloadFile(APP_ZIP_URL, appZipPath, 10, 28, T("step2"));
                }

                Report(30, T("step2_offline"));
                string appDir = Path.Combine(_installDir, "app");
                ExtractAppZipSafely(appZipPath, appDir);

                // Step 3: Python embedded runtime + requirements.txt
                SetupPython(tempDir, appDir);

                // Step 4: FFmpeg into <installDir>\app\bin\ffmpeg.exe
                SetupFfmpeg(tempDir, appDir);

                // Step 5: Launcher, Uninstaller, Shortcuts & HKCU Registry
                Report(90, T("step5"));
                ExtractLauncherExe(Path.Combine(_installDir, "DAVID.exe"));

                string selfPath = Application.ExecutablePath;
                string uninstPath = Path.Combine(_installDir, "Uninstall-DAVID.exe");
                try
                {
                    if (!string.Equals(Path.GetFullPath(selfPath), Path.GetFullPath(uninstPath), StringComparison.OrdinalIgnoreCase))
                    {
                        File.Copy(selfPath, uninstPath, true);
                    }
                }
                catch (Exception ex)
                {
                    Log("Copy uninstaller note: " + ex.Message);
                }

                if (!_opts.NoShortcuts)
                {
                    CreateShortcuts(Path.Combine(_installDir, "DAVID.exe"), uninstPath);
                }
                if (!_opts.NoRegistry)
                {
                    WriteUninstallRegistry(Path.Combine(_installDir, "DAVID.exe"), uninstPath);
                }

                Report(100, T("done_title"));
                Log("INSTALL_COMPLETE OK dir=" + _installDir);
            }
            catch (Exception ex)
            {
                Log("INSTALL_FAILED: " + ex.ToString());
                throw;
            }
            finally
            {
                SafeDeleteDir(tempDir);
            }
        }

        private void CheckDiskSpace()
        {
            string root = Path.GetPathRoot(_installDir);
            if (string.IsNullOrEmpty(root)) return;
            DriveInfo di = new DriveInfo(root);
            if (di.IsReady && di.AvailableFreeSpace < MIN_FREE_BYTES)
            {
                throw new IOException(string.Format(T("disk_low"), root));
            }
            Log("Disk free on " + root + ": " + (di.AvailableFreeSpace / (1024 * 1024)) + " MB");
        }

        private void DownloadFile(string url, string destPath, int pctStart, int pctEnd, string label)
        {
            Log("Downloading " + url + " -> " + destPath);
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "DAVID-1.0-Windows-Setup";
            req.AllowAutoRedirect = true;
            req.Timeout = 30000;
            req.ReadWriteTimeout = 60000;

            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream inStream = resp.GetResponseStream())
            using (FileStream outStream = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                long total = resp.ContentLength;
                byte[] buf = new byte[65536];
                long done = 0;
                int lastPct = pctStart;
                int n;
                while ((n = inStream.Read(buf, 0, buf.Length)) > 0)
                {
                    outStream.Write(buf, 0, n);
                    done += n;
                    if (total > 0)
                    {
                        int pct = pctStart + (int)((done * (long)(pctEnd - pctStart)) / total);
                        if (pct > lastPct)
                        {
                            lastPct = pct;
                            if (_onProgress != null) _onProgress(pct, label);
                        }
                    }
                }
            }
        }

        private void ExtractAppZipSafely(string zipPath, string targetAppDir)
        {
            // Keep existing app\bin\ffmpeg.exe across updates
            string existingFfmpeg = Path.Combine(targetAppDir, "bin", "ffmpeg.exe");
            string savedFfmpegTmp = null;
            if (File.Exists(existingFfmpeg))
            {
                savedFfmpegTmp = Path.Combine(_installDir, "_keep_ffmpeg.exe");
                try { File.Copy(existingFfmpeg, savedFfmpegTmp, true); } catch { savedFfmpegTmp = null; }
            }

            Directory.CreateDirectory(targetAppDir);
            string targetFull = Path.GetFullPath(targetAppDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;

            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                // Detect common single top-level directory (e.g. "DAVID-main/")
                string stripPrefix = null;
                bool firstChecked = false;
                bool allSharePrefix = true;
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string norm = entry.FullName.Replace('\\', '/');
                    if (norm.Length == 0) continue;
                    int slash = norm.IndexOf('/');
                    if (slash <= 0)
                    {
                        allSharePrefix = false;
                        break;
                    }
                    string top = norm.Substring(0, slash + 1);
                    if (!firstChecked)
                    {
                        stripPrefix = top;
                        firstChecked = true;
                    }
                    else if (!string.Equals(top, stripPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        allSharePrefix = false;
                        break;
                    }
                }
                if (!allSharePrefix) stripPrefix = null;

                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string rel = entry.FullName.Replace('\\', '/');
                    if (stripPrefix != null && rel.StartsWith(stripPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        rel = rel.Substring(stripPrefix.Length);
                    }
                    if (string.IsNullOrEmpty(rel)) continue;
                    // Never overwrite personal data/ folder inside app zip
                    if (rel.StartsWith("data/", StringComparison.OrdinalIgnoreCase) || rel.Equals("data", StringComparison.OrdinalIgnoreCase))
                        continue;

                    string outPath = Path.GetFullPath(Path.Combine(targetAppDir, rel.Replace('/', Path.DirectorySeparatorChar)));
                    if (!outPath.StartsWith(targetFull, StringComparison.OrdinalIgnoreCase)) continue;

                    if (rel.EndsWith("/"))
                    {
                        Directory.CreateDirectory(outPath);
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                        entry.ExtractToFile(outPath, true);
                    }
                }
            }

            if (savedFfmpegTmp != null && File.Exists(savedFfmpegTmp))
            {
                string binDir = Path.Combine(targetAppDir, "bin");
                Directory.CreateDirectory(binDir);
                File.Copy(savedFfmpegTmp, Path.Combine(binDir, "ffmpeg.exe"), true);
                try { File.Delete(savedFfmpegTmp); } catch { }
            }
            Log("Extracted app source to " + targetAppDir);
        }

        private void SetupPython(string tempDir, string appDir)
        {
            string pyDir = Path.Combine(_installDir, "python");
            string pyExe = Path.Combine(pyDir, "python.exe");

            if (_opts.UseSystemPython || PayloadFile("python-skip") != null)
            {
                Report(60, T("step3_skip"));
                Log("Skipping embedded Python setup (flag/marker present).");
                return;
            }

            if (!File.Exists(pyExe))
            {
                string pyZip = PayloadFile("python-embed.zip");
                if (pyZip == null)
                {
                    Report(36, T("step3"));
                    pyZip = Path.Combine(tempDir, "python-embed.zip");
                    DownloadFile(PYTHON_EMBED_URL, pyZip, 36, 50, T("step3"));
                }
                else
                {
                    Report(42, T("step3"));
                }

                Directory.CreateDirectory(pyDir);
                ExtractZipFlat(pyZip, pyDir);

                // Patch python312._pth to enable site-packages and ..\app import
                string[] pthFiles = Directory.GetFiles(pyDir, "python*._pth");
                foreach (string pth in pthFiles)
                {
                    StringBuilder sb = new StringBuilder();
                    string[] lines = File.ReadAllLines(pth);
                    bool hasSite = false;
                    bool hasSitePkg = false;
                    bool hasApp = false;
                    foreach (string line in lines)
                    {
                        string trimmed = line.Trim();
                        if (trimmed == "#import site" || trimmed == "import site")
                        {
                            sb.AppendLine("import site");
                            hasSite = true;
                        }
                        else
                        {
                            if (trimmed.Equals("Lib\\site-packages", StringComparison.OrdinalIgnoreCase)) hasSitePkg = true;
                            if (trimmed.Equals("..\\app", StringComparison.OrdinalIgnoreCase)) hasApp = true;
                            sb.AppendLine(line);
                        }
                    }
                    if (!hasSitePkg) sb.AppendLine("Lib\\site-packages");
                    if (!hasApp) sb.AppendLine("..\\app");
                    if (!hasSite) sb.AppendLine("import site");
                    File.WriteAllText(pth, sb.ToString(), Encoding.ASCII);
                }
                Directory.CreateDirectory(Path.Combine(pyDir, "Lib", "site-packages"));
            }

            Report(55, T("step3_pip"));
            string wheelsDir = Path.Combine(_payloadDir, "wheels");
            bool hasPip = RunHidden(pyExe, "-m pip --version", pyDir) == 0;
            if (!hasPip)
            {
                string getPip = PayloadFile("get-pip.py");
                if (getPip == null)
                {
                    getPip = Path.Combine(tempDir, "get-pip.py");
                    DownloadFile(GET_PIP_URL, getPip, 55, 58, T("step3_pip"));
                }
                string pipArgs = "\"" + getPip + "\" --no-warn-script-location";
                if (Directory.Exists(wheelsDir))
                {
                    pipArgs += " --no-index --find-links \"" + wheelsDir + "\"";
                }
                int rcPip = RunHidden(pyExe, pipArgs, pyDir);
                if (rcPip != 0) throw new InvalidOperationException("get-pip failed (exit " + rcPip + ")");
            }

            string reqFile = Path.Combine(appDir, "requirements.txt");
            if (File.Exists(reqFile))
            {
                string instArgs = "-m pip install --no-warn-script-location -r \"" + reqFile + "\"";
                if (Directory.Exists(wheelsDir))
                {
                    instArgs = "-m pip install --no-warn-script-location --no-index --find-links \"" + wheelsDir + "\" -r \"" + reqFile + "\"";
                }
                int rcReq = RunHidden(pyExe, instArgs, appDir);
                if (rcReq != 0) throw new InvalidOperationException("pip install -r requirements.txt failed (exit " + rcReq + ")");
            }
            Report(68, T("step3_pip"));
        }

        private void SetupFfmpeg(string tempDir, string appDir)
        {
            string binDir = Path.Combine(appDir, "bin");
            Directory.CreateDirectory(binDir);
            string targetFfmpeg = Path.Combine(binDir, "ffmpeg.exe");

            if (File.Exists(targetFfmpeg) && new FileInfo(targetFfmpeg).Length > 100000)
            {
                Report(86, T("step4"));
                Log("FFmpeg already present: " + targetFfmpeg);
                return;
            }

            string localFfmpeg = PayloadFile("ffmpeg.exe");
            if (localFfmpeg != null)
            {
                Report(76, T("step4"));
                File.Copy(localFfmpeg, targetFfmpeg, true);
                Log("Copied offline FFmpeg -> " + targetFfmpeg);
                Report(86, T("step4"));
                return;
            }

            Report(70, T("step4"));
            string ffZip = Path.Combine(tempDir, "ffmpeg.zip");
            DownloadFile(FFMPEG_ZIP_URL, ffZip, 70, 84, T("step4"));

            bool found = false;
            using (ZipArchive archive = ZipFile.OpenRead(ffZip))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (entry.Name.Equals("ffmpeg.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        entry.ExtractToFile(targetFfmpeg, true);
                        found = true;
                        break;
                    }
                }
            }
            if (!found) throw new InvalidOperationException("ffmpeg.exe was not found inside the downloaded archive.");
            Log("Extracted FFmpeg -> " + targetFfmpeg);
            Report(86, T("step4"));
        }

        private void ExtractZipFlat(string zipPath, string destDir)
        {
            Directory.CreateDirectory(destDir);
            string destFull = Path.GetFullPath(destDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    if (string.IsNullOrEmpty(rel)) continue;
                    string outPath = Path.GetFullPath(Path.Combine(destDir, rel));
                    if (!outPath.StartsWith(destFull, StringComparison.OrdinalIgnoreCase)) continue;
                    if (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\"))
                    {
                        Directory.CreateDirectory(outPath);
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                        entry.ExtractToFile(outPath, true);
                    }
                }
            }
        }

        private void ExtractLauncherExe(string targetPath)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream s = asm.GetManifestResourceStream("DAVID.exe"))
            {
                if (s == null) throw new InvalidOperationException("Embedded DAVID.exe resource is missing.");
                using (FileStream fs = new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    s.CopyTo(fs);
                }
            }
            Log("Extracted DAVID.exe -> " + targetPath);
        }

        private int RunHidden(string fileName, string arguments, string workDir)
        {
            Log("Exec: " + fileName + " " + arguments);
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = arguments;
            psi.WorkingDirectory = workDir;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.EnvironmentVariables["PYTHONUTF8"] = "1";

            using (Process p = new Process())
            {
                p.StartInfo = psi;
                p.Start();
                string stdout = p.StandardOutput.ReadToEnd();
                string stderr = p.StandardError.ReadToEnd();
                p.WaitForExit();
                if (p.ExitCode != 0)
                {
                    Log("Exec failed rc=" + p.ExitCode + " stdout=" + TrimTail(stdout, 800) + " stderr=" + TrimTail(stderr, 800));
                }
                return p.ExitCode;
            }
        }

        private static string TrimTail(string s, int maxLen)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Length <= maxLen ? s : s.Substring(s.Length - maxLen);
        }

        private void CreateShortcuts(string launcherExe, string uninstExe)
        {
            try
            {
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                CreateShortcut(Path.Combine(desktop, "DAVID 1.0.lnk"), launcherExe, "", _installDir, launcherExe);

                string programs = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    "DAVID 1.0"
                );
                Directory.CreateDirectory(programs);
                CreateShortcut(Path.Combine(programs, "DAVID 1.0.lnk"), launcherExe, "", _installDir, launcherExe);
                CreateShortcut(Path.Combine(programs, T("uninst_lnk") + ".lnk"), uninstExe, "--uninstall", _installDir, uninstExe);
                Log("Created Desktop & Start Menu shortcuts.");
            }
            catch (Exception ex)
            {
                Log("Shortcut warning: " + ex.Message);
            }
        }

        private static void CreateShortcut(string lnkPath, string targetPath, string arguments, string workDir, string iconPath)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
            Type scType = shortcut.GetType();
            scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            scType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments });
            scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workDir });
            scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconPath + ",0" });
            scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }

        private void WriteUninstallRegistry(string launcherExe, string uninstExe)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(REG_KEY_PATH))
                {
                    if (key == null) return;
                    key.SetValue("DisplayName", "DAVID 1.0 — Handball Video Analysis");
                    key.SetValue("DisplayVersion", "1.0.0");
                    key.SetValue("Publisher", "Carlos Lucas");
                    key.SetValue("InstallLocation", _installDir);
                    key.SetValue("DisplayIcon", launcherExe + ",0");
                    key.SetValue("UninstallString", "\"" + uninstExe + "\" --uninstall");
                    key.SetValue("URLInfoAbout", "https://david.carloslucas.de");
                    key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
                Log("Wrote HKCU uninstall registry entry.");
            }
            catch (Exception ex)
            {
                Log("Registry warning: " + ex.Message);
            }
        }

        public void RunUninstall(bool keepData)
        {
            Log("UNINSTALL start dir=" + _installDir + " keepData=" + keepData);
            SafeDeleteDir(Path.Combine(_installDir, "app"));
            SafeDeleteDir(Path.Combine(_installDir, "python"));
            SafeDeleteDir(Path.Combine(_installDir, "_tmp_setup"));
            SafeDeleteFile(Path.Combine(_installDir, "DAVID.exe"));
            SafeDeleteFile(Path.Combine(_installDir, "runtime_port.txt"));
            SafeDeleteFile(Path.Combine(_installDir, "install.log"));

            if (!keepData)
            {
                SafeDeleteDir(Path.Combine(_installDir, "data"));
            }

            if (!_opts.NoShortcuts)
            {
                try
                {
                    SafeDeleteFile(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "DAVID 1.0.lnk"));
                    SafeDeleteDir(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "DAVID 1.0"));
                }
                catch { }
            }

            if (!_opts.NoRegistry)
            {
                try
                {
                    Registry.CurrentUser.DeleteSubKeyTree(REG_KEY_PATH, false);
                }
                catch { }
            }

            // Schedule self-cleanup for Uninstall-DAVID.exe if running from installDir
            string uninstExe = Path.Combine(_installDir, "Uninstall-DAVID.exe");
            string selfExe = Application.ExecutablePath;
            if (File.Exists(uninstExe) && string.Equals(Path.GetFullPath(selfExe), Path.GetFullPath(uninstExe), StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    string extraRm = keepData ? "" : " & rmdir /s /q \"" + _installDir + "\"";
                    ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 2 > nul & del /f /q \"" + uninstExe + "\"" + extraRm);
                    psi.CreateNoWindow = true;
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }
                catch { }
            }
            else
            {
                SafeDeleteFile(uninstExe);
                if (!keepData) SafeDeleteDir(_installDir);
            }
        }

        private static void SafeDeleteFile(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static void SafeDeleteDir(string path)
        {
            try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
        }
    }

    class SetupForm : Form
    {
        private readonly SetupOptions _opts;
        private string _lang;
        private InstallerEngine _engine;

        private Panel _pnlStart;
        private Panel _pnlProgress;
        private Panel _pnlDone;
        private Panel _pnlError;

        private Label _lblSubline;
        private Label _lblB1;
        private Label _lblB2;
        private Label _lblB3;
        private Button _btnInstall;
        private Button _btnCancel;

        private Label _lblProgTitle;
        private Label _lblProgStep;
        private Label _lblProgWait;
        private ProgressBar _progBar;

        private Label _lblDoneTitle;
        private Label _lblDoneDesc;
        private Button _btnLaunch;
        private Button _btnDoneClose;

        private Label _lblErrTitle;
        private Label _lblErrHint;
        private TextBox _txtErrDetail;
        private Button _btnCopyLog;
        private Button _btnRetry;
        private Button _btnErrClose;

        private readonly List<Button> _langBtns = new List<Button>();

        public SetupForm(SetupOptions opts, string lang)
        {
            _opts = opts;
            _lang = lang;
            _engine = new InstallerEngine(opts, lang, OnEngineProgress);
            BuildUI();
            ApplyLanguage();
            ShowPanel(_pnlStart);
        }

        private string T(string key) { return SetupI18n.Get(_lang, key); }

        private void BuildUI()
        {
            Color bg = Color.FromArgb(11, 18, 32);
            Color card = Color.FromArgb(17, 28, 51);
            Color cyan = Color.FromArgb(56, 189, 248);
            Color green = Color.FromArgb(34, 197, 94);
            Color red = Color.FromArgb(239, 68, 68);
            Color text = Color.FromArgb(241, 245, 249);
            Color muted = Color.FromArgb(148, 163, 184);

            this.Text = T("win_title");
            this.ClientSize = new Size(540, 380);
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = bg;
            this.ForeColor = text;
            this.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            try { this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            // Header bar
            Panel header = new Panel();
            header.Location = new Point(0, 0);
            header.Size = new Size(540, 82);
            header.BackColor = card;
            this.Controls.Add(header);

            PictureBox iconBox = new PictureBox();
            iconBox.Location = new Point(22, 17);
            iconBox.Size = new Size(48, 48);
            iconBox.SizeMode = PictureBoxSizeMode.Zoom;
            try { if (this.Icon != null) iconBox.Image = this.Icon.ToBitmap(); } catch { }
            header.Controls.Add(iconBox);

            Label hTitle = new Label();
            hTitle.Text = "DAVID 1.0";
            hTitle.Font = new Font("Segoe UI", 17f, FontStyle.Bold);
            hTitle.ForeColor = text;
            hTitle.Location = new Point(82, 15);
            hTitle.AutoSize = true;
            header.Controls.Add(hTitle);

            _lblSubline = new Label();
            _lblSubline.Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            _lblSubline.ForeColor = cyan;
            _lblSubline.Location = new Point(84, 48);
            _lblSubline.AutoSize = true;
            header.Controls.Add(_lblSubline);

            string[] langCodes = new string[] { "de", "en", "pt-PT", "pt-BR" };
            string[] langLabels = new string[] { "DE", "EN", "PT", "BR" };
            int lx = 368;
            for (int i = 0; i < langCodes.Length; i++)
            {
                string code = langCodes[i];
                Button lb = new Button();
                lb.Text = langLabels[i];
                lb.Tag = code;
                lb.Location = new Point(lx, 18);
                lb.Size = new Size(36, 24);
                lb.Font = new Font("Segoe UI", 7.8f, FontStyle.Bold);
                lb.FlatStyle = FlatStyle.Flat;
                lb.FlatAppearance.BorderColor = Color.FromArgb(51, 65, 85);
                lb.Cursor = Cursors.Hand;
                lb.Click += delegate
                {
                    _lang = code;
                    _engine.SetLang(code);
                    ApplyLanguage();
                };
                header.Controls.Add(lb);
                _langBtns.Add(lb);
                lx += 39;
            }

            // Screen 1: Start (1-click ready)
            _pnlStart = new Panel();
            _pnlStart.Location = new Point(24, 102);
            _pnlStart.Size = new Size(492, 256);
            this.Controls.Add(_pnlStart);

            Panel bulletCard = new Panel();
            bulletCard.Location = new Point(0, 12);
            bulletCard.Size = new Size(492, 134);
            bulletCard.BackColor = card;
            _pnlStart.Controls.Add(bulletCard);

            _lblB1 = MakeBullet(20, 22, text);
            _lblB2 = MakeBullet(20, 56, text);
            _lblB3 = MakeBullet(20, 90, text);
            bulletCard.Controls.Add(_lblB1);
            bulletCard.Controls.Add(_lblB2);
            bulletCard.Controls.Add(_lblB3);

            _btnInstall = MakeButton("", new Point(0, 178), new Size(330, 54), Color.FromArgb(37, 99, 235), Color.White);
            _btnInstall.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
            _btnInstall.Click += delegate { BeginInstall(); };
            _pnlStart.Controls.Add(_btnInstall);

            _btnCancel = MakeButton("", new Point(346, 178), new Size(146, 54), card, muted);
            _btnCancel.Click += delegate { this.Close(); };
            _pnlStart.Controls.Add(_btnCancel);

            // Screen 2: Progress
            _pnlProgress = new Panel();
            _pnlProgress.Location = new Point(24, 102);
            _pnlProgress.Size = new Size(492, 256);
            this.Controls.Add(_pnlProgress);

            _lblProgTitle = new Label();
            _lblProgTitle.Font = new Font("Segoe UI", 13f, FontStyle.Bold);
            _lblProgTitle.ForeColor = text;
            _lblProgTitle.Location = new Point(0, 32);
            _lblProgTitle.Size = new Size(492, 30);
            _pnlProgress.Controls.Add(_lblProgTitle);

            _progBar = new ProgressBar();
            _progBar.Location = new Point(0, 78);
            _progBar.Size = new Size(492, 28);
            _progBar.Minimum = 0;
            _progBar.Maximum = 100;
            _progBar.Style = ProgressBarStyle.Continuous;
            _pnlProgress.Controls.Add(_progBar);

            _lblProgStep = new Label();
            _lblProgStep.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            _lblProgStep.ForeColor = cyan;
            _lblProgStep.Location = new Point(0, 120);
            _lblProgStep.Size = new Size(492, 28);
            _pnlProgress.Controls.Add(_lblProgStep);

            _lblProgWait = new Label();
            _lblProgWait.Font = new Font("Segoe UI", 9.2f, FontStyle.Regular);
            _lblProgWait.ForeColor = muted;
            _lblProgWait.Location = new Point(0, 152);
            _lblProgWait.Size = new Size(492, 40);
            _pnlProgress.Controls.Add(_lblProgWait);

            // Screen 3: Done
            _pnlDone = new Panel();
            _pnlDone.Location = new Point(24, 102);
            _pnlDone.Size = new Size(492, 256);
            this.Controls.Add(_pnlDone);

            Label chk = new Label();
            chk.Text = "✓";
            chk.Font = new Font("Segoe UI", 34f, FontStyle.Bold);
            chk.ForeColor = green;
            chk.Location = new Point(0, 16);
            chk.Size = new Size(64, 64);
            _pnlDone.Controls.Add(chk);

            _lblDoneTitle = new Label();
            _lblDoneTitle.Font = new Font("Segoe UI", 14f, FontStyle.Bold);
            _lblDoneTitle.ForeColor = text;
            _lblDoneTitle.Location = new Point(66, 26);
            _lblDoneTitle.Size = new Size(426, 36);
            _pnlDone.Controls.Add(_lblDoneTitle);

            _lblDoneDesc = new Label();
            _lblDoneDesc.Font = new Font("Segoe UI", 10f, FontStyle.Regular);
            _lblDoneDesc.ForeColor = muted;
            _lblDoneDesc.Location = new Point(4, 88);
            _lblDoneDesc.Size = new Size(484, 64);
            _pnlDone.Controls.Add(_lblDoneDesc);

            _btnLaunch = MakeButton("", new Point(0, 178), new Size(330, 54), Color.FromArgb(22, 163, 74), Color.White);
            _btnLaunch.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
            _btnLaunch.Click += delegate { LaunchAndClose(); };
            _pnlDone.Controls.Add(_btnLaunch);

            _btnDoneClose = MakeButton("", new Point(346, 178), new Size(146, 54), card, muted);
            _btnDoneClose.Click += delegate { this.Close(); };
            _pnlDone.Controls.Add(_btnDoneClose);

            // Screen 4: Error
            _pnlError = new Panel();
            _pnlError.Location = new Point(24, 102);
            _pnlError.Size = new Size(492, 256);
            this.Controls.Add(_pnlError);

            _lblErrTitle = new Label();
            _lblErrTitle.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
            _lblErrTitle.ForeColor = red;
            _lblErrTitle.Location = new Point(0, 6);
            _lblErrTitle.Size = new Size(492, 28);
            _pnlError.Controls.Add(_lblErrTitle);

            _lblErrHint = new Label();
            _lblErrHint.Font = new Font("Segoe UI", 9.2f, FontStyle.Regular);
            _lblErrHint.ForeColor = muted;
            _lblErrHint.Location = new Point(0, 36);
            _lblErrHint.Size = new Size(492, 42);
            _pnlError.Controls.Add(_lblErrHint);

            _txtErrDetail = new TextBox();
            _txtErrDetail.Location = new Point(0, 84);
            _txtErrDetail.Size = new Size(492, 86);
            _txtErrDetail.Multiline = true;
            _txtErrDetail.ReadOnly = true;
            _txtErrDetail.ScrollBars = ScrollBars.Vertical;
            _txtErrDetail.BackColor = card;
            _txtErrDetail.ForeColor = Color.FromArgb(248, 113, 113);
            _txtErrDetail.Font = new Font("Consolas", 8.5f);
            _pnlError.Controls.Add(_txtErrDetail);

            _btnCopyLog = MakeButton("", new Point(0, 186), new Size(192, 44), card, text);
            _btnCopyLog.Click += delegate
            {
                try
                {
                    string content = File.Exists(_engine.LogPath) ? File.ReadAllText(_engine.LogPath, Encoding.UTF8) : _txtErrDetail.Text;
                    Clipboard.SetText(content);
                    _btnCopyLog.Text = T("log_copied");
                }
                catch { }
            };
            _pnlError.Controls.Add(_btnCopyLog);

            _btnRetry = MakeButton("", new Point(206, 186), new Size(162, 44), Color.FromArgb(37, 99, 235), Color.White);
            _btnRetry.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            _btnRetry.Click += delegate { BeginInstall(); };
            _pnlError.Controls.Add(_btnRetry);

            _btnErrClose = MakeButton("", new Point(380, 186), new Size(112, 44), card, muted);
            _btnErrClose.Click += delegate { this.Close(); };
            _pnlError.Controls.Add(_btnErrClose);
        }

        private Label MakeBullet(int x, int y, Color color)
        {
            Label l = new Label();
            l.Location = new Point(x, y);
            l.Size = new Size(456, 26);
            l.Font = new Font("Segoe UI", 10.2f, FontStyle.Regular);
            l.ForeColor = color;
            return l;
        }

        private Button MakeButton(string text, Point loc, Size sz, Color back, Color fore)
        {
            Button b = new Button();
            b.Text = text;
            b.Location = loc;
            b.Size = sz;
            b.BackColor = back;
            b.ForeColor = fore;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = Color.FromArgb(30, 41, 59);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private void ApplyLanguage()
        {
            this.Text = T("win_title");
            _lblSubline.Text = T("subline");
            _lblB1.Text = T("bullet1");
            _lblB2.Text = T("bullet2");
            _lblB3.Text = T("bullet3");
            _btnInstall.Text = T("install_btn");
            _btnCancel.Text = T("cancel_btn");

            _lblProgTitle.Text = T("progress_title");
            _lblProgWait.Text = T("progress_wait");

            _lblDoneTitle.Text = T("done_title");
            _lblDoneDesc.Text = T("done_desc");
            _btnLaunch.Text = T("launch_btn");
            _btnDoneClose.Text = T("close_btn");

            _lblErrTitle.Text = T("err_title");
            _lblErrHint.Text = T("err_hint");
            _btnCopyLog.Text = T("copy_log");
            _btnRetry.Text = T("retry_btn");
            _btnErrClose.Text = T("close_btn");

            foreach (Button lb in _langBtns)
            {
                bool active = string.Equals((string)lb.Tag, _lang, StringComparison.OrdinalIgnoreCase);
                lb.BackColor = active ? Color.FromArgb(56, 189, 248) : Color.FromArgb(30, 41, 59);
                lb.ForeColor = active ? Color.FromArgb(11, 18, 32) : Color.FromArgb(203, 213, 225);
            }
        }

        private void ShowPanel(Panel p)
        {
            _pnlStart.Visible = (p == _pnlStart);
            _pnlProgress.Visible = (p == _pnlProgress);
            _pnlDone.Visible = (p == _pnlDone);
            _pnlError.Visible = (p == _pnlError);
        }

        private void OnEngineProgress(int pct, string msg)
        {
            if (this.IsDisposed) return;
            if (this.InvokeRequired)
            {
                try { this.BeginInvoke(new Action<int, string>(OnEngineProgress), pct, msg); } catch { }
                return;
            }
            _progBar.Value = Math.Max(0, Math.Min(100, pct));
            _lblProgStep.Text = msg;
        }

        private void BeginInstall()
        {
            _progBar.Value = 0;
            _lblProgStep.Text = T("step1");
            ShowPanel(_pnlProgress);
            foreach (Button lb in _langBtns) lb.Enabled = false;

            BackgroundWorker bw = new BackgroundWorker();
            bw.DoWork += delegate(object s, DoWorkEventArgs e)
            {
                _engine.RunInstall();
            };
            bw.RunWorkerCompleted += delegate(object s, RunWorkerCompletedEventArgs e)
            {
                foreach (Button lb in _langBtns) lb.Enabled = true;
                if (e.Error != null)
                {
                    _txtErrDetail.Text = e.Error.Message + Environment.NewLine + Environment.NewLine + "Log: " + _engine.LogPath;
                    ShowPanel(_pnlError);
                }
                else
                {
                    ShowPanel(_pnlDone);
                }
            };
            bw.RunWorkerAsync();
        }

        private void LaunchAndClose()
        {
            string launcher = Path.Combine(_engine.InstallDir, "DAVID.exe");
            if (File.Exists(launcher))
            {
                try
                {
                    Process.Start(new ProcessStartInfo(launcher) { WorkingDirectory = _engine.InstallDir, UseShellExecute = true });
                }
                catch { }
            }
            this.Close();
        }
    }

    static class Program
    {
        private static SetupOptions ParseArgs(string[] args)
        {
            SetupOptions o = new SetupOptions();
            foreach (string a in args)
            {
                if (a.Equals("--silent", StringComparison.OrdinalIgnoreCase)) o.Silent = true;
                else if (a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)) o.Uninstall = true;
                else if (a.Equals("--no-shortcuts", StringComparison.OrdinalIgnoreCase)) o.NoShortcuts = true;
                else if (a.Equals("--no-registry", StringComparison.OrdinalIgnoreCase)) o.NoRegistry = true;
                else if (a.Equals("--no-launch", StringComparison.OrdinalIgnoreCase)) o.NoLaunch = true;
                else if (a.Equals("--use-system-python", StringComparison.OrdinalIgnoreCase)) o.UseSystemPython = true;
                else if (a.StartsWith("--install-dir=", StringComparison.OrdinalIgnoreCase)) o.InstallDir = a.Substring(14).Trim('"');
                else if (a.StartsWith("--source-zip=", StringComparison.OrdinalIgnoreCase)) o.SourceZip = a.Substring(13).Trim('"');
                else if (a.StartsWith("--offline-dir=", StringComparison.OrdinalIgnoreCase)) o.OfflineDir = a.Substring(14).Trim('"');
                else if (a.StartsWith("--lang=", StringComparison.OrdinalIgnoreCase))
                {
                    string v = a.Substring(7).Trim();
                    if (v == "de" || v == "en" || v == "pt-PT" || v == "pt-BR") o.Lang = v;
                }
            }
            return o;
        }

        [STAThread]
        static int Main(string[] args)
        {
            SetupOptions opts = ParseArgs(args);
            string lang = string.IsNullOrEmpty(opts.Lang) ? SetupI18n.DetectLang() : opts.Lang;

            // Uninstall flow
            if (opts.Uninstall)
            {
                if (string.IsNullOrEmpty(opts.InstallDir))
                {
                    string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                    if (File.Exists(Path.Combine(exeDir, "app", "app.py")))
                    {
                        opts.InstallDir = exeDir;
                    }
                }
                InstallerEngine uninstEngine = new InstallerEngine(opts, lang, null);
                bool keepData = true;
                if (!opts.Silent)
                {
                    DialogResult dr = MessageBox.Show(
                        SetupI18n.Get(lang, "uninst_keep"),
                        SetupI18n.Get(lang, "uninst_title"),
                        MessageBoxButtons.YesNoCancel,
                        MessageBoxIcon.Question
                    );
                    if (dr == DialogResult.Cancel) return 0;
                    keepData = (dr == DialogResult.Yes);
                }
                uninstEngine.RunUninstall(keepData);
                if (!opts.Silent)
                {
                    MessageBox.Show(SetupI18n.Get(lang, "uninst_done"), SetupI18n.Get(lang, "uninst_title"), MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                return 0;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, @"Local\DAVID10SetupMutex", out createdNew))
            {
                if (!createdNew)
                {
                    if (!opts.Silent)
                    {
                        MessageBox.Show(SetupI18n.Get(lang, "already_running"), SetupI18n.Get(lang, "win_title"), MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                    return 2;
                }

                if (opts.Silent)
                {
                    try
                    {
                        InstallerEngine eng = new InstallerEngine(opts, lang, null);
                        eng.RunInstall();
                        if (!opts.NoLaunch)
                        {
                            string launcher = Path.Combine(eng.InstallDir, "DAVID.exe");
                            if (File.Exists(launcher))
                            {
                                Process.Start(new ProcessStartInfo(launcher) { WorkingDirectory = eng.InstallDir, UseShellExecute = true });
                            }
                        }
                        return 0;
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine(ex.ToString());
                        return 1;
                    }
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new SetupForm(opts, lang));
                return 0;
            }
        }
    }
}
