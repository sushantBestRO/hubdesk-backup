/* BRL Hub Desk · v2.0 · 30 Oct 2026 (PHP + MySQL) — the desk page at bestroadways.com/hub.
   Talks only to the server (/api) (POST {fn, args, sess} → {ok, r}). Shows the last data saved on the phone at once, then refreshes. */
var GAS = false;
var S = { hub: '', who: '', view: '', data: null, north: null, pick: {}, close: {}, bulk: {}, f: {}, open: {}, dfilter: 'at', bulkN: false, sel: {}, hi: '' };
var LS = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  obj: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } } };
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function jq(s) { return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")); }
function toast(msg, err) { var t = $('toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(function () { t.style.display = 'none'; }, err ? 6000 : 3500); }
var SESS = BOOT.pin ? (LS.get('rh_sess') || '') : '';

/* ---------- transport: google.script.run on the robot page, fetch → doPost on the website */
function call(fn, args, ok, fail) {
  if (GAS) {
    var r = google.script.run.withSuccessHandler(ok).withFailureHandler(fail);
    if (fn === 'login') r.rhApiLogin(args[0], args[1]); else if (BOOT.pin) r.rhApiCall(SESS, fn, args); else r[fn].apply(r, args);
    return;
  }
  var body = fn === 'login' ? { fn: 'login', pin: args[0], sess: args[1] } : { fn: fn, args: args, sess: SESS };
  fetch(EXEC, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (j.ok) ok(j.r); else fail({ message: j.err }); })
    .catch(function () { fail({ message: 'No network — check the internet and try again' }); });
}
function api(fn, args, ok, tries) {
  tries = tries || 0;
  call(fn, args, ok, function (e) {
    var m = String(e && e.message || e).replace(/^Exception:\s*/, '');
    if (/^LOGIN:/.test(m)) { logout(); return; }
    if (/robot is saving/i.test(m) && tries < 2) { toast('Saving… trying again'); setTimeout(function () { api(fn, args, ok, tries + 1); }, 8000); return; }
    toast(m, true); busy(false);
  });
}

/* ---------- PIN login */
function pinScreen(msg) {
  $('hub').style.display = 'none'; $('who').style.display = 'none'; $('nav').innerHTML = ''; $('srch').style.display = 'none'; $('fab').style.display = 'none'; $('htfab').style.display = 'none';
  $('main').innerHTML = '<div class="pinbox"><h2>Hub Desk</h2><div class="meta">Enter your PIN</div>' +
    '<input id="pin" type="password" inputmode="numeric" autocomplete="one-time-code" maxlength="8" style="margin-top:14px">' +
    '<button class="btn" id="go">Open</button><div class="flag">' + esc(msg || '') + '</div></div>';
  $('go').onclick = function () { login($('pin').value, ''); };
  $('pin').onkeydown = function (e) { if (e.key === 'Enter') login(this.value, ''); };
  setTimeout(function () { try { $('pin').focus(); } catch (e) {} }, 100);
}
function login(pin, sess) {
  if (!sess) $('main').innerHTML = '<div class="empty">Checking…</div>';
  call('login', [pin, sess], function (r) {
    SESS = r.sess; LS.set('rh_sess', SESS); LS.set('rh_boot', JSON.stringify(r.boot));
    for (var k in r.boot) BOOT[k] = r.boot[k];
    start();
  }, function (e) { LS.set('rh_sess', ''); SESS = ''; pinScreen(String(e && e.message || e).replace(/^Exception:\s*/, '')); });
}
function logout() { LS.set('rh_sess', ''); LS.set('rh_boot', ''); SESS = ''; pinScreen('Please enter your PIN again.'); }
function busy(on) { Array.prototype.forEach.call(document.querySelectorAll('.btn'), function (b) { if (on) { b.dataset.t = b.textContent; b.disabled = true; } else if (b.dataset.t) { b.textContent = b.dataset.t; } }); if (!on) render(); }

/* ---------- start: on the website a saved pass + saved setup opens at once (no round trip) */
$('logo').src = BOOT.logo;
function bootUp() {
  if (!BOOT.pin) { start(); return; }
  var cb = LS.obj('rh_boot');
  if (SESS && cb && cb.doers && cb.doers.length) { for (var k in cb) BOOT[k] = cb[k]; start(); return; }
  if (SESS) login('', SESS); else pinScreen();
}
function start() {
  $('hub').innerHTML = ''; $('who').innerHTML = ''; $('who').style.display = ''; $('hub').style.display = ''; $('srch').style.display = ''; $('fab').style.display = ''; $('htfab').style.display = '';
  BOOT.hubs.forEach(function (h) { var o = document.createElement('option'); o.value = h; o.textContent = h === 'JNPT' ? 'JNPT hub' : h.charAt(0) + h.slice(1).toLowerCase() + ' hub'; $('hub').appendChild(o); });
  var w0 = document.createElement('option'); w0.value = ''; w0.textContent = 'Who is tapping? (choose)'; $('who').appendChild(w0);
  BOOT.doers.forEach(function (d) { var o = document.createElement('option'); o.value = d.key; o.textContent = d.name; $('who').appendChild(o); });
  S.hub = LS.get('rh_hub') && BOOT.hubs.indexOf(LS.get('rh_hub')) > -1 ? LS.get('rh_hub') : (BOOT.hubs.indexOf('REWARI') > -1 ? 'REWARI' : BOOT.hubs[0]);
  S.who = BOOT.doers.length === 1 ? BOOT.doers[0].key : (LS.get('rh_who') || '');
  S.view = S.hub === 'JNPT' ? 'jnpt' : LS.get('rh_view') || (S.hub === 'REWARI' ? 'del' : 'veh');
  $('hub').value = S.hub; $('who').value = S.who;
  if (BOOT.hubs.length < 2) $('hub').style.display = 'none';
  $('hub').onchange = function () { S.hub = this.value; LS.set('rh_hub', S.hub); S.view = S.hub === 'REWARI' ? 'del' : S.hub === 'JNPT' ? 'jnpt' : 'veh'; S.data = LS.obj('rh_d_' + S.hub); render(); load(); };
  $('who').onchange = function () { S.who = this.value; LS.set('rh_who', S.who); };
  if (BOOT.doers.length === 1) $('who').style.display = 'none';
  $('q').onkeydown = function (e) { if (e.key === 'Enter') search(); };
  S.data = LS.obj('rh_d_' + S.hub); S.north = LS.obj('rh_n'); S.plan = LS.obj('rh_p');           // last data on this phone → shown at once
  if (S.data) { prefill(); S.stale = true; render(); } else $('main').innerHTML = '<div class="empty">Loading…</div>';
  load(true);
  if (!LS.get('rh_ht_intro')) setTimeout(htIntro, 1500);   // once per phone: tell them about the Help Ticket button
  if (!window._rhTimer) window._rhTimer = setInterval(function () { if (!document.hidden && S.data && idle()) load(true); }, 120000);
}
function idle() { return !(typeof JP !== 'undefined' && (Object.keys(JP.sel).length || JP.form)) && !(typeof JN !== 'undefined' && Object.keys(JN.pick).some(function (k) { return JN.pick[k] && JN.pick[k].d; })) && !Object.keys(S.open).length && !S.bulkN && $('sheet').style.display !== 'flex' && !Object.keys(S.pick).some(function (k) { return S.pick[k] && !S.pick[k].preset; }); }

function load(quiet) {
  if (!quiet) $('main').innerHTML = '<div class="empty">Loading…</div>';
  var hub = S.hub, left = S.hub === 'REWARI' ? 2 : 1, done = function () { if (--left === 0) { S.stale = false; render(); } };
  if (hub === 'JNPT') { left = 2; api('rhApiJnpt', [], function (d) { if (hub !== S.hub) return; d.vehicles = []; d.stock = []; d.halts = []; S.data = d; LS.set('rh_d_' + hub, JSON.stringify(d)); done(); });
    api('rhApiJnptPlan', [], function (d) { if (hub !== S.hub) return; S.plan = d; LS.set('rh_p', JSON.stringify(d)); done(); });
    api('rhApiJnptMails', [], function (d) { if (hub !== S.hub) return; S.mails = d; if (S.view === 'jnpt' && JP.tab === 'mails') render(); });
    api('rhApiJnptNorth', [], function (d) { if (hub !== S.hub) return; S.nreq = d; if (S.view === 'jnpt' && JP.tab === 'north') render(); }); return; }
  api('rhApiData', [hub], function (d) { if (hub !== S.hub) return; S.data = d; LS.set('rh_d_' + hub, JSON.stringify(d)); S.pick = {}; S.close = {}; prefill(); done(); });
  if (S.hub === 'REWARI') api('rhApiNorth', [], function (n) { S.north = n; LS.set('rh_n', JSON.stringify(n)); done(); });
  if (S.hub === 'REWARI') api('rhApiOwnPods', [], function (p) { S.pods = p; if (S.view === 'pod' || S.data) render(); });   // r24: own-truck PODs from P2P
}
function prefill() {   // the usual pattern is pre-selected; the desk confirms or changes it
  (S.data.vehicles || []).forEach(function (v) {
    v.lrs.forEach(function (l) {
      var a = l.saved ? actOf(l.saved) : l.pre;
      if (a) S.pick[v.trip + '|' + l.lr] = { action: a, pkgs: l.pkgs, short: false, reason: l.reason || '', until: l.until || '', preset: !l.saved };
    });
    if (v.closing) S.close[v.trip] = { status: v.closing, reason: v.holdReason, until: v.holdUntil };
  });
}
function actOf(s) { s = String(s); return /^offloaded/i.test(s) ? 'Offloaded here' : /^partly/i.test(s) ? 'Partly offloaded' : /^continues/i.test(s) ? 'Continues on vehicle' : /^hold/i.test(s) ? 'Hold' : /^loaded/i.test(s) ? 'Loaded here' : ''; }

/* ---------- render */
function render() {
  var d = S.data; if (!d) return;
  var rew = S.hub === 'REWARI', N = S.north;
  if (S.hub === 'JNPT') { if (!d.rows) return; S.view = 'jnpt'; $('kick').textContent = 'JNPT / Dronagiri · ' + d.at; $('title').textContent = 'JNPT Hub Desk';
    var P = S.plan || { lots: [], runs: [], fleet: [] }, openRuns = P.runs.filter(function (r) { return !/^closed/i.test(r.status); }), godown = P.lots.filter(function (l) { return !/^(carted|closed)/i.test(l.status); });
    $('nav').innerHTML = [['trucks', 'Trucks (' + jnGroups().at.length + ')'], ['godown', 'Godown (' + godown.length + ')'], ['plan', 'Plan (' + godown.filter(function (l) { return l.status === 'Intimated'; }).length + ')'], ['runs', 'Runs (' + openRuns.length + ')'], ['fleet', 'Fleet'], ['mails', 'Mails' + (S.mails && S.mails.mails ? ' (' + S.mails.mails.filter(function (m) { return m.status === 'Pending'; }).length + ')' : '')], ['north', 'To North' + (S.nreq && S.nreq.rows ? ' (' + S.nreq.rows.filter(function (r) { return /^(Open|Rate given|Allotted)$/.test(r.st); }).length + ')' : '')]]
      .map(function (x) { return '<button class="' + (JP.tab === x[0] ? 'on' : '') + '" onclick="JP.tab=\'' + x[0] + '\';JP.sel={};render();window.scrollTo(0,0)">' + x[1] + '</button>'; }).join('');
    $('main').innerHTML = (S.stale ? '<div class="stale">Showing last saved · refreshing…</div>' : '') + (JP.tab === 'trucks' ? jnHtml() : jpHtml()) + (BOOT.pin ? '<div class="out">' + esc(BOOT.email) + ' · <a href="#" onclick="logout();return false">Log out</a> · <a href="#" onclick="load();return false">Refresh</a></div>' : ''); return; }
  $('kick').textContent = (rew ? 'Rewari (Sangwari)' : S.hub.charAt(0) + S.hub.slice(1).toLowerCase()) + ' · ' + d.at;
  $('title').textContent = rew ? 'Rewari Hub Desk' : S.hub + ' checkpoint';
  if (!rew && S.view !== 'veh') S.view = 'veh';
  var nav = '';
  if (rew) nav = [['del', 'Delivery (' + (N ? nOpen().length : '…') + ')'], ['veh', 'Hub (' + d.vehicles.length + ')'], ['stock', 'Stock (' + d.stock.length + ')'], ['halt', 'Halts (' + d.halts.filter(function (h) { return h.card === 'OPEN'; }).length + ')'], ['pod', 'POD own (' + (S.pods && S.pods.rows ? S.pods.rows.filter(function (r) { return r.status === 'POD LATE'; }).length + '/' + S.pods.rows.length : '…') + ')']]
    .map(function (x) { return '<button class="' + (S.view === x[0] ? 'on' : '') + '" onclick="go(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('');
  $('nav').innerHTML = nav;
  var h = S.stale ? '<div class="stale">Showing last saved · refreshing…</div>' : '';
  h += S.view === 'del' ? delHtml() : S.view === 'stock' ? stockHtml() : S.view === 'halt' ? haltHtml() : S.view === 'pod' ? podHtml() : vehHtml();
  if (BOOT.pin) h += '<div class="out">' + esc(BOOT.email) + ' · <a href="#" onclick="logout();return false">Log out</a>' + (GAS ? '' : ' · <a href="#" onclick="load();return false">Refresh</a>') + '</div>';
  $('main').innerHTML = h;
  if (S.hi) { var el = $('k_' + S.hi); if (el) { el.classList.add('hi'); el.scrollIntoView({ block: 'center' }); } S.hi = ''; }
}
function go(v) { S.view = v; LS.set('rh_view', v); S.open = {}; S.bulkN = false; render(); window.scrollTo(0, 0); }

/* ======================================================================== DELIVERY BOARD */
var OPEN_RX = /^(at party|unloading|not unloading|left party|breakdown)/i;
function nOpen() { return (S.north && S.north.rows || []).filter(function (r) { return OPEN_RX.test(r.status); }); }
function delHtml() {
  var N = S.north; if (!N) return '<div class="empty">Loading the delivery board…</div>';
  var rows = N.rows, at = nOpen(), way = rows.filter(function (r) { return /^on the way/i.test(r.status); }), done = rows.filter(function (r) { return r.unloadedToday; });
  var list = S.dfilter === 'way' ? way : S.dfilter === 'done' ? done : S.dfilter === 'all' ? rows : at;
  var h = '<div class="filters">' + [['at', 'At party · ' + at.length], ['way', 'On the way · ' + way.length], ['done', 'Unloaded today · ' + done.length], ['all', 'All · ' + rows.length]]
    .map(function (x) { return '<button class="' + (S.dfilter === x[0] ? 'on' : '') + '" onclick="S.dfilter=\'' + x[0] + '\';S.bulkN=false;render()">' + x[1] + '</button>'; }).join('') + '</div>';
  if (S.bulkN) return h + bulkNHtml(at);
  if (at.length > 1 && S.dfilter === 'at') h += '<button class="btn ghost small" style="margin:0 0 12px" onclick="S.bulkN=true;S.sel={};render()">Mark many unloaded · खाली (evening list)</button>';
  if (!list.length) return h + '<div class="empty">' + (S.dfilter === 'at' ? 'No vehicle waiting at a party. 👍' : 'Nothing here.') + '</div>';
  var g = {}, order = [];
  list.forEach(function (r) { if (!g[r.veh]) { g[r.veh] = []; order.push(r.veh); } g[r.veh].push(r); });
  order.sort(function (a, b) { return maxDays(g[b]) - maxDays(g[a]); });
  return h + order.map(function (v) { return vehCardN(v, g[v]); }).join('');
}
function maxDays(rs) { return Math.max.apply(null, rs.map(function (r) { return Number(r.days) || 0; })); }
function vehCardN(veh, rs) {
  var r0 = rs[0], d = maxDays(rs), atp = rs.some(function (r) { return OPEN_RX.test(r.status); });
  var chip = atp ? '<span class="chip ' + (d >= 2 ? 'red' : 'amber') + '">' + (d ? d + ' d at party' : 'At party') + '</span>' : /^unloaded/i.test(r0.status) ? '<span class="chip green">Unloaded</span>' : '<span class="chip">' + (r0.km !== '' ? r0.km + ' km to go' : 'On the way') + '</span>';
  var h = '<div class="card' + (atp ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh">' + esc(veh) + '</div>' + chip + '</div>';
  if (r0.place) h += '<div class="meta">GPS: ' + esc(r0.place) + ' · ' + esc(r0.gpsAt) + (r0.km !== '' ? ' · ' + r0.km + ' km from ' + esc(r0.dest) : '') + '</div>';
  return h + rs.map(drowHtml).join('') + '</div>';
}
function drowHtml(r) {
  var k = r.key, o = S.open[k] || '', f = S.f[k] || {}, st = r.status, done = /^unloaded/i.test(st);
  var h = '<div class="drow" id="k_' + esc(k.replace(/[^\w]/g, '_')) + '"><b>' + esc(r.consignee) + '</b> → <b>' + esc(r.dest) + '</b>';
  h += '<div class="meta">' + esc(r.party) + ' · CN ' + esc(r.cns) + ' · ' + (r.pkgs || '—') + ' pkgs · ' + (r.kg ? Number(r.kg).toLocaleString('en-IN') + ' kg' : '—') + '</div>';
  h += '<div class="meta">Booked ' + esc(r.date) + ' by <b>' + esc(r.office) + '</b>' + (r.contact ? ' (' + esc(r.contact) + ')' : '') + '</div>';
  h += '<div style="margin-top:6px"><span class="chip ' + (done ? 'green' : /^not|^left|^break/i.test(st) ? 'red' : OPEN_RX.test(st) ? 'amber' : '') + '">' + esc(st) + '</span>' +
    (r.reachedAt ? ' <span class="meta">reached ' + esc(r.reachedAt) + (r.reachedBy && !/^desk/i.test(r.reachedBy) ? ' (' + esc(r.reachedBy) + ')' : '') + '</span>' : '') +
    (done ? ' <span class="meta">' + esc(r.unloadedAt) + ' · ' + esc(r.unloadedBy) + '</span>' : '') + '</div>';
  if (r.reason) h += '<div class="flag">' + esc(r.reason) + '</div>';
  if (r.instr) h += '<div class="ban ' + (r.lock ? 'red' : 'amber') + '">' + (r.lock === 'PAY' ? '🔒 Collect payment first — ' : r.lock === 'HOLD' ? '🔒 HOLD — do not deliver — ' : '') + esc(r.instr) + '</div>';
  if (r.rule) h += '<div class="ban amber">★ ' + esc(r.rule) + '</div>';
  if (r.paid) h += '<div class="ban green">Payment: ' + esc(r.paid) + '</div>';
  if (r.det) h += '<div class="meta">Detention ₹' + esc(r.det) + '/day · ' + esc(r.detBy) + '</div>';
  if (r.lastEsc) h += '<div class="meta">Booking office told ' + esc(r.lastEsc) + (r.esc > 1 ? ' (' + r.esc + ' times)' : '') + '</div>';
  if (r.note) h += '<div class="meta">Note: ' + esc(r.note) + '</div>';
  if (!done) {
    var reached = !!r.reachedAt;
    h += '<div class="seg c3">' +
      '<button class="' + (reached ? 'done' : '') + '" onclick="nact(\'' + jq(k) + '\',\'reached\')">Reached<small>पहुँची</small></button>' +
      '<button class="' + (/^unloading/i.test(st) ? 'on' : '') + '" onclick="nact(\'' + jq(k) + '\',\'unloading\')">Unloading<small>खाली हो रही</small></button>' +
      '<button onclick="nact(\'' + jq(k) + '\',\'unloaded\')">Unloaded<small>खाली ✓</small></button></div>';
    h += '<div class="seg c4"><button class="' + (o === 'not' ? 'on' : '') + '" onclick="tog(\'' + jq(k) + '\',\'not\')">Not unloading<small>खाली नहीं हो रही</small></button>' +
      '<button class="' + (o === 'more' ? 'on' : '') + '" onclick="tog(\'' + jq(k) + '\',\'more\')">More<small>detention · payment · note</small></button></div>';
    if (o === 'not') h += '<div class="more"><div><div class="lbl">Why not unloading</div><select onchange="fset(\'' + jq(k) + '\',\'reason\',this.value)"><option value="">Choose…</option>' +
      S.north.reasons.map(function (x) { return '<option' + (f.reason === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div>' +
      '<div><div class="lbl">Note (optional)</div><input type="text" value="' + esc(f.note || '') + '" oninput="fset(\'' + jq(k) + '\',\'note\',this.value)" placeholder="e.g. party says tomorrow 10 am"></div>' +
      '<button class="btn small" onclick="nact(\'' + jq(k) + '\',\'not\')">Save · tell ' + esc(r.contact || r.office || 'booking office') + '</button></div>';
    if (o === 'more') h += moreHtml(r, f);
  } else {
    h += '<div class="links"><a href="#" onclick="nact(\'' + jq(k) + '\',\'reopen\');return false">Not unloaded — reopen</a><a href="#" onclick="report(\'dmg\',\'' + jq(k) + '\');return false">Damage / shortage</a></div>';
  }
  return h + '</div>';
}
function moreHtml(r, f) {
  var k = r.key;
  return '<div class="more">' +
    '<div class="lbl">Detention confirmed</div><div class="grid2"><input type="number" inputmode="numeric" placeholder="₹ per day" value="' + esc(f.det || r.det || '') + '" oninput="fset(\'' + jq(k) + '\',\'det\',this.value)">' +
    '<input type="text" placeholder="confirmed by (name)" value="' + esc(f.detBy || '') + '" oninput="fset(\'' + jq(k) + '\',\'detBy\',this.value)"></div>' +
    '<button class="btn ghost small" onclick="nact(\'' + jq(k) + '\',\'detention\')">Save detention</button>' +
    (r.lock === 'PAY' || r.toPay || /payment/i.test(r.instr) ? '<div class="lbl" style="margin-top:6px">Payment collected</div><div class="grid2"><input type="number" inputmode="numeric" placeholder="₹ amount" value="' + esc(f.amt || r.toPay || '') + '" oninput="fset(\'' + jq(k) + '\',\'amt\',this.value)">' +
      '<select onchange="fset(\'' + jq(k) + '\',\'mode\',this.value)"><option value="">Mode…</option>' + S.north.payModes.map(function (x) { return '<option' + (f.mode === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div>' +
      '<button class="btn ghost small" onclick="nact(\'' + jq(k) + '\',\'paid\')">Save payment</button>' : '') +
    '<div class="lbl" style="margin-top:6px">Desk note</div><input type="text" value="' + esc(f.dnote != null ? f.dnote : r.note || '') + '" oninput="fset(\'' + jq(k) + '\',\'dnote\',this.value)">' +
    '<button class="btn ghost small" onclick="nact(\'' + jq(k) + '\',\'note\')">Save note</button>' +
    '<div class="links"><a href="#" onclick="report(\'dmg\',\'' + jq(k) + '\');return false">Damage / shortage report</a><a href="#" onclick="report(\'inc\',\'' + jq(k) + '\');return false">Breakdown / accident</a><a href="#" onclick="report(\'ins\',\'' + jq(k) + '\');return false">Instruction received</a></div></div>';
}
function bulkNHtml(at) {
  var n = Object.keys(S.sel).filter(function (k) { return S.sel[k]; }).length;
  var h = '<div class="card in"><div class="lbl">Tick every vehicle that is unloaded (खाली)</div>';
  h += at.map(function (r) {
    return '<label class="check"><input type="checkbox" ' + (S.sel[r.key] ? 'checked' : '') + (r.lock ? ' disabled' : '') + ' onchange="S.sel[\'' + jq(r.key) + '\']=this.checked;render()"><div><b>' + esc(r.veh) + '</b> · ' + esc(r.consignee) + ' → ' + esc(r.dest) +
      (r.lock ? '<div class="flag">🔒 ' + (r.lock === 'PAY' ? 'collect payment first' : 'hold') + '</div>' : '') + '</div></label>';
  }).join('');
  h += '<div class="more"><div class="lbl">Unloaded at (blank = now)</div><input type="datetime-local" value="' + esc(S.bulkAt || '') + '" onchange="S.bulkAt=this.value"></div>';
  h += '<button class="btn" ' + (n ? '' : 'disabled') + ' onclick="bulkSave()">Save — ' + n + ' unloaded</button><button class="btn ghost small" onclick="S.bulkN=false;render()">Cancel</button></div>';
  return h;
}
function bulkSave() {
  if (needWho()) return;
  var keys = Object.keys(S.sel).filter(function (k) { return S.sel[k]; }); if (!keys.length) return;
  busy(true); toast('Saving…');
  api('rhApiNorthAct', [{ keys: keys, who: S.who, act: 'unloaded', at: S.bulkAt || '' }], function (m) { toast(m); S.bulkN = false; S.sel = {}; S.bulkAt = ''; busy(false); load(true); });
}
function tog(k, w) { S.open[k] = S.open[k] === w ? '' : w; if (!S.open[k]) delete S.open[k]; render(); }
function fset(k, f, v) { (S.f[k] = S.f[k] || {})[f] = v; }
function nact(k, act) {
  if (needWho()) return;
  var f = S.f[k] || {}, p = { key: k, who: S.who, act: act };
  var r = (S.north.rows || []).filter(function (x) { return x.key === k; })[0] || {};
  if (act === 'unloaded' || act === 'unloading') { if (r.lock) { toast(r.lock === 'PAY' ? 'Collect the payment first — More → Payment collected' : 'Booking said HOLD — do not deliver', true); return; } }
  if (act === 'unloaded' && !confirm(r.veh + ' unloaded at ' + r.consignee + '?' + (r.rule ? '\n\n★ ' + r.rule : ''))) return;
  if (act === 'not') { if (!f.reason) { toast('Choose why it is not unloading', true); return; } p.reason = f.reason; p.note = f.note || ''; }
  if (act === 'detention') { p.amount = f.det || r.det; p.by = f.detBy || ''; }
  if (act === 'paid') { p.amount = f.amt || r.toPay; p.mode = f.mode || ''; }
  if (act === 'note') p.note = f.dnote != null ? f.dnote : r.note;
  busy(true); toast('Saving…');
  api('rhApiNorthAct', [p], function (m) { toast(m); delete S.open[k]; delete S.f[k]; busy(false); load(true); });
}

/* ---------- report sheets: damage · incident · instruction */
function sheet(title, html) { $('sheet').innerHTML = '<div class="box"><h3>' + esc(title) + '<a href="#" onclick="closeSheet();return false">✕</a></h3>' + html + '</div>'; $('sheet').style.display = 'flex'; }
function closeSheet() { $('sheet').style.display = 'none'; $('sheet').innerHTML = ''; }
function report(kind, key) {
  if (!kind) {
    sheet('Report', '<button class="btn" onclick="report(\'dmg\')">Damage / shortage / leakage</button><button class="btn" onclick="report(\'inc\')">Breakdown / accident</button>' +
      '<button class="btn ghost" onclick="report(\'ins\')">Instruction received (payment / hold / POD)</button>');
    return;
  }
  var r = key ? ((S.north && S.north.rows) || []).filter(function (x) { return x.key === key; })[0] || {} : {}, N = S.north || { dmgTypes: [], units: [], incTypes: [], insTypes: [] };
  S.rep = { kind: kind, key: key || '', veh: r.veh || '', lr: r.cns || '', photos: [] };
  var opt = function (list) { return '<option value="">Choose…</option>' + list.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join(''); };
  var vehBox = '<div><div class="lbl">Vehicle no.</div><input type="text" id="r_veh" value="' + esc(r.veh || '') + '" placeholder="RJ14GL1234" oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,\'\')"></div>';
  if (kind === 'dmg') sheet('Damage / shortage', '<div class="more">' + vehBox +
    '<div><div class="lbl">LR / CN</div><input type="text" id="r_lr" value="' + esc(r.cns || '') + '"></div>' +
    '<div class="grid2"><div><div class="lbl">What</div><select id="r_type">' + opt(N.dmgTypes) + '</select></div><div><div class="lbl">Seal OK?</div><select id="r_seal"><option value="">—</option><option value="Y">Yes</option><option value="N">No / broken</option></select></div></div>' +
    '<div class="grid2"><div><div class="lbl">Qty</div><input type="number" inputmode="numeric" id="r_qty"></div><div><div class="lbl">Unit</div><select id="r_unit">' + opt(N.units) + '</select></div></div>' +
    '<div><div class="lbl">Consignor (whose material)</div><input type="text" id="r_cnor" value="' + esc(r.party || '') + '"></div>' +
    '<div><div class="lbl">What happened</div><input type="text" id="r_note" placeholder="e.g. 2 pallets crushed, 30 boxes damaged"></div>' +
    '<div><div class="lbl">Photos (up to 4)</div><input type="file" accept="image/*" capture="environment" multiple onchange="repPhotos(this)"><div class="thumbs" id="r_th"></div></div></div>' +
    '<button class="btn" onclick="repSave()">Save &amp; mail booking office</button>');
  if (kind === 'inc') sheet('Breakdown / accident', '<div class="more">' + vehBox +
    '<div><div class="lbl">What happened</div><select id="r_type">' + opt(N.incTypes) + '</select></div>' +
    '<div><div class="lbl">Where (place / highway / km stone)</div><input type="text" id="r_place" placeholder="e.g. Chhikli, Gujarat"></div>' +
    '<div><div class="lbl">Driver mobile</div><input type="tel" inputmode="numeric" id="r_drv"></div>' +
    '<div><div class="lbl">Note</div><input type="text" id="r_note" placeholder="e.g. shaft broken, load Mumbai → Delhi"></div>' +
    '<div><div class="lbl">Photo</div><input type="file" accept="image/*" capture="environment" onchange="repPhotos(this)"><div class="thumbs" id="r_th"></div></div></div>' +
    '<button class="btn" onclick="repSave()">Report now</button>');
  if (kind === 'ins') sheet('Instruction received', '<div class="more">' +
    '<div><div class="lbl">Vehicle no. or LR</div><input type="text" id="r_ref" value="' + esc(r.veh || '') + '"></div>' +
    '<div><div class="lbl">Instruction</div><select id="r_type">' + opt(N.insTypes) + '</select></div>' +
    '<div class="grid2"><div><div class="lbl">Amount ₹ (if payment)</div><input type="number" inputmode="numeric" id="r_amt"></div><div><div class="lbl">Who told you</div><input type="text" id="r_by" placeholder="e.g. Vinod ji"></div></div>' +
    '<div><div class="lbl">Details</div><input type="text" id="r_note" placeholder="e.g. 46 bundles — hold at Sangwari"></div></div>' +
    '<button class="btn" onclick="repSave()">Save instruction</button>');
}
function repPhotos(input) {
  var files = Array.prototype.slice.call(input.files || [], 0, 4 - S.rep.photos.length);
  files.forEach(function (f) {
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var m = 1280, r = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      S.rep.photos.push(c.toDataURL('image/jpeg', 0.7)); URL.revokeObjectURL(url);
      $('r_th').innerHTML = S.rep.photos.map(function (p) { return '<img src="' + p + '">'; }).join('');
    };
    img.src = url;
  });
}
function v(id) { var e = $(id); return e ? e.value : ''; }
function repSave() {
  if (needWho()) return;
  var R = S.rep, done = function (m) { toast(m); closeSheet(); busy(false); load(true); };
  if (R.kind === 'dmg') { busy(true); toast('Saving and mailing…'); api('rhApiDamage', [{ who: S.who, key: R.key, veh: v('r_veh'), lr: v('r_lr'), type: v('r_type'), qty: v('r_qty'), unit: v('r_unit'), seal: v('r_seal'), consignor: v('r_cnor'), note: v('r_note'), photos: R.photos }], done); }
  if (R.kind === 'inc') { busy(true); toast('Reporting…'); api('rhApiIncident', [{ who: S.who, veh: v('r_veh'), type: v('r_type'), place: v('r_place'), driver: v('r_drv'), note: v('r_note'), photo: R.photos[0] || '' }], done); }
  if (R.kind === 'ins') { busy(true); toast('Saving…'); api('rhApiInstr', [{ who: S.who, ref: v('r_ref'), type: v('r_type'), amount: v('r_amt'), by: v('r_by'), details: v('r_note') }], done); }
}

/* ---------- Help Ticket (24 Nov 2026): two forms — need assistance · report an issue → mailed at once to the management */
var HT = { kind: '', urgent: false, photo: '', list: null };
function htIntro() {
  LS.set('rh_ht_intro', '1');
  sheet('New: Help Ticket', '<div class="ban green">Stuck, or something is wrong? Tap the black <b>🎫 Help Ticket</b> button at the bottom left.</div>' +
    '<p>🙋 <b>Need assistance</b> — how to use the desk, which button to tap, PIN, a truck / LR not showing.<br>⚠️ <b>Report an issue</b> — app slow or error, wrong data, mail / WhatsApp not going, truck or cargo problem.</p>' +
    '<p>Write one line and send. You get a ticket number at once and the management gets it by mail immediately.</p>' +
    '<p class="meta">मदद चाहिए या कोई गड़बड़ी है? नीचे बाईं तरफ़ <b>🎫 Help Ticket</b> दबाएँ, एक लाइन लिखें और भेजें।</p>' +
    '<button class="btn" onclick="closeSheet();ht()">Open Help Ticket</button><button class="btn ghost" onclick="closeSheet()">OK, got it</button>');
}
function ht() {
  HT.kind = ''; HT.urgent = false; HT.photo = '';
  sheet('Help Ticket · ' + (S.hub === 'JNPT' ? 'JNPT hub' : S.hub.charAt(0) + S.hub.slice(1).toLowerCase() + ' hub'),
    '<button class="htk" onclick="htForm(\'HELP\')"><b>🙋 Need assistance</b><span>मदद चाहिए · how to use the desk, which button, PIN, truck / LR not showing</span></button>' +
    '<button class="htk issue" onclick="htForm(\'ISSUE\')"><b>⚠️ Report an issue</b><span>समस्या बताएं · app error / slow, wrong data, mail not going, truck or cargo problem</span></button>' +
    '<div class="lbl" style="margin-top:16px">Recent tickets · this hub</div><div id="htl" class="meta">Loading…</div>');
  api('rhApiTickets', [S.hub], function (r) { HT.list = r; htList(); });
}
function htList() {
  var r = HT.list, el = $('htl'); if (!el || !r) return;
  el.innerHTML = r.rows.length ? r.rows.map(function (t) {
    var mineT = t.key === S.who, st = t.status === 'Solved' ? '<b style="color:var(--green)">✓ Solved ' + esc(t.solved) + '</b>' : '<b style="color:var(--red)">Open</b>';
    return '<div class="htr"><b>' + esc(t.no) + '</b> · ' + (t.kind === 'HELP' ? '🙋 ' : '⚠️ ') + esc(t.cat) + (t.urgent ? ' · <b style="color:var(--red)">URGENT</b>' : '') + ' · ' + st +
      '<div class="meta">' + esc(t.details) + (t.ref ? ' · ' + esc(t.ref) : '') + '</div><div class="meta">' + esc(t.by) + ' · ' + esc(t.at) + (t.mailed && t.mailed !== 'SENT' ? ' · mail ' + esc(t.mailed) : '') + '</div>' +
      (t.status !== 'Solved' && mineT ? '<button class="btn small ghost" onclick="htSolve(\'' + jq(t.no) + '\')">Solved ✓</button>' : '') + '</div>';
  }).join('') : 'No tickets yet.';
}
function htForm(kind) {
  if (needWho()) return;
  HT.kind = kind; HT.urgent = false; HT.photo = '';
  var cats = (HT.list && HT.list.kinds && HT.list.kinds[kind] ? HT.list.kinds[kind].cats : []);
  var isIssue = kind === 'ISSUE';
  sheet(isIssue ? '⚠️ Report an issue' : '🙋 Need assistance', '<div class="more">' +
    '<div><div class="lbl">' + (isIssue ? 'What is wrong?' : 'What do you need help with?') + '</div><select id="h_cat"><option value="">Choose…</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
    '<div><div class="lbl">' + (isIssue ? 'Tell us in a line · क्या गड़बड़ है' : 'Tell us in a line · क्या मदद चाहिए') + '</div><textarea id="h_det" rows="4" placeholder="' + (isIssue ? 'e.g. Unloaded here gives an error for RJ14GK5177' : 'e.g. How do I mark part unloaded for 2 LRs?') + '"></textarea></div>' +
    '<div><div class="lbl">Vehicle no. / LR (if any)</div><input type="text" id="h_ref" placeholder="RJ14GL1234 or OKHLA-E05624"></div>' +
    (isIssue ? '<div><div class="lbl">Is work stopped?</div><div class="yn"><button id="h_n" class="on" onclick="htUrg(false)">No · normal</button><button id="h_u" onclick="htUrg(true)">Yes · urgent</button></div></div>' : '') +
    '<div><div class="lbl">Call me back on (mobile)</div><input type="tel" inputmode="numeric" id="h_cb" placeholder="blank = mobile on file" maxlength="10"></div>' +
    '<div><div class="lbl">Screenshot / photo (optional)</div><input type="file" accept="image/*" onchange="htPhoto(this)"><div class="thumbs" id="h_th"></div></div></div>' +
    '<button class="btn" id="h_go" onclick="htSend()">Send ticket</button><button class="btn ghost" onclick="ht()">Back</button>');
  if (!cats.length) api('rhApiTickets', [S.hub], function (r) { HT.list = r; if (HT.kind === kind && $('h_cat')) $('h_cat').innerHTML = '<option value="">Choose…</option>' + r.kinds[kind].cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join(''); });
}
function htUrg(on) { HT.urgent = on; $('h_u').className = on ? 'on' : ''; $('h_n').className = on ? '' : 'on'; }
function htPhoto(input) {
  var f = input.files && input.files[0]; if (!f) return;
  var img = new Image(), url = URL.createObjectURL(f);
  img.onload = function () {
    var m = 1400, r = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    HT.photo = c.toDataURL('image/jpeg', 0.75); URL.revokeObjectURL(url); $('h_th').innerHTML = '<img src="' + HT.photo + '">';
  };
  img.src = url;
}
function htSend() {
  if (needWho()) return;
  if (!v('h_cat')) { toast('Choose what it is about', true); return; }
  if (v('h_det').trim().length < 5) { toast('Write in a line what you need / what is wrong', true); return; }
  var b = $('h_go'); b.disabled = true; b.textContent = 'Sending…';
  call('rhApiTicket', [{ hub: S.hub, who: S.who, kind: HT.kind, category: v('h_cat'), details: v('h_det'), ref: v('h_ref'), urgent: HT.urgent, callback: v('h_cb'), photo: HT.photo }],
    function (m) { toast(m); HT.list = null; ht(); },
    function (e) { var m = String(e && e.message || e); if (/^LOGIN:/.test(m)) { logout(); return; } toast(m, true); if ($('h_go')) { $('h_go').disabled = false; $('h_go').textContent = 'Send ticket'; } });
}
function htSolve(no) {
  if (needWho() || !confirm(no + ' — is it sorted?')) return;
  api('rhApiTicketSolve', [{ no: no, who: S.who }], function (m) { toast(m); ht(); });
}

/* ---------- search: vehicle / LR */
function search() {
  var q = $('q').value.trim(); if (q.replace(/[^A-Za-z0-9]/g, '').length < 4) { toast('Type 4+ letters / digits of the vehicle or LR', true); return; }
  if (S.hub === 'JNPT') return jnSearch(q);
  sheet('Search · ' + q, '<div class="empty">Searching…</div>');
  api('rhApiSearch', [q], function (res) {
    if (!res.length) { sheet('Search · ' + q, '<div class="empty">Not found on the board, hub trips or GPS.</div>'); return; }
    sheet('Search · ' + q, res.map(function (x) {
      return '<div class="res"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(x.veh || '') + '</b><span class="chip">' + esc(x.src) + '</span></div>' +
        '<div><b>' + esc(x.line) + '</b></div><div class="meta">' + esc(x.sub) + '</div>' + (x.where ? '<div class="meta">📍 ' + esc(x.where) + '</div>' : '') +
        (x.key ? '<a href="#" onclick="showKey(\'' + jq(x.key) + '\');return false">Open on the board →</a>' : '') + '</div>';
    }).join(''));
  });
}
function showKey(k) { closeSheet(); S.view = 'del'; S.dfilter = 'all'; S.hi = k.replace(/[^\w]/g, '_'); render(); }

/* ======================================================================== HUB VEHICLES (check-in, LR decisions) */
function vehHtml() {
  var vs = S.data.vehicles, inside = vs.filter(function (v) { return v.inside; }), out = vs.filter(function (v) { return !v.inside; });
  if (!vs.length) return '<div class="empty">No vehicle is due at this hub right now.</div>';
  var h = inside.map(cardHtml).join('');
  if (!inside.length) h += '<div class="empty" style="padding:16px">No vehicle inside the hub yet. Vehicles on the way are below — if one is standing at the gate and GPS has not caught it, open it and press <b>Vehicle is here</b>.</div>';
  if (out.length) h += '<details class="approach"' + (inside.length ? '' : ' open') + '><summary>On the way (' + out.length + ')</summary>' + out.map(cardHtml).join('') + '</details>';
  return h;
}
function cardHtml(v) {
  var fill = v.fill !== '' ? Math.round(Number(v.fill) * 100) : null, rew = S.hub === 'REWARI';
  var chip = v.inside ? '<span class="chip red">Inside · since ' + esc(v.inAt) + (v.hoursIn !== '' ? ' (' + v.hoursIn + ' h)' : '') + '</span>'
    : v.km !== '' ? '<span class="chip">' + v.km + ' km away</span>' : '<span class="chip">Not here yet</span>';
  var h = '<div class="card' + (v.inside ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh">' + esc(v.veh) + '</div>' + chip + '</div>';
  h += '<div class="meta">' + esc(v.type || 'Type not in master') + (v.cap ? ' · ' + Number(v.cap).toLocaleString('en-IN') + ' kg' : '') + (v.kg ? ' · loaded ' + Number(v.kg).toLocaleString('en-IN') + ' kg' : '') + (fill !== null ? ' · <b>' + fill + '% full</b>' : '') + '</div>';
  if (fill !== null) h += '<div class="bar"><i style="width:' + Math.min(100, fill) + '%"></i></div>';
  h += '<div class="meta">' + esc(v.stops) + '</div>';
  if (v.place) h += '<div class="meta">GPS: ' + esc(v.place) + ' · ' + esc(v.gpsAt) + '</div>';
  if (v.inBy && /desk/i.test(v.inBy)) h += '<div class="meta">Checked in by ' + esc(v.inBy.replace(/^Desk · /, '')) + '</div>';
  if (v.flag) h += '<div class="flag">⚠ ' + esc(v.flag) + '</div>';
  if (/held/i.test(v.closing)) h += '<div class="flag">Vehicle held · ' + esc(v.holdReason) + '</div>';
  if (!v.inside) h += '<button class="btn ghost small" onclick="checkin(\'' + v.trip + '\')">Vehicle is here — check in</button>';
  var opts = rew ? ['Offloaded here', 'Partly offloaded', 'Continues on vehicle', 'Hold'] : ['Offloaded here', 'Loaded here', 'Continues on vehicle', 'Hold'];
  h += bulkHtml(v, opts);
  v.lrs.forEach(function (l) {
    var k = v.trip + '|' + l.lr, p = S.pick[k] || {};
    h += '<div class="lr"><b>' + esc(l.lr) + '</b> · ' + esc(l.party) + '<div class="meta">' + esc(l.consignee) + ' → <b>' + esc(l.dest) + '</b> · ' + (l.pkgs || '—') + ' pkgs · ' + (l.kg || '—') + ' kg' + (l.ewb ? ' · EWB ' + esc(l.ewb) + (l.ewbTill !== '—' ? ' till ' + esc(l.ewbTill) : '') : '') + '</div>';
    h += '<div class="seg c4">' + opts.map(function (o) {
      return '<button class="' + (p.action === o ? 'on' + (p.preset ? ' pre' : '') : '') + '" onclick="pick(\'' + jq(k) + '\',\'' + o + '\')">' + label(o) + '</button>'; }).join('') + '</div>';
    if (p.preset && p.action) h += '<div class="meta">Usual pattern pre-selected — tap to confirm or change.</div>';
    if (p.action === 'Offloaded here' || p.action === 'Partly offloaded') {
      var part = p.action === 'Partly offloaded', rest = part && p.pkgs !== '' && l.pkgs ? Number(l.pkgs) - Number(p.pkgs) : null;
      h += '<div class="more"><div><div class="lbl">' + (part ? 'Packages left at Rewari (of ' + (l.pkgs || '?') + ') · रेवाड़ी में उतरे पैकेज' : 'Packages offloaded') + '</div><input type="number" inputmode="numeric" placeholder="' + (part ? 'less than ' + (l.pkgs || '') : '') + '" value="' + esc(part && p.preset ? '' : p.pkgs) + '" oninput="setp(\'' + jq(k) + '\',\'pkgs\',this.value)"' + (part ? ' onchange="setp(\'' + jq(k) + '\',\'pkgs\',this.value,1)"' : '') + '></div>' +
        (part ? '<div class="meta">' + (rest !== null && rest > 0 ? '<b>' + rest + ' pkgs continue</b> on this vehicle to ' + esc(l.dest) + ' · बाकी ' + rest + ' पैकेज इसी गाड़ी में आगे' : 'Type how many packages stay here; the rest go on in this vehicle.') + '</div>' : '') +
        '<div><div class="lbl">Shortage / damage?</div><div class="yn"><button class="' + (!p.short ? 'on' : '') + '" onclick="setp(\'' + jq(k) + '\',\'short\',false,1)">No</button><button class="' + (p.short ? 'on' : '') + '" onclick="setp(\'' + jq(k) + '\',\'short\',true,1)">Yes</button></div></div>' +
        '<div><div class="lbl">Photo' + (p.short ? ' (needed for shortage / damage)' : '') + '</div><input type="file" accept="image/*" capture="environment" onchange="photo(\'' + jq(k) + '\',this)">' + (p.photo ? '<div class="meta">✓ photo ready</div>' : '') + '</div></div>';
    }
    if (p.action === 'Hold') h += holdBox(k, p);
    h += '</div>';
  });
  if (rew) {
    var c = S.close[v.trip] || {};
    h += '<div class="close"><div class="lbl">Vehicle closing status</div><div class="seg c4">' + BOOT.close.map(function (o) {
      return '<button class="' + (c.status === o ? 'on' : '') + '" onclick="closeSet(\'' + v.trip + '\',\'status\',\'' + o + '\',1)">' + esc(o) + '</button>'; }).join('') + '</div>';
    if (/held/i.test(c.status)) h += holdBox('V|' + v.trip, c, true);
    if (/return/i.test(c.status)) h += '<div class="more"><div class="lbl">Return load — party / LR / destination</div><input type="text" value="' + esc(c.next || '') + '" oninput="closeSet(\'' + v.trip + '\',\'next\',this.value)"></div>';
    h += '<div class="more"><div class="lbl">Note (optional)</div><input type="text" value="' + esc(c.note || '') + '" oninput="closeSet(\'' + v.trip + '\',\'note\',this.value)"></div>';
    h += '<button class="btn ghost small" onclick="driverLink(\'' + v.trip + '\',\'' + esc(v.driver) + '\')">Send driver link on WhatsApp</button></div>';
  }
  var n = v.lrs.filter(function (l) { return (S.pick[v.trip + '|' + l.lr] || {}).action; }).length, ready = n === v.lrs.length && (!rew || (S.close[v.trip] || {}).status);
  h += '<button class="btn" ' + (ready ? '' : 'disabled') + ' onclick="submit(\'' + v.trip + '\')">' + (ready ? 'Save — ' + v.lrs.length + ' LR' + (v.lrs.length > 1 ? 's' : '') : n + ' of ' + v.lrs.length + ' LRs chosen' + (rew && !(S.close[v.trip] || {}).status ? ' · choose closing status' : '')) + '</button>';
  return h + '</div>';
}
/* one tap for many LRs (parcel trucks): all LRs, or only the LRs to one destination. Hold stays LR by LR (needs reason + time). */
function bulkHtml(v, opts) {
  if (v.lrs.length < 2) return '';
  var dests = {}; v.lrs.forEach(function (l) { dests[l.dest] = (dests[l.dest] || 0) + 1; });
  var keys = Object.keys(dests).sort(function (a, b) { return dests[b] - dests[a]; }), sel = S.bulk[v.trip] || '';
  return '<div class="bulk"><div class="lbl">Same for all LRs</div>' +
    (keys.length > 1 ? '<select onchange="S.bulk[\'' + v.trip + '\']=this.value"><option value="">All ' + v.lrs.length + ' LRs</option>' +
      keys.map(function (d) { return '<option value="' + esc(d) + '"' + (sel === d ? ' selected' : '') + '>Only to ' + esc(d) + ' (' + dests[d] + ')</option>'; }).join('') + '</select>' : '') +
    '<div class="seg ' + (opts.length > 3 ? 'c3' : 'c4') + '">' + opts.filter(function (o) { return o !== 'Hold' && o !== 'Partly offloaded'; }).map(function (o) {
      return '<button onclick="bulk(\'' + v.trip + '\',\'' + o + '\')">' + label(o) + '</button>'; }).join('') + '</div>' +
    '<div class="meta">Sets the chosen LRs in one tap. You can still change any single LR below.</div></div>';
}
function bulk(trip, a) {
  var v = S.data.vehicles.filter(function (x) { return x.trip === trip; })[0], d = S.bulk[trip] || '', n = 0;
  v.lrs.forEach(function (l) {
    if (d && l.dest !== d) return;
    var k = trip + '|' + l.lr, p = S.pick[k] = S.pick[k] || {};
    p.action = a; p.preset = false; if (p.pkgs === undefined || p.pkgs === '') p.pkgs = l.pkgs; n++;
  });
  render(); toast(n + ' LR' + (n > 1 ? 's' : '') + ' set to ' + label(a));
}
function label(o) { return { 'Offloaded here': 'Offloaded here', 'Partly offloaded': 'Partly · कुछ उतरा', 'Continues on vehicle': 'Continues', 'Hold': 'Hold', 'Loaded here': 'Loaded here' }[o]; }
function holdBox(k, p, veh) {
  var setter = veh ? 'closeSet(\'' + jq(k.slice(2)) + '\',' : 'setp(\'' + jq(k) + '\',';
  return '<div class="more"><div><div class="lbl">Hold reason</div><select onchange="' + setter + '\'reason\',this.value)"><option value="">Choose…</option>' +
    BOOT.holdReasons.map(function (r) { return '<option' + (p.reason === r ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div>' +
    '<div><div class="lbl">Expected release time</div><input type="datetime-local" value="' + esc(p.until || '') + '" onchange="' + setter + '\'until\',this.value)"></div></div>';
}
function pick(k, a) { var p = S.pick[k] = S.pick[k] || {}; p.action = a; p.preset = false; if (p.pkgs === undefined) p.pkgs = ''; render(); }
function setp(k, f, v, re) { var p = S.pick[k] = S.pick[k] || {}; p[f] = v; p.preset = false; if (re) render(); }
function closeSet(t, f, v, re) { var c = S.close[t] = S.close[t] || {}; c[f] = v; if (re) render(); }
function photo(k, input) {
  var f = input.files && input.files[0]; if (!f) return;
  var img = new Image(), url = URL.createObjectURL(f);
  img.onload = function () {
    var m = 1280, w = img.width, h = img.height, r = Math.min(1, m / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * r); c.height = Math.round(h * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    setp(k, 'photo', c.toDataURL('image/jpeg', 0.7), 1); URL.revokeObjectURL(url);
  };
  img.src = url;
}
function needWho() { if (!S.who) { toast('Choose your name at the top first', true); $('who').focus(); return true; } return false; }
function checkin(trip) {
  if (needWho() || !confirm('The vehicle is standing at the ' + S.hub + ' hub now?')) return;
  api('rhApiCheckin', [S.hub, trip, S.who], function (m) { toast(m); load(true); });
}
function submit(trip) {
  if (needWho()) return;
  var v = S.data.vehicles.filter(function (x) { return x.trip === trip; })[0], c = S.close[trip] || {};
  for (var i = 0; i < v.lrs.length; i++) { var p = S.pick[trip + '|' + v.lrs[i].lr] || {}; if ((p.action === 'Offloaded here' || p.action === 'Partly offloaded') && p.short && !p.photo) { toast('LR ' + v.lrs[i].lr + ': add a photo of the shortage / damage', true); return; }
    if (p.action === 'Partly offloaded' && !(Number(p.pkgs) > 0 && (!v.lrs[i].pkgs || Number(p.pkgs) < Number(v.lrs[i].pkgs)))) { toast('LR ' + v.lrs[i].lr + ': partly offloaded — type the packages left here (less than ' + v.lrs[i].pkgs + ')', true); return; } }
  var lrs = v.lrs.map(function (l) { var p = S.pick[trip + '|' + l.lr] || {}; return { lr: l.lr, action: p.action, pkgs: p.pkgs, short: !!p.short, photo: p.photo || '', reason: p.reason || '', until: p.until || '' }; });
  busy(true); toast('Saving…');
  api('rhApiSubmit', [{ hub: S.hub, trip: trip, who: S.who, lrs: lrs, closing: { status: c.status || '', reason: c.reason || '', until: c.until || '', note: c.note || '', next: c.next || '' } }],
    function (m) { toast(m); busy(false); load(true); });
}
function driverLink(trip, mob) {
  if (needWho()) return;
  var m = mob; if (!m || m.length !== 10) { m = prompt('Driver mobile (10 digits)', mob || ''); if (!m) return; }
  api('rhApiDriverLink', [trip, S.who, m], function (r) { if (r.sent) toast('Link sent to the driver'); else window.open(r.wa, '_blank'); });
}

/* ======================================================================== STOCK */
function stockHtml() {
  var st = S.data.stock;
  if (!st.length) return '<div class="empty">Nothing in Rewari stock.</div>';
  return st.map(function (s) {
    var k = 'S|' + s.lr, f = S.pick[k] || {};
    var h = '<div class="card' + (s.flag ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;gap:8px"><div class="veh" style="font-size:17px">' + esc(s.lr) + '</div><span class="chip ' + (s.age >= 24 ? 'red' : 'amber') + '">' + Math.floor(s.age) + ' h in stock</span></div>';
    h += '<div class="meta">' + esc(s.party) + '<br>' + esc(s.consignee) + ' → <b>' + esc(s.dest) + '</b> · ' + (s.pkgs || '—') + ' pkgs · ' + (s.kg || '—') + ' kg</div>';
    h += '<div class="meta">Came on ' + esc(s.veh) + ' · offloaded ' + esc(s.since) + (s.ewb ? ' · EWB ' + esc(s.ewb) + ' till ' + esc(s.ewbTill) : '') + '</div>';
    if (s.flag) h += '<div class="flag">⚠ ' + esc(s.flag) + '</div>';
    if (s.held) {
      h += '<div class="flag">On hold · ' + esc(s.reason) + '</div><button class="btn small" onclick="release(\'' + jq(s.lr) + '\')">Release hold — ready to load</button>';
    } else if (!s.onward) {
      h += '<div class="more"><div><div class="lbl">Delivery vehicle no.</div><input type="text" placeholder="HR55AB1234" value="' + esc(f.veh || '') + '" oninput="setp(\'' + jq(k) + '\',\'veh\',this.value.toUpperCase().replace(/[^A-Z0-9]/g,\'\'))"></div>' +
        '<div><div class="lbl">Own / market</div><div class="yn"><button class="' + (f.kind !== 'Market' ? 'on' : '') + '" onclick="setp(\'' + jq(k) + '\',\'kind\',\'Own\',1)">Own</button><button class="' + (f.kind === 'Market' ? 'on' : '') + '" onclick="setp(\'' + jq(k) + '\',\'kind\',\'Market\',1)">Market</button></div></div>' +
        '<div><div class="lbl">Driver mobile</div><input type="tel" inputmode="numeric" value="' + esc(f.mob || '') + '" oninput="setp(\'' + jq(k) + '\',\'mob\',this.value)"></div>' +
        '<label style="display:flex;gap:10px;align-items:center;font-weight:bold"><input type="checkbox" style="width:22px;height:22px" ' + (f.partB ? 'checked' : '') + ' onchange="setp(\'' + jq(k) + '\',\'partB\',this.checked)"> E-way bill Part B updated to this vehicle</label></div>' +
        '<button class="btn small" onclick="onward(\'' + jq(s.lr) + '\')">Loaded on delivery vehicle</button>';
    } else {
      h += '<div class="meta"><span class="chip green">Loaded on ' + esc(s.onward) + ' · ' + esc(s.loadedAt) + '</span> ' + esc(s.partB) + '</div>' +
        '<div class="more"><div class="lbl">Delivered at (blank = now)</div><input type="datetime-local" onchange="setp(\'' + jq(k) + '\',\'at\',this.value)"></div>' +
        '<button class="btn small" onclick="delivered(\'' + jq(s.lr) + '\')">Delivered</button>';
    }
    return h + '</div>';
  }).join('');
}
function release(lr) { if (needWho()) return; busy(true); api('rhApiReleaseHold', [lr, S.who], function (m) { toast(m); busy(false); load(true); }); }
function onward(lr) {
  if (needWho()) return; var f = S.pick['S|' + lr] || {};
  busy(true); api('rhApiOnward', [{ lr: lr, who: S.who, vehicle: f.veh || '', kind: f.kind || 'Own', driver: f.mob || '', partB: !!f.partB }], function (m) { toast(m); busy(false); load(true); });
}
function delivered(lr) {
  if (needWho() || !confirm('LR ' + lr + ' delivered to the consignee?')) return; var f = S.pick['S|' + lr] || {};
  busy(true); api('rhApiDelivered', [lr, S.who, f.at || ''], function (m) { toast(m); busy(false); load(true); });
}

/* ======================================================================== HALT CARDS */
function haltHtml() {
  var hs = S.data.halts;
  if (!hs.length) return '<div class="empty">No vehicle standing 12 h+ after Rewari.</div>';
  return hs.map(function (c) {
    var k = 'H|' + c.id, f = S.pick[k] || { status: c.card === 'ANSWERED' ? c.status : '' };
    var h = '<div class="card' + (c.card === 'OPEN' ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;gap:8px"><div class="veh">' + esc(c.veh) + '</div><span class="chip ' + (c.card === 'OPEN' ? 'red' : 'green') + '">' + (c.card === 'OPEN' ? 'Open' : 'Answered') + '</span></div>';
    h += '<div class="meta">' + esc(c.place) + '<br>Standing since ' + esc(c.since) + ' · <b>' + (c.hours || 0) + ' h</b>' + (c.km !== '' ? ' · ' + c.km + ' km from consignee' : '') + '</div>';
    if (c.card === 'ANSWERED') h += '<div class="meta">Now: <b>' + esc(c.status) + '</b> · check again ' + esc(c.again) + '</div>';
    if (c.driverSaid) h += '<div class="more"><div class="lbl">Driver said · ' + esc(c.driverAt) + '</div><div><b>' + esc(c.driverSaid) + '</b>' + (c.driverReason ? ' · ' + esc(c.driverReason) : '') + '</div>' +
      (c.voice ? '<a href="' + esc(c.voice) + '" target="_blank">▶ Voice note</a>' : '') + (c.photo ? ' &nbsp; <a href="' + esc(c.photo) + '" target="_blank">POD photo</a>' : '') + '</div>';
    if (c.flag) h += '<div class="flag">⚠ ' + esc(c.flag) + '</div>';
    h += '<div class="seg c4" style="margin-top:10px">' + BOOT.halt.map(function (o) {
      return '<button class="' + (f.status === o ? 'on' : '') + '" onclick="setp(\'' + jq(k) + '\',\'status\',\'' + jq(o) + '\',1)">' + esc(o) + '</button>'; }).join('') + '</div>';
    if (f.status === 'Breakdown') h += '<div class="more"><div class="lbl">Expected fix time</div><input type="datetime-local" onchange="setp(\'' + jq(k) + '\',\'fix\',this.value)"></div>';
    h += '<div class="more"><div class="lbl">Note' + (f.status === 'Other' ? ' (needed)' : ' (optional)') + '</div><input type="text" value="' + esc(f.note || '') + '" oninput="setp(\'' + jq(k) + '\',\'note\',this.value)"></div>';
    if (/at customer/i.test(f.status)) h += '<div class="meta">Detention clock starts from the standing time. The client gets the arrival mail on their trail.</div>';
    if (/^delivered|^unloaded/i.test(f.status)) h += '<div class="meta">The client gets the unloaded mail on their trail.' + (/return load/i.test(f.status) ? ' The vehicle goes on the Available for load · NCR list.' : '') + '</div>';
    h += '<button class="btn small" ' + (f.status ? '' : 'disabled') + ' onclick="halt(\'' + jq(c.id) + '\')">Save</button>';
    h += '<button class="btn ghost small" onclick="driverLink(\'' + jq(c.trip) + '\',\'\')">Ask the driver (WhatsApp link)</button>';
    return h + '</div>';
  }).join('');
}
function halt(id) {
  if (needWho()) return; var f = S.pick['H|' + id] || {};
  busy(true); api('rhApiHalt', [{ id: id, who: S.who, status: f.status, note: f.note || '', fixAt: f.fix || '' }], function (m) { toast(m); busy(false); load(true); });
}

/* ======================================================================== JNPT HUB (release 1 · 20 Nov 2026) */
var JN = { f: 'at', pick: {} };
function jnDays(d, h) { return d >= 1 ? d + ' d ' + Math.max(0, (h || 0) - d * 24) + ' h' : (h || 0) + ' h'; }   // r24: hours → "2 d 5 h" once a truck stands a day
function jnRows() { return (S.data && S.data.rows) || []; }
function jnGroups() {
  var r = jnRows();
  return { at: r.filter(function (x) { return /^(at hub|held)/i.test(x.status); }), way: r.filter(function (x) { return /^coming/i.test(x.status); }),
    out: r.filter(function (x) { return /^out for/i.test(x.status); }), free: r.filter(function (x) { return /^vehicle free/i.test(x.status); }),
    ex: r.filter(function (x) { return x.express && !/^vehicle free/i.test(x.status); }) };
}
function jnHtml() {
  var G = jnGroups(), list = G[JN.f] || [];
  var h = '<div class="filters">' + [['at', 'At hub · ' + G.at.length], ['way', 'Coming · ' + G.way.length], ['out', 'Out for delivery · ' + G.out.length], ['free', 'Free today · ' + G.free.length]].concat(G.ex.length ? [['ex', '⚡ Express · ' + G.ex.length]] : [])
    .map(function (x) { return '<button class="' + (JN.f === x[0] ? 'on' : '') + '" onclick="JN.f=\'' + x[0] + '\';render()">' + x[1] + '</button>'; }).join('') + '</div>';
  if (S.data.mode !== 'SEND') h += '<div class="meta" style="margin:0 0 10px">Trial · no mails go out from this screen yet.</div>';
  if (JN.f === 'way') list = list.slice().sort(function (a, b) { return (a.km === '' ? 1e6 : a.km) - (b.km === '' ? 1e6 : b.km); });
  if (JN.f === 'at') list = list.slice().sort(function (a, b) { return (b.hoursIn || 0) - (a.hoursIn || 0); });
  if (!list.length) return h + '<div class="empty">' + { at: 'No truck waiting at the hub. 👍', way: 'No own truck on the way to JNPT right now.', out: 'No truck out for delivery.', free: 'No truck freed today yet.', ex: 'No express truck open.' }[JN.f] + '</div>';
  return h + list.map(jnCard).join('');
}
function jnCard(r) {
  var k = r.key, p = JN.pick[k] || {}, st = r.status, atHub = /^(at hub|held)/i.test(st), way = /^coming/i.test(st), out = /^out for/i.test(st), fr = /^vehicle free/i.test(st);
  var chip = atHub ? '<span class="chip ' + (r.hoursIn >= 4 ? 'red' : 'amber') + '">' + (/^held/i.test(st) ? 'Held' : 'At hub') + (r.inAt ? ' · ' + jnDays(r.daysIn, r.hoursIn) : '') + '</span>'
    : way ? '<span class="chip">' + (r.km !== '' ? r.km + ' km' + (r.eta !== '' ? ' · ~' + r.eta + ' h' : '') : 'No GPS') + '</span>'
    : out ? '<span class="chip amber">' + esc(r.decision) + (r.daysOut >= 1 ? ' · ' + r.daysOut + ' d' : '') + '</span>' : '<span class="chip green">Free · ' + esc(r.freeAt) + '</span>';
  if (r.express) chip = '<span class="chip red">⚡ Express</span> ' + chip;
  var h = '<div class="card' + (atHub ? ' in' : '') + '" id="k_' + esc(k.replace(/[^\w]/g, '_')) + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh">' + esc(r.veh) + '</div>' + chip + '</div>';
  h += '<div class="meta">' + r.lrs.length + ' LR' + (r.lrs.length > 1 ? 's' : '') + ' · ' + (r.pkgs || '—') + ' pkgs · ' + (r.kg ? Number(r.kg).toLocaleString('en-IN') + ' kg' : '—') + ' · booked ' + esc(r.date) + ' by ' + esc(r.office) + '</div>';
  if (r.place) h += '<div class="meta">📍 ' + esc(r.place) + ' · ' + esc(r.gpsAt) + (r.gpsAge >= 6 ? ' <b>(old)</b>' : '') + '</div>';
  if (atHub && r.daysIn >= 1) h += '<div class="flag">Standing at the hub ' + jnDays(r.daysIn, r.hoursIn) + ' since ' + esc(r.inAt) + ' — detention days</div>';
  if (out && r.daysOut >= 1) h += '<div class="flag">Out for delivery ' + r.daysOut + ' day' + (r.daysOut > 1 ? 's' : '') + ' — no delivery / POD yet</div>';
  if (r.inAt) h += '<div class="meta">Reached hub ' + esc(r.inAt) + (r.inBy && r.inBy !== 'GPS' ? ' (' + esc(r.inBy.replace(/^Desk · /, '')) + ')' : ' (GPS)') + (r.outAt ? ' · left ' + esc(r.outAt) : '') + '</div>';
  if (r.decision) h += '<div class="meta"><b>' + esc(r.decision) + '</b> · ' + esc(r.decidedAt) + ' · ' + esc(r.decidedBy) + (r.holdReason ? ' · ' + esc(r.holdReason) + ' · till ' + esc(r.holdUntil) : '') + '</div>';
  if (fr) h += '<div class="meta">Freed by ' + esc(r.freeBy) + '</div>';
  if (r.flag) h += '<div class="flag">⚠ ' + esc(r.flag) + '</div>';
  if (r.note) h += '<div class="meta">Note: ' + esc(r.note) + '</div>';
  (r.dropped || []).forEach(function (d) { h += '<div class="meta">Taken off this truck: <b>' + esc(d.lr) + '</b> · ' + esc(d.why) + ' · ' + esc(d.by) + ' ' + esc(d.at) + ' · <a href="#" onclick="jnUndrop(\'' + jq(k) + '\',\'' + jq(d.lr) + '\');return false">put back</a></div>'; });
  h += r.lrs.map(function (l) {
    var lk = l.keep === 'stay' ? ' <span class="chip">stays at hub</span>' : l.keep === 'local' ? ' <span class="chip amber">local lorry</span>' : l.keep === 'go' && r.decision === 'Part unloaded' ? ' <span class="chip amber">on truck</span>' : '';
    var pick = p.d === 'Part unloaded' ? '<div class="yn"><button class="' + ((p.keep || {})[l.lr] === 'stay' ? 'on' : '') + '" onclick="jnKeep(\'' + jq(k) + '\',\'' + jq(l.lr) + '\',\'stay\')">Stays at hub</button>' +
      '<button class="' + ((p.keep || {})[l.lr] === 'go' ? 'on' : '') + '" onclick="jnKeep(\'' + jq(k) + '\',\'' + jq(l.lr) + '\',\'go\')">Goes on truck</button>' +
      '<button class="' + ((p.keep || {})[l.lr] === 'local' ? 'on' : '') + '" onclick="jnKeep(\'' + jq(k) + '\',\'' + jq(l.lr) + '\',\'local\')">Local lorry</button></div>' +
      ((p.keep || {})[l.lr] === 'go' ? '<div class="meta">Some packages of this LR stay? <input type="number" inputmode="numeric" style="width:90px" placeholder="pkgs" value="' + esc((p.stay || {})[l.lr] || '') + '" oninput="jnStay(\'' + jq(k) + '\',\'' + jq(l.lr) + '\',this.value)"></div>' : '') : '';
    return '<div class="lr"><b>' + esc(l.lr) + '</b> · ' + esc(l.cnor || l.party) + lk + (l.manual ? ' <span class="chip amber">added on desk' + (l.erpVeh ? ' · ERP: ' + esc(l.erpVeh) : '') + '</span>' : '') + ' <a href="#" onclick="jnDrop(\'' + jq(k) + '\',\'' + jq(l.lr) + '\',' + (l.manual ? 1 : 0) + ');return false">' + (l.manual ? 'remove' : 'not on this truck') + '</a>' + '<div class="meta">' + esc(l.cons) + ' → <b>' + esc(l.dest) + '</b> · ' + (l.part ? '<b>part load ' + l.pkgs + ' of ' + l.pkgsAll + '</b>' : (l.pkgs || '—')) + ' pkgs · ' + (l.kg || '—') + ' kg' + (l.ewb ? ' · EWB ' + esc(l.ewb) : '') + (l.unl ? ' · <b>unloaded ' + esc(l.unl) + ' (ERP)</b>' : '') + '</div>' + pick + '</div>';
  }).join('');
  if (way) h += '<button class="btn ghost small" onclick="jnAct(\'' + jq(k) + '\',\'here\')">Truck is here — check in</button>';
  if (atHub || way) {
    h += '<div class="lbl" style="margin-top:8px">Decision</div><div class="seg c4">' + S.data.acts.map(function (a) {
      return '<button class="' + (p.d === a ? 'on' : '') + '" onclick="jnPick(\'' + jq(k) + '\',\'' + jq(a) + '\')">' + esc(a) + '<small>' + { 'Unloaded here': 'all in warehouse', 'Direct delivery': 'whole truck goes', 'Part unloaded': 'some stay, rest go', 'Hold': 'waits at hub' }[a] + '</small></button>'; }).join('') + '</div>';
    if (p.d === 'Hold') h += '<div class="more"><div><div class="lbl">Hold reason</div><select onchange="jnSet(\'' + jq(k) + '\',\'reason\',this.value)"><option value="">Choose…</option>' +
      S.data.holdReasons.map(function (x) { return '<option' + (p.reason === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div>' +
      '<div><div class="lbl">Expected release</div><input type="datetime-local" value="' + esc(p.until || '') + '" onchange="jnSet(\'' + jq(k) + '\',\'until\',this.value)"></div>' +
      '<div><div class="lbl">Note (optional)</div><input type="text" value="' + esc(p.note || '') + '" oninput="jnSet(\'' + jq(k) + '\',\'note\',this.value)"></div></div>';
    if (p.d === 'Part unloaded') h += '<div class="meta">Mark each LR above: <b>Stays at hub</b> (godown), <b>Goes on truck</b> (this line truck delivers it) or <b>Local lorry</b> (shifted to a local lorry here — plan it on the Plan tab). Nothing left on the truck = truck free.</div>';
    if (p.d) h += '<button class="btn" onclick="jnDecide(\'' + jq(k) + '\')">Save — ' + esc(p.d) + '</button>';
  }
  if (out) h += '<button class="btn" onclick="jnAct(\'' + jq(k) + '\',\'free\')">Vehicle free — hand over to booking</button><div class="meta">Turns free by itself when GPS sees it back at the hub or ERP shows delivery.</div>';
  if (!fr) h += '<div class="links"><a href="#" onclick="jnAdd(\'' + jq(k) + '\');return false">+ Add missing LR</a></div>';
  var exl = '<a href="#" onclick="jnAct(\'' + jq(k) + '\',\'express\');return false">' + (r.express ? 'Not express' : '⚡ Mark express') + '</a>';
  if (out || fr || /^held/i.test(st)) h += '<div class="links"><a href="#" onclick="jnAct(\'' + jq(k) + '\',\'reopen\');return false">Wrong tap — reopen</a><a href="#" onclick="jnNote(\'' + jq(k) + '\');return false">Note</a>' + exl + '</div>';
  else h += '<div class="links"><a href="#" onclick="jnNote(\'' + jq(k) + '\');return false">Note</a>' + exl + '</div>';
  return h + '</div>';
}
function jnPick(k, a) { var p = JN.pick[k] = JN.pick[k] || {}; p.d = p.d === a ? '' : a; if (a === 'Part unloaded') { p.keep = p.keep || {}; p.stay = p.stay || {}; } render(); }
function jnKeep(k, lr, w) { var p = JN.pick[k]; p.keep[lr] = w; render(); }
function jnStay(k, lr, v) { var p = JN.pick[k]; p.stay[lr] = v; }
function jnSet(k, f, v) { (JN.pick[k] = JN.pick[k] || {})[f] = v; }
function jnRow(k) { return jnRows().filter(function (x) { return x.key === k; })[0] || {}; }
function jnDecide(k) {
  if (needWho()) return;
  var p = JN.pick[k] || {}, r = jnRow(k), arg = { key: k, who: S.who, act: 'decide', decision: p.d, reason: p.reason || '', until: p.until || '', note: p.note || '' };
  if (p.d === 'Part unloaded') arg.lrs = r.lrs.map(function (l) { return { lr: l.lr, keep: (p.keep || {})[l.lr] || '', pkgsStay: (p.stay || {})[l.lr] || '' }; });
  if (p.d === 'Unloaded here' && !confirm(r.veh + ': all ' + r.lrs.length + ' LR(s) unloaded into our warehouse, truck free for the booking team?')) return;
  busy(true); toast('Saving…');
  api('rhApiJnptAct', [arg], function (m) { toast(m); delete JN.pick[k]; busy(false); load(true); });
}
function jnAct(k, a) {
  if (needWho()) return; var r = jnRow(k);
  if (a === 'here' && !confirm(r.veh + ' is standing at the JNPT hub now?')) return;
  if (a === 'free' && !confirm(r.veh + ' is free — the booking team can load it?')) return;
  busy(true); api('rhApiJnptAct', [{ key: k, who: S.who, act: a }], function (m) { toast(m); busy(false); load(true); });
}
function jnAdd(k) { if (needWho()) return; var r = jnRow(k), n = prompt('LR on ' + r.veh + ' that is missing here (e.g. OKHLA-E05624):', ''); if (!n) return;
  var pk = prompt('Part load? How many packages of ' + n + ' came on ' + r.veh + '?\nLeave blank if the whole LR is on this truck.', ''); if (pk === null) return;
  pk = String(pk).replace(/[^0-9]/g, '');
  busy(true); api('rhApiJnptAct', [{ key: k, who: S.who, act: 'addlr', lr: n, pkgs: pk }], function (m) { toast(m); busy(false); load(true); }); }
function jnDrop(k, lr, manual) {   // HUB-HT-0003: an ERP LR wrongly on this truck can be taken off (with a reason); it stays off
  if (needWho()) return; var why = '';
  if (manual) { if (!confirm('Remove ' + lr + ' from this truck?')) return; }
  else { why = prompt('Take ' + lr + ' off this truck — why? (e.g. came on another truck)', 'Not on this truck'); if (why === null) return; if (why.trim().length < 3) { toast('Write why', true); return; } }
  api('rhApiJnptAct', [{ key: k, who: S.who, act: 'droplr', lr: lr, reason: why }], function (m) { toast(m); load(true); }); }
function jnUndrop(k, lr) { if (needWho() || !confirm('Put ' + lr + ' back on this truck?')) return; api('rhApiJnptAct', [{ key: k, who: S.who, act: 'undrop', lr: lr }], function (m) { toast(m); load(true); }); }
function jnNote(k) { if (needWho()) return; var r = jnRow(k), n = prompt('Note for ' + r.veh, r.note || ''); if (n === null) return; api('rhApiJnptAct', [{ key: k, who: S.who, act: 'note', note: n }], function (m) { toast(m); load(true); }); }


/* ======================================================================== JNPT LAST-MILE PLANNING (release 4 · 21 Nov 2026) */
var JP = { tab: 'trucks', sel: {}, form: null, grp: 'cha', rf: 'open', sug: null };
function jpP() { return S.plan || { lots: [], runs: [], fleet: [], cps: [], unlisted: [], canAllot: false }; }
function jpOpenLots() { return jpP().lots.filter(function (l) { return !/^(carted|closed)/i.test(l.status); }); }
function jpSelLrs() { return Object.keys(JP.sel).filter(function (k) { return JP.sel[k]; }); }
function jpHtml() {
  if (!S.plan) return '<div class="empty">Loading planning…</div>';
  return JP.tab === 'godown' ? jpGodown() : JP.tab === 'plan' ? jpPlan() : JP.tab === 'runs' ? jpRuns() : JP.tab === 'mails' ? jmHtml() : JP.tab === 'north' ? nrHtml() : jpFleet();
}
/* ======================================================================== r17 · TRUCK REQUESTS TO THE NORTH (BEST Import / Dronagiri Booking groups) */
var NR = { f: 'open', form: false };
function nrHtml() {
  var D = S.nreq; if (!D) return '<div class="empty">Loading truck requests…</div>';
  var open = D.rows.filter(function (r) { return /^(Open|Rate given|Allotted)$/.test(r.st); }), done = D.rows.filter(function (r) { return !/^(Open|Rate given|Allotted)$/.test(r.st); });
  var h = '<div class="card"><div class="lbl">Trucks to the North · fill the request once — the app posts every step on WhatsApp by itself</div>' +
    '<button class="btn" onclick="NR.form=!NR.form;render()">' + (NR.form ? 'Close' : '+ New truck request') + '</button></div>';
  if (NR.form) {
    var opt = function (a) { return a.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join(''); };
    h += '<div class="card nrf"><div class="lbl">Full kit — the request saves only when every * box is filled</div>' +
      '<label>Requesting branch *<input type="text" id="nr_office" placeholder="e.g. DELHI, MUNDKA, NOIDA"></label>' +
      '<label>Party<input type="text" id="nr_party"></label>' +
      '<label>Loading from (exact place) *<input type="text" id="nr_from" placeholder="e.g. Speedy CFS Nhava Sheva / Kalamboli W/H"></label>' +
      '<label>Delivery to (exact place) *<input type="text" id="nr_to" placeholder="e.g. Mundka, Delhi"></label>' +
      '<label>Weight (kg) *<input type="number" id="nr_kg" inputmode="numeric"></label>' +
      '<label>Vehicle type *<select id="nr_type"><option value="">— choose —</option>' + opt(D.types) + '</select></label>' +
      '<label>Movement<select id="nr_kind"><option value="">—</option>' + opt(D.kinds) + '</select></label>' +
      '<label>Loading date *<input id="nr_load" type="date"></label>' +
      '<label>CHA / contact at loading<input type="text" id="nr_cha" placeholder="name + mobile"></label>' +
      '<label>Goods / note<input type="text" id="nr_note" placeholder="e.g. 900 bags almond, 20 pallets"></label>' +
      '<button class="btn" onclick="nrNew()">Save</button></div>';
  }
  h += '<div class="links"><a href="#" onclick="NR.f=\'open\';render();return false">' + (NR.f === 'open' ? '<b>Open (' + open.length + ')</b>' : 'Open (' + open.length + ')') + '</a><a href="#" onclick="NR.f=\'done\';render();return false">' + (NR.f === 'done' ? '<b>Done / cancelled</b>' : 'Done / cancelled') + '</a></div>';
  var L = NR.f === 'open' ? open : done; if (!L.length) h += '<div class="empty">Nothing here.</div>';
  L.forEach(function (r) {
    var wait = r.waitH !== '' && r.waitH >= 2 ? ' <span class="chip ' + (r.waitH >= 4 ? 'red' : 'amber') + '">' + r.waitH + ' h no vehicle</span>' : '';
    h += '<div class="card"><div><b>' + esc(r.no) + '</b> · ' + esc(r.from) + ' → <b>' + esc(r.to) + '</b>' + wait + '</div>' +
      '<div class="sub">' + [r.type, r.kg ? Math.round(r.kg / 100) / 10 + ' t' : '', r.kind, r.load ? 'loading ' + r.load : '', r.office ? '@' + r.office : '', r.party].filter(Boolean).map(esc).join(' · ') + '</div>' +
      (r.cha ? '<div class="sub">CHA / contact: ' + esc(r.cha) + '</div>' : '') + (r.note ? '<div class="sub">' + esc(r.note) + '</div>' : '') +
      '<div class="sub">' + esc(r.st) + (r.rate ? ' · rate ₹' + r.rate + ' (' + esc(r.rateBy) + ')' : '') + (r.veh ? ' · <b>' + esc(r.veh) + '</b> ' + esc(r.src.toLowerCase()) + ' · driver ' + esc(r.dmob) : '') + (r.eway ? ' · e-way ' + esc(r.eway) : '') + (r.rem ? ' · ' + r.rem + ' reminder(s)' : '') + (r.why ? ' · ' + esc(r.why) : '') + '</div>' +
      '<div class="sub">by ' + esc(r.by) + ' · ' + esc(r.at) + ' · on WhatsApp: ' + esc(r.gname) + '</div><div class="links">' +
      (/^(Open|Rate given)$/.test(r.st) ? '<a href="#" onclick="nrRate(' + r.id + ');return false">Market rate</a><a href="#" onclick="nrAllot(' + r.id + ');return false"><b>Allot vehicle</b></a>' : '') +
      (r.st === 'Allotted' ? '<a href="#" onclick="nrAllot(' + r.id + ');return false">Change vehicle</a><a href="#" onclick="nrPlace(' + r.id + ');return false"><b>Loaded + e-way bill</b></a>' : '') +
      (/^(Open|Rate given|Allotted)$/.test(r.st) ? '<a href="#" onclick="nrCancel(' + r.id + ');return false">Cancel</a>' : '<a href="#" onclick="nrDo({act:\'reopen\',id:' + r.id + '});return false">Reopen</a>') + '</div></div>';
  });
  return h;
}
function nrDo(o, ok) { if (needWho()) return; o.who = S.who; busy(true); api('rhApiJnptNorthAct', [o], function (m) { toast(m); busy(false); if (ok) ok(); load(true); }); }
function nrNew() { var v = function (i) { return ($(i) || {}).value || ''; }; nrDo({ act: 'new', office: v('nr_office'), party: v('nr_party'), from: v('nr_from'), to: v('nr_to'), kg: v('nr_kg'), type: v('nr_type'), kind: v('nr_kind'), load: v('nr_load'), cha: v('nr_cha'), note: v('nr_note') }, function () { NR.form = false; }); }
function nrRate(id) { var a = prompt('Market rate (₹, e.g. 85000):', ''); if (!a) return; var b = prompt('Rate from (manager / broker name):', ''); if (b === null) return; nrDo({ act: 'rate', id: id, rate: a, by: b }); }
function nrAllot(id) { var v = prompt('Vehicle no. (e.g. RJ14GT2377):', ''); if (!v) return; var m = prompt('Driver mobile (10 digits):', ''); if (!m) return; var d = prompt('Driver name (optional):', '') || ''; var s = prompt('Own / Line / Market?', 'Own'); if (s === null) return; nrDo({ act: 'allot', id: id, veh: v, dmob: m, driver: d, src: s }); }
function nrPlace(id) { var e = prompt('E-way bill no. (12 digits — blank if not yet):', ''); if (e === null) return; nrDo({ act: 'place', id: id, eway: e }); }
function nrCancel(id) { var w = prompt('Why cancel?', ''); if (!w) return; nrDo({ act: 'cancel', id: id, why: w }); }
function jpNeed(lrs) {
  var n = { pkgs: 0, kg: 0, cbm: 0, cps: [], chas: [] };
  jpP().lots.forEach(function (l) { if (lrs.indexOf(l.lr) < 0) return; var tot = Number(l.pkgs) || 0, here = Number(l.here) || tot; n.pkgs += here; n.kg += Math.round((Number(l.kg) || 0) * (tot && here < tot ? here / tot : 1)); n.cbm += Number(l.cbm) || 0;
    if (l.cp && n.cps.indexOf(l.cp) < 0) n.cps.push(l.cp); if (l.cha && n.chas.indexOf(l.cha) < 0) n.chas.push(l.cha); });
  n.cbm = Math.round(n.cbm * 10) / 10; return n;
}
function jpLotLine(l, withBox) {
  var w = l.waitH !== '' && l.waitH >= 1 ? (l.waitH >= 48 ? '<span class="chip red">' : l.waitH >= 24 ? '<span class="chip amber">' : '<span class="chip">') + jnDays(l.waitD, l.waitH) + '</span>' : '';
  if (l.express) w = '<span class="chip red">⚡ Express</span> ' + w;
  return '<div class="lr">' + (withBox ? '<label class="check"><input type="checkbox" ' + (JP.sel[l.lr] ? 'checked' : '') + ' onchange="JP.sel[\'' + jq(l.lr) + '\']=this.checked;render()"> ' : '<div>') + '<b>' + esc(l.lr) + '</b> · ' + esc(l.cnor || l.party) + ' ' + w +
    (withBox ? '</label>' : '</div>') + '<div class="meta">' + esc(l.cons) + (l.dest ? ' → ' + esc(l.dest) : '') + ' · <b>' + esc(l.here || l.pkgs || '—') + ' pkgs</b>' + (Number(l.here) && Number(l.pkgs) && Number(l.here) < Number(l.pkgs) ? ' of ' + esc(l.pkgs) : '') + ' · ' + (l.kg ? Number(l.kg).toLocaleString('en-IN') + ' kg' : '—') + (l.cbm ? ' · ' + esc(l.cbm) + ' CBM' : '') + (l.bay ? ' · bay ' + esc(l.bay) : '') + ' · in godown ' + esc(l.arrivedAt) + '</div>' +
    (l.cp ? '<div class="meta">→ <b>' + esc(l.cp) + '</b>' + (l.cha ? ' · ' + esc(l.cha) + (l.chaMob ? ' <a href="tel:+91' + esc(l.chaMob) + '">' + esc(l.chaMob) + '</a>' : '') : '') + (l.cutoff ? ' · cut-off ' + esc(l.cutoff) : '') + (l.run ? ' · <b>' + esc(l.run) + '</b>' : '') + '</div>' : '') +
    (l.planSrc && /link/i.test(l.planSrc) ? '<div class="meta">✉ Planned by the CHA on the link · ' + esc(l.planSrc.replace(/^CHA link · /, '')) + '</div>' : '') +
    (l.chaSt ? '<div class="meta">CHA: <b>' + esc(l.chaSt) + (l.chaOn ? ' ' + esc(l.chaOn) : '') + '</b> · ' + esc(l.chaStBy) + ' ' + esc(l.chaStAt) + '</div>' : '') +
    (l.flag ? '<div class="flag">⚠ ' + esc(l.flag) + '</div>' : '') + (l.note ? '<div class="meta">Note: ' + esc(l.note) + '</div>' : '') + (l.nameWas ? '<div class="meta">Name changed: ' + esc(l.nameWas) + '</div>' : '') +
    (withBox && !l.run ? '<div class="links"><a href="#" onclick="jpCha([\'' + jq(l.lr) + '\']);return false">CHA update</a><a href="#" onclick="jmCharge(\'' + jq(l.lr) + '\');return false">Extra charge</a><a href="#" onclick="jpRename(\'' + jq(l.lr) + '\');return false">Change party name</a><a href="#" onclick="jpExpress(\'' + jq(l.lr) + '\');return false">' + (l.express ? 'Not express' : '⚡ Express') + '</a><a href="#" onclick="jpSplit(\'' + jq(l.lr) + '\',' + (Number(l.here) || Number(l.pkgs) || 0) + ');return false">Split packages</a>' +
      (l.partOf && l.partOf !== l.lr ? '<a href="#" onclick="jpJoin(\'' + jq(l.lr) + '\');return false">Join back into ' + esc(l.partOf) + '</a>' : '') + '</div>' : '') + '</div>';
}
/* HUB-HT-0004: one LR that needs two local lorries → split its packages; each part is planned on its own lorry */
function jpSplit(lr, have) {
  if (needWho()) return; if (have < 2) { toast('Type the packages of ' + lr + ' first', true); return; }
  var n = prompt(lr + ' has ' + have + ' pkgs here.\nHow many packages go on the OTHER lorry?', ''); if (n === null) return; n = Math.round(Number(n));
  if (!(n >= 1 && n < have)) { toast('Type a number from 1 to ' + (have - 1), true); return; }
  busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'split', lrs: [lr], pkgs: n }], function (m) { toast(m); JP.sel = {}; busy(false); load(true); });
}
/* r12: the replies the desk typed in the BEST Export group ("CHA demand tomorrow", "inform to CHA but no demand", "LR no. wrong", "already delivered")
   are one tap here; the robot posts the line to the group with the branch tagged */
function jpCha(lrs) {
  if (needWho()) return; if (!lrs || !lrs.length) { toast('Tick at least one LR', true); return; }
  var c = prompt('CHA update for ' + lrs.join(', ') + '\n\n1 · Informed CHA — no demand yet\n2 · CHA demand on a date\n3 · CHA name / number needed from branch\n4 · LR no. wrong — branch to check\n5 · Already delivered\n\nType 1–5:', '1'); if (c === null) return;
  var st = { 1: 'NODEM', 2: 'DEMAND', 3: 'NEEDCHA', 4: 'WRONGLR', 5: 'DELIVERED' }[String(c).trim()]; if (!st) { toast('Type 1 to 5', true); return; }
  var arg = { who: S.who, act: 'chaupd', lrs: lrs, st: st };
  if (st === 'DEMAND' || st === 'DELIVERED') { var d = prompt(st === 'DEMAND' ? 'CHA wants it on which day? (dd/mm, or tomorrow)' : 'Delivered on which day? (dd/mm, or today)', st === 'DEMAND' ? 'tomorrow' : 'today'); if (!d) return; arg.on = d; }
  if (st === 'NODEM' || st === 'DEMAND') { var n = prompt('CHA name (optional):', ''); if (n === null) return; if (n) arg.cha = n; }
  busy(true); api('rhApiJnptPlanAct', [arg], function (m) { toast(m); JP.sel = {}; busy(false); load(true); });
}
/* r24 (3 Dec meeting): the party the cargo goes in the name of changed (e.g. Clear First → Indoglobe) — typed here, shown in planning, old name kept */
function jpRename(lr) {
  if (needWho()) return; var l = jpP().lots.filter(function (x) { return x.lr === lr; })[0] || {};
  var c = prompt('Cargo of ' + lr + ' now goes in the name of (CHA / consignee):', l.cons || ''); if (c === null) return;
  var s2 = prompt('Shipper name (leave as it is if unchanged):', l.cnor || ''); if (s2 === null) return;
  busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'rename', lrs: [lr], cons: c.trim() === (l.cons || '') ? '' : c, cnor: s2.trim() === (l.cnor || '') ? '' : s2 }], function (m) { toast(m); busy(false); load(true); });
}
function jpExpress(lr) { if (needWho()) return; busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'express', lrs: [lr] }], function (m) { toast(m); busy(false); load(true); }); }
function jpJoin(lr) { if (needWho() || !confirm('Join ' + lr + ' back into one LR?')) return; busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'join', lrs: [lr] }], function (m) { toast(m); JP.sel = {}; busy(false); load(true); }); }
/* Godown: every LR lying with us, grouped by shipper / CHA · tick → Intimation (carting point, CHA person, cut-off) */
function jpGodown() {
  var lots = jpOpenLots().filter(function (l) { return JP.grp !== 'ex' || l.express; }), sel = jpSelLrs(), h = '<div class="filters">' + [['cha', 'By CHA'], ['shipper', 'By shipper'], ['wait', 'Waiting longest'], ['ex', '⚡ Express']].map(function (x) { return '<button class="' + (JP.grp === x[0] ? 'on' : '') + '" onclick="JP.grp=\'' + x[0] + '\';render()">' + x[1] + '</button>'; }).join('') + '</div>';
  h += '<div class="meta" style="margin:0 0 10px">' + lots.length + ' LR in the godown · ' + lots.filter(function (l) { return l.status === 'Waiting for intimation'; }).length + ' waiting for CHA intimation · <a href="#" onclick="jpAddLot();return false">+ Add an LR</a></div>';
  if (!lots.length) return h + '<div class="empty">Nothing lying in the godown. 👍</div>';
  if (sel.length) h += '<div class="links" style="margin:0 0 8px"><a href="#" onclick="jpCha(jpSelLrs());return false">CHA update for ' + sel.length + ' ticked LR</a></div>' + jpIntForm(sel);
  var groups = {}, order = [];
  lots.slice().sort(function (a, b) { return (b.waitH || 0) - (a.waitH || 0); }).forEach(function (l) { var g = JP.grp === 'wait' || JP.grp === 'ex' ? '' : JP.grp === 'shipper' ? (l.cnor || l.party || '—') : (l.cons || '—'); if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(l); });
  return h + order.map(function (g) {
    var L = groups[g], n = jpNeed(L.map(function (l) { return l.lr; })), free = L.filter(function (l) { return !l.run; });
    return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh" style="font-size:16px">' + esc(g || 'All LRs') + '</div><span class="chip">' + L.length + ' LR · ' + n.pkgs + ' pkgs · ' + n.kg.toLocaleString('en-IN') + ' kg</span></div>' +
      (free.length > 1 ? '<div class="links"><a href="#" onclick="jpSelAll([' + free.map(function (l) { return '\'' + jq(l.lr) + '\''; }).join(',') + ']);return false">Select all ' + free.length + '</a></div>' : '') +
      L.map(function (l) { return jpLotLine(l, !l.run); }).join('') + '</div>';
  }).join('');
}
function jpSelAll(lrs) { lrs.forEach(function (x) { JP.sel[x] = true; }); render(); }
function jpIntForm(sel) {
  var f = JP.form = JP.form || { cp: '', cha: '', chaMob: '', cutoff: '', cbm: '', bay: '' }, n = jpNeed(sel), P = jpP();
  return '<div class="card in"><div class="veh" style="font-size:16px">Intimation for ' + sel.length + ' LR</div><div class="meta">' + n.pkgs + ' pkgs · ' + n.kg.toLocaleString('en-IN') + ' kg · ' + esc(sel.join(', ')) + '</div>' +
    '<div class="more"><div><div class="lbl">Carting point (CFS / yard)</div><input type="text" list="jpcps" placeholder="e.g. NEW T/I, JWR, CONEX…" value="' + esc(f.cp) + '" oninput="JP.form.cp=this.value"><datalist id="jpcps">' + (P.cps || []).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
    '<div class="grid2"><div><div class="lbl">CHA person</div><input type="text" value="' + esc(f.cha) + '" oninput="JP.form.cha=this.value"></div><div><div class="lbl">CHA mobile</div><input type="tel" value="' + esc(f.chaMob) + '" oninput="JP.form.chaMob=this.value"></div></div>' +
    '<div class="grid2"><div><div class="lbl">Cut-off (optional)</div><input type="datetime-local" value="' + esc(f.cutoff) + '" onchange="JP.form.cutoff=this.value"></div><div><div class="lbl">CBM (optional, total)</div><input type="number" inputmode="decimal" value="' + esc(f.cbm) + '" oninput="JP.form.cbm=this.value"></div></div>' +
    '<div><div class="lbl">Bay / godown (optional)</div><input type="text" value="' + esc(f.bay) + '" oninput="JP.form.bay=this.value"></div></div>' +
    '<button class="btn" onclick="jpIntimate()">Save intimation → plan vehicle</button><div class="links"><a href="#" onclick="jpDrop();return false">Not in godown — remove</a><a href="#" onclick="JP.sel={};JP.form=null;render();return false">Clear selection</a></div></div>';
}
function jpIntimate() {
  if (needWho()) return; var f = JP.form || {}, sel = jpSelLrs(); if (!f.cp) { toast('Type the carting point (CFS / yard)', true); return; }
  busy(true); toast('Saving…'); api('rhApiJnptPlanAct', [{ who: S.who, act: 'intimate', lrs: sel, cp: f.cp, cha: f.cha, chaMob: f.chaMob, cutoff: f.cutoff, cbm: f.cbm, bay: f.bay }], function (m) { toast(m); JP.sel = {}; JP.form = null; JP.tab = 'plan'; busy(false); load(true); });
}
function jpDrop() { if (needWho()) return; var sel = jpSelLrs(), n = prompt('Remove ' + sel.length + ' LR from the godown list — why?', 'Not in godown'); if (n === null) return; busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'droplot', lrs: sel, note: n }], function (m) { toast(m); JP.sel = {}; busy(false); load(true); }); }
function jpAddLot() { if (needWho()) return; var n = prompt('LR number lying in our godown (e.g. OKHLA-E05624):', ''); if (!n) return; var pk = prompt('Packages in the godown (blank = all as per CN):', ''); if (pk === null) return;
  busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'addlot', lr: n, pkgs: pk }], function (m) { toast(m); busy(false); load(true); }); }
/* Plan: intimated LRs by carting point · tick → planner shows the best vehicles · Allot */
function jpPlan() {
  var P = jpP(), lots = jpOpenLots().filter(function (l) { return l.status === 'Intimated'; }), sel = jpSelLrs(), h = '';
  var freeN = P.fleet.filter(function (f) { return f.state === 'Free at hub'; }).length;
  h += '<div class="meta" style="margin:0 0 10px">' + lots.length + ' LR intimated, waiting for a vehicle · <b>' + freeN + '</b> local vehicle' + (freeN === 1 ? '' : 's') + ' free at hub (GPS ' + esc(P.fleetAt || '—') + ')' + (P.canAllot ? '' : ' · <b>Only Kuldeep / Anil / Vaishali allot</b>') + '</div>';
  if (!lots.length) return h + '<div class="empty">No intimated LR waiting for a vehicle.<br>Godown tab → tick LRs → Save intimation.</div>';
  if (sel.length) h += jpSuggestBox(sel);
  var groups = {}, order = [];
  lots.forEach(function (l) { var g = (l.cp || '—') + (l.cha ? ' · ' + l.cha : ''); if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(l); });
  return h + order.map(function (g) {
    var L = groups[g], n = jpNeed(L.map(function (l) { return l.lr; }));
    return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh" style="font-size:16px">→ ' + esc(g) + '</div><span class="chip">' + L.length + ' LR · ' + n.pkgs + ' pkgs · ' + n.kg.toLocaleString('en-IN') + ' kg' + (n.cbm ? ' · ' + n.cbm + ' CBM' : '') + '</span></div>' +
      (L.length > 1 ? '<div class="links"><a href="#" onclick="jpSelAll([' + L.map(function (l) { return '\'' + jq(l.lr) + '\''; }).join(',') + ']);return false">Select all ' + L.length + ' (one run)</a></div>' : '') + L.map(function (l) { return jpLotLine(l, true); }).join('') + '</div>';
  }).join('');
}
function jpSuggestBox(sel) {
  var n = jpNeed(sel), key = sel.slice().sort().join('|'), S0 = JP.sug;
  if (!S0 || S0.key !== key) { JP.sug = { key: key, list: null }; api('rhApiJnptSuggest', [{ lrs: sel }], function (r) { if (JP.sug && JP.sug.key === key) { JP.sug.list = r.list; JP.sug.tip = r.tip; JP.sug.need = r.need; render(); } }); }
  var h = '<div class="card in"><div class="veh" style="font-size:16px">Plan ' + sel.length + ' LR · ' + n.pkgs + ' pkgs · <b>' + n.kg.toLocaleString('en-IN') + ' kg</b>' + (n.cbm ? ' · ' + n.cbm + ' CBM' : '') + '</div><div class="meta">' + (n.cps.length > 1 ? '⚠ ' + n.cps.length + ' carting points: ' + esc(n.cps.join(' / ')) : '→ ' + esc(n.cps[0] || '—')) + (n.chas.length ? ' · ' + esc(n.chas.join(' / ')) : '') + '</div>';
  var list = JP.sug && JP.sug.list;
  if (!list) h += '<div class="meta">Finding the best vehicle…</div>';
  else {
    var fits = list.filter(function (f) { return f.fits; }), rest = list.filter(function (f) { return !f.fits; });
    if (JP.sug.tip) h += '<div class="flag">' + esc(JP.sug.tip) + '</div>';
    h += '<div class="lbl" style="margin-top:8px">Best vehicles (free at hub, fits the weight)</div>';
    h += fits.slice(0, 3).map(function (f, i) { return jpVehLine(f, i + 1, sel); }).join('') || '<div class="meta">none</div>';
    h += '<details class="approach"><summary>Other vehicles (' + (rest.length + Math.max(0, fits.length - 3)) + ')</summary>' + fits.slice(3).concat(rest).map(function (f) { return jpVehLine(f, '', sel); }).join('') + '</details>';
  }
  // r24 (3 Dec meeting): market lorries, local lorries not in the fleet list, or a line truck — type the number and allot; a second lorry for the same LRs
  var o = JP.other = JP.other || { veh: '', vtype: 'Market', driver: '', mobile: '', capKg: '', veh2: '' };
  if (jpP().canAllot) h += '<div class="lbl" style="margin-top:10px">Vehicle not in the list? Type it (market / local / line truck)</div><div class="more">' +
    '<div class="grid2"><div><div class="lbl">Vehicle no.</div><input type="text" placeholder="MH46AB1234" value="' + esc(o.veh) + '" oninput="JP.other.veh=this.value.toUpperCase()"></div><div><div class="lbl">Type</div><select onchange="JP.other.vtype=this.value">' +
    ['Market', 'Local', 'Line truck'].map(function (x) { return '<option' + (o.vtype === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="grid2"><div><div class="lbl">Driver mobile</div><input type="tel" value="' + esc(o.mobile) + '" oninput="JP.other.mobile=this.value"></div><div><div class="lbl">Payload kg (optional)</div><input type="number" inputmode="numeric" value="' + esc(o.capKg) + '" oninput="JP.other.capKg=this.value"></div></div>' +
    '<div><div class="lbl">Driver name (optional)</div><input type="text" value="' + esc(o.driver) + '" oninput="JP.other.driver=this.value"></div></div>' +
    '<button class="btn ghost" onclick="jpAllotTyped()">Allot this vehicle</button>' +
    '<div class="lbl" style="margin-top:10px">Cargo going in two lorries? Second lorry no. (optional — pkgs per lorry are told at Papers given)</div><input type="text" placeholder="second lorry, e.g. MH46CD5678" value="' + esc(o.veh2) + '" oninput="JP.other.veh2=this.value.toUpperCase()">';
  return h + '<div class="links"><a href="#" onclick="JP.sel={};JP.sug=null;JP.other=null;render();return false">Clear selection</a></div></div>';
}
function jpAllotTyped() {
  var o = JP.other || {}; if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/.test((o.veh || '').replace(/[^A-Z0-9]/g, ''))) { toast('Type the vehicle number (e.g. MH46AB1234)', true); return; }
  jpAllot(o.veh, false, { vtype: o.vtype, driver: o.driver, mobile: o.mobile, capKg: o.capKg });
}
function jpVehLine(f, rank, sel) {
  var P = jpP(), cls = f.fits ? 'green' : /over by|on run/.test(f.why) ? 'red' : 'amber';
  return '<div class="lr"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div>' + (rank ? '<b>#' + rank + '</b> ' : '') + '<b>' + esc(f.veh) + '</b>' + (f.type ? ' · ' + esc(f.type) : '') + (f.driver ? ' · ' + esc(f.driver) : '') + '<div class="meta"><span class="chip ' + cls + '">' + esc(f.state) + '</span> ' + esc(f.why) + '</div></div>' +
    (P.canAllot && !/on run/.test(f.why) ? '<button class="btn small' + (f.fits ? '' : ' ghost') + '" style="width:auto;margin:0" onclick="jpAllot(\'' + jq(f.veh) + '\',' + (f.fits ? 'false' : 'true') + ')">Allot</button>' : '') + '</div></div>';
}
function jpAllot(veh, warn, extra) {
  if (needWho()) return; var sel = jpSelLrs(), n = jpNeed(sel), v2 = ((JP.other || {}).veh2 || '').replace(/[^A-Z0-9]/g, '');
  if (warn && !confirm(veh + ' does not fit the planner (see reason). Allot anyway?')) return;
  if (!confirm('Allot ' + veh + (v2 ? ' + ' + v2 : '') + ' for ' + sel.length + ' LR · ' + n.pkgs + ' pkgs · ' + n.kg.toLocaleString('en-IN') + ' kg → ' + (n.cps[0] || '—') + '?')) return;
  busy(true); toast('Saving…'); api('rhApiJnptPlanAct', [Object.assign({ who: S.who, act: 'allot', lrs: sel, veh: veh, veh2: v2, cp: n.cps[0] || '' }, extra || {})], function (m) { toast(m); JP.sel = {}; JP.sug = null; JP.other = null; JP.tab = 'runs'; busy(false); load(true); });
}
/* r24 (3 Dec meeting): after loading, the desk tells how many pkgs of each LR went — and on which lorry when the run has two. Short-loaded pkgs stay in the godown as a part. */
function jpLoadRows(r, vs) {
  var f = JP['rf_' + r.run], ld = f.load = f.load || {}, lots = jpP().lots.filter(function (l) { return l.run === r.run; });
  if (!lots.length) return '';
  return '<div class="lbl" style="margin-top:8px">Loaded — pkgs per LR' + (vs.length > 1 ? ' and which lorry' : '') + ' (blank = all planned)</div>' + lots.map(function (l) {
    var x = ld[l.lr] = ld[l.lr] || { veh: vs[0], pkgs: '' }, id = jq(r.run), lr = jq(l.lr);
    return '<div class="grid2"><div class="meta"><b>' + esc(l.lr) + '</b> · planned ' + esc(l.here || l.pkgs || '—') + '</div><div style="display:flex;gap:6px">' +
      (vs.length > 1 ? '<select onchange="JP[\'rf_' + id + '\'].load[\'' + lr + '\'].veh=this.value">' + vs.map(function (v) { return '<option' + (x.veh === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>' : '') +
      '<input type="number" inputmode="numeric" placeholder="pkgs" style="width:90px" value="' + esc(x.pkgs) + '" oninput="JP[\'rf_' + id + '\'].load[\'' + lr + '\'].pkgs=this.value"></div></div>';
  }).join('');
}
function jpBack(k) {
  if (needWho()) return; var r = jpP().runs.filter(function (x) { return x.run === k; })[0] || { lots: [] };
  var w = prompt('Which LR came back to our godown? (blank = all ' + r.lots.length + ': ' + r.lots.join(', ') + ')', ''); if (w === null) return;
  var why = prompt('Why did it come back? (e.g. CFS refused, no CHA demand, wrong party)', ''); if (!why) return;
  var lrs = w.trim() ? r.lots.filter(function (lr) { return w.toUpperCase().split(/[\s,]+/).some(function (q) { return q && lr.toUpperCase().indexOf(q) >= 0; }); }) : [];
  if (w.trim() && !lrs.length) { toast('None of these LRs is on ' + k, true); return; }
  busy(true); api('rhApiJnptPlanAct', [{ who: S.who, act: 'returned', run: k, lrs: lrs, note: why }], function (m) { toast(m); busy(false); load(true); });
}
/* Runs: Planned → Driver called → Papers given (out) → At CFS → Carted → back at hub */
function jpRuns() {
  var P = jpP(), all = P.runs, open = all.filter(function (r) { return !/^closed/i.test(r.status); }), done = all.filter(function (r) { return /^closed/i.test(r.status); });
  var h = '<div class="filters">' + [['open', 'Open · ' + open.length], ['done', 'Closed today · ' + done.length]].map(function (x) { return '<button class="' + (JP.rf === x[0] ? 'on' : '') + '" onclick="JP.rf=\'' + x[0] + '\';render()">' + x[1] + '</button>'; }).join('') + '</div>';
  if (S.data && S.data.mode !== 'SEND') h += '<div class="meta" style="margin:0 0 10px">Trial · the "out for carting" mail waits in the outbox until MODE = SEND.</div>';
  var list = JP.rf === 'open' ? open : done; if (!list.length) return h + '<div class="empty">' + (JP.rf === 'open' ? 'No run open. Plan tab → tick LRs → Allot.' : 'No run closed today yet.') + '</div>';
  return h + list.map(jpRunCard).join('');
}
function jpRunCard(r) {
  var st = r.status, steps = ['Planned', 'Driver called', 'Out', 'At CFS', 'Carted', 'Closed'], at = steps.indexOf(st), k = r.run, f = JP['rf_' + k] || (JP['rf_' + k] = { seal: '', bay: '', mobile: '' });
  var chip = st === 'Closed' ? '<span class="chip green">Closed · back ' + esc(r.backAt) + '</span>' : st === 'Carted' ? '<span class="chip green">Carted ' + esc(r.cartedAt) + '</span>' : st === 'At CFS' ? '<span class="chip green">At ' + esc(r.cp) + '</span>' : st === 'Out' ? '<span class="chip ' + (r.hoursOut >= 4 ? 'red' : 'amber') + '">Out ' + esc(r.outAt) + (r.hoursOut >= 1 ? ' · ' + r.hoursOut + ' h' : '') + '</span>' : '<span class="chip amber">' + esc(st) + '</span>';
  var vs = [r.veh].concat(r.vehMore || []);
  var h = '<div class="card' + (st === 'Out' || st === 'At CFS' ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh">' + esc(vs.join(' + ')) + '</div>' + chip + '</div>';
  if (r.vehSrc && !/local fleet/i.test(r.vehSrc)) h += '<div class="meta">Vehicle: ' + esc(r.vehSrc) + '</div>';
  h += '<div class="meta"><b>' + esc(r.run) + '</b> → <b>' + esc(r.cp) + '</b>' + (r.cha ? ' · ' + esc(r.cha) + (r.chaMob ? ' <a href="tel:+91' + esc(r.chaMob) + '">' + esc(r.chaMob) + '</a>' : '') : '') + '</div>';
  h += '<div class="meta">' + r.lots.length + ' LR · ' + esc(r.pkgs) + ' pkgs · ' + Number(r.kg || 0).toLocaleString('en-IN') + ' kg' + (r.fill !== '' ? ' · ' + esc(r.fill) + '% of payload' : '') + (r.seal ? ' · seal <b>' + esc(r.seal) + '</b>' : '') + (r.bay ? ' · bay ' + esc(r.bay) : '') + '</div>';
  h += '<div class="meta">' + (r.driver ? esc(r.driver) + ' ' : 'Driver ') + (r.mobile ? '<a href="tel:+91' + esc(r.mobile) + '">' + esc(r.mobile) + '</a>' : '') + ' · allotted ' + esc(r.plannedAt) + ' by ' + esc(r.plannedBy) + (r.rank ? ' · planner ' + esc(r.rank) : '') + '</div>';
  if (r.place && st !== 'Closed') h += '<div class="meta">📍 ' + esc(r.place) + ' · ' + esc(r.gpsAt) + (r.kmCp !== '' ? ' · ' + esc(r.kmCp) + ' km to ' + esc(r.cp) : '') + '</div>';
  if (r.flag) h += '<div class="flag">⚠ ' + esc(r.flag) + '</div>';
  if (r.note) h += '<div class="meta">Note: ' + esc(r.note) + '</div>';
  h += '<div class="bar"><i style="width:' + Math.round(((at + 1) / steps.length) * 100) + '%"></i></div><div class="meta">' + steps.map(function (s, i) { return i <= at ? '<b>' + s + '</b>' : s; }).join(' › ') + '</div>';
  h += '<div class="lr">' + r.lots.map(function (lr) { var on = (r.load || []).filter(function (y) { return y.lr === lr; }); return esc(lr) + (on.length ? ' <span class="meta">(' + on.map(function (y) { return esc(y.veh) + (y.pkgs !== '' ? ' × ' + y.pkgs : ''); }).join(', ') + ')</span>' : ''); }).join(', ') + '</div>';
  if (st === 'Planned') h += '<button class="btn" onclick="jpRunAct(\'' + jq(k) + '\',\'called\')">Driver called upstairs</button>';
  if (st === 'Planned' || st === 'Driver called') {
    h += '<div class="more"><div class="grid2"><div><div class="lbl">Seal no.</div><input type="text" value="' + esc(f.seal) + '" oninput="JP[\'rf_' + jq(k) + '\'].seal=this.value"></div><div><div class="lbl">Bay / godown</div><input type="text" value="' + esc(f.bay) + '" oninput="JP[\'rf_' + jq(k) + '\'].bay=this.value"></div></div>' +
      (r.mobile ? '' : '<div><div class="lbl">Driver mobile</div><input type="tel" value="' + esc(f.mobile) + '" oninput="JP[\'rf_' + jq(k) + '\'].mobile=this.value"></div>') + jpLoadRows(r, vs) + '</div>' +
      '<button class="btn" onclick="jpRunAct(\'' + jq(k) + '\',\'papers\')">Papers given — packing list, LR copy, seal · out</button>' +
      '<div class="links"><a href="#" onclick="jpRunAct(\'' + jq(k) + '\',\'unplan\');return false">Cancel run (LRs back to planning)</a></div>';
  }
  if (st === 'Out') h += '<button class="btn ghost small" onclick="jpRunAct(\'' + jq(k) + '\',\'atcfs\')">Reached ' + esc(r.cp) + '</button>';
  if (st === 'Out' || st === 'At CFS') h += '<button class="btn" onclick="jpRunAct(\'' + jq(k) + '\',\'carted\')">Carted — material handed over</button><div class="meta">GPS marks "At CFS" and closes the run when the vehicle is back at the hub.</div>';
  if (st === 'Carted') h += '<button class="btn ghost small" onclick="jpRunAct(\'' + jq(k) + '\',\'close\')">Back at hub — vehicle free</button>';
  if (st !== 'Planned') h += '<div class="links"><a href="#" onclick="jpRunAct(\'' + jq(k) + '\',\'reopen\');return false">Wrong tap — one step back</a><a href="#" onclick="jpRunNote(\'' + jq(k) + '\');return false">Note</a>' + (st !== 'Driver called' ? '<a href="#" onclick="jpBack(\'' + jq(k) + '\');return false">Cargo came back to godown</a>' : '') + '</div>';
  return h + '</div>';
}
function jpRunAct(k, a) {
  if (needWho()) return; var r = jpP().runs.filter(function (x) { return x.run === k; })[0] || {}, f = JP['rf_' + k] || {}, arg = { who: S.who, act: a, run: k };
  if (a === 'papers') { if (!f.seal) { toast('Type the seal number', true); return; } arg.seal = f.seal; arg.bay = f.bay; arg.mobile = f.mobile;
    arg.load = Object.keys(f.load || {}).map(function (lr) { return { lr: lr, veh: f.load[lr].veh, pkgs: String(f.load[lr].pkgs || '').trim() }; });   // r24
    if (!confirm(r.veh + ' leaving for ' + r.cp + ' with seal ' + f.seal + '?')) return; }
  if (a === 'carted' && !confirm(r.lots.length + ' LR handed over at ' + r.cp + '?')) return;
  if (a === 'unplan') { var n = prompt('Cancel ' + k + ' — why?', ''); if (n === null) return; arg.note = n; }
  busy(true); toast('Saving…'); api('rhApiJnptPlanAct', [arg], function (m) { toast(m); delete JP['rf_' + k]; busy(false); load(true); });
}
function jpRunNote(k) { if (needWho()) return; var r = jpP().runs.filter(function (x) { return x.run === k; })[0] || {}, n = prompt('Note for ' + k, r.note || ''); if (n === null) return; api('rhApiJnptPlanAct', [{ who: S.who, act: 'runnote', run: k, note: n }], function (m) { toast(m); load(true); }); }
/* Fleet: every local vehicle with its GPS state, payload, idle time · unlisted trucks seen near the hub */
function jpFleet() {
  var P = jpP(), order = { 'Free at hub': 0, 'At hub · moving': 1, 'On run': 2, 'Away': 3, 'GPS old': 4, 'No GPS': 5 }, list = P.fleet.slice().sort(function (a, b) { return (order[a.state] || 0) - (order[b.state] || 0) || (a.veh > b.veh ? 1 : -1); });
  var h = '<div class="meta" style="margin:0 0 10px">' + list.length + ' local vehicles (Local Fleet tab) · GPS as of ' + esc(P.fleetAt || '—') + ' · ' + list.filter(function (f) { return f.state === 'Free at hub'; }).length + ' free at hub</div>';
  if (!list.length) h += '<div class="empty">No local vehicle in the hub sheet yet.<br>Hub sheet → <b>Local Fleet</b> tab: vehicle no., payload kg, CBM, driver.</div>';
  h += list.map(function (f) {
    var cls = f.state === 'Free at hub' ? 'green' : f.state === 'On run' ? 'amber' : /No GPS|GPS old/.test(f.state) ? 'red' : '';
    return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh">' + esc(f.veh) + '</div><span class="chip ' + cls + '">' + esc(f.state) + (f.run ? ' · ' + esc(f.run) : '') + (f.state === 'Free at hub' && f.idleH !== '' ? ' · idle ' + f.idleH + ' h' : '') + '</span></div>' +
      '<div class="meta">' + (f.type ? esc(f.type) + ' · ' : '') + (f.capKg ? Number(f.capKg).toLocaleString('en-IN') + ' kg' : '<b>payload not typed</b>') + (f.capCbm ? ' · ' + esc(f.capCbm) + ' CBM' : '') + (f.driver ? ' · ' + esc(f.driver) : '') + (f.mobile ? ' <a href="tel:+91' + esc(f.mobile) + '">' + esc(f.mobile) + '</a>' : '') + '</div>' +
      (f.place || f.gpsAt ? '<div class="meta">📍 ' + esc(f.place) + (f.km !== '' ? ' · ' + esc(f.km) + ' km from hub' : '') + ' · ' + esc(f.gpsAt) + (f.src ? ' (' + esc(f.src) + ')' : '') + '</div>' : '') + '</div>';
  }).join('');
  if (P.unlisted && P.unlisted.length) h += '<div class="card"><div class="veh" style="font-size:16px">Trucks with GPS seen near the hub, not in Local Fleet</div><div class="meta">Add the local ones to the Local Fleet tab with payload kg; line trucks belong in Vehicle Master.</div>' +
    P.unlisted.map(function (u) { return '<div class="lr"><b>' + esc(u.veh) + '</b> · seen ' + esc(u.days) + ' day' + (u.days === 1 ? '' : 's') + ' · last ' + esc(u.last) + (u.place ? ' · ' + esc(u.place) : '') + (u.src ? ' (' + esc(u.src) + ')' : '') + '</div>'; }).join('') + '</div>';
  return h;
}

/* ======================================================================== JNPT PARTY MAILS · send window (release 6 · 21 Nov 2026) */
var JM = { f: 'pend', ed: {} };
function jmHtml() {
  var M = S.mails; if (!M) return '<div class="empty">Loading mails…</div>';
  var all = M.mails || [], pend = all.filter(function (m) { return m.status === 'Pending'; }), done = all.filter(function (m) { return m.status !== 'Pending'; });
  var h = '<div class="filters">' + [['pend', 'Waiting approval · ' + pend.length], ['done', 'Sent / skipped today · ' + done.length]].map(function (x) { return '<button class="' + (JM.f === x[0] ? 'on' : '') + '" onclick="JM.f=\'' + x[0] + '\';render()">' + x[1] + '</button>'; }).join('') + '</div>';
  h += '<div class="meta" style="margin:0 0 10px">Mails to the shipper / CHA / customer go out only after <b>one approval</b>: the robot drafts them here, the desk checks To / CC, and ' + esc((M.approvers || []).join(' / ') || 'the manager') + ' taps <b>Approve &amp; send</b>.' + (M.canApprove ? ' <b>You can approve.</b>' : ' Tap <b>Checked — to manager</b> when the address is right; the manager gets a WhatsApp at once.') + (M.mode !== 'SEND' ? ' <b>MODE is DRAFT — Send only parks the mail in the outbox.</b>' : '') + '</div>';
  h += jmTools();
  if (M.canApprove && JM.f === 'pend' && M.batchOn) {   // r16: one tap per batch for the routine daily mails
    var kinds = {}; pend.forEach(function (m) { if (m.to) kinds[m.kind] = (kinds[m.kind] || 0) + 1; });
    var ks = Object.keys(kinds).filter(function (k) { return kinds[k] > 1; });
    if (ks.length) h += '<div class="card"><div class="lbl">Approve a whole batch (only drafts that have an address)</div><div class="links">' + ks.map(function (k) { return '<a href="#" onclick="jmAll(\'' + k + '\',' + kinds[k] + ');return false">Approve &amp; send all ' + kinds[k] + ' · ' + esc(jmKind(k)) + '</a>'; }).join('') + '</div></div>';
  }
  var list = JM.f === 'pend' ? pend : done;
  if (!list.length) return h + '<div class="empty">' + (JM.f === 'pend' ? 'Nothing waiting to be sent. 👍' : 'Nothing sent or skipped today.') + '</div>';
  return h + list.map(jmCard).join('');
}
function jmKind(k) { return { ARRIVED: 'Reached hub', ARRIVAL: 'Arrival notice to CHA', LYING: 'Godown reminder to shipper', STOCK: 'Cargo statement to CHA', OUT: 'Out for carting', CARTED: 'Carted', STATUS: 'Status reply', CHARGE: 'Charge approval' }[k] || k; }
/* r15: the two mails the export desk types most after arrival notices — "status of LR …" replies and "kindly approve door delivery charges" */
function jmTools() {
  return '<div class="card"><div class="lbl">Customer asks about an LR, or an extra charge needs approval</div><div class="more"><div><input type="text" id="jmlr" placeholder="LR no. e.g. AGRA-E05671 or E05671"></div></div>' +
    '<div class="links"><a href="#" onclick="jmStatus();return false">Draft status reply</a><a href="#" onclick="jmCharge();return false">Ask extra-charge approval</a></div></div>';
}
function jmAll(k, n) { if (needWho()) return; if (!confirm('Approve and send all ' + n + ' "' + jmKind(k) + '" mails to customers now?\nOpen two or three first with Preview if you have not.')) return; busy(true); toast('Sending ' + n + '…'); api('rhApiJnptMailAct', [{ who: S.who, act: 'sendall', kind: k }], function (m) { toast(m); busy(false); load(true); }); }
function jmStatus() { if (needWho()) return; var lr = (document.getElementById('jmlr') || {}).value || ''; if (!lr.trim()) { toast('Type the LR', true); return; } busy(true); api('rhApiJnptStatus', [{ who: S.who, lr: lr.trim() }], function (m) { toast(m); busy(false); load(true); }); }
function jmCharge(lr0) {
  if (needWho()) return; var lr = lr0 || (document.getElementById('jmlr') || {}).value || ''; if (!String(lr).trim()) { toast('Type the LR', true); return; }
  var k = prompt('Charge for ' + lr + ':\n1 · Door delivery\n2 · Detention\n3 · Unloading / loading\n4 · Godown rent (storage)\n5 · Other\n\nType 1–5:', '1'); if (k === null) return;
  var kind = { 1: 'Door delivery', 2: 'Detention', 3: 'Unloading / loading', 4: 'Godown rent', 5: '' }[String(k).trim()]; if (kind === undefined) { toast('Type 1 to 5', true); return; }
  if (!kind) { kind = prompt('Name of the charge:', ''); if (!kind) return; }
  var amt = prompt(kind + ' — amount in ₹:', ''); if (!amt) return; var note = prompt('Remark for the party (optional):', ''); if (note === null) return;
  busy(true); api('rhApiJnptCharge', [{ who: S.who, lr: String(lr).trim(), kind: kind, amount: amt, note: note }], function (m) { toast(m); busy(false); load(true); });
}
function jmCard(m) {
  var e = JM.ed[m.id] || (JM.ed[m.id] = { to: m.to, cc: m.cc, note: '' }), pend = m.status === 'Pending';
  var h = '<div class="card' + (pend ? ' in' : '') + '"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div class="veh" style="font-size:16px">' + esc(jmKind(m.kind)) + ' · ' + esc(m.veh) + '</div><span class="chip ' + (pend ? 'amber' : m.status === 'Sent' ? 'green' : '') + '">' + esc(pend ? (/^Checked/.test(m.note || '') ? 'Checked · awaiting manager' : 'Awaiting approval') : m.status + (m.result === 'DRAFT' ? ' · outbox' : '')) + '</span></div>';
  h += '<div class="meta">' + esc(m.summary) + ' · ' + esc(m.at) + '</div><div class="meta"><b>Party:</b> ' + esc(m.parties || '—') + '</div><div class="meta"><b>Subject:</b> ' + esc(m.subject) + '</div>';
  if (pend) {
    h += '<div class="more"><div><div class="lbl">To (shipper / CHA / branch — comma separated)</div><input type="text" list="jmc" value="' + esc(e.to) + '" placeholder="name@company.com" oninput="JM.ed[' + m.id + '].to=this.value"></div>' +
      '<div><div class="lbl">CC</div><input type="text" list="jmc" value="' + esc(e.cc) + '" oninput="JM.ed[' + m.id + '].cc=this.value"></div>' +
      '<div><div class="lbl">Line on top (optional)</div><input type="text" value="' + esc(e.note) + '" placeholder="e.g. Kindly confirm the CFS by 4 PM" oninput="JM.ed[' + m.id + '].note=this.value"></div></div>' +
      '<datalist id="jmc">' + ((S.mails.contacts || []).map(function (c) { return String(c.mails).split(/\s*,\s*/); }).reduce(function (a, b) { return a.concat(b); }, []).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).map(function (x) { return '<option value="' + esc(x) + '">'; }).join('')) + '</datalist>';
    if (/^MIXED/.test(m.note || '')) h += '<div class="ban red">Old draft with LRs of more than one shipper — tap Skip. New drafts now come one per shipper.</div>';
    if (!e.to) h += '<div class="flag">No address known yet for this party — type it once, the desk remembers it for next time.</div>';
    if (/^Checked/.test(m.note || '')) h += '<div class="meta">✔ ' + esc(m.note) + '</div>';
    h += S.mails.canApprove ? '<button class="btn" onclick="jmAct(' + m.id + ',\'send\')">Approve &amp; send</button>' : '<button class="btn" onclick="jmAct(' + m.id + ',\'check\')">Checked — to manager for approval</button>';
    h += '<div class="links"><a href="#" onclick="jmPreview(' + m.id + ');return false">Preview</a><a href="#" onclick="jmAct(' + m.id + ',\'save\');return false">Save addresses</a><a href="#" onclick="jmAct(' + m.id + ',\'skip\');return false">Skip — don\'t send</a><a href="#" onclick="jmAct(' + m.id + ',\'wrong\');return false">Wrong party / address</a></div>';
  } else h += '<div class="meta">' + esc(m.status) + ' ' + esc(m.sentAt) + ' by ' + esc(m.sentBy) + (m.to ? ' → ' + esc(m.to) : '') + (m.note ? ' · ' + esc(m.note) : '') + '</div><div class="links"><a href="#" onclick="jmPreview(' + m.id + ');return false">View</a></div>';
  return h + '</div>';
}
function jmPreview(id) { api('rhApiJnptMailPreview', [{ id: id }], function (r) { sheet(r.subject, '<iframe style="width:100%;height:70vh;border:0;background:#fff" srcdoc="' + esc(r.html) + '"></iframe>'); }); }
function jmAct(id, a) {
  if (needWho()) return; var e = JM.ed[id] || {}, m = (S.mails.mails || []).filter(function (x) { return x.id === id; })[0] || {};
  if (a === 'send' || a === 'check') { if (!e.to) { toast('Type the To address first', true); return; } }
  if (a === 'send' && !confirm('Approve and send to the customer?\n\n"' + m.subject + '"\nTo: ' + e.to + (e.cc ? '\nCC: ' + e.cc : ''))) return;
  var arg = { who: S.who, act: a, id: id, to: e.to, cc: e.cc, note: e.note };
  if (a === 'skip') { var n = prompt('Skip this mail — why? (optional)', ''); if (n === null) return; arg.note = n; }
  if (a === 'wrong') { var w = prompt('What is wrong? e.g. "abc@x.com is not this CHA" or "consignee is the buyer, CHA is Clearfast". The mail is NOT sent; the Contacts fix goes to the P.C list.', ''); if (!w) return; arg.note = w; }
  busy(true); toast('Saving…'); api('rhApiJnptMailAct', [arg], function (msg) { toast(msg); delete JM.ed[id]; busy(false); load(true); });
}

/* JNPT search: this hub's trucks only (vehicle number or LR) — never the Rewari delivery board */
function jnSearch(q) {
  var k = q.toUpperCase().replace(/[^A-Z0-9]/g, ''), rows = jnRows().filter(function (r) {
    return String(r.veh).toUpperCase().replace(/[^A-Z0-9]/g, '').indexOf(k) > -1 || r.lrs.some(function (l) { return String(l.lr).toUpperCase().replace(/[^A-Z0-9]/g, '').indexOf(k) > -1; });
  });
  var lots = ((S.plan || {}).lots || []).filter(function (l) { return String(l.lr).toUpperCase().replace(/[^A-Z0-9]/g, '').indexOf(k) > -1 || (l.cnor + ' ' + l.cons).toUpperCase().indexOf(q.toUpperCase()) > -1; });
  if (!rows.length && lots.length) { sheet('Godown · ' + q, lots.map(function (l) { return '<div class="res"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(l.lr) + '</b><span class="chip">' + esc(l.status) + '</span></div><div class="meta">' + esc(l.cnor) + ' · ' + esc(l.cons) + ' · ' + esc(l.here || l.pkgs) + ' pkgs · ' + (l.cp ? '→ ' + esc(l.cp) : 'no intimation') + (l.run ? ' · ' + esc(l.run) : '') + '</div></div>'; }).join('')); return; }
  if (!rows.length) { sheet('Search · ' + q, '<div class="empty">' + esc(q) + ' is not on the JNPT board (coming, at hub, out for delivery or freed today).<br>Check the number, or press ↻ — new trucks come from ERP every 10 minutes.</div>'); return; }
  if (rows.length === 1) return jnGo(rows[0].key);
  sheet('Search · ' + q, rows.map(function (r) {
    return '<div class="res"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(r.veh) + '</b><span class="chip">' + esc(r.status) + '</span></div>' +
      '<div class="meta">' + r.lrs.length + ' LR · ' + esc(r.lrs.map(function (l) { return l.lr; }).join(', ')) + ' · booked ' + esc(r.date) + '</div>' +
      '<a href="#" onclick="jnGo(\'' + jq(r.key) + '\');return false">Open →</a></div>';
  }).join(''));
}
function jnGo(key) {
  var r = jnRow(key), st = String(r.status || ''); closeSheet();
  JN.f = /^(at hub|held)/i.test(st) ? 'at' : /^coming/i.test(st) ? 'way' : /^out for/i.test(st) ? 'out' : 'free'; render();
  setTimeout(function () { var el = document.getElementById('k_' + key.replace(/[^\w]/g, '_')); if (el) { var hd = document.querySelector('header'); window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (hd ? hd.offsetHeight : 0) - 10, behavior: 'smooth' }); el.style.outline = '3px solid #C8102E'; setTimeout(function () { el.style.outline = ''; }, 3000); } }, 80);
}

/* ---------- install as an app (website page only): Android Chrome shows "Install"; iPhone: Share → Add to Home Screen */
var _inst = null;
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); _inst = e; if (BOOT.pin && SESS) $('inst').style.display = ''; });
function install() { if (!_inst) { toast('Chrome menu ⋮ → Install app (iPhone: Share → Add to Home Screen)'); return; } _inst.prompt(); _inst.userChoice.then(function () { $('inst').style.display = 'none'; _inst = null; }); }
if (!GAS && 'serviceWorker' in navigator && location.protocol === 'https:') { try { navigator.serviceWorker.register('sw.js'); } catch (e) {} }

bootUp();   // last line: every function and constant above is defined before the first render


/* ======================================================================== r24 · OWN-TRUCK PODs (from Procure2Pay, 2 Dec 2026)
   Every own-truck LR whose POD has not reached billing. Call / WhatsApp the driver, then tap what happened — it goes straight to P2P. */
var PD = { q: '', f: 'late' };
function podHtml() {
  var P = S.pods; if (!P) return '<div class="empty">Loading…</div>';
  if (P.off) return '<div class="empty">Not connected to Procure2Pay yet (.p2p_key missing on the server).</div>';
  var rows = (P.rows || []).filter(function (r) { return (PD.f === 'all' || r.status === 'POD LATE') && (!PD.q || (r.veh + ' ' + r.cn + ' ' + r.to + ' ' + r.party).toUpperCase().indexOf(PD.q.toUpperCase()) > -1); });
  var by = {}, order = []; rows.forEach(function (r) { if (!by[r.veh]) { by[r.veh] = []; order.push(r.veh); } by[r.veh].push(r); });
  order.sort(function (a, b) { return by[b].length - by[a].length; });
  var today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  var h = '<div class="meta" style="margin:0 0 8px">Own trucks · POD not with billing yet · from Procure2Pay ' + esc(P.at || '') + '. Get the POD from the driver at the hub / the delivery branch, then tap.</div>' +
    '<div style="display:flex;gap:6px;margin:0 0 10px"><button class="btn ' + (PD.f === 'late' ? '' : 'ghost') + '" onclick="PD.f=\'late\';render()">Late (' + (P.rows || []).filter(function (r) { return r.status === 'POD LATE'; }).length + ')</button>' +
    '<button class="btn ' + (PD.f === 'all' ? '' : 'ghost') + '" onclick="PD.f=\'all\';render()">All (' + (P.rows || []).length + ')</button>' +
    '<input placeholder="Truck / LR / place" value="' + esc(PD.q) + '" oninput="PD.q=this.value;clearTimeout(PD.t);PD.t=setTimeout(render,500)" style="flex:1"></div>';
  if (!order.length) return h + '<div class="empty">No own-truck POD pending here. 👍</div>';
  order.slice(0, 80).forEach(function (v) {
    var L = by[v], d = L[0].driver, id = v.replace(/[^\w]/g, '_'), cns = L.map(function (r) { return r.cn; });
    var wa = 'नमस्ते, Best Roadways से। गाड़ी ' + v + ' के इन LR का POD अभी तक नहीं मिला:\n' + L.slice(0, 10).map(function (r) { return r.cn + ' · ' + (r.to || ''); }).join('\n') + '\nकृपया POD आज Rewari hub / नज़दीकी branch पर जमा करें।';
    h += '<div class="card"><div class="veh">' + esc(v) + ' <span class="meta">· ' + L.length + ' LR' + (L.some(function (r) { return r.status === 'POD LATE'; }) ? ' · <b style="color:#C8102E">late</b>' : '') + '</span></div>' +
      (L[0].recv ? '<div class="meta">Delivery branch ' + esc(L[0].recv) + (L[0].recvMob ? ' · <a href="tel:+91' + esc(L[0].recvMob) + '">📞 ' + esc(L[0].recvMob) + '</a>' : '') + '</div>' : '') +
      '<div class="meta">' + (d ? 'Driver ' + (L[0].driverName ? '<b>' + esc(L[0].driverName) + '</b> ' : '') + esc(d) + ' · <a href="tel:+91' + esc(d) + '">📞 Call</a> · <a target="_blank" rel="noopener" href="https://wa.me/91' + esc(d) + '?text=' + encodeURIComponent(wa) + '">WhatsApp</a>' : 'Driver mobile not in Vehicle Master / trip') + '</div>' +
      L.map(function (r) { return '<div class="meta" style="margin-top:4px"><b>' + esc(r.cn) + '</b> · ' + esc(r.from || '') + ' → ' + esc(r.to || '') + ' · ' + esc(r.days) + ' दिन · ' + esc(r.party || '').slice(0, 30) + (r.said ? '<br><span style="color:#1E7B34">✓ ' + esc(r.said) + '</span>' : '') + '</div>'; }).join('') +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"><button class="btn" onclick="podAct(\'' + id + '\',\'AT HUB\')">POD हमारे पास · with us</button>' +
      '<input type="date" id="pe_' + id + '" min="' + today + '"><button class="btn ghost" onclick="podAct(\'' + id + '\',\'WILL SEND\')">Driver will give by date</button>' +
      '<button class="btn ghost" onclick="podAct(\'' + id + '\',\'SENT\')">Sent by courier</button><input id="pn_' + id + '" placeholder="note / docket" style="flex:1;min-width:120px"></div></div>';
    PD['c_' + id] = cns;
  });
  return h;
}
function podAct(id, kind) {
  var eta = ($('pe_' + id) || {}).value || '', note = ($('pn_' + id) || {}).value || '';
  if (kind === 'WILL SEND' && !eta) { toast('Pick the date first', true); return; }
  busy(true); toast('Saving…');
  api('rhApiOwnPodAct', [{ cns: PD['c_' + id], kind: kind, eta: eta, note: note, docket: kind === 'SENT' ? note : '' }], function (m) { toast(m); busy(false); api('rhApiOwnPods', [], function (p) { S.pods = p; render(); }); });
}
