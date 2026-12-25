{
const $ = id => document.getElementById(id);
let KEY = 'hedge-desk-v1'; try { const u = localStorage.getItem('hedge-uid'); if (u) KEY += ':' + u; } catch {} // each account keeps its own work
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const usd = v => (v < -0.5 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const known = Object.fromEntries(PRICES.map(p => [p[0], p]));
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const row = (t, sh, c, view = 'unsure') => ({ t, sh, c, view, p: known[t][1], b: known[t][2], ap: 1, ab: 1 }); // ap, ab: price and beta follow the daily update
const LONG = () => [row('AAPL', 400, 212), row('GOOGL', 300, 168, 'bad'), row('JPM', 200, 236), row('META', 100, 590), row('NKE', 500, 58), row('XOM', 300, 112), row('SPY', 60, 598)];
const SHORT = () => [row('QQQ', -300, 702), row('TSLA', -200, 455, 'bad'), row('KO', 400, 71)];
const FIELDS = ['k-200', 'k-50', 'k-vix', 'i-target', 'i-with', 'i-exp', 'i-limit', 'i-drop', 'i-budget', 'i-allow', 'i-s', 'i-iv', 'i-r', 'i-q', 'i-skew', 'd-why', 'd-news', 'd-exit'];
// Fed decision days (second day of each 2027 meeting, federalreserve.gov) and inflation reports (bls.gov)
const MACRO = [...['01-27', '03-17', '04-28', '06-09', '07-28', '09-15', '10-27', '11-17'].map(d => ['2027-' + d, 'Fed interest rate decision']), ...['01-13', '02-11', '03-10', '04-13', '05-12', '06-10', '07-14', '08-11', '09-14', '10-14', '11-10', '12-10'].map(d => ['2027-' + d, 'Inflation report (CPI)'])];
const DROPS = [8, 9, 12, 15], FREQ = [6, 8, 14, 19];
let rows = LONG(), sample = true, quotes = {}, chains = {}, pick = null, mode = 'hedge', plan = {}, group = null, log = [], undo = null, dropSet = false, ivSet = false, lims = { one: ['', ''], all: ['7', '2'] }, R = null, C = null;

// Monthly expirations: third Fridays
const DATE = { month: 'short', day: 'numeric', year: 'numeric' };
const today = new Date(); today.setHours(0, 0, 0, 0);
const exps = [];
const easter = y => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114; return new Date(y, Math.floor(n / 31) - 1, n % 31 + 1); };
const holiday = d => { const g = easter(d.getFullYear()); g.setDate(g.getDate() - 2); return +g === +d || (d.getMonth() === 5 && (d.getDate() === 19 || d.getDate() === 18)); }; // Good Friday, and Juneteenth on Friday or observed for a Saturday
for (let m = 0; exps.length < 7; m++) {
  const d = new Date(today.getFullYear(), today.getMonth() + m, 1);
  d.setDate(1 + (5 - d.getDay() + 7) % 7 + 14);
  if (holiday(d)) d.setDate(d.getDate() - 1);
  const days = Math.round((d - today) / 864e5);
  if (days >= 7) exps.push({ days, label: d.toLocaleDateString('en-US', DATE), iso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` });
}
$('i-exp').innerHTML = exps.map(e => `<option value="${e.label}">${e.label} (${e.days} days)</option>`).join('');
$('i-exp').value = (exps.find(e => e.days >= 35) || exps[0]).label;
document.querySelectorAll('.asof').forEach(e => e.textContent = PRICES_ASOF);
const setMarket = () => { $('k-200').checked = MARKET.spx < MARKET.ma200; $('k-50').checked = MARKET.spx < MARKET.ma50; $('k-vix').checked = MARKET.vix >= 20; $('i-r').value = MARKET.rate; };
setMarket();
{ const f = v => Math.round(v).toLocaleString('en-US'); $('marketnote').textContent = `Set from the ${PRICES_ASOF} close: S&P 500 at ${f(MARKET.spx)}, against ${f(MARKET.ma200)} for the 200-day and ${f(MARKET.ma50)} for the 50-day average, with VIX at ${MARKET.vix}.`; }

const checks = () => ['k-200', 'k-50', 'k-vix'].filter(i => $(i).checked).length;
const holding = () => rows.find(r => r.t && r.t === $('i-target').value);
const single = () => $('i-target').value !== '*' && !!holding();
const underlying = () => single() ? $('i-target').value : $('i-with').value;

function drawRows() {
  $('rows').innerHTML = rows.map((r, i) => `<tr><td><input id="t${i}" data-i="${i}" data-f="t" value="${esc(r.t)}" aria-label="Ticker" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="8"></td>
    ${[['sh', 'Shares'], ['c', 'Price paid'], ['p', 'Price'], ['b', 'Beta']].map(([f, l]) => `<td${f === 'b' ? ' class="beta"' : ''}><input id="${f}${i}" data-i="${i}" data-f="${f}" value="${esc(r[f] ?? '')}" aria-label="${l}" type="number" step="any"></td>`).join('')}
    <td class="val" id="v${i}"></td><td><button class="x" type="button" data-del="${i}" aria-label="Remove ${esc(r.t || 'holding')}">×</button></td></tr>`).join('');
}
function drawTargets() {
  const cur = $('i-target').value || '*', names = [...new Set(rows.filter(r => r.t && num(r.sh) && num(r.p) > 0).map(r => r.t))];
  $('i-target').innerHTML = `<option value="*">Whole portfolio</option>` + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  $('i-target').value = names.includes(cur) ? cur : '*';
}
// Earnings: expected date and how the stock moved after recent reports
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayOf = t => { const [y, m, d] = t.split('-').map(Number); return new Date(y, m - 1, d); };
const pretty = t => dayOf(t).toLocaleDateString('en-US', DATE);
const until = t => Math.round((dayOf(t) - today) / 864e5);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function facts(r) {
  const E = Object.hasOwn(EARN, r.t) ? EARN[r.t] : null, k = known[r.t], side = num(r.sh) < 0 ? -1 : 1, moves = E ? E.m.map(x => x[1]) : [];
  let date = r.ed || E?.n || '', days = date ? until(date) : null, due = false;
  if (days !== null && days < 0) { if (!r.ed && days >= -14) { due = true; days = 3; } else { date = ''; days = null; } }
  const typical = moves.length ? mean(moves.map(Math.abs)) : null, worst = moves.length ? Math.max(0, ...moves.map(m => -side * m)) : null;
  const against = moves.filter(m => side * m < 0).length, vol = k ? k[3] : 40;
  const gain = num(r.c) > 0 && num(r.p) > 0 ? side * (num(r.p) / num(r.c) - 1) : null;
  return { E, side, moves, date, days, due, own: !!r.ed, typical, jump: typical ?? vol / 16 * 2.5, worst, against, vol, gain, gain$: gain === null ? null : side * (num(r.p) - num(r.c)) * Math.abs(num(r.sh)), trend: k?.[4], run: k?.[5] };
}
// Each position's share of the portfolio's risk, from today to the first monthly expiration at least 5 weeks away. Every position uses the same window.
const RISK_EXP = exps.find(e => e.days >= 35) || exps[exps.length - 1], valid = () => rows.filter(r => r.t && num(r.sh) && num(r.p) > 0);
function measure() {
  const v = valid(), F = v.map(facts), names = new Set(v.map(r => r.t)).size, gross = v.reduce((a, r) => a + Math.abs(num(r.sh) * num(r.p)), 0) || 1;
  const K = Hedge.risk(v.map((r, i) => ({ t: r.t, value: num(r.sh) * num(r.p), beta: num(r.b), vol: F[i].vol, jump: F[i].days !== null && F[i].days < RISK_EXP.days ? 1.25 * F[i].jump : 0 })), RISK_EXP.days, known.SPY[3]);
  const high = Math.min(20, 200 / names), list = v.map((r, i) => {
    const share = 100 * K.shares[i], n = Math.round(share);
    return { r, s: { ...F[i], share, high, even: 100 / names, names, size: Math.abs(num(r.sh) * num(r.p)) / gross, few: Math.abs(num(r.sh)) < 100, level: n < 0 ? 'Offsets risk' : n >= high ? 'High priority' : n >= 100 / names ? 'Medium priority' : 'Low priority' } };
  }).sort((a, b) => b.s.share - a.s.share);
  list.forEach((x, i) => x.s.place = i + 1);
  return { list, gross, loss: 1.645 * K.sd };
}
const ranked = () => measure().list, scoreOf = h => ranked().find(x => x.r === h).s;
const share$ = x => x < 0 && Math.round(x) < 0 ? `−${Math.abs(Math.round(x))}%` : x < .5 ? 'Under 1%' : `${Math.round(x)}%`;
const expNow = () => exps.find(x => x.label === $('i-exp').value) || exps[0];
const earningsInside = f => f.days !== null && f.days < expNow().days;
function pickExpiry() { // first monthly expiration at least a week after the expected report
  const f = single() ? facts(holding()) : null, want = f && f.days !== null && f.days < 120 ? Math.max(f.days + 7, 21) : 35;
  const c = chainFor(underlying()), have = c ? exps.filter(e => c.exp[e.iso]) : [], from = have.length ? have : exps; // dates in your quote file come first
  $('i-exp').value = (from.find(e => e.days >= want) || from[from.length - 1]).label;
}
// Real option quotes loaded from a file. They stay in this browser and are used for a few days, while the stock price still matches them.
const QUOTE_DAYS = 5, chainFor = u => Object.hasOwn(chains, u) && -until(chains[u].on) <= QUOTE_DAYS ? chains[u] : null;
const priceFits = c => Math.abs(num($('i-s').value) / c.last - 1) < .02;
const chainAt = e => { const c = chainFor(underlying()); return c && priceFits(c) ? c.exp[e.iso] || null : null; };
const marketVol = e => { const chain = chainAt(e), v = chain && Hedge.atmVol({ chain, S: num($('i-s').value), days: e.days, r: num($('i-r').value) / 100, q: num($('i-q').value) / 100 }); return v ? Math.round(v * 1000) / 10 : null; };
function setVol() { // ordinary days plus one earnings-sized day when a report falls before expiration
  if (!ivSet) $('i-iv').value = marketVol(expNow()) ?? volFor(expNow().days);
}
function volFor(T) {
  const k = known[underlying()], base = k ? k[3] : 40;
  if (!single()) return base;
  const f = facts(holding()), jump = f.days !== null && f.days < T ? 1.25 * f.jump : 0;
  return Math.round(Math.sqrt((base * base * (T - (jump ? 1 : 0)) / 365 + jump * jump) / (T / 365)));
}
const mine = () => single() ? holding() : plan; // where choices about this position are kept
const setDiv = () => { $('i-q').value = known[underlying()]?.[6] ?? 0; };
function fillUnderlying() {
  const one = single(), [a, b] = lims[one ? 'one' : 'all'];
  $('i-s').value = chainFor(underlying())?.last ?? (one ? num(holding().p) : known[underlying()][1]);
  $('i-limit').value = a; $('i-budget').value = b;
  setDiv(); ivSet = false; quotes = {}; pick = null; pickExpiry(); setVol(); setDrop();
}
function setLimits() { // a volatile stock needs a wider limit and a bigger premium, unless you set your own
  if (!single()) return;
  const T = expNow().days / 365;
  if (!lims.one[0]) $('i-limit').value = Math.max(4, Math.ceil(num($('i-drop').value) * .6));
  if (!lims.one[1]) $('i-budget').value = Math.max(2, Math.ceil(num($('i-iv').value) * .4 * Math.sqrt(T) * .9 * 2) / 2);
}
function setDrop() { suggestDrop(); setLimits(); }
function suggestDrop() {
  if (dropSet) return;
  if (!single()) return void ($('i-drop').value = DROPS[checks()]);
  const f = facts(holding()), sd = f.vol * Math.sqrt(expNow().days / 365);
  $('i-drop').value = Math.min(60, Math.max(5, Math.ceil(Math.max(sd, earningsInside(f) ? Math.max(f.worst, 1.5 * f.jump) : 0))));
}
// If no option cuts the loss by at least a tenth (often a position well under 100 shares), selling some is the honest answer
const suggest = () => R.none.ok ? R.none : !R.best.meets && R.best.worst > .9 * R.none.worst ? R.trim : R.best;
// What you can pick from: hedges, calls to write, or calls to buy. On a short position, bought calls are the hedge.
const callList = () => mode === 'collar' ? R.options.filter(o => o.family === 'collar').filter((o, i) => i < 6 || o.id === pick) : mode === 'write' ? R.calls.filter(o => o.family === 'write') : mode === 'long' ? (R.side > 0 ? R.calls.filter(o => o.family !== 'write') : R.options.filter(o => o.family === 'buy')) : [];
const choices = () => callList().length ? callList() : [R.none, R.trim, ...R.options];
const sel = () => { const c = callList(); return choices().find(x => x.id === pick) || c[mode === 'write' ? Math.min(2, c.length - 1) : 0] || suggest(); };
// The range of moves that worst covers, so no label calls it the most you could lose
const tested = () => `${R.side > 0 ? '−' : '+'}${Math.round(C.drop * 100)}%`;
// Where one choice finishes ahead of another at expiration, as prices of the underlying
function ahead(o, other, u) {
  const p = x => '$' + (C.S * (1 + x * C.betaU)).toFixed(2), out = []; let from = null;
  for (let i = -600; i <= 601; i++) { const x = i / 1000, on = i <= 600 && o.pl(x) > other.pl(x) + 1; if (on && from === null) from = x; if (!on && from !== null) { const to = x - .001; out.push(from <= -.6 && to >= .6 ? 'at any price' : from <= -.6 ? `below ${p(to)}` : to >= .6 ? `above ${p(from)}` : `between ${p(from)} and ${p(to)}`); from = null; } }
  return out.length ? `${u} finishes ${out.join(' or ')}` : '';
}
const onCalls = o => ['write', 'long', 'swap'].includes(o.family);
const name = o => {
  if (o.family === 'none') return 'No hedge';
  if (o.family === 'trim') return `${R.side > 0 ? 'Sell' : 'Close'} ${Math.round(o.share * 100)}% of ${single() ? 'the position' : 'every holding'}`;
  const [a, b] = o.legs, t = R.main;
  if (o.family === 'write') return `Write ${a.k} calls`;
  if (o.family === 'long') return `Buy ${a.k} calls`;
  if (o.family === 'swap') return `Sell shares, buy ${a.k} calls`;
  return o.family === 'buy' ? `Buy ${a.k} ${t}` : o.family === 'spread' ? `Buy ${a.k} ${t}, sell ${b.k} ${t}` : `Buy ${a.k} ${a.type}, write ${b.k} ${b.type}`;
};

function render() {
  const vals = rows.map(r => num(r.sh) * num(r.p));
  rows.forEach((r, i) => { const e = $('v' + i); if (e) e.textContent = usd(vals[i]); });
  const gross = vals.reduce((a, v) => a + Math.abs(v), 0), beta$ = vals.reduce((a, v, i) => a + v * num(rows[i].b), 0);
  $('total').textContent = !gross ? '' : `Market value ${usd(gross)}. Beta-adjusted exposure ${usd(Math.abs(beta$))} ${beta$ < 0 ? 'short' : 'long'} in SPY.`;
  $('samplenote').textContent = sample ? 'These are sample holdings. Upload or enter your own.' : '';
  const one = single(), h = holding(), u = underlying(), F = one ? scoreOf(h) : null;
  drawPositions();
  for (const id of ['case', 'news']) $(id).hidden = !one;
  const at = one && chainFor(u) ? num($('i-s').value) : num(h?.p), value = one ? Math.abs(num(h.sh) * at) : gross, exposure = one ? num(h.sh) * at : beta$, mv = marketVol(expNow());
  $('l-with').hidden = one;
  $('undlabel').textContent = u + ' price, $';
  $('droplabel').textContent = `${one ? u : 'Market'} ${exposure < 0 ? 'rise' : 'decline'} to hedge, %`;
  const inside = one && earningsInside(F);
  $('ivnote').textContent = (ivSet ? 'Volatility is your own number. ' : mv ? `Volatility is what the ${u} quotes you loaded imply at today’s price. ` : one ? (known[u] ? `Volatility combines ${u}’s actual movement over the last 3 months without earnings days (${F.vol}%)${inside ? ` and one earnings day of ${F.typical === null ? 'a guessed' : 'its usual'} size (${F.jump.toFixed(1)}%)` : ''}. ` : 'I have no data for this ticker, so volatility is a 40% placeholder. ') : `${u} volatility is estimated from the ${u === 'SPY' ? 'VIX' : 'VXN'}, ${PRICES_ASOF}. `)
    + (ivSet || mv ? '' : 'Replace it with the at-the-money figure from your broker. ')
    + (dropSet ? 'The move to survive is your own number.' : one ? `The suggested ${F.side > 0 ? 'drop' : 'rise'} is ${inside ? 'the largest of its worst recent earnings reaction, 1.5 times its usual one, and a normal swing up to expiration. In my test, 12% of reports were worse than the worst of the previous 8' : 'a normal swing up to expiration. About 1 in 6 periods would be worse'}.` : `The suggested drop is about the worst 1 in 20 two-month market moves when ${checks()} of the 3 market checks are on.`);
  const n = checks();
  $('freq').innerHTML = FREQ.map((f, i) => `<div class="${i === n ? 'on' : ''}"><span>${plural(i, 'check')}</span><span><i style="width:${f / 19 * 100}%"></i></span><span>${f}%</span></div>`).join('');

  const S = num($('i-s').value), atm = num($('i-iv').value) / 100, drop = num($('i-drop').value) / 100;
  const ready = Math.abs(exposure) > 0 && S > 0 && atm > 0 && drop > 0;
  for (const id of ['plan', 'suggest', 'ranking', 'decision', 'outcomes', 'limits']) $(id).hidden = !ready;
  for (const x of [$('terms'), $('px'), document.querySelector('.plot')]) x.hidden = !ready;
  if (!ready) {
    const need = rows.filter(r => r.t && num(r.sh) && !(num(r.p) > 0)).map(r => r.t);
    R = null; $('case').hidden = $('news').hidden = true; $('kind').textContent = need.length ? 'Price needed' : 'No holdings yet'; $('verdict').textContent = need.length ? `Add a price for ${need.slice(0, 3).join(', ')}` : 'Add your holdings to start';
    $('why').textContent = need.length ? 'I don’t have a closing price for every ticker. Enter it in the Price column of your holdings and the analysis will load.' : 'Upload a file, or enter each ticker with its shares and purchase price. Volatility, price and the move to hedge must all be above zero.';
    $('figures').innerHTML = $('warnings').innerHTML = $('chart').innerHTML = $('points').innerHTML = $('chips').innerHTML = $('now').textContent = $('charttitle').textContent = '';
    return save();
  }
  const e = exps.find(x => x.label === $('i-exp').value) || exps[0];
  C = { exposure, S, atm, days: e.days, single: one, r: num($('i-r').value) / 100, drop, betaU: one ? 1 : known[u][2], limit: value * num($('i-limit').value) / 100, budget: value * num($('i-budget').value) / 100, allow: $('i-allow').value, quotes, chain: chainAt(e), q: num($('i-q').value) / 100, flat: $('i-skew').value === 'flat', wk: num(mine().wk), wn: num(mine().wn), held: rows.filter(r => r.t === u).reduce((t, r) => t + num(r.sh), 0) };
  R = Hedge.solve(C);
  const best = suggest(), o = sel(), isBest = o === best, calls = onCalls(o), sold = 100 * o.n;
  if (isBest) pick = null;
  const who = one ? 'the ' + u + ' position' : 'the portfolio', move = R.side > 0 ? 'falls' : 'rises';
  const opt = o.legs.length > 0;
  $('kind').textContent = (one ? `${share$(F.share)} of portfolio risk, ${F.level.toLowerCase()}. ` : '') + (calls ? (o.family === 'write' ? 'Covered call' : 'Purchased calls') : mode === 'collar' && o.family === 'collar' ? (isBest ? 'Collar, my suggested option hedge' : 'Collar') : !isBest ? 'Your selection' : best === R.none ? 'No option hedge needed' : best === R.trim ? 'Options don’t suit this position' : best.ok ? 'My suggested option hedge' : 'No hedge meets every limit. This is the closest');
  $('verdict').textContent = o.family === 'write' ? `Write ${o.n} ${u} ${o.legs[0].k} call${o.n > 1 ? 's' : ''}` : o.family === 'swap' ? `Sell ${one ? `${sold} ${u} shares` : `${Math.round(o.share * 100)}% of every holding`} and buy ${o.n} ${u} ${o.legs[0].k} call${o.n > 1 ? 's' : ''}` : o === R.none ? 'Leave the position unhedged' : opt ? `Buy ${o.n} ${u} ${o.legs[0].k} ${o.legs[0].type}${o.n > 1 ? 's' : ''}` + (o.legs[1] ? ` and ${o.family === 'collar' ? 'write' : 'sell'} ${o.n} ${o.legs[1].k} ${o.legs[1].type}${o.n > 1 ? 's' : ''}` : '') : name(o);
  $('terms').textContent = !opt ? '' : `${e.label} expiration, $${Math.abs(o.premium / sold).toFixed(2)} a share ${o.premium < 0 ? 'received' : 'paid'} after costs.${one ? ` Covers ${sold.toLocaleString('en-US')} of ${Math.abs(num(h.sh)).toLocaleString('en-US')} shares.` : ''}`; $('terms').hidden = !opt;
  const pct = Math.round(drop * 100), unh = -R.none.pl(-R.side * drop);
  const cover = o.n / R.full;
  $('why').textContent = o === R.none ? `If ${one ? u : 'the market'} ${move} ${pct}%, ${who} loses about ${usd(unh)}. ${R.none.ok ? `That is inside your ${usd(C.limit)} limit.` : `That is over your ${usd(C.limit)} limit.`}`
    : o.family === 'write' ? `You collect ${usd(-o.premium)} now. In return, ${one ? `you may have to sell ${sold.toLocaleString('en-US')} shares at $${o.legs[0].k}` : `you pay for any rise in ${u} past $${o.legs[0].k}`} if ${u} is above it on ${e.label}. If ${one ? u : 'the market'} falls ${pct}%, you still lose about ${usd(o.worst)}, against ${usd(unh)} without the calls.`
    : o.family === 'swap' ? `You take ${one ? `${sold} shares` : 'that money'} out of the market and keep the gains past $${o.legs[0].k} through the calls. If ${one ? u : 'the market'} falls ${pct}% by ${e.label}, you lose about ${usd(o.worst)} instead of ${usd(unh)}.`
    : calls ? `This adds to ${who}. You gain more if ${one ? u : 'the market'} rises past $${o.legs[0].k}. If it falls ${pct}% by ${e.label}, you lose about ${usd(o.worst)} instead of ${usd(unh)}, because the premium is lost too.`
    : opt ? `${who[0].toUpperCase() + who.slice(1)} loses money when ${one ? u : 'the market'} ${move}, so the natural hedge is ${R.main}s. If ${one ? u : 'the market'} ${move} ${pct}% by ${e.label}, ${o.worst < unh ? `this keeps the loss to about ${usd(o.worst)} instead of ${usd(unh)}` : `you could lose about ${usd(o.worst)}, against ${usd(unh)} with no hedge, because the premium costs more than it protects`}.`
    : `This reduces the position until a ${pct}% move stays within the ${usd(C.limit)} limit, without using options.`;
  const figs = [[(o.premium < 0 ? 'Premium received' : 'Premium paid') + (opt && !o.legs.every(l => l.real || l.quoted) ? ', estimated' : ''), usd(Math.abs(o.premium))], [o.cost < 0 ? 'Estimated gain on average' : 'Estimated cost on average', usd(Math.abs(o.cost))], [`Worst loss to ${tested()}`, usd(o.worst)]];
  if (one && F.gain$ !== null) figs.splice(1, 2, [F.gain$ < 0 ? 'Loss since purchase' : 'Gain since purchase', usd(Math.abs(F.gain$))], [F.gain$ - o.worst < 0 ? `Net loss at worst, to ${tested()}` : `Gain kept at worst, to ${tested()}`, usd(Math.abs(F.gain$ - o.worst))]);
  $('figures').innerHTML = figs.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  const w = [];
  if (opt) {
    if (!o.meets) w.push(`It misses your ${usd(C.limit)} loss limit by ${usd(o.worst - C.limit)}. Raise the limit, or hedge and sell some holdings too.`);
    if (!o.affordable) w.push(`The premium is over your ${usd(C.budget)} budget.`);
    if (cover > 1.15 && o.family !== 'long') w.push(`One contract covers more than ${who} holds, so this over-hedges. Selling some shares may fit better.`);
    for (const l of o.legs) { const x = l.real && C.chain[l.k], [b, a] = x ? l.type === 'call' ? x : x.slice(2) : []; if (x && a - b > .25 * (a + b) / 2 && a - b > .1) w.push(`The ${l.k} ${l.type} has a wide spread, $${b.toFixed(2)} bid and $${a.toFixed(2)} ask. Use a limit order between them.`); }
    if (o.family === 'spread') w.push(`Protection stops growing once ${u} passes ${o.legs[1].k}. Beyond that, losses resume.`);
    if (o.family === 'collar') w.push(`The written ${o.legs[1].type}s cap ${R.side > 0 ? 'gains' : 'gains from a fall'} past ${o.legs[1].k}. ${R.side > 0 ? (C.held >= 100 * o.n ? `The ${u} shares held cover them.` : `You don’t hold the ${100 * o.n} ${u} shares needed to cover them, so your broker may treat them as uncovered and ask for margin. For that reason I don’t suggest it here.`) : 'Your broker may ask for margin.' + (o.uncovered ? ' For that reason I don’t suggest it here.' : '')}`);
    if (o.family === 'write') {
      w.push(`Writing calls is not downside protection. The premium covers only the first ${(-o.premium / Math.abs(exposure) * 100).toFixed(1)}% of a fall in ${who}.`);
      w.push(one ? `The most ${sold.toLocaleString('en-US')} shares can add from here is about ${usd(sold * (o.legs[0].k - S) - o.premium)}, premium included. Anything past $${o.legs[0].k} goes to the buyer.` : `Unless you hold ${sold} ${u} shares, your broker will treat these calls as uncovered and may ask for margin or refuse them.`);
      if (one && num(h.c) > o.legs[0].k - o.premium / sold) w.push(`$${o.legs[0].k} plus the premium is less than the $${num(h.c)} you paid, so being called away would lock in a loss.`);
    }
    if (o.family === 'long') w.push(`Bought calls don’t protect shares you already own. ${R.covered ? 'To use calls as a hedge, look at selling shares and buying calls instead.' : 'A put or selling some shares does that.'}`);
    if (o.family === 'swap' && one) w.push('Selling shares can trigger tax unless your fund is exempt, and calls don’t pay dividends.');
    const col = isBest && o.family !== 'collar' && R.options.find(x => x.family === 'collar' && x.ok && !x.uncovered);
    if (col) { const now = o.premium - col.premium, avg = col.cost - o.cost; w.push(`I compared collars too. The closest one, ${name(col).replace('Buy', 'buy')}, ${Math.abs(now) < 25 ? 'costs about the same' : `costs ${usd(Math.abs(now))} ${now > 0 ? 'less' : 'more'}`} up front${now > 0 ? ', but' : ' and'} gives up gains past ${col.legs[1].k}. On average that makes it an estimated ${usd(avg)} more expensive.`); }
    if (o.family !== 'write' && o.family !== 'long' && R.trim.meets && R.trim.share) { const gap = o.cost - R.trim.cost; const win = ahead(o, R.trim, u); w.push(`Compare this with ${R.side > 0 ? 'selling' : 'closing'} ${Math.round(R.trim.share * 100)}% of ${one ? 'the position' : 'every holding'}, which also meets the limit and costs an estimated ${Math.abs(gap) < 25 ? 'similar amount' : usd(Math.abs(gap)) + (gap > 0 ? ' less' : ' more')} on average. ${win ? `The option hedge comes out ahead if ${win} on ${e.label}.` : 'The option hedge doesn’t come out ahead at any price I tested.'}`); }
  }
  $('warnings').innerHTML = w.map(x => `<li>${esc(x)}</li>`).join('');
  drawPrices(o, u, e);
  if (one) drawCase(F, o, u, e, unh); drawOutcomes(o, u, e, F);
  drawModes(); drawPlan(o, u); drawGrid(o, e); drawRank(o); drawChart(o, one ? u : 'market', best);
  const sum = `${o.legs.length ? `${o.premium < 0 ? 'Premium received' : 'Premium'} ${usd(Math.abs(o.premium))}, worst loss ${usd(o.worst)} in moves to ${tested()}` : `Worst loss ${usd(o.worst)} in moves to ${tested()}`}. ${o.ok ? 'Within your limits.' : !o.meets ? 'Exceeds your loss limit.' : 'Over your premium budget.'}`;
  $('now').textContent = sum; $('limnow').textContent = `${$('verdict').textContent}. ${sum}`; $('outname').textContent = $('verdict').textContent; drawDecision(o, u, e);
  drawAdvice(sel(), u);
  save();
}
const pc = (v, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + '%';
const when = f => f.days === null ? 'No earnings date' : f.due ? 'Earnings due about now' : `Earnings ${f.own ? '' : 'about '}${dayOf(f.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
function drawPositions() {
  const { list, gross, loss } = measure(), t = $('i-target').value;
  $('posnote').textContent = (sample ? 'This is a sample portfolio with illustrative purchase prices. Upload your own to replace it. ' : '') + (list.length ? 'Select a position to analyze it.' : '');
  $('posrisk').innerHTML = `I estimate about a 1 in 20 chance that this portfolio loses more than <b>${usd(loss)}</b>, or ${(100 * loss / gross).toFixed(1)}%, by ${RISK_EXP.label}. Here is where that risk comes from.`; $('posrisk').hidden = !list.length;
  $('pos').innerHTML = list.map(({ r, s }) => `<button type="button" class="${r.t === t ? 'on' : ''}" data-pos="${esc(r.t)}" aria-pressed="${r.t === t}"><b>${esc(r.t)}</b><span class="sc"><i style="width:${Math.max(0, Math.min(100, 100 * s.share / Math.max(list[0].s.share, 1)))}%"></i></span><strong>${share$(s.share).replace('Under ', '<')}</strong><span class="lab">${s.level}</span>
    <span class="fx"><span>${(s.size * 100).toFixed(0)}% of value${s.few ? ', under 100 shares' : ''}</span><span>${when(s)}</span><span>${s.typical === null ? 'No earnings history' : `Moves ${s.typical.toFixed(1)}% on earnings`}</span><span>${s.gain === null ? 'Add price paid' : `${s.gain < 0 ? 'Down' : 'Up'} ${Math.abs(s.gain * 100).toFixed(0)}% since purchase`}</span></span></button>`).join('')
    + (list.length > 1 ? `<button type="button" class="all${t === '*' ? ' on' : ''}" data-pos="*" aria-pressed="${t === '*'}"><b>Whole portfolio</b><span class="fx"><span>Hedge everything at once with SPY or QQQ options</span></span></button>` : '');
}
let CASE = { yes: [], no: [] };
// Reasons for and against writing or buying calls, which are different questions from whether to hedge
function callCase(f, o, u, e) {
  const yes = [], no = [], h = holding(), K = o.legs[0].k, n = 100 * o.n, per = o.premium / n, view = h.view || 'unsure', inside = earningsInside(f), far = (K / C.S - 1) * 100, held = num(h.sh);
  const report = `Earnings are expected ${f.due ? 'any day now' : (f.own ? 'on ' : 'around ') + pretty(f.date)}`;
  if (o.family === 'write') {
    yes.push(`You are paid ${usd(-o.premium)} now, ${(-o.premium / (n * C.S) * 100).toFixed(1)}% of what those ${n.toLocaleString('en-US')} shares are worth, and keep it whatever happens.`);
    if (far > .5) yes.push(`${u} can still rise ${far.toFixed(1)}% to $${K} before you give up any gain.`);
    if (f.gain > .1) yes.push(`You are up ${(f.gain * 100).toFixed(0)}% since purchase, so being called away at $${K} would still be a sale at a good profit.`);
    if (held > n) yes.push(`The calls cover ${n.toLocaleString('en-US')} of your ${held.toLocaleString('en-US')} shares, so the rest keep all of their upside.`);
    if (inside) yes.push('Option prices are higher ahead of earnings, so you are paid more for the same strike.');
    if ((ivSet || marketVol(e)) && known[u]) { const mv = volFor(expNow().days), iv = Math.round(C.atm * 100); if (iv - mv >= 2) yes.push(`Options are priced for ${iv}% volatility, and I estimate ${mv}% from how ${u} has moved. You’re paid for more movement than it has been making.`); else no.push(`Options are priced for ${iv}% volatility, ${mv - iv >= 2 ? `less than the ${mv}%` : `about the same as the ${mv}%`} I estimate from how ${u} has moved, so you aren’t paid extra for the risk.`); }
    no.push(`Below $${(C.S + per).toFixed(2)} you lose money from here, just as you would without the calls. Only the first ${(-per / C.S * 100).toFixed(1)}% of a fall is covered.`);
    if (view === 'bad') no.push('You expect negative news, and writing calls offers little protection. A put or a smaller position does more.');
    if (view === 'good') no.push(`You expect positive news, which is when you would give up the most above $${K}.`);
    if (inside && f.typical !== null) no.push(`${report}. ${u} usually moves ${f.typical.toFixed(1)}% on them, against the ${(-per / C.S * 100).toFixed(1)}% you collect.`);
    const v = Hedge.covered(C, o), tv = num(h.tv);
    if (tv) {
      if (v.sale > tv) yes.push(`If you’re called, you sell for $${v.sale.toFixed(2)} with the premium, ${((v.sale / tv - 1) * 100).toFixed(0)}% above the $${tv.toFixed(2)} you think it’s worth.`);
      else no.push(`Being called would sell your shares for $${v.sale.toFixed(2)} with the premium, under the $${tv.toFixed(2)} you think they’re worth.`);
      if (tv < C.S * 1.1) no.push(`You think it’s worth $${tv.toFixed(2)}, ${tv < C.S ? 'less than' : `only ${((tv / C.S - 1) * 100).toFixed(0)}% above`} today’s price, and there’s about a ${Math.round(v.chance * 100)}% chance this strike gets you out. Be ready to say why you wouldn’t sell some now or write a lower strike.`);
    } else no.push('You haven’t entered a valuation, so I can’t say whether this strike is a price you should be willing to sell at.');
    no.push('The buyer can take the shares early, most often just before a dividend. Selling them can trigger tax unless your fund is exempt.');
  } else {
    const swap = o.family === 'swap', be = K + per;
    if (swap) {
      yes.push(`On those ${n} shares, the most you can lose is the ${usd(o.premium)} premium, however far ${u} falls.`);
      if (f.gain > .1) yes.push(`It locks in the ${(f.gain * 100).toFixed(0)}% gain on ${n} shares, about ${usd(n * (C.S - num(h.c)))}.`);
      yes.push(`You still gain if ${u} rises past $${be.toFixed(2)}, and ${usd(n * C.S)} of cash is free until then.`);
      if (view === 'bad') yes.push('You expect negative news, and this takes most of your capital out of the position first.');
    } else {
      yes.push(`The calls can’t lose more than the ${usd(o.premium)} you pay for them.`);
      yes.push(`Past $${be.toFixed(2)} you gain on ${n} extra shares, without paying ${usd(n * C.S)} to buy them.`);
      if (view === 'good') yes.push('You expect positive news, which is what a purchased call needs.');
      if (view === 'bad') no.push('You expect negative news, and a purchased call is a position in the other direction.');
      no.push('This is not a hedge. If the stock falls, you lose on the shares and on the calls.');
      if (f.size >= .2) no.push(`${u} is already ${(f.size * 100).toFixed(0)}% of the portfolio, and this adds to it.`);
    }
    if (view === 'unsure') no.push('You have no clear view on the news yet, and a purchased call needs a rise to pay off.');
    no.push(`${u} has to finish above $${be.toFixed(2)}, a ${((be / C.S - 1) * 100).toFixed(1)}% rise, before the calls make money.`);
    if (inside) no.push(`${report}. The likely move is already in the price, and volatility usually drops right after the report.`);
    if (swap) no.push('Selling the shares can trigger tax unless your fund is exempt, and calls pay no dividends.');
  }
  return { yes, no };
}
function drawCase(f, o, u, e, unh) {
  const yes = [], no = [], h = holding(), long = f.side > 0, bad = long ? 'fell' : 'rose', opt = o.legs.length > 0, inside = earningsInside(f), view = h.view || 'unsure';
  if (f.names > 1) {
    const sh = share$(f.share), w = `${u} is ${(f.size * 100).toFixed(0)}% of the portfolio’s value`;
    if (f.share < -.5) no.push(`${u} already offsets risk in the rest of the portfolio. Hedging it could leave you with more risk, not less.`);
    else if (f.level !== 'Low priority') yes.push(`${w} and ${sh} of its risk${f.place === 1 ? ', the largest share of any position' : ''}.${Math.round(f.share) >= f.high ? ` That is over my ${Math.round(f.high)}% limit for one position.` : ''}`);
    else no.push(`${w} and only ${sh === 'Under 1%' ? 'under 1%' : sh} of its risk, so hedging it would do little for the whole portfolio.`);
  }
  if (f.gain > .1) yes.push(`There is a meaningful gain to protect: ${u} is ${long ? 'up' : 'down'} ${(Math.abs(num(h.p) / num(h.c) - 1) * 100).toFixed(0)}% since purchase, worth ${usd(f.gain$)}.`);
  else if (f.gain !== null) no.push(f.gain > 0 ? `There is little gain to protect so far, ${usd(f.gain$)}.` : `The position is losing ${usd(-f.gain$)}. A hedge would protect what is left, not a gain. The first question is whether you still want to hold it.`);
  else no.push('You haven’t entered what you paid, so I can’t tell whether there is a gain to protect.');
  if (f.days !== null && inside) yes.push(`Earnings are expected ${f.due ? 'any day now' : (f.own ? 'on ' : 'around ') + pretty(f.date)}, before this option expires on ${e.label}.`);
  else no.push(f.days === null ? (f.E || known[u] === undefined ? 'No upcoming earnings date is known. Enter it below if you have it.' : 'I have no earnings date for this holding. If it’s a fund, it doesn’t report earnings. If it’s a company, enter the date below.') : `Earnings, around ${pretty(f.date)}, come after this option expires, so it wouldn’t cover them.`);
  if (f.typical !== null) (f.typical >= 4 ? yes : no).push(f.typical >= 4 ? `Earnings move this stock: ${f.typical.toFixed(1)}% on average over the last ${f.moves.length} reports. The worst move against you was ${f.worst.toFixed(1)}%.` : `It usually moves only ${f.typical.toFixed(1)}% on earnings, so the earnings risk may be modest.`);
  if (f.moves.length >= 4) { if (f.against * 2 > f.moves.length) yes.push(`The stock ${bad} after ${f.against} of its last ${f.moves.length} reports.`); else no.push(f.against * 2 === f.moves.length ? `The stock ${bad} after ${f.against} of its last ${f.moves.length} reports, which is no clear pattern.` : `The stock ${bad} after only ${f.against} of its last ${f.moves.length} reports.`); }
  if (view === 'bad') yes.push('You expect negative news. Document your reasoning, because the model can’t supply it.');
  else no.push(view === 'good' ? 'You expect positive news. Firms accept more risk where their conviction is strongest, so a hedge works against your own view.' : 'You have no clear view on the news yet. Without one, a hedge is insurance that you pay for either way.');
  if (long && f.run >= 20) yes.push(`It is up ${f.run}% in 3 months. In my test, run-ups over 20% were followed by falls of more than 5% after 20% of reports, against 16% otherwise.`);
  if (long && f.trend < -3) yes.push(`It is ${-f.trend}% below its 200-day average, so the trend is already weak.`);
  if (opt) {
    const per = o.premium / (100 * o.n), be = o.legs[0].k - f.side * per;
    if (per > 0 && (!o.legs[1] || o.family === 'collar' || f.side * (be - o.legs[1].k) > 0)) no.push(`${u} has to finish ${long ? 'below' : 'above'} $${be.toFixed(2)}, a ${Math.abs((be / C.S - 1) * 100).toFixed(1)}% move, before the hedge makes money.`);
    if (o.premium > 0) no.push(`The premium is ${usd(o.premium)}${f.gain$ > 0 ? `, ${(o.premium / f.gain$ * 100).toFixed(0)}% of the gain so far` : ''}. If the stock holds up, most or all of it is gone.`);
    if (o.family === 'collar') {
      const [p, k] = o.legs, paid = p.price * 100 * o.n, got = k.price * 100 * o.n;
      yes.push(`Writing the ${k.k} ${k.type}s brings in ${usd(got)}, which pays for ${Math.round(got / paid * 100)}% of the ${usd(paid)} the ${p.type}s cost.`);
      if (long && f.gain > .1) yes.push(`It puts a floor and a ceiling on ${100 * o.n} shares, from $${p.k} to $${k.k}, which suits a gain you want to keep more than grow.`);
      no.push(`You give up any ${long ? 'rise past' : 'fall below'} $${k.k}, ${Math.abs((k.k / C.S - 1) * 100).toFixed(1)}% from here${view === 'good' ? ', and you expect good news' : ''}.`);
      if (long) no.push(`If ${u} is above $${k.k}, your shares can be called away, sometimes early before a dividend. Selling them can trigger tax unless your fund is exempt.`);
    }
    if (inside) no.push('Option sellers know about earnings too. The likely move is already in the price, and volatility usually drops right after the report.');
    if (R.trim.share && R.trim.meets && o.cost - R.trim.cost >= 25) no.push(`${name(R.trim).replace('Sell', 'Selling').replace('Close', 'Closing')} would also meet your loss limit, and costs an estimated ${usd(o.cost - R.trim.cost)} less on average.`);
  } else if (o.family === 'none' && R.none.ok) no.push(`A ${Math.round(C.drop * 100)}% move would cost ${usd(unh)}, which is already inside your loss limit.`);
  if (f.few) no.push('You hold fewer than 100 shares, so one contract covers more than you own.');
  CASE = onCalls(o) ? callCase(f, o, u, e) : { yes, no };
  const act = o.family === 'write' ? 'writing calls' : o.family === 'long' ? 'buying calls' : o.family === 'swap' ? 'replacing shares with calls' : 'hedging';
  $('t-for').textContent = 'The case for ' + act; $('t-against').textContent = 'The case against';
  $('for').innerHTML = (CASE.yes.length ? CASE.yes : ['The numbers don’t support a hedge right now.']).map(x => `<li>${esc(x)}</li>`).join(''); $('against').innerHTML = CASE.no.map(x => `<li>${esc(x)}</li>`).join('');
  // news panel
  $('n-view').value = view; if (document.activeElement !== $('n-date')) $('n-date').value = h.ed || (f.E && f.date) || '';
  $('datenote').textContent = f.own ? 'This is the date you entered.' : f.E ? `My estimate, from last year’s report for the same quarter${f.E.s ? `. The last report came ${f.E.s}` : ''}. In my test, 93% of these estimates were within a week of the real date. Check the company’s investor relations page and enter the confirmed date.` : 'I have no earnings filings for this holding. If it reports earnings, enter the date.';
  const ev = [...MACRO.map(([d, t]) => [d, t]), ...(f.date && !f.due ? [[f.date, `${u} earnings${f.own ? '' : ' (estimated)'}`]] : [])].filter(x => until(x[0]) >= 0 && until(x[0]) <= e.days).sort((a, b) => a[0] < b[0] ? -1 : 1);
  $('events').innerHTML = (f.due ? `<li><b>Any day now</b> ${esc(u)} earnings (estimated)</li>` : '') + ev.map(([d, t]) => `<li><b>${dayOf(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b> ${esc(t)}</li>`).join('') || '<li>Nothing I track falls before expiration.</li>';
  $('pasttitle').textContent = f.moves.length ? `How ${u} moved after its last ${f.moves.length} reports` : 'No past earnings reactions on file'; const top = Math.max(1, ...f.moves.map(Math.abs));
  $('past').innerHTML = f.E ? f.E.m.map(([d, m]) => `<div class="pm"><span>${dayOf(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</span><span class="ax"><i class="${m < 0 ? 'dn' : 'gn'}" style="width:${Math.abs(m) / top * 50}%"></i></span><span>${pc(m, 1)}</span></div>`).join('') : '';
  const H = window.HEADLINES && Object.hasOwn(HEADLINES, u) ? HEADLINES[u] : [];
  $('heads').innerHTML = H.map(([t, p, l, d]) => `<li><a href="${/^https:\/\//.test(l) ? esc(l) : '#news'}" target="_blank" rel="noopener">${esc(t)}</a><span class="note"> ${esc(p)}, ${pretty(d)}</span></li>`).join('') || '<li>No recent headlines found.</li>';
}
function drawOutcomes(o, u, e, f) {
  const inside = f && earningsInside(f), left = inside ? Math.max(1, e.days - f.days - 1) : Math.round(e.days / 2), base = f && !ivSet ? f.vol / 100 : inside ? Math.sqrt(Math.max(.05 ** 2, (C.atm ** 2 * e.days / 365 - (1.25 * f.jump / 100) ** 2) / (e.days / 365))) : C.atm, vol = inside ? base : C.atm;
  const d = C.drop, s = R.side, day = inside ? 'the day after earnings' : 'halfway to expiration';
  const cases = inside ? [[-s * d, 'Tested move'], [-s * f.jump / 100, 'Typical adverse move'], [0, 'No change'], [s * f.jump / 100, 'Typical favorable move']] : [[-s * d, 'Tested move'], [-s * d / 2, 'Half the tested move'], [0, 'No change'], [s * d / 2, 'Half move in your favor']];
  $('outtitle').textContent = `Projected outcome ${day}`; $('outprice').textContent = u + ' price';
  $('outnote').textContent = `Black-Scholes values with ${left} days left${inside ? `, after volatility drops from ${Math.round(C.atm * 100)}% to ${Math.round(vol * 100)}% once the report is out` : ''}. The expiration figure holds the same stock price until then.`;
  $('out').innerHTML = cases.map(([x, n]) => { const a = Hedge.mark(C, o, x, left, vol), b = Hedge.mark(C, o, x, 0, vol); return `<tr><td><b>${n}</b> (${pc(x * 100 * C.betaU, 1)})</td><td>$${a.price.toFixed(2)}</td><td>${usd(a.stock)}</td><td>${usd(a.hedge)}</td><td><b>${usd(a.net)}</b></td><td>${usd(b.net)}</td></tr>`; }).join('');
  $('outhedge').textContent = onCalls(o) ? 'Calls' + (o.share ? ' and sale' : '') : 'Hedge';
  $('called').hidden = !(f && o.family === 'write');
  if (f && o.family === 'write') {
    const v = Hedge.covered(C, o), h = holding(), sh = Math.abs(num(h.sh)), cost = num(h.c), tot = valid().reduce((a, r) => a + Math.abs(num(r.sh) * num(r.p)), 0), rest = (sh - v.sh) * C.S, g = p => { const t = v.sh * (p - cost) + v.premium; return cost ? `, which leaves you ${t < 0 ? 'down' : 'up'} ${usd(Math.abs(t))} on what you paid` : ''; };
    $('ifcalled').innerHTML = [`You sell ${v.sh.toLocaleString('en-US')} shares for ${usd(v.sh * v.K)} and keep the ${usd(v.premium)} premium${g(v.K)}.`, `${sh > v.sh ? `${(sh - v.sh).toLocaleString('en-US')} shares are left` : 'You have no shares left'}, so ${u} goes from ${(sh * C.S / tot * 100).toFixed(1)}% to ${(rest / tot * 100).toFixed(1)}% of your portfolio at today’s prices.`, 'Have a plan for the proceeds.'].map(x => `<li>${esc(x)}</li>`).join('');
    $('ifnot').innerHTML = [`You keep every share and the ${usd(v.premium)}.`, `If ${u} is still at $${C.S.toFixed(2)}, you’re ahead by ${usd(v.premium)} from here${g(C.S)}.`, `Below $${v.breakeven.toFixed(2)} you’re worse off than today. At ${pc(-C.drop * 100)}, those ${v.sh.toLocaleString('en-US')} shares lose ${usd(v.sh * C.S * C.drop - v.premium)} after the premium.`, 'You can buy the calls back early or roll them to a later date. Set the conditions for that in advance.'].map(x => `<li>${esc(x)}</li>`).join('');
  }
  $('greeks').hidden = !o.legs.length; if (!o.legs.length) return void ($('greeks').innerHTML = '');
  const g = Hedge.greeks(C, o), l = o.legs[0];
  $('greeks').innerHTML = [['Delta', `${g.delta < 0 ? '−' : '+'}${Math.abs(g.delta).toFixed(0)} shares`, `Acts like ${g.delta < 0 ? 'selling' : 'buying'} ${Math.abs(g.delta).toFixed(0)} shares of ${u} today`], ['Theta', `${usd(g.theta)} a day`, 'Change in value from one day passing'], ['Vega', `${usd(g.vega)} a point`, 'Change if implied volatility rises 1 point'], [l.q < 0 ? `Chance of finishing past ${l.k}` : `Chance the ${l.k} ${l.type} pays`, `${Math.round(g.itm * 100)}%`, l.q < 0 ? 'Chance the calls you wrote are exercised, as the option price implies' : 'Chance it ends in the money, as the option price implies']].map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}</dd><dd class="sub">${c}</dd></div>`).join('');
}
// What each case makes or loses if the student's scenario happens
const side$ = v => (v > 0.5 ? '+' : '') + usd(v);
const viewOf = k => k === '0' ? 'unsure' : (k[0] === 'd') === (R.side > 0) ? 'bad' : 'good';
function scenarios(u) {
  const d = C.drop, one = single(), h = mine(), s = [['dd', 'Sharp decline', -d], ['d', 'Modest decline', -d / 2], ['0', 'Flat', 0], ['u', 'Modest gain', d / 2], ['uu', 'Strong gain', d]].map(([k, n, x]) => ({ k, n, x }));
  if (one && num(h.tv) > 0) s.push({ k: 'tv', n: 'Reaches my valuation', x: num(h.tv) / C.S - 1 });
  return s;
}
const scenario = () => { const h = mine(), v = single() ? h.view : null, long = R.side > 0; return h.scn || (v === 'bad' ? (long ? 'dd' : 'uu') : v === 'good' ? (long ? 'u' : 'd') : ''); };
function cases() {
  const f = (list, fam) => list.find(o => o.family === fam && !o.uncovered), w = R.calls.filter(o => o.family === 'write'), picked = sel();
  const at = (fam, label, m, o) => { const x = picked.family === fam ? picked : o; return x && { o: x, label, m }; };
  return [at('none', 'No hedge', 'hedge', R.none), at('buy', `Buy ${R.main}s`, 'hedge', f(R.options, 'buy')), at('spread', `${R.main === 'put' ? 'Put' : 'Call'} spread`, 'hedge', f(R.options, 'spread')), at('collar', 'Collar', 'collar', f(R.options, 'collar')),
    at('write', 'Write calls', 'write', w.find(o => o.legs[0].k === C.wk) || w[Math.min(2, w.length - 1)]), at('long', 'Buy calls, keep shares', 'long', f(R.calls, 'long')), at('swap', 'Replace shares with calls', 'long', R.calls.find(o => o.family === 'swap')), R.trim.share && at('trim', R.side > 0 ? 'Trim the position' : 'Reduce the short', 'hedge', R.trim)].filter(Boolean);
}
// Bought calls on top of the shares add risk, so they always sit last
const planState = u => { const S = scenarios(u), k = scenario(), now = S.find(s => s.k === k), list = cases().map(c => ({ ...c, v: S.map(s => c.o.pl(Math.max(-1, s.x))) })); if (now) { const i = S.indexOf(now); list.sort((a, b) => (a.o.family === 'long') - (b.o.family === 'long') || b.v[i] - a.v[i]); } return { S, now, list }; };
function drawPlan(o, u) {
  const one = single(), { S, now, list } = planState(u), at = s => (C.S * (1 + s.x * C.betaU)).toFixed(2);
  $('plantitle').textContent = `What’s your outlook for ${one ? u : 'the market'}?`;
  $('scn').innerHTML = S.map(s => `<button type="button" data-scn="${s.k}" class="${s === now ? 'on' : ''}" aria-pressed="${s === now}"><b>${s.n}</b><small>${s.x ? pc(s.x * 100, Math.abs(s.x) < .1 ? 1 : 0) + ', ' : ''}$${at(s)}</small></button>`).join('');
  $('l-tv').hidden = !one; if (one && document.activeElement !== $('i-tv')) $('i-tv').value = mine().tv ?? '';
  const i = S.indexOf(now), b = list[0], bad = b && Math.min(...b.v), none = list.find(c => c.o === R.none);
  $('planread').textContent = !now ? 'Choose the scenario you expect by expiration and I’ll rank each strategy for it.' : `${b.o === R.none ? 'In this scenario, staying unhedged beats every hedge here' : `In this scenario, “${b.label}” performs best, ${usd(b.v[i] - none.v[i])} better than no hedge`}. Its weakest result across the table is ${side$(bad)}. ${!b.o.ok && !b.o.meets ? 'It also exceeds your loss limit, so review the full row before choosing it.' : 'Compare the other scenarios before you decide.'}`;
  $('plantable').innerHTML = `<table><thead><tr><th>Strategy</th>${S.map(s => `<th class="${s === now ? 'hot' : ''}">${s.n}<br>$${at(s)}</th>`).join('')}</tr></thead><tbody>${list.map(c => `<tr class="${c.o === o ? 'sel' : ''}"><td><button type="button" data-case="${esc(c.o.id)}" data-m="${c.m}"><b>${c.label}</b>${c.o.legs.length || c.o.share ? `<small>${esc(name(c.o))}</small>` : ''}<small>${c.o.family === 'long' ? 'Not a hedge, adds exposure' : c.o.meets ? c.o.affordable ? 'Within your limits' : 'Over your premium budget' : 'Exceeds your loss limit'}</small></button></td>${c.v.map((v, j) => `<td class="${S[j] === now ? 'hot' : ''}">${side$(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const hot = $('plantable').querySelector('.hot'); if (hot) $('plantable').scrollLeft = hot.offsetLeft - $('plantable').querySelector('th').offsetWidth - 8; // on a phone, bring the chosen column into view
}
// Strikes and expirations side by side, for calls you write
function drawGrid(o, e) {
  if (mode !== 'write' || o.family !== 'write') return void ($('grid').innerHTML = '');
  const i = Math.max(0, Math.min(exps.indexOf(e), exps.length - 3)), tv = single() ? num(mine().tv) : 0;
  $('grid').innerHTML = exps.slice(i, i + 3).map(x => {
    const c = { ...C, days: x.days, chain: chainAt(x), atm: ivSet || x === e ? C.atm : (marketVol(x) ?? volFor(x.days)) / 100, quotes: x === e ? quotes : {} }, list = Hedge.solve(c).calls.filter(k => k.family === 'write');
    return `<tr class="date"><th colspan="7">${x.label}, ${x.days} days${chainFor(underlying()) ? c.chain ? ', real quotes' : ', model prices' : ''}</th></tr>` + list.map(k => { const v = Hedge.covered(c, k), on = x === e && v.K === o.legs[0].k;
      return `<tr class="${on ? 'sel' : ''}"><td><button type="button" data-gk="${v.K}" data-ge="${x.label}" aria-pressed="${on}">$${v.K}</button></td><td>${usd(v.premium)}</td><td>${(v.cushion * 100).toFixed(1)}%</td><td>$${v.breakeven.toFixed(2)}</td><td>$${v.sale.toFixed(2)}${tv ? `<small>${pc((v.sale / tv - 1) * 100)} vs your value</small>` : ''}</td><td>${usd(v.max)}</td><td>${Math.round(v.chance * 100)}%</td></tr>`; }).join('');
  }).join('');
}
function drawModes() {
  for (const b of $('modes').children) { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-pressed', b.dataset.mode === mode); }
  const h = holding(), need = mode === 'collar' ? 'Each collar needs' : 'Each call you write needs';
  const why = mode === 'hedge' || callList().length ? '' : R.real && mode !== 'long' && R.backed && $('i-allow').value !== 'buy' ? 'Your quote file has no usable strikes for this. Download it again with Options Range set to All. Showing the best hedge instead.' : R.side < 0 && mode === 'write' ? 'Writing calls isn’t shown for a short position, because both lose when the price rises. Showing the hedge instead.' : R.side > 0 && single() && !R.covered ? `${need} 100 shares behind it, and you hold ${num(h?.sh)}. Showing the best hedge instead.` : R.side > 0 && !R.backed && $('i-allow').value === 'fund' ? `Your rules only allow written calls with shares behind them, and you don’t hold 100 ${underlying()} shares. Pick a single position to write calls on it. Showing the best hedge instead.` : `“${$('i-allow').selectedOptions[0].text}” is on under What the hedge must do, so ${mode === 'collar' ? 'collars' : 'written calls'} are off. Showing the best hedge instead.`;
  $('modenote').textContent = why || (mode === 'long' && R.side < 0 ? 'On a short position, bought calls are the hedge.' : mode === 'collar' && R.side < 0 ? 'On a short position, a collar is the other way round: buy a call and write a put.' : ''); $('modenote').hidden = !$('modenote').textContent;
  const m = why ? 'hedge' : mode;
  $('ranktitle').textContent = { hedge: 'Alternative hedges', collar: 'Collars to compare', write: 'Strikes and dates to compare', long: 'Call strategies to compare' }[m];
  $('ranknote').textContent = { collar: `${R.side > 0 ? 'Buy a put for the floor and write a call to help pay for it.' : 'Buy a call for the ceiling and write a put to help pay for it.'} Ranked by estimated cost, using the fewest contracts that keep the loss inside your limit.`, hedge: 'Ranked by estimated cost. Each row uses the fewest contracts that keep the loss inside your limit.', write: 'A lower strike pays more now and is more likely to take your shares. A later date pays more too, but ties the shares up for longer.', long: R.side < 0 ? 'Ranked by estimated cost, using the fewest contracts that keep the loss inside your limit.' : 'Bought calls use as many contracts as your premium budget allows, up to one per 100 shares, and at least one.' + (R.covered ? ' The rows that sell shares first use the fewest contracts that keep the loss inside your limit.' : '') }[m] + ' Select one to load it into the chart, outcomes and decision.';
  const w = m === 'write'; $('rankwarn').hidden = $('writein').hidden = !w; $('gridbox').hidden = !w; $('ranktable').hidden = w;
  if (w) { const o = sel(), max = R.backed; for (const [i, v] of [['w-k', o.legs[0].k], ['w-n', o.n]]) if (document.activeElement !== $(i)) $(i).value = v; $('w-n').max = max; $('w-max').textContent = `You can write up to ${max}, one for every 100 shares.${num($('w-n').value) > max ? ` Showing ${max}.` : ''}`; }
}
function drawRank(sel) {
  if (callList().length) return fillRank(choices(), choices(), sel, suggest());
  const show = R.options.filter((o, i) => i < 5 || o === sel);
  for (const f of ['buy', 'spread', 'collar']) { const o = R.options.find(x => x.family === f); if (o && !show.includes(o)) show.push(o); }
  const best = suggest(), chips = [best, ...[...show, R.trim, R.none].filter(o => o !== best)];
  fillRank(chips, [...show, R.trim, R.none], sel, best);
}
function fillRank(chips, list, sel, best) {
  $('chips').innerHTML = chips.map(o => `<button type="button" class="${o === sel ? 'on' : ''}" data-pick="${esc(o.id)}" aria-pressed="${o === sel}">${o === best ? '<small>Suggested</small>' : ''}${esc(name(o))}</button>`).join('');
  $('rank').innerHTML = list.map(o => `<tr class="${o === sel ? 'sel' : ''}${o.ok ? '' : ' no'}"><td><button type="button" data-pick="${esc(o.id)}" aria-pressed="${o === sel}">${esc(name(o))}</button></td><td>${o.n || '–'}</td><td>${o.premium < 0 ? usd(-o.premium) + ' in' : usd(o.premium)}</td><td>${o.cost < 0 ? usd(-o.cost) + ' gain' : usd(o.cost)}</td><td>${usd(o.worst)}</td><td>${o.ok ? 'Within limits' : !o.meets ? 'Exceeds loss limit' : 'Over budget'}</td></tr>`).join('');
}
let redraw = null;
function drawChart(o, what, best) {
  $('charttitle').textContent = `${name(o)}: gain or loss at expiration, by ${what} move`;
  redraw = () => {
    const box = $('chart'), W = box.clientWidth, H = 340; if (!W) return;
    const span = Math.min(0.9, Math.max(0.15, C.drop * 1.6)), lo = R.side > 0 ? -span : -span * .7, hi = R.side > 0 ? span * .7 : span;
    const xs = Array.from({ length: 121 }, (_, i) => lo + (hi - lo) * i / 120), un = xs.map(R.none.pl), hd = xs.map(o.pl), bs = o === best || best === R.none ? null : xs.map(best.pl);
    let mn = Math.min(...un, ...hd, ...(bs || []), -C.limit), mx = Math.max(...un, ...hd, ...(bs || [])); const pad = (mx - mn) * .08 || 1; mn -= pad; mx += pad;
    const L = 58, X = x => L + (x - lo) / (hi - lo) * (W - L - 10), Y = v => 12 + (mx - v) / (mx - mn) * (H - 46);
    const path = a => a.map((v, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    const raw = (mx - mn) / 5, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw), ticks = [];
    for (let v = Math.ceil(mn / st) * st; v <= mx; v += st) ticks.push(v);
    const kd = v => (v < 0 ? '−' : '') + '$' + (Math.abs(v) >= 1000 ? +(Math.abs(v) / 1000).toFixed(1) + 'k' : Math.abs(v));
    const xt = [lo, lo / 2, 0, hi / 2, hi], same = o === R.none, end = R.side > 0 ? 0 : 120, anc = R.side > 0 ? 'start' : 'end', off = R.side > 0 ? 4 : -4;
    const lx = X(-R.side * C.drop);
    box.innerHTML = `<svg role="img" aria-label="Line chart of gain or loss with and without the hedge" viewBox="0 0 ${W} ${H}">
      ${ticks.map(v => `<line x1="${L}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--rule)" stroke-width="${Math.abs(v) < 1e-6 ? 1.5 : .5}"/><text class="dim" x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${kd(Math.round(v))}</text>`).join('')}
      ${xt.map((x, i) => W < 420 && (R.side > 0 ? i === 3 : i === 1) ? '' : `<text class="dim" x="${X(x)}" y="${H - 8}" text-anchor="${i === 4 ? 'end' : 'middle'}">${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.round(Math.abs(x) * 100)}%</text>`).join('')}
      <line x1="${L}" x2="${W - 10}" y1="${Y(-C.limit)}" y2="${Y(-C.limit)}" stroke="var(--ink)" stroke-dasharray="5 4"/><text x="${R.side > 0 ? W - 12 : L + 6}" y="${Y(-C.limit) - 6}" text-anchor="${R.side > 0 ? 'end' : 'start'}">Loss limit ${kd(-Math.round(C.limit))}</text>
      <line x1="${lx}" x2="${lx}" y1="12" y2="${H - 34}" stroke="var(--soft)" stroke-width="1"/><text class="dim" x="${lx + off}" y="24" text-anchor="${anc}">Test: ${R.side > 0 ? '−' : '+'}${Math.round(C.drop * 100)}%</text>
      <path d="${path(un)}" fill="none" stroke="var(--alt)" stroke-width="2.5"/>${bs ? `<path d="${path(bs)}" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="3 4"/>` : ''}${same ? '' : `<path d="${path(hd)}" fill="none" stroke="var(--accent)" stroke-width="3"/>`}
      <g id="cur"></g></svg><div id="tip" hidden></div>`;
    const svg = box.firstElementChild, tip = $('tip'), cur = svg.querySelector('#cur');
    const at = ev => { const px = ev.clientX - svg.getBoundingClientRect().left, x = Math.min(hi, Math.max(lo, lo + (px - L) / (W - L - 10) * (hi - lo))), a = R.none.pl(x), b = o.pl(x);
      cur.innerHTML = `<line x1="${X(x)}" x2="${X(x)}" y1="12" y2="${H - 34}" stroke="var(--ink)"/><circle cx="${X(x)}" cy="${Y(a)}" r="5" fill="var(--alt)" stroke="var(--panel)" stroke-width="2"/><circle cx="${X(x)}" cy="${Y(b)}" r="5" fill="var(--accent)" stroke="var(--panel)" stroke-width="2"/>`;
      tip.hidden = false; tip.style.left = Math.min(W - 170, Math.max(0, X(x) + (X(x) > W / 2 ? -180 : 12))) + 'px'; tip.innerHTML = `Move ${(x * 100).toFixed(1)}%<br>No hedge ${usd(a)}${same ? '' : `<br>${onCalls(o) ? 'With calls' : 'With hedge'} ${usd(b)}`}`; };
    svg.onpointermove = svg.onpointerdown = at; svg.onpointerleave = () => { tip.hidden = true; cur.innerHTML = ''; };
  };
  redraw();
  const pts = R.side > 0 ? [-1.5, -1, -.5, 0, .5] : [-.5, 0, .5, 1, 1.5], sw = c => `<span style="display:inline-block;width:14px;height:4px;background:var(--${c});margin-right:6px;vertical-align:middle"></span>`;
  const f = v => { const p = Math.round(v * 1000) / 10; return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%'; }, k = v => Math.abs(v) < 50 ? '$0' : (v < 0 ? '−' : '') + '$' + (Math.abs(v) / 1000).toFixed(1) + 'k';
  const line = (l, c, p) => `<tr><td>${sw(c)}${l}</td>${pts.map(x => `<td>${k(p(Math.max(-1, x * C.drop)))}</td>`).join('')}</tr>`;
  $('points').innerHTML = `<table><thead><tr><th>Move</th>${pts.map(x => `<th>${f(Math.max(-1, x * C.drop))}</th>`).join('')}</tr></thead><tbody>${line('No hedge', 'alt', R.none.pl)}${o === R.none ? '' : line(o === R.trim ? 'After selling' : onCalls(o) ? 'With calls' : 'Hedged', 'accent', o.pl)}${o === best || best === R.none ? '' : line('Suggested', 'soft', best.pl)}</tbody></table>`;
}
let legSig = '';
const quoteTime = c => pretty(c.on) + (c.at ? ` at ${c.at} ET` : '');
const priceSource = o => o.legs.every(l => l.real) ? `real bid and ask, ${quoteTime(chains[underlying()])}` : o.legs.every(l => l.quoted) ? 'broker quotes' : o.legs.some(l => l.real || l.quoted) ? 'part real quotes, part model prices' : 'model prices';
function drawPrices(o, u, e) {
  const c = chainFor(u), old = !c && chains[u];
  $('px').className = R.real ? 'real' : '';
  $('px-now').innerHTML = R.real ? `<b>Real option prices.</b> ${esc(u)} quotes from ${quoteTime(c)}, with the stock at $${c.last.toFixed(2)}. You buy at the ask and sell at the bid.${o.legs.length && !o.legs.every(l => l.real || l.quoted) ? ' This strike has no quote in your file, so it uses a model price.' : ''}`
    : `<b>Model prices.</b> ${!c ? (old ? `Your ${esc(u)} quotes from ${quoteTime(old)} are out of date. Load a new file.` : `These are Black-Scholes estimates. Load real ${esc(u)} quotes before you pitch.`) : !priceFits(c) ? `The ${esc(u)} price you entered doesn’t match your quotes, which were taken at $${c.last.toFixed(2)}.` : c.exp[e.iso] ? 'Your quote file has no usable strikes near today’s price. Download it again with Options Range set to All.' : `Your quote file doesn’t include ${e.label}. Choose another expiration, or download it again with all expirations.`}`;
  $('px-t').textContent = u; $('px-t2').textContent = u; document.querySelector('#rank-loss').textContent = `Worst loss, to ${tested()}`;
  $('px-off').hidden = !chains[u];
}
async function readChains(files) {
  const said = [], ok = []; $('px-said').textContent = 'Reading…';
  for (const f of files) try {
    if (f.size > 2e7) throw Error('That file is too large for an option chain.');
    const c = Importer.chain(await f.text(), [...valid().map(r => r.t), ...Object.keys(known)], exps.map(e => e.iso));
    if (c.error) throw Error(c.error);
    if (!c.on || until(c.on) > 0) c.on = iso(new Date(Math.min(f.lastModified || Date.now(), Date.now())));
    if (-until(c.on) > QUOTE_DAYS) throw Error(`Those ${c.t} quotes are from ${pretty(c.on)}. Download a new file.`);
    c.last ??= num(rows.find(r => r.t === c.t)?.p) || known[c.t]?.[1]; if (!(c.last > 0)) throw Error(`That file has no ${c.t} share price, so I can’t use its quotes.`);
    chains[c.t] = c; ok.push(c.t);
  } catch (e) { said.push(`${f.name}: ${e.message || 'That file could not be read.'}`); }
  for (const t of Object.keys(chains).sort((a, b) => chains[a].on < chains[b].on ? -1 : 1).slice(0, -10)) if (!ok.includes(t)) delete chains[t]; // keep the browser's storage small
  if (ok.length && !ok.includes(underlying())) { // open the position the file belongs to
    const t = ok.find(x => valid().some(r => r.t === x)); if (t) $('i-target').value = t; else if (!single() && known[ok[0]] && ['SPY', 'QQQ'].includes(ok[0])) $('i-with').value = ok[0];
  }
  if (ok.length) { dropSet = false; legSig = ''; fillUnderlying(); render(); said.unshift(`Loaded real quotes for ${ok.join(', ')}.${ok.includes(underlying()) ? '' : ' Add that ticker to your portfolio to use them.'}`); }
  $('px-said').textContent = said.join(' ');
}
$('px-file').onchange = ev => { readChains([...ev.target.files]); ev.target.value = ''; };
$('px-off').onclick = () => { delete chains[underlying()]; legSig = ''; fillUnderlying(); render(); $('px-said').textContent = 'Quotes removed. Showing model prices.'; };
function drawDecision(o, u, e) {
  $('chosen').textContent = onCalls(o) ? `${$('verdict').textContent}, ${e.label}` : o.legs.length ? `${$('verdict').textContent}, ${e.label}` : name(o);
  const sig = u + e.label + o.id + (o.legs.map(l => l.real ? 1 : 0)) + (chains[u]?.on || '') + (chains[u]?.at || '');
  if (sig !== legSig) {
    legSig = sig;
    $('legs').innerHTML = o.legs.map((l, i) => `<label><span>${l.q > 0 ? 'Buy' : o.family === 'write' || o.family === 'collar' ? 'Write' : 'Sell'} ${l.k} ${l.type}, ${l.real ? `real ${l.q > 0 ? 'ask' : 'bid'}` : 'price'} per share</span><input id="q${i}" data-q="${l.type + l.k}" type="number" inputmode="decimal" min="0" step="0.01" value="${l.quoted ? l.price : ''}" placeholder="${l.price.toFixed(2)}"></label>`).join('');
  } else o.legs.forEach((l, i) => { if (!l.quoted) $('q' + i).placeholder = l.price.toFixed(2); });
}
// A copied decision is the student's own note, so it names the site instead of saying "my test"
const asNote = x => '- ' + x.replaceAll('In my test', 'In the Hedge Outlook test').replaceAll('so I can’t tell', 'so the site can’t tell').replaceAll('I have no', 'The site has no').replaceAll('so I can’t say', 'so the site can’t say');
const memo = () => {
  const s = [`${$('chosen').textContent}`, `Meets limits: ${sel().ok ? 'yes' : 'no'}. Loss limit ${usd(C.limit)}, move tested ${Math.round(C.drop * 100)}%.`,
    `${sel().premium < 0 ? 'Premium received' : 'Premium paid'} ${usd(Math.abs(sel().premium))}${sel().legs.length ? ` (${priceSource(sel())})` : ''}. Worst loss in moves to ${tested()}: ${usd(sel().worst)}, against ${usd(R.none.worst)} unhedged.`];
  { const { S, now } = planState(underlying()); if (now) s.push(`Scenario I expect: ${now.n.toLowerCase()}, to $${(C.S * (1 + now.x * C.betaU)).toFixed(2)} by ${expNow().label}. This position then makes or loses ${side$(sel().pl(Math.max(-1, now.x)))}, against ${side$(R.none.pl(Math.max(-1, now.x)))} with no hedge.`); }
  if (sel().family === 'write') { const v = Hedge.covered(C, sel()); s.push(`Breakeven $${v.breakeven.toFixed(2)}. Sale price if called $${v.sale.toFixed(2)} with the premium. Most it can make ${usd(v.max)}. Chance of being called ${Math.round(v.chance * 100)}%.`); }
  if (single()) { const h = holding(), f = scoreOf(h); s.splice(1, 0, `${share$(f.share)} of portfolio risk to ${RISK_EXP.label}, against ${(f.size * 100).toFixed(0)}% of its value (${f.level.toLowerCase()}). ${f.gain === null ? '' : `${f.gain < 0 ? 'Down' : 'Up'} ${Math.abs(f.gain * 100).toFixed(0)}% since purchase. `}${when(f)}.`); s.push('For:', ...CASE.yes.map(asNote), 'Against:', ...CASE.no.map(asNote)); }
  for (const [id, l] of [['d-why', 'Rationale'], ['d-news', 'Key dates'], ['d-exit', 'Exit conditions']]) if ($(id).value.trim()) s.push(`${l}: ${$(id).value.trim()}`);
  return s.join('\n');
};
function drawLog() {
  $('log').innerHTML = log.length ? `<h3>Saved decisions</h3>` + log.map((l, i) => `<article><p><strong>${esc(l.when)}</strong>\n${esc(l.text)}</p><button type="button" data-drop="${i}">Delete</button></article>`).join('') + `<p class="note">Saved in this browser only, and co-chairs and faculty can’t see it. Copy a decision to share it.</p>` : '';
}
const state = () => ({ day: PRICES_DAY, rows, sample, quotes, chains, pick, mode, plan, group, log, dropSet, ivSet, lims, v: 4, f: Object.fromEntries(FIELDS.map(i => [i, $(i).type === 'checkbox' ? $(i).checked : $(i).value])) });
function save() { if (KEY !== 'hedge-nosave') try { localStorage.setItem(KEY, JSON.stringify(state())); } catch {} }
function load(s) {
  if (!s || !Array.isArray(s.rows)) return false;
  ({ rows, sample, quotes = {}, chains = {}, pick = null, mode = 'hedge', plan = {}, group = null, log = [], dropSet = false, ivSet = false, lims = lims } = s); drawRows(); drawTargets();
  if (!(s.v >= 2)) delete s.f?.['i-limit'], delete s.f?.['i-budget'];
  if (s.f && ((!(s.v >= 3) && s.f['i-allow'] === 'spread') || (s.v === 3 && s.f['i-allow'] === 'collar'))) s.f['i-allow'] = 'fund'; // earlier defaults
  for (const i of FIELDS) if (s.f && i in s.f) { const e = $(i); if (e.type === 'checkbox') e.checked = s.f[i]; else { const old = e.value; e.value = s.f[i]; if (e.tagName === 'SELECT' && !e.value) e.value = old; } }
  if (s.f && !('i-q' in s.f)) setDiv();
  if (!(s.v >= 2)) openTop(); // saved before positions were ranked
  if (s.day !== PRICES_DAY) { // saved before the latest close: bring prices, volatility and market checks up to date
    for (const r of rows) { const k = known[r.t]; if (!k) continue; if (r.ap ?? !s.day) r.p = k[1]; if (r.ab ?? !s.day) r.b = k[2]; }
    log = log || []; setMarket(); drawRows(); fillUnderlying();
  }
  return true;
}
const touched = () => { if (group && !group.edited) { group.edited = true; drawGroup(); } }; // your own changes to a shared portfolio stay in this browser
const openTop = () => { $('i-target').value = ranked()[0]?.r.t || '*'; dropSet = false; lims.one = ['', '']; fillUnderlying(); };
const setRows = (r, isSample) => { say(''); touched(); dropSet = false; undo = { rows, sample }; $('b-undo').hidden = false; const same = r.length < rows.length && r.every(x => rows.includes(x)); rows = r; sample = isSample; drawRows(); drawTargets(); same ? fillUnderlying() : openTop(); render(); };

$('rows').addEventListener('input', ev => {
  const { i, f } = ev.target.dataset, r = rows[i]; sample = false; touched(); r[f] = f === 't' ? ev.target.value.trim().toUpperCase() : ev.target.value;
  if (f === 't' && known[r.t]) { r.p = known[r.t][1]; r.b = known[r.t][2]; $('p' + i).value = r.p; $('b' + i).value = r.b; r.ap = r.ab = 1; }
  else if (f === 't') r.ap = r.ab = 0; else if (f === 'p') r.ap = 0; else if (f === 'b') r.ab = 0;
  const was = $('i-target').value; drawTargets();
  if (was === '*' && valid().length === 1 && !single()) { $('i-target').value = valid()[0].t; dropSet = false; fillUnderlying(); }
  else if (was !== $('i-target').value || (single() && was === r.t && f === 'p')) fillUnderlying();
  render();
});
$('rows').addEventListener('click', ev => { const i = ev.target.dataset.del; if (i != null) setRows(rows.filter((_, j) => j != i), sample); });
$('b-add').onclick = () => { rows.push({ t: '', sh: '', c: '', p: '', b: 1 }); drawRows(); $('t' + (rows.length - 1)).focus(); save(); };
$('b-long').onclick = () => setRows(LONG(), true); $('b-short').onclick = () => setRows(SHORT(), true); $('b-clear').onclick = () => setRows([{ t: '', sh: '', c: '', p: '', b: 1 }], false);
$('b-undo').onclick = () => { if (undo) { touched(); ({ rows, sample } = undo); say(''); undo = null; $('b-undo').hidden = true; drawRows(); drawTargets(); openTop(); render(); } };
for (const id of ['k-200', 'k-50', 'k-vix']) $(id).addEventListener('change', () => { dropSet = false; setDrop(); render(); });
$('i-drop').addEventListener('input', () => { dropSet = $('i-drop').value !== ''; if (dropSet) setLimits(); });
for (const id of ['i-target', 'i-with']) $(id).addEventListener('change', () => { dropSet = false; fillUnderlying(); render(); });
$('i-exp').addEventListener('change', () => { quotes = {}; legSig = ''; setVol(); setDrop(); });
$('i-iv').addEventListener('input', () => { ivSet = $('i-iv').value !== ''; setDrop(); });
for (const [i, id] of ['i-limit', 'i-budget'].entries()) $(id).addEventListener('input', () => { lims[single() ? 'one' : 'all'][i] = $(id).value; });
$('pos').addEventListener('click', ev => { const b = ev.target.closest('[data-pos]'); if (!b) return; $('i-target').value = b.dataset.pos; dropSet = false; fillUnderlying(); render(); $('chips').scrollLeft = 0; jump('plan'); });
$('n-view').addEventListener('change', () => { const h = holding(); if (h) { h.view = $('n-view').value; delete h.scn; render(); } });
$('n-date').addEventListener('change', () => { const h = holding(), v = $('n-date').value; if (h) { h.ed = v && v !== EARN[h.t]?.n ? v : ''; dropSet = false; fillUnderlying(); render(); } });
for (const id of FIELDS) if (id[0] === 'i') $(id).addEventListener('input', render); else if (id[0] === 'd') $(id).addEventListener('input', save);
$('i-exp').addEventListener('change', render);
// Marks the section you're reading in the menu
if (window.IntersectionObserver) {
  const links = [...document.querySelectorAll('nav a')], io = new IntersectionObserver(es => { for (const x of es) if (x.isIntersecting) for (const a of links) if (a.hash === '#' + x.target.id) { links.forEach(l => l.removeAttribute('aria-current')); a.setAttribute('aria-current', 'true'); const n = a.parentElement; n.scrollLeft = a.offsetLeft - n.clientWidth / 2 + a.offsetWidth / 2; } }, { rootMargin: '-30% 0px -65%' });
  for (const a of links) { const s = document.getElementById(a.hash.slice(1)); if (s) io.observe(s); }
}
for (const a of document.querySelectorAll('a[href="#ranktest"]')) a.addEventListener('click', () => { $('ranktest').closest('details').open = true; });
const showChip = () => { const on = $('chips').querySelector('.on'); if (on) $('chips').scrollLeft = on.offsetLeft - 16; };
const jump = id => $(id).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
$('scn').addEventListener('click', ev => { const b = ev.target.closest('[data-scn]'); if (!b) return; const h = mine(), k = b.dataset.scn; h.scn = k; if (single()) h.view = k === 'tv' ? (Math.abs(num(h.tv) / C.S - 1) < .03 ? 'unsure' : viewOf(num(h.tv) > C.S ? 'u' : 'd')) : viewOf(k); render(); $('scn').querySelector(`[data-scn="${k}"]`)?.focus({ preventScroll: true }); });
$('i-tv').addEventListener('input', () => { const h = holding(); if (!h) return; h.tv = $('i-tv').value; if (!(num(h.tv) > 0) && h.scn === 'tv') h.scn = ''; render(); });
$('plantable').addEventListener('click', ev => { const b = ev.target.closest('[data-case]'); if (!b) return; mode = b.dataset.m; pick = b.dataset.case; render(); showChip(); jump('answer'); });
for (const [i, f] of [['w-k', 'wk'], ['w-n', 'wn']]) $(i).addEventListener('input', () => { const v = num($(i).value); if (v <= 0) return; const h = mine(); h[f] = v; if (f === 'wk') pick = 'write-1call' + v; render(); showChip(); });
$('grid').addEventListener('click', ev => { const b = ev.target.closest('[data-gk]'); if (!b) return; if ($('i-exp').value !== b.dataset.ge) { $('i-exp').value = b.dataset.ge; quotes = {}; legSig = ''; setVol(); setDrop(); } pick = 'write-1call' + b.dataset.gk; render(); $('grid').querySelector('.sel button')?.focus({ preventScroll: true }); });
$('modes').addEventListener('click', ev => { const b = ev.target.closest('[data-mode]'); if (!b) return; const top = b.getBoundingClientRect().top; mode = b.dataset.mode; pick = null; render(); scrollBy(0, b.getBoundingClientRect().top - top); // the text above changes height, so keep the button under the finger
  $('chips').scrollLeft = ($('chips').querySelector('.on')?.offsetLeft ?? 16) - 16; });
for (const id of ['rank', 'chips']) $(id).addEventListener('click', ev => {
  const b = ev.target.closest('[data-pick]'); if (!b) return;
  pick = b.dataset.pick; render();
  const now = [...$(id).querySelectorAll('button')].find(x => x.dataset.pick === b.dataset.pick); now?.focus({ preventScroll: true });
  const on = $('chips').querySelector('.on'); if (on) $('chips').scrollTo({ left: on.offsetLeft - 16 });
  if (id === 'rank') $('chips').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); // the chart sits above the table
});
$('legs').addEventListener('input', ev => { const q = ev.target.dataset.q, v = parseFloat(ev.target.value); if (!pick) pick = sel().id; if (v > 0) quotes[q] = v; else delete quotes[q]; render(); });
$('b-save').onclick = () => { log.unshift({ when: new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }), text: memo() }); for (const i of ['d-why', 'd-news', 'd-exit']) $(i).value = ''; drawLog(); save(); $('said').textContent = 'Saved in this browser.'; };
$('b-copy').onclick = async () => { try { await navigator.clipboard.writeText(memo()); $('said').textContent = 'Copied.'; } catch { $('said').textContent = 'Your browser blocked copying. Save it, then select the text below.'; } };
$('log').addEventListener('click', ev => { const i = ev.target.dataset.drop; if (i != null) { log.splice(i, 1); drawLog(); save(); } });
const STUDY = [['No hedge', 10.5, 51.1], ['Sell 25% of the portfolio', 8.9, 40.2], ['Collar, 5% each side', 7.9, 33.4], ['Put spread, 5% to 15% below', 6.8, 45.6], ['Put, 5% below', 6.1, 46.4], ['Put at today’s price', 1.7, 34.9]];
$('eb').innerHTML = [['Under 2%', 5], ['2 to 3%', 10], ['3 to 4.5%', 14], ['4.5 to 6%', 19], ['6 to 9%', 26], ['Over 9%', 33]].map(([n, v]) => `<div><span>${n}</span><span><i style="width:${v / 33 * 100}%"></i></span><span>${v}%</span></div>`).join('');
$('riskexp').textContent = RISK_EXP.label;
$('rtest').innerHTML = [['Share of portfolio risk', 67, 49], ['Position size only', 45, 36], ['Gain since purchase only', 16, 12], ['Random pick', 10, 9]].map(([n, a, b]) => `<tr><td>${n}</td>${[a, b].map(v => `<td><span class="m">${v}%<i style="width:${v / 67 * 100}%"></i></span></td>`).join('')}</tr>`).join('');
$('study').innerHTML = STUDY.map(([n, g, d]) => `<tr><td>${n}</td><td><span class="m">${g}%<i style="width:${g / 10.5 * 100}%"></i></span></td><td><span class="m">${d}%<i style="width:${d / 51.1 * 100}%"></i></span></td></tr>`).join('');

async function readFile(f) {
  if (!f) return; say('Reading ' + f.name + '…');
  try {
    if (f.size > 5e6) throw Error('That file is over 5 MB. Export only your positions.');
    if (/\.xlsx?$/i.test(f.name)) {
      if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(Error('The Excel reader could not load. Save the file as CSV and try again.')); document.head.append(s); });
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); let last;
      for (const n of wb.SheetNames) { last = Importer.parse(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }), known); if (last.rows.length) break; }
      take(last, f.name);
    } else { const text = await f.text(); if (Importer.isChain(text)) { say('That’s an option quote file, so I loaded it as real option prices.'); await readChains([f]); return jump('answer'); } take(Importer.parse(Importer.split(text), known), f.name); }
  } catch (e) { say(e.message || 'That file could not be read. Save it as CSV and try again.'); }
}
const say = t => { $('u-said').textContent = t; if (t) $('posnote').textContent = t; };
function take(r, from) {
  if (r.error) return say(r.error);
  setRows(r.rows.map(({ t, sh, c, p, b, fb }) => ({ t, sh, c, p, b, view: 'unsure', ap: known[t] ? 1 : 0, ab: known[t] && !fb ? 1 : 0 })), false);
  const some = a => a.slice(0, 6).join(', ') + (a.length > 6 ? ` and ${a.length - 6} more` : ''), m = [`Loaded ${plural(r.rows.length, 'holding')} from ${from}.`];
  if (r.skipped.length) m.push(`Left out ${some(r.skipped.map(x => `${x[0]} (${x[1]})`))}.`);
  if (r.noCost.length) m.push(`Add the price paid for ${some(r.noCost)} to rank by gain.`);
  if (r.noPrice.length) m.push(`Add a price for ${some(r.noPrice)}.`);
  if (r.noBeta.length) m.push(`Beta is set to 1 for ${some(r.noBeta)}, so check it.`);
  say(m.join(' ')); $('posnote').textContent = m.join(' ');
}
for (const i of ['u-file', 'u-file2']) $(i).onchange = ev => { readFile(ev.target.files[0]); ev.target.value = ''; };
$('b-paste').onclick = () => { const t = $('u-paste').value; if (!t.trim()) return say('Paste a list first, one holding per line.'); take(Importer.parse(Importer.split(t), known), 'your list'); };
for (const n of ['dragover', 'dragleave', 'drop']) $('drop').addEventListener(n, ev => { ev.preventDefault(); $('drop').classList.toggle('over', n === 'dragover'); if (n === 'drop') readFile(ev.dataTransfer.files[0]); });

// A suggestion for whichever option is picked, worked out from this page's own numbers
const famOf = o => ['write', 'collar'].includes(o.family) ? o.family : o.family === 'long' || o.family === 'swap' ? 'long' : 'hedge';
function advise(o, u) {
  const one = single(), { S, now, list } = planState(u), i = S.indexOf(now), f = one ? facts(holding()) : null, inside = f && earningsInside(f), h = mine(), tv = one ? num(h.tv) : 0, T = [], up = R.side > 0;
  const n = 100 * o.n, per = o.legs.length ? o.premium / n : 0, ks = o.legs.map(l => l.k), move = p => Math.abs((p / C.S - 1) * 100).toFixed(1) + '%', cheap = l => [...l].sort((a, b) => a.cost - b.cost)[0];
  const hedges = R.options.filter(x => !x.uncovered), same = hedges.filter(x => x.family === o.family && x !== o), writes = R.calls.filter(x => x.family === 'write'), hedge = ['buy', 'spread', 'collar', 'trim'].includes(o.family);
  const add = (b, t, go) => T.push({ b, t, go: go && go !== o ? go : null });
  let head = 'Set your outlook first', tone = '';
  if (now) {
    const v = o.pl(Math.max(-1, now.x)), base = R.none.pl(Math.max(-1, now.x)), top = list.find(c => c.o.family !== 'long') || list[0], best = top.v[i], gap = best - v, big = Math.max(25, .1 * Math.abs(best - Math.min(...list.map(c => c.v[i]))));
    const fits = o === top.o || gap <= big; tone = fits ? o.ok || onCalls(o) || o === R.none ? 'good' : 'mixed' : v > base + 1 ? 'mixed' : 'poor';
    if (!R.none.ok && o === R.none && tone === 'good') tone = 'mixed';
    if (o.family === 'long' && tone === 'good') tone = 'mixed'; // it adds risk, so it's never a plain yes
    head = { good: 'This fits your outlook', mixed: 'This partly fits your outlook', poor: 'This doesn’t fit your outlook' }[tone];
    add(now.n, o === R.none ? `The position ends at ${side$(v)} with no hedge.${fits ? '' : ` “${top.label}” ends at ${side$(best)}.`}` : `You finish at ${side$(v)}, against ${side$(base)} with no hedge.${fits ? '' : ` ${top.o === R.none ? 'Staying unhedged' : `“${top.label}”`} does better, at ${side$(best)}.`}`, fits ? null : top.o);
  } else add('Outlook', 'Without a scenario I can only check this against your limits. Choose one above and I’ll assess the fit.');
  if (hedge && !o.meets) { const g = cheap(same.filter(x => x.ok)) || cheap(hedges.filter(x => x.ok)); add('Loss limit', `In the tested move you would still lose ${usd(o.worst)}, and your limit is ${usd(C.limit)}. ${g ? `${name(g)} keeps it to ${usd(g.worst)}.` : 'Nothing here meets both limits, so raise one or trim the position.'}`, g); }
  if (hedge && !o.affordable) { const g = cheap(same.filter(x => x.ok)) || cheap(hedges.filter(x => x.ok)); add('Premium', `${usd(o.premium)} is over your ${usd(C.budget)} budget. ${g ? `${name(g)} costs ${usd(Math.max(0, g.premium))} and still meets your loss limit.` : 'Raise the budget or accept a larger loss.'}`, g); }
  if (o === R.none) {
    if (R.none.ok) add('Loss limit', `The tested move would cost ${usd(o.worst)}, inside your ${usd(C.limit)} limit. Staying unhedged is a reasonable position.`);
    else { const g = suggest(); add('Loss limit', `The tested move would cost ${usd(o.worst)}, over your ${usd(C.limit)} limit. I would start with ${name(g)}.`, g); }
  }
  if (o.family === 'trim') add('Before you sell', 'Compare any tax on the sale with what an option hedge costs. Selling has no expiration date, but you give up that share of any further gain.');
  if (o.family === 'buy' || o.family === 'spread') {
    const be = ks[0] - R.side * per, need = Math.abs(be / C.S - 1) * 100;
    if (f && inside && f.typical !== null) add('Strike', need > f.typical ? `It needs a ${need.toFixed(1)}% move to break even, and ${u} usually moves ${f.typical.toFixed(1)}% on earnings. Present it as insurance, not as a profit opportunity.` : `It breaks even after a ${need.toFixed(1)}% move, and ${u} usually moves ${f.typical.toFixed(1)}% on earnings. The case then depends on direction.`);
    else add('Strike', `${u} has to move ${need.toFixed(1)}% in the hedge’s favor before it breaks even.`);
    if (o.family === 'spread') { const g = cheap(hedges.filter(x => x.family === 'buy')); add('Past the second strike', `Protection stops at $${ks[1]}. If you expect a larger move than ${move(ks[1])}, buy the ${R.main} on its own. Confirm that your fund permits spreads.`, g); }
  }
  if (o.family === 'collar') {
    const cap = ks[1]; if (tv && up && tv > cap) add('Cap', `Your valuation is $${tv.toFixed(2)}, but this caps you at $${cap}. Write a higher strike, or be prepared to explain why $${cap} is enough.`, same.filter(x => x.legs[0].k === ks[0] && x.legs[1].k > cap).sort((a, b) => a.legs[1].k - b.legs[1].k)[0]);
    else add('Cap', `You’re giving up everything past $${cap}, ${move(cap)} away. ${tv && up ? `That is above your $${tv.toFixed(2)} valuation, so the cap costs you little.` : 'Explain in your pitch why that is an acceptable exit.'}`);
  }
  if (o.family === 'write') {
    const v = Hedge.covered(C, o), hi = writes.filter(x => x.legs[0].k > ks[0]).sort((a, b) => a.legs[0].k - b.legs[0].k)[0];
    if (tv && v.sale < tv) add('Strike', `Being called sells your shares for $${v.sale.toFixed(2)} with the premium, under the $${tv.toFixed(2)} you think they’re worth. ${hi ? 'I would write a higher strike.' : 'Try a higher strike below.'}`, hi);
    else if (v.chance > .4) add('Strike', `There’s about a ${Math.round(v.chance * 100)}% chance the shares are called. ${tv ? 'You would be selling above your valuation, so choose this only if you’re prepared to sell.' : 'If you would rather keep them, write a higher strike.'}`, tv ? null : hi);
    else add('Strike', `There’s about a ${Math.round(v.chance * 100)}% chance you’re called, and you keep ${usd(v.premium)} either way.${tv ? '' : ' Enter your valuation so you can defend this strike.'}`);
    if (viewOf(now?.k || '0') === 'bad') { const g = suggest(), x = Math.max(-1, now.x), more = g.legs.length && g.pl(x) > o.pl(x) + 1; add('Downside', `The premium only covers the first ${(v.cushion * 100).toFixed(1)}% of a decline. ${more ? `${name(g)} does better if you’re right.` : 'It holds up in your scenario, but it offers no floor in a larger decline.'}`, more ? g : null); }
  }
  if (onCalls(o) && o.family !== 'write') { const be = ks[0] + per; add('What it needs', `${u} has to finish above $${be.toFixed(2)}, a ${move(be)} rise.${tv ? tv > be ? ` Your $${tv.toFixed(2)} valuation supports that.` : ` Your $${tv.toFixed(2)} valuation falls short of it.` : ''}`); if (o.family === 'long') add('Risk', `This is not a hedge. You could lose the whole ${usd(o.premium)} on top of any loss on the shares.`, suggest().legs.length ? suggest() : null); }
  if (o.legs.length && f && f.date && !inside && !f.due) add('Expiration', `Earnings are ${f.own ? 'on' : 'around'} ${pretty(f.date)}, after this expires. ${o.family === 'write' ? 'That keeps the report out of the trade, which suits writing calls.' : 'If the report is your reason to hedge, choose a later expiration under Assumptions and limits.'}`);
  else if (o.legs.length && inside && o.family === 'write') add('Earnings', `The report comes before expiration. That raises the premium, but you give up any jump past $${ks[0]}.`);
  if (o.legs.length && one && o.family !== 'long') { const left = Math.abs(num(holding().sh)) - n; if (left >= 1) add('Size', `This covers ${n.toLocaleString('en-US')} shares and leaves ${Math.round(left).toLocaleString('en-US')} ${o.family === 'write' ? 'with their full upside' : 'unhedged'}.`); }
  if (o.legs.length === 1 && o.premium > 0 && o.affordable && o.family !== 'long') add('Price to pay', `The ${o.legs[0].real ? 'real ask' : o.legs[0].quoted ? 'price you entered' : 'model price'}, with costs, is $${per.toFixed(2)} a share. Above $${(C.budget / n).toFixed(2)} it exceeds your premium budget, so keep any limit order below that.`);
  return { head, tone, T: T.slice(0, 5) };
}
function drawAdvice(o, u) {
  const { head, tone, T } = advise(o, u); const low = x => x === R.none ? 'no hedge' : name(x).replace('Buy', 'buy').replace('Write', 'write').replace(/^(Sell|Close)/, y => y.toLowerCase()), top = suggest();
  $('sg-title').textContent = `Suggested hedge: ${top === R.none ? 'none needed' : low(top)}`;
  $('sg-sel').hidden = o === top; $('sg-sel').textContent = `You’ve selected “${low(o)}” instead. This is how it fits your outlook and limits.`; $('sg-head').textContent = head + '.'; $('sg-head').className = tone;
  $('sg-list').innerHTML = T.map(x => `<li><b>${esc(x.b)}</b><span>${esc(x.t)}</span>${x.go ? `<button type="button" data-go="${esc(x.go.id)}" data-m="${famOf(x.go)}">Show ${esc(name(x.go))}</button>` : ''}</li>`).join('');
}
$('sg-list').addEventListener('click', ev => { const b = ev.target.closest('[data-go]'); if (!b) return; mode = b.dataset.m; pick = b.dataset.go; render(); showChip(); jump('answer'); });

// Google sign-up, roles and shared portfolios (Firebase). The access rules are in firestore.rules.
// What someone does with the tools stays in their own browser. Only name, role and shared holdings are stored online.
const ROLES = { member: 'Member', cochair: 'Co-chair', faculty: 'Faculty' }, leads = r => r === 'cochair' || r === 'faculty';
let fb = null, me = null, prof = null, live = null, stops = [], mineList = [], people = [], code = '', invited = null, busy = false, sure = '';
const gsay = t => { $('g-said').textContent = t; };
const stamp = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('');
const inviteLink = () => `${location.origin}${location.pathname}#join-${code}`;
const readInvite = s => String(s).trim().match(/(?:^|#)(?:join-)?([a-z2-7]{20})$/i)?.[1].toLowerCase();
const D = (...p) => fb.doc(fb.db, ...p);
const locked = () => (prof?.groups || []).length > 0; // in someone else's portfolio, so the role can't change
const inGroup = (id, on) => ({ name: me.name, groups: on ? fb.arrayUnion(id) : fb.arrayRemove(id) });
const show = (id, on) => { $(id).hidden = !on; };

const packed = () => ({ allow: $('i-allow').value, at: Date.now(), rows: valid().slice(0, 300).map(r => ({ t: r.t, sh: num(r.sh), c: num(r.c), p: r.ap && known[r.t] ? 0 : num(r.p), b: r.ab && known[r.t] ? null : num(r.b) })) });
function clean(d) { // shared holdings are someone else's input, so keep only sensible values
  const n = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12 ? v : '';
  return { name: String(d.name).slice(0, 60), rev: d.rev, at: d.at, owner: d.owner, allow: ['buy', 'fund', 'spread', 'collar'].includes(d.allow) ? d.allow : 'fund',
    rows: (Array.isArray(d.rows) ? d.rows : []).map(r => ({ t: String(r?.t ?? '').toUpperCase(), sh: n(r?.sh), c: n(r?.c) || '', p: n(r?.p) || '', b: n(r?.b) })).filter(r => /^[A-Z0-9.\-]{1,8}$/.test(r.t) && r.sh) };
}
function useShared(d, first) { // keeps each person's own scenario, view and strikes for tickers that are still there
  const had = first ? {} : Object.fromEntries(rows.map(r => [r.t, r])), keep = ({ view = 'unsure', scn, tv, ed, wk, wn } = {}) => ({ view, scn, tv, ed, wk, wn }), was = $('i-target').value;
  rows = d.rows.map(({ t, sh, c, p, b }) => { const k = known[t]; return { ...keep(had[t]), t, sh, c, p: p !== '' ? p : k ? k[1] : '', b: b !== '' ? b : k ? k[2] : 1, ap: k && p === '' ? 1 : 0, ab: k && b === '' ? 1 : 0 }; });
  sample = false; undo = null; $('b-undo').hidden = true; $('i-allow').value = d.allow; drawRows(); drawTargets();
  if (first || was !== $('i-target').value) openTop(); else if (single()) fillUnderlying();
  Object.assign(group, { name: d.name, rev: d.rev, at: d.at, edited: false }); drawGroup(); render();
}
function openShared(id) {
  if (group?.id !== id) group = { id, name: '', rev: 0, at: 0, edited: false, lead: false, mine: group?.mine || { rows, sample } };
  watch(); drawGroup(); save();
}
function hush() { stops.forEach(f => f()); stops = []; live = null; people = []; code = ''; }
function watch() { // live connection to the open portfolio
  hush(); if (!group?.id || !prof) return;
  const id = group.id, on = f => x => { if (group?.id === id) f(x); };
  const gone = on(() => { hush(); gsay(group.at ? 'This portfolio is no longer shared with you. Your copy still works in this browser.' : 'This portfolio is no longer shared with you.'); fb.deleteDoc(D('users', me.uid, 'joined', id)).catch(() => {}); fb.updateDoc(D('users', me.uid), inGroup(id, false)).catch(() => {}); if (!group.at) group = null; else group.lead = false; drawGroup(); save(); });
  const lost = on(e => e.code === 'permission-denied' ? gone() : gsay('The shared portfolio couldn’t load. Check your connection and reload.'));
  stops.push(fb.onSnapshot(D('portfolios', id), on(s => {
    if (!s.exists()) { if (!s.metadata.fromCache) gone(); return; }
    live = clean(s.data()); if (!group.rev) useShared(live, true); else if (live.rev > group.rev && !group.edited) useShared(live, false); else drawGroup(); save();
  }), lost));
  let leadOn = false;
  stops.push(fb.onSnapshot(D('portfolios', id, 'members', me.uid), on(s => {
    if (!s.exists()) { if (!s.metadata.fromCache) gone(); return; } // removed from the portfolio
    group.lead = !!s.data()?.lead; drawGroup(); if (!group.lead || leadOn) return; leadOn = true;
    stops.push(fb.onSnapshot(fb.collection(fb.db, 'portfolios', id, 'members'), on(q => { people = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.lead - a.lead || a.name.localeCompare(b.name)); drawPeople(); }), () => { leadOn = false; people = []; drawPeople(); }));
    stops.push(fb.onSnapshot(D('portfolios', id, 'lead', 'invite'), on(s => { code = s.data()?.code || ''; drawGroup(); }), () => { code = ''; drawGroup(); }));
  }), () => {}));
}
function closeShared(back) {
  hush(); const m = group?.mine; group = null;
  if (back && m?.rows) { rows = m.rows; sample = m.sample; drawRows(); drawTargets(); openTop(); }
  drawGroup(); render();
}
const twice = (key, f) => { if (sure === key) { sure = ''; drawGroup(); drawPeople(); return f(); } sure = key; drawGroup(); drawPeople(); setTimeout(() => { if (sure === key) { sure = ''; drawGroup(); drawPeople(); } }, 5000); };
function drawPeople() {
  show('g-people', !!group?.lead); if (!group?.lead) return;
  $('g-list').innerHTML = people.map(p => { const own = p.id === live?.owner; return `<li><span><b>${esc(p.name)}</b> ${ROLES[p.role] || ''}${own ? ', created this' : ''}</span>${own || p.id === me.uid ? '' : `<span class="buttons">${leads(p.role) || p.lead ? `<button type="button" data-lead="${esc(p.id)}">${p.lead ? 'Stop editing' : 'Let them edit'}</button>` : ''}<button type="button" data-kick="${esc(p.id)}">${sure === 'k' + p.id ? 'Click again to remove' : 'Remove'}</button></span>`}</li>`; }).join('');
}
function drawRole() { if (!prof) return; $('d-role2').disabled = locked(); $('d-role2').value = prof.role; show('d-locked', locked()); }
function drawGroup() {
  const got = group?.rev > 0, newer = got && live && live.rev > group.rev, lead = !!(prof && group?.lead), own = !!(me && live?.owner === me.uid);
  show('groupbar', got); if (got) $('groupbar').textContent = `${group.name}, shared portfolio. Updated ${stamp(group.at)}.${newer ? ' A newer version is ready under Portfolio.' : group.edited ? ' You’ve changed the holdings in your copy.' : ''}`;
  $('b-acct').textContent = prof ? 'My account' : me ? 'Finish sign-up' : 'Sign up with Google'; $('b-acct').disabled = !fb;
  show('g-signin', !prof); show('g-out', !!prof && !group); show('g-in', !!group && !!prof); show('g-new', !!prof && leads(prof.role)); show('g-notlead', !!prof && !leads(prof.role));
  $('g-notlead').textContent = `Co-chairs and faculty can share a portfolio. ${locked() ? 'Your role is locked while you’re in someone else’s portfolio.' : 'You can change your role in My account.'}`; drawRole();
  const others = mineList.filter(p => p.id !== group?.id); show('g-mine', !!prof && others.length > 0);
  $('g-minelist').innerHTML = others.map(p => `<button type="button" data-open="${esc(p.id)}">${esc(p.name)}</button>`).join('');
  if (!group) return;
  $('g-name').textContent = got ? group.name : 'Loading the shared portfolio…';
  $('g-state').textContent = !got ? '' : newer ? `The holdings were updated ${stamp(live.at)}. Loading them replaces the changes you made here.` : lead ? (group.edited ? 'You’ve changed the holdings. Your members see the old ones until you update.' : 'Your members see these holdings.') : group.edited ? 'You’ve changed the holdings in your copy only. Nobody else sees that.' : 'Your co-chairs or faculty manage these holdings. They can see your name and role, but not your analysis or saved decisions.';
  show('g-invite', lead && !!code); $('g-link').value = code ? inviteLink() : '';
  show('g-push', lead && got); $('g-push').disabled = busy || !group.edited;
  show('g-load', !!(got && live && (newer || group.edited))); $('g-load').textContent = newer ? 'Load the update' : 'Undo my changes';
  show('g-stop', own); $('g-stop').textContent = sure === 'stop' ? 'Click again to stop sharing for everyone' : 'Stop sharing';
  show('g-leave', !own); $('g-leave').textContent = sure === 'leave' ? 'Click again to leave' : 'Leave this portfolio';
  $('g-reset').textContent = sure === 'reset' ? 'Click again: the old link stops working' : 'Make a new link'; drawPeople();
}
async function saving(f) {
  if (busy) return; busy = true; gsay('Saving…'); drawGroup();
  try { await f(); } catch (e) { gsay(e?.code === 'permission-denied' ? 'That wasn’t allowed. Someone may have changed this portfolio or your access. Reload and try again.' : 'That didn’t save. Check your connection and try again.'); } finally { busy = false; drawGroup(); save(); }
}
$('g-create').onclick = () => {
  if (!valid().length) return gsay('Add your holdings first.'); if (sample) return gsay('These are sample holdings. Upload or type your own first.');
  const name = $('g-title').value.trim() || 'Class portfolio';
  saving(async () => {
    const id = fb.doc(fb.collection(fb.db, 'portfolios')).id, c = rnd(), b = fb.writeBatch(fb.db), d = packed();
    b.set(D('portfolios', id), { name, owner: me.uid, rev: 1, ...d }); b.set(D('portfolios', id, 'members', me.uid), { name: prof.name, role: prof.role, lead: true, code: '' });
    b.set(D('portfolios', id, 'lead', 'invite'), { code: c }); b.set(D('invites', c), { p: id, name }); b.set(D('users', me.uid, 'joined', id), { name });
    await b.commit(); group = { id, name, rev: 1, at: d.at, edited: false, lead: true, mine: { rows: rows.map(r => ({ ...r })), sample } }; watch(); gsay('Shared. Copy the invite link and send it to your members.');
  });
};
$('g-push').onclick = () => {
  if (!valid().length) return gsay('Add at least one holding first.'); if (live && live.rev > group.rev) return gsay('Someone else updated this first. Load their update, then make your changes again.');
  saving(async () => { const d = packed(), rev = group.rev + 1; await fb.updateDoc(D('portfolios', group.id), { ...d, rev }); Object.assign(group, { rev, at: d.at, edited: false }); gsay('Updated for everyone.'); });
};
$('g-load').onclick = () => { if (live) { useShared(live, false); gsay(''); } };
async function newLink(b, drop) { const old = code, c = rnd(); b.set(D('invites', c), { p: group.id, name: group.name }); b.set(D('portfolios', group.id, 'lead', 'invite'), { code: c }); if (old) b.delete(D('invites', old)); drop?.(b); await b.commit(); }
$('g-reset').onclick = () => twice('reset', () => saving(async () => { await newLink(fb.writeBatch(fb.db)); gsay('New invite link ready. The old one no longer works.'); }));
$('g-stop').onclick = () => twice('stop', () => saving(async () => {
  const id = group.id, all = people.filter(p => p.id !== me.uid);
  for (let i = 0; i < all.length; i += 400) { const b = fb.writeBatch(fb.db); all.slice(i, i + 400).forEach(p => b.delete(D('portfolios', id, 'members', p.id))); await b.commit(); }
  const b = fb.writeBatch(fb.db); if (code) b.delete(D('invites', code)); b.delete(D('portfolios', id, 'lead', 'invite')); b.delete(D('portfolios', id)); b.delete(D('portfolios', id, 'members', me.uid)); b.delete(D('users', me.uid, 'joined', id));
  hush(); await b.commit(); closeShared(false); gsay('Sharing stopped. The holdings are still here in your browser.');
}));
$('g-leave').onclick = () => twice('leave', () => saving(async () => { const id = group.id, b = fb.writeBatch(fb.db); b.delete(D('portfolios', id, 'members', me.uid)); b.delete(D('users', me.uid, 'joined', id)); b.update(D('users', me.uid), inGroup(id, false)); hush(); await b.commit(); closeShared(true); gsay('You left the shared portfolio. Your own holdings are back.'); }));
$('g-own').onclick = () => { closeShared(true); gsay('Your own holdings are back. The shared portfolio is still in your list.'); };
$('g-minelist').onclick = ev => { const b = ev.target.closest('[data-open]'); if (b) { gsay(''); openShared(b.dataset.open); } };
$('g-list').onclick = ev => {
  const l = ev.target.closest('[data-lead]'), k = ev.target.closest('[data-kick]');
  if (l) { const p = people.find(x => x.id === l.dataset.lead); saving(async () => { await fb.updateDoc(D('portfolios', group.id, 'members', p.id), { lead: !p.lead }); gsay(p.lead ? `${p.name} can no longer edit.` : `${p.name} can now edit holdings and invite people.`); }); }
  if (k) twice('k' + k.dataset.kick, () => saving(async () => { const p = people.find(x => x.id === k.dataset.kick); await newLink(fb.writeBatch(fb.db), b => b.delete(D('portfolios', group.id, 'members', p.id))); gsay(`${p.name} was removed. The old invite link stopped working, so send new members the new one.`); }));
};
$('g-copy').onclick = async () => { try { await navigator.clipboard.writeText(inviteLink()); gsay('Invite link copied.'); } catch { $('g-link').select(); gsay('Your browser blocked copying. Copy the selected link yourself.'); } };

// Invites: remembered until the person has signed up, then confirmed with one tap
const PEND = 'hedge-invite', pend = v => { try { if (v === undefined) return sessionStorage.getItem(PEND); v ? sessionStorage.setItem(PEND, v) : sessionStorage.removeItem(PEND); } catch {} };
async function offer() {
  const c = pend(); if (!c || !fb) return;
  if (!prof) { $('d-lead').textContent = 'You’ve been invited to a shared portfolio. Sign up with Google to join.'; return openDialog(); }
  try { const s = await fb.getDoc(D('invites', c)); if (!s.exists()) { pend(''); return gsay('That invite doesn’t work any more. Ask for a new link.'); } invited = { c, ...s.data() }; } catch { return gsay('The invite couldn’t load. Check your connection and reload.'); }
  if (mineList.some(p => p.id === invited.p)) { pend(''); const id = invited.p; invited = null; $('d-acct').close(); return openShared(id); }
  openDialog();
}
$('d-join').onclick = async () => {
  const { c, p, name } = invited; $('d-said').textContent = 'Joining…';
  try { const b = fb.writeBatch(fb.db); b.set(D('portfolios', p, 'members', me.uid), { name: prof.name, role: prof.role, lead: false, code: c }); b.set(D('users', me.uid, 'joined', p), { name }); b.update(D('users', me.uid), inGroup(p, true)); await b.commit(); invited = null; pend(''); $('d-acct').close(); gsay(''); openShared(p); }
  catch { $('d-said').textContent = 'That invite doesn’t work any more, or your connection dropped. Ask for a new link or try again.'; }
};
$('g-join').onclick = () => { const c = readInvite($('g-code').value); if (!c) return gsay('That doesn’t look like an invite. Paste the whole link.'); $('g-code').value = ''; gsay(''); pend(c); offer(); };
$('g-code').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('g-join').click(); } });
const fromHash = () => { const c = /^#join-/i.test(location.hash) && readInvite(location.hash); if (c) { pend(c); history.replaceState(null, '', location.pathname); offer(); } };
addEventListener('hashchange', fromHash);

// Sign-up window: Google, then role, then any invite
function openDialog() {
  const step = !me ? 'google' : !prof ? 'role' : invited ? 'invite' : 'account';
  for (const s of ['google', 'role', 'invite', 'account']) show('d-' + s, s === step);
  $('d-title').textContent = { google: 'Sign up or sign in', role: 'What’s your role?', invite: 'Join a shared portfolio', account: 'My account' }[step];
  show('d-lead', !!pend() && step === 'google'); $('d-said').textContent = '';
  if (step === 'invite') { $('d-what').textContent = invited.name; $('d-as').textContent = ROLES[prof.role]; } if (step === 'account') { $('d-who').textContent = `${prof.name}, ${me.email}`; drawRole(); }
  if (!$('d-acct').open) $('d-acct').showModal();
}
$('b-acct').onclick = $('g-start').onclick = () => fb ? openDialog() : gsay('Sign-in couldn’t load. Check your connection and reload.');
$('d-close').onclick = () => $('d-acct').close();
$('d-acct').addEventListener('close', () => { if (invited) { invited = null; pend(''); } });
$('d-go').onclick = async () => {
  $('d-said').textContent = '';
  try { await fb.signIn(); } catch (e) { $('d-said').textContent = /popup-closed|cancelled/.test(e.code) ? '' : /popup-blocked/.test(e.code) ? 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' : /network/.test(e.code) ? 'Google couldn’t be reached. Check your connection.' : 'Google sign-in didn’t work here. If you opened this inside another app, open it in Chrome or Safari. If it’s a school account, try a personal one.'; }
};
$('d-finish').onclick = async () => {
  const role = document.querySelector('input[name=role]:checked')?.value; if (!role) { $('d-said').textContent = 'Pick your role first.'; return; }
  const p = { name: me.name, role }; $('d-said').textContent = 'Saving…';
  try { await fb.setDoc(D('users', me.uid), p); prof = p; $('d-acct').close(); ready(); } catch { $('d-said').textContent = 'That didn’t save. Check your connection and try again.'; }
};
$('d-role2').onchange = async () => {
  if (locked()) return drawRole();
  const p = { ...prof, role: $('d-role2').value }; $('d-said').textContent = 'Saving…';
  try { await fb.setDoc(D('users', me.uid), p); prof = p; await Promise.all(mineList.map(x => fb.updateDoc(D('portfolios', x.id, 'members', me.uid), { role: p.role }).catch(() => {}))); $('d-said').textContent = 'Role changed.'; } catch { $('d-role2').value = prof.role; $('d-said').textContent = 'That didn’t save. Try again.'; }
  drawGroup();
};
$('d-out').onclick = async () => { hush(); await fb.signOut(); };
$('d-del').onclick = async ev => {
  const b = ev.target; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Click again to delete my account'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete my account'; }, 5000); return; }
  $('d-said').textContent = 'Deleting…';
  try {
    for (const x of mineList) if ((await fb.getDoc(D('portfolios', x.id)).catch(() => null))?.data()?.owner === me.uid) { $('d-said').textContent = `You created ${x.name}. Open it and choose Stop sharing first.`; return; }
    await fb.signIn(true); hush(); // Google asks again before an account can be deleted
    for (const x of mineList) { const b = fb.writeBatch(fb.db); b.delete(D('portfolios', x.id, 'members', me.uid)); b.delete(D('users', me.uid, 'joined', x.id)); b.update(D('users', me.uid), inGroup(x.id, false)); await b.commit(); }
    await fb.deleteDoc(D('users', me.uid)); const k = KEY; await fb.deleteUser(); try { localStorage.removeItem(k); } catch {}
  } catch { $('d-said').textContent = 'Your account wasn’t fully deleted. Sign in again and retry.'; }
};
// Matches the role lock to the portfolios this person is really in, for example after being removed while away
async function checkGroups() {
  const had = prof.groups || [];
  for (const id of new Set([...had, ...mineList.map(p => p.id)])) try {
    const m = await fb.getDoc(D('portfolios', id, 'members', me.uid)), s = m.exists() ? await fb.getDoc(D('portfolios', id)) : null;
    if (!s?.exists()) { const b = fb.writeBatch(fb.db); if (s) b.delete(m.ref); b.delete(D('users', me.uid, 'joined', id)); b.update(D('users', me.uid), inGroup(id, false)); await b.commit(); }
    else if (s.data().owner !== me.uid && !had.includes(id)) await fb.updateDoc(D('users', me.uid), inGroup(id, true));
  } catch {}
}
async function ready() {
  try { mineList = (await fb.getDocs(fb.collection(fb.db, 'users', me.uid, 'joined'))).docs.map(d => ({ id: d.id, name: d.data().name })); } catch {}
  fb.onSnapshot(fb.collection(fb.db, 'users', me.uid, 'joined'), q => { mineList = q.docs.map(d => ({ id: d.id, name: d.data().name })); drawGroup(); }, () => {});
  fb.onSnapshot(D('users', me.uid), s => { if (s.exists() && prof) { prof = { ...s.data(), name: me.name }; drawGroup(); } }, () => {});
  drawGroup(); watch(); offer(); checkGroups();
}
// Each account keeps its own work in this browser, so a shared computer doesn't mix people up
async function signedIn(u) {
  const was = localStorage.getItem('hedge-uid') || '', uid = u?.uid || '';
  if (was !== uid) {
    const mine = uid && localStorage.getItem('hedge-desk-v1:' + uid);
    localStorage.setItem('hedge-uid', uid);
    if (was || mine) { KEY = 'hedge-nosave'; return void location.reload(); }
    localStorage.removeItem(KEY); KEY = 'hedge-desk-v1:' + uid; save(); // first sign-in here keeps the work already on screen
  }
  me = u; prof = null; if (!u) return void (drawGroup(), offer());
  try { const s = await fb.getDoc(D('users', u.uid)); prof = s.exists() ? { ...s.data(), name: u.name } : null; } catch { drawGroup(); return gsay('Your account couldn’t load. Check your connection and reload.'); }
  if ($('d-acct').open) $('d-acct').close(); if (!prof) { drawGroup(); return openDialog(); } ready();
}
import('./firebase.js').then(async m => { fb = await m.connect(); drawGroup(); fb.watchUser(u => signedIn(u)); }).catch(() => { gsay('Sign-in couldn’t load. Everything else here still works.'); });

const start = hot => {
  let s = hot; if (!s?.rows) try { s = JSON.parse(localStorage.getItem(KEY)); } catch {}
  let ok = false; try { ok = load(s); } catch { rows = LONG(); }
  if (!ok) { drawRows(); drawTargets(); openTop(); }
  drawLog(); drawGroup(); render(); fromHash();
};
document.querySelector('a[href="#calls"]')?.addEventListener('click', () => { $('calls').closest('details').open = true; });
const ro = new ResizeObserver(() => redraw && R && redraw()); ro.observe($('chart'));
start(null);
window.claude?.hot?.snapshot?.(() => state());
window.claude?.hot?.ready?.(d => { if (d?.rows) start(d); });
{ const h = document.createElement('script'); h.src = 'headlines.js'; h.onload = () => { try { window.HEADLINES = HEADLINES; } catch {} render(); }; document.head.append(h); }
}
