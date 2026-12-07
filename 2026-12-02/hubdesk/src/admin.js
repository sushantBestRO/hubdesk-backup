'use strict';
/* BRL Hub Desk · P.C / Director page (/admin): robot log, mail outbox (DRAFT mode reads here), damage & claims, instructions,
   every tap (events), trips, delivery board. Login = the same PIN, only for Doers whose "Hub / role" is P.C, P.S or ALL. */
const crypto = require('crypto');
const U = require('./util'), D = require('./db'), Mst = require('./masters'), H = require('./core/hub'), N = require('./core/north'), A = require('./api/auth');
const { cfgv } = Mst;
const e = U.esc;

async function cookieSecret() { return (await D.kvGet('RH_PIN_SECRET')) || 'x'; }
async function signCookie(v) { return v + '.' + crypto.createHmac('sha256', await cookieSecret()).update('admin|' + v).digest('base64url'); }
async function readCookie(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)brl_hub_admin=([^;]+)/); if (!m) return null;
  const raw = decodeURIComponent(m[1]), i = raw.lastIndexOf('.'), v = raw.slice(0, i);
  if ((await signCookie(v)) !== raw) return null;
  const [who, exp, csrf] = v.split('|'); if (Number(exp) < Date.now()) return null;
  return { who, csrf };
}
const CSS = `:root{--red:#C8102E;--ink:#1A1A1A;--line:#E4E0DE;--soft:#F7F5F4}*{box-sizing:border-box}body{margin:0;font:14px/1.45 Arial,Helvetica,sans-serif;color:var(--ink);background:#fff}
header{border-bottom:3px solid var(--red);padding:12px 16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap}header b{font:900 18px 'Arial Black',Arial;text-transform:uppercase}header .k{color:var(--red);font-size:11px;letter-spacing:2px;font-weight:bold}
nav{display:flex;gap:6px;flex-wrap:wrap;padding:10px 16px}nav a{padding:7px 12px;border:1px solid var(--line);border-radius:4px;color:var(--ink);text-decoration:none;font-weight:bold}nav a.on{background:var(--ink);color:#fff;border-color:var(--ink)}
main{padding:0 16px 40px}.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:4px}table{border-collapse:collapse;width:100%;font-size:13px}
th{position:sticky;top:0;background:var(--soft);text-align:left;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--red);padding:7px 8px;border-bottom:2px solid var(--red);white-space:nowrap}
td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}td.n{font-variant-numeric:tabular-nums;white-space:nowrap}.msg{background:#FFF4D6;border-left:4px solid #C77700;padding:8px 12px;margin:10px 0}
.st{font-weight:bold}.st.FAILED,.st.failed{color:var(--red)}.st.DRAFT{color:#C77700}.st.SENT,.st.ok{color:#1E7B34}button{background:var(--red);color:#fff;border:0;border-radius:4px;padding:8px 14px;font-weight:bold;cursor:pointer}
button.g{background:#fff;color:var(--ink);border:1px solid var(--ink)}input,select{font:inherit;padding:6px;border:1px solid #bbb;border-radius:4px}iframe{width:100%;height:70vh;border:1px solid var(--line)}
.login{max-width:320px;margin:60px auto;text-align:center}.login input{width:100%;font-size:22px;text-align:center;margin:12px 0}`;
const shell = (me, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>BRL Hub Desk · P.C</title><style>' + CSS + '</style></head><body>' +
  '<header><img src="' + e(cfgv('Logo URL', A.LOGO)) + '" alt="" height="40"><div><div class="k">REWARI HUB DESK · ' + e(A.VER) + '</div><b>P.C page</b></div>' + (me ? '<div style="margin-left:auto">' + e(me.name) + ' · <a href="admin?do=logout">Log out</a></div>' : '') + '</header>' + body + '</body></html>';
const tableHtml = (head, rows) => '<div class="wrap"><table><tr>' + head.map((x) => '<th>' + x + '</th>').join('') + '</tr>' + rows.map((r) => '<tr>' + r.join('') + '</tr>').join('') + '</table></div>';
const td = (v, cls) => '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + e(v) + '</td>';
const at = (v) => U.f(v);

async function handle(req, res) {
  await Mst.load();
  const body = req.body || {}, q = req.query || {};
  let msg = '', ck = await readCookie(req);
  if (q.do === 'logout') { res.setHeader('Set-Cookie', 'brl_hub_admin=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'); return res.redirect('admin'); }
  if (req.method === 'POST' && body.do === 'login') {
    try {
      const R = { key: '', ip: req.ip, after: [] }; await A.login(R, String(body.pin || ''), '');
      const d = Mst.get().doers[R.key]; if (!/^(P\.C|P\.S|ALL)$/.test(d.hub)) U.fail('This page is for the P.C, P.S and the Director’s office.');
      const csrf = U.uuid(), v = await signCookie(d.key + '|' + (Date.now() + 12 * 3600e3) + '|' + csrf);
      res.setHeader('Set-Cookie', 'brl_hub_admin=' + encodeURIComponent(v) + '; Path=/; Max-Age=43200; HttpOnly; SameSite=Strict' + (req.secure ? '; Secure' : ''));
      ck = { who: d.key, csrf };
    } catch (x) { msg = x.message; }
  }
  const me = ck ? Mst.get().doers[ck.who] : null;
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Frame-Options', 'DENY');
  if (!me) return res.send(shell(null, '<form class="login" method="post"><h2>P.C · P.S · Director</h2><input type="password" name="pin" inputmode="numeric" autocomplete="one-time-code" autofocus placeholder="PIN"><input type="hidden" name="do" value="login"><button>Open</button>' + (msg ? '<div class="msg">' + e(msg) + '</div>' : '') + '</form>'));
  if (req.method === 'POST' && body.do !== 'login') {
    if (body.csrf !== ck.csrf) msg = 'Page expired — open it again.';
    else try {
      if (body.do === 'tick') msg = 'Robot run: ' + (await H.tick());
      if (body.do === 'claim') { await D.q('UPDATE damage SET status=?, booking_reply=? WHERE report_id=?', [['OPEN', 'SETTLED', 'NO CLAIM', 'DEBIT NOTE'].includes(body.status) ? body.status : 'OPEN', String(body.reply || '').slice(0, 600), body.id]); msg = 'Saved.'; }
      if (body.do === 'insdone') { await D.q("UPDATE instructions SET status='DONE', done_at=NOW(), done_by=? WHERE id=?", [me.name, Number(body.id)]); await D.lock(async () => { const B = await D.Tbl.load('board'); await N.decorate(B); await B.flush(); }); await A.dataBump(); msg = 'Marked done.'; }
      if (body.do === 'masters') { await Mst.load(true); await A.dataBump(); msg = 'Yellow tabs read again from the hub sheet.'; }
    } catch (x) { msg = x.message; }
  }
  const form = (d, label, cls = '', extra = '') => '<form method="post" style="display:inline"><input type="hidden" name="csrf" value="' + e(ck.csrf) + '"><input type="hidden" name="do" value="' + d + '">' + extra + '<button class="' + cls + '">' + label + '</button></form>';
  const tabs = { log: 'Robot log', mail: 'Mails', dmg: 'Damage & claims', ins: 'Instructions', ev: 'Taps', trips: 'Trips', board: 'Delivery board' }, t = tabs[q.t] ? q.t : 'log';
  let out = '<nav>' + Object.keys(tabs).map((k) => '<a class="' + (t === k ? 'on' : '') + '" href="admin?t=' + k + '">' + tabs[k] + '</a>').join('') + '</nav><main>' + (msg ? '<div class="msg">' + e(msg) + '</div>' : '');
  if (t === 'log') {
    out += '<p>MODE <b>' + e(cfgv('MODE (DRAFT / SEND)', 'DRAFT')) + '</b> (Hub Setup) &nbsp; ' + form('tick', 'Run robot now') + ' ' + form('masters', 'Read yellow tabs again', 'g') + '</p>';
    out += tableHtml(['At', 'Job', 'What happened', 's', 'Status'], (await D.all('SELECT * FROM robot_log ORDER BY id DESC LIMIT 200')).map((r) => [td(at(r.at), 'n'), td(r.job), td(r.what), td(r.seconds, 'n'), '<td class="st ' + e(r.status) + '">' + e(r.status) + '</td>']));
  } else if (t === 'mail') {
    const m = q.id ? await D.one('SELECT * FROM outbox WHERE id=?', [Number(q.id)]) : null;
    if (m) out += '<p><a href="admin?t=mail">← all mails</a></p><p><b>' + e(m.subject) + '</b><br>To: ' + e(m.to_list) + '<br>Cc: ' + e(m.cc_list) + '<br>From: ' + e(m.from_name) + ' · reply to ' + e(m.reply_to) + ' · <span class="st ' + e(m.mode) + '">' + e(m.mode) + '</span> ' + e(m.error) + '</p><iframe sandbox srcdoc="' + e(m.html) + '"></iframe>';
    else out += tableHtml(['At', 'Rule', 'Status', 'Subject', 'To'], (await D.all('SELECT id, at, code, mode, subject, to_list FROM outbox ORDER BY id DESC LIMIT 300')).map((r) => [td(at(r.at), 'n'), td(r.code), '<td class="st ' + e(r.mode) + '">' + e(r.mode) + '</td>', '<td><a href="admin?t=mail&id=' + r.id + '">' + e(r.subject) + '</a></td>', td(r.to_list)]));
  } else if (t === 'dmg') {
    out += tableHtml(['Report', 'At', 'By', 'Vehicle · LR', 'What', 'Consignor', 'Photos', 'Repeat', 'Status · booking reply'], (await D.all('SELECT * FROM damage ORDER BY id DESC LIMIT 200')).map((r) => {
      const ph = String(r.photos || '').split('\n').filter(Boolean).map((u, n) => '<a href="' + e(u) + '" target="_blank">' + (n + 1) + '</a>').join(' ');
      const sel = '<select name="status">' + ['OPEN', 'SETTLED', 'NO CLAIM', 'DEBIT NOTE'].map((s) => '<option' + (r.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>';
      return [td(r.report_id), td(at(r.at), 'n'), td(r.by_name), td(r.vehicle_no + ' · ' + r.lr_cn), td(r.qty + ' ' + r.unit + ' ' + r.type + ' — ' + r.what_happened), td(r.consignor), '<td>' + ph + '</td>', td(r.repeat_30d, 'n'),
        '<td>' + form('claim', 'Save', 'g', '<input type="hidden" name="id" value="' + e(r.report_id) + '">' + sel + ' <input name="reply" value="' + e(r.booking_reply) + '" placeholder="booking reply / claim"> ') + '</td>'];
    }));
  } else if (t === 'ins') {
    out += '<p>Instructions the desk recorded from a phone call. Instructions typed by booking stay in the hub sheet tab “Delivery Instructions”.</p>';
    out += tableHtml(['Given at', 'Vehicle / LR', 'Instruction', '₹', 'Details', 'Given by', 'Status'], (await D.all('SELECT * FROM instructions ORDER BY id DESC LIMIT 300')).map((r) => [td(at(r.given_at), 'n'), td(r.ref), td(r.instruction), td(r.amount, 'n'), td(r.details), td(r.given_by),
      '<td>' + (r.status === 'DONE' ? 'DONE · ' + e(r.done_by) : form('insdone', 'Mark done', 'g', '<input type="hidden" name="id" value="' + r.id + '">')) + '</td>']));
  } else if (t === 'ev') {
    out += tableHtml(['At', 'Hub', 'Who', 'Vehicle', 'Trip', 'LR', 'Action', 'Reason', 'Note'], (await D.all('SELECT * FROM events ORDER BY id DESC LIMIT 300')).map((r) => [td(at(r.at), 'n'), td(r.hub), td(r.who), td(r.vehicle), td(r.trip_id), td(r.lr_no), td(r.action), td(r.reason), td(r.note)]));
  } else if (t === 'trips') {
    out += tableHtml(['Trip', 'Vehicle', 'Status', 'Flag', 'LRs', 'Fill', 'Stops done', 'GPS', 'Closing'], (await D.all("SELECT * FROM trips WHERE trip_status <> 'Closed' OR updated_at > NOW() - INTERVAL 7 DAY ORDER BY first_cn_at DESC LIMIT 400")).map((r) =>
      [td(r.trip_id), td(r.vehicle_no), td(r.trip_status), td(r.flag), td(r.lrs, 'n'), td(r.fill_pct !== null ? Math.round(r.fill_pct * 100) + '%' : '', 'n'), td(r.stops_done), td(r.now_at_gps + (r.gps_time ? ' · ' + at(r.gps_time) : '')), td(r.vehicle_closing_status)]));
  } else if (t === 'board') {
    out += tableHtml(['Vehicle', 'Status', 'Reason', 'Office', 'Consignee → destination', 'CNs', 'Reached', 'Days', 'Detention', 'Escalations'], (await D.all("SELECT * FROM board ORDER BY (status IN ('Unloaded','Closed')), days_at_party DESC, vehicle_no LIMIT 1500")).map((r) =>
      [td(r.vehicle_no), td(r.status), td(r.reason), td(r.booking_office), td(r.consignee + ' → ' + r.destination), td(r.cns), td(r.reached_at ? at(r.reached_at) : '', 'n'), td(r.days_at_party, 'n'), td(r.detention_per_day ? '₹' + r.detention_per_day + '/day' : ''), td(r.escalations, 'n')]));
  }
  res.send(shell(me, out + '</main>'));
}
module.exports = { handle };
