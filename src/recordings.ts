// Pronunciations recorded by real people, from Wikimedia Commons. Looked up
// when played, then kept on the device so they work offline afterwards.

export interface Recording {
  url: string
  /** Who recorded it and under which licence, for the credit line. */
  credit: string
  page: string
}

const CACHE = 'recordings'
const API = 'https://commons.wikimedia.org/w/api.php'

/** File naming schemes used on Commons, best first. */
const titlesFor = (word: string) => [
  `File:En-us-${word}.ogg`,
  ...['Vealhurl', 'Wodencafe', 'Grendelkhan', 'Simplificationalizer', 'Back ache', 'Flame, not lame'].map(
    (speaker) => `File:LL-Q1860 (eng)-${speaker}-${word}.wav`,
  ),
  `File:En-uk-${word}.ogg`,
  `File:En-gb-${word}.ogg`,
  `File:En-au-${word}.ogg`,
]

interface ApiPage {
  title: string
  missing?: boolean
  videoinfo?: {
    descriptionurl: string
    derivatives?: { src: string; type: string }[]
    extmetadata?: { Artist?: { value: string }; LicenseShortName?: { value: string } }
  }[]
}

const found = new Map<string, Promise<Recording | null>>()

/** Single words and short phrases may have a recording; sentences never do. */
export function mayHaveRecording(text: string): boolean {
  return /^[a-z][a-z'-]*( [a-z'-]+){0,2}$/i.test(text.trim())
}

/** Find a recording, or null if there is none. Rejects when offline or too slow. */
export function findRecording(text: string): Promise<Recording | null> {
  const word = text.trim().toLowerCase()
  let p = found.get(word)
  if (!p) {
    p = load(word)
    found.set(word, p)
    // Network trouble isn't the same as "no recording": allow another try.
    p.catch(() => found.delete(word))
  }
  return p
}

async function load(word: string): Promise<Recording | null> {
  const key = `${import.meta.env.BASE_URL}recordings/${encodeURIComponent(word)}`
  const cache = await caches.open(CACHE).catch(() => null)
  const hit = await cache?.match(key)
  if (hit) return toRecording(hit)

  const signal = AbortSignal.timeout(5000)
  const titles = titlesFor(word)
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    prop: 'videoinfo',
    viprop: 'url|derivatives|extmetadata',
    viextmetadatafilter: 'Artist|LicenseShortName',
    titles: titles.join('|'),
  })
  const res = await fetch(`${API}?${query}`, { signal })
  if (!res.ok) throw new Error(`Commons ${res.status}`)
  const pages: ApiPage[] = (await res.json()).query?.pages ?? []
  const best = titles
    .map((t) => pages.find((p) => p.title === t && !p.missing))
    .find((p) => p?.videoinfo?.[0]?.derivatives?.some((d) => d.type.startsWith('audio/mpeg')))
  if (!best) return null

  const info = best.videoinfo![0]
  const audio = await fetch(info.derivatives!.find((d) => d.type.startsWith('audio/mpeg'))!.src, { signal })
  if (!audio.ok) throw new Error(`recording ${audio.status}`)
  const artist =
    new DOMParser().parseFromString(info.extmetadata?.Artist?.value ?? '', 'text/html').body.textContent?.trim() || 'Wikimedia Commons'
  // Lingua Libre files read "Speaker: X Recorder: X".
  const name = /Speaker:\s*(.+?)\s*(?:Recorder:|$)/s.exec(artist)?.[1] ?? artist
  const licence = info.extmetadata?.LicenseShortName?.value ?? ''
  const stored = new Response(await audio.blob(), {
    headers: {
      'content-type': 'audio/mpeg',
      'x-credit': encodeURIComponent([name.slice(0, 60), licence].filter(Boolean).join('・')),
      'x-page': info.descriptionurl,
    },
  })
  await cache?.put(key, stored.clone()).catch(() => {})
  return toRecording(stored)
}

async function toRecording(res: Response): Promise<Recording> {
  return {
    url: URL.createObjectURL(await res.blob()),
    credit: decodeURIComponent(res.headers.get('x-credit') ?? ''),
    page: res.headers.get('x-page') ?? '',
  }
}
