// The "Automatically flip board to side to move" switch, the same on every board (src/chess/autoFlip.ts).
import { setAutoFlip, useAutoFlip } from '../chess/autoFlip'
import './analysis.css'

export const AUTO_FLIP_LABEL = 'Automatically flip board to side to move'
/** Title for a hand "Flip" button while the side to move turns the board. */
export const FLIP_LOCKED = 'The board follows the side to move. Turn off automatic flip to turn it by hand.'

export function AutoFlipSwitch() {
  const on = useAutoFlip()
  return (
    <button
      role="switch"
      aria-checked={on}
      className={`switch auto-flip${on ? ' on' : ''}`}
      onClick={() => setAutoFlip(!on)}
      title={on ? 'Off: the board stays as it is, whoever is to move' : 'On: the side to move is always at the bottom'}
    >
      <span className="switch-track"><span className="switch-knob" /></span>
      <span>{AUTO_FLIP_LABEL}</span>
    </button>
  )
}
