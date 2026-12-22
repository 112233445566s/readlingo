import { useEffect, useRef, useState } from 'react'
import { download, exportBackup, importBackup } from '../backup'
import { localDay } from '../db'
import { prefetchAll } from '../dict'
import { updateSettings, useSettings, type Theme } from '../settings'
import { enableNatural, NATURAL_VOICES, removeNatural, setNaturalVoice, useNatural } from '../naturalVoice'
import { englishVoices, onVoicesChanged, speak } from '../speech'
import { Toggle } from './Reader'
import { AI_MODELS, getUsage, loadAi, setApiKey, setModel, useAiConfig, type AiModel } from '../aiConfig'

const VOCAB_LEVELS = [
  { size: 2000, label: '2,000 字（初級）' },
  { size: 3500, label: '3,500 字' },
  { size: 5000, label: '5,000 字（中級）' },
  { size: 8000, label: '8,000 字' },
  { size: 12000, label: '12,000 字（中高級）' },
  { size: 20000, label: '20,000 字（進階）' },
]

function NaturalVoiceSettings() {
  const n = useNatural()
  const loading = n.status === 'loading'
  return (
    <>
      <div className="row">
        <span>整句用自然語音</span>
        {n.enabled ? (
          <select className="select" value={n.voice} onChange={(e) => setNaturalVoice(e.target.value)}>
            {NATURAL_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        ) : (
          <button className="btn" disabled={loading} onClick={enableNatural}>
            {loading ? (n.progress < 100 ? `下載中 ${n.progress}%` : '準備中…') : '下載並開啟'}
          </button>
        )}
      </div>
      {n.message && <p className="notice small">{n.message}</p>}
      <p className="muted small">
        接近真人的 AI 語音，在你的裝置上產生，免費，內文不會傳出去。只需下載一次，約 330 MB，建議用 Wi-Fi，適合電腦使用。
        {n.enabled && (
          <>
            {' '}
            <button className="link-btn" onClick={removeNatural}>
              關閉並刪除下載檔
            </button>
          </>
        )}
      </p>
    </>
  )
}

function AiSettings() {
  const { apiKey, model } = useAiConfig()
  const [draft, setDraft] = useState(apiKey)
  const [show, setShow] = useState(false)
  const [test, setTest] = useState<string | null>(null)
  const usage = getUsage()

  async function save() {
    setApiKey(draft)
    setTest(null)
    if (!draft.trim()) return
    setTest('測試連線中…')
    try {
      const ai = await loadAi()
      await ai.testConnection()
      setTest('✓ 連線成功，可以使用 AI 功能了')
    } catch (e) {
      setTest('✗ ' + (e as Error).message)
    }
  }

  return (
    <section>
      <h2>AI（Claude）</h2>
      <p className="muted small">
        AI 解釋、整句翻譯和理解測驗需要你自己的 Claude API key，費用依用量計算，直接由你的 API 帳戶付費。到 Claude
        Console（platform.claude.com）登入後，在「API Keys」建立一組 key，再貼到下面。
      </p>
      <div className="row">
        <input
          className="search key-input"
          type={show ? 'text' : 'password'}
          placeholder="sk-ant-…"
          value={draft}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="btn" onClick={() => setShow(!show)}>
          {show ? '隱藏' : '顯示'}
        </button>
      </div>
      <div className="row-actions">
        <button className="btn primary" onClick={save} disabled={!draft.trim() && !apiKey}>
          儲存並測試
        </button>
        {apiKey && (
          <button
            className="btn danger"
            onClick={() => {
              setDraft('')
              setApiKey('')
              setTest(null)
            }}
          >
            移除 key
          </button>
        )}
      </div>
      {test && <p className="small">{test}</p>}
      <p className="muted small">
        🔒 key 只存在這個瀏覽器裡，只會傳送給 Anthropic，不會包含在匯出的備份檔裡。換裝置時要重新貼一次。
      </p>

      <div className="row">
        <span>模型</span>
        <select className="select" value={model} onChange={(e) => setModel(e.target.value as AiModel)}>
          {AI_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <p className="muted small">{AI_MODELS.find((m) => m.id === model)?.note}</p>
      <p className="small">
        本月估計花費：US${usage.usd.toFixed(3)}（{usage.calls} 次）
      </p>
    </section>
  )
}

export default function SettingsPage() {
  const s = useSettings()
  const [voices, setVoices] = useState(englishVoices)
  useEffect(() => onVoicesChanged(() => setVoices(englishVoices())), [])
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [dictProgress, setDictProgress] = useState<string | null>(null)

  async function doExport(includeBooks: boolean) {
    const blob = await exportBackup(includeBooks)
    download(blob, `readlingo-${includeBooks ? 'full' : 'words'}-${localDay()}.json`)
  }

  async function doImport(file: File | undefined) {
    if (!file) return
    if (!confirm('匯入會覆蓋目前的生字本（備份裡有書的話，書庫也會被覆蓋）。確定嗎？')) return
    try {
      const r = await importBackup(file)
      alert(`已匯入 ${r.words} 個字${r.books ? `、${r.books} 本書` : ''}。`)
      location.reload()
    } catch (e) {
      setMsg('匯入失敗：' + (e as Error).message)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  async function downloadDict() {
    setDictProgress('準備中…')
    try {
      await prefetchAll((d, t) => setDictProgress(`下載中 ${Math.round((d / t) * 100)}%`))
      setDictProgress('✓ 字典已存到這台裝置，可離線使用')
    } catch (e) {
      setDictProgress('下載失敗：' + (e as Error).message)
    }
  }

  return (
    <div className="settings">
      <header className="page-header">
        <h1>設定</h1>
      </header>

      <section>
        <h2>外觀</h2>
        <div className="row">
          <span>主題</span>
          <div className="seg">
            {(['system', 'light', 'dark'] as Theme[]).map((t) => (
              <button key={t} className={s.theme === t ? 'on' : ''} onClick={() => updateSettings({ theme: t })}>
                {{ system: '跟隨系統', light: '淺色', dark: '深色' }[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span>閱讀字體大小</span>
          <input
            type="range"
            min={14}
            max={32}
            value={s.fontSize}
            onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })}
          />
          <span className="value">{s.fontSize}</span>
        </div>
        <div className="row">
          <span>行距</span>
          <input
            type="range"
            min={1.3}
            max={2.4}
            step={0.1}
            value={s.lineHeight}
            onChange={(e) => updateSettings({ lineHeight: Number(e.target.value) })}
          />
          <span className="value">{s.lineHeight.toFixed(1)}</span>
        </div>
        <p className="preview" style={{ fontSize: s.fontSize, lineHeight: s.lineHeight }} lang="en">
          It was the best of times, it was the worst of times.
        </p>
      </section>

      <section>
        <h2>難字標示</h2>
        <div className="row">
          <span>標示難字（虛線底線）</span>
          <Toggle on={s.highlightHard} onChange={(v) => updateSettings({ highlightHard: v })} />
        </div>
        <div className="row">
          <span>標示生字本裡的字（淡藍底色）</span>
          <Toggle on={s.highlightLearning} onChange={(v) => updateSettings({ highlightLearning: v })} />
        </div>
        <div className="row">
          <span>難字上方顯示中文</span>
          <Toggle on={s.showGloss} onChange={(v) => updateSettings({ showGloss: v })} />
        </div>
        <div className="row">
          <span>章節開頭顯示讀前生字</span>
          <Toggle on={s.showPreview} onChange={(v) => updateSettings({ showPreview: v })} />
        </div>
        <div className="row">
          <span>我的字彙量</span>
          <select
            className="select"
            value={s.vocabSize}
            onChange={(e) => updateSettings({ vocabSize: Number(e.target.value) })}
          >
            {VOCAB_LEVELS.map((l) => (
              <option key={l.size} value={l.size}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small">
          比這個字彙量更少見的字會被標成難字。在查字卡片按「我其實認識」的字不會再被標示，所以越用會越準。如果標太多，就把字彙量調高。
        </p>
      </section>

      <section>
        <h2>朗讀</h2>
        <div className="row">
          <span>單字播放真人錄音</span>
          <Toggle on={s.humanWords} onChange={(v) => updateSettings({ humanWords: v })} />
        </div>
        <p className="muted small">
          錄音來自 Wikimedia Commons，播放時會把那個字傳給它查詢。沒有錄音的字會改用下面的聲音。
        </p>
        <NaturalVoiceSettings />
        <div className="row">
          <span>系統聲音（備用）</span>
          <select className="select" value={s.ttsVoice} onChange={(e) => updateSettings({ ttsVoice: e.target.value })}>
            <option value="">自動選擇</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <span>語速</span>
          <input
            type="range"
            min={0.5}
            max={1.3}
            step={0.05}
            value={s.ttsRate}
            onChange={(e) => updateSettings({ ttsRate: Number(e.target.value) })}
          />
          <span className="value">{s.ttsRate.toFixed(2)}</span>
        </div>
        <div className="row">
          <span>跟讀停頓</span>
          <input
            type="range"
            min={0.8}
            max={2.5}
            step={0.1}
            value={s.shadowPause}
            onChange={(e) => updateSettings({ shadowPause: Number(e.target.value) })}
          />
          <span className="value">{s.shadowPause.toFixed(1)}×</span>
        </div>
        <p className="muted small">跟讀模式每讀完一句，會停「句子長度 × 這個倍數」的時間讓你跟著唸。</p>
        <button className="btn" onClick={() => speak('Reading a good book is a quiet conversation with someone you have never met.')}>
          🔊 試聽
        </button>
      </section>

      <section>
        <h2>AI 功能</h2>
        <div className="row">
          <span>啟用 AI 功能</span>
          <Toggle on={s.aiEnabled} onChange={(v) => updateSettings({ aiEnabled: v })} />
        </div>
        <p className="muted small">
          AI 解釋、整句翻譯和理解測驗需要你自己的 Claude API key（另外付費）。不開啟的話，這些按鈕都不會出現，也不會產生任何費用。
        </p>
      </section>
      {s.aiEnabled && <AiSettings />}

      <section>
        <h2>複習</h2>
        <div className="row">
          <span>每天新字上限</span>
          <div className="stepper">
            <button onClick={() => updateSettings({ newPerDay: Math.max(0, s.newPerDay - 5) })}>−</button>
            <span>{s.newPerDay}</span>
            <button onClick={() => updateSettings({ newPerDay: Math.min(200, s.newPerDay + 5) })}>＋</button>
          </div>
        </div>
        <p className="muted small">複習中的字不設上限。演算法採用 FSRS。</p>
      </section>

      <section>
        <h2>備份</h2>
        <p className="muted small">所有資料都只存在這個瀏覽器裡。換裝置或清除瀏覽器資料之前，請先匯出備份。</p>
        <div className="row-actions">
          <button className="btn" onClick={() => doExport(false)}>
            匯出生字本
          </button>
          <button className="btn" onClick={() => doExport(true)}>
            匯出全部（含書）
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            匯入備份
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => doImport(e.target.files?.[0])}
          />
        </div>
        {msg && <p className="notice error">{msg}</p>}
      </section>

      <section>
        <h2>離線字典</h2>
        <p className="muted small">平常查到哪個字才下載那一部分。想在沒網路時也能查字，可以一次下載整本字典（約 6 MB）。</p>
        <button className="btn" onClick={downloadDict} disabled={!!dictProgress && dictProgress.startsWith('下載中')}>
          下載完整字典
        </button>
        {dictProgress && <p className="small">{dictProgress}</p>}
      </section>

      <section>
        <h2>關於</h2>
        <p className="muted small">
          字典資料來自 ECDICT（MIT 授權），已轉為繁體中文。真人錄音來自{' '}
          <a href="https://commons.wikimedia.org/" target="_blank" rel="noreferrer">
            Wikimedia Commons
          </a>{' '}
          的志願錄音者，授權以各錄音頁面為準。自然語音使用 Kokoro-82M（Apache 2.0）。
        </p>
      </section>
    </div>
  )
}
