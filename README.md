# SearchLite

Zero-dependency embedded full-text search engine for Node.js.

> **Work in progress — this README grows with the build.** Stage 1: tokenizer,
> Porter stemmer and inverted index core.

## Features (planned)

- Unicode-aware tokenization, English stopwords, Porter stemming
- Inverted index with per-field positions (phrase search)
- BM25 ranking with field weighting
- Boolean query language: `AND` / `OR` / `NOT`, phrases, `field:term`, prefixes
- Snippet highlighting
- Journal + snapshot persistence with crash recovery
- Zero-dependency HTTP API and CLI

## Quick start

```bash
node src/cli.js --help
```

## Tests

```bash
npm test
```

## License

MIT
