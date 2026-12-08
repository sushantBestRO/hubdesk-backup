'use strict';
/* BRL Hub Desk · exceptions, robot mails, long-halt cards, Available-for-load NCR, ePOD routing (was 58b).
   Each alert goes once per event (remembered in kv), batched into one mail per kind per run. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), Ml = require('../mail'), H = require('./hub');
const { cfgv, cfgn, hub: hubOf } = Mst;
const { esc, p, kv, table, red, small, button, stats, h, pageLink } = Ml;
const pl = (n, w) => n + ' ' + w + (n > 1 ? 's' : '');

async function alerts(c) {
  const parts = [], jobs = [['skipped', skipped], ['decision', noDecision], ['holds', holds], ['stock', stockAlerts], ['ewb', ewbAlerts], ['morning', morning], ['ncr', ncrMail], ['nocheckin', noCheckinDaily], ['mismatch', erpMismatch], ['dayreport', dayReport]];
  for (const [name, fn] of jobs) { try { const r = await fn(c); if (r) parts.push(name + ' ' + r); } catch (e) { parts.push(name + ' FAILED ' + U.err(e)); } }
  if (c.newHalt.length) { try { await haltMail(c); parts.push('halt cards ' + c.newHalt.length); } catch (e) { parts.push('halt mail FAILED ' + U.err(e)); } }
  if (parts.length) c.note.push(parts.join(', '));
}
/** lat / lng for a GPS fix — geocodes the place text when the device gives only a place name (GTropy) */
async function pos(x) { if (x.lat !== '' && x.lng !== '') return { lat: Number(x.lat), lng: Number(x.lng) }; return x.place ? S.geo(x.place) : null; }

/* ---------------------------------------------------------------------------------------- skipped Rewari (R2) */
async function skipped(c) {
  const T = c.trips, L = c.lrs, by = H.lrsByTrip(L), rew = hubOf(c.hubs, 'REWARI'), now = c.now, hits = [];
  const came = cfgn('Skipped Rewari: came within (km)', 150), away = cfgn('Skipped Rewari: then moved away (km)', 40), nearDest = cfgn('Skipped Rewari: near final destination (km)', 30), freshH = cfgn('GPS fresh within (hours)', 6);
  for (let ti = 0; ti < T.rows.length; ti++) {
    const r = T.rows[ti];
    if (/closed/i.test(r.trip_status) || T.get(ti, 'rewari_in_at') || /skipped rewari/i.test(T.get(ti, 'flag'))) continue;
    const v = U.veh(r.vehicle_no), g = c.gps[v]; if (!g || now - g.time > freshH * 3600) continue;
    const pp = await pos(g); if (!pp) continue;
    let why = ''; const k = rew && rew.lat !== '' ? Math.round(U.km(pp.lat, pp.lng, rew.lat, rew.lng)) : '';
    const mnRaw = T.get(ti, 'closest_to_rewari_km'), mn = Number(mnRaw);
    if (k !== '' && mnRaw !== '' && mn <= came && k > mn + away) why = 'Came within ' + mn + ' km of Rewari, now ' + k + ' km away';
    if (!why) for (const i of by[r.trip_id] || []) {
      const dest = L.get(i, 'consignee_pincode') || L.get(i, 'destination');
      if (!dest || H.optStop(c.hubs, L, i) || (rew && U.wordHit(rew.lrWords, L.get(i, 'destination')))) continue;
      const gg = await S.geo(String(dest)); if (!gg) continue;
      const dk = U.km(pp.lat, pp.lng, gg.lat, gg.lng);
      if (dk <= nearDest) { why = Math.round(dk) + ' km from ' + L.get(i, 'destination') + ' (LR ' + L.get(i, 'lr_no') + ') — no Rewari check-in'; break; }
    }
    if (!why) continue;
    T.set(ti, 'flag', 'Skipped Rewari · ' + why);
    hits.push([esc(v), esc(r.trip_id), esc(g.place || pp.lat + ', ' + pp.lng) + ' · ' + U.f(g.time), esc(why), esc(r.desk_o2d)]);
  }
  if (!hits.length) return '';
  await Ml.send('R2', { subject: 'ALERT – own vehicle did not report at Rewari – ' + hits.map((x) => x[0]).join(', '), kicker: 'REWARI HUB · EXCEPTION · ' + U.day(),
    title: 'SKIPPED REWARI', titleRed: pl(hits.length, 'VEHICLE').toUpperCase() + ' HEADING ON',
    body: p('Dear team,') + p('Every own vehicle from Dronagiri must report at our Rewari hub before delivery. GPS shows these vehicles heading on without a Rewari check-in. Call the driver now and turn the vehicle to Rewari, or tell the hub why not.') +
      table(['Vehicle', 'Trip', 'GPS now', 'Why', 'Desk'], hits) + pageLink() });
  return hits.length;
}

/* ---------------------------------------------------------------------------------------- no decision at Rewari (R3 / R4) */
async function noDecision(c) {
  const now = c.now, dueH = cfgn('Decision due after Rewari in (hours)', 2), escH = cfgn('Escalate no decision after (hours)', 6), nudge = [], escl = [];
  c.trips.rows.forEach((r) => {
    if (r.trip_status !== 'At Rewari – decision due') return;
    const inAt = U.date(r.rewari_in_at); if (!inAt) return;
    const hh = (now - inAt) / 3600; if (hh < dueH) return;
    const row = [esc(r.vehicle_no), esc(r.trip_id), U.f(inAt), Math.floor(hh) + ' h', r.lrs];
    nudge.push(row); if (hh >= escH) escl.push(row);
  });
  let n = 0;
  if (nudge.length && (await Ml.send('R3', { key: 'slot' + Math.floor(now / 7200),   // 58h · English + Hindi
    subject: 'Rewari – decision pending – ' + nudge.length + ' vehicle' + (nudge.length > 1 ? 's' : '') + ' at the hub | रेवाड़ी – ' + nudge.length + ' गाड़ी का फैसला बाकी',
    kicker: 'REWARI HUB · ' + U.day(), title: 'DECISION PENDING · फैसला बाकी', titleRed: nudge.length + ' VEHICLE' + (nudge.length > 1 ? 'S' : '') + ' WAITING · ' + nudge.length + ' गाड़ी इंतज़ार में',
    body: p('Dear Suresh ji, Ajay ji,') + p('These vehicles checked in at Rewari more than ' + dueH + ' hours ago and no LR decision is saved yet. Open the page, tap every LR (Offloaded / Continues / Hold) and close the vehicle.') +
      p('सुरेश जी, अजय जी, नीचे दी गई गाड़ियाँ ' + dueH + ' घंटे से ज़्यादा पहले रेवाड़ी हब पहुँच चुकी हैं, लेकिन अभी तक किसी LR का फैसला सेव नहीं हुआ है। पेज खोलें, हर LR पर Offloaded / Continues / Hold दबाएँ और गाड़ी क्लोज़ करें।') +
      table(['Vehicle / गाड़ी', 'Trip / ट्रिप', 'Checked in / पहुँची', 'Waiting / इंतज़ार', 'LRs / एलआर'], nudge) + pageLink('Open the hub page · हब पेज खोलें'),
    waLines: nudge.map((r) => '• ' + r[0] + ' – ' + r[2] + ' पहुँची – ' + parseInt(r[3], 10) + ' घंटे से – ' + r[4] + ' LR') })) !== 'SKIPPED') n += nudge.length;
  for (const row of escl) {
    await Ml.send('R4', { key: row[1], subject: 'ESCALATION – no decision at Rewari for ' + row[3] + ' – ' + row[0], kicker: 'REWARI HUB · ESCALATION · ' + U.day(),
      title: 'NO DECISION AT REWARI', titleRed: row[0] + ' · ' + row[3],
      body: p('Dear Vinod ji,') + p('The vehicle below has been at our Rewari hub for ' + row[3] + ' with no LR decision on the page, after two reminders to the hub. Please speak to the hub team today.') +
        kv([['Vehicle', row[0]], ['Trip', row[1]], ['Checked in', row[2]], ['LRs on vehicle', row[4]]]) });
  }
  return n ? n + ' waiting' : '';
}

/* ---------------------------------------------------------------------------------------- holds past release (R5 / R6) */
async function holds(c) {
  const now = c.now, escH = cfgn('Hold escalation after release time + (hours)', 2), nudge = [], escl = [];
  c.trips.rows.forEach((r) => {
    if (!/held/i.test(r.vehicle_closing_status) || /closed/i.test(r.trip_status)) return;
    const rel = U.date(r.hold_release_by); if (!rel || now < rel) return;
    const row = ['Vehicle ' + esc(r.vehicle_no), esc(r.hold_reason_vehicle), U.f(rel), U.hrs(now - rel) + ' h late', esc(r.trip_id)];
    nudge.push(row); if (now - rel >= escH * 3600) escl.push(row);
  });
  c.lrs.rows.forEach((r) => {
    if (!/^hold/i.test(r.rewari_decision) || /delivered/i.test(r.lr_status)) return;
    const rel = U.date(r.release_by); if (!rel || now < rel) return;
    const row = ['LR ' + esc(r.lr_no), esc(r.hold_reason), U.f(rel), U.hrs(now - rel) + ' h late', esc(r.trip_id)];
    nudge.push(row); if (now - rel >= escH * 3600) escl.push(row);
  });
  if (!nudge.length) return '';
  const fresh = []; for (const x of nudge) if (!(await D.seen('R5', x[0] + x[2]))) fresh.push(x);
  if (fresh.length) await Ml.send('R5', { subject: 'Rewari – hold past release time – ' + fresh.length, kicker: 'REWARI HUB · HOLDS · ' + U.day(), title: 'HOLD PAST RELEASE TIME', titleRed: fresh.length + ' TO RELEASE OR RE-PLAN',
    body: p('Dear Suresh ji, Ajay ji,') + p('The release time you gave has passed. Release on the page, or set a new hold with the real reason and a new release time.') + table(['Vehicle / LR', 'Reason', 'Release by', 'Late', 'Trip'], fresh) + pageLink() });
  const escFresh = []; for (const x of escl) if (!(await D.seen('R6', x[0] + x[2]))) escFresh.push(x);
  if (escFresh.length) await Ml.send('R6', { subject: 'ESCALATION – Rewari holds overdue – ' + escFresh.length, kicker: 'REWARI HUB · ESCALATION · ' + U.day(), title: 'HOLDS OVERDUE', titleRed: escFresh.length + ' PAST RELEASE + ' + escH + ' H',
    body: p('Dear Vinod ji,') + p('These holds at Rewari are past the promised release time and the hub has not re-planned them.') + table(['Vehicle / LR', 'Reason', 'Release by', 'Late', 'Trip'], escFresh) });
  return nudge.length;
}

/* ---------------------------------------------------------------------------------------- stock older than 24 h (R7) · e-way bills (R8) */
async function stockAlerts(c) {
  const dd = U.ymd(U.now()), fresh = [];
  for (const s of c.stock || []) if (/in stock \d+ h/i.test(s.flag) && !(await D.seen('R7', s.lr + dd))) fresh.push(s);
  if (!fresh.length) return '';
  await Ml.send('R7', { subject: 'Rewari stock older than ' + cfgv('Rewari stock escalation after (hours)', 24) + ' h – ' + pl(fresh.length, 'LR'), kicker: 'REWARI HUB · STOCK · ' + U.day(),
    title: 'REWARI STOCK AGEING', titleRed: pl(fresh.length, 'LR').toUpperCase() + ' WAITING FOR A DELIVERY VEHICLE',
    body: p('Dear Suresh ji, Ajay ji,') + p('These LRs were offloaded at Rewari and are still in our warehouse. Load them on a delivery vehicle today, or tell the P.C what is stopping it.') +
      table(['LR', 'Consignee', 'Destination', 'Offloaded', 'Age'], fresh.map((s) => [esc(s.lr), esc(s.consignee), esc(s.dest), U.f(s.off), Math.floor(s.age) + ' h'])) + pageLink() });
  return fresh.length;
}
async function ewbAlerts(c) {
  const now = c.now, warnH = cfgn('E-way bill warning (hours before expiry)', 12), slot = Math.floor(now / 21600), rows = [];
  for (const r of c.lrs.rows) {
    const dec = String(r.rewari_decision); if (!/^hold|offloaded/i.test(dec) || r.onward_loaded_at || /delivered/i.test(r.lr_status)) continue;
    const ev = U.date(r.ewb_valid_until); if (!ev) continue;
    const left = Math.round((ev - now) / 3600); if (left > warnH) continue;
    if (await D.seen('R8', r.lr_no + slot)) continue;
    rows.push([esc(r.lr_no), esc(r.ewb_no), U.f(ev), left < 0 ? red('EXPIRED') : left + ' h', esc(dec)]);
  }
  if (!rows.length) return '';
  await Ml.send('R8', { subject: 'E-way bill expiring at Rewari – ' + pl(rows.length, 'LR'), kicker: 'REWARI HUB · E-WAY BILL · ' + U.day(), title: 'E-WAY BILL EXPIRING', titleRed: pl(rows.length, 'LR').toUpperCase() + ' HELD / IN STOCK',
    body: p('Dear Suresh ji, Ajay ji,') + p('These LRs are held or in Rewari stock and their e-way bill expires soon. Move them, or get the e-way bill extended before it lapses.') + table(['LR', 'E-way bill', 'Valid until', 'Left', 'Now'], rows),
    glossary: 'E-way bill validity is from ERP (or the e-way bill API when connected).' });
  return rows.length;
}

/* ---------------------------------------------------------------------------------------- morning mail (R1) */
async function morning(c, force = false) {
  const now = c.now, at = String(cfgv('Morning mail at (HH:mm)', '09:30')), dd = U.ymd(now);
  if (!force) { if (U.fmt(now, 'N') == 7 || U.hm(now) < at || (await D.kvGet('RH_MORNING')) === dd) return ''; await D.kvSet('RH_MORNING', dd); }
  const T = c.trips, L = c.lrs, by = H.lrsByTrip(L);
  const list = T.rows.map((r, i) => i).filter((i) => !/closed|departed|released|return load/i.test(T.rows[i].trip_status) && T.rows[i].trip_id)
    .sort((a, b) => (U.date(T.get(a, 'first_cn_at')) || 0) - (U.date(T.get(b, 'first_cn_at')) || 0));
  let body = p('Dear Sir / Madam,') + p('Part-load vehicle details as on ' + U.fmt(now, 'd.m.Y, g:i A') + '. Every vehicle below reports at our Rewari hub; LRs for your branch are offloaded where marked.');
  if (!list.length) body += p('No own part-load vehicle is open today.');
  let tw = 0, tc = 0, standing = 0;
  list.forEach((ti, n) => {
    const r = T.rows[ti], idx = by[r.trip_id] || [], cap = U.n0(r.capacity_kg), wt = U.n0(r.loaded_kg), since = U.date(r.standing_since), fill = r.fill_pct;
    tw += wt; tc += cap; if (since) standing++;
    body += h(String(n + 1).padStart(2, '0') + ' · ' + esc(r.vehicle_no) + ' · ' + esc(r.trip_status));
    body += kv([['Vehicle type', esc(r.vehicle_type || '—')], ['Capacity', cap ? U.inr(cap) + ' kg' + (r.capacity_cft ? ' · ' + r.capacity_cft + ' cft' : '') : '— (add in Vehicle Master)'],
      ['Loaded', (wt ? U.inr(wt) + ' kg' : '—') + (fill !== '' ? ' · <b>' + Math.round(fill * 100) + '% full</b>' : '') + ' · ' + pl(idx.length, 'LR')],
      ['Planned stops', esc(r.planned_stops)], ['Now at', esc(r.now_at_gps || 'GPS not available') + (r.gps_time ? ' · ' + U.f(r.gps_time) : '')],
      ['Standing for consolidation', since ? red('since ' + U.hrs(now - since) + ' h') + ' (' + U.f(since) + ')' : '—']]);
    body += table(['LR', 'Party · consignee', 'To', 'Pkgs · kg'], idx.map((i) => {
      const stop = L.get(i, 'optional_stop');
      return [esc(L.get(i, 'lr_no')) + (stop ? '<br>' + red(U.title(stop)) : ''), esc(L.get(i, 'billing_party')) + '<br>' + esc(L.get(i, 'consignee')), esc(L.get(i, 'destination')), (L.get(i, 'pkgs') || '—') + ' · ' + (L.get(i, 'weight_kg') || '—')];
    }), { widths: ['24%', '38%', '20%', '18%'] });
  });
  const st = list.length ? stats([[list.length, 'Vehicles', 'open part-load trips'], [tc ? Math.round((tw / tc) * 100) + '%' : '—', 'Average fill', 'by weight'], [standing, 'Standing', 'for consolidation']]) : '';
  const d2 = U.fmt(now, 'd.m.Y');
  await Ml.send('R1', { subject: 'PART LOAD VEHICLE DETAILS ON DATED ' + d2, kicker: 'DRONAGIRI → REWARI · PART LOAD · ' + U.day(now), title: 'PART LOAD VEHICLE DETAILS',
    titleRed: list.length + ' VEHICLE' + (list.length === 1 ? '' : 'S') + ' · ' + d2, body: st + body,
    glossary: 'Fill % = loaded weight ÷ vehicle capacity (Vehicle Master). Standing = vehicle still at Dronagiri or Rewari waiting for more load / a decision.' });
  return list.length + ' vehicles';
}

/* ---------------------------------------------------------------------------------------- R13 · delivered without Rewari check-in (daily) */
async function noCheckinDaily(c) {
  const now = c.now, dd = U.ymd(now);
  if (U.hm(now) < '11:00' || (await D.kvGet('RH_R13')) === dd) return '';
  await D.kvSet('RH_R13', dd);
  const tin = {}, rows = [];
  c.trips.rows.forEach((r) => { tin[r.trip_id] = { inAt: r.rewari_in_at, veh: r.vehicle_no }; });
  c.lrs.rows.forEach((r, i) => {
    const t = tin[r.trip_id], d = U.date(r.delivered_at);
    if (!t || t.inAt || !d || now - d > 3 * 86400 || H.optStop(c.hubs, c.lrs, i)) return;
    rows.push([esc(r.lr_no), esc(t.veh), esc(r.destination), U.f(d), esc(r.o2d)]);
  });
  if (!rows.length) return '';
  await Ml.send('R13', { subject: 'Delivered without Rewari check-in – ' + pl(rows.length, 'LR') + ' – ' + U.fmt(now, 'd.m.Y'), kicker: 'REWARI HUB · DAILY CHECK · ' + U.day(),
    title: 'DELIVERED WITHOUT CHECK-IN', titleRed: pl(rows.length, 'LR').toUpperCase(),
    body: p('Dear Vinod ji,') + p('ERP or the desk shows these own-vehicle LRs delivered, but the vehicle never checked in at Rewari (GPS or desk). Check with the driver and the hub.') + table(['LR', 'Vehicle', 'Destination', 'Delivered', 'Desk'], rows) });
  return rows.length;
}

/* ---------------------------------------------------------------------------------------- R20 · ERP / GPS says one thing, the app another (20 Nov 2026)
   One nudge per mismatch per day (mail + Hindi WhatsApp to the Rewari doers), Mon–Sat 9 AM – 8 PM, only for items after the cut-off. */
const missFrom = () => U.date(cfgv('Hub misses count from (date)', '2026-11-14')) || 0;
const missLook = () => cfgn('Hub misses look back (days)', 7) * 86400;
function freshMiss(t, now) { const d = U.date(t); return !!d && d >= missFrom() && now - d <= missLook(); }
async function erpMismatch(c) {
  const now = c.now, dump = c.dump || []; if (!dump.length) return '';
  if (U.fmt(now, 'N') == 7 || U.hm(now) < '09:00' || U.hm(now) >= '20:00') return '';
  const dd = U.ymd(now), erp = {}, cnByVeh = {};
  dump.forEach((o) => {
    const cn = U.key(U.g(o, S.RK.cn)); if (!cn) return;
    const del = U.date(U.g(o, ['unloaddate'])) || U.date(U.g(o, ['poddate'])) || U.date(U.g(o, ['receiveddate']));
    erp[cn] = { del, cross: U.veh(U.g(o, ['crossingvehicleno'])) };
    const v = U.veh(U.g(o, S.RK.veh)), d = U.date(U.g(o, S.RK.cnDate));
    if (v && d) (cnByVeh[v] = cnByVeh[v] || []).push({ cn, d, raw: String(U.g(o, S.RK.cn)) });
  });
  const T = c.trips, L = c.lrs, by = H.lrsByTrip(L), vehOf = {}, hits = [], wa = [];
  T.rows.forEach((r) => { vehOf[r.trip_id] = U.veh(r.vehicle_no); });
  L.rows.forEach((r) => {
    const e = erp[U.key(r.lr_no)]; if (!e) return;
    const dec = String(r.rewari_decision), stt = String(r.lr_status);
    if (/delivered/i.test(stt) || !freshMiss(r.decided_at, now)) return;
    const inStock = /offloaded/i.test(dec) && !r.onward_vehicle, held = /hold/i.test(dec);
    if ((inStock || held) && e.del && e.del > U.date(r.decided_at)) hits.push(['LR ' + r.lr_no, 'ERP: delivered ' + U.f(e.del), 'App: ' + (held ? 'on hold at Rewari' : 'in Rewari stock'), 'Mark Loaded / Delivered on the hub page']);
    else if (inStock && e.cross && e.cross !== vehOf[r.trip_id]) hits.push(['LR ' + r.lr_no, 'ERP: loaded on ' + e.cross, 'App: in Rewari stock, no onward vehicle', 'Tap Loaded and enter ' + e.cross]);
  });
  T.rows.forEach((r) => {
    if (/closed/i.test(r.trip_status) || r.vehicle_closing_status) return;
    const inAt = U.date(r.rewari_in_at); if (!inAt || !freshMiss(inAt, now)) return;
    const mine = new Set((by[r.trip_id] || []).map((i) => U.key(L.get(i, 'lr_no'))));
    const nx = (cnByVeh[U.veh(r.vehicle_no)] || []).filter((x) => !mine.has(x.cn) && x.d > inAt + 3600).sort((a, b) => a.d - b.d)[0];
    if (nx) hits.push(['Vehicle ' + r.vehicle_no, 'ERP: new CN ' + nx.raw + ' on ' + U.f(nx.d), 'App: decision due at Rewari since ' + U.f(inAt), 'Tap each LR and close the vehicle']);
  });
  const fresh = []; for (const x of hits) if (!(await D.seen('R20', x[0] + x[1] + dd))) fresh.push(x);
  if (!fresh.length) return '';
  fresh.forEach((x) => wa.push('• ' + x[0] + ' — ' + x[1] + ', ' + x[2]));
  await Ml.send('R20', { subject: 'App not updated – ' + pl(fresh.length, 'item') + ' – ' + U.fmt(now, 'd.m.Y'), kicker: 'REWARI HUB · ERP vs APP · ' + U.day(),
    title: 'ERP SAYS ONE THING, THE APP ANOTHER', titleRed: pl(fresh.length, 'ITEM').toUpperCase(), waLines: wa.slice(0, 12).concat(wa.length > 12 ? ['… +' + (wa.length - 12) + ' more'] : []),
    body: p('Dear Suresh ji,') + p('ERP or GPS shows these moved on, but the hub app still shows the old status. Please update the app now so customer tracking, the stock list and the reports stay right.') + table(['Item', 'ERP / GPS says', 'App says', 'Do this'], fresh.map((x) => [esc(x[0]), esc(x[1]), red(esc(x[2])), esc(x[3])])) + pageLink(),
    glossary: 'Checked every 10 minutes against the ERP dump. Each item is nudged once a day until the app is updated. Items before ' + U.f(missFrom()) + ' are not counted.' });
  return fresh.length;
}

/* ---------------------------------------------------------------------------------------- R19 · yesterday at Rewari: updated vs missed (daily, next morning) */
async function dayReport(c, force = false) {
  const now = c.now, dd = U.ymd(now), at = String(cfgv('Rewari day report mail at (HH:mm)', '09:00'));
  if (!force) { if (U.fmt(now, 'N') == 7 || U.hm(now) < at || (await D.kvGet('RH_R19')) === dd) return ''; }
  const since = Number(await D.kvGet('RH_R19_AT', 0)) || now - 86400;            // from the last report (Monday covers Sat + Sun)
  const T = c.trips, L = c.lrs, by = H.lrsByTrip(L), dueH = cfgn('Decision due after Rewari in (hours)', 2), stockD = cfgn('Rewari stock without onward vehicle (days)', 1);
  const f = (t) => (U.date(t) ? U.f(U.date(t)) : '—');
  /* A · what the hub desk updated */
  const ev = await D.all("SELECT at, who, vehicle, trip_id, lr_no, action, pkgs, note FROM events WHERE hub='REWARI' AND at >= ? AND at < ? ORDER BY at", [U.sqlDt(since), U.sqlDt(now)]);
  const byWho = {}, byAct = {};
  ev.forEach((e) => { byWho[e.who || '—'] = (byWho[e.who || '—'] || 0) + 1; const a = String(e.action).replace(/:.*|\(.*/, '').trim(); byAct[a] = (byAct[a] || 0) + 1; });
  const done = ev.map((e) => [U.f(U.date(e.at)), esc(e.who), esc(e.vehicle), esc(String(e.lr_no).split(',').length > 3 ? String(e.lr_no).split(',').length + ' LRs' : e.lr_no), esc(e.action) + (e.pkgs ? ' · ' + e.pkgs + ' pkgs' : '') + (e.note ? '<br>' + small(esc(String(e.note).slice(0, 80))) : '')]);
  /* B · what should have been updated and was not */
  const miss = [];   // [what, vehicle, trip / LR, since, detail]
  let old = 0; const add = (t, row) => { if (freshMiss(t, now)) miss.push(row); else old++; };
  T.rows.forEach((r, ti) => {
    if (/closed/i.test(r.trip_status)) return;
    const st = H.stops(T, ti), R = st.REWARI || {}, closing = String(r.vehicle_closing_status), idx = by[r.trip_id] || [];
    if (R.in && !closing && now - R.in > dueH * 3600) add(R.in, ['No decision after check-in', esc(r.vehicle_no), esc(r.trip_id) + ' · ' + pl(idx.length, 'LR'), f(R.in), 'Checked in ' + (R.by === 'GPS' ? 'by GPS' : 'by ' + esc(R.by)) + ', LRs not tapped for ' + U.hrs(now - R.in) + ' h']);
    if (R.in && R.out && !closing) add(R.out, ['Vehicle left Rewari, no desk update', esc(r.vehicle_no), esc(r.trip_id), f(R.out), 'GPS shows the vehicle out of the hub; Departed / Held / Released not tapped']);
    if (/held/i.test(closing)) { const rel = U.date(r.hold_release_by); if (rel && now > rel) add(rel, ['Hold past release time', esc(r.vehicle_no), esc(r.trip_id), f(rel), esc(r.hold_reason_vehicle || 'reason not typed') + ' · release the vehicle or extend the hold']); }
  });
  L.rows.forEach((r) => {
    const dec = String(r.rewari_decision), stt = String(r.lr_status);
    if (/offloaded/i.test(dec) && !/delivered/i.test(stt) && !r.onward_vehicle && U.date(r.decided_at) && now - U.date(r.decided_at) > stockD * 86400)
      add(r.decided_at, ['In Rewari stock, no onward vehicle', esc(r.onward_vehicle || '—'), 'LR ' + esc(r.lr_no) + ' · ' + esc(r.destination), f(r.decided_at), esc(r.consignee) + ' · ' + (r.pkgs_offloaded || r.pkgs || '—') + ' pkgs lying ' + Math.floor((now - U.date(r.decided_at)) / 86400) + ' d']);
    if (/hold/i.test(dec) && !/delivered/i.test(stt) && U.date(r.release_by) && now > U.date(r.release_by))
      add(r.release_by, ['LR hold past release time', '—', 'LR ' + esc(r.lr_no) + ' · ' + esc(r.destination), f(r.release_by), esc(r.hold_reason || 'reason not typed') + ' · release to stock or extend']);
    if (r.onward_vehicle && U.date(r.onward_loaded_at) && !/delivered/i.test(stt) && now - U.date(r.onward_loaded_at) > 3 * 86400)
      add(r.onward_loaded_at, ['Loaded onward, delivery not updated', esc(r.onward_vehicle), 'LR ' + esc(r.lr_no) + ' · ' + esc(r.destination), f(r.onward_loaded_at), 'Loaded ' + Math.floor((now - U.date(r.onward_loaded_at)) / 86400) + ' d ago · mark Delivered or tell why not']);
  });
  const HC = await D.Tbl.load('halts', "card LIKE 'OPEN%'");
  HC.rows.forEach((x) => { if (!x.answered_at || U.date(x.answered_at) < U.date(x.standing_since)) add(x.standing_since, ['Halt card not answered', esc(x.vehicle), esc(x.trip_id), f(x.standing_since), esc(x.place) + ' · standing ' + (x.hours || '—') + ' h']); });
  const kinds = {}; miss.forEach((m) => { kinds[m[0]] = (kinds[m[0]] || 0) + 1; });
  /* the mail */
  const from = U.fmt(since, 'd-M g:i A'), to = U.fmt(now, 'd-M g:i A'), nd = ev.length, nm = miss.length;
  let body = p('Dear team,') + p('Rewari hub desk report for <b>' + esc(from) + ' → ' + esc(to) + '</b>: what the hub updated on the app, and what it should have updated but has not. Please close the misses today and reply on this mail where a vehicle or LR needs a decision from Delhi.');
  body += stats([[nd, 'Updates made', Object.keys(byWho).map((w) => w + ' ' + byWho[w]).join(' · ') || 'nobody tapped'], [nm, 'Missed updates', Object.keys(kinds).length + ' kind' + (Object.keys(kinds).length === 1 ? '' : 's')], [T.rows.filter((r) => /^at rewari|held/i.test(r.trip_status)).length, 'Vehicles at Rewari now', 'decision due / held'], [T.rows.filter((r) => /^on way to rewari/i.test(r.trip_status)).length, 'On the way', 'not reached yet']]);
  if (old) body += p(small('Older backlog (before ' + U.f(missFrom()) + ' or over ' + Math.round(missLook() / 86400) + ' days old) not counted here: ' + old + '. Clear it once on the page.'));
  /* C · on time? each LR tap measured from the vehicle's Rewari check-in (negative MIS on speed, per doer) */
  { const lim = cfgn('Decision on time within (minutes)', 60), inAt = {}, per = {}, late = [];
    T.rows.forEach((r) => { const t = U.date(r.rewari_in_at); if (r.trip_id && t) inAt[r.trip_id] = t; });
    ev.forEach((e) => {
      if (!e.lr_no || !/offloaded|continues|hold/i.test(String(e.action))) return;
      const t0 = inAt[e.trip_id], t1 = U.date(e.at); if (!t0 || !t1 || t1 < t0) return;
      const m = Math.round((t1 - t0) / 60), w = e.who || '—'; per[w] = per[w] || [0, 0]; per[w][1]++;
      if (m <= lim) per[w][0]++; else late.push([U.f(t0), U.f(t1), esc(w), esc(e.vehicle), esc(e.lr_no), m >= 120 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min']);
    });
    const tot = Object.keys(per).reduce((a, w) => [a[0] + per[w][0], a[1] + per[w][1]], [0, 0]);
    if (tot[1]) body += h('On time · ' + Math.round(tot[0] * 100 / tot[1]) + '% tapped within ' + lim + ' min of check-in') + small(Object.keys(per).map((w) => esc(w) + ' ' + per[w][0] + '/' + per[w][1] + ' on time').join(' · ')) +
      (late.length ? table(['Checked in', 'Tapped', 'Who', 'Vehicle', 'LR', 'Took'], late.slice(0, 60), { stack: false, widths: ['16%', '16%', '12%', '14%', '24%', '18%'] }) + (late.length > 60 ? small('…and ' + (late.length - 60) + ' more late taps.') : '') : '');
  }
  body += h('Missed · ' + nm) + (nm ? table(['What', 'Vehicle', 'Trip / LR', 'Since', 'Detail'], miss.sort((a, b) => a[0].localeCompare(b[0])).map((m) => [red(m[0]), m[1], m[2], m[3], m[4]]), { widths: ['20%', '12%', '22%', '14%', '32%'] }) : p('Nothing missed — every vehicle and LR that reached Rewari in this period was updated on the app.'));
  body += h('Updated · ' + nd) + (nd ? small(Object.keys(byAct).sort().map((a) => esc(a) + ' ' + byAct[a]).join(' · ')) + table(['When', 'Who', 'Vehicle', 'LR', 'Update'], done, { widths: ['16%', '16%', '14%', '16%', '38%'] }) : p(red('No update was made on the hub app in this period.')));
  if (!force) { await D.kvSet('RH_R19', dd); await D.kvSet('RH_R19_AT', now); }
  await Ml.send('R19', { subject: 'Rewari hub – ' + U.fmt(now, 'd.m.Y') + ' – ' + nd + ' updated, ' + nm + ' missed', kicker: 'REWARI HUB · DAILY REPORT · ' + U.day(now), title: 'REWARI HUB · UPDATED vs MISSED',
    titleRed: nm + ' MISSED', body: body + pageLink(),
    glossary: 'Updated = taps made on bestroadways.com/hub by the Rewari doers (Hub Events). Missed = GPS or ERP says something happened at Rewari that the desk has not entered: check-in without decision, vehicle gone without Departed/Held, stock without onward vehicle, holds past release time, halt cards not answered, onward loads not marked delivered.' });
  return nd + '/' + nm;
}

/* ============================================================================================== S6 · long halt after Rewari */
/** Opens / re-opens / closes halt cards. A vehicle inside the Rewari geofence is never a long halt (hub rules apply). */
async function haltScan(c) {
  const T = c.trips, now = c.now, haltH = cfgn('Long halt after Rewari (hours)', 12), spot = cfgn('Long halt same spot (metres)', 1000), rew = hubOf(c.hubs, 'REWARI');
  const anchors = await D.kvJson('RH_HALT', {}), nextA = {}, latest = {};
  const HC = await D.Tbl.load('halts', "card LIKE 'OPEN%' OR card LIKE 'ANSWERED%' OR standing_since > NOW() - INTERVAL 30 DAY");
  c.halt = HC; c.newHalt = [];
  T.rows.forEach((r, ti) => {                                     // the latest trip of each vehicle that has left Rewari
    const v = U.veh(r.vehicle_no), out = U.date(r.rewari_out_at) || (H.stops(T, ti).REWARI || {}).out;
    if (!v || !out) return;
    const cur = latest[v]; if (cur === undefined || U.date(r.first_cn_at) > U.date(T.get(cur, 'first_cn_at'))) latest[v] = ti;
  });
  for (const v of Object.keys(latest)) {
    const ti = latest[v], first = U.date(T.get(ti, 'first_cn_at'));
    if (T.rows.some((r) => U.veh(r.vehicle_no) === v && U.date(r.first_cn_at) > first)) {   // vehicle is on a new trip: its old cards close
      HC.rows.forEach((x, k) => { if (U.veh(x.vehicle) === v && /^open|answered/i.test(x.card)) HC.set(k, 'card', 'CLOSED · new trip'); }); continue; }
    const upd = U.date(T.get(ti, 'updated_at'));
    if (/closed/i.test(T.get(ti, 'trip_status')) && upd && now - upd > 7 * 86400) continue;
    const g = c.gps[v]; if (!g || now - g.time > 6 * 3600) { if (anchors[v]) nextA[v] = anchors[v]; continue; }
    if (rew && H.inside(g, rew)) continue;                         // at the hub: not a halt
    // halt cards cover the north leg only; a truck back near Dronagiri / on the return run is not the hub's job — Rewari zone (25-Nov-2026)
    { const zone = cfgn('Long halt: only within (km of Rewari)', 500), pp = rew && rew.lat !== '' && rew.lat !== undefined ? await pos(g) : null;
      if (pp && U.km(pp.lat, pp.lng, rew.lat, rew.lng) > zone) { HC.rows.forEach((x, k) => { if (U.veh(x.vehicle) === v && /^open|answered/i.test(x.card)) HC.set(k, 'card', 'CLOSED · outside Rewari zone'); }); continue; } }
    const a = anchors[v]; let same = false;
    if (a) same = a.lat !== '' && a.lat !== undefined && g.lat !== '' ? U.km(a.lat, a.lng, g.lat, g.lng) * 1000 <= spot : !!U.key(a.place) && U.key(a.place) === U.key(g.place);
    if (!same) {                                                   // moved → new anchor, open cards for this vehicle close
      nextA[v] = { lat: g.lat, lng: g.lng, place: g.place, since: g.time };
      HC.rows.forEach((x, k) => { if (U.veh(x.vehicle) === v && /^open|answered/i.test(x.card)) HC.set(k, 'card', 'CLOSED · moved'); });
      continue;
    }
    let since = Number(a.since); if (since > 1e11) since = Math.floor(since / 1000);
    a.since = since; nextA[v] = a;
    const hrs = (now - since) / 3600; if (hrs < haltH) continue;
    const id = 'H-' + v + '-' + U.fmt(since, 'ymdHi'); let k = HC.find('card_id', id);
    if (k < 0) {
      k = HC.append({ card_id: id, trip_id: T.get(ti, 'trip_id'), vehicle: v, place: g.place || g.lat + ', ' + g.lng, lat: g.lat, lng: g.lng, standing_since: since, card: 'OPEN',
        gps_km_to_consignee: await kmToConsignee(c, T.get(ti, 'trip_id'), g) });
      c.newHalt.push(k);
    } else if (/answered/i.test(HC.get(k, 'card'))) {
      const again = U.date(HC.get(k, 'check_again_at'));
      if (again && now >= again) { HC.set(k, 'card', 'OPEN'); HC.set(k, 'flag', 'Still standing after "' + HC.get(k, 'desk_status') + '"'); c.newHalt.push(k); }
    }
    HC.set(k, 'hours', Math.floor(hrs));
  }
  await D.kvSet('RH_HALT', JSON.stringify(nextA));
  await HC.flush();
}
async function kmToConsignee(c, tripId, g) {
  const W = require('./whatsapp'), L = c.lrs, pp = await pos(g); let best = ''; if (!pp) return '';
  for (const i of W.drvIdx(L, tripId)) {
    if (/^offloaded/i.test(L.get(i, 'rewari_decision')) && !String(tripId).startsWith('LR:')) continue;
    const gg = await S.geo(String(L.get(i, 'consignee_pincode') || L.get(i, 'destination'))); if (!gg) continue;
    const k = Math.round(U.km(pp.lat, pp.lng, gg.lat, gg.lng)); if (best === '' || k < best) best = k;
  }
  return best;
}
async function haltMail(c) {
  const HC = c.halt, rows = c.newHalt.map((k) => [esc(HC.get(k, 'vehicle')), esc(HC.get(k, 'place')), U.f(HC.get(k, 'standing_since')), HC.get(k, 'hours') + ' h',
    HC.get(k, 'gps_km_to_consignee') === '' ? '—' : HC.get(k, 'gps_km_to_consignee') + ' km', esc(HC.get(k, 'flag') || 'New')]);
  await Ml.send('R9', { subject: 'Own vehicle standing 12 h+ after Rewari – ' + rows.map((r) => r[0]).join(', '), kicker: 'REWARI HUB · LONG HALT · ' + U.day(),
    title: 'VEHICLE NOT MOVING', titleRed: pl(rows.length, 'CARD').toUpperCase() + ' ON THE HUB PAGE',
    body: p('Dear Suresh ji, Ajay ji,') + p('These own vehicles left Rewari and have been at one place for 12 hours or more. Open the card on the page and choose what is happening — delivered and waiting for return load, at customer waiting to unload, breakdown, no-entry and so on. The driver link on the card asks the driver too.') +
      table(['Vehicle', 'Place', 'Since', 'Standing', 'To consignee', 'Note'], rows) + pageLink('Open the halt cards') });
}

/* ============================================================================================== Available for load · NCR (R10) */
function ncr(c) {
  const HC = c.halt, rows = [], seenV = {}, hb = c.doers.SURESH || {};
  if (!HC) { c.ncr = []; return; }
  for (let k = HC.rows.length - 1; k >= 0; k--) {
    const v = U.veh(HC.get(k, 'vehicle')); if (!v || seenV[v]) continue; seenV[v] = 1;
    if (!/^answered|^open/i.test(HC.get(k, 'card')) || !/return load/i.test(HC.get(k, 'desk_status'))) continue;
    const g = c.gps[v] || {}, m = c.veh[v] || {};
    rows.push([v, m.type || '', m.capKg || '', g.place || HC.get(k, 'place'), U.date(HC.get(k, 'answered_at')), m.driverMobile || '', HC.get(k, 'trip_id'), (hb.name || 'Rewari hub') + (hb.mobile ? ' · ' + hb.mobile : '')]);
  }
  c.ncr = rows;
}
async function ncrMail(c) {
  const rows = c.ncr || [], now = c.now, dd = U.ymd(now), prev = String((await D.kvGet('RH_NCR_LIST', '')) || '').split(','), cur = rows.map((r) => r[0]);
  const fresh = cur.filter((v) => v && !prev.includes(v));
  await D.kvSet('RH_NCR_LIST', cur.join(','));
  const daily = U.hm(now) >= String(cfgv('NCR list mail at (HH:mm)', '10:00')) && (await D.kvGet('RH_NCR_DAY')) !== dd;
  if (!rows.length || (!fresh.length && !daily)) return '';
  if (daily) await D.kvSet('RH_NCR_DAY', dd);
  await Ml.send('R10', { subject: 'Available for load · NCR – ' + pl(rows.length, 'own vehicle') + (fresh.length ? ' (' + fresh.length + ' new)' : '') + ' – ' + U.fmt(now, 'd.m.Y g:i A'),
    kicker: 'REWARI HUB · RETURN LOADS · ' + U.day(), title: 'AVAILABLE FOR LOAD', titleRed: pl(rows.length, 'OWN VEHICLE') + ' IN DELHI / NCR',
    body: p('Dear team,') + p('These own vehicles have delivered and are waiting for a return load. Book a load and call the hub — the vehicle comes off this list as soon as it moves.') +
      table(['Vehicle', 'Type · capacity', 'Now at', 'Free since', 'Driver'], rows.map((r) => [esc(r[0]) + (fresh.includes(r[0]) ? '<br>' + red('NEW') : ''), esc(r[1] || '—') + (r[2] ? '<br>' + U.inr(r[2]) + ' kg' : ''), esc(r[3]), U.f(r[4]), esc(r[5] || '—')])) +
      small('Hub contact: ' + esc(rows[0][7])) });
  return rows.length + (fresh.length ? ' (' + fresh.length + ' new)' : '');
}

/* ============================================================================================== ePOD from the driver (R11) · GPS mismatch (R12) */
async function epodRoute(c, tripId, photoUrl, driverSaid) {
  const W = require('./whatsapp'), L = c.lrs, T = c.trips, isLr = String(tripId).startsWith('LR:'), soft = U.words(cfgv('Soft-copy POD billing clients (comma)'));
  const lrs = W.drvIdx(L, tripId).filter((i) => isLr || !/^offloaded/i.test(L.get(i, 'rewari_decision'))); if (!lrs.length) return;
  const ti = T.find('trip_id', isLr ? L.get(lrs[0], 'trip_id') : tripId), vehNo = isLr ? L.get(lrs[0], 'onward_vehicle') : ti > -1 ? T.get(ti, 'vehicle_no') : '';
  const softHit = lrs.some((i) => { const pp = String(L.get(i, 'billing_party')).toUpperCase(); return soft.some((w) => w && pp.includes(w)); });
  const desk = ti > -1 && /trailer/i.test(T.get(ti, 'desk_o2d')) ? 'customercaretraileroperations@bestroadways.com' : 'customercareoperations@bestroadways.com';
  await Ml.send('R11', { to: desk, cc: softHit ? 'billingdelhi@bestroadways.com, shivshankar.javalgi@bestroadways.com' : '',
    subject: 'ePOD from driver – ' + vehNo + ' – LR ' + lrs.map((i) => L.get(i, 'lr_no')).join(', ') + (softHit ? ' – SOFT-COPY BILLING' : ''),
    kicker: 'REWARI HUB · ePOD · ' + U.day(), title: 'ePOD RECEIVED', titleRed: softHit ? 'BILL ON SOFT COPY TODAY' : 'CHECK AND FILE',
    body: p('Dear POD desk,') + p('The driver uploaded this POD photo from the driver link. Check it is clear, stamped and signed, then save it against the LR.' + (softHit ? ' This client is billed on a soft-copy POD — biller, please make the bill today.' : '')) +
      table(['LR', 'Billing party', 'Consignee', 'Destination'], lrs.map((i) => [esc(L.get(i, 'lr_no')), esc(L.get(i, 'billing_party')), esc(L.get(i, 'consignee')), esc(L.get(i, 'destination'))])) +
      button(photoUrl, 'Open the POD photo') + small('Driver said: ' + esc(driverSaid || '—')) });
}
async function gpsMismatchMail(card, k) {
  await Ml.send('R12', { key: card + 'gps', subject: 'Check – driver says delivered, GPS ' + k + ' km from consignee – ' + card, kicker: 'REWARI HUB · CHECK · ' + U.day(),
    title: 'DRIVER SAYS DELIVERED', titleRed: 'GPS ' + k + ' KM FROM CONSIGNEE',
    body: p('Dear Suresh ji, Ajay ji,') + p('The driver pressed "delivered" but the vehicle GPS is ' + k + ' km from the consignee pincode. Call the driver before confirming the card.') + kv([['Card', esc(card)]]) + pageLink() });
}
module.exports = { alerts, morning, haltScan, ncr, kmToConsignee, epodRoute, gpsMismatchMail, pos, dayReport, erpMismatch };
