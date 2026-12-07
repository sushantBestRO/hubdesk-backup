'use strict';
/* BRL Hub Desk · JNPT / DRONAGIRI HUB · release 4 · LAST-MILE PLANNING (21 Nov 2026, Director)
   After the cargo is in our Dronagiri godown the export team has to get it to the CFS / yard the CHA names.
   Demand  = lots: one row per LR in the godown (own truck "Unloaded here" / "Part unloaded" on the JNPT desk, or an ERP CN for the
             JNPT area whose arrival (reach date) is in ERP and that has no delivery date yet, or a CN typed on the desk).
             Waiting for intimation → Intimated (carting point, CHA person, cut-off) → Planned (on a run) → Out → Carted.
   Supply  = Local Fleet tab of the hub sheet (vehicle, payload kg, CBM, driver) + live GPS (GTropy / Fleetx / Data Hub):
             free at hub = inside the hub circle, fresh GPS, no open run.
   Planner = pick lots → the desk shows the best three vehicles (fits the weight and CBM, least wasted capacity, nearest, idle longest)
             → Kuldeep / Anil allot → driver called upstairs → papers (packing list, LR copy, seal) → out → GPS sees it at the CFS →
             carted (tap / POD) → GPS sees it back at the hub → vehicle free again.
   Every step is one tap, stamped in events (hub 'JNPT'); runs and lots are mirrored to the hub sheet (tabs JNPT Lots / JNPT Runs),
   which replaces the local lorry Excel, Anil's register and the paper Local Delivery Register. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), Ml = require('../mail');
const { cfgv, cfgn } = Mst;

const JP = {
  LOT: { WAIT: 'Waiting for intimation', INT: 'Intimated', PLAN: 'Planned', OUT: 'Out for carting', CART: 'Carted', CLOSED: 'Closed' },
  RUN: { PLAN: 'Planned', CALLED: 'Driver called', OUT: 'Out', CFS: 'At CFS', CART: 'Carted', CLOSED: 'Closed' },
  // well-known carting points around JNPT (name → lat, lng); the Carting Points tab of the hub sheet adds / overrides
  CP: { 'NEW T/I': [18.9412, 73.0012], 'JWR': [18.9158, 72.9947], 'CONEX': [18.9304, 73.0068], 'GDL': [18.9349, 72.9894], 'AMEYA': [18.9271, 72.9875], 'POLARIS CFS': [18.9379, 73.0105],
    'CONTINENTAL': [18.9389, 73.0033], 'ASHTE': [18.9183, 73.0286], 'OLD MSK': [18.9342, 72.9950], 'SPEEDY': [18.9226, 72.9931], 'ULA': [18.9254, 72.9796], 'BALMER LAWRIE': [18.9456, 72.9992],
    'PUNJAB CONWARE': [18.9387, 72.9976], 'CWC': [18.9492, 72.9901], 'JNPT GATE': [18.9500, 72.9500], 'NSICT': [18.9485, 72.9519], 'GTI': [18.9445, 72.9482], 'BMCT': [18.9333, 72.9350] } };

const DDL_LOTS = `CREATE TABLE IF NOT EXISTS jnpt_lots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  lr_no VARCHAR(40) NOT NULL UNIQUE,
  src VARCHAR(30) DEFAULT '',
  trip_key VARCHAR(80) DEFAULT '',
  cn_date DATETIME NULL,
  office VARCHAR(120) DEFAULT '',
  consignor VARCHAR(200) DEFAULT '',
  party VARCHAR(200) DEFAULT '',
  consignee VARCHAR(200) DEFAULT '',
  destination VARCHAR(200) DEFAULT '',
  pkgs INT NULL,
  pkgs_here INT NULL,
  weight_kg DECIMAL(12,2) NULL,
  cbm DECIMAL(10,3) NULL,
  ewb VARCHAR(20) DEFAULT '',
  bay VARCHAR(60) DEFAULT '',
  arrived_at DATETIME NULL,
  arrived_by VARCHAR(120) DEFAULT '',
  status VARCHAR(40) DEFAULT '',
  carting_point VARCHAR(120) DEFAULT '',
  cp_lat DECIMAL(10,6) NULL,
  cp_lng DECIMAL(10,6) NULL,
  cha_person VARCHAR(120) DEFAULT '',
  cha_mobile VARCHAR(12) DEFAULT '',
  cutoff_at DATETIME NULL,
  intimated_at DATETIME NULL,
  intimated_by VARCHAR(80) DEFAULT '',
  run_no VARCHAR(30) DEFAULT '',
  out_at DATETIME NULL,
  carted_at DATETIME NULL,
  carted_by VARCHAR(120) DEFAULT '',
  erp_delivered_at DATETIME NULL,
  flag VARCHAR(300) DEFAULT '',
  note VARCHAR(400) DEFAULT '',
  updated_at DATETIME NULL,
  updated_by VARCHAR(80) DEFAULT '',
  KEY k_status (status), KEY k_run (run_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
const DDL_RUNS = `CREATE TABLE IF NOT EXISTS jnpt_runs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  run_no VARCHAR(30) NOT NULL UNIQUE,
  vehicle_no VARCHAR(16) NOT NULL,
  driver VARCHAR(120) DEFAULT '',
  driver_mobile VARCHAR(12) DEFAULT '',
  carting_point VARCHAR(120) DEFAULT '',
  cp_lat DECIMAL(10,6) NULL,
  cp_lng DECIMAL(10,6) NULL,
  cha_person VARCHAR(120) DEFAULT '',
  cha_mobile VARCHAR(12) DEFAULT '',
  lots TEXT,
  lot_count INT DEFAULT 0,
  pkgs INT NULL,
  weight_kg DECIMAL(12,2) NULL,
  cbm DECIMAL(10,3) NULL,
  cap_kg DECIMAL(12,2) NULL,
  cap_cbm DECIMAL(10,3) NULL,
  fill_pct INT NULL,
  seal_no VARCHAR(80) DEFAULT '',
  bay VARCHAR(60) DEFAULT '',
  status VARCHAR(30) DEFAULT '',
  suggest_rank VARCHAR(20) DEFAULT '',
  suggest_why VARCHAR(300) DEFAULT '',
  planned_at DATETIME NULL,
  planned_by VARCHAR(80) DEFAULT '',
  called_at DATETIME NULL,
  called_by VARCHAR(80) DEFAULT '',
  out_at DATETIME NULL,
  out_by VARCHAR(80) DEFAULT '',
  at_cfs_at DATETIME NULL,
  at_cfs_by VARCHAR(80) DEFAULT '',
  carted_at DATETIME NULL,
  carted_by VARCHAR(120) DEFAULT '',
  pod_photo VARCHAR(400) DEFAULT '',
  back_at DATETIME NULL,
  gps_now VARCHAR(300) DEFAULT '',
  gps_time DATETIME NULL,
  km_to_cp DECIMAL(8,1) NULL,
  flag VARCHAR(300) DEFAULT '',
  note VARCHAR(400) DEFAULT '',
  updated_at DATETIME NULL,
  updated_by VARCHAR(80) DEFAULT '',
  KEY k_veh (vehicle_no), KEY k_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
let made = false;
async function tables() {
  if (!made) { await D.q(DDL_LOTS); await D.q(DDL_RUNS); for (const x of ["part_of VARCHAR(60) DEFAULT ''", "cha_status VARCHAR(60) DEFAULT ''", 'cha_status_at DATETIME NULL', "cha_status_by VARCHAR(80) DEFAULT ''", 'cha_demand_on DATETIME NULL', 'returned_at DATETIME NULL', "name_was VARCHAR(300) DEFAULT ''", "express VARCHAR(4) DEFAULT ''"]) { try { await D.q('ALTER TABLE jnpt_lots ADD COLUMN ' + x); } catch (e) { /* already there */ } }
    for (const x of ["veh_more VARCHAR(80) DEFAULT ''", "veh_src VARCHAR(30) DEFAULT ''", 'load_json TEXT NULL']) { try { await D.q('ALTER TABLE jnpt_runs ADD COLUMN ' + x); } catch (e) { /* already there */ } }   // r24
    made = true; }
  const L = await D.Tbl.load('jnpt_lots', "status <> 'Closed' OR updated_at > NOW() - INTERVAL 3 DAY");
  const R = await D.Tbl.load('jnpt_runs', "status <> 'Closed' OR updated_at > NOW() - INTERVAL 3 DAY");
  return { L, R };
}
const lotOpen = (st) => !/^(carted|closed)/i.test(String(st || ''));
const runOpen = (st) => !/^closed/i.test(String(st || ''));
const AREA_RX = /JNPT|NHAVA|NAVA ?SHEVA|NHAVASHEVA|DRONAGIRI|URAN\b|\bCFS\b|JAWAHARLAL|KOPROLI|KARAL|PAGOTE|JASKHAR|CHIRLE|PUNSE/i;

/* ---------------------------------------------------------------------------------------------- masters: local fleet, carting points */
/** Local Fleet tab (A4:I): Vehicle no. · Own / attached · Payload kg · Capacity CBM · GPS device · Driver name · Driver mobile · Hub · Active (Y/N) */
function fleet() { return Mst.get().fleet || {}; }
/** carting points: built-in list + Carting Points tab (Name · Also called · Lat · Lng · Radius m · Active) */
function cps() {
  const out = {}; Object.keys(JP.CP).forEach((n) => { out[U.key(n)] = { name: n, words: [n], lat: JP.CP[n][0], lng: JP.CP[n][1], radius: 1500 }; });
  (Mst.get().cps || []).forEach((c) => { out[U.key(c.name)] = Object.assign(out[U.key(c.name)] || {}, c, { lat: c.lat !== '' ? c.lat : (out[U.key(c.name)] || {}).lat, lng: c.lng !== '' ? c.lng : (out[U.key(c.name)] || {}).lng }); });
  return out;
}
function cpOf(q) {
  const all = cps(), k = U.key(q); if (!k) return null;
  if (all[k]) return all[k];
  for (const c of Object.values(all)) if (U.wordHit(c.words || [c.name], q) || k.includes(U.key(c.name))) return c;
  return null;
}
/** hub point from jnpt.js (Hubs tab row JNPT / DRONAGIRI, or Hub Setup) */
const hubPoint = (hubs) => require('./jnpt').hubPoint(hubs);

/* ---------------------------------------------------------------------------------------------- the tick part */
async function planTick(c, dump, JT) {
  if (/^n/i.test(cfgv('JNPT planning (Y/N)', 'Y'))) return;
  await require('./jnpt_party').tables();   // r15: invoice_no / plan_src lot columns exist before the lots are loaded
  const t0 = U.now(), { L, R } = await tables(), hp = hubPoint(c.hubs);
  lotsFromTrips(c, L, JT);
  c.lineVeh = {}; if (JT) JT.live().forEach((i) => { c.lineVeh[U.veh(JT.get(i, 'vehicle_no'))] = 1; });   // line trucks seen on JNPT trips are never 'unlisted local' candidates
  if (dump.length) await lotsFromErp(c, L, dump);
  try { await require('./jnpt_party').applyPreplans(c, L); } catch (e) { c.note.push('CHA link plans FAILED: ' + U.err(e)); }   // r15
  runsByGps(c, L, R, hp);
  await L.flush(); await R.flush();
  await fleetSnapshot(c, R, hp, JT);
  await dayReport(c, L, R, hp);
  try { await require('./jnpt_branch').tick(c, JT, L); } catch (e) { c.note.push('J4 branch mail FAILED: ' + U.err(e)); }   // r7: one mail per booking branch
  try { await require('./jnpt_party').tick(c, JT); } catch (e) { c.note.push('JNPT party FAILED: ' + U.err(e)); }   // r15: arrival notice per CHA + contacts from robot 50
  try { await require('./jnpt_team').tick(c); } catch (e) { c.note.push('JNPT team group FAILED: ' + U.err(e)); }   // r19: welcome + 6 PM tap check in 'JNPT Delivery Hub Desk'
  try { await require('./jnpt_indent').tick(c); } catch (e) { c.note.push('North requests FAILED: ' + U.err(e)); }   // r17: reminders for truck requests with no vehicle
  try { await require('./jnpt_mail').approvalNudge(c); } catch (e) { c.note.push('JP approval nudge FAILED: ' + U.err(e)); }   // r14: managers told when a customer mail waits
  const open = L.live().filter((i) => lotOpen(L.get(i, 'status'))), cnt = (s) => open.filter((i) => L.get(i, 'status') === s).length;
  c.note.push('JNPT plan ' + open.length + ' lots (waiting ' + cnt(JP.LOT.WAIT) + ', intimated ' + cnt(JP.LOT.INT) + ', planned ' + cnt(JP.LOT.PLAN) + ', out ' + cnt(JP.LOT.OUT) + ') · runs open ' + R.live().filter((i) => runOpen(R.get(i, 'status'))).length + ' ' + (U.now() - t0) + ' s');
}

/** a lot for every LR the JNPT desk left in the godown (Unloaded here / Part unloaded · stays, or pkgs that stay) */
function lotsFromTrips(c, L, JT) {
  if (!JT) return;
  const now = c.now, J = require('./jnpt').JH;
  JT.live().forEach((i) => {
    const dec = JT.get(i, 'decision'); if (dec !== J.ACT.UNL && dec !== J.ACT.PART) return;
    const at = U.date(JT.get(i, 'decided_at')) || U.date(JT.get(i, 'hub_in_at')) || now; if (now - at > 30 * 86400) return;
    let lrs = []; try { lrs = JSON.parse(JT.get(i, 'lr_json') || '[]') || []; } catch (e) { return; }
    lrs.forEach((x) => {
      const whole = x.keep === 'stay' || x.keep === 'local', stay = whole ? Number(x.pkgs) || 0 : Number(x.pkgsStay) || 0; if (!whole && !stay) return;
      let j = L.find('lr_no', x.lr);
      if (j < 0) j = L.append({ lr_no: String(x.lr).trim(), src: (x.keep === 'local' ? 'Line truck ' + JT.get(i, 'vehicle_no') + ' → local lorry' : 'Own truck · ' + JT.get(i, 'vehicle_no')), trip_key: JT.get(i, 'row_key'), status: JP.LOT.WAIT, arrived_at: at, arrived_by: JT.get(i, 'decided_by') || 'JNPT desk', invoice_no: String(x.inv || '').slice(0, 120),
        note: x.keep === 'local' ? 'Shifted from line truck ' + JT.get(i, 'vehicle_no') + ' straight to a local lorry (HUB-HT-0005) — plan the lorry' : '', updated_at: now });
      if (!lotOpen(L.get(j, 'status'))) return;
      const put = (h, v) => { if (v !== undefined && v !== null && v !== '' && L.get(j, h) === '') L.set(j, h, v); };
      put('cn_date', x.d); put('office', x.office); put('consignor', x.cnor); put('party', x.party); put('consignee', x.cons); put('destination', x.dest); put('pkgs', x.pkgs); put('weight_kg', x.kg); put('ewb', x.ewb);
      if (L.get(j, 'pkgs_here') === '' || (Number(L.get(j, 'pkgs_here')) !== stay && !L.get(j, 'run_no') && !L.get(j, 'part_of'))) L.set(j, 'pkgs_here', stay || x.pkgs || '');   // a split lot (HUB-HT-0004) keeps its own packages
      const ex = JT.get(i, 'express') === 'Y' ? 'Y' : ''; if (L.get(j, 'express') !== ex && !/^lot/.test(L.get(j, 'express'))) L.set(j, 'express', ex);   // r24: express truck → its godown LRs are express
      if (x.unl && !L.get(j, 'erp_delivered_at')) erpDone(L, j, x.unl, now);
    });
  });
}
/** ERP: CNs for the JNPT area (any truck, own or hired) whose arrival is in ERP and that have no delivery date → a lot; delivery date → carted */
async function lotsFromErp(c, L, dump) {
  const RK = S.RK, now = c.now, want = /^y/i.test(cfgv('JNPT stock from ERP arrivals (Y/N)', 'Y')), look = now - cfgn('JNPT planning: CNs from last (days)', 15) * 86400;
  const byLr = {}; L.live().forEach((i) => { byLr[U.key(L.get(i, 'lr_no'))] = i; });
  for (const o of dump) {
    const cn = String(U.g(o, RK.cn)).trim(), k = U.key(cn); if (!k) continue;
    const unl = U.date(U.g(o, ['unloaddate'])) || U.date(U.g(o, ['poddate']));
    if (byLr[k] !== undefined) { if (unl) [byLr[k]].concat(L.live().filter((j) => L.get(j, 'part_of') && U.key(L.get(j, 'part_of')) === k && j !== byLr[k])).forEach((j) => { if (lotOpen(L.get(j, 'status'))) erpDone(L, j, unl, now); }); continue; }
    if (!want || /^n/i.test(String(U.g(o, RK.active) || 'Y'))) continue;
    const d = U.date(U.g(o, RK.cnDate)); if (!d || d < look || unl) continue;
    const reach = U.date(U.g(o, ['reachdate'])) || U.date(U.g(o, ['receiveddate'])); if (!reach) continue;
    const dest = String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(), cons = String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim();
    if (!AREA_RX.test(dest + ' ' + cons)) continue;
    const j = L.append({ lr_no: cn, src: 'ERP arrival · ' + (U.veh(U.g(o, RK.veh)) || '—'), status: JP.LOT.WAIT, arrived_at: reach, arrived_by: 'ERP reach date', cn_date: d, office: String(U.g(o, RK.office)).trim(),
      consignor: String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim(), party: String(U.g(o, RK.party)).trim(), consignee: cons, destination: dest, pkgs: U.n0(U.g(o, RK.pkgs)), pkgs_here: U.n0(U.g(o, RK.pkgs)),
      weight_kg: U.n0(U.g(o, RK.wt)), ewb: String(U.g(o, RK.ewb)).replace(/\D/g, ''), invoice_no: String(U.g(o, ['invoiceno', 'invno', 'invoicenumber', 'invoicenos']) || '').trim().slice(0, 120), updated_at: now });
    byLr[k] = j;
  }
}
function erpDone(L, j, at, now) {
  const back = U.date(L.get(j, 'returned_at')); if (back && U.date(at) && U.date(at) <= back) return;   // r24: cargo that came back to the godown is not re-carted by an older ERP date
  const st = L.get(j, 'status'); L.set(j, 'erp_delivered_at', at);
  if (st === JP.LOT.OUT || st === JP.LOT.PLAN) { L.set(j, 'status', JP.LOT.CART); L.set(j, 'carted_at', at); L.set(j, 'carted_by', 'Auto · ERP delivery date'); }
  else if (st === JP.LOT.WAIT || st === JP.LOT.INT) { L.set(j, 'status', JP.LOT.CART); L.set(j, 'carted_at', at); L.set(j, 'carted_by', 'Auto · ERP delivery date'); L.set(j, 'flag', 'Delivered in ERP — never planned on the desk'); }
  L.set(j, 'updated_at', now);
}

/** runs: GPS km to the carting point · at CFS when inside its circle · back inside the hub circle → closed, lots carted, vehicle free */
function runsByGps(c, L, R, hp) {
  const now = c.now, freshH = cfgn('GPS fresh within (hours)', 6), cpR = cfgn('JNPT carting point radius (m)', 1500), backH = cfgn('JNPT run: back at hub after (hours out)', 1);
  R.live().forEach((i) => {
    const st = R.get(i, 'status'); if (!runOpen(st)) return;
    const pos = c.gps[U.veh(R.get(i, 'vehicle_no'))]; if (!pos) return;
    R.set(i, 'gps_now', String(pos.place || (pos.lat !== '' ? pos.lat + ', ' + pos.lng : '')).slice(0, 300)); R.set(i, 'gps_time', pos.time);
    if (pos.lat === '' || pos.lng === '' || now - pos.time > freshH * 3600) return;
    const la = Number(R.get(i, 'cp_lat')), ln = Number(R.get(i, 'cp_lng')), kcp = la && ln ? U.km(pos.lat, pos.lng, la, ln) : '', khub = U.km(pos.lat, pos.lng, hp.lat, hp.lng);
    if (kcp !== '') R.set(i, 'km_to_cp', Math.round(kcp * 10) / 10);
    const out = U.date(R.get(i, 'out_at'));
    if (st === JP.RUN.OUT && kcp !== '' && kcp * 1000 <= cpR && out && pos.time > out) { R.set(i, 'status', JP.RUN.CFS); R.set(i, 'at_cfs_at', pos.time); R.set(i, 'at_cfs_by', 'GPS'); R.set(i, 'updated_at', now); }
    if ((st === JP.RUN.OUT || st === JP.RUN.CFS || st === JP.RUN.CART) && out && khub * 1000 <= hp.radius && pos.time - out > backH * 3600) {
      const carted = st === JP.RUN.CART || !!R.get(i, 'carted_at');
      if (!carted) { R.set(i, 'carted_at', U.date(R.get(i, 'at_cfs_at')) || pos.time); R.set(i, 'carted_by', 'Auto · GPS back at the hub'); R.set(i, 'flag', 'Carted by GPS (back at hub) — nobody tapped Carted; please confirm with the driver'); }
      R.set(i, 'status', JP.RUN.CLOSED); R.set(i, 'back_at', pos.time); R.set(i, 'updated_at', now);
      lotsOfRun(L, R.get(i, 'run_no')).forEach((j) => { if (lotOpen(L.get(j, 'status'))) { L.set(j, 'status', JP.LOT.CART); L.set(j, 'carted_at', U.date(R.get(i, 'carted_at')) || pos.time); L.set(j, 'carted_by', carted ? R.get(i, 'carted_by') : 'Auto · GPS back at the hub'); L.set(j, 'updated_at', now); } });
    }
  });
}
/** 'dd/mm', 'dd/mm/yy(yy)', 'today', 'tomorrow' or a yyyy-mm-dd → start of that day (IST) */
function dmy(v, now) {
  const s = String(v || '').trim().toLowerCase(); if (!s) return '';
  if (/^(today|aaj)$/.test(s)) return U.date(U.fmt(now, 'Y-m-d') + ' 00:00'); if (/^(tomorrow|kal)$/.test(s)) return U.date(U.fmt(now + 86400, 'Y-m-d') + ' 00:00');
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return U.date(m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') + ' 00:00');
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/); if (!m) return '';
  const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : U.fmt(now, 'Y'); return U.date(y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') + ' 00:00') || '';
}
const lotsOfRun = (L, run) => L.live().filter((j) => L.get(j, 'run_no') === run);
/** r24: every vehicle of a run — the main one plus the second lorry typed at allot (two lorries for one lot) */
const runVehs = (RR, i) => [U.veh(RR.get(i, 'vehicle_no'))].concat(String(RR.get(i, 'veh_more') || '').split(/\s*,\s*/).map(U.veh)).filter(Boolean);
/** r24: take m packages of lot j into a new part <base>-Pn (same LR, same intimation); returns the new part's lr_no */
async function splitOff(L, j, m, extra, now, name) {
  const lr = L.get(j, 'lr_no'), base = L.get(j, 'part_of') || lr, have = Number(L.get(j, 'pkgs_here')) || Number(L.get(j, 'pkgs')) || 0;
  let n = 2; while (L.live().some((x) => U.key(L.get(x, 'lr_no')) === U.key(base + '-P' + n)) || await D.one('SELECT id FROM jnpt_lots WHERE lr_no=?', [base + '-P' + n])) n++;   // never re-use an old part number (lr_no is UNIQUE)
  const child = {}; ['src', 'status', 'arrived_at', 'arrived_by', 'cn_date', 'office', 'consignor', 'party', 'consignee', 'destination', 'pkgs', 'weight_kg', 'ewb', 'bay', 'carting_point', 'cp_lat', 'cp_lng', 'cha_person', 'cha_mobile', 'cutoff_at', 'intimated_at', 'intimated_by', 'trip_key', 'invoice_no', 'express', 'name_was'].forEach((h) => { child[h] = L.get(j, h); });
  const cbm = Number(L.get(j, 'cbm')) || 0;
  L.append(Object.assign(child, { lr_no: base + '-P' + n, part_of: base, pkgs_here: m, cbm: cbm ? Math.round(cbm * m / have * 10) / 10 : '', run_no: '', updated_at: now, updated_by: name }, extra || {}));
  L.set(j, 'pkgs_here', have - m); L.set(j, 'part_of', base); if (cbm) L.set(j, 'cbm', Math.round(cbm * (have - m) / have * 10) / 10);
  return base + '-P' + n;
}

/** live state of every local vehicle, kept in kv for the desk (no GPS call per page load) + unlisted trucks seen near the hub */
async function fleetSnapshot(c, R, hp, JT) {
  const now = c.now, F = fleet(), line = Mst.get().veh || {}, freshH = cfgn('GPS fresh within (hours)', 6), nearKm = cfgn('JNPT local fleet: seen within (km)', 25);
  const busy = {}; R.live().forEach((i) => { if (runOpen(R.get(i, 'status'))) runVehs(R, i).forEach((v) => { busy[v] = R.get(i, 'run_no'); }); });
  const snap = {}, seen = (await D.kvJson('JNPT_SEEN', {})) || {};
  Object.keys(F).forEach((v) => {
    const f = F[v], pos = c.gps[v] || null, fresh = !!(pos && pos.lat !== '' && now - pos.time <= freshH * 3600);
    const km = fresh ? U.km(pos.lat, pos.lng, hp.lat, hp.lng) : '', inHub = fresh && km * 1000 <= hp.radius, moving = !!(pos && /run|moving/i.test(String(pos.status || '')));
    const state = busy[v] ? 'On run' : !pos ? 'No GPS' : !fresh ? 'GPS old' : inHub && !moving ? 'Free at hub' : inHub ? 'At hub · moving' : 'Away';
    const prev = (c.fleetPrev || {})[v] || {}, idleSince = state === 'Free at hub' ? (prev.state === 'Free at hub' && prev.idleSince ? prev.idleSince : pos.time) : '';
    snap[v] = { veh: v, type: f.type, capKg: f.capKg, capCbm: f.capCbm, driver: f.driver, mobile: f.driverMobile, state, run: busy[v] || '', km: km === '' ? '' : Math.round(km * 10) / 10,
      place: pos ? String(pos.place || '').slice(0, 120) : '', gpsAt: pos ? pos.time : '', src: pos ? pos.src : '', idleSince };
  });
  // r12 (HUB-HT-0005): a north line truck that is free at the hub can be allotted for a local trip — it shows in the planner next to the local fleet
  if (JT && !/^n/i.test(cfgv('JNPT line trucks in planner (Y/N)', 'Y'))) {
    const J = require('./jnpt').JH, winH = cfgn('JNPT line truck for local runs: free within (hours)', 24);
    JT.live().sort((a, b) => (U.date(JT.get(b, 'free_at')) || 0) - (U.date(JT.get(a, 'free_at')) || 0)).forEach((i) => {
      const v = U.veh(JT.get(i, 'vehicle_no')); if (!v || snap[v]) return;
      const fa = U.date(JT.get(i, 'free_at')), freeNow = JT.get(i, 'status') === J.ST.FREE && fa && now - fa <= winH * 3600 && !/new CN/i.test(JT.get(i, 'free_by'));
      // r24 (3 Dec meeting, Delhi truck example): a line truck standing at the hub, held, or just sent on direct delivery is offered too — the desk often puts godown cargo on it
      const tst = JT.get(i, 'status'), dAt = U.date(JT.get(i, 'decided_at')) || U.date(JT.get(i, 'hub_in_at')), alsoAt = !/^n/i.test(cfgv('JNPT line trucks in planner: also at hub / out (Y/N)', 'Y'));
      const atHubNow = alsoAt && (tst === J.ST.AT || tst === J.ST.HELD) && JT.get(i, 'hub_in_at'), outNow = alsoAt && tst === J.ST.OUT && dAt && now - dAt <= winH * 3600;
      if (!freeNow && !busy[v] && !atHubNow && !outNow) return;   // reloaded by the booking team, or freed long ago → not offered (unless it is on a local run right now)
      const vm = line[v] || {}, pos = c.gps[v] || null, fresh = !!(pos && pos.lat !== '' && now - pos.time <= freshH * 3600);
      const km = fresh ? U.km(pos.lat, pos.lng, hp.lat, hp.lng) : '', inHub = fresh && km * 1000 <= hp.radius, moving = !!(pos && /run|moving/i.test(String(pos.status || '')));
      const state = busy[v] ? 'On run' : !pos ? 'No GPS' : !fresh ? 'GPS old' : inHub && !moving ? 'Free at hub' : inHub ? 'At hub · moving' : 'Away';
      const prev = (c.fleetPrev || {})[v] || {}, idleSince = state === 'Free at hub' ? (prev.state === 'Free at hub' && prev.idleSince ? prev.idleSince : (fa || pos.time)) : '';
      snap[v] = { veh: v, type: 'Line truck' + (vm.type ? ' · ' + vm.type : '') + (freeNow ? ' · free ' + U.f(fa) : atHubNow ? ' · ' + tst.toLowerCase() : outNow ? ' · out for ' + String(JT.get(i, 'decision') || 'delivery').toLowerCase() : ''), lineSt: freeNow ? 'free' : atHubNow ? 'at hub' : outNow ? 'out' : '', capKg: vm.capKg || '', capCbm: '', driver: vm.driver || '', mobile: vm.driverMobile || '', state, run: busy[v] || '',
        km: km === '' ? '' : Math.round(km * 10) / 10, place: pos ? String(pos.place || '').slice(0, 120) : '', gpsAt: pos ? pos.time : '', src: pos ? pos.src : '', idleSince, line: true, trip: JT.get(i, 'row_key') };
    });
  }
  Object.keys(c.gps).forEach((v) => {   // trucks with a GPS device that stand near the hub and are in no tab yet → the Fleet screen lists them to add
    if (F[v] || line[v] || (c.lineVeh || {})[v]) return; const pos = c.gps[v]; if (!pos || pos.lat === '' || now - pos.time > 86400) return;
    const km = U.km(pos.lat, pos.lng, hp.lat, hp.lng); if (km > nearKm) return;
    seen[v] = { first: (seen[v] || {}).first || pos.time, last: pos.time, place: String(pos.place || '').slice(0, 80), src: pos.src, days: ((seen[v] || {}).days || 0) + (U.ymd(pos.time) !== (seen[v] || {}).lastDay ? 1 : 0), lastDay: U.ymd(pos.time) };
  });
  Object.keys(seen).forEach((v) => { if (F[v] || now - (seen[v].last || 0) > 14 * 86400) delete seen[v]; });
  await D.kvSet('JNPT_FLEET', JSON.stringify({ at: now, fleet: snap })); await D.kvSet('JNPT_SEEN', JSON.stringify(seen));
}
async function fleetLive() { const o = (await D.kvJson('JNPT_FLEET', null)) || { at: 0, fleet: {} }; return o; }

/* ---------------------------------------------------------------------------------------------- the planner: which vehicle fits */
/** need = {kg, cbm, pkgs}; returns every local vehicle scored: fits first (least wasted payload, nearest, idle longest), then the rest with why not */
function rank(need, snap, now) {
  const tol = cfgn('JNPT planning: overload tolerance (%)', 0) / 100, list = [];
  Object.values(snap).forEach((f) => {
    const why = [], no = [];
    const capKg = Number(f.capKg) || 0, capCbm = Number(f.capCbm) || 0;
    if (f.state === 'On run') no.push('on run ' + f.run);
    else if (f.state === 'No GPS' || f.state === 'GPS old') why.push(f.state === 'No GPS' ? 'no GPS — ask where it is' : 'GPS ' + U.hrs(now - U.date(f.gpsAt)) + ' h old');
    else if (f.state === 'Away') why.push('away · ' + f.km + ' km from hub' + (f.place ? ' · ' + f.place : ''));
    if (f.line) why.push(f.lineSt === 'at hub' ? 'line truck at hub — decide its own cargo first' : f.lineSt === 'out' ? 'line truck out on its own delivery — only if it has space' : 'line truck from the north — booking team gets it back after this run');
    if (!['On run', 'No GPS', 'GPS old', 'Away'].includes(f.state)) why.push(f.state === 'Free at hub' ? 'free at hub' + (f.idleSince ? ' since ' + U.f(f.idleSince) : '') : 'at hub, moving');
    if (!capKg) why.push(f.line ? 'payload not in Vehicle Master' : 'payload not typed in Local Fleet'); else if (need.kg > capKg * (1 + tol)) no.push('over by ' + U.inr(need.kg - capKg) + ' kg (payload ' + U.inr(capKg) + ')');
    else why.push(Math.round((need.kg / capKg) * 100) + '% of ' + U.inr(capKg) + ' kg');
    if (capCbm && need.cbm) { if (need.cbm > capCbm * 1.02) no.push('over by ' + (need.cbm - capCbm).toFixed(1) + ' CBM (' + capCbm + ' CBM)'); else why.push(Math.round((need.cbm / capCbm) * 100) + '% of ' + capCbm + ' CBM'); }
    const fits = !no.length && capKg > 0 && f.state === 'Free at hub';
    const score = (fits ? 0 : no.length ? 2e9 : 1e9) + (capKg ? Math.max(0, capKg - need.kg) : 5e5) + (Number(f.km) || 0) * 10 - (f.idleSince ? Math.min(12, U.hrs(now - U.date(f.idleSince))) : 0);
    list.push(Object.assign({}, f, { fits, score, why: (no.length ? no : why).join(' · ') }));
  });
  return list.sort((a, b) => a.score - b.score);
}

/* ---------------------------------------------------------------------------------------------- desk side */
function lotView(L, j, now) {
  const g = (h) => L.get(j, h), arr = U.date(g('arrived_at'));
  return { lr: g('lr_no'), src: g('src'), status: g('status'), cnor: g('consignor'), party: g('party'), cons: g('consignee'), dest: g('destination'), office: g('office'), pkgs: g('pkgs'), here: g('pkgs_here'), kg: g('weight_kg'), cbm: g('cbm'), ewb: g('ewb'), bay: g('bay'),
    arrivedAt: arr ? U.f(arr) : '', arrivedBy: g('arrived_by'), waitH: arr ? U.hrs(now - arr) : '', cp: g('carting_point'), cha: g('cha_person'), chaMob: g('cha_mobile'), cutoff: g('cutoff_at') ? U.f(g('cutoff_at')) : '',
    intimatedAt: g('intimated_at') ? U.f(g('intimated_at')) : '', intimatedBy: g('intimated_by'), run: g('run_no'), outAt: g('out_at') ? U.f(g('out_at')) : '', cartedAt: g('carted_at') ? U.f(g('carted_at')) : '', cartedBy: g('carted_by'), flag: g('flag'), note: g('note'), partOf: g('part_of'),
    planSrc: g('plan_src'), inv: g('invoice_no'), chaSt: g('cha_status'), chaStAt: g('cha_status_at') ? U.f(g('cha_status_at')) : '', chaStBy: g('cha_status_by'), chaOn: g('cha_demand_on') ? U.fmt(U.date(g('cha_demand_on')), 'd/m') : '',
    express: /^(Y|lotY)$/.test(g('express')), returnedAt: g('returned_at') ? U.f(g('returned_at')) : '', nameWas: g('name_was'), waitD: arr ? Math.floor((now - arr) / 86400) : '' };
}
function runView(R, i, now) {
  const g = (h) => R.get(i, h), f = (h) => (g(h) ? U.f(g(h)) : '');
  return { run: g('run_no'), veh: g('vehicle_no'), driver: g('driver'), mobile: g('driver_mobile'), cp: g('carting_point'), cha: g('cha_person'), chaMob: g('cha_mobile'), lots: String(g('lots') || '').split(/\s*,\s*/).filter(Boolean), pkgs: g('pkgs'), kg: g('weight_kg'), cbm: g('cbm'),
    capKg: g('cap_kg'), fill: g('fill_pct'), seal: g('seal_no'), bay: g('bay'), status: g('status'), why: g('suggest_why'), rank: g('suggest_rank'), plannedAt: f('planned_at'), plannedBy: g('planned_by'), calledAt: f('called_at'), outAt: f('out_at'), outBy: g('out_by'),
    atCfsAt: f('at_cfs_at'), atCfsBy: g('at_cfs_by'), cartedAt: f('carted_at'), cartedBy: g('carted_by'), pod: g('pod_photo'), backAt: f('back_at'), place: g('gps_now'), gpsAt: f('gps_time'), kmCp: g('km_to_cp'), flag: g('flag'), note: g('note'),
    hoursOut: g('out_at') && runOpen(g('status')) ? U.hrs(now - U.date(g('out_at'))) : '',
    vehMore: String(g('veh_more') || '').split(/\s*,\s*/).filter(Boolean), vehSrc: g('veh_src'), load: (() => { try { return JSON.parse(g('load_json') || '[]') || []; } catch (e) { return []; } })() };
}
function canAllot(doer) {
  const keys = U.words(cfgv('JNPT allot by (doer keys)', 'KULDEEP, ANIL, VAISHALI')); if (!keys.length) return true;
  return keys.includes(doer.key) || /manager|director|p\.c|head/i.test(doer.desig || '');
}
async function data(R, A) {
  const u = A.user(R); if (!u.doers.length) U.fail('Not allowed');
  const { L, R: RR } = await tables(), now = U.now(), fl = await fleetLive(), seen = (await D.kvJson('JNPT_SEEN', {})) || {};
  const lots = [], runs = [];
  L.rows.forEach((r, j) => { if (r.__gone) return; const x = lotView(L, j, now); if (lotOpen(x.status) || (r.carted_at && U.ymd(U.date(r.carted_at)) === U.ymd(now))) lots.push(x); });
  RR.rows.forEach((r, i) => { if (r.__gone) return; const x = runView(RR, i, now); if (runOpen(x.status) || (r.updated_at && U.ymd(U.date(r.updated_at)) === U.ymd(now))) runs.push(x); });
  const fleetArr = Object.values(fl.fleet || {}).map((f) => Object.assign({}, f, { gpsAt: f.gpsAt ? U.f(f.gpsAt) : '', idleH: f.idleSince ? U.hrs(now - U.date(f.idleSince)) : '' }));
  return { at: U.f(now), fleetAt: fl.at ? U.f(fl.at) : '', lots, runs, fleet: fleetArr, cps: Object.values(cps()).map((c) => c.name).sort(), unlisted: Object.keys(seen).map((v) => Object.assign({ veh: v }, seen[v], { last: U.f(seen[v].last) })).sort((a, b) => (b.days || 0) - (a.days || 0)).slice(0, 30),
    canAllot: u.doers.some(canAllot), mode: String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase(), lotSt: JP.LOT, runSt: JP.RUN };
}
/** suggestion for a set of lots (read-only): need + ranked vehicles */
async function suggest(R, A, p) {
  if (!A.user(R).doers.length) U.fail('Not allowed');
  const { L } = await tables(), now = U.now(), need = needOf(L, p && p.lrs), fl = await fleetLive();
  const list = rank(need, fl.fleet || {}, now).map((f) => Object.assign(f, { gpsAt: f.gpsAt ? U.f(f.gpsAt) : '' }));
  return { need, list, fleetAt: fl.at ? U.f(fl.at) : '', tip: !list.some((x) => x.fits) ? (list.some((x) => /over by/.test(x.why)) ? 'No free vehicle takes the whole lot — split it over two runs, or allot the biggest with the overload noted.' : 'No local vehicle is free at the hub right now (GPS). You can still allot one that is away; it shows as a warning on the run.') : '' };
}
function needOf(L, lrs) {
  const want = (lrs || []).map(U.key), rows = L.live().filter((j) => want.includes(U.key(L.get(j, 'lr_no'))));
  if (!rows.length) U.fail('Pick at least one LR');
  const n = { lrs: rows.map((j) => L.get(j, 'lr_no')), pkgs: 0, kg: 0, cbm: 0, cps: [], chas: [], rows };
  rows.forEach((j) => { n.pkgs += Number(L.get(j, 'pkgs_here')) || Number(L.get(j, 'pkgs')) || 0; const tot = Number(L.get(j, 'pkgs')) || 0, here = Number(L.get(j, 'pkgs_here')) || tot;
    n.kg += Math.round((Number(L.get(j, 'weight_kg')) || 0) * (tot && here < tot ? here / tot : 1)); n.cbm += Number(L.get(j, 'cbm')) || 0;
    if (L.get(j, 'carting_point') && !n.cps.includes(L.get(j, 'carting_point'))) n.cps.push(L.get(j, 'carting_point'));
    if (L.get(j, 'cha_person') && !n.chas.includes(L.get(j, 'cha_person'))) n.chas.push(L.get(j, 'cha_person')); });
  n.cbm = Math.round(n.cbm * 10) / 10; return n;
}
async function nextRunNo() {
  const d = U.fmt(U.now(), 'ymd'), r = await D.one("SELECT run_no FROM jnpt_runs WHERE run_no LIKE ? ORDER BY id DESC LIMIT 1", ['JR' + d + '%']);
  const n = r ? Number(String(r.run_no).slice(-2)) + 1 : 1; return 'JR' + d + '-' + String(n).padStart(2, '0');
}
/** p = {who, act, ...}  acts: addlot · droplot · chaupd (r12) · intimate · lotedit · allot · unplan · called · papers · atcfs · carted · close · reopen · runnote */
async function act(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), name = a.doer.name, ac = String(p.act || ''); let snap = null;
  const res = await D.lock(async () => {
    const { L, R: RR } = await tables(), now = U.now(); let msg = '', evLr = '', evVeh = '', evNote = String(p.note || '');
    const lotsSel = () => { const want = (p.lrs || []).map(U.key), js = L.live().filter((j) => want.includes(U.key(L.get(j, 'lr_no')))); if (!js.length) U.fail('Pick at least one LR'); return js; };
    const runOf = () => { const i = RR.find('run_no', p.run); if (i < 0) U.fail('Run not found — refresh the page'); return i; };
    const touch = (T, i) => { T.set(i, 'updated_at', now); T.set(i, 'updated_by', name); };
    if (ac === 'addlot') {
      const want = U.key(p.lr); if (want.length < 4) U.fail('Type the LR number');
      if (L.live().some((j) => U.key(L.get(j, 'lr_no')).endsWith(want) && lotOpen(L.get(j, 'status')))) U.fail('That LR is already in the godown list');
      const RK = S.RK, hits = (await S.readDump()).filter((o) => U.key(U.g(o, RK.cn)).endsWith(want));
      if (!hits.length) U.fail('LR ' + p.lr + ' is not in ERP (last 15 days) — check the number');
      if (hits.length > 1) U.fail('More than one LR ends with ' + p.lr + ': ' + hits.slice(0, 4).map((o) => U.g(o, RK.cn)).join(', ') + ' — type the full LR');
      const o = hits[0], cn = String(U.g(o, RK.cn)).trim(); let j = L.find('lr_no', cn);
      const vals = { src: 'Desk · ' + name, status: JP.LOT.WAIT, arrived_at: now, arrived_by: name, cn_date: U.date(U.g(o, RK.cnDate)), office: String(U.g(o, RK.office)).trim(), consignor: String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim(),
        party: String(U.g(o, RK.party)).trim(), consignee: String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim(), destination: String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(), pkgs: U.n0(U.g(o, RK.pkgs)),
        pkgs_here: Number(p.pkgs) || U.n0(U.g(o, RK.pkgs)), weight_kg: U.n0(U.g(o, RK.wt)), ewb: String(U.g(o, RK.ewb)).replace(/\D/g, ''), run_no: '', carted_at: '', carted_by: '', flag: '', erp_delivered_at: '' };
      if (j < 0) j = L.append(Object.assign({ lr_no: cn }, vals)); else Object.keys(vals).forEach((h) => L.set(j, h, vals[h]));
      touch(L, j); msg = cn + ' added to the godown list · ' + vals.pkgs_here + ' pkgs'; evLr = cn;
    } else if (ac === 'droplot') {
      const js = lotsSel(); js.forEach((j) => { if (L.get(j, 'run_no')) U.fail(L.get(j, 'lr_no') + ' is on run ' + L.get(j, 'run_no') + ' — take it off the run first'); L.set(j, 'status', JP.LOT.CLOSED); L.set(j, 'flag', 'Removed on desk: ' + (p.note || 'not in godown')); touch(L, j); });
      msg = js.length + ' LR removed from the godown list'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', ');
    } else if (ac === 'split') {   // HUB-HT-0004: one LR needs two (or more) local lorries — split its packages into parts, allot each part to its own lorry
      const js = lotsSel(); if (js.length !== 1) U.fail('Pick one LR to split');
      const j = js[0], lr = L.get(j, 'lr_no'), base = L.get(j, 'part_of') || lr; if (L.get(j, 'run_no')) U.fail(lr + ' is on run ' + L.get(j, 'run_no') + ' — take it off the run first');
      const have = Number(L.get(j, 'pkgs_here')) || Number(L.get(j, 'pkgs')) || 0, m = Math.round(Number(p.pkgs) || 0);
      if (!have) U.fail('Type the packages of ' + lr + ' first (Edit)'); if (m < 1 || m >= have) U.fail('Packages for the other lorry must be between 1 and ' + (have - 1));
      const pn = await splitOff(L, j, m, { note: 'Part of ' + base + ' (split on desk by ' + name + ')' }, now, name); touch(L, j); const n = pn.split('-P').pop();
      msg = lr + ' split: ' + (have - m) + ' pkgs stay on ' + lr + ' · ' + m + ' pkgs on ' + base + '-P' + n + '. Now plan a lorry for each.'; evLr = lr + ' → ' + base + '-P' + n; evNote = (have - m) + ' + ' + m + ' pkgs';
    } else if (ac === 'join') {   // undo a split: the part's packages go back to the LR
      const js = lotsSel(); if (js.length !== 1) U.fail('Pick the part to join back'); const j = js[0], base = L.get(j, 'part_of'), lr = L.get(j, 'lr_no');
      if (!base || U.key(base) === U.key(lr)) U.fail('Pick the extra part (…-P2) to join back'); if (L.get(j, 'run_no')) U.fail(lr + ' is on run ' + L.get(j, 'run_no') + ' — take it off the run first');
      const pj = L.live().find((x) => U.key(L.get(x, 'lr_no')) === U.key(base) && lotOpen(L.get(x, 'status'))); if (pj === undefined) U.fail(base + ' is not open any more');
      if (L.get(pj, 'run_no')) U.fail(base + ' is on run ' + L.get(pj, 'run_no') + ' — take it off the run first');
      L.set(pj, 'pkgs_here', (Number(L.get(pj, 'pkgs_here')) || 0) + (Number(L.get(j, 'pkgs_here')) || 0)); if (Number(L.get(j, 'cbm'))) L.set(pj, 'cbm', Math.round(((Number(L.get(pj, 'cbm')) || 0) + Number(L.get(j, 'cbm'))) * 10) / 10);
      if (!L.live().some((x) => x !== j && L.get(x, 'part_of') && U.key(L.get(x, 'part_of')) === U.key(base) && U.key(L.get(x, 'lr_no')) !== U.key(base) && lotOpen(L.get(x, 'status')))) L.set(pj, 'part_of', '');
      L.set(j, 'status', JP.LOT.CLOSED); L.set(j, 'flag', 'Joined back into ' + base + ' by ' + name); touch(L, j); touch(L, pj);
      msg = lr + ' joined back into ' + base + ' · ' + L.get(pj, 'pkgs_here') + ' pkgs'; evLr = lr + ' → ' + base;
    } else if (ac === 'intimate') {
      const js = lotsSel(), cpName = String(p.cp || '').trim(); if (!cpName) U.fail('Type the carting point (CFS / yard)');
      const cp = cpOf(cpName); let lat = cp ? cp.lat : '', lng = cp ? cp.lng : '';
      if (lat === '' || lat === undefined) { const g = await S.geo(cpName + ' CFS Nhava Sheva'); if (g) { lat = g.lat; lng = g.lng; } }
      const cut = p.cutoff ? U.date(String(p.cutoff).replace('T', ' ')) : '';
      js.forEach((j) => { if (L.get(j, 'run_no')) U.fail(L.get(j, 'lr_no') + ' is already on run ' + L.get(j, 'run_no'));
        L.set(j, 'carting_point', cp ? cp.name : cpName.slice(0, 120)); L.set(j, 'cp_lat', lat === '' ? '' : lat); L.set(j, 'cp_lng', lng === '' ? '' : lng); L.set(j, 'cha_person', String(p.cha || '').slice(0, 120)); L.set(j, 'cha_mobile', U.mob(p.chaMob));
        L.set(j, 'cutoff_at', cut || ''); L.set(j, 'intimated_at', now); L.set(j, 'intimated_by', name); if (p.cbm !== undefined && p.cbm !== '') L.set(j, 'cbm', Number(p.cbm) || ''); if (p.bay) L.set(j, 'bay', String(p.bay).slice(0, 60));
        L.set(j, 'status', JP.LOT.INT); touch(L, j); });
      msg = js.length + ' LR → ' + (cp ? cp.name : cpName) + (p.cha ? ' · ' + p.cha : '') + (cut ? ' · cut-off ' + U.f(cut) : '') + '. Now plan a vehicle.'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', ');
      evNote = 'Carting point ' + (cp ? cp.name : cpName) + (lat === '' ? ' (no map point — add it to Carting Points tab)' : '') + (p.cha ? ' · CHA ' + p.cha + ' ' + U.mob(p.chaMob) : '');
    } else if (ac === 'chaupd') {   // r12: the answers the desk typed in the BEST Export group — now a tap on the LR, posted to the group by the robot
      const C = require('./wagroup_jnpt').CHA, st = C[String(p.st || '').toUpperCase()]; if (!st) U.fail('Choose the CHA update');
      const js = lotsSel(); let on = '';
      if (st === C.DEMAND || st === C.DELIVERED) { on = dmy(p.on, now); if (!on) U.fail('Type the date (dd/mm)'); }
      js.forEach((j) => { if (st !== C.DELIVERED && L.get(j, 'run_no')) U.fail(L.get(j, 'lr_no') + ' is already on run ' + L.get(j, 'run_no'));
        L.set(j, 'cha_status', st); L.set(j, 'cha_status_at', now); L.set(j, 'cha_status_by', name); L.set(j, 'cha_demand_on', on || '');
        if (p.cha) L.set(j, 'cha_person', String(p.cha).slice(0, 120)); if (p.chaMob) L.set(j, 'cha_mobile', U.mob(p.chaMob));
        if (st === C.DELIVERED) { L.set(j, 'status', JP.LOT.CART); L.set(j, 'carted_at', on); L.set(j, 'carted_by', name + ' · already delivered'); }
        touch(L, j); });
      msg = js.length + ' LR · ' + st + (on ? ' ' + U.fmt(on, 'd/m') : '') + ' · posted to the export group.'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', '); evNote = st + (on ? ' ' + U.fmt(on, 'd/m') : '');
    } else if (ac === 'lotedit') {
      const js = lotsSel(); js.forEach((j) => { if (p.cbm !== undefined) L.set(j, 'cbm', p.cbm === '' ? '' : Number(p.cbm) || ''); if (p.pkgs !== undefined && p.pkgs !== '') L.set(j, 'pkgs_here', Number(p.pkgs) || 0); if (p.bay !== undefined) L.set(j, 'bay', String(p.bay).slice(0, 60)); if (p.note !== undefined) L.set(j, 'note', String(p.note).slice(0, 400)); touch(L, j); });
      msg = 'Saved.'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', ');
    } else if (ac === 'allot') {
      if (!canAllot(a.doer)) U.fail('Only ' + cfgv('JNPT allot by (doer keys)', 'KULDEEP, ANIL, VAISHALI') + ' can allot a vehicle (Hub Setup: JNPT allot by).');
      const v = U.veh(p.veh); if (!U.isVeh(v)) U.fail('Type the vehicle number correctly (e.g. MH46AB1234)');
      const v2 = p.veh2 ? U.veh(p.veh2) : ''; if (v2 && !U.isVeh(v2)) U.fail('Second lorry: type the vehicle number correctly'); if (v2 === v) U.fail('The two lorries are the same number');
      [v, v2].filter(Boolean).forEach((x) => { const on = RR.live().filter((i) => runOpen(RR.get(i, 'status')) && runVehs(RR, i).includes(x)); if (on.length) U.fail(x + ' is already on run ' + RR.get(on[0], 'run_no') + ' — close that run first'); });
      const vtype = /^m/i.test(p.vtype || '') ? 'Market' : /^li/i.test(p.vtype || '') ? 'Line' : /^lo/i.test(p.vtype || '') ? 'Local' : '';   // r24: vehicle typed on the desk
      const need = needOf(L, p.lrs); need.rows.forEach((j) => { if (L.get(j, 'run_no')) U.fail(L.get(j, 'lr_no') + ' is already on run ' + L.get(j, 'run_no')); if (L.get(j, 'status') === JP.LOT.WAIT && !p.cp) U.fail(L.get(j, 'lr_no') + ' has no intimation yet — give the carting point first'); });
      const fl = (await fleetLive()).fleet || {}, f = fleet()[v] || fl[v] || {}, rk = rank(need, fl, now), pos = rk.findIndex((x) => x.veh === v), pick = rk[pos] || {};
      const cp0 = need.rows.map((j) => L.get(j, 'carting_point')).filter(Boolean)[0] || String(p.cp || '').trim(), cp = cpOf(cp0);
      const lat = need.rows.map((j) => L.get(j, 'cp_lat')).filter((x) => x !== '')[0] || (cp ? cp.lat : ''), lng = need.rows.map((j) => L.get(j, 'cp_lng')).filter((x) => x !== '')[0] || (cp ? cp.lng : '');
      const run = await nextRunNo(), capKg = Number(f.capKg) || Number(p.capKg) || 0, fill = capKg ? Math.round((need.kg / capKg) * 100) : '';
      const i = RR.append({ run_no: run, vehicle_no: v, driver: String(p.driver || f.driver || '').slice(0, 120), driver_mobile: U.mob(p.mobile || f.driverMobile), carting_point: cp ? cp.name : cp0.slice(0, 120), cp_lat: lat === '' ? '' : lat, cp_lng: lng === '' ? '' : lng,
        cha_person: need.rows.map((j) => L.get(j, 'cha_person')).filter(Boolean)[0] || '', cha_mobile: need.rows.map((j) => L.get(j, 'cha_mobile')).filter(Boolean)[0] || '', lots: need.lrs.join(', '), lot_count: need.lrs.length, pkgs: need.pkgs, weight_kg: need.kg, cbm: need.cbm || '',
        cap_kg: capKg || '', cap_cbm: Number(f.capCbm) || '', fill_pct: fill, status: JP.RUN.PLAN, suggest_rank: pos < 0 ? 'not in Local Fleet' : pick.fits ? '#' + (pos + 1) + ' of ' + rk.filter((x) => x.fits).length + ' fit' : 'override', suggest_why: String(pick.why || '').slice(0, 300),
        veh_more: v2, veh_src: pos >= 0 ? (f.line ? 'Line truck' : 'Local fleet') : vtype ? vtype + ' (typed)' : 'Typed',
        planned_at: now, planned_by: name, flag: v2 ? 'Two lorries: ' + v + ' + ' + v2 + ' — tell at Papers given which LR / pkgs went on which lorry' : pos < 0 ? (vtype === 'Market' ? 'Market vehicle typed on the desk' + (capKg ? '' : ' (payload not given)') : vtype === 'Line' ? 'Line truck typed on the desk' : 'Vehicle is not in the Local Fleet tab — add it with payload kg') : f.line ? 'Line truck used for a local trip (booking team gets it back after this run)' + (!pick.fits ? ' · against the planner: ' + pick.why : '') : !pick.fits ? 'Allotted against the planner: ' + pick.why : (need.cps.length > 1 ? 'Lots for different carting points on one run: ' + need.cps.join(' / ') : ''), updated_at: now, updated_by: name });
      need.rows.forEach((j) => { L.set(j, 'run_no', run); L.set(j, 'status', JP.LOT.PLAN); if (!L.get(j, 'carting_point') && cp0) { L.set(j, 'carting_point', cp ? cp.name : cp0); L.set(j, 'cp_lat', lat === '' ? '' : lat); L.set(j, 'cp_lng', lng === '' ? '' : lng); } touch(L, j); });
      msg = run + ' · ' + v + (v2 ? ' + ' + v2 : '') + ' → ' + (cp ? cp.name : cp0) + ' · ' + need.lrs.length + ' LR · ' + need.pkgs + ' pkgs · ' + U.inr(need.kg) + ' kg' + (fill !== '' ? ' (' + fill + '% of payload)' : '') + '. Call the driver up.';
      evLr = need.lrs.join(', '); evVeh = v + (v2 ? ', ' + v2 : ''); evNote = RR.get(i, 'suggest_rank') + ' · ' + RR.get(i, 'suggest_why'); snap = { run: i };
    } else if (ac === 'unplan') {
      const i = runOf(), st = RR.get(i, 'status'); if (st !== JP.RUN.PLAN && st !== JP.RUN.CALLED) U.fail('The run is already out — use Reopen on the run');
      const js = lotsOfRun(L, RR.get(i, 'run_no')), drop = (p.lrs || []).map(U.key), gone = drop.length ? js.filter((j) => drop.includes(U.key(L.get(j, 'lr_no')))) : js;
      gone.forEach((j) => { L.set(j, 'run_no', ''); L.set(j, 'status', L.get(j, 'carting_point') ? JP.LOT.INT : JP.LOT.WAIT); touch(L, j); });
      const left = js.filter((j) => !gone.includes(j));
      if (!left.length) { RR.set(i, 'status', JP.RUN.CLOSED); RR.set(i, 'flag', 'Cancelled on desk by ' + name + (p.note ? ': ' + p.note : '')); msg = RR.get(i, 'run_no') + ' cancelled · ' + gone.length + ' LR back to planning.'; }
      else { const n = needOf(L, left.map((j) => L.get(j, 'lr_no'))); RR.set(i, 'lots', n.lrs.join(', ')); RR.set(i, 'lot_count', n.lrs.length); RR.set(i, 'pkgs', n.pkgs); RR.set(i, 'weight_kg', n.kg); RR.set(i, 'cbm', n.cbm || ''); RR.set(i, 'fill_pct', Number(RR.get(i, 'cap_kg')) ? Math.round((n.kg / Number(RR.get(i, 'cap_kg'))) * 100) : ''); msg = gone.length + ' LR taken off ' + RR.get(i, 'run_no') + ' · ' + left.length + ' stay on it.'; }
      touch(RR, i); evVeh = RR.get(i, 'vehicle_no'); evLr = gone.map((j) => L.get(j, 'lr_no')).join(', ');
    } else if (ac === 'called') {
      const i = runOf(); if (RR.get(i, 'status') !== JP.RUN.PLAN) U.fail('Run is ' + RR.get(i, 'status'));
      RR.set(i, 'status', JP.RUN.CALLED); RR.set(i, 'called_at', now); RR.set(i, 'called_by', name); if (p.driver) RR.set(i, 'driver', String(p.driver).slice(0, 120)); if (p.mobile) RR.set(i, 'driver_mobile', U.mob(p.mobile)); touch(RR, i);
      msg = RR.get(i, 'vehicle_no') + ' · driver called upstairs. Hand over packing list, LR copy and seal, then tap Papers given.'; evVeh = RR.get(i, 'vehicle_no'); evLr = RR.get(i, 'lots');
    } else if (ac === 'papers') {
      const i = runOf(), st = RR.get(i, 'status'); if (st !== JP.RUN.PLAN && st !== JP.RUN.CALLED) U.fail('Run is ' + st);
      if (!String(p.seal || '').trim() && /^y/i.test(cfgv('JNPT run: seal number required (Y/N)', 'Y'))) U.fail('Type the seal number');
      if (!RR.get(i, 'called_at')) { RR.set(i, 'called_at', now); RR.set(i, 'called_by', name); }
      // r24 (3 Dec meeting): which LR / how many pkgs went on which lorry is told here, after loading. Short-loaded pkgs stay in the godown as a part lot.
      const vs = runVehs(RR, i), lots0 = lotsOfRun(L, RR.get(i, 'run_no')), load = [], short = [];
      if (Array.isArray(p.load) && p.load.length) {
        for (const j of lots0) {
          const lr = L.get(j, 'lr_no'), have = Number(L.get(j, 'pkgs_here')) || Number(L.get(j, 'pkgs')) || 0, rows = p.load.filter((x) => U.key(x.lr) === U.key(lr));
          let tot = 0; rows.forEach((x) => { const vv = U.veh(x.veh) || vs[0]; if (!vs.includes(vv)) U.fail(lr + ': lorry ' + x.veh + ' is not on this run'); const n = x.pkgs === '' || x.pkgs === undefined ? '' : Math.round(Number(x.pkgs)); if (n !== '' && !(n >= 0)) U.fail(lr + ': packages must be a number'); load.push({ lr, veh: vv, pkgs: n }); tot += n === '' ? 0 : n; });
          if (!rows.length) load.push({ lr, veh: vs[0], pkgs: '' });
          if (have && tot > have) U.fail(lr + ': ' + tot + ' pkgs loaded but only ' + have + ' planned');
          if (have && tot > 0 && tot < have && rows.every((x) => x.pkgs !== '' && x.pkgs !== undefined)) short.push({ j, lr, m: have - tot });
        }
      } else if (vs.length > 1) U.fail('Two lorries on this run — tell which LR went on which lorry');
      if (load.length) RR.set(i, 'load_json', JSON.stringify(load));
      for (const x of short) { const pn = await splitOff(L, x.j, x.m, { status: JP.LOT.INT, note: 'Not loaded on ' + RR.get(i, 'run_no') + ' — ' + x.m + ' pkgs still in godown (' + name + ')' }, now, name); RR.set(i, 'note', (String(RR.get(i, 'note') || '') + ' · ' + x.lr + ': ' + x.m + ' pkgs left in godown as ' + pn).slice(0, 400)); }
      if (short.length) { const n = needOf(L, lotsOfRun(L, RR.get(i, 'run_no')).map((j) => L.get(j, 'lr_no'))); RR.set(i, 'pkgs', n.pkgs); RR.set(i, 'weight_kg', n.kg); }
      RR.set(i, 'seal_no', String(p.seal || '').slice(0, 80)); if (p.bay) RR.set(i, 'bay', String(p.bay).slice(0, 60)); if (p.driver) RR.set(i, 'driver', String(p.driver).slice(0, 120)); if (p.mobile) RR.set(i, 'driver_mobile', U.mob(p.mobile));
      RR.set(i, 'status', JP.RUN.OUT); RR.set(i, 'out_at', now); RR.set(i, 'out_by', name); touch(RR, i);
      lotsOfRun(L, RR.get(i, 'run_no')).forEach((j) => { L.set(j, 'status', JP.LOT.OUT); L.set(j, 'out_at', now); if (p.bay) L.set(j, 'bay', String(p.bay).slice(0, 60)); touch(L, j); });
      msg = RR.get(i, 'vehicle_no') + ' out for ' + RR.get(i, 'carting_point') + ' at ' + U.hm(now) + ' · seal ' + RR.get(i, 'seal_no') + '. GPS marks "At CFS" by itself.'; evVeh = RR.get(i, 'vehicle_no'); evLr = RR.get(i, 'lots'); evNote = 'Seal ' + RR.get(i, 'seal_no') + (p.bay ? ' · bay ' + p.bay : ''); snap = { run: i, out: true };
    } else if (ac === 'atcfs') {
      const i = runOf(); if (RR.get(i, 'status') !== JP.RUN.OUT) U.fail('Run is ' + RR.get(i, 'status'));
      RR.set(i, 'status', JP.RUN.CFS); RR.set(i, 'at_cfs_at', now); RR.set(i, 'at_cfs_by', name); touch(RR, i); msg = RR.get(i, 'vehicle_no') + ' reached ' + RR.get(i, 'carting_point') + '.'; evVeh = RR.get(i, 'vehicle_no'); evLr = RR.get(i, 'lots');
    } else if (ac === 'carted') {
      const i = runOf(), st = RR.get(i, 'status'); if (st !== JP.RUN.OUT && st !== JP.RUN.CFS) U.fail('Run is ' + st);
      if (!RR.get(i, 'at_cfs_at')) { RR.set(i, 'at_cfs_at', now); RR.set(i, 'at_cfs_by', name); }
      let photo = ''; if (p.photo) { try { photo = A.saveFile(p.photo, 'jnpt_pod_' + RR.get(i, 'run_no')); } catch (e) { U.fail(U.err(e)); } }
      RR.set(i, 'status', JP.RUN.CART); RR.set(i, 'carted_at', now); RR.set(i, 'carted_by', name); if (photo) RR.set(i, 'pod_photo', photo); RR.set(i, 'flag', ''); touch(RR, i);
      lotsOfRun(L, RR.get(i, 'run_no')).forEach((j) => { L.set(j, 'status', JP.LOT.CART); L.set(j, 'carted_at', now); L.set(j, 'carted_by', name); touch(L, j); });
      msg = RR.get(i, 'lot_count') + ' LR carted at ' + RR.get(i, 'carting_point') + '. ' + RR.get(i, 'vehicle_no') + ' is free when GPS sees it back at the hub (or tap Back at hub).'; evVeh = RR.get(i, 'vehicle_no'); evLr = RR.get(i, 'lots'); snap = { run: i, carted: true };
    } else if (ac === 'close') {
      const i = runOf(); if (!runOpen(RR.get(i, 'status'))) U.fail('Run is already closed');
      if (!RR.get(i, 'carted_at')) U.fail('Tap Carted first (or Cancel the run if nothing went)');
      RR.set(i, 'status', JP.RUN.CLOSED); RR.set(i, 'back_at', now); touch(RR, i); msg = RR.get(i, 'vehicle_no') + ' back at hub · free for the next run.'; evVeh = RR.get(i, 'vehicle_no');
    } else if (ac === 'reopen') {
      const i = runOf(), st = RR.get(i, 'status'), to = st === JP.RUN.CLOSED ? (RR.get(i, 'carted_at') ? JP.RUN.CART : JP.RUN.OUT) : st === JP.RUN.CART ? JP.RUN.CFS : st === JP.RUN.CFS ? JP.RUN.OUT : st === JP.RUN.OUT ? JP.RUN.CALLED : JP.RUN.PLAN;
      if (st === JP.RUN.CART || st === JP.RUN.CLOSED) { if (st === JP.RUN.CLOSED && RR.get(i, 'carted_at')) { RR.set(i, 'back_at', ''); } else { RR.set(i, 'carted_at', ''); RR.set(i, 'carted_by', ''); lotsOfRun(L, RR.get(i, 'run_no')).forEach((j) => { L.set(j, 'status', JP.LOT.OUT); L.set(j, 'carted_at', ''); L.set(j, 'carted_by', ''); touch(L, j); }); } }
      else if (st === JP.RUN.CFS) { RR.set(i, 'at_cfs_at', ''); RR.set(i, 'at_cfs_by', ''); }
      else if (st === JP.RUN.OUT) { RR.set(i, 'out_at', ''); RR.set(i, 'out_by', ''); lotsOfRun(L, RR.get(i, 'run_no')).forEach((j) => { L.set(j, 'status', JP.LOT.PLAN); L.set(j, 'out_at', ''); touch(L, j); }); }
      else if (st === JP.RUN.CALLED) { RR.set(i, 'called_at', ''); RR.set(i, 'called_by', ''); }
      else U.fail('Nothing to reopen — cancel the run instead');
      RR.set(i, 'status', to); RR.set(i, 'flag', 'Reopened by ' + name + ' (' + st + ' → ' + to + ')'); touch(RR, i); msg = RR.get(i, 'run_no') + ' back to "' + to + '".'; evVeh = RR.get(i, 'vehicle_no');
    } else if (ac === 'returned') {   // r24 (3 Dec meeting): cargo that went out and came back (CFS refused, no demand, wrong party) is back in the godown and shows again in planning
      const i = runOf(), st = RR.get(i, 'status'); if (st === JP.RUN.PLAN || st === JP.RUN.CALLED) U.fail('The run has not left yet — use Cancel run');
      const why = String(p.note || '').trim(); if (why.length < 3) U.fail('Write why the cargo came back');
      const js = lotsOfRun(L, RR.get(i, 'run_no')), want = (p.lrs || []).map(U.key), back = want.length ? js.filter((j) => want.includes(U.key(L.get(j, 'lr_no')))) : js; if (!back.length) U.fail('Pick the LR that came back');
      back.forEach((j) => { L.set(j, 'status', JP.LOT.WAIT); L.set(j, 'run_no', ''); L.set(j, 'out_at', ''); L.set(j, 'carted_at', ''); L.set(j, 'carted_by', ''); L.set(j, 'returned_at', now);
        L.set(j, 'flag', ('Came back from ' + RR.get(i, 'carting_point') + ' (' + RR.get(i, 'run_no') + ' · ' + RR.get(i, 'vehicle_no') + ') ' + U.fmt(now, 'd/m') + ': ' + why).slice(0, 300)); touch(L, j); });
      RR.set(i, 'flag', (back.length + ' LR came back to godown: ' + why).slice(0, 300)); if (back.length === js.length && runOpen(st) && !RR.get(i, 'carted_at')) { RR.set(i, 'status', JP.RUN.CLOSED); RR.set(i, 'back_at', now); } touch(RR, i);
      msg = back.length + ' LR back in the godown (Waiting for intimation) — give the carting point again to plan it.'; evVeh = RR.get(i, 'vehicle_no'); evLr = back.map((j) => L.get(j, 'lr_no')).join(', '); evNote = 'Returned: ' + why;
    } else if (ac === 'rename') {   // r24 (3 Dec meeting, Clear First → Indoglobe): the party the cargo goes to changed — typed by hand, shown in planning, old name kept
      const js = lotsSel(), cons = String(p.cons || '').trim(), cnor = String(p.cnor || '').trim(); if (!cons && !cnor) U.fail('Type the new name');
      js.forEach((j) => { const was = []; if (cons && cons !== L.get(j, 'consignee')) { was.push('consignee was ' + (L.get(j, 'consignee') || '—')); L.set(j, 'consignee', cons.slice(0, 200)); }
        if (cnor && cnor !== L.get(j, 'consignor')) { was.push('shipper was ' + (L.get(j, 'consignor') || '—')); L.set(j, 'consignor', cnor.slice(0, 200)); }
        if (was.length) L.set(j, 'name_was', ((L.get(j, 'name_was') ? L.get(j, 'name_was') + ' · ' : '') + was.join(', ') + ' (' + name + ' ' + U.fmt(now, 'd/m') + ')').slice(-300)); touch(L, j); });
      msg = js.length + ' LR now in the name of ' + (cons || cnor) + '.'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', '); evNote = 'Name changed → ' + [cons, cnor].filter(Boolean).join(' / ');
    } else if (ac === 'express') {   // r24: express for an LR that came without a JNPT truck (ERP arrival, typed)
      const js = lotsSel(), on = !js.every((j) => /Y$/.test(L.get(j, 'express'))); js.forEach((j) => { L.set(j, 'express', on ? 'lotY' : 'lot'); touch(L, j); });
      msg = js.length + ' LR ' + (on ? 'marked express' : 'no longer express') + '.'; evLr = js.map((j) => L.get(j, 'lr_no')).join(', ');
    } else if (ac === 'runnote') { const i = runOf(); RR.set(i, 'note', String(p.note || '').slice(0, 400)); touch(RR, i); msg = 'Note saved.'; evVeh = RR.get(i, 'vehicle_no'); }
    else U.fail('Unknown action');
    await L.flush(); await RR.flush();
    if (snap) snap = Object.assign(snap, { r: runView(RR, snap.run, now), lots: lotsOfRun(L, RR.get(snap.run, 'run_no')).map((j) => lotView(L, j, now)), who: name, whoKey: a.doer.key });
    await D.event({ at: now, hub: 'JNPT', who: name, login: a.user.email, trip_id: p.run || '', vehicle: evVeh, lr_no: evLr, action: 'JNPT plan · ' + ac + (p.cp ? ' → ' + p.cp : ''), note: evNote });
    return msg;
  });
  if (snap && snap.out) { try { await runMail(snap); } catch (e) { await D.log('MAIL J2', 'failed: ' + U.err(e), 0, 'failed'); } try { await driverWa(snap); } catch (e) { await D.log('WA J2', 'failed: ' + U.err(e), 0, 'failed'); } }
  if (snap && (snap.out || snap.carted)) {   // r6: party mail DRAFT for the shipper / CHA — Mails tab, sent only when a person taps Send
    try { const r = snap.r; await require('./jnpt_mail').draft({ kind: snap.out ? 'OUT' : 'CARTED', ref: r.run, veh: r.veh, cp: r.cp, cha: r.cha, chaMob: r.chaMob, driver: r.driver, mobile: r.mobile, seal: r.seal, pkgs: r.pkgs, kg: r.kg, pod: r.pod, at: U.now(), who: snap.who, lrs: snap.lots.map((x) => ({ lr: x.lr, cnor: x.cnor, party: x.party, cons: x.cons, pkgs: x.here || x.pkgs, kg: x.kg })) }); } catch (e) { await D.log('MAIL JP', 'draft failed: ' + U.err(e), 0, 'failed'); }
  }
  return res;
}

/* ---------------------------------------------------------------------------------------------- mails / WhatsApp */
/** J2 · run out of the hub — replaces the dispatch Excel mail typed by the office (TO export@ + the tapper; Mail Rules row J2 adds the CHA / shipper when the Director switches party mails on) */
async function runMail(s) {
  const esc = Ml.esc, r = s.r, two = (r.vehMore || []).length > 0, onWhich = (lr) => (r.load || []).filter((y) => U.key(y.lr) === U.key(lr)).map((y) => y.veh + (y.pkgs !== '' ? ' × ' + y.pkgs : '')).join(', ');
  const rows = s.lots.map((x) => [esc(x.lr), esc(x.cnor || x.party), esc(x.cons), esc(x.here || x.pkgs || '—'), esc(x.kg || '—'), esc(x.ewb || '—')].concat(two ? [esc(onWhich(x.lr) || r.veh)] : []));   // r24: lorry per LR when the run has two
  const kvs = [['Vehicle', '<b>' + esc(r.veh) + '</b>' + (r.driver ? ' · ' + esc(r.driver) : '') + (r.mobile ? ' · ' + esc(r.mobile) : '')], ['Carting point', '<b>' + esc(r.cp) + '</b>' + (r.cha ? ' · ' + esc(r.cha) + (r.chaMob ? ' ' + esc(r.chaMob) : '') : '')],
    ['Seal no.', esc(r.seal || '—')], ['Out of hub', esc(r.outAt) + ' · ' + esc(r.outBy)], ['Load', r.lots.length + ' LR · ' + esc(r.pkgs) + ' pkgs · ' + U.inr(r.kg) + ' kg' + (r.fill !== '' ? ' (' + r.fill + '% of payload)' : '')]];
  if (two) kvs.splice(1, 0, ['Second lorry', '<b>' + esc(r.vehMore.join(', ')) + '</b>']);
  if (r.bay) kvs.push(['From bay / godown', esc(r.bay)]);
  if (r.flag) kvs.push(['Note', esc(r.flag)]);
  const body = Ml.p('Dear team,') + Ml.p('Local vehicle <b>' + esc(r.veh) + '</b> left our Dronagiri hub for <b>' + esc(r.cp) + '</b> with the consignments below.') + Ml.kv(kvs) +
    Ml.h('Consignments on the vehicle · ' + s.lots.length) + Ml.table(['LR', 'Shipper', 'CHA / consignee', 'Pkgs', 'Kg', 'E-way bill'].concat(two ? ['Lorry × pkgs'] : []), rows) +
    Ml.small('E-way bill Part B for the local vehicle is still updated by the office (no API). The run closes by itself when GPS sees the vehicle at the CFS and back at the hub.') + Ml.pageLink();
  await Ml.send('J2', { subject: 'JNPT hub – ' + r.veh + (two ? ' + ' + r.vehMore.join(' + ') : '') + ' out for ' + r.cp + ' – ' + s.lots.length + ' LR · ' + r.pkgs + ' pkgs · seal ' + (r.seal || '—'), kicker: 'JNPT HUB · ' + U.day(U.now()), title: 'OUT FOR CARTING', titleRed: r.veh + ' → ' + r.cp, body, signer: s.whoKey, suffix: 'BRL JNPT Hub',
    to: ((Mst.get().doers || {})[s.whoKey] || {}).mail || '', glossary: 'Sent by the hub desk (bestroadways.com/hub) when "Papers given" was tapped: driver has the packing list, LR copy and seal and is told to go to the yard.' });
}
/** Hindi WhatsApp to the local driver with the run (through Maytapi when keys are present; silent otherwise) */
async function driverWa(s) {
  const W = require('./whatsapp'), r = s.r, m = U.mob(r.mobile); if (m.length !== 10 || typeof W.waSendText !== 'function') return;
  const txt = '*BRL Dronagiri Hub*\nगाड़ी ' + r.veh + ' → *' + r.cp + '*' + (r.cha ? '\nCHA: ' + r.cha + (r.chaMob ? ' ' + r.chaMob : '') : '') + '\nLR: ' + r.lots.join(', ') + '\n' + r.pkgs + ' पैकेज · सील ' + (r.seal || '—') + '\nकार्टिंग के बाद ऑफिस को बताइए।';
  await W.waSendText(m, txt, 'J2 run ' + r.run);
}
/** J3 · JNPT planning day report at "JNPT day report mail at (HH:mm)" (default 09:30): what waited, what went, what is still open */
async function dayReport(c, L, R, hp, force) {
  const now = c.now, at = String(cfgv('JNPT day report mail at (HH:mm)', '09:30')), today = U.ymd(now);
  if (!force) { if (U.hm(now) < at || U.fmt(now, 'N') == 7) return; if ((await D.kvGet('RH_J3', '')) === today) return; }
  const y0 = U.date(U.fmt(now - 86400, 'Y-m-d') + ' 00:00'), y1 = y0 + 86400, openL = L.live().filter((j) => lotOpen(L.get(j, 'status')));
  const waitLong = openL.filter((j) => L.get(j, 'status') === JP.LOT.WAIT && now - (U.date(L.get(j, 'arrived_at')) || now) > cfgn('JNPT lot waiting alert (hours)', 24));
  const intNoVeh = openL.filter((j) => L.get(j, 'status') === JP.LOT.INT), outL = openL.filter((j) => L.get(j, 'status') === JP.LOT.OUT);
  const runsY = R.live().filter((i) => { const o = U.date(R.get(i, 'out_at')); return o && o >= y0 && o < y1; }), carted = runsY.filter((i) => R.get(i, 'carted_at')), gpsCarted = carted.filter((i) => /^Auto/.test(R.get(i, 'carted_by')));
  const over = R.live().filter((i) => /override|not in/.test(R.get(i, 'suggest_rank')) && U.date(R.get(i, 'planned_at')) >= y0), runsOpen = R.live().filter((i) => runOpen(R.get(i, 'status')) && R.get(i, 'out_at') && now - U.date(R.get(i, 'out_at')) > 6 * 3600);
  const fl = (await fleetLive()).fleet || {}, free = Object.values(fl).filter((f) => f.state === 'Free at hub'), nogps = Object.values(fl).filter((f) => /No GPS|GPS old/.test(f.state));
  const esc = Ml.esc, lotRow = (j) => [esc(L.get(j, 'lr_no')), esc(L.get(j, 'consignor') || L.get(j, 'party')), esc(L.get(j, 'consignee')), esc(L.get(j, 'pkgs_here') || L.get(j, 'pkgs')), esc(U.f(L.get(j, 'arrived_at'))), esc(L.get(j, 'carting_point') || '—')];
  let body = Ml.p('Dear team,') + Ml.p('JNPT hub last-mile planning · ' + U.day(now - 86400) + ' done, and what is open this morning.') +
    Ml.kv([['Runs out yesterday', runsY.length + ' · ' + carted.length + ' carted' + (gpsCarted.length ? ' (' + gpsCarted.length + ' by GPS only — nobody tapped Carted)' : '')], ['Allotted against the planner', String(over.length)],
      ['Waiting for CHA intimation > ' + cfgn('JNPT lot waiting alert (hours)', 24) + ' h', String(waitLong.length)], ['Intimated, no vehicle yet', String(intNoVeh.length)], ['Out of hub, not yet carted', String(outL.length)],
      ['Local vehicles free at hub now', free.length + (free.length ? ' · ' + free.map((f) => f.veh).join(', ') : '')], ['Local vehicles without GPS', nogps.length + (nogps.length ? ' · ' + nogps.map((f) => f.veh).join(', ') : '')]]);
  if (waitLong.length) body += Ml.h('Waiting for intimation longest') + Ml.table(['LR', 'Shipper', 'CHA / consignee', 'Pkgs', 'In godown since', 'Carting point'], waitLong.sort((a, b) => U.date(L.get(a, 'arrived_at')) - U.date(L.get(b, 'arrived_at'))).slice(0, 25).map(lotRow));
  if (intNoVeh.length) body += Ml.h('Intimated — vehicle to be allotted') + Ml.table(['LR', 'Shipper', 'CHA / consignee', 'Pkgs', 'In godown since', 'Carting point'], intNoVeh.slice(0, 25).map(lotRow));
  if (runsOpen.length) body += Ml.h('Runs out more than 6 h, not closed') + Ml.table(['Run', 'Vehicle', 'Carting point', 'Out at', 'Status', 'GPS'], runsOpen.map((i) => [esc(R.get(i, 'run_no')), esc(R.get(i, 'vehicle_no')), esc(R.get(i, 'carting_point')), esc(U.f(R.get(i, 'out_at'))), esc(R.get(i, 'status')), esc(R.get(i, 'gps_now'))]));
  if (runsY.length) body += Ml.h('Yesterday\'s runs') + Ml.table(['Run', 'Vehicle', 'Carting point', 'LR · pkgs · kg', 'Out → carted', 'Planner'], runsY.map((i) => [esc(R.get(i, 'run_no')), esc(R.get(i, 'vehicle_no')), esc(R.get(i, 'carting_point')), R.get(i, 'lot_count') + ' · ' + esc(R.get(i, 'pkgs')) + ' · ' + U.inr(R.get(i, 'weight_kg')), esc(U.hm(R.get(i, 'out_at'))) + ' → ' + (R.get(i, 'carted_at') ? esc(U.hm(R.get(i, 'carted_at'))) + (/^Auto/.test(R.get(i, 'carted_by')) ? ' (GPS)' : '') : '<b>open</b>'), esc(R.get(i, 'suggest_rank'))]));
  body += Ml.pageLink();
  const res = await Ml.send('J3', { subject: 'JNPT hub – last-mile planning – ' + U.day(now - 86400) + ' · ' + runsY.length + ' runs, ' + waitLong.length + ' waiting > 24 h', kicker: 'JNPT HUB · DAY REPORT', title: 'LAST-MILE PLANNING', titleRed: U.day(now - 86400), body, signer: 'VAISHALI', suffix: 'BRL JNPT Hub', glossary: 'Runs = local vehicles sent from our Dronagiri hub to a CFS / yard. Carted by GPS = the vehicle was seen at the carting point and back at the hub but nobody tapped "Carted".' });
  if (!force) await D.kvSet('RH_J3', today);
  return 'J3 ' + res;
}
void hubPoint;

/** node cli.js jnptplan → lots, runs and fleet state as the desk sees them */
async function preview(H) {
  const c = await H.ctx(); c.note = []; c.gps = await S.gps(Mst.get().veh); const dump = await S.readDump();
  await D.lock(async () => { const JT = await D.Tbl.load('jnpt_trips', "status <> 'Closed' OR updated_at > NOW() - INTERVAL 3 DAY"); await planTick(c, dump, JT); }, 60);
  const d = await data({ key: Object.keys(Mst.get().doers).find((k) => /ALL|P\.C/.test(Mst.get().doers[k].hub)) || Object.keys(Mst.get().doers)[0] }, require('../api/auth'));
  const out = [c.note.join(' · ')];
  out.push('LOTS ' + d.lots.length); d.lots.forEach((x) => out.push('  ' + [x.lr, x.status, x.cnor.slice(0, 24), x.cons.slice(0, 24), (x.here || x.pkgs) + ' pkgs', x.kg + ' kg', x.cp, x.run, x.src].join(' | ')));
  out.push('RUNS ' + d.runs.length); d.runs.forEach((x) => out.push('  ' + [x.run, x.veh, x.status, x.cp, x.lots.length + ' LR', x.kg + ' kg', x.rank, x.why].join(' | ')));
  out.push('FLEET ' + d.fleet.length + ' (snapshot ' + d.fleetAt + ')'); d.fleet.forEach((f) => out.push('  ' + [f.veh, f.state, f.capKg + ' kg', f.km + ' km', f.place, f.gpsAt].join(' | ')));
  out.push('UNLISTED near hub ' + d.unlisted.length + ': ' + d.unlisted.map((x) => x.veh + ' (' + x.days + ' d)').join(', '));
  return out.join('\n');
}
module.exports = { JP, planTick, data, suggest, act, rank, cps, cpOf, dayReport, preview, fleetLive };
