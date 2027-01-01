# StudyHub

## Zweck & Stack
- **Ziel:** Modulares, 100 % offline-fähiges Lernseiten-Framework (läuft direkt über `file://` ohne Server/Build).
- **Stack:** Reines HTML, CSS, klassisches JavaScript + Python-Client (`client/`, `tools/`).

## Modul-Landkarte
- `index.html` & `hub.config.js` — Portal-Einstieg & Tab-Konfiguration.
- `assets/` — Kern-UI & Logik (`hub*.css/js`, `hub-storage.js`, `hub-progress.*`, `hub-editor.*`, `studyhub-editor-agent.js`).
- `pages/` — Wiederverwendbare Vorlagen (`_vorlage.html`, `_abfrage-trainer.html`, `_mindmap.html`, `_dokumente.html`, `_page-editor.html`, `_plot-vergleich.html`).
- `client/` — Desktop-/Companion-Client (`studyhub_client.py`, `hub_discovery.py`, `hub_ops.py`, `icon_gen.py`, `ui/`).
- `tools/` — Hilfsskripte (`editor_einbinden.py`).
- `update-hubs.ps1` / `StudyHubs-aktualisieren.bat` — Verteilt Updates auf Kurs-StudyHubs.
- `AGENT_LERNSEITEN.md` — Master-Anleitung (Spiegel für zentralen Skill `studyhub-lernseiten`).

## Tabus & Hinweise
- **100 % offline über `file://`:** Keine externen CDNs/Fonts/Icons, kein `<script type="module">`, kein `fetch()` auf lokale Dateien.
- Bei neuen/überarbeiteten Lernseiten den Skill `studyhub-lernseiten` (`~/ai-brain/skills/studyhub-lernseiten/`) beachten.
- Vor/nach Arbeit Git-Sync-Regel in `~/ai-brain/global/AGENTS.md` beachten (Branch: `main`).
