#!/usr/bin/env python3
"""Submit canonical URLs from website/sitemap.xml to IndexNow.

Usage:
    python scripts/submit_indexnow.py --dry-run
    python scripts/submit_indexnow.py
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_HOST = "david.carloslucas.de"
DEFAULT_KEY = "7d4a9e2b5c1f8043a6e2d9c0b1f7483a"
DEFAULT_ENDPOINT = "https://api.indexnow.org/indexnow"
DEFAULT_SITEMAP = ROOT / "website" / "sitemap.xml"
DEFAULT_KEY_FILE = ROOT / "website" / f"{DEFAULT_KEY}.txt"
SITEMAP_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def load_sitemap_urls(sitemap_path: Path) -> list[str]:
    if not sitemap_path.is_file():
        raise FileNotFoundError(f"Sitemap not found: {sitemap_path}")
    tree = ET.parse(sitemap_path)
    root = tree.getroot()
    urls: list[str] = []
    seen: set[str] = set()
    for loc_el in root.findall(".//sm:url/sm:loc", SITEMAP_NS):
        url = (loc_el.text or "").strip()
        if url and url not in seen:
            seen.add(url)
            urls.append(url)
    if not urls:
        raise ValueError(f"No <url><loc> entries found in {sitemap_path}")
    return urls


def validate_key_file(key_file: Path, expected_key: str) -> None:
    if not key_file.is_file():
        raise FileNotFoundError(f"IndexNow verification file not found: {key_file}")
    actual = key_file.read_text(encoding="utf-8").strip()
    if actual != expected_key:
        raise ValueError(
            f"IndexNow key mismatch in {key_file}: expected {expected_key!r}, got {actual!r}"
        )


def build_payload(host: str, key: str, key_location: str, url_list: list[str]) -> dict[str, object]:
    return {
        "host": host,
        "key": key,
        "keyLocation": key_location,
        "urlList": url_list,
    }


def submit_payload(endpoint: str, payload: dict[str, object], timeout: int = 20) -> int:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = resp.getcode()
        body = resp.read().decode("utf-8", errors="replace").strip()
        if body:
            print(body)
        return int(status)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Submit canonical URLs from website/sitemap.xml to IndexNow."
    )
    parser.add_argument("--sitemap", type=Path, default=DEFAULT_SITEMAP, help="Path to sitemap.xml")
    parser.add_argument("--key-file", type=Path, default=DEFAULT_KEY_FILE, help="Path to IndexNow key .txt file")
    parser.add_argument("--host", default=DEFAULT_HOST, help="Canonical host name")
    parser.add_argument("--key", default=DEFAULT_KEY, help="IndexNow API key")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT, help="IndexNow API endpoint URL")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate files and print the JSON payload without sending an HTTP request",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    validate_key_file(args.key_file, args.key)
    urls = load_sitemap_urls(args.sitemap)
    key_location = f"https://{args.host}/{args.key}.txt"
    payload = build_payload(args.host, args.key, key_location, urls)

    if args.dry_run:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0

    try:
        status = submit_payload(args.endpoint, payload)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace").strip()
        print(f"IndexNow HTTP error {exc.code}: {detail or exc.reason}", file=sys.stderr)
        return 1
    except urllib.error.URLError as exc:
        print(f"IndexNow network error: {exc.reason}", file=sys.stderr)
        return 1

    print(f"IndexNow submission complete: HTTP {status} ({len(urls)} URLs)")
    return 0 if 200 <= status < 300 else 1


if __name__ == "__main__":
    raise SystemExit(main())
