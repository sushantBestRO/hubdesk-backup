'use strict';
/* BRL Hub Desk · release 17 · JNPT desk → NORTH TRUCK REQUESTS (27 Nov 2026, Director)
   Studied: "BEST Import group" (≈2,000 msgs / 12 months) and "Best Dronagiri Booking" (≈900). Both are the same loop:
   a North branch asks "Nhava Sheva → Mundka, 20 ft, 18 t, loading tomorrow, rate please / send the vehicle", the West side
   (Vinod Saharan, Yogesh Dhull, Vinod Godara, Dharmender, Vikas Sharma) answers with a rate or "RJ14GT2377 MO 98287…".
   Negative MIS from the chats: 37 of 112 vehicle asks never got a vehicle no. in the group; 16 of 87 rate asks no rate;
   a third waited > 4 h; weight / vehicle type / exact place often missing.
   Now one card per request (RJ F.M.S: the tap is the record, the robot types the message):
     NEW    card saved only with the FULL KIT (exact from + to, weight, vehicle type, loading date, branch) — RJ full-kit gate
     RATE   market rate given (amount + who) when no own truck
     ALLOT  vehicle + driver mobile (own / line truck / market)
     PLACE  loaded + e-way bill → mail to the requesting branch (J9)
     CANCEL with reason
   Every step is posted to the chosen WhatsApp group ("BEST Import group" / "Best Dronagiri Booking") from the hub desk number,
   and a card with no vehicle gets *Reminder 1 / 2 / 3* in the group every "… reminder every (hours)" (2) — Mon–Sat 8–20. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail'), cfg = require('../config');
const { cfgv, cfgn } = Mst;
const W = () => require('./wagroup');
const TAG = 'WA group NORTH';
const TYPES = ['20 ft', '40 ft', '32 ft SXL', '32 ft MXL', '32 ft XXXL', 'Triple axle', 'Open / side-open', 'Other'];
const KINDS = ['Import loaded container', 'Import destuffed / LCL', 'Domestic', 'Export'];
const GROUPS = { IMPORT: () => String(cfgv('North request group 1 name', 'BEST Import group')).trim(), BOOKING: () => String(cfgv('North request group 2 name', 'Best Dronagiri Booking')).trim(), DRYFRUIT: () => String(cfgv('North request group 3 name', 'Dry fruit group')).trim(), SURAT: () => String(cfgv('North request group 4 name', 'Surat group')).trim() };   // r17: ~600 dry-fruit loads a year (Surender, Keshav)
/* r17b (Director: "don't make the app confusing"): nobody picks a group — the robot decides from the request itself */
const DRY = /badam|almond|walnut|akhrot|cashew|kaju|pista|clove|raisin|kishmish|anjeer|fig|dates|khajur|dry ?fruit|apricot|gambier/i;
const KAPDA = /kapda|kapada|cloth|fabric|textile|saree|sari|yarn|suiting|shirting|grey cloth|polyester|viscose|denim|garment/i;
function pickGroup(r) {
  const parties = String(cfgv('Dry fruit parties (comma list)', 'Surender, Kalpna Shipping, R B Ag, Raghu Enterprise, SKB Nuts, Bhagirathi Mutha')).split(',').map((x) => U.key(x)).filter(Boolean);
  const txt = [r.party, r.note, r.cha_contact].join(' ');
  if (DRY.test(txt) || parties.some((k) => k && U.key(r.party).includes(k))) return 'DRYFRUIT';
  if (KAPDA.test(txt) || /surat|vapi/i.test(r.from_place)) return 'SURAT';   // kapda loads from Dronagiri / Vapi / Surat
  if (/kalamboli|bhiwandi|w\/h|warehouse|khopoli|turbhe|taloja/i.test(r.from_place) && !/cfs|port|nhava|jnpt|yard/i.test(r.from_place)) return 'BOOKING';
  return 'IMPORT';
}
const STATES = /^(maharashtra|gujarat|rajasthan|haryana|punjab|delhi ncr|uttar pradesh|up|mp|madhya pradesh|uttarakhand|north|north india|south)$/i;

const DDL = `CREATE TABLE IF NOT EXISTS jnpt_indents (
  id INT AUTO_INCREMENT PRIMARY KEY, req_no VARCHAR(20) NOT NULL, grp VARCHAR(12) DEFAULT 'IMPORT', status VARCHAR(20) DEFAULT 'Open',
  office VARCHAR(60) DEFAULT '', party VARCHAR(120) DEFAULT '', from_place VARCHAR(120) DEFAULT '', to_place VARCHAR(120) DEFAULT '',
  weight_kg INT DEFAULT 0, veh_type VARCHAR(30) DEFAULT '', kind VARCHAR(40) DEFAULT '', load_on DATETIME NULL, cha_contact VARCHAR(120) DEFAULT '', note VARCHAR(400) DEFAULT '',
  rate INT DEFAULT 0, rate_by VARCHAR(80) DEFAULT '', rate_at DATETIME NULL,
  source VARCHAR(10) DEFAULT '', vehicle_no VARCHAR(20) DEFAULT '', driver VARCHAR(60) DEFAULT '', driver_mobile VARCHAR(20) DEFAULT '', allot_at DATETIME NULL, allot_by VARCHAR(80) DEFAULT '',
  eway_no VARCHAR(40) DEFAULT '', placed_at DATETIME NULL, placed_by VARCHAR(80) DEFAULT '', cancel_reason VARCHAR(200) DEFAULT '',
  reminders INT DEFAULT 0, last_rem_at DATETIME NULL, created_at DATETIME NOT NULL, created_by VARCHAR(80) DEFAULT '', updated_at DATETIME NULL,
  UNIQUE KEY u_no (req_no), KEY k_status (status)) DEFAULT CHARSET=utf8mb4`;
let made = false;
async function table() { if (!made) { await D.q(DDL); made = true; } }

const t = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n || 60);
const live = () => /^SEND$/i.test(String(cfgv('North request group posts (DRAFT / SEND)', 'SEND')).trim());
const mob = (s) => { const d = String(s || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d : ''; };
const vno = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function window_(now) {
  const d = new Date(new Date(now * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })), m = String(cfgv('JNPT group posting hours (HH-HH)', '8-20')).match(/(\d{1,2})\D+(\d{1,2})/);
  return d.getDay() !== 0 && d.getHours() >= (m ? +m[1] : 8) && d.getHours() < (m ? +m[2] : 20);
}

/* ---------------------------------------------------------------- group lookup by name (cached a day, like r12) */
async function gid(grp) {
  const name = (GROUPS[grp] || GROUPS.IMPORT)(), key = 'NORTH_WAG_' + grp, k = await D.kvJson(key, null);
  if (k && k.id && k.name === name && U.now() - k.at < 86400) return k;
  if (k && !k.id && k.name === name && U.now() - k.at < 6 * 3600) return { id: '' };
  let id = '', phone = '';
  try {
    let list = [String(cfg.mt_phone_id || '')];
    try { if (cfg.mt_product_id && cfg.mt_api_key) { const r = await fetch('https://api.maytapi.com/api/' + String(cfg.mt_product_id).trim() + '/listPhones', { headers: { 'x-maytapi-key': String(cfg.mt_api_key).trim() } }); const j = await r.json(); list = list.concat((Array.isArray(j) ? j : j.data || []).map((p) => String(p.id))); } } catch (e) { /* phone list optional */ }
    for (const p of U.uniq(list.filter(Boolean))) { let g = []; try { g = await W().groups(p); } catch (e) { continue; } const hit = g.find((x) => U.key(x.name) === U.key(name)) || g.find((x) => U.key(x.name).includes(U.key(name))); if (hit) { id = hit.id; phone = p; break; } }
  } catch (e) { await D.log(TAG, 'group lookup failed: ' + U.err(e), 0, 'warn'); }
  const o = { id, phone, name, at: U.now() }; await D.kvSet(key, JSON.stringify(o));
  await D.log(TAG, id ? 'group "' + name + '" = ' + id : 'group "' + name + '" not found — add a Maytapi number of the hub desk to it', 0, id ? 'ok' : 'warn');
  return o;
}
async function post(r, text, why) {
  const g = await gid(r.grp || 'IMPORT'); if (!g.id) { await D.log(TAG, 'no group · ' + why + ' · ' + text.slice(0, 120), 0, 'warn'); return 'NO GROUP'; }
  const tag = String(cfgv('JNPT group post tag', '🤖 BRL hub desk app')).trim();
  return W().post((tag ? tag + '\n' : '') + text, why, { gid: g.id, live: live(), phone: g.phone || cfg.mt_phone_id, tag: TAG });
}
const head = (r) => '*' + r.req_no + '* · ' + t(r.from_place, 40) + ' → *' + t(r.to_place, 40) + '*\n' + [r.veh_type, r.weight_kg ? (Math.round(r.weight_kg / 100) / 10) + ' t' : '', r.kind, r.load_on ? 'loading ' + U.fmt(U.date(r.load_on), 'd/m') : ''].filter(Boolean).join(' · ') + (r.party ? '\nParty: ' + t(r.party, 50) : '') + (r.office ? '\n@' + t(r.office, 30) + ' office' : '');
const textNew = (r) => '🆕 Truck request ' + head(r) + (r.cha_contact ? '\nCHA / contact: ' + t(r.cha_contact, 60) : '') + (r.note ? '\nNote: ' + t(r.note, 120) : '') + '\n— ' + t(r.created_by, 30);
const textRate = (r) => '💰 Rate ' + head(r) + '\n*₹' + Number(r.rate).toLocaleString('en-IN') + '* (market) — ' + t(r.rate_by, 40) + '\nConfirm to place the vehicle.';
const textAllot = (r) => '🚛 Vehicle ' + head(r) + '\n*' + r.vehicle_no + '*' + (r.source ? ' (' + r.source.toLowerCase() + ')' : '') + (r.driver_mobile ? ' · Driver ' + (r.driver ? t(r.driver, 20) + ' ' : '') + r.driver_mobile : '') + '\n— ' + t(r.allot_by, 30);
const textPlace = (r) => '✅ Loaded ' + head(r) + '\n*' + r.vehicle_no + '*' + (r.eway_no ? ' · e-way bill ' + r.eway_no : '') + (r.driver_mobile ? ' · Driver ' + r.driver_mobile : '') + '\n— ' + t(r.placed_by, 30);
const textCancel = (r) => '✖️ Request cancelled ' + head(r) + '\nReason: ' + t(r.cancel_reason, 120);
const textRem = (r, n) => '*Reminder ' + n + '* · still no vehicle\n' + head(r) + (r.rate ? '\nRate given: ₹' + Number(r.rate).toLocaleString('en-IN') : '') + '\nRequested ' + U.f(U.date(r.created_at));

async function branchMail(r, what) {
  try {
    const JB = require('./jnpt_branch'), m = r.office ? JB.officeMail(r.office) : null;
    const body = Ml.p(what) + Ml.kv([['Request', r.req_no], ['From → to', r.from_place + ' → ' + r.to_place], ['Vehicle type', r.veh_type], ['Weight', r.weight_kg + ' kg'], ['Loading', r.load_on ? U.fmt(U.date(r.load_on), 'd M Y') : ''], ['Party', r.party], ['Vehicle', r.vehicle_no], ['Driver', [r.driver, r.driver_mobile].filter(Boolean).join(' ')], ['E-way bill', r.eway_no], ['Rate', r.rate ? '₹' + r.rate + ' (' + r.rate_by + ')' : '']].filter((x) => x[1]));
    await Ml.send('J9', { to: m ? m.to : '', cc: m ? m.cc : '', subject: 'JNPT → ' + t(r.to_place, 30) + ' – ' + r.req_no + ' – ' + what.replace(/<[^>]+>/g, '') + (r.vehicle_no ? ' – ' + r.vehicle_no : ''), kicker: 'JNPT HUB · TRUCK REQUEST', title: what.replace(/<[^>]+>/g, '').toUpperCase(), titleRed: r.vehicle_no || r.req_no, body, suffix: 'BRL JNPT Hub' });
  } catch (e) { await D.log('MAIL J9', 'failed: ' + U.err(e), 0, 'failed'); }
}

/* ---------------------------------------------------------------- page data */
async function data(R, A) {
  if (!A.user(R).doers.length) U.fail('Not allowed'); await table();
  const rows = await D.all("SELECT * FROM jnpt_indents WHERE status NOT IN ('Placed','Cancelled') OR updated_at > NOW() - INTERVAL 2 DAY ORDER BY id DESC LIMIT 200");
  const now = U.now();
  return { at: U.f(now), types: TYPES, kinds: KINDS, groups: Object.keys(GROUPS).map((k) => ({ k, name: GROUPS[k]() })),
    rows: rows.map((r) => ({ id: r.id, no: r.req_no, grp: r.grp, gname: (GROUPS[r.grp] || GROUPS.IMPORT)(), st: r.status, office: r.office, party: r.party, from: r.from_place, to: r.to_place, kg: r.weight_kg, type: r.veh_type, kind: r.kind,
      load: r.load_on ? U.fmt(U.date(r.load_on), 'd/m') : '', cha: r.cha_contact, note: r.note, rate: r.rate, rateBy: r.rate_by, src: r.source, veh: r.vehicle_no, driver: r.driver, dmob: r.driver_mobile,
      eway: r.eway_no, rem: r.reminders, by: r.created_by, at: U.f(U.date(r.created_at)), waitH: r.allot_at ? '' : Math.floor((now - U.date(r.created_at)) / 3600), why: r.cancel_reason })) };
}

/* ---------------------------------------------------------------- taps. p = {who, act: new | rate | allot | place | cancel | reopen, id, ...} */
async function act(R, A, p) {
  p = p || {}; const a = A.allowed(R, 'JNPT', p.who), name = a.doer.name; await table();
  const now = U.now(), ac = String(p.act || '');
  if (ac === 'new') {
    const from = t(p.from, 120), to = t(p.to, 120), kg = Math.round(Number(String(p.kg || '').replace(/[^\d.]/g, '')) || 0), type = TYPES.includes(p.type) ? p.type : '', office = t(p.office, 60).toUpperCase();
    const miss = [];   // RJ full kit: no rate or vehicle is asked for without these
    if (from.length < 3 || STATES.test(from)) miss.push('exact loading place (not just a state)');
    if (to.length < 3 || STATES.test(to)) miss.push('exact delivery place (not just a state)');
    if (!kg) miss.push('weight (kg)'); if (!type) miss.push('vehicle type'); if (!office) miss.push('requesting branch');
    const load = String(p.load || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!load) miss.push('loading date');
    if (miss.length) U.fail('Full kit missing: ' + miss.join(', ') + '.');
    const day = U.fmt(now, 'ymd'), n = (await D.one('SELECT COUNT(*) AS n FROM jnpt_indents WHERE req_no LIKE ?', ['NR' + day + '%'])).n + 1;
    const r = { req_no: 'NR' + day + '-' + String(n).padStart(2, '0'), grp: 'IMPORT', office, party: t(p.party, 120), from_place: from, to_place: to, weight_kg: kg, veh_type: type, kind: KINDS.includes(p.kind) ? p.kind : '',
      load_on: load[0] + ' 08:00:00', cha_contact: t(p.cha, 120), note: t(p.note, 400), created_by: name };
    r.grp = pickGroup(r);
    await D.q('INSERT INTO jnpt_indents (req_no, grp, status, office, party, from_place, to_place, weight_kg, veh_type, kind, load_on, cha_contact, note, created_at, created_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),?,NOW())',
      [r.req_no, r.grp, 'Open', r.office, r.party, r.from_place, r.to_place, r.weight_kg, r.veh_type, r.kind, r.load_on, r.cha_contact, r.note, r.created_by]);
    const res = await post(r, textNew(r), 'request ' + r.req_no);
    await D.event({ at: now, hub: 'JNPT', who: name, login: a.user.email, trip_id: r.req_no, vehicle: '', lr_no: '', action: 'North truck request · new', note: r.from_place + ' → ' + r.to_place + ' · ' + r.veh_type + ' · ' + kg + ' kg' });
    return r.req_no + ' saved' + (res === 'NO GROUP' ? '.' : ' and posted in ' + GROUPS[r.grp]() + '.');
  }
  const r = await D.one('SELECT * FROM jnpt_indents WHERE id=?', [Number(p.id)]); if (!r) U.fail('Request not found — refresh');
  const ev = (what, note) => D.event({ at: now, hub: 'JNPT', who: name, login: a.user.email, trip_id: r.req_no, vehicle: r.vehicle_no || '', lr_no: '', action: 'North truck request · ' + what, note: note || '' });
  if (ac === 'rate') {
    const rate = Math.round(Number(String(p.rate || '').replace(/[^\d]/g, '')) || 0), by = t(p.by || name, 80); if (!rate) U.fail('Type the rate');
    await D.q("UPDATE jnpt_indents SET rate=?, rate_by=?, rate_at=NOW(), status=IF(status='Open','Rate given',status), updated_at=NOW() WHERE id=?", [rate, by, r.id]);
    Object.assign(r, { rate, rate_by: by }); await post(r, textRate(r), 'rate ' + r.req_no); await ev('rate', '₹' + rate + ' · ' + by); return 'Rate posted.';
  }
  if (ac === 'allot') {
    const v = vno(p.veh); if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/.test(v)) U.fail('Type the vehicle no. (e.g. RJ14GT2377)');
    const dm = mob(p.dmob); if (!dm) U.fail('Type the driver mobile (10 digits)');
    const src = /^(OWN|LINE|MARKET)$/.test(String(p.src || '').toUpperCase()) ? String(p.src).toUpperCase() : 'OWN';
    await D.q("UPDATE jnpt_indents SET source=?, vehicle_no=?, driver=?, driver_mobile=?, allot_at=NOW(), allot_by=?, status='Allotted', updated_at=NOW() WHERE id=?", [src, v, t(p.driver, 60), dm, name, r.id]);
    Object.assign(r, { source: src, vehicle_no: v, driver: t(p.driver, 60), driver_mobile: dm, allot_by: name });
    await post(r, textAllot(r), 'allot ' + r.req_no); await branchMail(r, 'Vehicle allotted'); await ev('vehicle allotted', v + ' · ' + dm); return v + ' posted to the group and mailed to ' + (r.office || 'the branch') + '.';
  }
  if (ac === 'place') {
    if (!r.vehicle_no) U.fail('Allot the vehicle first');
    const ew = String(p.eway || '').replace(/\D/g, ''); if (ew && ew.length !== 12) U.fail('E-way bill no. has 12 digits');
    await D.q("UPDATE jnpt_indents SET eway_no=?, placed_at=NOW(), placed_by=?, status='Placed', updated_at=NOW() WHERE id=?", [ew, name, r.id]);
    Object.assign(r, { eway_no: ew, placed_by: name }); await post(r, textPlace(r), 'placed ' + r.req_no); await branchMail(r, 'Vehicle loaded'); await ev('loaded', ew ? 'e-way bill ' + ew : ''); return 'Loaded — posted and mailed.';
  }
  if (ac === 'cancel') {
    const why = t(p.why, 200); if (!why) U.fail('Write why');
    await D.q("UPDATE jnpt_indents SET status='Cancelled', cancel_reason=?, updated_at=NOW() WHERE id=?", [why, r.id]); r.cancel_reason = why;
    await post(r, textCancel(r), 'cancel ' + r.req_no); await ev('cancelled', why); return 'Cancelled.';
  }
  if (ac === 'reopen') { await D.q("UPDATE jnpt_indents SET status=IF(vehicle_no<>'','Allotted',IF(rate>0,'Rate given','Open')), placed_at=NULL, updated_at=NOW() WHERE id=?", [r.id]); await ev('reopened'); return 'Reopened.'; }
  U.fail('Unknown action');
}

/* ---------------------------------------------------------------- robot: reminders in the group for cards with no vehicle */
async function tick(c) {
  await table(); const now = c.now; if (!window_(now)) return;
  const every = cfgn('North request reminder every (hours)', 2), max = cfgn('North request reminders (max)', 3);
  const rows = await D.all("SELECT * FROM jnpt_indents WHERE status IN ('Open','Rate given') AND reminders < ? AND created_at < FROM_UNIXTIME(?) AND (last_rem_at IS NULL OR last_rem_at < FROM_UNIXTIME(?)) ORDER BY id LIMIT 10", [max, now - every * 3600, now - every * 3600]);
  for (const r of rows) {
    const n = r.reminders + 1;
    await post(r, textRem(r, n), 'reminder ' + n + ' ' + r.req_no);
    await D.q('UPDATE jnpt_indents SET reminders=?, last_rem_at=NOW() WHERE id=?', [n, r.id]);
  }
  if (rows.length) c.note.push('North truck requests: ' + rows.length + ' reminder(s) posted');
}

module.exports = { data, act, tick, table, TYPES, KINDS };
