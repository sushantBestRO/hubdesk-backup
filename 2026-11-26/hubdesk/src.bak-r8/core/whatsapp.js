'use strict';
/* BRL Hub Desk · WhatsApp through DoubleTick (was 58d): hub alerts to Suresh / Ajay + driver links with POD upload.
   config dt_api_key / dt_from (IT adds them). Hub Setup: WhatsApp template · driver link / hub alert / language / alerts to (Doers keys).
   MODE DRAFT: nothing goes on WhatsApp on its own (Robot log "WA draft"). A link the desk sends by hand always goes. */
const U = require('../util'), D = require('../db'), G = require('../google'), Mst = require('../masters'), Ml = require('../mail'), H = require('./hub'), cfg = require('../config');
const { cfgv } = Mst;
const DT_URL = 'https://public.doubletick.io/whatsapp/message/template';

const dtOn = () => !!(cfg.dt_api_key && cfg.dt_from) || mtOn();
const dtLive = () => dtOn() && /^send/i.test(cfgv('MODE (DRAFT / SEND)', 'DRAFT'));
async function dtSend(mobile, tpl, vars, btn = '') {
    const m = U.mob(mobile); if (!dtOn() || !tpl || m.length !== 10) return false;
    const data = { body: { placeholders: vars.map((v) => String(v === null || v === undefined || v === '' ? '-' : v).replace(/\s+/g, ' ').slice(0, 300)) } };
    if (btn) data.buttons = [{ type: 'URL', parameter: btn }];
    const payload = { messages: [{ content: { templateName: tpl, language: String(cfgv('WhatsApp template language', 'en')).trim() || 'en', templateData: data }, from: String(cfg.dt_from).replace(/\D/g, ''), to: '91' + m }] };
    const r = await G.http('POST', DT_URL, { 'Content-Type': 'application/json', Authorization: cfg.dt_api_key, accept: 'application/json' }, JSON.stringify(payload));
    const ok = r.code >= 200 && r.code < 300;
    await D.log('WA ' + tpl, (ok ? 'sent' : 'FAILED ' + r.code + ' ' + r.body.slice(0, 200)) + ' → ' + m + ' · ' + vars.join(' | ').slice(0, 160), 0, ok ? 'ok' : 'failed');
    return ok;
}
async function waAlert(what, who, todo = '') {
    const tpl = String(cfgv('WhatsApp template · hub alert')).trim(); if (!tpl || !dtOn()) return;
    const Dr = Mst.get().doers;
    for (const k of String(cfgv('WhatsApp alerts to (Doers keys)', 'SURESH, AJAY_R')).toUpperCase().split(/[,;\s]+/).filter(Boolean)) {
        const d = Dr[k]; if (!d || d.mobile.length !== 10) continue;
        if (!dtLive()) { await D.log('WA draft', 'hub alert → ' + d.name + ' · ' + what + ' · ' + who, 0, 'draft'); continue; }
        await dtSend(d.mobile, tpl, [what, who, todo || 'Hub desk kholkar update karein']);
    }
}
/* ---- 58h · Maytapi (staff WhatsApp, Hindi) — 02 Nov 2026 ---- */
const MT = () => ({ product: String(cfg.mt_product_id || '').trim(), key: String(cfg.mt_api_key || '').trim(), phone: String(cfg.mt_phone_id || '').trim() });
const mtOn = () => { const m = MT(); return !!(m.product && m.key && m.phone); };
function waWindow() {   // Mon–Sat, 8 AM – 8 PM IST
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return d.getDay() !== 0 && d.getHours() >= 8 && d.getHours() < 20;
}
async function mtSend(mob, text, phoneId) {
    const m = MT(); mob = String(mob || '').replace(/\D/g, '').slice(-10);
    if (!mtOn() || mob.length !== 10) return false;
    let code = 0, body = '';
    try {
        const r = await fetch('https://api.maytapi.com/api/' + m.product + '/' + (phoneId || m.phone) + '/sendMessage', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-maytapi-key': m.key },
            body: JSON.stringify({ to_number: '91' + mob, type: 'text', message: text })
        });
        code = r.status; body = (await r.text()).slice(0, 200);
    } catch (e) { body = String(e && e.message || e); }
    let ok = code >= 200 && code < 300;
    try { if (ok) ok = JSON.parse(body).success !== false; } catch (e) { }
    await D.log('WA maytapi', (ok ? 'sent' : 'FAILED ' + code + ' ' + body) + ' → ' + mob + ' · ' + text.replace(/\s+/g, ' ').slice(0, 120), 0, ok ? 'ok' : 'failed');
    return ok;
}
const ALERT_HI = {
    R2: ['गाड़ी रेवाड़ी आए बिना आगे चली गई', 'ड्राइवर को कॉल करके गाड़ी रेवाड़ी बुलाएँ'],
    R3: ['गाड़ी का LR फैसला बाकी', 'पेज खोलें, हर LR पर Offloaded / Continues / Hold दबाएँ और गाड़ी क्लोज़ करें'],
    R5: ['Hold का रिलीज़ टाइम निकल गया', 'Hold रिलीज़ करें या नया टाइम डालें'],
    R7: ['रेवाड़ी स्टॉक में माल 24 घंटे से ज़्यादा', 'डिलीवरी गाड़ी लगाकर Loaded दबाएँ'],
    R8: ['ई-वे बिल एक्सपायर होने वाला है', 'ई-वे बिल बढ़वाएँ या माल आगे भेजें'],
    R9: ['गाड़ी रेवाड़ी के बाद लंबे समय से खड़ी है', 'हाल्ट कार्ड पर स्टेटस चुनें'],
    R12: ['ड्राइवर ने डिलीवर बोला, पर GPS पार्टी से दूर है', 'ड्राइवर से बात करके पक्का करें'],
    R20: ['ERP में अपडेट है, ऐप में नहीं', 'हब पेज खोलकर इन LR / गाड़ियों का स्टेटस अभी अपडेट करें']
};
async function waAlertHi(code, o) {
    const m = ALERT_HI[code]; if (!m) return;
    if (!waWindow()) { await D.log('WA hold', code + ' · Sunday / outside 8 AM–8 PM — mail only', 0, 'skip'); return; }
    const Dr = Mst.get().doers, sign = Dr[String(o.signKey || 'SONI').toUpperCase()] || {};
    const who = String(o.subject || '').split(/\s[–-]\s/).slice(1).join(' – ').split(' | ')[0];
    const lines = ['*रेवाड़ी हब – ' + m[0] + '*', '', 'सुरेश जी, अजय जी,', ''];
    if (o.waLines && o.waLines.length) lines.push(...o.waLines); else lines.push(who);
    lines.push('', '👉 ' + m[1], String(cfg.public_url || 'https://bestroadways.com/hub').replace(/\/+$/, '') + '/');
    if (sign.name) lines.push('', '– ' + sign.name + (sign.mobile ? ', ' + sign.mobile : ''));
    const text = lines.join('\n'), phone = String(sign['Maytapi phone ID'] || sign.mt_phone || '').trim();
    for (const k of String(cfgv('WhatsApp alerts to (Doers keys)', 'SURESH, AJAY_R')).toUpperCase().split(/[,;\s]+/).filter(Boolean)) {
        const d = Dr[k]; if (!d || String(d.mobile || '').length !== 10) continue;
        if (!/^send/i.test(cfgv('MODE (DRAFT / SEND)', 'DRAFT'))) { await D.log('WA draft', 'maytapi → ' + d.name + ' · ' + code, 0, 'draft'); continue; }
        await mtSend(d.mobile, text, phone);
    }
}
const ALERT = {
    R2: ['Gaadi Rewari aaye bina aage chali gayi', 'Driver ko call karke Rewari bulayein'], R3: ['Rewari par 2 ghante se LR decision baaki', 'Har LR par Offloaded / Continues / Hold chunkar Save karein'],
    R5: ['Hold ka release time nikal gaya', 'Hold release karein ya naya time daalein'], R7: ['Rewari stock mein maal 24 ghante se zyada', 'Delivery gaadi lagakar Loaded dabayein'],
    R8: ['E-way bill expire hone wala hai', 'E-way bill extend karein ya maal aage bhejein'], R9: ['Gaadi Rewari ke baad 12 ghante se khadi', 'Halt card par status chunein'],
    R12: ['Driver ne delivered bola, GPS consignee se door', 'Driver se baat karke confirm karein'],
    R20: ['ERP mein update hai, app mein nahi', 'Hub page kholkar status abhi update karein']
};
Ml.setWaHook(async (code, o) => {   // after every robot mail that was not skipped
    if (mtOn()) return waAlertHi(code, o);                       // staff → Maytapi, Hindi
    const m = ALERT[code]; if (!m) return;                       // fallback: DoubleTick template (old path)
    const who = String(o.subject || '').split(/\s[–-]\s/).slice(1).join(' – ') || String(o.subject || '');
    await waAlert(m[0], who.slice(0, 200), m[1]);
});

/* ---------------------------------------------------------------------------------------- driver links */
const driverBase = () => String(cfg.public_url || '').replace(/\/+$/, '') + '/driver.html';
/** token row for a trip (or 'LR:<lr>' for a delivery vehicle loaded at Rewari) → {tok, link} */
async function drvToken(tid, v, m = '') {
    const r = await D.one('SELECT * FROM driver_links WHERE trip_id=? ORDER BY id DESC LIMIT 1', [tid]); let tok;
    if (!r) { tok = U.uuid() + U.uuid().slice(0, 8); await D.q('INSERT INTO driver_links (token, trip_id, vehicle, driver_mobile, created_at) VALUES (?,?,?,?,NOW())', [tok, tid, v, m]); }
    else { tok = r.token; if (U.now() - U.date(r.created_at) > 15 * 86400) await D.q('UPDATE driver_links SET created_at=NOW() WHERE token=?', [tok]); }   // keep an old trip's link alive
    const link = driverBase() + '?d=' + tok;
    if (m) await D.q('UPDATE driver_links SET link=?, driver_mobile=? WHERE token=?', [link, m, tok]); else await D.q('UPDATE driver_links SET link=? WHERE token=?', [link, tok]);
    return { tok, link };
}
const drvWhere = (L, tid) => drvIdx(L, tid).slice(0, 3).map((i) => (L.get(i, 'consignee') || L.get(i, 'lr_no')) + ' → ' + L.get(i, 'destination')).join(', ') || 'aapka maal';
/** send (or log in DRAFT) the driver link; force = desk pressed the button */
async function dtDriver(L, tid, v, mobile, why, force) {
    const tpl = String(cfgv('WhatsApp template · driver link')).trim(), m = U.mob(mobile);
    if (m.length !== 10) return { sent: false, why: 'no driver mobile' };
    const t = await drvToken(tid, v, m); let sent = false, via = '';
    if (tpl && dtOn() && (force || dtLive())) {
        const hb = (Mst.get().doers.SURESH || {}).mobile || '';
        sent = await dtSend(m, tpl, [v, drvWhere(L, tid), hb ? '+91 ' + hb : 'Rewari hub'], t.tok); via = (sent ? 'WhatsApp (DoubleTick) · ' : 'DoubleTick FAILED · ') + why;
    } else if (tpl && dtOn()) { await D.log('WA draft', 'driver link → ' + m + ' · ' + v + ' · ' + why, 0, 'draft'); via = 'draft (MODE DRAFT) · ' + why; }
    if (via) await D.q('UPDATE driver_links SET sent_at=NOW(), sent_via=? WHERE token=?', [via, t.tok]);
    return { sent, link: t.link, tok: t.tok };
}
/** automatic driver links: departed from Rewari, delivery vehicle loaded (LR token), halt card opened — once per trip per reason */
async function driverAuto(c, tid, why, mobile = '', v = '') {
    if (!String(cfgv('WhatsApp template · driver link')).trim() || !dtOn()) return;
    const T = c.trips;
    if (!String(tid).startsWith('LR:')) { const ti = T.find('trip_id', tid); if (ti < 0) return; mobile = mobile || T.get(ti, 'driver_mobile'); v = v || T.get(ti, 'vehicle_no'); }
    const k = 'RHW_' + U.key(tid + '_' + why).slice(0, 80);
    if ((await D.kvGet(k)) !== null && dtLive()) return;
    const r = await dtDriver(c.lrs, tid, v, mobile, why, false);
    if (r.sent) { await D.kvSet(k, U.now()); if (!String(tid).startsWith('LR:')) { const t2 = T.find('trip_id', tid); if (t2 > -1) T.set(t2, 'driver_link', r.link); } }
}
/** every tick: vehicle reached Rewari → hub alert; new halt card → driver link */
async function waTick(c) {
    if (!dtOn()) return;
    const T = c.trips, by = H.lrsByTrip(c.lrs);
    for (const ti of c.newIn) { if (await D.seen('WAIN', T.get(ti, 'trip_id'))) continue; await waAlert('Gaadi Rewari hub pahunchi', T.get(ti, 'vehicle_no') + ' · ' + (by[T.get(ti, 'trip_id')] || []).length + ' LR', '2 ghante mein har LR ka decision karein'); }
    for (const k of c.newHalt) if (c.halt) await driverAuto(c, c.halt.get(k, 'trip_id'), 'halt ' + c.halt.get(k, 'card_id'));
}
/** LR indexes behind a driver token ('LR:<lr>' = one LR on a delivery vehicle loaded at Rewari) */
function drvIdx(L, tid) { tid = String(tid || ''); if (tid.startsWith('LR:')) { const i = L.find('lr_no', tid.slice(3)); return i > -1 ? [i] : []; } return H.lrsByTrip(L)[tid] || []; }
/** any SMS / WhatsApp provider (Hub Setup "Driver SMS / WhatsApp (API / LINK)" = API): config wa_url {mobile} {text}, wa_headers, wa_body */
async function waSend(m, text) {
    if (!cfg.wa_url) return false;
    const u = cfg.wa_url.replace(/\{mobile\}/g, '91' + m).replace(/\{text\}/g, encodeURIComponent(text));
    const r = cfg.wa_body ? await G.http('POST', u, Object.assign({ 'Content-Type': 'application/json' }, cfg.wa_headers || {}), cfg.wa_body.replace(/\{mobile\}/g, '91' + m).replace(/\{text\}/g, JSON.stringify(text).slice(1, -1)))
        : await G.http('GET', u, G.hdr(cfg.wa_headers));
    return r.code > 0 && r.code < 300;
}
/** plain text to any mobile through whatever WhatsApp route is on (Maytapi, else wa_url); false when nothing is configured (r4) */
async function waSendText(mobile, text, why = '') {
  const m = U.mob(mobile); if (m.length !== 10) return false;
  let ok = false;
  if (typeof mtOn === 'function' && mtOn()) ok = await mtSend(m, text, '');
  else if (typeof waSend === 'function') ok = await waSend(m, text);
  await D.log('WA', (ok ? 'sent' : 'not sent (no route)') + ' → ' + m + (why ? ' · ' + why : ''), 0, ok ? 'ok' : 'warn');
  return ok;
}
module.exports = { waSendText, dtOn, dtLive, dtSend, waAlert, drvToken, dtDriver, driverAuto, waTick, drvIdx, waSend, driverBase };
