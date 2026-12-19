import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AI_MODELS, loadAi, useAiConfig } from '../aiConfig'
import { db, type Chapter } from '../db'

/** Rough cost of generating a quiz, from the chapter length. */
function estimateUsd(chapter: Chapter, model: string): number {
  const chars = chapter.paragraphs.reduce((n, p) => n + p.length, 0)
  const inputTokens = chars / 4 + 500
  const outputTokens = 3000 // questions plus thinking
  const [inP, outP] =
    model === 'claude-haiku-5-5' ? [0.1, 0.5] : model === 'claude-sonnet-5-5' ? [2, 10] : [4, 20]
  return (inputTokens * inP + outputTokens * outP) / 1e6
}

export default function QuizView({
  quizKey,
  chapter,
  onClose,
}: {
  quizKey: string
  chapter: Chapter
  onClose: () => void
}) {
  const { apiKey, model } = useAiConfig()
  const stored = useLiveQuery(() => db.quizzes.get(quizKey), [quizKey])
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')
  const [answers, setAnswers] = useState<Record<number, number>>({})

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  async function generate() {
    setStatus('loading')
    setAnswers({})
    try {
      const ai = await loadAi()
      const quiz = await ai.makeQuiz(chapter.title, chapter.paragraphs)
      await db.quizzes.put({ key: quizKey, createdAt: Date.now(), questions: quiz.questions })
      setStatus('idle')
    } catch (e) {
      setError((e as Error).message)
      setStatus('error')
    }
  }

  const questions = stored?.questions ?? []
  const answered = Object.keys(answers).length
  const correct = questions.filter((q, i) => answers[i] === q.answer_index).length
  const finished = questions.length > 0 && answered === questions.length

  useEffect(() => {
    if (finished && stored && (stored.best ?? -1) < correct) {
      db.quizzes.update(quizKey, { best: correct })
    }
  }, [finished, correct, stored, quizKey])

  const modelLabel = AI_MODELS.find((m) => m.id === model)?.label ?? model

  return (
    <div className="quiz-overlay" role="dialog" aria-label="理解測驗">
      <header className="reader-header">
        <button className="icon-btn" onClick={onClose} aria-label="關閉測驗">
          ✕
        </button>
        <div className="reader-title">
          <span className="reader-book">理解測驗</span>
          <span className="reader-chapter">{chapter.title}</span>
        </div>
        <span className="quiz-score">{questions.length ? `${correct}/${questions.length}` : ''}</span>
      </header>

      <div className="quiz-body">
        {!apiKey && (
          <div className="empty">
            <p className="empty-title">理解測驗要用 AI</p>
            <p>
              請到 <a href="#/settings" onClick={onClose}>設定 → AI</a> 填入 API key。
            </p>
          </div>
        )}

        {apiKey && !questions.length && status !== 'loading' && (
          <div className="empty">
            <p className="empty-title">讀完這章了嗎？</p>
            <p>AI 會根據這章的內容出 5 題選擇題，檢查你是不是真的讀懂了。</p>
            <p className="muted small">
              使用 {modelLabel}，這章大約花費 US${estimateUsd(chapter, model).toFixed(3)}。題目會存起來，之後重看不用再付費。
            </p>
            <button className="btn primary" onClick={generate}>
              產生題目
            </button>
          </div>
        )}

        {status === 'loading' && (
          <div className="empty">
            <p className="empty-title">AI 出題中…</p>
            <p className="muted">大約需要半分鐘。</p>
          </div>
        )}
        {status === 'error' && <p className="notice error">{error}</p>}

        {status !== 'loading' &&
          questions.map((q, i) => {
            const picked = answers[i]
            const done = picked !== undefined
            return (
              <section key={i} className="quiz-q">
                <p className="quiz-question" lang="en">
                  <b>{i + 1}.</b> {q.question}
                </p>
                <ol className="quiz-options" lang="en">
                  {q.options.map((opt, j) => {
                    let cls = 'quiz-opt'
                    if (done && j === q.answer_index) cls += ' right'
                    else if (done && j === picked) cls += ' wrong'
                    return (
                      <li key={j}>
                        <button
                          className={cls}
                          disabled={done}
                          onClick={() => setAnswers((a) => ({ ...a, [i]: j }))}
                        >
                          <span className="opt-letter">{'ABCD'[j]}</span>
                          {opt}
                        </button>
                      </li>
                    )
                  })}
                </ol>
                {done && (
                  <div className="quiz-explain">
                    <p>
                      {picked === q.answer_index ? '✅ 答對了！' : `❌ 正確答案是 ${'ABCD'[q.answer_index]}。`}
                      {q.explanation_zh}
                    </p>
                    {q.quote && (
                      <blockquote className="context" lang="en">
                        {q.quote}
                      </blockquote>
                    )}
                  </div>
                )}
              </section>
            )
          })}

        {finished && (
          <div className="quiz-summary">
            <p className="empty-title">
              {correct} / {questions.length} 題答對
              {correct === questions.length ? ' 🎉' : ''}
            </p>
            {stored?.best !== undefined && <p className="muted small">最佳成績 {stored.best} 題</p>}
            <div className="row-actions center">
              <button className="btn" onClick={() => setAnswers({})}>
                再做一次
              </button>
              <button className="btn" onClick={generate}>
                換一組新題目
              </button>
              <button className="btn primary" onClick={onClose}>
                回到書本
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
