"""Unified validated settings store for DAVID 1.0 (persisted in app_preferences['settings_v1'])."""

from __future__ import annotations

import copy
import re
from pathlib import Path
from typing import Any, Optional

from .db import get_db, safe_json_dumps, safe_json_loads
from .i18n import normalize_lang

SETTINGS_PREF_KEY = "settings_v1"

COMPRESS_PRESETS: dict[str, tuple[int, int]] = {
    "1080p_crf24": (1080, 24),
    "720p_crf26": (720, 26),
    "720p_crf28": (720, 28),
}

_VALID_CPU_PROFILES = ("eco", "balanced", "fast")
_VALID_YOLO_IMGSZ = (384, 480, 640)
_VALID_ANALYZE_MODES = ("full", "two_phase", "deep", "stage_a", "stage_b", "quick", "highlights", "player", "plays", "defense")
_VALID_IMPORT_MODES = ("copy", "link", "reference", "compress")
_VALID_CAMERA_ANGLES = ("auto", "mid_tribune", "corner", "behind_goal", "handheld")
_VALID_RENDER_PROFILES = ("720p", "540p")
_VALID_EXPORT_FORMATS = ("davidpack", "mp4_zip", "merged_mp4")
_VALID_EXPORT_HEIGHTS = (540, 720, 1080)
_VALID_EXPORT_MODES = ("highlight_reel", "individual_clips", "instagram_reel")
_VALID_ROLES = ("coach", "trainer", "analyst", "player", "spieler", "torwart", "social")
_PIN_RE = re.compile(r"^\d{4,8}$")

DEFAULT_SETTINGS: dict[str, Any] = {
    "schema_version": 1,
    "setup": {
        "setup_completed": False,
        "completed_at": "",
        "hardware_tier": "",
        "last_hardware_check_at": "",
        "stage_b_prompt_dismissed": False,
    },
    "ai": {
        "cpu_profile": "balanced",
        "sample_fps": 2.0,
        "yolo_imgsz": 480,
        "default_analyze_mode": "full",
        "quick_stage_a": False,
        "create_clips": True,
    },
    "storage": {
        "archive_dir": "",
        "import_mode": "copy",
        "compress_preset": "720p_crf26",
        "compress_target_height": 720,
        "compress_crf": 26,
        "compress_replace_original": False,
    },
    "defaults": {
        "language": "de",
        "default_team_id": None,
        "default_role": "coach",
        "default_topic": "spielzuege",
        "default_camera_angle": "auto",
        "default_focus_player_id": None,
        "auto_open_last_video": False,
    },
    "kabine": {
        "render_profile": "720p",
        "default_pin": "",
        "burn_drawings": False,
        "default_export_format": "davidpack",
        "auto_copy_to_archive": False,
    },
    "export": {
        "max_height": 720,
        "mode": "highlight_reel",
        "include_hud": True,
        "include_drawings": True,
        "include_freeze": True,
        "apply_clip_crop": True,
    },
    "network": {
        "lan_mode_default": False,
        "preferred_port": 8765,
    },
}


def _deep_merge(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _as_bool(val: Any, fallback: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        low = val.strip().lower()
        if low in ("1", "true", "yes", "ja", "on"):
            return True
        if low in ("0", "false", "no", "nein", "off", ""):
            return False
    return fallback


def _as_opt_pos_int(val: Any) -> Optional[int]:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        iv = int(val)
        return iv if iv > 0 else None
    except (ValueError, TypeError):
        return None


def _clamp_int(val: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        iv = int(round(float(val)))
        return max(lo, min(hi, iv))
    except (ValueError, TypeError):
        return fallback


def _clamp_float(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        fv = float(val)
        return round(max(lo, min(hi, fv)), 2)
    except (ValueError, TypeError):
        return fallback


def _snap_choice(val: Any, allowed: tuple[int, ...], fallback: int) -> int:
    try:
        iv = int(round(float(val)))
    except (ValueError, TypeError):
        return fallback
    if iv in allowed:
        return iv
    return min(allowed, key=lambda cand: abs(cand - iv))


def _sanitize_pin(val: Any) -> str:
    s = str(val or "").strip()
    if not s:
        return ""
    if _PIN_RE.match(s):
        return s
    return ""


def _validate_settings(raw: dict[str, Any], prefer_preset: bool = False) -> dict[str, Any]:
    merged = _deep_merge(DEFAULT_SETTINGS, raw if isinstance(raw, dict) else {})

    setup = merged["setup"]
    tier = str(setup.get("hardware_tier") or "").strip().lower()
    if tier not in ("", "power", "standard", "eco"):
        tier = ""
    merged["setup"] = {
        "setup_completed": _as_bool(setup.get("setup_completed"), False),
        "completed_at": str(setup.get("completed_at") or "")[:40],
        "hardware_tier": tier,
        "last_hardware_check_at": str(setup.get("last_hardware_check_at") or "")[:40],
        "stage_b_prompt_dismissed": _as_bool(setup.get("stage_b_prompt_dismissed"), False),
    }

    ai = merged["ai"]
    cpu_prof = str(ai.get("cpu_profile") or "balanced").strip().lower()
    if cpu_prof not in _VALID_CPU_PROFILES:
        cpu_prof = "balanced"
    analyze_mode = str(ai.get("default_analyze_mode") or "full").strip().lower()
    if analyze_mode not in _VALID_ANALYZE_MODES:
        analyze_mode = "full"
    merged["ai"] = {
        "cpu_profile": cpu_prof,
        "sample_fps": _clamp_float(ai.get("sample_fps"), 0.5, 10.0, 2.0),
        "yolo_imgsz": _snap_choice(ai.get("yolo_imgsz"), _VALID_YOLO_IMGSZ, 480),
        "default_analyze_mode": analyze_mode,
        "quick_stage_a": _as_bool(ai.get("quick_stage_a"), False),
        "create_clips": _as_bool(ai.get("create_clips"), True),
    }

    st = merged["storage"]
    arch_dir = str(st.get("archive_dir") or "").strip().strip('"')[:500]
    imp_mode = str(st.get("import_mode") or "copy").strip().lower()
    if imp_mode not in _VALID_IMPORT_MODES:
        imp_mode = "copy"
    preset = str(st.get("compress_preset") or "720p_crf26").strip().lower()
    if preset not in COMPRESS_PRESETS:
        preset = "720p_crf26"
    preset_h, preset_crf = COMPRESS_PRESETS[preset]
    if prefer_preset:
        target_h = preset_h
        crf_val = preset_crf
    else:
        raw_h = _clamp_int(st.get("compress_target_height"), 720, 1080, preset_h)
        target_h = 1080 if raw_h >= 1080 else 720
        crf_val = _clamp_int(st.get("compress_crf"), 20, 32, preset_crf)
    merged["storage"] = {
        "archive_dir": arch_dir,
        "import_mode": imp_mode,
        "compress_preset": preset,
        "compress_target_height": target_h,
        "compress_crf": crf_val,
        "compress_replace_original": _as_bool(st.get("compress_replace_original"), False),
    }

    defs = merged["defaults"]
    role = str(defs.get("default_role") or "coach").strip().lower()
    if role not in _VALID_ROLES:
        role = "coach"
    topic = str(defs.get("default_topic") or "spielzuege").strip()[:40] or "spielzuege"
    cam_angle = str(defs.get("default_camera_angle") or "auto").strip().lower()
    if cam_angle not in _VALID_CAMERA_ANGLES:
        cam_angle = "auto"
    merged["defaults"] = {
        "language": normalize_lang(defs.get("language")),
        "default_team_id": _as_opt_pos_int(defs.get("default_team_id")),
        "default_role": role,
        "default_topic": topic,
        "default_camera_angle": cam_angle,
        "default_focus_player_id": _as_opt_pos_int(defs.get("default_focus_player_id")),
        "auto_open_last_video": _as_bool(defs.get("auto_open_last_video"), False),
    }

    kab = merged["kabine"]
    render_prof = str(kab.get("render_profile") or "720p").strip().lower()
    if render_prof not in _VALID_RENDER_PROFILES:
        render_prof = "720p"
    exp_fmt = str(kab.get("default_export_format") or "davidpack").strip().lower()
    if exp_fmt not in _VALID_EXPORT_FORMATS:
        exp_fmt = "davidpack"
    merged["kabine"] = {
        "render_profile": render_prof,
        "default_pin": _sanitize_pin(kab.get("default_pin")),
        "burn_drawings": _as_bool(kab.get("burn_drawings"), False),
        "default_export_format": exp_fmt,
        "auto_copy_to_archive": _as_bool(kab.get("auto_copy_to_archive"), False),
    }

    exp = merged["export"]
    exp_mode = str(exp.get("mode") or "highlight_reel").strip().lower()
    if exp_mode not in _VALID_EXPORT_MODES:
        exp_mode = "highlight_reel"
    merged["export"] = {
        "max_height": _snap_choice(exp.get("max_height"), _VALID_EXPORT_HEIGHTS, 720),
        "mode": exp_mode,
        "include_hud": _as_bool(exp.get("include_hud"), True),
        "include_drawings": _as_bool(exp.get("include_drawings"), True),
        "include_freeze": _as_bool(exp.get("include_freeze"), True),
        "apply_clip_crop": _as_bool(exp.get("apply_clip_crop"), True),
    }

    net = merged["network"]
    merged["network"] = {
        "lan_mode_default": _as_bool(net.get("lan_mode_default"), False),
        "preferred_port": _clamp_int(net.get("preferred_port"), 1024, 65535, 8765),
    }

    merged["schema_version"] = 1
    return merged


def _load_prefs_map(conn: Any) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value_json FROM app_preferences").fetchall()
    return {str(r["key"]): safe_json_loads(r["value_json"], None) for r in rows}


def _upsert_pref(conn: Any, key: str, value: Any) -> None:
    conn.execute(
        """
        INSERT INTO app_preferences (key, value_json)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
        """,
        (key, safe_json_dumps(value)),
    )


def _migrate_legacy_prefs(prefs: dict[str, Any]) -> dict[str, Any]:
    migrated = copy.deepcopy(DEFAULT_SETTINGS)

    legacy_arch = str(prefs.get("archive_dir") or "").strip().strip('"')
    if legacy_arch:
        migrated["storage"]["archive_dir"] = legacy_arch

    arch_settings = prefs.get("archive_settings")
    if isinstance(arch_settings, dict):
        if arch_settings.get("archive_dir") and not migrated["storage"]["archive_dir"]:
            migrated["storage"]["archive_dir"] = str(arch_settings.get("archive_dir")).strip().strip('"')
        if arch_settings.get("import_mode"):
            migrated["storage"]["import_mode"] = arch_settings.get("import_mode")
        if arch_settings.get("compress_preset"):
            migrated["storage"]["compress_preset"] = arch_settings.get("compress_preset")
        if arch_settings.get("compress_target_height"):
            migrated["storage"]["compress_target_height"] = arch_settings.get("compress_target_height")
        if arch_settings.get("compress_crf"):
            migrated["storage"]["compress_crf"] = arch_settings.get("compress_crf")
        if "compress_replace_original" in arch_settings:
            migrated["storage"]["compress_replace_original"] = arch_settings.get("compress_replace_original")

    if prefs.get("last_team_id") is not None:
        migrated["defaults"]["default_team_id"] = prefs.get("last_team_id")
    if prefs.get("last_topic"):
        migrated["defaults"]["default_topic"] = prefs.get("last_topic")
    if prefs.get("last_focus_player_id") is not None:
        migrated["defaults"]["default_focus_player_id"] = prefs.get("last_focus_player_id")
    if prefs.get("last_role"):
        migrated["defaults"]["default_role"] = prefs.get("last_role")
    elif prefs.get("last_mode"):
        lm = str(prefs.get("last_mode")).strip().lower()
        if lm in _VALID_ROLES:
            migrated["defaults"]["default_role"] = lm

    return _validate_settings(migrated, prefer_preset=bool(isinstance(arch_settings, dict) and arch_settings.get("compress_preset") and not arch_settings.get("compress_target_height")))


def _archive_dir_exists(archive_dir: str) -> bool:
    s = str(archive_dir or "").strip().strip('"')
    if not s:
        return False
    try:
        return Path(s).is_dir()
    except OSError:
        return False


def get_settings_bundle() -> dict[str, Any]:
    """Return validated settings together with setup-wizard metadata."""
    with get_db() as conn:
        prefs = _load_prefs_map(conn)
        video_count = int(conn.execute("SELECT COUNT(*) FROM videos").fetchone()[0])

        raw_saved = prefs.get(SETTINGS_PREF_KEY)
        if isinstance(raw_saved, dict):
            settings = _validate_settings(raw_saved, prefer_preset=False)
        else:
            settings = _migrate_legacy_prefs(prefs)
            _upsert_pref(conn, SETTINGS_PREF_KEY, settings)

    legacy_arch = str(prefs.get("archive_dir") or "").strip()
    effective_arch = settings["storage"]["archive_dir"] or legacy_arch
    has_existing_data = bool(video_count > 0 or bool(effective_arch))
    needs_wizard = (not bool(settings["setup"]["setup_completed"])) and (not has_existing_data)

    return {
        "settings": settings,
        "meta": {
            "needs_wizard": needs_wizard,
            "has_existing_data": has_existing_data,
            "archive_dir_exists": _archive_dir_exists(settings["storage"]["archive_dir"]),
        },
    }


def get_settings() -> dict[str, Any]:
    """Return just the merged & validated settings dictionary."""
    return get_settings_bundle()["settings"]


def update_settings(patch: dict[str, Any]) -> dict[str, Any]:
    """Deep-merge, strictly validate, persist `settings_v1`, sync legacy `archive_dir`, and return bundle."""
    if not isinstance(patch, dict):
        raise ValueError("Einstellungs-Update muss ein JSON-Objekt sein.")

    # Detect whether compress_preset is being updated without explicit height/crf override
    storage_patch = patch.get("storage") if isinstance(patch.get("storage"), dict) else {}
    prefer_preset = bool(
        "compress_preset" in storage_patch
        and "compress_target_height" not in storage_patch
        and "compress_crf" not in storage_patch
    )

    with get_db() as conn:
        prefs = _load_prefs_map(conn)
        raw_saved = prefs.get(SETTINGS_PREF_KEY)
        if isinstance(raw_saved, dict):
            current = _validate_settings(raw_saved, prefer_preset=False)
        else:
            current = _migrate_legacy_prefs(prefs)

        merged = _deep_merge(current, patch)
        validated = _validate_settings(merged, prefer_preset=prefer_preset)
        _upsert_pref(conn, SETTINGS_PREF_KEY, validated)

        # Dual-sync storage.archive_dir to legacy 'archive_dir' preference key
        if "storage" in patch:
            _upsert_pref(conn, "archive_dir", validated["storage"]["archive_dir"])

    return get_settings_bundle()
