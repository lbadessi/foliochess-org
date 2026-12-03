/** Where people can write to the site owner. Shown on the Contact page. */
export const CONTACT_EMAIL = 'salmanelbadessi@gmail.com'

export interface MisreadInfo {
  book?: string
  page?: number
  fenAsRead: string
  fenNow?: string
}

/** Link to the Contact page, pre-filled for a misread diagram. Never includes the PDF. */
export function misreadHref(info: MisreadInfo): string {
  const q = new URLSearchParams({ type: 'misread', fen: info.fenAsRead })
  if (info.book) q.set('book', info.book)
  if (info.page != null) q.set('page', String(info.page))
  if (info.fenNow && info.fenNow !== info.fenAsRead) q.set('fixed', info.fenNow)
  return `#/contact?${q}`
}

/** A mailto: link with a subject and a body to start from. */
export function mailto(subject: string, body: string): string {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
