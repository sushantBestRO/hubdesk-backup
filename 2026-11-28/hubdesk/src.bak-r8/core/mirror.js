'use strict';
/* MySQL → hub Google Sheet mirror. The app keeps its data in MySQL; this writes it back into the robot tabs of the hub
   sheet (Trips, Trip LRs, Hub Events, Rewari Stock, Halt Cards, Driver Links, Delivery Board, Damage & Claims, Robot Log,
   Mail Outbox) so the P.C, the Director and every other robot that reads those tabs see the same thing as the page.
   · full()  — every tab, after each 10-minute tick
   · quick() — the tabs a tap changes, 20 s after the last tap (bursts of taps = one write)
   Robot-owned: nobody types in these tabs. The service account needs Editor on the hub sheet. */
const U = require('../util'), D = require('../db'), G = require('../google'), Mst = require('../masters'), cfg = require('../config');
const { TABS, HR, FIRST } = require('../sheetmap');

const OWN = {   // tabs built here (not straight table copies)
  'Rewari Stock': ['LR no.', 'Trip ID', 'Vehicle', 'Billing party', 'Consignee', 'Destination', 'Pkgs', 'Weight kg', 'Offloaded at', 'Hours in stock', 'E-way valid until', 'Hours left', 'Onward vehicle', 'Onward loaded at', 'Part B status', 'LR status', 'Flag'],
  'Robot Log': ['At', 'Job', 'What happened', 'Seconds', 'Status'],
  'Mail Outbox': ['At', 'Rule', 'Mode', 'Subject', 'To', 'Cc', 'From', 'Error', 'Open'],
  'Help Tickets': require('../api/ticket').TAB_HEAD,
  'Available for load · NCR': ['Vehicle', 'Type', 'Capacity kg', 'Where (GPS)', 'Free since', 'Driver mobile', 'Trip ID', 'Hub contact'],
};
const TITLE = { 'Rewari Stock': 'REWARI STOCK — LRs offloaded at Rewari, waiting for an onward vehicle. Written by the robot.', 'Robot Log': 'ROBOT LOG — every run of the robot. Newest on top.',
  'Help Tickets': 'HELP TICKETS — raised from the Help Ticket button on the Rewari and JNPT hub desks (RJ H.T. sheet). Newest on top. Written by the hub app.',
  'Mail Outbox': 'MAIL OUTBOX — every robot mail. DRAFT = held (MODE in Hub Setup); SENT = went out from fms@. Newest on top. Open = read it on the P.C page.' };
const QUICK = ['Trips', 'Trip LRs', 'Hub Events', 'Rewari Stock', 'Halt Cards', 'Driver Links', 'Delivery Board', 'Damage & Claims', 'Mail Outbox', 'Help Tickets'];
let busy = false, timer = null, metaCache = null;

const hubId = () => U.sheetId(cfg.hub_sheet_id);
const cell = (v, type) => {
  if (v === null || v === undefined) return '';
  if (type === 'dt') { const t = U.date(v); return t ? U.fmt(t, 'Y-m-d H:i:s') : ''; }
  if (typeof v === 'number') return v;
  return String(v);
};

/** one sheet's grid info; creates a missing tab (new tabs only: Mail Outbox) */
async function sheetInfo(id, name, ncols) {
  if (!metaCache) metaCache = await G.meta(id);
  let s = (metaCache.sheets || []).find((x) => x.properties.title === name);
  if (!s) {
    await G.api('POST', 'https://sheets.googleapis.com/v4/spreadsheets/' + id + ':batchUpdate', { requests: [{ addSheet: { properties: { title: name, gridProperties: { rowCount: 1000, columnCount: Math.max(26, ncols) } } } }] });
    metaCache = await G.meta(id); s = (metaCache.sheets || []).find((x) => x.properties.title === name);
    if (!s) throw new Error('could not add tab ' + name);
    await G.writeCells(id, [[G.tab(name) + '!A1', TITLE[name] || name], [G.tab(name) + '!A2', 'BRL Rewari Hub Desk · written by the hub app, not by hand']]);
  }
  const have = (s.properties.gridProperties || {}).columnCount || 26;
  if (have < ncols) { await G.addCols(id, s.properties.sheetId, ncols - have); metaCache = null; }
  return s;
}

/** write header + rows into a tab from row 3, blanking rows the previous write used */
async function putTab(id, name, head, rows) {
  const si = await sheetInfo(id, name, head.length), grid = ((si.properties.gridProperties || {}).rowCount || 1000) - HR;   // rows that fit under the header
  if (rows.length > grid) rows = rows.slice(0, grid);   // Hub Events: newest first; full history stays in MySQL
  const kvk = 'RH_MIRROR_N_' + name, prev = Number((await D.kvGet(kvk)) || 0);
  const w = head.length, blank = Array(w).fill('');
  const data = [head].concat(rows.map((r) => r.length === w ? r : r.concat(Array(w - r.length).fill('')).slice(0, w)));
  while (data.length - 1 < Math.min(prev, grid)) data.push(blank);
  const a1 = G.tab(name) + '!A' + HR + ':' + G.col(w - 1) + (HR + data.length - 1);
  // Sheets takes up to ~10 MB a call; 2 000 rows at a time is safe
  for (let i = 0; i < data.length; i += 2000) {
    const part = data.slice(i, i + 2000), r1 = HR + i;
    await G.api('POST', 'https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values:batchUpdate',
      { valueInputOption: 'USER_ENTERED', data: [{ range: G.tab(name) + '!A' + r1 + ':' + G.col(w - 1) + (r1 + part.length - 1), values: part }] });
  }
  await D.kvSet(kvk, rows.length);
  return a1;
}

async function tableRows(table, cols, where = '', order = 'id') {
  const types = await D.cols(table), rows = await D.all('SELECT * FROM `' + table + '` ' + where + ' ORDER BY ' + order);
  return rows.map((r) => cols.map(([, c]) => cell(r[c], types[c])));
}

/** which tabs to write; names as in TABS / OWN */
async function write(names) {
  const id = hubId(); if (!id) return 'hub_sheet_id missing';
  const done = [];
  for (const name of names) {
    try {
      if (TABS[name]) {
        const [table, , cols] = TABS[name];
        const where = table === 'events' ? 'WHERE at > NOW() - INTERVAL ' + (Number(Mst.cfgv('Hub Events in sheet (days)', 21)) || 21) + ' DAY' : table === 'trips' ? "WHERE trip_status <> 'Closed' OR updated_at > NOW() - INTERVAL 45 DAY"
          : table === 'lrs' ? "WHERE updated_at > NOW() - INTERVAL 45 DAY OR lr_status NOT IN ('Delivered')" : table === 'board' ? "WHERE status <> 'Closed' OR updated_at > NOW() - INTERVAL 30 DAY" : '';
        const order = table === 'events' ? 'id DESC' : table === 'board' ? "(status IN ('Unloaded','Closed')), days_at_party DESC, vehicle_no" : table === 'trips' ? 'first_cn_at DESC' : 'id';
        await putTab(id, name, cols.map((c) => c[0]), await tableRows(table, cols, where, order));
      } else if (name === 'Rewari Stock') {
        const H = require('./hub'); const c = await H.ctx(); const st = H.stock(c);
        await putTab(id, name, OWN[name], st.map((s) => [s.lr, s.trip, s.veh, s.party, s.consignee, s.dest, s.pkgs, s.kg, cell(s.off, 'dt'), s.age, cell(s.ev, 'dt'), s.left, s.onward || '', cell(s.loadedAt, 'dt'), s.partB || '', s.status || '', s.flag || '']));
      } else if (name === 'Available for load · NCR') {
        const H = require('./hub'), Al = require('./alerts'); const c = await H.ctx();
        c.halt = await D.Tbl.load('halts', "card LIKE 'OPEN%' OR card LIKE 'ANSWERED%'"); Al.ncr(c);
        await putTab(id, name, OWN[name], (c.ncr || []).map((r) => r.map((v, i) => cell(v, i === 4 ? 'dt' : ''))));
      } else if (name === 'Help Tickets') {
        await putTab(id, name, OWN[name], await require('../api/ticket').tabRows());
      } else if (name === 'Robot Log') {
        const rows = await D.all('SELECT * FROM robot_log ORDER BY id DESC LIMIT 400');
        await putTab(id, name, OWN[name], rows.map((r) => [cell(r.at, 'dt'), r.job, r.what, r.seconds, r.status]));
      } else if (name === 'Mail Outbox') {
        const rows = await D.all('SELECT id, at, code, mode, subject, to_list, cc_list, from_name, error FROM outbox ORDER BY id DESC LIMIT 400'), base = String(cfg.public_url || '').replace(/\/?$/, '/');
        await putTab(id, name, OWN[name], rows.map((r) => [cell(r.at, 'dt'), r.code, r.mode, r.subject, r.to_list, r.cc_list, r.from_name, r.error || '', base + 'admin?t=mail&id=' + r.id]));
      }
      done.push(name);
    } catch (e) {
      const m = U.err(e), hint = /protected/i.test(m) ? ' — the tab is still locked to fms@: run rhHandOverToApp in Apps Script project 58 once' : /permission|403/i.test(m) ? ' — share the hub sheet with the service account as Editor' : '';
      await D.log('MIRROR', name + ': ' + m + hint, 0, 'failed');
    }
  }
  return done.length + ' tabs';
}

async function full() { if (busy) return 'busy'; busy = true; try { return await write(Object.keys(TABS).filter((n) => n !== 'Geo Cache').concat(['Rewari Stock', 'Available for load · NCR', 'Robot Log', 'Mail Outbox', 'Help Tickets'])); } finally { busy = false; } }
async function quick() { if (busy) { touch(); return 'busy'; } busy = true; try { return await write(QUICK); } finally { busy = false; } }
/** called after every tap: one write 20 s after the last tap */
function touch() { if (cfg.mirror === false) return; clearTimeout(timer); timer = setTimeout(() => { quick().then((r) => console.log(new Date().toISOString(), 'mirror', r)).catch((e) => console.error('mirror', e)); }, 20000); }

module.exports = { full, quick, touch, write };
