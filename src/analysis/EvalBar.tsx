import { formatScore, type EngineLine } from './engine'
import type { Orientation } from '../chess/types'

/** Vertical evaluation bar: White's share grows from the bottom when White is at the bottom. */
export function EvalBar({ line, orientation }: { line?: EngineLine; orientation: Orientation }) {
  let white = 50
  if (line) {
    if (line.mate !== null) white = line.mate > 0 ? 100 : 0
    else if (line.cp !== null) white = 50 + 50 * (2 / (1 + Math.exp(-0.004 * line.cp)) - 1)
  }
  const flip = orientation === 'black'
  return (
    <div className="evalbar" aria-label={line ? `Evaluation ${formatScore(line)}` : 'Evaluation'}>
      <div
        className="evalbar-white"
        style={{ height: `${white}%`, [flip ? 'top' : 'bottom']: 0 }}
      />
      <span className="evalbar-label" style={{ [flip ? 'top' : 'bottom']: 2, color: white >= 50 ? 'var(--color-evalbar-on-white)' : 'var(--color-evalbar-on-black)' }}>
        {line ? formatScore(line).replace('+', '') : ''}
      </span>
    </div>
  )
}
