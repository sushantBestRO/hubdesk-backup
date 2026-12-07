'use strict';
/* BRL Hub Desk · JNPT hub · PARTY MAILS WITH A SEND WINDOW (release 6, 21 Nov 2026, Director)
   Mails to the shipper / CHA / booking branch are never automatic. At each event the robot writes a DRAFT (to, cc, subject, body)
   into jnpt_mails; the JNPT desk shows it on the "Mails" tab with To / CC editable and a preview; a person taps Send or Skip.
   Events that make a draft:  ARRIVED  — truck decision at the hub (Unloaded here / Direct delivery / Part unloaded)
                              OUT      — local vehicle out for carting (Papers given)
                              CARTED   — run carted at the CFS / yard
   Addresses: jnpt_contacts remembers the mails last used for each party name (shipper / CHA / branch office), so the second time the
   To field is pre-filled. Hub Setup "JNPT party mail CC" is always added. Mail Rules row JP decides the signer (VAISHALI). */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail');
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
  const parties = U.uniq(o.lrs.map((x) => x.cnor || x.party).filter(Boolean)), chas = U.uniq(o.lrs.map((x) => x.cons).filter(Boolean).filter((c) => !parties.includes(c)));
  const kn = await known(parties.concat(chas)), to = U.uniq([].concat(...parties.concat(chas).map((n) => U.mailList(kn[nk(n)] || ''))));
  let subject = '', body = '', summary = '';
  const when = U.f(o.at || U.now());
  if (o.kind === 'ARRIVED') {
    const d = o.decision, stay = o.lrs.filter((x) => x.keep === 'stay'), go = o.lrs.filter((x) => x.keep !== 'stay');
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
    [o.kind, String(o.ref || '').slice(0, 80), o.veh, parties.concat(chas).join(' / ').slice(0, 400), o.lrs.map((x) => x.lr).join(', '), to.join(', ').slice(0, 600), String(cfgv('JNPT party mail CC', '')).slice(0, 600), subject.slice(0, 300), body, summary.slice(0, 400), 'Pending', o.who || 'robot']);
  await D.log('MAIL JP', 'draft #' + r.insertId + ' ' + o.kind + ' · ' + summary + (to.length ? ' → ' + to.join(', ') : ' (no address known yet)'), 0, 'draft');
  return r.insertId;
}

/* ---------------------------------------------------------------------------------------------- desk */
async function data(R, A) {
  if (!A.user(R).doers.length) U.fail('Not allowed'); await table();
  const rows = await D.all("SELECT id, kind, ref, vehicle_no, parties, lrs, to_list, cc_list, subject, summary, status, created_at, sent_at, sent_by, result, note FROM jnpt_mails WHERE status='Pending' OR sent_at > NOW() - INTERVAL 1 DAY OR created_at > NOW() - INTERVAL 1 DAY ORDER BY id DESC LIMIT 100");
  const contacts = await D.all('SELECT name, kind, mails FROM jnpt_contacts ORDER BY updated_at DESC LIMIT 300');
  return { at: U.f(U.now()), mails: rows.map((r) => ({ id: r.id, kind: r.kind, ref: r.ref, veh: r.vehicle_no, parties: r.parties, lrs: r.lrs, to: r.to_list, cc: r.cc_list, subject: r.subject, summary: r.summary, status: r.status, at: U.f(U.date(r.created_at)), sentAt: r.sent_at ? U.f(U.date(r.sent_at)) : '', sentBy: r.sent_by, result: r.result, note: r.note })),
    contacts, mode: String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase() };
}
async function preview(R, A, p) { if (!A.user(R).doers.length) U.fail('Not allowed'); const r = await D.one('SELECT subject, body FROM jnpt_mails WHERE id=?', [Number(p && p.id)]); if (!r) U.fail('Draft not found'); return { subject: r.subject, html: Ml.page({ kicker: 'JNPT HUB', title: '', body: r.body, signature: '' }) }; }
/** p = {who, act: send | skip | save, id, to, cc, note} */
async function act(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), name = a.doer.name; A.jcan(a.doer, 'MAIL'); await table();
  const r = await D.one('SELECT * FROM jnpt_mails WHERE id=?', [Number(p.id)]); if (!r) U.fail('Draft not found — refresh');
  const to = U.uniq(U.mailList(p.to === undefined ? r.to_list : p.to)), cc = U.uniq(U.mailList(p.cc === undefined ? r.cc_list : p.cc)), ac = String(p.act || '');
  if (ac === 'save') { await D.q('UPDATE jnpt_mails SET to_list=?, cc_list=?, note=? WHERE id=?', [to.join(', '), cc.join(', '), /^MIXED/.test(r.note || '') ? r.note : String(p.note || '').slice(0, 400), r.id]); return 'Saved.'; }
  if (r.status !== 'Pending') U.fail('This draft is already ' + r.status);
  if (ac === 'skip') { await D.q("UPDATE jnpt_mails SET status='Skipped', sent_at=NOW(), sent_by=?, note=? WHERE id=?", [name, String(p.note || '').slice(0, 400), r.id]); await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · skipped · ' + r.kind, note: String(p.note || '') }); return 'Skipped — nothing sent.'; }
  if (ac !== 'send') U.fail('Unknown action');
  if (/^MIXED/.test(r.note || '')) U.fail('This old draft has LRs of more than one shipper — Skip it. New drafts now come one per shipper.');
  if (!to.length) U.fail('Type at least one To address (shipper / CHA / branch)');
  const bad = to.concat(cc).filter((x) => !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(x)); if (bad.length) U.fail('Check the address: ' + bad.join(', '));
  const body = (p.note ? Ml.p('<i>' + esc(p.note) + '</i>') : '') + r.body;
  const res = await Ml.send('JP', { to: to.join(', '), cc: cc.join(', '), subject: r.subject, kicker: 'JNPT HUB · ' + U.day(), title: r.kind === 'ARRIVED' ? 'REACHED OUR JNPT HUB' : r.kind === 'OUT' ? 'OUT FOR CARTING' : 'CARTED', titleRed: r.vehicle_no, body, suffix: 'BRL JNPT Hub', signer: '', glossary: 'Sent from the Best Roadways JNPT hub desk. Reply to this mail for any change in CFS, CHA or cut-off.' });
  await D.q('UPDATE jnpt_mails SET status=?, to_list=?, cc_list=?, sent_at=NOW(), sent_by=?, result=?, note=? WHERE id=?', [res === 'FAILED' ? 'Pending' : 'Sent', to.join(', '), cc.join(', '), name, res, String(p.note || '').slice(0, 400), r.id]);
  if (res !== 'FAILED') await learn(String(r.parties).split(' / ').slice(0, 1), r.kind, to.join(', '), name);   // the shipper of this draft only (HUB-HT-0001)
  await D.event({ at: U.now(), hub: 'JNPT', who: name, login: a.user.email, trip_id: r.ref, vehicle: r.vehicle_no, lr_no: r.lrs, action: 'JNPT mail · ' + (res === 'DRAFT' ? 'approved (MODE DRAFT — in outbox)' : res.toLowerCase()) + ' · ' + r.kind, note: 'To ' + to.join(', ') });
  if (res === 'FAILED') U.fail('Mail failed — see Robot log; the draft stays here');
  return res === 'DRAFT' ? 'Approved. MODE is DRAFT, so it waits in the outbox (admin page) — nothing left the server.' : 'Sent to ' + to.join(', ') + '.';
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
module.exports = { draft, data, act, preview, known, fixMixed };
