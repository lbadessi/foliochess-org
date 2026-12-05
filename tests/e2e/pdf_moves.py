# PDF text layer + clickable moves: opens tests/fixtures/moves-book.pdf, waits for
# diagram finding and move linking, prints the linked moves and opens one.
#   python3 tests/e2e/pdf_moves.py http://localhost:4173/ [book.pdf]
import sys
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
BOOK = sys.argv[2] if len(sys.argv) > 2 else 'tests/fixtures/moves-book.pdf'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR {e}'))
    pg.goto(URL); pg.wait_for_timeout(1500)
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('.page canvas', timeout=20000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=600000)
    pg.wait_for_function("window.__moves", timeout=600000)
    pg.wait_for_timeout(1500)
    print('moves:', pg.evaluate('JSON.stringify(window.__moves)'))
    print('linked on screen:', pg.locator('.textLayer span.mv').all_inner_texts()[:60])
    # Selectable text
    print('page 1 text:', pg.evaluate("document.querySelector('.page[data-page=\"1\"] .textLayer')?.textContent.slice(0, 300)"))
    mv = pg.locator('.textLayer span.mv').nth(int(sys.argv[3]) if len(sys.argv) > 3 else 20)
    mv.scroll_into_view_if_needed(); mv.click(); pg.wait_for_timeout(1200)
    print('clicked', mv.inner_text(), '| panel:', pg.locator('.panel').inner_text()[:160].replace('\n', ' | '))
    pg.screenshot(path='/tmp/pdf-moves.png')
    print('\n'.join(l for l in logs if 'error' in l.lower() or 'PAGEERROR' in l)[:2000])
    b.close()
