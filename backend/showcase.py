"""Player Showcase / Scouting-Reel for DAVID 1.0.

Everything runs 100 % locally on the CPU (OpenCV + Pillow + FFmpeg, no AI, no cloud):
  * Player "Sedcard" profile (Steckbrief, Werdegang, Kontakt) stored per player
  * Cross-video / cross-team scene collection for ONE player with auto "best scenes" suggestion
  * 6 ready-to-use design templates + full customization (colors, frames, background image, club logo,
    lower thirds, intro layout, fonts)
  * Per-scene effects: zoom in / out (Ken Burns), zoom onto player, spin in / out, fan in / out, fade,
    slow motion, slow-motion replays and a 1-click spotlight freeze on the player
  * Intro card (Vorspann) and outro card (Nachspann) with real DAVID stats, contact data and QR code
  * Two export profiles: 16:9 scouting video (with contact) and 9:16 social reel (no private contact by default)
"""

from __future__ import annotations

import math
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import wave
from pathlib import Path
from typing import Any, Callable, Iterator, Optional

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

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
from .db import DATA_DIR, EXPORTS_DIR, get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .i18n import normalize_lang, t as i18n_t, translate_position, translate_tag
from .system_check import ensure_disk_space, sanitize_safe_name

try:  # OpenCV is already a hard dependency of the analyzer, but fail soft for previews.
    import cv2  # type: ignore
except Exception:  # pragma: no cover
    cv2 = None  # type: ignore

SHOWCASE_DIR = DATA_DIR / "showcase"
ASSETS_DIR = SHOWCASE_DIR / "assets"
FRAMES_DIR = SHOWCASE_DIR / "frames"

ASSET_KINDS = ("photo", "logo", "background")
ASSET_NAME_RE = re.compile(r"^(photo|logo|background)_[a-f0-9]{12}\.(png|jpg)$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_ASSET_BYTES = 15 * 1024 * 1024
MAX_ITEMS = 30
MAX_CLIP_SECONDS = 40.0
MAX_REEL_SECONDS = 8 * 60.0
FPS = 25

PROFILES = {
    "scout_16x9": {"aspect": "16:9", "private_contact": True},
    "social_9x16": {"aspect": "9:16", "private_contact": False},
}

ENTRY_FX = ("none", "fade", "zoom_in", "spin_in", "fan_in", "slide_in")
EXIT_FX = ("none", "fade", "zoom_out", "spin_out", "fan_out", "slide_out")
CAMERA_FX = ("none", "zoom_in", "zoom_out", "zoom_player")
SPEEDS = (1.0, 0.75, 0.5, 0.25)
FRAMES = ("none", "thin", "thick", "rounded", "corners", "polaroid")
BACKGROUNDS = ("solid", "gradient", "image", "blur")
LOWER_THIRDS = ("bar", "pill", "minimal", "none")
INTRO_LAYOUTS = ("split", "center", "magazine")
FONTS = ("sans", "condensed", "serif")
TRANSITIONS = ("cut", "fade", "zoom", "spin", "fan", "slide")
LOGO_POS = ("tr", "tl", "br", "bl", "none")
VERTICAL_FRAMING = ("fit", "follow")
STAT_KEYS = ("games", "goals", "shot_pct", "assists", "seven_m_won", "steals", "saves", "save_pct")
HANDS = ("rechts", "links", "beid", "")
POS_CODES = ("TW", "LA", "RL", "RM", "RR", "RA", "KM")

# Scene scoring for "best scenes" auto-pick (higher = more impressive for scouts)
TAG_SCORES = {
    "traumtor": 100, "tor": 90, "parade": 88, "assist": 80, "eins_gegen_eins": 72,
    "ballgewinn": 68, "siebenmeter_rausgeholt": 64, "abwehr_stark": 62, "gegenstoss": 58,
    "block_kooperation": 52, "gute_aktion": 50, "highlight": 50, "sperre_absetzen": 45,
    "spielzug": 30, "szene": 20, "jubel": 15, "team_moment": 15,
}
NEGATIVE_TAGS = {"fehlwurf", "tech_fehler", "foul", "zwei_minuten", "gegentor", "lernmoment", "abwehr_schwaeche", "tw_schwaeche"}

TRANSITION_TO_FX = {
    "cut": ("none", "none"),
    "fade": ("fade", "fade"),
    "zoom": ("zoom_in", "zoom_out"),
    "spin": ("spin_in", "spin_out"),
    "fan": ("fan_in", "fan_out"),
    "slide": ("slide_in", "slide_out"),
}

# ---------------------------------------------------------------------------
# Design templates (starter layouts for amateurs: 1 click -> professional result)
# ---------------------------------------------------------------------------

TEMPLATES: list[dict[str, Any]] = [
    {
        "key": "broadcast",
        "design": {
            "primary": "#0A0B0E", "secondary": "#161A23", "accent": "#D4A359", "highlight": "#FF4419", "text": "#F7F7F5",
            "frame": "corners", "background": "gradient", "lower_third": "bar", "intro_layout": "split",
            "font": "sans", "transition": "fade", "logo_pos": "tr",
        },
    },
    {
        "key": "club_classic",
        "design": {
            "primary": "#102A5C", "secondary": "#1D4ED8", "accent": "#FFFFFF", "highlight": "#FACC15", "text": "#FFFFFF",
            "frame": "thin", "background": "gradient", "lower_third": "pill", "intro_layout": "center",
            "font": "sans", "transition": "slide", "logo_pos": "tl",
        },
    },
    {
        "key": "scout_white",
        "design": {
            "primary": "#F4F5F7", "secondary": "#FFFFFF", "accent": "#C8102E", "highlight": "#C8102E", "text": "#111318",
            "frame": "rounded", "background": "solid", "lower_third": "minimal", "intro_layout": "split",
            "font": "sans", "transition": "cut", "logo_pos": "tr",
        },
    },
    {
        "key": "arena_neon",
        "design": {
            "primary": "#07080C", "secondary": "#14161D", "accent": "#FF4419", "highlight": "#FFD23F", "text": "#FFFFFF",
            "frame": "thick", "background": "gradient", "lower_third": "bar", "intro_layout": "center",
            "font": "condensed", "transition": "zoom", "logo_pos": "tr",
        },
    },
    {
        "key": "magazine",
        "design": {
            "primary": "#111111", "secondary": "#2A2A2A", "accent": "#F2C14E", "highlight": "#F2C14E", "text": "#FFFFFF",
            "frame": "polaroid", "background": "blur", "lower_third": "pill", "intro_layout": "magazine",
            "font": "serif", "transition": "fan", "logo_pos": "br",
        },
    },
    {
        "key": "minimal_pro",
        "design": {
            "primary": "#15171C", "secondary": "#1E2128", "accent": "#E5E7EB", "highlight": "#FF4419", "text": "#F3F4F6",
            "frame": "none", "background": "solid", "lower_third": "minimal", "intro_layout": "center",
            "font": "sans", "transition": "spin", "logo_pos": "tr",
        },
    },
]
TEMPLATE_BY_KEY = {tpl["key"]: tpl for tpl in TEMPLATES}

DEFAULT_DESIGN: dict[str, Any] = {
    **TEMPLATE_BY_KEY["broadcast"]["design"],
    "frame_color": "",
    "bg_image_asset": "",
    "logo_asset": "",
    "intro_seconds": 4.0,
    "outro_seconds": 5.0,
    "vertical_framing": "fit",
    "show_player_badge": True,
}

DEFAULT_OPTIONS: dict[str, Any] = {
    "stats": ["games", "goals", "shot_pct", "assists"],
    "show_intro": True,
    "show_outro": True,
    "show_contact": True,
    "show_qr": True,
    "social_show_contact": False,
    "audio": "original",
    "quality": 720,
    "profiles": ["scout_16x9"],
    "order": "best",
}

DEFAULT_FX: dict[str, Any] = {
    "entry": "",
    "exit": "",
    "camera": "none",
    "speed": 1.0,
    "replay": 0,
    "spotlight": None,
    "spotlight_seconds": 0.8,
    "lower_third": True,
    "caption": "",
}


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def ensure_showcase_dirs() -> None:
    for d in (SHOWCASE_DIR, ASSETS_DIR, FRAMES_DIR):
        d.mkdir(parents=True, exist_ok=True)


def _clamp(v: Any, lo: float, hi: float, default: float) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if math.isnan(f) or math.isinf(f):
        return default
    return max(lo, min(hi, f))


def _txt(v: Any, max_len: int) -> str:
    s = "" if v is None else str(v)
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", s).strip()
    return s[:max_len]


def _hex(v: Any, default: str) -> str:
    s = str(v or "").strip()
    return s.upper() if HEX_RE.match(s) else default


def _choice(v: Any, allowed: tuple, default: Any) -> Any:
    return v if v in allowed else default


def _rgb(hex_color: str) -> tuple[int, int, int]:
    c = (hex_color or "#000000").lstrip("#")
    try:
        return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16))
    except (ValueError, IndexError):
        return (0, 0, 0)


def _bgr(hex_color: str) -> tuple[int, int, int]:
    r, g, b = _rgb(hex_color)
    return (b, g, r)


def _luma(hex_color: str) -> float:
    r, g, b = _rgb(hex_color)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def valid_asset_name(name: Any) -> Optional[str]:
    s = str(name or "").strip()
    return s if ASSET_NAME_RE.match(s) else None


def asset_path(name: Any) -> Optional[Path]:
    ok = valid_asset_name(name)
    if not ok:
        return None
    p = ASSETS_DIR / ok
    return p if p.exists() else None


# ---------------------------------------------------------------------------
# Sanitizers (everything coming from the UI is validated & clamped)
# ---------------------------------------------------------------------------

def sanitize_profile(raw: Any) -> dict[str, Any]:
    d = raw if isinstance(raw, dict) else {}
    positions = [p for p in (d.get("positions") or []) if p in POS_CODES][:3] if isinstance(d.get("positions"), list) else []
    stations_raw = d.get("stations") if isinstance(d.get("stations"), list) else []
    stations = [s for s in (_txt(x, 48) for x in stations_raw) if s][:4]
    birth = d.get("birth_year")
    try:
        birth_i = int(birth) if birth not in (None, "") else None
    except (TypeError, ValueError):
        birth_i = None
    if birth_i is not None and not (1940 <= birth_i <= 2030):
        birth_i = None
    height = d.get("height_cm")
    try:
        height_i = int(height) if height not in (None, "") else None
    except (TypeError, ValueError):
        height_i = None
    if height_i is not None and not (100 <= height_i <= 235):
        height_i = None
    email = _txt(d.get("email"), 80)
    if email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        email = ""
    phone = re.sub(r"[^0-9+()/\- ]", "", _txt(d.get("phone"), 32)).strip()
    url = _txt(d.get("url"), 160)
    if url and not re.match(r"^(https?://|mailto:|tel:)", url, flags=re.IGNORECASE):
        url = "https://" + url if "." in url and " " not in url else ""
    return {
        "display_name": _txt(d.get("display_name"), 40),
        "birth_year": birth_i,
        "height_cm": height_i,
        "hand": _choice(d.get("hand"), HANDS, ""),
        "positions": positions,
        "club": _txt(d.get("club"), 48),
        "league": _txt(d.get("league"), 48),
        "nationality": _txt(d.get("nationality"), 32),
        "bio": _txt(d.get("bio"), 240),
        "stations": stations,
        "availability": _txt(d.get("availability"), 48),
        "contact_name": _txt(d.get("contact_name"), 48),
        "contact_role": _choice(d.get("contact_role"), ("player", "parent", "coach", "agent", ""), ""),
        "email": email,
        "phone": phone,
        "url": url,
        "photo_asset": valid_asset_name(d.get("photo_asset")) or "",
        "jersey_number": int(_clamp(d.get("jersey_number"), 0, 99, -1)) if d.get("jersey_number") not in (None, "") else None,
    }


def sanitize_design(raw: Any, base_key: str = "broadcast") -> dict[str, Any]:
    d = raw if isinstance(raw, dict) else {}
    base = {**DEFAULT_DESIGN, **(TEMPLATE_BY_KEY.get(base_key) or TEMPLATE_BY_KEY["broadcast"])["design"]}
    out = {
        "primary": _hex(d.get("primary"), base["primary"]),
        "secondary": _hex(d.get("secondary"), base["secondary"]),
        "accent": _hex(d.get("accent"), base["accent"]),
        "highlight": _hex(d.get("highlight"), base["highlight"]),
        "text": _hex(d.get("text"), base["text"]),
        "frame": _choice(d.get("frame"), FRAMES, base["frame"]),
        "frame_color": _hex(d.get("frame_color"), "") if d.get("frame_color") else "",
        "background": _choice(d.get("background"), BACKGROUNDS, base["background"]),
        "bg_image_asset": valid_asset_name(d.get("bg_image_asset")) or "",
        "logo_asset": valid_asset_name(d.get("logo_asset")) or "",
        "logo_pos": _choice(d.get("logo_pos"), LOGO_POS, base["logo_pos"]),
        "lower_third": _choice(d.get("lower_third"), LOWER_THIRDS, base["lower_third"]),
        "intro_layout": _choice(d.get("intro_layout"), INTRO_LAYOUTS, base["intro_layout"]),
        "font": _choice(d.get("font"), FONTS, base["font"]),
        "transition": _choice(d.get("transition"), TRANSITIONS, base["transition"]),
        "intro_seconds": round(_clamp(d.get("intro_seconds"), 2.0, 8.0, 4.0), 1),
        "outro_seconds": round(_clamp(d.get("outro_seconds"), 2.0, 10.0, 5.0), 1),
        "vertical_framing": _choice(d.get("vertical_framing"), VERTICAL_FRAMING, "fit"),
        "show_player_badge": bool(d.get("show_player_badge", True)),
    }
    if out["background"] == "image" and not out["bg_image_asset"]:
        out["background"] = "gradient"
    return out


def sanitize_options(raw: Any) -> dict[str, Any]:
    d = raw if isinstance(raw, dict) else {}
    stats = [k for k in (d.get("stats") or []) if k in STAT_KEYS] if isinstance(d.get("stats"), list) else list(DEFAULT_OPTIONS["stats"])
    profiles = [p for p in (d.get("profiles") or []) if p in PROFILES] if isinstance(d.get("profiles"), list) else ["scout_16x9"]
    q = int(_clamp(d.get("quality"), 480, 1080, 720))
    return {
        "stats": stats,
        "show_intro": bool(d.get("show_intro", True)),
        "show_outro": bool(d.get("show_outro", True)),
        "show_contact": bool(d.get("show_contact", True)),
        "show_qr": bool(d.get("show_qr", True)),
        "social_show_contact": bool(d.get("social_show_contact", False)),
        "audio": _choice(d.get("audio"), ("original", "mute"), "original"),
        "quality": 1080 if q >= 1080 else 720,
        "profiles": profiles or ["scout_16x9"],
        "order": _choice(d.get("order"), ("best", "chrono", "manual"), "best"),
    }


def sanitize_fx(raw: Any) -> dict[str, Any]:
    d = raw if isinstance(raw, dict) else {}
    sp = d.get("spotlight")
    spot = None
    if isinstance(sp, dict):
        try:
            spot = {"x": round(_clamp(sp.get("x"), 0.0, 1.0, 0.5), 4), "y": round(_clamp(sp.get("y"), 0.0, 1.0, 0.5), 4)}
        except Exception:
            spot = None
    speed = _clamp(d.get("speed"), 0.25, 1.0, 1.0)
    speed = min(SPEEDS, key=lambda s: abs(s - speed))
    return {
        "entry": _choice(d.get("entry"), ENTRY_FX, ""),
        "exit": _choice(d.get("exit"), EXIT_FX, ""),
        "camera": _choice(d.get("camera"), CAMERA_FX, "none"),
        "speed": speed,
        "replay": int(_clamp(d.get("replay"), 0, 2, 0)),
        "spotlight": spot,
        "spotlight_seconds": round(_clamp(d.get("spotlight_seconds"), 0.0, 2.0, 0.8), 2),
        "lower_third": bool(d.get("lower_third", True)),
        "caption": _txt(d.get("caption"), 70),
        "trim_start": round(_clamp(d.get("trim_start"), -5.0, 10.0, 0.0), 2),
        "trim_end": round(_clamp(d.get("trim_end"), -10.0, 5.0, 0.0), 2),
    }


def sanitize_items(raw: Any) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen: set[int] = set()
    for it in raw if isinstance(raw, list) else []:
        if not isinstance(it, dict):
            continue
        try:
            cid = int(it.get("clip_id"))
        except (TypeError, ValueError):
            continue
        if cid in seen:
            continue
        seen.add(cid)
        items.append({"clip_id": cid, "enabled": bool(it.get("enabled", True)), "fx": sanitize_fx(it.get("fx"))})
        if len(items) >= 80:
            break
    return items


# ---------------------------------------------------------------------------
# DB access: profiles, projects, player clips & stats
# ---------------------------------------------------------------------------

def _player_row(conn: Any, player_id: int) -> Optional[dict[str, Any]]:
    row = conn.execute(
        "SELECT p.*, t.name AS team_name, t.primary_color AS team_color FROM players p LEFT JOIN teams t ON t.id = p.team_id WHERE p.id = ?",
        (player_id,),
    ).fetchone()
    return dict(row) if row else None


_PLACEHOLDER_TEAMS = {
    "meine mannschaft (vorlage)",
    "einzelspieler",
    "individual players",
    "jogadores individuais",
}


def _is_placeholder_team(name: Any) -> bool:
    return str(name or "").strip().lower() in _PLACEHOLDER_TEAMS


def create_quick_player(jersey_number: int, name: str = "", lang: str = "de") -> dict[str, Any]:
    """Create a player from just a jersey number (optional name) without forcing any team choice."""
    try:
        num = int(jersey_number)
    except (TypeError, ValueError):
        raise ValueError("jersey_number")
    if not (0 <= num <= 99):
        raise ValueError("jersey_number")
    clean_name = _txt(name, 60) or i18n_t("backend.showcase.quick_player_name", lang, num=num)
    now = utc_now_iso()
    with get_db() as conn:
        trow = conn.execute(
            "SELECT id FROM teams WHERE LOWER(TRIM(name)) IN ('einzelspieler', 'individual players', 'jogadores individuais') ORDER BY id ASC LIMIT 1"
        ).fetchone()
        if trow:
            team_id = int(trow["id"])
        else:
            cur_t = conn.execute(
                """
                INSERT INTO teams (name, club, primary_color, secondary_color, gk_color, learned_hsv_json, created_at)
                VALUES ('Einzelspieler', '', '#1d4ed8', '#ffffff', '#eab308', '{}', ?)
                """,
                (now,),
            )
            team_id = int(cur_t.lastrowid)
        cur_p = conn.execute(
            """
            INSERT INTO players (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
            VALUES (?, ?, ?, 'RM', 'rechts', '', '{}', ?)
            """,
            (team_id, clean_name, num, now),
        )
        pid = int(cur_p.lastrowid)
        try:
            conn.execute(
                """
                INSERT OR IGNORE INTO player_team_memberships (player_id, team_id, jersey_number, position, role_label, created_at)
                VALUES (?, ?, ?, 'RM', '', ?)
                """,
                (pid, team_id, num, now),
            )
        except Exception:
            pass
    return {
        "id": pid,
        "team_id": team_id,
        "name": clean_name,
        "jersey_number": num,
        "position": "RM",
        "handedness": "rechts",
    }


def load_profile(player_id: int) -> Optional[dict[str, Any]]:
    with get_db() as conn:
        player = _player_row(conn, player_id)
        if not player:
            return None
        row = conn.execute("SELECT data_json FROM showcase_profiles WHERE player_id = ?", (player_id,)).fetchone()
    data = sanitize_profile(safe_json_loads(row["data_json"], {}) if row else {})
    if not data["club"] and not _is_placeholder_team(player.get("team_name")):
        data["club"] = str(player.get("team_name") or "")
    if not data["positions"] and player.get("position") in POS_CODES:
        data["positions"] = [player["position"]]
    if not data["hand"] and player.get("handedness") in ("rechts", "links"):
        data["hand"] = player["handedness"]
    return {
        "player": {
            "id": int(player["id"]),
            "name": str(player.get("name") or ""),
            "jersey_number": int(player.get("jersey_number") or 0),
            "position": str(player.get("position") or ""),
            "team_name": str(player.get("team_name") or ""),
            "team_color": str(player.get("team_color") or ""),
        },
        "profile": data,
        "has_saved_profile": bool(row),
    }


def save_profile(player_id: int, raw: Any) -> dict[str, Any]:
    data = sanitize_profile(raw)
    with get_db() as conn:
        if not _player_row(conn, player_id):
            raise KeyError("player")
        conn.execute(
            """
            INSERT INTO showcase_profiles (player_id, data_json, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(player_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
            """,
            (player_id, safe_json_dumps(data), utc_now_iso()),
        )
    return load_profile(player_id) or {}


def _clip_score(clip: dict[str, Any]) -> float:
    tags = [str(t).lower() for t in (clip.get("tags") or [])]
    pos = [TAG_SCORES.get(t, 0) for t in tags if t not in NEGATIVE_TAGS]
    score = float(max(pos) if pos else 0)
    if any(t in NEGATIVE_TAGS for t in tags) and not pos:
        score -= 40
    if str(clip.get("rating") or "") == "good":
        score += 18
    elif str(clip.get("rating") or "") == "improve":
        score -= 25
    if clip.get("confirmed"):
        score += 4
    dur = float(clip.get("end_time") or 0) - float(clip.get("start_time") or 0)
    if dur > 18:
        score -= 6
    return round(score, 1)


def list_player_clips(player_id: int, lang: str = "de") -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.id, c.video_id, c.start_time, c.end_time, c.title, c.tags_json, c.rating, c.confirmed,
                   c.source, c.crop_json, c.raw_ocr_text, c.ai_confidence, v.title AS video_title, v.opponent, v.match_date, v.file_path,
                   v.width, v.height, v.duration AS video_duration, v.storage_status, t.name AS team_name
            FROM clips c
            JOIN videos v ON v.id = c.video_id
            LEFT JOIN teams t ON t.id = v.team_id
            WHERE c.player_id = ?
            ORDER BY v.match_date DESC, v.id DESC, c.start_time ASC
            """,
            (player_id,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["tags"] = safe_json_loads(d.pop("tags_json", "[]"), []) or []
        d["crop"] = safe_json_loads(d.pop("crop_json", ""), None) if d.get("crop_json") else None
        d.pop("crop_json", None)
        d["confirmed"] = bool(d.get("confirmed", 1))
        d["raw_ocr_text"] = str(d.get("raw_ocr_text") or "")
        d["ai_confidence"] = round(float(d["ai_confidence"]), 3) if d.get("ai_confidence") is not None else None
        fp = str(d.pop("file_path") or "")
        d["file_exists"] = bool(fp) and Path(fp).is_file()
        d["duration"] = round(max(0.0, float(d["end_time"]) - float(d["start_time"])), 2)
        d["score"] = _clip_score(d)
        d["tag_labels"] = [translate_tag(t, lang) for t in d["tags"]]
        d["negative"] = bool(d["tags"]) and all(str(t).lower() in NEGATIVE_TAGS for t in d["tags"])
        out.append(d)
    return out


def auto_pick(clips: list[dict[str, Any]], count: int = 12, max_total: float = 150.0, order: str = "best") -> list[int]:
    confirmed_usable = [c for c in clips if c.get("file_exists") and c.get("confirmed") and not c.get("negative")]
    unconfirmed_usable = [c for c in clips if c.get("file_exists") and not c.get("confirmed") and not c.get("negative")]
    confirmed_usable.sort(key=lambda c: (-float(c["score"]), str(c.get("match_date") or ""), float(c["start_time"])))
    unconfirmed_usable.sort(key=lambda c: (-float(c["score"]), str(c.get("match_date") or ""), float(c["start_time"])))
    # Prefer confirmed clips, then fill up with unconfirmed AI-detected clips if needed
    usable = confirmed_usable + unconfirmed_usable
    picked: list[dict[str, Any]] = []
    total = 0.0
    per_tag: dict[str, int] = {}
    cap_same = max(3, int(math.ceil(count * 0.6)))
    for c in usable:
        if len(picked) >= count:
            break
        main_tag = str((c.get("tags") or ["szene"])[0]).lower()
        if per_tag.get(main_tag, 0) >= cap_same:
            continue
        dur = min(MAX_CLIP_SECONDS, float(c["duration"]))
        if total + dur > max_total and picked:
            continue
        picked.append(c)
        total += dur
        per_tag[main_tag] = per_tag.get(main_tag, 0) + 1
    if order == "chrono":
        picked.sort(key=lambda c: (str(c.get("match_date") or ""), int(c["video_id"]), float(c["start_time"])))
    return [int(c["id"]) for c in picked]


def compute_player_stats(player_id: int, video_ids: Optional[list[int]] = None) -> dict[str, Any]:
    """Honest stats derived ONLY from scenes/lineups recorded in DAVID."""
    with get_db() as conn:
        params: list[Any] = [player_id]
        vid_filter = ""
        if video_ids:
            vid_filter = f" AND video_id IN ({','.join('?' for _ in video_ids)})"
            params.extend(int(v) for v in video_ids)
        rows = conn.execute(
            f"SELECT video_id, tags_json FROM clips WHERE player_id = ? AND confirmed = 1{vid_filter}", params
        ).fetchall()
        games: set[int] = {int(r["video_id"]) for r in rows}
        try:
            lrows = conn.execute(
                f"SELECT video_id FROM video_lineup WHERE player_id = ? AND played = 1{vid_filter}", params
            ).fetchall()
            games.update(int(r["video_id"]) for r in lrows)
        except Exception:
            pass
    counts: dict[str, int] = {}
    for r in rows:
        for tag in safe_json_loads(r["tags_json"], []) or []:
            k = str(tag).lower()
            counts[k] = counts.get(k, 0) + 1
    goals = counts.get("tor", 0) + counts.get("traumtor", 0)
    misses = counts.get("fehlwurf", 0)
    saves = counts.get("parade", 0)
    conceded = counts.get("gegentor", 0)
    stats: dict[str, Any] = {
        "games": len(games),
        "goals": goals,
        "shot_pct": round(100.0 * goals / (goals + misses)) if (goals + misses) >= 3 else None,
        "assists": counts.get("assist", 0),
        "seven_m_won": counts.get("siebenmeter_rausgeholt", 0),
        "steals": counts.get("ballgewinn", 0),
        "saves": saves,
        "save_pct": round(100.0 * saves / (saves + conceded)) if (saves + conceded) >= 5 else None,
    }
    return stats


def _hydrate_project(row: Any) -> dict[str, Any]:
    d = dict(row)
    key = str(d.get("template_key") or "broadcast")
    d["design"] = sanitize_design(safe_json_loads(d.pop("design_json", "{}"), {}), key)
    d["items"] = sanitize_items(safe_json_loads(d.pop("items_json", "[]"), []))
    d["options"] = sanitize_options(safe_json_loads(d.pop("options_json", "{}"), {}))
    return d


def list_projects(player_id: Optional[int] = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        if player_id:
            rows = conn.execute(
                "SELECT s.*, p.name AS player_name FROM showcase_projects s JOIN players p ON p.id = s.player_id WHERE s.player_id = ? ORDER BY s.updated_at DESC",
                (player_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT s.*, p.name AS player_name FROM showcase_projects s JOIN players p ON p.id = s.player_id ORDER BY s.updated_at DESC LIMIT 100"
            ).fetchall()
    return [_hydrate_project(r) for r in rows]


def get_project(project_id: int) -> Optional[dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute(
            "SELECT s.*, p.name AS player_name FROM showcase_projects s JOIN players p ON p.id = s.player_id WHERE s.id = ?",
            (project_id,),
        ).fetchone()
    return _hydrate_project(row) if row else None


def create_project(player_id: int, name: str, template_key: str, lang: str = "de") -> dict[str, Any]:
    key = template_key if template_key in TEMPLATE_BY_KEY else "broadcast"
    clean_name = sanitize_safe_name(name, default=i18n_t("backend.showcase.default_project", lang), max_len=60, is_filename=False)
    design = sanitize_design({}, key)
    with get_db() as conn:
        player = _player_row(conn, player_id)
        if not player:
            raise KeyError("player")
        if key == "club_classic" and HEX_RE.match(str(player.get("team_color") or "")):
            design["secondary"] = str(player["team_color"]).upper()
    clips = list_player_clips(player_id, lang)
    picked = auto_pick(clips, 12, 150.0, "best")
    items = [{"clip_id": cid, "enabled": True, "fx": sanitize_fx({})} for cid in picked]
    now = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO showcase_projects (player_id, name, template_key, design_json, items_json, options_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (player_id, clean_name, key, safe_json_dumps(design), safe_json_dumps(items), safe_json_dumps(sanitize_options({})), now, now),
        )
        pid = int(cur.lastrowid)
    return get_project(pid) or {}


def update_project(project_id: int, payload: dict[str, Any], lang: str = "de") -> Optional[dict[str, Any]]:
    cur_p = get_project(project_id)
    if not cur_p:
        return None
    name = cur_p["name"]
    if "name" in payload:
        name = sanitize_safe_name(payload.get("name"), default=cur_p["name"], max_len=60, is_filename=False)
    key = payload.get("template_key") if payload.get("template_key") in TEMPLATE_BY_KEY else cur_p["template_key"]
    if "template_key" in payload and payload.get("template_key") in TEMPLATE_BY_KEY and "design" not in payload:
        design = sanitize_design({**{k: cur_p["design"].get(k) for k in ("bg_image_asset", "logo_asset")}}, key)
        if design["bg_image_asset"]:
            design["background"] = "image" if cur_p["design"].get("background") == "image" else design["background"]
    else:
        design = sanitize_design(payload.get("design", cur_p["design"]), key)
    items = sanitize_items(payload.get("items", cur_p["items"]))
    options = sanitize_options(payload.get("options", cur_p["options"]))
    with get_db() as conn:
        conn.execute(
            """
            UPDATE showcase_projects SET name = ?, template_key = ?, design_json = ?, items_json = ?, options_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, key, safe_json_dumps(design), safe_json_dumps(items), safe_json_dumps(options), utc_now_iso(), project_id),
        )
    return get_project(project_id)


def delete_project(project_id: int) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM showcase_projects WHERE id = ?", (project_id,))
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Asset upload (photo / logo / background) – validated & normalized via Pillow
# ---------------------------------------------------------------------------

def save_asset(kind: str, raw_bytes: bytes) -> str:
    if kind not in ASSET_KINDS:
        raise ValueError("kind")
    if not raw_bytes or len(raw_bytes) > MAX_ASSET_BYTES:
        raise ValueError("size")
    ensure_showcase_dirs()
    ok, _free, msg = ensure_disk_space(ASSETS_DIR, min_free_mb=50.0)
    if not ok:
        raise OSError(msg)
    import io

    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img.load()
    except Exception as exc:
        raise ValueError("image") from exc
    if img.width < 16 or img.height < 16 or img.width * img.height > 60_000_000:
        raise ValueError("image")
    img.thumbnail((2000, 2000))
    name_id = uuid.uuid4().hex[:12]
    if kind == "logo":
        out = ASSETS_DIR / f"logo_{name_id}.png"
        img.convert("RGBA").save(out, "PNG", optimize=True)
    else:
        out = ASSETS_DIR / f"{kind}_{name_id}.jpg"
        img.convert("RGB").save(out, "JPEG", quality=90)
    return out.name


# ---------------------------------------------------------------------------
# Fonts & text drawing
# ---------------------------------------------------------------------------

_FONT_CACHE: dict[tuple[str, bool, int], ImageFont.ImageFont] = {}
_FONT_FILES = {
    ("sans", False): ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "DejaVuSans.ttf", "arial.ttf"],
    ("sans", True): ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "DejaVuSans-Bold.ttf", "arialbd.ttf"],
    ("condensed", False): ["C:/Windows/Fonts/bahnschrift.ttf", "C:/Windows/Fonts/arialn.ttf", "C:/Windows/Fonts/segoeui.ttf", "DejaVuSansCondensed.ttf"],
    ("condensed", True): ["C:/Windows/Fonts/bahnschrift.ttf", "C:/Windows/Fonts/arialnb.ttf", "C:/Windows/Fonts/segoeuib.ttf", "DejaVuSansCondensed-Bold.ttf"],
    ("serif", False): ["C:/Windows/Fonts/georgia.ttf", "C:/Windows/Fonts/times.ttf", "DejaVuSerif.ttf"],
    ("serif", True): ["C:/Windows/Fonts/georgiab.ttf", "C:/Windows/Fonts/timesbd.ttf", "DejaVuSerif-Bold.ttf"],
}


def _font(style: str, bold: bool, size: int) -> ImageFont.ImageFont:
    size = max(8, int(size))
    key = (style if style in FONTS else "sans", bool(bold), size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    font: Optional[ImageFont.ImageFont] = None
    for path in _FONT_FILES.get((key[0], key[1]), []) + _FONT_FILES[("sans", key[1])]:
        try:
            font = ImageFont.truetype(path, size)
            break
        except Exception:
            continue
    if font is None:
        try:
            font = ImageFont.load_default(size=size)  # Pillow >= 10.1
        except Exception:
            font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def _text_w(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> int:
    try:
        box = draw.textbbox((0, 0), text, font=font)
        return int(box[2] - box[0])
    except Exception:
        return len(text) * 8


def _fit_font(draw: ImageDraw.ImageDraw, text: str, style: str, bold: bool, size: int, max_w: int, min_size: int = 12) -> ImageFont.ImageFont:
    s = size
    while s > min_size:
        f = _font(style, bold, s)
        if _text_w(draw, text, f) <= max_w:
            return f
        s = int(s * 0.9)
    return _font(style, bold, min_size)


def _wrap(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_w: int, max_lines: int) -> list[str]:
    words = str(text or "").split()
    lines: list[str] = []
    cur = ""
    for w in words:
        cand = f"{cur} {w}".strip()
        if _text_w(draw, cand, font) <= max_w:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and len(" ".join(lines)) < len(" ".join(words)):
        last = lines[-1]
        while last and _text_w(draw, last + "…", font) > max_w:
            last = last[:-1]
        lines[-1] = last.rstrip() + "…"
    return lines


# ---------------------------------------------------------------------------
# Backgrounds, frames, QR
# ---------------------------------------------------------------------------

def _cover(img: Image.Image, w: int, h: int, focus: tuple[float, float] = (0.5, 0.4)) -> Image.Image:
    src_w, src_h = img.size
    scale = max(w / src_w, h / src_h)
    nw, nh = max(1, int(src_w * scale + 0.5)), max(1, int(src_h * scale + 0.5))
    img = img.resize((nw, nh), Image.LANCZOS)
    x0 = int(max(0, min(nw - w, focus[0] * nw - w / 2)))
    y0 = int(max(0, min(nh - h, focus[1] * nh - h / 2)))
    return img.crop((x0, y0, x0 + w, y0 + h))


def make_background(w: int, h: int, design: dict[str, Any], blur_source: Optional[Image.Image] = None) -> Image.Image:
    kind = design.get("background", "gradient")
    primary = _rgb(design["primary"])
    secondary = _rgb(design["secondary"])
    if kind == "image":
        p = asset_path(design.get("bg_image_asset"))
        if p:
            try:
                img = Image.open(p).convert("RGB")
                img = _cover(img, w, h)
                dark = Image.new("RGB", (w, h), primary)
                return Image.blend(img, dark, 0.35)
            except Exception:
                pass
        kind = "gradient"
    if kind == "blur" and blur_source is not None:
        img = _cover(blur_source.convert("RGB"), w, h).filter(ImageFilter.GaussianBlur(radius=max(12, w // 40)))
        dark = Image.new("RGB", (w, h), primary)
        return Image.blend(img, dark, 0.45)
    if kind == "solid" or kind == "blur":
        return Image.new("RGB", (w, h), primary)
    # Diagonal gradient primary -> secondary (numpy, fast)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    tmix = np.clip((xx / max(1, w) * 0.35 + yy / max(1, h) * 0.65), 0.0, 1.0)[..., None]
    a = np.array(primary, dtype=np.float32)[None, None, :]
    b = np.array(secondary, dtype=np.float32)[None, None, :]
    arr = (a * (1.0 - tmix) + b * tmix).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


def _frame_color(design: dict[str, Any]) -> tuple[int, int, int]:
    return _rgb(design.get("frame_color") or design["accent"])


def video_rect(w: int, h: int, design: dict[str, Any], vertical: bool) -> tuple[int, int, int, int]:
    """Return (x, y, rw, rh) of the video area inside the canvas for the chosen frame style."""
    frame = design.get("frame", "none")
    if vertical:
        # Fit 16:9 footage across the width, centered slightly above middle (room for lower third below)
        pad = int(w * (0.05 if frame in ("thick", "polaroid", "rounded") else 0.0))
        rw = w - 2 * pad
        rh = int(rw * 9 / 16)
        y = int(h * 0.30)
        return (pad, y, rw, rh)
    if frame in ("thick", "polaroid"):
        pad = int(h * 0.055)
        return (pad, pad, w - 2 * pad, h - 2 * pad - (int(h * 0.05) if frame == "polaroid" else 0))
    if frame == "rounded":
        pad = int(h * 0.035)
        return (pad, pad, w - 2 * pad, h - 2 * pad)
    return (0, 0, w, h)


def build_overlay(
    w: int,
    h: int,
    design: dict[str, Any],
    vertical: bool,
    caption: str,
    badge: str,
    show_lower_third: bool,
    logo: Optional[Image.Image],
    top_label: str = "",
) -> Image.Image:
    """Static RGBA overlay per scene: frame, lower third, player badge, logo."""
    ov = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov)
    accent = _rgb(design["accent"])
    highlight = _rgb(design["highlight"])
    text_c = _rgb(design["text"])
    prim = _rgb(design["primary"])
    fcol = _frame_color(design)
    style = design.get("font", "sans")
    u = min(w, h) / 720.0
    vx, vy, vw, vh = video_rect(w, h, design, vertical)
    frame = design.get("frame", "none")

    if frame == "thin":
        t = max(2, int(3 * u))
        dr.rectangle([vx + t, vy + t, vx + vw - t, vy + vh - t], outline=fcol + (235,), width=t)
    elif frame == "thick":
        t = max(4, int(8 * u))
        dr.rectangle([vx - t, vy - t, vx + vw + t, vy + vh + t], outline=fcol + (255,), width=t)
    elif frame == "rounded":
        t = max(3, int(5 * u))
        dr.rounded_rectangle([vx - t // 2, vy - t // 2, vx + vw + t // 2, vy + vh + t // 2], radius=int(22 * u), outline=fcol + (255,), width=t)
    elif frame == "corners":
        L = int(54 * u)
        t = max(3, int(5 * u))
        m = int(18 * u)
        for (cx, cy, sx, sy) in ((vx + m, vy + m, 1, 1), (vx + vw - m, vy + m, -1, 1), (vx + m, vy + vh - m, 1, -1), (vx + vw - m, vy + vh - m, -1, -1)):
            dr.line([(cx, cy), (cx + sx * L, cy)], fill=fcol + (255,), width=t)
            dr.line([(cx, cy), (cx, cy + sy * L)], fill=fcol + (255,), width=t)
    elif frame == "polaroid":
        t = max(6, int(10 * u))
        dr.rectangle([vx - t, vy - t, vx + vw + t, vy + vh + t + int(h * 0.05)], outline=(250, 250, 248, 255), width=t)

    # Lower third
    if show_lower_third and caption:
        lt = design.get("lower_third", "bar")
        fsize = int(24 * u) if not vertical else int(30 * u)
        font = _fit_font(dr, caption, style, True, fsize, int(w * 0.82))
        tw = _text_w(dr, caption, font)
        if vertical:
            base_y = vy + vh + int(40 * u)
            x0 = int((w - tw) / 2)
        else:
            base_y = vy + vh - int(74 * u)
            x0 = vx + int(34 * u)
        pad_x, pad_y = int(18 * u), int(10 * u)
        fh = fsize + 2 * pad_y
        if lt == "bar":
            dr.rectangle([x0 - pad_x, base_y, x0 + tw + pad_x, base_y + fh], fill=prim + (225,))
            dr.rectangle([x0 - pad_x, base_y, x0 - pad_x + max(4, int(6 * u)), base_y + fh], fill=accent + (255,))
            dr.text((x0 + int(4 * u), base_y + pad_y - int(2 * u)), caption, font=font, fill=text_c + (255,))
        elif lt == "pill":
            dr.rounded_rectangle([x0 - pad_x, base_y, x0 + tw + pad_x, base_y + fh], radius=fh // 2, fill=accent + (235,))
            tc = (17, 19, 24) if _luma(design["accent"]) > 150 else (255, 255, 255)
            dr.text((x0, base_y + pad_y - int(2 * u)), caption, font=font, fill=tc + (255,))
        elif lt == "minimal":
            shadow = (0, 0, 0, 170) if _luma(design["text"]) > 128 else (255, 255, 255, 170)
            dr.text((x0 + 2, base_y + pad_y), caption, font=font, fill=shadow)
            dr.text((x0, base_y + pad_y - 2), caption, font=font, fill=text_c + (255,))
            dr.line([(x0, base_y + fh + int(2 * u)), (x0 + int(tw * 0.35), base_y + fh + int(2 * u))], fill=accent + (255,), width=max(2, int(3 * u)))

    # Player badge (top-left) e.g. "#8 · Max Mustermann"
    if badge and design.get("show_player_badge", True):
        bsize = int(20 * u) if not vertical else int(28 * u)
        bfont = _fit_font(dr, badge, style, True, bsize, int(w * 0.6))
        bw = _text_w(dr, badge, bfont)
        if vertical:
            bx, by = int((w - bw) / 2), vy - int(70 * u)
        else:
            bx, by = vx + int(30 * u), vy + int(26 * u)
        dr.rounded_rectangle([bx - int(12 * u), by - int(6 * u), bx + bw + int(12 * u), by + bsize + int(10 * u)], radius=int(8 * u), fill=(0, 0, 0, 150))
        dr.rectangle([bx - int(12 * u), by - int(6 * u), bx - int(8 * u), by + bsize + int(10 * u)], fill=highlight + (255,))
        dr.text((bx, by - int(2 * u)), badge, font=bfont, fill=(255, 255, 255, 255))

    if top_label:
        tsize = int(22 * u)
        tfont = _font(style, True, tsize)
        tw2 = _text_w(dr, top_label, tfont)
        tx = vx + vw - tw2 - int(36 * u) if not vertical else int((w - tw2) / 2)
        ty = vy + int(26 * u) if not vertical else vy + vh + int(110 * u)
        dr.rounded_rectangle([tx - int(12 * u), ty - int(6 * u), tx + tw2 + int(12 * u), ty + tsize + int(10 * u)], radius=int(8 * u), fill=highlight + (235,))
        dr.text((tx, ty - int(2 * u)), top_label, font=tfont, fill=(255, 255, 255, 255))

    if logo is not None and design.get("logo_pos", "tr") != "none":
        lh = int((70 if not vertical else 110) * u)
        lg = logo.copy()
        lg.thumbnail((lh * 3, lh))
        m = int(24 * u)
        pos = design.get("logo_pos", "tr")
        if vertical:
            lx = int((w - lg.width) / 2) if pos in ("tr", "tl") else (m if pos == "bl" else w - lg.width - m)
            ly = int(h * 0.08) if pos in ("tr", "tl") else h - lg.height - int(h * 0.06)
        else:
            lx = vx + m if pos in ("tl", "bl") else vx + vw - lg.width - m
            ly = vy + m if pos in ("tl", "tr") else vy + vh - lg.height - m
            if pos == "tl" and badge:
                ly = vy + int(80 * u)
        ov.alpha_composite(lg.convert("RGBA"), (int(lx), int(ly)))
    return ov


def _qr_image(data: str, box: int, dark: tuple[int, int, int] = (17, 19, 24)) -> Optional[Image.Image]:
    try:
        from .qr_svg import encode_qr_matrix

        mat = encode_qr_matrix(data)
    except Exception:
        return None
    n = len(mat)
    q = 2
    total = n + 2 * q
    cell = max(2, box // total)
    img = Image.new("RGB", (total * cell, total * cell), (255, 255, 255))
    dr = ImageDraw.Draw(img)
    for r in range(n):
        for c in range(n):
            if mat[r][c]:
                x0, y0 = (c + q) * cell, (r + q) * cell
                dr.rectangle([x0, y0, x0 + cell - 1, y0 + cell - 1], fill=dark)
    return img


# ---------------------------------------------------------------------------
# Intro / Outro cards (Vorspann / Nachspann)
# ---------------------------------------------------------------------------

def _hand_label(hand: str, lang: str) -> str:
    if not hand:
        return ""
    return i18n_t(f"backend.showcase.hand_{hand}", lang)


def _load_photo(profile: dict[str, Any], fallback: Optional[Image.Image]) -> Optional[Image.Image]:
    p = asset_path(profile.get("photo_asset"))
    if p:
        try:
            return Image.open(p).convert("RGB")
        except Exception:
            pass
    return fallback.convert("RGB") if fallback is not None else None


def _initials_avatar(size: tuple[int, int], name: str, design: dict[str, Any]) -> Image.Image:
    img = Image.new("RGB", size, _rgb(design["secondary"]))
    dr = ImageDraw.Draw(img)
    initials = "".join(p[0] for p in str(name or "?").split()[:2]).upper() or "?"
    f = _font(design.get("font", "sans"), True, int(min(size) * 0.38))
    tw = _text_w(dr, initials, f)
    dr.text(((size[0] - tw) / 2, size[1] * 0.28), initials, font=f, fill=_rgb(design["accent"]))
    return img


def render_intro_card(
    w: int,
    h: int,
    design: dict[str, Any],
    player: dict[str, Any],
    profile: dict[str, Any],
    lang: str,
    fallback_photo: Optional[Image.Image] = None,
) -> Image.Image:
    vertical = h > w
    bg = make_background(w, h, design, fallback_photo)
    img = bg.convert("RGBA")
    dr = ImageDraw.Draw(img)
    style = design.get("font", "sans")
    accent = _rgb(design["accent"])
    highlight = _rgb(design["highlight"])
    text_c = _rgb(design["text"])
    muted = tuple(int(c * 0.72 + (40 if _luma(design["text"]) < 128 else 0)) for c in text_c)
    u = min(w, h) / 720.0
    name = profile.get("display_name") or player.get("name") or ""
    jersey = profile.get("jersey_number") if profile.get("jersey_number") not in (None, -1) else player.get("jersey_number")
    positions = [translate_position(p, lang, abbr=False) for p in (profile.get("positions") or [])]
    photo = _load_photo(profile, fallback_photo)
    layout = design.get("intro_layout", "split")

    facts: list[tuple[str, str]] = []
    if profile.get("birth_year"):
        facts.append((i18n_t("backend.showcase.birth_year", lang), str(profile["birth_year"])))
    if profile.get("height_cm"):
        facts.append((i18n_t("backend.showcase.height", lang), f"{profile['height_cm']} cm"))
    if profile.get("hand"):
        facts.append((i18n_t("backend.showcase.hand", lang), _hand_label(profile["hand"], lang)))
    if profile.get("club"):
        facts.append((i18n_t("backend.showcase.club", lang), profile["club"]))
    if profile.get("league"):
        facts.append((i18n_t("backend.showcase.league", lang), profile["league"]))
    if profile.get("nationality"):
        facts.append((i18n_t("backend.showcase.nationality", lang), profile["nationality"]))

    def draw_text_block(x: int, y: int, max_w: int, center: bool = False) -> int:
        # Jersey + position kicker
        kicker_parts = []
        if jersey not in (None, ""):
            kicker_parts.append(f"#{jersey}")
        if positions:
            kicker_parts.append(" / ".join(positions))
        kicker = "  ·  ".join(kicker_parts)
        if kicker:
            kf = _fit_font(dr, kicker, style, True, int(30 * u), max_w)
            kx = x + (max_w - _text_w(dr, kicker, kf)) // 2 if center else x
            dr.text((kx, y), kicker, font=kf, fill=highlight + (255,))
            y += int(44 * u)
        nf = _fit_font(dr, name.upper() if style == "condensed" else name, style, True, int(74 * u), max_w, 20)
        nm = name.upper() if style == "condensed" else name
        nx = x + (max_w - _text_w(dr, nm, nf)) // 2 if center else x
        dr.text((nx, y), nm, font=nf, fill=text_c + (255,))
        y += int(nf.size * 1.18) if hasattr(nf, "size") else int(86 * u)
        # accent line
        lw = int(max_w * 0.22)
        lx = x + (max_w - lw) // 2 if center else x
        dr.rectangle([lx, y, lx + lw, y + max(3, int(5 * u))], fill=accent + (255,))
        y += int(26 * u)
        # facts grid (2 columns)
        if facts:
            cols = 3 if (not vertical and max_w >= 560) else (2 if (not vertical or w > 600) else 1)
            col_w = max_w // cols
            lf = _font(style, False, int(18 * u))
            vf = _font(style, True, int(26 * u))
            for i, (lab, val) in enumerate(facts[:6]):
                cx = x + (i % cols) * col_w
                cy = y + (i // cols) * int(62 * u)
                if center and cols == 1:
                    cx = x + (max_w - _text_w(dr, val, vf)) // 2
                dr.text((cx, cy), lab.upper(), font=lf, fill=muted + (255,))
                vv = _fit_font(dr, val, style, True, int(26 * u), col_w - int(14 * u), 12)
                dr.text((cx, cy + int(22 * u)), val, font=vv, fill=text_c + (255,))
            y += ((min(len(facts), 6) + cols - 1) // cols) * int(62 * u) + int(10 * u)
        # bio
        if profile.get("bio"):
            bf = _font(style, False, int(22 * u))
            for line in _wrap(dr, profile["bio"], bf, max_w, 3):
                lx2 = x + (max_w - _text_w(dr, line, bf)) // 2 if center else x
                dr.text((lx2, y), line, font=bf, fill=text_c + (230,))
                y += int(30 * u)
            y += int(8 * u)
        # stations as chips
        if profile.get("stations"):
            sf = _font(style, True, int(18 * u))
            cx = x
            chips = profile["stations"][:4]
            if center:
                total = sum(_text_w(dr, s, sf) + int(36 * u) for s in chips)
                cx = x + max(0, (max_w - total) // 2)
            for s in chips:
                sw = _text_w(dr, s, sf) + int(24 * u)
                if cx + sw > x + max_w:
                    cx = x if not center else x
                    y += int(40 * u)
                dr.rounded_rectangle([cx, y, cx + sw, y + int(32 * u)], radius=int(16 * u), outline=accent + (255,), width=max(1, int(2 * u)))
                dr.text((cx + int(12 * u), y + int(4 * u)), s, font=sf, fill=text_c + (255,))
                cx += sw + int(12 * u)
            y += int(44 * u)
        if profile.get("availability"):
            af = _font(style, True, int(20 * u))
            txt = f"{i18n_t('backend.showcase.available', lang)}: {profile['availability']}"
            ax = x + (max_w - _text_w(dr, txt, af)) // 2 if center else x
            dr.text((ax, y), txt, font=af, fill=accent + (255,))
            y += int(32 * u)
        return y

    if layout == "magazine":
        if photo is not None:
            ph = _cover(photo, w, h, (0.5, 0.35))
            img.paste(ph, (0, 0))
        # bottom gradient for readability
        grad = Image.new("L", (1, 256))
        for i in range(256):
            grad.putpixel((0, i), int(255 * min(1.0, max(0.0, (i - 80) / 150.0))))
        mask = grad.resize((w, h))
        shade = Image.new("RGBA", (w, h), _rgb(design["primary"]) + (255,))
        img = Image.composite(shade, img, mask).convert("RGBA")
        dr = ImageDraw.Draw(img)
        y0 = int(h * (0.34 if not vertical else 0.50))
        draw_text_block(int(w * 0.06), y0, int(w * 0.88))
    elif layout == "center":
        size = int(min(w, h) * (0.22 if not vertical else 0.44))
        cx = (w - size) // 2
        cy = int(h * (0.05 if not vertical else 0.10))
        avatar = _cover(photo, size, size, (0.5, 0.3)) if photo is not None else _initials_avatar((size, size), name, design)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
        ring = int(6 * u)
        dr.ellipse([cx - ring, cy - ring, cx + size + ring, cy + size + ring], fill=accent + (255,))
        img.paste(avatar, (cx, cy), mask)
        draw_text_block(int(w * 0.10), cy + size + int(20 * u), int(w * 0.80), center=True)
    else:  # split
        if vertical:
            ph_h = int(h * 0.42)
            ph = _cover(photo, w, ph_h, (0.5, 0.3)) if photo is not None else _initials_avatar((w, ph_h), name, design)
            img.paste(ph, (0, 0))
            dr.rectangle([0, ph_h, w, ph_h + max(4, int(8 * u))], fill=accent + (255,))
            draw_text_block(int(w * 0.07), ph_h + int(40 * u), int(w * 0.86))
        else:
            ph_w = int(w * 0.40)
            ph = _cover(photo, ph_w, h, (0.5, 0.3)) if photo is not None else _initials_avatar((ph_w, h), name, design)
            img.paste(ph, (0, 0))
            dr.rectangle([ph_w, 0, ph_w + max(4, int(8 * u)), h], fill=accent + (255,))
            draw_text_block(ph_w + int(56 * u), int(h * 0.12), w - ph_w - int(100 * u))

    logo_p = asset_path(design.get("logo_asset"))
    if logo_p and design.get("logo_pos", "tr") != "none":
        try:
            lg = Image.open(logo_p).convert("RGBA")
            lh = int(84 * u)
            lg.thumbnail((lh * 3, lh))
            m = int(28 * u)
            lx = w - lg.width - m
            ly = m if layout != "magazine" else m
            img.alpha_composite(lg, (lx, ly))
        except Exception:
            pass
    return img.convert("RGB")


def render_outro_card(
    w: int,
    h: int,
    design: dict[str, Any],
    player: dict[str, Any],
    profile: dict[str, Any],
    stats: dict[str, Any],
    options: dict[str, Any],
    lang: str,
    private_contact: bool,
    fallback_photo: Optional[Image.Image] = None,
) -> Image.Image:
    vertical = h > w
    img = make_background(w, h, design, fallback_photo).convert("RGBA")
    dr = ImageDraw.Draw(img)
    style = design.get("font", "sans")
    accent = _rgb(design["accent"])
    highlight = _rgb(design["highlight"])
    text_c = _rgb(design["text"])
    u = min(w, h) / 720.0
    name = profile.get("display_name") or player.get("name") or ""
    margin = int(w * 0.07)
    y = int(h * (0.08 if not vertical else 0.07))

    nf = _fit_font(dr, name, style, True, int(54 * u), w - 2 * margin)
    nx = (w - _text_w(dr, name, nf)) // 2
    dr.text((nx, y), name, font=nf, fill=text_c + (255,))
    y += int(74 * u)
    dr.rectangle([(w - int(w * 0.12)) // 2, y, (w + int(w * 0.12)) // 2, y + max(3, int(5 * u))], fill=accent + (255,))
    y += int(34 * u)

    # Stats tiles (only real, non-empty values)
    tiles: list[tuple[str, str]] = []
    for key in options.get("stats") or []:
        val = stats.get(key)
        if val in (None, 0) and key != "games":
            continue
        if key == "games" and not val:
            continue
        shown = f"{val} %" if key in ("shot_pct", "save_pct") else str(val)
        tiles.append((i18n_t(f"backend.showcase.stat_{key}", lang), shown))
    if tiles:
        if not vertical:
            tiles = tiles[:6]
        cap = i18n_t("backend.showcase.stats_title", lang, games=stats.get("games", 0))
        cf = _fit_font(dr, cap.upper(), style, True, int(22 * u), w - 2 * margin, 10)
        dr.text(((w - _text_w(dr, cap.upper(), cf)) // 2, y), cap.upper(), font=cf, fill=highlight + (255,))
        y += int(44 * u)
        cols = min(len(tiles), 3 if vertical else 6)
        rows_n = (len(tiles) + cols - 1) // cols
        gap = int(18 * u)
        tile_w = min(int(230 * u), (w - 2 * margin - gap * (cols - 1)) // cols)
        tile_h = int((118 if vertical else 104) * u)
        grid_w = cols * tile_w + (cols - 1) * gap
        grid_x0 = (w - grid_w) // 2
        for i, (lab, val) in enumerate(tiles[:8]):
            r_i, c_i = divmod(i, cols)
            row_count = min(cols, len(tiles[:8]) - r_i * cols)
            row_offset = (cols - row_count) * (tile_w + gap) // 2
            tx = grid_x0 + row_offset + c_i * (tile_w + gap)
            ty = y + r_i * (tile_h + gap)
            dr.rounded_rectangle([tx, ty, tx + tile_w, ty + tile_h], radius=int(14 * u), fill=(0, 0, 0, 90) if _luma(design["primary"]) < 140 else (255, 255, 255, 200), outline=accent + (200,), width=max(1, int(2 * u)))
            vf = _fit_font(dr, val, style, True, int(50 * u), tile_w - int(20 * u))
            dr.text((tx + (tile_w - _text_w(dr, val, vf)) // 2, ty + int(12 * u)), val, font=vf, fill=text_c + (255,))
            lf = _fit_font(dr, lab, style, False, int(19 * u), tile_w - int(16 * u), 10)
            dr.text((tx + (tile_w - _text_w(dr, lab, lf)) // 2, ty + tile_h - int(36 * u)), lab, font=lf, fill=text_c + (215,))
        y += rows_n * (tile_h + gap) + int(16 * u)
        src = i18n_t("backend.showcase.stats_source", lang)
        sf = _font(style, False, int(15 * u))
        dr.text(((w - _text_w(dr, src, sf)) // 2, y), src, font=sf, fill=text_c + (170,))
        y += int(40 * u)

    # Contact block + QR
    show_contact = bool(options.get("show_contact", True))
    lines: list[str] = []
    if show_contact:
        role = profile.get("contact_role") or ""
        cname = profile.get("contact_name") or ""
        if cname:
            lines.append(f"{cname}" + (f" ({i18n_t('backend.showcase.role_' + role, lang)})" if role else ""))
        if private_contact and profile.get("email"):
            lines.append(profile["email"])
        if private_contact and profile.get("phone"):
            lines.append(profile["phone"])
        if profile.get("url"):
            lines.append(re.sub(r"^https?://", "", profile["url"]))
        if profile.get("availability"):
            lines.append(f"{i18n_t('backend.showcase.available', lang)}: {profile['availability']}")
    qr_data = ""
    if show_contact and options.get("show_qr", True):
        if profile.get("url"):
            qr_data = profile["url"]
        elif private_contact and profile.get("email"):
            qr_data = f"mailto:{profile['email']}"
    qr_img = _qr_image(qr_data, int(190 * u)) if qr_data else None

    if lines or qr_img is not None:
        title = i18n_t("backend.showcase.contact_title", lang)
        tf = _font(style, True, int(24 * u))
        block_h = int(44 * u) + len(lines) * int(36 * u)
        if qr_img is not None:
            block_h = max(block_h, qr_img.height + int(20 * u))
        y = min(y, h - block_h - int(50 * u))
        box_x0, box_x1 = margin, w - margin
        dr.rounded_rectangle([box_x0, y - int(14 * u), box_x1, y + block_h + int(14 * u)], radius=int(16 * u), fill=(0, 0, 0, 110) if _luma(design["primary"]) < 140 else (255, 255, 255, 220))
        tx = box_x0 + int(26 * u)
        text_max = (box_x1 - box_x0) - int(52 * u) - (qr_img.width + int(20 * u) if qr_img is not None else 0)
        dr.text((tx, y), title.upper(), font=tf, fill=highlight + (255,))
        ly = y + int(44 * u)
        lf = _font(style, False, int(25 * u))
        for line in lines[:5]:
            fit = _fit_font(dr, line, style, False, int(25 * u), text_max, 11)
            dr.text((tx, ly), line, font=fit, fill=text_c + (255,))
            ly += int(36 * u)
        if qr_img is not None:
            img.paste(qr_img, (box_x1 - qr_img.width - int(20 * u), y + (block_h - qr_img.height) // 2))
        del lf

    logo_p = asset_path(design.get("logo_asset"))
    if logo_p and design.get("logo_pos", "tr") != "none":
        try:
            lg = Image.open(logo_p).convert("RGBA")
            lh = int(72 * u)
            lg.thumbnail((lh * 3, lh))
            img.alpha_composite(lg, (w - lg.width - int(26 * u), h - lg.height - int(22 * u)))
        except Exception:
            pass
    foot = "DAVID · Dynamic Assessment, Video, Insights & Data"
    ff = _font(style, False, int(13 * u))
    dr.text((int(24 * u), h - int(30 * u)), foot, font=ff, fill=text_c + (120,))
    return img.convert("RGB")


# ---------------------------------------------------------------------------
# Frame reading & per-frame compositing (OpenCV + numpy, streamed -> no RAM spikes)
# ---------------------------------------------------------------------------

class _ClipReader:
    """Sequential time-based frame reader (holds only the current frame in memory)."""

    def __init__(self, path: str, start: float):
        if cv2 is None:
            raise RuntimeError("OpenCV")
        self.cap = cv2.VideoCapture(path)
        if not self.cap.isOpened():
            raise RuntimeError("open")
        self.fps = float(self.cap.get(cv2.CAP_PROP_FPS) or 25.0)
        if not (1.0 <= self.fps <= 240.0):
            self.fps = 25.0
        self.cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, start) * 1000.0)
        self.cur: Optional[np.ndarray] = None
        self.cur_t = -1.0
        self.next_frame: Optional[np.ndarray] = None
        self.next_t = -1.0
        self._read_next()
        if self.next_frame is not None:
            self.cur, self.cur_t = self.next_frame, self.next_t
            self._read_next()

    def _read_next(self) -> None:
        ok, fr = self.cap.read()
        if not ok or fr is None:
            self.next_frame, self.next_t = None, 1e12
            return
        self.next_frame = fr
        t_ms = float(self.cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
        self.next_t = t_ms / 1000.0

    def frame_at(self, t: float) -> Optional[np.ndarray]:
        guard = 0
        while self.next_frame is not None and self.next_t <= t + 1e-3 and guard < 2500:
            self.cur, self.cur_t = self.next_frame, self.next_t
            self._read_next()
            guard += 1
        return self.cur

    def close(self) -> None:
        try:
            self.cap.release()
        except Exception:
            pass


def grab_frame(path: str, t: float) -> Optional[np.ndarray]:
    if cv2 is None:
        return None
    cap = cv2.VideoCapture(path)
    try:
        if not cap.isOpened():
            return None
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, t) * 1000.0)
        ok, fr = cap.read()
        return fr if ok else None
    finally:
        cap.release()


def _pil_to_bgr(img: Image.Image) -> np.ndarray:
    arr = np.asarray(img.convert("RGB"))
    return arr[:, :, ::-1].copy()


def _bgr_to_pil(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(arr[:, :, ::-1])


class _Overlay:
    """Pre-multiplied overlay for fast per-frame alpha blending limited to its bounding box."""

    def __init__(self, rgba: Image.Image):
        arr = np.asarray(rgba)
        alpha = arr[:, :, 3]
        ys, xs = np.nonzero(alpha)
        if len(xs) == 0:
            self.box = None
            return
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
        self.box = (x0, y0, x1, y1)
        sub = arr[y0:y1, x0:x1]
        self.a = (sub[:, :, 3:4].astype(np.float32) / 255.0)
        self.rgb = sub[:, :, :3][:, :, ::-1].astype(np.float32) * self.a
        self.inv = 1.0 - self.a

    def apply(self, frame: np.ndarray, opacity: float = 1.0) -> None:
        if self.box is None or opacity <= 0.01:
            return
        x0, y0, x1, y1 = self.box
        region = frame[y0:y1, x0:x1].astype(np.float32)
        if opacity >= 0.99:
            out = region * self.inv + self.rgb
        else:
            a = self.a * opacity
            out = region * (1.0 - a) + self.rgb * opacity
        frame[y0:y1, x0:x1] = np.clip(out, 0, 255).astype(np.uint8)


def _ease(x: float) -> float:
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


def _zoom_crop(src: np.ndarray, zoom: float, cx: float, cy: float, out_w: int, out_h: int) -> np.ndarray:
    """Crop `src` around normalized (cx, cy) with zoom and resize to out size (keeps aspect by cover)."""
    sh, sw = src.shape[:2]
    target_ar = out_w / float(out_h)
    # cover crop base
    if sw / float(sh) > target_ar:
        base_h, base_w = sh, sh * target_ar
    else:
        base_w, base_h = sw, sw / target_ar
    cw, ch = base_w / zoom, base_h / zoom
    x0 = max(0.0, min(sw - cw, cx * sw - cw / 2))
    y0 = max(0.0, min(sh - ch, cy * sh - ch / 2))
    crop = src[int(y0):int(y0 + ch), int(x0):int(x0 + cw)]
    if crop.size == 0:
        crop = src
    interp = cv2.INTER_AREA if crop.shape[1] > out_w else cv2.INTER_LINEAR
    return cv2.resize(crop, (out_w, out_h), interpolation=interp)


def _fit_into(src: np.ndarray, out_w: int, out_h: int) -> tuple[np.ndarray, int, int]:
    sh, sw = src.shape[:2]
    scale = min(out_w / sw, out_h / sh)
    nw, nh = max(2, int(sw * scale)), max(2, int(sh * scale))
    return cv2.resize(src, (nw, nh), interpolation=cv2.INTER_AREA), (out_w - nw) // 2, (out_h - nh) // 2


def _affine_layer(canvas: np.ndarray, layer: np.ndarray, x: int, y: int, scale: float, angle: float, pivot: Optional[tuple[float, float]] = None, alpha: float = 1.0) -> None:
    """Draw `layer` onto canvas at (x,y) transformed by scale/rotation around pivot (canvas coords)."""
    lh, lw = layer.shape[:2]
    H, W = canvas.shape[:2]
    px, py = pivot if pivot else (x + lw / 2.0, y + lh / 2.0)
    M = cv2.getRotationMatrix2D((px - x, py - y), angle, scale)
    M[0, 2] += x
    M[1, 2] += y
    warped = cv2.warpAffine(layer, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    mask = cv2.warpAffine(np.full((lh, lw), 255, np.uint8), M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    m = (mask.astype(np.float32) / 255.0 * alpha)[..., None]
    canvas[:] = np.clip(canvas.astype(np.float32) * (1 - m) + warped.astype(np.float32) * m, 0, 255).astype(np.uint8)


class SceneCompositor:
    """Composes one output frame from a source frame, background, overlay & animation state."""

    def __init__(self, w: int, h: int, design: dict[str, Any], vertical: bool, bg_bgr: np.ndarray, overlay: _Overlay):
        self.w, self.h = w, h
        self.design = design
        self.vertical = vertical
        self.bg = bg_bgr
        self.overlay = overlay
        self.rect = video_rect(w, h, design, vertical)
        self.blur_bg = vertical or design.get("background") == "blur"
        self.rounded_mask: Optional[np.ndarray] = None
        if design.get("frame") == "rounded":
            _x, _y, rw, rh = self.rect
            mk = Image.new("L", (rw, rh), 0)
            ImageDraw.Draw(mk).rounded_rectangle([0, 0, rw - 1, rh - 1], radius=int(22 * min(w, h) / 720.0), fill=255)
            self.rounded_mask = (np.asarray(mk).astype(np.float32) / 255.0)[..., None]

    def video_layer(self, src: np.ndarray, zoom: float, focus: tuple[float, float]) -> np.ndarray:
        _x, _y, rw, rh = self.rect
        return _zoom_crop(src, zoom, focus[0] if zoom > 1.001 else 0.5, focus[1] if zoom > 1.001 else 0.5, rw, rh)

    def base(self, src: Optional[np.ndarray]) -> np.ndarray:
        if src is not None and self.design.get("background") == "blur":
            small = cv2.resize(src, (max(16, self.w // 8), max(16, self.h // 8)), interpolation=cv2.INTER_AREA)
            small = cv2.GaussianBlur(small, (0, 0), 3)
            big = cv2.resize(_zoom_crop(small, 1.0, 0.5, 0.5, max(16, self.w // 8), max(16, self.h // 8)), (self.w, self.h), interpolation=cv2.INTER_LINEAR)
            prim = np.array(_bgr(self.design["primary"]), np.float32)
            return np.clip(big.astype(np.float32) * 0.55 + prim * 0.45, 0, 255).astype(np.uint8)
        return self.bg.copy()

    def compose(
        self,
        src: Optional[np.ndarray],
        zoom: float,
        focus: tuple[float, float],
        anim: str,
        progress: float,
        overlay_opacity: float = 1.0,
    ) -> np.ndarray:
        canvas = self.base(src)
        if src is None:
            return canvas
        x, y, rw, rh = self.rect
        layer = self.video_layer(src, zoom, focus)
        p = _ease(progress)
        if anim in ("", "none") or progress >= 1.0:
            if self.rounded_mask is not None:
                reg = canvas[y:y + rh, x:x + rw].astype(np.float32)
                canvas[y:y + rh, x:x + rw] = np.clip(reg * (1 - self.rounded_mask) + layer.astype(np.float32) * self.rounded_mask, 0, 255).astype(np.uint8)
            else:
                canvas[y:y + rh, x:x + rw] = layer
        elif anim == "fade":
            reg = canvas[y:y + rh, x:x + rw].astype(np.float32)
            canvas[y:y + rh, x:x + rw] = np.clip(reg * (1 - p) + layer.astype(np.float32) * p, 0, 255).astype(np.uint8)
        elif anim == "zoom":
            _affine_layer(canvas, layer, x, y, 0.55 + 0.45 * p, 0.0, alpha=min(1.0, 0.2 + p))
        elif anim == "spin":
            _affine_layer(canvas, layer, x, y, 0.5 + 0.5 * p, -25.0 * (1 - p), alpha=min(1.0, 0.25 + p))
        elif anim == "slide":
            dx = int((1 - p) * self.w)
            _affine_layer(canvas, layer, x + dx, y, 1.0, 0.0)
        elif anim == "fan":
            pivot = (x + rw / 2.0, y + rh * 1.15)
            spread = 16.0 * (1 - p)
            sc = 0.62 + 0.38 * p
            small = cv2.resize(layer, (max(2, rw // 2), max(2, rh // 2)), interpolation=cv2.INTER_AREA)
            small_full = cv2.resize(small, (rw, rh), interpolation=cv2.INTER_LINEAR)
            dim = (small_full.astype(np.float32) * 0.72).astype(np.uint8)
            if spread > 0.5:
                _affine_layer(canvas, dim, x, y, sc, spread, pivot=pivot, alpha=0.95)
                _affine_layer(canvas, dim, x, y, sc, -spread, pivot=pivot, alpha=0.95)
            _affine_layer(canvas, layer, x, y, sc, 0.0, pivot=pivot)
        else:
            canvas[y:y + rh, x:x + rw] = layer
        self.overlay.apply(canvas, overlay_opacity)
        return canvas

    def spotlight(self, frame: np.ndarray, point: tuple[float, float], zoom: float, focus: tuple[float, float], strength: float, label: str = "") -> None:
        """Dim everything except a ring around the player (point is normalized in source coordinates)."""
        if strength <= 0.01:
            return
        x, y, rw, rh = self.rect
        # map source point -> layer coords (same math as _zoom_crop with cover)
        sx, sy = point
        fx = focus[0] if zoom > 1.001 else 0.5
        fy = focus[1] if zoom > 1.001 else 0.5
        # approximate: visible window centered at focus with size 1/zoom
        win = 1.0 / zoom
        lx = (sx - (fx - win / 2)) / win
        ly = (sy - (fy - win / 2)) / win
        lx = max(0.0, min(1.0, lx))
        ly = max(0.0, min(1.0, ly))
        px, py = int(x + lx * rw), int(y + ly * rh)
        r = int(max(rw, rh) * 0.065)
        dim = frame.copy()
        mask = np.zeros(frame.shape[:2], np.uint8)
        cv2.circle(mask, (px, py), r, 255, -1, lineType=cv2.LINE_AA)
        mask = cv2.GaussianBlur(mask, (0, 0), max(2, r // 5))
        m = (mask.astype(np.float32) / 255.0)[..., None]
        darkened = (dim.astype(np.float32) * (1 - 0.55 * strength))
        frame[:] = np.clip(darkened * (1 - m) + frame.astype(np.float32) * m, 0, 255).astype(np.uint8)
        col = _bgr(self.design["highlight"])
        thick = max(3, int(min(self.w, self.h) / 180))
        ring_r = int(r * (1.0 + 1.2 * (1 - min(1.0, strength))))
        cv2.circle(frame, (px, py), ring_r, col, thick, lineType=cv2.LINE_AA)
        cv2.circle(frame, (px, py), ring_r + thick * 2, (255, 255, 255), max(1, thick // 2), lineType=cv2.LINE_AA)
        if label and strength > 0.6:
            fs = min(self.w, self.h) / 900.0
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_DUPLEX, fs, 2)
            tx = max(8, min(self.w - tw - 16, px - tw // 2))
            ty = max(th + 16, py - ring_r - 18)
            cv2.rectangle(frame, (tx - 10, ty - th - 10), (tx + tw + 10, ty + 8), col, -1)
            cv2.putText(frame, label, (tx, ty), cv2.FONT_HERSHEY_DUPLEX, fs, (255, 255, 255), 2, cv2.LINE_AA)


# ---------------------------------------------------------------------------
# Timeline planning
# ---------------------------------------------------------------------------

def _caption_for(clip: dict[str, Any], fx: dict[str, Any], lang: str) -> str:
    if fx.get("caption"):
        return fx["caption"]
    parts = []
    if clip.get("opponent"):
        parts.append(f"{i18n_t('backend.showcase.vs', lang)} {clip['opponent']}")
    if clip.get("match_date"):
        m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(clip["match_date"]))
        if m:
            parts.append(f"{m.group(3)}.{m.group(2)}.{m.group(1)}" if lang == "de" else (f"{m.group(3)}/{m.group(2)}/{m.group(1)}" if lang.startswith("pt") else f"{m.group(1)}-{m.group(2)}-{m.group(3)}"))
    labels = [translate_tag(t, lang) for t in (clip.get("tags") or []) if str(t).lower() not in NEGATIVE_TAGS]
    if labels:
        parts.append(labels[0])
    return "  ·  ".join(parts)


def _auto_spotlight(conn: Any, clip: dict[str, Any], player_id: int) -> Optional[dict[str, float]]:
    """Use Stage-B tracking of this player (if available) to pre-place the spotlight automatically."""
    try:
        rows = conn.execute(
            "SELECT points_json FROM player_tracks WHERE video_id = ? AND player_id = ?",
            (int(clip["video_id"]), player_id),
        ).fetchall()
    except Exception:
        return None
    t0 = float(clip["start_time"]) + 0.3
    best = None
    best_dt = 1.6
    for r in rows:
        for pt in safe_json_loads(r["points_json"], []) or []:
            if not isinstance(pt, dict):
                continue
            try:
                dt = abs(float(pt.get("t")) - t0)
                if dt < best_dt:
                    best_dt = dt
                    best = (float(pt["x"]) + float(pt["w"]) / 2.0, float(pt["y"]) + float(pt["h"]) * 0.35)
            except (TypeError, ValueError, KeyError):
                continue
    if best:
        return {"x": round(max(0.0, min(1.0, best[0])), 4), "y": round(max(0.0, min(1.0, best[1])), 4)}
    return None


def load_render_clips(project: dict[str, Any], lang: str) -> list[dict[str, Any]]:
    enabled = [it for it in project["items"] if it.get("enabled")][:MAX_ITEMS]
    if not enabled:
        return []
    ids = [int(it["clip_id"]) for it in enabled]
    with get_db() as conn:
        ph = ",".join("?" for _ in ids)
        rows = conn.execute(
            f"""
            SELECT c.*, v.file_path, v.opponent, v.match_date, v.title AS video_title, v.has_audio, v.width, v.height
            FROM clips c JOIN videos v ON v.id = c.video_id
            WHERE c.id IN ({ph}) AND c.player_id = ?
            """,
            [*ids, int(project["player_id"])],
        ).fetchall()
        by_id = {int(r["id"]): dict(r) for r in rows}
        out = []
        for it in enabled:
            c = by_id.get(int(it["clip_id"]))
            if not c:
                continue
            c["tags"] = safe_json_loads(c.pop("tags_json", "[]"), []) or []
            fp = str(c.get("file_path") or "")
            if not fp or not Path(fp).is_file():
                c["missing"] = True
            fx = dict(it["fx"])
            if not fx.get("spotlight"):
                fx["auto_spotlight"] = _auto_spotlight(conn, c, int(project["player_id"]))
            c["fx"] = fx
            out.append(c)
    return out


def plan_duration(project: dict[str, Any], clips: list[dict[str, Any]]) -> float:
    d = project["design"]
    o = project["options"]
    total = (d["intro_seconds"] if o["show_intro"] else 0) + (d["outro_seconds"] if o["show_outro"] else 0)
    for c in clips:
        if c.get("missing"):
            continue
        fx = c["fx"]
        s = max(0.0, float(c["start_time"]) + fx.get("trim_start", 0.0))
        e = min(s + MAX_CLIP_SECONDS, float(c["end_time"]) + fx.get("trim_end", 0.0))
        dur = max(0.5, e - s)
        total += dur / fx["speed"]
        spot = fx.get("spotlight") or fx.get("auto_spotlight")
        if spot and fx.get("spotlight_seconds", 0) > 0:
            total += fx["spotlight_seconds"]
        if fx["replay"]:
            total += fx["replay"] * min(3.0, dur) / 0.5
    return round(total, 1)


# ---------------------------------------------------------------------------
# Audio track builder (exactly aligned with the video timeline)
# ---------------------------------------------------------------------------

AUDIO_RATE = 44100


class _AudioBuilder:
    def __init__(self, tmp_dir: Path, enabled: bool, cpu_profile: str):
        self.enabled = enabled
        self.tmp = tmp_dir
        self.path = tmp_dir / "reel_audio.wav"
        self.cpu_profile = cpu_profile
        self.samples = 0
        self.wav: Optional[wave.Wave_write] = None
        if enabled:
            self.wav = wave.open(str(self.path), "wb")
            self.wav.setnchannels(2)
            self.wav.setsampwidth(2)
            self.wav.setframerate(AUDIO_RATE)

    def _write(self, pcm: bytes, target_frames: int) -> None:
        if not self.wav:
            return
        need = target_frames * 4
        if len(pcm) < need:
            pcm = pcm + b"\x00" * (need - len(pcm))
        self.wav.writeframes(pcm[:need])
        self.samples += target_frames

    def silence(self, seconds: float) -> None:
        if self.wav:
            self._write(b"", int(round(seconds * AUDIO_RATE)))

    def source(self, src: str, start: float, src_dur: float, speed: float, out_seconds: float, has_audio: bool) -> None:
        if not self.wav:
            return
        frames = int(round(out_seconds * AUDIO_RATE))
        if not has_audio:
            self._write(b"", frames)
            return
        tempo_filters = []
        sp = speed
        while sp < 0.5 - 1e-6:
            tempo_filters.append("atempo=0.5")
            sp /= 0.5
        if abs(sp - 1.0) > 1e-3:
            tempo_filters.append(f"atempo={sp:.4f}")
        cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, start):.3f}", "-t", f"{max(0.1, src_dur):.3f}",
            "-i", src, "-vn", "-ac", "2", "-ar", str(AUDIO_RATE),
        ]
        if tempo_filters:
            cmd += ["-af", ",".join(tempo_filters)]
        cmd += ["-f", "s16le", "-"]
        try:
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120, **low_priority_popen_kwargs())
            pcm = res.stdout if res.returncode == 0 else b""
        except Exception:
            pcm = b""
        self._write(pcm, frames)

    def close(self) -> Optional[Path]:
        if self.wav:
            self.wav.close()
            self.wav = None
            return self.path if self.samples > 0 else None
        return None


# ---------------------------------------------------------------------------
# The reel renderer
# ---------------------------------------------------------------------------

class ReelCancelled(Exception):
    pass


def _output_size(profile_key: str, quality: int) -> tuple[int, int]:
    if PROFILES[profile_key]["aspect"] == "9:16":
        return (1080, 1920) if quality >= 1080 else (720, 1280)
    return (1920, 1080) if quality >= 1080 else (1280, 720)


def render_reel(
    project: dict[str, Any],
    profile_key: str,
    out_file: Path,
    lang: str,
    cpu_profile: str,
    progress_cb: Callable[[float, str], None],
    cancelled: Callable[[], bool],
) -> dict[str, Any]:
    """Render one reel (one aspect profile) frame-by-frame into FFmpeg. Returns info dict."""
    if cv2 is None:
        raise RuntimeError(i18n_t("backend.showcase.err_opencv", lang))
    design = project["design"]
    options = project["options"]
    w, h = _output_size(profile_key, int(options["quality"]))
    vertical = h > w
    private_contact = PROFILES[profile_key]["private_contact"] or bool(options.get("social_show_contact"))
    clips = load_render_clips(project, lang)
    usable = [c for c in clips if not c.get("missing")]
    skipped = [c for c in clips if c.get("missing")]
    if not usable:
        raise RuntimeError(i18n_t("backend.showcase.err_no_scenes", lang))
    info = load_profile(int(project["player_id"])) or {}
    player = info.get("player") or {"name": project.get("player_name", ""), "jersey_number": ""}
    profile = info.get("profile") or sanitize_profile({})
    stats = compute_player_stats(int(project["player_id"]))
    total_dur = plan_duration(project, usable)
    if total_dur > MAX_REEL_SECONDS:
        raise RuntimeError(i18n_t("backend.showcase.err_too_long", lang, minutes=int(MAX_REEL_SECONDS // 60)))
    total_frames = max(1, int(total_dur * FPS))

    # Fallback photo = spotlight frame of the best clip
    first = usable[0]
    fb_frame = grab_frame(str(first["file_path"]), float(first["start_time"]) + 0.5)
    fb_photo = _bgr_to_pil(fb_frame) if fb_frame is not None else None

    tmp_dir = Path(tempfile.mkdtemp(prefix="david_showcase_"))
    audio = _AudioBuilder(tmp_dir, options["audio"] == "original", cpu_profile)
    video_tmp = tmp_dir / "video.mp4"
    threads = safe_cpu_threads(cpu_profile)
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "veryfast" if cpu_profile != "eco" else "faster", "-crf", "20",
        "-pix_fmt", "yuv420p", "-threads", str(threads), "-movflags", "+faststart", str(video_tmp),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, **low_priority_popen_kwargs())
    frames_done = 0
    logo_img: Optional[Image.Image] = None
    lp = asset_path(design.get("logo_asset"))
    if lp:
        try:
            logo_img = Image.open(lp).convert("RGBA")
        except Exception:
            logo_img = None
    bg_img = make_background(w, h, design, fb_photo)
    bg_bgr = _pil_to_bgr(bg_img)
    name = profile.get("display_name") or player.get("name") or ""
    jersey = profile.get("jersey_number") if profile.get("jersey_number") not in (None, -1) else player.get("jersey_number")
    badge = f"#{jersey} · {name}" if jersey not in (None, "") else name

    def emit(frame: np.ndarray) -> None:
        nonlocal frames_done
        if cancelled():
            raise ReelCancelled()
        try:
            assert proc.stdin is not None
            proc.stdin.write(frame.tobytes())
        except (BrokenPipeError, OSError) as exc:
            err = proc.stderr.read().decode("utf-8", "replace")[-300:] if proc.stderr else ""
            raise RuntimeError(f"FFmpeg: {err or exc}")
        frames_done += 1
        if frames_done % 10 == 0:
            progress_cb(min(99.0, 100.0 * frames_done / total_frames), "")
            if cpu_profile == "eco":
                time.sleep(0.004)

    def emit_card(card: Image.Image, seconds: float) -> None:
        arr = _pil_to_bgr(card)
        n = max(1, int(round(seconds * FPS)))
        fade_n = min(int(0.5 * FPS), n // 3)
        for i in range(n):
            if i < fade_n:
                a = _ease((i + 1) / float(fade_n))
                sc = 1.04 - 0.04 * a
                M = cv2.getRotationMatrix2D((w / 2, h / 2), 0, sc)
                fr = cv2.warpAffine(arr, M, (w, h), borderMode=cv2.BORDER_REPLICATE)
                fr = np.clip(bg_bgr.astype(np.float32) * (1 - a) + fr.astype(np.float32) * a, 0, 255).astype(np.uint8)
            elif i >= n - fade_n:
                a = _ease((n - i) / float(fade_n))
                fr = np.clip(bg_bgr.astype(np.float32) * (1 - a) + arr.astype(np.float32) * a, 0, 255).astype(np.uint8)
            else:
                fr = arr
            emit(fr)
        audio.silence(n / FPS)

    try:
        progress_cb(1.0, i18n_t("backend.showcase.rendering_intro", lang))
        if options["show_intro"]:
            emit_card(render_intro_card(w, h, design, player, profile, lang, fb_photo), design["intro_seconds"])

        default_entry, default_exit = TRANSITION_TO_FX.get(design["transition"], ("fade", "fade"))
        for idx, clip in enumerate(usable, start=1):
            progress_cb(min(99.0, 100.0 * frames_done / total_frames), i18n_t("backend.showcase.rendering_scene", lang, idx=idx, total=len(usable)))
            fx = clip["fx"]
            entry = fx.get("entry") or default_entry
            exit_ = fx.get("exit") or default_exit
            s = max(0.0, float(clip["start_time"]) + fx.get("trim_start", 0.0))
            e = min(s + MAX_CLIP_SECONDS, max(s + 0.5, float(clip["end_time"]) + fx.get("trim_end", 0.0)))
            dur = e - s
            speed = float(fx["speed"])
            out_dur = dur / speed
            spot = fx.get("spotlight") or fx.get("auto_spotlight")
            spot_pt = (float(spot["x"]), float(spot["y"])) if spot else None
            focus = spot_pt or (0.5, 0.5)
            caption = _caption_for(clip, fx, lang)
            overlay = _Overlay(build_overlay(w, h, design, vertical, caption, badge, fx.get("lower_third", True), logo_img))
            comp = SceneCompositor(w, h, design, vertical, bg_bgr, overlay)
            zf = 1.6 if (vertical and design.get("vertical_framing") == "follow" and spot_pt is not None) else 1.0
            reader = _ClipReader(str(clip["file_path"]), s)
            try:
                first_fr = reader.frame_at(s)
                # 1) Spotlight freeze on the first frame
                freeze_s = float(fx.get("spotlight_seconds", 0.8)) if spot_pt else 0.0
                if first_fr is not None and freeze_s > 0:
                    nf = max(1, int(round(freeze_s * FPS)))
                    z0 = (1.35 if fx["camera"] == "zoom_out" else 1.0) * zf
                    for i in range(nf):
                        anim_p = (i + 1) / max(1.0, 0.5 * FPS)
                        fr = comp.compose(first_fr, z0, focus, entry.replace("_in", "") if entry != "none" else "none", anim_p)
                        strength = min(1.0, (i + 1) / max(1.0, nf * 0.35))
                        comp.spotlight(fr, spot_pt, z0, focus, strength, badge if design.get("show_player_badge", True) else "")
                        emit(fr)
                    audio.silence(nf / FPS)
                    entry_done = True
                else:
                    entry_done = False
                # 2) Main clip playback
                n_main = max(1, int(round(out_dur * FPS)))
                anim_len = max(1, int(0.6 * FPS))
                for i in range(n_main):
                    t_out = i / float(FPS)
                    src_t = s + t_out * speed
                    fr_src = reader.frame_at(src_t)
                    prog = i / float(max(1, n_main - 1))
                    if fx["camera"] == "zoom_in":
                        zoom = 1.0 + 0.35 * _ease(prog)
                    elif fx["camera"] == "zoom_out":
                        zoom = 1.35 - 0.35 * _ease(prog)
                    elif fx["camera"] == "zoom_player":
                        zoom = 1.0 + 0.55 * _ease(min(1.0, prog * 3.0))
                    else:
                        zoom = 1.0
                    zoom *= zf
                    anim, ap = "none", 1.0
                    if not entry_done and entry not in ("", "none") and i < anim_len:
                        anim, ap = entry.replace("_in", ""), (i + 1) / float(anim_len)
                    elif exit_ not in ("", "none") and not fx["replay"] and i >= n_main - anim_len:
                        anim, ap = exit_.replace("_out", ""), (n_main - i) / float(anim_len)
                    fr = comp.compose(fr_src, zoom, focus, anim, ap)
                    if spot_pt and freeze_s > 0 and t_out < 0.5:
                        comp.spotlight(fr, spot_pt, zoom, focus, 1.0 - t_out / 0.5)
                    emit(fr)
                audio.source(str(clip["file_path"]), s, dur, speed, n_main / FPS, bool(clip.get("has_audio")))
            finally:
                reader.close()
            # 3) Slow-motion replays of the decisive last seconds
            for rep in range(int(fx["replay"])):
                r_len = min(3.0, dur)
                r_start = e - r_len
                reader = _ClipReader(str(clip["file_path"]), r_start)
                rep_ov = _Overlay(build_overlay(w, h, design, vertical, caption, badge, False, logo_img, i18n_t("backend.showcase.replay", lang)))
                rep_comp = SceneCompositor(w, h, design, vertical, bg_bgr, rep_ov)
                try:
                    n_rep = max(1, int(round(r_len / 0.5 * FPS)))
                    for i in range(n_rep):
                        src_t = r_start + (i / float(FPS)) * 0.5
                        fr_src = reader.frame_at(src_t)
                        zoom = (1.0 + (0.45 if spot_pt else 0.2) * _ease(i / float(max(1, n_rep - 1)))) * zf
                        anim, ap = "none", 1.0
                        last = rep == int(fx["replay"]) - 1
                        if i < int(0.3 * FPS):
                            anim, ap = "fade", (i + 1) / (0.3 * FPS)
                        elif last and exit_ not in ("", "none") and i >= n_rep - int(0.6 * FPS):
                            anim, ap = exit_.replace("_out", ""), (n_rep - i) / (0.6 * FPS)
                        emit(rep_comp.compose(fr_src, zoom, focus, anim, ap))
                    audio.source(str(clip["file_path"]), r_start, r_len, 0.5, n_rep / FPS, bool(clip.get("has_audio")))
                finally:
                    reader.close()

        if options["show_outro"]:
            progress_cb(min(99.0, 100.0 * frames_done / total_frames), i18n_t("backend.showcase.rendering_outro", lang))
            emit_card(render_outro_card(w, h, design, player, profile, stats, options, lang, private_contact, fb_photo), design["outro_seconds"])
    except BaseException:
        try:
            if proc.stdin:
                proc.stdin.close()
        except Exception:
            pass
        try:
            proc.kill()
        except Exception:
            pass
        audio.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise

    try:
        assert proc.stdin is not None
        proc.stdin.close()
    except Exception:
        pass
    rc = proc.wait(timeout=600)
    if rc != 0:
        err = proc.stderr.read().decode("utf-8", "replace")[-400:] if proc.stderr else ""
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise RuntimeError(f"FFmpeg: {err}")
    audio_path = audio.close()
    try:
        if audio_path:
            mux = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(video_tmp), "-i", str(audio_path),
                "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", str(out_file),
            ]
            res = subprocess.run(mux, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=600, **low_priority_popen_kwargs())
            if res.returncode != 0:
                shutil.copy2(str(video_tmp), str(out_file))
        else:
            shutil.copy2(str(video_tmp), str(out_file))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
    return {
        "file": out_file.name,
        "seconds": round(frames_done / float(FPS), 1),
        "scenes": len(usable),
        "skipped": [int(c["id"]) for c in skipped],
        "profile": profile_key,
        "size_bytes": out_file.stat().st_size if out_file.exists() else 0,
    }


def start_showcase_export(project: dict[str, Any], lang: str, cpu_profile: str) -> str:
    lang = normalize_lang(lang)
    cpu = normalize_cpu_profile(cpu_profile)
    label = i18n_t("backend.showcase.job_label", lang)
    job_id = create_job(
        "export",
        0,
        label,
        cpu_profile=cpu,
        video_title=str(project.get("name") or ""),
        initial_status="queued",
        target_key=f"showcase:{int(project['id'])}",
    )

    def _worker() -> None:
        acquired = False
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return
            EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
            ok, _free, msg = ensure_disk_space(EXPORTS_DIR, min_free_mb=400.0)
            if not ok:
                raise RuntimeError(msg)
            profiles = project["options"]["profiles"] or ["scout_16x9"]
            results = []
            base = sanitize_safe_name(f"{project.get('player_name') or ''}_{project.get('name') or 'Showcase'}", default="Showcase", max_len=48, is_filename=True)
            stamp = time.strftime("%Y%m%d_%H%M")
            for p_i, prof in enumerate(profiles):
                suffix = "Scout_16x9" if prof == "scout_16x9" else "Social_9x16"
                out = EXPORTS_DIR / f"{base}_{suffix}_{stamp}.mp4"

                def _pcb(pct: float, msg: str, _i: int = p_i) -> None:
                    overall = (100.0 * _i + pct) / len(profiles)
                    update_job(job_id, progress=min(99.0, overall), message=msg or None)

                res = render_reel(project, prof, out, lang, cpu, _pcb, lambda: is_job_cancelled(job_id))
                results.append(res)
            files = [r["file"] for r in results]
            update_job(
                job_id,
                status="completed",
                progress=100.0,
                message=i18n_t("backend.showcase.done", lang),
                result={
                    "files": files,
                    "download_urls": [f"/api/exports/{f}" for f in files],
                    "download_url": f"/api/exports/{files[0]}" if files else "",
                    "output_dir": str(EXPORTS_DIR),
                    "details": results,
                },
            )
        except ReelCancelled:
            update_job(job_id, status="cancelled", message=i18n_t("backend.export.cancelled", lang))
        except Exception as exc:  # noqa: BLE001 - never crash the server thread
            update_job(job_id, status="failed", message=i18n_t("backend.export.failed", lang, error=str(exc)[:300]), error=str(exc)[:500])
        finally:
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True, name=f"showcase-{job_id}").start()
    return job_id


# ---------------------------------------------------------------------------
# Previews (instant feedback in the studio, no video rendering needed)
# ---------------------------------------------------------------------------

def preview_png(project: dict[str, Any], kind: str, profile_key: str, lang: str, max_w: int = 960) -> bytes:
    import io

    design = project["design"]
    options = project["options"]
    w, h = _output_size(profile_key, 720)
    info = load_profile(int(project["player_id"])) or {}
    player = info.get("player") or {"name": "", "jersey_number": ""}
    profile = info.get("profile") or sanitize_profile({})
    clips = [c for c in load_render_clips(project, lang) if not c.get("missing")]
    fb_photo = None
    src = None
    if clips:
        fr = grab_frame(str(clips[0]["file_path"]), float(clips[0]["start_time"]) + 0.5)
        if fr is not None:
            src = fr
            fb_photo = _bgr_to_pil(fr)
    private_contact = PROFILES[profile_key]["private_contact"] or bool(options.get("social_show_contact"))
    if kind == "outro":
        img = render_outro_card(w, h, design, player, profile, compute_player_stats(int(project["player_id"])), options, lang, private_contact, fb_photo)
    elif kind == "scene" and src is not None and cv2 is not None:
        vertical = h > w
        clip = clips[0]
        fx = clip["fx"]
        name = profile.get("display_name") or player.get("name") or ""
        jersey = profile.get("jersey_number") if profile.get("jersey_number") not in (None, -1) else player.get("jersey_number")
        badge = f"#{jersey} · {name}" if jersey not in (None, "") else name
        logo_img = None
        lp = asset_path(design.get("logo_asset"))
        if lp:
            try:
                logo_img = Image.open(lp).convert("RGBA")
            except Exception:
                logo_img = None
        ov = _Overlay(build_overlay(w, h, design, vertical, _caption_for(clip, fx, lang), badge, fx.get("lower_third", True), logo_img))
        comp = SceneCompositor(w, h, design, vertical, _pil_to_bgr(make_background(w, h, design, fb_photo)), ov)
        spot = fx.get("spotlight") or fx.get("auto_spotlight")
        focus = (float(spot["x"]), float(spot["y"])) if spot else (0.5, 0.5)
        fr = comp.compose(src, 1.0, focus, "none", 1.0)
        if spot:
            comp.spotlight(fr, focus, 1.0, focus, 1.0, badge)
        img = _bgr_to_pil(fr)
    else:
        img = render_intro_card(w, h, design, player, profile, lang, fb_photo)
    img.thumbnail((max_w, max_w))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=84)
    return buf.getvalue()


def template_preview_png(template_key: str, player_id: int, lang: str, profile_key: str = "scout_16x9") -> bytes:
    fake = {
        "id": 0,
        "player_id": player_id,
        "name": "preview",
        "template_key": template_key,
        "design": sanitize_design({}, template_key),
        "items": [],
        "options": sanitize_options({}),
    }
    with get_db() as conn:
        player = _player_row(conn, player_id)
    if template_key == "club_classic" and player and HEX_RE.match(str(player.get("team_color") or "")):
        fake["design"]["secondary"] = str(player["team_color"]).upper()
    clips = list_player_clips(player_id, lang)
    picked = auto_pick(clips, 1)
    fake["items"] = [{"clip_id": cid, "enabled": True, "fx": sanitize_fx({})} for cid in picked]
    return preview_png(fake, "intro", profile_key, lang, max_w=480)


def clip_frame_jpg(clip_id: int, offset: float = 0.3, max_w: int = 960) -> Optional[bytes]:
    """Return a JPEG of the clip's first frame (used for the 1-click spotlight placement)."""
    import io

    with get_db() as conn:
        row = conn.execute(
            "SELECT c.start_time, v.file_path FROM clips c JOIN videos v ON v.id = c.video_id WHERE c.id = ?",
            (clip_id,),
        ).fetchone()
    if not row:
        return None
    fp = str(row["file_path"] or "")
    if not fp or not Path(fp).is_file():
        return None
    ensure_showcase_dirs()
    off = round(_clamp(offset, 0.0, 30.0, 0.3), 1)
    cache = FRAMES_DIR / f"clip_{int(clip_id)}_{int(off * 10)}_{max_w}.jpg"
    if cache.exists():
        return cache.read_bytes()
    fr = grab_frame(fp, float(row["start_time"]) + off)
    if fr is None:
        return None
    img = _bgr_to_pil(fr)
    img.thumbnail((max_w, max_w))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=82)
    data = buf.getvalue()
    try:
        cache.write_bytes(data)
    except OSError:
        pass
    return data


def templates_payload() -> list[dict[str, Any]]:
    return [{"key": t["key"], "design": sanitize_design({}, t["key"])} for t in TEMPLATES]


def meta_payload() -> dict[str, Any]:
    return {
        "entry_fx": list(ENTRY_FX),
        "exit_fx": list(EXIT_FX),
        "camera_fx": list(CAMERA_FX),
        "speeds": list(SPEEDS),
        "frames": list(FRAMES),
        "backgrounds": list(BACKGROUNDS),
        "lower_thirds": list(LOWER_THIRDS),
        "intro_layouts": list(INTRO_LAYOUTS),
        "fonts": list(FONTS),
        "transitions": list(TRANSITIONS),
        "logo_pos": list(LOGO_POS),
        "stat_keys": list(STAT_KEYS),
        "profiles": list(PROFILES.keys()),
        "max_items": MAX_ITEMS,
        "max_reel_seconds": MAX_REEL_SECONDS,
        "positions": list(POS_CODES),
    }
