'use strict';
/* BRL Hub Desk · North delivery desk API (was 58g): board, taps, instructions, damage / shortage, breakdown, search */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), Ml = require('../mail'), N = require('../core/north'), A = require('./auth'), GP = require('../core/group');
const { cfgv } = Mst;
const { RHN } = N;
const { esc, p: P, kv } = Ml;

function row(B, i, now) {
  const g = (h) => B.get(i, h), u = U.date(g('unloaded_at'));
  return { key: g('row_key'), veh: g('vehicle_no'), status: g('status'), reason: g('reason'), office: g('booking_office'), contact: g('booking_contact'), cns: g('cns'), cnCount: g('cn_count'),
    date: U.f(g('first_cn_date')).replace(/ \d.*$/, ''), party: g('billing_party'), consignee: g('consignee'), dest: g('destination'), pkgs: g('pkgs'), kg: g('weight_kg'), toPay: g('to_pay'),
    place: g('gps_now'), gpsAt: g('gps_time') ? U.f(g('gps_time')) : '', km: g('km_to_destination'), reachedAt: g('reached_at') ? U.f(g('reached_at')) : '', reachedBy: g('reached_by'), days: g('days_at_party'),
    unlStart: g('unloading_started') ? U.f(g('unloading_started')) : '', unloadedAt: u ? U.f(u) : '', unloadedBy: g('unloaded_by'), unloadedToday: !!(u && U.ymd(u) === U.ymd(now)),
    det: g('detention_per_day'), detBy: g('detention_confirmed_by'), paid: g('payment_collected'), instr: g('instruction'), rule: g('client_rule'),
    lastEsc: g('last_escalation') ? U.f(g('last_escalation')) : '', esc: g('escalations'), note: g('desk_note'), lock: N.lockOf(B, i) };
}
async function north(R) {
  if (!A.user(R).doers.length) U.fail('Not allowed');
  const B = await D.Tbl.load('board'), now = U.now(), rows = [];
  B.rows.forEach((r, i) => { const x = row(B, i, now); if (N.open(x.status) || x.unloadedToday) rows.push(x); });
  rows.sort((a, b) => String(a.veh).localeCompare(String(b.veh)));
  return { at: U.f(now), rows, reasons: RHN.REASONS, dmgTypes: RHN.DMG_TYPES, units: RHN.UNITS, incTypes: RHN.INC_TYPES, insTypes: RHN.INS_TYPES, payModes: RHN.PAY_MODES };
}
/** p = {keys:[…] (or key), who, act, reason, amount, by, mode, note, at} — act: reached · unloading · unloaded · not · detention · paid · note · reopen */
async function act(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who), keys = (p.keys || [p.key]).filter(Boolean);
  if (!keys.length) U.fail('Choose a vehicle');
  const escl = [], unl = [];
  const msg = await D.lock(async () => {
    const B = await D.Tbl.load('board'), now = U.now(), name = a.doer.name, ac = String(p.act || ''), done = [], blocked = [];
    let at = U.date(String(p.at || '').replace('T', ' ')) || now; if (at > now) at = now;
    const reach = (i) => { if (!B.get(i, 'reached_at')) { B.set(i, 'reached_at', at); B.set(i, 'reached_by', 'Desk · ' + name); } };
    for (const k of keys) {
      const i = B.find('row_key', k); if (i < 0) continue;
      const v = B.get(i, 'vehicle_no'), lk = N.lockOf(B, i), lockTxt = v + ' (' + (lk === 'PAY' ? 'collect payment first' : 'booking says HOLD') + ')';
      if (ac === 'reached') { reach(i); if ([RHN.ST.WAY, RHN.ST.LEFT].includes(B.get(i, 'status'))) B.set(i, 'status', RHN.ST.AT); }
      else if (ac === 'unloading') { if (lk) { blocked.push(lockTxt); continue; } B.set(i, 'status', RHN.ST.UNL); B.set(i, 'unloading_started', at); B.set(i, 'reason', ''); reach(i); }
      else if (ac === 'unloaded') { if (lk) { blocked.push(lockTxt); continue; } B.set(i, 'status', RHN.ST.DONE); B.set(i, 'unloaded_at', at); B.set(i, 'unloaded_by', name); B.set(i, 'reason', ''); reach(i); unl.push(k); }
      else if (ac === 'not') { if (!p.reason) U.fail('Choose why it is not unloading'); B.set(i, 'status', RHN.ST.NOT); B.set(i, 'reason', p.reason + (p.note ? ' — ' + p.note : '')); reach(i); escl.push(k); }
      else if (ac === 'detention') {
        const amt = Number(String(p.amount || '').replace(/[^\d.]/g, '')); if (!amt) U.fail('Detention ₹ per day?');
        if (!String(p.by || '').trim()) U.fail('Who confirmed the detention?');
        B.set(i, 'detention_per_day', amt); B.set(i, 'detention_confirmed_by', String(p.by).trim() + ' · ' + U.f(now));
      } else if (ac === 'paid') {
        const pa = Number(String(p.amount || '').replace(/[^\d.]/g, '')); if (!pa) U.fail('Amount collected?');
        B.set(i, 'payment_collected', '₹' + U.inr(pa) + ' · ' + (p.mode || '') + ' · ' + name + ' · ' + U.f(now) + (p.note ? ' · ' + p.note : ''));
      } else if (ac === 'note') B.set(i, 'desk_note', String(p.note || '').slice(0, 300));
      else if (ac === 'reopen') { B.set(i, 'status', B.get(i, 'reached_at') ? RHN.ST.AT : RHN.ST.WAY); B.set(i, 'unloaded_at', ''); B.set(i, 'unloaded_by', ''); }
      else U.fail('Unknown action');
      B.set(i, 'updated_at', now); B.set(i, 'updated_by', name); done.push(v);
      await D.event({ at: now, hub: 'DELIVERY', who: name, login: a.user.email, vehicle: v, lr_no: B.get(i, 'cns'), action: 'Delivery · ' + ac + (p.reason ? ' · ' + p.reason : ''),
        note: [p.amount ? '₹' + p.amount : '', p.by || '', p.mode || '', p.note || ''].filter(Boolean).join(' · ') });
    }
    await B.flush();
    unl.splice(0, unl.length, ...unl.map((k) => B.find('row_key', k)).filter((i) => i > -1).map((i) => GP.rowObj(B, i)));   // snapshot for the group line
    if (blocked.length && !done.length) U.fail('Locked: ' + blocked.join(', ') + '. Record the payment / get the hold released first.');
    const word = { reached: 'reached', unloading: 'unloading started', unloaded: 'unloaded', not: 'not unloading — booking office will be told', detention: 'detention saved', paid: 'payment saved', note: 'note saved', reopen: 'reopened' }[ac];
    return done.length + ' row' + (done.length > 1 ? 's' : '') + ' ' + word + '.' + (blocked.length ? ' Locked: ' + blocked.join(', ') : '');
  });
  if (unl.length) R.after.push(async () => { try { await GP.unloaded(unl); } catch (e) { await D.log('GRP', 'खाली post failed: ' + U.err(e), 0, 'failed'); } });
  if (escl.length) R.after.push(async () => { try { await N.escalate(escl, true); } catch (e) { await D.log('R16', 'escalation failed: ' + U.err(e), 0, 'failed'); } });
  return msg;
}
/** desk records an instruction it was told on the phone. p = {who, ref (vehicle / LR), type, amount, details, by} */
async function instr(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who), ref = U.key(p.ref); if (!ref) U.fail('Vehicle no. or LR?');
  if (!RHN.INS_TYPES.includes(p.type)) U.fail('Choose the instruction');
  await D.q('INSERT INTO instructions (ref, instruction, amount, details, given_by, given_at, status) VALUES (?,?,?,?,?,NOW(),?)',
    [String(p.ref).toUpperCase().trim(), p.type, isNaN(Number(p.amount)) || p.amount === '' ? null : Number(p.amount), String(p.details || ''), String(p.by || '').trim() + ' (told ' + a.doer.name + ')', 'ACTIVE']);
  await D.event({ at: U.now(), hub: 'DELIVERY', who: a.doer.name, login: a.user.email, vehicle: ref, action: 'Instruction · ' + p.type, note: (p.by || '') + ' ' + (p.details || '') });
  await D.lock(async () => { const B = await D.Tbl.load('board'); await N.decorate(B); await B.flush(); });
  return 'Instruction saved — it shows on ' + ref + ' now.';
}

/* ---------------------------------------------------------------------------------------- damage / shortage (R17) */
/** p = {who, key, veh, lr, type, qty, unit, seal ('Y'|'N'|''), consignor, note, photos:[dataUrl]} */
async function damage(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who);
  if (!RHN.DMG_TYPES.includes(p.type)) U.fail('Choose: damage, shortage, leakage…');
  if (!Number(p.qty)) U.fail('How many (qty)?');
  if (!(p.photos || []).length && !/shortage/i.test(p.type)) U.fail('Add at least one photo');
  let v = U.veh(p.veh), lr = String(p.lr || '').trim();
  const B = await D.Tbl.load('board'); let i = p.key ? B.find('row_key', p.key) : -1;
  if (i < 0 && v) i = B.rows.findIndex((r) => U.veh(r.vehicle_no) === v && N.open(r.status));
  if (i < 0 && lr) i = B.rows.findIndex((r) => String(r.cns).toUpperCase().includes(lr.toUpperCase()));
  const office = i > -1 ? String(B.get(i, 'booking_office')).split(' / ')[0] : '', cons = i > -1 ? B.get(i, 'consignee') : '', party = i > -1 ? B.get(i, 'billing_party') : '';
  if (!v && i > -1) v = B.get(i, 'vehicle_no'); if (!lr && i > -1) lr = B.get(i, 'cns');
  const consignor = String(p.consignor || '').trim() || party, id = 'DMG-' + U.fmt(U.now(), 'ymd-His');
  const links = (p.photos || []).slice(0, 4).map((d, n) => A.saveFile(d, id + '-' + (n + 1))).filter(Boolean);
  let rep = 1;
  if (U.key(consignor)) (await D.all('SELECT consignor FROM damage WHERE at > NOW() - INTERVAL 30 DAY')).forEach((r) => { if (U.key(r.consignor) === U.key(consignor)) rep++; });
  const book = N.bookOf(office), seal = p.seal === 'Y' ? 'Yes' : p.seal === 'N' ? 'NO — broken' : '', qty = p.qty + ' ' + (p.unit || '');
  await D.q('INSERT INTO damage (report_id, at, by_name, vehicle_no, lr_cn, consignor, consignee, booking_office, type, qty, unit, seal_ok, what_happened, photos, repeat_30d, mailed_to, status) VALUES (?,NOW(),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [id, a.doer.name, v, lr, consignor, cons, office, p.type, Number(p.qty), String(p.unit || ''), seal, String(p.note || ''), links.join('\n'), rep, book.mail, 'OPEN']);
  await D.event({ at: U.now(), hub: 'DELIVERY', who: a.doer.name, login: a.user.email, vehicle: v, lr_no: lr, action: 'Damage report · ' + p.type + ' ' + qty, note: id });
  await GP.loadOwners();
  const own = { booking_office: office, billing_party: party, consignor, consignee: cons, vehicle_no: v, row_key: p.key || '' };
  await Ml.send('R17', { to: book.mail, cc: [book.cc].concat(GP.rmMails([own])).filter(Boolean).join(', '), signer: a.doer.key, subject: String(p.type).toUpperCase() + ' – ' + v + ' – ' + qty + (consignor ? ' – ' + consignor : '') + ' – LR ' + lr,
    kicker: 'NORTH DELIVERY · ' + String(p.type).toUpperCase() + ' · ' + U.day(), title: p.type + ' at unloading', titleRed: v,
    body: P('Dear ' + esc(book.name || 'team') + ' ji,') + P('At unloading we found the following. Please check with the consignor and tell us how to settle it — before the consignee raises a debit note.') +
      kv([['Vehicle', esc(v)], ['LR / CN', esc(lr)], ['Consignor', esc(consignor || '—')], ['Consignee', esc(cons || '—')], ['Found', '<b>' + esc(qty + ' ' + String(p.type).toLowerCase()) + '</b>'],
        ['Seal', esc(seal || 'not checked')], ['What happened', esc(p.note || '—')], ['Photos', links.map((u, n) => '<a href="' + esc(u) + '">Photo ' + (n + 1) + '</a>').join(' · ') || '—']]) +
      (rep > 1 ? P('<b>This is report no. ' + rep + ' for this consignor in the last 30 days.</b> Please take it up with them.') : '') });
  if (i > -1) await D.lock(async () => {
    const B2 = await D.Tbl.load('board'), j = p.key ? B2.find('row_key', p.key) : -1;
    if (j > -1) { B2.set(j, 'desk_note', (B2.get(j, 'desk_note') ? B2.get(j, 'desk_note') + ' · ' : '') + p.type + ' ' + qty + ' (' + id + ')'); await B2.flush(); }
  });
  R.after.push(async () => { try { await GP.damage({ id, type: p.type, vehicle: v, qty, consignor, lr, seal, note: String(p.note || ''), by: a.doer.name, photos: links, row: own }); }
    catch (e) { await D.log('GRP', 'damage post failed: ' + U.err(e), 0, 'failed'); } });
  return p.type + ' report saved (' + id + ') and mailed to ' + (book.name || office || 'the booking office') + '.' + (rep > 1 ? ' Repeat no. ' + rep + ' for this consignor.' : '');
}

/* ---------------------------------------------------------------------------------------- breakdown / accident (R18) */
/** p = {who, veh, type, place, driver, note, photo} */
async function incident(R, p) {
  p = p || {}; const a = A.allowed(R, 'REWARI', p.who), v = U.veh(p.veh);
  if (!U.isVeh(v)) U.fail('Vehicle no. looks wrong');
  if (!RHN.INC_TYPES.includes(p.type)) U.fail('Choose what happened');
  if (!String(p.place || '').trim()) U.fail('Where is the vehicle?');
  const link = p.photo ? A.saveFile(p.photo, 'INC-' + v + '-' + U.fmt(U.now(), 'ymdHi')) : '';
  const loads = await D.lock(async () => {
    const B = await D.Tbl.load('board'), out = [];
    B.rows.forEach((r, i) => {
      if (U.veh(r.vehicle_no) !== v || !N.open(r.status)) return;
      if (/breakdown|accident/i.test(p.type)) { B.set(i, 'status', RHN.ST.BRK); B.set(i, 'reason', p.type + ' · ' + p.place); }
      out.push(r.consignee + ' → ' + r.destination + ' (' + r.booking_office + ')');
    });
    await B.flush(); return out;
  });
  await D.event({ at: U.now(), hub: 'DELIVERY', who: a.doer.name, login: a.user.email, vehicle: v, action: 'Incident · ' + p.type, note: p.place + ' · ' + (p.note || '') });
  await Ml.send('R18', { to: cfgv('Incident mail to', ''), signer: a.doer.key, subject: String(p.type).toUpperCase() + ' – ' + v + ' – ' + p.place, kicker: 'NORTH DELIVERY · INCIDENT · ' + U.day(), title: p.type, titleRed: v,
    body: P('Dear team,') + P('Our vehicle needs help on the road. Details below — please arrange the next step and tell the hub.') +
      kv([['Vehicle', esc(v)], ['What happened', '<b>' + esc(p.type) + '</b>'], ['Where', esc(p.place)], ['Driver', esc(p.driver || '—')], ['Load on it', loads.map(esc).join('<br>') || '—'],
        ['Note', esc(p.note || '—')], ['Photo / video', link ? '<a href="' + esc(link) + '">Open</a>' : '—']]) });
  R.after.push(async () => { try { await GP.incident({ vehicle: v, type: p.type, place: String(p.place), note: String(p.note || ''), by: a.doer.name, photo: link }); } catch (e) { await D.log('GRP', 'incident post failed: ' + U.err(e), 0, 'failed'); } });
  return p.type + ' reported for ' + v + '. Mail sent.';
}

/* ---------------------------------------------------------------------------------------- search */
async function search(R, q) {
  if (!A.user(R).doers.length) U.fail('Not allowed');
  const k = U.key(q); if (k.length < 4) U.fail('Type at least 4 letters / digits');
  const now = U.now(), out = [], like = '%' + k + '%';
  const B = await D.Tbl.load('board', "REPLACE(vehicle_no,' ','') LIKE ? OR REPLACE(REPLACE(REPLACE(UPPER(cns),'-',''),' ',''),',','') LIKE ?", [like, like]);
  B.rows.forEach((r, i) => { const x = row(B, i, now); out.push({ src: 'Delivery board', veh: x.veh, line: x.status + (x.reason ? ' · ' + x.reason : ''), sub: x.consignee + ' → ' + x.dest + ' · ' + x.office + ' · CN ' + x.cns, where: x.place ? x.place + ' · ' + x.gpsAt : '', key: x.key }); });
  (await D.all("SELECT * FROM trips WHERE vehicle_no LIKE ? AND (trip_status <> 'Closed' OR updated_at > NOW() - INTERVAL 5 DAY) ORDER BY id DESC LIMIT 10", [like])).forEach((r) =>
    out.push({ src: 'Rewari trip', veh: r.vehicle_no, line: r.trip_status + (r.vehicle_closing_status ? ' · ' + r.vehicle_closing_status : ''), sub: 'Trip ' + r.trip_id + ' · ' + r.planned_stops, where: r.now_at_gps ? r.now_at_gps + ' · ' + U.f(r.gps_time) : '' }));
  (await D.all("SELECT * FROM lrs WHERE REPLACE(REPLACE(UPPER(lr_no),'-',''),' ','') LIKE ? ORDER BY id DESC LIMIT 10", [like])).forEach((r) =>
    out.push({ src: 'Rewari LR', veh: r.onward_vehicle, line: 'LR ' + r.lr_no + ' · ' + (r.lr_status || r.rewari_decision || 'on trip ' + r.trip_id), sub: r.consignee + ' → ' + r.destination, where: '' }));
  if (!out.some((x) => x.src !== 'Rewari LR') && /^[A-Z]{2}\d/.test(k)) {
    try { const g = await S.gps(Mst.get().veh); Object.keys(g).filter((x) => x.includes(k)).slice(0, 3).forEach((x) => out.push({ src: 'GPS (Data Hub)', veh: x, line: g[x].status || '', sub: g[x].src, where: g[x].place + (g[x].time ? ' · ' + U.f(g[x].time) : '') })); } catch (e) {}
  }
  return out.slice(0, 20);
}
module.exports = { north, act, instr, damage, incident, search };
