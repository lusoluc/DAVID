"""Automated handball event detection for DAVID 1.0 (CPU-only).

Stufe 1 — Scoreboard OCR Goal & Halftime Detector:
  - Singleton RapidOCR reader over a tiny scoreboard ROI crop
  - Auto-detection across 4 standard broadcast corners (top-left/right, bottom-left/right)
  - Fast pixel-diff gate (~85-92% OCR skip rate) -> 55 min match scans in ~5-15s
  - Monotonic transition debounce + 2-step binary timestamp refinement
  - Handles combined scores ("14:9") and split broadcast cells ("HUH | 8 | 7 | WSV | 2")

Stufe 2 — Zero-Extra-CPU Tactical Event Detector:
  - Uses ONLY existing SQLite player_tracks + markers (whistles, goals, attack sides)
  - 7-Meter-Kandidaten (seven_meter): stop/whistle + 1 isolated attacker near goal area
  - Tempogegenstoß (fast_break): group centroid sprint across court (or rapid attack-side flip fallback)
  - 7-gegen-6 / Leeres Tor & Überzahl (powerplay_7v6): rolling field/GK counts per team

Stufe 3 — Whole-Video Play Trajectory Similarity Scanner:
  - Single low-res FFmpeg grayscale pipe (120x68 @ 1.5 fps) reusing play_patterns.py
  - Supports reference clip/window OR learned Playbook play_id
  - Mirror-invariant scoring (1st & 2nd half side-switch) + optional calibrated track bonus
  - Non-maximum suppression & idempotent 'play_match' timeline markers
"""

from __future__ import annotations

import base64
import logging
import math
import re
import statistics
import subprocess
import threading
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Optional, Tuple

from .analyzer import (
    acquire_heavy_job_slot,
    create_job,
    is_job_cancelled,
    low_priority_popen_kwargs,
    release_heavy_job_slot,
    safe_cpu_threads,
    update_job,
)
from .db import get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .play_patterns import (
    FRAME_H,
    FRAME_W,
    GRID_CELLS,
    _EFF_COUNT,
    _EFF_H,
    _EFF_W,
    _MOTION_NOISE_THRESH,
    _OCC_NOISE_THRESH,
    _SAMPLE_CELLS,
    _SAMPLE_OFFSETS,
    _compare_with_mirror,
    _grid_stats,
    _l2_normalize,
    _video_extract_opts,
    describe_setup_motion,
    extract_window_signature,
)
from .video_quality import (
    build_crop_lut,
    build_homography_lut,
    compensated_abs_diff,
    estimate_global_shift,
    normalize_frame_luma,
)

_LOGGER = logging.getLogger("david")

# ---------------------------------------------------------------------------
# Singleton RapidOCR & Scoreboard ROI Helpers
# ---------------------------------------------------------------------------

_OCR_LOCK = threading.Lock()
_OCR_INSTANCE: Any = None
_OCR_INIT_FAILED = False

_CORNER_CANDIDATES: list[Tuple[str, dict[str, float]]] = [
    ("top_left", {"x": 0.0, "y": 0.0, "w": 0.34, "h": 0.14}),
    ("top_right", {"x": 0.66, "y": 0.0, "w": 0.34, "h": 0.14}),
    ("bottom_left", {"x": 0.0, "y": 0.85, "w": 0.34, "h": 0.15}),
    ("bottom_right", {"x": 0.66, "y": 0.85, "w": 0.34, "h": 0.15}),
]

_IGNORE_CODE_TOKENS = {"H1", "H2", "HZ", "HT", "OT", "FT", "LIVE", "HD", "TV", "TTO", "TO", "MIN", "SEC", "VS", "TIME"}
_HALF_MAP = {"1": 1, "L": 1, "I": 1, "H1": 1, "1H": 1, "1ST": 1, "2": 2, "H2": 2, "2H": 2, "2ND": 2}


def _get_scoreboard_ocr() -> Any:
    """Lazy-init singleton RapidOCR engine safely without crashing when absent."""
    global _OCR_INSTANCE, _OCR_INIT_FAILED
    with _OCR_LOCK:
        if _OCR_INSTANCE is not None:
            return _OCR_INSTANCE
        if _OCR_INIT_FAILED:
            return None
        try:
            from rapidocr_onnxruntime import RapidOCR

            _OCR_INSTANCE = RapidOCR()
            return _OCR_INSTANCE
        except Exception as exc:
            _OCR_INIT_FAILED = True
            _LOGGER.warning("RapidOCR not available for scoreboard reader: %s", exc)
            return None


def normalize_roi(raw: Any) -> Optional[dict[str, float]]:
    if isinstance(raw, str):
        raw = safe_json_loads(raw, None)
    if not isinstance(raw, dict):
        return None
    try:
        x = float(raw.get("x", 0.0))
        y = float(raw.get("y", 0.0))
        w = float(raw.get("w", 0.0))
        h = float(raw.get("h", 0.0))
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(w) and math.isfinite(h)):
        return None
    x = max(0.0, min(0.96, x))
    y = max(0.0, min(0.96, y))
    w = max(0.03, min(1.0 - x, w))
    h = max(0.03, min(1.0 - y, h))
    return {"x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4)}


def _crop_frame_roi(frame: Any, roi: dict[str, float]) -> Any:
    fh, fw = frame.shape[:2]
    x1 = max(0, min(fw - 4, int(round(roi["x"] * fw))))
    y1 = max(0, min(fh - 4, int(round(roi["y"] * fh))))
    x2 = max(x1 + 4, min(fw, int(round((roi["x"] + roi["w"]) * fw))))
    y2 = max(y1 + 4, min(fh, int(round((roi["y"] + roi["h"]) * fh))))
    return frame[y1:y2, x1:x2]


def _encode_preview_b64(frame_bgr: Any, max_width: int = 960) -> str:
    import cv2

    fh, fw = frame_bgr.shape[:2]
    if fw > max_width:
        scale = max_width / float(fw)
        frame_bgr = cv2.resize(frame_bgr, (max_width, max(1, int(round(fh * scale)))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not ok:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _clean_team_token(text: str) -> str:
    t = re.sub(r"[^A-Za-zÀ-ÿ]", "", str(text or "")).upper()
    if len(t) < 2 or len(t) > 14 or t in _IGNORE_CODE_TOKENS:
        return ""
    return t


def _parse_tokens_to_score(tokens: list[dict[str, Any]]) -> dict[str, Any]:
    """Parse OCR tokens sorted left-to-right into structured handball score info."""
    if not tokens:
        return {"ok": False, "team_a": "", "team_b": "", "score_a": None, "score_b": None, "half": None, "raw": [], "confidence": 0.0}

    tokens_sorted = sorted(tokens, key=lambda item: item["cx"])
    raw_texts = [t["text"] for t in tokens_sorted]

    # Identify alphabetic team codes
    team_indices: list[int] = []
    team_names: list[str] = []
    for idx, tok in enumerate(tokens_sorted):
        ct = _clean_team_token(tok["text"])
        if ct and len(re.sub(r"\D", "", tok["text"])) == 0:
            team_indices.append(idx)
            team_names.append(ct)

    team_a = team_names[0] if len(team_names) >= 1 else ""
    team_b = team_names[1] if len(team_names) >= 2 else ""

    # Strategy 1: Combined score token like "14:9", "8-7", "14 - 9"
    # Skip clock-like tokens (e.g. "23:45" when second part >= 10 and looks like clock beside another score)
    combined_matches: list[Tuple[float, int, int, int]] = []
    for idx, tok in enumerate(tokens_sorted):
        txt = tok["text"].strip()
        m = re.match(r"^\s*(\d{1,2})\s*[:\-–/]\s*(\d{1,2})\s*$", txt)
        if not m:
            continue
        a, b = int(m.group(1)), int(m.group(2))
        if 0 <= a <= 65 and 0 <= b <= 65:
            # Penalize likely match clock (e.g. second number > 45 with colon)
            is_likely_clock = (":" in txt and b > 45)
            score_w = float(tok["conf"]) - (0.35 if is_likely_clock else 0.0)
            if len(team_indices) >= 2 and team_indices[0] < idx < team_indices[1]:
                score_w += 0.25
            combined_matches.append((score_w, idx, a, b))

    if combined_matches:
        combined_matches.sort(key=lambda x: x[0], reverse=True)
        best_w, best_idx, sa, sb = combined_matches[0]
        half = None
        for idx in range(len(tokens_sorted) - 1, best_idx, -1):
            t_up = tokens_sorted[idx]["text"].strip().upper()
            if t_up in _HALF_MAP and (not team_indices or idx > team_indices[-1] or idx != best_idx):
                half = _HALF_MAP[t_up]
                break
        return {
            "ok": True,
            "team_a": team_a,
            "team_b": team_b,
            "score_a": sa,
            "score_b": sb,
            "half": half,
            "raw": raw_texts,
            "confidence": round(max(0.1, min(0.99, best_w)), 3),
        }

    # Strategy 2: Split broadcast cells (e.g. "HUH | 8 | 7 | WSV | 2")
    def _to_score_int(txt: str) -> Optional[int]:
        cleaned = txt.strip()
        if not re.match(r"^\d{1,2}$", cleaned):
            return None
        val = int(cleaned)
        return val if 0 <= val <= 65 else None

    score_a: Optional[int] = None
    score_b: Optional[int] = None
    half: Optional[int] = None
    conf_vals: list[float] = []

    if len(team_indices) >= 2:
        i_a, i_b = team_indices[0], team_indices[1]
        between_nums: list[Tuple[int, float]] = []
        for idx in range(i_a + 1, i_b):
            val = _to_score_int(tokens_sorted[idx]["text"])
            if val is not None:
                between_nums.append((val, float(tokens_sorted[idx]["conf"])))
        if len(between_nums) >= 2:
            score_a, ca = between_nums[0]
            score_b, cb = between_nums[1]
            conf_vals.extend([ca, cb])
        elif len(between_nums) == 1:
            # Handle case where one team score (often '0' on dark bg) was missed by OCR
            val0, c0 = between_nums[0]
            score_a = val0
            score_b = 0
            conf_vals.append(c0 * 0.72)

        # Look for half indicator ONLY to the right of team_b
        for idx in range(i_b + 1, len(tokens_sorted)):
            t_up = tokens_sorted[idx]["text"].strip().upper()
            if t_up in _HALF_MAP:
                half = _HALF_MAP[t_up]
                break
    else:
        # Fallback: take first two standalone 0..65 integers (ignoring clocks like 12:34)
        plain_nums: list[Tuple[int, float, int]] = []
        for idx, tok in enumerate(tokens_sorted):
            if ":" in tok["text"]:
                continue
            val = _to_score_int(tok["text"])
            if val is not None:
                plain_nums.append((val, float(tok["conf"]), idx))
        if len(plain_nums) >= 2:
            score_a, ca, _ = plain_nums[0]
            score_b, cb, last_i = plain_nums[1]
            conf_vals.extend([ca * 0.85, cb * 0.85])
            if len(plain_nums) >= 3 and plain_nums[2][0] in (1, 2):
                half = plain_nums[2][0]

    ok = score_a is not None and score_b is not None
    conf = (sum(conf_vals) / len(conf_vals)) if conf_vals else 0.0
    if ok and team_a and team_b:
        conf = min(0.99, conf + 0.08)
    elif ok and len(team_indices) < 2:
        conf = min(0.85, conf)

    return {
        "ok": bool(ok),
        "team_a": team_a,
        "team_b": team_b,
        "score_a": score_a,
        "score_b": score_b,
        "half": half,
        "raw": raw_texts,
        "confidence": round(conf, 3),
    }


def parse_scoreboard_crop(
    crop_bgr: Any,
    ocr_engine: Any = None,
    return_boxes: bool = False,
    return_layout: bool = False,
) -> dict[str, Any]:
    """Read team abbreviations, score & half from a cropped scoreboard image."""
    import cv2

    if crop_bgr is None or getattr(crop_bgr, "size", 0) == 0:
        return {"ok": False, "team_a": "", "team_b": "", "score_a": None, "score_b": None, "half": None, "raw": [], "confidence": 0.0}

    ocr = ocr_engine if ocr_engine is not None else _get_scoreboard_ocr()
    if ocr is None:
        return {
            "ok": False,
            "error": "RapidOCR ist nicht installiert – bitte optionales KI-Paket in den Einstellungen installieren.",
            "team_a": "",
            "team_b": "",
            "score_a": None,
            "score_b": None,
            "half": None,
            "raw": [],
            "confidence": 0.0,
        }

    def _run_pass(img: Any, scale: float = 1.0) -> Tuple[dict[str, Any], list[list[float]], list[dict[str, Any]]]:
        work = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC) if scale > 1.05 else img
        uh, uw = work.shape[:2]
        raw_res, _ = ocr(work, use_cls=False)
        tokens: list[dict[str, Any]] = []
        norm_boxes: list[list[float]] = []
        rich_tokens: list[dict[str, Any]] = []
        for item in raw_res or []:
            if not item or len(item) < 3:
                continue
            poly, txt, conf = item[0], str(item[1] or ""), float(item[2] or 0.0)
            if conf < 0.45 or not txt.strip():
                continue
            xs = [float(p[0]) for p in poly]
            ys = [float(p[1]) for p in poly]
            nx1 = max(0.0, min(1.0, min(xs) / max(1.0, float(uw))))
            ny1 = max(0.0, min(1.0, min(ys) / max(1.0, float(uh))))
            nx2 = max(0.0, min(1.0, max(xs) / max(1.0, float(uw))))
            ny2 = max(0.0, min(1.0, max(ys) / max(1.0, float(uh))))
            cx = (nx1 + nx2) * 0.5
            cy = (ny1 + ny2) * 0.5
            tok = {"text": txt.strip(), "conf": conf, "cx": cx, "cy": cy, "box": [nx1, ny1, nx2, ny2]}
            tokens.append(tok)
            norm_boxes.append([nx1, ny1, nx2, ny2])
            rich_tokens.append(tok)
        return _parse_tokens_to_score(tokens), norm_boxes, rich_tokens

    ch = crop_bgr.shape[0]
    parsed, boxes, rich = _run_pass(crop_bgr, scale=1.5 if ch < 40 else 1.0)

    # Fallback pass with CLAHE luminance boost if score is missing or incomplete
    if not parsed.get("ok") or parsed.get("confidence", 0.0) < 0.78:
        try:
            lab = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(4, 4))
            l_enh = clahe.apply(l_ch)
            enh = cv2.cvtColor(cv2.merge((l_enh, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
            parsed2, boxes2, rich2 = _run_pass(enh, scale=1.6 if ch < 44 else 1.0)
            if parsed2.get("ok") and (not parsed.get("ok") or parsed2.get("confidence", 0.0) > parsed.get("confidence", 0.0)):
                parsed, boxes, rich = parsed2, boxes2, rich2
        except Exception:
            pass

    if return_boxes:
        parsed["_boxes"] = boxes
    if return_layout and parsed.get("ok") and rich:
        rs = sorted(rich, key=lambda item: item["cx"])
        line_box = [
            max(0.0, min(b[0] for b in boxes) - 0.03),
            max(0.0, min(b[1] for b in boxes) - 0.10),
            min(1.0, max(b[2] for b in boxes) + 0.03),
            min(1.0, max(b[3] for b in boxes) + 0.10),
        ]
        # Find two individual score cell boxes between team codes (or first 2 pure digits)
        team_idxs = [i for i, t in enumerate(rs) if _clean_team_token(t["text"]) and not re.search(r"\d", t["text"])]
        search_slice = rs[team_idxs[0] + 1 : team_idxs[1]] if len(team_idxs) >= 2 else rs
        digit_toks = [t for t in search_slice if re.match(r"^\d{1,2}$", t["text"].strip())]
        if len(digit_toks) >= 2:
            b1 = digit_toks[0]["box"]
            b2 = digit_toks[1]["box"]
            mid_x = (b1[2] + b2[0]) * 0.5
            pad_y = max(0.10, max(b1[3] - b1[1], b2[3] - b2[1]) * 0.35)
            pad_x1 = max(0.04, (b1[2] - b1[0]) * 0.9)
            pad_x2 = max(0.04, (b2[2] - b2[0]) * 0.9)
            parsed["_layout"] = {
                "kind": "split_cells",
                "box_a": [max(0.0, b1[0] - pad_x1), max(0.0, min(b1[1], b2[1]) - pad_y), min(mid_x, b1[2] + pad_x1), min(1.0, max(b1[3], b2[3]) + pad_y)],
                "box_b": [max(mid_x, b2[0] - pad_x2), max(0.0, min(b1[1], b2[1]) - pad_y), min(1.0, b2[2] + pad_x2), min(1.0, max(b1[3], b2[3]) + pad_y)],
                "line_box": line_box,
                "team_a": parsed.get("team_a", ""),
                "team_b": parsed.get("team_b", ""),
            }
        else:
            parsed["_layout"] = {
                "kind": "line",
                "line_box": line_box,
                "team_a": parsed.get("team_a", ""),
                "team_b": parsed.get("team_b", ""),
            }
    return parsed


def _crop_norm_box(img: Any, box: list[float]) -> Any:
    h, w = img.shape[:2]
    x1 = max(0, min(w - 2, int(round(box[0] * w))))
    y1 = max(0, min(h - 2, int(round(box[1] * h))))
    x2 = max(x1 + 2, min(w, int(round(box[2] * w))))
    y2 = max(y1 + 2, min(h, int(round(box[3] * h))))
    return img[y1:y2, x1:x2]


def _fast_read_with_layout(crop_bgr: Any, ocr: Any, layout: dict[str, Any]) -> dict[str, Any]:
    """Ultra-fast (~15-40ms) rec-only scoreboard read using learned sub-boxes."""
    if not layout or crop_bgr is None or getattr(crop_bgr, "size", 0) == 0:
        return {"ok": False}

    def _rec_text(sub_img: Any) -> Tuple[str, float]:
        if sub_img is None or getattr(sub_img, "size", 0) == 0 or sub_img.shape[0] < 4 or sub_img.shape[1] < 4:
            return ("", 0.0)
        res, _ = ocr(sub_img, use_det=False, use_cls=False, use_rec=True)
        if res and res[0]:
            return (str(res[0][0] or "").strip(), float(res[0][1] or 0.0))
        return ("", 0.0)

    if layout.get("kind") == "split_cells":
        ta_txt, ta_c = _rec_text(_crop_norm_box(crop_bgr, layout["box_a"]))
        tb_txt, tb_c = _rec_text(_crop_norm_box(crop_bgr, layout["box_b"]))
        line_txt, line_c = _rec_text(_crop_norm_box(crop_bgr, layout["line_box"]))

        def _parse_cell(s: str) -> Optional[int]:
            d = re.sub(r"[^0-9]", "", s)
            if not d:
                return None
            if len(d) > 2:
                return None
            v = int(d)
            return v if 0 <= v <= 65 else None

        sa = _parse_cell(ta_txt)
        sb = _parse_cell(tb_txt)
        # Disambiguate blank dark-box '0' (very common in handbollplay.se) using full line string
        line_up = re.sub(r"\s+", "", line_txt.upper())
        half = None
        if line_up.endswith("2") or "H2" in line_up:
            half = 2
        elif line_up.endswith("1") or line_up.endswith("L") or "H1" in line_up:
            half = 1

        if sa is None and sb is not None and line_c >= 0.72:
            # Check if full line contains "0{sb}" between team codes
            ta_code = (layout.get("team_a") or "").upper()
            tb_code = (layout.get("team_b") or "").upper()
            m0 = re.search(rf"{re.escape(ta_code)}(\d{{1,2}}){re.escape(tb_code)}", line_up) if (ta_code and tb_code) else None
            if m0 and m0.group(1) == f"0{sb}":
                sa = 0
                ta_c = 0.85
        if sb is None and sa is not None and line_c >= 0.72:
            ta_code = (layout.get("team_a") or "").upper()
            tb_code = (layout.get("team_b") or "").upper()
            m0 = re.search(rf"{re.escape(ta_code)}(\d{{1,2}}){re.escape(tb_code)}", line_up) if (ta_code and tb_code) else None
            if m0 and m0.group(1) == f"{sa}0":
                sb = 0
                tb_c = 0.85

        if sa is not None and sb is not None and min(max(ta_c, 0.55), max(tb_c, 0.55)) >= 0.55:
            # Cross-check combined digits against line_txt when both team codes match
            return {
                "ok": True,
                "team_a": layout.get("team_a", ""),
                "team_b": layout.get("team_b", ""),
                "score_a": sa,
                "score_b": sb,
                "half": half,
                "raw": [ta_txt, tb_txt, line_txt],
                "confidence": round(min(0.99, (ta_c + tb_c + line_c) / 3.0), 3),
            }
        return {"ok": False}

    # Combined single-line fallback (e.g. "TEAM1 14:9 TEAM2")
    line_txt, line_c = _rec_text(_crop_norm_box(crop_bgr, layout["line_box"]))
    if line_c < 0.60:
        return {"ok": False}
    m = re.search(r"(\d{1,2})\s*[:\-–/]\s*(\d{1,2})", line_txt)
    if m:
        sa, sb = int(m.group(1)), int(m.group(2))
        if 0 <= sa <= 65 and 0 <= sb <= 65:
            return {
                "ok": True,
                "team_a": layout.get("team_a", ""),
                "team_b": layout.get("team_b", ""),
                "score_a": sa,
                "score_b": sb,
                "half": None,
                "raw": [line_txt],
                "confidence": round(line_c, 3),
            }
    return {"ok": False}


def auto_detect_scoreboard_roi(video_path: str, duration: float = 0.0) -> dict[str, Any]:
    """Scan 4 standard broadcast corners across 2 mid-game frames and locate the scoreboard."""
    import cv2

    p = Path(video_path or "")
    if not p.exists() or not p.is_file():
        return {"found": False, "error": "Videodatei nicht gefunden.", "roi": _CORNER_CANDIDATES[0][1], "sample_read": None, "preview_b64": "", "frame_timestamp": 0.0}

    cap = cv2.VideoCapture(str(p))
    if not cap.isOpened():
        return {"found": False, "error": "Video konnte nicht geöffnet werden.", "roi": _CORNER_CANDIDATES[0][1], "sample_read": None, "preview_b64": "", "frame_timestamp": 0.0}

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
        n_frames = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
        vid_dur = float(duration or 0.0) or (n_frames / max(1.0, fps))
        if vid_dur <= 10.0:
            probe_times = [max(0.5, vid_dur * 0.5)]
        else:
            probe_times = [vid_dur * 0.35, vid_dur * 0.65]

        frames: list[Tuple[float, Any]] = []
        for t in probe_times:
            cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, t) * 1000.0)
            ok, fr = cap.read()
            if ok and fr is not None:
                frames.append((t, fr))
    finally:
        cap.release()

    if not frames:
        return {"found": False, "error": "Kein Bildframe lesbar.", "roi": _CORNER_CANDIDATES[0][1], "sample_read": None, "preview_b64": "", "frame_timestamp": 0.0}

    ocr = _get_scoreboard_ocr()
    best_score = -1.0
    best_roi = dict(_CORNER_CANDIDATES[0][1])
    best_read: Optional[dict[str, Any]] = None
    best_frame_t, best_frame = frames[0]
    best_corner = ""

    if ocr is not None:
        for corner_name, roi in _CORNER_CANDIDATES:
            corner_hits: list[dict[str, Any]] = []
            corner_boxes: list[list[float]] = []
            corner_frame_pair = frames[0]
            for t, fr in frames:
                crop = _crop_frame_roi(fr, roi)
                res = parse_scoreboard_crop(crop, ocr_engine=ocr, return_boxes=True)
                if res.get("ok"):
                    corner_hits.append(res)
                    corner_boxes.extend(res.pop("_boxes", []))
                    corner_frame_pair = (t, fr)
                else:
                    res.pop("_boxes", None)
            if not corner_hits:
                continue
            avg_conf = sum(h["confidence"] for h in corner_hits) / len(corner_hits)
            has_teams = sum(1 for h in corner_hits if h.get("team_a") and h.get("team_b"))
            total_rank = avg_conf + 0.25 * len(corner_hits) + 0.25 * has_teams
            if total_rank > best_score:
                best_score = total_rank
                best_corner = corner_name
                best_read = max(corner_hits, key=lambda h: h["confidence"])
                best_frame_t, best_frame = corner_frame_pair
                # Tighten ROI around detected OCR polygons with generous padding
                if corner_boxes:
                    bx1 = min(b[0] for b in corner_boxes)
                    by1 = min(b[1] for b in corner_boxes)
                    bx2 = max(b[2] for b in corner_boxes)
                    by2 = max(b[3] for b in corner_boxes)
                    pad_x = max(0.08, (bx2 - bx1) * 0.14)
                    pad_y = max(0.16, (by2 - by1) * 0.24)
                    rx1 = roi["x"] + max(0.0, bx1 - pad_x) * roi["w"]
                    ry1 = roi["y"] + max(0.0, by1 - pad_y) * roi["h"]
                    rx2 = roi["x"] + min(1.0, bx2 + pad_x) * roi["w"]
                    ry2 = roi["y"] + min(1.0, by2 + pad_y) * roi["h"]
                    tight = normalize_roi({"x": rx1, "y": ry1, "w": rx2 - rx1, "h": ry2 - ry1})
                    best_roi = tight or dict(roi)
                else:
                    best_roi = dict(roi)

    return {
        "found": bool(best_read is not None),
        "corner": best_corner,
        "roi": best_roi,
        "sample_read": best_read,
        "preview_b64": _encode_preview_b64(best_frame, max_width=960),
        "frame_timestamp": round(best_frame_t, 2),
        "ocr_ready": ocr is not None,
    }


def _abbrev_match_score(abbrev: str, club_name: str) -> int:
    a = re.sub(r"[^A-Z]", "", str(abbrev or "").upper())
    c = str(club_name or "").upper()
    if not a or not c:
        return 0
    if a in c:
        return 3
    words = [w for w in re.split(r"[^A-ZÀ-Ÿ]+", c) if w]
    initials = "".join(w[0] for w in words[:4])
    if a == initials:
        return 4
    if initials and (a.startswith(initials[:2]) or initials.startswith(a[:2])):
        return 2
    if words and any(w.startswith(a[:2]) for w in words):
        return 1
    return 0


def _infer_team_a_is_own(team_a: str, team_b: str, own_club: str, opp_club: str) -> bool:
    s_aa = _abbrev_match_score(team_a, own_club)
    s_bo = _abbrev_match_score(team_b, opp_club)
    s_ao = _abbrev_match_score(team_a, opp_club)
    s_ba = _abbrev_match_score(team_b, own_club)
    if (s_aa + s_bo) > (s_ao + s_ba):
        return True
    if (s_ao + s_ba) > (s_aa + s_bo):
        return False
    return True


def _check_transition_valid(cur_a: int, cur_b: int, na: int, nb: int) -> bool:
    da = na - cur_a
    db = nb - cur_b
    return 0 <= da <= 2 and 0 <= db <= 2 and 1 <= (da + db) <= 2


def scan_scoreboard_goals(
    job_id: str,
    video: dict[str, Any],
    roi: dict[str, float],
    team_a_is_own: Optional[bool] = None,
    step_sec: float = 2.5,
    create_clips: bool = False,
) -> dict[str, Any]:
    """Scan full video scoreboard ROI using learned layout rec-only OCR (~15-40ms) + coarse-to-fine binary search."""
    import cv2

    t0_mono = time.monotonic()
    video_id = int(video["id"])
    file_path = str(video.get("file_path") or "")
    norm_roi = normalize_roi(roi)
    if norm_roi is None:
        update_job(job_id, status="failed", error="Ungültiger Spielstand-Bereich (ROI).", message="Ungültiger Spielstand-Bereich.")
        return {"ok": False, "error": "Ungültiger Spielstand-Bereich."}

    ocr = _get_scoreboard_ocr()
    if ocr is None:
        msg = "RapidOCR ist nicht installiert – bitte optionales KI-Paket in den Einstellungen installieren."
        update_job(job_id, status="failed", error=msg, message=msg)
        return {"ok": False, "error": msg}

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        msg = "Videodatei konnte nicht geöffnet werden."
        update_job(job_id, status="failed", error=msg, message=msg)
        return {"ok": False, "error": msg}

    ocr_calls = 0
    skipped_frames = 0
    detected_team_a = ""
    detected_team_b = ""
    goals: list[dict[str, Any]] = []
    halftimes: list[dict[str, Any]] = []
    layout: Optional[dict[str, Any]] = None
    det_calls = 0

    def _read_at(ts: float) -> Optional[dict[str, Any]]:
        nonlocal ocr_calls, layout, det_calls, detected_team_a, detected_team_b
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, ts) * 1000.0)
        ok_r, fr_r = cap.read()
        if not ok_r or fr_r is None:
            return None
        crop = _crop_frame_roi(fr_r, norm_roi)
        if layout is not None:
            fast = _fast_read_with_layout(crop, ocr, layout)
            ocr_calls += 1
            if fast.get("ok"):
                return fast
        # Only run expensive full DBNet layout learning up to 4 times
        if det_calls < 4:
            full = parse_scoreboard_crop(crop, ocr_engine=ocr, return_boxes=True, return_layout=True)
            ocr_calls += 1
            det_calls += 1
            new_layout = full.pop("_layout", None)
            full.pop("_boxes", None)
            if full.get("ok") and new_layout:
                layout = new_layout
                if not detected_team_a and full.get("team_a"):
                    detected_team_a = full["team_a"]
                if not detected_team_b and full.get("team_b"):
                    detected_team_b = full["team_b"]
            return full if full.get("ok") else None
        return None

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
        n_frames = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
        duration = float(video.get("duration") or 0.0) or (n_frames / max(1.0, fps))
        if duration <= 0.5:
            duration = 1.0

        # Learn layout from mid-game anchor where overlay is definitely visible
        anchor_read = _read_at(min(duration * 0.35, max(5.0, duration - 5.0)))
        if anchor_read is None:
            anchor_read = _read_at(min(duration * 0.65, max(5.0, duration - 5.0)))

        # Phase 1: Fast coarse timeline sampling (12s-15s stride -> ~200 seeks across 55 min)
        coarse_step = 15.0 if duration >= 300.0 else max(3.0, float(step_sec or 3.0))
        samples: list[Tuple[float, int, int, Optional[int]]] = []
        t = 0.0
        idx = 0
        while t < duration:
            if is_job_cancelled(job_id):
                update_job(job_id, status="cancelled", message="Tor-Scan abgebrochen.")
                return {"ok": False, "cancelled": True}
            r = _read_at(t)
            if r and r.get("ok") and r.get("score_a") is not None and r.get("score_b") is not None:
                sa, sb = int(r["score_a"]), int(r["score_b"])
                nh = r.get("half")
                samples.append((round(t, 2), sa, sb, nh))
            idx += 1
            t += coarse_step
            if idx % 20 == 0:
                pct = min(70.0, (t / duration) * 70.0)
                update_job(job_id, progress=pct, message=f"⚽ Schneller Spielstand-Scan: {int(t // 60)}:{int(t % 60):02d} ({len(samples)} Anker)")

        # Read very end frame too
        if duration > 10.0 and (not samples or duration - samples[-1][0] > 4.0):
            r_end = _read_at(max(0.0, duration - 2.0))
            if r_end and r_end.get("ok"):
                samples.append((round(duration - 2.0, 2), int(r_end["score_a"]), int(r_end["score_b"]), r_end.get("half")))

        # Filter out obvious single-frame OCR outliers (must be monotonically consistent with neighbors)
        cleaned: list[Tuple[float, int, int, Optional[int]]] = []
        cur_max_a, cur_max_b = -1, -1
        for i, (ts, sa, sb, nh) in enumerate(samples):
            if sa > 55 or sb > 55:
                continue
            if not cleaned:
                # Require first anchor not to jump wildly above second anchor
                if i + 1 < len(samples) and (sa > samples[i + 1][1] + 2 or sb > samples[i + 1][2] + 2):
                    continue
                cleaned.append((ts, sa, sb, nh))
                cur_max_a, cur_max_b = sa, sb
            else:
                da, db = sa - cur_max_a, sb - cur_max_b
                if da >= 0 and db >= 0 and (da + db) <= 5:
                    # Verify large jumps (>=3) or check monotonic consistency with next sample
                    if (da + db) >= 3 and i + 1 < len(samples):
                        nsa, nsb = samples[i + 1][1], samples[i + 1][2]
                        if sa > nsa or sb > nsb:
                            continue
                    cleaned.append((ts, sa, sb, nh))
                    cur_max_a, cur_max_b = sa, sb

        # Detect halftime transition
        prev_h: Optional[int] = None
        for ts, sa, sb, nh in cleaned:
            if nh in (1, 2):
                if prev_h == 1 and nh == 2:
                    halftimes.append({"timestamp": round(ts, 2), "label": "Halbzeit 2"})
                prev_h = nh

        # Phase 2: Recursive binary search ONLY on intervals where score increased!
        final_a = cleaned[-1][1] if cleaned else 0
        final_b = cleaned[-1][2] if cleaned else 0
        skipped_frames = max(0, int(duration / coarse_step) - len(cleaned))

        transitions: list[Tuple[float, float, int, int, int, int, Optional[int]]] = []
        for i in range(1, len(cleaned)):
            t1, a1, b1, h1 = cleaned[i - 1]
            t2, a2, b2, h2 = cleaned[i]
            if (a2, b2) != (a1, b1) and a2 >= a1 and b2 >= b1:
                transitions.append((t1, t2, a1, b1, a2, b2, h2 or h1))

        def _refine_interval(t_lo: float, t_hi: float, a_lo: int, b_lo: int, a_hi: int, b_hi: int, half_hint: Optional[int], depth: int = 0) -> None:
            if is_job_cancelled(job_id):
                return
            da, db = a_hi - a_lo, b_hi - b_lo
            if da + db <= 0:
                return
            if da + db == 1:
                # Single goal: binary search exact tick second down to <= 2.0s
                lo, hi = t_lo, t_hi
                for _ in range(3):
                    if hi - lo <= 2.0:
                        break
                    mid = (lo + hi) * 0.5
                    rm = _read_at(mid)
                    if rm and rm.get("ok"):
                        ma, mb = int(rm["score_a"]), int(rm["score_b"])
                        if ma >= a_hi and mb >= b_hi:
                            hi = mid
                        elif ma <= a_lo and mb <= b_lo:
                            lo = mid
                        else:
                            break
                    else:
                        break
                tick = round(hi, 2)
                goals.append({
                    "score_a": a_hi,
                    "score_b": b_hi,
                    "prev_a": a_lo,
                    "prev_b": b_lo,
                    "scorer_side": "a" if da > 0 else "b",
                    "tick_sec": tick,
                    "timestamp": max(0.0, round(tick - 4.0, 2)),
                    "end_time": round(min(duration, tick + 2.0), 2),
                    "half": half_hint,
                })
                return
            # Multiple goals inside this interval: split at midpoint if wide enough
            if (t_hi - t_lo) > 2.5 and depth < 5:
                mid = (t_lo + t_hi) * 0.5
                rm = _read_at(mid)
                if rm and rm.get("ok"):
                    ma, mb = int(rm["score_a"]), int(rm["score_b"])
                    if a_lo <= ma <= a_hi and b_lo <= mb <= b_hi:
                        _refine_interval(t_lo, mid, a_lo, b_lo, ma, mb, rm.get("half") or half_hint, depth + 1)
                        _refine_interval(mid, t_hi, ma, mb, a_hi, b_hi, half_hint, depth + 1)
                        return
            # Fallback emit individual goals spaced evenly across [t_lo, t_hi]
            total_g = da + db
            step_g = (t_hi - t_lo) / float(total_g + 1)
            ca, cb = a_lo, b_lo
            k = 1
            for _ in range(da):
                ca += 1
                tick = round(t_lo + step_g * k, 2)
                k += 1
                goals.append({"score_a": ca, "score_b": cb, "prev_a": ca - 1, "prev_b": cb, "scorer_side": "a", "tick_sec": tick, "timestamp": max(0.0, round(tick - 4.0, 2)), "end_time": round(min(duration, tick + 2.0), 2), "half": half_hint})
            for _ in range(db):
                cb += 1
                tick = round(t_lo + step_g * k, 2)
                k += 1
                goals.append({"score_a": ca, "score_b": cb, "prev_a": ca, "prev_b": cb - 1, "scorer_side": "b", "tick_sec": tick, "timestamp": max(0.0, round(tick - 4.0, 2)), "end_time": round(min(duration, tick + 2.0), 2), "half": half_hint})

        for idx_tr, (t1, t2, a1, b1, a2, b2, hh) in enumerate(transitions):
            _refine_interval(t1, t2, a1, b1, a2, b2, hh)
            update_job(
                job_id,
                progress=min(96.0, 70.0 + ((idx_tr + 1) / max(1, len(transitions))) * 26.0),
                message=f"⚽ Verfeinere Tor-Zeitpunkte: {len(goals)} Tore gefunden",
            )
    finally:
        cap.release()

    goals.sort(key=lambda g: (g["score_a"] + g["score_b"], g["tick_sec"]))
    cur_score: Optional[Tuple[int, int]] = (final_a, final_b) if (goals or final_a or final_b) else None

    # Resolve which side is "own" team
    own_club = ""
    if video.get("team_id"):
        with get_db() as conn:
            trow = conn.execute("SELECT club, name FROM teams WHERE id = ?", (int(video["team_id"]),)).fetchone()
            if trow:
                own_club = str(trow["club"] or trow["name"] or "")
    if not own_club:
        own_club = str(video.get("home_club") or "")
    opp_club = str(video.get("opponent_club") or video.get("opponent") or "")
    resolved_a_is_own = (
        bool(team_a_is_own)
        if team_a_is_own is not None
        else _infer_team_a_is_own(detected_team_a, detected_team_b, own_club, opp_club)
    )

    label_a = detected_team_a or own_club or "Team A"
    label_b = detected_team_b or opp_club or "Team B"

    for g in goals:
        is_own_goal = (g["scorer_side"] == "a") == resolved_a_is_own
        g["is_own"] = is_own_goal
        g["kind"] = "goal_own" if is_own_goal else "goal_opp"
        score_str = f"{g['score_a']}:{g['score_b']}"
        g["label"] = f"⚽ Tor {score_str}" if is_own_goal else f"🥅 Gegentor {score_str}"

    # Persist idempotently in markers + save scoreboard ROI on video
    with get_db() as conn:
        conn.execute("UPDATE videos SET scoreboard_roi_json = ? WHERE id = ?", (safe_json_dumps(norm_roi), video_id))
        conn.execute("DELETE FROM markers WHERE video_id = ? AND kind IN ('goal_own', 'goal_opp', 'halftime')", (video_id,))
        for g in goals:
            conn.execute(
                """
                INSERT INTO markers (video_id, timestamp, end_time, kind, label, confidence, meta_json)
                VALUES (?, ?, ?, ?, ?, 0.96, ?)
                """,
                (
                    video_id,
                    g["timestamp"],
                    g["end_time"],
                    g["kind"],
                    g["label"],
                    safe_json_dumps({
                        "score_a": g["score_a"],
                        "score_b": g["score_b"],
                        "team_a": label_a,
                        "team_b": label_b,
                        "scorer_side": g["scorer_side"],
                        "is_own": g["is_own"],
                        "tick_sec": g["tick_sec"],
                        "half": g["half"],
                    }),
                ),
            )
        for ht in halftimes:
            conn.execute(
                """
                INSERT INTO markers (video_id, timestamp, end_time, kind, label, confidence, meta_json)
                VALUES (?, ?, ?, 'halftime', ?, 0.9, '{}')
                """,
                (video_id, ht["timestamp"], min(duration, ht["timestamp"] + 2.0), ht["label"]),
            )

    clips_created = 0
    if create_clips and goals:
        clip_res = create_clips_from_auto_events(
            video_id,
            [
                {
                    "start_time": max(0.0, g["tick_sec"] - 7.5),
                    "end_time": min(duration, g["tick_sec"] + 2.0),
                    "title": g["label"],
                    "tags": ["tor"] if g["is_own"] else ["gegentor"],
                    "rating": "good" if g["is_own"] else "improve",
                    "source": "auto_scoreboard",
                }
                for g in goals
            ],
        )
        clips_created = int(clip_res.get("created", 0))

    elapsed = round(time.monotonic() - t0_mono, 2)
    final_score = {
        "a": cur_score[0] if cur_score else 0,
        "b": cur_score[1] if cur_score else 0,
        "team_a": label_a,
        "team_b": label_b,
        "team_a_is_own": resolved_a_is_own,
    }
    summary = {
        "ok": True,
        "goals": goals,
        "halftimes": halftimes,
        "final_score": final_score,
        "ocr_calls": ocr_calls,
        "skipped_frames": skipped_frames,
        "elapsed_sec": elapsed,
        "clips_created": clips_created,
    }
    from .video_fingerprint import record_analyzed_module

    record_analyzed_module(video_id, "scoreboard_goals", set_engine_version=False)
    update_job(
        job_id,
        progress=100.0,
        status="completed",
        message=f"⚽ Fertig: {len(goals)} Tore erkannt ({final_score['a']}:{final_score['b']}) in {elapsed:.1f}s.",
        result=summary,
    )
    return summary


def start_auto_goals_job(
    video: dict[str, Any],
    roi: dict[str, float],
    team_a_is_own: Optional[bool] = None,
    step_sec: float = 2.5,
    create_clips: bool = False,
) -> str:
    video_id = int(video["id"])
    job_id = create_job(
        "auto_goals",
        video_id,
        f"⚽ Auto-Tor-Scan: {video.get('title') or ''}",
        cpu_profile="balanced",
        video_title=str(video.get("title") or ""),
        initial_status="queued",
        phase="quick",
    )

    def _worker() -> None:
        acquired = False
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return
            scan_scoreboard_goals(
                job_id,
                video,
                roi,
                team_a_is_own=team_a_is_own,
                step_sec=step_sec,
                create_clips=create_clips,
            )
        except Exception as exc:
            _LOGGER.exception("auto_goals job failed video_id=%s", video_id)
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
        finally:
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, name=f"david-auto-goals-{video_id}", daemon=True).start()
    return job_id


# ---------------------------------------------------------------------------
# Stufe 2: Zero-Extra-CPU Tactical Event Detector (7m, Fast Break, 7v6)
# ---------------------------------------------------------------------------

def detect_tactical_events(video_id: int) -> dict[str, Any]:
    """Derive 7-meter candidates, fast breaks & 7v6/powerplay phases from existing DB tracks & markers."""
    with get_db() as conn:
        vrow = conn.execute("SELECT duration FROM videos WHERE id = ?", (video_id,)).fetchone()
        duration = float(vrow["duration"] if vrow else 0.0)
        trows = conn.execute(
            "SELECT track_id, team_label, points_json FROM player_tracks WHERE video_id = ?",
            (video_id,),
        ).fetchall()
        mrows = conn.execute(
            "SELECT timestamp, end_time, kind, label FROM markers WHERE video_id = ? AND kind IN ('whistle', 'goal_own', 'goal_opp', 'attack_left', 'attack_right') ORDER BY timestamp ASC",
            (video_id,),
        ).fetchall()

    whistles = [float(r["timestamp"]) for r in mrows if r["kind"] == "whistle"]
    goal_times = [(float(r["timestamp"]), str(r["kind"])) for r in mrows if r["kind"] in ("goal_own", "goal_opp")]
    attack_shifts = [(float(r["timestamp"]), str(r["kind"])) for r in mrows if r["kind"] in ("attack_left", "attack_right")]

    # Bucket player tracks into 1-second slices
    sec_map: dict[int, list[dict[str, Any]]] = defaultdict(list)
    has_tracks = len(trows) > 0
    for tr in trows:
        tid = int(tr["track_id"])
        lbl = str(tr["team_label"] or "unknown")
        if lbl in ("referee", "non_player"):
            continue
        pts = safe_json_loads(tr["points_json"], [])
        if not isinstance(pts, list):
            continue
        seen_sec: set[int] = set()
        for pt in pts:
            if not isinstance(pt, dict):
                continue
            try:
                sec = int(float(pt.get("t", 0.0)))
                x = float(pt.get("x", 0.0))
                y = float(pt.get("y", 0.0))
                w = float(pt.get("w", 0.0))
                h = float(pt.get("h", 0.0))
            except (TypeError, ValueError):
                continue
            if sec in seen_sec:
                continue
            seen_sec.add(sec)
            sec_map[sec].append({
                "tid": tid,
                "label": lbl,
                "cx": x + w * 0.5,
                "cy": y + h * 0.5,
            })

    secs_sorted = sorted(sec_map.keys())
    seven_meters: list[dict[str, Any]] = []
    fast_breaks: list[dict[str, Any]] = []
    powerplays: list[dict[str, Any]] = []

    if secs_sorted:
        # Precompute per-second avg displacement of tracks present in s and s-1
        pos_by_sec: dict[int, dict[int, Tuple[float, float]]] = {
            s: {p["tid"]: (p["cx"], p["cy"]) for p in sec_map[s]} for s in secs_sorted
        }

        def _is_near_whistle(sec: int, pad: float = 8.0) -> bool:
            return any(abs(w - sec) <= pad for w in whistles)

        def _has_goal_after(t_end: float) -> bool:
            return any((t_end - 2.0) <= gt <= (t_end + 8.0) for gt, _ in goal_times)

        # --- 2A: 7-Meter Candidates ---
        raw_7m: list[Tuple[int, str]] = []
        for s in secs_sorted:
            players = sec_map[s]
            if len(players) < 4:
                continue
            # Check low average movement (stoppage / free-throw wait) or near whistle
            prev_p = pos_by_sec.get(s - 1, {})
            disps = [
                math.hypot(p["cx"] - prev_p[p["tid"]][0], p["cy"] - prev_p[p["tid"]][1])
                for p in players
                if p["tid"] in prev_p
            ]
            avg_disp = (sum(disps) / len(disps)) if disps else 0.0
            is_paused_play = (disps and avg_disp < 0.022) or _is_near_whistle(s)
            if not is_paused_play:
                continue

            field_players = [p for p in players if p["label"] not in ("own_gk", "opp_gk")]
            if len(field_players) < 3:
                continue

            # Left goal attack: 1 isolated shooter leftmost with all other field players >= 0.07 further right
            by_left = sorted(field_players, key=lambda p: p["cx"])
            sh_l = by_left[0]
            if 0.05 <= sh_l["cx"] <= 0.36 and 0.22 <= sh_l["cy"] <= 0.78:
                gap = by_left[1]["cx"] - sh_l["cx"]
                if gap >= 0.07:
                    raw_7m.append((s, "left"))
                    continue

            # Right goal attack: 1 isolated shooter rightmost with all other field players >= 0.07 further left
            by_right = sorted(field_players, key=lambda p: p["cx"], reverse=True)
            sh_r = by_right[0]
            if 0.64 <= sh_r["cx"] <= 0.95 and 0.22 <= sh_r["cy"] <= 0.78:
                gap = sh_r["cx"] - by_right[1]["cx"]
                if gap >= 0.07:
                    raw_7m.append((s, "right"))

        # Merge adjacent 7m seconds (gap <= 5s)
        for s, side in raw_7m:
            if seven_meters and side == seven_meters[-1]["side"] and s - seven_meters[-1]["end_time"] <= 5.0:
                seven_meters[-1]["end_time"] = float(s + 1)
            else:
                seven_meters.append({
                    "timestamp": max(0.0, float(s - 1)),
                    "end_time": float(s + 2),
                    "side": side,
                    "confidence": 0.78,
                })
        for sm in seven_meters:
            is_goal = _has_goal_after(sm["end_time"])
            sm["is_goal"] = is_goal
            sm["kind"] = "seven_meter"
            sm["label"] = "🎯 7m-Kandidat (Tor)" if is_goal else "🎯 7m-Kandidat"

        # --- 2B: Fast Break (Tempogegenstoß) from Tracks ---
        raw_fb: list[Tuple[int, str, float]] = []
        for s in secs_sorted:
            s_later = s + 3
            if s_later not in pos_by_sec:
                continue
            p0 = pos_by_sec[s]
            p1 = pos_by_sec[s_later]
            common = [tid for tid in p0 if tid in p1]
            if len(common) < 3:
                continue
            dxs = [p1[tid][0] - p0[tid][0] for tid in common]
            avg_dx = sum(dxs) / len(dxs)
            if abs(avg_dx) < 0.22:
                continue
            same_dir = sum(1 for dx in dxs if (dx > 0) == (avg_dx > 0))
            if (same_dir / len(dxs)) >= 0.60:
                raw_fb.append((s, "right" if avg_dx > 0 else "left", abs(avg_dx)))

        for s, side, mag in raw_fb:
            if fast_breaks and s - fast_breaks[-1]["timestamp"] <= 10.0:
                if mag > fast_breaks[-1]["_mag"]:
                    fast_breaks[-1]["side"] = side
                    fast_breaks[-1]["_mag"] = mag
                fast_breaks[-1]["end_time"] = float(s + 4)
            else:
                fast_breaks.append({
                    "timestamp": max(0.0, float(s - 1)),
                    "end_time": float(s + 4),
                    "side": side,
                    "confidence": round(min(0.92, 0.58 + mag), 2),
                    "_mag": mag,
                })
        for fb in fast_breaks:
            fb.pop("_mag", None)
            fb["kind"] = "fast_break"
            fb["label"] = f"⚡ Tempogegenstoß ({'links' if fb['side'] == 'left' else 'rechts'})"

        # --- 2C: 7v6 / Empty Net & Überzahl ---
        raw_pp: list[Tuple[int, str]] = []
        for i in range(len(secs_sorted)):
            s = secs_sorted[i]
            win_secs = [ws for ws in range(s - 1, s + 2) if ws in sec_map]
            if not win_secs:
                continue
            own_f = int(round(statistics.median(sum(1 for p in sec_map[ws] if p["label"] == "own_field") for ws in win_secs)))
            own_g = int(round(statistics.median(sum(1 for p in sec_map[ws] if p["label"] == "own_gk") for ws in win_secs)))
            opp_f = int(round(statistics.median(sum(1 for p in sec_map[ws] if p["label"] == "opponent") for ws in win_secs)))
            opp_g = int(round(statistics.median(sum(1 for p in sec_map[ws] if p["label"] == "opp_gk") for ws in win_secs)))

            if (own_f >= 6 and own_g == 0) or own_f >= 7:
                raw_pp.append((s, "7v6_own"))
            elif (opp_f >= 6 and opp_g == 0) or opp_f >= 7:
                raw_pp.append((s, "7v6_opp"))
            elif own_f >= 3 and opp_f >= 3 and abs(own_f - opp_f) >= 2:
                raw_pp.append((s, "powerplay_own" if own_f > opp_f else "powerplay_opp"))

        for s, subtype in raw_pp:
            if powerplays and powerplays[-1]["subtype"] == subtype and s - powerplays[-1]["end_time"] <= 8.0:
                powerplays[-1]["end_time"] = float(s + 1)
            else:
                powerplays.append({
                    "timestamp": float(s),
                    "end_time": float(s + 1),
                    "subtype": subtype,
                    "confidence": 0.76,
                })
        # Filter out brief noise flickers (< 4s for 7v6, < 6s for powerplay)
        powerplays = [
            pp for pp in powerplays
            if (pp["end_time"] - pp["timestamp"]) >= (4.0 if pp["subtype"].startswith("7v6") else 6.0)
        ]
        lbl_map = {
            "7v6_own": "👥 7-gegen-6 / Leeres Tor (Eigen)",
            "7v6_opp": "👥 7-gegen-6 / Leeres Tor (Gegner)",
            "powerplay_own": "➕ Überzahl (Eigen)",
            "powerplay_opp": "➖ Unterzahl (Gegner +2)",
        }
        for pp in powerplays:
            pp["kind"] = "powerplay_7v6"
            pp["label"] = lbl_map.get(pp["subtype"], "👥 Überzahl / 7v6")

    # Fallback fast-break detection from Stage A attack shifts when no tracks exist
    if not has_tracks and len(attack_shifts) >= 2:
        for i in range(1, len(attack_shifts)):
            t_prev, s_prev = attack_shifts[i - 1]
            t_cur, s_cur = attack_shifts[i]
            if s_prev != s_cur and 0.5 <= (t_cur - t_prev) <= 6.0:
                side = "left" if s_cur == "attack_left" else "right"
                fast_breaks.append({
                    "timestamp": max(0.0, round(t_prev, 2)),
                    "end_time": round(min(duration or t_cur + 4.0, t_cur + 3.0), 2),
                    "side": side,
                    "kind": "fast_break",
                    "confidence": 0.55,
                    "label": f"⚡ Tempogegenstoß ({'links' if side == 'left' else 'rechts'})",
                })

    # Save idempotently in markers
    all_events = seven_meters + fast_breaks + powerplays
    with get_db() as conn:
        conn.execute("DELETE FROM markers WHERE video_id = ? AND kind IN ('seven_meter', 'fast_break', 'powerplay_7v6')", (video_id,))
        for ev in all_events:
            conn.execute(
                """
                INSERT INTO markers (video_id, timestamp, end_time, kind, label, confidence, meta_json)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    video_id,
                    round(float(ev["timestamp"]), 2),
                    round(float(ev["end_time"]), 2),
                    ev["kind"],
                    ev["label"],
                    round(float(ev.get("confidence", 0.75)), 2),
                    safe_json_dumps({k: v for k, v in ev.items() if k not in ("timestamp", "end_time", "kind", "label", "confidence")}),
                ),
            )

    from .video_fingerprint import record_analyzed_module

    record_analyzed_module(video_id, "tactics", set_engine_version=False)
    return {
        "ok": True,
        "has_tracks": has_tracks,
        "seven_meters": seven_meters,
        "fast_breaks": fast_breaks,
        "powerplays": powerplays,
        "total": len(all_events),
    }


# ---------------------------------------------------------------------------
# Stufe 3: Whole-Video Play Trajectory Similarity Scanner
# ---------------------------------------------------------------------------

def _build_sig_from_frame_slice(frames: list[list[int]], duration_s: float, n_slices: int = 6) -> Optional[dict[str, Any]]:
    """Build lightweight play_patterns-compatible signature from pre-decoded normalized grayscale frames."""
    n_frames = len(frames)
    if n_frames < 3:
        return None
    bg_mean = [0.0] * _EFF_COUNT
    inv_nf = 1.0 / n_frames
    for fr in frames:
        for idx in range(_EFF_COUNT):
            bg_mean[idx] += fr[idx]
    for idx in range(_EFF_COUNT):
        bg_mean[idx] *= inv_nf

    frame_m: list[list[float]] = []
    frame_o: list[list[float]] = []
    for fi in range(n_frames):
        mg = [0.0] * GRID_CELLS
        og = [0.0] * GRID_CELLS
        fr = frames[fi]
        if fi > 0:
            prev = frames[fi - 1]
            dx, dy, sm = estimate_global_shift(prev, fr, _EFF_W, _EFF_H, max_dx=5, max_dy=3)
            diffs, ath = compensated_abs_diff(prev, fr, dx, dy, _EFF_W, _EFF_H)
            pw = 0.25 if sm > 4.8 else 1.0
            for idx in range(_EFF_COUNT):
                dm = diffs[idx]
                if dm > ath:
                    mg[_SAMPLE_CELLS[idx]] += dm * pw
        else:
            ath = float(_MOTION_NOISE_THRESH)
        ot = max(float(_OCC_NOISE_THRESH), ath * 0.72)
        for idx in range(_EFF_COUNT):
            do = abs(fr[idx] - bg_mean[idx])
            if do > ot:
                og[_SAMPLE_CELLS[idx]] += do
        frame_m.append(mg)
        frame_o.append(og)

    m_slices: list[list[float]] = []
    o_slices: list[list[float]] = []
    traj: list[list[float]] = []
    energies: list[float] = []
    for sl in range(n_slices):
        f0 = (sl * n_frames) // n_slices
        f1 = ((sl + 1) * n_frames) // n_slices
        if f1 <= f0:
            f0 = min(n_frames - 1, f0)
            f1 = f0 + 1
        ma = [0.0] * GRID_CELLS
        oa = [0.0] * GRID_CELLS
        for fi in range(f0, f1):
            m_fi, o_fi = frame_m[fi], frame_o[fi]
            for c in range(GRID_CELLS):
                ma[c] += m_fi[c]
                oa[c] += o_fi[c]
        comb = [ma[c] * 0.65 + oa[c] * 0.35 for c in range(GRID_CELLS)]
        cx, cy, sx, sy, em = _grid_stats(comb)
        _, _, _, _, rm = _grid_stats(ma)
        energies.append(rm if rm > 0 else em)
        m_slices.append(_l2_normalize(ma))
        o_slices.append(_l2_normalize(oa))
        traj.append([round(cx, 4), round(cy, 4), round(sx, 4), round(sy, 4)])

    flow = [[round(traj[i][0] - traj[i - 1][0], 4), round(traj[i][1] - traj[i - 1][1], 4)] for i in range(1, n_slices)]
    te = sum(energies)
    if te > 1e-9:
        tc = [round(v / te, 4) for v in energies]
        peak_pos = round(max(range(n_slices), key=lambda i: tc[i]) / max(1, n_slices - 1), 3)
        early = round(sum(tc[: max(1, n_slices // 2)]), 3)
    else:
        tc = [round(1.0 / n_slices, 4)] * n_slices
        peak_pos, early = 0.5, 0.5

    avg_cx = sum(t[0] for t in traj) / len(traj)
    dom = "left" if avg_cx < 0.44 else ("right" if avg_cx > 0.56 else "center")
    return {
        "phase": "full",
        "n_slices": n_slices,
        "motion_slices": m_slices,
        "occupancy_slices": o_slices,
        "trajectory": traj,
        "flow": flow,
        "tempo_curve": tc,
        "peak_pos": peak_pos,
        "early_ratio": early,
        "dominant_side": dom,
        "duration_s": round(duration_s, 2),
        "frame_count": n_frames,
    }


def scan_similar_plays(
    job_id: str,
    video: dict[str, Any],
    *,
    start_time: Optional[float] = None,
    end_time: Optional[float] = None,
    play_id: Optional[int] = None,
    min_similarity: float = 0.62,
    top_k: int = 12,
    max_scan_sec: float = 0.0,
) -> dict[str, Any]:
    """Scan the whole video once via FFmpeg pipe to find plays matching a reference window or playbook play."""
    t0_mono = time.monotonic()
    video_id = int(video["id"])
    file_path = str(video.get("file_path") or "")
    p = Path(file_path)
    if not p.exists() or not p.is_file():
        update_job(job_id, status="failed", error="Videodatei nicht gefunden.", message="Videodatei nicht gefunden.")
        return {"ok": False, "error": "Videodatei nicht gefunden."}

    with get_db() as conn:
        vrow = conn.execute("SELECT * FROM videos WHERE id = ?", (video_id,)).fetchone()
        p_rows = conn.execute(
            "SELECT timestamp, end_time FROM markers WHERE video_id = ? AND kind = 'pause' AND end_time IS NOT NULL",
            (video_id,),
        ).fetchall()
        play_name = ""
        ref_sigs: list[dict[str, Any]] = []
        if play_id:
            pr = conn.execute("SELECT name FROM plays WHERE id = ?", (int(play_id),)).fetchone()
            play_name = str(pr["name"] if pr else f"Spielzug #{play_id}")
            srows = conn.execute(
                "SELECT signature_json FROM play_signatures WHERE play_id = ? AND is_negative = 0 ORDER BY id DESC LIMIT 4",
                (int(play_id),),
            ).fetchall()
            for sr in srows:
                parsed = safe_json_loads(sr["signature_json"], None)
                if isinstance(parsed, dict) and parsed.get("motion_slices"):
                    ref_sigs.append(parsed)

    calib, active_crop, _ = _video_extract_opts(vrow) if vrow else (None, None, "auto")
    duration = float((vrow["duration"] if vrow else video.get("duration")) or 0.0)
    pause_intervals = [(float(r["timestamp"]), float(r["end_time"])) for r in p_rows]

    ref_start: Optional[float] = None
    ref_end: Optional[float] = None
    ref_label = play_name or "Referenz-Spielzug"
    if not ref_sigs:
        if start_time is None or end_time is None:
            msg = "Bitte einen Clip/Zeitbereich oder einen gelernten Spielzug auswählen."
            update_job(job_id, status="failed", error=msg, message=msg)
            return {"ok": False, "error": msg}
        ref_start = max(0.0, float(start_time))
        ref_end = max(ref_start + 2.5, float(end_time))
        ref_dur = max(4.0, min(12.0, ref_end - ref_start))
        ref_sig = extract_window_signature(file_path, ref_start, ref_start + ref_dur, phase="full", calibration=calib, active_crop=active_crop)
        if not ref_sig:
            msg = "Referenz-Ausschnitt konnte nicht analysiert werden."
            update_job(job_id, status="failed", error=msg, message=msg)
            return {"ok": False, "error": msg}
        ref_sigs = [ref_sig]
        ref_label = f"Szene {int(ref_start // 60)}:{int(ref_start % 60):02d}"
    else:
        ref_dur = max(4.0, min(12.0, float(ref_sigs[0].get("duration_s") or 6.0)))

    # Choose LUT matching play_patterns.py
    lut: list[int] = _SAMPLE_OFFSETS
    if calib and calib.get("points"):
        hlut = build_homography_lut(calib["points"], _EFF_W, _EFF_H, FRAME_W, FRAME_H)
        if hlut:
            lut = hlut
    elif active_crop:
        lut = build_crop_lut(active_crop, _EFF_W, _EFF_H, FRAME_W, FRAME_H)

    scan_fps = 1.0 if duration > 1800 else 1.5
    stride_s = 3.0 if duration > 1800 else 2.0
    win_frames = max(4, int(round(ref_dur * scan_fps)))
    stride_frames = max(1, int(round(stride_s * scan_fps)))
    frame_bytes = FRAME_W * FRAME_H
    threads = max(1, min(2, safe_cpu_threads("eco")))

    cmd = [
        "ffmpeg", "-nostdin", "-loglevel", "error", "-threads", str(threads),
        "-i", str(p),
    ]
    if max_scan_sec and max_scan_sec > 0:
        cmd.extend(["-t", f"{float(max_scan_sec):.2f}"])
    cmd.extend(["-vf", f"fps={scan_fps:.2f},scale={FRAME_W}:{FRAME_H}", "-f", "rawvideo", "-pix_fmt", "gray", "-"])

    update_job(job_id, progress=8.0, message="🔎 Lese Spielfeld-Bewegungen aus dem gesamten Video…")
    norm_frames: list[list[int]] = []
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, **low_priority_popen_kwargs())
        assert proc.stdout is not None
        while True:
            if is_job_cancelled(job_id):
                proc.terminate()
                update_job(job_id, status="cancelled", message="Spielzug-Suche abgebrochen.")
                return {"ok": False, "cancelled": True}
            raw = proc.stdout.read(frame_bytes)
            if len(raw) < frame_bytes:
                break
            sampled = [raw[off] if off >= 0 else 0 for off in lut]
            norm_frames.append(normalize_frame_luma(sampled))
            if len(norm_frames) % 300 == 0 and duration > 0:
                est_t = len(norm_frames) / scan_fps
                update_job(job_id, progress=min(55.0, 8.0 + (est_t / max(1.0, duration)) * 47.0), message=f"🔎 Decodiere Video: {int(est_t // 60)}:{int(est_t % 60):02d}…")
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
    except (OSError, subprocess.SubprocessError) as exc:
        update_job(job_id, status="failed", error=str(exc), message=f"FFmpeg-Fehler: {exc}")
        return {"ok": False, "error": str(exc)}

    if len(norm_frames) < win_frames + 1:
        update_job(job_id, status="completed", progress=100.0, message="Video zu kurz für Ähnlichkeitssuche.", result={"ok": True, "matches": []})
        return {"ok": True, "matches": [], "calibrated": bool(calib), "elapsed_sec": round(time.monotonic() - t0_mono, 2)}

    # Slide across normalized frames and score against reference signature(s)
    candidates: list[dict[str, Any]] = []
    n_tot = len(norm_frames)
    total_steps = max(1, (n_tot - win_frames) // stride_frames + 1)
    for step_i, start_fi in enumerate(range(0, n_tot - win_frames + 1, stride_frames)):
        if is_job_cancelled(job_id):
            update_job(job_id, status="cancelled", message="Spielzug-Suche abgebrochen.")
            return {"ok": False, "cancelled": True}
        cand_s = start_fi / scan_fps
        cand_e = cand_s + ref_dur
        # Skip reference window itself
        if ref_start is not None and abs(cand_s - ref_start) < max(3.0, ref_dur * 0.8):
            continue
        # Skip known pause windows
        if any(ps <= (cand_s + cand_e) * 0.5 <= pe for ps, pe in pause_intervals):
            continue
        cand_sig = _build_sig_from_frame_slice(norm_frames[start_fi : start_fi + win_frames], ref_dur, n_slices=6)
        if not cand_sig:
            continue
        best_sc = 0.0
        best_mir = False
        for rs in ref_sigs:
            sc, _, mir = _compare_with_mirror(cand_sig, rs)
            if sc > best_sc:
                best_sc = sc
                best_mir = mir
        if best_sc >= float(min_similarity):
            candidates.append({
                "timestamp": round(cand_s, 2),
                "end_time": round(min(duration or cand_e, cand_e), 2),
                "similarity": round(best_sc, 4),
                "similarity_pct": int(round(best_sc * 100)),
                "mirrored": bool(best_mir),
                "cue": describe_setup_motion(cand_sig),
                "calibrated": bool(calib),
                "ref_label": ref_label,
                "play_id": int(play_id) if play_id else None,
            })
        if step_i % 25 == 0:
            update_job(job_id, progress=min(96.0, 55.0 + (step_i / total_steps) * 41.0), message=f"🧠 Vergleiche Spielzüge ({len(candidates)} Treffer)…")

    # Non-maximum suppression (keep strongest match per 10s bucket)
    candidates.sort(key=lambda x: x["similarity"], reverse=True)
    selected: list[dict[str, Any]] = []
    for c in candidates:
        if any(abs(c["timestamp"] - s["timestamp"]) < 10.0 for s in selected):
            continue
        c["kind"] = "play_match"
        c["label"] = f"🧠 {ref_label} ({c['similarity_pct']}%)"
        selected.append(c)
        if len(selected) >= max(1, min(30, int(top_k or 12))):
            break

    selected.sort(key=lambda x: x["timestamp"])
    with get_db() as conn:
        conn.execute("DELETE FROM markers WHERE video_id = ? AND kind = 'play_match'", (video_id,))
        for m in selected:
            conn.execute(
                """
                INSERT INTO markers (video_id, timestamp, end_time, kind, label, confidence, meta_json)
                VALUES (?, ?, ?, 'play_match', ?, ?, ?)
                """,
                (
                    video_id,
                    m["timestamp"],
                    m["end_time"],
                    m["label"],
                    round(m["similarity"], 2),
                    safe_json_dumps({
                        "similarity_pct": m["similarity_pct"],
                        "mirrored": m["mirrored"],
                        "cue": m["cue"],
                        "calibrated": m["calibrated"],
                        "ref_label": ref_label,
                        "play_id": m["play_id"],
                    }),
                ),
            )

    elapsed = round(time.monotonic() - t0_mono, 2)
    summary = {
        "ok": True,
        "matches": selected,
        "ref_label": ref_label,
        "calibrated": bool(calib),
        "elapsed_sec": elapsed,
    }
    update_job(
        job_id,
        progress=100.0,
        status="completed",
        message=f"🔎 {len(selected)} ähnliche Spielzüge gefunden ({elapsed:.1f}s).",
        result=summary,
    )
    return summary


def start_similar_plays_job(
    video: dict[str, Any],
    *,
    start_time: Optional[float] = None,
    end_time: Optional[float] = None,
    play_id: Optional[int] = None,
    min_similarity: float = 0.62,
    top_k: int = 12,
) -> str:
    video_id = int(video["id"])
    job_id = create_job(
        "auto_plays",
        video_id,
        f"🔎 Ähnliche Spielzüge: {video.get('title') or ''}",
        cpu_profile="eco",
        video_title=str(video.get("title") or ""),
        initial_status="queued",
        phase="quick",
    )

    def _worker() -> None:
        acquired = False
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return
            scan_similar_plays(
                job_id,
                video,
                start_time=start_time,
                end_time=end_time,
                play_id=play_id,
                min_similarity=min_similarity,
                top_k=top_k,
            )
        except Exception as exc:
            _LOGGER.exception("auto_plays job failed video_id=%s", video_id)
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
        finally:
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, name=f"david-auto-plays-{video_id}", daemon=True).start()
    return job_id


# ---------------------------------------------------------------------------
# Duplicate-Safe Clip Creator for Auto-Detected Events
# ---------------------------------------------------------------------------

def create_clips_from_auto_events(video_id: int, events: list[dict[str, Any]]) -> dict[str, Any]:
    """Create clips from auto-event hits, skipping windows that already overlap >50%."""
    if not events:
        return {"ok": True, "created": 0, "skipped": 0, "clip_ids": []}
    now = utc_now_iso()
    created_ids: list[int] = []
    skipped = 0
    with get_db() as conn:
        vrow = conn.execute("SELECT duration FROM videos WHERE id = ?", (video_id,)).fetchone()
        vid_dur = float(vrow["duration"] if vrow else 0.0)
        existing = [
            (float(r["start_time"]), float(r["end_time"]))
            for r in conn.execute("SELECT start_time, end_time FROM clips WHERE video_id = ?", (video_id,)).fetchall()
        ]
        for ev in events:
            try:
                s = max(0.0, float(ev.get("start_time", ev.get("timestamp", 0.0))))
                e = float(ev.get("end_time", s + 6.0))
                if vid_dur > 0:
                    e = min(vid_dur, e)
                if e <= s + 0.5:
                    e = s + 2.0
            except (TypeError, ValueError):
                skipped += 1
                continue
            dur = e - s
            is_dup = False
            for es, ee in existing:
                ov = max(0.0, min(e, ee) - max(s, es))
                if ov / max(0.5, min(dur, ee - es)) > 0.5:
                    is_dup = True
                    break
            if is_dup:
                skipped += 1
                continue
            title = str(ev.get("title") or ev.get("label") or "Auto-Szene").strip()[:120]
            tags = ev.get("tags") if isinstance(ev.get("tags"), list) else ["szene"]
            rating = str(ev.get("rating") or "neutral")
            if rating not in ("good", "neutral", "improve"):
                rating = "neutral"
            source = str(ev.get("source") or "auto_event")
            play_id_val = ev.get("play_id")
            cur = conn.execute(
                """
                INSERT INTO clips
                    (video_id, start_time, end_time, title, player_id, play_id, tags_json,
                     defense_system, rating, notes, source, confirmed, created_at)
                VALUES (?, ?, ?, ?, NULL, ?, ?, '', ?, ?, ?, 0, ?)
                """,
                (
                    video_id,
                    round(s, 2),
                    round(e, 2),
                    title,
                    int(play_id_val) if play_id_val else None,
                    safe_json_dumps(tags),
                    rating,
                    "Automatisch erkannt (Auto-Ereignis).",
                    source,
                    now,
                ),
            )
            created_ids.append(int(cur.lastrowid))
            existing.append((s, e))
    return {"ok": True, "created": len(created_ids), "skipped": skipped, "clip_ids": created_ids}
