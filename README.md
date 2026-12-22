# readlingo

A personal web app (PWA) for learning English by reading books.

**v1 features**
- Import EPUB / TXT books. Everything is stored in the browser (IndexedDB).
- Tap a word for its Traditional Chinese meaning, phonetics, pronunciation and an English definition. Inflected forms map to their base form. Drag-select a phrase to look it up.
- Looked-up words go into the word list automatically, together with the original sentence.
- FSRS spaced-repetition review that alternates word cards and fill-in-the-blank sentence cards.
- Dark mode, adjustable font size and line spacing, and backup export / import.

**v2 features**
- Difficult-word marks: words rarer than the chosen vocabulary size get a dotted underline, and words from the word list get a light blue background. Words marked "I know this" are skipped.
- Read aloud: reads sentence by sentence with highlighting, in continuous mode or shadowing mode (it pauses after each sentence so you can repeat it). You can choose the voice, the speed and the shadowing pause.

**Reading support for harder books**
- Short Chinese glosses above difficult words (from the offline dictionary), once per word per paragraph.
- Pre-reading list at the start of each chapter: its 15 most repeated difficult words, which can be added to the word list in one tap.

**Voices**
- Words play recordings by real people from [Wikimedia Commons](https://commons.wikimedia.org/), credited in the lookup sheet and cached after the first play.
- Sentences can use the [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) voice model (Apache 2.0), which runs on the device. It is opt-in: a one-time 326 MB download, and it needs WebGPU. Without it, the system voice is used.

**v3 features (AI, using your own Claude API key; off by default, turn on in Settings → AI 功能)**
- AI explanation in the lookup sheet: what the word or phrase means in this sentence, with an example and a translation of the sentence. The note is saved to the word list.
- Select three or more words, then tap "翻譯" to stream a Traditional Chinese translation.
- Chapter comprehension quiz: 5 multiple-choice questions. The quiz is cached, so reopening it is free.
- The API key is stored only in the browser (never in backups). You can choose the model; Opus 5.5 is the default. The settings page shows an estimate of this month's spending.

## Development

```
npm install
npm run dev
```

## Rebuilding the dictionary

`public/dict/` is generated from [ECDICT](https://github.com/skywind3000/ECDICT) (MIT license):

```
node scripts/build-dict.mjs path/to/ecdict.csv
```

## Deployment

Pushing to `main` deploys to GitHub Pages via GitHub Actions (`.github/workflows/deploy.yml`).
