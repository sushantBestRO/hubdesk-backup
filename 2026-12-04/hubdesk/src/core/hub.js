'use strict';
/* BRL Hub Desk · the 10-minute robot (was 58a): trip manifest from ERP → GPS geofence → step states → O2D write-back →
   Rewari stock → North delivery board → halt cards → NCR list → alerts.  F.M.S steps:
   S1 manifest (Robot) · S2 optional stop Vapi/Surat/Bhiwandi (Branch) · S3 Rewari check-in (GPS / desk) · S4 Rewari decision (Suresh / Ajay)
   S5 Rewari stock → onward → delivered · S6 long halt after Rewari.  P.C acts only on what the robot mails. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources');
const { cfgv, cfgn, hub: hubOf } = Mst;

const RH = {
  ACT: { OFF: 'Offloaded here', PART: 'Partly offloaded', CONT: 'Continues on vehicle', HOLD: 'Hold', LOADED: 'Loaded here' },   // PART (58j): some packages stay at Rewari, the rest go on in the same vehicle
  CLOSE: ['Departed for delivery', 'Held at Rewari', 'Released empty', 'Return load assigned'],
  HOLD_REASONS: ['Consignee not ready', 'City no-entry', 'Documents / e-way bill', 'To-pay freight pending', 'Vehicle repair', 'Driver issue'],
  HALT_STATUS: [['Delivered – waiting for return load', 6], ['At customer – waiting to unload', 4], ['Unloaded – POD pending', 12],
    ['Breakdown', 0], ['No-entry', 6], ['Documents', 4], ['Driver issue', 2], ['Other', 4]],
  EXC_HUB: 'At Rewari hub (robot)', EXC_HELD: 'Held at Rewari (robot)' };

/** everything a run needs, read once */
async function ctx() {
  const M = Mst.get(), c = { now: U.now(), hubs: M.hubs, doers: M.doers, veh: M.veh, gps: {}, note: [], newIn: [], newHalt: [] };
  // open trips + anything touched in the last 30 days (older closed trips stay in MySQL, untouched)
  c.trips = await D.Tbl.load('trips', "trip_status <> 'Closed' OR updated_at IS NULL OR updated_at > NOW() - INTERVAL 30 DAY");
  const ids = c.trips.rows.map((r) => r.trip_id), stockQ = "((rewari_decision LIKE 'Offloaded%' OR rewari_decision LIKE 'Partly%') AND lr_status <> 'Delivered')";
  c.lrs = await D.Tbl.load('lrs', ids.length ? 'trip_id IN (' + ids.map(() => '?').join(',') + ') OR ' + stockQ : stockQ, ids);
  return c;
}
function lrsByTrip(L) { const by = {}; L.rows.forEach((r, i) => { if (r.trip_id) (by[r.trip_id] = by[r.trip_id] || []).push(i); }); return by; }

/* ============================================================================================== the tick */
async function tick() {
  const Al = require('./alerts'), N = require('./north'), P = require('./perfios'), W = require('./whatsapp'), A = require('../api/auth');
  const t0 = U.now(), note = []; let status = 'ok';
  await Mst.load(true);
  let dump = [], gps = {};
  try { dump = await S.readDump(); note.push('ERP ' + dump.length + ' CNs'); } catch (e) { note.push('ERP FAILED: ' + U.err(e)); }
  try { gps = await S.gps(Mst.get().veh); note.push('GPS ' + Object.keys(gps).length + ' vehicles'); } catch (e) { note.push('GPS FAILED: ' + U.err(e)); }
  try {
    await D.lock(async () => {
      const c = await ctx(); c.gps = gps; c.note = note; c.dump = dump;
      if (dump.length) await manifest(c, dump);
      geofence(c);
      try { await P.fastag(c); } catch (e) { note.push('FASTag FAILED: ' + U.err(e)); }
      try { await P.ewbTick(c); } catch (e) { note.push('E-way FAILED: ' + U.err(e)); }
      stepStates(c);
      await c.trips.flush(); await c.lrs.flush();
      try { await syncO2D(c); } catch (e) { note.push('O2D write-back FAILED: ' + U.err(e)); status = 'partial'; }
      c.stock = stock(c);
      try { await N.northTick(c, dump); } catch (e) { note.push('Delivery board FAILED: ' + U.err(e)); status = 'partial'; }
      try { await require('./jnpt').jnptTick(c, dump); } catch (e) { note.push('JNPT hub FAILED: ' + U.err(e)); status = 'partial'; }
      await Al.haltScan(c);
      Al.ncr(c);
      await c.trips.flush(); await c.lrs.flush();
      await Al.alerts(c);
      try { await W.waTick(c); } catch (e) { note.push('WhatsApp FAILED: ' + U.err(e)); }
      try { await require('./wagroup').tick(c); } catch (e) { note.push('WA group FAILED: ' + U.err(e)); }   // 21 Nov: posts to the North delivery WhatsApp group
      try { await require('./wagroup_jnpt').tick(c); } catch (e) { note.push('WA group JNPT FAILED: ' + U.err(e) + ' @' + String((e && e.stack) || '').split('\n').slice(1, 2).join('').trim() /* WAGSTACK */); }   // r12: JNPT desk taps → BEST Export group
      try { const m = await require('./jnpt_mail').fixMixed(); if (m) note.push(m); } catch (e) { note.push('JNPT mail clean-up FAILED: ' + U.err(e)); }   // once, release 9 (HUB-HT-0001)
      try { const m = await require('../api/ticket').announce(); if (m) note.push('Help Ticket announced: ' + m); } catch (e) { note.push('Help Ticket announce FAILED: ' + U.err(e)); }   // once, after release 8
      await c.trips.flush(); await c.lrs.flush();
    }, 60);
    try { await require('./p2p_pods').tick({ now: U.now(), note }); } catch (e) { note.push('P2P own PODs FAILED: ' + U.err(e)); }   // r24, 2 Dec: own-truck PODs from Procure2Pay
  } catch (e) { status = 'FAILED'; note.push(U.err(e) + ' ' + String(e.stack || '').split('\n')[1]); }
  await A.dataBump();
  const msg = note.join(' · ');
  await D.log('TICK', msg, U.now() - t0, status);
  await D.q('DELETE FROM robot_log WHERE at < NOW() - INTERVAL 60 DAY');
  if (require('../config').mirror !== false) { try { await require('./mirror').full(); } catch (e) { await D.log('MIRROR', U.err(e), 0, 'failed'); } }   // hub sheet tabs = what MySQL has
  return status + ' · ' + msg;
}

/* ============================================================================================== S1 · trip manifest */
/** Groups CNs by own vehicle into trips. A trip opens on a Dronagiri-series CN; any other CN (Vapi / Surat / Bhiwandi series…)
 *  on the same vehicle joins it while the vehicle has not yet reached Rewari and the CN is within the trip window. */
async function manifest(c, dump) {
  const RK = S.RK, now = c.now, golive = U.date(cfgv('Go-live CN date')) || now - 3 * 86400, look = now - cfgn('Trip look-back (days)', 12) * 86400;
  const openRx = U.seriesRx(cfgv('Dronagiri series (opens a trip)', 'JNPT-E, JNPTC, JNPTR, DRGRCM, KLB, KALAMBOLI-E'));
  const hireRx = new RegExp(cfgv('Market vehicle type words (regex)', 'HIRE|MARKET|ATTACH'), 'i'), win = cfgn('Trip window (days after first CN)', 4) * 86400;
  const o2d = await S.o2dIndex(c.note), byVeh = {};
  dump.forEach((o) => {
    if (/^n/i.test(String(U.g(o, RK.active) || 'Y'))) return;
    const v = U.veh(U.g(o, RK.veh)), cn = String(U.g(o, RK.cn)).trim(), d = U.date(U.g(o, RK.cnDate));
    if (!v || !cn || !d || d < golive || d < look) return;
    const vt = String(U.g(o, RK.vtype)), own = !!c.veh[v] || (vt !== '' && !hireRx.test(vt));
    if (!own || (vt !== '' && hireRx.test(vt))) return;
    (byVeh[v] = byVeh[v] || []).push({ o, cn, d, vt, opens: openRx.test(cn.toUpperCase()) });
  });
  const T = c.trips, L = c.lrs, tripsByVeh = {}, lrAt = {}; let nT = 0, nL = 0;
  T.rows.forEach((r, i) => { const v = U.veh(r.vehicle_no); if (v) (tripsByVeh[v] = tripsByVeh[v] || []).push(i); });
  L.rows.forEach((r, i) => { const k = U.key(r.lr_no); if (k) lrAt[k] = i; });
  for (const v of Object.keys(byVeh)) {
    const list = byVeh[v].sort((a, b) => a.d - b.d), mine = (tripsByVeh[v] = tripsByVeh[v] || []);
    for (const x of list) {                                       // pass 1 · Dronagiri CNs open trips (or join the one still loading)
      if (!x.opens || lrAt[U.key(x.cn)] !== undefined) continue;
      if ((await isSouth(c, String(U.g(x.o, ['tcmcityname']) || U.g(x.o, RK.to)).trim())) === true) continue;   // r12: Kalamboli / Hyderabad / local CNs are not Rewari trips
      let ti = findTrip(T, mine, x.d, win, false);
      if (ti < 0) { ti = await newTrip(T, v, x, c); mine.push(ti); nT++; }
      lrAt[U.key(x.cn)] = addLr(L, T.get(ti, 'trip_id'), x, o2d); nL++;
    }
    for (const x of list) {                                       // pass 2 · every other series joins an open trip (never after Rewari)
      if (x.opens || lrAt[U.key(x.cn)] !== undefined) continue;
      const ti = findTrip(T, mine, x.d, win, true); if (ti < 0) continue;
      const inAt = U.date(T.get(ti, 'rewari_in_at')); if (inAt && x.d > inAt) continue;
      lrAt[U.key(x.cn)] = addLr(L, T.get(ti, 'trip_id'), x, o2d); nL++;
    }
    list.forEach((x) => { const i = lrAt[U.key(x.cn)]; if (i !== undefined) fillLr(L, i, x, o2d); });   // late weight / pkgs / e-way
  }
  { // r12: trips already on the Rewari list that have no LR for the North and never reached Rewari → closed by the robot (not by a fake check-in)
    const by = lrsByTrip(L); let nC = 0;
    for (let ti = 0; ti < T.rows.length; ti++) {
      const r = T.rows[ti]; if (!r.trip_id || /closed/i.test(r.trip_status) || T.get(ti, 'rewari_in_at') || T.get(ti, 'vehicle_closing_status')) continue;
      const idx = by[r.trip_id] || []; if (!idx.length) continue;
      let allSouth = true; for (const i of idx) { if ((await isSouth(c, String(L.get(i, 'destination')).trim())) !== true) { allSouth = false; break; } }
      if (allSouth) { T.set(ti, 'trip_status', 'Closed'); T.set(ti, 'flag', 'Closed by robot: no LR for the North — not a Rewari trip'); T.set(ti, 'updated_at', now); nC++; }
    }
    if (nC) c.note.push('non-North trips closed ' + nC);
  }
  tripTotals(c);
  c.note.push('manifest +' + nT + ' trips, +' + nL + ' LRs');
}
function findTrip(T, idxs, d, win, joinOnly) {
  let best = -1;
  idxs.forEach((i) => {
    if (/closed/i.test(T.get(i, 'trip_status'))) return;
    const s = U.date(T.get(i, 'first_cn_at')); if (!s) return;
    if (U.date(T.get(i, 'rewari_in_at')) && !joinOnly) return;    // already past Rewari → a new Dronagiri CN = new trip
    if (d >= s - 86400 && d <= s + win && (best < 0 || s > U.date(T.get(best, 'first_cn_at')))) best = i;
  });
  return best;
}
/** true = the place is clearly south of the Rewari catchment (known latitude below the line); false = north; null = not known yet (treated as before) */
async function isSouth(c, place) {
  if (!place) return null;
  const lat0 = cfgn('Rewari trip: destination north of latitude', 24.0); c.southMemo = c.southMemo || {};
  const k = U.key(place); if (k in c.southMemo) return c.southMemo[k];
  let g = null; try { g = await require('./jnpt').geo(c, place); } catch (e) { g = false; }
  if (g === false) return null;                                    // look-up budget used up this run: decide next run
  return (c.southMemo[k] = g ? Number(g.lat) < lat0 : null);
}
async function newTrip(T, v, x, c) {
  const base = v + '-' + U.fmt(x.d, 'ymd'), ids = new Set(T.rows.map((r) => r.trip_id)); let id = base, n = 1;
  while (ids.has(id) || (await D.one('SELECT 1 FROM trips WHERE trip_id=?', [id]))) id = base + '-' + (++n);
  const m = c.veh[v] || {};
  return T.append({ trip_id: id, vehicle_no: v, vehicle_type: m.type || x.vt, first_cn_at: x.d, trip_status: 'Loading at Dronagiri',
    capacity_kg: m.capKg || '', capacity_cft: m.capCft || '', driver_mobile: m.driverMobile || '', stop_state: '{}', updated_at: U.now() });
}
function addLr(L, tripId, x, o2d) { const i = L.append({ trip_id: tripId, lr_no: x.cn, lr_status: 'On vehicle', updated_at: U.now() }); fillLr(L, i, x, o2d); return i; }
function fillLr(L, i, x, o2d) {
  const RK = S.RK, o = x.o, set = (hh, v) => { if (v !== '' && v !== null && v !== undefined && String(L.get(i, hh)) !== String(v)) L.set(i, hh, v); };
  set('cn_date', x.d);
  const pre = (x.cn.toUpperCase().match(/^[A-Z\-]+/) || [''])[0], off = U.g(o, RK.office);
  set('series_office', pre + (off !== '' ? ' · ' + off : ''));
  set('o2d', o2d[U.key(x.cn)] || '—'); set('billing_party', String(U.g(o, RK.party)).trim()); set('consignee', String(U.g(o, RK.consignee)).trim());
  set('from_place', String(U.g(o, RK.from)).trim()); set('destination', String(U.g(o, RK.to)).trim());
  set('consignee_pincode', String(U.g(o, RK.pin)).replace(/\D/g, '').slice(0, 6));
  set('pkgs', U.num(U.g(o, RK.pkgs))); set('weight_kg', U.num(U.g(o, RK.wt)));
  set('ewb_no', String(U.g(o, RK.ewb)).replace(/\D/g, '').slice(0, 12).slice(0, 12)); set('ewb_valid_until', U.date(U.g(o, RK.ewbValid)));
}
/** per-trip totals, fill %, planned stops, planned action per LR (the usual Rewari pattern pre-selected) */
function tripTotals(c) {
  const T = c.trips, L = c.lrs, by = lrsByTrip(L), hubs = c.hubs, rew = hubOf(hubs, 'REWARI');
  T.rows.forEach((r, ti) => {
    const idx = by[r.trip_id] || []; if (!idx.length || /closed/i.test(r.trip_status)) return;
    let pk = 0, wt = 0; const desks = {}, opt = [], dest = [];
    idx.forEach((i) => {
      pk += U.n0(L.get(i, 'pkgs')); wt += U.n0(L.get(i, 'weight_kg'));
      const d = L.get(i, 'o2d'); if (d && d !== '—') desks[d] = 1;
      const stop = optStop(hubs, L, i); if (stop && !opt.includes(stop)) opt.push(stop);
      L.set(i, 'optional_stop', stop);
      const ds = String(L.get(i, 'destination')).trim(); if (ds && !dest.includes(ds)) dest.push(ds);
    });
    const m = c.veh[U.veh(r.vehicle_no)] || {}, cap = U.n0(T.get(ti, 'capacity_kg')) || m.capKg || 0;
    if (m.capKg && !T.get(ti, 'capacity_kg')) T.set(ti, 'capacity_kg', m.capKg);
    if (m.capCft && !T.get(ti, 'capacity_cft')) T.set(ti, 'capacity_cft', m.capCft);
    if (m.driverMobile && !T.get(ti, 'driver_mobile')) T.set(ti, 'driver_mobile', m.driverMobile);
    T.set(ti, 'lrs', idx.length); T.set(ti, 'pkgs', pk || ''); T.set(ti, 'loaded_kg', wt || '');
    T.set(ti, 'fill_pct', cap && wt ? Math.round((wt / cap) * 1000) / 1000 : '');
    T.set(ti, 'desk_o2d', Object.keys(desks).join(' + ') || '—');
    const order = hubs.filter((h) => h.role === 'OPTIONAL' && opt.includes(h.hub)).map((h) => U.title(h.hub));
    T.set(ti, 'planned_stops', ['Nhava Sheva'].concat(order, ['Rewari'], [dest.slice(0, 4).join(', ') + (dest.length > 4 ? ' +' + (dest.length - 4) : '')]).join(' → '));
    let big = -1, bw = -1;                                        // LR for Rewari → offload; biggest lot → continues; rest → offload
    idx.forEach((i) => { const w = U.n0(L.get(i, 'weight_kg')) || U.n0(L.get(i, 'pkgs')); if (w > bw) { bw = w; big = i; } });
    idx.forEach((i) => {
      const forHub = rew && U.wordHit(rew.lrWords, L.get(i, 'destination'));
      L.set(i, 'planned_at_rewari', idx.length === 1 && !forHub ? RH.ACT.CONT : forHub ? RH.ACT.OFF : i === big ? RH.ACT.CONT : RH.ACT.OFF);
    });
  });
}
/** which optional hub (Vapi / Surat / Bhiwandi) an LR loads or unloads at — from its from / to / office */
function optStop(hubs, L, i) {
  const txt = L.get(i, 'from_place') + ' ' + L.get(i, 'destination') + ' ' + L.get(i, 'series_office');
  const h = hubs.find((x) => x.role === 'OPTIONAL' && U.wordHit(x.lrWords, txt)); return h ? h.hub : '';
}

/* ============================================================================================== GPS + geofence (S3) */
function inside(pos, h) {
  if (!pos || !h) return false;
  if (pos.lat !== '' && pos.lng !== '' && h.lat !== '' && h.lng !== '') return U.km(pos.lat, pos.lng, h.lat, h.lng) * 1000 <= h.radius;
  return U.wordHit(h.words, pos.place);
}
function kmTo(pos, h) { if (!pos || !h || pos.lat === '' || pos.lng === '' || h.lat === '' || h.lng === '') return ''; return Math.round(U.km(pos.lat, pos.lng, h.lat, h.lng)); }
function stops(T, ti) {
  let st = {}; try { st = JSON.parse(T.get(ti, 'stop_state') || '{}') || {}; } catch (e) { st = {}; }
  Object.values(st).forEach((s) => ['in', 'out', 'done'].forEach((k) => { if (s[k] && s[k] > 1e11) s[k] = Math.floor(s[k] / 1000); }));   // old robot kept ms
  return st;
}
function saveStops(T, ti, st) {
  T.set(ti, 'stop_state', JSON.stringify(st));
  const f = (t) => (t ? U.fmt(t, 'd-M g:i A') : '');
  T.set(ti, 'stops_done', Object.keys(st).filter((k) => st[k].in).map((k) => U.title(k) + ' in ' + f(st[k].in) + (st[k].out ? ' · out ' + f(st[k].out) : '') +
    (st[k].by && st[k].by !== 'GPS' ? ' (' + st[k].by + ')' : '') + (st[k].done ? ' · tapped' : '')).join(' | '));
  const R = st.REWARI || {};
  T.set(ti, 'rewari_in_at', R.in || ''); T.set(ti, 'rewari_in_by', R.in ? R.by || 'GPS' : '');
  if (R.out && /departed|released|return/i.test(T.get(ti, 'vehicle_closing_status'))) T.set(ti, 'rewari_out_at', R.out);
}
function tripOptHubs(c, tripId) { const out = []; (lrsByTrip(c.lrs)[tripId] || []).forEach((i) => { const s = c.lrs.get(i, 'optional_stop'); if (s && !out.includes(s)) out.push(s); }); return out; }
function geofence(c) {
  const T = c.trips, now = c.now, freshH = cfgn('GPS fresh within (hours)', 6), rew = hubOf(c.hubs, 'REWARI'), org = hubOf(c.hubs, 'DRONAGIRI');
  T.rows.forEach((r, ti) => {
    if (/closed/i.test(r.trip_status)) return;
    const pos = c.gps[U.veh(r.vehicle_no)];
    if (pos) { T.set(ti, 'now_at_gps', pos.place || (pos.lat !== '' ? pos.lat + ', ' + pos.lng : '')); T.set(ti, 'gps_time', pos.time); T.set(ti, 'gps_source', pos.src); }
    if (!pos || now - pos.time > freshH * 3600) return;
    const st = stops(T, ti);
    ['DRONAGIRI'].concat(tripOptHubs(c, r.trip_id), ['REWARI']).forEach((name) => {
      const h = hubOf(c.hubs, name); if (!h) return;
      const s = st[name] || {}; let ins = inside(pos, h);
      if (name === 'REWARI' && !ins) {   // r12: standing at a place named in the Hubs tab words (Sangwari, Majra Gurdas, Budhla…) within N km, on two robot runs = at the hub
        const nearKm = cfgn('Rewari check-in: place words within (km)', 5), kk = kmTo(pos, h);
        const near = nearKm > 0 && U.wordHit(h.words, pos.place) && (kk === '' || kk <= nearKm);
        if (near && s.in) ins = true;
        else if (near) { if (!s.near) s.near = now; else if (now - s.near >= 480) { s.in = s.near; s.by = 'GPS'; delete s.near; c.newIn.push(ti); ins = true; } }
        else if (s.near) delete s.near;
      } else if (name === 'REWARI' && s.near) delete s.near;
      if (ins && !s.in) { s.in = pos.time; s.by = 'GPS'; if (name === 'REWARI') c.newIn.push(ti); }
      const closedHere = name === 'REWARI' && /departed|released|return/i.test(T.get(ti, 'vehicle_closing_status'));
      if (ins && s.out && !closedHere) delete s.out;              // came back in (yard shuffle)
      if (!ins && s.in && !s.out) s.out = pos.time;
      if (Object.keys(s).length) st[name] = s;
    });
    saveStops(T, ti, st);
    const k = kmTo(pos, rew);
    if (k !== '') { T.set(ti, 'km_to_rewari', k); const mn = T.get(ti, 'closest_to_rewari_km'); if (mn === '' || k < Number(mn)) T.set(ti, 'closest_to_rewari_km', k); }
    if (org && inside(pos, org) && !(st.REWARI && st.REWARI.in)) {   // standing for consolidation at Dronagiri
      const first = U.date(T.get(ti, 'first_cn_at')), gin = st.DRONAGIRI && st.DRONAGIRI.in;
      T.set(ti, 'standing_since', gin && first ? Math.max(gin, first) : first || gin || '');
    } else if (!(rew && inside(pos, rew))) T.set(ti, 'standing_since', '');
  });
}
/** trip status, planned / actual of S4, next action by — one place, so page and mails agree */
function stepStates(c) {
  const T = c.trips, L = c.lrs, by = lrsByTrip(L), now = c.now, dueH = cfgn('Decision due after Rewari in (hours)', 2);
  T.rows.forEach((r, ti) => {
    const id = r.trip_id, idx = by[id] || []; if (!id) return;
    const st = stops(T, ti), R = st.REWARI || {}, closing = String(T.get(ti, 'vehicle_closing_status')), inAt = R.in || null;
    let status = '', next = '', flag = '';
    T.set(ti, 'planned_decision_by', inAt ? inAt + dueH * 3600 : '');
    if (/closed/i.test(T.get(ti, 'trip_status'))) return;
    const vehDone = idx.filter((i) => !/^offloaded/i.test(L.get(i, 'rewari_decision'))).every((i) => /delivered/i.test(L.get(i, 'lr_status')));
    if (!inAt) {
      const at = Object.keys(st).find((k) => st[k].in && !st[k].out && k !== 'REWARI');
      if (at === 'DRONAGIRI' || (!at && !T.get(ti, 'gps_time'))) { status = 'Loading at Dronagiri'; next = 'Dronagiri desk → dispatch'; }
      else if (at) { status = 'At ' + U.title(at); next = U.title(at) + ' branch (tap LRs)'; }
      else { status = 'On way to Rewari'; next = 'Driver → Rewari'; }
    } else if (!closing) {
      status = 'At Rewari – decision due'; next = 'Rewari hub (Suresh / Ajay)';
      if (now - inAt > dueH * 3600) flag = 'No decision ' + Math.floor((now - inAt) / 3600) + ' h after check-in';
    } else if (/held/i.test(closing)) {
      status = 'Held at Rewari'; next = 'Rewari hub — release the vehicle';
      const rel = U.date(T.get(ti, 'hold_release_by')); if (rel && now > rel) flag = 'Hold past release time (' + U.fmt(rel, 'd-M g:i A') + ')';
    } else if (/departed/i.test(closing)) { status = vehDone ? 'Closed' : 'Departed for delivery'; next = vehDone ? '' : 'Driver → consignee'; }
    else { status = /return/i.test(closing) ? 'Return load assigned' : 'Released empty'; if (vehDone) status = 'Closed'; }
    const first = U.date(T.get(ti, 'first_cn_at'));
    if (first && now - first > cfgn('Close trips after (days)', 20) * 86400) status = 'Closed';
    T.set(ti, 'trip_status', status); T.set(ti, 'next_action_by', next);
    const old = String(T.get(ti, 'flag'));
    if (flag) T.set(ti, 'flag', flag); else if (/^(No decision|Hold past)/.test(old)) T.set(ti, 'flag', '');
    if (status === 'Closed') T.set(ti, 'updated_at', now);
  });
}

/* ============================================================================================== O2D write-back */
/** Writes the hub's state onto each LR row of the Booking / Trailer O2D. Only cells that change are written. */
async function syncO2D(c, onlyTrip = '') {
  const L = c.lrs, T = c.trips, now = U.now(), tripRow = {}, O2D = S.O2D; let writes = 0;
  T.rows.forEach((r, i) => { tripRow[r.trip_id] = i; });
  // HARD OFF (25-Nov-2026): no client delay intimation via the O2D Delay column
  const tellClient = false, f = (t) => { t = U.date(t); return t ? U.fmt(t, 'd-M g:i A') : ''; };
  for (const [desk, id] of Object.entries(S.o2dIds())) {
    if (!id) continue;
    const mine = [];
    L.rows.forEach((r, i) => {
      if (r.o2d !== desk || (onlyTrip && r.trip_id !== onlyTrip)) return;
      const ti = tripRow[r.trip_id]; if (ti === undefined) return;
      const closedOld = /closed/i.test(T.get(ti, 'trip_status')) && now - (U.date(T.get(ti, 'updated_at')) || now) > 3 * 86400;
      const inStock = /offloaded/i.test(r.rewari_decision) && !/delivered/i.test(r.lr_status);
      if (!closedOld || inStock) mine.push(i);
    });
    if (!mine.length) continue;
    const O = await S.O2DSheet.open(id);
    for (const i of mine) {
      const row = O.at[U.key(L.get(i, 'lr_no'))]; if (row === undefined) continue;
      const w0 = writes, ti = tripRow[L.get(i, 'trip_id')], R = stops(T, ti).REWARI || {};
      const dec = String(L.get(i, 'rewari_decision')), closing = String(T.get(ti, 'vehicle_closing_status')), lrSt = String(L.get(i, 'lr_status'));
      const want = {
        'Rewari · trip (robot)': L.get(i, 'trip_id') + ' · planned: ' + L.get(i, 'planned_at_rewari'), 'Rewari · in at (robot)': R.in || '',
        'Rewari · decision (robot)': dec ? dec + ' · ' + f(L.get(i, 'decided_at')) + ' · ' + L.get(i, 'decided_by') : '',
        'Rewari · hold (robot)': /hold/i.test(dec) ? L.get(i, 'hold_reason') + ' · release by ' + f(L.get(i, 'release_by')) : '',
        'Rewari · onward vehicle (robot)': L.get(i, 'onward_vehicle'), 'Rewari · onward driver (robot)': L.get(i, 'onward_driver_mobile') };
      // hub holds stay internal — client in-transit mails pause while the LR sits at Rewari, resume on departure
      const departed = (/continues|partly/i.test(dec) && /departed|return/i.test(closing)) || /loaded on|delivered/i.test(lrSt);
      let exc = ''; const told = /^Held at our Rewari hub/.test(String(O.get(row, O2D.DELAY)));
      if (/hold/i.test(dec)) exc = told ? '' : RH.EXC_HELD;
      else if (R.in && !departed && !/delivered/i.test(lrSt)) exc = RH.EXC_HUB;
      const cur = String(O.get(row, O2D.EXC));
      if ((cur === '' || cur === RH.EXC_HUB || cur === RH.EXC_HELD) && cur !== exc && O.has(O2D.EXC)) { O.set(row, O2D.EXC, exc); if (O.has(O2D.EXC_AT)) O.set(row, O2D.EXC_AT, exc ? now : ''); writes++; }
      // ETA slips because of a hold → delay intimation through the O2D's own client trail; the hold exception is lifted
      if (tellClient && /hold/i.test(dec) && O.has(O2D.DELAY) && String(O.get(row, O2D.DELAY)).trim() === '') {
        const rel = U.date(L.get(i, 'release_by')), due = U.date(O.get(row, O2D.REACH_BY));
        if (rel && due && rel > due) {
          O.set(row, O2D.DELAY, 'Held at our Rewari hub: ' + L.get(i, 'hold_reason') + '. Revised dispatch from Rewari ' + f(rel) + '.');
          if (O.get(row, O2D.EXC) === RH.EXC_HELD) { O.set(row, O2D.EXC, ''); if (O.has(O2D.EXC_AT)) O.set(row, O2D.EXC_AT, ''); }
          writes++;
        }
      }
      let evText = '', evAt = null;                                // client status text on hub events (only if newer than what the desk typed)
      if (departed && /continues|partly/i.test(dec) && R.out) { evText = (/partly/i.test(dec) ? 'Part of the consignment (' + (U.n0(L.get(i, 'pkgs')) - U.n0(L.get(i, 'pkgs_offloaded'))) + ' pkgs) departed our Rewari hub for delivery; ' + L.get(i, 'pkgs_offloaded') + ' pkgs follow from the hub · ' : 'Departed our Rewari hub for delivery · ') + f(R.out); evAt = R.out; }
      if (L.get(i, 'onward_loaded_at')) { evText = (/partly/i.test(dec) ? L.get(i, 'pkgs_offloaded') + ' pkgs loaded on delivery vehicle ' + L.get(i, 'onward_vehicle') + ' at our Rewari hub (balance ' + (U.n0(L.get(i, 'pkgs')) - U.n0(L.get(i, 'pkgs_offloaded'))) + ' pkgs on ' + T.get(ti, 'vehicle_no') + ') · ' : 'Loaded on delivery vehicle ' + L.get(i, 'onward_vehicle') + ' at our Rewari hub · ') + f(L.get(i, 'onward_loaded_at')); evAt = U.date(L.get(i, 'onward_loaded_at')); }
      if (evText && O.has(O2D.STATUS)) {
        const upd = U.date(O.get(row, O2D.STATUS_AT));
        if (String(O.get(row, O2D.STATUS)) !== evText && (!upd || upd < evAt)) { O.set(row, O2D.STATUS, evText); if (O.has(O2D.STATUS_AT)) O.set(row, O2D.STATUS_AT, now); writes++; }
      }
      const rch = U.date(L.get(i, 'reached_at')), dlv = U.date(L.get(i, 'delivered_at'));   // only into blank cells; ERP still wins later
      if (rch && O.has(O2D.REACHED) && !U.date(O.get(row, O2D.REACHED))) { O.set(row, O2D.REACHED, rch); writes++; }
      if (dlv && R.in && O.has(O2D.DELIV) && !U.date(O.get(row, O2D.DELIV))) { O.set(row, O2D.DELIV, dlv); writes++; }
      Object.keys(want).forEach((hh) => { if (!U.same(want[hh], O.get(row, hh), S.O2D_DATES.has(hh))) { O.set(row, hh, want[hh]); writes++; } });
      if (writes > w0) O.set(row, 'Rewari · last event at (robot)', now);
      const od = U.date(O.get(row, O2D.DELIV));                     // read back: O2D delivered date closes the LR here
      if (od && !U.date(L.get(i, 'delivered_at'))) { L.set(i, 'delivered_at', od); L.set(i, 'lr_status', 'Delivered'); }
    }
    await O.flush();
  }
  c.note.push('O2D cells written ' + writes);
  return writes;
}

/* ============================================================================================== S5 · Rewari stock (a view, rebuilt on demand) */
function stock(c) {
  const L = c.lrs, T = c.trips, now = U.now(), rows = [], warnH = cfgn('E-way bill warning (hours before expiry)', 12), stockH = cfgn('Rewari stock escalation after (hours)', 24), vehOf = {}, vClose = {};
  T.rows.forEach((r) => { vehOf[r.trip_id] = r.vehicle_no; vClose[r.trip_id] = String(r.vehicle_closing_status); });
  L.rows.forEach((r, i) => {
    const dec = String(r.rewari_decision), cl = vClose[r.trip_id] || '';
    const inStock = /^(offloaded|partly)/i.test(dec) || (/^hold/i.test(dec) && cl !== '' && !/held/i.test(cl));   // + holds left behind · partly = only the packages left here
    if (!inStock || /delivered/i.test(r.lr_status)) return;
    const off = U.date(r.decided_at), age = off ? Math.round(((now - off) / 3600) * 10) / 10 : '';
    const ev = U.date(r.ewb_valid_until), left = ev ? Math.round((ev - now) / 3600) : '', flag = [];
    if (age !== '' && age >= stockH && !r.onward_loaded_at) flag.push('In stock ' + Math.floor(age) + ' h');
    if (left !== '' && left <= warnH) flag.push(left < 0 ? 'E-WAY BILL EXPIRED' : 'E-way expires in ' + left + ' h');
    if (!ev && r.ewb_no) flag.push('E-way validity unknown');
    if (/cancel/i.test(r.part_b_status)) flag.push('E-WAY BILL CANCELLED');
    rows.push({ lr: r.lr_no, trip: r.trip_id, veh: vehOf[r.trip_id] || '', party: r.billing_party, consignee: r.consignee, dest: r.destination, pkgs: /^partly/i.test(dec) ? r.pkgs_offloaded + ' of ' + r.pkgs : r.pkgs, kg: r.weight_kg,
      off, age, ev, left, onward: r.onward_vehicle, loadedAt: r.onward_loaded_at, partB: r.part_b_status, status: r.lr_status, flag: flag.join(' · '), i });
  });
  return rows.sort((a, b) => (a.off || 0) - (b.off || 0));
}
module.exports = { RH, ctx, lrsByTrip, tick, optStop, inside, kmTo, stops, saveStops, stepStates, syncO2D, stock };
