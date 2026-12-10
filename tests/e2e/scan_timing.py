# Times the Capablanca sample (public/samples/my-chess-career.pdf, opened with ?sample=capablanca) from "Try a sample" to "Book processed":
# first page on screen, model loading (scan shown until its first page is done), the diagram scan, move linking
# (window.__moves.ms), and window.__vision when the page sets it. Each run starts with an empty library.
# Writes the timings and every diagram read (page, rect, placement) so two builds can be compared.
# Each run has a browser of its own (a fresh profile), and records the time to the first diagram saved and the
# browser's peak memory (all its processes' working sets, sampled every 200 ms from click to Book processed).
# SCROLL_TO=100: once the scan has done SCROLL_AFTER pages (default 20), jump to that page and time until it is
# drawn, and the longest gap between frames meanwhile (smoothness while reading).
#   py tests/e2e/scan_timing.py http://localhost:4173/ out.json [runs]
import json, sys, time, threading
import psutil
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
// The first diagram the scan saves.
const put = IDBObjectStore.prototype.put
IDBObjectStore.prototype.put = function (...a) {
  const T = window.__t
  if (this.name === 'diagrams' && T.click != null && T.firstDiagram == null) T.firstDiagram = performance.now()
  return put.apply(this, a)
}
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


SCROLL = r"""async (n) => {
  const el = document.querySelector(`[data-page="${n}"]`)
  let gap = 0, last = performance.now(), done = false
  const frame = (t) => { gap = Math.max(gap, t - last); last = t; if (!done) requestAnimationFrame(frame) }
  requestAnimationFrame(frame)
  const t0 = performance.now()
  el.scrollIntoView()
  while (!el.querySelector('canvas[data-drawn]')) await new Promise((r) => setTimeout(r, 5))
  const ms = performance.now() - t0
  await new Promise((r) => requestAnimationFrame(r))
  done = true
  return { ms: Math.round(ms), maxFrameGap: Math.round(gap) }
}"""


def browser_memory():
    """The browser's processes' working sets, in MB (it is the only browser this script has open)."""
    total = 0
    for c in psutil.Process().children(recursive=True):
        try:
            if any(k in c.name().lower() for k in ('chrome', 'msedge', 'headless_shell')): total += c.memory_info().rss
        except psutil.Error:
            pass
    return total / 2**20


class PeakMemory(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True)
        self.peak, self.stop = 0, threading.Event()

    def run(self):
        while not self.stop.wait(0.2): self.peak = max(self.peak, browser_memory())


runs = []
with sync_playwright() as p:
    for i in range(RUNS):
        b = launch(p)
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
        pg.goto(URL + ('&' if '?' in URL else '?') + 'sample=capablanca')
        # CLICK_AT_LOAD=1: click as soon as the home page has loaded, giving it no time to load anything early.
        if os.environ.get('CLICK_AT_LOAD') == '1':
            pg.wait_for_load_state('load')
        else:
            pg.wait_for_load_state('networkidle')
            pg.wait_for_timeout(int(os.environ.get('CLICK_DELAY', '1500')))
        load = pg.evaluate("performance.getEntriesByType('navigation')[0].loadEventEnd")
        print('home page loaded at', round(load), 'ms; models/runtime requested at (ms, approx.)', list(heavy) or 'none yet')
        pg.evaluate('window.__t.click = performance.now()')
        mem = PeakMemory()
        mem.start()
        pg.click('.sample-link')
        scroll = None
        if os.environ.get('SCROLL_TO'):
            after = int(os.environ.get('SCROLL_AFTER', '20'))
            pg.wait_for_function(f'(window.__t.steps.at(-1) || [0])[0] >= {after}', timeout=900000)
            scroll = pg.evaluate(SCROLL, int(os.environ['SCROLL_TO']))
        pg.wait_for_function('window.__t.processed != null', timeout=900000)
        mem.stop.set()
        pg.wait_for_function('window.__moves && window.__moves.ms != null', timeout=120000)
        pg.wait_for_timeout(1500)
        t = pg.evaluate('window.__t')
        # The move linker's counts (and how many problems it reported), and its time.
        moves = pg.evaluate('Object.fromEntries(Object.entries(window.__moves).map(([k, v]) => [k, Array.isArray(v) ? v.length : v]).filter(([, v]) => typeof v === "number"))')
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
            'firstDiagram': round((t['firstDiagram'] - c) / 1000, 2) if t.get('firstDiagram') else None,
            'peakMB': round(mem.peak),
            'scroll': scroll,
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
