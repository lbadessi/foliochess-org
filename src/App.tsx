import { useEffect, useState } from 'react'
import { Library } from './library/Library'
import { BookView } from './BookView'
import { InfoPage, type InfoPageName } from './info/InfoPage'

// Minimal hash routing so the back button and reloads work on any static host:
//   #/            library
//   #/book/<hash> reader
//   #/book/<hash>/puzzles  the book's diagrams as puzzles (PDFs)
//   #/credits, #/privacy, #/contact[?type=misread&...]  info pages
function readRoute(): string | null {
  const m = location.hash.match(/^#\/book\/([0-9a-f]{64})/)
  return m ? m[1] : null
}
function readMode(): 'book' | 'puzzles' {
  return /^#\/book\/[0-9a-f]{64}\/puzzles/.test(location.hash) ? 'puzzles' : 'book'
}
function readPage(): InfoPageName | null {
  const m = location.hash.match(/^#\/(credits|privacy|contact)(\?.*)?$/)
  return m ? (m[1] as InfoPageName) : null
}

export default function App() {
  const [book, setBook] = useState<string | null>(readRoute)
  const [page, setPage] = useState<InfoPageName | null>(readPage)
  const [mode, setMode] = useState(readMode)
  const [hash, setHash] = useState(location.hash)

  useEffect(() => {
    const on = () => {
      setBook(readRoute())
      setPage(readPage())
      setMode(readMode())
      setHash(location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  if (page) return <InfoPage key={hash} name={page} />
  if (book)
    return (
      <BookView
        key={book}
        bookHash={book}
        mode={mode}
        onMode={(m) => (location.hash = `#/book/${book}${m === 'puzzles' ? '/puzzles' : ''}`)}
        onExit={() => (location.hash = '#/')}
      />
    )
  return <Library onOpen={(h) => (location.hash = `#/book/${h}`)} />
}
