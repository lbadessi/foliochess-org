<div align="center">

<img src="public/logo.svg" alt="FolioChess logo" width="72" height="72" />

# FolioChess

**Read the book. Play the position.**

Open a chess book in your browser. Every diagram is found and read for you;
double-tap one and it opens on a board with Stockfish.
Your books never leave your device.

[**Try it at foliochess.org →**](https://foliochess.org)

[![CI](https://github.com/lbadessi/chess-ebook-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/lbadessi/chess-ebook-reader/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)

<img src="docs/images/diagram.png" alt="A printed diagram in a PDF book, double-tapped: the same position on the analysis board, with Stockfish's best lines" width="900" />

<sub>A diagram from the <a href="public/samples/foliochess-sample.pdf">FolioChess sample book</a>, double-tapped: the position as read from the printed page, analyzed by Stockfish in the browser.</sub>

</div>

---

## Why FolioChess?

Chess books are full of positions you want to play through, but a PDF or EPUB is just a picture of a board. Setting
each position up by hand on another site is slow and error-prone, so most readers don't.

FolioChess does the setting up for you. It finds every diagram in the book, reads the pieces, works out which way up
the board is and whose move it is, and keeps the result. The moves printed in the text become links that play on the
board. Everything runs inside your browser: no upload, no account, no ads, free.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Configuration and debug flags](#configuration-and-debug-flags)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [FAQ](#faq)
- [Contributing](#contributing)
- [License and credits](#license-and-credits)

## Features

| | |
|---|---|
| 📖 **PDF and EPUB** | Reads DRM-free PDFs, including scanned books, and DRM-free EPUBs. |
| 🔎 **Every diagram, found and read** | A small detector model finds the diagrams on each page; a classifier reads all 64 squares. Each book is processed once, in the background, while you read. |
| ♟️ **Double-tap to analyze** | Any diagram opens on an analysis board with Stockfish 19, running on your device. |
| 🔗 **Clickable moves** | Moves printed in the text become links, in both EPUB and PDF (including LaTeX `skak` books and OCR'd scans). Each move is checked against the position it stands in, so prose that only looks like a move stays plain text. |
| 🧭 **Orientation and side to move** | From the board's a–h labels, pawn direction, captions ("White to move", also in French, German, Spanish and Dutch), the ▲/▼ markers some books print beside a diagram, or which king is in check. |
| ✏️ **Fix a misread** | An editor for any square the classifier got wrong; doubtful squares are outlined. Corrections are kept. |
| 🧩 **Puzzle book mode** | A PDF's diagrams become exercises, solved move by move against the book's own solutions, with hints, a review list and saved progress. |
| ♞ **Lichess** | Open any position on Lichess, or export a whole game from the book as PGN. Nothing is sent unless you click. |
| 🔒 **Private by design** | Books are stored in your browser (IndexedDB), identified by a SHA-256 of the file. No account, no cookies, no uploads. |
| 🙈 **No spoilers** | Stockfish stays off until you turn it on; then it stays on, across moves, books and reloads. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/home.png" alt="The FolioChess home page: open a PDF or EPUB, or try the sample book" /></td>
    <td width="50%"><img src="docs/images/reader.png" alt="A game in the book: the clicked move is highlighted in the text and played on the board, with Stockfish's lines" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Home.</b> Open a book or try the sample.</sub></td>
    <td align="center"><sub><b>Clickable moves.</b> The move in the text is played on the board.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/puzzles.png" alt="Puzzle book mode: a mate-in-one exercise from the sample book, with Hint and Solution buttons" /></td>
    <td width="50%"><img src="docs/images/diagram.png" alt="A printed diagram and the same position read onto the analysis board" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Puzzle book mode.</b> Solve the book's diagrams.</sub></td>
    <td align="center"><sub><b>Diagram reading.</b> Printed page left, board right.</sub></td>
  </tr>
</table>

Screenshots are taken from the running app by [`tests/e2e/readme_shots.py`](tests/e2e/readme_shots.py).

## Quick start

**Just want to use it?** Go to [foliochess.org](https://foliochess.org). No install.

**Run it locally.** You need [Node.js](https://nodejs.org/) 22.18 or newer.

```bash
git clone https://github.com/lbadessi/chess-ebook-reader.git
cd chess-ebook-reader
npm install        # also copies Stockfish, ONNX Runtime and pdf.js assets into public/vendor
npm run dev        # → http://localhost:5173
```

Open a PDF or EPUB, or click **Try a sample** on the home page.

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Static site in `dist/`, deployable to any static host |
| `npm run preview` | Serves the built site locally |
| `npm test` | Unit tests (`node --test`) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | [oxlint](https://oxc.rs/) |

End-to-end tests (Python and Playwright) are described in [CONTRIBUTING.md](CONTRIBUTING.md#tests).

## How it works

```mermaid
flowchart LR
    A[PDF or EPUB<br/>opened in the browser] --> B[Render pages<br/>pdf.js / EPUB HTML]
    B --> C[Find diagrams<br/>detector model]
    C --> D[Read 64 squares<br/>classifier model]
    D --> E[Check the position<br/>orientation, side to move]
    E --> F[(IndexedDB<br/>book, diagrams, corrections)]
    E --> G[Analysis board<br/>chess.js + Stockfish]
    B --> H[Link the moves<br/>in the text] --> G
```

1. **Render.** pdf.js draws each page (only the pages near the screen). An EPUB's chapters are shown as cleaned HTML.
2. **Find.** A small detector model finds every diagram on each page. You can also drag a box around one by hand.
   Only that region is rendered at high resolution.
3. **Read.** The board inside the box is cut into 64 squares. A small CNN (~1.3 MB) classifies each square as empty
   or one of 12 pieces.
4. **Check.** One king per side, no pawns on the first or last rank, the side not to move is not in check.
   Doubtful squares are outlined in the editor.
5. **Orientation.** From the a–h labels in the PDF's text layer when present, otherwise from pawn direction. A
   rotate button fixes the rest.
6. **Side to move.** From a caption or a printed marker near the diagram, or from which king is in check. Otherwise
   White, with a toggle.
7. **Moves.** Notation in the text is replayed with chess.js. Only legal moves become links; a game passing a
   diagram is checked against it.
8. **Analyze.** react-chessboard, chess.js and Stockfish 19 lite (single-threaded WebAssembly, in a Web Worker).

Pages are processed several at a time in a pool of Web Workers running ONNX Runtime Web. A book is identified by
the SHA-256 of its file, so reopening it, or another copy of the same file, is instant.

Both models were trained for this project on computer-generated pages; see [docs/training.md](docs/training.md) to
retrain them.

## Tech stack

| Area | Used |
|---|---|
| App | [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/) |
| Books | [pdf.js](https://github.com/mozilla/pdf.js) for PDFs, [fflate](https://github.com/101arrowz/fflate) to unzip EPUBs |
| Vision | [ONNX Runtime Web](https://onnxruntime.ai/) in Web Workers (WebAssembly, optional WebGPU) |
| Chess | [chess.js](https://github.com/jhlywa/chess.js), [react-chessboard](https://github.com/Clariity/react-chessboard), [Stockfish 19](https://github.com/nmrugg/stockfish.js) |
| Storage | IndexedDB via [idb](https://github.com/jakearchibald/idb) |
| Training | Python, PyTorch, exported to ONNX ([docs/training.md](docs/training.md)) |
| Hosting | Any static host; foliochess.org is served by Cloudflare (`wrangler.jsonc`) |

<details>
<summary><b>Project layout</b></summary>

```
src/
  library/       home page and the book list
  pdf/           PDF reader, page rendering, diagram finding, text layer
  epub/          EPUB reader, sanitizing, clickable moves (also used for PDFs)
  recognition/   vision worker: detector, square classifier, side-to-move markers
  chess/         SAN reading, notation, positions, PGN, auto-flip
  analysis/      analysis board, Stockfish, Lichess export
  puzzles/       puzzle book mode
  storage/       IndexedDB
  info/          credits, privacy and contact pages
public/models/   the two shipped ONNX models
public/samples/  sample books
scripts/         asset copying and test-book generators
training/        model training (Python)
tests/unit/      unit tests (node --test)
tests/e2e/       end-to-end checks (Python, Playwright)
```

</details>

## Configuration and debug flags

FolioChess needs no configuration, environment variables or API keys. A few URL parameters help when developing:

| Parameter | Effect |
|---|---|
| `?model=/path.onnx` | Use another square classifier (put the file in `public/`) |
| `?detector=classic` | Use the classic gradient/Hough board finder instead of the detector model |
| `?gpu=1` | Run the vision models on the graphics card with WebGPU |
| `?prof=1` | Time the scan's waits on pdf.js and the vision workers |
| `?sample=capablanca` | Offer *My Chess Career* as the sample book (used by the scan benchmark) |

## Known limitations

- **DRM-free books only.** FolioChess opens books you own; it does not remove copy protection.
- **No DJVU yet.** PDF and EPUB only.
- **Reading isn't perfect.** Unusual diagram fonts, poor scans or tiny diagrams can be misread. The editor fixes
  them, and the Contact page has a pre-filled misread report.
- **Side to move** falls back to White when the book doesn't say and the position doesn't tell; there is a toggle.
- **EPUB diagrams** must be pictures in the book. Diagrams set in a chess font as text are not read.
- **Puzzle book mode** is for PDFs.
- **Stockfish lite, single-threaded.** The engine runs in the browser and is weaker than a native multi-threaded
  Stockfish.
- **One browser, one library.** Books live in that browser's storage; there is no sync between devices yet, and
  clearing site data removes them.
- **Tested in Chromium.** The automated tests run in Chrome and Edge.

## Roadmap

- Notes and bookmarks
- DJVU books
- Optional sign-in and sync between devices

Ideas and requests are welcome in [issues](https://github.com/lbadessi/chess-ebook-reader/issues).

## FAQ

<details>
<summary><b>Is my book uploaded anywhere?</b></summary>

No. The book is opened, processed and stored inside your browser. The diagram models and Stockfish run on your
device. The only things that ever leave it are the ones you click: a position (FEN) for "Open in Lichess", or a
game's moves (PGN) for "Export game to Lichess". See the site's [Privacy page](https://foliochess.org/#/privacy).
</details>

<details>
<summary><b>Which books work best?</b></summary>

PDFs with a text layer give the best results: board labels fix the orientation and moves become links. Scanned PDFs
work too; diagrams are found from the picture, and OCR'd text is linked where it reads as moves. EPUBs work when their
diagrams are pictures.
</details>

<details>
<summary><b>A diagram was read wrong. What can I do?</b></summary>

Open it, press ✎ to edit the position, and fix the squares; the correction is saved. Reporting the misread from
the Contact page helps improve the models; it sends only the book's file name, the page and the position, never the
book.
</details>

<details>
<summary><b>Why is Stockfish off?</b></summary>

So it doesn't spoil the exercises. Turn it on once and it stays on everywhere until you turn it off.
</details>

<details>
<summary><b>Can I host my own copy?</b></summary>

Yes: `npm run build` gives a static site in `dist/` that works from any static host or sub-path. Under the GPL, if
you share a modified version, including by serving it to others as a website, share its source code too.
</details>

## Contributing

Contributions are welcome: bug reports with a book page that goes wrong, fixes, tests and ideas.
Please read [CONTRIBUTING.md](CONTRIBUTING.md) to set up, run the tests and send a pull request, and follow the
[Code of Conduct](CODE_OF_CONDUCT.md). Security issues: see [SECURITY.md](SECURITY.md).

## License and credits

FolioChess is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License, version 3 or (at your option) any later version. See
[LICENSE](LICENSE). The app runs in the browser, so serving a modified version as a website gives
its code to every visitor: the GPL then asks you to offer them its source code too.

Third-party parts keep their own licenses, listed on the site's [Credits page](https://foliochess.org/#/credits):
Stockfish (GPL-3.0, served unmodified as a separate program), pdf.js (Apache-2.0),
ONNX Runtime Web (MIT), fenshot (MIT), fflate (MIT), chess.js (BSD-2-Clause),
react-chessboard (MIT), React (MIT) and idb (ISC).
The fonts and piece sets used for training are downloaded at training time and are never
committed or shipped; only the trained weights are ([docs/training.md](docs/training.md)).

The sample book offered in the Library is `public/samples/foliochess-sample.pdf`: game 11 of the
2026 World Championship (Sindarov–Gukesh) and 40 original puzzles generated with Stockfish.

`public/samples/my-chess-career.pdf` (used by `tests/e2e/scan_timing.py` via `?sample=capablanca`) is *My Chess
Career* by J. R. Capablanca (1920) in the Chessage Classics edition. The original text is in the public domain; the
edition's new material is © 2026 Chessage, licensed under
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). It is not covered by
the GPL: share it unchanged and non-commercially, crediting Chessage.

Thanks to the authors of [fenshot](https://github.com/scoriiu/fenshot), whose tile format and training script were
the starting point for the square classifier, and to everyone behind Stockfish, pdf.js and Lichess.
