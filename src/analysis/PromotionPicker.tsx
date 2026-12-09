// The promotion chooser: the four pieces in a column over the promotion square, as on online boards. The board
// keeps its position until a piece is picked; a click elsewhere (or Escape) takes the move back.
import { useEffect } from 'react'
import { defaultPieces } from 'react-chessboard'
import { PIECE_NAME, PROMOTION_PIECES, pickerCells, type PromotionPiece } from '../chess/promotion'
import type { Orientation, Side } from '../chess/types'
import './promotion.css'

export function PromotionPicker(props: {
  to: string
  color: Side
  orientation: Orientation
  onPick: (piece: PromotionPiece) => void
  onCancel: () => void
}) {
  const { to, color, orientation, onPick, onCancel } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onCancel()
    }
    // Capture, so the board's own Escape (drop the selected piece) does not see it first.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  const cells = pickerCells(to, orientation)
  return (
    <div className="promotion-picker" role="dialog" aria-label="Choose a piece to promote to" onClick={onCancel}>
      {PROMOTION_PIECES.map((p, i) => {
        const render = defaultPieces[`${color}${p.toUpperCase()}`]
        return (
          <button
            key={p}
            type="button"
            className="promotion-choice"
            data-piece={p}
            aria-label={`Promote to ${PIECE_NAME[p]}`}
            title={PIECE_NAME[p][0].toUpperCase() + PIECE_NAME[p].slice(1)}
            style={{ left: `${cells[i].col * 12.5}%`, top: `${cells[i].row * 12.5}%` }}
            onClick={(e) => {
              e.stopPropagation()
              onPick(p)
            }}
          >
            {render?.()}
          </button>
        )
      })}
    </div>
  )
}
