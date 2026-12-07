'use strict';
/* BRL Hub Desk (Node.js + MySQL) · v2.0 · 30 Oct 2026
   One process serves the desk page, the driver page, the P.C page (/admin), the API (/api) and — unless config run_robot is false —
   runs the 10-minute robot itself.  Start:  node server.js   (with pm2:  pm2 start server.js --name hubdesk)
   Behind nginx at bestroadways.com/hub/ :  location /hub/ { proxy_pass http://127.0.0.1:3080/; client_max_body_size 40m; } */
const path = require('path'), express = require('express');
const cfg = require('./src/config');
const U = require('./src/util'), D = require('./src/db'), Mst = require('./src/masters');
const H = require('./src/core/hub'); require('./src/core/whatsapp');   // whatsapp registers the mail → WhatsApp hook
const Mirror = require('./src/core/mirror');
const JN = require('./src/api/jnpt'), HT = require('./src/api/ticket');
const A = require('./src/api/auth'), DK = require('./src/api/desk'), DL = require('./src/api/delivery'), DR = require('./src/api/driver'), ADM = require('./src/admin');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

const API = {   // page name → [function, cached page data?, read-only?]
  rhApiData: [DK.data, true, true], rhApiNorth: [DL.north, true, true], rhApiSearch: [DL.search, false, true],
  rhApiCheckin: [DK.checkin, false, false], rhApiSubmit: [DK.submit, false, false], rhApiOnward: [DK.onward, false, false], rhApiReleaseHold: [DK.releaseHold, false, false],
  rhApiDelivered: [DK.delivered, false, false], rhApiHalt: [DK.halt, false, false], rhApiDriverLink: [DK.driverLink, false, false], rhApiNorthAct: [DL.act, false, false],
  rhApiInstr: [DL.instr, false, false], rhApiJnpt: [JN.data, true, true], rhApiJnptAct: [JN.act, false, false], rhApiJnptWhy: [JN.why, false, true], rhApiJnptPlan: [JN.plan, true, true], rhApiJnptPlanAct: [JN.planAct, false, false], rhApiJnptSuggest: [JN.suggest, false, true], rhApiJnptMails: [JN.mails, false, true], rhApiJnptMailAct: [JN.mailAct, false, false], rhApiJnptMailPreview: [JN.mailPreview, false, true], rhApiJnptStatus: [JN.statusDraft, false, false], rhApiJnptCharge: [JN.chargeAsk, false, false], rhApiJnptNorth: [JN.north, false, true], rhApiJnptNorthAct: [JN.northAct, false, false], rhApiDamage: [DL.damage, false, false], rhApiIncident: [DL.incident, false, false],
  rhApiOwnPods: [async () => require('./src/core/p2p_pods').list(), false, true], rhApiOwnPodAct: [async (R, p) => require('./src/core/p2p_pods').act(R, p, A.user(R).email.replace(/^PIN · /, '') || 'Hub Desk'), false, false],   // r24, 2 Dec: own-truck PODs (P2P)
  rhApiTicket: [HT.raise, false, false], rhApiTickets: [HT.mine, false, true], rhApiTicketSolve: [HT.solve, false, false] };   // Help Ticket button (24 Nov 2026)

/* the one door the page talks to: POST {fn, args, sess} (or {fn:'login', pin, sess}) → {ok, r} | {ok:false, err} — same protocol as before */
async function api(req, res) {
  const R = { key: '', ip: req.ip, after: [] }; let out;
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  try {
    let b; try { b = JSON.parse(req.body || '{}'); } catch (e) { U.fail('Bad request'); }
    await Mst.load();
    const fn = String(b.fn || '');
    if (fn === 'ping') out = { ok: true, r: { logo: A.LOGO, ver: A.VER } };
    else if (fn === 'login') out = { ok: true, r: await A.login(R, String(b.pin || ''), String(b.sess || '')) };
    else if (fn === 'drvData') out = { ok: true, r: await DR.drvData(R, b.token) };
    else if (fn === 'drvSubmit') { out = { ok: true, r: await DR.drvSubmit(R, b.token, b.p) }; await A.dataBump(); R.wrote = true; }
    else if (fn === 'ptyData') out = { ok: true, r: await require('./src/core/jnpt_party').ptyData(R, b.token) };   // r15: CHA / shipper link
    else if (fn === 'ptySubmit') { out = { ok: true, r: await require('./src/core/jnpt_party').ptySubmit(R, b.token, b.p) }; await A.dataBump(); R.wrote = true; }
    else {
      const def = Object.prototype.hasOwnProperty.call(API, fn) ? API[fn] : null; if (!def || typeof def[0] !== 'function') U.fail('Not allowed');
      R.key = await A.sessKey(b.sess); if (!R.key) U.fail('LOGIN: Enter your PIN again.');
      const args = Array.isArray(b.args) ? b.args : [];
      let r = def[1] ? await A.cacheRead(R.key, fn, args) : null;
      if (r === null) { r = await def[0](R, ...args); if (def[1]) await A.cacheWrite(R.key, fn, args, r); else if (!def[2]) { await A.dataBump(); R.wrote = true; } }
      out = { ok: true, r };
    }
  } catch (x) {
    const m = x instanceof U.UserError ? x.message : 'Server error — try again in a minute';
    if (!(x instanceof U.UserError)) console.error('BRL Hub Desk:', x);
    out = { ok: false, err: m };
  }
  res.json(out);   // answer the phone first, then do the slow part (O2D write-back, escalation mail)
  if (R.after.length) { for (const f of R.after) { try { await f(); } catch (e) { console.error('after:', e); } } await A.dataBump(); }
  if (out.ok && R.wrote) Mirror.touch();   // hub sheet tabs follow the tap (20 s after the last tap)
}
app.post(['/api', '/api.php'], express.text({ type: () => true, limit: '40mb' }), api);
app.all('/admin', express.urlencoded({ extended: false, limit: '1mb' }), (req, res) => ADM.handle(req, res).then(() => { if (req.method === 'POST' && req.body && req.body.do && req.body.do !== 'login') Mirror.touch(); }).catch((e) => { console.error(e); res.status(500).send('Error: ' + U.esc(e.message)); }));
// URL robot for hosts without a scheduler (normally the robot runs inside this process)
app.get('/tick', async (req, res) => {
  if (!cfg.tick_key || req.query.key !== cfg.tick_key) return res.status(403).send('no');
  res.type('text/plain').send(await H.tick());
});
app.get('/pc/red', require('./src/api/pcfeed'));   // r23: P.C feed for the P.C Desk in Autopilot (key in .pc_feed_key)
// pages + icons + uploads (no-cache on the page shell so phones get updates at once)
const PUB = path.join(__dirname, 'public');
app.use('/uploads', express.static(path.join(PUB, 'uploads'), { index: false, dotfiles: 'deny', setHeaders: (r) => r.set('X-Content-Type-Options', 'nosniff') }));
app.use(express.static(PUB, { index: 'index.html', dotfiles: 'deny', setHeaders: (r, f) => {
  if (/(index\.html|sw\.js|driver\.html|party\.html)$/.test(f)) r.set('Cache-Control', 'no-cache, must-revalidate');
  if (/\.webmanifest$/.test(f)) r.set('Content-Type', 'application/manifest+json');
} }));

/* ---------- the 10-minute robot, inside this process (config run_robot: false to switch off, e.g. when cron runs cli.js tick) */
let busy = false;
async function robot() {
  if (busy) return; busy = true;
  try { console.log(new Date().toISOString(), 'tick', await H.tick()); } catch (e) { console.error('tick failed', e); } finally { busy = false; }
}
const port = cfg.port || 3080;
app.listen(port, cfg.bind || '127.0.0.1', () => {
  console.log('BRL Hub Desk ' + A.VER + ' on http://' + (cfg.bind || '127.0.0.1') + ':' + port + (cfg.run_robot === false ? ' (robot off)' : ' · robot every 10 min'));
  if (cfg.run_robot !== false) { setTimeout(robot, 20000); setInterval(robot, 10 * 60 * 1000); }
});
