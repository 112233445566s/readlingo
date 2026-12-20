import { useEffect, useState, type RefObject } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Chapter } from '../db'
import { glossSenses, loadGlossTable, loadRankTable, markParagraph, splitSentences } from '../difficulty'
import type { Settings } from '../settings'

/** A short gloss positioned above its word, in pixels relative to the article. */
export interface GlossLabel {
  text: string
  left: number
  top: number
}

/** A difficult word of the chapter, for the pre-reading list. */
export interface PreviewWord {
  lemma: string
  surface: string
  sentence: string
  count: number
  rank: number
  gloss: string
}

interface GlossTarget {
  range: Range
  text: string
}

/**
 * Underline difficult words and highlight words from the word list, using the
 * CSS Custom Highlight API so the paragraph text nodes stay untouched
 * (tap-to-lookup relies on them). Also collects the short glosses to draw
 * above those words and the chapter's pre-reading list.
 */
export function useWordMarks(
  articleRef: RefObject<HTMLElement | null>,
  chapter: Chapter | undefined,
  settings: Settings,
): { hardCount: number; glosses: GlossLabel[]; previewWords: PreviewWord[] | null } {
  const learning = useLiveQuery(() => db.words.toCollection().primaryKeys(), [])
  const known = useLiveQuery(() => db.known.toCollection().primaryKeys(), [])
  const [table, setTable] = useState<Awaited<ReturnType<typeof loadRankTable>> | null>(null)
  const [glossTable, setGlossTable] = useState<Awaited<ReturnType<typeof loadGlossTable>> | null>(null)
  const [hardCount, setHardCount] = useState(0)
  const [targets, setTargets] = useState<GlossTarget[]>([])
  const [glosses, setGlosses] = useState<GlossLabel[]>([])
  const [previewWords, setPreviewWords] = useState<PreviewWord[] | null>(null)
  const { highlightHard, highlightLearning, showGloss, showPreview, vocabSize } = settings
  const needGloss = showGloss || showPreview
  const enabled = highlightHard || highlightLearning || needGloss

  useEffect(() => {
    if (enabled && !table) loadRankTable().then(setTable).catch(() => {})
  }, [enabled, table])

  useEffect(() => {
    if (needGloss && !glossTable) loadGlossTable().then(setGlossTable).catch(() => {})
  }, [needGloss, glossTable])

  useEffect(() => {
    const canHighlight = 'highlights' in CSS
    const clear = () => {
      if (!canHighlight) return
      CSS.highlights.delete('hard')
      CSS.highlights.delete('learning')
    }
    clear()
    setTargets([])
    if (!enabled || !table || !chapter || !learning || !known || !articleRef.current) return

    const hard: Range[] = []
    const learn: Range[] = []
    const glossTargets: GlossTarget[] = []
    const preview = new Map<string, PreviewWord>()
    const opts = {
      vocabSize,
      learning: new Set(learning),
      known: new Set(known),
      showHard: true,
      showLearning: true,
    }
    for (const p of Array.from(articleRef.current.querySelectorAll<HTMLElement>('p[data-i]'))) {
      const node = p.firstChild
      if (!node || node.nodeType !== Node.TEXT_NODE) continue
      const text = node.textContent ?? ''
      const glossed = new Set<string>()
      for (const w of markParagraph(text, table, opts)) {
        const r = new Range()
        r.setStart(node, w.start)
        r.setEnd(node, w.end)
        ;(w.mark === 'hard' ? hard : learn).push(r)
        if (!glossTable) continue

        const surface = text.slice(w.start, w.end)
        const previous = /([A-Za-z'\u2019]+)\s+$/.exec(text.slice(Math.max(0, w.start - 30), w.start))?.[1] ?? ''
        const next = /^\s+([A-Za-z'\u2019]+)/.exec(text.slice(w.end, w.end + 30))?.[1] ?? ''
        const senses = glossSenses(glossTable, w.lemma, surface, previous, next)
        // One gloss per word per paragraph keeps the page calm.
        if (senses && !glossed.has(w.lemma)) {
          glossed.add(w.lemma)
          glossTargets.push({ range: r, text: senses[0] })
        }
        if (w.mark === 'hard' && senses) {
          const seen = preview.get(w.lemma)
          if (seen) seen.count++
          else {
            const s = splitSentences(text).find((x) => x.start <= w.start && x.end >= w.end)
            preview.set(w.lemma, {
              lemma: w.lemma,
              surface,
              sentence: s ? text.slice(s.start, s.end) : text,
              count: 1,
              rank: w.rank,
              gloss: senses.join('、'),
            })
          }
        }
      }
    }
    if (canHighlight) {
      // Added one by one: spreading thousands of ranges could overflow the call stack.
      const set = (name: string, ranges: Range[]) => {
        const h = new Highlight()
        ranges.forEach((r) => h.add(r))
        CSS.highlights.set(name, h)
      }
      if (highlightHard) set('hard', hard)
      if (highlightLearning) set('learning', learn)
    }
    setHardCount(hard.length)
    if (showGloss) setTargets(glossTargets)
    // Most repeated first; for ties, the more common (more useful) word first.
    setPreviewWords(
      glossTable ? [...preview.values()].sort((a, b) => b.count - a.count || a.rank - b.rank) : null,
    )
    return clear
  }, [
    enabled,
    table,
    glossTable,
    chapter,
    learning,
    known,
    articleRef,
    vocabSize,
    highlightHard,
    highlightLearning,
    showGloss,
  ])

  // Place the glosses, and again whenever the text reflows (rotation, font size, ...).
  useEffect(() => {
    const article = articleRef.current
    if (!article || !targets.length) {
      setGlosses([])
      return
    }
    const place = () => setGlosses(layoutGlosses(article, targets))
    place()
    const ro = new ResizeObserver(place)
    ro.observe(article)
    return () => ro.disconnect()
  }, [targets, articleRef, settings.fontSize, settings.lineHeight, settings.fontFamily])

  return { hardCount, glosses, previewWords }
}

/** Gloss font size relative to the text; keep in sync with .gloss in index.css. */
const GLOSS_SCALE = 0.56

function layoutGlosses(article: HTMLElement, targets: GlossTarget[]): GlossLabel[] {
  const box = article.getBoundingClientRect()
  const charWidth = parseFloat(getComputedStyle(article).fontSize) * GLOSS_SCALE
  const out: GlossLabel[] = []
  let lineTop = -1
  let lineRight = 0
  for (const t of targets) {
    const rect = t.range.getClientRects()[0]
    if (!rect) continue
    const width = t.text.length * charWidth
    const top = rect.top - box.top
    // Centre over the word, but stay inside the page.
    let left = rect.left - box.left + (rect.width - width) / 2
    left = Math.max(2, Math.min(left, box.width - width - 2))
    if (Math.abs(top - lineTop) < 4) {
      // Same line: nudge right past the previous gloss, or skip if it would
      // no longer sit over its own word.
      if (left < lineRight + 4) left = lineRight + 4
      if (left > rect.right - box.left || left + width > box.width) continue
    }
    lineTop = top
    lineRight = left + width
    out.push({ text: t.text, left, top })
  }
  return out
}
