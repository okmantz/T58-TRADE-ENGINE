/* node tests/alerts.test.js: entry alerts must fire even when the touch happened between two scans */
const assert = require('assert');
global.localStorage = { getItem: () => null, setItem() {} };
for (const f of ['engine', 'strategy', 'store', 'alerts', 'push']) require('../js/' + f + '.js');
const T = global.T58, d = T.store.load(), P = T.store.pricer({ m: 1, b: 0, decimals: 2 }), t0 = Date.UTC(2026, 11, 14, 15, 0), wait = { verdict: 'WAIT' };
const c = (k, o, h, l, cl) => ({ t: t0 + k * 60e3, o, h, l, c: cl });

/* short armed at 100 (stop 104, target 92) in the middle of candle 0 */
d.trade = { inst: 'MES', dir: -1, entry: 100, stop: 104, target: 92, at: t0 + 30e3, stage: 'pending' };
/* scan 1: still below the entry */
assert.strictEqual(T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(0, 98, 99.5, 97, 98)], now: t0 + 40e3 }).length, 0);
/* candle 1 wicked to 100.5 and closed at 98 before the next scan; scan 2 sees candles 1 and 2 */
let ev = T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(0, 98, 99.5, 97, 98), c(1, 98, 100.5, 97.5, 98), c(2, 98, 98.5, 97, 97.5)], now: t0 + 150e3 });
assert.strictEqual(ev.length, 1); assert.ok(/entry reached/.test(ev[0].title));
/* the same candles again: nothing new */
assert.strictEqual(T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(1, 98, 100.5, 97.5, 98), c(2, 98, 98.5, 97, 97.5)], now: t0 + 170e3 }).length, 0);
/* target in a later candle */
ev = T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(2, 98, 98.5, 97, 97.5), c(3, 97.5, 97.5, 91.75, 92.5)], now: t0 + 230e3 });
assert.ok(/TARGET hit/.test(ev[0].title)); assert.strictEqual(d.trade, null);

/* target reached first, entry never filled: "missed", not a fill */
d.trade = { inst: 'MES', dir: 1, entry: 100, stop: 96, target: 108, at: t0 + 30e3, stage: 'pending' };
ev = T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(1, 102, 108.5, 101, 108)], now: t0 + 90e3 });
assert.ok(/missed/.test(ev[0].title));

/* price alert: a wick from a candle that started before the alert does not count */
d.priceAlerts = []; T.alerts.addPrice(d, 'MES', 110, 'above', ''); d.priceAlerts[0].at = t0 + 30e3;
assert.strictEqual(T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(0, 105, 111, 104, 106)], now: t0 + 40e3 }).length, 0);
assert.strictEqual(T.alerts.check(d, { E: wait, inst: 'MES', price: P, bars: [c(0, 105, 111, 104, 106), c(1, 106, 110.25, 105, 107)], now: t0 + 90e3 }).length, 1);

/* push channel: private random topic, never sent while off */
const topic = T.push.newTopic();
assert.ok(T.push.valid(topic) && topic.length >= 20);
assert.notStrictEqual(topic, T.push.newTopic());
d.push = { on: false, topic };
T.push.send(d, 'x', 'y').then(sent => { assert.strictEqual(sent, false); console.log('alert tests passed'); });
