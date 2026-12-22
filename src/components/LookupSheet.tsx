import { useState } from 'react'
import type { Explanation } from '../ai'
import { loadAi, useAiConfig } from '../aiConfig'
import { normalize, type DictEntry } from '../dict'
import type { Recording } from '../recordings'
import { canSpeak, speak } from '../speech'
import { useSettings } from '../settings'
import { markKnown, saveAiNote } from '../words'
import type { LookupState } from './Reader'

export default function LookupSheet({ state, onClose }: { state: LookupState; onClose: () => void }) {
  const [showEn, setShowEn] = useState(false)
  const [known, setKnown] = useState(false)
  const [recording, setRecording] = useState<Recording | null>(null)
  const { aiEnabled } = useSettings()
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
              ? '字典裡沒有這個片語。'
              : '字典裡查不到這個字，可能是專有名詞或拼字變體。'}
            {aiEnabled && '可以請 AI 解釋。'}
          </p>
          {aiEnabled && <AiExplain state={state} saveKey={null} />}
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
              <button className="speak-btn" onClick={() => speak(entry.word, { onRecording: setRecording })} aria-label="發音">
                🔊
              </button>
            )}
          </div>

          {recording && (
            <a className="small muted recording-credit" href={recording.page} target="_blank" rel="noreferrer">
              真人錄音：{recording.credit}（Wikimedia Commons）
            </a>
          )}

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

          {aiEnabled && <AiExplain state={state} saveKey={result.headword} />}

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

/**
 * "Explain with AI": the word's meaning in this sentence, plus a translation of
 * the sentence. Runs only when tapped, since each call costs money.
 * saveKey: the word-list key when the dictionary knew the word; null means
 * use the AI's own headword (phrases the dictionary lacks).
 */
function AiExplain({ state, saveKey }: { state: LookupState; saveKey: string | null }) {
  const { apiKey } = useAiConfig()
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [exp, setExp] = useState<Explanation | null>(null)
  const [error, setError] = useState('')

  async function run() {
    setStatus('loading')
    try {
      const ai = await loadAi()
      const r = await ai.explainInContext(state.surface, state.context?.sentence ?? '', state.context?.bookTitle ?? '')
      setExp(r)
      setStatus('done')
      const key = saveKey ?? normalize(r.headword || state.surface)
      if (key) {
        await saveAiNote(
          key,
          {
            meaning: r.meaning_zh,
            partOfSpeech: r.part_of_speech,
            explanation: r.explanation_zh,
            exampleEn: r.example_en,
            exampleZh: r.example_zh,
          },
          state.context,
        )
      }
    } catch (e) {
      setError((e as Error).message)
      setStatus('error')
    }
  }

  if (!apiKey) {
    return (
      <p className="small muted ai-hint">
        🤖 想看這個字在句子裡的意思？到 <a href="#/settings">設定 → AI</a> 填入 API key 就能用 AI 解釋。
      </p>
    )
  }

  return (
    <div className="ai-box">
      {status === 'idle' && (
        <button className="btn ai-btn" onClick={run}>
          🤖 AI 解釋（在這句裡的意思）
        </button>
      )}
      {status === 'loading' && <p className="muted small">AI 思考中…</p>}
      {status === 'error' && (
        <p className="notice error small">
          {error}{' '}
          <button className="link-btn" onClick={run}>
            再試一次
          </button>
        </p>
      )}
      {status === 'done' && exp && (
        <div className="ai-result">
          <div className="ai-meaning">
            <b>{exp.headword}</b> <span className="muted">{exp.part_of_speech}</span>　{exp.meaning_zh}
          </div>
          <p>{exp.explanation_zh}</p>
          <p className="ai-example" lang="en">
            {exp.example_en}
            <br />
            <span className="muted">{exp.example_zh}</span>
          </p>
          {exp.sentence_zh && (
            <p className="ai-sentence">
              <span className="small muted">整句翻譯：</span>
              {exp.sentence_zh}
            </p>
          )}
          <div className="small muted">✓ 已存進生字本</div>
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
