/* Turns an analysis into a display list (used by the web canvas and the Android overlay).
   map: {x(i), y(v), right, left, unit, price (pricer or null)}. view: 'clean' | 'full'. */
(function (T) {
  'use strict';
  const C = { bull: '#4da3ff', bear: '#ff5d73', ob: '#4da3ff', fvg: '#a78bfa', liq: '#a9b1c2', entry: '#ffffff', stop: '#ff5d73', tp: '#34d399', gold: '#e8c268' };
  function build(A, E, set, map) {
    const out = [], tags = [], n = A.bars.length, { x, y, right, unit } = map, on = set.on, full = set.view === 'full';
    const line = (x1, y1, x2, y2, color, dash, width) => out.push({ k: 'line', x1, y1, x2, y2, color, dash: !!dash, w: (width || 1) * unit });
    const rect = (x1, y1, x2, y2, color, alpha) => out.push({ k: 'rect', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), color, alpha });
    const text = (s, px, py, color, size, align) => out.push({ k: 'text', s, x: px, y: py, color, size: (size || 10) * unit, align: align || 'center' });
    const path = (pts, color, width) => pts.length > 1 && out.push({ k: 'path', pts, color, w: (width || 1.3) * unit });
    const series = (arr, color) => path(arr.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean), color);
    /* right-edge label pill, collected so they can be spread apart at the end */
    const tag = (v, label, color, size, pri) => tags.push({ y: y(v), s: label + (map.price ? '  ' + map.price(v) : ''), color, size: (size || 10) * unit, pri: pri || 0 });
    const closes = A.closes, p = E && E.plan, orb = E && E.orb;

    if (full && on.sessions) for (const s of A.liq.boxes) {
      const col = { Asia: '#4da3ff', LDN: '#34d399', NY: '#f59e0b' }[s.name];
      rect(x(s.start), y(s.top), x(s.end), y(s.bot), col, 0.08); text(s.name, x(s.start), y(s.top) - 3 * unit, col, 9, 'left');
    }
    if (full && on.fvg) for (const z of A.fvgs.filter(z => z.dead === null).slice(-8))
      rect(x(z.i), y(z.top), Math.min(right, x(n - 1) + 8 * unit), y(z.bot), C.fvg, 0.16);
    if (full && on.ob) for (const z of A.obs.filter(z => z.dead === null).slice(-6)) {
      rect(x(z.i), y(z.top), right, y(z.bot), C.ob, 0.18); text(z.dir === 1 ? '+OB' : '-OB', x(z.i), z.dir === 1 ? y(z.bot) + 10 * unit : y(z.top) - 3 * unit, z.dir === 1 ? C.bull : C.bear, 9);
    }
    if (!full && p && p.zone) rect(x(p.zone.i), y(p.zone.top), right, y(p.zone.bot), p.zone.kind === 'OB' ? C.ob : C.fvg, 0.2);
    if (on.liquidity) {
      const latest = {}; for (const l of A.liq.levels) latest[l.name] = l;
      for (const l of Object.values(latest)) {
        if (!full && !(l.taken == null && (l.name === 'PDH' || l.name === 'PDL'))) continue;
        line(x(l.i), y(l.price), l.taken != null ? x(l.taken) : right, y(l.price), C.liq, true);
        text(l.name, l.taken != null ? x(l.taken) : x(l.i) + 2 * unit, y(l.price) - 3 * unit, C.liq, 9, l.taken != null ? 'right' : 'left'); }
      for (const s of A.liq.sweeps.slice(full ? -6 : -2)) text('✕ ' + s.name, x(s.i), y(s.extreme) + (s.dir === 1 ? 11 : -4) * unit, s.dir === 1 ? C.bull : C.bear, 9);
    }
    if (full && on.structure) {
      for (const s of A.main.swings.slice(-14)) text(s.label, x(s.i), y(s.price) + (s.high ? -4 : 11) * unit, s.high ? C.bull : C.bear, 10);
      for (const e of A.main.events.slice(-8)) { const col = e.dir === 1 ? C.bull : C.bear;
        line(x(e.from), y(e.price), x(e.i), y(e.price), col, false); text(e.type, (x(e.from) + x(e.i)) / 2, y(e.price) + (e.dir === 1 ? -3 : 10) * unit, col, 9); }
    }
    if (full && on.internal) for (const s of A.internal.swings.slice(-16)) text(s.label.toLowerCase(), x(s.i), y(s.price) + (s.high ? -13 : 20) * unit, '#8b93a7', 8);
    for (const ind of set.indicators.filter(i => i.on)) {
      const len = ind.period;
      if (ind.type === 'ema') series(T.ema(closes, len), ind.color);
      if (ind.type === 'sma') series(T.sma(closes, len), ind.color);
      if (ind.type === 'bb') { const mid = T.sma(closes, len);
        const sd = closes.map((_, i) => mid[i] == null ? null : Math.sqrt(closes.slice(i - len + 1, i + 1).reduce((s, v) => s + (v - mid[i]) ** 2, 0) / len));
        series(mid, ind.color); series(mid.map((m, i) => m == null ? null : m + 2 * sd[i]), ind.color); series(mid.map((m, i) => m == null ? null : m - 2 * sd[i]), ind.color); }
      if (ind.type === 'donchian') { const f = (hi) => A.bars.map((_, i) => i < len - 1 ? null : (hi ? Math.max : Math.min)(...A.bars.slice(i - len + 1, i + 1).map(b => hi ? b.h : b.l)));
        series(f(true), ind.color); series(f(false), ind.color); }
    }
    if (full && on.fib && n > 2) {
      const from = Math.max(0, n - 150), view = A.bars.slice(from);
      let hi = 0, lo = 0; view.forEach((b, i) => { if (b.h > view[hi].h) hi = i; if (b.l < view[lo].l) lo = i; });
      const H = view[hi].h, L = view[lo].l, up = hi > lo;
      for (const f of [0.5, 0.618, 0.786]) { const v = up ? H - (H - L) * f : L + (H - L) * f;
        line(x(from + Math.min(hi, lo)), y(v), right, y(v), C.gold, true); text(String(f), x(from + Math.min(hi, lo)), y(v) - 2 * unit, C.gold, 8, 'left'); }
    }
    if (full && on.volume && A.bars.some(b => b.v > 0)) {
      const view = A.bars.slice(-120), H = Math.max(...view.map(b => b.h)), L = Math.min(...view.map(b => b.l)), rows = 24, vol = Array(rows).fill(0);
      view.forEach(b => vol[Math.min(rows - 1, Math.floor((b.c - L) / ((H - L) || 1) * rows))] += b.v);
      const max = Math.max(...vol), span = x(n - 1) - x(0);
      vol.forEach((v, i) => rect(x(0), y(L + (H - L) * i / rows), x(0) + span * 0.22 * v / max, y(L + (H - L) * (i + 1) / rows) + unit, v === max ? C.gold : '#64748b', v === max ? 0.5 : 0.28));
    }
    if (orb) {
      rect(x(orb.start), y(orb.high), right, y(orb.low), C.gold, 0.09);
      line(x(orb.start), y(orb.high), right, y(orb.high), C.gold, false, 1.2); line(x(orb.start), y(orb.low), right, y(orb.low), C.gold, false, 1.2);
      text(`ORB ${orb.minutes}m`, x(orb.start), y(orb.high) - 4 * unit, C.gold, 9, 'left');
      if (!p) { tag(orb.high, orb.forming ? 'OR HIGH' : 'BUY ABOVE', C.gold, 10, 2); tag(orb.low, orb.forming ? 'OR LOW' : 'SELL BELOW', C.gold, 10, 2); }
    }
    if (p && set.showPlan) {
      const live = E.verdict !== 'WAIT', from = orb && orb.brk != null ? orb.brk : Math.max(0, n - 14);
      const x1 = Math.min(x(from), right - 90 * unit);
      rect(x1, y(p.entry), right, y(p.stop), C.stop, live ? 0.22 : 0.1);
      rect(x1, y(p.entry), right, y(p.target), C.tp, live ? 0.2 : 0.08);
      line(x1, y(p.entry), right, y(p.entry), C.entry, !live, 2);
      line(x1, y(p.stop), right, y(p.stop), C.stop, !live, 1.6);
      line(x1, y(p.target), right, y(p.target), C.tp, !live, 1.6);
      line(x1, y(p.partial), right, y(p.partial), C.tp, true, 1);
      /* entry marker: arrow pointing at the exact price */
      out.push({ k: 'arrow', x: x(from), y: y(p.entry), dir: p.dir, size: 11 * unit, color: live ? (p.dir === 1 ? C.tp : C.stop) : C.gold });
      tag(p.entry, live ? E.verdict + ' ENTRY' : 'WATCH ENTRY', C.entry, 11.5, 5);
      tag(p.stop, 'SL', C.stop, 11.5, 4); tag(p.target, `TP 1:${p.rr.toFixed(1)}`, C.tp, 11.5, 4);
    }
    /* keep the pills from covering each other; the most important keeps its exact height */
    const placed = [];
    for (const t of tags.sort((a, b) => b.pri - a.pri)) {
      const h = t.size * 1.55; let ty = t.y;
      for (let k = 0; k < 12; k++) {
        const hit = placed.find(q => Math.abs(q.y - ty) < (q.h + h) / 2);
        if (!hit) break;
        ty = hit.y + (t.y >= hit.y ? 1 : -1) * ((hit.h + h) / 2 + unit);
      }
      placed.push({ y: ty, h }); out.push({ k: 'tag', x: right, y: ty, s: t.s, color: t.color, size: t.size });
    }
    return out;
  }
  function draw(ctx, list) {
    const halo = 'rgba(8,10,16,.85)';
    for (const s of list) {
      ctx.globalAlpha = 1; ctx.setLineDash([]);
      if (s.k === 'rect') { ctx.globalAlpha = s.alpha; ctx.fillStyle = s.color; ctx.fillRect(s.x, s.y, s.w, s.h); }
      else if (s.k === 'line') { ctx.strokeStyle = s.color; ctx.lineWidth = s.w; if (s.dash) ctx.setLineDash([s.w * 4, s.w * 3]); ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); }
      else if (s.k === 'path') { ctx.strokeStyle = s.color; ctx.lineWidth = s.w; ctx.lineJoin = 'round'; ctx.beginPath(); s.pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); }
      else if (s.k === 'arrow') { const u = s.size, d = s.dir; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - u * 0.65, s.y + d * u); ctx.lineTo(s.x + u * 0.65, s.y + d * u); ctx.closePath();
        ctx.strokeStyle = halo; ctx.lineWidth = u * 0.3; ctx.stroke(); ctx.fillStyle = s.color; ctx.fill(); }
      else if (s.k === 'tag') { ctx.font = `700 ${s.size}px system-ui,sans-serif`; const w = ctx.measureText(s.s).width + s.size, h = s.size * 1.55;
        ctx.fillStyle = s.color; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(s.x - w, s.y - h / 2, w, h, s.size * 0.35); else ctx.rect(s.x - w, s.y - h / 2, w, h); ctx.fill();
        ctx.fillStyle = '#0a0c12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.s, s.x - w / 2, s.y + s.size * 0.05); ctx.textBaseline = 'alphabetic'; }
      else { ctx.font = `700 ${s.size}px system-ui,sans-serif`; ctx.textAlign = s.align; ctx.strokeStyle = halo; ctx.lineWidth = s.size * 0.28; ctx.lineJoin = 'round';
        ctx.strokeText(s.s, s.x, s.y); ctx.fillStyle = s.color; ctx.fillText(s.s, s.x, s.y); }
    }
    ctx.globalAlpha = 1; ctx.setLineDash([]);
  }
  Object.assign(T, { overlay: { build, draw } });
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
