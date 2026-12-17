/**
 * StudyHub-Konfiguration (Standardwerte für diesen Kurs-Ordner)
 * -------------------------------------------------------------
 * Diese Datei definiert den Namen des StudyHubs, das Standard-Theme
 * und die fest im Projektordner hinterlegten Lern-HTMLs.
 *
 * Hinweis zur Nutzung als Vorlage:
 * 1. Diesen gesamten Ordner für einen neuen Kurs kopieren.
 * 2. Neue Lern-HTMLs einfach in den Unterordner "pages/" legen.
 * 3. Entweder hier unter "tabs" eine Zeile ergänzen ODER die Seite
 *    direkt im Browser über "+ Tab" -> "Datei(en) oder Ordner aus pages/ verknüpfen"
 *    bzw. per Drag & Drop hinzufügen.
 */
window.STUDYHUB_CONFIG = {
  // "auto" trennt gespeicherte Zustände automatisch anhand des Ordnerpfads,
  // sodass jede Kurs-Kopie ihren eigenen Speicherbereich hat.
  // Alternativ kannst du hier eine feste ID vergeben (z. B. "mathe-1").
  hubId: "auto",

  // Standard-Titel des Hubs (kann in den Einstellungen jederzeit geändert werden)
  title: "Mein StudyHub",

  // "auto" (Systemeinstellung), "light" oder "dark"
  defaultTheme: "auto",

  // Modulare Seiten, die beim Start als Tabs geladen werden:
  tabs: [
    // Beispiel für Seiten im Ordner "pages/":
    // { id: "kapitel-1", title: "Kapitel 1", type: "html-file", src: "pages/kapitel-1.html" }
  ]
};
