/* Strategy evaluation. A strategy = list of rules (required / bonus) + settings. */
(function (T) {
  'use strict';
  const RULES = {
    bias: { name: 'M15 pro-trend bias', hint: 'Direction comes from 15-minute structure' },
    aoi: { name: 'Strong POI or liquidity sweep', hint: 'Session / previous-day sweep, or an order block with a structure break' },
    trigger: { name: 'M1–M5 CHoCH / BOS with bias', hint: 'Fresh break on the entry chart' },
    zone: { name: 'M1–M5 OB or FVG entry', hint: 'Unmitigated zone to enter from' },
    rr: { name: 'Reward meets minimum R', hint: 'Target is the opposing swing extreme' },
    window: { name: 'Inside execution window', hint: 'New York time' },
    news: { name: 'News is clear', hint: 'No CPI / NFP / FOMC session' },
    pd: { name: 'Premium / discount (50%+)', hint: 'Longs in discount, shorts in premium' },
    fib: { name: 'Fib 0.5 / 0.618 / 0.786 reaction', hint: 'Entry zone or recent wick at a key retracement' },
    ema: { name: '20/50 EMA bounce, 200 aligned', hint: 'Needs 200+ candles on screen' },
    trend200: { name: 'Price on the right side of 200 EMA', hint: 'Needs 200+ candles' },
    emacross: { name: '20 EMA over/under 50 EMA', hint: 'Momentum alignment' },
    rsi: { name: 'RSI not stretched', hint: 'Long below 70, short above 30' },
    sweep: { name: 'Session liquidity sweep', hint: 'Sweep is mandatory, a POI alone is not enough' }
  };
  const PRESETS = [
    { id: 'm15pro', name: 'M15 Pro Trend Intraday', builtin: true, desc: 'Your playbook: M15 bias, POI or sweep, M1–M5 entry, 1:3 minimum.',
      rules: { bias: 'req', aoi: 'req', trigger: 'req', zone: 'req', rr: 'req', window: 'req', news: 'req', pd: 'bonus', fib: 'bonus', ema: 'bonus' },
      minRR: 3, from: '02:00', to: '10:00' },
    { id: 'sweep', name: 'Session Sweep Reversal', builtin: true, desc: 'Sweep, structure shift, zone entry.',
      rules: { sweep: 'req', trigger: 'req', zone: 'req', rr: 'req', window: 'req', news: 'req', pd: 'bonus' },
      minRR: 2, from: '02:00', to: '11:00' },
    { id: 'emapb', name: 'EMA Trend Pullback', builtin: true, desc: 'Trend continuation from the 20/50 EMA.',
      rules: { emacross: 'req', zone: 'req', rr: 'req', trend200: 'bonus', ema: 'bonus', rsi: 'bonus' },
      minRR: 2, from: '00:00', to: '23:59' }
  ];
  const hm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);

  function inWindow(s, now) { const m = T.ny(now).min, a = hm(s.from), b = hm(s.to); return a <= b ? m >= a && m < b : m >= a || m < b; }

  function setupTag(sweep, now) {
    if (!sweep) return null; const m = T.ny(now).min, lv = sweep.name.split(' ')[0];
    if (m >= 7 * 60 && m < 11 * 60 && (lv === 'LDN' || lv === 'Asia')) return 'NY sweep ' + lv;
    if (m >= 2 * 60 && m < 5 * 60 && lv === 'Asia') return 'LDN sweep Asia';
    return 'Swept ' + sweep.name;
  }

  /* ctx: {tf, bias:{dir,source}|null, now, news:'clear'|'blocked'|'unconfirmed', timed:boolean} */
  function evaluate(A, S, ctx) {
    const b = A.bars, n = b.length, last = b[n - 1], a = A.atr[n - 1] || (last.h - last.l) || 1;
    const usesBias = !!S.rules.bias;
    let dir = 0, biasSrc = '';
    if (ctx.bias && ctx.bias.dir) { dir = ctx.bias.dir; biasSrc = ctx.bias.source; }
    else if (!usesBias || ctx.tf === '15') { dir = A.main.bias; biasSrc = ctx.tf === '15' ? 'this M15 chart' : 'this chart'; }
    if (!usesBias && S.rules.emacross && A.ema50[n - 1] != null) { dir = A.ema20[n - 1] > A.ema50[n - 1] ? 1 : -1; biasSrc = '20/50 EMA'; }
    const guess = dir || A.main.bias || 1;

    const fresh = (i, k) => i >= n - k;
    const sweep = [...A.liq.sweeps].reverse().find(s => s.dir === guess && fresh(s.i, 40));
    const trigger = [...A.main.events, ...A.internal.events].filter(e => e.dir === guess && fresh(e.i, 20)).sort((x, y) => y.i - x.i)[0];

    /* entry zone: nearest live OB/FVG on the correct side */
    const zones = [...A.obs.map(z => ({ ...z, kind: 'OB' })), ...A.fvgs.map(z => ({ ...z, kind: 'FVG' }))]
      .filter(z => z.dir === guess && z.dead === null && fresh(z.born, 120) && (z.top - z.bot) < 4 * a &&
        (guess === 1 ? z.bot < last.c : z.top > last.c));
    const dist = (z) => guess === 1 ? Math.max(0, last.c - z.top) : Math.max(0, z.bot - last.c);
    zones.sort((x, y) => (dist(x) - dist(y)) || ((y.kind === 'OB') - (x.kind === 'OB')) || (y.born - x.born));
    const zone = zones.find(z => dist(z) < 6 * a) || null;

    let plan = null;
    const look = b.slice(Math.max(0, n - 150));
    const hi = Math.max(...look.map(x => x.h)), lo = Math.min(...look.map(x => x.l));
    if (zone) {
      const entry = guess === 1 ? Math.min(last.c, zone.top) : Math.max(last.c, zone.bot);
      let edge = guess === 1 ? zone.bot : zone.top;
      if (sweep && Math.abs(sweep.extreme - edge) < 1.5 * a) edge = guess === 1 ? Math.min(edge, sweep.extreme) : Math.max(edge, sweep.extreme);
      let stop = edge - guess * 0.15 * a;
      /* a stop inside normal candle noise inflates R:R, so keep at least half an ATR */
      if ((entry - stop) * guess < 0.5 * a) stop = entry - guess * 0.5 * a;
      const target = guess === 1 ? hi : lo;
      const risk = (entry - stop) * guess, reward = (target - entry) * guess;
      if (risk > 0) {
        const sw = [...A.main.swings].reverse().find(s => s.high === (guess === 1) && (s.price - entry) * guess > 0);
        plan = { dir: guess, entry, stop, target, risk, rr: Math.max(0, reward / risk), partial: entry + (target - entry) / 2,
          breakeven: sw ? sw.price : null, zone, market: dist(zone) === 0 };
      }
    }

    const ret = (p) => (hi - lo) ? (guess === 1 ? (hi - p) : (p - lo)) / (hi - lo) : 0;
    const have200 = A.ema200[n - 1] != null;
    const recent = b.slice(-6), R = {};
    const set = (k, status, note) => (R[k] = { key: k, status, note });

    if (!dir) set('bias', 'wait', 'Scan the M15 chart first, or set the bias manually');
    else set('bias', 'pass', `${dir === 1 ? 'Bullish' : 'Bearish'} from ${biasSrc}${ctx.tf === '15' ? ' · ' + T.phase(A.main) : ''}`);

    const strong = zone && zone.kind === 'OB' && zone.strong;
    set('aoi', sweep || strong ? 'pass' : 'fail', sweep ? `${setupTag(sweep, ctx.now)}` : strong ? 'Strong order block' : 'No sweep or strong POI');
    set('sweep', !ctx.timed ? 'wait' : sweep ? 'pass' : 'fail', sweep ? setupTag(sweep, ctx.now) : 'No recent session sweep');

    if (usesBias && ctx.tf === '15') set('trigger', 'wait', 'Now scan your M1 or M5 chart');
    else set('trigger', trigger ? 'pass' : 'fail', trigger ? `${trigger.type} ${n - 1 - trigger.i} candles ago` : 'No fresh break in bias direction');

    if (usesBias && ctx.tf === '15') set('zone', 'wait', 'Refine the entry on M1–M5');
    else set('zone', zone ? 'pass' : 'fail', zone ? `${zone.kind}${zone.strong ? ' (strong)' : ''} · ${plan && plan.market ? 'price is in it' : 'waiting for retrace'}` : 'No live zone nearby');

    set('rr', plan && plan.rr >= S.minRR ? 'pass' : 'fail', plan ? `1:${plan.rr.toFixed(1)} (need 1:${S.minRR})` : 'No trade plan yet');
    set('window', inWindow(S, ctx.now) ? 'pass' : 'fail', `${S.from}–${S.to} ET`);
    set('news', ctx.news === 'clear' ? 'pass' : ctx.news === 'blocked' ? 'fail' : 'wait',
      ctx.news === 'clear' ? 'Confirmed clear' : ctx.news === 'blocked' ? 'News day on your calendar' : 'Tap “News is clear” after checking');
    const r = plan ? ret(plan.entry) : null;
    set('pd', plan && r >= 0.5 ? 'pass' : 'fail', plan ? `${Math.round(r * 100)}% retracement` : '—');
    const fibHit = plan && [plan.entry, ...recent.map(x => guess === 1 ? x.l : x.h)]
      .map(ret).some(v => [0.5, 0.618, 0.786].some(f => Math.abs(v - f) < 0.035));
    set('fib', fibHit ? 'pass' : 'fail', fibHit ? 'Reacting at a key level' : 'No key-level reaction');
    const e20 = A.ema20[n - 1], e50 = A.ema50[n - 1], e200 = A.ema200[n - 1];
    const bounce = recent.some((x, k) => { const i = n - recent.length + k;
      return [A.ema20[i], A.ema50[i]].some(e => e != null && x.l <= e && x.h >= e && (x.c - e) * guess > 0); });
    set('ema', !have200 ? 'na' : bounce && (last.c - e200) * guess > 0 ? 'pass' : 'fail', !have200 ? 'Fewer than 200 candles visible' : !bounce ? 'No bounce' : (last.c - e200) * guess > 0 ? 'Bounce with 200 EMA aligned' : 'Bounce, but wrong side of 200 EMA');
    set('trend200', !have200 ? 'na' : (last.c - e200) * guess > 0 ? 'pass' : 'fail', !have200 ? 'Fewer than 200 candles visible' : '200 EMA');
    set('emacross', e50 == null ? 'na' : (e20 - e50) * guess > 0 ? 'pass' : 'fail', e50 == null ? 'Fewer than 50 candles' : '20 vs 50 EMA');
    const rv = A.rsi[n - 1];
    set('rsi', rv == null ? 'na' : (guess === 1 ? rv < 70 : rv > 30) ? 'pass' : 'fail', rv == null ? '—' : 'RSI ' + Math.round(rv));

    const rules = Object.keys(S.rules).filter(k => R[k] && S.rules[k] !== 'off').map(k => ({ ...R[k], name: RULES[k].name, required: S.rules[k] === 'req' }));
    const req = rules.filter(x => x.required), passed = req.filter(x => x.status === 'pass').length;
    const bonus = rules.filter(x => !x.required && x.status === 'pass').length;
    const enough = n >= 30;
    const valid = enough && !!plan && !!dir && req.every(x => x.status === 'pass');
    const missing = req.filter(x => x.status !== 'pass');
    return {
      verdict: valid ? (plan.dir === 1 ? 'LONG' : 'SHORT') : 'WAIT',
      grade: valid ? (bonus >= 2 ? 'A' : bonus === 1 ? 'B' : 'C') : null,
      dir, rules, passed, total: req.length, bonus, plan: dir ? plan : null,
      tag: setupTag(sweep, ctx.now), phase: T.phase(A.main), candles: n,
      reason: !enough ? `Only ${n} candles read. Zoom out to show at least 30.` :
        valid ? (plan.market ? 'All required rules pass. Price is at the zone.' : 'All required rules pass. Place a limit at the zone; do not chase.') :
        missing.length ? 'Missing: ' + missing.map(x => x.name).join(', ') + '.' : 'No usable entry zone yet.'
    };
  }
  Object.assign(T, { RULES, PRESETS, evaluate, inWindow });
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
