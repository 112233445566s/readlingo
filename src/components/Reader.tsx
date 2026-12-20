import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type WordContext } from '../db'
import { lookup, type LookupResult } from '../dict'
import { saveLookup } from '../words'
import { updateSettings, useSettings } from '../settings'
import LookupSheet from './LookupSheet'
import ReadAloudBar, { PAUSE_EVENT } from './ReadAloudBar'
import TranslateSheet from './TranslateSheet'
import QuizView from './QuizView'
import ChapterPreview from './ChapterPreview'
import { useWordMarks } from './useWordMarks'

export interface LookupState {
  loading: boolean
  surface: string
  result?: LookupResult
  context: WordContext | null
}

const WORD_CHAR = /[A-Za-z0-9'’À-ɏ-]/

export default function Reader({ bookId }: { bookId: number }) {
  const book = useLiveQuery(() => db.books.get(bookId), [bookId])
  const content = useLiveQuery(() => db.contents.get(bookId), [bookId])
  const settings = useSettings()
  const [chapter, setChapter] = useState<number | null>(null)
  const [lookupState, setLookupState] = useState<LookupState | null>(null)
  const [selection, setSelection] = useState<string>('')
  const [translateState, setTranslateState] = useState<{ passage: string; context: string } | null>(null)
  const [quizOpen, setQuizOpen] = useState(false)
  const [panel, setPanel] = useState<'none' | 'toc' | 'display'>('none')
  const articleRef = useRef<HTMLElement>(null)
  const restoreTo = useRef<number | null>(null)
  const lookupSeq = useRef(0)

  // Initial position from the saved progress.
  useEffect(() => {
    if (book && chapter === null) {
      setChapter(Math.min(book.chapter, Math.max(0, book.chapterCount - 1)))
      restoreTo.current = book.paragraph
    }
  }, [book, chapter])

  const chapters = content?.chapters ?? []
  const current = chapter !== null ? chapters[chapter] : undefined
  const [aloud, setAloud] = useState(false)
  const { hardCount, glosses, previewWords } = useWordMarks(articleRef, current, settings)

  // Scroll to the saved paragraph once the chapter is rendered.
  useLayoutEffect(() => {
    if (!current) return
    const target = restoreTo.current
    restoreTo.current = null
    if (target) {
      const el = articleRef.current?.querySelector<HTMLElement>(`[data-i="${target}"]`)
      if (el) {
        window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70)
        return
      }
    }
    window.scrollTo(0, 0)
  }, [current])

  // Save progress (chapter + first visible paragraph) while scrolling.
  useEffect(() => {
    if (chapter === null) return
    let timer = 0
    const save = () => {
      const paras = articleRef.current?.querySelectorAll<HTMLElement>('[data-i]')
      let idx = 0
      if (paras) {
        for (const p of Array.from(paras)) {
          if (p.getBoundingClientRect().bottom > 64) {
            idx = Number(p.dataset.i)
            break
          }
        }
      }
      db.books.update(bookId, { chapter, paragraph: idx, lastReadAt: Date.now() })
    }
    const onScroll = () => {
      clearTimeout(timer)
      timer = window.setTimeout(save, 400)
    }
    save()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('scroll', onScroll)
    }
  }, [chapter, bookId])

  // Track text selection for phrase lookup.
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !articleRef.current?.contains(sel.anchorNode)) {
        setSelection('')
        return
      }
      const text = sel.toString().trim()
      setSelection(text.length > 0 && text.length <= 2000 && /[a-z]/i.test(text) ? text : '')
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  const clearHighlight = () => {
    if ('highlights' in CSS) CSS.highlights.delete('lookup')
  }

  const runLookup = useCallback(
    async (surface: string, context: WordContext | null, range?: Range) => {
      clearHighlight()
      if (range && 'highlights' in CSS) CSS.highlights.set('lookup', new Highlight(range))
      const seq = ++lookupSeq.current
      setLookupState({ loading: true, surface, context })
      const result = await lookup(surface)
      if (seq !== lookupSeq.current) return
      setLookupState({ loading: false, surface, context, result })
      // Keep the looked-up word visible above the sheet.
      if (range) {
        requestAnimationFrame(() => {
          const sheet = document.querySelector<HTMLElement>('.sheet')
          if (!sheet) return
          // Use the final height, not the mid-animation position.
          const sheetTop = window.innerHeight - sheet.offsetHeight
          const wordBottom = range.getBoundingClientRect().bottom
          if (wordBottom > sheetTop - 16) window.scrollBy({ top: wordBottom - sheetTop + 48, behavior: 'smooth' })
        })
      }
      if (result.entry) await saveLookup(result, context)
    },
    [],
  )

  function closeLookup() {
    lookupSeq.current++
    setLookupState(null)
    clearHighlight()
  }

  function onArticleClick(e: React.MouseEvent) {
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    const hit = wordAtPoint(e.clientX, e.clientY)
    if (translateState) setTranslateState(null)
    if (!hit) {
      if (lookupState) closeLookup()
      return
    }
    window.dispatchEvent(new Event(PAUSE_EVENT))
    const para = hit.node.parentElement?.closest<HTMLElement>('[data-i]')
    const sentence = para ? sentenceAround(hit.node.textContent ?? '', hit.start, hit.end) : ''
    runLookup(
      hit.word,
      { sentence, surface: hit.word, bookTitle: book?.title ?? '' },
      hit.range,
    )
  }

  function lookupSelection() {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString().replace(/\s+/g, ' ').trim()
    const range = sel.getRangeAt(0).cloneRange()
    const node = range.startContainer
    let sentence = ''
    if (node.nodeType === Node.TEXT_NODE) {
      sentence = sentenceAround(node.textContent ?? '', range.startOffset, range.startOffset + text.length)
    }
    sel.removeAllRanges()
    setSelection('')
    runLookup(text, { sentence, surface: text, bookTitle: book?.title ?? '' }, range)
  }

  function translateSelection() {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString().replace(/\s+/g, ' ').trim()
    const para = sel.getRangeAt(0).startContainer.parentElement?.closest<HTMLElement>('[data-i]')
    sel.removeAllRanges()
    setSelection('')
    closeLookup()
    window.dispatchEvent(new Event(PAUSE_EVENT))
    setTranslateState({ passage: text, context: para?.textContent ?? '' })
  }

  function goChapter(i: number) {
    if (i < 0 || i >= chapters.length) return
    closeLookup()
    setTranslateState(null)
    setPanel('none')
    restoreTo.current = 0
    setChapter(i)
  }

  if (book === null || content === null) {
    return (
      <div className="reader-missing">
        <p>找不到這本書。</p>
        <a href="#/" className="btn">回書庫</a>
      </div>
    )
  }
  if (!book || !content || chapter === null || !current) {
    return <div className="loading">載入中…</div>
  }

  const readerStyle = {
    fontSize: settings.fontSize,
    // Glosses sit between the lines, so they need some minimum space.
    lineHeight: settings.showGloss ? Math.max(2, settings.lineHeight) : settings.lineHeight,
  }

  return (
    <div className={'reader font-' + settings.fontFamily}>
      <header className="reader-header">
        <a href="#/" className="icon-btn" aria-label="回書庫">
          ‹
        </a>
        <button className="reader-title" onClick={() => setPanel(panel === 'toc' ? 'none' : 'toc')}>
          <span className="reader-book">{book.title}</span>
          <span className="reader-chapter">{current.title} ▾</span>
        </button>
        <button
          className={'icon-btn' + (aloud ? ' on' : '')}
          aria-label="朗讀"
          onClick={() => setAloud(!aloud)}
        >
          🎧
        </button>
        <button
          className="icon-btn aa"
          aria-label="顯示設定"
          onClick={() => setPanel(panel === 'display' ? 'none' : 'display')}
        >
          Aa
        </button>
      </header>

      {panel === 'toc' && (
        <div className="panel toc" onClick={() => setPanel('none')}>
          <ol onClick={(e) => e.stopPropagation()}>
            {chapters.map((c, i) => (
              <li key={i}>
                <button className={i === chapter ? 'active' : ''} onClick={() => goChapter(i)}>
                  {c.title}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {panel === 'display' && (
        <div className="panel" onClick={() => setPanel('none')}>
          <div className="display-panel" onClick={(e) => e.stopPropagation()}>
            <Stepper
              label="字體大小"
              value={settings.fontSize}
              display={`${settings.fontSize}`}
              onChange={(v) => updateSettings({ fontSize: Math.min(32, Math.max(14, v)) })}
              step={1}
            />
            <Stepper
              label="行距"
              value={settings.lineHeight}
              display={settings.lineHeight.toFixed(1)}
              onChange={(v) =>
                updateSettings({ lineHeight: Math.round(Math.min(2.4, Math.max(1.3, v)) * 10) / 10 })
              }
              step={0.1}
            />
            <div className="row">
              <span>字型</span>
              <div className="seg">
                <button
                  className={settings.fontFamily === 'serif' ? 'on' : ''}
                  onClick={() => updateSettings({ fontFamily: 'serif' })}
                >
                  襯線
                </button>
                <button
                  className={settings.fontFamily === 'sans' ? 'on' : ''}
                  onClick={() => updateSettings({ fontFamily: 'sans' })}
                >
                  無襯線
                </button>
              </div>
            </div>
            <div className="row">
              <span>難字上方顯示中文</span>
              <Toggle on={settings.showGloss} onChange={(v) => updateSettings({ showGloss: v })} />
            </div>
            <div className="row">
              <span>標示難字{settings.highlightHard && hardCount ? `（本章 ${hardCount} 個）` : ''}</span>
              <Toggle
                on={settings.highlightHard}
                onChange={(v) => updateSettings({ highlightHard: v })}
              />
            </div>
            <div className="row">
              <span>標示生字本裡的字</span>
              <Toggle
                on={settings.highlightLearning}
                onChange={(v) => updateSettings({ highlightLearning: v })}
              />
            </div>
            <div className="row">
              <span>主題</span>
              <div className="seg">
                {(['system', 'light', 'dark'] as const).map((t) => (
                  <button
                    key={t}
                    className={settings.theme === t ? 'on' : ''}
                    onClick={() => updateSettings({ theme: t })}
                  >
                    {{ system: '跟隨系統', light: '淺色', dark: '深色' }[t]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <article ref={articleRef} className="reader-text" style={readerStyle} onClick={onArticleClick} lang="en">
        <h2 className="chapter-heading">{current.title}</h2>
        {settings.showPreview && <ChapterPreview key={chapter} words={previewWords} bookTitle={book.title} />}
        {current.paragraphs.map((p, i) => (
          <p key={i} data-i={i}>
            {p}
          </p>
        ))}
        <div className="gloss-layer" aria-hidden="true" lang="zh-Hant">
          {glosses.map((g, i) => (
            <span key={i} className="gloss" style={{ left: g.left, top: g.top }}>
              {g.text}
            </span>
          ))}
        </div>
        {settings.aiEnabled && current.paragraphs.join(' ').split(' ').length > 150 && (
          <button className="quiz-entry" onClick={() => setQuizOpen(true)}>
            🧠 讀完這章了？來做理解測驗
          </button>
        )}
        <div className="chapter-nav">
          {chapter > 0 && (
            <button className="btn" onClick={() => goChapter(chapter - 1)}>
              ‹ 上一章
            </button>
          )}
          {chapter < chapters.length - 1 ? (
            <button className="btn primary" onClick={() => goChapter(chapter + 1)}>
              下一章 ›
            </button>
          ) : (
            <p className="muted">全書完 🎉</p>
          )}
        </div>
      </article>

      {aloud && (
        <ReadAloudBar key={chapter} articleRef={articleRef} onClose={() => setAloud(false)} />
      )}

      {selection && (settings.aiEnabled || selection.length <= 80) && !lookupState && !translateState && (
        <div className={'selection-bar' + (aloud ? ' raised' : '')} onMouseDown={(e) => e.preventDefault()}>
          {selection.length <= 80 && (
            <button className="selection-btn" onClick={lookupSelection}>
              查詢「{selection.length > 18 ? selection.slice(0, 18) + '…' : selection}」
            </button>
          )}
          {settings.aiEnabled && selection.split(/\s+/).length >= 3 && (
            <button className="selection-btn alt" onClick={translateSelection}>
              🤖 翻譯
            </button>
          )}
        </div>
      )}

      {lookupState && (
        <LookupSheet
          key={lookupState.surface + '|' + (lookupState.context?.sentence ?? '')}
          state={lookupState}
          onClose={closeLookup}
        />
      )}

      {translateState && (
        <TranslateSheet
          key={translateState.passage}
          passage={translateState.passage}
          context={translateState.context}
          onClose={() => setTranslateState(null)}
        />
      )}

      {quizOpen && (
        <QuizView
          quizKey={`${bookId}:${chapter}`}
          chapter={current}
          onClose={() => setQuizOpen(false)}
        />
      )}
    </div>
  )
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} className={'toggle' + (on ? ' on' : '')} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

function Stepper(props: {
  label: string
  value: number
  display: string
  step: number
  onChange: (v: number) => void
}) {
  return (
    <div className="row">
      <span>{props.label}</span>
      <div className="stepper">
        <button onClick={() => props.onChange(props.value - props.step)}>−</button>
        <span>{props.display}</span>
        <button onClick={() => props.onChange(props.value + props.step)}>＋</button>
      </div>
    </div>
  )
}

interface WordHit {
  word: string
  node: Text
  start: number
  end: number
  range: Range
}

/** Find the word under a screen point, using the caret position APIs. */
function wordAtPoint(x: number, y: number): WordHit | null {
  let node: Node | null = null
  let offset = 0
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y)
    if (pos) {
      node = pos.offsetNode
      offset = pos.offset
    }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y)
    if (r) {
      node = r.startContainer
      offset = r.startOffset
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null
  const text = node.textContent ?? ''
  let start = offset
  let end = offset
  // The caret may sit just after the word; step back one character if needed.
  if (!WORD_CHAR.test(text[start] ?? '') && WORD_CHAR.test(text[start - 1] ?? '')) start = end = offset - 1
  if (!WORD_CHAR.test(text[start] ?? '')) return null
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--
  while (end < text.length && WORD_CHAR.test(text[end])) end++
  // Trim leading/trailing apostrophes and hyphens (quotes, dashes).
  while (start < end && /['’-]/.test(text[start])) start++
  while (end > start && /['’-]/.test(text[end - 1])) end--
  if (start >= end) return null

  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  // Make sure the click actually landed on the word, not on empty space nearby.
  const rects = Array.from(range.getClientRects())
  const pad = 4
  const inside = rects.some(
    (r) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad,
  )
  if (!inside) return null
  const word = text.slice(start, end)
  if (!/[a-z]/i.test(word)) return null
  return { word, node: node as Text, start, end, range }
}

/** Extract the sentence containing [start, end) from a paragraph. */
export function sentenceAround(text: string, start: number, end: number): string {
  const boundary = /[.!?…]["'”’)\]]*\s+/g
  let s = 0
  let e = text.length
  let m: RegExpExecArray | null
  while ((m = boundary.exec(text))) {
    const stop = m.index + m[0].length
    if (stop <= start) s = stop
    else if (m.index >= end) {
      e = m.index + m[0].trimEnd().length
      break
    }
  }
  let sentence = text.slice(s, e).trim()
  if (sentence.length > 320) {
    // Very long sentence: keep a window around the word.
    const rel = start - s
    const from = Math.max(0, rel - 150)
    sentence = (from > 0 ? '…' : '') + sentence.slice(from, from + 300).trim() + '…'
  }
  return sentence
}
