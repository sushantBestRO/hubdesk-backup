'use strict';
/* BRL Hub Desk · PERFIOS (was 58f): FASTag fallback when GPS is stale + e-way bill validity / Part B check.
   Switches itself on when config perfios_headers is filled (IT adds the keys; nobody else types them). */
const U = require('../util'), D = require('../db'), G = require('../google'), Mst = require('../masters'), Ml = require('../mail'), H = require('./hub'), cfg = require('../config');
const { cfgv, cfgn, hub: hubOf } = Mst;
const FASTAG = 'https://hub.perfios.ai/ssp/kyc/api/v3/fastag-status';

function headers() {
  const h = cfg.perfios_headers || {}; if (!Object.keys(h).length) return null;
  const o = { 'Content-Type': 'application/json' }; Object.keys(h).forEach((k) => { if (k.toLowerCase() !== 'content-type') o[k] = h[k]; }); return o;
}
async function fastag(c) {
  if (/^n/i.test(cfgv('FASTag look-ups (Y/N)', 'Y')) || !headers()) return;
  const T = c.trips, now = c.now, freshH = cfgn('GPS fresh within (hours)', 6), everyM = cfgn('FASTag look-up every (minutes)', 60), maxRun = cfgn('FASTag look-ups per run', 10);
  const north = cfgn('FASTag: past Rewari if toll north of latitude', 28.30), rew = hubOf(c.hubs, 'REWARI');
  const ws = String(cfgv('FASTag: past Rewari toll words', 'MANESAR, KHERKI, GURUGRAM, GURGAON, DELHI, MURTHAL, SONIPAT, PANIPAT, KARNAL, AMBALA')).toUpperCase().split(/\s*,\s*/).filter(Boolean);
  let calls = 0, used = 0; const skips = [];
  for (let ti = 0; ti < T.rows.length; ti++) {
    const r = T.rows[ti];
    if (/closed/i.test(r.trip_status) || /departed|released|return/i.test(r.vehicle_closing_status)) continue;
    const v = U.veh(r.vehicle_no); if (!v) continue;
    const pos = c.gps[v], gpsT = (pos && pos.time) || 0, stale = !gpsT || now - gpsT > freshH * 3600;
    let cc = await D.kvJson('RHF_' + v);
    if (stale && (!cc || now - cc.at > everyM * 60) && calls < maxRun) {
      calls++; const fr = await lookup(v);
      cc = { at: now, err: fr.err || '', hits: (fr.hits || []).slice(0, 8).map((x) => ({ p: x.place, t: x.time, x: x.exact ? 1 : 0, lat: x.lat, lng: x.lng })) };
      await D.kvSet('RHF_' + v, JSON.stringify(cc));
    }
    if (!cc || !cc.hits || !cc.hits.length || now - cc.at > 24 * 3600) continue;
    const first = U.date(r.first_cn_at), fDay = first ? U.ymd(first) : '';   // only crossings of THIS trip
    const hits = cc.hits.filter((x) => !first || (x.x ? x.t >= first : U.ymd(x.t) > fDay)); if (!hits.length) continue;
    const top = hits[0];
    if (top.t > gpsT) {                                           // toll is newer than the GPS → it is "where the truck is"
      used++; const place = 'Toll · ' + top.p + (top.x ? '' : ' (date only)'), lat = top.lat == null ? '' : top.lat, lng = top.lng == null ? '' : top.lng;
      T.set(ti, 'now_at_gps', place); T.set(ti, 'gps_time', top.t); T.set(ti, 'gps_source', 'FASTag');
      c.gps[v] = { lat, lng, place, time: top.t, src: 'FASTag' };
      if (lat !== '' && rew && rew.lat !== '') { const k = Math.round(U.km(lat, lng, rew.lat, rew.lng)), mn = T.get(ti, 'closest_to_rewari_km'); T.set(ti, 'km_to_rewari', k); if (mn === '' || k < Number(mn)) T.set(ti, 'closest_to_rewari_km', k); }
    }
    const st = H.stops(T, ti);                                    // skipped-Rewari proof: a toll past Rewari, no Rewari check-in
    if (T.get(ti, 'rewari_in_at') || (st.REWARI && st.REWARI.in) || /skipped rewari/i.test(T.get(ti, 'flag'))) continue;
    const past = hits.find((x) => (x.lat != null && x.lat !== '' && Number(x.lat) >= north) || ws.some((w) => String(x.p).toUpperCase().includes(w)));
    if (!past) continue;
    const why = 'FASTag: crossed ' + past.p + ' on ' + U.f(past.t) + (past.x ? '' : ' (date only)') + ' — no Rewari check-in';
    T.set(ti, 'flag', 'Skipped Rewari · ' + why);
    skips.push([Ml.esc(v), Ml.esc(r.trip_id), Ml.esc(past.p) + ' · ' + U.f(past.t), Ml.esc(why), Ml.esc(r.desk_o2d)]);
  }
  if (calls || used || skips.length) c.note.push('FASTag ' + calls + ' look-ups, ' + used + ' trucks placed' + (skips.length ? ', ' + skips.length + ' skipped Rewari' : ''));
  if (skips.length) {
    const n = skips.length;
    await Ml.send('R2', { key: 'FT' + skips.map((s) => s[1]).join(','), subject: 'ALERT – own vehicle crossed toll past Rewari without check-in – ' + skips.map((s) => s[0]).join(', '),
      kicker: 'REWARI HUB · EXCEPTION · ' + U.day(), title: 'SKIPPED REWARI', titleRed: n + ' VEHICLE' + (n > 1 ? 'S' : '') + ' PAST REWARI',
      body: Ml.p('Dear team,') + Ml.p('Every own vehicle from Dronagiri must report at our Rewari hub before delivery. The FASTag record shows these vehicles crossed a toll plaza beyond Rewari without a Rewari check-in. Call the driver now and turn the vehicle to Rewari, or tell the hub why not.') +
        Ml.table(['Vehicle', 'Trip', 'Toll crossed', 'Why', 'Desk'], skips) + Ml.pageLink(), glossary: 'Toll crossings are from the vehicle’s FASTag. A date-only crossing has no time from the toll operator.' });
  }
}
/** Perfios fastag-status → {hits:[{place, time, exact, lat, lng}] newest first} | {err} — same parsing as robot 56 */
async function lookup(v) {
  const hh = headers(); if (!hh) return { err: 'perfios_headers not set' };
  const body = { registrationNumber: v, balanceDetails: false, locationDetails: true, consent: 'y' }; if (cfg.perfios_fastag_provider) body.providerName = cfg.perfios_fastag_provider;
  let r = await G.http('POST', FASTAG, hh, JSON.stringify(body));
  if (r.code >= 500) { await new Promise((res) => setTimeout(res, 1500)); r = await G.http('POST', FASTAG, hh, JSON.stringify(body)); }
  if (r.code !== 200) return { err: 'HTTP ' + r.code };
  let j; try { j = JSON.parse(r.body); } catch (e) { return { err: 'bad reply' }; }
  const sc = String(j.statusCode || j['status-code'] || ''); if (sc && sc !== '101') return { err: 'statusCode ' + sc };
  const hits = [];
  ((j.result || {}).transactions || []).forEach((t) => {
    const d = String(t.transactionDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!d) return;
    const k = d[1].slice(2) + d[2] + d[3], seq = String(t.seqNo || ''), at = seq.indexOf(k); let time = '', exact = false;
    if (at > -1) { const hms = seq.substr(at + 6, 6).match(/^([01]\d|2[0-3])([0-5]\d)([0-5]\d)$/); if (hms) { time = U.date(d[1] + '-' + d[2] + '-' + d[3] + ' ' + hms[1] + ':' + hms[2] + ':' + hms[3]); exact = !!time; } }
    if (!time) time = U.date(d[1] + '-' + d[2] + '-' + d[3] + ' 00:00'); if (!time) return;
    const ll = String(t.tollPlazaLocation || '').split(','), lat = Number(ll[0]), lng = Number(ll[1]);
    hits.push({ place: String(t.tollPlazaName || '').trim() || 'Toll plaza', time, exact, seq, lat: isNaN(lat) || !lat ? null : lat, lng: isNaN(lng) || !lng ? null : lng });
  });
  hits.sort((a, b) => { const da = U.ymd(a.time), db = U.ymd(b.time); if (da !== db) return db > da ? 1 : -1; if (a.exact !== b.exact) return a.exact ? -1 : 1; if (a.exact) return b.time - a.time; return a.seq.length === b.seq.length ? (b.seq > a.seq ? 1 : b.seq < a.seq ? -1 : 0) : 0; });
  hits.forEach((x) => { if (!x.exact) x.time += 12 * 3600 - 1; });   // date only → noon, never "fresher" than same-day GPS
  return hits.length ? { ok: true, hits } : { err: 'no toll crossed recently', hits: [] };
}

/* ---------------------------------------------------------------------------------------------- e-way bill */
/** {state: FOUND | NOT_UPDATED | NO_API | NO_EWB, veh (Part B now), valid (ts), cancelled} — cached 30 min per e-way bill */
async function ewbGet(ewb, fresh = false) {
  ewb = String(ewb || '').replace(/\D/g, ''); if (ewb.length !== 12) return { state: 'NO_EWB' };
  const hh = headers(); if (!cfg.perfios_ewb_url || !hh) return { state: 'NO_API' };
  const hit = fresh ? null : await D.kvJson('RHE_' + ewb); if (hit && U.now() - hit._at < 1800) return hit;
  const u = cfg.perfios_ewb_url.replace('{ewb}', ewb), b = (cfg.perfios_ewb_body || '{"ewbNumber":"{ewb}","consent":"Y"}').replace(/\{ewb\}/g, ewb);
  let r = await G.http('POST', u, hh, b);
  if (r.code >= 500) { await new Promise((res) => setTimeout(res, 1500)); r = await G.http('POST', u, hh, b); }
  if (r.code !== 200) return { state: 'NO_API', err: 'HTTP ' + r.code };
  let j; try { j = JSON.parse(r.body); } catch (e) { return { state: 'NO_API', err: 'bad reply' }; }
  const sc = String(j.statusCode || j['status-code'] || ''); if (sc && sc !== '101' && sc !== '200') return { state: 'NO_API', err: 'statusCode ' + sc };
  const out = parse(j.result || j); out._at = U.now();
  await D.kvSet('RHE_' + ewb, JSON.stringify(out));
  return out;
}
function parse(o) {   // walks any e-way bill reply: valid-upto, status, Part B vehicle list (latest entry wins)
  let valid = '', status = ''; const veh = [], vehAt = [];
  (function walk(x, d) {
    if (!x || typeof x !== 'object' || d > 6) return;
    if (Array.isArray(x)) { x.forEach((y) => walk(y, d + 1)); return; }
    let vk = null, tk = '';
    Object.keys(x).forEach((k) => {
      const v = x[k], kl = k.toLowerCase().replace(/[^a-z]/g, '');
      if (v && typeof v === 'object') { walk(v, d + 1); return; }
      if (!valid && /^(validupto|validuptodate|ewbvalidtill|validtill|validity|ewayvalidupto)$/.test(kl)) valid = U.date(String(v).replace(/(\d{1,2}:\d{2}):\d{2}/, '$1'));
      else if (!status && /^(status|ewbstatus|ewaybillstatus)$/.test(kl)) status = String(v || '');
      else if (/^(vehicleno|vehiclenumber|vehno)$/.test(kl) && v) vk = U.veh(v);
      else if (/^(entereddate|vehupddate|updateddate|transdate)$/.test(kl)) tk = U.date(String(v).replace(/(\d{1,2}:\d{2}):\d{2}/, '$1'));
    });
    if (vk && U.isVeh(vk)) { veh.push(vk); vehAt.push(tk || 0); }
  })(o, 0);
  let last = '', lastT = -1; veh.forEach((v, i) => { if (vehAt[i] >= lastT) { last = v; lastT = vehAt[i]; } });
  return { state: last ? 'FOUND' : 'NOT_UPDATED', veh: last, valid, cancelled: /CNL|CANCEL|REJ/i.test(status), status };
}
/** every tick: refresh validity of e-way bills that matter at Rewari, then re-apply the cached answer */
async function ewbTick(c) {
  if (!cfg.perfios_ewb_url || !headers()) return;
  const L = c.lrs, now = c.now, everyH = cfgn('E-way re-check every (hours)', 6), maxRun = cfgn('E-way look-ups per run', 15), openT = {}; let calls = 0, set = 0;
  c.trips.rows.forEach((r) => { if (!/closed/i.test(r.trip_status)) openT[r.trip_id] = 1; });
  for (let i = 0; i < L.rows.length; i++) {
    const r = L.rows[i], ewb = String(r.ewb_no || '').replace(/\D/g, ''); if (ewb.length !== 12) continue;
    if (/delivered/i.test(r.lr_status) || (!openT[r.trip_id] && !/^hold|offloaded/i.test(r.rewari_decision))) continue;
    let cc = await D.kvJson('RHEV_' + ewb);
    if ((!cc || now - cc.at > everyH * 3600) && calls < maxRun) {
      calls++; const gg = await ewbGet(ewb, true);
      if (gg.state === 'NO_API' || gg.state === 'NO_EWB') continue;
      cc = { at: now, valid: gg.valid || 0, veh: gg.veh || '', cnl: gg.cancelled ? 1 : 0 }; await D.kvSet('RHEV_' + ewb, JSON.stringify(cc));
    }
    if (!cc) continue;
    if (cc.valid) { L.set(i, 'ewb_valid_until', cc.valid); set++; }
    if (cc.cnl && !/cancel/i.test(L.get(i, 'part_b_status'))) L.set(i, 'part_b_status', 'E-WAY BILL CANCELLED (API)');
  }
  if (calls) c.note.push('E-way ' + calls + ' look-ups, ' + set + ' validity set');
}
/** Part B check before loading on the onward vehicle → {state: OK | NOT_UPDATED | NO_API | NO_EWB | CANCELLED | EXPIRED, veh, valid} */
async function ewbCheck(ewb, v) {
  ewb = String(ewb || '').replace(/\D/g, ''); if (!ewb) return { state: 'NO_EWB' };
  const gg = await ewbGet(ewb, true);
  if (gg.state !== 'NO_API' && gg.state !== 'NO_EWB') {
    if (gg.cancelled) return { state: 'CANCELLED', veh: gg.veh };
    if (gg.valid && gg.valid < U.now()) return { state: 'EXPIRED', veh: gg.veh, valid: gg.valid };
    return gg.veh === v ? { state: 'OK', veh: gg.veh } : { state: 'NOT_UPDATED', veh: gg.veh };
  }
  if (!cfg.ewb_url) return { state: 'NO_API' };   // old e-way bill GET
  const r = await G.http('GET', cfg.ewb_url.replace('{ewb}', ewb), G.hdr(cfg.ewb_headers));
  if (r.code !== 200) return { state: 'NO_API' };
  const txt = r.body.toUpperCase().replace(/[^A-Z0-9"]/g, ''), list = (txt.match(/VEHICLENO"*"?([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4})/g) || []).map((s) => s.replace(/^VEHICLENO"*"?/, ''));
  const last = list[list.length - 1] || '';
  return last === v ? { state: 'OK', veh: last } : { state: last ? 'NOT_UPDATED' : 'NO_API', veh: last };
}
module.exports = { fastag, lookup, ewbGet, ewbTick, ewbCheck };
