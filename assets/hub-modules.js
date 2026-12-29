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
      "  var hits = [], hitIdx = -1;",
      "  function clearHits() {",
      "    var marks = document.querySelectorAll('mark.studyhub-hit');",
      "    for (var i = 0; i < marks.length; i++) {",
      "      var p = marks[i].parentNode; if (!p) continue;",
      "      p.replaceChild(document.createTextNode(marks[i].textContent || ''), marks[i]);",
      "      try { p.normalize(); } catch (_e) {}",
      "    }",
      "    hits = []; hitIdx = -1;",
      "  }",
      "  function jumpHit(idx) {",
      "    if (!hits.length) { hitIdx = -1; try { window.parent.postMessage({ channel: 'studyhub', type: 'search:matches', count: 0, index: -1 }, '*'); } catch (_e) {} return; }",
      "    for (var i = 0; i < hits.length; i++) hits[i].classList.remove('is-current');",
      "    hitIdx = ((idx % hits.length) + hits.length) % hits.length;",
      "    var t = hits[hitIdx]; t.classList.add('is-current');",
      "    var p = t.parentElement; while (p) { if (p.tagName === 'DETAILS' && !p.open) p.open = true; p = p.parentElement; }",
      "    try { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_e) { t.scrollIntoView(true); }",
      "    try { window.parent.postMessage({ channel: 'studyhub', type: 'search:matches', count: hits.length, index: hitIdx }, '*'); } catch (_e) {}",
      "  }",
      "  function highlightQuery(q) {",
      "    clearHits();",
      "    var trimmed = String(q || '').trim();",
      "    if (!trimmed || !document.body) { jumpHit(-1); return; }",
      "    if (!document.getElementById('studyhub-search-style')) {",
      "      var st = document.createElement('style'); st.id = 'studyhub-search-style';",
      "      st.textContent = 'mark.studyhub-hit{background:#fde047;color:#1a1c1e;padding:0 2px;border-radius:3px;}mark.studyhub-hit.is-current{background:#fb923c;color:#111;outline:2px solid #ea580c;}[data-theme=dark] mark.studyhub-hit{background:#854d0e;color:#fef9c3;}[data-theme=dark] mark.studyhub-hit.is-current{background:#ea580c;color:#fff;outline:2px solid #fdba74;}';",
      "      (document.head || document.documentElement).appendChild(st);",
      "    }",
      "    var toks = trimmed.split(/\\s+/).filter(Boolean).sort(function (a, b) { return b.length - a.length; });",
      "    var pat = toks.map(function (t) { return t.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'); }).join('|');",
      "    if (!pat) { jumpHit(-1); return; }",
      "    var rx = new RegExp('(' + pat + ')', 'gi');",
      "    var nodes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false), n;",
      "    while ((n = w.nextNode())) {",
      "      if (!n.nodeValue || !n.nodeValue.trim()) continue;",
      "      var el = n.parentElement, skip = false;",
      "      while (el && el !== document.body) {",
      "        var tag = el.tagName ? el.tagName.toUpperCase() : '';",
      "        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || tag === 'OPTION' || tag === 'SVG' || (el.namespaceURI && el.namespaceURI.indexOf('svg') !== -1) || (el.classList && el.classList.contains('toc-side'))) { skip = true; break; }",
      "        el = el.parentElement;",
      "      }",
      "      if (!skip && rx.test(n.nodeValue)) nodes.push(n);",
      "      rx.lastIndex = 0;",
      "    }",
      "    for (var k = 0; k < nodes.length; k++) {",
      "      var tn = nodes[k], txt = tn.nodeValue, par = tn.parentNode; if (!par) continue;",
      "      var frag = document.createDocumentFragment(), last = 0, m; rx.lastIndex = 0;",
      "      while ((m = rx.exec(txt)) !== null) {",
      "        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));",
      "        var mk = document.createElement('mark'); mk.className = 'studyhub-hit'; mk.textContent = m[0];",
      "        frag.appendChild(mk); hits.push(mk); last = rx.lastIndex;",
      "      }",
      "      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));",
      "      par.replaceChild(frag, tn);",
      "    }",
      "    jumpHit(0);",
      "  }",
      "  window.addEventListener('message', function (e) {",
      "    var msg = e && e.data;",
      "    if (!msg || (msg.channel !== 'studyhub' && msg.channel !== 'lernhub')) return;",
      "    if (msg.type === 'init') {",
      "      if (msg.theme) document.documentElement.setAttribute('data-theme', msg.theme);",
      "      applyState(msg.state);",
      "    } else if (msg.type === 'theme' && msg.theme) {",
      "      document.documentElement.setAttribute('data-theme', msg.theme);",
      "    } else if (msg.type === 'search:highlight') {",
      "      highlightQuery(msg.query);",
      "    } else if (msg.type === 'search:step' && hits.length) {",
      "      jumpHit(hitIdx + (Number(msg.delta) || 1));",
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

  /** Gleicher Code wie der Block "studyhub:scroll" in pages/_vorlage.html */
  function buildScrollReporterScript() {
    return "\n<script>\n" + [
      "/* studyhub:scroll – meldet Scrollstand und Seitenlänge an die Fortschrittsleiste im Hub */",
      "(function (global) {",
      "  \"use strict\";",
      "  if (!global.parent || global.parent === global) return;",
      "  var queued = false;",
      "  var last = \"\";",
      "",
      "  function report(force) {",
      "    queued = false;",
      "    var root = document.scrollingElement || document.documentElement;",
      "    var vh = root.clientHeight;",
      "    if (!vh) return; // Tab ist gerade ausgeblendet",
      "    var y = Math.max(0, Math.round(root.scrollTop));",
      "    var max = Math.max(0, root.scrollHeight - vh);",
      "    var loaded = document.readyState === \"complete\";",
      "    var key = [y, max, vh, loaded].join(\"|\");",
      "    if (!force && key === last) return;",
      "    last = key;",
      "    try {",
      "      global.parent.postMessage({ channel: \"studyhub\", type: \"scroll:progress\", y: y, max: max, vh: vh, loaded: loaded }, \"*\");",
      "    } catch (_err) {}",
      "  }",
      "",
      "  function queue() {",
      "    if (queued) return;",
      "    queued = true;",
      "    global.requestAnimationFrame(function () { report(false); });",
      "  }",
      "",
      "  global.addEventListener(\"scroll\", queue, { passive: true });",
      "  global.addEventListener(\"resize\", queue);",
      "  global.addEventListener(\"load\", function () { setTimeout(queue, 0); });",
      "  global.addEventListener(\"message\", function (event) {",
      "    var msg = event && event.data;",
      "    if (event.source === global.parent && msg && msg.type === \"scroll:request\") report(true);",
      "  });",
      "  if (\"ResizeObserver\" in global && document.body) new ResizeObserver(queue).observe(document.body);",
      "  queue();",
      "})(window);"
    ].join("\n") + "\n<" + "/script>\n";
  }

  function insertBeforeBodyEnd(source, scriptTag) {
    var bodyCloseIdx = source.lastIndexOf("</body>");
    if (bodyCloseIdx !== -1) {
      return source.slice(0, bodyCloseIdx) + scriptTag + source.slice(bodyCloseIdx);
    }
    return source + scriptTag;
  }

  function injectFallbackBridgeIfNeeded(html) {
    var source = String(html || "");
    if (source.indexOf("studyhub:scroll") === -1) {
      source = insertBeforeBodyEnd(source, buildScrollReporterScript());
    }
    if (source.indexOf("studyhub:bridge") !== -1 || source.indexOf("lernhub:bridge") !== -1) {
      return source;
    }
    return insertBeforeBodyEnd(source, buildFallbackBridgeScript());
  }

  /**
   * Bindet den Editor-Agenten vor dem ersten Script im <body> ein (oder richtet einen
   * vorhandenen Verweis neu aus). In srcdoc gilt der Pfad des Hubs, deshalb absolute URL.
   */
  function injectEditorAgent(html, agentSrc) {
    var tag = '<script src="' + agentSrc + '"><' + "/script>";
    var existing = /<script[^>]*src=["'][^"']*studyhub-editor-agent\.js["'][^>]*>\s*<\/script>/i;
    var source = String(html || "");
    if (existing.test(source)) {
      return source.replace(existing, function () { return tag; });
    }
    var bodyMatch = /<body\b[^>]*>/i.exec(source);
    var from = bodyMatch ? bodyMatch.index + bodyMatch[0].length : 0;
    var rel = source.slice(from).search(/<script\b/i);
    var pos = rel !== -1 ? from + rel : source.lastIndexOf("</body>");
    if (pos < 0) {
      pos = source.length;
    }
    return source.slice(0, pos) + tag + "\n  " + source.slice(pos);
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
            iframe.srcdoc = injectEditorAgent(
              injectFallbackBridgeIfNeeded(record.html),
              new URL("assets/studyhub-editor-agent.js", document.baseURI).href
            );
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
    list: list,
    injectEditorAgent: injectEditorAgent
  };

  global.StudyHubModules = api;
  global.LernhubModules = api;
})(window);
