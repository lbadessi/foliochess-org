// Lichess, for a position or a whole game. Nothing is sent until the reader clicks.
//
// A position opens on Lichess's analysis board from its URL. A game is imported: POST /api/import takes the PGN
// (no account or token needed; Lichess answers any site with CORS) and returns the imported game's page, where
// every move can be stepped through and analyzed, and the game added to a study on the reader's account. When
// the import can't be made (offline, Lichess's limit of 100 imports an hour, a refusal), the reader gets Lichess's
// own import form instead, with the PGN filled in: one more click there imports it.

export const LICHESS = 'https://lichess.org'

/** Lichess's analysis board at a position. */
export const lichessAnalysisUrl = (fen: string) => `${LICHESS}/analysis/standard/${fen.replaceAll(' ', '_')}`

/** Lichess's import form with the PGN filled in. */
export const lichessPasteUrl = (pgn: string) => `${LICHESS}/paste?pgn=${encodeURIComponent(pgn)}`

/** Imports one game; its Lichess page, or null when the import didn't go through. */
export async function importGame(pgn: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetcher(`${LICHESS}/api/import`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({ pgn }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return null
    const { url } = (await res.json()) as { url?: unknown }
    return typeof url === 'string' && url.startsWith(`${LICHESS}/`) ? url : null
  } catch {
    return null
  }
}

/**
 * Exports a game to Lichess in a new tab, leaving the book open. The tab is opened at once, while the click still
 * lets a page open one, and sent to the game once Lichess has imported it (or to the filled-in import form).
 * Returns where it went, and whether that is the imported game.
 */
export async function exportGameToLichess(pgn: string): Promise<{ url: string; imported: boolean; opened: boolean }> {
  const tab = window.open('', '_blank')
  if (tab) {
    tab.opener = null
    tab.document.title = 'Exporting to Lichess…'
    tab.document.body.textContent = 'Exporting the game to Lichess…'
  }
  const game = await importGame(pgn)
  const url = game ?? lichessPasteUrl(pgn)
  if (tab && !tab.closed) tab.location.href = url
  return { url, imported: !!game, opened: !!tab && !tab.closed }
}
