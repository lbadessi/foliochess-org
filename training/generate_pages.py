"""Synthetic book pages for the diagram detector.

Lays out pages the way chess books do: one or two columns of text, headings,
move lists, diagrams (from generate.py's board renderer, with all its piece
sets, fonts and square styles), captions, and look-alike non-diagrams (tables,
grids that are not 8x8 chessboards, figures). Then adds print and scan noise.

Each page is scaled to the detector's input (DET_W x DET_H, grayscale), placed
at the top-left and padded with white, exactly as the app does. The label is
the 8x8 square area of every diagram, in input pixels.

Output shards:
  pages-0000.npy    uint8 [N, DET_H, DET_W]
  pages-0000.json   [[ [x0, y0, x1, y1], ... ], ...]  one list per page

    python3 training/generate_pages.py --pages 6000 --out training/data/pages
    python3 training/generate_pages.py --pages 8 --preview training/out/pages.png
"""

import argparse
import glob
import json
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import generate as g

DET_W, DET_H = 384, 512

WORDS = (
    "the a of and to in is that it for with as was on this his white black king queen rook bishop "
    "knight pawn move moves game position square file rank diagonal attack defence threat check "
    "mate endgame opening middlegame centre center advantage material exchange sacrifice develop "
    "castles wins draw loses after before because must should can cannot would player side board "
    "pieces strong weak open closed passed doubled isolated majority example following note line "
    "variation best only better worse now then here there when which what where but not so all "
    "le la les de des du et un une est roi dame tour fou cavalier pion coup der die das und ist "
    "König Dame Turm Läufer Springer Bauer el los rey dama torre alfil caballo peón"
).split()
PIECE_LETTERS = ["K", "Q", "R", "B", "N", "", "", ""]
FIGURINES = ["♔", "♕", "♖", "♗", "♘", "", "", ""]

_FONTS = None


def text_fonts():
    """Serif-heavy list of text fonts available here (or in matplotlib, on Kaggle/Colab)."""
    global _FONTS
    if _FONTS is None:
        pats = [
            "/usr/share/fonts/truetype/**/*Serif*.ttf",
            "/usr/share/fonts/truetype/**/*Sans*.ttf",
            "/usr/share/fonts/truetype/**/*Times*.ttf",
            os.path.join(g.ASSETS, "unicode", "*.ttf"),
        ]
        try:
            import matplotlib

            pats.append(os.path.join(os.path.dirname(matplotlib.__file__), "mpl-data", "fonts", "ttf", "DejaVu*.ttf"))
        except ImportError:
            pass
        found = sorted({f for p in pats for f in glob.glob(p, recursive=True) if "Mono" not in f})
        _FONTS = [f for f in found if "Symbols" not in f] or [None]
    return _FONTS


def font(rng, size):
    path = rng.choice(text_fonts())
    try:
        return ImageFont.truetype(path, size) if path else ImageFont.load_default()
    except OSError:
        return ImageFont.load_default()


def move_text(rng):
    out = []
    n = rng.randint(1, 40)
    fig = rng.random() < 0.3
    for k in range(rng.randint(2, 8)):
        out.append(f"{n + k}.")
        for _ in range(2):
            p = rng.choice(FIGURINES if fig else PIECE_LETTERS)
            cap = "x" if rng.random() < 0.2 else ""
            out.append(f"{p}{cap}{rng.choice('abcdefgh')}{rng.randint(1, 8)}{rng.choice(['', '', '', '+', '!', '?'])}")
    return " ".join(out)


def sentence(rng):
    if rng.random() < 0.25:
        return move_text(rng)
    return " ".join(rng.choice(WORDS) for _ in range(rng.randint(5, 16))).capitalize() + rng.choice([".", ".", ",", ";", ":"])


def draw_paragraph(d, rng, x, y, w, size, max_y, ink):
    f = font(rng, size)
    lh = int(size * rng.uniform(1.15, 1.5))
    line = ""
    words = " ".join(sentence(rng) for _ in range(rng.randint(1, 6))).split()
    lines = 0
    for word in words:
        trial = (line + " " + word).strip()
        if d.textlength(trial, font=f) > w and line:
            if y + lh > max_y:
                return y
            d.text((x, y), line, font=f, fill=ink)
            y += lh
            lines += 1
            line = word
        else:
            line = trial
    if line and y + lh <= max_y:
        d.text((x, y), line, font=f, fill=ink)
        y += lh
    return y + int(lh * rng.uniform(0.2, 1.0))


def look_alike(rng, w, ink):
    """Things that are not diagrams but have lines or grids: tables, non-8x8 grids, figures."""
    kind = rng.choice(["table", "grid", "figure", "frame"])
    if kind == "grid":
        n, m = rng.choice([(3, 3), (4, 4), (5, 5), (6, 6), (7, 7), (9, 9), (10, 10), (8, 4), (8, 3), (4, 8), (12, 12)])
        cell = max(4, w // max(n, m))
        im = Image.new("L", (m * cell + 1, n * cell + 1), 255)
        d = ImageDraw.Draw(im)
        shade = rng.random() < 0.5
        for r in range(n):
            for c in range(m):
                if shade and (r + c) % 2:
                    d.rectangle([c * cell, r * cell, (c + 1) * cell, (r + 1) * cell], fill=rng.randint(120, 200))
                if rng.random() < 0.25:
                    f = font(rng, max(6, cell // 2))
                    d.text((c * cell + cell // 2, r * cell + cell // 2), rng.choice("ABCDEFGH12345678KQRx"), font=f, fill=ink, anchor="mm")
        for r in range(n + 1):
            d.line([(0, r * cell), (m * cell, r * cell)], fill=ink)
        for c in range(m + 1):
            d.line([(c * cell, 0), (c * cell, n * cell)], fill=ink)
        return im
    if kind == "table":
        rows, cols = rng.randint(3, 12), rng.randint(2, 6)
        rh = rng.randint(14, 26)
        im = Image.new("L", (w, rows * rh + 1), 255)
        d = ImageDraw.Draw(im)
        f = font(rng, int(rh * 0.6))
        cw = w / cols
        for r in range(rows):
            for c in range(cols):
                d.text((c * cw + 4, r * rh + rh // 2), " ".join(rng.choice(WORDS) for _ in range(rng.randint(1, 2))), font=f, fill=ink, anchor="lm")
            if rng.random() < 0.7:
                d.line([(0, r * rh), (w, r * rh)], fill=ink)
        if rng.random() < 0.5:
            for c in range(cols + 1):
                d.line([(c * cw, 0), (c * cw, rows * rh)], fill=ink)
        return im
    h = int(w * rng.uniform(0.4, 1.0))
    im = Image.new("L", (w, h), 255)
    d = ImageDraw.Draw(im)
    if kind == "frame":
        d.rectangle([0, 0, w - 1, h - 1], outline=ink, width=rng.randint(1, 3))
        draw_paragraph(d, rng, 8, 8, w - 16, rng.randint(10, 16), h - 8, ink)
    else:  # photo-ish or chart
        if rng.random() < 0.5:
            a = np.random.default_rng(rng.randint(0, 2**31)).normal(128, 50, (h // 8 + 1, w // 8 + 1))
            im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        else:
            bars = rng.randint(3, 12)
            for k in range(bars):
                bh = rng.randint(h // 10, h - 4)
                d.rectangle([k * w // bars + 2, h - bh, (k + 1) * w // bars - 2, h - 1], fill=rng.randint(0, 200), outline=ink)
    return im


def make_page(rng, sources, weights):
    PW = rng.randint(700, 1000)
    PH = int(PW * rng.uniform(1.25, 1.55))
    page = Image.new("L", (PW, PH), 255)
    d = ImageDraw.Draw(page)
    ink = rng.randint(0, 50)
    mx, my = int(PW * rng.uniform(0.05, 0.14)), int(PH * rng.uniform(0.04, 0.1))
    ncol = 1 if rng.random() < 0.75 else 2
    gap = int(PW * 0.04)
    colw = (PW - 2 * mx - (ncol - 1) * gap) // ncol
    size = max(9, int(PW * rng.uniform(0.014, 0.022)))
    boxes = []
    diagram_rate = rng.choice([0.15, 0.3, 0.45, 0.6])
    for col in range(ncol):
        x = mx + col * (colw + gap)
        y = my
        if col == 0 and rng.random() < 0.3:  # heading
            f = font(rng, int(size * rng.uniform(1.3, 2.0)))
            d.text((x, y), " ".join(rng.choice(WORDS) for _ in range(rng.randint(1, 4))).title(), font=f, fill=ink)
            y += int(size * 2.6)
        while y < PH - my - size * 2:
            r = rng.random()
            if r < diagram_rate:
                y = place_diagrams(page, rng, sources, weights, x, y, colw, PW, PH - my, size, ink, boxes)
            elif r < diagram_rate + 0.07:
                im = look_alike(rng, int(colw * rng.uniform(0.3, 1.0)), ink)
                if y + im.height < PH - my:
                    page.paste(im, (x + rng.randint(0, max(0, colw - im.width)), y))
                y += im.height + size
            else:
                y = draw_paragraph(d, rng, x, y, colw, size, PH - my, ink)
    if rng.random() < 0.7:  # page number / running head
        f = font(rng, size)
        d.text((PW // 2, PH - my // 2), str(rng.randint(1, 400)), font=f, fill=ink, anchor="mm")
    page = g.degrade(page, rng)
    if rng.random() < 0.15:  # scanner edge shadow
        a = np.asarray(page, dtype=np.float32)
        wdt = rng.randint(5, PW // 15)
        side = rng.choice(["l", "r", "t", "b"])
        sl = {"l": np.s_[:, :wdt], "r": np.s_[:, -wdt:], "t": np.s_[:wdt, :], "b": np.s_[-wdt:, :]}[side]
        a[sl] *= rng.uniform(0.1, 0.6)
        page = Image.fromarray(a.astype(np.uint8))
    if rng.random() < 0.3:  # slightly rotated scan
        angle = rng.uniform(-1.5, 1.5)
        page = page.rotate(angle, resample=Image.BILINEAR, fillcolor=255)
        boxes = [rotate_box(b, angle, PW, PH) for b in boxes]
    # Into the detector's input: scale to fit, top-left, white padding.
    s = min(DET_W / PW, DET_H / PH)
    small = page.resize((max(1, round(PW * s)), max(1, round(PH * s))), Image.BILINEAR)
    out = Image.new("L", (DET_W, DET_H), 255)
    out.paste(small, (0, 0))
    return np.asarray(out, dtype=np.uint8), [[round(v * s, 1) for v in b] for b in boxes]


def rotate_box(b, angle, W, H):
    # PIL rotates counter-clockwise around the centre; keep the axis-aligned hull.
    import math

    t = math.radians(angle)
    cx, cy = W / 2, H / 2
    pts = [(b[0], b[1]), (b[2], b[1]), (b[0], b[3]), (b[2], b[3])]
    rot = [(cx + (px - cx) * math.cos(t) + (py - cy) * math.sin(t), cy - (px - cx) * math.sin(t) + (py - cy) * math.cos(t)) for px, py in pts]
    xs, ys = [p[0] for p in rot], [p[1] for p in rot]
    return [min(xs), min(ys), max(xs), max(ys)]


def place_diagrams(page, rng, sources, weights, x, y, colw, PW, max_y, size, ink, boxes):
    d = ImageDraw.Draw(page)
    n = 2 if colw > PW * 0.6 and rng.random() < 0.2 else 1
    bw = int(min(colw / n * rng.uniform(0.75, 0.95), colw * rng.uniform(0.3, 0.85), PW * 0.7))
    bw = max(bw, int(PW * 0.13))
    caption_above = rng.random() < 0.2
    caption = rng.random() < 0.7
    if caption and caption_above:
        f = font(rng, size)
        d.text((x + colw // 2, y), rng.choice(["Diagram", "Diag.", "Position", "No.", "Fig."]) + f" {rng.randint(1, 300)}", font=f, fill=ink, anchor="mt")
        y += int(size * 1.6)
    slot = colw // n
    tallest = 0
    for k in range(n):
        src = rng.choices(sources, weights)[0]
        im, (bx0, by0, bx1, by1) = g.render_board(g.random_position(rng), src, rng, rng.random() < 0.15)
        # Crop the white margin around frame and labels, keep a little.
        sc = bw / (bx1 - bx0)
        im = im.resize((max(8, round(im.width * sc)), max(8, round(im.height * sc))), Image.LANCZOS)
        bx0, by0, bx1, by1 = bx0 * sc, by0 * sc, bx1 * sc, by1 * sc
        if y + im.height > max_y:
            return max_y
        if n == 1:
            px = x + rng.choice([(colw - im.width) // 2, 0, max(0, colw - im.width)])
        else:
            px = x + k * slot + (slot - im.width) // 2
        page.paste(im, (int(px), int(y)))
        boxes.append([px + bx0, y + by0, px + bx1, y + by1])
        tallest = max(tallest, im.height)
    y += tallest
    if caption and not caption_above:
        f = font(rng, size)
        text = rng.choice(["White to move", "Black to move", "White to play and win", "Black plays", "Diagram {}", "Position after {}...", "{}. Trait aux Blancs", "Weiß am Zug"]).format(rng.randint(1, 60))
        d.text((x + colw // 2, y + 2), text, font=f, fill=ink, anchor="mt")
        y += int(size * 1.8)
    return y + size


def preview(n, path, seed):
    rng = random.Random(seed)
    sources = g.load_sources()
    weights = [4.0 if isinstance(s, g.DiagramFontSource) else 1.0 for s in sources]
    cols = 4
    rows = (n + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (DET_W + 8), rows * (DET_H + 8)), "white")
    for i in range(n):
        a, boxes = make_page(rng, sources, weights)
        im = Image.fromarray(a).convert("RGB")
        d = ImageDraw.Draw(im)
        for b in boxes:
            d.rectangle(b, outline=(255, 0, 0), width=2)
        r, c = divmod(i, cols)
        sheet.paste(im, (c * (DET_W + 8), r * (DET_H + 8)))
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    sheet.save(path)
    print(f"wrote {path}")


_SOURCES = None


def write_shard(job):
    global _SOURCES
    index, count, seed, out = job
    if _SOURCES is None:
        _SOURCES = g.load_sources(verbose=False)
    weights = [4.0 if isinstance(s, g.DiagramFontSource) else 1.0 for s in _SOURCES]
    rng = random.Random(seed)
    np.random.seed(seed % 2**32)
    random.seed(seed)
    imgs, labels = [], []
    for _ in range(count):
        a, boxes = make_page(rng, _SOURCES, weights)
        imgs.append(a)
        labels.append(boxes)
    base = os.path.join(out, f"pages-{index:04d}")
    np.save(base + ".npy", np.stack(imgs))
    with open(base + ".json", "w") as f:
        json.dump(labels, f)
    return f"  {base} ({count} pages, {sum(len(b) for b in labels)} diagrams)"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pages", type=int, default=6000)
    ap.add_argument("--out", default=os.path.join(g.HERE, "data", "pages"))
    ap.add_argument("--shard", type=int, default=500)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 1)
    ap.add_argument("--preview")
    a = ap.parse_args()
    if a.preview:
        return preview(a.pages, a.preview, a.seed)
    os.makedirs(a.out, exist_ok=True)
    n = (a.pages + a.shard - 1) // a.shard
    jobs = [(i, min(a.shard, a.pages - i * a.shard), a.seed * 100003 + i, a.out) for i in range(n)]
    if a.workers > 1:
        import multiprocessing as mp

        with mp.Pool(a.workers) as pool:
            for msg in pool.imap_unordered(write_shard, jobs):
                print(msg, flush=True)
    else:
        for j in jobs:
            print(write_shard(j), flush=True)


if __name__ == "__main__":
    main()
