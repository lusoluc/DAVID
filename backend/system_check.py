"""System check, self-healing, rotating logs, backups, safe naming & diagnostics ZIP for DAVID 1.0.

Zero external pip dependencies (Python stdlib only).
"""

from __future__ import annotations

import ctypes
import errno
import io
import json
import logging
import os
import platform
import re
import shutil
import sqlite3
import subprocess
import time
import zipfile
from collections import deque
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, Optional

from .db import (
    BACKUPS_DIR,
    DATA_DIR,
    DB_PATH,
    EXPORTS_DIR,
    LOGS_DIR,
    SESSION_CACHE_DIR,
    SESSION_EXPORTS_DIR,
    THUMBNAILS_DIR,
    TRAINING_SAMPLES_DIR,
    UPLOADS_DIR,
    ensure_dirs,
    get_db,
    utc_now_iso,
)
from .i18n import normalize_lang, t as i18n_t

APP_VERSION = "1.0.0"

WINDOWS_RESERVED_NAMES = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    "COM1",
    "COM2",
    "COM3",
    "COM4",
    "COM5",
    "COM6",
    "COM7",
    "COM8",
    "COM9",
    "LPT1",
    "LPT2",
    "LPT3",
    "LPT4",
    "LPT5",
    "LPT6",
    "LPT7",
    "LPT8",
    "LPT9",
}

PURGEABLE_TARGETS = {"session_clips", "exports", "session_exports", "thumbnails"}

_UMLAUT_MAP = str.maketrans(
    {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
        "Ä": "Ae",
        "Ö": "Oe",
        "Ü": "Ue",
    }
)

_FORBIDDEN_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_WIN_USER_PATH_RE = re.compile(r"([A-Za-z]:[\\/]+Users[\\/]+)([^\\/\s:\"'<>|?*]+)", re.IGNORECASE)
_POSIX_USER_PATH_RE = re.compile(r"(/(?:Users|home)/)([^/\s:\"'<>|?*]+)", re.IGNORECASE)
_SAFE_BACKUP_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+\.db$")

_TARGET_DIR_MAP = {
    "session_clips": SESSION_CACHE_DIR,
    "exports": EXPORTS_DIR,
    "session_exports": SESSION_EXPORTS_DIR,
    "thumbnails": THUMBNAILS_DIR,
}

_ALL_STORAGE_DIRS = (
    ("uploads", "Videos (Lokal)", UPLOADS_DIR, False),
    ("session_clips", "Kabinen-Clip-Cache", SESSION_CACHE_DIR, True),
    ("exports", "Exporte (Reels & Clips)", EXPORTS_DIR, True),
    ("session_exports", "Kabinen-Pakete", SESSION_EXPORTS_DIR, True),
    ("thumbnails", "Vorschaubilder", THUMBNAILS_DIR, True),
    ("training_samples", "KI-Trainingsdaten", TRAINING_SAMPLES_DIR, False),
    ("backups", "Datenbank-Backups", BACKUPS_DIR, False),
    ("logs", "Protokolle", LOGS_DIR, False),
)

_LOG_MAX_BYTES = 2 * 1024 * 1024
_LOG_BACKUP_COUNT = 3
_AUTO_BACKUP_KEEP = 7
_MIN_BACKUP_FREE_MB = 50.0


# ---------------------------------------------------------------------------
# Foolproof naming, privacy anonymization, disk/RAM guards & atomic writes
# ---------------------------------------------------------------------------


def sanitize_safe_name(
    raw: Any,
    default: str = "Unbenannt",
    max_len: int = 60,
    is_filename: bool = True,
) -> str:
    """Sanitize a display or filename string safely for Windows & POSIX filesystems."""
    text = "" if raw is None else str(raw)
    text = text.strip()
    if not text:
        return default

    if is_filename:
        text = text.translate(_UMLAUT_MAP)

    text = _FORBIDDEN_CHARS_RE.sub("", text)
    text = text.strip(" .")

    if is_filename:
        text = re.sub(r"[\s_]+", "_", text)
        text = text.strip(" ._")
    else:
        text = re.sub(r"\s+", " ", text)
        text = re.sub(r"_+", "_", text)
        text = text.strip(" ._")

    limit = max(8, int(max_len or 60))
    if len(text) > limit:
        text = text[:limit].rstrip(" ._")

    if not text or not any(ch.isalnum() for ch in text):
        return default

    if is_filename:
        stem = text.split(".", 1)[0].upper()
        if stem in WINDOWS_RESERVED_NAMES:
            prefixed = f"david_{text}"
            text = prefixed[:limit].rstrip(" ._") if limit >= 10 else prefixed

    return text


def anonymize_text(text: str) -> str:
    """Mask user profile paths and usernames for privacy-safe logs & diagnostics."""
    if not text:
        return ""
    out = str(text)
    try:
        home_str = str(Path.home())
        if home_str:
            variants = {
                home_str,
                home_str.replace("\\", "/"),
                home_str.replace("/", "\\"),
            }
            for variant in variants:
                if variant and len(variant) >= 4:
                    out = re.sub(re.escape(variant), "<USER>", out, flags=re.IGNORECASE)
    except Exception:
        pass

    out = _WIN_USER_PATH_RE.sub("<USER>", out)
    out = _POSIX_USER_PATH_RE.sub("<USER>", out)
    return out


def _existing_probe_dir(target_path: Path) -> Path:
    probe = target_path
    try:
        probe = target_path.resolve()
    except OSError:
        pass
    if probe.is_file():
        probe = probe.parent
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    if not probe.exists():
        probe = DATA_DIR if DATA_DIR.exists() else Path.cwd()
    return probe


def ensure_disk_space(target_path: Path, min_free_mb: float = 150.0) -> tuple[bool, float, str]:
    """Check free disk space on the filesystem backing `target_path`."""
    probe = _existing_probe_dir(Path(target_path))
    try:
        usage = shutil.disk_usage(str(probe))
        free_mb = round(usage.free / (1024.0 * 1024.0), 1)
    except OSError as exc:
        return (False, 0.0, f"Speicherplatz konnte nicht geprüft werden: {exc}")

    if free_mb < float(min_free_mb):
        return (
            False,
            free_mb,
            f"Nicht genug freier Speicherplatz: {free_mb:.0f} MB frei, mindestens {float(min_free_mb):.0f} MB benötigt. "
            "Bitte schaffe unter Einstellungen → Speicher Platz.",
        )
    return (True, free_mb, "")


def _get_memory_info_mb() -> tuple[float, float]:
    """Return (total_mb, available_mb) via Windows GlobalMemoryStatusEx or /proc/meminfo."""
    if os.name == "nt":
        try:
            class _MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = _MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                total_mb = stat.ullTotalPhys / (1024.0 * 1024.0)
                avail_mb = stat.ullAvailPhys / (1024.0 * 1024.0)
                return (round(total_mb, 1), round(avail_mb, 1))
        except Exception:
            pass
    else:
        meminfo = Path("/proc/meminfo")
        if meminfo.exists():
            try:
                total_kb = 0.0
                avail_kb = 0.0
                for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if line.startswith("MemTotal:"):
                        total_kb = float(line.split()[1])
                    elif line.startswith("MemAvailable:"):
                        avail_kb = float(line.split()[1])
                if total_kb > 0:
                    return (round(total_kb / 1024.0, 1), round(avail_kb / 1024.0, 1))
            except Exception:
                pass
    return (0.0, 0.0)


def check_ram_headroom(min_avail_mb: float = 512.0) -> tuple[bool, float, str]:
    """Check whether sufficient free RAM is currently available."""
    _total_mb, avail_mb = _get_memory_info_mb()
    if avail_mb <= 0.0:
        return (True, 0.0, "")
    if avail_mb < float(min_avail_mb):
        return (
            False,
            avail_mb,
            f"Wenig freier Arbeitsspeicher: {avail_mb:.0f} MB verfügbar (empfohlen: {float(min_avail_mb):.0f} MB). "
            "Bitte schließe andere Programme oder Browser-Tabs.",
        )
    return (True, avail_mb, "")


def atomic_write_bytes(target_path: Path, data: bytes, min_free_mb: float = 30.0) -> Path:
    """Safely write bytes via same-dir temp file + os.replace with disk space pre-check."""
    dest = Path(target_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    ok, _free_mb, msg = ensure_disk_space(dest.parent, min_free_mb=min_free_mb)
    if not ok:
        raise RuntimeError(msg)

    tmp_path = dest.parent / f"{dest.name}.tmp.{os.getpid()}"
    try:
        with open(tmp_path, "wb") as fh:
            fh.write(data)
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                pass
        os.replace(tmp_path, dest)
        return dest
    except OSError as exc:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        if exc.errno == errno.ENOSPC:
            raise RuntimeError(
                "Speicherplatz ist voll – Datei konnte nicht gespeichert werden. "
                "Bitte schaffe unter Einstellungen → Speicher Platz."
            ) from exc
        raise RuntimeError(f"Datei konnte nicht sicher gespeichert werden: {exc}") from exc


# ---------------------------------------------------------------------------
# Rotating logger & client error logging
# ---------------------------------------------------------------------------


def _log_file_path() -> Path:
    return LOGS_DIR / "david.log"


def setup_rotating_logger() -> logging.Logger:
    """Configure the shared 'david' rotating file logger (2 MB x 3 backups)."""
    ensure_dirs()
    log_file = _log_file_path()
    logger = logging.getLogger("david")
    logger.setLevel(logging.INFO)
    logger.propagate = False

    target_resolved = str(log_file.resolve())
    already_attached = False
    for handler in list(logger.handlers):
        if isinstance(handler, RotatingFileHandler):
            existing_resolved = str(Path(handler.baseFilename).resolve())
            if existing_resolved == target_resolved:
                already_attached = True
            else:
                logger.removeHandler(handler)
                try:
                    handler.close()
                except Exception:
                    pass

    if not already_attached:
        handler = RotatingFileHandler(
            str(log_file),
            maxBytes=_LOG_MAX_BYTES,
            backupCount=_LOG_BACKUP_COUNT,
            encoding="utf-8",
        )
        handler.setFormatter(
            logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s", datefmt="%Y-%m-%d %H:%M:%S")
        )
        logger.addHandler(handler)
    return logger


def append_client_log(
    level: str,
    message: str,
    source: str = "",
    stack: str = "",
    url: str = "",
) -> None:
    """Append a sanitized, anonymized [CLIENT] log line into david.log."""
    logger = setup_rotating_logger()
    lvl_key = str(level or "ERROR").strip().upper()
    level_map = {
        "DEBUG": logging.DEBUG,
        "INFO": logging.INFO,
        "WARN": logging.WARNING,
        "WARNING": logging.WARNING,
        "ERROR": logging.ERROR,
        "CRITICAL": logging.CRITICAL,
    }
    py_level = level_map.get(lvl_key, logging.ERROR)

    clean_msg = anonymize_text(str(message or "")[:800]).replace("\r", " ").replace("\n", " | ")
    clean_src = anonymize_text(str(source or "")[:200]).replace("\r", " ").replace("\n", " ")
    clean_url = anonymize_text(str(url or "")[:300]).replace("\r", " ").replace("\n", " ")
    clean_stack = anonymize_text(str(stack or "")[:800]).replace("\r", " ").replace("\n", " | ")

    parts = [f"[CLIENT] {clean_msg or '(leere Meldung)'}"]
    if clean_src:
        parts.append(f"src={clean_src}")
    if clean_url:
        parts.append(f"url={clean_url}")
    if clean_stack:
        parts.append(f"stack={clean_stack}")
    logger.log(py_level, " | ".join(parts))


def read_log_tail(max_lines: int = 200) -> dict[str, Any]:
    """Return the anonymized tail of david.log."""
    limit = max(1, min(2000, int(max_lines or 200)))
    log_file = _log_file_path()
    size_bytes = 0
    lines: list[str] = []
    if log_file.exists():
        try:
            size_bytes = log_file.stat().st_size
            with open(log_file, "r", encoding="utf-8", errors="replace") as fh:
                buf = deque(fh, maxlen=limit)
            lines = [anonymize_text(line.rstrip("\r\n")) for line in buf]
        except OSError:
            lines = []
    return {
        "lines": lines,
        "log_size_bytes": size_bytes,
        "log_path_display": "data/logs/david.log",
    }


# ---------------------------------------------------------------------------
# Hardware & System Quick-Check
# ---------------------------------------------------------------------------


def _get_cpu_name() -> str:
    if os.name == "nt":
        try:
            import winreg  # type: ignore

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "ProcessorNameString")
                name = str(val or "").strip()
                if name:
                    return re.sub(r"\s+", " ", name)
        except Exception:
            pass
    proc = platform.processor().strip()
    return proc if proc else (platform.machine() or "Unbekannte CPU")


def _check_ffmpeg() -> dict[str, Any]:
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    try:
        res = subprocess.run(
            ["ffmpeg", "-version"],
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=creationflags,
        )
        if res.returncode == 0:
            first_line = (res.stdout or res.stderr or "").splitlines()
            ver = first_line[0].strip() if first_line else "ffmpeg verfügbar"
            return {"available": True, "version": ver[:160]}
        return {"available": False, "version": ""}
    except (OSError, subprocess.SubprocessError):
        return {"available": False, "version": ""}


def _run_micro_benchmark(duration_ms: float = 150.0) -> float:
    """Fixed-time ~150 ms CPU micro-benchmark returning kops_per_sec."""
    target_s = max(0.05, min(0.5, float(duration_ms) / 1000.0))
    t0 = time.perf_counter()
    deadline = t0 + target_s
    ops = 0
    acc = 1.0001
    while True:
        # Unrolled small block to reduce perf_counter overhead
        for i in range(1, 201):
            acc = (acc * 1.00003 + i) % 9973.0
        ops += 200
        now = time.perf_counter()
        if now >= deadline:
            elapsed = max(1e-6, now - t0)
            break
    # Reference acc so Python cannot optimize away
    _ = acc
    return round((ops / 1000.0) / elapsed, 1)


def _safe_ai_capabilities() -> dict[str, Any]:
    try:
        from .analyzer import get_ai_capabilities

        return dict(get_ai_capabilities())
    except Exception:
        return {
            "stage_a_ready": True,
            "torch_ready": False,
            "opencv_ready": False,
            "numpy_ready": False,
            "yolo_ready": False,
            "ocr_engine": None,
            "ocr_ready": False,
            "stage_b_ready": False,
            "device": "cpu",
            "missing_packages": [],
        }


def _disk_stats(path: Path) -> dict[str, Any]:
    probe = _existing_probe_dir(path)
    try:
        usage = shutil.disk_usage(str(probe))
        return {
            "total_mb": round(usage.total / (1024.0 * 1024.0), 1),
            "free_mb": round(usage.free / (1024.0 * 1024.0), 1),
            "used_mb": round(usage.used / (1024.0 * 1024.0), 1),
            "total_gb": round(usage.total / (1024.0 ** 3), 2),
            "free_gb": round(usage.free / (1024.0 ** 3), 2),
            "available": True,
        }
    except OSError:
        return {
            "total_mb": 0.0,
            "free_mb": 0.0,
            "used_mb": 0.0,
            "total_gb": 0.0,
            "free_gb": 0.0,
            "available": False,
        }


def run_hardware_check(benchmark: bool = True, archive_dir: str = "", lang: str = "de") -> dict[str, Any]:
    """Run hardware, FFmpeg, AI capability, and optional micro-benchmark check."""
    norm_lang = normalize_lang(lang)
    ensure_dirs()
    cpu_name = _get_cpu_name()
    cpu_cores = max(1, int(os.cpu_count() or 1))
    ram_total_mb, ram_avail_mb = _get_memory_info_mb()
    ram_total_gb = round(ram_total_mb / 1024.0, 2) if ram_total_mb > 0 else 0.0
    ram_avail_gb = round(ram_avail_mb / 1024.0, 2) if ram_avail_mb > 0 else 0.0

    disk = _disk_stats(DATA_DIR)
    archive_disk: Optional[dict[str, Any]] = None
    arch_str = str(archive_dir or "").strip().strip('"')
    if arch_str:
        arch_path = Path(arch_str)
        try:
            exists = arch_path.exists() and arch_path.is_dir()
        except OSError:
            exists = False
        if exists:
            stats = _disk_stats(arch_path)
            stats["configured"] = True
            stats["exists"] = True
            archive_disk = stats
        else:
            archive_disk = {
                "configured": True,
                "exists": False,
                "available": False,
                "total_mb": 0.0,
                "free_mb": 0.0,
                "used_mb": 0.0,
                "total_gb": 0.0,
                "free_gb": 0.0,
            }

    ffmpeg_info = _check_ffmpeg()
    ai_caps = _safe_ai_capabilities()
    kops_per_sec = _run_micro_benchmark(150.0) if benchmark else 0.0

    # 3-tier classification
    if cpu_cores >= 8 and ram_total_gb >= 15.0 and (not benchmark or kops_per_sec >= 800.0):
        tier = "power"
        tier_label = i18n_t("backend.hw.tier_power", norm_lang)
        summary_text = i18n_t("backend.hw.summary_power", norm_lang, cores=cpu_cores, ram=f"{ram_total_gb:.0f}")
        recommended_settings: dict[str, Any] = {
            "ai": {
                "cpu_profile": "fast",
                "sample_fps": 3.0,
                "yolo_imgsz": 640,
                "quick_stage_a": False,
            },
            "kabine": {"render_profile": "720p"},
            "export": {"max_height": 1080},
            "storage": {
                "compress_preset": "1080p_crf24",
                "compress_target_height": 1080,
                "compress_crf": 24,
            },
        }
    elif cpu_cores >= 4 and ram_total_gb >= 7.0:
        tier = "standard"
        tier_label = i18n_t("backend.hw.tier_standard", norm_lang)
        summary_text = i18n_t("backend.hw.summary_standard", norm_lang, cores=cpu_cores, ram=f"{ram_total_gb:.0f}")
        recommended_settings = {
            "ai": {
                "cpu_profile": "balanced",
                "sample_fps": 2.0,
                "yolo_imgsz": 480,
                "quick_stage_a": False,
            },
            "kabine": {"render_profile": "720p"},
            "export": {"max_height": 720},
            "storage": {
                "compress_preset": "720p_crf26",
                "compress_target_height": 720,
                "compress_crf": 26,
            },
        }
    else:
        tier = "eco"
        tier_label = i18n_t("backend.hw.tier_eco", norm_lang)
        summary_text = i18n_t("backend.hw.summary_eco", norm_lang, cores=cpu_cores, ram=f"{ram_total_gb:.1f}")
        recommended_settings = {
            "ai": {
                "cpu_profile": "eco",
                "sample_fps": 1.0,
                "yolo_imgsz": 384,
                "quick_stage_a": True,
            },
            "kabine": {"render_profile": "540p"},
            "export": {"max_height": 720},
            "storage": {
                "compress_preset": "720p_crf28",
                "compress_target_height": 720,
                "compress_crf": 28,
            },
        }
    summary_de = summary_text

    warnings: list[dict[str, str]] = []
    free_gb = float(disk.get("free_gb") or 0.0)
    if disk.get("available"):
        if free_gb < 15.0:
            recommended_settings["kabine"]["render_profile"] = "540p"
            recommended_settings["storage"]["compress_preset"] = "720p_crf28"
            recommended_settings["storage"]["compress_target_height"] = 720
            recommended_settings["storage"]["compress_crf"] = 28
            recommended_settings["export"]["max_height"] = 720
        if free_gb < 10.0:
            warnings.append(
                {
                    "level": "critical",
                    "code": "disk_critical",
                    "message": i18n_t("backend.hw.warn_disk_critical", norm_lang, free_gb=f"{free_gb:.1f}"),
                }
            )
        elif free_gb < 25.0:
            warnings.append(
                {
                    "level": "warning",
                    "code": "disk_low",
                    "message": i18n_t("backend.hw.warn_disk_low", norm_lang, free_gb=f"{free_gb:.1f}"),
                }
            )

    if ram_avail_gb > 0 and ram_avail_gb < 2.0:
        warnings.append(
            {
                "level": "info",
                "code": "ram_low",
                "message": i18n_t("backend.hw.warn_ram_low", norm_lang, avail_gb=f"{ram_avail_gb:.1f}"),
            }
        )

    if not ffmpeg_info["available"]:
        warnings.append(
            {
                "level": "critical",
                "code": "ffmpeg_missing",
                "message": i18n_t("backend.hw.warn_ffmpeg_missing", norm_lang),
            }
        )

    if archive_disk is not None and not archive_disk.get("exists"):
        warnings.append(
            {
                "level": "warning",
                "code": "archive_offline",
                "message": i18n_t("backend.hw.warn_archive_offline", norm_lang),
            }
        )

    return {
        "lang": norm_lang,
        "tier": tier,
        "tier_label": tier_label,
        "summary_de": summary_de,
        "summary": summary_text,
        "cpu": {
            "name": cpu_name,
            "cores": cpu_cores,
        },
        "ram": {
            "total_mb": ram_total_mb,
            "available_mb": ram_avail_mb,
            "total_gb": ram_total_gb,
            "available_gb": ram_avail_gb,
        },
        "disk": disk,
        "archive_disk": archive_disk,
        "ffmpeg": ffmpeg_info,
        "ai_capabilities": ai_caps,
        "benchmark_kops_per_sec": kops_per_sec,
        "kops_per_sec": kops_per_sec,
        "recommended_settings": recommended_settings,
        "warnings": warnings,
        "checked_at": utc_now_iso(),
    }


# ---------------------------------------------------------------------------
# Storage summary & safe cache purge
# ---------------------------------------------------------------------------


def _dir_size_and_count(folder: Path) -> tuple[int, int]:
    total_bytes = 0
    file_count = 0
    if not folder.exists():
        return (0, 0)
    try:
        for root, _dirs, files in os.walk(str(folder)):
            for fname in files:
                fpath = Path(root) / fname
                try:
                    if not fpath.is_symlink():
                        total_bytes += fpath.stat().st_size
                        file_count += 1
                except OSError:
                    pass
    except OSError:
        pass
    return (total_bytes, file_count)


def get_storage_summary(archive_dir: str = "") -> dict[str, Any]:
    """Summarize disk usage of DAVID data folders without exposing raw user paths."""
    ensure_dirs()
    categories: list[dict[str, Any]] = []
    total_data_bytes = 0

    # Database size (incl. WAL/SHM)
    db_bytes = 0
    db_files = 0
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(str(DB_PATH) + suffix)
        if candidate.exists():
            try:
                db_bytes += candidate.stat().st_size
                db_files += 1
            except OSError:
                pass
    total_data_bytes += db_bytes
    categories.append(
        {
            "id": "database",
            "label": "Datenbank (Teams, Clips, Zeichnungen)",
            "bytes": db_bytes,
            "mb": round(db_bytes / (1024.0 * 1024.0), 2),
            "file_count": db_files,
            "purgeable": False,
        }
    )

    for cat_id, label, folder, purgeable in _ALL_STORAGE_DIRS:
        b, cnt = _dir_size_and_count(folder)
        total_data_bytes += b
        categories.append(
            {
                "id": cat_id,
                "label": label,
                "bytes": b,
                "mb": round(b / (1024.0 * 1024.0), 2),
                "file_count": cnt,
                "purgeable": purgeable,
            }
        )

    disk = _disk_stats(DATA_DIR)
    archive_disk: Optional[dict[str, Any]] = None
    arch_str = str(archive_dir or "").strip().strip('"')
    if arch_str:
        arch_path = Path(arch_str)
        try:
            exists = arch_path.exists() and arch_path.is_dir()
        except OSError:
            exists = False
        if exists:
            archive_disk = _disk_stats(arch_path)
            archive_disk["exists"] = True
        else:
            archive_disk = {"exists": False, "available": False, "free_gb": 0.0, "total_gb": 0.0}

    return {
        "total_bytes": total_data_bytes,
        "total_mb": round(total_data_bytes / (1024.0 * 1024.0), 2),
        "categories": categories,
        "disk": disk,
        "archive_disk": archive_disk,
        "purgeable_targets": sorted(PURGEABLE_TARGETS),
    }


def purge_cache(targets: list[str]) -> dict[str, Any]:
    """Safely purge ONLY whitelisted cache/export directories."""
    if not isinstance(targets, list):
        raise ValueError("Ungültige Auswahl für Cache-Bereinigung.")

    normalized = [str(t or "").strip() for t in targets if str(t or "").strip()]
    disallowed = [t for t in normalized if t not in PURGEABLE_TARGETS]
    if disallowed:
        raise ValueError(
            f"Diese Bereiche dürfen nicht automatisch gelöscht werden: {', '.join(disallowed)}"
        )

    unique_targets = list(dict.fromkeys(normalized))
    deleted_files = 0
    freed_bytes = 0

    for target in unique_targets:
        folder = _TARGET_DIR_MAP[target]
        if not folder.exists():
            continue
        for entry in list(folder.iterdir()):
            try:
                if entry.is_symlink():
                    continue
                if entry.is_file():
                    sz = entry.stat().st_size
                    entry.unlink()
                    deleted_files += 1
                    freed_bytes += sz
                elif entry.is_dir():
                    sz, cnt = _dir_size_and_count(entry)
                    shutil.rmtree(str(entry))
                    deleted_files += cnt
                    freed_bytes += sz
            except OSError:
                pass
        folder.mkdir(parents=True, exist_ok=True)

    if "session_clips" in unique_targets:
        with get_db() as conn:
            conn.execute("DELETE FROM prepared_clip_cache")
            conn.execute(
                """
                UPDATE trainer_sessions
                SET prepared_status = 'draft', prepared_at = '', total_size_bytes = 0
                WHERE prepared_status != 'draft'
                """
            )

    return {
        "purged_targets": unique_targets,
        "deleted_files": deleted_files,
        "freed_bytes": freed_bytes,
        "freed_mb": round(freed_bytes / (1024.0 * 1024.0), 2),
        "storage": get_storage_summary(),
    }


# ---------------------------------------------------------------------------
# System Doctor & 1-Click Auto-Repair
# ---------------------------------------------------------------------------


def _is_tmp_file(path: Path) -> bool:
    name = path.name.lower()
    return name.endswith(".tmp") or ".tmp." in name


def _iter_tmp_files() -> list[Path]:
    found: list[Path] = []
    if not DATA_DIR.exists():
        return found
    for root, _dirs, files in os.walk(str(DATA_DIR)):
        for fname in files:
            p = Path(root) / fname
            if _is_tmp_file(p):
                try:
                    if not p.is_symlink():
                        found.append(p)
                except OSError:
                    pass
    return found


def _iter_zero_byte_cache_files() -> list[Path]:
    found: list[Path] = []
    for folder in _TARGET_DIR_MAP.values():
        if not folder.exists():
            continue
        for root, _dirs, files in os.walk(str(folder)):
            for fname in files:
                p = Path(root) / fname
                try:
                    if not p.is_symlink() and p.is_file() and p.stat().st_size == 0:
                        found.append(p)
                except OSError:
                    pass
    return found


def run_system_doctor(archive_dir: str = "", lang: str = "de") -> dict[str, Any]:
    """Run non-destructive health checks across DB, cache, videos, FFmpeg, AI, disk & RAM."""
    norm_lang = normalize_lang(lang)
    ensure_dirs()
    checks: list[dict[str, Any]] = []

    # 1. DB integrity
    integrity_ok = False
    integrity_detail = ""
    if DB_PATH.exists():
        conn: Optional[sqlite3.Connection] = None
        try:
            conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
            row = conn.execute("PRAGMA integrity_check").fetchone()
            val = str(row[0]).strip() if row else ""
            integrity_ok = val.lower() == "ok"
            integrity_detail = (
                i18n_t("backend.doctor.db_ok", norm_lang)
                if integrity_ok
                else i18n_t("backend.doctor.db_check_msg", norm_lang, msg=val[:200])
            )
        except sqlite3.Error as exc:
            integrity_detail = i18n_t("backend.doctor.db_error", norm_lang, error=exc)
        finally:
            if conn is not None:
                try:
                    conn.close()
                except sqlite3.Error:
                    pass
    else:
        integrity_detail = i18n_t("backend.doctor.db_missing", norm_lang)
    checks.append(
        {
            "id": "db_integrity",
            "title": i18n_t("backend.doctor.db_integrity_title", norm_lang),
            "status": "ok" if integrity_ok else "error",
            "detail": integrity_detail,
            "repairable": False,
        }
    )

    # 2. Leftover .tmp files
    tmp_files = _iter_tmp_files()
    checks.append(
        {
            "id": "tmp_files",
            "title": i18n_t("backend.doctor.tmp_files_title", norm_lang),
            "status": "ok" if not tmp_files else "warning",
            "detail": (
                i18n_t("backend.doctor.tmp_ok", norm_lang)
                if not tmp_files
                else i18n_t("backend.doctor.tmp_found", norm_lang, count=len(tmp_files))
            ),
            "repairable": bool(tmp_files),
        }
    )

    # 3. 0-byte cache/export/thumbnail files
    zero_files = _iter_zero_byte_cache_files()
    checks.append(
        {
            "id": "zero_byte_files",
            "title": i18n_t("backend.doctor.zero_byte_title", norm_lang),
            "status": "ok" if not zero_files else "warning",
            "detail": (
                i18n_t("backend.doctor.zero_ok", norm_lang)
                if not zero_files
                else i18n_t("backend.doctor.zero_found", norm_lang, count=len(zero_files))
            ),
            "repairable": bool(zero_files),
        }
    )

    # 4. prepared_clip_cache consistency
    broken_cache_rows = 0
    try:
        with get_db() as conn:
            rows = conn.execute("SELECT id, file_path FROM prepared_clip_cache").fetchall()
        for r in rows:
            fp = Path(str(r["file_path"] or ""))
            try:
                if not fp.exists() or not fp.is_file() or fp.stat().st_size == 0:
                    broken_cache_rows += 1
            except OSError:
                broken_cache_rows += 1
    except sqlite3.Error:
        pass
    checks.append(
        {
            "id": "clip_cache",
            "title": i18n_t("backend.doctor.clip_cache_title", norm_lang),
            "status": "ok" if broken_cache_rows == 0 else "warning",
            "detail": (
                i18n_t("backend.doctor.clip_cache_ok", norm_lang)
                if broken_cache_rows == 0
                else i18n_t("backend.doctor.clip_cache_broken", norm_lang, count=broken_cache_rows)
            ),
            "repairable": broken_cache_rows > 0,
        }
    )

    # 5. Video reachability
    reachable = 0
    missing = 0
    try:
        with get_db() as conn:
            vrows = conn.execute("SELECT id, file_path, storage_status FROM videos").fetchall()
        for v in vrows:
            fp = str(v["file_path"] or "").strip()
            exists = False
            if fp:
                try:
                    exists = Path(fp).exists()
                except OSError:
                    exists = False
            if exists:
                reachable += 1
            else:
                missing += 1
    except sqlite3.Error:
        pass
    if missing == 0:
        vid_status = "ok"
        vid_detail = (
            i18n_t("backend.doctor.videos_ok", norm_lang, count=reachable)
            if reachable
            else i18n_t("backend.doctor.videos_none", norm_lang)
        )
    else:
        vid_status = "warning"
        vid_detail = i18n_t("backend.doctor.videos_missing", norm_lang, reachable=reachable, missing=missing)
    checks.append(
        {
            "id": "videos_reachability",
            "title": i18n_t("backend.doctor.videos_title", norm_lang),
            "status": vid_status,
            "detail": vid_detail,
            "repairable": False,
        }
    )

    # 6. FFmpeg
    ffmpeg_info = _check_ffmpeg()
    checks.append(
        {
            "id": "ffmpeg",
            "title": i18n_t("backend.doctor.ffmpeg_title", norm_lang),
            "status": "ok" if ffmpeg_info["available"] else "error",
            "detail": ffmpeg_info["version"] if ffmpeg_info["available"] else i18n_t("backend.doctor.ffmpeg_missing", norm_lang),
            "repairable": False,
        }
    )

    # 7. Stage-B AI packages (optional)
    ai_caps = _safe_ai_capabilities()
    if ai_caps.get("stage_b_ready"):
        ocr_label = ai_caps.get("ocr_engine") or i18n_t("backend.doctor.stage_b_no_ocr", norm_lang)
        sb_status = "ok"
        sb_detail = i18n_t("backend.doctor.stage_b_ok", norm_lang, ocr=ocr_label)
    else:
        missing_pkgs = ", ".join(ai_caps.get("missing_packages") or [])
        sb_status = "warning"
        suffix = (
            i18n_t("backend.doctor.stage_b_missing_suffix", norm_lang, pkgs=missing_pkgs)
            if missing_pkgs
            else "."
        )
        sb_detail = i18n_t("backend.doctor.stage_b_missing", norm_lang, suffix=suffix)
    checks.append(
        {
            "id": "stage_b",
            "title": i18n_t("backend.doctor.stage_b_title", norm_lang),
            "status": sb_status,
            "detail": sb_detail,
            "repairable": False,
        }
    )

    # 8. Disk space
    disk = _disk_stats(DATA_DIR)
    free_gb = float(disk.get("free_gb") or 0.0)
    if not disk.get("available"):
        disk_status = "warning"
        disk_detail = i18n_t("backend.doctor.disk_unreadable", norm_lang)
    elif free_gb < 10.0:
        disk_status = "error"
        disk_detail = i18n_t("backend.doctor.disk_critical", norm_lang, free_gb=f"{free_gb:.1f}")
    elif free_gb < 25.0:
        disk_status = "warning"
        disk_detail = i18n_t("backend.doctor.disk_low", norm_lang, free_gb=f"{free_gb:.1f}")
    else:
        disk_status = "ok"
        disk_detail = i18n_t("backend.doctor.disk_ok", norm_lang, free_gb=f"{free_gb:.1f}")
    arch_str = str(archive_dir or "").strip().strip('"')
    if arch_str:
        try:
            arch_ok = Path(arch_str).is_dir()
        except OSError:
            arch_ok = False
        if not arch_ok:
            if disk_status == "ok":
                disk_status = "warning"
            disk_detail += i18n_t("backend.doctor.disk_archive_offline", norm_lang)
    checks.append(
        {
            "id": "disk_space",
            "title": i18n_t("backend.doctor.disk_title", norm_lang),
            "status": disk_status,
            "detail": disk_detail,
            "repairable": False,
        }
    )

    # 9. RAM headroom
    ram_ok, avail_mb, ram_msg = check_ram_headroom(512.0)
    if ram_ok and avail_mb > 0:
        ram_detail = i18n_t("backend.doctor.ram_ok", norm_lang, avail_gb=f"{avail_mb / 1024.0:.1f}")
    elif not ram_ok and avail_mb > 0:
        ram_detail = (
            i18n_t("errors.ram_low", norm_lang, avail_mb=f"{avail_mb:.0f}", min_mb="512")
            if norm_lang != "de"
            else ram_msg
        )
    else:
        ram_detail = i18n_t("backend.doctor.ram_unknown", norm_lang)
    checks.append(
        {
            "id": "ram",
            "title": i18n_t("backend.doctor.ram_title", norm_lang),
            "status": "ok" if ram_ok else "warning",
            "detail": ram_detail,
            "repairable": False,
        }
    )

    statuses = {c["status"] for c in checks}
    if "error" in statuses:
        overall = "error"
        summary = i18n_t("backend.doctor.overall_error", norm_lang)
    elif "warning" in statuses:
        overall = "warning"
        summary = i18n_t("backend.doctor.overall_warning", norm_lang)
    else:
        overall = "ok"
        summary = i18n_t("backend.doctor.overall_ok", norm_lang)

    return {
        "lang": norm_lang,
        "overall": overall,
        "checks": checks,
        "summary": summary,
        "checked_at": utc_now_iso(),
    }


def run_auto_repair(archive_dir: str = "") -> dict[str, Any]:
    """Perform safe 1-click cleanup & DB cache consistency repair."""
    ensure_dirs()
    fixed_count = 0
    actions: list[str] = []
    now_ts = time.time()

    # 1. Remove stale .tmp files older than 5 seconds
    removed_tmp = 0
    for tmp_file in _iter_tmp_files():
        try:
            age_s = now_ts - tmp_file.stat().st_mtime
            if age_s > 5.0:
                tmp_file.unlink()
                removed_tmp += 1
        except OSError:
            pass
    if removed_tmp:
        fixed_count += removed_tmp
        actions.append(f"{removed_tmp} veraltete temporäre Datei(en) gelöscht.")

    # 2. Remove 0-byte files inside cache/export/thumbnail directories
    removed_zero = 0
    for zfile in _iter_zero_byte_cache_files():
        try:
            zfile.unlink()
            removed_zero += 1
        except OSError:
            pass
    if removed_zero:
        fixed_count += removed_zero
        actions.append(f"{removed_zero} defekte 0-Byte-Cache-Datei(en) entfernt.")

    # 3. Clean broken prepared_clip_cache rows and reset stale trainer_sessions
    removed_cache_rows = 0
    reset_sessions = 0
    with get_db() as conn:
        rows = conn.execute("SELECT id, clip_id, profile, burn_drawings, file_path FROM prepared_clip_cache").fetchall()
        for r in rows:
            fp = Path(str(r["file_path"] or ""))
            is_broken = False
            try:
                is_broken = (not fp.exists()) or (not fp.is_file()) or (fp.stat().st_size == 0)
            except OSError:
                is_broken = True
            if is_broken:
                conn.execute("DELETE FROM prepared_clip_cache WHERE id = ?", (r["id"],))
                removed_cache_rows += 1

        # Reset trainer_sessions marked 'ready' whose clips are no longer all cached
        sess_rows = conn.execute(
            "SELECT id, render_profile, burn_drawings FROM trainer_sessions WHERE prepared_status = 'ready'"
        ).fetchall()
        for sr in sess_rows:
            sid = sr["id"]
            item_rows = conn.execute(
                "SELECT clip_id FROM trainer_session_items WHERE session_id = ?", (sid,)
            ).fetchall()
            if not item_rows:
                stale = True
            else:
                stale = False
                for ir in item_rows:
                    hit = conn.execute(
                        """
                        SELECT 1 FROM prepared_clip_cache
                        WHERE clip_id = ? AND profile = ? AND burn_drawings = ?
                        LIMIT 1
                        """,
                        (ir["clip_id"], sr["render_profile"], sr["burn_drawings"]),
                    ).fetchone()
                    if not hit:
                        stale = True
                        break
            if stale:
                conn.execute(
                    "UPDATE trainer_sessions SET prepared_status = 'draft', prepared_at = '' WHERE id = ?",
                    (sid,),
                )
                reset_sessions += 1

    if removed_cache_rows:
        fixed_count += removed_cache_rows
        actions.append(f"{removed_cache_rows} verwaiste(n) Clip-Cache-Eintrag/Einträge bereinigt.")
    if reset_sessions:
        fixed_count += reset_sessions
        actions.append(f"{reset_sessions} Kabinen-Sitzung(en) auf 'Entwurf' zurückgesetzt (neu vorbereiten).")

    if not actions:
        actions.append("Keine reparierbaren Probleme gefunden – alles bereits sauber.")

    return {
        "fixed_count": fixed_count,
        "actions": actions,
        "doctor": run_system_doctor(archive_dir=archive_dir),
    }


# ---------------------------------------------------------------------------
# WAL-safe SQLite backups & restore
# ---------------------------------------------------------------------------


def _classify_backup_kind(filename: str) -> str:
    low = filename.lower()
    if low.startswith("david_auto_"):
        return "auto"
    if low.startswith("david_pre_restore_"):
        return "pre_restore"
    return "manual"


def _backup_entry(path: Path) -> dict[str, Any]:
    st = path.stat()
    created_at = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(timespec="seconds")
    return {
        "filename": path.name,
        "size_bytes": st.st_size,
        "size_mb": round(st.st_size / (1024.0 * 1024.0), 2),
        "created_at": created_at,
        "kind": _classify_backup_kind(path.name),
        "path_display": f"data/backups/{path.name}",
    }


def list_backups() -> list[dict[str, Any]]:
    """List available SQLite backup files newest first."""
    ensure_dirs()
    entries: list[tuple[float, dict[str, Any]]] = []
    if BACKUPS_DIR.exists():
        for p in BACKUPS_DIR.glob("*.db"):
            try:
                if p.is_file() and not p.is_symlink():
                    entries.append((p.stat().st_mtime, _backup_entry(p)))
            except OSError:
                pass
    entries.sort(key=lambda item: (item[0], item[1]["filename"]), reverse=True)
    return [item[1] for item in entries]


def _wal_safe_copy_db(src_path: Path, dest_path: Path) -> None:
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.parent / f"{dest_path.name}.tmp.{os.getpid()}"
    src_conn: Optional[sqlite3.Connection] = None
    dst_conn: Optional[sqlite3.Connection] = None
    try:
        src_conn = sqlite3.connect(str(src_path), timeout=30.0)
        dst_conn = sqlite3.connect(str(tmp_path), timeout=30.0)
        src_conn.backup(dst_conn)
        dst_conn.commit()
    except Exception:
        if dst_conn is not None:
            try:
                dst_conn.close()
            except sqlite3.Error:
                pass
            dst_conn = None
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise
    finally:
        if src_conn is not None:
            try:
                src_conn.close()
            except sqlite3.Error:
                pass
        if dst_conn is not None:
            try:
                dst_conn.close()
            except sqlite3.Error:
                pass
    os.replace(tmp_path, dest_path)


def create_db_backup(auto: bool = False) -> dict[str, Any]:
    """Create a WAL-safe SQLite backup inside BACKUPS_DIR."""
    ensure_dirs()
    ok, _free_mb, msg = ensure_disk_space(BACKUPS_DIR, min_free_mb=_MIN_BACKUP_FREE_MB)
    if not ok:
        raise RuntimeError(msg)
    if not DB_PATH.exists():
        raise FileNotFoundError("Keine Datenbank zum Sichern vorhanden.")

    if auto:
        fname = f"david_auto_{datetime.now().strftime('%Y-%m-%d')}.db"
    else:
        fname = f"david_backup_{datetime.now().strftime('%Y-%m-%d_%H%M%S')}.db"
    dest = BACKUPS_DIR / fname
    _wal_safe_copy_db(DB_PATH, dest)

    if auto:
        candidates = [p for p in BACKUPS_DIR.glob("david_auto_*.db") if p.is_file()]
        candidates.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        for old_file in candidates[_AUTO_BACKUP_KEEP:]:
            try:
                old_file.unlink()
            except OSError:
                pass

    return _backup_entry(dest)


def restore_db_backup(filename: str) -> dict[str, Any]:
    """Validate and safely restore a backup into the live DB via SQLite backup API."""
    ensure_dirs()
    raw_name = str(filename or "").strip()
    if (
        not raw_name
        or "/" in raw_name
        or "\\" in raw_name
        or ".." in raw_name
        or not _SAFE_BACKUP_NAME_RE.match(raw_name)
    ):
        raise ValueError("Ungültiger Backup-Dateiname.")

    backups_root = BACKUPS_DIR.resolve()
    backup_path = (BACKUPS_DIR / raw_name).resolve()
    if backup_path.parent != backups_root or not backup_path.is_file():
        raise FileNotFoundError(f"Backup nicht gefunden: {raw_name}")

    # Verify backup integrity before touching live DB
    chk_conn: Optional[sqlite3.Connection] = None
    try:
        chk_conn = sqlite3.connect(f"file:{backup_path.as_posix()}?mode=ro", uri=True, timeout=15.0)
        row = chk_conn.execute("PRAGMA integrity_check").fetchone()
        if not row or str(row[0]).strip().lower() != "ok":
            raise ValueError("Backup ist beschädigt und kann nicht wiederhergestellt werden.")
    except sqlite3.Error as exc:
        raise ValueError(f"Backup konnte nicht geprüft werden: {exc}") from exc
    finally:
        if chk_conn is not None:
            try:
                chk_conn.close()
            except sqlite3.Error:
                pass

    ok, _free_mb, msg = ensure_disk_space(BACKUPS_DIR, min_free_mb=_MIN_BACKUP_FREE_MB)
    if not ok:
        raise RuntimeError(msg)

    # Create pre-restore safety backup of current DB
    safety_name = ""
    if DB_PATH.exists() and DB_PATH.stat().st_size > 0:
        safety_name = f"david_pre_restore_{datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
        try:
            _wal_safe_copy_db(DB_PATH, BACKUPS_DIR / safety_name)
        except Exception as exc:
            logging.getLogger("david").warning("Pre-Restore-Sicherung fehlgeschlagen: %s", exc)
            safety_name = ""

    # Restore via SQLite backup API directly into live DB so open WAL handles remain safe
    src_conn: Optional[sqlite3.Connection] = None
    dst_conn: Optional[sqlite3.Connection] = None
    try:
        src_conn = sqlite3.connect(str(backup_path), timeout=30.0)
        dst_conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
        src_conn.backup(dst_conn)
        dst_conn.commit()
        try:
            dst_conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        except sqlite3.Error:
            pass
    finally:
        if src_conn is not None:
            try:
                src_conn.close()
            except sqlite3.Error:
                pass
        if dst_conn is not None:
            try:
                dst_conn.close()
            except sqlite3.Error:
                pass

    logging.getLogger("david").info("Backup '%s' wurde wiederhergestellt (Sicherung vorher: %s).", raw_name, safety_name or "-")
    return {
        "ok": True,
        "restored_from": raw_name,
        "safety_backup": safety_name,
        "integrity": "ok",
    }


# ---------------------------------------------------------------------------
# Privacy-sanitized Diagnostics ZIP
# ---------------------------------------------------------------------------


def _anonymize_obj(obj: Any) -> Any:
    if isinstance(obj, str):
        return anonymize_text(obj)
    if isinstance(obj, list):
        return [_anonymize_obj(item) for item in obj]
    if isinstance(obj, dict):
        return {str(k): _anonymize_obj(v) for k, v in obj.items()}
    return obj


def _collect_table_counts() -> dict[str, int]:
    tables = (
        "teams",
        "players",
        "plays",
        "videos",
        "clips",
        "drawings",
        "markers",
        "player_tracks",
        "ocr_corrections",
        "play_signatures",
        "social_templates",
        "video_labels",
        "trainer_sessions",
        "trainer_session_items",
        "prepared_clip_cache",
    )
    counts: dict[str, int] = {}
    if not DB_PATH.exists():
        return counts
    try:
        with get_db() as conn:
            existing = {
                row[0]
                for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            for tbl in tables:
                if tbl in existing:
                    counts[tbl] = int(conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0])
    except sqlite3.Error:
        pass
    return counts


def build_diagnostics_zip(
    user_note: str = "",
    client_errors: Optional[list[dict[str, Any]]] = None,
    archive_dir: str = "",
) -> bytes:
    """Build an in-memory privacy-sanitized diagnostics ZIP for support/debugging."""
    hw = run_hardware_check(benchmark=False, archive_dir=archive_dir)
    doctor = run_system_doctor(archive_dir=archive_dir)
    log_tail = read_log_tail(500)

    # Strictly privacy-safe system info: no usernames, no hostnames, no player names, no raw paths
    system_info = {
        "app_version": APP_VERSION,
        "generated_at": utc_now_iso(),
        "python_version": platform.python_version(),
        "os": platform.system(),
        "os_release": platform.release(),
        "machine": platform.machine(),
        "hardware": {
            "tier": hw.get("tier"),
            "tier_label": hw.get("tier_label"),
            "cpu": hw.get("cpu"),
            "ram": hw.get("ram"),
            "disk": hw.get("disk"),
            "ffmpeg": hw.get("ffmpeg"),
            "ai_capabilities": hw.get("ai_capabilities"),
            "warnings": hw.get("warnings"),
        },
        "table_counts": _collect_table_counts(),
    }

    safe_errors: list[dict[str, Any]] = []
    if isinstance(client_errors, list):
        for entry in client_errors[:100]:
            if isinstance(entry, dict):
                safe_errors.append(
                    {
                        k: anonymize_text(str(v)[:800]) if isinstance(v, str) else v
                        for k, v in list(entry.items())[:12]
                    }
                )
            else:
                safe_errors.append({"message": anonymize_text(str(entry)[:800])})

    safe_note = anonymize_text(str(user_note or "")[:4000])
    safe_health = _anonymize_obj(doctor)
    safe_system = _anonymize_obj(system_info)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("system_info.json", json.dumps(safe_system, ensure_ascii=False, indent=2))
        zf.writestr("health_report.json", json.dumps(safe_health, ensure_ascii=False, indent=2))
        zf.writestr("david_log_tail.txt", "\n".join(log_tail["lines"]))
        zf.writestr("client_errors.json", json.dumps(safe_errors, ensure_ascii=False, indent=2))
        zf.writestr("beschreibung.txt", safe_note)
    return buf.getvalue()
