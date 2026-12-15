# T58 Trade Engine

Runs your strategy on any candlestick chart and gives you entry, stop loss and take profit. Analysis only: it never places orders.

## Publish (GitHub Pages)
1. Put every file in the **root** of this repo (including `.nojekyll` and `.github/`) and commit to `main`.
2. Settings → Pages → Deploy from a branch → `main` / `/ (root)`.
3. Open `https://okmantz.github.io/T58-TRADE-ENGINE/`.

## Use
1. Pick instrument, timeframe and strategy.
2. For the M15 playbook, scan your **M15** chart first. This saves the bias for 2 hours.
3. Scan your **entry chart** with the **price labels visible on the right**. You get LONG / SHORT / WAIT, the Entry / SL / TP ticket, position size and the levels on your chart.
4. Check that "last price" matches your platform. If the price labels cannot be read, tap **Set prices** and tap two known levels.

Best results: candlestick chart, 60–120 candles, gridlines on, crosshair off, few drawings.

| Phone | Fastest way in |
|---|---|
| Android | The floating overlay below, or install the site and Screenshot → Share → T58 |
| iPhone | Add to Home Screen. Screenshot → Copy → Paste screenshot (iOS does not allow overlays) |
| Computer | **Watch screen live** rescans a chart window and alerts you |

## Android floating scanner (draws over any app)
1. GitHub → Actions → **Build Android APK** (runs on push, or press Run workflow).
2. Download the `T58-Engine-apk` artifact, unzip it, and install the APK.
3. Open T58 Engine → **Start floating scanner** → allow overlay, notifications and screen capture.
4. Open your chart in any app. Tap the bubble to scan, tap again to clear. Long-press for auto watch.

| Panel button | Does |
|---|---|
| M1 / M5 / M15 | Rescan as that timeframe |
| Strategy | Switch to the next strategy |
| News clear? | Confirm there is no red-folder news |
| All layers / Strategy view | Everything you switched on, or just the active strategy's indicator |
| Area | Drag a box around the candles (do this once per chart app) |
| Prices | Type two price levels if the axis cannot be read |
| Log trade | Save the plan to the APK's journal |
| 🔔 Alert at entry | Arm an alert at the plan's entry and turn on auto watch |
| Stop alert | Remove that alert |
| Follow chart | Hide the drawing while the chart moves and redraw it about a second after it stops (T58's own panel and bubble are ignored) |
| Fresh read | Forget the remembered candles for this chart and start again |

Drag the panel by its top row. ▼ shrinks it to the prices only.

The APK has its own settings, alerts and journal, separate from the website: set strategy settings and email inside the app. Each build is signed with a new debug key, so uninstall the old one before installing a newer one (this clears the app's data). Some apps block screen capture and will scan as blank. Android may end screen capture when the phone locks; T58 notifies you when it does.

## Each strategy draws its own indicator
The **Strategy view** (the default) draws what the active strategy reads, and **All layers** adds every layer you switched on.

| Strategy | Indicator on the chart |
|---|---|
| M15 Pro Trend Intraday | SMC Structure Suite (`tradingview/t58_smc_suite.pine`): swing levels, HH/HL/LH/LL, BOS/CHoCH, bias-aligned order blocks, FVGs, Asia/London/NY sessions, PDH/PDL/PWH/PWL with sweeps, the 50% premium/discount line and the structure dashboard (H4, M15, M5, M1) |
| Session Sweep Reversal | Sessions, session and previous-day levels with sweeps, BOS/CHoCH, zones |
| EMA Trend Pullback | 20/50/200 EMA, zones |
| Classic ORB | Opening range box, BUY ABOVE / SELL BELOW, 20/50 EMA |
| DTR Method | M30 midpoint areas, the M3 leg and its 0.50 |
| Your own strategies | Built from the rules you switched on |

Entry, stop and target are drawn whenever the strategy has a direction and a zone. When the rules are not all met yet (for example on the M15 chart, before your M1–M5 entry), they show as **WATCH LONG / WATCH SHORT**. A zone more than 6 ATR from price is shown to watch but never becomes a signal.

## Same call when you zoom or scroll (candle memory)
Earlier versions analysed only the candles on screen, so zooming in or out changed the structure, EMAs, zones and targets, and the call could flip from SHORT to LONG on the same chart. Now each scan is matched to the candles already seen for that instrument and timeframe (in real prices, so a different zoom still matches). The analysis always runs on the full remembered history, and the drawing is mapped back onto whatever part is on screen.

- Zoom in or out, or scroll back: same call, same entry, stop and target.
- New candles join the memory; closed candles are frozen.
- A different chart (no match) starts a fresh memory. **Fresh read** does the same by hand.
- If the call really changes on new candles, the card says "changed from X" and why.
- Memory needs a readable price scale. Without one the app falls back to on-screen candles and says so.

## Alerts
| Alert | Where it works |
|---|---|
| New setup, entry reached, stop hit, target hit, your price levels | Android overlay (auto watch) or desktop live watch, while the chart is on screen. Every candle since the last scan is checked, so a touch between scans is still caught |
| Push notifications to your phone | In the app: **Alerts → Push to your phone** (free ntfy app, no account). Every alert above is also sent as a push |
| Entry, stop and target with the phone locked | TradingView: `tradingview/t58_levels_alerts.pine` (Alerts → Copy levels script, fill in your levels, then add an alert with "Any alert() function call") |
| ORB signal, stop, target with the phone locked | TradingView: `tradingview/t58_orb_alerts.pine` (setup steps in the file) |
| Email | In the app: **Alerts → Email alerts from T58** (5 steps, the script is copied with your token already in it). Phone locked: TradingView steps on the same screen |

Screen-based alerts are only as fresh as the last scan (every 10 seconds at fastest) and can miss a fast wick. Keep a real stop order with your broker.

## Strategies
- **M15 Pro Trend Intraday**, **Session Sweep Reversal**, **EMA Trend Pullback**, plus your own.
- **Classic ORB**: first break of the opening range (default 09:30–09:45 ET) until 11:30. Entry on a candle close outside, stop on the other side of the range, target 2R. Range length, entry, stop and target are adjustable under Strategies. It waits if price has run more than 0.5R past the entry, or the stop or target has already traded.

## DTR Method
Pick **DTR Method** under Strategies. Set the macro direction and news (your call), then take **one M3 screenshot** showing about 3 hours or more (60+ candles; 120 is better). T58 builds the M30 body-midpoint areas from that chart's own candles, estimates the H4 phase from the last 4 hours, finds the M3 displacement and waits for the 0.50 retrace with a closed confirmation candle. You can override the H4 phase or add extra midpoints under Advanced. The H4 phase is an estimate because an M3 chart cannot contain real H4 candles. M30 levels need a readable price scale. DTR alerts work only while T58 is watching the chart; there is no DTR TradingView script.

The handbook leaves some things to judgment. The app fills them with defaults you can change in `T.dtr.TUNE` (`js/dtr.js`): what counts as a meaningful M30 candle, midpoint area width, minimum displacement, stop buffer, minimum target (1R) and setup freshness.

## Resources and SMC
The **Library** tab holds the DTR, MS-LSD and M15 PDFs (in `resources/`, public if the repo is public). `tradingview/t58_smc_suite.pine` is the SMC indicator with structure and sweep alerts.

## Limits
- A screenshot has no timestamps. The newest candle is assumed to be "now", so scan fresh screenshots. Session and opening-range levels are only right if the chart has no gap between the open and the newest candle.
- Prices are measured from pixels. Confirm levels on your platform before placing an order.
- Very small axis text (desktop charts around 11px) may not be readable; use Set prices.
- History is built from what you have scanned: 200 EMA needs 200+ candles in memory; previous-day levels need 2+ days. Scroll back once to fill the memory faster.
- The Android drawing does not move frame by frame with your finger. It hides while the chart moves and redraws when it stops.
- Android stops screen capture when the phone locks. Use the TradingView levels script for alerts while locked.
- Line charts (the default Google Finance view) have no candles and cannot be read.
- No automatic news feed: add news days in Profile and tap "News is clear".
- Volume profile works with CSV import only.

## How the playbook is coded
| Playbook | Rule |
|---|---|
| M15 pro trend | Bias from swing structure on the M15 scan |
| Strong POI or sweep | Asia/London/NY or PDH/PDL sweep in the last 40 candles, or an order block with a BOS |
| M1 ChoCh/BOS, M1–M5 OB/FVG | Fresh aligned break (20 candles) and a live zone |
| TP at least 1:3 | Target is the highest high / lowest low of the last 150 candles |
| Execution window | 02:00–10:00 New York |
| Confluences | Premium/discount, fib 0.5/0.618/0.786, 20/50 EMA bounce. Two or more = grade A, one = B, none = C |

The lookback numbers, stop buffer (0.15 ATR, minimum stop 0.5 ATR) and target choice are engineering defaults that the playbook does not define. Change them in `js/strategy.js`.

The structure engine ports your Pine script. The session-named setups (lull and Frank sweeps) are not all detected individually.

## Tests
`node tests/engine.test.js && node tests/dtr.test.js && node tests/history.test.js && node tests/alerts.test.js && node tests/studies.test.js`
