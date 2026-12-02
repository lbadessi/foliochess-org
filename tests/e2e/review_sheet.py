"""Side-by-side review sheet: each detected diagram's crop from the page next to
the position the app read, with page number and confidence.

Usage: python3 tests/e2e/review_sheet.py book.pdf scan.json sheet.png [start] [count]
"""
import json
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

pdf, scan, out = sys.argv[1], sys.argv[2], sys.argv[3]
start = int(sys.argv[4]) if len(sys.argv) > 4 else 0
count = int(sys.argv[5]) if len(sys.argv) > 5 else 12
diagrams = json.load(open(scan))[start:start + count]
GL = dict(zip("KQRBNPkqrbnp", "♔♕♖♗♘♙♚♛♜♝♞♟"))
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)


def board(placement, orientation):
    S = 26
    im = Image.new("RGB", (8 * S, 8 * S), "white")
    d = ImageDraw.Draw(im)
    rows = []
    for r in placement.split("/"):
        row = []
        for ch in r:
            row += [None] * int(ch) if ch.isdigit() else [ch]
        rows.append(row)
    for vr in range(8):
        for vf in range(8):
            r, f = (vr, vf) if orientation == "white" else (7 - vr, 7 - vf)
            if (vr + vf) % 2:
                d.rectangle([vf * S, vr * S, vf * S + S, vr * S + S], fill=(181, 136, 99))
            p = rows[r][f]
            if p:
                d.text((vf * S + S / 2, vr * S + S / 2), GL[p], font=font, fill="black", anchor="mm")
    return im


pages = {}
tiles = []
with tempfile.TemporaryDirectory() as tmp:
    for dg in diagrams:
        n = dg["page"]
        if n not in pages:
            subprocess.run(["pdftoppm", "-r", "110", "-png", "-f", str(n), "-l", str(n), "-singlefile", pdf, f"{tmp}/p{n}"], check=True)
            pages[n] = Image.open(f"{tmp}/p{n}.png").convert("RGB")
        pg = pages[n]
        r = dg["rect"]
        crop = pg.crop((int(r["x"] * pg.width), int(r["y"] * pg.height), int((r["x"] + r["w"]) * pg.width), int((r["y"] + r["h"]) * pg.height))).resize((208, 208))
        t = Image.new("RGB", (430, 236), "white")
        t.paste(crop, (0, 0))
        t.paste(board(dg["placement"], dg["orientation"]), (218, 0))
        ImageDraw.Draw(t).text((0, 214), f"#{start + len(tiles)} p{n} conf {dg['minConfidence']:.2f} {dg['orientation']} {dg['sideToMove']}({dg['sideSource'][0]})", font=small, fill="black")
        tiles.append(t)
cols = 3
rows = (len(tiles) + cols - 1) // cols
sheet = Image.new("RGB", (cols * 440, rows * 240), "white")
for i, t in enumerate(tiles):
    sheet.paste(t, ((i % cols) * 440, (i // cols) * 240))
sheet.save(out)
print(out)
