'use strict';
/* r22 · check the real WhatsApp tags before trusting them.
     node tagtest.js who JAIPUR "SYNGENTA INDIA"        → who would be tagged for that office + party (sends nothing)
     node tagtest.js send "BEST Export group" 9594963431 → posts ONE test line in that group tagging that mobile; look at the phone:
                                                           the name must show blue and the person must get a notification.
   If the test line shows "@9195…" in plain black and nobody is notified, Maytapi wants another field name: set Hub Setup
   "Group tag field (Maytapi)" (e.g. mentioned) and run send again. */
const U = require('./src/util'), D = require('./src/db'), Mst = require('./src/masters'), cfg = require('./src/config'), TG = require('./src/core/watag');
(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    await Mst.load(true);
    if (cmd === 'who') { console.log(await TG.build([a || ''], [b || ''], '', '')); }
    else if (cmd === 'send') {
      const m10 = U.mob(b); if (!a || m10.length !== 10) throw new Error('usage: node tagtest.js send "<group name>" <mobile>');
      const p = String(cfg.mt_product_id).trim(), k = String(cfg.mt_api_key).trim();
      const phones = await (await fetch('https://api.maytapi.com/api/' + p + '/listPhones', { headers: { 'x-maytapi-key': k } })).json();
      let hit = null;
      for (const ph of (Array.isArray(phones) ? phones : phones.data || [])) {
        const j = await (await fetch('https://api.maytapi.com/api/' + p + '/' + ph.id + '/getGroups', { headers: { 'x-maytapi-key': k } })).json();
        const g = (j.data || []).find((x) => U.key(x.name || x.subject).includes(U.key(a))); if (g) { hit = { phone: ph.id, gid: g.id, name: g.name || g.subject }; break; }
      }
      if (!hit) throw new Error('group "' + a + '" not found on any Maytapi phone');
      const text = '🔔 Tag test from the BRL hub desk — @91' + m10 + ' please ignore.';
      const r = await fetch('https://api.maytapi.com/api/' + p + '/' + hit.phone + '/sendMessage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-maytapi-key': k },
        body: JSON.stringify(TG.body({ to_number: hit.gid, type: 'text', message: text }, ['91' + m10 + '@c.us'])) });
      console.log('Group ' + hit.name + ' (' + hit.gid + ') via phone ' + hit.phone + ' · field "' + TG.field() + '" · HTTP ' + r.status + ' ' + (await r.text()).slice(0, 300));
    } else console.log('node tagtest.js who <office> "<party>"   |   node tagtest.js send "<group name>" <mobile>');
  } catch (e) { console.error('ERROR: ' + U.err(e)); }
  process.exit(0);
})();
