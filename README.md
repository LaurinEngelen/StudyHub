# Lernhub – Modulares Offline-Lernframework

Ein schlankes, komplett unabhängiges HTML/CSS/JS-Framework (ohne externe Bibliotheken, ohne Build-Tool, ohne Server), mit dem du KI-generierte Lern-HTMLs pro Kurs sammeln, in Tabs darstellen, flexibel umbenennen und deren Zustand lokal speichern kannst.

## Ordnerstruktur

- [index.html](index.html) – Hauptdatei des Lernhubs (einfach im Browser öffnen)
- [hub.config.js](hub.config.js) – Standard-Konfiguration (Hub-Titel, Theme, Start-Tabs)
- [assets/hub.css](assets/hub.css) – Layout, schmaler Header, Light/Dark-Mode-Variablen
- [assets/hub-storage.js](assets/hub-storage.js) – Speicherverwaltung (pro Ordner getrennter Zustand, IndexedDB für importierte HTMLs, Backup/Export)
- [assets/hub-modules.js](assets/hub-modules.js) – Erweiterbare Modul-Registry (`html-file`, `html-embedded`, später z. B. Mindmaps/Editoren)
- [assets/hub.js](assets/hub.js) – Tab-Leiste, Inline-Umbenennung, Drag & Drop, `postMessage`-Bridge
- [pages/_vorlage.html](pages/_vorlage.html) – Vorlage für neue Lern-HTMLs mit fertiger Theme- & Speicher-Bridge
- [pages/willkommen.html](pages/willkommen.html) – Startseite mit interaktiver Checkliste & Notizen
- [pages/beispiel-lernkarten.html](pages/beispiel-lernkarten.html) – Beispiel-Lernmodul (Lernkarten-Trainer)

---

## Als Vorlage für einen neuen Kurs nutzen

1. Kopiere den gesamten Ordner **Lernhub** und benenne die Kopie nach deinem Kurs (z. B. `Mathe-1` oder `Biologie-LK`).
2. Öffne die [index.html](index.html) in der neuen Kopie per Doppelklick im Browser.
3. Klicke oben links auf den Titel **Mein Lernhub**, um ihn direkt in deinen Kursnamen umzubenennen.
4. Jeder kopierte Kurs-Ordner erhält automatisch seinen eigenen Speicherbereich (`hubId: "auto"` in [hub.config.js](hub.config.js)), sodass sich Kurse niemals gegenseitig überschreiben.

---

## Neue Lern-HTMLs modular hinzufügen

Du hast drei Möglichkeiten, neue Seiten einzubinden:

1. **Per Drag & Drop (am schnellsten):** Ziehe eine `.html`-Datei direkt auf das Lernhub-Fenster. Die Seite wird lokal in IndexedDB gespeichert und sofort als neuer Tab geöffnet.
2. **Über den Ordner `pages/` einlesen:** Kopiere neue Lern-HTMLs in den Unterordner `pages/`, klicke im Hub auf **+ Tab** → **Ordner „pages“ auswählen …** und wähle den `pages`-Ordner aus. Alle neuen HTML-Dateien (außer Dateien mit `_` am Anfang) werden erkannt und als relative Tabs verknüpft.
3. **Fest über `hub.config.js`:** Trage neue Dateien aus `pages/` unter `tabs` in [hub.config.js](hub.config.js) ein – oder lade unter **⚙ Einstellungen** eine fertig generierte `hub.config.js` herunter und ersetze die alte Datei im Ordner.

### Tabs verwalten
- **Tab umbenennen:** Doppelklick auf den Tab-Namen, `F2` drücken oder über das `⋯`-Menü / Rechtsklick → *Tab umbenennen*.
- **Reihenfolge ändern:** Tabs direkt per Drag & Drop verschieben oder im Kontextmenü nach links/rechts bewegen.
- **Sicherung:** Unter **⚙ Einstellungen** kannst du jederzeit ein komplettes `.json`-Backup (inkl. Lernständen und importierten HTMLs) exportieren und wieder importieren.

---

## Vorlage & Prompt-Tipp für neue Lernseiten

Wenn du neue Lern-HTMLs generieren lässt, gib am besten folgende Anforderungen mit:

> „Erstelle eine komplett eigenständige, offline-fähige HTML-Datei (nur HTML, CSS, JS, keine externen CDNs oder Bibliotheken) basierend auf [pages/_vorlage.html](pages/_vorlage.html). Nutze die CSS-Variablen mit `[data-theme="dark"]` und die vorhandene `Lernhub`-Bridge bzw. `data-persist`-Attribute, damit Dark Mode und Lernstand im Lernhub automatisch gespeichert werden.“

Auch fremde HTML-Dateien ohne `Lernhub`-Bridge funktionieren per Drag & Drop: Der Hub injiziert dafür automatisch eine leichte Fallback-Bridge für `data-theme` und Standard-Formularfelder.

---

## Spätere Erweiterbarkeit (Mindmaps, Diagramm-Editoren etc.)

In [assets/hub-modules.js](assets/hub-modules.js) ist eine kleine Modul-Registry (`LernhubModules.register(...)`) eingebaut. Neue interaktive Tab-Typen (z. B. `mindmap` oder `diagram`) können dort später direkt als eigenes Modul registriert werden, ohne dass Header, Speicherlogik oder bestehende Tabs umgebaut werden müssen.
