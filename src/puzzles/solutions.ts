// A puzzle book's solutions, matched to its numbered diagrams.
//
// Puzzle books print a number beside each diagram and the solutions elsewhere (at the back, after a chapter, on the
// next page), each under the same number:
//   The Woodpecker Method   "314. Leopold Carranza - Jose Raul Capablanca, Buenos Aires 1911 12...♗xc2! Capturing a
//                            pawn that's defended twice. 13.♕xc2 ♘c4"   (main line in bold, notes in plain text)
//   Polgár, 5334 Problems   "1264 1...Qe1+ 2.BXe1 RXe1m 1265 1...Bh3+ ..."   (variations in brackets, m = mate)
//                           "4938 Polgar - X, Budapest 1985 1.e4 c5 ... (Diagram) 16...Nxg2!"   (games: the puzzle is
//                            the position at "(Diagram)")
// An entry is the solution to a diagram only when its moves can be played from that diagram's position: the number
// alone is never trusted (prose is full of numbers), and nothing is guessed. A diagram no entry fits has no solution.
//
// The main line is what the solver plays and the book answers: moves outside brackets, in bold when the entry sets its
// main line in bold, each one the next move by its number. Every move is played on a board; the line stops at the
// first one that can't be played, so a solution is always a sequence of legal moves.
import { Chess } from 'chess.js'
import { playMove } from '../chess/san.ts'
import { cleanNotation } from '../chess/notation.ts'
import { inferCastling } from '../chess/position.ts'
import type { Side } from '../chess/types'

/** A diagram that can have a solution: its printed number and its position. */
export interface NumberedPuzzle {
  id: string
  num: string
  placement: string
  side: Side
  /** Where the diagram is in the text: its solution comes after it (a number before it is something else). */
  at: number
}

export interface Solution {
  /** The position the solution starts from: the diagram, with the side to move and move number the solution gives. */
  startFen: string
  /** The main line, in SAN: the solver's moves and the book's replies, alternately. */
  sans: string[]
  /** The same moves as UCI ("h4h2", "f7f8n"). */
  uci: string[]
  /** The source the entry names before its moves ("Carl Hamppe – Wilhelm Steinitz, Vienna 1860"), if any. */
  source: string
  /** The entry as printed, from its first move: the book's own notes, for the full solution. */
  text: string
  /** Where the entry starts in the text. */
  at: number
}

// One alternation, tried left to right at each position.
const TOKEN = new RegExp(
  [
    '(\\(\\s?Dia-?\\s?gram\\s?\\))', // 1 "(Diagram)": a game's moves up to the puzzle position end here
    '(?<![\\w.,/–-])(\\d{1,4})(?![\\d])(\\s?(?:\\.\\s?\\.\\s?\\.|\\.\\.|…)|\\.)?', // 2 a number, 3 its dots
    '(O-O(?:-O)?|0-0(?:-0)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)(?![a-z0-9])', // 4 a move
    '([()[\\]{}])', // 5 brackets: variations, "[threatening Qa7m]"
    '([A-Za-z\\u00C0-\\u024F]{2,})', // 6 a word
  ].join('|'),
  'gu',
)
/** What a move number is followed by: a move. */
const MOVE_AFTER = /^\s?(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8]|O-O|0-0)/

type Tok =
  | { k: 'diagram'; at: number }
  /** A number that may be an entry's; `heading` when it starts a line ("314. Leopold ...", not "London (1) 1864"). */
  | { k: 'entry'; at: number; end: number; num: string; heading: boolean }
  | { k: 'moveno'; at: number; ply: number; full: number; side: Side }
  | { k: 'move'; at: number; end: number; san: string; bold: boolean }
  | { k: 'open'; at: number }
  | { k: 'close'; at: number }
  | { k: 'word'; at: number }

/** The text with a puzzle book's own marks rewritten (same length): skak's "m" for mate ("RXe1m", "h1Rm", "O-Om"). */
function prepare(text: string): string {
  // (The mate sign first: a capture written "QXf7m" is only read as one once nothing follows its square.)
  return cleanNotation(text.replace(/(?<=(?:[a-h][1-8](?:=?[QRBN])?|O-O(?:-O)?|0-0(?:-0)?))m(?![A-Za-z])/g, '#'))
}

function tokenize(text: string, bold: ArrayLike<number>): Tok[] {
  const toks: Tok[] = []
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index!
    if (m[1]) toks.push({ k: 'diagram', at })
    else if (m[2]) {
      const end = at + m[0].length
      const dots = m[3]?.replace(/\s/g, '')
      // A move number has its move right after it ("12...♗xc2", "31.♔xh2", "29 ♖e1"); any other number may be an
      // entry's ("314. Leopold", "1264 1...").
      if (MOVE_AFTER.test(text.slice(end, end + 8))) {
        const full = Number(m[2])
        if (full < 1) continue
        const black = !!dots && dots !== '.'
        toks.push({ k: 'moveno', at, full, side: black ? 'b' : 'w', ply: (full - 1) * 2 + (black ? 1 : 0) })
      } else if (text[at - 1] !== '(' && text[at - 1] !== '[') {
        // (A number in brackets is a round or a count, "London (1) 1864", never an entry's.)
        toks.push({ k: 'entry', at, end, num: m[2], heading: /(?:^|\n)[ \t]*$/.test(text.slice(Math.max(0, at - 20), at)) })
      }
    } else if (m[4]) {
      // A move is in the main line's style when its square is (a figurine is often set in a font of its own).
      const sq = m[4].search(/[a-h][1-8](?!.*[a-h][1-8])/)
      toks.push({ k: 'move', at, end: at + m[4].length, san: m[4], bold: !!bold[at + Math.max(0, sq)] })
    } else if (m[5]) toks.push({ k: m[5] === '(' || m[5] === '[' || m[5] === '{' ? 'open' : 'close', at })
    else toks.push({ k: 'word', at })
  }
  return toks
}

const fenOf = (placement: string, side: Side, full: number) => `${placement} ${side} ${inferCastling(placement)} - 0 ${full}`

/**
 * Plays `san` in the position, only if it is legal there exactly as printed. (No reading of a misprint as the one legal
 * move it is near: on a misread diagram that picks another move, and a wrong answer is worse than none.)
 */
function legal(fen: string, san: string): boolean {
  try {
    return playMove(new Chess(fen), san, { explain: false }).ok
  } catch {
    return false // not a position chess.js accepts
  }
}

/** The next entry starts here: a higher number than this one's, with its moves right after it ("4468 1.e4" after
 *  4467's game; not the year in "Budapest 1985 1.e4"). */
const nextEntry = (toks: Tok[], j: number, num: string) => {
  const t = toks[j]
  return t.k === 'entry' && Number(t.num) > Number(num) && toks[j + 1]?.k === 'moveno'
}

/**
 * Where an entry's solution starts: after its "(Diagram)" when it gives the game from its first move (the puzzle is
 * the position there, whatever earlier moves happen to be legal in it), else the first move number after its heading.
 */
function firstMoves(toks: Tok[], k: number, text: string): number[] {
  const at = toks[k].at
  const num = (toks[k] as Extract<Tok, { k: 'entry' }>).num
  for (let j = k + 1; j < toks.length && toks[j].at < at + 4000 && !nextEntry(toks, j, num); j++) {
    if (toks[j].k !== 'diagram') continue
    if (toks[j + 1]?.k === 'moveno' && !text.slice(toks[j].at, toks[j + 1].at).includes('\n\n')) return [j + 1]
    break
  }
  for (let j = k + 1; j < toks.length && toks[j].at < at + 400; j++) {
    const t = toks[j]
    if (t.k === 'moveno') return [j]
    if (t.k === 'diagram') break
  }
  return []
}

/** The main line of an entry, from its first move number (token `k`) up to token `end`. */
function mainLine(toks: Tok[], k: number, end: number, startFen: string): { sans: string[]; uci: string[] } {
  const first = toks[k] as Extract<Tok, { k: 'moveno' }>
  // Bold main line: only when the first move is set in it and some other move is not (the notes).
  let firstMove: Extract<Tok, { k: 'move' }> | undefined
  let plain = false
  for (let j = k + 1; j < end; j++) {
    const t = toks[j]
    if (t.k !== 'move') continue
    firstMove ??= t
    if (!t.bold) plain = true
  }
  const byBold = !!firstMove?.bold && plain
  const chess = new Chess(startFen)
  const sans: string[] = []
  const uci: string[] = []
  let expect = first.ply
  let numbered: number | null = null // the ply the last move number gave, waiting for its move
  let follows = false // the last move read was played: an unnumbered move right after it is the next one
  let depth = 0
  for (let j = k; j < end; j++) {
    const t = toks[j]
    if (t.k === 'open') depth++
    else if (t.k === 'close') depth = Math.max(0, depth - 1)
    if (depth > 0 || t.k === 'open' || t.k === 'close') {
      follows = false
      numbered = null
      continue
    }
    if (t.k === 'diagram') break
    if (t.k === 'word' || t.k === 'entry') {
      follows = false
      numbered = null
    } else if (t.k === 'moveno') numbered = t.ply
    else if (t.k === 'move') {
      // (In a book that sets its main line in bold, a bold move after a note goes on with it, numbered or not.)
      const ply = numbered ?? (follows || (byBold && sans.length) ? expect : null)
      numbered = null
      if ((byBold && !t.bold) || ply !== expect) {
        follows = false
        continue
      }
      const r = playMove(chess, t.san, { explain: false })
      if (!r.ok) break // a move that can't be played ends the line: what follows would be from a wrong position
      sans.push(r.san)
      uci.push(r.uci)
      expect++
      follows = true
    }
  }
  return { sans, uci }
}

/** What an entry names before its moves: the game, up to its year, when it is one ("Carl Hamppe – Wilhelm Steinitz,
 *  Vienna 1860 The bishop on d6 is pinned..." gives the game, not the hint after it). */
function sourceOf(heading: string): string {
  const h = heading.replace(/\s+/g, ' ').replace(/^[\s.:)]+/, '').trim()
  const year = h.match(/^.{3,140}?\b(?:1[5-9]\d\d|20\d\d)\b\)?/)
  if (year) return year[0]
  return h.length <= 80 && !/[.!?]\s/.test(h) && /[A-Z]/.test(h) ? h : ''
}

/**
 * The solutions in a book's text, by diagram id. `text` is the whole book in reading order and `bold[i]` says whether
 * its i-th character is set in bold (both as printed, figurines and all); `puzzles` are the numbered diagrams.
 */
export function findSolutions(text: string, bold: ArrayLike<number>, puzzles: NumberedPuzzle[]): Map<string, Solution> {
  const clean = prepare(text)
  const toks = tokenize(clean, bold)
  const byNum = new Map<string, NumberedPuzzle[]>()
  for (const p of puzzles) byNum.set(p.num, [...(byNum.get(p.num) ?? []), p])

  // 1. Entries: a diagram's number, then (in its heading, or after its "(Diagram)") moves that are legal from that
  // diagram's position. A book that numbers each chapter from 1 has several diagrams per number: the first one not
  // yet solved whose position fits.
  // A book whose entries are headings ("314. Leopold Carranza - ...", each starting its line) gives every solution so:
  // there, a number in running text is never one, even when the heading's own moves don't fit its diagram (a misread
  // board, or a misprint) and some other number's moves happen to.
  let found = match(toks, clean, byNum, false)
  const headings = found.filter((f) => (toks[f.k] as Extract<Tok, { k: 'entry' }>).heading).length
  if (found.length >= 10 && headings >= found.length * 0.9) found = match(toks, clean, byNum, true)

  // 2. Each entry runs to the next one.
  const out = new Map<string, Solution>()
  found.forEach((f, i) => {
    const endTok = i + 1 < found.length ? found[i + 1].k : toks.length
    const endAt = i + 1 < found.length ? toks[found[i + 1].k].at : clean.length
    const { sans, uci } = mainLine(toks, f.first, Math.max(endTok, f.first + 1), f.startFen)
    if (!sans.length) return
    const entry = toks[f.k] as Extract<Tok, { k: 'entry' }>
    const startAt = toks[f.first].at
    out.set(f.puzzle.id, {
      startFen: f.startFen,
      sans,
      uci,
      source: sourceOf(clean.slice(entry.end, startAt)),
      text: clean.slice(startAt, Math.min(endAt, startAt + 1200)).replace(/\s+/g, ' ').trim(),
      at: entry.at,
    })
  })
  return out
}

type Hit = { k: number; first: number; puzzle: NumberedPuzzle; startFen: string }

/** The entries, in the text's order: each number whose first move is legal from a diagram with that number. */
function match(toks: Tok[], clean: string, byNum: Map<string, NumberedPuzzle[]>, headingsOnly: boolean): Hit[] {
  const found: Hit[] = []
  const taken = new Set<string>()
  const usedFirst = new Set<number>()
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k]
    if (t.k !== 'entry' || (headingsOnly && !t.heading)) continue
    const options = byNum.get(t.num)
    if (!options) continue
    let hit: Hit | null = null
    for (const first of firstMoves(toks, k, clean)) {
      if (usedFirst.has(first)) continue
      // A number in running text whose moves come after another entry's heading is not their entry: the heading is.
      if (!t.heading && toks.slice(k + 1, first).some((x) => x.k === 'entry' && x.heading)) continue
      const mn = toks[first] as Extract<Tok, { k: 'moveno' }>
      const mv = toks[first + 1]
      if (mv?.k !== 'move') continue
      for (const p of options) {
        if (taken.has(p.id) || t.at < p.at) continue
        const startFen = fenOf(p.placement, mn.side, mn.full)
        if (legal(startFen, mv.san)) {
          hit = { k, first, puzzle: p, startFen }
          break
        }
      }
      if (hit) break
    }
    if (!hit) continue
    taken.add(hit.puzzle.id)
    usedFirst.add(hit.first)
    found.push(hit)
  }
  return found
}
