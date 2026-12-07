# Clickable moves in a real PDF, end to end: Chess Fundamentals (the LaTeX edition set with the skak fonts, where a
# piece is its own text item: "K" then "f4", "BX" then "c5"). Two lines are clicked and stepped through on the
# analysis board, and checked at every ply against an independent replay of the moves as printed:
#   - Examples 22-23 (pages 55-57): 21 moves played from the diagram on page 54, over two page breaks, with
#     notes and further diagrams (real ones and false detections) between the moves;
#   - Rubinstein v Capablanca (pages 144-145): a game from the starting position, over a page break and a diagram.
# For each line: the first click opens it from the game; the start is the right position; stepping forward shows
# every position and highlights that move in the book, on its page, with the page brought into view; stepping back;
# clicking each move in the book; and every real diagram printed between two moves is the position the line has
# reached there.
#   py tests/e2e/pdf_fundamentals_ui.py http://localhost:5173/ chess_fundamentals.pdf     (dev server; ~2 min)
import sys
from playwright.sync_api import sync_playwright
from browser import launch

URL, BOOK = sys.argv[1], sys.argv[2]
START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
failures = []

LINES = [
    {
        'name': 'Examples 22-23',
        'first_page': 55,
        'start': '8/p5p1/7p/6k1/8/7K/PP5P/8',
        'first': '1.a4',
        'sans': 'a4 a5 Kg2 Kf4 b4 axb4 a5 b3 a6 b2 a7 b1=Q a8=Q Qe4+ Qxe4+ Kxe4 Kg3 Ke3 Kg2 Kf4 Kf2 Kg5 Kg2 Kh4 Kg1 Kh3 '
                'Kh1 h5 Kg1 h4 Kh1 g5 Kg1 g4 Kh1 g3 hxg3 hxg3 Kg1 g2 Kf2 Kh2'.split(),
        # Page of each move: 1-8...Kxe4 on 55, 9.Kg3-15...h4 on 56, the rest on 57.
        'pages': [55] * 16 + [56] * 14 + [57] * 12,
        'whole': True,
        # Real boards printed between two moves: after which ply.
        'diagrams': [16, 30, 30, 42],
    },
    {
        'name': 'Rubinstein v Capablanca',
        'first_page': 144,
        'start': START,
        'first': '1.d4',
        'sans': 'd4 d5 Nf3 c5 c4 e6 cxd5 exd5 Nc3 Nc6 g3 Be6 Bg2 Be7 O-O Rc8 dxc5 Bxc5 Ng5 Nf6 Nxe6 fxe6 Bh3 Qe7 '
                'Bg5 O-O Bxf6 Qxf6 Nxd5 Qh6'.split(),
        'pages': [144] * 16 + [145] * 14,
        'whole': False,
        'diagrams': [16, 28, 30],  # the last one printed just after 15...Qh6, at the top of page 146
    },
]

ORACLE = """
async ({ fen, sans }) => {
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const g = new Chess(fen)
  return [g.fen(), ...sans.map((s) => (g.move(s, { strict: true }), g.fen()))]
}
"""

# The highlighted move: its text as printed (all its spans), its page, whether that page is on screen, and where it
# is among the moves and diagrams of the whole book (every page's layer, attached or not).
CURRENT = """
() => {
  const items = (window.__layers || []).flatMap((l) => Array.from(l.querySelectorAll('span.mv, i.pdf-fig')).map((el) => ({ el, page: Number(l.dataset.page) })))
  const at = items.findIndex((x) => x.el.classList.contains('current'))
  if (at < 0) return null
  const page = items[at].page
  const cur = items.filter((x) => x.el.classList.contains('current'))
  const local = Array.from(items[at].el.closest('.textLayer').querySelectorAll('span.mv')).indexOf(items[at].el)
  return { at, page, local, text: cur.map((x) => x.el.textContent).join('').trim(), attached: items[at].el.isConnected,
           samePage: cur.every((x) => x.page === page) }
}
"""

FIGS = """
async () => {
  const items = (window.__layers || []).flatMap((l) => Array.from(l.querySelectorAll('span.mv, i.pdf-fig')))
  const stored = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => {
    const q = r.result.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) } })
  const byId = new Map(stored.map((d) => [d.id, d.placement]))
  return items.map((el, at) => el.matches('i.pdf-fig') ? { at, id: el.dataset.id, placement: byId.get(el.dataset.id) } : null).filter(Boolean)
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


def printed(san):
    """A move as the book prints it: "X" for a capture, no "=" in a promotion, no check sign."""
    return san.rstrip('+#').replace('=', '')


def real_board(placement):
    """One king a side, not touching, and no pawn on the first or last rank: a position, not a false detection."""
    if not placement:
        return False
    rows = []
    for r in placement.split('/'):
        row = ''
        for c in r:
            row += '.' * int(c) if c.isdigit() else c
        rows.append(row)
    if len(rows) != 8 or any(len(r) != 8 for r in rows) or 'p' in rows[0].lower() + rows[7].lower():
        return False
    kings = {k: [(y, x) for y, r in enumerate(rows) for x, c in enumerate(r) if c == k] for k in 'Kk'}
    if len(kings['K']) != 1 or len(kings['k']) != 1:
        return False
    (y1, x1), (y2, x2) = kings['K'][0], kings['k'][0]
    return max(abs(y1 - y2), abs(x1 - x2)) > 1


def go_to_page(pg, n):
    pg.locator(f'.page[data-page="{n}"]').scroll_into_view_if_needed()
    pg.wait_for_selector(f'.page[data-page="{n}"] .textLayer span.mv', state='attached', timeout=30000)
    pg.wait_for_timeout(300)


def move_span(pg, page, local):
    go_to_page(pg, page)
    el = pg.locator(f'.page[data-page="{page}"] .textLayer span.mv').nth(local)
    # A move printed in pieces ("K" in the figurine font, then "f4") is a span with no box of its own around them.
    return el.locator(':scope > *').first if el.evaluate('(e) => e.children.length') else el


def line(pg, ln):
    name, sans, n = ln['name'], ln['sans'], len(ln['sans'])
    go_to_page(pg, ln['first_page'])
    pg.locator(f'.page[data-page="{ln["first_page"]}"] .textLayer span.mv.main').first.click()
    pg.wait_for_timeout(500)
    sub = pg.locator('.panel .analysis-title .muted').inner_text()
    check(f'{name}: clicking the first move opens it from the game ({ln["first"]})', sub.startswith(ln['first']) and 'from the game' in sub, sub)
    button(pg, 'First move')
    start = fen(pg)
    check(f'{name}: the line starts from {"the diagram" if ln["start"] != START else "the starting position"}', start.split()[0] == ln['start'], start)
    oracle = pg.evaluate(ORACLE, {'fen': start, 'sans': sans})
    moves = pg.locator('.panel .movelist button.move')
    if ln['whole']:
        check(f'{name}: the move list holds the whole line ({n} moves)', moves.count() == n, moves.count())
    else:
        check(f'{name}: the move list holds at least these {n} moves', moves.count() >= n, moves.count())
    # Forward through every move.
    bad, where = [], []
    for i in range(1, n + 1):
        button(pg, 'Next move')
        cur = pg.evaluate(CURRENT)
        where.append(cur)
        want = (oracle[i], printed(sans[i - 1]), ln['pages'][i - 1])
        got = (fen(pg), cur and cur['text'].replace('X', 'x').rstrip('+!?'), cur and cur['page'])
        if got != want or not cur['attached'] or not cur['samePage']:
            bad.append((i, want[1:], got[1:], cur and cur['attached'], got[0] == want[0]))
    check(f'{name}: stepping forward, every position is right and its move is highlighted on its page, in view', not bad, bad[:3])
    if ln['whole']:
        check(f'{name}: the line ends at its last move', pg.locator('.panel button[aria-label="Next move"]').is_disabled())
    for _ in range(3):
        button(pg, 'Previous move')
    cur = pg.evaluate(CURRENT)
    check(f'{name}: stepping back three moves', fen(pg) == oracle[n - 3] and cur and cur['at'] == where[n - 4]['at'], (fen(pg), cur))
    # Every move by clicking it in the book.
    bad = []
    for i in range(n):
        w = where[i]
        if not w:
            continue
        move_span(pg, w['page'], w['local']).click()
        pg.wait_for_timeout(150)
        cur = pg.evaluate(CURRENT)
        if fen(pg) != oracle[i + 1] or not cur or cur['at'] != w['at']:
            bad.append((i + 1, sans[i], fen(pg)))
    check(f'{name}: clicking each move in the book shows its position', not bad, bad[:3])
    button(pg, 'First move')
    check(f'{name}: back to the start resets the board and the highlight', fen(pg) == oracle[0] and pg.evaluate(CURRENT) is None, fen(pg))
    # The diagrams printed between the line's moves.
    figs = pg.evaluate(FIGS)
    ats = [w['at'] for w in where if w]
    found, wrong = [], []
    for f in figs:
        if not (ats[0] < f['at'] < ats[-1] + 3) or not real_board(f['placement']):
            continue
        ply = sum(1 for a in ats if a < f['at'])
        found.append(ply)
        if f['placement'] != oracle[ply].split()[0]:
            wrong.append((ply, f['placement'], oracle[ply].split()[0]))
    check(f'{name}: each real diagram between its moves shows the position reached there', not wrong, wrong)
    check(f'{name}: the diagrams sit where the book prints them (after plies {ln["diagrams"]})', found == ln['diagrams'], found)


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
    print('Chess Fundamentals (PDF) in the reader')
    for ln in LINES:
        line(pg, ln)
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
