// Word list and spaced-repetition (FSRS) logic.
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Grade } from 'ts-fsrs'
import { db, localDay, type AiNote, type Word, type WordContext } from './db'
import type { LookupResult } from './dict'
import { getSettings } from './settings'

export const scheduler = fsrs(generatorParameters({ enable_fuzz: true, enable_short_term: true }))
export { Rating, State }
export type { Grade }

const MAX_CONTEXTS = 3

/** Save a looked-up word (or add a new example sentence to it). */
export async function saveLookup(result: LookupResult, context: WordContext | null) {
  const entry = result.entry
  if (!entry) return
  const key = result.headword
  await db.transaction('rw', db.words, db.known, async () => {
    // Looking a word up again means the user doesn't know it after all.
    await db.known.delete(key)
    const existing = await db.words.get(key)
    if (existing) {
      if (context && !existing.contexts.some((c) => c.sentence === context.sentence)) {
        existing.contexts = [context, ...existing.contexts].slice(0, MAX_CONTEXTS)
        await db.words.put(existing)
      }
      return
    }
    await db.words.put({
      word: key,
      phonetic: entry.phonetic,
      zh: entry.zh,
      addedAt: Date.now(),
      contexts: context ? [context] : [],
      card: createEmptyCard(new Date()),
    })
  })
}

/**
 * Attach an AI explanation to a word. If the word isn't in the list yet
 * (e.g. a phrase the dictionary doesn't have), add it with the AI's meaning.
 */
export async function saveAiNote(key: string, note: AiNote, context: WordContext | null) {
  await db.transaction('rw', db.words, db.known, async () => {
    await db.known.delete(key)
    const existing = await db.words.get(key)
    if (existing) {
      existing.ai = note
      if (context && !existing.contexts.some((c) => c.sentence === context.sentence)) {
        existing.contexts = [context, ...existing.contexts].slice(0, MAX_CONTEXTS)
      }
      await db.words.put(existing)
      return
    }
    await db.words.put({
      word: key,
      phonetic: '',
      zh: `${note.partOfSpeech} ${note.meaning}`.trim(),
      addedAt: Date.now(),
      contexts: context ? [context] : [],
      card: createEmptyCard(new Date()),
      ai: note,
    })
  })
}

/** "I actually know this": drop it from the word list and remember it as known. */
export async function markKnown(word: string) {
  await db.transaction('rw', db.words, db.known, async () => {
    await db.words.delete(word)
    await db.known.put({ word, markedAt: Date.now() })
  })
}

export async function unmarkKnown(word: string) {
  await db.known.delete(word)
}

export interface ReviewQueue {
  /** Cards to show now, in order. */
  cards: Word[]
  dueCount: number
  newCount: number
  /** Learning cards that come back later in this session. */
  laterCount: number
  nextLaterAt?: Date
}

/** Cards in (re)learning that are due within this window are shown early when nothing else is left. */
const LEARN_AHEAD_MS = 20 * 60 * 1000

export async function buildQueue(now = new Date()): Promise<ReviewQueue> {
  const all = await db.words.toArray()
  const today = localDay(now)
  const newLimit = getSettings().newPerDay
  const introducedToday = all.filter((w) => w.firstReviewDay === today).length
  const newAllowed = Math.max(0, newLimit - introducedToday)

  const due = all
    .filter((w) => w.card.state !== State.New && new Date(w.card.due) <= now)
    .sort((a, b) => +new Date(a.card.due) - +new Date(b.card.due))
  const fresh = all
    .filter((w) => w.card.state === State.New)
    .sort((a, b) => a.addedAt - b.addedAt)
    .slice(0, newAllowed)
  const later = all
    .filter(
      (w) =>
        (w.card.state === State.Learning || w.card.state === State.Relearning) &&
        new Date(w.card.due) > now,
    )
    .sort((a, b) => +new Date(a.card.due) - +new Date(b.card.due))

  // Interleave new cards among reviews so a session doesn't start with all new words.
  const cards: Word[] = []
  let i = 0
  let j = 0
  while (i < due.length || j < fresh.length) {
    if (i < due.length) cards.push(due[i++])
    if (i < due.length) cards.push(due[i++])
    if (j < fresh.length) cards.push(fresh[j++])
  }
  if (!cards.length) {
    const soon = later.filter((w) => +new Date(w.card.due) - +now <= LEARN_AHEAD_MS)
    cards.push(...soon)
  }
  const laterOnly = later.filter((w) => !cards.includes(w))
  return {
    cards,
    dueCount: due.length,
    newCount: fresh.length,
    laterCount: laterOnly.length,
    nextLaterAt: laterOnly[0] ? new Date(laterOnly[0].card.due) : undefined,
  }
}

/** Preview the next interval for each rating, for the answer buttons. */
export function previewIntervals(word: Word, now = new Date()): Record<Grade, string> {
  const preview = scheduler.repeat(word.card, now)
  const fmt = (d: Date) => formatInterval(+d - +now)
  return {
    [Rating.Again]: fmt(preview[Rating.Again].card.due),
    [Rating.Hard]: fmt(preview[Rating.Hard].card.due),
    [Rating.Good]: fmt(preview[Rating.Good].card.due),
    [Rating.Easy]: fmt(preview[Rating.Easy].card.due),
  } as Record<Grade, string>
}

export async function rate(word: Word, grade: Grade, now = new Date()) {
  const { card } = scheduler.next(word.card, now, grade)
  await db.words.update(word.word, {
    card,
    firstReviewDay: word.firstReviewDay ?? localDay(now),
  })
}

export function formatInterval(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000))
  if (min < 60) return `${min} 分鐘`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} 小時`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} 天`
  const m = Math.round(d / 30)
  if (m < 12) return `${m} 個月`
  return `${(d / 365).toFixed(1)} 年`
}

/**
 * Alternate between a plain word card and a fill-in-the-blank sentence card.
 * Sentence cards need a context where the word's surface form can be found.
 */
export function cardKind(word: Word): { kind: 'word' } | { kind: 'cloze'; context: WordContext } {
  const ctx = word.contexts.find((c) => findSurface(c) >= 0)
  if (!ctx || word.card.reps % 2 === 0) return { kind: 'word' }
  return { kind: 'cloze', context: ctx }
}

export function findSurface(c: WordContext): number {
  const re = new RegExp(`\\b${escapeRe(c.surface)}\\b`, 'i')
  const m = re.exec(c.sentence)
  return m ? m.index : -1
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
