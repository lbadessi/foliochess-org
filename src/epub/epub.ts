// EPUB books: a zip of XHTML chapters plus images, opened entirely in the browser.
//
// openEpub() unzips the file, reads the package (title, reading order) and
// prepares each chapter as safe DOM: no scripts, no event handlers, no book
// styles (they would fight the app's layout), images pointed at blob URLs.
import { unzip } from 'fflate'

export interface EpubImage {
  /** Path of the image inside the zip; identifies it across sessions. */
  path: string
  /** The <img> (or inline <svg>) element in the chapter's DOM. */
  el: Element
}

export interface EpubChapter {
  /** 1-based position in the reading order. */
  index: number
  path: string
  title: string
  /** Sanitized chapter content, ready to be moved into the page. */
  body: DocumentFragment
  images: EpubImage[]
}

export interface EpubBook {
  title: string
  chapters: EpubChapter[]
  /** The image file at `path` (cached). */
  blob(path: string): Blob | null
  /** Frees the blob URLs. */
  close(): void
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
}

const DROP = new Set([
  'script', 'style', 'link', 'meta', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'applet', 'form', 'input', 'button', 'select', 'textarea', 'audio', 'video', 'source', 'track',
  'foreignobject', 'template', 'noscript',
  // SVG animation can set an attribute after cleaning, such as a link's href to "javascript:...".
  'animate', 'set', 'animatemotion', 'animatetransform', 'discard',
])

/** A URL that would run script or show a page made from the book: browsers ignore whitespace and control
 *  characters inside the scheme ("java&#9;script:"), so they are removed before the scheme is read. */
const UNSAFE_URL = /^(javascript|vbscript|data:text)/i
// oxlint-disable-next-line no-control-regex -- control characters are what this removes
const isUnsafeUrl = (v: string) => UNSAFE_URL.test(v.replace(/[\x00-\x20\x7f]/g, ''))

function unzipAsync(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => unzip(data, (err, files) => (err ? reject(err) : resolve(files))))
}

const text = new TextDecoder()

/** Resolves `href` relative to the file at `from` (both zip paths). */
export function resolvePath(from: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0])
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const p of clean.split('/')) {
    if (p === '..') parts.pop()
    else if (p && p !== '.') parts.push(p)
  }
  return parts.join('/')
}

function parseXml(src: string, type: DOMParserSupportedType): Document {
  const doc = new DOMParser().parseFromString(src, type)
  if (type !== 'text/html' && doc.getElementsByTagName('parsererror').length) {
    // Many EPUBs ship slightly broken XHTML; the HTML parser forgives it.
    return new DOMParser().parseFromString(src, 'text/html')
  }
  return doc
}

export async function openEpub(file: Blob): Promise<EpubBook> {
  const files = await unzipAsync(new Uint8Array(await file.arrayBuffer()))
  const read = (p: string) => {
    const f = files[p]
    if (!f) throw new Error(`missing ${p}`)
    return text.decode(f)
  }
  const container = parseXml(read('META-INF/container.xml'), 'application/xml')
  const opfPath = container.querySelector('rootfile')?.getAttribute('full-path')
  if (!opfPath) throw new Error('no package file')
  const opf = parseXml(read(opfPath), 'application/xml')
  const title = opf.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || ''

  const manifest = new Map<string, { path: string; type: string; props: string }>()
  for (const item of Array.from(opf.getElementsByTagNameNS('*', 'item'))) {
    const href = item.getAttribute('href')
    const id = item.getAttribute('id')
    if (!href || !id) continue
    manifest.set(id, {
      path: resolvePath(opfPath, href),
      type: item.getAttribute('media-type') ?? '',
      props: item.getAttribute('properties') ?? '',
    })
  }
  if (files['META-INF/encryption.xml']) {
    // Publishers often obfuscate embedded fonts, which is harmless. Anything
    // else listed as encrypted (the chapters, the pictures) means DRM.
    const enc = parseXml(read('META-INF/encryption.xml'), 'application/xml')
    const locked = Array.from(enc.getElementsByTagNameNS('*', 'CipherReference'), (c) => c.getAttribute('URI') ?? '')
    if (locked.some((u) => !/\.(ttf|otf|woff2?)$/i.test(u))) throw new DrmError()
  }

  const blobs = new Map<string, Blob>()
  const urls = new Map<string, string>()
  const blob = (path: string) => {
    if (blobs.has(path)) return blobs.get(path)!
    const data = files[path]
    if (!data) return null
    const ext = path.split('.').pop()!.toLowerCase()
    const b = new Blob([data as BlobPart], { type: MIME[ext] ?? 'application/octet-stream' })
    blobs.set(path, b)
    return b
  }
  const url = (path: string) => {
    if (urls.has(path)) return urls.get(path)!
    const b = blob(path)
    if (!b) return ''
    const u = URL.createObjectURL(b)
    urls.set(path, u)
    return u
  }

  const chapters: EpubChapter[] = []
  for (const ref of Array.from(opf.getElementsByTagNameNS('*', 'itemref'))) {
    const item = manifest.get(ref.getAttribute('idref') ?? '')
    if (!item || !/html/.test(item.type) || !files[item.path]) continue
    const doc = parseXml(read(item.path), /xhtml|xml/.test(item.type) ? 'application/xhtml+xml' : 'text/html')
    const body = doc.body ?? doc.getElementsByTagName('body')[0]
    if (!body) continue
    const images = sanitize(body, item.path, url)
    const fragment = document.createDocumentFragment()
    for (const n of Array.from(body.childNodes)) fragment.appendChild(document.importNode(n, true))
    // importNode made copies: point the image list at them.
    const copies = Array.from(fragment.querySelectorAll('[data-epub-img]'))
    const heading = fragment.querySelector('h1, h2, h3')?.textContent?.replace(/\s+/g, ' ').trim()
    chapters.push({
      index: chapters.length + 1,
      path: item.path,
      title: heading || doc.title?.trim() || `Section ${chapters.length + 1}`,
      body: fragment,
      images: copies.map((el, i) => ({ path: images[i], el })),
    })
  }
  if (!chapters.length) throw new Error('this EPUB has no readable chapters')

  return {
    title,
    chapters,
    blob,
    close() {
      for (const u of urls.values()) URL.revokeObjectURL(u)
      urls.clear()
    },
  }
}

export class DrmError extends Error {
  constructor() {
    super('This EPUB is protected with DRM, so it can only be opened in the app it was bought for.')
    this.name = 'DrmError'
  }
}

/**
 * Makes a chapter's body safe to show and wires up its images.
 * Returns the zip paths of the images, in document order (one per element
 * marked with data-epub-img).
 */
function sanitize(root: Element, chapterPath: string, url: (path: string) => string): string[] {
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const name = child.localName.toLowerCase()
      if (DROP.has(name)) {
        child.remove()
        continue
      }
      for (const attr of Array.from(child.attributes)) {
        const a = attr.name.toLowerCase()
        const v = attr.value.trim()
        if (
          a.startsWith('on') ||
          a === 'style' ||
          a === 'class' ||
          a === 'srcset' ||
          ((a === 'href' || a === 'src' || a.endsWith(':href')) && isUnsafeUrl(v))
        ) {
          child.removeAttributeNode(attr)
        }
      }
      if (name === 'img') {
        const src = child.getAttribute('src')
        if (src && !/^[a-z]+:/i.test(src)) {
          const p = resolvePath(chapterPath, src)
          // Not lazy: pictures arriving late would shift the text while reading.
          child.setAttribute('src', url(p))
          child.setAttribute('data-epub-img', p)
        }
      } else if (name === 'image') {
        // <image> inside an <svg>: cover pages and some diagrams.
        const href = child.getAttribute('href') ?? child.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
        if (href && !/^[a-z]+:/i.test(href)) {
          const p = resolvePath(chapterPath, href)
          child.setAttribute('href', url(p))
          child.removeAttributeNS('http://www.w3.org/1999/xlink', 'href')
          const svg = child.closest('svg')
          if (svg && !svg.hasAttribute('data-epub-img')) svg.setAttribute('data-epub-img', p)
        }
      } else if (name === 'a') {
        const href = child.getAttribute('href')
        if (href && !/^[a-z]+:/i.test(href)) {
          // Links inside the book: the reader scrolls to them.
          child.setAttribute('data-epub-link', href.startsWith('#') ? `${chapterPath}${href}` : `${resolvePath(chapterPath, href)}${href.includes('#') ? '#' + href.split('#')[1] : ''}`)
          child.setAttribute('href', '#')
        } else if (href) {
          child.setAttribute('target', '_blank')
          child.setAttribute('rel', 'noopener noreferrer')
        }
      }
      walk(child)
    }
  }
  walk(root)
  // In document order, matching querySelectorAll on the imported copy.
  return Array.from(root.querySelectorAll('[data-epub-img]'), (e) => e.getAttribute('data-epub-img')!)
}
