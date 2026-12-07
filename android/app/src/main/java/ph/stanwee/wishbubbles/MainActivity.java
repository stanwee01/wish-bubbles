package ph.stanwee.wishbubbles;

import android.annotation.SuppressLint;
import android.app.Activity;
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
 * Wish Bubbles for Android: shows https://wish-bubbles.vercel.app full screen.
 * Sign-in, syncing and the list itself all come from the site, so site updates reach the app instantly.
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
        web.setWebViewClient(new WebViewClient() {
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

    /** Lets the offline page's "Try again" button reload the app. */
    class Bridge {
        @JavascriptInterface public void retry() { runOnUiThread(() -> web.loadUrl(HOME)); }
    }

    /** Reads the version name without generating BuildConfig. */
    static class BuildConfigLite {
        static String versionName(Activity a) {
            try { return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName; }
            catch (Exception e) { return "1"; }
        }
    }
}
