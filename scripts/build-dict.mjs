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

// Frequency table for difficult-word highlighting, one line per plain word:
//   "word\t1234"        frequency rank (lower = more common; 99999 = rare/unknown)
//   "told\t>tell\t103"  inflected form: base form and effective rank
// Irregular forms ECDICT doesn't link to their base form.
const IRREGULAR = {
  __proto__: null, // so the word "constructor" doesn't find Object's
  am: 'be', are: 'be', is: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
  has: 'have', had: 'have', having: 'have', does: 'do', did: 'do', done: 'do',
  cannot: 'can', cookies: 'cookie',
}
// The frequency list is American, so British spellings look rare in it
// ("behaviour", "analyse"). Other spellings whose rank a word may share:
function spellings(key) {
  return [
    key.replace(/our/, 'or'),
    key.replace(/is(e|ed|es|er|ing|ation|ations)$/, 'iz$1'),
    key.replace(/ys(e|ed|es|ing)$/, 'yz$1'),
    key.replace(/re$/, 'er'),
    key.replace(/ence$/, 'ense'),
    key.replace(/ogue$/, 'og'),
    key.replace(/^enquir/, 'inquir'),
    key.replace(/dgement/, 'dgment'),
    key.replace(/ll(ed|ing|er)$/, 'l$1'),
    key.replace(/wards$/, 'ward'),
    key.replace(/^email/, 'e-mail'),
  ].filter((v) => v !== key)
}
const ownRank = (key) => {
  const e = entries.get(key)
  return e && e[1] && e[3] > 0 ? e[3] : Infinity
}
const anyRank = (key) => Math.min(ownRank(key), ...spellings(key).map(ownRank))
const rankLines = []
for (const [key, e] of entries) {
  if (key.includes(' ')) continue
  const lemma = IRREGULAR[key] ?? e[5] ?? lemmaOf.get(key)
  // ECDICT ranks inflected forms on their own ("told" #39533 vs "tell" #103),
  // so a word counts as common as the more common of itself and its base form.
  const candidates = [IRREGULAR[key] ? Infinity : anyRank(key)]
  if (lemma) candidates.push(anyRank(lemma))
  // Adverbs: "critically" is as easy as "critical", "happily" as "happy".
  if (key.endsWith('ly')) {
    candidates.push(ownRank(key.slice(0, -2)))
    candidates.push(ownRank(key.replace(/ly$/, 'le'))) // reasonably -> reasonable
    if (key.endsWith('ily')) candidates.push(ownRank(key.slice(0, -3) + 'y'))
  }
  const rank = Math.min(...candidates)
  if (lemma && lemma !== key && entries.has(lemma)) rankLines.push(`${key}\t>${lemma}\t${Number.isFinite(rank) ? rank : 99999}`)
  else rankLines.push(`${key}\t${Number.isFinite(rank) ? rank : 99999}`)
}

// Short glosses shown above difficult words, one line per plain word:
//   "entail\tv:使成為必需,需要|n:限定繼承"   up to 2 short senses for up to 3 parts of speech
const POS = { n: 'n', v: 'v', vt: 'v', vi: 'v', a: 'a', adj: 'a', s: 'a', ad: 'd', adv: 'd' }
function shortGloss(zh) {
  const byPos = new Map()
  for (const pass of ['tagged', 'any']) {
    for (const line of zh.split('\n')) {
      const m = /^([a-z]+)\.\s*(.*)$/.exec(line.trim())
      if (pass === 'tagged' && !m) continue
      const pos = (m && POS[m[1]]) || 'x'
      const senses = (m ? m[2] : line)
        .replace(/\[[^\]]*\]|\([^)]*\)|（[^）]*）|<[^>]*>|【[^】]*】/g, '')
        .split(/[,，;；、]/)
        .map((x) => x.trim().replace(/[|:\s.…]/g, ''))
        .filter((x) => /^[\u4e00-\u9fff]{1,7}$/.test(x))
      if (!senses.length) continue
      const list = byPos.get(pos) ?? []
      for (const x of senses) if (list.length < 2 && !list.includes(x)) list.push(x)
      byPos.set(pos, list)
    }
    if (byPos.size) break
  }
  return [...byPos].slice(0, 3).map(([pos, list]) => `${pos}:${list.join(',')}`).join('|')
}
// Hand-picked glosses where the dictionary's first sense is dated, or not the
// one usually meant in modern non-fiction. The full entry is still one tap away.
const GLOSS_OVERRIDES = {
  __proto__: null,
  invalid: 'a:無效的,不成立的|n:病人', fancy: 'a:花俏的,高級的|v:想要,喜愛',
  crisp: 'a:清脆的,俐落的', policymaking: 'n:制定政策',
  proposition: 'n:主張,命題', judgement: 'n:判斷,看法', judgment: 'n:判斷,看法',
  justification: 'n:正當理由,辯護', rigorous: 'a:嚴謹的,嚴格的', irrelevant: 'a:不相關的,無關的',
  relevance: 'n:相關性,關聯', tricky: 'a:棘手的,狡猾的', rhetorical: 'a:修辭的,反問的',
  rhetoric: 'n:修辭,話術', fallacy: 'n:謬誤,錯誤觀念', premise: 'n:前提,假設',
  clarification: 'n:釐清,說明', clarify: 'v:釐清,說明', entail: 'v:必然包含,需要',
  implicit: 'a:隱含的,不明說的', explicit: 'a:明確的,清楚的', worldview: 'n:世界觀',
  bias: 'n:偏見,偏誤|v:使有偏見', heuristic: 'n:捷思法,經驗法則|a:啟發式的',
  cognitive: 'a:認知的', inductive: 'a:歸納的', deductive: 'a:演繹的', inference: 'n:推論,推斷',
  contentious: 'a:有爭議的,好爭論的', emotive: 'a:激起情緒的', comparative: 'a:比較的,相對的',
  extraneous: 'a:無關的,外來的', misguided: 'a:錯誤的,受誤導的', email: 'n:電子郵件',
  anecdote: 'n:軼事,小故事', plausible: 'a:看似合理的', empirical: 'a:實證的,經驗的',
  hypothesis: 'n:假設,假說', correlation: 'n:相關,關聯', anomaly: 'n:異常,反常',
}
const glossLines = []
for (const [key, e] of entries) {
  if (key.includes(' ') || !e[1]) continue
  const g = GLOSS_OVERRIDES[key] ?? shortGloss(e[1])
  if (g) glossLines.push(`${key}\t${g}`)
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
fs.writeFileSync(path.join(outDir, 'rank.txt'), rankLines.join('\n'))
fs.writeFileSync(path.join(outDir, 'gloss.txt'), glossLines.join('\n'))
console.log(`gloss table: ${glossLines.length} words, ${(Buffer.byteLength(glossLines.join('\n')) / 1e6).toFixed(2)} MB`)
console.log(`rank table: ${rankLines.length} words, ${(Buffer.byteLength(rankLines.join('\n')) / 1e6).toFixed(2)} MB`)
console.log(`entries: ${kept}, lemma pointers: ${pointers}, shards: ${shards.size}, size: ${(total / 1e6).toFixed(1)} MB`)
