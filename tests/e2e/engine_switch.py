# The Stockfish switch is the reader's one choice for the whole app: off until they turn it on, then on for every
# move, diagram and book until they turn it off, and the same after a reload. Opening a position never changes it.
#   py tests/e2e/engine_switch.py [http://localhost:5173/]     (needs the dev server)
import sys, tempfile
from playwright.sync_api import sync_playwright
from browser import launch
from fixture_book import open_fixture_book

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def switch(pg):
    return pg.locator('.panel .engine-head .switch')


def is_on(pg):
    return switch(pg).get_attribute('aria-checked') == 'true'


def engine_lines(pg, wait=0):
    """Engine lines shown; with wait, gives the engine up to that many ms to show its first one."""
    if wait:
        try:
            pg.wait_for_selector('.panel .line .score', timeout=wait)
        except Exception:
            pass
    return pg.locator('.panel .line').count()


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
    pg.wait_for_timeout(200)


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
    workers = []
    pg.on('worker', lambda w: 'stockfish' in w.url and workers.append(w.url))
    pg.goto(URL)
    # A choice saved under an older key (v2 defaulted to off but was written on every panel) does not turn it on.
    pg.evaluate("localStorage.setItem('analysis.engine.v2', 'on'); localStorage.setItem('analysis.engine', 'on')")
    open_fixture_book(pg, URL, tmp)
    print('Stockfish switch')

    click_move(pg, 0)
    check('first visit: a move opens with the engine off', not is_on(pg) and engine_lines(pg) == 0)
    step(pg, 'Next move')
    click_move(pg, 5)
    check('clicking and stepping through moves leaves it off', not is_on(pg) and engine_lines(pg, 1500) == 0)
    open_diagram(pg, 0)
    check('opening a diagram leaves it off', not is_on(pg) and engine_lines(pg, 1500) == 0)
    check('no engine started while off', not workers, workers)

    switch(pg).click()
    check('turned on: the diagram is analyzed', is_on(pg) and engine_lines(pg, 30000) > 0)
    click_move(pg, 3)
    check('clicking a move keeps it on and analyzes the new position', is_on(pg) and engine_lines(pg, 30000) > 0)
    fen = pg.locator('.panel input[aria-label=FEN]').input_value()
    step(pg, 'Next move')
    check('stepping forward keeps it on', is_on(pg) and engine_lines(pg, 30000) > 0)
    step(pg, 'Previous move')
    step(pg, 'Previous move')
    check('stepping back keeps it on', is_on(pg) and engine_lines(pg, 30000) > 0)
    open_diagram(pg, 1)
    check('opening another diagram keeps it on', is_on(pg) and engine_lines(pg, 30000) > 0)
    click_move(pg, 12)
    check('a move of another example keeps it on', is_on(pg) and engine_lines(pg, 30000) > 0)
    check('one engine for the whole app, not one per position', len(workers) == 1, workers)

    reopen(pg)
    click_move(pg, 2)
    check('after a reload, still on', is_on(pg) and engine_lines(pg, 30000) > 0)

    switch(pg).click()
    pg.wait_for_timeout(300)
    check('turned off: its lines are gone', not is_on(pg) and engine_lines(pg) == 0)
    pg.wait_for_timeout(1500)
    check('and no late result shows up', engine_lines(pg) == 0)
    click_move(pg, 7)
    step(pg, 'Next move')
    open_diagram(pg, 0)
    check('moves and diagrams leave it off', not is_on(pg) and engine_lines(pg, 1500) == 0)
    reopen(pg)
    click_move(pg, 1)
    check('after a reload, still off', not is_on(pg) and engine_lines(pg, 1500) == 0)

    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
