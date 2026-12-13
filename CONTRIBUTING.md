# Contributing to FolioChess

Thank you for helping. FolioChess is a small project, so a clear bug report with the page that goes wrong is often
as valuable as code.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a misread diagram or a move that doesn't link.** These are the most useful reports. Use the
  [misread diagram](https://github.com/lbadessi/chess-ebook-reader/issues/new?template=misread_diagram.yml) or [bug report](https://github.com/lbadessi/chess-ebook-reader/issues/new?template=bug_report.yml)
  form. Please **don't attach copyrighted books**: give the book's title and edition, the page, and a screenshot of
  the diagram or the text.
- **Fix a bug or add a test.** Issues labelled `good first issue` are a good start.
- **Suggest a feature** with the [feature request](https://github.com/lbadessi/chess-ebook-reader/issues/new?template=feature_request.yml) form. For anything
  large, open an issue first so we can agree on the approach before you write it.
- **Improve the models.** See [docs/training.md](docs/training.md).

## Development setup

You need [Node.js](https://nodejs.org/) 22.18 or newer. Python 3 is only needed for the end-to-end tests and for
training.

```bash
git clone https://github.com/lbadessi/chess-ebook-reader.git
cd chess-ebook-reader
npm install        # postinstall copies Stockfish, ONNX Runtime and pdf.js assets into public/vendor
npm run dev        # http://localhost:5173
```

No environment variables, keys or accounts are needed. If `public/vendor` is ever missing, `npm run dev` and
`npm run build` copy it again (`scripts/copy-assets.mjs`).

The [README](README.md#how-it-works) explains how a book goes from file to board, and has the project layout. Most
files start with a comment saying what they do and why; read it before changing the file.

## Tests

Before you open a pull request, run:

```bash
npm run typecheck
npm run lint
npm test           # unit tests, node --test (not vitest)
npm run build
```

CI runs the same on Node 22 and 24.

### End-to-end tests

The end-to-end checks are Python scripts that drive the app in a browser with Playwright. They use Chrome or Edge
already installed on your machine (`tests/e2e/browser.py`), so no browser download is needed.

```bash
pip install playwright
npm run dev                                   # in another terminal
python tests/e2e/run_all.py http://localhost:5173/
```

Run them from the repository root. Use `http://localhost:<port>`, not `127.0.0.1`. Set `HEADED=1` to watch the
browser. `run_all.py` runs every check that needs only the books in `tests/fixtures/`; CI runs it too.

Other scripts in `tests/e2e/` take a real book as an argument (for example `pdf_fundamentals_ui.py` with
Capablanca's *Chess Fundamentals*, or `puzzle_book_ui.py` with *The Woodpecker Method*). Those books are not in the
repository and can't be: they're copyrighted. Run them with your own copy if you have one; each script's first lines
say what it needs.

### Changes to move linking or diagram reading

Clickable moves (`src/epub/moves.ts`, `src/chess/san.ts`, `src/pdf/textlayer.ts`) and diagram reading are tuned
against real books, where a small change can fix one book and break another. For these changes:

- Add a regression test: a unit test in `tests/unit/`, or a fixture in `tests/fixtures/` with the e2e check that
  uses it. Fixtures must not reproduce a book's prose: keep the moves and the markup, and paraphrase or replace the
  words, as `tests/fixtures/moves-simple-chess.html` does.
- If you can, run the scan scripts on real books before and after, and say in the pull request how many moves were
  linked and how many were unplayable, before and after.

## Code style

- TypeScript, React function components, no semicolons, single quotes, 2-space indent. `npm run lint` and
  `npm run typecheck` must pass.
- Comments say *why*, in plain sentences. Keep the comment at the top of a file up to date when you change what the
  file does.
- Keep it small. Please discuss before adding a dependency: everything ships to the reader's browser.
- Keep the promises the app makes:
  - **Books never leave the device.** No code may upload a book or anything read from it. The only network calls are
    the ones the reader clicks (Lichess).
  - **Stockfish is off until the reader turns it on**, and the choice is kept app-wide.
  - **No DRM circumvention.** FolioChess opens DRM-free books only.
- A book's HTML is untrusted: anything shown from an EPUB goes through the sanitizer in `src/epub/epub.ts`
  (`tests/e2e/epub_sanitize.py` checks it).

## Commits and pull requests

- Branch from `dev` and open the pull request against `dev`. `main` is what foliochess.org serves.
- Commit messages start with the area, then say what changed for the reader:
  `Moves: read a pawn move with a stray space ("13. a 4")`, `EPUB: explain when a book has no pictures at all`.
- One change per pull request. Fill in the template: what changed, why, and how you tested it. Include a screenshot
  for anything visible.
- By contributing, you agree that your contribution is licensed under the
  [GNU GPL v3 or later](LICENSE), like the rest of the project.

## Questions

Open an issue, or use the [Contact page](https://foliochess.org/#/contact) on the site.
