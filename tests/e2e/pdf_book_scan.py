# Opens a real PDF in the reader, lets it find and read every diagram, and writes what the move linker made of the
# book: totals, every main-line move it could not play (with the reason), and each page's text with its linked moves
# marked [like this] and diagrams as <D id>. Two runs (before and after a linker change) can then be compared.
#   py tests/e2e/pdf_book_scan.py http://localhost:5173/ book.pdf out.json [layers.json]
# With layers.json, also saves each page's text layer (links removed, diagrams placed) and the diagrams as read, so
# tests/e2e/pdf_relink.py can run the linker on them again in seconds, without the PDF.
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
    pg.wait_for_selector('.page canvas', timeout=60000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=3600000)
    pg.wait_for_function('window.__moves', timeout=600000)
    last, same = None, 0
    while same < 3:
        pg.wait_for_timeout(3000)
        now = pg.evaluate('JSON.stringify(window.__moves)')
        same = same + 1 if now == last else 0
        last = now
    st = json.loads(last)
    st['pages'] = pg.evaluate(r"""() => (window.__layers || []).map((l) => {
      const out = []
      for (const par of l.children) {
        if (par.classList.contains('pdf-fig')) { out.push('<D ' + par.dataset.id.slice(-6) + '>'); continue }
        let s = ''
        for (const n of par.childNodes) {
          const walk = (x) => { if (x.nodeType === 3) { s += x.textContent; return }
            if (x.classList && x.classList.contains('mv')) { s += '[' + x.textContent + ']'; return }
            if (x.classList && x.classList.contains('mv-bad')) { s += '{' + x.textContent + '}'; return }
            for (const c of x.childNodes) walk(c) }
          walk(n)
        }
        out.push(s)
      }
      return out.join('\n')
    })""")
    if len(sys.argv) > 4:
        cap = pg.evaluate(r"""async () => {
          const { unlinkMoves } = await import('/src/epub/moves.ts')
          const pages = (window.__layers || []).map((l) => { const c = l.cloneNode(true); unlinkMoves(c); return c.innerHTML })
          const diagrams = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => {
            const q = r.result.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) } })
          // The pages that are scans (their text is OCR: see src/chess/ocr.ts).
          const ocr = (window.__layers || []).flatMap((l, i) => (l.dataset.ocr ? [i] : []))
          return { pages, diagrams, ocr }
        }""")
        json.dump(cap, open(sys.argv[4], 'w', encoding='utf-8'), ensure_ascii=False)
    st['seconds'] = round(time.time() - t0)
    st['errors'] = errors
    json.dump(st, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print({k: v for k, v in st.items() if k not in ('problems', 'pages')}, len(st['problems']), 'problems')
    b.close()
