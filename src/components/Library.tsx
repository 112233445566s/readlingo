import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Book } from '../db'
import { importFile } from '../importers'

export default function Library({ reviewCount }: { reviewCount: number }) {
  const books = useLiveQuery(() => db.books.orderBy('lastReadAt').reverse().toArray(), [])
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    setError(null)
    for (const file of Array.from(files)) {
      setBusy(`正在匯入《${file.name}》…`)
      try {
        const parsed = await importFile(file)
        await db.transaction('rw', db.books, db.contents, async () => {
          const now = Date.now()
          const id = await db.books.add({
            title: parsed.title,
            author: parsed.author,
            format: parsed.format,
            addedAt: now,
            chapterCount: parsed.chapters.length,
            chapter: 0,
            paragraph: 0,
            lastReadAt: now,
          })
          await db.contents.add({ bookId: id, chapters: parsed.chapters })
        })
      } catch (e) {
        setError(`《${file.name}》匯入失敗：${(e as Error).message}`)
      }
    }
    setBusy(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  async function remove(book: Book) {
    if (!confirm(`要刪除《${book.title}》嗎？閱讀進度會一起刪除，生字本不受影響。`)) return
    await db.transaction('rw', db.books, db.contents, async () => {
      await db.books.delete(book.id!)
      await db.contents.delete(book.id!)
    })
  }

  return (
    <div>
      <header className="page-header">
        <h1>書庫</h1>
        <button className="btn primary" onClick={() => inputRef.current?.click()} disabled={!!busy}>
          ＋ 匯入書
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".epub,.txt,application/epub+zip,text/plain"
          multiple
          hidden
          onChange={(e) => onFiles(e.target.files)}
        />
      </header>

      {reviewCount > 0 && (
        <a className="review-banner" href="#/review">
          今天有 <b>{reviewCount}</b> 個字要複習 →
        </a>
      )}
      {busy && <p className="notice">{busy}</p>}
      {error && <p className="notice error">{error}</p>}

      {books && books.length === 0 && !busy && (
        <div className="empty">
          <p className="empty-title">書庫還是空的</p>
          <p>按「匯入書」加入 EPUB 或 TXT 檔。</p>
          <p className="muted">
            沒有書嗎？可以到 Project Gutenberg（gutenberg.org）下載免費的英文經典，選「EPUB3」格式。
          </p>
        </div>
      )}

      <ul className="book-list">
        {books?.map((b) => {
          const pct = b.chapterCount ? Math.round((b.chapter / b.chapterCount) * 100) : 0
          return (
            <li key={b.id} className="book-item">
              <a href={`#/read/${b.id}`} className="book-link">
                <div className="book-cover" aria-hidden>
                  {b.title.slice(0, 1).toUpperCase()}
                </div>
                <div className="book-meta">
                  <div className="book-title">{b.title}</div>
                  {b.author && <div className="book-author">{b.author}</div>}
                  <div className="progress">
                    <div className="progress-bar" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="muted small">
                    第 {b.chapter + 1} / {b.chapterCount} 章
                  </div>
                </div>
              </a>
              <button className="icon-btn" aria-label="刪除" onClick={() => remove(b)}>
                ✕
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
