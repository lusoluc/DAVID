"""Self-learning engine for DAVID 1.0 (OCR corrections, team colors, clip timings, usage)."""

from __future__ import annotations

import re
import time
from typing import Any, Optional, Tuple

from .db import (
    TRAINING_SAMPLES_DIR,
    get_db,
    safe_json_dumps,
    safe_json_loads,
    utc_now_iso,
)
from .video_utils import extract_crop_png

FUZZY_DIGIT_TABLE = str.maketrans(
    {
        "O": "0",
        "o": "0",
        "D": "0",
        "Q": "0",
        "I": "1",
        "l": "1",
        "|": "1",
        "Z": "2",
        "S": "5",
        "s": "5",
        "G": "6",
        "B": "8",
    }
)


def normalize_ocr_text(raw_text: str) -> str:
    """Clean OCR output to comparable uppercase alphanumeric text."""
    return re.sub(r"[^A-Za-z0-9]", "", (raw_text or "").strip()).upper()


def get_learned_timing(tag_key: str, default_pre: float = 5.0, default_post: float = 3.0) -> Tuple[float, float]:
    key = (tag_key or "szene").strip().lower()
    with get_db() as conn:
        row = conn.execute(
            "SELECT avg_pre_roll, avg_post_roll FROM tag_timing_stats WHERE tag_key = ?",
            (key,),
        ).fetchone()
    if row:
        return (round(float(row["avg_pre_roll"]), 2), round(float(row["avg_post_roll"]), 2))
    return (default_pre, default_post)


def record_timing_feedback(tag_key: str, pre_roll: float, post_roll: float) -> dict[str, Any]:
    """Update EMA learned pre-/post-roll clip duration for a given tag."""
    key = (tag_key or "szene").strip().lower()
    pre = max(0.5, min(25.0, float(pre_roll)))
    post = max(0.5, min(25.0, float(post_roll)))
    now = utc_now_iso()

    with get_db() as conn:
        row = conn.execute(
            "SELECT avg_pre_roll, avg_post_roll, samples FROM tag_timing_stats WHERE tag_key = ?",
            (key,),
        ).fetchone()
        if row is None:
            conn.execute(
                """
                INSERT INTO tag_timing_stats (tag_key, avg_pre_roll, avg_post_roll, samples, updated_at)
                VALUES (?, ?, ?, 1, ?)
                """,
                (key, pre, post, now),
            )
            return {"tag_key": key, "avg_pre_roll": round(pre, 2), "avg_post_roll": round(post, 2), "samples": 1}

        samples = int(row["samples"])
        old_pre = float(row["avg_pre_roll"])
        old_post = float(row["avg_post_roll"])
        if samples < 3:
            new_samples = samples + 1
            new_pre = (old_pre * samples + pre) / new_samples if samples > 0 else pre
            new_post = (old_post * samples + post) / new_samples if samples > 0 else post
        else:
            alpha = 0.25
            new_samples = samples + 1
            new_pre = (1.0 - alpha) * old_pre + alpha * pre
            new_post = (1.0 - alpha) * old_post + alpha * post

        conn.execute(
            """
            UPDATE tag_timing_stats
            SET avg_pre_roll = ?, avg_post_roll = ?, samples = ?, updated_at = ?
            WHERE tag_key = ?
            """,
            (round(new_pre, 3), round(new_post, 3), new_samples, now, key),
        )
        return {
            "tag_key": key,
            "avg_pre_roll": round(new_pre, 2),
            "avg_post_roll": round(new_post, 2),
            "samples": new_samples,
        }


def _blend_hsv(existing: Optional[list[float]], new_hsv: list[float], count: int) -> list[float]:
    if not existing or len(existing) != 3:
        return [round(float(v), 1) for v in new_hsv]
    alpha = 0.25 if count >= 3 else 1.0 / (count + 1)
    return [
        round((1.0 - alpha) * float(existing[i]) + alpha * float(new_hsv[i]), 1)
        for i in range(3)
    ]


def record_ocr_correction(
    team_id: Optional[int],
    raw_text: str,
    corrected_number: int,
    video_path: Optional[str] = None,
    timestamp: Optional[float] = None,
    bbox: Optional[dict[str, float]] = None,
    player_id: Optional[int] = None,
    is_goalkeeper: bool = False,
) -> dict[str, Any]:
    """Store an OCR correction rule, optionally save a labeled crop, and update team HSV profile."""
    clean_raw = normalize_ocr_text(raw_text)
    now = utc_now_iso()
    saved_sample_path: Optional[str] = None
    learned_color: Optional[dict[str, Any]] = None

    with get_db() as conn:
        if team_id and clean_raw:
            row = conn.execute(
                """
                SELECT id, count FROM ocr_corrections
                WHERE team_id = ? AND raw_text = ? AND corrected_number = ?
                """,
                (team_id, clean_raw, int(corrected_number)),
            ).fetchone()
            if row:
                conn.execute(
                    "UPDATE ocr_corrections SET count = count + 1, updated_at = ? WHERE id = ?",
                    (now, row["id"]),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO ocr_corrections (team_id, raw_text, corrected_number, count, updated_at)
                    VALUES (?, ?, ?, 1, ?)
                    """,
                    (team_id, clean_raw, int(corrected_number), now),
                )

    if video_path and timestamp is not None and bbox:
        TRAINING_SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
        fname = f"t{team_id or 0}_n{int(corrected_number)}_{int(time.time() * 1000)}.png"
        out_path = TRAINING_SAMPLES_DIR / fname
        color_info = extract_crop_png(video_path, timestamp, bbox, out_path)
        if out_path.exists():
            saved_sample_path = str(out_path)
            learned_color = color_info
            with get_db() as conn:
                conn.execute(
                    """
                    INSERT INTO training_samples (team_id, player_id, jersey_number, image_path, raw_ocr, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (team_id, player_id, int(corrected_number), saved_sample_path, clean_raw, now),
                )
                if team_id and color_info and color_info.get("hsv"):
                    trow = conn.execute(
                        "SELECT learned_hsv_json FROM teams WHERE id = ?",
                        (team_id,),
                    ).fetchone()
                    profile = safe_json_loads(trow["learned_hsv_json"], {}) if trow else {}
                    bucket = "goalkeeper" if is_goalkeeper else "field"
                    count_key = f"{bucket}_samples"
                    cnt = int(profile.get(count_key, 0))
                    profile[bucket] = _blend_hsv(profile.get(bucket), color_info["hsv"], cnt)
                    profile[f"{bucket}_hex"] = color_info.get("hex", "")
                    profile[count_key] = cnt + 1
                    conn.execute(
                        "UPDATE teams SET learned_hsv_json = ? WHERE id = ?",
                        (safe_json_dumps(profile), team_id),
                    )

    return {
        "team_id": team_id,
        "raw_text": clean_raw,
        "corrected_number": int(corrected_number),
        "sample_saved": bool(saved_sample_path),
        "learned_color": learned_color,
    }


def apply_ocr_learning(
    team_id: Optional[int],
    raw_text: str,
    roster_numbers: set[int],
) -> Tuple[Optional[int], float]:
    """Resolve an OCR string using team correction matrix, fuzzy digit normalization, and roster whitelist."""
    clean = normalize_ocr_text(raw_text)
    if not clean:
        return (None, 0.0)

    # 1. Exact learned OCR correction for this team
    if team_id:
        with get_db() as conn:
            row = conn.execute(
                """
                SELECT corrected_number, count FROM ocr_corrections
                WHERE team_id = ? AND raw_text = ?
                ORDER BY count DESC LIMIT 1
                """,
                (team_id, clean),
            ).fetchone()
        if row:
            num = int(row["corrected_number"])
            cnt = int(row["count"])
            if num in roster_numbers or cnt >= 2:
                boost = min(0.35, 0.15 + 0.05 * cnt)
                return (num, boost)

    # 2. Direct digits check
    digits_direct = re.sub(r"\D", "", clean)
    if 1 <= len(digits_direct) <= 2:
        val = int(digits_direct)
        if not roster_numbers or val in roster_numbers:
            return (val, 0.08 if val in roster_numbers else 0.0)

    # 3. Fuzzy digit substitution matched strictly against roster whitelist
    fuzzy = clean.translate(FUZZY_DIGIT_TABLE)
    digits_fuzzy = re.sub(r"\D", "", fuzzy)
    if 1 <= len(digits_fuzzy) <= 2:
        val = int(digits_fuzzy)
        if val in roster_numbers:
            return (val, 0.04)

    return (None, 0.0)


def record_usage(mode: str, entity_type: str, entity_key: str) -> None:
    """Track how often a tag, tool, or play is used within a given role mode."""
    m = (mode or "full").strip().lower()
    et = (entity_type or "tag").strip().lower()
    ek = (entity_key or "").strip().lower()
    if not ek:
        return
    now = utc_now_iso()
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT id FROM usage_stats WHERE mode = ? AND entity_type = ? AND entity_key = ?
            """,
            (m, et, ek),
        ).fetchone()
        if row:
            conn.execute(
                "UPDATE usage_stats SET count = count + 1, last_used_at = ? WHERE id = ?",
                (now, row["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO usage_stats (mode, entity_type, entity_key, count, last_used_at)
                VALUES (?, ?, ?, 1, ?)
                """,
                (m, et, ek, now),
            )


def get_ranked_suggestions(mode: str, entity_type: str = "tag", limit: int = 12) -> list[dict[str, Any]]:
    m = (mode or "full").strip().lower()
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT entity_key, count, last_used_at FROM usage_stats
            WHERE mode = ? AND entity_type = ?
            ORDER BY count DESC, last_used_at DESC
            LIMIT ?
            """,
            (m, entity_type, int(limit)),
        ).fetchall()
    return [dict(r) for r in rows]


def get_learning_summary(team_id: Optional[int] = None) -> dict[str, Any]:
    """Build a transparent overview of everything DAVID 1.0 has learned."""
    with get_db() as conn:
        if team_id:
            ocr_rows = conn.execute(
                """
                SELECT oc.id, oc.team_id, oc.raw_text, oc.corrected_number, oc.count, oc.updated_at, t.name AS team_name
                FROM ocr_corrections oc
                LEFT JOIN teams t ON t.id = oc.team_id
                WHERE oc.team_id = ?
                ORDER BY oc.count DESC, oc.updated_at DESC
                LIMIT 50
                """,
                (team_id,),
            ).fetchall()
            sample_count = conn.execute(
                "SELECT COUNT(*) FROM training_samples WHERE team_id = ?",
                (team_id,),
            ).fetchone()[0]
            team_rows = conn.execute(
                "SELECT id, name, primary_color, gk_color, learned_hsv_json FROM teams WHERE id = ?",
                (team_id,),
            ).fetchall()
        else:
            ocr_rows = conn.execute(
                """
                SELECT oc.id, oc.team_id, oc.raw_text, oc.corrected_number, oc.count, oc.updated_at, t.name AS team_name
                FROM ocr_corrections oc
                LEFT JOIN teams t ON t.id = oc.team_id
                ORDER BY oc.count DESC, oc.updated_at DESC
                LIMIT 50
                """
            ).fetchall()
            sample_count = conn.execute("SELECT COUNT(*) FROM training_samples").fetchone()[0]
            team_rows = conn.execute(
                "SELECT id, name, primary_color, gk_color, learned_hsv_json FROM teams"
            ).fetchall()

        timing_rows = conn.execute(
            """
            SELECT tag_key, avg_pre_roll, avg_post_roll, samples, updated_at
            FROM tag_timing_stats
            ORDER BY samples DESC, tag_key ASC
            """
        ).fetchall()

        top_tags = conn.execute(
            """
            SELECT mode, entity_key, count, last_used_at
            FROM usage_stats
            WHERE entity_type = 'tag'
            ORDER BY count DESC
            LIMIT 16
            """
        ).fetchall()

        confirmed_clips = conn.execute(
            "SELECT COUNT(*) FROM clips WHERE confirmed = 1"
        ).fetchone()[0]
        ai_confirmed = conn.execute(
            "SELECT COUNT(*) FROM clips WHERE source = 'ai_suggestion' AND confirmed = 1"
        ).fetchone()[0]

    # Play pattern learning stats (zero-AI multi-factor)
    try:
        from .play_patterns import get_play_pattern_stats
        play_stats = get_play_pattern_stats(team_id)
    except Exception:
        play_stats = {
            "play_signature_count": 0,
            "play_negative_count": 0,
            "play_confusion_count": 0,
            "learned_plays": [],
        }

    learned_timings = [dict(r) for r in timing_rows if int(r["samples"]) > 0]
    ocr_rules = [dict(r) for r in ocr_rows]
    learned_colors = [
        {
            "team_id": r["id"],
            "team_name": r["name"],
            "primary_color": r["primary_color"],
            "gk_color": r["gk_color"],
            "learned_hsv": safe_json_loads(r["learned_hsv_json"], {}),
        }
        for r in team_rows
    ]

    # Simple interpretable maturity score (0..100)
    score = min(
        100,
        min(30, len(ocr_rules) * 6)
        + min(20, sum(int(t["samples"]) for t in learned_timings) * 3)
        + min(15, int(sample_count) * 4)
        + min(15, int(confirmed_clips) * 1)
        + min(20, int(play_stats["play_signature_count"]) * 3 + int(play_stats["play_confusion_count"]) * 2),
    )

    return {
        "maturity_score": score,
        "ocr_rules": ocr_rules,
        "ocr_rule_count": len(ocr_rules),
        "timing_stats": [dict(r) for r in timing_rows],
        "learned_timing_count": len(learned_timings),
        "training_sample_count": int(sample_count),
        "learned_team_colors": learned_colors,
        "top_tags": [dict(r) for r in top_tags],
        "total_confirmed_clips": int(confirmed_clips),
        "ai_confirmed_clips": int(ai_confirmed),
        "play_signature_count": int(play_stats["play_signature_count"]),
        "play_negative_count": int(play_stats["play_negative_count"]),
        "play_confusion_count": int(play_stats["play_confusion_count"]),
        "learned_plays": play_stats["learned_plays"][:15],
    }


def reset_learning(team_id: Optional[int] = None, scope: str = "all") -> dict[str, Any]:
    """Reset learned models/statistics cleanly."""
    with get_db() as conn:
        if scope in ("all", "ocr"):
            if team_id:
                conn.execute("DELETE FROM ocr_corrections WHERE team_id = ?", (team_id,))
                conn.execute("DELETE FROM training_samples WHERE team_id = ?", (team_id,))
                conn.execute("UPDATE teams SET learned_hsv_json = '{}' WHERE id = ?", (team_id,))
            else:
                conn.execute("DELETE FROM ocr_corrections")
                conn.execute("DELETE FROM training_samples")
                conn.execute("UPDATE teams SET learned_hsv_json = '{}'")
        if scope in ("all", "usage"):
            conn.execute("DELETE FROM usage_stats")
        if scope in ("all", "timings"):
            conn.execute("UPDATE tag_timing_stats SET samples = 0")
        if scope in ("all", "plays"):
            if team_id:
                conn.execute("DELETE FROM play_signatures WHERE team_id = ?", (team_id,))
                conn.execute("DELETE FROM play_confusion_penalties WHERE scope_key LIKE ?", (f"t{int(team_id)}:%",))
            else:
                conn.execute("DELETE FROM play_signatures")
                conn.execute("DELETE FROM play_confusion_penalties")
    return {"ok": True, "scope": scope, "team_id": team_id}
