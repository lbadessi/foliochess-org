# Screenshots of every screen, on a phone (390x844) and a desktop (1440x900), light and dark, for comparing looks.
#   py tests/e2e/screens.py http://localhost:5173/ <out folder> ["<The Woodpecker Method.pdf>"] [only=home,pdf,...]
# Screens: home (empty), shelf (books on it), pdf (a diagram open in the panel), epub (a move open in the panel),
# puzzles (Woodpecker exercises 1-6, when the book is given), credits, privacy, contact.
# Saved as <screen>-<phone|desktop>-<light|dark>.png.
import os, sys, tempfile
from playwright.sync_api import sync_playwright
from browser import launch
from fixture_book import open_fixture_book

URL = sys.argv[1].rstrip('/') + '/'
OUT = sys.argv[2]
args = sys.argv[3:]
ONLY = next((a[5:].split(',') for a in args if a.startswith('only=')), None)
WOODPECKER = next((a for a in args if not a.startswith('only=')), None)
SIZES = {'phone': (390, 844), 'desktop': (1440, 900)}
os.makedirs(OUT, exist_ok=True)


def want(name):
    return ONLY is None or name in ONLY


def shoot(pg, name, settle=None):
    for size, (w, h) in SIZES.items():
        pg.set_viewport_size({'width': w, 'height': h})
        for scheme in ('light', 'dark'):
            pg.emulate_media(color_scheme=scheme)
            pg.wait_for_timeout(400)
            if settle:
                settle()
            pg.screenshot(path=os.path.join(OUT, f'{name}-{size}-{scheme}.png'))
    print('saved', name)


def excerpt(pdf, tmp):
    from pypdf import PdfReader, PdfWriter
    src, out = PdfReader(pdf), PdfWriter()
    for n in (33, 225):
        out.add_page(src.pages[n - 1])
    out.add_outline_item('1. Easy Exercises', 0)
    out.add_outline_item('4. Solutions to Easy Exercises', 1)
    path = os.path.join(tmp, 'woodpecker excerpt.pdf')
    out.write(path)
    return path


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    b = launch(p)
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: print('page error:', e))
    pg.goto(URL)
    pg.wait_for_selector('input[type=file]', state='attached')
    pg.wait_for_timeout(800)
    if want('home'):
        shoot(pg, 'home')

    # A PDF with a diagram open in the panel.
    pg.set_input_files('input[type=file]', 'tests/fixtures/test-book.pdf')
    pg.wait_for_selector('.hitbox', timeout=120000)
    pg.locator('.hitbox').first.dblclick()
    pg.wait_for_selector('.analysis-board [data-square]', timeout=20000)
    pg.wait_for_timeout(800)
    if want('pdf'):
        shoot(pg, 'pdf')

    # An EPUB with a move open in the panel.
    open_fixture_book(pg, URL, tmp)
    pg.locator('.epub-text span.mv.main').nth(2).click()
    pg.wait_for_selector('.analysis-board [data-square]', timeout=20000)
    pg.wait_for_timeout(800)
    if want('epub'):
        shoot(pg, 'epub', lambda: pg.locator('.epub-text span.mv.current').first.scroll_into_view_if_needed())

    if WOODPECKER and want('puzzles'):
        pg.goto(URL)
        pg.wait_for_selector('input[type=file]', state='attached')
        pg.set_input_files('input[type=file]', excerpt(WOODPECKER, tmp))
        pg.wait_for_selector('text=/Book processed/', timeout=600000)
        pg.get_by_role('button', name='Puzzles', exact=True).click()
        pg.wait_for_selector('.puzzle-card', timeout=60000)
        pg.wait_for_timeout(800)
        shoot(pg, 'puzzles')

    pg.goto(URL)
    pg.wait_for_selector('input[type=file]', state='attached')
    pg.wait_for_timeout(800)
    if want('shelf'):
        shoot(pg, 'shelf')
    for page in ('credits', 'privacy', 'contact'):
        if want(page):
            pg.goto(URL + '#/' + page)
            pg.wait_for_timeout(800)
            shoot(pg, page)
    b.close()
