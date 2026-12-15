package com.t58.engine;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/** Floating bubble: capture the screen, run the web engine on it, draw the levels over the chart. */
public class OverlayService extends Service {
    private static final int ONGOING = 1, STOPPED = 2;
    private static final String ACTION_SCAN = "com.t58.engine.SCAN", ACTION_STOP = "com.t58.engine.STOP";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WindowManager windows;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private WebView engine;
    private TextView bubble;
    private DrawView drawing;
    private LinearLayout panel;
    private View editor;
    private WindowManager.LayoutParams bubbleParams;
    private int width, height, dpi;
    private boolean ready, busy, auto, collapsed;
    private long autoMs = 15000;
    private int alertId = 100;

    /* choices made on the overlay, sent with the next scan */
    private String forcedTf = "", strategy = "", view = "";
    private Boolean news = null;
    private JSONObject crop = null;
    private JSONArray cal = null;
    private JSONObject lastResult = null;

    /* Follow the chart: while a drawing is up, watch a coarse copy of the screen. When you scroll,
       zoom or swipe, the drawing is taken down at once (it would no longer sit on the candles) and
       the chart is read again as soon as it stops moving, so lines and markers land back on it. */
    private int[] lastGrid = null;
    private int stableTicks = 0;
    private boolean moving = false, follow = true;
    private long quietUntil = 0, movingSince = 0;
    private static final int GRID_COLS = 27, GRID_ROWS = 48;
    private final Runnable motion = this::watchMotion;

    private final Runnable autoScan = new Runnable() {
        @Override
        public void run() {
            if (!auto) return;
            scan();
            main.postDelayed(this, autoMs);
        }
    };
    private final Runnable timeout = () -> {
        if (busy) { finishScan(); Toast.makeText(this, "Scan timed out, try again", Toast.LENGTH_SHORT).show(); }
    };

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_STOP.equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        if (ACTION_SCAN.equals(intent.getAction())) {
            if (projection == null) stopSelf();
            else main.postDelayed(this::scan, 600); // give the notification shade time to close
            return START_NOT_STICKY;
        }
        if (projection != null) return START_NOT_STICKY;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel("run", "Scanner running", NotificationManager.IMPORTANCE_LOW));
        NotificationChannel setup = new NotificationChannel("setup", "Setup and price alerts", NotificationManager.IMPORTANCE_HIGH);
        setup.enableVibration(true);
        nm.createNotificationChannel(setup);
        Notification note = new Notification.Builder(this, "run").setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("T58 scanner is on").setContentText("Tap the bubble to scan. Long-press for auto watch.")
                .addAction(new Notification.Action.Builder(null, "Scan", service(ACTION_SCAN)).build())
                .addAction(new Notification.Action.Builder(null, "Stop", service(ACTION_STOP)).build())
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(ONGOING, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(ONGOING, note);

        MediaProjectionManager m = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        projection = m.getMediaProjection(intent.getIntExtra("code", 0), (Intent) intent.getParcelableExtra("data"));
        if (projection == null) { stopSelf(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                // Android can end screen capture (for example when the phone locks). Say so instead of going quiet.
                NotificationManager n = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                n.notify(STOPPED, new Notification.Builder(OverlayService.this, "setup").setSmallIcon(R.drawable.ic_stat)
                        .setContentTitle("T58 scanner stopped").setContentText("Alerts are off. Tap to start it again.")
                        .setContentIntent(openApp()).setAutoCancel(true).build());
                stopSelf();
            }
        }, main);

        windows = (WindowManager) getSystemService(WINDOW_SERVICE);
        measure();
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        // Android 14 allows one virtual display per grant, so keep it and attach the surface only while scanning.
        display = projection.createVirtualDisplay("t58", width, height, dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, null, null, null);
        createEngine();
        createBubble();
        return START_NOT_STICKY;
    }

    private PendingIntent service(String action) {
        return PendingIntent.getService(this, action.hashCode(), new Intent(this, OverlayService.class).setAction(action),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent openApp() {
        return PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        closeEditor();
        clear(); // drawings from the old orientation would sit in the wrong place
        cal = null;
    }

    @SuppressWarnings("deprecation")
    private void measure() {
        DisplayMetrics dm = new DisplayMetrics();
        windows.getDefaultDisplay().getRealMetrics(dm);
        width = dm.widthPixels;
        height = dm.heightPixels;
        dpi = dm.densityDpi;
    }

    private void createEngine() {
        engine = new WebView(this);
        WebSettings s = engine.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        engine.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void result(String json) { main.post(() -> show(json)); }

            @JavascriptInterface
            public void note(String text) { main.post(() -> Toast.makeText(OverlayService.this, text, Toast.LENGTH_LONG).show()); }
        }, "Android");
        engine.setWebViewClient(new android.webkit.WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) { ready = true; }
        });
        engine.loadUrl("file:///android_asset/web/engine.html");
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private WindowManager.LayoutParams params(int w, int h, int extraFlags) {
        return new WindowManager.LayoutParams(w, h, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | extraFlags, PixelFormat.TRANSLUCENT);
    }

    private GradientDrawable shape(String fill, String stroke, int radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor(fill));
        g.setCornerRadius(dp(radius));
        g.setStroke(dp(1), Color.parseColor(stroke));
        return g;
    }

    private void createBubble() {
        bubble = new TextView(this);
        bubble.setText("T58");
        bubble.setGravity(Gravity.CENTER);
        bubble.setTypeface(Typeface.DEFAULT_BOLD);
        paintBubble("#27d3ff");
        bubbleParams = params(dp(58), dp(58), 0);
        bubbleParams.gravity = Gravity.TOP | Gravity.START;
        bubbleParams.x = dp(8);
        bubbleParams.y = height / 2;
        bubble.setOnTouchListener(new View.OnTouchListener() {
            float downX, downY;
            int startX, startY;
            boolean moved, held;
            final Runnable hold = () -> { held = true; toggleAuto(); };

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX(); downY = e.getRawY();
                        startX = bubbleParams.x; startY = bubbleParams.y;
                        moved = false; held = false;
                        main.postDelayed(hold, 600);
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        if (Math.abs(e.getRawX() - downX) > dp(8) || Math.abs(e.getRawY() - downY) > dp(8)) {
                            moved = true;
                            main.removeCallbacks(hold);
                        }
                        if (moved) {
                            bubbleParams.x = startX + (int) (e.getRawX() - downX);
                            bubbleParams.y = startY + (int) (e.getRawY() - downY);
                            windows.updateViewLayout(bubble, bubbleParams);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        main.removeCallbacks(hold);
                        if (!moved && !held) {
                            if (drawing != null) clear(); else scan();
                        }
                        return true;
                    default:
                        main.removeCallbacks(hold);
                        return true;
                }
            }
        });
        windows.addView(bubble, bubbleParams);
    }

    private void paintBubble(String color) {
        bubble.setTextColor(Color.parseColor(color));
        bubble.setBackground(shape("#ee0a1028", color, 29));
    }

    private void toggleAuto() {
        auto = !auto;
        Toast.makeText(this, auto ? "Auto watch on: scanning every " + autoMs / 1000 + "s" : "Auto watch off", Toast.LENGTH_SHORT).show();
        bubble.setText(auto ? "AUTO" : "T58");
        main.removeCallbacks(autoScan);
        if (auto) main.post(autoScan);
    }

    private void clear() {
        stopMotionWatch();
        if (drawing != null) { windows.removeView(drawing); drawing = null; }
        if (panel != null) { windows.removeView(panel); panel = null; }
    }

    private void scan() {
        if (busy || !ready || editor != null) return;
        busy = true;
        clear();
        bubble.setVisibility(View.INVISIBLE); // keep our own UI out of the capture
        int oldW = width, oldH = height;
        measure();
        if (oldW != width || oldH != height) { // rotated
            reader.close();
            reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
            display.resize(width, height, dpi);
        }
        main.postDelayed(() -> {
            Image stale = reader.acquireLatestImage();
            if (stale != null) stale.close();
            display.setSurface(reader.getSurface());
            main.postDelayed(() -> grab(0), 350);
        }, 200);
        main.postDelayed(timeout, 8000);
    }

    private void grab(int tries) {
        if (!busy) return;
        Image image = reader.acquireLatestImage();
        if (image == null) {
            if (tries < 10) main.postDelayed(() -> grab(tries + 1), 150);
            return;
        }
        Image.Plane plane = image.getPlanes()[0];
        ByteBuffer buffer = plane.getBuffer();
        int rowWidth = plane.getRowStride() / plane.getPixelStride();
        Bitmap padded = Bitmap.createBitmap(rowWidth, height, Bitmap.Config.ARGB_8888);
        padded.copyPixelsFromBuffer(buffer);
        image.close();
        display.setSurface(null);
        Bitmap shot = Bitmap.createBitmap(padded, 0, 0, width, height);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        shot.compress(Bitmap.CompressFormat.PNG, 100, out);
        String data = "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        JSONObject o = new JSONObject();
        try {
            o.put("tf", forcedTf);
            o.put("strategy", strategy);
            o.put("view", view);
            if (news != null) o.put("news", news.booleanValue());
            if (crop != null) o.put("crop", crop);
            if (cal != null) o.put("cal", cal);
        } catch (Exception ignored) { }
        news = null; // applied once
        engine.evaluateJavascript("scan(" + JSONObject.quote(data) + "," + o + ")", null);
    }

    private void finishScan() {
        busy = false;
        main.removeCallbacks(timeout);
        if (display != null) display.setSurface(null);
        if (bubble != null) bubble.setVisibility(View.VISIBLE);
    }

    private void show(String json) {
        if (!busy) return; // a late answer after a timeout
        finishScan();
        try {
            JSONObject r = new JSONObject(json);
            lastResult = r;
            String verdict = r.getString("verdict");
            paintBubble(colorFor(verdict));
            autoMs = Math.max(10, r.optInt("interval", 15)) * 1000L;
            JSONArray events = r.optJSONArray("events");
            for (int i = 0; events != null && i < events.length(); i++) {
                JSONObject e = events.getJSONObject(i);
                alert(e.getString("title"), e.getString("body"));
            }
            // In auto mode stay out of the way unless there is a setup.
            if (auto && verdict.equals("WAIT")) return;

            drawing = new DrawView(this, r.getJSONArray("shapes"));
            WindowManager.LayoutParams full = fullScreen(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            full.alpha = 0.8f; // Android 12+ lets touches pass through only at or below this opacity
            drawing.setAlpha(0f);
            windows.addView(drawing, full);
            drawing.animate().alpha(1f).setDuration(180).start();
            showPanel();
            follow = r.optBoolean("follow", true);
            if (follow) startMotionWatch();
        } catch (Exception e) {
            Toast.makeText(this, "Scan failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private static String colorFor(String verdict) {
        return verdict.equals("LONG") ? "#34d399" : verdict.equals("SHORT") ? "#ff5d73" : "#27d3ff";
    }

    private WindowManager.LayoutParams fullScreen(int flags) {
        WindowManager.LayoutParams p = params(width, height, flags
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
        p.gravity = Gravity.TOP | Gravity.START;
        if (Build.VERSION.SDK_INT >= 28)
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        return p;
    }

    private TextView label(String text, int size, String color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(size);
        t.setTextColor(Color.parseColor(color));
        return t;
    }

    private void rescan() { clear(); main.postDelayed(this::scan, 120); }

    private void startMotionWatch() {
        main.removeCallbacks(motion);
        lastGrid = null; stableTicks = 0; moving = false;
        quietUntil = System.currentTimeMillis() + 900; // let the new drawing settle into the capture
        if (display != null && reader != null) display.setSurface(reader.getSurface());
        main.postDelayed(motion, 450);
    }

    private void stopMotionWatch() {
        main.removeCallbacks(motion);
        lastGrid = null; moving = false; stableTicks = 0;
        if (!busy && display != null) display.setSurface(null);
    }

    private void watchMotion() {
        if (busy || editor != null || (drawing == null && !moving)) return;
        long nowMs = System.currentTimeMillis();
        Image img = null;
        try { img = reader.acquireLatestImage(); } catch (Exception ignored) { }
        boolean still;
        if (img != null) {
            int[] g;
            try { g = grid(img, ownWindows()); } finally { img.close(); }
            if (lastGrid == null || nowMs <= quietUntil) { lastGrid = g; main.postDelayed(motion, 450); return; }
            int changed = 0, used = 0;
            for (int i = 0; i < g.length; i++) {
                if (g[i] < 0 || lastGrid[i] < 0) continue; // under T58's own panel or bubble
                used++;
                if (Math.abs(g[i] - lastGrid[i]) > 6) changed++;
            }
            lastGrid = g;
            still = changed <= Math.max(1, used) * 0.05;
            if (!still) {
                // the chart moved under the drawing: take it down now, read again once it stops
                if (!moving) movingSince = nowMs;
                moving = true; stableTicks = 0;
                if (drawing != null) { windows.removeView(drawing); drawing = null; }
            }
        } else {
            // no new frame means nothing on screen changed
            still = true;
        }
        if (moving && (still ? ++stableTicks >= 2 : nowMs - movingSince > 6000)) {
            // stopped moving (or keeps changing, e.g. a live video): read the chart again
            moving = false; lastGrid = null; stableTicks = 0;
            scan();
            return;
        }
        main.postDelayed(motion, 450);
    }

    /** Screen rectangles of T58's own windows (panel, bubble), left out of the motion check. */
    private int[][] ownWindows() {
        java.util.ArrayList<int[]> out = new java.util.ArrayList<>();
        for (View v : new View[]{panel, bubble}) {
            if (v == null || v.getVisibility() != View.VISIBLE || v.getWidth() == 0) continue;
            int[] at = new int[2];
            v.getLocationOnScreen(at);
            int pad = dp(6);
            out.add(new int[]{at[0] - pad, at[1] - pad, at[0] + v.getWidth() + pad, at[1] + v.getHeight() + pad});
        }
        return out.toArray(new int[0][]);
    }

    /** Average brightness of a coarse grid of screen cells (the status bar is skipped: its clock changes). */
    private int[] grid(Image img, int[][] skip) {
        Image.Plane pl = img.getPlanes()[0];
        ByteBuffer b = pl.getBuffer();
        int rs = pl.getRowStride(), ps = pl.getPixelStride(), top = (int) (height * 0.06), limit = b.limit();
        int[] g = new int[GRID_COLS * GRID_ROWS];
        for (int r = 0; r < GRID_ROWS; r++) for (int c = 0; c < GRID_COLS; c++) {
            int cx0 = c * width / GRID_COLS, cx1 = (c + 1) * width / GRID_COLS;
            int cy0 = top + r * (height - top) / GRID_ROWS, cy1 = top + (r + 1) * (height - top) / GRID_ROWS;
            boolean own = false;
            for (int[] k : skip) if (cx0 < k[2] && cx1 > k[0] && cy0 < k[3] && cy1 > k[1]) { own = true; break; }
            if (own) { g[r * GRID_COLS + c] = -1; continue; }
            int sum = 0, n = 0;
            for (int ky = 0; ky < 4; ky++) for (int kx = 0; kx < 4; kx++) {
                int x = (int) ((c + (kx + 0.5) / 4.0) * width / GRID_COLS);
                int y = top + (int) ((r + (ky + 0.5) / 4.0) * (height - top) / GRID_ROWS);
                int i = y * rs + x * ps;
                if (i < 0 || i + 2 >= limit) continue;
                sum += (b.get(i) & 0xff) * 3 + (b.get(i + 1) & 0xff) * 6 + (b.get(i + 2) & 0xff);
                n++;
            }
            g[r * GRID_COLS + c] = n == 0 ? 0 : sum / (n * 10);
        }
        return g;
    }

    private void js(String call, boolean thenRescan) {
        engine.evaluateJavascript(call, v -> {
            Toast.makeText(this, v == null ? "" : v.replace("\"", ""), Toast.LENGTH_SHORT).show();
            if (thenRescan) rescan();
        });
    }

    private void showPanel() {
        JSONObject r = lastResult;
        if (r == null) return;
        String verdict = r.optString("verdict", "WAIT");
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(12), dp(8), dp(12), dp(10));
        panel.setBackground(shape("#f80a1028", colorFor(verdict), 18));

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = label(verdict + (r.isNull("grade") ? "" : " " + r.optString("grade")), 22, colorFor(verdict));
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title);
        TextView sub = label((r.has("instrument") ? "  " + r.optString("instrument") + " M" + r.optString("tf") + " · " + r.optString("strategy") : ""), 12, "#93a3c4");
        sub.setSingleLine(true);
        head.addView(sub, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(chip(collapsed ? "▲" : "▼", () -> { collapsed = !collapsed; windows.removeView(panel); panel = null; showPanel(); }));
        head.addView(chip("✕", this::clear));
        panel.addView(head);

        JSONObject t = r.optJSONObject("ticket");
        JSONObject orb = r.optJSONObject("orb");
        if (t != null) {
            LinearLayout prices = new LinearLayout(this);
            prices.addView(price("ENTRY", t.optString("entry"), "#ffffff"));
            prices.addView(price("STOP", t.optString("sl"), "#ff5d73"));
            prices.addView(price("TARGET", t.optString("tp"), "#34d399"));
            panel.addView(prices);
        } else if (orb != null) {
            LinearLayout prices = new LinearLayout(this);
            prices.addView(price("BUY ABOVE", orb.optString("high"), "#34d399"));
            prices.addView(price("SELL BELOW", orb.optString("low"), "#ff5d73"));
            panel.addView(prices);
        }

        if (!collapsed) {
            if (t != null) panel.addView(label(t.optString("size") + " · risk $" + t.optInt("risk") + " · 1:" + t.optString("rr")
                    + " · last " + r.optString("lastPrice") + (r.optBoolean("manual") ? " (your price taps)" : ""), 12, "#93a3c4"));
            panel.addView(label(r.optString("reason"), 13, "#eef3ff"));
            if (!r.isNull("change") && !r.optString("change").isEmpty())
                panel.addView(label("↺ " + r.optString("change"), 13, "#ffc861"));
            JSONObject mem = r.optJSONObject("memory");
            if (mem != null) {
                String note = mem.optString("note");
                if (!note.isEmpty()) panel.addView(label(note, 12, "#27d3ff"));
                else if (!"screen".equals(mem.optString("mode")))
                    panel.addView(label(mem.optInt("onScreen") + " candles on screen · " + mem.optInt("candles") + " remembered, so zoom and scroll keep the same read", 11, "#93a3c4"));
            }
            JSONObject tr = r.optJSONObject("tracking");
            if (tr != null) panel.addView(label("🔔 " + ("open".equals(tr.optString("stage")) ? "In trade: watching stop and target" : "Watching entry " + tr.optString("entry"))
                    + (auto ? "" : ". Turn on auto watch (long-press the bubble) so price keeps being checked."), 12, "#34d399"));
            if (!r.isNull("stop") && !r.optString("stop").isEmpty()) panel.addView(label(r.optString("stop"), 13, "#ff5d73"));
            if (r.has("priced") && !r.optBoolean("priced"))
                panel.addView(label("Price labels not readable. Show the price axis, or tap Prices.", 13, "#27d3ff"));
        }

        LinearLayout row = new LinearLayout(this);
        String current = r.optString("tf");
        for (String tf : new String[]{"1", "3", "5", "15", "30", "240"}) {
            TextView c = chip(tf.equals("240") ? "H4" : "M" + tf, () -> { forcedTf = tf; rescan(); });
            if (tf.equals(current)) c.setBackground(shape("#10294a", "#27d3ff", 10));
            row.addView(c);
        }
        row.addView(chip("Strategy", () -> {
            JSONArray ids = r.optJSONArray("strategies");
            if (ids == null) return;
            for (int i = 0; i < ids.length(); i++)
                if (ids.optString(i).equals(r.optString("strategyId"))) strategy = ids.optString((i + 1) % ids.length());
            rescan();
        }));
        boolean clearNews = r.optBoolean("newsClear");
        row.addView(chip(clearNews ? "News ✓" : "News clear?", () -> { news = !clearNews; rescan(); }));
        boolean full = "full".equals(r.optString("view"));
        row.addView(chip(full ? "Strategy view" : "All layers", () -> { view = full ? "clean" : "full"; rescan(); }));
        row.addView(chip("Area", this::pickArea));
        row.addView(chip("Prices", this::pickPrices));
        if (t != null) row.addView(chip("🔔 Alert at entry", () -> engine.evaluateJavascript("armEntry()", v -> {
            Toast.makeText(this, v == null ? "" : v.replace("\"", ""), Toast.LENGTH_SHORT).show();
            if (!auto && v != null && v.contains("Watching")) toggleAuto(); // price is only checked while T58 can see the chart
        })));
        if (r.optJSONObject("tracking") != null) row.addView(chip("Stop alert", () -> js("untrack()", false)));
        if (t != null) row.addView(chip("Log trade", () -> engine.evaluateJavascript("logTrade()",
                v -> Toast.makeText(this, v.replace("\"", ""), Toast.LENGTH_SHORT).show())));
        boolean followOn = r.optBoolean("follow", true);
        row.addView(chip(followOn ? "Follow chart ✓" : "Follow chart", () -> js("setFollow(" + !followOn + ")", true)));
        row.addView(chip("Fresh read", () -> js("forget()", true)));
        HorizontalScrollView scroll = new HorizontalScrollView(this);
        scroll.setHorizontalScrollBarEnabled(false);
        scroll.addView(row);
        panel.addView(scroll);

        WindowManager.LayoutParams p = params(Math.min(width - dp(16), dp(520)), -2, 0);
        p.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        p.y = panelY;
        head.setOnTouchListener(new View.OnTouchListener() {
            float downY;
            int startY;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) { downY = e.getRawY(); startY = p.y; }
                else if (e.getAction() == MotionEvent.ACTION_MOVE && panel != null) {
                    panelY = p.y = Math.max(0, Math.min(height - dp(120), startY - (int) (e.getRawY() - downY)));
                    windows.updateViewLayout(panel, p);
                }
                return true;
            }
        });
        windows.addView(panel, p);
    }

    private int panelY = 0;

    private View price(String name, String value, String color) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(4), dp(6), dp(4), dp(6));
        box.setBackground(shape("#131b38", "#23305a", 10));
        box.addView(label(name, 10, "#93a3c4"));
        TextView v = label(value, 18, color);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        box.addView(v);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        lp.setMargins(dp(2), dp(6), dp(2), dp(4));
        box.setLayoutParams(lp);
        return box;
    }

    private TextView chip(String text, Runnable action) {
        TextView t = label(text, 14, "#eef3ff");
        t.setPadding(dp(13), dp(10), dp(13), dp(10));
        t.setMinWidth(dp(44));
        t.setGravity(Gravity.CENTER);
        t.setBackground(shape("#131b38", "#23305a", 10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(0, dp(6), dp(6), 0);
        t.setLayoutParams(lp);
        t.setOnClickListener(v -> action.run());
        return t;
    }

    private void closeEditor() {
        if (editor != null) { windows.removeView(editor); editor = null; }
    }

    private void openEditor(View v) {
        clear();
        closeEditor();
        editor = v;
        bubble.setVisibility(View.INVISIBLE);
        windows.addView(editor, fullScreen(0));
    }

    private void doneEditing(boolean rescan) {
        closeEditor();
        bubble.setVisibility(View.VISIBLE);
        if (rescan) main.postDelayed(this::scan, 150);
    }

    /** Drag a box around the candles so menus and other apps' buttons are ignored. */
    private void pickArea() {
        final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        View v = new View(this) {
            float x0, y0, x1, y1;
            final int[] at = new int[2];

            @Override
            protected void onDraw(Canvas c) {
                getLocationOnScreen(at);
                c.drawColor(Color.argb(90, 0, 0, 0));
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(Color.WHITE);
                paint.setTextSize(dp(15));
                paint.setTextAlign(Paint.Align.CENTER);
                c.drawText("Drag a box around the candles only", getWidth() / 2f, dp(80), paint);
                c.drawText("Leave the price labels outside. Tap to cancel.", getWidth() / 2f, dp(104), paint);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(dp(2));
                paint.setColor(Color.parseColor("#27d3ff"));
                c.drawRect(Math.min(x0, x1) - at[0], Math.min(y0, y1) - at[1], Math.max(x0, x1) - at[0], Math.max(y0, y1) - at[1], paint);
            }

            @Override
            public boolean onTouchEvent(MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) { x0 = x1 = e.getRawX(); y0 = y1 = e.getRawY(); }
                else if (e.getAction() == MotionEvent.ACTION_MOVE) { x1 = e.getRawX(); y1 = e.getRawY(); }
                else if (e.getAction() == MotionEvent.ACTION_UP) {
                    float w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
                    if (w < width * 0.25f || h < height * 0.15f) { doneEditing(false); return true; }
                    try {
                        crop = new JSONObject().put("l", Math.max(0, Math.min(x0, x1) / width)).put("t", Math.max(0, Math.min(y0, y1) / height))
                                .put("r", Math.max(0, 1 - Math.max(x0, x1) / width)).put("b", Math.max(0, 1 - Math.max(y0, y1) / height));
                    } catch (Exception ignored) { }
                    doneEditing(true);
                }
                invalidate();
                return true;
            }
        };
        openEditor(v);
    }

    /** Fallback when the price axis cannot be read: tap two price lines and type their prices. */
    private void pickPrices() {
        final FrameLayout root = new FrameLayout(this);
        final JSONArray points = new JSONArray();
        final TextView hint = label("Tap a price line on the chart", 15, "#ffffff");
        hint.setBackground(shape("#f20a1028", "#27d3ff", 12));
        hint.setPadding(dp(14), dp(10), dp(14), dp(10));
        root.addView(hint, new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL));
        ((FrameLayout.LayoutParams) hint.getLayoutParams()).topMargin = dp(48);
        hint.setOnClickListener(v -> doneEditing(false));
        root.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_UP && root.getChildCount() == 1) keypad(root, hint, points, e.getRawY());
            return true;
        });
        openEditor(root);
    }

    private void keypad(FrameLayout root, TextView hint, JSONArray points, float tapY) {
        final StringBuilder typed = new StringBuilder();
        final LinearLayout pad = new LinearLayout(this);
        pad.setOrientation(LinearLayout.VERTICAL);
        pad.setPadding(dp(14), dp(12), dp(14), dp(12));
        pad.setBackground(shape("#fa0a1028", "#23305a", 18));
        pad.setClickable(true);
        final TextView shown = label("Price at that line", 24, "#ffffff");
        shown.setGravity(Gravity.CENTER);
        pad.addView(shown);
        for (String[] keys : new String[][]{{"1", "2", "3"}, {"4", "5", "6"}, {"7", "8", "9"}, {".", "0", "⌫"}, {"Cancel", "OK"}}) {
            LinearLayout line = new LinearLayout(this);
            for (String key : keys) {
                TextView k = chip(key, () -> {
                    if (key.equals("Cancel")) { doneEditing(false); return; }
                    if (key.equals("OK")) {
                        try {
                            double value = Double.parseDouble(typed.toString());
                            points.put(new JSONObject().put("y", tapY).put("p", value));
                        } catch (Exception e) { return; }
                        root.removeView(pad);
                        if (points.length() < 2) { hint.setText("Now tap a second price line, far from the first"); return; }
                        JSONObject a = points.optJSONObject(0), b = points.optJSONObject(1);
                        // screen y grows downward, so the higher line must carry the higher price
                        if ((a.optDouble("p") - b.optDouble("p")) * (a.optDouble("y") - b.optDouble("y")) >= 0) {
                            Toast.makeText(this, "Those two do not fit. The upper line must have the higher price.", Toast.LENGTH_LONG).show();
                            doneEditing(false);
                            return;
                        }
                        cal = points;
                        doneEditing(true);
                        return;
                    }
                    if (key.equals("⌫")) { if (typed.length() > 0) typed.deleteCharAt(typed.length() - 1); }
                    else if (typed.length() < 12) typed.append(key);
                    shown.setText(typed.length() == 0 ? "Price at that line" : typed.toString());
                });
                k.setTextSize(18);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(52), 1);
                lp.setMargins(dp(3), dp(6), dp(3), 0);
                line.addView(k, lp);
            }
            pad.addView(line);
        }
        root.addView(pad, new FrameLayout.LayoutParams(Math.min(width - dp(32), dp(340)), -2, Gravity.CENTER));
    }

    private void alert(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(alertId++, new Notification.Builder(this, "setup").setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(openApp()).setAutoCancel(true).build());
    }

    @Override
    public void onDestroy() {
        auto = false;
        main.removeCallbacksAndMessages(null);
        if (windows != null) {
            closeEditor();
            clear();
            if (bubble != null) windows.removeView(bubble);
        }
        if (display != null) display.release();
        if (reader != null) reader.close();
        if (projection != null) projection.stop();
        if (engine != null) engine.destroy();
        display = null;
        projection = null;
        super.onDestroy();
    }

    /** Draws the engine's display list, in screen-capture coordinates. */
    static class DrawView extends View {
        private final JSONArray shapes;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int[] origin = new int[2];

        DrawView(Context context, JSONArray shapes) {
            super(context);
            this.shapes = shapes;
        }

        private static float f(JSONObject o, String key) { return (float) o.optDouble(key, 0); }

        @Override
        protected void onDraw(Canvas canvas) {
            getLocationOnScreen(origin);
            canvas.translate(-origin[0], -origin[1]);
            for (int i = 0; i < shapes.length(); i++) {
                JSONObject s = shapes.optJSONObject(i);
                if (s == null) continue;
                paint.reset();
                paint.setAntiAlias(true);
                paint.setColor(Color.parseColor(s.optString("color", "#ffffff")));
                String kind = s.optString("k");
                if (kind.equals("rect")) {
                    paint.setAlpha((int) (255 * s.optDouble("alpha", 0.2)));
                    canvas.drawRect(f(s, "x"), f(s, "y"), f(s, "x") + f(s, "w"), f(s, "y") + f(s, "h"), paint);
                } else if (kind.equals("text")) {
                    paint.setTextSize(f(s, "size"));
                    paint.setTypeface(Typeface.DEFAULT_BOLD);
                    paint.setSubpixelText(true);
                    String align = s.optString("align");
                    paint.setTextAlign(align.equals("left") ? Paint.Align.LEFT : align.equals("right") ? Paint.Align.RIGHT : Paint.Align.CENTER);
                    // dark outline keeps labels readable over candles
                    int ink = paint.getColor();
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(f(s, "size") * 0.24f);
                    paint.setStrokeJoin(Paint.Join.ROUND);
                    paint.setColor(Color.argb(220, 8, 10, 16));
                    canvas.drawText(s.optString("s"), f(s, "x"), f(s, "y"), paint);
                    paint.setStyle(Paint.Style.FILL);
                    paint.setColor(ink);
                    canvas.drawText(s.optString("s"), f(s, "x"), f(s, "y"), paint);
                } else if (kind.equals("panel")) {
                    // small rounded card (the call and the indicator readout, top-left of the chart)
                    paint.setAlpha((int) (255 * s.optDouble("alpha", 0.7)));
                    float r = f(s, "r");
                    canvas.drawRoundRect(new RectF(f(s, "x"), f(s, "y"), f(s, "x") + f(s, "w"), f(s, "y") + f(s, "h")), r, r, paint);
                } else if (kind.equals("tag")) {
                    float size = f(s, "size"), x = f(s, "x"), y = f(s, "y");
                    paint.setTextSize(size);
                    paint.setTypeface(Typeface.DEFAULT_BOLD);
                    paint.setTextAlign(Paint.Align.CENTER);
                    float w = paint.measureText(s.optString("s")) + size * 1.1f, h = size * 1.55f;
                    canvas.drawRoundRect(new RectF(x - w, y - h / 2, x, y + h / 2), h / 2, h / 2, paint);
                    paint.setColor(Color.parseColor("#0a0c12"));
                    canvas.drawText(s.optString("s"), x - w / 2, y - (paint.ascent() + paint.descent()) / 2, paint);
                } else if (kind.equals("arrow")) {
                    float u = f(s, "size"), x = f(s, "x"), y = f(s, "y");
                    int d = s.optInt("dir", 1);
                    Path a = new Path();
                    a.moveTo(x, y);
                    a.lineTo(x - u * 0.65f, y + d * u);
                    a.lineTo(x + u * 0.65f, y + d * u);
                    a.close();
                    canvas.drawPath(a, paint);
                } else {
                    float w = f(s, "w");
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(w);
                    paint.setStrokeJoin(Paint.Join.ROUND);
                    paint.setStrokeCap(s.optBoolean("dash") ? Paint.Cap.BUTT : Paint.Cap.ROUND);
                    Path path = new Path();
                    if (kind.equals("line")) {
                        if (s.optBoolean("dash")) paint.setPathEffect(new DashPathEffect(new float[]{w * 4, w * 3}, 0));
                        path.moveTo(f(s, "x1"), f(s, "y1"));
                        path.lineTo(f(s, "x2"), f(s, "y2"));
                    } else {
                        JSONArray pts = s.optJSONArray("pts");
                        if (pts == null) continue;
                        for (int k = 0; k < pts.length(); k++) {
                            JSONArray p = pts.optJSONArray(k);
                            if (k == 0) path.moveTo((float) p.optDouble(0), (float) p.optDouble(1));
                            else path.lineTo((float) p.optDouble(0), (float) p.optDouble(1));
                        }
                    }
                    canvas.drawPath(path, paint);
                }
            }
        }
    }
}
