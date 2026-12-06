# Dragging the divider between the book and the analysis window: the panel and board grow, the pages
# shrink, the width is kept within limits, survives a reload, and a double-click resets it.
#   py tests/e2e/panel_resize.py http://localhost:5173/ [book.pdf]
import sys
from playwright.sync_api import sync_playwright
from browser import launch

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
BOOK = sys.argv[2] if len(sys.argv) > 2 else 'tests/fixtures/test-book.pdf'
W, H = 1500, 1000
bad = 0


def check(ok, what):
    global bad
    bad += not ok
    print(('ok    ' if ok else 'FAIL  ') + what)


def sizes(pg):
    return pg.evaluate("""() => {
      const w = (s) => Math.round(document.querySelector(s)?.getBoundingClientRect().width ?? 0)
      return { panel: w('.panel'), board: w('.analysis-board'), page: w('.page'), divider: w('.panel-divider') }
    }""")


def drag(pg, dx):
    box = pg.locator('.panel-divider').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + 200
    pg.mouse.move(x, y)
    pg.mouse.down()
    for i in range(1, 11):
        pg.mouse.move(x + dx * i / 10, y)
    pg.mouse.up()
    pg.wait_for_timeout(500)


def open_diagram(pg):
    pg.wait_for_selector('.hitbox', timeout=120000)
    pg.locator('.hitbox').first.dblclick()
    pg.wait_for_selector('.analysis-board [data-square]', timeout=20000)
    pg.wait_for_timeout(500)


with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': W, 'height': H})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.evaluate("localStorage.removeItem('reader.panelWidth')")
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('.page canvas', timeout=20000)
    open_diagram(pg)

    s0 = sizes(pg)
    print('default:', s0)
    check(s0['divider'] > 0, 'divider shown beside the panel')

    drag(pg, -300)
    s1 = sizes(pg)
    print('dragged left:', s1)
    check(s1['panel'] - s0['panel'] > 250, 'panel got wider')
    check(s1['board'] > s0['board'], 'board got bigger')
    check(s1['board'] <= H - 150 + 1, 'board no taller than the window allows')
    check(s1['page'] < s0['page'], 'pages got narrower')
    pg.wait_for_timeout(800)
    drawn = pg.evaluate("[...document.querySelectorAll('.page canvas')].every(c => c.dataset.drawn && Math.abs(c.width / devicePixelRatio - c.getBoundingClientRect().width) < 3)")
    check(drawn, 'pages redrawn sharp at the new width')

    drag(pg, -2000)
    s2 = sizes(pg)
    check(W - s2['panel'] >= 318, f'book keeps at least 320px (has {W - s2["panel"]})')

    drag(pg, 2000)
    s3 = sizes(pg)
    check(abs(s3['panel'] - 320) <= 2, f'panel stops at 320px (is {s3["panel"]})')

    drag(pg, -200)
    kept = sizes(pg)['panel']
    pg.reload()
    pg.wait_for_selector('.page canvas', timeout=20000)
    open_diagram(pg)
    check(abs(sizes(pg)['panel'] - kept) <= 2, 'width remembered after a reload')

    pg.locator('.panel-divider').dblclick()
    pg.wait_for_timeout(300)
    check(abs(sizes(pg)['panel'] - s0['panel']) <= 2, 'double-click resets the width')

    pg.locator('.panel-divider').focus()
    before = sizes(pg)['panel']
    pg.keyboard.press('ArrowLeft')
    check(sizes(pg)['panel'] > before, 'arrow key widens the panel')

    pg.set_viewport_size({'width': 700, 'height': 900})
    pg.wait_for_timeout(300)
    check(sizes(pg)['divider'] == 0, 'no divider on a narrow screen')

    for e in errors:
        print('PAGEERROR', e)
    b.close()
sys.exit(1 if bad or errors else 0)
