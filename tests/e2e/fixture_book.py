# The test book of tests/fixtures/moves-simple-chess.html (Simple Chess examples 38, 40 and 42, paraphrased) as an
# EPUB with blank pictures, and the diagrams the app read from the real book's pictures, saved as a reader's library
# would hold them.
import io, json, os, struct, zipfile, zlib

FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures')


def blank_png(w=40, h=40):
    raw = b''.join(b'\x00' + b'\xff' * w * 3 for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


def build_epub(html, images):
    body = html.replace('.jpg"', '.png"').replace('<br/>', '<br />')
    xhtml = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Open files</title></head>'
             f'<body><h1>Open files</h1>{body}</body></html>')
    items = ''.join(f'<item id="i{i}" href="images/{n}" media-type="image/png"/>' for i, n in enumerate(images))
    opf = ('<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Moves test book</dc:title><dc:identifier id="id">moves-test</dc:identifier></metadata>'
           f'<manifest><item id="ch" href="chapter.xhtml" media-type="application/xhtml+xml"/>{items}</manifest><spine><itemref idref="ch"/></spine></package>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('OEBPS/content.opf', opf)
        z.writestr('OEBPS/chapter.xhtml', xhtml)
        for n in images:
            z.writestr(f'OEBPS/images/{n}', blank_png())
    return buf.getvalue()


SEED = """
async ({ diagrams }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result); r.onerror = rej })
  const get = (store, op) => new Promise((res) => { const q = op(db.transaction(store, 'readwrite').objectStore(store)); q.onsuccess = () => res(q.result) })
  const [hash] = await get('books', (s) => s.getAllKeys())
  for (const [img, d] of Object.entries(diagrams)) {
    await get('diagrams', (s) => s.put({ id: 'test-' + img, bookHash: hash, page: 1, img: 'OEBPS/images/' + img.replace('.jpg', '.png'),
      rect: { x: 0, y: 0, w: 1, h: 1 }, placement: d.placement, orientation: 'white', sideToMove: d.side, sideSource: d.source,
      minConfidence: 0.99, confidences: [], corrected: false, createdAt: 0, updatedAt: 0 }))
  }
  return hash
}
"""


def open_fixture_book(pg, url, tmp):
    """Opens the test book in a fresh reader, with its diagrams as read from the real book; returns the fixture.
    The book is written to the folder tmp, which must stay until the test ends: the library reads it from there."""
    fixture = json.load(open(os.path.join(FIX, 'moves-simple-chess.json'), encoding='utf-8'))
    html = open(os.path.join(FIX, 'moves-simple-chess.html'), encoding='utf-8').read()
    book = os.path.join(tmp, 'moves-test-book.epub')
    open(book, 'wb').write(build_epub(html, [k.replace('.jpg', '.png') for k in fixture['diagrams']]))
    pg.goto(url)
    pg.wait_for_timeout(1000)
    pg.set_input_files('input[type=file]', book)
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function("!document.querySelector('.progress')", timeout=900000)
    pg.evaluate(SEED, {'diagrams': fixture['diagrams']})
    pg.goto(url)
    pg.locator('button.continue').first.click()
    pg.wait_for_selector('.epub-chapter', timeout=30000)
    pg.wait_for_function('window.__moves && window.__moves.moves > 0', timeout=120000)
    return fixture
