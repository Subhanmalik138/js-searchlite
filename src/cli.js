#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { createServer, openEngine, addDocument, removeDocument } = require('./server');

const DEFAULT_DATA_DIR = './search-data';
const DEFAULT_PORT = 3000;

const HELP = `SearchLite — embedded full-text search engine

Usage:
  searchlite index <file.jsonl> [--data <dir>]   index one JSON doc per line: {"id": "...", "fields": {"title": "...", "body": "..."}}
  searchlite add <id> '<json fields>' [--data <dir>]
  searchlite search "<query>" [--data <dir>] [--limit N] [--json]
  searchlite delete <id> [--data <dir>]
  searchlite stats [--data <dir>]
  searchlite snapshot [--data <dir>]
  searchlite serve [--port N] [--data <dir>]

Options:
  --data <dir>   data directory (default: ./search-data)
  --port N       HTTP port for serve (default: 3000)
  --limit N      max results for search (default: 10)
  --json         print search results as JSON

Query language: terms, "exact phrases", field:term, prefix*, AND / OR / NOT, (grouping).
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function fail(message) {
  console.error(`error: ${message}`);
  console.error(HELP);
  process.exitCode = 1;
}

function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const [command, ...rest] = positional;
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }

  const dataDir = flags.data || DEFAULT_DATA_DIR;
  const { engine, store } = openEngine(dataDir);

  switch (command) {
    case 'index': {
      const file = rest[0];
      if (!file) return fail('index requires a .jsonl file');
      if (!fs.existsSync(file)) return fail(`file not found: ${file}`);
      let added = 0;
      let skipped = 0;
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (line.trim() === '') continue;
        let doc;
        try {
          doc = JSON.parse(line);
        } catch {
          skipped += 1;
          continue;
        }
        if (!doc.id || !doc.fields) { skipped += 1; continue; }
        addDocument(engine, store, doc.id, doc.fields);
        added += 1;
      }
      console.log(`indexed ${added} document(s)${skipped ? `, skipped ${skipped} bad line(s)` : ''} into ${dataDir}`);
      return;
    }
    case 'add': {
      const [id, fieldsJson] = rest;
      if (!id || !fieldsJson) return fail('add requires <id> and \'<json fields>\'');
      let fields;
      try {
        fields = JSON.parse(fieldsJson);
      } catch {
        return fail('fields must be valid JSON, e.g. \'{"title": "Cats", "body": "..."}\'');
      }
      addDocument(engine, store, id, fields);
      console.log(`added ${id}`);
      return;
    }
    case 'search': {
      const query = rest[0];
      if (!query) return fail('search requires a query string');
      const limit = Number(flags.limit || 10);
      const result = engine.search(query, { limit: Number.isFinite(limit) ? limit : 10 });
      if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      console.log(`${result.total} result(s) for "${query}"`);
      for (const r of result.results) {
        console.log(`\n[${r.score}] ${r.id}`);
        if (r.fields.title) console.log(`  ${r.fields.title}`);
        if (r.snippet) console.log(`  ${r.snippet.replace(/<\/?mark>/g, '')}`);
      }
      return;
    }
    case 'delete': {
      const id = rest[0];
      if (!id) return fail('delete requires <id>');
      if (!engine.getDocument(id)) {
        console.error(`no document ${id}`);
        process.exitCode = 1;
        return;
      }
      removeDocument(engine, store, id);
      console.log(`deleted ${id}`);
      return;
    }
    case 'stats': {
      const stats = engine.stats();
      console.log(`documents:    ${stats.documents}`);
      console.log(`unique terms: ${stats.uniqueTerms}`);
      console.log(`postings:     ${stats.postings}`);
      return;
    }
    case 'snapshot': {
      store.snapshot(engine.index);
      console.log(`snapshot written to ${dataDir}`);
      return;
    }
    case 'serve': {
      const port = Number(flags.port || DEFAULT_PORT);
      const server = createServer(engine, store);
      server.listen(port, () => {
        console.log(`SearchLite listening on http://localhost:${server.address().port}`);
        console.log(`data directory: ${dataDir}`);
      });
      return;
    }
    default:
      return fail(`unknown command "${command}"`);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { main };
