/* Turns an analysis into a display list (used by the web canvas and the Android overlay).
   map: {x(i), y(v), right, left, unit, price (pricer or null)}. x takes any candle index (off-screen ones too);
   y takes the same units as the candles (prices when the candle memory is used). view: 'clean' | 'full'. */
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
    /* Layers: "All layers" draws everything you switched on. The strategy view draws the active
       strategy's own indicator (E.study, see T.studyOf in js/strategy.js), so the chart always shows
       what the strategy is reading: structure, zones, sessions, liquidity, EMAs or the opening range. */
    const study = (E && E.study) || { name: '', layers: [] }, L = new Set(study.layers);
    if (full) for (const k of ['structure', 'internal', 'ob', 'fvg', 'liquidity', 'sessions', 'fib', 'volume']) if (on[k]) L.add(k);
    if (L.has('structure')) L.add('events');
    const cap = (k) => full ? k : Math.ceil(k * 0.6);

    if (L.has('sessions')) for (const s of A.liq.boxes) {
      const col = { Asia: '#4da3ff', LDN: '#34d399', NY: '#f59e0b' }[s.name];
      rect(x(s.start), y(s.top), x(s.end), y(s.bot), col, 0.08); text(s.name, x(s.start), y(s.top) - 3 * unit, col, 9, 'left');
    }
    if (L.has('fvg')) for (const z of A.fvgs.filter(z => z.dead === null).slice(-cap(8)))
      rect(x(z.i), y(z.top), Math.min(right, x(n - 1) + 8 * unit), y(z.bot), C.fvg, 0.16);
    if (L.has('ob')) for (const z of A.obs.filter(z => z.dead === null).slice(-cap(6))) {
      rect(x(z.i), y(z.top), right, y(z.bot), C.ob, 0.18); text(z.dir === 1 ? '+OB' : '-OB', x(z.i), z.dir === 1 ? y(z.bot) + 10 * unit : y(z.top) - 3 * unit, z.dir === 1 ? C.bull : C.bear, 9);
    }
    if (!L.has('ob') && !L.has('fvg') && p && p.zone) rect(x(p.zone.i), y(p.zone.top), right, y(p.zone.bot), p.zone.kind === 'OB' ? C.ob : C.fvg, 0.2);
    if (on.liquidity || L.has('liquidity')) {
      const all = L.has('liquidity'), latest = {}; for (const l of A.liq.levels) latest[l.name] = l;
      for (const l of Object.values(latest)) {
        if (!all && !(l.taken == null && /^P[DW][HL]$/.test(l.name))) continue;
        if (all && !full && l.taken != null && !/^P[DW][HL]$/.test(l.name)) continue;   // strategy view: swept session levels show as ✕ only
        line(x(l.i), y(l.price), l.taken != null ? x(l.taken) : right, y(l.price), C.liq, true);
        text(l.name, l.taken != null ? x(l.taken) : x(l.i) + 2 * unit, y(l.price) - 3 * unit, C.liq, 9, l.taken != null ? 'right' : 'left'); }
      for (const s of A.liq.sweeps.slice(full ? -6 : all ? -3 : -2)) text('✕ ' + s.name, x(s.i), y(s.extreme) + (s.dir === 1 ? 11 : -4) * unit, s.dir === 1 ? C.bull : C.bear, 9);
    }
    if (L.has('structure')) {
      for (const high of [true, false]) { const s = [...A.main.swings].reverse().find(q => q.high === high);
        if (s) line(x(s.i), y(s.price), right, y(s.price), high ? C.bull : C.bear, false, 0.8); }
      const k = A.main.candidate;
      if (k) { line(x(k.i), y(k.price), x(n - 1), y(k.price), k.high ? C.bull : C.bear, true, 0.8); text(k.high ? 'Swing High' : 'Swing Low', x(n - 1), y(k.price) + (k.high ? -3 : 11) * unit, '#9aa4bd', 8, 'right'); }
      for (const s of A.main.swings.slice(-cap(14))) text(s.label, x(s.i), y(s.price) + (s.high ? -4 : 11) * unit, s.high ? C.bull : C.bear, 10);
    }
    if (L.has('events')) for (const e of A.main.events.slice(-cap(8))) { const col = e.dir === 1 ? C.bull : C.bear;
      line(x(e.from), y(e.price), x(e.i), y(e.price), col, false); text(e.type, (x(e.from) + x(e.i)) / 2, y(e.price) + (e.dir === 1 ? -3 : 10) * unit, col, 9); }
    if (L.has('pd') && n > 20) {
      /* the strategy's dealing range (last 150 candles): longs want discount, shorts want premium */
      const look = A.bars.slice(Math.max(0, n - 150)), hi = Math.max(...look.map(b => b.h)), lo = Math.min(...look.map(b => b.l)), eq = (hi + lo) / 2, from = Math.max(0, n - 150);
      if (hi > lo) { line(x(from), y(eq), right, y(eq), '#9aa4bd', true, 0.9); text('EQ 50%', right - 4 * unit, y(eq) - 3 * unit, '#9aa4bd', 8, 'right');
        text('Premium', right - 4 * unit, y(hi) + 11 * unit, C.bear, 8, 'right'); text('Discount', right - 4 * unit, y(lo) - 4 * unit, C.bull, 8, 'right'); }
    }
    if (L.has('ema')) {
      /* the strategy's own moving averages, unless you already draw the same ones */
      const mine = new Set(set.indicators.filter(i => i.on && i.type === 'ema').map(i => +i.period));
      for (const [len, arr, col] of [[20, A.ema20, '#e8c268'], [50, A.ema50, '#34d399'], [200, A.ema200, '#f472b6']]) if (!mine.has(len)) series(arr, col);
    }
    if (L.has('internal')) for (const s of A.internal.swings.slice(-16)) text(s.label.toLowerCase(), x(s.i), y(s.price) + (s.high ? -13 : 20) * unit, '#8b93a7', 8);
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
    if (L.has('fib') && n > 2) {
      /* as in the script: measured down from the last confirmed swing high to the last confirmed swing low */
      const H = [...A.main.swings].reverse().find(s => s.high), L = [...A.main.swings].reverse().find(s => !s.high);
      if (H && L && H.price > L.price) for (const [f, col] of [[0.5, '#4da3ff'], [0.618, '#34d399'], [0.786, '#f59e0b']]) {
        const v = H.price - (H.price - L.price) * f, from = Math.min(H.i, L.i), h = (H.price - L.price) * 0.004;
        rect(x(from), y(v + h), right, y(v - h), col, 0.35); text(String(f), x(from), y(v + h) - 2 * unit, col, 8, 'left'); }
    }
    if (L.has('volume') && A.bars.some(b => b.v > 0)) {
      /* swing volume profile: from the latest confirmed swing, split into up and down candles */
      const sw = A.main.swings, H = [...sw].reverse().find(s => s.high), L = [...sw].reverse().find(s => !s.high);
      if (H && L && H.price > L.price) {
        const start = Math.max(H.at, L.at), rows = 24, up = Array(rows).fill(0), dn = Array(rows).fill(0), h = (H.price - L.price) / rows;
        for (const b of A.bars.slice(start)) if (b.c >= L.price && b.c <= H.price) (b.c >= b.o ? up : dn)[Math.min(rows - 1, Math.floor((b.c - L.price) / h))] += b.v;
        const tot = up.map((v, i) => v + dn[i]), max = Math.max(...tot), wide = Math.abs(x(12) - x(0));
        if (max > 0) { tot.forEach((v, i) => { const a = x(start), m = a + wide * up[i] / max, e = a + wide * v / max, y1 = y(L.price + h * (i + 1)), y2 = y(L.price + h * i);
          if (up[i]) rect(a, y1, m, y2, '#26a69a', 0.6); if (dn[i]) rect(m, y1, e, y2, '#ef5350', 0.6); });
          const poc = L.price + h * (tot.indexOf(max) + 0.5); line(x(start), y(poc), right, y(poc), '#facc15', true, 1); }
      }
    }
    const dtr = E && E.dtr;
    if (dtr) {
      for (const z of dtr.areas) { rect(x(0), y(z.mid + z.half), right, y(z.mid - z.half), C.gold, 0.12); line(x(0), y(z.mid), right, y(z.mid), C.gold, true, 1); text('M30 mid', x(0) + 2 * unit, y(z.mid) - 3 * unit, C.gold, 9, 'left'); }
      if (dtr.leg) { const L = dtr.leg, x1 = x(L.s);
        line(x1, y(L.origin), x(L.e), y(L.end), C.bull, false, 1.6);
        line(x1, y(L.mid), right, y(L.mid), C.bull, false, 1.4);
        for (const [v, s] of [[L.end, '0'], [L.origin, '1']]) { line(x1, y(v), right, y(v), C.liq, true, 0.8); text(s, x1 - 3 * unit, y(v) + 3 * unit, C.liq, 9, 'right'); }
        if (!p) tag(L.mid, 'M3 0.50', C.bull, 10, 3); }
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
      tag(p.entry, live ? E.verdict + ' ENTRY' : 'WATCH ' + (p.dir === 1 ? 'LONG' : 'SHORT'), live ? (p.dir === 1 ? C.tp : C.stop) : C.entry, 11.5, 5);
      tag(p.stop, 'SL', C.stop, 11.5, 4); if (p.beAt != null) tag(p.beAt, 'STOP→ENTRY', C.gold, 10, 3); tag(p.target, `TP 1:${p.rr.toFixed(1)}`, C.tp, 11.5, 4);
    }
    /* call badge in the chart's top-left corner, so the side is never a guess */
    if (E && map.top != null && map.left != null) {
      const call = E.verdict !== 'WAIT' ? E.verdict + (E.grade ? ' · ' + E.grade : '') : p ? 'WATCH ' + (p.dir === 1 ? 'LONG' : 'SHORT') : 'WAIT';
      const col = E.verdict === 'LONG' ? C.tp : E.verdict === 'SHORT' ? C.stop : '#ffc861';
      out.push({ k: 'text', s: call, x: map.left + 8 * unit, y: map.top + 16 * unit, color: col, size: 13 * unit, align: 'left' });
      let row = map.top + 29 * unit;
      if (E.change && E.change.flip) { out.push({ k: 'text', s: 'changed from ' + E.change.from, x: map.left + 8 * unit, y: row, color: '#ffc861', size: 9 * unit, align: 'left' }); row += 12 * unit; }
      if (study.name) { out.push({ k: 'text', s: study.name, x: map.left + 8 * unit, y: row, color: '#93a3c4', size: 8.5 * unit, align: 'left' }); row += 12 * unit; }
      /* the indicator's dashboard: structure on each timeframe, like the table in the TradingView script */
      if (L.has('dash')) for (const d of dash(A, E, set)) { out.push({ k: 'text', s: d.s, x: map.left + 8 * unit, y: row, color: d.color, size: 9 * unit, align: 'left' }); row += 12 * unit; }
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
    return map.left == null ? out : clip(out, map.left, right);
  }
  /* Market structure per timeframe: this chart from the analysis, the others from your last scans of them. */
  function dash(A, E, set) {
    const inst = set.profile && set.profile.instrument, tf = String((E && E.tf) || (set.profile && set.profile.tf) || ''), saved = (set.tfRead && set.tfRead[inst]) || {};
    const at = A.bars.length ? A.bars[A.bars.length - 1].t : null, out = [];
    for (const [name, k] of [['H4', '240'], ['M15', '15'], ['M5', '5'], ['M1', '1']]) {
      let s = null;
      if (k === tf) s = { bias: A.main.bias, streak: A.main.streak };
      else if (saved[k] && at != null && Math.abs(at - saved[k].at) < Math.max(2 * 3600e3, +k * 3 * 60e3)) s = saved[k];
      if (!s && k !== '15' && k !== tf) continue;
      const word = !s ? 'scan it' : s.bias === 1 ? '▲ Bullish' : s.bias === -1 ? '▼ Bearish' : '— Flat';
      const stage = s && s.bias && T.stage ? ' · ' + T.stage(s.bias, s.streak) : '';
      out.push({ s: name + '  ' + word + stage, color: !s ? '#6b7690' : s.bias === 1 ? C.bull : s.bias === -1 ? C.bear : '#9aa4bd' });
    }
    return out;
  }
  /* The analysis covers every remembered candle, most of them off screen after a zoom or scroll.
     Keep only what falls inside the chart so nothing is drawn over the app's own menus. */
  function clip(list, left, right) {
    const out = [], inside = (x) => x >= left - 1 && x <= right + 1;
    for (const s of list) {
      if (s.k === 'tag') out.push(s);
      else if (s.k === 'text' || s.k === 'arrow') { if (inside(s.x)) out.push(s); }
      else if (s.k === 'rect') { const a = Math.max(left, s.x), b = Math.min(right, s.x + s.w); if (b > a) out.push({ ...s, x: a, w: b - a }); }
      else if (s.k === 'line') {
        if (Math.max(s.x1, s.x2) < left || Math.min(s.x1, s.x2) > right) continue;
        if (s.y1 === s.y2) out.push({ ...s, x1: Math.min(right, Math.max(left, s.x1)), x2: Math.min(right, Math.max(left, s.x2)) });
        else out.push(s);
      } else if (s.k === 'path') {
        const pts = s.pts.filter(q => inside(q[0])).map(q => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]);
        if (pts.length > 1) out.push({ ...s, pts });
      } else out.push(s);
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
  Object.assign(T, { overlay: { build, draw, clip, dash } });
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
