'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { InvertedIndex } = require('./index');

/**
 * SearchStore — durable persistence for a SearchEngine.
 *
 * Layout inside the data directory:
 *   snapshot.json   full index dump (written atomically via tmp + rename)
 *   journal.jsonl   one JSON op per line, appended after the snapshot
 *
 * Write path: every mutation is appended to the journal first (fsync'd),
 * so a crash loses nothing; a snapshot is taken on demand (or when the
 * journal grows past SNAPSHOT_AFTER_OPS) and the journal is truncated.
 * Recovery: load the snapshot, then replay the journal. A torn final
 * journal line (crash mid-write) is skipped, not fatal.
 */

const SNAPSHOT_AFTER_OPS = 1000;

class SearchStore {
  /**
   * @param {string} dir — data directory (created if missing)
   * @param {{ snapshotAfterOps?: number }} [options]
   */
  constructor(dir, options = {}) {
    this.dir = dir;
    this.snapshotPath = path.join(dir, 'snapshot.json');
    this.journalPath = path.join(dir, 'journal.jsonl');
    this.snapshotAfterOps = options.snapshotAfterOps || SNAPSHOT_AFTER_OPS;
    this.journalOps = 0;
    fs.mkdirSync(dir, { recursive: true });
  }

  /** Load an index from disk: snapshot + journal replay. */
  load() {
    let index = new InvertedIndex();
    if (fs.existsSync(this.snapshotPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
        index = InvertedIndex.fromJSON(data);
      } catch {
        // Corrupt snapshot: fall back to an empty index rather than
        // refusing to start; the journal may still hold recent ops.
        index = new InvertedIndex();
      }
    }
    this.journalOps = 0;
    if (fs.existsSync(this.journalPath)) {
      const lines = fs.readFileSync(this.journalPath, 'utf8').split('\n');
      for (const line of lines) {
        if (line.trim() === '') continue;
        let op;
        try {
          op = JSON.parse(line);
        } catch {
          break; // torn final line — stop replaying here
        }
        this.applyOp(index, op);
        this.journalOps += 1;
      }
    }
    return index;
  }

  applyOp(index, op) {
    if (!op || typeof op !== 'object') return;
    if (op.op === 'add' && op.id !== undefined && op.fields) {
      index.addDocument(op.id, op.fields);
    } else if (op.op === 'delete' && op.id !== undefined) {
      index.removeDocument(op.id);
    }
  }

  /** Append one mutation to the journal (fsync'd) and apply it in memory. */
  append(index, op) {
    const line = `${JSON.stringify(op)}\n`;
    const fd = fs.openSync(this.journalPath, 'a');
    try {
      fs.writeSync(fd, line);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    this.applyOp(index, op);
    this.journalOps += 1;
    if (this.journalOps >= this.snapshotAfterOps) this.snapshot(index);
  }

  /** Write a full snapshot atomically and truncate the journal. */
  snapshot(index) {
    const tmpPath = `${this.snapshotPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(index.toJSON()));
    const fd = fs.openSync(tmpPath, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, this.snapshotPath);
    fs.writeFileSync(this.journalPath, '');
    this.journalOps = 0;
  }

  /** Remove all persisted data (used by tests / reset). */
  clear() {
    for (const p of [this.snapshotPath, this.journalPath]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    this.journalOps = 0;
  }
}

module.exports = { SearchStore };
