"""Video archive & storage manager for DAVID 1.0 (compression, archive move, local fetch, offline reconnect)."""

from __future__ import annotations

import errno
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Optional

from .analyzer import (
    acquire_heavy_job_slot,
    create_job,
    is_job_cancelled,
    low_priority_popen_kwargs,
    normalize_cpu_profile,
    release_heavy_job_slot,
    safe_cpu_threads,
    update_job,
)
from .db import UPLOADS_DIR, get_db
from .system_check import ensure_disk_space
from .video_utils import probe_video

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}


def _unique_dest_path(folder: Path, filename: str) -> Path:
    candidate = folder / filename
    if not candidate.exists():
        return candidate
    stem = candidate.stem
    suffix = candidate.suffix
    idx = 1
    while True:
        alt = folder / f"{stem}_{idx}{suffix}"
        if not alt.exists():
            return alt
        idx += 1


def start_compress_video_job(
    video: dict[str, Any],
    target_height: int = 720,
    crf: int = 26,
    replace_original: bool = False,
    cpu_profile: str = "balanced",
) -> str:
    """Compress a large video to space-saving H.264/AAC MP4 in the background queue."""
    video_id = int(video["id"])
    src_path = Path(str(video["file_path"]))
    if not src_path.exists() or not src_path.is_file():
        raise FileNotFoundError(f"Videodatei nicht gefunden: {src_path}")

    target_h = 1080 if int(target_height) >= 1080 else 720
    crf_val = max(20, min(32, int(crf or 26)))
    cpu_prof = normalize_cpu_profile(cpu_profile)
    video_title = str(video.get("title") or src_path.stem)

    job_id = create_job(
        "compress",
        video_id,
        f"Archiv-Komprimierung ({target_h}p)",
        cpu_profile=cpu_prof,
        video_title=video_title,
        initial_status="queued",
    )

    def _friendly_os_error(exc: OSError, action: str) -> str:
        if exc.errno == errno.ENOSPC:
            return (
                f"Speicherplatz voll beim {action} – keine unvollständige Datei behalten. "
                "Bitte schaffe unter Einstellungen → Speicher Platz."
            )
        if exc.errno in (errno.EACCES, errno.EPERM):
            return f"Keine Schreibberechtigung beim {action}: {exc}"
        return f"Dateisystemfehler beim {action}: {exc}"

    def _worker() -> None:
        acquired = False
        out_path: Optional[Path] = None
        tmp_path: Optional[Path] = None
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return

            if not src_path.exists():
                raise RuntimeError(f"Quelldatei nicht gefunden: {src_path}")

            before_bytes = src_path.stat().st_size
            duration = max(0.5, float(video.get("duration") or 0.0))
            has_audio = bool(video.get("has_audio"))

            # Prefer saving beside original; fall back to UPLOADS_DIR if read-only
            out_dir = src_path.parent
            try:
                out_dir.mkdir(parents=True, exist_ok=True)
                test_out = out_dir / f"{src_path.stem}_archiv{target_h}p.mp4"
                out_path = test_out if test_out.resolve() != src_path.resolve() else _unique_dest_path(out_dir, f"{src_path.stem}_komp{target_h}p.mp4")
            except OSError:
                UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
                out_path = _unique_dest_path(UPLOADS_DIR, f"{src_path.stem}_archiv{target_h}p.mp4")

            if out_path.exists():
                out_path = _unique_dest_path(out_path.parent, out_path.name)

            disk_ok, _free_mb, disk_msg = ensure_disk_space(out_path.parent, min_free_mb=200.0)
            if not disk_ok:
                raise RuntimeError(disk_msg)

            tmp_path = out_path.with_name(f"{out_path.stem}.tmp.{os.getpid()}.mp4")
            tmp_path.unlink(missing_ok=True)

            threads = safe_cpu_threads(cpu_prof)
            scale_expr = (
                f"scale=trunc(iw*min(1\\,{target_h}/ih)/2)*2:"
                f"trunc(ih*min(1\\,{target_h}/ih)/2)*2"
            )
            cmd = [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-progress",
                "pipe:1",
                "-nostats",
                "-threads",
                str(threads),
                "-i",
                str(src_path),
                "-vf",
                scale_expr,
                "-r",
                "25",
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                str(crf_val),
                "-threads",
                str(threads),
                "-pix_fmt",
                "yuv420p",
            ]
            if has_audio:
                cmd += ["-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2"]
            else:
                cmd += ["-an"]
            cmd += ["-movflags", "+faststart", str(tmp_path)]

            update_job(job_id, progress=2.0, message=f"Komprimiere auf {target_h}p (H.264)...")
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                **low_priority_popen_kwargs(),
            )

            assert proc.stdout is not None
            for line in proc.stdout:
                if is_job_cancelled(job_id):
                    proc.terminate()
                    break
                line = line.strip()
                if line.startswith("out_time_ms="):
                    try:
                        ms = int(line.split("=", 1)[1])
                        cur_s = ms / 1_000_000.0
                        pct = min(96.0, max(2.0, (cur_s / duration) * 96.0))
                        update_job(job_id, progress=pct, message=f"Komprimiere ({target_h}p): {cur_s:.0f}s / {duration:.0f}s")
                    except (ValueError, TypeError):
                        pass

            stderr_out = proc.stderr.read() if proc.stderr else ""
            proc.wait(timeout=30)

            if is_job_cancelled(job_id):
                if tmp_path and tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
                update_job(job_id, status="cancelled", message="Komprimierung abgebrochen.")
                return

            if proc.returncode != 0:
                if tmp_path and tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
                raise RuntimeError(f"FFmpeg-Fehler bei Komprimierung: {stderr_out[-400:]}")

            if not tmp_path.exists() or tmp_path.stat().st_size < 4096:
                if tmp_path and tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
                raise RuntimeError("Komprimierte Datei ist leer oder unvollständig.")

            os.replace(tmp_path, out_path)
            tmp_path = None

            meta = probe_video(out_path)
            after_bytes = out_path.stat().st_size
            saved_bytes = max(0, before_bytes - after_bytes)
            saved_pct = round((saved_bytes / before_bytes) * 100.0, 1) if before_bytes > 0 else 0.0

            new_resolved = str(out_path.resolve())
            old_resolved = str(src_path.resolve())

            with get_db() as conn:
                conn.execute(
                    """
                    UPDATE videos
                    SET file_path = ?, duration = ?, width = ?, height = ?, fps = ?,
                        has_audio = ?, file_size_bytes = ?, storage_status = 'local'
                    WHERE id = ?
                    """,
                    (
                        new_resolved,
                        float(meta["duration"]) or duration,
                        int(meta["width"]),
                        int(meta["height"]),
                        float(meta["fps"]),
                        1 if meta["has_audio"] else 0,
                        int(after_bytes),
                        video_id,
                    ),
                )

            original_removed = False
            if replace_original and new_resolved != old_resolved and src_path.exists():
                try:
                    src_path.unlink()
                    original_removed = True
                except OSError:
                    original_removed = False

            update_job(
                job_id,
                progress=100.0,
                status="completed",
                message=f"Fertig! {round(before_bytes / 1048576, 1)} MB → {round(after_bytes / 1048576, 1)} MB ({saved_pct}% gespart)",
                result={
                    "video_id": video_id,
                    "new_path": new_resolved,
                    "before_bytes": before_bytes,
                    "after_bytes": after_bytes,
                    "saved_bytes": saved_bytes,
                    "saved_pct": saved_pct,
                    "original_removed": original_removed,
                    "width": int(meta["width"]),
                    "height": int(meta["height"]),
                },
            )
        except OSError as exc:
            if tmp_path and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            msg = _friendly_os_error(exc, "Komprimieren")
            update_job(job_id, status="failed", error=msg, message=msg)
        except Exception as exc:
            if tmp_path and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            if out_path and out_path.exists() and str(out_path.resolve()) != str(src_path.resolve()):
                try:
                    if out_path.stat().st_size < 4096:
                        out_path.unlink(missing_ok=True)
                except OSError:
                    pass
            update_job(job_id, status="failed", error=str(exc), message=f"Komprimierung fehlgeschlagen: {exc}")
        finally:
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True).start()
    return job_id


def move_video_to_archive(video_id: int, archive_dir: str) -> dict[str, Any]:
    """Safely copy video to archive folder, verify size, remove source, update DB."""
    if not archive_dir or not archive_dir.strip():
        raise ValueError("Bitte wähle zuerst einen Archiv-Ordner (z. B. Google Drive oder externe Festplatte).")
    target_dir = Path(archive_dir.strip().strip('"'))
    target_dir.mkdir(parents=True, exist_ok=True)

    with get_db() as conn:
        row = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
        if not row:
            raise LookupError("Video nicht gefunden.")
        src = Path(str(row["file_path"] or ""))
        if not src.exists() or not src.is_file():
            raise FileNotFoundError(f"Quelldatei nicht gefunden: {src}")

    src_size = src.stat().st_size
    if src.parent.resolve() == target_dir.resolve():
        dest = src
    else:
        need_mb = max(50.0, (src_size / (1024.0 * 1024.0)) + 25.0)
        disk_ok, _free_mb, disk_msg = ensure_disk_space(target_dir, min_free_mb=need_mb)
        if not disk_ok:
            raise RuntimeError(disk_msg)
        dest = _unique_dest_path(target_dir, src.name)
        tmp_dest = dest.with_name(f"{dest.name}.tmp.{os.getpid()}")
        try:
            shutil.copy2(str(src), str(tmp_dest))
            if not tmp_dest.exists() or tmp_dest.stat().st_size != src_size:
                tmp_dest.unlink(missing_ok=True)
                raise RuntimeError("Kopierprüfung fehlgeschlagen – Original wurde sicher behalten.")
            os.replace(tmp_dest, dest)
        except OSError as exc:
            if tmp_dest.exists():
                tmp_dest.unlink(missing_ok=True)
            if exc.errno == errno.ENOSPC:
                raise RuntimeError("Archiv-Speicher ist voll – Original wurde sicher behalten.") from exc
            if exc.errno in (errno.EACCES, errno.EPERM):
                raise RuntimeError(f"Keine Schreibberechtigung im Archiv-Ordner: {target_dir}") from exc
            raise RuntimeError(f"Archivierung fehlgeschlagen (Original behalten): {exc}") from exc
        try:
            src.unlink()
        except OSError:
            pass

    dest_str = str(dest.resolve())
    with get_db() as conn:
        conn.execute(
            """
            UPDATE videos
            SET file_path = ?, archive_path = ?, storage_status = 'archived', file_size_bytes = ?
            WHERE id = ?
            """,
            (dest_str, dest_str, int(src_size), video_id),
        )
    return {
        "video_id": video_id,
        "archive_path": dest_str,
        "file_path": dest_str,
        "storage_status": "archived",
        "file_size_bytes": int(src_size),
    }


def copy_archived_video_locally(video_id: int) -> dict[str, Any]:
    """Copy an archived/cloud video into local uploads dir for smooth frame-accurate editing."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
        if not row:
            raise LookupError("Video nicht gefunden.")
        current_path = Path(str(row["file_path"] or ""))
        arch_path = Path(str(row["archive_path"] or "")) if row["archive_path"] else current_path
        src = current_path if current_path.exists() else arch_path
        if not src.exists() or not src.is_file():
            raise FileNotFoundError(f"Archivdatei ist gerade nicht erreichbar: {src}")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    src_size = src.stat().st_size
    local_dest = UPLOADS_DIR / f"local_{video_id}_{src.name}"
    if local_dest.resolve() != src.resolve():
        need_mb = max(50.0, (src_size / (1024.0 * 1024.0)) + 25.0)
        disk_ok, _free_mb, disk_msg = ensure_disk_space(UPLOADS_DIR, min_free_mb=need_mb)
        if not disk_ok:
            raise RuntimeError(disk_msg)
        tmp_dest = local_dest.with_name(f"{local_dest.name}.tmp.{os.getpid()}")
        try:
            shutil.copy2(str(src), str(tmp_dest))
            if not tmp_dest.exists() or tmp_dest.stat().st_size != src_size:
                tmp_dest.unlink(missing_ok=True)
                raise RuntimeError("Lokale Kopie war unvollständig.")
            os.replace(tmp_dest, local_dest)
        except OSError as exc:
            if tmp_dest.exists():
                tmp_dest.unlink(missing_ok=True)
            if exc.errno == errno.ENOSPC:
                raise RuntimeError("Lokaler Speicher ist voll – Video konnte nicht heruntergeladen werden.") from exc
            if exc.errno in (errno.EACCES, errno.EPERM):
                raise RuntimeError("Keine Schreibberechtigung im lokalen Video-Ordner.") from exc
            raise RuntimeError(f"Lokale Kopie fehlgeschlagen: {exc}") from exc

    local_str = str(local_dest.resolve())
    size_bytes = local_dest.stat().st_size
    with get_db() as conn:
        conn.execute(
            """
            UPDATE videos
            SET file_path = ?, archive_path = ?, storage_status = 'local', file_size_bytes = ?
            WHERE id = ?
            """,
            (local_str, str(src.resolve()), int(size_bytes), video_id),
        )
    return {
        "video_id": video_id,
        "file_path": local_str,
        "archive_path": str(src.resolve()),
        "storage_status": "local",
        "file_size_bytes": int(size_bytes),
    }


def release_local_video_keep_stats(video_id: int, delete_file: bool = False) -> dict[str, Any]:
    """Free local disk space while keeping 100% of clips, shot charts & season statistics."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
        if not row:
            raise LookupError("Video nicht gefunden.")
        cur_path = Path(str(row["file_path"] or "")) if row["file_path"] else None
        arch_str = str(row["archive_path"] or "").strip()
        arch_path = Path(arch_str) if arch_str else None

    deleted = False
    # Case 1: Video was temporarily copied locally from an archive path
    if arch_path and cur_path and arch_path.resolve() != cur_path.resolve():
        if delete_file and cur_path.exists():
            try:
                cur_path.unlink()
                deleted = True
            except OSError:
                deleted = False
        new_status = "archived"
        new_file_path = str(arch_path)
    else:
        # Case 2: No archive copy — keep statistics only
        if delete_file and cur_path and cur_path.exists():
            try:
                cur_path.unlink()
                deleted = True
            except OSError:
                deleted = False
        new_status = "stats_only"
        new_file_path = str(cur_path) if cur_path else ""

    with get_db() as conn:
        conn.execute(
            "UPDATE videos SET file_path = ?, storage_status = ? WHERE id = ?",
            (new_file_path, new_status, video_id),
        )
    return {
        "video_id": video_id,
        "storage_status": new_status,
        "file_path": new_file_path,
        "deleted_file": deleted,
    }


def reconnect_archive_folder(archive_dir: str) -> dict[str, Any]:
    """Scan an archive folder (and 1 subfolder level) to auto-reconnect offline/moved videos by filename."""
    if not archive_dir or not archive_dir.strip():
        raise ValueError("Bitte wähle einen gültigen Archiv-Ordner.")
    root = Path(archive_dir.strip().strip('"'))
    if not root.exists() or not root.is_dir():
        raise FileNotFoundError(f"Archiv-Ordner nicht gefunden: {root}")

    found_by_name: dict[str, Path] = {}
    for item in root.iterdir():
        if item.is_file() and item.suffix.lower() in VIDEO_EXTS:
            found_by_name.setdefault(item.name.lower(), item)
        elif item.is_dir():
            try:
                for sub in item.iterdir():
                    if sub.is_file() and sub.suffix.lower() in VIDEO_EXTS:
                        found_by_name.setdefault(sub.name.lower(), sub)
            except OSError:
                continue

    reconnected_ids: list[int] = []
    checked_count = 0
    with get_db() as conn:
        rows = conn.execute("SELECT id, file_path, archive_path, storage_status FROM videos").fetchall()
        for r in rows:
            checked_count += 1
            fp = str(r["file_path"] or "")
            arch = str(r["archive_path"] or "")
            cur_exists = bool(fp and Path(fp).exists() and Path(fp).is_file())
            if cur_exists and r["storage_status"] != "stats_only":
                continue

            names_to_try = []
            if fp:
                names_to_try.append(Path(fp).name.lower())
            if arch:
                names_to_try.append(Path(arch).name.lower())

            match: Optional[Path] = None
            for nm in names_to_try:
                if nm in found_by_name:
                    match = found_by_name[nm]
                    break
            if match is not None:
                m_str = str(match.resolve())
                size_b = match.stat().st_size
                conn.execute(
                    """
                    UPDATE videos
                    SET file_path = ?, archive_path = ?, storage_status = 'archived', file_size_bytes = ?
                    WHERE id = ?
                    """,
                    (m_str, m_str, int(size_b), int(r["id"])),
                )
                reconnected_ids.append(int(r["id"]))

    return {
        "archive_dir": str(root.resolve()),
        "checked_count": checked_count,
        "reconnected_count": len(reconnected_ids),
        "reconnected_ids": reconnected_ids,
    }
