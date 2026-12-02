"""Builds a small test 'book' with known diagrams (vector board, Unicode
chess glyphs as text, a-h/1-8 labels, captions). Used for end-to-end tests.

Usage: python3 scripts/make_test_pdf.py tests/fixtures/test-book.pdf
"""
import json
import sys

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

pdfmetrics.registerFont(TTFont("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("FreeSerif", "/usr/share/fonts/truetype/freefont/FreeSerif.ttf"))

GLYPH = {"K": "♔", "Q": "♕", "R": "♖", "B": "♗", "N": "♘", "P": "♙",
         "k": "♚", "q": "♛", "r": "♜", "b": "♝", "n": "♞", "p": "♟"}

DIAGRAMS = [
    # (page, placement, side, black_at_bottom, style, font)
    (1, "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR", "w", False, "hatch", "DejaVu"),
    (1, "6k1/5ppp/8/8/8/8/5PPP/3R2K1", "w", False, "grey", "FreeSerif"),
    (2, "r4rk1/pp3ppp/2n5/3q4/3P4/2PB1N2/P4PPP/R2Q1RK1", "b", True, "hatch", "DejaVu"),
    (2, "8/8/4k3/8/2K5/8/3P4/8", "w", False, "plain", "FreeSerif"),
]


def board(placement):
    rows = []
    for r in placement.split("/"):
        row = []
        for ch in r:
            row.extend([None] * int(ch) if ch.isdigit() else [ch])
        rows.append(row)
    return rows  # rows[0] = rank 8


def draw(c, x, y, size, placement, side, flipped, style, font):
    sq = size / 8
    b = board(placement)
    for vr in range(8):  # visual row from top
        for vf in range(8):
            rank = vr if not flipped else 7 - vr  # index into rows (0 = rank 8)
            file = vf if not flipped else 7 - vf
            sx, sy = x + vf * sq, y + (7 - vr) * sq
            dark = (vr + vf) % 2 == 1
            if dark and style == "hatch":
                c.saveState()
                p = c.beginPath(); p.rect(sx, sy, sq, sq); c.clipPath(p, stroke=0)
                c.setLineWidth(0.6)
                for k in range(-8, 9):
                    c.line(sx + k * sq / 8, sy, sx + k * sq / 8 + sq, sy + sq)
                c.restoreState()
            elif dark and style == "grey":
                c.setFillGray(0.72); c.rect(sx, sy, sq, sq, stroke=0, fill=1)
            elif dark:
                c.setFillGray(0.85); c.rect(sx, sy, sq, sq, stroke=0, fill=1)
            piece = b[rank][file]
            if piece:
                c.setFillGray(0)
                c.setFont(font, sq * 0.86)
                c.drawCentredString(sx + sq / 2, sy + sq * 0.16, GLYPH[piece])
    c.setLineWidth(1.6); c.setFillGray(0)
    c.rect(x, y, size, size, stroke=1, fill=0)
    c.setFont("DejaVu", 8)
    files = "abcdefgh" if not flipped else "hgfedcba"
    for i, f in enumerate(files):
        c.drawCentredString(x + i * sq + sq / 2, y - 11, f)
    for i in range(8):
        rank = i + 1 if not flipped else 8 - i
        c.drawString(x - 9, y + i * sq + sq / 2 - 3, str(rank))
    c.setFont("DejaVu", 10)
    c.drawCentredString(x + size / 2, y - 26, "White to move" if side == "w" else "Black to move")


def main(out):
    c = canvas.Canvas(out, pagesize=A4)
    W, H = A4
    pages = sorted({d[0] for d in DIAGRAMS})
    truth = []
    for page in pages:
        c.setFont("FreeSerif", 12)
        c.drawString(60, H - 60, f"Test chapter {page}. Study the following positions carefully.")
        slots = [(W / 2 - 110, H - 330), (W / 2 - 110, H - 640)]
        for (pg, placement, side, flipped, style, font), (x, y) in zip([d for d in DIAGRAMS if d[0] == page], slots):
            draw(c, x, y, 220, placement, side, flipped, style, font)
            truth.append({"page": page, "placement": placement, "side": side, "orientation": "black" if flipped else "white",
                          "rect": {"x": (x - 14) / W, "y": (H - y - 220 - 4) / H, "w": 236 / W, "h": 236 / H}})
        c.showPage()
    c.save()
    with open(out.replace(".pdf", ".json"), "w") as f:
        json.dump(truth, f, indent=1)


if __name__ == "__main__":
    main(sys.argv[1])
