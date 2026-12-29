#!/usr/bin/env python3
"""Zero-dependency QA & Handball Terminology Linter for DAVID 1.0 i18n.

Checks:
  1. Valid UTF-8 JSON for all glossary/{de,en,pt-PT,pt-BR}.json and locales/{de,en,pt-PT,pt-BR}.json
  2. Exact key parity across all 4 locales (relative to de.json)
  3. Exact {placeholder} parity across all 4 locales
  4. Strict PT-PT (Andebol) <-> PT-BR (Handebol) contamination guard
  5. Optional --docs scan on docs/HANDBUCH_pt-PT.md and docs/HANDBUCH_pt-BR.md
  6. Non-fatal button/tab length warnings (> 42 chars on btn.* / tab.* keys)
  7. Optional --export-review <path.csv> exporting 4-column coach review CSV
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path
from typing import Any

I18N_DIR = Path(__file__).resolve().parent
ROOT_DIR = I18N_DIR.parent
GLOSSARY_DIR = I18N_DIR / "glossary"
LOCALES_DIR = I18N_DIR / "locales"
DOCS_DIR = ROOT_DIR / "docs"

LANGS = ("de", "en", "pt-PT", "pt-BR")
PLACEHOLDER_RE = re.compile(r"\{([a-zA-Z_][a-zA-Z0-9_]*)\}")

FORBIDDEN_IN_PT_PT: list[tuple[str, str]] = [
    (r"\bHandebol\b", "Handebol"),
    (r"\bGoleiros?\b", "Goleiro(s)"),
    (r"\bArremessos?\b", "Arremesso(s)"),
    (r"\bGols\b", "Gols"),
    (r"\bGol\b", "Gol"),
    (r"\b1[º°]\s*tempo\b", "1º tempo"),
    (r"\b2[º°]\s*tempo\b", "2º tempo"),
    (r"\bArmador\s+Esquerdo\b", "Armador Esquerdo"),
    (r"\bArmador\s+Direito\b", "Armador Direito"),
    (r"\bAndada\b", "Andada"),
    (r"\bPedido\s+de\s+tempo\b", "Pedido de tempo"),
    (r"\bSúmula\b", "Súmula"),
    (r"\bInvasão\s+de\s+área\b", "Invasão de área"),
    (r"\b1ª\s*onda\b", "1ª onda"),
    (r"\b2ª\s*onda\b", "2ª onda"),
    (r"\bLançamentos?\b", "Lançamento(s)"),
]

FORBIDDEN_IN_PT_BR: list[tuple[str, str]] = [
    (r"\bAndebol\b", "Andebol"),
    (r"\bGuarda-redes\b", "Guarda-redes"),
    (r"\bRemates?\b", "Remate(s)"),
    (r"\bGolos\b", "Golos"),
    (r"\bGolo\b", "Golo"),
    (r"\b1\.ª\s*parte\b", "1.ª parte"),
    (r"\b2\.ª\s*parte\b", "2.ª parte"),
    (r"\bLateral\s+Esquerdo\b", "Lateral Esquerdo"),
    (r"\bLateral\s+Direito\b", "Lateral Direito"),
    (r"\bDesconto\s+de\s+tempo\b", "Desconto de tempo"),
    (r"\bBoletim\s+de\s+jogo\b", "Boletim de jogo"),
    (r"\bBalizas?\b", "Baliza(s)"),
    (r"\bPisar\s+a\s+área\b", "Pisar a área"),
    (r"\b1\.ª\s*vaga\b", "1.ª vaga"),
    (r"\b2\.ª\s*vaga\b", "2.ª vaga"),
    (r"\bLançamentos?\b", "Lançamento(s)"),
]


def _flatten(obj: Any, prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            full = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, dict):
                out.update(_flatten(v, full))
            elif isinstance(v, str):
                out[full] = v
            else:
                out[full] = json.dumps(v, ensure_ascii=False)
    return out


def _load_json(path: Path, errors: list[str]) -> dict[str, Any]:
    if not path.exists():
        errors.append(f"MISSING FILE: {path}")
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        errors.append(f"INVALID JSON ({path}): {exc}")
        return {}
    if not isinstance(data, dict):
        errors.append(f"EXPECTED JSON OBJECT ({path})")
        return {}
    return data


def _check_parity(kind: str, folder: Path, errors: list[str], warnings: list[str]) -> dict[str, dict[str, str]]:
    loaded: dict[str, dict[str, str]] = {}
    for lang in LANGS:
        raw = _load_json(folder / f"{lang}.json", errors)
        loaded[lang] = _flatten(raw)

    base = loaded.get("de", {})
    base_keys = set(base.keys())
    if not base_keys:
        errors.append(f"EMPTY BASE ({kind}/de.json)")
        return loaded

    for lang in LANGS:
        cur = loaded.get(lang, {})
        if not cur:
            continue
        cur_keys = set(cur.keys())
        missing = sorted(base_keys - cur_keys)
        extra = sorted(cur_keys - base_keys)
        for k in missing:
            errors.append(f"[{kind}/{lang}] Missing key: {k}")
        for k in extra:
            errors.append(f"[{kind}/{lang}] Extra key not in de.json: {k}")

        if lang != "de":
            for k in sorted(base_keys & cur_keys):
                base_ph = set(PLACEHOLDER_RE.findall(base[k]))
                cur_ph = set(PLACEHOLDER_RE.findall(cur[k]))
                if base_ph != cur_ph:
                    errors.append(
                        f"[{kind}/{lang}] Placeholder mismatch on '{k}': expected {sorted(base_ph)}, got {sorted(cur_ph)}"
                    )

        # Non-fatal button/tab length warning
        if kind == "locales":
            for k, v in sorted(cur.items()):
                parts = k.split(".")
                is_btn_or_tab = any(p in ("btn", "tab") for p in parts[:-1])
                if is_btn_or_tab and len(v) > 42:
                    warnings.append(f"[{kind}/{lang}] Long button/tab ({len(v)} chars) '{k}': {v}")

    return loaded


def _scan_contamination(text: str, rules: list[tuple[str, str]], label: str, errors: list[str]) -> None:
    for pattern, term_name in rules:
        matches = re.findall(pattern, text, flags=re.IGNORECASE)
        if matches:
            sample = ", ".join(sorted({m for m in matches})[:4])
            errors.append(f"[CONTAMINATION] {label} contains forbidden term '{term_name}' (found: {sample})")


def _check_pt_variants(kind: str, flat_map: dict[str, dict[str, str]], errors: list[str]) -> None:
    for lang, rules in (("pt-PT", FORBIDDEN_IN_PT_PT), ("pt-BR", FORBIDDEN_IN_PT_BR)):
        entries = flat_map.get(lang, {})
        for key, value in entries.items():
            # Skip meta locale identifiers; check only human-facing translated values
            if key.startswith("meta.locale"):
                continue
            _scan_contamination(value, rules, f"{kind}/{lang}:{key}", errors)


def _check_docs(errors: list[str]) -> None:
    targets = [
        ("pt-PT", DOCS_DIR / "HANDBUCH_pt-PT.md", FORBIDDEN_IN_PT_PT),
        ("pt-BR", DOCS_DIR / "HANDBUCH_pt-BR.md", FORBIDDEN_IN_PT_BR),
    ]
    for lang, path, rules in targets:
        if not path.exists():
            continue
        content = path.read_text(encoding="utf-8", errors="replace")
        # Ignore fenced/inline mentions inside explicit "never use" governance blocks if any?
        # Keep strict whole-document scan so zero accidental leaks survive.
        for lineno, line in enumerate(content.splitlines(), start=1):
            for pattern, term_name in rules:
                if re.search(pattern, line, flags=re.IGNORECASE):
                    errors.append(
                        f"[DOC-CONTAMINATION] {path.name}:{lineno} ({lang}) contains forbidden term '{term_name}'"
                    )


def _export_review_csv(path: Path, glossary: dict[str, dict[str, str]], locales: dict[str, dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh, delimiter=";")
        writer.writerow(["Key", "DE", "EN", "PT-PT", "PT-BR"])
        for prefix, data in (("glossary", glossary), ("locales", locales)):
            all_keys = sorted(data.get("de", {}).keys())
            for k in all_keys:
                writer.writerow([
                    f"{prefix}:{k}",
                    data.get("de", {}).get(k, ""),
                    data.get("en", {}).get(k, ""),
                    data.get("pt-PT", {}).get(k, ""),
                    data.get("pt-BR", {}).get(k, ""),
                ])


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate DAVID 1.0 i18n glossaries & locales")
    parser.add_argument("--docs", action="store_true", help="Also scan docs/HANDBUCH_pt-{PT,BR}.md for PT-PT/PT-BR mixing")
    parser.add_argument("--export-review", default="", help="Write a 4-column coach review CSV to this path")
    args = parser.parse_args()

    errors: list[str] = []
    warnings: list[str] = []

    glossary = _check_parity("glossary", GLOSSARY_DIR, errors, warnings)
    locales = _check_parity("locales", LOCALES_DIR, errors, warnings)

    _check_pt_variants("glossary", glossary, errors)
    _check_pt_variants("locales", locales, errors)

    if args.docs:
        _check_docs(errors)

    if args.export_review:
        out_csv = Path(args.export_review)
        _export_review_csv(out_csv, glossary, locales)
        print(f"Exported review CSV to {out_csv}")

    print(
        f"Checked glossary ({len(glossary.get('de', {}))} keys) & "
        f"locales ({len(locales.get('de', {}))} keys) across {len(LANGS)} languages."
    )

    if warnings:
        print(f"Warnings ({len(warnings)}):")
        for w in warnings[:25]:
            print(f"  WARN: {w}")
        if len(warnings) > 25:
            print(f"  ... and {len(warnings) - 25} more warnings")

    if errors:
        print(f"Errors ({len(errors)}):")
        for e in errors:
            print(f"  ERR:  {e}")
        return 1

    print("OK: 0 errors, exact key & placeholder parity, zero PT-PT/PT-BR contamination.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
