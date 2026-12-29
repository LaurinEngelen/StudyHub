# StudyHub – Modulares Offline-Lernframework

Ein schlankes, komplett unabhängiges HTML/CSS/JS-Framework (ohne externe Bibliotheken, ohne Build-Tool, ohne Server), mit dem du KI-generierte Lern-HTMLs pro Kurs sammeln, in Tabs darstellen, flexibel umbenennen und deren Zustand lokal speichern kannst.

## Ordnerstruktur

- [index.html](index.html) – Hauptdatei von StudyHub (einfach im Browser öffnen)
- [hub.config.js](hub.config.js) – Standard-Konfiguration (Hub-Titel, Theme, Start-Tabs)
- [assets/hub.css](assets/hub.css) – Layout, schmaler Header, Light/Dark-Mode-Variablen
- [assets/hub-progress.css](assets/hub-progress.css) & [assets/hub-progress.js](assets/hub-progress.js) – Segmentierte Fortschrittsleiste (in den Einstellungen ein-/ausschaltbar)
- [assets/hub-editor.css](assets/hub-editor.css), [assets/hub-editor.js](assets/hub-editor.js) & [assets/studyhub-editor-agent.js](assets/studyhub-editor-agent.js) – Editiermodus (Markieren, Text/SVG bearbeiten, In Datei speichern, KI-Agent-Auftrag)
- [assets/hub-storage.js](assets/hub-storage.js) – Speicherverwaltung (pro Ordner getrennter Zustand, IndexedDB für importierte HTMLs, Backup/Export)
- [assets/hub-modules.js](assets/hub-modules.js) – Erweiterbare Modul-Registry (`html-file`, `html-embedded`, später z. B. Mindmaps/Editoren)
- [assets/hub.js](assets/hub.js) – Tab-Leiste, Inline-Umbenennung, Drag & Drop, `postMessage`-Bridge
- [pages/_vorlage.html](pages/_vorlage.html) – Vorlage für neue Lern-HTMLs mit fertiger Theme-, Speicher-, Scroll- & Editor-Bridge (im Hub unsichtbar)
- [pages/_mindmap.html](pages/_mindmap.html) – Integrierte lokale Mindmap-Seite (Knoten, Details, Auto-Layout, JSON-Export/Import)
- [pages/_dokumente.html](pages/_dokumente.html) – Integrierte lokale Dokumentenverwaltung (PDF, Rich-Markdown inkl. Mermaid/KaTeX/Alerts, Bilder, CSV, Text)
- [pages/_plot-vergleich.html](pages/_plot-vergleich.html) – Integrierter lokaler Plot- & Metrik-Vergleich (Ordner-Import, Sortier-Tabelle, Lightbox)
- [pages/_page-editor.html](pages/_page-editor.html) – Integrierter Baukasten-Seiteneditor (Box-für-Box HTML-Elemente hinzufügen, Vorschau, HTML/JSON-Export)
- [pages/_abfrage-trainer.html](pages/_abfrage-trainer.html) – Optionaler Abfrage-Trainer & Prüfungs-Lernplan (JSON-Fragenkatalog, Selbstabfrage, Lernplan mit Fortschritts-Sync)
- [tools/editor_einbinden.py](tools/editor_einbinden.py) – Hilfsskript, um `studyhub-editor-agent.js` in bestehende Lernseiten einzubinden oder zu entfernen
- [assets/vendor/](assets/vendor/) – Lokal gebündelte Offline-Bibliotheken (Mermaid & KaTeX inkl. Schriften für den Markdown-Leser)
- [AGENT_LERNSEITEN.md](AGENT_LERNSEITEN.md) – Verbindliche Anleitung für KI-Agenten zum Erstellen neuer Lernseiten
- [update-hubs.ps1](update-hubs.ps1) & [StudyHubs-aktualisieren.bat](StudyHubs-aktualisieren.bat) – 1-Klick-Updater für alle Kurs-Kopien

---

## Als Vorlage für einen neuen Kurs nutzen

1. Kopiere den gesamten Ordner und benenne die Kopie nach deinem Kurs (z. B. `Mathe-1` oder `Biologie-LK`).
2. Öffne die [index.html](index.html) in der neuen Kopie per Doppelklick im Browser.
3. Klicke oben rechts auf **⚙ Einstellungen** und vergib den Namen für diesen StudyHub.
4. Jeder kopierte Kurs-Ordner erhält automatisch seinen eigenen Speicherbereich (`hubId: "auto"` in [hub.config.js](hub.config.js)), sodass sich Kurse niemals gegenseitig überschreiben.

---

## Neue Lern-HTMLs & Werkzeuge modular hinzufügen

Du hast vier Möglichkeiten, neue Seiten oder Werkzeuge einzubinden:

1. **Integrierte Werkzeuge über `+ Tab`:** Klicke oben auf **+ Tab** und wähle unter *1. Integrierte Werkzeuge erstellen* einfach **Mindmap**, **Dokumentenverwaltung**, **Plot-Vergleich**, **Page Editor** oder **Abfrage-Trainer & Lernplan**. Jeder erstellte Tab speichert seinen Zustand lokal und isoliert in diesem Hub.
2. **Per Drag & Drop (am schnellsten für HTML-Seiten):** Ziehe eine `.html`-Datei direkt auf das StudyHub-Fenster. Die Seite wird lokal in IndexedDB gespeichert und sofort als neuer Tab geöffnet.
3. **Über den Ordner `pages/` einlesen:** Lege neue Lern-HTMLs in den Unterordner `pages/`, klicke im Hub auf **+ Tab** und wähle unter *3. Datei(en) oder Ordner aus `pages/` verknüpfen* einzelne Dateien oder den gesamten `pages`-Ordner aus. Alle neuen HTML-Dateien (außer Dateien mit `_` am Anfang beim Ordner-Scan) werden erkannt und als relative Tabs verknüpft.
4. **Fest über `hub.config.js`:** Trage neue Dateien aus `pages/` unter `tabs` in [hub.config.js](hub.config.js) ein – oder lade unter **⚙ Einstellungen** eine fertig generierte `hub.config.js` herunter und ersetze die alte Datei im Ordner.

### Tabs verwalten
- **Tab umbenennen:** Doppelklick auf den Tab-Namen, `F2` drücken oder über das `⋯`-Menü / Rechtsklick → *Tab umbenennen*.
- **Reihenfolge ändern:** Tabs direkt per Drag & Drop verschieben oder im Kontextmenü nach links/rechts bewegen.
- **Sicherung:** Unter **⚙ Einstellungen** kannst du jederzeit ein komplettes `.json`-Backup (inkl. Lernständen, Fortschrittsleiste, Editor-Vormerkungen und importierten HTMLs) exportieren und wieder importieren sowie die Fortschrittsleiste ein- oder ausschalten.
- **Editiermodus:** Über das Stift-Symbol oben rechts kannst du Stellen für den KI-Agenten vormerken, Texte und SVG-Diagramme direkt ändern, gezielt in die HTML-Datei speichern oder einen fertigen **Agent-Auftrag** (Markdown/JSON) exportieren. Weitere bestehende Seiten einrichten: `python3 tools/editor_einbinden.py pages/` (rückgängig mit `--entfernen`) oder über [update-hubs.ps1](update-hubs.ps1).

---

## Vorlage & Prompt-Tipp für neue Lernseiten

Wenn du neue Lern-HTMLs generieren lässt, gib am besten folgende Anforderungen mit:

> „Erstelle mir eine neue Lernseite zum Thema **[THEMA]** unter `pages/[dateiname].html`. Lies vorher unbedingt [AGENT_LERNSEITEN.md](AGENT_LERNSEITEN.md) und nutze [pages/_vorlage.html](pages/_vorlage.html) als Basis. Keine Sidebar oben (Sidebox-Inhaltsangabe links, Inhalt mittig), einfache Sprache mit viel Erklärung drum herum, viele beschreibende SVG-Grafiken mit interaktiven Schiebereglern, funktionierender Light/Dark-Mode + Zustandsspeicherung, und prüfe am Ende, dass sich keine Texte überlappen oder aus Boxen herausragen.“

Auch fremde HTML-Dateien ohne `StudyHub`-Bridge funktionieren per Drag & Drop: StudyHub injiziert dafür automatisch eine leichte Fallback-Bridge für `data-theme` und Standard-Formularfelder.

---

## Spätere Erweiterbarkeit (Mindmaps, Diagramm-Editoren etc.)

In [assets/hub-modules.js](assets/hub-modules.js) ist eine kleine Modul-Registry (`StudyHubModules.register(...)`) eingebaut. Neue interaktive Tab-Typen (z. B. `mindmap` oder `diagram`) können dort später direkt als eigenes Modul registriert werden, ohne dass Header, Speicherlogik oder bestehende Tabs umgebaut werden müssen.
