# EPUB end-to-end check: opens tests/fixtures/test-book.epub, waits for diagram finding,
# compares every diagram with tests/fixtures/test-book-epub.json.
#   python3 tests/e2e/epub_scan.py http://localhost:4173/
import json, sys
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
truth = json.load(open('tests/fixtures/test-book-epub.json'))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR {e}'))
    pg.goto(URL); pg.wait_for_timeout(1500)
    pg.set_input_files('input[type=file]', 'tests/fixtures/test-book.epub')
    pg.wait_for_selector('.epub-chapter', timeout=20000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=120000)
    pg.wait_for_timeout(500)
    print('notice:', pg.locator('.hint').all_inner_texts())
    print('scripts in text:', pg.locator('.epub-text script').count(), '| onclick attrs:', pg.locator('.epub-text [onclick]').count())
    ds = pg.evaluate("""() => new Promise(res => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => { const q = r.result.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result.map(d => ({img: d.img, placement: d.placement, side: d.sideToMove, src: d.sideSource, conf: d.minConfidence, page: d.page, rect: d.rect}))) } })""")
    by = {d['img'].split('OEBPS/')[-1]: d for d in ds}
    ok = 0
    for t in truth:
        d = by.get(t['img'])
        good = d and d['placement'] == t['fen']
        ok += bool(good)
        print(t['img'], 'FOUND' if d else 'MISSING', 'exact' if good else (d and d['placement']), d and d['side'], '(want', t['side'] + ')', d and round(d['conf'], 2), d and d['src'])
    extra = [k for k in by if k not in {t['img'] for t in truth}]
    print(f'{ok}/{len(truth)} exact; false positives: {[(k, by[k]["placement"], round(by[k]["conf"],2), by[k]["rect"]) for k in extra]}'); print(len(ds), 'records')
    # Open one diagram by double click
    pg.locator('.epub-fig[data-img$="d2.jpg"] .hitbox').first.scroll_into_view_if_needed()
    hb = pg.locator('.epub-fig[data-img$="d2.jpg"] .hitbox').first.bounding_box()
    pg.mouse.click(hb['x'] + hb['width']/2, hb['y'] + hb['height']/2); pg.wait_for_timeout(100); pg.mouse.click(hb['x'] + hb['width']/2, hb['y'] + hb['height']/2)
    pg.wait_for_timeout(1500)
    print('panel subtitle:', pg.locator('.panel').inner_text()[:120].replace('\n', ' | '))
    pg.screenshot(path='/tmp/epub-scan.png')
    print('\n'.join(l for l in logs if 'error' in l.lower() or 'PAGEERROR' in l)[:2000])
    b.close()
