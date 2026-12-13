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
    news: [], crop: { l: 0.02, t: 0.1, r: 0.14, b: 0.08 }, colors: null, bias: {}, journal: [],
    view: 'clean', orb: { ...T.ORB_DEFAULTS }, limits: { maxTrades: 3, maxLossR: 2 },
    priceAlerts: [], trade: null, lastSetup: '', autoTrade: true,
    email: { on: false, url: '', token: '' }, sound: true,
    obAligned: true, tfRead: {}, hist: {}, lastSig: {}, push: { on: false, topic: '' }, follow: true, dtr: { entry: 'confirmed', macro: {}, news: {}, h4: {}, m30: {} }
  });
  let data;
  function load() { const d = defaults(); try { const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    data = { ...d, ...s };
    for (const k of ['profile', 'on', 'orb', 'limits', 'email', 'dtr', 'push']) data[k] = { ...d[k], ...s[k] }; } catch (e) { data = d; } return data; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; } }
  function reset() { data = defaults(); save(); return data; }
  function replace(obj) { localStorage.setItem(KEY, JSON.stringify(obj)); return load(); }
  const strategies = () => [...T.PRESETS, ...data.custom];
  const strategy = () => { const s = strategies().find(s => s.id === data.strategyId) || T.PRESETS.find(s => s.id === 'm15pro');
    /* the ORB window and reward follow the ORB settings */
    if (s.type !== 'orb') return s;
    return { ...s, from: data.orb.open, minRR: +data.orb.targetR }; };
  const TICKS = { ES: 0.25, MES: 0.25, NQ: 0.25, MNQ: 0.25, GC: 0.1, MGC: 0.1 };
  /* Turns chart pixel values into instrument prices. `scale` = {m, b, decimals}: price = b + m * v. */
  function pricer(scale) {
    if (!scale) return null;
    const tick = TICKS[data.profile.instrument], dec = tick ? 2 : Math.max(2, scale.decimals || 0);
    const num = (v) => { const p = scale.b + scale.m * v; return tick ? Math.round(p / tick) * tick : +p.toFixed(dec); };
    const fmt = (v) => num(v).toFixed(dec);
    return Object.assign(fmt, { num, fmt: (p) => p.toFixed(dec), pixel: scale.m, decimals: dec });
  }
  /* trades logged today (New York trading day) and their result in R */
  function today(now) {
    const day = T.tradeDay(now), j = data.journal.filter(x => T.tradeDay(x.at) === day);
    const net = j.reduce((s, x) => s + (x.result === 'win' ? x.rr : x.result === 'loss' ? -1 : 0), 0);
    const L = data.limits, hit = (L.maxTrades > 0 && j.length >= L.maxTrades) ? 'Daily trade limit reached' : (L.maxLossR > 0 && net <= -L.maxLossR) ? 'Daily loss limit reached' : null;
    return { count: j.length, net, stop: hit };
  }
  /* point values per 1.00 of price */
  const INSTRUMENTS = { ES: 50, MES: 5, NQ: 20, MNQ: 2, GC: 100, MGC: 10, Other: 1 };
  function contracts(plan, price) { const p = data.profile; if (!price) return null;
    const risk = Math.abs(price(plan.entry) - price(plan.stop)), budget = p.account * p.riskPct / 100, per = risk * INSTRUMENTS[p.instrument];
    return { qty: per > 0 ? Math.floor(budget / per) : 0, budget, per, points: risk }; }
  function newsState(now, confirmed) { const d = T.ny(now).day, m = T.ny(now).min;
    for (const n of data.news.filter(n => n.date === d)) {
      if (!n.before) return 'blocked'; if (m < +n.before.slice(0, 2) * 60 + +n.before.slice(3)) return 'blocked'; }
    return confirmed === d ? 'clear' : 'unconfirmed'; }
  T.store = { load, save, reset, replace, get: () => data, strategies, strategy, pricer, today, INSTRUMENTS, contracts, newsState };

  /* One analysis path shared by the app and the Android overlay. */
  T.run = function (bars, opts) {
    const d = data, now = opts.now || Date.now(), tf = opts.tf || d.profile.tf, inst = d.profile.instrument;
    const A = T.analyze(bars, { ob: { mode: d.obMode, refine: d.refine, aligned: d.obAligned } });
    const sc = opts.scale;
    /* the demo never touches what you recorded for DTR */
    const dtr = opts.demo ? demoDtr(d.dtr, inst, now, bars) : d.dtr;
    const saved = d.bias[inst];
    let bias = null;
    if (opts.biasOverride) bias = { dir: opts.biasOverride, source: 'your manual setting' };
    else if (tf !== '15' && saved && now - saved.at < 2 * 3600e3 && now >= saved.at - 60e3)
      bias = { dir: saved.dir, source: `M15 scan ${Math.max(0, Math.round((now - saved.at) / 60e3))} min ago` };
    if (tf === '15' && A.main.bias && opts.remember !== false) { d.bias[inst] = { dir: A.main.bias, at: now }; save(); }
    const st = strategy(), remember = opts.remember !== false;
    const E = T.evaluate(A, st, { tf: opts.demo && st.type === 'dtr' ? '3' : tf, bias, now, orb: d.orb, dtr, inst, remember: remember && !opts.demo,
      toPrice: sc ? (v) => sc.b + sc.m * v : null, toBar: sc ? (p) => (p - sc.b) / sc.m : null, timed: bars[0] && bars[0].t != null, news: opts.demo ? 'clear' : newsState(now, d.newsOk) });
    if (remember && !opts.demo && !opts.biasOverride && bars.length >= 30) {
      (d.tfRead[inst] = d.tfRead[inst] || {})[tf] = { bias: A.main.bias, streak: A.main.streak, at: now }; save(); }
    E.study = T.studyOf ? T.studyOf(st) : null; E.tf = String(tf);
    if (remember && !opts.demo) E.change = noteChange(d, inst + '|' + tf + '|' + st.id, E, now, sc);
    return { A, E };
  };
  /* Says why a call changed since the last scan of the same chart, so a flip is never silent. */
  const label = (E) => E.verdict !== 'WAIT' ? E.verdict : E.plan ? 'WATCH ' + (E.plan.dir === 1 ? 'LONG' : 'SHORT') : 'WAIT';
  function noteChange(d, key, E, now, sc) {
    const prev = (d.lastSig || (d.lastSig = {}))[key], cur = label(E);
    const rules = {}; for (const r of E.rules) rules[r.key || r.name] = { s: r.status, n: r.name };
    d.lastSig[key] = { label: cur, dir: E.plan ? E.plan.dir : 0, entry: E.plan ? E.plan.entry : null, rules, at: now };
    save();
    if (!prev || prev.label === cur || now - prev.at > 4 * 3600e3 || now < prev.at) return null;
    const moved = Object.entries(rules).filter(([k, r]) => prev.rules[k] && prev.rules[k].s !== r.s).map(([, r]) => r.n);
    const flip = prev.dir && E.plan && prev.dir !== E.plan.dir;
    return { from: prev.label, to: cur, flip: !!flip,
      why: moved.length ? 'Changed: ' + moved.slice(0, 3).join(', ') : flip ? 'New candles changed the structure' : 'New candles changed the setup' };
  }
  /* Screenshot candles -> the history the strategy runs on.
     raw: pixel candles from T.vision.read; o: {scale (pixel scale from the axis), tf, now, inst, fresh}.
     With a price scale, candles go into the candle memory (js/history.js), so zooming or scrolling
     the chart never changes what the strategy sees. Without one, only the screen can be used. */
  T.prepare = function (raw, o) {
    const d = data, tf = String(o.tf || d.profile.tf), inst = o.inst || d.profile.instrument, now = o.now || Date.now();
    if (!o.scale || !T.history) return { bars: T.stamp(raw, tf, now), offset: 0, mode: 'screen', scale: o.scale || null, screen: o.scale || null,
      note: o.scale ? '' : 'Price labels not read, so only the candles on screen are used. Zooming can change the read.' };
    const m = T.history.merge(d, T.history.keyOf(inst, tf), T.history.toPrices(raw, o.scale), { tf, now, fresh: o.fresh });
    save();
    return { ...m, scale: { m: 1, b: 0, decimals: o.scale.decimals, n: o.scale.n, manual: o.scale.manual }, screen: o.scale };
  };
  function demoDtr(real, inst, now, bars) {
    const at = now - 60e3, last = bars[bars.length - 1].c;
    return { entry: real.entry, macro: { [inst]: { dir: 1, strength: 'strong', at } }, news: { [inst]: { day: T.ny(now).day, v: 'support' } },
      h4: { [inst]: { phase: 'active', dir: 1, at, source: 'demo' } }, m30: { [inst]: { dir: 1, at, swings: [], areas: [{ mid: last - 15, half: 4 }] } } };
  }
  /* Screenshots have no timestamps: the newest candle is treated as "now". */
  T.stamp = function (bars, tf, end) { const ms = +tf * 60e3, last = Math.floor(end / ms) * ms;
    return bars.map((b, i) => ({ ...b, t: last - (bars.length - 1 - i) * ms })); };
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
