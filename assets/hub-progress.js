/**
 * StudyHub Progress
 * -----------------
 * Segmentierte Fortschrittsleiste: ein Segment je Lernseite.
 *  - Füllstand  = weiteste gelesene Stelle (kommt als "scroll:progress" aus der Seite)
 *  - "Fertig"   = ausdrücklich vom Menschen gesetzt (Knopf oder Klick auf das Segment)
 *  - ausführlich, solange die Seite ganz oben steht, sonst kompakt
 * Außerdem Vermittler zwischen Leiste und Lernplan im Abfrage-Trainer.
 *
 * Welche Tabs zählen: alle, außer Werkzeuge ("pages/_...") und Tabs mit
 * "progress: false" in hub.config.js.
 */
(function (global) {
  "use strict";

  var EXPAND_AT = 4;      // px: so nah am Anfang gilt die Seite als "ganz oben"
  var COLLAPSE_AT = 24;   // px: ab hier fährt die Leiste zusammen
  var MIN_OVERFLOW = 40;  // px: Seiten mit weniger Scrollweg bleiben ausführlich
  var READ_END = 0.985;   // ab hier gilt die Seite als ganz gelesen

  function isTool(tab) {
    return /(^|\/)_[^/]*$/.test(String(tab.src || ""));
  }

  function isLesson(tab) {
    return tab.progress !== false && !isTool(tab);
  }

  function isTrainer(tab) {
    return /(^|\/)_?abfrage-trainer\.html$/i.test(String(tab.src || ""));
  }

  function shortLabel(title, index) {
    var head = String(title || "").split("·")[0].trim();
    return head && head.length <= 4 ? head : String(index + 1);
  }

  function pct(x) {
    // Erst bei wirklich vollem Balken 100 % anzeigen
    return x >= 1 ? 100 : Math.min(99, Math.round(x * 100));
  }

  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function shortDate(iso) {
    var p = iso.split("-");
    var wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][new Date(Date.UTC(+p[0], p[1] - 1, +p[2])).getUTCDay()];
    return wd + ", " + Number(p[2]) + "." + Number(p[1]) + ".";
  }

  function create(ctx) {
    var slot = document.getElementById("progressSlot");
    var el = {
      percent: document.getElementById("progressPercent"),
      count: document.getElementById("progressCount"),
      current: document.getElementById("progressCurrent"),
      goal: document.getElementById("progressGoal"),
      doneBtn: document.getElementById("progressDoneBtn"),
      segments: document.getElementById("progressSegments"),
      tip: document.getElementById("progressTip")
    };
    var data = ctx.load();
    var segs = Object.create(null);     // Tab-ID -> Segment-Elemente
    var segSignature = "";
    var publishedSignature = "";
    var scrollByTab = Object.create(null);
    var subscribers = Object.create(null);
    var pendingGoto = Object.create(null);
    var saveTimer = null;
    var tipFor = null;

    function isEnabled() {
      return typeof ctx.isEnabled === "function" ? Boolean(ctx.isEnabled()) : true;
    }

    function save(now) {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (now) {
        ctx.save(data);
      } else {
        saveTimer = setTimeout(function () { save(true); }, 300);
      }
    }

    function lessons() {
      return ctx.getTabs().filter(isLesson);
    }

    function findTab(id) {
      return ctx.getTabs().filter(function (t) { return t.id === id; })[0] || null;
    }

    function entry(id) {
      return data.lessons[id] || { read: 0, done: false };
    }

    function level(id) {
      var e = entry(id);
      return e.done ? 1 : e.read;
    }

    function patch(id, values) {
      data.lessons[id] = Object.assign({}, entry(id), values);
    }

    /* ---------- Anzeige ---------- */

    function buildSegments(list) {
      var signature = JSON.stringify(list.map(function (t) { return [t.id, t.title]; }));
      if (signature === segSignature) {
        return;
      }
      segSignature = signature;
      hideTip();
      el.segments.textContent = "";
      segs = Object.create(null);
      list.forEach(function (tab, i) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "progress-seg";
        btn.dataset.lessonId = tab.id;
        var track = document.createElement("span");
        track.className = "progress-track";
        var fill = document.createElement("span");
        fill.className = "progress-fill";
        track.appendChild(fill);
        var label = document.createElement("span");
        label.className = "progress-label";
        btn.appendChild(track);
        btn.appendChild(label);
        el.segments.appendChild(btn);
        segs[tab.id] = { btn: btn, fill: fill, label: label, text: shortLabel(tab.title, i) };
      });
    }

    function statusText(id) {
      var e = entry(id);
      if (e.done) {
        return "Fertig";
      }
      return e.read > 0 ? pct(e.read) + " % gelesen" : "Noch nicht begonnen";
    }

    function setText(node, text) {
      if (node.textContent !== text) {
        node.textContent = text;
      }
    }

    function render() {
      var list = lessons();
      var visible = isEnabled() && list.length > 0;
      slot.hidden = !visible;
      if (!visible) {
        hideTip();
        return;
      }
      buildSegments(list);

      var activeId = ctx.getActiveTabId();
      var sum = 0;
      var doneCount = 0;
      list.forEach(function (tab) {
        var s = segs[tab.id];
        var e = entry(tab.id);
        sum += level(tab.id);
        doneCount += e.done ? 1 : 0;
        s.fill.style.transform = "scaleX(" + level(tab.id).toFixed(4) + ")";
        s.btn.classList.toggle("is-done", Boolean(e.done));
        s.btn.classList.toggle("is-active", tab.id === activeId);
        s.btn.setAttribute("aria-pressed", e.done ? "true" : "false");
        s.btn.setAttribute("aria-label", tab.title + ": " + statusText(tab.id) + ". Als fertig markieren");
        setText(s.label, e.done ? "✓" + s.text : s.text);
      });
      setText(el.percent, pct(sum / list.length) + " %");
      setText(el.count, doneCount + " von " + list.length + " fertig");

      renderCurrent(list, activeId);
      renderGoal();
      if (tipFor) {
        fillTip(tipFor);
      }
    }

    function renderCurrent(list, activeId) {
      var tab = findTab(activeId);
      var next = null;
      el.current.textContent = "";
      if (tab && isLesson(tab)) {
        var done = Boolean(entry(tab.id).done);
        var strong = document.createElement("strong");
        var info = document.createElement("span");
        strong.textContent = tab.title;
        info.textContent = statusText(tab.id);
        el.current.appendChild(strong);
        el.current.appendChild(info);
        el.current.title = strong.textContent;
        el.doneBtn.hidden = false;
        el.doneBtn.dataset.action = "done";
        el.doneBtn.classList.toggle("is-done", done);
        el.doneBtn.setAttribute("aria-pressed", done ? "true" : "false");
        setText(el.doneBtn, done ? "✓ Fertig" : "Als fertig markieren");
        el.doneBtn.title = done ? "Klick hebt „Fertig“ wieder auf" : "";
      } else {
        next = list.filter(function (t) { return !entry(t.id).done; })[0];
        el.current.title = "";
        el.doneBtn.hidden = !next;
        el.doneBtn.dataset.action = "next";
        el.doneBtn.dataset.next = next ? next.id : "";
        el.doneBtn.classList.remove("is-done");
        el.doneBtn.removeAttribute("aria-pressed");
        setText(el.doneBtn, next ? "Weiter mit " + segs[next.id].text : "");
        el.doneBtn.title = next ? next.title : "";
      }
    }

    function goalText() {
      var plan = data.schedule;
      var today = todayIso();
      if (!plan) {
        return { text: "Lernplan anlegen" };
      }
      if (today === plan.exam) {
        return { text: "Heute ist Prüfung. Viel Erfolg!" };
      }
      if (today > plan.exam) {
        return { text: "Prüfungstermin vorbei · neuen Plan anlegen" };
      }
      var day = plan.days.filter(function (d) { return d.date === today; })[0];
      if (day && day.items.length) {
        var open = day.items.filter(function (it) {
          return !(it.done || (it.kind === "lernen" && entry(it.lesson).done));
        });
        if (!open.length) {
          return { text: "✓ Heutiges Lernziel geschafft", done: true };
        }
        return { text: "Heute: " + open.map(function (it) { return it.text; }).join(", ") };
      }
      var next = plan.days.filter(function (d) { return d.date > today && d.items.length; })[0];
      return { text: "Heute frei" + (next ? " · weiter am " + shortDate(next.date) : "") };
    }

    function renderGoal() {
      var trainer = ctx.getTabs().filter(isTrainer)[0];
      el.goal.hidden = !trainer;
      if (!trainer) {
        return;
      }
      var goal = goalText();
      setText(el.goal, goal.text);
      el.goal.title = goal.text + " (öffnet den Lernplan)";
      el.goal.classList.toggle("is-done", Boolean(goal.done));
    }

    /* ---------- Ausführlich / kompakt ---------- */

    function updateMode() {
      if (slot.hidden) {
        return;
      }
      var tab = findTab(ctx.getActiveTabId());
      var expanded = slot.classList.contains("is-expanded");
      var next;
      if (tab && isTool(tab)) {
        next = false; // Werkzeuge füllen das Fenster selbst, sie brauchen den Platz
      } else {
        var s = tab && scrollByTab[tab.id];
        if (!s) {
          next = true;
        } else {
          // Scrollweg, der bei kompakter Leiste übrig bliebe. Ist er winzig, würde das
          // Zusammenfahren die Seite sofort wieder nach oben klemmen (Flackern).
          var compactHeight = global.innerHeight - slot.getBoundingClientRect().bottom;
          var overflow = s.max - (compactHeight - s.vh);
          if (overflow <= MIN_OVERFLOW) {
            next = true;
          } else {
            next = expanded ? s.y <= COLLAPSE_AT : s.y <= EXPAND_AT;
          }
        }
      }
      if (next !== expanded) {
        slot.classList.toggle("is-expanded", next);
        hideTip();
      }
    }

    /* ---------- Tooltip ---------- */

    function fillTip(id) {
      var tab = findTab(id);
      if (!tab) {
        return;
      }
      el.tip.textContent = "";
      var strong = document.createElement("strong");
      strong.textContent = tab.title;
      el.tip.appendChild(strong);
      el.tip.appendChild(document.createTextNode(
        statusText(id) + " · Klick: " + (entry(id).done ? "„Fertig“ aufheben" : "als fertig markieren")
      ));
    }

    function showTip(btn) {
      tipFor = btn.dataset.lessonId;
      fillTip(tipFor);
      el.tip.hidden = false;
      var r = btn.getBoundingClientRect();
      var t = el.tip.getBoundingClientRect();
      var x = Math.max(8, Math.min(r.left + r.width / 2 - t.width / 2, global.innerWidth - t.width - 8));
      el.tip.style.left = x + "px";
      el.tip.style.top = (r.bottom + 4) + "px";
    }

    function hideTip() {
      tipFor = null;
      el.tip.hidden = true;
    }

    /* ---------- Aktionen ---------- */

    function setDone(id, done) {
      patch(id, { done: Boolean(done), doneAt: done ? new Date().toISOString() : null });
      save(true);
      render();
      publish();
    }

    function toggleDone(id) {
      var tab = findTab(id);
      if (!tab) {
        return;
      }
      var done = !entry(id).done;
      setDone(id, done);
      ctx.showToast("„" + tab.title + "“ " + (done ? "ist fertig." : "ist wieder offen."));
    }

    function openTrainerPlan() {
      var trainer = ctx.getTabs().filter(isTrainer)[0];
      if (!trainer) {
        return;
      }
      pendingGoto[trainer.id] = "sec-plan";
      ctx.activateTab(trainer.id);
      flushGoto(trainer.id);
    }

    function flushGoto(tabId) {
      if (pendingGoto[tabId] && subscribers[tabId]) {
        ctx.postToTab(tabId, { type: "page:goto", section: pendingGoto[tabId] });
        delete pendingGoto[tabId];
      }
    }

    function publishTo(tabId) {
      ctx.postToTab(tabId, {
        type: "progress:state",
        lessons: lessons().map(function (t) {
          return { id: t.id, title: t.title, src: t.src || "", read: entry(t.id).read, done: Boolean(entry(t.id).done) };
        })
      });
    }

    function publish() {
      publishedSignature = JSON.stringify(lessons().map(function (t) { return [t.id, t.title, t.src || ""]; }));
      Object.keys(subscribers).forEach(publishTo);
    }

    function cleanSchedule(raw, tabId) {
      if (!raw || typeof raw !== "object" || !Array.isArray(raw.days) || typeof raw.exam !== "string") {
        return null;
      }
      return {
        tabId: tabId,
        exam: raw.exam,
        days: raw.days.map(function (d) {
          return {
            date: String(d.date),
            items: (Array.isArray(d.items) ? d.items : []).map(function (it) {
              return { lesson: it.lesson || null, kind: String(it.kind), text: String(it.text), done: Boolean(it.done) };
            })
          };
        })
      };
    }

    function handleScroll(tabId, msg) {
      var y = Number(msg.y);
      var max = Number(msg.max);
      var vh = Number(msg.vh);
      if (tabId !== ctx.getActiveTabId() || !isFinite(y) || !isFinite(max) || !(vh > 0)) {
        return;
      }
      scrollByTab[tabId] = { y: y, max: max, vh: vh };
      var tab = findTab(tabId);
      if (tab && isLesson(tab)) {
        // Kurze Seiten ohne Scrollweg gelten als gelesen, sobald sie fertig geladen sind
        var read = max > 2 ? y / max : (msg.loaded ? 1 : 0);
        read = read >= READ_END ? 1 : Math.max(0, read);
        if (read > entry(tabId).read) {
          patch(tabId, { read: Number(read.toFixed(4)) });
          save(false);
          render();
        }
      }
      updateMode();
    }

    /** true = Nachricht gehörte zur Fortschrittsleiste */
    function onMessage(tabId, msg) {
      switch (msg.type) {
        case "scroll:progress":
          handleScroll(tabId, msg);
          return true;
        case "progress:subscribe":
          subscribers[tabId] = true;
          publishTo(tabId);
          flushGoto(tabId);
          return true;
        case "progress:set":
          if (lessons().some(function (t) { return t.id === msg.lessonId; })) {
            setDone(msg.lessonId, msg.done);
          }
          return true;
        case "schedule:publish":
          data.schedule = cleanSchedule(msg.schedule, tabId);
          save(true);
          render();
          return true;
        case "tab:open":
          if (findTab(msg.tabId)) {
            ctx.activateTab(msg.tabId);
          }
          return true;
        default:
          return false;
      }
    }

    /** Nach jeder Änderung an Tabs, Einstellungen oder aktivem Tab */
    function refresh() {
      render();
      updateMode();
      var nextSig = JSON.stringify(lessons().map(function (t) { return [t.id, t.title, t.src || ""]; }));
      if (nextSig !== publishedSignature && Object.keys(subscribers).length > 0) {
        publish();
      }
    }

    function onActivate(tabId) {
      refresh();
      ctx.postToTab(tabId, { type: "scroll:request" });
    }

    el.segments.addEventListener("click", function (e) {
      var btn = e.target.closest(".progress-seg");
      if (btn) {
        toggleDone(btn.dataset.lessonId);
      }
    });
    el.segments.addEventListener("pointerover", function (e) {
      var btn = e.target.closest(".progress-seg");
      if (btn && tipFor !== btn.dataset.lessonId) {
        showTip(btn);
      }
    });
    el.segments.addEventListener("pointerleave", hideTip);
    el.segments.addEventListener("focusin", function (e) {
      if (e.target.matches(":focus-visible")) {
        showTip(e.target);
      }
    });
    el.segments.addEventListener("focusout", hideTip);
    el.doneBtn.addEventListener("click", function () {
      if (el.doneBtn.dataset.action === "next") {
        ctx.activateTab(el.doneBtn.dataset.next);
      } else {
        toggleDone(ctx.getActiveTabId());
      }
    });
    el.goal.addEventListener("click", openTrainerPlan);
    global.addEventListener("resize", function () { hideTip(); updateMode(); });
    global.addEventListener("focus", renderGoal); // Datum kann inzwischen gewechselt haben
    global.addEventListener("pagehide", function () {
      if (saveTimer) {
        save(true);
      }
    });

    return {
      refresh: refresh,
      onActivate: onActivate,
      onMessage: onMessage,
      onUnmount: function (tabId) {
        delete subscribers[tabId];
        delete scrollByTab[tabId];
      },
      resetTab: function (tabId) {
        delete data.lessons[tabId];
        delete scrollByTab[tabId];
        if (data.schedule && data.schedule.tabId === tabId) {
          data.schedule = null;
        }
        save(true);
        refresh();
        publish();
      },
      resetAll: function () {
        data = { version: 1, lessons: {}, schedule: null };
        save(true);
        refresh();
        publish();
      },
      reload: function () {
        clearTimeout(saveTimer);
        saveTimer = null;
        data = ctx.load();
        refresh();
      }
    };
  }

  global.StudyHubProgress = { create: create };
})(window);
