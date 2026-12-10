# FolioChess

Live at https://foliochess.org

Read chess books in your browser and analyze any diagram. Open a PDF or EPUB: every diagram is
found and read in the background, and a double-tap opens the position on an analysis board
with Stockfish. Everything runs on your device: the book never leaves the browser.
Free, no ads, no account.

Status: early. Works today: PDF reading (including scanned books), DRM-free EPUB reading (diagrams found in the book's pictures, and moves in the text that can be clicked to play them on the board), a trained diagram
detector, in-browser position recognition, position checks, orientation and side-to-move
detection, an edit-position mode for misreads, Stockfish analysis, and a local library
(IndexedDB) that remembers books, diagrams, corrections and reading position.
Each book is processed once, several pages at a time in Web Workers; reopening it is instant.
Next: notes and bookmarks, EPUB/DJVU, then optional sign-in and sync.

Feedback and bug reports: open an issue, or use the Contact page on the site.

## Run it

```bash
npm install        # also copies Stockfish, the model and ONNX Runtime into public/vendor
npm run dev        # http://localhost:5173
npm run build      # static site in dist/, deployable to any static host
```

## How it works

1. **Render**: pdf.js draws each page (only pages near the screen).
2. **Find**: a small detector model finds every diagram on each page (you can also drag a box
   around one by hand); only that region is rendered at high resolution.
3. **Read**: the board is found inside the box and cut into 64 squares; a small CNN
   (ONNX Runtime Web, ~1.3 MB) classifies each square as empty or one of 12 pieces.
4. **Check**: one king per side, no pawns on the first or last rank, the side not to move
   is not in check. Doubtful squares are outlined in the editor.
5. **Orientation**: from the a–h labels in the PDF's text layer when present, otherwise
   from pawn direction; a rotate button fixes the rest.
6. **Side to move**: from captions like "White to move" / "Black to play" (also FR, DE, ES, NL)
   near the diagram, otherwise White, with a toggle.
7. **Analyze**: react-chessboard + chess.js + Stockfish 19 lite (single-threaded, Web Worker).

A book is identified by the SHA-256 of its file, so reopening it (or another copy of the
same file) restores its diagrams instantly.

## Diagram detector

`training/train_detector.py` is a small single-class detector in the CenterNet style
(our own code, ~0.6M parameters, 2.4 MB ONNX). It looks at a whole page once at 384x512
and returns the 8x8 square area of each diagram, in about a tenth of a second.
It is trained on synthetic book pages from `training/generate_pages.py`: one or two
columns of text, move lists, headings, captions, diagrams drawn with every piece set and
diagram font of the square classifier, and look-alikes (tables, non-8x8 grids, figures).

```bash
python3 training/generate_pages.py --pages 8 --preview training/out/pages.png
python3 training/generate_pages.py --pages 5000      # ~5 minutes on 4 cores
python3 training/train_detector.py                    # ~18 minutes on 4 CPU cores; writes training/out/detector.onnx
```

`training/train_detector_colab.ipynb` does a larger run on a free Kaggle/Colab GPU.
The shipped `public/models/detector-v1.onnx` was trained on CPU (5,000 pages, 12 epochs):
99% of diagrams found on held-out generated pages; on Capablanca's *Chess Fundamentals*
it finds all 58 diagrams the classic finder found plus 8 it missed, with no false finds.

The classic gradient/Hough board finder (`src/pdf/detect-core.ts`) is still used as a
fallback if the model can't load, joins in for "Find diagrams" on a single page, gives a
second opinion when a detected board reads poorly, and can be forced with `?detector=classic`.

## Recognition model

The app ships with the baseline square classifier from
[fenshot](https://github.com/scoriiu/fenshot) (MIT). `training/` builds our own
book-trained model in the same input/output format, so it is a drop-in replacement:

```bash
pip install pillow numpy cairosvg torch onnx onnxscript
python3 training/fetch_assets.py                  # lichess piece sets + CTAN diagram fonts
python3 training/generate.py --boards 16 --preview training/out/preview.png
python3 training/generate.py --boards 40000       # book-style diagrams with print/scan noise
python3 training/train.py                         # writes training/out/tilenet.onnx
```

Or open `training/train_colab.ipynb` on Google Colab or Kaggle for a free GPU.
To try a model in the app without shipping it: put it in `public/` and open
`http://localhost:5173/?model=/your-model.onnx`.

## Tests

```bash
python3 scripts/make_test_pdf.py tests/fixtures/test-book.pdf   # test book with known positions
pip install playwright
python3 tests/e2e/manual_select.py http://localhost:5173/ tests/fixtures/test-book.pdf [model-url]
python3 tests/e2e/auto_scan.py http://localhost:5173/ tests/fixtures/test-book.pdf
```

## Licenses (to decide before publishing)

The repository is private and has no license yet. Components:
Stockfish.js (GPL-3.0), pdf.js (Apache-2.0), chess.js (BSD-2), react-chessboard (MIT),
ONNX Runtime Web (MIT), fenshot model and training script (MIT).
Training fonts and piece sets are downloaded at training time and never committed or shipped.

## License

FolioChess is free software: you can redistribute it and/or modify it under the terms of the
GNU Affero General Public License, version 3 or (at your option) any later version. See
[LICENSE](LICENSE). If you run a modified version as a website, the AGPL asks you to offer
your users its source code.

Third-party parts keep their own licenses, listed on the site's Credits page:
Stockfish (GPL-3.0, served unmodified as a separate program), pdf.js (Apache-2.0),
ONNX Runtime Web (MIT), fenshot (MIT), fflate (MIT), chess.js (BSD-2-Clause),
react-chessboard (MIT), React (MIT) and idb (ISC).

The sample book offered in the Library is `public/samples/foliochess-sample.pdf`: game 11 of the
2026 World Championship (Sindarov–Gukesh) and 40 original puzzles generated with Stockfish.

`public/samples/my-chess-career.pdf` (used by `tests/e2e/scan_timing.py` via `?sample=capablanca`) is *My Chess Career* by J. R. Capablanca (1920) in the
Chessage Classics edition. The original text is in the public domain; the edition's new
material is © 2026 Chessage, licensed under
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). It is not covered by
the AGPL: share it unchanged and non-commercially, crediting Chessage.
