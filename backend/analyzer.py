"""Two-stage video analyzer for DAVID 1.0 (CPU-friendly).

Stage A (zero ML dependencies, always ready):
  - Goertzel whistle detector (2.7-3.9 kHz)
  - RMS cheer / loud-moment detector
  - Motion/pause & half-court left/right attack phase detector

Stage B (optional CPU AI stack: YOLOv8n + ByteTrack + RapidOCR / EasyOCR):
  - Person detection & tracking (saved to player_tracks for Auto-Spotlight)
  - Torso HSV color classification against team primary/GK/learned colors
  - Sharpness-gated OCR with roster whitelist & learned correction matrix
  - Automatic clip suggestions for review/feedback
"""

from __future__ import annotations

import array
import gc
import importlib
import importlib.util
import logging
import math
import os
import re
import site
import statistics
import subprocess
import sys
import threading
import time
import uuid
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Callable, Optional

from .db import DATA_DIR, TRAINING_SAMPLES_DIR, get_db, safe_json_dumps, safe_json_loads, utc_now_iso
from .learning import apply_ocr_learning
from .system_check import check_ram_headroom
from .video_utils import generate_player_preview_gif, hex_to_hsv_cv

_LOGGER = logging.getLogger("david")

# ---------------------------------------------------------------------------
# CPU Protection, Priority Helpers & Global Concurrency Queue
# ---------------------------------------------------------------------------

MAX_CONCURRENT_HEAVY_JOBS = 1
VALID_CPU_PROFILES = ("eco", "balanced", "fast")
_FRAME_YIELD_SECONDS = {
    "eco": 0.015,
    "balanced": 0.004,
    "fast": 0.0,
}

_HEAVY_JOB_SEMAPHORE = threading.Semaphore(MAX_CONCURRENT_HEAVY_JOBS)
_JOBS_LOCK = threading.Lock()
_JOBS: dict[str, dict[str, Any]] = {}
_JOB_START_MONO: dict[str, float] = {}
_MAX_STORED_JOBS = 120


def normalize_cpu_profile(profile: Optional[str]) -> str:
    val = str(profile or "balanced").strip().lower()
    if val in VALID_CPU_PROFILES:
        return val
    return "balanced"


def safe_cpu_threads(profile: str = "balanced") -> int:
    """Return a safe CPU thread limit so Windows & browser stay responsive."""
    p = normalize_cpu_profile(profile)
    cpus = os.cpu_count() or 2
    if p == "eco":
        return min(2, max(1, cpus // 3))
    if p == "fast":
        return max(1, cpus - 1)
    return max(1, cpus // 2)


def low_priority_popen_kwargs() -> dict[str, Any]:
    """Return subprocess kwargs that lower process priority and hide console windows on Windows."""
    if os.name == "nt":
        below_normal = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0x00004000)
        no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        return {"creationflags": below_normal | no_window}
    return {}


def _prune_jobs_locked() -> None:
    if len(_JOBS) <= _MAX_STORED_JOBS:
        return
    finished = [
        (job.get("updated_at", ""), jid)
        for jid, job in _JOBS.items()
        if job.get("status") in ("completed", "failed", "cancelled")
    ]
    finished.sort()
    overflow = len(_JOBS) - _MAX_STORED_JOBS
    for _, jid in finished[:overflow]:
        _JOBS.pop(jid, None)
        _JOB_START_MONO.pop(jid, None)


def _compute_eta_locked(job_id: str, job: dict[str, Any]) -> Optional[int]:
    status = job.get("status")
    if status == "completed":
        return 0
    if status != "running":
        return None
    start_mono = _JOB_START_MONO.get(job_id)
    progress = float(job.get("progress") or 0.0)
    if start_mono is None or progress < 2.0:
        return None
    elapsed = time.monotonic() - start_mono
    if elapsed < 0.8:
        return None
    if progress >= 99.9:
        return 0
    est_total = elapsed / (progress / 100.0)
    return max(0, int(round(est_total - elapsed)))


def _snapshot_job_locked(job_id: str, job: dict[str, Any]) -> dict[str, Any]:
    snap = dict(job)
    snap["eta_seconds"] = _compute_eta_locked(job_id, job)
    return snap


def create_job(
    job_type: str,
    video_id: int,
    label: str,
    cpu_profile: str = "balanced",
    video_title: str = "",
    initial_status: str = "running",
    phase: str = "",
    linked_job_id: Optional[str] = None,
    initial_message: Optional[str] = None,
    target_key: Optional[str] = None,
) -> str:
    job_id = uuid.uuid4().hex[:12]
    now = utc_now_iso()
    norm_profile = normalize_cpu_profile(cpu_profile)
    status = initial_status if initial_status in ("queued", "running") else "running"
    msg = initial_message or ("Wartet auf laufenden Auftrag..." if status == "queued" else "Starte Verarbeitung...")
    resolved_target = str(target_key) if target_key is not None else (f"video:{video_id}" if video_id else "")
    with _JOBS_LOCK:
        _JOBS[job_id] = {
            "id": job_id,
            "type": job_type,
            "target_key": resolved_target,
            "phase": str(phase or ""),
            "linked_job_id": linked_job_id,
            "video_id": video_id,
            "video_title": str(video_title or ""),
            "label": label,
            "status": status,
            "progress": 0.0,
            "message": msg,
            "cpu_profile": norm_profile,
            "result": None,
            "error": None,
            "cancelled": False,
            "created_at": now,
            "started_at": now if status == "running" else None,
            "eta_seconds": None,
            "updated_at": now,
        }
        if status == "running":
            _JOB_START_MONO[job_id] = time.monotonic()
        _prune_jobs_locked()
    return job_id


def find_active_job(
    job_type: str,
    target_key: Optional[str] = None,
    video_id: Optional[int] = None,
) -> Optional[dict[str, Any]]:
    """Return an active (queued/running) job snapshot matching job_type and target_key/video_id."""
    want_type = str(job_type or "").strip()
    want_key = str(target_key) if target_key is not None else (f"video:{int(video_id)}" if video_id is not None else None)
    with _JOBS_LOCK:
        candidates: list[tuple[str, dict[str, Any]]] = []
        for jid, j in _JOBS.items():
            if j.get("type") != want_type:
                continue
            if j.get("status") not in ("queued", "running"):
                continue
            if want_key is not None:
                if str(j.get("target_key") or "") != want_key:
                    continue
            elif video_id is not None and int(j.get("video_id") or 0) != int(video_id):
                continue
            candidates.append((jid, j))
        if not candidates:
            return None
        # Prefer phase='quick' or running job so callers get the primary job_id
        candidates.sort(
            key=lambda item: (
                0 if item[1].get("status") == "running" else 1,
                0 if item[1].get("phase") == "quick" else 1,
                item[1].get("created_at") or "",
            )
        )
        jid, j = candidates[0]
        return _snapshot_job_locked(jid, j)


def acquire_heavy_job_slot(job_id: str) -> bool:
    """Wait in queue until the single heavy-job slot is free, respecting cancellation."""
    while True:
        if is_job_cancelled(job_id):
            update_job(
                job_id,
                status="cancelled",
                message="Auftrag in der Warteschlange abgebrochen.",
            )
            return False
        if _HEAVY_JOB_SEMAPHORE.acquire(timeout=0.25):
            if is_job_cancelled(job_id):
                _HEAVY_JOB_SEMAPHORE.release()
                update_job(
                    job_id,
                    status="cancelled",
                    message="Auftrag abgebrochen.",
                )
                return False
            now = utc_now_iso()
            with _JOBS_LOCK:
                job = _JOBS.get(job_id)
                if job:
                    job["status"] = "running"
                    job["started_at"] = now
                    job["updated_at"] = now
                    job["message"] = "Starte Verarbeitung..."
                    _JOB_START_MONO[job_id] = time.monotonic()
            return True
        update_job(job_id, status="queued", message="Wartet auf laufenden Auftrag...")


def release_heavy_job_slot() -> None:
    """Release the single heavy-job slot."""
    try:
        _HEAVY_JOB_SEMAPHORE.release()
    except ValueError:
        pass


def update_job(
    job_id: str,
    progress: Optional[float] = None,
    message: Optional[str] = None,
    status: Optional[str] = None,
    result: Any = None,
    error: Optional[str] = None,
) -> None:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        if not job:
            return
        if progress is not None:
            job["progress"] = round(max(0.0, min(100.0, float(progress))), 1)
        if message is not None:
            job["message"] = message
        if status is not None:
            job["status"] = status
            if status == "running" and not job.get("started_at"):
                job["started_at"] = utc_now_iso()
                _JOB_START_MONO[job_id] = time.monotonic()
        if result is not None:
            job["result"] = result
        if error is not None:
            job["error"] = error
        job["eta_seconds"] = _compute_eta_locked(job_id, job)
        job["updated_at"] = utc_now_iso()


def is_job_cancelled(job_id: str) -> bool:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        return bool(job and job.get("cancelled"))


def cancel_job(job_id: str) -> bool:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        if not job:
            return False
        job["cancelled"] = True
        if job["status"] == "running":
            job["message"] = "Abbruch wird durchgeführt..."
        elif job["status"] == "queued":
            job["status"] = "cancelled"
            job["message"] = "Auftrag in der Warteschlange abgebrochen."
            job["eta_seconds"] = None
        job["updated_at"] = utc_now_iso()
        return True


def get_job(job_id: str) -> Optional[dict[str, Any]]:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        return _snapshot_job_locked(job_id, job) if job else None


def list_jobs(limit: int = 20) -> list[dict[str, Any]]:
    """Return active (running/queued) and recently finished jobs for persistent UI status."""
    lim = max(1, min(100, int(limit or 20)))
    with _JOBS_LOCK:
        running = [
            _snapshot_job_locked(jid, j)
            for jid, j in _JOBS.items()
            if j.get("status") == "running"
        ]
        queued = [
            _snapshot_job_locked(jid, j)
            for jid, j in _JOBS.items()
            if j.get("status") == "queued"
        ]
        finished = [
            _snapshot_job_locked(jid, j)
            for jid, j in _JOBS.items()
            if j.get("status") not in ("running", "queued")
        ]
    running.sort(key=lambda x: x.get("started_at") or x.get("created_at") or "", reverse=True)
    queued.sort(key=lambda x: x.get("created_at") or "")
    finished.sort(key=lambda x: x.get("updated_at") or x.get("created_at") or "", reverse=True)
    return (running + queued + finished)[:lim]


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _is_virtualenv() -> bool:
    return (getattr(sys, "base_prefix", sys.prefix) != sys.prefix) or hasattr(sys, "real_prefix")


def _ensure_user_site_on_path() -> None:
    try:
        user_site = site.getusersitepackages()
        if user_site and os.path.isdir(user_site) and user_site not in sys.path:
            site.addsitedir(user_site)
    except Exception:
        pass
    importlib.invalidate_caches()


def get_ai_capabilities() -> dict[str, Any]:
    """Detect available optional CPU ML packages cleanly without crashing."""
    _ensure_user_site_on_path()
    has_torch = _has_module("torch")
    has_numpy = _has_module("numpy")
    has_cv2 = _has_module("cv2")
    has_yolo = _has_module("ultralytics")
    has_rapidocr = _has_module("rapidocr_onnxruntime")
    has_easyocr = _has_module("easyocr")

    ocr_engine: Optional[str] = None
    if has_rapidocr:
        ocr_engine = "rapidocr"
    elif has_easyocr:
        ocr_engine = "easyocr"

    missing = []
    if not has_torch:
        missing.append("torch (CPU)")
    if not has_numpy:
        missing.append("numpy")
    if not has_cv2:
        missing.append("opencv-python-headless")
    if not has_yolo:
        missing.append("ultralytics")
    if ocr_engine is None:
        missing.append("rapidocr-onnxruntime")

    return {
        "stage_a_ready": True,
        "torch_ready": has_torch,
        "opencv_ready": has_cv2,
        "numpy_ready": has_numpy,
        "yolo_ready": has_yolo,
        "ocr_engine": ocr_engine,
        "ocr_ready": bool(ocr_engine is not None),
        "stage_b_ready": bool(has_torch and has_numpy and has_cv2 and has_yolo),
        "device": "cpu",
        "missing_packages": missing,
    }


# ---------------------------------------------------------------------------
# Stage A: Pure FFmpeg + Python Signal & Motion Analysis (zero ML deps)
# ---------------------------------------------------------------------------

def _goertzel_power(samples: array.array, sample_rate: int, target_freq: float) -> float:
    n = len(samples)
    if n == 0:
        return 0.0
    k = int(0.5 + (n * target_freq) / sample_rate)
    omega = (2.0 * math.pi * k) / n
    coeff = 2.0 * math.cos(omega)
    q0 = 0.0
    q1 = 0.0
    q2 = 0.0
    for s in samples:
        q0 = coeff * q1 - q2 + s
        q2 = q1
        q1 = q0
    power = q1 * q1 + q2 * q2 - q1 * q2 * coeff
    return max(0.0, power)


def _detect_audio_events(
    file_path: str,
    duration: float,
    progress_cb: Callable[[float, str], None],
    cancel_check: Callable[[], bool],
    cpu_profile: str = "balanced",
) -> list[dict[str, Any]]:
    sample_rate = 16000
    win_samples = 1600  # 0.1s windows
    win_bytes = win_samples * 2
    whistle_freqs = tuple(float(f) for f in range(2600, 4200, 100))  # 16 freqs: 2600..4100 Hz (100 Hz steps)
    threads = safe_cpu_threads(cpu_profile)

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        str(threads),
        "-i",
        file_path,
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **low_priority_popen_kwargs())
    windows: list[tuple[float, float, float]] = []  # (t, rms, whistle_ratio)
    idx = 0
    total_windows = max(1, int(duration * 10))

    try:
        assert proc.stdout is not None
        while True:
            if cancel_check():
                proc.terminate()
                break
            chunk = proc.stdout.read(win_bytes)
            if not chunk or len(chunk) < 320:
                break
            samples = array.array("h")
            even_len = len(chunk) - (len(chunk) % 2)
            samples.frombytes(chunk[:even_len])
            if not samples:
                continue

            # Energy & RMS
            sum_sq = sum(float(s) * float(s) for s in samples)
            n = len(samples)
            rms = math.sqrt(sum_sq / n)
            total_power = sum_sq * (n / 2.0)

            whistle_ratio = 0.0
            if rms > 220.0 and total_power > 1.0:
                max_w = max(_goertzel_power(samples, sample_rate, f) for f in whistle_freqs)
                whistle_ratio = min(1.0, max_w / total_power)

            t = idx * 0.1
            windows.append((t, rms, whistle_ratio))
            idx += 1
            if idx % 20 == 0:
                pct = min(42.0, 5.0 + (idx / total_windows) * 37.0)
                progress_cb(pct, f"Audio-Analyse (Pfiff/Jubel): {t:.0f}s / {duration:.0f}s")
    finally:
        try:
            proc.kill()
        except Exception:
            pass
        proc.wait(timeout=5)

    if not windows:
        return []

    rms_vals = [w[1] for w in windows if w[1] > 1.0]
    median_rms = statistics.median(rms_vals) if rms_vals else 300.0
    noise_floor = max(250.0, median_rms * 1.15)

    markers: list[dict[str, Any]] = []

    # Merge whistles (gap <= 1.5s)
    whistle_hits = [w for w in windows if w[2] >= 0.36 and w[1] >= noise_floor]
    if whistle_hits:
        group_start = whistle_hits[0][0]
        group_end = group_start
        best_ratio = whistle_hits[0][2]
        for t, _rms, ratio in whistle_hits[1:]:
            if t - group_end <= 1.5:
                group_end = t
                best_ratio = max(best_ratio, ratio)
            else:
                markers.append(
                    {
                        "timestamp": round(group_start, 2),
                        "end_time": round(group_end + 0.15, 2),
                        "kind": "whistle",
                        "label": "Pfiff",
                        "confidence": round(min(0.99, best_ratio * 1.3), 2),
                        "meta": {"ratio": round(best_ratio, 3)},
                    }
                )
                group_start = t
                group_end = t
                best_ratio = ratio
        markers.append(
            {
                "timestamp": round(group_start, 2),
                "end_time": round(group_end + 0.15, 2),
                "kind": "whistle",
                "label": "Pfiff",
                "confidence": round(min(0.99, best_ratio * 1.3), 2),
                "meta": {"ratio": round(best_ratio, 3)},
            }
        )

    # Merge cheer / loud bursts (RMS > 2.2 * median for >= 0.4s, not overlapping whistle)
    cheer_thresh = max(850.0, median_rms * 2.2)
    cheer_runs: list[tuple[float, float, float]] = []
    run_start: Optional[float] = None
    run_end = 0.0
    run_peak = 0.0
    for t, rms, ratio in windows:
        is_cheer = rms >= cheer_thresh and ratio < 0.34
        if is_cheer:
            if run_start is None:
                run_start = t
                run_peak = rms
            else:
                run_peak = max(run_peak, rms)
            run_end = t + 0.1
        elif run_start is not None:
            if run_end - run_start >= 0.4:
                cheer_runs.append((run_start, run_end, run_peak))
            run_start = None
    if run_start is not None and (run_end - run_start >= 0.4):
        cheer_runs.append((run_start, run_end, run_peak))

    merged_cheers: list[tuple[float, float, float]] = []
    for s, e, p in cheer_runs:
        if merged_cheers and s - merged_cheers[-1][1] <= 3.5:
            ps, _pe, pp = merged_cheers[-1]
            merged_cheers[-1] = (ps, e, max(pp, p))
        else:
            merged_cheers.append((s, e, p))

    for s, e, peak in merged_cheers:
        markers.append(
            {
                "timestamp": round(s, 2),
                "end_time": round(e, 2),
                "kind": "cheer",
                "label": "Jubel / Lautstärke",
                "confidence": round(min(0.95, peak / (cheer_thresh * 1.6)), 2),
                "meta": {"peak_rms": round(peak, 1)},
            }
        )

    return markers


def _detect_motion_events(
    file_path: str,
    duration: float,
    progress_cb: Callable[[float, str], None],
    cancel_check: Callable[[], bool],
    cpu_profile: str = "balanced",
    quick_mode: bool = False,
) -> list[dict[str, Any]]:
    use_fast = bool(quick_mode and duration >= 20.0)
    if use_fast:
        width, height = 120, 68
        sample_fps = 0.5
        sec_step = 2.0
        px_step = 3
    else:
        width, height = 160, 90
        sample_fps = 1.0
        sec_step = 1.0
        px_step = 2
    frame_size = width * height
    half_x = width // 2
    threads = safe_cpu_threads(cpu_profile)

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        str(threads),
        "-i",
        file_path,
        "-vf",
        f"fps={sample_fps},scale={width}:{height}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **low_priority_popen_kwargs())
    prev: Optional[bytes] = None
    motion_log: list[tuple[float, float, float, float]] = []  # (t, all, left, right)
    sec = 0.0
    total_secs = max(1, int(duration))
    left_count = len(range(0, height, px_step)) * len(range(0, half_x, px_step))
    right_count = len(range(0, height, px_step)) * len(range(half_x, width, px_step))

    try:
        assert proc.stdout is not None
        while True:
            if cancel_check():
                proc.terminate()
                break
            raw = proc.stdout.read(frame_size)
            if len(raw) < frame_size:
                break
            if prev is not None:
                left_sum = 0
                right_sum = 0
                for y in range(0, height, px_step):
                    row_off = y * width
                    for x in range(0, half_x, px_step):
                        idx = row_off + x
                        left_sum += abs(raw[idx] - prev[idx])
                    for x in range(half_x, width, px_step):
                        idx = row_off + x
                        right_sum += abs(raw[idx] - prev[idx])
                left_m = left_sum / max(1, left_count)
                right_m = right_sum / max(1, right_count)
                total_m = (left_m + right_m) * 0.5
                motion_log.append((float(sec), total_m, left_m, right_m))
            prev = raw
            sec += sec_step
            if int(sec) % 6 == 0:
                pct = min(92.0, 48.0 + (sec / total_secs) * 44.0)
                prefix = "⚡ Schnell-Scan (Pausen/Seiten)" if use_fast else "Bewegungs-/Pausenanalyse"
                progress_cb(pct, f"{prefix}: {int(sec)}s / {total_secs}s")
    finally:
        try:
            proc.kill()
        except Exception:
            pass
        proc.wait(timeout=5)

    if len(motion_log) < 3:
        return []

    totals = [m[1] for m in motion_log]
    median_motion = statistics.median(totals) if totals else 5.0
    pause_thresh = max(1.8, min(6.0, median_motion * 0.30))
    min_pause_len = 6 if duration >= 60.0 else 3

    markers: list[dict[str, Any]] = []

    # Pause detection
    pause_start: Optional[float] = None
    pause_end = 0.0
    for t, total_m, _l, _r in motion_log:
        if total_m <= pause_thresh:
            if pause_start is None:
                pause_start = t
            pause_end = t + 1.0
        elif pause_start is not None:
            if pause_end - pause_start >= min_pause_len:
                markers.append(
                    {
                        "timestamp": round(pause_start, 2),
                        "end_time": round(pause_end, 2),
                        "kind": "pause",
                        "label": f"Pause ({int(pause_end - pause_start)}s)",
                        "confidence": 0.8,
                        "meta": {"duration": round(pause_end - pause_start, 1)},
                    }
                )
            pause_start = None
    if pause_start is not None and (pause_end - pause_start >= min_pause_len):
        markers.append(
            {
                "timestamp": round(pause_start, 2),
                "end_time": round(pause_end, 2),
                "kind": "pause",
                "label": f"Pause ({int(pause_end - pause_start)}s)",
                "confidence": 0.8,
                "meta": {"duration": round(pause_end - pause_start, 1)},
            }
        )

    # Half-court attack side shifts (rolling 5s window)
    win = 5 if len(motion_log) >= 10 else 3
    current_side: Optional[str] = None
    for i in range(0, len(motion_log) - win + 1, 2):
        slice_m = motion_log[i : i + win]
        avg_l = sum(x[2] for x in slice_m) / win
        avg_r = sum(x[3] for x in slice_m) / win
        avg_t = (avg_l + avg_r) * 0.5
        if avg_t < pause_thresh * 1.4:
            continue
        side: Optional[str] = None
        if avg_l > avg_r * 1.45 and avg_l > 2.5:
            side = "attack_left"
        elif avg_r > avg_l * 1.45 and avg_r > 2.5:
            side = "attack_right"
        if side and side != current_side:
            current_side = side
            markers.append(
                {
                    "timestamp": round(slice_m[0][0], 2),
                    "end_time": None,
                    "kind": side,
                    "label": "Aktion links" if side == "attack_left" else "Aktion rechts",
                    "confidence": 0.65,
                    "meta": {"left_motion": round(avg_l, 2), "right_motion": round(avg_r, 2)},
                }
            )

    return markers


def run_stage_a_analysis(
    job_id: str,
    video: dict[str, Any],
    clear_existing: bool = True,
    cpu_profile: str = "balanced",
    quick_mode: bool = False,
) -> dict[str, Any]:
    """Run zero-ML audio & motion analysis and save markers to SQLite."""
    file_path = video["file_path"]
    duration = float(video.get("duration") or 0.0)
    has_audio = bool(video.get("has_audio"))
    video_id = int(video["id"])
    norm_profile = normalize_cpu_profile(cpu_profile)

    def _prog(pct: float, msg: str) -> None:
        update_job(job_id, progress=pct, message=msg)

    def _cancelled() -> bool:
        return is_job_cancelled(job_id)

    all_markers: list[dict[str, Any]] = []
    if has_audio:
        _prog(3.0, "⚡ Schnell-Analyse: Prüfe Audio (Pfiffe & Jubel)..." if quick_mode else "Starte Audio-Analyse (Pfiffe & Jubel)...")
        all_markers.extend(_detect_audio_events(file_path, duration, _prog, _cancelled, cpu_profile=norm_profile))
    else:
        _prog(40.0, "Keine Audiospur vorhanden – überspringe Audio-Analyse.")

    if not _cancelled():
        _prog(46.0, "⚡ Schnell-Analyse: Prüfe Pausen & Spielhälften..." if quick_mode else "Starte Bewegungs- & Pausen-Analyse...")
        all_markers.extend(
            _detect_motion_events(file_path, duration, _prog, _cancelled, cpu_profile=norm_profile, quick_mode=quick_mode)
        )

    if _cancelled():
        update_job(job_id, status="cancelled", message="Analyse abgebrochen.")
        return {"cancelled": True, "marker_count": 0}

    with get_db() as conn:
        if clear_existing:
            conn.execute(
                "DELETE FROM markers WHERE video_id = ? AND kind IN ('whistle', 'cheer', 'pause', 'attack_left', 'attack_right')",
                (video_id,),
            )
        for m in all_markers:
            conn.execute(
                """
                INSERT INTO markers (video_id, timestamp, end_time, kind, label, confidence, player_id, meta_json)
                VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                (
                    video_id,
                    m["timestamp"],
                    m.get("end_time"),
                    m["kind"],
                    m["label"],
                    m.get("confidence", 0.7),
                    safe_json_dumps(m.get("meta", {})),
                ),
            )

    summary = dict(Counter(m["kind"] for m in all_markers))
    return {"marker_count": len(all_markers), "by_kind": summary}


# ---------------------------------------------------------------------------
# Stage B: CPU-optimized YOLO + ByteTrack + Fast OCR (optional AI packages)
# ---------------------------------------------------------------------------

def _hsv_distance(c1: tuple[float, float, float], c2: tuple[float, float, float]) -> float:
    dh = abs(c1[0] - c2[0])
    dh = min(dh, 180.0 - dh) / 90.0  # 0..1
    ds = abs(c1[1] - c2[1]) / 255.0
    dv = abs(c1[2] - c2[2]) / 255.0
    return dh * 0.65 + ds * 0.25 + dv * 0.10


def _classify_team(
    hsv_mean: tuple[float, float, float],
    primary_hsv: tuple[float, float, float],
    gk_hsv: tuple[float, float, float],
    learned_field: Optional[tuple[float, float, float]],
    learned_gk: Optional[tuple[float, float, float]],
) -> str:
    field_ref = learned_field or primary_hsv
    gk_ref = learned_gk or gk_hsv
    d_gk = _hsv_distance(hsv_mean, gk_ref)
    d_field = _hsv_distance(hsv_mean, field_ref)
    if d_gk < 0.24 and d_gk < d_field:
        return "own_gk"
    if d_field < 0.30:
        return "own_field"
    return "opponent"


def _init_ocr_reader(ocr_engine: Optional[str]):
    if ocr_engine == "rapidocr":
        from rapidocr_onnxruntime import RapidOCR

        return ("rapidocr", RapidOCR())
    if ocr_engine == "easyocr":
        import easyocr

        return ("easyocr", easyocr.Reader(["en"], gpu=False))
    return (None, None)


def _run_ocr_on_crop(engine_name: str, reader: Any, crop_bgr: Any) -> list[str]:
    if crop_bgr is None or crop_bgr.size == 0:
        return []
    results: list[str] = []
    try:
        if engine_name == "rapidocr":
            out, _ = reader(crop_bgr)
            if out:
                for item in out:
                    if len(item) >= 2 and item[1]:
                        results.append(str(item[1]))
        elif engine_name == "easyocr":
            out = reader.readtext(crop_bgr, detail=0, allowlist="0123456789OISZB")
            if out:
                results.extend(str(x) for x in out if x)
    except Exception:
        return []
    return results


def _extract_context_crop_bgr(
    frame_bgr: Any,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    expand: float = 0.40,
    size: tuple[int, int] = (180, 240),
    draw_box: bool = True,
) -> Any:
    """Expand a detected person box into a full-body 3:4 context crop with optional red target marker."""
    import cv2

    fh, fw = frame_bgr.shape[:2]
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)
    cx = (x1 + x2) * 0.5
    cy = (y1 + y2) * 0.5
    target_ar = size[0] / float(size[1])

    cw = bw * (1.0 + 2.0 * expand)
    ch = bh * (1.0 + 2.0 * expand)
    if cw / max(1.0, ch) < target_ar:
        cw = ch * target_ar
    else:
        ch = cw / target_ar

    if cw > fw:
        cw = float(fw)
        ch = cw / target_ar
    if ch > fh:
        ch = float(fh)
        cw = ch * target_ar

    lx = int(round(max(0.0, min(fw - cw, cx - cw * 0.5))))
    ly = int(round(max(0.0, min(fh - ch, cy - ch * 0.5))))
    rx = min(fw, max(lx + 1, int(round(lx + cw))))
    ry = min(fh, max(ly + 1, int(round(ly + ch))))
    crop = frame_bgr[ly:ry, lx:rx]
    if crop.size == 0:
        return None
    resized = cv2.resize(crop, size, interpolation=cv2.INTER_AREA)
    if draw_box:
        out_w, out_h = size
        sx = out_w / float(max(1, rx - lx))
        sy = out_h / float(max(1, ry - ly))
        px1 = max(1, min(out_w - 6, int(round((x1 - lx) * sx))))
        py1 = max(1, min(out_h - 6, int(round((y1 - ly) * sy))))
        px2 = max(px1 + 4, min(out_w - 2, int(round((x2 - lx) * sx))))
        py2 = max(py1 + 4, min(out_h - 2, int(round((y2 - ly) * sy))))
        # Dark contrast halo (BGR)
        cv2.rectangle(
            resized,
            (max(0, px1 - 1), max(0, py1 - 1)),
            (min(out_w - 1, px2 + 1), min(out_h - 1, py2 + 1)),
            (42, 23, 15),
            1,
        )
        # Bright red bounding box (#ef4444 -> BGR 68, 68, 239)
        cv2.rectangle(resized, (px1, py1), (px2, py2), (68, 68, 239), 2)
        dot_x = (px1 + px2) // 2
        dot_y = max(7, py1 - 8) if py1 >= 14 else min(out_h - 7, py1 + 7)
        cv2.circle(resized, (dot_x, dot_y), 6, (255, 255, 255), -1, lineType=cv2.LINE_AA)
        cv2.circle(resized, (dot_x, dot_y), 5, (68, 68, 239), -1, lineType=cv2.LINE_AA)
    return resized


def _save_bgr_frames_as_gif(frames_bgr: list[Any], out_gif_path: Path) -> Optional[Path]:
    """Save a list of BGR numpy images as an animated GIF via Pillow."""
    if not frames_bgr:
        return None
    try:
        import cv2
        from PIL import Image

        quant_cls = getattr(Image, "Quantize", Image)
        fast_octree = getattr(quant_cls, "FASTOCTREE", 2)
        mediancut = getattr(quant_cls, "MEDIANCUT", 0)
        p_frames = []
        for f in frames_bgr:
            if f is None or f.size == 0:
                continue
            rgb = cv2.cvtColor(f, cv2.COLOR_BGR2RGB)
            im = Image.fromarray(rgb)
            try:
                p_frames.append(im.quantize(colors=256, method=fast_octree))
            except Exception:
                p_frames.append(im.quantize(colors=256, method=mediancut))
        if len(p_frames) < 2:
            return None
        out_gif_path.parent.mkdir(parents=True, exist_ok=True)
        p_frames[0].save(
            str(out_gif_path),
            format="GIF",
            save_all=True,
            append_images=p_frames[1:],
            duration=220,
            loop=0,
            optimize=False,
        )
        return out_gif_path if out_gif_path.exists() and out_gif_path.stat().st_size > 0 else None
    except Exception:
        return None


def _load_video_roster_mapping(
    conn: Any,
    video_id: int,
    team_id: Optional[int],
) -> tuple[dict[int, dict[str, Any]], set[int], dict[int, int], dict[int, list[dict[str, Any]]]]:
    """Load jersey-number -> player mapping with strict priority:
    1) video_lineup for this video_id (game-day numbers win!)
    2) player_team_memberships for video.team_id
    3) fallback players for video.team_id

    Returns (players_by_num, roster_numbers, display_numbers_by_player, ambiguous_by_num).
    When two active players share the same number at the highest priority level with no
    video_lineup disambiguation, the number is recorded in ambiguous_by_num and excluded
    from players_by_num so tracks are never silently misassigned.
    """
    candidates_by_num: dict[int, list[tuple[int, dict[str, Any]]]] = defaultdict(list)
    lineup_player_ids: set[int] = set()
    membership_player_ids: set[int] = set()
    display_numbers_by_player: dict[int, int] = {}

    # Priority 1: video_lineup
    lrows = conn.execute(
        """
        SELECT vl.player_id, vl.jersey_number AS effective_number, vl.played, vl.team_id AS lineup_team_id,
               p.name, p.position, p.handedness, p.notes, p.jersey_number AS default_number
        FROM video_lineup vl
        JOIN players p ON p.id = vl.player_id
        WHERE vl.video_id = ?
        """,
        (video_id,),
    ).fetchall()
    for r in lrows:
        pid = int(r["player_id"])
        num = int(r["effective_number"])
        lineup_player_ids.add(pid)
        display_numbers_by_player[pid] = num
        if int(r["played"] if r["played"] is not None else 1) == 1:
            candidates_by_num[num].append(
                (
                    1,
                    {
                        "id": pid,
                        "name": r["name"],
                        "jersey_number": num,
                        "position": r["position"],
                        "handedness": r["handedness"],
                        "notes": r["notes"],
                        "mapping_source": "video_lineup",
                    },
                )
            )

    if team_id:
        # Priority 2: player_team_memberships
        mrows = conn.execute(
            """
            SELECT ptm.player_id, ptm.jersey_number AS effective_number,
                   COALESCE(NULLIF(ptm.position, ''), p.position) AS effective_position,
                   p.name, p.handedness, p.notes
            FROM player_team_memberships ptm
            JOIN players p ON p.id = ptm.player_id
            WHERE ptm.team_id = ?
            """,
            (team_id,),
        ).fetchall()
        for r in mrows:
            pid = int(r["player_id"])
            num = int(r["effective_number"])
            membership_player_ids.add(pid)
            display_numbers_by_player.setdefault(pid, num)
            if pid in lineup_player_ids:
                continue
            candidates_by_num[num].append(
                (
                    2,
                    {
                        "id": pid,
                        "name": r["name"],
                        "jersey_number": num,
                        "position": r["effective_position"],
                        "handedness": r["handedness"],
                        "notes": r["notes"],
                        "mapping_source": "membership",
                    },
                )
            )

        # Priority 3: fallback players table
        prows = conn.execute("SELECT * FROM players WHERE team_id = ?", (team_id,)).fetchall()
        for pr in prows:
            pid = int(pr["id"])
            num = int(pr["jersey_number"])
            display_numbers_by_player.setdefault(pid, num)
            if pid in lineup_player_ids or pid in membership_player_ids:
                continue
            candidates_by_num[num].append(
                (
                    3,
                    {
                        "id": pid,
                        "name": pr["name"],
                        "jersey_number": num,
                        "position": pr["position"],
                        "handedness": pr["handedness"],
                        "notes": pr["notes"],
                        "mapping_source": "players_fallback",
                    },
                )
            )

    players_by_num: dict[int, dict[str, Any]] = {}
    roster_numbers: set[int] = set()
    ambiguous_by_num: dict[int, list[dict[str, Any]]] = {}

    for num, entries in candidates_by_num.items():
        roster_numbers.add(num)
        best_prio = min(prio for prio, _ in entries)
        top_entries = [p for prio, p in entries if prio == best_prio]
        # Deduplicate by player_id
        dedup: dict[int, dict[str, Any]] = {}
        for p in top_entries:
            dedup[int(p["id"])] = p
        if len(dedup) == 1:
            players_by_num[num] = next(iter(dedup.values()))
        elif len(dedup) > 1:
            ambiguous_by_num[num] = list(dedup.values())

    return players_by_num, roster_numbers, display_numbers_by_player, ambiguous_by_num


def run_stage_b_yolo_ocr(
    job_id: str,
    video: dict[str, Any],
    sample_fps: float = 3.0,
    target_player_id: Optional[int] = None,
    max_minutes: Optional[float] = None,
    create_clips: bool = True,
    cpu_profile: str = "balanced",
    yolo_imgsz: Optional[int] = None,
) -> dict[str, Any]:
    """CPU-optimized YOLOv8n + ByteTrack + sharpness-gated OCR with self-learning rules."""
    caps = get_ai_capabilities()
    if not caps["stage_b_ready"]:
        missing = ", ".join(caps["missing_packages"])
        raise RuntimeError(
            f"KI-Stufe B benötigt optionale Pakete ({missing}). "
            "Bitte führe install_ai_cpu.bat aus."
        )

    import cv2
    import numpy as np
    from ultralytics import YOLO

    norm_profile = normalize_cpu_profile(cpu_profile)
    threads = safe_cpu_threads(norm_profile)
    effective_imgsz = int(yolo_imgsz) if yolo_imgsz in (384, 480, 640) else (640 if norm_profile == "fast" else 480)

    ram_ok, ram_avail_mb, ram_msg = check_ram_headroom(512.0)
    if not ram_ok:
        _LOGGER.warning(
            "Wenig RAM vor Stage-B-Analyse (%s MB frei) – automatisches Eco-Fallback (1 Thread, imgsz<=480).",
            ram_avail_mb,
        )
        norm_profile = "eco"
        threads = 1
        effective_imgsz = min(effective_imgsz, 480)
        update_job(
            job_id,
            message=f"Wenig RAM ({ram_avail_mb:.0f} MB frei) – schalte automatisch auf schonenden Eco-Modus um...",
        )

    frame_yield = _FRAME_YIELD_SECONDS.get(norm_profile, 0.004)
    try:
        cv2.setNumThreads(threads)
    except Exception:
        pass
    try:
        import torch

        torch.set_num_threads(threads)
    except Exception:
        pass

    video_id = int(video["id"])
    team_id = video.get("team_id")
    file_path = video["file_path"]

    # Load team colors & lineup-aware roster whitelist
    primary_hsv = hex_to_hsv_cv("#1d4ed8")
    gk_hsv = hex_to_hsv_cv("#eab308")
    learned_field: Optional[tuple[float, float, float]] = None
    learned_gk: Optional[tuple[float, float, float]] = None

    with get_db() as conn:
        if team_id:
            trow = conn.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
            if trow:
                primary_hsv = hex_to_hsv_cv(trow["primary_color"])
                gk_hsv = hex_to_hsv_cv(trow["gk_color"])
                profile = safe_json_loads(trow["learned_hsv_json"], {})
                if isinstance(profile.get("field"), list) and len(profile["field"]) == 3:
                    learned_field = tuple(float(v) for v in profile["field"])
                if isinstance(profile.get("goalkeeper"), list) and len(profile["goalkeeper"]) == 3:
                    learned_gk = tuple(float(v) for v in profile["goalkeeper"])
        players_by_num, roster_numbers, display_numbers, ambiguous_by_num = _load_video_roster_mapping(
            conn, video_id, team_id
        )

    update_job(job_id, progress=5.0, message="Lade YOLOv8n (CPU) und OCR-Engine...")
    models_dir = DATA_DIR / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    model = YOLO(str(models_dir / "yolov8n.pt"))
    ocr_engine, ocr_reader = _init_ocr_reader(caps["ocr_engine"])

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"Video konnte mit OpenCV nicht geöffnet werden: {file_path}")

    vid_fps = cap.get(cv2.CAP_PROP_FPS) or float(video.get("fps") or 25.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or max(1, int(float(video.get("duration") or 1.0) * vid_fps)))
    if max_minutes and max_minutes > 0:
        total_frames = min(total_frames, int(max_minutes * 60.0 * vid_fps))

    stride = max(1, int(round(vid_fps / max(0.5, min(10.0, float(sample_fps))))))
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4))

    track_points: dict[int, list[dict[str, Any]]] = defaultdict(list)
    track_team_votes: dict[int, Counter[str]] = defaultdict(Counter)
    track_ocr_votes: dict[int, Counter[int]] = defaultdict(Counter)
    track_raw_ocr: dict[int, list[str]] = defaultdict(list)
    track_ocr_attempts: dict[int, int] = defaultdict(int)
    track_boost_sum: dict[int, float] = defaultdict(float)
    unknown_candidates: dict[int, dict[str, Any]] = {}

    frame_idx = 0
    processed = 0
    yolo_imgsz = effective_imgsz
    recognized_nums: set[int] = set()

    try:
        while frame_idx < total_frames:
            if is_job_cancelled(job_id):
                break
            # Fast skip: grab() avoids expensive BGR decoding for skipped frames!
            if frame_idx % stride != 0:
                if not cap.grab():
                    break
                frame_idx += 1
                continue
            ret, frame = cap.read()
            if not ret:
                break

            t_sec = round(frame_idx / vid_fps, 2)
            fh, fw = frame.shape[:2]
            results = model.track(
                frame,
                classes=[0],  # person
                persist=True,
                tracker="bytetrack.yaml",
                imgsz=yolo_imgsz,
                conf=0.35,
                device="cpu",
                verbose=False,
            )

            if results and results[0].boxes is not None and results[0].boxes.id is not None:
                boxes = results[0].boxes
                ids = boxes.id.int().cpu().tolist()
                xyxys = boxes.xyxy.cpu().tolist()

                for tid, box in zip(ids, xyxys):
                    x1, y1, x2, y2 = [max(0, int(v)) for v in box]
                    x2 = min(fw, x2)
                    y2 = min(fh, y2)
                    bw = x2 - x1
                    bh = y2 - y1
                    if bw < 16 or bh < 36:
                        continue

                    track_points[tid].append(
                        {
                            "t": t_sec,
                            "x": round(x1 / fw, 4),
                            "y": round(y1 / fh, 4),
                            "w": round(bw / fw, 4),
                            "h": round(bh / fh, 4),
                        }
                    )

                    # Torso crop for color + OCR
                    tx1 = x1 + int(bw * 0.15)
                    tx2 = max(tx1 + 8, x2 - int(bw * 0.15))
                    ty1 = y1 + int(bh * 0.15)
                    ty2 = max(ty1 + 8, y1 + int(bh * 0.60))
                    torso = frame[ty1:ty2, tx1:tx2]
                    if torso.size == 0:
                        continue

                    hsv = cv2.cvtColor(torso, cv2.COLOR_BGR2HSV)
                    h_mean = float(np.median(hsv[:, :, 0]))
                    s_mean = float(np.median(hsv[:, :, 1]))
                    v_mean = float(np.median(hsv[:, :, 2]))
                    t_label = _classify_team((h_mean, s_mean, v_mean), primary_hsv, gk_hsv, learned_field, learned_gk)
                    track_team_votes[tid][t_label] += 1
                    field_ref = learned_field or primary_hsv
                    team_dist_val = round(float(_hsv_distance((h_mean, s_mean, v_mean), field_ref)), 3)

                    # Sharpness-gated OCR every 4th hit per track (max 6 strong reads)
                    if (
                        ocr_engine
                        and ocr_reader is not None
                        and t_label in ("own_field", "own_gk")
                        and sum(track_ocr_votes[tid].values()) < 6
                        and track_ocr_attempts[tid] % 3 == 0
                    ):
                        gray = cv2.cvtColor(torso, cv2.COLOR_BGR2GRAY)
                        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
                        if sharpness >= 40.0 and bw >= 28 and bh >= 65:
                            work_gray = gray
                            if work_gray.shape[0] < 96:
                                work_gray = cv2.resize(
                                    work_gray,
                                    None,
                                    fx=2.0,
                                    fy=2.0,
                                    interpolation=cv2.INTER_CUBIC,
                                )
                            enhanced = clahe.apply(work_gray)
                            blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
                            sharpened = cv2.addWeighted(enhanced, 1.45, blurred, -0.45, 0)
                            enhanced_bgr = cv2.cvtColor(sharpened, cv2.COLOR_GRAY2BGR)
                            texts = _run_ocr_on_crop(ocr_engine, ocr_reader, enhanced_bgr)
                            for txt in texts:
                                if not re.search(r"[0-9OISZB]", txt):
                                    continue
                                track_raw_ocr[tid].append(txt)
                                matched_num, boost = apply_ocr_learning(team_id, txt, roster_numbers)
                                if matched_num is not None:
                                    track_ocr_votes[tid][matched_num] += 1
                                    track_boost_sum[tid] += boost
                                    recognized_nums.add(int(matched_num))
                                elif roster_numbers:
                                    # Detect plausible jersey number not yet in team roster
                                    digits_only = re.sub(r"\D", "", txt or "")
                                    if 1 <= len(digits_only) <= 2:
                                        unk_num = int(digits_only)
                                        if 0 <= unk_num <= 99 and unk_num not in roster_numbers:
                                            ctx_crop = _extract_context_crop_bgr(
                                                frame, x1, y1, x2, y2, expand=0.40, size=(180, 240), draw_box=True
                                            )
                                            med_bgr = np.median(torso.reshape(-1, 3), axis=0)
                                            jb, jg, jr = [int(max(0, min(255, round(float(c))))) for c in med_bgr]
                                            jersey_hex = f"#{jr:02x}{jg:02x}{jb:02x}"
                                            bbox_norm = {
                                                "x": round(x1 / fw, 4),
                                                "y": round(y1 / fh, 4),
                                                "w": round(bw / fw, 4),
                                                "h": round(bh / fh, 4),
                                            }
                                            entry = unknown_candidates.get(unk_num)
                                            if entry is None:
                                                unknown_candidates[unk_num] = {
                                                    "detected_number": unk_num,
                                                    "occurrences": 1,
                                                    "first_seen": t_sec,
                                                    "last_seen": t_sec,
                                                    "raw_ocr": [txt],
                                                    "best_sharpness": sharpness,
                                                    "best_crop": ctx_crop.copy() if ctx_crop is not None else torso.copy(),
                                                    "crops": [ctx_crop.copy()] if ctx_crop is not None else [],
                                                    "last_crop_t": t_sec,
                                                    "track_ids": {int(tid)},
                                                    "best_track_id": int(tid),
                                                    "best_timestamp": t_sec,
                                                    "best_bbox": bbox_norm,
                                                    "jersey_color_hex": jersey_hex,
                                                    "team_color_dist": team_dist_val,
                                                }
                                            else:
                                                entry["occurrences"] += 1
                                                entry["last_seen"] = max(entry["last_seen"], t_sec)
                                                entry["track_ids"].add(int(tid))
                                                if txt not in entry["raw_ocr"] and len(entry["raw_ocr"]) < 8:
                                                    entry["raw_ocr"].append(txt)
                                                if ctx_crop is not None and len(entry["crops"]) < 6 and (t_sec - entry["last_crop_t"]) >= 0.15:
                                                    entry["crops"].append(ctx_crop.copy())
                                                    entry["last_crop_t"] = t_sec
                                                if sharpness > entry["best_sharpness"]:
                                                    entry["best_sharpness"] = sharpness
                                                    entry["best_crop"] = ctx_crop.copy() if ctx_crop is not None else torso.copy()
                                                    entry["best_track_id"] = int(tid)
                                                    entry["best_timestamp"] = t_sec
                                                    entry["best_bbox"] = bbox_norm
                                                    entry["jersey_color_hex"] = jersey_hex
                                                    entry["team_color_dist"] = team_dist_val
                    track_ocr_attempts[tid] += 1

            processed += 1
            frame_idx += 1
            if processed % 120 == 0:
                gc.collect()
            if frame_yield > 0.0:
                time.sleep(frame_yield)
            if processed % 5 == 0:
                pct = min(94.0, 8.0 + (frame_idx / max(1, total_frames)) * 86.0)
                mm = int(t_sec // 60)
                ss = int(t_sec % 60)
                update_job(
                    job_id,
                    progress=pct,
                    message=f"🔬 Tiefen-Analyse: {mm}:{ss:02d} • {len(track_points)} Spuren, {len(recognized_nums)} Nummern",
                )
    finally:
        cap.release()

    if is_job_cancelled(job_id):
        update_job(job_id, status="cancelled", message="KI-Analyse abgebrochen.")
        return {"cancelled": True, "tracks": 0, "clips_created": 0}

    # Save tracks, auto-stints & create AI suggestion clips
    saved_tracks = 0
    created_clips = 0
    stints_created = 0
    now = utc_now_iso()

    with get_db() as conn:
        conn.execute("DELETE FROM player_tracks WHERE video_id = ?", (video_id,))
        conn.execute("DELETE FROM player_stints WHERE video_id = ? AND source = 'ai_track'", (video_id,))

        player_sightings: dict[int, list[tuple[float, float, float, str]]] = defaultdict(list)
        player_presence: dict[int, list[tuple[float, float]]] = defaultdict(list)

        for tid, pts in track_points.items():
            if len(pts) < 3:
                continue
            team_label = track_team_votes[tid].most_common(1)[0][0] if track_team_votes[tid] else "unknown"
            pred_num: Optional[int] = None
            pred_player_id: Optional[int] = None
            confidence = 0.0
            raw_ocr = ", ".join(dict.fromkeys(track_raw_ocr[tid][:5]))

            if track_ocr_votes[tid]:
                top_num, top_cnt = track_ocr_votes[tid].most_common(1)[0]
                total_v = sum(track_ocr_votes[tid].values())
                pred_num = int(top_num)
                confidence = min(0.99, (top_cnt / max(1, total_v)) * 0.72 + min(0.27, track_boost_sum[tid] / max(1, total_v)))
                if pred_num in players_by_num:
                    pred_player_id = int(players_by_num[pred_num]["id"])
                elif pred_num in ambiguous_by_num:
                    # Do not silently assign an ambiguous jersey number to the wrong player
                    pred_player_id = None
                    if "DOPPELT" not in raw_ocr:
                        raw_ocr = f"{raw_ocr} [DOPPELT #{pred_num}]".strip()

            conn.execute(
                """
                INSERT INTO player_tracks
                    (video_id, track_id, player_id, raw_ocr, predicted_number, confidence, team_label, points_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (video_id, int(tid), pred_player_id, raw_ocr, pred_num, round(confidence, 3), team_label, safe_json_dumps(pts)),
            )
            saved_tracks += 1

            if pred_player_id is not None:
                p_first = max(0.0, float(pts[0]["t"]))
                p_last = max(p_first, float(pts[-1]["t"]))
                player_presence[pred_player_id].append((p_first, p_last))

            if create_clips and pred_player_id is not None:
                if target_player_id and pred_player_id != int(target_player_id):
                    continue
                t_start = max(0.0, float(pts[0]["t"]) - 1.5)
                t_end = min(float(video.get("duration") or pts[-1]["t"] + 2.0), float(pts[-1]["t"]) + 1.5)
                player_sightings[pred_player_id].append((t_start, t_end, confidence, raw_ocr))

        # Save contiguous player presence intervals (gap <= 15s) to player_stints
        for pid, intervals in player_presence.items():
            intervals.sort(key=lambda x: x[0])
            merged_stints: list[list[float]] = []
            for s, e in intervals:
                if merged_stints and s - merged_stints[-1][1] <= 15.0:
                    merged_stints[-1][1] = max(merged_stints[-1][1], e)
                else:
                    merged_stints.append([s, e])
            for s, e in merged_stints:
                conn.execute(
                    """
                    INSERT INTO player_stints (video_id, player_id, start_time, end_time, source, created_at)
                    VALUES (?, ?, ?, ?, 'ai_track', ?)
                    """,
                    (video_id, int(pid), round(s, 2), round(max(s, e), 2), now),
                )
                stints_created += 1

        if create_clips:
            for pid, segs in player_sightings.items():
                segs.sort(key=lambda x: x[0])
                merged: list[list[Any]] = []
                for s, e, conf, raw in segs:
                    if merged and s - merged[-1][1] <= 4.0:
                        merged[-1][1] = max(merged[-1][1], e)
                        merged[-1][2] = max(merged[-1][2], conf)
                        if raw and raw not in merged[-1][3]:
                            merged[-1][3] = (merged[-1][3] + ", " + raw).strip(", ")
                    else:
                        merged.append([s, e, conf, raw])

                prow = conn.execute("SELECT name, jersey_number FROM players WHERE id = ?", (pid,)).fetchone()
                eff_num = display_numbers.get(int(pid), prow["jersey_number"] if prow else None)
                pname = f"#{eff_num} {prow['name']}" if prow else f"Spieler {pid}"

                for s, e, conf, raw in merged:
                    conn.execute(
                        """
                        INSERT INTO clips
                            (video_id, start_time, end_time, title, player_id, play_id, tags_json,
                             defense_system, rating, notes, source, ai_confidence, raw_ocr_text, confirmed, created_at)
                        VALUES (?, ?, ?, ?, ?, NULL, '["szene"]', '', 'neutral', 'Automatisch erkannt – bitte bestätigen/korrigieren.',
                                'ai_suggestion', ?, ?, 0, ?)
                        """,
                        (video_id, round(s, 2), round(e, 2), f"KI: {pname}", pid, round(conf, 3), raw, now),
                    )
                    created_clips += 1

    # Save unknown/new jersey number candidates for user confirmation in UI
    # Filter out single misreads on tracks already confidently assigned to a known roster player
    assigned_track_ids: set[int] = set()
    for tid_check, votes in track_ocr_votes.items():
        if not votes:
            continue
        top_n, top_c = votes.most_common(1)[0]
        total_c = sum(votes.values())
        if int(top_n) in players_by_num and (top_c / max(1, total_c)) >= 0.5:
            assigned_track_ids.add(int(tid_check))

    filtered_unknowns: dict[int, dict[str, Any]] = {}
    for unk_num, entry in unknown_candidates.items():
        cand_tids = entry.get("track_ids") or set()
        if cand_tids and cand_tids.issubset(assigned_track_ids):
            continue
        filtered_unknowns[unk_num] = entry

    saved_unknowns = 0
    if filtered_unknowns:
        TRAINING_SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
        # Generate PNGs & 6-frame motion GIFs outside DB lock
        prepared_unknowns: list[tuple[int, dict[str, Any], str, str, float, str]] = []
        for unk_num, entry in filtered_unknowns.items():
            raw_joined = ", ".join(dict.fromkeys(entry["raw_ocr"]))
            conf = round(
                min(0.95, 0.45 + 0.12 * min(4, entry["occurrences"]) + min(0.15, entry["best_sharpness"] / 1000.0)),
                3,
            )
            ms_stamp = int(time.time() * 1000)
            sample_path = ""
            crop_img = entry.get("best_crop")
            if crop_img is not None and crop_img.size > 0:
                fname = f"unk_v{video_id}_n{unk_num}_{ms_stamp}.png"
                out_file = TRAINING_SAMPLES_DIR / fname
                try:
                    if cv2.imwrite(str(out_file), crop_img):
                        sample_path = str(out_file)
                except Exception:
                    sample_path = ""

            gif_path = ""
            gif_file = TRAINING_SAMPLES_DIR / f"unk_gif_box_v{video_id}_n{unk_num}_{ms_stamp}.gif"
            collected_crops = entry.get("crops") or []
            if len(collected_crops) >= 6:
                saved_gif = _save_bgr_frames_as_gif(collected_crops[:6], gif_file)
                if saved_gif is not None:
                    gif_path = str(saved_gif)
            if not gif_path:
                saved_gif = generate_player_preview_gif(
                    video_path=file_path,
                    timestamp=float(entry.get("best_timestamp", entry.get("first_seen", 0.0))),
                    out_gif_path=gif_file,
                    bbox=entry.get("best_bbox"),
                    num_frames=6,
                    span_s=1.4,
                    size=(180, 240),
                    track_points=track_points.get(entry.get("best_track_id")),
                    draw_box=True,
                )
                if saved_gif is not None:
                    gif_path = str(saved_gif)
            if not gif_path and len(collected_crops) >= 2:
                saved_gif = _save_bgr_frames_as_gif(collected_crops, gif_file)
                if saved_gif is not None:
                    gif_path = str(saved_gif)

            prepared_unknowns.append((unk_num, entry, raw_joined, sample_path, conf, gif_path))

        with get_db() as conn:
            for unk_num, entry, raw_joined, sample_path, conf, gif_path in prepared_unknowns:
                best_tid = entry.get("best_track_id")
                jersey_hex = str(entry.get("jersey_color_hex") or "")
                team_dist = round(float(entry.get("team_color_dist") or 0.0), 3)
                existing = conn.execute(
                    """
                    SELECT id, status, occurrences, first_seen, last_seen, raw_ocr, confidence,
                           sample_image_path, preview_gif_path, track_id, jersey_color_hex, team_color_dist
                    FROM unknown_player_candidates
                    WHERE video_id = ? AND detected_number = ?
                    ORDER BY id DESC LIMIT 1
                    """,
                    (video_id, int(unk_num)),
                ).fetchone()
                if existing:
                    if existing["status"] == "pending":
                        merged_raw = ", ".join(
                            dict.fromkeys(
                                [x.strip() for x in f"{existing['raw_ocr']},{raw_joined}".split(",") if x.strip()]
                            )
                        )
                        conn.execute(
                            """
                            UPDATE unknown_player_candidates
                            SET occurrences = ?, first_seen = ?, last_seen = ?,
                                raw_ocr = ?, confidence = ?, sample_image_path = ?,
                                preview_gif_path = ?, track_id = ?, jersey_color_hex = ?, team_color_dist = ?
                            WHERE id = ?
                            """,
                            (
                                max(int(existing["occurrences"]), int(entry["occurrences"])),
                                min(float(existing["first_seen"]), float(entry["first_seen"])),
                                max(float(existing["last_seen"]), float(entry["last_seen"])),
                                merged_raw,
                                max(float(existing["confidence"]), conf),
                                sample_path or str(existing["sample_image_path"] or ""),
                                gif_path or str(existing["preview_gif_path"] or ""),
                                best_tid if best_tid is not None else existing["track_id"],
                                jersey_hex or str(existing["jersey_color_hex"] or ""),
                                team_dist if jersey_hex else float(existing["team_color_dist"] or 0.0),
                                int(existing["id"]),
                            ),
                        )
                        saved_unknowns += 1
                else:
                    conn.execute(
                        """
                        INSERT INTO unknown_player_candidates
                            (video_id, team_id, detected_number, raw_ocr, occurrences,
                             first_seen, last_seen, confidence, sample_image_path,
                             preview_gif_path, track_id, jersey_color_hex, team_color_dist,
                             status, resolved_player_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)
                        """,
                        (
                            video_id,
                            team_id,
                            int(unk_num),
                            raw_joined,
                            int(entry["occurrences"]),
                            float(entry["first_seen"]),
                            float(entry["last_seen"]),
                            conf,
                            sample_path,
                            gif_path,
                            best_tid,
                            jersey_hex,
                            team_dist,
                            now,
                        ),
                    )
                    saved_unknowns += 1

    return {
        "tracks_saved": saved_tracks,
        "clips_created": created_clips,
        "stints_created": stints_created,
        "unknown_candidates_saved": saved_unknowns,
        "ambiguous_numbers": {str(k): [p["name"] for p in v] for k, v in ambiguous_by_num.items()},
        "ocr_engine": ocr_engine,
        "cpu_profile": norm_profile,
        "cpu_threads": threads,
        "yolo_imgsz": effective_imgsz,
    }


def start_analysis_job(
    video: dict[str, Any],
    run_stage_a: bool = True,
    run_stage_b: bool = False,
    sample_fps: float = 2.0,
    target_player_id: Optional[int] = None,
    max_minutes: Optional[float] = None,
    create_clips: bool = True,
    cpu_profile: str = "balanced",
    two_phase: bool = True,
    quick_stage_a: bool = True,
    yolo_imgsz: Optional[int] = None,
) -> dict[str, Any]:
    """Start single-phase or two-phase (fast Stage A -> immediate work, deep Stage B in background) analysis."""
    norm_profile = normalize_cpu_profile(cpu_profile)
    video_title = str(video.get("title") or "")
    vid_id = int(video["id"])

    if run_stage_a and run_stage_b and two_phase:
        deep_job_id = create_job(
            "analyze",
            vid_id,
            "🔬 Tiefen-Analyse (Spieler & Nummern)",
            cpu_profile=norm_profile,
            video_title=video_title,
            initial_status="queued",
            phase="deep",
            initial_message="Wartet kurz auf Abschluss der Schnell-Analyse...",
        )
        quick_job_id = create_job(
            "analyze",
            vid_id,
            "⚡ Schnell-Analyse (Pfiffe, Jubel & Pausen)",
            cpu_profile=norm_profile,
            video_title=video_title,
            initial_status="queued",
            phase="quick",
            linked_job_id=deep_job_id,
        )

        def _worker_two_phase() -> None:
            acquired = False
            try:
                acquired = acquire_heavy_job_slot(quick_job_id)
                if not acquired:
                    cancel_job(deep_job_id)
                    return
                res_a = run_stage_a_analysis(quick_job_id, video, cpu_profile=norm_profile, quick_mode=quick_stage_a)
                if res_a.get("cancelled"):
                    update_job(deep_job_id, status="cancelled", message="Tiefen-Analyse übersprungen (Schnell-Analyse abgebrochen).")
                    return
                cnt = int(res_a.get("marker_count", 0))
                update_job(
                    quick_job_id,
                    progress=100.0,
                    status="completed",
                    message=f"⚡ Schnell-Analyse fertig ({cnt} Marker) – du kannst sofort schneiden!",
                    result={"stage_a": res_a, "deep_job_id": deep_job_id},
                )

                # Now immediately launch Phase 2 (deep YOLO + ByteTrack + OCR) in the background
                if is_job_cancelled(deep_job_id):
                    update_job(deep_job_id, status="cancelled", message="Tiefen-Analyse abgebrochen.")
                    return
                update_job(deep_job_id, status="running", progress=2.0, message="Starte Tiefen-Analyse (Spieler-Erkennung & OCR)...")
                res_b = run_stage_b_yolo_ocr(
                    deep_job_id,
                    video,
                    sample_fps=sample_fps,
                    target_player_id=target_player_id,
                    max_minutes=max_minutes,
                    create_clips=create_clips,
                    cpu_profile=norm_profile,
                    yolo_imgsz=yolo_imgsz,
                )
                if res_b.get("cancelled"):
                    return
                clips_c = int(res_b.get("clips_created", 0))
                tracks_c = int(res_b.get("tracks_saved", 0))
                update_job(
                    deep_job_id,
                    progress=100.0,
                    status="completed",
                    message=f"Tiefen-Analyse fertig: {clips_c} Spieler-Clips & {tracks_c} Spuren bereit!",
                    result={"stage_b": res_b},
                )
            except Exception as exc:
                if get_job(quick_job_id) and get_job(quick_job_id)["status"] in ("queued", "running"):
                    update_job(quick_job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
                    update_job(deep_job_id, status="cancelled", message="Übersprungen wegen Fehler in Schnell-Analyse.")
                else:
                    update_job(deep_job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
            finally:
                if acquired:
                    release_heavy_job_slot()

        threading.Thread(target=_worker_two_phase, name=f"david-2phase-{vid_id}", daemon=True).start()
        return {
            "job_id": quick_job_id,
            "quick_job_id": quick_job_id,
            "deep_job_id": deep_job_id,
            "two_phase": True,
            "cpu_profile": norm_profile,
        }

    phase = "quick" if (run_stage_a and not run_stage_b) else ("deep" if (run_stage_b and not run_stage_a) else "")
    label = (
        "Auto-Analyse (Stufe A + B)"
        if (run_stage_a and run_stage_b)
        else ("🔬 Tiefen-Analyse (YOLO + OCR)" if run_stage_b else "⚡ Schnell-Analyse (Pfiffe, Jubel & Pausen)")
    )
    job_id = create_job(
        "analyze",
        vid_id,
        label,
        cpu_profile=norm_profile,
        video_title=video_title,
        initial_status="queued",
        phase=phase,
    )

    def _worker() -> None:
        acquired = False
        try:
            acquired = acquire_heavy_job_slot(job_id)
            if not acquired:
                return
            combined: dict[str, Any] = {"cpu_profile": norm_profile, "cpu_threads": safe_cpu_threads(norm_profile)}
            if run_stage_a:
                res_a = run_stage_a_analysis(job_id, video, cpu_profile=norm_profile, quick_mode=quick_stage_a)
                combined["stage_a"] = res_a
                if res_a.get("cancelled"):
                    return
            if run_stage_b and not is_job_cancelled(job_id):
                res_b = run_stage_b_yolo_ocr(
                    job_id,
                    video,
                    sample_fps=sample_fps,
                    target_player_id=target_player_id,
                    max_minutes=max_minutes,
                    create_clips=create_clips,
                    cpu_profile=norm_profile,
                    yolo_imgsz=yolo_imgsz,
                )
                combined["stage_b"] = res_b
                if res_b.get("cancelled"):
                    return
            update_job(job_id, progress=100.0, status="completed", message="Analyse abgeschlossen.", result=combined)
        except Exception as exc:
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")
        finally:
            if acquired:
                release_heavy_job_slot()

    threading.Thread(target=_worker, daemon=True).start()
    return {
        "job_id": job_id,
        "quick_job_id": job_id if phase == "quick" else None,
        "deep_job_id": job_id if phase == "deep" else None,
        "two_phase": False,
        "cpu_profile": norm_profile,
    }


def start_stage_b_install_job() -> str:
    """Install optional CPU AI packages for Stage B (PyTorch CPU + YOLO + OpenCV + RapidOCR) in background."""
    with _JOBS_LOCK:
        for jid, j in _JOBS.items():
            if j.get("type") == "install_ai" and j.get("status") in ("queued", "running"):
                return jid

    job_id = create_job(
        "install_ai",
        0,
        "Stufe B KI-Pakete installieren",
        cpu_profile="balanced",
        video_title="CPU-KI-Erweiterung",
        initial_status="running",
    )

    req_ai_file = Path(__file__).resolve().parent.parent / "requirements-ai.txt"
    user_flag = [] if _is_virtualenv() else ["--user"]
    steps = [
        (
            [sys.executable, "-m", "pip", "install", *user_flag, "torch", "torchvision", "--index-url", "https://download.pytorch.org/whl/cpu"],
            12.0,
            55.0,
            "Schritt 1/2: Installiere PyTorch (CPU-Version)...",
        ),
        (
            [sys.executable, "-m", "pip", "install", *user_flag, "-r", str(req_ai_file)],
            58.0,
            94.0,
            "Schritt 2/2: Installiere YOLO, OpenCV & RapidOCR...",
        ),
    ]

    def _run_pip(cmd: list[str], start_pct: float, end_pct: float, label: str) -> None:
        update_job(job_id, progress=start_pct, message=label)
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            **low_priority_popen_kwargs(),
        )
        tail_lines: list[str] = []
        last_pct = start_pct
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                if is_job_cancelled(job_id):
                    proc.terminate()
                    break
                clean = line.strip()
                if clean:
                    tail_lines.append(clean)
                    if len(tail_lines) > 25:
                        tail_lines.pop(0)
                    if any(k in clean.lower() for k in ("collecting ", "downloading ", "installing collected", "successfully installed")):
                        last_pct = min(end_pct, last_pct + 2.5)
                        short_line = clean[:75] + ("…" if len(clean) > 75 else "")
                        update_job(job_id, progress=last_pct, message=f"{label} ({short_line})")
            rc = proc.wait()
        except Exception:
            proc.kill()
            raise
        if is_job_cancelled(job_id):
            return
        if rc != 0:
            err_tail = " | ".join(tail_lines[-4:]) if tail_lines else f"Exit-Code {rc}"
            raise RuntimeError(f"Installation fehlgeschlagen: {err_tail}")

    def _worker() -> None:
        try:
            if not req_ai_file.exists():
                raise RuntimeError("requirements-ai.txt wurde nicht gefunden.")
            for cmd, s_pct, e_pct, label in steps:
                if is_job_cancelled(job_id):
                    update_job(job_id, status="cancelled", message="Installation abgebrochen.")
                    return
                _run_pip(cmd, s_pct, e_pct, label)
            if is_job_cancelled(job_id):
                update_job(job_id, status="cancelled", message="Installation abgebrochen.")
                return
            _ensure_user_site_on_path()
            caps = get_ai_capabilities()
            if not caps["stage_b_ready"]:
                missing = ", ".join(caps["missing_packages"])
                raise RuntimeError(f"Einige Pakete konnten nicht geladen werden: {missing}. Bitte DAVID 1.0 einmal neu starten.")
            update_job(
                job_id,
                progress=100.0,
                status="completed",
                message="Stufe B erfolgreich installiert & sofort einsatzbereit!",
                result={"capabilities": caps},
            )
        except Exception as exc:
            update_job(job_id, status="failed", error=str(exc), message=f"Fehler: {exc}")

    threading.Thread(target=_worker, name="david-install-stage-b", daemon=True).start()
    return job_id
