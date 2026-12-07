# Runs the move linker (src/epub/moves.ts) on a piece of book HTML in a real browser page, without opening a book,
# and returns what it linked: for each move span its text, label, main line or note, and the position it leads to.
# Needs the Vite dev server (it serves the TypeScript sources): npm run dev.
import json

JS = """
async ({ html, diagrams }) => {
  const { linkMoves } = await import('/src/epub/moves.ts')
  const { Chess } = await import('/node_modules/chess.js/dist/esm/chess.js')
  const root = document.createElement('section')
  root.className = 'epub-chapter'
  root.innerHTML = html
  // As the EPUB reader does: each picture in a frame named after its file.
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const fig = document.createElement('span')
    fig.className = 'epub-fig'
    fig.dataset.img = img.getAttribute('src').split('/').pop()
    img.replaceWith(fig)
    fig.appendChild(img)
  }
  document.body.appendChild(root)
  const byImg = {}
  for (const [img, d] of Object.entries(diagrams)) {
    byImg[img] = { id: img, bookHash: 'test', page: 1, img, rect: { x: 0, y: 0, w: 1, h: 1 }, placement: d.placement,
      orientation: 'white', sideToMove: d.side ?? 'w', sideSource: d.source ?? 'default', minConfidence: 1,
      confidences: d.confidences ?? [], corrected: !!d.corrected, createdAt: 0, updatedAt: 0 }
  }
  const links = new WeakMap()
  const stats = linkMoves(root, (fig) => byImg[fig.dataset.img], links)
  const out = []
  const paras = Array.from(root.querySelectorAll('p'))
  for (const s of Array.from(root.querySelectorAll('span.mv, span.mv-bad'))) {
    const l = links.get(s)
    const para = paras.indexOf(s.closest('p'))
    if (!l) { out.push({ text: s.textContent, para, bad: true, title: s.title }); continue }
    const g = new Chess(l.startFen)
    for (const m of l.sans.slice(0, l.ply)) g.move(m)
    out.push({ text: s.textContent, para, label: l.label, main: l.main, ply: l.ply, start: l.startFen, sans: l.sans.slice(0, l.ply), fen: g.fen() })
  }
  window.__last = { root, links }
  return { moves: out, stats: { ...stats, fixes: stats.fixes.map((f) => f.id) } }
}
"""


def link(page, html, diagrams=None):
    """Links the moves in `html` (pictures named by file, e.g. img42.jpg, read as `diagrams[name]`)."""
    page.evaluate("document.querySelectorAll('section.epub-chapter').forEach((s) => s.remove())")
    return page.evaluate(JS, {'html': html, 'diagrams': diagrams or {}})


def main_line(result):
    """The main-line moves as 'label' strings, in text order."""
    return [m['label'] for m in result['moves'] if m.get('main')]


if __name__ == '__main__':
    # python tests/e2e/moves_harness.py chapter.html diagrams.json [url]  -> prints the linked moves
    import sys
    from playwright.sync_api import sync_playwright
    from browser import launch
    html = open(sys.argv[1], encoding='utf-8').read()
    ds = json.load(open(sys.argv[2], encoding='utf-8'))
    url = sys.argv[3] if len(sys.argv) > 3 else 'http://localhost:5173/'
    with sync_playwright() as p:
        b = launch(p)
        pg = b.new_page()
        pg.goto(url)
        print(json.dumps(link(pg, html, ds), ensure_ascii=False, indent=1))
        b.close()
