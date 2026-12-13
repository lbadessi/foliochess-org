# A book's HTML is untrusted: links in an EPUB must never run script, however the "javascript:" is spelled.
# Builds an EPUB whose links would only set document.title if they ran, opens it, clicks each one and checks
# that the title is unchanged and the link no longer carries the script.
#   py tests/e2e/epub_sanitize.py [http://localhost:5173/]     (needs the dev server)
import os, sys, tempfile, zipfile
from playwright.sync_api import sync_playwright
from browser import launch

URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/').rstrip('/') + '/'
SVG = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="300" height="40"'
RUN = "void(document.title='ran')"
# id -> what the link tries
CASES = {
    'svg-tab': f'<svg {SVG}><a id="svg-tab" xlink:href="java&#9;script:{RUN}"><text x="5" y="25">svg tab</text></a></svg>',
    'svg-newline': f'<svg {SVG}><a id="svg-newline" xlink:href="&#10;java&#10;script:{RUN}"><text x="5" y="25">svg newline</text></a></svg>',
    'svg-href': f'<svg {SVG}><a id="svg-href" href="JavaScript:{RUN}"><text x="5" y="25">svg href</text></a></svg>',
    'svg-animate': f'<svg {SVG}><a id="svg-animate"><animate attributeName="href" values="javascript:{RUN}"/><text x="5" y="25">svg animate</text></a></svg>',
    'svg-set': f'<svg {SVG}><a id="svg-set"><set attributeName="href" to="javascript:{RUN}"/><text x="5" y="25">svg set</text></a></svg>',
    'html-tab': f'<p><a id="html-tab" href="java&#9;script:{RUN}">html tab</a></p>',
    'html-plain': f'<p><a id="html-plain" href="javascript:{RUN}">html plain</a></p>',
}
failures = []


def check(name, cond, detail=''):
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  -- {detail}'))
    if not cond:
        failures.append(name)


def build(path):
    xhtml = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head>'
             f'<body><h1>Links</h1>{"".join(CASES.values())}</body></html>')
    opf = ('<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Sanitize test</dc:title><dc:identifier id="id">sanitize</dc:identifier></metadata>'
           '<manifest><item id="ch" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch"/></spine></package>')
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('OEBPS/content.opf', opf)
        z.writestr('OEBPS/chapter.xhtml', xhtml)


with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    book = os.path.join(tmp, 'sanitize.epub')
    build(book)
    b = launch(p)
    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.set_input_files('input[type=file]', book)
    pg.wait_for_selector('#svg-tab', timeout=30000)
    print('EPUB links never run script')
    for case in CASES:
        pg.reload()
        pg.wait_for_selector(f'#{case}', timeout=30000)
        pg.wait_for_timeout(500)
        title = pg.title()
        link = pg.locator(f'#{case}')
        html = link.evaluate('e => e.outerHTML')
        check(f'{case}: no script left in the link', 'script:' not in html.replace('\t', '').replace('\n', '').lower(), html)
        link.click()
        pg.wait_for_timeout(500)
        check(f'{case}: clicking it runs nothing', pg.title() == title, pg.title())
    check('no page errors', not errors, errors)
    b.close()
print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
