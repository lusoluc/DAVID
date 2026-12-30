"""Mobile QR video upload & Live-Hallen-Tagger (.davidtags) inbox/sync for DAVID 1.0.

Zero external pip dependencies (Python stdlib + project helpers only).
"""

from __future__ import annotations

import errno
import json
import math
import os
import re
import secrets
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterable, Iterable, Optional

from .db import DATA_DIR, UPLOADS_DIR, get_db, safe_json_dumps, utc_now_iso
from .qr_svg import get_lan_network_info
from .system_check import atomic_write_bytes, ensure_disk_space, sanitize_safe_name

ALLOWED_VIDEO_EXTS = (".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm")
MOBILE_UPLOAD_TTL_S = 1800.0  # 30 minutes
MAX_MOBILE_UPLOAD_SESSIONS = 20

LIVE_TAGS_INBOX_DIR = DATA_DIR / "live_tags_inbox"
MAX_LIVE_TAGS_INBOX_FILES = 50
MAX_LIVE_TAGS_PACKET_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_LIVE_TAGS_EVENTS = 500
_INBOX_ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,80}$")
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
_CTRL_RE = re.compile(r"[\x00-\x1f\x7f]")

_UPLOAD_LOCK = threading.Lock()
_UPLOAD_SESSIONS: dict[str, dict[str, Any]] = {}


class DiskSpaceError(RuntimeError):
    """Raised when pre-flight disk check or ENOSPC fails (maps cleanly to HTTP 507)."""


def _clean_text(value: Any, max_len: int = 200) -> str:
    if value is None:
        return ""
    s = _CTRL_RE.sub(" ", str(value)).strip()
    return s[:max_len]


def _normalize_labels_list(raw: Any) -> list[str]:
    if raw is None or raw == "":
        return []
    if isinstance(raw, str):
        items = [x.strip() for x in raw.split(",")]
    elif isinstance(raw, list):
        items = raw
    else:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        s = _clean_text(item, max_len=48)
        if not s:
            continue
        k = s.lower()
        if k not in seen:
            seen.add(k)
            out.append(s)
    return out[:20]


def _normalize_base_url(host_hint: Optional[str]) -> str:
    hint = str(host_hint or "").strip()
    if hint:
        if hint.startswith("http://") or hint.startswith("https://"):
            return hint.rstrip("/")
        if ":" in hint:
            return f"http://{hint.rstrip('/')}"
        return f"http://{hint.rstrip('/')}:8765"
    return get_lan_network_info()["preferred_url"].rstrip("/")


def _prune_sessions_locked(now: float) -> None:
    expired = [tok for tok, sess in _UPLOAD_SESSIONS.items() if float(sess.get("expires_ts", 0.0)) <= now]
    for tok in expired:
        _UPLOAD_SESSIONS.pop(tok, None)


def _public_session_dict(sess: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": sess["token"],
        "status": sess["status"],
        "upload_url": sess["upload_url"],
        "qr_svg_url": sess["qr_svg_url"],
        "expires_at": sess["expires_at"],
        "progress_bytes": int(sess.get("progress_bytes") or 0),
        "content_length": sess.get("content_length"),
        "filename": str(sess.get("filename") or ""),
        "video_id": sess.get("video_id"),
        "error": str(sess.get("error") or ""),
        "team_id": sess.get("team_id"),
        "labels": list(sess.get("labels") or []),
    }


def _sanitize_video_filename(raw_filename: str) -> tuple[str, str]:
    raw_name = Path(str(raw_filename or "video.mp4").replace("\\", "/")).name or "video.mp4"
    raw_path = Path(raw_name)
    ext = raw_path.suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTS:
        ext = ".mp4"
    stem = sanitize_safe_name(raw_path.stem, default="mobile_video", max_len=60, is_filename=True)
    return (stem, ext)


def _ensure_in_dir(target: Path, base_dir: Path) -> Path:
    resolved_base = base_dir.resolve()
    resolved_target = target.resolve()
    if resolved_base not in resolved_target.parents:
        raise ValueError("Ungültiger Dateipfad (Path-Traversal blockiert).")
    return resolved_target


# ---------------------------------------------------------------------------
# Mobile QR Video Upload Session Registry
# ---------------------------------------------------------------------------


def create_mobile_upload_session(
    team_id: Optional[int] = None,
    labels: Optional[list[str]] = None,
    host_hint: Optional[str] = None,
) -> dict[str, Any]:
    """Create a short-lived LAN QR upload session (max 20 active, 30-min TTL)."""
    now = time.time()
    expires_ts = now + MOBILE_UPLOAD_TTL_S
    expires_iso = datetime.fromtimestamp(expires_ts, tz=timezone.utc).isoformat(timespec="seconds")
    base_url = _normalize_base_url(host_hint)

    eff_team_id: Optional[int] = None
    if team_id not in (None, ""):
        try:
            iv = int(team_id)
            if iv > 0:
                eff_team_id = iv
        except (ValueError, TypeError):
            eff_team_id = None
    eff_labels = _normalize_labels_list(labels)

    with _UPLOAD_LOCK:
        _prune_sessions_locked(now)
        if len(_UPLOAD_SESSIONS) >= MAX_MOBILE_UPLOAD_SESSIONS:
            # Prefer evicting oldest completed/error session before rejecting
            evictable = [
                (float(s.get("created_ts", 0.0)), tok)
                for tok, s in _UPLOAD_SESSIONS.items()
                if s.get("status") in ("completed", "error")
            ]
            if evictable:
                evictable.sort()
                _UPLOAD_SESSIONS.pop(evictable[0][1], None)
            else:
                raise RuntimeError(
                    "Zu viele aktive Handy-Upload-Sitzungen (max. 20). Bitte warte kurz oder schließe alte Sessions."
                )

        token = secrets.token_urlsafe(8)
        while token in _UPLOAD_SESSIONS:
            token = secrets.token_urlsafe(8)

        upload_url = f"{base_url}/mobile-upload/{token}"
        qr_svg_url = f"/api/mobile-upload/{token}/qr.svg"
        sess: dict[str, Any] = {
            "token": token,
            "status": "waiting",
            "upload_url": upload_url,
            "qr_svg_url": qr_svg_url,
            "expires_at": expires_iso,
            "expires_ts": expires_ts,
            "created_ts": now,
            "progress_bytes": 0,
            "content_length": None,
            "filename": "",
            "video_id": None,
            "error": "",
            "team_id": eff_team_id,
            "labels": eff_labels,
        }
        _UPLOAD_SESSIONS[token] = sess
        return _public_session_dict(sess)


def get_mobile_upload_session(token: str) -> Optional[dict[str, Any]]:
    tok = str(token or "").strip()
    if not tok or not _TOKEN_RE.match(tok):
        return None
    now = time.time()
    with _UPLOAD_LOCK:
        _prune_sessions_locked(now)
        sess = _UPLOAD_SESSIONS.get(tok)
        if not sess:
            return None
        return _public_session_dict(sess)


def mark_mobile_upload_complete(token: str, video_id: int) -> Optional[dict[str, Any]]:
    tok = str(token or "").strip()
    with _UPLOAD_LOCK:
        sess = _UPLOAD_SESSIONS.get(tok)
        if not sess:
            return None
        sess["status"] = "completed"
        sess["video_id"] = int(video_id)
        sess["error"] = ""
        return _public_session_dict(sess)


def mark_mobile_upload_error(token: str, error: str) -> Optional[dict[str, Any]]:
    tok = str(token or "").strip()
    with _UPLOAD_LOCK:
        sess = _UPLOAD_SESSIONS.get(tok)
        if not sess:
            return None
        sess["status"] = "error"
        sess["error"] = _clean_text(error, max_len=400)
        return _public_session_dict(sess)


def _prepare_mobile_upload_target(
    token: str,
    raw_filename: str,
    content_length: Optional[int],
    team_id: Optional[int],
) -> tuple[dict[str, Any], Path, Path, str, Optional[int], list[str]]:
    tok = str(token or "").strip()
    if not tok or not _TOKEN_RE.match(tok):
        raise LookupError("Upload-Session nicht gefunden oder ungültig.")

    now = time.time()
    with _UPLOAD_LOCK:
        _prune_sessions_locked(now)
        sess = _UPLOAD_SESSIONS.get(tok)
        if not sess:
            raise LookupError("Upload-Session nicht gefunden oder abgelaufen.")
        if sess.get("status") == "uploading":
            raise ValueError("Für diese Session läuft bereits ein Upload.")

        eff_team_id = sess.get("team_id")
        if team_id not in (None, ""):
            try:
                iv = int(team_id)
                eff_team_id = iv if iv > 0 else None
            except (ValueError, TypeError):
                pass
        eff_labels = list(sess.get("labels") or [])
        sess_snapshot = dict(sess)

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    needed_mb = max(250.0, (float(content_length or 0) / 1048576.0) + 150.0)
    ok, _free_mb, msg = ensure_disk_space(UPLOADS_DIR, min_free_mb=needed_mb)
    if not ok:
        mark_mobile_upload_error(tok, msg)
        raise DiskSpaceError(msg)

    stem, ext = _sanitize_video_filename(raw_filename)
    safe_orig = f"{stem}{ext}"
    ts_ms = int(time.time() * 1000)
    dest_path = _ensure_in_dir(UPLOADS_DIR / f"{ts_ms}_{safe_orig}", UPLOADS_DIR)
    tmp_path = _ensure_in_dir(UPLOADS_DIR / f".upload_{tok}_{ts_ms}.tmp", UPLOADS_DIR)

    with _UPLOAD_LOCK:
        live = _UPLOAD_SESSIONS.get(tok)
        if not live:
            raise LookupError("Upload-Session ist abgelaufen.")
        live["status"] = "uploading"
        live["progress_bytes"] = 0
        live["content_length"] = int(content_length) if content_length and content_length > 0 else None
        live["filename"] = safe_orig
        live["error"] = ""
        if eff_team_id is not None:
            live["team_id"] = eff_team_id

    return (sess_snapshot, dest_path, tmp_path, safe_orig, eff_team_id, eff_labels)


def save_mobile_uploaded_video(
    token: str,
    raw_filename: str,
    stream_chunks: Iterable[bytes],
    content_length: Optional[int] = None,
    team_id: Optional[int] = None,
) -> dict[str, Any]:
    """Stream video chunks atomically into UPLOADS_DIR with disk-space pre-flight."""
    _sess, dest_path, tmp_path, safe_orig, eff_team_id, eff_labels = _prepare_mobile_upload_target(
        token=token,
        raw_filename=raw_filename,
        content_length=content_length,
        team_id=team_id,
    )
    tok = str(token or "").strip()
    total_written = 0
    try:
        with open(tmp_path, "wb") as fh:
            for chunk in stream_chunks:
                if not chunk:
                    continue
                fh.write(chunk)
                total_written += len(chunk)
                with _UPLOAD_LOCK:
                    live = _UPLOAD_SESSIONS.get(tok)
                    if live:
                        live["progress_bytes"] = total_written
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                pass

        if total_written <= 0:
            tmp_path.unlink(missing_ok=True)
            mark_mobile_upload_error(tok, "Leere Videodatei empfangen.")
            raise ValueError("Leere Videodatei empfangen.")

        os.replace(tmp_path, dest_path)
    except OSError as exc:
        tmp_path.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            msg = "Speicherplatz voll – Mobile-Upload abgebrochen. Bitte schaffe unter Einstellungen → Speicher Platz."
            mark_mobile_upload_error(tok, msg)
            raise DiskSpaceError(msg) from exc
        mark_mobile_upload_error(tok, f"Upload fehlgeschlagen: {exc}")
        raise RuntimeError(f"Upload fehlgeschlagen: {exc}") from exc
    except Exception as exc:
        tmp_path.unlink(missing_ok=True)
        if not isinstance(exc, (DiskSpaceError, ValueError, LookupError)):
            mark_mobile_upload_error(tok, f"Upload fehlgeschlagen: {exc}")
        raise

    return {
        "token": tok,
        "file_path": str(dest_path),
        "original_filename": safe_orig,
        "raw_filename": Path(str(raw_filename or safe_orig).replace("\\", "/")).name or safe_orig,
        "size_bytes": total_written,
        "team_id": eff_team_id,
        "labels": eff_labels,
    }


async def save_mobile_uploaded_video_async(
    token: str,
    raw_filename: str,
    stream_chunks: AsyncIterable[bytes],
    content_length: Optional[int] = None,
    team_id: Optional[int] = None,
) -> dict[str, Any]:
    """Async streaming variant of save_mobile_uploaded_video for FastAPI request.stream()."""
    _sess, dest_path, tmp_path, safe_orig, eff_team_id, eff_labels = _prepare_mobile_upload_target(
        token=token,
        raw_filename=raw_filename,
        content_length=content_length,
        team_id=team_id,
    )
    tok = str(token or "").strip()
    total_written = 0
    try:
        with open(tmp_path, "wb") as fh:
            async for chunk in stream_chunks:
                if not chunk:
                    continue
                fh.write(chunk)
                total_written += len(chunk)
                with _UPLOAD_LOCK:
                    live = _UPLOAD_SESSIONS.get(tok)
                    if live:
                        live["progress_bytes"] = total_written
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                pass

        if total_written <= 0:
            tmp_path.unlink(missing_ok=True)
            mark_mobile_upload_error(tok, "Leere Videodatei empfangen.")
            raise ValueError("Leere Videodatei empfangen.")

        os.replace(tmp_path, dest_path)
    except OSError as exc:
        tmp_path.unlink(missing_ok=True)
        if exc.errno == errno.ENOSPC:
            msg = "Speicherplatz voll – Mobile-Upload abgebrochen. Bitte schaffe unter Einstellungen → Speicher Platz."
            mark_mobile_upload_error(tok, msg)
            raise DiskSpaceError(msg) from exc
        mark_mobile_upload_error(tok, f"Upload fehlgeschlagen: {exc}")
        raise RuntimeError(f"Upload fehlgeschlagen: {exc}") from exc
    except Exception as exc:
        tmp_path.unlink(missing_ok=True)
        if not isinstance(exc, (DiskSpaceError, ValueError, LookupError)):
            mark_mobile_upload_error(tok, f"Upload fehlgeschlagen: {exc}")
        raise

    return {
        "token": tok,
        "file_path": str(dest_path),
        "original_filename": safe_orig,
        "raw_filename": Path(str(raw_filename or safe_orig).replace("\\", "/")).name or safe_orig,
        "size_bytes": total_written,
        "team_id": eff_team_id,
        "labels": eff_labels,
    }


# ---------------------------------------------------------------------------
# Live-Hallen-Tagger (.davidtags) Inbox & Video Sync
# ---------------------------------------------------------------------------


def _as_non_neg_float(value: Any, default: float = 0.0, max_val: float = 28800.0) -> float:
    try:
        fv = float(value)
    except (ValueError, TypeError):
        return default
    if not math.isfinite(fv) or fv < 0.0:
        return default
    return min(max_val, fv)


def _as_opt_int(value: Any, min_val: int = 0, max_val: int = 999) -> Optional[int]:
    if value in (None, "") or isinstance(value, bool):
        return None
    try:
        iv = int(value)
    except (ValueError, TypeError):
        return None
    if iv < min_val or iv > max_val:
        return None
    return iv


def validate_live_tags_packet(raw: Any) -> dict[str, Any]:
    """Validate and sanitize a .davidtags packet (max 2 MB, max 500 events)."""
    if not isinstance(raw, dict):
        raise ValueError("Ungültiges .davidtags-Format (JSON-Objekt erwartet).")

    encoded = json.dumps(raw, ensure_ascii=False).encode("utf-8")
    if len(encoded) > MAX_LIVE_TAGS_PACKET_BYTES:
        raise ValueError("Live-Tags-Paket ist zu groß (max. 2 MB erlaubt).")

    raw_events = raw.get("events")
    if not isinstance(raw_events, list):
        raise ValueError("Feld 'events' muss eine Liste sein.")

    kickoff_1_s = round(_as_non_neg_float(raw.get("kickoff_1_s"), default=0.0), 3)
    raw_k2 = raw.get("kickoff_2_s")
    kickoff_2_s: Optional[float] = None
    if raw_k2 not in (None, ""):
        kickoff_2_s = round(_as_non_neg_float(raw_k2, default=0.0), 3)

    team_name = _clean_text(raw.get("team_name"), max_len=80)
    opponent_name = _clean_text(raw.get("opponent_name"), max_len=80)
    match_date = _clean_text(raw.get("match_date"), max_len=32)

    events: list[dict[str, Any]] = []
    for item in raw_events[:MAX_LIVE_TAGS_EVENTS]:
        if not isinstance(item, dict):
            continue
        raw_t = item.get("t")
        if raw_t in (None, ""):
            continue
        try:
            ev_t = float(raw_t)
        except (ValueError, TypeError):
            continue
        if not math.isfinite(ev_t) or ev_t < 0.0:
            continue
        ev_t = round(min(28800.0, ev_t), 3)

        tag = _clean_text(item.get("tag"), max_len=48)
        if not tag:
            continue

        raw_half = item.get("half", 1)
        try:
            half = int(raw_half) if raw_half not in (None, "") else 1
        except (ValueError, TypeError):
            half = 1
        if half not in (1, 2):
            half = 1

        ev: dict[str, Any] = {
            "t": ev_t,
            "half": half,
            "tag": tag,
            "player_number": _as_opt_int(item.get("player_number"), min_val=0, max_val=999),
            "shot_zone": _as_opt_int(item.get("shot_zone"), min_val=1, max_val=12),
            "shot_origin": _clean_text(item.get("shot_origin"), max_len=32),
            "shot_outcome": _clean_text(item.get("shot_outcome"), max_len=32),
            "note": _clean_text(item.get("note"), max_len=300),
        }
        events.append(ev)

    return {
        "schema": "david-live-tags-v1",
        "team_name": team_name,
        "opponent_name": opponent_name,
        "match_date": match_date,
        "kickoff_1_s": kickoff_1_s,
        "kickoff_2_s": kickoff_2_s,
        "event_count": len(events),
        "events": events,
    }


def _resolve_inbox_file(inbox_id: str) -> Path:
    raw_id = str(inbox_id or "").strip()
    if not raw_id or not _INBOX_ID_RE.match(raw_id):
        raise ValueError("Ungültige Inbox-ID.")
    LIVE_TAGS_INBOX_DIR.mkdir(parents=True, exist_ok=True)
    return _ensure_in_dir(LIVE_TAGS_INBOX_DIR / f"{raw_id}.davidtags", LIVE_TAGS_INBOX_DIR)


def _inbox_entry_from_file(path: Path) -> Optional[dict[str, Any]]:
    try:
        st = path.stat()
        if st.st_size > MAX_LIVE_TAGS_PACKET_BYTES + 4096:
            return None
        raw = json.loads(path.read_text(encoding="utf-8", errors="replace"))
        if not isinstance(raw, dict):
            return None
        packet = raw.get("packet") if isinstance(raw.get("packet"), dict) else raw
        created_at = str(
            raw.get("created_at")
            or datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(timespec="seconds")
        )
        events = packet.get("events") if isinstance(packet.get("events"), list) else []
        return {
            "inbox_id": path.stem,
            "filename": path.name,
            "created_at": created_at,
            "size_bytes": int(st.st_size),
            "team_name": _clean_text(packet.get("team_name"), max_len=80),
            "opponent_name": _clean_text(packet.get("opponent_name"), max_len=80),
            "match_date": _clean_text(packet.get("match_date"), max_len=32),
            "kickoff_1_s": _as_non_neg_float(packet.get("kickoff_1_s"), default=0.0),
            "kickoff_2_s": _as_non_neg_float(packet.get("kickoff_2_s"), default=0.0)
            if packet.get("kickoff_2_s") not in (None, "")
            else None,
            "event_count": len(events),
            "packet": packet,
        }
    except (OSError, ValueError, TypeError):
        return None


def save_live_tags_to_inbox(raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and atomically persist a .davidtags packet in DATA_DIR/live_tags_inbox."""
    packet = validate_live_tags_packet(raw)
    LIVE_TAGS_INBOX_DIR.mkdir(parents=True, exist_ok=True)
    existing = [p for p in LIVE_TAGS_INBOX_DIR.glob("*.davidtags") if p.is_file()]
    if len(existing) >= MAX_LIVE_TAGS_INBOX_FILES:
        raise ValueError(
            f"Live-Tags-Posteingang ist voll (max. {MAX_LIVE_TAGS_INBOX_FILES} Dateien). Bitte importiere oder lösche ältere Pakete."
        )

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    inbox_id = f"lt_{stamp}_{secrets.token_hex(3)}"
    dest = _resolve_inbox_file(inbox_id)
    created_at = utc_now_iso()
    wrapped = {
        "inbox_id": inbox_id,
        "created_at": created_at,
        "packet": packet,
    }
    payload_bytes = json.dumps(wrapped, ensure_ascii=False, indent=2).encode("utf-8")
    if len(payload_bytes) > MAX_LIVE_TAGS_PACKET_BYTES:
        raise ValueError("Live-Tags-Paket ist zu groß (max. 2 MB erlaubt).")

    atomic_write_bytes(dest, payload_bytes, min_free_mb=20.0)
    entry = _inbox_entry_from_file(dest)
    if entry is not None:
        return entry
    return {
        "inbox_id": inbox_id,
        "filename": dest.name,
        "created_at": created_at,
        "size_bytes": len(payload_bytes),
        "team_name": packet["team_name"],
        "opponent_name": packet["opponent_name"],
        "match_date": packet["match_date"],
        "kickoff_1_s": packet["kickoff_1_s"],
        "kickoff_2_s": packet["kickoff_2_s"],
        "event_count": packet["event_count"],
        "packet": packet,
    }


def list_live_tags_inbox() -> list[dict[str, Any]]:
    """List pending .davidtags packets in the inbox, newest first."""
    LIVE_TAGS_INBOX_DIR.mkdir(parents=True, exist_ok=True)
    items: list[dict[str, Any]] = []
    for p in LIVE_TAGS_INBOX_DIR.glob("*.davidtags"):
        if not p.is_file() or p.is_symlink():
            continue
        entry = _inbox_entry_from_file(p)
        if entry is not None:
            items.append(entry)
    items.sort(key=lambda x: (x.get("created_at", ""), x.get("inbox_id", "")), reverse=True)
    return items


def get_live_tags_inbox_item(inbox_id: str) -> Optional[dict[str, Any]]:
    path = _resolve_inbox_file(inbox_id)
    if not path.exists() or not path.is_file():
        return None
    return _inbox_entry_from_file(path)


def delete_live_tags_inbox(inbox_id: str) -> bool:
    """Safely delete a .davidtags packet by ID from live_tags_inbox."""
    path = _resolve_inbox_file(inbox_id)
    if not path.exists() or not path.is_file():
        return False
    path.unlink()
    return True


def _build_unambiguous_jersey_map(conn: Any, video_id: int, team_id: Optional[int]) -> dict[int, int]:
    """Return jersey_number -> player_id only where unambiguous (lineup wins over team roster)."""
    result: dict[int, int] = {}

    # 1. Match lineup (highest priority)
    try:
        rows = conn.execute(
            "SELECT player_id, jersey_number FROM video_lineup WHERE video_id = ?",
            (int(video_id),),
        ).fetchall()
        grouped: dict[int, set[int]] = {}
        for r in rows:
            try:
                num = int(r["jersey_number"])
                pid = int(r["player_id"])
            except (ValueError, TypeError):
                continue
            grouped.setdefault(num, set()).add(pid)
        for num, pids in grouped.items():
            if len(pids) == 1:
                result[num] = next(iter(pids))
    except Exception:
        pass

    # 2. Team roster fallback (only fill numbers not already mapped)
    if team_id is not None:
        roster_grouped: dict[int, set[int]] = {}
        try:
            rows = conn.execute(
                "SELECT id AS player_id, jersey_number FROM players WHERE team_id = ?",
                (int(team_id),),
            ).fetchall()
            for r in rows:
                try:
                    num = int(r["jersey_number"])
                    pid = int(r["player_id"])
                except (ValueError, TypeError):
                    continue
                roster_grouped.setdefault(num, set()).add(pid)
        except Exception:
            pass
        try:
            rows = conn.execute(
                "SELECT player_id, jersey_number FROM player_team_memberships WHERE team_id = ?",
                (int(team_id),),
            ).fetchall()
            for r in rows:
                try:
                    num = int(r["jersey_number"])
                    pid = int(r["player_id"])
                except (ValueError, TypeError):
                    continue
                roster_grouped.setdefault(num, set()).add(pid)
        except Exception:
            pass
        for num, pids in roster_grouped.items():
            if num not in result and len(pids) == 1:
                result[num] = next(iter(pids))

    return result


def import_live_tags_into_video(
    video_id: int,
    packet: dict[str, Any],
    video_kickoff_1: float = 0.0,
    video_kickoff_2: Optional[float] = None,
    pre_roll: float = 5.0,
    post_roll: float = 4.0,
) -> dict[str, Any]:
    """Convert validated .davidtags events into clips linked to video_id."""
    validated = validate_live_tags_packet(packet)
    eff_k1 = max(0.0, float(video_kickoff_1 or 0.0))
    eff_k2 = max(0.0, float(video_kickoff_2)) if video_kickoff_2 is not None else None
    eff_pre = max(0.0, min(60.0, float(pre_roll if pre_roll is not None else 5.0)))
    eff_post = max(0.0, min(60.0, float(post_roll if post_roll is not None else 4.0)))

    created: list[dict[str, Any]] = []
    skipped = 0
    now = utc_now_iso()

    with get_db() as conn:
        vrow = conn.execute("SELECT id, team_id, duration FROM videos WHERE id = ?", (int(video_id),)).fetchone()
        if not vrow:
            raise LookupError("Video nicht gefunden.")
        team_id = int(vrow["team_id"]) if vrow["team_id"] is not None else None
        video_dur = max(0.0, float(vrow["duration"] or 0.0))

        jersey_map = _build_unambiguous_jersey_map(conn, int(video_id), team_id)

        for ev in validated["events"]:
            ev_t = float(ev["t"])
            half = int(ev["half"])
            tag = str(ev["tag"])
            p_num = ev.get("player_number")
            player_id = jersey_map.get(int(p_num)) if p_num is not None else None

            if half == 2 and eff_k2 is not None:
                anchor = eff_k2 + ev_t
            else:
                anchor = eff_k1 + ev_t

            start_t = max(0.0, anchor - eff_pre)
            end_t = anchor + eff_post

            if video_dur > 0.0:
                anchor = min(video_dur, max(0.0, anchor))
                start_t = min(video_dur, max(0.0, anchor - eff_pre))
                end_t = min(video_dur, max(start_t, anchor + eff_post))
                if end_t - start_t < 0.5:
                    if video_dur >= 0.5:
                        start_t = max(0.0, end_t - 0.5)
                        end_t = min(video_dur, start_t + 0.5)
                    else:
                        skipped += 1
                        continue
            else:
                if end_t - start_t < 0.5:
                    end_t = start_t + 0.5

            start_t = round(start_t, 3)
            end_t = round(end_t, 3)
            title = f"#{p_num} {tag}" if p_num is not None else tag
            title = _clean_text(title, max_len=120)
            note = str(ev.get("note") or "")
            shot_zone = ev.get("shot_zone")
            shot_origin = str(ev.get("shot_origin") or "")
            shot_outcome = str(ev.get("shot_outcome") or "")

            cur = conn.execute(
                """
                INSERT INTO clips
                    (video_id, start_time, end_time, title, player_id, tags_json, notes,
                     shot_zone, shot_origin, shot_outcome, source, confirmed, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live_tag', 1, ?)
                """,
                (
                    int(video_id),
                    start_t,
                    end_t,
                    title,
                    player_id,
                    safe_json_dumps([tag]),
                    note,
                    shot_zone,
                    shot_origin,
                    shot_outcome,
                    now,
                ),
            )
            clip_id = int(cur.lastrowid)
            created.append(
                {
                    "id": clip_id,
                    "video_id": int(video_id),
                    "source": "live_tag",
                    "tag": tag,
                    "tags": [tag],
                    "title": title,
                    "notes": note,
                    "player_id": player_id,
                    "player_number": p_num,
                    "shot_zone": shot_zone,
                    "shot_origin": shot_origin,
                    "shot_outcome": shot_outcome,
                    "start_time": start_t,
                    "end_time": end_t,
                    "half": half,
                }
            )

    return {
        "imported_count": len(created),
        "skipped_count": skipped,
        "video_id": int(video_id),
        "clips_created": created,
    }
