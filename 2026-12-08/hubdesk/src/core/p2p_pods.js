'use strict';
/* BRL Hub Desk · r24 · OWN-VEHICLE PODs from Procure2Pay (2 Dec 2026, Director: "If it is an own vehicle, follow up with the
   driver and the branch where it was delivered — closest branch or the Rewari hub (Suresh). All own vehicle PODs should show in
   the Rewari Hub Desk app also, with a reminder. Connect P2P and the Hub Desk.")

   Every robot tick: POST <p2p>/api/hub/own-pods with our driver mobiles (latest trip per truck, else Vehicle Master) → the list of
   own-truck LRs whose POD has not reached billing. Kept in kv RH_P2P_PODS for the desk (tab "POD (own)").
   Desk taps (POD with us · driver will send by · sent by courier · note) go straight back to P2P (/api/hub/pod), so the
   billing desk sees them and stops chasing.
   Reminder: once a day at Hub Setup "Rewari group POD list at (HH:mm)" (default 10:30) the late ones go to the North delivery
   group (same switch / DRAFT mode as the 10:00 unloading list).
   Key: config.js p2p_key, or the file .p2p_key in the project folder (written by deploy_r24.sh). URL: config p2p_url.
   RJ: one owner per step, chased where he works (BMP W14); the driver's promise is the next planned date (BMP W8). */
const fs = require('fs'), path = require('path');
const cfg = require('../config'), U = require('../util'), D = require('../db'), Mst = require('../masters');
const { cfgv } = Mst;

const URL0 = () => String(cfg.p2p_url || 'https://p2p.bestroadways.com/procure2pay/desk').replace(/\/$/, '');
const KEY = () => { if (cfg.p2p_key) return cfg.p2p_key; try { return fs.readFileSync(path.join(__dirname, '..', '..', '.p2p_key'), 'utf8').trim(); } catch (e) { return ''; } };
const vk = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function p2p(p, body) {
  const r = await fetch(URL0() + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': KEY() }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  if (r.status === 401) throw new Error('P2P refused the key');
  return r.json();
}

async function drivers() {
  const out = {};
  for (const [v, m] of Object.entries(Mst.get().veh || {})) if (m && m.driverMobile) out[vk(v)] = m.driverMobile;
  const rows = await D.all("SELECT vehicle_no, driver_mobile FROM trips WHERE driver_mobile <> '' ORDER BY id DESC LIMIT 4000");
  const seen = {}; for (const r of rows) { const k = vk(r.vehicle_no); if (!seen[k]) { seen[k] = 1; out[k] = r.driver_mobile; } }   // the latest trip wins
  return out;
}

/* 7 Dec 2026 (Director): "Give Suresh and Ajay an option to update when the POD will be given, attach the soft copy on the app,
   and the date by which the hard copy will be received — if not received on that date, notify again."
   - every "where is the POD" answer now carries the PROMISE: the date the hard copy will reach billing (P2P broker_eta).
   - promise date passed and the LR still waiting for its POD -> "वादा टूटा" on top of the group post, in the personal nudge,
     and P2P's escalation mail (Director + Shiva) the next morning (podfu.escalate).
   - not told for a full day -> personal WhatsApp to the Rewari hub doers and to the delivery branch number, once a day.
   - LRs delivered on the Mumbai side are not the North group's: they stay with the POD desk (Anmol) on P2P.
   RJ: planned (promise) vs actual (POD at billing) — BMP W8; one owner per step, chased where he works — W14;
   only what is broken or not told — negative MIS, W26. */
const DEF_SKIP = 'ANDHERI|MUMBAI|DRONAGIRI|JNPT|NHAVA|SHEVA|KALAMBOLI|TALOJA|PANVEL|URAN|BHIWANDI|THANE|VASHI|NAVI MUMBAI|TURBHE|KHOPOLI|PATALGANGA|RASAYANI|KOPROLI|PAGOTE';
function skipRx() { try { return new RegExp(String(cfgv('Rewari POD skip destinations (regex)', '') || DEF_SKIP), 'i'); } catch (e) { return new RegExp(DEF_SKIP, 'i'); } }
const today = (ts) => U.fmt(ts || U.now(), 'Y-m-d');
const dm = (d) => (d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) : '');
/** rows as the desk / post need them: skip = Mumbai-side delivery; broken = promise date passed, POD still not at billing */
function mark(rows, t) {
  const rx = skipRx();
  return (rows || []).map((r) => Object.assign({}, r, { skip: rx.test(String(r.to || '') + ' ' + String(r.recv || '')), broken: !!(r.eta && r.eta < t) }));
}
const live = () => String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase() === 'SEND';
const link = () => String(cfgv('Rewari POD update link', '') || (String(cfg.public_url || 'https://bestroadways.com/hub').replace(/\/+$/, '') + '/#pod'));
const erp = (r) => (r.soft ? 'soft ✓ ' + dm(r.soft) + ', hard बाकी' : r.softApp ? 'soft app पर ✓ ' + dm(r.softApp) + ', hard बाकी' : 'ना soft ना hard');
const saidLine = (r) => (r.broken ? '🔴 वादा टूटा — hard copy ' + dm(r.eta) + ' तक billing में आनी थी, नहीं आई · ' + String(r.said || '').slice(0, 70)
  : r.said ? '✅ ' + String(r.said).slice(0, 90) + (r.eta ? ' · hard copy ' + dm(r.eta) + ' तक' : ' · ⚠️ तारीख नहीं दी')
  : '❓ POD कहाँ है, अभी तक नहीं बताया');

/** the daily group post: promise broken on top, then not told, then told (with the promise date) */
function postText(rows, now) {
  const late = rows.filter((r) => !r.skip && (r.status === 'POD LATE' || r.broken));
  const grp = (L) => { const by = {}; L.forEach((r) => { (by[r.veh] = by[r.veh] || []).push(r); });
    return Object.keys(by).sort((a, b) => Math.max(...by[b].map((r) => +r.days || 0)) - Math.max(...by[a].map((r) => +r.days || 0))).slice(0, 30).map((v) => { const L2 = by[v];
      return '• *' + v + '*' + (L2[0].driver ? ' (ड्राइवर ' + L2[0].driver + ')' : '') + (L2[0].recv ? ' · ' + L2[0].recv + (L2[0].recvMob ? ' ' + L2[0].recvMob : '') : '') + '\n' +
        L2.slice(0, 6).map((r) => '   ◦ ' + r.cn + ' · ' + String(r.party || 'party?').slice(0, 40) + ' · ' + (r.to || '') + ' · ' + r.days + ' दिन · ' + erp(r) + '\n      ➜ ' + saidLine(r)).join('\n') +
        (L2.length > 6 ? '\n   ◦ … +' + (L2.length - 6) + ' LR' : ''); }).join('\n'); };
  const B = late.filter((r) => r.broken), N = late.filter((r) => !r.broken && !r.said), T = late.filter((r) => !r.broken && r.said);
  const sec = (h, L) => (L.length ? '\n\n*' + h + ' — ' + L.length + '*\n' + grp(L) : '');
  const text = '*' + U.fmt(now, 'd.m.Y') + ' · अपनी गाड़ियों का POD बाकी — ' + late.length + ' LR*\n' +
    '👉 यहाँ अपडेट करें: ' + link() + '\n' +
    'वादा टूटा: ' + B.length + ' · नहीं बताया: ' + N.length + ' · बताया: ' + T.length +
    sec('🔴 वादा टूटा (hard copy तारीख तक नहीं आई)', B) + sec('❓ नहीं बताया', N) + sec('✅ बताया', T) +
    '\n\nहर LR पर app में बताएँ: POD कहाँ है + *hard copy billing में किस तारीख तक पहुँचेगी* · soft copy की फोटो / PDF 📎 से लगाएँ।' +
    ' तारीख निकल गई और hard copy नहीं आई तो अगले दिन फिर याद दिलाया जाएगा और Director / Shiva को escalation जाएगी।';
  return { text, late, B, N, T };
}

/** called every tick (outside the lock) */
async function tick(c) {
  if (!KEY()) return;
  const j = await p2p('/api/hub/own-pods', { drivers: await drivers() });
  if (!j || !j.ok) throw new Error('P2P own-pods: ' + ((j && j.error) || 'no answer'));
  await D.kvSet('RH_P2P_PODS', JSON.stringify({ at: U.f(U.now()), rows: j.rows || [] }));
  c.note.push('P2P own PODs ' + (j.rows || []).length);
  const t = today(c.now), rows = mark(j.rows, t);
  // first day each LR showed up not told (for the "not told for a full day" nudge)
  const seen = (await D.kvJson('RH_POD_SEEN', null)) || {}, keep = {};
  rows.forEach((r) => { if (!r.said) keep[r.cn] = seen[r.cn] || t; });
  await D.kvSet('RH_POD_SEEN', JSON.stringify(keep));
  const sunday = U.fmt(c.now, 'N') === '7', d0 = U.ymd(c.now);
  // daily list in the North delivery group (Hub Setup "Rewari group POD list at (HH:mm)", default 10:30)
  const at = String(cfgv('Rewari group POD list at (HH:mm)', '10:30'));
  if (U.hm(c.now) >= at && (await D.kvGet('RH_P2P_PODLIST', '')) !== d0 && !sunday) {
    const P = postText(rows, c.now);
    if (P.late.length) {
      // r22 tags: the delivery branch's contact and the party's KAM / RM, for the LRs that are broken or not told
      const who = P.B.concat(P.N).map((r) => ({ booking_office: r.recv || r.to || '', billing_party: r.party || '', consignor: '', consignee: '' }));
      let r; try { r = await require('./group').post('OWNPOD', d0, P.text, [], who.length ? who : null); } catch (e) { r = await require('./wagroup').post(P.text, 'own POD list'); }
      if (r !== 'no group') await D.kvSet('RH_P2P_PODLIST', d0);
      c.note.push('WA group own POD list ' + r + ' (broken ' + P.B.length + ', not told ' + P.N.length + ')');
    } else await D.kvSet('RH_P2P_PODLIST', d0);
  }
  // personal nudge (Hub Setup "Rewari POD nudge at (HH:mm)", default 16:00): promise broken + not told since yesterday or earlier
  const nat = String(cfgv('Rewari POD nudge at (HH:mm)', '16:00'));
  if (U.hm(c.now) >= nat && (await D.kvGet('RH_POD_NUDGE', '')) !== d0 && !sunday) {
    await D.kvSet('RH_POD_NUDGE', d0);
    c.note.push('POD nudge ' + (await nudge(rows, keep, t)));
  }
}

/** one WhatsApp per person: Rewari hub doers get every broken / not-told LR; a delivery branch number gets only its own */
async function nudge(rows, seen, t) {
  const due = rows.filter((r) => !r.skip && (r.broken || (r.status === 'POD LATE' && ((!r.said && seen[r.cn] && seen[r.cn] < t) || (r.said && !r.eta)))));
  if (!due.length) return 'nothing due';
  const W = require('./whatsapp'), per = {};
  const add = (mob, name, r) => { const m = U.mob(mob); if (m.length !== 10) return; (per[m] = per[m] || { name, L: [] }).L.push(r); };
  const doers = Object.values(Mst.get().doers || {}).filter((d) => /REWARI/.test(d.hub || '') && d.mobile);
  due.forEach((r) => { doers.forEach((d) => add(d.mobile, d.name, r)); if (/^y/i.test(String(cfgv('Rewari POD nudge branches (Y/N)', 'Y'))) && r.recvMob) add(r.recvMob, r.recv || 'Branch', r); });
  let n = 0;
  for (const [m, o] of Object.entries(per)) {
    const L = o.L, B = L.filter((r) => r.broken);
    const text = '🔔 *POD याद दिलाना — अपनी गाड़ियाँ* · ' + L.length + ' LR\n' + (o.name ? o.name + ' जी, ' : '') + 'इन LR पर app में बताएँ: POD कहाँ है और hard copy billing में किस तारीख तक पहुँचेगी।\n\n' +
      L.slice(0, 20).map((r) => '• ' + r.cn + ' · ' + r.veh + ' · ' + String(r.party || '').slice(0, 30) + ' · ' + r.days + ' दिन\n   ' + (r.broken ? '🔴 वादा टूटा (' + dm(r.eta) + ')' : r.said ? '⚠️ hard copy की तारीख नहीं दी' : '❓ नहीं बताया')).join('\n') +
      (L.length > 20 ? '\n…+' + (L.length - 20) + ' LR' : '') + '\n\n👉 ' + link() + (B.length ? '\n\nवादा टूटे LR की escalation Director / Shiva को जा रही है।' : '') + '\n— BRL Hub Desk';
    if (!live()) { await D.log('POD nudge', 'draft → ' + m + ' · ' + L.length + ' LR', 0, 'draft'); n++; continue; }
    if (await W.waSendText(m, text, 'own POD nudge')) n++;
  }
  return (live() ? 'sent ' : 'draft ') + n + ' person(s), ' + due.length + ' LR';
}

/* ---- desk API */
async function list() {
  const v = await D.kvJson('RH_P2P_PODS', null); if (!v) return { at: '', rows: [], off: !KEY() };
  return Object.assign({}, v, { rows: mark(v.rows, today()) });
}
const KINDS = ['AT HUB', 'AT BRANCH', 'COURIER', 'MEMO', 'SOFT', 'SOFT FILE', 'WILL SEND', 'NOTE', 'SENT'];
const PROMISE = ['AT HUB', 'AT BRANCH', 'COURIER', 'MEMO', 'WILL SEND'];   // 7 Dec: these need the hard-copy date
async function act(R, p, who) {
  p = p || {}; const cns = (Array.isArray(p.cns) ? p.cns : [p.cn]).map(String).filter(Boolean).slice(0, 30);
  if (!cns.length) U.fail('Pick the LR');
  if (!KINDS.includes(p.kind)) U.fail('Choose where the POD is');
  const ymd = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) ? String(x) : '');
  const q = { kind: p.kind, where: String(p.where || '').slice(0, 60), courier: String(p.courier || '').slice(0, 40), docket: String(p.docket || '').slice(0, 40),
    date: ymd(p.date), eta: ymd(p.eta), note: String(p.note || '').slice(0, 200) };
  if (q.kind === 'SOFT FILE') {
    if (cns.length !== 1) U.fail('Soft copy: one LR at a time');
    if (!/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/.test(String(p.file || ''))) U.fail('Only a photo or a PDF');
    if (String(p.file).length > 11e6) U.fail('File too big — 8 MB at most');
    q.file = String(p.file);
  }
  const t = today(), max = U.fmt(U.now() + 30 * 86400, 'Y-m-d');
  if (PROMISE.includes(q.kind) && (!q.eta || q.eta < t || q.eta > max)) U.fail('Hard copy billing में कब तक पहुँचेगी — तारीख चुनें (आज से 30 दिन के अंदर)');
  if (q.kind === 'AT BRANCH' && !q.where) U.fail('Which branch?');
  if (q.kind === 'COURIER' && (!q.courier || !q.docket)) U.fail('Courier name and docket no. needed');
  if (q.kind === 'MEMO' && !q.docket) U.fail('Inter memo no. needed');
  let n = 0, err = '';
  for (const cn of cns) {
    const j = await p2p('/api/hub/pod', Object.assign({ cn, by: who }, q, { where: q.where || (q.kind === 'AT HUB' ? 'Rewari hub' : '') }));
    if (j && j.ok) n++; else err = (j && j.error) || 'not saved';
  }
  if (!n) U.fail('P2P: ' + err);
  // fresh rows (with the P2P wording of what was saved) so the desk and the next group post show it at once
  try { const j = await p2p('/api/hub/own-pods', { drivers: {} }); if (j && j.ok) await D.kvSet('RH_P2P_PODS', JSON.stringify({ at: U.f(U.now()), rows: j.rows || [] })); } catch (e) {}
  return (q.kind === 'SOFT FILE' ? 'Soft copy saved on ' + cns[0] : 'Saved on ' + n + ' LR(s) in P2P' + (q.eta ? ' · hard copy promise ' + dm(q.eta) : '')) + (err ? ' · ' + err : '');
}

module.exports = { tick, list, act, drivers, mark, postText, nudge };
