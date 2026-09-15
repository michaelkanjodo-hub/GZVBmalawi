// Database driver loader.
// Prefers better-sqlite3; falls back to Node's built-in node:sqlite (Node >= 22)
// with a thin better-sqlite3-compatible wrapper, so the app runs even where
// native modules cannot be compiled.
let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  const { DatabaseSync } = require('node:sqlite');

  const plain = (row) => (row == null ? row : Object.assign({}, row));

  class Statement {
    constructor(stmt) { this._s = stmt; }
    all(...p) { return this._s.all(...p).map(plain); }
    get(...p) { return plain(this._s.get(...p)); }
    run(...p) {
      const r = this._s.run(...p);
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
    }
  }

  Database = class CompatDatabase {
    constructor(file) { this._db = new DatabaseSync(file); }
    exec(sql) { this._db.exec(sql); return this; }
    prepare(sql) { return new Statement(this._db.prepare(sql)); }
    pragma(str) { this._db.exec('PRAGMA ' + str + ';'); }
    transaction(fn) {
      const db = this._db;
      return (...args) => {
        db.exec('BEGIN');
        try { const out = fn(...args); db.exec('COMMIT'); return out; }
        catch (err) { try { db.exec('ROLLBACK'); } catch (_) {} throw err; }
      };
    }
    close() { this._db.close(); }
  };
}

module.exports = Database;
