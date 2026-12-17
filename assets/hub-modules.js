/**
 * StudyHub Module Registry
 * ------------------------
 * Entkoppelt die Tab-Leiste vom Inhaltstyp eines Tabs.
 * Aktuell enthalten:
 *  - "html-file": Lädt eine lokale HTML-Datei per <iframe src="...">.
 *  - "html-embedded": Lädt eine im Browser gespeicherte HTML-Datei per <iframe srcdoc="...">.
 *
 * Erweiterbarkeit:
 * Spätere interaktive Editoren (z. B. "mindmap", "diagram") können hier einfach
 * über StudyHubModules.register({ type: "mindmap", label: "Mindmap", mount(ctx) { ... } })
 * registriert werden, ohne dass der Kern-Hub umgebaut werden muss.
 */
(function (global) {
  "use strict";

  var registry = Object.create(null);

  /**
   * Minimaler Fallback-Bridge-Code für beliebig importierte HTML-Dateien,
   * die noch keine eigene StudyHub-Bridge enthalten.
   * Synchronisiert data-theme und sichert Standard-Formularfelder.
   */
  function buildFallbackBridgeScript() {
    var code = [
      "(function () {",
      "  if (window.StudyHub || window.Lernhub) return;",
      "  var state = {};",
      "  function getFieldKey(el, idx) {",
      "    if (el.dataset && el.dataset.persist) return el.dataset.persist;",
      "    if (el.id) return 'id:' + el.id;",
      "    if (el.name) return 'name:' + el.name + ':' + idx;",
      "    return 'auto:' + el.tagName.toLowerCase() + ':' + idx;",
      "  }",
      "  function applyState(st) {",
      "    state = st && typeof st === 'object' ? st : {};",
      "    var els = document.querySelectorAll('input, textarea, select, details');",
      "    for (var i = 0; i < els.length; i++) {",
      "      var el = els[i];",
      "      if (el.type === 'file' || el.type === 'password' || el.type === 'submit' || el.type === 'button') continue;",
      "      var key = getFieldKey(el, i);",
      "      if (!Object.prototype.hasOwnProperty.call(state, key)) continue;",
      "      var val = state[key];",
      "      if (el.tagName === 'DETAILS') { el.open = Boolean(val); }",
      "      else if (el.type === 'checkbox') { el.checked = Boolean(val); }",
      "      else if (el.type === 'radio') { el.checked = (el.value === val); }",
      "      else { el.value = val != null ? String(val) : ''; }",
      "    }",
      "  }",
      "  function saveField(el) {",
      "    if (!el || el.type === 'file' || el.type === 'password' || el.type === 'submit' || el.type === 'button') return;",
      "    var els = document.querySelectorAll('input, textarea, select, details');",
      "    var idx = Array.prototype.indexOf.call(els, el);",
      "    if (idx < 0) return;",
      "    var key = getFieldKey(el, idx);",
      "    var val;",
      "    if (el.tagName === 'DETAILS') val = el.open;",
      "    else if (el.type === 'checkbox') val = el.checked;",
      "    else if (el.type === 'radio') { if (!el.checked) return; val = el.value; }",
      "    else val = el.value;",
      "    state[key] = val;",
      "    var patch = {}; patch[key] = val;",
      "    try { window.parent.postMessage({ channel: 'studyhub', type: 'state:patch', patch: patch }, '*'); } catch (_e) {}",
      "  }",
      "  window.addEventListener('message', function (e) {",
      "    var msg = e && e.data;",
      "    if (!msg || (msg.channel !== 'studyhub' && msg.channel !== 'lernhub')) return;",
      "    if (msg.type === 'init') {",
      "      if (msg.theme) document.documentElement.setAttribute('data-theme', msg.theme);",
      "      applyState(msg.state);",
      "    } else if (msg.type === 'theme' && msg.theme) {",
      "      document.documentElement.setAttribute('data-theme', msg.theme);",
      "    }",
      "  });",
      "  document.addEventListener('input', function (e) { saveField(e.target); }, true);",
      "  document.addEventListener('change', function (e) { saveField(e.target); }, true);",
      "  document.addEventListener('toggle', function (e) { if (e.target && e.target.tagName === 'DETAILS') saveField(e.target); }, true);",
      "  function notifyReady() {",
      "    try { window.parent.postMessage({ channel: 'studyhub', type: 'ready' }, '*'); } catch (_e) {}",
      "  }",
      "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', notifyReady);",
      "  else notifyReady();",
      "})();"
    ].join("\n");

    return "\n<script>\n" + code + "\n<" + "/script>\n";
  }

  function injectFallbackBridgeIfNeeded(html) {
    var source = String(html || "");
    if (source.indexOf("studyhub:bridge") !== -1 || source.indexOf("lernhub:bridge") !== -1) {
      return source;
    }
    var scriptTag = buildFallbackBridgeScript();
    var bodyCloseIdx = source.lastIndexOf("</body>");
    if (bodyCloseIdx !== -1) {
      return source.slice(0, bodyCloseIdx) + scriptTag + source.slice(bodyCloseIdx);
    }
    return source + scriptTag;
  }

  function createIframeElement(title) {
    var iframe = document.createElement("iframe");
    iframe.className = "tab-frame";
    iframe.title = title || "Lernseite";
    return iframe;
  }

  function register(definition) {
    if (!definition || typeof definition.type !== "string" || typeof definition.mount !== "function") {
      throw new Error("Ungültige Modul-Definition für StudyHubModules.register");
    }
    registry[definition.type] = definition;
  }

  function get(type) {
    return registry[type] || null;
  }

  function list() {
    return Object.keys(registry).map(function (key) {
      return registry[key];
    });
  }

  // Modul 1: Lokale HTML-Datei per relativem Pfad (z. B. "pages/kapitel-1.html")
  register({
    type: "html-file",
    label: "Lokale HTML-Datei",
    mount: function (ctx) {
      var iframe = createIframeElement(ctx.tab.title);
      iframe.addEventListener("load", function () {
        if (typeof ctx.onFrameLoad === "function") {
          ctx.onFrameLoad(iframe);
        }
      });
      iframe.src = ctx.tab.src;
      ctx.container.appendChild(iframe);

      return {
        element: iframe,
        iframe: iframe,
        setTheme: function (theme, channel) {
          try {
            if (iframe.contentWindow) {
              var channels = channel ? [channel] : ["studyhub", "lernhub"];
              channels.forEach(function (ch) {
                iframe.contentWindow.postMessage({
                  channel: ch,
                  type: "theme",
                  theme: theme
                }, "*");
              });
            }
          } catch (_err) {
            // ignore
          }
        },
        reload: function () {
          iframe.src = ctx.tab.src;
        },
        destroy: function () {
          iframe.src = "about:blank";
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }
      };
    }
  });

  // Modul 2: Selbsttragend importierte HTML-Datei aus IndexedDB
  register({
    type: "html-embedded",
    label: "Importierte HTML-Datei",
    mount: function (ctx) {
      var iframe = createIframeElement(ctx.tab.title);
      var destroyed = false;

      iframe.addEventListener("load", function () {
        if (typeof ctx.onFrameLoad === "function") {
          ctx.onFrameLoad(iframe);
        }
      });
      ctx.container.appendChild(iframe);

      function loadEmbeddedContent() {
        (global.StudyHubStorage || global.LernhubStorage).getEmbeddedHtml(ctx.hubKey, ctx.tab.id).then(function (record) {
          if (destroyed) {
            return;
          }
          if (record && typeof record.html === "string") {
            iframe.srcdoc = injectFallbackBridgeIfNeeded(record.html);
          } else {
            iframe.srcdoc = [
              "<!DOCTYPE html><html lang='de'><head><meta charset='UTF-8'>",
              "<style>body{font-family:system-ui,sans-serif;padding:2rem;color:#444;}</style>",
              "</head><body><h2>Seite nicht gefunden</h2>",
              "<p>Der gespeicherte HTML-Inhalt für diesen Tab fehlt im Browser-Speicher.</p>",
              "</body></html>"
            ].join("");
          }
        });
      }

      loadEmbeddedContent();

      return {
        element: iframe,
        iframe: iframe,
        setTheme: function (theme, channel) {
          try {
            if (iframe.contentWindow) {
              var channels = channel ? [channel] : ["studyhub", "lernhub"];
              channels.forEach(function (ch) {
                iframe.contentWindow.postMessage({
                  channel: ch,
                  type: "theme",
                  theme: theme
                }, "*");
              });
            }
          } catch (_err) {
            // ignore
          }
        },
        reload: function () {
          loadEmbeddedContent();
        },
        destroy: function () {
          destroyed = true;
          iframe.removeAttribute("srcdoc");
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }
      };
    }
  });

  var api = {
    register: register,
    get: get,
    list: list
  };

  global.StudyHubModules = api;
  global.LernhubModules = api;
})(window);
