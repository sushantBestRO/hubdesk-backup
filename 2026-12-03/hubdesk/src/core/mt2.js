// Route Maytapi calls for phones on the 2nd Maytapi account (config: /root/.mt2.json)
try {
  const c = JSON.parse(require('fs').readFileSync('/root/.mt2.json', 'utf8'));
  const P2 = String(c.product || '').trim(), K2 = String(c.key || '').trim(), PH = (c.phones || []).map(String);
  if (P2 && K2 && PH.length && typeof globalThis.fetch === 'function') {
    const of = globalThis.fetch;
    globalThis.fetch = function (url, opt) {
      try {
        const u = String(url && url.url ? url.url : url);
        const m = u.match(/^https:\/\/api\.maytapi\.com\/api\/([^/]+)\/([^/?]+)\//);
        if (m && PH.includes(m[2])) {
          url = u.replace('/api/' + m[1] + '/', '/api/' + P2 + '/');
          opt = Object.assign({}, opt || {});
          const h = Object.assign({}, opt.headers || {});
          Object.keys(h).forEach(k => { if (k.toLowerCase() === 'x-maytapi-key') delete h[k]; });
          h['x-maytapi-key'] = K2; opt.headers = h;
        }
      } catch (e) {}
      return of(url, opt);
    };
  }
} catch (e) {}
