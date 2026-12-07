'use strict';
/* BRL Hub Desk · PIN login, who is tapping, the page-data cache, uploads.
   Doers tab column H "PIN (page login)": 6 digits per person. Changing a PIN logs that person out on every phone.
   The phone keeps a signed pass for 45 days; every tap is still stamped with the person's name.
   Every API function gets `R` = {key (doer key of this request), ip, after: [] (jobs to run after the phone has its answer)}. */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const U = require('../util'), D = require('../db'), Mst = require('../masters'), H = require('../core/hub'), cfg = require('../config');
const { cfgv } = Mst;
const VER = 'v2.1 · 31 Oct 2026 · Node', LOGO = 'https://lh3.googleusercontent.com/d/1JKLdADiG5sUwKCopNXLWjb4l_Kt7eMP3';

async function secret() { let s = await D.kvGet('RH_PIN_SECRET'); if (!s) { s = U.uuid() + U.uuid(); await D.kvSet('RH_PIN_SECRET', s); } return s; }
async function sign(body, pin) { return crypto.createHmac('sha256', await secret()).update(body + '|' + pin).digest('base64url'); }
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
async function sessKey(tok) {
  const p = String(tok || '').split('.'); if (p.length !== 3 || Number(p[1]) < Date.now()) return '';
  const d = Mst.get().doers[p[0]]; if (!d || !d.pin) return '';
  return eq(await sign(p[0] + '.' + p[1], d.pin), p[2]) ? p[0] : '';
}
async function login(R, pin, sess) {
  let k = await sessKey(sess);
  if (!k) {
    pin = String(pin || '').replace(/\D/g, ''); const ip = String(R.ip || '').replace(/[^0-9a-f.:]/gi, '').slice(0, 45);
    let fails = Number(await D.kvGet('RH_PIN_FAIL_' + ip, 0)); const failAt = Number(await D.kvGet('RH_PIN_FAIL_AT_' + ip, 0));
    if (fails >= 15 && U.now() - failAt < 600) U.fail('Too many wrong PINs. Wait 10 minutes and try again.');
    if (fails >= 15) fails = 0;
    for (const [kk, d] of Object.entries(Mst.get().doers)) if (!k && pin.length >= 4 && d.pin && eq(d.pin, pin)) k = kk;
    if (!k) { await D.kvSet('RH_PIN_FAIL_' + ip, fails + 1); await D.kvSet('RH_PIN_FAIL_AT_' + ip, U.now()); U.fail(pin ? 'Wrong PIN.' : 'Enter your PIN.'); }
    await D.kvSet('RH_PIN_FAIL_' + ip, 0);
    const exp = Date.now() + 45 * 864e5; sess = k + '.' + exp + '.' + (await sign(k + '.' + exp, Mst.get().doers[k].pin));
  }
  R.key = k;
  const u = user(R); if (!u.doers.length) U.fail('Not allowed');
  return { sess, boot: boot(u) };
}
function user(R) {
  const d = Mst.get().doers[R.key]; if (!d) return { email: '', doers: [], hubs: [], all: false };
  const all = /^(P\.C|P\.S|ALL)$/.test(d.hub);
  return { email: 'PIN · ' + d.name, doers: [d], hubs: all ? [] : [d.hub], all };
}
function boot(u) {
  const hubs = Mst.get().hubs.filter((h) => h.role !== 'ORIGIN' && h.hub !== 'JNPT').map((h) => h.hub).concat(['JNPT']);   // JNPT hub desk (20 Nov 2026)
  return { logo: cfgv('Logo URL', LOGO), holdReasons: H.RH.HOLD_REASONS, close: H.RH.CLOSE, halt: H.RH.HALT_STATUS.map((x) => x[0]), ver: VER, pin: true, email: u.email,
    doers: u.doers.map((d) => ({ key: d.key, name: d.name, hub: d.hub, role: d.role || '' })), hubs: u.all ? hubs : hubs.filter((h) => u.hubs.includes(h)) };
}
function allowed(R, hub, who) {
  const u = user(R), d = u.doers.find((x) => x.key === String(who || '').toUpperCase());
  if (!d) U.fail('Pick your name at the top first.');
  if (!u.all && !u.hubs.includes(String(hub).toUpperCase())) U.fail('Your login is not set up for ' + hub + '.');
  return { user: u, doer: d };
}

/* r10 (25 Nov 2026) · JNPT roles — Doers tab column I. Everyone sees every tab and can search; a tap is allowed only for the seat's own work.
   Blank role = full access (people set up before roles). One seat, one clear role: BMP-S organisation structure (s.118–200). */
const JROLE = { TRUCK: ['HEAD', 'PLANNER', 'ARRIVAL'], PLAN: ['HEAD', 'PLANNER', 'CARE'], RUN: ['HEAD', 'PLANNER', 'DISPATCH', 'GATEPASS', 'EWAY', 'POD'], LOT: ['HEAD', 'PLANNER', 'CARE', 'ARRIVAL', 'DISPATCH', 'POD'], MAIL: ['HEAD', 'MAIL', 'ARRIVAL', 'DISPATCH'] };
const JAREA = { decide: 'TRUCK', free: 'TRUCK', reopen: 'TRUCK', intimate: 'PLAN', addlot: 'PLAN', lotedit: 'LOT', droplot: 'PLAN',
  allot: 'RUN', unplan: 'RUN', called: 'RUN', papers: 'RUN', atcfs: 'RUN', carted: 'RUN', close: 'RUN' };
const JNAME = { TRUCK: 'truck decisions', PLAN: 'planning / intimation', RUN: 'runs (allot, papers, carted)', LOT: 'godown lot details (bay, CBM)', MAIL: 'party mails' };
function jcan(doer, area) {
  const role = String((doer || {}).role || ''); if (!role || !area) return;
  if (!(JROLE[area] || []).includes(role)) U.fail('Your login (' + role + ') cannot do ' + JNAME[area] + '. Ask ' + JROLE[area].slice(0, 3).join(' / ') + ' desk, or raise a Help Ticket.');
}
const jact = (doer, ac, plan) => jcan(doer, plan && ac === 'reopen' ? 'RUN' : JAREA[String(ac || '')]);

/* ---------- page data cache: built once per data version, cleared by every tap and every tick */
const CACHE = path.join(__dirname, '..', '..', 'cache');
const dataVer = async () => String(await D.kvGet('RH_DATA_VER', '0'));
async function dataBump() { await D.kvSet('RH_DATA_VER', String(Date.now())); }
async function cacheFile(who, fn, args) { return path.join(CACHE, (await dataVer()).slice(-8) + '_' + who + '_' + fn + '_' + U.key(JSON.stringify(args)).slice(0, 40) + '.json'); }
async function cacheRead(who, fn, args) {
  try { const f = await cacheFile(who, fn, args), st = fs.statSync(f); if (Date.now() - st.mtimeMs > 900000) return null; const o = JSON.parse(fs.readFileSync(f, 'utf8')); o.cached = true; return o; } catch (e) { return null; }
}
async function cacheWrite(who, fn, args, obj) {
  try {
    fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(await cacheFile(who, fn, args), JSON.stringify(obj));
    if (Math.random() < 0.05) fs.readdirSync(CACHE).forEach((x) => { const f = path.join(CACHE, x); try { if (Date.now() - fs.statSync(f).mtimeMs > 1800000) fs.unlinkSync(f); } catch (e) {} });
  } catch (e) {}
}

/* ---------- files from the phone (photos, POD, voice) → public/uploads/yyyymm/… (names nobody can guess) */
const UPLOADS = cfg.upload_dir || path.join(__dirname, '..', '..', 'public', 'uploads');
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/mpeg': '.mp3' };
function saveFile(dataUrl, name) {
  const m = String(dataUrl || '').match(/^data:([\w\/\-\.+]+)(?:;[^,]*)?;base64,(.+)$/s); if (!m) return '';
  const bytes = Buffer.from(m[2], 'base64'); if (bytes.length > 12 * 1024 * 1024) U.fail('File too big (max 12 MB)');
  const ext = EXT[m[1].split(';')[0]]; if (!ext) U.fail('Only photos and voice notes can be uploaded');
  const sub = U.fmt(U.now(), 'Ym'), dir = path.join(UPLOADS, sub); fs.mkdirSync(dir, { recursive: true });
  const file = String(name).replace(/[^\w\-]/g, '_') + '_' + U.uuid().slice(0, 12) + ext;
  fs.writeFileSync(path.join(dir, file), bytes);
  return String(cfg.public_url || '').replace(/\/+$/, '') + '/uploads/' + sub + '/' + file;
}
module.exports = { jcan, jact, VER, LOGO, sessKey, login, user, boot, allowed, dataBump, cacheRead, cacheWrite, saveFile };
