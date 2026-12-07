'use strict';
/* BRL Hub Desk · office reply on a help ticket (r21).   node ticket_reply.js HUB-HT-0008 "what was done"
   Does not close the ticket: the person who raised it taps Solved ✓ on the desk (RJ H.T.: the doer confirms). */
const D = require('./src/db'), Mst = require('./src/masters'), HT = require('./src/api/ticket');
(async () => {
  try { await Mst.load(); console.log(await HT.office(process.argv[2], process.argv.slice(3).join(' '))); } catch (e) { console.error(e && e.message || e); process.exitCode = 1; }
  await D.db().end();
})();
