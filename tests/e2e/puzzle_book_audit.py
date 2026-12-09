# Puzzle book mode on a whole book: how many diagrams the reader found, how many carry a printed number, and how many
# were matched to the solution the book prints for them, by section. Writes the list to out.json for a closer look.
#   py tests/e2e/puzzle_book_audit.py http://localhost:5173/ "<book.pdf>" out.json
# (The Woodpecker Method takes about 8 minutes; Polgar's 1184 pages much longer.)
import json, sys, time
from collections import Counter
from playwright.sync_api import sync_playwright
from browser import launch

URL, PDF, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    t0 = time.time()
    pg.goto(URL)
    pg.set_input_files('input[type=file]', PDF)
    pg.wait_for_selector('text=/Book processed/', timeout=4 * 3600 * 1000)
    pg.get_by_role('button', name='Puzzles', exact=True).click()
    pg.wait_for_function('() => window.__puzzles && window.__puzzles.read', timeout=600000)
    pg.wait_for_timeout(1000)
    d = pg.evaluate('() => window.__puzzles')
    b.close()

ps = d['list']
numbered = [x for x in ps if x['num']]
solved = [x for x in ps if x['sans']]
print(f"{len(ps)} diagrams, {len(numbered)} numbered, {len(solved)} with a solution "
      f"({len(solved) / max(1, len(numbered)):.1%} of numbered); solutions read in {d['ms']} ms; {time.time() - t0:.0f} s in all")
lengths = Counter(min(len(x['sans']), 9) for x in solved)
print('solution length (plies):', dict(sorted(lengths.items())))
sections = {}
for x in ps:
    s = sections.setdefault(x['section'] or '(none)', [0, 0, 0])
    s[0] += 1
    s[1] += bool(x['num'])
    s[2] += bool(x['sans'])
for name, (n, num, sol) in sections.items():
    print(f'  {name[:60]:60} {n:5} diagrams {num:5} numbered {sol:5} solved')
json.dump(d, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
