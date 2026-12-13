/* DTR Method: Macro (you) -> H4 phase -> M30 body midpoints -> M3 displacement, 0.50, closed candle.
   Source: DTR textbook v3.0 / student handbook v1.0 (see Resources).
   The handbook leaves "meaningful" candles, area width and stop buffer to judgment; the numbers in
   TUNE are this app's defaults for those, and are the only invented values. */
(function (T) {
  'use strict';
  const TUNE = {
    m30Body: 1.2,      /* M30 candle body at least this multiple of the recent average body */
    m30Solid: 0.6,     /* body as a share of the candle's range (small wicks) */
    areaHalf: 0.2,     /* reaction area: midpoint +/- this share of the body */
    legAtr: 3,         /* M3 displacement covers at least this many ATRs */
    legEff: 0.6,       /* net progress / sum of candle bodies (little overlap) */
    legBars: 25,       /* longest leg */
    stopAtr: 0.05,     /* buffer beyond the confirmation candle wick */
    minTargetR: 1,     /* skip objectives closer than this */
    freshBars: 3       /* a signal older than this many closed candles is stale */
  };
  const H4_HOURS = 12, M30_HOURS = 24;
  const PHASES = { active: 'Active delivery', retrace: 'Retracement', resume: 'Potential resumption', unclear: 'Unclear' };

  /* Mirror bearish charts so every test below reads as a buy. */
  const mirror = (b, dir) => dir === 1 ? b : b.map(x => ({ ...x, o: -x.o, c: -x.c, h: -x.l, l: -x.h }));
  const top = (x) => Math.max(x.o, x.c), bottom = (x) => Math.min(x.o, x.c);

  /* Meaningful macro-aligned candles that have not been closed through. */
  function m30Candles(bars, dir) {
    const b = mirror(bars, dir), out = [];
    for (let i = 5; i < b.length; i++) {
      const x = b[i], body = x.c - x.o, range = x.h - x.l;
      if (body <= 0 || !range) continue;
      const prior = b.slice(Math.max(0, i - 20), i), avg = prior.reduce((s, p) => s + Math.abs(p.c - p.o), 0) / prior.length;
      if (body < TUNE.m30Body * avg || body / range < TUNE.m30Solid) continue;
      if (b.slice(i + 1).some(p => p.c < x.o)) continue;
      out.push({ i, mid: (x.o + x.c) / 2 * dir, half: body * TUNE.areaHalf });
    }
    return out.slice(-4);
  }

  /* H4 phase from closed candles, relative to the macro direction. */
  function h4Phase(bars, dir) {
    const b = mirror(bars, dir), n = b.length;
    if (n < 4) return 'unclear';
    const x = b[n - 1], p = b[n - 2];
    if (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) return 'resume';
    return x.c > b[n - 4].c ? 'active' : 'retrace';
  }

  /* Latest strong directional leg, body extreme to body extreme. Returns bar indexes of origin and end. */
  function displacement(bars, dir, atr) {
    const b = mirror(bars, dir), n = b.length;
    for (let e = n - 1; e >= Math.max(1, n - 60); e--) {
      if (b[e].c <= b[e].o) continue;
      if (e + 1 < n && top(b[e + 1]) > top(b[e])) continue;
      let best = null, low = bottom(b[e]), lowAt = e, path = Math.abs(b[e].c - b[e].o), strong = path >= atr[e];
      for (let s = e - 1; s >= Math.max(0, e - TUNE.legBars); s--) {
        if (top(b[s]) > top(b[e])) break;
        const body = Math.abs(b[s].c - b[s].o);
        path += body; if (b[s].c - b[s].o >= atr[e]) strong = true;
        if (bottom(b[s]) < low) { low = bottom(b[s]); lowAt = s; }
        const move = top(b[e]) - low;
        if (lowAt === s && strong && move >= TUNE.legAtr * atr[e] && move / path >= TUNE.legEff && (!best || move > best.move)) best = { s, e, move };
      }
      if (best) return { s: best.s, e: best.e, origin: bottom(b[best.s]) * dir, end: top(b[best.e]) * dir, mid: (bottom(b[best.s]) + top(b[best.e])) / 2 * dir };
    }
    return null;
  }

  const age = (at, now) => { const m = Math.max(0, Math.round((now - at) / 60e3)); return m < 60 ? m + 'm ago' : Math.floor(m / 60) + 'h ago'; };

  /* What the user has recorded for this instrument. */
  function context(dtr, inst, now) {
    const macro = dtr.macro[inst] || null, dir = macro ? macro.dir : 0;
    const news = dtr.news[inst], h4 = dtr.h4[inst], m30 = dtr.m30[inst];
    return {
      macro, dir,
      news: news && news.day === T.ny(now).day ? news.v : null,
      h4: h4 && h4.dir === dir && now - h4.at < H4_HOURS * 3600e3 ? h4 : null,
      m30: m30 && m30.dir === dir && now - m30.at < M30_HOURS * 3600e3 ? m30 : null
    };
  }

  /* ctx: {tf, now, dtr: the saved DTR settings, inst, toPrice(barValue), toBar(price), remember} */
  function evaluate(A, S, ctx) {
    const bars = A.bars, n = bars.length, now = ctx.now, tf = String(ctx.tf), d = ctx.dtr;
    const closed = bars.slice(0, -1), last = bars[n - 1];   /* the newest candle is still forming */
    let K = context(d, ctx.inst, now);
    const dir = K.dir, priced = !!ctx.toPrice;
    let saved = null;

    /* the H4 and M30 scans record what later M3 scans use */
    if (dir && ctx.remember && n >= 30) {
      if (tf === '240') { d.h4[ctx.inst] = { phase: h4Phase(closed, dir), dir, at: now, source: 'H4 scan' }; saved = 'h4'; }
      if (tf === '30' && priced) {
        const found = m30Candles(closed, dir);
        const s = T.structure(closed), swings = s.swings.filter(w => w.high === (dir === 1)).slice(-6).map(w => ctx.toPrice(w.price));
        d.m30[ctx.inst] = { dir, at: now, swings, areas: found.map(z => ({ mid: ctx.toPrice(z.mid), half: Math.abs(ctx.toPrice(z.mid + z.half) - ctx.toPrice(z.mid)) })) };
        saved = 'm30';
      }
      K = context(d, ctx.inst, now);
    }

    const R = {}, set = (k, status, note) => (R[k] = { status, note });
    const word = dir === 1 ? 'Bullish' : 'Bearish';
    set('dtrMacro', dir ? 'pass' : 'wait', dir ? `${word} · ${K.macro.strength} · set ${age(K.macro.at, now)}` : 'Set your macro direction first');
    const opposed = K.news === 'oppose', weak = K.macro && K.macro.strength === 'weak';
    set('dtrNews', !K.news ? 'wait' : opposed && weak ? 'fail' : 'pass', !K.news ? "Mark today's news: supports, opposes or nothing" :
      opposed ? (weak ? 'Weak bias with opposing news: reassess before trading' : 'Opposing news: expect a retracement') : K.news === 'support' ? 'Supports the bias' : 'No major catalyst');
    const phase = K.h4 ? K.h4.phase : null;
    set('dtrH4', phase && phase !== 'unclear' ? 'pass' : 'wait', phase ? `${PHASES[phase]} (${K.h4.source}, ${age(K.h4.at, now)})` : 'Scan your H4 chart or pick the phase');

    const areas = K.m30 && priced ? K.m30.areas.map(z => ({ mid: ctx.toBar(z.mid), half: Math.abs(ctx.toBar(z.mid + z.half) - ctx.toBar(z.mid)) })) : [];
    const exec = tf === '3';
    let leg = null, plan = null, signal = null, room = [];
    const a = closed.length ? A.atr[closed.length - 1] : 0;
    if (dir && exec && n >= 30) leg = displacement(closed, dir, A.atr);

    let reached = null;
    if (areas.length) {
      const span = bars.slice(leg ? leg.s : Math.max(0, n - 20)), hi = Math.max(...span.map(x => x.h)), lo = Math.min(...span.map(x => x.l));
      reached = areas.find(z => lo <= z.mid + z.half && hi >= z.mid - z.half) || null;
    }
    set('dtrM30', reached ? 'pass' : 'wait', !priced ? 'Price labels needed to compare charts (tap Set prices)' : !K.m30 ? 'Scan your M30 chart' :
      !areas.length ? 'No meaningful M30 candle found. Wait' : reached ? 'Price reached an M30 midpoint area' : 'Price has not reached a saved M30 area');

    let dispNote = exec ? 'No meaningful displacement yet' : 'Scan your M3 chart';
    let retNote = 'Waiting for displacement', closeNote = 'Waiting for the 0.50 retracement', invalid = false, touch = -1, direct = false;
    if (leg) {
      const b = mirror(closed, dir), mid = leg.mid * dir, origin = leg.origin * dir;
      dispNote = `${b.length - 1 - leg.e} closed candles ago, ${leg.e - leg.s + 1} candles long`;
      invalid = b.slice(leg.e + 1).some(x => x.c < origin);
      for (let k = leg.e + 1; k < b.length; k++) if (b[k].l <= mid) { touch = k; break; }
      retNote = invalid ? 'Price closed past the leg origin. Wait for a new displacement' : touch < 0 ? 'Not retraced to 0.50. Do not chase' : 'Touched 0.50';
      direct = d.entry === 'direct' && phase === 'active';
      if (touch >= 0 && !invalid) {
        if (direct) signal = touch;
        else for (let k = b.length - 1; k >= touch; k--) {
          const x = b[k];
          if (x.c > x.o && x.c >= mid && (x.l <= mid || (k > 0 && b[k - 1].c < mid))) { signal = k; break; }
        }
        closeNote = signal == null ? 'Waiting for a candle to close back in your direction' : direct ? 'Direct entry: the touch candle has closed' : 'Confirmation candle closed';
      }
    }

    if (signal != null) {
      const b = mirror(bars, dir), x = b[signal], entry = x.c, stop = x.l - TUNE.stopAtr * a, risk = entry - stop;
      if (risk > 0) {
        const past = T.structure(b.slice(0, signal + 1)).swings.filter(w => w.high).map(w => w.price);
        const liq = past.concat(leg.end * dir, K.m30 && priced ? K.m30.swings.map(p => ctx.toBar(p) * dir) : []);
        room = [...new Set(liq)].filter(t => t - entry >= TUNE.minTargetR * risk).sort((p, q) => p - q);
        const after = b.slice(signal + 1);
        const stopped = after.some(y => y.l <= stop), run = (b[b.length - 1].c - entry) / risk;
        const hit = room.length && after.some(y => y.h >= room[0]);
        const stale = closed.length - 1 - signal >= TUNE.freshBars;
        if (stopped) closeNote = 'Stop level already traded';
        else if (hit) closeNote = 'Target already reached';
        else if (stale) closeNote = 'That signal is old. Wait for a new one';
        else if (run > 0.5) closeNote = `Price ran ${run.toFixed(1)}R past entry. Do not chase`;
        const fresh = !stopped && !hit && !stale && run <= 0.5;
        if (!fresh) signal = null;
        else if (room.length) {
          const target = room[0], half = (entry + target) / 2;
          plan = { dir, entry: entry * dir, stop: stop * dir, target: target * dir, risk, rr: (target - entry) / risk,
            partial: half * dir, beAt: half * dir, breakeven: null, market: true, others: room.slice(1, 3).map(t => t * dir) };
        }
      }
    }
    set('dtrDisp', leg ? 'pass' : exec ? 'fail' : 'wait', dispNote);
    set('dtrRetrace', invalid ? 'fail' : touch >= 0 ? 'pass' : 'wait', retNote);
    set('dtrClose', signal != null ? 'pass' : 'wait', closeNote);
    set('dtrRoom', plan ? 'pass' : signal != null ? 'fail' : 'wait', plan ? `Opposing liquidity at 1:${plan.rr.toFixed(1)}` : signal != null ? 'No realistic room to a target' : 'Checked once a candle confirms');

    /* bonus: what the handbook calls preferred */
    let broke = false;
    if (leg) {
      const b = mirror(closed, dir), prior = T.structure(b.slice(0, leg.s + 1)).swings.filter(w => w.high).pop();
      broke = !!prior && b.slice(leg.s, leg.e + 1).some(x => x.c > prior.price);
    }
    set('dtrBreak', broke ? 'pass' : leg ? 'fail' : 'wait', broke ? 'Displacement closed beyond structure' : 'No structural break (allowed)');
    set('dtrSupport', phase === 'active' || phase === 'resume' ? 'pass' : phase ? 'fail' : 'wait', phase === 'retrace' ? 'H4 still retracing' : phase ? PHASES[phase] : '—');
    const over = leg && areas.some(z => Math.abs(leg.mid - z.mid) <= z.half);
    set('dtrOverlap', over ? 'pass' : leg && areas.length ? 'fail' : 'wait', over ? 'M3 0.50 sits inside an M30 area' : 'Midpoints do not overlap (allowed)');

    const rules = Object.keys(S.rules).filter(k => R[k] && S.rules[k] !== 'off').map(k => ({ key: k, ...R[k], name: T.RULES[k].name, required: S.rules[k] === 'req' }));
    const req = rules.filter(x => x.required), passed = req.filter(x => x.status === 'pass').length;
    const bonus = rules.filter(x => !x.required && x.status === 'pass').length;
    const valid = n >= 30 && !!plan && req.every(x => x.status === 'pass');
    const firstOpen = req.find(x => x.status !== 'pass');
    let reason;
    if (n < 30) reason = `Only ${n} candles read. Zoom out to show at least 30.`;
    else if (!dir) reason = 'Set your macro direction (Before you scan), then scan again.';
    else if (saved === 'h4') reason = `H4 saved: ${PHASES[K.h4.phase]}. Now scan your M30 chart.`;
    else if (saved === 'm30') reason = K.m30.areas.length ? `${K.m30.areas.length} M30 midpoint area(s) saved. Now scan your M3 chart.` : 'No meaningful macro-aligned M30 candle on this chart. Wait.';
    else if (tf === '30' && !priced) reason = 'Price labels not readable, so M30 levels cannot be saved. Tap Set prices.';
    else if (!exec) reason = 'DTR enters on M3. Choose timeframe M3 and scan that chart.';
    else if (valid) reason = `All required steps pass. Enter on the next candle, stop beyond the ${direct ? 'touch' : 'confirmation'} candle, move stop to entry halfway.`;
    else reason = firstOpen ? `${firstOpen.name}: ${firstOpen.note}.` : 'Wait.';
    return {
      verdict: valid ? (dir === 1 ? 'LONG' : 'SHORT') : 'WAIT', grade: valid ? (bonus >= 2 ? 'A' : bonus === 1 ? 'B' : 'C') : null,
      dir, rules, passed, total: req.length, bonus, plan: valid ? plan : null, reason, phase: phase ? 'H4 ' + PHASES[phase] : 'H4 not assessed',
      tag: dir ? word + ' macro' : null, candles: n,
      dtr: { leg: leg && !invalid ? leg : null, areas, price: last.c }
    };
  }
  T.dtr = { TUNE, PHASES, m30Candles, h4Phase, displacement, context, evaluate };
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
