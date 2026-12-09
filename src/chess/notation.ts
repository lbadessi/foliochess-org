// A book's move notation, cleaned up to plain letters before moves are read from it: what the move linker
// (src/epub/moves.ts) and the puzzle solutions reader (src/puzzles/solutions.ts) both see.
//
// Every rewrite keeps the text's length, so offsets into the cleaned text are offsets into the printed one.

/** Piece figurines, as letters. */
export const FIGURINE: Record<string, string> = {
  '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': 'P', '♟': 'P',
}
/** Chess fonts that print pieces as symbols ("¤xe5†" in Quality Chess books, The Woodpecker Method). */
const CHESS_FONT: Record<string, string> = { '¢': 'K', '£': 'Q', '¤': 'N', '¥': 'B', '¦': 'R' }

/** Figurines read as piece letters, one character for one. */
export function readFigurines(s: string): string {
  let out = ''
  for (const ch of s) out += FIGURINE[ch] ?? ch
  return out
}

/** The usual misprints and font quirks of book notation, rewritten to plain notation (same length). */
export function cleanNotation(text: string): string {
  // Chess fonts that print pieces as symbols ("¤xe5†" in Quality Chess books), when a square follows.
  text = text.replace(/[¢£¤¥¦](?=[a-h]?[1-8]?x?[a-h][1-8])|(?<=[a-h][18]=)[£¤¥¦]/g, (c) => CHESS_FONT[c]).replace(/[†‡]/g, (c) => (c === '†' ? '+' : '#'))

  // A common typo in converted books: the letter l for the digit 1 ("♕fl+", "♖xfl").
  text = text.replace(/([KQRBNx][a-h])l(?![a-z])/g, (_, a: string) => `${a}1`)
  // ...and the letter O for a Q ("9. Oc2"): an O right before a square is never castling or a word.
  // (Same length, so offsets into the text nodes still hold; the move still has to be legal to be linked.)
  text = text.replace(/(?<![A-Za-zÀ-ɏ])O(?=x?[a-h][1-8](?![a-z0-9]))/g, 'Q')
  // ...and a capital I for the digit 1 in a move number at the start of a line ("I. d4 d5 2. c4").
  text = text.replace(/(?<=\n\s*)I(?=\.\s?(?:[KQRBN]?[a-h]x?[a-h]?[1-8]|O-O))/g, '1')
  // ...and the letter l for the 1 of a move number before dots ("only l...c6").
  text = text.replace(/(?<![A-Za-zÀ-ɏ\d])l(?=(?:\.{2,3}|…)\s?(?:[KQRBN]?[a-h]x?[a-h]?[1-8]|O-O))/g, '1')
  // ...and a piece letter set in lowercase where the figurine was left out ("16 ♕a4+ kd8"). Not b: "bxc3" is a pawn.
  text = text.replace(/(?<![A-Za-zÀ-ɏ\d])[kqrn](?=[a-h]?[1-8]?x?[a-h][1-8](?![a-z0-9]))/g, (c) => c.toUpperCase())
  // ...and the letter t for an f after a capture or a piece ("gxt5").
  text = text.replace(/(?<=(?:[QRBN]|(?<![A-Za-z])[a-h]x|[QRBN]x))t(?=[1-8](?![a-z0-9]))/g, 'f')
  // ...and a capture written with a capital X or a multiplication sign ("KXf7", "hXg6", "NfXg7", "Q×h7").
  text = text.replace(/(?<=(?<![A-Za-zÀ-ɏ])(?:[KQRBN][a-h]?[1-8]?|[a-h]))[X×](?=[a-h][1-8](?![a-z0-9]))/g, 'x')
  // ...and both sides castling short as one word ("7 0-0-0-0 8 ♕c2"): read as "0-0 0-0".
  text = text.replace(/(?<![\w-])([0O])-\1-\1-\1(?![\w-])/g, (_, o: string) => `${o}-${o} ${o}-${o}`)
  return text
}
