'use strict';
/* BRL Hub Desk · WhatsApp GROUP posts for the Rewari / North delivery team (21 Nov 2026, Director)
   The "BEST North delivery group" ran on pen and paper: every morning a photo of the handwritten "unloading pending" page,
   "GL9177 khali" one-liners, damage photos. The app already holds all of it (delivery board, Unloaded tap, damage reports), so the
   robot now posts to the group itself through Maytapi (the Maytapi number is a member of the group):
     1. Pending list at "Rewari group pending list at (HH:mm)" (10:00) — the same page Suresh photographs, from the delivery board.
     2. "खाली" line the moment a vehicle turns Unloaded (desk tap, ERP, or reloaded).
     3. One line per damage / shortage report (+ Report on the app), tagging the LR office.
   Nothing is read from the group yet (phase 2 = reply reading through the Maytapi webhook).
   Setup: Hub Setup "Rewari WhatsApp group id" = the Maytapi group id (node cli.js wagroups lists them). Mon–Sat 8 AM–8 PM only.
   Posts are logged in robot_log as "WA group"; MODE = DRAFT logs the text without sending. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), cfg = require('../config');
const { cfgv } = Mst;

const MT = () => ({ product: String(cfg.mt_product_id || '').trim(), key: String(cfg.mt_api_key || '').trim(), phone: String(cfg.mt_phone_id || '').trim() });
const groupId = () => String(cfgv('Rewari WhatsApp group id', '')).trim();
const live = () => String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase() === 'SEND';
function window_() {   // Mon–Sat, Hub Setup "Rewari group posting hours (HH-HH)" (8-20)
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })), m = String(cfgv('Rewari group posting hours (HH-HH)', '8-20')).match(/(\d{1,2})\D+(\d{1,2})/), a = m ? Number(m[1]) : 8, b = m ? Number(m[2]) : 20;
  return d.getDay() !== 0 && d.getHours() >= a && d.getHours() < b;
}

/** every WhatsApp group the Maytapi number is in: [{id, name, members}] (node cli.js wagroups) */
async function groups(phone) {
  const m = MT(); phone = phone || m.phone; if (!(m.product && m.key && phone)) throw new Error('Maytapi keys (mt_product_id / mt_api_key / mt_phone_id) are not in config.js');
  const r = await fetch('https://api.maytapi.com/api/' + m.product + '/' + phone + '/getGroups', { headers: { 'x-maytapi-key': m.key } });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { throw new Error('Maytapi getGroups HTTP ' + r.status + ' ' + t.slice(0, 200)); }
  const list = j.data || j.groups || j || [];
  return (Array.isArray(list) ? list : []).map((g) => ({ id: g.id || g.jid || '', name: g.name || g.subject || '', members: (g.participants || g.members || []).length }));
}
/** post one text to the group. Returns 'sent' | 'draft' | 'FAILED …' | 'no group' */
async function post(text, why = '', o = {}) {   // o (r12): {gid, live, phone, tag} — the JNPT hub posts to the BEST Export group with its own switch
  const gid = o.gid !== undefined ? o.gid : groupId(), m = MT(), on = o.live !== undefined ? o.live : live(), phone = o.phone || m.phone, tag = o.tag || 'WA group'; if (!gid) return 'no group';
  if (!on || !(m.product && m.key && phone)) { await D.log(tag, 'draft (' + why + '): ' + (o.tag ? String(text).slice(0, 4000) : text.replace(/\s+/g, ' ').slice(0, 400)), 0, 'draft'); return 'draft'; }
  let code = 0, body = '', ok = false;
  const send = async (men) => {   // r22: o.mentions = real WhatsApp tags (watag.js); refused → re-sent at once without them
    code = 0; body = '';
    try {
      const r = await fetch('https://api.maytapi.com/api/' + m.product + '/' + phone + '/sendMessage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-maytapi-key': m.key },
        body: JSON.stringify(require('./watag').body({ to_number: /@g\.us$/.test(gid) ? gid : gid + '@g.us', type: 'text', message: text }, men)) });
      code = r.status; body = (await r.text()).slice(0, 200);
    } catch (e) { body = U.err(e); }
    ok = code >= 200 && code < 300; try { if (ok) ok = JSON.parse(body).success !== false; } catch (e) { }
  };
  await send(o.mentions);
  if (!ok && o.mentions && o.mentions.length) { await D.log(tag, 'tags refused by Maytapi (' + code + ' ' + body.slice(0, 120) + ') — re-sent without tags', 0, 'warn'); await send(null); }
  await D.log(tag, (ok ? 'sent' : 'FAILED ' + code + ' ' + body) + ' (' + why + '): ' + text.replace(/\s+/g, ' ').slice(0, 160), 0, ok ? 'ok' : 'failed');
  return ok ? 'sent' : 'FAILED ' + code;
}

const hi = { 'On the way': 'रास्ते में', 'At party – waiting': 'पार्टी पर खड़ी', 'Unloading': 'खाली हो रही', 'Not unloading': 'खाली नहीं हो रही', 'Left party – confirm': 'पार्टी से निकली?', 'Breakdown / accident': 'ब्रेकडाउन' };
const dd = (d) => (d >= 1 ? (Math.round(d) === 1 ? '1 दिन' : Math.round(d) + ' दिन') : 'आज');
/** the 10 AM "unloading pending" page as text, from the delivery board */
async function pendingText(now) {
  const rows = await D.all("SELECT vehicle_no, status, reason, consignee, destination, booking_office, reached_at, days_at_party FROM board WHERE status IN ('At party – waiting','Unloading','Not unloading','Left party – confirm','Breakdown / accident') ORDER BY days_at_party DESC, vehicle_no");
  const head = '*' + U.fmt(now, 'd.m.Y') + ' की unloading pending गाड़ियाँ — ' + rows.length + '*\n(BRL Hub Desk · bestroadways.com/hub)';
  if (!rows.length) return head + '\n\nआज कोई गाड़ी pending नहीं। 👍';
  const lines = rows.map((r) => { const d = Number(r.days_at_party) || 0, flag = d >= 2 ? ' ⚠️' : '';
    return '• ' + r.vehicle_no + ' — ' + String(r.consignee || '').slice(0, 28) + ', ' + String(r.destination || '').slice(0, 18) + ' · ' + (r.reached_at ? 'पहुँची ' + U.fmt(U.date(r.reached_at), 'd/m') + ' · ' : '') + dd(d) + flag + (hi[r.status] && r.status !== 'At party – waiting' ? ' · ' + hi[r.status] : '') + (r.reason ? ' · ' + String(r.reason).slice(0, 30) : ''); });
  return head + '\n\n' + lines.join('\n') + '\n\nखाली होते ही ऐप पर *Unloaded* दबाएँ — यहाँ अपने आप आ जाएगा।';
}

/** names of the JNPT hub doers (Doers tab, hub JNPT) — their damage reports belong to the export group, not the North group */
function jnptNames() { const o = {}; Object.values(Mst.get().doers || {}).forEach((d) => { if (/JNPT|DRONAGIRI/.test(String(d.hub || ''))) o[U.key(d.name)] = 1; }); return o; }
/** called every tick: the morning list, every new Unloaded, every new damage report */
async function tick(c) {
  if (!groupId()) return;
  const now = c.now, dd0 = U.ymd(now);
  if (!window_()) return;
  // 1 · morning pending list
  const at = String(cfgv('Rewari group pending list at (HH:mm)', '10:00'));
  if (U.hm(now) >= at && (await D.kvGet('RH_WAG_LIST', '')) !== dd0) { const r = await post(await pendingText(now), 'pending list'); if (r !== 'no group') await D.kvSet('RH_WAG_LIST', dd0); c.note.push('WA group list ' + r); }
  // 2 · "khali" lines: vehicles that turned Unloaded since the last tick (any source), each once
  const seen = (await D.kvJson('RH_WAG_UNL', {})) || {}, since = now - 6 * 3600;
  const unl = await D.all("SELECT row_key, vehicle_no, consignee, destination, unloaded_at, unloaded_by, reached_at FROM board WHERE status LIKE 'Unloaded%' AND unloaded_at > FROM_UNIXTIME(?) ORDER BY unloaded_at", [since]);
  let n = 0;
  for (const r of unl) {
    if (seen[r.row_key]) continue;
    const by = /ERP/i.test(r.unloaded_by) ? 'ERP' : /auto/i.test(r.unloaded_by) ? 'अगला लोड' : String(r.unloaded_by || '').replace(/^Desk · /, '');
    const days = r.reached_at ? Math.round(((U.date(r.unloaded_at) - U.date(r.reached_at)) / 86400) * 10) / 10 : '';
    const t = '✅ *' + r.vehicle_no + ' खाली* — ' + String(r.consignee || '').slice(0, 30) + ', ' + String(r.destination || '').slice(0, 20) + ' · ' + U.fmt(U.date(r.unloaded_at), 'd/m g:i A') + (days !== '' ? ' · ' + dd(days) + ' में' : '') + (by ? ' · ' + by : '');
    const res = await post(t, 'unloaded'); seen[r.row_key] = now; if (res === 'sent' || res === 'draft') n++;
  }
  Object.keys(seen).forEach((k) => { if (now - seen[k] > 3 * 86400) delete seen[k]; });
  await D.kvSet('RH_WAG_UNL', JSON.stringify(seen));
  // 3 · damage / shortage reports from the app (+ Report), once each
  const lastId = Number(await D.kvGet('RH_WAG_DMG', 0)), dmg = await D.all('SELECT id, report_id, at, by_name, vehicle_no, lr_cn, consignor, booking_office, type, qty, unit, what_happened, photos FROM damage WHERE id > ? ORDER BY id', [lastId]);
  const jn = jnptNames();
  for (const r of dmg) {
    if (jn[U.key(r.by_name)]) { await D.kvSet('RH_WAG_DMG', r.id); continue; }   // r12: JNPT desk report → BEST Export group (wagroup_jnpt.js)
    const ph = String(r.photos || '').split(/\s*[,\n]\s*/).filter(Boolean);
    const t = '⚠️ *' + r.vehicle_no + ' — ' + String(r.type || 'damage') + '* · ' + (r.qty ? r.qty + ' ' + (r.unit || '') + ' · ' : '') + String(r.lr_cn || '').slice(0, 40) + ' · ' + String(r.consignor || '').slice(0, 28) + (r.booking_office ? '\n@' + r.booking_office + ' office कृपया देखें' : '') + (r.what_happened ? '\n' + String(r.what_happened).slice(0, 140) : '') + (ph.length ? '\nफोटो: ' + ph.slice(0, 2).join(' ') : '') + '\n— ' + r.by_name + ', ' + U.fmt(U.date(r.at), 'd/m g:i A') + ' (ऐप से)';
    await post(t, 'damage ' + r.report_id); await D.kvSet('RH_WAG_DMG', r.id);
  }
  if (n || dmg.length) c.note.push('WA group: ' + n + ' khali, ' + dmg.length + ' damage');
}
module.exports = { groups, post, pendingText, tick, jnptNames };
