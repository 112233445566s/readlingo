// Natural-sounding speech from the Kokoro model, generated on this device.
// Opt-in: the model is a large one-time download and needs WebGPU.
import { useSyncExternalStore } from 'react'
import { deleteModel } from './modelStore'
import type { WorkerRequest, WorkerResponse } from './tts.worker'

export const NATURAL_VOICES = [
  { id: 'af_heart', label: 'Heart（美式・女聲）' },
  { id: 'af_bella', label: 'Bella（美式・女聲）' },
  { id: 'am_michael', label: 'Michael（美式・男聲）' },
  { id: 'am_fenrir', label: 'Fenrir（美式・男聲）' },
  { id: 'bf_emma', label: 'Emma（英式・女聲）' },
  { id: 'bm_george', label: 'George（英式・男聲）' },
]

export interface NaturalState {
  enabled: boolean
  voice: string
  status: 'idle' | 'loading' | 'ready'
  /** Download progress, 0-100. */
  progress: number
  message: string
}

// Kept out of the main settings (and so out of backups): it depends on the device.
const STORE = 'readlingo.naturalVoice'
// Set while the model loads. If it is still there at startup, loading crashed the page.
const LOADING_FLAG = 'readlingo.naturalVoiceLoading'

let state: NaturalState = { enabled: false, voice: 'af_heart', status: 'idle', progress: 0, message: '' }
const listeners = new Set<() => void>()

function set(patch: Partial<NaturalState>) {
  state = { ...state, ...patch }
  localStorage.setItem(STORE, JSON.stringify({ enabled: state.enabled, voice: state.voice }))
  listeners.forEach((l) => l())
}

try {
  const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}')
  state.enabled = saved.enabled === true
  if (NATURAL_VOICES.some((v) => v.id === saved.voice)) state.voice = saved.voice
} catch {
  // Keep the defaults.
}
if (localStorage.getItem(LOADING_FLAG)) {
  localStorage.removeItem(LOADING_FLAG)
  set({ enabled: false, message: '上次載入自然語音時頁面當掉了，可能是記憶體不夠，所以先關閉。' })
}
// Closing the page mid-download is not a crash.
window.addEventListener('pagehide', () => localStorage.removeItem(LOADING_FLAG))

export const getNatural = () => state

export function useNatural(): NaturalState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export const setNaturalVoice = (voice: string) => set({ voice })

interface Pending {
  resolve: (url: string) => void
  reject: (e: Error) => void
}

let worker: Worker | null = null
let loading: Promise<void> | null = null
let nextId = 0
const pending = new Map<number, Pending>()

const post = (m: WorkerRequest) => worker!.postMessage(m)

function shutDown() {
  worker?.terminate()
  worker = null
  loading = null
  localStorage.removeItem(LOADING_FLAG)
  for (const p of pending.values()) p.reject(new Error('stopped'))
  pending.clear()
  clips.clear()
}

function ensureLoaded(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    set({ status: 'loading', progress: 0, message: '' })
    localStorage.setItem(LOADING_FLAG, '1')
    const fail = (message: string) => {
      shutDown()
      set({ status: 'idle' })
      reject(new Error(message))
    }
    worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = (e) => fail(e.message || '無法啟動語音程式')
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data
      if (m.type === 'progress') set({ progress: m.percent })
      else if (m.type === 'ready') {
        localStorage.removeItem(LOADING_FLAG)
        set({ status: 'ready', progress: 100 })
        resolve()
      } else if (m.type === 'load-error') fail(m.message)
      else {
        const p = pending.get(m.id)
        pending.delete(m.id)
        if (m.type === 'audio') p?.resolve(URL.createObjectURL(toWav(m.samples, m.rate)))
        else p?.reject(new Error(m.message))
      }
    }
    post({ type: 'load' })
  })
  return loading
}

/** Recent clips by voice, speed and text, so preparing ahead and repeating are instant. */
const clips = new Map<string, Promise<string>>()
const MAX_CLIPS = 12

/** Generate speech and return an audio URL. Loads the model first if needed. */
export function naturalClip(text: string, speed: number): Promise<string> {
  const key = `${state.voice}|${speed}|${text}`
  let clip = clips.get(key)
  if (clip) return clip
  const { voice } = state
  clip = ensureLoaded().then(
    () =>
      new Promise<string>((resolve, reject) => {
        const id = nextId++
        pending.set(id, { resolve, reject })
        post({ type: 'generate', id, text, voice, speed })
      }),
  )
  clips.set(key, clip)
  clip.catch(() => clips.delete(key))
  if (clips.size > MAX_CLIPS) {
    const [oldKey, old] = clips.entries().next().value!
    clips.delete(oldKey)
    old.then((url) => setTimeout(() => URL.revokeObjectURL(url), 60_000)).catch(() => {})
  }
  return clip
}

/** Download the model, check this device is fast enough, and switch it on. */
export async function enableNatural() {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    if (!(await gpu?.requestAdapter())) {
      set({ message: '這台裝置或瀏覽器不支援（需要 WebGPU）。電腦上請用最新版的 Chrome 或 Edge。' })
      return
    }
    await ensureLoaded()
    // The first run includes one-off setup, so time the second.
    await timeClip('This is a short warm-up sentence.')
    const ratio = await timeClip('Reading a good book is a quiet conversation with someone you have never met.')
    if (ratio > 0.9) {
      shutDown()
      set({ enabled: false, status: 'idle', message: '這台裝置的速度跟不上朗讀，所以沒有開啟，會繼續用系統語音。' })
      return
    }
    set({ enabled: true, message: '' })
  } catch (e) {
    set({ enabled: false, message: `自然語音載入失敗：${(e as Error).message}` })
  }
}

/** Time to generate a sentence, relative to how long it takes to play. */
async function timeClip(text: string): Promise<number> {
  const start = performance.now()
  const blob = await (await fetch(await naturalClip(text, 1))).blob()
  const seconds = (blob.size - 44) / 2 / 24000
  return (performance.now() - start) / 1000 / seconds
}

/** Switch it off and delete the downloaded model. */
export async function removeNatural() {
  shutDown()
  set({ enabled: false, status: 'idle', progress: 0, message: '' })
  await deleteModel()
}

function toWav(samples: Float32Array, rate: number): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true))
  return new Blob([view.buffer], { type: 'audio/wav' })
}
