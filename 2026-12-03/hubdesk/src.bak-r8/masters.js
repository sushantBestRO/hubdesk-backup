'use strict';
/* BRL Hub Desk · the P.C's yellow tabs, read from the hub Google Sheet (nobody types in MySQL):
   Hub Setup · Hubs · Doers (PINs in column H) · Vehicle Master · Mail Rules · Booking Contacts · Delivery Instructions · Client Rules.
   Read at most every 5 minutes (and on every tick); the last good copy is kept, so a Google hiccup never stops the desk.
   Call `await load()` once at the start of a request / tick; after that cfgv() and M() are plain synchronous reads. */
const fs = require('fs');
const U = require('./util'), D = require('./db'), G = require('./google'), cfg = require('./config');

let M = null, at = 0;
const TABS = { 'Hub Setup': 'A1:C200', Hubs: 'A4:I60', Doers: 'A4:I200', 'Vehicle Master': 'A4:H2000', 'Mail Rules': 'A4:G80',
  'Booking Contacts': 'A4:F200', 'Delivery Instructions': 'A4:I2000', 'Client Rules': 'A4:C300', 'Local Fleet': 'A4:I500', 'Carting Points': 'A4:F300' };   // last two: JNPT last-mile planning (r4)

async function load(fresh = false) {
  if (cfg.masters_file) { M = parse(JSON.parse(fs.readFileSync(cfg.masters_file, 'utf8'))); return M; }   // test / offline copy
  if (M && !fresh && Date.now() - at < 60000) return M;                                                 // same process: 1 minute
  const cached = await D.kvJson('RH_MASTERS');
  if (!fresh && cached && U.now() - (cached._at || 0) < 300) { M = parse(cached); at = Date.now(); return M; }
  try {
    const id = U.sheetId(cfg.hub_sheet_id); if (!id) throw new Error('config hub_sheet_id is empty');
    const names = Object.keys(TABS), vr = await G.batchGet(id, names.map((t) => G.tab(t) + '!' + TABS[t]));
    const raw = { _at: U.now() }; names.forEach((t, i) => { raw[t] = vr[i] || []; });
    await D.kvSet('RH_MASTERS', JSON.stringify(raw));
    M = parse(raw); at = Date.now(); return M;
  } catch (e) {
    if (cached) { await D.log('MASTERS', 'hub sheet not readable, using last copy: ' + U.err(e), 0, 'warn'); M = parse(cached); at = Date.now(); return M; }
    throw e;
  }
}
function hhmm(v) {
  if (typeof v === 'number') { const m = Math.round(((v % 1) + 1) % 1 * 1440); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  const m = String(v).trim().match(/^(\d{1,2})[:.](\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : String(v).trim();
}
function parse(raw) {
  const c = (r, i) => (r && r[i] !== undefined && r[i] !== null ? r[i] : '');
  const s = (v) => String(v).trim();
  const out = { cfg: {}, hubs: [], doers: {}, veh: {}, rules: {}, book: {}, ins: [], crules: [], fleet: {}, cps: [] };
  (raw['Hub Setup'] || []).forEach((r) => { const k = s(c(r, 0)); if (k) out.cfg[k] = typeof c(r, 1) === 'string' ? s(c(r, 1)) : c(r, 1); });
  // "… at (HH:mm)" settings: Sheets may hold them as a time value (0.4167 = 10:00) or as "9:30" — always compare as zero-padded "HH:mm"
  Object.keys(out.cfg).forEach((k) => { if (/\(HH:mm\)/.test(k)) out.cfg[k] = hhmm(out.cfg[k]); });
  (raw.Hubs || []).forEach((r) => {
    const h = s(c(r, 0)).toUpperCase(); if (!h) return;
    out.hubs.push({ hub: h, role: s(c(r, 1)).toUpperCase(), to: String(c(r, 2)), cc: String(c(r, 3)), lat: U.num(c(r, 4)), lng: U.num(c(r, 5)), radius: Number(c(r, 6)) || 500,
      words: U.words(c(r, 7)), lrWords: U.words(c(r, 8) || c(r, 7)) });
  });
  (raw.Doers || []).forEach((r) => {
    const k = s(c(r, 0)).toUpperCase(); if (!k) return;
    out.doers[k] = { key: k, name: s(c(r, 1)), hub: s(c(r, 2)).toUpperCase(), desig: s(c(r, 3)), mobile: U.mob(c(r, 4)), mail: s(c(r, 5)).toLowerCase(),
      login: String(c(r, 6)).toLowerCase().split(/[,;\s]+/).filter(Boolean), pin: String(c(r, 7)).replace(/\D/g, ''), role: s(c(r, 8)).toUpperCase() };   // r10: column I = JNPT role
  });
  (raw['Vehicle Master'] || []).forEach((r) => {
    const v = U.veh(c(r, 0)); if (!v || /^n/i.test(String(c(r, 7)))) return;
    out.veh[v] = { type: String(c(r, 1)), capKg: U.n0(U.num(c(r, 2))), capCft: U.n0(U.num(c(r, 3))), device: String(c(r, 4)).toUpperCase(), driver: String(c(r, 5)), driverMobile: U.mob(c(r, 6)) };
  });
  (raw['Mail Rules'] || []).forEach((r) => {
    const k = s(c(r, 0)).toUpperCase(); if (!k) return;
    out.rules[k] = { name: String(c(r, 1)), send: /^y/i.test(String(c(r, 2))), to: String(c(r, 3)), cc: String(c(r, 4)), signer: s(c(r, 5)).toUpperCase() };
  });
  (raw['Booking Contacts'] || []).forEach((r) => {
    const k = U.key(c(r, 0)); if (!k) return;
    out.book[k] = { office: s(c(r, 0)), name: s(c(r, 1)), mail: String(c(r, 2)), mobile: U.mob(c(r, 3)), cc: String(c(r, 4)) };
  });
  (raw['Delivery Instructions'] || []).forEach((r) => {
    const k = U.key(c(r, 0)); if (!k || !c(r, 1) || /^done/i.test(String(c(r, 6)))) return;
    out.ins.push({ key: k, type: String(c(r, 1)), amount: U.n0(U.num(c(r, 2))), details: String(c(r, 3)), by: String(c(r, 4)), at: U.date(c(r, 5)) });
  });
  // Local Fleet (JNPT last-mile vehicles): Vehicle no. · Own / attached · Payload kg · Capacity CBM · GPS device · Driver name · Driver mobile · Hub · Active (Y/N)
  (raw['Local Fleet'] || []).forEach((r) => {
    const v = U.veh(c(r, 0)); if (!v || !U.isVeh(v) || /^n/i.test(String(c(r, 8)))) return;
    out.fleet[v] = { veh: v, type: s(c(r, 1)), capKg: U.n0(U.num(c(r, 2))), capCbm: Number(U.num(c(r, 3))) || 0, device: s(c(r, 4)).toUpperCase(), driver: s(c(r, 5)), driverMobile: U.mob(c(r, 6)), hub: s(c(r, 7)).toUpperCase() || 'JNPT' };
  });
  // Carting Points (CFS / yards around JNPT): Name · Also called · Lat · Lng · Radius m · Active (Y/N)
  (raw['Carting Points'] || []).forEach((r) => {
    const n = s(c(r, 0)); if (!n || /^n/i.test(String(c(r, 5)))) return;
    out.cps.push({ name: n, words: U.uniq([n.toUpperCase()].concat(U.words(c(r, 1)))), lat: U.num(c(r, 2)), lng: U.num(c(r, 3)), radius: Number(c(r, 4)) || 1500 });
  });
  (raw['Client Rules'] || []).forEach((r) => { if (!c(r, 0) || !c(r, 1) || /^n/i.test(String(c(r, 2)))) return; out.crules.push({ words: U.words(c(r, 0)), rule: String(c(r, 1)) }); });
  return out;
}
const get = () => { if (!M) throw new Error('masters not loaded'); return M; };
/** Hub Setup value with the robot's default */
function cfgv(k, def = '') { const v = get().cfg[k]; return v !== undefined && v !== '' ? v : def; }
function cfgn(k, def) { const v = Number(cfgv(k, '')); return v ? v : def; }
const hub = (hubs, name) => hubs.find((h) => h.hub === name) || null;

module.exports = { load, get, cfgv, cfgn, hub };
