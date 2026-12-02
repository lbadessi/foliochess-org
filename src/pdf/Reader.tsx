// The book reader: scrolling pages, manual diagram selection, analysis panel.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openPdf, cropRegion, captionText, orientationFromLabels, type PDFDocumentProxy, type PDFPageProxy } from './pdf'
import { PageView } from './PageView'
import { findDiagramRects, overlaps } from './detect'
import { AnalysisPanel } from '../analysis/AnalysisPanel'
import { recognizeDiagram, warmUpRecognizer } from '../recognition/recognizer'
import { sideFromCaption } from '../chess/position'
import type { Diagram, NormRect } from '../chess/types'
import { getBook, listDiagrams, putDiagram, deleteDiagram, updateBook } from '../storage/db'

interface Props {
  bookHash: string
  onExit: () => void
}

export function Reader({ bookHash, onExit }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [title, setTitle] = useState('')
  const [aspect, setAspect] = useState(1.414)
  const [error, setError] = useState<string | null>(null)
  const [diagrams, setDiagrams] = useState<Diagram[]>([])
  const [active, setActive] = useState<{ diagram: Diagram; startInEdit: boolean } | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [busy, setBusy] = useState<{ page: number; rect: NormRect } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [current, setCurrent] = useState(1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [viewWidth, setViewWidth] = useState(800)
  const restored = useRef(false)

  // Load the book from IndexedDB.
  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof openPdf> | null = null
    ;(async () => {
      const book = await getBook(bookHash)
      if (!book) return setError('This book is no longer in your library.')
      setTitle(book.name)
      setCurrent(book.lastPage || 1)
      try {
        if (cancelled) return
        task = openPdf(await book.file.arrayBuffer())
        const d = await task.promise
        if (cancelled) return
        const first = await d.getPage(1)
        setAspect(first.view[3] / first.view[2])
        setDoc(d)
        setDiagrams(await listDiagrams(bookHash))
        await updateBook(bookHash, { openedAt: Date.now(), pageCount: d.numPages })
      } catch (e) {
        setError(`Could not open this PDF: ${(e as Error).message}`)
      }
    })()
    warmUpRecognizer()
    return () => {
      cancelled = true
      task?.destroy()
    }
  }, [bookHash])

  // Track the available width for responsive page sizing.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setViewWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [doc])

  const pageWidth = Math.round(Math.min(viewWidth - 24, 900) * zoom)

  // Jump back to the last page read, once.
  useEffect(() => {
    if (!doc || restored.current) return
    restored.current = true
    const el = scrollRef.current?.querySelector(`[data-page="${current}"]`)
    el?.scrollIntoView()
  }, [doc, current])

  const saveProgress = useRef<number | undefined>(undefined)
  const onVisible = useCallback(
    (n: number) => {
      if (!restored.current) return
      setCurrent(n)
      window.clearTimeout(saveProgress.current)
      saveProgress.current = window.setTimeout(() => updateBook(bookHash, { lastPage: n }), 800)
    },
    [bookHash],
  )

  const byPage = useMemo(() => {
    const m = new Map<number, Diagram[]>()
    for (const d of diagrams) m.set(d.page, [...(m.get(d.page) ?? []), d])
    return m
  }, [diagrams])

  /** Recognize one region and store it as a diagram. */
  async function readRect(page: PDFPageProxy, rect: NormRect, tighten = false) {
    const [{ image, region }, labels] = await Promise.all([
      cropRegion(page, rect),
      orientationFromLabels(page, rect),
    ])
    const read = await recognizeDiagram(image, labels)
    if (tighten && read?.box) {
      // Snap the hit-box to the board the recognizer found (plus a thin margin).
      const b = read.box
      const x0 = region.x + b.x0 * region.w
      const y0 = region.y + b.y0 * region.h
      const w = (b.x1 - b.x0) * region.w
      const h = (b.y1 - b.y0) * region.h
      rect = { x: x0 - w * 0.03, y: y0 - h * 0.03, w: w * 1.06, h: h * 1.06 }
    }
    const caption = await captionText(page, rect)
    const captionSide = sideFromCaption(caption)
    const now = Date.now()
    const diagram: Diagram = {
      id: crypto.randomUUID(),
      bookHash,
      page: page.pageNumber,
      rect,
      placement: read?.placement ?? '8/8/8/8/8/8/8/8',
      orientation: read?.orientation ?? 'white',
      sideToMove: captionSide ?? 'w',
      sideSource: captionSide ? 'caption' : 'default',
      minConfidence: read?.minConfidence ?? 0,
      confidences: read?.confidences ?? [],
      corrected: false,
      createdAt: now,
      updatedAt: now,
    }
    return { diagram, read }
  }

  async function onSelect(page: PDFPageProxy, rect: NormRect) {
    setSelecting(false)
    setBusy({ page: page.pageNumber, rect })
    setNotice(null)
    try {
      const { diagram, read } = await readRect(page, rect)
      await putDiagram(diagram)
      setDiagrams((ds) => [...ds, diagram])
      const doubtful = !read || !read.reliable || !read.plausible
      if (!read) setNotice('No board found in that box. Set up the position by hand, or draw a tighter box.')
      else if (doubtful) setNotice('Some squares were hard to read. Please check the position.')
      setActive({ diagram, startInEdit: doubtful })
    } catch (e) {
      setNotice(`Recognition failed: ${(e as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  /** Interim auto-detection for the page in view (the trained detector will replace it). */
  async function scanPage() {
    if (!doc) return
    setScanning(true)
    setNotice(null)
    try {
      const page = await doc.getPage(current)
      const known = diagrams.filter((x) => x.page === current)
      const rects = (await findDiagramRects(page)).filter((r) => !known.some((k) => overlaps(k.rect, r)))
      const found: Diagram[] = []
      for (const rect of rects) {
        setBusy({ page: current, rect })
        // Boxes that look like a board are kept even when the read is doubtful:
        // they get an orange outline and open in the editor.
        const { diagram, read } = await readRect(page, rect, true)
        if (read && !known.some((k) => overlaps(k.rect, diagram.rect)) && !found.some((k) => overlaps(k.rect, diagram.rect))) {
          await putDiagram(diagram)
          found.push(diagram)
          setDiagrams((ds) => [...ds, diagram])
        }
      }
      setNotice(
        found.length
          ? `Found ${found.length} diagram${found.length > 1 ? 's' : ''} on page ${current}. Double-tap one to analyze it.`
          : `No new diagrams found on page ${current}. You can still select one by hand.`,
      )
    } catch (e) {
      setNotice(`Scan failed: ${(e as Error).message}`)
    } finally {
      setBusy(null)
      setScanning(false)
    }
  }

  async function saveCorrection(d: Diagram, next: Pick<Diagram, 'placement' | 'sideToMove' | 'orientation'>) {
    const updated: Diagram = {
      ...d,
      ...next,
      sideSource: next.sideToMove !== d.sideToMove ? 'user' : d.sideSource,
      corrected: true,
      updatedAt: Date.now(),
    }
    await putDiagram(updated)
    setDiagrams((ds) => ds.map((x) => (x.id === d.id ? updated : x)))
    setActive({ diagram: updated, startInEdit: false })
  }

  async function removeDiagram(d: Diagram) {
    await deleteDiagram(d.id)
    setDiagrams((ds) => ds.filter((x) => x.id !== d.id))
    setActive(null)
  }

  if (error) {
    return (
      <div className="center">
        <p>{error}</p>
        <button onClick={onExit}>Back to library</button>
      </div>
    )
  }

  const d = active?.diagram
  const sideNote = d ? { caption: 'side to move from caption', default: 'side to move not printed', user: 'side to move set by you' }[d.sideSource] : ''

  return (
    <div className={`reader${active ? ' with-panel' : ''}`}>
      <header className="topbar">
        <button onClick={onExit} aria-label="Back to library">← Library</button>
        <div className="title" title={title}>{title}</div>
        <div className="topbar-tools">
          <span className="muted small">{doc ? `${current} / ${doc.numPages}` : 'Loading…'}</span>
          <button onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))} aria-label="Zoom out">−</button>
          <button onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))} aria-label="Zoom in">+</button>
          <button onClick={scanPage} disabled={!doc || scanning || selecting} title="Find diagrams on the page in view">
            {scanning ? 'Scanning…' : '⌕ Find diagrams'}
          </button>
          <button className={selecting ? 'primary' : ''} onClick={() => setSelecting(!selecting)} disabled={!doc}>
            {selecting ? 'Cancel' : '⬚ Select diagram'}
          </button>
        </div>
      </header>

      {selecting && <div className="hint">Drag a box around a diagram. Include the coordinates if the book prints them.</div>}
      {notice && (
        <div className="hint warn-hint" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}

      <div className="pages" ref={scrollRef}>
        {doc &&
          Array.from({ length: doc.numPages }, (_, i) => i + 1).map((n) => (
            <PageView
              key={n}
              doc={doc}
              pageNumber={n}
              width={pageWidth}
              aspect={aspect}
              diagrams={byPage.get(n) ?? []}
              activeId={d?.id ?? null}
              selecting={selecting}
              busyRect={busy?.page === n ? busy.rect : null}
              onSelect={onSelect}
              onOpen={(x) => setActive({ diagram: x, startInEdit: false })}
              onVisible={onVisible}
            />
          ))}
      </div>

      {d && (
        <aside className="panel">
          <AnalysisPanel
            key={`${d.id}:${d.updatedAt}`}
            placement={d.placement}
            sideToMove={d.sideToMove}
            orientation={d.orientation}
            confidences={d.corrected ? undefined : d.confidences}
            subtitle={`Page ${d.page} · ${sideNote}`}
            startInEdit={active.startInEdit}
            onSave={(next) => saveCorrection(d, next)}
            onDelete={() => removeDiagram(d)}
            onClose={() => setActive(null)}
          />
        </aside>
      )}
    </div>
  )
}
