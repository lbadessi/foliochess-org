"""Synthetic book-diagram corpus for the square classifier.

Renders random positions the way chess books print them, adds print and scan
noise, and cuts each board into the exact model input the app uses
(fenshot's tile format): the 8x8 board resized to 256x256 grayscale, 64
tiles of 32x32, ordered A1, B1, ... H8 (A1 at the image's bottom-left).

Output shards are compatible with fenshot's train.py and ours:
  shard-0000.bin     uint8, 64*1024 bytes per board
  shard-0000.labels  one 64-char line per board, classes "1KQRBNPkqrbnp"

    python3 training/generate.py --boards 20000 --out training/data/book
    python3 training/generate.py --boards 8 --preview training/out/preview.png

Piece sources (whatever is in training/assets/, see fetch_assets.py):
  - diagram fonts (.ttf/.otf/.pfb) in a known keyboard layout (see LAYOUTS)
  - lichess SVG piece sets
  - Unicode chess glyphs in system fonts (always available)
"""

import argparse
import glob
import io
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
LABELS = "1KQRBNPkqrbnp"
TILE = 32
BOARD = 256

# ---------------------------------------------------------------- positions

PIECE_POOL = "QRRBBNNPPPPPPPP"


def random_position(rng: random.Random) -> list:
    """64 labels, index = rank*8 + file (A1 first). Mix of sparse endgames,
    middlegames and uniform noise so rare pieces get enough examples."""
    board = ["1"] * 64
    kind = rng.random()
    squares = list(range(64))
    rng.shuffle(squares)
    board[squares.pop()] = "K"
    board[squares.pop()] = "k"
    if kind < 0.35:  # endgame-like
        n_white, n_black = rng.randint(0, 6), rng.randint(0, 6)
    elif kind < 0.8:  # middlegame-like
        n_white, n_black = rng.randint(6, 15), rng.randint(6, 15)
    else:  # uniform, any piece anywhere (tiles don't care about legality)
        n_white = n_black = 0
        for s in squares[: rng.randint(4, 40)]:
            board[s] = rng.choice(LABELS[1:])
        return board
    for color, n in (("w", n_white), ("b", n_black)):
        pool = list(PIECE_POOL)
        rng.shuffle(pool)
        for p in pool[:n]:
            # Pawns avoid the first and last rank, like real positions.
            for _ in range(10):
                s = squares[-1]
                if p == "P" and s // 8 in (0, 7):
                    rng.shuffle(squares)
                    continue
                break
            s = squares.pop()
            board[s] = p if color == "w" else p.lower()
    return board


# ------------------------------------------------------------- piece sources


class UnicodeSource:
    """Unicode chess glyphs (♔..♟) from an ordinary font. White pieces are
    filled white first (the filled glyph in white, then the outline), which
    is how book fonts keep white pieces readable on hatched squares."""

    WHITE = dict(zip("KQRBNP", "♔♕♖♗♘♙"))
    BLACK = dict(zip("kqrbnp", "♚♛♜♝♞♟"))

    def __init__(self, path):
        self.path = path
        self.name = "unicode:" + os.path.basename(path)

    #: Share of white pieces drawn as bare outlines, so the square's hatching
    #: shows through them (some books and PDF exports print them that way).
    hollow = 0.0

    def piece(self, p: str, size: int, on_dark: bool) -> Image.Image:
        font = ImageFont.truetype(self.path, int(size * 0.9))
        im = Image.new("LA", (size, size), (255, 0))
        d = ImageDraw.Draw(im)
        if p.isupper():
            if not (on_dark and random.random() < self.hollow):
                d.text((size / 2, size * 0.52), self.BLACK[p.lower()], font=font, fill=(255, 255), anchor="mm")
            d.text((size / 2, size * 0.52), self.WHITE[p], font=font, fill=(0, 255), anchor="mm")
        else:
            d.text((size / 2, size * 0.52), self.BLACK[p], font=font, fill=(0, 255), anchor="mm")
        return im

    draws_squares = False

    def valid(self) -> bool:
        """Fonts without chess glyphs draw the same 'missing' box for all 12."""
        def flat(p):
            im = self.piece(p, 40, False)
            bg = Image.new("L", im.size, 128)
            bg.paste(im.convert("L"), (0, 0), im.getchannel("A"))
            return np.asarray(bg, np.float32)

        imgs = [flat(p) for p in "KQRBNPkqrbnp"]
        return all(np.abs(imgs[i] - imgs[j]).mean() > 3 for i in range(12) for j in range(i + 1, 12))


class SvgSource:
    def __init__(self, folder):
        self.folder = folder
        self.name = "svg:" + os.path.basename(folder)
        self.cache = {}

    def piece(self, p: str, size: int, on_dark: bool) -> Image.Image:
        key = (p, size)
        if key not in self.cache:
            import cairosvg  # only needed for SVG sets

            f = os.path.join(self.folder, ("w" if p.isupper() else "b") + p.upper() + ".svg")
            png = cairosvg.svg2png(url=f, output_width=size, output_height=size)
            self.cache[key] = Image.open(io.BytesIO(png)).convert("LA")
        return self.cache[key]

    draws_squares = False


# Keyboard layouts of chess diagram fonts. Each maps a piece (FEN letter) to
# (character on a light square, character on a dark square); "1" = empty.
LAYOUTS = {
    # Marroquin fonts from En Passant (Merida, Leipzig, Cases, ...).
    "marroquin": {
        "K": ("k", "K"), "Q": ("q", "Q"), "R": ("r", "R"), "B": ("b", "B"), "N": ("n", "N"), "P": ("p", "P"),
        "k": ("l", "L"), "q": ("w", "W"), "r": ("t", "T"), "b": ("v", "V"), "n": ("m", "M"), "p": ("o", "O"),
        "1": (" ", "+"),
    },
    # CTAN enpassant "-raw" Type 1 fonts (alpha, berlin): Bentzen's Alpha layout.
    "alpha-raw": {
        "K": ("k", "K"), "Q": ("q", "Q"), "R": ("r", "R"), "B": ("b", "B"), "N": ("h", "H"), "P": ("p", "P"),
        "k": ("l", "L"), "q": ("w", "W"), "r": ("t", "T"), "b": ("n", "N"), "n": ("j", "J"), "p": ("o", "O"),
        "1": (" ", "+"),
    },
    # skaknew / AlphaDia (CTAN skaknew), the LaTeX skak package's diagram fonts.
    "skak": {
        "K": ("K", "J"), "Q": ("Q", "L"), "R": ("R", "S"), "B": ("B", "A"), "N": ("N", "M"), "P": ("P", "O"),
        "k": ("k", "j"), "q": ("q", "l"), "r": ("r", "s"), "b": ("b", "a"), "n": ("n", "m"), "p": ("p", "o"),
        "1": (" ", "Z"),
    },
    # Original skak (skak-k6 in CTAN enpassant).
    "skak-old": {
        "K": ("k", "i"), "Q": ("d", "e"), "R": ("t", "y"), "B": ("l", "o"), "N": ("s", "w"), "P": ("b", "g"),
        "k": ("K", "I"), "q": ("D", "E"), "r": ("T", "Y"), "b": ("L", "O"), "n": ("S", "W"), "p": ("B", "G"),
        "1": (" ", "r"),
    },
}


class DiagramFontSource:
    """Classic diagram fonts: one character is a whole square, piece and
    hatching included. The layout (which key is which piece) differs between
    font families; `detect()` finds the one that fits, or None."""

    draws_squares = True

    def __init__(self, path):
        self.path = path
        self.name = "font:" + os.path.basename(path)
        self.layout = None

    def square(self, label: str, dark: bool, size: int) -> Image.Image:
        font = ImageFont.truetype(self.path, size)
        im = Image.new("L", (size, size), 255)
        d = ImageDraw.Draw(im)
        ch = self.layout[label][1 if dark else 0]
        if ch != " ":
            box = d.textbbox((0, 0), ch, font=font)
            w, h = box[2] - box[0], box[3] - box[1]
            d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1]), ch, font=font, fill=0)
        return im

    def detect(self):
        for name, layout in LAYOUTS.items():
            self.layout = layout
            if self._valid():
                return name
        self.layout = None
        return None

    def _valid(self) -> bool:
        """Every square glyph has ink (except the empty light square), the 25
        glyphs all differ, and dark squares are darker than light ones."""
        try:
            imgs, light_ink, dark_ink = [], [], []
            for dark in (False, True):
                for label in LABELS:
                    if label == "1" and not dark:
                        continue
                    a = np.asarray(self.square(label, dark, 48), dtype=np.float32)
                    ink = (a < 128).mean()
                    if ink < 0.02:
                        return False
                    (dark_ink if dark else light_ink).append(ink)
                    imgs.append(a)
            flat = np.stack([i.ravel() for i in imgs])
            for i in range(len(flat)):
                diff = np.abs(flat - flat[i]).mean(axis=1)
                diff[i] = 1e9
                if diff.min() < 3:
                    return False
            return float(np.mean(dark_ink)) > float(np.mean(light_ink))
        except Exception:  # noqa: BLE001 - unreadable font
            return False


def load_sources(verbose=True):
    sources = []
    fonts = sorted(glob.glob(os.path.join(ASSETS, "fonts", "*")))
    stems = {os.path.splitext(f)[0] for f in fonts if f.lower().endswith((".otf", ".ttf"))}
    for f in fonts:
        # Same design shipped as .otf and .pfb: use it once.
        if f.lower().endswith(".pfb") and os.path.splitext(f)[0] in stems:
            continue
        if f.lower().endswith((".ttf", ".otf", ".pfb")):
            s = DiagramFontSource(f)
            layout = s.detect()
            if layout:
                sources.append(s)
                if verbose:
                    print(f"  font {os.path.basename(f)}: {layout} layout")
            elif verbose:
                print(f"  font skipped (unknown layout or not a diagram font): {os.path.basename(f)}")
    for d in sorted(glob.glob(os.path.join(ASSETS, "pieces", "*"))):
        if os.path.exists(os.path.join(d, "bP.svg")):
            sources.append(SvgSource(d))
    seen = set()
    for f in sorted(glob.glob(os.path.join(ASSETS, "unicode", "*.ttf"))) + [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSerif.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansSymbols2-Regular.ttf",
        "/System/Library/Fonts/Apple Symbols.ttf",
        "C:/Windows/Fonts/seguisym.ttf",
    ]:
        if os.path.basename(f) in seen:
            continue
        if os.path.exists(f) and UnicodeSource(f).valid():
            seen.add(os.path.basename(f))
            u = UnicodeSource(f)
            u.hollow = 0.35
            sources.append(u)
    return sources


# ------------------------------------------------------------- board drawing


def dark_square(size: int, rng: random.Random, style: dict) -> Image.Image:
    im = Image.new("L", (size, size), 255)
    d = ImageDraw.Draw(im)
    kind = style["dark"]
    if kind == "hatch":
        step = max(2, size * style["hatch_step"])
        w = max(1, round(size * style["hatch_width"]))
        k = -size
        while k < 2 * size:
            if style["hatch_dir"] > 0:
                d.line([(k, size), (k + size, 0)], fill=style["ink"], width=w)
            else:
                d.line([(k, 0), (k + size, size)], fill=style["ink"], width=w)
            k += step
    elif kind == "grey":
        d.rectangle([0, 0, size, size], fill=style["grey"])
    elif kind == "dots":
        step = max(2, int(size * style["hatch_step"]))
        for y in range(0, size, step):
            for x in range((y // step % 2) * step // 2, size, step):
                d.point((x, y), fill=style["ink"])
    elif kind == "cross":
        step = max(3, size * style["hatch_step"] * 1.5)
        k = -size
        while k < 2 * size:
            d.line([(k, size), (k + size, 0)], fill=style["ink"], width=1)
            d.line([(k, 0), (k + size, size)], fill=style["ink"], width=1)
            k += step
    return im


def random_style(rng: random.Random) -> dict:
    return {
        "dark": rng.choices(["hatch", "grey", "dots", "cross", "none"], [0.5, 0.3, 0.07, 0.08, 0.05])[0],
        "hatch_step": rng.uniform(0.07, 0.16),
        "hatch_width": rng.uniform(0.02, 0.06),
        "hatch_dir": rng.choice([1, 1, 1, -1]),
        "grey": rng.randint(120, 220),
        "light": rng.randint(235, 255),
        "ink": rng.randint(0, 70),
        "border": rng.choice([0, 1, 2, 3, 4, 6]),
        "frame_gap": rng.choice([0, 0, 0, 2, 4]),
        "labels": rng.random() < 0.6,
        "piece_scale": rng.uniform(0.78, 1.0),
    }


def render_board(labels: list, source, rng: random.Random, flipped: bool):
    """Returns (image, board_box) where board_box is the 8x8 area in pixels."""
    sq = rng.randint(22, 60)
    style = random_style(rng)
    margin = sq + style["border"] + style["frame_gap"] + 4
    size = 8 * sq + 2 * margin
    page = Image.new("L", (size, size), 255)
    ox = oy = margin
    for vr in range(8):  # visual row from the top
        for vf in range(8):
            rank = 7 - vr if not flipped else vr
            file = vf if not flipped else 7 - vf
            label = labels[rank * 8 + file]
            dark = (rank + file) % 2 == 0  # a1 is dark
            x, y = ox + vf * sq, oy + vr * sq
            if source.draws_squares:
                page.paste(source.square(label, dark, sq), (x, y))
                continue
            cell = dark_square(sq, rng, style) if dark else Image.new("L", (sq, sq), style["light"])
            page.paste(cell, (x, y))
            if label != "1":
                ps = max(8, int(sq * style["piece_scale"]))
                im = source.piece(label, ps, dark)
                off = (sq - ps) // 2
                page.paste(im.convert("L"), (x + off, y + off), im.getchannel("A"))
    d = ImageDraw.Draw(page)
    b = style["border"]
    if b:
        g = style["frame_gap"]
        d.rectangle([ox - g - b, oy - g - b, ox + 8 * sq + g + b - 1, oy + 8 * sq + g + b - 1], outline=style["ink"], width=b)
    if style["labels"]:
        try:
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", max(8, sq // 3))
        except OSError:
            font = ImageFont.load_default()
        files = "abcdefgh" if not flipped else "hgfedcba"
        for i in range(8):
            d.text((ox + i * sq + sq / 2, oy + 8 * sq + b + style["frame_gap"] + 3), files[i], font=font, fill=style["ink"], anchor="mt")
            rank = 8 - i if not flipped else i + 1
            d.text((ox - b - style["frame_gap"] - 4, oy + i * sq + sq / 2), str(rank), font=font, fill=style["ink"], anchor="rm")
    return page, (ox, oy, ox + 8 * sq, oy + 8 * sq)


# ------------------------------------------------------------ print / scan noise


def degrade(im: Image.Image, rng: random.Random) -> Image.Image:
    a = np.asarray(im, dtype=np.float32)
    h, w = a.shape
    # Ink spread or thin print.
    if rng.random() < 0.3:
        im = Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.MinFilter(3) if rng.random() < 0.5 else ImageFilter.MaxFilter(3))
        a = np.asarray(im, dtype=np.float32)
    # Paper tone (yellowed, grey) and contrast.
    paper = rng.uniform(190, 255)
    ink = rng.uniform(0, 60)
    a = ink + (a / 255.0) * (paper - ink)
    # Uneven lighting (scans, phone photos).
    if rng.random() < 0.4:
        gx = np.linspace(-1, 1, w)[None, :] * rng.uniform(-25, 25)
        gy = np.linspace(-1, 1, h)[:, None] * rng.uniform(-25, 25)
        a = a + gx + gy
    # Show-through from the reverse page.
    if rng.random() < 0.15:
        ghost = np.asarray(ImageOps.mirror(im).filter(ImageFilter.GaussianBlur(2)), dtype=np.float32)
        a = a - (255 - ghost) * rng.uniform(0.03, 0.12)
    # Grain.
    a = a + np.random.default_rng(rng.randint(0, 2**31)).normal(0, rng.uniform(0, 12), a.shape)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    # Blur / low resolution scan round trip.
    if rng.random() < 0.5:
        im = im.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.3)))
    if rng.random() < 0.4:
        f = rng.uniform(0.35, 0.8)
        im = im.resize((max(16, int(w * f)), max(16, int(h * f))), Image.BILINEAR).resize((w, h), Image.BILINEAR)
    # Binarised scans (old PDFs are often 1-bit): grey becomes a dither pattern.
    if rng.random() < 0.12:
        if rng.random() < 0.5:
            im = im.convert("1").convert("L")  # Floyd-Steinberg dither
        else:
            t = rng.randint(90, 150)
            im = im.point(lambda v: 255 if v > t else 0)
    # JPEG artefacts.
    if rng.random() < 0.5:
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=rng.randint(30, 92))
        im = Image.open(io.BytesIO(buf.getvalue())).convert("L")
    return im


# --------------------------------------------------------- tiles (app format)


def to_tiles(im: Image.Image, box, rng: random.Random, skew: bool) -> np.ndarray:
    x0, y0, x1, y1 = box
    sq = (x1 - x0) / 8
    # Detector imprecision: each edge off by up to ~8% of a square.
    j = lambda: rng.uniform(-0.08, 0.08) * sq  # noqa: E731
    x0, y0, x1, y1 = x0 + j(), y0 + j(), x1 + j(), y1 + j()
    if skew and rng.random() < 0.3:
        # Slight rotation of a scanned page.
        angle = rng.uniform(-1.2, 1.2)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        im = im.rotate(angle, resample=Image.BILINEAR, center=(cx, cy), fillcolor=255)
    crop = im.crop((round(x0), round(y0), round(x1), round(y1))).resize((BOARD, BOARD), Image.BILINEAR)
    a = np.asarray(crop, dtype=np.uint8)
    tiles = np.empty((64, TILE * TILE), dtype=np.uint8)
    for rank in range(8):
        for file in range(8):
            r = 7 - rank  # image row block (A1 at the bottom)
            tiles[rank * 8 + file] = a[r * TILE:(r + 1) * TILE, file * TILE:(file + 1) * TILE].ravel()
    return tiles


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--boards", type=int, default=2000)
    ap.add_argument("--out", default=os.path.join(HERE, "data", "book"))
    ap.add_argument("--shard", type=int, default=2000, help="boards per shard")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 1)
    ap.add_argument("--preview", help="write a contact sheet of rendered boards to this PNG and exit")
    a = ap.parse_args()

    rng = random.Random(a.seed)
    sources = load_sources()
    kinds = {}
    for s in sources:
        k = s.name.split(":")[0]
        kinds[k] = kinds.get(k, 0) + 1
    print(f"piece sources: {kinds}")
    # Diagram fonts are closest to real books: oversample them.
    weights = [4.0 if isinstance(s, DiagramFontSource) else 1.0 for s in sources]

    if a.preview:
        sheet = []
        for _ in range(a.boards):
            src = rng.choices(sources, weights)[0]
            labels = random_position(rng)
            im, box = render_board(labels, src, rng, rng.random() < 0.2)
            im = degrade(im, rng)
            tiles = to_tiles(im, box, rng, True)
            board = np.zeros((BOARD, BOARD), np.uint8)
            for k in range(64):
                r, f = 7 - k // 8, k % 8
                board[r * TILE:(r + 1) * TILE, f * TILE:(f + 1) * TILE] = tiles[k].reshape(TILE, TILE)
            sheet.append(board)
        cols = 4
        rows = (len(sheet) + cols - 1) // cols
        out = np.full((rows * (BOARD + 8), cols * (BOARD + 8)), 255, np.uint8)
        for i, b in enumerate(sheet):
            r, c = divmod(i, cols)
            out[r * (BOARD + 8):r * (BOARD + 8) + BOARD, c * (BOARD + 8):c * (BOARD + 8) + BOARD] = b
        os.makedirs(os.path.dirname(os.path.abspath(a.preview)), exist_ok=True)
        Image.fromarray(out).save(a.preview)
        print(f"wrote {a.preview}")
        return

    os.makedirs(a.out, exist_ok=True)
    n_shards = (a.boards + a.shard - 1) // a.shard
    jobs = [(i, min(a.shard, a.boards - i * a.shard), a.seed * 100003 + i, a.out) for i in range(n_shards)]
    if a.workers > 1:
        import multiprocessing as mp

        with mp.Pool(a.workers) as pool:
            for msg in pool.imap_unordered(write_shard, jobs):
                print(msg)
    else:
        for j in jobs:
            print(write_shard(j))


_SOURCES = None


def write_shard(job):
    """One shard per job, each with its own seed, so shards build in parallel."""
    global _SOURCES
    index, count, seed, out = job
    if _SOURCES is None:
        _SOURCES = load_sources(verbose=False)
    sources = _SOURCES
    weights = [4.0 if isinstance(s, DiagramFontSource) else 1.0 for s in sources]
    rng = random.Random(seed)
    np.random.seed(seed % 2**32)
    random.seed(seed)
    buf, lines = [], []
    for _ in range(count):
        src = rng.choices(sources, weights)[0]
        labels = random_position(rng)
        flipped = rng.random() < 0.2
        im, box = render_board(labels, src, rng, flipped)
        im = degrade(im, rng)
        buf.append(to_tiles(im, box, rng, True))
        # The model reads every board as if White were at the bottom (the app
        # resolves orientation afterwards), so a flipped diagram's tiles hold
        # the position rotated by 180 degrees.
        lines.append("".join(labels[::-1] if flipped else labels))
    base = os.path.join(out, f"shard-{index:04d}")
    np.concatenate(buf).tofile(base + ".bin")
    with open(base + ".labels", "w") as f:
        f.write("\n".join(lines) + "\n")
    return f"  {base} ({count} boards)"

if __name__ == "__main__":
    main()
