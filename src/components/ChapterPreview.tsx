import { useState } from 'react'
import { lookup } from '../dict'
import { canSpeak, speak } from '../speech'
import { markKnown, saveLookup } from '../words'
import type { PreviewWord } from './useWordMarks'

const MAX_WORDS = 15

/**
 * Words worth learning before reading the chapter. Collapsed by default, with
 * a fixed height, so it never shifts the restored reading position.
 */
export default function ChapterPreview({
  words,
  bookTitle,
}: {
  words: PreviewWord[] | null
  bookTitle: string
}) {
  // Frozen when opened: adding a word removes it from `words`, but its row should stay.
  const [list, setList] = useState<PreviewWord[] | null>(null)
  const [done, setDone] = useState<Record<string, 'added' | 'known'>>({})
  const [busy, setBusy] = useState(false)

  async function add(w: PreviewWord) {
    const result = await lookup(w.surface)
    if (!result.entry) return
    await saveLookup(result, { sentence: w.sentence, surface: w.surface, bookTitle })
    setDone((d) => ({ ...d, [w.lemma]: 'added' }))
  }

  async function know(w: PreviewWord) {
    await markKnown(w.lemma)
    setDone((d) => ({ ...d, [w.lemma]: 'known' }))
  }

  async function addAll() {
    setBusy(true)
    for (const w of list ?? []) if (!done[w.lemma]) await add(w)
    setBusy(false)
  }

  if (words && !words.length && !list) {
    return <div className="preview-toggle muted">這章沒有超出你字彙量的難字 👍</div>
  }

  const remaining = (list ?? []).filter((w) => !done[w.lemma]).length

  return (
    <section className="preview-card" onClick={(e) => e.stopPropagation()} lang="zh-Hant">
      <button
        className="preview-toggle"
        aria-expanded={!!list}
        disabled={!words}
        onClick={() => setList(list ? null : (words ?? []).slice(0, MAX_WORDS))}
      >
        📖 讀前生字{words ? `（${Math.min(list?.length ?? words.length, MAX_WORDS)} 個）` : ''} {list ? '▴' : '▾'}
      </button>
      {list && (
        <>
          <p className="small muted">這章最常出現的難字。先看過一遍，讀起來會順很多。</p>
          <ul className="preview-list">
            {list.map((w) => (
              <li key={w.lemma}>
                <div className="preview-word">
                  <b lang="en">{w.lemma}</b>
                  {canSpeak() && (
                    <button className="link-btn" aria-label={`朗讀 ${w.lemma}`} onClick={() => speak(w.lemma)}>
                      🔊
                    </button>
                  )}
                  <span className="small muted">×{w.count}</span>
                  <div>{w.gloss}</div>
                </div>
                {done[w.lemma] ? (
                  <span className="small muted">{done[w.lemma] === 'added' ? '✓ 已加入' : '✓ 認識'}</span>
                ) : (
                  <div className="preview-actions">
                    <button className="btn" disabled={busy} onClick={() => add(w)}>
                      加入
                    </button>
                    <button className="btn" disabled={busy} onClick={() => know(w)}>
                      認識
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {remaining > 0 && (
            <button className="btn primary" disabled={busy} onClick={addAll}>
              {busy ? '加入中…' : `其餘 ${remaining} 個全部加入生字本`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
