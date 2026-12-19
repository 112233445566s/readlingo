// Export / import everything as one JSON file, for moving between devices.
import { db, type Book, type BookContent, type KnownWord, type Word } from './db'

interface BackupFile {
  app: 'readlingo'
  version: 1
  exportedAt: string
  books: Book[]
  contents: BookContent[]
  words: Word[]
  known: KnownWord[]
  settings: string | null
}

export async function exportBackup(includeBooks: boolean): Promise<Blob> {
  const data: BackupFile = {
    app: 'readlingo',
    version: 1,
    exportedAt: new Date().toISOString(),
    books: await db.books.toArray(),
    contents: includeBooks ? await db.contents.toArray() : [],
    words: await db.words.toArray(),
    known: await db.known.toArray(),
    settings: localStorage.getItem('readlingo.settings'),
  }
  if (!includeBooks) data.books = []
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

const toDate = (v: unknown) => (v ? new Date(v as string) : v)

/** Replace word data (and books, if the file has them) with the backup's contents. */
export async function importBackup(file: File): Promise<{ words: number; books: number }> {
  const data = JSON.parse(await file.text()) as BackupFile
  if (data.app !== 'readlingo') throw new Error('這不是 readlingo 的備份檔')
  const words = data.words.map((w) => ({
    ...w,
    card: { ...w.card, due: toDate(w.card.due), last_review: toDate(w.card.last_review) },
  })) as Word[]
  await db.transaction('rw', [db.books, db.contents, db.words, db.known], async () => {
    await db.words.clear()
    await db.known.clear()
    await db.words.bulkPut(words)
    await db.known.bulkPut(data.known)
    if (data.books.length && data.contents.length) {
      await db.books.clear()
      await db.contents.clear()
      await db.books.bulkPut(data.books)
      await db.contents.bulkPut(data.contents)
    }
  })
  if (data.settings) localStorage.setItem('readlingo.settings', data.settings)
  return { words: words.length, books: data.contents.length ? data.books.length : 0 }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
