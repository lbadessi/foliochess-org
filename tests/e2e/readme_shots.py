# The README's screenshots, taken from the running app with the FolioChess sample book (public/samples/).
#   py tests/e2e/readme_shots.py [http://localhost:5173/] [out folder, default docs/images]
# Saves home.png, reader.png (a game move followed on the board, Stockfish on), diagram.png (a printed diagram
# double-tapped) and puzzles.png. Needs the dev server (npm run dev) and Playwright (pip install playwright).
import os, sys
from playwright.sync_api import sync_playwright
from browser import launch

URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/').rstrip('/') + '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join('docs', 'images')
os.makedirs(OUT, exist_ok=True)


def save(pg, name):
    pg.screenshot(path=os.path.join(OUT, name))
    print('saved', name)


def open_sample(pg):
    pg.goto(URL)
    pg.wait_for_selector('input[type=file]', state='attached')
    pg.locator('button.sample-link').click()
    pg.wait_for_selector('text=/Book processed/', timeout=300000)


def engine_on(pg):
    s = pg.locator('.panel .engine-head .switch')
    if s.get_attribute('aria-checked') != 'true':
        s.click()
    pg.wait_for_selector('.panel .line', timeout=30000)
    pg.wait_for_timeout(4000)  # let the engine search a little deeper


with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: print('page error:', e))

    pg.goto(URL)
    pg.wait_for_selector('input[type=file]', state='attached')
    pg.wait_for_timeout(1000)
    save(pg, 'home.png')

    open_sample(pg)
    # The game: scroll until its moves are links, then follow one.
    for _ in range(40):
        if pg.locator('.textLayer span.mv').count() > 30:
            break
        pg.mouse.move(400, 500)
        pg.mouse.wheel(0, 600)
        pg.wait_for_timeout(500)
    mv = pg.locator('.textLayer span.mv').nth(int(os.environ.get('MOVE', '24')))
    mv.scroll_into_view_if_needed()
    pg.mouse.wheel(0, -150)
    mv.click()
    pg.wait_for_timeout(800)
    engine_on(pg)
    save(pg, 'reader.png')

    # A printed diagram, double-tapped: the position as the app read it from the page.
    box = pg.locator('.page:has(span.mv.current) .hitbox').first
    box.scroll_into_view_if_needed()
    pg.mouse.wheel(0, 250)
    pg.wait_for_timeout(600)
    box.dblclick()
    pg.wait_for_timeout(1000)
    pg.wait_for_selector('.panel .line', timeout=30000)
    pg.wait_for_timeout(4000)
    save(pg, 'diagram.png')

    pg.get_by_role('button', name='Puzzles', exact=True).click()
    pg.wait_for_selector('.puzzle-card', timeout=60000)
    pg.wait_for_timeout(1500)
    save(pg, 'puzzles.png')
    b.close()
