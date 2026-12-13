/* node tests/dtr.test.js */
const assert = require('assert');
global.localStorage = { getItem: () => null, setItem() {} };
['engine', 'strategy', 'dtr', 'store', 'alerts'].forEach(f => require(`../js/${f}.js`));
const T = global.T58, S = T.store; S.load();

const t0 = Date.UTC(2026, 11, 10, 14);
const series = (rows, mins) => rows.map(([o, h, l, c], i) => ({ t: t0 + i * mins * 60e3, o, h, l, c }));
/* quiet drift, an impulse 100 -> 120, pullback through the 0.50 (110), bullish close at 112, one forming candle */
const rows = [];
for (let i = 0; i < 30; i++) rows.push(i % 2 ? [101, 101.8, 99.6, 100] : [100, 101.4, 99.2, 101]);
rows.push([100, 104.2, 99.8, 104], [104, 109.2, 103.8, 109], [109, 115.2, 108.8, 115], [115, 120.3, 114.8, 120],
  [120, 120.2, 116, 116.5], [116.5, 117, 112.5, 113], [113, 113.2, 108.5, 109], [109, 112.3, 108.5, 112], [112, 112.6, 111.6, 112.2]);
const mirror = (r) => r.map(([o, h, l, c]) => [220 - o, 220 - l, 220 - h, 220 - c]);

function run(data, dir, over = {}) {
  const bars = series(data, 3), now = bars[bars.length - 1].t;
  const dtr = { entry: 'confirmed', macro: { MES: { dir, strength: 'strong', at: now } }, news: { MES: { day: T.ny(now).day, v: 'none' } },
    h4: { MES: { phase: 'active', dir, at: now, source: 'test' } }, m30: { MES: { dir, at: now, swings: [], areas: [{ mid: 110, half: 2 }] } }, ...over };
  return T.evaluate(T.analyze(bars), T.PRESETS.find(p => p.id === 'dtr'), { tf: '3', now, dtr, inst: 'MES', toPrice: v => v, toBar: p => p, remember: false });
}

let E = run(rows, 1);
assert.strictEqual(E.verdict, 'LONG', E.reason);
assert.strictEqual(E.dtr.leg.mid, 110);                       // body 100 -> body 120
assert.strictEqual(E.plan.entry, 112);
assert.ok(E.plan.stop < 108.5 && E.plan.stop > 107.5);         // just beyond the confirmation wick
assert.strictEqual(E.plan.target, 120);
assert.strictEqual(E.plan.beAt, 116);                          // halfway from entry to target

E = run(mirror(rows), -1);
assert.strictEqual(E.verdict, 'SHORT', E.reason);
assert.strictEqual(E.plan.entry, 108);
assert.strictEqual(E.plan.target, 100);

assert.strictEqual(run(rows, -1).verdict, 'WAIT');             // never against macro
assert.strictEqual(run(rows, 1, { news: {} }).verdict, 'WAIT');
assert.strictEqual(run(rows, 1, { m30: {} }).verdict, 'WAIT');
assert.strictEqual(run(rows, 1, { h4: {} }).verdict, 'WAIT');
/* the confirmation candle must be closed */
assert.strictEqual(run(rows.slice(0, -1), 1).verdict, 'WAIT');
/* a close beyond the origin kills the setup */
assert.strictEqual(run(rows.slice(0, -2).concat([[109, 109.5, 97, 98], [98, 98.5, 97.5, 98.2]]), 1).verdict, 'WAIT');

/* M30 midpoint of a strong candle, wicks excluded */
const quiet = []; for (let i = 0; i < 25; i++) quiet.push(i % 2 ? [101, 102, 99, 100] : [100, 102, 99, 101]);
const m30 = T.dtr.m30Candles(series(quiet.concat([[101, 111.5, 100.5, 111], [111, 112, 110, 111.5]]), 30), 1);
assert.strictEqual(m30[m30.length - 1].mid, 106);

/* halfway moves the tracked stop to entry */
const d = S.get(); d.trade = { inst: 'MES', dir: 1, entry: 112, stop: 108, target: 120, beAt: 116, at: t0, stage: 'open' };
const price = Object.assign(v => v.toFixed(2), { num: v => v, fmt: p => p.toFixed(2) });
const ev = T.alerts.check(d, { E: { verdict: 'WAIT' }, inst: 'MES', price, bars: [{ t: t0 + 60e3, o: 113, h: 116.5, l: 113, c: 116 }], now: t0 + 120e3 });
assert.ok(/halfway/.test(ev[0].title)); assert.strictEqual(d.trade.stop, 112);
console.log('DTR tests passed');
