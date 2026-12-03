// Asks the browser to keep this site's storage (books, diagrams) instead of
// clearing it on its own when the device runs low on space.
// Chrome/Edge usually grant this silently, Firefox may ask once, Safari decides itself.

export async function isPersisted(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) ?? false
  } catch {
    return false
  }
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (await isPersisted()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

/** Free space the browser will still let this site use, in bytes (null if unknown). */
export async function freeSpace(): Promise<number | null> {
  try {
    const est = await navigator.storage?.estimate?.()
    if (!est?.quota) return null
    return est.quota - (est.usage ?? 0)
  } catch {
    return null
  }
}
