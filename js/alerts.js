/* Alerts: your own price levels, new setups, and entry / stop / target on the tracked trade.
   Shared by the web app and the Android scanner. The caller shows the returned messages. */
(function (T) {
  'use strict';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function addPrice(d, inst, level, cond, note) {
    const a = { id: uid(), inst, level: +level, cond, note: note || '', at: Date.now(), active: true, firedAt: null };
    d.priceAlerts.push(a); return a;
  }

  /* s: {E, inst, price (pricer), bars, now}. Returns [{title, body}] and updates d in place. */
  function check(d, s) {
    const out = [], P = s.price, E = s.E, bars = s.bars;
    if (!bars.length) return out;
    const lastBar = bars[bars.length - 1];
    const push = (title, body) => out.push({ title, body });
    const now = s.now || Date.now();

    if (E.verdict !== 'WAIT' && E.plan) {
      const p = E.plan, key = [s.inst, E.verdict, T.ny(now).day, P ? Math.round(P.num(p.stop)) : ''].join('|');
      if (key !== d.lastSetup) {
        d.lastSetup = key;
        push(`${E.verdict} ${s.inst} · grade ${E.grade}`, P ? `Entry ${P(p.entry)} · SL ${P(p.stop)} · TP ${P(p.target)} · 1:${p.rr.toFixed(1)}`
          : `Setup found (1:${p.rr.toFixed(1)}). Price scale not readable: set prices to get levels.`);
        if (P && d.autoTrade) d.trade = { inst: s.inst, dir: p.dir, entry: P.num(p.entry), stop: P.num(p.stop), target: P.num(p.target), at: now, stage: p.market ? 'open' : 'pending', beAt: p.beAt == null ? null : P.num(p.beAt) };
      }
    }
    if (!P) return out;

    const close = P.num(lastBar.c);
    /* Every candle that started after the alert counts (the candle memory keeps the ones that closed
       between scans), so a touch is not missed when a candle closes between two scans.
       The candle the alert was set in counts by its close only, so an old wick never fires it. */
    const after = (at) => bars.filter(b => b.t > at);
    const reach = (at) => { const a = after(at);
      return { hi: Math.max(close, ...a.map(b => P.num(b.h))), lo: Math.min(close, ...a.map(b => P.num(b.l))) }; };

    for (const a of d.priceAlerts) {
      if (!a.active || a.inst !== s.inst) continue;
      const r = reach(a.at);
      if (a.cond === 'above' ? r.hi >= a.level : r.lo <= a.level) {
        a.active = false; a.firedAt = now;
        push(`${a.inst} ${a.cond} ${P.fmt(a.level)}`, `Price is ${P.fmt(close)}${a.note ? ' · ' + a.note : ''}`);
      }
    }

    const t = d.trade;
    if (t && t.inst === s.inst && now - t.at < 4 * 3600e3) {
      const up = t.dir === 1, name = `${t.inst} ${up ? 'LONG' : 'SHORT'}`;
      /* walk the candles in order so "entry, then target" is told apart from "target without entry" */
      const steps = after(Math.max(t.at, t.seen || 0)).map(b => ({ hi: P.num(b.h), lo: P.num(b.l) })).concat([{ hi: close, lo: close }]);
      for (const r of steps) {
        if (!d.trade) break;
        const toTarget = up ? r.hi >= t.target : r.lo <= t.target, toStop = up ? r.lo <= t.stop : r.hi >= t.stop;
        if (t.stage === 'pending') {
          const touched = up ? r.lo <= t.entry : r.hi >= t.entry;
          if (touched) { t.stage = 'open'; t.openedAt = now; push(`${name}: entry reached`, `Entry ${P.fmt(t.entry)} · SL ${P.fmt(t.stop)} · TP ${P.fmt(t.target)}`); continue; }
          if (toTarget) { d.trade = null; push(`${name}: missed`, 'Price reached the target without filling the entry. Cancel the order.'); break; }
        } else if (t.stage === 'open') {
          const halfway = t.beAt != null && !t.moved && (up ? r.hi >= t.beAt : r.lo <= t.beAt);
          if (toStop) { d.trade = null; push(`${name}: ${t.moved ? 'BREAKEVEN stop' : 'STOP hit'}`, `Stop ${P.fmt(t.stop)} · price ${P.fmt(close)}`); break; }
          if (toTarget) { d.trade = null; push(`${name}: TARGET hit`, `Target ${P.fmt(t.target)} · price ${P.fmt(close)}`); break; }
          if (halfway) { t.moved = true; t.stop = t.entry; push(`${name}: halfway, move stop to entry`, `Stop to ${P.fmt(t.entry)} · TP ${P.fmt(t.target)}`); }
        }
      }
      /* candles already walked are not walked again on the next scan */
      if (d.trade) d.trade.seen = lastBar.t - 1;
    } else if (t && now - t.at >= 4 * 3600e3) d.trade = null;
    return out;
  }

  /* Email goes through your own Google Apps Script (see email/Code.gs). */
  async function email(d, title, body) {
    const e = d.email;
    if (!e.url) throw new Error('Add your email script URL first');
    if (!/^https:\/\/script\.google\.com\//.test(e.url)) throw new Error('The URL must start with https://script.google.com/');
    const r = await fetch(e.url, { method: 'POST', body: JSON.stringify({ token: e.token, subject: 'T58: ' + title, body }) });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error(j && j.error ? j.error : 'The script did not confirm the send');
  }
  T.alerts = { addPrice, check, email };
})(typeof window !== 'undefined' ? (window.T58 = window.T58 || {}) : (global.T58 = global.T58 || {}));
