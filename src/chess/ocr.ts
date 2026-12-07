// Reading chess notation from a scanned book's OCR text layer.
//
// A scan's text layer is what an OCR engine made of the printed page, and OCR engines don't know chess figurines:
// Acrobat reads the knight of a figurine font as "tlJ", "tt:J", "t2J" or "lLJ", the queen as "'if", "'iV" or "W", the
// rook as "l:t" or "l::[", the bishop as ".i." or "i.", and often a glyph it can't name at all ("�", a bishop most
// often, but also a rook or a king). It also confuses digits with letters inside squares and move numbers ("dS" for d5, "fbS" for fb8,
// "1 1 ." for 11., "2s." for 25.). No fixed table can undo that: one misreading stands for several pieces, and an "S"
// is a 5 as often as an 8.
//
// So this module doesn't decide what a word says. It turns each word that looks like OCR'd notation into the
// readings it could be ("'ifxd5" → Qxd5; "l::f.fbS" → Rfb5 or Rfb8; "�g7" → Bg7, Rg7 or Kg7), each with a cost (how
// much it assumes), and the move linker keeps the one reading the position allows (see playReadings); when the
// position allows several or none, the moves printed after it decide (see candidateMoves). A word no legal move fits
// stays unplayed and is reported, never replaced by a guess.
//
// The text is rewritten in place to the cheapest reading, keeping its length (the linker maps offsets back to the
// page's text): the reading is right-aligned in the word's place and padded with spaces before it, and `starts` maps
// the token's start back to the start of the whole printed word, so the link covers it.
import { Chess } from 'chess.js'
import { parseMove, playMove, type Resolved } from './san.ts'

export interface Reading {
  /** The notation as plain SAN ("Qxd5", "Rfb8", "d5"). */
  san: string
  /** How much the reading assumes: 0 for the OCR's own reading, more for each character read as something else. */
  cost: number
}

export interface OcrRepair {
  text: string
  /** The readings of each repaired move, by the offset where its notation ends in `text`. */
  readings: Map<number, Reading[]>
  /** For a repaired move, by the offset where its notation starts in `text`: where the printed word starts. */
  starts: Map<number, number>
}

/**
 * What a figurine came out as, and the pieces it can be, most likely first. The rules are the shapes Acrobat's OCR
 * gives the figurines of the usual chess fonts, measured on Larsen's Best Games (each word checked against the one
 * legal move it could be, over some 4,700 moves):
 * - the king's cross is "@", "<it>", "'lt>" or "w";
 * - the queen's crown has a V, Y or ¥ in it ("'iV", "'iY"), or is a quote or ° before an i ("'if", "'ii'", "°i");
 * - the rook is an l with a colon ("l:t", "l::[", "J::f.", "l:I"), "ll", "n" or "ld.";
 * - the knight's head has a J ("tlJ", "tt:J", "t2J", "CfJ") or is "tLl", "lLi";
 * - the bishop's mitre is an i or a t with dots ("i.", ".i", ".t", "i,", "iL").
 * The order of the rules matters: "'i:V" is a queen though it has a colon, "J::f." a rook though it has a J.
 */
const GLYPHS: [RegExp, string[]][] = [
  [/^(?:@|w|<(?!1J).*|.*>.*|'lti?|'it|\t.*|[cr][;:]?[Ji][;:]+)$/, ['K']],
  [/^t[tlL]?[:;]+[iIl]$/, ['N']],
  [/^J[UH]$|^Jd:$/, ['R']],
  [/^[^J:;]*[VY¥]|^['°"`][iIl1tS][^J]*$|^(?:fi|fl|li'?|i'|ii'|i:|f|if|ff|'i:[VY])$/, ['Q']],
  [/^J[:;]l$/, ['R', 'N']],
  [/^[^J]*[:;](?!J)[^J]*$|^J[:;]+.*$|^(?:ll|Il|I!|n|ld\.?|r!|111|E)$/, ['R']],
  [/J|^(?:[tl][Ll][il]?|lD|t[bl]|lb|M|a\.)$/, ['N']],
  [/^[.,]{0,2}[it][.,!]*$|^i+[.,]$|^[.,]?[ijJ][lL!][.,]?$|^il\.?$|^[£§]l?[L.]\.?$|^L$|^:&$|^&$/, ['B']],
]

/** Misreadings that stand for two figurines each: W the king or the queen; t a knight or a bishop; i and ii a bishop
 *  or a queen; l a knight or a rook; k the king or a bishop; Jl a rook or a bishop. */
const TWO: Record<string, string[]> = { W: ['K', 'Q'], t: ['N', 'B'], i: ['B', 'Q'], l: ['N', 'R'], ii: ['B', 'Q'], k: ['K', 'B'], Jl: ['R', 'B'] }

/** The pieces a figurine's misreading can be, most likely first; null when it isn't one. */
export function piecesFor(glyph: string): string[] | null {
  if (/^[KQRBN]$/.test(glyph)) return [glyph]
  // A glyph the OCR couldn't name: a bishop most often, then a rook, a king or a queen.
  if (/^[.,]*�+[.,]?$/.test(glyph)) return ['B', 'R', 'K', 'Q', 'N']
  if (TWO[glyph]) return TWO[glyph]
  for (const [re, p] of GLYPHS) if (re.test(glyph)) return p
  const g = glyph.replace(/^[.,]+/, '')
  if (g !== glyph && g) return piecesFor(g)
  return null
}

/** What reading a figurine as its k-th piece costs: the second is a likely misreading, the rest unlikely. */
const pieceCost = (k: number) => Math.min(k, 2)

/** What an OCR'd rank character can be, with what each reading costs. An S is a 5 as often as an 8: both cost the
 *  same, so the position decides, and a word that is legal both ways is reported as ambiguous. */
function ranksFor(c: string, loose: boolean): [string, number][] | null {
  if (/[1-8]/.test(c)) return [[c, 0]]
  if (c === 'S' || (loose && c === 's')) return [['5', 0], ['8', 0]]
  if (c === 'B') return [['8', 0]]
  if (c === 'l' || c === 'I') return [['1', 0]]
  return null
}

const TAIL = /([a-h])?([1-8])?([x:])?([a-h])([1-8SsBlIa])$/
const PAWN = /^([a-h])(?:([x:])([a-h]))?([1-8SsBlI])(?:=?([QRBN]))?$/

/** Where a word stands: in prose, right after a move number, or in text set as a game's notation. */
export type Where = 'prose' | 'numbered' | 'notation'

/**
 * The readings of one OCR'd word of notation (its annotation already removed), or null when it isn't notation that
 * needs reading. Readings that are also English ("as" for a5) or that assume a figurine nobody printed are only
 * allowed after a move number or in notation (see Where).
 */
export function readWord(core: string, where: Where): Reading[] | null {
  if (!core || core.length > 12) return null
  const loose = where !== 'prose'
  const out = new Map<string, number>()
  const add = (san: string, cost: number) => out.set(san, Math.min(out.get(san) ?? Infinity, cost))
  const pawn = core.match(PAWN)
  const lost = core.match(/^(x?)([a-h])([1-8SsBlI])$/)
  if (pawn) {
    const ranks = ranksFor(pawn[4], loose)
    if (!ranks) return null
    ranks.forEach(([r, k]) => add(`${pawn[1]}${pawn[2] ? `x${pawn[3]}` : ''}${r}${pawn[5] ? `=${pawn[5]}` : ''}`, k))
  }
  if (lost && where === 'notation') {
    // A figurine the OCR lost altogether ("5. xf3", "13.0-0 e7" for ♕e7): any piece to the square, at a higher cost
    // than the pawn move it reads as. Only in the game's own notation.
    const ranks = ranksFor(lost[3], true)!
    for (const p of 'NBRQK') for (const [r, j] of ranks) add(`${p}${lost[1]}${lost[2]}${r}`, 2 + j)
  } else if (pawn) {
    // A pawn move as printed needs no reading.
    if (/[1-8]/.test(pawn[4])) return null
  } else {
    // Every way of splitting the word into a figurine, an origin file and/or rank, a capture and a target square: the
    // letters before the square may belong to the figurine's misreading ("'if" holds an f) or name the origin file.
    const m = core.match(TAIL)
    if (!m) return null
    const [, file, rank, cap, toFile, toRank] = m
    const head = core.slice(0, core.length - m[0].length)
    const options: { glyph: string; from: string; plain?: boolean }[] = [{ glyph: head, from: (file ?? '') + (rank ?? '') }]
    if (rank) options.push({ glyph: head + (file ?? '') + rank, from: '' })
    if (file) options.push({ glyph: head + file, from: rank ?? '' })
    // A colon is the rook's as often as a capture's (".a:hs" is ♖h5).
    if (cap === ':') options.push({ glyph: head + (file ?? '') + (rank ?? '') + ':', from: '', plain: true })
    for (const { glyph, from, plain } of options) {
      if (!glyph || /^[.,]+$/.test(glyph)) continue
      let pieces = piecesFor(glyph)
      let extra = 0
      if (!pieces) {
        // An unknown misreading: any piece, at a higher cost, and only in notation (a word of prose isn't a figurine).
        if (!loose || glyph.length > 4 || /[a-z]{2}|[A-Z][a-z]/.test(glyph) || /\d/.test(glyph)) continue
        pieces = ['N', 'B', 'R', 'Q', 'K']
        extra = 2
      }
      // A piece letter printed as such needs reading only for its square.
      if (/^[KQRBN]$/.test(glyph) && /[1-8]/.test(toRank)) continue
      // A misread figurine with a sign in it ("'if as") is notation, even in prose: its square may be read loosely. After
      // a figurine in notation, an "a" is an 8 too ("�ba" for ♖b8).
      const ranks = ranksFor(toRank, loose || (extra === 0 && /[^A-Za-z]/.test(glyph))) ?? (toRank === 'a' && loose ? [['8', 1]] : null)
      if (!ranks) continue
      pieces.forEach((p, k) => ranks.forEach(([r, j]) => add(`${p}${from}${cap && !plain ? 'x' : ''}${toFile}${r}`, pieceCost(k) + j + extra)))
    }
  }
  if (!out.size) return null
  // (On a tie, the plainest first: "Qxd5" before "Qfxd5", the same move when there is one queen.)
  return [...out].map(([san, cost]) => ({ san, cost })).sort((a, b) => a.cost - b.cost || a.san.length - b.san.length)
}

/** A move number as the OCR read it: digits (l or I for a 1, o or O for a 0, S or s for a 5 or an 8) with stray
 *  spaces, then its dots. Black's move is "12...", "12 . . ." or "12.. "; "12..♗e3" with no space is White's, its second
 *  dot the figurine's misreading (".t"). */
const NUMBER = /(?<![\w.'’])([1-9lIsS](?: ?[0-9lIOoSs]){0,2})( ?)(\. \. \.|\.\.\.|\.\.(?=\s)|\.|…)(?=\s*\S)/g

/** Notation as printed, which the linker reads as it is. */
const PLAIN = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?|[O0]-[O0](?:-[O0])?)$/

/** A word's notation without the move number glued to it, brackets before it, and annotation or punctuation after. */
function notationOf(word: string): { lead: number; core: string; numbered: boolean } {
  let lead = 0
  const num = word.match(/^\d{1,3}(?:\.{1,3}|…)/)
  if (num) lead = num[0].length
  lead += word.slice(lead).match(/^[([{]+/)?.[0].length ?? 0
  const rest = word.slice(lead)
  const trail = rest.match(/(?:[!?+#‡†]|[,;)\]}]|\.(?=$|[,;)]))+$/)?.[0].length ?? 0
  return { lead, core: rest.slice(0, rest.length - trail), numbered: !!num }
}

/**
 * Repairs the OCR'd notation in `text` (same length). `notation(i)` says whether the text at offset i is set as
 * notation (a game's moves), where readings that are also English words are allowed.
 */
export function repairOcrNotation(text: string, notation: (i: number) => boolean): OcrRepair {
  // 1. A square split by a space ("tbxe 7"; in the game's notation also "g 6", "lLJe 7", "tt:Jd 1"): joined, before
  // the numbers, so "e 7 S.c4" keeps its 7.
  text = text.replace(/(\S*)([a-h]) ([1-8SsBlI])(?=[\s!?+#,;)]|$)/g, (all, before: string, f: string, r: string, at: number) => {
    // After a capture always; in notation, a lone file ("g 6") or one after a figurine ("lLJe 7"), not after a word.
    // (Not a digit that starts the next move number: "�ba 1 2.h3" is ♖b8 then 12.h3 after move 11, where
    // "g 6 3.l2Jc3" is g6 then 3.♘c3 after move 2.)
    const next = text.slice(at + all.length).match(/^ ?(\d) ?\./)
    const number = !!next && Number(r + next[1]) === lastNumber(text.slice(Math.max(0, at - 80), at)) + 1
    const join = /x$/.test(before) || (notation(at) && !number && /^[1-8]$/.test(r) && (!before || /[^A-Za-z]/.test(before) || !!piecesFor(before)))
    return join ? `${before}${f}${r} ` : all
  })
  const chars = text.split('')
  const set = (at: number, s: string) => {
    for (let k = 0; k < s.length; k++) chars[at + k] = s[k]
  }

  // 2. Move numbers: "1 1 ." is 11., "2s." 25., "3 l ." 31., "1 o." 10., "4 I . . ." 41...; the spaces go after the
  // dots. An S in a number is a 5 or an 8: the one that follows the last number read.
  let last = 0
  // (A number that isn't one may end in one: "Montreal 1 9 79 1 .e4" is tried again from each next character.)
  NUMBER.lastIndex = 0
  for (let m = NUMBER.exec(text); m; m = NUMBER.exec(text)) {
    const raw = m[1].replace(/ /g, '')
    const end = m.index + m[0].length
    const retry = () => (NUMBER.lastIndex = m!.index + 1)
    if (!/\d/.test(raw)) {
      // A number with no digit at all ("S.c4" for 5.c4, "S . . . c6" for 5...c6) only right before a move.
      const next = notationOf(text.slice(end).match(/^\S*/)![0])
      if (!/^[sS]$/.test(raw) || !next.core || !(PLAIN.test(next.core) || readWord(next.core, 'numbered'))) {
        retry()
        continue
      }
    }
    const opts = expandDigits(raw)
    const n = opts.find((x) => x === last + 1 || x === last) ?? opts[0]
    // A year or a page number is not a move number.
    if (!opts.length || n > 300) {
      retry()
      continue
    }
    const dots = m[3] === '…' ? '…' : '.'.repeat(m[3].replace(/ /g, '').length)
    set(m.index, `${n}${dots}`.padEnd(m[0].length, ' '))
    last = n
  }

  const joined = chars.join('')

  // 3. Each word that reads as notation. A figurine set apart from its square ("'if as", "l::[ b1") is read with it.
  const readings = new Map<number, Reading[]>()
  const starts = new Map<number, number>()
  const words = [...joined.matchAll(/\S+/g)].map((w) => ({ at: w.index!, ...notationOf(w[0]) }))
  for (let k = 0; k < words.length; k++) {
    const w = words[k]
    if (!w.core || /^\.+$/.test(w.core)) continue
    let o = w.at + w.lead
    let core = w.core
    let span = core.length
    const where: Where = notation(o) ? 'notation' : w.numbered ? 'numbered' : 'prose'
    const loose = where !== 'prose'
    // Castling with small o's.
    if (/^[oO0]-[oO0](?:-[oO0])?$/.test(core)) {
      if (/o/.test(core)) set(o, core.replace(/[oO]/g, '0'))
      continue
    }
    // Notation as printed is read as it is; in the game's own notation, a pawn move that may have lost its figurine
    // ("e7" for ♕e7) gets its readings too.
    if (PLAIN.test(core) && !(where === 'notation' && /^x?[a-h][1-8]$/.test(core))) continue
    const next = words[k + 1]
    // (A word with a square of its own is a whole move: "tlJf3 d6" is two.)
    if (!/[a-h][1-8SsBlI]$/.test(core) && piecesFor(core) && next && next.lead === 0 && next.at === o + core.length + 1 && /^x?[a-h][1-8SsBlI]$/.test(next.core) && (loose || /[^A-Za-z]/.test(core))) {
      // (Not a word of prose like "if": its misreading must have a sign in it, or be set as notation.)
      core = core + next.core
      span = next.at + next.core.length - o
      k++
    }
    const rs = readWord(core, where)
    if (!rs) continue
    const san = rs[0].san
    const end = o + span
    // A reading longer than the word ("xf3" read as Nxf3) takes the space before it.
    if (san.length > span) {
      if (san.length > span + 1 || chars[o - 1] !== ' ') continue
      o--
      span++
    }
    set(o, ' '.repeat(span - san.length) + san)
    readings.set(end, rs)
    starts.set(end - san.length, o)
  }
  return { text: chars.join(''), readings, starts }
}

/** The last move number in a piece of text, its digits joined ("1 1 ..." is 11); 0 if there is none. */
function lastNumber(s: string): number {
  const all = [...s.matchAll(/(?<![\w.])(\d(?: ?\d){0,2}) ?\./g)]
  return all.length ? Number(all[all.length - 1][1].replace(/ /g, '')) : 0
}

/** The numbers an OCR'd move number can be (an S or s is a 5 or an 8; l, I a 1; O a 0). */
function expandDigits(s: string): number[] {
  let outs = ['']
  for (const c of s) {
    const ds = /\d/.test(c) ? [c] : c === 'l' || c === 'I' ? ['1'] : c === 'O' || c === 'o' ? ['0'] : c === 'S' || c === 's' ? ['5', '8'] : []
    if (!ds.length) return []
    outs = outs.flatMap((o) => ds.map((d) => o + d))
  }
  return outs.map(Number).filter((n) => n >= 1)
}

/**
 * Plays the one move a word's readings mean in `chess`'s position. The cheapest readings the position allows win;
 * among them, all must be the same move (two different legal moves are ambiguous, and nothing is played). Without a
 * legal reading, `fuzzy` lets the cheapest one go on as a near miss (see playMove).
 */
export function playReadings(chess: Chess, readings: Reading[], { fuzzy = false, explain = true } = {}): Resolved {
  const costs = [...new Set(readings.map((r) => r.cost))].sort((a, b) => a - b)
  for (const c of costs) {
    const found = new Map<string, string>()
    for (const r of readings) {
      const res = r.cost === c ? probe(chess, r.san) : null
      if (res?.ok) found.set(res.uci, r.san)
    }
    if (found.size === 1) {
      const res = playMove(chess, [...found.values()][0])
      return res.ok ? { ...res, corrected: c > 0 } : res
    }
    if (found.size > 1) return { ok: false, reason: 'ambiguous', detail: `the scan's "${readings[0].san}" can be ${[...found.values()].join(' or ')}` }
  }
  return playMove(chess, readings[0].san, { fuzzy, explain })
}

/** The move `san` means in `chess`'s position, without playing it (and without working out why it fails). */
function probe(chess: Chess, san: string): Resolved {
  const res = playMove(chess, san, { explain: false })
  if (res.ok) chess.undo()
  return res
}

/**
 * Every legal move a word can mean, whatever its readings cost; with `wide`, also any piece's move to the squares
 * they name (a figurine misread as another piece altogether). For a move the position alone can't settle, the moves
 * printed after it decide (see the linker).
 */
export function candidateMoves(chess: Chess, readings: Reading[], wide: boolean): string[] {
  const out = new Set<string>()
  for (const r of readings) {
    const res = probe(chess, r.san)
    if (res.ok) out.add(res.san)
  }
  if (wide) {
    const to = new Set(readings.map((r) => parseMove(r.san)?.to))
    const capture = readings.every((r) => r.san.includes('x'))
    for (const m of chess.moves({ verbose: true })) if (to.has(m.to) && (!capture || m.captured)) out.add(m.san)
  }
  return [...out]
}
