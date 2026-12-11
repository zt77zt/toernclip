"""Erzeugt die PNG-Icons der PWA (einmalig, Ergebnis liegt in public/icons)."""
from PIL import Image, ImageDraw
import sys

def draw(size, maskable):
    s = size / 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    navy = (11, 31, 51, 255)
    if maskable:
        d.rectangle([0, 0, size, size], fill=navy)
        k, off = 0.75, size * 0.125  # Inhalt in sichere Zone schrumpfen
    else:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=96 * s, fill=navy)
        k, off = 1.0, 0
    P = lambda x, y: (off + x * s * k, off + y * s * k)
    d.polygon([P(262, 92), P(262, 330), P(392, 330)], fill=(242, 246, 250))
    d.polygon([P(240, 140), P(240, 330), P(138, 330)], fill=(255, 181, 71))
    d.polygon([P(120, 352), P(404, 352), P(372, 392), P(152, 392)], fill=(169, 189, 208))
    import math
    pts = [P(84 + i, 430 - 13 * math.sin(i / 86 * math.pi)) for i in range(0, 345, 4)]
    d.line(pts, fill=(255, 181, 71), width=max(2, int(18 * s * k)), joint="curve")
    return img

out = sys.argv[1]
draw(192, False).save(f"{out}/icon-192.png")
draw(512, False).save(f"{out}/icon-512.png")
draw(512, True).save(f"{out}/icon-512-maskable.png")
