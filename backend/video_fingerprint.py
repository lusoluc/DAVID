"""Fast video file fingerprinting & analysis engine version guard for DAVID 1.0."""

from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path
from typing import Any, Optional, Tuple

from .db import get_db, safe_json_dumps, safe_json_loads

_LOGGER = logging.getLogger("david")

ANALYSIS_ENGINE_VERSION = "2.2"
ANALYSIS_ENGINE_CHANGELOG = (
    "Kit-Picker 2.0 (Gegner-TW, Pipette), Scoreboard-Tor-OCR & 7m/Gegenstoß/7v6"
)

SCOPE_RANK: dict[str, int] = {
    "": 0,
    "quick": 1,
    "target_players": 2,
    "own_team": 3,
    "full_index": 4,
}

_CHUNK_BYTES = 256 * 1024  # 256 KB head + middle + tail


def parse_version_tuple(ver: Optional[str]) -> Tuple[int, ...]:
    """Parse version string like '2.2' or 'v2.10.1' into an integer tuple."""
    nums = [int(x) for x in re.findall(r"\d+", str(ver or ""))]
    return tuple(nums) if nums else (0,)


def compare_engine_versions(a: Optional[str], b: Optional[str]) -> int:
    """Return -1 if a < b, 0 if equal, +1 if a > b."""
    ta = list(parse_version_tuple(a))
    tb = list(parse_version_tuple(b))
    max_len = max(len(ta), len(tb))
    ta.extend([0] * (max_len - len(ta)))
    tb.extend([0] * (max_len - len(tb)))
    if ta < tb:
        return -1
    if ta > tb:
        return 1
    return 0


def compute_file_fingerprint(file_path: Path | str) -> str:
    """Compute fast sampled SHA-256 (<5 ms even on multi-GB MP4s): size + head/mid/tail 256 KB."""
    try:
        p = Path(file_path)
        if not p.exists() or not p.is_file():
            return ""
        size = int(p.stat().st_size)
        if size <= 0:
            return ""
        h = hashlib.sha256()
        h.update(f"v1:{size}:".encode("ascii"))
        with open(p, "rb") as fh:
            if size <= _CHUNK_BYTES * 3:
                h.update(fh.read())
            else:
                h.update(fh.read(_CHUNK_BYTES))
                mid_off = max(0, (size - _CHUNK_BYTES) // 2)
                fh.seek(mid_off)
                h.update(fh.read(_CHUNK_BYTES))
                fh.seek(max(0, size - _CHUNK_BYTES))
                h.update(fh.read(_CHUNK_BYTES))
        return h.hexdigest()[:32]
    except Exception as exc:
        _LOGGER.debug("Fingerprint computation failed for %s: %s", file_path, exc)
        return ""


def find_duplicate_video(conn: Any, file_path: Path, fp_hash: str) -> Tuple[Optional[int], str]:
    """Return (existing_video_id, reason) if same file content or path already exists in videos table."""
    if fp_hash:
        row = conn.execute(
            "SELECT id FROM videos WHERE file_fingerprint = ? ORDER BY id ASC LIMIT 1",
            (fp_hash,),
        ).fetchone()
        if row:
            return (int(row["id"]), "same_file_content")

    try:
        resolved_str = str(file_path.resolve())
    except Exception:
        resolved_str = str(file_path)

    row_p = conn.execute(
        "SELECT id, file_fingerprint FROM videos WHERE LOWER(file_path) = LOWER(?) ORDER BY id ASC LIMIT 1",
        (resolved_str,),
    ).fetchone()
    if row_p:
        if fp_hash and not str(row_p["file_fingerprint"] or ""):
            conn.execute(
                "UPDATE videos SET file_fingerprint = ? WHERE id = ?",
                (fp_hash, int(row_p["id"])),
            )
        return (int(row_p["id"]), "same_path")

    # Lazy backfill for legacy videos sharing the exact file size
    try:
        size = int(file_path.stat().st_size)
    except OSError:
        size = 0
    if fp_hash and size > 0:
        legacy_rows = conn.execute(
            """
            SELECT id, file_path FROM videos
            WHERE COALESCE(file_fingerprint, '') = '' AND file_size_bytes = ?
            ORDER BY id ASC LIMIT 25
            """,
            (size,),
        ).fetchall()
        for lr in legacy_rows:
            lp = str(lr["file_path"] or "")
            if not lp:
                continue
            lfp = compute_file_fingerprint(lp)
            if lfp:
                conn.execute(
                    "UPDATE videos SET file_fingerprint = ? WHERE id = ?",
                    (lfp, int(lr["id"])),
                )
                if lfp == fp_hash:
                    return (int(lr["id"]), "same_file_content")

    return (None, "")


def _parse_modules(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return sorted({str(x).strip() for x in raw if str(x).strip()})
    parsed = safe_json_loads(raw, []) if isinstance(raw, str) else []
    if isinstance(parsed, list):
        return sorted({str(x).strip() for x in parsed if str(x).strip()})
    return []


def record_analyzed_module(
    video_id: int,
    module_name: str,
    *,
    scope: Optional[str] = None,
    set_engine_version: bool = True,
) -> None:
    """Persist analyzed module, engine version & upgraded scope rank on a video row."""
    mod = str(module_name or "").strip()
    if not mod:
        return
    try:
        with get_db() as conn:
            row = conn.execute(
                """
                SELECT analyzed_modules_json, analysis_engine_version, analysis_scope
                FROM videos WHERE id = ?
                """,
                (int(video_id),),
            ).fetchone()
            if not row:
                return
            mods = set(_parse_modules(row["analyzed_modules_json"]))
            mods.add(mod)
            new_mods_json = safe_json_dumps(sorted(mods))
            cur_scope = str(row["analysis_scope"] or "").strip().lower()
            new_scope = cur_scope
            if scope is not None:
                req_s = str(scope or "").strip().lower()
                if SCOPE_RANK.get(req_s, 0) > SCOPE_RANK.get(cur_scope, 0):
                    new_scope = req_s
            new_ver = ANALYSIS_ENGINE_VERSION if set_engine_version else str(row["analysis_engine_version"] or "")
            conn.execute(
                """
                UPDATE videos
                SET analyzed_modules_json = ?,
                    analysis_engine_version = ?,
                    analysis_scope = ?
                WHERE id = ?
                """,
                (new_mods_json, new_ver, new_scope, int(video_id)),
            )
    except Exception as exc:
        _LOGGER.debug("record_analyzed_module failed for video_id=%s: %s", video_id, exc)


def evaluate_reanalysis_guard(
    video: dict[str, Any],
    *,
    requested_scope: str = "full_index",
    want_stage_a: bool = True,
    want_stage_b: bool = True,
    force: bool = False,
) -> dict[str, Any]:
    """Decide whether a video needs analysis, has an engine upgrade, or is already up to date."""
    status_raw = str(video.get("analysis_status") or "none").strip().lower()
    vid_ver = str(video.get("analysis_engine_version") or "").strip()
    vid_scope = str(video.get("analysis_scope") or "").strip().lower()
    req_scope = str(requested_scope or "full_index").strip().lower()
    if req_scope not in SCOPE_RANK:
        req_scope = "full_index"

    raw_mods = video.get("analyzed_modules")
    if raw_mods is None:
        raw_mods = video.get("analyzed_modules_json")
    modules = _parse_modules(raw_mods)

    base = {
        "current_engine": ANALYSIS_ENGINE_VERSION,
        "video_engine": vid_ver,
        "video_scope": vid_scope,
        "requested_scope": req_scope,
        "analyzed_modules": modules,
        "changelog": ANALYSIS_ENGINE_CHANGELOG,
    }

    if status_raw in ("", "none") and not modules:
        return {**base, "allowed": True, "status": "fresh", "reason_code": "never_analyzed"}

    if status_raw == "partial":
        return {**base, "allowed": True, "status": "partial", "reason_code": "resume_checkpoint"}

    # Check engine version upgrade
    if not vid_ver or compare_engine_versions(vid_ver, ANALYSIS_ENGINE_VERSION) < 0:
        return {**base, "allowed": True, "status": "upgrade_available", "reason_code": "engine_upgraded"}

    # Check missing requested stage
    if want_stage_b and "stage_b" not in modules:
        return {**base, "allowed": True, "status": "upgrade_available", "reason_code": "stage_missing"}
    if want_stage_a and not want_stage_b and "stage_a" not in modules:
        return {**base, "allowed": True, "status": "upgrade_available", "reason_code": "stage_missing"}

    # Check broader requested scope (e.g. own_team -> full_index)
    if want_stage_b and SCOPE_RANK.get(req_scope, 0) > SCOPE_RANK.get(vid_scope, 0):
        return {**base, "allowed": True, "status": "upgrade_available", "reason_code": "scope_expanded"}

    return {
        **base,
        "allowed": bool(force),
        "status": "up_to_date",
        "reason_code": "already_current",
    }
