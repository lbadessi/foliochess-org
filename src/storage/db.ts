// Guest storage: everything lives in this browser's IndexedDB.
// Books are keyed by a SHA-256 fingerprint of the file, so reopening the
// same book (or a copy of it) finds its diagrams without re-processing.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Diagram } from '../chess/types'

export interface BookRecord {
  hash: string
  name: string
  size: number
  pageCount: number
  addedAt: number
  openedAt: number
  lastPage: number
  /** Pages 1..scannedUpTo have been searched for diagrams (process-once). */
  scannedUpTo?: number
  file: Blob
}

export type BookSummary = Omit<BookRecord, 'file'>

interface ReaderDB extends DBSchema {
  books: { key: string; value: BookRecord }
  diagrams: { key: string; value: Diagram; indexes: { byBook: string } }
}

let dbPromise: Promise<IDBPDatabase<ReaderDB>> | null = null

function db() {
  dbPromise ??= openDB<ReaderDB>('chess-ebook-reader', 1, {
    upgrade(d) {
      d.createObjectStore('books', { keyPath: 'hash' })
      const diagrams = d.createObjectStore('diagrams', { keyPath: 'id' })
      diagrams.createIndex('byBook', 'bookHash')
    },
  })
  return dbPromise
}

export async function hashFile(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function listBooks(): Promise<BookSummary[]> {
  const all = await (await db()).getAll('books')
  return all
    .map(({ file: _file, ...rest }) => rest)
    .sort((a, b) => b.openedAt - a.openedAt)
}

export async function getBook(hash: string) {
  return (await db()).get('books', hash)
}

export async function putBook(book: BookRecord) {
  await (await db()).put('books', book)
}

export async function updateBook(hash: string, patch: Partial<BookRecord>) {
  // One transaction, so concurrent updates (reading progress, processing progress) don't overwrite each other.
  const tx = (await db()).transaction('books', 'readwrite')
  const book = await tx.store.get(hash)
  if (book) await tx.store.put({ ...book, ...patch })
  await tx.done
}

export async function deleteBook(hash: string) {
  const d = await db()
  const tx = d.transaction(['books', 'diagrams'], 'readwrite')
  await tx.objectStore('books').delete(hash)
  const keys = await tx.objectStore('diagrams').index('byBook').getAllKeys(hash)
  await Promise.all(keys.map((k) => tx.objectStore('diagrams').delete(k)))
  await tx.done
}

export async function listDiagrams(bookHash: string): Promise<Diagram[]> {
  return (await db()).getAllFromIndex('diagrams', 'byBook', bookHash)
}

export async function putDiagram(diagram: Diagram) {
  await (await db()).put('diagrams', diagram)
}

export async function deleteDiagram(id: string) {
  await (await db()).delete('diagrams', id)
}
