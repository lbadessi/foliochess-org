// "Automatically flip board to side to move": the reader's one choice for the whole app, kept like the engine switch
// (src/analysis/engineState.ts). Off until the reader turns it on; then every diagram, move, game and puzzle opens
// from the side whose move it is there, and stays that way while it is played through, in every book and after a
// reload, until they turn it off.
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

/** How a board is shown. With automatic orientation on: from `entry`, the side to move when the diagram, move or puzzle
 *  was opened, kept through every move played or stepped through after it (the board does not turn back and forth
 *  with each move), until another one is opened; turned round when the reader flipped this one by hand (`flipped`).
 *  Off: as the board would be shown without it (`otherwise`, which already holds any hand flip). */
export function orientationFor(auto: boolean, entry: Side, otherwise: Orientation, flipped = false): Orientation {
  if (!auto) return otherwise
  return (entry === 'b') !== flipped ? 'black' : 'white'
}
