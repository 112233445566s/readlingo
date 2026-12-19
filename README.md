# readlingo

A personal web app (PWA) for learning English by reading books.

**v1 features**
- Import EPUB / TXT books. Everything is stored in the browser (IndexedDB).
- Tap a word for its Traditional Chinese meaning, phonetics, pronunciation and an English definition. Inflected forms map to their base form. Drag-select a phrase to look it up.
- Looked-up words go into the word list automatically, together with the original sentence.
- FSRS spaced-repetition review that alternates word cards and fill-in-the-blank sentence cards.
- Dark mode, adjustable font size and line spacing, and backup export / import.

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
