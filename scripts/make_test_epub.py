# Builds tests/fixtures/test-book.epub: 8 generated diagrams with known positions plus
# a photo and an ornament that must not be read as diagrams.  python3 -I scripts/make_test_epub.py
import sys, os, io, json, random, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'training'))
import generate as g
from PIL import Image, ImageDraw
rng = random.Random(7)
srcs = g.load_sources(verbose=False)
print(len(srcs), 'sources')
POS = [
 ('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR', 'w', 'White to move and win.'),
 ('6k1/5ppp/8/8/8/8/5PPP/3R2K1', 'w', 'White to play. A classic back-rank theme.'),
 ('r1b1k2r/ppppnppp/2n2q2/2b5/3NP3/2P1B3/PP3PPP/RN1QKB1R', 'b', 'Black to move.'),
 ('8/8/8/4k3/8/8/4P3/4K3', 'w', 'The basic king and pawn ending.'),
 ('r2q1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R', 'w', 'After 9.Qd2, a typical Yugoslav Attack position.'),
 ('2r3k1/p4ppp/1p6/8/8/1P6/P4PPP/2R3K1', 'b', 'Black to move. Who controls the c-file?'),
 ('rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR', 'w', 'The Sicilian Defence after 1.e4 c5.'),
 ('4r1k1/pp3ppp/8/3q4/8/1P4P1/P4P1P/2RQ2K1', 'w', 'Diagram 8. White to move.'),
]
def labels(fen):
    rows = fen.split('/'); out = ['1']*64
    for r, row in enumerate(rows):
        f = 0; rank = 7 - r
        for c in row:
            if c.isdigit(): f += int(c)
            else: out[rank*8+f] = c; f += 1
    return out
files = {}; truth = []
for i, (fen, side, cap) in enumerate(POS):
    src = srcs[(i*5) % len(srcs)]
    flipped = (i == 5)
    im, box = g.render_board(labels(fen), src, rng, flipped)
    im = im.resize((max(300, im.width), max(300, im.width)) if im.width < 300 else im.size)
    b = io.BytesIO(); im.convert('RGB').save(b, 'PNG' if i % 2 == 0 else 'JPEG', quality=90)
    name = f'images/d{i+1}.' + ('png' if i % 2 == 0 else 'jpg')
    files['OEBPS/' + name] = b.getvalue(); truth.append({'img': name, 'fen': fen, 'side': side, 'flipped': flipped})
# A non-diagram picture (a portrait-ish photo stand-in) and a square ornament.
ph = Image.new('RGB', (400, 520), (180, 160, 140)); d = ImageDraw.Draw(ph)
for k in range(60): x,y=rng.randint(0,300),rng.randint(0,400); d.ellipse([x,y,x+rng.randint(10,100),y+rng.randint(10,120)], outline=(rng.randint(0,255),)*3)
b = io.BytesIO(); ph.save(b, 'JPEG'); files['OEBPS/images/photo.jpg'] = b.getvalue()
orn = Image.new('RGB', (200, 200), 'white'); d = ImageDraw.Draw(orn); d.ellipse([20,20,180,180], outline='black', width=6); d.line([20,100,180,100], fill='black', width=4)
b = io.BytesIO(); orn.save(b, 'PNG'); files['OEBPS/images/ornament.png'] = b.getvalue()
def chap(title, body):
    return f'''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{title}</title><link rel="stylesheet" href="../style.css"/><script>alert(1)</script></head>
<body><h1>{title}</h1>{body}</body></html>'''
lorem = '<p>The first thing a student should do is to familiarise himself with the power of the pieces. This can best be done by learning how to accomplish quickly some of the simple mates. Every move should have a purpose, and the plan should be clear before the hand touches a piece.</p>'
def fig(i):
    t = truth[i]; fen, side, cap = POS[i]
    return f'<div class="fig"><img src="../{t["img"]}" alt="Diagram {i+1}"/><p class="cap">{cap}</p></div>'
chs = [
 ('Introduction', lorem*3 + '<p><img src="../images/photo.jpg" alt="The author"/></p>' + lorem*2 + '<p class="c"><img src="../images/ornament.png" alt=""/></p>'),
 ('Chapter 1. Opening ideas', lorem + fig(0) + lorem*2 + fig(6) + lorem),
 ('Chapter 2. Tactics', lorem + fig(1) + lorem + '<p onclick="alert(2)">Now try this one. <a href="chap3.xhtml#x">See chapter 3</a>.</p>' + fig(2) + lorem),
 ('Chapter 3. Endings', '<p id="x">'+lorem[3:] + fig(3) + lorem + fig(5) + lorem),
 ('Chapter 4. Middlegame plans', lorem + fig(4) + lorem*2 + fig(7) + lorem*3),
]
files['OEBPS/style.css'] = b'body{font-family:serif} .fig{text-align:center} .cap{font-style:italic}'
for i, (t, body) in enumerate(chs):
    files[f'OEBPS/text/chap{i}.xhtml'] = chap(t, body).encode()
manifest = ''.join(f'<item id="c{i}" href="text/chap{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(chs)))
manifest += '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>'
for k in files:
    if k.startswith('OEBPS/images/'):
        n = k[6:]; manifest += f'<item id="{n.replace("/","_").replace(".","_")}" href="{n}" media-type="image/{"png" if n.endswith("png") else "jpeg"}"/>'
spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(len(chs)))
files['OEBPS/content.opf'] = f'''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">folio-test-1</dc:identifier><dc:title>FolioChess Test Book</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-05T00:00:00Z</meta></metadata>
<manifest>{manifest}</manifest><spine>{spine}</spine></package>'''.encode()
files['OEBPS/nav.xhtml'] = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>' + ''.join(f'<li><a href="text/chap{i}.xhtml">{t}</a></li>' for i,(t,_) in enumerate(chs)) + '</ol></nav></body></html>').encode()
out = os.path.join(ROOT, 'tests/fixtures/') + 'test-book.epub'
with zipfile.ZipFile(out, 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
    for k, v in files.items(): z.writestr(k, v, compress_type=zipfile.ZIP_DEFLATED)
json.dump(truth, open(os.path.join(ROOT, 'tests/fixtures/') + 'test-book-epub.json', 'w'), indent=1)
print(out, os.path.getsize(out))
