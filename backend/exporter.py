"""FFmpeg H.264/AAC MP4 exporter with Pillow HUD, telestration drawings, keyframe spotlights & freeze-frames."""

from __future__ import annotations

import errno
import math
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path
from typing import Any, Callable, Optional

from PIL import Image, ImageDraw, ImageFont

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
from .db import EXPORTS_DIR, safe_json_loads
from .i18n import normalize_lang, t as i18n_t, translate_tag
from .system_check import ensure_disk_space, sanitize_safe_name


def _load_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/calibri.ttf",
        "arial.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _load_bold_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/calibrib.ttf",
        "arialbd.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return _load_font(size)


def _hex_to_rgba(color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    c = (color or "#f59e0b").lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) != 6:
        return (245, 158, 11, alpha)
    try:
        return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), alpha)
    except ValueError:
        return (245, 158, 11, alpha)


def _format_clock(seconds: float) -> str:
    s = max(0, int(round(seconds)))
    return f"{s // 60:02d}:{s % 60:02d}"


def _draw_arrow(
    draw: ImageDraw.ImageDraw,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    rgba: tuple[int, int, int, int],
    width: int,
    dashed: bool = False,
) -> None:
    if dashed:
        dx = x2 - x1
        dy = y2 - y1
        dist = math.hypot(dx, dy)
        if dist < 1:
            return
        dash = max(10, width * 3)
        gap = max(7, width * 2)
        step = dash + gap
        pos = 0.0
        ux, uy = dx / dist, dy / dist
        while pos < dist:
            seg_end = min(dist, pos + dash)
            draw.line(
                [(x1 + ux * pos, y1 + uy * pos), (x1 + ux * seg_end, y1 + uy * seg_end)],
                fill=rgba,
                width=width,
            )
            pos += step
    else:
        draw.line([(x1, y1), (x2, y2)], fill=rgba, width=width)

    angle = math.atan2(y2 - y1, x2 - x1)
    head_len = max(14.0, width * 4.2)
    a1 = angle + math.pi - 0.45
    a2 = angle + math.pi + 0.45
    p1 = (x2 + math.cos(a1) * head_len, y2 + math.sin(a1) * head_len)
    p2 = (x2 + math.cos(a2) * head_len, y2 + math.sin(a2) * head_len)
    draw.polygon([(x2, y2), p1, p2], fill=rgba)


def _interpolate_spotlight(data: dict[str, Any], abs_t: float) -> Optional[tuple[float, float, float]]:
    kfs = data.get("keyframes")
    if isinstance(kfs, list) and len(kfs) >= 1:
        kfs_sorted = sorted(kfs, key=lambda k: float(k.get("t", 0.0)))
        if abs_t <= float(kfs_sorted[0].get("t", 0.0)):
            k = kfs_sorted[0]
            return (float(k.get("x", 0.5)), float(k.get("y", 0.5)), float(k.get("r", 0.06)))
        if abs_t >= float(kfs_sorted[-1].get("t", 0.0)):
            k = kfs_sorted[-1]
            return (float(k.get("x", 0.5)), float(k.get("y", 0.5)), float(k.get("r", 0.06)))
        for i in range(len(kfs_sorted) - 1):
            a, b = kfs_sorted[i], kfs_sorted[i + 1]
            ta, tb = float(a.get("t", 0.0)), float(b.get("t", 0.0))
            if ta <= abs_t <= tb:
                u = (abs_t - ta) / max(1e-6, tb - ta)
                return (
                    float(a.get("x", 0.5)) + u * (float(b.get("x", 0.5)) - float(a.get("x", 0.5))),
                    float(a.get("y", 0.5)) + u * (float(b.get("y", 0.5)) - float(a.get("y", 0.5))),
                    float(a.get("r", 0.06)) + u * (float(b.get("r", 0.06)) - float(a.get("r", 0.06))),
                )
    if "cx" in data and "cy" in data:
        return (float(data["cx"]), float(data["cy"]), float(data.get("r", 0.06)))
    return None


def _render_single_drawing(
    img: Image.Image,
    draw: ImageDraw.ImageDraw,
    d: dict[str, Any],
    w: int,
    h: int,
    abs_t: float,
) -> None:
    tool = d.get("tool", "arrow")
    rgba = _hex_to_rgba(d.get("color", "#f59e0b"), 245)
    sw = max(2, int(round(float(d.get("stroke_width", 4)) * (h / 720.0))))
    data = d.get("data") if isinstance(d.get("data"), dict) else safe_json_loads(d.get("data_json"), {})

    if tool in ("arrow", "pass"):
        x1, y1 = float(data.get("x1", 0.2)) * w, float(data.get("y1", 0.2)) * h
        x2, y2 = float(data.get("x2", 0.5)) * w, float(data.get("y2", 0.5)) * h
        _draw_arrow(draw, x1, y1, x2, y2, rgba, sw, dashed=(tool == "pass"))
    elif tool == "line":
        x1, y1 = float(data.get("x1", 0.2)) * w, float(data.get("y1", 0.2)) * h
        x2, y2 = float(data.get("x2", 0.5)) * w, float(data.get("y2", 0.5)) * h
        draw.line([(x1, y1), (x2, y2)], fill=rgba, width=sw)
    elif tool == "circle":
        cx, cy = float(data.get("cx", 0.5)) * w, float(data.get("cy", 0.5)) * h
        rx = float(data.get("r", 0.05)) * min(w, h)
        draw.ellipse([cx - rx, cy - rx, cx + rx, cy + rx], outline=rgba, width=sw)
    elif tool == "spotlight":
        pos = _interpolate_spotlight(data, abs_t)
        if pos:
            cx, cy = pos[0] * w, pos[1] * h
            rx = max(14.0, pos[2] * min(w, h))
            # Soft dark translucent ring + bright inner ring
            outer_rgba = _hex_to_rgba(d.get("color", "#facc15"), 90)
            draw.ellipse([cx - rx * 1.18, cy - rx * 1.18, cx + rx * 1.18, cy + rx * 1.18], fill=outer_rgba)
            draw.ellipse([cx - rx, cy - rx, cx + rx, cy + rx], outline=rgba, width=max(3, sw + 1))
            # Ground anchor ellipse
            foot_y = cy + rx * 0.9
            draw.ellipse([cx - rx * 0.8, foot_y - rx * 0.2, cx + rx * 0.8, foot_y + rx * 0.2], outline=rgba, width=max(2, sw))
    elif tool == "freehand":
        pts = data.get("points", [])
        if isinstance(pts, list) and len(pts) >= 2:
            coords = [(float(p.get("x", 0)) * w, float(p.get("y", 0)) * h) for p in pts]
            draw.line(coords, fill=rgba, width=sw, joint="curve")
    elif tool == "text":
        txt = str(data.get("text", "")).strip()
        if txt:
            tx = float(data.get("x", 0.5)) * w
            ty = float(data.get("y", 0.5)) * h
            font = _load_bold_font(max(18, int(round(h * 0.036))))
            bbox = draw.textbbox((tx, ty), txt, font=font)
            pad = 8
            draw.rectangle([bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad], fill=(10, 15, 28, 200))
            draw.text((tx, ty), txt, font=font, fill=rgba)


def _draw_hud(
    draw: ImageDraw.ImageDraw,
    clip: dict[str, Any],
    video: dict[str, Any],
    w: int,
    h: int,
    lang: str = "de",
) -> None:
    norm_lang = normalize_lang(lang)
    bar_h = max(44, int(round(h * 0.075)))
    draw.rectangle([0, h - bar_h, w, h], fill=(11, 18, 32, 210))
    # Accent stripe
    rating = (clip.get("rating") or "neutral").lower()
    stripe_color = (34, 197, 94, 255) if rating == "good" else ((239, 68, 68, 255) if rating == "improve" else (59, 130, 246, 255))
    draw.rectangle([0, h - bar_h, max(6, int(w * 0.006)), h], fill=stripe_color)

    font_title = _load_bold_font(max(15, int(round(bar_h * 0.36))))
    font_sub = _load_font(max(12, int(round(bar_h * 0.27))))

    kickoff = float(video.get("kickoff_h1") or 0.0)
    match_t = max(0.0, float(clip["start_time"]) - kickoff)
    time_label = _format_clock(match_t)

    parts = []
    if clip.get("player_name"):
        num = clip.get("jersey_number")
        parts.append(f"#{num} {clip['player_name']}" if num is not None else clip["player_name"])
    if clip.get("play_name"):
        parts.append(str(clip["play_name"]))
    if clip.get("title"):
        parts.append(str(clip["title"]))

    headline = "  •  ".join(parts) if parts else i18n_t("backend.export.default_headline", norm_lang)
    tags = clip.get("tags") if isinstance(clip.get("tags"), list) else safe_json_loads(clip.get("tags_json"), [])
    tag_str = "  ".join(f"#{translate_tag(str(t), norm_lang) if norm_lang != 'de' else t}" for t in tags[:5])

    tx = max(18, int(w * 0.018))
    draw.text((tx, h - bar_h + int(bar_h * 0.14)), f"[{time_label}]  {headline}", font=font_title, fill=(248, 250, 252, 255))
    if tag_str:
        draw.text((tx, h - bar_h + int(bar_h * 0.56)), tag_str, font=font_sub, fill=(148, 163, 184, 255))

    # Top-right subtle brand watermark
    wm_font = _load_bold_font(max(12, int(round(h * 0.022))))
    draw.text((w - int(w * 0.11), int(h * 0.025)), "DAVID 1.0", font=wm_font, fill=(248, 250, 252, 165))


def _render_overlay_png(
    out_path: Path,
    w: int,
    h: int,
    clip: dict[str, Any],
    video: dict[str, Any],
    drawings: list[dict[str, Any]],
    abs_t: float,
    include_hud: bool,
    include_drawings: bool,
    lang: str = "de",
) -> None:
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")
    if include_drawings:
        for d in drawings:
            _render_single_drawing(img, draw, d, w, h, abs_t)
    if include_hud:
        _draw_hud(draw, clip, video, w, h, lang=lang)
    img.save(str(out_path), format="PNG")


def _parse_clip_crop(clip: dict[str, Any]) -> Optional[dict[str, float]]:
    """Validate and clamp a normalized per-clip crop rectangle {x, y, w, h}."""
    raw = clip.get("crop")
    if not raw and clip.get("crop_json"):
        raw = safe_json_loads(clip.get("crop_json"), None)
    if not isinstance(raw, dict):
        return None
    try:
        x = float(raw.get("x", 0.0))
        y = float(raw.get("y", 0.0))
        w = float(raw.get("w", 1.0))
        h = float(raw.get("h", 1.0))
    except (ValueError, TypeError):
        return None
    x = max(0.0, min(0.92, x))
    y = max(0.0, min(0.92, y))
    w = max(0.08, min(1.0 - x, w))
    h = max(0.08, min(1.0 - y, h))
    # Ignore effectively full-frame crops
    if w >= 0.99 and h >= 0.99 and x <= 0.005 and y <= 0.005:
        return None
    return {"x": round(x, 5), "y": round(y, 5), "w": round(w, 5), "h": round(h, 5)}


def _build_crop_expr(crop: dict[str, float]) -> str:
    """Build an even-dimension FFmpeg crop filter expression using normalized coordinates."""
    x, y, w, h = crop["x"], crop["y"], crop["w"], crop["h"]
    return (
        f"crop=max(2\\,floor(iw*{w:.5f}/2)*2):max(2\\,floor(ih*{h:.5f}/2)*2)"
        f":floor(iw*{x:.5f}):floor(ih*{y:.5f})"
    )


def _build_crop_filter(crop: Optional[dict[str, float]], out_w: int, out_h: int) -> str:
    if not crop:
        return f"scale={out_w}:{out_h}"
    return (
        f"{_build_crop_expr(crop)},"
        f"scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,"
        f"pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black"
    )


def _transform_drawing_for_crop(
    d: dict[str, Any],
    crop: Optional[dict[str, float]],
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
) -> dict[str, Any]:
    """Remap normalized drawing coordinates from full frame into a letterboxed cropped frame."""
    if not crop:
        return d
    cx, cy, cw, ch = crop["x"], crop["y"], crop["w"], crop["h"]
    eff_src_w = max(1.0, src_w * cw)
    eff_src_h = max(1.0, src_h * ch)
    fit_scale = min(out_w / eff_src_w, out_h / eff_src_h)
    pad_x = (out_w - eff_src_w * fit_scale) * 0.5 / out_w
    pad_y = (out_h - eff_src_h * fit_scale) * 0.5 / out_h
    span_x = (eff_src_w * fit_scale) / out_w
    span_y = (eff_src_h * fit_scale) / out_h

    def _mx(nx: float) -> float:
        return pad_x + ((float(nx) - cx) / max(1e-6, cw)) * span_x

    def _my(ny: float) -> float:
        return pad_y + ((float(ny) - cy) / max(1e-6, ch)) * span_y

    data = d.get("data") if isinstance(d.get("data"), dict) else safe_json_loads(d.get("data_json"), {})
    new_data = dict(data)
    tool = d.get("tool", "")
    scale_r = min(span_x / max(1e-6, cw), span_y / max(1e-6, ch))
    if tool in ("arrow", "pass", "line"):
        new_data["x1"] = _mx(data.get("x1", 0.2))
        new_data["y1"] = _my(data.get("y1", 0.2))
        new_data["x2"] = _mx(data.get("x2", 0.5))
        new_data["y2"] = _my(data.get("y2", 0.5))
    elif tool == "circle":
        new_data["cx"] = _mx(data.get("cx", 0.5))
        new_data["cy"] = _my(data.get("cy", 0.5))
        new_data["r"] = float(data.get("r", 0.05)) * scale_r
    elif tool == "spotlight":
        if "cx" in data and "cy" in data:
            new_data["cx"] = _mx(data["cx"])
            new_data["cy"] = _my(data["cy"])
            new_data["r"] = float(data.get("r", 0.06)) * scale_r
        if isinstance(data.get("keyframes"), list):
            new_data["keyframes"] = [
                {
                    "t": k.get("t", 0.0),
                    "x": _mx(k.get("x", 0.5)),
                    "y": _my(k.get("y", 0.5)),
                    "r": float(k.get("r", 0.06)) * scale_r,
                }
                for k in data["keyframes"]
            ]
    elif tool == "freehand" and isinstance(data.get("points"), list):
        new_data["points"] = [{"x": _mx(p.get("x", 0)), "y": _my(p.get("y", 0))} for p in data["points"]]
    elif tool == "text":
        new_data["x"] = _mx(data.get("x", 0.5))
        new_data["y"] = _my(data.get("y", 0.5))

    cloned = dict(d)
    cloned["data"] = new_data
    return cloned


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines: list[str] = []
    cur = words[0]
    for w in words[1:]:
        candidate = f"{cur} {w}"
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if bbox[2] - bbox[0] <= max_width:
            cur = candidate
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    return lines[:3]


def _render_instagram_overlay_png(
    out_path: Path,
    w: int,
    h: int,
    clip: dict[str, Any],
    video: dict[str, Any],
    template: dict[str, Any],
    drawings: Optional[list[dict[str, Any]]] = None,
    abs_t: float = 0.0,
    include_drawings: bool = False,
    lang: str = "de",
) -> None:
    """Render a crisp Instagram Reel / Feed overlay PNG respecting IG safe zones."""
    norm_lang = normalize_lang(lang)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")

    if include_drawings and drawings:
        for d in drawings:
            _render_single_drawing(img, draw, d, w, h, abs_t)

    style = str(template.get("style") or "matchday_clean")
    primary = _hex_to_rgba(str(template.get("primary_color") or "#1d4ed8"), 238)
    accent = _hex_to_rgba(str(template.get("accent_color") or "#f59e0b"), 255)
    header_text = str(template.get("header_text") or "").strip()
    footer_text = str(template.get("footer_text") or "").strip()
    ig_handle = str(template.get("instagram_handle") or "").strip()
    if ig_handle and not ig_handle.startswith("@"):
        ig_handle = f"@{ig_handle}"
    cta_text = str(template.get("cta_text") or "").strip()
    show_player = bool(template.get("show_player_badge", True))
    show_score = bool(template.get("show_score_banner", True))

    pad_x = int(round(w * 0.06))
    safe_top = int(round(h * 0.085))
    safe_bottom = int(round(h * 0.14))

    f_header = _load_bold_font(max(24, int(round(w * 0.048))))
    f_sub = _load_bold_font(max(16, int(round(w * 0.030))))
    f_badge = _load_bold_font(max(18, int(round(w * 0.033))))
    f_small = _load_font(max(14, int(round(w * 0.025))))

    # Style decorations
    if style == "neon_energy":
        draw.rectangle([0, 0, w, max(10, int(h * 0.008))], fill=accent)
        draw.rectangle([0, h - max(10, int(h * 0.008)), w, h], fill=accent)
        draw.rectangle([0, safe_top - 10, max(10, int(w * 0.015)), safe_top + int(h * 0.07)], fill=accent)
        draw.rectangle([w - max(10, int(w * 0.015)), safe_top - 10, w, safe_top + int(h * 0.07)], fill=primary)
    elif style == "club_classic":
        banner_h = int(round(h * 0.145))
        draw.rectangle([0, 0, w, banner_h], fill=(primary[0], primary[1], primary[2], 235))
        draw.rectangle([0, banner_h - max(6, int(h * 0.005)), w, banner_h], fill=accent)
    else:
        # matchday_clean: sleek top accent bar
        draw.rectangle([pad_x, safe_top - 14, pad_x + int(w * 0.22), safe_top - 6], fill=accent)

    # Top header text
    top_y = safe_top if style != "club_classic" else int(round(h * 0.042))
    if header_text:
        hx_lines = _wrap_text(draw, header_text.upper(), f_header, w - 2 * pad_x)
        for line in hx_lines:
            bbox = draw.textbbox((0, 0), line, font=f_header)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            tx = (w - tw) * 0.5
            if style == "matchday_clean":
                draw.rounded_rectangle(
                    [tx - 20, top_y - 8, tx + tw + 20, top_y + th + 12],
                    radius=12,
                    fill=(10, 15, 28, 195),
                    outline=(primary[0], primary[1], primary[2], 220),
                    width=3,
                )
            elif style == "neon_energy":
                draw.rounded_rectangle(
                    [tx - 22, top_y - 8, tx + tw + 22, top_y + th + 12],
                    radius=10,
                    fill=(8, 12, 24, 215),
                    outline=accent,
                    width=3,
                )
            draw.text((tx, top_y), line, font=f_header, fill=(255, 255, 255, 255))
            top_y += th + 24

    # Optional team vs opponent / match banner
    if show_score:
        team_name = str(video.get("team_name") or "").strip()
        opponent = str(video.get("opponent") or "").strip()
        match_date = str(video.get("match_date") or "").strip()
        score_parts = []
        if team_name and opponent:
            score_parts.append(f"{team_name}  vs.  {opponent}")
        elif opponent:
            score_parts.append(f"vs. {opponent}")
        elif team_name:
            score_parts.append(team_name)
        if match_date:
            score_parts.append(match_date)
        score_line = "  •  ".join(score_parts)
        if score_line:
            bbox = draw.textbbox((0, 0), score_line, font=f_sub)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            tx = (w - tw) * 0.5
            pill_bg = (primary[0], primary[1], primary[2], 225) if style != "club_classic" else (10, 15, 28, 210)
            draw.rounded_rectangle(
                [tx - 18, top_y - 4, tx + tw + 18, top_y + th + 10],
                radius=999,
                fill=pill_bg,
            )
            draw.text((tx, top_y + 1), score_line, font=f_sub, fill=(248, 250, 252, 255))

    # Bottom safe area: Player badge + CTA + Instagram handle
    bottom_cursor = h - safe_bottom

    if ig_handle or footer_text:
        foot_line = "  •  ".join(p for p in [ig_handle, footer_text] if p)
        bbox = draw.textbbox((0, 0), foot_line, font=f_small)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = (w - tw) * 0.5
        bottom_cursor -= th + 18
        draw.rounded_rectangle(
            [tx - 16, bottom_cursor - 6, tx + tw + 16, bottom_cursor + th + 8],
            radius=999,
            fill=(10, 15, 28, 200),
            outline=(255, 255, 255, 55),
            width=2,
        )
        draw.text((tx, bottom_cursor), foot_line, font=f_small, fill=(226, 232, 240, 255))
        bottom_cursor -= 16

    if cta_text:
        bbox = draw.textbbox((0, 0), cta_text, font=f_sub)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = (w - tw) * 0.5
        bottom_cursor -= th + 14
        draw.text((tx + 2, bottom_cursor + 2), cta_text, font=f_sub, fill=(0, 0, 0, 180))
        draw.text((tx, bottom_cursor), cta_text, font=f_sub, fill=accent)
        bottom_cursor -= 18

    if show_player:
        p_parts = []
        if clip.get("player_name"):
            num = clip.get("jersey_number")
            p_parts.append(f"#{num} {clip['player_name']}" if num is not None else str(clip["player_name"]))
        tags = clip.get("tags") if isinstance(clip.get("tags"), list) else safe_json_loads(clip.get("tags_json"), [])
        first_tag = translate_tag(str(tags[0]), norm_lang) if tags and norm_lang != "de" else (str(tags[0]) if tags else "")
        action_label = str(clip.get("title") or (first_tag.upper() if first_tag else "")).strip()
        if action_label:
            p_parts.append(action_label.upper())
        badge_text = "  •  ".join(p_parts) if p_parts else "HIGHLIGHT"
        bbox = draw.textbbox((0, 0), badge_text, font=f_badge)
        tw = min(w - 2 * pad_x - 30, bbox[2] - bbox[0])
        th = bbox[3] - bbox[1]
        box_x1 = pad_x
        box_x2 = min(w - pad_x, box_x1 + tw + 46)
        bottom_cursor -= th + 28
        fill_col = (11, 18, 32, 225) if style != "club_classic" else (primary[0], primary[1], primary[2], 235)
        draw.rounded_rectangle(
            [box_x1, bottom_cursor, box_x2, bottom_cursor + th + 24],
            radius=12,
            fill=fill_col,
            outline=(accent[0], accent[1], accent[2], 220),
            width=2,
        )
        draw.rectangle([box_x1, bottom_cursor, box_x1 + 10, bottom_cursor + th + 24], fill=accent)
        draw.text((box_x1 + 24, bottom_cursor + 10), badge_text, font=f_badge, fill=(255, 255, 255, 255))

    img.save(str(out_path), format="PNG")


def _get_clip_focus_center(clip: dict[str, Any], crop: Optional[dict[str, float]], drawings: list[dict[str, Any]]) -> tuple[float, float]:
    """Choose best horizontal/vertical focus center for vertical Instagram Fokus-Crop."""
    if crop:
        return (crop["x"] + crop["w"] * 0.5, crop["y"] + crop["h"] * 0.5)
    for d in drawings:
        if d.get("tool") == "spotlight":
            data = d.get("data") if isinstance(d.get("data"), dict) else safe_json_loads(d.get("data_json"), {})
            kfs = data.get("keyframes")
            if isinstance(kfs, list) and kfs:
                mid = kfs[len(kfs) // 2]
                return (float(mid.get("x", 0.5)), float(mid.get("y", 0.5)))
            if "cx" in data and "cy" in data:
                return (float(data["cx"]), float(data["cy"]))
    return (0.5, 0.5)


def _compute_vertical_crop_box(
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    focus_xy: tuple[float, float],
    crop: Optional[dict[str, float]],
) -> tuple[int, int, int, int]:
    """Compute pixel crop (cw, ch, cx, cy) matching target aspect ratio out_w/out_h centered on action."""
    sw = max(2, int(src_w or 1280))
    sh = max(2, int(src_h or 720))
    target_ar = out_w / float(out_h)

    if crop:
        # Respect user's zoom level down to at least 35% of source height/width
        desired_w = max(sw * 0.35, sw * crop["w"])
        desired_h = max(sh * 0.35, sh * crop["h"])
    else:
        desired_w = float(sw)
        desired_h = float(sh)

    # Fit desired box with exact target aspect ratio inside source dimensions
    if desired_w / max(1.0, desired_h) > target_ar:
        ch = min(float(sh), desired_h)
        cw = ch * target_ar
        if cw > sw:
            cw = float(sw)
            ch = cw / target_ar
    else:
        cw = min(float(sw), desired_w)
        ch = cw / target_ar
        if ch > sh:
            ch = float(sh)
            cw = ch * target_ar

    cw_i = max(2, (int(round(cw)) // 2) * 2)
    ch_i = max(2, (int(round(ch)) // 2) * 2)
    cw_i = min(cw_i, (sw // 2) * 2)
    ch_i = min(ch_i, (sh // 2) * 2)

    fx_px = focus_xy[0] * sw
    fy_px = focus_xy[1] * sh
    x_i = int(round(fx_px - cw_i * 0.5))
    y_i = int(round(fy_px - ch_i * 0.5))
    x_i = max(0, min(sw - cw_i, x_i))
    y_i = max(0, min(sh - ch_i, y_i))
    return (cw_i, ch_i, x_i, y_i)


def _encode_instagram_segment(
    src_video: str,
    start_t: float,
    dur: float,
    out_file: Path,
    out_w: int,
    out_h: int,
    has_audio: bool,
    overlay_png: Path,
    framing: str,
    crop: Optional[dict[str, float]],
    focus_xy: tuple[float, float],
    src_w: int,
    src_h: int,
    cpu_profile: str = "balanced",
) -> None:
    threads = safe_cpu_threads(cpu_profile)
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-threads", str(threads)]
    cmd += ["-ss", f"{max(0.0, start_t):.3f}", "-t", f"{max(0.15, dur):.3f}", "-i", src_video]
    cmd += ["-i", str(overlay_png)]

    if framing == "focus_crop":
        cw, ch, cx, cy = _compute_vertical_crop_box(src_w, src_h, out_w, out_h, focus_xy, crop)
        filter_complex = (
            f"[0:v]crop={cw}:{ch}:{cx}:{cy},scale={out_w}:{out_h}[base];"
            f"[base][1:v]overlay=0:0[v]"
        )
    else:
        # blur_fit: Full handball court centered on blurred background
        fg_max_h = int(round(out_h * 0.62))
        fg_max_h = fg_max_h if fg_max_h % 2 == 0 else fg_max_h - 1
        pre_crop = f"{_build_crop_expr(crop)}," if crop else ""
        filter_complex = (
            f"[0:v]{pre_crop}split=2[bgs][fgs];"
            f"[bgs]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,"
            f"crop={out_w}:{out_h},boxblur=18:2[bg];"
            f"[fgs]scale={out_w}:{fg_max_h}:force_original_aspect_ratio=decrease[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2[base];"
            f"[base][1:v]overlay=0:0[v]"
        )

    cmd += ["-filter_complex", filter_complex, "-map", "[v]"]
    if has_audio:
        cmd += ["-map", "0:a?", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"]
    else:
        cmd += ["-an"]

    cmd += [
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-threads", str(threads),
        "-pix_fmt", "yuv420p", "-r", "25", "-movflags", "+faststart",
        str(out_file),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=360, **low_priority_popen_kwargs())
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"FFmpeg-Instagram-Export-Fehler: {err[-450:]}")


def _encode_segment(
    src_video: str,
    start_t: float,
    dur: float,
    out_file: Path,
    out_w: int,
    out_h: int,
    has_audio: bool,
    overlay_png: Optional[Path] = None,
    overlay_seq_pattern: Optional[str] = None,
    seq_fps: int = 8,
    crop: Optional[dict[str, float]] = None,
    cpu_profile: str = "balanced",
) -> None:
    threads = safe_cpu_threads(cpu_profile)
    crop_vf = _build_crop_filter(crop, out_w, out_h)
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-threads", str(threads)]
    cmd += ["-ss", f"{max(0.0, start_t):.3f}", "-t", f"{max(0.15, dur):.3f}", "-i", src_video]

    if overlay_seq_pattern:
        cmd += ["-framerate", str(seq_fps), "-i", overlay_seq_pattern]
        filter_complex = f"[0:v]{crop_vf}[bg];[bg][1:v]overlay=0:0:eof_action=pass[v]"
        cmd += ["-filter_complex", filter_complex, "-map", "[v]"]
    elif overlay_png:
        cmd += ["-i", str(overlay_png)]
        filter_complex = f"[0:v]{crop_vf}[bg];[bg][1:v]overlay=0:0[v]"
        cmd += ["-filter_complex", filter_complex, "-map", "[v]"]
    else:
        cmd += ["-vf", crop_vf]

    if has_audio:
        cmd += ["-map", "0:a?"]
        cmd += ["-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"]
    else:
        cmd += ["-an"]

    cmd += [
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "22",
        "-threads",
        str(threads),
        "-pix_fmt",
        "yuv420p",
        "-r",
        "25",
        "-movflags",
        "+faststart",
        str(out_file),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300, **low_priority_popen_kwargs())
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"FFmpeg-Fehler beim Export: {err[-400:]}")


def _encode_freeze_segment(
    src_video: str,
    freeze_t: float,
    freeze_dur: float,
    overlay_png: Path,
    out_file: Path,
    out_w: int,
    out_h: int,
    has_audio: bool,
    tmp_dir: Path,
    crop: Optional[dict[str, float]] = None,
    cpu_profile: str = "balanced",
) -> None:
    threads = safe_cpu_threads(cpu_profile)
    still_jpg = tmp_dir / f"freeze_{uuid.uuid4().hex[:8]}.jpg"
    extract_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-threads", str(threads),
        "-ss", f"{max(0.0, freeze_t):.3f}",
        "-i", src_video,
        "-vframes", "1",
        "-vf", _build_crop_filter(crop, out_w, out_h),
        str(still_jpg),
    ]
    res = subprocess.run(extract_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30, **low_priority_popen_kwargs())
    if res.returncode != 0 or not still_jpg.exists():
        raise RuntimeError("Standbild für Freeze-Frame konnte nicht erstellt werden.")

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-threads", str(threads),
        "-loop", "1", "-framerate", "25", "-t", f"{freeze_dur:.3f}", "-i", str(still_jpg),
        "-loop", "1", "-framerate", "25", "-t", f"{freeze_dur:.3f}", "-i", str(overlay_png),
    ]
    if has_audio:
        cmd += ["-f", "lavfi", "-t", f"{freeze_dur:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]

    cmd += [
        "-filter_complex", "[0:v][1:v]overlay=0:0:shortest=1[v]",
        "-map", "[v]",
    ]
    if has_audio:
        cmd += ["-map", "2:a", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"]
    else:
        cmd += ["-an"]

    cmd += [
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-threads", str(threads),
        "-pix_fmt", "yuv420p", "-r", "25", "-shortest",
        str(out_file),
    ]
    res2 = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180, **low_priority_popen_kwargs())
    if res2.returncode != 0:
        err = res2.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"FFmpeg-Freeze-Fehler: {err[-400:]}")


def _concat_mp4s(segment_paths: list[Path], out_file: Path, tmp_dir: Path, cpu_profile: str = "balanced") -> None:
    if len(segment_paths) == 1:
        shutil.copy2(str(segment_paths[0]), str(out_file))
        return
    threads = safe_cpu_threads(cpu_profile)
    list_file = tmp_dir / f"concat_{uuid.uuid4().hex[:8]}.txt"
    lines = []
    for p in segment_paths:
        safe_p = str(p.resolve()).replace("\\", "/").replace("'", "'\\''")
        lines.append(f"file '{safe_p}'")
    list_file.write_text("\n".join(lines), encoding="utf-8")

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-threads", str(threads),
        "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-c", "copy", "-movflags", "+faststart",
        str(out_file),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300, **low_priority_popen_kwargs())
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"FFmpeg-Concat-Fehler: {err[-400:]}")


def _safe_filename(text: str) -> str:
    return sanitize_safe_name(text or "clip", default="clip", max_len=48, is_filename=True)


def _compute_output_size(src_w: int, src_h: int, max_height: int) -> tuple[int, int]:
    if src_w <= 0 or src_h <= 0:
        return (1280, 720)
    if src_h <= max_height:
        w = src_w if src_w % 2 == 0 else src_w - 1
        h = src_h if src_h % 2 == 0 else src_h - 1
        return (max(2, w), max(2, h))
    scale = max_height / float(src_h)
    w = int(round(src_w * scale))
    h = int(round(max_height))
    w = w if w % 2 == 0 else w - 1
    h = h if h % 2 == 0 else h - 1
    return (max(2, w), max(2, h))


def start_export_job(
    video: dict[str, Any],
    clips: list[dict[str, Any]],
    drawings_by_clip: dict[int, list[dict[str, Any]]],
    options: dict[str, Any],
) -> str:
    mode = str(options.get("mode", "highlight_reel"))
    include_hud = bool(options.get("include_hud", True))
    include_drawings = bool(options.get("include_drawings", True))
    include_freeze = bool(options.get("include_freeze", True))
    apply_clip_crop = bool(options.get("apply_clip_crop", True))
    max_height = int(options.get("max_height", 720))
    cpu_profile = normalize_cpu_profile(options.get("cpu_profile"))
    lang = normalize_lang(options.get("lang", "de"))
    video_title = str(video.get("title") or "")
    template = options.get("template") if isinstance(options.get("template"), dict) else {}

    if mode == "instagram_reel":
        label = i18n_t("backend.export.label_instagram", lang)
    elif mode == "highlight_reel":
        label = i18n_t("backend.export.label_reel", lang)
    else:
        label = i18n_t("backend.export.label_clips", lang)
    job_id = create_job(
        "export",
        int(video["id"]),
        label,
        cpu_profile=cpu_profile,
        video_title=video_title,
        initial_status="queued",
    )

    def _worker() -> None:
        acquired = False
        tmp_dir: Optional[Path] = None
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return
            EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
            disk_ok, _free_mb, disk_msg = ensure_disk_space(EXPORTS_DIR, min_free_mb=150.0)
            if not disk_ok:
                raise RuntimeError(disk_msg)
            tmp_dir = Path(tempfile.mkdtemp(prefix="david_export_"))
            src_video = video["file_path"]
            has_audio = bool(video.get("has_audio"))
            src_w = int(video.get("width") or 1280)
            src_h = int(video.get("height") or 720)

            if mode == "instagram_reel":
                aspect = str(template.get("aspect") or options.get("aspect") or "9:16")
                framing = str(template.get("framing") or options.get("framing") or "blur_fit")
                if aspect == "4:5":
                    out_w, out_h = (1080, 1350) if max_height >= 1080 else (720, 900)
                else:
                    out_w, out_h = (1080, 1920) if max_height >= 1080 else (720, 1280)
            else:
                aspect = ""
                framing = ""
                out_w, out_h = _compute_output_size(src_w, src_h, max_height)

            if not clips:
                raise RuntimeError(i18n_t("errors.no_clips_export", lang))

            rendered_clips: list[Path] = []
            export_stamp = uuid.uuid4().hex[:8]
            export_subdir = EXPORTS_DIR / f"clips_{export_stamp}"
            if mode == "individual_clips":
                export_subdir.mkdir(parents=True, exist_ok=True)

            total = len(clips)
            for idx, clip in enumerate(clips, start=1):
                if is_job_cancelled(job_id):
                    update_job(job_id, status="cancelled", message=i18n_t("backend.export.cancelled", lang))
                    return

                update_job(
                    job_id,
                    progress=5.0 + ((idx - 1) / total) * 85.0,
                    message=i18n_t(
                        "backend.export.rendering_clip",
                        lang,
                        idx=idx,
                        total=total,
                        title=clip.get("title") or i18n_t("backend.export.scene_fallback", lang),
                    ),
                )

                c_start = max(0.0, float(clip["start_time"]))
                c_end = max(c_start + 0.3, float(clip["end_time"]))
                clip_crop = _parse_clip_crop(clip) if apply_clip_crop else None
                raw_drawings = drawings_by_clip.get(int(clip["id"]), []) if include_drawings else []

                if mode == "instagram_reel":
                    clip_out = tmp_dir / f"ig_{idx:03d}.mp4"
                    ov_png = tmp_dir / f"ig_ov_{idx}.png"
                    _render_instagram_overlay_png(
                        ov_png,
                        out_w,
                        out_h,
                        clip,
                        video,
                        template,
                        drawings=None,
                        abs_t=(c_start + c_end) * 0.5,
                        include_drawings=False,
                        lang=lang,
                    )
                    focus_xy = _get_clip_focus_center(clip, clip_crop, raw_drawings)
                    _encode_instagram_segment(
                        src_video=src_video,
                        start_t=c_start,
                        dur=c_end - c_start,
                        out_file=clip_out,
                        out_w=out_w,
                        out_h=out_h,
                        has_audio=has_audio,
                        overlay_png=ov_png,
                        framing=framing,
                        crop=clip_crop,
                        focus_xy=focus_xy,
                        src_w=src_w,
                        src_h=src_h,
                        cpu_profile=cpu_profile,
                    )
                    rendered_clips.append(clip_out)
                    if cpu_profile == "eco":
                        time.sleep(0.015)
                    continue

                c_drawings = (
                    [_transform_drawing_for_crop(d, clip_crop, src_w, src_h, out_w, out_h) for d in raw_drawings]
                    if (clip_crop and raw_drawings)
                    else raw_drawings
                )

                # Detect freeze drawings inside this clip
                freeze_events: list[tuple[float, float, list[dict[str, Any]]]] = []
                if include_freeze and c_drawings:
                    by_ts: dict[float, list[dict[str, Any]]] = {}
                    for d in c_drawings:
                        fd = float(d.get("freeze_duration") or 0.0)
                        if fd >= 0.3:
                            ft = round(max(c_start, min(c_end, float(d.get("timestamp", c_start)))), 2)
                            by_ts.setdefault(ft, []).append(d)
                    for ft in sorted(by_ts.keys()):
                        max_fd = max(float(d.get("freeze_duration") or 0.0) for d in by_ts[ft])
                        freeze_events.append((ft, min(10.0, max_fd), by_ts[ft]))

                # Check if any animated keyframe spotlight exists
                has_keyframe_anim = any(
                    d.get("tool") == "spotlight"
                    and isinstance((d.get("data") or safe_json_loads(d.get("data_json"), {})).get("keyframes"), list)
                    and len((d.get("data") or safe_json_loads(d.get("data_json"), {})).get("keyframes", [])) >= 2
                    for d in c_drawings
                )

                clip_out = (
                    export_subdir / f"{idx:02d}_{_safe_filename(clip.get('title') or 'szene')}.mp4"
                    if mode == "individual_clips"
                    else tmp_dir / f"clip_{idx:03d}.mp4"
                )

                sub_segments: list[Path] = []
                if not freeze_events:
                    if has_keyframe_anim:
                        seq_dir = tmp_dir / f"seq_{idx}"
                        seq_dir.mkdir(parents=True, exist_ok=True)
                        seq_fps = 8
                        dur = c_end - c_start
                        n_frames = max(2, int(math.ceil(dur * seq_fps)))
                        for f_i in range(n_frames):
                            abs_t = c_start + (f_i / seq_fps)
                            _render_overlay_png(
                                seq_dir / f"ov_{f_i:04d}.png",
                                out_w, out_h, clip, video, c_drawings, abs_t,
                                include_hud, include_drawings,
                                lang=lang,
                            )
                        _encode_segment(
                            src_video, c_start, dur, clip_out, out_w, out_h, has_audio,
                            overlay_seq_pattern=str(seq_dir / "ov_%04d.png"),
                            seq_fps=seq_fps,
                            crop=clip_crop,
                            cpu_profile=cpu_profile,
                        )
                    elif include_hud or c_drawings:
                        ov_png = tmp_dir / f"ov_{idx}.png"
                        _render_overlay_png(
                            ov_png, out_w, out_h, clip, video, c_drawings, (c_start + c_end) * 0.5,
                            include_hud, include_drawings,
                            lang=lang,
                        )
                        _encode_segment(
                            src_video, c_start, c_end - c_start, clip_out, out_w, out_h, has_audio,
                            overlay_png=ov_png,
                            crop=clip_crop,
                            cpu_profile=cpu_profile,
                        )
                    else:
                        _encode_segment(
                            src_video, c_start, c_end - c_start, clip_out, out_w, out_h, has_audio,
                            crop=clip_crop,
                            cpu_profile=cpu_profile,
                        )
                else:
                    cursor = c_start
                    hud_ov = tmp_dir / f"hud_{idx}.png"
                    if include_hud:
                        _render_overlay_png(hud_ov, out_w, out_h, clip, video, [], c_start, True, False, lang=lang)

                    part_i = 0
                    for ft, fdur, fdrawings in freeze_events:
                        if ft - cursor > 0.2:
                            part_i += 1
                            p_file = tmp_dir / f"c{idx}_p{part_i}.mp4"
                            _encode_segment(
                                src_video, cursor, ft - cursor, p_file, out_w, out_h, has_audio,
                                overlay_png=(hud_ov if include_hud else None),
                                crop=clip_crop,
                                cpu_profile=cpu_profile,
                            )
                            sub_segments.append(p_file)

                        part_i += 1
                        f_ov = tmp_dir / f"c{idx}_fov{part_i}.png"
                        _render_overlay_png(f_ov, out_w, out_h, clip, video, fdrawings, ft, include_hud, True, lang=lang)
                        f_file = tmp_dir / f"c{idx}_f{part_i}.mp4"
                        _encode_freeze_segment(
                            src_video, ft, fdur, f_ov, f_file, out_w, out_h, has_audio, tmp_dir,
                            crop=clip_crop,
                            cpu_profile=cpu_profile,
                        )
                        sub_segments.append(f_file)
                        cursor = ft

                    if c_end - cursor > 0.2:
                        part_i += 1
                        p_file = tmp_dir / f"c{idx}_p{part_i}.mp4"
                        _encode_segment(
                            src_video, cursor, c_end - cursor, p_file, out_w, out_h, has_audio,
                            overlay_png=(hud_ov if include_hud else None),
                            crop=clip_crop,
                            cpu_profile=cpu_profile,
                        )
                        sub_segments.append(p_file)

                    _concat_mp4s(sub_segments, clip_out, tmp_dir, cpu_profile=cpu_profile)

                rendered_clips.append(clip_out)
                if cpu_profile == "eco":
                    time.sleep(0.015)

            if mode == "instagram_reel":
                update_job(job_id, progress=93.0, message=i18n_t("backend.export.merging_instagram", lang))
                base_name = _safe_filename(video.get("title") or "handball")
                final_name = f"{base_name}_instagram_{export_stamp}.mp4"
                final_path = EXPORTS_DIR / final_name
                tmp_final = final_path.with_name(f"{final_path.stem}.tmp.{os.getpid()}.mp4")
                try:
                    _concat_mp4s(rendered_clips, tmp_final, tmp_dir, cpu_profile=cpu_profile)
                    os.replace(tmp_final, final_path)
                except Exception:
                    tmp_final.unlink(missing_ok=True)
                    raise
                update_job(
                    job_id,
                    progress=100.0,
                    status="completed",
                    message=i18n_t("backend.export.done_instagram", lang),
                    result={
                        "mode": mode,
                        "aspect": aspect,
                        "framing": framing,
                        "width": out_w,
                        "height": out_h,
                        "filename": final_name,
                        "download_url": f"/api/exports/{final_name}",
                        "file_path": str(final_path),
                        "clip_count": len(rendered_clips),
                        "size_bytes": final_path.stat().st_size,
                        "cpu_profile": cpu_profile,
                    },
                )
            elif mode == "highlight_reel":
                update_job(job_id, progress=93.0, message=i18n_t("backend.export.merging_reel", lang))
                base_name = _safe_filename(video.get("title") or "handball")
                final_name = f"{base_name}_highlights_{export_stamp}.mp4"
                final_path = EXPORTS_DIR / final_name
                tmp_final = final_path.with_name(f"{final_path.stem}.tmp.{os.getpid()}.mp4")
                try:
                    _concat_mp4s(rendered_clips, tmp_final, tmp_dir, cpu_profile=cpu_profile)
                    os.replace(tmp_final, final_path)
                except Exception:
                    tmp_final.unlink(missing_ok=True)
                    raise
                update_job(
                    job_id,
                    progress=100.0,
                    status="completed",
                    message=i18n_t("backend.export.done_reel", lang),
                    result={
                        "mode": mode,
                        "filename": final_name,
                        "download_url": f"/api/exports/{final_name}",
                        "file_path": str(final_path),
                        "clip_count": len(rendered_clips),
                        "size_bytes": final_path.stat().st_size,
                        "cpu_profile": cpu_profile,
                    },
                )
            else:
                update_job(job_id, progress=94.0, message=i18n_t("backend.export.packing_zip", lang))
                zip_name = f"david_einzelclips_{export_stamp}.zip"
                zip_path = EXPORTS_DIR / zip_name
                tmp_zip = zip_path.with_name(f"{zip_path.name}.tmp.{os.getpid()}")
                try:
                    with zipfile.ZipFile(str(tmp_zip), "w", compression=zipfile.ZIP_DEFLATED) as zf:
                        for mp4 in rendered_clips:
                            zf.write(str(mp4), arcname=mp4.name)
                    os.replace(tmp_zip, zip_path)
                except Exception:
                    tmp_zip.unlink(missing_ok=True)
                    raise
                update_job(
                    job_id,
                    progress=100.0,
                    status="completed",
                    message=i18n_t("backend.export.done_clips", lang),
                    result={
                        "mode": mode,
                        "filename": zip_name,
                        "download_url": f"/api/exports/{zip_name}",
                        "file_path": str(zip_path),
                        "folder_path": str(export_subdir),
                        "clip_count": len(rendered_clips),
                        "size_bytes": zip_path.stat().st_size,
                        "cpu_profile": cpu_profile,
                    },
                )
        except OSError as exc:
            if exc.errno == errno.ENOSPC:
                msg = (
                    "Speicherplatz voll – Export abgebrochen. "
                    "Bitte schaffe unter Einstellungen → Speicher Platz."
                )
            elif exc.errno in (errno.EACCES, errno.EPERM):
                msg = f"Keine Schreibberechtigung im Export-Ordner: {exc}"
            else:
                msg = f"Export-Dateifehler: {exc}"
            update_job(job_id, status="failed", error=msg, message=msg)
        except Exception as exc:
            msg = i18n_t("backend.export.failed", lang, error=exc)
            update_job(job_id, status="failed", error=str(exc), message=msg)
        finally:
            if tmp_dir is not None:
                shutil.rmtree(tmp_dir, ignore_errors=True)
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True).start()
    return job_id
