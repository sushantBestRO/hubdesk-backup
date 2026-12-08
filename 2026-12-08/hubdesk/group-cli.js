'use strict';
/* BRL Hub Desk · group post tools (r9) — kept apart from cli.js
     node group-cli.js phones          → every WhatsApp number on the Maytapi account, and which one has the North group
     node group-cli.js groups [phoneId] → WhatsApp groups of the Maytapi phone (copy the North delivery group ID into Hub Setup)
     node group-cli.js test            → builds 10 AM list, 6 PM status and owner WhatsApps from the Delivery Board and PRINTS them (sends nothing)
     node group-cli.js test post       → same, and really posts (only if Hub Setup "Group post (Y/N)" = Y)
     node group-cli.js reset           → today's 10 AM / 6 PM group posts can go again */
const U = require('./src/util'), D = require('./src/db'), Mst = require('./src/masters'), GP = require('./src/core/group');
(async () => {
  const cmd = process.argv[2] || '';
  try {
    if (cmd === 'groups') { for (const g of await GP.mtGroups(process.argv[3] || '')) console.log(g.id + '   ' + g.name); }
    else if (cmd === 'phones') {
      for (const p of await GP.mtPhones()) {
        let north = '';
        try { north = (await GP.mtGroups(p.id)).filter((g) => /north|delivery/i.test(g.name)).map((g) => g.id + ' ' + g.name).join(' | '); } catch (e) { north = 'groups not read: ' + e.message; }
        console.log('Phone ID ' + p.id + ' · ' + p.number + ' · ' + p.name + ' · ' + p.status + (p.inUse ? '  ← app uses this now' : '') + '\n     North group: ' + (north || 'NOT in this phone'));
      }
    }
    else if (cmd === 'test') {
      await Mst.load(true); await GP.loadOwners();
      const B = await D.Tbl.load('board'), c = { now: U.now() };
      GP.state.dry = process.argv[3] !== 'post';
      console.log('Group post ' + (GP.groupOn() ? 'ON' : 'OFF') + ' · ' + (GP.state.dry ? 'DRY RUN — nothing is sent' : 'POSTING NOW') + '\n');
      GP.byVeh(B.live().filter((i) => /^(at party|unloading|not unloading|left party|breakdown)/i.test(B.get(i, 'status'))).map((i) => GP.rowObj(B, i))).forEach((r, k) => {
        const o = GP.ownersOf(r);
        console.log(GP.pendLine(r, k + 1) + '\n     → booking: ' + (o.book.name || '-') + ' ' + (o.book.mobile || 'NO MOBILE') + ' · RM: ' + (o.rms.map((x) => x.name + ' ' + (x.mobile || 'NO MOBILE')).join(', ') || 'none in Client Owners'));
      });
      console.log('\n' + (await GP.daily(c, B, true)));
    } else if (cmd === 'reset') { for (const k of ['RH_GRP_AM', 'RH_GRP_PM']) await D.q('DELETE FROM kv WHERE k=?', [k]); console.log('Group 10 AM / 6 PM markers cleared.'); }
    else console.log('commands: groups · test · test post · reset');
  } catch (e) { console.error(e); process.exitCode = 1; }
  try { await D.db().end(); } catch (e) { }
})();
