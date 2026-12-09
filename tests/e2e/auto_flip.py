# "Automatically flip board to side to move": off by default (the board as before, whoever is to move); on, the side
# to move is at the bottom through moves, diagrams and reloads; off again, back as before. Only the view turns: the
# FEN, the move list and click-to-move are the same either way.
#   py tests/e2e/auto_flip.py [http://localhost:5173/]     (needs the dev server)
import sys, tempfile
from playwright.sync_api import sync_playwright
from browser import launch
from fixture_book import open_fixture_book

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
LABEL = 'Automatically flip board to side to move'
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def switch(pg):
    return pg.locator('.panel').get_by_role('switch', name=LABEL)


def is_on(pg):
    return switch(pg).get_attribute('aria-checked') == 'true'


def fen(pg):
    return pg.locator('.panel input[aria-label=FEN]').input_value()


def turn(pg):
    return fen(pg).split(' ')[1]


def shown(pg):
    """'white' when a1 is drawn below a8, else 'black'."""
    a1 = pg.locator('.panel [data-square="a1"]').bounding_box()
    a8 = pg.locator('.panel [data-square="a8"]').bounding_box()
    return 'white' if a1['y'] > a8['y'] else 'black'


def follows_turn(pg):
    return shown(pg) == ('white' if turn(pg) == 'w' else 'black')


def click_move(pg, i):
    s = pg.locator('.epub-text span.mv.main').nth(i)
    s.scroll_into_view_if_needed()
    s.click()
    pg.wait_for_timeout(300)


def open_diagram(pg, i):
    h = pg.locator('.hitbox').nth(i)
    h.scroll_into_view_if_needed()
    h.dblclick()
    pg.wait_for_timeout(300)


def step(pg, label):
    pg.locator(f'.panel button[aria-label="{label}"]').click()
    pg.wait_for_timeout(250)


def square_at(pg, sq):
    b = pg.locator(f'.panel [data-square="{sq}"]').bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


PIECES_JS = '''() => Object.fromEntries([...document.querySelectorAll('.panel [data-square]')]
    .map(s => [s.dataset.square, s.querySelector('[data-piece]')?.dataset.piece]).filter(([, p]) => p))'''
DOTS_JS = '''() => [...document.querySelectorAll('.panel [data-square]')].filter(s =>
    [...s.querySelectorAll('div')].some(d => (d.style.background || '').includes('radial-gradient'))).map(s => s.dataset.square)'''


def click_sq(pg, sq):
    x, y = square_at(pg, sq)
    pg.mouse.click(x, y)
    pg.wait_for_timeout(150)


def pick_piece(pg):
    """Clicks the side to move's pieces until one shows where it can go: (its square, the squares it can go to, the
    piece on it as the board draws it)."""
    side = turn(pg)
    for sq, pc in pg.evaluate(PIECES_JS).items():
        if pc[0] != side:
            continue
        click_sq(pg, sq)
        t = pg.evaluate(DOTS_JS)
        if t:
            return sq, t, pc
    return None, [], None


def reopen(pg):
    pg.goto(URL)
    pg.locator('button.continue').first.click()
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function('window.__moves && window.__moves.moves > 0', timeout=120000)
    pg.wait_for_timeout(500)


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_fixture_book(pg, URL, tmp)

    print('A: off by default')
    click_move(pg, 0)
    check('the switch is there, off', switch(pg).count() == 1 and not is_on(pg))
    seen = set()
    for _ in range(4):
        seen.add((turn(pg), shown(pg)))
        step(pg, 'Next move')
    check('stepping through moves: White at the bottom for both sides to move',
          {t for t, _ in seen} == {'w', 'b'} and {o for _, o in seen} == {'white'}, seen)
    open_diagram(pg, 0)
    check('a diagram opens as before (White at the bottom)', shown(pg) == 'white')

    print('B/C: on')
    before = fen(pg)
    switch(pg).click()
    pg.wait_for_timeout(200)
    check('turned on: the board follows the side to move', is_on(pg) and follows_turn(pg), (turn(pg), shown(pg)))
    check('turning it on changes nothing in the position', fen(pg) == before, (before, fen(pg)))
    check('Flip orientation is disabled while on', pg.locator('.panel').get_by_role('button', name='Flip orientation').is_disabled())
    # Black to move, from the side-to-move switch: the position's own active colour turns the board.
    pg.locator('.panel .analysis-controls .switch').click()
    pg.wait_for_timeout(200)
    check('Black to play: Black at the bottom', turn(pg) == 'b' and shown(pg) == 'black', (turn(pg), shown(pg)))
    pg.locator('.panel .analysis-controls .switch').click()
    pg.wait_for_timeout(200)
    check('White to play: White at the bottom', turn(pg) == 'w' and shown(pg) == 'white', (turn(pg), shown(pg)))

    click_move(pg, 0)
    log = []
    for _ in range(6):
        log.append((turn(pg), shown(pg)))
        step(pg, 'Next move')
    log.append((turn(pg), shown(pg)))
    check('stepping forward: the board alternates with each move', all((t == 'w') == (o == 'white') for t, o in log) and len({o for _, o in log}) == 2, log)
    ok = True
    for _ in range(3):
        step(pg, 'Previous move')
        ok = ok and follows_turn(pg)
    check('stepping back: still the side to move at the bottom', ok)
    step(pg, 'First move')
    check('back to the start: the side to move at the bottom', follows_turn(pg), (turn(pg), shown(pg)))
    step(pg, 'Last move')
    check('to the last move: the side to move at the bottom', follows_turn(pg), (turn(pg), shown(pg)))
    pg.locator('.panel .movelist button.move').first.click()
    pg.wait_for_timeout(250)
    check('a move picked in the move list: the side to move at the bottom', follows_turn(pg), (turn(pg), shown(pg)))
    click_move(pg, 5)
    check('a move clicked in the book: the side to move at the bottom', follows_turn(pg), (turn(pg), shown(pg)))
    open_diagram(pg, 1)
    check('another diagram: the side to move at the bottom', is_on(pg) and follows_turn(pg), (turn(pg), shown(pg)))

    print('F: playing on the turned board')
    for k in range(2):
        side = turn(pg)
        name = 'White' if side == 'w' else 'Black'
        frm, targets, piece = pick_piece(pg)
        check(f'{name} to move, board from {name}: a click on a piece of {name} marks where it can go', bool(frm) and shown(pg) == ('white' if side == 'w' else 'black'), (frm, targets))
        if not frm:
            break
        to = targets[0]
        before_fen = fen(pg)
        click_sq(pg, to)
        pg.wait_for_timeout(300)
        on = pg.evaluate(PIECES_JS)
        check(f'...a click on one of those squares plays it: the piece is on {to}, {frm} is empty, and {name} has moved',
              on.get(to) == piece and frm not in on and turn(pg) != side and fen(pg) != before_fen, (frm, to, on.get(to), fen(pg)))
        check('...then the board turns to the other side', follows_turn(pg), (turn(pg), shown(pg)))

    print('E: kept')
    reopen(pg)
    click_move(pg, 1)
    check('after a reload: still on, and followed', is_on(pg) and follows_turn(pg), (turn(pg), shown(pg)))

    print('D: off during a game')
    while turn(pg) != 'b':
        step(pg, 'Next move')
    check('Black to move: Black at the bottom', shown(pg) == 'black')
    before = fen(pg)
    switch(pg).click()
    pg.wait_for_timeout(200)
    check('turned off: back to White at the bottom at once', not is_on(pg) and shown(pg) == 'white')
    check('...the same position, the same move', fen(pg) == before, (before, fen(pg)))
    ok = True
    for _ in range(3):
        step(pg, 'Next move')
        ok = ok and shown(pg) == 'white'
    check('then moves leave the board as it is', ok)
    check('Flip orientation works again', pg.locator('.panel').get_by_role('button', name='Flip orientation').is_enabled())
    reopen(pg)
    click_move(pg, 1)
    check('after a reload: still off', not is_on(pg) and shown(pg) == 'white')

    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
