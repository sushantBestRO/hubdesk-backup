'use strict';
/* BRL Hub Desk · release 15 · JNPT hub ↔ CHA / shipper — what the export mailboxes do by hand (27 Nov 2026, Director)
   Study of export@ + the 8 export team mailboxes (Sep–Nov 2026, the ~1,500 threads that reach sg@):
   1. ARRIVAL NOTICE — Bharati / Renuka type "Arrival information regarding Export Cargo Consigned to DRONAGIRI for SHIPMENT <CHA>"
      (LR date · LR · pkgs · shipper · invoice; "arrived … waiting unloading"), one per CHA. Now drafted by the robot the moment an
      export LR reaches the hub (truck check-in, or ERP reach date for hired trucks), one draft per CHA, with a planning link.
      Like every customer mail it waits for one manager approval on the Mails tab (r14).
   2. CHA PLANNING — CHAs answer "SEND THE CARGO TO ASHTE CFS TOMORROW MORNING · Prakash 98219 26365" and chase "Pls provide TRUCK #".
      The link in the arrival notice opens party.html: the CHA picks the CFS / yard, the day, the contact person and mobile (or
      "not ready yet") → the LR is intimated on the desk at once, the export group sees it, the planner can allot. A plan given
      before the truck is unloaded waits in jnpt_preplan and is applied when the godown lot appears.
   3. STATUS — "URGENT – STATUS OF LR AGRA-E05671" → answered by hand "still in transit" for days. The desk's LR search now drafts a
      status reply (in transit + km to go / at hub / in godown / CFS asked / out with truck + driver + seal / carted).
   4. EXTRA CHARGES — "Kindly approve door delivery charges Rs 5,000 per GR" asked and approved by mail. Now: Extra charge on the LR →
      customer mail with an Approve / Decline link → the answer is recorded and the booking office + billing get J7.
   5. CONTACTS — the CHA / shipper mail IDs already in the Export Delivery sheet (robot 50, Contacts tab, ~1,800 parties with mail)
      fill the To field of every draft where the desk has not learnt one yet.
   RJ: the doer's step is the record and the communication comes out of it (F.M.S); the customer answers on a page, not in a mail trail. */
const crypto = require('crypto');
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail'), S = require('../sources'), G = require('../google'), cfg = require('../config');
const { cfgv, cfgn } = Mst;
const esc = Ml.esc, nk = (s) => U.key(s).slice(0, 120);

const DDL = [`CREATE TABLE IF NOT EXISTS jnpt_ptokens (
  token VARCHAR(48) PRIMARY KEY, kind VARCHAR(12) NOT NULL, party VARCHAR(200) DEFAULT '', lrs TEXT, extra TEXT,
  created_at DATETIME NULL, created_by VARCHAR(80) DEFAULT '', used_at DATETIME NULL, answer TEXT ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS jnpt_preplan (
  lr_no VARCHAR(40) PRIMARY KEY, cp VARCHAR(120) DEFAULT '', want_on DATETIME NULL, person VARCHAR(120) DEFAULT '', mobile VARCHAR(12) DEFAULT '',
  status VARCHAR(40) DEFAULT '', note VARCHAR(300) DEFAULT '', party VARCHAR(200) DEFAULT '', at DATETIME NULL, applied_at DATETIME NULL ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS jnpt_charges (
  id INT AUTO_INCREMENT PRIMARY KEY, lr_no VARCHAR(40) NOT NULL, office VARCHAR(120) DEFAULT '', party VARCHAR(200) DEFAULT '', kind VARCHAR(60) DEFAULT '',
  amount DECIMAL(12,2) NULL, note VARCHAR(300) DEFAULT '', status VARCHAR(20) DEFAULT 'Asked', token VARCHAR(48) DEFAULT '',
  asked_at DATETIME NULL, asked_by VARCHAR(80) DEFAULT '', answered_at DATETIME NULL, answered_by VARCHAR(160) DEFAULT '', answer_note VARCHAR(300) DEFAULT '', KEY k_lr (lr_no) ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`];
let made = false;
async function tables() {
  if (made) return; for (const s of DDL) await D.q(s);
  for (const x of ["invoice_no VARCHAR(120) DEFAULT ''", "plan_src VARCHAR(80) DEFAULT ''"]) { try { await D.q('ALTER TABLE jnpt_lots ADD COLUMN ' + x); } catch (e) { /* there */ } }
  made = true;
}
const base = () => String(cfg.public_url || 'https://bestroadways.com/hub').replace(/\/+$/, '');
const link = (t) => base() + '/party.html?t=' + t;
async function token(kind, party, lrs, extra, who) {
  await tables(); const t = crypto.randomBytes(18).toString('hex');
  await D.q('INSERT INTO jnpt_ptokens (token, kind, party, lrs, extra, created_at, created_by) VALUES (?,?,?,?,?,NOW(),?)', [t, kind, String(party || '').slice(0, 200), lrs.join(','), JSON.stringify(extra || {}), String(who || 'robot').slice(0, 80)]);
  return t;
}
const clean = (t) => String(t || '').replace(/[^a-f0-9]/gi, '');
async function tok(t) {
  await tables(); t = clean(t); const r = t.length >= 30 ? await D.one('SELECT * FROM jnpt_ptokens WHERE token=?', [t]) : null;
  if (!r) U.fail('This link is not valid. Please call our JNPT hub: ' + hubPhone());
  if (U.now() - U.date(r.created_at) > cfgn('JNPT party link life (days)', 20) * 86400) U.fail('This link has expired. Please reply to our mail or call ' + hubPhone());
  return r;
}
const hubPhone = () => String(cfgv('JNPT hub phone for customers', '022 - 50077533')).trim();

/* ------------------------------------------------------------------------------------- public page (no login, token = key) */
async function ptyData(R, t) {
  const r = await tok(t), lrs = String(r.lrs || '').split(',').filter(Boolean), extra = JSON.parse(r.extra || '{}');
  const lots = lrs.length ? await D.all('SELECT lr_no, pkgs, pkgs_here, consignor, party, consignee, status, carting_point, cha_person, cha_mobile, cutoff_at, run_no, invoice_no FROM jnpt_lots WHERE lr_no IN (' + lrs.map(() => '?').join(',') + ')', lrs) : [];
  const pre = lrs.length ? await D.all('SELECT * FROM jnpt_preplan WHERE lr_no IN (' + lrs.map(() => '?').join(',') + ')', lrs) : [];
  const byLr = {}; lots.forEach((x) => { byLr[U.key(x.lr_no)] = x; }); const preBy = {}; pre.forEach((x) => { preBy[U.key(x.lr_no)] = x; });
  const rows = lrs.map((lr) => { const x = byLr[U.key(lr)] || {}, p = preBy[U.key(lr)] || {}, info = (extra.lrs || {})[lr] || {};
    return { lr, pkgs: x.pkgs_here || x.pkgs || info.pkgs || '', shipper: x.consignor || x.party || info.cnor || '', inv: x.invoice_no || info.inv || '',
      status: x.run_no ? 'On local vehicle ' + x.run_no : x.status === 'Carted' ? 'Carted' : x.carting_point ? 'Planned for ' + x.carting_point : p.cp ? 'Instruction received: ' + p.cp : x.status ? 'In our godown' : 'Reached our hub',
      cp: x.carting_point || p.cp || '', person: x.cha_person || p.person || '', mobile: x.cha_mobile || p.mobile || '', on: x.cutoff_at ? U.fmt(U.date(x.cutoff_at), 'Y-m-d') : p.want_on ? U.fmt(U.date(p.want_on), 'Y-m-d') : '',
      locked: !!x.run_no || x.status === 'Carted' }; });
  const cps = Object.values(require('./jnpt_plan').cps()).map((c) => c.name).sort();
  const ch = r.kind === 'CHARGE' ? await D.one('SELECT * FROM jnpt_charges WHERE token=? ORDER BY id DESC LIMIT 1', [r.token]) : null;
  return { kind: r.kind, party: r.party, rows, cps, used: r.used_at ? U.f(U.date(r.used_at)) : '', phone: hubPhone(), logo: cfgv('Logo URL', ''),
    charge: ch ? { kind: ch.kind, amount: Number(ch.amount) || 0, note: ch.note, lr: ch.lr_no, status: ch.status, answeredAt: ch.answered_at ? U.f(U.date(ch.answered_at)) : '' } : null };
}
/** p = PLAN: {rows:[{lr, cp, on (yyyy-mm-dd), person, mobile, notReady}], name, note}   CHARGE: {ok: true|false, name, note} */
async function ptySubmit(R, t, p) {
  const r = await tok(t); p = p || {}; const who = String(p.name || '').trim().slice(0, 80); if (who.length < 2) U.fail('Please type your name');
  const now = U.now(), lrs = String(r.lrs || '').split(',').filter(Boolean);
  if (r.kind === 'CHARGE') {
    if (typeof p.ok !== 'boolean') U.fail('Tap Approve or Decline');
    const ch = await D.one('SELECT * FROM jnpt_charges WHERE token=? ORDER BY id DESC LIMIT 1', [r.token]); if (!ch) U.fail('Charge not found — please call ' + hubPhone());
    if (ch.status !== 'Asked') U.fail('Already answered: ' + ch.status + ' on ' + U.f(U.date(ch.answered_at)));
    const st = p.ok ? 'Approved' : 'Declined';
    await D.q('UPDATE jnpt_charges SET status=?, answered_at=NOW(), answered_by=?, answer_note=? WHERE id=?', [st, (who + ' · ' + r.party).slice(0, 160), String(p.note || '').slice(0, 300), ch.id]);
    await D.q('UPDATE jnpt_ptokens SET used_at=NOW(), answer=? WHERE token=?', [JSON.stringify(p).slice(0, 4000), r.token]);
    await D.event({ at: now, hub: 'JNPT', who: who + ' (' + r.party + ')', login: 'party link', trip_id: '', vehicle: '', lr_no: ch.lr_no, action: 'JNPT charge · ' + st.toLowerCase() + ' by party · ' + ch.kind + ' ₹' + ch.amount, note: String(p.note || '') });
    await chargeInternal(ch, st, who + ' (' + r.party + ')', p.note);
    return st === 'Approved' ? 'Thank you — approved. Our team will go ahead.' : 'Noted — declined. Our team will call you.';
  }
  const rows = Array.isArray(p.rows) ? p.rows : []; if (!rows.length) U.fail('Nothing to save');
  const Lt = await D.Tbl.load('jnpt_lots', 'lr_no IN (' + lrs.map(() => '?').join(',') + ')', lrs), P = require('./jnpt_plan');
  let n = 0, pre = 0; const lines = [];
  for (const x of rows) {
    const lr = lrs.find((y) => U.key(y) === U.key(x.lr)); if (!lr) continue;
    const notReady = !!x.notReady, cpName = String(x.cp || '').trim(), on = x.on ? U.date(String(x.on) + ' 09:00') : '';
    if (!notReady && !cpName) continue;
    const mob = U.mob(x.mobile), person = String(x.person || '').trim().slice(0, 120);
    const j = Lt.find('lr_no', lr);
    if (j >= 0 && (Lt.get(j, 'run_no') || Lt.get(j, 'status') === 'Carted')) continue;
    if (j >= 0) { applyPlan(Lt, j, { cp: cpName, on, person, mobile: mob, notReady, note: x.note || p.note }, 'CHA link · ' + who + ' (' + r.party + ')', now, P); n++; }
    else { await D.q('REPLACE INTO jnpt_preplan (lr_no, cp, want_on, person, mobile, status, note, party, at) VALUES (?,?,?,?,?,?,?,?,NOW())', [lr, cpName.slice(0, 120), on ? U.fmt(on, 'Y-m-d H:i:s') : null, person, mob, notReady ? 'NOT READY' : 'PLAN', String(x.note || p.note || '').slice(0, 300), (who + ' · ' + r.party).slice(0, 200)]); pre++; }
    lines.push(lr + ': ' + (notReady ? 'not ready yet' : cpName + (on ? ' on ' + U.fmt(on, 'd/m') : '') + (person ? ' · ' + person + ' ' + mob : '')));
  }
  if (!lines.length) U.fail('Choose a CFS / yard (or tick "not ready yet") for at least one LR');
  await Lt.flush();
  await D.q('UPDATE jnpt_ptokens SET used_at=NOW(), answer=? WHERE token=?', [JSON.stringify(p).slice(0, 4000), r.token]);
  await D.event({ at: now, hub: 'JNPT', who: who + ' (' + r.party + ')', login: 'party link', trip_id: '', vehicle: '', lr_no: lines.map((l) => l.split(':')[0]).join(', '), action: 'JNPT · CHA instruction via link', note: lines.join(' | ').slice(0, 900) });
  try {
    await Ml.send('J8', { to: 'export@bestroadways.com', subject: 'JNPT hub – CHA instruction from ' + r.party + ' – ' + lines.length + ' LR', kicker: 'JNPT HUB · ' + U.day(now), title: 'CHA INSTRUCTION RECEIVED', titleRed: r.party,
      body: Ml.p('<b>' + esc(who) + '</b> of <b>' + esc(r.party) + '</b> gave the carting instruction on the hub link:') + Ml.table(['LR', 'Instruction'], lines.map((l) => [esc(l.split(':')[0]), esc(l.split(':').slice(1).join(':'))])) +
        (p.note ? Ml.p('Note: ' + esc(p.note)) : '') + Ml.p(n ? n + ' LR intimated on the desk (Plan tab) — allot a vehicle.' : '') + (pre ? Ml.p(pre + ' LR not yet unloaded — the instruction is applied by itself when the lot reaches the godown.') : '') + Ml.pageLink(),
      signer: 'VAISHALI', suffix: 'BRL JNPT Hub' });
  } catch (e) { await D.log('MAIL J8', 'failed: ' + U.err(e), 0, 'failed'); }
  return 'Thank you. ' + lines.length + ' LR noted' + (n ? ' — our planning desk will send the vehicle and share the truck number.' : ' — it will be planned as soon as the cargo is unloaded.');
}
/** write a CHA plan onto a godown lot (same fields as the desk's Intimate / CHA update) */
function applyPlan(L, j, x, by, now, P) {
  const C = require('./wagroup_jnpt').CHA;
  if (x.notReady) { L.set(j, 'cha_status', C.NODEM); L.set(j, 'cha_status_at', now); L.set(j, 'cha_status_by', by.slice(0, 80)); }
  else {
    const cp = P.cpOf(x.cp); L.set(j, 'carting_point', cp ? cp.name : String(x.cp).slice(0, 120)); if (cp && cp.lat !== '' && cp.lat !== undefined) { L.set(j, 'cp_lat', cp.lat); L.set(j, 'cp_lng', cp.lng); }
    if (x.person) L.set(j, 'cha_person', x.person); if (x.mobile) L.set(j, 'cha_mobile', x.mobile);
    if (x.on) { L.set(j, 'cutoff_at', x.on); L.set(j, 'cha_status', C.DEMAND); L.set(j, 'cha_demand_on', x.on); L.set(j, 'cha_status_at', now); L.set(j, 'cha_status_by', by.slice(0, 80)); }
    L.set(j, 'intimated_at', now); L.set(j, 'intimated_by', by.slice(0, 80)); if (L.get(j, 'status') === 'Waiting for intimation') L.set(j, 'status', 'Intimated');
  }
  if (x.note) L.set(j, 'note', ('CHA: ' + x.note).slice(0, 400)); L.set(j, 'plan_src', by.slice(0, 80)); L.set(j, 'updated_at', now); L.set(j, 'updated_by', by.slice(0, 80));
}
/** called from planTick before the lots are written: CHA instructions that came before the cargo was unloaded */
async function applyPreplans(c, L) {
  await tables(); const pend = await D.all('SELECT * FROM jnpt_preplan WHERE applied_at IS NULL AND at > NOW() - INTERVAL 20 DAY'); if (!pend.length) return;
  const P = require('./jnpt_plan'); let n = 0;
  for (const x of pend) {
    const j = L.find('lr_no', x.lr_no); if (j < 0 || L.get(j, 'run_no') || L.get(j, 'status') === 'Carted') continue;
    applyPlan(L, j, { cp: x.cp, on: x.want_on ? U.date(x.want_on) : '', person: x.person, mobile: x.mobile, notReady: x.status === 'NOT READY', note: x.note }, 'CHA link · ' + x.party, c.now, P);
    await D.q('UPDATE jnpt_preplan SET applied_at=NOW() WHERE lr_no=?', [x.lr_no]); n++;
  }
  if (n) c.note.push('CHA link plans applied: ' + n);
}

/* ------------------------------------------------------------------------------------- arrival notice per CHA (robot) */
async function arrivalTick(c, JT) {
  if (/^n/i.test(cfgv('JNPT arrival notice (Y/N)', 'Y'))) return; await tables();
  const now = c.now, look = now - cfgn('JNPT arrival notice: arrived within (hours)', 24) * 3600; let seen = await D.kvJson('JP_ARR_SEEN', null); const first = !seen; seen = seen || {};
  const cand = [];
  if (JT) JT.live().forEach((i) => {   // own / line trucks: as soon as the truck is at the hub (GPS circle or desk check-in)
    const hin = U.date(JT.get(i, 'hub_in_at')); if (!hin || hin < look) return;
    let lrs = []; try { lrs = JSON.parse(JT.get(i, 'lr_json') || '[]') || []; } catch (e) { return; }
    lrs.filter((x) => x.here !== false && !x.unl && x.keep !== 'go').forEach((x) => cand.push({ lr: x.lr, d: x.d, pkgs: x.pkgsAll ? x.pkgs + ' of ' + x.pkgsAll : x.pkgs, cnor: x.cnor || x.party, cons: x.cons, inv: x.inv || '', office: x.office, veh: JT.get(i, 'vehicle_no'), at: hin }));
  });
  (await D.all("SELECT lr_no, cn_date, pkgs_here, pkgs, consignor, party, consignee, invoice_no, office, src, arrived_at FROM jnpt_lots WHERE arrived_at > FROM_UNIXTIME(?) AND status NOT IN ('Carted','Closed') AND (part_of IS NULL OR part_of='')", [look]))
    .forEach((x) => cand.push({ lr: x.lr_no, d: U.date(x.cn_date), pkgs: x.pkgs_here || x.pkgs, cnor: x.consignor || x.party, cons: x.consignee, inv: x.invoice_no, office: x.office, veh: String(x.src || '').replace(/^.*·\s*/, ''), at: U.date(x.arrived_at) }));
  const fresh = []; cand.forEach((x) => { const k = U.key(x.lr); if (!k || seen[k]) return; seen[k] = now; if (!first) fresh.push(x); });
  Object.keys(seen).forEach((k) => { if (now - seen[k] > 30 * 86400) delete seen[k]; });
  await D.kvSet('JP_ARR_SEEN', JSON.stringify(seen));
  if (first) { c.note.push('Arrival notices: baseline (' + Object.keys(seen).length + ' LR already at the hub — no notice)'); return; }
  if (!fresh.length) return;
  const by = {}; fresh.forEach((x) => { const k = nk(x.cons) || nk(x.cnor) || 'UNKNOWN'; (by[k] = by[k] || []).push(x); });
  const JM = require('./jnpt_mail'); let n = 0;
  for (const k of Object.keys(by)) {
    const g = by[k], cha = g[0].cons || g[0].cnor || 'Consignee', info = {}; g.forEach((x) => { info[x.lr] = { pkgs: x.pkgs, cnor: x.cnor, inv: x.inv }; });
    const t = await token('PLAN', cha, g.map((x) => x.lr), { lrs: info }, 'robot');
    try { await JM.draftOne({ kind: 'ARRIVAL', ref: 'ARR:' + g.map((x) => x.lr).join(',').slice(0, 70), veh: U.uniq(g.map((x) => x.veh)).join(', ').slice(0, 16), cha, at: Math.min(...g.map((x) => x.at)), link: link(t), who: 'robot',
      lrs: g.map((x) => ({ lr: x.lr, d: x.d, pkgs: x.pkgs, cnor: x.cnor, party: x.cnor, cons: x.cons, inv: x.inv, office: x.office })) }); n++; } catch (e) { await D.log('MAIL JP', 'arrival draft failed: ' + U.err(e), 0, 'failed'); }
  }
  if (n) c.note.push('Arrival notices drafted: ' + n + ' (' + fresh.length + ' LR) — waiting approval on the Mails tab');
}

/* ------------------------------------------------------------------------------------- status reply (desk) */
/** p = {who, lr} → a STATUS draft for the party of that LR (approval on the Mails tab, as every customer mail) */
async function statusDraft(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), want = U.key(p.lr); if (want.length < 4) U.fail('Type the LR number');
  const row = await lrStatus(want); if (!row) U.fail('LR ' + p.lr + ' is not on the JNPT desk or in ERP (last 15 days)');
  const JM = require('./jnpt_mail'), lnk = row.ask ? link(await token('PLAN', row.cons || row.cnor || 'Party', [row.ask], { lrs: { [row.ask]: { pkgs: row.pkgs, cnor: row.cnor, inv: row.inv } } }, a.doer.name)) : '';
  const id = await JM.draftOne({ kind: 'STATUS', ref: 'ST:' + row.lr, veh: row.veh || '', at: U.now(), who: a.doer.name, row, link: lnk, lrs: [{ lr: row.lr, d: row.d, pkgs: row.pkgs, cnor: row.cnor, party: row.cnor, cons: row.cons, inv: row.inv }] });
  return 'Status reply for ' + row.lr + ' drafted (' + row.status + ') — check the To address on the Mails tab; a manager approves and sends.' + (id ? '' : '');
}
async function lrStatus(want) {
  const lot = (await D.all('SELECT * FROM jnpt_lots WHERE lr_no LIKE ? ORDER BY id DESC LIMIT 5', ['%' + want.slice(-8)])).find((x) => U.key(x.lr_no).endsWith(want));
  if (lot) {
    const run = lot.run_no ? await D.one('SELECT * FROM jnpt_runs WHERE run_no=?', [lot.run_no]) : null;
    const st = lot.status === 'Carted' ? 'Delivered at ' + (lot.carting_point || 'the CFS') + ' on ' + U.f(U.date(lot.carted_at))
      : run && run.out_at ? 'Out for delivery to ' + run.carting_point + ' since ' + U.f(U.date(run.out_at)) + ' on vehicle ' + run.vehicle_no + (run.driver_mobile ? ' (driver ' + run.driver_mobile + ')' : '') + (run.seal_no ? ', seal ' + run.seal_no : '')
        : run ? 'Vehicle ' + run.vehicle_no + ' allotted for ' + run.carting_point + ' — leaving shortly'
          : lot.carting_point ? 'In our Dronagiri godown — planned for ' + lot.carting_point + (lot.cutoff_at ? ' by ' + U.f(U.date(lot.cutoff_at)) : '')
            : 'In our Dronagiri godown since ' + U.f(U.date(lot.arrived_at)) + ' — waiting for the CHA\'s carting instruction (CFS / yard, date, contact)';
    return { lr: lot.lr_no, d: U.date(lot.cn_date), pkgs: lot.pkgs_here || lot.pkgs, cnor: lot.consignor || lot.party, cons: lot.consignee, inv: lot.invoice_no, veh: run ? run.vehicle_no : '', status: st, ask: !lot.carting_point && !run && lot.status !== 'Carted' ? lot.lr_no : '' };
  }
  const tr = (await D.all("SELECT * FROM jnpt_trips WHERE cns LIKE ? AND status <> 'Closed' ORDER BY id DESC LIMIT 5", ['%' + want.slice(-8) + '%']))[0];
  if (tr) {
    let x = {}; try { x = (JSON.parse(tr.lr_json || '[]') || []).find((y) => U.key(y.lr).endsWith(want)) || {}; } catch (e) { /* */ }
    const st = tr.status === 'Coming to hub' ? 'In transit on vehicle ' + tr.vehicle_no + (tr.km_to_hub ? ' — about ' + Math.round(tr.km_to_hub) + ' km from our JNPT hub' + (Number(tr.km_to_hub) > 0 ? ', expected in about ' + Math.max(1, Math.round(Number(tr.km_to_hub) / cfgn('JNPT ETA average km per day', 450))) + ' day(s)' : '') : '')
      : tr.status === 'Out for delivery' ? 'Out for delivery on the same vehicle ' + tr.vehicle_no : 'Reached our Dronagiri (JNPT) hub on ' + U.f(U.date(tr.hub_in_at)) + ' on vehicle ' + tr.vehicle_no + ' — being unloaded';
    return { lr: x.lr || want, d: x.d, pkgs: x.pkgs, cnor: x.cnor || x.party, cons: x.cons, inv: x.inv, veh: tr.vehicle_no, status: st, ask: tr.status !== 'Coming to hub' ? (x.lr || '') : '' };
  }
  const o = (await S.readDump()).find((y) => U.key(U.g(y, S.RK.cn)).endsWith(want)); if (!o) return null;
  return { lr: String(U.g(o, S.RK.cn)).trim(), d: U.date(U.g(o, S.RK.cnDate)), pkgs: U.n0(U.g(o, S.RK.pkgs)), cnor: String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim(), cons: String(U.g(o, S.RK.consignee)).trim(),
    inv: String(U.g(o, ['invoiceno', 'invno', 'invoicenumber'])).trim(), veh: U.veh(U.g(o, S.RK.veh)), status: 'Booked at ' + String(U.g(o, S.RK.office)).trim() + ' on ' + U.f(U.date(U.g(o, S.RK.cnDate))) + (U.veh(U.g(o, S.RK.veh)) ? ' — in transit on vehicle ' + U.veh(U.g(o, S.RK.veh)) : ' — vehicle being placed'), ask: '' };
}

/* ------------------------------------------------------------------------------------- extra charge (desk → party approval) */
/** p = {who, lr, kind, amount, note} */
async function chargeAsk(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), amt = Math.round(Number(String(p.amount || '').replace(/[^\d.]/g, '')) || 0), kind = String(p.kind || '').trim().slice(0, 60);
  if (!kind) U.fail('Choose the charge (door delivery, detention …)'); if (!(amt > 0)) U.fail('Type the amount in ₹');
  await tables(); const want = U.key(p.lr); const row = await lrStatus(want); if (!row) U.fail('LR not found');
  const party = row.cnor || row.cons || 'Party', t = await token('CHARGE', party, [row.lr], { kind, amount: amt }, a.doer.name);
  await D.q('INSERT INTO jnpt_charges (lr_no, office, party, kind, amount, note, status, token, asked_at, asked_by) VALUES (?,?,?,?,?,?,?,?,NOW(),?)', [row.lr, '', party.slice(0, 200), kind, amt, String(p.note || '').slice(0, 300), 'Asked', t, a.doer.name]);
  await require('./jnpt_mail').draftOne({ kind: 'CHARGE', ref: 'CH:' + row.lr, veh: row.veh || '', at: U.now(), who: a.doer.name, link: link(t), charge: { kind, amount: amt, note: p.note || '' }, lrs: [{ lr: row.lr, d: row.d, pkgs: row.pkgs, cnor: row.cnor, party: row.cnor, cons: row.cons, inv: row.inv }] });
  await D.event({ at: U.now(), hub: 'JNPT', who: a.doer.name, login: a.user.email, trip_id: '', vehicle: row.veh || '', lr_no: row.lr, action: 'JNPT charge · asked · ' + kind + ' ₹' + amt, note: String(p.note || '') });
  return kind + ' ₹' + amt + ' for ' + row.lr + ' — approval mail drafted (Mails tab). The party approves on the link; billing is told by itself.';
}
async function chargeInternal(ch, st, by, note) {
  const off = (await D.one('SELECT office FROM jnpt_lots WHERE lr_no=?', [ch.lr_no]) || {}).office || '';
  const offMail = off ? U.key(off).toLowerCase().replace(/[^a-z]/g, '') + '@bestroadways.com' : '';
  try {
    await Ml.send('J7', { to: [offMail].filter(Boolean).join(', '), cc: 'export@bestroadways.com', subject: 'JNPT hub – extra charge ' + st.toLowerCase() + ' – ' + ch.lr_no + ' – ' + ch.kind + ' ₹' + ch.amount, kicker: 'JNPT HUB', title: 'EXTRA CHARGE ' + st.toUpperCase(), titleRed: ch.lr_no,
      body: Ml.kv([['LR', esc(ch.lr_no)], ['Party', esc(ch.party)], ['Charge', esc(ch.kind) + ' · <b>₹' + U.inr(ch.amount) + '</b>'], ['Asked by', esc(ch.asked_by) + ' · ' + esc(U.f(U.date(ch.asked_at)))], ['Answer', '<b>' + st + '</b> by ' + esc(by) + (note ? ' — ' + esc(note) : '')]]) +
        Ml.p(st === 'Approved' ? 'Please add this to the bill (supplementary bill if the LR is already billed).' : 'The party declined — speak to them before doing the work.'), signer: 'VAISHALI', suffix: 'BRL JNPT Hub' });
  } catch (e) { await D.log('MAIL J7', 'failed: ' + U.err(e), 0, 'failed'); }
}

/* ------------------------------------------------------------------------------------- contacts from the Export Delivery sheet (robot 50) */
async function syncContacts(c) {
  const id = U.sheetId(cfgv('Export Delivery sheet ID (robot 50)', '14SFz69uw3E800PNr1p0BRz1RMl-Ver8CGvbNkbgY6Vc')); if (!id) return;
  const last = Number(await D.kvGet('JP_CONTACT_SYNC', 0)); if (c.now - last < cfgn('JNPT contacts sync every (hours)', 12) * 3600) return;
  await D.kvSet('JP_CONTACT_SYNC', c.now);
  let v = []; try { v = await G.get(id, G.tab('Contacts') + '!A4:H'); } catch (e) { c.note.push('Contacts sync: ' + U.err(e)); return; }
  const head = (v[0] || []).map((x) => U.key(x)), ix = (rx) => head.findIndex((h) => rx.test(h));
  const iN = ix(/^PARTYNAME/), iA = ix(/ALSOKNOWN/), iE = ix(/^ERPNAMES/), iT = ix(/^TOMAIL/), iC = ix(/^CCMAIL/), iK = ix(/^TYPE$/);
  if (iN < 0 || iT < 0) { c.note.push('Contacts sync: columns not found'); return; }
  await require('./jnpt_mail').known([]);   // makes sure jnpt_contacts exists
  const have = {}; (await D.all('SELECT name_key FROM jnpt_contacts')).forEach((r) => { have[r.name_key] = 1; });
  let n = 0;
  for (const r of v.slice(1)) {
    const to = U.mailList(r[iT] || ''), cc = iC >= 0 ? U.mailList(r[iC] || '') : []; if (!to.length) continue;
    const names = [r[iN]].concat(String(iA >= 0 ? r[iA] || '' : '').split(/[;|\n]/), String(iE >= 0 ? r[iE] || '' : '').split(/[;|\n]/)).map((s) => String(s || '').trim()).filter((s) => s.length > 2);
    for (const nm of U.uniq(names)) {
      const k = nk(nm); if (!k || have[k]) continue; have[k] = 1;
      await D.q('INSERT IGNORE INTO jnpt_contacts (name_key, name, kind, mails, updated_at, updated_by) VALUES (?,?,?,?,NOW(),?)', [k, nm.slice(0, 200), String(iK >= 0 ? r[iK] || '' : '').slice(0, 20), U.uniq(to.concat(cc)).join(', ').slice(0, 600), 'Export Delivery Contacts']); n++;
    }
  }
  if (n) c.note.push('Contacts from Export Delivery sheet: ' + n + ' new party names');
}

/* ------------------------------------------------------------------------------------- r16 · daily godown reminders (email log study, 1–7 Nov 2026)
   The two biggest hand-typed customer mails after the arrival notice:
   · "Clearance of your goods still lying in our godown" — per SHIPPER (CN date · CN · pkgs · consignee · invoice · lying at · stock date):
     Priyanka ~90 a day, export@ / Nital / Rachita more. Sent even when the CHA had already asked for delivery → the shipper hears
     "not picked up" while the CHA hears "Best has not delivered" (Avani / Brightways, 25 Nov). Now the reminder goes only for LRs with
     NO carting instruction yet, and says what we are waiting for (the CHA's instruction), with the CHA's name and the planning link.
   · "EXPORT CARGO INFORMATION – <CHA> – <date>" — per CHA, all its LRs in our godown: Priyanka ~110 a day. Now one statement per CHA
     with each LR's status (waiting instruction / planned for X / vehicle allotted) and the planning link.
   Once a day at "JNPT godown reminders at (HH:mm)" (11:00), Mon–Sat; LRs in the godown longer than "… after (hours)" (20).
   Like every customer mail they wait on the Mails tab, where a manager can approve the whole batch in one tap (r16). */
async function godownTick(c) {
  if (/^n/i.test(cfgv('JNPT godown reminders (Y/N)', 'Y'))) return;
  const now = c.now, d = new Date(new Date(now * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })); if (d.getDay() === 0) return;
  const at = String(cfgv('JNPT godown reminders at (HH:mm)', '11:00')).padStart(5, '0'); if (U.hm(now) < at) return;
  const key = 'JP_GDN_' + U.ymd(now); if (await D.kvGet(key)) return; await D.kvSet(key, now);
  const minH = cfgn('JNPT godown reminders after (hours)', 20);
  const lots = await D.all("SELECT lr_no, cn_date, pkgs, pkgs_here, consignor, party, consignee, invoice_no, office, status, carting_point, cutoff_at, run_no, arrived_at, cha_status, cha_demand_on, intimated_at FROM jnpt_lots WHERE status IN ('Waiting for intimation','Intimated','Planned') AND arrived_at < FROM_UNIXTIME(?)", [now - minH * 3600]);
  const C0 = require('./wagroup_jnpt').CHA; for (let i = lots.length - 1; i >= 0; i--) if (lots[i].cha_status === C0.DELIVERED) lots.splice(i, 1);
  if (!lots.length) return;
  const C = require('./wagroup_jnpt').CHA, chaTxt = (x) => { const st = x.cha_status || '', on = x.cha_demand_on ? U.fmt(U.date(x.cha_demand_on), 'd/m') : '';
    return st === C.DEMAND ? 'CHA asked for delivery on ' + on : st === C.NODEM ? 'CHA informed — documents not ready yet' : st === C.NEEDCHA ? 'CHA contact awaited from booking branch' : st === C.WRONGLR ? 'LR no. being checked' : 'Waiting for CHA carting instruction'; };
  const JM = require('./jnpt_mail'), row = (x) => ({ lr: x.lr_no, d: x.cn_date ? U.date(x.cn_date) : '', pkgs: x.pkgs_here || x.pkgs, cnor: x.consignor || x.party, party: x.consignor || x.party, cons: x.consignee, inv: x.invoice_no, office: x.office,
    since: U.date(x.arrived_at), days: Math.max(0, Math.floor((now - U.date(x.arrived_at)) / 86400)),
    st: x.run_no ? 'Vehicle allotted (' + x.run_no + ')' : x.carting_point ? 'Planned for ' + x.carting_point + (x.cutoff_at ? ' · ' + U.fmt(U.date(x.cutoff_at), 'd/m') : '') : chaTxt(x) });
  // A · shipper reminder: only LRs nobody has planned
  const open = lots.filter((x) => x.status === 'Waiting for intimation' && !x.carting_point && x.cha_status !== C.DEMAND && x.cha_status !== C.WRONGLR), byShip = {};   // CHA already asked → no "lying" mail to the shipper (Avani / Brightways)
  open.forEach((x) => { const k = nk(x.consignor || x.party) || 'UNKNOWN'; (byShip[k] = byShip[k] || []).push(row(x)); });
  let a = 0, b = 0;
  // r16b: the booking branch is copied — Vibha / Suchita / Sarita typed ~2,000 "<BRANCH>-E<LR>" mails a month to branch + shipper + CHA for the same LRs
  const JB = require('./jnpt_branch'), brCc = (g) => U.uniq([].concat(...U.uniq(g.map((x) => x.office).filter(Boolean)).map((o) => { const m = JB.officeMail(o); return m ? U.mailList(m.to + ',' + (m.cc || '')) : []; }))).concat(U.mailList(cfgv('JNPT godown reminder CC', ''))).join(', ');
  for (const k of Object.keys(byShip)) { const g = byShip[k]; try { await JM.draftOne({ kind: 'LYING', ref: 'LY:' + U.ymd(now) + ':' + k.slice(0, 40), veh: '', at: now, who: 'robot', lrs: g, cc: /^n/i.test(cfgv('JNPT godown reminder: copy booking branch (Y/N)', 'Y')) ? '' : brCc(g) }); a++; } catch (e) { await D.log('MAIL JP', 'lying draft failed: ' + U.err(e), 0, 'failed'); } }
  // B · statement per CHA: every LR of that CHA in the godown, with its status and the planning link for the open ones
  const byCha = {}; lots.forEach((x) => { const k = nk(x.consignee) || ''; if (k) (byCha[k] = byCha[k] || []).push(x); });
  for (const k of Object.keys(byCha)) {
    const g = byCha[k], cha = g[0].consignee, openLrs = g.filter((x) => !x.carting_point && !x.run_no).map((x) => x.lr_no);
    const t = openLrs.length ? await token('PLAN', cha, openLrs, { lrs: Object.fromEntries(g.map((x) => [x.lr_no, { pkgs: x.pkgs_here || x.pkgs, cnor: x.consignor || x.party, inv: x.invoice_no }])) }, 'robot') : '';
    try { await JM.draftOne({ kind: 'STOCK', ref: 'SK:' + U.ymd(now) + ':' + k.slice(0, 40), veh: '', at: now, who: 'robot', cha, link: t ? link(t) : '', lrs: g.map(row) }); b++; } catch (e) { await D.log('MAIL JP', 'stock draft failed: ' + U.err(e), 0, 'failed'); }
  }
  c.note.push('Godown reminders drafted: ' + a + ' to shippers, ' + b + ' CHA statements (' + lots.length + ' LR) — waiting approval');
}

async function tick(c, JT) {
  try { await syncContacts(c); } catch (e) { c.note.push('Contacts sync FAILED: ' + U.err(e)); }
  try { await arrivalTick(c, JT); } catch (e) { c.note.push('Arrival notices FAILED: ' + U.err(e)); }
  try { await godownTick(c); } catch (e) { c.note.push('Godown reminders FAILED: ' + U.err(e)); }
}
module.exports = { tick, applyPreplans, ptyData, ptySubmit, statusDraft, chargeAsk, lrStatus, link, token, tables };
