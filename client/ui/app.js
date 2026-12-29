(function () {
  "use strict";

  const GENERIC_TITLES = new Set(["mein studyhub", "mein lernhub", "studyhub", "lernhub"]);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

  const state = {
    hubs: [],
    config: { searchRoots: [], manualHubs: [], favorites: [], lastOpened: {}, theme: "auto" },
    draftConfig: null,
    activeHub: null,
    query: "",
  };

  const els = {
    homeView: document.getElementById("homeView"),
    hubView: document.getElementById("hubView"),
    hubCountSubtitle: document.getElementById("hubCountSubtitle"),
    searchInput: document.getElementById("searchInput"),
    newHubBtn: document.getElementById("newHubBtn"),
    updateHubsBtn: document.getElementById("updateHubsBtn"),
    rescanBtn: document.getElementById("rescanBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    emptyNewHubBtn: document.getElementById("emptyNewHubBtn"),
    emptySettingsBtn: document.getElementById("emptySettingsBtn"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeIconSun: document.getElementById("themeIconSun"),
    themeIconMoon: document.getElementById("themeIconMoon"),
    hubsContainer: document.getElementById("hubsContainer"),
    emptyState: document.getElementById("emptyState"),
    backHomeBtn: document.getElementById("backHomeBtn"),
    reloadHubBtn: document.getElementById("reloadHubBtn"),
    openBrowserBtn: document.getElementById("openBrowserBtn"),
    openFolderBtn: document.getElementById("openFolderBtn"),
    hubFrame: document.getElementById("hubFrame"),
    settingsModal: document.getElementById("settingsModal"),
    closeSettingsBtn: document.getElementById("closeSettingsBtn"),
    cancelSettingsBtn: document.getElementById("cancelSettingsBtn"),
    saveSettingsBtn: document.getElementById("saveSettingsBtn"),
    addRootBtn: document.getElementById("addRootBtn"),
    addManualHubBtn: document.getElementById("addManualHubBtn"),
    searchRootsList: document.getElementById("searchRootsList"),
    manualHubsList: document.getElementById("manualHubsList"),
    createHubModal: document.getElementById("createHubModal"),
    closeCreateBtn: document.getElementById("closeCreateBtn"),
    cancelCreateBtn: document.getElementById("cancelCreateBtn"),
    submitCreateBtn: document.getElementById("submitCreateBtn"),
    createFolderInput: document.getElementById("createFolderInput"),
    browseCreateFolderBtn: document.getElementById("browseCreateFolderBtn"),
    createSubfolderCheck: document.getElementById("createSubfolderCheck"),
    createTitleInput: document.getElementById("createTitleInput"),
    createTargetPreview: document.getElementById("createTargetPreview"),
    createOpenAfterCheck: document.getElementById("createOpenAfterCheck"),
    createError: document.getElementById("createError"),
    updateHubsModal: document.getElementById("updateHubsModal"),
    closeUpdateBtn: document.getElementById("closeUpdateBtn"),
    closeUpdateFooterBtn: document.getElementById("closeUpdateFooterBtn"),
    recheckUpdatesBtn: document.getElementById("recheckUpdatesBtn"),
    applyUpdatesBtn: document.getElementById("applyUpdatesBtn"),
    updateSummaryBanner: document.getElementById("updateSummaryBanner"),
    updateHubList: document.getElementById("updateHubList"),
    updateLogDetails: document.getElementById("updateLogDetails"),
    updateRawOutput: document.getElementById("updateRawOutput"),
    toast: document.getElementById("toast"),
  };

  let toastTimer = null;

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  async function api(path, options) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function getEffectiveTheme() {
    if (state.config.theme === "light" || state.config.theme === "dark") {
      return state.config.theme;
    }
    return prefersDark.matches ? "dark" : "light";
  }

  function applyTheme(themePref) {
    const effective =
      themePref === "light" || themePref === "dark"
        ? themePref
        : prefersDark.matches
          ? "dark"
          : "light";
    document.documentElement.setAttribute("data-theme", effective);
    const isDark = effective === "dark";
    els.themeIconSun.hidden = !isDark;
    els.themeIconMoon.hidden = isDark;
    els.themeToggleBtn.setAttribute(
      "aria-label",
      isDark ? "Light Mode aktivieren" : "Dark Mode aktivieren"
    );
  }

  function syncThemeFromClient(theme) {
    if (theme !== "light" && theme !== "dark") return;
    if (state.config.theme === theme && document.documentElement.getAttribute("data-theme") === theme) {
      return;
    }
    state.config.theme = theme;
    applyTheme(theme);
    api("/api/config", {
      method: "POST",
      body: JSON.stringify({ theme }),
    }).catch(() => {});
  }

  function readHubLiveState(hub) {
    const prefix = `studyhub::path::/hub/${hub.id}`;
    let displayTitle = hub.name;
    let progress = {
      done: 0,
      total: hub.pageCount || 0,
      pct: 0,
    };

    try {
      const metaRaw = localStorage.getItem(`${prefix}::meta`);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw);
        if (meta && typeof meta.hubTitle === "string") {
          const t = meta.hubTitle.trim();
          if (t && !GENERIC_TITLES.has(t.toLowerCase())) {
            displayTitle = t;
          }
        }
      }
    } catch (_err) {
      // ignore storage errors
    }

    try {
      const progRaw = localStorage.getItem(`${prefix}::progress`);
      if (progRaw) {
        const prog = JSON.parse(progRaw);
        if (prog && prog.lessons && typeof prog.lessons === "object") {
          const entries = Object.values(prog.lessons);
          if (entries.length > 0) {
            const done = entries.filter((x) => x && (x.done === true || x.completed === true)).length;
            const totalRatio = entries.reduce((sum, x) => {
              if (!x) return sum;
              if (x.done === true || x.completed === true) return sum + 1;
              const v = typeof x.read === "number"
                ? x.read
                : typeof x.progress === "number"
                  ? x.progress
                  : typeof x.pct === "number"
                    ? x.pct / 100
                    : 0;
              return sum + Math.max(0, Math.min(1, v));
            }, 0);
            const denom = Math.max(entries.length, hub.pageCount || 0);
            const ratio = denom > 0 ? totalRatio / denom : 0;
            const pct = ratio >= 1 ? 100 : Math.min(99, Math.max(0, Math.round(ratio * 100)));
            progress = {
              done,
              total: denom,
              pct,
            };
          }
        }
      }
    } catch (_err) {
      // ignore storage errors
    }

    return { displayTitle, progress };
  }

  function formatDate(iso) {
    if (!iso) return "–";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "–";
      return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
    } catch (_err) {
      return "–";
    }
  }

  let frameThemeObserver = null;

  function attachFrameThemeSync() {
    if (frameThemeObserver) {
      frameThemeObserver.disconnect();
      frameThemeObserver = null;
    }
    try {
      const doc = els.hubFrame.contentDocument;
      if (!doc || !doc.documentElement) return;
      const root = doc.documentElement;
      const initial = root.getAttribute("data-theme");
      if (initial === "light" || initial === "dark") {
        syncThemeFromClient(initial);
      }
      frameThemeObserver = new MutationObserver(() => {
        const next = root.getAttribute("data-theme");
        if (next === "light" || next === "dark") {
          syncThemeFromClient(next);
        }
      });
      frameThemeObserver.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    } catch (_err) {
      // ignore cross-origin or blank frame errors
    }
  }

  function createSvgIcon(paths) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of paths) {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function buildHubCard(hub) {
    const live = readHubLiveState(hub);
    const card = document.createElement("article");
    card.className = "hub-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `${live.displayTitle} öffnen`);

    card.addEventListener("click", () => openHub(hub.id));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openHub(hub.id);
      }
    });

    const top = document.createElement("div");
    top.className = "card-top";

    const titleBlock = document.createElement("div");
    titleBlock.className = "card-title-block";

    const badge = document.createElement("span");
    badge.className = "card-badge";
    badge.textContent = hub.group;
    titleBlock.appendChild(badge);

    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = live.displayTitle;
    titleBlock.appendChild(title);

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = `card-action-btn${hub.favorite ? " is-fav" : ""}`;
    favBtn.title = hub.favorite ? "Aus Favoriten entfernen" : "Als Favorit markieren";
    favBtn.setAttribute("aria-label", favBtn.title);
    favBtn.textContent = hub.favorite ? "★" : "☆";
    favBtn.style.fontSize = "16px";
    favBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        const res = await api(`/api/hubs/${encodeURIComponent(hub.id)}/favorite`, {
          method: "POST",
          body: JSON.stringify({ favorite: !hub.favorite }),
        });
        hub.favorite = Boolean(res.favorite);
        renderHubs();
      } catch (err) {
        showToast(`Fehler: ${err.message}`);
      }
    });

    const browserBtn = document.createElement("button");
    browserBtn.type = "button";
    browserBtn.className = "card-action-btn";
    browserBtn.title = "Im Browser öffnen";
    browserBtn.setAttribute("aria-label", "Im Browser öffnen");
    browserBtn.appendChild(
      createSvgIcon([
        "M15 3h6v6",
        "M10 14 21 3",
        "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
      ])
    );
    browserBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await api(`/api/hubs/${encodeURIComponent(hub.id)}/open-browser`, { method: "POST" });
        showToast("Im Browser geöffnet");
      } catch (err) {
        showToast(`Fehler: ${err.message}`);
      }
    });

    const folderBtn = document.createElement("button");
    folderBtn.type = "button";
    folderBtn.className = "card-action-btn";
    folderBtn.title = "Ordner öffnen";
    folderBtn.setAttribute("aria-label", "Ordner öffnen");
    folderBtn.appendChild(
      createSvgIcon([
        "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
      ])
    );
    folderBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await api(`/api/hubs/${encodeURIComponent(hub.id)}/open-folder`, { method: "POST" });
      } catch (err) {
        showToast(`Fehler: ${err.message}`);
      }
    });

    actions.append(favBtn, browserBtn, folderBtn);
    top.append(titleBlock, actions);
    card.appendChild(top);

    const meta = document.createElement("div");
    meta.className = "card-meta";

    const pagesEl = document.createElement("span");
    pagesEl.className = "card-meta-item";
    pagesEl.textContent = `${hub.pageCount} ${hub.pageCount === 1 ? "Lernseite" : "Lernseiten"}`;
    meta.appendChild(pagesEl);

    if (hub.lastModified) {
      const modEl = document.createElement("span");
      modEl.className = "card-meta-item";
      modEl.textContent = `Stand: ${formatDate(hub.lastModified)}`;
      meta.appendChild(modEl);
    }

    if (hub.lastOpened) {
      const openedEl = document.createElement("span");
      openedEl.className = "card-meta-item";
      openedEl.textContent = `Zuletzt: ${formatDate(hub.lastOpened)}`;
      meta.appendChild(openedEl);
    }

    card.appendChild(meta);

    if (live.progress) {
      const progWrap = document.createElement("div");
      progWrap.className = "card-progress";

      const row = document.createElement("div");
      row.className = "progress-row";
      const left = document.createElement("span");
      left.textContent = `Fortschritt: ${live.progress.done}/${live.progress.total} fertig`;
      const right = document.createElement("span");
      right.textContent = `${live.progress.pct} %`;
      row.append(left, right);

      const track = document.createElement("div");
      track.className = "progress-track";
      const fill = document.createElement("div");
      fill.className = "progress-fill";
      fill.style.width = `${live.progress.pct}%`;
      track.appendChild(fill);

      progWrap.append(row, track);
      card.appendChild(progWrap);
    }

    const pathEl = document.createElement("div");
    pathEl.className = "card-path";
    pathEl.textContent = hub.path;
    pathEl.title = hub.path;
    card.appendChild(pathEl);

    return card;
  }

  function renderHubs() {
    const q = state.query.trim().toLowerCase();
    const filtered = state.hubs.filter((hub) => {
      if (!q) return true;
      const live = readHubLiveState(hub);
      return (
        live.displayTitle.toLowerCase().includes(q) ||
        hub.name.toLowerCase().includes(q) ||
        hub.group.toLowerCase().includes(q) ||
        hub.path.toLowerCase().includes(q)
      );
    });

    const total = state.hubs.length;
    els.hubCountSubtitle.textContent =
      total === 1 ? "1 Kurs gefunden" : `${total} Kurse gefunden`;

    els.hubsContainer.innerHTML = "";

    if (filtered.length === 0) {
      els.emptyState.hidden = false;
      const title = els.emptyState.querySelector(".empty-title");
      const desc = els.emptyState.querySelector(".empty-desc");
      if (total > 0 && q) {
        title.textContent = "Kein passender StudyHub";
        desc.innerHTML = `Für <strong>„${q.replace(/[<>&"]/g, "")}“</strong> wurde kein Kurs gefunden.`;
        els.emptySettingsBtn.hidden = true;
      } else {
        title.textContent = "Keine StudyHubs gefunden";
        desc.innerHTML = "Füge unter <strong>Suchpfade</strong> deinen Studium-Ordner oder einzelne Kurs-StudyHubs hinzu.";
        els.emptySettingsBtn.hidden = false;
      }
      return;
    }

    els.emptyState.hidden = true;

    const favorites = filtered.filter((h) => h.favorite);
    const groups = new Map();
    for (const hub of filtered) {
      if (!groups.has(hub.group)) {
        groups.set(hub.group, []);
      }
      groups.get(hub.group).push(hub);
    }

    const renderSection = (label, items) => {
      const section = document.createElement("section");
      const h2 = document.createElement("h2");
      h2.className = "hub-group-title";
      h2.textContent = label;
      const count = document.createElement("span");
      count.className = "hub-group-count";
      count.textContent = String(items.length);
      h2.appendChild(count);

      const grid = document.createElement("div");
      grid.className = "hub-grid";
      for (const item of items) {
        grid.appendChild(buildHubCard(item));
      }

      section.append(h2, grid);
      els.hubsContainer.appendChild(section);
    };

    if (favorites.length > 0) {
      renderSection("Favoriten", favorites);
    }

    const sortedGroups = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, "de"));
    for (const groupName of sortedGroups) {
      const items = groups.get(groupName).slice().sort((a, b) => {
        return readHubLiveState(a).displayTitle.localeCompare(readHubLiveState(b).displayTitle, "de");
      });
      renderSection(groupName, items);
    }
  }

  async function refreshHubs(notify) {
    try {
      const data = await api("/api/hubs");
      state.hubs = Array.isArray(data.hubs) ? data.hubs : [];
      renderHubs();
      if (notify) {
        showToast(`${state.hubs.length} StudyHubs gefunden`);
      }
    } catch (err) {
      showToast(`Scan fehlgeschlagen: ${err.message}`);
    }
  }

  function prepareHubMetaBeforeOpen(hub) {
    const metaKey = `studyhub::path::/hub/${hub.id}::meta`;
    const effectiveTheme = getEffectiveTheme();
    try {
      const raw = localStorage.getItem(metaKey);
      const meta = raw ? JSON.parse(raw) : null;
      if (meta && typeof meta === "object") {
        let changed = false;
        if (typeof meta.hubTitle === "string" && GENERIC_TITLES.has(meta.hubTitle.trim().toLowerCase())) {
          meta.hubTitle = hub.name;
          changed = true;
        }
        if (meta.theme !== effectiveTheme) {
          meta.theme = effectiveTheme;
          changed = true;
        }
        if (changed) {
          localStorage.setItem(metaKey, JSON.stringify(meta));
        }
      }
    } catch (_err) {
      // ignore storage errors
    }
  }

  async function openHub(hubId) {
    const hub = state.hubs.find((h) => h.id === hubId);
    if (!hub) return;
    prepareHubMetaBeforeOpen(hub);
    state.activeHub = hub;
    const live = readHubLiveState(hub);

    els.homeView.hidden = true;
    els.hubView.hidden = false;
    els.hubFrame.src = hub.url;

    api("/api/set-title", {
      method: "POST",
      body: JSON.stringify({ title: `StudyHub — ${live.displayTitle}` }),
    }).catch(() => {});

    api(`/api/hubs/${encodeURIComponent(hub.id)}/opened`, { method: "POST" })
      .then((res) => {
        if (res.lastOpened) hub.lastOpened = res.lastOpened;
      })
      .catch(() => {});
  }

  function backToHome() {
    if (frameThemeObserver) {
      frameThemeObserver.disconnect();
      frameThemeObserver = null;
    }
    state.activeHub = null;
    els.hubFrame.src = "about:blank";
    els.hubView.hidden = true;
    els.homeView.hidden = false;
    applyTheme(state.config.theme);
    renderHubs();
    api("/api/set-title", {
      method: "POST",
      body: JSON.stringify({ title: "StudyHub" }),
    }).catch(() => {});
  }

  function renderPathList(listEl, items, onRemove) {
    listEl.innerHTML = "";
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "path-empty";
      li.textContent = "Noch keine Ordner eingetragen.";
      listEl.appendChild(li);
      return;
    }
    items.forEach((path, idx) => {
      const li = document.createElement("li");
      li.className = "path-item";
      const code = document.createElement("code");
      code.textContent = path;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "path-remove";
      btn.textContent = "Entfernen";
      btn.addEventListener("click", () => onRemove(idx));
      li.append(code, btn);
      listEl.appendChild(li);
    });
  }

  function renderSettingsLists() {
    renderPathList(els.searchRootsList, state.draftConfig.searchRoots, (idx) => {
      state.draftConfig.searchRoots.splice(idx, 1);
      renderSettingsLists();
    });
    renderPathList(els.manualHubsList, state.draftConfig.manualHubs, (idx) => {
      state.draftConfig.manualHubs.splice(idx, 1);
      renderSettingsLists();
    });
  }

  async function openSettings() {
    try {
      const cfg = await api("/api/config");
      state.config = cfg;
    } catch (_err) {
      // use cached config
    }
    state.draftConfig = {
      ...state.config,
      searchRoots: state.config.searchRoots.slice(),
      manualHubs: state.config.manualHubs.slice(),
    };
    renderSettingsLists();
    els.settingsModal.hidden = false;
  }

  function closeSettings() {
    els.settingsModal.hidden = true;
    state.draftConfig = null;
  }

  async function browseAndAppend(targetKey) {
    try {
      const res = await api("/api/browse-folder", { method: "POST" });
      if (!res.path) return;
      const arr = state.draftConfig[targetKey];
      if (!arr.some((p) => p.toLowerCase() === res.path.toLowerCase())) {
        arr.push(res.path);
        renderSettingsLists();
      }
    } catch (err) {
      showToast(`Ordner-Dialog fehlgeschlagen: ${err.message}`);
    }
  }

  async function saveSettings() {
    try {
      const saved = await api("/api/config", {
        method: "POST",
        body: JSON.stringify(state.draftConfig),
      });
      state.config = saved;
      closeSettings();
      await refreshHubs(true);
    } catch (err) {
      showToast(`Speichern fehlgeschlagen: ${err.message}`);
    }
  }

  /* ========================================================================
     Create New StudyHub Modal
     ======================================================================== */

  let lastAutoTitle = "";
  let createBusy = false;

  function splitPathParts(rawPath) {
    return String(rawPath || "")
      .trim()
      .replace(/^"+|"+$/g, "")
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .filter(Boolean);
  }

  function computeCreateTargetPath() {
    const raw = els.createFolderInput.value.trim().replace(/^"+|"+$/g, "").replace(/[\\/]+$/, "");
    if (!raw) return "";
    const parts = splitPathParts(raw);
    const leaf = parts[parts.length - 1] || "";
    if (els.createSubfolderCheck.checked && leaf.toLowerCase() !== "studyhub") {
      return `${raw}\\StudyHub`;
    }
    return raw;
  }

  function refreshCreatePreview() {
    const target = computeCreateTargetPath();
    els.createTargetPreview.textContent = target || "–";
  }

  function suggestTitleFromFolder(folderPath) {
    const parts = splitPathParts(folderPath);
    if (!parts.length) return "";
    const leaf = parts[parts.length - 1];
    if (leaf.toLowerCase() === "studyhub" && parts.length >= 2) {
      return parts[parts.length - 2];
    }
    return leaf;
  }

  function showCreateError(msg) {
    if (!msg) {
      els.createError.hidden = true;
      els.createError.textContent = "";
      return;
    }
    els.createError.textContent = msg;
    els.createError.hidden = false;
  }

  function openCreateHubModal() {
    showCreateError("");
    els.createFolderInput.value = "";
    els.createTitleInput.value = "";
    els.createSubfolderCheck.checked = true;
    els.createOpenAfterCheck.checked = true;
    lastAutoTitle = "";
    createBusy = false;
    els.submitCreateBtn.disabled = false;
    els.submitCreateBtn.textContent = "StudyHub erstellen";
    refreshCreatePreview();
    els.createHubModal.hidden = false;
    setTimeout(() => els.browseCreateFolderBtn.focus(), 0);
  }

  function closeCreateHubModal() {
    if (createBusy) return;
    els.createHubModal.hidden = true;
  }

  async function browseCreateFolder() {
    try {
      const res = await api("/api/browse-folder", { method: "POST" });
      if (!res.path) return;
      els.createFolderInput.value = res.path;
      const parts = splitPathParts(res.path);
      const leaf = (parts[parts.length - 1] || "").toLowerCase();
      if (leaf === "studyhub") {
        els.createSubfolderCheck.checked = false;
      }
      const suggested = suggestTitleFromFolder(res.path);
      const currentTitle = els.createTitleInput.value.trim();
      if (suggested && (!currentTitle || currentTitle === lastAutoTitle)) {
        els.createTitleInput.value = suggested;
        lastAutoTitle = suggested;
      }
      showCreateError("");
      refreshCreatePreview();
    } catch (err) {
      showCreateError(`Ordner-Dialog fehlgeschlagen: ${err.message}`);
    }
  }

  async function submitCreateHub() {
    if (createBusy) return;
    const folder = els.createFolderInput.value.trim();
    const title = els.createTitleInput.value.trim();
    if (!folder) {
      showCreateError("Bitte wähle zuerst einen Zielordner aus.");
      return;
    }
    if (!title) {
      const suggested = suggestTitleFromFolder(folder);
      if (suggested) {
        els.createTitleInput.value = suggested;
      }
    }

    createBusy = true;
    showCreateError("");
    els.submitCreateBtn.disabled = true;
    els.submitCreateBtn.textContent = "Erstelle…";

    try {
      const res = await api("/api/hubs/create", {
        method: "POST",
        body: JSON.stringify({
          folder,
          title: els.createTitleInput.value.trim(),
          createSubfolder: els.createSubfolderCheck.checked,
        }),
      });
      createBusy = false;
      els.createHubModal.hidden = true;
      await refreshHubs(false);
      showToast(`StudyHub erstellt (${res.copiedFiles} Dateien)`);
      if (els.createOpenAfterCheck.checked && res.hub && res.hub.id) {
        openHub(res.hub.id);
      }
    } catch (err) {
      showCreateError(err.message);
    } finally {
      createBusy = false;
      els.submitCreateBtn.disabled = false;
      els.submitCreateBtn.textContent = "StudyHub erstellen";
    }
  }

  /* ========================================================================
     Update All StudyHubs Modal
     ======================================================================== */

  let updateBusy = false;

  function renderUpdateResult(data) {
    const ok = Boolean(data && data.ok);
    const dryRun = Boolean(data && data.dryRun);
    const totalFiles = Number(data && data.totalFiles) || 0;
    const hubs = Array.isArray(data && data.hubs) ? data.hubs : [];

    els.updateSummaryBanner.className = "update-banner";
    if (!ok) {
      els.updateSummaryBanner.classList.add("is-error");
    } else if (dryRun && totalFiles > 0) {
      els.updateSummaryBanner.classList.add("is-pending");
    } else {
      els.updateSummaryBanner.classList.add("is-ok");
    }
    els.updateSummaryBanner.textContent = (data && data.summary) || "Fertig.";

    els.updateHubList.innerHTML = "";
    for (const h of hubs) {
      const card = document.createElement("div");
      card.className = "update-hub-card";

      const head = document.createElement("div");
      head.className = "update-hub-head";

      const name = document.createElement("span");
      name.className = "update-hub-name";
      name.textContent = h.name || h.path;

      const changes = Array.isArray(h.changes) ? h.changes : [];
      const badge = document.createElement("span");
      badge.className = `update-hub-badge ${changes.length > 0 ? "is-update" : "is-ok"}`;
      if (changes.length === 0) {
        badge.textContent = "Aktuell";
      } else if (dryRun) {
        badge.textContent = `${changes.length} ${changes.length === 1 ? "Änderung" : "Änderungen"}`;
      } else {
        badge.textContent = `${changes.length} aktualisiert`;
      }

      head.append(name, badge);
      card.appendChild(head);

      const pathEl = document.createElement("div");
      pathEl.className = "update-hub-path";
      pathEl.textContent = h.path;
      card.appendChild(pathEl);

      if (changes.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "update-change-list";
        for (const c of changes) {
          const li = document.createElement("li");
          const tag = document.createElement("span");
          tag.className = "update-change-tag";
          tag.textContent = c.status;
          const fileSpan = document.createElement("span");
          fileSpan.textContent = c.path;
          li.append(tag, fileSpan);
          ul.appendChild(li);
        }
        card.appendChild(ul);
      }

      els.updateHubList.appendChild(card);
    }

    const raw = (data && data.rawOutput) || "";
    if (raw) {
      els.updateRawOutput.textContent = raw;
      els.updateLogDetails.hidden = false;
    } else {
      els.updateLogDetails.hidden = true;
    }

    els.applyUpdatesBtn.disabled = !(ok && dryRun && totalFiles > 0);
  }

  async function runHubUpdate(dryRun) {
    if (updateBusy) return;
    updateBusy = true;
    els.recheckUpdatesBtn.disabled = true;
    els.applyUpdatesBtn.disabled = true;
    els.closeUpdateBtn.disabled = true;
    els.closeUpdateFooterBtn.disabled = true;
    els.updateSummaryBanner.className = "update-banner";
    els.updateSummaryBanner.textContent = dryRun
      ? "Prüfe alle StudyHubs…"
      : "Aktualisiere alle StudyHubs…";
    if (dryRun) {
      els.updateHubList.innerHTML = "";
      els.updateLogDetails.hidden = true;
      els.updateLogDetails.open = false;
    }

    try {
      const res = await api("/api/hubs/update", {
        method: "POST",
        body: JSON.stringify({ dryRun }),
      });
      renderUpdateResult(res);
      if (!dryRun) {
        await refreshHubs(false);
        showToast(res.summary || "StudyHubs aktualisiert");
      }
    } catch (err) {
      els.updateSummaryBanner.className = "update-banner is-error";
      els.updateSummaryBanner.textContent = `Fehler: ${err.message}`;
    } finally {
      updateBusy = false;
      els.recheckUpdatesBtn.disabled = false;
      els.closeUpdateBtn.disabled = false;
      els.closeUpdateFooterBtn.disabled = false;
    }
  }

  function openUpdateHubsModal() {
    els.updateHubsModal.hidden = false;
    runHubUpdate(true);
  }

  function closeUpdateHubsModal() {
    if (updateBusy) return;
    els.updateHubsModal.hidden = true;
  }

  async function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next = current === "dark" ? "light" : "dark";
    state.config.theme = next;
    applyTheme(next);
    api("/api/config", {
      method: "POST",
      body: JSON.stringify({ theme: next }),
    }).catch(() => {});
  }

  // Event bindings
  els.searchInput.addEventListener("input", (e) => {
    state.query = e.target.value;
    renderHubs();
  });

  els.newHubBtn.addEventListener("click", openCreateHubModal);
  els.emptyNewHubBtn.addEventListener("click", openCreateHubModal);
  els.updateHubsBtn.addEventListener("click", openUpdateHubsModal);
  els.rescanBtn.addEventListener("click", () => refreshHubs(true));
  els.settingsBtn.addEventListener("click", openSettings);
  els.emptySettingsBtn.addEventListener("click", openSettings);
  els.themeToggleBtn.addEventListener("click", toggleTheme);

  els.closeCreateBtn.addEventListener("click", closeCreateHubModal);
  els.cancelCreateBtn.addEventListener("click", closeCreateHubModal);
  els.browseCreateFolderBtn.addEventListener("click", browseCreateFolder);
  els.createFolderInput.addEventListener("input", () => {
    showCreateError("");
    refreshCreatePreview();
  });
  els.createSubfolderCheck.addEventListener("change", refreshCreatePreview);
  els.submitCreateBtn.addEventListener("click", submitCreateHub);
  els.createHubModal.addEventListener("click", (e) => {
    if (e.target === els.createHubModal) closeCreateHubModal();
  });

  els.closeUpdateBtn.addEventListener("click", closeUpdateHubsModal);
  els.closeUpdateFooterBtn.addEventListener("click", closeUpdateHubsModal);
  els.recheckUpdatesBtn.addEventListener("click", () => runHubUpdate(true));
  els.applyUpdatesBtn.addEventListener("click", () => runHubUpdate(false));
  els.updateHubsModal.addEventListener("click", (e) => {
    if (e.target === els.updateHubsModal) closeUpdateHubsModal();
  });

  els.backHomeBtn.addEventListener("click", backToHome);
  els.hubFrame.addEventListener("load", () => {
    if (state.activeHub && els.hubFrame.src !== "about:blank") {
      attachFrameThemeSync();
    }
  });
  els.reloadHubBtn.addEventListener("click", () => {
    if (state.activeHub) {
      els.hubFrame.src = state.activeHub.url;
    }
  });
  els.openBrowserBtn.addEventListener("click", async () => {
    if (!state.activeHub) return;
    try {
      await api(`/api/hubs/${encodeURIComponent(state.activeHub.id)}/open-browser`, { method: "POST" });
      showToast("Im Browser geöffnet");
    } catch (err) {
      showToast(`Fehler: ${err.message}`);
    }
  });
  els.openFolderBtn.addEventListener("click", async () => {
    if (!state.activeHub) return;
    try {
      await api(`/api/hubs/${encodeURIComponent(state.activeHub.id)}/open-folder`, { method: "POST" });
    } catch (err) {
      showToast(`Fehler: ${err.message}`);
    }
  });

  els.closeSettingsBtn.addEventListener("click", closeSettings);
  els.cancelSettingsBtn.addEventListener("click", closeSettings);
  els.saveSettingsBtn.addEventListener("click", saveSettings);
  els.addRootBtn.addEventListener("click", () => browseAndAppend("searchRoots"));
  els.addManualHubBtn.addEventListener("click", () => browseAndAppend("manualHubs"));
  els.settingsModal.addEventListener("click", (e) => {
    if (e.target === els.settingsModal) closeSettings();
  });

  prefersDark.addEventListener("change", () => {
    if (state.config.theme === "auto") applyTheme("auto");
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !els.homeView.hidden) {
      e.preventDefault();
      els.searchInput.focus();
      els.searchInput.select();
    } else if (e.altKey && e.key === "Home" && !els.hubView.hidden) {
      e.preventDefault();
      backToHome();
    } else if (e.key === "Escape") {
      if (!els.settingsModal.hidden) closeSettings();
      else if (!els.createHubModal.hidden) closeCreateHubModal();
      else if (!els.updateHubsModal.hidden) closeUpdateHubsModal();
    }
  });

  async function init() {
    applyTheme("auto");
    try {
      state.config = await api("/api/config");
      applyTheme(state.config.theme);
    } catch (_err) {
      // ignore initial config load error
    }
    await refreshHubs(false);
  }

  init();
})();
