#!/usr/bin/env python3
"""Build optimized photorealistic WebP/JPG stills and seamless FFmpeg cinema video loops
into website/assets/media/ for david.carloslucas.de.

Inputs: 5 verified Nano Banana 3 European indoor handball documentary photographs.
Outputs (all zero-CDN, Cloudflare-ready, faststart muted H.264):
  - arena-jumpshot.{webp,jpg}        (1600x900)
  - goalkeeper-save.{webp,jpg}       (1600x900)
  - locker-room-tablet.{webp,jpg}    (1600x900)
  - sideline-phone.{webp,jpg}        (1600x900)
  - tribune-match.{webp,jpg}         (1600x900)
  - hero-arena.mp4                   (1280x720, 25fps, ~11.4s seamless 3-shot montage)
  - hero-arena-poster.{webp,jpg}     (1280x720)
  - locker-room.mp4                  (1280x720, 25fps, 8.0s seamless loop)
  - locker-room-poster.{webp,jpg}    (1280x720)
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "website" / "assets" / "media"
ART_DIR = Path(r"C:\Users\Admin\.gemini\antigravity\brain\ea510884-efda-4c63-895d-3aaf5306fcba")

SOURCES: dict[str, Path] = {
    "arena-jumpshot": ART_DIR / "european_handball_jump_shot_v3_1798631618582.jpg",
    "goalkeeper-save": ART_DIR / "handball_goalkeeper_dive_hero_v2_1798631810777.jpg",
    "locker-room-tablet": ART_DIR / "handball_halftime_locker_room_1798631908124.jpg",
    "sideline-phone": ART_DIR / "handball_sideline_coach_v2_1798632049014.jpg",
    "tribune-match": ART_DIR / "european_handball_match_tribune_v2_1798632191340.jpg",
}


def find_ffmpeg() -> str:
    ff = shutil.which("ffmpeg")
    if not ff:
        raise RuntimeError("FFmpeg not found on PATH.")
    return ff


def export_stills() -> dict[str, Path]:
    """Export crisp 1600x900 WebP + JPG stills with exact 16:9 cover crop."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    exported: dict[str, Path] = {}
    for slug, src in SOURCES.items():
        if not src.is_file():
            raise FileNotFoundError(f"Missing Nano Banana 3 photo: {src}")
        img = Image.open(src).convert("RGB")
        fitted = ImageOps.fit(img, (1600, 900), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))

        webp_path = OUT_DIR / f"{slug}.webp"
        jpg_path = OUT_DIR / f"{slug}.jpg"
        fitted.save(webp_path, format="WEBP", quality=84, method=6)
        fitted.save(jpg_path, format="JPEG", quality=85, optimize=True, progressive=True)
        exported[slug] = jpg_path
        print(
            f"  [still] {slug}: WebP {webp_path.stat().st_size / 1024:.0f} KB | "
            f"JPG {jpg_path.stat().st_size / 1024:.0f} KB"
        )
    return exported


def run_ffmpeg(ffmpeg: str, args: list[str], label: str) -> None:
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg failed ({label}):\n{res.stderr}")


def build_hero_montage(ffmpeg: str, stills: dict[str, Path]) -> None:
    """Build ~11.4s seamless 3-shot cinema montage (FFmpeg 4.2.3 compatible — zero xfade needed!)."""
    tmp = Path(tempfile.mkdtemp(prefix="david_hero_vid_"))
    try:
        # Render 3 smooth Ken-Burns clips with crisp fade-in/fade-out dipped to Broadcast Carbon #0A0B0E
        shots = [
            (
                "shot1.mp4",
                stills["arena-jumpshot"],
                4.0,
                "scale=2560:-1:flags=lanczos,"
                "zoompan=z='1.02+0.075*(on/100)':x='iw/2-(iw/zoom/2)-(iw*0.025)*(on/100)':y='ih/2-(ih/zoom/2)-(ih*0.012)*(on/100)':d=100:s=1280x720:fps=25,"
                "eq=contrast=1.07:saturation=1.04:brightness=-0.04,vignette=PI/5,"
                "fade=t=in:st=0:d=0.45:color=#0A0B0E,fade=t=out:st=3.55:d=0.45:color=#0A0B0E,format=yuv420p",
            ),
            (
                "shot2.mp4",
                stills["goalkeeper-save"],
                3.8,
                "scale=2560:-1:flags=lanczos,"
                "zoompan=z='1.08-0.06*(on/95)':x='iw/2-(iw/zoom/2)+(iw*0.02)*(1-on/95)':y='ih/2-(ih/zoom/2)':d=95:s=1280x720:fps=25,"
                "eq=contrast=1.08:saturation=1.03:brightness=-0.04,vignette=PI/5,"
                "fade=t=in:st=0:d=0.45:color=#0A0B0E,fade=t=out:st=3.35:d=0.45:color=#0A0B0E,format=yuv420p",
            ),
            (
                "shot3.mp4",
                stills["tribune-match"],
                3.8,
                "scale=2560:-1:flags=lanczos,"
                "zoompan=z='1.02+0.065*(on/95)':x='iw/2-(iw/zoom/2)+(iw*0.03)*(on/95)':y='ih/2-(ih/zoom/2)':d=95:s=1280x720:fps=25,"
                "eq=contrast=1.06:saturation=1.04:brightness=-0.05,vignette=PI/5,"
                "fade=t=in:st=0:d=0.45:color=#0A0B0E,fade=t=out:st=3.35:d=0.45:color=#0A0B0E,format=yuv420p",
            ),
        ]

        concat_list = tmp / "list.txt"
        lines: list[str] = []
        for fname, src, dur, vf in shots:
            out_clip = tmp / fname
            run_ffmpeg(
                ffmpeg,
                [
                    "-loop", "1", "-i", str(src),
                    "-vf", vf,
                    "-t", str(dur),
                    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-an",
                    str(out_clip),
                ],
                fname,
            )
            lines.append(f"file '{out_clip.as_posix()}'")

        concat_list.write_text("\n".join(lines) + "\n", encoding="utf-8")
        hero_mp4 = OUT_DIR / "hero-arena.mp4"
        run_ffmpeg(
            ffmpeg,
            [
                "-f", "concat", "-safe", "0", "-i", str(concat_list),
                "-c:v", "libx264", "-profile:v", "main", "-level", "3.1",
                "-preset", "slow", "-crf", "27",
                "-maxrate", "1750k", "-bufsize", "3500k",
                "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart",
                str(hero_mp4),
            ],
            "hero-arena.mp4",
        )

        # Crisp poster from the full-brightness jump-shot action frame
        poster_webp = OUT_DIR / "hero-arena-poster.webp"
        poster_jpg = OUT_DIR / "hero-arena-poster.jpg"
        p_img = ImageOps.fit(Image.open(stills["arena-jumpshot"]).convert("RGB"), (1280, 720), method=Image.Resampling.LANCZOS)
        p_img.save(poster_webp, format="WEBP", quality=80, method=6)
        p_img.save(poster_jpg, format="JPEG", quality=82, optimize=True, progressive=True)

        print(
            f"  [video] hero-arena.mp4: {hero_mp4.stat().st_size / (1024 * 1024):.2f} MB | "
            f"poster WebP {poster_webp.stat().st_size / 1024:.0f} KB"
        )
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def build_locker_room_loop(ffmpeg: str, stills: dict[str, Path]) -> None:
    """Build 8.0s seamless periodic sin/cos Ken-Burns loop of the halftime locker room."""
    lr_mp4 = OUT_DIR / "locker-room.mp4"
    vf = (
        "scale=2560:-1:flags=lanczos,"
        "zoompan=z='1.05+0.04*sin(2*PI*on/200)':"
        "x='iw/2-(iw/zoom/2)+(iw*0.015)*cos(2*PI*on/200)':"
        "y='ih/2-(ih/zoom/2)':d=200:s=1280x720:fps=25,"
        "eq=contrast=1.06:saturation=1.02:brightness=-0.06,vignette=PI/4.5,format=yuv420p"
    )
    run_ffmpeg(
        ffmpeg,
        [
            "-loop", "1", "-i", str(stills["locker-room-tablet"]),
            "-vf", vf,
            "-t", "8",
            "-c:v", "libx264", "-profile:v", "main", "-level", "3.1",
            "-preset", "slow", "-crf", "28",
            "-maxrate", "1250k", "-bufsize", "2500k",
            "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart",
            str(lr_mp4),
        ],
        "locker-room.mp4",
    )

    poster_webp = OUT_DIR / "locker-room-poster.webp"
    poster_jpg = OUT_DIR / "locker-room-poster.jpg"
    p_img = ImageOps.fit(Image.open(stills["locker-room-tablet"]).convert("RGB"), (1280, 720), method=Image.Resampling.LANCZOS)
    p_img.save(poster_webp, format="WEBP", quality=78, method=6)
    p_img.save(poster_jpg, format="JPEG", quality=80, optimize=True, progressive=True)

    print(
        f"  [video] locker-room.mp4: {lr_mp4.stat().st_size / (1024 * 1024):.2f} MB | "
        f"poster WebP {poster_webp.stat().st_size / 1024:.0f} KB"
    )


def main() -> None:
    ffmpeg = find_ffmpeg()
    print("Building optimized photorealistic stills...")
    stills = export_stills()
    print("Building seamless FFmpeg cinema video loops...")
    build_hero_montage(ffmpeg, stills)
    build_locker_room_loop(ffmpeg, stills)
    print("Done! All media written to", OUT_DIR)


if __name__ == "__main__":
    main()
