// Text-to-speech via the browser's built-in speech synthesis.
import { getSettings } from './settings'

let voicesCache: SpeechSynthesisVoice[] = []
const voiceListeners = new Set<() => void>()

export const canSpeak = () => 'speechSynthesis' in window

function refreshVoices() {
  voicesCache = (window.speechSynthesis?.getVoices() ?? []).filter((v) =>
    v.lang.toLowerCase().startsWith('en'),
  )
  voiceListeners.forEach((l) => l())
}

if (canSpeak()) {
  refreshVoices()
  window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices)
}

/** English voices available on this device. */
export function englishVoices(): SpeechSynthesisVoice[] {
  if (!voicesCache.length) refreshVoices()
  return voicesCache
}

export function onVoicesChanged(l: () => void) {
  voiceListeners.add(l)
  return () => {
    voiceListeners.delete(l)
  }
}

function bestVoice(): SpeechSynthesisVoice | null {
  const en = englishVoices()
  const chosen = getSettings().ttsVoice
  if (chosen) {
    const v = en.find((x) => x.name === chosen)
    if (v) return v
  }
  const prefer = (re: RegExp) => en.find((v) => re.test(v.name))
  return (
    prefer(/natural|neural|premium|enhanced/i) ??
    en.find((v) => v.lang === 'en-US' && /google|samantha|aria|jenny/i.test(v.name)) ??
    en.find((v) => v.lang === 'en-US') ??
    en[0] ??
    null
  )
}

export interface SpeakOptions {
  rate?: number
  onStart?: () => void
  onEnd?: () => void
  /** Speech failed (no voice, engine error). Not called when we cancel it ourselves. */
  onError?: () => void
}

/** Speak text, cancelling anything already speaking. */
export function speak(text: string, opts: SpeakOptions = {}) {
  if (!canSpeak()) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  const voice = bestVoice()
  u.lang = voice?.lang ?? 'en-US'
  try {
    if (voice) u.voice = voice
  } catch {
    // An unusable voice object must not break the app; fall back to the default voice.
  }
  u.rate = opts.rate ?? getSettings().ttsRate
  if (opts.onStart) u.onstart = opts.onStart
  let failed = false
  u.onerror = (e) => {
    // "interrupted"/"canceled" mean we stopped it on purpose.
    if (e.error === 'interrupted' || e.error === 'canceled') return
    failed = true
    opts.onError?.()
  }
  u.onend = () => {
    if (!failed) opts.onEnd?.()
  }
  synth.speak(u)
  // Keep a reference: Chrome can garbage-collect the utterance and drop onend.
  ;(window as unknown as { __utterance?: SpeechSynthesisUtterance }).__utterance = u
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel()
}
