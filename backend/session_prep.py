"""Session preparation, 720p/540p faststart clip cache, .davidpack / MP4 export & archive copy for DAVID 1.0."""

from __future__ import annotations

import errno
import hashlib
import io
import json
import math
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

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
from .db import (
    SESSION_CACHE_DIR,
    SESSION_EXPORTS_DIR,
    get_db,
    safe_json_dumps,
    safe_json_loads,
    utc_now_iso,
)
from .exporter import (
    _build_crop_filter,
    _compute_output_size,
    _load_bold_font,
    _load_font,
    _parse_clip_crop,
    _render_overlay_png,
    _transform_drawing_for_crop,
)
from .settings_store import SETTINGS_PREF_KEY, get_settings
from .system_check import ensure_disk_space, sanitize_safe_name
from .video_utils import probe_video

VALID_RENDER_PROFILES = ("720p", "540p")
PROFILE_HEIGHTS = {"720p": 720, "540p": 540}
VALID_EXPORT_FORMATS = ("davidpack", "mp4_zip", "merged_mp4", "whatsapp_feedback")
ARCHIVE_SUBDIR_NAME = "Kabinen-Sessions"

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


def normalize_render_profile(profile: Optional[str]) -> str:
    p = str(profile or "720p").strip().lower()
    return p if p in VALID_RENDER_PROFILES else "720p"


def sanitize_export_name(name: Optional[str], default: str = "Kabinen_Session") -> str:
    """Turn arbitrary German session/clip titles into clean readable URL-safe filenames."""
    cleaned = re.sub(r"[#%?&+]+", "", str(name or ""))
    return sanitize_safe_name(cleaned, default=default, max_len=72, is_filename=True)


def generate_share_token(length: int = 10) -> str:
    alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(max(8, length)))


def _video_file_stat(video_row: dict[str, Any]) -> tuple[bool, int, int]:
    fp = str(video_row.get("file_path") or "").strip()
    if not fp:
        return (False, 0, 0)
    try:
        p = Path(fp)
        if p.exists() and p.is_file():
            st = p.stat()
            return (True, int(st.st_size), int(getattr(st, "st_mtime_ns", int(st.st_mtime * 1e9))))
    except OSError:
        pass
    return (False, 0, 0)


def _compute_clip_output_dims(
    video_row: dict[str, Any],
    clip_crop: Optional[dict[str, float]],
    profile: str,
) -> tuple[int, int]:
    target_h = PROFILE_HEIGHTS.get(normalize_render_profile(profile), 720)
    src_w = int(video_row.get("width") or 1280)
    src_h = int(video_row.get("height") or 720)
    if src_w <= 0 or src_h <= 0:
        src_w, src_h = 1280, 720
    if clip_crop:
        eff_w = max(2, int(round(src_w * float(clip_crop["w"]))))
        eff_h = max(2, int(round(src_h * float(clip_crop["h"]))))
        return _compute_output_size(eff_w, eff_h, target_h)
    return _compute_output_size(src_w, src_h, target_h)


def build_clip_relative_drawings(
    clip_row: dict[str, Any],
    all_drawings: list[dict[str, Any]],
    src_w: int = 0,
    src_h: int = 0,
    out_w: int = 0,
    out_h: int = 0,
    transform_crop: bool = True,
) -> list[dict[str, Any]]:
    """Convert drawing timestamps & spotlight keyframes to clip-relative 0..duration and remap coords for crop."""
    c_start = max(0.0, float(clip_row.get("start_time") or 0.0))
    c_end = max(c_start + 0.1, float(clip_row.get("end_time") or c_start + 0.1))
    clip_dur = max(0.1, c_end - c_start)
    cid = int(clip_row.get("id") or 0)
    clip_crop = _parse_clip_crop(clip_row) if transform_crop else None

    eff_src_w = src_w if src_w > 0 else 1280
    eff_src_h = src_h if src_h > 0 else 720
    eff_out_w = out_w if out_w > 0 else eff_src_w
    eff_out_h = out_h if out_h > 0 else eff_src_h

    matched: list[dict[str, Any]] = []
    for raw_d in all_drawings:
        d = dict(raw_d)
        if isinstance(d.get("data"), dict):
            data = json.loads(json.dumps(d["data"]))
        else:
            data = safe_json_loads(d.get("data_json"), {})
            if not isinstance(data, dict):
                data = {}
        d["data"] = data

        d_clip_id = d.get("clip_id")
        ts = float(d.get("timestamp") or 0.0)
        d_dur = max(0.2, float(d.get("duration") or 3.0))
        d_end = ts + d_dur

        belongs = False
        if d_clip_id is not None and int(d_clip_id) == cid:
            belongs = True
        elif d_clip_id is None and d_end >= c_start - 0.1 and ts <= c_end + 0.1:
            belongs = True
        if not belongs:
            continue

        rel_ts = max(0.0, min(clip_dur, ts - c_start))
        # Clamp drawing duration so it stays meaningful relative to the clip
        if ts < c_start:
            rel_end = max(0.2, min(clip_dur, d_end - c_start))
            rel_dur = max(0.2, rel_end - rel_ts)
        else:
            rel_dur = max(0.2, min(clip_dur - rel_ts, d_dur)) if rel_ts < clip_dur else 0.2

        cloned: dict[str, Any] = {
            "id": d.get("id"),
            "clip_id": cid,
            "video_id": d.get("video_id"),
            "tool": str(d.get("tool") or "arrow"),
            "color": str(d.get("color") or "#f59e0b"),
            "stroke_width": float(d.get("stroke_width") or 4.0),
            "timestamp": round(rel_ts, 3),
            "duration": round(rel_dur, 3),
            "freeze_duration": float(d.get("freeze_duration") or 0.0),
            "data": data,
        }

        if cloned["tool"] == "spotlight" and isinstance(data.get("keyframes"), list):
            rel_kfs = []
            for kf in data["keyframes"]:
                if not isinstance(kf, dict):
                    continue
                try:
                    kt = float(kf.get("t", ts)) - c_start
                    rel_kfs.append(
                        {
                            "t": round(max(0.0, min(clip_dur, kt)), 3),
                            "x": float(kf.get("x", 0.5)),
                            "y": float(kf.get("y", 0.5)),
                            "r": float(kf.get("r", 0.06)),
                        }
                    )
                except (ValueError, TypeError):
                    continue
            rel_kfs.sort(key=lambda k: k["t"])
            cloned["data"] = {**data, "keyframes": rel_kfs}

        if clip_crop:
            cloned = _transform_drawing_for_crop(
                cloned, clip_crop, eff_src_w, eff_src_h, eff_out_w, eff_out_h
            )

        matched.append(cloned)

    matched.sort(key=lambda item: (float(item["timestamp"]), int(item.get("id") or 0)))
    return matched


def compute_clip_signature(
    video_row: dict[str, Any],
    clip_row: dict[str, Any],
    drawings: list[dict[str, Any]],
    profile: str,
    burn_drawings: bool,
) -> str:
    """Compute a deterministic SHA-256 hex prefix capturing source file + trim + crop + render options (+ drawings if burned)."""
    _, fsize, fmtime = _video_file_stat(video_row)
    payload: dict[str, Any] = {
        "video_id": int(video_row.get("id") or 0),
        "file_path": str(video_row.get("file_path") or ""),
        "file_size": fsize,
        "file_mtime_ns": fmtime,
        "clip_id": int(clip_row.get("id") or 0),
        "start_time": round(float(clip_row.get("start_time") or 0.0), 3),
        "end_time": round(float(clip_row.get("end_time") or 0.0), 3),
        "crop": _parse_clip_crop(clip_row),
        "profile": normalize_render_profile(profile),
        "burn_drawings": bool(burn_drawings),
    }
    if burn_drawings:
        payload["drawings"] = [
            {
                "tool": d.get("tool"),
                "color": d.get("color"),
                "stroke_width": d.get("stroke_width"),
                "timestamp": d.get("timestamp"),
                "duration": d.get("duration"),
                "data": d.get("data") if isinstance(d.get("data"), dict) else safe_json_loads(d.get("data_json"), {}),
            }
            for d in drawings
        ]
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()[:24]


def get_valid_cache_entry(
    conn: Any,
    clip_id: int,
    profile: str,
    burn_drawings: bool,
    expected_sig: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    row = conn.execute(
        """
        SELECT * FROM prepared_clip_cache
        WHERE clip_id = ? AND profile = ? AND burn_drawings = ?
        LIMIT 1
        """,
        (int(clip_id), normalize_render_profile(profile), 1 if burn_drawings else 0),
    ).fetchone()
    if not row:
        return None
    d = dict(row)
    if expected_sig and str(d.get("source_signature") or "") != expected_sig:
        return None
    fp = Path(str(d.get("file_path") or ""))
    if not fp.exists() or not fp.is_file() or fp.stat().st_size <= 0:
        return None
    return d


def get_archive_dir_from_prefs(conn: Any = None) -> str:
    if conn is None:
        return str(get_settings()["storage"]["archive_dir"] or "").strip().strip('"')

    row_s = conn.execute("SELECT value_json FROM app_preferences WHERE key = ?", (SETTINGS_PREF_KEY,)).fetchone()
    if row_s:
        obj = safe_json_loads(row_s["value_json"], {})
        if isinstance(obj, dict) and isinstance(obj.get("storage"), dict):
            val = str(obj["storage"].get("archive_dir") or "").strip().strip('"')
            if val:
                return val
    row = conn.execute("SELECT value_json FROM app_preferences WHERE key = 'archive_dir'").fetchone()
    if row:
        val = safe_json_loads(row["value_json"], "")
        if isinstance(val, str) and val.strip():
            return val.strip().strip('"')
    row2 = conn.execute("SELECT value_json FROM app_preferences WHERE key = 'archive_settings'").fetchone()
    if row2:
        obj = safe_json_loads(row2["value_json"], {})
        if isinstance(obj, dict):
            val = str(obj.get("archive_dir") or "").strip().strip('"')
            if val:
                return val
    return ""


def copy_export_to_archive(src_path: Path, archive_dir: Optional[str] = None) -> dict[str, Any]:
    """Copy a finished session export into <archive_dir>/Kabinen-Sessions/."""
    target_root_str = str(archive_dir or "").strip().strip('"') or get_archive_dir_from_prefs()
    if not target_root_str:
        raise ValueError("Kein Archiv-Ordner konfiguriert (bitte zuerst unter Archiv/Speicher einen Ordner festlegen).")
    root = Path(target_root_str)
    if not root.exists() or not root.is_dir():
        raise FileNotFoundError(f"Archiv-Ordner nicht erreichbar: {root}")
    dest_dir = root / ARCHIVE_SUBDIR_NAME
    dest_dir.mkdir(parents=True, exist_ok=True)
    src_size = src_path.stat().st_size
    need_mb = max(50.0, (src_size / (1024.0 * 1024.0)) + 20.0)
    disk_ok, _free_mb, disk_msg = ensure_disk_space(dest_dir, min_free_mb=need_mb)
    if not disk_ok:
        raise RuntimeError(disk_msg)
    dest_path = dest_dir / src_path.name
    tmp_path = dest_path.with_name(f"{dest_path.name}.tmp.{os.getpid()}")
    try:
        shutil.copy2(str(src_path), str(tmp_path))
        if not tmp_path.exists() or tmp_path.stat().st_size != src_size:
            tmp_path.unlink(missing_ok=True)
            raise RuntimeError("Archiv-Kopie war unvollständig.")
        os.replace(tmp_path, dest_path)
    except OSError as exc:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            raise RuntimeError("Archiv-Speicher ist voll – Datei konnte nicht kopiert werden.") from exc
        if exc.errno in (errno.EACCES, errno.EPERM):
            raise RuntimeError(f"Keine Schreibberechtigung im Archiv-Ordner: {dest_dir}") from exc
        raise RuntimeError(f"Archiv-Kopie fehlgeschlagen: {exc}") from exc
    return {
        "ok": True,
        "archive_dir": str(dest_dir),
        "archive_path": str(dest_path),
        "filename": src_path.name,
        "size_bytes": int(dest_path.stat().st_size),
    }


def unique_export_path(stem: str, ext: str) -> Path:
    SESSION_EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    clean_stem = sanitize_export_name(stem)
    clean_ext = ext if ext.startswith(".") else f".{ext}"
    cand = SESSION_EXPORTS_DIR / f"{clean_stem}{clean_ext}"
    if not cand.exists():
        return cand
    for idx in range(2, 500):
        cand = SESSION_EXPORTS_DIR / f"{clean_stem}_{idx}{clean_ext}"
        if not cand.exists():
            return cand
    return SESSION_EXPORTS_DIR / f"{clean_stem}_{uuid.uuid4().hex[:6]}{clean_ext}"


def resolve_session_export_path(filename: str) -> Path:
    safe_name = Path(filename).name
    if not safe_name or safe_name in (".", ".."):
        raise ValueError("Ungültiger Dateiname.")
    base_dir = SESSION_EXPORTS_DIR.resolve()
    target = (base_dir / safe_name).resolve()
    if base_dir not in target.parents:
        raise ValueError("Ungültiger Dateipfad.")
    return target


def list_session_exports() -> list[dict[str, Any]]:
    SESSION_EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    allowed_exts = {".davidpack", ".zip", ".mp4"}
    items: list[dict[str, Any]] = []
    for p in SESSION_EXPORTS_DIR.iterdir():
        if not p.is_file() or p.suffix.lower() not in allowed_exts:
            continue
        try:
            st = p.stat()
        except OSError:
            continue
        ext = p.suffix.lower()
        if ext == ".davidpack":
            fmt = "davidpack"
        elif ext == ".zip":
            fmt = "mp4_zip"
        elif p.stem.lower().endswith("_whatsapp") or "_whatsapp_" in p.stem.lower():
            fmt = "whatsapp_feedback"
        else:
            fmt = "merged_mp4"
        created_iso = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(timespec="seconds")
        items.append(
            {
                "filename": p.name,
                "format": fmt,
                "size_bytes": int(st.st_size),
                "size_mb": round(st.st_size / (1024 * 1024), 2),
                "created_at": created_iso,
                "download_url": f"/api/session-exports/{quote(p.name, safe='')}",
            }
        )
    items.sort(key=lambda x: x["created_at"], reverse=True)
    return items


def load_session_bundle(
    conn: Any,
    session_id: Optional[int] = None,
    share_token: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Load session row, ordered items joined with clip/video/player/play info, and video drawings."""
    if session_id is not None:
        srow = conn.execute(
            """
            SELECT s.*, t.name AS team_name, v.title AS primary_video_title, v.opponent AS primary_video_opponent
            FROM trainer_sessions s
            LEFT JOIN teams t ON t.id = s.team_id
            LEFT JOIN videos v ON v.id = s.primary_video_id
            WHERE s.id = ?
            """,
            (int(session_id),),
        ).fetchone()
    elif share_token:
        srow = conn.execute(
            """
            SELECT s.*, t.name AS team_name, v.title AS primary_video_title, v.opponent AS primary_video_opponent
            FROM trainer_sessions s
            LEFT JOIN teams t ON t.id = s.team_id
            LEFT JOIN videos v ON v.id = s.primary_video_id
            WHERE s.share_token = ?
            """,
            (str(share_token).strip(),),
        ).fetchone()
    else:
        return None
    if not srow:
        return None

    session = dict(srow)
    session["burn_drawings"] = bool(session.get("burn_drawings", 0))
    session["render_profile"] = normalize_render_profile(session.get("render_profile"))
    session["pin_required"] = bool(str(session.get("pin_code") or "").strip())

    item_rows = conn.execute(
        """
        SELECT
            i.id AS item_id,
            i.session_id,
            i.clip_id,
            i.sort_order,
            i.coach_note,
            i.default_speed,
            i.loop_enabled,
            i.show_drawings,
            i.created_at AS item_created_at,
            c.video_id,
            c.start_time,
            c.end_time,
            c.title AS clip_title,
            c.player_id,
            c.play_id,
            c.tags_json,
            c.defense_system,
            c.rating,
            c.notes AS clip_notes,
            c.shot_zone,
            c.shot_origin,
            c.shot_outcome,
            c.crop_json,
            p.name AS player_name,
            p.jersey_number,
            p.position AS player_position,
            pl.name AS play_name,
            v.title AS video_title,
            v.opponent AS video_opponent,
            v.match_date AS video_match_date,
            v.file_path AS video_file_path,
            v.duration AS video_duration,
            v.width AS video_width,
            v.height AS video_height,
            v.fps AS video_fps,
            v.has_audio AS video_has_audio,
            v.kickoff_h1 AS video_kickoff_h1,
            v.kickoff_h2 AS video_kickoff_h2
        FROM trainer_session_items i
        JOIN clips c ON c.id = i.clip_id
        JOIN videos v ON v.id = c.video_id
        LEFT JOIN players p ON p.id = c.player_id
        LEFT JOIN plays pl ON pl.id = c.play_id
        WHERE i.session_id = ?
        ORDER BY i.sort_order ASC, i.id ASC
        """,
        (int(session["id"]),),
    ).fetchall()

    video_ids = sorted({int(r["video_id"]) for r in item_rows})
    drawings_by_video: dict[int, list[dict[str, Any]]] = {}
    if video_ids:
        placeholders = ",".join("?" for _ in video_ids)
        drows = conn.execute(
            f"SELECT * FROM drawings WHERE video_id IN ({placeholders}) ORDER BY timestamp ASC, id ASC",
            video_ids,
        ).fetchall()
        for dr in drows:
            dd = dict(dr)
            dd["data"] = safe_json_loads(dd.pop("data_json", "{}"), {})
            drawings_by_video.setdefault(int(dd["video_id"]), []).append(dd)

    items: list[dict[str, Any]] = []
    ready_count = 0
    total_cache_bytes = 0
    profile = session["render_profile"]
    burn = bool(session["burn_drawings"])

    for r in item_rows:
        d = dict(r)
        video_row = {
            "id": int(d["video_id"]),
            "title": d["video_title"],
            "file_path": d["video_file_path"],
            "duration": float(d["video_duration"] or 0.0),
            "width": int(d["video_width"] or 0),
            "height": int(d["video_height"] or 0),
            "fps": float(d["video_fps"] or 25.0),
            "has_audio": bool(d["video_has_audio"]),
            "kickoff_h1": float(d["video_kickoff_h1"] or 0.0),
            "kickoff_h2": float(d["video_kickoff_h2"] or 0.0),
        }
        clip_row = {
            "id": int(d["clip_id"]),
            "video_id": int(d["video_id"]),
            "start_time": float(d["start_time"] or 0.0),
            "end_time": float(d["end_time"] or 0.0),
            "title": d["clip_title"] or "",
            "crop_json": d["crop_json"] or "",
        }
        clip_crop = _parse_clip_crop(clip_row)
        out_w, out_h = _compute_clip_output_dims(video_row, clip_crop, profile)
        vid_drawings = drawings_by_video.get(int(d["video_id"]), [])
        rel_drawings = build_clip_relative_drawings(
            clip_row,
            vid_drawings,
            src_w=video_row["width"],
            src_h=video_row["height"],
            out_w=out_w,
            out_h=out_h,
            transform_crop=True,
        )
        sig = compute_clip_signature(video_row, clip_row, rel_drawings, profile, burn)
        cache_entry = get_valid_cache_entry(conn, int(d["clip_id"]), profile, burn, expected_sig=sig)
        # Fallback: also accept valid cache matching non-sig ONLY if source file is missing (offline playback)
        src_exists, _, _ = _video_file_stat(video_row)
        if not cache_entry and not src_exists:
            cache_entry = get_valid_cache_entry(conn, int(d["clip_id"]), profile, burn, expected_sig=None)
        if cache_entry:
            ready_count += 1
            total_cache_bytes += int(cache_entry.get("size_bytes") or 0)

        items.append(
            {
                **d,
                "tags": safe_json_loads(d.pop("tags_json", "[]"), []),
                "crop": clip_crop,
                "loop_enabled": bool(d.get("loop_enabled", 0)),
                "show_drawings": bool(d.get("show_drawings", 1)),
                "default_speed": float(d.get("default_speed") or 1.0),
                "clip_duration": round(max(0.1, float(d["end_time"] or 0.0) - float(d["start_time"] or 0.0)), 3),
                "video_row": video_row,
                "clip_row": clip_row,
                "source_exists": src_exists,
                "out_width": out_w,
                "out_height": out_h,
                "signature": sig,
                "relative_drawings": rel_drawings,
                "cache_entry": cache_entry,
                "prepared": bool(cache_entry),
            }
        )

    session["item_count"] = len(items)
    session["prepared_count"] = ready_count
    session["all_prepared"] = len(items) > 0 and ready_count == len(items)
    session["cache_size_bytes"] = total_cache_bytes
    session["cache_size_mb"] = round(total_cache_bytes / (1024 * 1024), 2)
    return {"session": session, "items": items}


def build_session_manifest(
    bundle: dict[str, Any],
    include_pin: bool = False,
    for_davidpack: bool = False,
    pin_query: str = "",
) -> dict[str, Any]:
    """Build tablet-ready JSON manifest (works for live_source without export AND prepared_clip AND .davidpack)."""
    session = bundle["session"]
    items = bundle["items"]
    token = session["share_token"]
    pin_suffix = f"?pin={pin_query}" if pin_query else ""

    manifest_items: list[dict[str, Any]] = []
    for idx, it in enumerate(items, start=1):
        cache = it.get("cache_entry")
        clip_dur = float(it["clip_duration"])
        raw_start = max(0.0, float(it["start_time"] or 0.0))
        raw_end = max(raw_start + 0.1, float(it["end_time"] or raw_start + 0.1))
        is_prepared = bool(cache)

        if is_prepared:
            media_mode = "prepared_clip"
            clip_start = 0.0
            clip_end = round(float(cache.get("duration") or clip_dur), 3)
            eff_dur = clip_end
            width = int(cache.get("width") or it["out_width"])
            height = int(cache.get("height") or it["out_height"])
            size_bytes = int(cache.get("size_bytes") or 0)
        else:
            media_mode = "live_source"
            clip_start = round(raw_start, 3)
            clip_end = round(raw_end, 3)
            eff_dur = round(clip_end - clip_start, 3)
            width = int(it["video_width"] or 1280)
            height = int(it["video_height"] or 720)
            size_bytes = 0

        title_base = it.get("clip_title") or it.get("play_name") or f"Szene {idx}"
        safe_clip_name = f"{idx:02d}_{sanitize_export_name(title_base, default=f'clip_{idx}')}"
        item_id = int(it["item_id"])

        entry: dict[str, Any] = {
            "item_id": item_id,
            "clip_id": int(it["clip_id"]),
            "sort_order": int(it["sort_order"] if it["sort_order"] is not None else idx - 1),
            "title": str(it.get("clip_title") or ""),
            "display_title": str(title_base),
            "coach_note": str(it.get("coach_note") or ""),
            "clip_notes": str(it.get("clip_notes") or ""),
            "default_speed": float(it.get("default_speed") or 1.0),
            "loop_enabled": bool(it.get("loop_enabled", False)),
            "show_drawings": bool(it.get("show_drawings", True)),
            "burn_drawings": bool(session.get("burn_drawings", False)) if is_prepared else False,
            "media_mode": media_mode,
            "prepared": is_prepared,
            "source_exists": bool(it.get("source_exists", False)),
            "clip_start": clip_start,
            "clip_end": clip_end,
            "source_start": round(raw_start, 3),
            "source_end": round(raw_end, 3),
            "duration": eff_dur,
            "width": width,
            "height": height,
            "size_bytes": size_bytes,
            "player_id": it.get("player_id"),
            "player_name": str(it.get("player_name") or ""),
            "jersey_number": it.get("jersey_number"),
            "player_position": str(it.get("player_position") or ""),
            "play_id": it.get("play_id"),
            "play_name": str(it.get("play_name") or ""),
            "tags": it.get("tags") or [],
            "defense_system": str(it.get("defense_system") or ""),
            "rating": str(it.get("rating") or "neutral"),
            "shot_zone": it.get("shot_zone"),
            "shot_origin": str(it.get("shot_origin") or ""),
            "shot_outcome": str(it.get("shot_outcome") or ""),
            "video_id": int(it["video_id"]),
            "video_title": str(it.get("video_title") or ""),
            "video_opponent": str(it.get("video_opponent") or ""),
            "crop": it.get("crop"),
            "drawings": it.get("relative_drawings") or [],
            "stream_url": f"/api/sessions/by-token/{token}/clips/{item_id}/stream{pin_suffix}",
            "thumb_url": f"/api/sessions/by-token/{token}/clips/{item_id}/thumb{pin_suffix}",
        }
        if for_davidpack:
            entry["clip_file"] = f"clips/{safe_clip_name}.mp4"
            entry["thumb_file"] = f"thumbs/{safe_clip_name}.jpg"
        manifest_items.append(entry)

    out: dict[str, Any] = {
        "schema": "david-session-v1",
        "exported_at": utc_now_iso(),
        "id": int(session["id"]),
        "share_token": token,
        "title": str(session["title"]),
        "description": str(session.get("description") or ""),
        "team_id": session.get("team_id"),
        "team_name": str(session.get("team_name") or ""),
        "primary_video_id": session.get("primary_video_id"),
        "primary_video_title": str(session.get("primary_video_title") or ""),
        "render_profile": session["render_profile"],
        "burn_drawings": bool(session["burn_drawings"]),
        "pin_required": bool(session["pin_required"]),
        "prepared_status": str(session.get("prepared_status") or "idle"),
        "prepared_at": str(session.get("prepared_at") or ""),
        "total_size_bytes": int(session.get("cache_size_bytes") or session.get("total_size_bytes") or 0),
        "item_count": len(manifest_items),
        "prepared_count": int(session.get("prepared_count") or 0),
        "all_prepared": bool(session.get("all_prepared", False)),
        "pack_download_url": f"/api/sessions/by-token/{token}/pack{pin_suffix}",
        "created_at": str(session.get("created_at") or ""),
        "updated_at": str(session.get("updated_at") or ""),
        "items": manifest_items,
    }
    if include_pin:
        out["pin_code"] = str(session.get("pin_code") or "")
    return out


def _generate_clip_thumb(video_or_clip_path: Path, thumb_path: Path, seek_s: float = 0.5) -> bool:
    thumb_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{max(0.0, seek_s):.3f}",
        "-i",
        str(video_or_clip_path),
        "-frames:v",
        "1",
        "-vf",
        "scale=320:-2",
        "-q:v",
        "4",
        str(thumb_path),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30, **low_priority_popen_kwargs())
    if res.returncode == 0 and thumb_path.exists() and thumb_path.stat().st_size > 0:
        return True
    if seek_s > 0.0:
        cmd[6] = "0.000"
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30, **low_priority_popen_kwargs())
        return res.returncode == 0 and thumb_path.exists() and thumb_path.stat().st_size > 0
    return False


def _encode_prepared_clip(
    video_row: dict[str, Any],
    clip_row: dict[str, Any],
    rel_drawings: list[dict[str, Any]],
    out_mp4: Path,
    out_thumb: Path,
    profile: str = "720p",
    burn_drawings: bool = False,
    cpu_profile: str = "balanced",
) -> dict[str, Any]:
    """Encode a faststart mobile-compatible H.264/AAC MP4 clip + 320px JPEG thumbnail."""
    src_path = Path(str(video_row.get("file_path") or ""))
    if not src_path.exists() or not src_path.is_file():
        raise FileNotFoundError(f"Quellvideo nicht gefunden: {src_path}")

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    out_thumb.parent.mkdir(parents=True, exist_ok=True)
    disk_ok, _free_mb, disk_msg = ensure_disk_space(out_mp4.parent, min_free_mb=100.0)
    if not disk_ok:
        raise RuntimeError(disk_msg)

    c_start = max(0.0, float(clip_row.get("start_time") or 0.0))
    c_end = max(c_start + 0.25, float(clip_row.get("end_time") or c_start + 0.25))
    dur = max(0.25, c_end - c_start)
    clip_crop = _parse_clip_crop(clip_row)
    target_h = PROFILE_HEIGHTS.get(normalize_render_profile(profile), 720)
    out_w, out_h = _compute_clip_output_dims(video_row, clip_crop, profile)
    has_audio = bool(video_row.get("has_audio"))
    threads = safe_cpu_threads(cpu_profile)

    if clip_crop:
        vf = _build_crop_filter(clip_crop, out_w, out_h)
    else:
        src_h = int(video_row.get("height") or 0)
        if src_h > 0 and src_h <= target_h:
            vf = "scale=trunc(iw/2)*2:trunc(ih/2)*2"
        else:
            vf = f"scale=-2:{target_h}"

    tmp_mp4 = out_mp4.with_suffix(".tmp.mp4")
    tmp_mp4.unlink(missing_ok=True)

    def _run_ffmpeg(use_overlay_dir: Optional[Path]) -> None:
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-threads", str(threads)]
        cmd += ["-ss", f"{c_start:.3f}", "-t", f"{dur:.3f}", "-i", str(src_path)]

        if use_overlay_dir is not None:
            seq_pattern = str(use_overlay_dir / "ov_%04d.png")
            cmd += ["-framerate", "8", "-i", seq_pattern]
            fc = f"[0:v]{vf}[bg];[bg][1:v]overlay=0:0:eof_action=pass[v]"
            cmd += ["-filter_complex", fc, "-map", "[v]"]
            if has_audio:
                cmd += ["-map", "0:a?"]
        else:
            cmd += ["-vf", vf]

        cmd += [
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-profile:v", "main",
            "-level", "3.1",
            "-pix_fmt", "yuv420p",
            "-crf", "24",
            "-r", "25",
            "-g", "25",
            "-threads", str(threads),
        ]
        if has_audio:
            cmd += ["-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2"]
        else:
            cmd += ["-an"]

        cmd += ["-movflags", "+faststart", str(tmp_mp4)]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300, **low_priority_popen_kwargs())
        if res.returncode != 0:
            err = res.stderr.decode("utf-8", errors="replace")
            raise RuntimeError(f"FFmpeg-Clip-Vorbereitung fehlgeschlagen: {err[-400:]}")

    try:
        if burn_drawings and rel_drawings:
            with tempfile.TemporaryDirectory(prefix="david_sess_ov_") as tmp:
                ov_dir = Path(tmp)
                seq_fps = 8
                n_frames = max(2, int(math.ceil(dur * seq_fps)))
                for f_i in range(n_frames):
                    rel_t = f_i / float(seq_fps)
                    active = [
                        d
                        for d in rel_drawings
                        if float(d.get("timestamp", 0.0)) - 0.05 <= rel_t <= float(d.get("timestamp", 0.0)) + float(d.get("duration", 3.0)) + 0.05
                    ]
                    _render_overlay_png(
                        ov_dir / f"ov_{f_i:04d}.png",
                        out_w,
                        out_h,
                        clip_row,
                        video_row,
                        active,
                        rel_t,
                        include_hud=False,
                        include_drawings=bool(active),
                    )
                _run_ffmpeg(ov_dir)
        else:
            _run_ffmpeg(None)

        if not tmp_mp4.exists() or tmp_mp4.stat().st_size <= 0:
            raise RuntimeError("Vorbereiteter Clip wurde nicht erzeugt.")

        os.replace(tmp_mp4, out_mp4)
    except OSError as exc:
        tmp_mp4.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            raise RuntimeError(
                "Speicherplatz voll – Clip-Cache konnte nicht gespeichert werden. "
                "Bitte schaffe unter Einstellungen → Speicher Platz."
            ) from exc
        raise RuntimeError(f"Clip konnte nicht gespeichert werden: {exc}") from exc
    except Exception:
        tmp_mp4.unlink(missing_ok=True)
        raise
    _generate_clip_thumb(out_mp4, out_thumb, min(0.8, dur * 0.25))

    probed_dur = dur
    probed_w, probed_h = out_w, out_h
    try:
        info = probe_video(out_mp4)
        if info.get("duration", 0) > 0:
            probed_dur = float(info["duration"])
        if info.get("width", 0) > 0 and info.get("height", 0) > 0:
            probed_w = int(info["width"])
            probed_h = int(info["height"])
    except Exception:
        pass

    return {
        "file_path": str(out_mp4),
        "thumb_path": str(out_thumb) if out_thumb.exists() else "",
        "duration": round(probed_dur, 3),
        "width": probed_w,
        "height": probed_h,
        "size_bytes": int(out_mp4.stat().st_size),
    }


def _store_cache_entry(
    clip_id: int,
    profile: str,
    burn_drawings: bool,
    sig: str,
    meta: dict[str, Any],
) -> None:
    now = utc_now_iso()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO prepared_clip_cache
                (clip_id, profile, burn_drawings, source_signature, file_path, thumb_path,
                 duration, width, height, size_bytes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(clip_id, profile, burn_drawings) DO UPDATE SET
                source_signature = excluded.source_signature,
                file_path = excluded.file_path,
                thumb_path = excluded.thumb_path,
                duration = excluded.duration,
                width = excluded.width,
                height = excluded.height,
                size_bytes = excluded.size_bytes,
                created_at = excluded.created_at
            """,
            (
                int(clip_id),
                normalize_render_profile(profile),
                1 if burn_drawings else 0,
                sig,
                str(meta["file_path"]),
                str(meta.get("thumb_path") or ""),
                float(meta.get("duration") or 0.0),
                int(meta.get("width") or 0),
                int(meta.get("height") or 0),
                int(meta.get("size_bytes") or 0),
                now,
            ),
        )


def _prepare_items_inline(
    job_id: Optional[str],
    session_id: int,
    force: bool = False,
    burn_override: Optional[bool] = None,
    cpu_profile: str = "balanced",
    progress_start: float = 5.0,
    progress_span: float = 85.0,
) -> dict[str, Any]:
    """Encode missing/stale clips for a session and update trainer_sessions status."""
    SESSION_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    with get_db() as conn:
        bundle = load_session_bundle(conn, session_id=session_id)
    if not bundle:
        raise LookupError("Session nicht gefunden.")

    session = bundle["session"]
    items = bundle["items"]
    profile = normalize_render_profile(session.get("render_profile"))
    burn = bool(session.get("burn_drawings")) if burn_override is None else bool(burn_override)
    update_session_status = (burn_override is None) or (bool(burn_override) == bool(session.get("burn_drawings")))
    total = len(items)

    if update_session_status:
        with get_db() as conn:
            conn.execute(
                "UPDATE trainer_sessions SET prepared_status = 'preparing', updated_at = ? WHERE id = ?",
                (utc_now_iso(), session_id),
            )

    encoded_count = 0
    reused_count = 0
    total_size = 0

    for idx, it in enumerate(items, start=1):
        if job_id and is_job_cancelled(job_id):
            if update_session_status:
                with get_db() as conn:
                    conn.execute(
                        "UPDATE trainer_sessions SET prepared_status = 'idle', updated_at = ? WHERE id = ?",
                        (utc_now_iso(), session_id),
                    )
            return {"cancelled": True, "encoded": encoded_count, "reused": reused_count, "total_size_bytes": total_size}

        clip_id = int(it["clip_id"])
        sig = compute_clip_signature(it["video_row"], it["clip_row"], it["relative_drawings"], profile, burn)
        if not force:
            with get_db() as conn:
                existing = get_valid_cache_entry(conn, clip_id, profile, burn, expected_sig=sig)
            if existing:
                reused_count += 1
                total_size += int(existing.get("size_bytes") or 0)
                if job_id:
                    update_job(
                        job_id,
                        progress=progress_start + (idx / max(1, total)) * progress_span,
                        message=f"Clip {idx}/{total} bereits vorbereitet (Cache).",
                    )
                continue

        if job_id:
            label = it.get("clip_title") or it.get("play_name") or f"Szene {idx}"
            update_job(
                job_id,
                progress=progress_start + ((idx - 1) / max(1, total)) * progress_span,
                message=f"Bereite Clip {idx}/{total} vor ({profile}): {label}...",
            )

        burn_tag = "burn" if burn else "clean"
        out_mp4 = SESSION_CACHE_DIR / f"clip_{clip_id}_{profile}_{burn_tag}.mp4"
        out_thumb = SESSION_CACHE_DIR / f"clip_{clip_id}_{profile}_{burn_tag}.jpg"

        meta = _encode_prepared_clip(
            video_row=it["video_row"],
            clip_row=it["clip_row"],
            rel_drawings=it["relative_drawings"],
            out_mp4=out_mp4,
            out_thumb=out_thumb,
            profile=profile,
            burn_drawings=burn,
            cpu_profile=cpu_profile,
        )
        _store_cache_entry(clip_id, profile, burn, sig, meta)
        encoded_count += 1
        total_size += int(meta["size_bytes"])
        if cpu_profile == "eco":
            time.sleep(0.02)

    now = utc_now_iso()
    if update_session_status:
        with get_db() as conn:
            conn.execute(
                """
                UPDATE trainer_sessions
                SET prepared_status = 'ready', prepared_at = ?, total_size_bytes = ?, updated_at = ?
                WHERE id = ?
                """,
                (now, total_size, now, session_id),
            )
    return {
        "cancelled": False,
        "encoded": encoded_count,
        "reused": reused_count,
        "total_clips": total,
        "total_size_bytes": total_size,
        "profile": profile,
        "burn_drawings": burn,
    }


def start_session_prepare_job(
    session_id: int,
    force: bool = False,
    cpu_profile: str = "balanced",
) -> dict[str, Any]:
    """Start background FFmpeg faststart clip-cache preparation for a trainer session."""
    norm_cpu = normalize_cpu_profile(cpu_profile)
    with get_db() as conn:
        bundle = load_session_bundle(conn, session_id=session_id)
    if not bundle:
        raise LookupError("Session nicht gefunden.")
    session = bundle["session"]
    if not bundle["items"]:
        raise ValueError("Die Session enthält noch keine Clips.")

    video_id = int(session.get("primary_video_id") or bundle["items"][0]["video_id"] or 0)
    job_id = create_job(
        job_type="session_prepare",
        video_id=video_id,
        label=f"Kabinen-Clips vorbereiten: {session['title']}",
        cpu_profile=norm_cpu,
        video_title=str(session["title"]),
        initial_status="queued",
        initial_message="Wartet auf freien Render-Slot...",
        target_key=f"session:{session_id}",
    )

    def _worker() -> None:
        if not acquire_heavy_job_slot(job_id):
            return
        try:
            res = _prepare_items_inline(
                job_id=job_id,
                session_id=session_id,
                force=force,
                burn_override=None,
                cpu_profile=norm_cpu,
                progress_start=3.0,
                progress_span=94.0,
            )
            if res.get("cancelled"):
                update_job(job_id, status="cancelled", message="Vorbereitung abgebrochen.")
                return
            mb = round(int(res["total_size_bytes"]) / (1024 * 1024), 2)
            update_job(
                job_id,
                status="completed",
                progress=100.0,
                message=f"Fertig! {res['total_clips']} Clips bereit ({mb} MB, {res['encoded']} neu, {res['reused']} aus Cache).",
                result={
                    "session_id": session_id,
                    **res,
                    "total_size_mb": mb,
                },
            )
        except Exception as exc:
            with get_db() as conn:
                conn.execute(
                    "UPDATE trainer_sessions SET prepared_status = 'error', updated_at = ? WHERE id = ?",
                    (utc_now_iso(), session_id),
                )
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
        finally:
            release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True).start()
    return {"job_id": job_id, "session_id": session_id}


def build_davidpack_sync(
    session_id: int,
    out_path: Path,
    session_manifest: Optional[dict[str, Any]] = None,
    cpu_profile: str = "balanced",
) -> Path:
    """Ensure clips are prepared, then write an uncompressed ZIP_STORED .davidpack archive."""
    norm_cpu = normalize_cpu_profile(cpu_profile)
    with get_db() as conn:
        bundle = load_session_bundle(conn, session_id=session_id)
    if not bundle:
        raise LookupError("Session nicht gefunden.")
    if not bundle["items"]:
        raise ValueError("Die Session enthält noch keine Clips.")

    if not bundle["session"].get("all_prepared"):
        _prepare_items_inline(
            job_id=None,
            session_id=session_id,
            force=False,
            burn_override=None,
            cpu_profile=norm_cpu,
        )
        with get_db() as conn:
            bundle = load_session_bundle(conn, session_id=session_id)

    manifest = session_manifest or build_session_manifest(bundle, include_pin=False, for_davidpack=True)
    # Ensure clip_file / thumb_file keys exist even if caller passed a generic manifest
    for idx, m_item in enumerate(manifest.get("items", []), start=1):
        title_base = m_item.get("display_title") or m_item.get("title") or f"Szene {idx}"
        safe_clip = f"{idx:02d}_{sanitize_export_name(title_base, default=f'clip_{idx}')}"
        m_item.setdefault("clip_file", f"clips/{safe_clip}.mp4")
        m_item.setdefault("thumb_file", f"thumbs/{safe_clip}.jpg")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    disk_ok, _free_mb, disk_msg = ensure_disk_space(out_path.parent, min_free_mb=100.0)
    if not disk_ok:
        raise RuntimeError(disk_msg)
    tmp_zip = out_path.with_name(f"{out_path.name}.tmp.{os.getpid()}")
    tmp_zip.unlink(missing_ok=True)

    try:
        with zipfile.ZipFile(str(tmp_zip), mode="w", compression=zipfile.ZIP_STORED) as zf:
            zf.writestr("session.json", json.dumps(manifest, indent=2, ensure_ascii=False))
            for it, m_item in zip(bundle["items"], manifest.get("items", [])):
                cache = it.get("cache_entry")
                if not cache:
                    continue
                clip_fp = Path(str(cache.get("file_path") or ""))
                if clip_fp.exists() and clip_fp.is_file():
                    zf.write(str(clip_fp), arcname=m_item["clip_file"])
                thumb_fp = Path(str(cache.get("thumb_path") or ""))
                if thumb_fp.exists() and thumb_fp.is_file():
                    zf.write(str(thumb_fp), arcname=m_item["thumb_file"])
        os.replace(tmp_zip, out_path)
    except OSError as exc:
        tmp_zip.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            raise RuntimeError(
                "Speicherplatz voll – .davidpack konnte nicht erstellt werden. "
                "Bitte schaffe unter Einstellungen → Speicher Platz."
            ) from exc
        raise RuntimeError(f"Paket konnte nicht gespeichert werden: {exc}") from exc
    except Exception:
        tmp_zip.unlink(missing_ok=True)
        raise
    return out_path


def _concat_session_mp4s(clip_paths: list[Path], out_mp4: Path, cpu_profile: str = "balanced") -> None:
    if not clip_paths:
        raise ValueError("Keine Clips zum Zusammenfügen vorhanden.")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    disk_ok, _free_mb, disk_msg = ensure_disk_space(out_mp4.parent, min_free_mb=100.0)
    if not disk_ok:
        raise RuntimeError(disk_msg)
    tmp_out = out_mp4.with_name(f"{out_mp4.stem}.tmp.{os.getpid()}.mp4")
    tmp_out.unlink(missing_ok=True)
    try:
        if len(clip_paths) == 1:
            shutil.copy2(str(clip_paths[0]), str(tmp_out))
            os.replace(tmp_out, out_mp4)
            return
        threads = safe_cpu_threads(cpu_profile)
        with tempfile.TemporaryDirectory(prefix="david_sess_concat_") as tmp:
            list_file = Path(tmp) / "concat.txt"
            lines = []
            for p in clip_paths:
                safe_p = str(p.resolve()).replace("\\", "/").replace("'", "'\\''")
                lines.append(f"file '{safe_p}'")
            list_file.write_text("\n".join(lines), encoding="utf-8")

            cmd = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-threads", str(threads),
                "-f", "concat", "-safe", "0", "-i", str(list_file),
                "-c", "copy", "-movflags", "+faststart",
                str(tmp_out),
            ]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300, **low_priority_popen_kwargs())
            if res.returncode != 0:
                err = res.stderr.decode("utf-8", errors="replace")
                raise RuntimeError(f"FFmpeg-Concat fehlgeschlagen: {err[-400:]}")
        os.replace(tmp_out, out_mp4)
    except OSError as exc:
        tmp_out.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            raise RuntimeError("Speicherplatz voll – MP4 konnte nicht zusammengefügt werden.") from exc
        raise RuntimeError(f"MP4 konnte nicht gespeichert werden: {exc}") from exc
    except Exception:
        tmp_out.unlink(missing_ok=True)
        raise


def _wrap_text_to_width(draw: Any, text: str, font: Any, max_width: int, max_lines: int = 8) -> list[str]:
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return []
    words = clean.split(" ")
    lines: list[str] = []
    cur = ""
    for word in words:
        cand = f"{cur} {word}".strip() if cur else word
        try:
            w = float(draw.textlength(cand, font=font))
        except Exception:
            bbox = draw.textbbox((0, 0), cand, font=font)
            w = float(bbox[2] - bbox[0])
        if w <= max_width or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = word
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    elif cur and lines:
        lines[-1] = lines[-1].rstrip(" .") + "…"
    return lines


def _render_coaching_title_card_png(
    title: str,
    note: str,
    index_label: str,
    size: tuple[int, int] = (1280, 720),
) -> bytes:
    """Render a crisp dark-navy coaching title card PNG with amber accent bar & wrapped note."""
    from PIL import Image, ImageDraw

    w, h = max(320, int(size[0])), max(180, int(size[1]))
    scale = min(w / 1280.0, h / 720.0)
    bg_color = (11, 18, 32)       # #0b1220 dark navy
    panel_color = (17, 27, 46)    # subtle elevated card
    amber = (245, 158, 11)        # #f59e0b amber accent
    text_white = (248, 250, 252)
    text_muted = (203, 213, 225)
    badge_text = (11, 18, 32)

    img = Image.new("RGB", (w, h), bg_color)
    draw = ImageDraw.Draw(img)

    pad_x = max(28, int(84 * scale))
    pad_y = max(24, int(68 * scale))
    card_radius = max(8, int(22 * scale))
    bar_w = max(6, int(12 * scale))

    # Subtle inner coaching card panel
    draw.rounded_rectangle(
        [pad_x, pad_y, w - pad_x, h - pad_y],
        radius=card_radius,
        fill=panel_color,
        outline=(30, 41, 59),
        width=max(1, int(2 * scale)),
    )
    # Left amber accent bar
    draw.rounded_rectangle(
        [pad_x, pad_y, pad_x + bar_w, h - pad_y],
        radius=max(3, bar_w // 2),
        fill=amber,
    )

    inner_x = pad_x + bar_w + max(22, int(48 * scale))
    inner_right = w - pad_x - max(22, int(48 * scale))
    max_text_w = max(120, inner_right - inner_x)
    y = pad_y + max(20, int(48 * scale))

    badge_font = _load_bold_font(max(14, int(24 * scale)))
    title_font = _load_bold_font(max(20, int(44 * scale)))
    note_font = _load_font(max(16, int(34 * scale)))
    footer_font = _load_font(max(11, int(18 * scale)))

    # Scene badge
    badge_str = str(index_label or "Szene").strip()
    if badge_str:
        tb = draw.textbbox((0, 0), badge_str, font=badge_font)
        bw = (tb[2] - tb[0]) + max(16, int(34 * scale))
        bh = (tb[3] - tb[1]) + max(10, int(20 * scale))
        draw.rounded_rectangle([inner_x, y, inner_x + bw, y + bh], radius=max(6, bh // 3), fill=amber)
        draw.text(
            (inner_x + max(8, int(17 * scale)), y + max(4, int(8 * scale)) - tb[1]),
            badge_str,
            font=badge_font,
            fill=badge_text,
        )
        y += bh + max(16, int(34 * scale))

    # Title
    clean_title = str(title or "").strip()
    if clean_title:
        title_lines = _wrap_text_to_width(draw, clean_title, title_font, max_text_w, max_lines=2)
        for line in title_lines:
            draw.text((inner_x, y), line, font=title_font, fill=text_white)
            y += max(26, int(56 * scale))
        y += max(8, int(18 * scale))

    # Thin amber divider under title
    div_w = min(max_text_w, max(60, int(140 * scale)))
    draw.rectangle([inner_x, y, inner_x + div_w, y + max(2, int(4 * scale))], fill=amber)
    y += max(16, int(32 * scale))

    # Coaching note
    clean_note = str(note or "").strip()
    if clean_note:
        avail_h = max(40, (h - pad_y - max(36, int(68 * scale))) - y)
        line_h = max(22, int(46 * scale))
        max_lines = max(2, min(8, avail_h // line_h))
        note_lines = _wrap_text_to_width(draw, clean_note, note_font, max_text_w, max_lines=max_lines)
        for line in note_lines:
            draw.text((inner_x, y), line, font=note_font, fill=text_muted)
            y += line_h

    # Subtle bottom branding
    draw.text(
        (inner_x, h - pad_y - max(22, int(40 * scale))),
        "DAVID · Video-Feedback",
        font=footer_font,
        fill=(100, 116, 139),
    )

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _render_whatsapp_title_segment(
    png_bytes: bytes,
    out_mp4: Path,
    size: tuple[int, int],
    duration_s: float = 2.0,
    threads: int = 2,
) -> float:
    tmp_png = out_mp4.with_suffix(".png")
    tmp_png.write_bytes(png_bytes)
    try:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-threads", str(threads),
            "-loop", "1", "-t", f"{duration_s:.2f}", "-i", str(tmp_png),
            "-f", "lavfi", "-t", f"{duration_s:.2f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-vf", f"scale={size[0]}:{size[1]},format=yuv420p",
            "-r", "25", "-g", "25",
            "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-level", "3.1",
            "-pix_fmt", "yuv420p", "-crf", "24",
            "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
            "-shortest", "-movflags", "+faststart",
            str(out_mp4),
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60, **low_priority_popen_kwargs())
        if res.returncode != 0 or not out_mp4.exists() or out_mp4.stat().st_size <= 0:
            err = res.stderr.decode("utf-8", errors="replace")
            raise RuntimeError(f"Titelkarten-Encoding fehlgeschlagen: {err[-300:]}")
    finally:
        tmp_png.unlink(missing_ok=True)
    return duration_s


def _render_whatsapp_clip_segment(
    src_mp4: Path,
    out_mp4: Path,
    size: tuple[int, int],
    speed: float = 1.0,
    has_audio: bool = False,
    threads: int = 2,
) -> float:
    """Normalize a prepared clip to uniform H.264/AAC (25fps, yuv420p, 44.1kHz stereo) with optional 0.5x slow-mo."""
    is_slow = abs(float(speed or 1.0) - 0.5) < 0.08
    w, h = int(size[0]), int(size[1])
    vf_parts = [
        f"scale={w}:{h}:force_original_aspect_ratio=decrease",
        f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=#0b1220",
        "setsar=1",
    ]
    if is_slow:
        vf_parts.append("setpts=2.0*PTS")
    vf_parts.append("format=yuv420p")
    vf = ",".join(vf_parts)

    src_dur = 0.0
    try:
        info = probe_video(src_mp4)
        src_dur = max(0.1, float(info.get("duration") or 0.0))
        if "has_audio" in info:
            has_audio = bool(info["has_audio"])
    except Exception:
        pass
    eff_dur = (src_dur * 2.0) if (is_slow and src_dur > 0) else src_dur

    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-threads", str(threads), "-i", str(src_mp4)]
    if has_audio:
        cmd += ["-map", "0:v:0", "-map", "0:a:0", "-vf", vf]
        if is_slow:
            cmd += ["-af", "atempo=0.5"]
    else:
        cmd += ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]
        cmd += ["-map", "0:v:0", "-map", "1:a:0", "-vf", vf, "-shortest"]

    cmd += [
        "-r", "25", "-g", "25",
        "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-level", "3.1",
        "-pix_fmt", "yuv420p", "-crf", "23",
        "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=240, **low_priority_popen_kwargs())
    if res.returncode != 0 or not out_mp4.exists() or out_mp4.stat().st_size <= 0:
        err = res.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"WhatsApp-Clip-Aufbereitung fehlgeschlagen: {err[-300:]}")

    try:
        out_info = probe_video(out_mp4)
        if float(out_info.get("duration") or 0.0) > 0:
            eff_dur = float(out_info["duration"])
    except Exception:
        pass
    return max(0.25, eff_dur)


def _export_whatsapp_feedback_mp4(
    clip_files: list[tuple[dict[str, Any], dict[str, Any], Path, Optional[Path], str]],
    out_mp4: Path,
    profile: str = "720p",
    cpu_profile: str = "balanced",
    job_id: Optional[str] = None,
) -> float:
    """Build a WhatsApp-friendly <=11.5 MB MP4 with coaching title cards & optional 0.5x slow-mo."""
    if not clip_files:
        raise ValueError("Keine Clips für WhatsApp-Feedback vorhanden.")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    disk_ok, _free_mb, disk_msg = ensure_disk_space(out_mp4.parent, min_free_mb=120.0)
    if not disk_ok:
        raise RuntimeError(disk_msg)

    size = (960, 540) if normalize_render_profile(profile) == "540p" else (1280, 720)
    threads = safe_cpu_threads(cpu_profile)
    tmp_out = out_mp4.with_name(f"{out_mp4.stem}.tmp.{os.getpid()}.mp4")
    tmp_out.unlink(missing_ok=True)

    total_items = len(clip_files)
    try:
        with tempfile.TemporaryDirectory(prefix="david_wa_") as tmp:
            tmp_dir = Path(tmp)
            segments: list[Path] = []
            total_dur = 0.0

            for idx, (it, ce, fp, _tp, _safe_name) in enumerate(clip_files, start=1):
                if job_id and is_job_cancelled(job_id):
                    raise RuntimeError("Export abgebrochen.")
                title = str(it.get("clip_title") or it.get("play_name") or "").strip()
                coach_note = str(it.get("coach_note") or it.get("clip_notes") or "").strip()
                if coach_note or title:
                    card_png = _render_coaching_title_card_png(
                        title=title or f"Szene {idx}",
                        note=coach_note,
                        index_label=f"Szene {idx} / {total_items}",
                        size=size,
                    )
                    card_mp4 = tmp_dir / f"seg_{idx:03d}_card.mp4"
                    total_dur += _render_whatsapp_title_segment(card_png, card_mp4, size=size, duration_s=2.0, threads=threads)
                    segments.append(card_mp4)

                speed = float(it.get("default_speed") or 1.0)
                has_audio = bool((it.get("video_row") or {}).get("has_audio", False))
                clip_mp4 = tmp_dir / f"seg_{idx:03d}_clip.mp4"
                total_dur += _render_whatsapp_clip_segment(
                    src_mp4=fp,
                    out_mp4=clip_mp4,
                    size=size,
                    speed=speed,
                    has_audio=has_audio,
                    threads=threads,
                )
                segments.append(clip_mp4)
                if job_id:
                    update_job(
                        job_id,
                        progress=78.0 + (idx / max(1, total_items)) * 11.0,
                        message=f"WhatsApp-Feedback: Szene {idx}/{total_items} aufbereitet...",
                    )

            list_file = tmp_dir / "concat.txt"
            list_lines = [
                "file '" + str(seg.resolve()).replace("\\", "/").replace("'", "'\\''") + "'"
                for seg in segments
            ]
            list_file.write_text("\n".join(list_lines), encoding="utf-8")

            # Auto-calculate target video bitrate aiming for <= 11.5 MB total (audio = 96 kbps)
            target_kbps = max(450, min(1400, int((11.2 * 8192) / max(5.0, total_dur) - 96)))
            maxrate_kbps = int(round(target_kbps * 1.25))
            bufsize_kbps = int(round(target_kbps * 2.0))

            if job_id:
                update_job(job_id, progress=90.0, message=f"Komprimiere WhatsApp-Video ({target_kbps} kbps)...")

            cmd = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-threads", str(threads),
                "-f", "concat", "-safe", "0", "-i", str(list_file),
                "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-level", "3.1",
                "-pix_fmt", "yuv420p",
                "-b:v", f"{target_kbps}k",
                "-maxrate", f"{maxrate_kbps}k",
                "-bufsize", f"{bufsize_kbps}k",
                "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
                "-movflags", "+faststart",
                str(tmp_out),
            ]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=360, **low_priority_popen_kwargs())
            if res.returncode != 0 or not tmp_out.exists() or tmp_out.stat().st_size <= 0:
                err = res.stderr.decode("utf-8", errors="replace")
                raise RuntimeError(f"FFmpeg WhatsApp-Export fehlgeschlagen: {err[-400:]}")

        os.replace(tmp_out, out_mp4)
        return total_dur
    except OSError as exc:
        tmp_out.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            raise RuntimeError("Speicherplatz voll – WhatsApp-Video konnte nicht gespeichert werden.") from exc
        raise RuntimeError(f"WhatsApp-Video konnte nicht gespeichert werden: {exc}") from exc
    except Exception:
        tmp_out.unlink(missing_ok=True)
        raise


def start_session_export_job(
    session_id: int,
    format: str = "davidpack",
    export_name: str = "",
    burn_drawings: Optional[bool] = None,
    copy_to_archive: bool = False,
    cpu_profile: str = "balanced",
) -> str:
    """Export a trainer session as .davidpack, numbered MP4 .zip, merged .mp4, or WhatsApp feedback .mp4."""
    fmt = str(format or "davidpack").strip().lower()
    if fmt not in VALID_EXPORT_FORMATS:
        raise ValueError(f"Ungültiges Export-Format: {fmt} (erlaubt: davidpack, mp4_zip, merged_mp4, whatsapp_feedback).")
    norm_cpu = normalize_cpu_profile(cpu_profile)

    with get_db() as conn:
        bundle = load_session_bundle(conn, session_id=session_id)
    if not bundle:
        raise LookupError("Session nicht gefunden.")
    session = bundle["session"]
    if not bundle["items"]:
        raise ValueError("Die Session enthält noch keine Clips.")

    if fmt == "whatsapp_feedback":
        use_burn = True
    else:
        use_burn = bool(session.get("burn_drawings")) if burn_drawings is None else bool(burn_drawings)
    desired_name = sanitize_export_name(export_name or session["title"], default="Kabinen_Session")
    if fmt == "whatsapp_feedback" and not desired_name.lower().endswith("_whatsapp"):
        desired_name = f"{desired_name}_WhatsApp"
    ext = ".davidpack" if fmt == "davidpack" else (".zip" if fmt == "mp4_zip" else ".mp4")
    video_id = int(session.get("primary_video_id") or bundle["items"][0]["video_id"] or 0)

    job_id = create_job(
        job_type="session_export",
        video_id=video_id,
        label=f"Session-Export ({fmt}): {desired_name}",
        cpu_profile=norm_cpu,
        video_title=str(session["title"]),
        initial_status="queued",
        initial_message="Wartet auf freien Render-Slot...",
        target_key=f"session:{session_id}",
    )

    def _worker() -> None:
        if not acquire_heavy_job_slot(job_id):
            return
        try:
            prep_res = _prepare_items_inline(
                job_id=job_id,
                session_id=session_id,
                force=False,
                burn_override=use_burn,
                cpu_profile=norm_cpu,
                progress_start=3.0,
                progress_span=72.0,
            )
            if prep_res.get("cancelled"):
                update_job(job_id, status="cancelled", message="Export abgebrochen.")
                return

            with get_db() as conn:
                fresh = load_session_bundle(conn, session_id=session_id)
            if not fresh:
                raise LookupError("Session wurde während des Exports gelöscht.")

            # Resolve cache entries matching the requested burn_drawings flag
            profile = normalize_render_profile(fresh["session"].get("render_profile"))
            clip_files: list[tuple[dict[str, Any], dict[str, Any], Path, Optional[Path], str]] = []
            with get_db() as conn:
                for idx, it in enumerate(fresh["items"], start=1):
                    sig = compute_clip_signature(it["video_row"], it["clip_row"], it["relative_drawings"], profile, use_burn)
                    ce = get_valid_cache_entry(conn, int(it["clip_id"]), profile, use_burn, expected_sig=sig)
                    if not ce:
                        ce = get_valid_cache_entry(conn, int(it["clip_id"]), profile, use_burn, expected_sig=None)
                    if not ce:
                        raise RuntimeError(f"Vorbereiteter Clip #{it['clip_id']} fehlt.")
                    fp = Path(str(ce["file_path"]))
                    tp = Path(str(ce["thumb_path"])) if ce.get("thumb_path") else None
                    title_base = it.get("clip_title") or it.get("play_name") or f"Szene {idx}"
                    safe_name = f"{idx:02d}_{sanitize_export_name(title_base, default=f'clip_{idx}')}"
                    clip_files.append((it, ce, fp, tp if (tp and tp.exists()) else None, safe_name))

            out_path = unique_export_path(desired_name, ext)
            disk_ok, _free_mb, disk_msg = ensure_disk_space(out_path.parent, min_free_mb=100.0)
            if not disk_ok:
                raise RuntimeError(disk_msg)
            update_job(job_id, progress=80.0, message=f"Erstelle {out_path.name}...")

            if fmt == "davidpack":
                manifest = build_session_manifest(fresh, include_pin=False, for_davidpack=True)
                manifest["burn_drawings"] = use_burn
                manifest["prepared_status"] = "ready"
                manifest["all_prepared"] = True
                manifest["prepared_count"] = len(clip_files)
                total_pack_clip_bytes = 0
                for m_item, (it, ce, fp, _, safe_name) in zip(manifest["items"], clip_files):
                    eff_dur = round(float(ce.get("duration") or it["clip_duration"]), 3)
                    sz = int(ce.get("size_bytes") or (fp.stat().st_size if fp.exists() else 0))
                    total_pack_clip_bytes += sz
                    m_item["media_mode"] = "prepared_clip"
                    m_item["prepared"] = True
                    m_item["burn_drawings"] = use_burn
                    m_item["clip_start"] = 0.0
                    m_item["clip_end"] = eff_dur
                    m_item["duration"] = eff_dur
                    m_item["width"] = int(ce.get("width") or it["out_width"])
                    m_item["height"] = int(ce.get("height") or it["out_height"])
                    m_item["size_bytes"] = sz
                    m_item["clip_file"] = f"clips/{safe_name}.mp4"
                    m_item["thumb_file"] = f"thumbs/{safe_name}.jpg"
                manifest["total_size_bytes"] = total_pack_clip_bytes
                tmp_zip = out_path.with_name(f"{out_path.name}.tmp.{os.getpid()}")
                tmp_zip.unlink(missing_ok=True)
                try:
                    with zipfile.ZipFile(str(tmp_zip), mode="w", compression=zipfile.ZIP_STORED) as zf:
                        zf.writestr("session.json", json.dumps(manifest, indent=2, ensure_ascii=False))
                        for _, _, fp, tp, safe_name in clip_files:
                            zf.write(str(fp), arcname=f"clips/{safe_name}.mp4")
                            if tp and tp.exists():
                                zf.write(str(tp), arcname=f"thumbs/{safe_name}.jpg")
                    os.replace(tmp_zip, out_path)
                except Exception:
                    tmp_zip.unlink(missing_ok=True)
                    raise
            elif fmt == "mp4_zip":
                tmp_zip = out_path.with_name(f"{out_path.name}.tmp.{os.getpid()}")
                tmp_zip.unlink(missing_ok=True)
                try:
                    with zipfile.ZipFile(str(tmp_zip), mode="w", compression=zipfile.ZIP_STORED) as zf:
                        for _, _, fp, _, safe_name in clip_files:
                            zf.write(str(fp), arcname=f"{safe_name}.mp4")
                    os.replace(tmp_zip, out_path)
                except Exception:
                    tmp_zip.unlink(missing_ok=True)
                    raise
            elif fmt == "whatsapp_feedback":
                _export_whatsapp_feedback_mp4(
                    clip_files=clip_files,
                    out_mp4=out_path,
                    profile=profile,
                    cpu_profile=norm_cpu,
                    job_id=job_id,
                )
            else:
                _concat_session_mp4s([fp for _, _, fp, _, _ in clip_files], out_path, cpu_profile=norm_cpu)

            archive_info: Optional[dict[str, Any]] = None
            archive_error = ""
            if copy_to_archive:
                update_job(job_id, progress=93.0, message="Kopiere Export in Archiv-Ordner...")
                try:
                    archive_info = copy_export_to_archive(out_path)
                except Exception as exc:
                    archive_error = str(exc)

            size_bytes = int(out_path.stat().st_size)
            size_mb = round(size_bytes / (1024 * 1024), 2)
            msg = f"Export fertig: {out_path.name} ({size_mb} MB)"
            if archive_info:
                msg += " + ins Archiv kopiert"
            elif archive_error:
                msg += f" (Archiv-Hinweis: {archive_error})"

            update_job(
                job_id,
                status="completed",
                progress=100.0,
                message=msg,
                result={
                    "session_id": session_id,
                    "format": fmt,
                    "filename": out_path.name,
                    "download_url": f"/api/session-exports/{quote(out_path.name, safe='')}",
                    "size_bytes": size_bytes,
                    "size_mb": size_mb,
                    "archive": archive_info,
                    "archive_path": archive_info["archive_path"] if archive_info else "",
                    "archive_error": archive_error,
                },
            )
        except Exception as exc:
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
        finally:
            release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True).start()
    return job_id
