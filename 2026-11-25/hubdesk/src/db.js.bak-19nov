'use strict';
/* BRL Hub Desk · database: mysql2 pool, an in-memory table (load → get/set → flush), robot memory (kv), log, events, lock */
const mysql = require('mysql2/promise');
const U = require('./util');
const cfg = require('./config');

let pool = null;
function db() {
  if (!pool) pool = mysql.createPool({ host: cfg.db_host, port: cfg.db_port || 3306, database: cfg.db_name, user: cfg.db_user, password: cfg.db_pass,
    charset: 'utf8mb4', timezone: '+05:30', dateStrings: true, connectionLimit: 8, multipleStatements: false });
  pool.on('connection', (c) => c.query("SET time_zone = '+05:30'"));
  return pool;
}
async function q(sql, p = []) { const [r] = await db().query(sql, p); return r; }
async function all(sql, p = []) { return q(sql, p); }
async function one(sql, p = []) { const r = await q(sql, p); return r[0] || null; }

const colCache = {};
/** column types: name → 'dt' | 'n' | 's' */
async function cols(table) {
  if (colCache[table]) return colCache[table];
  const out = {};
  (await all('SELECT COLUMN_NAME c, DATA_TYPE t FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [table])).forEach((r) => {
    const t = String(r.t).toLowerCase();
    out[r.c] = ['datetime', 'timestamp', 'date'].includes(t) ? 'dt' : ['int', 'bigint', 'decimal', 'double', 'float', 'tinyint', 'smallint'].includes(t) ? 'n' : 's';
  });
  return (colCache[table] = out);
}
function dbIn(type, v) { if (v === null || v === undefined) return ''; if (type === 'dt') return U.date(v) || ''; if (type === 'n') return Number(v); return v; }
function dbOut(type, v) {
  if (type === 'dt') { const t = U.date(v); return t ? U.sqlDt(t) : null; }
  if (type === 'n') return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);
  return v === null || v === undefined ? '' : String(v);
}

/** A robot table in memory: rows are objects, set() marks them dirty, flush() writes once. Unknown keys live in memory only. */
class Tbl {
  static async load(name, where = '1', p = []) {
    const t = new Tbl(); t.name = name; t.cols = await cols(name); t.rows = []; t.dirty = new Map(); t.deleted = [];
    (await all('SELECT * FROM `' + name + '` WHERE ' + where + ' ORDER BY id', p)).forEach((r) => {
      const row = {}; Object.keys(r).forEach((k) => { row[k] = k === 'id' ? Number(r[k]) : dbIn(t.cols[k] || 's', r[k]); }); t.rows.push(row);
    });
    return t;
  }
  get(i, h) { const v = this.rows[i][h]; return v === null || v === undefined ? '' : v; }
  set(i, h, v) {
    if (v === null || v === undefined) v = '';
    if (String(this.rows[i][h] == null ? '' : this.rows[i][h]) === String(v)) return;
    this.rows[i][h] = v;
    if (this.cols[h]) { if (!this.dirty.has(i)) this.dirty.set(i, new Set()); this.dirty.get(i).add(h); }
  }
  append(o) {
    const row = { id: 0 }; Object.keys(this.cols).forEach((c) => { if (c !== 'id') row[c] = o[c] === undefined ? '' : o[c]; });
    Object.keys(o).forEach((k) => { if (!(k in row)) row[k] = o[k]; });
    this.rows.push(row); const i = this.rows.length - 1; this.dirty.set(i, new Set(['*'])); return i;
  }
  find(h, v) { const k = U.key(v); return this.rows.findIndex((r) => U.key(r[h]) === k); }
  remove(i) { if (this.rows[i].id) this.deleted.push(this.rows[i].id); this.rows[i].__gone = 1; this.dirty.delete(i); }
  live() { const o = []; this.rows.forEach((r, i) => { if (!r.__gone) o.push(i); }); return o; }
  async flush() {
    let n = 0;
    for (const [i, set] of this.dirty) {
      const r = this.rows[i]; if (r.__gone) continue;
      if (!r.id) {
        const names = Object.keys(this.cols).filter((c) => c !== 'id');
        const res = await q('INSERT INTO `' + this.name + '` (`' + names.join('`,`') + '`) VALUES (' + names.map(() => '?').join(',') + ')', names.map((c) => dbOut(this.cols[c], r[c])));
        r.id = res.insertId;
      } else {
        const names = [...set];
        await q('UPDATE `' + this.name + '` SET ' + names.map((c) => '`' + c + '`=?').join(',') + ' WHERE id=?', names.map((c) => dbOut(this.cols[c], r[c])).concat([r.id]));
      }
      n++;
    }
    if (this.deleted.length) { await q('DELETE FROM `' + this.name + '` WHERE id IN (' + this.deleted.map(Number).join(',') + ')'); this.deleted = []; }
    this.dirty = new Map();
    return n;
  }
}

/* ---------- robot memory (Script properties in the old robot) */
async function kvGet(k, def = null) { const r = await one('SELECT v FROM kv WHERE k=?', [k]); return r ? r.v : def; }
async function kvSet(k, v) { await q('INSERT INTO kv (k, v, at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE v=VALUES(v), at=NOW()', [k, String(v)]); }
async function kvJson(k, def = null) { const v = await kvGet(k); if (v === null) return def; try { const j = JSON.parse(v); return j === null ? def : j; } catch (e) { return def; } }
/** true if this event key was already handled (and remembers it) */
async function seen(code, k) {
  const kk = 'RHS_' + code + '_' + U.key(k).slice(0, 80);
  if ((await kvGet(kk)) !== null) return true; await kvSet(kk, U.now()); return false;
}
async function log(job, what, secs = 0, status = 'ok') {
  try { await q('INSERT INTO robot_log (at, job, what, seconds, status) VALUES (NOW(), ?, ?, ?, ?)', [job, String(what).slice(0, 45000), secs, status]); }
  catch (e) { console.error(job, what); }
}
const EV = ['at', 'hub', 'who', 'login', 'trip_id', 'vehicle', 'lr_no', 'action', 'pkgs', 'shortage_damage', 'photo', 'reason', 'release_by', 'note'];
async function event(o) {
  const t = await cols('events');
  await q('INSERT INTO events (`' + EV.join('`,`') + '`) VALUES (' + EV.map(() => '?').join(',') + ')', EV.map((c) => {
    let v = o[c] === undefined ? '' : o[c]; if (c === 'at' && !v) v = U.now();
    if (['lr_no', 'note', 'action'].includes(c)) v = String(v).slice(0, c === 'note' ? 600 : 400);
    return dbOut(t[c], v);
  }));
}
/** one writer at a time (desk taps and the 10-minute tick), across processes too */
async function lock(fn, wait = 25) {
  const conn = await db().getConnection();
  try {
    const [[r]] = await conn.query('SELECT GET_LOCK(?, ?) g', ['brl_hub_desk', wait]);
    if (!Number(r.g)) U.fail('The robot is saving — wait 20 seconds and press again.');
    try { return await fn(); } finally { await conn.query('SELECT RELEASE_LOCK(?)', ['brl_hub_desk']); }
  } finally { conn.release(); }
}
module.exports = { db, q, all, one, cols, dbOut, Tbl, kvGet, kvSet, kvJson, seen, log, event, lock };
