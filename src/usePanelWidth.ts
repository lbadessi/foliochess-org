// The analysis panel's width beside the book: set by dragging its divider, remembered across visits.
import { useEffect, useState } from 'react'

const KEY = 'reader.panelWidth'
/** Narrowest panel that still fits the board and its controls. */
export const MIN_PANEL = 320
/** Narrowest book column left beside the panel. */
const MIN_BOOK = 320

const defaultWidth = (win: number) => Math.min(520, Math.max(360, win * 0.34))
const clampWidth = (w: number, win: number) => Math.round(Math.max(MIN_PANEL, Math.min(w, win - MIN_BOOK)))

/** The panel width in pixels, and a setter (null goes back to the default). Remembered across visits. */
export function usePanelWidth(): [number, (w: number | null) => void] {
  const [saved, setSaved] = useState<number | null>(() => Number(localStorage.getItem(KEY)) || null)
  const [win, setWin] = useState(window.innerWidth)
  useEffect(() => {
    const onResize = () => setWin(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    if (saved == null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(saved))
  }, [saved])
  const set = (w: number | null) => setSaved(w == null ? null : clampWidth(w, window.innerWidth))
  return [clampWidth(saved ?? defaultWidth(win), win), set]
}
