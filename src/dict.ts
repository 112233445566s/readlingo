// Offline dictionary lookup over the ECDICT shards in public/dict
// (built by scripts/build-dict.mjs).

/** [phonetic, zhTW, englishDef, rank, tags, lemma] with trailing empties trimmed. */
type RawEntry = [string?, string?, string?, number?, string?, string?]

export interface DictEntry {
  word: string
  phonetic: string
  zh: string
  en: string
  /** Frequency rank, lower = more common; 0 = unknown. */
  rank: number
  tags: string[]
}

export interface LookupResult {
  /** What the user selected, cleaned up. */
  query: string
  /** Headword to save in the word list (the lemma when there is one). */
  headword: string
  /** Entry for the base form, if any. */
  entry?: DictEntry
  /** Entry for the exact form when it differs and has its own meaning ("left"). */
  formEntry?: DictEntry
}

const shardCache = new Map<string, Promise<Record<string, RawEntry>>>()

function shardOf(key: string): string {
  const s = key.replace(/[^a-z]/g, '').slice(0, 2)
  return s.length === 2 ? s : (s + '_').slice(0, 2)
}

function loadShard(name: string): Promise<Record<string, RawEntry>> {
  let p = shardCache.get(name)
  if (!p) {
    p = fetch(dictUrl(`${name}.json`))
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => {
        shardCache.delete(name)
        return {}
      })
    shardCache.set(name, p)
  }
  return p
}

async function getRaw(key: string): Promise<RawEntry | undefined> {
  if (!key) return undefined
  const shard = await loadShard(shardOf(key))
  return shard[key]
}

function toEntry(word: string, raw: RawEntry): DictEntry | undefined {
  if (!raw[1]) return undefined
  return {
    word,
    phonetic: raw[0] ?? '',
    zh: raw[1] ?? '',
    en: raw[2] ?? '',
    rank: raw[3] ?? 0,
    tags: (raw[4] ?? '').split(' ').filter(Boolean),
  }
}

/** Normalize a tapped/selected string into a dictionary key. */
export function normalize(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[‐-―]/g, '-')
    .toLowerCase()
    .replace(/[^a-z' -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^['-]+|['-]+$/g, '')
}

/** Guess a base form when the dictionary has no inflection data for it. */
function fallbackStems(w: string): string[] {
  const out: string[] = []
  if (w.endsWith("'s")) out.push(w.slice(0, -2))
  if (w.endsWith('ies')) out.push(w.slice(0, -3) + 'y')
  if (w.endsWith('es')) out.push(w.slice(0, -2))
  if (w.endsWith('s')) out.push(w.slice(0, -1))
  if (w.endsWith('ied')) out.push(w.slice(0, -3) + 'y')
  if (w.endsWith('ed')) out.push(w.slice(0, -2), w.slice(0, -1))
  if (w.endsWith('ing')) out.push(w.slice(0, -3), w.slice(0, -3) + 'e')
  if (w.endsWith('ly')) out.push(w.slice(0, -2))
  return out
}

export async function lookup(text: string): Promise<LookupResult> {
  const query = normalize(text)
  const result: LookupResult = { query, headword: query }
  if (!query) return result

  const raw = await getRaw(query)
  if (raw) {
    const lemma = raw[5]
    const own = toEntry(query, raw)
    if (lemma && lemma !== query) {
      const lemmaRaw = await getRaw(lemma)
      const lemmaEntry = lemmaRaw && toEntry(lemma, lemmaRaw)
      if (lemmaEntry) {
        result.headword = lemma
        result.entry = lemmaEntry
        // Keep the inflected form's own meaning only for common words
        // where it differs meaningfully ("left" vs "leave").
        if (own && own.rank > 0 && own.rank < 20000) result.formEntry = own
        return result
      }
    }
    if (own) {
      result.entry = own
      return result
    }
  }

  if (query.includes(' ')) {
    // Phrases: try the base form of each word ("giving up" -> "give up",
    // "looked forward to" -> "look forward to").
    const words = query.split(' ')
    const bases = await Promise.all(
      words.map(async (w) => {
        const r = await getRaw(w)
        return r?.[5] || w
      }),
    )
    const candidates = new Set([
      [bases[0], ...words.slice(1)].join(' '),
      bases.join(' '),
      ...(words.length > 2 ? [bases.slice(0, -1).join(' ')] : []),
    ])
    candidates.delete(query)
    for (const c of candidates) {
      const r = await getRaw(c)
      const e = r && toEntry(c, r)
      if (e) {
        result.headword = c
        result.entry = e
        return result
      }
    }
  } else {
    for (const stem of fallbackStems(query)) {
      const r = await getRaw(stem)
      const e = r && toEntry(stem, r)
      if (e) {
        result.headword = stem
        result.entry = e
        return result
      }
    }
  }
  return result
}

/** Fetch every shard so the dictionary works offline (the service worker caches them). */
export async function prefetchAll(onProgress?: (done: number, total: number) => void) {
  const res = await fetch(dictUrl("index.json"))
  if (!res.ok) throw new Error('無法下載字典清單')
  const names: string[] = await res.json()
  let done = 0
  const queue = [...names]
  const worker = async () => {
    while (queue.length) {
      const n = queue.shift()!
      await loadShard(n)
      onProgress?.(++done, names.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  // Tables used for difficult-word marks and glosses.
  await Promise.all(['rank.txt', 'gloss.txt'].map((f) => fetch(dictUrl(f))))
}

/**
 * Dictionary files are cached forever by the service worker; bump this
 * whenever scripts/build-dict.mjs output changes so devices fetch the new data.
 */
const DICT_VERSION = 2
/** Files that changed on their own since then, so devices needn't re-download every shard. */
const FILE_VERSIONS: Record<string, number> = { 'rank.txt': 3 }

export function dictUrl(file: string): string {
  return `${import.meta.env.BASE_URL}dict/${file}?v=${FILE_VERSIONS[file] ?? DICT_VERSION}`
}
