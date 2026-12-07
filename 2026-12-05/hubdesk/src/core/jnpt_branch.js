'use strict';
/* BRL Hub Desk · JNPT hub · DAILY BRANCH MAIL (release 7, 21 Nov 2026, Director)
   Replaces the four hand-typed Excel mails from Dronagiri (TRUCK ARRIVED AS ON…, PENDING VEHICLE AS ON…, OLD PENDING, DRONAGIRI STOCK AS ON DATE)
   that went to 35 addresses every morning. Now: ONE mail per booking branch with only its own trucks and cargo, from the hub data —
     1. Arrived at our JNPT hub (last 24 h) · 2. Pending at the hub (at hub / held / out for delivery) · 3. Stock in our godown (lots, days lying)
     · 4. Old pending (lying > N days)  — and one consolidated copy for export@ / fleet / directors (Mail Rules row J5 TO / CC; J4 = the per-branch mail, keep its TO blank).
   Branch address = Booking Contacts tab (office → mail); else <office>@bestroadways.com when Hub Setup "JNPT branch mail: guess office@ (Y/N)" is Y.
   Time: Hub Setup "JNPT branch mail at (HH:mm)" (10:30), Mon–Sat. node cli.js jnptbranch previews it (draft). */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail');
const { cfgv, cfgn } = Mst;
const esc = Ml.esc;

function officeKey(s) { return String(s || '').split(/\s*\/\s*/)[0].trim().toUpperCase(); }
function officeMail(off) {
  const M = Mst.get(), b = M.book[U.key(off)]; if (b && b.mail) return { to: b.mail, cc: b.cc || '' };
  if (/^y/i.test(cfgv('JNPT branch mail: guess office@ (Y/N)', 'Y')) && /^[A-Z][A-Z .&-]{2,}$/.test(off)) return { to: off.toLowerCase().replace(/[^a-z]/g, '') + '@bestroadways.com', cc: '' };
  return null;
}
/** gather per office: arrived[], pending[], stock[], old[] */
function gather(c, JT, L) {
  const now = c.now, day = 86400, oldD = cfgn('JNPT branch mail: old pending after (days)', 3), per = {};
  const bucket = (off) => (per[off] = per[off] || { arrived: [], pending: [], stock: [], old: [] });
  JT.live().forEach((i) => {
    const st = JT.get(i, 'status'), inAt = U.date(JT.get(i, 'hub_in_at')); let lrs = []; try { lrs = JSON.parse(JT.get(i, 'lr_json') || '[]') || []; } catch (e) { }
    const byOff = {}; lrs.forEach((x) => { (byOff[officeKey(x.office) || '—'] = byOff[officeKey(x.office) || '—'] || []).push(x); });
    Object.keys(byOff).forEach((off) => {
      const B = bucket(off), row = { veh: JT.get(i, 'vehicle_no'), lrs: byOff[off], inAt, status: st, decision: JT.get(i, 'decision'), hold: JT.get(i, 'hold_reason'), out: U.date(JT.get(i, 'hub_out_at')), place: JT.get(i, 'gps_now') };
      if (inAt && now - inAt <= day) B.arrived.push(row);
      if (/^(at hub|held|out for)/i.test(st)) B.pending.push(row);
    });
  });
  L.live().forEach((j) => {
    const st = L.get(j, 'status'); if (/^(carted|closed)/i.test(st)) return;
    const off = officeKey(L.get(j, 'office')) || '—', arr = U.date(L.get(j, 'arrived_at')), days = arr ? Math.floor((now - arr) / day) : 0;
    const row = { lr: L.get(j, 'lr_no'), cnor: L.get(j, 'consignor') || L.get(j, 'party'), cons: L.get(j, 'consignee'), pkgs: L.get(j, 'pkgs_here') || L.get(j, 'pkgs'), kg: L.get(j, 'weight_kg'), arr, days, status: st, cp: L.get(j, 'carting_point'), run: L.get(j, 'run_no') };
    bucket(off).stock.push(row); if (days >= oldD) bucket(off).old.push(row);
  });
  return per;
}
function body(off, B, now, consolidated) {
  const f = (t) => (t ? U.f(t) : '—'), lrList = (r) => r.lrs.map((x) => esc(x.lr)).join(', '), V = (r) => esc(r.veh) + (consolidated && r.off ? '<br><small>' + esc(r.off) + '</small>' : ''), LRn = (r) => esc(r.lr) + (consolidated && r.off ? ' <small>(' + esc(r.off) + ')</small>' : '');
  let b = Ml.p('Dear team,') + Ml.p((consolidated ? 'All branches — ' : esc(off) + ' branch — ') + 'your trucks and cargo at our JNPT / Dronagiri hub as on ' + U.fmt(now, 'd.m.Y, g:i A') + '. This mail is written by the hub app from GPS and the desk taps; nobody typed it.');
  b += Ml.h('1 · Arrived at the hub in the last 24 h · ' + B.arrived.length);
  b += B.arrived.length ? Ml.table(['Vehicle', 'LRs', 'Reached', 'Decision'], B.arrived.map((r) => [V(r), lrList(r) + ' · ' + r.lrs.reduce((s, x) => s + (Number(x.pkgs) || 0), 0) + ' pkgs', f(r.inAt), esc(r.decision || (/^coming/i.test(r.status) ? '' : 'awaiting desk'))])) : Ml.small('None.');
  b += Ml.h('2 · Pending at the hub · ' + B.pending.length);
  b += B.pending.length ? Ml.table(['Vehicle', 'LRs', 'Since', 'Status'], B.pending.map((r) => [V(r), lrList(r), f(r.inAt), esc(r.status + (r.hold ? ' · ' + r.hold : '') + (r.out ? ' · left ' + U.f(r.out) : ''))])) : Ml.small('None.');
  b += Ml.h('3 · Stock in our godown · ' + B.stock.length + ' LR · ' + B.stock.reduce((s, r) => s + (Number(r.pkgs) || 0), 0) + ' pkgs');
  b += B.stock.length ? Ml.table(['LR', 'Shipper · CHA', 'Pkgs', 'In godown', 'Days', 'Status'], B.stock.sort((x, y) => y.days - x.days).map((r) => [LRn(r), esc(r.cnor) + (r.cons ? ' · ' + esc(r.cons) : ''), esc(r.pkgs || '—'), f(r.arr), r.days >= 3 ? Ml.red(r.days) : String(r.days), esc(r.status + (r.cp ? ' → ' + r.cp : '') + (r.run ? ' · ' + r.run : ''))])) : Ml.small('Nothing lying.');
  if (B.old.length) b += Ml.h('4 · Old pending — lying ' + cfgn('JNPT branch mail: old pending after (days)', 3) + '+ days · ' + B.old.length) + Ml.p('Please get the CHA / shipper to give the carting plan for these: ' + B.old.map((r) => '<b>' + esc(r.lr) + '</b> (' + r.days + ' d, ' + esc(r.cnor) + ')').join(', ') + '.');
  return b + Ml.pageLink('Open the JNPT hub desk');
}
/** every tick: at the set time, one mail per branch + one consolidated */
async function tick(c, JT, L, force) {
  const now = c.now, at = String(cfgv('JNPT branch mail at (HH:mm)', '10:30')), today = U.ymd(now);
  if (!force) { if (U.hm(now) < at || U.fmt(now, 'N') == 7) return; if ((await D.kvGet('RH_J4', '')) === today) return; }
  const per = gather(c, JT, L), offices = Object.keys(per).filter((o) => o !== '—' && (per[o].arrived.length || per[o].pending.length || per[o].stock.length)).sort();
  const out = [];
  for (const off of offices) {
    const m = officeMail(off); if (!m) { out.push(off + ': no mail id (Booking Contacts)'); continue; }
    const B = per[off];
    const res = await Ml.send('J4', { to: m.to, cc: m.cc, subject: 'JNPT hub – ' + off + ' – ' + B.arrived.length + ' arrived, ' + B.pending.length + ' pending, ' + B.stock.length + ' LR in godown – ' + U.fmt(now, 'd.m.Y'), kicker: 'JNPT HUB · ' + U.day(now), title: 'YOUR TRUCKS AT JNPT', titleRed: off, body: body(off, B, now, false), suffix: 'BRL JNPT Hub',
      glossary: 'Arrived = GPS inside our Dronagiri hub circle or desk check-in. Decision = what the hub desk tapped (Unloaded here / Direct delivery / Part unloaded / Hold). Stock = LRs lying in our godown waiting for the CHA carting plan.' });
    out.push(off + ' ' + res);
  }
  // consolidated copy (Mail Rules J5 TO / CC): everything, grouped by branch
  const all = { arrived: [], pending: [], stock: [], old: [] }; offices.forEach((o) => { ['arrived', 'pending', 'stock', 'old'].forEach((k) => { per[o][k].forEach((r) => all[k].push(Object.assign({ off: o }, r))); }); });
  if (offices.length) { const res = await Ml.send('J5', { subject: 'JNPT hub – all branches – ' + all.arrived.length + ' arrived, ' + all.pending.length + ' pending, ' + all.stock.length + ' LR in godown – ' + U.fmt(now, 'd.m.Y'), kicker: 'JNPT HUB · ' + U.day(now), title: 'TRUCKS & STOCK AT JNPT', titleRed: 'ALL BRANCHES', body: body('ALL', all, now, true) + Ml.small('Branches mailed individually: ' + offices.join(', ')), suffix: 'BRL JNPT Hub' }); out.push('ALL ' + res); }
  if (!force) await D.kvSet('RH_J4', today);
  c.note.push('J4 branch mail ' + out.length);
  return out.join(' · ');
}
module.exports = { tick, gather, officeMail };
