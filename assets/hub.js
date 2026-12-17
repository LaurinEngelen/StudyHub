/**
 * StudyHub Core Controller
 * ------------------------
 * Steuert Header, Hub-Titel, modulare Tabs (Tastatur,
 * Drag & Drop-Sortierung, Inline-Umbenennung, Kontextmenü), Theme-Sync,
 * postMessage-Bridge und Datei-Import / pages/-Scan.
 */
(function (global) {
  "use strict";

  var Storage = global.StudyHubStorage || global.LernhubStorage;
  var Modules = global.StudyHubModules || global.LernhubModules;
  var Config = global.STUDYHUB_CONFIG || global.LERNHUB_CONFIG || {};

  var hubKey = Storage.computeHubKey(Config);
  var meta = Storage.loadMeta(hubKey, Config);
  var resolvedTabs = [];
  var activeTabId = null;
  var mountedTabs = Object.create(null); // tabId -> { panel, controller, tab }
  var contextTargetTabId = null;
  var draggedTabId = null;
  var scannedFolderCandidates = [];
  var globalDragDepth = 0;

  var dom = {};

  function cacheDom() {
    dom.hubTitleDisplay = document.getElementById("hubTitleDisplay");
    dom.tabsList = document.getElementById("tabsList");
    dom.addTabBtn = document.getElementById("addTabBtn");
    dom.settingsBtn = document.getElementById("settingsBtn");
    dom.themeToggleBtn = document.getElementById("themeToggleBtn");
    dom.themeIconSun = document.getElementById("themeIconSun");
    dom.themeIconMoon = document.getElementById("themeIconMoon");
    dom.stage = document.getElementById("stage");
    dom.emptyState = document.getElementById("emptyState");
    dom.emptyAddTabBtn = document.getElementById("emptyAddTabBtn");
    dom.emptyRestoreBtn = document.getElementById("emptyRestoreBtn");
    dom.dropOverlay = document.getElementById("dropOverlay");
    dom.tabContextMenu = document.getElementById("tabContextMenu");
    dom.addTabDialog = document.getElementById("addTabDialog");
    dom.closeAddTabDialogBtn = document.getElementById("closeAddTabDialogBtn");
    dom.importDropzone = document.getElementById("importDropzone");
    dom.importFilesInput = document.getElementById("importFilesInput");
    dom.linkPageFilesBtn = document.getElementById("linkPageFilesBtn");
    dom.linkPageFilesInput = document.getElementById("linkPageFilesInput");
    dom.scanPagesBtn = document.getElementById("scanPagesBtn");
    dom.scanFolderInput = document.getElementById("scanFolderInput");
    dom.scanResultsBox = document.getElementById("scanResultsBox");
    dom.scanSummary = document.getElementById("scanSummary");
    dom.scanResultsList = document.getElementById("scanResultsList");
    dom.addScannedBtn = document.getElementById("addScannedBtn");
    dom.settingsDialog = document.getElementById("settingsDialog");
    dom.closeSettingsDialogBtn = document.getElementById("closeSettingsDialogBtn");
    dom.settingsHubTitleForm = document.getElementById("settingsHubTitleForm");
    dom.settingsHubTitleInput = document.getElementById("settingsHubTitleInput");
    dom.hiddenTabsSection = document.getElementById("hiddenTabsSection");
    dom.hiddenTabsList = document.getElementById("hiddenTabsList");
    dom.downloadConfigBtn = document.getElementById("downloadConfigBtn");
    dom.exportBackupBtn = document.getElementById("exportBackupBtn");
    dom.importBackupBtn = document.getElementById("importBackupBtn");
    dom.importBackupInput = document.getElementById("importBackupInput");
    dom.resetAllStatesBtn = document.getElementById("resetAllStatesBtn");
    dom.toastRegion = document.getElementById("toastRegion");
  }

  function persistMeta() {
    Storage.saveMeta(hubKey, meta);
  }

  function showToast(message, isError) {
    var toast = document.createElement("div");
    toast.className = "toast" + (isError ? " is-error" : "");
    toast.textContent = message;
    dom.toastRegion.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 3200);
  }

  /* ========================================================================
     Theme Management
     ======================================================================== */

  function getInitialTheme() {
    if (meta.theme === "light" || meta.theme === "dark") {
      return meta.theme;
    }
    if (Config.defaultTheme === "light" || Config.defaultTheme === "dark") {
      return Config.defaultTheme;
    }
    if (global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function getCurrentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function applyTheme(theme, save) {
    var normalized = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", normalized);

    var isDark = normalized === "dark";
    dom.themeToggleBtn.setAttribute("aria-pressed", isDark ? "true" : "false");
    dom.themeToggleBtn.setAttribute("aria-label", isDark ? "Light Mode aktivieren" : "Dark Mode aktivieren");
    dom.themeToggleBtn.title = isDark ? "In den Hell-Modus wechseln" : "In den Dunkel-Modus wechseln";
    dom.themeIconSun.hidden = !isDark;
    dom.themeIconMoon.hidden = isDark;

    if (save) {
      meta.theme = normalized;
      persistMeta();
    }

    Object.keys(mountedTabs).forEach(function (tabId) {
      var entry = mountedTabs[tabId];
      if (entry && entry.controller && typeof entry.controller.setTheme === "function") {
        entry.controller.setTheme(normalized, entry.channel);
      }
    });
  }

  /* ========================================================================
     Editable Hub Title
     ======================================================================== */

  function renderHubTitle() {
    var title = (meta.hubTitle || "Mein StudyHub").trim() || "Mein StudyHub";
    dom.hubTitleDisplay.textContent = title;
    dom.settingsHubTitleInput.value = title;
    document.title = title;
  }

  function setHubTitle(newTitle) {
    var cleaned = String(newTitle || "").trim();
    if (!cleaned) {
      return false;
    }
    meta.hubTitle = cleaned;
    persistMeta();
    renderHubTitle();
    return true;
  }

  /* ========================================================================
     Tab Resolution, Mounting & Switching
     ======================================================================== */

  function syncResolvedTabs() {
    resolvedTabs = Storage.resolveTabs(Config, meta);
  }

  function findTabById(tabId) {
    for (var i = 0; i < resolvedTabs.length; i++) {
      if (resolvedTabs[i].id === tabId) {
        return resolvedTabs[i];
      }
    }
    return null;
  }

  function findTabIndex(tabId) {
    for (var i = 0; i < resolvedTabs.length; i++) {
      if (resolvedTabs[i].id === tabId) {
        return i;
      }
    }
    return -1;
  }

  function sendInitToFrame(tabId, iframe, preferredChannel) {
    if (!iframe || !iframe.contentWindow) {
      return;
    }
    var syncState = Storage.loadPageStateSync(hubKey, tabId);
    var postInit = function (stateObj) {
      try {
        if (!iframe.contentWindow) {
          return;
        }
        var channels = preferredChannel ? [preferredChannel] : ["studyhub", "lernhub"];
        channels.forEach(function (ch) {
          iframe.contentWindow.postMessage({
            channel: ch,
            type: "init",
            tabId: tabId,
            hubTitle: meta.hubTitle,
            theme: getCurrentTheme(),
            state: stateObj || {}
          }, "*");
        });
      } catch (_err) {
        // ignore cross-origin issues if any
      }
    };

    if (syncState !== null) {
      postInit(syncState);
    } else {
      Storage.loadPageState(hubKey, tabId).then(postInit);
    }
  }

  function mountTab(tab) {
    if (mountedTabs[tab.id]) {
      return mountedTabs[tab.id];
    }

    var mod = Modules.get(tab.type || "html-file");
    if (!mod) {
      showToast("Unbekannter Tab-Typ: " + tab.type, true);
      return null;
    }

    var panel = document.createElement("section");
    panel.className = "tab-panel";
    panel.id = "panel-" + tab.id;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", "tab-btn-" + tab.id);

    dom.stage.appendChild(panel);

    var controller = mod.mount({
      tab: tab,
      hubKey: hubKey,
      container: panel,
      theme: getCurrentTheme(),
      onFrameLoad: function (iframe) {
        sendInitToFrame(tab.id, iframe);
      }
    });

    mountedTabs[tab.id] = {
      tab: tab,
      panel: panel,
      controller: controller
    };

    return mountedTabs[tab.id];
  }

  function unmountTab(tabId) {
    var entry = mountedTabs[tabId];
    if (!entry) {
      return;
    }
    if (entry.controller && typeof entry.controller.destroy === "function") {
      entry.controller.destroy();
    }
    if (entry.panel && entry.panel.parentNode) {
      entry.panel.parentNode.removeChild(entry.panel);
    }
    delete mountedTabs[tabId];
  }

  function activateTab(tabId, focusTabButton) {
    var tab = findTabById(tabId);
    if (!tab && resolvedTabs.length > 0) {
      tab = resolvedTabs[0];
    }

    if (!tab) {
      activeTabId = null;
      meta.activeTabId = null;
      persistMeta();
      updateEmptyState();
      renderTabs();
      return;
    }

    activeTabId = tab.id;
    meta.activeTabId = tab.id;
    persistMeta();

    mountTab(tab);

    Object.keys(mountedTabs).forEach(function (id) {
      var entry = mountedTabs[id];
      var isCurrent = id === tab.id;
      entry.panel.classList.toggle("is-active", isCurrent);
      entry.panel.hidden = !isCurrent;
    });

    updateEmptyState();
    renderTabs();

    if (focusTabButton) {
      var btn = document.getElementById("tab-btn-" + tab.id);
      if (btn) {
        btn.focus();
      }
    }
  }

  function updateEmptyState() {
    var isEmpty = resolvedTabs.length === 0;
    dom.emptyState.hidden = !isEmpty;
    if (isEmpty) {
      var hiddenConfigTabs = Storage.getHiddenConfigTabs(Config, meta);
      dom.emptyRestoreBtn.hidden = hiddenConfigTabs.length === 0;
    }
  }

  /* ========================================================================
     Tab Strip Rendering, Inline Rename & Drag Reorder
     ======================================================================== */

  function clearDragClasses() {
    var items = dom.tabsList.querySelectorAll(".tab-item");
    for (var i = 0; i < items.length; i++) {
      items[i].classList.remove("is-dragging", "drop-before", "drop-after");
    }
  }

  function reorderTabs(sourceId, targetId, insertAfter) {
    if (!sourceId || !targetId || sourceId === targetId) {
      return;
    }
    var ids = resolvedTabs.map(function (t) { return t.id; });
    var fromIdx = ids.indexOf(sourceId);
    var toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      return;
    }
    ids.splice(fromIdx, 1);
    var nextIdx = ids.indexOf(targetId);
    if (insertAfter) {
      nextIdx += 1;
    }
    ids.splice(nextIdx, 0, sourceId);
    meta.tabOrder = ids;
    persistMeta();
    syncResolvedTabs();
    renderTabs();
  }

  function startInlineTabRename(tabId) {
    var tab = findTabById(tabId);
    if (!tab) {
      return;
    }
    var item = dom.tabsList.querySelector('[data-tab-id="' + tabId + '"]');
    if (!item) {
      return;
    }
    var btn = item.querySelector(".tab-btn");
    var label = item.querySelector(".tab-label");
    if (!btn || !label) {
      return;
    }

    var input = document.createElement("input");
    input.type = "text";
    input.className = "tab-rename-input";
    input.value = tab.title;
    input.maxLength = 60;
    input.setAttribute("aria-label", "Tab umbenennen");

    btn.hidden = true;
    item.insertBefore(input, btn);
    input.focus();
    input.select();

    var finished = false;
    function finish(commit) {
      if (finished) {
        return;
      }
      finished = true;
      var newTitle = input.value.trim();
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
      btn.hidden = false;

      if (commit && newTitle) {
        meta.tabOverrides[tabId] = Object.assign({}, meta.tabOverrides[tabId], {
          title: newTitle,
          userRenamed: true
        });
        persistMeta();
        syncResolvedTabs();
        renderTabs();
      } else {
        btn.focus();
      }
    }

    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", function () {
      finish(true);
    });
  }

  function renderTabs() {
    dom.tabsList.textContent = "";

    resolvedTabs.forEach(function (tab, index) {
      var isActive = tab.id === activeTabId;

      var item = document.createElement("div");
      item.className = "tab-item" + (isActive ? " is-active" : "");
      item.dataset.tabId = tab.id;
      item.draggable = true;

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn";
      btn.id = "tab-btn-" + tab.id;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
      btn.setAttribute("aria-controls", "panel-" + tab.id);
      btn.tabIndex = isActive ? 0 : -1;
      btn.title = tab.title + " (Doppelklick zum Umbenennen)";

      var labelSpan = document.createElement("span");
      labelSpan.className = "tab-label";
      labelSpan.textContent = tab.title;
      btn.appendChild(labelSpan);

      btn.addEventListener("click", function () {
        activateTab(tab.id, false);
      });

      btn.addEventListener("dblclick", function (e) {
        e.preventDefault();
        startInlineTabRename(tab.id);
      });

      btn.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          var nextTab = resolvedTabs[(index + 1) % resolvedTabs.length];
          if (nextTab) {
            activateTab(nextTab.id, true);
          }
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          var prevTab = resolvedTabs[(index - 1 + resolvedTabs.length) % resolvedTabs.length];
          if (prevTab) {
            activateTab(prevTab.id, true);
          }
        } else if (e.key === "Home") {
          e.preventDefault();
          if (resolvedTabs[0]) {
            activateTab(resolvedTabs[0].id, true);
          }
        } else if (e.key === "End") {
          e.preventDefault();
          if (resolvedTabs.length > 0) {
            activateTab(resolvedTabs[resolvedTabs.length - 1].id, true);
          }
        } else if (e.key === "F2") {
          e.preventDefault();
          startInlineTabRename(tab.id);
        }
      });

      var menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.className = "tab-menu-btn";
      menuBtn.setAttribute("aria-label", "Tab-Aktionen für " + tab.title);
      menuBtn.title = "Tab-Optionen";
      menuBtn.textContent = "⋯";
      menuBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        var rect = menuBtn.getBoundingClientRect();
        openTabContextMenu(tab.id, rect.left, rect.bottom + 4);
      });

      item.addEventListener("contextmenu", function (e) {
        e.preventDefault();
        openTabContextMenu(tab.id, e.clientX, e.clientY);
      });

      // Drag & Drop Tab-Reihenfolge
      item.addEventListener("dragstart", function (e) {
        draggedTabId = tab.id;
        item.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/x-studyhub-tab", tab.id);
        }
      });

      item.addEventListener("dragover", function (e) {
        if (!draggedTabId || draggedTabId === tab.id) {
          return;
        }
        e.preventDefault();
        var rect = item.getBoundingClientRect();
        var after = (e.clientX - rect.left) > rect.width / 2;
        item.classList.toggle("drop-before", !after);
        item.classList.toggle("drop-after", after);
      });

      item.addEventListener("dragleave", function () {
        item.classList.remove("drop-before", "drop-after");
      });

      item.addEventListener("drop", function (e) {
        if (!draggedTabId || draggedTabId === tab.id) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        var rect = item.getBoundingClientRect();
        var after = (e.clientX - rect.left) > rect.width / 2;
        reorderTabs(draggedTabId, tab.id, after);
        clearDragClasses();
        draggedTabId = null;
      });

      item.addEventListener("dragend", function () {
        draggedTabId = null;
        clearDragClasses();
      });

      item.appendChild(btn);
      item.appendChild(menuBtn);
      dom.tabsList.appendChild(item);

      if (isActive) {
        item.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  }

  /* ========================================================================
     Tab Context Menu
     ======================================================================== */

  function openTabContextMenu(tabId, clientX, clientY) {
    var idx = findTabIndex(tabId);
    if (idx === -1) {
      return;
    }
    contextTargetTabId = tabId;

    var leftBtn = dom.tabContextMenu.querySelector('[data-action="move-left"]');
    var rightBtn = dom.tabContextMenu.querySelector('[data-action="move-right"]');
    leftBtn.disabled = idx <= 0;
    rightBtn.disabled = idx >= resolvedTabs.length - 1;

    dom.tabContextMenu.hidden = false;

    var menuRect = dom.tabContextMenu.getBoundingClientRect();
    var x = Math.min(clientX, window.innerWidth - menuRect.width - 8);
    var y = Math.min(clientY, window.innerHeight - menuRect.height - 8);
    dom.tabContextMenu.style.left = Math.max(8, x) + "px";
    dom.tabContextMenu.style.top = Math.max(8, y) + "px";
  }

  function closeTabContextMenu() {
    dom.tabContextMenu.hidden = true;
    contextTargetTabId = null;
  }

  function moveTabByOffset(tabId, offset) {
    var idx = findTabIndex(tabId);
    var nextIdx = idx + offset;
    if (idx === -1 || nextIdx < 0 || nextIdx >= resolvedTabs.length) {
      return;
    }
    var ids = resolvedTabs.map(function (t) { return t.id; });
    var moved = ids.splice(idx, 1)[0];
    ids.splice(nextIdx, 0, moved);
    meta.tabOrder = ids;
    persistMeta();
    syncResolvedTabs();
    renderTabs();
  }

  function removeTab(tabId) {
    var tab = findTabById(tabId);
    if (!tab) {
      return;
    }
    var idx = findTabIndex(tabId);
    unmountTab(tabId);

    if (tab.isConfigTab) {
      meta.tabOverrides[tabId] = Object.assign({}, meta.tabOverrides[tabId], { hidden: true });
    } else {
      meta.customTabs = meta.customTabs.filter(function (t) { return t.id !== tabId; });
      delete meta.tabOverrides[tabId];
      if (tab.type === "html-embedded") {
        Storage.deleteEmbeddedHtml(hubKey, tabId);
      }
      Storage.deletePageState(hubKey, tabId);
    }

    meta.tabOrder = meta.tabOrder.filter(function (id) { return id !== tabId; });
    persistMeta();
    syncResolvedTabs();

    if (activeTabId === tabId) {
      var fallback = resolvedTabs[idx] || resolvedTabs[idx - 1] || null;
      activateTab(fallback ? fallback.id : null, false);
    } else {
      updateEmptyState();
      renderTabs();
    }
    showToast("Tab „" + tab.title + "“ entfernt.");
  }

  function handleContextMenuAction(action) {
    var tabId = contextTargetTabId;
    closeTabContextMenu();
    if (!tabId) {
      return;
    }

    if (action === "rename") {
      startInlineTabRename(tabId);
    } else if (action === "reload") {
      var mounted = mountedTabs[tabId];
      if (mounted && mounted.controller && typeof mounted.controller.reload === "function") {
        mounted.controller.reload();
        showToast("Seite wird neu geladen.");
      }
    } else if (action === "move-left") {
      moveTabByOffset(tabId, -1);
    } else if (action === "move-right") {
      moveTabByOffset(tabId, 1);
    } else if (action === "reset-state") {
      Storage.deletePageState(hubKey, tabId).then(function () {
        var mounted = mountedTabs[tabId];
        if (mounted && mounted.controller && typeof mounted.controller.reload === "function") {
          mounted.controller.reload();
        }
        showToast("Seiten-Zustand zurückgesetzt.");
      });
    } else if (action === "remove") {
      removeTab(tabId);
    }
  }

  /* ========================================================================
     Modular Tab Addition (Import HTML, Scan pages/, Link Relative Path)
     ======================================================================== */

  function extractTitleFromHtml(htmlText, fallbackName) {
    var match = String(htmlText || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (match && match[1]) {
      var temp = document.createElement("div");
      temp.innerHTML = match[1];
      var parsed = (temp.textContent || "").replace(/\s+/g, " ").trim();
      if (parsed) {
        return parsed.slice(0, 60);
      }
    }
    return String(fallbackName || "Neue Seite")
      .replace(/\.html?$/i, "")
      .replace(/[-_]+/g, " ")
      .trim() || "Neue Seite";
  }

  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      if (typeof file.text === "function") {
        file.text().then(resolve, reject);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(reader.error || new Error("Lesefehler")); };
      reader.readAsText(file);
    });
  }

  function importHtmlFiles(fileList) {
    var files = Array.prototype.filter.call(fileList || [], function (f) {
      return /\.html?$/i.test(f.name || "");
    });

    if (files.length === 0) {
      showToast("Bitte nur .html- oder .htm-Dateien auswählen.", true);
      return Promise.resolve();
    }

    var lastAddedId = null;
    var ops = files.map(function (file) {
      return readFileAsText(file).then(function (html) {
        var title = extractTitleFromHtml(html, file.name);
        var id = Storage.uniqueTabId(file.name, resolvedTabs.concat(meta.customTabs));
        var newTab = {
          id: id,
          title: title,
          type: "html-embedded",
          fileName: file.name
        };
        meta.customTabs.push(newTab);
        if (meta.tabOrder.length > 0 && meta.tabOrder.indexOf(id) === -1) {
          meta.tabOrder.push(id);
        }
        lastAddedId = id;
        return Storage.saveEmbeddedHtml(hubKey, id, html, file.name);
      });
    });

    return Promise.all(ops).then(function () {
      persistMeta();
      syncResolvedTabs();
      if (lastAddedId) {
        activateTab(lastAddedId, false);
      }
      if (dom.addTabDialog.open) {
        dom.addTabDialog.close();
      }
      showToast(files.length === 1 ? "HTML-Seite importiert." : files.length + " HTML-Seiten importiert.");
    });
  }

  function getExistingRelativePathsSet() {
    var set = Object.create(null);
    resolvedTabs.forEach(function (t) {
      if (t.src) {
        set[t.src.replace(/\\/g, "/").toLowerCase()] = true;
      }
    });
    return set;
  }

  function handleFolderScan(fileList, isExplicitFiles) {
    var files = Array.prototype.slice.call(fileList || []);
    var htmlFiles = files.filter(function (f) {
      var name = f.name || "";
      if (!/\.html?$/i.test(name)) {
        return false;
      }
      if (isExplicitFiles) {
        return true;
      }
      var rel = (f.webkitRelativePath || name).replace(/\\/g, "/");
      // Ignoriere Vorlagen oder versteckte Dateien mit "_" am Anfang beim Ordner-Scan
      if (/^_/.test(name)) {
        return false;
      }
      // Ignoriere index.html falls versehentlich der Hauptordner gewählt wurde
      if (/^[^/]+\/index\.html$/i.test(rel) || /^index\.html$/i.test(rel)) {
        return false;
      }
      return true;
    });

    if (htmlFiles.length === 0) {
      dom.scanResultsBox.hidden = false;
      dom.scanSummary.textContent = isExplicitFiles
        ? "Bitte nur .html- oder .htm-Dateien auswählen."
        : "Keine passenden HTML-Dateien im ausgewählten Ordner gefunden.";
      dom.scanResultsList.textContent = "";
      dom.addScannedBtn.disabled = true;
      return;
    }

    var existingPaths = getExistingRelativePathsSet();

    Promise.all(htmlFiles.map(function (file) {
      return readFileAsText(file).then(function (html) {
        var rel = (file.webkitRelativePath || "").replace(/\\/g, "/");
        var relativeSrc = "pages/" + file.name;
        var pagesIdx = rel.toLowerCase().indexOf("/pages/");
        if (pagesIdx !== -1) {
          relativeSrc = rel.slice(pagesIdx + 1);
        } else if (rel.toLowerCase().indexOf("pages/") === 0) {
          relativeSrc = rel;
        }
        return {
          src: relativeSrc,
          title: extractTitleFromHtml(html, file.name),
          alreadyAdded: Boolean(existingPaths[relativeSrc.toLowerCase()])
        };
      });
    })).then(function (items) {
      items.sort(function (a, b) {
        return a.title.localeCompare(b.title, "de");
      });
      scannedFolderCandidates = items;
      renderScanResults();
    });
  }

  function renderScanResults() {
    dom.scanResultsBox.hidden = false;
    dom.scanResultsList.textContent = "";

    var newCount = scannedFolderCandidates.filter(function (c) { return !c.alreadyAdded; }).length;
    dom.scanSummary.textContent = scannedFolderCandidates.length + " Datei(en) gefunden, davon " + newCount + " neu:";

    scannedFolderCandidates.forEach(function (item, idx) {
      var row = document.createElement("div");
      row.className = "scan-item";

      var label = document.createElement("label");
      label.className = "scan-item-label";

      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.scanIndex = String(idx);
      cb.checked = !item.alreadyAdded;
      cb.disabled = item.alreadyAdded;

      var metaBox = document.createElement("span");
      metaBox.className = "scan-item-meta";

      var titleEl = document.createElement("span");
      titleEl.className = "scan-item-title";
      titleEl.textContent = item.title;

      var pathEl = document.createElement("span");
      pathEl.className = "scan-item-path";
      pathEl.textContent = item.src;

      metaBox.appendChild(titleEl);
      metaBox.appendChild(pathEl);
      label.appendChild(cb);
      label.appendChild(metaBox);
      row.appendChild(label);

      if (item.alreadyAdded) {
        var badge = document.createElement("span");
        badge.className = "badge-muted";
        badge.textContent = "Bereits im Hub";
        row.appendChild(badge);
      }

      dom.scanResultsList.appendChild(row);
    });

    dom.addScannedBtn.disabled = newCount === 0;
  }

  function addSelectedScannedTabs() {
    var checkboxes = dom.scanResultsList.querySelectorAll('input[type="checkbox"]:checked');
    if (checkboxes.length === 0) {
      showToast("Keine neuen Seiten ausgewählt.", true);
      return;
    }

    var lastAddedId = null;
    for (var i = 0; i < checkboxes.length; i++) {
      var idx = Number(checkboxes[i].dataset.scanIndex);
      var item = scannedFolderCandidates[idx];
      if (!item || item.alreadyAdded) {
        continue;
      }
      var id = Storage.uniqueTabId(item.title || item.src, resolvedTabs.concat(meta.customTabs));
      meta.customTabs.push({
        id: id,
        title: item.title,
        type: "html-file",
        src: item.src
      });
      if (meta.tabOrder.length > 0) {
        meta.tabOrder.push(id);
      }
      lastAddedId = id;
    }

    persistMeta();
    syncResolvedTabs();
    if (lastAddedId) {
      activateTab(lastAddedId, false);
    }
    dom.addTabDialog.close();
    showToast(checkboxes.length + " Seite(n) aus pages/ hinzugefügt.");
  }

  /* ========================================================================
     Settings, Backup & Export
     ======================================================================== */

  function renderHiddenConfigTabs() {
    var hidden = Storage.getHiddenConfigTabs(Config, meta);
    dom.hiddenTabsSection.hidden = hidden.length === 0;
    dom.hiddenTabsList.textContent = "";

    hidden.forEach(function (tab) {
      var row = document.createElement("div");
      row.className = "hidden-tab-row";

      var name = document.createElement("span");
      name.textContent = tab.title || tab.id;

      var restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "btn";
      restoreBtn.textContent = "Wiederherstellen";
      restoreBtn.addEventListener("click", function () {
        if (meta.tabOverrides[tab.id]) {
          delete meta.tabOverrides[tab.id].hidden;
        }
        persistMeta();
        syncResolvedTabs();
        renderHiddenConfigTabs();
        activateTab(tab.id, false);
        showToast("Tab „" + (tab.title || tab.id) + "“ wiederhergestellt.");
      });

      row.appendChild(name);
      row.appendChild(restoreBtn);
      dom.hiddenTabsList.appendChild(row);
    });
  }

  function downloadTextFile(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /* ========================================================================
     postMessage Bridge (Parent <-> Iframe Learning Pages)
     ======================================================================== */

  function findTabIdByWindow(sourceWindow) {
    if (!sourceWindow) {
      return null;
    }
    var keys = Object.keys(mountedTabs);
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      var entry = mountedTabs[id];
      if (entry && entry.controller && entry.controller.iframe && entry.controller.iframe.contentWindow === sourceWindow) {
        return id;
      }
    }
    return null;
  }

  function handleWindowMessage(event) {
    var msg = event && event.data;
    if (!msg || (msg.channel !== "studyhub" && msg.channel !== "lernhub")) {
      return;
    }
    var tabId = findTabIdByWindow(event.source);
    if (!tabId) {
      return;
    }
    var entry = mountedTabs[tabId];
    entry.channel = msg.channel;

    if (msg.type === "ready") {
      sendInitToFrame(tabId, entry.controller.iframe, msg.channel);
    } else if (msg.type === "state:set") {
      Storage.savePageState(hubKey, tabId, msg.state);
    } else if (msg.type === "state:patch") {
      Storage.patchPageState(hubKey, tabId, msg.patch);
    } else if (msg.type === "title:suggest" && typeof msg.title === "string") {
      var suggested = msg.title.trim().slice(0, 60);
      var ov = meta.tabOverrides[tabId] || {};
      if (suggested && !ov.userRenamed) {
        meta.tabOverrides[tabId] = Object.assign({}, ov, { title: suggested });
        persistMeta();
        syncResolvedTabs();
        renderTabs();
      }
    }
  }

  /* ========================================================================
     Global Drag & Drop for External HTML Files
     ======================================================================== */

  function isExternalFileDrag(event) {
    if (draggedTabId) {
      return false;
    }
    var dt = event.dataTransfer;
    if (!dt || !dt.types) {
      return false;
    }
    return Array.prototype.indexOf.call(dt.types, "Files") !== -1;
  }

  function setupGlobalDrop() {
    window.addEventListener("dragenter", function (e) {
      if (!isExternalFileDrag(e)) {
        return;
      }
      e.preventDefault();
      globalDragDepth += 1;
      dom.dropOverlay.hidden = false;
    });

    window.addEventListener("dragover", function (e) {
      if (!isExternalFileDrag(e)) {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    });

    window.addEventListener("dragleave", function (e) {
      if (globalDragDepth <= 0) {
        return;
      }
      globalDragDepth -= 1;
      if (globalDragDepth <= 0) {
        globalDragDepth = 0;
        dom.dropOverlay.hidden = true;
      }
    });

    window.addEventListener("drop", function (e) {
      if (!isExternalFileDrag(e)) {
        globalDragDepth = 0;
        dom.dropOverlay.hidden = true;
        return;
      }
      e.preventDefault();
      globalDragDepth = 0;
      dom.dropOverlay.hidden = true;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        importHtmlFiles(e.dataTransfer.files);
      }
    });
  }

  /* ========================================================================
     Event Binding & Initialization
     ======================================================================== */

  function bindEvents() {
    // Theme toggle
    dom.themeToggleBtn.addEventListener("click", function () {
      var nextTheme = getCurrentTheme() === "dark" ? "light" : "dark";
      applyTheme(nextTheme, true);
    });

    // Horizontal wheel scrolling on tab bar
    dom.tabsList.addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        dom.tabsList.scrollLeft += e.deltaY;
      }
    }, { passive: true });

    // Add Tab Dialog
    function openAddTabDialog() {
      dom.scanResultsBox.hidden = true;
      dom.scanResultsList.textContent = "";
      dom.addTabDialog.showModal();
    }
    dom.addTabBtn.addEventListener("click", openAddTabDialog);
    dom.emptyAddTabBtn.addEventListener("click", openAddTabDialog);
    dom.closeAddTabDialogBtn.addEventListener("click", function () {
      dom.addTabDialog.close();
    });

    dom.importFilesInput.addEventListener("change", function () {
      if (dom.importFilesInput.files && dom.importFilesInput.files.length > 0) {
        importHtmlFiles(dom.importFilesInput.files);
        dom.importFilesInput.value = "";
      }
    });

    dom.importDropzone.addEventListener("dragover", function (e) {
      e.preventDefault();
      dom.importDropzone.classList.add("is-dragover");
    });
    dom.importDropzone.addEventListener("dragleave", function () {
      dom.importDropzone.classList.remove("is-dragover");
    });
    dom.importDropzone.addEventListener("drop", function (e) {
      e.preventDefault();
      e.stopPropagation();
      dom.importDropzone.classList.remove("is-dragover");
      globalDragDepth = 0;
      dom.dropOverlay.hidden = true;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        importHtmlFiles(e.dataTransfer.files);
      }
    });

    dom.linkPageFilesBtn.addEventListener("click", function () {
      dom.linkPageFilesInput.value = "";
      dom.linkPageFilesInput.click();
    });
    dom.linkPageFilesInput.addEventListener("change", function () {
      if (dom.linkPageFilesInput.files && dom.linkPageFilesInput.files.length > 0) {
        handleFolderScan(dom.linkPageFilesInput.files, true);
      }
    });
    dom.scanPagesBtn.addEventListener("click", function () {
      dom.scanFolderInput.value = "";
      dom.scanFolderInput.click();
    });
    dom.scanFolderInput.addEventListener("change", function () {
      if (dom.scanFolderInput.files && dom.scanFolderInput.files.length > 0) {
        handleFolderScan(dom.scanFolderInput.files, false);
      }
    });
    dom.addScannedBtn.addEventListener("click", addSelectedScannedTabs);

    // Settings Dialog
    dom.settingsBtn.addEventListener("click", function () {
      renderHiddenConfigTabs();
      dom.settingsHubTitleInput.value = meta.hubTitle || "Mein StudyHub";
      dom.settingsDialog.showModal();
    });
    dom.closeSettingsDialogBtn.addEventListener("click", function () {
      dom.settingsDialog.close();
    });
    dom.settingsHubTitleForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (setHubTitle(dom.settingsHubTitleInput.value)) {
        showToast("Hub-Name gespeichert.");
      }
    });

    dom.emptyRestoreBtn.addEventListener("click", function () {
      renderHiddenConfigTabs();
      dom.settingsDialog.showModal();
    });

    dom.downloadConfigBtn.addEventListener("click", function () {
      var code = Storage.generateConfigJs(meta.hubTitle, resolvedTabs, Config);
      downloadTextFile("hub.config.js", code, "application/javascript;charset=utf-8");
      showToast("hub.config.js heruntergeladen.");
    });

    dom.exportBackupBtn.addEventListener("click", function () {
      Storage.exportBackup(hubKey, Config).then(function (backup) {
        var slug = Storage.slugify(meta.hubTitle || "studyhub");
        downloadTextFile(slug + "-backup.json", JSON.stringify(backup, null, 2), "application/json;charset=utf-8");
        showToast("Backup exportiert.");
      });
    });

    dom.importBackupBtn.addEventListener("click", function () {
      dom.importBackupInput.value = "";
      dom.importBackupInput.click();
    });

    dom.importBackupInput.addEventListener("change", function () {
      var file = dom.importBackupInput.files && dom.importBackupInput.files[0];
      if (!file) {
        return;
      }
      readFileAsText(file).then(function (raw) {
        var parsed = JSON.parse(raw);
        return Storage.importBackup(hubKey, parsed, Config);
      }).then(function (newMeta) {
        meta = newMeta;
        Object.keys(mountedTabs).forEach(unmountTab);
        syncResolvedTabs();
        renderHubTitle();
        applyTheme(getInitialTheme(), false);
        activateTab(meta.activeTabId || (resolvedTabs[0] && resolvedTabs[0].id) || null, false);
        renderHiddenConfigTabs();
        showToast("Backup erfolgreich wiederhergestellt.");
      }).catch(function (err) {
        showToast("Backup konnte nicht geladen werden: " + (err && err.message ? err.message : "Ungültige Datei"), true);
      });
    });

    dom.resetAllStatesBtn.addEventListener("click", function () {
      var confirmed = global.confirm("Möchtest du wirklich die gespeicherten Lernstände aller Tabs in diesem Hub zurücksetzen?");
      if (!confirmed) {
        return;
      }
      Storage.resetAllStates(hubKey, resolvedTabs).then(function () {
        Object.keys(mountedTabs).forEach(function (id) {
          var entry = mountedTabs[id];
          if (entry && entry.controller && typeof entry.controller.reload === "function") {
            entry.controller.reload();
          }
        });
        showToast("Alle Seiten-Zustände wurden zurückgesetzt.");
      });
    });

    // Context menu handling
    dom.tabContextMenu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-action]");
      if (!item || item.disabled) {
        return;
      }
      handleContextMenuAction(item.dataset.action);
    });

    document.addEventListener("click", function (e) {
      if (!dom.tabContextMenu.hidden && !dom.tabContextMenu.contains(e.target)) {
        closeTabContextMenu();
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !dom.tabContextMenu.hidden) {
        closeTabContextMenu();
      }
    });

    // Close dialogs when clicking backdrop
    [dom.addTabDialog, dom.settingsDialog].forEach(function (dialogEl) {
      dialogEl.addEventListener("click", function (e) {
        if (e.target === dialogEl) {
          dialogEl.close();
        }
      });
    });

    // postMessage Bridge
    global.addEventListener("message", handleWindowMessage);

    // Global Drag & Drop
    setupGlobalDrop();
  }

  function init() {
    cacheDom();
    syncResolvedTabs();
    renderHubTitle();
    applyTheme(getInitialTheme(), false);
    bindEvents();

    var startTabId = meta.activeTabId;
    if (!findTabById(startTabId) && resolvedTabs.length > 0) {
      startTabId = resolvedTabs[0].id;
    }
    activateTab(startTabId, false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
