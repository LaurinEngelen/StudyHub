# Verbesserungsideen: Alle bestehenden Seiten editierbar machen

Dieses Dokument fasst die möglichen Ansätze zusammen, um neben dem neuen [Page Editor](pages/_page-editor.html) auch **alle bestehenden Lernseiten** in StudyHub bearbeitbar und per Baukastenprinzip erweiterbar zu machen.

---

## Ausgangslage & Abgrenzung

- **Eingebaute Spezial-Werkzeuge** ([pages/_mindmap.html](pages/_mindmap.html), [pages/_dokumente.html](pages/_dokumente.html), [pages/_plot-vergleich.html](pages/_plot-vergleich.html)) sind eigenständige Apps mit eigenen Editoren und bleiben unverändert.
- **Lernseiten** (`pages/*.html` sowie importierte HTML-Tabs) folgen den Vorgaben aus [AGENT_LERNSEITEN.md](AGENT_LERNSEITEN.md) und [pages/_vorlage.html](pages/_vorlage.html) – häufig mit linker Inhaltsangabe (`aside.toc-side`), `section.card`-Boxen und teilweise eigenen interaktiven Widgets/Scripts.

---

## Option 1: Direkter „Bearbeiten“-Modus für alle bestehenden Lernseiten *(empfohlen)*

Statt bestehende HTML-Seiten komplett umzubauen, erhält jede Lernseite über ein gemeinsames Editor-Addon (in [pages/_vorlage.html](pages/_vorlage.html), [assets/hub-modules.js](assets/hub-modules.js) und [update-hubs.ps1](update-hubs.ps1)) einen **„✎ Seite bearbeiten“**-Schalter.

- **Bestehende Inhalte direkt editieren:** Texte, Überschriften, Listen, Tabellen und Hinweisboxen innerhalb der `section.card`-Boxen können im Bearbeitungsmodus direkt angeklickt und geändert werden.
- **Box für Box erweitern:** Zwischen und nach bestehenden Boxen erscheint ein **„+ Element hinzufügen“**-Button mit den Bausteinen aus dem Page Editor (Überschrift, Absatz, Hinweisbox, Checkliste, Aufklapp-Box, Bild, Code, Tabelle …). Boxen lassen sich außerdem verschieben, duplizieren oder ausblenden/löschen.
- **Vorteile:**
  - Bestehende **interaktive Labore, SVG/Canvas-Visualisierungen, Schieberegler und eigenes JavaScript** bleiben vollständig funktionsfähig.
  - Über [update-hubs.ps1](update-hubs.ps1) kann das Editor-Addon genau wie das Such-Addon automatisch in bereits vorhandene Lernseiten aller Kurs-Hubs nachgerüstet werden.
- **Nachteile / Grenzen:**
  - Sehr stark individuell gestaltete HTML-Seiten außerhalb der `section.card`-Struktur lassen sich ggf. nur über zusätzlich eingefügte Boxen erweitern, nicht in jedem Spezial-Widget im Detail umbauen.

---

## Option 2: „Im Page Editor öffnen“ (HTML-Import / Konverter)

Bestehende Lern-HTMLs werden in [pages/_page-editor.html](pages/_page-editor.html) importiert und automatisch in einzelne Page-Editor-Blöcke zerlegt.

- **Standard-Elemente konvertieren:** `h1`–`h3`, `p`, `.callout`, `ul`/`ol`, `details`, `pre`/`code`, `table` und `figure` werden zu echten, frei editierbaren Page-Editor-Boxen.
- **Spezial-Inhalte erhalten:** Individuelle Blöcke (z. B. ein interaktives Widget) werden als **„Eigenes HTML“**-Block übernommen.
- **Vorteile:**
  - Einheitliche Bearbeitung komplett im Baukasten-Interface des Page Editors.
  - Ideal für überwiegend text- und strukturbasierte Lernseiten.
- **Nachteile / Grenzen:**
  - Bei aufwendigen Lernseiten mit eigenem CSS, linker Inhaltsangabe (`aside.toc-side`) und interaktivem JavaScript können beim Zerlegen Layout-Details oder Script-Bindungen verloren gehen.

---

## Option 3: Neue Seiten künftig direkt im Page-Editor-Format erzeugen

Ergänzend zu Option 1 oder 2 kann [AGENT_LERNSEITEN.md](AGENT_LERNSEITEN.md) so angepasst werden, dass neu generierte Lernseiten (sofern sie keine komplexe eigene JS-Simulation benötigen) direkt als kompatible Page-Editor-Seiten bzw. mit passendem Block-Schema erstellt werden.

---

## Wichtiger technischer Hinweis zur Speicherung (`file://`)

Da StudyHub offline direkt über `file://` im Browser läuft, darf der Browser aus Sicherheitsgründen keine lokalen Dateien im Ordner `pages/` stillschweigend auf der Festplatte überschreiben:

- **Automatisch im Hub:** Alle Änderungen werden sofort dauerhaft im **StudyHub-Speicher** (IndexedDB / `localStorage`, inklusive Export/Import über *⚙ Einstellungen*) pro Tab gesichert und beim nächsten Öffnen automatisch wieder angewendet.
- **Zurück in die Datei:** Um die eigentliche `.html`-Datei im `pages/`-Ordner zu aktualisieren, ist ein expliziter Klick auf **„Geänderte HTML herunterladen“** nötig (und das Ersetzen der Datei im Ordner).

---

## Entscheidungshilfe

| Kriterium | Option 1 (Globaler Bearbeitungsmodus) | Option 2 (HTML-Import in Page Editor) |
| :--- | :--- | :--- |
| Interaktive Widgets & JS bleiben intakt | Ja | Eingeschränkt |
| Bestehende Kurs-Seiten per Updater nachrüstbar | Ja (`update-hubs.ps1`) | Manuell per Import |
| Einheitliche Baukasten-UI für alle Blöcke | Teilweise (Addon auf der Seite) | Ja (vollständig im Page Editor) |
| Aufwand / Risiko für bestehende Layouts | Gering | Mittel bis hoch bei komplexen Seiten |
