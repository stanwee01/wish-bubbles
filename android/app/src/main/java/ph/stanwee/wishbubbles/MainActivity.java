package ph.stanwee.wishbubbles;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

/**
 * Wish Bubbles for Android. The app's screens ship inside the app (assets/www) and open instantly,
 * even offline. They are shown under the real address so sign-in cookies work; only /api calls
 * (sign-in and syncing your list) go to the internet. Adds vibration and reminder notifications.
 */
public class MainActivity extends Activity {
    static final String HOST = "wish-bubbles.vercel.app";
    static final String HOME = "https://" + HOST + "/";

    private WebView web;
    private FrameLayout root;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        fitSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // keeps an offline copy of your list
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " WishBubblesAndroid/" + BuildConfigLite.versionName(this));
        CookieManager.getInstance().setAcceptCookie(true);   // stay signed in
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "WB");
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return local(r); }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return local(r); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
                openOutside(u);   // Shopee / Lazada / Amazon open in their apps or the browser
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.loadUrl("file:///android_asset/offline.html");
            }
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        if (saved != null && web.restoreState(saved) != null) return;
        String shared = sharedText(getIntent());
        web.loadUrl(shared != null ? HOME + "?text=" + Uri.encode(shared) : HOME);

    }

    /** Keeps the page clear of the status bar, navigation bar and keyboard (Android 15+ draws edge to edge). */
    private void fitSystemBars() {
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    /** The app's own files come from inside the app; everything else (the /api calls, fonts) from the internet. */
    private WebResourceResponse local(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!"GET".equals(r.getMethod()) || !"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
        String path = u.getPath() == null ? "/" : u.getPath();
        if (path.startsWith("/api/")) return null;
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        if (path.equals("/sw.js")) {   // retires the website's offline helper, which the app doesn't need
            byte[] b = ("self.addEventListener('install',()=>self.skipWaiting());" +
                "self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()" +
                ".then(()=>caches.keys()).then(k=>Promise.all(k.map(n=>caches.delete(n))))" +
                ".then(()=>self.clients.matchAll()).then(cs=>cs.forEach(c=>c.navigate(c.url)))));").getBytes(StandardCharsets.UTF_8);
            return new WebResourceResponse("text/javascript", "utf-8", 200, "OK", h, new ByteArrayInputStream(b));
        }
        String name = path.equals("/") ? "index.html" : path.substring(1);
        InputStream in = open(name);
        if (in == null && !name.contains(".")) { name += ".html"; in = open(name); }
        if (in == null) return null;
        return new WebResourceResponse(mime(name), "utf-8", 200, "OK", h, in);
    }
    private InputStream open(String name) {
        if (name.contains("..")) return null;
        try { return getAssets().open("www/" + name); } catch (Exception e) { return null; }
    }
    private static String mime(String n) {
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js")) return "text/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webmanifest")) return "application/manifest+json";
        if (n.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private void vibrate(String kind) {
        Vibrator v = Build.VERSION.SDK_INT >= 31
            ? ((VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator()
            : (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        if (Build.VERSION.SDK_INT >= 29) {
            int fx = "pop".equals(kind) ? VibrationEffect.EFFECT_HEAVY_CLICK
                : "done".equals(kind) ? VibrationEffect.EFFECT_DOUBLE_CLICK
                : "add".equals(kind) ? VibrationEffect.EFFECT_CLICK : VibrationEffect.EFFECT_TICK;
            v.vibrate(VibrationEffect.createPredefined(fx));
        } else if (Build.VERSION.SDK_INT >= 26) {
            long[] w = "pop".equals(kind) ? new long[]{0, 10, 20, 25} : "done".equals(kind) ? new long[]{0, 15, 50, 30} : new long[]{0, "add".equals(kind) ? 20 : 10};
            v.vibrate(VibrationEffect.createWaveform(w, -1));
        } else {
            v.vibrate("pop".equals(kind) || "done".equals(kind) ? 30 : 12);
        }
    }

    static final int ASK_NOTIFY = 7;
    private void askForNotifications() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFY);
        } else if (nm != null && !nm.areNotificationsEnabled()) {
            try { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); }
            catch (Exception e) { /* no settings screen */ }
        }
    }
    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code != ASK_NOTIFY) return;
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        web.evaluateJavascript("window.onReminderPermission&&window.onReminderPermission(" + ok + ")", null);
    }
    @Override protected void onResume() {
        super.onResume();   // notifications may have been switched on in the phone's settings meanwhile
        if (web != null) web.evaluateJavascript("window.drawPhone&&document.getElementById('settings')&&document.getElementById('settings').classList.contains('on')&&drawPhone()", null);
    }

    private void openOutside(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException e) { /* nothing on the phone can open it */ }
    }

    private String sharedText(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return null;
        String t = i.getStringExtra(Intent.EXTRA_TEXT);
        return t == null || t.trim().isEmpty() ? null : t.trim();
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String shared = sharedText(i);
        if (shared != null) web.loadUrl(HOME + "?text=" + Uri.encode(shared));
    }

    /** Back closes an open panel first, then goes back a page, then leaves the app. */
    private void handleBack() {
        web.evaluateJavascript(
            "(function(){var s=document.getElementById('settings');if(s&&s.classList.contains('on')){document.getElementById('setClose').click();return 1}" +
            "var t=document.getElementById('sheet');if(t&&t.classList.contains('on')){document.getElementById('scrim').click();return 1}" +
            "var m=document.getElementById('acctMenu');if(m&&!m.hidden){m.hidden=true;return 1}return 0})()",
            r -> {
                if ("1".equals(r)) return;
                if (web.canGoBack()) web.goBack(); else finish();
            });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (Build.VERSION.SDK_INT >= 33) { super.onBackPressed(); return; }
        handleBack();
    }

    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    /** What the app's pages can ask the phone to do. */
    class Bridge {
        @JavascriptInterface public void retry() { runOnUiThread(() -> web.loadUrl(HOME)); }
        @JavascriptInterface public void vibrate(String kind) { try { MainActivity.this.vibrate(kind); } catch (Exception e) { /* no vibrator */ } }
        /** Count and top names of open wishes, shown in the reminder. */
        @JavascriptInterface public void setWishes(int count, String topJson) { Reminders.setWishes(MainActivity.this, count, topJson); }
        @JavascriptInterface public String getReminder() {
            Context c = MainActivity.this;
            try {
                NotificationManager nm = getSystemService(NotificationManager.class);
                return new JSONObject().put("on", Reminders.on(c)).put("every", Reminders.every(c)).put("hour", Reminders.hour(c))
                    .put("allowed", nm != null && nm.areNotificationsEnabled()).toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void setReminder(boolean on, int every, int hour) {
            Reminders.save(MainActivity.this, on, every, hour);
            if (on) runOnUiThread(MainActivity.this::askForNotifications);
        }
    }

    /** Reads the version name without generating BuildConfig. */
    static class BuildConfigLite {
        static String versionName(Activity a) {
            try { return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName; }
            catch (Exception e) { return "1"; }
        }
    }
}
