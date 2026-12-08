'use strict';
/* BRL Hub Desk · P.C feed (release 23, 30 Nov 2026, Director) — the late work of the hubs, for the P.C Desk in Autopilot.
   Director 30 Nov: "P.C control in Autopilot — one screen; Rewari Hub, Export Hub, JNPT Hub desks on it."
   RJ BMP W11 p.220–223: the P.C sees every step that missed its plan, by doer, and follows up. Negative MIS: only what is NOT done.
   GET /pc/red?part=rewari|jnpt|godown|tickets   header X-PC-Key = the key in /var/www/hubdesk/.pc_feed_key (made by deploy_r23.sh)
     → { items: [{ key, step, ref, doer, planned, hoursLate, detail, link }] }
   Read-only. Nothing is written. The same planned times the desk and the robot already use (Hub Setup), so the P.C and the desk agree:
     rewari  — open Rewari trips the robot has flagged (no decision N h after check-in, hold past release …)
     jnpt    — JNPT trucks at the hub with no decision after "JNPT decision due (hours)" (2), and holds past their release time
     godown  — export LRs in the JNPT godown: no CHA intimation after "JNPT intimation due (hours)" (24); cut-off passed, not carted
     tickets — hub Help Tickets still open after their planned time */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const D = require('../db'), Mst = require('../masters');
const KEYF = process.env.PC_FEED_KEY_FILE || path.join(__dirname, '..', '..', '.pc_feed_key');
const DESK = 'https://bestroadways.com/hub/';
/* Director 30 Nov (same rule as the P.C sheets): start fresh — a line counts only if it went late on / after SINCE.
   Older open items are not lost: part=backlog gives ONE line per kind with its count, for the desk to clear as a project.
   Hub Setup "P.C feed counts from" (YYYY-MM-DD HH:MM) overrides; default 2026-11-27 00:00. */
const since = () => { const v = String(Mst.cfgv('P.C feed counts from', '') || '').trim(); return /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(v) ? (v.length === 10 ? v + ' 00:00' : v) + ':00' : '2026-11-27 00:00:00'; };
const hrs = (t) => (t ? Math.max(0, Math.floor((Date.now() - new Date(String(t).replace(' ', 'T') + '+05:30').getTime()) / 3600000)) : 0);
const f = (t) => (t ? String(t).slice(0, 16) : '');
let KEY = null;
function keyOk(req) {
  if (KEY === null) { try { KEY = fs.readFileSync(KEYF, 'utf8').trim(); } catch (e) { KEY = ''; } }
  const k = String(req.get('X-PC-Key') || '');
  return KEY.length >= 24 && k.length === KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(KEY));
}

async function rewari() {
  const rows = await D.all("SELECT trip_id, vehicle_no, trip_status, flag, next_action_by, planned_decision_by, rewari_in_at FROM trips WHERE trip_status NOT LIKE '%losed%' AND flag <> '' AND COALESCE(planned_decision_by, rewari_in_at) >= ? ORDER BY rewari_in_at LIMIT 300", [since()]);
  return rows.map((r) => ({ key: 'RW|' + r.trip_id + '|' + String(r.flag).split(/[ (]/)[0], step: (r.trip_status || 'Trip') + ' — ' + r.flag, ref: r.vehicle_no + ' · ' + r.trip_id,
    doer: r.next_action_by || 'Rewari hub (Suresh / Ajay)', planned: f(r.planned_decision_by || r.rewari_in_at), hoursLate: hrs(r.planned_decision_by || r.rewari_in_at), link: DESK }));
}
async function jnpt() {
  const due = Math.max(1, Number(Mst.cfgn('JNPT decision due (hours)', 2)) || 2), out = [];
  (await D.all("SELECT row_key, vehicle_no, hub_in_at, booking_office FROM jnpt_trips WHERE status = 'At hub – decision due' AND hub_in_at IS NOT NULL AND hub_in_at < NOW() - INTERVAL ? HOUR AND hub_in_at >= ? ORDER BY hub_in_at LIMIT 200", [due, since()]))
    .forEach((r) => { const plan = new Date(new Date(String(r.hub_in_at).replace(' ', 'T') + '+05:30').getTime() + due * 3600000);
      out.push({ key: 'JN|' + r.row_key + '|decide', step: 'Hub decision on the truck (Unloaded / Direct / Part / Hold) within ' + due + ' h of arrival', ref: r.vehicle_no, doer: 'JNPT hub desk (Vaishali)',
        planned: new Date(plan.getTime() + 19800000).toISOString().slice(0, 16).replace('T', ' '), hoursLate: Math.max(0, Math.floor((Date.now() - plan.getTime()) / 3600000)), detail: r.booking_office ? 'Booked at ' + r.booking_office : '', link: DESK }); });
  (await D.all("SELECT row_key, vehicle_no, hold_reason, hold_until, decided_by FROM jnpt_trips WHERE status = 'Held at hub' AND hold_until IS NOT NULL AND hold_until < NOW() AND hold_until >= ? ORDER BY hold_until LIMIT 200", [since()]))
    .forEach((r) => out.push({ key: 'JN|' + r.row_key + '|hold', step: 'Hold past the release time — release or give a new time', ref: r.vehicle_no, doer: r.decided_by || 'JNPT hub desk (Vaishali)', planned: f(r.hold_until), hoursLate: hrs(r.hold_until), detail: r.hold_reason ? 'Held: ' + r.hold_reason : '', link: DESK }));
  return out;
}
async function godown() {
  const due = Math.max(1, Number(Mst.cfgn('JNPT intimation due (hours)', 24)) || 24), out = [];
  /* Director 30 Nov: an LR stops counting while the CHA has answered (a CHA update logged by the desk / the CHA link).
     It comes back 48 h after the last CHA update (or on the CHA's demand date, if later) when still not intimated. */
  const chaH = Math.max(1, Number(Mst.cfgn('JNPT CHA update valid (hours)', 48)) || 48), ist = (t) => new Date(String(t).replace(' ', 'T') + '+05:30').getTime();
  (await D.all("SELECT lr_no, arrived_at, party, consignee, pkgs_here, pkgs, cha_status, cha_status_at, cha_demand_on FROM jnpt_lots WHERE status = 'Waiting for intimation' AND arrived_at IS NOT NULL AND arrived_at < NOW() - INTERVAL ? HOUR AND arrived_at >= ? AND (cha_status_at IS NULL OR cha_status_at < NOW() - INTERVAL ? HOUR) AND (cha_demand_on IS NULL OR cha_demand_on < NOW()) AND COALESCE(cha_status, '') NOT LIKE '%eliver%' ORDER BY arrived_at LIMIT 300", [due, since(), chaH]))
    .forEach((r) => { const plan = new Date(Math.max(ist(r.arrived_at) + due * 3600000, r.cha_status_at ? ist(r.cha_status_at) + chaH * 3600000 : 0, r.cha_demand_on ? ist(r.cha_demand_on) : 0));
      out.push({ key: 'GD|' + r.lr_no + '|intimate', step: r.cha_status_at ? 'No CHA intimation ' + chaH + ' h after the last CHA update' : 'Carting point / CHA intimation within ' + due + ' h of arrival in the godown', ref: r.lr_no, doer: 'JNPT export desk (CHA intimation)',
        planned: new Date(plan.getTime() + 19800000).toISOString().slice(0, 16).replace('T', ' '), hoursLate: Math.max(0, Math.floor((Date.now() - plan.getTime()) / 3600000)), detail: [r.party, r.consignee, (r.pkgs_here || r.pkgs) ? (r.pkgs_here || r.pkgs) + ' pkgs' : '', r.cha_status ? 'last CHA update: ' + r.cha_status : ''].filter(Boolean).join(' · '), link: DESK }); });
  (await D.all("SELECT lr_no, cutoff_at, carting_point, status FROM jnpt_lots WHERE status IN ('Intimated','Planned','Out for carting') AND cutoff_at IS NOT NULL AND cutoff_at < NOW() AND cutoff_at >= ? ORDER BY cutoff_at LIMIT 300", [since()]))
    .forEach((r) => out.push({ key: 'GD|' + r.lr_no + '|cutoff', step: 'Cut-off passed, not carted (' + r.status + ')', ref: r.lr_no, doer: 'JNPT export desk (carting)', planned: f(r.cutoff_at), hoursLate: hrs(r.cutoff_at), detail: r.carting_point ? 'Carting point ' + r.carting_point : '', link: DESK }));
  return out;
}
async function tickets() {
  let rows = []; try { rows = await D.all("SELECT ticket_no, hub, category, details, raised_by, assigned_to, planned_at, urgent FROM hub_tickets WHERE status <> 'Solved' AND planned_at IS NOT NULL AND planned_at < NOW() AND planned_at >= ? ORDER BY planned_at LIMIT 200", [since()]); } catch (e) { rows = []; }   // table made on the first ticket
  return rows.map((r) => ({ key: 'HT|' + r.ticket_no, step: (r.urgent ? 'URGENT · ' : '') + 'Hub help ticket resolved by plan — ' + (r.category || ''), ref: r.ticket_no, doer: r.assigned_to || 'Director\'s office',
    planned: f(r.planned_at), hoursLate: hrs(r.planned_at), detail: (r.hub ? r.hub + ' · ' : '') + 'raised by ' + r.raised_by + ': ' + String(r.details || '').slice(0, 200), link: DESK }));
}
/* old open items (late before SINCE): one line per kind, so the clean-up is followed up as one task with a count */
async function backlog() {
  const S = since(), d = S.slice(0, 16), out = [], n = async (sql, p) => { try { return Number(((await D.all(sql, p))[0] || {}).n) || 0; } catch (e) { return 0; } };
  const add = (k, c, step, doer) => { if (c) out.push({ key: 'BL|' + k, step: step + ' — ' + c + ' open item' + (c === 1 ? '' : 's') + ' late before ' + d.slice(0, 10), ref: c + ' old', doer, planned: d, hoursLate: hrs(d), detail: 'Old backlog: clear or close each one on the hub desk. The count must come down every day.', link: DESK }); };
  add('rewari', await n("SELECT COUNT(*) n FROM trips WHERE trip_status NOT LIKE '%losed%' AND flag <> '' AND COALESCE(planned_decision_by, rewari_in_at) < ?", [S]), 'Rewari Hub · flagged trips', 'Rewari hub (Suresh / Ajay)');
  add('jnpt', await n("SELECT COUNT(*) n FROM jnpt_trips WHERE (status = 'At hub – decision due' AND hub_in_at < ?) OR (status = 'Held at hub' AND hold_until < ?)", [S, S]), 'JNPT Hub · trucks with no decision / hold past release', 'JNPT hub desk (Vaishali)');
  add('godown', await n("SELECT COUNT(*) n FROM jnpt_lots WHERE (status = 'Waiting for intimation' AND arrived_at < ?) OR (status IN ('Intimated','Planned','Out for carting') AND cutoff_at < ?)", [S, S]), 'Export godown · LRs not intimated / past cut-off', 'JNPT export desk (Vaishali)');
  add('tickets', await n("SELECT COUNT(*) n FROM hub_tickets WHERE status <> 'Solved' AND planned_at < ?", [S]), 'Hub help tickets · open past plan', 'Director\'s office');
  return out;
}
const PARTS = { rewari, jnpt, godown, tickets, backlog };

module.exports = async function (req, res) {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (!keyOk(req)) return res.status(403).json({ error: 'no' });
  const fn = PARTS[String(req.query.part || '')]; if (!fn) return res.status(400).json({ error: 'part = rewari | jnpt | godown | tickets | backlog' });
  try { await Mst.load(); res.json({ at: new Date().toISOString(), items: await fn() }); }
  catch (e) { console.error('pc feed ' + req.query.part + ':', e.message); res.status(500).json({ error: 'feed failed' }); }
};
module.exports.PARTS = PARTS;
