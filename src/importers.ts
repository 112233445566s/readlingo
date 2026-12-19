// Turn EPUB and TXT files into plain-text chapters.
import JSZip from 'jszip'
import type { Chapter } from './db'

export interface ParsedBook {
  title: string
  author: string
  format: 'epub' | 'txt'
  chapters: Chapter[]
}

export async function importFile(file: File): Promise<ParsedBook> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.epub')) return parseEpub(file)
  if (name.endsWith('.txt')) return parseTxt(file)
  throw new Error('只支援 EPUB 和 TXT 檔')
}

const cleanText = (s: string) =>
  s.replace(/ /g, ' ').replace(/[ \t\r\n\f]+/g, ' ').trim()

// ---------- TXT ----------

const CHAPTER_RE = /^(chapter|part|book|prologue|epilogue|introduction|preface)\b[\s\w.:'-]{0,60}$|^[IVXLC]+\.?$|^\d{1,3}\.?$/i

async function parseTxt(file: File): Promise<ParsedBook> {
  const text = await readTextSmart(file)
  const lines = text.replace(/\r\n?/g, '\n').split('\n')

  // Paragraphs are separated by blank lines; if the file has almost no blank
  // lines, treat each line as its own paragraph.
  const blankCount = lines.filter((l) => !l.trim()).length
  const paragraphs: string[] = []
  if (blankCount > lines.length * 0.05) {
    let buf: string[] = []
    for (const l of lines) {
      if (!l.trim()) {
        if (buf.length) paragraphs.push(cleanText(buf.join(' ')))
        buf = []
      } else buf.push(l)
    }
    if (buf.length) paragraphs.push(cleanText(buf.join(' ')))
  } else {
    for (const l of lines) if (l.trim()) paragraphs.push(cleanText(l))
  }

  const chapters: Chapter[] = []
  let current: Chapter = { title: '開頭', paragraphs: [] }
  for (const p of paragraphs) {
    if (p.length < 70 && CHAPTER_RE.test(p)) {
      if (current.paragraphs.length) chapters.push(current)
      current = { title: p, paragraphs: [] }
    } else {
      current.paragraphs.push(p)
    }
  }
  if (current.paragraphs.length) chapters.push(current)

  // No headings found: split into chunks so chapters stay a manageable size.
  const result =
    chapters.length > 1 ? chapters : chunk(chapters[0]?.paragraphs ?? [], 150)
  if (!result.length) throw new Error('這個檔案沒有內容')

  return {
    title: file.name.replace(/\.txt$/i, ''),
    author: '',
    format: 'txt',
    chapters: result,
  }
}

function chunk(paragraphs: string[], size: number): Chapter[] {
  const out: Chapter[] = []
  for (let i = 0; i < paragraphs.length; i += size) {
    out.push({ title: `第 ${out.length + 1} 部分`, paragraphs: paragraphs.slice(i, i + size) })
  }
  return out
}

async function readTextSmart(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

// ---------- EPUB ----------

function parseXml(text: string, type: DOMParserSupportedType = 'application/xml') {
  return new DOMParser().parseFromString(text, type)
}

function resolvePath(base: string, rel: string): string {
  const clean = decodeURIComponent(rel.split('#')[0])
  const parts = (base ? base.split('/') : []).concat(clean.split('/'))
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return out.join('/')
}

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

async function parseEpub(file: File): Promise<ParsedBook> {
  const zip = await JSZip.loadAsync(file)
  const read = async (p: string) => {
    const f = zip.file(p)
    if (!f) throw new Error(`EPUB 缺少檔案：${p}`)
    return f.async('string')
  }

  const container = parseXml(await read('META-INF/container.xml'))
  const opfPath = container.querySelector('rootfile')?.getAttribute('full-path')
  if (!opfPath) throw new Error('無法讀取 EPUB（找不到 OPF）')
  const opf = parseXml(await read(opfPath))
  const opfDir = dirOf(opfPath)

  const meta = (tag: string) =>
    cleanText(opf.getElementsByTagNameNS('*', tag)[0]?.textContent ?? '')
  const title = meta('title') || file.name.replace(/\.epub$/i, '')
  const author = meta('creator')

  const manifest = new Map<string, { href: string; type: string; props: string }>()
  for (const item of Array.from(opf.getElementsByTagNameNS('*', 'item'))) {
    manifest.set(item.getAttribute('id') ?? '', {
      href: resolvePath(opfDir, item.getAttribute('href') ?? ''),
      type: item.getAttribute('media-type') ?? '',
      props: item.getAttribute('properties') ?? '',
    })
  }

  const tocTitles = await readTocTitles(zip, opf, manifest)

  const chapters: Chapter[] = []
  for (const ref of Array.from(opf.getElementsByTagNameNS('*', 'itemref'))) {
    const item = manifest.get(ref.getAttribute('idref') ?? '')
    if (!item || !/html|xml/.test(item.type)) continue
    const file = zip.file(item.href)
    if (!file) continue
    const doc = parseXml(await file.async('string'), 'application/xhtml+xml')
    const root = doc.querySelector('parsererror')
      ? parseXml(await file.async('string'), 'text/html').body
      : doc.getElementsByTagName('body')[0]
    if (!root) continue
    const { paragraphs, heading } = extractBlocks(root)
    if (!paragraphs.length) continue
    // Skip near-empty pages such as cover or copyright stubs.
    const words = paragraphs.join(' ').split(' ').length
    if (words < 15 && !tocTitles.get(item.href)) continue
    const title = tocTitles.get(item.href) || heading || `第 ${chapters.length + 1} 章`
    // The chapter title is shown as a heading already; drop the in-text copy.
    const first = paragraphs[0].toLowerCase()
    if (paragraphs.length > 1 && first.length < 80 && (first === heading.toLowerCase() || title.toLowerCase().includes(first))) {
      paragraphs.shift()
    }
    chapters.push({ title, paragraphs })
  }
  if (!chapters.length) throw new Error('EPUB 裡沒有可讀的文字')
  return { title, author, format: 'epub', chapters }
}

/** Map chapter file path -> title from the EPUB3 nav or EPUB2 NCX. */
async function readTocTitles(
  zip: JSZip,
  opf: Document,
  manifest: Map<string, { href: string; type: string; props: string }>,
): Promise<Map<string, string>> {
  const titles = new Map<string, string>()
  try {
    const nav = [...manifest.values()].find((m) => m.props.split(' ').includes('nav'))
    if (nav) {
      const doc = parseXml(await zip.file(nav.href)!.async('string'), 'text/html')
      for (const a of Array.from(doc.querySelectorAll('nav a[href]'))) {
        const href = resolvePath(dirOf(nav.href), a.getAttribute('href')!)
        const t = cleanText(a.textContent ?? '')
        if (t && !titles.has(href)) titles.set(href, t)
      }
      if (titles.size) return titles
    }
    const spine = opf.getElementsByTagNameNS('*', 'spine')[0]
    const ncxItem = manifest.get(spine?.getAttribute('toc') ?? '')
    if (ncxItem) {
      const doc = parseXml(await zip.file(ncxItem.href)!.async('string'))
      for (const np of Array.from(doc.getElementsByTagNameNS('*', 'navPoint'))) {
        const label = cleanText(np.getElementsByTagNameNS('*', 'text')[0]?.textContent ?? '')
        const src = np.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src')
        if (label && src) {
          const href = resolvePath(dirOf(ncxItem.href), src)
          if (!titles.has(href)) titles.set(href, label)
        }
      }
    }
  } catch {
    // A broken table of contents should not block the import.
  }
  return titles
}

const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre',
  'section', 'article', 'dd', 'dt', 'figcaption', 'td', 'th', 'tr', 'table',
  'ul', 'ol', 'dl', 'header', 'footer', 'aside', 'main', 'body', 'hr', 'br',
])
const SKIP_TAGS = new Set(['script', 'style', 'head', 'title', 'svg', 'math', 'rt', 'rp'])

/** Collect the text of block elements as paragraphs, keeping inline text together. */
function extractBlocks(root: Element): { paragraphs: string[]; heading: string } {
  const paragraphs: string[] = []
  let heading = ''
  let buf = ''
  const flush = () => {
    const t = cleanText(buf)
    if (t) paragraphs.push(t)
    buf = ''
  }
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      buf += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.localName.toLowerCase()
    if (SKIP_TAGS.has(tag)) return
    const block = BLOCK_TAGS.has(tag)
    if (block) flush()
    if (tag === 'br') return
    for (const child of Array.from(el.childNodes)) walk(child)
    if (block) {
      if (!heading && /^h[1-3]$/.test(tag)) heading = cleanText(buf)
      flush()
    }
  }
  walk(root)
  return { paragraphs, heading }
}
