// Hedge maths. No page code here, so it can be tested on its own.
const Hedge = (() => {
  const SPREAD = 0.03, FEE = 0.65, DIV = 0.012, DRIFT = 0.08, VOLSHARE = 0.9;
  const cdf = x => { // Abramowitz-Stegun 26.2.17, error under 1e-7
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const p = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x >= 0 ? 1 - p : p;
  };
  // Lower strikes cost more volatility than higher ones (skew). Same rule as the 2005-2026 study.
  const iv = (atm, m, T) => { const z = Math.log(m) / (atm * Math.sqrt(T)); return atm * Math.min(1.6, Math.max(0.75, 1 - (z < 0 ? 0.19 : 0.14) * z)); };
  const bs = (type, S, K, T, r, q, v) => {
    const s = v * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q) * T) / s + s / 2, d2 = d1 - s;
    const c = S * Math.exp(-q * T) * cdf(d1) - K * Math.exp(-r * T) * cdf(d2);
    return type === 'call' ? c : c - S * Math.exp(-q * T) + K * Math.exp(-r * T);
  };
  const intrinsic = (type, S, K) => Math.max(type === 'call' ? S - K : K - S, 0);
  const vol = (c, atm, m, T) => c.flat ? atm : iv(atm, m, T); // flat: one volatility for every strike, as in a plain Black-Scholes workbook
  const div = c => c.q ?? DIV;
  const step = S => S >= 200 ? 5 : S >= 100 ? 2.5 : 1;
  const key = l => l.type + l.k;

  // The volatility that gives this price, or null when the price is outside what the model can reach
  const implied = (price, type, S, K, T, r, q) => {
    let lo = 0.01, hi = 5; if (!(price > bs(type, S, K, T, r, q, lo)) || price > bs(type, S, K, T, r, q, hi)) return null;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (bs(type, S, K, T, r, q, m) < price) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  // Real quotes for one expiration: {strike: [call bid, call ask, put bid, put ask]}. You buy at the ask and sell at the bid.
  const side2 = (ch, type, k) => { const x = ch?.[k]; if (!x) return null; const [b, a] = type === 'call' ? x : x.slice(2); return a > 0 && a >= b ? [b, a] : null; };
  const fill = (ch, l) => { const x = side2(ch, l.type, l.k); return x && (l.q > 0 ? x[1] : x[0] > 0 ? x[0] : null); };
  const midVol = (c, type, k) => { const x = side2(c.chain, type, k); return x && x[0] > 0 ? implied((x[0] + x[1]) / 2, type, c.S, k, c.days / 365, c.r, div(c)) : null; };
  // At-the-money volatility in a set of real quotes: the average of the call and put at the closest strike that has both
  function atmVol(c) {
    for (const k of Object.keys(c.chain || {}).map(Number).sort((a, b) => Math.abs(a - c.S) - Math.abs(b - c.S)).slice(0, 4)) {
      if (Math.abs(k / c.S - 1) > 0.1) break;
      const v = ['call', 'put'].map(t => midVol(c, t, k)); if (v[0] && v[1]) return (v[0] + v[1]) / 2;
    }
    return null;
  }

  // chain: real quotes for this expiration (see fill). Strikes are then the listed ones, and an option without a usable quote is left out.
  // c: {exposure, S, betaU, atm, days, r, drop, limit, budget, allow, quotes, single, held, q, flat, wk, wn}
  // allow: 'buy' bought options, 'fund' adds covered calls and collars but no spreads or uncovered writing, 'spread' bought options, spreads and written calls, 'collar' everything
  // q: dividend yield. wk, wn: a strike and a number of calls to write chosen by the user
  // held: shares of the underlying owned, for a whole-portfolio hedge. Written calls need 100 shares each behind them.
  function solve(c) {
    const T = c.days / 365, side = c.exposure >= 0 ? 1 : -1, E = Math.abs(c.exposure);
    const main = side > 0 ? 'put' : 'call', other = side > 0 ? 'call' : 'put';
    const full = E / (100 * c.S * c.betaU), nMax = Math.max(1, c.single ? Math.floor(full + 1e-9) : Math.round(full));
    const st = step(c.S), scale = Math.min(4, Math.max(1, c.atm / 0.16));
    const strike = off => Math.round(c.S * (1 + off * scale / 100) / st) * st;
    const listed = Object.keys(c.chain || {}).map(Number), reach = Math.max(st, 0.02 * scale * c.S);
    const leg = (type, off, q) => { // the listed strike closest to the one wanted
      if (!listed.length) return { type, k: strike(off), q };
      const want = c.S * (1 + off * scale / 100); let k = null;
      for (const x of listed) if (Math.abs(x - want) <= reach && (k === null || Math.abs(x - want) < Math.abs(k - want)) && fill(c.chain, { type, k: x, q }) !== null) k = x;
      return k && { type, k, q };
    };
    const price = l => c.quotes?.[key(l)] ?? fill(c.chain, l) ?? bs(l.type, c.S, l.k, T, c.r, div(c), vol(c, c.atm, l.k / c.S, T));
    const real = l => bs(l.type, c.S, l.k, T, DRIFT * c.betaU, div(c), c.atm * VOLSHARE) * Math.exp(DRIFT * c.betaU * T); // average payoff
    const covered = side > 0 ? (c.single ? Math.floor(full + 1e-9) : nMax) : 0; // calls the position is big enough to write
    const backed = c.single || c.allow !== 'fund' ? covered : Math.min(covered, Math.floor((c.held || 0) / 100)); // the same, counting only calls with shares behind them where the rules need that
    const shapes = [], spreads = c.allow === 'spread' || c.allow === 'collar', collars = c.allow === 'collar' ? covered || side < 0 : c.allow === 'fund' && backed;
    const seen = new Set();
    const add = (family, legs) => { if (!legs.every(l => l?.k > 0)) return; const id = family + legs.map(l => l.q + key(l)); if (seen.has(id)) return; seen.add(id); if ( new Set(legs.map(key)).size === legs.length && !(legs.length > 1 && legs[0].k === legs[1].k)) shapes.push({ family, legs }); };
    for (const a of [0, 2.5, 5, 7.5, 10]) {
      const buy = leg(main, -side * a, 1);
      add('buy', [buy]);
      if (spreads) for (const b of [10, 15, 20]) if (b - a >= 5) add('spread', [buy, leg(main, -side * b, -1)]);
      if (collars) for (const b of [5, 7.5, 10]) add('collar', [buy, leg(other, side * b, -1)]);
    }
    if (c.chain && !shapes.length) return solve({ ...c, chain: null }); // no usable quotes near today's price
    const base = x => c.exposure * x;
    const finish = (o) => {
      let worst = 0;
      for (let i = 0; i <= 60; i++) worst = Math.max(worst, -o.pl(-side * c.drop * i / 60));
      o.worst = worst; o.meets = worst <= c.limit + 0.5; o.affordable = o.premium <= c.budget + 0.5; o.ok = o.meets && o.affordable;
      return o;
    };
    const build = (s, n) => {
      const share = s.family === 'swap' ? Math.min(1, n / full) : 0; // shares sold to make room for the calls
      const legs = s.legs.map(l => ({ ...l, price: price(l), quoted: c.quotes?.[key(l)] != null, real: c.quotes?.[key(l)] == null && fill(c.chain, l) !== null }));
      const per = legs.reduce((t, l) => t + l.q * l.price + (l.real ? 0 : SPREAD * l.price), 0); // a real bid or ask already includes the spread
      const premium = 100 * n * per + FEE * n * legs.length;
      const back = 100 * n * legs.reduce((t, l) => t + l.q * real(l), 0);
      return finish({ ...s, id: s.family + legs.map(l => l.q + key(l)).join('/'), legs, n, share, premium, cost: premium - back + share * E * (DRIFT - c.r) * T,
        pl: x => (1 - share) * base(x) - premium + 100 * n * legs.reduce((t, l) => t + l.q * intrinsic(l.type, c.S * Math.max(0, 1 + c.betaU * x), l.k), 0) });
    };
    const none = finish({ family: 'none', id: 'none', legs: [], n: 0, premium: 0, cost: 0, pl: base });
    const f = Math.min(1, Math.max(0, Math.ceil((1 - c.limit / (E * c.drop || 1)) * 20 - 1e-9) / 20));
    const trim = finish({ family: 'trim', id: 'trim', legs: [], n: 0, share: f, premium: 0, cost: f * E * (DRIFT * side - c.r * side) * T, pl: x => (1 - f) * base(x) });
    const options = shapes.map(s => { // fewest contracts that keep the loss inside the limit
      let o; const most = s.family === 'collar' && c.allow === 'fund' ? backed : nMax;
      for (let n = 1; n <= most; n++) { o = build(s, n); if (o.meets) break; } return o;
    });
    options.sort((a, b) => (b.ok - a.ok) || (a.ok ? a.cost - b.cost : (b.meets - a.meets) || (a.meets ? a.premium - b.premium : a.worst - b.worst)));
    // A collar whose written calls have no shares behind them needs margin, so it is listed but never suggested
    for (const o of options) o.uncovered = o.family === 'collar' && !c.single && 100 * o.n > side * (c.held || 0);
    // Calls on shares you own. Listed by strike and never suggested as the best hedge: writing them only softens a fall, and buying them adds to the position.
    const calls = [];
    const each = (family, offs, q, make) => { for (const k of new Set(offs.map(x => leg('call', x, q)?.k))) if (k > 0) calls.push(make({ family, legs: [{ type: 'call', k, q }] })); };
    const most = (s, ok, lim) => { let o = build(s, 1); for (let n = 2; n <= lim && ok(o); n++) { const p = build(s, n); if (s.family === 'long' && !p.affordable) break; o = p; } return o; };
    if (side > 0) {
      if (backed && c.allow !== 'buy') {
        const n = Math.min(backed, Math.max(1, Math.floor(c.wn) || backed)), ks = [0, 2.5, 5, 10].map(x => leg('call', x, -1)?.k);
        for (const k of [...new Set(c.wk > 0 ? [...ks, c.wk] : ks)].sort((a, b) => a - b)) if (k > 0) calls.push(build({ family: 'write', legs: [{ type: 'call', k, q: -1 }] }, n));
      }
      each('long', [0, 5, 10], 1, s => most(s, () => true, nMax)); // as many as the premium budget allows, up to one per 100 shares
      if (covered) each('swap', [0, 5], 1, s => most(s, o => !o.meets, covered)); // fewest that keep the loss inside the limit
    }
    return { real: !!c.chain, side, main, full, nMax, covered, backed, none, trim, options, calls, best: options.find(o => !o.uncovered), T };
  }
  // Black-Scholes value of position plus hedge before expiration: x = stock move, days left, volatility then
  function mark(c, o, x, daysLeft, atm) {
    const S = c.S * (1 + x * c.betaU), T = Math.max(daysLeft, 0.01) / 365;
    const now = o.legs.reduce((t, l) => t + l.q * (daysLeft > 0 ? bs(l.type, S, l.k, T, c.r, div(c), vol(c, atm, l.k / S, T)) : intrinsic(l.type, S, l.k)), 0);
    const stock = c.exposure * x, hedge = 100 * o.n * now - o.premium - (o.share || 0) * stock;
    return { price: S, stock, hedge, net: stock + hedge };
  }
  function greeks(c, o) {
    const T = c.days / 365, g = { delta: 0, theta: 0, vega: 0 }, vs = o.legs.map(l => midVol(c, l.type, l.k) ?? vol(c, c.atm, l.k / c.S, T)), lv = l => vs[o.legs.indexOf(l)];
    const val = (S, t, dv) => o.legs.reduce((a, l) => a + l.q * bs(l.type, S, l.k, t, c.r, div(c), lv(l) + dv), 0) * 100 * o.n;
    g.delta = (val(c.S * 1.001, T, 0) - val(c.S * 0.999, T, 0)) / (c.S * 0.002) - (o.share || 0) * c.exposure / (c.S * c.betaU);
    g.theta = val(c.S, Math.max(T - 1 / 365, 1e-5), 0) - val(c.S, T, 0);
    g.vega = val(c.S, T, 0.005) - val(c.S, T, -0.005);
    const l = o.legs[0], v = lv(l), d2 = (Math.log(c.S / l.k) + (c.r - div(c) - v * v / 2) * T) / (v * Math.sqrt(T));
    g.itm = l.type === 'put' ? cdf(-d2) : cdf(d2);
    return g;
  }
  // The numbers a covered call is judged on, measured from today's price. o is a 'write' option from solve.
  function covered(c, o) {
    const K = o.legs[0].k, sh = 100 * o.n, per = -o.premium / sh;
    return { K, sh, per, premium: -o.premium, cushion: per / c.S, breakeven: c.S - per, sale: K + per, max: sh * (K - c.S + per), chance: greeks(c, o).itm };
  }
  // How much of a portfolio's risk each position creates over the next `days`. items: [{t, value, beta, vol, jump}], vol a year and jump one day, both in %.
  // Positions move together through the market only. The rest of each stock's movement, and its earnings day, are its own.
  function risk(items, days, marketVol) {
    const T = days / 365, own = x => { const m = Math.min(Math.abs(x.beta) * marketVol, .95 * x.vol); return { m: x.value * m * Math.sign(x.beta), t: x.t, value: x.value, s2: (x.vol * x.vol - m * m) * T + x.jump * x.jump }; };
    const P = items.map(own), market = P.reduce((a, p) => a + p.m, 0), held = {};
    for (const p of P) held[p.t] = (held[p.t] || 0) + p.value; // two lots of one stock move as one
    const part = P.map(p => p.m * market * T + p.value * held[p.t] * p.s2), sum = part.reduce((a, b) => a + b, 0);
    return { sd: Math.sqrt(Math.max(0, sum)) / 100, shares: part.map(x => sum > 0 ? x / sum : 0) };
  }
  return { solve, risk, atmVol, implied, mark, covered, greeks, bs, iv, cdf, SPREAD, FEE, DRIFT, VOLSHARE };
})();
if (typeof module !== 'undefined') module.exports = Hedge;
