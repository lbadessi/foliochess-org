// A game as PGN, for another chess program (Lichess): its main line, its notes as variations, and the tags the
// book gives. Every move is replayed with chess.js first, so the PGN only holds moves that are legal where they
// stand; a note that doesn't replay is left out rather than written wrong. Tags the book doesn't give are left
// unknown ("?"), as the PGN standard says, never made up.
import { Chess } from 'chess.js'

const START = new Chess().fen()
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*'])
/** The seven tags every PGN game has, in the standard's order, and what each holds when unknown. */
const ROSTER: [string, string][] = [
  ['Event', '?'],
  ['Site', '?'],
  ['Date', '????.??.??'],
  ['Round', '?'],
  ['White', '?'],
  ['Black', '?'],
]

export interface PgnInput {
  /** Position the game starts from. */
  startFen: string
  /** The main line, in SAN. */
  moves: string[]
  /** Other lines, each a whole line from `startFen` (sharing the main line's moves up to where it branches off). */
  variations?: string[][]
  /** "1-0", "0-1", "1/2-1/2"; anything else is written "*" (unknown). */
  result?: string
  /** Known tags (Event, White, Black...): written in place of the unknown values. */
  tags?: Record<string, string | undefined>
  /** A comment before the first move. */
  comment?: string
}

export interface PgnOutput {
  pgn: string
  /** Moves of the main line written. */
  moves: number
  /** Variations written, and lines left out because they didn't replay from the start position. */
  variations: number
  dropped: number
}

type Node = { san: string; children: Node[] }

/** The SAN moves of `sans` replayed from `fen`, or null at the first one that isn't legal there. */
function replay(fen: string, sans: string[]): string[] | null {
  const g = new Chess(fen)
  const out: string[] = []
  for (const s of sans) {
    try {
      out.push(g.move(s).san)
    } catch {
      return null
    }
  }
  return out
}

// (A quote or backslash in a value becomes ' or /: escaped, some PGN readers, chess.js among them, can't read it.)
const tag = (name: string, value: string) => `[${name} "${value.replace(/\\/g, '/').replace(/"/g, "'")}"]`
const comment = (text: string) => `{ ${text.replace(/[{}]/g, '')} }`

/** Fills lines of at most 80 characters with the tokens, as PGN export format asks. */
function wrap(tokens: string[]): string {
  const lines: string[] = []
  let cur = ''
  for (const t of tokens) {
    if (cur && cur.length + 1 + t.length > 80) {
      lines.push(cur)
      cur = t
    } else cur = cur ? `${cur} ${t}` : t
  }
  if (cur) lines.push(cur)
  return lines.join('\n')
}

/**
 * The game as PGN: main line first, each variation in brackets after the move it replaces, nested where a note
 * branches off another note. Throws if the main line doesn't replay from `startFen`, or if chess.js can't read
 * the PGN back as the same game.
 */
export function buildPgn(input: PgnInput): PgnOutput {
  const moves = replay(input.startFen, input.moves)
  if (!moves) throw new Error('The main line has a move that is not legal where it stands.')
  // The moves as a tree: children[0] goes on with the line, the others are its variations.
  const root: Node = { san: '', children: [] }
  const add = (line: string[]) => {
    let node = root
    let fresh = false
    for (const san of line) {
      let next = node.children.find((c) => c.san === san)
      if (!next) {
        next = { san, children: [] }
        node.children.push(next)
        fresh = true
      }
      node = next
    }
    return fresh
  }
  add(moves)
  let variations = 0
  let dropped = 0
  for (const v of input.variations ?? []) {
    const line = replay(input.startFen, v)
    if (!line) dropped++
    else if (add(line)) variations++
  }

  const [, turn, , , , full] = input.startFen.split(' ')
  const firstPly = (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0)
  const tokens: string[] = []
  // A variation's bracket is written onto its first and last tokens: "(5. Nc3 d5)".
  let open = false
  const push = (t: string) => {
    tokens.push(open ? `(${t}` : t)
    open = false
  }
  if (input.comment) push(comment(input.comment))
  /** Writes `nodes[0]` and the line it goes on with, each other node as a variation after it. */
  const write = (nodes: Node[], ply: number, numbered: boolean) => {
    let cur = nodes
    let p = ply
    let number = numbered
    while (cur.length) {
      const [main, ...alts] = cur
      const n = Math.floor(p / 2) + 1
      if (p % 2 === 0) push(`${n}.`)
      else if (number) push(`${n}...`)
      push(main.san)
      for (const a of alts) {
        open = true
        write([a], p, true)
        tokens[tokens.length - 1] += ')'
      }
      // After a variation, Black's move needs its number again.
      number = alts.length > 0
      cur = main.children
      p++
    }
  }
  write(root.children, firstPly, true)
  const result = input.result && RESULTS.has(input.result) ? input.result : '*'
  tokens.push(result)
  const movetext = wrap(tokens)

  const head = ROSTER.map(([name, unknown]) => tag(name, input.tags?.[name]?.trim() || unknown))
  head.push(tag('Result', result))
  if (input.startFen !== START) head.push(tag('SetUp', '1'), tag('FEN', input.startFen))
  for (const [name, value] of Object.entries(input.tags ?? {})) {
    if (value?.trim() && !ROSTER.some(([n]) => n === name) && !['Result', 'SetUp', 'FEN'].includes(name)) head.push(tag(name, value.trim()))
  }
  const pgn = `${head.join('\n')}\n\n${movetext}\n`

  // Read back with chess.js: the same main line, from the same position.
  const check = new Chess()
  check.loadPgn(pgn)
  const back = check.history()
  if (back.length !== moves.length || back.some((s, i) => s !== moves[i])) throw new Error('The PGN does not read back as the same game.')
  return { pgn, moves: moves.length, variations, dropped }
}
