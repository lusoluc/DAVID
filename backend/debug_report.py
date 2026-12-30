"""AI-fix-ready debug report & privacy-scrubbed diagnostic bundle for DAVID 1.0.

Zero external pip dependencies (Python stdlib only).
"""

from __future__ import annotations

import copy
import io
import json
import platform
import re
import zipfile
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

from .analyzer import list_jobs
from .db import BASE_DIR, utc_now_iso
from .i18n import normalize_lang
from .settings_store import get_settings
from .system_check import (
    APP_VERSION,
    _collect_table_counts,
    anonymize_text,
    read_log_tail,
    run_hardware_check,
    run_system_doctor,
)

SUPPORT_EMAIL = "scrum@carloslucas.de"
GITHUB_ISSUES_URL = "https://github.com/lusoluc/DAVID/issues/new"
_MAX_MAILTO_LEN = 1800
_MAX_GITHUB_URL_LEN = 4000
_MAX_BREADCRUMBS = 30
_MAX_API_HISTORY = 20
_MAX_CLIENT_ERRORS = 20
_LOG_TAIL_LINES = 120
_MAX_LOG_ERROR_BLOCKS = 12

_ALLOWED_UI_KEYS = (
    "lang",
    "mode",
    "active_mode",
    "topic",
    "clips_count",
    "url_path",
    "view",
    "route",
    "open_modals",
    "modals",
    "viewport",
    "viewport_width",
    "viewport_height",
    "screen",
    "video_loaded",
    "has_video",
    "is_playing",
    "online",
    "user_agent",
    "theme",
    "sidebar_open",
)

_ERROR_LINE_RE = re.compile(r"(?:\[ERROR\]|\[CRITICAL\]|ERR-[A-Z0-9]{4,8}|Traceback \(most recent call last\))")


def _safe_str(value: Any, max_len: int = 800) -> str:
    if value is None:
        return ""
    return anonymize_text(str(value)[:max_len])


def _scrub_obj(obj: Any, max_str: int = 800, max_depth: int = 5) -> Any:
    if max_depth <= 0:
        return _safe_str(obj, max_len=200)
    if obj is None or isinstance(obj, (bool, int, float)):
        return obj
    if isinstance(obj, str):
        return _safe_str(obj, max_len=max_str)
    if isinstance(obj, list):
        return [_scrub_obj(item, max_str=max_str, max_depth=max_depth - 1) for item in obj[:50]]
    if isinstance(obj, dict):
        return {
            _safe_str(k, max_len=80): _scrub_obj(v, max_str=max_str, max_depth=max_depth - 1)
            for k, v in list(obj.items())[:40]
        }
    return _safe_str(obj, max_len=max_str)


def _read_packed_ref(git_dir: Path, ref_name: str) -> str:
    packed = git_dir / "packed-refs"
    if not packed.exists() or not packed.is_file():
        return ""
    try:
        for line in packed.read_text(encoding="utf-8", errors="replace").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or s.startswith("^"):
                continue
            parts = s.split(" ", 1)
            if len(parts) == 2 and parts[1].strip() == ref_name:
                return parts[0].strip()
    except OSError:
        return ""
    return ""


def get_git_revision() -> dict[str, Any]:
    """Safely read short commit hash and branch from .git/HEAD without subprocess."""
    git_entry = BASE_DIR / ".git"
    result: dict[str, Any] = {"commit": "unknown", "branch": "unknown", "available": False}
    try:
        if git_entry.is_file():
            ptr = git_entry.read_text(encoding="utf-8", errors="replace").strip()
            if ptr.lower().startswith("gitdir:"):
                raw_dir = ptr.split(":", 1)[1].strip()
                git_dir = Path(raw_dir)
                if not git_dir.is_absolute():
                    git_dir = (BASE_DIR / git_dir).resolve()
            else:
                return result
        elif git_entry.is_dir():
            git_dir = git_entry
        else:
            return result

        head_file = git_dir / "HEAD"
        if not head_file.exists() or not head_file.is_file():
            return result

        head_text = head_file.read_text(encoding="utf-8", errors="replace").strip()
        if not head_text:
            return result

        if head_text.startswith("ref:"):
            ref_name = head_text.split(":", 1)[1].strip()
            if ref_name.startswith("refs/heads/"):
                branch = ref_name[len("refs/heads/") :]
            else:
                branch = ref_name
            full_hash = ""
            # Validate ref path stays within git_dir
            try:
                ref_path = (git_dir / ref_name).resolve()
                if git_dir.resolve() in ref_path.parents and ref_path.exists() and ref_path.is_file():
                    full_hash = ref_path.read_text(encoding="utf-8", errors="replace").strip()
            except OSError:
                full_hash = ""
            if not full_hash:
                full_hash = _read_packed_ref(git_dir, ref_name)
            result["branch"] = branch or "unknown"
            result["commit"] = full_hash[:10] if full_hash else "unknown"
            result["available"] = bool(full_hash or branch)
        else:
            result["branch"] = "detached"
            result["commit"] = head_text[:10]
            result["available"] = True
    except OSError:
        return result
    return result


def scrub_settings_for_debug(settings: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Mask sensitive or user-identifying settings fields before debug export."""
    scrubbed = copy.deepcopy(settings) if isinstance(settings, dict) else {}
    storage = scrubbed.get("storage")
    if isinstance(storage, dict):
        raw_arch = str(storage.get("archive_dir") or "").strip()
        storage["archive_dir"] = anonymize_text(raw_arch) if raw_arch else ""
    kabine = scrubbed.get("kabine")
    if isinstance(kabine, dict):
        raw_pin = str(kabine.get("default_pin") or "").strip()
        kabine["default_pin"] = "***" if raw_pin else ""
    # Also mask top-level aliases if present
    if "archive_dir" in scrubbed:
        raw_top_arch = str(scrubbed.get("archive_dir") or "").strip()
        scrubbed["archive_dir"] = anonymize_text(raw_top_arch) if raw_top_arch else ""
    if "default_pin" in scrubbed:
        raw_top_pin = str(scrubbed.get("default_pin") or "").strip()
        scrubbed["default_pin"] = "***" if raw_top_pin else ""
    return _scrub_obj(scrubbed, max_str=300, max_depth=5)


def _sanitize_breadcrumbs(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw[-_MAX_BREADCRUMBS:]:
        if isinstance(item, dict):
            entry: dict[str, Any] = {}
            for k in ("ts", "time", "type", "action", "target", "label", "route", "detail", "data"):
                if k in item:
                    entry[k] = _scrub_obj(item[k], max_str=220, max_depth=2)
            if not entry:
                entry["detail"] = _scrub_obj(item, max_str=220, max_depth=2)
            out.append(entry)
        elif item is not None:
            out.append({"detail": _safe_str(item, max_len=220)})
    return out


def _sanitize_api_history(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw[-_MAX_API_HISTORY:]:
        if not isinstance(item, dict):
            continue
        entry: dict[str, Any] = {}
        for k in ("ts", "time", "method", "path", "url", "status", "ok", "duration_ms", "error_id", "error", "detail", "message"):
            if k in item:
                entry[k] = _scrub_obj(item[k], max_str=300, max_depth=2)
        if "duration_ms" not in entry and "durationMs" in item:
            entry["duration_ms"] = _scrub_obj(item["durationMs"], max_str=30, max_depth=1)
        if "error_id" not in entry and "errorId" in item:
            entry["error_id"] = _scrub_obj(item["errorId"], max_str=60, max_depth=1)
        if "detail" not in entry and "message" in entry:
            entry["detail"] = entry["message"]
        if entry:
            out.append(entry)
    return out


def _sanitize_client_errors(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw[-_MAX_CLIENT_ERRORS:]:
        if isinstance(item, dict):
            entry: dict[str, Any] = {}
            for k in ("ts", "time", "level", "type", "message", "source", "line", "col", "lineno", "colno", "stack", "url"):
                if k in item:
                    entry[k] = _scrub_obj(item[k], max_str=1200 if k == "stack" else 400, max_depth=2)
            if not entry:
                entry["message"] = _safe_str(item, max_len=400)
            out.append(entry)
        elif item is not None:
            out.append({"message": _safe_str(item, max_len=400)})
    return out


def _sanitize_ui_snapshot(raw: Any) -> dict[str, Any]:
    """Keep only non-PII UI metadata — never player names or filenames."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    for key in _ALLOWED_UI_KEYS:
        if key not in raw:
            continue
        val = raw[key]
        if key in ("video_loaded", "has_video", "is_playing", "online", "sidebar_open"):
            out[key] = bool(val)
        elif key in ("viewport_width", "viewport_height", "clips_count"):
            try:
                out[key] = int(val)
            except (ValueError, TypeError):
                continue
        elif key in ("open_modals", "modals") and isinstance(val, list):
            out[key] = [_safe_str(m, max_len=80) for m in val[:20]]
        elif key == "viewport" and isinstance(val, dict):
            vp: dict[str, Any] = {}
            for vk in ("width", "height", "w", "h", "dpr"):
                if vk in val and isinstance(val[vk], (int, float)):
                    vp[vk] = val[vk]
            out[key] = vp
        else:
            out[key] = _safe_str(val, max_len=160)
    return out


def _sanitize_jobs(raw_jobs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    keep_keys = (
        "id",
        "type",
        "status",
        "progress",
        "message",
        "error",
        "label",
        "cpu_profile",
        "video_id",
        "created_at",
        "updated_at",
    )
    out: list[dict[str, Any]] = []
    for j in raw_jobs[:15]:
        if not isinstance(j, dict):
            continue
        entry: dict[str, Any] = {}
        for k in keep_keys:
            if k in j:
                val = j[k]
                entry[k] = _safe_str(val, max_len=400) if isinstance(val, str) else val
        out.append(entry)
    return out


def _extract_error_blocks(lines: list[str], max_blocks: int = _MAX_LOG_ERROR_BLOCKS) -> list[str]:
    blocks: list[str] = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        if _ERROR_LINE_RE.search(line):
            block = [line]
            j = i + 1
            while j < n and len(block) < 18:
                nxt = lines[j]
                if re.match(r"^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+\[", nxt):
                    break
                block.append(nxt)
                j += 1
            blocks.append("\n".join(block))
            i = j
        else:
            i += 1
    return blocks[-max_blocks:]


def _build_markdown(report: dict[str, Any]) -> str:
    env = report["environment"]
    git = env["git"]
    hw = env["hardware"]
    doctor = report["system_doctor"]
    ui = report["ui_snapshot"]
    breadcrumbs = report["breadcrumbs"]
    api_hist = report["api_history"]
    client_errors = report["client_errors"]
    jobs = report["jobs"]
    err_blocks = report["log_error_blocks"]
    counts = report["table_counts"]

    cat = report.get("category") or "general"
    note = report.get("user_note") or "(no description provided)"

    # Summary headline
    headline = f"DAVID {env['app_version']} [{cat}]"
    if client_errors:
        first_err = str(client_errors[-1].get("message") or "").splitlines()[0][:90]
        if first_err:
            headline += f" – {first_err}"
    elif err_blocks:
        first_log = err_blocks[-1].splitlines()[0][:90]
        headline += f" – {first_log}"

    lines: list[str] = [
        "# DAVID AI Debug Report",
        "",
        f"> **Summary:** {headline}",
        f"> **Generated:** {report['generated_at']} | **Version:** {env['app_version']} | **Git:** `{git['branch']}@{git['commit']}`",
        "",
        "## 1. User Description & Category",
        f"- **Category:** `{cat}`",
        f"- **Language:** `{report.get('lang', 'de')}`",
        "",
        note,
        "",
        "## 2. Repro Steps (Breadcrumbs)",
    ]

    if breadcrumbs:
        for idx, b in enumerate(breadcrumbs, start=1):
            ts = b.get("ts") or b.get("time") or ""
            act = b.get("action") or b.get("type") or "step"
            tgt = b.get("target") or b.get("label") or b.get("detail") or ""
            route = f" ({b['route']})" if b.get("route") else ""
            prefix = f"`{ts}` " if ts else ""
            lines.append(f"{idx}. {prefix}**{act}**{route}: {tgt}")
    else:
        lines.append("_No breadcrumbs recorded._")

    lines.extend(["", "## 3. Failed / Recent API Requests"])
    failed_api = [
        a for a in api_hist
        if (isinstance(a.get("status"), int) and a["status"] >= 400)
        or a.get("ok") is False
        or a.get("error")
    ]
    api_to_show = failed_api if failed_api else api_hist[-8:]
    if api_to_show:
        for a in api_to_show:
            method = a.get("method", "REQ")
            path = a.get("path") or a.get("url") or ""
            status = a.get("status", "?")
            dur = f" ({a['duration_ms']}ms)" if a.get("duration_ms") is not None else ""
            err_id = f" [{a['error_id']}]" if a.get("error_id") else ""
            detail = a.get("error") or a.get("detail") or a.get("message") or ""
            extra = f" — `{str(detail)[:180]}`" if detail else ""
            lines.append(f"- `{method} {path}` → **{status}**{dur}{err_id}{extra}")
    else:
        lines.append("_No API requests recorded._")

    lines.extend(["", "## 4. Frontend Errors"])
    if client_errors:
        for idx, err in enumerate(client_errors[-10:], start=1):
            src = err.get("source") or err.get("url") or ""
            loc = ""
            if err.get("line") is not None:
                loc = f":{err['line']}"
                if err.get("col") is not None:
                    loc += f":{err['col']}"
            elif err.get("lineno") is not None:
                loc = f":{err['lineno']}"
            lines.append(f"### Client Error {idx}: {err.get('message', '(no message)')}")
            if src or loc:
                lines.append(f"- Source: `{src}{loc}`")
            if err.get("stack"):
                lines.append("```text")
                lines.append(str(err["stack"])[:1000])
                lines.append("```")
    else:
        lines.append("_No frontend errors recorded._")

    lines.extend(["", "## 5. Backend Errors & Log Excerpts"])
    if err_blocks:
        lines.append("```text")
        lines.append("\n---\n".join(err_blocks[-6:])[:3500])
        lines.append("```")
    else:
        lines.append("_No ERROR/ERR- blocks found in recent david.log._")

    lines.extend(["", "## 6. Active & Failed Jobs"])
    relevant_jobs = [j for j in jobs if j.get("status") in ("running", "queued", "failed", "error")]
    jobs_to_show = relevant_jobs if relevant_jobs else jobs[:5]
    if jobs_to_show:
        for j in jobs_to_show:
            err_txt = f" | error: `{j['error']}`" if j.get("error") else ""
            lines.append(
                f"- `{j.get('id', '?')}` **{j.get('type', '?')}** [{j.get('status', '?')}] "
                f"({j.get('progress', 0)}%): {j.get('message', '')}{err_txt}"
            )
    else:
        lines.append("_No active or recent jobs._")

    lines.extend(["", "## 7. UI Snapshot"])
    if ui:
        lines.append("```json")
        lines.append(json.dumps(ui, ensure_ascii=False, indent=2))
        lines.append("```")
    else:
        lines.append("_No UI snapshot provided._")

    lines.extend([
        "",
        "## 8. System Doctor & Environment",
        f"- **OS:** {env['os']} {env['os_release']} ({env['machine']})",
        f"- **Python:** {env['python_version']}",
        f"- **FFmpeg:** {'OK — ' + str(hw.get('ffmpeg', {}).get('version') or '') if hw.get('ffmpeg', {}).get('available') else 'MISSING'}",
        f"- **Hardware Tier:** `{hw.get('tier', 'unknown')}` (RAM: {hw.get('ram', {}).get('available_gb', 0)}/{hw.get('ram', {}).get('total_gb', 0)} GB, Disk free: {hw.get('disk', {}).get('free_gb', 0)} GB)",
        f"- **Doctor Status:** `{doctor.get('overall_status') or doctor.get('status') or 'unknown'}`",
    ])
    checks = doctor.get("checks")
    if isinstance(checks, list):
        bad_checks = [c for c in checks if isinstance(c, dict) and str(c.get("status", "")).lower() not in ("ok", "pass")]
        if bad_checks:
            lines.append("- **Doctor Issues:**")
            for c in bad_checks[:10]:
                lines.append(f"  - [{c.get('status')}] {c.get('id') or c.get('label')}: {c.get('message') or c.get('detail') or ''}")
    if counts:
        compact_counts = ", ".join(f"{k}={v}" for k, v in counts.items())
        lines.append(f"- **DB Table Counts:** {compact_counts}")

    return "\n".join(lines).strip() + "\n"


def _build_capped_url(base: str, fixed_params: dict[str, str], body_key: str, full_body: str, max_len: int) -> str:
    prefix_parts = [f"{k}={quote(v, safe='')}" for k, v in fixed_params.items()]
    prefix = f"{base}?" + "&".join(prefix_parts) + f"&{body_key}="
    budget = max(0, max_len - len(prefix))
    if budget <= 0:
        return prefix[:max_len]

    body = str(full_body or "")
    encoded = quote(body, safe="")
    if len(encoded) <= budget:
        return prefix + encoded

    suffix_raw = "\n\n... (gekuerzt)"
    suffix_enc = quote(suffix_raw, safe="")
    target_enc_len = max(0, budget - len(suffix_enc))
    # Binary search longest prefix of body whose URL-encoding fits in target_enc_len
    lo, hi = 0, len(body)
    best = ""
    while lo <= hi:
        mid = (lo + hi) // 2
        cand = quote(body[:mid], safe="")
        if len(cand) <= target_enc_len:
            best = cand
            lo = mid + 1
        else:
            hi = mid - 1
    url = prefix + best + suffix_enc
    if len(url) > max_len:
        url = url[:max_len]
    return url


def build_ai_debug_report(
    user_note: str = "",
    category: str = "",
    breadcrumbs: Optional[list[Any]] = None,
    api_history: Optional[list[Any]] = None,
    client_errors: Optional[list[Any]] = None,
    ui_snapshot: Optional[dict[str, Any]] = None,
    lang: str = "de",
) -> dict[str, Any]:
    """Collect privacy-scrubbed diagnostics and build AI-fix-ready markdown + issue URLs."""
    norm_lang = normalize_lang(lang)
    try:
        raw_settings = get_settings()
    except Exception:
        raw_settings = {}
    scrubbed_settings = scrub_settings_for_debug(raw_settings)
    archive_dir = str((raw_settings.get("storage") or {}).get("archive_dir") or "")

    hw = run_hardware_check(benchmark=False, archive_dir=archive_dir, lang=norm_lang)
    doctor = run_system_doctor(archive_dir=archive_dir, lang=norm_lang)
    git_rev = get_git_revision()
    log_tail = read_log_tail(_LOG_TAIL_LINES)
    log_lines = list(log_tail.get("lines") or [])
    error_blocks = _extract_error_blocks(log_lines)

    try:
        raw_jobs = list_jobs(limit=15)
    except Exception:
        raw_jobs = []
    safe_jobs = _sanitize_jobs(raw_jobs)

    safe_note = _safe_str(user_note, max_len=4000).strip()
    safe_cat = _safe_str(category, max_len=60).strip() or "bug"
    safe_breadcrumbs = _sanitize_breadcrumbs(breadcrumbs)
    safe_api = _sanitize_api_history(api_history)
    safe_errors = _sanitize_client_errors(client_errors)
    safe_ui = _sanitize_ui_snapshot(ui_snapshot)
    table_counts = _collect_table_counts()

    environment = _scrub_obj(
        {
            "app_version": APP_VERSION,
            "git": git_rev,
            "os": platform.system(),
            "os_release": platform.release(),
            "machine": platform.machine(),
            "python_version": platform.python_version(),
            "hardware": {
                "tier": hw.get("tier"),
                "tier_label": hw.get("tier_label"),
                "cpu": hw.get("cpu"),
                "ram": hw.get("ram"),
                "disk": hw.get("disk"),
                "ffmpeg": hw.get("ffmpeg"),
                "ai_capabilities": hw.get("ai_capabilities"),
                "warnings": hw.get("warnings"),
            },
        },
        max_str=300,
        max_depth=5,
    )

    safe_doctor = _scrub_obj(doctor, max_str=400, max_depth=5)

    report: dict[str, Any] = {
        "schema": "david-ai-debug-v1",
        "generated_at": utc_now_iso(),
        "lang": norm_lang,
        "category": safe_cat,
        "user_note": safe_note,
        "environment": environment,
        "system_doctor": safe_doctor,
        "settings": scrubbed_settings,
        "jobs": safe_jobs,
        "breadcrumbs": safe_breadcrumbs,
        "api_history": safe_api,
        "client_errors": safe_errors,
        "ui_snapshot": safe_ui,
        "table_counts": table_counts,
        "log_error_blocks": error_blocks,
        "log_tail": log_lines,
        "log_size_bytes": int(log_tail.get("log_size_bytes") or 0),
    }

    markdown = _build_markdown(report)

    summary_parts = [f"DAVID {APP_VERSION} ({git_rev['commit']}) [{safe_cat}]"]
    if safe_note:
        summary_parts.append(safe_note.splitlines()[0][:80])
    elif safe_errors:
        summary_parts.append(str(safe_errors[-1].get("message") or "")[:80])
    summary_short = " – ".join(p for p in summary_parts if p)

    issue_title = f"[DAVID {APP_VERSION}] {safe_cat}: {summary_short[:90]}"
    mailto_subject = f"DAVID {APP_VERSION} Debug ({safe_cat})"

    compact_body_lines = [
        f"DAVID {APP_VERSION} | Git: {git_rev['branch']}@{git_rev['commit']} | OS: {platform.system()} {platform.release()}",
        f"Category: {safe_cat}",
        f"Hardware: {hw.get('tier')} | RAM free: {hw.get('ram', {}).get('available_gb', 0)} GB | Disk free: {hw.get('disk', {}).get('free_gb', 0)} GB",
        f"FFmpeg: {'OK' if hw.get('ffmpeg', {}).get('available') else 'MISSING'} | Doctor: {doctor.get('overall_status') or doctor.get('status') or 'unknown'}",
        "",
        f"Description: {safe_note[:400]}",
    ]
    if safe_errors:
        compact_body_lines.append("")
        compact_body_lines.append(f"Last client error: {str(safe_errors[-1].get('message') or '')[:240]}")
    if error_blocks:
        compact_body_lines.append("")
        compact_body_lines.append(f"Last backend error: {error_blocks[-1][:260]}")
    compact_body_lines.append("")
    compact_body_lines.append("Please attach the downloaded DAVID_AI_Debug ZIP for full logs.")
    compact_body = "\n".join(compact_body_lines)

    mailto_url = _build_capped_url(
        f"mailto:{SUPPORT_EMAIL}",
        {"subject": mailto_subject},
        "body",
        compact_body,
        _MAX_MAILTO_LEN,
    )
    github_issue_url = _build_capped_url(
        GITHUB_ISSUES_URL,
        {"title": issue_title},
        "body",
        markdown,
        _MAX_GITHUB_URL_LEN,
    )

    return {
        "markdown": markdown,
        "summary_short": summary_short,
        "mailto_url": mailto_url,
        "github_issue_url": github_issue_url,
        "report": report,
    }


def build_ai_debug_zip(
    user_note: str = "",
    category: str = "",
    breadcrumbs: Optional[list[Any]] = None,
    api_history: Optional[list[Any]] = None,
    client_errors: Optional[list[Any]] = None,
    ui_snapshot: Optional[dict[str, Any]] = None,
    lang: str = "de",
) -> bytes:
    """Build an in-memory privacy-scrubbed ZIP containing AI_DEBUG_PROMPT.md & diagnostics."""
    bundle = build_ai_debug_report(
        user_note=user_note,
        category=category,
        breadcrumbs=breadcrumbs,
        api_history=api_history,
        client_errors=client_errors,
        ui_snapshot=ui_snapshot,
        lang=lang,
    )
    report = bundle["report"]
    prompt_md = anonymize_text(bundle["markdown"])
    bundle_json = anonymize_text(json.dumps(report, ensure_ascii=False, indent=2))
    health_json = anonymize_text(json.dumps(report["system_doctor"], ensure_ascii=False, indent=2))
    log_tail_txt = anonymize_text("\n".join(report.get("log_tail") or []))

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("AI_DEBUG_PROMPT.md", prompt_md)
        zf.writestr("debug_bundle.json", bundle_json)
        zf.writestr("health_report.json", health_json)
        zf.writestr("david_log_tail.txt", log_tail_txt)
    return buf.getvalue()
