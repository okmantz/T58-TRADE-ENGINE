/* Settings, journal and saved bias (localStorage). */
(function (T) {
  'use strict';
  const KEY = 't58.v1';
  const defaults = () => ({
    profile: { name: '', account: 50000, riskPct: 0.5, instrument: 'MES', tf: '1' },
    strategyId: 'm15pro', custom: [],
    on: { structure: true, internal: false, ob: true, fvg: true, liquidity: true, sessions: true, fib: false, volume: false },
    showPlan: true, obMode: 'script', refine: true, liveSeconds: 15, alerts: true,
    indicators: [
      { type: 'ema', period: 20, color: '#e8c268', on: true },
      { type: 'ema', period: 50, color: '#34d399', on: true },
      { type: 'ema', period: 200, color: '#f472b6', on: true }],
    news: [], crop: { l: 0.02, t: 0.1, r: 0.14, b: 0.08 }, colors: null, bias: {}, journal: []
  });
  let data;
  function load() { const d = defaults(); try { const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    data = { ...d, ...s, profile: { ...d.profile, ...s.profile }, on: { ...d.on, ...s.on } }; } catch (e) { data = d; } return data; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; } }
  function reset() { data = defaults(); save(); return data; }
  function replace(obj) { localStorage.setItem(KEY, JSON.stringify(obj)); return load(); }
  const strategies = () => [...T.PRESETS, ...data.custom];
  const strategy = () => strategies().find(s => s.id === data.strategyId) || T.PRESETS[0];
  /* point values per 1.00 of price */
  const INSTRUMENTS = { ES: 50, MES: 5, NQ: 20, MNQ: 2, GC: 100, MGC: 10, Other: 1 };
  function contracts(plan, price) { const p = data.profile; if (!price) return null;
    const risk = Math.abs(price(plan.entry) - price(plan.stop)), budget = p.account * p.riskPct / 100, per = risk * INSTRUMENTS[p.instrument];
    return { qty: per > 0 ? Math.floor(budget / per) : 0, budget, per, points: risk }; }
  function newsState(now, confirmed) { const d = T.ny(now).day, m = T.ny(now).min;
    for (const n of data.news.filter(n => n.date === d)) {
      if (!n.before) return 'blocked'; if (m < +n.before.slice(0, 2) * 60 + +n.before.slice(3)) return 'blocked'; }
    return confirmed === d ? 'clear' : 'unconfirmed'; }
  T.store = { load, save, reset, replace, get: () => data, strategies, strategy, INSTRUMENTS, contracts, newsState };

  /* One analysis path shared by the app and the Android overlay. */
  T.run = function (bars, opts) {
    const d = data, now = opts.now || Date.now(), tf = opts.tf || d.profile.tf, inst = d.profile.instrument;
    const A = T.analyze(bars, { ob: { mode: d.obMode, refine: d.refine } });
    const saved = d.bias[inst];
    let bias = null;
    if (opts.biasOverride) bias = { dir: opts.biasOverride, source: 'your manual setting' };
    else if (tf !== '15' && saved && now - saved.at < 2 * 3600e3 && now >= saved.at - 60e3)
      bias = { dir: saved.dir, source: `M15 scan ${Math.max(0, Math.round((now - saved.at) / 60e3))} min ago` };
    if (tf === '15' && A.main.bias && opts.remember !== false) { d.bias[inst] = { dir: A.main.bias, at: now }; save(); }
    const E = T.evaluate(A, strategy(), { tf, bias, now, timed: bars[0] && bars[0].t != null, news: opts.demo ? 'clear' : newsState(now, d.newsOk) });
    return { A, E };
  };
  /* Screenshots have no timestamps: the newest candle is treated as "now". */
  T.stamp = function (bars, tf, end) { const ms = +tf * 60e3, last = Math.floor(end / ms) * ms;
    return bars.map((b, i) => ({ ...b, t: last - (bars.length - 1 - i) * ms })); };
})(window.T58 = window.T58 || {});
