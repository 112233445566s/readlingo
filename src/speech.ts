// Everything the app says out loud: recordings, the natural voice, or the system voice.
import { getNatural, naturalClip } from './naturalVoice'
import { findRecording, mayHaveRecording, type Recording } from './recordings'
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
  /** A recording by a real person is being played. */
  onRecording?: (r: Recording) => void
}

const player = new Audio()
/** Bumped by every speak/stop, so late results of an earlier request are ignored. */
let session = 0

/**
 * Speak text, cancelling anything already speaking. Words use a recording by
 * a real person if there is one; otherwise the natural voice if it is
 * switched on; otherwise the system voice.
 */
export function speak(text: string, opts: SpeakOptions = {}) {
  stopSpeaking()
  const my = session
  const rate = opts.rate ?? getSettings().ttsRate
  const tryRecording = getSettings().humanWords && mayHaveRecording(text)
  if (!tryRecording && !getNatural().enabled) {
    speakWithSystem(text, rate, opts)
    return
  }
  unlockAudio()
  void (async () => {
    if (tryRecording) {
      const r = await findRecording(text).catch(() => null)
      if (my !== session) return
      if (r) {
        const ok = await playUrl(r.url, my, opts)
        if (my !== session) return
        if (ok) {
          opts.onRecording?.(r)
          return
        }
      }
    }
    if (getNatural().enabled) {
      const url = await naturalClip(text, rate).catch(() => null)
      if (my !== session) return
      if (url && (await playUrl(url, my, opts))) return
      if (my !== session) return
    }
    speakWithSystem(text, rate, opts)
  })()
}

/** Generate upcoming sentences ahead of time, so reading aloud has no gaps. */
export function prepareSpeech(text: string) {
  if (getNatural().enabled) naturalClip(text, getSettings().ttsRate).catch(() => {})
}

/** Play a clip. Resolves to false if it can't be played. */
async function playUrl(url: string, my: number, opts: SpeakOptions): Promise<boolean> {
  player.onended = () => {
    if (my === session) opts.onEnd?.()
  }
  player.src = url
  try {
    await player.play()
    if (my === session) opts.onStart?.()
    return true
  } catch {
    player.onended = null
    return false
  }
}

let unlocked = false
/**
 * Phones only allow sound that starts from a tap. Ours may start a moment
 * later (after a download), so use the tap to start silence on both engines.
 */
function unlockAudio() {
  if (unlocked) return
  unlocked = true
  player.src = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=='
  player.play().catch(() => {})
  if (canSpeak()) {
    const silent = new SpeechSynthesisUtterance(' ')
    silent.volume = 0
    window.speechSynthesis.speak(silent)
  }
}

function speakWithSystem(text: string, rate: number, opts: SpeakOptions) {
  if (!canSpeak()) {
    opts.onError?.()
    return
  }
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
  u.rate = rate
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
  session++
  player.onended = null
  player.pause()
  if (canSpeak()) window.speechSynthesis.cancel()
}
