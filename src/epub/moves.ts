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
/** A game's heading after its number: "Name – Name" (players), within one line. */
const SOLUTION_HEAD = /^\s*[A-ZÀ-Ý][^\n–—]{0,60}?\s[–—-]\s*[A-ZÀ-Ý]/u
const CHESS_FONT: Record<string, string> = { '¢': 'K', '£': 'Q', '¤': 'N', '¥': 'B', '¦': 'R' }
const DIAGRAM = '\u0001'
const BLOCK = /^(p|div|li|h[1-6]|tr|table|blockquote|section|dd|dt|figure|figcaption|pre)$/

// One alternation, tried left to right at each position.
const TOKEN = new RegExp(
  [
    '(1[-–]0|0[-–]1|½[-–]½|1\\/2[-–]1\\/2)', // 1 result
    '([KQRBNP]?[a-h][1-8][-x:][a-h][1-8](?:=?[QRBN])?|O-O(?:-O)?|0-0(?:-0)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|P?[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)(?![a-z0-9])', // 2 move
    '(?<![\\d.])(\\d{1,3})(?!\\d)\\s*(\\.\\s?\\.\\s?\\.|…|\\.)?', // 3 number, 4 dots
    '(\\.\\.\\.|…)', // 5 black-to-move placeholder
    `(${DIAGRAM})`, // 6 diagram
    '([+#!?=∓±⩲⩱∞²³µ÷–\\uF0FC]+|\\(D\\)|\\(\\d{1,2}[.:]\\d{2}\\)|[.,;:])', // 7 marks, clock times like (1.59), punctuation: the run goes on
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
  block: Element | null
}
interface Run {
  moves: MoveTok[]
  block: Element | null
}
type Event = { kind: 'run'; run: Run } | { kind: 'diagram'; el: Element; solution?: boolean } | { kind: 'result'; block: Element | null; styled: boolean } | { kind: 'open' } | { kind: 'close' } | { kind: 'block' }

/** Undoes linkMoves (before linking again). */
export function unlinkMoves(root: Element | Element[]) {
  for (const r of Array.isArray(root) ? root : [root]) {
    r.querySelectorAll('span.mv').forEach((s) => s.replaceWith(...Array.from(s.childNodes)))
    r.normalize()
  }
}

/**
 * Finds and links the moves in one chapter (or in a PDF's pages, read as one text).
 * @param diagramFor the diagram read from a picture (for fragments and checkpoints)
 */
export function linkMoves(
  root: Element | Element[],
  diagramFor: (fig: Element) => Diagram | undefined,
  links: WeakMap<Element, MoveLink>,
): LinkStats {
  // 1. The chapter's text as one string, with a map back to the text nodes.
  let text = ''
  const pieces: { node: Text; start: number }[] = []
  const figs: Element[] = []
  let lastBlock: Element | null = null
  const roots = Array.isArray(root) ? root : [root]
  const rootSet = new Set<Element>(roots)
  const blockOf = (n: Node) => {
    let e = n.parentElement
    for (; e && !rootSet.has(e); e = e.parentElement) if (BLOCK.test(e.localName)) return e
    return e
  }
  for (const r of roots) {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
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
  }

  // Chess fonts that print pieces as symbols ("¤xe5†" in Quality Chess books), when a square follows.
  text = text.replace(/[¢£¤¥¦](?=[a-h]?[1-8]?x?[a-h][1-8])/g, (c) => CHESS_FONT[c]).replace(/[†‡]/g, (c) => (c === '†' ? '+' : '#'))

  // A common typo in converted books: the letter l for the digit 1 ("♕fl+", "♖xfl").
  text = text.replace(/([KQRBNx][a-h])l(?![a-z])/g, (_, a: string) => `${a}1`)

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

  // Diagrams numbered in the book (puzzle books), for solutions printed elsewhere.
  const byNumber = new Map<string, Element>()
  for (const f of figs) {
    const num = (f as HTMLElement).dataset.num
    if (num && !byNumber.has(num)) byNumber.set(num, f)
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
  let prevEnd = 0
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index!
    // A new paragraph closes any bracket left open in the last one.
    const newBlock = text.slice(prevEnd, i).includes('\n')
    if (newBlock) events.push({ kind: 'block' })
    prevEnd = i + m[0].length
    if (m[1]) {
      close()
      pending = null
      const at = nodeAt(i)
      events.push({ kind: 'result', block: at ? blockOf(at.node) : null, styled: styledAt(i) })
    } else if (m[2]) {
      const last: MoveTok | undefined = (run as Run | null)?.moves.at(-1)
      const ply: number | null = pending ?? (last ? last.ply + 1 : null)
      pending = null
      if (ply === null) {
        close()
        continue
      }
      // A note that ends where the game resumes ("...9 ♗c2!?" then the game's "9 ... ♖h7"):
      // a new paragraph in a different style starts a new run.
      const here = nodeAt(i) ? blockOf(nodeAt(i).node) : null
      const styled = styledAt(i)
      if (last && (ply !== last.ply + 1 || (last.block !== here && last.styled !== styled))) close()
      const r: Run = run ?? (run = { moves: [], block: here })
      r.moves.push({ start: i, end: i + m[2].length, ply, san: m[2], styled, block: here })
    } else if (m[3]) {
      const n = Number(m[3])
      if (n < 1) continue
      // "43. José Raúl Capablanca – Jacques Mieses": the solution to the diagram numbered 43.
      const numbered = m[4] === '.' ? byNumber.get(m[3]) : undefined
      if (numbered && SOLUTION_HEAD.test(text.slice(i + m[0].length, i + m[0].length + 90))) {
        close()
        pending = null
        events.push({ kind: 'diagram', el: numbered, solution: true })
        continue
      }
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
      // Brackets nest variations: "50 ♕h8+ ♔f5 (50...♔e7 51 ♕h4+) 51 ♕h7+".
      if (m[8] === '(' || m[8] === '[') events.push({ kind: 'open' })
      else if (m[8] === ')' || m[8] === ']') events.push({ kind: 'close' })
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
  // A diagram printed after the game's last move: a following run that doesn't continue the game may start a new fragment from it.
  let freshDiagram = false
  // The next run is the solution to a numbered diagram: the main line, whatever its style.
  let solution = false
  let notes: { line: Line; block: Element | null }[] = []

  const label = (t: MoveTok, san: string) => `${Math.floor(t.ply / 2) + 1}${t.ply % 2 ? '...' : '.'}${san}`
  /**
   * Plays one move; null if it isn't legal. With `fuzzy`, a move the book got
   * slightly wrong (a typo like "Ne3" where only Nc3 is possible, or a missing
   * "x") is accepted when exactly one legal move is that close to it.
   */
  const play = (chess: Chess, raw: string, fuzzy = false): string | null => {
    let s = raw.replace(/^P(?=[a-h])/, '').replace(/0/g, 'O').replace(/:/, 'x')
    const long = s.match(/^([KQRBN]?)([a-h][1-8])[-x]([a-h][1-8])=?([QRBN])?$/)
    try {
      if (long) return chess.move({ from: long[2], to: long[3], promotion: long[4]?.toLowerCase() }).san
      s = s.replace(/^([a-h]x?[a-h]?[1-8])([QRBN])$/, '$1=$2')
      return chess.move(s).san
    } catch {
      if (!fuzzy || long) return null
    }
    const want = s.replace(/[+#]/g, '')
    const close = chess.moves().filter((m) => nearMiss(want, m.replace(/[+#]/g, '')))
    return close.length === 1 ? chess.move(close[0]).san : null
  }
  /** Plays a run's moves onto `line` from ply `from`; returns how many were legal. */
  const extend = (line: Line, moves: MoveTok[], main: boolean) => {
    const at = moves[0].ply - line.basePly
    const chess = new Chess(line.fens[at])
    let n = 0
    for (const t of moves) {
      const san = play(chess, t.san, true)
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
  const fenFor = (placement: string, side: 'w' | 'b', ply: number) =>
    toFen(placement, side).replace(/ \d+ \d+$/, ` 0 ${Math.floor(ply / 2) + 1}`)
  /** How many of `moves` are legal in a row from `fen` (up to `limit`). */
  const playable = (fen: string, moves: MoveTok[], limit = moves.length) => {
    let chess: Chess
    try {
      chess = new Chess(fen)
    } catch {
      return -1
    }
    let n = 0
    for (const t of moves.slice(0, limit)) {
      if (!play(chess, t.san)) break
      n++
    }
    return n
  }
  /**
   * A game fragment starting from a diagram. When the moves stop being legal
   * part-way, the picture was probably misread: try small repairs (a piece's
   * colour, a piece that isn't there, a doubtful square read as something else)
   * and keep the one that lets the whole fragment be played.
   */
  const fromDiagram = (d: Diagram, ply: number, moves: MoveTok[], repair = true): Line | null => {
    const side = ply % 2 ? 'b' : 'w'
    if (d.sideToMove !== side && d.sideSource !== 'default' && d.sideSource !== 'check') return null
    let placement = d.placement
    let best = playable(fenFor(placement, side, ply), moves)
    if (best < moves.length && !d.corrected && repair) {
      const cells = expand(placement)
      // Doubtful squares first: confidences are in A1..H8 order.
      const conf = (k: number) => d.confidences[(7 - Math.floor(k / 8)) * 8 + (k % 8)] ?? 1
      const doubtful = Array.from({ length: 64 }, (_, k) => k).sort((x, y) => conf(x) - conf(y)).slice(0, 10)
      for (let round = 0; round < 3 && best < moves.length; round++) {
        let bestCells: string[] | null = null
        let bestScore = Math.max(0, best)
        const tryCells = (c: string[]) => {
          const score = playable(fenFor(collapse(c), side, ply), moves)
          if (score > bestScore) {
            bestScore = score
            bestCells = c.slice()
          }
        }
        // Simplest repairs first (a colour swap, a piece removed); on a tie the earlier one stays.
        for (const pass of [0, 1]) {
          for (let k = 0; k < 64; k++) {
            const was = cells[k]
            const options =
              pass === 0
                ? was === '.' ? [] : [was === was.toUpperCase() ? was.toLowerCase() : was.toUpperCase(), '.']
                : doubtful.includes(k) ? [...'KQRBNPkqrbnp.'] : []
            for (const o of options) {
              if (o === was) continue
              cells[k] = o
              tryCells(cells)
            }
            cells[k] = was
          }
        }
        if (!bestCells) break
        const next = collapse(bestCells)
        const full = playable(fenFor(next, side, ply), moves)
        if (full <= best) break
        cells.splice(0, 64, ...(bestCells as string[]))
        placement = next
        best = full
      }
      // Keep a repair only when it explains the fragment well.
      if (placement !== d.placement && (best === moves.length || best >= 12)) stats.fixes.push({ id: d.id, placement, side })
      else {
        placement = d.placement
        best = playable(fenFor(placement, side, ply), moves)
      }
    }
    if (best <= 0) return null
    const fen = fenFor(placement, side, ply)
    return { startFen: fen, basePly: ply, sans: [], fens: [fen] }
  }
  const start = new Chess().fen()

  const chapterStyled = events.some((e) => e.kind === 'run' && e.run.moves.some((t) => t.styled))
  // The line the last run was played on, and the lines open at each bracket.
  let lastLine: Line | null = null
  const stack: (Line | null)[] = []
  let prefer: Line | null = null
  for (const ev of events) {
    if (ev.kind === 'block') {
      stack.length = 0
      continue
    }
    if (ev.kind === 'open') {
      stack.push(lastLine)
      continue
    }
    if (ev.kind === 'close') {
      prefer = stack.pop() ?? null
      continue
    }
    if (ev.kind === 'result') {
      // "1-0" inside a note about another game doesn't end this one.
      if (!ev.styled && (chapterStyled || !mostlyMoves(ev.block))) continue
      stack.length = 0
      prefer = null
      game = null
      lastDiagram = null
      freshDiagram = false
      continue
    }
    if (ev.kind === 'diagram') {
      const d = diagramFor(ev.el)
      if (!d) continue
      if (ev.solution) {
        // A solution starts a new game from its diagram; the one before has ended.
        game = null
        notes = []
        solution = true
      }
      lastDiagram = d
      freshDiagram = true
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
    // Without bold or tables anywhere in the chapter, a paragraph of nearly only moves is the game.
    const dense = !chapterStyled && mostlyMoves(r.block)
    // Without any styling (a PDF's text), the game goes on in prose: a run at the game's next move
    // that fits it continues it ("17.♕xg2 ♖g4 pins the queen. 17...♖g4 18.♗xc5").
    const resumes = !chapterStyled && !!game && p === game.basePly + game.sans.length && playable(game.fens[game.fens.length - 1], r.moves) > 0
    let mainRun = (styled || dense || solution || resumes) && !stack.length
    solution = false
    if (mainRun) {
      const end = game ? game.basePly + game.sans.length : -1
      let fragment: Line | null = null
      if (p === 0) {
        game = { startFen: start, basePly: 0, sans: [], fens: [start] }
        notes = []
        stats.games++
      } else if (game && p === end) {
        // The game goes on.
      } else if (freshDiagram && lastDiagram && (fragment = fromDiagram(lastDiagram, p, r.moves))) {
        // A new game fragment, from the diagram just before it.
        game = fragment
        notes = []
        stats.games++
      } else if (game && p < end) {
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
      } else {
        mainRun = false
      }
    }
    if (mainRun && game) {
      lastLine = game
      prefer = null
      if (extend(game, r.moves, true)) freshDiagram = false
      else if (!game.sans.length) game = null // a fragment whose diagram doesn't fit the moves
      continue
    }
    // A variation: continue a note in the same paragraph, or branch off the game.
    const candidates: Line[] = []
    const covers = (l: Line) => p >= l.basePly && p <= l.basePly + l.sans.length
    if (prefer && covers(prefer)) candidates.push(prefer)
    prefer = null
    for (const nb of [...notes].reverse()) {
      if (nb.block === r.block && p >= nb.line.basePly && p <= nb.line.basePly + nb.line.sans.length) candidates.push(nb.line)
    }
    if (game && p >= game.basePly && p <= game.basePly + game.sans.length) candidates.push(game)
    let placed = false
    for (const base of candidates) {
      const line: Line = {
        startFen: base.startFen,
        basePly: base.basePly,
        sans: base.sans.slice(0, p - base.basePly),
        fens: base.fens.slice(0, p - base.basePly + 1),
      }
      if (extend(line, r.moves, false)) {
        notes.push({ line, block: r.block })
        lastLine = line
        placed = true
        break
      }
    }
    // Moves in prose right after a diagram ("Solution: 35.♖d8#"): played from the diagram as it was read.
    if (!placed && freshDiagram && lastDiagram && !stack.length) {
      const line = fromDiagram(lastDiagram, p, r.moves, false)
      if (line && extend(line, r.moves, false)) {
        notes.push({ line, block: r.block })
        lastLine = line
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

/** A paragraph that is nearly all moves is a game score even without bold. */
function mostlyMoves(block: Element | null): boolean {
  const words = (block?.textContent ?? '').split(/\s+/)
  return words.filter((w) => /[A-Za-z]{3,}/.test(w) && !/^[KQRBNP♔-♟]?[a-h]?[1-8]?x?[a-h][1-8]/.test(w)).length <= 2
}

/** One character different (same length), or the same apart from a capture sign. */
function nearMiss(a: string, b: string): boolean {
  if (a.replace('x', '') === b.replace('x', '')) return true
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 1) return false
  return d === 1
}

function expand(p: string): string[] {
  return [...p.replace(/\d/g, (n) => '.'.repeat(Number(n))).replace(/\//g, '')]
}

function collapse(cells: string[]): string {
  const rows: string[] = []
  for (let r = 0; r < 8; r++) rows.push(cells.slice(r * 8, r * 8 + 8).join('').replace(/\.+/g, (m) => String(m.length)))
  return rows.join('/')
}

function squaresApart(a: string, b: string): number {
  const x = expand(a)
  const y = expand(b)
  if (x.length !== 64 || y.length !== 64) return 64
  let n = 0
  for (let i = 0; i < 64; i++) if (x[i] !== y[i]) n++
  return n
}
