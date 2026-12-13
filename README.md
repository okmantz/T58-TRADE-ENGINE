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
| All layers / Clean view | Show or hide structure, order blocks, FVGs, sessions |
| Area | Drag a box around the candles (do this once per chart app) |
| Prices | Type two price levels if the axis cannot be read |
| Log trade | Save the plan to the APK's journal |

Drag the panel by its top row. ▼ shrinks it to the prices only.

The APK has its own settings, alerts and journal, separate from the website: set strategy settings and email inside the app. Each build is signed with a new debug key, so uninstall the old one before installing a newer one (this clears the app's data). Some apps block screen capture and will scan as blank. Android may end screen capture when the phone locks; T58 notifies you when it does.

## Alerts
| Alert | Where it works |
|---|---|
| New setup, entry reached, stop hit, target hit, your price levels | Android overlay (auto watch) or desktop live watch, while the chart is on screen |
| ORB signal, stop, target with the phone locked | TradingView: `tradingview/t58_orb_alerts.pine` (setup steps in the file) |
| Email | In the app: **Alerts → Email alerts from T58** (5 steps, the script is copied with your token already in it). Phone locked: TradingView steps on the same screen |

Screen-based alerts are only as fresh as the last scan (every 10 seconds at fastest) and can miss a fast wick. Keep a real stop order with your broker.

## Strategies
- **M15 Pro Trend Intraday**, **Session Sweep Reversal**, **EMA Trend Pullback**, plus your own.
- **Classic ORB**: first break of the opening range (default 09:30–09:45 ET) until 11:30. Entry on a candle close outside, stop on the other side of the range, target 2R. Range length, entry, stop and target are adjustable under Strategies. It waits if price has run more than 0.5R past the entry, or the stop or target has already traded.

## DTR Method
Pick **DTR Method** under Strategies, then follow the four steps on the Scan tab: macro direction and news (your call), H4 phase, M30 midpoints, M3 entry. M30 levels need a readable price scale. DTR alerts work only while T58 is watching the chart; there is no DTR TradingView script.

The handbook leaves some things to judgment. The app fills them with defaults you can change in `T.dtr.TUNE` (`js/dtr.js`): what counts as a meaningful M30 candle, midpoint area width, minimum displacement, stop buffer, minimum target (1R) and setup freshness.

## Resources and SMC
The **Library** tab holds the DTR, MS-LSD and M15 PDFs (in `resources/`, public if the repo is public). `tradingview/t58_smc_suite.pine` is the SMC indicator with structure and sweep alerts.

## Limits
- A screenshot has no timestamps. The newest candle is assumed to be "now", so scan fresh screenshots. Session and opening-range levels are only right if the chart has no gap between the open and the newest candle.
- Prices are measured from pixels. Confirm levels on your platform before placing an order.
- Very small axis text (desktop charts around 11px) may not be readable; use Set prices.
- Only what is visible is analyzed: 200 EMA needs 200+ candles; previous-day levels need 2+ days on screen.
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
`node tests/engine.test.js`
