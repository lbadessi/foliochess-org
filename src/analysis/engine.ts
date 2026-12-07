// Stockfish 19 lite (single-threaded) in a Web Worker, speaking UCI.
// GPL-3.0: see the license note in README.md before publishing.

export interface EngineLine {
  multipv: number
  depth: number
  /** Centipawns from White's point of view (null when it's a mate score). */
  cp: number | null
  /** Moves to mate from White's point of view (positive = White mates). */
  mate: number | null
  pv: string[]
}

export type EngineListener = (lines: EngineLine[], depth: number) => void

export class Engine {
  private worker: Worker
  private ready: Promise<void>
  private lines = new Map<number, EngineLine>()
  private listener: EngineListener | null = null
  private turn: 'w' | 'b' = 'w'
  private searching = false
  /** Searches that were stopped but whose `bestmove` hasn't arrived yet;
   *  their trailing output belongs to the old position and is ignored. */
  private stale = 0
  /** Counts analyze and stop calls, so that one waiting for the engine to load knows it was overtaken. */
  private calls = 0

  constructor(multiPv = 3) {
    this.worker = new Worker(`${import.meta.env.BASE_URL}vendor/engine/stockfish.js`)
    this.ready = new Promise((resolve) => {
      const onReady = (e: MessageEvent<string>) => {
        if (e.data === 'readyok') {
          this.worker.removeEventListener('message', onReady)
          resolve()
        }
      }
      this.worker.addEventListener('message', onReady)
    })
    this.worker.addEventListener('message', (e: MessageEvent<string>) => this.onLine(e.data))
    this.send('uci')
    this.send(`setoption name MultiPV value ${multiPv}`)
    this.send('isready')
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd)
  }

  private onLine(line: string) {
    if (line.startsWith('bestmove')) {
      if (this.stale > 0) this.stale--
      else this.searching = false
      return
    }
    if (this.stale > 0 || !line.startsWith('info') || !line.includes(' pv ')) return
    const num = (key: string) => {
      const m = line.match(new RegExp(` ${key} (-?\\d+)`))
      return m ? Number(m[1]) : null
    }
    const depth = num('depth') ?? 0
    const multipv = num('multipv') ?? 1
    const sign = this.turn === 'w' ? 1 : -1
    const cp = num('score cp')
    const mate = num('score mate')
    const pv = line.split(' pv ')[1].trim().split(/\s+/)
    if (multipv === 1) {
      // A new depth for the main line: drop stale secondary lines.
      for (const k of [...this.lines.keys()]) if (k > 1 && (this.lines.get(k)?.depth ?? 0) < depth - 1) this.lines.delete(k)
    }
    this.lines.set(multipv, {
      multipv,
      depth,
      cp: cp === null ? null : cp * sign,
      mate: mate === null ? null : mate * sign,
      pv,
    })
    const sorted = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv)
    this.listener?.(sorted, depth)
  }

  async analyze(fen: string, listener: EngineListener, depth = 22) {
    // A later analyze or stop while the engine is still loading cancels this one.
    const call = ++this.calls
    await this.ready
    if (call !== this.calls) return
    if (this.searching) {
      this.stale++
      this.send('stop')
    }
    this.listener = listener
    this.lines.clear()
    this.turn = fen.split(' ')[1] === 'b' ? 'b' : 'w'
    this.searching = true
    this.send('ucinewgame')
    this.send(`position fen ${fen}`)
    this.send(`go depth ${depth}`)
  }

  stop() {
    this.calls++
    this.listener = null
    if (this.searching) {
      this.stale++
      this.searching = false
      this.send('stop')
    }
  }

  terminate() {
    this.worker.terminate()
  }
}

export function formatScore(l: EngineLine): string {
  if (l.mate !== null) return `#${l.mate}`
  if (l.cp === null) return ''
  const v = l.cp / 100
  return (v > 0 ? '+' : '') + v.toFixed(2)
}
