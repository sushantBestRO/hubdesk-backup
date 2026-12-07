'use strict';
/* BRL Hub Desk · own fleet → Vehicle Master + GPS check (4 Dec 2026, Director: "these line vehicles must be integrated, with GPS for all").
   node fleet_sync.js [fleet_drivers.json] [--replace-drivers] [--dry]
   1. Vehicle Master (hub sheet): fills blank Vehicle type / Driver name / Driver mobile from the fleet office driver list;
      adds every current truck that is missing (GPS device blank, Active Y). Never deletes a row, never touches Capacity or GPS device.
      --replace-drivers: also overwrite drivers already typed (use when the fleet office sends a newer list).
   2. GPS check: every Vehicle Master truck against today's GPS (Data Hub "GPS · Vehicle now" + Fleetx + GTropy + Intangles, same as the robot)
      → tab "Fleet GPS gaps" in the hub sheet (problems only) for the fleet office, plus the totals on screen.
   Safe to run again. RJ: negative MIS — the tab lists only the trucks whose GPS does not reach the desk. */
const fs = require('fs'), path = require('path');
const U = require('./src/util'), G = require('./src/google'), Mst = require('./src/masters'), S = require('./src/sources'), cfg = require('./src/config');
const BASE = 'https://sheets.googleapis.com/v4/spreadsheets/', GAPS = 'Fleet GPS gaps';

(async () => {
  const args = process.argv.slice(2), file = args.find((a) => !a.startsWith('--')) || path.join(__dirname, 'fleet_drivers.json');
  const replace = args.includes('--replace-drivers'), dry = args.includes('--dry');
  const L = JSON.parse(fs.readFileSync(file, 'utf8')), byV = {}; L.rows.forEach((r) => { byV[U.veh(r.veh)] = r; });
  const sold = new Set((L.sold || []).map(U.veh)), id = U.sheetId(cfg.hub_sheet_id);
  const vm = await G.get(id, "'Vehicle Master'!A4:H2000", true), cells = [], have = new Set();
  let fType = 0, fDrv = 0, last = 3;
  vm.forEach((r, i) => {
    const v = U.veh(r[0]); if (!v) return; last = i + 4; have.add(v); const x = byV[v]; if (!x) return;
    const row = i + 4, blank = (k) => !String(r[k] == null ? '' : r[k]).trim();
    if (x.type && blank(1)) { cells.push(["'Vehicle Master'!B" + row, x.type]); fType++; }
    if (x.driver && x.mobile && (blank(5) || replace) && String(r[6] || '') !== x.mobile) { cells.push(["'Vehicle Master'!F" + row, x.driver]); cells.push(["'Vehicle Master'!G" + row, "'" + x.mobile]); fDrv++; }
  });
  const add = L.rows.filter((x) => x.current && !have.has(U.veh(x.veh)) && !sold.has(U.veh(x.veh)));
  add.forEach((x, k) => { const row = last + 1 + k; [['A', U.veh(x.veh)], ['B', x.type], ['E', ''], ['F', x.driver], ['G', x.mobile ? "'" + x.mobile : ''], ['H', 'Y']].forEach(([c, val]) => cells.push(["'Vehicle Master'!" + c + row, val])); });
  console.log('Vehicle Master: ' + vm.filter((r) => U.veh(r[0])).length + ' rows · type filled ' + fType + ' · driver filled ' + fDrv + ' · trucks added ' + add.length + (add.length ? ' (' + add.map((x) => x.veh).join(', ') + ')' : ''));
  const soldIn = [...have].filter((v) => sold.has(v)); if (soldIn.length) console.log('   In Vehicle Master but on the SOLD list (left as is — set Active N if sold): ' + soldIn.join(', '));
  if (!dry && cells.length) await G.writeCells(id, cells);

  // GPS check, exactly as the robot sees it
  await Mst.load(true); const V = Mst.get().veh, gps = await S.gps(V), now = U.now(), out = [], cnt = { live: 0, old: 0, none: 0 };
  Object.keys(V).sort().forEach((v) => {
    const p = gps[v], x = byV[v] || {}, age = p && p.time ? (now - p.time) / 3600 : null;
    const st = !p || p.lat === '' ? 'NO GPS reaching the desk' : age > 24 ? 'GPS last seen ' + Math.round(age / 24) + ' d ago' : '';
    if (!st) { cnt.live++; return; } if (/NO GPS/.test(st)) cnt.none++; else cnt.old++;
    out.push([v, V[v].type || x.type || '', V[v].device || '(not given)', p && p.src ? p.src : '', st, p && p.time ? U.f(p.time) : '', V[v].driver || x.driver || '', V[v].driverMobile || x.mobile || '']);
  });
  console.log('GPS (' + Object.keys(V).length + ' trucks): live in last 24 h ' + cnt.live + ' · older ' + cnt.old + ' · none ' + cnt.none);
  const byDev = {}; out.forEach((r) => { byDev[r[2]] = (byDev[r[2]] || 0) + 1; }); console.log('   problems by GPS device: ' + JSON.stringify(byDev));
  if (dry) { console.log('--dry: nothing written'); return process.exit(0); }
  const tabs = ((await G.meta(id)).sheets || []).map((s) => s.properties.title);
  if (!tabs.includes(GAPS)) await G.api('POST', BASE + id + ':batchUpdate', { requests: [{ addSheet: { properties: { title: GAPS, gridProperties: { rowCount: 1000, columnCount: 10, frozenRowCount: 3 } } } }] });
  await G.api('POST', BASE + id + '/values/' + encodeURIComponent(G.tab(GAPS) + '!A1:J1000') + ':clear', {});
  const head = [['Own trucks whose GPS does not reach the hub desk — fleet office: fix the device or tell which GPS / VTS company the truck has (company + login), then type it in Vehicle Master col E. Made by fleet_sync.js ' + U.f(now)],
    ['Live in last 24 h: ' + cnt.live + ' · GPS older than 24 h: ' + cnt.old + ' · no GPS at all: ' + cnt.none],
    ['Vehicle no.', 'Vehicle type', 'GPS device (Vehicle Master)', 'Last source', 'Problem', 'Last GPS time', 'Driver', 'Driver mobile']];
  await G.api('PUT', BASE + id + '/values/' + encodeURIComponent(G.tab(GAPS) + '!A1') + '?valueInputOption=RAW', { values: head.concat(out) });
  console.log('Tab "' + GAPS + '" written: ' + out.length + ' trucks to fix.');
  process.exit(0);
})().catch((e) => { console.error('fleet_sync FAILED: ' + (e && e.stack || e)); process.exit(1); });
