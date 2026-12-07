# Opens a real EPUB in the reader, lets it find every diagram, and writes what the move linker made of the book:
# totals, and every main-line move it could not play, with its chapter file and reason. Two runs (before and after a
# change to the linker) can then be compared.
#   py tests/e2e/book_moves_scan.py http://127.0.0.1:5173/ book.epub out.json
# Each run uses a fresh browser profile, so the diagrams are read from the pictures again (no saved repairs).
import json, sys, time
from playwright.sync_api import sync_playwright
from browser import launch

URL, BOOK, OUT = sys.argv[1], sys.argv[2], sys.argv[3]

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(1000)
    t0 = time.time()
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('.epub-chapter', timeout=60000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=3600000)
    # The relink after the last diagram (a pass from before the diagrams were read has no checkpoints): wait for it,
    # then until the totals stop changing.
    pg.wait_for_function('window.__moves && window.__moves.checkpoints > 0', timeout=600000)
    last, same = None, 0
    while same < 3:
        pg.wait_for_timeout(3000)
        now = pg.evaluate('JSON.stringify(window.__moves)')
        same = same + 1 if now == last else 0
        last = now
    st = json.loads(last)
    # The diagrams as read (and repaired from the games), for fixtures: image file -> reading.
    st['diagrams'] = pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => {
      const q = r.result.transaction('diagrams').objectStore('diagrams').getAll()
      q.onsuccess = () => res(Object.fromEntries(q.result.map((d) => [d.img.split('/').pop(), { placement: d.placement, side: d.sideToMove,
        source: d.sideSource, min: d.minConfidence, confidences: d.confidences }]))) } })""")
    st['seconds'] = round(time.time() - t0)
    st['errors'] = errors
    json.dump(st, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print({k: v for k, v in st.items() if k != 'problems'}, len(st['problems']), 'problems')
    b.close()
