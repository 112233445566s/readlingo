// Runs the Kokoro text-to-speech model off the main thread, so reading stays
// smooth while speech is being generated. Everything happens on the device.
import { env } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'
import { downloadModel, modelCache } from './modelStore'

export type WorkerRequest =
  | { type: 'load' }
  | { type: 'generate'; id: number; text: string; voice: string; speed: number }

export type WorkerResponse =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'load-error'; message: string }
  | { type: 'audio'; id: number; samples: Float32Array; rate: number }
  | { type: 'generate-error'; id: number; message: string }

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const send = (m: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

env.useCustomCache = true
env.customCache = modelCache

let tts: KokoroTTS | null = null
// The model handles one request at a time.
let chain: Promise<void> = Promise.resolve()

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data
  chain = chain.then(() => (msg.type === 'load' ? load() : generate(msg)))
}

async function load() {
  try {
    await downloadModel((percent) => send({ type: 'progress', percent }))
    tts = await KokoroTTS.from_pretrained(MODEL, {
      // On the CPU, speech takes longer to generate than to play, so WebGPU is required.
      device: 'webgpu',
      // Half precision would halve the download, but outputs broken audio (NaN).
      dtype: 'fp32',
    })
    send({ type: 'ready' })
  } catch (err) {
    send({ type: 'load-error', message: (err as Error).message })
  }
}

async function generate(msg: Extract<WorkerRequest, { type: 'generate' }>) {
  try {
    if (!tts) throw new Error('model not loaded')
    const parts: Float32Array[] = []
    let rate = 24000
    for (const text of splitLong(msg.text)) {
      const audio = await tts.generate(text, { voice: msg.voice as 'af_heart', speed: msg.speed })
      parts.push(audio.audio as Float32Array)
      rate = audio.sampling_rate
    }
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      samples.set(p, at)
      at += p.length
    }
    send({ type: 'audio', id: msg.id, samples, rate }, [samples.buffer])
  } catch (err) {
    send({ type: 'generate-error', id: msg.id, message: (err as Error).message })
  }
}

/** The model cuts off very long input, so break it at commas or, failing that, spaces. */
function splitLong(text: string, max = 300): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > max) {
    const head = rest.slice(0, max)
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '), head.lastIndexOf(' – ')) + 1
    if (cut < max / 3) cut = head.lastIndexOf(' ')
    if (cut <= 0) cut = max
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}
