import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { speak } from '../speech'
import { formatInterval, markKnown, State, unmarkKnown } from '../words'
import { AiNoteView, Highlighted } from './Review'

export default function WordList() {
  const [tab, setTab] = useState<'learning' | 'known'>('learning')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const words = useLiveQuery(() => db.words.orderBy('addedAt').reverse().toArray(), [])
  const known = useLiveQuery(() => db.known.orderBy('word').toArray(), [])

  const q = query.trim().toLowerCase()
  const filteredWords = words?.filter((w) => !q || w.word.includes(q) || w.zh.includes(q))
  const filteredKnown = known?.filter((k) => !q || k.word.includes(q))

  function dueLabel(due: Date, state: State) {
    if (state === State.New) return '尚未複習'
    const ms = +new Date(due) - Date.now()
    return ms <= 0 ? '待複習' : `${formatInterval(ms)}後`
  }

  async function remove(word: string) {
    if (confirm(`從生字本刪除「${word}」？`)) await db.words.delete(word)
  }

  return (
    <div>
      <header className="page-header">
        <h1>生字本</h1>
      </header>
      <div className="seg wide">
        <button className={tab === 'learning' ? 'on' : ''} onClick={() => setTab('learning')}>
          學習中 {words ? `(${words.length})` : ''}
        </button>
        <button className={tab === 'known' ? 'on' : ''} onClick={() => setTab('known')}>
          已認識 {known ? `(${known.length})` : ''}
        </button>
      </div>
      <input
        className="search"
        type="search"
        placeholder="搜尋單字或中文"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {tab === 'learning' && (
        <ul className="word-list">
          {filteredWords?.length === 0 && <li className="muted empty-row">還沒有生字。看書時點不認識的字就會加進來。</li>}
          {filteredWords?.map((w) => (
            <li key={w.word} className="word-row">
              <button className="word-main" onClick={() => setOpen(open === w.word ? null : w.word)}>
                <span className="word-en">{w.word}</span>
                <span className="word-zh">{w.zh.split('\n')[0]}</span>
                <span className="word-due small muted">{dueLabel(w.card.due, w.card.state)}</span>
              </button>
              {open === w.word && (
                <div className="word-detail">
                  {w.phonetic && (
                    <div className="phonetic">
                      /{w.phonetic}/{' '}
                      <button className="link-btn" onClick={() => speak(w.word)}>
                        🔊
                      </button>
                    </div>
                  )}
                  <ul className="def">
                    {w.zh.split('\n').filter(Boolean).map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                  <AiNoteView word={w} />
                  {w.contexts.map((c, i) => (
                    <blockquote key={i} className="context" lang="en">
                      <Highlighted sentence={c.sentence} surface={c.surface} />
                      {c.bookTitle && <cite>— {c.bookTitle}</cite>}
                    </blockquote>
                  ))}
                  <div className="small muted">已複習 {w.card.reps} 次，忘記 {w.card.lapses} 次</div>
                  <div className="row-actions">
                    <button className="btn" onClick={() => markKnown(w.word)}>
                      標為認識
                    </button>
                    <button className="btn danger" onClick={() => remove(w.word)}>
                      刪除
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {tab === 'known' && (
        <ul className="word-list">
          {filteredKnown?.length === 0 && (
            <li className="muted empty-row">在查字卡片按「我其實認識」，字就會記在這裡。</li>
          )}
          {filteredKnown?.map((k) => (
            <li key={k.word} className="word-row known-row">
              <span className="word-en">{k.word}</span>
              <button className="link-btn" onClick={() => unmarkKnown(k.word)}>
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
