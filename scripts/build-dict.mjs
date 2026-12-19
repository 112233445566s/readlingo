// Build the app's offline dictionary from ECDICT (https://github.com/skywind3000/ECDICT).
// Usage: node scripts/build-dict.mjs path/to/ecdict.csv
// Output: public/dict/<shard>.json, where shard = first two letters of the headword.
// Each shard maps a lowercase key to [phonetic, zhTW, englishDef, rank, tags, lemma].
// lemma is the base form ("ran" -> "run"); entries that exist only as an
// inflected form have an empty definition and just point to their lemma.
import fs from 'node:fs'
import path from 'node:path'
import * as OpenCC from 'opencc-js'

const src = process.argv[2]
if (!src) {
  console.error('usage: node scripts/build-dict.mjs ecdict.csv')
  process.exit(1)
}
const outDir = path.resolve('public/dict')
const toTW = OpenCC.Converter({ from: 'cn', to: 'tw' })

/** Minimal RFC 4180 CSV parser (handles quotes, "" escapes, newlines in fields). */
function* parseCSV(text) {
  let row = []
  let field = ''
  let i = 0
  let inQuotes = false
  while (i < text.length) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue }
        inQuotes = false; i++; continue
      }
      field += c; i++; continue
    }
    if (c === '"') { inQuotes = true; i++; continue }
    if (c === ',') { row.push(field); field = ''; i++; continue }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''; i++
      yield row; row = []
      continue
    }
    field += c; i++
  }
  if (field || row.length) { row.push(field); yield row }
}

const text = fs.readFileSync(src, 'utf8')
const rows = parseCSV(text)
const header = rows.next().value
const col = Object.fromEntries(header.map((h, idx) => [h, idx]))

const isPlainWord = (w) => /^[a-z][a-z'-]*$/.test(w)
const isPhrase = (w) => /^[a-z][a-z'-]*( [a-z][a-z'-]*){1,3}$/.test(w)

/** key -> entry array */
const entries = new Map()
/** inflected form -> lemma */
const lemmaOf = new Map()
/** plain word -> frequency rank (lower = more common) */
const plainRank = new Map()
/** candidate phrases, filtered after all plain words are known */
const phraseRows = new Map()
let kept = 0

for (const r of rows) {
  if (r.length < header.length) continue
  const word = r[col.word].trim()
  const key = word.toLowerCase()
  const bnc = Number(r[col.bnc]) || 0
  const frq = Number(r[col.frq]) || 0
  const tag = r[col.tag].trim()
  const collins = Number(r[col.collins]) || 0
  const oxford = Number(r[col.oxford]) || 0
  const translation = r[col.translation].trim()
  if (!translation) continue

  const common = bnc > 0 || frq > 0 || tag || collins > 0 || oxford > 0
  // Plain words: keep the common ones. Phrases ("give up", "in spite of"):
  // keep those made only of lowercase words, which drops most proper nouns.
  if (entries.has(key) || phraseRows.has(key)) continue
  if (isPlainWord(key) && common) {
    addEntry(r, key)
    plainRank.set(key, frq || bnc || 999999)
  } else if (isPhrase(word) && !translation.startsWith('[网络]')) {
    phraseRows.set(key, r)
  }
}

// Phrases: keep only those built entirely from common words
// ("give up", "in spite of"), which drops jargon and proper names.
const PHRASE_WORD_MAX_RANK = 8000
for (const [key, r] of phraseRows) {
  const ok = key.split(' ').every((w) => (plainRank.get(w) ?? Infinity) <= PHRASE_WORD_MAX_RANK)
  if (ok) addEntry(r, key)
}

function addEntry(r, key) {
  const bnc = Number(r[col.bnc]) || 0
  const frq = Number(r[col.frq]) || 0
  const tag = r[col.tag].trim()
  const translation = r[col.translation].trim()

  const rank = frq || bnc || 0
  const zh = toTW(translation.replace(/\\n/g, '\n'))
  const def = r[col.definition].trim().replace(/\\n/g, '\n')
  entries.set(key, [r[col.phonetic].trim(), zh, def, rank, tag, ''])
  kept++

  // exchange: "p:ran/d:run/i:running/3:runs/0:run/1:..."
  const exchange = r[col.exchange].trim()
  if (exchange) {
    for (const part of exchange.split('/')) {
      const [kind, form] = part.split(':')
      if (!form) continue
      const f = form.toLowerCase()
      if ('pdi3rts'.includes(kind) && f !== key && isPlainWord(f)) {
        if (!lemmaOf.has(f)) lemmaOf.set(f, key)
      }
      if (kind === '0' && f !== key) entries.get(key)[5] = f
    }
  }
}

// Attach lemma links. Inflected forms without their own entry become pointers.
let pointers = 0
for (const [form, lemma] of lemmaOf) {
  const e = entries.get(form)
  if (e) {
    if (!e[5]) e[5] = lemma
  } else {
    entries.set(form, ['', '', '', 0, '', lemma])
    pointers++
  }
}

const shardOf = (key) => {
  const s = key.replace(/[^a-z]/g, '').slice(0, 2)
  return s.length === 2 ? s : (s + '_').slice(0, 2)
}
const shards = new Map()
for (const [key, e] of entries) {
  const s = shardOf(key)
  if (!shards.has(s)) shards.set(s, {})
  // Trim trailing empty fields to save space.
  while (e.length && (e[e.length - 1] === '' || e[e.length - 1] === 0)) e.pop()
  shards.get(s)[key] = e
}

fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })
let total = 0
for (const [s, obj] of shards) {
  const json = JSON.stringify(obj)
  total += Buffer.byteLength(json)
  fs.writeFileSync(path.join(outDir, `${s}.json`), json)
}
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify([...shards.keys()].sort()))
console.log(`entries: ${kept}, lemma pointers: ${pointers}, shards: ${shards.size}, size: ${(total / 1e6).toFixed(1)} MB`)
