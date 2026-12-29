# DAVID 1.0 — Handball Localization Guide (DE · EN · PT-PT · PT-BR)

DAVID 1.0 uses a strict **Single-Source-of-Truth** localization system supporting 4 distinct handball locales:

| Locale | Language / Variety | Sport Name | Federation Reference |
|---|---|---|---|
| `de` | German | Handball | DHB (Deutscher Handballbund) |
| `en` | English (International) | Handball | IHF (International Handball Federation) |
| `pt-PT` | European Portuguese | **Andebol** | FAP (Federação de Andebol de Portugal) |
| `pt-BR` | Brazilian Portuguese | **Handebol** | CBHb (Confederação Brasileira de Handebol) |

## Folder Structure

```text
i18n/
├── LOCALIZATION_GUIDE.md   # This guide
├── RULES.md                # Mandatory governance rules for devs & AI
├── check_i18n.py           # Zero-dependency QA & terminology linter
├── glossary/               # Authoritative handball domain glossaries
│   ├── de.json
│   ├── en.json
│   ├── pt-PT.json
│   └── pt-BR.json
└── locales/                # Full UI & backend message bundles
    ├── de.json
    ├── en.json
    ├── pt-PT.json
    └── pt-BR.json
```

## Critical Distinction: PT-PT (Andebol) vs. PT-BR (Handebol)

European Portuguese and Brazilian Portuguese use **incompatible handball vocabularies**. They must NEVER be mixed!

| Concept | DE | EN | PT-PT (Andebol) | PT-BR (Handebol) |
|---|---|---|---|---|
| Sport | Handball | Handball | **Andebol** | **Handebol** |
| Goalkeeper | Torwart (`TW`) | Goalkeeper (`GK`) | **Guarda-redes** (`GR`) | **Goleiro** (`GOL`) |
| Left/Right Back | RL / RR | LB / RB | **Lateral Esquerdo / Direito** (`LE`/`LD`) | **Armador Esquerdo / Direito** (`AE`/`AD`) |
| Shot | Wurf | Shot | **Remate** | **Arremesso** |
| Goals | Tore | Goals | **Golos** | **Gols** |
| Missed shots | Fehlwürfe | Missed shots | **Remates falhados** | **Arremessos errados** |
| Technical fault | Technischer Fehler | Technical fault | **Falha técnica** | **Erro técnico** |
| Steps / Traveling | Schrittfehler | Steps | **Passos** | **Andada** |
| Offensive foul | Stürmerfoul | Offensive foul | **Falta atacante** | **Falta de ataque** |
| Area violation | Kreis ab | Area violation | **Pisar a área** | **Invasão de área** |
| Free throw (9m) | Freiwurf (9m) | Free throw (9m) | **Livre de 9 metros** | **Tiro livre** |
| 7m throw | Siebenmeter (7m) | 7-meter throw | **Livre de 7 metros** | **Tiro de 7 metros** |
| Timeout | Auszeit | Timeout | **Desconto de tempo** | **Pedido de tempo** |
| 1st / 2nd half | 1. / 2. Halbzeit | 1st / 2nd half | **1.ª / 2.ª parte** | **1º / 2º tempo** |
| Overtime | Verlängerung | Overtime | **Prolongamento** | **Prorrogação** |
| 1st / 2nd wave | 1. / 2. Welle | 1st / 2nd wave | **1.ª / 2.ª vaga** | **1ª / 2ª onda** |
| Empty goal | Leeres Tor (7 gegen 6) | Empty goal (7v6) | **Baliza aberta (7x6)** | **Gol vazio (7x6)** |
| Match report | Spielbericht | Match report | **Boletim de jogo** | **Súmula** |
| Shot chart | Wurfbild / Heatmap | Shot chart / Heatmap | **Mapa de remates** | **Mapa de arremessos** |
| Shooting efficiency | Wurfquote | Shooting efficiency | **Eficácia de remate** | **Aproveitamento de arremesso** |
| GK efficiency | Torwartquote | Goalkeeper efficiency | **Eficácia do guarda-redes** | **Aproveitamento do goleiro** |
| Live tagging | Live-Tagging | Live tagging | **Análise em direto** | **Análise ao vivo** |
| Everyday UI | Klicke / Bildschirm / Datei | Click / Screen / File | **clica / ecrã / ficheiro / telemóvel** | **clique / tela / arquivo / celular** |

## Fallback Chain

Backend (`backend/i18n.py`) resolves missing keys using:
1. Requested locale (`pt-PT`, `pt-BR`, `en`, `de`)
2. `en` (if requested locale is `pt-PT` or `pt-BR` and key is missing)
3. `de` (source language fallback)
4. Raw key string

## Verification & Coach Review Export

```powershell
# Run full QA check (JSON validity, key parity, placeholder parity, PT-PT/PT-BR contamination guard)
python i18n/check_i18n.py

# Also lint translated Markdown handbooks under docs/
python i18n/check_i18n.py --docs

# Export a 4-column CSV spreadsheet for native handball coach review
python i18n/check_i18n.py --export-review review_i18n.csv
```

## API & Static Access

- `GET /api/i18n/{lang}` returns `{ lang, supported, glossary, messages }`.
- Static files are mounted at `/i18n/glossary/*.json` and `/i18n/locales/*.json` for offline PWA caching.
- `GET /handbuch?lang=pt-PT` redirects to the matching localized handbook HTML if available.
