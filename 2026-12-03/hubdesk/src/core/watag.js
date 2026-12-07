'use strict';
/* BRL Hub Desk · REAL WhatsApp tags on the group posts (30 Nov 2026, Director)
   "want actual branch manager tagging in export group jnpt hub desk notifications that vaishali sends on best export group and same from
    north delivery group suresh messages should be tagged to the cn branch manager or the KAM or rm as appropriate"
   Until now the posts said "@JAIPUR office" / "बुकिंग JAIPUR" as plain text — nobody got a notification. Now every post that is about an LR
   ends with one line of real WhatsApp mentions (the person's phone rings, the name shows blue in the group):
     · the CN's booking-branch manager — Booking Contacts col D, FIRST number of that office (the manager; the branch number stays for the r20 copy)
     · the KAM / RM of the party       — Client Owners tab (A party words · B name · C mail · D mobile · E role / branch · F active Y/N)
   A person who is not a member of the group cannot be tagged (WhatsApp ignores it); they are named in plain text instead and listed once
   a day in the Robot log ("WA tag") so the P.C can add them to the group. The personal WhatsApp copies (r9 owners, r20 branch copy) go on as before.
   RJ basis: F.M.S — the message reaches the one doer who can act on that step (BMP: one named doer per step), not "the group".
   Switch: Hub Setup "Group real tags (Y/N)" (blank = Y). Maytapi field: Hub Setup "Group tag field (Maytapi)" (blank = mentions). If Maytapi
   refuses the field, the post is re-sent at once without it (the post is never lost) and the Robot log says so. */
const U = require('../util'), D = require('../db'), G = require('../google'), cfg = require('../config'), Mst = require('../masters');

const cfgv = (k, d) => { try { return Mst.cfgv(k, d); } catch (e) { return d; } };
const on = () => !/^n/i.test(String(cfgv('Group real tags (Y/N)', 'Y')).trim());
const field = () => String(cfgv('Group tag field (Maytapi)', 'mentions')).trim() || 'mentions';
const jid = (m10) => '91' + m10 + '@c.us';

/* ---- Booking Contacts (manager = first number of col D) + Client Owners, read straight from the hub sheet every 5 min, last good copy kept */
let BOOK = {}, OWN = [], at = 0;
async function load() {
  if (Date.now() - at < 300000) return;
  at = Date.now();
  const id = U.sheetId(cfg.hub_sheet_id);
  try {
    const v = await G.get(id, G.tab('Booking Contacts') + '!A4:D200'), out = {};
    (v || []).forEach((r) => {
      const k = U.key(r[0]); if (!k || !r[3]) return;
      const first = String(r[3]).split(/[,;\/\n]+/).map((x) => U.mob(x)).find((x) => x.length === 10);
      if (first) out[k] = { office: String(r[0]).trim(), name: String(r[1] || '').trim(), mobile: first };
    });
    BOOK = out;
  } catch (e) { await D.log('WA tag', 'Booking Contacts not read: ' + U.err(e), 0, 'warn'); }
  try {
    const v = await G.get(id, G.tab('Client Owners') + '!A4:F300');
    OWN = (v || []).filter((r) => r[0] && r[1] && U.mob(r[3]).length === 10 && !/^n/i.test(String(r[5] || '')))
      .map((r) => ({ words: U.words(r[0]), name: String(r[1]).trim(), mobile: U.mob(r[3]), role: String(r[4] || '').trim() || 'KAM' }));
  } catch (e) { await D.log('WA tag', 'Client Owners tab not read — only branch managers are tagged: ' + U.err(e), 0, 'warn'); }
}
const officeKey = (o) => U.key(String(o || '').split(/\s*\/\s*/)[0].replace(/-?E$/i, ''));
function bookOf(office) { const k = U.key(String(office || '').split(/\s*\/\s*/)[0]); return BOOK[k] || BOOK[officeKey(office)] || null; }
function ownersOf(hay) {
  const t = String(hay || ''), out = [];
  OWN.forEach((o) => { if (U.wordHit(o.words, t) && !out.some((x) => x.mobile === o.mobile)) out.push(o); });
  return out;
}

/* ---- group members (Maytapi getGroups participants), per phone, kept 6 h. Unknown list = tag everyone (WhatsApp just ignores a non-member) */
const MEM = {};
async function members(gid, phone) {
  const k = phone + '|' + gid, c = MEM[k];
  if (c && Date.now() - c.at < 6 * 3600000) return c.set;
  let set = null;
  try {
    const p = String(cfg.mt_product_id || '').trim(), key = String(cfg.mt_api_key || '').trim(), ph = String(phone || cfg.mt_phone_id || '').trim();
    if (p && key && ph) {
      const r = await fetch('https://api.maytapi.com/api/' + p + '/' + ph + '/getGroups', { headers: { 'x-maytapi-key': key } });
      const j = await r.json(), list = j.data || j.groups || [];
      const g = (Array.isArray(list) ? list : []).find((x) => String(x.id || x.jid || '') === gid || String(x.id || '').split('@')[0] === String(gid).split('@')[0]);
      const parts = g ? (g.participants || g.members || []) : [];
      if (parts.length) set = new Set(parts.map((x) => U.mob(typeof x === 'string' ? x.split('@')[0] : (x.id || x.jid || x.phone || x.number || '')).toString()).filter((x) => x.length === 10));
    }
  } catch (e) { /* unknown → tag everyone */ }
  MEM[k] = { at: Date.now(), set };
  return set;
}

/** who to tag for a post: offices = booking offices of its LRs, parties = consignor / consignee / billing party text.
    Returns {line, mentions} — line is '' when there is nobody (or tags are switched off). */
async function build(offices, parties, gid, phone) {
  if (!on()) return { line: '', mentions: [] };
  await load();
  const ppl = [], seen = {};
  const push = (p) => { if (p && p.mobile && !seen[p.mobile]) { seen[p.mobile] = 1; ppl.push(p); } };
  U.uniq((offices || []).map((o) => String(o || '').trim()).filter(Boolean)).forEach((o) => { const b = bookOf(o); if (b) push({ name: b.name || b.office, mobile: b.mobile, role: b.office }); });
  ownersOf((parties || []).join(' | ')).forEach((o) => push({ name: o.name, mobile: o.mobile, role: o.role }));
  if (!ppl.length) return { line: '', mentions: [] };
  const mem = gid ? await members(gid, phone) : null, out = [], mentions = [], missing = [];
  ppl.forEach((p) => {
    if (!mem || mem.has(p.mobile)) { out.push('@91' + p.mobile + ' (' + p.role + ')'); mentions.push(jid(p.mobile)); }
    else { out.push(p.name + ' (' + p.role + ')'); missing.push(p.name + ' ' + p.mobile + ' (' + p.role + ')'); }
  });
  if (missing.length) {
    const k = 'WA_TAG_MISS_' + U.ymd(U.now()), had = (await D.kvJson(k, [])) || [], add = missing.filter((x) => !had.includes(x));
    if (add.length) { await D.kvSet(k, JSON.stringify(had.concat(add).slice(-200))); await D.log('WA tag', 'not in the group, so not tagged — please add: ' + add.join(', '), 0, 'warn'); }
  }
  return { line: '🔔 ' + out.join('  '), mentions };
}

/** Maytapi body + the mentions field (only when there are mentions) */
function body(base, mentions) { const b = Object.assign({}, base); if (mentions && mentions.length) b[field()] = mentions; return b; }

module.exports = { build, body, load, bookOf, ownersOf, on, field };
