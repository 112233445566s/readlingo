import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { splitSentences } from '../difficulty'
import { useNatural } from '../naturalVoice'
import { canSpeak, englishVoices, prepareSpeech, speak, stopSpeaking } from '../speech'
import { updateSettings, useSettings } from '../settings'

type Status = 'idle' | 'playing' | 'waiting' | 'paused' | 'ended' | 'error'
interface Pos {
  p: number
  s: number
}

const RATES = [0.6, 0.75, 0.9, 1.0, 1.15]

/** Event the reader fires to pause playback (e.g. when the user taps a word). */
export const PAUSE_EVENT = 'readaloud:pause'

/**
 * Read the chapter aloud sentence by sentence, highlighting the current one.
 * Shadowing mode pauses after each sentence so the reader can repeat it.
 */
export default function ReadAloudBar({
  articleRef,
  onClose,
}: {
  articleRef: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const settings = useSettings()
  const natural = useNatural()
  const [status, setStatus] = useState<Status>('idle')
  const [mode, setMode] = useState<'continuous' | 'shadow'>('continuous')
  const [waitMs, setWaitMs] = useState(0)
  const pos = useRef<Pos | null>(null)
  const token = useRef(0)
  const timer = useRef(0)
  const modeRef = useRef(mode)
  modeRef.current = mode
  const pauseFactor = useRef(settings.shadowPause)
  pauseFactor.current = settings.shadowPause

  const paragraphs = () =>
    Array.from(articleRef.current?.querySelectorAll<HTMLElement>('p[data-i]') ?? [])

  const sentenceRange = (p: Pos): Range | null => {
    const el = paragraphs()[p.p]
    const node = el?.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE) return null
    const sents = splitSentences(node.textContent ?? '')
    const s = sents[p.s]
    if (!s) return null
    const r = new Range()
    r.setStart(node, s.start)
    r.setEnd(node, s.end)
    return r
  }

  const sentenceCount = (p: number) => {
    const node = paragraphs()[p]?.firstChild
    return node ? splitSentences(node.textContent ?? '').length : 0
  }

  const highlight = (r: Range | null) => {
    if (!('highlights' in CSS)) return
    if (r) CSS.highlights.set('speaking', new Highlight(r))
    else CSS.highlights.delete('speaking')
  }

  const keepVisible = (r: Range) => {
    const rect = r.getBoundingClientRect()
    const bottomLimit = window.innerHeight - 150
    if (rect.top < 70 || rect.bottom > bottomLimit) {
      window.scrollBy({ top: rect.top - window.innerHeight / 3, behavior: 'smooth' })
    }
  }

  /** First sentence at or below the top of the screen. */
  const firstVisible = (): Pos | null => {
    const paras = paragraphs()
    for (let i = 0; i < paras.length; i++) {
      if (paras[i].getBoundingClientRect().bottom > 70) return { p: i, s: 0 }
    }
    return paras.length ? { p: 0, s: 0 } : null
  }

  const next = (p: Pos): Pos | null => {
    if (p.s + 1 < sentenceCount(p.p)) return { p: p.p, s: p.s + 1 }
    const total = paragraphs().length
    for (let i = p.p + 1; i < total; i++) if (sentenceCount(i) > 0) return { p: i, s: 0 }
    return null
  }

  const prev = (p: Pos): Pos => {
    if (p.s > 0) return { p: p.p, s: p.s - 1 }
    for (let i = p.p - 1; i >= 0; i--) {
      const n = sentenceCount(i)
      if (n > 0) return { p: i, s: n - 1 }
    }
    return p
  }

  const stop = useCallback(() => {
    token.current++
    clearTimeout(timer.current)
    stopSpeaking()
  }, [])

  const play = useCallback((p: Pos | null) => {
    stop()
    if (!p) {
      pos.current = null
      highlight(null)
      setStatus('ended')
      return
    }
    const range = sentenceRange(p)
    // Skip missing ranges and "sentences" with nothing to read (e.g. "↓", "* * *").
    if (!range || !/[a-z0-9]/i.test(range.toString())) {
      play(next(p))
      return
    }
    pos.current = p
    const my = ++token.current
    highlight(range)
    keepVisible(range)
    setStatus('playing')
    let startedAt = Date.now()
    let started = false
    speak(range.toString(), {
      onStart: () => {
        started = true
        startedAt = Date.now()
        const upcoming = next(p)
        const text = upcoming && sentenceRange(upcoming)?.toString()
        if (text && /[a-z0-9]/i.test(text)) prepareSpeech(text)
      },
      onError: () => {
        if (my !== token.current) return
        setStatus('error')
      },
      onEnd: () => {
        if (my !== token.current) return
        // Ending without ever starting means the device couldn't speak it.
        if (!started && Date.now() - startedAt < 150) {
          setStatus('error')
          return
        }
        const after = next(p)
        if (modeRef.current === 'shadow' && after) {
          const wait = Math.max(1500, (Date.now() - startedAt) * pauseFactor.current + 500)
          setWaitMs(wait)
          setStatus('waiting')
          timer.current = window.setTimeout(() => {
            if (my === token.current) play(after)
          }, wait)
        } else {
          play(after)
        }
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop])

  const pause = useCallback(() => {
    stop()
    setStatus((s) => (s === 'playing' || s === 'waiting' ? 'paused' : s))
  }, [stop])

  // Pause when the reader asks (word tapped), and clean up on close.
  useEffect(() => {
    window.addEventListener(PAUSE_EVENT, pause)
    return () => {
      window.removeEventListener(PAUSE_EVENT, pause)
      stop()
      highlight(null)
    }
  }, [pause, stop])

  // Start reading from the top of the screen as soon as the bar opens.
  useEffect(() => {
    play(firstVisible())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!canSpeak()) {
    return (
      <div className="aloud-bar">
        <span className="small">這個瀏覽器不支援朗讀。</span>
        <button className="icon-btn" onClick={onClose} aria-label="關閉朗讀">
          ✕
        </button>
      </div>
    )
  }

  const playing = status === 'playing' || status === 'waiting'
  const cycleRate = () => {
    const i = RATES.findIndex((r) => Math.abs(r - settings.ttsRate) < 0.01)
    updateSettings({ ttsRate: RATES[(i + 1) % RATES.length] })
  }

  return (
    <div className="aloud-bar" role="toolbar" aria-label="朗讀">
      {status === 'waiting' && (
        <div className="shadow-prompt">
          <span>換你說 🎙️</span>
          <div className="shadow-timer" key={`${pos.current?.p}-${pos.current?.s}`} style={{ animationDuration: `${waitMs}ms` }} />
        </div>
      )}
      {status === 'playing' && natural.enabled && natural.status === 'loading' && (
        <div className="shadow-prompt">正在準備自然語音…</div>
      )}
      {status === 'ended' && <div className="shadow-prompt">本章讀完了</div>}
      {status === 'error' && (
        <div className="shadow-prompt">
          {englishVoices().length
            ? '朗讀失敗，請再按一次播放。'
            : '這台裝置沒有英文語音。請到系統設定安裝英文語音後再試。'}
        </div>
      )}
      <div className="aloud-controls">
        <button className="seg-btn" onClick={() => setMode(mode === 'continuous' ? 'shadow' : 'continuous')}>
          {mode === 'continuous' ? '連續' : '跟讀'}
        </button>
        <button className="icon-btn" aria-label="上一句" onClick={() => pos.current && play(prev(pos.current))}>
          ⏮
        </button>
        {playing ? (
          <button className="play-btn" aria-label="暫停" onClick={pause}>
            ⏸
          </button>
        ) : (
          <button
            className="play-btn"
            aria-label="播放"
            onClick={() => play(status === 'ended' ? firstVisible() : (pos.current ?? firstVisible()))}
          >
            ▶
          </button>
        )}
        <button
          className="icon-btn"
          aria-label="下一句"
          onClick={() => pos.current && play(next(pos.current))}
        >
          ⏭
        </button>
        {mode === 'shadow' ? (
          <button className="seg-btn" onClick={() => pos.current && play(pos.current)}>
            重複
          </button>
        ) : (
          <button className="seg-btn" onClick={cycleRate} aria-label="語速">
            {settings.ttsRate}×
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="關閉朗讀">
          ✕
        </button>
      </div>
    </div>
  )
}
