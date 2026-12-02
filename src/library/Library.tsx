// Guest library: books stored in this browser only.
import { useEffect, useRef, useState } from 'react'
import { deleteBook, getBook, hashFile, listBooks, putBook, type BookSummary } from '../storage/db'

export function Library({ onOpen }: { onOpen: (hash: string) => void }) {
  const [books, setBooks] = useState<BookSummary[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    listBooks().then(setBooks)
  }, [])

  async function add(file: File) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      alertBox(setBusy, 'Only PDF books are supported for now. EPUB and DJVU are coming.')
      return
    }
    setBusy(`Adding ${file.name}…`)
    const hash = await hashFile(file)
    // Same book already here (even under another name): just open it.
    if (!(await getBook(hash))) {
      const now = Date.now()
      await putBook({ hash, name: file.name.replace(/\.pdf$/i, ''), size: file.size, pageCount: 0, addedAt: now, openedAt: now, lastPage: 1, file })
    }
    setBusy(null)
    onOpen(hash)
  }

  async function remove(b: BookSummary) {
    if (!confirm(`Remove "${b.name}" and its diagrams from this device?`)) return
    await deleteBook(b.hash)
    setBooks(await listBooks())
  }

  return (
    <div
      className={`library${dragOver ? ' drag' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const f = e.dataTransfer.files[0]
        if (f) add(f)
      }}
    >
      <header className="library-head">
        <h1>♞ Chess eBook Reader</h1>
        <p className="muted">
          Open a chess book, select a diagram, and analyze it with Stockfish. Your books stay on this device.
        </p>
        <button className="primary big" onClick={() => input.current?.click()}>Open a PDF</button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) add(f)
            e.target.value = ''
          }}
        />
        <p className="muted small">or drop a file anywhere on this page</p>
        {busy && <p>{busy}</p>}
      </header>

      {books && books.length > 0 && (
        <section>
          <h2>Your books</h2>
          <ul className="books">
            {books.map((b) => (
              <li key={b.hash}>
                <button className="book" onClick={() => onOpen(b.hash)}>
                  <span className="book-name">{b.name}</span>
                  <span className="muted small">
                    {b.pageCount ? `page ${b.lastPage} of ${b.pageCount}` : 'not opened yet'} · {(b.size / 1e6).toFixed(1)} MB
                  </span>
                </button>
                <button className="icon" aria-label={`Remove ${b.name}`} onClick={() => remove(b)}>🗑</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function alertBox(set: (s: string | null) => void, msg: string) {
  set(msg)
  setTimeout(() => set(null), 4000)
}
