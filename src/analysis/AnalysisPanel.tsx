// Analysis board: react-chessboard + chess.js + Stockfish.
// Built to be shared with the gambit site later: it only needs a FEN in
// and reports edits out, with no knowledge of books or PDFs.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Chessboard, type PieceDropHandlerArgs } from 'react-chessboard'
import { Engine, formatScore, type EngineLine } from './engine'
import {
  checkPosition,
  flipPlacement,
  getSquare,
  setSquare,
  toFen,
} from '../chess/position'
import type { Orientation, Side } from '../chess/types'
import { EvalBar } from './EvalBar'
import './analysis.css'

export interface AnalysisPanelProps {
  placement: string
  sideToMove: Side
  orientation: Orientation
  /** Per-square confidence, A1..H8, to mark doubtful squares in edit mode. */
  confidences?: number[]
  /** Shown above the board (e.g. "Page 12 · side to move from caption"). */
  subtitle?: string
  /** Opens straight into the editor (e.g. when the read looks wrong). */
  startInEdit?: boolean
  onSave?: (next: { placement: string; sideToMove: Side; orientation: Orientation }) => void
  onDelete?: () => void
  onClose: () => void
}

const PALETTE = ['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p'] as const
const GLYPH: Record<string, string> = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
}

/** react-chessboard piece codes ("wP", "bk") to FEN letters. */
function fromPieceType(t: string): string {
  return t[0] === 'w' ? t[1].toUpperCase() : t[1].toLowerCase()
}

function squareName(index: number): string {
  // A1..H8 order: index = rank * 8 + file
  return String.fromCharCode(97 + (index % 8)) + (Math.floor(index / 8) + 1)
}

export function AnalysisPanel(props: AnalysisPanelProps) {
  const [placement, setPlacement] = useState(props.placement)
  const [side, setSide] = useState<Side>(props.sideToMove)
  const [orientation, setOrientation] = useState<Orientation>(props.orientation)
  const [mode, setMode] = useState<'analyze' | 'edit'>(
    props.startInEdit || !checkPosition(props.placement, props.sideToMove).ok ? 'edit' : 'analyze',
  )
  const [brush, setBrush] = useState<string | null>('P')
  const [moves, setMoves] = useState<string[]>([]) // SAN history from the diagram position
  const [lines, setLines] = useState<EngineLine[]>([])
  const [depth, setDepth] = useState(0)
  const engineRef = useRef<Engine | null>(null)

  const dirty =
    placement !== props.placement || side !== props.sideToMove || orientation !== props.orientation
  const check = useMemo(() => checkPosition(placement, side), [placement, side])
  const startFen = toFen(placement, side)

  // Current game position after the moves played on the analysis board.
  const game = useMemo(() => {
    if (!check.ok) return null
    try {
      const g = new Chess(startFen)
      for (const m of moves) g.move(m)
      return g
    } catch {
      return null
    }
  }, [startFen, moves, check.ok])
  const fen = game?.fen() ?? startFen

  useEffect(() => {
    engineRef.current = new Engine(3)
    return () => engineRef.current?.terminate()
  }, [])

  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    setLines([])
    setDepth(0)
    if (mode !== 'analyze' || !game || game.isGameOver()) {
      engine.stop()
      return
    }
    engine.analyze(fen, (l, d) => {
      setLines(l)
      setDepth(d)
    })
  }, [fen, mode, game])

  function onDrop({ sourceSquare, targetSquare, piece }: PieceDropHandlerArgs): boolean {
    if (mode === 'edit') {
      const p = getSquare(placement, sourceSquare)
      let next = setSquare(placement, sourceSquare, null)
      if (targetSquare) next = setSquare(next, targetSquare, p ?? fromPieceType(piece.pieceType))
      setPlacement(next)
      setMoves([])
      return true
    }
    if (!game || !targetSquare) return false
    const g = new Chess(game.fen())
    try {
      const isPawn = piece.pieceType[1] === 'P'
      const promo = isPawn && (targetSquare[1] === '8' || targetSquare[1] === '1')
      const mv = g.move({ from: sourceSquare as Square, to: targetSquare as Square, promotion: promo ? 'q' : undefined })
      setMoves([...moves, mv.san])
      return true
    } catch {
      return false
    }
  }

  function onSquareClick({ square }: { square: string }) {
    if (mode !== 'edit') return
    const current = getSquare(placement, square)
    setPlacement(setSquare(placement, square, current === brush ? null : brush))
  }

  const squareStyles: Record<string, React.CSSProperties> = {}
  if (mode === 'edit' && props.confidences && placement === props.placement) {
    props.confidences.forEach((c, i) => {
      if (c < 0.7) squareStyles[squareName(i)] = { boxShadow: 'inset 0 0 0 3px #e8a317' }
    })
  }

  const best = lines[0]
  const pvSan = (pv: string[]) => {
    const g = new Chess(fen)
    const out: string[] = []
    for (const uci of pv.slice(0, 10)) {
      try {
        out.push(g.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] as 'q' | undefined }).san)
      } catch {
        break
      }
    }
    return out.join(' ')
  }

  return (
    <div className="analysis">
      <header className="analysis-head">
        <div>
          <strong>{mode === 'edit' ? 'Edit position' : 'Analysis'}</strong>
          {props.subtitle && <span className="muted"> · {props.subtitle}</span>}
        </div>
        <button className="icon" aria-label="Close" onClick={props.onClose}>✕</button>
      </header>

      <div className="analysis-board-row">
        {mode === 'analyze' && <EvalBar line={best} orientation={orientation} />}
        <div className="analysis-board">
          <Chessboard
            options={{
              id: 'analysis',
              position: mode === 'edit' ? toFen(placement, side) : fen,
              boardOrientation: orientation,
              onPieceDrop: onDrop,
              onSquareClick,
              allowDragOffBoard: mode === 'edit',
              squareStyles,
              animationDurationInMs: 150,
            }}
          />
        </div>
      </div>

      <div className="toolbar">
        <button onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} title="Show the board from the other side">
          ⇅ Flip board
        </button>
        <div className="segmented" role="group" aria-label="Side to move">
          <button className={side === 'w' ? 'on' : ''} onClick={() => { setSide('w'); setMoves([]) }}>White to move</button>
          <button className={side === 'b' ? 'on' : ''} onClick={() => { setSide('b'); setMoves([]) }}>Black to move</button>
        </div>
        <button onClick={() => setMode(mode === 'edit' ? 'analyze' : 'edit')} disabled={mode === 'edit' && !check.ok}>
          {mode === 'edit' ? '✓ Done editing' : '✎ Edit position'}
        </button>
      </div>

      {!check.ok && (
        <div className="warn">
          {check.problems.map((p) => <div key={p}>{p}</div>)}
          <div className="muted">Fix the position in the editor to analyze it.</div>
        </div>
      )}

      {mode === 'edit' ? (
        <div className="editor">
          <div className="palette">
            {PALETTE.map((p) => (
              <button key={p} className={brush === p ? 'on' : ''} onClick={() => setBrush(p)} aria-label={`Place ${p}`}>
                <span className="glyph">{GLYPH[p]}</span>
              </button>
            ))}
            <button className={brush === null ? 'on' : ''} onClick={() => setBrush(null)} aria-label="Erase">⌫</button>
          </div>
          <p className="muted small">
            Tap a square to place the selected piece (tap again to remove). Drag pieces to move them, or off the board to delete.
            {props.confidences && ' Squares outlined in orange were hard to read.'}
          </p>
          <div className="toolbar">
            <button onClick={() => { setPlacement(flipPlacement(placement)); setOrientation(orientation === 'white' ? 'black' : 'white') }} title="The diagram was read upside down">
              ↻ Rotate position 180°
            </button>
            <button onClick={() => setPlacement('8/8/8/8/8/8/8/8')}>Clear</button>
            <button onClick={() => { setPlacement(props.placement); setSide(props.sideToMove); setOrientation(props.orientation) }} disabled={!dirty}>
              Undo changes
            </button>
          </div>
        </div>
      ) : (
        <div className="lines">
          <div className="muted small">Stockfish 19 lite · depth {depth}</div>
          {lines.map((l) => (
            <div key={l.multipv} className="line">
              <span className="score">{formatScore(l)}</span>
              <span className="pv">{pvSan(l.pv)}</span>
            </div>
          ))}
          {game?.isGameOver() && <div className="muted">{game.isCheckmate() ? 'Checkmate.' : 'Game over (draw).'}</div>}
          {moves.length > 0 && (
            <div className="moves">
              <span>{moves.join(' ')}</span>
              <button onClick={() => setMoves(moves.slice(0, -1))}>◀ Back</button>
              <button onClick={() => setMoves([])}>⟲ Diagram position</button>
            </div>
          )}
          <div className="fen" title="FEN">
            <input readOnly value={fen} onFocus={(e) => e.currentTarget.select()} aria-label="FEN" />
            <a href={`https://lichess.org/analysis/standard/${fen.replaceAll(' ', '_')}`} target="_blank" rel="noreferrer">
              Lichess ↗
            </a>
          </div>
        </div>
      )}

      <footer className="analysis-foot">
        {props.onDelete && <button className="danger" onClick={props.onDelete}>Remove diagram</button>}
        {props.onSave && (
          <button className="primary" disabled={!dirty || !check.ok} onClick={() => props.onSave?.({ placement, sideToMove: side, orientation })}>
            Save correction
          </button>
        )}
      </footer>
    </div>
  )
}

