"""FastAPI REST API routes for DAVID 1.0."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import tempfile
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Body, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.background import BackgroundTask

from .analyzer import (
    cancel_job,
    find_active_job,
    generate_prep_preview,
    get_ai_capabilities,
    get_job,
    list_jobs,
    start_analysis_job,
    start_stage_b_install_job,
)
from . import projects as _proj
from .international_clubs import (
    COUNTRY_META,
    COUNTRY_META_MAP,
    MIME_BY_EXT,
    delete_custom_club_logo,
    fetch_club_logo_locally,
    generate_club_crest_svg,
    get_club_logos_dir,
    import_logos_from_folder,
    save_custom_club_logo,
)
from .video_fingerprint import (
    ANALYSIS_ENGINE_CHANGELOG,
    ANALYSIS_ENGINE_VERSION,
    compute_file_fingerprint,
    evaluate_reanalysis_guard,
    find_duplicate_video,
)
from .auto_events import (
    auto_detect_scoreboard_roi,
    create_clips_from_auto_events,
    detect_tactical_events,
    normalize_roi,
    start_auto_goals_job,
    start_similar_plays_job,
)
from .prep_queue import (
    extract_clips_from_index,
    prep_queue_manager,
    record_playback_heartbeat,
)
from .db import (
    BACKUPS_DIR,
    DATA_DIR,
    DB_PATH,
    EXPORTS_DIR,
    SESSION_CACHE_DIR,
    SESSION_EXPORTS_DIR,
    THUMBNAILS_DIR,
    TRAINING_SAMPLES_DIR,
    UPLOADS_DIR,
    get_db,
    safe_json_dumps,
    safe_json_loads,
    utc_now_iso,
)
from .settings_store import get_settings, get_settings_bundle, update_settings
from .i18n import load_bundle, resolve_request_lang, t as i18n_t
from .system_check import (
    append_client_log,
    build_diagnostics_zip,
    create_db_backup,
    ensure_disk_space,
    get_storage_summary,
    list_backups,
    purge_cache,
    read_log_tail,
    restore_db_backup,
    run_auto_repair,
    run_hardware_check,
    run_system_doctor,
    sanitize_safe_name,
)
from .team_pack import (
    MAX_TEAM_PACK_BYTES,
    export_team_starter_pack,
    import_team_starter_pack,
    parse_and_preview_team_pack,
)
from .exporter import start_export_job
from .learning import (
    FUZZY_DIGIT_TABLE,
    get_learning_summary,
    get_ranked_suggestions,
    normalize_ocr_text,
    record_ocr_correction,
    record_timing_feedback,
    record_usage,
    reset_learning,
)
from .play_patterns import (
    clear_clip_play_signatures,
    get_play_pattern_stats,
    learn_play_from_clip,
    learn_play_from_clip_async,
    normalize_side,
    record_play_feedback,
    suggest_plays_for_window,
)
from .debug_report import build_ai_debug_report, build_ai_debug_zip
from .mobile_features import (
    DiskSpaceError,
    create_mobile_upload_session,
    delete_live_tags_inbox,
    get_live_tags_inbox_item,
    get_mobile_upload_session,
    import_live_tags_into_video,
    list_live_tags_inbox,
    mark_mobile_upload_complete,
    mark_mobile_upload_error,
    save_live_tags_to_inbox,
    save_mobile_uploaded_video_async,
)
from .qr_svg import generate_qr_svg, get_lan_network_info
from .season_stats import build_season_csv, compute_season_stats
from .session_prep import (
    build_davidpack_sync,
    build_session_manifest,
    copy_export_to_archive,
    generate_share_token,
    get_archive_dir_from_prefs,
    list_session_exports,
    load_session_bundle,
    normalize_render_profile,
    resolve_session_export_path,
    sanitize_export_name,
    start_session_export_job,
    start_session_prepare_job,
    unique_export_path,
)
from .storage import (
    copy_archived_video_locally,
    move_video_to_archive,
    reconnect_archive_folder,
    release_local_video_keep_stats,
    start_compress_video_job,
)
from .video_quality import (
    analyze_and_store_video_quality,
    analyze_video_quality_async,
    normalize_calibration,
    normalize_camera_angle,
)
from .video_utils import (
    generate_player_preview_gif,
    generate_thumbnail,
    open_native_file_dialog,
    open_native_files_dialog,
    open_native_folder_dialog,
    probe_video,
    stream_video_range,
)

router = APIRouter(prefix="/api")


def _normalize_crop(raw: Any) -> Optional[dict[str, float]]:
    if raw in (None, "", {}):
        return None
    if isinstance(raw, str):
        raw = safe_json_loads(raw, None)
    if not isinstance(raw, dict):
        return None
    try:
        x = max(0.0, min(0.92, float(raw.get("x", 0.0))))
        y = max(0.0, min(0.92, float(raw.get("y", 0.0))))
        w = max(0.08, min(1.0 - x, float(raw.get("w", 1.0))))
        h = max(0.08, min(1.0 - y, float(raw.get("h", 1.0))))
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Ungültiger Crop-Ausschnitt.")
    if w >= 0.99 and h >= 0.99 and x <= 0.005 and y <= 0.005:
        return None
    return {"x": round(x, 5), "y": round(y, 5), "w": round(w, 5), "h": round(h, 5)}


def _hydrate_clip(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["tags"] = safe_json_loads(d.pop("tags_json", "[]"), [])
    d["confirmed"] = bool(d.get("confirmed", 1))
    crop_raw = d.pop("crop_json", "")
    d["crop"] = safe_json_loads(crop_raw, None) if crop_raw else None
    return d


def _hydrate_drawing(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["data"] = safe_json_loads(d.pop("data_json", "{}"), {})
    return d


CLOUD_PATH_HINTS = ("google drive", "meine ablage", "onedrive", "dropbox", "icloud", "gdrive")


def _normalize_labels(raw: Any) -> list[str]:
    if raw in (None, ""):
        return []
    if isinstance(raw, str):
        parsed = safe_json_loads(raw, None)
        if isinstance(parsed, list):
            items = parsed
        else:
            items = [x.strip() for x in raw.split(",")]
    elif isinstance(raw, list):
        items = raw
    else:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        s = str(item or "").strip()
        if not s:
            continue
        key = s.lower()
        if key not in seen:
            seen.add(key)
            out.append(s)
    return out


def _hydrate_video(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["has_audio"] = bool(d.get("has_audio", 0))
    d["opponent_notes"] = str(d.get("opponent_notes") or "")
    d["opponent_club"] = str(d.get("opponent_club") or "")
    d["opponent_team_level"] = str(d.get("opponent_team_level") or "")
    d["home_club"] = str(d.get("home_club") or "")
    d["home_team_level"] = str(d.get("home_team_level") or "")
    d["is_neutral_scouting"] = bool(int(d.get("is_neutral_scouting") or 0))
    d["season_label"] = str(d.get("season_label") or "")
    d["analysis_status"] = str(d.get("analysis_status") or "none")
    d["analysis_progress_sec"] = float(d.get("analysis_progress_sec") or 0.0)
    d["analysis_scope"] = str(d.get("analysis_scope") or "")
    d["index_summary"] = safe_json_loads(d.pop("index_summary_json", "{}"), {})
    d["last_config"] = safe_json_loads(d.pop("last_config_json", "{}"), {})
    d["labels"] = _normalize_labels(d.pop("labels_json", "[]"))
    d["camera_angle"] = normalize_camera_angle(d.get("camera_angle"))
    calib_raw = d.pop("court_calibration_json", "")
    calib_obj = normalize_calibration(calib_raw) if calib_raw else None
    d["court_calibration"] = calib_obj
    d["is_calibrated"] = bool(calib_obj)
    qual_raw = d.pop("quality_json", "")
    d["quality"] = safe_json_loads(qual_raw, None) if qual_raw else None
    roi_raw = d.pop("scoreboard_roi_json", "")
    d["scoreboard_roi"] = normalize_roi(roi_raw) if roi_raw else None
    mods_raw = d.pop("analyzed_modules_json", "[]")
    mods_parsed = safe_json_loads(mods_raw, [])
    d["analyzed_modules"] = sorted({str(x) for x in mods_parsed if str(x).strip()}) if isinstance(mods_parsed, list) else []
    d["file_fingerprint"] = str(d.get("file_fingerprint") or "")
    d["analysis_engine_version"] = str(d.get("analysis_engine_version") or "")
    d["analysis_guard"] = evaluate_reanalysis_guard(
        d,
        requested_scope="full_index",
        want_stage_a=True,
        want_stage_b=True,
    )
    storage_status = str(d.get("storage_status") or "local").strip().lower()
    if storage_status not in ("local", "archived", "stats_only"):
        storage_status = "local"
    d["storage_status"] = storage_status
    d["archive_path"] = str(d.get("archive_path") or "")

    fp = str(d.get("file_path") or "").strip()
    file_exists = False
    live_size = int(d.get("file_size_bytes") or 0)
    try:
        p = Path(fp) if fp else None
        if p and p.exists() and p.is_file():
            file_exists = True
            live_size = int(p.stat().st_size)
    except OSError:
        file_exists = False

    d["file_exists"] = file_exists
    d["file_size_bytes"] = live_size
    d["file_size_mb"] = round(live_size / (1024 * 1024), 1) if live_size > 0 else 0.0
    low_fp = fp.lower()
    is_cloud_hint = storage_status == "archived" or any(h in low_fp for h in CLOUD_PATH_HINTS)
    d["is_cloud_hint"] = is_cloud_hint
    if storage_status == "stats_only":
        d["availability_state"] = "stats_only"
    elif not file_exists:
        d["availability_state"] = "offline"
    elif storage_status == "archived" or is_cloud_hint:
        d["availability_state"] = "archived"
    else:
        d["availability_state"] = "local"

    d["thumbnail_url"] = f"/api/videos/{d['id']}/thumbnail"
    d["stream_url"] = f"/api/videos/{d['id']}/stream"
    return d


# OCR-similar digit pairs (symmetric) for Turbo player suggestions
_CONFUSABLE_DIGITS: dict[frozenset[str], float] = {
    frozenset(("8", "0")): 0.92,
    frozenset(("8", "3")): 0.90,
    frozenset(("1", "7")): 0.90,
    frozenset(("5", "6")): 0.88,
    frozenset(("6", "8")): 0.84,
    frozenset(("0", "9")): 0.82,
    frozenset(("8", "9")): 0.84,
    frozenset(("6", "9")): 0.86,
    frozenset(("0", "6")): 0.82,
    frozenset(("3", "9")): 0.80,
    frozenset(("3", "5")): 0.78,
    frozenset(("1", "4")): 0.80,
    frozenset(("2", "7")): 0.76,
    frozenset(("4", "9")): 0.74,
    frozenset(("2", "3")): 0.70,
    frozenset(("0", "3")): 0.68,
}


def _digit_pair_sim(a: str, b: str) -> float:
    if a == b:
        return 1.0
    return _CONFUSABLE_DIGITS.get(frozenset((a, b)), 0.0)


def _load_team_players_for_suggestions(
    conn: Any,
    team_id: Optional[int],
    video_id: Optional[int] = None,
) -> list[dict[str, Any]]:
    """Load effective team roster (including memberships & optional video lineup overrides)."""
    by_pid: dict[int, dict[str, Any]] = {}
    if team_id:
        if _table_exists(conn, "player_team_memberships"):
            rows = conn.execute(
                """
                SELECT p.id, p.name, p.jersey_number AS default_num, p.position AS default_pos,
                       m.jersey_number AS mem_num, m.position AS mem_pos
                FROM players p
                LEFT JOIN player_team_memberships m
                       ON m.player_id = p.id AND m.team_id = ?
                WHERE p.team_id = ? OR m.team_id = ?
                ORDER BY COALESCE(m.jersey_number, p.jersey_number) ASC, p.name ASC
                """,
                (int(team_id), int(team_id), int(team_id)),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, name, jersey_number AS default_num, position AS default_pos,
                       NULL AS mem_num, NULL AS mem_pos
                FROM players
                WHERE team_id = ?
                ORDER BY jersey_number ASC, name ASC
                """,
                (int(team_id),),
            ).fetchall()
        for r in rows:
            pid = int(r["id"])
            num = int(r["mem_num"]) if r["mem_num"] is not None else int(r["default_num"])
            pos = str(r["mem_pos"] or r["default_pos"] or "")
            by_pid[pid] = {
                "player_id": pid,
                "name": str(r["name"] or ""),
                "jersey_number": num,
                "position": pos,
            }

    if video_id and _table_exists(conn, "video_lineup"):
        lrows = conn.execute(
            """
            SELECT vl.player_id, vl.jersey_number, vl.played, p.name, p.position
            FROM video_lineup vl
            JOIN players p ON p.id = vl.player_id
            WHERE vl.video_id = ?
            """,
            (int(video_id),),
        ).fetchall()
        for lr in lrows:
            pid = int(lr["player_id"])
            if int(lr["played"] if lr["played"] is not None else 1) == 0:
                by_pid.pop(pid, None)
                continue
            if pid in by_pid:
                by_pid[pid]["jersey_number"] = int(lr["jersey_number"])
            else:
                by_pid[pid] = {
                    "player_id": pid,
                    "name": str(lr["name"] or ""),
                    "jersey_number": int(lr["jersey_number"]),
                    "position": str(lr["position"] or ""),
                }

    return sorted(by_pid.values(), key=lambda x: (x["jersey_number"], x["name"]))


def _suggest_players_for_unknown(
    detected_number: Optional[int],
    raw_ocr: str,
    team_players: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Score all team players by OCR/digit similarity and return top 3 suggestions."""
    if not team_players:
        return []

    det_str = str(int(detected_number)) if detected_number is not None else ""
    raw_clean = normalize_ocr_text(raw_ocr)
    fuzzy_digits_set: set[str] = set()
    for tok in re.split(r"[,;\s]+", raw_ocr or ""):
        c = normalize_ocr_text(tok)
        if not c:
            continue
        fd = re.sub(r"\D", "", c.translate(FUZZY_DIGIT_TABLE))
        if 1 <= len(fd) <= 2:
            fuzzy_digits_set.add(str(int(fd)))
    if not det_str and raw_clean:
        fd = re.sub(r"\D", "", raw_clean.translate(FUZZY_DIGIT_TABLE))
        if 1 <= len(fd) <= 2:
            det_str = str(int(fd))

    scored: list[dict[str, Any]] = []
    for p in team_players:
        p_num = int(p["jersey_number"])
        p_str = str(p_num)
        best_score = 0.0
        best_reason = ""

        # 1. Exact fuzzy OCR token match (e.g. "4O" -> 40, "I7" -> 17, "B" -> 8)
        if p_str in fuzzy_digits_set and p_str != det_str:
            best_score = 0.94
            best_reason = f"OCR-ähnlich ({raw_ocr.strip()[:10]}→#{p_num})"

        if det_str:
            if p_str == det_str:
                best_score = max(best_score, 0.99)
                best_reason = f"Exakt #{p_num}"
            elif len(det_str) == len(p_str):
                if len(det_str) == 1:
                    sim = _digit_pair_sim(det_str[0], p_str[0])
                    if sim > 0:
                        sc = 0.55 + sim * 0.35
                        if sc > best_score:
                            best_score = sc
                            best_reason = f"Ähnliche Ziffer ({det_str}↔{p_str})"
                elif len(det_str) == 2:
                    # Digit swap (e.g. 14 <-> 41)
                    if det_str[0] == p_str[1] and det_str[1] == p_str[0]:
                        if 0.72 > best_score:
                            best_score = 0.72
                            best_reason = f"Zahlendreher ({det_str}↔{p_str})"
                    s0 = _digit_pair_sim(det_str[0], p_str[0])
                    s1 = _digit_pair_sim(det_str[1], p_str[1])
                    if s0 == 1.0 and s1 > 0:
                        sc = 0.66 + s1 * 0.26
                        if sc > best_score:
                            best_score = sc
                            best_reason = f"Präfix {det_str[0]} & {det_str[1]}↔{p_str[1]}"
                    elif s1 == 1.0 and s0 > 0:
                        sc = 0.66 + s0 * 0.26
                        if sc > best_score:
                            best_score = sc
                            best_reason = f"Endziffer {det_str[1]} & {det_str[0]}↔{p_str[0]}"
                    elif s0 == 1.0:
                        if 0.56 > best_score:
                            best_score = 0.56
                            best_reason = f"Gleicher Anfang ({det_str[0]})"
                    elif s1 == 1.0:
                        if 0.54 > best_score:
                            best_score = 0.54
                            best_reason = f"Gleiche Endziffer ({det_str[1]})"
                    elif s0 > 0 and s1 > 0:
                        sc = 0.45 + (s0 + s1) * 0.18
                        if sc > best_score:
                            best_score = sc
                            best_reason = f"Ähnliche Ziffern ({det_str}↔{p_str})"
                    elif set(det_str) & set(p_str):
                        shared = "".join(sorted(set(det_str) & set(p_str)))
                        if 0.42 > best_score:
                            best_score = 0.42
                            best_reason = f"Gemeinsame Ziffer ({shared})"
            else:
                # One is 1-digit and the other is 2-digit (e.g. 48 <-> 4 or 8)
                short_s, long_s = (det_str, p_str) if len(det_str) < len(p_str) else (p_str, det_str)
                if short_s in long_s:
                    sc = 0.60 if long_s.startswith(short_s) else 0.55
                    if sc > best_score:
                        best_score = sc
                        best_reason = f"Gemeinsame Ziffer ({short_s})"
                else:
                    best_pair_sim = max(
                        _digit_pair_sim(short_s[0], ch) for ch in long_s
                    )
                    if best_pair_sim > 0:
                        sc = 0.36 + best_pair_sim * 0.22
                        if sc > best_score:
                            best_score = sc
                            best_reason = f"Ähnliche Ziffer in #{p_num}"

            # Small proximity bonus for numerically close jersey numbers (e.g. 49 <-> 48)
            if best_score == 0.0:
                diff = abs(p_num - int(det_str))
                if diff <= 2:
                    best_score = max(0.28, 0.40 - diff * 0.05)
                    best_reason = f"Nahe Nummer (#{p_num})"
                elif diff <= 5:
                    best_score = 0.18
                    best_reason = f"Ähnlicher Bereich (#{p_num})"

        if best_score == 0.0:
            best_score = 0.05
            best_reason = "Kader-Spieler"

        scored.append(
            {
                "player_id": int(p["player_id"]),
                "name": str(p["name"]),
                "jersey_number": p_num,
                "position": str(p.get("position") or ""),
                "score": round(min(0.99, best_score), 2),
                "reason": best_reason,
            }
        )

    scored.sort(key=lambda x: (-x["score"], x["jersey_number"], x["name"]))
    return scored[:3]


def _hydrate_unknown_candidate(row: Any, team_players: Optional[list[dict[str, Any]]] = None) -> dict[str, Any]:
    d = dict(row)
    sample_path = str(d.get("sample_image_path") or "").strip()
    sample_url: Optional[str] = None
    if sample_path:
        p = Path(sample_path)
        if p.exists() and p.is_file():
            sample_url = f"/api/training-samples/{p.name}"
    gif_path = str(d.get("preview_gif_path") or "").strip()
    gif_url: Optional[str] = None
    if gif_path:
        gp = Path(gif_path)
        if gp.exists() and gp.is_file():
            gif_url = f"/api/training-samples/{gp.name}"
    d["sample_image_url"] = sample_url
    d["preview_gif_url"] = gif_url
    d["gif_has_marker"] = bool(gif_url and "_box_" in Path(gif_path).name)
    d["detected_number"] = int(d["detected_number"]) if d.get("detected_number") is not None else None
    d["occurrences"] = int(d.get("occurrences") or 1)
    d["first_seen"] = float(d.get("first_seen") or 0.0)
    d["last_seen"] = float(d.get("last_seen") or 0.0)
    d["confidence"] = float(d.get("confidence") or 0.0)
    d["track_id"] = int(d["track_id"]) if d.get("track_id") is not None else None
    d["jersey_color_hex"] = str(d.get("jersey_color_hex") or "")
    team_dist = round(float(d.get("team_color_dist") or 0.0), 3)
    d["team_color_dist"] = team_dist
    d["likely_opponent"] = bool(team_dist >= 0.28)
    d["suggested_players"] = (
        _suggest_players_for_unknown(d["detected_number"], str(d.get("raw_ocr") or ""), team_players)
        if team_players is not None
        else []
    )
    return d


def _safe_int(val: Any, default: Optional[int] = None, field: str = "Wert") -> Optional[int]:
    if val in (None, ""):
        return default
    try:
        return int(val)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail=f"{field} muss eine ganze Zahl sein.")


def _safe_float(val: Any, default: float = 0.0, field: str = "Wert") -> float:
    if val in (None, ""):
        return default
    try:
        return float(val)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail=f"{field} muss eine Zahl sein.")


def _table_exists(conn: Any, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
        (table_name,),
    ).fetchone()
    return row is not None


def _ensure_membership(
    conn: Any,
    player_id: int,
    team_id: int,
    jersey_number: int,
    position: str = "",
    role_label: str = "Hauptteam",
    now: Optional[str] = None,
) -> None:
    if not _table_exists(conn, "player_team_memberships"):
        return
    conn.execute(
        """
        INSERT OR IGNORE INTO player_team_memberships
            (player_id, team_id, jersey_number, position, role_label, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (player_id, team_id, int(jersey_number), str(position or ""), str(role_label or ""), now or utc_now_iso()),
    )


def _count_team_players(conn: Any, team_id: int) -> int:
    if _table_exists(conn, "player_team_memberships"):
        return int(
            conn.execute(
                """
                SELECT COUNT(DISTINCT id) FROM (
                    SELECT id FROM players WHERE team_id = ?
                    UNION
                    SELECT player_id AS id FROM player_team_memberships WHERE team_id = ?
                )
                """,
                (team_id, team_id),
            ).fetchone()[0]
        )
    return int(conn.execute("SELECT COUNT(*) FROM players WHERE team_id = ?", (team_id,)).fetchone()[0])


def _get_video_or_404(video_id: int) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT v.*, t.name AS team_name
            FROM videos v
            LEFT JOIN teams t ON t.id = v.team_id
            WHERE v.id = ?
            """,
            (video_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Video nicht gefunden.")
    return _hydrate_video(row)


# ---------------------------------------------------------------------------
# Health, i18n & Preferences
# ---------------------------------------------------------------------------

@router.get("/health")
def api_health() -> dict[str, Any]:
    return {"status": "ok", "app": "DAVID 1.0", "capabilities": get_ai_capabilities()}


@router.get("/i18n/{lang}")
def api_get_i18n(lang: str) -> dict[str, Any]:
    return load_bundle(lang)


@router.get("/preferences")
def api_get_preferences() -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute("SELECT key, value_json FROM app_preferences").fetchall()
    return {r["key"]: safe_json_loads(r["value_json"], None) for r in rows}


@router.put("/preferences")
def api_put_preferences(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        for k, v in payload.items():
            conn.execute(
                """
                INSERT INTO app_preferences (key, value_json)
                VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
                """,
                (str(k), safe_json_dumps(v)),
            )
    if "archive_dir" in payload:
        try:
            update_settings({"storage": {"archive_dir": str(payload.get("archive_dir") or "").strip()}})
        except ValueError:
            pass
    return {"ok": True}


# ---------------------------------------------------------------------------
# Unified Settings & Archive Settings
# ---------------------------------------------------------------------------

def _archive_settings_response(bundle: dict[str, Any]) -> dict[str, Any]:
    st = bundle["settings"]["storage"]
    return {
        "archive_dir": st["archive_dir"],
        "archive_dir_exists": bool(bundle["meta"]["archive_dir_exists"]),
        "compress_preset": st["compress_preset"],
        "compress_target_height": st["compress_target_height"],
        "compress_crf": st["compress_crf"],
        "compress_replace_original": bool(st["compress_replace_original"]),
        "import_mode": st["import_mode"],
    }


@router.get("/settings")
def api_get_settings() -> dict[str, Any]:
    return get_settings_bundle()


@router.put("/settings")
def api_put_settings(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    try:
        return update_settings(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/archive/settings")
def api_get_archive_settings() -> dict[str, Any]:
    return _archive_settings_response(get_settings_bundle())


@router.put("/archive/settings")
def api_put_archive_settings(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    allowed_keys = (
        "archive_dir",
        "compress_preset",
        "compress_target_height",
        "compress_crf",
        "compress_replace_original",
        "import_mode",
    )
    storage_patch = {k: payload[k] for k in allowed_keys if k in payload}
    try:
        bundle = update_settings({"storage": storage_patch}) if storage_patch else get_settings_bundle()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _archive_settings_response(bundle)


# ---------------------------------------------------------------------------
# System Check, Auto-Tune, Storage Summary, Doctor, Backups & Diagnostics
# ---------------------------------------------------------------------------

def _assert_disk_space(target_path: Path, min_free_mb: float) -> None:
    ok, _free_mb, msg = ensure_disk_space(target_path, min_free_mb=min_free_mb)
    if not ok:
        raise HTTPException(status_code=507, detail=msg)


@router.get("/system/hardware-check")
def api_system_hardware_check(request: Request, benchmark: bool = Query(True)) -> dict[str, Any]:
    cfg = get_settings()
    arch_dir = cfg["storage"]["archive_dir"]
    lang = resolve_request_lang(request, cfg.get("defaults", {}).get("language"))
    return run_hardware_check(benchmark=benchmark, archive_dir=arch_dir, lang=lang)


@router.post("/system/auto-tune")
def api_system_auto_tune(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    current = get_settings()
    arch_dir = current["storage"]["archive_dir"]
    hw = run_hardware_check(benchmark=True, archive_dir=arch_dir)
    rec = hw.get("recommended_settings") if isinstance(hw.get("recommended_settings"), dict) else {}

    raw_sections = (payload or {}).get("apply_sections")
    if isinstance(raw_sections, list) and raw_sections:
        wanted = {str(s or "").strip().lower() for s in raw_sections}
        patch: dict[str, Any] = {k: dict(v) for k, v in rec.items() if k in wanted and isinstance(v, dict)}
    else:
        patch = {k: dict(v) for k, v in rec.items() if isinstance(v, dict)}

    # Always preserve archive_dir & setup_completed
    if isinstance(patch.get("storage"), dict):
        patch["storage"]["archive_dir"] = arch_dir
    patch["setup"] = {
        "setup_completed": bool(current["setup"]["setup_completed"]),
        "hardware_tier": str(hw.get("tier") or ""),
        "last_hardware_check_at": str(hw.get("checked_at") or utc_now_iso()),
    }

    bundle = update_settings(patch)
    return {
        "hardware": hw,
        "settings": bundle["settings"],
        "meta": bundle["meta"],
    }


@router.get("/system/storage-summary")
def api_system_storage_summary() -> dict[str, Any]:
    arch_dir = get_settings()["storage"]["archive_dir"]
    return get_storage_summary(archive_dir=arch_dir)


@router.post("/system/purge-cache")
def api_system_purge_cache(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    targets = (payload or {}).get("targets", [])
    try:
        return purge_cache(targets)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/system/doctor")
def api_system_doctor(request: Request) -> dict[str, Any]:
    cfg = get_settings()
    arch_dir = cfg["storage"]["archive_dir"]
    lang = resolve_request_lang(request, cfg.get("defaults", {}).get("language"))
    return run_system_doctor(archive_dir=arch_dir, lang=lang)


@router.post("/system/doctor/repair")
def api_system_doctor_repair() -> dict[str, Any]:
    arch_dir = get_settings()["storage"]["archive_dir"]
    return run_auto_repair(archive_dir=arch_dir)


@router.get("/system/backups")
def api_list_system_backups() -> dict[str, Any]:
    items = []
    for b in list_backups():
        entry = dict(b)
        entry["download_url"] = f"/api/system/backups/{entry['filename']}"
        items.append(entry)
    return {"backups": items}


@router.post("/system/backups")
def api_create_system_backup() -> dict[str, Any]:
    _assert_disk_space(BACKUPS_DIR, min_free_mb=50.0)
    try:
        entry = create_db_backup(auto=False)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=507, detail=str(exc))
    out = dict(entry)
    out["download_url"] = f"/api/system/backups/{out['filename']}"
    return out


@router.get("/system/backups/{filename}")
def api_download_system_backup(filename: str):
    raw_name = str(filename or "").strip()
    if (
        not raw_name
        or "/" in raw_name
        or "\\" in raw_name
        or ".." in raw_name
        or not re.match(r"^[A-Za-z0-9._-]+\.db$", raw_name)
    ):
        raise HTTPException(status_code=400, detail="Ungültiger Backup-Dateiname.")
    base_dir = BACKUPS_DIR.resolve()
    target = (BACKUPS_DIR / raw_name).resolve()
    if target.parent != base_dir or not target.is_file():
        raise HTTPException(status_code=404, detail="Backup nicht gefunden.")
    return FileResponse(str(target), media_type="application/octet-stream", filename=raw_name)


@router.get("/system/db-backup")
def api_download_live_db_backup():
    _assert_disk_space(BACKUPS_DIR, min_free_mb=50.0)
    if not DB_PATH.exists():
        raise HTTPException(status_code=404, detail="Keine Datenbank vorhanden.")
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    download_name = f"david_backup_{stamp}.db"
    fd, tmp_name = tempfile.mkstemp(prefix="david_dl_", suffix=".db", dir=str(BACKUPS_DIR))
    os.close(fd)
    tmp_path = Path(tmp_name)
    src_conn: Optional[sqlite3.Connection] = None
    dst_conn: Optional[sqlite3.Connection] = None
    try:
        src_conn = sqlite3.connect(str(DB_PATH), timeout=30.0)
        dst_conn = sqlite3.connect(str(tmp_path), timeout=30.0)
        src_conn.backup(dst_conn)
        dst_conn.commit()
    except Exception as exc:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Datenbank-Sicherung fehlgeschlagen: {exc}")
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
    return FileResponse(
        str(tmp_path),
        media_type="application/octet-stream",
        filename=download_name,
        background=BackgroundTask(tmp_path.unlink, missing_ok=True),
    )


@router.post("/system/backups/{filename}/restore")
def api_restore_system_backup(filename: str) -> dict[str, Any]:
    try:
        res = restore_db_backup(filename)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=507, detail=str(exc))
    return {"restored": True, **res}


@router.get("/system/logs")
def api_system_logs(lines: int = Query(200)) -> dict[str, Any]:
    clamped = max(10, min(1000, int(lines or 200)))
    return read_log_tail(max_lines=clamped)


@router.post("/system/client-log")
def api_system_client_log(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    data = payload if isinstance(payload, dict) else {}
    append_client_log(
        level=str(data.get("level") or "ERROR"),
        message=str(data.get("message") or ""),
        source=str(data.get("source") or ""),
        stack=str(data.get("stack") or ""),
        url=str(data.get("url") or ""),
    )
    return {"ok": True}


@router.post("/system/diagnostics-pack")
def api_system_diagnostics_pack(payload: dict[str, Any] = Body(default={})) -> Response:
    data = payload if isinstance(payload, dict) else {}
    arch_dir = get_settings()["storage"]["archive_dir"]
    zip_bytes = build_diagnostics_zip(
        user_note=str(data.get("user_note") or data.get("note") or ""),
        client_errors=data.get("client_errors") if isinstance(data.get("client_errors"), list) else [],
        archive_dir=arch_dir,
    )
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M")
    filename = f"DAVID_Diagnose_{stamp}.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/system/debug-report")
def api_system_debug_report(request: Request, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    data = payload if isinstance(payload, dict) else {}
    lang = str(data.get("lang") or resolve_request_lang(request, get_settings().get("defaults", {}).get("language")))
    return build_ai_debug_report(
        user_note=str(data.get("user_note") or data.get("note") or ""),
        category=str(data.get("category") or ""),
        breadcrumbs=data.get("breadcrumbs") if isinstance(data.get("breadcrumbs"), list) else None,
        api_history=data.get("api_history") if isinstance(data.get("api_history"), list) else None,
        client_errors=data.get("client_errors") if isinstance(data.get("client_errors"), list) else None,
        ui_snapshot=data.get("ui_snapshot") if isinstance(data.get("ui_snapshot"), dict) else None,
        lang=lang,
    )


@router.post("/system/debug-bundle")
def api_system_debug_bundle(request: Request, payload: dict[str, Any] = Body(default={})) -> Response:
    data = payload if isinstance(payload, dict) else {}
    lang = str(data.get("lang") or resolve_request_lang(request, get_settings().get("defaults", {}).get("language")))
    zip_bytes = build_ai_debug_zip(
        user_note=str(data.get("user_note") or data.get("note") or ""),
        category=str(data.get("category") or ""),
        breadcrumbs=data.get("breadcrumbs") if isinstance(data.get("breadcrumbs"), list) else None,
        api_history=data.get("api_history") if isinstance(data.get("api_history"), list) else None,
        client_errors=data.get("client_errors") if isinstance(data.get("client_errors"), list) else None,
        ui_snapshot=data.get("ui_snapshot") if isinstance(data.get("ui_snapshot"), dict) else None,
        lang=lang,
    )
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M")
    filename = f"DAVID_AI_Debug_{stamp}.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Team Starter Pack (.davidteam Export / Preview / Smart-Merge Import)
# ---------------------------------------------------------------------------

def _normalize_team_pack_export_options(raw_opts: dict[str, Any]) -> dict[str, Any]:
    opts = dict(raw_opts or {})
    if "include_roster" in opts and "include_players" not in opts:
        opts["include_players"] = bool(opts["include_roster"])
    if "include_labels" in opts and "include_video_labels" not in opts:
        opts["include_video_labels"] = bool(opts["include_labels"])
    if "include_learning" in opts:
        if "include_ocr_rules" not in opts:
            opts["include_ocr_rules"] = bool(opts["include_learning"])
        if "include_play_signatures" not in opts:
            opts["include_play_signatures"] = bool(opts["include_learning"])
    return opts


@router.post("/teams/import-starter-pack/preview")
async def api_preview_team_starter_pack(request: Request) -> dict[str, Any]:
    raw_bytes = await request.body()
    if len(raw_bytes) > MAX_TEAM_PACK_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Team-Paket ist zu groß (max. 5 MB erlaubt). Bitte prüfe, ob du die richtige .davidteam-Datei ausgewählt hast.",
        )
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Leere Team-Paket-Datei empfangen.")
    preview = parse_and_preview_team_pack(raw_bytes)
    if not preview.get("valid"):
        warnings = preview.get("warnings") or []
        msg = warnings[0] if warnings else "Ungültiges Team-Paket (.davidteam)."
        raise HTTPException(status_code=400, detail=msg)
    return preview


@router.post("/teams/import-starter-pack")
async def api_import_team_starter_pack(request: Request) -> dict[str, Any]:
    raw_bytes = await request.body()
    if len(raw_bytes) > MAX_TEAM_PACK_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Team-Paket ist zu groß (max. 5 MB erlaubt).",
        )
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Leere Anfrage für Team-Paket-Import.")
    try:
        body = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise HTTPException(status_code=400, detail="Ungültiges JSON-Format für Team-Paket-Import.")
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Anfrage muss ein JSON-Objekt sein.")

    pack_data = body.get("pack") if "pack" in body else body
    mode = str(body.get("mode") or "merge").strip().lower()
    target_team_id = _safe_int(body.get("target_team_id"), None, "target_team_id")
    try:
        return import_team_starter_pack(pack_data, mode=mode, target_team_id=target_team_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/teams/{team_id}/export-starter-pack")
def api_export_team_starter_pack(team_id: int, payload: dict[str, Any] = Body(default={})) -> Response:
    norm_opts = _normalize_team_pack_export_options(payload if isinstance(payload, dict) else {})
    try:
        filename, raw_bytes = export_team_starter_pack(team_id, norm_opts)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(
        content=raw_bytes,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Teams, Players & Plays (persistent across all videos!)
# ---------------------------------------------------------------------------

@router.get("/teams")
def api_list_teams() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM teams ORDER BY id ASC").fetchall()
        teams: list[dict[str, Any]] = []
        for r in rows:
            t = dict(r)
            t["learned_hsv"] = safe_json_loads(t.pop("learned_hsv_json", "{}"), {})
            p_cnt = _count_team_players(conn, int(t["id"]))
            pl_cnt = conn.execute("SELECT COUNT(*) FROM plays WHERE team_id = ?", (t["id"],)).fetchone()[0]
            t["player_count"] = int(p_cnt)
            t["play_count"] = int(pl_cnt)
            teams.append(t)
    return teams


@router.post("/teams")
def api_create_team(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Teamname ist erforderlich.")
    now = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO teams (name, club, primary_color, secondary_color, gk_color, learned_hsv_json, created_at)
            VALUES (?, ?, ?, ?, ?, '{}', ?)
            """,
            (
                name,
                str(payload.get("club") or "").strip(),
                str(payload.get("primary_color") or "#1d4ed8"),
                str(payload.get("secondary_color") or "#ffffff"),
                str(payload.get("gk_color") or "#eab308"),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM teams WHERE id = ?", (cur.lastrowid,)).fetchone()
    t = dict(row)
    t["learned_hsv"] = safe_json_loads(t.pop("learned_hsv_json", "{}"), {})
    t["player_count"] = 0
    t["play_count"] = 0
    return t


@router.put("/teams/{team_id}")
def api_update_team(team_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
        conn.execute(
            """
            UPDATE teams
            SET name = ?, club = ?, primary_color = ?, secondary_color = ?, gk_color = ?
            WHERE id = ?
            """,
            (
                str(payload.get("name", existing["name"])).strip() or existing["name"],
                str(payload.get("club", existing["club"])),
                str(payload.get("primary_color", existing["primary_color"])),
                str(payload.get("secondary_color", existing["secondary_color"])),
                str(payload.get("gk_color", existing["gk_color"])),
                team_id,
            ),
        )
        row = conn.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        p_cnt = _count_team_players(conn, int(team_id))
        pl_cnt = conn.execute("SELECT COUNT(*) FROM plays WHERE team_id = ?", (team_id,)).fetchone()[0]
    t = dict(row)
    t["learned_hsv"] = safe_json_loads(t.pop("learned_hsv_json", "{}"), {})
    t["player_count"] = int(p_cnt)
    t["play_count"] = int(pl_cnt)
    return t


@router.delete("/teams/{team_id}")
def api_delete_team(team_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM teams WHERE id = ?", (team_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
    return {"ok": True}


@router.get("/teams/{team_id}/players")
def api_list_players(team_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        if _table_exists(conn, "player_team_memberships"):
            rows = conn.execute(
                """
                SELECT p.*,
                       pt.name AS primary_team_name,
                       m.id AS membership_id,
                       m.jersey_number AS membership_jersey_number,
                       m.position AS membership_position,
                       m.role_label AS membership_role_label
                FROM players p
                LEFT JOIN teams pt ON pt.id = p.team_id
                LEFT JOIN player_team_memberships m
                       ON m.player_id = p.id AND m.team_id = ?
                WHERE p.team_id = ? OR m.team_id = ?
                ORDER BY COALESCE(m.jersey_number, p.jersey_number) ASC, p.name ASC
                """,
                (team_id, team_id, team_id),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT p.*, pt.name AS primary_team_name
                FROM players p
                LEFT JOIN teams pt ON pt.id = p.team_id
                WHERE p.team_id = ?
                ORDER BY p.jersey_number ASC, p.name ASC
                """,
                (team_id,),
            ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["appearance"] = safe_json_loads(d.pop("appearance_json", "{}"), {})
        default_num = int(d["jersey_number"])
        mem_num = d.pop("membership_jersey_number", None)
        mem_pos = d.pop("membership_position", None)
        mem_role = d.pop("membership_role_label", None)
        d.pop("membership_id", None)
        d["default_jersey_number"] = default_num
        d["primary_team_id"] = int(d["team_id"])
        d["primary_team_name"] = str(d.get("primary_team_name") or "")
        is_mem = mem_num is not None and int(d["team_id"]) != int(team_id)
        d["is_membership"] = bool(is_mem)
        d["membership_role_label"] = str(mem_role or "")
        if mem_num is not None:
            d["jersey_number"] = int(mem_num)
        if mem_pos:
            d["position"] = str(mem_pos)
        out.append(d)
    return out


@router.post("/teams/{team_id}/players")
def api_create_player(team_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Spielername ist erforderlich.")
    try:
        jersey = int(payload.get("jersey_number", 0))
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Trikotnummer muss eine Zahl sein.")
    pos = str(payload.get("position") or "RM")
    now = utc_now_iso()
    with get_db() as conn:
        if not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
        cur = conn.execute(
            """
            INSERT INTO players (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
            """,
            (
                team_id,
                name,
                jersey,
                pos,
                str(payload.get("handedness") or "rechts"),
                str(payload.get("notes") or ""),
                now,
            ),
        )
        new_pid = int(cur.lastrowid)
        _ensure_membership(conn, new_pid, team_id, jersey, pos, "Hauptteam", now)
        row = conn.execute("SELECT * FROM players WHERE id = ?", (new_pid,)).fetchone()
    d = dict(row)
    d["appearance"] = safe_json_loads(d.pop("appearance_json", "{}"), {})
    return d


@router.post("/teams/{team_id}/players/bulk")
def api_bulk_create_players(team_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    items = payload.get("players")
    if not isinstance(items, list) or not items:
        raise HTTPException(status_code=400, detail="Bitte mindestens einen Spieler im Feld 'players' übergeben.")
    skip_duplicates = bool(payload.get("skip_duplicates", False))
    now = utc_now_iso()
    created: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []

    with get_db() as conn:
        if not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
        existing_numbers = {
            int(r["jersey_number"])
            for r in conn.execute("SELECT jersey_number FROM players WHERE team_id = ?", (team_id,)).fetchall()
        }
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                errors.append({"index": idx, "reason": "Ungültiger Eintrag."})
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                errors.append({"index": idx, "reason": "Spielername ist erforderlich."})
                continue
            try:
                jersey = int(item.get("jersey_number"))
            except (ValueError, TypeError):
                errors.append({"index": idx, "name": name, "reason": "Trikotnummer muss eine Zahl sein."})
                continue
            if skip_duplicates and jersey in existing_numbers:
                skipped.append({"index": idx, "jersey_number": jersey, "name": name, "reason": "Trikotnummer existiert bereits."})
                continue
            cur = conn.execute(
                """
                INSERT INTO players (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
                """,
                (
                    team_id,
                    name,
                    jersey,
                    str(item.get("position") or "RM").strip() or "RM",
                    str(item.get("handedness") or "rechts").strip() or "rechts",
                    str(item.get("notes") or "").strip(),
                    now,
                ),
            )
            new_pid = int(cur.lastrowid)
            _ensure_membership(
                conn,
                new_pid,
                team_id,
                jersey,
                str(item.get("position") or "RM").strip() or "RM",
                "Hauptteam",
                now,
            )
            row = conn.execute("SELECT * FROM players WHERE id = ?", (new_pid,)).fetchone()
            d = dict(row)
            d["appearance"] = safe_json_loads(d.pop("appearance_json", "{}"), {})
            created.append(d)
            existing_numbers.add(jersey)

    return {
        "created": created,
        "skipped": skipped,
        "errors": errors,
        "created_count": len(created),
        "skipped_count": len(skipped),
    }


@router.get("/players/all")
def api_list_all_players() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT p.*, t.name AS primary_team_name
            FROM players p
            LEFT JOIN teams t ON t.id = p.team_id
            ORDER BY p.name ASC, p.id ASC
            """
        ).fetchall()
        memberships_by_player: dict[int, list[dict[str, Any]]] = {}
        if _table_exists(conn, "player_team_memberships"):
            mrows = conn.execute(
                """
                SELECT m.*, t.name AS team_name
                FROM player_team_memberships m
                LEFT JOIN teams t ON t.id = m.team_id
                ORDER BY t.name ASC, m.id ASC
                """
            ).fetchall()
            for mr in mrows:
                pid_i = int(mr["player_id"])
                memberships_by_player.setdefault(pid_i, []).append(
                    {
                        "id": int(mr["id"]),
                        "player_id": pid_i,
                        "team_id": int(mr["team_id"]),
                        "team_name": str(mr["team_name"] or f"Team #{mr['team_id']}"),
                        "jersey_number": int(mr["jersey_number"]),
                        "position": str(mr["position"] or ""),
                        "role_label": str(mr["role_label"] or ""),
                        "created_at": str(mr["created_at"] or ""),
                    }
                )
    out = []
    for r in rows:
        d = dict(r)
        pid_i = int(d["id"])
        d["appearance"] = safe_json_loads(d.pop("appearance_json", "{}"), {})
        d["primary_team_name"] = str(d.get("primary_team_name") or "")
        mems = memberships_by_player.get(pid_i, [])
        if not mems and d.get("team_id") is not None:
            mems = [
                {
                    "id": None,
                    "player_id": pid_i,
                    "team_id": int(d["team_id"]),
                    "team_name": d["primary_team_name"],
                    "jersey_number": int(d["jersey_number"]),
                    "position": str(d.get("position") or ""),
                    "role_label": "Hauptteam",
                    "created_at": str(d.get("created_at") or ""),
                }
            ]
        d["memberships"] = mems
        out.append(d)
    return out


@router.get("/players/{player_id}/memberships")
def api_list_player_memberships(player_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        prow = conn.execute(
            """
            SELECT p.*, t.name AS primary_team_name
            FROM players p
            LEFT JOIN teams t ON t.id = p.team_id
            WHERE p.id = ?
            """,
            (player_id,),
        ).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        if not _table_exists(conn, "player_team_memberships"):
            return []
        mrows = conn.execute(
            """
            SELECT m.*, t.name AS team_name
            FROM player_team_memberships m
            LEFT JOIN teams t ON t.id = m.team_id
            WHERE m.player_id = ?
            ORDER BY t.name ASC, m.id ASC
            """,
            (player_id,),
        ).fetchall()
    return [
        {
            "id": int(m["id"]),
            "player_id": int(m["player_id"]),
            "team_id": int(m["team_id"]),
            "team_name": str(m["team_name"] or f"Team #{m['team_id']}"),
            "jersey_number": int(m["jersey_number"]),
            "position": str(m["position"] or ""),
            "role_label": str(m["role_label"] or ""),
            "created_at": str(m["created_at"] or ""),
        }
        for m in mrows
    ]


@router.post("/players/{player_id}/memberships")
def api_add_player_membership(player_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    team_id = _safe_int(payload.get("team_id"), None, "team_id")
    if team_id is None:
        raise HTTPException(status_code=400, detail="team_id ist erforderlich.")
    jersey = _safe_int(payload.get("jersey_number"), None, "jersey_number")
    if jersey is None or not (0 <= jersey <= 99):
        raise HTTPException(status_code=400, detail="jersey_number muss zwischen 0 und 99 liegen.")
    position = str(payload.get("position") or "").strip()
    role_label = str(payload.get("role_label") or "").strip()
    now = utc_now_iso()

    with get_db() as conn:
        prow = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        trow = conn.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        if not trow:
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
        if not position:
            position = str(prow["position"] or "")
        conn.execute(
            """
            INSERT INTO player_team_memberships
                (player_id, team_id, jersey_number, position, role_label, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(player_id, team_id) DO UPDATE SET
                jersey_number = excluded.jersey_number,
                position = excluded.position,
                role_label = excluded.role_label
            """,
            (player_id, team_id, jersey, position, role_label, now),
        )
        m = conn.execute(
            """
            SELECT m.*, t.name AS team_name
            FROM player_team_memberships m
            LEFT JOIN teams t ON t.id = m.team_id
            WHERE m.player_id = ? AND m.team_id = ?
            """,
            (player_id, team_id),
        ).fetchone()
    return {
        "id": int(m["id"]),
        "player_id": int(m["player_id"]),
        "team_id": int(m["team_id"]),
        "team_name": str(m["team_name"] or ""),
        "jersey_number": int(m["jersey_number"]),
        "position": str(m["position"] or ""),
        "role_label": str(m["role_label"] or ""),
        "created_at": str(m["created_at"] or ""),
    }


@router.delete("/players/{player_id}/memberships/{membership_id}")
def api_delete_player_membership(player_id: int, membership_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute(
            "DELETE FROM player_team_memberships WHERE id = ? AND player_id = ?",
            (membership_id, player_id),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Team-Zuordnung nicht gefunden.")
    return {"ok": True}


@router.get("/players/{player_id}/videos")
def api_list_player_videos(player_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        prow = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        default_jersey = int(prow["jersey_number"])

        matched_via_map: dict[int, set[str]] = {}
        lineup_jersey_map: dict[int, int] = {}

        for r in conn.execute("SELECT DISTINCT video_id FROM clips WHERE player_id = ?", (player_id,)).fetchall():
            matched_via_map.setdefault(int(r["video_id"]), set()).add("clips")

        if _table_exists(conn, "video_lineup"):
            for r in conn.execute(
                "SELECT video_id, jersey_number FROM video_lineup WHERE player_id = ?",
                (player_id,),
            ).fetchall():
                vid_i = int(r["video_id"])
                matched_via_map.setdefault(vid_i, set()).add("lineup")
                lineup_jersey_map[vid_i] = int(r["jersey_number"])

        if _table_exists(conn, "player_stints"):
            for r in conn.execute(
                "SELECT DISTINCT video_id FROM player_stints WHERE player_id = ?",
                (player_id,),
            ).fetchall():
                matched_via_map.setdefault(int(r["video_id"]), set()).add("stints")

        team_ids: dict[int, str] = {}
        if prow["team_id"] is not None:
            team_ids[int(prow["team_id"])] = "primary_team"
        mem_jersey_map: dict[int, int] = {}
        if _table_exists(conn, "player_team_memberships"):
            for r in conn.execute(
                "SELECT team_id, jersey_number FROM player_team_memberships WHERE player_id = ?",
                (player_id,),
            ).fetchall():
                tid_i = int(r["team_id"])
                team_ids.setdefault(tid_i, "membership")
                mem_jersey_map[tid_i] = int(r["jersey_number"])

        if team_ids:
            ph = ",".join("?" for _ in team_ids)
            for r in conn.execute(f"SELECT id, team_id FROM videos WHERE team_id IN ({ph})", list(team_ids.keys())).fetchall():
                vid_i = int(r["id"])
                matched_via_map.setdefault(vid_i, set()).add(team_ids.get(int(r["team_id"]), "membership"))

        if not matched_via_map:
            return []

        vid_list = sorted(matched_via_map.keys())
        ph = ",".join("?" for _ in vid_list)
        vrows = conn.execute(
            f"""
            SELECT v.*, t.name AS team_name,
                   (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id) AS clip_count,
                   (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.player_id = ?) AS player_clip_count
            FROM videos v
            LEFT JOIN teams t ON t.id = v.team_id
            WHERE v.id IN ({ph})
            ORDER BY COALESCE(NULLIF(v.match_date, ''), substr(v.created_at, 1, 10)) DESC, v.id DESC
            """,
            [player_id, *vid_list],
        ).fetchall()

    out = []
    for r in vrows:
        hv = _hydrate_video(r)
        vid_i = int(hv["id"])
        tid_val = hv.get("team_id")
        is_override = vid_i in lineup_jersey_map
        if is_override:
            jersey_game = lineup_jersey_map[vid_i]
        elif tid_val is not None and int(tid_val) in mem_jersey_map:
            jersey_game = mem_jersey_map[int(tid_val)]
        else:
            jersey_game = default_jersey
        hv["jersey_number_in_game"] = int(jersey_game)
        hv["is_lineup_override"] = bool(is_override)
        hv["matched_via"] = sorted(matched_via_map.get(vid_i, set()))
        out.append(hv)
    return out


@router.put("/players/{player_id}")
def api_update_player(player_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        try:
            jersey = int(payload.get("jersey_number", existing["jersey_number"]))
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="Trikotnummer muss eine Zahl sein.")
        new_pos = str(payload.get("position", existing["position"]))
        conn.execute(
            """
            UPDATE players
            SET name = ?, jersey_number = ?, position = ?, handedness = ?, notes = ?
            WHERE id = ?
            """,
            (
                str(payload.get("name", existing["name"])).strip() or existing["name"],
                jersey,
                new_pos,
                str(payload.get("handedness", existing["handedness"])),
                str(payload.get("notes", existing["notes"])),
                player_id,
            ),
        )
        if _table_exists(conn, "player_team_memberships") and existing["team_id"] is not None:
            conn.execute(
                """
                UPDATE player_team_memberships
                SET jersey_number = ?, position = ?
                WHERE player_id = ? AND team_id = ?
                """,
                (jersey, new_pos, player_id, int(existing["team_id"])),
            )
        row = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
    d = dict(row)
    d["appearance"] = safe_json_loads(d.pop("appearance_json", "{}"), {})
    return d


@router.delete("/players/{player_id}")
def api_delete_player(player_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM players WHERE id = ?", (player_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
    return {"ok": True}


def _hydrate_play(row: Any, sig_stats_map: Optional[dict[int, dict[str, Any]]] = None) -> dict[str, Any]:
    d = dict(row)
    d["side"] = normalize_side(d.get("side"))
    d["opponent_name"] = str(d.get("opponent_name") or "")
    d["setup_cue"] = str(d.get("setup_cue") or "")
    d["description"] = str(d.get("description") or "")
    st = (sig_stats_map or {}).get(int(d["id"])) or {}
    d["learned_samples"] = int(st.get("learned_samples", 0))
    d["setup_samples"] = int(st.get("setup_samples", 0))
    d["full_samples"] = int(st.get("full_samples", 0))
    d["negative_samples"] = int(st.get("negative_samples", 0))
    d["auto_setup_cue"] = str(st.get("auto_setup_cue") or "")
    return d


@router.get("/teams/{team_id}/plays")
def api_list_plays(
    team_id: int,
    side: Optional[str] = Query(default=None),
    opponent_name: Optional[str] = Query(default=None),
) -> list[dict[str, Any]]:
    sql = "SELECT * FROM plays WHERE team_id = ?"
    params: list[Any] = [team_id]
    side_val = str(side or "").strip().lower()
    if side_val in ("own", "opponent"):
        sql += " AND COALESCE(side, 'own') = ?"
        params.append(side_val)
    opp_val = str(opponent_name or "").strip().lower()
    if opp_val:
        sql += " AND LOWER(COALESCE(opponent_name, '')) = ?"
        params.append(opp_val)
    sql += " ORDER BY COALESCE(side, 'own') ASC, category ASC, name ASC"
    with get_db() as conn:
        rows = conn.execute(sql, params).fetchall()
    stats_map = get_play_pattern_stats(team_id).get("by_play_id", {})
    return [_hydrate_play(r, stats_map) for r in rows]


@router.post("/teams/{team_id}/plays")
def api_create_play(team_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Spielzugname ist erforderlich.")
    side = normalize_side(payload.get("side"))
    opponent_name = str(payload.get("opponent_name") or "").strip() if side == "opponent" else ""
    setup_cue = str(payload.get("setup_cue") or "").strip()
    now = utc_now_iso()
    with get_db() as conn:
        if not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Team nicht gefunden.")
        cur = conn.execute(
            """
            INSERT INTO plays (team_id, name, category, defense_type, description, side, opponent_name, setup_cue, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                team_id,
                name,
                str(payload.get("category") or "angriff"),
                str(payload.get("defense_type") or "6:0"),
                str(payload.get("description") or "").strip(),
                side,
                opponent_name,
                setup_cue,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM plays WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _hydrate_play(row)


@router.put("/plays/{play_id}")
def api_update_play(play_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM plays WHERE id = ?", (play_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Spielzug nicht gefunden.")
        existing_side = normalize_side(existing["side"] if "side" in existing.keys() else "own")
        side = normalize_side(payload["side"]) if "side" in payload else existing_side
        if side == "opponent":
            opp_name = str(
                payload.get("opponent_name", existing["opponent_name"] if "opponent_name" in existing.keys() else "")
            ).strip()
        else:
            opp_name = ""
        setup_cue = str(
            payload.get("setup_cue", existing["setup_cue"] if "setup_cue" in existing.keys() else "")
        ).strip()
        conn.execute(
            """
            UPDATE plays
            SET name = ?, category = ?, defense_type = ?, description = ?,
                side = ?, opponent_name = ?, setup_cue = ?
            WHERE id = ?
            """,
            (
                str(payload.get("name", existing["name"])).strip() or existing["name"],
                str(payload.get("category", existing["category"])),
                str(payload.get("defense_type", existing["defense_type"])),
                str(payload.get("description", existing["description"])).strip(),
                side,
                opp_name,
                setup_cue,
                play_id,
            ),
        )
        row = conn.execute("SELECT * FROM plays WHERE id = ?", (play_id,)).fetchone()
    stats_map = get_play_pattern_stats(int(row["team_id"])).get("by_play_id", {})
    return _hydrate_play(row, stats_map)


@router.delete("/plays/{play_id}")
def api_delete_play(play_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM plays WHERE id = ?", (play_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Spielzug nicht gefunden.")
    return {"ok": True}


@router.post("/videos/{video_id}/suggest-play")
def api_suggest_play(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    """Predict which play (or play setup/preparation) matches the given window — zero AI."""
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(
            status_code=400,
            detail="Videodatei ist lokal nicht verfügbar (offline oder nur Statistik).",
        )
    vid_dur = float(video.get("duration") or 0.0)
    mode = "setup" if str(payload.get("mode") or "setup").strip().lower() == "setup" else "full"
    side = str(payload.get("side") or "all").strip().lower()
    opponent_name = str(payload.get("opponent_name") or video.get("opponent") or "").strip()
    defense_system = str(payload.get("defense_system") or "").strip()
    top_k = max(1, min(6, _safe_int(payload.get("top_k"), 3, "top_k") or 3))

    start_t: Optional[float] = None
    end_t: Optional[float] = None
    clip_id = _safe_int(payload.get("clip_id"), None, "clip_id")
    if payload.get("start_time") not in (None, "") and payload.get("end_time") not in (None, ""):
        start_t = max(0.0, _safe_float(payload.get("start_time"), 0.0, "start_time"))
        end_t = max(start_t + 0.6, _safe_float(payload.get("end_time"), start_t + 3.5, "end_time"))
    elif clip_id:
        with get_db() as conn:
            crow = conn.execute("SELECT start_time, end_time, defense_system FROM clips WHERE id = ?", (clip_id,)).fetchone()
        if crow:
            start_t = float(crow["start_time"])
            end_t = float(crow["end_time"])
            if not defense_system:
                defense_system = str(crow["defense_system"] or "")

    if start_t is None or end_t is None:
        cur_t = max(0.0, _safe_float(payload.get("current_time"), 0.0, "current_time"))
        if mode == "setup":
            start_t = max(0.0, cur_t - 3.6)
            end_t = min(vid_dur, cur_t + 0.4) if vid_dur > 0.8 else cur_t + 0.4
            if end_t - start_t < 2.0 and vid_dur > 2.0:
                end_t = min(vid_dur, start_t + 3.8)
        else:
            start_t = max(0.0, cur_t - 6.0)
            end_t = min(vid_dur, cur_t + 2.0) if vid_dur > 0.8 else cur_t + 2.0

    if vid_dur > 0.8:
        end_t = min(vid_dur, end_t)
        start_t = max(0.0, min(start_t, max(0.0, end_t - 0.6)))

    res = suggest_plays_for_window(
        video_id=video_id,
        start_time=start_t,
        end_time=end_t,
        mode=mode,
        side=side,
        opponent_name=opponent_name,
        defense_system=defense_system,
        top_k=top_k,
    )
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Mustererkennung fehlgeschlagen.")
    return res


@router.post("/plays/feedback")
def api_play_feedback(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Record accepted or rejected play suggestion so DAVID improves for each team/opponent."""
    video_id = _safe_int(payload.get("video_id"), None, "video_id")
    suggested_play_id = _safe_int(payload.get("suggested_play_id"), None, "suggested_play_id")
    if not video_id or not suggested_play_id:
        raise HTTPException(status_code=400, detail="video_id und suggested_play_id sind erforderlich.")
    start_t = max(0.0, _safe_float(payload.get("start_time", 0.0), 0.0, "start_time"))
    end_t = max(start_t + 0.6, _safe_float(payload.get("end_time", start_t + 3.5), start_t + 3.5, "end_time"))
    actual_play_id = _safe_int(payload.get("actual_play_id"), None, "actual_play_id") or None
    clip_id = _safe_int(payload.get("clip_id"), None, "clip_id") or None
    accepted = bool(payload.get("accepted", False))
    res = record_play_feedback(
        video_id=video_id,
        start_time=start_t,
        end_time=end_t,
        suggested_play_id=suggested_play_id,
        accepted=accepted,
        actual_play_id=actual_play_id,
        phase=str(payload.get("phase") or "full"),
        defense_system=str(payload.get("defense_system") or ""),
        clip_id=clip_id,
        opponent_name=str(payload.get("opponent_name") or ""),
        apply_to_clip=bool(payload.get("apply_to_clip", False)),
    )
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail="Feedback konnte nicht gespeichert werden.")
    return res


# ---------------------------------------------------------------------------
# System File Picker & Videos
# ---------------------------------------------------------------------------

@router.post("/system/pick-file")
def api_pick_file() -> dict[str, Any]:
    return open_native_file_dialog()


@router.post("/system/pick-folder")
def api_pick_folder() -> dict[str, Any]:
    return open_native_folder_dialog()


def _get_default_video_labels() -> list[str]:
    with get_db() as conn:
        if not _table_exists(conn, "video_labels"):
            return []
        rows = conn.execute(
            "SELECT name FROM video_labels WHERE is_default = 1 ORDER BY sort_order ASC, id ASC"
        ).fetchall()
    return [str(r["name"]) for r in rows if str(r["name"] or "").strip()]


def _create_video_record(
    file_path: Path,
    title: Optional[str],
    team_id: Optional[int],
    opponent: str = "",
    opponent_notes: str = "",
    match_date: str = "",
    labels: Optional[list[str]] = None,
    camera_angle: Optional[str] = None,
    fallback_mtime: Optional[float] = None,
    original_filename: Optional[str] = None,
    opponent_club: str = "",
    opponent_team_level: str = "",
    season_label: str = "",
    file_fingerprint: str = "",
) -> dict[str, Any]:
    meta = probe_video(file_path, fallback_mtime=fallback_mtime, original_filename=original_filename)
    video_title = (title or "").strip() or file_path.stem
    norm_labels = _normalize_labels(labels)
    norm_angle = normalize_camera_angle(camera_angle)
    explicit_date = str(match_date or "").strip()
    date_auto_detected = False
    date_source = ""
    if explicit_date:
        final_match_date = explicit_date
    elif meta.get("recorded_date"):
        final_match_date = str(meta["recorded_date"])
        date_auto_detected = True
        date_source = str(meta.get("recorded_date_source") or "")
    else:
        final_match_date = ""
    try:
        size_bytes = int(file_path.stat().st_size)
    except OSError:
        size_bytes = 0
    fp_val = str(file_fingerprint or "").strip() or compute_file_fingerprint(file_path)
    low_fp = str(file_path.resolve()).lower()
    init_status = "archived" if any(h in low_fp for h in CLOUD_PATH_HINTS) else "local"
    now = utc_now_iso()

    with get_db() as conn:
        if team_id is not None and not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
            team_id = None
        eff_club = str(opponent_club or "").strip()
        eff_level = str(opponent_team_level or "").strip()
        eff_opp = str(opponent or "").strip()
        if eff_club and not eff_opp:
            eff_opp = f"{eff_club} ({eff_level})" if eff_level else eff_club
        cur = conn.execute(
            """
            INSERT INTO videos
                (team_id, title, file_path, duration, width, height, fps, has_audio,
                 kickoff_h1, kickoff_h2, opponent, opponent_notes, opponent_club, opponent_team_level, season_label,
                 match_date, last_mode, last_config_json, labels_json, camera_angle, storage_status, archive_path, file_size_bytes, file_fingerprint, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, 'full', '{}', ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                team_id,
                video_title,
                str(file_path.resolve()),
                meta["duration"],
                meta["width"],
                meta["height"],
                meta["fps"],
                1 if meta["has_audio"] else 0,
                eff_opp,
                opponent_notes,
                eff_club,
                eff_level,
                str(season_label or "").strip(),
                final_match_date,
                safe_json_dumps(norm_labels),
                norm_angle,
                init_status,
                str(file_path.resolve()) if init_status == "archived" else "",
                size_bytes,
                fp_val,
                now,
            ),
        )
        vid_id = int(cur.lastrowid)

    thumb_ts = min(2.0, max(0.0, meta["duration"] * 0.1)) if meta["duration"] > 0 else 0.5
    generate_thumbnail(file_path, THUMBNAILS_DIR / f"video_{vid_id}.jpg", thumb_ts)
    analyze_video_quality_async(vid_id)
    vid_out = _get_video_or_404(vid_id)
    vid_out["date_auto_detected"] = date_auto_detected
    vid_out["date_source"] = date_source
    return vid_out


@router.get("/videos")
def api_list_videos() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT v.*, t.name AS team_name,
                   (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id) AS clip_count
            FROM videos v
            LEFT JOIN teams t ON t.id = v.team_id
            ORDER BY v.id DESC
            """
        ).fetchall()
    return [_hydrate_video(r) for r in rows]


@router.post("/videos/link")
def api_link_video(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    raw_path = str(payload.get("file_path") or "").strip().strip('"')
    if not raw_path:
        raise HTTPException(status_code=400, detail="Bitte gib einen gültigen Dateipfad an.")
    path = Path(raw_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail=f"Videodatei nicht gefunden: {raw_path}")

    defs = get_settings()["defaults"]
    if "team_id" in payload and payload.get("team_id") not in (None, "", 0, "0"):
        team_id_int = _safe_int(payload.get("team_id"), None, "team_id")
    elif "team_id" not in payload:
        team_id_int = defs.get("default_team_id")
    else:
        team_id_int = None

    camera_angle = payload.get("camera_angle") if "camera_angle" in payload else defs.get("default_camera_angle", "auto")
    labels = _normalize_labels(payload.get("labels")) if "labels" in payload else _get_default_video_labels()

    fp_hash = compute_file_fingerprint(path)
    if not payload.get("allow_duplicate"):
        with get_db() as conn:
            dup_id, dup_reason = find_duplicate_video(conn, path, fp_hash)
        if dup_id is not None:
            existing_vid = _get_video_or_404(dup_id)
            existing_vid["already_exists"] = True
            existing_vid["duplicate_reason"] = dup_reason
            return existing_vid

    try:
        return _create_video_record(
            path,
            title=payload.get("title"),
            team_id=team_id_int,
            opponent=str(payload.get("opponent") or ""),
            opponent_notes=str(payload.get("opponent_notes") or ""),
            match_date=str(payload.get("match_date") or ""),
            labels=labels,
            camera_angle=camera_angle,
            opponent_club=str(payload.get("opponent_club") or ""),
            opponent_team_level=str(payload.get("opponent_team_level") or ""),
            season_label=str(payload.get("season_label") or ""),
            file_fingerprint=fp_hash,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/videos/upload")
async def api_upload_video_raw(
    request: Request,
    filename: str = Query("video.mp4"),
    title: Optional[str] = Query(None),
    team_id: Optional[int] = Query(None),
    opponent: str = Query(""),
    opponent_notes: str = Query(""),
    match_date: str = Query(""),
    labels: str = Query(""),
    camera_angle: Optional[str] = Query(None),
    file_mtime: Optional[float] = Query(None),
) -> dict[str, Any]:
    """Raw octet-stream upload (zero python-multipart dependency!)."""
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    _assert_disk_space(UPLOADS_DIR, min_free_mb=250.0)

    raw_fname = Path(filename).name or "video.mp4"
    stem = sanitize_safe_name(Path(raw_fname).stem, default="video", max_len=60, is_filename=True)
    ext = Path(raw_fname).suffix.lower()
    if ext not in (".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"):
        ext = ".mp4"
    safe_base = f"{stem}{ext}"
    out_path = UPLOADS_DIR / f"{int(time.time() * 1000)}_{safe_base}"

    defs = get_settings()["defaults"]
    eff_team_id = team_id if team_id is not None else (
        None if "team_id" in request.query_params else defs.get("default_team_id")
    )
    eff_angle = camera_angle if camera_angle is not None else defs.get("default_camera_angle", "auto")
    eff_labels = _normalize_labels(labels) if "labels" in request.query_params else _get_default_video_labels()

    total_written = 0
    try:
        with open(out_path, "wb") as fh:
            async for chunk in request.stream():
                if chunk:
                    fh.write(chunk)
                    total_written += len(chunk)
    except OSError as exc:
        if out_path.exists():
            out_path.unlink(missing_ok=True)
        if exc.errno == 28:
            raise HTTPException(
                status_code=507,
                detail="Speicherplatz voll – Upload abgebrochen. Bitte schaffe unter Einstellungen → Speicher Platz.",
            )
        raise HTTPException(status_code=500, detail=f"Upload fehlgeschlagen: {exc}")
    except Exception as exc:
        if out_path.exists():
            out_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Upload fehlgeschlagen: {exc}")

    if total_written == 0:
        out_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Leere Videodatei empfangen.")

    fp_hash = compute_file_fingerprint(out_path)
    with get_db() as conn:
        dup_id, dup_reason = find_duplicate_video(conn, out_path, fp_hash)
    if dup_id is not None:
        # Remove uploaded duplicate copy immediately -> 0 wasted disk space
        out_path.unlink(missing_ok=True)
        existing_vid = _get_video_or_404(dup_id)
        existing_vid["already_exists"] = True
        existing_vid["duplicate_reason"] = dup_reason
        return existing_vid

    try:
        return _create_video_record(
            out_path,
            title=title or Path(raw_fname).stem,
            team_id=eff_team_id,
            opponent=opponent,
            opponent_notes=opponent_notes,
            match_date=match_date,
            labels=eff_labels,
            camera_angle=eff_angle,
            fallback_mtime=file_mtime,
            original_filename=raw_fname,
            file_fingerprint=fp_hash,
        )
    except Exception as exc:
        out_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/videos/{video_id}")
def api_get_video(video_id: int) -> dict[str, Any]:
    return _get_video_or_404(video_id)


@router.put("/videos/{video_id}")
def api_update_video(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Video nicht gefunden.")
        team_id = payload.get("team_id", existing["team_id"])
        if team_id in ("", 0, "0", None):
            team_id = None
        else:
            team_id = _safe_int(team_id, None, "team_id")
            if team_id is not None and not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
                raise HTTPException(status_code=400, detail="Angegebenes Team existiert nicht.")
        last_cfg = payload.get("last_config")
        cfg_json = safe_json_dumps(last_cfg) if last_cfg is not None else existing["last_config_json"]

        file_path_str = existing["file_path"]
        duration = float(existing["duration"] or 0.0)
        width = int(existing["width"] or 0)
        height = int(existing["height"] or 0)
        fps = float(existing["fps"] or 25.0)
        has_audio = int(existing["has_audio"] or 0)
        if "file_path" in payload and payload.get("file_path") is not None:
            raw_fp = str(payload.get("file_path")).strip().strip('"')
            if not raw_fp:
                raise HTTPException(status_code=400, detail="Dateipfad darf nicht leer sein.")
            new_path = Path(raw_fp)
            if not new_path.exists() or not new_path.is_file():
                raise HTTPException(status_code=404, detail=f"Videodatei nicht gefunden: {raw_fp}")
            file_path_str = str(new_path.resolve())
            if file_path_str != existing["file_path"]:
                try:
                    meta = probe_video(new_path)
                    duration = float(meta["duration"])
                    width = int(meta["width"])
                    height = int(meta["height"])
                    fps = float(meta["fps"])
                    has_audio = 1 if meta["has_audio"] else 0
                except Exception as exc:
                    raise HTTPException(status_code=400, detail=f"Video konnte nicht geprüft werden: {exc}")

        if "labels" in payload:
            labels_json = safe_json_dumps(_normalize_labels(payload.get("labels")))
        else:
            labels_json = str(existing["labels_json"] or "[]")

        camera_angle = normalize_camera_angle(
            payload.get("camera_angle", existing["camera_angle"] if "camera_angle" in existing.keys() else "auto")
        )
        if "court_calibration" in payload:
            raw_cal = payload.get("court_calibration")
            if raw_cal in (None, "", {}):
                cal_json = ""
            else:
                norm_cal = normalize_calibration(raw_cal)
                if norm_cal is None:
                    raise HTTPException(
                        status_code=400,
                        detail="Ungültige 4-Punkte-Kalibrierung. Bitte 4 Eckpunkte eines konvexen Vierecks angeben.",
                    )
                cal_json = safe_json_dumps(norm_cal)
        else:
            cal_json = str(existing["court_calibration_json"] if "court_calibration_json" in existing.keys() else "")

        n_club = str(payload.get("opponent_club", existing["opponent_club"] if "opponent_club" in existing.keys() else "") or "").strip()
        n_level = str(payload.get("opponent_team_level", existing["opponent_team_level"] if "opponent_team_level" in existing.keys() else "") or "").strip()
        n_home_club = str(payload.get("home_club", existing["home_club"] if "home_club" in existing.keys() else "") or "").strip()
        n_home_level = str(payload.get("home_team_level", existing["home_team_level"] if "home_team_level" in existing.keys() else "") or "").strip()
        n_neutral = (
            1 if payload.get("is_neutral_scouting") else 0
        ) if "is_neutral_scouting" in payload else int(existing["is_neutral_scouting"] if "is_neutral_scouting" in existing.keys() else 0)
        n_season = str(payload.get("season_label", existing["season_label"] if "season_label" in existing.keys() else "") or "").strip()
        n_opp = str(payload.get("opponent", existing["opponent"]) or "").strip()
        if ("opponent_club" in payload or "opponent_team_level" in payload) and "opponent" not in payload and n_club:
            n_opp = f"{n_club} ({n_level})" if n_level else n_club

        conn.execute(
            """
            UPDATE videos
            SET team_id = ?, title = ?, file_path = ?, duration = ?, width = ?, height = ?, fps = ?, has_audio = ?,
                kickoff_h1 = ?, kickoff_h2 = ?, opponent = ?, opponent_notes = ?, opponent_club = ?, opponent_team_level = ?,
                home_club = ?, home_team_level = ?, is_neutral_scouting = ?,
                season_label = ?, match_date = ?, last_mode = ?, last_config_json = ?, labels_json = ?,
                camera_angle = ?, court_calibration_json = ?
            WHERE id = ?
            """,
            (
                team_id,
                str(payload.get("title", existing["title"])).strip() or existing["title"],
                file_path_str,
                duration,
                width,
                height,
                fps,
                has_audio,
                _safe_float(payload.get("kickoff_h1", existing["kickoff_h1"]), 0.0, "kickoff_h1"),
                _safe_float(payload.get("kickoff_h2", existing["kickoff_h2"]), 0.0, "kickoff_h2"),
                n_opp,
                str(payload.get("opponent_notes", existing["opponent_notes"] or "")),
                n_club,
                n_level,
                n_home_club,
                n_home_level,
                n_neutral,
                n_season,
                str(payload.get("match_date", existing["match_date"])),
                str(payload.get("last_mode", existing["last_mode"])),
                cfg_json,
                labels_json,
                camera_angle,
                cal_json,
                video_id,
            ),
        )
    return _get_video_or_404(video_id)


@router.post("/videos/{video_id}/quality-check")
def api_video_quality_check(video_id: int) -> dict[str, Any]:
    """Run amateur video quality traffic-light check (brightness, flicker, noise, shake, black bars)."""
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=400, detail="Videodatei ist lokal nicht verfügbar.")
    quality = analyze_and_store_video_quality(video_id)
    if quality is None:
        raise HTTPException(status_code=400, detail="Qualitätsprüfung konnte nicht durchgeführt werden.")
    return {"video": _get_video_or_404(video_id), "quality": quality}


@router.put("/videos/{video_id}/calibration")
def api_save_video_calibration(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Save or clear 4-point court perspective calibration (homography) for a video."""
    _get_video_or_404(video_id)
    points = payload.get("points")
    if points in (None, []):
        cal_json = ""
    else:
        norm = normalize_calibration(
            {
                "points": points,
                "court_scope": payload.get("court_scope") or "half_court",
            }
        )
        if norm is None:
            raise HTTPException(
                status_code=400,
                detail="Bitte 4 gültige, nicht überkreuzende Spielfeld-Ecken setzen.",
            )
        cal_json = safe_json_dumps(norm)

    with get_db() as conn:
        if "camera_angle" in payload:
            cam_angle = normalize_camera_angle(payload.get("camera_angle"))
            conn.execute(
                "UPDATE videos SET court_calibration_json = ?, camera_angle = ? WHERE id = ?",
                (cal_json, cam_angle, video_id),
            )
        else:
            conn.execute(
                "UPDATE videos SET court_calibration_json = ? WHERE id = ?",
                (cal_json, video_id),
            )
    return _get_video_or_404(video_id)


@router.delete("/videos/{video_id}")
def api_delete_video(video_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM videos WHERE id = ?", (video_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Video nicht gefunden.")
    thumb = THUMBNAILS_DIR / f"video_{video_id}.jpg"
    if thumb.exists():
        thumb.unlink(missing_ok=True)
    return {"ok": True}


@router.get("/videos/{video_id}/stream")
@router.head("/videos/{video_id}/stream")
def api_stream_video(video_id: int, request: Request):
    video = _get_video_or_404(video_id)
    head_only = (request.method or "").upper() == "HEAD"
    return stream_video_range(request, video["file_path"], head_only=head_only)


@router.get("/videos/{video_id}/thumbnail")
def api_video_thumbnail(video_id: int):
    video = _get_video_or_404(video_id)
    thumb = THUMBNAILS_DIR / f"video_{video_id}.jpg"
    if not thumb.exists() and video.get("file_exists"):
        generate_thumbnail(video["file_path"], thumb, min(1.5, max(0.0, video["duration"] * 0.1)))
    if not thumb.exists():
        raise HTTPException(status_code=404, detail="Vorschaubild nicht verfügbar.")
    return FileResponse(str(thumb), media_type="image/jpeg")


# ---------------------------------------------------------------------------
# Clips & Self-Learning Feedback
# ---------------------------------------------------------------------------

@router.get("/videos/{video_id}/clips")
def api_list_clips(video_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.*,
                   p.name AS player_name, p.jersey_number, p.position AS player_position,
                   pl.name AS play_name,
                   COALESCE(pl.side, 'own') AS play_side,
                   COALESCE(pl.opponent_name, '') AS play_opponent_name,
                   COALESCE(pl.setup_cue, '') AS play_setup_cue
            FROM clips c
            LEFT JOIN players p ON p.id = c.player_id
            LEFT JOIN plays pl ON pl.id = c.play_id
            WHERE c.video_id = ?
            ORDER BY c.start_time ASC, c.id ASC
            """,
            (video_id,),
        ).fetchall()
    return [_hydrate_clip(r) for r in rows]


@router.post("/videos/{video_id}/clips")
def api_create_clip(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    start_t = max(0.0, _safe_float(payload.get("start_time", 0.0), 0.0, "start_time"))
    end_t = max(start_t + 0.3, _safe_float(payload.get("end_time", start_t + 5.0), start_t + 5.0, "end_time"))
    tags = payload.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]
    mode = str(payload.get("mode") or "full")
    player_id = _safe_int(payload.get("player_id"), None, "player_id") or None
    play_id = _safe_int(payload.get("play_id"), None, "play_id") or None
    shot_zone = _safe_int(payload.get("shot_zone"), None, "shot_zone")
    crop = _normalize_crop(payload.get("crop"))
    crop_json = safe_json_dumps(crop) if crop else ""
    now = utc_now_iso()

    with get_db() as conn:
        if player_id is not None and not conn.execute("SELECT id FROM players WHERE id = ?", (player_id,)).fetchone():
            raise HTTPException(status_code=400, detail="Angegebener Spieler existiert nicht.")
        if play_id is not None and not conn.execute("SELECT id FROM plays WHERE id = ?", (play_id,)).fetchone():
            raise HTTPException(status_code=400, detail="Angegebener Spielzug existiert nicht.")
        cur = conn.execute(
            """
            INSERT INTO clips
                (video_id, start_time, end_time, title, player_id, play_id, tags_json,
                 defense_system, rating, notes, shot_zone, shot_origin, shot_outcome,
                 source, ai_confidence, raw_ocr_text, confirmed, crop_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                video_id,
                round(start_t, 2),
                round(end_t, 2),
                str(payload.get("title") or "").strip(),
                player_id,
                play_id,
                safe_json_dumps(tags),
                str(payload.get("defense_system") or ""),
                str(payload.get("rating") or "neutral"),
                str(payload.get("notes") or ""),
                shot_zone,
                str(payload.get("shot_origin") or ""),
                str(payload.get("shot_outcome") or ""),
                str(payload.get("source") or "manual"),
                payload.get("ai_confidence"),
                str(payload.get("raw_ocr_text") or ""),
                1 if payload.get("confirmed", True) else 0,
                crop_json,
                now,
            ),
        )
        clip_id = cur.lastrowid
        row = conn.execute(
            """
            SELECT c.*, p.name AS player_name, p.jersey_number, p.position AS player_position, pl.name AS play_name
            FROM clips c
            LEFT JOIN players p ON p.id = c.player_id
            LEFT JOIN plays pl ON pl.id = c.play_id
            WHERE c.id = ?
            """,
            (clip_id,),
        ).fetchone()

    for tag in tags:
        record_usage(mode, "tag", str(tag))
    if play_id:
        record_usage(mode, "play", str(play_id))
        if payload.get("sync_learn_play"):
            learn_play_from_clip(video_id, int(clip_id), int(play_id))
        else:
            learn_play_from_clip_async(video_id, int(clip_id), int(play_id))

    return _hydrate_clip(row)


@router.put("/clips/{clip_id}")
def api_update_clip(clip_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Clip nicht gefunden.")

        start_t = max(0.0, _safe_float(payload.get("start_time", existing["start_time"]), float(existing["start_time"]), "start_time"))
        end_t = max(start_t + 0.3, _safe_float(payload.get("end_time", existing["end_time"]), float(existing["end_time"]), "end_time"))
        tags = payload.get("tags")
        if tags is None:
            tags = safe_json_loads(existing["tags_json"], [])
        raw_pid = payload.get("player_id", existing["player_id"])
        player_id = _safe_int(raw_pid, None, "player_id") or None
        raw_plid = payload.get("play_id", existing["play_id"])
        play_id = _safe_int(raw_plid, None, "play_id") or None
        if player_id is not None and not conn.execute("SELECT id FROM players WHERE id = ?", (player_id,)).fetchone():
            raise HTTPException(status_code=400, detail="Angegebener Spieler existiert nicht.")
        if play_id is not None and not conn.execute("SELECT id FROM plays WHERE id = ?", (play_id,)).fetchone():
            raise HTTPException(status_code=400, detail="Angegebener Spielzug existiert nicht.")

        if "crop" in payload:
            norm_crop = _normalize_crop(payload.get("crop"))
            crop_json = safe_json_dumps(norm_crop) if norm_crop else ""
        else:
            crop_json = str(existing["crop_json"] or "")

        conn.execute(
            """
            UPDATE clips
            SET start_time = ?, end_time = ?, title = ?, player_id = ?, play_id = ?,
                tags_json = ?, defense_system = ?, rating = ?, notes = ?,
                shot_zone = ?, shot_origin = ?, shot_outcome = ?, confirmed = ?, crop_json = ?
            WHERE id = ?
            """,
            (
                round(start_t, 2),
                round(end_t, 2),
                str(payload.get("title", existing["title"])),
                player_id,
                play_id,
                safe_json_dumps(tags),
                str(payload.get("defense_system", existing["defense_system"])),
                str(payload.get("rating", existing["rating"])),
                str(payload.get("notes", existing["notes"])),
                _safe_int(payload.get("shot_zone", existing["shot_zone"]), None, "shot_zone"),
                str(payload.get("shot_origin", existing["shot_origin"])),
                str(payload.get("shot_outcome", existing["shot_outcome"])),
                1 if payload.get("confirmed", bool(existing["confirmed"])) else 0,
                crop_json,
                clip_id,
            ),
        )
        row = conn.execute(
            """
            SELECT c.*, p.name AS player_name, p.jersey_number, p.position AS player_position, pl.name AS play_name
            FROM clips c
            LEFT JOIN players p ON p.id = c.player_id
            LEFT JOIN plays pl ON pl.id = c.play_id
            WHERE c.id = ?
            """,
            (clip_id,),
        ).fetchone()

    # Optional timing feedback when user trims a clip
    if payload.get("learn_timing"):
        anchor_pre = float(payload.get("pre_roll", (end_t - start_t) * 0.65))
        anchor_post = float(payload.get("post_roll", (end_t - start_t) * 0.35))
        primary_tag = tags[0] if tags else "szene"
        record_timing_feedback(str(primary_tag), anchor_pre, anchor_post)

    # Zero-AI play & setup pattern learning on save
    video_id_val = int(existing["video_id"])
    if play_id:
        if payload.get("sync_learn_play"):
            learn_play_from_clip(video_id_val, int(clip_id), int(play_id))
        else:
            learn_play_from_clip_async(video_id_val, int(clip_id), int(play_id))
    elif existing["play_id"]:
        clear_clip_play_signatures(int(clip_id))

    return _hydrate_clip(row)


@router.post("/clips/{clip_id}/feedback")
def api_clip_feedback(clip_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Confirm or correct an AI clip / OCR prediction & trim timing so DAVID 1.0 learns."""
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Clip nicht gefunden.")
        vrow = conn.execute("SELECT * FROM videos WHERE id = ?", (existing["video_id"],)).fetchone()
        video = dict(vrow) if vrow else None

        corrected_player_id = payload.get("player_id", existing["player_id"])
        corrected_number = payload.get("corrected_number")
        is_gk = False
        if corrected_player_id:
            prow = conn.execute("SELECT * FROM players WHERE id = ?", (corrected_player_id,)).fetchone()
            if prow:
                corrected_number = int(prow["jersey_number"]) if corrected_number is None else int(corrected_number)
                is_gk = str(prow["position"]).upper() == "TW"

        new_start = float(payload.get("start_time", existing["start_time"]))
        new_end = float(payload.get("end_time", existing["end_time"]))
        conn.execute(
            """
            UPDATE clips
            SET player_id = ?, start_time = ?, end_time = ?, confirmed = 1
            WHERE id = ?
            """,
            (corrected_player_id or None, round(new_start, 2), round(new_end, 2), clip_id),
        )
        updated_row = conn.execute(
            """
            SELECT c.*, p.name AS player_name, p.jersey_number, p.position AS player_position, pl.name AS play_name
            FROM clips c
            LEFT JOIN players p ON p.id = c.player_id
            LEFT JOIN plays pl ON pl.id = c.play_id
            WHERE c.id = ?
            """,
            (clip_id,),
        ).fetchone()

    learned_ocr = None
    raw_ocr = str(payload.get("raw_ocr_text") or existing["raw_ocr_text"] or "").strip()
    if corrected_number is not None and raw_ocr and video and video.get("team_id"):
        # Find optional bbox near clip start for crop saving & color learning
        bbox = payload.get("bbox")
        if bbox is None and existing["player_id"]:
            with get_db() as conn:
                trow = conn.execute(
                    "SELECT points_json FROM player_tracks WHERE video_id = ? AND player_id = ? LIMIT 1",
                    (existing["video_id"], existing["player_id"]),
                ).fetchone()
            if trow:
                pts = safe_json_loads(trow["points_json"], [])
                if pts:
                    mid = pts[len(pts) // 2]
                    bbox = {"x": mid["x"], "y": mid["y"], "w": mid["w"], "h": mid["h"]}
        learned_ocr = record_ocr_correction(
            team_id=int(video["team_id"]),
            raw_text=raw_ocr,
            corrected_number=int(corrected_number),
            video_path=video.get("file_path"),
            timestamp=new_start + (new_end - new_start) * 0.5,
            bbox=bbox,
            player_id=corrected_player_id,
            is_goalkeeper=is_gk,
        )

    learned_timing = None
    tags = safe_json_loads(existing["tags_json"], [])
    if payload.get("pre_roll") is not None or payload.get("post_roll") is not None or payload.get("learn_timing"):
        dur = max(1.0, new_end - new_start)
        pre = float(payload.get("pre_roll", dur * 0.65))
        post = float(payload.get("post_roll", dur * 0.35))
        learned_timing = record_timing_feedback(str(tags[0] if tags else "szene"), pre, post)

    return {
        "clip": _hydrate_clip(updated_row),
        "learned_ocr": learned_ocr,
        "learned_timing": learned_timing,
    }


@router.delete("/clips/{clip_id}")
def api_delete_clip(clip_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Clip nicht gefunden.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Drawings, Markers & Player Tracks
# ---------------------------------------------------------------------------

@router.get("/videos/{video_id}/drawings")
def api_list_drawings(video_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM drawings WHERE video_id = ? ORDER BY timestamp ASC, id ASC",
            (video_id,),
        ).fetchall()
    return [_hydrate_drawing(r) for r in rows]


@router.post("/videos/{video_id}/drawings")
def api_create_drawing(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    now = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO drawings (clip_id, video_id, tool, color, stroke_width, timestamp, duration, freeze_duration, data_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.get("clip_id") or None,
                video_id,
                str(payload.get("tool") or "arrow"),
                str(payload.get("color") or "#f59e0b"),
                _safe_float(payload.get("stroke_width", 4.0), 4.0, "stroke_width"),
                _safe_float(payload.get("timestamp", 0.0), 0.0, "timestamp"),
                _safe_float(payload.get("duration", 3.0), 3.0, "duration"),
                _safe_float(payload.get("freeze_duration", 0.0), 0.0, "freeze_duration"),
                safe_json_dumps(payload.get("data") or {}),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM drawings WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _hydrate_drawing(row)


@router.put("/drawings/{drawing_id}")
def api_update_drawing(drawing_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM drawings WHERE id = ?", (drawing_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Zeichnung nicht gefunden.")
        new_data = payload.get("data")
        data_json = safe_json_dumps(new_data) if new_data is not None else existing["data_json"]
        conn.execute(
            """
            UPDATE drawings
            SET clip_id = ?, color = ?, stroke_width = ?, timestamp = ?, duration = ?, freeze_duration = ?, data_json = ?
            WHERE id = ?
            """,
            (
                payload.get("clip_id", existing["clip_id"]),
                str(payload.get("color", existing["color"])),
                _safe_float(payload.get("stroke_width", existing["stroke_width"]), float(existing["stroke_width"]), "stroke_width"),
                _safe_float(payload.get("timestamp", existing["timestamp"]), float(existing["timestamp"]), "timestamp"),
                _safe_float(payload.get("duration", existing["duration"]), float(existing["duration"]), "duration"),
                _safe_float(payload.get("freeze_duration", existing["freeze_duration"]), float(existing["freeze_duration"]), "freeze_duration"),
                data_json,
                drawing_id,
            ),
        )
        row = conn.execute("SELECT * FROM drawings WHERE id = ?", (drawing_id,)).fetchone()
    return _hydrate_drawing(row)


@router.delete("/drawings/{drawing_id}")
def api_delete_drawing(drawing_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM drawings WHERE id = ?", (drawing_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Zeichnung nicht gefunden.")
    return {"ok": True}


@router.get("/videos/{video_id}/markers")
def api_list_markers(video_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM markers WHERE video_id = ? ORDER BY timestamp ASC",
            (video_id,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["meta"] = safe_json_loads(d.pop("meta_json", "{}"), {})
        out.append(d)
    return out


@router.delete("/videos/{video_id}/markers")
def api_clear_markers(video_id: int) -> dict[str, Any]:
    with get_db() as conn:
        conn.execute("DELETE FROM markers WHERE video_id = ?", (video_id,))
    return {"ok": True}


@router.get("/videos/{video_id}/tracks")
def api_list_tracks(video_id: int) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT pt.*, p.name AS player_name, p.jersey_number
            FROM player_tracks pt
            LEFT JOIN players p ON p.id = pt.player_id
            WHERE pt.video_id = ?
            ORDER BY pt.confidence DESC, pt.track_id ASC
            """,
            (video_id,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["points"] = safe_json_loads(d.pop("points_json", "[]"), [])
        out.append(d)
    return out


# ---------------------------------------------------------------------------
# Matchday Lineup (jersey overrides & duplicates) & On-Court Stints
# ---------------------------------------------------------------------------

def _build_video_lineup_payload(conn: Any, video: dict[str, Any]) -> dict[str, Any]:
    video_id = int(video["id"])
    team_id = int(video["team_id"]) if video.get("team_id") is not None else None
    team_name = str(video.get("team_name") or "")

    entries_by_pid: dict[int, dict[str, Any]] = {}
    has_memberships = _table_exists(conn, "player_team_memberships")
    has_lineup = _table_exists(conn, "video_lineup")

    if team_id is not None:
        if has_memberships:
            rows = conn.execute(
                """
                SELECT p.id, p.name, p.position, p.handedness, p.team_id, p.jersey_number AS player_jersey,
                       pt.name AS player_team_name,
                       m.jersey_number AS mem_jersey, m.position AS mem_position
                FROM players p
                LEFT JOIN teams pt ON pt.id = p.team_id
                LEFT JOIN player_team_memberships m ON m.player_id = p.id AND m.team_id = ?
                WHERE p.team_id = ? OR m.team_id = ?
                ORDER BY COALESCE(m.jersey_number, p.jersey_number) ASC, p.name ASC
                """,
                (team_id, team_id, team_id),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT p.id, p.name, p.position, p.handedness, p.team_id, p.jersey_number AS player_jersey,
                       pt.name AS player_team_name,
                       NULL AS mem_jersey, NULL AS mem_position
                FROM players p
                LEFT JOIN teams pt ON pt.id = p.team_id
                WHERE p.team_id = ?
                ORDER BY p.jersey_number ASC, p.name ASC
                """,
                (team_id,),
            ).fetchall()
        for r in rows:
            pid = int(r["id"])
            default_num = int(r["mem_jersey"]) if r["mem_jersey"] is not None else int(r["player_jersey"])
            entries_by_pid[pid] = {
                "player_id": pid,
                "name": str(r["name"]),
                "position": str(r["mem_position"] or r["position"] or ""),
                "handedness": str(r["handedness"] or ""),
                "team_id": int(r["team_id"]) if r["team_id"] is not None else None,
                "team_name": str(r["player_team_name"] or ""),
                "is_guest": False,
                "default_jersey_number": default_num,
                "effective_jersey_number": default_num,
                "jersey_number": default_num,
                "is_overridden": False,
                "played": True,
                "notes": "",
            }

    if has_lineup:
        lrows = conn.execute(
            """
            SELECT l.*, p.name, p.position, p.handedness, p.team_id AS primary_team_id,
                   p.jersey_number AS player_jersey, pt.name AS player_team_name
            FROM video_lineup l
            JOIN players p ON p.id = l.player_id
            LEFT JOIN teams pt ON pt.id = p.team_id
            WHERE l.video_id = ?
            ORDER BY l.jersey_number ASC, p.name ASC
            """,
            (video_id,),
        ).fetchall()
        for lr in lrows:
            pid = int(lr["player_id"])
            eff_num = int(lr["jersey_number"])
            played = bool(lr["played"])
            notes = str(lr["notes"] or "")
            if pid in entries_by_pid:
                item = entries_by_pid[pid]
                item["effective_jersey_number"] = eff_num
                item["jersey_number"] = eff_num
                item["is_overridden"] = eff_num != int(item["default_jersey_number"])
                item["played"] = played
                item["notes"] = notes
            else:
                def_num = int(lr["player_jersey"])
                entries_by_pid[pid] = {
                    "player_id": pid,
                    "name": str(lr["name"]),
                    "position": str(lr["position"] or ""),
                    "handedness": str(lr["handedness"] or ""),
                    "team_id": int(lr["primary_team_id"]) if lr["primary_team_id"] is not None else None,
                    "team_name": str(lr["player_team_name"] or ""),
                    "is_guest": True,
                    "default_jersey_number": def_num,
                    "effective_jersey_number": eff_num,
                    "jersey_number": eff_num,
                    "is_overridden": eff_num != def_num,
                    "played": played,
                    "notes": notes,
                }

    entries = sorted(
        entries_by_pid.values(),
        key=lambda e: (0 if e["played"] else 1, e["effective_jersey_number"], e["name"]),
    )

    by_num: dict[int, list[dict[str, Any]]] = {}
    for e in entries:
        if not e["played"]:
            continue
        by_num.setdefault(int(e["effective_jersey_number"]), []).append(e)
    duplicate_numbers = [
        {
            "jersey_number": num,
            "player_ids": [p["player_id"] for p in group],
            "player_names": [p["name"] for p in group],
        }
        for num, group in sorted(by_num.items())
        if len(group) > 1
    ]

    return {
        "video_id": video_id,
        "team_id": team_id,
        "team_name": team_name,
        "entries": entries,
        "duplicate_numbers": duplicate_numbers,
    }


@router.get("/videos/{video_id}/lineup")
def api_get_video_lineup(video_id: int) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    with get_db() as conn:
        return _build_video_lineup_payload(conn, video)


@router.put("/videos/{video_id}/lineup")
def api_save_video_lineup(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    raw_entries = payload.get("entries")
    if not isinstance(raw_entries, list):
        raise HTTPException(status_code=400, detail="'entries' muss eine Liste sein.")
    now = utc_now_iso()
    video_team_id = int(video["team_id"]) if video.get("team_id") is not None else None

    with get_db() as conn:
        for idx, item in enumerate(raw_entries):
            if not isinstance(item, dict):
                raise HTTPException(status_code=400, detail=f"Ungültiger Eintrag an Position {idx}.")
            pid = _safe_int(item.get("player_id"), None, "player_id")
            jersey = _safe_int(item.get("jersey_number"), None, "jersey_number")
            if pid is None:
                raise HTTPException(status_code=400, detail="player_id ist für jeden Eintrag erforderlich.")
            if jersey is None or not (0 <= jersey <= 99):
                raise HTTPException(status_code=400, detail="jersey_number muss zwischen 0 und 99 liegen.")
            prow = conn.execute("SELECT id, team_id FROM players WHERE id = ?", (pid,)).fetchone()
            if not prow:
                raise HTTPException(status_code=404, detail=f"Spieler #{pid} nicht gefunden.")
            played = 1 if item.get("played", True) else 0
            notes = str(item.get("notes") or "").strip()
            conn.execute(
                """
                INSERT INTO video_lineup (video_id, player_id, jersey_number, team_id, played, notes, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(video_id, player_id) DO UPDATE SET
                    jersey_number = excluded.jersey_number,
                    team_id = excluded.team_id,
                    played = excluded.played,
                    notes = excluded.notes
                """,
                (video_id, pid, jersey, video_team_id or prow["team_id"], played, notes, now),
            )
        return _build_video_lineup_payload(conn, video)


def _build_video_stints_payload(conn: Any, video: dict[str, Any]) -> dict[str, Any]:
    video_id = int(video["id"])
    team_id = int(video["team_id"]) if video.get("team_id") is not None else None
    if not _table_exists(conn, "player_stints"):
        return {"video_id": video_id, "stints": [], "active_player_ids": [], "on_court_count": 0}

    rows = conn.execute(
        """
        SELECT s.*, p.name AS player_name, p.jersey_number AS default_jersey, p.position AS player_position
        FROM player_stints s
        LEFT JOIN players p ON p.id = s.player_id
        WHERE s.video_id = ?
        ORDER BY s.start_time ASC, s.id ASC
        """,
        (video_id,),
    ).fetchall()

    lineup_map: dict[int, int] = {}
    if _table_exists(conn, "video_lineup"):
        for lr in conn.execute("SELECT player_id, jersey_number FROM video_lineup WHERE video_id = ?", (video_id,)).fetchall():
            lineup_map[int(lr["player_id"])] = int(lr["jersey_number"])

    mem_map: dict[int, int] = {}
    if team_id is not None and _table_exists(conn, "player_team_memberships"):
        for mr in conn.execute("SELECT player_id, jersey_number FROM player_team_memberships WHERE team_id = ?", (team_id,)).fetchall():
            mem_map[int(mr["player_id"])] = int(mr["jersey_number"])

    stints: list[dict[str, Any]] = []
    active_ids: list[int] = []
    seen_active: set[int] = set()
    for r in rows:
        pid = int(r["player_id"])
        jersey = lineup_map.get(pid, mem_map.get(pid, int(r["default_jersey"] or 0)))
        end_val = float(r["end_time"]) if r["end_time"] is not None else None
        if end_val is None and pid not in seen_active:
            active_ids.append(pid)
            seen_active.add(pid)
        stints.append(
            {
                "id": int(r["id"]),
                "video_id": int(r["video_id"]),
                "player_id": pid,
                "player_name": str(r["player_name"] or f"Spieler #{pid}"),
                "jersey_number": int(jersey),
                "player_position": str(r["player_position"] or ""),
                "start_time": float(r["start_time"]),
                "end_time": end_val,
                "source": str(r["source"] or "manual"),
                "created_at": str(r["created_at"] or ""),
            }
        )
    return {
        "video_id": video_id,
        "stints": stints,
        "active_player_ids": active_ids,
        "on_court_count": len(active_ids),
    }


@router.get("/videos/{video_id}/stints")
def api_list_stints(video_id: int) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    with get_db() as conn:
        return _build_video_stints_payload(conn, video)


@router.post("/videos/{video_id}/stints")
def api_create_stint(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    pid = _safe_int(payload.get("player_id"), None, "player_id")
    if pid is None:
        raise HTTPException(status_code=400, detail="player_id ist erforderlich.")
    start_t = max(0.0, _safe_float(payload.get("start_time", 0.0), 0.0, "start_time"))
    raw_end = payload.get("end_time")
    end_t = max(start_t, _safe_float(raw_end, start_t, "end_time")) if raw_end not in (None, "") else None
    source = str(payload.get("source") or "manual").strip() or "manual"
    now = utc_now_iso()

    with get_db() as conn:
        prow = conn.execute("SELECT id, name, jersey_number FROM players WHERE id = ?", (pid,)).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        cur = conn.execute(
            """
            INSERT INTO player_stints (video_id, player_id, start_time, end_time, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (video_id, pid, round(start_t, 2), round(end_t, 2) if end_t is not None else None, source, now),
        )
        row = conn.execute("SELECT * FROM player_stints WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {
        "id": int(row["id"]),
        "video_id": int(row["video_id"]),
        "player_id": int(row["player_id"]),
        "player_name": str(prow["name"]),
        "jersey_number": int(prow["jersey_number"]),
        "start_time": float(row["start_time"]),
        "end_time": float(row["end_time"]) if row["end_time"] is not None else None,
        "source": str(row["source"]),
        "created_at": str(row["created_at"]),
    }


@router.post("/videos/{video_id}/stints/toggle")
def api_toggle_stint(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    pid = _safe_int(payload.get("player_id"), None, "player_id")
    if pid is None:
        raise HTTPException(status_code=400, detail="player_id ist erforderlich.")
    ts = max(0.0, round(_safe_float(payload.get("timestamp", 0.0), 0.0, "timestamp"), 2))
    now = utc_now_iso()

    with get_db() as conn:
        prow = conn.execute("SELECT id, name, jersey_number FROM players WHERE id = ?", (pid,)).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
        open_row = conn.execute(
            """
            SELECT * FROM player_stints
            WHERE video_id = ? AND player_id = ? AND end_time IS NULL
            ORDER BY start_time DESC, id DESC
            LIMIT 1
            """,
            (video_id, pid),
        ).fetchone()

        if open_row:
            close_t = round(max(float(open_row["start_time"]), ts), 2)
            conn.execute(
                "UPDATE player_stints SET end_time = ? WHERE id = ?",
                (close_t, int(open_row["id"])),
            )
            stint_row = conn.execute("SELECT * FROM player_stints WHERE id = ?", (int(open_row["id"]),)).fetchone()
            action = "closed"
        else:
            cur = conn.execute(
                """
                INSERT INTO player_stints (video_id, player_id, start_time, end_time, source, created_at)
                VALUES (?, ?, ?, NULL, 'manual', ?)
                """,
                (video_id, pid, ts, now),
            )
            stint_row = conn.execute("SELECT * FROM player_stints WHERE id = ?", (int(cur.lastrowid),)).fetchone()
            action = "opened"

        state = _build_video_stints_payload(conn, video)

    stint_out = {
        "id": int(stint_row["id"]),
        "video_id": int(stint_row["video_id"]),
        "player_id": int(stint_row["player_id"]),
        "player_name": str(prow["name"]),
        "jersey_number": int(prow["jersey_number"]),
        "start_time": float(stint_row["start_time"]),
        "end_time": float(stint_row["end_time"]) if stint_row["end_time"] is not None else None,
        "source": str(stint_row["source"]),
        "created_at": str(stint_row["created_at"]),
    }
    return {
        "action": action,
        "stint": stint_out,
        "active_player_ids": state["active_player_ids"],
        "on_court_count": state["on_court_count"],
    }


@router.delete("/stints/{stint_id}")
def api_delete_stint(stint_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM player_stints WHERE id = ?", (stint_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Einsatzzeit nicht gefunden.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Analysis, Jobs & Export
# ---------------------------------------------------------------------------

@router.get("/analyzer/capabilities")
def api_capabilities() -> dict[str, Any]:
    caps = get_ai_capabilities()
    caps["engine_version"] = ANALYSIS_ENGINE_VERSION
    caps["engine_changelog"] = ANALYSIS_ENGINE_CHANGELOG
    return caps


@router.post("/analyzer/install-stage-b")
def api_install_stage_b() -> dict[str, Any]:
    caps = get_ai_capabilities()
    if caps.get("stage_b_ready") and caps.get("ocr_ready"):
        return {"already_ready": True, "job_id": None, "capabilities": caps}
    job_id = start_stage_b_install_job()
    return {"already_ready": False, "job_id": job_id, "capabilities": caps}


@router.post("/videos/{video_id}/analyze")
def api_start_analyze(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=404, detail=f"Videodatei nicht gefunden: {video.get('file_path')}")

    existing = find_active_job("analyze", video_id=video_id)
    if existing:
        return {
            "job_id": existing["id"],
            "quick_job_id": existing["id"] if existing.get("phase") == "quick" else None,
            "deep_job_id": existing.get("linked_job_id") or (existing["id"] if existing.get("phase") == "deep" else None),
            "two_phase": bool(existing.get("linked_job_id")),
            "cpu_profile": existing.get("cpu_profile", "balanced"),
            "already_running": True,
        }

    _assert_disk_space(DATA_DIR, min_free_mb=100.0)
    ai_cfg = get_settings()["ai"]
    data = payload or {}

    if "stage_a" in data or "stage_b" in data:
        run_stage_a = bool(data.get("stage_a", True))
        run_stage_b = bool(data.get("stage_b", False))
        two_phase = bool(data.get("two_phase", True))
    else:
        def_mode = str(ai_cfg.get("default_analyze_mode") or "two_phase").lower()
        if def_mode == "quick" or def_mode == "stage_a":
            run_stage_a, run_stage_b, two_phase = True, False, False
        elif def_mode == "deep" or def_mode == "stage_b":
            run_stage_a, run_stage_b, two_phase = False, True, False
        else:
            run_stage_a, run_stage_b, two_phase = True, True, bool(data.get("two_phase", True))

    if not run_stage_a and not run_stage_b:
        raise HTTPException(status_code=400, detail="Bitte wähle mindestens Stufe A oder Stufe B.")

    cpu_profile = str(data.get("cpu_profile") or ai_cfg.get("cpu_profile") or "balanced").strip().lower()
    if cpu_profile not in ("eco", "balanced", "fast"):
        cpu_profile = "balanced"

    sample_fps = float(data["sample_fps"]) if data.get("sample_fps") is not None else float(ai_cfg.get("sample_fps", 2.0))
    raw_imgsz = data.get("yolo_imgsz", ai_cfg.get("yolo_imgsz"))
    yolo_imgsz = int(raw_imgsz) if raw_imgsz in (384, 480, 640) else None
    quick_stage_a = bool(data["quick_stage_a"]) if "quick_stage_a" in data else bool(ai_cfg.get("quick_stage_a", False))
    create_clips = bool(data["create_clips"]) if "create_clips" in data else bool(ai_cfg.get("create_clips", True))

    raw_target_jersey = data.get("target_jersey_number")
    target_jersey_number: Optional[int] = None
    if raw_target_jersey not in (None, ""):
        tj_int = _safe_int(raw_target_jersey, None, "target_jersey_number")
        if tj_int is not None:
            if not (0 <= tj_int <= 99):
                raise HTTPException(status_code=400, detail="target_jersey_number muss zwischen 0 und 99 liegen.")
            target_jersey_number = tj_int

    req_scope = (
        "target_players"
        if (data.get("target_player_id") or target_jersey_number is not None)
        else ("full_index" if run_stage_b else "quick")
    )
    force_reanalyze = bool(data.get("force_reanalyze", False))
    guard = evaluate_reanalysis_guard(
        video,
        requested_scope=req_scope,
        want_stage_a=run_stage_a,
        want_stage_b=run_stage_b,
        force=force_reanalyze,
    )
    if not guard["allowed"]:
        return {
            "skipped_up_to_date": True,
            "already_up_to_date": True,
            "guard": guard,
            "message": f"Video wurde bereits mit der aktuellen Erkennung (v{ANALYSIS_ENGINE_VERSION}) analysiert.",
        }

    started = start_analysis_job(
        video=video,
        run_stage_a=run_stage_a,
        run_stage_b=run_stage_b,
        sample_fps=sample_fps,
        target_player_id=data.get("target_player_id") or None,
        max_minutes=data.get("max_minutes") or None,
        create_clips=create_clips,
        cpu_profile=cpu_profile,
        two_phase=two_phase,
        quick_stage_a=quick_stage_a,
        yolo_imgsz=yolo_imgsz,
        target_jersey_number=target_jersey_number,
    )
    return started


@router.get("/jobs")
def api_list_jobs(limit: int = Query(20, ge=1, le=100)) -> list[dict[str, Any]]:
    return list_jobs(limit=limit)


@router.get("/jobs/{job_id}")
def api_get_job(job_id: str) -> dict[str, Any]:
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Auftrag nicht gefunden.")
    return job


@router.post("/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str) -> dict[str, Any]:
    if not cancel_job(job_id):
        raise HTTPException(status_code=404, detail="Auftrag nicht gefunden.")
    return {"ok": True}


@router.post("/videos/{video_id}/export")
def api_start_export(video_id: int, request: Request, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=404, detail=f"Videodatei nicht gefunden: {video.get('file_path')}")
    clip_ids = payload.get("clip_ids")

    with get_db() as conn:
        if isinstance(clip_ids, list) and clip_ids:
            placeholders = ",".join("?" for _ in clip_ids)
            crows = conn.execute(
                f"""
                SELECT c.*, p.name AS player_name, p.jersey_number, pl.name AS play_name
                FROM clips c
                LEFT JOIN players p ON p.id = c.player_id
                LEFT JOIN plays pl ON pl.id = c.play_id
                WHERE c.video_id = ? AND c.id IN ({placeholders})
                ORDER BY c.start_time ASC, c.id ASC
                """,
                [video_id, *[int(i) for i in clip_ids]],
            ).fetchall()
        else:
            crows = conn.execute(
                """
                SELECT c.*, p.name AS player_name, p.jersey_number, pl.name AS play_name
                FROM clips c
                LEFT JOIN players p ON p.id = c.player_id
                LEFT JOIN plays pl ON pl.id = c.play_id
                WHERE c.video_id = ?
                ORDER BY c.start_time ASC, c.id ASC
                """,
                (video_id,),
            ).fetchall()

        clips = [_hydrate_clip(r) for r in crows]
        if not clips:
            raise HTTPException(status_code=400, detail="Keine Clips zum Exportieren vorhanden.")

        drows = conn.execute("SELECT * FROM drawings WHERE video_id = ?", (video_id,)).fetchall()
        all_drawings = [_hydrate_drawing(r) for r in drows]

    drawings_by_clip: dict[int, list[dict[str, Any]]] = {}
    for c in clips:
        cid = int(c["id"])
        cs, ce = float(c["start_time"]), float(c["end_time"])
        matched = [
            d
            for d in all_drawings
            if d.get("clip_id") == cid or (d.get("clip_id") is None and cs - 0.5 <= float(d["timestamp"]) <= ce + 0.5)
        ]
        drawings_by_clip[cid] = matched

    existing_exp = find_active_job("export", video_id=video_id)
    if existing_exp:
        return {"job_id": existing_exp["id"], "already_running": True}
    _assert_disk_space(EXPORTS_DIR, min_free_mb=200.0)

    cfg = get_settings()
    exp_cfg = cfg["export"]
    ai_cfg = cfg["ai"]
    export_opts = dict(payload or {})
    export_opts["mode"] = str(export_opts.get("mode") or exp_cfg.get("mode") or "highlight_reel")
    export_opts["max_height"] = _safe_int(export_opts.get("max_height", exp_cfg.get("max_height", 720)), 720, "max_height") or 720
    export_opts["cpu_profile"] = str(export_opts.get("cpu_profile") or ai_cfg.get("cpu_profile") or "balanced")
    export_opts["include_hud"] = bool(export_opts["include_hud"]) if "include_hud" in export_opts else bool(exp_cfg.get("include_hud", True))
    export_opts["include_drawings"] = bool(export_opts["include_drawings"]) if "include_drawings" in export_opts else bool(exp_cfg.get("include_drawings", True))
    export_opts["include_freeze"] = bool(export_opts["include_freeze"]) if "include_freeze" in export_opts else bool(exp_cfg.get("include_freeze", True))
    export_opts["apply_clip_crop"] = bool(export_opts["apply_clip_crop"]) if "apply_clip_crop" in export_opts else bool(exp_cfg.get("apply_clip_crop", True))
    export_opts["lang"] = resolve_request_lang(request, export_opts.get("lang") or cfg.get("defaults", {}).get("language"))

    if export_opts.get("mode") == "instagram_reel":
        merged_tpl: dict[str, Any] = {}
        raw_tid = export_opts.get("template_id")
        if raw_tid not in (None, "", 0, "0"):
            tid = _safe_int(raw_tid, None, "template_id")
            with get_db() as conn:
                trow = conn.execute("SELECT * FROM social_templates WHERE id = ?", (tid,)).fetchone()
                if trow:
                    merged_tpl = _hydrate_social_template(trow)
        else:
            with get_db() as conn:
                vid_tid = video.get("team_id")
                trow = None
                if vid_tid:
                    trow = conn.execute(
                        "SELECT * FROM social_templates WHERE is_default = 1 AND team_id = ? ORDER BY id ASC LIMIT 1",
                        (int(vid_tid),),
                    ).fetchone()
                if not trow:
                    trow = conn.execute(
                        "SELECT * FROM social_templates WHERE is_default = 1 ORDER BY id ASC LIMIT 1"
                    ).fetchone()
                if trow:
                    merged_tpl = _hydrate_social_template(trow)
        if isinstance(export_opts.get("template"), dict):
            merged_tpl.update(export_opts["template"])
        export_opts["template"] = merged_tpl

    job_id = start_export_job(video, clips, drawings_by_clip, export_opts)
    return {"job_id": job_id}


@router.get("/exports/{filename}")
def api_download_export(filename: str):
    safe_name = Path(filename).name
    target = EXPORTS_DIR / safe_name
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Exportdatei nicht gefunden.")
    media = "application/zip" if target.suffix.lower() == ".zip" else "video/mp4"
    return FileResponse(str(target), media_type=media, filename=safe_name)


@router.get("/training-samples/{filename}")
def api_get_training_sample(filename: str):
    safe_name = Path(filename).name
    if not safe_name or safe_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Ungültiger Dateiname.")
    base_dir = TRAINING_SAMPLES_DIR.resolve()
    target = (base_dir / safe_name).resolve()
    if base_dir not in target.parents:
        raise HTTPException(status_code=400, detail="Ungültiger Dateipfad.")
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Crop-Bild nicht gefunden.")
    ext = target.suffix.lower()
    if ext == ".gif":
        media = "image/gif"
    elif ext in (".jpg", ".jpeg"):
        media = "image/jpeg"
    else:
        media = "image/png"
    return FileResponse(str(target), media_type=media)


# ---------------------------------------------------------------------------
# Unknown / New Player Candidates (Stage B OCR + Manual)
# ---------------------------------------------------------------------------

def _get_unknown_candidate_row(conn: Any, candidate_id: int) -> Any:
    return conn.execute(
        """
        SELECT u.*, p.name AS resolved_player_name, p.jersey_number AS resolved_player_number
        FROM unknown_player_candidates u
        LEFT JOIN players p ON p.id = u.resolved_player_id
        WHERE u.id = ?
        """,
        (candidate_id,),
    ).fetchone()


@router.get("/videos/{video_id}/unknown-players")
def api_list_unknown_players(
    video_id: int,
    status: Optional[str] = Query(None),
) -> list[dict[str, Any]]:
    video = _get_video_or_404(video_id)
    with get_db() as conn:
        team_players = _load_team_players_for_suggestions(conn, video.get("team_id"), video_id)
        if status and status != "all":
            rows = conn.execute(
                """
                SELECT u.*, p.name AS resolved_player_name, p.jersey_number AS resolved_player_number
                FROM unknown_player_candidates u
                LEFT JOIN players p ON p.id = u.resolved_player_id
                WHERE u.video_id = ? AND u.status = ?
                ORDER BY u.occurrences DESC, u.confidence DESC, u.id ASC
                """,
                (video_id, status),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT u.*, p.name AS resolved_player_name, p.jersey_number AS resolved_player_number
                FROM unknown_player_candidates u
                LEFT JOIN players p ON p.id = u.resolved_player_id
                WHERE u.video_id = ?
                ORDER BY
                    CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END,
                    u.occurrences DESC,
                    u.confidence DESC,
                    u.id ASC
                """,
                (video_id,),
            ).fetchall()
    return [_hydrate_unknown_candidate(r, team_players=team_players) for r in rows]


@router.post("/videos/{video_id}/unknown-players")
def api_create_unknown_player(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    raw_num = payload.get("detected_number")
    if raw_num is None:
        raise HTTPException(status_code=400, detail="detected_number ist erforderlich.")
    try:
        detected_number = int(raw_num)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="detected_number muss eine ganze Zahl sein.")
    if not (0 <= detected_number <= 99):
        raise HTTPException(status_code=400, detail="detected_number muss zwischen 0 und 99 liegen.")

    team_id = payload.get("team_id", video.get("team_id"))
    if team_id in ("", 0, "0"):
        team_id = None
    raw_ocr = str(payload.get("raw_ocr") or str(detected_number)).strip()
    occurrences = max(1, int(payload.get("occurrences") or 1))
    first_seen = max(0.0, float(payload.get("first_seen") or 0.0))
    last_seen = max(first_seen, float(payload.get("last_seen") if payload.get("last_seen") is not None else first_seen))
    confidence = max(0.0, min(1.0, float(payload.get("confidence") if payload.get("confidence") is not None else 0.75)))
    sample_image_path = str(payload.get("sample_image_path") or "").strip()
    preview_gif_path = str(payload.get("preview_gif_path") or "").strip()
    track_id = _safe_int(payload.get("track_id"), None, "track_id")
    jersey_color_hex = str(payload.get("jersey_color_hex") or "").strip()
    team_color_dist = max(0.0, _safe_float(payload.get("team_color_dist", 0.0), 0.0, "team_color_dist"))
    now = utc_now_iso()

    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO unknown_player_candidates
                (video_id, team_id, detected_number, raw_ocr, occurrences,
                 first_seen, last_seen, confidence, sample_image_path,
                 preview_gif_path, track_id, jersey_color_hex, team_color_dist,
                 status, resolved_player_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)
            """,
            (
                video_id,
                team_id,
                detected_number,
                raw_ocr,
                occurrences,
                first_seen,
                last_seen,
                round(confidence, 3),
                sample_image_path,
                preview_gif_path,
                track_id,
                jersey_color_hex,
                round(team_color_dist, 3),
                now,
            ),
        )
        row = _get_unknown_candidate_row(conn, int(cur.lastrowid))
        team_players = _load_team_players_for_suggestions(conn, team_id, video_id)
    return _hydrate_unknown_candidate(row, team_players=team_players)


@router.post("/unknown-players/{candidate_id}/generate-gif")
def api_generate_unknown_player_gif(
    candidate_id: int,
    payload: dict[str, Any] = Body(default={}),
) -> dict[str, Any]:
    """Generate an on-demand 6-frame motion GIF for an unknown player candidate (runs FFmpeg outside DB lock)."""
    force = bool((payload or {}).get("force", False))
    bbox: Optional[dict[str, float]] = None
    best_track_points: Optional[list[dict[str, Any]]] = None

    with get_db() as conn:
        cand = _get_unknown_candidate_row(conn, candidate_id)
        if not cand:
            raise HTTPException(status_code=404, detail="Kandidat nicht gefunden.")
        video_row = conn.execute("SELECT * FROM videos WHERE id = ?", (cand["video_id"],)).fetchone()
        if not video_row:
            raise HTTPException(status_code=404, detail="Video zum Kandidaten nicht gefunden.")
        video_id = int(video_row["id"])
        team_id = cand["team_id"] or video_row["team_id"]
        file_path = str(video_row["file_path"] or "").strip()
        first_seen = float(cand["first_seen"] or 0.0)
        detected_num = int(cand["detected_number"]) if cand["detected_number"] is not None else 0
        cand_track_id = int(cand["track_id"]) if cand["track_id"] is not None else None
        existing_gif = str(cand["preview_gif_path"] or "").strip()
        team_players = _load_team_players_for_suggestions(conn, team_id, video_id)

        if not force and existing_gif and "_box_" in Path(existing_gif).name:
            ep = Path(existing_gif)
            if ep.exists() and ep.is_file() and ep.stat().st_size > 0:
                return _hydrate_unknown_candidate(cand, team_players=team_players)

        # Look for best matching bbox & track points in player_tracks near first_seen
        trows = conn.execute(
            """
            SELECT track_id, predicted_number, team_label, points_json
            FROM player_tracks
            WHERE video_id = ?
            """,
            (video_id,),
        ).fetchall()
        best_priority = 99
        best_dt = 999999.0
        for tr in trows:
            pts = safe_json_loads(tr["points_json"], [])
            if not isinstance(pts, list) or not pts:
                continue
            prio = 3
            if cand_track_id is not None and int(tr["track_id"]) == cand_track_id:
                prio = 0
            elif tr["predicted_number"] is not None and int(tr["predicted_number"]) == detected_num:
                prio = 1
            elif str(tr["team_label"] or "") in ("own_field", "own_gk"):
                prio = 2
            for pt in pts:
                try:
                    dt = abs(float(pt.get("t", 0.0)) - first_seen)
                except (ValueError, TypeError):
                    continue
                if prio == 0 or dt <= 1.5:
                    if prio < best_priority or (prio == best_priority and dt < best_dt):
                        best_priority = prio
                        best_dt = dt
                        bbox = {
                            "x": float(pt.get("x", 0.0)),
                            "y": float(pt.get("y", 0.0)),
                            "w": float(pt.get("w", 0.1)),
                            "h": float(pt.get("h", 0.2)),
                        }
                        best_track_points = pts

    if not file_path or not Path(file_path).exists():
        raise HTTPException(status_code=400, detail="Videodatei ist lokal nicht verfügbar.")

    TRAINING_SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    out_gif_path = TRAINING_SAMPLES_DIR / f"unk_gif_box_v{video_id}_n{detected_num}_{int(time.time() * 1000)}.gif"
    generated = generate_player_preview_gif(
        video_path=file_path,
        timestamp=first_seen,
        out_gif_path=out_gif_path,
        bbox=bbox,
        num_frames=6,
        span_s=1.4,
        size=(180, 240),
        track_points=best_track_points,
        draw_box=True,
    )
    if generated is None:
        raise HTTPException(status_code=500, detail="6-Bilder-GIF konnte nicht erzeugt werden.")

    with get_db() as conn:
        conn.execute(
            "UPDATE unknown_player_candidates SET preview_gif_path = ? WHERE id = ?",
            (str(generated), candidate_id),
        )
        updated_row = _get_unknown_candidate_row(conn, candidate_id)

    # Clean up old legacy GIF file if replaced inside TRAINING_SAMPLES_DIR
    if existing_gif:
        try:
            old_p = Path(existing_gif).resolve()
            new_p = Path(generated).resolve()
            base_dir = TRAINING_SAMPLES_DIR.resolve()
            if old_p != new_p and base_dir in old_p.parents and old_p.is_file():
                old_p.unlink(missing_ok=True)
        except Exception:
            pass

    return _hydrate_unknown_candidate(updated_row, team_players=team_players)


@router.post("/videos/{video_id}/unknown-players/bulk-resolve")
def api_bulk_resolve_unknown_players(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    action = str(payload.get("action") or "").strip().lower()
    if action not in ("ignore_single_hits", "ignore_likely_opponents", "ignore_ids"):
        raise HTTPException(
            status_code=400,
            detail="Ungültige Aktion. Erlaubt: 'ignore_single_hits', 'ignore_likely_opponents', 'ignore_ids'.",
        )

    resolved_count = 0
    with get_db() as conn:
        if action == "ignore_single_hits":
            max_occ = max(1, _safe_int(payload.get("max_occurrences"), 1, "max_occurrences") or 1)
            cur = conn.execute(
                """
                UPDATE unknown_player_candidates
                SET status = 'ignored', resolved_player_id = NULL
                WHERE video_id = ? AND status = 'pending' AND occurrences <= ?
                """,
                (video_id, max_occ),
            )
            resolved_count = int(cur.rowcount)
        elif action == "ignore_likely_opponents":
            cur = conn.execute(
                """
                UPDATE unknown_player_candidates
                SET status = 'ignored', resolved_player_id = NULL
                WHERE video_id = ? AND status = 'pending' AND COALESCE(team_color_dist, 0.0) >= 0.28
                """,
                (video_id,),
            )
            resolved_count = int(cur.rowcount)
        elif action == "ignore_ids":
            raw_ids = payload.get("candidate_ids") or []
            if not isinstance(raw_ids, list):
                raise HTTPException(status_code=400, detail="candidate_ids muss eine Liste sein.")
            ids = [_safe_int(x, None, "candidate_ids") for x in raw_ids if x not in (None, "")]
            ids = [int(i) for i in ids if i is not None]
            if ids:
                ph = ",".join("?" for _ in ids)
                cur = conn.execute(
                    f"""
                    UPDATE unknown_player_candidates
                    SET status = 'ignored', resolved_player_id = NULL
                    WHERE video_id = ? AND status = 'pending' AND id IN ({ph})
                    """,
                    [video_id, *ids],
                )
                resolved_count = int(cur.rowcount)

        remaining_pending = int(
            conn.execute(
                "SELECT COUNT(*) FROM unknown_player_candidates WHERE video_id = ? AND status = 'pending'",
                (video_id,),
            ).fetchone()[0]
        )

    return {
        "ok": True,
        "resolved_count": resolved_count,
        "remaining_pending": remaining_pending,
    }


@router.post("/unknown-players/{candidate_id}/resolve")
def api_resolve_unknown_player(candidate_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    action = str(payload.get("action") or "").strip().lower()
    if action not in ("add_to_roster", "assign_existing", "ignore", "mark_opponent", "mark_non_player"):
        raise HTTPException(
            status_code=400,
            detail="Ungültige Aktion. Erlaubt: 'add_to_roster', 'assign_existing', 'mark_opponent', 'mark_non_player', 'ignore'.",
        )

    now = utc_now_iso()
    learned_ocr: Optional[dict[str, Any]] = None
    player_out: Optional[dict[str, Any]] = None
    tracks_updated = 0
    clips_updated = 0
    auto_updated_clips = 0

    with get_db() as conn:
        cand = conn.execute(
            "SELECT * FROM unknown_player_candidates WHERE id = ?",
            (candidate_id,),
        ).fetchone()
        if not cand:
            raise HTTPException(status_code=404, detail="Kandidat nicht gefunden.")

        video_row = conn.execute("SELECT * FROM videos WHERE id = ?", (cand["video_id"],)).fetchone()
        video = dict(video_row) if video_row else None
        team_id = cand["team_id"] or (video.get("team_id") if video else None)
        detected_num = int(cand["detected_number"]) if cand["detected_number"] is not None else None
        raw_ocr_str = str(cand["raw_ocr"] or "").strip()

        def _link_tracks_and_clips(target_player_id: int, include_open_ai: bool = False) -> tuple[int, int, int]:
            tu = 0
            cu = 0
            auto_ai = 0
            if detected_num is None and not raw_ocr_str:
                return (0, 0, 0)
            num_re = re.compile(rf"(?<!\d){re.escape(str(detected_num))}(?!\d)") if detected_num is not None else None
            hash_re = re.compile(rf"#{re.escape(str(detected_num))}(?!\d)") if detected_num is not None else None
            raw_tokens = {normalize_ocr_text(tok) for tok in raw_ocr_str.split(",") if normalize_ocr_text(tok)}

            if include_open_ai and detected_num is not None:
                trows = conn.execute(
                    "SELECT id, player_id, predicted_number, raw_ocr FROM player_tracks WHERE video_id = ? AND (player_id IS NULL OR predicted_number = ?)",
                    (cand["video_id"], detected_num),
                ).fetchall()
            else:
                trows = conn.execute(
                    "SELECT id, player_id, predicted_number, raw_ocr FROM player_tracks WHERE video_id = ? AND player_id IS NULL",
                    (cand["video_id"],),
                ).fetchall()
            for tr in trows:
                if tr["player_id"] is not None and int(tr["player_id"]) == int(target_player_id):
                    continue
                matched = detected_num is not None and tr["predicted_number"] == detected_num
                if not matched and tr["raw_ocr"]:
                    tr_raw = str(tr["raw_ocr"])
                    if num_re and num_re.search(tr_raw):
                        matched = True
                    elif raw_tokens:
                        tr_tokens = {normalize_ocr_text(x) for x in tr_raw.split(",") if normalize_ocr_text(x)}
                        if tr_tokens & raw_tokens:
                            matched = True
                if matched:
                    conn.execute(
                        "UPDATE player_tracks SET player_id = ?, predicted_number = COALESCE(predicted_number, ?) WHERE id = ?",
                        (target_player_id, detected_num, tr["id"]),
                    )
                    tu += 1

            if include_open_ai:
                crows = conn.execute(
                    """
                    SELECT id, title, raw_ocr_text, player_id, source, confirmed
                    FROM clips
                    WHERE video_id = ? AND (player_id IS NULL OR (source = 'ai_suggestion' AND confirmed = 0))
                    """,
                    (cand["video_id"],),
                ).fetchall()
            else:
                crows = conn.execute(
                    "SELECT id, title, raw_ocr_text, player_id, source, confirmed FROM clips WHERE video_id = ? AND player_id IS NULL",
                    (cand["video_id"],),
                ).fetchall()
            for cr in crows:
                if cr["player_id"] is not None and int(cr["player_id"]) == int(target_player_id):
                    continue
                matched = False
                if cr["raw_ocr_text"] and num_re and num_re.search(str(cr["raw_ocr_text"])):
                    matched = True
                elif cr["raw_ocr_text"] and raw_tokens:
                    cr_tokens = {normalize_ocr_text(x) for x in str(cr["raw_ocr_text"]).split(",") if normalize_ocr_text(x)}
                    if cr_tokens & raw_tokens:
                        matched = True
                elif cr["title"] and hash_re and hash_re.search(str(cr["title"])):
                    matched = True
                if matched:
                    conn.execute("UPDATE clips SET player_id = ? WHERE id = ?", (target_player_id, cr["id"]))
                    cu += 1
                    if cr["source"] == "ai_suggestion" and int(cr["confirmed"] or 0) == 0:
                        auto_ai += 1

            return (tu, cu, auto_ai)

        if action == "ignore":
            conn.execute(
                "UPDATE unknown_player_candidates SET status = 'ignored', resolved_player_id = NULL WHERE id = ?",
                (candidate_id,),
            )

        elif action == "mark_opponent":
            opp_club = str(payload.get("opponent_club") or (video.get("opponent_club") if video else "") or (video.get("opponent") if video else "") or "").strip()
            opp_level = str(payload.get("opponent_team_level") or (video.get("opponent_team_level") if video else "") or "").strip()
            conn.execute(
                """
                UPDATE unknown_player_candidates
                SET status = 'mapped', candidate_role = 'opponent', resolved_player_id = NULL,
                    opponent_club = ?, opponent_team_level = ?
                WHERE id = ?
                """,
                (opp_club, opp_level, candidate_id),
            )
            if cand["track_id"] is not None:
                cur_t = conn.execute(
                    """
                    UPDATE player_tracks
                    SET team_label = 'opponent', player_id = NULL,
                        predicted_number = COALESCE(predicted_number, ?),
                        opponent_club = ?, opponent_team_level = ?
                    WHERE video_id = ? AND track_id = ?
                    """,
                    (detected_num, opp_club, opp_level, cand["video_id"], int(cand["track_id"])),
                )
                tracks_updated += int(cur_t.rowcount or 0)
            if detected_num is not None:
                cur_t2 = conn.execute(
                    """
                    UPDATE player_tracks
                    SET team_label = 'opponent', player_id = NULL,
                        opponent_club = ?, opponent_team_level = ?
                    WHERE video_id = ? AND predicted_number = ? AND team_label NOT IN ('referee', 'non_player')
                    """,
                    (opp_club, opp_level, cand["video_id"], detected_num),
                )
                tracks_updated += int(cur_t2.rowcount or 0)

        elif action == "mark_non_player":
            conn.execute(
                """
                UPDATE unknown_player_candidates
                SET status = 'ignored', candidate_role = 'non_player', resolved_player_id = NULL
                WHERE id = ?
                """,
                (candidate_id,),
            )
            if cand["track_id"] is not None:
                cur_t = conn.execute(
                    """
                    UPDATE player_tracks
                    SET team_label = 'non_player', player_id = NULL
                    WHERE video_id = ? AND track_id = ?
                    """,
                    (cand["video_id"], int(cand["track_id"])),
                )
                tracks_updated += int(cur_t.rowcount or 0)
            elif detected_num is not None:
                cur_t2 = conn.execute(
                    """
                    UPDATE player_tracks
                    SET team_label = 'non_player', player_id = NULL
                    WHERE video_id = ? AND predicted_number = ? AND player_id IS NULL
                    """,
                    (cand["video_id"], detected_num),
                )
                tracks_updated += int(cur_t2.rowcount or 0)
            # Clean up preview files if unreferenced
            for p_col in ("preview_gif_path", "sample_image_path"):
                fp_str = str(cand[p_col] or "").strip() if p_col in cand.keys() else ""
                if fp_str:
                    fp = Path(fp_str)
                    if fp.exists() and fp.is_file():
                        ref_cnt = int(
                            conn.execute(
                                f"SELECT COUNT(*) FROM unknown_player_candidates WHERE {p_col} = ? AND id != ?",
                                (fp_str, candidate_id),
                            ).fetchone()[0]
                            or 0
                        )
                        if ref_cnt == 0:
                            try:
                                fp.unlink()
                            except OSError:
                                pass

        elif action == "add_to_roster":
            if not team_id:
                raise HTTPException(
                    status_code=400,
                    detail="Dieses Video ist keinem Team zugeordnet. Bitte zuerst ein Team auswählen.",
                )
            name = str(payload.get("name") or "").strip()
            if not name:
                raise HTTPException(status_code=400, detail="Spielername ist erforderlich.")
            try:
                jersey = int(payload.get("jersey_number", detected_num if detected_num is not None else 0))
            except (ValueError, TypeError):
                raise HTTPException(status_code=400, detail="Trikotnummer muss eine Zahl sein.")

            cur = conn.execute(
                """
                INSERT INTO players (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
                """,
                (
                    int(team_id),
                    name,
                    jersey,
                    str(payload.get("position") or "RM").strip() or "RM",
                    str(payload.get("handedness") or "rechts").strip() or "rechts",
                    str(payload.get("notes") or "").strip(),
                    now,
                ),
            )
            new_pid = int(cur.lastrowid)
            _ensure_membership(
                conn,
                new_pid,
                int(team_id),
                jersey,
                str(payload.get("position") or "RM").strip() or "RM",
                "Hauptteam",
                now,
            )
            prow = conn.execute("SELECT * FROM players WHERE id = ?", (new_pid,)).fetchone()
            player_out = dict(prow)
            player_out["appearance"] = safe_json_loads(player_out.pop("appearance_json", "{}"), {})

            tracks_updated, clips_updated, auto_updated_clips = _link_tracks_and_clips(new_pid, include_open_ai=False)
            conn.execute(
                "UPDATE unknown_player_candidates SET status = 'added', resolved_player_id = ? WHERE id = ?",
                (new_pid, candidate_id),
            )

        elif action == "assign_existing":
            raw_pid = payload.get("player_id")
            if raw_pid in (None, "", 0, "0"):
                raise HTTPException(status_code=400, detail="player_id ist erforderlich.")
            try:
                target_pid = int(raw_pid)
            except (ValueError, TypeError):
                raise HTTPException(status_code=400, detail="Ungültige player_id.")
            prow = conn.execute("SELECT * FROM players WHERE id = ?", (target_pid,)).fetchone()
            if not prow:
                raise HTTPException(status_code=404, detail="Zielspieler nicht gefunden.")
            player_out = dict(prow)
            player_out["appearance"] = safe_json_loads(player_out.pop("appearance_json", "{}"), {})
            tracks_updated, clips_updated, auto_updated_clips = _link_tracks_and_clips(target_pid, include_open_ai=True)
            conn.execute(
                "UPDATE unknown_player_candidates SET status = 'mapped', resolved_player_id = ? WHERE id = ?",
                (target_pid, candidate_id),
            )

        updated_cand_row = _get_unknown_candidate_row(conn, candidate_id)
        team_players = _load_team_players_for_suggestions(conn, team_id, int(cand["video_id"]))
        updated_cand = _hydrate_unknown_candidate(updated_cand_row, team_players=team_players)

    # Learn OCR correction outside transaction (record_ocr_correction opens its own DB connection)
    if action == "assign_existing" and player_out is not None and team_id:
        first_token = raw_ocr_str.split(",")[0].strip() if raw_ocr_str else (str(detected_num) if detected_num is not None else "")
        if first_token:
            is_gk = str(player_out.get("position") or "").upper() == "TW"
            learned_ocr = record_ocr_correction(
                team_id=int(team_id),
                raw_text=first_token,
                corrected_number=int(player_out["jersey_number"]),
                player_id=int(player_out["id"]),
                is_goalkeeper=is_gk,
            )

    return {
        "candidate": updated_cand,
        "player": player_out,
        "tracks_updated": tracks_updated,
        "clips_updated": clips_updated,
        "auto_updated_clips": auto_updated_clips,
        "learned_ocr": learned_ocr,
    }


# ---------------------------------------------------------------------------
# Season Statistics & CSV Export
# ---------------------------------------------------------------------------

def _parse_season_params(payload: dict[str, Any]) -> tuple[Optional[list[int]], Optional[int], Optional[int], Optional[int]]:
    raw_vids = payload.get("video_ids")
    video_ids: Optional[list[int]] = None
    if raw_vids is not None:
        if not isinstance(raw_vids, list):
            raise HTTPException(status_code=400, detail="video_ids muss eine Liste sein.")
        video_ids = [int(x) for x in raw_vids if x not in (None, "")]

    raw_team = payload.get("team_id")
    team_id = int(raw_team) if raw_team not in (None, "", 0, "0") else None

    raw_player = payload.get("player_id")
    player_id = int(raw_player) if raw_player not in (None, "", 0, "0") else None

    raw_ct_player = payload.get("cross_team_player_id")
    cross_team_player_id = int(raw_ct_player) if raw_ct_player not in (None, "", 0, "0") else None

    return (video_ids, team_id, player_id, cross_team_player_id)


@router.post("/season/stats")
def api_season_stats(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video_ids, team_id, player_id, cross_team_player_id = _parse_season_params(payload or {})
    return compute_season_stats(
        video_ids=video_ids,
        team_id=team_id,
        player_id=player_id,
        cross_team_player_id=cross_team_player_id,
    )


@router.post("/season/export-csv")
def api_season_export_csv(request: Request, payload: dict[str, Any] = Body(default={})) -> Response:
    body = payload or {}
    cfg = get_settings()
    lang = resolve_request_lang(request, body.get("lang") or cfg.get("defaults", {}).get("language"))
    video_ids, team_id, player_id, cross_team_player_id = _parse_season_params(body)
    stats = compute_season_stats(
        video_ids=video_ids,
        team_id=team_id,
        player_id=player_id,
        cross_team_player_id=cross_team_player_id,
    )
    csv_text = build_season_csv(stats, lang=lang)
    filename = i18n_t("season.csv_filename", lang) or "david_saison_statistik.csv"
    return Response(
        content=csv_text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Learning Endpoints
# ---------------------------------------------------------------------------

@router.get("/learning/summary")
def api_learning_summary(team_id: Optional[int] = Query(None)) -> dict[str, Any]:
    return get_learning_summary(team_id=team_id)


@router.get("/learning/suggestions")
def api_learning_suggestions(mode: str = Query("full"), entity_type: str = Query("tag")) -> list[dict[str, Any]]:
    return get_ranked_suggestions(mode=mode, entity_type=entity_type, limit=16)


@router.post("/learning/reset")
def api_learning_reset(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    return reset_learning(team_id=payload.get("team_id") or None, scope=str(payload.get("scope") or "all"))


# ---------------------------------------------------------------------------
# Social Media / Instagram Promo-Reel Layout Templates
# ---------------------------------------------------------------------------

VALID_SOCIAL_ASPECTS = {"9:16", "4:5"}
VALID_SOCIAL_FRAMINGS = {"blur_fit", "focus_crop"}
VALID_SOCIAL_STYLES = {"matchday_clean", "neon_energy", "club_classic"}


def _hydrate_social_template(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["show_player_badge"] = bool(d.get("show_player_badge", 1))
    d["show_score_banner"] = bool(d.get("show_score_banner", 1))
    d["is_default"] = bool(d.get("is_default", 0))
    return d


@router.get("/social-templates")
def api_list_social_templates(team_id: Optional[int] = Query(None)) -> list[dict[str, Any]]:
    with get_db() as conn:
        if team_id:
            rows = conn.execute(
                """
                SELECT * FROM social_templates
                WHERE team_id = ? OR team_id IS NULL
                ORDER BY is_default DESC, CASE WHEN team_id = ? THEN 0 ELSE 1 END, id ASC
                """,
                (team_id, team_id),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM social_templates ORDER BY is_default DESC, id ASC"
            ).fetchall()
    return [_hydrate_social_template(r) for r in rows]


@router.post("/social-templates")
def api_create_social_template(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Template-Name ist erforderlich.")
    aspect = str(payload.get("aspect") or "9:16").strip()
    if aspect not in VALID_SOCIAL_ASPECTS:
        raise HTTPException(status_code=400, detail="Format muss '9:16' oder '4:5' sein.")
    framing = str(payload.get("framing") or "blur_fit").strip()
    if framing not in VALID_SOCIAL_FRAMINGS:
        raise HTTPException(status_code=400, detail="Ausschnitt muss 'blur_fit' oder 'focus_crop' sein.")
    style = str(payload.get("style") or "matchday_clean").strip()
    if style not in VALID_SOCIAL_STYLES:
        style = "matchday_clean"
    raw_tid = payload.get("team_id")
    team_id = _safe_int(raw_tid, None, "team_id") or None
    is_default = 1 if payload.get("is_default") else 0
    now = utc_now_iso()

    with get_db() as conn:
        if team_id is not None and not conn.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone():
            raise HTTPException(status_code=400, detail="Team nicht gefunden.")
        if is_default:
            if team_id is not None:
                conn.execute("UPDATE social_templates SET is_default = 0 WHERE team_id = ?", (team_id,))
            else:
                conn.execute("UPDATE social_templates SET is_default = 0 WHERE team_id IS NULL")
        cur = conn.execute(
            """
            INSERT INTO social_templates
                (team_id, name, aspect, framing, style, primary_color, accent_color,
                 header_text, footer_text, instagram_handle, cta_text,
                 show_player_badge, show_score_banner, logo_path, intro_text, outro_text, music_path,
                 is_default, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                team_id,
                name,
                aspect,
                framing,
                style,
                str(payload.get("primary_color") or "#1d4ed8"),
                str(payload.get("accent_color") or "#f59e0b"),
                str(payload.get("header_text") or "").strip(),
                str(payload.get("footer_text") or "").strip(),
                str(payload.get("instagram_handle") or "").strip(),
                str(payload.get("cta_text") or "").strip(),
                1 if payload.get("show_player_badge", True) else 0,
                1 if payload.get("show_score_banner", True) else 0,
                str(payload.get("logo_path") or ""),
                str(payload.get("intro_text") or ""),
                str(payload.get("outro_text") or ""),
                str(payload.get("music_path") or ""),
                is_default,
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM social_templates WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _hydrate_social_template(row)


@router.put("/social-templates/{template_id}")
def api_update_social_template(template_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM social_templates WHERE id = ?", (template_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Layout-Template nicht gefunden.")
        name = str(payload.get("name", existing["name"])).strip() or existing["name"]
        aspect = str(payload.get("aspect", existing["aspect"])).strip()
        if aspect not in VALID_SOCIAL_ASPECTS:
            raise HTTPException(status_code=400, detail="Format muss '9:16' oder '4:5' sein.")
        framing = str(payload.get("framing", existing["framing"])).strip()
        if framing not in VALID_SOCIAL_FRAMINGS:
            raise HTTPException(status_code=400, detail="Ausschnitt muss 'blur_fit' oder 'focus_crop' sein.")
        style = str(payload.get("style", existing["style"])).strip()
        if style not in VALID_SOCIAL_STYLES:
            style = str(existing["style"])
        raw_tid = payload.get("team_id", existing["team_id"])
        team_id = _safe_int(raw_tid, None, "team_id") or None
        is_default = 1 if payload.get("is_default", bool(existing["is_default"])) else 0
        if is_default:
            if team_id is not None:
                conn.execute("UPDATE social_templates SET is_default = 0 WHERE team_id = ? AND id != ?", (team_id, template_id))
            else:
                conn.execute("UPDATE social_templates SET is_default = 0 WHERE team_id IS NULL AND id != ?", (template_id,))

        conn.execute(
            """
            UPDATE social_templates
            SET team_id = ?, name = ?, aspect = ?, framing = ?, style = ?,
                primary_color = ?, accent_color = ?, header_text = ?, footer_text = ?,
                instagram_handle = ?, cta_text = ?, show_player_badge = ?, show_score_banner = ?,
                logo_path = ?, intro_text = ?, outro_text = ?, music_path = ?,
                is_default = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                team_id,
                name,
                aspect,
                framing,
                style,
                str(payload.get("primary_color", existing["primary_color"])),
                str(payload.get("accent_color", existing["accent_color"])),
                str(payload.get("header_text", existing["header_text"])).strip(),
                str(payload.get("footer_text", existing["footer_text"])).strip(),
                str(payload.get("instagram_handle", existing["instagram_handle"])).strip(),
                str(payload.get("cta_text", existing["cta_text"])).strip(),
                1 if payload.get("show_player_badge", bool(existing["show_player_badge"])) else 0,
                1 if payload.get("show_score_banner", bool(existing["show_score_banner"])) else 0,
                str(payload.get("logo_path", existing["logo_path"])),
                str(payload.get("intro_text", existing["intro_text"])),
                str(payload.get("outro_text", existing["outro_text"])),
                str(payload.get("music_path", existing["music_path"])),
                is_default,
                now,
                template_id,
            ),
        )
        row = conn.execute("SELECT * FROM social_templates WHERE id = ?", (template_id,)).fetchone()
    return _hydrate_social_template(row)


@router.delete("/social-templates/{template_id}")
def api_delete_social_template(template_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM social_templates WHERE id = ?", (template_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Layout-Template nicht gefunden.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Reusable Video Labels (with default flag)
# ---------------------------------------------------------------------------

def _hydrate_video_label(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["is_default"] = bool(d.get("is_default", 0))
    return d


@router.get("/video-labels")
def api_list_video_labels() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM video_labels ORDER BY sort_order ASC, id ASC"
        ).fetchall()
    return [_hydrate_video_label(r) for r in rows]


@router.post("/video-labels")
def api_create_video_label(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Label-Name ist erforderlich.")
    color = str(payload.get("color") or "#3b82f6").strip() or "#3b82f6"
    is_default = 1 if payload.get("is_default") else 0
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM video_labels WHERE lower(name) = lower(?)", (name,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail=f"Label '{name}' existiert bereits.")
        max_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM video_labels").fetchone()[0]
        cur = conn.execute(
            """
            INSERT INTO video_labels (name, color, is_default, sort_order, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (name, color, is_default, int(max_order) + 1, now),
        )
        row = conn.execute("SELECT * FROM video_labels WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _hydrate_video_label(row)


@router.put("/video-labels/{label_id}")
def api_update_video_label(label_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM video_labels WHERE id = ?", (label_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Label nicht gefunden.")
        old_name = str(existing["name"])
        new_name = str(payload.get("name", old_name)).strip() or old_name
        color = str(payload.get("color", existing["color"])).strip() or str(existing["color"])
        is_default = 1 if payload.get("is_default", bool(existing["is_default"])) else 0
        if new_name.lower() != old_name.lower():
            clash = conn.execute("SELECT id FROM video_labels WHERE lower(name) = lower(?) AND id != ?", (new_name, label_id)).fetchone()
            if clash:
                raise HTTPException(status_code=400, detail=f"Label '{new_name}' existiert bereits.")
        conn.execute(
            "UPDATE video_labels SET name = ?, color = ?, is_default = ? WHERE id = ?",
            (new_name, color, is_default, label_id),
        )
        # Keep existing videos in sync if label was renamed
        if new_name != old_name:
            vrows = conn.execute("SELECT id, labels_json FROM videos").fetchall()
            for vr in vrows:
                lbls = _normalize_labels(vr["labels_json"])
                updated = [new_name if x.lower() == old_name.lower() else x for x in lbls]
                if updated != lbls:
                    conn.execute(
                        "UPDATE videos SET labels_json = ? WHERE id = ?",
                        (safe_json_dumps(_normalize_labels(updated)), int(vr["id"])),
                    )
        row = conn.execute("SELECT * FROM video_labels WHERE id = ?", (label_id,)).fetchone()
    return _hydrate_video_label(row)


@router.delete("/video-labels/{label_id}")
def api_delete_video_label(label_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM video_labels WHERE id = ?", (label_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Label nicht gefunden.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Video Archive & Storage Management (Compress, Archive, Local Fetch, Reconnect)
# ---------------------------------------------------------------------------

@router.post("/videos/{video_id}/compress")
def api_compress_video(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=404, detail="Videodatei nicht gefunden oder offline.")
    existing = find_active_job("compress", video_id=video_id)
    if existing:
        return {"job_id": existing["id"], "already_running": True}
    _assert_disk_space(Path(str(video["file_path"])).parent, min_free_mb=200.0)

    cfg = get_settings()
    st_cfg = cfg["storage"]
    ai_cfg = cfg["ai"]
    data = payload or {}
    target_height = _safe_int(
        data.get("target_height", st_cfg.get("compress_target_height", 720)),
        720,
        "target_height",
    ) or 720
    crf = _safe_int(data.get("crf", st_cfg.get("compress_crf", 26)), 26, "crf") or 26
    replace_original = (
        bool(data["replace_original"])
        if "replace_original" in data
        else bool(st_cfg.get("compress_replace_original", False))
    )
    cpu_profile = str(data.get("cpu_profile") or ai_cfg.get("cpu_profile") or "balanced")
    try:
        job_id = start_compress_video_job(
            video=video,
            target_height=target_height,
            crf=crf,
            replace_original=replace_original,
            cpu_profile=cpu_profile,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return {"job_id": job_id}


@router.post("/videos/{video_id}/archive")
def api_archive_video(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    _get_video_or_404(video_id)
    archive_dir = str((payload or {}).get("archive_dir") or "").strip()
    if not archive_dir:
        archive_dir = str(get_settings()["storage"]["archive_dir"] or "").strip()
    try:
        res = move_video_to_archive(video_id, archive_dir)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=507 if "Speicher" in str(exc) else 500, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    return {"result": res, "video": _get_video_or_404(video_id)}


@router.post("/videos/{video_id}/fetch-local")
def api_fetch_video_local(video_id: int) -> dict[str, Any]:
    _get_video_or_404(video_id)
    try:
        res = copy_archived_video_locally(video_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=507 if "Speicher" in str(exc) else 500, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    return {"result": res, "video": _get_video_or_404(video_id)}


@router.post("/videos/{video_id}/release-local")
def api_release_video_local(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    _get_video_or_404(video_id)
    delete_file = bool(payload.get("delete_file", False))
    try:
        res = release_local_video_keep_stats(video_id, delete_file=delete_file)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    return {"result": res, "video": _get_video_or_404(video_id)}


@router.post("/archive/reconnect")
def api_reconnect_archive(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    archive_dir = str((payload or {}).get("archive_dir") or "").strip()
    if not archive_dir:
        archive_dir = str(get_settings()["storage"]["archive_dir"] or "").strip()
    try:
        return reconnect_archive_folder(archive_dir)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


# ---------------------------------------------------------------------------
# System Network Info (LAN / Tablet Mode)
# ---------------------------------------------------------------------------

def _runtime_network_params(request: Request) -> tuple[str, int, bool]:
    state = getattr(request.app, "state", None)
    bind_host = str(getattr(state, "bind_host", "127.0.0.1") or "127.0.0.1")
    port = int(getattr(state, "port", 0) or (request.url.port or 8765))
    lan_enabled = bool(getattr(state, "lan_enabled", bind_host in ("0.0.0.0", "::", "")))
    return (bind_host, port, lan_enabled)


@router.get("/system/network-info")
def api_system_network_info(request: Request) -> dict[str, Any]:
    bind_host, port, lan_enabled = _runtime_network_params(request)
    info = get_lan_network_info(bind_host=bind_host, port=port)
    info["lan_enabled"] = lan_enabled
    if not lan_enabled:
        info["warning"] = (
            "DAVID läuft aktuell nur lokal (127.0.0.1). Für iPad/Android bitte mit start_lan.bat oder --lan starten."
        )
    else:
        info["warning"] = ""
    archive_dir = get_archive_dir_from_prefs()
    info["archive_dir"] = archive_dir
    info["has_archive_dir"] = bool(archive_dir)
    return info


# ---------------------------------------------------------------------------
# Kabinen-Trainersession (PC Management, QR, Prepare, Export & Tablet Access)
# ---------------------------------------------------------------------------

def _check_session_pin(session: dict[str, Any], request: Request, pin_query: Optional[str] = None) -> tuple[str, Optional[JSONResponse]]:
    """Validate optional session PIN via X-Session-Pin header or ?pin= query param."""
    expected = str(session.get("pin_code") or "").strip()
    if not expected:
        return ("", None)
    provided = str(request.headers.get("x-session-pin") or pin_query or "").strip()
    if provided != expected:
        return (
            "",
            JSONResponse(
                status_code=401,
                content={"detail": "PIN erforderlich", "pin_required": True},
            ),
        )
    return (provided, None)


def _replace_session_items(conn: Any, session_id: int, raw_items: list[Any], now: str) -> None:
    conn.execute("DELETE FROM trainer_session_items WHERE session_id = ?", (int(session_id),))
    seen_order = 0
    for entry in raw_items:
        if isinstance(entry, (int, str)):
            clip_id = _safe_int(entry, None, "clip_id")
            coach_note = ""
            default_speed = 1.0
            loop_enabled = 0
            show_drawings = 1
            sort_order = seen_order
        elif isinstance(entry, dict):
            clip_id = _safe_int(entry.get("clip_id"), None, "clip_id")
            coach_note = str(entry.get("coach_note") or "").strip()
            default_speed = _safe_float(entry.get("default_speed", 1.0), 1.0, "default_speed")
            default_speed = max(0.25, min(2.0, default_speed))
            loop_enabled = 1 if entry.get("loop_enabled") else 0
            show_drawings = 1 if entry.get("show_drawings", True) else 0
            sort_order = _safe_int(entry.get("sort_order"), seen_order, "sort_order")
        else:
            continue
        if not clip_id:
            continue
        exists = conn.execute("SELECT id FROM clips WHERE id = ?", (int(clip_id),)).fetchone()
        if not exists:
            continue
        conn.execute(
            """
            INSERT INTO trainer_session_items
                (session_id, clip_id, sort_order, coach_note, default_speed, loop_enabled, show_drawings, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(session_id),
                int(clip_id),
                int(sort_order if sort_order is not None else seen_order),
                coach_note,
                float(default_speed),
                loop_enabled,
                show_drawings,
                now,
            ),
        )
        seen_order += 1


def _unique_share_token(conn: Any) -> str:
    for _ in range(20):
        cand = generate_share_token(10)
        exists = conn.execute("SELECT 1 FROM trainer_sessions WHERE share_token = ? LIMIT 1", (cand,)).fetchone()
        if not exists:
            return cand
    return generate_share_token(14)


def _summarize_session_row(conn: Any, row: Any) -> dict[str, Any]:
    bundle = load_session_bundle(conn, session_id=int(row["id"]))
    if not bundle:
        return dict(row)
    return build_session_manifest(bundle, include_pin=True, for_davidpack=False)


# --- Public / Token-based Tablet Routes (MUST stay before /sessions/{session_id}) ---

@router.get("/sessions/public")
def api_list_public_sessions() -> list[dict[str, Any]]:
    """Lightweight list of sessions for the /session tablet overview."""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.share_token, s.title, s.description, s.team_id, t.name AS team_name,
                   s.primary_video_id, v.title AS primary_video_title,
                   s.pin_code, s.render_profile, s.burn_drawings,
                   s.prepared_status, s.prepared_at, s.total_size_bytes, s.created_at, s.updated_at,
                   (SELECT COUNT(*) FROM trainer_session_items i WHERE i.session_id = s.id) AS item_count
            FROM trainer_sessions s
            LEFT JOIN teams t ON t.id = s.team_id
            LEFT JOIN videos v ON v.id = s.primary_video_id
            ORDER BY s.updated_at DESC, s.id DESC
            """
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        pin_req = bool(str(d.pop("pin_code", "") or "").strip())
        d["pin_required"] = pin_req
        d["burn_drawings"] = bool(d.get("burn_drawings", 0))
        d["item_count"] = int(d.get("item_count") or 0)
        d["total_size_bytes"] = int(d.get("total_size_bytes") or 0)
        d["total_size_mb"] = round(d["total_size_bytes"] / (1024 * 1024), 2) if d["total_size_bytes"] > 0 else 0.0
        out.append(d)
    return out


@router.get("/sessions/by-token/{share_token}")
def api_get_session_by_token(
    share_token: str,
    request: Request,
    pin: Optional[str] = Query(default=None),
):
    with get_db() as conn:
        bundle = load_session_bundle(conn, share_token=share_token)
    if not bundle:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    used_pin, pin_err = _check_session_pin(bundle["session"], request, pin_query=pin)
    if pin_err is not None:
        return pin_err
    return build_session_manifest(bundle, include_pin=False, for_davidpack=False, pin_query=used_pin)


@router.get("/sessions/by-token/{share_token}/clips/{item_id}/stream")
@router.head("/sessions/by-token/{share_token}/clips/{item_id}/stream")
def api_stream_session_clip_by_token(
    share_token: str,
    item_id: int,
    request: Request,
    pin: Optional[str] = Query(default=None),
):
    with get_db() as conn:
        bundle = load_session_bundle(conn, share_token=share_token)
    if not bundle:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    _, pin_err = _check_session_pin(bundle["session"], request, pin_query=pin)
    if pin_err is not None:
        return pin_err

    target = next((it for it in bundle["items"] if int(it["item_id"]) == int(item_id)), None)
    if not target:
        raise HTTPException(status_code=404, detail="Session-Clip nicht gefunden.")

    head_only = (request.method or "").upper() == "HEAD"
    cache = target.get("cache_entry")
    if cache and cache.get("file_path"):
        cp = Path(str(cache["file_path"]))
        if cp.exists() and cp.is_file():
            return stream_video_range(request, cp, head_only=head_only, cache_control="private, max-age=3600")

    src_path = str(target["video_row"].get("file_path") or "")
    if not src_path or not Path(src_path).exists():
        raise HTTPException(status_code=404, detail="Quellvideo ist aktuell nicht verfügbar.")
    return stream_video_range(request, src_path, head_only=head_only, cache_control="no-cache")


@router.get("/sessions/by-token/{share_token}/clips/{item_id}/thumb")
def api_get_session_clip_thumb_by_token(
    share_token: str,
    item_id: int,
    request: Request,
    pin: Optional[str] = Query(default=None),
):
    with get_db() as conn:
        bundle = load_session_bundle(conn, share_token=share_token)
    if not bundle:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    _, pin_err = _check_session_pin(bundle["session"], request, pin_query=pin)
    if pin_err is not None:
        return pin_err

    target = next((it for it in bundle["items"] if int(it["item_id"]) == int(item_id)), None)
    if not target:
        raise HTTPException(status_code=404, detail="Session-Clip nicht gefunden.")

    cache = target.get("cache_entry")
    if cache and cache.get("thumb_path"):
        tp = Path(str(cache["thumb_path"]))
        if tp.exists() and tp.is_file():
            return FileResponse(str(tp), media_type="image/jpeg")

    # Fallback: generate lightweight thumb in session cache on demand
    SESSION_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    clip_id = int(target["clip_id"])
    fallback_thumb = SESSION_CACHE_DIR / f"clip_{clip_id}_live.jpg"
    if not fallback_thumb.exists() and target.get("source_exists"):
        seek_t = max(0.0, float(target["start_time"] or 0.0) + min(1.0, float(target["clip_duration"]) * 0.25))
        generate_thumbnail(target["video_row"]["file_path"], fallback_thumb, seek_t)
    if fallback_thumb.exists():
        return FileResponse(str(fallback_thumb), media_type="image/jpeg")

    video_thumb = THUMBNAILS_DIR / f"video_{target['video_id']}.jpg"
    if video_thumb.exists():
        return FileResponse(str(video_thumb), media_type="image/jpeg")
    raise HTTPException(status_code=404, detail="Vorschaubild nicht verfügbar.")


@router.get("/sessions/by-token/{share_token}/pack")
def api_download_session_pack_by_token(
    share_token: str,
    request: Request,
    pin: Optional[str] = Query(default=None),
):
    with get_db() as conn:
        bundle = load_session_bundle(conn, share_token=share_token)
    if not bundle:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    _, pin_err = _check_session_pin(bundle["session"], request, pin_query=pin)
    if pin_err is not None:
        return pin_err
    if not bundle["items"]:
        raise HTTPException(status_code=400, detail="Session enthält noch keine Clips.")

    session = bundle["session"]
    safe_title = sanitize_export_name(session.get("title"), default="Kabinen_Session")
    download_name = f"{safe_title}.davidpack"
    SESSION_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    out_path = SESSION_CACHE_DIR / f"session_{int(session['id'])}_pack.davidpack"

    # Rebuild if missing, unprepared, older than session updated_at, or older than any clip cache
    needs_build = (
        not out_path.exists()
        or out_path.stat().st_size <= 0
        or not bool(session.get("all_prepared"))
    )
    if not needs_build:
        try:
            pack_mtime = out_path.stat().st_mtime
            updated_raw = str(session.get("updated_at") or "").strip()
            if updated_raw:
                from datetime import datetime as _dt
                upd_ts = _dt.fromisoformat(updated_raw.replace("Z", "+00:00")).timestamp()
                if upd_ts > pack_mtime:
                    needs_build = True
            if not needs_build:
                for it in bundle["items"]:
                    ce = it.get("cache_entry")
                    if ce and ce.get("file_path") and Path(str(ce["file_path"])).exists():
                        if Path(str(ce["file_path"])).stat().st_mtime > pack_mtime:
                            needs_build = True
                            break
        except (OSError, ValueError):
            needs_build = True

    if needs_build:
        _assert_disk_space(SESSION_CACHE_DIR, min_free_mb=150.0)
        try:
            cpu_prof = get_settings()["ai"]["cpu_profile"]
            build_davidpack_sync(int(session["id"]), out_path, cpu_profile=cpu_prof)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
        except RuntimeError as exc:
            raise HTTPException(status_code=507 if "Speicher" in str(exc) else 500, detail=str(exc))
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Paket-Erstellung fehlgeschlagen: {exc}")

    return FileResponse(str(out_path), media_type="application/octet-stream", filename=download_name)


# --- PC Session Management Routes ---

@router.get("/sessions")
def api_list_sessions() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT * FROM trainer_sessions
            ORDER BY updated_at DESC, id DESC
            """
        ).fetchall()
        return [_summarize_session_row(conn, r) for r in rows]


@router.post("/sessions")
def api_create_session(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    title = str(payload.get("title") or "").strip()[:120]
    if not title:
        raise HTTPException(status_code=400, detail="Session-Titel ist erforderlich.")
    cfg = get_settings()
    kab_cfg = cfg["kabine"]
    defs = cfg["defaults"]
    now = utc_now_iso()
    if "team_id" in payload:
        team_id = _safe_int(payload.get("team_id"), None, "team_id")
    else:
        team_id = defs.get("default_team_id")
    primary_video_id = _safe_int(payload.get("primary_video_id"), None, "primary_video_id")
    description = str(payload.get("description") or "").strip()[:1000]
    pin_code = (
        str(payload.get("pin_code") or "").strip()
        if "pin_code" in payload
        else str(kab_cfg.get("default_pin") or "").strip()
    )
    render_profile = normalize_render_profile(
        payload.get("render_profile") if payload.get("render_profile") is not None else kab_cfg.get("render_profile", "720p")
    )
    burn_drawings = (
        (1 if payload.get("burn_drawings") else 0)
        if "burn_drawings" in payload
        else (1 if kab_cfg.get("burn_drawings") else 0)
    )
    items = payload.get("items") if isinstance(payload.get("items"), list) else []
    clip_ids = payload.get("clip_ids") if isinstance(payload.get("clip_ids"), list) else []
    raw_items = items if items else clip_ids

    with get_db() as conn:
        token = _unique_share_token(conn)
        cur = conn.execute(
            """
            INSERT INTO trainer_sessions
                (share_token, title, team_id, primary_video_id, description, pin_code,
                 render_profile, burn_drawings, prepared_status, prepared_at, total_size_bytes,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', '', 0, ?, ?)
            """,
            (
                token,
                title,
                team_id,
                primary_video_id,
                description,
                pin_code,
                render_profile,
                burn_drawings,
                now,
                now,
            ),
        )
        sid = int(cur.lastrowid)
        if raw_items:
            _replace_session_items(conn, sid, raw_items, now)
        bundle = load_session_bundle(conn, session_id=sid)
    return build_session_manifest(bundle, include_pin=True, for_davidpack=False)


@router.get("/sessions/{session_id}")
def api_get_session(session_id: int) -> dict[str, Any]:
    with get_db() as conn:
        bundle = load_session_bundle(conn, session_id=session_id)
    if not bundle:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    return build_session_manifest(bundle, include_pin=True, for_davidpack=False)


@router.put("/sessions/{session_id}")
def api_update_session(session_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM trainer_sessions WHERE id = ?", (session_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Session nicht gefunden.")
        title = str(payload.get("title", existing["title"]) or "").strip() or str(existing["title"])
        team_id = _safe_int(payload["team_id"], None, "team_id") if "team_id" in payload else existing["team_id"]
        primary_video_id = (
            _safe_int(payload["primary_video_id"], None, "primary_video_id")
            if "primary_video_id" in payload
            else existing["primary_video_id"]
        )
        description = str(payload.get("description", existing["description"]) or "").strip()
        pin_code = str(payload.get("pin_code", existing["pin_code"]) or "").strip()
        render_profile = normalize_render_profile(payload.get("render_profile", existing["render_profile"]))
        burn_drawings = (
            (1 if payload["burn_drawings"] else 0)
            if "burn_drawings" in payload
            else int(existing["burn_drawings"] or 0)
        )
        share_token = str(existing["share_token"])
        if payload.get("regenerate_token"):
            share_token = _unique_share_token(conn)

        conn.execute(
            """
            UPDATE trainer_sessions
            SET share_token = ?, title = ?, team_id = ?, primary_video_id = ?, description = ?,
                pin_code = ?, render_profile = ?, burn_drawings = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                share_token,
                title,
                team_id,
                primary_video_id,
                description,
                pin_code,
                render_profile,
                burn_drawings,
                now,
                session_id,
            ),
        )
        if "items" in payload and isinstance(payload["items"], list):
            _replace_session_items(conn, session_id, payload["items"], now)
        elif "clip_ids" in payload and isinstance(payload["clip_ids"], list):
            _replace_session_items(conn, session_id, payload["clip_ids"], now)
        bundle = load_session_bundle(conn, session_id=session_id)
    return build_session_manifest(bundle, include_pin=True, for_davidpack=False)


@router.delete("/sessions/{session_id}")
def api_delete_session(session_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM trainer_sessions WHERE id = ?", (session_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    return {"ok": True}


@router.get("/sessions/{session_id}/qr.svg")
def api_get_session_qr_svg(
    session_id: int,
    request: Request,
    host: Optional[str] = Query(default=None),
    mode: str = Query(default="session"),
    size: int = Query(default=280),
):
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, share_token, title FROM trainer_sessions WHERE id = ?",
            (session_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")

    bind_host, port, _ = _runtime_network_params(request)
    net = get_lan_network_info(bind_host=bind_host, port=port)
    chosen_host = str(host or "").strip()
    if chosen_host:
        if chosen_host.startswith("http://") or chosen_host.startswith("https://"):
            base_url = chosen_host.rstrip("/")
        elif ":" in chosen_host:
            base_url = f"http://{chosen_host}"
        else:
            base_url = f"http://{chosen_host}:{port}"
    else:
        base_url = net["preferred_url"]

    token = str(row["share_token"])
    if str(mode or "session").strip().lower() == "pack":
        qr_url = f"{base_url}/api/sessions/by-token/{token}/pack"
    else:
        qr_url = f"{base_url}/session/{token}"

    try:
        svg = generate_qr_svg(qr_url, border=4, size_px=max(140, min(800, int(size or 280))))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return Response(
        content=svg,
        media_type="image/svg+xml; charset=utf-8",
        headers={
            "Cache-Control": "no-store",
            "X-QR-Target-Url": qr_url,
        },
    )


@router.post("/sessions/{session_id}/prepare")
def api_prepare_session(session_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    existing = find_active_job("session_prepare", target_key=f"session:{session_id}")
    if existing:
        return {"job_id": existing["id"], "session_id": session_id, "already_running": True}
    _assert_disk_space(SESSION_CACHE_DIR, min_free_mb=150.0)
    data = payload or {}
    force = bool(data.get("force", False))
    cpu_profile = str(data.get("cpu_profile") or get_settings()["ai"].get("cpu_profile") or "balanced")
    try:
        return start_session_prepare_job(session_id, force=force, cpu_profile=cpu_profile)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/sessions/{session_id}/export-pack")
def api_export_session_pack(session_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    existing = find_active_job("session_export", target_key=f"session:{session_id}")
    if existing:
        return {"job_id": existing["id"], "already_running": True}
    _assert_disk_space(SESSION_EXPORTS_DIR, min_free_mb=150.0)
    cfg = get_settings()
    kab_cfg = cfg["kabine"]
    ai_cfg = cfg["ai"]
    data = payload or {}
    fmt = str(data.get("format") or kab_cfg.get("default_export_format") or "davidpack").strip().lower()
    export_name = str(data.get("export_name") or "").strip()
    burn_drawings = data.get("burn_drawings") if "burn_drawings" in data else None
    copy_to_archive = (
        bool(data["copy_to_archive"])
        if "copy_to_archive" in data
        else bool(kab_cfg.get("auto_copy_to_archive", False))
    )
    cpu_profile = str(data.get("cpu_profile") or ai_cfg.get("cpu_profile") or "balanced")
    try:
        job_id = start_session_export_job(
            session_id=session_id,
            format=fmt,
            export_name=export_name,
            burn_drawings=burn_drawings,
            copy_to_archive=copy_to_archive,
            cpu_profile=cpu_profile,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"job_id": job_id}


# --- Saved Session-Exports Management ---

@router.get("/session-exports")
def api_list_session_exports() -> list[dict[str, Any]]:
    return list_session_exports()


@router.get("/session-exports/{filename}")
def api_download_session_export(filename: str):
    try:
        target = resolve_session_export_path(filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Exportdatei nicht gefunden.")
    ext = target.suffix.lower()
    if ext == ".zip":
        media = "application/zip"
    elif ext == ".mp4":
        media = "video/mp4"
    else:
        media = "application/octet-stream"
    return FileResponse(str(target), media_type=media, filename=target.name)


@router.delete("/session-exports/{filename}")
def api_delete_session_export(filename: str) -> dict[str, Any]:
    try:
        target = resolve_session_export_path(filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Exportdatei nicht gefunden.")
    target.unlink()
    return {"ok": True, "filename": target.name}


@router.post("/session-exports/{filename}/copy-to-archive")
def api_copy_session_export_to_archive(filename: str, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    try:
        target = resolve_session_export_path(filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Exportdatei nicht gefunden.")
    archive_dir = str(payload.get("archive_dir") or "").strip() or None
    try:
        return copy_export_to_archive(target, archive_dir=archive_dir)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ---------------------------------------------------------------------------
# Mobile QR Video Upload & Live-Hallen-Tagger (.davidtags) Inbox / Sync
# ---------------------------------------------------------------------------


@router.post("/mobile-upload/session")
def api_create_mobile_upload_session(request: Request, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    data = payload if isinstance(payload, dict) else {}
    bind_host, port, _ = _runtime_network_params(request)
    net = get_lan_network_info(bind_host=bind_host, port=port)
    chosen_host = str(data.get("host") or data.get("host_hint") or "").strip()
    if chosen_host:
        if chosen_host.startswith("http://") or chosen_host.startswith("https://"):
            host_hint = chosen_host.rstrip("/")
        elif ":" in chosen_host:
            host_hint = f"http://{chosen_host}"
        else:
            host_hint = f"http://{chosen_host}:{port}"
    else:
        host_hint = net["preferred_url"]
    raw_team_id = data.get("team_id")
    team_id = None
    if raw_team_id not in (None, ""):
        try:
            team_id = int(raw_team_id)
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="Ungültige team_id.")
    labels = _normalize_labels(data.get("labels")) if "labels" in data else _get_default_video_labels()
    try:
        return create_mobile_upload_session(team_id=team_id, labels=labels, host_hint=host_hint)
    except RuntimeError as exc:
        raise HTTPException(status_code=429, detail=str(exc))


@router.get("/mobile-upload/{token}/status")
def api_mobile_upload_status(token: str) -> dict[str, Any]:
    sess = get_mobile_upload_session(token)
    if not sess:
        raise HTTPException(status_code=404, detail="Upload-Session nicht gefunden oder abgelaufen.")
    return sess


@router.get("/mobile-upload/{token}/qr.svg")
def api_mobile_upload_qr(token: str, size: int = Query(280)) -> Response:
    sess = get_mobile_upload_session(token)
    if not sess:
        raise HTTPException(status_code=404, detail="Upload-Session nicht gefunden oder abgelaufen.")
    qr_url = str(sess["upload_url"])
    try:
        svg = generate_qr_svg(qr_url, border=4, size_px=max(140, min(800, int(size or 280))))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(
        content=svg,
        media_type="image/svg+xml; charset=utf-8",
        headers={
            "Cache-Control": "no-store",
            "X-QR-Target-Url": qr_url,
        },
    )


@router.post("/mobile-upload/{token}/upload")
async def api_mobile_upload_video(
    token: str,
    request: Request,
    filename: str = Query("mobile_video.mp4"),
    title: Optional[str] = Query(None),
    team_id: Optional[int] = Query(None),
    opponent: str = Query(""),
    match_date: str = Query(""),
    camera_angle: Optional[str] = Query(None),
) -> dict[str, Any]:
    content_length: Optional[int] = None
    raw_cl = request.headers.get("content-length")
    if raw_cl:
        try:
            content_length = int(raw_cl)
        except (ValueError, TypeError):
            content_length = None

    try:
        saved = await save_mobile_uploaded_video_async(
            token=token,
            raw_filename=filename,
            stream_chunks=request.stream(),
            content_length=content_length,
            team_id=team_id,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except DiskSpaceError as exc:
        raise HTTPException(status_code=507, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

    out_path = Path(saved["file_path"])
    defs = get_settings()["defaults"]
    eff_angle = camera_angle if camera_angle is not None else defs.get("default_camera_angle", "auto")
    eff_labels = saved.get("labels") if saved.get("labels") else _get_default_video_labels()

    try:
        video = _create_video_record(
            out_path,
            title=title or Path(saved["raw_filename"]).stem,
            team_id=saved.get("team_id"),
            opponent=opponent,
            match_date=match_date,
            labels=eff_labels,
            camera_angle=eff_angle,
            original_filename=saved["raw_filename"],
        )
    except Exception as exc:
        out_path.unlink(missing_ok=True)
        mark_mobile_upload_error(token, str(exc))
        raise HTTPException(status_code=400, detail=str(exc))

    updated_sess = mark_mobile_upload_complete(token, int(video["id"]))
    return {"ok": True, "video": video, "session": updated_sess}


@router.get("/live-tags/inbox")
def api_list_live_tags_inbox() -> list[dict[str, Any]]:
    return list_live_tags_inbox()


@router.post("/live-tags/inbox")
def api_submit_live_tags_inbox(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    try:
        return save_live_tags_to_inbox(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=507, detail=str(exc))


@router.delete("/live-tags/inbox/{inbox_id}")
def api_delete_live_tags_inbox(inbox_id: str) -> dict[str, Any]:
    try:
        deleted = delete_live_tags_inbox(inbox_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not deleted:
        raise HTTPException(status_code=404, detail="Live-Tags-Eintrag nicht gefunden.")
    return {"ok": True, "inbox_id": inbox_id}


@router.post("/videos/{video_id}/import-live-tags")
def api_import_live_tags_into_video(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    data = payload if isinstance(payload, dict) else {}
    packet = data.get("packet")
    inbox_id = str(data.get("inbox_id") or "").strip()
    if not isinstance(packet, dict):
        if inbox_id:
            try:
                entry = get_live_tags_inbox_item(inbox_id)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
            if not entry:
                raise HTTPException(status_code=404, detail="Live-Tags-Paket im Posteingang nicht gefunden.")
            packet = entry["packet"]
        else:
            raise HTTPException(status_code=400, detail="Bitte 'packet' oder 'inbox_id' angeben.")

    raw_k1 = data.get("video_kickoff_1", 0.0)
    raw_k2 = data.get("video_kickoff_2")
    raw_pre = data.get("pre_roll", 5.0)
    raw_post = data.get("post_roll", 4.0)
    try:
        k1 = float(raw_k1 or 0.0)
        k2 = float(raw_k2) if raw_k2 not in (None, "") else None
        pre = float(raw_pre if raw_pre is not None else 5.0)
        post = float(raw_post if raw_post is not None else 4.0)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Ungültige Zeitwerte für Import.")

    try:
        result = import_live_tags_into_video(
            video_id=video_id,
            packet=packet,
            video_kickoff_1=k1,
            video_kickoff_2=k2,
            pre_roll=pre,
            post_roll=post,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if inbox_id and bool(data.get("delete_from_inbox", False)):
        try:
            delete_live_tags_inbox(inbox_id)
        except Exception:
            pass

    return result


# ---------------------------------------------------------------------------
# Player Showcase / Scouting-Reel Studio (100 % local, no AI)
# ---------------------------------------------------------------------------

from . import showcase as _sc  # noqa: E402  (kept local to avoid import cycles at module top)


def _sc_lang(request: Request) -> str:
    try:
        settings_lang = get_settings().get("defaults", {}).get("language")
    except Exception:
        settings_lang = None
    return resolve_request_lang(request, settings_lang)


def _sc_project_or_404(project_id: int) -> dict[str, Any]:
    proj = _sc.get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Showcase-Projekt nicht gefunden.")
    return proj


@router.get("/showcase/meta")
def api_showcase_meta() -> dict[str, Any]:
    return {"meta": _sc.meta_payload(), "templates": _sc.templates_payload()}


@router.post("/showcase/quick-player")
def api_showcase_quick_player(request: Request, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    raw_num = (payload or {}).get("jersey_number")
    jersey = _safe_int(raw_num, None, "jersey_number")
    if jersey is None or not (0 <= jersey <= 99):
        raise HTTPException(status_code=400, detail="Bitte eine Trikotnummer zwischen 0 und 99 eingeben.")
    try:
        return _sc.create_quick_player(jersey, str((payload or {}).get("name") or ""), _sc_lang(request))
    except ValueError:
        raise HTTPException(status_code=400, detail="Bitte eine Trikotnummer zwischen 0 und 99 eingeben.")


@router.get("/showcase/profiles/{player_id}")
def api_showcase_get_profile(player_id: int, request: Request) -> dict[str, Any]:
    data = _sc.load_profile(player_id)
    if not data:
        raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
    data["stats"] = _sc.compute_player_stats(player_id)
    return data


@router.put("/showcase/profiles/{player_id}")
def api_showcase_put_profile(player_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    try:
        data = _sc.save_profile(player_id, payload or {})
    except KeyError:
        raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
    data["stats"] = _sc.compute_player_stats(player_id)
    return data


@router.get("/showcase/players/{player_id}/clips")
def api_showcase_player_clips(player_id: int, request: Request) -> dict[str, Any]:
    with get_db() as conn:
        if not conn.execute("SELECT id FROM players WHERE id = ?", (player_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
    clips = _sc.list_player_clips(player_id, _sc_lang(request))
    suggested = set(_sc.auto_pick(clips, 12))
    for c in clips:
        c["suggested"] = int(c["id"]) in suggested
    return {"clips": clips, "suggested_ids": [c["id"] for c in clips if c["suggested"]]}


@router.get("/showcase/projects")
def api_showcase_list_projects(player_id: Optional[int] = Query(None)) -> list[dict[str, Any]]:
    return _sc.list_projects(player_id)


@router.post("/showcase/projects")
def api_showcase_create_project(request: Request, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    pid = _safe_int(payload.get("player_id"), None, "player_id")
    if not pid:
        raise HTTPException(status_code=400, detail="Bitte zuerst einen Spieler wählen.")
    try:
        return _sc.create_project(pid, str(payload.get("name") or ""), str(payload.get("template_key") or "broadcast"), _sc_lang(request))
    except KeyError:
        raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")


@router.get("/showcase/projects/{project_id}")
def api_showcase_get_project(project_id: int, request: Request) -> dict[str, Any]:
    proj = _sc_project_or_404(project_id)
    clips = [c for c in _sc.load_render_clips(proj, _sc_lang(request))]
    proj["planned_seconds"] = _sc.plan_duration(proj, [c for c in clips if not c.get("missing")])
    proj["missing_clip_ids"] = [int(c["id"]) for c in clips if c.get("missing")]
    proj["auto_spotlights"] = {str(c["id"]): c["fx"].get("auto_spotlight") for c in clips if c["fx"].get("auto_spotlight")}
    return proj


@router.put("/showcase/projects/{project_id}")
def api_showcase_update_project(project_id: int, request: Request, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    proj = _sc.update_project(project_id, payload or {}, _sc_lang(request))
    if not proj:
        raise HTTPException(status_code=404, detail="Showcase-Projekt nicht gefunden.")
    clips = [c for c in _sc.load_render_clips(proj, _sc_lang(request)) if not c.get("missing")]
    proj["planned_seconds"] = _sc.plan_duration(proj, clips)
    return proj


@router.delete("/showcase/projects/{project_id}")
def api_showcase_delete_project(project_id: int) -> dict[str, Any]:
    if not _sc.delete_project(project_id):
        raise HTTPException(status_code=404, detail="Showcase-Projekt nicht gefunden.")
    return {"ok": True}


@router.post("/showcase/projects/{project_id}/auto-pick")
def api_showcase_auto_pick(project_id: int, request: Request, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    proj = _sc_project_or_404(project_id)
    count = int(_sc._clamp((payload or {}).get("count"), 3, _sc.MAX_ITEMS, 12))
    order = str((payload or {}).get("order") or proj["options"].get("order") or "best")
    clips = _sc.list_player_clips(int(proj["player_id"]), _sc_lang(request))
    picked = _sc.auto_pick(clips, count, 150.0 if count <= 15 else 300.0, "chrono" if order == "chrono" else "best")
    old_fx = {int(it["clip_id"]): it["fx"] for it in proj["items"]}
    items = [{"clip_id": cid, "enabled": True, "fx": old_fx.get(cid, {})} for cid in picked]
    return api_showcase_update_project(project_id, request, {"items": items})


@router.post("/showcase/projects/{project_id}/export")
def api_showcase_export(project_id: int, request: Request, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    proj = _sc_project_or_404(project_id)
    if payload:
        upd = _sc.update_project(project_id, {"options": {**proj["options"], **(payload.get("options") or {})}}, _sc_lang(request))
        proj = upd or proj
    existing = find_active_job("export", target_key=f"showcase:{project_id}")
    if existing:
        return {"job_id": existing["id"], "already_running": True}
    if not any(it.get("enabled") for it in proj["items"]):
        raise HTTPException(status_code=400, detail=i18n_t("backend.showcase.err_no_scenes", _sc_lang(request)))
    _assert_disk_space(EXPORTS_DIR, min_free_mb=400.0)
    cfg = get_settings()
    cpu_profile = str(cfg.get("ai", {}).get("cpu_profile") or "balanced")
    job_id = _sc.start_showcase_export(proj, _sc_lang(request), cpu_profile)
    return {"job_id": job_id}


@router.get("/showcase/projects/{project_id}/preview/{kind}")
def api_showcase_preview(project_id: int, kind: str, request: Request, profile: str = Query("scout_16x9")) -> Response:
    proj = _sc_project_or_404(project_id)
    if kind not in ("intro", "outro", "scene"):
        raise HTTPException(status_code=400, detail="Ungültige Vorschau.")
    prof = profile if profile in _sc.PROFILES else "scout_16x9"
    try:
        data = _sc.preview_png(proj, kind, prof, _sc_lang(request))
    except Exception as exc:  # noqa: BLE001 - preview must never crash the UI
        raise HTTPException(status_code=500, detail=f"Vorschau fehlgeschlagen: {str(exc)[:200]}")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/showcase/templates/{template_key}/preview")
def api_showcase_template_preview(template_key: str, request: Request, player_id: int = Query(...), profile: str = Query("scout_16x9")) -> Response:
    if template_key not in _sc.TEMPLATE_BY_KEY:
        raise HTTPException(status_code=404, detail="Vorlage nicht gefunden.")
    prof = profile if profile in _sc.PROFILES else "scout_16x9"
    try:
        data = _sc.template_preview_png(template_key, player_id, _sc_lang(request), prof)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Vorschau fehlgeschlagen: {str(exc)[:200]}")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/showcase/clips/{clip_id}/frame")
def api_showcase_clip_frame(clip_id: int, offset: float = Query(0.3)) -> Response:
    data = _sc.clip_frame_jpg(clip_id, offset)
    if not data:
        raise HTTPException(status_code=404, detail="Standbild nicht verfügbar (Video offline?).")
    return Response(content=data, media_type="image/jpeg")


@router.post("/showcase/assets")
async def api_showcase_upload_asset(request: Request, kind: str = Query(...)) -> dict[str, Any]:
    if kind not in _sc.ASSET_KINDS:
        raise HTTPException(status_code=400, detail="Ungültiger Bild-Typ.")
    try:
        declared = int(request.headers.get("content-length") or 0)
    except ValueError:
        declared = 0
    if declared > _sc.MAX_ASSET_BYTES:
        raise HTTPException(status_code=413, detail="Bild ist zu groß (max. 15 MB).")
    body = await request.body()
    try:
        name = _sc.save_asset(kind, body)
    except ValueError:
        raise HTTPException(status_code=400, detail="Das Bild konnte nicht gelesen werden. Bitte JPG oder PNG bis 15 MB verwenden.")
    except OSError as exc:
        raise HTTPException(status_code=507, detail=str(exc))
    return {"asset": name, "url": f"/api/showcase/assets/{name}"}


@router.get("/showcase/assets/{name}")
def api_showcase_get_asset(name: str):
    p = _sc.asset_path(name)
    if not p:
        raise HTTPException(status_code=404, detail="Bild nicht gefunden.")
    return FileResponse(str(p), media_type="image/png" if p.suffix == ".png" else "image/jpeg")


# ---------------------------------------------------------------------------
# 3-Säulen-Modell: Projects, Multi-Video Overnight Queue & Global Player Inbox
# ---------------------------------------------------------------------------

@router.post("/system/pick-native-files")
def api_pick_native_files() -> dict[str, Any]:
    return open_native_files_dialog()


@router.get("/projects")
def api_list_projects(include_done: bool = Query(True)) -> list[dict[str, Any]]:
    return _proj.list_projects(include_done=include_done)


@router.post("/projects")
def api_create_project(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    try:
        return _proj.create_project(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/projects/{project_id}")
def api_get_project(project_id: int) -> dict[str, Any]:
    out = _proj.get_project(project_id)
    if not out:
        raise HTTPException(status_code=404, detail="Projekt nicht gefunden.")
    return out


@router.put("/projects/{project_id}")
def api_update_project(project_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    out = _proj.update_project(project_id, payload)
    if not out:
        raise HTTPException(status_code=404, detail="Projekt nicht gefunden.")
    return out


@router.delete("/projects/{project_id}")
def api_delete_project(project_id: int) -> dict[str, Any]:
    ok = _proj.delete_project(project_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Projekt nicht gefunden.")
    return {"ok": True}


@router.post("/projects/{project_id}/clips")
def api_attach_project_clip(project_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    clip_id = _safe_int(payload.get("clip_id"), None, "clip_id")
    if not clip_id:
        raise HTTPException(status_code=400, detail="clip_id ist erforderlich.")
    ok = _proj.attach_clip_to_project(project_id, int(clip_id))
    if not ok:
        raise HTTPException(status_code=404, detail="Projekt oder Clip nicht gefunden.")
    return {"ok": True, "project_id": project_id, "clip_id": int(clip_id)}


@router.delete("/projects/{project_id}/clips/{clip_id}")
def api_detach_project_clip(project_id: int, clip_id: int) -> dict[str, Any]:
    _proj.detach_clip_from_project(project_id, clip_id)
    return {"ok": True}


def _upsert_club_directory_entry(
    conn: Any,
    club_name: str,
    age_group: str = "",
    league: str = "Eigene Einträge",
    team_label: str = "",
    region: str = "",
    season: str = "2026/2027",
    country: str = "CUSTOM",
    is_builtin: int = 0,
) -> Optional[dict[str, Any]]:
    cname = str(club_name or "").strip()[:120]
    if not cname:
        return None
    ag = str(age_group or "").strip()[:80]
    lg = str(league or "Eigene Einträge").strip()[:100] or "Eigene Einträge"
    tl = str(team_label or "").strip()[:40]
    rg = str(region or "").strip()[:80]
    sn = str(season or "2026/2027").strip()[:30]
    ctry = str(country or "CUSTOM").strip().upper()[:12] or "CUSTOM"
    existing = conn.execute(
        """
        SELECT * FROM club_directory
        WHERE LOWER(TRIM(club_name)) = LOWER(TRIM(?))
          AND LOWER(TRIM(COALESCE(age_group, ''))) = LOWER(TRIM(?))
        LIMIT 1
        """,
        (cname, ag),
    ).fetchone()
    if existing:
        d = dict(existing)
        d["is_builtin"] = bool(d.get("is_builtin", 0))
        d["country"] = str(d.get("country") or "DE")
        return d
    now = utc_now_iso()
    cur = conn.execute(
        """
        INSERT OR IGNORE INTO club_directory
            (club_name, team_label, league, age_group, region, season, country, is_builtin, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (cname, tl, lg, ag, rg, sn, ctry, int(bool(is_builtin)), now),
    )
    row = conn.execute("SELECT * FROM club_directory WHERE id = ?", (cur.lastrowid,)).fetchone()
    if not row:
        row = conn.execute(
            "SELECT * FROM club_directory WHERE LOWER(TRIM(club_name)) = LOWER(TRIM(?)) LIMIT 1",
            (cname,),
        ).fetchone()
    if not row:
        return None
    d = dict(row)
    d["is_builtin"] = bool(d.get("is_builtin", 0))
    d["country"] = str(d.get("country") or ctry)
    return d


@router.get("/clubs/history")
def api_club_history(club: str = Query("")) -> list[dict[str, Any]]:
    return _proj.get_club_history(club)


@router.get("/clubs/directory")
def api_club_directory(
    league: str = Query(""),
    age_group: str = Query(""),
    country: str = Query(""),
    q: str = Query(""),
) -> dict[str, Any]:
    lg_f = str(league or "").strip()
    ag_f = str(age_group or "").strip().lower()
    ctry_f = str(country or "").strip().upper()
    q_f = str(q or "").strip().lower()
    with get_db() as conn:
        all_rows = conn.execute(
            "SELECT * FROM club_directory ORDER BY is_builtin DESC, country ASC, league ASC, club_name ASC"
        ).fetchall()
        league_order: list[str] = []
        seen_lg: set[str] = set()
        country_counts: dict[str, int] = {}
        items: list[dict[str, Any]] = []
        unique_map: dict[str, str] = {}

        def _add_unique(name: Any) -> None:
            s = str(name or "").strip()
            if not s:
                return
            k = s.lower()
            if k not in unique_map:
                unique_map[k] = s

        for r in all_rows:
            ctry = str(r["country"] if "country" in r.keys() and r["country"] else ("DE" if r["is_builtin"] else "CUSTOM")).strip().upper()
            country_counts[ctry] = country_counts.get(ctry, 0) + 1
            lg = str(r["league"] or "").strip()
            if lg and lg not in seen_lg:
                seen_lg.add(lg)
                league_order.append(lg)
            _add_unique(r["club_name"])

            if ctry_f and ctry_f != "ALL" and ctry != ctry_f:
                continue
            if lg_f and lg_f.lower() != "all" and lg.lower() != lg_f.lower():
                continue
            ag = str(r["age_group"] or "").strip()
            if ag_f and ag_f not in ag.lower():
                continue
            if q_f:
                hay = f"{r['club_name']} {r['team_label']} {lg} {ag} {r['region']} {ctry}".lower()
                if q_f not in hay:
                    continue
            d = dict(r)
            d["is_builtin"] = bool(d.get("is_builtin", 0))
            d["country"] = ctry
            lp = str(d.get("logo_path") or "").strip()
            has_logo = bool(lp)
            d["has_custom_logo"] = has_logo
            d["logo_url"] = f"/api/clubs/directory/{d['id']}/logo?v={'c' + lp if has_logo else 'svg'}"
            items.append(d)

        for trow in conn.execute("SELECT club FROM teams WHERE TRIM(COALESCE(club, '')) != ''").fetchall():
            _add_unique(trow["club"])
        for vrow in conn.execute("SELECT home_club, opponent_club, opponent FROM videos").fetchall():
            _add_unique(vrow["home_club"])
            _add_unique(vrow["opponent_club"] or vrow["opponent"])

    preferred_leagues = [
        "Regionalliga Nord mA",
        "Regionalliga Nord mB",
        "Regionalliga Nord wA",
        "Regionalliga Nord wB",
        "JBLH / HRN Nord (Nachbarn & Quali)",
        "FAP Sub-20 Masc. (PO.04 / NXT 20)",
        "FAP Sub-18 Masc. 1.ª Div. (PO.06)",
        "FAP Sub-18 Fem. (PO.12)",
        "FAP Sub-16 Masc. (PO.08)",
        "FAP Sub-16 Fem. (PO.13)",
        "FAP Sub-20 Fem. & Sub-14 / Ilhas",
    ]
    ordered_leagues = [lg for lg in preferred_leagues if lg in seen_lg]
    for lg in league_order:
        if lg not in ordered_leagues:
            ordered_leagues.append(lg)

    country_order = [cm["code"] for cm in COUNTRY_META]
    countries = [
        {"code": c, "count": country_counts[c]}
        for c in country_order
        if country_counts.get(c, 0) > 0
    ]
    for c, cnt in sorted(country_counts.items()):
        if c not in country_order:
            countries.append({"code": c, "count": cnt})

    country_meta_out = [
        {
            "code": c["code"],
            "flag": COUNTRY_META_MAP.get(c["code"], {}).get("flag", "🌍"),
            "name": COUNTRY_META_MAP.get(c["code"], {}).get("name", c["code"]),
            "count": c["count"],
        }
        for c in countries
    ]

    return {
        "countries": countries,
        "country_meta": country_meta_out,
        "leagues": ordered_leagues,
        "items": items,
        "unique_clubs": sorted(unique_map.values(), key=lambda x: x.lower()),
    }


@router.post("/clubs/directory")
def api_create_club_directory_entry(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    cname = str(payload.get("club_name") or "").strip()[:120]
    if not cname:
        raise HTTPException(status_code=400, detail="Vereinsname ist erforderlich.")
    with get_db() as conn:
        entry = _upsert_club_directory_entry(
            conn,
            club_name=cname,
            age_group=str(payload.get("age_group") or ""),
            league=str(payload.get("league") or "Eigene Einträge"),
            team_label=str(payload.get("team_label") or ""),
            region=str(payload.get("region") or ""),
            season=str(payload.get("season") or "2026/2027"),
            country=str(payload.get("country") or "CUSTOM"),
            is_builtin=0,
        )
    if not entry:
        raise HTTPException(status_code=400, detail="Eintrag konnte nicht angelegt werden.")
    return entry


@router.delete("/clubs/directory/{entry_id}")
def api_delete_club_directory_entry(entry_id: int) -> dict[str, Any]:
    with get_db() as conn:
        delete_custom_club_logo(conn, int(entry_id))
        cur = conn.execute("DELETE FROM club_directory WHERE id = ?", (int(entry_id),))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Vereinseintrag nicht gefunden.")
    return {"ok": True}


@router.get("/clubs/directory/{entry_id}/logo")
def api_get_club_logo(entry_id: int) -> Response:
    with get_db() as conn:
        row = conn.execute(
            "SELECT club_name, country, primary_color, secondary_color, logo_path FROM club_directory WHERE id = ?",
            (int(entry_id),),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Vereinseintrag nicht gefunden.")
    lp = str(row["logo_path"] or "").strip()
    if lp:
        local_file = get_club_logos_dir() / Path(lp).name
        if local_file.exists() and local_file.is_file():
            mime = MIME_BY_EXT.get(local_file.suffix.lower(), "application/octet-stream")
            return FileResponse(
                str(local_file),
                media_type=mime,
                headers={"Cache-Control": "public, max-age=3600"},
            )
    svg = generate_club_crest_svg(
        str(row["club_name"] or ""),
        str(row["primary_color"] or ""),
        str(row["secondary_color"] or ""),
        str(row["country"] or ""),
    )
    return Response(
        content=svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.post("/clubs/directory/{entry_id}/logo/upload")
async def api_upload_club_logo(
    entry_id: int,
    request: Request,
    filename: str = Query("logo.png"),
) -> dict[str, Any]:
    raw = await request.body()
    try:
        with get_db() as conn:
            return save_custom_club_logo(conn, int(entry_id), raw, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/clubs/directory/{entry_id}/logo/fetch")
def api_fetch_club_logo(entry_id: int) -> dict[str, Any]:
    with get_db() as conn:
        res = fetch_club_logo_locally(conn, int(entry_id))
    return res


@router.delete("/clubs/directory/{entry_id}/logo")
def api_delete_club_logo(entry_id: int) -> dict[str, Any]:
    with get_db() as conn:
        ok = delete_custom_club_logo(conn, int(entry_id))
    if not ok:
        raise HTTPException(status_code=404, detail="Vereinseintrag nicht gefunden.")
    return {"ok": True, "logo_url": f"/api/clubs/directory/{int(entry_id)}/logo?v=svg"}


@router.post("/clubs/directory/import-logos-folder")
def api_import_club_logos_folder(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    folder_str = str(payload.get("folder_path") or "").strip().strip('"')
    if payload.get("pick_folder") and not folder_str:
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            folder_str = filedialog.askdirectory(title="Ordner mit Vereinslogos (PNG / JPG / SVG) wählen") or ""
            root.destroy()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Ordner-Auswahl nicht verfügbar: {exc}")
    if not folder_str:
        return {"ok": True, "cancelled": True, "imported": 0, "matched": [], "unmatched": []}
    with get_db() as conn:
        return import_logos_from_folder(conn, Path(folder_str))


@router.get("/players/{player_id}/history")
def api_player_history(player_id: int) -> dict[str, Any]:
    out = _proj.get_player_history(player_id)
    if not out:
        raise HTTPException(status_code=404, detail="Spieler nicht gefunden.")
    return out


@router.get("/videos/{video_id}/prep-preview")
def api_video_prep_preview(
    video_id: int,
    scene: int = Query(0),
    t: Optional[float] = Query(None),
) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    try:
        return generate_prep_preview(video, scene_index=scene, override_time=t)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Vorschau fehlgeschlagen: {exc}")


@router.get("/videos/{video_id}/prep-preview-image")
def api_video_prep_preview_image(video_id: int, scene: int = Query(0)):
    s_idx = max(0, min(3, int(scene or 0)))
    img_path = THUMBNAILS_DIR / f"prep_preview_v{video_id}_s{s_idx}.jpg"
    if not img_path.exists():
        legacy = THUMBNAILS_DIR / f"prep_preview_v{video_id}.jpg"
        if legacy.exists():
            img_path = legacy
        else:
            video = _get_video_or_404(video_id)
            try:
                generate_prep_preview(video, scene_index=s_idx)
            except Exception as exc:
                raise HTTPException(status_code=404, detail=str(exc))
    return FileResponse(str(img_path), media_type="image/jpeg")


@router.post("/videos/{video_id}/extract-clips")
def api_video_extract_clips(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    try:
        return extract_clips_from_index(video_id, payload)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/prep/queue")
def api_prep_queue_status() -> dict[str, Any]:
    return prep_queue_manager.get_status()


@router.post("/prep/queue")
def api_prep_queue_enqueue(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    raw_items = payload.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        raise HTTPException(status_code=400, detail="Mindestens ein Video für die Warteschlange angeben.")
    wake_lock = bool(payload.get("wake_lock", True))
    auto_start = bool(payload.get("auto_start", True))
    return prep_queue_manager.enqueue_videos(raw_items, wake_lock=wake_lock, auto_start=auto_start)


@router.post("/prep/queue/start")
def api_prep_queue_start(payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    wake_lock = bool((payload or {}).get("wake_lock", True))
    return prep_queue_manager.start_queue(wake_lock=wake_lock)


@router.post("/prep/queue/pause")
def api_prep_queue_pause() -> dict[str, Any]:
    return prep_queue_manager.pause_queue()


@router.post("/prep/queue/{queue_id}/pause")
def api_prep_queue_pause_item(queue_id: int) -> dict[str, Any]:
    return prep_queue_manager.pause_item(queue_id)


@router.post("/prep/queue/{queue_id}/resume")
def api_prep_queue_resume_item(queue_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    wake_lock = bool((payload or {}).get("wake_lock", True))
    return prep_queue_manager.resume_item(queue_id, wake_lock=wake_lock)


@router.delete("/prep/queue/{queue_id}")
def api_prep_queue_delete_item(queue_id: int) -> dict[str, Any]:
    return prep_queue_manager.remove_item(queue_id)


@router.post("/prep/playback-heartbeat")
def api_prep_playback_heartbeat() -> dict[str, Any]:
    record_playback_heartbeat()
    return {"ok": True}


_FUZZY_DIGIT_GROUPS = [
    {"8", "3", "6", "0", "9", "B"},
    {"1", "7", "4", "I"},
    {"5", "6", "S"},
    {"2", "7", "Z"},
    {"0", "O", "8"},
]


def _fuzzy_numbers_for(target_num: int) -> set[int]:
    t_str = str(int(target_num))
    sim_chars: list[set[str]] = []
    for ch in t_str:
        opts = {ch}
        for grp in _FUZZY_DIGIT_GROUPS:
            if ch in grp:
                opts |= {g for g in grp if g.isdigit()}
        sim_chars.append(opts)
    out = {int(target_num)}
    if len(sim_chars) == 1:
        for c in sim_chars[0]:
            out.add(int(c))
    elif len(sim_chars) == 2:
        for c1 in sim_chars[0]:
            for c2 in sim_chars[1]:
                out.add(int(c1 + c2))
    return out


@router.get("/inbox/unknown-players")
def api_inbox_unknown_players(
    status: str = Query("pending"),
    video_id: Optional[int] = Query(None),
    target_number: Optional[str] = Query(None),
    include_fuzzy: bool = Query(True),
) -> dict[str, Any]:
    """Cross-video player recognition inbox with color clustering & fuzzy focus-number filter."""
    eff_status = str(status or "pending").strip().lower()
    want_fuzzy_nums: Optional[set[int]] = None
    if target_number not in (None, ""):
        clean_num = re.sub(r"\D", "", str(target_number))
        if clean_num:
            tn = int(clean_num)
            want_fuzzy_nums = _fuzzy_numbers_for(tn) if include_fuzzy else {tn}

    with get_db() as conn:
        sql = """
            SELECT u.*, v.title AS video_title, v.match_date, v.opponent, v.opponent_club,
                   v.opponent_team_level, v.team_id AS video_team_id,
                   p.name AS resolved_player_name, p.jersey_number AS resolved_player_number
            FROM unknown_player_candidates u
            JOIN videos v ON v.id = u.video_id
            LEFT JOIN players p ON p.id = u.resolved_player_id
            WHERE 1=1
        """
        params: list[Any] = []
        if eff_status != "all":
            sql += " AND u.status = ?"
            params.append(eff_status)
        if video_id is not None and video_id > 0:
            sql += " AND u.video_id = ?"
            params.append(int(video_id))
        sql += " ORDER BY CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END, u.occurrences DESC, u.confidence DESC, u.id DESC"
        rows = conn.execute(sql, tuple(params)).fetchall()

        total_pending = int(
            conn.execute("SELECT COUNT(*) FROM unknown_player_candidates WHERE status = 'pending'").fetchone()[0] or 0
        )
        per_vid_rows = conn.execute(
            """
            SELECT u.video_id, v.title AS video_title, v.opponent_club, v.opponent_team_level, COUNT(*) AS cnt
            FROM unknown_player_candidates u
            JOIN videos v ON v.id = u.video_id
            WHERE u.status = 'pending'
            GROUP BY u.video_id
            ORDER BY cnt DESC, v.id DESC
            """
        ).fetchall()

        players_cache: dict[int, list[dict[str, Any]]] = {}
        items: list[dict[str, Any]] = []
        color_buckets: dict[str, dict[str, Any]] = {}

        for r in rows:
            vid = int(r["video_id"])
            if want_fuzzy_nums is not None:
                dn = r["detected_number"]
                if dn is None or int(dn) not in want_fuzzy_nums:
                    raw_low = str(r["raw_ocr"] or "").upper()
                    if not any(str(fn) in raw_low for fn in want_fuzzy_nums):
                        continue

            tid_key = int(r["team_id"] or r["video_team_id"] or 0)
            if tid_key not in players_cache:
                players_cache[tid_key] = _load_team_players_for_suggestions(conn, tid_key or None, vid)
            hydrated = _hydrate_unknown_candidate(r, team_players=players_cache[tid_key])
            hydrated["video_title"] = str(r["video_title"] or "")
            hydrated["match_date"] = str(r["match_date"] or "")
            hydrated["opponent_club"] = str(r["opponent_club"] or r["opponent"] or "")
            hydrated["opponent_team_level"] = str(r["opponent_team_level"] or "")
            hydrated["candidate_role"] = str(r["candidate_role"] or "") if "candidate_role" in r.keys() else ""
            items.append(hydrated)

            jhex = str(hydrated.get("jersey_color_hex") or "").strip().lower()
            if jhex and hydrated.get("status") == "pending":
                bucket = color_buckets.setdefault(jhex, {"hex": jhex, "count": 0, "candidate_ids": []})
                bucket["count"] += 1
                bucket["candidate_ids"].append(int(hydrated["id"]))

    color_clusters = sorted(color_buckets.values(), key=lambda x: x["count"], reverse=True)[:6]
    return {
        "total_pending": total_pending,
        "video_counts": [dict(pv) for pv in per_vid_rows],
        "color_clusters": color_clusters,
        "items": items,
    }


@router.post("/inbox/unknown-players/bulk-resolve")
def api_inbox_bulk_resolve(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    raw_ids = payload.get("candidate_ids") or []
    action = str(payload.get("action") or "").strip().lower()
    if action not in ("ignore", "mark_opponent", "mark_non_player"):
        raise HTTPException(status_code=400, detail="Erlaubte Bulk-Aktionen: 'mark_opponent', 'mark_non_player', 'ignore'.")
    resolved_count = 0
    for cid_raw in raw_ids if isinstance(raw_ids, list) else []:
        try:
            cid = int(cid_raw)
        except (TypeError, ValueError):
            continue
        try:
            api_resolve_unknown_player(cid, {
                "action": action,
                "opponent_club": payload.get("opponent_club", ""),
                "opponent_team_level": payload.get("opponent_team_level", ""),
            })
            resolved_count += 1
        except HTTPException:
            continue
    return {"ok": True, "resolved_count": resolved_count}


# ---------------------------------------------------------------------------
# Auto-Events: Stufe 1 (Scoreboard Goals), Stufe 2 (Tactics), Stufe 3 (Similar Plays)
# ---------------------------------------------------------------------------

@router.post("/videos/{video_id}/scoreboard/auto-detect")
def api_scoreboard_auto_detect(video_id: int) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=400, detail="Videodatei ist lokal nicht verfügbar.")
    res = auto_detect_scoreboard_roi(str(video["file_path"]), float(video.get("duration") or 0.0))
    return res


@router.put("/videos/{video_id}/scoreboard/roi")
def api_save_scoreboard_roi(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    roi_raw = payload.get("roi")
    if roi_raw in (None, {}, ""):
        roi_json = ""
    else:
        norm = normalize_roi(roi_raw)
        if not norm:
            raise HTTPException(status_code=400, detail="Ungültiger Spielstand-Bereich (ROI).")
        roi_json = safe_json_dumps(norm)
    with get_db() as conn:
        conn.execute("UPDATE videos SET scoreboard_roi_json = ? WHERE id = ?", (roi_json, video_id))
    return _get_video_or_404(video_id)


@router.post("/videos/{video_id}/auto-events/goals")
def api_start_auto_goals(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=400, detail="Videodatei ist lokal nicht verfügbar.")
    roi = normalize_roi(payload.get("roi") or video.get("scoreboard_roi"))
    if not roi:
        raise HTTPException(status_code=400, detail="Bitte zuerst den Spielstand-Bereich auswählen oder automatisch suchen.")
    team_a_is_own = payload.get("team_a_is_own")
    if team_a_is_own is not None:
        team_a_is_own = bool(team_a_is_own)
    step_sec = _safe_float(payload.get("step_sec"), 2.5, "step_sec")
    create_clips = bool(payload.get("create_clips", False))
    job_id = start_auto_goals_job(
        video,
        roi,
        team_a_is_own=team_a_is_own,
        step_sec=step_sec,
        create_clips=create_clips,
    )
    return {"ok": True, "job_id": job_id}


@router.post("/videos/{video_id}/auto-events/tactics")
def api_run_auto_tactics(video_id: int) -> dict[str, Any]:
    _get_video_or_404(video_id)
    return detect_tactical_events(video_id)


@router.post("/videos/{video_id}/auto-events/similar-plays")
def api_start_similar_plays(video_id: int, payload: dict[str, Any] = Body(default={})) -> dict[str, Any]:
    video = _get_video_or_404(video_id)
    if not video.get("file_exists"):
        raise HTTPException(status_code=400, detail="Videodatei ist lokal nicht verfügbar.")
    start_t = _safe_float(payload.get("start_time"), 0.0, "start_time") if payload.get("start_time") not in (None, "") else None
    end_t = _safe_float(payload.get("end_time"), 0.0, "end_time") if payload.get("end_time") not in (None, "") else None
    play_id = _safe_int(payload.get("play_id"), None, "play_id")
    min_sim = max(0.35, min(0.95, _safe_float(payload.get("min_similarity"), 0.62, "min_similarity")))
    top_k = max(1, min(30, _safe_int(payload.get("top_k"), 12, "top_k") or 12))
    job_id = start_similar_plays_job(
        video,
        start_time=start_t,
        end_time=end_t,
        play_id=play_id,
        min_similarity=min_sim,
        top_k=top_k,
    )
    return {"ok": True, "job_id": job_id}


@router.post("/videos/{video_id}/auto-events/create-clips")
def api_create_auto_event_clips(video_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    _get_video_or_404(video_id)
    events = payload.get("events")
    if not isinstance(events, list):
        raise HTTPException(status_code=400, detail="Liste 'events' ist erforderlich.")
    return create_clips_from_auto_events(video_id, events)
