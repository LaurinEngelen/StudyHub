"""Operationen zum Erstellen neuer StudyHubs und Ausführen von Framework-Updates."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

FRAMEWORK_FILES = [
    "index.html",
    "assets/hub.css",
    "assets/hub-progress.css",
    "assets/hub-progress.js",
    "assets/hub-editor.css",
    "assets/hub-editor.js",
    "assets/studyhub-editor-agent.js",
    "assets/hub.js",
    "assets/hub-storage.js",
    "assets/hub-modules.js",
    "AGENT_LERNSEITEN.md",
    "tools/editor_einbinden.py",
    "pages/_vorlage.html",
    "pages/_mindmap.html",
    "pages/_dokumente.html",
    "pages/_plot-vergleich.html",
    "pages/_page-editor.html",
    "pages/_abfrage-trainer.html",
]

HUB_CONFIG_TEMPLATE = """/**
 * StudyHub-Konfiguration (Standardwerte für diesen Kurs-Ordner)
 * -------------------------------------------------------------
 * Diese Datei definiert den Namen des StudyHubs, das Standard-Theme
 * und die fest im Projektordner hinterlegten Lern-HTMLs.
 */
window.STUDYHUB_CONFIG = {
  hubId: "auto",
  title: __TITLE_JSON__,
  defaultTheme: "auto",
  tabs: []
};
"""


def _is_relative_to(child: Path, parent: Path) -> bool:
    try:
        return child.resolve().is_relative_to(parent.resolve())
    except (OSError, ValueError):
        return False


def create_studyhub(
    master_root: Path,
    base_dir_str: str,
    title: str,
    create_subfolder: bool = True,
    search_roots: list[str] | None = None,
) -> dict[str, Any]:
    cleaned_dir = str(base_dir_str or "").strip().strip('"')
    if not cleaned_dir:
        raise ValueError("Bitte einen Zielordner angeben.")

    base_dir = Path(cleaned_dir).expanduser()
    if not base_dir.anchor:
        raise ValueError("Bitte einen vollständigen Ordnerpfad angeben.")

    anchor_path = Path(base_dir.anchor)
    if not anchor_path.exists():
        raise ValueError(f"Laufwerk oder Basisordner existiert nicht: {anchor_path}")

    if create_subfolder and base_dir.name.lower() != "studyhub":
        target_dir = base_dir / "StudyHub"
    else:
        target_dir = base_dir

    master_resolved = master_root.resolve()
    target_resolved = target_dir.resolve()
    if target_resolved == master_resolved or _is_relative_to(target_resolved, master_resolved):
        raise ValueError("Ein neues StudyHub darf nicht im Master-Vorlagenordner erstellt werden.")

    if (target_dir / "hub.config.js").exists() or (target_dir / "index.html").exists():
        raise FileExistsError(f"In diesem Ordner existiert bereits ein StudyHub: {target_resolved}")

    # Vor dem Anlegen prüfen, dass alle Master-Framework-Dateien vorhanden sind
    for rel in FRAMEWORK_FILES:
        src = master_root / rel
        if not src.is_file():
            raise FileNotFoundError(f"Master-Datei fehlt: {src}")

    clean_title = str(title or "").strip()
    if not clean_title:
        clean_title = (
            target_dir.parent.name
            if target_dir.name.lower() == "studyhub" and target_dir.parent.name
            else target_dir.name
        ) or "Mein StudyHub"

    target_dir.mkdir(parents=True, exist_ok=True)
    copied_files = 0

    for rel in FRAMEWORK_FILES:
        src = master_root / rel
        dst = target_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied_files += 1

    vendor_src = master_root / "assets" / "vendor"
    if vendor_src.is_dir():
        for src in sorted(vendor_src.rglob("*")):
            if not src.is_file():
                continue
            rel_vendor = src.relative_to(master_root)
            dst = target_dir / rel_vendor
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            copied_files += 1

    pages_dir = target_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    search_index_path = pages_dir / "search-index.js"
    search_index_path.write_text(
        "// Automatisch gepflegter Offline-Suchindex fuer Seiten in pages/\nwindow.STUDYHUB_SEARCH_INDEX = {};\n",
        encoding="utf-8",
        newline="\n",
    )
    copied_files += 1

    config_content = HUB_CONFIG_TEMPLATE.replace(
        "__TITLE_JSON__", json.dumps(clean_title, ensure_ascii=False)
    )
    (target_dir / "hub.config.js").write_text(config_content, encoding="utf-8", newline="\n")
    copied_files += 1

    inside_search_root = False
    for raw_root in (search_roots or []):
        if not isinstance(raw_root, str) or not raw_root.strip():
            continue
        root_path = Path(raw_root)
        if root_path.is_dir() and _is_relative_to(target_resolved, root_path):
            inside_search_root = True
            break

    return {
        "path": str(target_resolved),
        "title": clean_title,
        "needsManualEntry": not inside_search_root,
        "copiedFiles": copied_files,
    }


def _ps_single_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _infer_hub_name(hub_path: str, name_by_path: dict[str, str]) -> str:
    key = os.path.normcase(os.path.normpath(hub_path))
    if key in name_by_path:
        return name_by_path[key]
    p = Path(hub_path)
    if p.name.lower() in {"studyhub", "lernhub"} and p.parent.name:
        return p.parent.name
    return p.name or hub_path


def _parse_update_output(
    stdout: str,
    known_hubs: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], str, int, int]:
    name_by_path: dict[str, str] = {}
    for h in (known_hubs or []):
        p = h.get("path")
        n = h.get("name")
        if isinstance(p, str) and isinstance(n, str):
            name_by_path[os.path.normcase(os.path.normpath(p))] = n

    hubs: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    summary = ""

    for raw_line in stdout.splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            continue

        m_ok = re.match(r"^\[OK\]\s+(.+)$", stripped)
        if m_ok:
            path = m_ok.group(1).strip()
            current = {
                "path": path,
                "name": _infer_hub_name(path, name_by_path),
                "status": "ok",
                "changes": [],
            }
            hubs.append(current)
            continue

        m_upd = re.match(r"^\[UPDATE\]\s+(.+)$", stripped)
        if m_upd:
            path = m_upd.group(1).strip()
            current = {
                "path": path,
                "name": _infer_hub_name(path, name_by_path),
                "status": "update",
                "changes": [],
            }
            hubs.append(current)
            continue

        m_chg = re.match(r"^-\s*\[([^\]]+)\]\s+(.+)$", stripped)
        if m_chg and current is not None:
            current["changes"].append(
                {
                    "status": m_chg.group(1).strip(),
                    "path": m_chg.group(2).strip(),
                }
            )
            continue

        if (
            stripped.startswith("Alle StudyHubs sind bereits")
            or stripped.startswith("DryRun aktiv:")
            or stripped.startswith("Fertig:")
            or stripped.startswith("Keine Ziel-StudyHubs")
        ):
            summary = stripped

    total_files = sum(len(h["changes"]) for h in hubs)
    updated_hub_count = sum(1 for h in hubs if h["changes"])
    if not summary:
        if total_files == 0:
            summary = "Alle StudyHubs sind bereits auf dem neuesten Stand."
        else:
            summary = f"{total_files} Datei(en) in {updated_hub_count} StudyHub(s)."
    return hubs, summary, total_files, updated_hub_count


def run_update_hubs(
    master_root: Path,
    roots: list[str],
    dry_run: bool = True,
    known_hubs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    script = master_root / "update-hubs.ps1"
    if not script.is_file():
        return {
            "ok": False,
            "dryRun": dry_run,
            "summary": f"Updater-Skript nicht gefunden: {script}",
            "hubs": [],
            "totalFiles": 0,
            "updatedHubCount": 0,
            "exitCode": -1,
            "rawOutput": "",
        }

    seen: set[str] = set()
    valid_roots: list[str] = []
    for raw in roots:
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip().strip('"')
        if not cleaned or not Path(cleaned).is_dir():
            continue
        key = os.path.normcase(os.path.normpath(cleaned))
        if key not in seen:
            seen.add(key)
            valid_roots.append(cleaned)

    if not valid_roots:
        return {
            "ok": True,
            "dryRun": dry_run,
            "summary": "Keine gültigen Suchordner konfiguriert.",
            "hubs": [],
            "totalFiles": 0,
            "updatedHubCount": 0,
            "exitCode": 0,
            "rawOutput": "",
        }

    roots_expr = "@(" + ", ".join(_ps_single_quote(r) for r in valid_roots) + ")"
    mode_flag = "-DryRun" if dry_run else "-Force"
    ps_cmd = (
        "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
        f"& {_ps_single_quote(str(script))} -SearchRoots {roots_expr} {mode_flag}"
    )

    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_cmd],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
            creationflags=creation_flags,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return {
            "ok": False,
            "dryRun": dry_run,
            "summary": f"Update-Aufruf fehlgeschlagen: {exc}",
            "hubs": [],
            "totalFiles": 0,
            "updatedHubCount": 0,
            "exitCode": -1,
            "rawOutput": str(exc),
        }

    stdout = proc.stdout or ""
    stderr = proc.stderr or ""
    combined = stdout.strip()
    if stderr.strip():
        combined = (combined + "\n\n" + stderr.strip()).strip()

    hubs, summary, total_files, updated_hub_count = _parse_update_output(stdout, known_hubs)
    ok = proc.returncode == 0
    if not ok and not summary:
        summary = f"Update mit Fehlercode {proc.returncode} beendet."

    return {
        "ok": ok,
        "dryRun": dry_run,
        "summary": summary,
        "hubs": hubs,
        "totalFiles": total_files,
        "updatedHubCount": updated_hub_count,
        "exitCode": proc.returncode,
        "rawOutput": combined,
    }
