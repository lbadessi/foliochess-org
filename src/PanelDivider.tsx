// The handle between the book and the analysis panel: drag it to trade book width for board size.
import { useEffect, useRef, useState } from 'react'
import { MIN_PANEL } from './usePanelWidth'

const STEP = 24

export function PanelDivider({ width, onChange }: { width: number; onChange: (w: number | null) => void }) {
  const drag = useRef<{ x: number; w: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    document.body.classList.toggle('resizing', dragging)
    return () => document.body.classList.remove('resizing')
  }, [dragging])

  return (
    <div
      className={`panel-divider${dragging ? ' active' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the analysis window"
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, w: width }
        setDragging(true)
      }}
      onPointerMove={(e) => {
        // The panel is on the right, so moving left makes it wider.
        if (drag.current) onChange(drag.current.w + drag.current.x - e.clientX)
      }}
      onPointerUp={() => {
        drag.current = null
        setDragging(false)
      }}
      onLostPointerCapture={() => {
        drag.current = null
        setDragging(false)
      }}
      onDoubleClick={() => onChange(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onChange(width + STEP)
        else if (e.key === 'ArrowRight') onChange(width - STEP)
        else return
        e.preventDefault()
      }}
    />
  )
}
