import { dictUrl } from './dict'
// Decide which words in a text to mark as difficult, using a word-frequency
// table (public/dict/rank.txt, built by scripts/build-dict.mjs) plus the
// user's own word list and "known" marks.

/** Effective frequency rank and base form ('' = the word itself). */
type RankValue = { rank: number; lemma: string }

let tablePromise: Promise<Map<string, RankValue>> | null = null

export function loadRankTable(): Promise<Map<string, RankValue>> {
  if (!tablePromise) {
    tablePromise = fetch(dictUrl("rank.txt"))
      .then((r) => {
        if (!r.ok) throw new Error('rank table')
        return r.text()
      })
      .then((text) => {
        // Lines: "word\trank" or "word\t>lemma\trank"
        const map = new Map<string, RankValue>()
        for (const line of text.split('\n')) {
          const parts = line.split('\t')
          if (parts.length === 2) map.set(parts[0], { rank: Number(parts[1]), lemma: '' })
          else if (parts.length === 3) map.set(parts[0], { rank: Number(parts[2]), lemma: parts[1].slice(1) })
        }
        return map
      })
      .catch((e) => {
        tablePromise = null
        throw e
      })
  }
  return tablePromise
}

export interface WordInfo {
  lemma: string
  rank: number
}

/** Frequency rank and base form of a word, or null if it isn't in the table. */
export function wordInfo(table: Map<string, RankValue>, raw: string): WordInfo | null {
  const w = raw.toLowerCase().replace(/[‘’]/g, "'").replace(/'s$/, '')
  const resolve = (key: string): WordInfo | null => {
    const v = table.get(key)
    if (v === undefined) return null
    return { lemma: v.lemma || key, rank: v.rank }
  }
  const direct = resolve(w)
  if (direct) return direct
  // Simple suffix stripping for forms the table doesn't list.
  for (const stem of [
    w.endsWith('ies') && w.slice(0, -3) + 'y',
    w.endsWith('es') && w.slice(0, -2),
    w.endsWith('s') && w.slice(0, -1),
    w.endsWith('ed') && w.slice(0, -2),
    w.endsWith('ed') && w.slice(0, -1),
    w.endsWith('ing') && w.slice(0, -3),
    w.endsWith('ing') && w.slice(0, -3) + 'e',
    w.endsWith('ly') && w.slice(0, -2),
  ]) {
    if (stem) {
      const r = resolve(stem)
      if (r) return r
    }
  }
  return null
}

export type Mark = 'hard' | 'learning'

export interface MarkedWord {
  start: number
  end: number
  mark: Mark
}

const WORD_RE = /[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g

/**
 * Find the words to mark in one paragraph.
 * - "learning": the word (or its base form) is in the word list
 * - "hard": rarer than the user's vocabulary size and not marked as known
 * Capitalized words in mid-sentence are skipped: they are usually names.
 */
export function markParagraph(
  text: string,
  table: Map<string, RankValue>,
  opts: { vocabSize: number; learning: Set<string>; known: Set<string>; showHard: boolean; showLearning: boolean },
): MarkedWord[] {
  const out: MarkedWord[] = []
  WORD_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = WORD_RE.exec(text))) {
    const word = m[0]
    const start = m.index
    const end = start + word.length
    const lower = word.toLowerCase()
    const info = wordInfo(table, word)
    const lemma = info?.lemma ?? lower
    if (opts.showLearning && (opts.learning.has(lemma) || opts.learning.has(lower))) {
      out.push({ start, end, mark: 'learning' })
      continue
    }
    if (!opts.showHard || !info || info.rank <= opts.vocabSize) continue
    if (opts.known.has(lemma) || opts.known.has(lower)) continue
    if (word.length < 3) continue
    // Contractions ("we'll", "shouldn't") are never the hard part.
    if (/['’]/.test(word.replace(/['’]s$/i, ''))) continue
    if (/^[A-Z]/.test(word) && !isSentenceStart(text, start)) continue
    out.push({ start, end, mark: 'hard' })
  }
  return out
}

function isSentenceStart(text: string, index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const c = text[i]
    if (/\s/.test(c) || /["'“‘(\[]/.test(c)) continue
    return /[.!?:—]/.test(c)
  }
  return true
}

/** Split a paragraph into sentences, as [start, end) offsets. */
export function splitSentences(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  const boundary = /[.!?…]+["'”’)\]]*(?=\s+|$)/g
  let start = 0
  let m: RegExpExecArray | null
  while ((m = boundary.exec(text))) {
    const end = m.index + m[0].length
    // Don't split after common abbreviations ("Mr.", "Dr.", "e.g.").
    const before = text.slice(start, m.index + 1)
    if (/\b(Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|vs|etc|e\.g|i\.e|No)\.$/i.test(before) && m[0] === '.') continue
    if (text.slice(start, end).trim()) out.push(trimRange(text, start, end))
    start = end
  }
  if (text.slice(start).trim()) out.push(trimRange(text, start, text.length))
  return out
}

function trimRange(text: string, start: number, end: number) {
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  return { start, end }
}
