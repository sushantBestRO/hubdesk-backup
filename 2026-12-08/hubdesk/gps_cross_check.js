'use strict';
/* GPS cross-check (4 Dec 2026, Director: "if Fleetx is not there on their vehicles, check GTropy on the same vehicle numbers").
   node gps_cross_check.js        → for every truck in tab "Fleet GPS gaps": what Fleetx says and what GTropy says (every GTropy token in config),
                                    also near-matches (GTropy number written differently, same last 4 digits).
   node gps_cross_check.js --fix  → where GTropy is live (< 24 h) and Fleetx is not: Vehicle Master col E (GPS device) := GTROPY. Read-only otherwise. */
const U = require('./src/util'), G = require('./src/google'), cfg = require('./src/config');
const fix = process.argv.includes('--fix'), id = U.sheetId(cfg.hub_sheet_id), now = U.now(), age = (t) => (t ? Math.round((now - t) / 360) / 10 : null);
(async () => {
  const gap = (await G.get(id, "'Fleet GPS gaps'!A4:E1000", true)).map((r) => ({ v: U.veh(r[0]), dev: String(r[2] || ''), prob: String(r[4] || '') })).filter((x) => x.v);
  // Fleetx
  const fx = {}, tok = (String(cfg.fleetx_token || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [String(cfg.fleetx_token || '').trim()])[0];
  if (tok) { const r = await G.http('GET', 'https://api.fleetx.io/api/v1/analytics/live', { Authorization: 'bearer ' + tok }, null, 60);
    try { (JSON.parse(r.body).vehicles || []).forEach((x) => { fx[U.veh(x.vehicleNumber)] = { t: x.lastUpdatedAt ? Math.floor(Number(x.lastUpdatedAt) / 1000) : null, place: String(x.address || '').slice(0, 40), st: x.currentStatus || '' }; }); } catch (e) { console.log('Fleetx read failed: HTTP ' + r.code); } }
  // GTropy, every company token
  const gt = {}, raw = {}, toks = String(cfg.gtropy_company_tokens || '').split(/[,\s]+/).filter(Boolean);
  for (let k = 0; k < toks.length; k++) {
    const r = await G.http('GET', 'https://ctyf.co.in/api/companyvehiclelatestinfo?token=' + encodeURIComponent(toks[k]), {}, null, 60); let n = 0;
    try { (JSON.parse(r.body).Vehicle || []).forEach((x) => { n++; const v = U.veh(x.VehicleNo); raw[v] = String(x.VehicleNo); const t = U.date(String(x.Date || '').replace(/\.\d+$/, ''));
      if (!gt[v] || (t && t > gt[v].t)) gt[v] = { t, place: String(x.Location || '').slice(0, 40), acct: 'GTropy #' + (k + 1) }; }); } catch (e) {}
    console.log('GTropy account #' + (k + 1) + ': HTTP ' + r.code + ' · ' + n + ' vehicles');
  }
  console.log('Fleetx: ' + Object.keys(fx).length + ' vehicles · trucks in "Fleet GPS gaps": ' + gap.length + '\n');
  const last4 = (v) => String(v).slice(-4), cells = []; let live = 0, oldG = 0, none = 0;
  const vm = await G.get(id, "'Vehicle Master'!A4:A2000", true), row = {}; vm.forEach((r, i) => { row[U.veh(r[0])] = i + 4; });
  console.log('Vehicle     | device in master | Fleetx last (h ago)        | GTropy last (h ago)        | verdict');
  gap.forEach((g) => {
    const f = fx[g.v], t = gt[g.v], near = !t ? Object.keys(gt).filter((v) => last4(v) === last4(g.v) && v !== g.v) : [];
    const fs = f ? (f.t ? age(f.t) + ' h' : 'no time') : 'not in Fleetx', ts = t ? (t.t ? age(t.t) + ' h · ' + t.acct : 'no time') : near.length ? 'not found; similar: ' + near.join(' ') : 'not in GTropy';
    let verdict = '';
    if (t && t.t && age(t.t) <= 24) { live++; verdict = 'GTropy LIVE → use GTropy'; if (row[g.v]) cells.push(["'Vehicle Master'!E" + row[g.v], 'GTROPY']); }
    else if (t) { oldG++; verdict = 'on GTropy but old too — device off / no power'; }
    else { none++; verdict = near.length ? 'check number spelling in GTropy' : 'on neither — ask fleet office which GPS'; }
    console.log(g.v.padEnd(11) + ' | ' + g.dev.padEnd(16) + ' | ' + fs.padEnd(26) + ' | ' + ts.padEnd(26) + ' | ' + verdict);
  });
  console.log('\nGTropy live for ' + live + ' · on GTropy but stale ' + oldG + ' · on neither ' + none);
  if (fix && cells.length) { await G.writeCells(id, cells); console.log('Vehicle Master: GPS device set to GTROPY for ' + cells.length + ' trucks.'); }
  else if (cells.length) console.log('Run again with --fix to mark these ' + cells.length + ' trucks GTROPY in Vehicle Master.');
  process.exit(0);
})().catch((e) => { console.error('FAILED: ' + (e && e.stack || e)); process.exit(1); });
