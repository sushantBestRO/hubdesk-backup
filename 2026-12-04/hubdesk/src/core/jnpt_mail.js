'use strict';
/* BRL Hub Desk · JNPT hub · PARTY MAILS WITH A SEND WINDOW (release 6, 21 Nov 2026, Director)
   Mails to the shipper / CHA / booking branch are never automatic. At each event the robot writes a DRAFT (to, cc, subject, body)
   into jnpt_mails; the JNPT desk shows it on the "Mails" tab with To / CC editable and a preview; a person taps Send or Skip.
   Events that make a draft:  ARRIVED  — truck decision at the hub (Unloaded here / Direct delivery / Part unloaded)
                              OUT      — local vehicle out for carting (Papers given)
                              CARTED   — run carted at the CFS / yard
   Addresses: jnpt_contacts remembers the mails last used for each party name (shipper / CHA / branch office), so the second time the
   To field is pre-filled. Hub Setup "JNPT party mail CC" is always added. Mail Rules row JP decides the signer (VAISHALI).
   r14 (26 Nov 2026, Director): ONE-STEP APPROVAL. Anything that goes to a customer / shipper / CHA leaves only when a manager taps
   "Approve & send" (Hub Setup "JNPT party mail approvers (doer keys)" = VAISHALI, KULDEEP, ANIL). Anyone on the desk may fix the
   addresses and tap "Checked — to manager"; the managers get a WhatsApp + mail (J6) as soon as a draft is waiting (RJ: the doer
   prepares, the approver signs off once — no second loop). Internal mails / WhatsApp stay automatic. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail'), cfg = require('../config');
const { cfgv } = Mst;

const DDL = `CREATE TABLE IF NOT EXISTS jnpt_mails (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(20) NOT NULL,
  ref VARCHAR(80) DEFAULT '',
  vehicle_no VARCHAR(16) DEFAULT '',
  parties VARCHAR(400) DEFAULT '',
  lrs TEXT,
  to_list VARCHAR(600) DEFAULT '',
  cc_list VARCHAR(600) DEFAULT '',
  subject VARCHAR(300) DEFAULT '',
  body MEDIUMTEXT,
  summary VARCHAR(400) DEFAULT '',
  status VARCHAR(20) DEFAULT 'Pending',
  created_at DATETIME NULL,
  created_by VARCHAR(80) DEFAULT '',
  sent_at DATETIME NULL,
  sent_by VARCHAR(80) DEFAULT '',
  result VARCHAR(40) DEFAULT '',
  note VARCHAR(400) DEFAULT '',
  KEY k_status (status), KEY k_ref (ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
const DDL_C = `CREATE TABLE IF NOT EXISTS jnpt_contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name_key VARCHAR(120) NOT NULL UNIQUE,
  name VARCHAR(200) DEFAULT '',
  kind VARCHAR(20) DEFAULT '',
  mails VARCHAR(600) DEFAULT '',
  updated_at DATETIME NULL,
  updated_by VARCHAR(80) DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
let made = false;
async function table() { if (!made) { await D.q(DDL); await D.q(DDL_C); made = true; } }

const esc = Ml.esc, nk = (s) => U.key(s).slice(0, 120);
async function known(names) {
  await table(); const out = {}; const keys = U.uniq(names.map(nk).filter(Boolean)); if (!keys.length) return out;
  (await D.all('SELECT name_key, mails FROM jnpt_contacts WHERE name_key IN (' + keys.map(() => '?').join(',') + ')', keys)).forEach((r) => { out[r.name_key] = r.mails; });
  return out;
}
/** remember which mails were used for which party (learns from every Send) */
async function learn(names, kind, mails, who) {
  const list = U.mailList(mails); if (!list.length) return;
  for (const n of U.uniq(names.filter(Boolean))) await D.q('INSERT INTO jnpt_contacts (name_key, name, kind, mails, updated_at, updated_by) VALUES (?,?,?,?,NOW(),?) ON DUPLICATE KEY UPDATE mails=VALUES(mails), updated_at=NOW(), updated_by=VALUES(updated_by)', [nk(n), String(n).slice(0, 200), kind, list.join(', ').slice(0, 600), who]);
}
const lrTable = (lrs) => Ml.table(['LR', 'Shipper', 'CHA / consignee', 'Pkgs', 'Kg'], lrs.map((x) => [esc(x.lr), esc(x.cnor || x.party || ''), esc(x.cons || ''), esc(x.pkgs || x.here || '—'), esc(x.kg || '—')]));

/* r21 (29 Nov 2026) · HUB-HT-0009 (Vaishali): every customer mail is signed by the doer who owns that mail on the export desk (RJ: one named
   doer per step — the customer knows whom to call). Defaults below; change any of them in Hub Setup "JNPT mail signer · <SLOT>" (a Doers key).
   Slots: ARRIVAL (arrival notice to the CHA) · ARRIVED (truck reached, to the shipper) · DIRECT (line truck going for direct delivery) ·
   LYING (godown stock notice to the shipper) · STOCK (stock statement to the CHA) · LINE / LOCAL / OUTSIDE (out for carting + carted, by the
   lorry used: a line truck, our local fleet, an outside lorry). STATUS and CHARGE stay with the Mail Rules signer (JP row). */
const SIGN_DEF = { ARRIVAL: 'BHARATI', ARRIVED: 'RENUKA', DIRECT: 'SARITA', LYING: 'RACHITA', STOCK: 'MINAKSHI', LINE: 'SARITA', LOCAL: 'SUCHITA', OUTSIDE: 'PRIYANKA' };
function signSlot(r) {
  const M = Mst.get(), v = U.veh(String(r.vehicle_no || '').split(',')[0]);
  if (r.kind === 'OUT' || r.kind === 'CARTED') return (M.fleet || {})[v] ? 'LOCAL' : (M.veh || {})[v] ? 'LINE' : 'OUTSIDE';
  if (r.kind === 'ARRIVED' && /Direct delivery/i.test(String(r.summary || ''))) return 'DIRECT';
  return r.kind;
}
function signerFor(r) {
  try { const slot = signSlot(r), k = String(cfgv('JNPT mail signer · ' + slot, SIGN_DEF[slot] || '')).toUpperCase().trim(); return (Mst.get().doers || {})[k] ? k : ''; } catch (e) { return ''; }
}
/* r21 · HUB-HT-0008 (Vaishali): the export customer care numbers at the foot of every customer mail. Hub Setup "JNPT customer care numbers". */
const CARE_DEF = '9594963418, 9594963439, 9594963435, 9594963445, 9594963472, 9594963438, 9594963415, 9594963430, 9594963431, 9594963443, 9594963424, 9594963470';
function careLine() {
  try {
    const n = U.uniq(String(cfgv('JNPT customer care numbers', CARE_DEF)).split(/[^0-9]+/).map((x) => U.mob(x)).filter((x) => String(x).length === 10));
    return n.length ? Ml.small('<b>Customer care · Export Delivery, Dronagiri:</b> ' + n.map((m) => m.slice(0, 5) + ' ' + m.slice(5)).join(' · ')) : '';
  } catch (e) { return ''; }
}

/** write one draft. o = {kind, ref, veh, lrs:[{lr, cnor, party, cons, pkgs, kg}], who, ...kind-specific} */
/* HUB-HT-0001 (Vaishali, 24 Nov 2026): one truck carries LRs of several shippers. A single draft per truck went to every party with every
   party's LRs, and Send then saved that whole To list against each party. Now: ONE DRAFT PER SHIPPER — only that shipper's LRs, To = only the
   addresses known for that shipper (and its CHAs), and Send learns the addresses for that shipper alone. */
async function draft(o) {
  await table();
  const by = {}, order = [];
  o.lrs.forEach((x) => { const k = nk(x.cnor || x.party) || 'UNKNOWN'; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
  const ids = [];
  for (const k of order) { const id = await draftOne(Object.assign({}, o, { lrs: by[k] })); if (id) ids.push(id); }
  return ids;
}
async function draftOne(o) {
  await table();
  let parties = U.uniq(o.lrs.map((x) => x.cnor || x.party).filter(Boolean)), chas = U.uniq(o.lrs.map((x) => x.cons).filter(Boolean).filter((c) => !parties.includes(c)));
  if ((o.kind === 'ARRIVAL' || o.kind === 'STOCK') && o.cha) { chas = [o.cha]; }   // r15: the arrival notice goes to the CHA (consignee) the cargo is consigned to, like Bharati's mail
  const kn = await known(parties.concat(chas));
  let to = o.kind === 'ARRIVAL' || o.kind === 'STOCK' ? U.uniq([].concat(...chas.map((n) => U.mailList(kn[nk(n)] || '')))) : U.uniq([].concat(...parties.concat(chas).map((n) => U.mailList(kn[nk(n)] || ''))));
  if ((o.kind === 'ARRIVAL' || o.kind === 'STOCK') && !to.length) to = U.uniq([].concat(...parties.map((n) => U.mailList(kn[nk(n)] || ''))));   // no CHA address known yet → the shipper
  if (o.kind === 'LYING') { to = U.uniq([].concat(...parties.map((n) => U.mailList(kn[nk(n)] || '')))); chas = []; }   // r16: the shipper only
  if (o.kind === 'ARRIVAL' || o.kind === 'STOCK') { parties = U.uniq(chas.concat(parties)); chas = []; }
  const never = U.mailList(cfgv('JNPT never mail (bounced addresses)', '')).map((x) => x.toLowerCase());   // r16: addresses that bounce (email log study)
  to = to.filter((x) => !never.includes(String(x).toLowerCase()));   // learn() saves the addresses against the first name = the CHA
  let subject = '', body = '', summary = '';
  const when = U.f(o.at || U.now());
  if (o.kind === 'ARRIVAL') {   // r15: Bharati's "Arrival information regarding Export Cargo Consigned to DRONAGIRI for SHIPMENT <CHA>"
    subject = 'Arrival information regarding Export Cargo Consigned to DRONAGIRI for SHIPMENT ' + String(o.cha || '').toUpperCase() + ' – ' + o.lrs.map((x) => x.lr).join(', ').slice(0, 120);
    summary = 'Arrival notice · ' + o.cha + ' · ' + o.lrs.length + ' LR';
    body = Ml.p(esc(U.fmt(o.at || U.now(), 'd/m/Y'))) + Ml.p('Dear Sir / Madam,<br><b>M/s ' + esc(o.cha) + '</b>') +
      Ml.p('This is to inform you that the following export cargo dispatched by our ' + esc(U.uniq(o.lrs.map((x) => x.office).filter(Boolean)).join(' / ') || 'North') + ' office has <b>arrived on ' + esc(U.fmt(o.at || U.now(), 'd.m.Y')) + ' at our Dronagiri (JNPT) godown</b> and is waiting for unloading / delivery:') +
      Ml.table(['LR date', 'LR no.', 'Pkgs', 'Name of shipper', 'Invoice no.'], o.lrs.map((x) => [esc(x.d ? U.fmt(x.d, 'd.m.y') : ''), '<b>' + esc(x.lr) + '</b>', esc(x.pkgs || '—'), esc(x.cnor || x.party || ''), esc(x.inv || '—')])) +
      (o.link ? Ml.p('Kindly give the carting instruction — CFS / yard, date, contact person and mobile — in one minute here:') + Ml.button(o.link, 'Give carting instruction') + Ml.small('or reply to this mail. The vehicle number and driver mobile are mailed to you as soon as the cargo leaves our godown.') : '') +
      Ml.p('You are requested to kindly arrange the unloading / carting immediately, failing which the cargo will be unloaded at our Dronagiri godown.');
  } else if (o.kind === 'LYING') {   // r16: "Clearance of your goods still lying in our godown" (per shipper)
    const cha = U.uniq(o.lrs.map((x) => x.cons).filter(Boolean));
    subject = 'Clearance of your goods still lying in our godown – ' + String(o.lrs[0].cnor || '').toUpperCase() + ' – ' + U.fmt(o.at || U.now(), 'd.m.Y');
    summary = 'Godown reminder · ' + o.lrs[0].cnor + ' · ' + o.lrs.length + ' LR';
    body = Ml.p(esc(U.fmt(o.at || U.now(), 'd.m.y'))) + Ml.p('To,<br><b>M/s ' + esc(o.lrs[0].cnor || '') + '</b>') + Ml.p('Your attention is invited to the following consignments lying in our Dronagiri godown:') +
      Ml.table(['CN date', 'CN no.', 'Pkgs', 'Consignee / CHA', 'Invoice no.', 'Stock date', 'Days', 'Waiting for'], o.lrs.map((x) => [esc(x.d ? U.fmt(x.d, 'd.m.y') : ''), '<b>' + esc(x.lr) + '</b>', esc(x.pkgs || '—'), esc(x.cons || ''), esc(x.inv || '—'), esc(x.since ? U.fmt(x.since, 'd.m.y') : ''), esc(x.days), esc(x.st)])) +
      Ml.p('We have informed your CHA' + (cha.length ? ' (<b>' + esc(cha.join(', ')) + '</b>)' : '') + ' and are waiting for the carting instruction (CFS / yard, date, contact). Kindly ask your CHA to give it — the vehicle leaves the same day.') +
      Ml.small('In case the documents for the cargo are ready, kindly intimate us the previous day, preferably by email, so that we deliver in time at the nominated place.');
  } else if (o.kind === 'STOCK') {   // r16: "EXPORT CARGO INFORMATION – <CHA> – <date>" (per CHA)
    subject = 'EXPORT CARGO INFORMATION – ' + String(o.cha || '').toUpperCase() + ' – ' + U.fmt(o.at || U.now(), 'd.m.Y');
    summary = 'CHA statement · ' + o.cha + ' · ' + o.lrs.length + ' LR';
    body = Ml.p('Dear Sir / Madam,<br><b>M/s ' + esc(o.cha) + '</b>') + Ml.p('Export cargo consigned to you, in our Dronagiri godown as on ' + esc(U.f(o.at || U.now())) + ':') +
      Ml.table(['CN date', 'CN no.', 'Pkgs', 'Shipper', 'Invoice no.', 'Stock date', 'Days', 'Status'], o.lrs.map((x) => [esc(x.d ? U.fmt(x.d, 'd.m.y') : ''), '<b>' + esc(x.lr) + '</b>', esc(x.pkgs || '—'), esc(x.cnor || ''), esc(x.inv || '—'), esc(x.since ? U.fmt(x.since, 'd.m.y') : ''), esc(x.days), esc(x.st)])) +
      (o.link ? Ml.p('For the LRs waiting for your instruction, give the CFS / yard, date and contact in one minute:') + Ml.button(o.link, 'Give carting instruction') : '');
  } else if (o.kind === 'STATUS') {   // r15: answer to "URGENT – STATUS OF LR …"
    const r = o.row || {};
    subject = 'Status of LR ' + r.lr + ' – Best Roadways JNPT hub';
    summary = 'Status reply · ' + r.lr + ' · ' + String(r.status || '').slice(0, 60);
    body = Ml.p('Dear Sir / Madam,') + Ml.p('Current status of your consignment as on ' + esc(U.f(U.now())) + ':') +
      Ml.kv([['LR', '<b>' + esc(r.lr) + '</b>' + (r.d ? ' · ' + esc(U.fmt(r.d, 'd.m.Y')) : '')], ['Shipper', esc(r.cnor || '')], ['Consignee / CHA', esc(r.cons || '')], ['Pkgs', esc(r.pkgs || '—')], ['Status', '<b>' + esc(r.status) + '</b>']]) +
      (o.link ? Ml.p('To give the carting instruction (CFS / yard, date, contact):') + Ml.button(o.link, 'Give carting instruction') : '');
  } else if (o.kind === 'CHARGE') {   // r15: "Kindly approve door delivery charges Rs 5000/-"
    const ch = o.charge || {};
    subject = 'Approval required – ' + ch.kind + ' ₹' + U.inr(ch.amount) + ' – LR ' + o.lrs.map((x) => x.lr).join(', ');
    summary = 'Charge approval · ' + ch.kind + ' ₹' + ch.amount + ' · ' + o.lrs.map((x) => x.lr).join(', ');
    body = Ml.p('Dear Sir / Madam,') + Ml.p('Kindly approve the following charge for your consignment:') +
      Ml.kv([['LR', '<b>' + esc(o.lrs.map((x) => x.lr).join(', ')) + '</b>'], ['Charge', esc(ch.kind)], ['Amount', '<b>₹' + esc(U.inr(ch.amount)) + '</b>'], ['Remark', esc(ch.note || '—')]]) +
      (o.link ? Ml.button(o.link, 'Approve / decline') + Ml.small('One tap — your answer reaches our billing team directly. You may also reply to this mail.') : '');
  } else if (o.kind === 'ARRIVED') {
    const d = o.decision, stay = o.lrs.filter((x) => x.keep === 'stay' || x.keep === 'local'), go = o.lrs.filter((x) => x.keep !== 'stay' && x.keep !== 'local');
    subject = 'Best Roadways · ' + o.veh + ' reached our JNPT hub · ' + o.lrs.map((x) => x.lr).join(', ').slice(0, 120);
    summary = o.veh + ' · ' + d + ' · ' + o.lrs.length + ' LR';
    body = Ml.p('Dear Sir / Madam,') + Ml.p('Vehicle <b>' + esc(o.veh) + '</b> with your consignment(s) reached our Dronagiri (JNPT) hub on ' + esc(when) + '.') +
      (d === 'Unloaded here' ? Ml.p('The cargo is unloaded in our warehouse and is held for carting. Kindly share the CFS / yard, the CHA contact and the cut-off so that we can plan the local vehicle.') + lrTable(o.lrs)
        : d === 'Direct delivery' ? Ml.p('The vehicle is proceeding directly for delivery as booked.') + lrTable(o.lrs)
          : Ml.p('The consignments below are unloaded in our warehouse and held for carting — kindly share the CFS / yard, CHA contact and cut-off.') + lrTable(stay) + (go.length ? Ml.h('Proceeding on the same vehicle') + lrTable(go) : ''));
  } else if (o.kind === 'OUT') {
    subject = 'Best Roadways · ' + o.veh + ' out for ' + o.cp + ' · ' + o.lrs.map((x) => x.lr).join(', ').slice(0, 100);
    summary = o.veh + ' → ' + o.cp + ' · ' + o.lrs.length + ' LR · seal ' + (o.seal || '—');
    body = Ml.p('Dear Sir / Madam,') + Ml.p('Your consignment(s) left our Dronagiri (JNPT) hub for <b>' + esc(o.cp) + '</b> on ' + esc(when) + '.') +
      Ml.kv([['Vehicle', '<b>' + esc(o.veh) + '</b>' + (o.driver ? ' · ' + esc(o.driver) : '') + (o.mobile ? ' · ' + esc(o.mobile) : '')], ['Carting point', '<b>' + esc(o.cp) + '</b>' + (o.cha ? ' · ' + esc(o.cha) + (o.chaMob ? ' ' + esc(o.chaMob) : '') : '')], ['Seal no.', esc(o.seal || '—')], ['Load', o.lrs.length + ' LR · ' + esc(o.pkgs) + ' pkgs · ' + U.inr(o.kg) + ' kg']]) + lrTable(o.lrs);
  } else if (o.kind === 'CARTED') {
    subject = 'Best Roadways · carted at ' + o.cp + ' · ' + o.veh + ' · ' + o.lrs.map((x) => x.lr).join(', ').slice(0, 100);
    summary = o.veh + ' carted at ' + o.cp + ' · ' + o.lrs.length + ' LR';
    body = Ml.p('Dear Sir / Madam,') + Ml.p('Your consignment(s) were handed over at <b>' + esc(o.cp) + '</b> on ' + esc(when) + ' from vehicle <b>' + esc(o.veh) + '</b>' + (o.seal ? ' (seal ' + esc(o.seal) + ')' : '') + '.') + lrTable(o.lrs) + (o.pod ? Ml.p('POD photo: <a href="' + esc(o.pod) + '">' + esc(o.pod) + '</a>') : '');
  } else return null;
  const r = await D.q('INSERT INTO jnpt_mails (kind, ref, vehicle_no, parties, lrs, to_list, cc_list, subject, body, summary, status, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW(),?)',
    [o.kind, String(o.ref || '').slice(0, 80), o.veh, parties.concat(chas).join(' / ').slice(0, 400), o.lrs.map((x) => x.lr).join(', '), to.join(', ').slice(0, 600), U.uniq(U.mailList(cfgv('JNPT party mail CC', '')).concat(U.mailList(o.cc || ''))).join(', ').slice(0, 600), subject.slice(0, 300), body, summary.slice(0, 400), 'Pending', o.who || 'robot']);
  await D.log('MAIL JP', 'draft #' + r.insertId + ' ' + o.kind + ' · ' + summary + (to.length ? ' → ' + to.join(', ') : ' (no address known yet)'), 0, 'draft');
  return r.insertId;
}

/* ---------------------------------------------------------------------------------------------- desk */
async function data(R, A) {
  const u0 = A.user(R); if (!u0.doers.length) U.fail('Not allowed'); await table();
  const rows = await D.all("SELECT id, kind, ref, vehicle_no, parties, lrs, to_list, cc_list, subject, summary, status, created_at, sent_at, sent_by, result, note FROM jnpt_mails WHERE status='Pending' OR sent_at > NOW() - INTERVAL 1 DAY OR created_at > NOW() - INTERVAL 1 DAY ORDER BY id DESC LIMIT 100");
  const contacts = await D.all('SELECT name, kind, mails FROM jnpt_contacts ORDER BY updated_at DESC LIMIT 300');
  return { at: U.f(U.now()), mails: rows.map((r) => ({ id: r.id, kind: r.kind, ref: r.ref, veh: r.vehicle_no, parties: r.parties, lrs: r.lrs, to: r.to_list, cc: r.cc_list, subject: r.subject, summary: r.summary, status: r.status, at: U.f(U.date(r.created_at)), sentAt: r.sent_at ? U.f(U.date(r.sent_at)) : '', sentBy: r.sent_by, result: r.result, note: r.note })),
    contacts, mode: String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase(), canApprove: u0.doers.some(canApprove), batchOn: batchOn(), approvers: approvers().map((a) => a.name) };
}
async function preview(R, A, p) { if (!A.user(R).doers.length) U.fail('Not allowed'); const r = await D.one('SELECT subject, body, kind, vehicle_no, summary FROM jnpt_mails WHERE id=?', [Number(p && p.id)]); if (!r) U.fail('Draft not found'); const sk = signerFor(r) || ((Mst.get().rules.JP || {}).signer) || '', sd = (Mst.get().doers || {})[sk]; return { subject: r.subject, html: Ml.page({ kicker: 'JNPT HUB', title: '', body: r.body + careLine(), signature: sd ? Ml.sig(sd) : '' }) }; }
/** p = {who, act: send | skip | save, id, to, cc, note} */
/* r16: first days live = each customer mail opened and approved one by one; the batch button opens on this date (RJ: check before you trust) */
function batchOn() { const m = String(cfgv('JNPT approve-all button from (dd/mm/yyyy)', '03/12/2026')).match(/(\d{1,2})\D(\d{1,2})\D(\d{4})/); if (!m) return false; return U.now() >= Math.floor(Date.UTC(+m[3], +m[2] - 1, +m[1]) / 1000) - 19800; }
async function act(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), name = a.doer.name; await table();
  const r = await D.one('SELECT * FROM jnpt_mails WHERE id=?', [Number(p.id)]); if (!r) U.fail('Draft not found — refresh');
  const to = U.uniq(U.mailList(p.to === undefined ? r.to_list : p.to)), cc = U.uniq(U.mailList(p.cc === undefined ? r.cc_list : p.cc)), ac = String(p.act || '');
  if (ac === 'save') { await D.q('UPDATE jnpt_mails SET to_list=?, cc_list=?, note=? WHERE id=?', [to.join(', '), cc.join(', '), /^MIXED/.test(r.note || '') ? r.note : String(p.note || '').slice(0, 400), r.id]); return 'Saved.'; }
  if (r.status !== 'Pending') U.fail('This draft is already ' + r.status);
  if (ac === 'skip') { await D.q("UPDATE jnpt_mails SET status='Skipped', sent_at=NOW(), sent_by=?, note=? WHERE id=?", [name, String(p.note || '').slice(0, 400), r.id]); await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · skipped · ' + r.kind, note: String(p.note || '') }); return 'Skipped — nothing sent.'; }
  if (ac === 'check') {   // r14: a desk doer checked the addresses and the text — the managers are told at once
    if (!to.length) U.fail('Type at least one To address first');
    await D.q('UPDATE jnpt_mails SET to_list=?, cc_list=?, note=? WHERE id=?', [to.join(', '), cc.join(', '), ('Checked by ' + name + ' ' + U.fmt(U.now(), 'g:i A') + (p.note ? ' — ' + String(p.note) : '')).slice(0, 400), r.id]);
    await D.kvSet('JP_NUDGE_AT', 0); await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · checked, to manager · ' + r.kind, note: 'To ' + to.join(', ') });
    return 'Checked. ' + approvers().map((x) => x.name).join(' / ') + ' will approve and send it.';
  }
  if (ac === 'wrong') {   // r16: negative MIS — a wrong party / address is recorded, the mail is not sent, the P.C fixes the Contacts tab
    const n = String(p.note || '').slice(0, 400); if (!n) U.fail('Write what is wrong');
    await D.q("UPDATE jnpt_mails SET status='Skipped', sent_at=NOW(), sent_by=?, note=? WHERE id=?", [name, 'WRONG: ' + n, r.id]);
    await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · WRONG party/address · ' + r.kind, note: n + ' · To was ' + r.to_list + ' · parties ' + r.parties });
    await D.log('MAIL JP', 'WRONG party/address (' + name + '): ' + n + ' · To ' + r.to_list + ' · ' + r.parties, 0, 'failed');
    return 'Recorded — not sent. Fix the address in the Export Delivery Contacts tab (party → TO mail IDs).';
  }
  if (ac === 'sendall') {
    if (!batchOn()) U.fail('"Approve all" opens on ' + cfgv('JNPT approve-all button from (dd/mm/yyyy)', '03/12/2026') + '. Till then open and approve each mail.');   // r16: a manager approves a whole batch of one kind (≈ 300 routine customer mails a day)
    if (!canApprove(a.doer)) U.fail('Only ' + approvers().map((x) => x.name).join(' / ') + ' can approve mails to customers.');
    const ids = (await D.all("SELECT id FROM jnpt_mails WHERE status='Pending' AND kind=? AND to_list<>'' AND (note IS NULL OR note NOT LIKE 'MIXED%') ORDER BY id LIMIT 300", [String(p.kind || '')])).map((x) => x.id);
    let ok = 0, bad = 0; for (const id of ids) { try { await act(R, A, { who: p.who, act: 'send', id }); ok++; } catch (e) { bad++; } }
    return 'Approved and sent ' + ok + (bad ? ' · ' + bad + ' failed (still in the list)' : '') + '. Drafts without an address stay for the desk.';
  }
  if (ac !== 'send') U.fail('Unknown action');
  if (!canApprove(a.doer)) U.fail('Only ' + approvers().map((x) => x.name).join(' / ') + ' can approve mails to customers. Tap "Checked — to manager".');
  if (/^MIXED/.test(r.note || '')) U.fail('This old draft has LRs of more than one shipper — Skip it. New drafts now come one per shipper.');
  if (!to.length) U.fail('Type at least one To address (shipper / CHA / branch)');
  const bad = to.concat(cc).filter((x) => !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(x)); if (bad.length) U.fail('Check the address: ' + bad.join(', '));
  const top = p.note !== undefined && p.note !== '' ? p.note : String(r.note || '').replace(/^Checked by [^—]*(— )?/, '');
  const body = (top ? Ml.p('<i>' + esc(top) + '</i>') : '') + r.body + careLine();   // r21: customer care numbers (HUB-HT-0008)
  const res = await Ml.send('JP', { to: to.join(', '), cc: cc.join(', '), subject: r.subject, kicker: 'JNPT HUB · ' + U.day(), title: ({ ARRIVED: 'REACHED OUR JNPT HUB', ARRIVAL: 'ARRIVED AT DRONAGIRI', LYING: 'CARGO LYING IN OUR GODOWN', STOCK: 'EXPORT CARGO INFORMATION', OUT: 'OUT FOR CARTING', CARTED: 'CARTED', STATUS: 'SHIPMENT STATUS', CHARGE: 'APPROVAL REQUIRED' })[r.kind] || r.kind, titleRed: r.vehicle_no, body, suffix: 'BRL JNPT Hub', signer: signerFor(r), glossary: 'Sent from the Best Roadways JNPT hub desk. Reply to this mail for any change in CFS, CHA or cut-off.', approvedExternal: true, approvedBy: name });
  await D.q('UPDATE jnpt_mails SET status=?, to_list=?, cc_list=?, sent_at=NOW(), sent_by=?, result=?, note=? WHERE id=?', [res === 'FAILED' ? 'Pending' : 'Sent', to.join(', '), cc.join(', '), name, res, ('Approved by ' + name + (r.note ? ' · ' + r.note : '')).slice(0, 400), r.id]);
  if (res !== 'FAILED') await learn(String(r.parties).split(' / ').slice(0, 1), r.kind, to.join(', '), name);   // the shipper of this draft only (HUB-HT-0001)
  await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · approved by ' + name + ' · ' + (res === 'DRAFT' ? 'MODE DRAFT — in outbox' : res.toLowerCase()) + ' · ' + r.kind, note: 'To ' + to.join(', ') });
  if (res === 'FAILED') U.fail('Mail failed — see Robot log; the draft stays here');
  if (res === 'SKIPPED') U.fail('Not sent: the address was blocked or Mail Rules row JP is N — see Robot log');
  return res === 'DRAFT' ? 'Approved. MODE is DRAFT, so it waits in the outbox (admin page) — nothing left the server.' : 'Approved and sent to ' + to.join(', ') + '.';
}
/* once (release 9): addresses saved against the wrong shipper, and old Pending drafts that mix shippers */
async function fixMixed() {
  await table(); if (await D.kvGet('RH_JP_FIX_R9')) return '';
  const rows = await D.all('SELECT id, name_key, mails FROM jnpt_contacts'), seen = {};
  rows.forEach((r) => { const m = U.mailList(r.mails).sort().join(','); if (m) (seen[m] = seen[m] || []).push(r.id); });
  const bad = [].concat(...Object.values(seen).filter((ids) => ids.length > 1));   // the same To list saved under 2+ party names = copied across parties
  if (bad.length) await D.q('DELETE FROM jnpt_contacts WHERE id IN (' + bad.map(() => '?').join(',') + ')', bad);
  const pend = await D.all("SELECT id, lrs, parties FROM jnpt_mails WHERE status='Pending'"); let held = 0;
  for (const r of pend) { const n = String(r.lrs || '').split(',').filter((x) => x.trim()).length; if (n > 1 && String(r.parties || '').split(' / ').length > 2) { await D.q("UPDATE jnpt_mails SET note='MIXED shippers — skip; new drafts are per shipper' WHERE id=?", [r.id]); held++; } }
  await D.kvSet('RH_JP_FIX_R9', U.now());
  const msg = 'release 9 clean-up: ' + bad.length + ' wrongly-shared address rows removed · ' + held + ' old mixed drafts marked';
  await D.log('MAIL JP', msg, 0, 'ok'); return msg;
}
/* ---------------------------------------------------------------------------------------------- r14 · approval */
const approverKeys = () => U.words(cfgv('JNPT party mail approvers (doer keys)', 'VAISHALI, KULDEEP, ANIL')).map((x) => String(x).toUpperCase());
function canApprove(doer) { const k = approverKeys(); return k.includes(String(doer.key || '').toUpperCase()) || /director/i.test(String(doer.desig || '') + ' ' + String(doer.key || '')); }
function approvers() { const D0 = Mst.get().doers || {}; return approverKeys().map((k) => D0[k]).filter(Boolean); }
/** every robot tick: a manager is told (WhatsApp + J6 mail) once per new draft waiting, and reminded every "JNPT approval reminder (hours)" while any waits */
async function approvalNudge(c) {
  await table(); const now = c.now, d = new Date(new Date(now * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  if (d.getDay() === 0 || d.getHours() < 8 || d.getHours() >= 20) return;
  const pend = await D.all("SELECT id, kind, vehicle_no, parties, summary, to_list, note, created_at FROM jnpt_mails WHERE status='Pending' AND (note IS NULL OR note NOT LIKE 'MIXED%') ORDER BY id");
  if (!pend.length) return;
  const last = Number(await D.kvGet('JP_NUDGE_ID', 0)), lastAt = Number(await D.kvGet('JP_NUDGE_AT', 0)), fresh = pend.filter((r) => r.id > last), remH = Number(cfgv('JNPT approval reminder (hours)', 2)) || 2;
  if (now - lastAt < (fresh.length ? (Number(cfgv('JNPT approval nudge gap (minutes)', 20)) || 20) * 60 : remH * 3600)) return;   // new drafts: at most one nudge per gap; else a reminder
  const A = approvers(); if (!A.length) return;
  const line = (r) => '• ' + r.vehicle_no + ' · ' + String(r.parties || '').split(' / ')[0].slice(0, 30) + ' · ' + ({ ARRIVED: 'reached hub', OUT: 'out for carting', CARTED: 'carted' }[r.kind] || r.kind) + (r.to_list ? '' : ' · *no address*') + (/^Checked/.test(r.note || '') ? ' · ✔ ' + String(r.note).replace(/^Checked by /, '').replace(/ —.*$/, '') : '');
  const head = (fresh.length ? fresh.length + ' new' : 'Reminder:') + ' party mail' + (pend.length > 1 ? 's' : '') + ' waiting for your approval (' + pend.length + ' in all)';
  const txt = '*BRL JNPT hub · approve & send*\n' + head + '\n' + pend.slice(0, 12).map(line).join('\n') + (pend.length > 12 ? '\n… +' + (pend.length - 12) + ' more' : '') + '\nHub desk → Mails tab → check → *Approve & send*\n' + String(cfg.public_url || 'https://bestroadways.com/hub').replace(/\/+$/, '') + '/';
  const W = require('./whatsapp'); for (const a of A) { if (U.mob(a.mobile).length === 10) { try { await W.waSendText(a.mobile, txt, 'JP approval'); } catch (e) { await D.log('WA JP', 'approval nudge failed: ' + U.err(e), 0, 'failed'); } } }
  try {
    await Ml.send('J6', { to: U.uniq(A.map((a) => a.mail).filter(Boolean)).join(', '), subject: 'JNPT hub – ' + head, kicker: 'JNPT HUB · ' + U.day(now), title: 'APPROVE & SEND', titleRed: pend.length + ' waiting', signer: 'VAISHALI', suffix: 'BRL JNPT Hub',
      body: Ml.p('Dear team,') + Ml.p('These mails to shippers / CHAs are drafted and wait for a manager\'s approval. Open the hub desk → <b>Mails</b>, check the To address and the text, and tap <b>Approve &amp; send</b>.') +
        Ml.table(['Vehicle', 'Party', 'Mail', 'To', 'Drafted'], pend.slice(0, 30).map((r) => [esc(r.vehicle_no), esc(String(r.parties || '').slice(0, 60)), esc(r.summary), r.to_list ? esc(r.to_list) : '<b>no address yet</b>', esc(U.f(U.date(r.created_at)))])) + Ml.pageLink(),
      glossary: 'Approvers: Hub Setup "JNPT party mail approvers (doer keys)". Internal mails and WhatsApp from the hub desk go automatically; only mails to customers / shippers / CHAs wait for this approval.' });
  } catch (e) { await D.log('MAIL J6', 'failed: ' + U.err(e), 0, 'failed'); }
  await D.kvSet('JP_NUDGE_ID', pend[pend.length - 1].id); await D.kvSet('JP_NUDGE_AT', now);
}
module.exports = { draft, draftOne, data, act, preview, known, fixMixed, approvalNudge, canApprove, signerFor, signSlot, careLine };
