# Puzzle book mode on real puzzle books, end to end: the diagrams listed by page and place on the page, each matched to
# the solution the book prints under its number, then solved move by move on the board.
#   py tests/e2e/puzzle_book_ui.py http://localhost:5173/ "<The Woodpecker Method.pdf>" "<Polgar, Chess 5334 Problems.pdf>"
# The books are copyrighted and stay out of the repo: the test cuts the pages it needs out of your copies (pypdf).
#   Woodpecker  p.33   exercises 1-6 (two columns)          p.225  their solutions ("1. Carl Hamppe - Wilhelm
#                                                                  Steinitz, Vienna 1860 30...Rxh2! 31.Kxh2 Rh8 mate")
#   Polgar      p.234  problems 1297-1302 (Black to move)   p.1001 their solutions ("1297 1...Nc5+ 1298 1...Qb2+")
# Checked: the index (page, place on the page, printed number) and every matched line against the book's own text;
# a multi-move puzzle (wrong move, hint, drag, the book's reply, click-to-move, solved); a clean solve; the solution
# shown (not counted as solved); a single-move puzzle; progress kept per book across a reload and a change of book.
import os, re, sys, tempfile
from pypdf import PdfReader, PdfWriter
from playwright.sync_api import sync_playwright
from browser import launch

URL = sys.argv[1].rstrip('/') + '/'
WOODPECKER = {
    'pdf': sys.argv[2], 'pages': [33, 225],
    'outline': [('1. Easy Exercises', 1), ('4. Solutions to Easy Exercises', 2)],  # as the book's own, on these pages
    # The book's main lines (check signs left out: the book prints them as daggers, the app as +).
    'lines': {1: 'Rxh2 Kxh2 Rh8', 2: 'Rf8 Bxf8 d6 Be6 Bxe6', 3: 'Bxf4 exf4 e5', 4: 'Rd2', 5: 'Bxf7 Kxf7 Nxe5', 6: 'Rxc6 bxc6 Ba5'},
}
POLGAR = {
    'pdf': sys.argv[3] if len(sys.argv) > 3 else None, 'pages': [234, 1001],
    'lines': {1: 'Nc5', 2: 'Qb2', 3: 'Qxg4', 4: 'Rxg2', 5: 'Nxf3', 6: 'Rxh3'},
}
failures = []


def check(what, ok, detail=''):
    print(('  ok   ' if ok else '  FAIL ') + what + (f'  ({detail})' if detail and not ok else ''))
    if not ok:
        failures.append(what)


def excerpt(book, tmp, name):
    src = PdfReader(book['pdf'])
    out = PdfWriter()
    for n in book['pages']:
        out.add_page(src.pages[n - 1])
    # An excerpt loses the book's bookmarks: keep those of the pages it has (the section a puzzle is in).
    for title, page in book.get('outline', []):
        out.add_outline_item(title, page - 1)
    path = os.path.join(tmp, f'{name} excerpt.pdf')
    out.write(path)
    return path


def puzzles(pg):
    pg.wait_for_function('() => window.__puzzles && window.__puzzles.read', timeout=120000)
    return pg.evaluate('() => window.__puzzles.list')


def pills(pg):
    """The solution's move badges, without their move numbers."""
    return [re.sub(r'^\s*\d+(\.|…)\s*', '', t) for t in pg.locator('.move-pill').all_inner_texts()]


def plain(sans):
    return ' '.join(s.rstrip('+#') for s in sans or [])


def square(pg, sq):
    b = pg.locator(f'.puzzle-board [data-square="{sq}"]').bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


def drag(pg, a, b):
    (x0, y0), (x1, y1) = square(pg, a), square(pg, b)
    pg.mouse.move(x0, y0)
    pg.mouse.down()
    for k in range(1, 11):
        pg.mouse.move(x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10)
        pg.wait_for_timeout(15)
    pg.mouse.up()
    pg.wait_for_timeout(250)


def click_move(pg, a, b):
    for sq in (a, b):
        x, y = square(pg, sq)
        pg.mouse.click(x, y)
        pg.wait_for_timeout(150)
    pg.wait_for_timeout(200)


MARKS_JS = '''() => Object.fromEntries([...document.querySelectorAll('.puzzle-board [data-square]')].map(s => {
    const o = [...s.querySelectorAll('div')].find(d => d.style.background)
    return [s.dataset.square, o ? getComputedStyle(o).background : '']  // as drawn: the theme's colours filled in
}).filter(([, bg]) => bg))'''
PIECES_JS = '''() => Object.fromEntries([...document.querySelectorAll('.puzzle-board [data-square]')]
    .map(s => [s.dataset.square, s.querySelector('[data-piece]')?.dataset.piece]).filter(([, p]) => p))'''
SELECTED, SAND_FROM, SAND_TO = 'rgba(110, 140, 60', 'rgba(222, 186, 96', 'rgba(214, 170, 70'


def marks(pg):
    """Each highlighted square's overlay (its CSS background), by square name."""
    return pg.evaluate(MARKS_JS)


def pieces(pg):
    """The pieces on the board as shown: {"e4": "wP"}."""
    return pg.evaluate(PIECES_JS)


def is_dot(bg):
    return 'radial-gradient' in bg and '33%' in bg


def is_ring(bg):
    return 'radial-gradient' in bg and '83%' in bg


def click_sq(pg, sq):
    x, y = square(pg, sq)
    pg.mouse.click(x, y)
    pg.wait_for_timeout(150)


def select_piece(pg, color, capture=False):
    """Clicks the pieces of `color` until one shows where it can go (one that can take, if asked): its square, the
    marks, and the target squares."""
    for sq, pc in pieces(pg).items():
        if pc[0] != color:
            continue
        click_sq(pg, sq)
        m = marks(pg)
        t = [s for s, bg in m.items() if is_dot(bg) or is_ring(bg)]
        if t and (not capture or any(is_ring(m[s]) for s in t)):
            return sq, m, t
    pg.keyboard.press('Escape')
    return None, {}, []


def board_from(pg):
    """'w' when a1 is drawn below a8 (White at the bottom), else 'b'."""
    a1 = pg.locator('.puzzle-board [data-square="a1"]').bounding_box()
    a8 = pg.locator('.puzzle-board [data-square="a8"]').bounding_box()
    return 'w' if a1['y'] > a8['y'] else 'b'


def turn_shown(pg):
    """The side to move as the card says it ('White to move' / 'Black to move')."""
    t = pg.locator('.puzzle-turn').inner_text()
    return 'w' if 'White to move' in t else 'b' if 'Black to move' in t else '?'


def card(pg):
    return pg.locator('.puzzle-card').inner_text()


def progress(pg):
    return pg.locator('.puzzle-progress').inner_text().replace('\n', ' ').strip()


def wait_text(pg, sel, text, timeout=5000):
    try:
        pg.locator(sel).filter(has_text=text).first.wait_for(timeout=timeout)
        return True
    except Exception:
        return False


def piece_squares(fen, piece):
    rows = fen.split(' ')[0].split('/')
    out = []
    for r, row in enumerate(rows):
        f = 0
        for ch in row:
            if ch.isdigit():
                f += int(ch)
            else:
                if ch == piece:
                    out.append('abcdefgh'[f] + str(8 - r))
                f += 1
    return out


def open_book(pg, path):
    pg.goto(URL)
    pg.set_input_files('input[type=file]', path)
    pg.wait_for_selector('text=/Book processed/', timeout=600000)
    pg.get_by_role('button', name='Puzzles', exact=True).click()
    pg.wait_for_selector('.puzzle-card', timeout=30000)


def check_index(pg, book, name):
    ps = puzzles(pg)
    first = [p for p in ps if p['page'] == 1]
    check(f'{name}: 6 puzzles on the exercise page, numbered by place on the page', [p['index'] for p in first] == [1, 2, 3, 4, 5, 6], [p['index'] for p in first])
    for i, want in book['lines'].items():
        p = first[i - 1] if i - 1 < len(first) else {}
        check(f'{name}: page 1 puzzle {i} (No. {p.get("num")}) has the book\'s line {want}', plain(p.get('sans')) == want, plain(p.get('sans')))
    return first


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1400, 'height': 950})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))

    print('Woodpecker')
    open_book(pg, excerpt(WOODPECKER, tmp, 'Woodpecker'))
    check('the URL says puzzles', pg.evaluate('location.hash').endswith('/puzzles'))
    wp = check_index(pg, WOODPECKER, 'Woodpecker')
    check('Woodpecker: printed numbers 1-6 read beside the boards', [x['num'] for x in wp] == ['1', '2', '3', '4', '5', '6'], [x['num'] for x in wp])
    check('Woodpecker: section from the book\'s outline', all(x['section'] == '1. Easy Exercises' for x in wp), [x['section'] for x in wp])
    hash_wp = pg.evaluate('location.hash')

    # Puzzle 1 (Black: 30...Rxh2+ 31.Kxh2 Rh8+): a wrong move, a hint, then the line.
    p1 = wp[0]
    c = card(pg)
    check('opens on page 1, puzzle 1, No. 1', 'Page 1 · Puzzle 1' in c and 'No. 1' in c, c[:80])
    check('Black to move, with the prompt', 'Black to move' in c and 'Find the best move or continuation.' in c, c)
    king = piece_squares(p1['fen'], 'k')[0]
    wrong = False
    for df in (-1, 0, 1):
        for dr in (-1, 0, 1):
            f, r = ord(king[0]) + df, int(king[1]) + dr
            if (df or dr) and ord('a') <= f <= ord('h') and 1 <= r <= 8 and not wrong:
                drag(pg, king, chr(f) + str(r))
                wrong = pg.locator('.puzzle-feedback.wrong').count() > 0
    check('a wrong move: told it is not the book\'s move', wrong and "not the book's move" in card(pg), card(pg))
    check('...and the puzzle is marked for review', 'Review' in card(pg))
    pg.get_by_role('button', name='Hint').click()
    frm = p1['uci'][0][:2]
    check(f'hint names the piece to move and its square ({frm}), not where it goes', f'on {frm}' in card(pg) and p1['uci'][0][2:4] not in pg.locator('.puzzle-feedback').inner_text(), card(pg))
    drag(pg, frm, p1['uci'][0][2:4])
    check('the first move is right; the book is replying', 'is replying' in card(pg), card(pg))
    # During the reply the board takes no move (not even for the other side).
    w = piece_squares(p1['fen'], 'K')[0]
    drag(pg, w, p1['uci'][1][2:4])
    ok = wait_text(pg, '.puzzle-feedback', p1['sans'][1])
    check(f'the book\'s reply {p1["sans"][1]} is played and announced', ok and 'Black to move' in card(pg), card(pg))
    click_move(pg, p1['uci'][2][:2], p1['uci'][2][2:4])
    c = card(pg)
    check('the last move by click-to-move completes the line', 'Line complete' in c and 'Solved.' in c, c)
    check('the line\'s moves are shown as badges', plain(pills(pg)) == WOODPECKER['lines'][1], pills(pg))
    check('progress: 1 / 6 solved', progress(pg).startswith('1 / 6 solved'), progress(pg))
    check('solved with help: still in review', 'review' in c.lower(), c)

    # Puzzle 2 (White, 5 plies): solved cleanly.
    pg.get_by_role('button', name='Next puzzle', exact=True).click()
    check('Next puzzle goes to page 1, puzzle 2', 'Page 1 · Puzzle 2' in card(pg), card(pg)[:60])
    p2 = wp[1]
    for k in range(0, len(p2['uci']), 2):
        drag(pg, p2['uci'][k][:2], p2['uci'][k][2:4])
        if k + 1 < len(p2['uci']):
            wait_text(pg, '.puzzle-feedback', p2['sans'][k + 1])
    c = card(pg)
    check('a multi-move puzzle solved: 3 own moves, 2 replies', 'Solved.' in c and 'review' not in c.lower(), c)
    check('progress: 2 / 6 solved', progress(pg).startswith('2 / 6 solved'), progress(pg))

    # Solved: the board is free for analysis, with the highlights of the online analysis boards.
    last = p2['uci'][-1]
    m = marks(pg)
    check('last move: both squares in sand, deeper where the piece stands', SAND_FROM in m.get(last[:2], '') and SAND_TO in m.get(last[2:4], ''), (m.get(last[:2]), m.get(last[2:4])))
    check('the engine is off until the reader turns it on', 'off' in pg.locator('.puzzle-card .engine-name').inner_text() and pg.locator('.evalbar').count() == 0)
    # (The line ends in mate: no piece can move there. One move back, the side that gave it is to move.)
    pg.get_by_role('button', name='Previous move').click()
    pg.wait_for_timeout(300)
    check('one move back: the position before the mate, in analysis', 'analysis' in card(pg), card(pg))
    side = pieces(pg)[last[:2]][0]
    other = 'w' if side == 'b' else 'b'
    sq, m, t = select_piece(pg, side, capture=True)
    if not sq:
        sq, m, t = select_piece(pg, side)
    on_board = pieces(pg)
    check(f'click a {side} piece: its square in olive', bool(sq) and SELECTED in m.get(sq, ''), (sq, m.get(sq)))
    check('...a dot or a ring on each square it can go to', bool(t), t)
    check('...dots only on empty squares, rings only on pieces it can take',
          all((is_dot(m[s]) and s not in on_board) or (is_ring(m[s]) and on_board.get(s, ' ')[0] == other) for s in t), {s: (m[s][:40], on_board.get(s)) for s in t})
    click_sq(pg, sq)
    check('clicking the selected piece again clears it', not any(is_dot(v) or is_ring(v) for v in marks(pg).values()) and SELECTED not in marks(pg).get(sq, ''))
    click_sq(pg, sq)
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(100)
    check('Escape clears it', not any(is_dot(v) or is_ring(v) for v in marks(pg).values()))
    click_sq(pg, sq)
    nowhere = next(s for s in (f + r for f in 'abcdefgh' for r in '12345678') if s not in t and s not in on_board)
    click_sq(pg, nowhere)
    check('a click on a square it cannot go to clears it', not any(is_dot(v) or is_ring(v) for v in marks(pg).values()))

    # Flipped: the same squares marked, under the same pieces.
    click_sq(pg, sq)
    before = pg.locator(f'.puzzle-board [data-square="{sq}"]').bounding_box()
    pg.get_by_role('button', name='Flip board').click()
    pg.wait_for_timeout(300)
    after = pg.locator(f'.puzzle-board [data-square="{sq}"]').bounding_box()
    m2 = marks(pg)
    piece_box = pg.locator(f'.puzzle-board [data-square="{sq}"] [data-piece]').bounding_box()
    check('flipped: the board turned', abs(before['y'] - after['y']) > 10 or abs(before['x'] - after['x']) > 10, (before, after))
    check('flipped: the same squares marked the same way (selection, targets, last move)', m2 == m, (sorted(m), sorted(m2)))
    check('flipped: the olive square is the one the piece stands on',
          SELECTED in m2.get(sq, '') and piece_box and abs(piece_box['x'] - after['x']) < 3 and abs(piece_box['y'] - after['y']) < 3, (piece_box, after))
    pg.get_by_role('button', name='Flip board').click()
    pg.wait_for_timeout(300)

    # Automatic orientation: the puzzle's side to move at the bottom for the whole puzzle, whoever is to move in its
    # analysis (it never turns back and forth); off, as before.
    auto = pg.locator('.puzzle-card').get_by_role('switch', name='Automatically flip board to side to move')
    check('auto flip: off by default', auto.get_attribute('aria-checked') == 'false')
    base = board_from(pg)
    auto.click()
    pg.wait_for_timeout(300)
    seen = []
    for _ in range(3):
        seen.append((turn_shown(pg), board_from(pg)))
        pg.get_by_role('button', name='Previous move').click()
        pg.wait_for_timeout(300)
    check('auto flip on: the puzzle\'s side to move at the bottom through its moves, both sides to move',
          {o for _, o in seen} == {base} and len({t for t, _ in seen}) == 2, (base, seen))
    flip = pg.get_by_role('button', name='Flip board')
    check('auto flip on: Flip board works', flip.is_enabled())
    flip.click()
    pg.wait_for_timeout(300)
    flipped = board_from(pg)
    pg.get_by_role('button', name='Next move').click()
    pg.wait_for_timeout(300)
    check('...turns the board, and it holds through a move', flipped != base and board_from(pg) == flipped, (base, flipped, board_from(pg)))
    flip.click()
    pg.wait_for_timeout(300)
    for _ in range(2):
        pg.get_by_role('button', name='Next move').click()
    auto.click()
    pg.wait_for_timeout(300)
    check('auto flip off: the board as before (the solver\'s side)', board_from(pg) == base, (base, board_from(pg)))

    # Either side moves: first the side to move, then the other, by click and by drag.
    sq, m, t = select_piece(pg, side)
    click_sq(pg, t[0])
    pg.wait_for_timeout(200)
    c = card(pg)
    check('a move of the side to move is played (not judged against the book)', 'analysis' in c and f'{"White" if other == "w" else "Black"} to move' in c and 'not the book' not in c, c)
    check('...shown as a move of the reader\'s own', pg.locator('.move-pill.variation').count() == 1)
    m = marks(pg)
    check('...and becomes the last move highlighted', SAND_FROM in m.get(sq, '') and SAND_TO in m.get(t[0], ''), (m.get(sq), m.get(t[0])))
    sq2, _, t2 = select_piece(pg, other)
    pg.keyboard.press('Escape')
    drag(pg, sq2, t2[0])
    check('then a move of the other side, by drag', pg.locator('.move-pill.variation').count() == 2 and f'{"White" if side == "w" else "Black"} to move' in card(pg), card(pg))
    pg.get_by_role('button', name='Previous move').click()
    pg.get_by_role('button', name='Previous move').click()
    check('step back through the moves', pg.locator('.move-pill.current').count() == 1 and 'variation' not in pg.locator('.move-pill.current').get_attribute('class'))
    pg.get_by_role('button', name="Back to the book's line").click()
    check("back to the book's line: the solution again, nothing of the reader's", plain(pills(pg)) == WOODPECKER['lines'][2] and pg.locator('.move-pill.variation').count() == 0, pills(pg))
    pg.get_by_role('button', name='Puzzle start').click()
    check('to the puzzle start: no last move', not marks(pg), marks(pg))
    check('still solved, still counted once', progress(pg).startswith('2 / 6 solved'), progress(pg))

    # Stockfish on: its score, lines, bar and arrow; off: all gone. Messages to the engine are counted.
    pg.evaluate('''() => { const post = Worker.prototype.postMessage; window.__uci = [];
        Worker.prototype.postMessage = function (m) { if (typeof m === 'string') window.__uci.push(m); return post.apply(this, arguments) } }''')
    pg.get_by_role('switch', name='Engine').click()
    ok = wait_text(pg, '.puzzle-card .engine-name', 'depth', timeout=60000)
    pg.wait_for_timeout(500)
    check('engine on: it analyzes the position (depth, lines, bar)', ok and pg.locator('.puzzle-card .engine .line').count() >= 1 and pg.locator('.evalbar').count() == 1, pg.locator('.puzzle-card .engine').inner_text())
    pg.get_by_role('button', name='Next move').click()
    pg.wait_for_timeout(400)
    gos = [x for x in pg.evaluate('window.__uci') if x.startswith('go ')]
    check('a new position: a new search', len(gos) >= 2, gos)
    pg.get_by_role('switch', name='Engine').click()
    pg.wait_for_timeout(300)
    check('engine off: no score, lines or bar', 'off' in pg.locator('.puzzle-card .engine-name').inner_text() and pg.locator('.puzzle-card .engine .line').count() == 0 and pg.locator('.evalbar').count() == 0)
    pg.get_by_role('switch', name='Engine').click()
    wait_text(pg, '.puzzle-card .engine-name', 'depth', timeout=60000)

    # Puzzle 3: being solved, the engine is never asked; the highlights still show where a piece can go.
    pg.get_by_role('button', name='Next puzzle', exact=True).click()
    pg.wait_for_timeout(300)
    n = len([x for x in pg.evaluate('window.__uci') if x.startswith('go ')])
    pg.wait_for_timeout(1500)
    n2 = len([x for x in pg.evaluate('window.__uci') if x.startswith('go ')])
    check('an unsolved puzzle: no engine, no bar, no search started', pg.locator('.puzzle-card .engine').count() == 0 and pg.locator('.evalbar').count() == 0 and n2 == n, (n, n2))
    p3side = wp[2]['fen'].split(' ')[1]
    sq, m, t = select_piece(pg, p3side)
    check('solving: a click on a piece shows where it can go', bool(sq) and SELECTED in m.get(sq, '') and bool(t), (sq, t))
    pg.keyboard.press('Escape')

    # Puzzle 3: the solution shown is not a solve.
    pg.get_by_role('button', name='Solution').click()
    check('solution shown: analysis with the engine (still on)', wait_text(pg, '.puzzle-card .engine-name', 'depth', timeout=30000))
    pg.get_by_role('switch', name='Engine').click()  # (off again: the engine is the reader's choice)
    check('the full solution is shown', plain(pills(pg)) == WOODPECKER['lines'][3], pills(pg))
    check('...marked as seen, not solved', 'Solution seen' in card(pg) and progress(pg).startswith('2 / 6'), card(pg))
    check('Review counts the two puzzles that needed help', 'Review (2)' in pg.locator('.puzzle-bar').inner_text(), pg.locator('.puzzle-bar').inner_text())

    # Automatic orientation across puzzles: a hand flip holds for its puzzle only; each puzzle, skipped to or back to,
    # opens from its own side to move, and stepping its moves never turns it.
    auto = pg.locator('.puzzle-card').get_by_role('switch', name='Automatically flip board to side to move')
    auto.click()
    pg.wait_for_timeout(300)
    check(f'auto flip on: puzzle 3 from its side to move ({p3side})', board_from(pg) == p3side, board_from(pg))
    seen = {(turn_shown(pg), board_from(pg))}
    for label in ['Next move', 'Next move', 'Previous move', 'Puzzle start']:
        pg.get_by_role('button', name=label).click()
        pg.wait_for_timeout(250)
        seen.add((turn_shown(pg), board_from(pg)))
    check(f'...and from {p3side} through both sides\' moves of its solution', {o for _, o in seen} == {p3side} and len({t for t, _ in seen}) == 2, seen)
    pg.get_by_role('button', name='Flip board').click()
    pg.wait_for_timeout(300)
    check('...flipped by hand', board_from(pg) != p3side, board_from(pg))
    p4side = wp[3]['fen'].split(' ')[1]
    pg.get_by_role('button', name='Next puzzle (skip)').click()
    pg.wait_for_timeout(400)
    check(f'skip to puzzle 4: the hand flip dropped, from its side to move ({p4side})', 'Puzzle 4' in card(pg) and board_from(pg) == p4side, (card(pg)[:40], board_from(pg)))
    pg.get_by_role('button', name='Previous puzzle').click()
    pg.wait_for_timeout(400)
    check(f'back to puzzle 3: from {p3side} again', 'Puzzle 3' in card(pg) and board_from(pg) == p3side, (card(pg)[:40], board_from(pg)))
    auto.click()
    pg.wait_for_timeout(300)

    pg.reload()
    pg.wait_for_selector('.puzzle-card', timeout=60000)
    check('after a reload: still puzzles, same progress, same puzzle', progress(pg).startswith('2 / 6') and 'Page 1 · Puzzle 3' in card(pg), (progress(pg), card(pg)[:40]))
    pg.get_by_role('button', name='☰ Puzzles').click()
    pg.get_by_role('tab', name='Review').click()
    items = pg.locator('.puzzle-list .puzzle-item').count()
    check('the index filtered to review lists 2 puzzles', items == 2, items)
    pg.get_by_role('tab', name='All').click()
    heads = pg.locator('.puzzle-group-title').all_inner_texts()
    check('the index groups by chapter, not by page', heads == ['1. Easy Exercises'], heads)
    nums = [t.split('\n')[0] for t in pg.locator('.puzzle-list .puzzle-item').all_inner_texts()]
    check('each tile shows the book\'s puzzle number', nums == ['1', '2', '3', '4', '5', '6'], nums)
    pg.get_by_role('button', name='Close the puzzle index').click()

    # Three chapters: page 50 (Nos. 103-108), the first page of Intermediate, the first page of Advanced.
    print('Woodpecker, three chapters')
    chapters = {'pdf': WOODPECKER['pdf'], 'pages': [50, 71, 199],
                'outline': [('1. Easy Exercises', 1), ('2. Intermediate Exercises', 2), ('3. Advanced Exercises', 3)]}
    open_book(pg, excerpt(chapters, tmp, 'Woodpecker chapters'))
    ps = puzzles(pg)
    pg.get_by_role('button', name='☰ Puzzles').click()
    heads = pg.locator('.puzzle-group-title').all_inner_texts()
    check('the index: one group per chapter, in the book\'s order', heads == [t for t, _ in chapters['outline']], heads)
    easy = pg.locator('.puzzle-group').filter(has_text='1. Easy Exercises')
    nums = [t.split('\n')[0] for t in easy.locator('.puzzle-item').all_inner_texts()]
    check('Easy Exercises lists Nos. 103-108 by their own numbers', nums == [str(n) for n in range(103, 109)], nums)
    shown = pg.locator('.puzzle-list .puzzle-item').count()
    check('every puzzle is in the index', shown == len(ps), (shown, len(ps)))
    pg.get_by_role('textbox', name='Find a puzzle by its number, page or chapter').fill('No. 105')
    nums = pg.locator('.puzzle-list .puzzle-item').all_inner_texts()
    check('search "No. 105" finds that one puzzle', len(nums) == 1 and nums[0].startswith('105'), nums)
    pg.locator('.puzzle-list .puzzle-item').first.click()
    c = card(pg)
    check('clicking it opens Page 1 · Puzzle 3 · No. 105 in Easy Exercises, and closes the index',
          'Page 1 · Puzzle 3' in c and 'No. 105' in c and '1. Easy Exercises' in c and pg.locator('.puzzle-index').count() == 0, c[:90])
    pg.get_by_role('button', name='☰ Puzzles').click()
    check('the search is cleared when the index opens again', pg.locator('.puzzle-list .puzzle-item').count() == len(ps))
    pg.get_by_role('textbox', name='Find a puzzle by its number, page or chapter').fill('intermediate')
    heads = pg.locator('.puzzle-group-title').all_inner_texts()
    check('search by chapter name', heads == ['2. Intermediate Exercises'], heads)
    pg.get_by_role('textbox', name='Find a puzzle by its number, page or chapter').fill('')
    pg.locator('.puzzle-group-head').filter(has_text='1. Easy Exercises').click()
    check('a chapter folds away', easy.locator('.puzzle-item').count() == 0 and pg.locator('.puzzle-group').count() == 3)
    pg.get_by_role('tab', name='To solve').click()
    # (This excerpt has no solution pages, so none of its puzzles has a solution to solve against.)
    todo = sum(1 for x in ps if x['sans'])
    check('To solve: only the puzzles with a solution', pg.locator('.puzzle-list .puzzle-item').count() == todo, todo)
    pg.get_by_role('tab', name='Solved').click()
    check('Solved: nothing solved in this book yet', pg.locator('.puzzle-list .puzzle-item').count() == 0 and 'No puzzles here' in pg.locator('.puzzle-list').inner_text())
    pg.get_by_role('tab', name='All').click()
    pg.get_by_role('button', name='Close the puzzle index').click()

    # No outline: the groups come from the running heads, or else by page; every puzzle still listed.
    print('Woodpecker, no outline')
    open_book(pg, excerpt({'pdf': WOODPECKER['pdf'], 'pages': [50, 71]}, tmp, 'Woodpecker no outline'))
    ps = puzzles(pg)
    pg.get_by_role('button', name='☰ Puzzles').click()
    heads = pg.locator('.puzzle-group-title').all_inner_texts()
    print('    groups:', heads)
    check('without an outline: grouped, and no puzzle dropped', heads and pg.locator('.puzzle-list .puzzle-item').count() == len(ps), heads)
    pg.get_by_role('button', name='Close the puzzle index').click()
    pg.goto(URL + hash_wp)
    pg.wait_for_selector('.puzzle-card', timeout=60000)

    if POLGAR['pdf']:
        print('Polgar')
        open_book(pg, excerpt(POLGAR, tmp, 'Polgar'))
        pol = check_index(pg, POLGAR, 'Polgar')
        check('Polgar: printed numbers 1297-1302', [x['num'] for x in pol] == [str(n) for n in range(1297, 1303)], [x['num'] for x in pol])
        # (Its head is one line: the book's title, then the section. Only the section is kept.)
        check('Polgar (no outline): section from the running head', all(x['section'] == '2.2 Combinations #2 (451-3514)' for x in pol), [x['section'] for x in pol])
        pg.get_by_role('button', name='☰ Puzzles').click()
        heads = pg.locator('.puzzle-group-title').all_inner_texts()
        check('Polgar: the index groups by that section', heads == ['2.2 Combinations #2 (451-3514)'], heads)
        pg.get_by_role('button', name='Close the puzzle index').click()
        check('Polgar: progress starts at 0 (its own)', progress(pg).startswith('0 / 6'), progress(pg))
        q = pol[0]
        drag(pg, q['uci'][0][:2], q['uci'][0][2:4])
        c = card(pg)
        check('a single-move puzzle: one move solves it', 'Line complete' in c and 'Solved.' in c, c)
        check('progress: 1 / 6 solved', progress(pg).startswith('1 / 6 solved'), progress(pg))
        pg.get_by_role('button', name='Next puzzle', exact=True).click()
        check('Next puzzle: No. 1298', 'No. 1298' in card(pg), card(pg)[:60])

        # Back to the other book: its own progress.
        pg.goto(URL + hash_wp)
        pg.wait_for_selector('.puzzle-card', timeout=60000)
        check('Woodpecker keeps its own progress (2 / 6) after Polgar', progress(pg).startswith('2 / 6'), progress(pg))

    # The book view still works: Show in book opens the diagram on the analysis board.
    pg.get_by_role('button', name='Show in book').click()
    pg.wait_for_selector('.panel input[aria-label=FEN]', timeout=20000)
    check('Show in book: the pages and the analysis board are back', pg.locator('.page').count() > 0 and not pg.evaluate('location.hash').endswith('/puzzles'))

    if POLGAR['pdf']:
        # Polgar's page 3: its picture scans as a board with two black kings, no legal position. Opening it as a
        # puzzle threw in chess.js and blanked the whole site; now it says why it can't be played.
        print('Polgar page 3 (a board that is no legal position)')
        open_book(pg, excerpt({**POLGAR, 'pages': [3]}, tmp, 'Polgar page 3'))
        # Open each of the page's boards from the index: the site stays up, and the misread one says why.
        n = len(puzzles(pg))
        said = []
        for i in range(n):
            pg.get_by_role('button', name='☰ Puzzles').click()
            pg.locator('.puzzle-list .puzzle-item').nth(i).click()
            pg.wait_for_selector('.puzzle-card', timeout=10000)
            if pg.locator('.puzzle-unplayable').count():
                said.append(pg.locator('.puzzle-unplayable').inner_text())
        check('the site is still there after opening every board', pg.locator('.puzzle-card').count() == 1 and pg.locator('.topbar').count() == 1)
        check("the misread board says it can't be played, and why", any('kings' in s for s in said), said)
        pg.get_by_role('button', name='Show in book').click()
        pg.wait_for_selector('.page', timeout=20000)
        check('Show in book still works from it', not pg.evaluate('location.hash').endswith('/puzzles'))
    check('no page errors', not errors, errors)
    b.close()

print('PASS' if not failures else f'FAIL: {len(failures)}')
sys.exit(1 if failures else 0)
