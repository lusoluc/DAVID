"""FFmpeg-only video utilities and HTTP Range streaming for DAVID 1.0."""

from __future__ import annotations

import colorsys
import io
import mimetypes
import os
import re
import subprocess
import tempfile
import threading
from datetime import datetime
from email.utils import formatdate
from pathlib import Path
from typing import Any, Generator, Optional, Tuple

from fastapi import HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from PIL import Image, ImageDraw

DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)")
VIDEO_STREAM_RE = re.compile(r"Stream\s+#\d+:\d+.*?Video:.*?(\d{2,5})x(\d{2,5})")
VIDEO_CODEC_RE = re.compile(r"Stream\s+#\d+:\d+.*?Video:\s*([A-Za-z0-9_.-]+)")
AUDIO_CODEC_RE = re.compile(r"Stream\s+#\d+:\d+.*?Audio:\s*([A-Za-z0-9_.-]+)")
FPS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*fps")
AUDIO_STREAM_RE = re.compile(r"Stream\s+#\d+:\d+.*?Audio:")
RANGE_HEADER_RE = re.compile(r"bytes=(\d*)-(\d*)", re.IGNORECASE)

META_DATE_PATTERNS = (
    re.compile(r"com\.apple\.quicktime\.creationdate\s*:\s*([^\r\n]+)", re.IGNORECASE),
    re.compile(r"creation_time\s*:\s*([^\r\n]+)", re.IGNORECASE),
    re.compile(r"^\s*date\s*:\s*([^\r\n]+)", re.IGNORECASE | re.MULTILINE),
)
FILENAME_ISO_RE = re.compile(r"(?<!\d)(20\d{2})[-_.](\d{2})[-_.](\d{2})(?!\d)")
FILENAME_COMPACT_RE = re.compile(r"(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)")
FILENAME_DE_RE = re.compile(r"(?<!\d)(\d{2})\.(\d{2})\.(20\d{2})(?!\d)")


def _valid_date_str(year: int, month: int, day: int) -> Optional[str]:
    if not (2000 <= year <= 2099):
        return None
    try:
        return datetime(year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _parse_metadata_date_value(raw: str) -> Optional[str]:
    s = (raw or "").strip()
    if not s:
        return None
    iso_candidate = s.replace("Z", "+00:00")
    m_tz = re.search(r"([+-]\d{2})(\d{2})$", iso_candidate)
    if m_tz:
        iso_candidate = iso_candidate[:-5] + f"{m_tz.group(1)}:{m_tz.group(2)}"
    try:
        dt = datetime.fromisoformat(iso_candidate)
        if dt.tzinfo is not None:
            dt = dt.astimezone()
        return _valid_date_str(dt.year, dt.month, dt.day)
    except ValueError:
        pass
    m_ymd = re.search(r"(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)", s)
    if m_ymd:
        return _valid_date_str(int(m_ymd.group(1)), int(m_ymd.group(2)), int(m_ymd.group(3)))
    return None


def _extract_recorded_date(
    info_text: str,
    file_path: Path,
    fallback_mtime: Optional[float] = None,
    original_filename: Optional[str] = None,
) -> Tuple[str, str]:
    """Detect best recording date as (YYYY-MM-DD, source) from metadata, filename, or mtime."""
    for pat in META_DATE_PATTERNS:
        for m in pat.finditer(info_text):
            parsed = _parse_metadata_date_value(m.group(1))
            if parsed:
                return (parsed, "metadata")

    stem = Path(original_filename).stem if original_filename else file_path.stem
    m_iso = FILENAME_ISO_RE.search(stem)
    if m_iso:
        parsed = _valid_date_str(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        if parsed:
            return (parsed, "filename")
    m_de = FILENAME_DE_RE.search(stem)
    if m_de:
        parsed = _valid_date_str(int(m_de.group(3)), int(m_de.group(2)), int(m_de.group(1)))
        if parsed:
            return (parsed, "filename")
    m_cmp = FILENAME_COMPACT_RE.search(stem)
    if m_cmp:
        parsed = _valid_date_str(int(m_cmp.group(1)), int(m_cmp.group(2)), int(m_cmp.group(3)))
        if parsed:
            return (parsed, "filename")

    try:
        ts = float(fallback_mtime) if fallback_mtime and float(fallback_mtime) > 0 else file_path.stat().st_mtime
        dt = datetime.fromtimestamp(ts)
        parsed = _valid_date_str(dt.year, dt.month, dt.day)
        if parsed:
            return (parsed, "file_mtime")
    except (OSError, ValueError, OverflowError):
        pass

    return ("", "")

VIDEO_MIME_MAP = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
}


def probe_video(
    file_path: str | Path,
    fallback_mtime: Optional[float] = None,
    original_filename: Optional[str] = None,
) -> dict[str, Any]:
    """Extract duration, resolution, fps, audio presence, and recorded date using ffmpeg -i (no ffprobe needed)."""
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"Videodatei nicht gefunden: {path}")

    cmd = ["ffmpeg", "-hide_banner", "-i", str(path)]
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=25,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("FFmpeg wurde nicht gefunden. Bitte installiere FFmpeg und prüfe PATH.") from exc

    info_text = proc.stderr or ""
    duration = 0.0
    m_dur = DURATION_RE.search(info_text)
    if m_dur:
        hours, mins, secs = int(m_dur.group(1)), int(m_dur.group(2)), float(m_dur.group(3))
        duration = hours * 3600.0 + mins * 60.0 + secs

    width, height = 0, 0
    m_vid = VIDEO_STREAM_RE.search(info_text)
    if m_vid:
        width, height = int(m_vid.group(1)), int(m_vid.group(2))

    fps = 25.0
    for line in info_text.splitlines():
        if "Video:" in line:
            m_fps = FPS_RE.search(line)
            if m_fps:
                parsed_fps = float(m_fps.group(1))
                if 1.0 <= parsed_fps <= 240.0:
                    fps = parsed_fps
            break

    has_audio = bool(AUDIO_STREAM_RE.search(info_text))
    m_vc = VIDEO_CODEC_RE.search(info_text)
    video_codec = m_vc.group(1).lower() if m_vc else ""
    m_ac = AUDIO_CODEC_RE.search(info_text)
    audio_codec = m_ac.group(1).lower() if m_ac else ""
    recorded_date, recorded_date_source = _extract_recorded_date(
        info_text,
        path,
        fallback_mtime=fallback_mtime,
        original_filename=original_filename,
    )

    return {
        "duration": round(duration, 3),
        "width": width,
        "height": height,
        "fps": round(fps, 3),
        "has_audio": has_audio,
        "video_codec": video_codec,
        "audio_codec": audio_codec,
        "recorded_date": recorded_date,
        "recorded_date_source": recorded_date_source,
    }


def generate_thumbnail(file_path: str | Path, output_path: str | Path, timestamp: float = 1.5) -> bool:
    """Create a JPEG thumbnail at the specified timestamp."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    ts = max(0.0, float(timestamp))
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{ts:.3f}",
        "-i",
        str(file_path),
        "-vframes",
        "1",
        "-vf",
        "scale=360:-1",
        "-q:v",
        "4",
        str(out),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
    if res.returncode == 0 and out.exists() and out.stat().st_size > 0:
        return True
    # Fallback to frame 0
    if ts > 0.0:
        cmd[6] = "0.000"
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
        return res.returncode == 0 and out.exists() and out.stat().st_size > 0
    return False


def extract_crop_png(
    file_path: str | Path,
    timestamp: float,
    bbox_norm: dict[str, float],
    output_path: str | Path,
) -> Optional[dict[str, Any]]:
    """Extract a normalized crop from a single video frame, save PNG, and return RGB/HSV color stats."""
    ts = max(0.0, float(timestamp))
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{ts:.3f}",
        "-i",
        str(file_path),
        "-vframes",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "-",
    ]
    try:
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
    except Exception:
        return None
    if res.returncode != 0 or not res.stdout:
        return None

    img = Image.open(io.BytesIO(res.stdout)).convert("RGB")
    w, h = img.size
    bx = max(0.0, min(0.98, float(bbox_norm.get("x", 0.0))))
    by = max(0.0, min(0.98, float(bbox_norm.get("y", 0.0))))
    bw = max(0.02, min(1.0 - bx, float(bbox_norm.get("w", 0.1))))
    bh = max(0.02, min(1.0 - by, float(bbox_norm.get("h", 0.2))))

    left = int(bx * w)
    top = int(by * h)
    right = max(left + 8, int((bx + bw) * w))
    bottom = max(top + 8, int((by + bh) * h))
    crop = img.crop((left, top, min(w, right), min(h, bottom)))

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    crop.save(str(out), format="PNG")

    # Compute torso central HSV average for team color learning
    cw, ch = crop.size
    torso = crop.crop((int(cw * 0.2), int(ch * 0.18), max(int(cw * 0.2) + 1, int(cw * 0.8)), max(int(ch * 0.18) + 1, int(ch * 0.58))))
    small = torso.resize((24, 24))
    pixels = list(small.getdata())
    if not pixels:
        return None
    r_avg = sum(p[0] for p in pixels) / len(pixels)
    g_avg = sum(p[1] for p in pixels) / len(pixels)
    b_avg = sum(p[2] for p in pixels) / len(pixels)
    hv, sv, vv = colorsys.rgb_to_hsv(r_avg / 255.0, g_avg / 255.0, b_avg / 255.0)
    return {
        "rgb": [round(r_avg, 1), round(g_avg, 1), round(b_avg, 1)],
        "hsv": [round(hv * 180.0, 1), round(sv * 255.0, 1), round(vv * 255.0, 1)],
        "hex": f"#{int(r_avg):02x}{int(g_avg):02x}{int(b_avg):02x}",
    }


def _low_priority_popen_kwargs() -> dict[str, Any]:
    """Return subprocess kwargs that hide console windows and lower CPU priority on Windows."""
    if os.name == "nt":
        below_normal = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0x00004000)
        no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        return {"creationflags": below_normal | no_window}
    return {}


def _draw_player_target_box(img: Image.Image, box_px: Tuple[int, int, int, int]) -> Image.Image:
    """Draw a crisp red bounding box with dark contrast halo and top-center red target dot."""
    out = img.convert("RGB").copy()
    w, h = out.size
    if w < 6 or h < 6:
        return out

    x1, y1, x2, y2 = box_px
    x1 = max(1, min(w - 6, int(round(x1))))
    y1 = max(1, min(h - 6, int(round(y1))))
    x2 = max(x1 + 4, min(w - 2, int(round(x2))))
    y2 = max(y1 + 4, min(h - 2, int(round(y2))))

    draw = ImageDraw.Draw(out)
    # Thin dark outer halo so red box pops against white or red jerseys
    hx1 = max(0, x1 - 1)
    hy1 = max(0, y1 - 1)
    hx2 = min(w - 1, x2 + 1)
    hy2 = min(h - 1, y2 + 1)
    draw.rectangle((hx1, hy1, hx2, hy2), outline=(15, 23, 42), width=1)
    # Bright red bounding box
    draw.rectangle((x1, y1, x2, y2), outline=(239, 68, 68), width=3)

    # Bright red marker dot with 1px white outline above top-center of box
    cx = (x1 + x2) // 2
    cy = max(7, y1 - 8) if y1 >= 14 else min(h - 7, y1 + 7)
    r = 5
    draw.ellipse((cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1), fill=(255, 255, 255))
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(239, 68, 68))
    return out


def _interpolate_track_bbox(
    track_points: Optional[list[dict[str, Any]]],
    t_sec: float,
    fallback_bbox: Optional[dict[str, float]],
    max_gap_s: float = 1.5,
) -> Optional[dict[str, float]]:
    """Interpolate a normalized player bbox {x, y, w, h} at timestamp t_sec from track_points."""
    parsed: list[dict[str, float]] = []
    if isinstance(track_points, list):
        for pt in track_points:
            if not isinstance(pt, dict):
                continue
            try:
                t = float(pt.get("t"))
                x = float(pt.get("x"))
                y = float(pt.get("y"))
                bw = float(pt.get("w"))
                bh = float(pt.get("h"))
            except (ValueError, TypeError):
                continue
            if bw <= 0.0 or bh <= 0.0:
                continue
            parsed.append({"t": t, "x": x, "y": y, "w": bw, "h": bh})

    if not parsed:
        return fallback_bbox

    parsed.sort(key=lambda p: p["t"])

    for i in range(len(parsed) - 1):
        p0 = parsed[i]
        p1 = parsed[i + 1]
        if p0["t"] <= t_sec <= p1["t"]:
            dt = p1["t"] - p0["t"]
            if dt <= 1e-6:
                return {"x": p0["x"], "y": p0["y"], "w": p0["w"], "h": p0["h"]}
            if dt <= max_gap_s:
                alpha = (t_sec - p0["t"]) / dt
                return {
                    "x": p0["x"] + (p1["x"] - p0["x"]) * alpha,
                    "y": p0["y"] + (p1["y"] - p0["y"]) * alpha,
                    "w": p0["w"] + (p1["w"] - p0["w"]) * alpha,
                    "h": p0["h"] + (p1["h"] - p0["h"]) * alpha,
                }
            break

    nearest = min(parsed, key=lambda p: abs(p["t"] - t_sec))
    if abs(nearest["t"] - t_sec) <= max_gap_s:
        return {"x": nearest["x"], "y": nearest["y"], "w": nearest["w"], "h": nearest["h"]}
    return fallback_bbox


def _crop_frame_context(
    img: Image.Image,
    bbox: Optional[dict[str, float]],
    size: Tuple[int, int] = (180, 240),
    expand: float = 0.45,
    highlight_bbox: Optional[dict[str, float]] = None,
    draw_box: bool = True,
) -> Image.Image:
    """Crop a generous full-body context region around normalized bbox and optionally draw a red target box."""
    w, h = img.size
    if w <= 0 or h <= 0:
        return img.resize(size)
    target_ar = size[0] / float(size[1])  # 3:4 = 0.75

    if isinstance(bbox, dict) and bbox.get("w") is not None and bbox.get("h") is not None:
        try:
            bx = max(0.0, min(0.98, float(bbox.get("x", 0.0))))
            by = max(0.0, min(0.98, float(bbox.get("y", 0.0))))
            bw = max(0.02, min(1.0 - bx, float(bbox.get("w", 0.1))))
            bh = max(0.02, min(1.0 - by, float(bbox.get("h", 0.2))))
        except (ValueError, TypeError):
            bx, by, bw, bh = 0.25, 0.1, 0.5, 0.8

        cx = (bx + bw * 0.5) * w
        cy = (by + bh * 0.5) * h
        cw = bw * w * (1.0 + 2.0 * expand)
        ch = bh * h * (1.0 + 2.0 * expand)
    else:
        # No bbox: take central playing-field area in target aspect ratio
        cx = w * 0.5
        cy = h * 0.5
        ch = h * 0.90
        cw = ch * target_ar
        if cw > w * 0.90:
            cw = w * 0.90
            ch = cw / target_ar

    # Adjust to target 3:4 aspect ratio
    if cw / max(1.0, ch) < target_ar:
        cw = ch * target_ar
    else:
        ch = cw / target_ar

    # Clamp inside image bounds while preserving aspect ratio
    if cw > w:
        cw = float(w)
        ch = cw / target_ar
    if ch > h:
        ch = float(h)
        cw = ch * target_ar

    left = int(round(max(0.0, min(w - cw, cx - cw * 0.5))))
    top = int(round(max(0.0, min(h - ch, cy - ch * 0.5))))
    right = min(w, max(left + 8, int(round(left + cw))))
    bottom = min(h, max(top + 8, int(round(top + ch))))

    cropped = img.crop((left, top, right, bottom))
    resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
    out = cropped.resize(size, resample=resample)

    mark_bbox = highlight_bbox if highlight_bbox is not None else bbox
    if draw_box and isinstance(mark_bbox, dict) and mark_bbox.get("w") is not None and mark_bbox.get("h") is not None:
        try:
            mx = max(0.0, min(0.99, float(mark_bbox.get("x", 0.0))))
            my = max(0.0, min(0.99, float(mark_bbox.get("y", 0.0))))
            mw = max(0.01, min(1.0 - mx, float(mark_bbox.get("w", 0.1))))
            mh = max(0.01, min(1.0 - my, float(mark_bbox.get("h", 0.2))))
            mx1 = mx * w
            my1 = my * h
            mx2 = (mx + mw) * w
            my2 = (my + mh) * h
            # Check overlap with cropped viewport before drawing
            if mx2 > left and mx1 < right and my2 > top and my1 < bottom:
                sx = size[0] / float(max(1, right - left))
                sy = size[1] / float(max(1, bottom - top))
                px1 = int(round((mx1 - left) * sx))
                py1 = int(round((my1 - top) * sy))
                px2 = int(round((mx2 - left) * sx))
                py2 = int(round((my2 - top) * sy))
                out = _draw_player_target_box(out, (px1, py1, px2, py2))
        except (ValueError, TypeError):
            pass

    return out


def generate_player_preview_gif(
    video_path: str | Path,
    timestamp: float,
    out_gif_path: str | Path,
    bbox: Optional[dict[str, float]] = None,
    num_frames: int = 6,
    span_s: float = 1.4,
    size: Tuple[int, int] = (180, 240),
    track_points: Optional[list[dict[str, Any]]] = None,
    draw_box: bool = True,
) -> Optional[Path]:
    """Extract num_frames motion frames around timestamp using FFmpeg and save an animated GIF via Pillow."""
    vpath = Path(video_path)
    if not vpath.exists() or not vpath.is_file():
        return None

    target_frames = max(2, int(num_frames or 6))
    span = max(0.3, float(span_s or 1.4))
    t_center = max(0.0, float(timestamp or 0.0))
    start_t = max(0.0, t_center - 0.55)
    fps = target_frames / span
    out_path = Path(out_gif_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    kwargs = _low_priority_popen_kwargs()

    def _extract_to_dir(ss_time: float, tmp_dir: Path) -> list[Path]:
        pattern = str(tmp_dir / "f_%02d.png")
        cmd = [
            "ffmpeg",
            "-y",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            f"{ss_time:.3f}",
            "-t",
            f"{span + 0.25:.3f}",
            "-i",
            str(vpath),
            "-vf",
            f"fps={fps:.4f}",
            "-frames:v",
            str(target_frames),
            pattern,
        ]
        try:
            subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=25,
                **kwargs,
            )
        except Exception:
            return []
        return sorted(tmp_dir.glob("f_*.png"))

    frames: list[Image.Image] = []
    with tempfile.TemporaryDirectory(prefix="david_gif_") as tmp:
        tmp_dir = Path(tmp)
        used_start_t = start_t
        pngs = _extract_to_dir(start_t, tmp_dir)
        # Retry from earlier timestamp if near the very end of the video
        if len(pngs) < target_frames and start_t > 0.0:
            for old in pngs:
                old.unlink(missing_ok=True)
            retry_start = max(0.0, start_t - span * 0.7)
            pngs_retry = _extract_to_dir(retry_start, tmp_dir)
            if len(pngs_retry) > len(pngs):
                pngs = pngs_retry
                used_start_t = retry_start

        # Ultimate fallback: grab from t=0
        if not pngs and start_t > 0.0:
            pngs = _extract_to_dir(0.0, tmp_dir)
            used_start_t = 0.0

        selected_pngs = pngs[:target_frames]
        frame_bboxes: list[Optional[dict[str, float]]] = [
            _interpolate_track_bbox(track_points, used_start_t + idx / fps, bbox)
            for idx in range(len(selected_pngs))
        ]

        # Compute a steady viewport anchor when player moves moderately so motion & red box are easy to follow
        valid_fbs = [
            fb for fb in frame_bboxes
            if isinstance(fb, dict) and fb.get("w") is not None and fb.get("h") is not None
        ]
        steady_anchor: Optional[dict[str, float]] = None
        if len(valid_fbs) >= 2:
            try:
                ux1 = min(float(fb["x"]) for fb in valid_fbs)
                uy1 = min(float(fb["y"]) for fb in valid_fbs)
                ux2 = max(float(fb["x"]) + float(fb["w"]) for fb in valid_fbs)
                uy2 = max(float(fb["y"]) + float(fb["h"]) for fb in valid_fbs)
                avg_w = sum(float(fb["w"]) for fb in valid_fbs) / len(valid_fbs)
                avg_h = sum(float(fb["h"]) for fb in valid_fbs) / len(valid_fbs)
                if (ux2 - ux1) <= max(0.28, 2.4 * avg_w) and (uy2 - uy1) <= max(0.35, 2.2 * avg_h):
                    steady_anchor = {
                        "x": max(0.0, ux1),
                        "y": max(0.0, uy1),
                        "w": max(0.02, min(1.0 - max(0.0, ux1), ux2 - ux1)),
                        "h": max(0.02, min(1.0 - max(0.0, uy1), uy2 - uy1)),
                    }
            except (ValueError, TypeError, KeyError):
                steady_anchor = None

        for p, fb in zip(selected_pngs, frame_bboxes):
            try:
                with Image.open(p) as im:
                    rgb = im.convert("RGB")
                    if steady_anchor is not None:
                        vp_bbox = steady_anchor
                        vp_expand = 0.32
                    else:
                        vp_bbox = fb
                        vp_expand = 0.45
                    frames.append(
                        _crop_frame_context(
                            rgb,
                            bbox=vp_bbox,
                            size=size,
                            expand=vp_expand,
                            highlight_bbox=fb,
                            draw_box=draw_box,
                        )
                    )
            except Exception:
                continue

    if not frames:
        return None

    # Ensure target frame count even on very short clips / EOF
    while len(frames) < target_frames:
        frames.append(frames[-1].copy())

    quant_cls = getattr(Image, "Quantize", Image)
    fast_octree = getattr(quant_cls, "FASTOCTREE", 2)
    mediancut = getattr(quant_cls, "MEDIANCUT", 0)
    p_frames: list[Image.Image] = []
    for f in frames:
        try:
            p_frames.append(f.quantize(colors=256, method=fast_octree))
        except Exception:
            p_frames.append(f.quantize(colors=256, method=mediancut))

    try:
        p_frames[0].save(
            str(out_path),
            format="GIF",
            save_all=True,
            append_images=p_frames[1:],
            duration=220,
            loop=0,
            optimize=False,
        )
    except Exception:
        return None

    return out_path if out_path.exists() and out_path.stat().st_size > 0 else None


def _file_chunk_iterator(file_path: Path, start: int, end: int, chunk_size: int = 256 * 1024) -> Generator[bytes, None, None]:
    if end < start:
        return
    remaining = end - start + 1
    with open(file_path, "rb") as fh:
        fh.seek(start)
        while remaining > 0:
            read_size = min(chunk_size, remaining)
            data = fh.read(read_size)
            if not data:
                break
            remaining -= len(data)
            yield data


def stream_video_range(
    request: Request,
    file_path: str | Path,
    head_only: bool = False,
    cache_control: str = "no-cache",
) -> Response:
    """Serve a local video file with iPadOS/Android-compatible HTTP 206 Range & HEAD support."""
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="Videodatei nicht gefunden.")

    stat = path.stat()
    file_size = int(stat.st_size)
    mtime_ns = getattr(stat, "st_mtime_ns", int(stat.st_mtime * 1e9))
    etag = f'W/"{file_size:x}-{mtime_ns:x}"'
    last_modified = formatdate(stat.st_mtime, usegmt=True)
    ext = path.suffix.lower()
    mime_type = VIDEO_MIME_MAP.get(ext) or mimetypes.guess_type(str(path))[0] or "video/mp4"

    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": cache_control,
        "ETag": etag,
        "Last-Modified": last_modified,
    }

    if head_only or (request.method or "").upper() == "HEAD":
        headers = {
            **base_headers,
            "Content-Type": mime_type,
            "Content-Length": str(file_size),
        }
        return Response(status_code=200, headers=headers)

    if file_size == 0:
        headers = {
            **base_headers,
            "Content-Length": "0",
        }
        return Response(status_code=200, media_type=mime_type, headers=headers)

    range_header = request.headers.get("range")
    if not range_header:
        headers = {
            **base_headers,
            "Content-Length": str(file_size),
        }
        return StreamingResponse(
            _file_chunk_iterator(path, 0, file_size - 1),
            status_code=200,
            media_type=mime_type,
            headers=headers,
        )

    match = RANGE_HEADER_RE.fullmatch(range_header.strip())
    if not match:
        raise HTTPException(
            status_code=416,
            detail="Ungültiger Range-Header.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    start_str, end_str = match.group(1), match.group(2)
    if start_str == "" and end_str == "":
        raise HTTPException(
            status_code=416,
            detail="Ungültiger Range-Bereich.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    open_full_threshold = 12 * 1024 * 1024
    open_chunk_cap = 4 * 1024 * 1024
    if start_str == "":
        suffix_len = int(end_str)
        if suffix_len <= 0:
            raise HTTPException(
                status_code=416,
                detail="Ungültiger Range-Bereich.",
                headers={"Content-Range": f"bytes */{file_size}"},
            )
        start = max(0, file_size - suffix_len)
        end = file_size - 1
    else:
        start = int(start_str)
        if end_str != "":
            end = int(end_str)
        else:
            remaining = file_size - start
            if remaining <= open_full_threshold:
                end = file_size - 1
            else:
                end = min(file_size - 1, start + open_chunk_cap - 1)

    if start >= file_size or end < start:
        raise HTTPException(
            status_code=416,
            detail="Range außerhalb der Dateigröße.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )
    end = min(end, file_size - 1)
    content_length = end - start + 1

    headers = {
        **base_headers,
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Content-Length": str(content_length),
    }
    return StreamingResponse(
        _file_chunk_iterator(path, start, end),
        status_code=206,
        media_type=mime_type,
        headers=headers,
    )


def hex_to_hsv_cv(hex_color: str) -> Tuple[float, float, float]:
    """Convert #RRGGBB hex string to OpenCV-scaled HSV (H: 0..180, S: 0..255, V: 0..255)."""
    s = (hex_color or "#1d4ed8").lstrip("#")
    if len(s) != 6:
        s = "1d4ed8"
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
    except ValueError:
        r, g, b = 0.11, 0.31, 0.85
    h, sat, val = colorsys.rgb_to_hsv(r, g, b)
    return (h * 180.0, sat * 255.0, val * 255.0)


def open_native_file_dialog() -> dict[str, Any]:
    """Open a native Windows file picker in a dedicated thread; returns path or error note."""
    result: dict[str, Any] = {"path": None, "available": True, "error": None}

    def _run() -> None:
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            try:
                root.attributes("-topmost", True)
            except Exception:
                pass
            selected = filedialog.askopenfilename(
                title="Handball-Spielvideo auswählen",
                filetypes=[
                    ("Videodateien", "*.mp4 *.mov *.mkv *.avi *.webm *.m4v"),
                    ("Alle Dateien", "*.*"),
                ],
            )
            root.destroy()
            result["path"] = selected or None
        except Exception as exc:
            result["available"] = False
            result["error"] = str(exc)

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()
    thread.join(timeout=120.0)
    return result


def open_native_files_dialog() -> dict[str, Any]:
    """Open a native Windows multi-file picker for batch video preparation."""
    result: dict[str, Any] = {"ok": True, "paths": [], "cancelled": False, "available": True, "error": None}

    def _run() -> None:
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            try:
                root.attributes("-topmost", True)
            except Exception:
                pass
            selected = filedialog.askopenfilenames(
                title="Ein oder mehrere Handball-Spielvideos auswählen",
                filetypes=[
                    ("Videodateien", "*.mp4 *.mov *.mkv *.avi *.webm *.m4v"),
                    ("Alle Dateien", "*.*"),
                ],
            )
            root.destroy()
            paths = [str(p) for p in (selected or ()) if str(p).strip()]
            result["paths"] = paths
            result["cancelled"] = len(paths) == 0
        except Exception as exc:
            result["ok"] = False
            result["available"] = False
            result["error"] = str(exc)

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()
    thread.join(timeout=180.0)
    return result


def open_native_folder_dialog() -> dict[str, Any]:
    """Open a native Windows folder picker for selecting the video archive folder."""
    result: dict[str, Any] = {"path": None, "available": True, "error": None}

    def _run() -> None:
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            try:
                root.attributes("-topmost", True)
            except Exception:
                pass
            selected = filedialog.askdirectory(
                title="Archiv-Ordner auswählen (z. B. Google Drive oder externe Festplatte)",
            )
            root.destroy()
            result["path"] = selected or None
        except Exception as exc:
            result["available"] = False
            result["error"] = str(exc)

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()
    thread.join(timeout=120.0)
    return result
