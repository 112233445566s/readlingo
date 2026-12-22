import { useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'

export interface Settings {
  theme: Theme
  fontSize: number
  lineHeight: number
  newPerDay: number
  fontFamily: 'serif' | 'sans'
  /** Estimated vocabulary size: words rarer than this rank are marked as difficult. */
  vocabSize: number
  highlightHard: boolean
  highlightLearning: boolean
  /** Show a short Chinese gloss above difficult words. */
  showGloss: boolean
  /** Show the pre-reading word list at the start of each chapter. */
  showPreview: boolean
  /** Play words with recordings by real people when there is one. */
  humanWords: boolean
  /** Name of the chosen English voice ('' = automatic). */
  ttsVoice: string
  ttsRate: number
  /** Shadowing: pause after each sentence = sentence duration × this factor. */
  shadowPause: number
  /** Show AI features (explanations, translation, quizzes). Off by default. */
  aiEnabled: boolean
}

const DEFAULTS: Settings = {
  theme: 'system',
  fontSize: 19,
  lineHeight: 1.7,
  newPerDay: 20,
  fontFamily: 'serif',
  vocabSize: 5000,
  highlightHard: true,
  highlightLearning: true,
  showGloss: true,
  showPreview: true,
  humanWords: true,
  ttsVoice: '',
  ttsRate: 0.9,
  shadowPause: 1.3,
  aiEnabled: false,
}

const KEY = 'readlingo.settings'
let current: Settings = load()
const listeners = new Set<() => void>()

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function getSettings(): Settings {
  return current
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  applyTheme()
  listeners.forEach((l) => l())
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

const media = window.matchMedia('(prefers-color-scheme: dark)')

export function applyTheme() {
  const dark = current.theme === 'dark' || (current.theme === 'system' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#1b1a18' : '#faf7f2')
}

media.addEventListener('change', applyTheme)
