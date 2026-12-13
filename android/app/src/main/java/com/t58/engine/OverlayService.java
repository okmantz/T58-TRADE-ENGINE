package com.t58.engine;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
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
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/** Floating bubble: capture the screen, run the web engine on it, draw the levels over the chart. */
public class OverlayService extends Service {
    private static final int ONGOING = 1, ALERT = 2;
    private static final long AUTO_MS = 20000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WindowManager windows;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private WebView engine;
    private TextView bubble;
    private DrawView drawing;
    private LinearLayout panel;
    private WindowManager.LayoutParams bubbleParams;
    private int width, height, dpi;
    private boolean ready, busy, auto;
    private String lastVerdict = "WAIT";
    private String forcedTf = "";
    private boolean newsClear;

    private final Runnable autoScan = new Runnable() {
        @Override
        public void run() {
            if (!auto) return;
            scan();
            main.postDelayed(this, AUTO_MS);
        }
    };
    private final Runnable timeout = () -> {
        if (busy) { finishScan(); Toast.makeText(this, "Scan timed out, try again", Toast.LENGTH_SHORT).show(); }
    };

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || projection != null) return START_NOT_STICKY;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel("run", "Scanner running", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel("setup", "Setup alerts", NotificationManager.IMPORTANCE_HIGH));
        Notification note = new Notification.Builder(this, "run").setSmallIcon(R.drawable.icon)
                .setContentTitle("T58 scanner is on").setContentText("Tap the bubble to scan. Long-press for auto watch.").build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(ONGOING, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(ONGOING, note);

        MediaProjectionManager m = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        projection = m.getMediaProjection(intent.getIntExtra("code", 0), (Intent) intent.getParcelableExtra("data"));
        if (projection == null) { stopSelf(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() { stopSelf(); }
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
        paintBubble("#e8c268");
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
        bubble.setBackground(shape("#ee12151f", color, 29));
    }

    private void toggleAuto() {
        auto = !auto;
        Toast.makeText(this, auto ? "Auto watch on: scanning every 20s" : "Auto watch off", Toast.LENGTH_SHORT).show();
        bubble.setText(auto ? "AUTO" : "T58");
        main.removeCallbacks(autoScan);
        if (auto) main.post(autoScan);
    }

    private void clear() {
        if (drawing != null) { windows.removeView(drawing); drawing = null; }
        if (panel != null) { windows.removeView(panel); panel = null; }
    }

    private void scan() {
        if (busy || !ready) return;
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
        engine.evaluateJavascript("scan(" + JSONObject.quote(data) + "," + JSONObject.quote(forcedTf) + "," + newsClear + ")", null);
    }

    private void finishScan() {
        busy = false;
        main.removeCallbacks(timeout);
        if (display != null) display.setSurface(null);
        if (bubble != null) bubble.setVisibility(View.VISIBLE);
    }

    private void show(String json) {
        finishScan();
        try {
            JSONObject r = new JSONObject(json);
            String verdict = r.getString("verdict");
            String color = verdict.equals("LONG") ? "#34d399" : verdict.equals("SHORT") ? "#ff5d73" : "#e8c268";
            paintBubble(color);
            boolean fresh = !verdict.equals("WAIT") && !verdict.equals(lastVerdict);
            lastVerdict = verdict;
            if (fresh) alert(verdict + " setup" + (r.isNull("grade") ? "" : " · grade " + r.getString("grade")), r.getString("reason"));
            // In auto mode stay out of the way unless there is a setup.
            if (auto && verdict.equals("WAIT")) return;

            drawing = new DrawView(this, r.getJSONArray("shapes"));
            WindowManager.LayoutParams full = params(width, height, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            full.gravity = Gravity.TOP | Gravity.START;
            full.alpha = 0.8f; // Android 12+ lets touches pass through only at or below this opacity
            if (Build.VERSION.SDK_INT >= 28)
                full.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            windows.addView(drawing, full);
            showPanel(r, verdict, color);
        } catch (Exception e) {
            Toast.makeText(this, "Scan failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private TextView label(String text, int size, String color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(size);
        t.setTextColor(Color.parseColor(color));
        return t;
    }

    private void showPanel(JSONObject r, String verdict, String color) {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(14), dp(10), dp(14), dp(10));
        panel.setBackground(shape("#f212151f", "#252a39", 16));
        String head = verdict + (r.isNull("grade") ? "" : "  " + r.optString("grade"))
                + "   " + r.optString("instrument") + " M" + r.optString("tf")
                + (r.has("total") ? "   " + r.optInt("passed") + "/" + r.optInt("total") : "");
        TextView title = label(head, 18, color);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        panel.addView(title);
        panel.addView(label(r.optString("reason"), 13, "#eef1f7"));

        LinearLayout row = new LinearLayout(this);
        for (String tf : new String[]{"15", "5", "1"}) row.addView(chip("M" + tf, () -> { forcedTf = tf; clear(); scan(); }));
        row.addView(chip(newsClear ? "News ✓" : "News clear?", () -> { newsClear = !newsClear; clear(); scan(); }));
        row.addView(chip("Close", this::clear));
        panel.addView(row);

        WindowManager.LayoutParams p = params(width - dp(20), -2, 0);
        p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        p.y = dp(36);
        windows.addView(panel, p);
    }

    private TextView chip(String text, Runnable action) {
        TextView t = label(text, 13, "#eef1f7");
        t.setPadding(dp(11), dp(8), dp(11), dp(8));
        t.setBackground(shape("#181c28", "#252a39", 10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(0, dp(8), dp(6), 0);
        t.setLayoutParams(lp);
        t.setOnClickListener(v -> action.run());
        return t;
    }

    private void alert(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(ALERT, new Notification.Builder(this, "setup").setSmallIcon(R.drawable.icon)
                .setContentTitle(title).setContentText(text).setAutoCancel(true).build());
    }

    @Override
    public void onDestroy() {
        auto = false;
        main.removeCallbacksAndMessages(null);
        if (windows != null) {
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
                    paint.setFakeBoldText(true);
                    String align = s.optString("align");
                    paint.setTextAlign(align.equals("left") ? Paint.Align.LEFT : align.equals("right") ? Paint.Align.RIGHT : Paint.Align.CENTER);
                    canvas.drawText(s.optString("s"), f(s, "x"), f(s, "y"), paint);
                } else {
                    float w = f(s, "w");
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(w);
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
