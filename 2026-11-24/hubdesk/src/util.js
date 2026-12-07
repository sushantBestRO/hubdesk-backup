'use strict';
/* BRL Hub Desk · small helpers — same rules as the robot (key, veh, date parsing, word match …).
   Every time inside the app is a Unix timestamp in SECONDS, or '' when blank. India has no daylight saving, so IST = UTC + 5:30. */

const IST = 19800;   // seconds
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const now = () => Math.floor(Date.now() / 1000);
const key = (v) => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
const veh = key;
const isVeh = (v) => /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/.test(v);
function num(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[^0-9.\-]/g, '');
  if (s === '' || isNaN(Number(s))) return '';
  return Number(s);
}
const n0 = (v) => Number(v) || 0;
const sheetId = (v) => { const m = String(v || '').match(/[-\w]{25,}/); return m ? m[0] : ''; };
const title = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const words = (s) => String(s || '').toUpperCase().split(/[,;|]+/).map((w) => w.trim()).filter(Boolean);
function wordHit(ws, txt) {
  const t = ' ' + String(txt || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ') + ' ';
  return (ws || []).some((w) => w && (t.includes(' ' + w + ' ') || (w.length > 5 && t.includes(w))));
}
function seriesRx(s) { const p = words(s).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return new RegExp('^(' + (p.join('|') || 'JNPT') + ')'); }
function km(a, b, c, d) {
  const R = 6371, r = Math.PI / 180, dLat = (c - a) * r, dLng = (d - b) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
const err = (e) => String((e && e.message) || e).slice(0, 300);
function mailList(s) {
  const out = [];
  String(s || '').toLowerCase().split(/[,;\s]+/).forEach((a) => { a = a.trim(); if (/^[^@\s\[\]]+@[^@\s]+\.[a-z]{2,}$/.test(a) && !out.includes(a)) out.push(a); });
  return out;
}
const mob = (v) => String(v == null ? '' : v).replace(/\D/g, '').slice(-10);
const uniq = (a) => [...new Set(a)];

/** IST wall clock → timestamp */
function mk(y, mo, d, h = 0, mi = 0, se = 0) {
  if (y < 100) y += 2000;
  if (y < 2000 || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return Math.floor(Date.UTC(y, mo - 1, d, h, mi, se) / 1000) - IST;
}
/** any date the sheets / ERP / page / MySQL give us → timestamp (seconds) or '' */
function date(v) {
  if (v === null || v === undefined || v === '' || v === false) return '';
  if (v instanceof Date) return isNaN(v) ? '' : Math.floor(v.getTime() / 1000);
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{5}(\.\d+)?$/.test(v))) {
    const n = Number(v);
    if (n > 30000 && n < 80000) return Math.round((n - 25569) * 86400) - IST;   // Google Sheets serial day (sheet time zone IST)
    if (n > 946684800000) return Math.floor(n / 1000);
    if (n > 946684800) return Math.floor(n);
    return '';
  }
  const s = String(v).trim(); if (!s) return '';
  let m;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+\-]\d{2}:?\d{2})$/.test(s)) { const t = Date.parse(s); return isNaN(t) ? '' : Math.floor(t / 1000); }
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) return mk(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const ap = (h, a) => { h = +h || 0; if (a && /p/i.test(a) && h < 12) h += 12; if (a && /a/i.test(a) && h === 12) h = 0; return h; };
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:[ T]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?)?/i))) return mk(+m[3], +m[2], +m[1], ap(m[4], m[6]), +(m[5] || 0));
  if ((m = s.match(/^(\d{1,2})[ \-]([A-Za-z]{3})[a-z]*[ \-,]+(\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2})\s*(am|pm)?)?/i))) {
    const M = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase());
    if (M < 0 || M % 3) return '';
    return mk(+m[3], M / 3 + 1, +m[1], ap(m[4], m[6]), +(m[5] || 0));
  }
  return '';
}
/** format a timestamp in IST. Tokens: Y y m n d j H G i s A M D N (PHP-like, enough for this app) */
function fmt(ts, f) {
  if (!ts) return '';
  const d = new Date((ts + IST) * 1000), p = (x) => String(x).padStart(2, '0');
  const h = d.getUTCHours(), map = {
    Y: d.getUTCFullYear(), y: p(d.getUTCFullYear() % 100), m: p(d.getUTCMonth() + 1), n: d.getUTCMonth() + 1, d: p(d.getUTCDate()), j: d.getUTCDate(),
    H: p(h), G: h, g: h % 12 || 12, i: p(d.getUTCMinutes()), s: p(d.getUTCSeconds()), A: h < 12 ? 'AM' : 'PM', M: MON[d.getUTCMonth()], D: DAY[d.getUTCDay()], N: d.getUTCDay() || 7 };
  return f.replace(/[YymndjHGgisAMDN]/g, (c) => map[c]);
}
/** '28-Oct 1:05 PM' (— when blank), the format every mail and page uses */
const f = (ts) => { ts = date(ts); return ts ? fmt(ts, 'd-M g:i A') : '—'; };
const day = (ts) => fmt(ts || now(), 'D d M').toUpperCase();
const iso = (ts) => { ts = date(ts); return ts ? fmt(ts, 'Y-m-dTH:i') : ''; };
const ymd = (ts) => (ts ? fmt(ts, 'Ymd') : '');
const hm = (ts) => fmt(ts || now(), 'H:i');
const hrs = (secs) => Math.max(0, Math.floor(secs / 3600));
const inr = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
const sqlDt = (ts) => (ts ? fmt(ts, 'Y-m-d H:i:s') : null);

/** "field names tried in order" lookup on an ERP row (names compared without spaces / case / punctuation) */
function g(o, cands) {
  if (!o.__n) { const m = {}; Object.keys(o).forEach((k) => { m[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = k; }); Object.defineProperty(o, '__n', { value: m, enumerable: false }); }
  for (const c of cands) { const k = o.__n[c]; if (k !== undefined && o[k] !== null && o[k] !== '') return o[k]; }
  return '';
}
function same(a, b, isDate) {
  if (isDate) { const x = date(a), y = date(b); return (!x && !y) || (!!x && !!y && Math.abs(x - y) < 60); }
  return String(a == null ? '' : a) === String(b == null ? '' : b);
}
const uuid = () => require('crypto').randomBytes(16).toString('hex');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** a desk error the page shows as is */
class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };

module.exports = { IST, now, key, veh, isVeh, num, n0, sheetId, title, words, wordHit, seriesRx, km, err, mailList, mob, uniq, mk, date, fmt, f, day, iso, ymd, hm, hrs, inr, sqlDt, g, same, uuid, esc, UserError, fail };
