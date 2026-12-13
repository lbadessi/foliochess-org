# A doubtful read is read again with its grid nudged (src/recognition/vision.worker.ts, steadyRead).
# tests/fixtures/nudge-white-king-g1.png is diagram 2 of tests/fixtures/test-book.pdf as Chrome on Linux rendered it:
# at the grid the board search finds there, the outlined white king on g1 (a grey square) was read as a black king,
# so the position had two black kings and no white one. The picture is fixed, so this reads the same on every machine.
#   py tests/e2e/steady_read.py [http://localhost:5173/]     (needs the dev server)
import base64, os, sys
from playwright.sync_api import sync_playwright
from browser import launch

URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/').rstrip('/') + '/'
PNG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures', 'nudge-white-king-g1.png')
EXPECTED = '6k1/5ppp/8/8/8/8/5PPP/3R2K1'
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


JS = '''async (data) => {
  const { recognizeDiagram } = await import('/src/recognition/recognizer.ts')
  const img = new Image(); img.src = data; await img.decode()
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0)
  const r = await recognizeDiagram(ctx.getImageData(0, 0, c.width, c.height), null, null)
  return r && { placement: r.placement, plausible: r.plausible, g1: r.confidences[6] }
}'''

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_selector('input[type=file]', state='attached')
    print('A doubtful read is read again with its grid nudged')
    r = pg.evaluate(JS, 'data:image/png;base64,' + base64.b64encode(open(PNG, 'rb').read()).decode())
    check('the board is found', r is not None)
    if r:
        check('the white king on g1 is read as white: one king each', r['placement'] == EXPECTED, r)
        check('the position counts as legal', r['plausible'], r)
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
