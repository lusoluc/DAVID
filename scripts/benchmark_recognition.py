#!/usr/bin/env python3
"""Read-only real-world recognition benchmark across demo handball videos.

Splits videos cleanly into:
  - DEV halls (failure crop diagnostics allowed for pipeline tuning)
  - HOLDOUT halls (untouched until evaluation — honest generalization check)

Writes ALL outputs (JSON reports, temp DB, crop contact sheets) inside --out-dir.
Never modifies source videos or the user's data/ directory.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys
import time
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

HOLDOUT_SUBSTRINGS = ("mtg wangen", "växjö hf", "vaxjo hf")
VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}


def _is_holdout(name: str) -> bool:
    low = name.lower()
    return any(s in low for s in HOLDOUT_SUBSTRINGS)


def _make_contact_sheet(tiles: list[tuple[Any, str]], out_path: Path, cols: int = 6, tile_w: int = 160, tile_h: int = 190) -> bool:
    import cv2
    import numpy as np

    if not tiles:
        return False
    rows = max(1, math.ceil(len(tiles) / cols))
    canvas = np.full((rows * tile_h, cols * tile_w, 3), (22, 24, 30), dtype=np.uint8)
    for idx, (img, label) in enumerate(tiles[: rows * cols]):
        r = idx // cols
        c = idx % cols
        x0 = c * tile_w
        y0 = r * tile_h
        if img is not None and img.size > 0:
            avail_h = tile_h - 28
            ih, iw = img.shape[:2]
            scale = min((tile_w - 8) / max(1, iw), (avail_h - 4) / max(1, ih))
            nw = max(1, int(round(iw * scale)))
            nh = max(1, int(round(ih * scale)))
            resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1.0 else cv2.INTER_CUBIC)
            ox = x0 + (tile_w - nw) // 2
            oy = y0 + (avail_h - nh) // 2 + 2
            canvas[oy : oy + nh, ox : ox + nw] = resized
        cv2.putText(canvas, label[:22], (x0 + 6, y0 + tile_h - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (230, 235, 245), 1, cv2.LINE_AA)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    return True


def _sample_dev_crop_sheets(
    videos_info: list[dict[str, Any]],
    tmp_db_tracks_by_vid: dict[int, list[dict[str, Any]]],
    out_dir: Path,
    tag: str,
) -> None:
    """Extract torso crop contact sheets from DEV halls ONLY (failed vs succeeded tracks)."""
    import cv2

    failed_tiles: list[tuple[Any, str]] = []
    ok_tiles: list[tuple[Any, str]] = []

    for v in videos_info:
        if v["split"] != "dev":
            continue
        vid = int(v["video_id"])
        tracks = tmp_db_tracks_by_vid.get(vid, [])
        if not tracks:
            continue
        cap = cv2.VideoCapture(v["path"])
        if not cap.isOpened():
            continue
        try:
            short_hall = v["name"].split(" ")[0][:8]
            for tr in tracks:
                has_num = tr.get("predicted_number") is not None
                if has_num and len(ok_tiles) >= 18:
                    continue
                if (not has_num) and len(failed_tiles) >= 24:
                    continue
                pts = tr.get("points") or []
                if not pts:
                    continue
                mid_p = pts[len(pts) // 2]
                t_sec = float(mid_p.get("t", 0.0))
                cap.set(cv2.CAP_PROP_POS_MSEC, t_sec * 1000.0)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue
                fh, fw = frame.shape[:2]
                x1 = max(0, int(mid_p["x"] * fw))
                y1 = max(0, int(mid_p["y"] * fh))
                bw = max(4, int(mid_p["w"] * fw))
                bh = max(4, int(mid_p["h"] * fh))
                tx1 = x1 + int(bw * 0.12)
                tx2 = min(fw, max(tx1 + 8, x1 + bw - int(bw * 0.12)))
                ty1 = y1 + int(bh * 0.12)
                ty2 = min(fh, max(ty1 + 8, y1 + int(bh * 0.62)))
                crop = frame[ty1:ty2, tx1:tx2]
                if crop.size == 0:
                    continue
                if has_num:
                    ok_tiles.append((crop.copy(), f"{short_hall} #{tr['predicted_number']} {tr['confidence']:.2f}"))
                else:
                    lbl = f"{short_hall} {bw}x{bh} {tr['team_label'][:3]}"
                    failed_tiles.append((crop.copy(), lbl))
        finally:
            cap.release()

    _make_contact_sheet(failed_tiles, out_dir / f"{tag}_dev_failed_crops.jpg", cols=6)
    _make_contact_sheet(ok_tiles, out_dir / f"{tag}_dev_success_crops.jpg", cols=6)


def _summarize_split(rows: list[dict[str, Any]], split_name: str) -> dict[str, Any]:
    subset = [r for r in rows if r["split"] == split_name]
    if not subset:
        return {}
    tracks = sum(r["tracks_saved"] for r in subset)
    with_num = sum(r["tracks_with_number"] for r in subset)
    ocr_att = sum(r["ocr_attempts"] for r in subset)
    ocr_reads = sum(r["ocr_reads_total"] for r in subset)
    excl_np = sum(r["excluded_non_players"] for r in subset)
    elapsed = sum(r["elapsed_sec"] for r in subset)
    uniq_sum = sum(r["unique_numbers_count"] for r in subset)
    return {
        "videos": len(subset),
        "tracks_saved": tracks,
        "tracks_with_number": with_num,
        "track_number_rate_pct": round((with_num / max(1, tracks)) * 100.0, 1),
        "unique_numbers_sum": uniq_sum,
        "ocr_attempts": ocr_att,
        "ocr_reads_total": ocr_reads,
        "excluded_non_players": excl_np,
        "elapsed_sec": round(elapsed, 1),
    }


def _print_table(rows: list[dict[str, Any]], tag: str) -> None:
    print(f"\n=== BENCHMARK [{tag.upper()}] ===")
    print(f"{'Split':<8} {'Video':<30} {'Res':<10} {'Trk':>4} {'#Trk':>4} {'Rate%':>6} {'Uniq':>4} {'OCR':>5} {'ExNP':>5} {'Sec':>6}")
    print("-" * 92)
    for r in rows:
        vshort = r["name"][:29]
        print(
            f"{r['split']:<8} {vshort:<30} {r['res']:<10} "
            f"{r['tracks_saved']:>4} {r['tracks_with_number']:>4} {r['track_number_rate_pct']:>5.1f}% "
            f"{r['unique_numbers_count']:>4} {r['ocr_attempts']:>5} {r['excluded_non_players']:>5} {r['elapsed_sec']:>5.1f}s"
        )
    print("-" * 92)
    for sp in ("dev", "holdout"):
        sm = _summarize_split(rows, sp)
        if sm:
            print(
                f"{sp.upper():<8} {'TOTAL (' + str(sm['videos']) + ' vids)':<30} {'':<10} "
                f"{sm['tracks_saved']:>4} {sm['tracks_with_number']:>4} {sm['track_number_rate_pct']:>5.1f}% "
                f"{sm['unique_numbers_sum']:>4} {sm['ocr_attempts']:>5} {sm['excluded_non_players']:>5} {sm['elapsed_sec']:>5.1f}s"
            )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--videos-dir", default=str(ROOT_DIR / "videos"))
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--seconds", type=float, default=20.0)
    parser.add_argument("--sample-fps", type=float, default=2.0)
    parser.add_argument("--tag", default="baseline")
    parser.add_argument("--compare", default="", help="Optional path to baseline *_report.json for diff summary")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_data = out_dir / f"tmp_data_{args.tag}"
    if tmp_data.exists():
        shutil.rmtree(tmp_data, ignore_errors=True)
    tmp_data.mkdir(parents=True, exist_ok=True)
    os.environ["DAVID_DATA_DIR"] = str(tmp_data)

    # Copy YOLOv8n weights read-only into temp data dir
    src_model = ROOT_DIR / "data" / "models" / "yolov8n.pt"
    if src_model.exists():
        dst_models = tmp_data / "models"
        dst_models.mkdir(parents=True, exist_ok=True)
        shutil.copy2(str(src_model), str(dst_models / "yolov8n.pt"))

    import cv2

    from backend.analyzer import create_job, run_stage_b_yolo_ocr
    from backend.db import get_db, init_db, safe_json_loads, utc_now_iso

    init_db()
    videos_dir = Path(args.videos_dir)
    files = sorted([p for p in videos_dir.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTS], key=lambda p: p.name.lower())
    if not files:
        raise SystemExit(f"No videos found in {videos_dir}")

    rows: list[dict[str, Any]] = []
    videos_info: list[dict[str, Any]] = []
    tracks_by_vid: dict[int, list[dict[str, Any]]] = {}

    now = utc_now_iso()
    with get_db() as conn:
        team_id = conn.execute("SELECT id FROM teams LIMIT 1").fetchone()[0]

    for fp in files:
        cap = cv2.VideoCapture(str(fp))
        if not cap.isOpened():
            continue
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
        fw = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        fh = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        fcnt = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        dur = fcnt / max(1.0, fps) if fcnt > 0 else 0.0
        start_sec = round(min(max(0.0, dur * 0.25), max(0.0, dur - args.seconds - 1.0)), 1)
        cap.set(cv2.CAP_PROP_POS_MSEC, start_sec * 1000.0)
        ok_f, sample_f = cap.read()
        mean_luma = round(float(cv2.cvtColor(sample_f, cv2.COLOR_BGR2GRAY).mean()), 1) if ok_f and sample_f is not None else 0.0
        cap.release()

        with get_db() as conn:
            vid_id = int(
                conn.execute(
                    """
                    INSERT INTO videos (team_id, title, file_path, duration, width, height, fps, has_audio, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (team_id, fp.stem, str(fp), round(dur, 2), fw, fh, round(fps, 2), now),
                ).lastrowid
            )

        video_dict = {
            "id": vid_id,
            "team_id": team_id,
            "title": fp.stem,
            "file_path": str(fp),
            "duration": dur,
            "fps": fps,
        }
        split = "holdout" if _is_holdout(fp.name) else "dev"
        print(f"[RUN] ({split}) {fp.name} | {fw}x{fh}@{fps:.1f} | luma={mean_luma} | {start_sec:.1f}s -> {start_sec + args.seconds:.1f}s")

        jid = create_job("analyze", vid_id, f"bench-{args.tag}")
        t0 = time.perf_counter()
        res = run_stage_b_yolo_ocr(
            jid,
            video_dict,
            sample_fps=args.sample_fps,
            max_minutes=(start_sec + args.seconds) / 60.0,
            create_clips=False,
            cpu_profile="balanced",
            index_scope="full_index",
            exclude_non_players=True,
            resume_from_sec=start_sec,
        )
        elapsed = round(time.perf_counter() - t0, 2)

        with get_db() as conn:
            trows = conn.execute(
                "SELECT track_id, predicted_number, confidence, team_label, raw_ocr, points_json FROM player_tracks WHERE video_id = ?",
                (vid_id,),
            ).fetchall()

        tr_list = []
        with_num = 0
        uniq_nums: set[int] = set()
        for tr in trows:
            pnum = tr["predicted_number"]
            if pnum is not None:
                with_num += 1
                uniq_nums.add(int(pnum))
            tr_list.append({
                "track_id": tr["track_id"],
                "predicted_number": pnum,
                "confidence": float(tr["confidence"] or 0.0),
                "team_label": str(tr["team_label"] or "unknown"),
                "raw_ocr": str(tr["raw_ocr"] or ""),
                "points": safe_json_loads(tr["points_json"], []),
            })
        tracks_by_vid[vid_id] = tr_list

        row = {
            "name": fp.name,
            "split": split,
            "video_id": vid_id,
            "res": f"{fw}x{fh}",
            "fps": round(fps, 1),
            "luma": mean_luma,
            "start_sec": start_sec,
            "window_sec": args.seconds,
            "elapsed_sec": elapsed,
            "tracks_saved": len(tr_list),
            "tracks_with_number": with_num,
            "track_number_rate_pct": round((with_num / max(1, len(tr_list))) * 100.0, 1),
            "unique_numbers_count": len(uniq_nums),
            "unique_numbers": sorted(uniq_nums),
            "ocr_attempts": int(res.get("ocr_attempts", 0)),
            "ocr_reads_total": int(res.get("ocr_reads_total", 0)),
            "excluded_non_players": int(res.get("excluded_non_players", 0)),
            "excluded_referees": int(res.get("excluded_referees", 0)),
        }
        rows.append(row)
        videos_info.append({"video_id": vid_id, "name": fp.name, "path": str(fp), "split": split})

    _sample_dev_crop_sheets(videos_info, tracks_by_vid, out_dir, args.tag)
    _print_table(rows, args.tag)

    report = {
        "tag": args.tag,
        "seconds": args.seconds,
        "sample_fps": args.sample_fps,
        "summary_dev": _summarize_split(rows, "dev"),
        "summary_holdout": _summarize_split(rows, "holdout"),
        "videos": rows,
    }
    report_path = out_dir / f"{args.tag}_report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\n[SAVED] {report_path}")

    if args.compare and Path(args.compare).exists():
        base = json.loads(Path(args.compare).read_text(encoding="utf-8"))
        print("\n=== COMPARISON (BASELINE -> AFTER) ===")
        for sp in ("dev", "holdout"):
            b = base.get(f"summary_{sp}") or {}
            a = report.get(f"summary_{sp}") or {}
            if not b or not a:
                continue
            print(
                f"  {sp.upper():<7} | Rate: {b['track_number_rate_pct']:>5.1f}% -> {a['track_number_rate_pct']:>5.1f}% "
                f"| #Trk: {b['tracks_with_number']:>3} -> {a['tracks_with_number']:>3} "
                f"| Uniq: {b['unique_numbers_sum']:>3} -> {a['unique_numbers_sum']:>3} "
                f"| OCR calls: {b['ocr_attempts']:>4} -> {a['ocr_attempts']:>4} "
                f"| ExNP: {b['excluded_non_players']:>4} -> {a['excluded_non_players']:>4} "
                f"| Time: {b['elapsed_sec']:>5.1f}s -> {a['elapsed_sec']:>5.1f}s"
            )

    shutil.rmtree(tmp_data, ignore_errors=True)


if __name__ == "__main__":
    main()
