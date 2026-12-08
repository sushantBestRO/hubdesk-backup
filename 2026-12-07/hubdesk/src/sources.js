'use strict';
/* BRL Hub Desk · where the data comes from:
   ERP CNs ← Data Hub "ERP · Dump" (robot 48) · GPS ← Data Hub "GPS · Vehicle now" (+ Intangles webhook) · O2D Orders (read + write-back)
   Geocoding ← Google Geocoding API (config google_maps_key) or OpenStreetMap, cached in geo_cache. */
const fs = require('fs');
const U = require('./util'), D = require('./db'), G = require('./google'), Mst = require('./masters'), cfg = require('./config');
const { cfgv, cfgn } = Mst;

const RK = {   // e-Fleet field names, tried in order — same lists as robot 48
  cn: ['cnno', 'cnnumber', 'lrno', 'lrnumber'], cnDate: ['date', 'cndate', 'lrdate'], office: ['lroffice', 'cnoffice', 'olmlocationname', 'office'],
  party: ['billingparty', 'bpmpartyname', 'partyname', 'party', 'customer'], consignee: ['consignee', 'consigneename'],
  from: ['origin', 'fromstation', 'fromcity', 'from', 'source'], to: ['destination', 'tostation', 'tocity', 'to', 'dest'],
  veh: ['vehicleno', 'vehiclenumber', 'truckno'], vtype: ['vehicletype', 'vehtype'],
  pkgs: ['noofpieces', 'noofpkgs', 'pkgs', 'packages', 'pieces'], wt: ['actualweight', 'actualwt', 'grossweight', 'weight', 'chargedweight', 'chargeweight', 'totalweight'],
  ewb: ['ewaybillno', 'ewaybillnumber', 'ewbno', 'ewaybill', 'ewbnumber'], ewbValid: ['ewayvalidupto', 'ewbvalidupto', 'ewaybillvalidupto', 'validupto', 'ewbvaliddate'],
  pin: ['consigneepincode', 'topincode', 'destpincode', 'deliverypincode', 'pincode'], active: ['isactive'] };
const RK_EXTRA = ['crossingvehicleno', 'crossingvehicletype', 'tcmcityname', 'cnepmpartyname', 'consignor', 'cnrpmpartyname', 'cntype', 'paymenttype', 'paybasis',
  'paymentreceived', 'totalfreight', 'roundedfreight', 'freighttotalroundedvalue', 'basicfreight', 'unloaddate', 'poddate', 'receiveddate', 'reachdate',
  'invoiceno', 'invno', 'invoicenumber', 'invoicenos',   // r15: invoice no. on the CHA arrival notice
  'hvehicleno'];   // r26 (HUB-HT-0017): the line-haul truck on the ERP challan
const dataHubId = () => U.sheetId(cfgv('Data Hub sheet ID (robot 48)', cfg.data_hub_id || ''));
const hdrs = (o) => Object.assign({}, o || {});

/** every ERP CN, all offices, all series → list of rows (header names as in the Data Hub). Only the columns the robot uses are fetched. */
async function readDumpRaw() {
  if (cfg.test_dump_file) return JSON.parse(fs.readFileSync(cfg.test_dump_file, 'utf8'));   // testing only
  const id = dataHubId();
  if (id) {
    const tab = G.tab('ERP · Dump'), head = (await G.get(id, tab + '!3:3', true))[0] || [];
    if (head.length) {
      const want = new Set(RK_EXTRA.concat(...Object.values(RK))), pick = [];
      head.forEach((hh, i) => { const n = String(hh).toLowerCase().replace(/[^a-z0-9]/g, ''); if (hh !== '' && want.has(n)) pick.push([i, String(hh)]); });
      const cols = await G.batchGetCols(id, pick.map(([i]) => { const c = G.col(i); return tab + '!' + c + '4:' + c; }));
      const n = Math.max(0, ...cols.map((c) => c.length)), out = [];
      for (let r = 0; r < n; r++) { const o = {}; pick.forEach(([, hh], k) => { o[hh] = cols[k][r] === undefined ? '' : cols[k][r]; }); out.push(o); }
      return out;
    }
  }
  if (id && !cfg.efleet_headers) throw new Error('Data Hub busy: "ERP · Dump" header row is empty (robot 48 refreshing) — using last good copy');
  if (!cfg.efleet_headers) throw new Error('No ERP source: set "Data Hub sheet ID (robot 48)" in Hub Setup, or efleet_headers in config');
  const to = U.now(), from = to - cfgn('Trip look-back (days)', 12) * 86400;
  const r = await G.http('GET', 'https://besttpiapi.efleetsystems.com/api/TPSBestAI/GetCNDump8006?FromDate=' + U.fmt(from, 'Y-m-d') + '&Todate=' + U.fmt(to, 'Y-m-d'), hdrs(cfg.efleet_headers), null, 180);
  if (r.code !== 200) throw new Error('e-Fleet dump HTTP ' + r.code);
  let j = JSON.parse(r.body); if (typeof j === 'string') j = JSON.parse(j);
  if (Array.isArray(j)) return j;
  for (const k in j) if (Array.isArray(j[k])) return j[k];
  return [];
}

/** vehicle → {lat, lng, place, time, src, status} from the Data Hub GPS tab + Intangles (robot 57) */
async function gps(vm) {
  if (cfg.test_gps_file) { const o = {}, j = JSON.parse(fs.readFileSync(cfg.test_gps_file, 'utf8')); Object.keys(j).forEach((v) => { o[v] = Object.assign({}, j[v], { time: U.date(j[v].time) }); }); return o; }
  const out = {}, id = dataHubId();
  if (id) {
    const v = await G.get(id, G.tab('GPS · Vehicle now') + '!A3:Z'), head = (v[0] || []).map(String), ix = {};
    head.forEach((x, i) => { ix[x] = i; });
    v.slice(1).forEach((r) => {
      const gg = (x) => (ix[x] === undefined ? '' : r[ix[x]] === undefined ? '' : r[ix[x]]);
      const veh = U.veh(gg('Vehicle no.')), t = U.date(gg('Location time')); if (!veh || !t) return;
      out[veh] = { lat: U.num(gg('Latitude')), lng: U.num(gg('Longitude')), place: String(gg('Place')), time: t, src: String(gg('Source')), status: String(gg('Status')) };
    });
  }
  // Own fleet direct from the vendors (20 Nov 2026): the Data Hub had Fleetx / most GTropy trucks as "no API". Newer fix wins.
  const put = (veh, f) => { const v = U.veh(veh); if (!v || !f.time || f.lat === '' || f.lng === '') return; const cur = out[v]; if (!cur || f.time > cur.time) out[v] = f; };
  const fxTok = (String(cfg.fleetx_token || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [String(cfg.fleetx_token || '').trim()])[0];
  if (fxTok) {
    const r = await G.http('GET', 'https://api.fleetx.io/api/v1/analytics/live', { Authorization: 'bearer ' + fxTok }, null, 60);
    if (r.code === 200) { try { (JSON.parse(r.body).vehicles || []).forEach((x) => put(x.vehicleNumber, { lat: U.num(x.latitude), lng: U.num(x.longitude), place: String(x.address || ''), time: x.lastUpdatedAt ? Math.floor(Number(x.lastUpdatedAt) / 1000) : null, src: 'Fleetx', status: String(x.currentStatus || '') })); } catch (e) {} }
  }
  for (const tok of String(cfg.gtropy_company_tokens || '').split(/[,\s]+/).filter(Boolean)) {
    const r = await G.http('GET', 'https://ctyf.co.in/api/companyvehiclelatestinfo?token=' + encodeURIComponent(tok), {}, null, 60);
    if (r.code !== 200) continue;
    try { (JSON.parse(r.body).Vehicle || []).forEach((x) => put(x.VehicleNo, { lat: U.num(x.Lat), lng: U.num(x.Long), place: String(x.Location || ''), time: U.date(String(x.Date || '').replace(/\.\d+$/, '')), src: 'GTropy', status: Number(x.Speed) > 0 ? 'Running' : 'Stopped' })); } catch (e) {}
  }
  if (cfg.intangles_url) {
    const list = Object.keys(vm).filter((x) => /INTANG/i.test(vm[x].device));
    for (let s = 0; s < list.length; s += 30) {
      const part = list.slice(s, s + 30);
      const res = await Promise.all(part.map((x) => G.http('GET', cfg.intangles_url.replace('{veh}', encodeURIComponent(x)), hdrs(cfg.intangles_headers), null, 30)));
      res.forEach((r, k) => {
        if (r.code !== 200) return;
        let j; try { j = JSON.parse(r.body); } catch (e) { return; }
        j = (j && (j.data || j.fix)) || j;
        const lat = U.num(j.lat !== undefined ? j.lat : j.latitude), lng = U.num(j.lng !== undefined ? j.lng : j.lon !== undefined ? j.lon : j.longitude);
        const tt = j.time || j.timestamp || j.ts || j.t_ms || j.updatedAt, t = typeof tt === 'number' ? Math.floor(tt > 1e12 ? tt / 1000 : tt) : U.date(tt);
        if (lat === '' || lng === '' || !t) return;
        const cur = out[part[k]]; if (cur && cur.time > t) return;
        out[part[k]] = { lat, lng, place: String(j.address || j.place || ''), time: t, src: 'Intangles', status: '' };
      });
    }
  }
  return out;
}

/* ---------------------------------------------------------------------------------------------- O2D Orders (Booking / Trailer) */
const O2D = { TAB: 'Orders', HR: 5, FIRST: 6, EXC: 'Exception (stops client mails)', EXC_AT: 'Exception since (auto)', VEH: 'Vehicle no. (ERP)',
  REACHED: 'Reached at', DELIV: 'Delivered at', STATUS: 'Current status (goes to client)', STATUS_AT: 'Status updated at (auto)',
  DELAY: 'Delay reason (if any)', REACH_BY: 'PLANNED · Reach by', POD_LINK: 'POD scan link', POD_AT: 'POD scan received at' };
const O2D_NEW = ['Rewari · trip (robot)', 'Rewari · in at (robot)', 'Rewari · decision (robot)', 'Rewari · hold (robot)', 'Rewari · onward vehicle (robot)', 'Rewari · onward driver (robot)', 'Rewari · last event at (robot)'];
const O2D_DATES = new Set(['Reached at', 'Delivered at', 'Status updated at (auto)', 'PLANNED · Reach by', 'Exception since (auto)', 'POD scan received at', 'Rewari · in at (robot)', 'Rewari · last event at (robot)']);
const o2dIds = () => ({ Booking: U.sheetId(cfgv('Booking O2D sheet ID')), Trailer: U.sheetId(cfgv('Trailer O2D sheet ID')) });

/** LR → 'Booking' / 'Trailer' (column A of both Orders tabs) */
async function o2dIndex(note) {
  const idx = {};
  for (const [desk, id] of Object.entries(o2dIds())) {
    if (!id) continue;
    try { (await G.get(id, G.tab(O2D.TAB) + '!A' + O2D.FIRST + ':A')).forEach((r) => { const k = U.key(r[0]); if (k) idx[k] = desk; }); }
    catch (e) { note.push(desk + ' O2D not readable: ' + U.err(e)); }
  }
  return idx;
}
/** O2D Orders accessor: adds our columns once, buffers cell writes, writes every touched cell in one batch */
class O2DSheet {
  static async open(id) {
    const o = new O2DSheet(); o.id = id; o.at = {}; o.col = {}; o.dirty = new Map();
    const tab = G.tab(O2D.TAB);
    let head = ((await G.get(id, tab + '!' + O2D.HR + ':' + O2D.HR, true))[0] || []).map((x) => String(x).trim());
    const add = O2D_NEW.filter((x) => !head.includes(x));
    if (add.length) {
      const sh = ((await G.meta(id)).sheets || []).map((s) => s.properties).find((s) => s.title === O2D.TAB);
      const need = head.length + add.length - Number((sh && sh.gridProperties && sh.gridProperties.columnCount) || 0);
      if (sh && need > 0) await G.addCols(id, sh.sheetId, need);
      const cells = [[tab + '!' + G.col(head.length) + (O2D.HR - 1), 'ADDED ' + U.fmt(U.now(), 'd-M') + ' · Rewari hub (robot 58) — do not type']];
      add.forEach((x, k) => cells.push([tab + '!' + G.col(head.length + k) + O2D.HR, x]));
      await G.writeCells(id, cells);
      head = head.concat(add);
    }
    head.forEach((x, i) => { if (x && !(x in o.col)) o.col[x] = i; });
    o.vals = await G.get(id, tab + '!A' + O2D.FIRST + ':' + G.col(head.length - 1));
    o.vals.forEach((r, i) => { const k = U.key(r[0]); if (k && o.at[k] === undefined) o.at[k] = i; });
    return o;
  }
  has(x) { return x in this.col; }
  get(i, x) { if (!(x in this.col)) return ''; const v = (this.vals[i] || [])[this.col[x]]; const w = v === undefined || v === null ? '' : v; return O2D_DATES.has(x) ? U.date(w) || '' : w; }
  set(i, x, v) { if (!(x in this.col)) return; (this.vals[i] = this.vals[i] || [])[this.col[x]] = v; this.dirty.set(i + ':' + this.col[x], [i, this.col[x], v, O2D_DATES.has(x)]); }
  async flush() {
    if (!this.dirty.size) return;
    const tab = G.tab(O2D.TAB);
    await G.writeCells(this.id, [...this.dirty.values()].map(([i, c, v, isD]) => [tab + '!' + G.col(c) + (O2D.FIRST + i), isD && v ? U.fmt(U.date(v), 'Y-m-d H:i:s') : v == null ? '' : v]));
    this.dirty = new Map();
  }
}

/* ---------------------------------------------------------------------------------------------- geocoding */
let PLACE = {};
const setPlaces = (p) => { PLACE = p; };
/** place / pincode → {lat, lng} or null (cached for ever in geo_cache, misses too; a failed look-up is tried again next run) */
async function geo(q) {
  q = String(q || '').trim(); if (!q) return null;
  const k = U.key(q).slice(0, 200);
  if (PLACE[k]) return { lat: PLACE[k][0], lng: PLACE[k][1] };
  const r = await D.one('SELECT lat, lng FROM geo_cache WHERE q_key=?', [k]);
  if (r) return r.lat === null ? null : { lat: Number(r.lat), lng: Number(r.lng) };
  let out = null;
  if (cfg.google_maps_key) {
    const res = await G.http('GET', 'https://maps.googleapis.com/maps/api/geocode/json?region=in&address=' + encodeURIComponent(q + ', India') + '&key=' + encodeURIComponent(cfg.google_maps_key));
    let j; try { j = JSON.parse(res.body); } catch (e) { return null; }
    if (res.code !== 200 || !['OK', 'ZERO_RESULTS'].includes(j.status)) return null;
    const l = j.results && j.results[0] && j.results[0].geometry && j.results[0].geometry.location; if (l) out = { lat: Number(l.lat), lng: Number(l.lng) };
  } else {
    await new Promise((res) => setTimeout(res, 1100));   // OpenStreetMap: one look-up a second
    const res = await G.http('GET', 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=' + encodeURIComponent(q), { 'User-Agent': 'BRL-Hub-Desk/2.0 (fms@bestroadways.com)' });
    let j; try { j = JSON.parse(res.body); } catch (e) { return null; }
    if (res.code !== 200 || !Array.isArray(j)) return null;
    if (j[0] && j[0].lat) out = { lat: Number(j[0].lat), lng: Number(j[0].lon) };
  }
  await D.q('INSERT INTO geo_cache (q_key, query, lat, lng, at) VALUES (?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE lat=VALUES(lat), lng=VALUES(lng), at=NOW()', [k, q, out ? out.lat : null, out ? out.lng : null]);
  return out;
}
module.exports = { RK, readDump, gps, O2D, O2D_DATES, o2dIds, o2dIndex, O2DSheet, geo, setPlaces };

/* DUMPCACHE 02-Dec: last good ERP dump kept in memory. Fresh read if the cache is older than 3 min; on an empty / failed read the cache (up to 45 min old) is served instead of an error. */
let _dumpCache = { at: 0, rows: null };
async function readDump() {
  const age = Date.now() - _dumpCache.at;
  if (_dumpCache.rows && age < 3 * 60e3) return _dumpCache.rows;
  try {
    const rows = await readDumpRaw();
    if (rows && rows.length) { _dumpCache = { at: Date.now(), rows }; return rows; }
    if (_dumpCache.rows) return _dumpCache.rows;
    return rows || [];
  } catch (e) {
    if (!_dumpCache.rows || age > 45 * 60e3) throw e;
    console.log('BRL Hub Desk: readDump served cache (' + Math.round(age / 60e3) + ' min old): ' + (e.message || e));
    return _dumpCache.rows;
  }
}
