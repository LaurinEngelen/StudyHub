"""Discovery, Parsing und Konfiguration für den zentralen StudyHub-Client."""
from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_SEARCH_ROOTS = [
    r"C:\Users\lauri\Meine Ablage\Privat\Bildungsweg\Studium",
]

GENERIC_TITLES = {"mein studyhub", "mein lernhub", "studyhub", "lernhub"}
GENERIC_DIR_NAMES = {"studyhub", "lernhub"}
PRUNED_DIR_NAMES = {
    ".git",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "assets",
    "pages",
    "tools",
}

CONFIG_PATH = Path(os.environ.get("APPDATA", str(Path.home()))) / "StudyHubClient" / "config.json"


def default_config() -> dict[str, Any]:
    return {
        "searchRoots": list(DEFAULT_SEARCH_ROOTS),
        "manualHubs": [],
        "favorites": [],
        "lastOpened": {},
        "theme": "auto",
    }


def _normalize_path_list(items: Any) -> list[str]:
    if not isinstance(items, list):
        return []
    seen: set[str] = set()
    result: list[str] = []
    for raw in items:
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip().strip('"')
        if not cleaned:
            continue
        key = os.path.normcase(os.path.normpath(cleaned))
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result


def load_config(config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    base = default_config()
    if not config_path.is_file():
        return base
    try:
        loaded = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return base
    if not isinstance(loaded, dict):
        return base

    theme = loaded.get("theme")
    if theme not in {"auto", "light", "dark"}:
        theme = "auto"

    last_opened = loaded.get("lastOpened")
    if not isinstance(last_opened, dict):
        last_opened = {}

    favorites = loaded.get("favorites")
    if not isinstance(favorites, list):
        favorites = []

    return {
        "searchRoots": _normalize_path_list(loaded.get("searchRoots", base["searchRoots"])),
        "manualHubs": _normalize_path_list(loaded.get("manualHubs", [])),
        "favorites": [str(x) for x in favorites if isinstance(x, str)],
        "lastOpened": {
            str(k): str(v)
            for k, v in last_opened.items()
            if isinstance(k, str) and isinstance(v, str)
        },
        "theme": theme,
    }


def save_config(cfg: dict[str, Any], config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    normalized = {
        "searchRoots": _normalize_path_list(cfg.get("searchRoots", [])),
        "manualHubs": _normalize_path_list(cfg.get("manualHubs", [])),
        "favorites": list(dict.fromkeys(str(x) for x in cfg.get("favorites", []) if isinstance(x, str))),
        "lastOpened": {
            str(k): str(v)
            for k, v in (cfg.get("lastOpened") or {}).items()
            if isinstance(k, str) and isinstance(v, str)
        },
        "theme": cfg.get("theme") if cfg.get("theme") in {"auto", "light", "dark"} else "auto",
    }
    config_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = config_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(config_path)
    return normalized


def _slugify(text: str) -> str:
    replacements = {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
        "Ä": "ae",
        "Ö": "oe",
        "Ü": "ue",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return slug[:48] or "studyhub"


def make_hub_id(hub_dir: Path) -> str:
    resolved = str(hub_dir.resolve()).lower()
    digest = hashlib.sha1(resolved.encode("utf-8")).hexdigest()[:8]
    label = hub_dir.parent.name if hub_dir.name.lower() in GENERIC_DIR_NAMES and hub_dir.parent.name else hub_dir.name
    return f"{_slugify(label)}-{digest}"


def _extract_tabs_block(text: str) -> str:
    match = re.search(r"\btabs\s*:\s*\[", text)
    if not match:
        return ""
    start = match.end() - 1
    depth = 0
    in_str: str | None = None
    escaped = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if in_str:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == in_str:
                in_str = None
            continue
        if ch in {"'", '"'}:
            in_str = ch
        elif ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                return text[start : idx + 1]
    return text[start:]


def _strip_js_comments(text: str) -> str:
    # Entfernt /* ... */ und // ... Kommentare außerhalb von Strings.
    pattern = re.compile(
        r"('(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\")|(/\*[\s\S]*?\*/|//[^\r\n]*)"
    )
    return pattern.sub(lambda m: m.group(1) if m.group(1) is not None else "", text)


def parse_hub_config(config_js_path: Path) -> dict[str, Any]:
    result: dict[str, Any] = {
        "title": None,
        "hubId": None,
        "tabCount": 0,
        "configKind": None,
    }
    try:
        raw = config_js_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return result

    if "STUDYHUB_CONFIG" in raw:
        result["configKind"] = "studyhub"
    elif "LERNHUB_CONFIG" in raw:
        result["configKind"] = "lernhub"

    cleaned = _strip_js_comments(raw)

    # Titel nur auf Top-Level vor tabs: oder generell erstes title:
    before_tabs = cleaned.split("tabs", 1)[0] if "tabs" in cleaned else cleaned
    title_match = re.search(r"""\btitle\s*:\s*(['"])((?:\\.|(?!\1).)*)\1""", before_tabs)
    if not title_match:
        title_match = re.search(r"""\btitle\s*:\s*(['"])((?:\\.|(?!\1).)*)\1""", cleaned)
    if title_match:
        result["title"] = title_match.group(2).strip()

    hub_id_match = re.search(r"""\bhubId\s*:\s*(['"])((?:\\.|(?!\1).)*)\1""", cleaned)
    if hub_id_match:
        result["hubId"] = hub_id_match.group(2).strip()

    tabs_block = _extract_tabs_block(cleaned)
    if tabs_block:
        obj_matches = re.findall(r"\{[^{}]*\}", tabs_block)
        count = sum(1 for obj in obj_matches if re.search(r"\b(?:src|id)\s*:", obj))
        result["tabCount"] = count

    return result


def _is_studyhub_dir(directory: Path) -> bool:
    return (directory / "hub.config.js").is_file() and (directory / "index.html").is_file()


def _infer_display_name(hub_dir: Path, config_title: str | None) -> str:
    if config_title and config_title.strip() and config_title.strip().lower() not in GENERIC_TITLES:
        return config_title.strip()
    if hub_dir.name.lower() in GENERIC_DIR_NAMES and hub_dir.parent.name:
        return hub_dir.parent.name
    return hub_dir.name


def _infer_group(hub_dir: Path, search_roots: list[Path]) -> str:
    resolved = hub_dir.resolve()
    is_generic = hub_dir.name.lower() in GENERIC_DIR_NAMES

    for root in search_roots:
        try:
            rel = resolved.relative_to(root.resolve())
        except ValueError:
            continue
        parts = rel.parts
        if is_generic and len(parts) >= 3:
            # z. B. Semester 7 / Cloud-native AI / StudyHub -> "Semester 7"
            return parts[-3]
        if not is_generic and len(parts) >= 2:
            return parts[-2]
        if len(parts) >= 1 and is_generic and hub_dir.parent.parent.name:
            return hub_dir.parent.parent.name

    if is_generic and hub_dir.parent != hub_dir and hub_dir.parent.parent != hub_dir.parent:
        return hub_dir.parent.parent.name or "Weitere"
    return "Weitere"


def _inspect_hub(
    hub_dir: Path,
    search_roots: list[Path],
    favorites: set[str],
    last_opened: dict[str, str],
) -> dict[str, Any]:
    config_path = hub_dir / "hub.config.js"
    parsed = parse_hub_config(config_path)
    config_title = parsed.get("title")
    name = _infer_display_name(hub_dir, config_title)
    group = _infer_group(hub_dir, search_roots)
    hub_id = make_hub_id(hub_dir)

    latest_ts = 0.0
    for candidate in (config_path, hub_dir / "index.html"):
        try:
            latest_ts = max(latest_ts, candidate.stat().st_mtime)
        except OSError:
            pass

    pages_count = 0
    pages_dir = hub_dir / "pages"
    if pages_dir.is_dir():
        try:
            for entry in pages_dir.rglob("*"):
                if not entry.is_file():
                    continue
                if entry.suffix.lower() in {".html", ".htm"} and not entry.name.startswith("_"):
                    pages_count += 1
                    try:
                        latest_ts = max(latest_ts, entry.stat().st_mtime)
                    except OSError:
                        pass
        except OSError:
            pass

    page_count = max(pages_count, int(parsed.get("tabCount") or 0))
    last_modified_iso = (
        datetime.fromtimestamp(latest_ts, tz=timezone.utc).astimezone().isoformat(timespec="seconds")
        if latest_ts > 0
        else None
    )

    return {
        "id": hub_id,
        "name": name,
        "configTitle": config_title or "",
        "group": group,
        "path": str(hub_dir.resolve()),
        "pageCount": page_count,
        "lastModified": last_modified_iso,
        "lastModifiedTs": latest_ts,
        "favorite": hub_id in favorites,
        "lastOpened": last_opened.get(hub_id),
        "url": f"/hub/{hub_id}/index.html",
    }


def discover_hubs(cfg: dict[str, Any], exclude_dirs: set[Path] | None = None) -> list[dict[str, Any]]:
    excluded = {str(p.resolve()).lower() for p in (exclude_dirs or set())}
    search_roots = [Path(r) for r in cfg.get("searchRoots", []) if isinstance(r, str) and r.strip()]
    manual_hubs = [Path(r) for r in cfg.get("manualHubs", []) if isinstance(r, str) and r.strip()]
    favorites = set(cfg.get("favorites", []))
    last_opened = cfg.get("lastOpened", {})

    found_paths: dict[str, Path] = {}

    for root in search_roots:
        if not root.is_dir():
            continue
        try:
            for current_root, dirs, files in os.walk(root):
                current_path = Path(current_root)
                # Prune irrelevante oder sehr große Ordner
                dirs[:] = [
                    d
                    for d in dirs
                    if d.lower() not in PRUNED_DIR_NAMES and not d.startswith(".")
                ]

                if "hub.config.js" in files and "index.html" in files:
                    resolved = current_path.resolve()
                    key = str(resolved).lower()
                    if key not in excluded:
                        found_paths[key] = resolved
                    # Nicht weiter innerhalb eines StudyHubs suchen
                    dirs[:] = []
        except OSError:
            continue

    for manual in manual_hubs:
        if manual.is_dir() and _is_studyhub_dir(manual):
            resolved = manual.resolve()
            found_paths[str(resolved).lower()] = resolved

    hubs = [
        _inspect_hub(path, search_roots, favorites, last_opened)
        for path in found_paths.values()
    ]
    hubs.sort(key=lambda h: (not h["favorite"], h["group"].lower(), h["name"].lower()))
    return hubs
