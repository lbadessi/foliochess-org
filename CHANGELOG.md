# Changelog

Notable changes to FolioChess. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
FolioChess is a website deployed continuously from `main`, and there are no numbered releases yet; this log groups
the work by date. The full history is in the [commit log](https://github.com/lbadessi/chess-ebook-reader/commits/main).

## [Unreleased]

### Changed
- License: GPL-3.0-or-later, instead of AGPL-3.0-or-later.

### Added
- Contributor documentation: CONTRIBUTING, Code of Conduct, security policy, issue and pull request templates.
- Continuous integration: typecheck, lint, unit tests and build on Node 22 and 24, and the end-to-end checks that
  need only the repository's own test books (`tests/e2e/run_all.py`).
- `docs/training.md`: how to retrain the models, and the licenses of the training assets.
- README screenshots, taken from the running app by `tests/e2e/readme_shots.py`.

### Fixed
- Diagram reading: a doubtful read is read again with its grid nudged a pixel or two each way, and the average is
  kept when it is clearly better (one king each, or every square read surely). A pixel's difference in where the grid
  fell could turn an outlined white king into a black one; on the test book this happened in Chrome on Linux.

### Security
- EPUB: links in a book's SVG could run script when clicked, through a `javascript:` URL with a tab or newline
  inside it, or through an SVG `<animate>`/`<set>` element. Both are now removed when the book is opened, and
  `tests/e2e/epub_sanitize.py` checks them.

## 2026-12-10

### Changed
- The sample book is now FolioChess's own: game 11 of the 2026 World Championship and 40 puzzles.

## 2026-12-09

### Added
- Puzzle book mode: a PDF's diagrams as exercises, solved against the book's own solutions, by chapter, with
  hints, review and saved progress.
- Optional automatic flip of the board to the side to move.
- Promotion piece choice, including underpromotion.
- `?gpu=1` runs the diagram models on the graphics card (WebGPU); `?prof=1` times the scan.

### Changed
- Faster scans: the models load while the reader is still in the Library, and each page's text is read once.
- Theme: the CSS's colours, fonts, sizes, spacing, radii and shadows are collected as tokens.

### Fixed
- The app no longer hangs when an older tab holds the database during an upgrade.

## 2026-12-08

### Added
- The side-to-move marker some books print beside a diagram is read from the page.

## 2026-12-05 to 2026-12-07

### Added
- EPUB books: chapters as scrolling text, diagrams found in the book's pictures.
- Clickable moves in EPUB and PDF text, replayed on the board; games that pass a diagram are checked against it,
  and a game split across two EPUB files goes on in the next one.
- Moves in LaTeX (`skak`) PDFs and in the OCR'd text of scanned PDFs.
- Export a book's game to Lichess as PGN.
- A draggable divider to resize the analysis window and board.

### Changed
- Stockfish stays as the reader last set it, on every move, diagram and book.

## 2026-12-02 to 2026-12-04

### Added
- First version: PDF reader, diagram finding and reading in the browser, Stockfish analysis.
- A trained diagram detector and a book-trained square classifier, with their training scripts.
- Each book is processed once in the background, several pages at a time in Web Workers.
- Credits & licenses, Privacy and Contact pages; misread-diagram reports.
- Scanned PDFs (pdf.js image decoders), persistent storage, side to move inferred from check.
- The FolioChess name, logo and link previews.
- AGPL-3.0-or-later license.

### Changed
- Stockfish starts off until the reader turns it on.
