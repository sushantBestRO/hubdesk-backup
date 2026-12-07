'use strict';
/* BRL Hub Desk · desk API for the hubs (was 58c): page data, check-in, LR decisions, Rewari stock → onward → delivered, halt cards, driver link.
   Every write takes the lock, checks who is tapping, is stamped in events; the O2D row is updated right after the phone has its answer. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), H = require('../core/hub'), P = require('../core/perfios'), W = require('../core/whatsapp'), A = require('./auth');
const { cfgv, hub: hubOf } = Mst;
const RH = H.RH;

function afterSync(R, tripId) {
  R.after.push(async () => { try { const c = await H.ctx(); await H.syncO2D(c, tripId); await c.lrs.flush(); } catch (e) { await D.log('PAGE', 'O2D write-back failed: ' + U.err(e), 0, 'retry next tick'); } });
}
const actOf = (s) => (/^offloaded/i.test(s) ? RH.ACT.OFF : /^continues/i.test(s) ? RH.ACT.CONT : /^hold/i.test(s) ? RH.ACT.HOLD : /^loaded/i.test(s) ? RH.ACT.LOADED : '');
const dt = (v) => U.date(String(v || '').replace('T', ' '));

/* ============================================================================================== page data */
async function data(R, hub) {
  hub = String(hub || '').toUpperCase(); const u = A.user(R); if (!u.doers.length) U.fail('Not allowed');
  if (!u.all && !u.hubs.includes(hub)) U.fail('Your login is not set up for ' + hub);
  const c = await H.ctx(), T = c.trips, L = c.lrs, by = H.lrsByTrip(L), now = U.now(), Hb = hubOf(c.hubs, hub) || { lrWords: [] }, vehicles = [];
  T.rows.forEach((r, ti) => {
    const id = r.trip_id, status = String(r.trip_status), closing = String(r.vehicle_closing_status);
    if (!id || /closed/i.test(status)) return;
    const st = H.stops(T, ti), Sx = st[hub] || {}, idx = by[id] || [];
    let here = [];
    if (hub === 'REWARI') { if (closing && !/held/i.test(closing)) return; }
    else { if (Sx.done || (st.REWARI && st.REWARI.in)) return; if (!idx.some((i) => L.get(i, 'optional_stop') === hub)) return; }
    here = idx.filter((i) => !/^offloaded/i.test(L.get(i, 'optional_stop_decision')));
    if (!here.length) return;
    const km = hub === 'REWARI' ? r.km_to_rewari : '';
    vehicles.push({ trip: id, veh: r.vehicle_no, type: r.vehicle_type, cap: r.capacity_kg, kg: r.loaded_kg, fill: r.fill_pct, inside: !!(Sx.in && !Sx.out), inAt: Sx.in ? U.f(Sx.in) : '', inBy: Sx.by || '',
      hoursIn: Sx.in ? U.hrs(now - Sx.in) : '', km: km === '' ? '' : Number(km), place: r.gps_time ? r.now_at_gps : '', gpsAt: r.gps_time ? U.f(r.gps_time) : '', status, closing, flag: r.flag,
      holdReason: r.hold_reason_vehicle, holdUntil: U.iso(r.hold_release_by), driver: r.driver_mobile, stops: r.planned_stops,
      lrs: here.map((i) => {
        const dest = String(L.get(i, 'destination')), from = String(L.get(i, 'from_place'));
        const pre = hub === 'REWARI' ? (L.get(i, 'rewari_decision') ? actOf(L.get(i, 'rewari_decision')) : L.get(i, 'planned_at_rewari'))
          : U.wordHit(Hb.lrWords, dest) ? RH.ACT.OFF : U.wordHit(Hb.lrWords, from + ' ' + L.get(i, 'series_office')) ? RH.ACT.LOADED : RH.ACT.CONT;
        return { lr: L.get(i, 'lr_no'), party: L.get(i, 'billing_party'), consignee: L.get(i, 'consignee'), dest, from, pkgs: L.get(i, 'pkgs'), kg: L.get(i, 'weight_kg'), ewb: L.get(i, 'ewb_no'),
          ewbTill: U.f(L.get(i, 'ewb_valid_until')), pre, saved: hub === 'REWARI' ? L.get(i, 'rewari_decision') : L.get(i, 'optional_stop_decision'), reason: L.get(i, 'hold_reason'), until: U.iso(L.get(i, 'release_by')) };
      }) });
  });
  vehicles.sort((a, b) => (b.inside - a.inside) || ((a.km === '' ? 1e6 : a.km) - (b.km === '' ? 1e6 : b.km)));
  const out = { hub, at: U.f(now), vehicles, stock: [], halts: [] };
  if (hub === 'REWARI') {
    out.stock = H.stock(c).map((s) => ({ lr: s.lr, trip: s.trip, veh: s.veh, party: s.party, consignee: s.consignee, dest: s.dest, pkgs: s.pkgs, kg: s.kg, since: U.f(s.off), age: s.age, ewbTill: U.f(s.ev),
      ewbLeft: s.left, onward: s.onward, loadedAt: U.f(s.loadedAt), partB: s.partB, status: s.status, flag: s.flag, held: /^hold/i.test(L.get(s.i, 'rewari_decision')), reason: L.get(s.i, 'hold_reason'), ewb: L.get(s.i, 'ewb_no') }));
    out.halts = (await D.all("SELECT * FROM halts WHERE card LIKE 'OPEN%' OR card LIKE 'ANSWERED%' ORDER BY id")).map((x) => ({ id: x.card_id, trip: x.trip_id, veh: x.vehicle, place: x.place,
      since: U.f(x.standing_since), hours: Number(x.hours) || 0, card: x.card, status: x.desk_status, note: x.desk_note, again: U.f(x.check_again_at), driverSaid: x.driver_said, driverReason: x.driver_reason,
      voice: x.driver_voice, photo: x.driver_pod_photo, driverAt: U.f(x.driver_at), km: x.gps_km_to_consignee === null ? '' : Number(x.gps_km_to_consignee), flag: x.flag }))
      .sort((a, b) => (a.card === 'OPEN' ? 0 : 1) - (b.card === 'OPEN' ? 0 : 1));
  }
  return out;
}

/* ============================================================================================== check-in (GPS silent) */
async function checkin(R, hub, tripId, who) {
  const a = allowedHub(R, hub, who); hub = String(hub).toUpperCase();
  return D.lock(async () => {
    const c = await H.ctx(), T = c.trips, ti = T.find('trip_id', tripId); if (ti < 0) U.fail('Trip not found');
    const st = H.stops(T, ti), now = U.now(); st[hub] = st[hub] || {};
    if (!st[hub].in) { st[hub].in = now; st[hub].by = 'Desk · ' + a.doer.name; }
    delete st[hub].out;
    H.saveStops(T, ti, st); H.stepStates(c); await T.flush();
    await D.event({ at: now, hub, who: a.doer.name, login: a.user.email, trip_id: tripId, vehicle: T.get(ti, 'vehicle_no'), action: 'Checked in by desk (GPS did not show it)' });
    if (hub === 'REWARI') afterSync(R, tripId);
    return 'Checked in at ' + U.title(hub) + ' · ' + U.f(now);
  });
}
const allowedHub = (R, hub, who) => A.allowed(R, hub, who);

/* ============================================================================================== vehicle submit (S2 / S4) */
/** p = {hub, trip, who, lrs:[{lr, action, pkgs, short, photo, reason, until}], closing:{status, reason, until, note, next}} */
async function submit(R, p) {
  p = p || {}; const a = A.allowed(R, p.hub, p.who), hub = String(p.hub).toUpperCase(), now = U.now(), photos = {};
  (p.lrs || []).forEach((x) => { if (x.photo) photos[x.lr] = A.saveFile(x.photo, x.lr + '_' + hub + '_' + U.fmt(now, 'ymd-Hi')); });   // photos first, outside the lock
  const out = await D.lock(async () => {
    const c = await H.ctx(), T = c.trips, L = c.lrs, ti = T.find('trip_id', p.trip); if (ti < 0) U.fail('Trip not found — refresh the page');
    const idx = (H.lrsByTrip(L)[p.trip] || []).filter((i) => hub !== 'REWARI' || !/^offloaded/i.test(L.get(i, 'optional_stop_decision')));
    const got = {}; (p.lrs || []).forEach((x) => { got[U.key(x.lr)] = x; });
    const miss = idx.filter((i) => !got[U.key(L.get(i, 'lr_no'))] || !got[U.key(L.get(i, 'lr_no'))].action).map((i) => L.get(i, 'lr_no'));
    if (miss.length) U.fail('Choose for every LR first: ' + miss.join(', '));
    idx.forEach((i) => {
      const x = got[U.key(L.get(i, 'lr_no'))];
      if (x.action === RH.ACT.HOLD && (!x.reason || !dt(x.until))) U.fail('LR ' + x.lr + ': hold needs a reason and the expected release time');
      if (x.action === RH.ACT.OFF && (x.pkgs === '' || x.pkgs === null || x.pkgs === undefined)) U.fail('LR ' + x.lr + ': type the packages offloaded');
      if (x.action === RH.ACT.PART) { const tot = U.n0(L.get(i, 'pkgs')), pk = Number(x.pkgs) || 0; if (pk < 1 || (tot && pk >= tot)) U.fail('LR ' + x.lr + ': partly offloaded — type the packages left at Rewari (1 to ' + (tot ? tot - 1 : '…') + '); the rest continue on the vehicle'); }
    });
    const cl = p.closing || {};
    if (hub === 'REWARI') {
      if (!RH.CLOSE.includes(cl.status)) U.fail('Choose the vehicle closing status');
      if (/held/i.test(cl.status) && (!cl.reason || !dt(cl.until))) U.fail('Vehicle held: choose the reason and the expected release time');
      const anyCont = idx.some((i) => [RH.ACT.CONT, RH.ACT.PART].includes(got[U.key(L.get(i, 'lr_no'))].action));
      if (/released empty/i.test(cl.status) && anyCont) U.fail('"Released empty" but an LR is marked Continues on vehicle');
      if (/departed/i.test(cl.status) && !anyCont) U.fail('"Departed for delivery" but no LR continues on the vehicle');
    }
    const st = H.stops(T, ti); st[hub] = st[hub] || {};
    if (!st[hub].in) { st[hub].in = now; st[hub].by = 'Desk · ' + a.doer.name; }
    const when = U.fmt(now, 'd-M g:i A'), veh = T.get(ti, 'vehicle_no'), name = a.doer.name;
    for (const i of idx) {
      const x = got[U.key(L.get(i, 'lr_no'))], lr = L.get(i, 'lr_no'), photo = photos[x.lr] || '', act = x.action, until = dt(x.until), pk = Number(x.pkgs) || 0, short = !!x.short;
      if (hub === 'REWARI') {
        L.set(i, 'rewari_decision', act); L.set(i, 'decided_at', now); L.set(i, 'decided_by', name);
        const offl = act === RH.ACT.OFF || act === RH.ACT.PART, rest = U.n0(L.get(i, 'pkgs')) - pk;
        L.set(i, 'pkgs_offloaded', offl ? pk : ''); L.set(i, 'shortage_damage', offl ? (short ? 'Y' : 'N') : '');
        if (photo) L.set(i, 'photo', photo);
        L.set(i, 'hold_reason', act === RH.ACT.HOLD ? x.reason : ''); L.set(i, 'release_by', act === RH.ACT.HOLD ? until : '');
        L.set(i, 'lr_status', act === RH.ACT.OFF ? 'In Rewari stock' : act === RH.ACT.HOLD ? 'Held at Rewari'
          : act === RH.ACT.PART ? 'Part at Rewari · ' + pk + ' pkgs here · ' + rest + ' on vehicle' + (/departed/i.test(cl.status) ? ' → delivery' : '')
          : /departed/i.test(cl.status) ? 'On vehicle → delivery' : 'On vehicle at Rewari');
      } else {
        L.set(i, 'optional_stop_decision', act + ' · ' + U.title(hub) + ' · ' + when + ' · ' + name + (act === RH.ACT.OFF ? ' · ' + pk + ' pkgs' + (short ? ' · SHORT/DAMAGE' : '') : '') + (act === RH.ACT.HOLD ? ' · ' + x.reason : ''));
        if (photo) L.set(i, 'photo', photo);
        if (act === RH.ACT.OFF) L.set(i, 'lr_status', 'Offloaded at ' + U.title(hub));
      }
      L.set(i, 'updated_at', now);
      await D.event({ at: now, hub, who: name, login: a.user.email, trip_id: p.trip, vehicle: veh, lr_no: lr, action: act === RH.ACT.PART ? act + ' · ' + pk + ' here, ' + (U.n0(L.get(i, 'pkgs')) - pk) + ' continue' : act,
        pkgs: act === RH.ACT.OFF || act === RH.ACT.PART ? pk : '', shortage_damage: act === RH.ACT.OFF || act === RH.ACT.PART ? (short ? 'Y' : 'N') : '',
        photo, reason: x.reason || '', release_by: until || '', note: x.note || '' });
    }
    if (hub === 'REWARI') {
      const held = /held/i.test(cl.status);
      T.set(ti, 'actual_decided_at', now); T.set(ti, 'decided_by', name); T.set(ti, 'vehicle_closing_status', cl.status); T.set(ti, 'closing_note', cl.note || '');
      T.set(ti, 'hold_reason_vehicle', held ? cl.reason : ''); T.set(ti, 'hold_release_by', held ? dt(cl.until) : ''); T.set(ti, 'return_load_next_trip', /return/i.test(cl.status) ? cl.next || '' : '');
      if (/departed|released|return/i.test(cl.status) && !st.REWARI.out) st.REWARI.out = now;
      await D.event({ at: now, hub, who: name, login: a.user.email, trip_id: p.trip, vehicle: veh, action: 'Vehicle: ' + cl.status, reason: cl.reason || '', release_by: dt(cl.until) || '', note: [cl.note, cl.next].filter(Boolean).join(' · ') });
    } else {
      st[hub].done = now;
      await D.event({ at: now, hub, who: name, login: a.user.email, trip_id: p.trip, vehicle: veh, action: 'Vehicle closed at ' + U.title(hub) });
    }
    H.saveStops(T, ti, st); H.stepStates(c); await T.flush(); await L.flush();
    if (hub === 'REWARI' && /departed/i.test(cl.status)) { try { await W.driverAuto(c, p.trip, 'departed Rewari'); await T.flush(); } catch (e) { await D.log('WA', 'driver link failed: ' + U.err(e), 0, 'failed'); } }
    return 'Saved · ' + veh + ' · ' + idx.length + ' LRs' + (hub === 'REWARI' ? ' · ' + cl.status : '');
  });
  afterSync(R, p.trip);
  return out;
}

/* ============================================================================================== Rewari stock → onward → delivered (S5) */
/** p = {lr, who, vehicle, kind ('Own' | 'Market'), driver, partB} */
async function onward(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who), v = U.veh(p.vehicle), m = U.mob(p.driver);
  if (!U.isVeh(v)) U.fail('Vehicle no. looks wrong: ' + (p.vehicle || ''));
  if (m.length !== 10) U.fail('Driver mobile must be 10 digits');
  const lr0 = await D.one('SELECT * FROM lrs WHERE lr_no=?', [p.lr || '']); if (!lr0) U.fail('LR not found');
  const chk = await P.ewbCheck(lr0.ewb_no, v);
  if (chk.state === 'CANCELLED') U.fail('This e-way bill is CANCELLED. Get a new e-way bill before loading.');
  if (chk.state === 'EXPIRED') U.fail('This e-way bill expired on ' + U.f(chk.valid) + '. Get it extended before loading.');
  if (chk.state === 'NOT_UPDATED') U.fail('E-way bill Part B still shows ' + (chk.veh || 'another vehicle') + '. Update Part B to ' + v + ' first.');
  if ((chk.state === 'NO_API' || chk.state === 'NO_EWB') && !p.partB) U.fail('Tick "Part B updated to ' + v + '" after updating the e-way bill.');
  return D.lock(async () => {
    const c = await H.ctx(), L = c.lrs, i = L.find('lr_no', p.lr), now = U.now(); if (i < 0) U.fail('LR not found');
    if (!/^(offloaded|partly)/i.test(L.get(i, 'rewari_decision'))) U.fail('Release the hold first');
    L.set(i, 'onward_vehicle', v); L.set(i, 'onward_kind', p.kind || ''); L.set(i, 'onward_driver_mobile', m); L.set(i, 'onward_loaded_at', now);
    L.set(i, 'part_b_status', chk.state === 'OK' ? 'Updated · ' + v + ' (API)' : 'Confirmed by ' + a.doer.name);
    L.set(i, 'lr_status', 'Loaded on ' + v); L.set(i, 'updated_at', now); await L.flush();
    await D.event({ at: now, hub: 'REWARI', who: a.doer.name, login: a.user.email, trip_id: L.get(i, 'trip_id'), vehicle: v, lr_no: p.lr, action: 'Loaded on delivery vehicle (' + (p.kind || '') + ')', note: 'Driver ' + m + ' · Part B: ' + L.get(i, 'part_b_status') });
    afterSync(R, L.get(i, 'trip_id'));
    let wa = '';
    if (W.dtOn()) { try { await W.driverAuto(c, 'LR:' + p.lr, 'loaded on ' + v, m, v); wa = W.dtLive() ? ' Driver gets the POD link on WhatsApp.' : ''; } catch (e) { await D.log('WA', 'driver link failed: ' + U.err(e), 0, 'failed'); } }
    return 'LR ' + p.lr + ' loaded on ' + v + '. GPS and client mails follow ' + v + ' for this LR.' + wa;
  });
}
async function releaseHold(R, lr, who) {
  const a = A.allowed(R, 'REWARI', who);
  return D.lock(async () => {
    const c = await H.ctx(), L = c.lrs, i = L.find('lr_no', lr), now = U.now(); if (i < 0) U.fail('LR not found');
    L.set(i, 'rewari_decision', RH.ACT.OFF); L.set(i, 'decided_at', now); L.set(i, 'decided_by', a.doer.name); L.set(i, 'lr_status', 'In Rewari stock'); L.set(i, 'hold_reason', ''); L.set(i, 'release_by', ''); await L.flush();
    await D.event({ at: now, hub: 'REWARI', who: a.doer.name, login: a.user.email, trip_id: L.get(i, 'trip_id'), lr_no: lr, action: 'Hold released → Rewari stock' });
    afterSync(R, L.get(i, 'trip_id'));
    return 'LR ' + lr + ' released — ready to load.';
  });
}
/** desk confirms delivery of a stock LR. Only possible after a Rewari check-in. at = 'yyyy-MM-ddTHH:mm' or blank (now). */
async function delivered(R, lr, who, at = '') {
  const a = A.allowed(R, 'REWARI', who);
  return D.lock(async () => {
    const c = await H.ctx(), L = c.lrs, T = c.trips, i = L.find('lr_no', lr), now = U.now(); if (i < 0) U.fail('LR not found');
    const ti = T.find('trip_id', L.get(i, 'trip_id'));
    if (ti < 0 || !T.get(ti, 'rewari_in_at')) U.fail('No Rewari check-in for this LR — delivered is locked');
    if (!L.get(i, 'onward_loaded_at')) U.fail('Load it on a delivery vehicle first');
    let d = dt(at) || now; if (d > now) d = now;
    L.set(i, 'delivered_at', d); L.set(i, 'lr_status', 'Delivered'); L.set(i, 'updated_at', now); await L.flush();
    await D.event({ at: now, hub: 'REWARI', who: a.doer.name, login: a.user.email, trip_id: L.get(i, 'trip_id'), vehicle: L.get(i, 'onward_vehicle'), lr_no: lr, action: 'Delivered (desk)', note: 'Delivered at ' + U.f(d) });
    afterSync(R, L.get(i, 'trip_id'));
    return 'LR ' + lr + ' delivered · ' + U.f(d) + '. The client gets the unloaded mail on their trail.';
  });
}

/* ============================================================================================== long-halt card answer (S6) */
/** p = {id, who, status, note, fixAt} */
async function halt(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who), opt = RH.HALT_STATUS.find((x) => x[0] === p.status);
  if (!opt) U.fail('Choose a status');
  const fix = dt(p.fixAt);
  if (p.status === 'Breakdown' && !fix) U.fail('Breakdown: give the expected fix time');
  if (p.status === 'Other' && !String(p.note || '').trim()) U.fail('Other: write one line what is happening');
  return D.lock(async () => {
    const c = await H.ctx(), HC = await D.Tbl.load('halts', 'card_id=?', [p.id]), now = U.now(); if (!HC.rows.length) U.fail('Card not found');
    const again = p.status === 'Breakdown' ? fix : now + opt[1] * 3600;
    HC.set(0, 'desk_status', p.status); HC.set(0, 'desk_note', p.note || ''); HC.set(0, 'answered_at', now); HC.set(0, 'answered_by', a.doer.name);
    HC.set(0, 'check_again_at', again); HC.set(0, 'card', 'ANSWERED'); HC.set(0, 'flag', '');
    if (/at customer/i.test(p.status) && !HC.get(0, 'detention_from')) HC.set(0, 'detention_from', U.date(HC.get(0, 'standing_since')) || now);
    await HC.flush();
    const L = c.lrs, tid = HC.get(0, 'trip_id'), since = U.date(HC.get(0, 'standing_since')) || now;   // client side: reached (detention clock) / delivered
    (H.lrsByTrip(L)[tid] || []).forEach((i) => {
      if (/^offloaded/i.test(L.get(i, 'rewari_decision')) || /^offloaded/i.test(L.get(i, 'optional_stop_decision')) || U.date(L.get(i, 'delivered_at'))) return;
      if (/at customer/i.test(p.status)) L.set(i, 'reached_at', since);
      if (/^delivered|^unloaded/i.test(p.status)) { L.set(i, 'reached_at', since); L.set(i, 'delivered_at', now); L.set(i, 'lr_status', 'Delivered'); }
    });
    await L.flush();
    await D.event({ at: now, hub: 'REWARI', who: a.doer.name, login: a.user.email, trip_id: tid, vehicle: HC.get(0, 'vehicle'), action: 'Halt card: ' + p.status, note: (p.note || '') + ' · check again ' + U.f(again) });
    afterSync(R, tid);
    return 'Saved. The card opens again at ' + U.f(again) + ' if the vehicle is still standing there.';
  });
}

/* ============================================================================================== driver link */
/** returns {link, wa, sent} — DoubleTick when set up, else the desk taps the WhatsApp link from the hub phone */
async function driverLink(R, tripId, who, mobile = '') {
  const a = A.allowed(R, 'REWARI', who);
  return D.lock(async () => {
    const c = await H.ctx(), T = c.trips, ti = T.find('trip_id', tripId); if (ti < 0) U.fail('Trip not found');
    const m = U.mob(mobile || T.get(ti, 'driver_mobile')); if (m.length !== 10) U.fail('Type the driver mobile (10 digits)');
    if (m !== String(T.get(ti, 'driver_mobile'))) T.set(ti, 'driver_mobile', m);
    const v = T.get(ti, 'vehicle_no'); let sent = false, link;
    const text = (l) => 'नमस्ते, BRL Rewari Hub से। गाड़ी ' + v + ' — माल उतरा या नहीं, यहाँ बताइए और POD की फोटो भेजिए: ' + l;
    if (W.dtOn() && String(cfgv('WhatsApp template · driver link')).trim()) { const r = await W.dtDriver(c.lrs, tripId, v, m, 'desk · ' + a.doer.name, true); sent = r.sent; link = r.link; }
    else {
      const t = await W.drvToken(tripId, v, m); link = t.link;
      if (/^api/i.test(cfgv('Driver SMS / WhatsApp (API / LINK)', 'LINK'))) sent = await W.waSend(m, text(link));
      await D.q('UPDATE driver_links SET sent_at=NOW(), sent_via=? WHERE token=?', [sent ? 'API' : 'WhatsApp from hub phone (' + a.doer.name + ')', t.tok]);
    }
    T.set(ti, 'driver_link', link); await T.flush();
    return { link, wa: 'https://wa.me/91' + m + '?text=' + encodeURIComponent(text(link)), sent };
  });
}
module.exports = { data, checkin, submit, onward, releaseHold, delivered, halt, driverLink };
