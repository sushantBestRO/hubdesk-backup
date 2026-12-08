'use strict';
/* BRL Hub Desk · driver page API — no login, the token in the link is the key (20-day life) */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), H = require('../core/hub'), Al = require('../core/alerts'), W = require('../core/whatsapp'), A = require('./auth');
const { cfgv, cfgn } = Mst;
const clean = (t) => String(t || '').replace(/[^\w]/g, '');

async function drvData(R, token) {
  token = clean(token); const d = await D.one('SELECT * FROM driver_links WHERE token=?', [token]);
  if (!d || token.length < 30) U.fail('यह लिंक सही नहीं है। हब को कॉल करें।');
  if (U.now() - U.date(d.created_at) > 20 * 86400) U.fail('यह लिंक पुराना हो गया है। हब से नया लिंक माँगें।');
  const tid = d.trip_id, isLr = tid.startsWith('LR:');
  const rows = isLr ? await D.all('SELECT * FROM lrs WHERE lr_no=?', [tid.slice(3)])
    : await D.all("SELECT * FROM lrs WHERE trip_id=? AND rewari_decision NOT LIKE 'Offloaded%' AND rewari_decision NOT LIKE 'Hold%' AND optional_stop_decision NOT LIKE 'Offloaded%'", [tid]);
  return { veh: d.vehicle, lrs: rows.map((r) => ({ lr: r.lr_no, consignee: r.consignee, dest: r.destination })), hubPhone: (Mst.get().doers.SURESH || {}).mobile || '', logo: cfgv('Logo URL', A.LOGO) };
}
/** p = {unloaded: true/false, reason, voice (dataURL), photo (dataURL), lat, lng} */
async function drvSubmit(R, token, p) {
  token = clean(token); p = p || {}; const d0 = await D.one('SELECT * FROM driver_links WHERE token=?', [token]);
  if (!d0 || token.length < 30) U.fail('यह लिंक सही नहीं है।');
  if (typeof p.unloaded !== 'boolean') U.fail('पहले बताइए — माल उतरा या नहीं।');
  if (p.unloaded === false && !p.reason && !p.voice) U.fail('कारण चुनिए या आवाज़ में बताइए।');
  const now = U.now(), v = d0.vehicle, tid = d0.trip_id;
  const voice = p.voice ? A.saveFile(p.voice, 'VOICE_' + v + '_' + U.fmt(now, 'ymd-Hi')) : '', photo = p.photo ? A.saveFile(p.photo, 'ePOD_' + v + '_' + U.fmt(now, 'ymd-Hi')) : '';
  return D.lock(async () => {
    const c = await H.ctx(); await D.q('UPDATE driver_links SET last_answer_at=NOW() WHERE token=?', [token]);
    const HC = await D.Tbl.load('halts', "vehicle=? AND (card LIKE 'OPEN%' OR card LIKE 'ANSWERED%')", [U.veh(v)]);
    let k = HC.rows.length - 1;
    if (k < 0) k = HC.append({ card_id: 'D-' + U.veh(v) + '-' + U.fmt(now, 'ymdHi'), trip_id: tid, vehicle: U.veh(v), standing_since: now, card: 'OPEN', hours: 0 });
    let pos = null; try { pos = (await S.gps(Mst.get().veh))[U.veh(v)] || null; } catch (e) {}
    const km = pos ? await Al.kmToConsignee(c, tid, pos) : p.lat ? await Al.kmToConsignee(c, tid, { lat: Number(p.lat), lng: Number(p.lng), place: '', time: now }) : '';
    HC.set(k, 'driver_said', p.unloaded ? 'माल उतर गया (unloaded)' : 'अभी नहीं उतरा (not yet)'); HC.set(k, 'driver_reason', String(p.reason || ''));
    if (voice) HC.set(k, 'driver_voice', voice); if (photo) HC.set(k, 'driver_pod_photo', photo);
    HC.set(k, 'driver_at', now); HC.set(k, 'gps_km_to_consignee', km);
    if (HC.get(k, 'card') === 'ANSWERED') HC.set(k, 'card', 'OPEN');            // desk confirms the driver's answer
    const far = p.unloaded && km !== '' && km > cfgn('Driver delivered: GPS must be within (km)', 10);
    HC.set(k, 'flag', far ? 'Driver says delivered — GPS ' + km + ' km from consignee' : 'Driver answered — confirm');
    await HC.flush();
    await D.event({ at: now, hub: 'DRIVER', who: 'Driver', login: 'link', trip_id: tid, vehicle: v, action: p.unloaded ? 'Driver: unloaded' : 'Driver: not unloaded', photo, reason: String(p.reason || ''), note: voice ? 'voice ' + voice : '' });
    if (far) await Al.gpsMismatchMail(HC.get(k, 'card_id'), km);
    if (photo) {
      await Al.epodRoute(c, tid, photo, p.unloaded ? 'unloaded' : 'not unloaded');
      if (/^y/i.test(cfgv('ePOD fills O2D POD scan (Y/N)', 'N'))) R.after.push(async () => { try { await epodToO2D(tid, photo, now); } catch (e) { await D.log('ePOD', 'O2D POD write failed: ' + U.err(e), 0, 'failed'); } });
    }
    return 'ठीक है, जानकारी हब तक पहुँच गई। धन्यवाद।';
  });
}
async function epodToO2D(tid, url, at) {
  const c = await H.ctx(), L = c.lrs, isLr = String(tid).startsWith('LR:');
  for (const [desk, id] of Object.entries(S.o2dIds())) {
    if (!id) continue;
    const idx = W.drvIdx(L, tid).filter((i) => L.get(i, 'o2d') === desk && (isLr || !/^offloaded/i.test(L.get(i, 'rewari_decision')))); if (!idx.length) continue;
    const O = await S.O2DSheet.open(id);
    idx.forEach((i) => { const r = O.at[U.key(L.get(i, 'lr_no'))]; if (r === undefined || String(O.get(r, S.O2D.POD_LINK)).trim()) return; O.set(r, S.O2D.POD_LINK, url); O.set(r, S.O2D.POD_AT, at); });
    await O.flush();
  }
}
module.exports = { drvData, drvSubmit };
