import { useEffect, useRef, useState } from 'react'
import { loadAi, useAiConfig } from '../aiConfig'
import { canSpeak, speak } from '../speech'

/** Streams an AI translation of the selected passage. */
export default function TranslateSheet({
  passage,
  context,
  onClose,
}: {
  passage: string
  context: string
  onClose: () => void
}) {
  const { apiKey } = useAiConfig()
  const [text, setText] = useState('')
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [error, setError] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!apiKey || started.current) return
    started.current = true
    loadAi()
      .then((ai) => ai.translatePassage(passage, context, setText))
      .then(() => setStatus('done'))
      .catch((e: Error) => {
        setError(e.message)
        setStatus('error')
      })
  }, [apiKey, passage, context])

  return (
    <div className="sheet" role="dialog" aria-label="翻譯">
      <div className="sheet-grip" onClick={onClose} />
      <button className="sheet-close icon-btn" onClick={onClose} aria-label="關閉">
        ✕
      </button>
      <p className="translate-src" lang="en">
        {passage}
        {canSpeak() && (
          <button className="link-btn" onClick={() => speak(passage)} aria-label="朗讀原文">
            {' '}
            🔊
          </button>
        )}
      </p>
      {!apiKey ? (
        <p className="small muted">
          翻譯要用 AI。請到 <a href="#/settings">設定 → AI</a> 填入 API key。
        </p>
      ) : (
        <>
          {status === 'loading' && !text && <p className="muted small">AI 翻譯中…</p>}
          {text && <div className="translate-out">{text}</div>}
          {status === 'error' && <p className="notice error small">{error}</p>}
        </>
      )}
    </div>
  )
}
