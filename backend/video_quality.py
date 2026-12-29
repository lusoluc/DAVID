"""Amateur handball video robustness & 4-point court calibration (zero-AI, stdlib + FFmpeg).

Provides:
  - Pure-Python 3x3 homography & LUT builder for 4-point court perspective calibration
    (makes plays comparable even across completely different hall camera angles)
  - Black-bar / letterbox active-crop detection
  - Per-frame brightness/contrast normalization (eliminates 50Hz LED flicker & backlighting)
  - Fast two-stage global motion compensation (dx, dy) + pan-gate weighting
  - Adaptive noise-floor thresholding
  - Fast Video Quality Traffic-Light ("Qualitäts-Ampel": good / medium / poor)
"""

from __future__ import annotations

import math
import subprocess
import threading
from pathlib import Path
from typing import Any, Optional, Tuple

from .analyzer import low_priority_popen_kwargs, safe_cpu_threads
from .db import get_db, safe_json_dumps, safe_json_loads

VALID_CAMERA_ANGLES = ("auto", "mid_tribune", "corner", "behind_goal", "handheld")
SRC_W = 120
SRC_H = 68
OUT_W = 60
OUT_H = 34


def normalize_camera_angle(angle: Optional[str]) -> str:
    val = str(angle or "auto").strip().lower()
    if val in VALID_CAMERA_ANGLES:
        return val
    return "auto"


def _polygon_area(pts: list[dict[str, float]]) -> float:
    n = len(pts)
    if n < 3:
        return 0.0
    s = 0.0
    for i in range(n):
        j = (i + 1) % n
        s += pts[i]["x"] * pts[j]["y"] - pts[j]["x"] * pts[i]["y"]
    return abs(s) * 0.5


def _is_convex_quad(pts: list[dict[str, float]]) -> bool:
    if len(pts) != 4:
        return False
    signs = []
    for i in range(4):
        p0 = pts[i]
        p1 = pts[(i + 1) % 4]
        p2 = pts[(i + 2) % 4]
        cross = (p1["x"] - p0["x"]) * (p2["y"] - p1["y"]) - (p1["y"] - p0["y"]) * (p2["x"] - p1["x"])
        if abs(cross) > 1e-6:
            signs.append(cross > 0)
    return len(signs) == 4 and (all(signs) or not any(signs))


def order_quad_points(points: Any) -> Optional[list[dict[str, float]]]:
    """Validate & order 4 normalized (0..1) court corners clockwise as [TL, TR, BR, BL]."""
    if not isinstance(points, list) or len(points) != 4:
        return None
    clean: list[dict[str, float]] = []
    for p in points:
        if isinstance(p, dict):
            x, y = p.get("x"), p.get("y")
        elif isinstance(p, (list, tuple)) and len(p) >= 2:
            x, y = p[0], p[1]
        else:
            return None
        try:
            fx = max(0.0, min(1.0, float(x)))
            fy = max(0.0, min(1.0, float(y)))
        except (TypeError, ValueError):
            return None
        clean.append({"x": round(fx, 5), "y": round(fy, 5)})

    cx = sum(p["x"] for p in clean) / 4.0
    cy = sum(p["y"] for p in clean) / 4.0
    # Clockwise around centroid in screen coordinates (y points down)
    ordered = sorted(clean, key=lambda p: math.atan2(p["y"] - cy, p["x"] - cx))
    # Rotate so top-left (smallest x + y) is index 0
    start_idx = min(range(4), key=lambda i: ordered[i]["x"] + ordered[i]["y"])
    ordered = ordered[start_idx:] + ordered[:start_idx]

    if _polygon_area(ordered) < 0.02 or not _is_convex_quad(ordered):
        return None
    return ordered


def normalize_calibration(raw: Any) -> Optional[dict[str, Any]]:
    """Validate a court calibration payload ({points: [...], court_scope: ...})."""
    if raw in (None, "", {}):
        return None
    if isinstance(raw, str):
        raw = safe_json_loads(raw, None)
    if not isinstance(raw, dict):
        return None
    pts = raw.get("points")
    if pts in (None, []):
        return None
    ordered = order_quad_points(pts)
    if not ordered:
        return None
    scope = str(raw.get("court_scope") or "half_court").strip().lower()
    if scope not in ("half_court", "full_court"):
        scope = "half_court"
    return {
        "points": ordered,
        "court_scope": scope,
    }


def _solve_linear_8x8(A: list[list[float]], b: list[float]) -> Optional[list[float]]:
    """Pure-Python Gaussian elimination with partial pivoting."""
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for col in range(n):
        pivot_row = max(range(col, n), key=lambda r: abs(M[r][col]))
        if abs(M[pivot_row][col]) < 1e-12:
            return None
        M[col], M[pivot_row] = M[pivot_row], M[col]
        piv = M[col][col]
        for j in range(col, n + 1):
            M[col][j] /= piv
        for r in range(n):
            if r == col:
                continue
            factor = M[r][col]
            if factor == 0.0:
                continue
            for j in range(col, n + 1):
                M[r][j] -= factor * M[col][j]
    return [M[i][n] for i in range(n)]


def compute_homography(
    src_pts: list[Tuple[float, float]],
    dst_pts: list[Tuple[float, float]],
) -> Optional[list[float]]:
    """Compute 3x3 planar homography mapping src_pts -> dst_pts (9 floats, h[8]=1)."""
    if len(src_pts) != 4 or len(dst_pts) != 4:
        return None
    A: list[list[float]] = []
    b: list[float] = []
    for (x, y), (u, v) in zip(src_pts, dst_pts):
        A.append([x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y])
        b.append(u)
        A.append([0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y])
        b.append(v)
    sol = _solve_linear_8x8(A, b)
    if not sol:
        return None
    return sol + [1.0]


def build_homography_lut(
    quad_pts: list[dict[str, float]],
    out_w: int = OUT_W,
    out_h: int = OUT_H,
    src_w: int = SRC_W,
    src_h: int = SRC_H,
) -> Optional[list[int]]:
    """Precompute inverse-warp LUT from normalized top-down court (out_w x out_h) to src_w x src_h bytes."""
    ordered = order_quad_points(quad_pts)
    if not ordered:
        return None
    dst_unit = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    src_norm = [(p["x"], p["y"]) for p in ordered]
    # Inverse mapping: top-down (u, v) -> image (sx, sy)
    h = compute_homography(dst_unit, src_norm)
    if not h:
        return None
    h0, h1, h2, h3, h4, h5, h6, h7, h8 = h
    lut: list[int] = []
    for oy in range(out_h):
        v = (oy + 0.5) / out_h
        for ox in range(out_w):
            u = (ox + 0.5) / out_w
            denom = h6 * u + h7 * v + h8
            if abs(denom) < 1e-9:
                lut.append(-1)
                continue
            sx_n = (h0 * u + h1 * v + h2) / denom
            sy_n = (h3 * u + h4 * v + h5) / denom
            sx = int(round(sx_n * (src_w - 1)))
            sy = int(round(sy_n * (src_h - 1)))
            if 0 <= sx < src_w and 0 <= sy < src_h:
                lut.append(sy * src_w + sx)
            else:
                lut.append(-1)
    return lut


def build_crop_lut(
    active_crop: dict[str, float],
    out_w: int = OUT_W,
    out_h: int = OUT_H,
    src_w: int = SRC_W,
    src_h: int = SRC_H,
) -> list[int]:
    """Precompute LUT that samples only inside an active crop rectangle (strips black bars)."""
    x0 = max(0.0, min(0.9, float(active_crop.get("x", 0.0))))
    y0 = max(0.0, min(0.9, float(active_crop.get("y", 0.0))))
    cw = max(0.1, min(1.0 - x0, float(active_crop.get("w", 1.0))))
    ch = max(0.1, min(1.0 - y0, float(active_crop.get("h", 1.0))))
    lut: list[int] = []
    for oy in range(out_h):
        sy = int(round((y0 + ((oy + 0.5) / out_h) * ch) * (src_h - 1)))
        sy = max(0, min(src_h - 1, sy))
        for ox in range(out_w):
            sx = int(round((x0 + ((ox + 0.5) / out_w) * cw) * (src_w - 1)))
            sx = max(0, min(src_w - 1, sx))
            lut.append(sy * src_w + sx)
    return lut


def normalize_frame_luma(frame: list[int]) -> list[float]:
    """Standardize brightness & contrast per frame to neutralize 50Hz flicker & backlighting."""
    n = len(frame)
    if n == 0:
        return []
    mu = sum(frame) / n
    var = sum((v - mu) * (v - mu) for v in frame) / n
    sigma = math.sqrt(var)
    if sigma < 8.0:
        scale = 1.0
    else:
        scale = 42.0 / sigma
    out: list[float] = []
    for v in frame:
        nv = 128.0 + (v - mu) * scale
        if nv < 0.0:
            out.append(0.0)
        elif nv > 255.0:
            out.append(255.0)
        else:
            out.append(nv)
    return out


def estimate_global_shift(
    prev: list[float],
    curr: list[float],
    w: int = OUT_W,
    h: int = OUT_H,
    max_dx: int = 6,
    max_dy: int = 4,
) -> Tuple[int, int, float]:
    """Estimate integer camera shift (dx, dy) aligning prev(x - dx, y - dy) to curr(x, y)."""
    x0 = max(max_dx, w // 6)
    x1 = min(w - max_dx, (w * 5) // 6)
    y0 = max(max_dy, h // 6)
    y1 = min(h - max_dy, (h * 5) // 6)

    def _sad(dx: int, dy: int) -> float:
        total = 0.0
        cnt = 0
        for y in range(y0, y1, 2):
            row_c = y * w
            row_p = (y - dy) * w
            for x in range(x0, x1, 2):
                total += abs(curr[row_c + x] - prev[row_p + x - dx])
                cnt += 1
        return total / max(1, cnt)

    # Coarse search (step 2)
    best_dx, best_dy = 0, 0
    best_err = _sad(0, 0)
    for dy in range(-max_dy, max_dy + 1, 2):
        for dx in range(-max_dx, max_dx + 1, 2):
            if dx == 0 and dy == 0:
                continue
            err = _sad(dx, dy)
            if err < best_err:
                best_err = err
                best_dx, best_dy = dx, dy

    # Fine refinement (+-1 around best coarse shift)
    cx, cy = best_dx, best_dy
    for dy in (cy - 1, cy, cy + 1):
        if dy < -max_dy or dy > max_dy:
            continue
        for dx in (cx - 1, cx, cx + 1):
            if dx < -max_dx or dx > max_dx:
                continue
            if dx == cx and dy == cy:
                continue
            err = _sad(dx, dy)
            if err < best_err:
                best_err = err
                best_dx, best_dy = dx, dy

    shift_mag = math.sqrt(best_dx * best_dx + best_dy * best_dy)
    return (best_dx, best_dy, shift_mag)


def compensated_abs_diff(
    prev: list[float],
    curr: list[float],
    dx: int,
    dy: int,
    w: int = OUT_W,
    h: int = OUT_H,
) -> Tuple[list[float], float]:
    """Compute shift-compensated abs difference & adaptive noise threshold."""
    size = w * h
    diffs = [0.0] * size
    sampled: list[float] = []
    for y in range(h):
        py = y - dy
        if py < 0 or py >= h:
            continue
        row_c = y * w
        row_p = py * w
        for x in range(w):
            px = x - dx
            if px < 0 or px >= w:
                continue
            d = abs(curr[row_c + x] - prev[row_p + px])
            diffs[row_c + x] = d
            if (x & 3) == 0 and (y & 3) == 0:
                sampled.append(d)
    if sampled:
        sampled.sort()
        noise_floor = sampled[min(len(sampled) - 1, int(len(sampled) * 0.35))]
    else:
        noise_floor = 4.0
    adaptive_thresh = max(9.0, min(26.0, noise_floor * 2.2 + 6.0))
    return (diffs, adaptive_thresh)


def detect_active_crop(
    raw_frames: list[bytes],
    w: int = SRC_W,
    h: int = SRC_H,
    dark_thresh: float = 14.0,
) -> Optional[dict[str, float]]:
    """Detect letterbox / pillarbox black bars from low-res grayscale frames."""
    if not raw_frames:
        return None
    n = len(raw_frames)
    row_means = [0.0] * h
    col_means = [0.0] * w
    inv_n = 1.0 / n
    for fr in raw_frames:
        if len(fr) < w * h:
            continue
        for y in range(h):
            base = y * w
            r_sum = 0
            for x in range(w):
                val = fr[base + x]
                r_sum += val
                col_means[x] += val
            row_means[y] += r_sum / w
    row_means = [v * inv_n for v in row_means]
    col_means = [v * inv_n / h for v in col_means]

    top = 0
    while top < h - 1 and row_means[top] < dark_thresh:
        top += 1
    bottom = h - 1
    while bottom > top and row_means[bottom] < dark_thresh:
        bottom -= 1
    left = 0
    while left < w - 1 and col_means[left] < dark_thresh:
        left += 1
    right = w - 1
    while right > left and col_means[right] < dark_thresh:
        right -= 1

    cw = (right - left + 1) / w
    ch = (bottom - top + 1) / h
    # Only report black bars if >= 5% trimmed and at least 45% area remains
    if cw < 0.45 or ch < 0.45:
        return None
    if cw >= 0.95 and ch >= 0.95:
        return None
    return {
        "x": round(left / w, 4),
        "y": round(top / h, 4),
        "w": round(cw, 4),
        "h": round(ch, 4),
    }


def _extract_raw_burst(video_path: str, start_s: float, dur_s: float = 2.2) -> list[bytes]:
    p = Path(video_path or "")
    if not p.exists() or not p.is_file():
        return []
    threads = max(1, min(2, safe_cpu_threads("eco")))
    frame_bytes = SRC_W * SRC_H
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-loglevel",
        "error",
        "-threads",
        str(threads),
        "-ss",
        f"{max(0.0, start_s):.3f}",
        "-t",
        f"{max(0.8, dur_s):.3f}",
        "-i",
        str(p),
        "-vf",
        f"fps=2.5,scale={SRC_W}:{SRC_H}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-",
    ]
    out: list[bytes] = []
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            **low_priority_popen_kwargs(),
        )
        try:
            raw, _ = proc.communicate(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            return []
        if not raw:
            return []
        cnt = min(6, len(raw) // frame_bytes)
        for i in range(cnt):
            out.append(raw[i * frame_bytes : (i + 1) * frame_bytes])
    except (OSError, subprocess.SubprocessError):
        return []
    return out


def analyze_video_quality(
    video_path: str,
    duration: float = 0.0,
    width: int = 0,
    height: int = 0,
    fps: float = 25.0,
) -> dict[str, Any]:
    """Run fast Video Quality Traffic-Light check for amateur handball footage."""
    dur = max(0.0, float(duration or 0.0))
    bursts: list[list[bytes]] = []
    if dur >= 8.0:
        bursts.append(_extract_raw_burst(video_path, dur * 0.15, 2.2))
        bursts.append(_extract_raw_burst(video_path, dur * 0.50, 2.2))
    else:
        bursts.append(_extract_raw_burst(video_path, 0.0, min(3.0, max(1.0, dur or 2.5))))

    all_raw = [fr for b in bursts for fr in b]
    if len(all_raw) < 2:
        return {
            "level": "medium",
            "score": 55,
            "brightness": 0.0,
            "contrast": 0.0,
            "flicker": 0.0,
            "noise": 0.0,
            "shake_px": 0.0,
            "has_black_bars": False,
            "active_crop": None,
            "suggested_camera_angle": "auto",
            "auto_fixes": ["Licht-/Flimmer-Ausgleich aktiv", "Wackel-Ausgleich aktiv"],
            "issues": ["Zu wenige Frames für vollständige Qualitätsmessung"],
            "summary_de": "Qualität konnte nur grob geprüft werden – automatischer Ausgleich ist aktiv.",
        }

    active_crop = detect_active_crop(all_raw, SRC_W, SRC_H)
    lut = build_crop_lut(active_crop, OUT_W, OUT_H, SRC_W, SRC_H) if active_crop else None
    if lut is None:
        # Default stride-2 sampling
        lut = [((ry * 2) * SRC_W + (rx * 2)) for ry in range(OUT_H) for rx in range(OUT_W)]

    brightness_vals: list[float] = []
    contrast_vals: list[float] = []
    flicker_vals: list[float] = []
    shake_vals: list[float] = []
    noise_vals: list[float] = []

    for burst in bursts:
        if len(burst) < 2:
            continue
        sampled_raw: list[list[int]] = []
        norm_frames: list[list[float]] = []
        prev_mu: Optional[float] = None
        for bfr in burst:
            sfr = [bfr[idx] if idx >= 0 else 0 for idx in lut]
            sampled_raw.append(sfr)
            mu = sum(sfr) / len(sfr)
            var = sum((v - mu) * (v - mu) for v in sfr) / len(sfr)
            std = math.sqrt(var)
            brightness_vals.append(mu)
            contrast_vals.append(std)
            if prev_mu is not None:
                flicker_vals.append(abs(mu - prev_mu))
            prev_mu = mu
            norm_frames.append(normalize_frame_luma(sfr))

        for i in range(1, len(norm_frames)):
            dx, dy, mag = estimate_global_shift(norm_frames[i - 1], norm_frames[i], OUT_W, OUT_H)
            shake_vals.append(mag)
            _, ath = compensated_abs_diff(norm_frames[i - 1], norm_frames[i], dx, dy, OUT_W, OUT_H)
            noise_vals.append(max(0.0, (ath - 6.0) / 2.2))

    avg_bright = round(sum(brightness_vals) / max(1, len(brightness_vals)), 1)
    avg_contrast = round(sum(contrast_vals) / max(1, len(contrast_vals)), 1)
    avg_flicker = round(sum(flicker_vals) / max(1, len(flicker_vals)), 1)
    avg_shake = round(sum(shake_vals) / max(1, len(shake_vals)), 2)
    avg_noise = round(sum(noise_vals) / max(1, len(noise_vals)), 1)

    score = 100
    issues: list[str] = []
    auto_fixes: list[str] = []

    if width > 0 and height > 0 and min(width, height) < 480:
        score -= 18
        issues.append(f"Niedrige Auflösung ({width}×{height})")
    elif width > 0 and height > 0 and min(width, height) < 720:
        score -= 8

    if fps > 0 and fps < 20:
        score -= 12
        issues.append(f"Niedrige Bildrate ({fps:.0f} fps)")

    if avg_bright < 52 or avg_bright > 212:
        score -= 18
        issues.append("Sehr dunkle oder überbelichtete Halle")
        auto_fixes.append("Licht-Ausgleich aktiv")
    elif avg_bright < 78 or avg_bright > 190:
        score -= 8
        auto_fixes.append("Licht-Ausgleich aktiv")

    if avg_contrast < 24:
        score -= 12
        issues.append("Flauer Kontrast / Gegenlicht")
        if "Licht-Ausgleich aktiv" not in auto_fixes:
            auto_fixes.append("Kontrast-Normalisierung aktiv")

    if avg_flicker >= 8.0:
        score -= 15
        issues.append("Starkes Hallen-/LED-Flimmern")
        auto_fixes.append("Flimmer-Filter aktiv")
    elif avg_flicker >= 3.5:
        score -= 6
        auto_fixes.append("Flimmer-Filter aktiv")

    if avg_shake >= 3.2:
        score -= 28
        issues.append("Sehr unruhige / stark verwackelte Kamera")
        auto_fixes.append("Wackel-Ausgleich aktiv")
    elif avg_shake >= 1.5:
        score -= 14
        issues.append("Leichte Kamerawackler / Schwenks")
        auto_fixes.append("Wackel-Ausgleich aktiv")

    if avg_noise >= 10.0:
        score -= 12
        issues.append("Starkes Bildrauschen / Kompression")
        auto_fixes.append("Adaptive Rausch-Schwelle aktiv")

    if active_crop:
        auto_fixes.append("Schwarze Ränder ausgeblendet")

    if not auto_fixes:
        auto_fixes.append("Stabile Aufnahme – optimale Bedingungen")

    score = max(0, min(100, int(round(score))))
    if score >= 72:
        level = "good"
        summary_de = "Sehr gute Bildqualität – hohe Erkennungsrate für Spielzüge & Audio."
    elif score >= 45:
        level = "medium"
        summary_de = f"Amateur-Qualität erkannt – DAVID aktiviert automatisch: {', '.join(auto_fixes)}."
    else:
        level = "poor"
        summary_de = "Stark verwackelt oder sehr dunkel – Audio-Pfiffe & 1-Klick-Tagging sind hier zuverlässiger als Mustererkennung."

    suggested_angle = "handheld" if avg_shake >= 1.5 else "auto"

    return {
        "level": level,
        "score": score,
        "brightness": avg_bright,
        "contrast": avg_contrast,
        "flicker": avg_flicker,
        "noise": avg_noise,
        "shake_px": avg_shake,
        "has_black_bars": bool(active_crop),
        "active_crop": active_crop,
        "suggested_camera_angle": suggested_angle,
        "auto_fixes": auto_fixes,
        "issues": issues,
        "summary_de": summary_de,
    }


def analyze_and_store_video_quality(video_id: int) -> Optional[dict[str, Any]]:
    """Compute video quality metrics outside DB locks and store in videos.quality_json."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, file_path, duration, width, height, fps, camera_angle FROM videos WHERE id = ?",
            (int(video_id),),
        ).fetchone()
    if not row:
        return None
    fp = str(row["file_path"] or "")
    if not fp or not Path(fp).exists():
        return None

    quality = analyze_video_quality(
        fp,
        duration=float(row["duration"] or 0.0),
        width=int(row["width"] or 0),
        height=int(row["height"] or 0),
        fps=float(row["fps"] or 25.0),
    )

    with get_db() as conn:
        conn.execute(
            "UPDATE videos SET quality_json = ? WHERE id = ?",
            (safe_json_dumps(quality), int(video_id)),
        )
    return quality


def analyze_video_quality_async(video_id: int) -> None:
    """Run video quality check silently in a daemon thread."""
    def _worker() -> None:
        try:
            analyze_and_store_video_quality(video_id)
        except Exception:
            pass

    threading.Thread(target=_worker, name=f"david-quality-{video_id}", daemon=True).start()
