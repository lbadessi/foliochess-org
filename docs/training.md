# Training the models

FolioChess ships two small ONNX models, both trained for this project on computer-generated book pages and
diagrams. You only need this page if you want to retrain or improve them; the app runs without Python.

| Model | File | What it does | Size |
|---|---|---|---|
| Diagram detector | `public/models/detector-v1.onnx` | Finds the 8×8 board area of every diagram on a whole page | 2.4 MB |
| Square classifier | `public/models/book-tiles-v2.onnx` | Labels each of the 64 squares: empty or one of 12 pieces | 1.3 MB |

Both run in the browser with ONNX Runtime Web, in Web Workers (`src/recognition/vision.worker.ts`).

## Setup

```bash
pip install pillow numpy cairosvg torch onnx onnxscript
python3 training/fetch_assets.py      # piece sets and diagram fonts, into training/assets/ (git-ignored)
```

Everything the scripts write (`training/assets`, `training/data`, `training/out`) is git-ignored.

## Diagram detector

`training/train_detector.py` is a small single-class detector in the CenterNet style (our own code, about 0.6M
parameters). It looks at a whole page once at 384×512 and returns the board area of each diagram, in about a tenth
of a second. It is trained on synthetic book pages from `training/generate_pages.py`: one or two columns of text,
move lists, headings, captions, diagrams drawn with every piece set and diagram font of the square classifier, and
look-alikes (tables, non-8×8 grids, figures).

```bash
python3 training/generate_pages.py --pages 8 --preview training/out/pages.png   # look at a few pages first
python3 training/generate_pages.py --pages 5000      # ~5 minutes on 4 cores
python3 training/train_detector.py                    # ~18 minutes on 4 CPU cores; writes training/out/detector.onnx
```

`training/train_detector_colab.ipynb` does a larger run on a free Kaggle or Colab GPU.
`training/eval_detector_pages.py` scores a detector on generated pages.

The shipped `detector-v1.onnx` was trained on CPU (5,000 pages, 12 epochs): 99% of diagrams found on held-out
generated pages; on Capablanca's *Chess Fundamentals* it finds all 58 diagrams the classic finder found plus 8 it
missed, with no false finds.

The classic gradient/Hough board finder (`src/pdf/detect-core.ts`) is still used as a fallback if the model can't
load, joins in for "Find diagrams" on a single page, gives a second opinion when a detected board reads poorly, and
can be forced with `?detector=classic`.

## Square classifier

The classifier uses the tile format of [fenshot](https://github.com/scoriiu/fenshot) (MIT): the board resized to
256×256 grayscale and cut into 64 tiles. `training/generate.py` draws book-style diagrams with print and scan noise;
`training/train.py` trains on them.

```bash
python3 training/generate.py --boards 16 --preview training/out/preview.png
python3 training/generate.py --boards 40000
python3 training/train.py                         # writes training/out/tilenet.onnx
```

Or open `training/train_colab.ipynb` on Google Colab or Kaggle for a free GPU. The notebooks are generated from the
scripts by `training/build_notebook.py`.

## Trying a model in the app

Put the `.onnx` file in `public/` and open `http://localhost:5173/?model=/your-model.onnx`. fenshot's original
baseline classifier is also served, for comparison: `?model=vendor/models/chess-tiles-v2.onnx`.

## Training assets and their licenses

The piece sets and fonts are **training input only**: `fetch_assets.py` downloads them at training time, and they
are never committed to this repository or shipped with the site. Only the trained weights ship.

| Source | What | License |
|---|---|---|
| [lichess piece sets](https://github.com/lichess-org/lila/blob/master/COPYING.md) | SVG piece sets | Per set, listed in `SETS` in `fetch_assets.py`: GPL, Apache-2.0, CC BY 4.0, freeware, non-commercial (NC) or unclear |
| [Noto Sans Symbols 2](https://fonts.google.com/noto/specimen/Noto+Sans+Symbols+2) | Unicode chess glyphs | SIL OFL 1.1 |
| [DejaVu fonts](https://dejavu-fonts.github.io/) | Unicode chess glyphs | Bitstream Vera / public domain |
| [CTAN enpassant](https://ctan.org/pkg/enpassant) | 26 chess diagram fonts | LPPL; check each font's author before commercial use |
| [CTAN skaknew](https://ctan.org/pkg/skaknew) | The LaTeX `skak` diagram fonts | LPPL |

`python3 training/fetch_assets.py --commercial-safe` skips the sets marked non-commercial or unclear.
