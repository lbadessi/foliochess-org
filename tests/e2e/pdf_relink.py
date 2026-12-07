# Runs the move linker again on a PDF's text layers saved by pdf_book_scan.py (layers.json), in the dev server's page,
# and prints the totals and problems; with out.json, also writes each page's text with the links marked like
# pdf_book_scan.py does. Seconds instead of a minute and a half: for work on src/epub/moves.ts (not on the text layer,
# which is built from the PDF itself).
#   py tests/e2e/pdf_relink.py http://localhost:5173/ layers.json [out.json]
import json, sys
from playwright.sync_api import sync_playwright
from browser import launch

URL, CAP = sys.argv[1], sys.argv[2]
cap = json.load(open(CAP, encoding='utf-8'))

JS = r"""async ({ pages, diagrams, ocr }) => {
  const { linkMoves } = await import('/src/epub/moves.ts')
  const ls = pages.map((h, i) => { const d = document.createElement('div'); d.className = 'textLayer'; d.dataset.page = String(i + 1); d.innerHTML = h; return d })
  // Scanned pages, whose text is OCR.
  for (const i of ocr || []) ls[i].dataset.ocr = '1'
  // The diagrams placed again (as the reader does before linking), with the text layer's current rules.
  const { placeDiagrams } = await import('/src/pdf/textlayer.ts')
  // (The saved diagrams are every book's: this book's are those its pages show.)
  const shown = new Set(ls.flatMap((l) => Array.from(l.querySelectorAll('.pdf-fig'), (f) => f.dataset.id)))
  const book = new Set(diagrams.filter((d) => shown.has(d.id)).map((d) => d.bookHash))
  diagrams = diagrams.filter((d) => book.has(d.bookHash))
  ls.forEach((l, i) => placeDiagrams(l, diagrams.filter((d) => d.page === i + 1)))
  const links = new WeakMap()
  const st = linkMoves(ls, (fig) => diagrams.find((d) => d.id === fig.dataset.id), links)
  const text = ls.map((l) => {
    const out = []
    for (const par of l.children) {
      if (par.classList.contains('pdf-fig')) { out.push('<D ' + par.dataset.id.slice(-6) + '>'); continue }
      let s = ''
      const walk = (x) => { if (x.nodeType === 3) { s += x.textContent; return }
        if (x.classList && x.classList.contains('mv')) { s += '[' + x.textContent + ']'; return }
        if (x.classList && x.classList.contains('mv-bad')) { s += '{' + x.textContent + '}'; return }
        for (const c of x.childNodes) walk(c) }
      walk(par)
      out.push(s)
    }
    return out.join('\n')
  })
  // Every link: its page, the move as printed, the label, main line or note, and the position its line starts from.
  const linked = ls.flatMap((l, i) => Array.from(l.querySelectorAll('span.mv')).map((s) => {
    const k = links.get(s)
    return { page: i + 1, text: s.textContent, label: k.label, main: k.main, start: k.startFen, ply: k.ply, sans: k.sans.slice(0, k.ply) }
  }))
  // Each diagram against the main line around it: the position after the last main-line move before it, and before
  // the first one after it (the game's position where the book prints the board).
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const at = (k, after) => { const g = new Chess(k.startFen); for (const m of k.sans.slice(0, after ? k.ply : k.ply - 1)) g.move(m); return g.fen().split(' ')[0] }
  const seq = ls.flatMap((l, i) => Array.from(l.querySelectorAll('i.pdf-fig, span.mv')).map((el) => ({ el, page: i + 1 })))
  const audit = []
  seq.forEach(({ el, page }, j) => {
    if (!el.classList.contains('pdf-fig')) return
    const d = diagrams.find((x) => x.id === el.dataset.id)
    if (!d) return
    let before = null, after = null
    for (let k = j - 1; k >= 0 && !before; k--) { const l = links.get(seq[k].el); if (l?.main) before = l }
    for (let k = j + 1; k < seq.length && !after; k++) { const l = links.get(seq[k].el); if (l?.main) after = l }
    const same = (a, b) => a && b && a.sans === b.sans
    audit.push({ page, id: d.id, placement: d.placement,
      before: before && { label: before.label, match: at(before, true) === d.placement },
      after: after && { label: after.label, match: at(after, false) === d.placement, starts: after.ply === 1 && after.startFen.split(' ')[0] === d.placement },
      sameGame: same(before, after) })
  })
  return { ...st, carry: undefined, fixes: st.fixes.length, pages: text, linked, audit }
}"""

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page()
    pg.goto(URL)
    st = pg.evaluate(JS, cap)
    if len(sys.argv) > 3:
        json.dump(st, open(sys.argv[3], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print({k: v for k, v in st.items() if k not in ('problems', 'pages', 'linked', 'audit')}, len(st['problems']), 'problems')
    b.close()
