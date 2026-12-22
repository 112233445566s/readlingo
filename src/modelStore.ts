// Downloads the voice model in parts and keeps them on the device. Browsers
// can fail to cache one 326 MB file; parts also allow resuming a download.
const REVISION = '1939ad2a8e416c0acfeecc08a694d14ef25f2231'
const SOURCE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${REVISION}/onnx/model.onnx`
const SIZE = 325_532_232
const PART = 16 * 1024 * 1024
const PARTS = Math.ceil(SIZE / PART)

const MODEL_CACHE = 'kokoro-model'
const FILES_CACHE = 'transformers-cache'

const partKey = (i: number) => `${SOURCE}?part=${i}`
const partSize = (i: number) => Math.min(PART, SIZE - i * PART)

/** Fetch the parts that aren't on the device yet. */
export async function downloadModel(onProgress: (percent: number) => void) {
  const cache = await caches.open(MODEL_CACHE)
  const have = new Set((await cache.keys()).map((r) => r.url))
  const todo = Array.from({ length: PARTS }, (_, i) => i).filter((i) => !have.has(partKey(i)))
  let loaded = SIZE - todo.reduce((n, i) => n + partSize(i), 0)
  onProgress(Math.floor((loaded / SIZE) * 100))
  const worker = async () => {
    for (let i = todo.shift(); i !== undefined; i = todo.shift()) {
      const start = i * PART
      const res = await fetch(SOURCE, { headers: { Range: `bytes=${start}-${start + partSize(i) - 1}` } })
      if (res.status !== 206) throw new Error(`下載失敗（${res.status}）`)
      const data = await res.arrayBuffer()
      if (data.byteLength !== partSize(i)) throw new Error('下載不完整，請再試一次')
      await cache.put(partKey(i), new Response(data))
      loaded += data.byteLength
      onProgress(Math.floor((loaded / SIZE) * 100))
    }
  }
  await Promise.all([worker(), worker(), worker()])
}

/** The cache interface transformers.js expects: serves the model from our parts. */
export const modelCache = {
  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const url = String(request instanceof Request ? request.url : request)
    if (!url.endsWith('/onnx/model.onnx')) return (await caches.open(FILES_CACHE)).match(request)
    const cache = await caches.open(MODEL_CACHE)
    let i = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (i === PARTS) return controller.close()
        const part = await cache.match(partKey(i++))
        if (!part) return controller.error(new Error('model part missing'))
        controller.enqueue(new Uint8Array(await part.arrayBuffer()))
      },
    })
    return new Response(body, { headers: { 'content-length': String(SIZE) } })
  },
  async put(request: RequestInfo | URL, response: Response) {
    await (await caches.open(FILES_CACHE)).put(request, response)
  },
}

export const deleteModel = () =>
  Promise.all([MODEL_CACHE, FILES_CACHE, 'kokoro-voices', 'natural-voice-code'].map((c) => caches.delete(c)))
