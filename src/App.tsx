import { useEffect, useState } from 'react'
import { Library } from './library/Library'
import { Reader } from './pdf/Reader'

// Minimal hash routing so the back button and reloads work on any static host:
//   #/            library
//   #/book/<hash> reader
function readRoute(): string | null {
  const m = location.hash.match(/^#\/book\/([0-9a-f]{64})/)
  return m ? m[1] : null
}

export default function App() {
  const [book, setBook] = useState<string | null>(readRoute)

  useEffect(() => {
    const on = () => setBook(readRoute())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  if (book) return <Reader bookHash={book} onExit={() => (location.hash = '#/')} />
  return <Library onOpen={(h) => (location.hash = `#/book/${h}`)} />
}
