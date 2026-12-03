import { useState } from 'react'
import { CONTACT_EMAIL, mailto } from '../feedback'

function readParams(): URLSearchParams {
  const i = location.hash.indexOf('?')
  return new URLSearchParams(i >= 0 ? location.hash.slice(i + 1) : '')
}

export function Contact() {
  const params = readParams()
  const misread = params.get('type') === 'misread'
  const context = [
    params.get('book') && `Book: ${params.get('book')}`,
    params.get('page') && `Page: ${params.get('page')}`,
    params.get('fen') && `FEN as read: ${params.get('fen')}`,
    params.get('fixed') && `FEN after edits: ${params.get('fixed')}`,
  ].filter(Boolean).join('\n')
  const [copied, setCopied] = useState(false)

  const href = misread
    ? mailto(
        `FolioChess: misread diagram${params.get('page') ? ` on page ${params.get('page')}` : ''}`,
        `Which squares are wrong, and what should they be?\n\n\n---\n${context}`,
      )
    : mailto('Hello from FolioChess', '')

  async function copy() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable: the address is shown on the page */
    }
  }

  return (
    <main className="info-body">
      <h1>Contact</h1>
      <p className="lead">
        {misread ? 'Report a misread diagram.' : 'Say hello.'}
      </p>
      {!misread && (
        <p>
          Feedback, a bug, a misread diagram, an idea for the site, or just a chat about chess, bicycles or life.
          Whatever it is, you are welcome.
        </p>
      )}
      {misread && context && (
        <div className="contact-context">
          <span>These details will be in the email, so I can find the diagram</span>
          <pre>{context}</pre>
        </div>
      )}
      <div className="contact-card">
        <a className="cta" href={href}>✉ Email me</a>
        <div className="contact-address">
          <span className="mono">{CONTACT_EMAIL}</span>
          <button className="pill mono" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
      <p className="small-note">
        Your book never leaves your device. An email only contains what you write, plus the book, page and position when
        you report a misread diagram.
      </p>
    </main>
  )
}
