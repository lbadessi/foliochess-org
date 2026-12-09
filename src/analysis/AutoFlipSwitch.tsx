// The "Automatically flip board to side to move" switch, the same on every board (src/chess/autoFlip.ts).
import { setAutoFlip, useAutoFlip } from '../chess/autoFlip'
import './analysis.css'

export const AUTO_FLIP_LABEL = 'Automatically flip board to side to move'
/** Title for a hand "Flip" button while automatic orientation is on. */
export const FLIP_THIS_BOARD = 'Turn this board round. The next diagram or puzzle opens from its side to move.'

export function AutoFlipSwitch() {
  const on = useAutoFlip()
  return (
    <button
      role="switch"
      aria-checked={on}
      className={`switch auto-flip${on ? ' on' : ''}`}
      onClick={() => setAutoFlip(!on)}
      title={on ? 'Off: the board stays as it is, whoever is to move' : 'On: each diagram or puzzle opens with its side to move at the bottom'}
    >
      <span className="switch-track"><span className="switch-knob" /></span>
      <span>{AUTO_FLIP_LABEL}</span>
    </button>
  )
}
