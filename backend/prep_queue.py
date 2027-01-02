"""Overnight multi-video preparation queue, Windows Wake-Lock & instant index extraction."""

from __future__ import annotations

import ctypes
import logging
import os
import re
import threading
import time
from collections import defaultdict
from typing import Any, Optional

from .analyzer import (
    acquire_heavy_job_slot,
    create_job,
    is_job_cancelled,
    normalize_cpu_profile,
    release_heavy_job_slot,
    run_stage_a_analysis,
    run_stage_b_yolo_ocr,
    update_job,
)
from .db import get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .video_fingerprint import evaluate_reanalysis_guard

_LOGGER = logging.getLogger("david")

_ES_CONTINUOUS = 0x80000000
_ES_SYSTEM_REQUIRED = 0x00000001

_VALID_SCOPES = ("quick", "own_team", "target_players", "full_index")

_playback_lock = threading.Lock()
_last_playback_heartbeat_mono: float = 0.0


def record_playback_heartbeat() -> None:
    """Record active video playback so background indexing yields extra CPU briefly."""
    global _last_playback_heartbeat_mono
    with _playback_lock:
        _last_playback_heartbeat_mono = time.monotonic()


def is_playback_throttled() -> bool:
    with _playback_lock:
        if _last_playback_heartbeat_mono <= 0.0:
            return False
        return (time.monotonic() - _last_playback_heartbeat_mono) < 8.0


def playback_extra_yield() -> float:
    return 0.06 if is_playback_throttled() else 0.0


def _set_wake_lock(enabled: bool) -> bool:
    """Prevent Windows from entering idle sleep while an overnight queue runs."""
    if os.name != "nt":
        return False
    try:
        flags = (_ES_CONTINUOUS | _ES_SYSTEM_REQUIRED) if enabled else _ES_CONTINUOUS
        res = ctypes.windll.kernel32.SetThreadExecutionState(flags)
        return bool(res)
    except Exception as exc:
        _LOGGER.debug("SetThreadExecutionState failed: %s", exc)
        return False


def reset_stale_running_queue_items() -> int:
    """Reset any queue rows stuck in 'running' after an unexpected shutdown back to 'paused'."""
    now = utc_now_iso()
    try:
        with get_db() as conn:
            cur = conn.execute(
                """
                UPDATE analysis_queue
                SET status = 'paused',
                    error = '',
                    updated_at = ?
                WHERE status = 'running'
                """,
                (now,),
            )
            return int(cur.rowcount or 0)
    except Exception:
        return 0


def _normalize_scope(raw: Optional[str]) -> str:
    val = str(raw or "full_index").strip().lower()
    if val in _VALID_SCOPES:
        return val
    return "full_index"


def _normalize_int_list(raw: Any, min_val: int = 0, max_val: int = 999999) -> list[int]:
    if raw is None or raw == "":
        return []
    items = raw if isinstance(raw, (list, tuple, set)) else re.split(r"[,;\s]+", str(raw))
    out: list[int] = []
    seen: set[int] = set()
    for x in items:
        s = str(x).strip().lstrip("#")
        if not s:
            continue
        try:
            v = int(s)
        except (TypeError, ValueError):
            continue
        if min_val <= v <= max_val and v not in seen:
            seen.add(v)
            out.append(v)
    return out


class PrepQueueManager:
    """Singleton serial background worker for multi-video overnight preparation."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._worker_thread: Optional[threading.Thread] = None
        self._wake_lock_wanted = True
        self._wake_lock_active = False
        self._pause_all = False
        self._paused_item_ids: set[int] = set()
        self._active_queue_id: Optional[int] = None
        self._active_job_id: Optional[str] = None

    def is_running(self) -> bool:
        with self._lock:
            return self._worker_thread is not None and self._worker_thread.is_alive()

    def _ensure_worker_started(self, wake_lock: bool = True) -> None:
        with self._lock:
            self._pause_all = False
            self._wake_lock_wanted = bool(wake_lock)
            if self._worker_thread is not None and self._worker_thread.is_alive():
                return
            t = threading.Thread(target=self._run_loop, name="david-prep-queue", daemon=True)
            self._worker_thread = t
            t.start()

    def enqueue_videos(
        self,
        items: list[dict[str, Any]],
        wake_lock: bool = True,
        auto_start: bool = True,
    ) -> dict[str, Any]:
        if not items:
            return self.get_status()
        now = utc_now_iso()
        added_ids: list[int] = []
        skipped_items: list[dict[str, Any]] = []
        with get_db() as conn:
            for item in items:
                try:
                    video_id = int(item.get("video_id") or 0)
                except (TypeError, ValueError):
                    continue
                if video_id <= 0:
                    continue
                vrow = conn.execute(
                    """
                    SELECT id, title, analysis_status, analysis_progress_sec,
                           analysis_scope, analysis_engine_version, analyzed_modules_json
                    FROM videos WHERE id = ?
                    """,
                    (video_id,),
                ).fetchone()
                if not vrow:
                    continue

                scope = _normalize_scope(item.get("scope"))
                force_re = bool(item.get("force_reanalyze") or item.get("restart", False))
                guard = evaluate_reanalysis_guard(
                    dict(vrow),
                    requested_scope=scope,
                    want_stage_a=True,
                    want_stage_b=(scope != "quick"),
                    force=force_re,
                )
                if not guard["allowed"]:
                    skipped_items.append(
                        {
                            "video_id": video_id,
                            "title": str(vrow["title"] or ""),
                            "guard": guard,
                        }
                    )
                    continue
                target_pids = _normalize_int_list(item.get("target_player_ids"), 1, 999999999)
                target_jerseys = _normalize_int_list(item.get("target_jerseys"), 0, 99)
                own_hex = str(item.get("own_color_hex") or "").strip()
                opp_hex = str(item.get("opponent_color_hex") or "").strip()
                ref_hex = str(item.get("referee_color_hex") or "").strip()
                kit_profiles = item.get("kit_profiles") if isinstance(item.get("kit_profiles"), dict) else {}
                kit_profiles_json = safe_json_dumps(kit_profiles)
                if not own_hex and isinstance(kit_profiles.get("own"), list) and kit_profiles["own"]:
                    own_hex = str(kit_profiles["own"][0].get("jersey_hex") or "").strip()
                if not opp_hex and isinstance(kit_profiles.get("opponent"), list) and kit_profiles["opponent"]:
                    opp_hex = str(kit_profiles["opponent"][0].get("jersey_hex") or "").strip()
                if not ref_hex and isinstance(kit_profiles.get("referee"), list) and kit_profiles["referee"]:
                    ref_hex = str(kit_profiles["referee"][0].get("jersey_hex") or "").strip()
                skip_pauses = 1 if item.get("skip_pauses", True) else 0
                exclude_np = 1 if item.get("exclude_non_players", True) else 0
                cpu_profile = normalize_cpu_profile(item.get("cpu_profile", "balanced"))
                restart = bool(item.get("restart", False))

                # Resume partial video progress automatically unless user explicitly restarts
                start_ckpt = 0.0
                if not restart and str(vrow["analysis_status"] or "") == "partial":
                    start_ckpt = max(0.0, float(vrow["analysis_progress_sec"] or 0.0))

                # Replace any non-running pending/paused entry for the same video to avoid duplicates
                existing = conn.execute(
                    """
                    SELECT id, status, checkpoint_sec FROM analysis_queue
                    WHERE video_id = ? AND status IN ('queued', 'paused')
                    ORDER BY id DESC LIMIT 1
                    """,
                    (video_id,),
                ).fetchone()
                if existing:
                    eff_ckpt = start_ckpt if restart else max(start_ckpt, float(existing["checkpoint_sec"] or 0.0))
                    conn.execute(
                        """
                        UPDATE analysis_queue
                        SET scope = ?, target_player_ids_json = ?, target_jerseys_json = ?,
                            own_color_hex = ?, opponent_color_hex = ?, referee_color_hex = ?, kit_profiles_json = ?,
                            skip_pauses = ?, exclude_non_players = ?, cpu_profile = ?,
                            status = 'queued', checkpoint_sec = ?, error = '', updated_at = ?
                        WHERE id = ?
                        """,
                        (
                            scope,
                            safe_json_dumps(target_pids),
                            safe_json_dumps(target_jerseys),
                            own_hex,
                            opp_hex,
                            ref_hex,
                            kit_profiles_json,
                            skip_pauses,
                            exclude_np,
                            cpu_profile,
                            round(eff_ckpt, 2),
                            now,
                            int(existing["id"]),
                        ),
                    )
                    added_ids.append(int(existing["id"]))
                else:
                    cur = conn.execute(
                        """
                        INSERT INTO analysis_queue
                            (video_id, scope, target_player_ids_json, target_jerseys_json,
                             own_color_hex, opponent_color_hex, referee_color_hex, kit_profiles_json,
                             skip_pauses, exclude_non_players, cpu_profile,
                             status, progress_pct, checkpoint_sec, summary_json, error, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0.0, ?, '{}', '', ?, ?)
                        """,
                        (
                            video_id,
                            scope,
                            safe_json_dumps(target_pids),
                            safe_json_dumps(target_jerseys),
                            own_hex,
                            opp_hex,
                            ref_hex,
                            kit_profiles_json,
                            skip_pauses,
                            exclude_np,
                            cpu_profile,
                            round(start_ckpt, 2),
                            now,
                            now,
                        ),
                    )
                    added_ids.append(int(cur.lastrowid))

                # Optional structured match metadata save right alongside enqueue
                if any(
                    k in item
                    for k in (
                        "team_id",
                        "home_club",
                        "home_team_level",
                        "is_neutral_scouting",
                        "opponent_club",
                        "opponent_team_level",
                        "match_date",
                        "season_label",
                    )
                ):
                    v_full = conn.execute(
                        """
                        SELECT team_id, opponent, opponent_club, opponent_team_level,
                               home_club, home_team_level, is_neutral_scouting, match_date, season_label
                        FROM videos WHERE id = ?
                        """,
                        (video_id,),
                    ).fetchone()
                    if v_full:
                        n_neutral = (
                            1 if item.get("is_neutral_scouting") else 0
                        ) if "is_neutral_scouting" in item else int(v_full["is_neutral_scouting"] or 0)
                        n_team_id = v_full["team_id"]
                        n_home_club = str(item.get("home_club", v_full["home_club"] or "") or "").strip()
                        n_home_lvl = str(item.get("home_team_level", v_full["home_team_level"] or "") or "").strip()

                        if n_neutral:
                            if "team_id" in item and item.get("team_id") in (None, "", 0, "0"):
                                n_team_id = None
                        elif "team_id" in item and item.get("team_id") not in (None, "", 0, "0"):
                            try:
                                cand_tid = int(item["team_id"])
                            except (TypeError, ValueError):
                                cand_tid = 0
                            if cand_tid > 0:
                                trow = conn.execute(
                                    "SELECT id, name, club FROM teams WHERE id = ?",
                                    (cand_tid,),
                                ).fetchone()
                                if trow:
                                    n_team_id = int(trow["id"])
                                    if not n_home_club:
                                        n_home_club = str(trow["club"] or trow["name"] or "").strip()
                                    if not n_home_lvl and trow["club"] and trow["name"]:
                                        n_home_lvl = str(trow["name"]).strip()

                        n_club = str(item.get("opponent_club", v_full["opponent_club"] or "") or "").strip()
                        n_lvl = str(item.get("opponent_team_level", v_full["opponent_team_level"] or "") or "").strip()
                        n_date = str(item.get("match_date", v_full["match_date"] or "") or "").strip()
                        n_season = str(item.get("season_label", v_full["season_label"] or "") or "").strip()
                        n_opp = str(v_full["opponent"] or "").strip()
                        if n_club and not n_opp:
                            n_opp = f"{n_club} ({n_lvl})" if n_lvl else n_club
                        conn.execute(
                            """
                            UPDATE videos
                            SET team_id = ?, opponent = ?, opponent_club = ?, opponent_team_level = ?,
                                home_club = ?, home_team_level = ?, is_neutral_scouting = ?,
                                match_date = ?, season_label = ?
                            WHERE id = ?
                            """,
                            (
                                n_team_id,
                                n_opp,
                                n_club,
                                n_lvl,
                                n_home_club,
                                n_home_lvl,
                                n_neutral,
                                n_date,
                                n_season,
                                video_id,
                            ),
                        )

                        # Auto-register custom clubs into club_directory so future dropdowns find them
                        for cname, ag in ((n_home_club, n_home_lvl), (n_club, n_lvl)):
                            cname_s = str(cname or "").strip()[:120]
                            if not cname_s:
                                continue
                            ag_s = str(ag or "").strip()[:80]
                            exists_dir = conn.execute(
                                """
                                SELECT 1 FROM club_directory
                                WHERE LOWER(TRIM(club_name)) = LOWER(TRIM(?))
                                  AND LOWER(TRIM(COALESCE(age_group, ''))) = LOWER(TRIM(?))
                                LIMIT 1
                                """,
                                (cname_s, ag_s),
                            ).fetchone()
                            if not exists_dir:
                                conn.execute(
                                    """
                                    INSERT OR IGNORE INTO club_directory
                                        (club_name, team_label, league, age_group, region, season, is_builtin, created_at)
                                    VALUES (?, '', 'Eigene Einträge', ?, '', ?, 0, ?)
                                    """,
                                    (cname_s, ag_s, n_season or "2026/2027", now),
                                )

        with self._lock:
            for qid in added_ids:
                self._paused_item_ids.discard(qid)

        if auto_start and added_ids:
            self._ensure_worker_started(wake_lock=wake_lock)
        status = self.get_status()
        status["enqueued_ids"] = added_ids
        status["skipped_up_to_date"] = skipped_items
        return status

    def start_queue(self, wake_lock: bool = True) -> dict[str, Any]:
        now = utc_now_iso()
        with get_db() as conn:
            conn.execute(
                "UPDATE analysis_queue SET status = 'queued', error = '', updated_at = ? WHERE status = 'paused'",
                (now,),
            )
        with self._lock:
            self._paused_item_ids.clear()
        self._ensure_worker_started(wake_lock=wake_lock)
        return self.get_status()

    def pause_queue(self) -> dict[str, Any]:
        now = utc_now_iso()
        with self._lock:
            self._pause_all = True
        with get_db() as conn:
            conn.execute(
                "UPDATE analysis_queue SET status = 'paused', updated_at = ? WHERE status = 'queued'",
                (now,),
            )
        return self.get_status()

    def pause_item(self, queue_id: int) -> dict[str, Any]:
        qid = int(queue_id)
        now = utc_now_iso()
        with self._lock:
            self._paused_item_ids.add(qid)
        with get_db() as conn:
            conn.execute(
                "UPDATE analysis_queue SET status = 'paused', updated_at = ? WHERE id = ? AND status = 'queued'",
                (now, qid),
            )
        return self.get_status()

    def resume_item(self, queue_id: int, wake_lock: bool = True) -> dict[str, Any]:
        qid = int(queue_id)
        now = utc_now_iso()
        with self._lock:
            self._paused_item_ids.discard(qid)
        with get_db() as conn:
            row = conn.execute("SELECT id, status FROM analysis_queue WHERE id = ?", (qid,)).fetchone()
            if row and row["status"] in ("paused", "failed", "cancelled"):
                conn.execute(
                    "UPDATE analysis_queue SET status = 'queued', error = '', updated_at = ? WHERE id = ?",
                    (now, qid),
                )
        self._ensure_worker_started(wake_lock=wake_lock)
        return self.get_status()

    def remove_item(self, queue_id: int) -> dict[str, Any]:
        qid = int(queue_id)
        with self._lock:
            self._paused_item_ids.add(qid)
            is_active = self._active_queue_id == qid
            job_id = self._active_job_id if is_active else None
        if job_id:
            from .analyzer import cancel_job

            cancel_job(job_id)
        with get_db() as conn:
            conn.execute("DELETE FROM analysis_queue WHERE id = ?", (qid,))
        return self.get_status()

    def _should_pause(self, queue_id: int) -> bool:
        with self._lock:
            return self._pause_all or (queue_id in self._paused_item_ids)

    def _run_loop(self) -> None:
        try:
            with self._lock:
                want_wl = self._wake_lock_wanted
            if want_wl:
                self._wake_lock_active = _set_wake_lock(True)

            while True:
                if self._should_pause(-1):
                    break
                with get_db() as conn:
                    row = conn.execute(
                        """
                        SELECT q.*, v.title AS video_title, v.file_path, v.duration, v.fps, v.has_audio,
                               v.team_id, v.opponent, v.opponent_club, v.opponent_team_level,
                               v.match_date, v.court_calibration_json, v.camera_angle,
                               v.analysis_status, v.analysis_progress_sec
                        FROM analysis_queue q
                        JOIN videos v ON v.id = q.video_id
                        WHERE q.status = 'queued'
                        ORDER BY q.id ASC
                        LIMIT 1
                        """
                    ).fetchone()
                if not row:
                    break

                item = dict(row)
                qid = int(item["id"])
                vid_id = int(item["video_id"])
                scope = _normalize_scope(item.get("scope"))
                cpu_profile = normalize_cpu_profile(item.get("cpu_profile"))
                ckpt_sec = max(0.0, float(item.get("checkpoint_sec") or 0.0))
                target_pids = safe_json_loads(item.get("target_player_ids_json"), [])
                target_jerseys = safe_json_loads(item.get("target_jerseys_json"), [])

                if self._should_pause(qid):
                    with get_db() as conn:
                        conn.execute(
                            "UPDATE analysis_queue SET status = 'paused', updated_at = ? WHERE id = ?",
                            (utc_now_iso(), qid),
                        )
                    continue

                now = utc_now_iso()
                with get_db() as conn:
                    conn.execute(
                        "UPDATE analysis_queue SET status = 'running', error = '', updated_at = ? WHERE id = ?",
                        (now, qid),
                    )

                job_id = create_job(
                    "analyze",
                    vid_id,
                    f"📥 Vorbereitung ({scope}): {item.get('video_title') or ''}",
                    cpu_profile=cpu_profile,
                    video_title=str(item.get("video_title") or ""),
                    initial_status="queued",
                    phase="deep" if scope != "quick" else "quick",
                )
                with self._lock:
                    self._active_queue_id = qid
                    self._active_job_id = job_id

                acquired = False
                try:
                    acquired = acquire_heavy_job_slot(job_id)
                    if not acquired:
                        continue

                    video_dict = {
                        "id": vid_id,
                        "team_id": item.get("team_id"),
                        "title": item.get("video_title") or "",
                        "file_path": item.get("file_path") or "",
                        "duration": float(item.get("duration") or 0.0),
                        "fps": float(item.get("fps") or 25.0),
                        "has_audio": bool(item.get("has_audio")),
                        "opponent": item.get("opponent") or "",
                        "opponent_club": item.get("opponent_club") or "",
                        "opponent_team_level": item.get("opponent_team_level") or "",
                        "match_date": item.get("match_date") or "",
                        "court_calibration_json": item.get("court_calibration_json") or "",
                        "camera_angle": item.get("camera_angle") or "auto",
                    }

                    # Phase A: quick audio/pause markers if starting fresh
                    stage_a_summary: dict[str, Any] = {}
                    if ckpt_sec <= 0.05 and not self._should_pause(qid) and not is_job_cancelled(job_id):
                        stage_a_summary = run_stage_a_analysis(job_id, video_dict, cpu_profile=cpu_profile, quick_mode=True)
                        if stage_a_summary.get("cancelled"):
                            with get_db() as conn:
                                conn.execute(
                                    "UPDATE analysis_queue SET status = 'cancelled', updated_at = ? WHERE id = ?",
                                    (utc_now_iso(), qid),
                                )
                            continue

                    if scope == "quick":
                        dur = float(video_dict["duration"] or 0.0)
                        with get_db() as conn:
                            conn.execute(
                                """
                                UPDATE videos
                                SET analysis_status = 'indexed', analysis_progress_sec = ?,
                                    analysis_scope = 'quick', index_summary_json = ?
                                WHERE id = ?
                                """,
                                (round(dur, 2), safe_json_dumps({"stage_a": stage_a_summary, "index_scope": "quick"}), vid_id),
                            )
                            conn.execute(
                                """
                                UPDATE analysis_queue
                                SET status = 'completed', progress_pct = 100.0, checkpoint_sec = ?,
                                    summary_json = ?, updated_at = ?
                                WHERE id = ?
                                """,
                                (round(dur, 2), safe_json_dumps({"stage_a": stage_a_summary, "index_scope": "quick"}), utc_now_iso(), qid),
                            )
                        update_job(
                            job_id,
                            progress=100.0,
                            status="completed",
                            message=f"⚡ Blitz-Index fertig ({stage_a_summary.get('marker_count', 0)} Marker)!",
                            result={"stage_a": stage_a_summary},
                        )
                        continue

                    # Collect pause intervals to skip during deep indexing
                    pause_intervals: list[tuple[float, float]] = []
                    if bool(item.get("skip_pauses", 1)):
                        with get_db() as conn:
                            prows = conn.execute(
                                "SELECT timestamp, end_time FROM markers WHERE video_id = ? AND kind = 'pause' AND end_time IS NOT NULL",
                                (vid_id,),
                            ).fetchall()
                        pause_intervals = [
                            (float(r["timestamp"]), float(r["end_time"]))
                            for r in prows
                            if float(r["end_time"]) - float(r["timestamp"]) >= 4.0
                        ]

                    def _on_ckpt(sec: float, pct: float, summary: dict[str, Any]) -> None:
                        with get_db() as conn:
                            conn.execute(
                                """
                                UPDATE analysis_queue
                                SET checkpoint_sec = ?, progress_pct = ?, summary_json = ?, updated_at = ?
                                WHERE id = ? AND status = 'running'
                                """,
                                (round(sec, 2), round(pct, 1), safe_json_dumps(summary), utc_now_iso(), qid),
                            )

                    res_b = run_stage_b_yolo_ocr(
                        job_id,
                        video_dict,
                        sample_fps=2.0,
                        target_player_id=(int(target_pids[0]) if (scope == "target_players" and target_pids) else None),
                        create_clips=False,  # ZERO clip clutter during preparation indexing!
                        cpu_profile=cpu_profile,
                        index_scope=scope,
                        target_jerseys=(target_jerseys if isinstance(target_jerseys, list) else []),
                        own_color_hex=(item.get("own_color_hex") or None),
                        opponent_color_hex=(item.get("opponent_color_hex") or None),
                        referee_color_hex=(item.get("referee_color_hex") or None),
                        kit_profiles=(safe_json_loads(item.get("kit_profiles_json"), {}) or None),
                        exclude_non_players=bool(item.get("exclude_non_players", 1)),
                        skip_pause_intervals=pause_intervals,
                        resume_from_sec=ckpt_sec,
                        checkpoint_callback=_on_ckpt,
                        should_pause_callback=lambda: self._should_pause(qid),
                        extra_yield_callback=playback_extra_yield,
                    )

                    combined_summary = {"stage_a": stage_a_summary, "stage_b": res_b}
                    if res_b.get("cancelled"):
                        with get_db() as conn:
                            conn.execute(
                                "UPDATE analysis_queue SET status = 'cancelled', updated_at = ? WHERE id = ?",
                                (utc_now_iso(), qid),
                            )
                        continue

                    if res_b.get("paused"):
                        dur = max(1.0, float(video_dict["duration"] or 1.0))
                        p_sec = float(res_b.get("checkpoint_sec") or ckpt_sec)
                        p_pct = min(99.0, round((p_sec / dur) * 100.0, 1))
                        with get_db() as conn:
                            conn.execute(
                                """
                                UPDATE analysis_queue
                                SET status = 'paused', progress_pct = ?, checkpoint_sec = ?,
                                    summary_json = ?, updated_at = ?
                                WHERE id = ?
                                """,
                                (p_pct, round(p_sec, 2), safe_json_dumps(combined_summary), utc_now_iso(), qid),
                            )
                        update_job(
                            job_id,
                            progress=p_pct,
                            status="completed",
                            message=f"⏸ Pausiert bei {int(p_sec // 60)}:{int(p_sec % 60):02d} – jederzeit fortsetzbar.",
                            result=combined_summary,
                        )
                        continue

                    # Automatically derive Stufe 2 tactical markers (7m, fast break, 7v6) from saved tracks
                    try:
                        from .auto_events import detect_tactical_events

                        tact_res = detect_tactical_events(vid_id)
                        combined_summary["tactics_found"] = int(tact_res.get("total", 0))
                    except Exception as _tact_exc:
                        _LOGGER.debug("Auto tactics after Stage B skipped for video_id=%s: %s", vid_id, _tact_exc)

                    with get_db() as conn:
                        conn.execute(
                            """
                            UPDATE analysis_queue
                            SET status = 'completed', progress_pct = 100.0, checkpoint_sec = ?,
                                summary_json = ?, updated_at = ?
                            WHERE id = ?
                            """,
                            (round(max(float(video_dict["duration"] or 0.0), float(res_b.get("checkpoint_sec") or 0.0)), 2), safe_json_dumps(combined_summary), utc_now_iso(), qid),
                        )
                    update_job(
                        job_id,
                        progress=100.0,
                        status="completed",
                        message=f"✅ Spiel-Index fertig: {res_b.get('tracks_saved', 0)} Spuren, {len(res_b.get('recognized_numbers') or [])} Nummern.",
                        result=combined_summary,
                    )
                except Exception as exc:
                    _LOGGER.exception("Prep-Queue Fehler bei queue_id=%s video_id=%s", qid, vid_id)
                    with get_db() as conn:
                        conn.execute(
                            "UPDATE analysis_queue SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
                            (str(exc)[:400], utc_now_iso(), qid),
                        )
                    update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
                finally:
                    if acquired:
                        release_heavy_job_slot()
                    with self._lock:
                        self._active_queue_id = None
                        self._active_job_id = None
        finally:
            if self._wake_lock_active:
                _set_wake_lock(False)
                self._wake_lock_active = False

    def get_status(self) -> dict[str, Any]:
        with get_db() as conn:
            rows = conn.execute(
                """
                SELECT q.*, v.title AS video_title, v.duration, v.opponent, v.opponent_club,
                       v.opponent_team_level, v.home_club, v.home_team_level, v.is_neutral_scouting,
                       v.team_id, t.name AS team_name, t.club AS team_club,
                       v.match_date, v.analysis_status, v.analysis_progress_sec,
                       v.analysis_scope, v.storage_status
                FROM analysis_queue q
                JOIN videos v ON v.id = q.video_id
                LEFT JOIN teams t ON t.id = v.team_id
                ORDER BY
                    CASE q.status
                        WHEN 'running' THEN 0
                        WHEN 'queued' THEN 1
                        WHEN 'paused' THEN 2
                        WHEN 'failed' THEN 3
                        ELSE 4
                    END,
                    q.id DESC
                LIMIT 60
                """
            ).fetchall()
            open_unknowns = int(
                conn.execute("SELECT COUNT(*) FROM unknown_player_candidates WHERE status = 'pending'").fetchone()[0] or 0
            )
            indexed_videos = int(
                conn.execute("SELECT COUNT(*) FROM videos WHERE analysis_status = 'indexed'").fetchone()[0] or 0
            )
            partial_videos = int(
                conn.execute("SELECT COUNT(*) FROM videos WHERE analysis_status = 'partial'").fetchone()[0] or 0
            )

        items: list[dict[str, Any]] = []
        counts = defaultdict(int)
        for r in rows:
            d = dict(r)
            counts[d["status"]] += 1
            d["target_player_ids"] = safe_json_loads(d.pop("target_player_ids_json", "[]"), [])
            d["target_jerseys"] = safe_json_loads(d.pop("target_jerseys_json", "[]"), [])
            d["kit_profiles"] = safe_json_loads(d.pop("kit_profiles_json", "{}"), {})
            d["summary"] = safe_json_loads(d.pop("summary_json", "{}"), {})
            d["skip_pauses"] = bool(d.get("skip_pauses", 1))
            d["exclude_non_players"] = bool(d.get("exclude_non_players", 1))
            d["is_neutral_scouting"] = bool(int(d.get("is_neutral_scouting") or 0))
            d["home_club"] = str(d.get("home_club") or "")
            d["home_team_level"] = str(d.get("home_team_level") or "")
            d["team_name"] = str(d.get("team_name") or "")
            d["team_club"] = str(d.get("team_club") or "")
            items.append(d)

        return {
            "running": self.is_running(),
            "wake_lock_active": bool(self._wake_lock_active),
            "playback_throttled": is_playback_throttled(),
            "summary": {
                "queued": counts["queued"],
                "running": counts["running"],
                "paused": counts["paused"],
                "completed": counts["completed"],
                "failed": counts["failed"],
                "indexed_videos": indexed_videos,
                "partial_videos": partial_videos,
                "total_open_unknowns": open_unknowns,
            },
            "items": items,
        }


prep_queue_manager = PrepQueueManager()


def extract_clips_from_index(video_id: int, payload: dict[str, Any]) -> dict[str, Any]:
    """Instant (<0.2s) clip extraction from pre-built player_tracks index (zero video decoding)."""
    t0 = time.perf_counter()
    raw_pid = payload.get("player_id")
    player_id = int(raw_pid) if raw_pid not in (None, "", 0, "0") else None

    raw_jersey = payload.get("jersey_number")
    jersey_number: Optional[int] = None
    if raw_jersey not in (None, ""):
        jersey_number = int(str(raw_jersey).strip().lstrip("#"))

    team_filter = str(payload.get("team_label") or "").strip().lower()
    if team_filter not in ("", "own", "opponent", "all"):
        team_filter = ""

    raw_proj = payload.get("project_id")
    project_id = int(raw_proj) if raw_proj not in (None, "", 0, "0") else None

    pre_pad = max(0.0, min(10.0, float(payload.get("pre_pad", 1.5))))
    post_pad = max(0.0, min(10.0, float(payload.get("post_pad", 1.5))))
    merge_gap = max(0.5, min(20.0, float(payload.get("merge_gap", 4.0))))

    if player_id is None and jersey_number is None and team_filter not in ("own", "opponent"):
        raise ValueError("Bitte wähle einen Spieler, eine Trikotnummer oder 'own'/'opponent' aus.")

    now = utc_now_iso()
    num_re = re.compile(rf"(?<!\d){re.escape(str(jersey_number))}(?!\d)") if jersey_number is not None else None

    with get_db() as conn:
        vrow = conn.execute(
            "SELECT id, duration, opponent, opponent_club, opponent_team_level FROM videos WHERE id = ?",
            (video_id,),
        ).fetchone()
        if not vrow:
            raise LookupError("Video nicht gefunden.")
        duration = float(vrow["duration"] or 0.0)
        opp_label = str(vrow["opponent_club"] or vrow["opponent"] or "").strip()

        player_name = ""
        if player_id is not None:
            prow = conn.execute("SELECT name, jersey_number FROM players WHERE id = ?", (player_id,)).fetchone()
            if prow:
                player_name = str(prow["name"] or "")
                if jersey_number is None and prow["jersey_number"] is not None:
                    jersey_number = int(prow["jersey_number"])
                    num_re = re.compile(rf"(?<!\d){re.escape(str(jersey_number))}(?!\d)")

        trows = conn.execute(
            """
            SELECT id, track_id, player_id, predicted_number, raw_ocr, confidence, team_label, points_json, opponent_club
            FROM player_tracks
            WHERE video_id = ? AND team_label NOT IN ('referee', 'non_player')
            ORDER BY id ASC
            """,
            (video_id,),
        ).fetchall()
        total_tracks = len(trows)

        segs: list[tuple[float, float, float, str, Optional[int], str]] = []
        matching_tracks = 0
        for tr in trows:
            t_lbl = str(tr["team_label"] or "unknown").lower()
            if team_filter == "own" and t_lbl not in ("own_field", "own_gk"):
                continue
            if team_filter == "opponent" and t_lbl not in ("opponent", "opp_gk"):
                continue

            matched = False
            if player_id is not None and tr["player_id"] is not None and int(tr["player_id"]) == player_id:
                matched = True
            elif jersey_number is not None:
                if tr["predicted_number"] is not None and int(tr["predicted_number"]) == jersey_number:
                    matched = True
                elif tr["raw_ocr"] and num_re is not None and num_re.search(str(tr["raw_ocr"])):
                    matched = True
            elif team_filter in ("own", "opponent"):
                matched = True

            if not matched:
                continue

            pts = safe_json_loads(tr["points_json"], [])
            if not isinstance(pts, list) or not pts:
                continue
            times = [float(p.get("t", 0.0)) for p in pts if isinstance(p, dict)]
            if not times:
                continue
            matching_tracks += 1
            s = max(0.0, min(times) - pre_pad)
            e = max(s + 0.5, max(times) + post_pad)
            if duration > 0.0:
                e = min(duration, e)
            segs.append((s, e, float(tr["confidence"] or 0.5), str(tr["raw_ocr"] or ""), tr["predicted_number"], t_lbl))

        segs.sort(key=lambda x: x[0])
        merged: list[list[Any]] = []
        for s, e, conf, raw, pnum, t_lbl in segs:
            if merged and (s - merged[-1][1]) <= merge_gap:
                merged[-1][1] = max(merged[-1][1], e)
                merged[-1][2] = max(merged[-1][2], conf)
                if raw and raw not in merged[-1][3]:
                    merged[-1][3] = (merged[-1][3] + ", " + raw).strip(", ")
            else:
                merged.append([s, e, conf, raw, pnum, t_lbl])

        # Load existing clips to deduplicate overlapping windows cleanly
        existing_clips = conn.execute(
            "SELECT id, start_time, end_time, player_id, title FROM clips WHERE video_id = ?",
            (video_id,),
        ).fetchall()

        clip_ids: list[int] = []
        extracted_count = 0
        reused_count = 0

        for s, e, conf, raw, pnum, t_lbl in merged:
            if t_lbl == "opponent" and (team_filter == "opponent" or player_id is None):
                num_txt = f" #{pnum}" if pnum is not None else ""
                opp_txt = f" ({opp_label})" if opp_label else ""
                title = f"Gegner{num_txt}{opp_txt}"
                tags_json = '["szene","gegner"]'
            elif player_name and jersey_number is not None:
                title = f"Index: #{jersey_number} {player_name}"
                tags_json = '["szene"]'
            elif jersey_number is not None:
                title = f"Index: #{jersey_number}"
                tags_json = '["szene"]'
            else:
                title = "Index: Szene"
                tags_json = '["szene"]'

            found_existing_id: Optional[int] = None
            for ec in existing_clips:
                es, ee = float(ec["start_time"]), float(ec["end_time"])
                if abs(es - s) <= 3.0 and abs(ee - e) <= 3.5:
                    if player_id is not None and ec["player_id"] == player_id:
                        found_existing_id = int(ec["id"])
                        break
                    if player_id is None and str(ec["title"] or "") == title:
                        found_existing_id = int(ec["id"])
                        break
            if found_existing_id is not None:
                clip_ids.append(found_existing_id)
                reused_count += 1
            else:
                cur = conn.execute(
                    """
                    INSERT INTO clips
                        (video_id, start_time, end_time, title, player_id, play_id, tags_json,
                         defense_system, rating, notes, source, ai_confidence, raw_ocr_text, confirmed, created_at)
                    VALUES (?, ?, ?, ?, ?, NULL, ?, '', 'neutral', 'Sofort aus dem Spiel-Index abgerufen.',
                            'index_extract', ?, ?, 0, ?)
                    """,
                    (
                        video_id,
                        round(s, 2),
                        round(e, 2),
                        title,
                        player_id if t_lbl != "opponent" else None,
                        tags_json,
                        round(conf, 3),
                        raw,
                        now,
                    ),
                )
                new_cid = int(cur.lastrowid)
                clip_ids.append(new_cid)
                extracted_count += 1

        if project_id is not None and clip_ids:
            max_ord = int(
                conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM project_clips WHERE project_id = ?", (project_id,)).fetchone()[0] or 0
            )
            for idx, cid in enumerate(clip_ids):
                conn.execute(
                    "INSERT OR IGNORE INTO project_clips (project_id, clip_id, sort_order, added_at) VALUES (?, ?, ?, ?)",
                    (project_id, cid, max_ord + idx + 1, now),
                )
            conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "ok": True,
        "video_id": video_id,
        "extracted_count": extracted_count,
        "reused_count": reused_count,
        "clip_ids": clip_ids,
        "matching_tracks": matching_tracks,
        "total_tracks": total_tracks,
        "duration_ms": elapsed_ms,
    }
