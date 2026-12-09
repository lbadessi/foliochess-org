// "Automatically flip board to side to move": the reader's one choice for the whole app, kept like the engine switch
// (src/analysis/engineState.ts). Off until the reader turns it on; then every board shows the position from the side
// whose move it is, for every move, diagram, game, puzzle and book, and after a reload, until they turn it off.
// It only turns the board: the position, its side to move, the moves and the FEN never change with it.
import { useSyncExternalStore } from 'react'
import type { Orientation, Side } from './types'

const KEY = 'board.autoFlip'

const read = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

let on = read()
const listeners = new Set<() => void>()

function apply(next: boolean) {
  if (next === on) return
  on = next
  listeners.forEach((l) => l())
}

/** Turns automatic orientation on or off; only its switch calls this. */
export function setAutoFlip(next: boolean) {
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off')
  } catch {
    // Storage blocked: the choice still holds for this visit.
  }
  apply(next)
}

export function isAutoFlip(): boolean {
  return on
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// The same choice in every tab.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) apply(e.newValue === 'on')
  })
}

/** The reader's choice, for components; they re-render when it changes. */
export function useAutoFlip(): boolean {
  return useSyncExternalStore(subscribe, isAutoFlip)
}

/** How a board is shown: from the side to move (the position's own active colour) when automatic orientation is on,
 *  else as the board would be shown without it (`otherwise`). */
export function orientationFor(auto: boolean, turn: Side, otherwise: Orientation): Orientation {
  if (!auto) return otherwise
  return turn === 'b' ? 'black' : 'white'
}
