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

/** called every tick (outside the lock) */
async function tick(c) {
  if (!KEY()) return;
  const j = await p2p('/api/hub/own-pods', { drivers: await drivers() });
  if (!j || !j.ok) throw new Error('P2P own-pods: ' + ((j && j.error) || 'no answer'));
  await D.kvSet('RH_P2P_PODS', JSON.stringify({ at: U.f(U.now()), rows: j.rows || [] }));
  c.note.push('P2P own PODs ' + (j.rows || []).length);
  // daily reminder in the North delivery group
  const at = String(cfgv('Rewari group POD list at (HH:mm)', '10:30')), d0 = U.ymd(c.now);
  if (U.hm(c.now) >= at && (await D.kvGet('RH_P2P_PODLIST', '')) !== d0 && U.fmt(c.now, 'N') !== '7') {
    const late = (j.rows || []).filter((r) => r.status === 'POD LATE');
    if (late.length) {
      const by = {}; late.forEach((r) => { (by[r.veh] = by[r.veh] || []).push(r); });
      const lines = Object.keys(by).slice(0, 40).map((v) => { const L = by[v]; return '• ' + v + (L[0].driver ? ' (ड्राइवर ' + L[0].driver + ')' : '') + (L[0].recv ? ' · ' + L[0].recv + (L[0].recvMob ? ' ' + L[0].recvMob : '') : '') + ' — ' + L.length + ' LR · ' + L.map((r) => r.cn + ' ' + (r.to || '') + ' ' + r.days + ' दिन').slice(0, 4).join(', ') + (L[0].said ? ' · ' + String(L[0].said).slice(0, 40) : ''); });
      const t = '*' + U.fmt(c.now, 'd.m.Y') + ' · अपनी गाड़ियों का POD बाकी — ' + late.length + ' LR*\n(Procure2Pay → Hub Desk, POD टैब)\n\n' + lines.join('\n') +
        '\n\nड्राइवर से POD लेकर Rewari hub / नज़दीकी branch पर जमा कराएँ और ऐप में *POD हमारे पास* दबाएँ।';
      // the North group is posted by group.js (r9: "WhatsApp group ID · North delivery", "Group post (Y/N)"); older wagroup.js as fallback
      let r; try { r = await require('./group').post('OWNPOD', d0, t); } catch (e) { r = await require('./wagroup').post(t, 'own POD list'); }
      if (r !== 'no group') await D.kvSet('RH_P2P_PODLIST', d0);
      c.note.push('WA group own POD list ' + r);
    } else await D.kvSet('RH_P2P_PODLIST', d0);
  }
}

/* ---- desk API */
async function list() { const v = await D.kvJson('RH_P2P_PODS', null); return v || { at: '', rows: [], off: !KEY() }; }
async function act(R, p, who) {
  p = p || {}; const cns = (Array.isArray(p.cns) ? p.cns : [p.cn]).map(String).filter(Boolean).slice(0, 30);
  if (!cns.length) U.fail('Pick the LR');
  if (!['AT HUB', 'SENT', 'WILL SEND', 'NOTE'].includes(p.kind)) U.fail('Tap one of the buttons');
  if (p.kind === 'WILL SEND' && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.eta || ''))) U.fail('Pick the date');
  let n = 0, err = '';
  for (const cn of cns) {
    const j = await p2p('/api/hub/pod', { cn, kind: p.kind, eta: p.eta || '', docket: String(p.docket || '').slice(0, 60), note: String(p.note || '').slice(0, 200), where: p.where || 'Rewari hub', by: who });
    if (j && j.ok) n++; else err = (j && j.error) || 'not saved';
  }
  const v = await list(); v.rows = (v.rows || []).map((r) => (cns.includes(r.cn) ? Object.assign(r, { said: (p.kind === 'AT HUB' ? 'POD with us' : p.kind === 'WILL SEND' ? 'Will send by ' + p.eta : p.kind === 'SENT' ? 'Sent by courier' : 'Note') + ' · ' + who, eta: p.eta || r.eta }) : r));
  await D.kvSet('RH_P2P_PODS', JSON.stringify(v));
  if (!n) U.fail('P2P: ' + err);
  return 'Saved on ' + n + ' LR(s) in P2P' + (err ? ' · ' + err : '');
}

module.exports = { tick, list, act, drivers };
