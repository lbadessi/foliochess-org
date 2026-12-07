# "Export game to Lichess", end to end in the reader, on a small test book: two games on one page (the first with a
# note), then a diagram with a one-move solution.
#   A. A diagram opens as a position: the Lichess link is its FEN, and there is no game to export.
#   B. A move of a game: the button exports the whole game (first, middle and last moves, its note as a variation,
#      its result), only once clicked, as a PGN chess.js reads back; the Lichess tab opens on the imported game.
#   C. A one-move solution: no button; the Lichess link is the position, as before.
#   D. Two games on one page: each exports only itself, from any of its moves (a note's move exports its game).
#   E. Lichess refusing the import: the tab opens Lichess's import form with the PGN filled in.
# Lichess itself is not called: its import endpoint and pages are answered here (see src/analysis/lichess.ts for the
# endpoint, POST https://lichess.org/api/import).
#   py tests/e2e/lichess_export.py [http://localhost:5173/]     (needs the dev server)
import json, os, sys, tempfile
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright
from browser import launch
from fixture_book import SEED, build_epub

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
BUTTON = 'Export game to Lichess'
failures = []

HTML = """
<p class="hang"><b>1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7</b></p>
<p class="indent">The other main road is 3. Bc4 Bc5 with quieter play.</p>
<p class="hang"><b>6. Re1 b5 7. Bb3 d6 1-0</b></p>
<p class="indent">The next game was a Queen's Gambit.</p>
<p class="hang"><b>1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 1/2-1/2</b></p>
<p class="image"><img alt="image" src="images/mate.jpg"/></p>
<p class="indent">The back rank is weak: 1. Qd8# ends it.</p>
"""
MATE = '6k1/5ppp/8/8/8/8/5PPP/3Q2K1'
DIAGRAMS = {'mate.jpg': {'placement': MATE, 'side': 'w', 'source': 'caption'}}
GAME_A = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6']
GAME_B = ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7']

# The PGN as chess.js reads it back: its main line and tags (the PGN is validated the way the app validates it).
READ_PGN = """
async (pgn) => {
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const g = new Chess()
  g.loadPgn(pgn)
  return { sans: g.history(), tags: g.getHeaders() }
}
"""


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def click_move(pg, text, nth=0):
    """Clicks the nth linked move whose text is `text`."""
    s = pg.locator('.epub-text span.mv', has_text=text).filter(has_text=text).nth(nth)
    s.scroll_into_view_if_needed()
    s.click()
    pg.wait_for_timeout(300)


def export_button(pg):
    return pg.locator('.panel button', has_text=BUTTON)


def lichess_href(pg):
    return pg.locator('.panel .fen a.chip').get_attribute('href')


def export(pg, imports):
    """Clicks the export button; returns the PGN sent to Lichess and the page the new tab ended on."""
    before = len(imports)
    with pg.expect_popup() as pop:
        export_button(pg).click()
    tab = pop.value
    tab.wait_for_url('https://lichess.org/**', timeout=10000)
    pg.wait_for_timeout(200)
    sent = imports[before:]
    return (sent[-1] if sent else None), tab


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    b = launch(p)
    ctx = b.new_context(viewport={'width': 1500, 'height': 900})
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))

    # Lichess, answered here: the import endpoint (accepting, or refusing when told to), and its pages.
    imports = []
    refuse = {'on': False}

    def lichess(route):
        req = route.request
        if req.url == 'https://lichess.org/api/import' and req.method == 'POST':
            imports.append(parse_qs(req.post_data or '')['pgn'][0])
            if refuse['on']:
                return route.fulfill(status=429, content_type='application/json', body='{"error":"Too many requests"}', headers={'access-control-allow-origin': '*'})
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'id': f'game{len(imports):04d}', 'url': f'https://lichess.org/game{len(imports):04d}'}), headers={'access-control-allow-origin': '*'})
        route.fulfill(status=200, content_type='text/html', body='<title>lichess</title>')

    ctx.route('https://lichess.org/**', lichess)

    book = os.path.join(tmp, 'lichess-export-test.epub')
    open(book, 'wb').write(build_epub(HTML, [k.replace('.jpg', '.png') for k in DIAGRAMS]))
    pg.goto(URL)
    pg.wait_for_timeout(1000)
    pg.set_input_files('input[type=file]', book)
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=300000)
    pg.evaluate(SEED, {'diagrams': DIAGRAMS})
    pg.goto(URL)
    pg.locator('button.continue').first.click()
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function('window.__moves && window.__moves.moves > 0', timeout=120000)
    pg.wait_for_timeout(500)
    stats = pg.evaluate('window.__moves')
    print(f"test book: {stats['moves']} moves, {stats['games']} games")

    print('A. a diagram')
    h = pg.locator('.hitbox').first
    h.scroll_into_view_if_needed()
    h.dblclick()
    pg.wait_for_timeout(400)
    check('the diagram opens on the board', pg.locator('.panel input[aria-label=FEN]').input_value().startswith(MATE + ' w'))
    check('its Lichess link is the position', lichess_href(pg) == f'https://lichess.org/analysis/standard/{MATE}_w_-_-_0_1', lichess_href(pg))
    check('no game export for a diagram', export_button(pg).count() == 0)
    pg.locator('.panel button[aria-label="Menu"]').click()
    check('nor a PGN to copy', pg.locator('.panel .menu', has_text='Copy game PGN').count() == 0)
    pg.locator('.panel button[aria-label="Menu"]').click()

    print('B. a move of the first game')
    click_move(pg, 'Ba4')
    check('the button is there', export_button(pg).count() == 1)
    check('clicking a move exports nothing', imports == [], imports)
    pgn, tab = export(pg, imports)
    check('one import, on the click', len(imports) == 1, imports)
    back = pg.evaluate(READ_PGN, pgn) if pgn else {'sans': [], 'tags': {}}
    check('the whole game, in order: first, middle and last moves', back['sans'] == GAME_A, back['sans'])
    check('numbered from 1, both sides', pgn and '1. e4 e5 2. Nf3 Nc6' in pgn and '7. Bb3 d6' in pgn, pgn)
    check('its note as a variation', pgn and '(3. Bc4 Bc5)' in pgn, pgn)
    check('its result', back['tags'].get('Result') == '1-0' and pgn.rstrip().endswith('1-0'), back['tags'])
    check('no made-up tags', back['tags'].get('White') == '?' and back['tags'].get('Event') == '?', back['tags'])
    check('nothing of the second game', pgn and 'd4' not in pgn, pgn)
    check('the Lichess tab is the imported game', tab.url == 'https://lichess.org/game0001', tab.url)
    check('the book stays open', pg.locator('.epub-chapter').count() > 0 and not pg.is_closed())
    check('the panel says where it went', pg.locator('.panel .game-export a', has_text='Open again').get_attribute('href') == 'https://lichess.org/game0001')
    tab.close()

    print('   the same game from its last move, and from its note')
    click_move(pg, 'd6')
    pgn, tab = export(pg, imports)
    check('from the last move: the whole game, not the moves after it', pg.evaluate(READ_PGN, pgn)['sans'] == GAME_A)
    tab.close()
    click_move(pg, 'Bc5')
    check('a note move offers its game', export_button(pg).count() == 1)
    pgn, tab = export(pg, imports)
    check('from the note: the game, with the note', pg.evaluate(READ_PGN, pgn)['sans'] == GAME_A and '(3. Bc4 Bc5)' in pgn, pgn)
    tab.close()

    print('D. the second game on the same page')
    click_move(pg, 'Nc3')
    pgn, tab = export(pg, imports)
    back = pg.evaluate(READ_PGN, pgn)
    check('only the second game', back['sans'] == GAME_B, back['sans'])
    check('its own result', back['tags'].get('Result') == '1/2-1/2', back['tags'])
    check('none of the first game', 'Bb5' not in pgn and 'Bc4' not in pgn, pgn)
    tab.close()

    print('C. a one-move solution')
    click_move(pg, 'Qd8')
    check('the move is on the board', pg.locator('.panel input[aria-label=FEN]').input_value().startswith('3Q2k1/5ppp/8/8/8/8/5PPP/6K1 b'))
    check('no export button for one move', export_button(pg).count() == 0)
    check('its Lichess link is the position, as before', lichess_href(pg).startswith('https://lichess.org/analysis/standard/3Q2k1/5ppp/8/8/8/8/5PPP/6K1_b_'), lichess_href(pg))

    print('E. Lichess refusing the import')
    refuse['on'] = True
    click_move(pg, 'Bg5')
    pgn, tab = export(pg, imports)
    form = urlparse(tab.url)
    check('the tab opens the import form', form.path == '/paste', tab.url)
    check('with the game filled in', parse_qs(form.query).get('pgn', [''])[0] == pgn, tab.url)
    check('and the panel says so', pg.locator('.panel .game-export', has_text='import form').count() == 1)
    tab.close()

    check('no page errors', not errors, errors)
    b.close()

print('\nall passed' if not failures else f'\n{len(failures)} failed: {failures}')
sys.exit(1 if failures else 0)
