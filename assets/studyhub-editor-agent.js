/**
 * StudyHub Editor-Agent (läuft IN der Lernseite)
 * ----------------------------------------------
 * Einbinden mit genau einer Zeile VOR dem ersten <script> im <body>:
 *   <script src="../assets/studyhub-editor-agent.js"></script>
 *
 * Warum in der Seite? Unter file:// gilt jede Datei als fremde Herkunft; der Hub
 * kommt nicht an den DOM im iframe. Hub und Seite reden daher nur per postMessage
 * (Kanal "studyhub", Typen "editor:*").
 *
 * Warum vor dem ersten Script? Hier wird der unveränderte Quell-DOM geklont ("src").
 * Bearbeitet wird immer src UND live. Alles, was erst ein Seiten-Script erzeugt
 * (Quiz, gezeichnete SVGs, Reglerwerte), hat kein Gegenstück in src und landet
 * deshalb nie versehentlich in der gespeicherten Datei.
 *
 * Beim direkten Öffnen der Seite (ohne Hub) tut das Script nichts.
 */
(function (global) {
  "use strict";

  if (global.__studyhubEditorAgent || !global.parent || global.parent === global) return;
  global.__studyhubEditorAgent = true;

  var doc = document, root = doc.documentElement;
  var agentScript = doc.currentScript;
  var src = root.cloneNode(true);
  var toSrc = new WeakMap(), toLive = new WeakMap();

  var on = false, tool = "mark", inited = false;
  var marks = [], edits = [], conflicts = [];
  var undoStack = [], redoStack = [];
  var scriptText = "";

  function pair(live, s) {
    toSrc.set(live, s); toLive.set(s, live);
    var a = live.children, b = s.children;
    for (var i = 0; i < a.length && i < b.length; i++) pair(a[i], b[i]);
  }
  pair(root, src);

  function arr(list) { return Array.prototype.slice.call(list); }
  function uid(p) { return p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function norm(t) { return String(t || "").replace(/\s+/g, " ").trim(); }
  function isSvg(el) { return !!el && el.namespaceURI === "http://www.w3.org/2000/svg"; }
  function isHit(n) { return n.nodeType === 1 && n.localName === "mark" && n.classList.contains("studyhub-hit"); }
  function post(type, data) {
    global.parent.postMessage(Object.assign({ channel: "studyhub", type: "editor:" + type }, data || {}), "*");
  }
  function toast(text, error) { post("toast", { text: text, error: !!error }); }

  /* ======================= Selektoren & Beschreibung ======================= */

  function selectorFor(node) {
    var parts = [], cur = node, top = node;
    while (top.parentElement) top = top.parentElement;
    while (cur && cur.nodeType === 1) {
      if (cur.localName === "body" || cur.localName === "html") { parts.unshift(cur.localName); break; }
      if (cur.id && top.querySelectorAll("#" + CSS.escape(cur.id)).length === 1) {
        parts.unshift("#" + CSS.escape(cur.id)); break;
      }
      var n = 1, p = cur.previousElementSibling;
      while (p) { if (p.localName === cur.localName) n++; p = p.previousElementSibling; }
      parts.unshift(cur.localName + ":nth-of-type(" + n + ")");
      cur = cur.parentElement;
    }
    return parts.join(" > ");
  }
  function find(tree, sel) { try { return tree.querySelector(sel); } catch (_e) { return null; } }

  var LABELS = { p: "Absatz", li: "Listenpunkt", ul: "Liste", ol: "Liste", table: "Tabelle", tr: "Tabellenzeile", td: "Tabellenzelle",
    th: "Tabellenkopf", svg: "Grafik (SVG)", img: "Bild", canvas: "Grafik (Canvas)", section: "Abschnitt", details: "Klappbox",
    summary: "Klappbox-Titel", button: "Button", pre: "Code-Block", code: "Code", input: "Eingabefeld", g: "SVG-Gruppe", text: "SVG-Text",
    rect: "SVG-Rechteck", circle: "SVG-Kreis", ellipse: "SVG-Ellipse", line: "SVG-Linie", path: "SVG-Pfad", polygon: "SVG-Vieleck",
    polyline: "SVG-Linienzug", tspan: "SVG-Textzeile", main: "Ganze Seite", nav: "Navigation", aside: "Seitenleiste", label: "Beschriftung" };
  function labelFor(el) {
    var t = el.localName;
    if (/^h[1-6]$/.test(t)) return "Überschrift";
    if (el.classList.contains("figure-box")) return "Grafik-Box";
    if (el.classList.contains("figure-caption")) return "Bildunterschrift";
    if (el.classList.contains("callout")) return "Hinweis-Kasten";
    return LABELS[t] || "Bereich <" + t + ">";
  }
  function sectionOf(el) {
    var s = el.closest("section[id], article[id], [id^='sec-']");
    var h = s && s.querySelector("h1, h2, h3");
    return s ? { id: s.id, title: norm(h && h.textContent) } : null;
  }
  function snippetOf(el) {
    var t = norm(el.textContent);
    if (!t && el.getAttribute) t = norm(el.getAttribute("aria-label") || el.getAttribute("alt"));
    return t.slice(0, 160);
  }
  function describe(live) {
    var s = toSrc.get(live), base = s || live;
    var html = base.outerHTML || "";
    var d = { selector: selectorFor(base), tag: live.localName, label: labelFor(live), snippet: snippetOf(base) || snippetOf(live),
      generatedByScript: !s, htmlExcerpt: html.length > 1500 ? html.slice(0, 1500) + " …[gekürzt]" : html };
    if (s && isDyn(live, s)) d.contentFromScript = true;
    if (!s) {
      var p = live.parentElement;
      while (p && !toSrc.get(p)) p = p.parentElement;
      if (p) d.sourceContainer = selectorFor(toSrc.get(p));
    }
    if (live.localName === "svg" || isSvg(live)) {
      var label = live.getAttribute("aria-label");
      if (label) d.ariaLabel = label;
      d.svgTexts = arr(live.querySelectorAll("text")).map(function (t) { return norm(t.textContent); }).filter(Boolean).slice(0, 40);
    }
    return d;
  }
  /** Stelle wiederfinden: Selektor + Textprobe, sonst eindeutige Textprobe, sonst Selektor allein. */
  function resolve(t) {
    if (t.generatedByScript) {
      var g = find(root, t.selector);
      return g && g.localName === t.tag ? g : null;
    }
    var s = find(src, t.selector);
    if (s && s.localName === t.tag && (!t.snippet || snippetOf(s) === t.snippet)) return toLive.get(s);
    if (t.snippet && t.snippet.length > 12) {
      var same = arr(src.querySelectorAll(t.tag)).filter(function (e) { return snippetOf(e) === t.snippet; });
      if (same.length === 1) return toLive.get(same[0]);
    }
    return s && s.localName === t.tag ? toLive.get(s) : null;
  }

  /* ======================= Quell-DOM <-> Live-DOM ======================= */

  function directText(el) {
    return arr(el.childNodes).map(function (n) {
      return n.nodeType === 3 ? n.data : isHit(n) ? n.textContent : n.nodeType === 1 ? "\u0001" : "";
    }).join("");
  }
  /** Hat ein Seiten-Script den Inhalt gegenüber der Quelle verändert? */
  function isDyn(live, s) {
    if (directText(live) !== directText(s)) return true;
    if (!isSvg(s)) return false;
    return arr(s.attributes).some(function (a) { return a.name !== "class" && live.getAttribute(a.name) !== a.value; });
  }
  function collectDyn(live, s, set) {
    set = set || new Set();
    if (isDyn(live, s)) { set.add(s); return set; }
    arr(s.children).forEach(function (c) { var l = toLive.get(c); if (l) collectDyn(l, c, set); });
    return set;
  }
  function rebuildLive(live, s, dyn) {
    if (dyn && dyn.has(s)) return;
    live.replaceChildren.apply(live, arr(s.childNodes).map(function (c) {
      if (c.nodeType !== 1) return c.cloneNode(true);
      var l = toLive.get(c);
      if (l) { rebuildLive(l, c, dyn); return l; }
      l = c.cloneNode(true); pair(l, c); return l;
    }));
  }
  function mergeSrc(s, next) {
    var live = toLive.get(s), names = {};
    arr(s.attributes).concat(arr(next.attributes)).forEach(function (a) { names[a.name] = 1; });
    Object.keys(names).forEach(function (n) {
      var v = next.getAttribute(n);
      if (s.getAttribute(n) === v) return;
      [s, live].forEach(function (e) { if (e) { if (v === null) e.removeAttribute(n); else e.setAttribute(n, v); } });
    });
    var old = arr(s.children), k = 0;
    s.replaceChildren.apply(s, arr(next.childNodes).map(function (n) {
      if (n.nodeType !== 1) return n;
      var c = old[k++];
      if (c && c.localName === n.localName && c.id === n.id) { mergeSrc(c, n); return c; }
      return n;
    }));
  }
  function setInner(s, html) {
    var live = toLive.get(s), dyn = new Set();
    arr(s.children).forEach(function (c) { var l = toLive.get(c); if (l) collectDyn(l, c, dyn); });
    var next = s.cloneNode(false);
    next.innerHTML = html;
    mergeSrc(s, next);
    rebuildLive(live, s, dyn);
  }
  function serialize() {
    var dt = doc.doctype ? "<!DOCTYPE " + doc.doctype.name + ">\n" : "";
    return dt + src.outerHTML + "\n";
  }

  /* ======================= Änderungsprotokoll & Undo ======================= */

  function overlaps(a, b) {
    var x = find(src, a), y = find(src, b);
    return !!x && !!y && x !== y && (x.contains(y) || y.contains(x));
  }
  /** Mehrere Änderungen an derselben Stelle zusammenfassen; heben sie sich auf, entfällt der Eintrag. */
  function logEdit(kind, sel, before, after, label, section) {
    for (var i = edits.length - 1; i >= 0; i--) {
      if (edits[i].selector === sel && conflicts.indexOf(edits[i].id) < 0) {
        if (edits[i].after !== before) break;
        edits[i].after = after; edits[i].updatedAt = new Date().toISOString();
        if (edits[i].before === after) edits.splice(i, 1);
        return;
      }
      if (overlaps(edits[i].selector, sel)) break;
    }
    edits.push({ id: uid("e"), kind: kind, selector: sel, label: label, section: section, before: before, after: after,
      updatedAt: new Date().toISOString() });
  }
  function sendEdits() { post("edits", { edits: edits }); sendIndex(); refreshMarkTargets(); status(); }
  function sendMarks() { post("marks", { marks: marks }); status(); schedule(); }
  function status() {
    post("status", { canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, conflicts: conflicts,
      lost: marks.filter(function (m) { return !liveTargets(m).length; }).map(function (m) { return m.id; }) });
  }
  function sendIndex() {
    var c = doc.body.cloneNode(true);
    arr(c.querySelectorAll("script, style, noscript")).forEach(function (e) { e.remove(); });
    global.parent.postMessage({ channel: "studyhub", type: "search:index", text: norm(c.textContent) }, "*");
  }
  function commitEdit(kind, s, before, after) {
    if (before === after) return false;
    var live = toLive.get(s), sel = selectorFor(s), label = labelFor(live), sec = sectionOf(live);
    logEdit(kind, sel, before, after, label, sec);
    undoStack.push({ type: "edit", kind: kind, selector: sel, before: before, after: after, label: label, section: sec });
    redoStack = [];
    sendEdits(); schedule();
    return true;
  }
  function changeMarks(next) {
    undoStack.push({ type: "marks", before: marks, after: next }); redoStack = [];
    marks = next; sendMarks();
  }
  function step(from, to, key) {
    finishActive(true);
    var h = from.pop(), other = key === "before" ? "after" : "before";
    if (!h) return status();
    if (h.type === "marks") { marks = h[key]; to.push(h); return sendMarks(); }
    var s = find(src, h.selector);
    if (!s || s.innerHTML !== h[other]) { toast("Schritt lässt sich nicht mehr zurücknehmen.", true); return status(); }
    setInner(s, h[key]);
    logEdit(h.kind, h.selector, h[other], h[key], h.label, h.section);
    to.push(h); sendEdits(); schedule();
  }
  function revertEdit(id) {
    finishActive(true);
    var e = edits.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    var s = find(src, e.selector);
    if (conflicts.indexOf(id) >= 0) {
      edits = edits.filter(function (x) { return x !== e; });
      conflicts = conflicts.filter(function (x) { return x !== id; });
      return sendEdits();
    }
    if (!s || s.innerHTML !== e.after) return toast("Zuerst die spätere Änderung an derselben Stelle verwerfen.", true);
    var before = e.before, after = e.after;
    setInner(s, before);
    commitEdit(e.kind, s, after, before);
  }
  function applyEdits(list) {
    edits = []; conflicts = [];
    list.forEach(function (e) {
      var s = find(src, e.selector), cur = s && s.innerHTML;
      if (s && cur === e.after) return;                       // steht schon in der Datei
      edits.push(e);
      if (s && cur === e.before && !isDyn(toLive.get(s), s)) setInner(s, e.after);
      else conflicts.push(e.id);
    });
    if (edits.length !== list.length) post("edits", { edits: edits });
    if (list.length) sendIndex();
  }

  /* ======================= Oberfläche (Shadow DOM) ======================= */

  var host = doc.createElement("div");
  host.setAttribute("data-studyhub-editor-ui", "");
  host.style.cssText = "all:initial;display:contents";
  var ui = host.attachShadow({ mode: "open" });
  ui.innerHTML = "<style>" +
    ":host{--r:#d92d20;--rs:rgba(217,45,32,.07);--bg:#fff;--fg:#1a1c1e;--mu:#5b616a;--bd:#cfd1cb;--ac:#1b6b7a;--on:#fff}" +
    ":host([data-dark]){--r:#ff5a4f;--rs:rgba(255,90,79,.1);--bg:#1f2226;--fg:#eceef0;--mu:#a8afb8;--bd:#434952;--ac:#5eb8c9;--on:#10181a}" +
    "*{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}[hidden]{display:none!important}" +
    ".box{position:absolute;pointer-events:none;border:3px solid var(--r);border-radius:8px;background:var(--rs);z-index:35}" +
    ".box.away{border-style:dashed}.box.draft{border-style:dashed;z-index:36}" +
    ".badge{position:absolute;pointer-events:auto;height:24px;padding:0 9px;border:0;border-radius:12px;background:var(--r);color:#fff;font-size:12px;font-weight:700;line-height:24px;cursor:pointer;z-index:36;box-shadow:0 1px 4px rgba(0,0,0,.3);white-space:nowrap}" +
    ":host([data-dark]) .badge{color:#210503}" +
    ".hover,.sel,.rub{position:absolute;pointer-events:none;border-radius:6px;z-index:37}.hover{border:2px dashed var(--r)}.hover.t,.sel{border:2px solid var(--ac)}.hover.t{border-style:dashed}" +
    ".rub{border:2px dashed var(--r);background:var(--rs);border-radius:2px}" +
    ".hover span{position:absolute;left:-2px;bottom:100%;margin-bottom:2px;padding:1px 7px;border-radius:4px;background:var(--r);color:#fff;font-size:11px;white-space:nowrap}.hover.t span{background:var(--ac);color:var(--on)}" +
    ".pop,.tip{position:fixed;z-index:2147483000;background:var(--bg);color:var(--fg);border:1px solid var(--bd);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.28);font-size:13px;line-height:1.45}" +
    ".pop{width:340px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;padding:12px}.tip{max-width:320px;padding:8px 11px;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere}" +
    ".pop h4{margin:-12px -12px 2px;padding:12px 12px 0;font-size:14px;cursor:move;user-select:none;touch-action:none}.mu{color:var(--mu);font-size:12px;overflow-wrap:anywhere}.row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}" +
    "textarea,input,select{width:100%;padding:6px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg);font-size:13px}textarea{min-height:84px;margin-top:8px;resize:vertical}" +
    "input[type=color]{padding:2px;height:31px}" +
    ".b{padding:5px 10px;border:1px solid var(--bd);border-radius:6px;background:transparent;color:var(--fg);font-size:12.5px;cursor:pointer}.b:hover{border-color:var(--ac)}.b.p{background:var(--ac);border-color:var(--ac);color:var(--on);font-weight:600}.b.d{color:var(--r)}.b:disabled{opacity:.45;cursor:default}" +
    ":focus-visible{outline:2px solid var(--ac);outline-offset:1px}.sp{flex:1}" +
    ".g{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px}.g2{grid-template-columns:1fr 1fr}.g label,.f{font-size:11px;color:var(--mu);display:block}.f{margin-top:6px}" +
    ".say{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px}" +
    "@media print{.badge,.hover,.sel,.rub,.pop,.tip{display:none!important}}" +
    "</style><div id='boxes'></div><div class='hover' hidden><span></span></div><div class='sel' hidden></div><div class='rub' hidden></div>" +
    "<div class='pop' role='dialog' hidden></div><div class='tip' role='tooltip' hidden></div>";
  var elBoxes = ui.getElementById("boxes"), elHover = ui.querySelector(".hover"), elSel = ui.querySelector(".sel"),
    elRub = ui.querySelector(".rub"), elPop = ui.querySelector(".pop"), elTip = ui.querySelector(".tip");
  // Tasten in unseren Feldern dürfen keine Kürzel der Lernseite auslösen (z. B. Leertaste bei Lernkarten)
  ["keydown", "keyup", "keypress", "input", "change"].forEach(function (t) {
    ui.addEventListener(t, function (e) { e.stopPropagation(); });
  });

  function h(tag, props, kids) {
    var e = doc.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "on") Object.keys(props.on).forEach(function (t) { e.addEventListener(t, props.on[t]); });
      else if (k === "text") e.textContent = props.text;
      else if (k in e) e[k] = props[k]; else e.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function btn(text, cls, fn, title) { return h("button", { type: "button", className: "b " + (cls || ""), text: text, title: title || "", on: { click: fn } }); }
  function syncTheme() { host.toggleAttribute("data-dark", root.getAttribute("data-theme") === "dark"); }

  function placeBox(el, r, pad) {
    var w = root.clientWidth, l = Math.max(2, r.left - pad), rr = Math.min(w - 2, r.right + pad);
    el.style.left = l + global.scrollX + "px"; el.style.top = Math.max(2 - global.scrollY, r.top - pad) + global.scrollY + "px";
    el.style.width = Math.max(8, rr - l) + "px"; el.style.height = Math.max(8, r.height + 2 * pad) + "px";
  }
  function placePop(r) {
    elPop.hidden = false;
    var pw = elPop.offsetWidth, ph = elPop.offsetHeight, W = root.clientWidth, H = global.innerHeight;
    var x = r.right + 14, y = r.top;
    if (x + pw > W - 8) x = r.left - pw - 14;
    if (x < 8) { x = Math.min(W - pw - 8, Math.max(8, r.right - pw)); y = r.bottom + 12; if (y + ph > H - 8) y = r.top - ph - 12; }
    elPop.style.left = Math.max(8, x) + "px"; elPop.style.top = Math.max(8, Math.min(H - ph - 8, y)) + "px";
  }
  function closePop() { elPop.hidden = true; elPop.textContent = ""; }
  function movePop(x, y) {
    elPop.style.left = Math.max(4, Math.min(root.clientWidth - elPop.offsetWidth - 4, x)) + "px";
    elPop.style.top = Math.max(4, Math.min(global.innerHeight - elPop.offsetHeight - 4, y)) + "px";
  }
  /* Fenster an der Überschrift verschieben */
  var popAt = null;
  elPop.addEventListener("pointerdown", function (e) {
    if (e.target.localName !== "h4") return;
    var r = elPop.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    e.preventDefault(); elPop.setPointerCapture(e.pointerId);
    function mv(ev) { movePop(ev.clientX - dx, ev.clientY - dy); var q = elPop.getBoundingClientRect(); popAt = { x: q.left, y: q.top }; }
    elPop.addEventListener("pointermove", mv);
    elPop.addEventListener("lostpointercapture", function () { elPop.removeEventListener("pointermove", mv); }, { once: true });
  });

  /** Sichtbares Rechteck; scrollbare Container schneiden ab, Zugeklapptes weicht auf den Vorfahren aus. */
  function visibleRect(el) {
    var cur = el, away = false;
    while (cur && cur !== root) {
      var r = cur.getBoundingClientRect(), shown = cur.checkVisibility ? cur.checkVisibility() : true;
      if (shown && r.width > 0 && r.height > 0) {
        var b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, p = cur.parentElement;
        while (p && p !== doc.body && p !== root) {
          var cs = getComputedStyle(p);
          if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
            var q = p.getBoundingClientRect();
            b.left = Math.max(b.left, q.left); b.right = Math.min(b.right, q.right);
            b.top = Math.max(b.top, q.top); b.bottom = Math.min(b.bottom, q.bottom);
          }
          p = p.parentElement;
        }
        if (b.right - b.left > 2 && b.bottom - b.top > 2) return { rect: b, away: away };
      }
      away = true; cur = cur.parentElement;
    }
    return null;
  }
  function areaOf(els, region) {
    var u = null, away = false;
    els.forEach(function (el) {
      var v = visibleRect(el); if (!v) return;
      var r = v.rect; away = away || v.away;
      if (region && !v.away) {
        var f = el.getBoundingClientRect();
        r = { left: f.left + f.width * region.x / 100, top: f.top + f.height * region.y / 100 };
        r.right = r.left + f.width * region.w / 100; r.bottom = r.top + f.height * region.h / 100;
      }
      u = u ? { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    if (!u) return null;
    u.width = u.right - u.left; u.height = u.bottom - u.top;
    return { rect: u, away: away };
  }
  var liveCache = new Map();
  function liveTargets(m) {
    var c = liveCache.get(m.id);
    if (!c || c.m !== m || !c.els.length || c.els.some(function (e) { return !e.isConnected; })) {
      c = { m: m, els: m.targets.map(resolve).filter(Boolean) };
      liveCache.set(m.id, c);
    }
    return c.els;
  }

  var queued = false;
  function schedule() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; paint(); }); } }
  function paint() {
    var badges = [], keep = {};
    marks.forEach(function (m, i) {
      if (draft && draft.id === m.id) return;
      var a = areaOf(liveTargets(m), m.region);
      if (!a) return;
      keep[m.id] = 1;
      var box = elBoxes.querySelector("[data-box='" + m.id + "']"), badge = elBoxes.querySelector("[data-badge='" + m.id + "']");
      if (!box) {
        box = h("div", { className: "box" }); box.setAttribute("data-box", m.id);
        badge = h("button", { type: "button", className: "badge" }); badge.setAttribute("data-badge", m.id);
        bindBadge(badge, m.id);
        elBoxes.appendChild(box); elBoxes.appendChild(badge);
      }
      box.className = "box" + (a.away ? " away" : "");
      placeBox(box, a.rect, 5);
      badge.textContent = "✎ " + (i + 1);
      badge.setAttribute("aria-label", "Vorgemerkt zur Überarbeitung, Nr. " + (i + 1) + ": " + (m.comment || "ohne Kommentar"));
      var x = Math.min(root.clientWidth - 6, a.rect.right) + global.scrollX - 50, y = Math.max(2, a.rect.top + global.scrollY - 18);
      while (badges.some(function (b) { return Math.abs(b.x - x) < 50 && Math.abs(b.y - y) < 24; }) && x > 50) x -= 52;
      badges.push({ x: x, y: y });
      badge.style.left = Math.max(2, x) + "px"; badge.style.top = y + "px";
    });
    arr(elBoxes.children).forEach(function (e) { if (!keep[e.getAttribute("data-box") || e.getAttribute("data-badge")] && e !== draftBox) e.remove(); });
    if (draft) {
      var d = areaOf(draft.els, draft.region);
      if (d) { if (!draftBox.isConnected) elBoxes.appendChild(draftBox); placeBox(draftBox, d.rect, 5); }
    } else draftBox.remove();
    if (textUnit) showSel(textUnit); else if (svgSel) showSel(svgSel.el); else elSel.hidden = true;
  }
  function showSel(el) { elSel.hidden = false; placeBox(elSel, el.getBoundingClientRect(), 4); }

  function markById(id) { return marks.filter(function (m) { return m.id === id; })[0]; }
  function bindBadge(b, id) {
    function tip() {
      var m = markById(id); if (!m) return;
      elTip.textContent = "Zur Überarbeitung vorgemerkt\n" + (m.comment || "(noch ohne Kommentar)");
      elTip.hidden = false;
      var r = b.getBoundingClientRect(), y = r.bottom + 6;
      elTip.style.left = Math.max(8, Math.min(root.clientWidth - elTip.offsetWidth - 8, r.right - elTip.offsetWidth)) + "px";
      elTip.style.top = (y + elTip.offsetHeight > global.innerHeight - 8 ? r.top - elTip.offsetHeight - 6 : y) + "px";
    }
    b.addEventListener("mouseenter", tip); b.addEventListener("focus", tip);
    ["mouseleave", "blur"].forEach(function (t) { b.addEventListener(t, function () { elTip.hidden = true; }); });
    b.addEventListener("click", function () { elTip.hidden = true; openMark(id); });
  }

  /* ======================= Bereiche markieren ======================= */

  var draft = null, draftBox = h("div", { className: "box draft" });
  var chain = [];

  /** Unter dem Mauszeiger ein sinnvoll großes Element wählen: Grafik statt Strich, Absatz statt <strong>. */
  function niceTarget(t) {
    if (!t || t === root || t === doc.body || host.contains(t)) return null;
    if (isSvg(t)) { while (t && (isSvg(t.parentElement))) t = t.parentElement; return t; }
    while (t && t !== doc.body && /^inline$/.test(getComputedStyle(t).display) && t.localName !== "img") t = t.parentElement;
    return t === doc.body ? null : t;
  }
  function openDraft(els, region, exact) {
    chain = [];
    if (els.length === 1 && !region) for (var c = exact || els[0]; c && c !== doc.body; c = c.parentElement) chain.push(c);
    draft = { els: els, region: region || null, comment: "" };
    renderMarkPop();
  }
  function openMark(id) {
    var m = markById(id); if (!m) return;
    if (!on) {
      closePop();
      elPop.appendChild(h("h4", { text: "Zur Überarbeitung vorgemerkt" }));
      elPop.appendChild(h("div", { className: "say", text: m.comment || "(noch ohne Kommentar)" }));
      elPop.appendChild(h("div", { className: "mu row", text: "Zum Ändern oder Löschen den Editiermodus einschalten." }));
      elPop.appendChild(h("div", { className: "row" }, [btn("Schließen", "", closePop)]));
      var a = areaOf(liveTargets(m), m.region); if (a) placePop(a.rect);
      return;
    }
    finishActive(true);
    chain = [];
    draft = { id: id, els: liveTargets(m), region: m.region || null, comment: m.comment };
    renderMarkPop();
  }
  function renderMarkPop() {
    closePop();
    var one = draft.els.length === 1 ? draft.els[0] : null, i = chain.indexOf(one);
    var ta = h("textarea", { value: draft.comment, placeholder: "Was soll hier verbessert werden?", maxLength: 4000 });
    ta.setAttribute("aria-label", "Verbesserungswunsch");
    ta.addEventListener("input", function () { draft.comment = ta.value; });
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveDraft(); }
      if (e.key === "Escape") { e.preventDefault(); cancelDraft(); }
    });
    function pick(n) { return function () { draft.els = [chain[n]]; renderMarkPop(); }; }
    var name = draft.region ? "Ausschnitt in: " + labelFor(one) : one ? labelFor(one) : draft.els.length + " Elemente";
    elPop.appendChild(h("h4", { text: draft.id ? "Verbesserungswunsch bearbeiten" : "Bereich für KI-Agent vormerken" }));
    elPop.appendChild(h("div", { className: "mu", text: name + (one && !draft.region && snippetOf(one) ? " · „" + snippetOf(one).slice(0, 60) + "“" : "") }));
    if (chain.length > 1) {
      var bigger = btn("↑ Größer", "", pick(i + 1), "Übergeordnetes Element wählen"), smaller = btn("↓ Kleiner", "", pick(i - 1), "Kleineres Element wählen");
      bigger.disabled = i < 0 || i >= chain.length - 1; smaller.disabled = i <= 0;
      elPop.appendChild(h("div", { className: "row" }, [bigger, smaller]));
    }
    elPop.appendChild(ta);
    elPop.appendChild(h("div", { className: "row" }, [
      btn("Speichern", "p", saveDraft, "Strg+Enter"), btn("Abbrechen", "", cancelDraft),
      h("span", { className: "sp" }), draft.id ? btn("Löschen", "d", function () { deleteMark(draft.id); }) : null]));
    paint();
    var a = areaOf(draft.els, draft.region);
    placePop(a ? a.rect : { left: 40, right: 60, top: 60, bottom: 80 });
    ta.focus({ preventScroll: true });
  }
  function saveDraft() {
    if (!on || !draft) return;
    var old = draft.id && markById(draft.id);
    if (old && old.comment === draft.comment.trim()) return cancelDraft();
    var d = draft, now = new Date().toISOString(), next;
    draft = null; closePop();
    if (d.id) {
      next = marks.map(function (m) { return m.id === d.id ? Object.assign({}, m, { comment: d.comment.trim(), updatedAt: now }) : m; });
    } else {
      next = marks.concat([{ id: uid("m"), kind: d.region ? "ausschnitt" : d.els.length > 1 ? "gruppe" : "element",
        targets: d.els.map(describe), region: d.region, section: sectionOf(d.els[0]), comment: d.comment.trim(), createdAt: now, updatedAt: now }]);
    }
    changeMarks(next);
  }
  function cancelDraft() { draft = null; closePop(); schedule(); }
  function deleteMark(id) {
    if (!on) return;
    draft = null; closePop();
    changeMarks(marks.filter(function (m) { return m.id !== id; }));
    toast("Vormerkung gelöscht. Mit „Rückgängig“ holst du sie zurück.");
  }
  function refreshMarkTargets() {
    var changed = false;
    marks = marks.map(function (m) {
      var els = m.targets.map(resolve);
      if (els.some(function (e) { return !e; })) return m;
      var t = els.map(describe);
      if (JSON.stringify(t) === JSON.stringify(m.targets)) return m;
      changed = true;
      return Object.assign({}, m, { targets: t });
    });
    if (changed) sendMarks();
  }

  /** Aufgezogenes Rechteck -> Elemente. Zu mind. 60 % bedeckt = ganz gewählt, sonst eine Ebene tiefer suchen. */
  function pickRect(r) {
    var out = [];
    function cover(b) {
      var w = Math.min(b.right, r.right) - Math.max(b.left, r.left), hh = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
      return w > 0 && hh > 0 ? w * hh / (b.width * b.height || 1) : 0;
    }
    (function walk(el) {
      arr(el.children).forEach(function (c) {
        var tag = c.localName;
        if (/^(script|style|template|noscript)$/.test(tag) || (c.checkVisibility && !c.checkVisibility())) return;
        var cs = getComputedStyle(c);
        if (cs.position === "fixed") return;
        var b = c.getBoundingClientRect(), v = cover(b);
        if (!v && b.width * b.height > 0) return;
        if (v >= 0.6) { out.push(c); return; }
        if (tag === "svg" || hasInlineText(c)) { if (v >= 0.3) out.push(c); return; }
        walk(c);
      });
    })(doc.body);
    if (out.length) return { els: out };
    var t = niceTarget(doc.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
    if (!t) return null;
    var f = t.getBoundingClientRect(), pc = function (v) { return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10; };
    var x = pc((r.left - f.left) / f.width * 100), y = pc((r.top - f.top) / f.height * 100);
    return { els: [t], region: { einheit: "Prozent des Elements", x: x, y: y, w: pc((r.right - f.left) / f.width * 100 - x), h: pc((r.bottom - f.top) / f.height * 100 - y) } };
  }

  /* ======================= Text bearbeiten ======================= */

  var textUnit = null, textBefore = "", textDyn = null, hadNbsp = false;

  function hasInlineText(el) {
    return arr(el.childNodes).some(function (n) {
      return n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && !isSvg(n) && /^inline$/.test(getComputedStyle(n).display) && norm(n.textContent);
    });
  }
  function findTextUnit(t) {
    if (!t || isSvg(t)) return null;
    while (t && t !== doc.body && t !== root) {
      if (/^(input|select|textarea|canvas|img)$/.test(t.localName)) return null;
      if (getComputedStyle(t).display !== "inline" && hasInlineText(t)) return t;
      t = t.parentElement;
    }
    return null;
  }
  function usedByScript(el) {
    return !!el.id && (scriptText.indexOf('"' + el.id + '"') >= 0 || scriptText.indexOf("'" + el.id + "'") >= 0);
  }
  function unwrapHits(el) {
    arr(el.querySelectorAll("mark.studyhub-hit")).forEach(function (m) { m.replaceWith(doc.createTextNode(m.textContent)); });
    el.normalize();
  }
  function startText(unit, x, y) {
    var s = toSrc.get(unit);
    if (!s || isDyn(unit, s)) {
      toast("Diesen Text erzeugt ein Script der Seite. Er steht so nicht im HTML – bitte mit „Markieren“ für den Agenten vormerken.", true);
      return;
    }
    unwrapHits(unit);
    textUnit = unit; textBefore = s.innerHTML; textDyn = new Set(); hadNbsp = /\u00a0/.test(s.textContent);
    arr(s.children).forEach(function (c) { var l = toLive.get(c); if (l) collectDyn(l, c, textDyn); });
    arr(unit.querySelectorAll("*")).forEach(function (e) {
      if (!toSrc.get(e) || textDyn.has(toSrc.get(e)) || isSvg(e)) e.setAttribute("contenteditable", "false");
    });
    unit.setAttribute("contenteditable", "true"); unit.style.outline = "none";
    unit.focus({ preventScroll: true });
    var range = doc.caretRangeFromPoint ? doc.caretRangeFromPoint(x, y) : null;
    if (!range && doc.caretPositionFromPoint) {
      var cp = doc.caretPositionFromPoint(x, y);
      if (cp) { range = doc.createRange(); range.setStart(cp.offsetNode, cp.offset); }
    }
    if (range && unit.contains(range.startContainer)) { var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    closePop();
    function cmd(c) { return function () { unit.focus({ preventScroll: true }); doc.execCommand("styleWithCSS", false, false); doc.execCommand(c); }; }
    var bar = h("div", { className: "row" }, [btn("Speichern", "p", function () { endText(true); }, "Strg+Enter"), btn("Abbrechen", "", function () { endText(false); }, "Esc"),
      parseInt(getComputedStyle(unit).fontWeight, 10) >= 600 ? null : btn("Fett", "", cmd("bold")), btn("Kursiv", "", cmd("italic"))]);
    bar.addEventListener("mousedown", function (e) { e.preventDefault(); });  // Auswahl im Text behalten
    elPop.appendChild(h("h4", { text: "Text bearbeiten: " + labelFor(unit) }));
    elPop.appendChild(h("div", { className: "mu", text: usedByScript(unit) ? "Achtung: Ein Seiten-Script benutzt dieses Element und kann den Text überschreiben." : "Enter = Zeilenumbruch · Strg+Enter = speichern · Esc = abbrechen" }));
    elPop.appendChild(bar);
    schedule();
    var r = unit.getBoundingClientRect(); placePop({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  function cleanChildren(live) {
    var out = [];
    arr(live.childNodes).forEach(function (n) {
      if (n.nodeType === 3) {
        var t = n.data.replace(/\u200b/g, "");
        out.push(doc.createTextNode(hadNbsp ? t : t.replace(/\u00a0/g, " "))); return;
      }
      if (n.nodeType === 8) { out.push(n.cloneNode()); return; }
      if (n.nodeType !== 1) return;
      var s = toSrc.get(n);
      if (s) {
        if (!textDyn.has(s) && !isSvg(s)) s.replaceChildren.apply(s, cleanChildren(n));
        out.push(s); return;
      }
      if (n.getAttribute("contenteditable") === "false") return;       // vom Script erzeugt: nicht übernehmen
      var tag = { b: "strong", strong: "strong", i: "em", em: "em", code: "code", sub: "sub", sup: "sup", br: "br" }[n.localName];
      if (tag) { var e = doc.createElement(tag); e.append.apply(e, cleanChildren(n)); out.push(e); return; }
      if (/^(div|p)$/.test(n.localName) && out.length) out.push(doc.createElement("br"));
      out = out.concat(cleanChildren(n));
    });
    return out;
  }
  function endText(save) {
    if (!textUnit) return;
    var unit = textUnit, s = toSrc.get(unit);
    textUnit = null;
    if (save) { s.replaceChildren.apply(s, cleanChildren(unit)); s.normalize(); }
    unit.removeAttribute("contenteditable"); unit.style.outline = "";
    if (!unit.getAttribute("style")) unit.removeAttribute("style");
    arr(unit.querySelectorAll("[contenteditable]")).forEach(function (e) { e.removeAttribute("contenteditable"); });
    rebuildLive(unit, s, textDyn);
    unit.blur(); closePop();
    if (save && commitEdit("text", s, textBefore, s.innerHTML)) toast("Text geändert.");
    schedule();
  }

  /* ======================= Diagramme (SVG) bearbeiten ======================= */

  var svgSel = null, svgDrag = null;
  var SVG_NS = "http://www.w3.org/2000/svg";
  var GEO = { rect: ["x", "y", "width", "height", "rx"], text: ["x", "y"], circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"], line: ["x1", "y1", "x2", "y2"], image: ["x", "y", "width", "height"] };
  var MOVE_X = { rect: ["x"], image: ["x"], use: ["x"], circle: ["cx"], ellipse: ["cx"], line: ["x1", "x2"] };
  var MOVE_Y = { rect: ["y"], image: ["y"], use: ["y"], circle: ["cy"], ellipse: ["cy"], line: ["y1", "y2"] };
  var TOKENS = [["var(--text)", "Text"], ["var(--text-secondary)", "Text, blass"], ["var(--accent)", "Akzent"], ["var(--accent-soft)", "Akzent, hell"], ["var(--on-accent)", "Text auf Akzent"],
    ["var(--ok)", "Grün"], ["var(--ok-soft)", "Grün, hell"], ["var(--warn)", "Gelb"], ["var(--warn-soft)", "Gelb, hell"], ["var(--danger)", "Rot"], ["var(--danger-soft)", "Rot, hell"],
    ["var(--surface)", "Fläche"], ["var(--surface-muted)", "Fläche, grau"], ["var(--border)", "Rahmen"], ["none", "keine"]];

  function rootSvg(el) { while (el && isSvg(el.parentElement)) el = el.parentElement; return el; }
  function pickSvg(t) {
    if (t.localName === "tspan" || t.localName === "textPath") t = t.closest("text");
    var g = t.parentElement;
    // Wie in Präsentationsprogrammen: erster Klick = kleine Gruppe (Kasten + Text), zweiter Klick = Einzelteil
    if (g && g.localName === "g" && g.children.length <= 4 && !(svgSel && (svgSel.el === g || g.contains(svgSel.el)))) return g;
    return t;
  }
  function svgAllowed(svg) {
    var s = toSrc.get(svg);
    if (!s) return false;
    return arr(s.children).some(function (c) { return !/^(title|desc|defs)$/.test(c.localName); }) || !svg.children.length;
  }
  function selectSvg(t) {
    var svg = rootSvg(t);
    if (!svgAllowed(svg) || (t !== svg && !toSrc.get(t))) {
      svgSel = null; closePop(); schedule();
      toast("Diese Grafik zeichnet ein Script der Seite. Sie steht nicht als SVG im HTML – bitte mit „Markieren“ für den Agenten vormerken.", true);
      return false;
    }
    if (t !== svg && isDyn(t, toSrc.get(t))) {
      toast("Dieses Element steuert ein Script der Seite (z. B. ein Regler). Bitte mit „Markieren“ vormerken.", true);
      return false;
    }
    svgSel = { svg: svg, el: t };
    renderSvgPop(); schedule();
    return true;
  }
  function svgCommit(fn) {
    var s = toSrc.get(svgSel.svg), before = s.innerHTML;
    fn();
    commitEdit("svg", s, before, s.innerHTML); schedule();
  }
  /** fn auf Quell- und Live-Element gleich anwenden. */
  function both(fn) { var el = svgSel.el, s = toSrc.get(el); svgCommit(function () { fn(s); fn(el); }); }

  function leaves(el) {
    return [el].concat(arr(el.querySelectorAll("text, tspan"))).filter(function (e) {
      return /^(text|tspan)$/.test(e.localName) && arr(e.childNodes).some(function (n) { return n.nodeType === 3 && n.data.trim(); });
    });
  }
  function setLeaf(el, i, val) {
    var n = arr(leaves(el)[i].childNodes).filter(function (c) { return c.nodeType === 3 && c.data.trim(); })[0];
    n.data = val || " ";
  }
  /** Attribut nehmen; wenn eine CSS-Regel es überstimmt, stattdessen style. */
  function setProp(prop, val) {
    var el = svgSel.el, viaStyle = !!el.style.getPropertyValue(prop);
    if (!viaStyle) {
      var old = el.getAttribute(prop), probe = prop === "fill" || prop === "stroke" ? "rgb(1, 2, 3)" : "3.5px";
      el.setAttribute(prop, probe);
      viaStyle = getComputedStyle(el).getPropertyValue(prop) !== probe;
      if (old === null) el.removeAttribute(prop); else el.setAttribute(prop, old);
    }
    both(function (e) { if (viaStyle) e.style.setProperty(prop, val); else e.setAttribute(prop, val); });
  }
  function getProp(prop) { var e = svgSel.el; return e.style.getPropertyValue(prop) || e.getAttribute(prop) || ""; }
  function shift(e, dx, dy) {
    var t = e.localName, r = function (v) { return String(Math.round(v * 10) / 10); };
    function add(x, list, d) { list.forEach(function (a) { x.setAttribute(a, r((parseFloat(x.getAttribute(a)) || 0) + d)); }); }
    if (!e.getAttribute("transform") && MOVE_X[t]) { add(e, MOVE_X[t], dx); add(e, MOVE_Y[t], dy); return; }
    var spans = arr(e.children);
    if (t === "text" && !e.getAttribute("transform") && !/[\s,]/.test(norm(e.getAttribute("x"))) &&
        spans.every(function (c) { return c.localName === "tspan" && !/[\s,]/.test(norm(c.getAttribute("x"))); })) {
      add(e, ["x"], dx); add(e, ["y"], dy);
      spans.forEach(function (c) { if (c.hasAttribute("x")) add(c, ["x"], dx); if (c.hasAttribute("y")) add(c, ["y"], dy); });
      return;
    }
    var tr = e.getAttribute("transform") || "", m = /^\s*translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)\s*/.exec(tr);
    var x = dx + (m ? Number(m[1]) : 0), y = dy + (m ? Number(m[2] || 0) : 0), rest = m ? tr.slice(m[0].length) : tr;
    e.setAttribute("transform", ("translate(" + r(x) + " " + r(y) + ") " + rest).trim());
  }
  function toUser(el, dx, dy) {
    var m = el.parentElement.getScreenCTM();
    if (!m) return { x: dx, y: dy };
    m = m.inverse();
    return { x: m.a * dx + m.c * dy, y: m.b * dx + m.d * dy };
  }
  function insertSvg(make, after) {
    svgCommit(function () {
      var s = make(), l = s.cloneNode(true), anchor = after ? svgSel.el : null;
      if (anchor) { toSrc.get(anchor).after(s); anchor.after(l); }
      else { toSrc.get(svgSel.svg).appendChild(s); svgSel.svg.appendChild(l); }
      pair(l, s); svgSel.el = l;
    });
    renderSvgPop();
  }
  function addShape(tag) {
    return function () {
      var vb = svgSel.svg.viewBox.baseVal, cx = Math.round((vb && vb.width ? vb.x + vb.width / 2 : 100)), cy = Math.round((vb && vb.height ? vb.y + vb.height / 2 : 60));
      insertSvg(function () {
        var e = doc.createElementNS(SVG_NS, tag), at = tag === "text"
          ? { x: cx, y: cy, "text-anchor": "middle", "font-size": 14, fill: "var(--text)" }
          : tag === "rect" ? { x: cx - 60, y: cy - 25, width: 120, height: 50, rx: 8, fill: "var(--surface)", stroke: "var(--accent)", "stroke-width": 1.5 }
          : { x1: cx - 60, y1: cy, x2: cx + 60, y2: cy, stroke: "var(--accent)", "stroke-width": 2 };
        Object.keys(at).forEach(function (k) { e.setAttribute(k, at[k]); });
        if (tag === "text") e.textContent = "Neuer Text";
        return e;
      });
    };
  }
  function colorField(prop, label) {
    var cur = getProp(prop), sel = h("select"), box = h("label", { text: label });
    var known = TOKENS.some(function (t) { return t[0] === cur; });
    if (!known) sel.appendChild(h("option", { value: "", text: cur ? "aktuell: " + cur : "(geerbt)" }));
    TOKENS.forEach(function (t) { sel.appendChild(h("option", { value: t[0], text: t[1] })); });
    sel.appendChild(h("option", { value: "#", text: "Eigene Farbe …" }));
    sel.value = known ? cur : "";
    var color = h("input", { type: "color", hidden: true, value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : "#1b6b7a" });
    color.setAttribute("aria-label", label + ": eigene Farbe");
    sel.addEventListener("change", function () { color.hidden = sel.value !== "#"; if (sel.value && sel.value !== "#") setProp(prop, sel.value); });
    color.addEventListener("change", function () { setProp(prop, color.value); });
    box.appendChild(sel); box.appendChild(color);
    return box;
  }
  function numField(label, val, fn) {
    var i = h("input", { type: "number", step: "any", value: val });
    i.addEventListener("change", function () { if (i.value !== "" && isFinite(i.value)) fn(i.value); });
    return h("label", { text: label }, [i]);
  }
  function renderSvgPop() {
    closePop();
    var el = svgSel.el, isRoot = el === svgSel.svg, tag = el.localName;
    elPop.appendChild(h("h4", { text: "Diagramm bearbeiten" }));
    elPop.appendChild(h("div", { className: "mu", text: isRoot ? "Klicke ein Element in der Grafik an oder füge eines hinzu." :
      labelFor(el) + (tag === "g" ? " · nochmal klicken = Einzelteil" : "") + " · ziehen oder Pfeiltasten = verschieben" }));
    if (!isRoot) {
      if (usedByScript(el)) elPop.appendChild(h("div", { className: "mu", text: "Achtung: Ein Seiten-Script benutzt dieses Element und kann die Änderung überschreiben." }));
      leaves(el).slice(0, 8).forEach(function (leaf, i) {
        var inp = h("input", { type: "text", value: norm(leaf.firstChild && arr(leaf.childNodes).filter(function (n) { return n.nodeType === 3 && n.data.trim(); })[0].data) });
        inp.setAttribute("data-leaf", i);
        inp.addEventListener("change", function () { both(function (e) { setLeaf(e, i, inp.value); }); });
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); });
        elPop.appendChild(h("label", { className: "f", text: "Text" + (i ? " " + (i + 1) : "") }, [inp]));
      });
      var geo = h("div", { className: "g" });
      (GEO[tag] || []).forEach(function (a) {
        if (tag === "text" && !el.hasAttribute(a)) return;
        geo.appendChild(numField(a, el.getAttribute(a) || 0, function (v) { both(function (e) { e.setAttribute(a, v); }); }));
      });
      if (tag === "text") geo.appendChild(numField("Größe", parseFloat(getProp("font-size")) || parseFloat(getComputedStyle(el).fontSize), function (v) { setProp("font-size", v); }));
      else if (tag !== "g") geo.appendChild(numField("Linie", parseFloat(getProp("stroke-width")) || 1, function (v) { setProp("stroke-width", v); }));
      if (geo.children.length) elPop.appendChild(geo);
      if (tag !== "g") elPop.appendChild(h("div", { className: "g g2" }, [colorField("fill", "Füllung"), colorField("stroke", "Linie")]));
      var parentG = el.parentElement.localName === "g" ? el.parentElement : null;
      elPop.appendChild(h("div", { className: "row" }, [
        parentG ? btn("Ganze Gruppe", "", function () { selectSvg(parentG); }) : null,
        btn("Duplizieren", "", function () {
          insertSvg(function () { var c = toSrc.get(el).cloneNode(true); [c].concat(arr(c.querySelectorAll("[id]"))).forEach(function (x) { x.removeAttribute("id"); }); shift(c, 16, 16); return c; }, true);
        }),
        btn("Löschen", "d", removeSvg)]));
    }
    elPop.appendChild(h("div", { className: "row" }, [btn("+ Text", "", addShape("text")), btn("+ Kasten", "", addShape("rect")), btn("+ Linie", "", addShape("line")),
      h("span", { className: "sp" }), btn("Fertig", "p", function () { endSvg(); })]));
    // Neben die Grafik statt darüber; einmal verschoben, bleibt das Fenster dort
    if (popAt) { elPop.hidden = false; movePop(popAt.x, popAt.y); } else placePop(visibleRect(svgSel.svg) ? visibleRect(svgSel.svg).rect : svgSel.svg.getBoundingClientRect());
  }
  function removeSvg() {
    if (!svgSel || svgSel.el === svgSel.svg) return;
    svgCommit(function () { toSrc.get(svgSel.el).remove(); svgSel.el.remove(); });
    svgSel.el = svgSel.svg; renderSvgPop();
  }
  function endSvg() {
    if (!svgSel) return;
    var a = ui.activeElement; if (a && a.blur) a.blur();     // offene Eingabe übernehmen
    svgSel = null; svgDrag = null; popAt = null; closePop(); schedule();
  }

  /* ======================= Ereignisse ======================= */

  /** Laufende Aktion abschließen. Angefangener Kommentar bzw. Text wird dabei übernommen. */
  function finishActive(save) {
    if (textUnit) endText(save);
    if (svgSel) endSvg();
    if (draft) { if (save && draft.comment.trim()) saveDraft(); else cancelDraft(); }
  }
  function ours(e) { return e.composedPath().indexOf(host) >= 0; }
  function capturing() { return on && tool !== "use"; }
  function block(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  var down = null;
  global.addEventListener("pointerdown", function (e) {
    if (ours(e)) return;
    if (!on && !elPop.hidden) closePop();
    if (!capturing() || e.button !== 0) return;
    if (textUnit && textUnit.contains(e.target)) { e.stopImmediatePropagation(); return; }
    e.stopImmediatePropagation();
    down = { x: e.clientX, y: e.clientY, target: e.target, moved: false };
    if (tool === "svg" && isSvg(e.target) && e.target !== rootSvg(e.target)) {
      var t = pickSvg(e.target);
      if (selectSvg(t)) svgDrag = { el: t, orig: t.getAttribute("transform"), dx: 0, dy: 0 };
    }
  }, true);
  global.addEventListener("pointermove", function (e) {
    if (!capturing()) return;
    if (ours(e) && !down) { elHover.hidden = true; return; }
    if (down) {
      var dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.abs(dx) + Math.abs(dy) < 7) return;
      down.moved = true; elHover.hidden = true;
      if (tool === "mark") {
        elRub.hidden = false;
        placeBox(elRub, { left: Math.min(down.x, e.clientX), right: Math.max(down.x, e.clientX), top: Math.min(down.y, e.clientY), height: Math.abs(dy) }, 0);
      } else if (svgDrag) {
        var u = toUser(svgDrag.el, dx, dy); svgDrag.dx = u.x; svgDrag.dy = u.y;
        svgDrag.el.setAttribute("transform", "translate(" + u.x + " " + u.y + ") " + (svgDrag.orig || ""));
        schedule();
      }
      return;
    }
    var t = tool === "mark" ? niceTarget(e.target) : tool === "text" ? findTextUnit(e.target) : isSvg(e.target) ? rootSvg(e.target) : null;
    if (!t || t === textUnit || draft || (svgSel && svgSel.svg === t)) { elHover.hidden = true; return; }
    elHover.hidden = false; elHover.className = "hover" + (tool === "mark" ? "" : " t");
    elHover.firstChild.textContent = labelFor(t);
    placeBox(elHover, t.getBoundingClientRect(), 3);
  }, true);
  function release(e, cancelled) {
    if (!capturing() || !down) return;
    e.stopImmediatePropagation();
    var d = down, drag = svgDrag; down = null; svgDrag = null; elRub.hidden = true;
    if (drag) {
      if (drag.orig === null) drag.el.removeAttribute("transform"); else drag.el.setAttribute("transform", drag.orig);
      if (d.moved && !cancelled) { both(function (el) { shift(el, drag.dx, drag.dy); }); renderSvgPop(); }
      schedule();
      return;
    }
    if (cancelled) return;
    if (tool === "mark") {
      finishActive(true);
      if (d.moved) {
        var r = { left: Math.min(d.x, e.clientX), right: Math.max(d.x, e.clientX), top: Math.min(d.y, e.clientY), bottom: Math.max(d.y, e.clientY) };
        var p = r.right - r.left > 8 && r.bottom - r.top > 8 ? pickRect(r) : null;
        if (p) openDraft(p.els, p.region);
      } else { var n = niceTarget(d.target); if (n) { elHover.hidden = true; openDraft([n], null, d.target); } }
    } else if (tool === "text" && !d.moved) {
      endText(true);
      var u = findTextUnit(d.target);
      if (u) { elHover.hidden = true; startText(u, d.x, d.y); }
      else if (isSvg(d.target)) toast("Text in einer Grafik änderst du mit dem Werkzeug „Diagramm“.");
    } else if (tool === "svg" && !d.moved) {
      if (!isSvg(d.target)) endSvg(); else if (d.target === rootSvg(d.target)) selectSvg(d.target);
    }
  }
  global.addEventListener("pointerup", function (e) { release(e, false); }, true);
  global.addEventListener("pointercancel", function (e) { release(e, true); }, true);
  ["mousedown", "mouseup", "click", "dblclick", "auxclick", "touchstart", "touchend", "dragstart", "submit"].forEach(function (t) {
    global.addEventListener(t, function (e) {
      if (!capturing() || ours(e)) return;
      if (textUnit && textUnit.contains(e.target)) {
        e.stopImmediatePropagation();
        if (t === "click" || t === "dragstart") e.preventDefault();   // Links/Klappboxen nicht auslösen
        return;
      }
      if (t.indexOf("touch") === 0) e.stopImmediatePropagation(); else block(e);
    }, { capture: true, passive: false });
  });
  global.addEventListener("keydown", function (e) {
    if (!on) { if (e.key === "Escape" && !elPop.hidden) closePop(); return; }
    var typing = ours(e) && /^(input|textarea|select)$/.test((ui.activeElement || {}).localName || "");
    var mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (textUnit) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); endText(false); }
      else if (e.key === "Enter") { e.preventDefault(); if (mod) endText(true); else doc.execCommand("insertLineBreak"); }
      else if (mod && k === "s") { e.preventDefault(); endText(true); }
      return;
    }
    if (typing) return;
    if (mod && (k === "z" || k === "y")) {
      block(e);
      if (k === "y" || e.shiftKey) step(redoStack, undoStack, "after"); else step(undoStack, redoStack, "before");
      return;
    }
    if (e.key === "Escape") { block(e); finishActive(false); return; }
    if (svgSel && svgSel.el !== svgSel.svg) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) { block(e); var f = e.shiftKey ? 10 : 1; both(function (el) { shift(el, d[0] * f, d[1] * f); }); renderSvgPop(); }
      else if (e.key === "Delete" || e.key === "Backspace") { block(e); removeSvg(); }
    }
  }, true);
  ["keyup", "keypress", "input", "beforeinput"].forEach(function (t) {
    global.addEventListener(t, function (e) {
      if (!textUnit || ours(e)) return;
      e.stopImmediatePropagation();
      if (t === "keyup" && e.key === " " && textUnit.closest("summary")) e.preventDefault();
    }, true);
  });
  global.addEventListener("paste", function (e) {
    if (!textUnit || ours(e)) return;
    block(e);
    doc.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s*\n\s*/g, " "));
  }, true);
  global.addEventListener("drop", function (e) { if (textUnit) block(e); }, true);
  var lastRightSpace = -1;
  function reportLayout(force) {
    var box = doc.querySelector("main.container, .container, main");
    if (!box) return;
    var r = box.getBoundingClientRect();
    var rightSpace = Math.max(0, Math.floor(global.innerWidth - r.right));
    if (!force && rightSpace === lastRightSpace) return;
    lastRightSpace = rightSpace;
    post("layout", { rightSpace: rightSpace });
  }

  global.addEventListener("scroll", function () { elHover.hidden = true; elTip.hidden = true; schedule(); }, true);
  global.addEventListener("resize", function () { schedule(); reportLayout(false); });

  function setMode(nextOn, nextTool) {
    if (on && (!nextOn || nextTool !== tool)) finishActive(true);
    on = !!nextOn; tool = nextTool || "mark"; down = null;
    elHover.hidden = true; elRub.hidden = true; closePop();
    root.style.cursor = "";
    cursorStyle.textContent = !capturing() ? "" : "html,body,body *{cursor:" + (tool === "mark" ? "crosshair" : tool === "text" ? "text" : "default") + "!important}";
    schedule();
    if (on) reportLayout(true);
  }
  var cursorStyle = doc.createElement("style");

  global.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== global.parent || !m || m.channel !== "studyhub" || String(m.type).indexOf("editor:") !== 0) return;
    var t = m.type.slice(7);
    if (t === "init") {
      inited = true; marks = m.marks || []; undoStack = []; redoStack = [];
      applyEdits(m.edits || []); setMode(m.on, m.tool); status();
      return;
    }
    if (!inited) return;
    if (t === "mode") setMode(m.on, m.tool);
    else if (t === "serialize") { finishActive(true); post("serialized", { reqId: m.reqId, html: serialize() }); }
    else if (t === "flush") { finishActive(true); post("flushed", { reqId: m.reqId }); }
    else if (t === "focus") {
      var mk = markById(m.id), ed = edits.filter(function (x) { return x.id === m.id; })[0];
      var el = mk ? liveTargets(mk)[0] : ed && toLive.get(find(src, ed.selector));
      if (!el) return;
      for (var p = el.parentElement; p; p = p.parentElement) if (p.localName === "details") p.open = true;
      el.scrollIntoView({ block: "center" });
      requestAnimationFrame(function () { paint(); if (mk && m.open) openMark(m.id); });
    } else if (!on) return;                                   // ab hier nur im Editiermodus
    else if (t === "undo") step(undoStack, redoStack, "before");
    else if (t === "redo") step(redoStack, undoStack, "after");
    else if (t === "deleteMark") deleteMark(m.id);
    else if (t === "revert") revertEdit(m.id);
  });

  function boot() {
    // Scripts, die nach diesem Tag stehen, in den Quellstand nachtragen
    var sb = src.querySelector("body");
    if (agentScript && agentScript.parentNode === doc.body) {
      for (var n = agentScript.nextSibling; n; n = n.nextSibling) {
        if (n.nodeType === 1 && n.localName === "script") { var c = n.cloneNode(true); sb.append("\n  ", c); pair(n, c); }
      }
      sb.append("\n");
    }
    scriptText = arr(doc.querySelectorAll("body script")).map(function (s) { return s.textContent; }).join("\n");
    root.appendChild(host); doc.head.appendChild(cursorStyle);
    syncTheme();
    new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    new MutationObserver(schedule).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "class", "style", "hidden"] });
    if (global.ResizeObserver) new ResizeObserver(function () { schedule(); reportLayout(false); }).observe(doc.body);
    post("hello", { version: 1, title: doc.title });
    reportLayout(true);
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot); else boot();
})(window);
