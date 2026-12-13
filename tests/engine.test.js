/* node tests/engine.test.js */
const assert = require('assert');
global.localStorage = { getItem: () => null, setItem() {} };
require('../js/engine.js'); require('../js/strategy.js');
const T = global.T58, mk = (a) => a.map(([o, h, l, c], i) => ({ t: Date.UTC(2026, 11, 10, 14) + i * 60e3, o, h, l, c }));

// swing high, pullback of 3 candles, then a close above it
const bars = mk([[10,12,9,11],[11,15,10,14],[14,14,12,13],[13,13,11,12],[12,12,10,11],[11,17,11,16]]);
const s = T.structure(bars);
assert.strictEqual(s.swings[0].price, 15);
assert.strictEqual(s.events[0].type, 'CHoCH');
assert.strictEqual(s.bias, 1);
assert.strictEqual(T.phase(s), 'Change of Character');

assert.strictEqual(T.fvgs(mk([[1,2,1,2],[2,6,2,6],[6,8,4,7]])).length, 1);
assert.strictEqual(T.ny(Date.UTC(2026, 11, 10, 14)).min, 9 * 60);   // winter
assert.strictEqual(T.ny(Date.UTC(2026, 5, 10, 14)).min, 10 * 60);   // summer

// too little data must never produce a trade
const E = T.evaluate(T.analyze(bars), T.PRESETS[0], { tf: '1', bias: { dir: 1, source: 'x' }, now: bars[5].t, news: 'clear', timed: true });
assert.strictEqual(E.verdict, 'WAIT');
console.log('engine tests passed');
