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
  /** AI explanation of the word in its context, if the user asked for one. */
  ai?: AiNote
}

export interface AiNote {
  meaning: string
  partOfSpeech: string
  explanation: string
  exampleEn: string
  exampleZh: string
}

/** Cached chapter quiz, so reopening it doesn't cost another API call. */
export interface StoredQuiz {
  /** `${bookId}:${chapter}` */
  key: string
  createdAt: number
  questions: {
    question: string
    options: string[]
    answer_index: number
    explanation_zh: string
    quote: string
  }[]
  /** Best score so far. */
  best?: number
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
  quizzes!: Table<StoredQuiz, string>

  constructor() {
    super('readlingo')
    this.version(1).stores({
      books: '++id, lastReadAt',
      contents: 'bookId',
      words: 'word, addedAt, card.due, firstReviewDay',
      known: 'word',
    })
    this.version(2).stores({
      quizzes: 'key',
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
