// Opens a book in the reader that fits its format.
import { useEffect, useState } from 'react'
import { Reader } from './pdf/Reader'
import { EpubReader } from './epub/EpubReader'
import { getBook } from './storage/db'

interface Props {
  bookHash: string
  /** The book's pages, or its diagrams as puzzles (PDFs only). */
  mode: 'book' | 'puzzles'
  onMode: (m: 'book' | 'puzzles') => void
  onExit: () => void
}

export function BookView({ bookHash, mode, onMode, onExit }: Props) {
  const [format, setFormat] = useState<'pdf' | 'epub' | null>(null)
  useEffect(() => {
    let live = true
    getBook(bookHash).then((b) => live && setFormat(b?.format ?? 'pdf'))
    return () => {
      live = false
    }
  }, [bookHash])
  if (!format) return null
  return format === 'epub' ? (
    <EpubReader bookHash={bookHash} onExit={onExit} />
  ) : (
    <Reader bookHash={bookHash} mode={mode} onMode={onMode} onExit={onExit} />
  )
}
