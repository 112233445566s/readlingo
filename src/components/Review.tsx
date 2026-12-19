import { useCallback, useEffect, useState } from 'react'
import type { Word } from '../db'
import { canSpeak, speak } from '../speech'
import {
  buildQueue,
  cardKind,
  findSurface,
  formatInterval,
  markKnown,
  previewIntervals,
  rate,
  Rating,
  type Grade,
  type ReviewQueue,
} from '../words'

export default function Review() {
  const [queue, setQueue] = useState<ReviewQueue | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [doneCount, setDoneCount] = useState(0)

  const refresh = useCallback(async () => {
    setQueue(await buildQueue())
    setRevealed(false)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  // When only learning cards remain, check again once the next one is due.
  useEffect(() => {
    if (!queue || queue.cards.length || !queue.nextLaterAt) return
    const wait = Math.max(1000, +queue.nextLaterAt - Date.now() - 20 * 60 * 1000)
    const t = setTimeout(refresh, Math.min(wait, 2 ** 31 - 1))
    return () => clearTimeout(t)
  }, [queue, refresh])

  const card = queue?.cards[0]

  // Keyboard shortcuts on desktop: space to reveal, 1-4 to rate.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        answer(Number(e.key) as Grade)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function answer(grade: Grade) {
    if (!card) return
    await rate(card, grade)
    setDoneCount((n) => n + 1)
    await refresh()
  }

  async function known() {
    if (!card) return
    await markKnown(card.word)
    await refresh()
  }

  if (!queue) return <div className="loading">載入中…</div>

  if (!card) {
    return (
      <div>
        <header className="page-header">
          <h1>複習</h1>
        </header>
        <div className="empty">
          <p className="empty-title">{doneCount ? `完成 ${doneCount} 張卡 🎉` : '目前沒有要複習的字'}</p>
          {queue.nextLaterAt ? (
            <p>
              還有 {queue.laterCount} 個字在學習中，約 {formatInterval(+queue.nextLaterAt - Date.now())}後再複習。
            </p>
          ) : (
            <p className="muted">看書時點不認識的字，它們會自動出現在這裡。</p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="review">
      <header className="page-header">
        <h1>複習</h1>
        <div className="counts">
          <span className="count-new">新 {queue.newCount}</span>
          <span className="count-due">複習 {queue.dueCount}</span>
        </div>
      </header>
      <ReviewCard key={card.word + card.card.reps} word={card} revealed={revealed} />
      <div className="review-actions">
        {!revealed ? (
          <button className="btn primary big" onClick={() => setRevealed(true)}>
            顯示答案
          </button>
        ) : (
          <RatingButtons word={card} onRate={answer} />
        )}
      </div>
      <button className="link-btn known-link" onClick={known}>
        我已經熟了，不用再複習
      </button>
    </div>
  )
}

function ReviewCard({ word, revealed }: { word: Word; revealed: boolean }) {
  const kind = cardKind(word)
  const firstMeaning = word.zh.split('\n')[0]

  useEffect(() => {
    if (revealed) speak(word.word)
  }, [revealed, word.word])

  if (kind.kind === 'word') {
    return (
      <div className="card">
        <div className="card-word">{word.word}</div>
        {word.phonetic && <div className="phonetic">/{word.phonetic}/</div>}
        {canSpeak() && (
          <button className="speak-btn" onClick={() => speak(word.word)} aria-label="發音">
            🔊
          </button>
        )}
        {revealed && <Answer word={word} />}
      </div>
    )
  }

  const { context } = kind
  const idx = findSurface(context)
  const before = context.sentence.slice(0, idx)
  const target = context.sentence.slice(idx, idx + context.surface.length)
  const after = context.sentence.slice(idx + context.surface.length)
  return (
    <div className="card">
      <div className="card-label small muted">填空：這裡應該是哪個字？</div>
      <p className="cloze" lang="en">
        {before}
        {revealed ? <mark>{target}</mark> : <span className="blank">{'_'.repeat(Math.max(4, target.length))}</span>}
        {after}
      </p>
      {!revealed && <div className="hint">提示：{firstMeaning}</div>}
      {revealed && (
        <>
          {canSpeak() && (
            <button className="link-btn" onClick={() => speak(context.sentence)}>
              🔊 朗讀整句
            </button>
          )}
          <div className="card-word small-word">{word.word}</div>
          {word.phonetic && <div className="phonetic">/{word.phonetic}/</div>}
          <Answer word={word} hideContexts />
        </>
      )}
    </div>
  )
}

export function AiNoteView({ word }: { word: Word }) {
  if (!word.ai) return null
  return (
    <div className="ai-result">
      <div className="ai-meaning">
        🤖 <span className="muted">{word.ai.partOfSpeech}</span> {word.ai.meaning}
      </div>
      <p>{word.ai.explanation}</p>
      {word.ai.exampleEn && (
        <p className="ai-example" lang="en">
          {word.ai.exampleEn}
          <br />
          <span className="muted">{word.ai.exampleZh}</span>
        </p>
      )}
    </div>
  )
}

function Answer({ word, hideContexts }: { word: Word; hideContexts?: boolean }) {
  return (
    <div className="answer">
      <ul className="def">
        {word.zh
          .split('\n')
          .filter(Boolean)
          .map((l, i) => (
            <li key={i}>{l}</li>
          ))}
      </ul>
      <AiNoteView word={word} />
      {!hideContexts &&
        word.contexts.map((c, i) => (
          <blockquote key={i} className="context" lang="en">
            <Highlighted sentence={c.sentence} surface={c.surface} />
            {c.bookTitle && <cite>— {c.bookTitle}</cite>}
          </blockquote>
        ))}
      {hideContexts && word.contexts[0]?.bookTitle && (
        <div className="small muted">出自《{word.contexts[0].bookTitle}》</div>
      )}
    </div>
  )
}

export function Highlighted({ sentence, surface }: { sentence: string; surface: string }) {
  const idx = findSurface({ sentence, surface, bookTitle: '' })
  if (idx < 0) return <>{sentence}</>
  return (
    <>
      {sentence.slice(0, idx)}
      <mark>{sentence.slice(idx, idx + surface.length)}</mark>
      {sentence.slice(idx + surface.length)}
    </>
  )
}

function RatingButtons({ word, onRate }: { word: Word; onRate: (g: Grade) => void }) {
  const iv = previewIntervals(word)
  const buttons: { grade: Grade; label: string; cls: string }[] = [
    { grade: Rating.Again, label: '忘了', cls: 'again' },
    { grade: Rating.Hard, label: '困難', cls: 'hard' },
    { grade: Rating.Good, label: '記得', cls: 'good' },
    { grade: Rating.Easy, label: '簡單', cls: 'easy' },
  ]
  return (
    <div className="rating">
      {buttons.map((b) => (
        <button key={b.grade} className={'rate ' + b.cls} onClick={() => onRate(b.grade)}>
          <span className="rate-iv">{iv[b.grade]}</span>
          <span>{b.label}</span>
        </button>
      ))}
    </div>
  )
}
