'use strict';
/* BRL Hub Desk · GROUP POST + OWNER ROUTING (25-Nov-2026).
   What Suresh / Ajay post by hand in the "BEST North delivery group" now also comes from the app, built from the Delivery Board
   (the one F.M.S) — and each line also goes straight to the people who own it:
     · booking-branch manager  → Booking Contacts tab (office → name, mail, mobile, cc)
     · customer RM / KAM        → Client Owners tab (party words → name, mail, mobile, branch)
   Posts: 10 AM pending-unloading list · "खाली" line on every Unloaded tap · "खाली नहीं" line on Not-unloading / 24 h escalation ·
   damage / shortage with photo (+ Report) · breakdown · 6 PM status with "not updated on the app today" (negative MIS).

   PARALLEL RUN: Suresh keeps posting the register photo. Hub Setup "Group post (Y/N)" = Y switches the app's posts on; every post
   carries the "Group post tag" line so the group can tell app from hand and compare. When the app list matches the register
   for a week, the P.C changes the tag to blank and Suresh stops the photo.
   Nothing here can stop a tap: every send is wrapped, every try lands in the Robot log ("GRP …" / "WA post"). */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), G = require('../google'), cfg = require('../config');
const { cfgv } = Mst;
const N = () => require('./north');               // late: north.js ↔ group.js

/* ---- self-contained (does not change whatsapp.js / masters.js, which differ on the server) ---- */
const MT = () => ({ product: String(cfg.mt_product_id || '').trim(), key: String(cfg.mt_api_key || '').trim(), phone: String(cfg.mt_phone_id || '').trim() });
const mtOn = () => { const m = MT(); return !!(m.product && m.key && m.phone); };
function waWindow() { const d = Number(U.fmt(U.now(), 'N')), h = Number(U.fmt(U.now(), 'G')); return d !== 7 && h >= 8 && h < 20; }   // Mon–Sat 8 AM – 8 PM
/** one Maytapi message to a mobile (10 digits) or a group ID (…@g.us); media = public photo URL, text = caption */
async function mtPost(to, text, media = '', phoneId = '', mentions = null) {   // r22: mentions = real WhatsApp tags (watag.js)
  const m = MT(); if (!mtOn()) return false;
  to = String(to || '').trim();
  const d10 = to.replace(/\D/g, '').slice(-10), dest = /@/.test(to) ? to : d10.length === 10 ? '91' + d10 : '';
  if (!dest) return false;
  const base = media ? { to_number: dest, type: 'media', message: media, text } : { to_number: dest, type: 'text', message: text };
  let code = 0, out = '', ok = false;
  const send = async (men) => {
    code = 0; out = '';
    try {
      const r = await fetch('https://api.maytapi.com/api/' + m.product + '/' + (phoneId || m.phone) + '/sendMessage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-maytapi-key': m.key }, body: JSON.stringify(require('./watag').body(base, men)) });
      code = r.status; out = (await r.text()).slice(0, 200);
    } catch (e) { out = String(e && e.message || e); }
    ok = code >= 200 && code < 300;
    try { if (ok) ok = JSON.parse(out).success !== false; } catch (e) { }
  };
  await send(mentions);
  if (!ok && mentions && mentions.length) { await D.log('WA tag', 'tags refused by Maytapi (' + code + ' ' + out.slice(0, 120) + ') — re-sent without tags', 0, 'warn'); await send(null); }
  await D.log('WA post', (ok ? 'sent' : 'FAILED ' + code + ' ' + out) + ' → ' + (/@g\.us$/.test(dest) ? 'group' : dest) + (media ? ' · photo' : '') + ' · ' + String(text).replace(/\s+/g, ' ').slice(0, 140), 0, ok ? 'ok' : 'failed');
  return ok;
}
async function mtPhones() {   // every WhatsApp number on the Maytapi account
  const m = MT(); if (!mtOn()) throw new Error('Maytapi keys not in config (mt_product_id, mt_api_key, mt_phone_id)');
  const r = await fetch('https://api.maytapi.com/api/' + m.product + '/listPhones', { headers: { 'x-maytapi-key': m.key } });
  const j = await r.json(); return (Array.isArray(j) ? j : j.data || []).map((p) => ({ id: String(p.id), number: p.number || '', name: p.name || '', status: p.status || '', inUse: String(p.id) === m.phone }));
}
async function mtGroups(phoneId = '') {
  const m = MT(); if (!mtOn()) throw new Error('Maytapi keys not in config (mt_product_id, mt_api_key, mt_phone_id)');
  const r = await fetch('https://api.maytapi.com/api/' + m.product + '/' + (phoneId || m.phone) + '/getGroups', { headers: { 'x-maytapi-key': m.key } });
  const j = await r.json(); return (j.data || []).map((g) => ({ id: g.id, name: g.name || g.subject || '' }));
}
/** Client Owners tab of the hub sheet (A party words · B RM name · C mail · D mobile · E branch · F active) — read every 5 min, last good copy kept */
let OWN = [], ownAt = 0;
async function loadOwners() {
  if (Date.now() - ownAt < 300000) return OWN;
  ownAt = Date.now();
  try {
    const v = await G.get(U.sheetId(cfg.hub_sheet_id), G.tab('Client Owners') + '!A4:F300');
    OWN = (v || []).filter((r) => r[0] && r[1] && !/^n/i.test(String(r[5] || ''))).map((r) => ({ words: U.words(r[0]), name: String(r[1]).trim(), mail: String(r[2] || '').trim(), mobile: U.mob(r[3]), branch: String(r[4] || '').trim() }));
  } catch (e) { await D.log('GRP', 'Client Owners tab not read (missing?) — RMs skipped: ' + U.err(e), 0, 'warn'); }
  return OWN;
}
const W = () => ({ mtOn, mtPost, waWindow });
/** Booking Contacts column D may hold several WhatsApp numbers: "9824100177, Pawan 9594964637" (name optional) → [{name, mobile}] */
let BOOKMOB = {}, bookAt = 0;
async function loadBookMobiles() {
  if (Date.now() - bookAt < 300000) return BOOKMOB;
  bookAt = Date.now();
  try {
    const v = await G.get(U.sheetId(cfg.hub_sheet_id), G.tab('Booking Contacts') + '!A4:D200'), out = {};
    (v || []).forEach((r) => {
      const k = U.key(r[0]); if (!k || !r[3]) return;
      out[k] = String(r[3]).split(/[,;\/\n]+/).map((x) => ({ name: x.replace(/[\d+\-\s()]+/g, ' ').trim(), mobile: U.mob(x) })).filter((x) => x.mobile.length === 10)
        .map((x, n) => ({ name: x.name || (n === 0 ? String(r[1] || '').trim() : ''), mobile: x.mobile }));
    });
    BOOKMOB = out;
  } catch (e) { await D.log('GRP', 'Booking Contacts mobiles not read: ' + U.err(e), 0, 'warn'); }
  return BOOKMOB;
}

const state = { dry: false };                    // cli grouptest: build + print, send nothing
const yes = (k, def) => /^y/i.test(String(cfgv(k, def)));
const gid = () => String(cfgv('WhatsApp group ID · North delivery', '')).trim();
const groupOn = () => yes('Group post (Y/N)', 'N') && !!gid() && W().mtOn();
const ownersOn = () => yes('WhatsApp to booking office / RM (Y/N)', 'Y') && W().mtOn() && /^send/i.test(String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')));
const link = () => String(cfg.public_url || 'https://bestroadways.com/hub/').replace(/\/+$/, '') + '/';
const tag = () => String(cfgv('Group post tag', '🤖 हब डेस्क ऐप (टेस्ट – रजिस्टर से मिलाएँ)')).trim();
const dmy = (ts) => U.fmt(ts, 'd.m.Y'), dm = (ts) => U.fmt(ts, 'd/m');
function inWindow() {                              // 7 AM – 9 PM IST, all days (unloading runs on Sundays too)
  const h = Number(U.fmt(U.now(), 'G')); return h >= 7 && h < 21;
}

/* ---------------------------------------------------------------------------------------- who owns a row */
/** RMs whose Client Owners words hit the billing party / consignor / consignee */
function rmsOf(hay) {
  const out = [], seen = {};
  OWN.forEach((o) => { if (U.wordHit(o.words, hay) && !seen[o.name]) { seen[o.name] = 1; out.push(o); } });
  return out;
}
/** {book, rms} for a Delivery Board row (B, i) or a plain object with the same field names */
function ownersOf(r) {
  const office = String(r.booking_office || '').split(' / ')[0];
  return { book: N().bookOf(office), rms: rmsOf([r.billing_party, r.consignor, r.consignee].join(' ')) };
}
const rowObj = (B, i) => Object.fromEntries(['row_key', 'vehicle_no', 'status', 'reason', 'booking_office', 'cns', 'billing_party', 'consignee', 'consignor', 'destination',
  'reached_at', 'days_at_party', 'unloaded_at', 'unloaded_by', 'updated_at', 'updated_by', 'gps_now', 'escalations'].map((h) => [h, B.get(i, h)]));
/** mail lists for the routing: RMs into to/cc (internal only — mail.js drops anything outside @bestroadways.com) */
const rmMails = (rows) => U.uniq(rows.flatMap((r) => ownersOf(r).rms.map((o) => o.mail)).filter(Boolean));

/* ---------------------------------------------------------------------------------------- sending */
/** group post (deduped by kind + key). Off / no group / outside hours → the full text goes to the Robot log as "GRP draft". */
async function post(kind, key, text, media = [], who = null) {   // r22: who = rows → real tags (booking manager + KAM / RM)
  if (key && (await D.seen('GRP' + kind, key))) return 'SEEN';
  const ph0 = String(cfgv('Group post phone ID', '')).trim();
  let men = [];
  if (who && who.length) {
    try { const tg = await require('./watag').build(who.map((r) => r.booking_office).join(' / ').split(/\s*\/\s*/), who.map((r) => [r.billing_party, r.consignor, r.consignee].join(' ')), gid(), ph0);
      if (tg.line) { text += '\n' + tg.line; men = tg.mentions; } } catch (e) { await D.log('WA tag', 'tag line not built: ' + U.err(e), 0, 'warn'); }
  }
  const t = kind === 'OWNPOD' ? '' : tag(), body = (t ? t + '\n' : '') + text;
  if (state.dry) { console.log('── GROUP ' + kind + ' ──\n' + body + (media.length ? '\n[photo] ' + media.join(' ') : '') + '\n'); return 'DRY'; }
  if (!groupOn()) { await D.log('GRP draft', kind + ' · ' + body.replace(/\n/g, ' ⏎ ').slice(0, 900), 0, 'draft'); return 'DRAFT'; }
  if (!inWindow()) { await D.log('GRP hold', kind + ' · outside 7 AM–9 PM · ' + body.replace(/\s+/g, ' ').slice(0, 200), 0, 'skip'); return 'SKIPPED'; }
  const ph = String(cfgv('Group post phone ID', '')).trim();
  let ok;
  if (media.length) { ok = await W().mtPost(gid(), body, media[0], ph, men); for (const m of media.slice(1, 4)) await W().mtPost(gid(), '', m, ph); }
  else ok = await W().mtPost(gid(), body, '', ph, men);
  return ok ? 'SENT' : 'FAILED';
}
/** personal WhatsApp to the booking-branch manager + RMs of these rows (one message per person, their rows only) */
async function tell(rows, head, lineOf, foot = '') {
  await loadBookMobiles();
  const per = {};
  rows.forEach((r) => {
    const o = ownersOf(r), people = [];
    const many = BOOKMOB[U.key(o.book.office)];
    if (many && many.length) many.forEach((x) => people.push({ name: x.name || o.book.name || o.book.office, mobile: x.mobile, role: 'booking' }));
    else if (o.book.mobile) people.push({ name: o.book.name || o.book.office, mobile: o.book.mobile, role: 'booking' });
    o.rms.forEach((x) => { if (x.mobile) people.push({ name: x.name, mobile: x.mobile, role: 'RM' }); });
    people.forEach((p) => { (per[p.mobile] = per[p.mobile] || { p, rows: [] }).rows.push(r); });
  });
  let n = 0;
  for (const { p, rows: rs } of Object.values(per)) {
    const text = [p.name + ' जी,', '', head, '', ...rs.map(lineOf), foot ? '\n' + foot : '', '', '– रेवाड़ी हब डेस्क (Best Roadways)'].join('\n').replace(/\n{3,}/g, '\n\n');
    if (state.dry) { console.log('── WHATSAPP → ' + p.role + ' ' + p.name + ' ' + p.mobile + ' ──\n' + text + '\n'); continue; }
    if (!ownersOn()) { await D.log('GRP owner draft', p.role + ' ' + p.name + ' ' + p.mobile + ' · ' + text.replace(/\n/g, ' ⏎ ').slice(0, 300), 0, 'draft'); continue; }
    if (!W().waWindow()) { await D.log('GRP owner hold', p.name + ' · Sunday / outside 8 AM–8 PM', 0, 'skip'); continue; }
    if (await W().mtPost(p.mobile, text)) n++;
  }
  return n;
}

/* ---------------------------------------------------------------------------------------- line formats (simple Hindi, like the group) */
const ST_HI = { 'At party – waiting': 'पार्टी पर खड़ी', Unloading: 'उतर रही है', 'Not unloading': 'खाली नहीं हो रही', 'Left party – confirm': 'पार्टी से निकली – पक्का करें', 'Breakdown / accident': 'ब्रेकडाउन' };
const days = (r) => { const ra = U.date(r.reached_at); return ra ? Math.max(0, Math.floor((U.now() - ra) / 86400)) : null; };
function pendLine(r, n) {
  const d = days(r), ra = U.date(r.reached_at), o = ownersOf(r);
  return (n ? n + '. ' : '• ') + r.vehicle_no + ' – ' + U.title(r.consignee) + ' – ' + U.title(r.destination) +
    (ra ? ' – ' + dm(ra) + ' से' + (d ? ' (' + d + ' दिन)' : '') : '') +
    ' – ' + (ST_HI[r.status] || r.status) + (r.reason ? ': ' + r.reason : '') +
    (o.book.office ? ' – बुकिंग ' + o.book.office + (o.book.name && o.book.name !== o.book.office ? ' (' + o.book.name + ')' : '') : '');
}
const shortLine = (r) => '• ' + r.vehicle_no + ' – ' + U.title(r.consignee) + ', ' + U.title(r.destination) + (days(r) ? ' – ' + days(r) + ' दिन' : '') + (r.reason ? ' – ' + r.reason : '');

/** one line per truck: a vehicle carrying several parties is merged (parties / places joined, earliest reach, worst status) */
function byVeh(rows) {
  const m = {}, out = [];
  rows.forEach((r) => {
    const k = U.veh(r.vehicle_no), x = m[k];
    if (!x) { m[k] = Object.assign({}, r); out.push(m[k]); return; }
    const add = (f, sep) => { const parts = String(x[f] || '').split(sep); if (r[f] && !parts.includes(String(r[f]))) x[f] = (x[f] ? x[f] + sep : '') + r[f]; };
    add('consignee', ' + '); add('destination', ' / '); add('reason', '; '); add('booking_office', ' / ');
    if ((U.date(r.reached_at) || Infinity) < (U.date(x.reached_at) || Infinity)) x.reached_at = r.reached_at;
    if (/^not unloading/i.test(r.status)) x.status = r.status;
    if ((U.date(r.updated_at) || 0) > (U.date(x.updated_at) || 0)) x.updated_at = r.updated_at;
  });
  return out;
}
/* ---------------------------------------------------------------------------------------- 10 AM list · 6 PM status (from northAlerts) */
const OPEN_RX = /^(at party|unloading|not unloading|left party|breakdown)/i;
async function daily(c, B, force = false) {
  await loadOwners();
  const now = c.now, dd = U.ymd(now), hm = U.hm(now), out = [];
  const rowsOpen = B.live().filter((i) => OPEN_RX.test(B.get(i, 'status'))).map((i) => rowObj(B, i));
  const opn = byVeh(rowsOpen).sort((a, b) => (U.date(a.reached_at) || now) - (U.date(b.reached_at) || now));
  if (force || (hm >= String(cfgv('Group post · pending list at (HH:mm)', '10:00')) && (await D.kvGet('RH_GRP_AM')) !== dd)) {
    if (!force) await D.kvSet('RH_GRP_AM', dd);
    const txt = ['*' + dmy(now) + ' – अनलोडिंग पेंडिंग गाड़ियाँ: ' + opn.length + '*', ''].concat(opn.length ? opn.map((r, k) => pendLine(r, k + 1)) : ['आज कोई पेंडिंग गाड़ी नहीं।'],
      ['', 'गाड़ी खाली होते ही ऐप पर *Unloaded* दबाएँ — "खाली" लाइन ग्रुप में अपने आप आएगी।', '👉 ' + link()]).join('\n');
    await post('AM', force ? '' : dd, txt, [], rowsOpen);
    if (rowsOpen.length) await tell(rowsOpen, '*आज ' + dmy(now) + ' – आपकी अनलोडिंग पेंडिंग गाड़ियाँ*', shortLine, 'पार्टी से बात करके आज खाली करवाएँ; 1 दिन से ज़्यादा हो तो डिटेंशन पक्का करें।');
    out.push('AM ' + opn.length);
  }
  if (force || (hm >= String(cfgv('Group post · evening at (HH:mm)', '18:00')) && (await D.kvGet('RH_GRP_PM')) !== dd)) {
    if (!force) await D.kvSet('RH_GRP_PM', dd);
    const done = byVeh(B.live().filter((i) => /^unloaded/i.test(B.get(i, 'status')) && U.ymd(U.date(B.get(i, 'unloaded_at'))) === dd).map((i) => rowObj(B, i)));
    // negative MIS: standing at the party, but nobody touched it on the app today
    const silent = opn.filter((r) => U.ymd(U.date(r.updated_at)) !== dd);
    const L = ['*' + dmy(now) + ' – शाम की स्थिति*', '', '✅ आज खाली: ' + done.length].concat(done.map((r) => '• ' + r.vehicle_no + ' – ' + U.title(r.consignee)),
      ['', '⏳ अभी खड़ी: ' + opn.length], opn.map(shortLine));
    if (silent.length) L.push('', '⚠️ *ऐप पर आज कोई अपडेट नहीं (' + silent.length + ')* — सुरेश जी / अजय जी, स्टेटस दबाएँ:', ...silent.map((r) => '• ' + r.vehicle_no));
    L.push('', '👉 ' + link());
    await post('PM', force ? '' : dd, L.join('\n'), [], rowsOpen);
    await D.log('GRP negative MIS', dd + ' · ' + silent.length + ' of ' + opn.length + ' standing rows not updated on the app today: ' + silent.map((r) => r.vehicle_no).join(', '), 0, silent.length ? 'warn' : 'ok');
    out.push('PM ' + done.length + '/' + opn.length + (silent.length ? ' silent ' + silent.length : ''));
  }
  return out.length ? 'Group ' + out.join(', ') : '';
}

/* ---------------------------------------------------------------------------------------- events from taps / robot */
/** Unloaded tap (desk) or unloaded from ERP: one "खाली" line per vehicle */
async function unloaded(rows) {
  await loadOwners();
  if (!rows.length) return;
  const line = (r) => '✅ ' + r.vehicle_no + ' खाली – ' + U.title(r.consignee) + ', ' + U.title(r.destination) + (days(r) ? ' (' + days(r) + ' दिन बाद)' : '');
  for (const r of rows) await post('UNL', r.row_key + '|' + U.ymd(U.date(r.unloaded_at) || U.now()), line(r), [], [r]);
  await tell(rows, '*गाड़ी खाली हो गई*', line);
}
/** Not unloading (desk tap) / at party past the limit (robot R16) */
async function notUnloading(rows) {
  await loadOwners();
  if (!rows.length) return;
  const line = (r) => '⛔ ' + r.vehicle_no + ' – ' + U.title(r.consignee) + ', ' + U.title(r.destination) + ' – ' + (days(r) ? days(r) + ' दिन से ' : '') + 'खाली नहीं हो रही' + (r.reason ? ' – ' + r.reason : '');
  const byOff = {}; rows.forEach((r) => { const o = ownersOf(r); (byOff[o.book.office || '—'] = byOff[o.book.office || '—'] || { o, rows: [] }).rows.push(r); });
  for (const { o, rows: rs } of Object.values(byOff)) {
    const who = [o.book.name ? o.book.name + ' (बुकिंग ' + o.book.office + ')' : '', ...rmsOf(rs.map((r) => [r.billing_party, r.consignor, r.consignee].join(' ')).join(' ')).map((x) => x.name + ' (RM)')].filter(Boolean).join(', ');
    await post('NOT', rs.map((r) => r.row_key).join(',') + '|' + U.ymd(U.now()), rs.map(line).join('\n') + (who ? '\n👉 ' + who + ' – पार्टी से बात करें' : ''), [], rs);
  }
  await tell(rows, '*पार्टी पर गाड़ी खाली नहीं हो रही – आज बात करें*', line, 'बताएँ: (1) कब खाली होगी, (2) डिटेंशन ₹/दिन जो पार्टी से तय हुआ।');
}
/** + Report damage / shortage (photos are public upload links) */
async function damage(d) {
  await loadOwners();
  const t = '⚠️ *' + d.type + '* – ' + d.vehicle + ' – ' + d.qty + (d.consignor ? ' – ' + d.consignor : '') + (d.lr ? ' – LR ' + d.lr : '') +
    (d.seal ? '\nसील: ' + d.seal : '') + (d.note ? '\n' + d.note : '') + '\nरिपोर्ट ' + d.id + ' – ' + d.by;
  await post('DMG', d.id, t, d.photos || [], d.row ? [d.row] : []);
  await tell([d.row], '*अनलोडिंग पर ' + d.type + ' मिला*', () => t.replace(/^⚠️ /, '') + (d.photos && d.photos.length ? '\nफोटो: ' + d.photos.join(' ') : ''), 'कंसाइनर से बात करके बताएँ कैसे सेटल करना है — कंसाइनी डेबिट नोट से पहले।');
}
async function incident(d) {
  await post('INC', d.vehicle + '|' + U.fmt(U.now(), 'YmdH'), '🚨 *' + d.type + '* – ' + d.vehicle + ' – ' + d.place + (d.note ? '\n' + d.note : '') + '\n– ' + d.by, d.photo ? [d.photo] : []);
}

module.exports = { byVeh, state, loadOwners, mtGroups, mtPhones, groupOn, ownersOf, rmsOf, rmMails, rowObj, post, tell, daily, unloaded, notUnloading, damage, incident, pendLine };
