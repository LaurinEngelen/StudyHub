"""Erzeugt das StudyHub-App-Icon (mehrstufiges Windows .ico)."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw


def _render_icon_frame(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Abgerundetes Quadrat in StudyHub Academic Teal (#1b6b7a)
    pad = round(s * 0.06)
    radius = round(s * 0.22)
    draw.rounded_rectangle(
        [pad, pad, s - pad, s - pad],
        radius=radius,
        fill=(27, 107, 122, 255),
    )

    # Leicht hellerer Rahmen/Glanz oben für Tiefe
    stroke_w = max(2, round(s * 0.02))
    draw.rounded_rectangle(
        [pad + stroke_w, pad + stroke_w, s - pad - stroke_w, s - pad - stroke_w],
        radius=max(1, radius - stroke_w),
        outline=(94, 184, 201, 70),
        width=stroke_w,
    )

    # Buch-Silhouette passend zum SVG-Logo in index.html
    lw = max(scale * 2, round(s * 0.068))
    left = round(s * 0.28)
    right = round(s * 0.72)
    top = round(s * 0.22)
    bottom = round(s * 0.78)
    spine_bottom_top = round(s * 0.65)
    corner = round(s * 0.065)

    white = (255, 255, 255, 248)
    # Buchrücken & Deckel (gefüllter weißer Hauptkörper mit dunklem Ausschnitt unten)
    draw.rounded_rectangle(
        [left, top, right, bottom],
        radius=corner,
        outline=white,
        width=lw,
    )
    # Trennlinie für den unteren Buchschnitt
    mid_y = spine_bottom_top + round(lw * 0.2)
    draw.line([(left + lw // 2, mid_y), (right - lw // 2, mid_y)], fill=white, width=lw)

    # Kleine "Seiten"-Linien im Buch
    line_left = left + round((right - left) * 0.27)
    line_right = right - round((right - left) * 0.23)
    thin = max(scale, round(s * 0.042))
    y1 = top + round((mid_y - top) * 0.40)
    y2 = top + round((mid_y - top) * 0.66)
    draw.line([(line_left, y1), (line_right, y1)], fill=(255, 255, 255, 215), width=thin)
    draw.line([(line_left, y2), (right - round((right - left) * 0.34), y2)], fill=(255, 255, 255, 190), width=thin)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def ensure_icon(icon_path: Path | None = None) -> Path:
    """Stellt sicher, dass die .ico-Datei existiert, und gibt ihren Pfad zurück."""
    if icon_path is None:
        icon_path = Path(__file__).resolve().parent / "assets" / "studyhub.ico"
    icon_path = Path(icon_path)
    if icon_path.is_file() and icon_path.stat().st_size > 0:
        return icon_path

    icon_path.parent.mkdir(parents=True, exist_ok=True)
    sizes = [256, 128, 64, 48, 32, 24, 16]
    frames = [_render_icon_frame(sz) for sz in sizes]
    frames[0].save(
        icon_path,
        format="ICO",
        sizes=[(sz, sz) for sz in sizes],
        append_images=frames[1:],
    )
    return icon_path


if __name__ == "__main__":
    out = ensure_icon()
    print(out)
