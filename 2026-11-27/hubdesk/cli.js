'use strict';
/* BRL Hub Desk · command line
     node cli.js setup     → creates the tables (safe to run again)
     node cli.js migrate   → ONE-TIME move from the Apps Script robot's tabs (hub sheet) into MySQL
     node cli.js tick      → one robot run now (use this from cron only if config run_robot is false)
     node cli.js jnpt      → builds the JNPT hub board now from ERP + GPS and prints it (no mails)
     node cli.js jnptplan  → JNPT last-mile planning: lots in godown, runs, local fleet state (no mails) · jnptday → J3 day report (draft)
     node cli.js mirror    → writes every robot tab of the hub sheet from MySQL now (the tick does this every 10 min)
     node cli.js resetdaily → clears the "already sent today" markers of R1 / R10 / R14 / R15 (use after a wrong early send)
     node cli.js morning   → makes the R1 morning mail now, as a DRAFT on /admin → Mails, to check its look
     node cli.js dayreport → makes the R19 Rewari updated-vs-missed report now, as a DRAFT, to check its look */
const fs = require('fs'), path = require('path');
const U = require('./src/util'), D = require('./src/db'), G = require('./src/google'), Mst = require('./src/masters'), Ml = require('./src/mail'), cfg = require('./src/config');
const H = require('./src/core/hub'), Al = require('./src/core/alerts'), W = require('./src/core/whatsapp');

async function setup() {
  const sql = fs.readFileSync(path.join(__dirname, 'sql', 'schema.sql'), 'utf8').replace(/^--.*$/gm, '');
  for (const s of sql.split(';').map((x) => x.trim()).filter(Boolean)) await D.q(s);
  console.log('Tables ready.');
}
const MAP = {}; Object.entries(require('./src/sheetmap').TABS).forEach(([tab, [table, uniq, cols]]) => { MAP[tab] = [table, uniq, Object.fromEntries(cols)]; });
async function migrate() {
  const id = U.sheetId(cfg.hub_sheet_id); if (!id) throw new Error('config hub_sheet_id is empty');
  for (const [tabName, [table, uniq, cols]] of Object.entries(MAP)) {
    let v; try { v = await G.get(id, G.tab(tabName) + '!A3:AZ'); } catch (e) { console.log(tabName + ': not read (' + U.err(e) + ')'); continue; }
    if (v.length < 2) { console.log(tabName + ': empty'); continue; }
    const head = v[0].map((x) => String(x).trim()), types = await D.cols(table); let n = 0, skip = 0;
    for (const r of v.slice(1)) {
      const row = {}; head.forEach((x, i) => { if (cols[x]) row[cols[x]] = r[i] === undefined ? '' : r[i]; });
      if (table === 'geo_cache') { row.q_key = U.key(row.query).slice(0, 200); if (!row.q_key) continue; }
      if (table === 'events' && !row.at) continue;
      if (uniq && !String(row[uniq] || '').trim()) continue;
      if (uniq && (await D.one('SELECT 1 FROM `' + table + '` WHERE `' + uniq + '`=?', [row[uniq]]))) { skip++; continue; }
      const names = Object.keys(row);
      await D.q('INSERT INTO `' + table + '` (`' + names.join('`,`') + '`) VALUES (' + names.map(() => '?').join(',') + ')', names.map((c) => D.dbOut(types[c] || 's', row[c])));
      n++;
    }
    console.log(tabName + ' → ' + table + ': ' + n + ' added' + (skip ? ', ' + skip + ' already there' : ''));
  }
  await D.q('UPDATE driver_links SET link=CONCAT(?, token) WHERE link NOT LIKE ?', [W.driverBase() + '?d=', W.driverBase() + '%']);   // old links pointed at Apps Script
  console.log('Done. Next: switch off the old robot (Apps Script → Triggers → delete rhTick), then start the server and check /admin → Robot log.');
}
(async () => {
  const cmd = process.argv[2] || 'tick';
  try {
    if (cmd === 'setup') await setup();
    else if (cmd === 'migrate') { await Mst.load(); await migrate(); }
    else if (cmd === 'morning') { Ml.state.forceDraft = true; await Mst.load(true); console.log(await Al.morning(await H.ctx(), true)); }
    else if (cmd === 'dayreport') { Ml.state.forceDraft = true; await Mst.load(true); console.log(await Al.dayReport(await H.ctx(), true)); }
    else if (cmd === 'tick') { console.log(await H.tick()); if (cfg.mirror !== false) console.log('mirror: ' + (await require('./src/core/mirror').full())); }
    else if (cmd === 'resetdaily') { for (const k of ['RH_R14', 'RH_R15', 'RH_MORNING', 'RH_NCR_DAY', 'RH_R19']) await D.q('DELETE FROM kv WHERE k=?', [k]); console.log('Daily-mail markers cleared: R1 morning, R10 NCR, R14 register, R15 evening, R19 Rewari day report will go again today at their Hub Setup times.'); }
    else if (cmd === 'jnpt') { await Mst.load(true); console.log(await require('./src/core/jnpt').preview(H)); }
    else if (cmd === 'jnptplan') { await Mst.load(true); console.log(await require('./src/core/jnpt_plan').preview(H)); }
    else if (cmd === 'jnptday') { Ml.state.forceDraft = true; await Mst.load(true); const P = require('./src/core/jnpt_plan'), c = await H.ctx(); const L = await D.Tbl.load('jnpt_lots', '1'), R = await D.Tbl.load('jnpt_runs', '1'); console.log(await P.dayReport(c, L, R, require('./src/core/jnpt').hubPoint(c.hubs), true)); }
    else if (cmd === 'jnptbranch') { Ml.state.forceDraft = true; await Mst.load(true); const c = await H.ctx(); c.note = []; const JT = await D.Tbl.load('jnpt_trips', '1'), L = await D.Tbl.load('jnpt_lots', '1'); console.log(await require('./src/core/jnpt_branch').tick(c, JT, L, true)); }
    else if (cmd === 'wagroups') { await Mst.load(true); const g = await require('./src/core/wagroup').groups(); console.log(g.length + ' groups on the Maytapi number:'); g.forEach((x) => console.log('  ' + x.id + '  |  ' + x.name + '  |  ' + x.members + ' members')); console.log('Copy the id of "BEST North delivery group" into Hub Setup → "Rewari WhatsApp group id".'); }
    else if (cmd === 'wagrouplist') { await Mst.load(true); const W = require('./src/core/wagroup'); console.log(await W.pendingText(U.now())); console.log('\n→ ' + (process.argv[3] === 'send' ? await W.post(await W.pendingText(U.now()), 'manual list') : 'preview only · add "send" to post it now')); }
    else if (cmd === 'mirror') { await Mst.load(); console.log('hub sheet tabs written: ' + (await require('./src/core/mirror').full())); }
    else if (cmd === 'jnptgroup') { await Mst.load(true); console.log(await require('./src/core/wagroup_jnpt').preview(process.argv[3])); }
    else console.log('commands: setup · migrate · tick · jnpt · jnptplan · jnptday · jnptbranch · wagroups · wagrouplist [send] · morning · dayreport · mirror · resetdaily');
  } catch (e) { console.error(e); process.exitCode = 1; }
  await D.db().end();
})();
