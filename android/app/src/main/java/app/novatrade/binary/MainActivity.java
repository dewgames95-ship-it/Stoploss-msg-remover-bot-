package app.novatrade.binary;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Thin WebView shell around the live web app.
 *  - Web changes (pushed to gh-pages) show up automatically: the app always loads the live site.
 *  - Native updates: on start it checks <site>/apk/version.txt (build number) and downloads <site>/apk/novatrade.apk;
 *    if newer, "Update" downloads the APK and opens the installer in one tap.
 */
public class MainActivity extends Activity {
    /* v7.7: the site URL comes from android/app.properties (siteUrl=...) at build time, so the same code works on any domain. */
    /* v8.8: the address can move to a new domain without a new APK. SITE = the last good address (saved in SharedPreferences, built-in default at first start);
       a background check of domain.json on GitHub (BuildConfig.CONFIG_URL) saves a changed address for the next start. */
    static final String SITE_DEFAULT = BuildConfig.SITE_URL;
    static final String FALLBACK_SITE = "https://novatrade.domainpersonal.workers.dev/";   // old address, always accepted (it redirects to the current site)
    static volatile String SITE = BuildConfig.SITE_URL;
    static volatile String HOST = Uri.parse(BuildConfig.SITE_URL).getHost();
    static final String SITE_PREFS = "nt_site";
    boolean triedDefault = false, triedFallback = false;

    /** https URL with a plain host name, ends with "/" (anything else is ignored). */
    static String cleanSite(String u) {
        if (u == null) return null;
        u = u.trim();
        if (!u.matches("^https://[a-z0-9]([a-z0-9.-]{0,120}[a-z0-9])?(:443)?/.*$")) return null;
        Uri p = Uri.parse(u);
        if (p.getHost() == null || !"https".equals(p.getScheme())) return null;
        return u.endsWith("/") ? u : u + "/";
    }
    static void setSite(String u) { SITE = u; HOST = Uri.parse(u).getHost(); }
    /** Links to these hosts stay in the app: the current site, the built-in default and the old workers.dev address. */
    static boolean allowedHost(String h) {
        if (h == null) return false;
        return h.equals(HOST) || h.equals(Uri.parse(SITE_DEFAULT).getHost()) || h.equals(Uri.parse(FALLBACK_SITE).getHost());
    }

    WebView web;
    ValueCallback<Uri[]> fileCb;
    android.webkit.PermissionRequest camReq;   // web page asked for the camera (QR scanner), waiting for the runtime permission
    int notifId = 100;
    long downloadId = -1;
    boolean errorShown = false;
    long lastCheck = 0;
    static volatile boolean foreground = false;   // PushWorker skips the system notification while the app is open (the web app shows its own)
    String pendingLink = null;                    // deep link from a tapped background alert, opened with NLINK.go() once the page is ready

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String saved = cleanSite(getSharedPreferences(SITE_PREFS, MODE_PRIVATE).getString("site", null));
        if (saved != null) setSite(saved);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#1F2630"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage = all app data (balance, positions, settings)
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);                    // ignore system font scaling so layouts never overlap
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        s.setUserAgentString(s.getUserAgentString() + " BinaryTradingApp/" + BuildConfigVersion());
        web.addJavascriptInterface(new Bridge(), "NativeApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (allowedHost(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
            @Override
            public void onPageFinished(WebView v, String url) { deliverLink(); }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                /* a saved new address that does not load: go back to the built-in one, then to the old workers.dev address (it redirects) */
                if (online() && !errorShown) {
                    if (!triedDefault && !SITE.equals(SITE_DEFAULT)) { triedDefault = true; getSharedPreferences(SITE_PREFS, MODE_PRIVATE).edit().remove("site").apply(); setSite(SITE_DEFAULT); web.loadUrl(SITE); return; }
                    if (!triedFallback && !SITE.equals(FALLBACK_SITE)) { triedFallback = true; setSite(FALLBACK_SITE); web.loadUrl(SITE); return; }
                }
                showOffline();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try { startActivityForResult(p.createIntent(), 7); } catch (Exception e) { fileCb = null; return false; }
                return true;
            }
            /* camera for the withdraw QR scanner (getUserMedia) */
            @Override
            public void onPermissionRequest(final android.webkit.PermissionRequest r) {
                runOnUiThread(() -> {
                    boolean cam = false;
                    for (String x : r.getResources()) if (android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) cam = true;
                    if (!cam) { r.deny(); return; }
                    if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                        r.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    } else { camReq = r; requestPermissions(new String[]{android.Manifest.permission.CAMERA}, 21); }
                });
            }
        });

        takeLink(getIntent());
        if (state != null) web.restoreState(state);
        else web.loadUrl(SITE);
        refreshSiteConfig();
        checkForUpdate(false);
    }

    /** Reads domain.json from GitHub (HTTPS only, 4 s) in the background. A new address is saved for the next start; it is loaded right now only if the page failed to load. */
    void refreshSiteConfig() {
        final String cu = BuildConfig.CONFIG_URL;
        if (cu == null || !cu.startsWith("https://")) return;
        new Thread(() -> {
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(cu).openConnection();
                h.setConnectTimeout(4000); h.setReadTimeout(4000);
                if (h.getResponseCode() != 200) return;
                StringBuilder sb = new StringBuilder(); char[] buf = new char[1024]; int n;
                try (BufferedReader br = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8"))) {
                    while ((n = br.read(buf)) > 0 && sb.length() < 8192) sb.append(buf, 0, n);
                }
                JSONObject j = new JSONObject(sb.toString());
                String d = j.optString("domain", "").toLowerCase();
                JSONObject hs = j.optJSONObject("hosts");
                String app = hs == null ? "app" : hs.optString("app", "app").toLowerCase();
                if (!d.matches("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$") || !app.matches("^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")) return;
                final String url = cleanSite("https://" + app + "." + d + "/");
                if (url == null) return;
                SharedPreferences sp = getSharedPreferences(SITE_PREFS, MODE_PRIVATE);
                if (url.equals(sp.getString("site", SITE_DEFAULT)) && url.equals(SITE)) return;
                sp.edit().putString("site", url).apply();
                if (errorShown) runOnUiThread(() -> { setSite(url); errorShown = false; web.loadUrl(SITE); });
            } catch (Exception ignored) {}
        }).start();
    }

    /** A tapped background alert carries its page in the "link" extra ("#/wallet?sec=txs" or "msg:<id>"). */
    void takeLink(Intent i) {
        if (i == null) return;
        String l = i.getStringExtra("link");
        i.removeExtra("link");
        if (l != null && l.matches("^(#/[\\w\\-./?=&%:]*|msg:[\\w\\-]+)$")) pendingLink = l;
    }

    void deliverLink() {
        final String l = pendingLink;
        if (l == null || web == null) return;
        pendingLink = null;
        String js = "(function(l,n){var t=setInterval(function(){if(window.NLINK&&window.NLINK.go){clearInterval(t);window.NLINK.go(l);}else if(--n<0)clearInterval(t);},300);})("
            + JSONObject.quote(l) + ",40)";
        web.evaluateJavascript(js, null);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        takeLink(i);
        deliverLink();
    }

    int BuildConfigVersion() {
        try { return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode(); }
        catch (Throwable t) { return 1; }
    }

    void showOffline() {
        if (errorShown) return;
        errorShown = true;
        String html = "<html><body style='margin:0;background:#1F2630;color:#EAECEF;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center'>"
            + "<div><div style='font-size:20px;font-weight:700'>No connection</div><div style='color:#848E9C;margin:8px 0 22px'>Check your internet and try again.</div>"
            + "<button onclick='NativeApp.reload()' style='background:#2E6BFF;color:#fff;border:0;border-radius:12px;padding:12px 28px;font-size:16px'>Retry</button></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        NetworkInfo n = cm == null ? null : cm.getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    /** JS can call window.NativeApp.* */
    class Bridge {
        @JavascriptInterface public void reload() {
            runOnUiThread(() -> { errorShown = false; web.loadUrl(SITE); });
        }
        /** Match the status/navigation bar to the web theme: NativeApp.setBars("#1F2630", true) */
        @JavascriptInterface public void setBars(String color, boolean dark) {
            runOnUiThread(() -> {
                try {
                    int c = Color.parseColor(color);
                    Window w = getWindow();
                    w.setStatusBarColor(c);
                    w.setNavigationBarColor(c);
                    View d = w.getDecorView();
                    int f = d.getSystemUiVisibility();
                    if (Build.VERSION.SDK_INT >= 23) f = dark ? (f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) : (f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
                    if (Build.VERSION.SDK_INT >= 26) f = dark ? (f & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR) : (f | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                    d.setSystemUiVisibility(f);
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public int version() { return BuildConfigVersion(); }
        /** Background alerts: NativeApp.setPushDevice(deviceToken, "https://site/") starts the 15-min check of /api/pushn/inbox (see PushWorker). */
        @JavascriptInterface public void setPushDevice(String token, String baseUrl) {
            if (token == null || !token.matches("[0-9a-f]{64}") || baseUrl == null || !baseUrl.startsWith("https://") || !allowedHost(Uri.parse(baseUrl).getHost())) return;
            PushWorker.enable(getApplicationContext(), token, baseUrl.startsWith(SITE) ? SITE : cleanSite(baseUrl));
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
                runOnUiThread(() -> requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 22));
        }
        /** Logout of a normal user: stop checking. */
        @JavascriptInterface public void clearPushDevice() { PushWorker.disable(getApplicationContext()); }
        @JavascriptInterface public void checkUpdate() { checkForUpdate(true); }
        /** Share a PNG (base64, no data: prefix) to WhatsApp and other apps: NativeApp.shareImage(b64, "pnl.png", "text") */
        @JavascriptInterface public void shareImage(String b64, String name, String text) {
            try {
                String safe = (name == null ? "novatrade.png" : name).replaceAll("[^A-Za-z0-9._-]", "_");
                java.io.File f = new java.io.File(ShareProvider.dir(MainActivity.this), safe);
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT)); }
                Uri uri = Uri.parse("content://" + ShareProvider.AUTH + "/" + safe);
                Intent i = new Intent(Intent.ACTION_SEND).setType("image/png")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                Intent ch = Intent.createChooser(i, "Share");
                ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> { try { startActivity(ch); } catch (Exception e) { Toast.makeText(MainActivity.this, "No app to share with", Toast.LENGTH_SHORT).show(); } });
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Could not share image", Toast.LENGTH_SHORT).show());
            }
        }
        /** Save a PNG to the gallery (Pictures/NovaTrade): NativeApp.saveImage(b64, "pnl.png") -> true if saved */
        @JavascriptInterface public boolean saveImage(String b64, String name) {
            try {
                byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                String safe = (name == null ? "novatrade.png" : name).replaceAll("[^A-Za-z0-9._-]", "_");
                if (Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues v = new android.content.ContentValues();
                    v.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, safe);
                    v.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png");
                    v.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/NovaTrade");
                    Uri u = getContentResolver().insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                    if (u == null) return false;
                    try (java.io.OutputStream o = getContentResolver().openOutputStream(u)) { o.write(data); }
                } else {
                    java.io.File d = new java.io.File(getExternalFilesDir(Environment.DIRECTORY_PICTURES), "NovaTrade"); d.mkdirs();
                    try (java.io.FileOutputStream o = new java.io.FileOutputStream(new java.io.File(d, safe))) { o.write(data); }
                }
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Saved to Pictures/NovaTrade", Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception e) { return false; }
        }
        /** Save any file (CSV/PDF export) to Downloads/NovaTrade: NativeApp.saveFile(b64, "trades.csv", "text/csv") -> true if saved */
        @JavascriptInterface public boolean saveFile(String b64, String name, String mime) {
            try {
                byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                String safe = (name == null ? "novatrade.dat" : name).replaceAll("[^A-Za-z0-9._-]", "_");
                String mt = (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime;
                if (Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues v = new android.content.ContentValues();
                    v.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(android.provider.MediaStore.Downloads.MIME_TYPE, mt);
                    v.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/NovaTrade");
                    Uri u = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (u == null) return false;
                    try (java.io.OutputStream o = getContentResolver().openOutputStream(u)) { o.write(data); }
                } else {
                    java.io.File d = new java.io.File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "NovaTrade"); d.mkdirs();
                    try (java.io.FileOutputStream o = new java.io.FileOutputStream(new java.io.File(d, safe))) { o.write(data); }
                }
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Saved to Downloads/NovaTrade", Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception e) { return false; }
        }
        /** System notification (Money Game / Prediction results): NativeApp.showNotification(title, body, "game"|"predict") */
        @JavascriptInterface public void showNotification(String title, String body, String cat) {
            try {
                android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm == null) return;
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 22));
                    return;
                }
                String ch = "predict".equals(cat) ? "predict" : "game".equals(cat) ? "game" : "general";
                if (Build.VERSION.SDK_INT >= 26) {
                    String label = "predict".equals(ch) ? "Prediction" : "game".equals(ch) ? "Money Game" : "General";
                    nm.createNotificationChannel(new android.app.NotificationChannel(ch, label, android.app.NotificationManager.IMPORTANCE_DEFAULT));
                }
                Intent open = new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                android.app.PendingIntent pi = android.app.PendingIntent.getActivity(MainActivity.this, 0, open, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
                android.app.Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new android.app.Notification.Builder(MainActivity.this, ch) : new android.app.Notification.Builder(MainActivity.this);
                b.setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(body).setAutoCancel(true).setContentIntent(pi);
                nm.notify(notifId++, b.build());
            } catch (Exception ignored) {}
        }
    }

    /* ---------------- native app update (served by the site: <site>/apk/version.txt + novatrade.apk) ---------------- */
    static String DL() { return SITE + "apk/"; }

    /** Reads a small text/JSON response; follows the github.com -> CDN redirect. Returns null on any non-200. */
    static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "BinaryTradingApp");
        c.setRequestProperty("Cache-Control", "no-cache");
        c.setUseCaches(false);
        c.setConnectTimeout(10000); c.setReadTimeout(10000);
        if (c.getResponseCode() != 200) return null;
        BufferedReader br = new BufferedReader(new InputStreamReader(c.getInputStream()));
        StringBuilder sb = new StringBuilder(); String line;
        while ((line = br.readLine()) != null) sb.append(line);
        br.close();
        return sb.toString();
    }

    void checkForUpdate(boolean manual) {
        lastCheck = System.currentTimeMillis();
        new Thread(() -> {
            int latest = 0; String url = DL() + "novatrade.apk";
            try {
                String v = get(DL() + "version.txt?t=" + System.currentTimeMillis());
                if (v != null) latest = Integer.parseInt(v.replaceAll("[^0-9]", ""));
            } catch (Exception ignored) {}
            final int lv = latest; final String u = url;
            if (lv > BuildConfigVersion()) runOnUiThread(() -> promptUpdate(u, lv, ""));
            else if (manual) toast(lv == 0 ? "Update check failed. Check internet and try again" : "You have the latest version (build " + BuildConfigVersion() + ")");
        }).start();
    }

    void toast(String m) { runOnUiThread(() -> Toast.makeText(this, m, Toast.LENGTH_SHORT).show()); }

    boolean dialogOpen = false;
    void promptUpdate(String url, int v, String notes) {
        if (isFinishing() || dialogOpen) return;
        dialogOpen = true;
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Update available")
            .setMessage("A new version of the app (build " + v + ") is ready." + (notes.isEmpty() ? "" : "\n\n" + notes))
            .setPositiveButton("Update", (d, w) -> download(url, v))
            .setNegativeButton("Later", null)
            .setOnDismissListener(d -> dialogOpen = false)
            .show();
    }

    void download(String url, int v) {
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            toast("Allow \"Install unknown apps\" for this app, then tap Update again");
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url))
            .setTitle("Binary Trading update")
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "binary-trading-" + v + ".apk");
        downloadId = dm.enqueue(r);
        toast("Downloading update…");
        BroadcastReceiver rec = new BroadcastReceiver() {
            @Override public void onReceive(Context ctx, Intent i) {
                if (i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != downloadId) return;
                try { unregisterReceiver(this); } catch (Exception ignored) {}
                Uri apk = dm.getUriForDownloadedFile(downloadId);
                if (apk == null) { toast("Download failed"); return; }
                Intent in = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(apk, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                try { startActivity(in); } catch (Exception e) { toast("Open the downloaded file to install"); }
            }
        };
        IntentFilter f = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(rec, f, Context.RECEIVER_EXPORTED);
        else registerReceiver(rec, f);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == 7 && fileCb != null) {
            fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCb = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == 21 && camReq != null) {
            if (res.length > 0 && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) camReq.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else camReq.deny();
            camReq = null;
        }
    }

    /* app goes to background: JS keeps running (no web.onPause), but sounds/haptics are muted via this event */
    @Override
    protected void onPause() {
        super.onPause();
        foreground = false;
        if (web != null) web.evaluateJavascript("window.__appBg=true;window.dispatchEvent(new Event('native-pause'))", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        foreground = true;
        PushWorker.runNow(getApplicationContext());
        if (web != null) web.evaluateJavascript("window.__appBg=false;window.dispatchEvent(new Event('native-resume'))", null);
        if (errorShown && online()) { errorShown = false; web.loadUrl(SITE); }
        // re-check for a new APK when the app comes back from background (at most every 30 min)
        if (lastCheck > 0 && System.currentTimeMillis() - lastCheck > 10 * 60 * 1000L) checkForUpdate(false);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }
}
