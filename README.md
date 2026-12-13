# T58 Trade Engine

Runs your strategy on any candlestick chart. Analysis only: it never places orders.

## Publish (GitHub Pages)
1. Put every file in the **root** of this repo (including `.nojekyll` and `.github/`) and commit to `main`.
2. Settings → Pages → Deploy from a branch → `main` / `/ (root)`.
3. Open `https://okmantz.github.io/T58-TRADE-ENGINE/`.

## Use
1. Pick instrument and timeframe.
2. Screenshot your **M15** chart and scan it. This saves the bias for 2 hours.
3. Screenshot **M1 or M5** and scan it. You get LONG / SHORT / WAIT, the checklist and the levels on your chart.
4. Tap **Set prices** and tap two price levels to get real prices and contract size.

Best results: candlestick chart, 60–120 candles, crosshair off, few drawings.

| Phone | Fastest way in |
|---|---|
| Android | Install the site as an app, then Screenshot → Share → T58 |
| iPhone | Add to Home Screen. Screenshot → Copy → Paste screenshot |
| Computer | **Watch screen live** rescans a chart window and alerts you |

## Android floating scanner (draws over your chart)
1. GitHub → Actions → **Build Android APK** → Run workflow.
2. Download the `T58-Engine-apk` artifact, unzip it, and install the APK (allow installs from that source).
3. Open T58 Engine → **Start floating scanner** → allow overlay, notifications and screen capture (**Entire screen**).
4. Open your chart. Tap the bubble to scan, tap again to clear. Long-press for auto watch (every 20s).

The APK has its own settings and journal, separate from the website. Each build is signed with a new debug key, so uninstall the old one before installing a newer one. Some apps block screen capture and will scan as blank.

## Limits
- A screenshot has no timestamps. The newest candle is assumed to be "now", so scan fresh screenshots. Session levels are approximate across market breaks.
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
