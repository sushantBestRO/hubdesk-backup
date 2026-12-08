'use strict';
/* BRL Hub Desk · NORTH DELIVERY BOARD (was 58g) — built from the BEST North delivery WhatsApp group:
   own vehicles booked in the West / South, delivering in the North, from reaching the party until unloaded.
   Board · booking-office escalation (R16) · morning register (R14) · evening status (R15) · instructions · client rules. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), Ml = require('../mail');
const { cfgv, cfgn } = Mst;
const { esc, p, h, red, table, pageLink } = Ml;

const RHN = {
  ST: { WAY: 'On the way', AT: 'At party – waiting', UNL: 'Unloading', DONE: 'Unloaded', NOT: 'Not unloading', LEFT: 'Left party – confirm', BRK: 'Breakdown / accident', CLOSED: 'Closed' },
  REASONS: ['Space problem at party', 'Party holding for payment', 'Papers / documents not come', 'Party not responding', 'Party says take to other place', 'Damage / shortage dispute', 'No-entry / police', 'Sunday / holiday', 'Other'],
  DMG_TYPES: ['Damage', 'Shortage', 'Leakage', 'Wet', 'Torn bag', 'Box open'],
  UNITS: ['Box', 'Pallet', 'Bag', 'Drum', 'Roll', 'Bale', 'Carton', 'Pcs'],
  INC_TYPES: ['Breakdown', 'Accident', 'Driver issue', 'Police / RTO', 'Other'],
  INS_TYPES: ['Collect payment before delivery', 'Do not deliver – hold', 'POD must be stamped & signed', 'Deliver to another address', 'Other'],
  PAY_MODES: ['Cash', 'UPI', 'Cheque', 'NEFT / RTGS', 'Party will pay booking office'],
  // known places (ERP spellings) — geocoding gets some of these wrong (e.g. DRONAGIRI → Uttarakhand)
  PLACE: { DRONAGIRI: [18.877, 72.9515], NHAVASHEVA: [18.95, 72.95], JNPT: [18.95, 72.95], URAN: [18.88, 72.94], KALAMBOLI: [19.03, 73.10], TALOJA: [19.07, 73.12],
    PANVEL: [18.99, 73.12], BHIWANDI: [19.30, 73.06], MUMBAI: [19.08, 72.88], MASJID: [18.95, 72.84], ANDHERI: [19.12, 72.87], VAPI: [20.37, 72.90],
    SURAT: [21.17, 72.83], SURATW: [21.17, 72.83], ANKLESHWAR: [21.63, 73.00], DAHEJ: [21.70, 72.58], VADODARA: [22.31, 73.18], AHMEDABAD: [23.02, 72.57],
    MUNDRA: [22.84, 69.72], PUNE: [18.52, 73.86], NAGPUR: [21.15, 79.09], CHENNAI: [13.08, 80.27], BANGALORE: [12.97, 77.59], HYDERABAD: [17.39, 78.49],
    SANGWARI: [28.1882, 76.7865], REWARI: [28.1882, 76.7865], DELHI: [28.65, 77.15], PANIPAT: [29.39, 76.97], KHANDSA: [28.44, 77.03], NOIDA: [28.54, 77.39],
    JAIPUR: [26.91, 75.79], GURGAON: [28.46, 77.03], GURUGRAM: [28.46, 77.03], MANESAR: [28.36, 76.94], FARIDABAD: [28.41, 77.32] } };
S.setPlaces(RHN.PLACE);

const open = (st) => !/^(unloaded|closed)/i.test(String(st || ''));
/** fast place → lat/lng: known places, hub words, geo cache, then a few new look-ups per run. false = "not yet" (budget) */
async function geoFast(c, q) {
  const k = U.key(q); if (!k) return null;
  if (RHN.PLACE[k]) return { lat: RHN.PLACE[k][0], lng: RHN.PLACE[k][1] };
  const hb = c.hubs.find((x) => x.lat !== '' && U.wordHit(x.words, q)); if (hb) return { lat: Number(hb.lat), lng: Number(hb.lng) };
  if (!c.geoMap) { c.geoMap = {}; (await D.all('SELECT q_key, lat, lng FROM geo_cache')).forEach((r) => { c.geoMap[r.q_key] = r.lat === null ? null : { lat: Number(r.lat), lng: Number(r.lng) }; }); }
  const ck = k.slice(0, 200);
  if (ck in c.geoMap) return c.geoMap[ck];
  c.geoNew = c.geoNew || 0; if (c.geoNew >= 40) return false;
  c.geoNew++; const g = await S.geo(q); c.geoMap[ck] = g; return g;
}

async function northTick(c, dump) {
  if (/^n/i.test(cfgv('Delivery board (Y/N)', 'Y'))) return;
  const t0 = U.now(), B = await D.Tbl.load('board');
  if (dump.length) await build(c, B, dump);
  gpsRows(c, B);
  await decorate(B);
  await save(c, B);
  const n = B.live().filter((i) => open(B.get(i, 'status'))).length;
  c.note.push('Delivery board ' + B.live().length + ' rows, ' + n + ' open (' + (U.now() - t0) + ' s)');
  try { const m = await northAlerts(c, B); if (m) c.note.push(m); } catch (e) { c.note.push('Delivery mails FAILED ' + U.err(e)); }
  try {                                                            // 25-Nov-2026 · group post + owner routing (core/group.js)
    const GP = require('./group');
    if (c.grpUnl && c.grpUnl.length) await GP.unloaded(c.grpUnl.filter((i) => U.now() - (U.date(B.get(i, 'unloaded_at')) || 0) < 86400).map((i) => GP.rowObj(B, i)));
    const m = await GP.daily(c, B); if (m) c.note.push(m);
  } catch (e) { c.note.push('Group post FAILED ' + U.err(e)); }
  await B.flush();
}
async function build(c, B, dump) {
  const RK = S.RK, now = c.now, lat0 = cfgn('Delivery board: destination north of latitude', 25.0), look = now - cfgn('Delivery board: CNs from last (days)', 8) * 86400;
  const hireRx = new RegExp(cfgv('Market vehicle type words (regex)', 'HIRE|MARKET|ATTACH'), 'i');
  const skip = {}; c.lrs.rows.forEach((r) => { if (/^(offloaded|hold)/i.test(r.rewari_decision)) skip[U.key(r.lr_no)] = 1; });   // Rewari stock, not here
  const south = cfgn('Delivery board: booking office south of latitude', 24.0), offLat = {}, lastNorthCn = {};
  const offOk = async (office) => {                                 // booked in the West / South (Mumbai, Gujarat …) → delivered in the North
    const k = U.key(office); if (!k) return false; if (k in offLat) return offLat[k];
    let g = await geoFast(c, String(office)); if (!g) { const g2 = await geoFast(c, String(office).replace(/[WE]$/i, '')); if (g2 !== false) g = g2; }
    return (offLat[k] = g === false ? false : !!(g && g.lat < south));
  };
  for (const o of dump) {   // a vehicle that got a CN booked by a NORTH office after our CN → our delivery is done
    const v = U.veh(U.g(o, RK.veh)), d = U.date(U.g(o, RK.cnDate)), off = String(U.g(o, RK.office));
    if (!v || !d || (await offOk(off))) continue;
    const g = await geoFast(c, off); if (!g || g.lat < south) continue;
    if (!lastNorthCn[v] || d > lastNorthCn[v].d) lastNorthCn[v] = { d, cn: String(U.g(o, RK.cn)), off };
  }
  const groups = {};
  for (const o of dump) {
    if (/^n/i.test(String(U.g(o, ['isactive']) || 'Y'))) continue;
    if (!(await offOk(U.g(o, RK.office)))) continue;
    const cn = String(U.g(o, RK.cn)).trim(), d = U.date(U.g(o, RK.cnDate)); if (!cn || !d || d < look || skip[U.key(cn)]) continue;
    let vt = String(U.g(o, RK.vtype)), v = U.veh(U.g(o, RK.veh));
    const cv = U.veh(U.g(o, ['crossingvehicleno'])), cvt = String(U.g(o, ['crossingvehicletype']));
    if (U.isVeh(cv) && cv !== v && /own/i.test(cvt)) { v = cv; vt = 'Own Vehicle'; }   // delivered by the crossing (onward) truck
    if (!U.isVeh(v)) continue;
    if (hireRx.test(vt) || !(/own/i.test(vt) || c.veh[v])) continue;
    const dest = String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(); if (!dest) continue;
    const g = await geoFast(c, dest); if (g === false || !g || g.lat < lat0) continue;
    const cons = String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim(), k = v + '|' + U.key(cons).slice(0, 40) + '|' + U.key(dest);
    const G = (groups[k] = groups[k] || { veh: v, dest, cons, g, cns: [], d, party: {}, office: {}, pkgs: 0, kg: 0, toPay: 0, unl: [], reach: null, all: true, cnor: {} });
    G.cns.push(cn); if (d < G.d) G.d = d;
    G.party[String(U.g(o, RK.party)).trim()] = 1; G.office[String(U.g(o, RK.office)).trim().toUpperCase()] = 1; G.cnor[String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim()] = 1;
    G.pkgs += U.n0(U.g(o, RK.pkgs)); G.kg += U.n0(U.g(o, RK.wt));
    if (/to\s*-?\s*pay/i.test(String(U.g(o, ['cntype', 'paymenttype', 'paybasis']))) && !/^y|received/i.test(String(U.g(o, ['paymentreceived']))))
      G.toPay += U.n0(U.g(o, ['totalfreight', 'roundedfreight', 'freighttotalroundedvalue', 'basicfreight']));
    const u = U.date(U.g(o, ['unloaddate'])) || U.date(U.g(o, ['poddate'])) || U.date(U.g(o, ['receiveddate'])), rc = U.date(U.g(o, ['reachdate']));
    if (u) G.unl.push(u); else G.all = false;
    if (rc && (!G.reach || rc < G.reach)) G.reach = rc;
  }
  const cnRow = {}, seenRow = {}, keys = (o) => Object.keys(o).filter(Boolean);
  B.live().forEach((i) => String(B.get(i, 'cns')).split(/\s*,\s*/).forEach((cc) => { if (cc) cnRow[U.key(cc)] = i; }));
  for (const G of Object.values(groups)) {
    let i = -1;
    G.cns.forEach((cc) => { const j = cnRow[U.key(cc)]; if (i < 0 && j !== undefined && U.veh(B.get(j, 'vehicle_no')) === G.veh) i = j; });
    if (i < 0) {
      const maxU = G.unl.length ? Math.max(...G.unl) : null;
      if (G.all && maxU && now - maxU > 2 * 86400) continue;      // already unloaded in ERP before the board saw it
      i = B.append({ row_key: (G.veh + '|' + G.cns.slice().sort()[0]).slice(0, 80), vehicle_no: G.veh, status: RHN.ST.WAY, escalations: 0 });
    }
    seenRow[i] = 1; G.cns.sort();
    B.set(i, 'cns', G.cns.join(', ')); B.set(i, 'cn_count', G.cns.length); B.set(i, 'first_cn_date', G.d);
    B.set(i, 'billing_party', keys(G.party).join(' / ')); B.set(i, 'consignee', G.cons); B.set(i, 'destination', G.dest);
    B.set(i, 'pkgs', G.pkgs || ''); B.set(i, 'weight_kg', G.kg || ''); B.set(i, 'to_pay', G.toPay || '');
    B.set(i, 'booking_office', keys(G.office).join(' / ')); B.set(i, 'lat', G.g.lat); B.set(i, 'lng', G.g.lng); B.set(i, 'consignor', keys(G.cnor).join(' / '));
    if (G.reach && !B.get(i, 'reached_at')) { B.set(i, 'reached_at', G.reach); B.set(i, 'reached_by', 'ERP'); if (B.get(i, 'status') === RHN.ST.WAY) B.set(i, 'status', RHN.ST.AT); }
    if (G.all && G.unl.length && open(B.get(i, 'status'))) { B.set(i, 'status', RHN.ST.DONE); B.set(i, 'unloaded_at', Math.max(...G.unl)); B.set(i, 'unloaded_by', 'ERP'); B.set(i, 'reason', ''); (c.grpUnl = c.grpUnl || []).push(i); }
    const nx = lastNorthCn[G.veh];
    if (nx && nx.d > G.d && open(B.get(i, 'status'))) { B.set(i, 'status', RHN.ST.DONE); B.set(i, 'unloaded_at', nx.d); B.set(i, 'unloaded_by', 'Auto · reloaded ' + nx.off + ' CN ' + nx.cn); B.set(i, 'reason', ''); (c.grpUnl = c.grpUnl || []).push(i); }
  }
  B.live().forEach((i) => {                                        // every CN of the row was offloaded / held at Rewari → it is Rewari stock now
    if (!open(B.get(i, 'status'))) return;
    const cs = String(B.get(i, 'cns')).split(/\s*,\s*/).filter(Boolean);
    if (cs.length && cs.every((x) => skip[U.key(x)])) {
      B.set(i, 'status', RHN.ST.CLOSED); B.set(i, 'desk_note', (B.get(i, 'desk_note') ? B.get(i, 'desk_note') + ' · ' : '') + 'offloaded at Rewari → Rewari stock'); B.set(i, 'updated_at', now); delete seenRow[i];
    }
  });
  B.live().forEach((i) => {                                        // rows the dump no longer shows: close them after the look-back
    if (seenRow[i] || !open(B.get(i, 'status'))) return;
    const d = U.date(B.get(i, 'first_cn_date'));
    if (d && d < look) { B.set(i, 'status', RHN.ST.CLOSED); B.set(i, 'desk_note', (B.get(i, 'desk_note') ? B.get(i, 'desk_note') + ' · ' : '') + 'closed: out of ERP window'); }
  });
}
function gpsRows(c, B) {
  const now = c.now, km0 = cfgn('Delivery board: reached within (km)', 15);
  B.live().forEach((i) => {
    const st = B.get(i, 'status'); if (!open(st)) return;
    const pos = c.gps[U.veh(B.get(i, 'vehicle_no'))];
    if (pos) { B.set(i, 'gps_now', pos.place || (pos.lat !== '' ? pos.lat + ', ' + pos.lng : '')); B.set(i, 'gps_time', pos.time); }
    const lat = B.get(i, 'lat'), lng = B.get(i, 'lng');
    if (pos && pos.lat !== '' && pos.lng !== '' && lat !== '' && now - pos.time < 12 * 3600) {
      const k = Math.round(U.km(pos.lat, pos.lng, Number(lat), Number(lng))); B.set(i, 'km_to_destination', k);
      if (k <= km0 && !B.get(i, 'reached_at')) { B.set(i, 'reached_at', pos.time); B.set(i, 'reached_by', 'GPS'); if (st === RHN.ST.WAY) B.set(i, 'status', RHN.ST.AT); }
      if (k > km0 + 25 && B.get(i, 'reached_at') && /^(at party|unloading|not unloading)/i.test(st)) B.set(i, 'status', RHN.ST.LEFT);
    }
    const ra = U.date(B.get(i, 'reached_at'));
    B.set(i, 'days_at_party', ra ? Math.round(((now - ra) / 86400) * 10) / 10 : '');
  });
}
/** booking contact, instructions (sheet tab + desk-recorded; ERP to-pay shown as information only) and client rules on every row */
async function decorate(B) {
  const M = Mst.get(), ins = M.ins.slice();
  (await D.all("SELECT * FROM instructions WHERE status <> 'DONE'")).forEach((r) => ins.push({ key: U.key(r.ref), type: r.instruction, amount: U.n0(r.amount), details: r.details, by: r.given_by }));
  B.live().forEach((i) => {
    B.set(i, 'booking_contact', bookOf(String(B.get(i, 'booking_office')).split(' / ')[0]).name);
    const ks = [U.veh(B.get(i, 'vehicle_no'))].concat(String(B.get(i, 'cns')).split(/\s*,\s*/).map(U.key)), txt = [];
    ins.forEach((x) => { if (ks.includes(x.key)) txt.push(x.type + (x.amount ? ' ₹' + U.inr(x.amount) : '') + (x.details ? ' — ' + x.details : '') + (x.by ? ' (' + x.by + ')' : '')); });
    if (U.n0(B.get(i, 'to_pay')) > 0) txt.push('To-pay CN ₹' + U.inr(B.get(i, 'to_pay')) + ' as per ERP — information only, deliver as usual');   // ERP to-pay is often wrong / paid after delivery: never a lock
    B.set(i, 'instruction', txt.join(' | '));
    const hay = B.get(i, 'billing_party') + ' ' + B.get(i, 'consignee') + ' ' + B.get(i, 'consignor');
    B.set(i, 'client_rule', M.crules.filter((x) => U.wordHit(x.words, hay)).map((x) => x.rule).join(' | '));
  });
}
async function save(c, B) {   // unloaded / closed rows stay 3 days, then drop
  B.live().forEach((i) => { const u = U.date(B.get(i, 'unloaded_at')) || U.date(B.get(i, 'updated_at')); if (!open(B.get(i, 'status')) && u && c.now - u >= 3 * 86400) B.remove(i); });
  await B.flush();
}
function bookOf(office) {
  const k = U.key(office); if (!k) return { office: '', name: '', mail: '', mobile: '', cc: '' };
  return Mst.get().book[k] || { office, name: office, mail: String(office).toLowerCase().replace(/[^a-z]/g, '') + '@bestroadways.com', mobile: '', cc: '' };
}
function lockOf(B, i) {
  const ins = String(B.get(i, 'instruction')), paid = String(B.get(i, 'payment_collected'));
  if (/do not deliver/i.test(ins)) return 'HOLD';
  if (/collect payment/i.test(ins) && paid === '') return 'PAY';   // only when Vinod / Soni recorded "Collect payment before delivery" on the app or the Delivery Instructions tab
  return '';
}

/* ============================================================================================== mails R14 / R15 / R16 */
async function northAlerts(c, B) {
  await require('./group').loadOwners();                           // RMs for R14 / R16 (Client Owners tab)
  const now = c.now, dd = U.ymd(now), hmNow = U.hm(now), out = [], opn = [], today = [];
  B.live().forEach((i) => {
    const st = B.get(i, 'status');
    if (/^(at party|unloading|not unloading|left party|breakdown)/i.test(st)) opn.push(i);
    const u = U.date(B.get(i, 'unloaded_at')); if (/^unloaded/i.test(st) && u && U.ymd(u) === dd) today.push(i);
  });
  opn.sort((a, b) => U.n0(B.get(b, 'days_at_party')) - U.n0(B.get(a, 'days_at_party')));
  const row = (i) => { const d = U.n0(B.get(i, 'days_at_party'));
    return [esc(B.get(i, 'vehicle_no')), esc(B.get(i, 'consignee')), esc(B.get(i, 'destination')), B.get(i, 'reached_at') ? U.f(B.get(i, 'reached_at')) : '—', d >= 2 ? red(d + ' d') : d + ' d',
      esc(B.get(i, 'status') + (B.get(i, 'reason') ? ' · ' + B.get(i, 'reason') : '')), B.get(i, 'detention_per_day') ? '₹' + B.get(i, 'detention_per_day') + '/day' : '—']; };
  const byOffice = (list) => { const g = {}; list.forEach((i) => { const o = String(B.get(i, 'booking_office')).split(' / ')[0] || '—'; (g[o] = g[o] || []).push(i); }); return Object.keys(g).sort().map((o) => [o, g[o]]); };
  const no = opn.length;
  if (hmNow >= String(cfgv('Unloading register mail at (HH:mm)', '10:00')) && (await D.kvGet('RH_R14')) !== dd) {   // R14 · morning register
    await D.kvSet('RH_R14', dd); const to = [];
    let body = p('Dear team,') + p(no ? 'Own vehicles at the party and not yet unloaded, as on ' + U.fmt(now, 'd.m.Y g:i A') + '. Booking offices: please talk to your party, and confirm detention where the vehicle has stood more than a day.' : 'No own vehicle is waiting to unload in the North today.');
    const GP = require('./group'); to.push(...GP.rmMails(opn.map((i) => GP.rowObj(B, i))));    // customer RM / KAM (Client Owners)
    byOffice(opn).forEach(([o, list]) => { const b = bookOf(o); if (b.mail) to.push(b.mail); body += h(esc(o) + (b.name ? ' · ' + esc(b.name) : '') + ' · ' + list.length) + table(['Vehicle', 'Party', 'At', 'Reached', 'Days', 'Status', 'Detention'], list.map(row)); });
    await Ml.send('R14', { to: to.join(', '), subject: U.fmt(now, 'd.m.Y') + ' – unloading pending vehicles – ' + no, kicker: 'NORTH DELIVERY · ' + U.day(), title: 'Unloading pending',
      titleRed: no + ' VEHICLE' + (no === 1 ? '' : 'S'), body: body + pageLink('Open the delivery board') });
    out.push('R14 ' + no);
  }
  if (hmNow >= String(cfgv('Evening unloading status at (HH:mm)', '18:00')) && (await D.kvGet('RH_R15')) !== dd) {   // R15 · evening status
    await D.kvSet('RH_R15', dd); const nt = today.length;
    let b15 = p('Dear team,') + p('Unloading status at ' + U.fmt(now, 'g:i A') + ': ' + nt + ' unloaded today, ' + no + ' still at the party.');
    if (nt) b15 += h('Unloaded today · ' + nt) + table(['Vehicle', 'Party', 'At', 'Unloaded', 'By'], today.map((i) => [esc(B.get(i, 'vehicle_no')), esc(B.get(i, 'consignee')), esc(B.get(i, 'destination')), U.f(B.get(i, 'unloaded_at')), esc(B.get(i, 'unloaded_by'))]));
    if (no) b15 += h('Still at the party · ' + no) + table(['Vehicle', 'Party', 'At', 'Reached', 'Days', 'Status', 'Detention'], opn.map(row));
    await Ml.send('R15', { subject: U.fmt(now, 'd.m.Y') + ' – unloading status – ' + nt + ' unloaded, ' + no + ' waiting', kicker: 'NORTH DELIVERY · EVENING · ' + U.day(), title: 'Unloading status', titleRed: nt + ' UNLOADED TODAY', body: b15 });
    out.push('R15 ' + nt + '/' + no);
  }
  const lim = cfgn('Escalate to booking office after (hours)', 24);
  if (hmNow >= '10:00') {                                          // R16 · at party past the limit (once a day per row)
    const due = opn.filter((i) => {
      const ra = U.date(B.get(i, 'reached_at')), last = U.date(B.get(i, 'last_escalation'));
      if (last && U.ymd(last) === dd) return false;
      return /^not unloading/i.test(B.get(i, 'status')) || (ra && (now - ra) / 3600 >= lim && /^at party/i.test(B.get(i, 'status')));
    }).map((i) => B.get(i, 'row_key'));
    if (due.length) out.push('R16 ' + (await escalate(due, false, B)));
  }
  return out.length ? 'Delivery mails ' + out.join(', ') : '';
}
/** one mail per booking office for the given board keys (+ WhatsApp to the office contact when DoubleTick is live) */
async function escalate(rowKeys, fromDesk, B = null) {
  const W = require('./whatsapp'), own = !B; B = B || (await D.Tbl.load('board'));
  const now = U.now(), dd = U.ymd(now), g = {};
  rowKeys.forEach((k) => {
    const i = B.find('row_key', k); if (i < 0) return;
    const last = U.date(B.get(i, 'last_escalation')); if (last && (fromDesk ? now - last < 7200 : U.ymd(last) === dd)) return;
    const o = String(B.get(i, 'booking_office')).split(' / ')[0] || '—'; (g[o] = g[o] || []).push(i);
  });
  let sent = 0;
  for (const [o, list] of Object.entries(g)) {
    const b = bookOf(o), vehs = list.map((i) => B.get(i, 'vehicle_no')), n = list.length;
    const rows = list.map((i) => { const d = U.n0(B.get(i, 'days_at_party'));
      return [esc(B.get(i, 'vehicle_no')), esc(B.get(i, 'consignee')), esc(B.get(i, 'destination')), 'CN ' + esc(B.get(i, 'cns')), B.get(i, 'reached_at') ? U.f(B.get(i, 'reached_at')) : '—', d >= 1 ? red(d + ' d') : d + ' d', esc(B.get(i, 'reason') || 'Not unloaded yet')]; });
    const GP = require('./group'), objs = list.map((i) => GP.rowObj(B, i)), lvl2 = list.some((i) => U.n0(B.get(i, 'escalations')) >= 2);
    // BMP W·p.77 escalation matrix: 1st & 2nd to the direct owner, 3rd onwards one level up in CC
    const cc16 = [b.cc].concat(GP.rmMails(objs), lvl2 ? [cfgv('Delivery escalation level 2 (3rd day) mail', '')] : []).filter(Boolean).join(', ');
    const r = await Ml.send('R16', { to: b.mail, cc: cc16, subject: 'Vehicle not unloading – ' + vehs.join(', ') + ' – please talk to the party', kicker: 'NORTH DELIVERY · ESCALATION · ' + U.day(),
      title: 'Not unloading', titleRed: n + ' VEHICLE' + (n > 1 ? 'S' : '') + ' STANDING',
      body: p('Dear ' + esc(b.name || 'team') + ' ji,') + p('These vehicles booked by your office are standing at the party and are not being unloaded. Please talk to the party today and reply with: (1) when it will be unloaded, and (2) the detention per day you have confirmed with the party.') +
        table(['Vehicle', 'Party', 'At', 'CN', 'Reached', 'Standing', 'Why'], rows) });
    list.forEach((i) => { B.set(i, 'last_escalation', now); B.set(i, 'escalations', U.n0(B.get(i, 'escalations')) + 1); });
    try { await GP.notUnloading(objs); } catch (e) { await D.log('GRP', 'not-unloading post failed: ' + U.err(e), 0, 'failed'); }
    if (!W.mtOn() && b.mobile && W.dtLive()) { try { await W.dtSend(b.mobile, String(cfgv('WhatsApp template · hub alert')).trim(), ['Gaadi khali nahi ho rahi', (vehs.join(', ') + ' · ' + list.map((i) => B.get(i, 'consignee')).join(', ')).slice(0, 160), 'Party se baat karke aaj khali karwayein; detention confirm karein']); } catch (e) {} }
    if (r !== 'SKIPPED') sent += n;
  }
  if (own) await B.flush();
  return sent;
}
module.exports = { RHN, open, northTick, decorate, bookOf, lockOf, escalate };
