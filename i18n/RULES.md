# i18n Governance Rules (DAVID 1.0)

Mandatory rules for all developers and AI agents modifying text, UI labels, backend messages, exports, or handbooks:

1. **Single Source of Truth**:
   - Domain handball terminology lives exclusively in `i18n/glossary/{de,en,pt-PT,pt-BR}.json`.
   - UI and backend strings live exclusively in `i18n/locales/{de,en,pt-PT,pt-BR}.json`.
   - Do not hardcode untranslated German strings inside new backend APIs or frontend components.

2. **Exact 4-Locale Parity**:
   - Every new key added to `de.json` MUST be added to `en.json`, `pt-PT.json`, and `pt-BR.json` in the same change.
   - All `{placeholder}` variables must match identically across all 4 locales.

3. **Zero PT-PT ↔ PT-BR Mixing**:
   - `pt-PT` is strictly **Andebol** (FAP Portugal). Never use *Handebol, Goleiro, Arremesso, Gols, 1º tempo, Armador, Andada, Pedido de tempo, Súmula, Invasão de área, 1ª onda, Lançamento*.
   - `pt-BR` is strictly **Handebol** (CBHb Brasil). Never use *Andebol, Guarda-redes, Remate, Golos, 1.ª parte, Lateral Esquerdo/Direito, Desconto de tempo, Boletim de jogo, Baliza, Pisar a área, 1.ª vaga, Lançamento*.
   - Always keep `pt-PT` and `pt-BR` as separate files — never collapse them into a single `pt` locale.

4. **Mandatory Pre-Commit Verification**:
   - Always run `python i18n/check_i18n.py` (and `--docs` when editing manuals) before finishing any localization change.
   - Fix every reported error until exit code is `0`.

5. **Backward Compatibility**:
   - Default language remains `de`.
   - Position codes stored in SQLite stay canonical (`TW`, `LA`, `RL`, `RM`, `RR`, `RA`, `KM`) and are localized only at presentation/export time via `backend.i18n.translate_position()`.
   - Tag keys stored in SQLite stay canonical (`tor`, `fehlwurf`, `parade`, etc.) and are localized only at presentation/export time via `backend.i18n.translate_tag()`.
