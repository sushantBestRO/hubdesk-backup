'use strict';
/* BRL Hub Desk · release 19 · the JNPT team's own WhatsApp group ("JNPT Delivery Hub Desk", 21 members, made 25 Nov by Chaitrali EA)
   Director 27 Nov: "communicate on this group". The desk talks to its own people here (RJ: the P.C check is visible to all):
     WELCOME  once — what the desk is, where to log in, who gives the PIN, the one rule
     DAY      Mon–Sat at "JNPT team day report at (HH:mm)" (18:00) — who tapped today and how much, who did not tap at all,
              customer mails still waiting for approval, North truck requests with no vehicle (RJ negative MIS: only what is pending)
   Group found by name on the Maytapi phones (Hub Setup "JNPT team group name"); switch "JNPT team group posts (DRAFT / SEND)". */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), cfg = require('../config');
const { cfgv } = Mst;
const W = () => require('./wagroup');
const TAG = 'WA group JNPT TEAM';
const live = () => /^SEND$/i.test(String(cfgv('JNPT team group posts (DRAFT / SEND)', 'SEND')).trim());

async function gid() {
  const name = String(cfgv('JNPT team group name', 'JNPT Delivery Hub Desk')).trim(), k = await D.kvJson('JNPT_TEAM_GID', null);
  if (k && k.id && k.name === name && U.now() - k.at < 86400) return k;
  if (k && !k.id && k.name === name && U.now() - k.at < 3 * 3600) return { id: '' };
  let id = '', phone = '';
  let list = [String(cfgv('JNPT team group Maytapi phone id', '') || ''), String(cfg.mt_phone_id || '')];
  try { if (cfg.mt_product_id && cfg.mt_api_key) { const r = await fetch('https://api.maytapi.com/api/' + String(cfg.mt_product_id).trim() + '/listPhones', { headers: { 'x-maytapi-key': String(cfg.mt_api_key).trim() } }); const j = await r.json(); list = list.concat((Array.isArray(j) ? j : j.data || []).map((p) => String(p.id))); } } catch (e) { /* optional */ }
  for (const p of U.uniq(list.filter(Boolean))) { let g = []; try { g = await W().groups(p); } catch (e) { continue; } const hit = g.find((x) => U.key(x.name) === U.key(name)) || g.find((x) => U.key(x.name).includes(U.key(name))); if (hit) { id = hit.id; phone = p; break; } }
  const o = { id, phone, name, at: U.now() }; await D.kvSet('JNPT_TEAM_GID', JSON.stringify(o));
  await D.log(TAG, id ? 'group "' + name + '" = ' + id + ' on Maytapi phone ' + phone : 'group "' + name + '" not found — add the hub desk WhatsApp number (Maytapi) to it', 0, id ? 'ok' : 'warn');
  return o;
}
async function post(text, why) {
  const g = await gid(); if (!g.id) return 'NO GROUP';
  return W().post(text, why, { gid: g.id, live: live(), phone: g.phone || cfg.mt_phone_id, tag: TAG });
}

function welcome() {
  const url = String(cfg.public_url || 'https://bestroadways.com/hub').replace(/\/+$/, '');
  return ['🤖 *BRL JNPT Hub Desk — starting now*', '',
    'From today the export desk works on the app, not by typing mails and WhatsApp.', '',
    '1️⃣ Open *' + url + '* on your phone or PC (Chrome). On the phone: menu → *Add to Home screen*.',
    '2️⃣ Type your *6-digit PIN* — Vaishali madam gives it to you personally. Do not share it; every tap carries your name.',
    '3️⃣ Choose *your name* at the top, then *JNPT*.', '',
    '*What stops:* godown reminders, "EXPORT CARGO INFORMATION", arrival notices, "<branch>-E<LR> pending" mails and the Excel MIS — the app makes them. You check, a manager approves.',
    '*What you do:* tap every truck, LR and CHA update on the app. The app posts it in the BEST Export group and mails the branch by itself.', '',
    '*One rule:* if it is not tapped, it did not happen.',
    'Stuck? Tap the black *🎫 Help Ticket* button in the app, or ask Vaishali madam.', '',
    'Every evening at 6 the app posts here who has tapped today.'].join('\n');
}

async function dayReport(now) {
  const start = now - ((now + 19800) % 86400);
  const ev = await D.all("SELECT who, COUNT(*) AS n FROM events WHERE hub='JNPT' AND at >= ? GROUP BY who", [U.sqlDt(start)]);
  const done = {}; ev.forEach((r) => { done[U.key(String(r.who).replace(/ · .*$/, ''))] = (done[U.key(String(r.who).replace(/ · .*$/, ''))] || 0) + Number(r.n); });
  const team = Object.values(Mst.get().doers).filter((d) => d.hub === 'JNPT' && d.pin);
  const yes = team.filter((d) => done[U.key(d.name)]).sort((a, b) => done[U.key(b.name)] - done[U.key(a.name)]), no = team.filter((d) => !done[U.key(d.name)]);
  let pend = 0, north = 0;
  try { pend = (await D.one("SELECT COUNT(*) AS n FROM jnpt_mails WHERE status='Pending' AND (note IS NULL OR note NOT LIKE 'MIXED%')")).n; } catch (e) { /* table not yet */ }
  try { north = (await D.one("SELECT COUNT(*) AS n FROM jnpt_indents WHERE status IN ('Open','Rate given')")).n; } catch (e) { /* table not yet */ }
  return ['📋 *JNPT hub desk · ' + U.fmt(now, 'D d M') + '* · 6 PM check', '',
    '✅ *Tapped today (' + yes.length + ')*', yes.length ? yes.map((d) => '• ' + d.name + ' — ' + done[U.key(d.name)]).join('\n') : '• nobody yet', '',
    '⚠️ *No tap today (' + no.length + ')*', no.length ? no.map((d) => '• ' + d.name).join('\n') : '• none 👍', '',
    (pend ? '📧 Customer mails waiting for approval: *' + pend + '* — Vaishali / Kuldeep / Anil, Mails tab\n' : '') + (north ? '🚛 North truck requests with no vehicle: *' + north + '*\n' : '') +
    '— 🤖 BRL hub desk app'].join('\n').replace(/\n{3,}/g, '\n\n');
}

async function tick(c) {
  const now = c.now, d = new Date(new Date(now * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  if (d.getDay() === 0 || d.getHours() < 9 || d.getHours() >= 21) return;
  if (!(await D.kvGet('JNPT_TEAM_WELCOME'))) { const r = await post(welcome(), 'welcome'); if (r !== 'NO GROUP') { await D.kvSet('JNPT_TEAM_WELCOME', now); c.note.push('JNPT team group: welcome posted (' + r + ')'); } return; }
  const at = String(cfgv('JNPT team day report at (HH:mm)', '18:00')).padStart(5, '0'); if (U.hm(now) < at) return;
  const key = 'JNPT_TEAM_DAY_' + U.ymd(now); if (await D.kvGet(key)) return;
  const r = await post(await dayReport(now), '6 PM check'); if (r !== 'NO GROUP') { await D.kvSet(key, now); c.note.push('JNPT team group: day check posted (' + r + ')'); }
}

module.exports = { tick, welcome, dayReport };
