import Dexie, { type Table } from 'dexie'
import type { Card } from 'ts-fsrs'

export interface Chapter {
  title: string
  paragraphs: string[]
}

/** Lightweight book record shown in the library. */
export interface Book {
  id?: number
  title: string
  author: string
  format: 'epub' | 'txt'
  addedAt: number
  chapterCount: number
  /** Reading position. */
  chapter: number
  paragraph: number
  lastReadAt: number
}

/** Full text, stored separately so listing books stays fast. */
export interface BookContent {
  bookId: number
  chapters: Chapter[]
}

export interface WordContext {
  /** The sentence the word was looked up in. */
  sentence: string
  /** The exact form that appeared in the sentence ("ran" for "run"). */
  surface: string
  bookTitle: string
}

export interface Word {
  /** Dictionary headword, lowercase (lemma for single words). */
  word: string
  phonetic: string
  zh: string
  addedAt: number
  contexts: WordContext[]
  card: Card
  /** Local date (YYYY-MM-DD) of the first review, used for the daily new-card limit. */
  firstReviewDay?: string
}

/** Words the user marked as already known. */
export interface KnownWord {
  word: string
  markedAt: number
}

class ReadlingoDB extends Dexie {
  books!: Table<Book, number>
  contents!: Table<BookContent, number>
  words!: Table<Word, string>
  known!: Table<KnownWord, string>

  constructor() {
    super('readlingo')
    this.version(1).stores({
      books: '++id, lastReadAt',
      contents: 'bookId',
      words: 'word, addedAt, card.due, firstReviewDay',
      known: 'word',
    })
  }
}

export const db = new ReadlingoDB()

export function localDay(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
