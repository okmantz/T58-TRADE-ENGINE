/* Turns an analysis into a display list (used by the web canvas and the Android overlay). */
(function (T) {
  'use strict';
  const C = { bull: '#4da3ff', bear: '#ff5d73', ob: '#4da3ff', fvg: '#a78bfa', liq: '#a9b1c2', entry: '#f4f6fb', stop: '#ff5d73', tp: '#34d399', gold: '#e8c268' };
  function build(A, E, set, map) {
    const out = [], n = A.bars.length, { x, y, right, unit } = map, on = set.on;
    const line = (x1, y1, x2, y2, color, dash, width) => out.push({ k: 'line', x1, y1, x2, y2, color, dash: !!dash, w: (width || 1) * unit });
    const rect = (x1, y1, x2, y2, color, alpha) => out.push({ k: 'rect', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), color, alpha });
    const text = (s, px, py, color, size, align) => out.push({ k: 'text', s, x: px, y: py, color, size: (size || 10) * unit, align: align || 'center' });
    const path = (pts, color, width) => pts.length > 1 && out.push({ k: 'path', pts, color, w: (width || 1.3) * unit });
    const series = (arr, color) => path(arr.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean), color);
    const closes = A.closes;

    if (on.sessions) for (const s of A.liq.boxes) {
      const col = { Asia: '#4da3ff', LDN: '#34d399', NY: '#f59e0b' }[s.name];
      rect(x(s.start), y(s.top), x(s.end), y(s.bot), col, 0.08); text(s.name, x(s.start), y(s.top) - 3 * unit, col, 9, 'left');
    }
    if (on.fvg) for (const z of A.fvgs.filter(z => z.dead === null).slice(-8))
      rect(x(z.i), y(z.top), Math.min(right, x(n - 1) + 8 * unit), y(z.bot), C.fvg, 0.16);
    if (on.ob) for (const z of A.obs.filter(z => z.dead === null).slice(-6)) {
      rect(x(z.i), y(z.top), right, y(z.bot), C.ob, 0.18); text(z.dir === 1 ? '+OB' : '-OB', x(z.i), z.dir === 1 ? y(z.bot) + 10 * unit : y(z.top) - 3 * unit, z.dir === 1 ? C.bull : C.bear, 9);
    }
    if (on.liquidity) {
      const latest = {}; for (const l of A.liq.levels) latest[l.name] = l;
      for (const l of Object.values(latest)) { line(x(l.i), y(l.price), l.taken != null ? x(l.taken) : right, y(l.price), C.liq, true);
        text(l.name, l.taken != null ? x(l.taken) : right - 2 * unit, y(l.price) - 3 * unit, C.liq, 9, 'right'); }
      for (const s of A.liq.sweeps.slice(-6)) text('✕ ' + s.name, x(s.i), y(s.extreme) + (s.dir === 1 ? 11 : -4) * unit, s.dir === 1 ? C.bull : C.bear, 9);
    }
    if (on.structure) {
      for (const s of A.main.swings.slice(-14)) text(s.label, x(s.i), y(s.price) + (s.high ? -4 : 11) * unit, s.high ? C.bull : C.bear, 10);
      for (const e of A.main.events.slice(-8)) { const col = e.dir === 1 ? C.bull : C.bear;
        line(x(e.from), y(e.price), x(e.i), y(e.price), col, false); text(e.type, (x(e.from) + x(e.i)) / 2, y(e.price) + (e.dir === 1 ? -3 : 10) * unit, col, 9); }
    }
    if (on.internal) for (const s of A.internal.swings.slice(-16)) text(s.label.toLowerCase(), x(s.i), y(s.price) + (s.high ? -13 : 20) * unit, '#8b93a7', 8);
    for (const ind of set.indicators.filter(i => i.on)) {
      const p = ind.period;
      if (ind.type === 'ema') series(T.ema(closes, p), ind.color);
      if (ind.type === 'sma') series(T.sma(closes, p), ind.color);
      if (ind.type === 'bb') { const mid = T.sma(closes, p);
        const sd = closes.map((_, i) => mid[i] == null ? null : Math.sqrt(closes.slice(i - p + 1, i + 1).reduce((s, v) => s + (v - mid[i]) ** 2, 0) / p));
        series(mid, ind.color); series(mid.map((m, i) => m == null ? null : m + 2 * sd[i]), ind.color); series(mid.map((m, i) => m == null ? null : m - 2 * sd[i]), ind.color); }
      if (ind.type === 'donchian') { const f = (hi) => A.bars.map((_, i) => i < p - 1 ? null : (hi ? Math.max : Math.min)(...A.bars.slice(i - p + 1, i + 1).map(b => hi ? b.h : b.l)));
        series(f(true), ind.color); series(f(false), ind.color); }
    }
    if (on.fib && n > 2) {
      const from = Math.max(0, n - 150), view = A.bars.slice(from);
      let hi = 0, lo = 0; view.forEach((b, i) => { if (b.h > view[hi].h) hi = i; if (b.l < view[lo].l) lo = i; });
      const H = view[hi].h, L = view[lo].l, up = hi > lo;
      for (const f of [0.5, 0.618, 0.786]) { const v = up ? H - (H - L) * f : L + (H - L) * f;
        line(x(from + Math.min(hi, lo)), y(v), right, y(v), C.gold, true); text(String(f), x(from + Math.min(hi, lo)), y(v) - 2 * unit, C.gold, 8, 'left'); }
    }
    if (on.volume && A.bars.some(b => b.v > 0)) {
      const view = A.bars.slice(-120), H = Math.max(...view.map(b => b.h)), L = Math.min(...view.map(b => b.l)), rows = 24, vol = Array(rows).fill(0);
      view.forEach(b => vol[Math.min(rows - 1, Math.floor((b.c - L) / ((H - L) || 1) * rows))] += b.v);
      const max = Math.max(...vol), span = x(n - 1) - x(0);
      vol.forEach((v, i) => rect(x(0), y(L + (H - L) * i / rows), x(0) + span * 0.22 * v / max, y(L + (H - L) * (i + 1) / rows) + unit, v === max ? C.gold : '#64748b', v === max ? 0.5 : 0.28));
    }
    const p = E && E.plan;
    if (p && set.showPlan) {
      const x1 = x(Math.max(0, n - 14)), live = E.verdict !== 'WAIT';
      rect(x1, y(p.entry), right, y(p.stop), C.stop, live ? 0.22 : 0.1);
      rect(x1, y(p.entry), right, y(p.target), C.tp, live ? 0.2 : 0.08);
      const lv = (v, label, col, dash) => { line(x1, y(v), right, y(v), col, dash, 1.6); text(label + (map.price ? '  ' + map.price(v) : ''), right - 3 * unit, y(v) - 4 * unit, col, 10, 'right'); };
      lv(p.entry, live ? E.verdict + ' ENTRY' : 'WATCH', C.entry, !live); lv(p.stop, 'STOP', C.stop, !live);
      lv(p.target, `TP 1:${p.rr.toFixed(1)}`, C.tp, !live); lv(p.partial, '50%', C.tp, true);
    }
    return out;
  }
  function draw(ctx, list) {
    for (const s of list) {
      ctx.globalAlpha = 1; ctx.setLineDash([]);
      if (s.k === 'rect') { ctx.globalAlpha = s.alpha; ctx.fillStyle = s.color; ctx.fillRect(s.x, s.y, s.w, s.h); }
      else if (s.k === 'line') { ctx.strokeStyle = s.color; ctx.lineWidth = s.w; if (s.dash) ctx.setLineDash([s.w * 4, s.w * 3]); ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); }
      else if (s.k === 'path') { ctx.strokeStyle = s.color; ctx.lineWidth = s.w; ctx.beginPath(); s.pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); }
      else { ctx.fillStyle = s.color; ctx.font = `600 ${s.size}px system-ui,sans-serif`; ctx.textAlign = s.align; ctx.fillText(s.s, s.x, s.y); }
    }
    ctx.globalAlpha = 1; ctx.setLineDash([]);
  }
  Object.assign(T, { overlay: { build, draw } });
})(window.T58 = window.T58 || {});
