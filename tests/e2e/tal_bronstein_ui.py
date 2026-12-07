# Tal - Bronstein (USSR Championship, Tbilisi 1959), end to end in the reader with the real book: the game runs over
# two files of the EPUB (part0009_split_000.html ends at 20 Rb1, part0009_split_001.html opens with the diagram after
# 19...axb5, then "20 ... Na5"). Clicks 20...Na5, plays the whole game on the board from move 1 to 43.Bf4+ checking every
# position against an independent replay and the move highlighted in the book, and steps across the file boundary.
#   py tests/e2e/tal_bronstein_ui.py http://127.0.0.1:5173/ the-life-and-games-of-mikhail-tal.epub     (dev server; ~3 min)
# The book (Everyman's EPUB of "The Life and Games of Mikhail Tal") is not in the repository.
import json, os, sys
from playwright.sync_api import sync_playwright
from browser import launch

URL, BOOK = sys.argv[1], sys.argv[2]
TAL_SANS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures', 'moves-tal-bronstein.json'), encoding='utf-8'))['sans']
START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
ORACLE = """
async ({ fen, sans }) => {
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const g = new Chess(fen)
  return [g.fen(), ...sans.map((s) => (g.move(s, { strict: true }), g.fen()))]
}
"""
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def fen(pg):
    return pg.locator('.panel input[aria-label=FEN]').input_value()


def button(pg, label):
    pg.locator(f'.panel button[aria-label="{label}"]').click()
    pg.wait_for_timeout(40)


# The game's main-line spans, in text order: those after its heading, up to the next game's heading.
SPANS = """() => {
  const head = Array.from(document.querySelectorAll('.epub-text p')).find((p) => p.textContent.includes('Tbilisi 1959') && p.textContent.includes('Tal – Bronstein'))
  const next = Array.from(document.querySelectorAll('.epub-text p')).find((p) => p.textContent.includes('Game 26'))
  const all = Array.from(document.querySelectorAll('.epub-text span.mv.main'))
  return all.map((s, i) => [s, i]).filter(([s]) => head.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING
    && next.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_PRECEDING).map(([s, i]) => ({ i, text: s.textContent,
    file: s.closest('section.epub-chapter').dataset.path }))
}"""


def current(pg):
    return pg.evaluate("Array.from(document.querySelectorAll('.epub-text span.mv.main')).findIndex((s) => s.classList.contains('current'))")


with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(1000)
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('.epub-chapter', timeout=60000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=1800000)
    pg.wait_for_function('window.__moves && window.__moves.checkpoints > 0', timeout=600000)
    last, same = None, 0
    while same < 3:
        pg.wait_for_timeout(3000)
        now = pg.evaluate('JSON.stringify(window.__moves)')
        same = same + 1 if now == last else 0
        last = now
    print('Tal - Bronstein, Tbilisi 1959, in the reader')
    stats = pg.evaluate('window.__moves')
    bad_marks = pg.evaluate(SPANS.replace('span.mv.main', 'span.mv-bad'))
    check('no move of the game is marked unplayable', not bad_marks, bad_marks)
    check('the second file goes on with the game at 20...Na5', any('part0009_split_001.html: the game goes on at 20...Na5' in c for c in stats['continued']), stats['continued'])
    spans = pg.evaluate(SPANS)
    n = len(TAL_SANS)
    check(f'all {n} moves of the game are links on the main line', len(spans) == n, len(spans))
    files = [s['file'].split('/')[-1] for s in spans]
    check('39 of them in the first file, 46 in the second', files.count('part0009_split_000.html') == 39 and files.count('part0009_split_001.html') == 46,
          (files.count('part0009_split_000.html'), files.count('part0009_split_001.html')))
    oracle = pg.evaluate(ORACLE, {'fen': START, 'sans': TAL_SANS})
    loc = pg.locator('.epub-text span.mv.main')
    na5 = loc.nth(spans[39]['i'])
    na5.scroll_into_view_if_needed()
    na5.click()
    pg.wait_for_timeout(500)
    sub = pg.locator('.panel .analysis-title .muted').inner_text()
    check('clicking 20...♘a5 opens it from the game', sub.startswith('20...Na5') and 'from the game' in sub, sub)
    check('...in the position after it', fen(pg) == oracle[40] and current(pg) == spans[39]['i'], (fen(pg), oracle[40]))
    moves = pg.locator('.panel .movelist button.move')
    check(f'the move list holds the whole game ({n} moves)', moves.count() == n, moves.count())
    button(pg, 'First move')
    check('the first move goes back to the starting position (move 1, in the first file)', fen(pg) == START, fen(pg))
    bad = []
    for k in range(1, n + 1):
        button(pg, 'Next move')
        if fen(pg) != oracle[k] or current(pg) != spans[k - 1]['i']:
            bad.append((k, TAL_SANS[k - 1], fen(pg), current(pg)))
    check('stepping forward through all 85 moves, across the file boundary: every position and highlighted move is right', not bad, bad[:3])
    check('the game ends at 43.♗f4+', fen(pg) == oracle[n] and pg.locator('.panel button[aria-label="Next move"]').is_disabled(), fen(pg))
    # Back across the boundary: 20...Na5 -> 20.Rb1 (the last move of the first file).
    for _ in range(n - 40):
        button(pg, 'Previous move')
    button(pg, 'Previous move')
    check('stepping back from 20...♘a5 lands on 20.♖b1, highlighted in the first file', fen(pg) == oracle[39] and current(pg) == spans[38]['i'], (fen(pg), current(pg)))
    # A move of the first file reaches the end of the game in the second.
    first = loc.nth(spans[0]['i'])
    first.scroll_into_view_if_needed()
    first.click()
    pg.wait_for_timeout(300)
    button(pg, 'Last move')
    check('from 1.e4, the last move is 43.♗f4+', fen(pg) == oracle[n] and current(pg) == spans[-1]['i'], fen(pg))
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
