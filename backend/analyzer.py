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

from .db import DATA_DIR, THUMBNAILS_DIR, TRAINING_SAMPLES_DIR, get_db, safe_json_dumps, safe_json_loads, utc_now_iso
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
    from .video_fingerprint import record_analyzed_module

    record_analyzed_module(video_id, "stage_a", scope="quick", set_engine_version=True)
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
    opponent_hsv: Optional[tuple[float, float, float]] = None,
    referee_hsv: Optional[tuple[float, float, float]] = None,
) -> str:
    field_ref = learned_field or primary_hsv
    gk_ref = learned_gk or gk_hsv
    d_field = _hsv_distance(hsv_mean, field_ref)
    d_gk = _hsv_distance(hsv_mean, gk_ref)
    d_opp = _hsv_distance(hsv_mean, opponent_hsv) if opponent_hsv is not None else 9.0
    d_ref = _hsv_distance(hsv_mean, referee_hsv) if referee_hsv is not None else 9.0

    if referee_hsv is not None and d_ref < 0.22 and d_ref < d_field and d_ref < d_opp and d_ref < d_gk:
        return "referee"
    if opponent_hsv is not None and d_opp < 0.28 and d_opp < d_field and d_opp < d_gk:
        return "opponent"
    if d_gk < 0.24 and d_gk < d_field and d_gk < d_opp:
        return "own_gk"
    if d_field < 0.30:
        return "own_field"
    return "opponent"


def _point_in_polygon(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    """Ray-casting point-in-polygon check on normalized coordinates."""
    inside = False
    n = len(poly)
    if n < 3:
        return True
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def _load_expanded_court_polygon(raw_calib: Any, margin: float = 0.12) -> Optional[list[tuple[float, float]]]:
    """Parse court_calibration_json into an expanded 4-point polygon for ROI filtering."""
    calib = safe_json_loads(raw_calib, None) if isinstance(raw_calib, str) else raw_calib
    if not isinstance(calib, dict):
        return None
    pts_raw = calib.get("points")
    if not isinstance(pts_raw, list) or len(pts_raw) != 4:
        return None
    pts: list[tuple[float, float]] = []
    for p in pts_raw:
        if isinstance(p, dict) and "x" in p and "y" in p:
            pts.append((float(p["x"]), float(p["y"])))
        elif isinstance(p, (list, tuple)) and len(p) >= 2:
            pts.append((float(p[0]), float(p[1])))
        else:
            return None
    cx = sum(p[0] for p in pts) / 4.0
    cy = sum(p[1] for p in pts) / 4.0
    return [
        (
            max(0.0, min(1.0, cx + (px - cx) * (1.0 + margin))),
            max(0.0, min(1.0, cy + (py - cy) * (1.0 + margin))),
        )
        for px, py in pts
    ]


def _normalize_hex_color(val: Optional[str]) -> Optional[str]:
    s = str(val or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", s):
        return s.lower()
    return None


def _bgr_to_hex(bgr: Any) -> str:
    try:
        b, g, r = [int(max(0, min(255, round(float(c))))) for c in bgr[:3]]
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#64748b"


def _bgr_to_lab_vec(bgr: Any) -> list[float]:
    """Convert BGR triplet to perceptual CIELAB float [L*(0..100), a*(-128..127), b*(-128..127)]."""
    import cv2
    import numpy as np

    b, g, r = [int(max(0, min(255, round(float(c))))) for c in bgr[:3]]
    px = np.uint8([[[b, g, r]]])
    lab = cv2.cvtColor(px, cv2.COLOR_BGR2LAB)[0, 0]
    return [
        round(float(lab[0]) * (100.0 / 255.0), 2),
        round(float(lab[1]) - 128.0, 2),
        round(float(lab[2]) - 128.0, 2),
    ]


def _lab_distance(l1: Any, l2: Any) -> float:
    if not l1 or not l2 or len(l1) < 3 or len(l2) < 3:
        return 999.0
    return math.sqrt(
        (float(l1[0]) - float(l2[0])) ** 2
        + (float(l1[1]) - float(l2[1])) ** 2
        + (float(l1[2]) - float(l2[2])) ** 2
    )


def _extract_kit_signature(frame_bgr: Any, x1: int, y1: int, x2: int, y2: int) -> dict[str, Any]:
    """Extract jersey (torso) + shorts (hip/thigh) median color signature in hex & CIELAB."""
    import numpy as np

    fh, fw = frame_bgr.shape[:2]
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)

    jx1 = max(0, min(fw - 1, x1 + int(bw * 0.22)))
    jx2 = max(jx1 + 4, min(fw, x2 - int(bw * 0.22)))
    jy1 = max(0, min(fh - 1, y1 + int(bh * 0.16)))
    jy2 = max(jy1 + 4, min(fh, y1 + int(bh * 0.50)))
    j_crop = frame_bgr[jy1:jy2, jx1:jx2]
    j_bgr = np.median(j_crop.reshape(-1, 3), axis=0) if j_crop.size > 0 else np.array([128, 128, 128])
    j_hex = _bgr_to_hex(j_bgr)
    j_lab = _bgr_to_lab_vec(j_bgr)

    sx1 = max(0, min(fw - 1, x1 + int(bw * 0.22)))
    sx2 = max(sx1 + 1, min(fw, x2 - int(bw * 0.22)))
    sy1 = max(0, min(fh - 1, y1 + int(bh * 0.54)))
    sy2 = max(sy1 + 1, min(fh, y1 + int(bh * 0.76)))
    s_crop = frame_bgr[sy1:sy2, sx1:sx2]
    shorts_valid = s_crop.size > 0 and s_crop.shape[0] >= 8 and s_crop.shape[1] >= 8
    if shorts_valid:
        s_bgr = np.median(s_crop.reshape(-1, 3), axis=0)
        s_hex = _bgr_to_hex(s_bgr)
        s_lab = _bgr_to_lab_vec(s_bgr)
    else:
        s_hex = j_hex
        s_lab = list(j_lab)

    return {
        "jersey_hex": j_hex,
        "shorts_hex": s_hex,
        "jersey_lab": j_lab,
        "shorts_lab": s_lab,
        "shorts_valid": bool(shorts_valid),
    }


def _kit_distance_lab(sample: dict[str, Any], proto: dict[str, Any]) -> float:
    """Weighted CIELAB delta-E combining jersey (70%) and shorts (30%)."""
    d_j = _lab_distance(sample.get("jersey_lab"), proto.get("jersey_lab"))
    if sample.get("shorts_valid", True) and proto.get("shorts_valid", True) and proto.get("shorts_lab"):
        d_s = _lab_distance(sample.get("shorts_lab"), proto.get("shorts_lab"))
        return 0.70 * d_j + 0.30 * d_s
    return d_j


def _min_role_dist(sample: dict[str, Any], protos: Any) -> float:
    if not isinstance(protos, list) or not protos:
        return 999.0
    return min((_kit_distance_lab(sample, p) for p in protos if isinstance(p, dict)), default=999.0)


def _classify_kit_multi(
    sample: dict[str, Any],
    kit_profiles: dict[str, Any],
    hsv_mean: tuple[float, float, float],
    primary_hsv: tuple[float, float, float],
    gk_hsv: tuple[float, float, float],
    learned_field: Optional[tuple[float, float, float]],
    learned_gk: Optional[tuple[float, float, float]],
    opponent_hsv: Optional[tuple[float, float, float]] = None,
    referee_hsv: Optional[tuple[float, float, float]] = None,
) -> str:
    """Nearest-prototype CIELAB kit classifier (jersey + shorts). Evaluates GKs BEFORE referee & field!"""
    d_own = _min_role_dist(sample, kit_profiles.get("own"))
    d_opp = _min_role_dist(sample, kit_profiles.get("opponent"))
    d_gk = _min_role_dist(sample, kit_profiles.get("gk"))
    d_opp_gk = _min_role_dist(sample, kit_profiles.get("opp_gk"))
    d_ref = _min_role_dist(sample, kit_profiles.get("referee"))
    d_np = _min_role_dist(sample, kit_profiles.get("non_player"))

    has_any = min(d_own, d_opp, d_gk, d_opp_gk, d_ref, d_np) < 900.0
    if not has_any:
        return _classify_team(hsv_mean, primary_hsv, gk_hsv, learned_field, learned_gk, opponent_hsv, referee_hsv)

    # Handball rule protection: check own GK and opponent GK BEFORE referee so bright GKs aren't hidden!
    if d_gk < 26.0 and d_gk <= min(d_own, d_opp, d_opp_gk, d_ref) + 2.0:
        return "own_gk"
    if d_opp_gk < 26.0 and d_opp_gk <= min(d_own, d_opp, d_gk, d_ref) + 2.0:
        return "opp_gk"
    if d_ref < 24.0 and d_ref < min(d_own, d_opp, d_gk, d_opp_gk):
        return "referee"
    if d_np < 20.0 and (d_np + 6.0) < min(d_own, d_opp, d_gk, d_opp_gk, d_ref):
        return "non_player"
    if d_own < 900.0 or d_opp < 900.0:
        if d_own <= d_opp and d_own < 36.0:
            return "own_field"
        if d_opp < d_own and d_opp < 36.0:
            return "opponent"
    return _classify_team(hsv_mean, primary_hsv, gk_hsv, learned_field, learned_gk, opponent_hsv, referee_hsv)


def _crop_to_b64_jpeg(frame_bgr: Any, x1: int, y1: int, x2: int, y2: int, size: tuple[int, int] = (72, 108)) -> str:
    import base64
    import cv2

    fh, fw = frame_bgr.shape[:2]
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)
    pad_x = int(bw * 0.14)
    pad_y = int(bh * 0.08)
    cx1 = max(0, x1 - pad_x)
    cy1 = max(0, y1 - pad_y)
    cx2 = min(fw, x2 + pad_x)
    cy2 = min(fh, y2 + pad_y)
    crop = frame_bgr[cy1:cy2, cx1:cx2]
    if crop.size == 0:
        return ""
    resized = cv2.resize(crop, size, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", resized, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not ok:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _box_iou(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    ua = max(1, (ax2 - ax1) * (ay2 - ay1)) + max(1, (bx2 - bx1) * (by2 - by1)) - inter
    return inter / float(max(1, ua))


def generate_prep_preview(
    video: dict[str, Any],
    scene_index: int = 0,
    override_time: Optional[float] = None,
) -> dict[str, Any]:
    """Extract a high-res active-play frame with 1.5s motion spectator filter & CIELAB kit clustering."""
    import cv2
    import numpy as np

    video_id = int(video["id"])
    file_path = str(video.get("file_path") or "")
    if not file_path or not Path(file_path).exists():
        raise FileNotFoundError(f"Videodatei nicht gefunden: {file_path}")

    THUMBNAILS_DIR.mkdir(parents=True, exist_ok=True)
    s_idx = max(0, min(3, int(scene_index or 0)))
    scenes_cache = THUMBNAILS_DIR / f"prep_scenes_v{video_id}.json"
    out_jpg = THUMBNAILS_DIR / f"prep_preview_v{video_id}_s{s_idx}.jpg"

    cap = cv2.VideoCapture(file_path)
    if not cap.isOpened():
        raise RuntimeError(f"Video konnte nicht geöffnet werden: {file_path}")

    vid_fps = cap.get(cv2.CAP_PROP_FPS) or float(video.get("fps") or 25.0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = float(video.get("duration") or (total_frames / max(1.0, vid_fps) if total_frames > 0 else 0.0))

    caps = get_ai_capabilities()
    model_path = DATA_DIR / "models" / "yolov8n.pt"
    yolo_used = False
    model = None
    if caps.get("stage_b_ready") and model_path.exists():
        try:
            from ultralytics import YOLO

            model = YOLO(str(model_path))
            yolo_used = True
        except Exception as exc:
            _LOGGER.warning("Prep-Preview YOLO konnte nicht geladen werden: %s", exc)

    # Probe 6 timestamps once & cache the top-4 most active play moments per video
    scene_times: list[float] = []
    try:
        file_size = Path(file_path).stat().st_size
    except OSError:
        file_size = 0
    if scenes_cache.exists():
        cached = safe_json_loads(scenes_cache.read_text(encoding="utf-8"), {})
        if cached.get("file_size") == file_size and isinstance(cached.get("scene_times"), list) and cached["scene_times"]:
            scene_times = [float(t) for t in cached["scene_times"][:4]]

    if not scene_times:
        if duration > 16.0:
            probe_ts = [round(duration * p, 2) for p in (0.14, 0.27, 0.40, 0.54, 0.67, 0.80)]
        elif duration > 2.0:
            probe_ts = [round(duration * p, 2) for p in (0.18, 0.38, 0.60, 0.80)]
        else:
            probe_ts = [0.2]

        scored_ts: list[tuple[int, float, float]] = []
        for pt in probe_ts:
            cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, pt) * 1000.0)
            ok, frm = cap.read()
            if not ok or frm is None or frm.size == 0:
                continue
            luma = float(np.mean(cv2.cvtColor(frm, cv2.COLOR_BGR2GRAY)))
            if luma < 18.0:
                continue
            count = 1
            if model is not None:
                res = model.predict(frm, classes=[0], imgsz=480, conf=0.35, device="cpu", verbose=False)
                fh0, fw0 = frm.shape[:2]
                cnt = 0
                if res and res[0].boxes is not None:
                    for b in res[0].boxes.xyxy.cpu().tolist():
                        bx1, by1, bx2, by2 = b
                        bw0, bh0 = max(1.0, bx2 - bx1), max(1.0, by2 - by1)
                        # Count upright active-sized players (skip tiny crowd & wide foreground heads)
                        if (bh0 / bw0) >= 1.18 and (bh0 / float(max(1, fh0))) >= 0.085 and (by2 / float(max(1, fh0))) >= 0.25:
                            cnt += 1
                count = cnt
            scored_ts.append((count, luma, pt))
        scored_ts.sort(key=lambda x: (x[0], x[1]), reverse=True)
        scene_times = [round(x[2], 2) for x in scored_ts[:4]] or [round(max(0.0, duration * 0.25), 2)]
        try:
            scenes_cache.write_text(safe_json_dumps({"file_size": file_size, "scene_times": scene_times}), encoding="utf-8")
        except Exception:
            pass

    if override_time is not None:
        chosen_time = max(0.0, min(max(0.0, duration - 0.5), float(override_time)))
    else:
        chosen_time = scene_times[s_idx % len(scene_times)]

    # Read chosen frame AND comparison frame +1.5s for motionless foreground spectator filter
    chosen_frame = None
    next_frame = None
    try:
        cap.set(cv2.CAP_PROP_POS_MSEC, chosen_time * 1000.0)
        ok, frm = cap.read()
        if ok and frm is not None and frm.size > 0:
            chosen_frame = frm
        if duration > 2.2:
            t_next = min(max(0.0, duration - 0.2), chosen_time + 1.5) if (chosen_time + 1.5) < duration else max(0.0, chosen_time - 1.5)
            cap.set(cv2.CAP_PROP_POS_MSEC, t_next * 1000.0)
            ok2, frm2 = cap.read()
            if ok2 and frm2 is not None and frm2.size > 0:
                next_frame = frm2
    finally:
        cap.release()

    if chosen_frame is None:
        raise RuntimeError("Kein Vorschaubild aus dem Video lesbar.")

    fh, fw = chosen_frame.shape[:2]
    scale = min(1.0, 1120.0 / max(1.0, float(fw)))
    preview = cv2.resize(chosen_frame, (max(1, int(round(fw * scale))), max(1, int(round(fh * scale))))) if scale < 1.0 else chosen_frame.copy()
    next_prev = (
        cv2.resize(next_frame, (preview.shape[1], preview.shape[0]))
        if (next_frame is not None and next_frame.shape[:2] != preview.shape[:2])
        else next_frame
    )
    pfh, pfw = preview.shape[:2]

    # Save CLEAN high-res image (no baked-in boxes!) so frontend draws live interactive overlays
    cv2.imwrite(str(out_jpg), preview, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    # Also write legacy alias for backwards compatibility
    try:
        cv2.imwrite(str(THUMBNAILS_DIR / f"prep_preview_v{video_id}.jpg"), preview, [int(cv2.IMWRITE_JPEG_QUALITY), 84])
    except Exception:
        pass

    players_out: list[dict[str, Any]] = []
    spectators_filtered = 0

    if model is not None:
        try:
            results = model.predict(preview, classes=[0], imgsz=640, conf=0.35, device="cpu", verbose=False)
            next_boxes: list[tuple[int, int, int, int]] = []
            if next_prev is not None:
                n_res = model.predict(next_prev, classes=[0], imgsz=480, conf=0.35, device="cpu", verbose=False)
                if n_res and n_res[0].boxes is not None:
                    for nb in n_res[0].boxes.xyxy.cpu().tolist():
                        next_boxes.append((int(nb[0]), int(nb[1]), int(nb[2]), int(nb[3])))

            diff_gray = None
            if next_prev is not None and next_prev.shape == preview.shape:
                diff_gray = cv2.cvtColor(cv2.absdiff(preview, next_prev), cv2.COLOR_BGR2GRAY)

            pid_seq = 0
            if results and results[0].boxes is not None:
                for box in results[0].boxes.xyxy.cpu().tolist():
                    x1, y1, x2, y2 = [max(0, int(v)) for v in box]
                    x2 = min(pfw, x2)
                    y2 = min(pfh, y2)
                    bw, bh = x2 - x1, y2 - y1
                    if bw < 16 or bh < 38:
                        continue
                    ar = bh / float(max(1, bw))
                    # Reject wide close-up spectator heads & tiny upper-tribune crowd
                    if ar < 1.15 or ar > 5.0:
                        spectators_filtered += 1
                        continue
                    if (y2 / float(pfh)) < 0.22 and (bh / float(pfh)) < 0.11:
                        spectators_filtered += 1
                        continue
                    if (bh / float(pfh)) < 0.068:
                        spectators_filtered += 1
                        continue

                    # 1.5s Motion Filter: exclude seated/static spectators anywhere (incl. bottom foreground!)
                    if diff_gray is not None:
                        roi_diff = diff_gray[y1:y2, x1:x2]
                        mean_diff = float(np.mean(roi_diff)) if roi_diff.size > 0 else 99.0
                        max_iou = max((_box_iou((x1, y1, x2, y2), nb) for nb in next_boxes), default=0.0)
                        if (max_iou > 0.72 and mean_diff < 11.5) or mean_diff < 5.5:
                            spectators_filtered += 1
                            continue

                    kit = _extract_kit_signature(preview, x1, y1, x2, y2)
                    crop_b64 = _crop_to_b64_jpeg(preview, x1, y1, x2, y2, size=(72, 108))
                    pid_seq += 1
                    players_out.append({
                        "id": pid_seq,
                        "x": round(x1 / pfw, 4),
                        "y": round(y1 / pfh, 4),
                        "w": round(bw / pfw, 4),
                        "h": round(bh / pfh, 4),
                        "jersey_hex": kit["jersey_hex"],
                        "shorts_hex": kit["shorts_hex"],
                        "jersey_lab": kit["jersey_lab"],
                        "shorts_lab": kit["shorts_lab"],
                        "shorts_valid": kit["shorts_valid"],
                        "cluster_id": "",
                        "crop_b64": crop_b64,
                    })
        except Exception as exc:
            _LOGGER.warning("Prep-Preview YOLO fehlgeschlagen (nutze reines Standbild): %s", exc)

    # Cluster active players in perceptual CIELAB (Trikot 70% + Hose 30%)
    clusters: list[dict[str, Any]] = []
    for p in players_out:
        best_idx = -1
        best_dist = 26.0
        for idx, cl in enumerate(clusters):
            d = _kit_distance_lab(p, cl["center"])
            if d < best_dist:
                best_dist = d
                best_idx = idx
        if best_idx >= 0:
            cl = clusters[best_idx]
            cl["members"].append(p)
            n = len(cl["members"])
            cl["center"]["jersey_lab"] = [
                sum(m["jersey_lab"][k] for m in cl["members"]) / n for k in range(3)
            ]
            cl["center"]["shorts_lab"] = [
                sum(m["shorts_lab"][k] for m in cl["members"]) / n for k in range(3)
            ]
        else:
            clusters.append({
                "center": {
                    "jersey_lab": list(p["jersey_lab"]),
                    "shorts_lab": list(p["shorts_lab"]),
                    "shorts_valid": p["shorts_valid"],
                },
                "members": [p],
            })

    clusters.sort(key=lambda c: len(c["members"]), reverse=True)
    top_clusters = clusters[:5]
    labels_abc = ["A", "B", "C", "D", "E"]
    clusters_out: list[dict[str, Any]] = []
    groups_compat: list[dict[str, Any]] = []

    for gi, cl in enumerate(top_clusters):
        gid = labels_abc[gi]
        # Pick player closest to median court-player height (avoids huge foreground spectators!)
        med_area = statistics.median([float(m["w"]) * float(m["h"]) for m in cl["members"]])
        rep = min(cl["members"], key=lambda m: abs(float(m["w"]) * float(m["h"]) - med_area))
        for m in cl["members"]:
            m["cluster_id"] = gid
        c_entry = {
            "id": gid,
            "count": len(cl["members"]),
            "jersey_hex": rep["jersey_hex"],
            "shorts_hex": rep["shorts_hex"],
            "jersey_lab": [round(x, 2) for x in cl["center"]["jersey_lab"]],
            "shorts_lab": [round(x, 2) for x in cl["center"]["shorts_lab"]],
            "shorts_valid": rep["shorts_valid"],
            "sample_player_id": rep["id"],
            "sample_crop_b64": rep["crop_b64"],
        }
        clusters_out.append(c_entry)
        groups_compat.append({
            "id": gid,
            "hex": rep["jersey_hex"],
            "shorts_hex": rep["shorts_hex"],
            "count": len(cl["members"]),
            "suggested_role": "own" if gi == 0 else ("opponent" if gi == 1 else "referee"),
            "sample_boxes": [{"x": m["x"], "y": m["y"], "w": m["w"], "h": m["h"]} for m in cl["members"][:6]],
        })

    return {
        "video_id": video_id,
        "preview_url": f"/api/videos/{video_id}/prep-preview-image?scene={s_idx}&t={int(time.time() * 1000)}",
        "scene_index": s_idx,
        "scene_times": scene_times,
        "frame_time": round(chosen_time, 2),
        "width": pfw,
        "height": pfh,
        "yolo_used": yolo_used,
        "persons_detected": len(players_out),
        "spectators_filtered": spectators_filtered,
        "players": players_out,
        "clusters": clusters_out,
        "groups": groups_compat,
    }


def _init_ocr_reader(ocr_engine: Optional[str]):
    if ocr_engine == "rapidocr":
        from rapidocr_onnxruntime import RapidOCR

        return ("rapidocr", RapidOCR())
    if ocr_engine == "easyocr":
        import easyocr

        return ("easyocr", easyocr.Reader(["en"], gpu=False))
    return (None, None)


def _filter_jersey_ocr_text(raw: str) -> Optional[str]:
    txt = str(raw or "").strip()
    if not txt:
        return None
    if not re.search(r"[0-9OISZB]", txt):
        return None
    cleaned = re.sub(r"[^A-Za-z0-9]", "", txt)
    if not cleaned or len(cleaned) > 3:
        return None
    return txt


def _auto_white_balance_bgr(crop_bgr: Any) -> Any:
    """Gentle clipped Gray-World white balance to reduce yellow/orange hall lighting cast."""
    import numpy as np

    if crop_bgr is None or crop_bgr.size == 0 or crop_bgr.ndim != 3:
        return crop_bgr
    arr = crop_bgr.astype(np.float32)
    means = arr.mean(axis=(0, 1))
    gray_mean = float(means.mean())
    if gray_mean < 10.0:
        return crop_bgr
    gains = np.clip(gray_mean / np.maximum(means, 10.0), 0.78, 1.28)
    balanced = np.clip(arr * gains.reshape((1, 1, 3)), 0, 255).astype(np.uint8)
    return balanced


def _best_contrast_gray(crop_bgr: Any) -> Any:
    """Choose the grayscale channel (Lab L or B/G/R) with strongest digit-vs-jersey contrast."""
    import cv2
    import numpy as np

    if crop_bgr is None or crop_bgr.size == 0:
        return None
    if crop_bgr.ndim == 2:
        return crop_bgr
    lab_l = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2LAB)[:, :, 0]
    b_ch, g_ch, r_ch = cv2.split(crop_bgr)
    best = lab_l
    best_score = -1.0
    for ch, bonus in ((lab_l, 1.04), (g_ch, 1.0), (r_ch, 1.0), (b_ch, 0.96)):
        p5, p95 = np.percentile(ch, (5, 95))
        score = float(p95 - p5) * bonus
        if score > best_score:
            best_score = score
            best = ch
    return best


def _enhance_crop_for_ocr(torso_bgr: Any, clahe: Any, min_crop_h: int = 112) -> tuple[Any, Any]:
    """Return (enhanced_gray_bgr, white_balanced_bgr) upscaled cleanly for jersey OCR."""
    import cv2

    wb = _auto_white_balance_bgr(torso_bgr)
    if wb.shape[0] < min_crop_h:
        scale_f = min(3.2, max(1.8, min_crop_h / float(max(1, wb.shape[0]))))
        wb = cv2.resize(wb, None, fx=scale_f, fy=scale_f, interpolation=cv2.INTER_CUBIC)
    gray = _best_contrast_gray(wb)
    enhanced = clahe.apply(gray)
    blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
    sharpened = cv2.addWeighted(enhanced, 1.45, blurred, -0.45, 0)
    return cv2.cvtColor(sharpened, cv2.COLOR_GRAY2BGR), wb


def _parse_ocr_box_height(box: Any) -> float:
    try:
        ys = [float(pt[1]) for pt in box]
        return max(1.0, max(ys) - min(ys))
    except Exception:
        return 1.0


def _run_ocr_on_crop_scored(
    engine_name: str,
    reader: Any,
    crop_bgr: Any,
    wb_bgr: Any = None,
    prefer_det: bool = True,
) -> list[tuple[str, float]]:
    """Run jersey OCR returning deduplicated (text, score) pairs sorted best-first."""
    if crop_bgr is None or crop_bgr.size == 0:
        return []
    scored: dict[str, float] = {}

    def _keep(text_val: str, score_val: float, boost: float = 1.0) -> None:
        kept = _filter_jersey_ocr_text(text_val)
        if not kept:
            return
        digits_only = re.sub(r"\D", "", kept)
        if len(digits_only) == len(re.sub(r"[^A-Za-z0-9]", "", kept)) and 1 <= len(digits_only) <= 2:
            d_bonus = 1.08 if len(digits_only) == 2 else 1.0
        else:
            d_bonus = 0.88
        eff_score = min(0.999, float(score_val) * boost * d_bonus)
        if eff_score > scored.get(kept, -1.0):
            scored[kept] = eff_score

    try:
        if engine_name == "rapidocr":
            ch = float(max(1, crop_bgr.shape[0]))
            cw = float(max(1, crop_bgr.shape[1]))

            def _run_det_rec(img: Any) -> None:
                if img is None or img.size == 0:
                    return
                out_det, _ = reader(img, use_det=True, use_cls=False, use_rec=True)
                if not out_det:
                    return
                ih = float(max(1, img.shape[0]))
                for item in out_det:
                    if not isinstance(item, (list, tuple)) or len(item) < 2:
                        continue
                    if len(item) >= 3:
                        box, text_val, score_val = item[0], str(item[1] or ""), float(item[2] or 0.0)
                        bh_norm = _parse_ocr_box_height(box) / ih
                        if bh_norm < 0.12:
                            continue
                        size_boost = 1.06 if bh_norm >= 0.25 else 0.98
                    else:
                        text_val, score_val = str(item[0] or ""), float(item[1] or 0.0)
                        size_boost = 1.0
                    if score_val >= 0.52:
                        _keep(text_val, score_val, boost=size_boost)

            def _run_rec_only(img: Any, boost: float = 0.98) -> None:
                if img is None or img.size == 0:
                    return
                out, _ = reader(img, use_det=False, use_cls=False, use_rec=True)
                if not out:
                    return
                for item in out:
                    if not isinstance(item, (list, tuple)) or len(item) < 2:
                        continue
                    if len(item) == 2:
                        text_val, score_val = str(item[0] or ""), float(item[1] or 0.0)
                    else:
                        text_val, score_val = str(item[1] or ""), float(item[2] or 0.0)
                    if score_val >= 0.62:
                        _keep(text_val, score_val, boost=boost)

            # 1) Single det+rec pass on best-contrast white-balanced crop (isolates digits from club name & sponsor!)
            if prefer_det and ch >= 44 and cw >= 32:
                _run_det_rec(crop_bgr)

            # 2) Fast rec_only on tight central band catches single digits ("7", "8") that det+rec may skip
            if not scored or max(scored.values(), default=0.0) < 0.78:
                if ch >= 28 and cw >= 22:
                    ty1, ty2 = int(ch * 0.18), int(ch * 0.76)
                    tx1, tx2 = int(cw * 0.18), int(cw * 0.82)
                    _run_rec_only(crop_bgr[ty1:ty2, tx1:tx2], boost=0.96)
                if not scored and wb_bgr is not None and wb_bgr.size > 0:
                    _run_rec_only(wb_bgr, boost=0.93)

            # 3) Fallback det+rec if not tried yet
            if not scored and not prefer_det:
                _run_det_rec(crop_bgr)
        elif engine_name == "easyocr":
            out = reader.readtext(crop_bgr, detail=1, allowlist="0123456789OISZB")
            if out:
                for entry in out:
                    if isinstance(entry, (list, tuple)) and len(entry) >= 3:
                        text_val, score_val = str(entry[1] or ""), float(entry[2] or 0.0)
                        if score_val >= 0.45:
                            _keep(text_val, score_val)
    except Exception:
        return []
    return sorted(scored.items(), key=lambda x: x[1], reverse=True)


def _run_ocr_on_crop(engine_name: str, reader: Any, crop_bgr: Any) -> list[str]:
    return [txt for txt, _sc in _run_ocr_on_crop_scored(engine_name, reader, crop_bgr, prefer_det=True)]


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
    target_jersey_number: Optional[int] = None,
    index_scope: str = "full_index",
    target_jerseys: Optional[list[int]] = None,
    own_color_hex: Optional[str] = None,
    opponent_color_hex: Optional[str] = None,
    referee_color_hex: Optional[str] = None,
    exclude_non_players: bool = True,
    kit_profiles: Optional[dict[str, Any]] = None,
    skip_pause_intervals: Optional[list[tuple[float, float]]] = None,
    resume_from_sec: float = 0.0,
    checkpoint_callback: Optional[Callable[[float, float, dict[str, Any]], None]] = None,
    should_pause_callback: Optional[Callable[[], bool]] = None,
    extra_yield_callback: Optional[Callable[[], float]] = None,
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
    opp_club = str(video.get("opponent_club") or "").strip()
    opp_level = str(video.get("opponent_team_level") or "").strip()
    norm_scope = str(index_scope or "full_index").strip().lower()
    if norm_scope not in ("full_index", "own_team", "target_players"):
        norm_scope = "full_index"

    # Load team colors & lineup-aware roster whitelist
    primary_hsv = hex_to_hsv_cv(_normalize_hex_color(own_color_hex) or "#1d4ed8")
    gk_hsv = hex_to_hsv_cv("#eab308")
    opponent_hsv = hex_to_hsv_cv(_normalize_hex_color(opponent_color_hex)) if _normalize_hex_color(opponent_color_hex) else None
    referee_hsv = hex_to_hsv_cv(_normalize_hex_color(referee_color_hex)) if _normalize_hex_color(referee_color_hex) else None
    learned_field: Optional[tuple[float, float, float]] = None
    learned_gk: Optional[tuple[float, float, float]] = None
    court_poly = _load_expanded_court_polygon(video.get("court_calibration_json"), margin=0.12) if exclude_non_players else None

    target_jersey_set: set[int] = set()
    if target_jerseys:
        for tj in target_jerseys:
            try:
                tj_i = int(tj)
                if 0 <= tj_i <= 99:
                    target_jersey_set.add(tj_i)
            except (TypeError, ValueError):
                pass

    target_pid_int: Optional[int] = int(target_player_id) if target_player_id not in (None, "", 0, "0") else None
    effective_target_num: Optional[int] = None
    if target_jersey_number not in (None, ""):
        try:
            tj_val = int(target_jersey_number)
            if 0 <= tj_val <= 99:
                effective_target_num = tj_val
                target_jersey_set.add(tj_val)
        except (TypeError, ValueError):
            effective_target_num = None

    with get_db() as conn:
        if team_id:
            trow = conn.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
            if trow:
                if not _normalize_hex_color(own_color_hex):
                    primary_hsv = hex_to_hsv_cv(trow["primary_color"])
                gk_hsv = hex_to_hsv_cv(trow["gk_color"])
                profile = safe_json_loads(trow["learned_hsv_json"], {})
                if not _normalize_hex_color(own_color_hex) and isinstance(profile.get("field"), list) and len(profile["field"]) == 3:
                    learned_field = tuple(float(v) for v in profile["field"])
                if isinstance(profile.get("goalkeeper"), list) and len(profile["goalkeeper"]) == 3:
                    learned_gk = tuple(float(v) for v in profile["goalkeeper"])
        players_by_num, roster_numbers, display_numbers, ambiguous_by_num = _load_video_roster_mapping(
            conn, video_id, team_id
        )
        # Single-player search: guarantee target player owns their jersey number unambiguously
        if target_pid_int is not None:
            tprow = conn.execute(
                "SELECT id, name, jersey_number, position, handedness, notes FROM players WHERE id = ?",
                (target_pid_int,),
            ).fetchone()
            if effective_target_num is None:
                if target_pid_int in display_numbers:
                    effective_target_num = int(display_numbers[target_pid_int])
                elif tprow and tprow["jersey_number"] is not None:
                    effective_target_num = int(tprow["jersey_number"])
            if tprow and effective_target_num is not None and 0 <= effective_target_num <= 99:
                players_by_num[effective_target_num] = {
                    "id": target_pid_int,
                    "name": tprow["name"],
                    "jersey_number": effective_target_num,
                    "position": tprow["position"],
                    "handedness": tprow["handedness"],
                    "notes": tprow["notes"],
                    "mapping_source": "target_search",
                }
                roster_numbers.add(effective_target_num)
                display_numbers[target_pid_int] = effective_target_num
                ambiguous_by_num.pop(effective_target_num, None)
                target_jersey_set.add(effective_target_num)
        max_existing_tid = int(
            conn.execute("SELECT COALESCE(MAX(track_id), 0) FROM player_tracks WHERE video_id = ?", (video_id,)).fetchone()[0] or 0
        ) if resume_from_sec > 0.05 else 0

    is_target_search = (target_pid_int is not None) or (norm_scope == "target_players" and bool(target_jersey_set))
    tid_offset = max_existing_tid if resume_from_sec > 0.05 else 0
    if is_target_search and effective_target_num is not None:
        update_job(job_id, progress=5.0, message=f"🔍 Lade Erkennung für #{effective_target_num}...")
    else:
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
    track_ocr_weighted_votes: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
    track_raw_ocr: dict[int, list[str]] = defaultdict(list)
    track_ocr_attempts: dict[int, int] = defaultdict(int)
    track_boost_sum: dict[int, float] = defaultdict(float)
    track_hex_samples: dict[int, list[str]] = defaultdict(list)
    track_gold_frames: dict[int, list[dict[str, Any]]] = defaultdict(list)
    gold_k = 5 if is_target_search else 3
    unknown_candidates: dict[int, dict[str, Any]] = {}

    safe_resume_sec = max(0.0, float(resume_from_sec or 0.0))
    frame_idx = int(round(safe_resume_sec * vid_fps)) if safe_resume_sec > 0.05 else 0
    if frame_idx > 0 and frame_idx < total_frames:
        cap.set(cv2.CAP_PROP_POS_MSEC, safe_resume_sec * 1000.0)
    processed = 0
    yolo_imgsz = effective_imgsz
    recognized_nums: set[int] = set()
    ocr_attempts = 0
    ocr_reads_total = 0
    detected_numbers_counts: Counter[int] = Counter()
    target_track_hits_set: set[int] = set()
    excluded_non_players = 0
    excluded_referees = 0
    paused_requested = False
    last_t_sec = safe_resume_sec
    last_checkpoint_t_sec = safe_resume_sec
    pauses_sorted = sorted(
        [(float(s), float(e)) for s, e in (skip_pause_intervals or []) if float(e) - float(s) >= 4.0],
        key=lambda x: x[0],
    )

    try:
        while frame_idx < total_frames:
            if is_job_cancelled(job_id):
                break
            if should_pause_callback is not None and should_pause_callback():
                paused_requested = True
                break
            # Fast skip: grab() avoids expensive BGR decoding for skipped frames!
            if frame_idx % stride != 0:
                if not cap.grab():
                    break
                frame_idx += 1
                continue

            t_sec = round(frame_idx / vid_fps, 2)
            last_t_sec = t_sec
            if pauses_sorted:
                in_pause = any((ps + 1.0) <= t_sec <= (pe - 1.0) for ps, pe in pauses_sorted)
                if in_pause:
                    if not cap.grab():
                        break
                    frame_idx += 1
                    continue

            ret, frame = cap.read()
            if not ret:
                break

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

                for tid_raw, box in zip(ids, xyxys):
                    tid = int(tid_raw) + tid_offset
                    x1, y1, x2, y2 = [max(0, int(v)) for v in box]
                    x2 = min(fw, x2)
                    y2 = min(fh, y2)
                    bw = x2 - x1
                    bh = y2 - y1
                    if bw < 16 or bh < 36:
                        continue

                    ar = bh / float(max(1, bw))
                    if exclude_non_players:
                        # Reject close-up spectator heads/shoulders (wide) or poles (super narrow)
                        if ar < 1.15 or ar > 5.0:
                            excluded_non_players += 1
                            continue
                        foot_cx = ((x1 + x2) * 0.5) / float(max(1, fw))
                        foot_cy = y2 / float(max(1, fh))
                        bh_norm = bh / float(max(1, fh))
                        if court_poly is not None:
                            if not _point_in_polygon(foot_cx, foot_cy, court_poly):
                                excluded_non_players += 1
                                continue
                        else:
                            # Reject upper-tribune spectators and tiny background crowd
                            if (foot_cy < 0.22 and bh_norm < 0.11) or bh_norm < 0.065:
                                excluded_non_players += 1
                                continue
                        if isinstance(kit_profiles, dict):
                            b_cut = float(kit_profiles.get("bottom_cut_y", 1.0) or 1.0)
                            if 0.45 <= b_cut < 0.99 and foot_cy > b_cut:
                                excluded_non_players += 1
                                continue
                            ignored_zones = kit_profiles.get("ignored_zones") or []
                            if ignored_zones and (foot_cy > 0.70 or foot_cy < 0.28 or foot_cx < 0.14 or foot_cx > 0.86):
                                hit_ignored = False
                                for iz in ignored_zones:
                                    if not isinstance(iz, dict):
                                        continue
                                    zx1 = int(float(iz.get("x", 0.0)) * fw)
                                    zy1 = int(float(iz.get("y", 0.0)) * fh)
                                    zx2 = int((float(iz.get("x", 0.0)) + float(iz.get("w", 0.0))) * fw)
                                    zy2 = int((float(iz.get("y", 0.0)) + float(iz.get("h", 0.0))) * fh)
                                    if _box_iou((x1, y1, x2, y2), (zx1, zy1, zx2, zy2)) >= 0.50:
                                        hit_ignored = True
                                        break
                                if hit_ignored:
                                    excluded_non_players += 1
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

                    # Tighter torso crop (cuts off black shorts & neck/head background)
                    tx1 = x1 + int(bw * 0.14)
                    tx2 = max(tx1 + 8, x2 - int(bw * 0.14))
                    ty1 = y1 + int(bh * 0.14)
                    ty2 = max(ty1 + 8, y1 + int(bh * 0.56))
                    torso = frame[ty1:ty2, tx1:tx2]
                    if torso.size == 0:
                        continue

                    hsv = cv2.cvtColor(torso, cv2.COLOR_BGR2HSV)
                    h_mean = float(np.median(hsv[:, :, 0]))
                    s_mean = float(np.median(hsv[:, :, 1]))
                    v_mean = float(np.median(hsv[:, :, 2]))
                    if isinstance(kit_profiles, dict) and kit_profiles:
                        kit_sample = _extract_kit_signature(frame, x1, y1, x2, y2)
                        t_label = _classify_kit_multi(
                            kit_sample,
                            kit_profiles,
                            (h_mean, s_mean, v_mean),
                            primary_hsv,
                            gk_hsv,
                            learned_field,
                            learned_gk,
                            opponent_hsv=opponent_hsv,
                            referee_hsv=referee_hsv,
                        )
                    else:
                        t_label = _classify_team(
                            (h_mean, s_mean, v_mean),
                            primary_hsv,
                            gk_hsv,
                            learned_field,
                            learned_gk,
                            opponent_hsv=opponent_hsv,
                            referee_hsv=referee_hsv,
                        )
                    track_team_votes[tid][t_label] += 1
                    med_bgr_torso = np.median(torso.reshape(-1, 3), axis=0)
                    jersey_hex_sample = _bgr_to_hex(med_bgr_torso)
                    if len(track_hex_samples[tid]) < 8:
                        track_hex_samples[tid].append(jersey_hex_sample)
                    field_ref = learned_field or primary_hsv
                    team_dist_val = round(float(_hsv_distance((h_mean, s_mean, v_mean), field_ref)), 3)

                    if t_label == "referee":
                        excluded_referees += 1
                        continue
                    if t_label == "non_player":
                        excluded_non_players += 1
                        continue

                    # Collect Top-K Gold-Frames per track (OCR runs once after tracking, skipping non-players & refs!)
                    min_bw = 18 if is_target_search else 24
                    min_bh = 42 if is_target_search else 54
                    min_sharp = 16.0 if is_target_search else 24.0
                    if ocr_engine and ocr_reader is not None and bw >= min_bw and bh >= min_bh:
                        gray = cv2.cvtColor(torso, cv2.COLOR_BGR2GRAY)
                        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
                        if sharpness >= min_sharp:
                            upright_bonus = 1.25 if (1.45 <= ar <= 3.4) else 0.90
                            quality = sharpness * math.sqrt(float(bw * bh)) * upright_bonus
                            glist = track_gold_frames[tid]
                            # Keep distinct poses (>= 0.25s apart) or upgrade a close duplicate
                            replaced_close = False
                            for gi, gf in enumerate(glist):
                                if abs(float(gf["t"]) - t_sec) < 0.25:
                                    replaced_close = True
                                    if quality > gf["quality"]:
                                        ctx_crop = _extract_context_crop_bgr(
                                            frame, x1, y1, x2, y2, expand=0.40, size=(180, 240), draw_box=True
                                        )
                                        glist[gi] = {
                                            "quality": quality,
                                            "sharpness": sharpness,
                                            "t": t_sec,
                                            "torso": torso.copy(),
                                            "ctx": ctx_crop.copy() if ctx_crop is not None else torso.copy(),
                                            "bbox": {
                                                "x": round(x1 / fw, 4),
                                                "y": round(y1 / fh, 4),
                                                "w": round(bw / fw, 4),
                                                "h": round(bh / fh, 4),
                                            },
                                            "jersey_hex": jersey_hex_sample,
                                            "team_dist": team_dist_val,
                                        }
                                    break
                            if not replaced_close:
                                if len(glist) < gold_k or quality > min(x["quality"] for x in glist):
                                    ctx_crop = _extract_context_crop_bgr(
                                        frame, x1, y1, x2, y2, expand=0.40, size=(180, 240), draw_box=True
                                    )
                                    glist.append({
                                        "quality": quality,
                                        "sharpness": sharpness,
                                        "t": t_sec,
                                        "torso": torso.copy(),
                                        "ctx": ctx_crop.copy() if ctx_crop is not None else torso.copy(),
                                        "bbox": {
                                            "x": round(x1 / fw, 4),
                                            "y": round(y1 / fh, 4),
                                            "w": round(bw / fw, 4),
                                            "h": round(bh / fh, 4),
                                        },
                                        "jersey_hex": jersey_hex_sample,
                                        "team_dist": team_dist_val,
                                    })
                                    glist.sort(key=lambda x: x["quality"], reverse=True)
                                    if len(glist) > gold_k:
                                        del glist[gold_k:]
                    track_ocr_attempts[tid] += 1

            processed += 1
            frame_idx += 1
            if processed % 120 == 0:
                gc.collect()
            if frame_yield > 0.0:
                time.sleep(frame_yield)
            if extra_yield_callback is not None:
                extra_y = float(extra_yield_callback() or 0.0)
                if extra_y > 0.0:
                    time.sleep(min(0.25, extra_y))
            if processed % 5 == 0:
                pct = min(74.0, 8.0 + (frame_idx / max(1, total_frames)) * 66.0)
                mm = int(t_sec // 60)
                ss = int(t_sec % 60)
                if is_target_search and effective_target_num is not None:
                    live_msg = f"🔍 Suche #{effective_target_num}: {mm}:{ss:02d} • {len(track_points)} Spuren gesammelt..."
                else:
                    live_msg = f"🔬 Spiel-Index: {mm}:{ss:02d} • {len(track_points)} Spuren (Gold-Frames)"
                update_job(
                    job_id,
                    progress=pct,
                    message=live_msg,
                )
                if checkpoint_callback is not None and (t_sec - last_checkpoint_t_sec) >= 120.0:
                    last_checkpoint_t_sec = t_sec
                    try:
                        checkpoint_callback(
                            t_sec,
                            pct,
                            {
                                "tracks_in_memory": len(track_points),
                                "recognized_numbers": sorted(int(n) for n in recognized_nums),
                                "excluded_non_players": excluded_non_players,
                                "excluded_referees": excluded_referees,
                            },
                        )
                    except Exception:
                        pass
    finally:
        cap.release()

    if is_job_cancelled(job_id):
        update_job(job_id, status="cancelled", message="KI-Analyse abgebrochen.")
        return {"cancelled": True, "tracks": 0, "clips_created": 0}

    # ------------------------------------------------------------------
    # Improvement A + C + D: Active court band filter -> Top-K Gold-Frame OCR -> Weighted voting
    # ------------------------------------------------------------------
    static_excluded_tids: set[int] = set()
    active_y_min = 0.0
    active_y_max = 1.0
    if exclude_non_players and court_poly is None:
        moving_foot_ys: list[float] = []
        for tid_m, pts_m in track_points.items():
            if len(pts_m) < 4:
                continue
            cxs_m = [float(p["x"]) + float(p["w"]) * 0.5 for p in pts_m]
            cys_m = [float(p["y"]) + float(p["h"]) * 0.5 for p in pts_m]
            if (max(cxs_m) - min(cxs_m)) >= 0.045 or (max(cys_m) - min(cys_m)) >= 0.045:
                moving_foot_ys.append(float(statistics.median([float(p["y"]) + float(p["h"]) for p in pts_m])))
        if len(moving_foot_ys) >= 3:
            active_y_min = max(0.0, min(moving_foot_ys) - 0.08)
            active_y_max = min(1.0, max(moving_foot_ys) + 0.08)

    valid_tids_for_save: list[tuple[int, str, list[dict[str, Any]]]] = []
    for tid, pts in track_points.items():
        if len(pts) < 3:
            continue
        team_label = track_team_votes[tid].most_common(1)[0][0] if track_team_votes[tid] else "unknown"
        if exclude_non_players:
            if team_label in ("referee", "non_player"):
                static_excluded_tids.add(int(tid))
                continue
            cxs = [float(p["x"]) + float(p["w"]) * 0.5 for p in pts]
            cys = [float(p["y"]) + float(p["h"]) * 0.5 for p in pts]
            fys = [float(p["y"]) + float(p["h"]) for p in pts]
            dx = max(cxs) - min(cxs)
            dy = max(cys) - min(cys)
            med_cx = statistics.median(cxs)
            med_cy = statistics.median(cys)
            med_fy = statistics.median(fys)
            in_edge_band = (med_cy < 0.25 or med_cy > 0.72 or med_cx < 0.05 or med_cx > 0.95)
            outside_active_band = (active_y_max > active_y_min) and (med_fy < active_y_min or med_fy > active_y_max)
            if dx < 0.032 and dy < 0.032 and (in_edge_band or outside_active_band):
                excluded_non_players += 1
                static_excluded_tids.add(int(tid))
                continue
        valid_tids_for_save.append((int(tid), team_label, pts))

    # Run dual-mode OCR strictly on Top-K Gold-Frames of valid player tracks!
    min_crop_h = 136 if is_target_search else 128
    if ocr_engine and ocr_reader is not None and valid_tids_for_save:
        total_valid = max(1, len(valid_tids_for_save))
        for idx_v, (tid, t_label, _pts) in enumerate(valid_tids_for_save):
            if is_job_cancelled(job_id):
                break
            if is_target_search or norm_scope == "full_index":
                team_ok = True
            elif norm_scope == "own_team":
                team_ok = t_label in ("own_field", "own_gk", "unknown")
            else:
                team_ok = t_label in ("own_field", "own_gk")
            if not team_ok:
                continue
            gframes = track_gold_frames.get(tid) or []
            strong_agreements: Counter[int] = Counter()
            for gf in gframes:
                ocr_attempts += 1
                enh_bgr, wb_bgr = _enhance_crop_for_ocr(gf["torso"], clahe, min_crop_h=min_crop_h)
                scored_reads = _run_ocr_on_crop_scored(ocr_engine, ocr_reader, enh_bgr, wb_bgr=wb_bgr, prefer_det=True)
                sharpness = float(gf["sharpness"])
                sharp_weight = min(2.0, max(0.5, sharpness / 45.0))
                t_sec = float(gf["t"])
                ctx_crop = gf.get("ctx")
                bbox_norm = gf.get("bbox")
                jersey_hex = str(gf.get("jersey_hex") or "")
                team_dist_val = float(gf.get("team_dist") or 0.0)
                top_agreed_now = False

                for txt, score_val in scored_reads[:2]:
                    ocr_reads_total += 1
                    if not re.search(r"[0-9OISZB]", txt):
                        continue
                    track_raw_ocr[tid].append(txt)
                    matched_num, boost = apply_ocr_learning(team_id, txt, roster_numbers)
                    parsed_vote: Optional[int] = None
                    if matched_num is not None:
                        parsed_vote = int(matched_num)
                        track_boost_sum[tid] += boost
                    else:
                        digits_clean = re.sub(r"[^0-9OISZB]", "", txt or "").translate(
                            str.maketrans({"O": "0", "I": "1", "S": "5", "Z": "2", "B": "8"})
                        )
                        digits_only = re.sub(r"\D", "", digits_clean)
                        if 1 <= len(digits_only) <= 2:
                            pn = int(digits_only)
                            if 0 <= pn <= 99:
                                detected_numbers_counts[pn] += 1
                                if pn in target_jersey_set or (effective_target_num is not None and pn == effective_target_num):
                                    parsed_vote = pn
                                elif norm_scope == "full_index":
                                    # Accept clean high-confidence opponent/unrostered jersey numbers in full_index
                                    if score_val >= 0.72 and len(digits_only) == len(re.sub(r"[^A-Za-z0-9]", "", txt)):
                                        parsed_vote = pn

                    if parsed_vote is not None:
                        track_ocr_votes[tid][parsed_vote] += 1
                        track_ocr_weighted_votes[tid][parsed_vote] += float(score_val) * sharp_weight
                        recognized_nums.add(parsed_vote)
                        detected_numbers_counts[parsed_vote] += 1
                        if effective_target_num is not None and parsed_vote == effective_target_num:
                            target_track_hits_set.add(int(tid))
                        if score_val >= 0.84:
                            strong_agreements[parsed_vote] += 1
                            if strong_agreements[parsed_vote] >= 2:
                                top_agreed_now = True

                    # Record unknown candidate if not in team roster
                    if (roster_numbers or norm_scope == "full_index") and t_label != "referee":
                        digits_raw = re.sub(r"\D", "", txt or "")
                        if 1 <= len(digits_raw) <= 2:
                            unk_num = int(digits_raw)
                            if 0 <= unk_num <= 99 and unk_num not in roster_numbers:
                                entry = unknown_candidates.get(unk_num)
                                if entry is None:
                                    unknown_candidates[unk_num] = {
                                        "detected_number": unk_num,
                                        "occurrences": 1,
                                        "first_seen": t_sec,
                                        "last_seen": t_sec,
                                        "raw_ocr": [txt],
                                        "best_sharpness": sharpness,
                                        "best_ocr_score": float(score_val),
                                        "best_crop": ctx_crop.copy() if ctx_crop is not None else gf["torso"].copy(),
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
                                    entry["first_seen"] = min(entry["first_seen"], t_sec)
                                    entry["last_seen"] = max(entry["last_seen"], t_sec)
                                    entry["best_ocr_score"] = max(float(entry.get("best_ocr_score", 0.0)), float(score_val))
                                    entry["track_ids"].add(int(tid))
                                    if txt not in entry["raw_ocr"] and len(entry["raw_ocr"]) < 8:
                                        entry["raw_ocr"].append(txt)
                                    if ctx_crop is not None and len(entry["crops"]) < 6 and (t_sec - entry["last_crop_t"]) >= 0.15:
                                        entry["crops"].append(ctx_crop.copy())
                                        entry["last_crop_t"] = t_sec
                                    if sharpness > entry["best_sharpness"]:
                                        entry["best_sharpness"] = sharpness
                                        entry["best_crop"] = ctx_crop.copy() if ctx_crop is not None else gf["torso"].copy()
                                        entry["best_track_id"] = int(tid)
                                        entry["best_timestamp"] = t_sec
                                        entry["best_bbox"] = bbox_norm
                                        entry["jersey_color_hex"] = jersey_hex
                                        entry["team_color_dist"] = team_dist_val
                if top_agreed_now:
                    break
            if idx_v % 4 == 0:
                update_job(
                    job_id,
                    progress=74.0 + ((idx_v + 1) / total_valid) * 20.0,
                    message=f"🔢 Lese Gold-Frames: {idx_v + 1}/{total_valid} Spieler ({len(recognized_nums)} Nummern)",
                )
    track_gold_frames.clear()

    if is_job_cancelled(job_id):
        update_job(job_id, status="cancelled", message="KI-Analyse abgebrochen.")
        return {"cancelled": True, "tracks": 0, "clips_created": 0}

    # Save tracks, auto-stints & optional AI suggestion clips
    saved_tracks = 0
    created_clips = 0
    created_clip_ids: list[int] = []
    stints_created = 0
    now = utc_now_iso()
    video_dur = float(video.get("duration") or last_t_sec or 0.0)

    with get_db() as conn:
        if safe_resume_sec <= 0.05:
            conn.execute("DELETE FROM player_tracks WHERE video_id = ?", (video_id,))
            conn.execute("DELETE FROM player_stints WHERE video_id = ? AND source = 'ai_track'", (video_id,))

        player_sightings: dict[int, list[tuple[float, float, float, str]]] = defaultdict(list)
        player_presence: dict[int, list[tuple[float, float]]] = defaultdict(list)

        for tid, team_label, pts in valid_tids_for_save:
            pred_num: Optional[int] = None
            pred_player_id: Optional[int] = None
            confidence = 0.0
            raw_ocr = ", ".join(dict.fromkeys(track_raw_ocr[tid][:5]))
            hex_votes = Counter(track_hex_samples.get(tid) or [])
            track_hex = hex_votes.most_common(1)[0][0] if hex_votes else ""

            if track_ocr_weighted_votes[tid]:
                w_map = track_ocr_weighted_votes[tid]
                top_num, top_w = max(w_map.items(), key=lambda x: x[1])
                total_w = sum(w_map.values())
                total_v = sum(track_ocr_votes[tid].values())
                pred_num = int(top_num)
                confidence = min(0.99, (top_w / max(1e-6, total_w)) * 0.72 + min(0.27, track_boost_sum[tid] / max(1, total_v)))
                if team_label in ("own_field", "own_gk", "unknown") or is_target_search:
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
                    (video_id, track_id, player_id, raw_ocr, predicted_number, confidence, team_label, points_json,
                     jersey_color_hex, opponent_club, opponent_team_level)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    video_id,
                    int(tid),
                    pred_player_id,
                    raw_ocr,
                    pred_num,
                    round(confidence, 3),
                    team_label,
                    safe_json_dumps(pts),
                    track_hex,
                    opp_club if team_label == "opponent" else "",
                    opp_level if team_label == "opponent" else "",
                ),
            )
            saved_tracks += 1

            if pred_player_id is not None:
                p_first = max(0.0, float(pts[0]["t"]))
                p_last = max(p_first, float(pts[-1]["t"]))
                player_presence[pred_player_id].append((p_first, p_last))

            if create_clips and pred_player_id is not None:
                if target_pid_int is not None and pred_player_id != target_pid_int:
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
                    cur_c = conn.execute(
                        """
                        INSERT INTO clips
                            (video_id, start_time, end_time, title, player_id, play_id, tags_json,
                             defense_system, rating, notes, source, ai_confidence, raw_ocr_text, confirmed, created_at)
                        VALUES (?, ?, ?, ?, ?, NULL, '["szene"]', '', 'neutral', 'Automatisch erkannt – bitte bestätigen/korrigieren.',
                                'ai_suggestion', ?, ?, 0, ?)
                        """,
                        (video_id, round(s, 2), round(e, 2), f"KI: {pname}", pid, round(conf, 3), raw, now),
                    )
                    created_clip_ids.append(int(cur_c.lastrowid))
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
        if cand_tids and cand_tids.issubset(assigned_track_ids | static_excluded_tids):
            continue
        # Noise suppression: skip single low-confidence OCR guesses in full_index
        if norm_scope == "full_index" and not is_target_search:
            if int(entry.get("occurrences", 1)) == 1 and float(entry.get("best_ocr_score", 0.0)) < 0.72:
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
                             candidate_role, opponent_club, opponent_team_level,
                             status, resolved_player_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)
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
                            "opponent" if (
                                bool(track_team_votes.get(entry.get("best_track_id")))
                                and track_team_votes[entry.get("best_track_id")].most_common(1)[0][0] in ("opponent", "opp_gk")
                            ) else "",
                            opp_club,
                            opp_level,
                            now,
                        ),
                    )
                    saved_unknowns += 1

    reason_hint = ""
    if created_clips == 0:
        if saved_tracks == 0:
            reason_hint = "no_persons_detected"
        elif ocr_attempts == 0:
            reason_hint = "players_too_small_or_blurry"
        elif not detected_numbers_counts:
            reason_hint = "no_numbers_readable"
        else:
            reason_hint = "target_number_not_seen"

    summary_payload = {
        "target_player_id": target_pid_int,
        "target_jersey_number": effective_target_num,
        "index_scope": norm_scope,
        "paused": paused_requested,
        "checkpoint_sec": round(last_t_sec, 2),
        "frames_processed": processed,
        "tracks_saved": saved_tracks,
        "ocr_attempts": ocr_attempts,
        "ocr_reads_total": ocr_reads_total,
        "recognized_numbers": sorted(int(n) for n in recognized_nums),
        "detected_numbers_counts": {str(k): int(v) for k, v in detected_numbers_counts.most_common(12)},
        "target_hits": len(target_track_hits_set),
        "clips_created": created_clips,
        "created_clip_ids": created_clip_ids,
        "excluded_non_players": excluded_non_players,
        "excluded_referees": excluded_referees,
        "reason_hint": reason_hint,
        "stints_created": stints_created,
        "unknown_candidates_saved": saved_unknowns,
        "ambiguous_numbers": {str(k): [p["name"] for p in v] for k, v in ambiguous_by_num.items()},
        "ocr_engine": ocr_engine,
        "cpu_profile": norm_profile,
        "cpu_threads": threads,
        "yolo_imgsz": effective_imgsz,
    }

    with get_db() as conn:
        if paused_requested:
            conn.execute(
                """
                UPDATE videos
                SET analysis_status = 'partial', analysis_progress_sec = ?, analysis_scope = ?, index_summary_json = ?
                WHERE id = ?
                """,
                (round(last_t_sec, 2), norm_scope, safe_json_dumps(summary_payload), video_id),
            )
        else:
            conn.execute(
                """
                UPDATE videos
                SET analysis_status = 'indexed', analysis_progress_sec = ?, analysis_scope = ?, index_summary_json = ?
                WHERE id = ?
                """,
                (round(max(video_dur, last_t_sec), 2), norm_scope, safe_json_dumps(summary_payload), video_id),
            )

    if not paused_requested:
        from .video_fingerprint import record_analyzed_module

        record_analyzed_module(video_id, "stage_b", scope=norm_scope, set_engine_version=True)

    if checkpoint_callback is not None:
        try:
            pct_final = min(99.0, 8.0 + (frame_idx / max(1, total_frames)) * 86.0) if paused_requested else 100.0
            checkpoint_callback(round(last_t_sec, 2), pct_final, summary_payload)
        except Exception:
            pass

    return summary_payload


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
    target_jersey_number: Optional[int] = None,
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
                    target_jersey_number=target_jersey_number,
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
                    target_jersey_number=target_jersey_number,
                )
                combined["stage_b"] = res_b
                if res_b.get("cancelled"):
                    return
            done_msg = "Analyse abgeschlossen."
            if "stage_b" in combined:
                sb = combined["stage_b"]
                c_cnt = int(sb.get("clips_created", 0))
                t_cnt = int(sb.get("tracks_saved", 0))
                t_num = sb.get("target_jersey_number")
                if t_num is not None:
                    done_msg = f"Suche #{t_num} fertig: {c_cnt} Szenen gefunden ({t_cnt} Spuren geprüft)."
                else:
                    done_msg = f"Tiefen-Analyse fertig: {c_cnt} Spieler-Clips & {t_cnt} Spuren bereit!"
            update_job(job_id, progress=100.0, status="completed", message=done_msg, result=combined)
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
