import { useEffect, useState, type RefObject } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Chapter } from '../db'
import { loadRankTable, markParagraph } from '../difficulty'
import type { Settings } from '../settings'

/**
 * Underline difficult words and highlight words from the word list, using the
 * CSS Custom Highlight API so the paragraph text nodes stay untouched
 * (tap-to-lookup relies on them).
 */
export function useWordMarks(
  articleRef: RefObject<HTMLElement | null>,
  chapter: Chapter | undefined,
  settings: Settings,
): { hardCount: number } {
  const learning = useLiveQuery(() => db.words.toCollection().primaryKeys(), [])
  const known = useLiveQuery(() => db.known.toCollection().primaryKeys(), [])
  const [table, setTable] = useState<Awaited<ReturnType<typeof loadRankTable>> | null>(null)
  const [hardCount, setHardCount] = useState(0)
  const enabled = settings.highlightHard || settings.highlightLearning

  useEffect(() => {
    if (enabled && !table) loadRankTable().then(setTable).catch(() => {})
  }, [enabled, table])

  useEffect(() => {
    if (!('highlights' in CSS)) return
    const clear = () => {
      CSS.highlights.delete('hard')
      CSS.highlights.delete('learning')
    }
    clear()
    if (!enabled || !table || !chapter || !learning || !known || !articleRef.current) return

    const learningSet = new Set(learning)
    const knownSet = new Set(known)
    const hard = new Highlight()
    const learn = new Highlight()
    const opts = {
      vocabSize: settings.vocabSize,
      learning: learningSet,
      known: knownSet,
      showHard: settings.highlightHard,
      showLearning: settings.highlightLearning,
    }
    let hardTotal = 0
    for (const p of Array.from(articleRef.current.querySelectorAll<HTMLElement>('p[data-i]'))) {
      const node = p.firstChild
      if (!node || node.nodeType !== Node.TEXT_NODE) continue
      for (const w of markParagraph(node.textContent ?? '', table, opts)) {
        const r = new Range()
        r.setStart(node, w.start)
        r.setEnd(node, w.end)
        if (w.mark === 'hard') {
          hard.add(r)
          hardTotal++
        } else learn.add(r)
      }
    }
    CSS.highlights.set('hard', hard)
    CSS.highlights.set('learning', learn)
    setHardCount(hardTotal)
    return clear
  }, [
    enabled,
    table,
    chapter,
    learning,
    known,
    articleRef,
    settings.vocabSize,
    settings.highlightHard,
    settings.highlightLearning,
  ])

  return { hardCount }
}
