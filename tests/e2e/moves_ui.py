# Clickable moves, end to end in the reader: every main-line move of Simple Chess examples 38, 40 and 42 is clicked
# and stepped through on the analysis board, and the board is checked against an independent replay at every ply.
#   python tests/e2e/moves_ui.py [http://localhost:5173/] [simple-chess.epub]     (needs the dev server)
#
# Without a book, the book is built here from tests/fixtures/moves-simple-chess.html as an EPUB with blank pictures,
# and the diagrams are saved as the app had read them from the real book's pictures
# (tests/fixtures/moves-simple-chess.json), as a reader's library would hold them; then the book is opened from the
# library, as on any later visit. With the real book (Dover's EPUB of Simple Chess, not in the repository), the app
# reads its diagrams itself, which takes a few minutes.
import io, json, os, re, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright
from browser import launch

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
REAL = sys.argv[2] if len(sys.argv) > 2 else None
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures')
START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def blank_png(w=40, h=40):
    raw = b''.join(b'\x00' + b'\xff' * w * 3 for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


def build_epub(html, images):
    body = html.replace('.jpg"', '.png"').replace('<br/>', '<br />')
    xhtml = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Open files</title></head>'
             f'<body><h1>Open files</h1>{body}</body></html>')
    items = ''.join(f'<item id="i{i}" href="images/{n}" media-type="image/png"/>' for i, n in enumerate(images))
    opf = ('<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Moves test book</dc:title><dc:identifier id="id">moves-test</dc:identifier></metadata>'
           f'<manifest><item id="ch" href="chapter.xhtml" media-type="application/xhtml+xml"/>{items}</manifest><spine><itemref idref="ch"/></spine></package>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('OEBPS/content.opf', opf)
        z.writestr('OEBPS/chapter.xhtml', xhtml)
        for n in images:
            z.writestr(f'OEBPS/images/{n}', blank_png())
    return buf.getvalue()


SEED = """
async ({ diagrams }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result); r.onerror = rej })
  const get = (store, op) => new Promise((res) => { const q = op(db.transaction(store, 'readwrite').objectStore(store)); q.onsuccess = () => res(q.result) })
  const [hash] = await get('books', (s) => s.getAllKeys())
  for (const [img, d] of Object.entries(diagrams)) {
    await get('diagrams', (s) => s.put({ id: 'test-' + img, bookHash: hash, page: 1, img: 'OEBPS/images/' + img.replace('.jpg', '.png'),
      rect: { x: 0, y: 0, w: 1, h: 1 }, placement: d.placement, orientation: 'white', sideToMove: d.side, sideSource: d.source,
      minConfidence: 0.99, confidences: [], corrected: false, createdAt: 0, updatedAt: 0 }))
  }
  return hash
}
"""

# Positions after each move, by a separate replay of the expected moves (chess.js in strict SAN mode).
ORACLE = """
async ({ fen, sans }) => {
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const g = new Chess(fen)
  return [g.fen(), ...sans.map((s) => (g.move(s, { strict: true }), g.fen()))]
}
"""


def fen(pg):
    return pg.locator('.panel input[aria-label=FEN]').input_value()


def current_index(pg):
    """Which main-line span of the text is highlighted (-1: none)."""
    return pg.evaluate("Array.from(document.querySelectorAll('.epub-text span.mv.main')).findIndex((s) => s.classList.contains('current'))")


def button(pg, label):
    pg.locator(f'.panel button[aria-label="{label}"]').click()
    pg.wait_for_timeout(60)


def first_after(pg, anchor):
    """Index among the main-line spans of the first one after an example's anchor (its diagram, or its heading)."""
    return pg.evaluate("""({ img, text }) => {
      const all = Array.from(document.querySelectorAll('.epub-text span.mv.main'))
      const a = img ? document.querySelector(`.epub-fig[data-img*="/${img}."]`) : Array.from(document.querySelectorAll('.epub-text p')).find((p) => p.textContent.includes(text))
      return a ? all.findIndex((s) => a.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) : -1
    }""", {'img': anchor.get('img'), 'text': anchor.get('text')})


def example(pg, key, ex, spans, offset):
    n = len(ex['sans'])
    tokens = [spans.nth(offset + i).inner_text() for i in range(n)]
    # The text is shown as printed: "0-0" for O-O, and the scan's "Oc2" for Qc2.
    printed = [re.sub(r'^O(?=[a-h])', 'Q', t.replace('0-0', 'O-O')) for t in tokens]
    check(f'example {key}: its {n} moves are links, in order', printed == [s.rstrip('+#') for s in ex['sans']], tokens)
    name = f'example {key}'
    first = spans.nth(offset)
    first.scroll_into_view_if_needed()
    first.click()
    pg.wait_for_timeout(400)
    sub = pg.locator('.panel .analysis-title .muted').inner_text()
    want1 = f"{ex['first_ply'] // 2 + 1}.{ex['sans'][0]}"
    check(f'{name}: clicking the first move opens it from the game ({want1})', sub.startswith(want1) and 'from the game' in sub, sub)
    button(pg, 'First move')
    start = fen(pg)
    if ex['diagram']:
        check(f'{name}: the line starts from the diagram, not from the starting position', start.split()[0] != START and current_index(pg) == -1, start)
    else:
        check(f'{name}: the game starts from the starting position', start.split()[0] == START, start)
    oracle = pg.evaluate(ORACLE, {'fen': start, 'sans': ex['sans']})
    moves = pg.locator('.panel .movelist button.move')
    check(f'{name}: the move list holds the whole line ({n} moves)', moves.count() == n and moves.nth(n - 1).inner_text() == ex['sans'][-1].replace('O-O', 'O-O'), (moves.count(), moves.nth(moves.count() - 1).inner_text() if moves.count() else None))
    # Forward through every move: the board, and the move highlighted in the book.
    bad = []
    for i in range(1, n + 1):
        button(pg, 'Next move')
        if fen(pg) != oracle[i] or current_index(pg) != offset + i - 1:
            bad.append((i, ex['sans'][i - 1], fen(pg), current_index(pg) - offset + 1))
    check(f'{name}: stepping forward, every position and highlighted move is right', not bad, bad[:3])
    check(f'{name}: the line ends at its last move', pg.locator('.panel button[aria-label="Next move"]').is_disabled())
    # Backward.
    for _ in range(3):
        button(pg, 'Previous move')
    check(f'{name}: stepping back three moves', fen(pg) == oracle[n - 3] and current_index(pg) == offset + n - 4, (fen(pg), current_index(pg)))
    # Any move by clicking it in the book; later moves stay reachable.
    bad = []
    for i in range(n):
        s = spans.nth(offset + i)
        s.scroll_into_view_if_needed()
        s.click()
        pg.wait_for_timeout(120)
        if fen(pg) != oracle[i + 1] or current_index(pg) != offset + i:
            bad.append((i + 1, ex['sans'][i], fen(pg)))
    check(f'{name}: clicking each move in the book shows its position', not bad, bad[:3])
    mid = offset + n // 2
    spans.nth(mid).click()
    pg.wait_for_timeout(200)
    button(pg, 'Last move')
    check(f'{name}: from a middle move, the last move is still reachable', fen(pg) == oracle[n] and current_index(pg) == offset + n - 1, fen(pg))
    button(pg, 'First move')
    check(f'{name}: back to the start resets the board and the highlight', fen(pg) == oracle[0] and current_index(pg) == -1, (fen(pg), current_index(pg)))


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    fixture = json.load(open(os.path.join(FIX, 'moves-simple-chess.json'), encoding='utf-8'))
    html = open(os.path.join(FIX, 'moves-simple-chess.html'), encoding='utf-8').read()
    book = REAL or os.path.join(tmp, 'moves-test-book.epub')
    if not REAL:
        open(book, 'wb').write(build_epub(html, [k.replace('.jpg', '.png') for k in fixture['diagrams']]))

    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(1000)
    pg.set_input_files('input[type=file]', book)
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=900000)
    if not REAL:
        pg.evaluate(SEED, {'diagrams': fixture['diagrams']})
        pg.goto(URL)
        pg.locator('button.continue').first.click()
        pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function('window.__moves && window.__moves.moves > 0', timeout=120000)
    pg.wait_for_timeout(3000 if REAL else 500)
    print('Simple Chess examples 38, 40, 42 in the reader' + (f' ({os.path.basename(REAL)})' if REAL else ''))
    stats = pg.evaluate('window.__moves')
    spans = pg.locator('.epub-text span.mv.main')
    if not REAL:
        check('no main-line move reported unplayable', stats['problems'] == [], stats['problems'])
        total = sum(len(ex['sans']) for ex in fixture['examples'].values())
        check(f'every main-line move is a link ({total})', spans.count() == total, spans.count())
    for key, ex in fixture['examples'].items():
        offset = first_after(pg, ex['anchor'])
        check(f'example {key}: found in the book', offset >= 0, offset)
        if offset >= 0:
            example(pg, key, ex, spans, offset)
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
