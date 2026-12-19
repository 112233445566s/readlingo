import { useRef, useState } from 'react'
import { download, exportBackup, importBackup } from '../backup'
import { localDay } from '../db'
import { prefetchAll } from '../dict'
import { updateSettings, useSettings, type Theme } from '../settings'

export default function SettingsPage() {
  const s = useSettings()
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
          readlingo 第一版。字典資料來自 ECDICT（MIT 授權），已轉為繁體中文。
        </p>
      </section>
    </div>
  )
}
