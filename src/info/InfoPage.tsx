// Credits & licenses, and privacy: static pages in the home page's style.
import '../library/library.css'
import './info.css'
import { Logo } from '../brand/Logo'
import { Contact } from './Contact'

export type InfoPageName = 'credits' | 'privacy' | 'contact'

const base = import.meta.env.BASE_URL

const CREDITS: { name: string; what: string; license: string; url: string; note?: string }[] = [
  {
    name: 'Stockfish 19 (lite, single-threaded WebAssembly build)',
    what: 'Chess engine for the analysis board. Runs unmodified, as a separate program in a background worker.',
    license: 'GPL-3.0',
    url: 'https://github.com/nmrugg/stockfish.js',
    note: 'Source: the stockfish package, version 19.0.1, on npm and at the link above; engine source at github.com/official-stockfish/Stockfish.',
  },
  {
    name: 'pdf.js',
    what: 'Displays PDF books.',
    license: 'Apache-2.0',
    url: 'https://github.com/mozilla/pdf.js',
    note: 'Its image decoders for scanned books include code from PDFium (BSD-3-Clause), OpenJPEG (BSD-2-Clause) and qcms (MIT); their license texts are served next to them in vendor/pdfjs/wasm/.',
  },
  { name: 'fflate', what: 'Unzips EPUB books.', license: 'MIT', url: 'https://github.com/101arrowz/fflate' },
  { name: 'ONNX Runtime Web', what: 'Runs the diagram detector and the square classifier.', license: 'MIT', url: 'https://github.com/microsoft/onnxruntime' },
  { name: 'fenshot', what: 'Board finding and the tile format our square classifier uses; its training script was the starting point for ours.', license: 'MIT', url: 'https://github.com/scoriiu/fenshot' },
  { name: 'chess.js', what: 'Move rules and position checks.', license: 'BSD-2-Clause', url: 'https://github.com/jhlywa/chess.js' },
  { name: 'react-chessboard', what: 'The analysis board.', license: 'MIT', url: 'https://github.com/Clariity/react-chessboard' },
  { name: 'React', what: 'User interface.', license: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'idb', what: 'Stores your books and diagrams in this browser.', license: 'ISC', url: 'https://github.com/jakearchibald/idb' },
]

export function InfoPage({ name }: { name: InfoPageName }) {
  return (
    <div className="home info">
      <div className="home-inner">
        <header className="home-nav">
          <a className="brand" href="#/">
            <Logo />
            <span>FolioChess</span>
          </a>
          <a className="pill mono" href="#/">← Back to your books</a>
        </header>
        {name === 'credits' ? <Credits /> : name === 'contact' ? <Contact /> : <Privacy />}
        <footer className="home-foot mono">
          <span>
            <a href="#/credits">Credits &amp; licenses</a> · <a href="#/privacy">Privacy</a> · <a href="#/contact">Contact</a>
          </span>
          <span>Project by Salmane Lbadessi</span>
          <span className="foot-note">FolioChess opens DRM-free books you own. It does not remove copy protection.</span>
        </footer>
      </div>
    </div>
  )
}

function Credits() {
  return (
    <article className="info-body">
      <h1>Credits &amp; licenses</h1>
      <p>
        FolioChess is built on these open-source projects. Thank you to their authors.
      </p>
      <ul className="credits">
        {CREDITS.map((c) => (
          <li key={c.name}>
            <div className="credit-head">
              <a href={c.url} target="_blank" rel="noreferrer">{c.name}</a>
              <span className="mono license">{c.license}</span>
            </div>
            <p>{c.what}</p>
            {c.note && <p className="small-note">{c.note}</p>}
          </li>
        ))}
      </ul>
      <h2>Stockfish and the GPL</h2>
      <p>
        Stockfish is free software under the GNU General Public License, version 3. This site serves it unmodified;
        you can read its <a href={`${base}vendor/engine/COPYING.txt`} target="_blank" rel="noreferrer">license text</a> and
        get its complete source from the links above. You may use, study, share and change Stockfish under that license.
      </p>
      <h2>Models</h2>
      <p>
        The diagram detector and the square classifier were trained for this project on computer-generated book pages.
        Piece sets and diagram fonts used only to generate that training data are credited in the project's training
        scripts; none of them are shipped with the site.
      </p>
      <h2>Sample books</h2>
      <p>
        The FolioChess sample book was made for this site. It holds the score of game 11 of the 2026 World
        Championship match, Sindarov–Gukesh, and 40 original puzzles found with the Stockfish engine.
      </p>
      <p>
        The site also serves <em>My Chess Career</em> by José Raúl Capablanca (1920), in the annotated Chessage Classics
        edition in algebraic notation (2026). The original text is in the public domain. The edition's new material is
        © 2026 <a href="https://chessage.com" target="_blank" rel="noreferrer">Chessage</a>, licensed
        under <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/" target="_blank" rel="noreferrer">CC BY-NC-ND 4.0</a>,
        and is shared here unchanged and free of charge.
      </p>
    </article>
  )
}

function Privacy() {
  return (
    <article className="info-body">
      <h1>Privacy</h1>
      <p className="lead">Your books never leave your device.</p>
      <ul className="facts">
        <li><strong>No uploads.</strong> Books (PDF and EPUB) are opened, read and stored inside your browser. Diagram finding, piece recognition and Stockfish all run on your device.</li>
        <li><strong>No account.</strong> There is nothing to sign up for. Your library, diagrams, corrections and reading position are kept in this browser's storage (IndexedDB) on this device only.</li>
        <li><strong>No tracking.</strong> The site sets no cookies and has no ads. Anonymous visit counts come from Cloudflare Web Analytics, with no cookies and no personal tracking. It never sees your books.</li>
        <li><strong>Leaving the site.</strong> "Open in Lichess" sends only the position (FEN) to lichess.org, and only when you click it. "Export game to Lichess" sends that game's moves (PGN) to lichess.org, only when you click it, where it becomes an imported game anyone with its link can see.</li>
        <li><strong>Contact.</strong> The Contact page links to an email address. Nothing is sent unless you send an email yourself; a misread report adds only the book's file name, the page and the position.</li>
        <li><strong>Deleting.</strong> Removing a book deletes it and its diagrams from this device. Clearing your browser's site data removes everything.</li>
      </ul>
      <p className="small-note">
        The site is served by Cloudflare, which, like any web host, handles the requests your browser makes to load the
        site. If optional features such as sign-in and sync are added later, this page will say what they store before you use them.
      </p>
    </article>
  )
}
