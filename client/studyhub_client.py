"""Zentraler lokaler StudyHub-Desktop-Client (pywebview + lokaler HTTP-Server)."""
from __future__ import annotations

import argparse
import ctypes
import json
import mimetypes
import os
import re
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

CLIENT_DIR = Path(__file__).resolve().parent
MASTER_ROOT = CLIENT_DIR.parent
UI_DIR = CLIENT_DIR / "ui"
ICON_PATH = CLIENT_DIR / "assets" / "studyhub.ico"
STORAGE_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "StudyHubClient" / "webview"

HOST = "127.0.0.1"
DEFAULT_PORT = 47821

if str(CLIENT_DIR) not in sys.path:
    sys.path.insert(0, str(CLIENT_DIR))

from hub_discovery import discover_hubs, load_config, save_config
from hub_ops import create_studyhub, run_update_hubs
from icon_gen import ensure_icon

# Verlässliche MIME-Types auch unter Windows-Registry-Eigenheiten
mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("application/javascript; charset=utf-8", ".mjs")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("text/html; charset=utf-8", ".html")
mimetypes.add_type("text/html; charset=utf-8", ".htm")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("font/woff", ".woff")
mimetypes.add_type("font/ttf", ".ttf")
mimetypes.add_type("application/json; charset=utf-8", ".json")
mimetypes.add_type("text/markdown; charset=utf-8", ".md")


def _guess_mime(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    explicit = {
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".ico": "image/x-icon",
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".ttf": "font/ttf",
        ".otf": "font/otf",
        ".pdf": "application/pdf",
        ".txt": "text/plain; charset=utf-8",
        ".md": "text/markdown; charset=utf-8",
        ".csv": "text/csv; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
    }
    if ext in explicit:
        return explicit[ext]
    guessed, _ = mimetypes.guess_type(str(file_path))
    return guessed or "application/octet-stream"


def _is_safe_subpath(base: Path, target: Path) -> bool:
    try:
        return target.resolve().is_relative_to(base.resolve())
    except (OSError, ValueError):
        return False


def _build_hub_config_response(hub_dir: Path, hub_info: dict[str, Any], client_theme: str = "auto") -> bytes:
    """Liefert hub.config.js mit Kursnamen-Fallback, Client-Theme und ohne Vorlagen-/tote Tabs."""
    config_path = hub_dir / "hub.config.js"
    raw = config_path.read_text(encoding="utf-8", errors="replace")

    # Vorhandene HTML-Dateien im Hub prüfen, damit fehlende Vorlagen-Tabs nicht als Fehler-Tabs laden
    missing_srcs: dict[str, int] = {}
    for m in re.finditer(r"""\bsrc\s*:\s*(['"])([^'"]+)\1""", raw):
        rel = m.group(2).strip()
        if not rel or "://" in rel:
            continue
        candidate = hub_dir / rel
        if not (_is_safe_subpath(hub_dir, candidate) and candidate.is_file()):
            missing_srcs[rel] = 1

    course_name_json = json.dumps(str(hub_info.get("name") or "Mein StudyHub"), ensure_ascii=False)
    hub_id_json = json.dumps(str(hub_info.get("id") or ""), ensure_ascii=False)
    theme_json = json.dumps(client_theme if client_theme in {"light", "dark"} else "auto")
    missing_json = json.dumps(missing_srcs, ensure_ascii=False)
    patch = (
        "\n;(function(){\n"
        f"  var hid = {hub_id_json};\n"
        "  if (hid) {\n"
        "    window.__STUDYHUB_CLIENT_API__ = {\n"
        "      hubId: hid,\n"
        "      savePageUrl: '/api/hubs/' + encodeURIComponent(hid) + '/save-page'\n"
        "    };\n"
        "  }\n"
        "  var cfg = window.STUDYHUB_CONFIG || window.LERNHUB_CONFIG;\n"
        "  if (!cfg || typeof cfg !== 'object') return;\n"
        "  var generic = {'mein studyhub':1,'mein lernhub':1,'studyhub':1,'lernhub':1};\n"
        "  var t = typeof cfg.title === 'string' ? cfg.title.trim().toLowerCase() : '';\n"
        f"  if (!t || generic[t]) cfg.title = {course_name_json};\n"
        f"  var ct = {theme_json};\n"
        "  if (ct === 'light' || ct === 'dark') cfg.defaultTheme = ct;\n"
        "  if (Array.isArray(cfg.tabs)) {\n"
        "    var skipIds = {'willkommen':1,'lernkarten':1};\n"
        "    var skipSrcs = {'pages/willkommen.html':1,'pages/beispiel-lernkarten.html':1};\n"
        f"    var missing = {missing_json};\n"
        "    cfg.tabs = cfg.tabs.filter(function(tab){\n"
        "      if (!tab || typeof tab !== 'object') return false;\n"
        "      var id = tab.id ? String(tab.id).trim().toLowerCase() : '';\n"
        "      var src = tab.src ? String(tab.src).trim() : '';\n"
        "      if (skipIds[id] || skipSrcs[src] || missing[src]) return false;\n"
        "      return true;\n"
        "    });\n"
        "  }\n"
        "})();\n"
    )
    return (raw + patch).encode("utf-8")


class AppState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.config = load_config()
        self.hub_map: dict[str, Path] = {}
        self.hub_info_map: dict[str, dict[str, Any]] = {}
        self.hubs: list[dict[str, Any]] = []
        self.window: Any = None
        self.rescan()

    def rescan(self) -> list[dict[str, Any]]:
        with self.lock:
            hubs = discover_hubs(self.config, exclude_dirs={MASTER_ROOT})
            self.hubs = hubs
            self.hub_map = {h["id"]: Path(h["path"]) for h in hubs}
            self.hub_info_map = {h["id"]: h for h in hubs}
            return hubs

    def get_hub_dir(self, hub_id: str) -> Path | None:
        with self.lock:
            return self.hub_map.get(hub_id)

    def get_hub_info(self, hub_id: str) -> dict[str, Any] | None:
        with self.lock:
            return self.hub_info_map.get(hub_id)

    def get_config(self) -> dict[str, Any]:
        with self.lock:
            return dict(self.config)

    def update_config(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            merged = dict(self.config)
            for key in ("searchRoots", "manualHubs", "favorites", "lastOpened", "theme"):
                if key in patch:
                    merged[key] = patch[key]
            self.config = save_config(merged)
            return dict(self.config)

    def mark_opened(self, hub_id: str) -> str:
        ts = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
        with self.lock:
            last_opened = dict(self.config.get("lastOpened") or {})
            last_opened[hub_id] = ts
            self.config = save_config({**self.config, "lastOpened": last_opened})
        return ts

    def set_favorite(self, hub_id: str, favorite: bool) -> bool:
        with self.lock:
            favs = list(self.config.get("favorites") or [])
            if favorite and hub_id not in favs:
                favs.append(hub_id)
            elif not favorite and hub_id in favs:
                favs = [f for f in favs if f != hub_id]
            self.config = save_config({**self.config, "favorites": favs})
        return favorite


def _focus_window(window: Any) -> None:
    if window is None:
        return
    try:
        window.restore()
    except Exception:
        pass
    try:
        window.show()
    except Exception:
        pass
    try:
        # Win32 Bring-to-Front über Fenstertitel
        user32 = ctypes.windll.user32
        hwnd = None
        if hasattr(window, "native") and getattr(window.native, "Handle", None) is not None:
            hwnd = int(window.native.Handle.ToInt64())
        if hwnd:
            SW_RESTORE = 9
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, SW_RESTORE)
            user32.SetForegroundWindow(hwnd)
    except Exception:
        pass


def make_handler(state: AppState):
    class StudyHubHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_file(self, base_dir: Path, target: Path) -> None:
            if not _is_safe_subpath(base_dir, target):
                self._send_json({"error": "Forbidden"}, status=HTTPStatus.FORBIDDEN)
                return
            resolved = target.resolve()
            if resolved.is_dir():
                resolved = resolved / "index.html"
            if not resolved.is_file():
                self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)
                return
            try:
                data = resolved.read_bytes()
            except OSError as exc:
                self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                return
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", _guess_mime(resolved))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(data)

        def _read_json_body(self) -> dict[str, Any]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return {}
            if length <= 0:
                return {}
            raw = self.rfile.read(min(length, 15 * 1024 * 1024))
            try:
                data = json.loads(raw.decode("utf-8"))
                return data if isinstance(data, dict) else {}
            except (UnicodeDecodeError, ValueError):
                return {}

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path

            if path == "/api/ping":
                self._send_json({"app": "studyhub-client", "ok": True})
                return

            if path == "/api/hubs":
                hubs = state.rescan()
                self._send_json({"hubs": hubs})
                return

            if path == "/api/config":
                self._send_json(state.get_config())
                return

            if path in {"/", "/index.html"}:
                self._send_file(UI_DIR, UI_DIR / "index.html")
                return

            if path.startswith("/ui/"):
                rel = urllib.parse.unquote(path[len("/ui/") :])
                if not rel or ".." in Path(rel).parts:
                    self._send_json({"error": "Forbidden"}, status=HTTPStatus.FORBIDDEN)
                    return
                self._send_file(UI_DIR, UI_DIR / rel)
                return

            if path.startswith("/hub/"):
                rest = path[len("/hub/") :]
                parts = rest.split("/", 1)
                hub_id = urllib.parse.unquote(parts[0])
                rel_raw = urllib.parse.unquote(parts[1]) if len(parts) > 1 else ""
                hub_dir = state.get_hub_dir(hub_id)
                if hub_dir is None:
                    state.rescan()
                    hub_dir = state.get_hub_dir(hub_id)
                if hub_dir is None:
                    self._send_json({"error": "Unknown hub"}, status=HTTPStatus.NOT_FOUND)
                    return

                if not rel_raw or rel_raw.endswith("/"):
                    target = hub_dir / rel_raw / "index.html"
                elif rel_raw == "hub.config.js":
                    hub_info = dict(state.get_hub_info(hub_id) or {"name": hub_dir.parent.name or hub_dir.name})
                    hub_info.setdefault("id", hub_id)
                    client_theme = str(state.get_config().get("theme") or "auto")
                    body = _build_hub_config_response(hub_dir, hub_info, client_theme)
                    self.send_response(HTTPStatus.OK)
                    self.send_header("Content-Type", "application/javascript; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(body)
                    return
                else:
                    target = hub_dir / rel_raw
                self._send_file(hub_dir, target)
                return

            self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

        def do_POST(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path

            if path == "/api/focus":
                _focus_window(state.window)
                self._send_json({"ok": True})
                return

            if path == "/api/config":
                patch = self._read_json_body()
                saved = state.update_config(patch)
                self._send_json(saved)
                return

            if path == "/api/set-title":
                body = self._read_json_body()
                title = str(body.get("title") or "StudyHub")
                if state.window is not None:
                    try:
                        state.window.set_title(title)
                    except Exception:
                        pass
                self._send_json({"ok": True, "title": title})
                return

            if path == "/api/browse-folder":
                selected = None
                if state.window is not None:
                    try:
                        import webview

                        result = state.window.create_file_dialog(webview.FileDialog.FOLDER)
                        if result and len(result) > 0:
                            selected = str(result[0])
                    except Exception as exc:
                        self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                        return
                self._send_json({"path": selected})
                return

            if path == "/api/hubs/create":
                body = self._read_json_body()
                folder = str(body.get("folder") or "")
                title = str(body.get("title") or "")
                create_subfolder = body.get("createSubfolder", True)
                cfg = state.get_config()
                try:
                    result = create_studyhub(
                        MASTER_ROOT,
                        folder,
                        title,
                        create_subfolder=bool(create_subfolder),
                        search_roots=list(cfg.get("searchRoots") or []),
                    )
                except FileExistsError as exc:
                    self._send_json({"error": str(exc)}, status=HTTPStatus.CONFLICT)
                    return
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
                    return
                except OSError as exc:
                    self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                if result["needsManualEntry"]:
                    manual = list(cfg.get("manualHubs") or [])
                    manual.append(result["path"])
                    state.update_config({"manualHubs": manual})

                hubs = state.rescan()
                target_norm = os.path.normcase(os.path.normpath(result["path"]))
                created_hub = next(
                    (
                        h
                        for h in hubs
                        if os.path.normcase(os.path.normpath(h["path"])) == target_norm
                    ),
                    None,
                )
                self._send_json(
                    {
                        "ok": True,
                        "hub": created_hub,
                        "path": result["path"],
                        "addedToManual": result["needsManualEntry"],
                        "copiedFiles": result["copiedFiles"],
                    }
                )
                return

            if path == "/api/hubs/update":
                body = self._read_json_body()
                dry_run = bool(body.get("dryRun", True))
                cfg = state.get_config()
                roots = list(cfg.get("searchRoots") or []) + list(cfg.get("manualHubs") or [])
                with state.lock:
                    known_hubs = list(state.hubs)
                result = run_update_hubs(
                    MASTER_ROOT,
                    roots,
                    dry_run=dry_run,
                    known_hubs=known_hubs,
                )
                if not dry_run:
                    state.rescan()
                status = HTTPStatus.OK if result.get("ok") else HTTPStatus.INTERNAL_SERVER_ERROR
                self._send_json(result, status=status)
                return

            if path.startswith("/api/hubs/"):
                segments = [urllib.parse.unquote(s) for s in path[len("/api/hubs/") :].split("/") if s]
                if len(segments) == 2:
                    hub_id, action = segments
                    hub_dir = state.get_hub_dir(hub_id)
                    if hub_dir is None:
                        state.rescan()
                        hub_dir = state.get_hub_dir(hub_id)
                    if hub_dir is None:
                        self._send_json({"error": "Unknown hub"}, status=HTTPStatus.NOT_FOUND)
                        return

                    if action == "opened":
                        ts = state.mark_opened(hub_id)
                        self._send_json({"ok": True, "lastOpened": ts})
                        return

                    if action == "favorite":
                        body = self._read_json_body()
                        fav = state.set_favorite(hub_id, bool(body.get("favorite")))
                        self._send_json({"ok": True, "favorite": fav})
                        return

                    if action == "open-browser":
                        try:
                            os.startfile(str(hub_dir / "index.html"))  # type: ignore[attr-defined]
                            self._send_json({"ok": True})
                        except OSError as exc:
                            self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                        return

                    if action == "open-folder":
                        try:
                            os.startfile(str(hub_dir))  # type: ignore[attr-defined]
                            self._send_json({"ok": True})
                        except OSError as exc:
                            self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                        return

                    if action == "save-page":
                        body = self._read_json_body()
                        rel = str(body.get("path") or "").replace("\\", "/").lstrip("/")
                        html = body.get("html")
                        if not rel or ".." in Path(rel).parts:
                            self._send_json({"error": "Forbidden"}, status=HTTPStatus.FORBIDDEN)
                            return
                        if Path(rel).suffix.lower() not in {".html", ".htm"}:
                            self._send_json({"error": "Nur .html/.htm-Dateien erlaubt"}, status=HTTPStatus.BAD_REQUEST)
                            return
                        if not isinstance(html, str) or not html:
                            self._send_json({"error": "Kein HTML-Inhalt übergeben"}, status=HTTPStatus.BAD_REQUEST)
                            return
                        target = hub_dir / rel
                        if not _is_safe_subpath(hub_dir, target):
                            self._send_json({"error": "Forbidden"}, status=HTTPStatus.FORBIDDEN)
                            return
                        resolved = target.resolve()
                        if not resolved.is_file():
                            self._send_json({"error": "Zieldatei nicht gefunden"}, status=HTTPStatus.NOT_FOUND)
                            return
                        try:
                            tmp = resolved.with_name(resolved.name + ".tmp")
                            tmp.write_text(html, encoding="utf-8", newline="")
                            tmp.replace(resolved)
                            self._send_json({"ok": True, "path": rel, "bytes": len(html.encode("utf-8"))})
                        except OSError as exc:
                            self._send_json({"error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                        return

            self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

    return StudyHubHandler


def start_server(state: AppState, port: int = DEFAULT_PORT) -> tuple[ThreadingHTTPServer, int]:
    handler = make_handler(state)
    try:
        server = ThreadingHTTPServer((HOST, port), handler)
    except OSError:
        server = ThreadingHTTPServer((HOST, 0), handler)
    actual_port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, actual_port


def try_focus_existing_instance(port: int = DEFAULT_PORT) -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/api/ping", timeout=0.4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        if data.get("app") != "studyhub-client":
            return False
    except (urllib.error.URLError, OSError, ValueError):
        return False

    try:
        req = urllib.request.Request(
            f"http://{HOST}:{port}/api/focus",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=0.8):
            pass
    except (urllib.error.URLError, OSError):
        pass
    return True


def install_start_menu_shortcut() -> Path:
    icon_file = ensure_icon(ICON_PATH)
    exe_path = Path(sys.executable)
    pythonw = exe_path.with_name("pythonw.exe")
    target = pythonw if pythonw.is_file() else exe_path
    script_path = Path(__file__).resolve()

    programs_dir = (
        Path(os.environ.get("APPDATA", str(Path.home())))
        / "Microsoft"
        / "Windows"
        / "Start Menu"
        / "Programs"
    )
    programs_dir.mkdir(parents=True, exist_ok=True)
    shortcut_path = programs_dir / "StudyHub.lnk"

    import win32com.client  # type: ignore[import-untyped]

    shell = win32com.client.Dispatch("WScript.Shell")
    shortcut = shell.CreateShortcut(str(shortcut_path))
    shortcut.TargetPath = str(target)
    shortcut.Arguments = f'"{script_path}"'
    shortcut.WorkingDirectory = str(CLIENT_DIR)
    shortcut.IconLocation = f"{icon_file},0"
    shortcut.Description = "Zentraler StudyHub Client für alle Kurs-StudyHubs"
    shortcut.Save()
    return shortcut_path


def run_self_check() -> int:
    state = AppState()
    server, port = start_server(state, port=0)
    try:
        base = f"http://{HOST}:{port}"

        def _get(path: str) -> tuple[int, str, bytes]:
            try:
                with urllib.request.urlopen(f"{base}{path}", timeout=3) as resp:
                    return resp.status, resp.headers.get("Content-Type", ""), resp.read()
            except urllib.error.HTTPError as err:
                return err.code, err.headers.get("Content-Type", ""), err.read()

        ping_status, _, ping_body = _get("/api/ping")
        root_status, root_ct, _ = _get("/")
        hubs_status, _, hubs_body = _get("/api/hubs")
        hubs_data = json.loads(hubs_body.decode("utf-8"))
        hubs = hubs_data.get("hubs", [])

        first_hub_status = None
        traversal_status = None
        if hubs:
            first_id = hubs[0]["id"]
            first_hub_status, _, _ = _get(f"/hub/{first_id}/index.html")
            traversal_status, _, _ = _get(f"/hub/{first_id}/../hub.config.js")

        summary = {
            "pingStatus": ping_status,
            "pingOk": json.loads(ping_body.decode("utf-8")).get("app") == "studyhub-client",
            "rootStatus": root_status,
            "rootContentType": root_ct,
            "hubsStatus": hubs_status,
            "hubCount": len(hubs),
            "hubs": [
                {
                    "id": h["id"],
                    "name": h["name"],
                    "group": h["group"],
                    "pageCount": h["pageCount"],
                    "path": h["path"],
                }
                for h in hubs
            ],
            "firstHubStatus": first_hub_status,
            "traversalBlockedStatus": traversal_status,
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        ok = (
            ping_status == 200
            and root_status == 200
            and hubs_status == 200
            and (first_hub_status in (None, 200))
            and (traversal_status in (None, 400, 403, 404))
        )
        return 0 if ok else 1
    finally:
        server.shutdown()
        server.server_close()


def _centered_window_geometry(target_w: int, target_h: int) -> tuple[int, int, int | None, int | None]:
    """Berechnet zentrierte Fenstergröße und -position innerhalb der Windows-Arbeitsfläche."""
    try:
        rect = (ctypes.c_long * 4)()
        if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
            left, top, right, bottom = rect[0], rect[1], rect[2], rect[3]
            work_w = max(400, right - left)
            work_h = max(300, bottom - top)
            w = min(target_w, max(900, work_w - 40))
            h = min(target_h, max(600, work_h - 40))
            x = left + max(0, (work_w - w) // 2)
            y = top + max(0, (work_h - h) // 2)
            return w, h, x, y
    except Exception:
        pass
    return target_w, target_h, None, None


def main() -> int:
    parser = argparse.ArgumentParser(description="Zentraler StudyHub Desktop-Client")
    parser.add_argument(
        "--install-shortcut",
        action="store_true",
        help="Erstellt das Icon und eine Startmenü-Verknüpfung (StudyHub.lnk).",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Prüft Discovery und lokalen HTTP-Server ohne GUI zu öffnen.",
    )
    args = parser.parse_args()

    if args.install_shortcut:
        path = install_start_menu_shortcut()
        print(f"Startmenü-Verknüpfung erstellt: {path}")
        print(f"Icon: {ICON_PATH}")
        return 0

    if args.check:
        return run_self_check()

    icon_file = ensure_icon(ICON_PATH)
    if try_focus_existing_instance(DEFAULT_PORT):
        return 0

    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    state = AppState()
    server, port = start_server(state, port=DEFAULT_PORT)

    try:
        import webview

        width, height, pos_x, pos_y = _centered_window_geometry(1380, 880)
        window = webview.create_window(
            "StudyHub",
            f"http://{HOST}:{port}/",
            width=width,
            height=height,
            x=pos_x,
            y=pos_y,
            min_size=(900, 600),
            text_select=True,
            zoomable=True,
            background_color="#eaeae6",
        )
        state.window = window
        webview.start(
            gui="edgechromium",
            private_mode=False,
            storage_path=str(STORAGE_DIR),
            icon=str(icon_file),
        )
    finally:
        server.shutdown()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
