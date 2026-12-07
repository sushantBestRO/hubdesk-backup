'use strict';
/* BRL Hub Desk · Google Sheets through a service account (no Google login on the server) + plain HTTP helpers.
   config google_sa_json = path to the key file (outside the web folder). Share with its e-mail: hub sheet + Data Hub (Viewer),
   Booking O2D + Trailer O2D (Editor). */
const crypto = require('crypto'), fs = require('fs');
const cfg = require('./config');

/** fetch with a timeout → {code, body} (code 0 = no answer) */
async function http(method, url, headers = {}, body = null, timeoutSec = 60) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutSec * 1000);
  try {
    const r = await fetch(url, { method, headers, body: body === null ? undefined : body, signal: ac.signal, redirect: 'follow' });
    return { code: r.status, body: await r.text() };
  } catch (e) { return { code: 0, body: String(e.message || e) }; }
  finally { clearTimeout(t); }
}
const hdr = (o) => Object.assign({}, o || {});

let tok = null, exp = 0;
async function token() {
  if (tok && Date.now() / 1000 < exp - 60) return tok;
  if (!cfg.google_sa_json || !fs.existsSync(cfg.google_sa_json)) throw new Error('Google service-account key not found (config google_sa_json)');
  const sa = JSON.parse(fs.readFileSync(cfg.google_sa_json, 'utf8')), b64 = (s) => Buffer.from(s).toString('base64url'), now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(head + '.' + claim), sa.private_key).toString('base64url');
  const r = await http('POST', cfg.google_token_url || 'https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded' },
    new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig }).toString());
  let j = {}; try { j = JSON.parse(r.body); } catch (e) {}
  if (!j.access_token) throw new Error('Google token failed: ' + r.body.slice(0, 200));
  tok = j.access_token; exp = now + (Number(j.expires_in) || 3600);
  return tok;
}
async function api(method, url, body = null) {
  if (cfg.google_base) url = url.replace('https://sheets.googleapis.com', cfg.google_base);   // testing only
  const h = { Authorization: 'Bearer ' + (await token()) };
  if (body !== null) { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  let r;
  for (let t = 0; t < 3; t++) {
    r = await http(method, url, h, body, 120);
    if (r.code === 429 || r.code >= 500) { await new Promise((res) => setTimeout(res, (2 + t * 3) * 1000)); continue; }
    break;
  }
  if (r.code >= 300 || r.code === 0) throw new Error('Google Sheets HTTP ' + r.code + ': ' + r.body.slice(0, 240));
  return r.body ? JSON.parse(r.body) : {};
}
const enc = encodeURIComponent;
const BASE = 'https://sheets.googleapis.com/v4/spreadsheets/';
/** values of one range. Unformatted: numbers stay numbers, dates come as serial days (U.date reads them). */
async function get(id, range, formatted = false) {
  return (await api('GET', BASE + id + '/values/' + enc(range) + '?valueRenderOption=' + (formatted ? 'FORMATTED_VALUE' : 'UNFORMATTED_VALUE') + '&dateTimeRenderOption=SERIAL_NUMBER')).values || [];
}
/** several ranges, each read as ONE column → list of arrays */
async function batchGetCols(id, ranges) {
  if (!ranges.length) return [];
  const j = await api('GET', BASE + id + '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=COLUMNS&' + ranges.map((r) => 'ranges=' + enc(r)).join('&'));
  return (j.valueRanges || []).map((v) => (v.values && v.values[0]) || []);
}
async function batchGet(id, ranges) {
  const j = await api('GET', BASE + id + '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&' + ranges.map((r) => 'ranges=' + enc(r)).join('&'));
  return (j.valueRanges || []).map((v) => v.values || []);
}
/** many single cells at once: [[range, value], …] (dates as "yyyy-mm-dd hh:mm:ss" so Sheets keeps them as dates) */
async function writeCells(id, cells) {
  for (let i = 0; i < cells.length; i += 400) {
    await api('POST', BASE + id + '/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: cells.slice(i, i + 400).map((c) => ({ range: c[0], values: [[c[1]]] })) });
  }
}
const meta = (id) => api('GET', BASE + id + '?fields=sheets.properties');
const addCols = (id, sheetIdNo, n) => api('POST', BASE + id + ':batchUpdate', { requests: [{ appendDimension: { sheetId: sheetIdNo, dimension: 'COLUMNS', length: n } }] });
function col(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - m - 1) / 26); } return s; }   // 0 → A
const tab = (name) => "'" + String(name).replace(/'/g, "''") + "'";

module.exports = { http, hdr, token, api, get, batchGet, batchGetCols, writeCells, meta, addCols, col, tab };
