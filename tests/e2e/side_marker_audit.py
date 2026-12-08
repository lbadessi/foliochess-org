# Opens a whole PDF in the reader, lets it find and read every diagram, and reports the side-to-move markers it read:
# for each diagram its page, place, side to move and where that came from, and the marker (shape, fill, which way it
# points, where it sits, confidence, doubt). Totals are printed; everything is written to out.json.
#   py tests/e2e/side_marker_audit.py http://localhost:5173/ book.pdf out.json [truth.json]
# truth.json (optional) gives the expected side for diagrams, as {"<page>": ["w", "b", ...]} in reading order (left
# column top to bottom, then the right one); the report then counts right, wrong, uncertain and missed readings.
import collections, json, sys, time
from playwright.sync_api import sync_playwright
from browser import launch

URL, BOOK, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
truth = json.load(open(sys.argv[4], encoding='utf-8')) if len(sys.argv) > 4 else None
TRUST = 0.6  # MARKER_TRUST in src/recognition/side-marker.ts

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    t0 = time.time()
    pg.set_input_files('input[type=file]', BOOK)
    pg.wait_for_selector('text=/Book processed/', timeout=4 * 3600000)
    ds = pg.evaluate("""async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result) })
      return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) })
    }""")
    seconds = round(time.time() - t0)
    b.close()

rows = []
for d in sorted(ds, key=lambda d: (d['page'], d['rect']['x'] + d['rect']['w'] / 2 > 0.5, d['rect']['y'])):
    m = d.get('marker')
    rows.append({'page': d['page'], 'rect': {k: round(v, 4) for k, v in d['rect'].items()}, 'side': d['sideToMove'], 'source': d['sideSource'],
                 'marker': m, 'fen': d['placement'] + ' ' + d['sideToMove']})
by_page = collections.defaultdict(list)
for r in rows:
    by_page[r['page']].append(r)


def kind(r):
    m = r['marker']
    if m is None:
        return 'no marker'
    if not m.get('side'):
        return 'uncertain (' + m.get('doubt', 'unclear') + ')'
    if m['confidence'] < TRUST:
        return 'low confidence (not used)'
    return 'marker used' if r['source'] == 'marker' else f"marker agrees with {r['source']}" if r['side'] == m['side'] else f"marker overruled by {r['source']}"


totals = collections.Counter(kind(r) for r in rows)
shapes = collections.Counter(f"{r['marker']['fill']} {r['marker']['shape']} {r['marker'].get('pointing') or ''} {r['marker']['beside']}-{r['marker']['level']} -> {r['marker']['side']}".replace('  ', ' ')
                             for r in rows if r['marker'] and r['marker']['confidence'] >= TRUST)
report = {'book': BOOK, 'seconds': seconds, 'diagrams': len(rows), 'pages with diagrams': len(by_page), 'totals': dict(totals),
          'markers by appearance': dict(shapes), 'errors': errors}
if truth:
    check = collections.Counter()
    wrong = []
    for page, want in truth.items():
        got = by_page.get(int(page), [])
        if len(got) != len(want):
            check['page: diagram count differs'] += 1
            wrong.append({'page': int(page), 'want': want, 'got': [r['side'] for r in got], 'why': 'diagram count'})
            continue
        for i, (r, w) in enumerate(zip(got, want)):
            m = r['marker']
            if not m:
                check['missed'] += 1
            elif not m.get('side') or m['confidence'] < TRUST:
                check['uncertain'] += 1
            elif m['side'] == w:
                check['right'] += 1
            else:
                check['WRONG'] += 1
                wrong.append({'page': int(page), 'diagram': i + 1, 'want': w, 'marker': m})
            if r['side'] != w:
                check['side to move differs from truth'] += 1
    report['against truth'] = dict(check)
    report['problems'] = wrong
report['rows'] = rows
json.dump(report, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in report.items() if k not in ('rows', 'problems')}, ensure_ascii=False, indent=1))
