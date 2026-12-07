'use strict';
/* BRL Hub Desk · JNPT / DRONAGIRI HUB · release 1 (20 Nov 2026, Director)
   Own trucks coming from the North with export cargo stop at our JNPT hub. Vaishali Mhatre (export team) decides per truck:
     Unloaded here   — all cargo destuffed into our warehouse → vehicle free at once (booking team takes it)
     Direct delivery — whole truck goes on to delivery (CFS / port / consignee) → vehicle free after delivery
     Part unloaded   — some LRs stay in the warehouse, the rest go on the same truck → vehicle free after that delivery
     Hold            — truck waits at the hub (reason + expected release)
   Arrival is by GPS (Data Hub + Fleetx / GTropy direct); "Truck is here" only when GPS misses it.
   "Vehicle free" is automatic where it can be: GPS back at the hub after the delivery, ERP unload / POD date of every LR on the
   truck, or a new CN on the truck (the booking team loaded it). Otherwise Vaishali taps it.
   Every tap is stamped in events (hub 'JNPT') and, from release 3 (20 Nov 2026, Director), mailed as J1 (Mail Rules: TO the tapper + export@, CC sg@). */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), S = require('../sources'), Ml = require('../mail');
const { cfgv, cfgn } = Mst;

const JH = {
  ACT: { UNL: 'Unloaded here', DIRECT: 'Direct delivery', PART: 'Part unloaded', HOLD: 'Hold' },
  ST: { WAY: 'Coming to hub', AT: 'At hub – decision due', HELD: 'Held at hub', OUT: 'Out for delivery', FREE: 'Vehicle free', CLOSED: 'Closed' },
  HOLD_REASONS: ['Not yet placed at our godown', 'CFS / port not ready', 'Shipping bill / documents', 'Waiting for stuffing slot', 'Consignee asked to wait', 'Vehicle repair', 'Driver issue', 'Other'],
  PLACE: { DRONAGIRI: [18.877, 72.9515], JNPT: [18.95, 72.95], NHAVASHEVA: [18.95, 72.95], URAN: [18.88, 72.94] } };
const DDL = `CREATE TABLE IF NOT EXISTS jnpt_trips (
  id INT AUTO_INCREMENT PRIMARY KEY,
  row_key VARCHAR(80) NOT NULL UNIQUE,
  vehicle_no VARCHAR(16) NOT NULL,
  cns TEXT,
  cn_count INT DEFAULT 0,
  lr_json MEDIUMTEXT,
  first_cn_date DATETIME NULL,
  booking_office VARCHAR(200) DEFAULT '',
  billing_party VARCHAR(400) DEFAULT '',
  consignee VARCHAR(400) DEFAULT '',
  destination VARCHAR(300) DEFAULT '',
  pkgs INT NULL,
  weight_kg DECIMAL(12,2) NULL,
  gps_now VARCHAR(300) DEFAULT '',
  gps_time DATETIME NULL,
  gps_source VARCHAR(30) DEFAULT '',
  km_to_hub INT NULL,
  hub_in_at DATETIME NULL,
  hub_in_by VARCHAR(80) DEFAULT '',
  hub_out_at DATETIME NULL,
  decision VARCHAR(40) DEFAULT '',
  decided_at DATETIME NULL,
  decided_by VARCHAR(80) DEFAULT '',
  hold_reason VARCHAR(120) DEFAULT '',
  hold_until DATETIME NULL,
  free_at DATETIME NULL,
  free_by VARCHAR(160) DEFAULT '',
  status VARCHAR(40) DEFAULT '',
  flag VARCHAR(300) DEFAULT '',
  note VARCHAR(400) DEFAULT '',
  updated_at DATETIME NULL,
  updated_by VARCHAR(80) DEFAULT '',
  KEY k_veh (vehicle_no), KEY k_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
let made = false;
async function table() {
  if (!made) { await D.q(DDL); for (const x of ['min_km INT NULL', 'min_km_at DATETIME NULL']) { try { await D.q('ALTER TABLE jnpt_trips ADD COLUMN ' + x); } catch (e) { /* already there */ } } made = true; } return D.Tbl.load('jnpt_trips', "status <> 'Closed' OR updated_at > NOW() - INTERVAL 3 DAY"); }

/** the hub point: Hubs tab row JNPT (or DRONAGIRI), else Hub Setup "JNPT hub lat, lng", else Dronagiri */
function hubPoint(hubs) {
  const h = hubs.find((x) => x.hub === 'JNPT' && x.lat !== '') || hubs.find((x) => x.hub === 'DRONAGIRI' && x.lat !== '');
  const set = String(cfgv('JNPT hub lat, lng', '')).split(/[,\s]+/).map(Number).filter((x) => !isNaN(x) && x);
  const lat = set.length === 2 ? set[0] : h ? Number(h.lat) : JH.PLACE.DRONAGIRI[0], lng = set.length === 2 ? set[1] : h ? Number(h.lng) : JH.PLACE.DRONAGIRI[1];
  return { lat, lng, radius: cfgn('JNPT hub radius (m)', Math.max(h ? Number(h.radius) || 0 : 0, 1000)), words: h ? h.words : [] };
}
const AREA_RX = /JNPT|NHAVA|NAVA ?SHEVA|NHAVASHEVA|DRONAGIRI|URAN\b|\bCFS\b|JAWAHARLAL|KOPROLI|KARAL|PAGOTE|JASKHAR|CHIRLE|PUNSE/i;
/** place → lat/lng (known places, geo cache, a few new look-ups a run). false = "not yet" (look-up budget used up) */
async function geo(c, q) {
  const k = U.key(q); if (!k) return null;
  const N = require('./north'), P = Object.assign({}, N.RHN.PLACE, JH.PLACE);
  if (P[k]) return { lat: P[k][0], lng: P[k][1] };
  const hb = c.hubs.find((x) => x.lat !== '' && U.wordHit(x.words, q)); if (hb) return { lat: Number(hb.lat), lng: Number(hb.lng) };
  if (!c.geoMap) { c.geoMap = {}; (await D.all('SELECT q_key, lat, lng FROM geo_cache')).forEach((r) => { c.geoMap[r.q_key] = r.lat === null ? null : { lat: Number(r.lat), lng: Number(r.lng) }; }); }
  const ck = k.slice(0, 200); if (ck in c.geoMap) return c.geoMap[ck];
  c.geoNew = c.geoNew || 0; if (c.geoNew >= 40) return false;
  c.geoNew++; const g = await S.geo(q); c.geoMap[ck] = g; return g;
}
const open = (st) => !/^(vehicle free|closed)/i.test(String(st || ''));
const lrsOf = (B, i) => { try { return JSON.parse(B.get(i, 'lr_json') || '[]') || []; } catch (e) { return []; } };

/* ============================================================================================== the tick part */
async function jnptTick(c, dump) {
  if (/^n/i.test(cfgv('JNPT hub (Y/N)', 'Y'))) return;
  const t0 = U.now(), B = await table(), hp = hubPoint(c.hubs);
  if (dump.length) await build(c, B, dump, hp);
  gpsRows(c, B, hp);
  staleTrips(c, B);
  await B.flush();
  try { await require('./jnpt_plan').planTick(c, dump, B); } catch (e) { c.note.push('JNPT planning FAILED: ' + U.err(e)); }   // r4: last-mile lots / runs / fleet
  const live = B.live().filter((i) => open(B.get(i, 'status'))), cnt = (s) => live.filter((i) => B.get(i, 'status') === s).length;
  c.note.push('JNPT hub ' + live.length + ' open (coming ' + cnt(JH.ST.WAY) + ', at hub ' + (cnt(JH.ST.AT) + cnt(JH.ST.HELD)) + ', out ' + cnt(JH.ST.OUT) + ') ' + (U.now() - t0) + ' s');
}

/** own trucks · CN booked in the North (office or origin north of the latitude) · destination at JNPT / Dronagiri / CFS area */
async function build(c, B, dump, hp) {
  const RK = S.RK, now = c.now, look = now - cfgn('JNPT hub: CNs from last (days)', 10) * 86400, lat0 = cfgn('JNPT hub: booked north of latitude', 24.0);
  const kmArea = cfgn('JNPT hub: destination within (km)', 20), win = cfgn('JNPT hub: trip window (days)', 4) * 86400;
  const hireRx = new RegExp(cfgv('Market vehicle type words (regex)', 'HIRE|MARKET|ATTACH'), 'i');
  const north = {}, isNorth = async (q) => {
    const k = U.key(q); if (!k) return false; if (k in north) return north[k];
    let g = await geo(c, q); if (!g) { const g2 = await geo(c, String(q).replace(/[WE]$/i, '')); if (g2 !== false) g = g2; }
    return (north[k] = g === false ? false : !!(g && g.lat >= lat0));
  };
  const area = {}, inArea = async (q) => {
    const k = U.key(q); if (!k) return false; if (k in area) return area[k];
    if (AREA_RX.test(q)) return (area[k] = true);
    const g = await geo(c, q); if (g === false) return false;
    return (area[k] = !!(g && U.km(g.lat, g.lng, hp.lat, hp.lng) <= kmArea));
  };
  const byVeh = {}, lastCn = {}, ownSeen = {};
  // a truck that shows "Own" on any recent CN is ours: its other CNs typed "Hire" at a crossing branch still belong on its card
  for (const o of dump) {
    const t = String(U.g(o, RK.vtype)), ct = String(U.g(o, ['crossingvehicletype']));
    const a = U.veh(U.g(o, RK.veh)), b = U.veh(U.g(o, ['crossingvehicleno']));
    if (/own/i.test(t) && U.isVeh(a)) ownSeen[a] = 1;
    if (/own/i.test(ct) && U.isVeh(b)) ownSeen[b] = 1;
  }
  for (const o of dump) {
    if (/^n/i.test(String(U.g(o, RK.active) || 'Y'))) continue;
    const cn = String(U.g(o, RK.cn)).trim(), d = U.date(U.g(o, RK.cnDate)); if (!cn || !d || d < look) continue;
    let v = U.veh(U.g(o, RK.veh)), vt = String(U.g(o, RK.vtype));
    const cv = U.veh(U.g(o, ['crossingvehicleno'])), cvt = String(U.g(o, ['crossingvehicletype']));
    if (U.isVeh(cv) && cv !== v && /own/i.test(cvt)) { v = cv; vt = 'Own Vehicle'; }
    if (!U.isVeh(v)) continue;
    if (!lastCn[v] || d > lastCn[v].d) lastCn[v] = { d, cn, off: String(U.g(o, RK.office)) };
    if (!(c.veh[v] || ownSeen[v]) && (hireRx.test(vt) || !/own/i.test(vt))) continue;
    const dest = String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(), cons = String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim();
    const here = !!dest && (AREA_RX.test(dest + ' ' + cons) || (await inArea(dest)));   // LRs for other places (e.g. Pune) on the same truck are kept too
    const off = String(U.g(o, RK.office)).trim(), from = String(U.g(o, RK.from)).trim();
    if (!(await isNorth(off)) && !(await isNorth(from))) continue;
    const unl = U.date(U.g(o, ['unloaddate'])) || U.date(U.g(o, ['poddate'])) || U.date(U.g(o, ['receiveddate']));
    (byVeh[v] = byVeh[v] || []).push({ lr: cn, d, office: off, from, dest, cons, party: String(U.g(o, RK.party)).trim(), cnor: String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim(),
      pkgs: U.n0(U.g(o, RK.pkgs)), kg: U.n0(U.g(o, RK.wt)), ewb: String(U.g(o, RK.ewb)).replace(/\D/g, ''), unl: unl || '', reach: U.date(U.g(o, ['reachdate'])) || '', here });
  }
  const cnRow = {}; B.live().forEach((i) => String(B.get(i, 'cns')).split(/\s*,\s*/).forEach((x) => { if (x) cnRow[U.key(x)] = i; }));
  for (const v of Object.keys(byVeh)) {
    const list = byVeh[v].sort((a, b) => a.d - b.d), groups = [];
    list.forEach((x) => { const g = groups[groups.length - 1]; if (g && x.d - g[0].d <= win) g.push(x); else groups.push([x]); });
    for (const G of groups) {
      if (!G.some((x) => x.here)) continue;                           // a JNPT trip = at least one LR for the JNPT / Dronagiri area
      let i = -1; G.forEach((x) => { const j = cnRow[U.key(x.lr)]; if (i < 0 && j !== undefined && U.veh(B.get(j, 'vehicle_no')) === v) i = j; });
      const allUnl = G.every((x) => x.unl), maxUnl = allUnl ? Math.max(...G.map((x) => x.unl)) : 0;
      if (i < 0) {
        if (allUnl && now - maxUnl > 86400) continue;               // already done in ERP before the hub saw it
        const rk = (v + '|' + G[0].lr).slice(0, 80), have = B.find('row_key', rk);
        if (have > -1) i = have;                                      // same trip already loaded (matched by key, not by CN)
        else if (await D.one('SELECT id FROM jnpt_trips WHERE row_key=?', [rk])) continue;   // closed > 3 days ago, not loaded — don't re-add (24 Nov: "Duplicate entry … for key row_key" stopped every JNPT run)
        else {   // r8: a truck the desk added by hand (no ERP trip then) takes its ERP CNs when they come — no second card
          const dk = B.live().find((j) => U.veh(B.get(j, 'vehicle_no')) === v && /\|DESK\|/.test(String(B.get(j, 'row_key'))) && open(B.get(j, 'status')));
          i = dk !== undefined ? dk : B.append({ row_key: rk, vehicle_no: v, status: JH.ST.WAY, updated_at: now });
        }
      }
      const old = {}; lrsOf(B, i).forEach((x) => { old[U.key(x.lr)] = x; });
      const lrs = G.map((x) => Object.assign({}, x, old[U.key(x.lr)] ? { keep: old[U.key(x.lr)].keep || '', pkgsStay: old[U.key(x.lr)].pkgsStay || '' } : {}));
      Object.values(old).forEach((x) => { if (x.manual && !G.some((g) => U.key(g.lr) === U.key(x.lr))) lrs.push(x); });   // LRs the desk added (ERP CN shows another truck)
      const uq = (f) => U.uniq(G.map(f).filter(Boolean));
      B.set(i, 'cns', lrs.map((x) => x.lr).join(', ')); B.set(i, 'cn_count', lrs.length); B.set(i, 'lr_json', JSON.stringify(lrs)); B.set(i, 'first_cn_date', G[0].d);
      B.set(i, 'booking_office', uq((x) => x.office).join(' / ').slice(0, 200)); B.set(i, 'billing_party', uq((x) => x.party).join(' / ').slice(0, 400));
      B.set(i, 'consignee', uq((x) => x.cons).join(' / ').slice(0, 400)); B.set(i, 'destination', uq((x) => x.dest).join(' / ').slice(0, 300));
      B.set(i, 'pkgs', G.reduce((s, x) => s + x.pkgs, 0) || ''); B.set(i, 'weight_kg', G.reduce((s, x) => s + x.kg, 0) || '');
      autoFree(c, B, i, lrs, lastCn[v], G);
    }
  }
  B.live().forEach((i) => {                                         // close: free for 2 days, or out of the ERP window untouched
    const st = B.get(i, 'status'), fr = U.date(B.get(i, 'free_at')), d = U.date(B.get(i, 'first_cn_date'));
    if (st === JH.ST.FREE && fr && now - fr > 2 * 86400) { B.set(i, 'status', JH.ST.CLOSED); B.set(i, 'updated_at', now); }
    else if (open(st) && d && d < look - 2 * 86400 && !B.get(i, 'hub_in_at')) { B.set(i, 'status', JH.ST.CLOSED); B.set(i, 'flag', 'Closed: out of ERP window, never seen at the hub'); B.set(i, 'updated_at', now); }
  });
}
/** vehicle free without a tap: ERP unload / POD of the LRs that went on the truck, or a newer CN on the truck (reloaded) */
function autoFree(c, B, i, lrs, last, G) {
  const st = B.get(i, 'status'); if (!open(st)) return;
  const dec = B.get(i, 'decision'), now = c.now, maxD = Math.max(...G.map((x) => x.d));
  if (last && last.d > maxD + 3600 && !G.some((x) => U.key(x.lr) === U.key(last.cn))) { free(B, i, last.d, 'Auto · new CN ' + last.cn + (last.off ? ' (' + last.off + ')' : '')); return; }
  const onTruck = dec === JH.ACT.PART ? lrs.filter((x) => x.keep !== 'stay') : dec === JH.ACT.UNL ? [] : lrs;
  if (dec !== JH.ACT.UNL && dec !== JH.ACT.HOLD && onTruck.length && onTruck.every((x) => x.unl)) {
    free(B, i, Math.max(...onTruck.map((x) => x.unl)), 'Auto · ERP unload date' + (dec ? '' : ' (no hub tap)'));
    if (!dec) B.set(i, 'flag', 'Delivered in ERP — no hub decision was tapped');
  }
  void now;
}
function free(B, i, at, by) { B.set(i, 'status', JH.ST.FREE); B.set(i, 'free_at', at); B.set(i, 'free_by', String(by).slice(0, 160)); B.set(i, 'updated_at', U.now()); }

/** GPS: km to hub, arrival (inside the hub circle), left the hub, came back after delivery → free */
function gpsRows(c, B, hp) {
  const now = c.now, freshH = cfgn('GPS fresh within (hours)', 6);
  B.live().forEach((i) => {
    const st = B.get(i, 'status'); if (!open(st)) return;
    const pos = c.gps[U.veh(B.get(i, 'vehicle_no'))]; if (!pos) return;
    B.set(i, 'gps_now', String(pos.place || (pos.lat !== '' ? pos.lat + ', ' + pos.lng : '')).slice(0, 300)); B.set(i, 'gps_time', pos.time); B.set(i, 'gps_source', String(pos.src || '').slice(0, 30));
    if (pos.lat === '' || pos.lng === '') return;
    const k = U.km(pos.lat, pos.lng, hp.lat, hp.lng); B.set(i, 'km_to_hub', Math.round(k));
    if (now - pos.time > freshH * 3600) return;
    const d0 = U.date(B.get(i, 'first_cn_date')) || 0, areaKm = cfgn('JNPT hub: arrived when within (km)', 15);
    const ins = (k * 1000 <= hp.radius || k <= areaKm) && pos.time > d0;   // the JNPT / Dronagiri / CFS zone counts as arrived, not only the yard circle
    const mn = B.get(i, 'min_km'); if (mn === '' || mn === null || k < Number(mn)) { B.set(i, 'min_km', Math.round(k)); B.set(i, 'min_km_at', pos.time); }
    if (st === JH.ST.WAY && !B.get(i, 'hub_in_at')) {   // not coming any more: moving away, or an old trip whose truck is far up north
      const away = cfgn('JNPT hub: moving away by (km)', 150), oldD = cfgn('JNPT hub: old trip after (days)', 6), farKm = cfgn('JNPT hub: old trip and further than (km)', 600);
      const best = Number(B.get(i, 'min_km'));
      if (best !== '' && k > best + away) { free(B, i, pos.time, 'Auto · GPS moving away from JNPT (was ' + best + ' km, now ' + Math.round(k) + ' km)'); return; }
      if (d0 && now - d0 > oldD * 86400 && k > farKm) { free(B, i, pos.time, 'Auto · CN ' + Math.floor((now - d0) / 86400) + ' days old and truck ' + Math.round(k) + ' km away'); return; }
    }
    if (ins && !B.get(i, 'hub_in_at')) { B.set(i, 'hub_in_at', pos.time); B.set(i, 'hub_in_by', 'GPS'); if (st === JH.ST.WAY) B.set(i, 'status', JH.ST.AT); B.set(i, 'updated_at', now); }
    const out = U.date(B.get(i, 'hub_out_at'));
    if (!ins && B.get(i, 'hub_in_at') && !out && B.get(i, 'decision') && k > 2) { B.set(i, 'hub_out_at', pos.time); B.set(i, 'updated_at', now); }
    if (ins && st === JH.ST.OUT && out && pos.time - out > cfgn('JNPT hub: back at hub = free after (hours out)', 2) * 3600) free(B, i, pos.time, 'Auto · GPS back at the hub after delivery');
  });
}

/** an old trip (truck already went through the hub on it) must not show as "At hub" when the truck comes back on its next run.
 *  Closes an open, untapped trip when (a) ERP shows a JNPT-area LR reached / unloaded more than a day before the hub saw the truck,
 *  or (b) the truck reached the hub more than N days after the CN date (North → JNPT is 3–5 days; the CN of the new run is not in ERP yet). */
function staleTrips(c, B) {
  const maxDays = cfgn('JNPT hub: trip older than (days) at arrival = old trip', 7), gap = cfgn('JNPT hub: ERP unloaded before arrival by (hours) = old trip', 24) * 3600;
  B.live().forEach((i) => {
    const st = B.get(i, 'status'); if (!open(st) || B.get(i, 'decision')) return;
    const inAt = U.date(B.get(i, 'hub_in_at')), d0 = U.date(B.get(i, 'first_cn_date')); if (!inAt || !/^GPS/i.test(String(B.get(i, 'hub_in_by')))) return;
    const lrs = lrsOf(B, i), done = lrs.filter((x) => x.here).map((x) => Number(x.unl) || Number(x.reach) || 0).filter(Boolean), first = done.length ? Math.min(...done) : 0;
    let why = '';
    if (first && inAt - first > gap) why = 'ERP shows ' + lrs.filter((x) => x.here && (x.unl || x.reach)).map((x) => x.lr).join(', ') + ' unloaded ' + U.f(first) + ' — old trip, truck is back on a new run';
    else if (d0 && inAt - d0 > maxDays * 86400) why = 'CNs booked ' + U.f(d0).replace(/ \d.*$/, '') + ', truck at hub ' + Math.floor((inAt - d0) / 86400) + ' days later — old trip, new run not in ERP yet';
    if (!why) return;
    B.set(i, 'status', JH.ST.CLOSED); B.set(i, 'flag', ('Closed: ' + why).slice(0, 400)); B.set(i, 'updated_at', c.now);
  });
}

/* ============================================================================================== desk side */
function view(B, i, now) {
  const g = (h) => B.get(i, h), lrs = lrsOf(B, i), fr = U.date(g('free_at')), inAt = U.date(g('hub_in_at')), km = g('km_to_hub');
  return { key: g('row_key'), veh: g('vehicle_no'), status: g('status'), decision: g('decision'), decidedAt: g('decided_at') ? U.f(g('decided_at')) : '', decidedBy: g('decided_by'),
    date: U.f(g('first_cn_date')).replace(/ \d.*$/, ''), office: g('booking_office'), party: g('billing_party'), consignee: g('consignee'), dest: g('destination'), pkgs: g('pkgs'), kg: g('weight_kg'),
    place: g('gps_now'), gpsAt: g('gps_time') ? U.f(g('gps_time')) : '', gpsAge: g('gps_time') ? U.hrs(now - U.date(g('gps_time'))) : '', km: km === '' ? '' : Number(km),
    eta: km !== '' && Number(km) > 2 ? Math.round(Number(km) / cfgn('JNPT hub: average speed (km/h)', 40)) : '',
    inAt: inAt ? U.f(inAt) : '', inBy: g('hub_in_by'), hoursIn: inAt ? U.hrs(now - inAt) : '', outAt: g('hub_out_at') ? U.f(g('hub_out_at')) : '',
    holdReason: g('hold_reason'), holdUntil: g('hold_until') ? U.f(g('hold_until')) : '', freeAt: fr ? U.f(fr) : '', freeBy: g('free_by'), freeToday: !!(fr && U.ymd(fr) === U.ymd(now)),
    flag: g('flag'), note: g('note'),
    lrs: lrs.map((x) => ({ lr: x.lr, party: x.party, cons: x.cons, cnor: x.cnor, dest: x.dest, from: x.from, pkgs: x.pkgs, kg: x.kg, ewb: x.ewb, keep: x.keep || '', pkgsStay: x.pkgsStay || '', unl: x.unl ? U.f(x.unl) : '', manual: !!x.manual, erpVeh: x.erpVeh || '', part: !!x.part, pkgsAll: x.pkgsAll || '' })) };
}
async function data(R, A) {
  if (!A.user(R).doers.length) U.fail('Not allowed');
  const B = await table(), now = U.now(), rows = [];
  B.rows.forEach((r, i) => { if (r.__gone) return; const x = view(B, i, now); if (open(x.status) || x.freeToday) rows.push(x); });
  return { at: U.f(now), rows, holdReasons: JH.HOLD_REASONS, acts: Object.values(JH.ACT), mode: String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase() };
}
/** p = {key, who, act: here | decide | free | reopen | note, decision, lrs:[{lr, keep:'stay'|'go', pkgsStay}], reason, until, note} */
async function act(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), name = a.doer.name; let mailSnap = null; A.jact(a.doer, p.act);
  const res = await D.lock(async () => {
    const B = await table();
    if (String(p.act || '') === 'addtruck') {   // r8: truck is at the hub but ERP gave the board no North → JNPT trip for it
      const v = U.veh(p.veh), now = U.now(); if (!U.isVeh(v)) U.fail('Type the full vehicle number, e.g. RJ14GL5877');
      if (B.live().some((j) => U.veh(B.get(j, 'vehicle_no')) === v && open(B.get(j, 'status')))) U.fail(v + ' is already on the board — press ↻ and search again');
      const rk = (v + '|DESK|' + U.fmt(now, 'ymdHi')).slice(0, 80);
      B.append({ row_key: rk, vehicle_no: v, status: JH.ST.AT, hub_in_at: now, hub_in_by: 'Desk · ' + name, first_cn_date: now, cns: '', cn_count: 0, lr_json: '[]',
        flag: ('Added by ' + name + ' — ERP had no North → JNPT CN for this truck. Add its LRs with + LR.').slice(0, 300), updated_at: now, updated_by: name });
      await B.flush();
      await D.event({ at: now, hub: 'JNPT', who: name, login: a.user.email, trip_id: rk, vehicle: v, lr_no: '', action: 'JNPT · addtruck', reason: '', release_by: '', note: String(p.why || '').slice(0, 300) });
      return v + ' added at the JNPT hub. Now add its LRs (+ LR) and take the decision.';
    }
    const i = B.find('row_key', p.key); if (i < 0) U.fail('Truck not found — refresh the page');
    const now = U.now(), v = B.get(i, 'vehicle_no'), ac = String(p.act || ''), st = B.get(i, 'status'), lrs = lrsOf(B, i);
    let msg = '';
    const hereIfNot = () => { if (!B.get(i, 'hub_in_at')) { B.set(i, 'hub_in_at', now); B.set(i, 'hub_in_by', 'Desk · ' + name); } };
    if (ac === 'addlr') {
      const want = U.key(p.lr); if (want.length < 4) U.fail('Type the LR number');
      if (lrs.some((x) => U.key(x.lr).endsWith(want))) U.fail('That LR is already on ' + v);
      const RK = S.RK, hits = (await S.readDump()).filter((o) => U.key(U.g(o, RK.cn)).endsWith(want));
      if (!hits.length) U.fail('LR ' + p.lr + ' is not in ERP (last 15 days) — check the number');
      if (hits.length > 1) U.fail('More than one LR ends with ' + p.lr + ': ' + hits.slice(0, 4).map((o) => U.g(o, RK.cn)).join(', ') + ' — type the full LR');
      const o = hits[0], ev = U.veh(U.g(o, ['crossingvehicleno']) || U.g(o, RK.veh));
      const unl = U.date(U.g(o, ['unloaddate'])) || U.date(U.g(o, ['poddate'])) || U.date(U.g(o, ['receiveddate']));
      lrs.push({ lr: String(U.g(o, RK.cn)).trim(), d: U.date(U.g(o, RK.cnDate)), office: String(U.g(o, RK.office)).trim(), from: String(U.g(o, RK.from)).trim(),
        dest: String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(), cons: String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim(), party: String(U.g(o, RK.party)).trim(),
        cnor: String(U.g(o, ['consignor', 'cnrpmpartyname'])).trim(), pkgs: U.n0(U.g(o, RK.pkgs)), kg: U.n0(U.g(o, RK.wt)), ewb: String(U.g(o, RK.ewb)).replace(/\D/g, ''),
        unl: unl || '', manual: true, erpVeh: ev, addedBy: name, keep: '', pkgsStay: '' });
      const nl = lrs[lrs.length - 1], allP = Number(nl.pkgs) || 0, here = Math.round(Number(p.pkgs) || 0);   // part load: only some packages of the LR came on this truck
      if (here > 0 && (!allP || here < allP)) { nl.pkgsAll = allP; nl.part = true; if (allP && nl.kg) nl.kg = Math.round(nl.kg * here / allP); nl.pkgs = here; }
      B.set(i, 'lr_json', JSON.stringify(lrs)); B.set(i, 'cns', lrs.map((x) => x.lr).join(', ')); B.set(i, 'cn_count', lrs.length);
      B.set(i, 'pkgs', lrs.reduce((t, x) => t + (Number(x.pkgs) || 0), 0) || ''); B.set(i, 'weight_kg', lrs.reduce((t, x) => t + (Number(x.kg) || 0), 0) || '');
      msg = String(U.g(o, RK.cn)).trim() + ' added to ' + v + (nl.part ? ' · part load ' + nl.pkgs + ' of ' + nl.pkgsAll + ' pkgs' : '') + (ev && ev !== U.veh(v) ? ' · ERP still shows it on ' + ev + ' — booking office to correct the CN' : '');
    } else if (ac === 'droplr') {
      const k = U.key(p.lr), j = lrs.findIndex((x) => U.key(x.lr) === k && x.manual); if (j < 0) U.fail('Only LRs added on the desk can be removed');
      lrs.splice(j, 1); B.set(i, 'lr_json', JSON.stringify(lrs)); B.set(i, 'cns', lrs.map((x) => x.lr).join(', ')); B.set(i, 'cn_count', lrs.length); msg = p.lr + ' removed from ' + v;
    } else if (ac === 'here') {
      if (B.get(i, 'hub_in_at')) U.fail(v + ' is already checked in at ' + U.f(B.get(i, 'hub_in_at')));
      hereIfNot(); if (st === JH.ST.WAY) B.set(i, 'status', JH.ST.AT); msg = v + ' checked in at the JNPT hub · ' + U.f(now);
    } else if (ac === 'decide') {
      const d = String(p.decision || ''); if (!Object.values(JH.ACT).includes(d)) U.fail('Choose: Unloaded here, Direct delivery, Part unloaded or Hold');
      if (!open(st)) U.fail(v + ' is already ' + st + ' — reopen it first');
      let until = '';
      if (d === JH.ACT.HOLD) {
        until = U.date(String(p.until || '').replace('T', ' '));
        if (!p.reason || !until) U.fail('Hold needs a reason and the expected release time');
      }
      if (d === JH.ACT.PART) {
        const got = {}; (p.lrs || []).forEach((x) => { got[U.key(x.lr)] = x; });
        if (lrs.length < 2 && !(p.lrs || []).some((x) => Number(x.pkgsStay))) U.fail('One LR only: for a part unload type the packages that stay in the warehouse');
        lrs.forEach((x) => { const q = got[U.key(x.lr)] || {}; x.keep = q.keep === 'stay' ? 'stay' : q.keep === 'go' ? 'go' : ''; x.pkgsStay = q.pkgsStay === '' || q.pkgsStay == null ? '' : Number(q.pkgsStay) || 0; });
        const miss = lrs.filter((x) => !x.keep).map((x) => x.lr); if (miss.length) U.fail('Mark every LR "Stays" or "Goes": ' + miss.join(', '));
        if (!lrs.some((x) => x.keep === 'go') && !lrs.some((x) => x.pkgsStay)) U.fail('Nothing goes on the truck — that is "Unloaded here"');
        if (!lrs.some((x) => x.keep === 'stay') && !lrs.some((x) => x.pkgsStay)) U.fail('Nothing stays at the hub — that is "Direct delivery"');
      } else lrs.forEach((x) => { x.keep = d === JH.ACT.UNL ? 'stay' : d === JH.ACT.DIRECT ? 'go' : ''; x.pkgsStay = ''; });
      hereIfNot();
      B.set(i, 'lr_json', JSON.stringify(lrs)); B.set(i, 'decision', d); B.set(i, 'decided_at', now); B.set(i, 'decided_by', name);
      B.set(i, 'hold_reason', d === JH.ACT.HOLD ? String(p.reason) + (p.note ? ' — ' + p.note : '') : ''); B.set(i, 'hold_until', d === JH.ACT.HOLD ? until : '');
      if (d === JH.ACT.UNL) { free(B, i, now, name + ' · unloaded at hub'); msg = v + ' unloaded at the hub · vehicle free for the booking team.'; }
      else if (d === JH.ACT.HOLD) { B.set(i, 'status', JH.ST.HELD); msg = v + ' held at the hub till ' + U.f(until) + '.'; }
      else { B.set(i, 'status', JH.ST.OUT); B.set(i, 'hub_out_at', ''); msg = v + (d === JH.ACT.DIRECT ? ' out for direct delivery.' : ' part unloaded · ' + lrs.filter((x) => x.keep === 'stay').length + ' LR(s) stay, ' + lrs.filter((x) => x.keep === 'go').length + ' go on the truck.') + ' It turns "vehicle free" by itself when it comes back / ERP shows delivery.'; }
      B.set(i, 'flag', '');
    } else if (ac === 'free') {
      if (!open(st)) U.fail(v + ' is already ' + st);
      hereIfNot(); free(B, i, now, name); msg = v + ' is free · booking team can load it.';
    } else if (ac === 'reopen') {
      B.set(i, 'status', B.get(i, 'hub_in_at') ? JH.ST.AT : JH.ST.WAY); B.set(i, 'decision', ''); B.set(i, 'free_at', ''); B.set(i, 'free_by', ''); B.set(i, 'hold_reason', ''); B.set(i, 'hold_until', '');
      msg = v + ' reopened.';
    } else if (ac === 'note') { B.set(i, 'note', String(p.note || '').slice(0, 400)); msg = 'Note saved.'; }
    else U.fail('Unknown action');
    B.set(i, 'updated_at', now); B.set(i, 'updated_by', name); await B.flush();
    mailSnap = { ac, d: p.decision || '', v, st: B.get(i, 'status'), lrs: lrsOf(B, i), reason: B.get(i, 'hold_reason'), until: B.get(i, 'hold_until'), note: B.get(i, 'note'),
      inAt: B.get(i, 'hub_in_at'), office: B.get(i, 'booking_office'), place: B.get(i, 'gps_now'), msg, who: name, whoKey: a.doer.key, at: now };
    await D.event({ at: now, hub: 'JNPT', who: name, login: a.user.email, trip_id: B.get(i, 'row_key'), vehicle: v, lr_no: B.get(i, 'cns'),
      action: 'JNPT · ' + (ac === 'decide' ? p.decision : ac), reason: p.reason || '', release_by: ac === 'decide' && p.decision === JH.ACT.HOLD ? U.date(String(p.until || '').replace('T', ' ')) || '' : '',
      note: ac === 'decide' && p.decision === JH.ACT.PART ? lrs.map((x) => x.lr + ':' + x.keep + (x.pkgsStay ? '(' + x.pkgsStay + ' stay)' : '')).join(' ') : String(p.note || '') });
    return msg;
  });
  if (mailSnap) { try { await tapMail(mailSnap); } catch (e) { await D.log('MAIL J1', 'failed: ' + U.err(e), 0, 'failed'); } }
  if (mailSnap && mailSnap.ac === 'decide' && mailSnap.d && mailSnap.d !== JH.ACT.HOLD) {   // r6: party mail DRAFT (shipper / CHA) — shown on the Mails tab, sent only by hand
    try { await require('./jnpt_mail').draft({ kind: 'ARRIVED', ref: p.key, veh: mailSnap.v, decision: mailSnap.d, at: mailSnap.at, who: mailSnap.who, lrs: mailSnap.lrs.map((x) => ({ lr: x.lr, cnor: x.cnor, party: x.party, cons: x.cons, pkgs: x.pkgs, kg: x.kg, keep: x.keep })) }); } catch (e) { await D.log('MAIL JP', 'draft failed: ' + U.err(e), 0, 'failed'); }
  }
  return res;
}
/** J1 · one mail per JNPT tap — what was tapped, by whom, and every LR with where it went */
async function tapMail(m) {
  const esc = Ml.esc, what = m.ac === 'decide' ? m.d : { here: 'Checked in at the hub', free: 'Vehicle free', reopen: 'Reopened (wrong tap)', note: 'Note', addlr: 'Missing LR added', droplr: 'LR removed' }[m.ac] || m.ac;
  const where = (x) => (x.keep === 'stay' ? 'Stays at hub' + (x.pkgsStay ? '' : '') : x.keep === 'go' ? 'Goes on truck' + (x.pkgsStay ? ' · ' + x.pkgsStay + ' pkgs stay' : '') : '—');
  const rows = m.lrs.map((x) => [esc(x.lr), esc(x.party), esc(x.cons) + ' → <b>' + esc(x.dest) + '</b>', esc(x.pkgs || '—'), esc(x.kg || '—'), esc(where(x))]);
  const kvs = [['Truck', esc(m.v)], ['Tapped', '<b>' + esc(what) + '</b> by ' + esc(m.who) + ' · ' + U.f(m.at)], ['Status now', esc(m.st)]];
  if (m.inAt) kvs.push(['Reached hub', U.f(m.inAt)]);
  if (m.d === JH.ACT.HOLD) kvs.push(['Hold', esc(m.reason) + ' · till ' + U.f(m.until)]);
  if (m.ac === 'note' && m.note) kvs.push(['Note', esc(m.note)]);
  if (m.office) kvs.push(['Booked by', esc(m.office)]);
  if (m.place) kvs.push(['GPS', esc(m.place)]);
  const body = Ml.p('Dear team,') + Ml.p(esc(m.msg)) + Ml.kv(kvs) + Ml.h('LRs on the truck · ' + m.lrs.length) +
    Ml.table(['LR', 'Party', 'Consignee → place', 'Pkgs', 'Kg', 'At the hub'], rows) + Ml.pageLink();
  await Ml.send('J1', { subject: 'JNPT hub – ' + m.v + ' – ' + what + ' – ' + m.lrs.length + ' LR' + (m.lrs.length === 1 ? '' : 's'), kicker: 'JNPT HUB · ' + U.day(m.at),
    title: 'JNPT HUB · ' + String(what).toUpperCase(), titleRed: m.v, body, signer: m.whoKey, suffix: 'BRL JNPT Hub', to: ((Mst.get().doers || {})[m.whoKey] || {}).mail || '',
    glossary: 'Sent by the hub desk (bestroadways.com/hub) the moment the tap was saved. Unloaded here = all cargo in our warehouse, truck free. Direct delivery = whole truck goes on. Part unloaded = LRs marked "Stays at hub" are in our warehouse, the rest go on the truck. Hold = truck waits at the hub.' });
}
/** r8 (25 Nov 2026, JNPT team call) · "the truck reached but is not on the board" — says why, CN by CN, using the same rules as build() */
async function why(R, A, q) {
  if (!A.user(R).doers.length) U.fail('Not allowed');
  const k = U.key(q); if (k.length < 4) U.fail('Type at least 4 letters / digits of the vehicle');
  const M = Mst.get(), RK = S.RK, now = U.now(), days = cfgn('JNPT hub: CNs from last (days)', 10), look = now - days * 86400, lat0 = cfgn('JNPT hub: booked north of latitude', 24.0);
  const kmArea = cfgn('JNPT hub: destination within (km)', 20), hp = hubPoint(M.hubs), c = { hubs: M.hubs, now };
  let gps = {}; try { gps = await S.gps(M.veh); } catch (e) { /* GPS down: still explain from ERP */ }
  const dump = await S.readDump(), vOf = (o) => [U.veh(U.g(o, RK.veh)), U.veh(U.g(o, ['crossingvehicleno']))];
  const seen = {}; Object.keys(M.veh || {}).concat(Object.keys(gps)).forEach((v) => { seen[U.veh(v)] = 1; }); dump.forEach((o) => vOf(o).forEach((v) => { if (v) seen[v] = 1; }));
  const vs = Object.keys(seen).filter((v) => U.isVeh(v) && U.key(v).includes(k)).slice(0, 3);
  if (!vs.length) return [{ veh: q, reasons: ['No vehicle with "' + q + '" in the fleet master, GPS or ERP — check the number.'], cns: [], canAdd: false }];
  const out = [];
  for (const v of vs) {
    const g = gps[v], km = g && g.lat !== '' && g.lng !== '' ? Math.round(U.km(g.lat, g.lng, hp.lat, hp.lng)) : '';
    const trips = await D.all('SELECT row_key, status, flag, free_by FROM jnpt_trips WHERE vehicle_no=? ORDER BY id DESC LIMIT 3', [v]), openT = trips.find((t) => open(t.status));
    const cns = [];
    for (const o of dump) {
      if (!vOf(o).includes(v)) continue;
      const d = U.date(U.g(o, RK.cnDate)); if (!d || d < now - 20 * 86400) continue;
      const vt = String(U.g(o, RK.vtype)), cvt = String(U.g(o, ['crossingvehicletype'])), off = String(U.g(o, RK.office)).trim(), from = String(U.g(o, RK.from)).trim();
      const dest = String(U.g(o, ['tcmcityname']) || U.g(o, RK.to)).trim(), cons = String(U.g(o, RK.consignee) || U.g(o, ['cnepmpartyname'])).trim(), no = [];
      if (d < look) no.push('older than ' + days + ' days');
      if (!(M.veh || {})[v] && !/own/i.test(vt + ' ' + cvt)) no.push('vehicle typed "' + (vt || 'blank') + '", not Own, and not in the fleet master');
      const gO = await geo(c, off), gF = await geo(c, from);
      if (!(gO && gO.lat >= lat0) && !(gF && gF.lat >= lat0)) no.push('booked at ' + (off || '?') + ' from ' + (from || '?') + ' — not a North branch' + (gO === false || gF === false ? ' (place not looked up yet, try again in 10 min)' : ''));
      let here = AREA_RX.test(dest + ' ' + cons); if (!here && dest) { const gD = await geo(c, dest); here = !!(gD && U.km(gD.lat, gD.lng, hp.lat, hp.lng) <= kmArea); }
      if (!here) no.push('to ' + (dest || '?') + ' — not JNPT / Dronagiri / CFS area');
      cns.push({ cn: String(U.g(o, RK.cn)).trim(), d, date: U.f(d), office: off, dest, ok: !no.length, why: no.join(' · ') });
    }
    cns.sort((x, y) => y.d - x.d);
    const reasons = [];
    if (openT) reasons.push('It is on the board: ' + openT.status + ' — press ↻ and search again.');
    else {
      if (!cns.length) reasons.push('ERP has no CN on ' + v + ' in the last 20 days — the booking branch has not made the CN yet, or typed another vehicle number.');
      else if (!cns.some((x) => x.ok)) reasons.push('ERP has CNs on ' + v + ', but none is a North → JNPT trip (reason under each CN).');
      else reasons.push('ERP has a North → JNPT CN — it will come on the board at the next robot run (10 min).');
      const last = trips[0]; if (last && !open(last.status)) reasons.push('Last JNPT trip: ' + last.status + (last.flag ? ' · ' + last.flag : '') + (last.free_by ? ' · ' + last.free_by : ''));
    }
    out.push({ veh: v, own: !!(M.veh || {})[v], gps: g ? String(g.place || '') + (g.time ? ' · ' + U.f(g.time) : '') : '', km, reasons, canAdd: !openT,
      cns: cns.slice(0, 6).map((x) => ({ cn: x.cn, date: x.date, office: x.office, dest: x.dest, ok: x.ok, why: x.why })) });
  }
  return out;
}
/** command line check: node cli.js jnpt → builds the board from today's ERP + GPS and prints it (writes the jnpt_trips table, no mails) */
async function preview(H) {
  const c = await H.ctx(); c.note = [];
  c.gps = await S.gps(Mst.get().veh); const dump = await S.readDump(); c.note.push('ERP ' + dump.length + ' CNs · GPS ' + Object.keys(c.gps).length);
  await D.lock(async () => { const B = await table(); await build(c, B, dump, hubPoint(c.hubs)); gpsRows(c, B, hubPoint(c.hubs)); await B.flush(); }, 60);
  const B = await table(), now = U.now(), out = [c.note.join(' · '), 'hub point ' + JSON.stringify(hubPoint(c.hubs))];
  B.live().forEach((i) => { const x = view(B, i, now); if (open(x.status) || x.freeToday) out.push([x.veh, x.status, x.km === '' ? '—' : x.km + ' km', x.lrs.length + ' LR', x.dest.slice(0, 40), x.place.slice(0, 40), x.gpsAt].join(' | ')); });
  return out.join('\n');
}
module.exports = { JH, jnptTick, data, act, preview, hubPoint, tapMail, why };
