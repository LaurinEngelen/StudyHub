# Arbeitsanweisung für Agenten: Lern-HTMLs für StudyHub erstellen

Diese Datei ist die verbindliche Anleitung für KI-Agenten, die neue Lernseiten für dieses StudyHub-Projekt erstellen. Lies diese Anleitung **vor** dem Erstellen jeder neuen Lernseite vollständig und halte alle Vorgaben ein.

---

## 1. Zweck & Schnellstart für den Agenten

1. Lies zuerst [pages/_vorlage.html](pages/_vorlage.html) als technische Ausgangsbasis.
2. Erstelle die neue Lernseite als **eine einzelne, komplett eigenständige HTML-Datei** im Unterordner `pages/` (z. B. `pages/<thema>.html`, Kleinbuchstaben, Bindestriche, ohne Leerzeichen oder Umlaute im Dateinamen).
3. Setze einen klaren, kurzen `<title>` (dieser dient StudyHub automatisch als Vorschlag für den Tab-Namen).
4. Optional, falls gewünscht oder beauftragt: Ergänze die neue Datei als einzeiligen Eintrag unter `tabs` in [hub.config.js](hub.config.js), damit sie beim nächsten Öffnen von [index.html](index.html) direkt als Tab erscheint.

---

## 2. Technisches Format & StudyHub-Kompatibilität

Jede Lernseite muss zu 100 % offline über `file://` (Doppelklick oder im `<iframe>` von StudyHub) funktionieren:

- **Nur reines HTML, CSS und klassisches JavaScript** in einer einzigen `.html`-Datei.
- **Verboten:**
  - Externe CDNs, externe Schriftarten, Icons oder Bibliotheken (`http://`, `https://`).
  - `<script type="module">` (funktioniert über `file://` oft nicht wegen CORS).
  - `fetch()` oder `XMLHttpRequest` auf lokale Dateien.
- **StudyHub-Bridge einbinden:** Übernimm den gesamten `<script>`-Block mit dem Marker `/* studyhub:bridge */` aus [pages/_vorlage.html](pages/_vorlage.html) unverändert oder erweitere ihn nur kompatibel. Damit funktionieren Light/Dark-Sync und Zustandsspeicherung sowohl in StudyHub als auch standalone beim direkten Öffnen.
- **Editor-Script einbinden:** Direkt vor dem ersten `<script>` im `<body>` steht `<script src="../assets/studyhub-editor-agent.js"></script>` (in [pages/_vorlage.html](pages/_vorlage.html) schon enthalten). Damit funktionieren Markieren und Bearbeiten im Hub. Fehlt die Datei, läuft die Seite normal weiter. Diagramme, die sich nicht ändern, als fertiges Inline-SVG ins HTML schreiben statt per Script zu zeichnen: Nur dann kann der Nutzer sie selbst bearbeiten.
- **Agent-Auftrag umsetzen:** Bekommst du einen Auftrag aus „Agent-Auftrag“ im Hub, ändere nur die genannten Stellen und melde je Nummer, was du geändert hast.
- **Light- & Dark-Mode-Tokens nutzen:** Verwende die CSS-Variablen unter `:root` und `[data-theme="dark"]` aus [pages/_vorlage.html](pages/_vorlage.html), statt feste Farben hart zu codieren.
- **Standard-Bausteine aus `_vorlage.html` (flexibel einsetzbar):** Für ein einheitliches Erscheinungsbild über alle Kurse hinweg bietet [pages/_vorlage.html](pages/_vorlage.html) fertige Farb-Tokens (`--accent`, `--ok`, `--warn`, `--danger` jeweils mit `-soft`) und CSS-Klassen (`.callout`, `.callout-info`, `.callout-warn`, `.callout-ok`, `.figure-box`, `.figure-caption`, `.controls-grid`, `.slider-row`, `.live-explain`, `details.check-box`, `.table-wrap`). Nutze diese als Standardbasis – **du musst dich aber nicht zu 100 % starr daran halten**, wenn für ein spezielles Thema ein eigenes Layout, ein individuelles interaktives Widget oder eine andere Visualisierung besser geeignet ist (solange Offline-Fähigkeit, Light/Dark-Mode, Zustandsspeicherung und der Überlappungs-Check eingehalten bleiben).
- **Fortschrittsleiste:** Übernimm auch den Block mit dem Marker `studyhub:scroll` direkt hinter der Bridge aus [pages/_vorlage.html](pages/_vorlage.html). Er meldet den Scrollstand an die Leiste im Hub. Ohne ihn bleibt das Segment der Seite leer. Seiten, die keine Lektion sind, bekommen in [hub.config.js](hub.config.js) `progress: false`.
- **Zustand konsequent speichern:**
  - Nutze `data-persist="<eindeutiger-key>"` für alle `<input>`-Felder (inkl. Schieberegler und Checkboxen), `<textarea>`, `<select>` und `<details>`.
  - Nutze für komplexere Zustände (z. B. Quiz-Punkte, Lernkarten-Fortschritt, gewählte Filter) `StudyHub.ready(...)`, `StudyHub.get(key, fallback)`, `StudyHub.set(key, value)` und `StudyHub.setAll(obj)`. (Aus Kompatibilitätsgründen funktioniert auch der Alias `Lernhub`.)

---

## 3. Seiten-Layout & Navigation (Inhaltsangabe als Sidebox links)

- **Inhaltsangabe als Sidebox links, keine Leiste oben:** Die Sprunglinks (`<a href="#sec-...">`) stehen nummeriert in einer schmalen Box am linken Rand (`aside.toc-side`). Sie bleibt beim Scrollen stehen und markiert automatisch den Abschnitt, der gerade gelesen wird. Oben auf der Seite gibt es **keine** zusätzliche Inhaltsleiste.
- **Der Inhalt bleibt mittig:** Die Sidebox darf den Inhalt **nicht** zur Seite schieben. Sie ist `position: fixed` und liegt im freien linken Rand. Damit der Inhalt exakt mittig bleibt, wird links **und** rechts gleich viel Platz reserviert; bei kleineren Bildschirmen wird der Inhalt dafür symmetrisch etwas schmaler.
- **Breite des Inhalts:** Der Hauptinhalt darf breiter als eine DIN-A4-Seite sein: bis `--content-max: 1200px`. Er ist einspaltig und in klare, luftige Karten (`section.card`) gegliedert.
- **Schmale Bildschirme (unter `1200px`):** Die Sidebox ist versteckt und klappt über den kleinen Knopf **„☰ Inhalt“** unten links von links herein (Hintergrund abgedunkelt). Sie schließt sich beim Klick auf einen Eintrag, auf den Hintergrund oder mit `Esc`. Auf `320px`–`768px` müssen alle Elemente sauber untereinander fließen.
- **Bausteine unverändert übernehmen:** Kopiere HTML, CSS und JavaScript unten 1:1 und passe nur Titel und Einträge an. Außerdem im Grundlayout: `.container { max-width: var(--content-max, 1200px); margin: 20px auto 0; }` und `.card { scroll-margin-top: 16px; }` (damit Sprunglinks die Abschnittsüberschrift nicht verdecken).

```html
<body>
  <div class="page-layout">
    <aside class="toc-side" id="toc-side" aria-label="Inhaltsübersicht">
      <div class="toc-title">Thema · Inhalt</div>
      <nav class="toc-nav">
        <a href="#sec-warum"><span class="toc-num">1</span><span class="toc-txt">Worum geht es?</span></a>
        <a href="#sec-modell"><span class="toc-num">2</span><span class="toc-txt">Grundprinzip</span></a>
        <a href="#sec-labor"><span class="toc-num">3</span><span class="toc-txt">Interaktives Labor</span></a>
        <a href="#sec-stolperfallen"><span class="toc-num">4</span><span class="toc-txt">Stolperfallen</span></a>
        <a href="#sec-check"><span class="toc-num">5</span><span class="toc-txt">Selbsttest</span></a>
      </nav>
    </aside>

    <main class="container">
      <!-- section.card mit id="sec-..." -->
    </main>
  </div>

  <button type="button" class="toc-toggle" id="toc-toggle" aria-controls="toc-side" aria-expanded="false">☰ Inhalt</button>
  <div class="toc-backdrop" id="toc-backdrop"></div>
  <!-- danach: StudyHub-Bridge und Seiten-Script -->
</body>
```

```css
/* ---------- Inhaltsangabe als Sidebox links ---------- */
/* Der Inhalt bleibt immer mittig – die Sidebox liegt links im freien Rand daneben */
.page-layout { --content-max: 1200px; --toc-w: clamp(168px, 13.5vw, 230px); --toc-gap: 20px; }
.toc-side {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 40;
  width: min(290px, 86vw);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px 12px 24px;
  background-color: var(--surface);
  border-right: 1px solid var(--border);
  box-shadow: 4px 0 18px rgba(0, 0, 0, 0.18);
  transform: translateX(-105%);
  visibility: hidden;
  transition: transform 0.2s ease, visibility 0s linear 0.2s;
  scrollbar-width: thin;
}
.toc-side.open { transform: none; visibility: visible; transition: transform 0.2s ease, visibility 0s; }
.toc-side .toc-title {
  margin: 2px 8px 10px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--accent);
}
.toc-nav { display: flex; flex-direction: column; gap: 1px; }
.toc-nav a {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  padding: 5px 8px 5px 6px;
  border-left: 3px solid transparent;
  border-radius: 6px;
  font-size: 13.5px;
  line-height: 1.35;
  color: var(--text-secondary);
  text-decoration: none;
  overflow-wrap: anywhere;
}
.toc-nav a .toc-num {
  flex: 0 0 1.7em;
  text-align: right;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  opacity: 0.75;
}
.toc-nav a .toc-txt { flex: 1 1 auto; min-width: 0; }
.toc-nav a:hover { color: var(--text); background-color: var(--surface-muted); }
.toc-nav a.active {
  color: var(--accent);
  font-weight: 600;
  border-left-color: var(--accent);
  background-color: var(--accent-soft);
}
.toc-toggle {
  position: fixed;
  left: 12px;
  bottom: 12px;
  z-index: 41;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background-color: var(--surface);
  color: var(--text);
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
}
.toc-backdrop {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 39;
  background-color: rgba(0, 0, 0, 0.35);
}
.toc-backdrop.show { display: block; }
@media (min-width: 1200px) {
  /* links und rechts gleich viel Platz reservieren, damit der Inhalt genau mittig bleibt */
  .page-layout > .container { max-width: min(var(--content-max), calc(100% - 2 * (var(--toc-w) + var(--toc-gap)))); }
  .toc-side {
    top: 20px;
    bottom: auto;
    left: max(16px, calc(50% - var(--content-max) / 2 - var(--toc-gap) - var(--toc-w)));
    z-index: 30;
    width: var(--toc-w);
    max-height: calc(100vh - 40px);
    padding: 14px 8px 16px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: none;
    transform: none;
    visibility: visible;
    transition: none;
  }
  .toc-toggle, .toc-backdrop { display: none !important; }
}
@media (prefers-reduced-motion: reduce) {
  .toc-side { transition: none; }
}
```

```javascript
// im Seiten-Script (klassisches <script>, nach dem Inhalt)
/* Inhaltsangabe als Sidebox links: aktiven Abschnitt markieren;
   unter 1200px Breite klappt sie über den Knopf „☰ Inhalt“ von links herein */
(function tocSide() {
  var side = document.getElementById("toc-side"), btn = document.getElementById("toc-toggle"), back = document.getElementById("toc-backdrop");
  var links = document.querySelectorAll(".toc-nav a"), map = {};
  for (var i = 0; i < links.length; i++) map[links[i].getAttribute("href").slice(1)] = links[i];
  var wide = window.matchMedia ? window.matchMedia("(min-width: 1200px)") : null;
  function isWide() { return !!(wide && wide.matches); }
  function setOpen(open, focusBtn) {
    if (!side) return;
    side.classList.toggle("open", open);
    if (back) back.classList.toggle("show", open);
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      var a = side.querySelector("a.active") || links[0];
      if (a) { try { a.focus({ preventScroll: true }); } catch (_e) { a.focus(); } }
    } else if (focusBtn && btn) btn.focus();
  }
  if (btn) btn.addEventListener("click", function () { setOpen(!side.classList.contains("open")); });
  if (back) back.addEventListener("click", function () { setOpen(false); });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.key === "Esc") && side && side.classList.contains("open")) setOpen(false, true);
  });
  for (var j = 0; j < links.length; j++) links[j].addEventListener("click", function () { if (!isWide()) setOpen(false); });
  if (wide) {
    var onWide = function () { if (isWide()) setOpen(false); };
    if (wide.addEventListener) wide.addEventListener("change", onWide); else if (wide.addListener) wide.addListener(onWide);
  }
  if (!("IntersectionObserver" in window)) return;
  var obs = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      var a = map[en.target.id];
      if (!a) return;
      for (var k = 0; k < links.length; k++) links[k].classList.remove("active");
      a.classList.add("active");
      if (side && side.scrollHeight > side.clientHeight + 1) {
        var d = a.getBoundingClientRect().top - side.getBoundingClientRect().top;
        side.scrollTop += d - side.clientHeight / 2 + a.offsetHeight / 2;
      }
    });
  }, { root: document, rootMargin: "-35% 0px -60% 0px" });
  Object.keys(map).forEach(function (id) { var sec = document.getElementById(id); if (sec) obs.observe(sec); });
})();
```

---

## 4. Einfache Sprache & ausführliche Erklärung drum herum

Schreibe so, dass jemand ohne Vorwissen das Thema wirklich versteht – nicht nur als Stichpunkt-Spickzettel, sondern als **geduldiger, gut strukturierter Lernbegleiter**:

- **Einfache, klare Sprache:** Kurze Sätze, aktive Verben, keine unnötige Verschachtelung.
- **Fachbegriffe sofort erklären:** Jeder neue Fachbegriff wird beim ersten Auftreten in Alltagsworten erklärt (am besten mit einem kurzen Vergleich oder Beispiel in Klammern oder einem eigenen Mini-Hinweis).
- **Viel Kontext drum herum:**
  1. **Warum ist das wichtig? / Wofür braucht man das?** Starte jedes Thema mit dem praktischen Nutzen oder einem konkreten Alltagsproblem.
  2. **Alltags-Analogie vor der Theorie:** Erkläre die Grundidee zuerst anschaulich (z. B. mit einem Bild aus dem Alltag), bevor Formeln, Definitionen oder Code folgen.
  3. **Schritt-für-Schritt-Herleitung:** Zerlege komplexe Abläufe in nummerierte, nachvollziehbare Einzelschritte und erkläre nicht nur *was* passiert, sondern *warum*.
  4. **Typische Stolperfallen („Häufige Fehler“):** Benenne 2–4 typische Denkfehler ausdrücklich und zeige, wie man sie vermeidet.
  5. **Aktives Überprüfen:** Baue am Ende (oder nach größeren Abschnitten) kleine Selbstchecks ein – z. B. Aufklapp-Fragen mit `<details data-persist="...">` („Erst selbst überlegen, dann aufklappen“) oder ein kurzes Mini-Quiz mit direktem Feedback.

---

## 5. Viele beschreibende Grafiken & interaktive Schieberegler

Reine Textwände sind verboten. Jede Lernseite soll durch **anschauliche Grafiken** und **interaktive Elemente** begreifbar werden:

- **Mehrere beschreibende Grafiken einbauen:** Erstelle pro Thema mindestens 2–4 aussagekräftige **Inline-SVG-Grafiken** (oder `<canvas>`, falls für Kurven/Animationen besser geeignet), z. B.:
  - Ablauf- und Prozessdiagramme (Ursache → Wirkung),
  - Funktionsgraphen, Verteilungen oder Vektor-/Geometrie-Skizzen,
  - Vorher-/Nachher-Vergleiche oder schematische Aufbauten mit klaren Beschriftungen.
  - Keine reinen Deko-Bildchen – jede Grafik muss einen konkreten Lerninhalt erklären und direkt darunter in 1–3 Sätzen beschrieben sein.
- **Schieberegler (`<input type="range">`) wo immer sinnvoll:**
  - Sobald ein Thema Parameter, Mengen, Verhältnisse, Winkel, Wahrscheinlichkeiten, Frequenzen, Kosten, Geschwindigkeiten oder Zeitverläufe hat, baue ein kleines **interaktives Experimentier-Feld** mit einem oder mehreren Schiebereglern ein.
  - Jeder Schieberegler braucht:
    1. Ein klares `<label>` plus live angezeigten Zahlenwert inkl. Einheit (z. B. `2,5x` oder `45°`),
    2. `data-persist="..."` (damit der eingestellte Zustand gespeichert bleibt),
    3. Eine direkt gekoppelte **Live-Grafik** (SVG oder Canvas), die sich beim Ziehen sofort flüssig verändert,
    4. Eine kurze **dynamische Klartext-Erklärung** unter der Grafik („Was passiert gerade?“), die in einfachen Worten beschreibt, was die aktuelle Einstellung bedeutet,
    5. Einen **Zurücksetzen-Button** für die Standardwerte.
- **Theme-Tauglichkeit aller Grafiken:**
  - In Inline-SVGs konsequent CSS-Variablen (`var(--text)`, `var(--text-secondary)`, `var(--accent)`, `var(--border)`, `var(--surface)`) verwenden, damit Light und Dark Mode sofort sauber aussehen.
  - Bei `<canvas>`-Grafiken über `StudyHub.onThemeChange(...)` (bzw. Lesen der CSS-Variablen per `getComputedStyle(document.documentElement)`) beim Theme-Wechsel automatisch neu zeichnen.

---

## 6. Konstruktionsregeln gegen Überlappungen & herausragende Texte

Texte dürfen niemals aus Boxen herausragen, abgeschnitten werden oder andere Texte/Linien unleserlich überdecken. Beachte beim Schreiben von CSS und SVG strikt diese Regeln:

### Regeln für SVG-Grafiken
- Immer `viewBox="0 0 W H"` zusammen mit `style="width: 100%; height: auto; display: block;"` nutzen – niemals starre Pixel-Größen ohne responsive Skalierung.
- **Großzügiger Innenabstand in der `viewBox`:** Halte links, rechts, oben und unten mindestens **28–44 Einheiten Sicherheitsrand** frei, bevor Achsenbeschriftungen oder Rand-Labels beginnen.
- **Kurze Labels in der Grafik, lange Texte darunter:** In der Grafik stehen nur kurze Stichwörter oder Zahlen (1–3 Wörter). Längere Erklärungen gehören **immer** in die Bildunterschrift unter dem `<svg>`.
- **Abstand zu Linien & Kurven:** Platziere Labels nicht direkt auf Kurven oder Achsen, sondern leicht versetzt oder mit einem kleinen abdeckenden Hintergrund-Rechteck (`fill="var(--surface)"`, leichtes `rx="4"`), damit Linien niemals durch Text laufen.
- **Keine Text-Umrandungen (Halo/Outline):** Verwende auf SVG-`<text>` kein `paint-order: stroke` mit `stroke: var(--bg)` / `var(--surface)` – das erzeugt unschöne helle/dunkle Ränder auf farbigen Flächen.
- **Koordinaten bei Schiebereglern klemmen:** Wenn ein Label einem beweglichen Punkt folgt, begrenze seine X/Y-Position mit `Math.max(min, Math.min(max, pos))` auf den sicheren Innenbereich der `viewBox` und runde Zahlenwerte immer sauber (`toFixed(1)` / `toFixed(2)`), damit Labels nicht plötzlich riesig werden und über den Rand springen.
- **SVG-Textumbruch vermeiden oder explizit lösen:** SVG-`<text>` bricht nicht automatisch um. Entweder kurz halten oder gezielt mehrere `<tspan>`-Zeilen mit passendem `dy` und ausreichend Box-Höhe einplanen.

### Regeln für CSS-Boxen & Layout
- **Keine feste `height` für Text-Container:** Nutze `min-height` statt `height`, damit Boxen bei größerem Text oder auf schmalen Bildschirmen mitwachsen können.
- **Flex- & Grid-Schutz:** Setze bei Flex-/Grid-Kindern `min-width: 0;`, damit langer Text oder Code sauber umbricht, statt den Container aufzusprengen.
- **Tabellen & lange Formeln/Code:** Immer in einen Wrapper mit `overflow-x: auto;` packen; lange Wörter mit `overflow-wrap: anywhere;` absichern.
- **Kein `overflow: hidden` auf Text-Karten**, das Inhalte still abschneiden könnte.

---

## 7. Verbindlicher Qualitäts- & Überlappungs-Check vor Abgabe

Prüfe jede neu erstellte HTML-Seite **vor der Fertigstellung** anhand dieser Checkliste:

1. **Offline-Check:** Keine `http://`-, `https://`-Links, kein `fetch(`, kein `type="module"`.
2. **Layout-Check:** Inhaltsangabe als Sidebox links (ab `1200px` sichtbar, darunter über „☰ Inhalt“ ausklappbar), **keine** Leiste oben; der Inhalt bleibt exakt mittig und wird nicht von der Sidebox verschoben oder überdeckt; lesbar bei `360px`, `768px`, `1280px` und `1920px` Breite.
3. **Sprach- & Inhalts-Check:** Einfache Sprache, Fachbegriffe erklärt, Alltagsbeispiele + „Warum?“-Einleitung + Stolperfallen + Selbsttest vorhanden.
4. **Theme-Check:** Sowohl im Light Mode als auch im Dark Mode (`data-theme="dark"`) haben alle Texte, Karten, Formulare und Grafiken klaren Kontrast.
5. **Interaktivitäts- & Speicher-Check:** Alle Schieberegler bei **Minimum, Mitte und Maximum** testen; Seite neu laden und prüfen, ob eingestellte Regler/Notizen/Checklisten erhalten bleiben.
6. **Automatischer Überlappungs- & Überlauf-Check (Pflicht bei Browser-Test):**
   Führe bei geöffnetem Dokument (am besten bei `1920px`, `1280px` und `360px` Breite sowie an Extrempositionen der Schieberegler) folgendes Prüf-Skript in der DevTools-Konsole bzw. per Browser-Prüfung aus. **Bestanden nur bei 0 Treffern:**

```javascript
(function auditLayoutAndSvg() {
  var issues = [];

  // 1. Horizontaler Seitenüberlauf
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) {
    issues.push("Seite hat horizontalen Überlauf: " +
      document.documentElement.scrollWidth + " > " + document.documentElement.clientWidth);
  }

  // 2. HTML-Container, deren Inhalt aus der Box ragt (ohne gewollte Scroll-Wrapper)
  var blocks = document.querySelectorAll("section, article, .card, p, h1, h2, h3, label, button");
  for (var i = 0; i < blocks.length; i++) {
    var el = blocks[i];
    var cs = getComputedStyle(el);
    if (cs.display === "none" || cs.overflowX === "auto" || cs.overflowX === "scroll") continue;
    if (el.scrollWidth > el.clientWidth + 2) {
      issues.push("Text/Element ragt horizontal heraus: <" + el.tagName.toLowerCase() + "> \"" +
        (el.textContent || "").trim().slice(0, 40) + "\"");
    }
  }

  // 3. SVG-Text-Bounds gegen SVG-Rahmen & paarweise Überlappungen
  var svgs = document.querySelectorAll("svg");
  for (var s = 0; s < svgs.length; s++) {
    var svg = svgs[s];
    var svgRect = svg.getBoundingClientRect();
    if (svgRect.width === 0 || svgRect.height === 0) continue;

    var texts = svg.querySelectorAll("text");
    var rects = [];
    for (var t = 0; t < texts.length; t++) {
      var textEl = texts[t];
      if (!(textEl.textContent || "").trim()) continue;
      var r = textEl.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;

      if (
        r.left < svgRect.left - 1 ||
        r.right > svgRect.right + 1 ||
        r.top < svgRect.top - 1 ||
        r.bottom > svgRect.bottom + 1
      ) {
        issues.push("SVG #" + s + " Text ragt heraus: \"" + textEl.textContent.trim() + "\"");
      }
      rects.push({ el: textEl, rect: r });
    }

    for (var a = 0; a < rects.length; a++) {
      for (var b = a + 1; b < rects.length; b++) {
        var r1 = rects[a].rect;
        var r2 = rects[b].rect;
        var overlap = !(r1.right <= r2.left + 1 || r1.left >= r2.right - 1 ||
                        r1.bottom <= r2.top + 1 || r1.top >= r2.bottom - 1);
        if (overlap) {
          issues.push("SVG #" + s + " Text-Überlappung: \"" +
            rects[a].el.textContent.trim() + "\" <-> \"" + rects[b].el.textContent.trim() + "\"");
        }
      }
    }
  }

  // 4. Sidebox-Inhaltsangabe: Inhalt mittig, keine Überdeckung, keine alte Leiste oben
  var side = document.getElementById("toc-side");
  var main = document.querySelector("main.container");
  if (!side || !main) {
    issues.push("Sidebox-Inhaltsangabe (#toc-side) oder main.container fehlt");
  } else {
    var mr = main.getBoundingClientRect();
    var sr = side.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    if (Math.abs((mr.left + mr.right) / 2 - vw / 2) > 1.5) issues.push("Inhalt ist nicht mittig");
    if (getComputedStyle(side).visibility === "visible" && !side.classList.contains("open") && sr.right > mr.left - 8) {
      issues.push("Sidebox überdeckt den Inhalt");
    }
  }
  if (document.querySelector(".toc-bar, .toc-wrap")) issues.push("Alte Inhaltsleiste oben (.toc-bar) ist noch vorhanden");

  if (issues.length === 0) {
    console.log("CHECK OK: Keine Überlappungen und keine herausragenden Texte.");
  } else {
    console.warn("CHECK FEHLER (" + issues.length + "):", issues);
  }
  return issues;
})();
```

---

## 8. Fertiger Kurz-Prompt für neue Themen

Diesen Text kannst du direkt kopieren, wenn du dir vom Agenten ein neues Thema erstellen lässt:

> „Erstelle mir eine neue Lernseite zum Thema **[THEMA]** unter `pages/[dateiname].html`. Halte dich dabei strikt an [AGENT_LERNSEITEN.md](AGENT_LERNSEITEN.md) und nutze [pages/_vorlage.html](pages/_vorlage.html) als Basis. Inhaltsangabe als Sidebox links (keine Leiste oben, der Inhalt bleibt mittig), einfache Sprache mit viel Erklärung drum herum, viele beschreibende SVG-Grafiken mit interaktiven Schiebereglern, funktionierender Light/Dark-Mode + Zustandsspeicherung, und prüfe am Ende, dass sich keine Texte überlappen oder aus Boxen herausragen.“

---

## 9. Plot-Vergleich & Experiment-Ergebnisse für StudyHub vorbereiten

StudyHub enthält mit [pages/_plot-vergleich.html](pages/_plot-vergleich.html) ein eingebautes Vergleichs-Werkzeug (über **+ Tab** → *Plot-Vergleich* erreichbar). Wenn du als KI-Agent Trainingsläufe, Experimente oder Simulationen auswertest und der Nutzer die Ergebnisse in StudyHub vergleichen möchte, erzeuge die Ausgabedateien genau in der folgenden Struktur, damit der Nutzer den Ordner direkt über **📂 Ordner laden** einlesen kann:

### 1. Empfohlene Ordnerstruktur

Lege pro Experiment/Run einen eigenen Unterordner an und gib Plots, die nebeneinander verglichen werden sollen, in jedem Run **exakt denselben Dateinamen**:

```text
outputs/
├── metrics.csv                     (optional: zentrale Metrik-Tabelle aller Runs)
├── compare/                        (optional: übergreifende Vergleichs-Plots)
│   └── 01_overview_compare.png
├── B0E0/
│   └── R1/
│       ├── metrics.json            (optional: Run-spezifische Metriken)
│       └── plots/                  (Unterordner wie plots/, figs/, figures/, images/ werden automatisch ignoriert)
│           ├── 01_loss_curves.png
│           └── 02_roc_confusion.png
└── B2E0/
    └── R1/
        └── plots/
            ├── 01_loss_curves.png
            └── 02_roc_confusion.png
```

- **Flachere Varianten** funktionieren genauso (z. B. `Variante_A/loss.png`, `Variante_B/loss.png` → Runs `Variante_A` und `Variante_B`).
- **Unterstützte Bildformate:** `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`, `.gif`.
- **Tipp für Dark Mode:** Speichere Plots idealerweise mit weißem oder hellem Hintergrund (nicht volltransparent mit schwarzer Schrift), oder nutze im Plot-Vergleich die weiße Bild-Hinterlegung, die StudyHub automatisch unter jedes Plot-Bild legt.

### 2. Unterstützte Metrik-Formate (für die sortierbare Vergleichstabelle)

Der Plot-Vergleich erkennt beim Ordner-Import (oder über **📊 Metriken laden**) automatisch folgende Formate:

1. **Zentrale `metrics.csv`** (Komma oder Semikolon getrennt):
   - Die Spalte `run` (alternativ `key`, `name`, `experiment`, `id` oder die erste Spalte) muss exakt zum Run-Namen passen (z. B. `B0E0/R1` oder `Variante_A`).
   - Eine optionale Spalte `desc` (`description`, `beschreibung`) wird als Kurzbeschreibung im Run-Header und in der Tabelle angezeigt.
   - Alle weiteren Spalten werden automatisch als sortierbare Metrik-Spalten übernommen.

   ```csv
   run,desc,auc,f1,mae
   B0E0/R1,Baseline 2 Ch.,0.866,0.785,6.05
   B2E0/R1,Stride 30s,0.868,0.614,5.48
   ```

2. **Zentrale `data.json` oder `metrics.json`** im Root-Ordner:
   - Entweder im Format `{ "runs": [ { "key": "B0E0/R1", "desc": "...", "metrics": { "auc": "0.866" } } ] }`,
   - als Array `[{ "run": "B0E0/R1", "desc": "...", "auc": 0.866 }]`,
   - oder als Map `{ "B0E0/R1": { "desc": "...", "metrics": { "auc": 0.866 } } }`.

3. **Run-lokale `metrics.json`** im jeweiligen Run-Ordner (z. B. `outputs/B0E0/R1/metrics.json`):
   ```json
   {
     "desc": "Baseline 2 Ch.",
     "metrics": { "auc": 0.866, "f1": 0.785, "mae": 6.05 }
   }
   ```
   *(Flache Key-Value-Objekte ohne `metrics`-Wrapper werden ebenfalls erkannt.)*

---

## 10. Übungsseiten (Aufgabe, Protokoll, Code)

Eine Übungsseite ist **das Protokoll mit Erklärungen**, keine Zusammenfassung der Erkenntnisse. Wer sie liest, muss die Übung nachvollziehen und jede Codezeile erklären können.

### Vor dem Schreiben
- Lies vollständig: Aufgabenblatt, README (Protokoll), Code, Konfigurationen und Manifeste.
- Prüfe mit `git status` und `git log`, ob du den neuesten Stand hast.
- Führe keine Experimente, Messungen oder Modell-Läufe neu aus, ohne zu fragen.

### Dateiname
`pages/ueNN-<thema>.html`, Tab-Titel `ÜN · <Thema>`, Eintrag in `hub.config.js`.

### Aufbau, in dieser Reihenfolge
1. **Worum geht es?** Tabelle: Teil, Aufgabe, Ergebnis. Offene Teile nennen. Kurz erklären, woran man Aufgabe, Ausgabe, Antwort und Erklärung erkennt.
2. **Aufbau des Systems.** Ein großes SVG-Diagramm mit allen Bausteinen und beschrifteten Pfeilen. Dazu: alle Begriffe aus dem Bild, eine Tabelle (Baustein, Aufgabe, Anzahl, merkt er sich etwas?, Datei) und „Warum ist es so gebaut?“.
3. **Ein Ablauf durchs System.** Dasselbe Diagramm, ein Regler geht die Schritte einer typischen Anfrage durch.
4. **Start.** Die Befehle aus dem Protokoll, dazu eine Tabelle: Befehl, was passiert.
5. **Je Teilaufgabe**, in der Reihenfolge des Aufgabenblatts:
   Aufgabe (wörtlich) → Befehle und Ausgabe → Antwort aus dem Protokoll → Erklärung.
6. **Was noch offen ist.** Tabelle: Punkt, warum er zählt, nächster Schritt.
7. **Selbsttest und Notizfeld.**

### Protokoll übernehmen
- Aufgaben, Befehle, Ausgaben, Tabellen und Antworten **vollständig und wörtlich**. Möglichst per Skript aus dem README einsetzen, nicht abtippen.
- Nur Tippfehler korrigieren und das auf der Seite sagen. Zahlen nie ändern.
- Ist eine Antwort leer, steht dort „Hier steht im Protokoll noch nichts“. Ein Lösungsweg folgt getrennt und gibt sich nicht als Antwort der Studierenden aus.
- Bewertung getrennt vom Protokoll: was stimmt, was fehlt, welche Fehler in den Ausgaben stecken, auch wenn das README sie nicht nennt.
- Kennzeichne **nachgerechnet**, **Vermutung** und **nicht gemessen**.
- Wurde Code nach den Messungen geändert, sage das.
- Keine Namen, Matrikelnummern, Schlüssel oder Inhalte aus `.env`.

### Code erklären
- Nur echte Ausschnitte aus den Dateien, Auslassungen mit `…`. Dateiname steht darüber.
- **Code links, Erklärung rechts** (auf schmalen Bildschirmen untereinander).
- Kleine Blöcke, höchstens etwa 8 Zeilen. Lange Konfigurationsblöcke dürfen länger sein.
- Zu jedem Block: Was tut er? Warum? Neue Begriffe sofort erklären.
- Alle selbst geschriebenen Stellen (TODOs) und die vorgegebenen Dateien, ohne die man den Ablauf nicht versteht.

### Bedienung (ersetzt „Regler wo immer sinnvoll“ aus Abschnitt 5)
- **Keine Auswahlmenüs** (`<select>`). Vergleiche als Tabelle oder Bild nebeneinander zeigen.
- **Kaum Klappboxen:** höchstens ein bis zwei, nur für Zusatzwissen. Aufgaben, Ausgaben, Antworten und Erklärungen sind immer sichtbar.
- Regler nur, wo sich wirklich etwas stufenweise ändert (Schritt, Zeit, Menge), insgesamt etwa 3 bis 6.
- Feste Messwerte als feste Grafik zeigen, nicht hinter einem Regler verstecken.

### Vor der Abgabe, zusätzlich zu Abschnitt 7
- Jede Zeile des Protokolls steht auf der Seite (per Skript vergleichen).
- Jede gezeigte Codezeile steht so in der Datei (per Skript vergleichen).
- Bildschirmfotos ansehen: hell, dunkel, schmal. Automatische Prüfungen allein reichen nicht.
- Keine Namen oder Matrikelnummern auf der Seite.
