// Opens a book in the reader that fits its format.
import { useEffect, useState } from 'react'
import { Reader } from './pdf/Reader'
import { EpubReader } from './epub/EpubReader'
import { getBook } from './storage/db'

export function BookView({ bookHash, onExit }: { bookHash: string; onExit: () => void }) {
  const [format, setFormat] = useState<'pdf' | 'epub' | null>(null)
  useEffect(() => {
    let live = true
    getBook(bookHash).then((b) => live && setFormat(b?.format ?? 'pdf'))
    return () => {
      live = false
    }
  }, [bookHash])
  if (!format) return null
  return format === 'epub' ? <EpubReader bookHash={bookHash} onExit={onExit} /> : <Reader bookHash={bookHash} onExit={onExit} />
}
