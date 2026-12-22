/* SQLite store + audit log แบบ append-only ที่เชื่อม hash chain */
'use strict';
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY, display TEXT NOT NULL, role TEXT NOT NULL, unit TEXT,
  password TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), created INTEGER NOT NULL, last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, makers TEXT NOT NULL,
  version INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS records_type ON records(type, status);
CREATE TABLE IF NOT EXISTS measurements (
  kri_id TEXT NOT NULL REFERENCES records(id), period TEXT NOT NULL, value REAL NOT NULL, commentary TEXT, rag TEXT NOT NULL,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (kri_id, period));
CREATE TABLE IF NOT EXISTS universe (
  code TEXT PRIMARY KEY, applicable INTEGER NOT NULL, rationale TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS acp (
  year INTEGER PRIMARY KEY, status TEXT NOT NULL, data TEXT NOT NULL, makers TEXT NOT NULL, version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ai_drafts (
  id TEXT PRIMARY KEY, username TEXT NOT NULL, status TEXT NOT NULL, target_id TEXT REFERENCES records(id),
  source TEXT NOT NULL, source_url TEXT, model TEXT NOT NULL, result TEXT, error TEXT,
  record_id TEXT REFERENCES records(id), unchanged TEXT, created_at TEXT NOT NULL, finished_at TEXT);
CREATE INDEX IF NOT EXISTS ai_drafts_record ON ai_drafts(record_id);
CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, username TEXT NOT NULL, action TEXT NOT NULL,
  entity TEXT NOT NULL, detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_entity ON audit_log(entity);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`;
const GENESIS = '0'.repeat(64);
const digest = (prev, r) => crypto.createHash('sha256').update(JSON.stringify([prev, r.ts, r.username, r.action, r.entity, r.detail])).digest('hex');

function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const cache = new Map();
  const q = sql => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  const now = () => new Date().toISOString();

  /** ทุกการเปลี่ยนแปลงและ audit ต้องอยู่ใน transaction เดียวกัน */
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function audit(username, action, entity, detail = {}) {
    const last = q('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get();
    const prev = last ? last.hash : GENESIS;
    const r = { ts: now(), username, action, entity, detail: JSON.stringify(detail) };
    q('INSERT INTO audit_log (ts, username, action, entity, detail, prev_hash, hash) VALUES (?,?,?,?,?,?,?)').run(r.ts, r.username, r.action, r.entity, r.detail, prev, digest(prev, r));
  }
  function verifyAudit() {
    let prev = GENESIS, expected = 1, count = 0;
    for (const r of q('SELECT * FROM audit_log ORDER BY seq').iterate()) {
      if (r.seq !== expected || r.prev_hash !== prev || r.hash !== digest(prev, r)) return { ok: false, brokenAt: r.seq, count };
      prev = r.hash; expected++; count++;
    }
    return { ok: true, count, head: prev };
  }
  function nextId(prefix) {
    const r = q('INSERT INTO counters (name, n) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET n = n + 1 RETURNING n').get(prefix);
    return `${prefix}-${String(r.n).padStart(4, '0')}`;
  }
  const hydrate = r => r && { ...r, data: JSON.parse(r.data), makers: JSON.parse(r.makers) };
  return {
    db, q, tx, audit, verifyAudit, nextId, now,
    record: id => hydrate(q('SELECT * FROM records WHERE id = ?').get(id)),
    records: type => (type ? q('SELECT * FROM records WHERE type = ? ORDER BY id').all(type) : q('SELECT * FROM records ORDER BY id').all()).map(hydrate),
    insertRecord(type, id, status, data, user) {
      const ts = now();
      q('INSERT INTO records VALUES (?,?,?,?,?,1,?,?,?,?)').run(id, type, status, JSON.stringify(data), JSON.stringify([user]), user, ts, user, ts);
    },
    /** optimistic lock: คืน false หากมีผู้อื่นแก้ไขไปก่อน */
    updateRecord(rec, { status = rec.status, data = rec.data, makers = rec.makers }, user) {
      return q('UPDATE records SET status=?, data=?, makers=?, version=version+1, updated_by=?, updated_at=? WHERE id=? AND version=?')
        .run(status, JSON.stringify(data), JSON.stringify(makers), user, now(), rec.id, rec.version).changes === 1;
    },
    acp: year => hydrate(q('SELECT * FROM acp WHERE year = ?').get(year)),
    acpYears: () => q('SELECT year, status FROM acp ORDER BY year DESC').all(),
    saveAcp(year, status, data, makers) {
      q('INSERT INTO acp VALUES (?,?,?,?,1) ON CONFLICT(year) DO UPDATE SET status=excluded.status, data=excluded.data, makers=excluded.makers, version=version+1')
        .run(year, status, JSON.stringify(data), JSON.stringify(makers));
    },
    close: () => db.close()
  };
}
module.exports = { openStore };
