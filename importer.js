// Turns a broker export or pasted text into holdings. Runs in the browser; nothing is sent anywhere.
const Importer = (() => {
  const split = text => { // CSV, semicolon or tab, with quoted fields
    text = text.replace(/^\uFEFF/, '');
    const head = text.split(/\r?\n/).slice(0, 15).join('\n'), count = c => head.split(c).length;
    const sep = count('\t') > 1 ? '\t' : count(';') > count(',') ? ';' : count(',') > 1 ? ',' : /\s/;
    const out = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && !f.trim()) { q = true; f = ''; }
      else if (c === '\n' || c === '\r') { if (f || row.length) { row.push(f); out.push(row); } row = []; f = ''; }
      else if (sep instanceof RegExp ? sep.test(c) : c === sep) { if (!(sep instanceof RegExp) || f) { row.push(f); f = ''; } }
      else f += c;
    }
    if (f || row.length) { row.push(f); out.push(row); }
    return out.map(r => r.map(x => x.trim()));
  };
  const NAMES = {
    c: [/^(avg|average|purchase|buy|entry|unit|paid|open)\b.*\b(cost|price|basis|paid|share)\b(?!.*total)/, /^cost.*\b(share|unit)\b/, /^(price|cost) ?(paid|per share|\/ ?share)/, /^(cost|paid|bought at)$/],
    ct: [/cost basis/, /^total cost/],
    t: [/^(ticker|symbol|sym)\b/, /^(stock|security|instrument|holding)s?$/, /symbol|ticker/],
    sh: [/^(shares|quantity|qty|units|position|amount of shares)\b/, /quantity|shares|qty/],
    p: [/^(last|current|market|closing|share|unit|mark)? ?price\b(?!.*(change|paid|chng|chg))/, /^(last|close|mark|nav)$/],
    v: [/^(current|market|mkt|total|position)? ?(value|val)\b(?!.*(change|chng|chg))/, /^(mkt|market) (val|value)/, /^equity$/],
    b: [/^beta\b/], side: [/^(side|long ?\/ ?short|position type|direction)$/]
  };
  const num = s => {
    s = String(s ?? '').trim(); if (!/\d/.test(s)) return NaN;
    const neg = /^\(.*\)$/.test(s) || /^[^\d]*[-−]/.test(s);
    s = s.replace(/[^\d.,]/g, '');
    if (/,\d{1,2}$/.test(s) && !/\.\d/.test(s.slice(s.lastIndexOf(',')))) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
    const n = parseFloat(s.replace(/,/g, '')); return neg ? -n : n;
  };
  const header = r => {
    const h = r.map(x => String(x).toLowerCase().replace(/[_\n]+/g, ' ').replace(/\s+/g, ' ').trim()), m = {}, used = new Set();
    for (const k of ['t', 'sh', 'side', 'c', 'ct', 'p', 'v', 'b']) for (const re of NAMES[k]) { const i = h.findIndex((x, j) => !used.has(j) && re.test(x)); if (i >= 0) { m[k] = i; used.add(i); break; } }
    return m;
  };
  const clean = s => String(s ?? '').toUpperCase().replace(/^(NYSE|NASDAQ|ARCA|AMEX|BATS|NYSEARCA)\s*:\s*/, '').replace(/\s+US( EQUITY)?$/, '').trim();
  const isTicker = s => /^[A-Z]{1,5}([.\/-][A-Z]{1,2})?$/.test(s);

  function parse(grid, known) {
    let map = null, start = 0;
    for (let i = 0; i < Math.min(grid.length, 40); i++) { const m = header(grid[i]); if (m.t != null && (m.sh != null || m.v != null)) { map = m; start = i + 1; break; } }
    if (!map) { // no headings: ticker, shares, price paid
      const r = grid.find(x => isTicker(clean(x[0])) && Number.isFinite(num(x[1])));
      if (!r) return { rows: [], skipped: [], error: 'No ticker and shares columns found. The file needs a heading row such as Ticker, Shares, Price.' };
      map = { t: 0, sh: 1, c: 2 };
    }
    const got = new Map(), skipped = [], notes = [];
    for (const r of grid.slice(start)) {
      const raw = String(r[map.t] ?? '').trim(); if (!raw) continue;
      if (/^(date downloaded|total|account|subtotal|the data|disclosure)/i.test(raw) || raw.length > 60) continue;
      const at = k => map[k] == null ? NaN : num(r[map[k]]);
      let t = clean(raw).replace(/[\/-]/, '.'), sh = at('sh'), p = at('p'), v = at('v'), b = at('b'), c = at('c');
      const total = Math.abs(at('ct')); if (!(c > 0) && total > 0 && sh) c = total / Math.abs(sh);
      const near = k0 => k0 > 0 && p0 > 0 && Math.abs(Math.log(k0 / p0)), p0 = p > 0 ? p : known[t]?.[1];
      if (c > 0 && Math.abs(sh) > 1 && p0 > 0 && near(c) > 1.6 && near(c / Math.abs(sh)) < near(c) - 1) c /= Math.abs(sh); // a plain Cost column holding the total
      if (/\*\*$|^(CASH|USD|SPAXX|FDRXX|FCASH|VMFXX|SWVXX|SNVXX)\b/.test(clean(raw))) { skipped.push([raw, 'cash']); continue; }
      if (!isTicker(clean(raw))) { if (/\d/.test(raw) || Number.isFinite(sh)) skipped.push([raw, /\d/.test(raw) ? 'option, bond or fund code' : 'not a ticker']); continue; }
      const k = known[t];
      if (!(p > 0)) p = sh && Math.abs(v) > 0 ? Math.abs(v / sh) : k ? k[1] : NaN;
      if (!Number.isFinite(sh) && Number.isFinite(v) && p > 0) sh = v / p;
      if (!sh) { skipped.push([raw, 'no shares']); continue; }
      if (map.side != null && /short|sell/i.test(r[map.side] || '')) sh = -Math.abs(sh);
      const o = got.get(t);
      if (o) { o.c = o.c > 0 && c > 0 && o.sh + sh ? (o.c * o.sh + c * sh) / (o.sh + sh) : ''; o.sh += sh; continue; }
      got.set(t, { t, sh, c: c > 0 ? c : '', p: p > 0 ? +p.toFixed(4) : '', b: Number.isFinite(b) ? b : k ? k[2] : 1, fb: Number.isFinite(b), guess: !Number.isFinite(b) && !k });
    }
    const rows = [...got.values()].map(o => ({ ...o, sh: +o.sh.toFixed(4), c: o.c > 0 ? +o.c.toFixed(4) : '' })).filter(o => o.sh);
    return { rows, skipped, noBeta: rows.filter(o => o.guess).map(o => o.t), noCost: rows.filter(o => o.c === '').map(o => o.t), noPrice: rows.filter(o => o.p === '').map(o => o.t), error: rows.length ? '' : 'No stock or fund holdings found in that file.' };
  }
  // Option chain with real quotes, such as the CSV from Cboe's delayed quote table. Contracts are read from their option symbols, so the date format doesn't matter.
  const OCC = /^\.?([A-Z]{1,6})\s*(\d{6})([CP])(\d{8})$/, MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec', two = n => String(n).padStart(2, '0');
  const isChain = text => /\b[A-Z]{1,6}\s*\d{6}[CP]\d{8}\b/.test(text.slice(0, 20000)) && /\bbid\b/i.test(text) && /\bask\b/i.test(text);
  function chain(text, tickers, dates) { // dates: the expirations to keep, as yyyy-mm-dd
    const grid = split(text), top = grid.findIndex(r => r.some(x => /^bid$/i.test(x)) && r.some(x => /^ask$/i.test(x)));
    if (top < 0) return { error: 'No bid and ask columns found. Use the CSV from Cboe’s quote table without changing it.' };
    const head = grid[top].map(x => x.toLowerCase()), col = (n, j) => { const i = head.indexOf(n, j + 1); return i < 0 ? head.indexOf(n) : i; };
    const info = grid.slice(0, top).flat().join(' '), m = info.match(/([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})(?: at (\d{1,2}:\d{2} [AP]M))?/), y = info.match(/Date\D*(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D/);
    const mon = m ? MONTHS.indexOf(m[1]) / 3 : -1, on = Number.isInteger(mon) && mon >= 0 ? `${m[3]}-${two(mon + 1)}-${two(m[2])}` : y ? `${y[1]}-${two(y[2])}-${two(y[3])}` : '';
    const last = num(info.match(/Last:\s*([\d.,]*\d)/)?.[1]), exp = {}, seen = new Set(); let root = '', used = 0;
    for (const r of grid.slice(top + 1)) r.forEach((x, j) => {
      const o = x.match(OCC); if (!o || (root && o[1] !== root)) return; root = o[1];
      const d = `20${o[2].slice(0, 2)}-${o[2].slice(2, 4)}-${o[2].slice(4)}`, k = o[4] / 1000; seen.add(d);
      if (!dates.includes(d) || (last > 0 && (k < last * .4 || k > last * 1.8))) return;
      const q = (exp[d] ||= {})[k] ||= [0, 0, 0, 0], b = num(r[col('bid', j)]) || 0, a = num(r[col('ask', j)]) || 0;
      q.splice(o[3] === 'C' ? 0 : 2, 2, b, a); if (b > 0 && a >= b) used++;
    });
    if (!root) return { error: 'No option contracts found in that file.' };
    const t = tickers.find(x => x.replace(/[^A-Z]/g, '') === root) || root;
    if (!Object.keys(exp).length) return { t, error: `That ${t} file doesn’t include any monthly expiration I list. Choose all expirations before you download it.` };
    if (used < 4) return { t, error: `That ${t} file has almost no bid and ask prices. Download it while the market is open or shortly after the close.` };
    return { t, last: last > 0 ? last : null, on, at: m?.[4] || '', exp };
  }
  return { split, parse, num, chain, isChain };
})();
if (typeof module !== 'undefined') module.exports = Importer;
