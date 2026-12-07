'use strict';
/* BRL Hub Desk · robot mails — the shared BRL_Mail_v2 look (white page, red caps, td cells only), sent from fms@ with the doer's name as
   From name, signed by the doer of that step (Mail Rules → "Signed by"), sg@ on CC.
   MODE DRAFT (Hub Setup) = nothing leaves: every mail waits in the outbox, readable on /admin.  MODE SEND = SMTP (nodemailer). */
const nodemailer = require('nodemailer');
const U = require('./util'), D = require('./db'), Mst = require('./masters'), cfg = require('./config');
const { cfgv } = Mst;

const B = { INK: '#1A1A1A', RED: '#C8102E', GREY: '#8A8A8A', SUB: '#555555', LINE: '#E2E2E2', SANS: 'Arial,Helvetica,sans-serif', HEAVY: "'Arial Black','Arial Bold',Arial,Helvetica,sans-serif" };
const F = (size, lh, extra = '') => 'font-family:' + B.SANS + ';font-size:' + size + 'px;line-height:' + lh + 'px;' + extra;
const esc = U.esc;

const INTERNAL = (x) => /^[^@\s]+@bestroadways\.com$/i.test(String(x).trim());   // the only domain the hub desk may mail
function page(o) {
  const head = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:2px solid ' + B.RED + '"><tr>' +
    '<td style="padding:0 0 8px 0;' + F(11, 15, 'font-weight:bold;letter-spacing:2px;color:' + B.RED + ';text-transform:uppercase') + '">' + (o.kicker || '') + '</td>' +
    '<td align="right" style="padding:0 0 8px 8px;' + F(11, 15, 'font-weight:bold;letter-spacing:2px;color:' + B.GREY + ';white-space:nowrap') + '">BEST ROADWAYS LIMITED</td></tr></table>';
  const t = o.title || '', tr = o.titleRed || '';
  const ttl = t || tr ? '<div style="font-family:' + B.HEAVY + ';font-weight:900;font-size:24px;line-height:28px;letter-spacing:0.3px;text-transform:uppercase;color:' + B.INK + ';margin:18px 0 16px 0">' +
    t + (tr ? (t ? '<br>' : '') + '<span style="color:' + B.RED + '">' + tr + '</span>' : '') + '</div>' : '<div style="height:16px;line-height:16px;font-size:1px">&nbsp;</div>';
  const gloss = o.glossary ? '<p style="' + F(11, 16, 'color:' + B.GREY + ';margin:16px 0 0 0') + '">' + o.glossary + '</p>' : '';
  const sig = '<p style="' + F(14, 21, 'color:' + B.INK + ';margin:24px 0 0 0') + '">' + (o.signature || '') + '</p>';
  const foot = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-top:2px solid ' + B.RED + '"><tr>' +
    '<td style="padding-top:8px;' + F(11, 15, 'font-weight:bold;letter-spacing:2px;color:' + B.GREY) + '">BEST ROADWAYS LIMITED · EST. 1985</td>' +
    '<td align="right" style="padding-top:8px;' + F(11, 15, 'font-weight:bold;letter-spacing:2px;color:' + B.RED) + '">40 YEARS</td></tr></table>';
  return '<div style="-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;text-size-adjust:100%;margin:0;padding:0">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;width:100%;max-width:680px"><tr>' +
    '<td style="padding:22px 16px;' + F(14, 21, 'color:' + B.INK) + '">' + head + ttl + (o.body || '') + gloss + sig + foot + '</td></tr></table></div>';
}
const p = (t) => '<p style="' + F(14, 21, 'color:' + B.INK + ';margin:0 0 12px 0') + '">' + t + '</p>';
const small = (t) => '<p style="' + F(12, 17, 'color:' + B.SUB + ';margin:0 0 10px 0') + '">' + t + '</p>';
const h = (t) => '<div style="' + F(11, 15, 'font-weight:bold;letter-spacing:2px;color:' + B.RED + ';text-transform:uppercase;margin:22px 0 8px 0') + '">' + t + '</div>';
const red = (t) => '<b style="color:' + B.RED + '">' + t + '</b>';
const button = (url, t) => '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin-top:4px"><tr><td bgcolor="' + B.RED + '" style="background:' + B.RED + ';border-radius:3px">' +
  '<a href="' + esc(url) + '" style="display:inline-block;padding:6px 12px;' + F(12, 16, 'font-weight:bold;color:#FFFFFF;text-decoration:none;white-space:nowrap') + '">' + (t || 'Update') + '</a></td></tr></table>';
function stats(items) {
  const w = Math.floor(100 / Math.max(1, items.length));
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px 0;table-layout:fixed"><tr>' + items.map((x) =>
    '<td width="' + w + '%" valign="top" style="border-top:3px solid ' + B.RED + ';padding:10px 10px 0 0">' +
    '<div style="font-family:' + B.HEAVY + ';font-weight:900;font-size:' + (String(x[0]).replace(/<[^>]+>/g, '').length > 6 ? 18 : 24) + 'px;line-height:28px;color:' + B.RED + ';white-space:nowrap">' + x[0] + '</div>' +
    '<div style="' + F(13, 17, 'font-weight:bold;color:' + B.INK + ';margin-top:4px') + '">' + x[1] + '</div>' +
    '<div style="' + F(12, 16, 'color:' + B.SUB + ';margin-top:2px') + '">' + (x[2] || '') + '</div></td>').join('') + '</tr></table>';
}
const TH = (t, w) => '<td' + (w ? ' width="' + w + '"' : '') + ' valign="bottom" style="padding:6px 8px 6px 0;border-bottom:2px solid ' + B.RED + ';' + F(11, 14, 'font-weight:bold;letter-spacing:1px;color:' + B.RED + ';text-transform:uppercase') + '">' + t + '</td>';
function table(head, rows, opt = {}) {
  if (opt.stack === true || (opt.stack !== false && head.length > 5)) return stack(head, rows);
  const fixed = opt.fixed !== false && (opt.widths || head.length >= 4);
  let s = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;' + (fixed ? 'table-layout:fixed;' : '') + 'margin:0 0 14px 0"><tr>' +
    head.map((c, i) => TH(c, opt.widths && opt.widths[i])).join('') + '</tr>';
  rows.forEach((r) => { s += '<tr>' + r.map((c) => { const x = String(c == null ? '' : c); return /^<td[\s>]/i.test(x) ? x : '<td valign="top" style="padding:8px 8px 8px 0;border-bottom:1px solid ' + B.LINE + ';' + F(13, 18, 'color:' + B.INK + ';word-wrap:break-word') + '">' + x + '</td>'; }).join('') + '</tr>'; });
  return s + '</table>';
}
function kv(pairs) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;table-layout:fixed;margin:4px 0 14px 0">' + pairs.map((x) =>
    '<tr><td width="36%" valign="top" style="padding:8px 10px 8px 0;border-bottom:1px solid ' + B.LINE + ';' + F(13, 18, 'color:' + B.GREY + ';word-wrap:break-word') + '">' + x[0] + '</td>' +
    '<td valign="top" style="padding:8px 0;border-bottom:1px solid ' + B.LINE + ';' + F(13, 18, 'color:' + B.INK + ';word-wrap:break-word') + '">' + (x[1] == null ? '' : x[1]) + '</td></tr>').join('') + '</table>';
}
function stack(head, rows) {
  let s = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;table-layout:fixed;margin:0 0 14px 0"><tr>' + TH(head[0], '34%') + TH('Details') + '</tr>';
  rows.forEach((r) => {
    const lines = [];
    for (let i = 1; i < head.length; i++) { const v = String(r[i] == null ? '' : r[i]); if (v === '' || v === '—' || v === '-') continue; lines.push('<span style="' + F(10, 16, 'font-weight:bold;letter-spacing:1px;color:' + B.GREY + ';text-transform:uppercase') + '">' + head[i] + '</span>&nbsp; ' + v); }
    s += '<tr><td valign="top" style="padding:8px 8px 8px 0;border-bottom:1px solid ' + B.LINE + ';' + F(13, 18, 'font-weight:bold;color:' + B.INK + ';word-wrap:break-word') + '">' + (r[0] || '') + '</td>' +
      '<td valign="top" style="padding:8px 0;border-bottom:1px solid ' + B.LINE + ';' + F(13, 19, 'color:' + B.INK + ';word-wrap:break-word') + '">' + lines.join('<br>') + '</td></tr>';
  });
  return s + '</table>';
}
function plain(html) {
  return String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|tr|div|h\d)>/gi, '\n').replace(/<\/td>/gi, ' | ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

/* ---------------------------------------------------------------------------------------------- the robot's mail */
function sig(d) {
  const m = U.mob(d.mobile);
  return 'Regards,<br><b>' + esc(d.name) + '</b>' + (d.desig ? '<br>' + esc(d.desig) : '') + '<br>Best Roadways Limited' +
    (m ? '<br>Mobile: <a href="tel:+91' + m + '" style="color:' + B.INK + ';text-decoration:none">+91 ' + m.slice(0, 5) + ' ' + m.slice(5) + '</a>' : '') +
    (d.mail ? '<br><a href="mailto:' + esc(d.mail) + '" style="color:' + B.RED + ';text-decoration:none">' + esc(d.mail) + '</a>' : '');
}
const pageLink = (t = 'Open the hub page') => { const u = cfgv('Hub fast page URL', cfg.public_url || ''); return u ? button(u, t) : ''; };
let transport = null;
let waHook = null;   // set by whatsapp.js (avoids a require loop)
const setWaHook = (fn) => { waHook = fn; };
const state = { forceDraft: false };   // CLI "morning" test: everything stays a draft

/** o = {subject, kicker, title, titleRed, body, glossary, to, cc, signer, key, everyH, live} → 'SENT' | 'DRAFT' | 'SKIPPED' | 'FAILED'
    live: true = a person's own request (Help Ticket, 24 Nov 2026) — goes out even in MODE DRAFT and on Sunday */
async function send(code, o) {
  const M = Mst.get(), rule = M.rules[code] || { send: true, to: '', cc: '', signer: 'SONI' }, test = state.forceDraft, live = !!o.live && !test;
  if (!rule.send && !test) return 'SKIPPED';
  if (!test && !live && U.fmt(U.now(), 'N') == 7 && !/^y/i.test(cfgv('Sunday mails (Y/N)', 'N'))) return 'SKIPPED';     // no robot mail on Sunday
  if (o.key) {
    const k = 'RHM_' + code + '_' + U.key(o.key).slice(0, 80), last = Number(await D.kvGet(k, 0));
    if (last && (!o.everyH || U.now() - last < o.everyH * 3600)) return 'SKIPPED';
    await D.kvSet(k, U.now());
  }
  const sk = String(o.signer || '').toUpperCase() || rule.signer || 'SONI';
  const d = M.doers[sk] || M.doers.SONI || { name: 'Rewari Hub', desig: '', mobile: '', mail: 'delhidelivery@bestroadways.com' };
  let to = U.uniq(U.mailList(rule.to).concat(U.mailList(o.to)));
  let cc = U.uniq(U.mailList(rule.cc).concat(U.mailList(o.cc), U.mailList(cfgv('Robot CC on every mail', ''))));
  // HARD LOCK (Suyashh, 25-Nov-2026): the hub desk mails BRL staff only; any address outside @bestroadways.com is dropped and logged
  const outside = o.approvedExternal ? [] : to.concat(cc).filter((x) => !INTERNAL(x));   // r14
  if (outside.length) { to = to.filter(INTERNAL); cc = cc.filter(INTERNAL); await D.log('MAIL ' + code, 'BLOCKED external: ' + outside.join(', ') + ' · ' + (o.subject || ''), 0, 'blocked'); }
  if (!to.length) { to = cc.splice(0, 1); if (!to.length) return 'SKIPPED'; }
  cc = cc.filter((x) => !to.includes(x));
  // Dronagiri P.C on every INTERNAL alert (all recipients @bestroadways.com); client mails (any outside address) are left as they are; never twice
  const PC = 'p.c.dronagiri@bestroadways.com', all = to.concat(cc).map((x) => String(x).toLowerCase());
  if (all.every((x) => /@bestroadways\.com$/.test(x)) && !all.includes(PC)) cc.push(PC);
  const html = page({ kicker: o.kicker, title: o.title, titleRed: o.titleRed, body: o.body, glossary: o.glossary, signature: sig(d) });
  const name = (d.name || 'Rewari Hub') + ' · ' + (o.suffix || cfgv('Sender name suffix', 'BRL Rewari Hub')), reply = d.mail || 'delhidelivery@bestroadways.com';
  const mode = live || (!test && String(cfgv('MODE (DRAFT / SEND)', 'DRAFT')).toUpperCase() === 'SEND') ? 'SEND' : 'DRAFT';
  let res = 'DRAFT', e = '';
  if (mode === 'SEND') {
    try {
      if (!cfg.smtp_host) throw new Error('SMTP not set (config smtp_host)');
      transport = transport || nodemailer.createTransport({ host: cfg.smtp_host, port: cfg.smtp_port || 587, secure: Number(cfg.smtp_port) === 465, auth: cfg.smtp_user ? { user: cfg.smtp_user, pass: cfg.smtp_pass } : undefined });
      await transport.sendMail({ from: { name, address: cfg.mail_from || 'fms@bestroadways.com' }, to, cc, replyTo: reply, subject: o.subject, html, text: plain(html) });
      res = 'SENT';
    } catch (x) { res = 'FAILED'; e = U.err(x); }
  }
  await D.q('INSERT INTO outbox (at, code, mode, to_list, cc_list, subject, html, from_name, reply_to, error) VALUES (NOW(),?,?,?,?,?,?,?,?,?)',
    [code, res, to.join(', '), cc.join(', '), String(o.subject || '').slice(0, 400), html, name, reply, e]);
  await D.log('MAIL ' + code, res + ' · ' + (o.subject || '') + ' → ' + to.join(', ') + (e ? ' · ' + e : ''), 0, res);
  if (res !== 'FAILED' && waHook) { try { await waHook(code, o); } catch (x) { await D.log('WA', 'alert failed: ' + U.err(x), 0, 'failed'); } }
  return res;
}
module.exports = { page, p, small, h, red, button, stats, table, kv, plain, esc, sig, pageLink, send, setWaHook, state };
