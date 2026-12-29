"""Zero-AI multi-factor handball play & setup (preparation) pattern recognition.

Uses ONLY Python stdlib + FFmpeg rawvideo grayscale pipes (no numpy/cv2/ML deps).
CPU-friendly via low_priority_popen_kwargs() and safe_cpu_threads('eco').

Factors considered:
  1. Spatial-temporal motion energy grid (6x4 zones across time slices)
  2. Spatial-temporal occupancy/re-positioning grid (frame - window background mean)
     -> captures slow player repositioning / "Umbau" before play execution
  3. Center-of-mass trajectory (cx, cy) and directional flow (dx, dy)
  4. Spatial spread (std_x, std_y) — narrow/central vs. wide wing setup
  5. Tempo / intensity curve (relative energy per slice, peak timing, early ratio)
  6. Horizontal mirror-invariance — recognizes plays across 1st & 2nd half side-switch
  7. Context & feedback — defense system, duration, team/opponent scope,
     multi-prototype matching (variations), hard-negative exemplars & confusion penalties.
"""

from __future__ import annotations

import math
import subprocess
import threading
from collections import defaultdict
from pathlib import Path
from typing import Any, Optional, Tuple

from .analyzer import low_priority_popen_kwargs, safe_cpu_threads
from .db import get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .video_quality import (
    build_crop_lut,
    build_homography_lut,
    compensated_abs_diff,
    estimate_global_shift,
    normalize_calibration,
    normalize_camera_angle,
    normalize_frame_luma,
)

FRAME_W = 120
FRAME_H = 68
GRID_COLS = 6
GRID_ROWS = 4
GRID_CELLS = GRID_COLS * GRID_ROWS  # 24

# Precomputed pixel -> cell mapping using stride 2 (60x34 effective samples = 2040/frame)
_SAMPLE_STEP = 2
_EFF_W = FRAME_W // _SAMPLE_STEP  # 60
_EFF_H = FRAME_H // _SAMPLE_STEP  # 34
_EFF_COUNT = _EFF_W * _EFF_H
_SAMPLE_OFFSETS: list[int] = []
_SAMPLE_CELLS: list[int] = []
_CELL_X: list[float] = []
_CELL_Y: list[float] = []

for _ry in range(_EFF_H):
    _py = _ry * _SAMPLE_STEP
    _grow = min(GRID_ROWS - 1, (_ry * GRID_ROWS) // _EFF_H)
    for _rx in range(_EFF_W):
        _px = _rx * _SAMPLE_STEP
        _gcol = min(GRID_COLS - 1, (_rx * GRID_COLS) // _EFF_W)
        _SAMPLE_OFFSETS.append(_py * FRAME_W + _px)
        _SAMPLE_CELLS.append(_grow * GRID_COLS + _gcol)

for _gr in range(GRID_ROWS):
    for _gc in range(GRID_COLS):
        _CELL_X.append((_gc + 0.5) / GRID_COLS)
        _CELL_Y.append((_gr + 0.5) / GRID_ROWS)

_MIRROR_CELL_MAP = [
    (_r * GRID_COLS + (GRID_COLS - 1 - _c))
    for _r in range(GRID_ROWS)
    for _c in range(GRID_COLS)
]

_MOTION_NOISE_THRESH = 10
_OCC_NOISE_THRESH = 8
_LEARN_LOCK = threading.Lock()


def normalize_side(side: Optional[str]) -> str:
    val = str(side or "own").strip().lower()
    if val in ("opponent", "gegner", "opp"):
        return "opponent"
    return "own"


def make_scope_key(team_id: int, side: str, opponent_name: str = "") -> str:
    s = normalize_side(side)
    opp = str(opponent_name or "").strip().lower()
    if s == "opponent" and opp:
        return f"t{int(team_id)}:opponent:{opp}"
    return f"t{int(team_id)}:{s}"


def compute_setup_window(start_s: float, end_s: float, video_duration: float = 0.0) -> Tuple[float, float]:
    """Return the setup/preparation sub-window at the beginning of a play or window."""
    s = max(0.0, float(start_s))
    e = max(s + 0.6, float(end_s))
    dur = e - s
    if dur <= 4.8:
        out_e = e
    else:
        setup_dur = min(4.5, max(2.2, dur * 0.42))
        out_e = s + setup_dur
    if video_duration and video_duration > 0.5:
        out_e = min(float(video_duration), out_e)
        s = min(s, max(0.0, out_e - 0.6))
    return (round(s, 2), round(out_e, 2))


def _l2_normalize(vec: list[float]) -> list[float]:
    norm_sq = sum(v * v for v in vec)
    if norm_sq <= 1e-12:
        return [0.0 for _ in vec]
    inv = 1.0 / math.sqrt(norm_sq)
    return [round(v * inv, 5) for v in vec]


def _cosine_sim(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b):
        dot += x * y
        na += x * x
        nb += y * y
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return max(0.0, min(1.0, dot / math.sqrt(na * nb)))


def _resample_slices(items: list[Any], target_n: int) -> list[Any]:
    if not items or target_n <= 0:
        return []
    n = len(items)
    if n == target_n:
        return items
    out: list[Any] = []
    for i in range(target_n):
        idx = min(n - 1, int(round(i * (n - 1) / max(1, target_n - 1)))) if target_n > 1 else 0
        out.append(items[idx])
    return out


def _row_val(row: Any, key: str, default: Any = None) -> Any:
    try:
        if key in row.keys():
            val = row[key]
            return default if val is None else val
    except Exception:
        pass
    return default


def _video_extract_opts(video: Any) -> Tuple[Optional[dict[str, Any]], Optional[dict[str, float]], str]:
    """Read (calibration, active_crop, camera_angle) from a video DB row."""
    calib = normalize_calibration(_row_val(video, "court_calibration_json", ""))
    quality = safe_json_loads(_row_val(video, "quality_json", "{}"), {})
    active_crop = quality.get("active_crop") if isinstance(quality, dict) else None
    if not isinstance(active_crop, dict):
        active_crop = None
    angle = normalize_camera_angle(_row_val(video, "camera_angle", "auto"))
    return (calib, active_crop, angle)


def _extract_gray_frames(
    video_path: str,
    start_s: float,
    duration_s: float,
    calibration: Optional[dict[str, Any]] = None,
    active_crop: Optional[dict[str, float]] = None,
) -> Tuple[list[list[int]], bool, bool]:
    """Decode low-res grayscale sampled frames via FFmpeg pipe.

    Applies 4-point homography LUT if calibrated, otherwise active-crop LUT (strips black bars),
    otherwise standard stride-2 sampling. Returns (frames, used_calibration, used_crop).
    """
    p = Path(video_path or "")
    if not p.exists() or not p.is_file():
        return ([], False, False)
    dur = max(0.8, min(35.0, float(duration_s)))
    start = max(0.0, float(start_s))
    fps = max(1.4, min(2.5, 40.0 / dur))
    max_frames = 45
    threads = max(1, min(2, safe_cpu_threads("eco")))

    lut: Optional[list[int]] = None
    used_calib = False
    used_crop = False
    if calibration and calibration.get("points"):
        lut = build_homography_lut(calibration["points"], _EFF_W, _EFF_H, FRAME_W, FRAME_H)
        if lut:
            used_calib = True
    if lut is None and active_crop:
        lut = build_crop_lut(active_crop, _EFF_W, _EFF_H, FRAME_W, FRAME_H)
        used_crop = True
    if lut is None:
        lut = _SAMPLE_OFFSETS

    cmd = [
        "ffmpeg",
        "-nostdin",
        "-loglevel",
        "error",
        "-threads",
        str(threads),
        "-ss",
        f"{start:.3f}",
        "-t",
        f"{dur:.3f}",
        "-i",
        str(p),
        "-vf",
        f"fps={fps:.2f},scale={FRAME_W}:{FRAME_H}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-",
    ]
    frame_bytes = FRAME_W * FRAME_H
    frames: list[list[int]] = []
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            **low_priority_popen_kwargs(),
        )
        try:
            raw, _ = proc.communicate(timeout=14)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            return ([], used_calib, used_crop)
        if not raw:
            return ([], used_calib, used_crop)
        total_frames = min(max_frames, len(raw) // frame_bytes)
        for fi in range(total_frames):
            base = fi * frame_bytes
            frames.append([raw[base + off] if off >= 0 else 0 for off in lut])
    except (OSError, subprocess.SubprocessError):
        return ([], used_calib, used_crop)
    return (frames, used_calib, used_crop)


def _grid_stats(grid: list[float]) -> Tuple[float, float, float, float, float]:
    """Return (cx, cy, std_x, std_y, total_energy) for a 6x4 energy grid."""
    total = sum(grid)
    if total <= 1e-9:
        return (0.5, 0.5, 0.25, 0.25, 0.0)
    cx = sum(grid[i] * _CELL_X[i] for i in range(GRID_CELLS)) / total
    cy = sum(grid[i] * _CELL_Y[i] for i in range(GRID_CELLS)) / total
    var_x = sum(grid[i] * ((_CELL_X[i] - cx) ** 2) for i in range(GRID_CELLS)) / total
    var_y = sum(grid[i] * ((_CELL_Y[i] - cy) ** 2) for i in range(GRID_CELLS)) / total
    return (cx, cy, math.sqrt(max(0.0, var_x)), math.sqrt(max(0.0, var_y)), total)


def extract_window_signature(
    video_path: str,
    start_s: float,
    end_s: float,
    phase: str = "full",
    calibration: Optional[dict[str, Any]] = None,
    active_crop: Optional[dict[str, float]] = None,
) -> Optional[dict[str, Any]]:
    """Extract robust multi-factor motion & repositioning signature from a video time window.

    Includes:
      - 4-point homography top-down warp (if calibrated) or black-bar crop
      - Per-frame brightness/contrast normalization (neutralizes 50Hz hall flicker)
      - Global motion compensation (dx, dy) + pan-gate weighting (handles shaky handheld video)
      - Adaptive noise-floor thresholding
    """
    ph = "setup" if str(phase or "full").lower() == "setup" else "full"
    s = max(0.0, float(start_s))
    e = max(s + 0.6, float(end_s))
    dur = e - s
    n_slices = 4 if ph == "setup" else 6

    raw_frames, used_calib, used_crop = _extract_gray_frames(
        video_path, s, dur, calibration=calibration, active_crop=active_crop
    )
    if len(raw_frames) < 3:
        return None

    n_frames = len(raw_frames)
    # 0. Per-frame luma/contrast normalization (eliminates hall LED flicker & exposure jumps)
    frames = [normalize_frame_luma(fr) for fr in raw_frames]

    # 1. Background mean across normalized frames -> isolates moving/repositioning players ("Umbau")
    bg_mean = [0.0] * _EFF_COUNT
    inv_nf = 1.0 / n_frames
    for fr in frames:
        for idx in range(_EFF_COUNT):
            bg_mean[idx] += fr[idx]
    for idx in range(_EFF_COUNT):
        bg_mean[idx] *= inv_nf

    # 2. Shift-compensated motion energy grid & normalized occupancy/repositioning grid
    frame_motion_grids: list[list[float]] = []
    frame_occ_grids: list[list[float]] = []
    shakes: list[float] = []
    thresholds: list[float] = []
    pan_gated_frames = 0

    for fi in range(n_frames):
        m_grid = [0.0] * GRID_CELLS
        o_grid = [0.0] * GRID_CELLS
        fr = frames[fi]

        if fi > 0:
            prev = frames[fi - 1]
            dx, dy, shift_mag = estimate_global_shift(prev, fr, _EFF_W, _EFF_H, max_dx=6, max_dy=4)
            shakes.append(shift_mag)
            diffs, ath = compensated_abs_diff(prev, fr, dx, dy, _EFF_W, _EFF_H)
            thresholds.append(ath)
            # Down-weight extreme whip-pans so they don't dominate the play signature
            pan_weight = 0.25 if shift_mag > 5.2 else 1.0
            if pan_weight < 1.0:
                pan_gated_frames += 1
            for idx in range(_EFF_COUNT):
                dm = diffs[idx]
                if dm > ath:
                    m_grid[_SAMPLE_CELLS[idx]] += dm * pan_weight
        else:
            ath = float(_MOTION_NOISE_THRESH)

        occ_thresh = max(float(_OCC_NOISE_THRESH), ath * 0.72)
        for idx in range(_EFF_COUNT):
            do = abs(fr[idx] - bg_mean[idx])
            if do > occ_thresh:
                o_grid[_SAMPLE_CELLS[idx]] += do

        frame_motion_grids.append(m_grid)
        frame_occ_grids.append(o_grid)

    avg_shake = round(sum(shakes) / max(1, len(shakes)), 2)
    avg_thresh = round(sum(thresholds) / max(1, len(thresholds)), 1)

    # 3. Bucket into n_slices temporal segments
    motion_slices: list[list[float]] = []
    occupancy_slices: list[list[float]] = []
    trajectory: list[list[float]] = []
    raw_energies: list[float] = []

    for sl in range(n_slices):
        f0 = (sl * n_frames) // n_slices
        f1 = ((sl + 1) * n_frames) // n_slices
        if f1 <= f0:
            f0 = min(n_frames - 1, f0)
            f1 = f0 + 1

        m_acc = [0.0] * GRID_CELLS
        o_acc = [0.0] * GRID_CELLS
        for fi in range(f0, f1):
            mg = frame_motion_grids[fi]
            og = frame_occ_grids[fi]
            for c in range(GRID_CELLS):
                m_acc[c] += mg[c]
                o_acc[c] += og[c]

        # Blend motion + occupancy for stable centroid/spread (works even during slow Umbau)
        combined = [m_acc[c] * 0.65 + o_acc[c] * 0.35 for c in range(GRID_CELLS)]
        cx, cy, sx, sy, e_m = _grid_stats(combined)
        _, _, _, _, raw_m = _grid_stats(m_acc)
        raw_energies.append(raw_m if raw_m > 0 else e_m)

        motion_slices.append(_l2_normalize(m_acc))
        occupancy_slices.append(_l2_normalize(o_acc))
        trajectory.append([round(cx, 4), round(cy, 4), round(sx, 4), round(sy, 4)])

    # 4. Directional flow between consecutive slices
    flow: list[list[float]] = []
    for sl in range(1, n_slices):
        dx = trajectory[sl][0] - trajectory[sl - 1][0]
        dy = trajectory[sl][1] - trajectory[sl - 1][1]
        flow.append([round(dx, 4), round(dy, 4)])

    # 5. Tempo / intensity curve
    total_e = sum(raw_energies)
    if total_e > 1e-9:
        tempo_curve = [round(v / total_e, 4) for v in raw_energies]
        peak_idx = max(range(n_slices), key=lambda i: tempo_curve[i])
        peak_pos = round(peak_idx / max(1, n_slices - 1), 3)
        half = max(1, n_slices // 2)
        early_ratio = round(sum(tempo_curve[:half]), 3)
    else:
        tempo_curve = [round(1.0 / n_slices, 4)] * n_slices
        peak_pos = 0.5
        early_ratio = 0.5

    avg_cx = sum(t[0] for t in trajectory) / len(trajectory)
    if avg_cx < 0.44:
        dominant_side = "left"
    elif avg_cx > 0.56:
        dominant_side = "right"
    else:
        dominant_side = "center"

    # Global mean occupancy/motion check
    motion_total = sum(sum(g) for g in frame_motion_grids)
    occ_total = sum(sum(g) for g in frame_occ_grids)
    if motion_total < 50.0 and occ_total < 50.0:
        # Essentially frozen frame — still return a flat signature so caller knows
        pass

    return {
        "phase": ph,
        "n_slices": n_slices,
        "motion_slices": motion_slices,
        "occupancy_slices": occupancy_slices,
        "trajectory": trajectory,
        "flow": flow,
        "tempo_curve": tempo_curve,
        "peak_pos": peak_pos,
        "early_ratio": early_ratio,
        "dominant_side": dominant_side,
        "duration_s": round(dur, 2),
        "frame_count": n_frames,
        "calibrated": bool(used_calib),
        "active_crop_used": bool(used_crop),
        "light_normalized": True,
        "avg_shake": avg_shake,
        "adaptive_thresh": avg_thresh,
        "pan_gated_frames": pan_gated_frames,
    }


def mirror_signature(sig: dict[str, Any]) -> dict[str, Any]:
    """Horizontally mirror a signature so 1st & 2nd half side-switches match."""
    dom = sig.get("dominant_side", "center")
    dom_m = "right" if dom == "left" else ("left" if dom == "right" else "center")
    return {
        **sig,
        "motion_slices": [[g[_MIRROR_CELL_MAP[i]] for i in range(GRID_CELLS)] for g in sig.get("motion_slices", [])],
        "occupancy_slices": [[g[_MIRROR_CELL_MAP[i]] for i in range(GRID_CELLS)] for g in sig.get("occupancy_slices", [])],
        "trajectory": [[round(1.0 - t[0], 4), t[1], t[2], t[3]] for t in sig.get("trajectory", [])],
        "flow": [[round(-f[0], 4), f[1]] for f in sig.get("flow", [])],
        "dominant_side": dom_m,
    }


def _zone_label_x(cx: float) -> str:
    if cx < 0.28:
        return "links außen"
    if cx < 0.44:
        return "halblinks"
    if cx <= 0.56:
        return "Mitte"
    if cx <= 0.72:
        return "halbrechts"
    return "rechts außen"


def describe_setup_motion(sig: Optional[dict[str, Any]]) -> str:
    """Turn a setup/preparation signature into a short readable German coaching cue."""
    if not sig or not sig.get("trajectory"):
        return ""
    traj = sig["trajectory"]
    start_x, start_y, start_sx, _ = traj[0]
    end_x, end_y, end_sx, _ = traj[-1]
    dx = end_x - start_x
    dy = end_y - start_y

    parts = [f"Auftakt {_zone_label_x(start_x)}"]
    if abs(dx) >= 0.09:
        target = _zone_label_x(end_x)
        parts.append(f"→ Verlagerung {target}")
    elif abs(dy) >= 0.09:
        parts.append("→ Vorstoß in die Tiefe" if dy > 0 else "→ Rückraum zieht hoch")

    avg_sx = (start_sx + end_sx) * 0.5
    if avg_sx < 0.20:
        parts.append("kompakt/eng")
    elif avg_sx > 0.30:
        parts.append("breit aufgefächert")

    early = float(sig.get("early_ratio", 0.5))
    if early >= 0.58:
        parts.append("hohes Anfangstempo")
    elif early <= 0.42:
        parts.append("ruhiger Umbau")

    return " • ".join(parts)


def _compare_pair(q: dict[str, Any], p: dict[str, Any]) -> Tuple[float, dict[str, float]]:
    """Compare two aligned signatures and return (weighted_score, per_factor_scores)."""
    q_m = q.get("motion_slices") or []
    p_m = p.get("motion_slices") or []
    if not q_m or not p_m:
        return (0.0, {})

    n = min(len(q_m), len(p_m))
    q_m_a = _resample_slices(q_m, n)
    p_m_a = _resample_slices(p_m, n)
    q_o_a = _resample_slices(q.get("occupancy_slices") or q_m, n)
    p_o_a = _resample_slices(p.get("occupancy_slices") or p_m, n)
    q_t_a = _resample_slices(q.get("trajectory") or [], n)
    p_t_a = _resample_slices(p.get("trajectory") or [], n)
    q_tc_a = _resample_slices(q.get("tempo_curve") or [], n)
    p_tc_a = _resample_slices(p.get("tempo_curve") or [], n)

    sim_motion = sum(_cosine_sim(a, b) for a, b in zip(q_m_a, p_m_a)) / max(1, n)
    sim_occ = sum(_cosine_sim(a, b) for a, b in zip(q_o_a, p_o_a)) / max(1, n)

    # Trajectory (center-of-mass + directional flow)
    if q_t_a and p_t_a:
        pos_dists = [
            math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2)
            for a, b in zip(q_t_a, p_t_a)
        ]
        sim_pos = max(0.0, 1.0 - (sum(pos_dists) / len(pos_dists)) / 0.65)
        spread_diffs = [
            (abs(a[2] - b[2]) + abs(a[3] - b[3])) * 0.5
            for a, b in zip(q_t_a, p_t_a)
        ]
        sim_spread = max(0.0, 1.0 - (sum(spread_diffs) / len(spread_diffs)) / 0.25)
    else:
        sim_pos = 0.5
        sim_spread = 0.5

    q_f = q.get("flow") or []
    p_f = p.get("flow") or []
    if q_f and p_f:
        nf = min(len(q_f), len(p_f))
        q_fa = _resample_slices(q_f, nf)
        p_fa = _resample_slices(p_f, nf)
        flow_sims = []
        for a, b in zip(q_fa, p_fa):
            mag_a = math.sqrt(a[0] * a[0] + a[1] * a[1])
            mag_b = math.sqrt(b[0] * b[0] + b[1] * b[1])
            if mag_a < 0.025 and mag_b < 0.025:
                flow_sims.append(0.85)
            elif mag_a < 0.025 or mag_b < 0.025:
                flow_sims.append(0.35)
            else:
                cos_f = (a[0] * b[0] + a[1] * b[1]) / (mag_a * mag_b)
                flow_sims.append(max(0.0, min(1.0, (cos_f + 1.0) * 0.5)))
        sim_flow = sum(flow_sims) / len(flow_sims)
    else:
        sim_flow = 0.5

    sim_traj = 0.55 * sim_pos + 0.45 * sim_flow

    # Tempo curve & peak timing
    if q_tc_a and p_tc_a:
        tc_l1 = sum(abs(float(a) - float(b)) for a, b in zip(q_tc_a, p_tc_a))
        sim_curve = max(0.0, 1.0 - tc_l1 / 1.2)
    else:
        sim_curve = 0.5
    peak_diff = abs(float(q.get("peak_pos", 0.5)) - float(p.get("peak_pos", 0.5)))
    sim_peak = max(0.0, 1.0 - peak_diff)
    sim_tempo = 0.65 * sim_curve + 0.35 * sim_peak

    is_setup = q.get("phase") == "setup" or p.get("phase") == "setup"
    w_motion, w_occ, w_traj, w_spread, w_tempo = (
        (0.30, 0.30, 0.18, 0.12, 0.10) if is_setup else (0.36, 0.24, 0.18, 0.12, 0.10)
    )
    score = (
        w_motion * sim_motion
        + w_occ * sim_occ
        + w_traj * sim_traj
        + w_spread * sim_spread
        + w_tempo * sim_tempo
    )
    return (
        max(0.0, min(1.0, score)),
        {
            "motion": sim_motion,
            "occupancy": sim_occ,
            "trajectory": sim_traj,
            "spread": sim_spread,
            "tempo": sim_tempo,
        },
    )


def _compare_with_mirror(q: dict[str, Any], p: dict[str, Any]) -> Tuple[float, dict[str, float], bool]:
    s_norm, f_norm = _compare_pair(q, p)
    q_mir = mirror_signature(q)
    s_mir, f_mir = _compare_pair(q_mir, p)
    s_mir_adj = s_mir * 0.985
    if s_mir_adj > s_norm:
        return (s_mir_adj, f_mir, True)
    return (s_norm, f_norm, False)


def _save_signature_row(
    conn: Any,
    *,
    play_id: int,
    team_id: int,
    side: str,
    opponent_name: str,
    video_id: Optional[int],
    clip_id: Optional[int],
    phase: str,
    defense_system: str,
    sig: dict[str, Any],
    is_negative: int = 0,
    weight: float = 1.0,
    camera_angle: str = "auto",
    is_calibrated: bool = False,
    replace_clip_positive: bool = False,
) -> int:
    if replace_clip_positive and clip_id is not None and is_negative == 0:
        conn.execute(
            "DELETE FROM play_signatures WHERE clip_id = ? AND phase = ? AND is_negative = 0",
            (int(clip_id), phase),
        )
    cur = conn.execute(
        """
        INSERT INTO play_signatures
            (play_id, team_id, side, opponent_name, video_id, clip_id, phase,
             defense_system, duration_s, dominant_side, signature_json,
             is_negative, weight, camera_angle, is_calibrated, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            int(play_id),
            int(team_id),
            normalize_side(side),
            str(opponent_name or "").strip(),
            int(video_id) if video_id is not None else None,
            int(clip_id) if clip_id is not None else None,
            phase,
            str(defense_system or "").strip(),
            float(sig.get("duration_s", 0.0)),
            str(sig.get("dominant_side", "center")),
            safe_json_dumps(sig),
            1 if is_negative else 0,
            float(weight),
            normalize_camera_angle(camera_angle),
            1 if is_calibrated else 0,
            utc_now_iso(),
        ),
    )
    return int(cur.lastrowid)


def clear_clip_play_signatures(clip_id: int) -> None:
    """Remove positive learned signatures associated with a clip (e.g. play cleared)."""
    with get_db() as conn:
        conn.execute(
            "DELETE FROM play_signatures WHERE clip_id = ? AND is_negative = 0",
            (int(clip_id),),
        )


def learn_play_from_clip(video_id: int, clip_id: int, play_id: int) -> dict[str, Any]:
    """Extract and store BOTH setup and full signatures for a labeled clip.

    FFmpeg extraction happens OUTSIDE the SQLite transaction to avoid DB locks.
    """
    with get_db() as conn:
        video = conn.execute("SELECT * FROM videos WHERE id = ?", (int(video_id),)).fetchone()
        clip = conn.execute("SELECT * FROM clips WHERE id = ?", (int(clip_id),)).fetchone()
        play = conn.execute("SELECT * FROM plays WHERE id = ?", (int(play_id),)).fetchone()

    if not video or not clip or not play:
        return {"ok": False, "reason": "missing_entity"}

    file_path = str(video["file_path"] or "")
    if not file_path or not Path(file_path).exists():
        return {"ok": False, "reason": "video_offline"}

    start_s = float(clip["start_time"])
    end_s = float(clip["end_time"])
    vid_dur = float(video["duration"] or 0.0)
    setup_s, setup_e = compute_setup_window(start_s, end_s, vid_dur)
    calib, active_crop, cam_angle = _video_extract_opts(video)

    with _LEARN_LOCK:
        sig_full = extract_window_signature(
            file_path, start_s, end_s, phase="full", calibration=calib, active_crop=active_crop
        )
        sig_setup = extract_window_signature(
            file_path, setup_s, setup_e, phase="setup", calibration=calib, active_crop=active_crop
        )

    if not sig_full and not sig_setup:
        return {"ok": False, "reason": "no_frames"}

    play_side = normalize_side(play["side"] if "side" in play.keys() else "own")
    opp_name = str(
        (play["opponent_name"] if "opponent_name" in play.keys() else "")
        or (video["opponent"] or "")
    ).strip()
    if play_side == "own":
        opp_name = str(video["opponent"] or "").strip()
    defense_sys = str(clip["defense_system"] or "").strip()
    team_id = int(play["team_id"])

    saved_phases: list[str] = []
    with get_db() as conn:
        # Remove any stale positive signatures from a different play assigned previously to this clip
        conn.execute(
            "DELETE FROM play_signatures WHERE clip_id = ? AND is_negative = 0 AND play_id != ?",
            (int(clip_id), int(play_id)),
        )
        if sig_full:
            _save_signature_row(
                conn,
                play_id=int(play_id),
                team_id=team_id,
                side=play_side,
                opponent_name=opp_name,
                video_id=int(video_id),
                clip_id=int(clip_id),
                phase="full",
                defense_system=defense_sys,
                sig=sig_full,
                is_negative=0,
                weight=1.0,
                camera_angle=cam_angle,
                is_calibrated=bool(sig_full.get("calibrated")),
                replace_clip_positive=True,
            )
            saved_phases.append("full")
        if sig_setup:
            _save_signature_row(
                conn,
                play_id=int(play_id),
                team_id=team_id,
                side=play_side,
                opponent_name=opp_name,
                video_id=int(video_id),
                clip_id=int(clip_id),
                phase="setup",
                defense_system=defense_sys,
                sig=sig_setup,
                is_negative=0,
                weight=1.0,
                camera_angle=cam_angle,
                is_calibrated=bool(sig_setup.get("calibrated")),
                replace_clip_positive=True,
            )
            saved_phases.append("setup")

    return {
        "ok": True,
        "play_id": int(play_id),
        "clip_id": int(clip_id),
        "saved_phases": saved_phases,
        "auto_setup_cue": describe_setup_motion(sig_setup),
    }


def learn_play_from_clip_async(video_id: int, clip_id: int, play_id: int) -> None:
    """Run play signature learning on a daemon background thread."""
    def _worker() -> None:
        try:
            learn_play_from_clip(video_id, clip_id, play_id)
        except Exception:
            pass

    t = threading.Thread(target=_worker, name=f"david-learn-play-{clip_id}", daemon=True)
    t.start()


def record_play_feedback(
    *,
    video_id: int,
    start_time: float,
    end_time: float,
    suggested_play_id: int,
    accepted: bool,
    actual_play_id: Optional[int] = None,
    phase: str = "full",
    defense_system: str = "",
    clip_id: Optional[int] = None,
    opponent_name: str = "",
    apply_to_clip: bool = False,
) -> dict[str, Any]:
    """Learn from accepted (positive prototype) or rejected (hard-negative + confusion penalty) suggestion."""
    with get_db() as conn:
        video = conn.execute("SELECT * FROM videos WHERE id = ?", (int(video_id),)).fetchone()
        sug_play = conn.execute("SELECT * FROM plays WHERE id = ?", (int(suggested_play_id),)).fetchone()
        act_play = (
            conn.execute("SELECT * FROM plays WHERE id = ?", (int(actual_play_id),)).fetchone()
            if actual_play_id
            else None
        )

    if not video or not sug_play:
        return {"ok": False, "reason": "missing_entity"}

    ph = "setup" if str(phase or "full").lower() == "setup" else "full"
    file_path = str(video["file_path"] or "")
    vid_dur = float(video["duration"] or 0.0)
    s = max(0.0, float(start_time))
    e = max(s + 0.6, float(end_time))
    setup_s, setup_e = compute_setup_window(s, e, vid_dur)

    sig_target: Optional[dict[str, Any]] = None
    sig_full: Optional[dict[str, Any]] = None
    sig_setup: Optional[dict[str, Any]] = None
    calib, active_crop, cam_angle = _video_extract_opts(video)
    if file_path and Path(file_path).exists():
        with _LEARN_LOCK:
            if ph == "setup":
                sig_setup = extract_window_signature(
                    file_path, setup_s, setup_e, phase="setup", calibration=calib, active_crop=active_crop
                )
                sig_target = sig_setup
                if e - s > 4.6:
                    sig_full = extract_window_signature(
                        file_path, s, e, phase="full", calibration=calib, active_crop=active_crop
                    )
            else:
                sig_full = extract_window_signature(
                    file_path, s, e, phase="full", calibration=calib, active_crop=active_crop
                )
                sig_setup = extract_window_signature(
                    file_path, setup_s, setup_e, phase="setup", calibration=calib, active_crop=active_crop
                )
                sig_target = sig_full

    sug_side = normalize_side(sug_play["side"] if "side" in sug_play.keys() else "own")
    eff_opp = str(
        opponent_name
        or (sug_play["opponent_name"] if "opponent_name" in sug_play.keys() else "")
        or video["opponent"]
        or ""
    ).strip()
    team_id = int(sug_play["team_id"])
    scope_key = make_scope_key(team_id, sug_side, eff_opp)
    now = utc_now_iso()

    with get_db() as conn:
        if accepted:
            if sig_full:
                _save_signature_row(
                    conn,
                    play_id=int(suggested_play_id),
                    team_id=team_id,
                    side=sug_side,
                    opponent_name=eff_opp,
                    video_id=int(video_id),
                    clip_id=clip_id,
                    phase="full",
                    defense_system=defense_system,
                    sig=sig_full,
                    is_negative=0,
                    weight=1.2,
                    camera_angle=cam_angle,
                    is_calibrated=bool(sig_full.get("calibrated")),
                )
            if sig_setup:
                _save_signature_row(
                    conn,
                    play_id=int(suggested_play_id),
                    team_id=team_id,
                    side=sug_side,
                    opponent_name=eff_opp,
                    video_id=int(video_id),
                    clip_id=clip_id,
                    phase="setup",
                    defense_system=defense_system,
                    sig=sig_setup,
                    is_negative=0,
                    weight=1.2,
                    camera_angle=cam_angle,
                    is_calibrated=bool(sig_setup.get("calibrated")),
                )
            if apply_to_clip and clip_id:
                conn.execute(
                    "UPDATE clips SET play_id = ? WHERE id = ?",
                    (int(suggested_play_id), int(clip_id)),
                )
        else:
            # Record hard-negative exemplar so DAVID stops repeating this mistake
            if sig_target:
                _save_signature_row(
                    conn,
                    play_id=int(suggested_play_id),
                    team_id=team_id,
                    side=sug_side,
                    opponent_name=eff_opp,
                    video_id=int(video_id),
                    clip_id=None,
                    phase=ph,
                    defense_system=defense_system,
                    sig=sig_target,
                    is_negative=1,
                    weight=1.0,
                    camera_angle=cam_angle,
                    is_calibrated=bool(sig_target.get("calibrated")),
                )
            act_id_int = int(actual_play_id) if (act_play and int(actual_play_id) != int(suggested_play_id)) else 0
            conn.execute(
                """
                INSERT INTO play_confusion_penalties (scope_key, suggested_play_id, actual_play_id, count, updated_at)
                VALUES (?, ?, ?, 1, ?)
                ON CONFLICT(scope_key, suggested_play_id, actual_play_id)
                DO UPDATE SET count = count + 1, updated_at = excluded.updated_at
                """,
                (scope_key, int(suggested_play_id), act_id_int, now),
            )
            # If user specified the actual play, immediately learn a positive prototype for it too!
            if act_play and act_id_int > 0:
                act_side = normalize_side(act_play["side"] if "side" in act_play.keys() else "own")
                act_team = int(act_play["team_id"])
                if sig_setup:
                    _save_signature_row(
                        conn,
                        play_id=act_id_int,
                        team_id=act_team,
                        side=act_side,
                        opponent_name=eff_opp,
                        video_id=int(video_id),
                        clip_id=clip_id,
                        phase="setup",
                        defense_system=defense_system,
                        sig=sig_setup,
                        is_negative=0,
                        weight=1.15,
                        camera_angle=cam_angle,
                        is_calibrated=bool(sig_setup.get("calibrated")),
                    )
                if sig_full:
                    _save_signature_row(
                        conn,
                        play_id=act_id_int,
                        team_id=act_team,
                        side=act_side,
                        opponent_name=eff_opp,
                        video_id=int(video_id),
                        clip_id=clip_id,
                        phase="full",
                        defense_system=defense_system,
                        sig=sig_full,
                        is_negative=0,
                        weight=1.15,
                        camera_angle=cam_angle,
                        is_calibrated=bool(sig_full.get("calibrated")),
                    )

    return {
        "ok": True,
        "accepted": bool(accepted),
        "scope_key": scope_key,
        "suggested_play_id": int(suggested_play_id),
        "actual_play_id": int(actual_play_id) if actual_play_id else None,
        "signature_saved": bool(sig_target or sig_full or sig_setup),
    }


def _score_play_phase(
    q_sig: dict[str, Any],
    pos_rows: list[dict[str, Any]],
    neg_rows: list[dict[str, Any]],
    defense_system: str,
    play_defense_type: str,
    opp_norm: str,
    phase: str,
    q_camera_angle: str = "auto",
) -> Tuple[Optional[float], dict[str, Any]]:
    if not pos_rows:
        return (None, {})

    q_calib = bool(q_sig.get("calibrated"))
    q_angle = normalize_camera_angle(q_camera_angle)
    proto_scores: list[Tuple[float, dict[str, float], bool, bool, dict[str, Any]]] = []
    for row in pos_rows:
        p_sig = row["sig"]
        sim, factors, mirrored = _compare_with_mirror(q_sig, p_sig)
        row_opp = str(row.get("opponent_name") or "").strip().lower()
        row_w = float(row.get("weight", 1.0))
        is_opp_correction = bool(row.get("clip_id") is None and row_opp and row_w >= 1.1)
        # Never let an opponent-specific rejection/correction override a different opponent
        if is_opp_correction and opp_norm and row_opp != opp_norm:
            continue
        scope_matched = bool(opp_norm and row_opp and row_opp == opp_norm)
        # Prioritize exact team/opponent variations slightly
        if opp_norm:
            if scope_matched:
                sim *= 1.06
            elif row_opp:
                sim *= 0.94
        proto_scores.append((min(1.0, sim), factors, mirrored, scope_matched, row))

    if not proto_scores:
        return (None, {})

    proto_scores.sort(key=lambda x: x[0], reverse=True)
    top_n = proto_scores[:2]
    total_w = sum(float(x[4].get("weight", 1.0)) for x in top_n)
    base_score = sum(x[0] * float(x[4].get("weight", 1.0)) for x in top_n) / max(1e-6, total_w)

    best_sim, best_factors, best_mirrored, best_scope_matched, best_row = proto_scores[0]
    p_calib = bool(int(best_row.get("is_calibrated") or 0) or best_row["sig"].get("calibrated"))
    p_angle = normalize_camera_angle(best_row.get("camera_angle") or "auto")
    calib_matched = bool(q_calib and p_calib)
    angle_matched = False
    view_bonus = 0.0
    if calib_matched:
        view_bonus = 0.05
    elif q_angle != "auto" and p_angle != "auto":
        if q_angle == p_angle:
            view_bonus = 0.04
            angle_matched = True
        else:
            view_bonus = -0.03

    def_bonus = 0.0
    def_matched = False
    q_def = str(defense_system or "").strip().lower()
    if q_def:
        p_def = str(best_row.get("defense_system") or "").strip().lower()
        pl_def = str(play_defense_type or "").strip().lower()
        if (p_def and p_def == q_def) or (pl_def and pl_def == q_def):
            def_bonus = 0.06
            def_matched = True
        elif (p_def and p_def != q_def) and (pl_def and pl_def != q_def):
            def_bonus = -0.03

    dur_bonus = 0.0
    dur_matched = False
    if phase == "full":
        q_dur = float(q_sig.get("duration_s", 0.0))
        p_dur = float(best_row.get("duration_s", 0.0))
        if q_dur > 0.5 and p_dur > 0.5:
            ratio = min(q_dur, p_dur) / max(q_dur, p_dur)
            if ratio >= 0.65:
                dur_bonus = 0.04
                dur_matched = True

    neg_penalty = 0.0
    neg_hit = False
    for nrow in neg_rows:
        n_opp = str(nrow.get("opponent_name") or "").strip().lower()
        # Keep opponent-specific rejections scoped to that opponent so other teams aren't penalized
        if n_opp and opp_norm and n_opp != opp_norm:
            continue
        n_sim, _, _ = _compare_with_mirror(q_sig, nrow["sig"])
        # Apply stronger negative penalty when rejecting the same opponent's variation
        mult = 1.25 if (opp_norm and n_opp == opp_norm) else 0.75
        if n_sim > 0.65:
            pen = min(0.32, 0.34 * (n_sim - 0.55) * mult)
            if pen > neg_penalty:
                neg_penalty = pen
                neg_hit = True

    score = max(0.0, min(1.0, base_score + def_bonus + dur_bonus + view_bonus - neg_penalty))
    meta = {
        "best_sim": round(best_sim, 4),
        "factors": best_factors,
        "mirrored": best_mirrored,
        "scope_matched": best_scope_matched,
        "def_matched": def_matched,
        "dur_matched": dur_matched,
        "calib_matched": calib_matched,
        "angle_matched": angle_matched,
        "neg_hit": neg_hit,
        "neg_penalty": round(neg_penalty, 4),
        "best_sig": best_row["sig"],
    }
    return (score, meta)


def suggest_plays_for_window(
    *,
    video_id: int,
    start_time: float,
    end_time: float,
    mode: str = "setup",
    side: str = "all",
    opponent_name: str = "",
    defense_system: str = "",
    top_k: int = 3,
) -> dict[str, Any]:
    """Match a video window against learned play & setup signatures."""
    eff_mode = "setup" if str(mode or "setup").lower() == "setup" else "full"
    side_filter = str(side or "all").strip().lower()
    if side_filter not in ("own", "opponent", "all"):
        side_filter = "all"

    with get_db() as conn:
        video = conn.execute("SELECT * FROM videos WHERE id = ?", (int(video_id),)).fetchone()
        if not video:
            return {"ok": False, "error": "Video nicht gefunden.", "suggestions": [], "learned_play_count": 0}
        team_id = int(video["team_id"])
        file_path = str(video["file_path"] or "")
        vid_dur = float(video["duration"] or 0.0)
        eff_opp = str(opponent_name or video["opponent"] or "").strip()

        play_sql = "SELECT * FROM plays WHERE team_id = ?"
        play_params: list[Any] = [team_id]
        if side_filter in ("own", "opponent"):
            play_sql += " AND COALESCE(side, 'own') = ?"
            play_params.append(side_filter)
        play_rows = [dict(r) for r in conn.execute(play_sql, play_params).fetchall()]

        sig_rows = conn.execute(
            """
            SELECT * FROM play_signatures
            WHERE team_id = ?
            """,
            (team_id,),
        ).fetchall()

        penalty_rows = conn.execute(
            """
            SELECT scope_key, suggested_play_id, actual_play_id, count
            FROM play_confusion_penalties
            """
        ).fetchall()

    if not file_path or not Path(file_path).exists():
        return {
            "ok": False,
            "error": "Videodatei ist lokal nicht verfügbar (offline oder nur Statistik).",
            "suggestions": [],
            "learned_play_count": 0,
        }

    s = max(0.0, float(start_time))
    e = max(s + 0.6, float(end_time))
    setup_s, setup_e = compute_setup_window(s, e, vid_dur)
    calib, active_crop, q_cam_angle = _video_extract_opts(video)

    if eff_mode == "setup":
        win_s, win_e = (s, e) if (e - s) <= 4.8 else (setup_s, setup_e)
        q_setup = extract_window_signature(
            file_path, win_s, win_e, phase="setup", calibration=calib, active_crop=active_crop
        )
        q_full = None
    else:
        win_s, win_e = (s, e)
        q_full = extract_window_signature(
            file_path, s, e, phase="full", calibration=calib, active_crop=active_crop
        )
        q_setup = extract_window_signature(
            file_path, setup_s, setup_e, phase="setup", calibration=calib, active_crop=active_crop
        )

    if not q_setup and not q_full:
        return {
            "ok": False,
            "error": "Aus diesem Videoausschnitt konnten keine Frames gelesen werden.",
            "suggestions": [],
            "learned_play_count": 0,
        }

    # Index signatures by (play_id, phase, is_negative)
    pos_by_play: dict[Tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    neg_by_play: dict[Tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    sample_count_by_play: dict[int, int] = defaultdict(int)
    for sr in sig_rows:
        sig_obj = safe_json_loads(sr["signature_json"], None)
        if not sig_obj:
            continue
        item = dict(sr)
        item["sig"] = sig_obj
        key = (int(sr["play_id"]), str(sr["phase"]))
        if int(sr["is_negative"]):
            neg_by_play[key].append(item)
        else:
            pos_by_play[key].append(item)
            if str(sr["phase"]) == "full" or not pos_by_play.get((int(sr["play_id"]), "full")):
                sample_count_by_play[int(sr["play_id"])] += 1

    # Index confusion penalties by scope
    opp_norm = eff_opp.lower()
    pen_count_by_play: dict[Tuple[str, int], int] = defaultdict(int)
    redirect_boosts: dict[Tuple[str, int, int], int] = defaultdict(int)
    for pr in penalty_rows:
        sc = str(pr["scope_key"])
        spid = int(pr["suggested_play_id"])
        apid = int(pr["actual_play_id"] or 0)
        cnt = int(pr["count"] or 0)
        pen_count_by_play[(sc, spid)] += cnt
        if apid > 0:
            redirect_boosts[(sc, spid, apid)] += cnt

    raw_scored: list[dict[str, Any]] = []
    learned_play_ids: set[int] = set()

    for pl in play_rows:
        pid = int(pl["id"])
        pl_side = normalize_side(pl.get("side"))
        pl_opp = str(pl.get("opponent_name") or "").strip()
        pl_def = str(pl.get("defense_type") or "").strip()

        has_setup_pos = bool(pos_by_play.get((pid, "setup")))
        has_full_pos = bool(pos_by_play.get((pid, "full")))
        if not has_setup_pos and not has_full_pos:
            continue
        learned_play_ids.add(pid)

        setup_score, setup_meta = (
            _score_play_phase(
                q_setup,
                pos_by_play.get((pid, "setup"), []),
                neg_by_play.get((pid, "setup"), []),
                defense_system,
                pl_def,
                opp_norm,
                "setup",
                q_camera_angle=q_cam_angle,
            )
            if q_setup
            else (None, {})
        )
        full_score, full_meta = (
            _score_play_phase(
                q_full,
                pos_by_play.get((pid, "full"), []),
                neg_by_play.get((pid, "full"), []),
                defense_system,
                pl_def,
                opp_norm,
                "full",
                q_camera_angle=q_cam_angle,
            )
            if q_full
            else (None, {})
        )

        if eff_mode == "setup":
            if setup_score is not None:
                final_score = setup_score
                meta = setup_meta
            else:
                continue
        else:
            if full_score is not None and setup_score is not None:
                final_score = 0.70 * full_score + 0.30 * setup_score
                meta = full_meta
            elif full_score is not None:
                final_score = full_score
                meta = full_meta
            elif setup_score is not None:
                final_score = setup_score * 0.90
                meta = setup_meta
            else:
                continue

        # Team/opponent scoped confusion penalty
        scope_key = make_scope_key(team_id, pl_side, eff_opp if pl_side == "opponent" else "")
        conf_cnt = pen_count_by_play.get((scope_key, pid), 0)
        conf_penalty = min(0.24, 0.06 * conf_cnt) if conf_cnt > 0 else 0.0
        final_score = max(0.0, min(1.0, final_score - conf_penalty))

        # Matched factor chips for transparent UI
        factors = meta.get("factors") or {}
        factor_labels: list[str] = []
        if factors.get("motion", 0.0) >= 0.62:
            factor_labels.append("Bewegungsmuster")
        if factors.get("occupancy", 0.0) >= 0.62:
            factor_labels.append("Umbau-Aufstellung")
        if factors.get("trajectory", 0.0) >= 0.65:
            factor_labels.append("Laufweg/Verlagerung")
        if factors.get("spread", 0.0) >= 0.68:
            factor_labels.append("Raumaufteilung")
        if factors.get("tempo", 0.0) >= 0.65:
            factor_labels.append("Tempo-Kurve")
        if meta.get("def_matched"):
            factor_labels.append(f"{defense_system}-Abwehr")
        if meta.get("dur_matched"):
            factor_labels.append("Dauer")
        if meta.get("calib_matched"):
            factor_labels.append("4-Punkt-Spielfeld")
        elif meta.get("angle_matched"):
            factor_labels.append("gleiche Perspektive")
        if meta.get("mirrored"):
            factor_labels.append("gespiegelt (Seitenwechsel)")
        if meta.get("scope_matched") and eff_opp:
            factor_labels.append(f"Variante {eff_opp}")
        if not factor_labels:
            factor_labels.append("Grundmuster")

        best_setup_rows = pos_by_play.get((pid, "setup"), [])
        auto_cue = describe_setup_motion(best_setup_rows[-1]["sig"]) if best_setup_rows else ""

        raw_scored.append(
            {
                "play_id": pid,
                "name": pl["name"],
                "side": pl_side,
                "opponent_name": pl_opp,
                "category": pl.get("category") or "angriff",
                "defense_type": pl_def,
                "setup_cue": str(pl.get("setup_cue") or "").strip(),
                "auto_cue": auto_cue,
                "raw_score": final_score,
                "confidence_pct": max(1, min(99, int(round(final_score * 100)))),
                "matched_factors": factor_labels,
                "mirrored": bool(meta.get("mirrored")),
                "scope_matched": bool(meta.get("scope_matched")),
                "scope_key": scope_key,
                "penalty_applied": round(conf_penalty + float(meta.get("neg_penalty", 0.0)), 3),
                "sample_count": max(
                    len(pos_by_play.get((pid, "full"), [])),
                    len(pos_by_play.get((pid, "setup"), [])),
                ),
            }
        )

    # Apply redirect boosts when a frequently misclassified play is competing with the user's preferred correction
    if raw_scored:
        raw_scored.sort(key=lambda x: x["raw_score"], reverse=True)
        top_candidate = raw_scored[0]
        if top_candidate["raw_score"] >= 0.45:
            top_pid = top_candidate["play_id"]
            top_scope = top_candidate["scope_key"]
            for item in raw_scored[1:]:
                rcnt = redirect_boosts.get((top_scope, top_pid, item["play_id"]), 0)
                if rcnt > 0:
                    boost = min(0.14, 0.05 * rcnt)
                    item["raw_score"] = min(0.99, item["raw_score"] + boost)
                    item["confidence_pct"] = max(1, min(99, int(round(item["raw_score"] * 100))))
                    if "Korrektur-Lernen" not in item["matched_factors"]:
                        item["matched_factors"].append("Korrektur-Lernen")
        raw_scored.sort(key=lambda x: x["raw_score"], reverse=True)

    suggestions = []
    for item in raw_scored[: max(1, int(top_k))]:
        out = dict(item)
        out.pop("raw_score", None)
        out.pop("scope_key", None)
        suggestions.append(out)

    primary_q = q_setup or q_full or {}
    return {
        "ok": True,
        "mode": eff_mode,
        "side": side_filter,
        "opponent_name": eff_opp,
        "window": {"start_time": round(win_s, 2), "end_time": round(win_e, 2)},
        "auto_window_cue": describe_setup_motion(q_setup or q_full),
        "suggestions": suggestions,
        "learned_play_count": len(learned_play_ids),
        "total_signatures": len([r for r in sig_rows if not int(r["is_negative"])]),
        "compensation_info": {
            "calibrated": bool(primary_q.get("calibrated")),
            "camera_angle": q_cam_angle,
            "has_active_crop": bool(primary_q.get("active_crop_used")),
            "light_normalized": True,
            "shake_compensated": True,
            "avg_shake": float(primary_q.get("avg_shake", 0.0)),
            "adaptive_thresh": float(primary_q.get("adaptive_thresh", _MOTION_NOISE_THRESH)),
            "pan_gated_frames": int(primary_q.get("pan_gated_frames", 0)),
        },
    }


def get_play_pattern_stats(team_id: Optional[int] = None) -> dict[str, Any]:
    """Return learned play pattern summary for Playbook badges and Learning Status modal."""
    with get_db() as conn:
        if team_id:
            pos_rows = conn.execute(
                """
                SELECT ps.play_id, ps.phase, ps.is_negative, ps.signature_json,
                       pl.name, pl.side, pl.opponent_name, pl.setup_cue
                FROM play_signatures ps
                JOIN plays pl ON pl.id = ps.play_id
                WHERE ps.team_id = ?
                ORDER BY ps.created_at DESC
                """,
                (int(team_id),),
            ).fetchall()
            conf_cnt = conn.execute(
                """
                SELECT COALESCE(SUM(count), 0) FROM play_confusion_penalties
                WHERE scope_key LIKE ?
                """,
                (f"t{int(team_id)}:%",),
            ).fetchone()[0]
        else:
            pos_rows = conn.execute(
                """
                SELECT ps.play_id, ps.phase, ps.is_negative, ps.signature_json,
                       pl.name, pl.side, pl.opponent_name, pl.setup_cue
                FROM play_signatures ps
                JOIN plays pl ON pl.id = ps.play_id
                ORDER BY ps.created_at DESC
                """
            ).fetchall()
            conf_cnt = conn.execute(
                "SELECT COALESCE(SUM(count), 0) FROM play_confusion_penalties"
            ).fetchone()[0]

    by_play: dict[int, dict[str, Any]] = {}
    pos_total = 0
    neg_total = 0
    for r in pos_rows:
        pid = int(r["play_id"])
        is_neg = bool(int(r["is_negative"]))
        if is_neg:
            neg_total += 1
        else:
            pos_total += 1
        info = by_play.setdefault(
            pid,
            {
                "play_id": pid,
                "name": r["name"],
                "side": normalize_side(r["side"]),
                "opponent_name": str(r["opponent_name"] or ""),
                "setup_cue": str(r["setup_cue"] or ""),
                "full_samples": 0,
                "setup_samples": 0,
                "negative_samples": 0,
                "auto_setup_cue": "",
            },
        )
        if is_neg:
            info["negative_samples"] += 1
        elif r["phase"] == "setup":
            info["setup_samples"] += 1
            if not info["auto_setup_cue"]:
                sig_obj = safe_json_loads(r["signature_json"], None)
                info["auto_setup_cue"] = describe_setup_motion(sig_obj)
        else:
            info["full_samples"] += 1

    learned_plays = []
    for info in by_play.values():
        info["learned_samples"] = max(info["full_samples"], info["setup_samples"])
        learned_plays.append(info)
    learned_plays.sort(key=lambda x: (-x["learned_samples"], x["name"]))

    return {
        "play_signature_count": pos_total,
        "play_negative_count": neg_total,
        "play_confusion_count": int(conf_cnt or 0),
        "learned_plays": learned_plays,
        "by_play_id": by_play,
    }
