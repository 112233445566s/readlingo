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
  lemma: string
  rank: number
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
      out.push({ start, end, mark: 'learning', lemma, rank: info?.rank ?? 99999 })
      continue
    }
    if (!opts.showHard || !info || info.rank <= opts.vocabSize) continue
    if (opts.known.has(lemma) || opts.known.has(lower)) continue
    if (word.length < 3) continue
    // Contractions ("we'll", "shouldn't") are never the hard part.
    if (/['’]/.test(word.replace(/['’]s$/i, ''))) continue
    if (/^[A-Z]/.test(word) && !isSentenceStart(text, start)) continue
    out.push({ start, end, mark: 'hard', lemma, rank: info.rank })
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

// ---------- Short Chinese glosses ----------

/** Part of speech (n, v, a, d = adverb, x = unknown) -> short senses. */
export type Gloss = Map<string, string[]>

let glossPromise: Promise<Map<string, string>> | null = null

export function loadGlossTable(): Promise<Map<string, string>> {
  if (!glossPromise) {
    glossPromise = fetch(dictUrl('gloss.txt'))
      .then((r) => {
        if (!r.ok) throw new Error('gloss table')
        return r.text()
      })
      .then((text) => {
        const map = new Map<string, string>()
        for (const line of text.split('\n')) {
          const tab = line.indexOf('\t')
          if (tab > 0) map.set(line.slice(0, tab), line.slice(tab + 1))
        }
        return map
      })
      .catch((e) => {
        glossPromise = null
        throw e
      })
  }
  return glossPromise
}

function parseGloss(raw: string): Gloss {
  return new Map(
    raw.split('|').map((part) => {
      const [pos, senses] = part.split(':')
      return [pos, senses.split(',')] as [string, string[]]
    }),
  )
}

const BEFORE_VERB = /^(to|will|would|can|could|may|might|must|shall|should|cannot|don't|doesn't|didn't|not|i|you|we|they|he|she|it|who|that|which)$/
const BEFORE_ADJ = /^(is|are|was|were|be|been|being|am|it's|very|more|most|less|so|too|quite|rather|as|seem|seems|seemed|become|becomes|became|feel|feels|look|looks)$/
/** Words that can't be the noun an adjective describes ("the bias of ..."). */
const FUNCTION_WORD = /^(a|an|the|of|in|on|at|to|for|with|by|from|as|into|about|towards?|against|between|and|or|but|nor|if|than|that|which|who|when|where|while|because|is|are|was|were|be|been|has|have|had|will|would|can|could|may|might|must|should|not|it|they|we|you|he|she|i|this|these|those)$/
const BEFORE_NOUN = /^(a|an|the|this|these|those|my|your|his|her|its|our|their|of|in|for|with|by|from|some|any|no|every|each)$/

/**
 * Senses of a word for this spot in the text. The part of speech is guessed
 * from the ending and the neighbouring words; otherwise the dictionary's first.
 * nextWord is '' when punctuation follows.
 */
export function glossSenses(
  table: Map<string, string>,
  lemma: string,
  surface: string,
  previousWord: string,
  nextWord: string,
): string[] | null {
  const raw = table.get(lemma) ?? table.get(surface.toLowerCase())
  if (!raw) return null
  const gloss = parseGloss(raw)
  const s = surface.toLowerCase()
  const prev = previousWord.toLowerCase().replace(/\u2019/g, "'")
  const next = nextWord.toLowerCase()
  const describesNext = !!next && !FUNCTION_WORD.test(next)
  let want = ''
  if (s !== lemma && /(ed|ing)$/.test(s)) want = 'v'
  else if (/ly$/.test(s) && gloss.has('d')) want = 'd'
  else if (gloss.has('a') && BEFORE_ADJ.test(prev)) want = 'a'
  else if (gloss.has('a') && s === lemma && describesNext && !BEFORE_VERB.test(prev)) want = 'a'
  else if (gloss.has('a') && /(able|ible|ous|ive|ful|less|id|al)$/.test(s)) want = 'a'
  else if (BEFORE_VERB.test(prev)) want = 'v'
  else if (BEFORE_NOUN.test(prev)) want = 'n'
  return gloss.get(want) ?? [...gloss.values()][0]
}
