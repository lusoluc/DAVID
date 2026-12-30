#!/usr/bin/env python3
"""Compile native Windows DAVID.exe launcher and DAVID-Setup.exe 1-click installer.

Uses the built-in Windows .NET Framework 4.x C# compiler (csc.exe) — zero third-party
build tools required!

Usage:
    python installer/windows/build_windows_installer.py
    python installer/windows/build_windows_installer.py --offline
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
WIN_DIR = ROOT / "installer" / "windows"
BUILD_DIR = WIN_DIR / "build"
DIST_DIR = ROOT / "dist"
WEBSITE_DOWNLOADS = ROOT / "website" / "downloads"
ICO_PATH = WIN_DIR / "david.ico"

LAUNCHER_CS = WIN_DIR / "DavidLauncher.cs"
SETUP_CS = WIN_DIR / "DavidSetup.cs"
LAUNCHER_EXE = BUILD_DIR / "DAVID.exe"
SETUP_EXE = BUILD_DIR / "DAVID-Setup.exe"

PYTHON_EMBED_URL = "https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip"
GET_PIP_URL = "https://bootstrap.pypa.io/get-pip.py"
FFMPEG_ZIP_URL = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"

EXCLUDE_TOP = {"data", ".git", "dist", "website", "pwa-static", "__pycache__", ".venv", "venv", "env"}
EXCLUDE_PARTS = {"__pycache__", ".pytest_cache", "build"}


def find_csc() -> Path:
    candidates = [
        Path(r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"),
        Path(r"C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"),
    ]
    for c in candidates:
        if c.is_file():
            return c
    found = shutil.which("csc")
    if found:
        return Path(found)
    raise FileNotFoundError("Windows csc.exe (.NET Framework 4.x) not found.")


def ensure_ico() -> None:
    if ICO_PATH.is_file():
        return
    make_ico = ROOT / "scripts" / "make_ico.py"
    subprocess.run([sys.executable, str(make_ico)], check=True)


def run_csc(csc: Path, args: list[str]) -> None:
    cmd = [str(csc), "/nologo", "/optimize+", "/platform:anycpu", *args]
    print("Compiling:", " ".join(cmd))
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.stdout.strip():
        print(res.stdout.strip())
    if res.stderr.strip():
        print(res.stderr.strip(), file=sys.stderr)
    if res.returncode != 0:
        raise RuntimeError(f"csc.exe failed with exit code {res.returncode}")


def build_binaries() -> tuple[Path, Path]:
    ensure_ico()
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    WEBSITE_DOWNLOADS.mkdir(parents=True, exist_ok=True)

    csc = find_csc()
    common_refs = [
        "/r:System.dll",
        "/r:System.Core.dll",
        "/r:System.Drawing.dll",
        "/r:System.Windows.Forms.dll",
        "/r:System.Net.Http.dll",
        "/r:System.IO.Compression.dll",
        "/r:System.IO.Compression.FileSystem.dll",
    ]

    # 1. Compile DAVID.exe (no-console GUI + Tray launcher)
    run_csc(
        csc,
        [
            "/target:winexe",
            f"/out:{LAUNCHER_EXE}",
            f"/win32icon:{ICO_PATH}",
            *common_refs,
            str(LAUNCHER_CS),
        ],
    )

    # 2. Compile DAVID-Setup.exe (embedding DAVID.exe as a managed resource)
    run_csc(
        csc,
        [
            "/target:winexe",
            f"/out:{SETUP_EXE}",
            f"/win32icon:{ICO_PATH}",
            f"/resource:{LAUNCHER_EXE},DAVID.exe",
            *common_refs,
            str(SETUP_CS),
        ],
    )

    shutil.copy2(SETUP_EXE, DIST_DIR / "DAVID-Setup.exe")
    shutil.copy2(SETUP_EXE, WEBSITE_DOWNLOADS / "DAVID-Setup.exe")
    print(f"Built {LAUNCHER_EXE} ({LAUNCHER_EXE.stat().st_size / 1024:.1f} KB)")
    print(f"Built {SETUP_EXE} ({SETUP_EXE.stat().st_size / 1024:.1f} KB)")
    print(f"Synced -> {WEBSITE_DOWNLOADS / 'DAVID-Setup.exe'}")
    return LAUNCHER_EXE, SETUP_EXE


def _download(url: str, dest: Path) -> None:
    if dest.is_file() and dest.stat().st_size > 1000:
        print(f"Using cached {dest.name}")
        return
    print(f"Downloading {url} -> {dest.name} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "DAVID-1.0-Offline-Builder"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
        shutil.copyfileobj(resp, out)


def _create_clean_app_zip(dest: Path) -> None:
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for path in sorted(ROOT.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            if rel.parts[0] in EXCLUDE_TOP:
                continue
            if any(part in EXCLUDE_PARTS for part in rel.parts):
                continue
            if path.suffix.lower() in {".pyc", ".pyo", ".db", ".log", ".tmp", ".mp4", ".mkv", ".avi", ".mov", ".pt", ".onnx"}:
                continue
            zf.write(path, arcname=f"DAVID-1.0/{rel.as_posix()}")


def build_offline_bundle() -> Path:
    """Assemble dist/DAVID-1.0-Windows-Offline.zip (for GitHub Releases / USB stick)."""
    payload = BUILD_DIR / "offline_payload"
    wheels_dir = payload / "wheels"
    payload.mkdir(parents=True, exist_ok=True)
    wheels_dir.mkdir(parents=True, exist_ok=True)

    app_zip = payload / "app.zip"
    print("Packing clean app.zip snapshot ...")
    _create_clean_app_zip(app_zip)

    py_zip = payload / "python-embed.zip"
    _download(PYTHON_EMBED_URL, py_zip)

    get_pip = payload / "get-pip.py"
    _download(GET_PIP_URL, get_pip)

    ffmpeg_exe = payload / "ffmpeg.exe"
    if not (ffmpeg_exe.is_file() and ffmpeg_exe.stat().st_size > 100000):
        ff_zip = payload / "ffmpeg-release.zip"
        _download(FFMPEG_ZIP_URL, ff_zip)
        with zipfile.ZipFile(ff_zip, "r") as zf:
            for name in zf.namelist():
                if name.lower().endswith("/ffmpeg.exe") or name.lower() == "ffmpeg.exe":
                    with zf.open(name) as src, open(ffmpeg_exe, "wb") as dst:
                        shutil.copyfileobj(src, dst)
                    break

    # Download binary wheels for offline pip install (Windows x64 Python 3.12)
    req_file = ROOT / "requirements.txt"
    print("Downloading Python wheels for offline install ...")
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "-r",
            str(req_file),
            "pip",
            "setuptools",
            "wheel",
            "-d",
            str(wheels_dir),
            "--only-binary=:all:",
            "--platform",
            "win_amd64",
            "--python-version",
            "3.12",
        ],
        check=True,
    )

    out_zip = DIST_DIR / "DAVID-1.0-Windows-Offline.zip"
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5) as zf:
        zf.write(SETUP_EXE, arcname="DAVID-Setup.exe")
        zf.write(app_zip, arcname="payload/app.zip")
        zf.write(py_zip, arcname="payload/python-embed.zip")
        zf.write(get_pip, arcname="payload/get-pip.py")
        zf.write(ffmpeg_exe, arcname="payload/ffmpeg.exe")
        for whl in sorted(wheels_dir.glob("*")):
            if whl.is_file():
                zf.write(whl, arcname=f"payload/wheels/{whl.name}")

    print(f"Built offline bundle: {out_zip} ({out_zip.stat().st_size / (1024 * 1024):.1f} MB)")
    return out_zip


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Windows DAVID-Setup.exe and optional Offline bundle.")
    parser.add_argument("--offline", action="store_true", help="Also build dist/DAVID-1.0-Windows-Offline.zip (requires internet)")
    args = parser.parse_args()

    build_binaries()
    if args.offline:
        build_offline_bundle()


if __name__ == "__main__":
    main()
