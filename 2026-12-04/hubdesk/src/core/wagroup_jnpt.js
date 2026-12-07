'use strict';
/* BRL Hub Desk · release 12 · JNPT hub → "BEST Export group" on WhatsApp (26 Nov 2026, Director)
   The export group is where the North branches ask "Kuldeep ji, E05653×19 urgent delivery, CHA Anwesha 88507…" and where the
   Dronagiri desk (Kuldeep, Deepak, Ajay, Sonu, Pradnya) answers by hand: "MH46BU0953  CONEX YARD", "CHA demand tomorrow",
   "Inform to CHA but no demand", "LR no. wrong", "Already delivered 16/11", damage photos, and twice a day a photo of
   "PLEASE CHECK THE PENDING VEHICLE ALL BRANCHES". Sep–Nov 2026: ~1,100 such desk posts in the group.
   Every one of those answers is already a tap on the JNPT desk, so the robot posts the same line to the group the moment the
   tap is made (RJ: the F.M.S step is the record; the communication comes out of the step, nobody types it twice):
     ARR   truck decision at the hub (Unloaded here / Direct / Part / Hold) — which LRs stay, go on, or shift to a local lorry
     INT   carting point / CHA given (Intimate)
     CHA   CHA update on a godown LR: no demand yet · demand on <date> · CHA no. needed · LR no. wrong · already delivered
     OUT   local lorry out (Papers given): vehicle → yard, LR × pkgs, driver mobile, seal
     CART  carted at the CFS / yard (tap, or GPS)
     DMG   damage / shortage report made from the JNPT desk (+ Report), with photo links
     LIST  pending vehicles + godown stock by branch at "JNPT group pending list at" (11:30, 17:45) — replaces the two photos
           (RJ negative MIS: only what is still pending, oldest first, ⚠️ past 2 days)
   Group: Hub Setup "JNPT WhatsApp group id", or found by name ("JNPT WhatsApp group name", default BEST Export group) on the
   Maytapi number ("JNPT group Maytapi phone id", else config mt_phone_id) — that phone must be a member of the group.
   Switch: Hub Setup "JNPT group posts (DRAFT / SEND)" (DRAFT at install → text only in the Robot log as "WA group JNPT").
   Mon–Sat, "JNPT group posting hours (HH-HH)" 8-20. A tap older than "JNPT group: post taps up to (hours old)" (3) when the
   window opens is not posted late. First run = baseline (nothing old is posted). Not read from the group yet (phase 2: webhook). */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), cfg = require('../config');
const { cfgv, cfgn } = Mst;
const W = () => require('./wagroup');

const CHA = { NODEM: 'Informed CHA — no demand yet', DEMAND: 'CHA demand on', NEEDCHA: 'CHA name / number needed from branch', WRONGLR: 'LR no. wrong — branch to check', DELIVERED: 'Already delivered' };
const TAG = 'WA group JNPT';
const live = () => /^SEND$/i.test(String(cfgv('JNPT group posts (DRAFT / SEND)', 'DRAFT')).trim());
let PH = '';   // phone found by gid() when Hub Setup has none
const phone = () => String(cfgv('JNPT group Maytapi phone id', '') || PH || cfg.mt_phone_id || '').trim();
const tag = () => String(cfgv('JNPT group post tag', '🤖 BRL hub desk app')).trim();
function window_(now) {
  const d = new Date(new Date(now * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })), m = String(cfgv('JNPT group posting hours (HH-HH)', '8-20')).match(/(\d{1,2})\D+(\d{1,2})/), a = m ? Number(m[1]) : 8, b = m ? Number(m[2]) : 20;
  return d.getDay() !== 0 && d.getHours() >= a && d.getHours() < b;
}
/** every phone on the Maytapi account (the group must be on one of them) */
async function phones() {
  if (!(cfg.mt_product_id && cfg.mt_api_key)) return [];
  const r = await fetch('https://api.maytapi.com/api/' + String(cfg.mt_product_id).trim() + '/listPhones', { headers: { 'x-maytapi-key': String(cfg.mt_api_key).trim() } });
  const j = await r.json(); return (Array.isArray(j) ? j : j.data || []).map((p) => String(p.id));
}
/** the group id: Hub Setup cell, else looked up by name on the Hub Setup phone, else on every Maytapi phone (result kept 1 day) */
async function gid() {
  const set = String(cfgv('JNPT WhatsApp group id', '')).trim(), k = await D.kvJson('JNPT_WAG_GID', null);
  if (k && k.phone && !cfgv('JNPT group Maytapi phone id', '')) PH = k.phone;
  if (set) return set;
  if (k && k.id && U.now() - k.at < 86400) return k.id;
  if (k && !k.id && U.now() - k.at < 6 * 3600) return '';
  const want = String(cfgv('JNPT WhatsApp group name', 'BEST Export group')).trim(), fixed = String(cfgv('JNPT group Maytapi phone id', '')).trim(); let id = '', ph = '';
  try {
    const list = fixed ? [fixed] : U.uniq([String(cfg.mt_phone_id || '')].concat(await phones()).filter(Boolean));
    for (const p of list) { let g = []; try { g = await W().groups(p); } catch (e) { continue; } const hit = g.find((x) => U.key(x.name) === U.key(want)) || g.find((x) => U.key(x.name).includes(U.key(want))); if (hit) { id = hit.id; ph = p; break; } }
  } catch (e) { await D.log(TAG, 'group lookup failed: ' + U.err(e), 0, 'warn'); }
  await D.kvSet('JNPT_WAG_GID', JSON.stringify({ id, phone: ph, at: U.now(), name: want })); if (ph) PH = ph;
  await D.log(TAG, id ? 'group "' + want + '" = ' + id + ' on Maytapi phone ' + ph : 'group "' + want + '" not found on any Maytapi phone — add one of them to the group, or fill Hub Setup "JNPT WhatsApp group id" + "JNPT group Maytapi phone id"', 0, id ? 'ok' : 'warn');
  return id;
}
/** the r12 lot columns are added by jnpt_plan on the robot's first run — make sure they exist before reading them (cli right after install) */
let cols = false;
async function ensureCols() { if (cols) return; for (const x of ["cha_status VARCHAR(60) DEFAULT ''", 'cha_status_at DATETIME NULL', "cha_status_by VARCHAR(80) DEFAULT ''", 'cha_demand_on DATETIME NULL']) { try { await D.q('ALTER TABLE jnpt_lots ADD COLUMN ' + x); } catch (e) { /* already there */ } } cols = true; }
const post = async (g, text, why, mentions) => W().post((tag() ? tag() + '\n' : '') + text, why, { gid: g, live: live(), phone: phone(), tag: TAG, mentions });
/* r22 · real tags: offTag() no longer prints "@JAIPUR office" — it leaves a marker; the tick swaps it for the 🔔 line of real mentions
   (branch manager of each LR office + KAM / RM of the parties, watag.js). PARTIES collects the party names while a text is built. */
const TAGMARK = '\u0000TAGS\u0000';
let PARTIES = [];
const seeParty = (...xs) => { xs.forEach((x) => { if (x) PARTIES.push(String(x)); }); return ''; };

/* ------------------------------------------------------------------------------------------------ text pieces */
const t = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n || 40);
const tm = (ts) => U.fmt(U.date(ts), 'd/m g:i A');
const by = (s) => t(String(s || '').replace(/^Desk · /, '').replace(/ · .*$/, ''), 30);
const offTag = (offs) => { const o = U.uniq(offs.map((x) => t(x, 30)).filter(Boolean)); if (!o.length) return ''; OFFS.push(...o); return TAGMARK; };
let OFFS = [];
function lrLine(x) { seeParty(x.cnor, x.party, x.cons); return '• ' + t(x.lr, 30) + ' ×' + (x.pkgs || '—') + (x.cnor || x.party ? ' — ' + t(x.cnor || x.party, 26) : '') + (x.cons ? ' → ' + t(x.cons, 24) : ''); }

function arrText(r, lrs) {
  const d = r.decision, where = (x) => (d !== 'Part unloaded' ? '' : x.keep === 'stay' ? ' · *godown*' : x.keep === 'local' ? ' · *local lorry*' : x.keep === 'go' ? ' · on truck' + (x.pkgsStay ? ' (' + x.pkgsStay + ' pkgs in godown)' : '') : '');
  const head = (d === 'Hold' ? '⏸️' : '📍') + ' *' + r.vehicle_no + '* at Dronagiri hub · *' + d + '*' + ' · ' + tm(r.decided_at);
  const tail = d === 'Unloaded here' ? 'Cargo in our godown — CHA demand / carting point awaited.' : d === 'Direct delivery' ? 'Truck goes on for delivery as loaded.'
    : d === 'Hold' ? 'Held: ' + t(r.hold_reason, 80) + (r.hold_until ? ' · till ' + tm(r.hold_until) : '') : 'Godown / local lorry LRs wait for CHA demand; the rest go on the truck.';
  return head + '\n' + lrs.slice(0, 15).map((x) => lrLine(x) + where(x)).join('\n') + (lrs.length > 15 ? '\n… +' + (lrs.length - 15) + ' more' : '') + '\n' + tail + offTag(lrs.map((x) => x.office).concat([r.booking_office])) + '\n— ' + by(r.decided_by) + ', hub desk';
}
function outText(r, lots) {
  lots.forEach((x) => seeParty(x.consignor, x.party));
  return '🚚 *' + r.vehicle_no + '* → *' + t(r.carting_point, 40) + '* · out ' + U.fmt(U.date(r.out_at), 'g:i A') + '\n' + lots.map((x) => '• ' + t(x.lr_no, 30) + ' ×' + (x.pkgs_here || x.pkgs || '—') + (x.consignor || x.party ? ' — ' + t(x.consignor || x.party, 26) : '')).join('\n') +
    '\n' + [r.driver_mobile ? 'Driver ' + (r.driver ? t(r.driver, 20) + ' ' : '') + r.driver_mobile : '', r.seal_no ? 'Seal ' + t(r.seal_no, 30) : '', r.cha_person ? 'CHA ' + t(r.cha_person, 30) + (r.cha_mobile ? ' ' + r.cha_mobile : '') : ''].filter(Boolean).join(' · ') +
    offTag(lots.map((x) => x.office)) + '\n— ' + by(r.out_by) + ', hub desk';
}
function cartText(r, lots) {
  lots.forEach((x) => seeParty(x.consignor, x.party));
  return '✅ *Carted at ' + t(r.carting_point, 40) + '* · ' + r.vehicle_no + ' · ' + tm(r.carted_at) + (/^Auto/.test(r.carted_by) ? ' (GPS)' : '') + '\n' + lots.map((x) => '• ' + t(x.lr_no, 30) + ' ×' + (x.pkgs_here || x.pkgs || '—')).join('\n') + offTag(lots.map((x) => x.office));
}
function intText(x) {
  seeParty(x.consignor, x.party);
  return '📋 *' + t(x.lr_no, 30) + '* ×' + (x.pkgs_here || x.pkgs || '—') + ' → *' + t(x.carting_point, 40) + '*' + (x.cha_person ? ' · CHA ' + t(x.cha_person, 30) + (x.cha_mobile ? ' ' + x.cha_mobile : '') : '') + (x.cutoff_at ? ' · cut-off ' + tm(x.cutoff_at) : '') +
    '\nCHA demand received — local vehicle being planned.' + offTag([x.office]) + '\n— ' + by(x.intimated_by) + ', hub desk';
}
function chaText(x) {
  seeParty(x.consignor, x.party);
  const s = String(x.cha_status || ''), on = x.cha_demand_on ? U.fmt(U.date(x.cha_demand_on), 'd/m') : '';
  const line = s === CHA.DEMAND ? 'CHA demand on *' + on + '*' : s === CHA.DELIVERED ? 'Already delivered' + (on ? ' on *' + on + '*' : '') : s === CHA.NODEM ? 'Informed CHA' + (x.cha_person ? ' ' + t(x.cha_person, 30) : '') + ' — *no demand yet*'
    : s === CHA.NEEDCHA ? '*CHA name / number please* — not with us' : s === CHA.WRONGLR ? '*LR no. wrong* — please check and send the correct LR' : s;
  const ico = s === CHA.NEEDCHA || s === CHA.WRONGLR ? '❓' : s === CHA.DELIVERED ? '✅' : 'ℹ️';
  return ico + ' *' + t(x.lr_no, 30) + '* ×' + (x.pkgs_here || x.pkgs || '—') + (x.consignor || x.party ? ' — ' + t(x.consignor || x.party, 26) : '') + '\n' + line + offTag([x.office]) + '\n— ' + by(x.cha_status_by) + ', hub desk';
}
function dmgText(r) {
  seeParty(r.consignor);
  const ph = String(r.photos || '').split(/\s*[,\n]\s*/).filter(Boolean);
  return '⚠️ *' + (r.vehicle_no || '—') + ' — ' + t(r.type || 'damage', 20) + '* at Dronagiri hub · ' + (r.qty ? r.qty + ' ' + (r.unit || '') + ' · ' : '') + t(r.lr_cn, 60) + (r.consignor ? ' · ' + t(r.consignor, 28) : '') +
    (r.what_happened ? '\n' + t(r.what_happened, 160) : '') + (ph.length ? '\nPhoto: ' + ph.slice(0, 3).join(' ') : '') + offTag([r.booking_office]) + '\n— ' + by(r.by_name) + ', ' + tm(r.at) + ' (hub desk)';
}
/** the twice-a-day list: trucks still pending at the hub + godown stock per branch (negative MIS — only what is open) */
async function listText(now) {
  const tr = await D.all("SELECT vehicle_no, status, decision, booking_office, hub_in_at, hold_reason, hold_until, km_to_hub, cn_count FROM jnpt_trips WHERE status IN ('At hub – decision due','Held at hub','Out for delivery') ORDER BY hub_in_at");
  const lots = await D.all("SELECT office, status, pkgs, pkgs_here, arrived_at, cha_status, cha_demand_on FROM jnpt_lots WHERE status NOT IN ('Carted','Closed')");
  const days = (ts) => (ts ? Math.floor((now - U.date(ts)) / 86400) : 0), dd = (n) => (n >= 1 ? n + ' d' : 'today') + (n >= 2 ? ' ⚠️' : '');
  const at = tr.filter((r) => r.status !== 'Out for delivery'), out = tr.filter((r) => r.status === 'Out for delivery');
  let s = '*' + U.fmt(now, 'd.m.Y g:i A') + ' · Dronagiri hub · pending vehicles — ' + at.length + '*';
  s += at.length ? '\n' + at.map((r) => '• ' + r.vehicle_no + ' · ' + t(r.booking_office, 20) + ' · ' + (r.cn_count || '') + ' LR · reached ' + (r.hub_in_at ? U.fmt(U.date(r.hub_in_at), 'd/m') : '—') + ' · ' + dd(days(r.hub_in_at)) + ' · ' + (r.status === 'Held at hub' ? 'held: ' + t(r.hold_reason, 40) : 'decision due')).join('\n') : '\nNone. 👍';
  if (out.length) s += '\n\n*Out for delivery on the line truck — ' + out.length + '*\n' + out.map((r) => '• ' + r.vehicle_no + ' · ' + t(r.booking_office, 20) + ' · ' + t(r.decision, 20)).join('\n');
  const grp = {}; lots.forEach((x) => { const k = t(x.office, 24) || '—'; const o = grp[k] = grp[k] || { n: 0, p: 0, old: 0, nod: 0, dem: 0, wait: 0, plan: 0 }; o.n++; o.p += Number(x.pkgs_here) || Number(x.pkgs) || 0; o.old = Math.max(o.old, days(x.arrived_at));
    if (x.status === 'Waiting for intimation') { if (x.cha_status === CHA.DEMAND) o.dem++; else if (x.cha_status === CHA.NODEM) o.nod++; else o.wait++; } else o.plan++; });
  const ks = Object.keys(grp).sort((a, b) => grp[b].old - grp[a].old || grp[b].n - grp[a].n);
  if (ks.length) s += '\n\n*Godown stock by branch — ' + lots.length + ' LR*\n' + ks.map((k) => { const o = grp[k]; return '• ' + k + ' · ' + o.n + ' LR · ' + o.p + ' pkgs · oldest ' + dd(o.old) + ' · ' + [o.wait ? o.wait + ' awaiting CHA' : '', o.nod ? o.nod + ' no demand' : '', o.dem ? o.dem + ' demand dated' : '', o.plan ? o.plan + ' planned / out' : ''].filter(Boolean).join(', '); }).join('\n');
  s += offTag(at.map((r) => r.booking_office).concat(out.map((r) => r.booking_office), ks));   // r22: each branch with something pending is tagged once
  return s + '\n\n(BRL hub desk · each LR\'s next step is posted here as it is tapped)';
}

/* ---- r20 · the same post also goes to each booking branch on WhatsApp (branch manager + branch number) ----
   Numbers: Booking Contacts column D "WhatsApp mobile" — put every number for that office there, comma separated
   (e.g. "9811xxxxxx, branch 9594xxxxxx"). One WhatsApp per branch per robot run (all its updates of that run together),
   so a branch is not hit by 10 separate pings. Switch: Hub Setup "JNPT branch WhatsApp copy (OFF / DRAFT / SEND)" (DRAFT at
   install → only Robot log "WA branch JNPT"). Same hours as the group. Offices with no number are listed once a day in the log. */
const offKey = (s) => String(s || '').split(/\s*\/\s*/)[0].trim().toUpperCase();
const bMode = () => String(cfgv('JNPT branch WhatsApp copy (OFF / DRAFT / SEND)', 'DRAFT')).trim().toUpperCase();
function branchMobs(off) {
  const b = (Mst.get().book || {})[U.key(off)]; if (!b) return [];
  return U.uniq((String(b.mobiles || b.mobile || '').match(/\d[\d\s-]{8,}\d/g) || []).map((x) => x.replace(/\D/g, '').slice(-10)).filter((x) => x.length === 10));
}
async function branchCopy(perOff, now) {
  const mode = bMode(); if (mode === 'OFF') return;
  const WA = require('./whatsapp'), miss = [];
  for (const off of Object.keys(perOff)) {
    const mobs = branchMobs(off); if (!mobs.length) { miss.push(off); continue; }
    const txt = (tag() ? tag() + '\n' : '') + '*' + off + ' branch · JNPT hub update* (also in BEST Export group)\n\n' + perOff[off].join('\n\n———\n\n');
    for (const m of mobs) {
      if (mode !== 'SEND') { await D.log('WA branch JNPT', 'draft → ' + off + ' ' + m + ' · ' + txt.replace(/\s+/g, ' ').slice(0, 300), 0, 'draft'); continue; }
      const ok = await WA.waSendText(m, txt.slice(0, 3800), 'JNPT branch copy ' + off);
      await D.log('WA branch JNPT', (ok ? 'sent' : 'FAILED') + ' → ' + off + ' ' + m + ' · ' + perOff[off].length + ' update(s)', 0, ok ? 'ok' : 'failed');
    }
  }
  if (miss.length) { const k = 'JNPT_WAB_MISS_' + U.ymd(now), had = await D.kvJson(k, []) || [], add = miss.filter((x) => !had.includes(x));
    if (add.length) { await D.kvSet(k, JSON.stringify(had.concat(add))); await D.log('WA branch JNPT', 'no WhatsApp number in Booking Contacts (col D) for: ' + add.join(', '), 0, 'warn'); } }
}

/* ------------------------------------------------------------------------------------------------ tick */
async function tick(c) {
  if (/^n/i.test(cfgv('JNPT group posts (Y/N)', 'Y'))) return;
  await ensureCols(); const now = c.now; let seen = await D.kvJson('JNPT_WAG_SEEN', null); const first = !seen; seen = seen || {};
  const g = await gid(); if (!g) return;
  const inWin = window_(now), maxOld = cfgn('JNPT group: post taps up to (hours old)', 3) * 3600, look = now - 36 * 3600, items = [];
  const add = (k, at, text, why, offs) => { if (seen[k]) return; seen[k] = now; if (!first && now - (U.date(at) || now) <= maxOld) items.push({ text, why, offs: offs || [] }); };
  if (!inWin && !first) return;   // outside hours nothing is marked seen, so a tap at 7:50 PM … 8:00 AM is still judged by its age when the window opens
  // ARR · truck decisions
  for (const r of await D.all('SELECT row_key, vehicle_no, decision, decided_at, decided_by, hold_reason, hold_until, booking_office, lr_json FROM jnpt_trips WHERE decided_at > FROM_UNIXTIME(?) AND decision <> \'\'', [look])) {
    let lrs = []; try { lrs = JSON.parse(r.lr_json || '[]') || []; } catch (e) { /* skip */ }
    add('ARR|' + r.row_key + '|' + r.decision + '|' + U.date(r.decided_at), r.decided_at, () => arrText(r, lrs), 'arrived ' + r.vehicle_no, lrs.map((x) => x.office).concat([r.booking_office]));
  }
  // INT / CHA · godown LR updates
  for (const x of await D.all('SELECT lr_no, office, consignor, party, pkgs, pkgs_here, carting_point, cha_person, cha_mobile, cutoff_at, intimated_at, intimated_by, cha_status, cha_status_at, cha_status_by, cha_demand_on FROM jnpt_lots WHERE intimated_at > FROM_UNIXTIME(?) OR cha_status_at > FROM_UNIXTIME(?)', [look, look])) {
    if (x.intimated_at && U.date(x.intimated_at) > look) add('INT|' + x.lr_no + '|' + U.date(x.intimated_at), x.intimated_at, () => intText(x), 'intimated ' + x.lr_no, [x.office]);
    if (x.cha_status_at && U.date(x.cha_status_at) > look) add('CHA|' + x.lr_no + '|' + U.date(x.cha_status_at), x.cha_status_at, () => chaText(x), 'CHA ' + x.lr_no, [x.office]);
  }
  // OUT / CART · local lorry runs
  const runs = await D.all('SELECT run_no, vehicle_no, driver, driver_mobile, carting_point, cha_person, cha_mobile, seal_no, out_at, out_by, carted_at, carted_by FROM jnpt_runs WHERE out_at > FROM_UNIXTIME(?) OR carted_at > FROM_UNIXTIME(?)', [look, look]);
  const lotsOf = async (run) => D.all('SELECT lr_no, office, consignor, party, pkgs, pkgs_here FROM jnpt_lots WHERE run_no = ? ORDER BY lr_no', [run]);
  for (const r of runs) {
    if (r.out_at && U.date(r.out_at) > look && !seen['OUT|' + r.run_no]) { const L = await lotsOf(r.run_no); add('OUT|' + r.run_no, r.out_at, () => outText(r, L), 'out ' + r.vehicle_no, L.map((x) => x.office)); }
    if (r.carted_at && U.date(r.carted_at) > look && !seen['CART|' + r.run_no]) { const L = await lotsOf(r.run_no); add('CART|' + r.run_no, r.carted_at, () => cartText(r, L), 'carted ' + r.vehicle_no, L.map((x) => x.office)); }
  }
  // DMG · damage reports made by JNPT doers
  const jn = W().jnptNames();
  for (const r of await D.all('SELECT id, at, by_name, vehicle_no, lr_cn, consignor, booking_office, type, qty, unit, what_happened, photos FROM damage WHERE at > FROM_UNIXTIME(?) ORDER BY id', [look])) {
    if (jn[U.key(r.by_name)]) add('DMG|' + r.id, r.at, () => dmgText(r), 'damage ' + r.vehicle_no, [r.booking_office]);
  }
  // LIST · twice a day
  const times = String(cfgv('JNPT group pending list at (HH:mm, …)', '11:30, 17:45')).split(/[,;\s]+/).filter((x) => /^\d{1,2}:\d{2}$/.test(x)).map((x) => x.padStart(5, '0'));
  const due = times.filter((x) => U.hm(now) >= x).pop();
  if (due) { const k = 'LIST|' + U.ymd(now) + '|' + due; if (!seen[k]) { seen[k] = now; if (!first && inWin) items.push({ text: () => listText(now), why: 'pending list ' + due }); } }
  let n = 0;
  const perOff = {};
  const TG = require('./watag');
  for (const it of items.slice(0, cfgn('JNPT group: most posts per run', 15))) {
    OFFS = []; PARTIES = []; let txt = await it.text(), men = [];
    if (txt.includes(TAGMARK)) {
      const tg = await TG.build(OFFS, PARTIES, g, phone()); men = tg.mentions;
      const plain = '\n' + U.uniq(OFFS || []).map((x) => '@' + x).join(' ') + ' office';   // switch off / nobody found → the old text line
      txt = txt.split(TAGMARK).join('').replace(/(\n— [^\n]*)?$/, (m) => (tg.line ? '\n' + tg.line : plain) + m);
    }
    await post(g, txt, it.why, men); n++;
    U.uniq((it.offs || []).map(offKey).filter(Boolean)).forEach((o) => { (perOff[o] = perOff[o] || []).push(txt); }); }
  if (Object.keys(perOff).length) await branchCopy(perOff, now);
  Object.keys(seen).forEach((k) => { if (now - seen[k] > 4 * 86400) delete seen[k]; });
  await D.kvSet('JNPT_WAG_SEEN', JSON.stringify(seen));
  if (first) c.note.push('WA group JNPT: baseline (' + Object.keys(seen).length + ' old taps not posted)'); else if (n) c.note.push('WA group JNPT: ' + n + ' post' + (n > 1 ? 's' : '') + (live() ? '' : ' (draft)'));
}

/** node cli.js jnptgroup [find|send]  (find = look the group up again on every Maytapi phone) → shows the group found, the switch, and the pending list (send = post the list now) */
async function preview(arg) {
  await ensureCols(); if (arg === 'find') await D.kvSet('JNPT_WAG_GID', 'null');
  const g = await gid(), out = ['Group: ' + (g || 'NOT FOUND — check "JNPT WhatsApp group name" / that the Maytapi phone is in the group') + ' · posts: ' + (live() ? 'SEND' : 'DRAFT (Hub Setup "JNPT group posts (DRAFT / SEND)")') + ' · phone ' + (phone() || '—')];
  const txt = await listText(U.now()); out.push('', txt);
  if (arg === 'send' && g) out.push('', '→ ' + (await post(g, txt, 'manual list')));
  const last = await D.all('SELECT at, what FROM robot_log WHERE job = ? ORDER BY id DESC LIMIT 12', [TAG]).catch(() => []);
  if (last.length) { out.push('', 'Last posts / drafts (newest first):'); last.forEach((r) => out.push('— ' + U.f(r.at) + ' · ' + String(r.what || '').slice(0, 1500))); }
  return out.join('\n');
}
module.exports = { CHA, tick, listText, preview };
