"""Single-source-of-truth i18n backend helper for DAVID 1.0 (DE, EN, PT-PT Andebol, PT-BR Handebol)."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
I18N_DIR = BASE_DIR / "i18n"
GLOSSARY_DIR = I18N_DIR / "glossary"
LOCALES_DIR = I18N_DIR / "locales"

SUPPORTED_LANGS: tuple[str, ...] = ("de", "en", "pt-PT", "pt-BR")
DEFAULT_LANG = "de"

_LOCK = threading.Lock()
_CACHE: dict[str, dict[str, Any]] = {}

# Canonical DB position code -> glossary abbreviation key
_POS_CODE_TO_GLOSSARY_ABBR: dict[str, str] = {
    "TW": "GK",
    "GK": "GK",
    "GR": "GK",
    "GOL": "GK",
    "LA": "LW",
    "LW": "LW",
    "PE": "LW",
    "RA": "RW",
    "RW": "RW",
    "PD": "RW",
    "RL": "LB",
    "LB": "LB",
    "LE": "LB",
    "AE": "LB",
    "RM": "CB",
    "CB": "CB",
    "C": "CB",
    "RR": "RB",
    "RB": "RB",
    "LD": "RB",
    "AD": "RB",
    "KM": "PV",
    "PV": "PV",
}

_POS_CODE_TO_GLOSSARY_NAME: dict[str, str] = {
    "GK": "goalkeeper",
    "LW": "left_wing",
    "RW": "right_wing",
    "LB": "left_back",
    "CB": "center_back",
    "RB": "right_back",
    "PV": "pivot",
}


def normalize_lang(raw: Any) -> str:
    """Normalize arbitrary language tags or Accept-Language headers to one of SUPPORTED_LANGS."""
    if raw is None:
        return DEFAULT_LANG
    text = str(raw).strip()
    if not text:
        return DEFAULT_LANG

    # Parse Accept-Language weighted list (e.g. "pt-BR,pt;q=0.9,en-US;q=0.8")
    candidates: list[tuple[float, int, str]] = []
    for idx, part in enumerate(text.split(",")):
        token = part.strip()
        if not token:
            continue
        q = 1.0
        if ";" in token:
            lang_part, *params = token.split(";")
            token = lang_part.strip()
            for p in params:
                p_clean = p.strip().lower()
                if p_clean.startswith("q="):
                    try:
                        q = float(p_clean[2:])
                    except ValueError:
                        q = 0.0
        candidates.append((q, -idx, token))

    candidates.sort(reverse=True)
    for _q, _neg_idx, token in candidates:
        low = token.replace("_", "-").lower()
        if low in ("pt-br", "pt-bra", "br"):
            return "pt-BR"
        if low in ("pt-pt", "pt-prt"):
            return "pt-PT"
        if low == "pt" or low.startswith("pt-"):
            return "pt-PT"
        if low == "en" or low.startswith("en-"):
            return "en"
        if low == "de" or low.startswith("de-"):
            return "de"

    return DEFAULT_LANG


def _read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _deep_get(mapping: dict[str, Any], key: str) -> Any:
    cur: Any = mapping
    for part in key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _fallback_chain(lang: str) -> list[str]:
    norm = normalize_lang(lang)
    chain = [norm]
    if norm in ("pt-PT", "pt-BR") and "en" not in chain:
        chain.append("en")
    if "de" not in chain:
        chain.append("de")
    return chain


def clear_cache() -> None:
    """Clear cached bundles (useful in tests or hot reload)."""
    with _LOCK:
        _CACHE.clear()


def load_bundle(lang: str = DEFAULT_LANG) -> dict[str, Any]:
    """Load and cache the glossary + message bundle for a normalized locale."""
    norm = normalize_lang(lang)
    with _LOCK:
        if norm in _CACHE:
            return _CACHE[norm]
        bundle = {
            "lang": norm,
            "supported": list(SUPPORTED_LANGS),
            "glossary": _read_json(GLOSSARY_DIR / f"{norm}.json"),
            "messages": _read_json(LOCALES_DIR / f"{norm}.json"),
        }
        _CACHE[norm] = bundle
        return bundle


def t(key: str, lang: str = DEFAULT_LANG, **kwargs: Any) -> str:
    """Translate a dotted message key using fallback chain (pt-* -> en -> de -> key)."""
    if not key:
        return ""
    value: Optional[str] = None
    for cand in _fallback_chain(lang):
        messages = load_bundle(cand).get("messages") or {}
        hit = _deep_get(messages, key)
        if isinstance(hit, str):
            value = hit
            break
    if value is None:
        return key
    if kwargs:
        try:
            return value.format(**kwargs)
        except (KeyError, IndexError, ValueError):
            return value
    return value


def term(section: str, key: str, lang: str = DEFAULT_LANG) -> str:
    """Lookup a handball glossary term using fallback chain (pt-* -> en -> de -> key)."""
    if not section or not key:
        return key or ""
    for cand in _fallback_chain(lang):
        glossary = load_bundle(cand).get("glossary") or {}
        sec = glossary.get(section)
        if isinstance(sec, dict) and isinstance(sec.get(key), str):
            return sec[key]
    return key


def translate_position(code: str, lang: str = DEFAULT_LANG, abbr: bool = True) -> str:
    """Translate a canonical handball position code (e.g. TW, LA, RL, RM, RR, RA, KM)."""
    raw = str(code or "").strip()
    if not raw:
        return ""
    gk_key = _POS_CODE_TO_GLOSSARY_ABBR.get(raw.upper())
    if not gk_key:
        return raw
    if abbr:
        return term("abbreviations", gk_key, lang)
    name_key = _POS_CODE_TO_GLOSSARY_NAME.get(gk_key)
    return term("positions", name_key, lang) if name_key else raw


def translate_tag(tag_key: str, lang: str = DEFAULT_LANG) -> str:
    """Translate a canonical tag key (e.g. tor, fehlwurf, parade) to the requested locale."""
    raw = str(tag_key or "").strip().lower()
    if not raw:
        return ""
    translated = t(f"tags.{raw}", lang=lang)
    if translated == f"tags.{raw}":
        return tag_key
    return translated


def resolve_request_lang(request: Any = None, fallback_settings_lang: Optional[str] = None) -> str:
    """Resolve locale from ?lang=, Accept-Language header, settings default, or 'de'."""
    if request is not None:
        try:
            qp = request.query_params.get("lang")
            if qp:
                return normalize_lang(qp)
        except Exception:
            pass
        try:
            hdr = request.headers.get("x-david-lang") or request.headers.get("X-David-Lang")
            if hdr:
                return normalize_lang(hdr)
        except Exception:
            pass
        try:
            accept = request.headers.get("accept-language") or request.headers.get("Accept-Language")
            if accept:
                return normalize_lang(accept)
        except Exception:
            pass

    if fallback_settings_lang:
        return normalize_lang(fallback_settings_lang)

    return DEFAULT_LANG
