/* UI */
(function (T) {
  'use strict';
  const $ = (s) => document.querySelector(s), view = $('#view'), S = T.store;
  let d = S.load(), tab = 'scan', scan = null, live = null, editing = null;
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TF = [['1', 'M1'], ['5', 'M5'], ['15', 'M15'], ['60', 'H1']];
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
  const commit = () => { if (!S.save()) toast('Could not save: browser storage is unavailable'); };

  /* ---------- input sources ---------- */
  function loadImage(blob) {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      scan = { kind: 'image', canvas: c, data: g.getImageData(0, 0, c.width, c.height), end: Date.now(), cal: [], bias: 0 };
      tab = 'scan'; process(); render(); scrollTo(0, 0);
    };
    img.onerror = () => toast('That file is not a readable image');
    img.src = url;
  }
  function process() {
    if (!scan) return;
    if (scan.kind === 'image') {
      const r = T.vision.read(scan.data, d.crop, d.colors);
      scan.read = r; scan.error = null;
      if (r.bars.length < 30 || r.quality < 0.6) { scan.error = `Chart unclear: ${r.bars.length} candles read. Use a candlestick chart with 60+ candles, adjust the chart area, or pick the candle colors.`; scan.result = null; return; }
      scan.bars = T.stamp(r.bars, d.profile.tf, scan.end);
    }
    /* Old data and the demo never overwrite the saved M15 bias. */
    const now = scan.kind === 'image' ? scan.end : scan.bars[scan.bars.length - 1].t;
    scan.now = now;
    scan.result = T.run(scan.bars, { now, tf: scan.tf, demo: scan.demo, biasOverride: scan.bias || (scan.demo ? 1 : 0), remember: scan.kind === 'image' && Math.abs(Date.now() - now) < 15 * 60e3 });
  }
  function demo() {
    let seed = 3539, p = 6800; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const bars = []; const end = Date.UTC(2026, 11, 10, 14, 15);
    for (let i = 0; i < 260; i++) { const drift = [1.6, -0.7, 1.8, -0.9][Math.floor(i / 22) % 4] + 0.15;
      const o = p, c = o + drift + (rnd() - 0.5) * 6 + (i % 37 === 0 ? 7 : 0); p = c;
      bars.push({ t: end - (259 - i) * 300e3, o, c, h: Math.max(o, c) + rnd() * 2.5, l: Math.min(o, c) - rnd() * 2.5, v: 500 + rnd() * 900 }); }
    scan = { kind: 'data', label: 'Demo data (not a real market)', bars, bias: 0, tf: '5', demo: true }; tab = 'scan'; process(); render();
  }
  function parseCSV(text) {
    const rows = text.trim().split(/\r?\n/).map(r => r.split(/[,;\t]/));
    const head = rows.shift().map(h => h.trim().toLowerCase().replace(/"/g, ''));
    const col = (...n) => head.findIndex(h => n.includes(h));
    const i = { t: col('time', 'date', 'datetime', 'timestamp'), o: col('open'), h: col('high'), l: col('low'), c: col('close'), v: col('volume', 'vol') };
    if ([i.t, i.o, i.h, i.l, i.c].includes(-1)) throw new Error('CSV needs time, open, high, low, close columns');
    const bars = rows.map(r => { const raw = String(r[i.t]).replace(/"/g, ''); const t = /^\d+$/.test(raw) ? +raw * (raw.length > 11 ? 1 : 1000) : Date.parse(raw);
      return { t, o: +r[i.o], h: +r[i.h], l: +r[i.l], c: +r[i.c], v: i.v < 0 ? 0 : +r[i.v] || 0 }; })
      .filter(b => [b.t, b.o, b.h, b.l, b.c].every(Number.isFinite)).sort((a, b) => a.t - b.t).slice(-1500);
    if (bars.length < 30) throw new Error('Need at least 30 rows');
    return bars;
  }
  async function paste() {
    try { for (const item of await navigator.clipboard.read()) { const type = item.types.find(t => t.startsWith('image/')); if (type) return loadImage(await item.getType(type)); }
      toast('No image on the clipboard'); } catch (e) { toast('Clipboard blocked here. Use Upload instead.'); }
  }
  const canCapture = () => !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  async function startLive() {
    let stream; try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true }); } catch (e) { return toast('Screen capture was not allowed'); }
    const video = document.createElement('video'); video.srcObject = stream; video.muted = true; await video.play();
    if (d.alerts && 'Notification' in window) Notification.requestPermission();
    const grab = () => {
      if (!video.videoWidth) return;
      const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(video, 0, 0);
      const prev = scan && scan.result && scan.result.E.verdict;
      scan = { kind: 'image', live: true, canvas: c, data: g.getImageData(0, 0, c.width, c.height), end: Date.now(), cal: scan && scan.live ? scan.cal : [], bias: scan && scan.live ? scan.bias : 0 };
      process(); if (tab === 'scan') render();
      const E = scan.result && scan.result.E;
      if (E && E.verdict !== 'WAIT' && E.verdict !== prev) alertUser(`${E.verdict} setup · grade ${E.grade}`);
    };
    live = { stream, timer: setInterval(grab, d.liveSeconds * 1000) };
    stream.getVideoTracks()[0].onended = stopLive; setTimeout(grab, 500); toast('Live watch on. Keep this tab open.');
  }
  function stopLive() { if (!live) return; clearInterval(live.timer); live.stream.getTracks().forEach(t => t.stop()); live = null; render(); }
  function alertUser(msg) { if (!d.alerts) return; if (navigator.vibrate) navigator.vibrate([120, 80, 120]); toast(msg);
    if ('Notification' in window && Notification.permission === 'granted') navigator.serviceWorker.ready.then(r => r.showNotification('T58', { body: msg, icon: 'icons/icon-192.png' })); }

  /* ---------- chart ---------- */
  function priceFn() {
    if (scan.kind === 'data') return (v) => v.toFixed(2);
    const c = scan.cal; if (c.length < 2 || c[0].v === c[1].v) return null;
    const m = (c[1].p - c[0].p) / (c[1].v - c[0].v); return (v) => (c[0].p + (v - c[0].v) * m).toFixed(2);
  }
  const priceNum = () => { const f = priceFn(); return f ? (v) => +f(v) : null; };
  function paint() {
    const cv = $('#chart'); if (!cv) return;
    const g = cv.getContext('2d'), r = scan.result;
    let map;
    if (scan.kind === 'image') {
      cv.width = scan.canvas.width; cv.height = scan.canvas.height; g.drawImage(scan.canvas, 0, 0);
      const xs = scan.read.xs, H = cv.height;
      const right = cv.width * (1 - d.crop.r);
      if (!r) { g.strokeStyle = '#e8c268'; g.lineWidth = 3; g.strokeRect(cv.width * d.crop.l, H * d.crop.t, cv.width * (1 - d.crop.l - d.crop.r), H * (1 - d.crop.t - d.crop.b)); return; }
      map = { x: (i) => i < xs.length ? xs[i] : xs[xs.length - 1] + (i - xs.length + 1) * scan.read.pitch, y: (v) => H - v, right, unit: cv.width / Math.min(900, Math.max(420, cv.width / 2)), price: priceFn() };
    } else {
      cv.width = 1200; cv.height = 800; g.fillStyle = '#0d0f16'; g.fillRect(0, 0, 1200, 800);
      const bars = scan.bars, from = Math.max(0, bars.length - 130), view = bars.slice(from);
      const p = r && r.E.plan, ys = view.flatMap(b => [b.h, b.l]).concat(p ? [p.stop, p.target] : []);
      const hi = Math.max(...ys), lo = Math.min(...ys), y = (v) => 40 + (hi - v) / ((hi - lo) || 1) * 720, step = 1120 / (view.length + 6);
      const x = (i) => 30 + (i - from + 0.5) * step;
      view.forEach((b, k) => { const i = from + k, col = b.c >= b.o ? '#26a69a' : '#ef5350'; g.fillStyle = col;
        g.fillRect(x(i) - 0.7, y(b.h), 1.4, y(b.l) - y(b.h)); g.fillRect(x(i) - step * 0.33, y(Math.max(b.o, b.c)), step * 0.66, Math.max(1, Math.abs(y(b.o) - y(b.c)))); });
      map = { x, y, right: 1180, unit: 2, price: priceFn() };
    }
    g.save(); if (scan.kind === 'data') { g.beginPath(); g.rect(20, 0, 1180, 800); g.clip(); }
    T.overlay.draw(g, T.overlay.build(r.A, r.E, d, map)); g.restore();
  }

  /* ---------- views ---------- */
  const chips = (act, opts, cur) => `<div class="chips">${opts.map(([v, l]) => `<button data-act="${act}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
  function contextCard() {
    const p = d.profile, today = T.ny(Date.now()).day, saved = d.bias[p.instrument];
    const age = saved ? Math.round((Date.now() - saved.at) / 60e3) : null;
    return `<div class="card"><h2>Before you scan</h2>
      <p class="mute">Instrument</p>${chips('inst', Object.keys(S.INSTRUMENTS).map(k => [k, k]), p.instrument)}
      <p class="mute" style="margin-top:10px">Timeframe on your chart</p>${chips('tf', TF, p.tf)}
      <div class="row between" style="margin-top:12px"><span class="mute">M15 bias: ${saved && age < 120 ? `<b class="${saved.dir === 1 ? 'LONG' : 'SHORT'}">${saved.dir === 1 ? 'Bullish' : 'Bearish'}</b> · ${age}m ago` : 'not scanned'}</span>
      <button class="sm ${d.newsOk === today ? 'primary' : ''}" data-act="news">${d.newsOk === today ? '✓ News is clear' : 'News is clear?'}</button></div></div>`;
  }
  function scanView() {
    const st = S.strategy();
    if (!scan) return `<h1>${d.profile.name ? 'Ready, ' + esc(d.profile.name) : 'Scan any chart'}</h1>
      <button class="hero primary" data-act="upload">Scan a chart screenshot<small>TradingView, AlphaTrader, MT5, Google, any candlestick chart</small></button>
      <div class="grid" style="margin-bottom:12px"><button data-act="paste">Paste screenshot</button>
      ${canCapture() ? '<button data-act="live">Watch screen live</button>' : '<button data-act="demo">Try the demo</button>'}
      <button data-act="csv">Import price CSV</button>${canCapture() ? '<button data-act="demo">Try the demo</button>' : '<button data-act="help">How it works</button>'}</div>
      ${contextCard()}
      <div class="card"><div class="row between"><div><h2>Active strategy</h2><b>${esc(st.name)}</b></div><button class="sm" data-act="go" data-v="strategies">Change</button></div></div>`;
    const r = scan.result, E = r && r.E;
    let h = `<div class="row between" style="margin-bottom:10px"><button class="sm ghost" data-act="clear">← New scan</button>${live ? '<button class="sm danger" data-act="stop">● Stop live watch</button>' : `<span class="badge">${esc(scan.label || (scan.kind === 'image' ? scan.read.bars.length + ' candles read' : ''))}</span>`}</div>`;
    if (scan.error) h += `<div class="card"><div class="verdict"><b class="WAIT">WAIT</b></div><p style="margin-top:8px">${esc(scan.error)}</p></div>`;
    else {
      h += `<div class="card"><div class="verdict"><b class="${E.verdict}">${E.verdict}</b><span class="badge">${E.grade ? 'Grade ' + E.grade : E.passed + '/' + E.total + ' rules'}</span></div>
        <div class="meter"><i style="width:${E.total ? E.passed / E.total * 100 : 0}%"></i></div>
        <p>${esc(E.reason)}</p><p class="mute" style="margin-top:6px">${esc(st.name)} · ${esc(E.phase)}${E.tag ? ' · ' + esc(E.tag) : ''}</p></div>`;
    }
    h += `<div class="chartwrap" id="wrap"><canvas id="chart"></canvas></div>
      <div class="row" style="margin-bottom:12px"><button class="sm" data-act="zoom">Zoom chart</button>${scan.kind === 'image' ? '<button class="sm" data-act="cal">Set prices</button>' + (location.protocol === 'file:' ? '' : '<button class="sm" data-act="save-img">Save image</button>') : ''}</div>`;
    const p = E && E.plan;
    if (p) {
      const f = priceFn(), size = S.contracts(p, priceNum()), v = (x) => f ? f(x) : 'on chart';
      h += `<div class="card"><h2>${E.verdict === 'WAIT' ? 'Plan on watch (not valid yet)' : 'Trade plan'}</h2>
        <div class="plan"><div><span>ENTRY</span><b>${v(p.entry)}</b></div><div><span>STOP</span><b class="SHORT">${v(p.stop)}</b></div><div><span>TARGET</span><b class="LONG">${v(p.target)}</b></div>
        <div><span>R:R</span><b>1:${p.rr.toFixed(1)}</b></div><div><span>CLOSE 50% AT</span><b>${v(p.partial)}</b></div><div><span>STOP TO BE PAST</span><b>${p.breakeven == null ? '—' : v(p.breakeven)}</b></div></div>
        ${size ? `<p style="margin-top:10px"><b>${size.qty} ${d.profile.instrument}</b> <span class="mute">at $${size.budget.toFixed(0)} risk · ${size.points.toFixed(2)} pts stop${size.qty === 0 ? ' · stop is too wide for one contract' : ''}</span></p>` : '<p class="mute" style="margin-top:10px">Tap “Set prices” for real price levels and position size.</p>'}
        <button style="width:100%;margin-top:10px" data-act="log">Save to journal</button></div>`;
    }
    if (E) h += `<div class="card"><h2>Checklist</h2>${E.rules.map(x => `<div class="rule ${x.status}"><i>${{ pass: '✓', fail: '✕', wait: '…', na: '–' }[x.status]}</i><div>${esc(x.name)}${x.required ? '' : ' <span class="mute">(bonus)</span>'}<small>${esc(x.note)}</small></div></div>`).join('')}</div>`;
    h += contextCard() + `<div class="card"><h2>Bias override</h2>${chips('bias', [[0, 'Auto'], [1, 'Bullish'], [-1, 'Bearish']], scan.bias)}</div>`;
    if (scan.kind === 'image') {
      const sl = (k, l) => `<label>${l}<input type="range" min="0" max="0.45" step="0.01" value="${d.crop[k]}" data-crop="${k}"></label>`;
      h += `<div class="card"><details ${scan.error ? 'open' : ''}><summary>Reading looks off?</summary><p class="mute" style="margin:8px 0">Trim away price labels, menus and volume.</p>
        <div class="grid">${sl('t', 'Top')}${sl('b', 'Bottom')}${sl('l', 'Left')}${sl('r', 'Right')}</div>
        <div class="row"><button class="sm" data-act="colors">Pick candle colors</button><button class="sm" data-act="autocolors">Auto colors</button></div></details></div>`;
    }
    return h;
  }
  function strategiesView() {
    if (editing) {
      const s = editing;
      return `<h1>${s.isNew ? 'New strategy' : 'Edit strategy'}</h1><div class="card">
        <label>Name<input id="s-name" value="${esc(s.name)}"></label>
        <div class="grid3"><label>Min R:R<input id="s-rr" type="number" step="0.5" min="1" value="${s.minRR}"></label><label>From (ET)<input id="s-from" type="time" value="${s.from}"></label><label>To (ET)<input id="s-to" type="time" value="${s.to}"></label></div></div>
        <div class="card"><h2>Rules</h2>${Object.entries(T.RULES).map(([k, r]) => `<label>${esc(r.name)} <span class="mute">· ${esc(r.hint)}</span><select data-rule="${k}">${[['off', 'Off'], ['req', 'Required'], ['bonus', 'Bonus (raises grade)']].map(([v, l]) => `<option value="${v}" ${(s.rules[k] || 'off') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div>
        <div class="grid"><button data-act="cancel">Cancel</button><button class="primary" data-act="save-strategy">Save</button></div>`;
    }
    const names = { structure: 'Swing structure · BOS / CHoCH', internal: 'Internal structure', ob: 'Order blocks', fvg: 'Fair value gaps', liquidity: 'Liquidity · PDH/PDL · sweeps', sessions: 'Asia / London / NY sessions', fib: 'Fib 0.5 / 0.618 / 0.786', volume: 'Volume profile (CSV data only)' };
    return `<h1>Strategies</h1>${S.strategies().map(s => `<div class="card" style="${s.id === d.strategyId ? 'border-color:var(--gold)' : ''}"><b>${esc(s.name)}</b><p class="mute">${esc(s.desc || 'Custom strategy')}</p>
      <div class="row" style="margin-top:10px"><button class="sm ${s.id === d.strategyId ? 'primary' : ''}" data-act="use" data-v="${esc(s.id)}">${s.id === d.strategyId ? '✓ Active' : 'Use'}</button>
      <button class="sm" data-act="edit" data-v="${esc(s.id)}">${s.builtin ? 'Duplicate' : 'Edit'}</button>${s.builtin ? '' : `<button class="sm danger" data-act="del" data-v="${esc(s.id)}">Delete</button>`}</div></div>`).join('')}
      <button style="width:100%;margin-bottom:16px" data-act="new">+ Build a strategy</button>
      <div class="card"><h2>SMC layers</h2>${Object.entries(names).map(([k, l]) => `<label class="switch">${l}<input type="checkbox" data-on="${k}" ${d.on[k] ? 'checked' : ''}></label>`).join('')}
      <label class="switch">Trade plan lines<input type="checkbox" data-set="showPlan" ${d.showPlan ? 'checked' : ''}></label></div>
      <div class="card"><h2>Indicators</h2>${d.indicators.map((i, n) => `<label class="switch"><span style="color:${esc(i.color)}">● ${esc(i.type.toUpperCase())} ${i.period}</span><span class="row"><button class="sm ghost danger" data-act="rm-ind" data-v="${n}">Remove</button><input type="checkbox" data-ind="${n}" ${i.on ? 'checked' : ''}></span></label>`).join('')}
      <div class="grid3" style="margin-top:12px"><label>Type<select id="i-type"><option value="ema">EMA</option><option value="sma">SMA</option><option value="bb">Bollinger</option><option value="donchian">Donchian</option></select></label><label>Length<input id="i-len" type="number" value="100" min="2" max="500"></label><label>Color<input id="i-col" type="color" value="#38bdf8"></label></div>
      <button style="width:100%" data-act="add-ind">+ Add indicator</button></div>`;
  }
  function journalView() {
    const j = d.journal, done = j.filter(x => x.result), wins = done.filter(x => x.result === 'win');
    const net = done.reduce((s, x) => s + (x.result === 'win' ? x.rr : x.result === 'loss' ? -1 : 0), 0);
    return `<h1>Journal</h1><div class="card"><div class="plan"><div><span>LOGGED</span><b>${j.length}</b></div><div><span>WIN RATE</span><b>${done.length ? Math.round(wins.length / done.length * 100) + '%' : '—'}</b></div><div><span>NET R (before costs)</span><b>${done.length ? net.toFixed(1) : '—'}</b></div></div></div>
      ${j.length ? [...j].reverse().map(x => `<div class="card"><div class="row between"><b class="${x.verdict}">${x.verdict} ${esc(x.inst)} · M${esc(x.tf)}</b><span class="mute">${new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
      <p class="mute">${esc(x.strategy)} · 1:${x.rr.toFixed(1)}${x.entry ? ` · ${x.entry} / ${x.stop} / ${x.target}` : ''}</p>
      <div class="chips" style="margin-top:8px">${['win', 'loss', 'be'].map(v => `<button data-act="result" data-v="${x.at}:${v}" class="${x.result === v ? 'on' : ''}">${v === 'be' ? 'Breakeven' : v[0].toUpperCase() + v.slice(1)}</button>`).join('')}<button data-act="rm-log" data-v="${x.at}">Delete</button></div></div>`).join('') : '<div class="card mute">Save a setup from a scan and mark how it went. That is how you find out whether the strategy actually pays.</div>'}`;
  }
  function profileView() {
    const p = d.profile, f = (k, l, type, extra = '') => `<label>${l}<input type="${type}" data-profile="${k}" value="${esc(p[k])}" ${extra}></label>`;
    return `<h1>Profile & settings</h1>
      <div class="card"><h2>You</h2>${f('name', 'Name', 'text')}<div class="grid">${f('account', 'Account size ($)', 'number', 'min="0"')}${f('riskPct', 'Risk per trade (%)', 'number', 'min="0" step="0.05"')}</div></div>
      <div class="card"><h2>News calendar</h2><p class="mute" style="margin-bottom:8px">Add CPI / NFP / FOMC days (blocks the day), or retail sales / core PCE with the release time (blocks until then, ET).</p>
      ${d.news.map((n, i) => `<div class="row between"><span>${esc(n.date)} · ${n.before ? 'until ' + esc(n.before) + ' ET' : 'all day'}</span><button class="sm ghost danger" data-act="rm-news" data-v="${i}">Remove</button></div>`).join('')}
      <div class="grid"><label>Date<input type="date" id="n-date"></label><label>Release time (optional)<input type="time" id="n-time"></label></div><button style="width:100%" data-act="add-news">+ Add news day</button></div>
      <div class="card"><h2>Engine</h2><label>Order block detection<select data-set="obMode"><option value="script" ${d.obMode === 'script' ? 'selected' : ''}>Match my SMC script</option><option value="classic" ${d.obMode === 'classic' ? 'selected' : ''}>Classic: impulse is the middle candle</option></select></label>
      <label>Live watch interval (seconds)<input type="number" min="5" data-set="liveSeconds" value="${d.liveSeconds}"></label>
      <label class="switch">Refine order blocks (last candle only)<input type="checkbox" data-set="refine" ${d.refine ? 'checked' : ''}></label>
      <label class="switch">Setup alerts<input type="checkbox" data-set="alerts" ${d.alerts ? 'checked' : ''}></label></div>
      <div class="card"><h2>Install & share</h2><p class="mute"><b>Android:</b> browser menu → Install app. Then screenshot a chart → Share → T58.<br><b>iPhone:</b> Safari → Share → Add to Home Screen. Screenshot, copy it, tap Paste.<br><b>Floating button over other apps:</b> Android only, see the android folder in the repo.</p></div>
      <div class="card"><h2>Your data</h2><p class="mute" style="margin-bottom:10px">Stored only on this device. Screenshots are never uploaded.</p><div class="row">${location.protocol === 'file:' ? '' : '<button class="sm" data-act="export">Export backup</button>'}<button class="sm" data-act="import">Import backup</button><button class="sm danger" data-act="reset">Reset all</button></div></div>
      <p class="mute" style="text-align:center">Analysis only. It never places orders. Not financial advice.</p>`;
  }
  function render() {
    view.innerHTML = { scan: scanView, strategies: strategiesView, journal: journalView, profile: profileView }[tab]();
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'scan' && scan) paint();
  }
  function download(name, href) { const a = document.createElement('a'); a.href = href; a.download = name; a.click(); }

  /* ---------- chart taps: price calibration and color picking ---------- */
  let tap = null;
  function chartTap(e) {
    if (!tap || e.target.id !== 'chart') return;
    const cv = e.target, r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
    if (tap.type === 'cal') {
      const price = parseFloat(prompt('Price at the level you tapped:'));
      if (!Number.isFinite(price)) { tap = null; return toast('Cancelled'); }
      tap.points.push({ v: cv.height - y, p: price });
      if (tap.points.length < 2) return toast('Now tap a second level, far from the first');
      scan.cal = tap.points; tap = null; render(); toast('Prices set for this chart');
    } else {
      const px = scan.data.data, k = (Math.round(y) * cv.width + Math.round(x)) * 4, col = [px[k], px[k + 1], px[k + 2]];
      if (!tap.up) { tap.up = col; return toast('Now tap the body of a DOWN candle'); }
      d.colors = { up: tap.up, down: col }; tap = null; commit(); process(); render(); toast('Colors saved');
    }
  }

  const actions = {
    upload: () => $('#file').click(), csv: () => $('#csv').click(), paste, demo, live: startLive, stop: stopLive,
    help: () => toast('Screenshot a chart, then tap Scan. Do M15 first, then M1 or M5.'),
    go: (v) => { tab = v; render(); }, clear: () => { stopLive(); scan = null; tap = null; render(); },
    inst: (v) => { d.profile.instrument = v; commit(); process(); render(); },
    tf: (v) => { d.profile.tf = v; commit(); if (scan && scan.kind === 'image') process(); render(); },
    bias: (v) => { scan.bias = +v; process(); render(); },
    news: () => { const t = T.ny(Date.now()).day; d.newsOk = d.newsOk === t ? null : t; commit(); process(); render(); },
    zoom: () => { const w = $('#wrap'); w.classList.toggle('zoom'); w.scrollLeft = w.scrollWidth; },
    cal: () => { tap = { type: 'cal', points: [] }; toast('Tap a price level on the chart'); $('#wrap').scrollIntoView({ behavior: 'smooth' }); },
    colors: () => { tap = { type: 'color' }; toast('Tap the body of an UP candle'); $('#wrap').scrollIntoView({ behavior: 'smooth' }); },
    autocolors: () => { d.colors = null; commit(); process(); render(); },
    'save-img': () => download('t58-scan.png', $('#chart').toDataURL('image/png')),
    log: () => { const E = scan.result.E, p = E.plan, f = priceFn();
      d.journal.push({ at: Date.now(), verdict: E.verdict, inst: d.profile.instrument, tf: scan.tf || d.profile.tf, strategy: S.strategy().name, rr: p.rr, entry: f && f(p.entry), stop: f && f(p.stop), target: f && f(p.target) });
      commit(); toast('Saved to journal'); },
    result: (v) => { const [at, res] = v.split(':'), x = d.journal.find(j => j.at === +at); x.result = x.result === res ? null : res; commit(); render(); },
    'rm-log': (v) => { d.journal = d.journal.filter(j => j.at !== +v); commit(); render(); },
    use: (v) => { d.strategyId = v; commit(); process(); render(); },
    new: () => { editing = { id: 'c' + Date.now(), isNew: true, name: 'My strategy', rules: { trigger: 'req', zone: 'req', rr: 'req' }, minRR: 2, from: '02:00', to: '10:00' }; render(); },
    edit: (v) => { const s = S.strategies().find(s => s.id === v); editing = JSON.parse(JSON.stringify(s)); if (s.builtin) Object.assign(editing, { id: 'c' + Date.now(), builtin: false, isNew: true, name: s.name + ' (copy)', desc: '' }); render(); scrollTo(0, 0); },
    cancel: () => { editing = null; render(); },
    'save-strategy': () => {
      const rules = {}; document.querySelectorAll('[data-rule]').forEach(e => { if (e.value !== 'off') rules[e.dataset.rule] = e.value; });
      if (!Object.values(rules).includes('req')) return toast('Make at least one rule Required');
      const s = { id: editing.id, name: $('#s-name').value.trim() || 'My strategy', minRR: +$('#s-rr').value || 2, from: $('#s-from').value || '00:00', to: $('#s-to').value || '23:59', rules };
      d.custom = d.custom.filter(c => c.id !== s.id).concat(s); d.strategyId = s.id; editing = null; commit(); process(); render(); },
    del: (v) => { if (!confirm('Delete this strategy?')) return; d.custom = d.custom.filter(c => c.id !== v); if (d.strategyId === v) d.strategyId = 'm15pro'; commit(); process(); render(); },
    'add-ind': () => { const period = Math.max(2, Math.min(500, Math.round(+$('#i-len').value || 20))); d.indicators.push({ type: $('#i-type').value, period, color: $('#i-col').value, on: true }); commit(); render(); },
    'rm-ind': (v) => { d.indicators.splice(+v, 1); commit(); render(); },
    'add-news': () => { const date = $('#n-date').value; if (!date) return toast('Pick a date'); d.news.push({ date, before: $('#n-time').value || null }); d.news.sort((a, b) => a.date.localeCompare(b.date)); commit(); process(); render(); },
    'rm-news': (v) => { d.news.splice(+v, 1); commit(); process(); render(); },
    export: () => download('t58-backup.json', URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' }))),
    import: () => $('#backup').click(),
    reset: () => { if (confirm('Erase settings, strategies and journal?')) { d = S.reset(); scan = null; render(); } }
  };

  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-tab]'); if (nav) { tab = nav.dataset.tab; editing = null; render(); scrollTo(0, 0); return; }
    const b = e.target.closest('[data-act]'); if (b) { e.preventDefault(); actions[b.dataset.act](b.dataset.v); return; }
    chartTap(e);
  });
  document.addEventListener('change', (e) => {
    const t = e.target, val = t.type === 'checkbox' ? t.checked : t.value;
    if (t.id === 'file' && t.files[0]) { loadImage(t.files[0]); t.value = ''; }
    else if (t.id === 'csv' && t.files[0]) { t.files[0].text().then(x => { const bars = parseCSV(x); scan = { kind: 'data', label: bars.length + ' CSV candles', bars, bias: 0 };
      scan.tf = String(Math.max(1, Math.round(Math.min(...bars.slice(-20).slice(1).map((b, i) => b.t - bars.slice(-20)[i].t)) / 60e3))); process(); tab = 'scan'; render(); }).catch(err => toast(err.message)); t.value = ''; }
    else if (t.id === 'backup' && t.files[0]) { t.files[0].text().then(x => { const o = JSON.parse(x); if (!o.profile) throw 0; d = S.replace(o); render(); toast('Backup restored'); }).catch(() => toast('Not a T58 backup file')); t.value = ''; }
    else if (t.dataset.on) { d.on[t.dataset.on] = val; commit(); }
    else if (t.dataset.ind) { d.indicators[+t.dataset.ind].on = val; commit(); }
    else if (t.dataset.set) { d[t.dataset.set] = t.dataset.set === 'liveSeconds' ? Math.max(5, +val || 15) : val; commit(); process(); }
    else if (t.dataset.profile) { const k = t.dataset.profile; d.profile[k] = t.type === 'number' ? Math.max(0, +val || 0) : val; commit(); }
    else if (t.dataset.crop) { d.crop[t.dataset.crop] = +val; commit(); process(); render(); }
  });
  /* the Android overlay writes settings too (saved bias, timeframe): pick them up on return */
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { d = S.load(); if (tab === 'scan' && !tap) render(); } });
  window.addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) loadImage(f); });
  setInterval(() => { const t = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
    $('#clock').textContent = `${t} ET · ${T.inWindow(S.strategy(), Date.now()) ? 'window open' : 'window closed'}`; }, 1000);

  /* Screenshot shared to the installed app (Android share sheet) */
  async function takeShared() {
    if (!location.search.includes('shared') || !window.caches) return;
    const c = await caches.open('t58-share'), r = await c.match('shared-image');
    if (r) { loadImage(await r.blob()); await c.delete('shared-image'); }
    history.replaceState(null, '', location.pathname);
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
  render(); takeShared();
})(window.T58);
