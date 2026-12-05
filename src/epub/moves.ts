// Clickable moves in a book's text.
//
// Reads a chapter's text in order, finds move notation ("29 ♖e1", "30...axb4",
// "Nf3", "e2-e4"), and replays it on a board with chess.js. Only moves that are
// legal where they stand become links, so prose that merely looks like a move
// stays plain text.
//
// Main line or note? A run of moves set in bold or in a table, or a paragraph
// that is nearly all moves, is the game itself; a run inside prose is a
// variation, played from the game's position at its move number (or from the
// variation just before it in the same paragraph). A game starts at "1" or, for
// a fragment, from the diagram before it. Each diagram the game passes is a
// checkpoint: the two positions should agree.
import { Chess } from 'chess.js'
import type { Diagram } from '../chess/types'
import { toFen } from '../chess/position'

export interface MoveLink {
  /** Position the line starts from (a game's start, or a diagram). */
  startFen: string
  /** The line's moves in SAN; for the main game this array keeps growing as the text goes on. */
  sans: string[]
  /** How many of `sans` are played once this move is on the board. */
  ply: number
  /** "30...♖xf2" style label. */
  label: string
  main: boolean
}

/** A diagram whose picture disagrees with the game on a few squares: the game's position. */
export interface DiagramFix {
  id: string
  placement: string
  side: 'w' | 'b'
}

export interface LinkStats {
  fixes: DiagramFix[]
  moves: number
  games: number
  /** Diagrams the main line reached, and how many of them matched the game. */
  checkpoints: number
  matched: number
}

const FIGURINE: Record<string, string> = {
  '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': 'P', '♟': 'P',
}
const DIAGRAM = '\u0001'
const BLOCK = /^(p|div|li|h[1-6]|tr|table|blockquote|section|dd|dt|figure|figcaption|pre)$/

// One alternation, tried left to right at each position.
const TOKEN = new RegExp(
  [
    '(1-0|0-1|½-½|1\\/2-1\\/2)', // 1 result
    '([KQRBNP]?[a-h][1-8][-x:][a-h][1-8](?:=?[QRBN])?|O-O(?:-O)?|0-0(?:-0)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|P?[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)(?![a-z0-9])', // 2 move
    '(?<![\\d.])(\\d{1,3})(?!\\d)\\s*(\\.\\s?\\.\\s?\\.|…|\\.)?', // 3 number, 4 dots
    '(\\.\\.\\.|…)', // 5 black-to-move placeholder
    `(${DIAGRAM})`, // 6 diagram
    '([+#!?=∓±⩲⩱∞]+|\\(D\\)|[.,;:])', // 7 marks and punctuation that don't end a run
    '([A-Za-z\\u00C0-\\u024F]+|[()\\[\\]{}]|\\S)', // 8 anything else: prose ends a run
  ].join('|'),
  'gu',
)

interface MoveTok {
  start: number
  end: number
  ply: number
  san: string
  styled: boolean
}
interface Run {
  moves: MoveTok[]
  block: Element | null
}
type Event = { kind: 'run'; run: Run } | { kind: 'diagram'; el: Element } | { kind: 'result' }

/** Undoes linkMoves (before linking again). */
export function unlinkMoves(root: Element) {
  root.querySelectorAll('span.mv').forEach((s) => s.replaceWith(...Array.from(s.childNodes)))
  root.normalize()
}

/**
 * Finds and links the moves in one chapter.
 * @param diagramFor the diagram read from a picture (for fragments and checkpoints)
 */
export function linkMoves(
  root: Element,
  diagramFor: (fig: Element) => Diagram | undefined,
  links: WeakMap<Element, MoveLink>,
): LinkStats {
  // 1. The chapter's text as one string, with a map back to the text nodes.
  let text = ''
  const pieces: { node: Text; start: number }[] = []
  const figs: Element[] = []
  let lastBlock: Element | null = null
  const blockOf = (n: Node) => {
    for (let e = n.parentElement; e && e !== root; e = e.parentElement) if (BLOCK.test(e.localName)) return e
    return root
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) =>
      n instanceof Element && n.classList.contains('epub-fig') ? NodeFilter.FILTER_ACCEPT : n instanceof Element ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Element) {
      // A picture (the text inside it, if any, is skipped below).
      text += `\n${DIAGRAM}\n`
      figs.push(n)
      continue
    }
    if (n.parentElement?.closest('.epub-fig')) continue
    const b = blockOf(n)
    if (b !== lastBlock) {
      text += '\n'
      lastBlock = b
    }
    pieces.push({ node: n as Text, start: text.length })
    for (const ch of n.textContent ?? '') text += FIGURINE[ch] ?? ch
  }

  const nodeAt = (i: number) => {
    let lo = 0
    let hi = pieces.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (pieces[mid].start <= i) lo = mid
      else hi = mid - 1
    }
    return pieces[lo]
  }
  const styledAt = (i: number) => {
    const p = nodeAt(i)
    return !!p?.node.parentElement?.closest('b, strong, td, th')
  }

  // 2. Tokens into runs of consecutive moves.
  const events: Event[] = []
  let run: Run | null = null
  let pending: number | null = null
  let figIndex = 0
  const close = () => {
    if (run?.moves.length) events.push({ kind: 'run', run })
    run = null
  }
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index!
    if (m[1]) {
      close()
      pending = null
      events.push({ kind: 'result' })
    } else if (m[2]) {
      const last: MoveTok | undefined = run?.moves.at(-1)
      const ply: number | null = pending ?? (last ? last.ply + 1 : null)
      pending = null
      if (ply === null) {
        close()
        continue
      }
      if (last && ply !== last.ply + 1) close()
      const r: Run = run ?? (run = { moves: [], block: nodeAt(i) ? blockOf(nodeAt(i).node) : null })
      r.moves.push({ start: i, end: i + m[2].length, ply, san: m[2], styled: styledAt(i) })
    } else if (m[3]) {
      const n = Number(m[3])
      if (n < 1) continue
      const dots = m[4]?.replace(/\s/g, '')
      pending = (n - 1) * 2 + (dots === '...' || dots === '…' ? 1 : 0)
    } else if (m[5]) {
      if (pending !== null && pending % 2 === 0) pending++
    } else if (m[6]) {
      close()
      pending = null
      events.push({ kind: 'diagram', el: figs[figIndex++] })
    } else if (m[7]) {
      // Annotations and punctuation keep the run going.
    } else {
      close()
      pending = null
    }
  }
  close()

  // 3. Replay the runs.
  const stats: LinkStats = { fixes: [], moves: 0, games: 0, checkpoints: 0, matched: 0 }
  const wraps: { tok: MoveTok; link: MoveLink }[] = []
  interface Line {
    startFen: string
    basePly: number
    sans: string[]
    fens: string[] // fens[k] = position at ply basePly + k
  }
  let game: Line | null = null
  let lastDiagram: Diagram | null = null
  let notes: { line: Line; block: Element | null }[] = []

  const label = (t: MoveTok, san: string) => `${Math.floor(t.ply / 2) + 1}${t.ply % 2 ? '...' : '.'}${san}`
  const play = (chess: Chess, raw: string): string | null => {
    let s = raw.replace(/^P(?=[a-h])/, '').replace(/0/g, 'O').replace(/:/, 'x')
    const long = s.match(/^([KQRBN]?)([a-h][1-8])[-x]([a-h][1-8])=?([QRBN])?$/)
    try {
      if (long) return chess.move({ from: long[2], to: long[3], promotion: long[4]?.toLowerCase() }).san
      s = s.replace(/^([a-h]x?[a-h]?[1-8])([QRBN])$/, '$1=$2')
      return chess.move(s).san
    } catch {
      return null
    }
  }
  /** Plays a run's moves onto `line` from ply `from`; returns how many were legal. */
  const extend = (line: Line, moves: MoveTok[], main: boolean) => {
    const at = moves[0].ply - line.basePly
    const chess = new Chess(line.fens[at])
    let n = 0
    for (const t of moves) {
      const san = play(chess, t.san)
      if (!san) break
      line.sans[t.ply - line.basePly] = san
      line.fens[t.ply - line.basePly + 1] = chess.fen()
      line.sans.length = t.ply - line.basePly + 1
      line.fens.length = line.sans.length + 1
      wraps.push({ tok: t, link: { startFen: line.startFen, sans: line.sans, ply: line.sans.length, label: label(t, san), main } })
      n++
    }
    return n
  }
  const fromDiagram = (d: Diagram, ply: number): Line | null => {
    if (d.sideToMove !== (ply % 2 ? 'b' : 'w')) return null
    const fen = toFen(d.placement, d.sideToMove).replace(/ \d+ \d+$/, ` 0 ${Math.floor(ply / 2) + 1}`)
    try {
      new Chess(fen)
    } catch {
      return null
    }
    return { startFen: fen, basePly: ply, sans: [], fens: [fen] }
  }
  const start = new Chess().fen()

  for (const ev of events) {
    if (ev.kind === 'result') {
      game = null
      lastDiagram = null
      continue
    }
    if (ev.kind === 'diagram') {
      const d = diagramFor(ev.el)
      if (!d) continue
      lastDiagram = d
      if (game) {
        stats.checkpoints++
        const [now, turn] = game.fens[game.fens.length - 1].split(' ')
        if (now === d.placement) stats.matched++
        else if (game.basePly === 0 && game.sans.length >= 4 && turn === d.sideToMove && !d.corrected && squaresApart(now, d.placement) <= 4) {
          // A whole game replayed legally from move 1 is more reliable than a
          // picture read square by square: a few differing squares are misreads.
          stats.fixes.push({ id: d.id, placement: now, side: turn as 'w' | 'b' })
          stats.matched++
        }
      }
      continue
    }
    const r = ev.run
    const p = r.moves[0].ply
    const styled = r.moves.filter((t) => t.styled).length * 2 >= r.moves.length
    // A paragraph that is nearly all moves is a game score even without bold.
    const prose = (r.block?.textContent ?? '').split(/\s+/).filter((w) => /[A-Za-z]{3,}/.test(w) && !/^[KQRBNP♔-♟]?[a-h]?[1-8]?x?[a-h][1-8]/.test(w)).length
    const dense = prose <= 2
    let mainRun = styled || dense
    if (mainRun) {
      if (p === 0) {
        game = { startFen: start, basePly: 0, sans: [], fens: [start] }
        notes = []
        stats.games++
      } else if (game && p < game.basePly + game.sans.length) {
        // Earlier than where the game is: the text is quoting a past move, or this is a note in bold.
        const same = game.sans[p - game.basePly]
        if (same && play(new Chess(game.fens[p - game.basePly]), r.moves[0].san) === same) {
          // A repeat of the game's own moves (after a diagram, say): link them to the game.
          const g: Line = game
          const k = r.moves.findIndex((t) => t.ply >= g.basePly + g.sans.length)
          for (const t of k < 0 ? r.moves : r.moves.slice(0, k)) {
            const idx = t.ply - g.basePly
            if (g.sans[idx] && play(new Chess(g.fens[idx]), t.san) === g.sans[idx]) {
              wraps.push({ tok: t, link: { startFen: g.startFen, sans: g.sans, ply: idx + 1, label: label(t, g.sans[idx]), main: true } })
            }
          }
          if (k < 0) continue
          r.moves = r.moves.slice(k)
        } else {
          mainRun = false
        }
      } else if (!game || p > game.basePly + game.sans.length) {
        // A fragment: the game starts from the diagram before it.
        const g = lastDiagram ? fromDiagram(lastDiagram, p) : null
        if (!g) mainRun = false
        else {
          game = g
          notes = []
          stats.games++
        }
      }
    }
    if (mainRun && game) {
      if (!extend(game, r.moves, true) && !game.sans.length) game = null // a fragment whose diagram doesn't fit the moves
      continue
    }
    // A variation: continue a note in the same paragraph, or branch off the game.
    const candidates: Line[] = []
    for (const nb of [...notes].reverse()) {
      if (nb.block === r.block && p >= nb.line.basePly && p <= nb.line.basePly + nb.line.sans.length) candidates.push(nb.line)
    }
    if (game && p >= game.basePly && p <= game.basePly + game.sans.length) candidates.push(game)
    for (const base of candidates) {
      const line: Line = {
        startFen: base.startFen,
        basePly: base.basePly,
        sans: base.sans.slice(0, p - base.basePly),
        fens: base.fens.slice(0, p - base.basePly + 1),
      }
      if (extend(line, r.moves, false)) {
        notes.push({ line, block: r.block })
        break
      }
    }
  }

  // 4. Wrap the linked moves, last first so earlier offsets stay valid.
  // (Plain node splitting: live Range objects make large chapters very slow.)
  for (const { tok, link } of wraps.reverse()) {
    const a = nodeAt(tok.start)
    const b = nodeAt(tok.end - 1)
    if (!a || !b) continue
    const span = wrap(a.node, tok.start - a.start, b.node, tok.end - b.start)
    if (!span) continue
    span.className = link.main ? 'mv main' : 'mv'
    links.set(span, link)
    stats.moves++
  }
  return stats
}

/** Wraps the text from (a, aOff) to (b, bOff) in a new span, if it can be done cleanly. */
function wrap(a: Text, aOff: number, b: Text, bOff: number): HTMLSpanElement | null {
  if (bOff < (b.textContent?.length ?? 0)) b.splitText(bOff)
  const first = aOff > 0 ? a.splitText(aOff) : a
  const last = a === b ? first : b
  // Lift both ends to siblings under one parent: "<span>♗</span>xd5" wraps the
  // figurine's span with the text after it. Only whole elements are lifted.
  let x: Node = first
  let y: Node = last
  const empty = (n: Node | null) => !n || (n.nodeType === 3 && !n.textContent)
  while (x.parentNode && !x.parentNode.contains(y)) {
    if (!empty(x.previousSibling)) return null
    x = x.parentNode
  }
  while (y.parentNode !== x.parentNode) {
    if (!y.parentNode || !empty(y.nextSibling)) return null
    y = y.parentNode
  }
  const parent = x.parentNode
  if (!parent) return null
  const span = document.createElement('span')
  parent.insertBefore(span, x)
  for (let n: Node | null = x; n; ) {
    const next: Node | null = n === y ? null : n.nextSibling
    span.appendChild(n)
    n = next
  }
  return span
}

function squaresApart(a: string, b: string): number {
  const expand = (p: string) => p.replace(/\d/g, (n) => '.'.repeat(Number(n))).replace(/\//g, '')
  const x = expand(a)
  const y = expand(b)
  if (x.length !== 64 || y.length !== 64) return 64
  let n = 0
  for (let i = 0; i < 64; i++) if (x[i] !== y[i]) n++
  return n
}
