"""Portable .davidteam team starter pack export, validation & idempotent Smart-Merge import."""

from __future__ import annotations

import json
import re
from typing import Any, Optional

from .db import get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .settings_store import get_settings
from .system_check import sanitize_safe_name

MAX_TEAM_PACK_BYTES = 5 * 1024 * 1024  # 5 MB hard cap
PACK_FORMAT = "david_team_pack_v1"
PACK_VERSION = 1

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_MAX_PLAYERS = 200
_MAX_PLAYS = 300
_MAX_OCR_RULES = 500
_MAX_PLAY_SIGS = 1000
_MAX_LABELS = 100
_MAX_TEMPLATES = 50
_VALID_SIDES = ("own", "opponent", "both")
_VALID_ASPECTS = ("9:16", "4:5", "16:9", "1:1")
_VALID_CAMERA_ANGLES = ("auto", "mid_tribune", "corner", "behind_goal", "handheld")
_VALID_EXPORT_FORMATS = ("davidpack", "mp4_zip", "merged_mp4")


def _clean_color(val: Any, fallback: str) -> str:
    s = str(val or "").strip()
    return s.lower() if _HEX_COLOR_RE.match(s) else fallback


def _clean_str(val: Any, max_len: int = 120, default: str = "") -> str:
    if val is None:
        return default
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(val)).strip()
    if not s:
        return default
    return s[:max_len]


def _clamp_int(val: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except (ValueError, TypeError):
        return fallback


def _clamp_float(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        return round(max(lo, min(hi, float(val))), 3)
    except (ValueError, TypeError):
        return fallback


def _table_exists(conn: Any, name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?", (name,)
    ).fetchone()
    return row is not None


def _table_columns(conn: Any, name: str) -> set[str]:
    if not _table_exists(conn, name):
        return set()
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({name})").fetchall()}


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------


def export_team_starter_pack(
    team_id: int,
    options: Optional[dict[str, Any]] = None,
) -> tuple[str, bytes]:
    """Export a clean, path-free & PIN-free .davidteam starter pack JSON."""
    opts = options if isinstance(options, dict) else {}
    inc_players = bool(opts.get("include_players", True))
    inc_plays = bool(opts.get("include_plays", True))
    inc_ocr = bool(opts.get("include_ocr_rules", True))
    inc_sigs = bool(opts.get("include_play_signatures", True))
    inc_labels = bool(opts.get("include_video_labels", True))
    inc_templates = bool(opts.get("include_social_templates", True))
    inc_defaults = bool(opts.get("include_defaults", True))

    with get_db() as conn:
        trow = conn.execute("SELECT * FROM teams WHERE id = ?", (int(team_id),)).fetchone()
        if not trow:
            raise LookupError(f"Team {team_id} nicht gefunden.")

        team_data = {
            "name": _clean_str(trow["name"], 80, "Team"),
            "club": _clean_str(trow["club"], 80),
            "primary_color": _clean_color(trow["primary_color"], "#1d4ed8"),
            "secondary_color": _clean_color(trow["secondary_color"], "#ffffff"),
            "gk_color": _clean_color(trow["gk_color"], "#eab308"),
            "learned_hsv_json": safe_json_loads(trow["learned_hsv_json"], {}) or {},
        }

        players: list[dict[str, Any]] = []
        if inc_players and _table_exists(conn, "players"):
            prows = conn.execute(
                "SELECT name, jersey_number, position, handedness, notes FROM players WHERE team_id = ? ORDER BY jersey_number ASC, id ASC",
                (int(team_id),),
            ).fetchall()
            for r in prows:
                players.append(
                    {
                        "name": _clean_str(r["name"], 80, "Spieler"),
                        "jersey_number": _clamp_int(r["jersey_number"], 0, 999, 0),
                        "position": _clean_str(r["position"], 20, "RM"),
                        "handedness": _clean_str(r["handedness"], 20, "rechts"),
                        "notes": _clean_str(r["notes"], 300),
                    }
                )

        plays: list[dict[str, Any]] = []
        play_id_to_meta: dict[int, dict[str, str]] = {}
        if _table_exists(conn, "plays"):
            pcols = _table_columns(conn, "plays")
            has_side = "side" in pcols
            has_opp = "opponent_name" in pcols
            has_cue = "setup_cue" in pcols
            prows = conn.execute("SELECT * FROM plays WHERE team_id = ? ORDER BY id ASC", (int(team_id),)).fetchall()
            for r in prows:
                entry = {
                    "name": _clean_str(r["name"], 80, "Spielzug"),
                    "category": _clean_str(r["category"], 40, "angriff"),
                    "defense_type": _clean_str(r["defense_type"], 40, "6:0"),
                    "description": _clean_str(r["description"], 500),
                    "side": _clean_str(r["side"], 20, "own") if has_side else "own",
                    "opponent_name": _clean_str(r["opponent_name"], 80) if has_opp else "",
                    "setup_cue": _clean_str(r["setup_cue"], 200) if has_cue else "",
                }
                play_id_to_meta[int(r["id"])] = entry
                if inc_plays:
                    plays.append(entry)

        ocr_rules: list[dict[str, Any]] = []
        if inc_ocr and _table_exists(conn, "ocr_corrections"):
            orows = conn.execute(
                "SELECT raw_text, corrected_number, count FROM ocr_corrections WHERE team_id = ? ORDER BY count DESC, id ASC",
                (int(team_id),),
            ).fetchall()
            for r in orows:
                ocr_rules.append(
                    {
                        "raw_text": _clean_str(r["raw_text"], 40),
                        "corrected_number": _clamp_int(r["corrected_number"], 0, 999, 0),
                        "count": _clamp_int(r["count"], 1, 100000, 1),
                    }
                )

        play_signatures: list[dict[str, Any]] = []
        if inc_sigs:
            sig_table = (
                "play_signatures"
                if _table_exists(conn, "play_signatures")
                else ("play_patterns" if _table_exists(conn, "play_patterns") else "")
            )
            if sig_table:
                scols = _table_columns(conn, sig_table)
                srows = conn.execute(
                    f"SELECT * FROM {sig_table} WHERE team_id = ? ORDER BY id ASC LIMIT ?",
                    (int(team_id), _MAX_PLAY_SIGS),
                ).fetchall()
                for r in srows:
                    pm = play_id_to_meta.get(int(r["play_id"])) if "play_id" in scols and r["play_id"] else None
                    play_name = pm["name"] if pm else ""
                    if not play_name:
                        continue
                    sig_obj = safe_json_loads(r["signature_json"], None) if "signature_json" in scols else None
                    if not isinstance(sig_obj, dict):
                        continue
                    play_signatures.append(
                        {
                            "play_name": play_name,
                            "side": _clean_str(r["side"], 20, "own") if "side" in scols else "own",
                            "opponent_name": _clean_str(r["opponent_name"], 80) if "opponent_name" in scols else "",
                            "phase": _clean_str(r["phase"], 30, "full") if "phase" in scols else "full",
                            "defense_system": _clean_str(r["defense_system"], 30) if "defense_system" in scols else "",
                            "duration_s": _clamp_float(r["duration_s"], 0.0, 300.0, 0.0) if "duration_s" in scols else 0.0,
                            "dominant_side": _clean_str(r["dominant_side"], 20, "center") if "dominant_side" in scols else "center",
                            "signature_json": sig_obj,
                            "is_negative": 1 if ("is_negative" in scols and r["is_negative"]) else 0,
                            "weight": _clamp_float(r["weight"], 0.1, 10.0, 1.0) if "weight" in scols else 1.0,
                            "camera_angle": _clean_str(r["camera_angle"], 20, "auto") if "camera_angle" in scols else "auto",
                            "is_calibrated": 1 if ("is_calibrated" in scols and r["is_calibrated"]) else 0,
                        }
                    )

        video_labels: list[dict[str, Any]] = []
        if inc_labels and _table_exists(conn, "video_labels"):
            lrows = conn.execute(
                "SELECT name, color, is_default, sort_order FROM video_labels ORDER BY sort_order ASC, id ASC"
            ).fetchall()
            for r in lrows:
                video_labels.append(
                    {
                        "name": _clean_str(r["name"], 40),
                        "color": _clean_color(r["color"], "#3b82f6"),
                        "is_default": 1 if r["is_default"] else 0,
                        "sort_order": _clamp_int(r["sort_order"], 0, 999, 0),
                    }
                )

        social_templates: list[dict[str, Any]] = []
        if inc_templates and _table_exists(conn, "social_templates"):
            trows = conn.execute(
                "SELECT * FROM social_templates WHERE team_id = ? OR team_id IS NULL ORDER BY is_default DESC, id ASC",
                (int(team_id),),
            ).fetchall()
            for r in trows:
                # Explicitly omit logo_path and music_path (local paths!)
                social_templates.append(
                    {
                        "name": _clean_str(r["name"], 80, "Vorlage"),
                        "aspect": _clean_str(r["aspect"], 10, "9:16"),
                        "framing": _clean_str(r["framing"], 30, "blur_fit"),
                        "style": _clean_str(r["style"], 40, "matchday_clean"),
                        "primary_color": _clean_color(r["primary_color"], "#1d4ed8"),
                        "accent_color": _clean_color(r["accent_color"], "#f59e0b"),
                        "header_text": _clean_str(r["header_text"], 120),
                        "footer_text": _clean_str(r["footer_text"], 120),
                        "instagram_handle": _clean_str(r["instagram_handle"], 60),
                        "cta_text": _clean_str(r["cta_text"], 120),
                        "show_player_badge": 1 if r["show_player_badge"] else 0,
                        "show_score_banner": 1 if r["show_score_banner"] else 0,
                        "intro_text": _clean_str(r["intro_text"], 120),
                        "outro_text": _clean_str(r["outro_text"], 120),
                        "is_default": 1 if r["is_default"] else 0,
                    }
                )

    recommended_defaults: dict[str, str] = {}
    if inc_defaults:
        cur_settings = get_settings()
        recommended_defaults = {
            "default_camera_angle": cur_settings["defaults"]["default_camera_angle"],
            "kabine_export_format": cur_settings["kabine"]["default_export_format"],
        }

    pack = {
        "format": PACK_FORMAT,
        "pack_version": PACK_VERSION,
        "exported_at": utc_now_iso(),
        "team": team_data,
        "players": players,
        "plays": plays,
        "ocr_rules": ocr_rules,
        "play_signatures": play_signatures,
        "video_labels": video_labels,
        "social_templates": social_templates,
        "recommended_defaults": recommended_defaults,
    }

    raw_bytes = json.dumps(pack, ensure_ascii=False, indent=2).encode("utf-8")
    if len(raw_bytes) > MAX_TEAM_PACK_BYTES:
        raise ValueError(
            f"Team-Paket ist zu groß ({len(raw_bytes) / (1024 * 1024):.1f} MB, max. 5 MB). "
            "Bitte deaktiviere optional Spielzug-Signaturen."
        )

    filename = f"{sanitize_safe_name(team_data['name'], default='Team', max_len=50, is_filename=True)}_Starter.davidteam"
    return (filename, raw_bytes)


# ---------------------------------------------------------------------------
# Parse & Preview
# ---------------------------------------------------------------------------


def _empty_invalid_preview(reason: str) -> dict[str, Any]:
    return {
        "valid": False,
        "pack_version": 0,
        "team_name": "",
        "club_name": "",
        "player_count": 0,
        "play_count": 0,
        "label_count": 0,
        "template_count": 0,
        "ocr_rule_count": 0,
        "play_sig_count": 0,
        "matching_team_id": None,
        "matching_team_name": "",
        "warnings": [reason],
        "normalized_pack": None,
    }


def parse_and_preview_team_pack(raw_data: bytes | dict[str, Any]) -> dict[str, Any]:
    """Validate, enforce 5 MB cap, sanitize all fields, and preview a .davidteam pack."""
    warnings: list[str] = []

    if isinstance(raw_data, (bytes, bytearray)):
        if len(raw_data) > MAX_TEAM_PACK_BYTES:
            return _empty_invalid_preview("Datei ist größer als 5 MB und wurde aus Sicherheitsgründen abgelehnt.")
        try:
            parsed = json.loads(raw_data.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return _empty_invalid_preview("Ungültiges Dateiformat (kein lesbares UTF-8 JSON).")
    elif isinstance(raw_data, dict):
        parsed = raw_data
        try:
            est = len(json.dumps(parsed, ensure_ascii=False).encode("utf-8"))
            if est > MAX_TEAM_PACK_BYTES:
                return _empty_invalid_preview("Team-Paket überschreitet das Limit von 5 MB.")
        except (TypeError, ValueError):
            return _empty_invalid_preview("Team-Paket konnte nicht serialisiert werden.")
    else:
        return _empty_invalid_preview("Ungültige Eingabe für Team-Paket.")

    if not isinstance(parsed, dict):
        return _empty_invalid_preview("Team-Paket muss ein JSON-Objekt sein.")

    if parsed.get("format") != PACK_FORMAT:
        return _empty_invalid_preview("Unbekanntes Team-Paket-Format (erwartet: david_team_pack_v1).")

    pack_version = _clamp_int(parsed.get("pack_version"), 1, 99, 1)
    raw_team = parsed.get("team")
    if not isinstance(raw_team, dict):
        return _empty_invalid_preview("Team-Basisdaten fehlen im Paket.")

    raw_team_name = _clean_str(raw_team.get("name"), 80)
    team_name = sanitize_safe_name(raw_team_name, default="Importiertes Team", max_len=60, is_filename=False)
    if raw_team_name and team_name != raw_team_name:
        warnings.append(f"Teamname wurde bereinigt zu '{team_name}'.")

    hsv_raw = raw_team.get("learned_hsv_json")
    hsv_dict = hsv_raw if isinstance(hsv_raw, dict) else (safe_json_loads(hsv_raw, {}) if isinstance(hsv_raw, str) else {})
    if not isinstance(hsv_dict, dict):
        hsv_dict = {}

    norm_team = {
        "name": team_name,
        "club": _clean_str(raw_team.get("club"), 80),
        "primary_color": _clean_color(raw_team.get("primary_color"), "#1d4ed8"),
        "secondary_color": _clean_color(raw_team.get("secondary_color"), "#ffffff"),
        "gk_color": _clean_color(raw_team.get("gk_color"), "#eab308"),
        "learned_hsv_json": hsv_dict,
    }

    norm_players: list[dict[str, Any]] = []
    if isinstance(parsed.get("players"), list):
        for p in parsed["players"][:_MAX_PLAYERS]:
            if not isinstance(p, dict):
                continue
            pname = sanitize_safe_name(p.get("name"), default="", max_len=60, is_filename=False)
            if not pname:
                continue
            norm_players.append(
                {
                    "name": pname,
                    "jersey_number": _clamp_int(p.get("jersey_number"), 0, 999, 0),
                    "position": _clean_str(p.get("position"), 20, "RM"),
                    "handedness": _clean_str(p.get("handedness"), 20, "rechts"),
                    "notes": _clean_str(p.get("notes"), 300),
                }
            )

    norm_plays: list[dict[str, Any]] = []
    if isinstance(parsed.get("plays"), list):
        for pl in parsed["plays"][:_MAX_PLAYS]:
            if not isinstance(pl, dict):
                continue
            pl_name = _clean_str(pl.get("name"), 80)
            if not pl_name:
                continue
            side = _clean_str(pl.get("side"), 20, "own").lower()
            if side not in _VALID_SIDES:
                side = "own"
            norm_plays.append(
                {
                    "name": pl_name,
                    "category": _clean_str(pl.get("category"), 40, "angriff"),
                    "defense_type": _clean_str(pl.get("defense_type"), 40, "6:0"),
                    "description": _clean_str(pl.get("description"), 500),
                    "side": side,
                    "opponent_name": _clean_str(pl.get("opponent_name"), 80),
                    "setup_cue": _clean_str(pl.get("setup_cue"), 200),
                }
            )

    norm_ocr: list[dict[str, Any]] = []
    if isinstance(parsed.get("ocr_rules"), list):
        for rule in parsed["ocr_rules"][:_MAX_OCR_RULES]:
            if not isinstance(rule, dict):
                continue
            raw_txt = _clean_str(rule.get("raw_text"), 40)
            if not raw_txt:
                continue
            norm_ocr.append(
                {
                    "raw_text": raw_txt,
                    "corrected_number": _clamp_int(rule.get("corrected_number"), 0, 999, 0),
                    "count": _clamp_int(rule.get("count"), 1, 100000, 1),
                }
            )

    norm_sigs: list[dict[str, Any]] = []
    if isinstance(parsed.get("play_signatures"), list):
        for sig in parsed["play_signatures"][:_MAX_PLAY_SIGS]:
            if not isinstance(sig, dict):
                continue
            play_name = _clean_str(sig.get("play_name"), 80)
            sig_obj = sig.get("signature_json")
            if not play_name or not isinstance(sig_obj, dict):
                continue
            side = _clean_str(sig.get("side"), 20, "own").lower()
            if side not in _VALID_SIDES:
                side = "own"
            cam_ang = _clean_str(sig.get("camera_angle"), 20, "auto").lower()
            if cam_ang not in _VALID_CAMERA_ANGLES:
                cam_ang = "auto"
            norm_sigs.append(
                {
                    "play_name": play_name,
                    "side": side,
                    "opponent_name": _clean_str(sig.get("opponent_name"), 80),
                    "phase": _clean_str(sig.get("phase"), 30, "full"),
                    "defense_system": _clean_str(sig.get("defense_system"), 30),
                    "duration_s": _clamp_float(sig.get("duration_s"), 0.0, 300.0, 0.0),
                    "dominant_side": _clean_str(sig.get("dominant_side"), 20, "center"),
                    "signature_json": sig_obj,
                    "is_negative": 1 if sig.get("is_negative") else 0,
                    "weight": _clamp_float(sig.get("weight"), 0.1, 10.0, 1.0),
                    "camera_angle": cam_ang,
                    "is_calibrated": 1 if sig.get("is_calibrated") else 0,
                }
            )

    norm_labels: list[dict[str, Any]] = []
    if isinstance(parsed.get("video_labels"), list):
        for lbl in parsed["video_labels"][:_MAX_LABELS]:
            if not isinstance(lbl, dict):
                continue
            lname = _clean_str(lbl.get("name"), 40)
            if not lname:
                continue
            norm_labels.append(
                {
                    "name": lname,
                    "color": _clean_color(lbl.get("color"), "#3b82f6"),
                    "is_default": 1 if lbl.get("is_default") else 0,
                    "sort_order": _clamp_int(lbl.get("sort_order"), 0, 999, 0),
                }
            )

    norm_templates: list[dict[str, Any]] = []
    if isinstance(parsed.get("social_templates"), list):
        for tpl in parsed["social_templates"][:_MAX_TEMPLATES]:
            if not isinstance(tpl, dict):
                continue
            tname = _clean_str(tpl.get("name"), 80)
            if not tname:
                continue
            aspect = _clean_str(tpl.get("aspect"), 10, "9:16")
            if aspect not in _VALID_ASPECTS:
                aspect = "9:16"
            norm_templates.append(
                {
                    "name": tname,
                    "aspect": aspect,
                    "framing": _clean_str(tpl.get("framing"), 30, "blur_fit"),
                    "style": _clean_str(tpl.get("style"), 40, "matchday_clean"),
                    "primary_color": _clean_color(tpl.get("primary_color"), "#1d4ed8"),
                    "accent_color": _clean_color(tpl.get("accent_color"), "#f59e0b"),
                    "header_text": _clean_str(tpl.get("header_text"), 120),
                    "footer_text": _clean_str(tpl.get("footer_text"), 120),
                    "instagram_handle": _clean_str(tpl.get("instagram_handle"), 60),
                    "cta_text": _clean_str(tpl.get("cta_text"), 120),
                    "show_player_badge": 1 if tpl.get("show_player_badge", 1) else 0,
                    "show_score_banner": 1 if tpl.get("show_score_banner", 1) else 0,
                    "intro_text": _clean_str(tpl.get("intro_text"), 120),
                    "outro_text": _clean_str(tpl.get("outro_text"), 120),
                    "is_default": 1 if tpl.get("is_default") else 0,
                }
            )

    raw_defs = parsed.get("recommended_defaults") if isinstance(parsed.get("recommended_defaults"), dict) else {}
    norm_defaults: dict[str, str] = {}
    if raw_defs.get("default_camera_angle"):
        ca = str(raw_defs.get("default_camera_angle")).strip().lower()
        if ca in _VALID_CAMERA_ANGLES:
            norm_defaults["default_camera_angle"] = ca
    if raw_defs.get("kabine_export_format"):
        kf = str(raw_defs.get("kabine_export_format")).strip().lower()
        if kf in _VALID_EXPORT_FORMATS:
            norm_defaults["kabine_export_format"] = kf

    matching_team_id: Optional[int] = None
    matching_team_name = ""
    with get_db() as conn:
        mrow = conn.execute(
            "SELECT id, name FROM teams WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
            (team_name,),
        ).fetchone()
        if mrow:
            matching_team_id = int(mrow["id"])
            matching_team_name = str(mrow["name"])
            warnings.append(f"Team '{matching_team_name}' existiert bereits – Smart-Merge ergänzt fehlende Einträge ohne Duplikate.")

    normalized_pack = {
        "format": PACK_FORMAT,
        "pack_version": pack_version,
        "team": norm_team,
        "players": norm_players,
        "plays": norm_plays,
        "ocr_rules": norm_ocr,
        "play_signatures": norm_sigs,
        "video_labels": norm_labels,
        "social_templates": norm_templates,
        "recommended_defaults": norm_defaults,
    }

    return {
        "valid": True,
        "pack_version": pack_version,
        "team_name": norm_team["name"],
        "club_name": norm_team["club"],
        "player_count": len(norm_players),
        "play_count": len(norm_plays),
        "label_count": len(norm_labels),
        "template_count": len(norm_templates),
        "ocr_rule_count": len(norm_ocr),
        "play_sig_count": len(norm_sigs),
        "matching_team_id": matching_team_id,
        "matching_team_name": matching_team_name,
        "warnings": warnings,
        "normalized_pack": normalized_pack,
    }


# ---------------------------------------------------------------------------
# Idempotent Smart-Merge / Create-New Import
# ---------------------------------------------------------------------------


def import_team_starter_pack(
    raw_data: bytes | dict[str, Any],
    mode: str = "merge",
    target_team_id: Optional[int] = None,
) -> dict[str, Any]:
    """Import a .davidteam pack via idempotent Smart-Merge or Create-New."""
    preview = parse_and_preview_team_pack(raw_data)
    if not preview["valid"] or not preview["normalized_pack"]:
        msg = preview["warnings"][0] if preview["warnings"] else "Ungültiges Team-Paket."
        raise ValueError(msg)

    norm_mode = str(mode or "merge").strip().lower()
    if norm_mode not in ("merge", "create_new"):
        norm_mode = "merge"

    pack = preview["normalized_pack"]
    team_info = pack["team"]
    now = utc_now_iso()

    summary = {
        "mode": norm_mode,
        "team_created": False,
        "players_added": 0,
        "players_skipped": 0,
        "plays_added": 0,
        "plays_skipped": 0,
        "labels_added": 0,
        "labels_skipped": 0,
        "templates_added": 0,
        "templates_skipped": 0,
        "ocr_rules_added": 0,
        "ocr_rules_skipped": 0,
        "play_sigs_added": 0,
        "play_sigs_skipped": 0,
    }

    with get_db() as conn:
        chosen_team_id: Optional[int] = None
        if norm_mode == "merge":
            if target_team_id is not None and int(target_team_id) > 0:
                erow = conn.execute("SELECT id, club, learned_hsv_json FROM teams WHERE id = ?", (int(target_team_id),)).fetchone()
                if erow:
                    chosen_team_id = int(erow["id"])
            elif preview["matching_team_id"] is not None:
                erow = conn.execute(
                    "SELECT id, club, learned_hsv_json FROM teams WHERE id = ?",
                    (int(preview["matching_team_id"]),),
                ).fetchone()
                if erow:
                    chosen_team_id = int(erow["id"])

            if chosen_team_id is not None:
                # Non-destructive fill of empty club / learned_hsv
                existing_club = str(erow["club"] or "").strip()
                existing_hsv = safe_json_loads(erow["learned_hsv_json"], {}) or {}
                if not existing_club and team_info["club"]:
                    conn.execute("UPDATE teams SET club = ? WHERE id = ?", (team_info["club"], chosen_team_id))
                if not existing_hsv and team_info["learned_hsv_json"]:
                    conn.execute(
                        "UPDATE teams SET learned_hsv_json = ? WHERE id = ?",
                        (safe_json_dumps(team_info["learned_hsv_json"]), chosen_team_id),
                    )

        if chosen_team_id is None:
            cur = conn.execute(
                """
                INSERT INTO teams
                    (name, club, primary_color, secondary_color, gk_color, learned_hsv_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    team_info["name"],
                    team_info["club"],
                    team_info["primary_color"],
                    team_info["secondary_color"],
                    team_info["gk_color"],
                    safe_json_dumps(team_info["learned_hsv_json"]),
                    now,
                ),
            )
            chosen_team_id = int(cur.lastrowid)
            summary["team_created"] = True

        # 1. Players (dedupe by jersey_number + lower(name))
        existing_players = {
            (int(r["jersey_number"]), str(r["name"] or "").strip().lower())
            for r in conn.execute(
                "SELECT jersey_number, name FROM players WHERE team_id = ?", (chosen_team_id,)
            ).fetchall()
        }
        has_ptm = _table_exists(conn, "player_team_memberships")
        for p in pack["players"]:
            key = (int(p["jersey_number"]), p["name"].strip().lower())
            if key in existing_players:
                summary["players_skipped"] += 1
                continue
            cur = conn.execute(
                """
                INSERT INTO players
                    (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
                """,
                (
                    chosen_team_id,
                    p["name"],
                    p["jersey_number"],
                    p["position"],
                    p["handedness"],
                    p["notes"],
                    now,
                ),
            )
            if has_ptm:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO player_team_memberships
                        (player_id, team_id, jersey_number, position, role_label, created_at)
                    VALUES (?, ?, ?, ?, 'Stammteam', ?)
                    """,
                    (int(cur.lastrowid), chosen_team_id, p["jersey_number"], p["position"], now),
                )
            existing_players.add(key)
            summary["players_added"] += 1

        # 2. Plays (dedupe by lower(name) + side + lower(opponent_name))
        play_cols = _table_columns(conn, "plays")
        has_side = "side" in play_cols
        has_opp = "opponent_name" in play_cols
        has_cue = "setup_cue" in play_cols
        play_lookup: dict[tuple[str, str, str], int] = {}
        for r in conn.execute("SELECT * FROM plays WHERE team_id = ?", (chosen_team_id,)).fetchall():
            side_v = str(r["side"] or "own").strip().lower() if has_side else "own"
            opp_v = str(r["opponent_name"] or "").strip().lower() if has_opp else ""
            play_lookup[(str(r["name"] or "").strip().lower(), side_v, opp_v)] = int(r["id"])

        for pl in pack["plays"]:
            key = (pl["name"].strip().lower(), pl["side"].strip().lower(), pl["opponent_name"].strip().lower())
            if key in play_lookup:
                summary["plays_skipped"] += 1
                continue
            if has_side and has_opp and has_cue:
                cur = conn.execute(
                    """
                    INSERT INTO plays
                        (team_id, name, category, defense_type, description, side, opponent_name, setup_cue, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chosen_team_id,
                        pl["name"],
                        pl["category"],
                        pl["defense_type"],
                        pl["description"],
                        pl["side"],
                        pl["opponent_name"],
                        pl["setup_cue"],
                        now,
                    ),
                )
            else:
                cur = conn.execute(
                    """
                    INSERT INTO plays (team_id, name, category, defense_type, description, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chosen_team_id,
                        pl["name"],
                        pl["category"],
                        pl["defense_type"],
                        pl["description"],
                        now,
                    ),
                )
            play_lookup[key] = int(cur.lastrowid)
            summary["plays_added"] += 1

        # 3. Video labels (dedupe by lower(name))
        if _table_exists(conn, "video_labels"):
            existing_labels = {
                str(r["name"] or "").strip().lower()
                for r in conn.execute("SELECT name FROM video_labels").fetchall()
            }
            for lbl in pack["video_labels"]:
                lkey = lbl["name"].strip().lower()
                if lkey in existing_labels:
                    summary["labels_skipped"] += 1
                    continue
                conn.execute(
                    """
                    INSERT OR IGNORE INTO video_labels (name, color, is_default, sort_order, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (lbl["name"], lbl["color"], lbl["is_default"], lbl["sort_order"], now),
                )
                existing_labels.add(lkey)
                summary["labels_added"] += 1

        # 4. Social templates (dedupe by lower(name))
        if _table_exists(conn, "social_templates"):
            existing_tpls = {
                str(r["name"] or "").strip().lower()
                for r in conn.execute(
                    "SELECT name FROM social_templates WHERE team_id = ? OR team_id IS NULL",
                    (chosen_team_id,),
                ).fetchall()
            }
            for tpl in pack["social_templates"]:
                tkey = tpl["name"].strip().lower()
                if tkey in existing_tpls:
                    summary["templates_skipped"] += 1
                    continue
                conn.execute(
                    """
                    INSERT INTO social_templates
                        (team_id, name, aspect, framing, style, primary_color, accent_color,
                         header_text, footer_text, instagram_handle, cta_text,
                         show_player_badge, show_score_banner, logo_path, intro_text, outro_text, music_path,
                         is_default, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, ?)
                    """,
                    (
                        chosen_team_id,
                        tpl["name"],
                        tpl["aspect"],
                        tpl["framing"],
                        tpl["style"],
                        tpl["primary_color"],
                        tpl["accent_color"],
                        tpl["header_text"],
                        tpl["footer_text"],
                        tpl["instagram_handle"],
                        tpl["cta_text"],
                        tpl["show_player_badge"],
                        tpl["show_score_banner"],
                        tpl["intro_text"],
                        tpl["outro_text"],
                        tpl["is_default"],
                        now,
                        now,
                    ),
                )
                existing_tpls.add(tkey)
                summary["templates_added"] += 1

        # 5. OCR corrections (dedupe by raw_text)
        if _table_exists(conn, "ocr_corrections"):
            existing_ocr = {
                str(r["raw_text"] or "").strip()
                for r in conn.execute(
                    "SELECT raw_text FROM ocr_corrections WHERE team_id = ?", (chosen_team_id,)
                ).fetchall()
            }
            for rule in pack["ocr_rules"]:
                if rule["raw_text"] in existing_ocr:
                    summary["ocr_rules_skipped"] += 1
                    continue
                conn.execute(
                    """
                    INSERT OR IGNORE INTO ocr_corrections
                        (team_id, raw_text, corrected_number, count, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (chosen_team_id, rule["raw_text"], rule["corrected_number"], rule["count"], now),
                )
                existing_ocr.add(rule["raw_text"])
                summary["ocr_rules_added"] += 1

        # 6. Play signatures (dedupe by play_id + phase + canonical signature_json)
        if pack["play_signatures"] and _table_exists(conn, "play_signatures"):
            def _canon_sig(raw_sig: Any) -> str:
                obj = safe_json_loads(raw_sig, None) if isinstance(raw_sig, str) else raw_sig
                if isinstance(obj, (dict, list)):
                    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                return str(raw_sig or "").strip()

            existing_sigs = {
                (int(r["play_id"]), str(r["phase"] or "full").strip().lower(), _canon_sig(r["signature_json"]))
                for r in conn.execute(
                    "SELECT play_id, phase, signature_json FROM play_signatures WHERE team_id = ?",
                    (chosen_team_id,),
                ).fetchall()
            }
            # Fallback name-only lookup when side/opponent differ slightly
            play_by_name = {k[0]: pid for k, pid in play_lookup.items()}
            for sig in pack["play_signatures"]:
                pkey = (sig["play_name"].strip().lower(), sig["side"].strip().lower(), sig["opponent_name"].strip().lower())
                pid = play_lookup.get(pkey) or play_by_name.get(sig["play_name"].strip().lower())
                if not pid:
                    summary["play_sigs_skipped"] += 1
                    continue
                sig_str = safe_json_dumps(sig["signature_json"])
                skey = (pid, sig["phase"].strip().lower(), _canon_sig(sig["signature_json"]))
                if skey in existing_sigs:
                    summary["play_sigs_skipped"] += 1
                    continue
                conn.execute(
                    """
                    INSERT INTO play_signatures
                        (play_id, team_id, side, opponent_name, video_id, clip_id, phase,
                         defense_system, duration_s, dominant_side, signature_json,
                         is_negative, weight, camera_angle, is_calibrated, created_at)
                    VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pid,
                        chosen_team_id,
                        sig["side"],
                        sig["opponent_name"],
                        sig["phase"],
                        sig["defense_system"],
                        sig["duration_s"],
                        sig["dominant_side"],
                        sig_str,
                        sig["is_negative"],
                        sig["weight"],
                        sig["camera_angle"],
                        sig["is_calibrated"],
                        now,
                    ),
                )
                existing_sigs.add(skey)
                summary["play_sigs_added"] += 1

        team_row = conn.execute("SELECT * FROM teams WHERE id = ?", (chosen_team_id,)).fetchone()

    return {
        "team": dict(team_row) if team_row else {"id": chosen_team_id, "name": team_info["name"]},
        "summary": summary,
    }
