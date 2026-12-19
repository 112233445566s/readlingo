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
