# SearchLite

A zero-dependency embedded full-text search engine for Node.js — BM25 ranking, a
boolean/phrase query language, journal + snapshot persistence, and a small HTTP
API and CLI. No database server, no native modules, no `npm install`.

## The problem

Small apps and CLIs often need real search — "find the note about the broken
build", "which tickets mention the payment gateway" — but the usual answers are
either a substring scan (slow, no ranking, no phrases) or a hosted search
service (an account, a bill, a network hop). SearchLite is the middle ground:
embed the index in your process, persist it to disk, and get ranked results
with highlighting for free.

## Design decisions

1. **Positions in the posting lists, not just document ids.** Every posting
   records the field and word offset of each occurrence. That is what makes
   `"exact phrase"` queries possible without a second pass, and it costs
   little because the index is in memory.
2. **BM25 with per-field length normalisation.** A term in a short title
   outranks the same term buried in a long body, and title matches get a 2x
   weight. Ranking is computed from the same posting lists the matcher uses,
   so there is no separate scoring index to keep in sync.
3. **Analyse queries exactly like documents.** Lowercasing, stopword removal
   and Porter stemming run on both sides, so a query for `running` matches a
   document that says `runs`. Phrase positions are renumbered after stopword
   removal so phrases behave identically at index and query time.
4. **Journal first, snapshot later.** Every mutation is appended to
   `journal.jsonl` and fsync'd before it is applied in memory, so a crash
   loses nothing. A full snapshot is written atomically (tmp file + rename)
   every 1,000 ops or on demand, and the journal is then truncated. Recovery
   is snapshot + journal replay; a torn final journal line is skipped, not
   fatal.
5. **Zero dependencies.** Node's built-ins only (`node:http`, `node:fs`,
   `node:test`). The engine is a library (`src/search.js`), a server
   (`src/server.js`) and a CLI (`src/cli.js`) sharing the same core, so the
   behaviour you test in-process is the behaviour you ship over HTTP.

## Quick start

```bash
# Index some documents (one JSON object per line)
node src/cli.js index examples/sample-docs.jsonl --data ./search-data

# Search from the terminal
node src/cli.js search "cats chase" --data ./search-data
node src/cli.js search "title:dogs OR cats" --data ./search-data --json

# Inspect the index
node src/cli.js stats --data ./search-data

# Serve it over HTTP
node src/cli.js serve --port 3000 --data ./search-data
```

## Query language

| Syntax | Meaning |
|---|---|
| `cats dogs` | implicit AND — both terms |
| `cats OR dogs` | either term |
| `cats NOT dogs` | first term, excluding the second |
| `"quick brown fox"` | exact phrase, adjacent and in order |
| `title:cats` | term restricted to the `title` field |
| `run*` | prefix — matches `run`, `running`, `runs` |
| `(cats OR dogs) AND fox` | grouping; NOT binds tightest, then AND, then OR |

Terms are stemmed, so `chasing` matches `chase`. Stopwords (`the`, `and`, …)
are dropped from queries as well as documents.

## HTTP API

| Method & path | Description |
|---|---|
| `GET /health` | `{ ok: true }` |
| `GET /stats` | `{ documents, uniqueTerms, postings }` |
| `GET /search?q=…&limit=10&offset=0&fields=title,body` | `{ total, results: [{ id, score, fields, snippet }] }` |
| `POST /documents` | `{ id, fields }` → 201 on create, 200 on replace |
| `POST /documents/bulk` | `{ documents: [{ id, fields }] }` → `{ added }` |
| `GET /documents/:id` | stored document, or 404 |
| `DELETE /documents/:id` | `{ deleted: true }`, or 404 |
| `POST /snapshot` | force a snapshot now |

Snippets are windows of the `body` field around the first match, with matched
terms wrapped in `<mark>…</mark>`.

## Use it as a library

```js
const { SearchEngine } = require('searchlite/src/search');
const { openEngine } = require('searchlite/src/server');

// In-memory:
const engine = new SearchEngine();
engine.addDocument('d1', { title: 'Cats', body: 'Cats chase mice.' });
engine.search('cats chase'); // { total: 1, results: [{ id, score, fields, snippet }] }

// Persistent (snapshot + journal in ./search-data):
const { engine: persistent } = openEngine('./search-data');
```

## Project layout

```
src/
  tokenizer.js   Unicode-aware tokenization, stopwords, analysis pipeline
  stemmer.js     Porter stemmer (1980), implemented from the paper
  index.js       Inverted index: postings with per-field positions
  query.js       Query-language tokenizer, parser and evaluator
  rank.js        BM25 scoring with per-field length normalisation
  search.js      SearchEngine facade: search, snippets, stats
  store.js       Journal + snapshot persistence with crash recovery
  server.js      Zero-dependency HTTP API
  cli.js         CLI: index / add / search / delete / stats / snapshot / serve
tests/           node:test suites (tokenizer, stemmer, index, query, search,
                 store, server, CLI)
examples/
  sample-docs.jsonl   six documents to try the CLI with
```

## Running the tests

```bash
npm test
```

51 tests, zero dependencies, no network needed.

## Tech stack

- **Language:** JavaScript (Node.js ≥ 18, CommonJS)
- **Tests:** `node:test` + `node:assert/strict`
- **Storage:** JSON snapshot + JSONL journal, atomic rename for snapshots
- **HTTP:** `node:http` only

## License

MIT
