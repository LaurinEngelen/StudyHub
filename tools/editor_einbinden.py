#!/usr/bin/env python3
"""Bindet den Editor-Agenten in Lernseiten ein (genau eine Zeile vor dem ersten <script> im <body>).

    python3 tools/editor_einbinden.py pages/            # alle Seiten im Ordner
    python3 tools/editor_einbinden.py pages/vl03.html   # einzelne Seite
    python3 tools/editor_einbinden.py --entfernen pages/

Werkzeug-Seiten mit "_" am Anfang werden übersprungen (außer _vorlage.html).
Mehrfaches Ausführen ändert nichts. Alle anderen Bytes bleiben gleich.
"""
import re
import sys
from pathlib import Path

TAG = b'<script src="../assets/studyhub-editor-agent.js"></script>\n  '
VORHANDEN = re.compile(rb'<script[^>]*studyhub-editor-agent\.js[^>]*>\s*</script>\r?\n? *', re.I)


def bearbeite(pfad, entfernen):
    alt = pfad.read_bytes()
    if entfernen:
        neu = VORHANDEN.sub(b"", alt, count=1)
    elif VORHANDEN.search(alt):
        neu = alt
    else:
        body = re.search(rb"<body\b[^>]*>", alt, re.I)
        script = re.search(rb"<script\b", alt[body.end():], re.I) if body else None
        if not script:
            return "übersprungen (kein <script> im <body>)"
        pos = body.end() + script.start()
        neu = alt[:pos] + TAG + alt[pos:]
    if neu == alt:
        return "unverändert"
    pfad.write_bytes(neu)
    return "entfernt" if entfernen else "eingebunden"


def main():
    args = [a for a in sys.argv[1:] if a != "--entfernen"]
    if not args:
        sys.exit(__doc__)
    for arg in map(Path, args):
        ordner = arg.is_dir()
        for pfad in sorted(arg.glob("*.html")) if ordner else [arg]:
            if ordner and pfad.name.startswith("_") and pfad.name != "_vorlage.html":
                continue
            print(f"{pfad}: {bearbeite(pfad, '--entfernen' in sys.argv)}")


if __name__ == "__main__":
    main()
