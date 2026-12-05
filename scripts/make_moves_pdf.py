"""Builds a small PDF with selectable text: game scores printed Quality Chess
style (¤ ¥ ¦ £ ¢ for pieces, † for check), notes, and diagrams that later
moves start from. Used to test the PDF text layer and clickable moves.

Usage: python3 scripts/make_moves_pdf.py tests/fixtures/moves-book.pdf
"""
import sys

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from make_test_pdf import draw  # noqa: E402

W, H = A4
PAGES = [
    [
        ("h", "Chapter 1: A model game"),
        ("p", "Arthur Smith – Brian Jones, Glasgow 2018"),
        ("p", "1.e4 e5 2.¤f3 ¤c6 3.¥c4 ¥c5 4.c3 ¤f6 5.d4 exd4 6.cxd4 ¥b4† 7.¥d2 ¥xd2†"),
        ("l", "8.¤bxd2 d5!"),
        ("p", "Black strikes in the centre at once. Instead 8...¤xe4 9.d5 is also played"),
        ("l", "and leads to sharp play (9.¤xe4? d5 is fine for Black)."),
        ("d", "r1bqk2r/ppp2ppp/2n2n2/3p4/2BPP3/5N2/PP1N1PPP/R2QK2R", "w"),
        ("p", "9.exd5 ¤xd5 10.£b3 ¤ce7 11.0-0 0-0 12.¦fe1 c6"),
        ("p", "White has the more active pieces."),
    ],
    [
        ("p", "13.¦e4 ¤f5 and the game went on for a long time."),
        ("h", "Exercise 1"),
        ("d", "6k1/5ppp/8/8/8/8/5PPP/3R2K1", "w"),
        ("p", "White to move."),
        ("p", "Solution: 35.¦d8# is mate at once, while 35.h3? h6 lets Black breathe."),
    ],
]


def main(out):
    c = canvas.Canvas(out, pagesize=A4)
    for page in PAGES:
        y = H - 70
        for kind, *rest in page:
            if kind == "d":
                size = 200
                y -= size + 10
                draw(c, (W - size) / 2, y, size, rest[0], rest[1], False, "grey", "FreeSerif")
                y -= 24
                continue
            c.setFont("FreeSerif", 16 if kind == "h" else 11.5)
            if kind in ("h", "p"):
                y -= 10
            c.drawString(60, y, rest[0])
            y -= 16
        c.setFont("FreeSerif", 9)
        c.drawCentredString(W / 2, 30, str(c.getPageNumber()))
        c.showPage()
    c.save()


if __name__ == "__main__":
    main(sys.argv[1])
