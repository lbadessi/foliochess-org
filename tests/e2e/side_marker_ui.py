# Side-to-move markers on real book pages, end to end: the reader finds each diagram, reads the marker beside it, and
# the analysis board starts with that side to move (FEN, Lichess link, and the moves the board accepts).
#   py tests/e2e/side_marker_ui.py http://localhost:5173/ "<The Woodpecker Method.pdf>" ["<Polgar, Chess 5334 Problems.pdf>"]
# The books are copyrighted and stay out of the repo: the test cuts the pages it needs out of your copies (pypdf) into a
# temporary PDF. What it checks, page by page (expected sides read off each book's own solutions; see
# src/recognition/side-marker.ts for the two conventions):
#   Woodpecker p.12  text only, no diagram
#              p.23  introduction: four smaller diagrams set in two text columns (△ ▼ / ▼ △)
#              p.33  exercises 1-6, two columns (▼ △ △ / ▼ △ △)
#              p.213 six exercises whose markers are printed twice over each other (▼ ▼ △ / △ △ △)
#   Polgár     p.12  a scanned page: boards drawn with arrows beside them that are not markers
#              p.234 problems 1297-1302, all Black to move (grey square, arrow down)
#              p.300 problems 1693-1698, all White to move (empty square, arrow up)
#              p.900 games 4937-4942: White and Black mixed
import os, sys, tempfile, urllib.parse
from pypdf import PdfReader, PdfWriter
from playwright.sync_api import sync_playwright
from browser import launch

URL = sys.argv[1]
BOOKS = [
    {
        'name': 'Woodpecker',
        'pdf': sys.argv[2],
        'pages': [12, 23, 33, 213],
        'expect': {1: [], 2: ['w', 'b', 'b', 'w'], 3: ['b', 'w', 'w', 'b', 'w', 'w'], 4: ['b', 'b', 'w', 'w', 'w', 'w']},
        # (excerpt page, diagram in column order, a move of the side NOT to move, the solution's first move)
        'plays': [(3, 0, ('e1', 'e4'), ('h8', 'h2')),  # 1. Hamppe - Steinitz: 30...Rxh2+!
                  (3, 1, ('b8', 'c6'), ('f3', 'f8'))],  # 2. Steinitz - Wilson: 18.Rf8+!
    },
]
if len(sys.argv) > 3:
    BOOKS.append({
        'name': 'Polgar',
        'pdf': sys.argv[3],
        'pages': [12, 234, 300, 900],
        'expect': {1: None, 2: ['b'] * 6, 3: ['w'] * 6, 4: ['w', 'b', 'b', 'b', 'w', 'b']},  # 4938 (Diagram) 16...Nxg2!, ...
        'plays': [(2, 0, ('e5', 'f7'), ('e4', 'c5')),  # 1297: 1...Nc5+
                  (3, 0, ('c4', 'b4'), ('b3', 'a1'))],  # 1693: 1.Na1
    })

failures = []


def check(what, ok, detail=''):
    print(('  ok   ' if ok else '  FAIL ') + what + (f'  ({detail})' if detail and not ok else ''))
    if not ok:
        failures.append(what)


def stored(pg):
    return pg.evaluate("""async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result) })
      return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) })
    }""")


def in_columns(ds):
    """A page's diagrams in reading order: left column top to bottom, then the right column."""
    return sorted(ds, key=lambda d: (d['rect']['x'] + d['rect']['w'] / 2 > 0.5, d['rect']['y']))


def open_diagram(pg, d):
    box = pg.locator(f'.page[data-page="{d["page"]}"]')
    box.scroll_into_view_if_needed()
    pg.wait_for_timeout(400)
    b = box.bounding_box()
    r = d['rect']
    pg.mouse.dblclick(b['x'] + (r['x'] + r['w'] / 2) * b['width'], b['y'] + (r['y'] + r['h'] / 2) * b['height'])
    pg.wait_for_selector('.panel input[aria-label=FEN]', timeout=10000)
    pg.wait_for_timeout(300)


def fen(pg):
    return pg.locator('.panel input[aria-label=FEN]').input_value()


def drag(pg, a, b):
    s = pg.locator(f'.panel [data-square="{a}"]').bounding_box()
    t = pg.locator(f'.panel [data-square="{b}"]').bounding_box()
    pg.mouse.move(s['x'] + s['width'] / 2, s['y'] + s['height'] / 2)
    pg.mouse.down()
    for k in range(1, 11):
        pg.mouse.move(s['x'] + s['width'] / 2 + (t['x'] - s['x']) * k / 10, s['y'] + s['height'] / 2 + (t['y'] - s['y']) * k / 10)
        pg.wait_for_timeout(20)
    pg.mouse.up()
    pg.wait_for_timeout(300)


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    for book in BOOKS:
        print(book['name'])
        src = PdfReader(book['pdf'])
        out = PdfWriter()
        for n in book['pages']:
            out.add_page(src.pages[n - 1])
        path = os.path.join(tmp, f"{book['name']} excerpt.pdf")
        out.write(path)

        b = launch(p)
        pg = b.new_page(viewport={'width': 1500, 'height': 950})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(URL)
        pg.set_input_files('input[type=file]', path)
        pg.wait_for_selector('text=/Book processed/', timeout=600000)
        ds = stored(pg)
        for n, want in book['expect'].items():
            here = in_columns([d for d in ds if d['page'] == n])
            got = [d['sideToMove'] for d in here]
            src_ = [d['sideSource'] for d in here]
            marks = [(d.get('marker') or {}).get('confidence') for d in here]
            if want is None:
                # A scanned page whose arrows are not markers: whatever boards are found, no side comes from a marker.
                check(f'p.{book["pages"][n - 1]}: no side taken from a marker ({len(here)} boards)', all(s != 'marker' for s in src_), src_)
            elif not want:
                check(f'p.{book["pages"][n - 1]}: no diagram, no marker', not here, got)
            else:
                check(f'p.{book["pages"][n - 1]}: {len(want)} diagrams found', len(here) == len(want), len(here))
                check(f'p.{book["pages"][n - 1]}: side to move from each one\'s own marker {"".join(want)}',
                      got == want and all(s == 'marker' for s in src_), f'got {"".join(got)} from {src_}, confidence {marks}')

        for n, i, wrong, right in book['plays']:
            d = in_columns([d for d in ds if d['page'] == n])[i]
            side = d['sideToMove']
            open_diagram(pg, d)
            f0 = fen(pg)
            check(f'p.{book["pages"][n - 1]} #{i + 1}: the FEN says {side} to move', f0.split(' ')[1] == side, f0)
            href = urllib.parse.unquote(pg.locator('.panel .fen a').get_attribute('href') or '').replace('_', ' ')
            check(f'p.{book["pages"][n - 1]} #{i + 1}: the Lichess link has the same side to move', f' {side} ' in href, href)
            drag(pg, *wrong)
            check(f'p.{book["pages"][n - 1]} #{i + 1}: the other side cannot move first ({wrong[0]}-{wrong[1]})', fen(pg) == f0, fen(pg))
            drag(pg, *right)
            f1 = fen(pg)
            other = 'w' if side == 'b' else 'b'
            check(f'p.{book["pages"][n - 1]} #{i + 1}: the solution\'s first move plays ({right[0]}-{right[1]}), then {other} is to move',
                  f1 != f0 and f1.split(' ')[1] == other, f1)
        check('no page errors', not errors, errors)
        b.close()

print('PASS' if not failures else f'FAIL: {len(failures)}')
sys.exit(1 if failures else 0)
