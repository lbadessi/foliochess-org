"""Download piece sets and diagram fonts used as training input.

Assets are training input only: they are never committed or shipped with the
app; only the trained weights ship. See docs/recognizer-research (licenses).

    python3 training/fetch_assets.py            # into training/assets/
    python3 training/fetch_assets.py --no-fonts # lichess SVG sets only

Font downloads come from CTAN and the En Passant site; if a host is
unreachable the script skips it and carries on. You can also drop any
chess diagram font (.ttf/.otf/.pfb using the common Alpha/Marroquin
keyboard layout) into training/assets/fonts/ by hand.
"""

import argparse
import io
import os
import sys
import urllib.request
import zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")
LILA = "https://raw.githubusercontent.com/lichess-org/lila/master/public/piece/{set}/{piece}.svg"
PIECES = [c + p for c in "wb" for p in "KQRBNP"]

# Only sets that look like printed pieces; novelty sets (letters, shapes,
# pixel art) would waste model capacity on styles books never use.
# Licenses: see lichess COPYING.md. Non-commercial sets are marked NC: drop
# them with --commercial-safe if the app ever charges money.
SETS = {
    "cburnett": "GPLv2+", "merida": "GPLv2+", "alpha": "NC", "leipzig": "freeware",
    "companion": "freeware", "chess7": "freeware", "staunty": "NC", "maestro": "NC",
    "fresca": "NC", "cardinal": "NC", "gioco": "NC", "tatiana": "NC", "dubrovny": "NC",
    "california": "NC", "chessnut": "Apache-2.0", "kosal": "CC-BY-4.0",
    "riohacha": "unclear", "governor": "unclear", "icpieces": "NC", "mpchess": "GPLv3+",
    "reillycraig": "unclear", 
}
COMMERCIAL_SAFE = {"GPLv2+", "GPLv3+", "AGPLv3+", "MIT", "Apache-2.0", "CC0", "CC-BY-4.0", "CC-BY-SA-4.0", "freeware"}

# Ordinary fonts that contain the Unicode chess glyphs (U+2654..265F).
UNICODE_FONTS = {
    "NotoSansSymbols2-Regular.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssymbols2/NotoSansSymbols2-Regular.ttf",  # OFL
}
DEJAVU_ZIP = "https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/dejavu-fonts-ttf-2.37.zip"  # free license

FONT_ZIPS = [
    # CTAN "enpassant" bundle: 26 Type 1 diagram fonts (LPPL; check authors before commercial use).
    "https://mirrors.ctan.org/fonts/chess/enpassant.zip",
    # CTAN skak fonts (LPPL), the LaTeX book standard.
    "https://mirrors.ctan.org/fonts/chess/skaknew.zip",
]


def get(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "chess-ebook-reader-training"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_sets(commercial_safe: bool):
    ok = 0
    for name, lic in SETS.items():
        if commercial_safe and lic not in COMMERCIAL_SAFE:
            continue
        d = os.path.join(ROOT, "pieces", name)
        if os.path.exists(os.path.join(d, "bP.svg")):
            ok += 1
            continue
        os.makedirs(d, exist_ok=True)
        try:
            for p in PIECES:
                with open(os.path.join(d, p + ".svg"), "wb") as f:
                    f.write(get(LILA.format(set=name, piece=p)))
            ok += 1
        except Exception as e:  # noqa: BLE001 - a missing set is fine
            print(f"  skip set {name}: {e}")
            for f in os.listdir(d):
                os.remove(os.path.join(d, f))
            os.rmdir(d)
    print(f"piece sets: {ok}")


def fetch_unicode_fonts():
    d = os.path.join(ROOT, "unicode")
    os.makedirs(d, exist_ok=True)
    for name, url in UNICODE_FONTS.items():
        if not os.path.exists(os.path.join(d, name)):
            try:
                with open(os.path.join(d, name), "wb") as f:
                    f.write(get(url))
            except Exception as e:  # noqa: BLE001
                print(f"  skip {name}: {e}")
    if not os.path.exists(os.path.join(d, "DejaVuSans.ttf")):
        try:
            with zipfile.ZipFile(io.BytesIO(get(DEJAVU_ZIP, timeout=120))) as z:
                for n in z.namelist():
                    if n.endswith(("/DejaVuSans.ttf", "/DejaVuSerif.ttf", "/DejaVuSansMono.ttf")):
                        with open(os.path.join(d, os.path.basename(n)), "wb") as f:
                            f.write(z.read(n))
        except Exception as e:  # noqa: BLE001
            print(f"  skip DejaVu: {e}")
    print(f"unicode fonts: {len(os.listdir(d))}")


def fetch_fonts():
    d = os.path.join(ROOT, "fonts")
    os.makedirs(d, exist_ok=True)
    for url in FONT_ZIPS:
        try:
            data = get(url, timeout=120)
        except Exception as e:  # noqa: BLE001
            print(f"  skip {url}: {e}")
            continue
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for n in z.namelist():
                if n.lower().endswith((".pfb", ".ttf", ".otf")):
                    with open(os.path.join(d, os.path.basename(n)), "wb") as f:
                        f.write(z.read(n))
    print(f"fonts: {len([f for f in os.listdir(d) if f.lower().endswith(('.pfb', '.ttf', '.otf'))])} files in {d}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fonts", action="store_true")
    ap.add_argument("--commercial-safe", action="store_true", help="skip non-commercial / unclear sets")
    a = ap.parse_args()
    fetch_sets(a.commercial_safe)
    fetch_unicode_fonts()
    if not a.no_fonts:
        fetch_fonts()
    sys.exit(0)
