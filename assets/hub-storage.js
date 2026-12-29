/**
 * StudyHub Storage Layer
 * ----------------------
 * Verwaltet Metadaten (Hub-Name, Theme, Tab-Reihenfolge, Umbenennungen,
 * benutzerdefinierte Tabs), den persistenten Zustand jeder Lernseite sowie
 * importierte HTML-Dateien in IndexedDB (mit localStorage-Fallback).
 *
 * Alle Daten werden automatisch pro Kurs-Ordner getrennt gespeichert.
 */
(function (global) {
  "use strict";

  var DB_NAME = "StudyHubFilesDB";
  var LEGACY_DB_NAME = "LernhubFilesDB";
  var DB_VERSION = 1;
  var STORE_FILES = "files";
  var STORE_STATES = "states";
  var dbPromise = null;
  var legacyDbPromise = null;

  function computeHubKeyWithPrefix(config, prefix) {
    if (config && typeof config.hubId === "string") {
      var trimmed = config.hubId.trim();
      if (trimmed && trimmed.toLowerCase() !== "auto") {
        return prefix + "::id::" + trimmed;
      }
    }

    var rawPath = "";
    try {
      rawPath = decodeURIComponent(global.location.pathname || "");
    } catch (_err) {
      rawPath = global.location.pathname || "";
    }

    var dir = rawPath.replace(/\\/g, "/").replace(/\/[^/]*$/, "").toLowerCase();
    if (!dir) {
      dir = "default";
    }
    return prefix + "::path::" + dir;
  }

  function computeHubKey(config) {
    return computeHubKeyWithPrefix(config, "studyhub");
  }

  function toLegacyKeys(hubKey) {
    if (typeof hubKey !== "string" || hubKey.indexOf("studyhub::") !== 0) {
      return [];
    }
    var rest = hubKey.slice("studyhub::".length);
    var keys = ["lernhub::" + rest];
    if (/\/studyhub$/i.test(rest)) {
      var oldFolderRest = rest.replace(/\/studyhub$/i, "/lernhub");
      keys.push("lernhub::" + oldFolderRest);
      keys.push("studyhub::" + oldFolderRest);
    }
    return keys;
  }

  function readLocalStorageWithFallback(hubKey, buildKey) {
    var raw = global.localStorage.getItem(buildKey(hubKey));
    if (raw) {
      return raw;
    }
    var legacyKeys = toLegacyKeys(hubKey);
    for (var i = 0; i < legacyKeys.length; i++) {
      raw = global.localStorage.getItem(buildKey(legacyKeys[i]));
      if (raw) {
        return raw;
      }
    }
    return null;
  }

  function safeJsonParse(raw, fallback) {
    if (!raw || typeof raw !== "string") {
      return fallback;
    }
    try {
      return JSON.parse(raw);
    } catch (_err) {
      return fallback;
    }
  }

  function getDefaultMeta(config) {
    return {
      version: 1,
      hubTitle: (config && config.title) || "Mein StudyHub",
      theme: null,
      showProgressBar: true,
      activeTabId: null,
      tabOrder: [],
      tabOverrides: {},
      customTabs: []
    };
  }

  function metaKey(hubKey) {
    return hubKey + "::meta";
  }

  function pageKey(hubKey, tabId) {
    return hubKey + "::page::" + tabId;
  }

  function fileFallbackKey(hubKey, tabId) {
    return hubKey + "::file::" + tabId;
  }

  /* Editor-Modus: Vormerkungen + noch nicht in die Datei geschriebene Änderungen.
     Eigener Schlüssel, weil "state:set" der Lernseiten den Seiten-Zustand komplett ersetzt. */
  function editorKey(hubKey, tabId) {
    return hubKey + "::editor::" + tabId;
  }

  function loadEditorData(hubKey, tabId) {
    var raw = null;
    try {
      raw = global.localStorage.getItem(editorKey(hubKey, tabId));
    } catch (_err) {
      // ignore
    }
    var data = safeJsonParse(raw, null) || {};
    return {
      marks: Array.isArray(data.marks) ? data.marks : [],
      edits: Array.isArray(data.edits) ? data.edits : []
    };
  }

  function saveEditorData(hubKey, tabId, data) {
    try {
      if (data && (data.marks.length || data.edits.length)) {
        global.localStorage.setItem(editorKey(hubKey, tabId), JSON.stringify(data));
      } else {
        global.localStorage.removeItem(editorKey(hubKey, tabId));
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function loadMeta(hubKey, config) {
    var base = getDefaultMeta(config);
    try {
      var raw = readLocalStorageWithFallback(hubKey, metaKey);
      var parsed = safeJsonParse(raw, null);
      if (!parsed || typeof parsed !== "object") {
        return base;
      }
      return {
        version: 1,
        hubTitle: typeof parsed.hubTitle === "string" && parsed.hubTitle.trim()
          ? parsed.hubTitle
          : base.hubTitle,
        theme: parsed.theme === "light" || parsed.theme === "dark" ? parsed.theme : null,
        showProgressBar: parsed.showProgressBar !== false,
        activeTabId: typeof parsed.activeTabId === "string" ? parsed.activeTabId : null,
        tabOrder: Array.isArray(parsed.tabOrder) ? parsed.tabOrder.slice() : [],
        tabOverrides: parsed.tabOverrides && typeof parsed.tabOverrides === "object"
          ? Object.assign({}, parsed.tabOverrides)
          : {},
        customTabs: Array.isArray(parsed.customTabs) ? parsed.customTabs.slice() : []
      };
    } catch (_err) {
      return base;
    }
  }

  function saveMeta(hubKey, meta) {
    try {
      global.localStorage.setItem(metaKey(hubKey), JSON.stringify(meta));
      return true;
    } catch (_err) {
      return false;
    }
  }

  /* Fortschrittsleiste: Lesestand, "Fertig" und veröffentlichter Lernplan */
  function progressKey(hubKey) {
    return hubKey + "::progress";
  }

  function loadProgress(hubKey) {
    var parsed = null;
    try {
      parsed = safeJsonParse(global.localStorage.getItem(progressKey(hubKey)), null);
    } catch (_err) {
      // ignore localStorage access issues
    }
    var valid = parsed && typeof parsed === "object";
    return {
      version: 1,
      lessons: valid && parsed.lessons && typeof parsed.lessons === "object" ? parsed.lessons : {},
      schedule: valid && parsed.schedule && Array.isArray(parsed.schedule.days) ? parsed.schedule : null
    };
  }

  function saveProgress(hubKey, progress) {
    try {
      global.localStorage.setItem(progressKey(hubKey), JSON.stringify(progress));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function openDb() {
    if (dbPromise) {
      return dbPromise;
    }
    dbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB nicht verfügbar"));
        return;
      }
      try {
        var req = global.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = function (event) {
          var db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            db.createObjectStore(STORE_FILES, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_STATES)) {
            db.createObjectStore(STORE_STATES, { keyPath: "key" });
          }
        };
        req.onsuccess = function (event) {
          resolve(event.target.result);
        };
        req.onerror = function () {
          reject(req.error || new Error("IndexedDB konnte nicht geöffnet werden"));
        };
      } catch (err) {
        reject(err);
      }
    });
    return dbPromise;
  }

  function idbGet(storeName, key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, "readonly");
        var store = tx.objectStore(storeName);
        var req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbPut(storeName, value) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, "readwrite");
        var store = tx.objectStore(storeName);
        var req = store.put(value);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbDelete(storeName, key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, "readwrite");
        var store = tx.objectStore(storeName);
        var req = store.delete(key);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function loadPageStateSync(hubKey, tabId) {
    try {
      var raw = readLocalStorageWithFallback(hubKey, function (hk) {
        return pageKey(hk, tabId);
      });
      var parsed = safeJsonParse(raw, null);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch (_err) {
      // ignore localStorage access issues
    }
    return null;
  }

  var stateQueues = Object.create(null);

  function enqueueStateOp(hubKey, tabId, fn) {
    var qk = pageKey(hubKey, tabId);
    var prev = stateQueues[qk];
    var run = prev ? prev.then(fn) : Promise.resolve().then(fn);
    var tail = run.then(function () {}, function () {});
    stateQueues[qk] = tail;
    tail.then(function () {
      if (stateQueues[qk] === tail) {
        delete stateQueues[qk];
      }
    });
    return run;
  }

  function loadPageStateRaw(hubKey, tabId) {
    var syncState = loadPageStateSync(hubKey, tabId);
    if (syncState !== null) {
      return Promise.resolve(syncState);
    }
    return idbGet(STORE_STATES, pageKey(hubKey, tabId))
      .then(function (record) {
        return record && record.state && typeof record.state === "object" ? record.state : {};
      })
      .catch(function () {
        return {};
      });
  }

  function loadPageState(hubKey, tabId) {
    if (stateQueues[pageKey(hubKey, tabId)]) {
      return enqueueStateOp(hubKey, tabId, function () {
        return loadPageStateRaw(hubKey, tabId);
      });
    }
    return loadPageStateRaw(hubKey, tabId);
  }

  function savePageStateRaw(hubKey, tabId, state) {
    var cleanState = state && typeof state === "object" && !Array.isArray(state) ? state : {};
    var key = pageKey(hubKey, tabId);
    var serialized = "";
    try {
      serialized = JSON.stringify(cleanState);
    } catch (_serErr) {
      return Promise.resolve(false);
    }

    if (serialized.length > 200000) {
      try {
        global.localStorage.removeItem(key);
      } catch (_ignoreLarge) {
        // ignore
      }
      return idbPut(STORE_STATES, {
        key: key,
        state: cleanState,
        updatedAt: Date.now()
      }).catch(function () {
        return false;
      });
    }

    try {
      global.localStorage.setItem(key, serialized);
      idbDelete(STORE_STATES, key).catch(function () {});
      return Promise.resolve(true);
    } catch (_quotaErr) {
      // Fallback auf IndexedDB bei großem Seitenzustand
      try {
        global.localStorage.removeItem(key);
      } catch (_ignore) {
        // ignore
      }
      return idbPut(STORE_STATES, {
        key: key,
        state: cleanState,
        updatedAt: Date.now()
      }).catch(function () {
        return false;
      });
    }
  }

  function savePageState(hubKey, tabId, state) {
    var snapshot = state && typeof state === "object" && !Array.isArray(state)
      ? Object.assign({}, state)
      : {};
    return enqueueStateOp(hubKey, tabId, function () {
      return savePageStateRaw(hubKey, tabId, snapshot);
    });
  }

  function patchPageState(hubKey, tabId, patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      return loadPageState(hubKey, tabId);
    }
    var patchCopy = Object.assign({}, patch);
    return enqueueStateOp(hubKey, tabId, function () {
      return loadPageStateRaw(hubKey, tabId).then(function (current) {
        var next = Object.assign({}, current, patchCopy);
        return savePageStateRaw(hubKey, tabId, next).then(function () {
          return next;
        });
      });
    });
  }

  function deletePageStateRaw(hubKey, tabId) {
    var key = pageKey(hubKey, tabId);
    try {
      global.localStorage.removeItem(key);
    } catch (_err) {
      // ignore
    }
    return idbDelete(STORE_STATES, key).catch(function () {
      return false;
    });
  }

  function deletePageState(hubKey, tabId) {
    return enqueueStateOp(hubKey, tabId, function () {
      return deletePageStateRaw(hubKey, tabId);
    });
  }

  function saveEmbeddedHtml(hubKey, tabId, html, fileName) {
    var compositeKey = hubKey + "::" + tabId;
    var payload = {
      key: compositeKey,
      html: String(html || ""),
      fileName: fileName || (tabId + ".html"),
      updatedAt: Date.now()
    };
    return idbPut(STORE_FILES, payload).catch(function () {
      try {
        global.localStorage.setItem(fileFallbackKey(hubKey, tabId), JSON.stringify(payload));
        return true;
      } catch (_err) {
        return false;
      }
    });
  }

  function openLegacyDb() {
    if (legacyDbPromise) {
      return legacyDbPromise;
    }
    legacyDbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB nicht verfügbar"));
        return;
      }
      try {
        var req = global.indexedDB.open(LEGACY_DB_NAME, DB_VERSION);
        req.onupgradeneeded = function (event) {
          var db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            db.createObjectStore(STORE_FILES, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_STATES)) {
            db.createObjectStore(STORE_STATES, { keyPath: "key" });
          }
        };
        req.onsuccess = function (event) {
          resolve(event.target.result);
        };
        req.onerror = function () {
          reject(req.error || new Error("Legacy IndexedDB konnte nicht geöffnet werden"));
        };
      } catch (err) {
        reject(err);
      }
    });
    return legacyDbPromise;
  }

  function idbLegacyGet(storeName, key) {
    return openLegacyDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        if (!db.objectStoreNames.contains(storeName)) {
          resolve(null);
          return;
        }
        var tx = db.transaction(storeName, "readonly");
        var store = tx.objectStore(storeName);
        var req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function getEmbeddedHtml(hubKey, tabId) {
    var compositeKey = hubKey + "::" + tabId;
    var legacyHubs = toLegacyKeys(hubKey);

    function tryLegacyIndex(idx) {
      if (idx >= legacyHubs.length) {
        var rawFallback = readLocalStorageWithFallback(hubKey, function (hk) {
          return fileFallbackKey(hk, tabId);
        });
        return Promise.resolve(safeJsonParse(rawFallback, null));
      }
      var legKey = legacyHubs[idx] + "::" + tabId;
      return idbGet(STORE_FILES, legKey)
        .catch(function () { return null; })
        .then(function (rec) {
          if (rec && typeof rec.html === "string") {
            return rec;
          }
          return idbLegacyGet(STORE_FILES, legKey).catch(function () { return null; });
        })
        .then(function (rec) {
          if (rec && typeof rec.html === "string") {
            return rec;
          }
          return tryLegacyIndex(idx + 1);
        });
    }

    return idbGet(STORE_FILES, compositeKey)
      .catch(function () { return null; })
      .then(function (record) {
        if (record && typeof record.html === "string") {
          return record;
        }
        return tryLegacyIndex(0);
      });
  }

  function deleteEmbeddedHtml(hubKey, tabId) {
    var compositeKey = hubKey + "::" + tabId;
    try {
      global.localStorage.removeItem(fileFallbackKey(hubKey, tabId));
    } catch (_err) {
      // ignore
    }
    return idbDelete(STORE_FILES, compositeKey).catch(function () {
      return false;
    });
  }

  function resolveTabs(config, meta) {
    var configTabs = (config && Array.isArray(config.tabs)) ? config.tabs : [];
    var customTabs = (meta && Array.isArray(meta.customTabs)) ? meta.customTabs : [];
    var overrides = (meta && meta.tabOverrides) || {};
    var order = (meta && Array.isArray(meta.tabOrder)) ? meta.tabOrder : [];

    var byId = Object.create(null);
    var naturalOrder = [];

    configTabs.forEach(function (tab) {
      if (!tab || !tab.id) {
        return;
      }
      var ov = overrides[tab.id] || {};
      if (ov.hidden) {
        return;
      }
      var resolved = Object.assign({}, tab, {
        title: typeof ov.title === "string" && ov.title.trim() ? ov.title : (tab.title || tab.id),
        type: tab.type || "html-file",
        isConfigTab: true,
        isRenamed: Boolean(ov.title && ov.title.trim())
      });
      byId[tab.id] = resolved;
      naturalOrder.push(tab.id);
    });

    customTabs.forEach(function (tab) {
      if (!tab || !tab.id) {
        return;
      }
      var ov = overrides[tab.id] || {};
      if (ov.hidden) {
        return;
      }
      var resolved = Object.assign({}, tab, {
        title: typeof ov.title === "string" && ov.title.trim() ? ov.title : (tab.title || tab.id),
        type: tab.type || "html-embedded",
        isConfigTab: false,
        isRenamed: Boolean(ov.title && ov.title.trim())
      });
      if (!byId[tab.id]) {
        naturalOrder.push(tab.id);
      }
      byId[tab.id] = resolved;
    });

    var result = [];
    var seen = Object.create(null);

    order.forEach(function (id) {
      if (byId[id] && !seen[id]) {
        result.push(byId[id]);
        seen[id] = true;
      }
    });

    naturalOrder.forEach(function (id) {
      if (byId[id] && !seen[id]) {
        result.push(byId[id]);
        seen[id] = true;
      }
    });

    return result;
  }

  function getHiddenConfigTabs(config, meta) {
    var configTabs = (config && Array.isArray(config.tabs)) ? config.tabs : [];
    var overrides = (meta && meta.tabOverrides) || {};
    return configTabs.filter(function (tab) {
      return tab && tab.id && overrides[tab.id] && overrides[tab.id].hidden;
    });
  }

  function slugify(text) {
    var base = String(text || "seite")
      .toLowerCase()
      .replace(/\.html?$/i, "")
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || "seite";
  }

  function uniqueTabId(baseText, existingTabs) {
    var base = slugify(baseText);
    var used = Object.create(null);
    (existingTabs || []).forEach(function (t) {
      if (t && t.id) {
        used[t.id] = true;
      }
    });
    if (!used[base]) {
      return base;
    }
    var idx = 2;
    while (used[base + "-" + idx]) {
      idx += 1;
    }
    return base + "-" + idx;
  }

  function exportBackup(hubKey, config) {
    var meta = loadMeta(hubKey, config);
    var resolved = resolveTabs(config, meta);
    var states = {};
    var embeddedFiles = {};
    var editor = {};

    var tasks = resolved.map(function (tab) {
      var editorData = loadEditorData(hubKey, tab.id);
      if (editorData.marks.length || editorData.edits.length) {
        editor[tab.id] = editorData;
      }
      var statePromise = loadPageState(hubKey, tab.id).then(function (st) {
        if (st && Object.keys(st).length > 0) {
          states[tab.id] = st;
        }
      });
      var filePromise = tab.type === "html-embedded"
        ? getEmbeddedHtml(hubKey, tab.id).then(function (rec) {
            if (rec && typeof rec.html === "string") {
              embeddedFiles[tab.id] = {
                html: rec.html,
                fileName: rec.fileName || (tab.id + ".html")
              };
            }
          })
        : Promise.resolve();
      return Promise.all([statePromise, filePromise]);
    });

    return Promise.all(tasks).then(function () {
      return {
        format: "studyhub-backup",
        version: 1,
        exportedAt: new Date().toISOString(),
        hubKey: hubKey,
        meta: meta,
        progress: loadProgress(hubKey),
        states: states,
        embeddedFiles: embeddedFiles,
        editor: editor
      };
    });
  }

  function importBackup(hubKey, data, config) {
    if (!data || (data.format !== "studyhub-backup" && data.format !== "lernhub-backup") || !data.meta) {
      return Promise.reject(new Error("Ungültiges StudyHub-Backup-Format."));
    }
    var incomingMeta = Object.assign(getDefaultMeta(config), data.meta);
    saveMeta(hubKey, incomingMeta);
    if (data.progress && typeof data.progress === "object") {
      saveProgress(hubKey, data.progress);
    }

    var ops = [];
    if (data.states && typeof data.states === "object") {
      Object.keys(data.states).forEach(function (tabId) {
        ops.push(savePageState(hubKey, tabId, data.states[tabId]));
      });
    }
    if (data.embeddedFiles && typeof data.embeddedFiles === "object") {
      Object.keys(data.embeddedFiles).forEach(function (tabId) {
        var fileObj = data.embeddedFiles[tabId];
        if (fileObj && typeof fileObj.html === "string") {
          ops.push(saveEmbeddedHtml(hubKey, tabId, fileObj.html, fileObj.fileName));
        }
      });
    }
    if (data.editor && typeof data.editor === "object") {
      Object.keys(data.editor).forEach(function (tabId) {
        var ed = data.editor[tabId] || {};
        saveEditorData(hubKey, tabId, {
          marks: Array.isArray(ed.marks) ? ed.marks : [],
          edits: Array.isArray(ed.edits) ? ed.edits : []
        });
      });
    }
    return Promise.all(ops).then(function () {
      return incomingMeta;
    });
  }

  function resetAllStates(hubKey, tabs) {
    var ops = (tabs || []).map(function (tab) {
      return deletePageState(hubKey, tab.id);
    });
    return Promise.all(ops);
  }

  function generateConfigJs(hubTitle, tabs, config) {
    var fileTabs = (tabs || [])
      .filter(function (tab) {
        return tab.type === "html-file" && tab.src;
      })
      .map(function (tab) {
        var out = {
          id: tab.id,
          title: tab.title,
          type: "html-file",
          src: tab.src
        };
        if (tab.progress === false) {
          out.progress = false;
        }
        return out;
      });

    var exportObj = {
      hubId: (config && config.hubId) || "auto",
      title: hubTitle || "Mein StudyHub",
      defaultTheme: (config && config.defaultTheme) || "auto",
      tabs: fileTabs
    };

    return [
      "/**",
      " * StudyHub-Konfiguration (exportiert am " + new Date().toLocaleDateString("de-DE") + ")",
      " * Lege diese Datei als hub.config.js in den Hauptordner deines StudyHubs.",
      " */",
      "window.STUDYHUB_CONFIG = " + JSON.stringify(exportObj, null, 2) + ";",
      ""
    ].join("\n");
  }

  function searchCacheKey(hubKey) {
    return hubKey + "::searchIndex";
  }

  function loadSearchCache(hubKey) {
    var key = searchCacheKey(hubKey);
    return idbGet(STORE_STATES, key)
      .then(function (record) {
        if (record && record.state && typeof record.state === "object" && !Array.isArray(record.state)) {
          return record.state;
        }
        var fallback = safeJsonParse(global.localStorage.getItem(key), null);
        return fallback && typeof fallback === "object" && !Array.isArray(fallback) ? fallback : {};
      })
      .catch(function () {
        var fallback = safeJsonParse(global.localStorage.getItem(key), null);
        return fallback && typeof fallback === "object" && !Array.isArray(fallback) ? fallback : {};
      });
  }

  function saveSearchCache(hubKey, map) {
    var key = searchCacheKey(hubKey);
    var cleanMap = map && typeof map === "object" && !Array.isArray(map) ? Object.assign({}, map) : {};
    return idbPut(STORE_STATES, {
      key: key,
      state: cleanMap,
      updatedAt: Date.now()
    }).catch(function () {
      try {
        global.localStorage.setItem(key, JSON.stringify(cleanMap));
        return true;
      } catch (_err) {
        return false;
      }
    });
  }

  function editorHandleKey(hubKey, slot) {
    return hubKey + "::fsHandle::" + slot;
  }

  function saveEditorHandle(hubKey, slot, handle) {
    var key = editorHandleKey(hubKey, slot);
    return idbPut(STORE_STATES, {
      key: key,
      handle: handle,
      updatedAt: Date.now()
    }).catch(function () {
      return false;
    });
  }

  function loadEditorHandle(hubKey, slot) {
    var key = editorHandleKey(hubKey, slot);
    return idbGet(STORE_STATES, key)
      .then(function (record) {
        return record && record.handle ? record.handle : null;
      })
      .catch(function () {
        return null;
      });
  }

  function deleteEditorHandle(hubKey, slot) {
    return idbDelete(STORE_STATES, editorHandleKey(hubKey, slot)).catch(function () {
      return false;
    });
  }

  var api = {
    computeHubKey: computeHubKey,
    loadMeta: loadMeta,
    saveMeta: saveMeta,
    loadProgress: loadProgress,
    saveProgress: saveProgress,
    loadPageStateSync: loadPageStateSync,
    loadPageState: loadPageState,
    savePageState: savePageState,
    patchPageState: patchPageState,
    deletePageState: deletePageState,
    saveEmbeddedHtml: saveEmbeddedHtml,
    getEmbeddedHtml: getEmbeddedHtml,
    deleteEmbeddedHtml: deleteEmbeddedHtml,
    resolveTabs: resolveTabs,
    getHiddenConfigTabs: getHiddenConfigTabs,
    slugify: slugify,
    uniqueTabId: uniqueTabId,
    exportBackup: exportBackup,
    importBackup: importBackup,
    resetAllStates: resetAllStates,
    generateConfigJs: generateConfigJs,
    loadSearchCache: loadSearchCache,
    saveSearchCache: saveSearchCache,
    loadEditorData: loadEditorData,
    saveEditorData: saveEditorData,
    saveEditorHandle: saveEditorHandle,
    loadEditorHandle: loadEditorHandle,
    deleteEditorHandle: deleteEditorHandle
  };

  global.StudyHubStorage = api;
  global.LernhubStorage = api;
})(window);
