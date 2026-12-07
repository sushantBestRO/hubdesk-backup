'use strict';
/* BRL Hub Desk · HELP TICKET button (release 8, 24 Nov 2026, Director)
   Both hub desks (Rewari and JNPT) get a "Help Ticket" button with two forms:
     HELP  — "I need assistance" (how to use the desk, a tap I am unsure of, login / PIN, a truck or LR not showing)
     ISSUE — "Something is wrong" (app, data, mail / WhatsApp, truck / cargo at the hub)
   Every ticket is mailed AT ONCE to the Director's office (Hub Setup "Help ticket mail TO", default sg@) — Help Ticket mails are the one
   robot mail the Director keeps in his inbox (standing rule, 30 Oct 2026). The mail ignores MODE DRAFT and Sundays: a ticket is a person
   asking for help, not a robot alert. Reply-To = the person who raised it, so a reply reaches them directly.
   RJ (BMP slides 240–241, P.C implementation): every problem becomes an H.T. with a number, raised by, P.C accountable, issue, assigned to,
   planned date of resolution and actual date resolved — the "Help Tickets" tab of the hub sheet carries exactly those columns.
   The P.C takes the doer's confirmation that it is resolved: the doer taps "Solved ✓" on their own ticket in the app. */
const U = require('../util'), D = require('../db'), Mst = require('../masters'), Ml = require('../mail'), A = require('./auth');
const { cfgv } = Mst;

const KINDS = {
  HELP: { label: 'Need assistance', cats: ['How to use the desk', 'Not sure which button to tap', 'Login / PIN', 'Truck or LR not showing', 'Wrong tap — please undo', 'Other help'] },
  ISSUE: { label: 'Issue / problem', cats: ['App not opening / very slow', 'Wrong data (ERP / GPS)', 'Mail or WhatsApp not going', 'Truck / cargo problem at the hub', 'Button gives an error', 'Other issue'] }
};
const DDL = `CREATE TABLE IF NOT EXISTS hub_tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_no VARCHAR(20) NOT NULL UNIQUE,
  kind VARCHAR(10) NOT NULL,
  hub VARCHAR(20) DEFAULT '',
  category VARCHAR(80) DEFAULT '',
  ref VARCHAR(120) DEFAULT '',
  details TEXT,
  urgent TINYINT DEFAULT 0,
  callback VARCHAR(20) DEFAULT '',
  photo VARCHAR(400) DEFAULT '',
  raised_by VARCHAR(80) DEFAULT '',
  doer_key VARCHAR(40) DEFAULT '',
  pc VARCHAR(120) DEFAULT '',
  assigned_to VARCHAR(120) DEFAULT '',
  planned_at DATETIME NULL,
  created_at DATETIME NULL,
  mailed VARCHAR(20) DEFAULT '',
  status VARCHAR(20) DEFAULT 'Open',
  resolved_at DATETIME NULL,
  resolved_note VARCHAR(400) DEFAULT '',
  KEY k_hub (hub), KEY k_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
let made = false;
async function table() { if (!made) { await D.q(DDL); made = true; } }

const hubName = (h) => (h === 'JNPT' ? 'JNPT hub' : U.title(h) + ' hub');
const pcOf = (h) => String(cfgv(h === 'JNPT' ? 'Help ticket P.C · JNPT' : 'Help ticket P.C · Rewari', 'P.C Dronagiri (Preetha Nair)'));
/** planned resolution: urgent = 4 hours, normal = next working day same time (Sunday skipped) */
function planned(urgent) {
  let t = U.now() + (urgent ? 4 * 3600 : 86400);
  if (U.fmt(t, 'N') == 7) t += 86400;
  return t;
}

/** p = {hub, who, kind: HELP|ISSUE, category, ref, details, urgent, callback, photo} → message for the phone */
async function raise(R, p) {
  p = p || {}; await table();
  const hub = String(p.hub || '').toUpperCase(), a = A.allowed(R, hub, p.who), kind = KINDS[p.kind] ? p.kind : '';
  if (!kind) U.fail('Choose: need assistance, or report an issue');
  const cat = KINDS[kind].cats.includes(p.category) ? p.category : '';
  if (!cat) U.fail('Choose what it is about');
  const details = String(p.details || '').trim().slice(0, 3000);
  if (details.length < 5) U.fail('Write in a line what you need / what is wrong');
  const ref = String(p.ref || '').toUpperCase().trim().slice(0, 120), urgent = kind === 'ISSUE' && !!p.urgent;
  const d = a.doer, cb = U.mob(p.callback) || U.mob(d.mobile);
  // number from the row id (no lock needed, so a ticket never waits for the 10-minute robot)
  const ins = await D.q('INSERT INTO hub_tickets (ticket_no, kind, hub, category, ref, details, urgent, callback, raised_by, doer_key, pc, assigned_to, planned_at, created_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),?)',
    ['TMP-' + U.uuid().slice(0, 14), kind, hub, cat, ref, details, urgent ? 1 : 0, cb, d.name, d.key, pcOf(hub), String(cfgv('Help ticket assigned to', 'Director’s office')), U.sqlDt(planned(urgent)), 'Open']);
  const no = 'HUB-HT-' + String(ins.insertId).padStart(4, '0');
  await D.q('UPDATE hub_tickets SET ticket_no=? WHERE id=?', [no, ins.insertId]);
  const link = p.photo ? A.saveFile(p.photo, no) : '';
  if (link) await D.q('UPDATE hub_tickets SET photo=? WHERE ticket_no=?', [link, no]);
  await D.event({ at: U.now(), hub, who: d.name, login: a.user.email, vehicle: U.isVeh(U.veh(ref)) ? U.veh(ref) : '', lr_no: U.isVeh(U.veh(ref)) ? '' : ref,
    action: 'Help ticket · ' + KINDS[kind].label + ' · ' + cat, note: no + ' · ' + details.slice(0, 300) });
  // the mail goes after the phone has its answer (R.after) — the doer never waits for SMTP
  R.after.push(async () => {
    const esc = Ml.esc, to = cfgv('Help ticket mail TO', 'sg@bestroadways.com');
    const cc = U.uniq(U.mailList(cfgv('Help ticket mail CC', '')).concat(d.mail ? [d.mail] : [])).join(', ');
    const res = await Ml.send('HT', { live: true, to, cc, signer: d.key, suffix: 'BRL ' + hubName(hub) + ' · Help Ticket',
      subject: (urgent ? 'URGENT – ' : '') + 'Help Ticket ' + no + ' – ' + hubName(hub) + ' – ' + KINDS[kind].label + ' – ' + cat + ' – ' + d.name,
      kicker: hubName(hub).toUpperCase() + ' · HELP TICKET · ' + U.day(), title: no, titleRed: kind === 'HELP' ? 'Needs assistance' : urgent ? 'Issue · urgent' : 'Issue reported',
      body: Ml.p('A help ticket has been raised from the ' + esc(hubName(hub)) + ' desk.') +
        Ml.kv([['Ticket', '<b>' + esc(no) + '</b>'], ['Type', esc(KINDS[kind].label)], ['About', '<b>' + esc(cat) + '</b>'],
          ['What they wrote', esc(details).replace(/\n/g, '<br>')], ['Vehicle / LR', esc(ref || '—')], ['Urgency', urgent ? Ml.red('Urgent — work is stopped') : 'Normal'],
          ['Raised by', esc(d.name + (d.desig ? ' · ' + d.desig : ''))], ['Call back on', cb ? '+91 ' + cb.slice(0, 5) + ' ' + cb.slice(5) : '—'],
          ['Screenshot / photo', link ? '<a href="' + esc(link) + '">Open</a>' : '—'], ['Raised at', esc(U.f(U.now()))],
          ['Planned resolution', esc(U.f(planned(urgent)))], ['P.C accountable', esc(pcOf(hub))]]) +
        Ml.small('Reply to this mail to answer ' + esc(d.name) + ' directly. When it is sorted, ' + esc(d.name.split(' ')[0]) + ' taps “Solved ✓” on the ticket in the hub desk.') });
    await D.q('UPDATE hub_tickets SET mailed=? WHERE ticket_no=?', [res, no]);
  });
  return 'Ticket ' + no + ' raised. Mail sent to the management — they will call or reply to you' + (urgent ? ' quickly.' : '.');
}

/** the person's own tickets on this hub, newest first */
async function mine(R, hub) {
  await table(); hub = String(hub || '').toUpperCase();
  const u = A.user(R); if (!u.doers.length) U.fail('Not allowed');
  const rows = await D.all('SELECT * FROM hub_tickets WHERE hub=? ORDER BY id DESC LIMIT 15', [hub]);
  return { kinds: KINDS, rows: rows.map((r) => ({ no: r.ticket_no, kind: r.kind, cat: r.category, ref: r.ref, details: r.details + (r.status !== 'Solved' && r.resolved_note ? ' ✅ Office reply: ' + r.resolved_note + ' — tap Solved ✓ if it is OK now.' : ''), urgent: !!r.urgent, by: r.raised_by, key: r.doer_key,
    at: U.f(r.created_at), status: r.status, solved: r.resolved_at ? U.f(r.resolved_at) : '', mailed: r.mailed })) };
}

/** the doer confirms it is solved (RJ: the P.C takes the doer's confirmation) */
async function solve(R, p) {
  p = p || {}; await table();
  const t = await D.one('SELECT * FROM hub_tickets WHERE ticket_no=?', [String(p.no || '')]); if (!t) U.fail('Ticket not found');
  const a = A.allowed(R, t.hub, p.who);
  if (t.status === 'Solved') return t.ticket_no + ' is already marked solved.';
  await D.q("UPDATE hub_tickets SET status='Solved', resolved_at=NOW(), resolved_note=? WHERE ticket_no=?", [String(p.note || '').slice(0, 400) + ' (confirmed by ' + a.doer.name + ')', t.ticket_no]);
  await D.event({ at: U.now(), hub: t.hub, who: a.doer.name, login: a.user.email, action: 'Help ticket solved', note: t.ticket_no + (p.note ? ' · ' + p.note : '') });
  return t.ticket_no + ' marked solved. Thank you.';
}

/* ---------- once after this release goes live: tell the hub doers about the button (mail + WhatsApp in Hindi for Rewari) */
async function announce() {
  const h = Number(U.fmt(U.now(), 'G'));
  if (U.fmt(U.now(), 'N') == 7 || h < 9 || h >= 20) return '';   // working hours only (Mon–Sat, 9 AM – 8 PM)
  const M = Mst.get(), out = [];
  const W = require('../core/whatsapp');
  for (const hub of ['REWARI', 'JNPT']) {
    const ds = Object.values(M.doers).filter((d) => d.hub === hub && d.pin);
    if (!ds.length) continue;
    const mails = U.uniq(ds.map((d) => d.mail).filter((m) => /@/.test(m))), url = String(cfgv('Hub fast page URL', '') || require('../config').public_url || 'https://bestroadways.com/hub/');
    const names = ds.map((d) => d.name.split(' ')[0] + ' ji').join(', ');
    // signed by the Hub Setup "Help ticket announce signer" (a Doers key); default Vinod Saharan, who signs the hub's day report
    const vin = Object.values(M.doers).find((x) => /vinod/i.test(x.name)), signer = String(cfgv('Help ticket announce signer', '') || (vin ? vin.key : 'SONI')).toUpperCase();
    const kM = 'RH_HT_ANN_MAIL_' + hub, kW = 'RH_HT_ANN_WA_' + hub;   // each part once; a failed mail is tried again on the next run
    if (mails.length && !(await D.kvGet(kM))) {
      const r = await Ml.send('HT', { live: true, to: mails.join(', '), signer: M.doers[signer] ? signer : 'SONI', suffix: 'BRL ' + hubName(hub),
        subject: 'New on the ' + hubName(hub) + ' desk – Help Ticket button',
        kicker: hubName(hub).toUpperCase() + ' DESK · NEW · ' + U.day(), title: 'Help Ticket', titleRed: 'button',
        body: Ml.p('Dear ' + Ml.esc(names) + ',') +
          Ml.p('The ' + Ml.esc(hubName(hub)) + ' desk now has a red <b>🎫 Help Ticket</b> button at the bottom left of the page. Use it any time you are stuck:') +
          Ml.kv([['🙋 Need assistance', 'How to use the desk, which button to tap, login / PIN, a truck or LR not showing, a wrong tap to undo.'],
            ['⚠️ Report an issue', 'The app is slow or gives an error, ERP / GPS data is wrong, a mail or WhatsApp did not go, a truck or cargo problem at the hub. Tick “Urgent” if work has stopped; add a screenshot or photo if you can.']]) +
          Ml.p('Write one line and press <b>Send ticket</b>. You get a ticket number at once and the management gets your ticket by mail immediately — they will call or reply to you. When it is sorted, open the ticket and tap <b>Solved ✓</b>.') +
          (hub === 'REWARI' ? Ml.p('<b>हिंदी में:</b> हब डेस्क पेज पर नीचे बाईं तरफ़ लाल <b>🎫 Help Ticket</b> बटन है। मदद चाहिए तो “मदद चाहिए” चुनें, कोई गड़बड़ी हो तो “समस्या बताएं” चुनें, एक लाइन लिखें और भेजें। टिकट नंबर तुरंत मिलेगा और मैनेजमेंट को मेल चला जाएगा।') : '') +
          Ml.pageLink('Open the hub desk') });
      out.push(hub + ' mail ' + r); if (r === 'SENT') await D.kvSet(kM, U.now());
    }
    if (hub === 'REWARI' && !(await D.kvGet(kW))) {
      await D.kvSet(kW, U.now());
      const text = ['*रेवाड़ी हब डेस्क – नया Help Ticket बटन*', '', names + ',', '', 'हब डेस्क पेज पर नीचे बाईं तरफ़ लाल 🎫 *Help Ticket* बटन है।',
        '🙋 *मदद चाहिए* – ऐप कैसे चलाएँ, कौन सा बटन दबाएँ, PIN, गाड़ी / LR नहीं दिख रहा',
        '⚠️ *समस्या बताएं* – ऐप नहीं चल रहा, डेटा गलत, मेल / WhatsApp नहीं गया, गाड़ी / माल की दिक्कत', '',
        'एक लाइन लिखें और भेजें – टिकट नंबर तुरंत मिलेगा और मैनेजमेंट को मेल चला जाएगा। काम हो जाए तो टिकट पर *Solved ✓* दबाएँ।', '', '👉 ' + url].join('\n');
      for (const d of ds) if (String(d.mobile || '').length === 10) { try { await W.waSendText(d.mobile, text); out.push('WA ' + d.name); } catch (e) { out.push('WA ' + d.name + ' failed'); } }
    }
  }
  if (out.length) await D.log('HELP TICKET', 'Announcement: ' + out.join(' · '), 0, out.some((x) => /FAILED/.test(x)) ? 'failed' : 'ok');
  return out.join(' · ');
}

/* ---------- hub sheet tab "Help Tickets" (RJ H.T. sheet columns), newest first */
const TAB_HEAD = ['Date of issue', 'H.T. no.', 'Raised by', 'Hub', 'P.C accountable', 'Type', 'About', 'Issue / problem', 'Vehicle / LR', 'Urgent', 'Assigned to', 'Planned date of resolution', 'Actual date resolved', 'Status', 'Screenshot', 'Mail'];
async function tabRows() {
  await table();
  const dt = (v) => { const t = U.date(v); return t ? U.fmt(t, 'Y-m-d H:i:s') : ''; };
  return (await D.all('SELECT * FROM hub_tickets ORDER BY id DESC LIMIT 900')).map((r) => [dt(r.created_at), r.ticket_no, r.raised_by, hubName(r.hub), r.pc, KINDS[r.kind] ? KINDS[r.kind].label : r.kind,
    r.category, r.details, r.ref, r.urgent ? 'Y' : '', r.assigned_to, dt(r.planned_at), dt(r.resolved_at), r.status === 'Open' && U.date(r.planned_at) < U.now() ? 'Open · past plan' : r.status, r.photo, r.mailed]);
}
/* r21 (29 Nov 2026): the office writes what was done on a ticket. The ticket is NOT closed by the office — the person who raised it still taps
   "Solved ✓" (RJ H.T.: the P.C takes the doer's confirmation). The reply shows under the ticket on the desk; the sheet says "Fixed · confirm". */
async function office(no, note) {
  await table(); const t = await D.one('SELECT * FROM hub_tickets WHERE ticket_no=?', [String(no || '').toUpperCase().trim()]); if (!t) return String(no) + ': not found';
  if (t.status === 'Solved') return t.ticket_no + ': already solved';
  note = String(note || '').trim().slice(0, 380); if (!note) return t.ticket_no + ': write what was done';
  await D.q("UPDATE hub_tickets SET status='Fixed · confirm', resolved_note=? WHERE ticket_no=?", [note, t.ticket_no]);
  await D.event({ at: U.now(), hub: t.hub, who: 'Director’s office', login: '', action: 'Help ticket · office reply', note: t.ticket_no + ' · ' + note });
  return t.ticket_no + ': reply saved — ' + t.raised_by + ' sees it on the desk and taps Solved ✓';
}
module.exports = { KINDS, raise, mine, solve, announce, TAB_HEAD, tabRows, office };
