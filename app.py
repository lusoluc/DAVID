"""DAVID 1.0 - Handball Video-Analyse & Schnitt (FastAPI Entry Point)."""

from __future__ import annotations

import argparse
import os
import socket
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend.db import init_db
from backend.i18n import normalize_lang, resolve_request_lang
from backend.qr_svg import get_lan_network_info
from backend.routes import router as api_router
from backend.settings_store import get_settings
from backend.system_check import anonymize_text, setup_rotating_logger

BASE_DIR = Path(__file__).resolve().parent


def _prepend_bundled_bin_to_path() -> None:
    """Prepend bundled FFmpeg/bin directories (if present) so zero-admin installs find ffmpeg immediately."""
    extra_dirs = [str(d) for d in (BASE_DIR / "bin", BASE_DIR / "ffmpeg") if d.is_dir()]
    if not extra_dirs:
        return
    current_path = os.environ.get("PATH", "")
    existing = [p for p in current_path.split(os.pathsep) if p]
    existing_norm = {os.path.normcase(os.path.normpath(p)) for p in existing}
    to_prepend = [d for d in extra_dirs if os.path.normcase(os.path.normpath(d)) not in existing_norm]
    if to_prepend:
        os.environ["PATH"] = os.pathsep.join(to_prepend + existing)


_prepend_bundled_bin_to_path()
FRONTEND_DIR = BASE_DIR / "frontend"
DOCS_DIR = BASE_DIR / "docs"
I18N_DIR = BASE_DIR / "i18n"

_HANDBUCH_FILES = {
    "de": "HANDBUCH.html",
    "en": "HANDBUCH_en.html",
    "pt-PT": "HANDBUCH_pt-PT.html",
    "pt-BR": "HANDBUCH_pt-BR.html",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    setup_rotating_logger()
    init_db()
    try:
        from backend.prep_queue import reset_stale_running_queue_items

        reset_stale_running_queue_items()
    except Exception:
        pass
    yield


def create_app() -> FastAPI:
    logger = setup_rotating_logger()
    app = FastAPI(title="DAVID 1.0 – Handball Video-Analyse", version="1.0.0", lifespan=lifespan, docs_url="/api/docs")
    app.state.bind_host = "127.0.0.1"
    app.state.port = 8765
    app.state.lan_enabled = False
    app.include_router(api_router)

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        if isinstance(exc, StarletteHTTPException):
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        error_id = f"ERR-{uuid4().hex[:6].upper()}"
        tb = anonymize_text(traceback.format_exc())
        logger.error("Unhandled exception [%s] on %s %s:\n%s", error_id, request.method, request.url.path, tb)
        return JSONResponse(
            status_code=500,
            content={
                "detail": f"Unerwarteter Fehler ({error_id}). Du kannst unter ⚙ Einstellungen → System ein Diagnose-Paket erstellen.",
                "error_id": error_id,
            },
        )

    if FRONTEND_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

    if DOCS_DIR.exists():
        app.mount("/docs", StaticFiles(directory=str(DOCS_DIR)), name="docs")

    if I18N_DIR.exists():
        app.mount("/i18n", StaticFiles(directory=str(I18N_DIR)), name="i18n")

    @app.get("/handbuch")
    def handbuch_redirect(request: Request, lang: Optional[str] = None):
        if lang:
            chosen = normalize_lang(lang)
        else:
            try:
                settings_lang = get_settings().get("defaults", {}).get("language")
            except Exception:
                settings_lang = None
            chosen = resolve_request_lang(request, settings_lang)
        candidate = _HANDBUCH_FILES.get(chosen, "HANDBUCH.html")
        target = candidate if (DOCS_DIR / candidate).exists() else "HANDBUCH.html"
        return RedirectResponse(url=f"/docs/{target}")

    @app.get("/")
    def index():
        index_file = FRONTEND_DIR / "index.html"
        return FileResponse(str(index_file), media_type="text/html; charset=utf-8")

    @app.get("/session")
    def session_index():
        session_file = FRONTEND_DIR / "session.html"
        return FileResponse(str(session_file), media_type="text/html; charset=utf-8")

    @app.get("/session/{share_token}")
    def session_by_token(share_token: str):
        _ = share_token
        session_file = FRONTEND_DIR / "session.html"
        return FileResponse(str(session_file), media_type="text/html; charset=utf-8")

    @app.get("/live-tag")
    def live_tag_page():
        live_tag_file = FRONTEND_DIR / "live-tag.html"
        return FileResponse(str(live_tag_file), media_type="text/html; charset=utf-8")

    @app.get("/mobile-upload/{token}")
    def mobile_upload_page(token: str):
        _ = token
        upload_file = FRONTEND_DIR / "mobile-upload.html"
        return FileResponse(str(upload_file), media_type="text/html; charset=utf-8")

    @app.get("/manifest.webmanifest")
    def pwa_manifest():
        manifest_file = FRONTEND_DIR / "manifest.webmanifest"
        return FileResponse(str(manifest_file), media_type="application/manifest+json")

    @app.get("/sw.js")
    def pwa_service_worker():
        sw_file = FRONTEND_DIR / "sw.js"
        return FileResponse(
            str(sw_file),
            media_type="application/javascript",
            headers={"Service-Worker-Allowed": "/"},
        )

    return app


app = create_app()


def _open_browser_delayed(url: str, delay: float = 1.1) -> None:
    time.sleep(delay)
    try:
        webbrowser.open(url)
    except Exception:
        pass


def _local_probe_host(host: str) -> str:
    h = (host or "127.0.0.1").strip()
    if h in ("0.0.0.0", "::", ""):
        return "127.0.0.1"
    return h


def _is_port_available(host: str, port: int) -> bool:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind((host, port))
        return True
    except OSError:
        return False


def _is_david_running(host: str, port: int) -> bool:
    probe_host = _local_probe_host(host)
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(f"http://{probe_host}:{port}/api/health", timeout=0.8) as resp:
            return resp.status == 200
    except Exception:
        return False


def _find_free_port(host: str, preferred: int, max_tries: int = 15) -> Optional[int]:
    for candidate in range(preferred, preferred + max_tries + 1):
        if _is_port_available(host, candidate):
            return candidate
    return None


if __name__ == "__main__":
    import uvicorn

    parser = argparse.ArgumentParser(description="Starte DAVID 1.0 Handball Video-Analyse")
    parser.add_argument("--host", default=None, help="Host-Adresse (Standard aus Einstellungen, sonst 127.0.0.1)")
    parser.add_argument("--port", type=int, default=None, help="Port (Standard aus Einstellungen, sonst 8765)")
    parser.add_argument("--lan", action="store_true", help="LAN/Tablet-Modus aktivieren (bindet an 0.0.0.0)")
    parser.add_argument("--open", action="store_true", help="Browser automatisch öffnen")
    args = parser.parse_args()

    setup_rotating_logger()
    init_db()
    net_cfg = get_settings().get("network", {})
    if args.lan:
        bind_host = "0.0.0.0"
    elif args.host:
        bind_host = args.host
    else:
        bind_host = "0.0.0.0" if net_cfg.get("lan_mode_default") else "127.0.0.1"

    raw_port = args.port if args.port is not None else net_cfg.get("preferred_port", 8765)
    try:
        requested_port = max(1024, min(65535, int(raw_port or 8765)))
    except (ValueError, TypeError):
        requested_port = 8765

    browser_host = _local_probe_host(bind_host)
    lan_enabled = bind_host in ("0.0.0.0", "::", "")

    chosen_port = requested_port
    if not _is_port_available(bind_host, requested_port):
        fallback_port = _find_free_port(bind_host, requested_port + 1, max_tries=15)
        if fallback_port is None:
            print(f"Fehler: Ports {requested_port}–{requested_port + 15} sind alle belegt. Bitte schließe alte DAVID-Fenster.")
            sys.exit(1)
        if _is_david_running(bind_host, requested_port):
            print(
                f"Hinweis: Auf Port {requested_port} läuft bereits eine ältere DAVID-Instanz "
                f"(altes Fenster noch offen). Starte die neue Version automatisch auf "
                f"http://{browser_host}:{fallback_port} ... (Tipp: Altes DAVID-Fenster einfach schließen.)"
            )
        else:
            print(
                f"Hinweis: Port {requested_port} ist bereits durch ein anderes Programm belegt. "
                f"Weiche automatisch auf http://{browser_host}:{fallback_port} aus ..."
            )
        chosen_port = fallback_port

    app.state.bind_host = bind_host
    app.state.port = chosen_port
    app.state.lan_enabled = lan_enabled

    local_url = f"http://{browser_host}:{chosen_port}"
    print(f"DAVID 1.0 läuft lokal unter {local_url}")
    if lan_enabled:
        net = get_lan_network_info(bind_host, chosen_port)
        if net["session_urls"]:
            print("Tablet-/Kabinen-Modus aktiv (iPad & Android im gleichen WLAN/Hotspot):")
            for surl in net["session_urls"]:
                print(f"  -> {surl}")
        else:
            print("LAN-Modus aktiv, aber keine aktive WLAN/LAN-IP gefunden (Tipp: Windows-Hotspot oder WLAN prüfen).")

    if args.open:
        threading.Thread(target=_open_browser_delayed, args=(local_url,), daemon=True).start()

    uvicorn.run(app, host=bind_host, port=chosen_port, log_level="info")
