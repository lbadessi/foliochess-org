// ?prof=1: how long the book scan waits on pdf.js and on the vision workers, summed over its lanes, as
// window.__scanProf = { key: [ms, calls] }. Off by default: then `timed` hands the promise straight back.
const on = new URLSearchParams(location.search).get('prof') === '1'
const totals: Record<string, [number, number]> = {}
if (on) {
  ;(window as unknown as { __scanProf?: typeof totals }).__scanProf = totals
  // The main thread's long tasks (over 50 ms), for how busy it was.
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const t = (totals['main.longtasks'] ??= [0, 0])
      t[0] += e.duration
      t[1]++
    }
  }).observe({ type: 'longtask', buffered: true })
}

/** Waits for `p`, adding the wait to `key` when profiling. */
export function timed<T>(key: string, p: Promise<T>): Promise<T> {
  if (!on) return p
  const t0 = performance.now()
  const add = () => {
    const t = (totals[key] ??= [0, 0])
    t[0] += performance.now() - t0
    t[1]++
  }
  p.then(add, add)
  return p
}
