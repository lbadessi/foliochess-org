# Clickable moves in a scanned PDF, end to end: Karpov-Larsen, Montreal 1979, on page 17 of Larsen's Best Games (a
# scan ClearScanned by Acrobat: the text layer is OCR, with the figurines misread as "tlJ", "'if", "l:t", "�"... and
# squares as "dS", "fbS"). The game's moves on the page are interrupted by notes and three diagrams and run over both
# columns; the move list must hold all of them, from 1.e4 to 16.a6, in order, each the book's move in its position.
#   py tests/e2e/pdf_larsen_ui.py http://localhost:5173/ "Larsen Best Games-17.pdf"    (the page alone; ~30 s)
#   py tests/e2e/pdf_larsen_ui.py http://localhost:5173/ "Larsen Best Games.pdf"       (the whole book; the game
#                                                                                       goes on to page 18; ~5 min)
# Checks: the first click opens the game; the line starts from the starting position; stepping forward, every
# position is the book's (replayed independently from the SAN below) and its move is highlighted on page 17; the
# last move is reachable (and, for the page alone, is the line's end); stepping back; clicking each move in the text;
# the three diagrams sit after the plies the book prints them at and show those positions; Stockfish stays off.
import sys
from playwright.sync_api import sync_playwright
from browser import launch

URL, BOOK = sys.argv[1], sys.argv[2]
START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
# As the page prints it (the book's own notation, with its annotations removed).
SANS = 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Bd2 Bg4 Be2 Bxe2 Ncxe2 Qb6 Nf3 Nbd7 O-O e6 c4 Be7 b4 O-O a4 c6 Qc2 Qc7 Rfe1 b6 a5 Rfb8 a6'.split()
# Diagrams printed after 5.Bd2, 12...c6 and 15...Rfb8.
DIAGRAMS = [9, 24, 30]
failures = []

ORACLE = """
async ({ sans }) => {
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const g = new Chess()
  return [g.fen(), ...sans.map((s) => (g.move(s, { strict: true }), g.fen()))]
}
"""

CURRENT = """
() => {
  const items = (window.__layers || []).flatMap((l) => Array.from(l.querySelectorAll('span.mv, i.pdf-fig')).map((el) => ({ el, page: Number(l.dataset.page) })))
  const at = items.findIndex((x) => x.el.classList.contains('current'))
  if (at < 0) return null
  const local = Array.from(items[at].el.closest('.textLayer').querySelectorAll('span.mv')).indexOf(items[at].el)
  return { at, page: items[at].page, local, attached: items[at].el.isConnected, title: items[at].el.title }
}
"""

FIGS = """
async () => {
  const items = (window.__layers || []).flatMap((l) => Array.from(l.querySelectorAll('span.mv, i.pdf-fig')))
  const stored = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => {
    const q = r.result.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) } })
  const byId = new Map(stored.map((d) => [d.id, d.placement]))
  return items.map((el, at) => el.matches('i.pdf-fig') ? { at, placement: byId.get(el.dataset.id) } : null).filter(Boolean)
}
"""


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'   {detail}'))
    if not cond:
        failures.append(name)


def fen(pg):
    return pg.locator('.panel input[aria-label=FEN]').input_value()


def button(pg, label):
    pg.locator(f'.panel button[aria-label="{label}"]').click()
    pg.wait_for_timeout(80)


def go_to_page(pg, n):
    pg.locator(f'.page[data-page="{n}"]').scroll_into_view_if_needed()
    pg.wait_for_selector(f'.page[data-page="{n}"] .textLayer span.mv', state='attached', timeout=30000)
    pg.wait_for_timeout(300)


def move_span(pg, page, local):
    go_to_page(pg, page)
    el = pg.locator(f'.page[data-page="{page}"] .textLayer span.mv').nth(local)
    return el.locator(':scope > *').first if el.evaluate('(e) => e.children.length') else el


with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(1000)
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('.page canvas', timeout=60000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=3600000)
    pg.wait_for_function('window.__moves', timeout=600000)
    last, same = None, 0
    while same < 3:
        pg.wait_for_timeout(3000)
        now = pg.evaluate('JSON.stringify(window.__moves)')
        same = same + 1 if now == last else 0
        last = now
    pages = pg.locator('.page').count()
    page = 1 if pages == 1 else 17
    whole = pages == 1
    print(f"Karpov-Larsen, Montreal 1979 ({'page 17 alone' if whole else 'the whole book'})")
    n = len(SANS)

    go_to_page(pg, page)
    pg.locator(f'.page[data-page="{page}"] .textLayer span.mv.main').first.click()
    pg.wait_for_timeout(500)
    sub = pg.locator('.panel .analysis-title .muted').inner_text()
    check('clicking the first move opens the game (1.e4)', sub.startswith('1.e4') and 'from the game' in sub, sub)
    check('Stockfish is off: opening a move does not start it', pg.locator('.panel .engine-head .switch').get_attribute('aria-checked') != 'true' and pg.locator('.panel .line .score').count() == 0)
    button(pg, 'First move')
    check('the game starts from the starting position', fen(pg).split()[0] == START, fen(pg))
    oracle = pg.evaluate(ORACLE, {'sans': SANS})
    moves = pg.locator('.panel .movelist button.move')
    check(f'the move list holds {"the whole game on the page" if whole else "at least the page"} ({n} moves)', moves.count() == n if whole else moves.count() >= n, moves.count())

    bad, where = [], []
    for i in range(1, n + 1):
        button(pg, 'Next move')
        cur = pg.evaluate(CURRENT)
        where.append(cur)
        if fen(pg) != oracle[i] or not cur or cur['page'] != page or not cur['attached']:
            bad.append((i, SANS[i - 1], fen(pg), cur))
    check('stepping forward, every position is the book\'s and its move is highlighted on the page', not bad, bad[:3])
    if whole:
        check('the line ends at 16.a6', pg.locator('.panel button[aria-label="Next move"]').is_disabled())
    else:
        button(pg, 'Next move')
        check('the game goes on past the page (16...), on page 18', (pg.evaluate(CURRENT) or {}).get('page') == 18, pg.evaluate(CURRENT))
        button(pg, 'Previous move')
    for _ in range(3):
        button(pg, 'Previous move')
    cur = pg.evaluate(CURRENT)
    check('stepping back three moves', fen(pg) == oracle[n - 3] and cur and cur['at'] == where[n - 4]['at'], (fen(pg), cur))

    bad = []
    for i in range(n):
        w = where[i]
        if not w:
            continue
        move_span(pg, w['page'], w['local']).click()
        pg.wait_for_timeout(150)
        cur = pg.evaluate(CURRENT)
        if fen(pg) != oracle[i + 1] or not cur or cur['at'] != w['at']:
            bad.append((i + 1, SANS[i], fen(pg)))
    check('clicking each move in the text shows its position', not bad, bad[:3])
    titles = [w['title'] for w in where if w]
    check('each move read from the scan says what it was read from', sum(1 for t in titles if 'read from the scan' in t) >= 20, titles[:4])
    button(pg, 'First move')
    check('back to the start resets the board and the highlight', fen(pg).split()[0] == START and pg.evaluate(CURRENT) is None, fen(pg))

    figs = pg.evaluate(FIGS)
    ats = [w['at'] for w in where if w]
    found, wrong = [], []
    for f in figs:
        if not (ats[0] < f['at'] < ats[-1]):
            continue
        ply = sum(1 for a in ats if a < f['at'])
        found.append(ply)
        if f['placement'] != oracle[ply].split()[0]:
            wrong.append((ply, f['placement'], oracle[ply].split()[0]))
    check(f'the diagrams sit where the book prints them (after plies {DIAGRAMS})', found == DIAGRAMS, found)
    check('each diagram shows the position the game has reached there', not wrong, wrong)
    check('Stockfish is still off', pg.locator('.panel .engine-head .switch').get_attribute('aria-checked') != 'true')
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
