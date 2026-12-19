import { useState } from 'react'
import type { DictEntry } from '../dict'
import { canSpeak, speak } from '../speech'
import { markKnown } from '../words'
import type { LookupState } from './Reader'

export default function LookupSheet({ state, onClose }: { state: LookupState; onClose: () => void }) {
  const [showEn, setShowEn] = useState(false)
  const [known, setKnown] = useState(false)
  const { result, loading, surface } = state
  const entry = result?.entry

  async function onKnown() {
    if (!result) return
    await markKnown(result.headword)
    setKnown(true)
    setTimeout(onClose, 700)
  }

  return (
    <div className="sheet" role="dialog" aria-label="字典">
      <div className="sheet-grip" onClick={onClose} />
      <button className="sheet-close icon-btn" onClick={onClose} aria-label="關閉">
        ✕
      </button>
      {loading && <p className="muted">查詢中…</p>}

      {!loading && !entry && (
        <div>
          <div className="sheet-word">{surface}</div>
          <p className="muted">
            {surface.includes(' ')
              ? '字典裡沒有這個片語。之後接上 AI 就能解釋任意片語。'
              : '字典裡查不到這個字，可能是專有名詞或拼字變體。'}
          </p>
        </div>
      )}

      {!loading && entry && result && (
        <div>
          <div className="sheet-head">
            <div>
              <div className="sheet-word">
                {entry.word}
                {result.headword !== result.query && (
                  <span className="sheet-form">（{result.query} 的原形）</span>
                )}
              </div>
              {entry.phonetic && <div className="phonetic">/{entry.phonetic}/</div>}
            </div>
            {canSpeak() && (
              <button className="speak-btn" onClick={() => speak(entry.word)} aria-label="發音">
                🔊
              </button>
            )}
          </div>

          <Definition entry={entry} />
          {entry.tags.length > 0 && <Tags tags={entry.tags} />}

          {result.formEntry && (
            <div className="form-entry">
              <div className="small muted">「{result.formEntry.word}」本身也有：</div>
              <Definition entry={result.formEntry} />
            </div>
          )}

          {entry.en && (
            <div className="en-def">
              <button className="link-btn" onClick={() => setShowEn(!showEn)}>
                {showEn ? '收起英英解釋 ▴' : '英英解釋 ▾'}
              </button>
              {showEn && <pre className="def en">{entry.en}</pre>}
            </div>
          )}

          {state.context?.sentence && canSpeak() && (
            <button className="link-btn" onClick={() => speak(state.context!.sentence)}>
              🔊 朗讀整句
            </button>
          )}

          <div className="sheet-actions">
            <span className="small muted">{known ? '✓ 已標記為認識' : '✓ 已加入生字本'}</span>
            {!known && (
              <button className="btn" onClick={onKnown}>
                我其實認識
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Definition({ entry }: { entry: DictEntry }) {
  return (
    <ul className="def">
      {entry.zh
        .split('\n')
        .filter(Boolean)
        .map((line, i) => (
          <li key={i}>{line}</li>
        ))}
    </ul>
  )
}

const TAG_NAMES: Record<string, string> = {
  zk: '中考',
  gk: '高考',
  cet4: '四級',
  cet6: '六級',
  ky: '考研',
  toefl: '托福',
  ielts: '雅思',
  gre: 'GRE',
}

function Tags({ tags }: { tags: string[] }) {
  const shown = tags.filter((t) => TAG_NAMES[t])
  if (!shown.length) return null
  return (
    <div className="tags">
      {shown.map((t) => (
        <span key={t} className="tag">
          {TAG_NAMES[t]}
        </span>
      ))}
    </div>
  )
}
