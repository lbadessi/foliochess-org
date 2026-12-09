# Times the bundled sample book (public/samples/my-chess-career.pdf) from "Try a sample" to "Book processed":
# first page on screen, model loading (scan shown until its first page is done), the diagram scan, move linking
# (window.__moves.ms), and window.__vision when the page sets it. Each run starts with an empty library.
# Writes the timings and every diagram read (page, rect, placement) so two builds can be compared.
#   py tests/e2e/scan_timing.py http://localhost:4173/ out.json [runs]
import json, sys, time
from playwright.sync_api import sync_playwright
from browser import PATHS
import os

URL, OUT = sys.argv[1], sys.argv[2]
RUNS = int(sys.argv[3]) if len(sys.argv) > 3 else 1

# Timestamps are taken in the page (performance.now), so polling from here doesn't blur them.
WATCH = r"""
window.__t = { steps: [] }
const mark = () => {
  const t = performance.now(), T = window.__t
  if (T.click == null) return
  if (T.firstPage == null && document.querySelector('.page canvas')) T.firstPage = t
  const p = document.querySelector('.progress')
  if (p) {
    const m = /page (\d+) of (\d+)/.exec(p.textContent) || /(\d+) of (\d+) pages/.exec(p.textContent)
    if (m && T.steps[T.steps.length - 1]?.[0] !== +m[1]) T.steps.push([+m[1], t])
  }
  if (T.processed == null && /Book processed/.test(document.body.innerText)) T.processed = t
}
new MutationObserver(mark).observe(document, { subtree: true, childList: true, characterData: true })
"""

DIAGRAMS = r"""() => new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => {
  const q = r.result.transaction('diagrams').objectStore('diagrams').getAll()
  q.onsuccess = () => res(q.result.map((d) => ({ page: d.page, rect: d.rect, placement: d.placement, side: d.sideToMove }))) } })"""

# Windows runs a headless browser as a background process at reduced speed, now and then: timings came out
# bimodal (scan and move linking both twice as fast in some runs). Keep it at full speed.
FULL_SPEED = ['--disable-renderer-backgrounding', '--disable-background-timer-throttling',
              '--disable-backgrounding-occluded-windows', '--disable-features=UseEcoQoSForBackgroundProcess']


def launch(p):
    for path in PATHS:
        if os.path.isfile(path):
            return p.chromium.launch(executable_path=path, args=['--no-sandbox', *FULL_SPEED])
    return p.chromium.launch(channel='msedge', args=FULL_SPEED)


runs = []
with sync_playwright() as p:
    b = launch(p)
    for i in range(RUNS):
        ctx = b.new_context(viewport={'width': 1500, 'height': 900})
        ctx.add_init_script(WATCH)
        pg = ctx.new_page()
        logs = []
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR {e}'))
        # When the models and ONNX Runtime are fetched, against the home page's load event (all in page time).
        # (Workers fetch them, so they don't show in the page's resource timing: watch the requests instead.)
        heavy = []
        pg.on('request', lambda r: r.url.endswith(('.onnx', '.wasm')) and '/pdfjs/' not in r.url and heavy.append(
            [r.url.split('/')[-1], round((time.time() - t_nav) * 1000)]))
        t_nav = time.time()
        pg.goto(URL)
        # CLICK_AT_LOAD=1: click as soon as the home page has loaded, giving it no time to load anything early.
        if os.environ.get('CLICK_AT_LOAD') == '1':
            pg.wait_for_load_state('load')
        else:
            pg.wait_for_load_state('networkidle')
            pg.wait_for_timeout(int(os.environ.get('CLICK_DELAY', '1500')))
        load = pg.evaluate("performance.getEntriesByType('navigation')[0].loadEventEnd")
        print('home page loaded at', round(load), 'ms; models/runtime requested at (ms, approx.)', list(heavy) or 'none yet')
        pg.evaluate('window.__t.click = performance.now()')
        pg.click('.sample-link')
        pg.wait_for_function('window.__t.processed != null', timeout=900000)
        pg.wait_for_function('window.__moves && window.__moves.ms != null', timeout=120000)
        pg.wait_for_timeout(1500)
        t = pg.evaluate('window.__t')
        moves = pg.evaluate('({ ms: window.__moves.ms, linked: window.__moves.linked, unplayable: window.__moves.unplayable })')
        vision = pg.evaluate('window.__vision || null')
        prof = pg.evaluate('window.__scanProf || null')
        if prof: prof = {k: [round(v[0]), v[1]] for k, v in sorted(prof.items())}
        diagrams = sorted(pg.evaluate(DIAGRAMS), key=lambda d: (d['page'], d['rect']['y'], d['rect']['x']))
        c, steps = t['click'], t['steps']
        first_step = next((s for s in steps if s[0] >= 2), None)
        r = {
            'firstPage': round((t['firstPage'] - c) / 1000, 2),
            'scanShown': round((steps[0][1] - c) / 1000, 2) if steps else None,
            # From the progress bar appearing to its first page done: mostly model loading.
            'modelWait': round((first_step[1] - steps[0][1]) / 1000, 2) if first_step else None,
            'scan': round((t['processed'] - (first_step[1] if first_step else c)) / 1000, 2),
            'processed': round((t['processed'] - c) / 1000, 2),
            'pages': steps[-1][0] if steps else None,
            'moves': moves,
            'vision': vision,
            'prof': prof,
            'diagrams': len(diagrams),
        }
        r['perPage'] = round(r['scan'] / max(1, (r['pages'] or 1) - 1), 3)
        print(f'run {i + 1}:', r)
        errs = [l for l in logs if 'error' in l.lower()]
        if errs: print('\n'.join(errs[:10]))
        runs.append({**r, 'steps': [[n, round((tt - c) / 1000, 2)] for n, tt in steps], 'diagramList': diagrams, 'info': [l for l in logs if l.startswith('info')]})
        ctx.close()
    b.close()

json.dump(runs, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
