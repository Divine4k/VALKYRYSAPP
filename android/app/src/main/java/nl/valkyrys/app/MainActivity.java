package nl.valkyrys.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * The whole phone app: one WebView showing the web app from assets/web (the same page as the desktop app).
 * The page is served under https://appassets.androidplatform.net/ from the APK (nothing comes from the internet).
 * The page talks to this class through "ValkAndroid" (see app/android-shim.js): saved data (data.json in the
 * app's private folder), saving a file into Downloads/Valkyrys, and the share sheet.
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    static final int PICK = 41;

    WebView web;
    ValueCallback<Uri[]> pickCb;
    final Object dbLock = new Object();
    JSONObject db;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(0xff111111);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "ValkAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!HOST.equals(u.getHost())) return empty(403); // the app never loads anything from elsewhere
                return asset(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* no app for it */ }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pickCb != null) pickCb.onReceiveValue(null);
                pickCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                ArrayList<String> types = new ArrayList<>();
                for (String t : p.getAcceptTypes()) {
                    if (t == null) continue;
                    t = t.trim().toLowerCase();
                    if (t.equals(".pdf")) t = "application/pdf";
                    else if (t.equals(".docx")) t = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
                    else if (t.equals(".doc")) t = "application/msword";
                    if (t.contains("/")) types.add(t);
                }
                if (!types.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(i, null), PICK); }
                catch (Exception e) { pickCb = null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.loadUrl(START); // everything is saved as it is made, so a fresh start loses nothing
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (System.currentTimeMillis() - updLastCheckMs > 6 * 3600 * 1000L) updCheck(); // at the start and when the app is opened again later
    }

    /** the answer of Android's installer to an update we handed over */
    @Override
    protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        if (!ACTION_INSTALLED.equals(in.getAction())) return;
        int st = in.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = in.getParcelableExtra(Intent.EXTRA_INTENT);
            try { if (ask != null) startActivity(ask); } catch (Exception e) { updFail("install: " + e.getMessage()); }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            String m = in.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            if (st == PackageInstaller.STATUS_FAILURE_ABORTED) updSet("ready", null); // the person said no: the update stays ready
            else updFail("install (" + st + ")" + (m == null ? "" : ": " + m));
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK || pickCb == null) { super.onActivityResult(req, res, data); return; }
        Uri[] got = null;
        if (res == RESULT_OK && data != null) {
            ClipData c = data.getClipData();
            if (c != null && c.getItemCount() > 0) {
                got = new Uri[c.getItemCount()];
                for (int i = 0; i < got.length; i++) got[i] = c.getItemAt(i).getUri();
            } else if (data.getData() != null) got = new Uri[]{data.getData()};
        }
        pickCb.onReceiveValue(got);
        pickCb = null;
    }

    /** Back closes the open dialog or leaves Settings; otherwise the app goes to the background (nothing is lost). */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.ValkBack ? window.ValkBack() : false)", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    // ------------------------------------------------------------------ the page's files, out of the APK
    static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("mjs", "text/javascript"); MIME.put("css", "text/css");
        MIME.put("json", "application/json"); MIME.put("png", "image/png"); MIME.put("jpg", "image/jpeg"); MIME.put("svg", "image/svg+xml");
        MIME.put("ico", "image/x-icon"); MIME.put("ttf", "font/ttf"); MIME.put("woff", "font/woff"); MIME.put("woff2", "font/woff2");
        MIME.put("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"); MIME.put("pdf", "application/pdf");
        MIME.put("wasm", "application/wasm"); MIME.put("map", "application/json"); MIME.put("txt", "text/plain");
    }

    WebResourceResponse empty(int code) {
        return new WebResourceResponse("text/plain", "utf-8", code, code == 404 ? "Not Found" : "Forbidden", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    WebResourceResponse asset(String path) {
        if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
        if (path.contains("..")) return empty(403);
        String ext = path.contains(".") ? path.substring(path.lastIndexOf('.') + 1).toLowerCase() : "";
        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
        boolean text = mime.startsWith("text/") || mime.equals("application/json") || mime.equals("image/svg+xml");
        try {
            InputStream in = getAssets().open("web" + path);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, text ? "utf-8" : null, 200, "OK", h, in);
        } catch (Exception e) { return empty(404); }
    }

    // ------------------------------------------------------------------ saved data: data.json in the app's private folder
    File dbFile() { return new File(getFilesDir(), "data.json"); }

    static String read(File f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
            return o.toString("UTF-8");
        }
    }

    JSONObject db() {
        synchronized (dbLock) {
            if (db != null) return db;
            for (File f : new File[]{dbFile(), new File(getFilesDir(), "data.json.bak")}) {
                try { if (f.exists()) { db = new JSONObject(read(f)); return db; } } catch (Exception e) { /* damaged: try the copy */ }
            }
            db = new JSONObject();
            return db;
        }
    }

    /** written to a new file first, the last good one is kept as data.json.bak */
    void saveDb() {
        synchronized (dbLock) {
            try {
                File f = dbFile(), tmp = new File(getFilesDir(), "data.json.new"), bak = new File(getFilesDir(), "data.json.bak");
                try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(db.toString().getBytes(StandardCharsets.UTF_8)); o.getFD().sync(); }
                if (f.exists()) { bak.delete(); f.renameTo(bak); }
                tmp.renameTo(f);
            } catch (Exception e) { /* the next change tries again */ }
        }
    }

    // ------------------------------------------------------------------ updates: a newer APK from the public repo valkyrys-updates
    // packages/android/latest.json = { version, file, size, sha256, notes }. The newest commit is asked from the GitHub API so a new update
    // shows at once (raw files of "main" are cached for minutes); the state goes to the page in the shape the desktop app uses (js/news.js).
    static final String ACTION_INSTALLED = "nl.valkyrys.app.INSTALLED";
    static final String UPD_REPO = "Divine4k/valkyrys-updates", UPD_DIR = "packages/android/";
    final Object updLock = new Object();
    String updStatus = "idle", updError = "", updLastCheck = "", updRef = "main";
    JSONObject updLatest;
    double updProgress;
    long updLastCheckMs;
    boolean updBusy;

    String versionName() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "0"; } }

    static boolean newer(String a, String b) { // a newer than b
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = 0, q = 0;
            try { p = i < x.length ? Integer.parseInt(x[i].replaceAll("\\D.*", "")) : 0; q = i < y.length ? Integer.parseInt(y[i].replaceAll("\\D.*", "")) : 0; } catch (Exception e) { return false; }
            if (p != q) return p > q;
        }
        return false;
    }

    String updStateJson() {
        synchronized (updLock) {
            try {
                JSONObject o = new JSONObject();
                o.put("status", updStatus).put("running", versionName()).put("progress", updProgress).put("lastCheck", updLastCheck).put("error", updError);
                if (updLatest != null) o.put("latest", updLatest);
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }
    }

    void updPush() {
        final String j = updStateJson();
        runOnUiThread(() -> web.evaluateJavascript("window.__valkUpd && window.__valkUpd(" + j + ")", null));
    }

    void updSet(String status, String error) { synchronized (updLock) { updStatus = status; updError = error == null ? "" : error; } updPush(); }

    void updFail(String msg) { synchronized (updLock) { updBusy = false; } updSet("error", msg); }

    static HttpURLConnection get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setRequestProperty("User-Agent", "valkyrys-android"); c.setRequestProperty("Cache-Control", "no-cache");
        if (c.getResponseCode() != 200) { int code = c.getResponseCode(); c.disconnect(); throw new Exception("HTTP " + code); }
        return c;
    }

    static String getText(String url) throws Exception {
        HttpURLConnection c = get(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
            while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 2000000) throw new Exception("too large"); }
            return o.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    File updFile() { return new File(getCacheDir(), "update.apk"); }

    void updCheck() {
        synchronized (updLock) { if (updBusy || "ready".equals(updStatus)) return; updBusy = true; updLastCheckMs = System.currentTimeMillis(); }
        updSet("checking", null);
        new Thread(() -> {
            try {
                String ref = "main";
                try { String sha = new JSONObject(getText("https://api.github.com/repos/" + UPD_REPO + "/commits/main")).getString("sha"); if (sha.matches("[0-9a-f]{40}")) ref = sha; } catch (Exception e) { /* the cached "main" will do */ }
                JSONObject l = new JSONObject(getText("https://raw.githubusercontent.com/" + UPD_REPO + "/" + ref + "/" + UPD_DIR + "latest.json"));
                String v = l.getString("version");
                if (!v.matches("\\d+(\\.\\d+){1,3}") || !l.getString("file").matches("[A-Za-z0-9._-]+\\.apk") || !l.getString("sha256").matches("[0-9a-f]{64}")) throw new Exception("latest.json");
                java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US); f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                synchronized (updLock) { updRef = ref; updLatest = l; updLastCheck = f.format(new java.util.Date()); updBusy = false; }
                updSet(newer(v, versionName()) ? "available" : "uptodate", null);
            } catch (Exception e) { updFail(String.valueOf(e.getMessage())); }
        }).start();
    }

    void updInstall() {
        final JSONObject l; final String ref;
        synchronized (updLock) { if (updBusy || updLatest == null || !"available".equals(updStatus) && !"error".equals(updStatus)) return; updBusy = true; l = updLatest; ref = updRef; updProgress = 0; }
        updSet("downloading", null);
        new Thread(() -> {
            try {
                long size = l.optLong("size", 0); File tmp = updFile(); tmp.delete();
                HttpURLConnection c = get("https://raw.githubusercontent.com/" + UPD_REPO + "/" + ref + "/" + UPD_DIR + l.getString("file"));
                MessageDigest md = MessageDigest.getInstance("SHA-256"); long got = 0, shown = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream o = new FileOutputStream(tmp)) {
                    byte[] b = new byte[65536]; int n;
                    while ((n = in.read(b)) > 0) {
                        o.write(b, 0, n); md.update(b, 0, n); got += n;
                        if (got > 200000000L) throw new Exception("too large");
                        if (size > 0 && got - shown > 150000) { shown = got; synchronized (updLock) { updProgress = Math.min(1, (double) got / size); } updPush(); }
                    }
                } finally { c.disconnect(); }
                StringBuilder hex = new StringBuilder(); for (byte x : md.digest()) hex.append(String.format("%02x", x));
                if (!hex.toString().equals(l.getString("sha256")) || (size > 0 && got != size)) { tmp.delete(); throw new Exception("download check failed"); }
                synchronized (updLock) { updProgress = 1; updBusy = false; }
                updSet("ready", null);
            } catch (Exception e) { updFail(String.valueOf(e.getMessage())); }
        }).start();
    }

    /** hands the downloaded APK to Android's installer; Android asks the person and checks it is signed like this app */
    void updApply() {
        new Thread(() -> {
            try {
                File f = updFile(); if (!f.exists()) throw new Exception("no file");
                PackageInstaller pi = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                sp.setAppPackageName(getPackageName());
                int id = pi.createSession(sp);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    try (OutputStream o = s.openWrite("base.apk", 0, f.length()); InputStream in = new FileInputStream(f)) {
                        byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n);
                        s.fsync(o);
                    }
                    Intent back = new Intent(this, MainActivity.class).setAction(ACTION_INSTALLED);
                    PendingIntent p = PendingIntent.getActivity(this, id, back, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
                    s.commit(p.getIntentSender());
                }
            } catch (Exception e) { updFail("install: " + e.getMessage()); }
        }).start();
    }

    class Bridge {
        @JavascriptInterface
        public String updState() { return updStateJson(); }

        @JavascriptInterface
        public void updCheck() { MainActivity.this.updCheck(); }

        @JavascriptInterface
        public void updInstall() { MainActivity.this.updInstall(); }

        @JavascriptInterface
        public void updRestart() { updApply(); }

        @JavascriptInterface
        public String dbLoad() { synchronized (dbLock) { return db().toString(); } }

        @JavascriptInterface
        public void dbPut(String path, String json) {
            synchronized (dbLock) { try { db().put(path, new org.json.JSONTokener(json).nextValue()); saveDb(); } catch (Exception e) { /* not saved */ } }
        }

        @JavascriptInterface
        public void dbDel(String path) { synchronized (dbLock) { db().remove(path); saveDb(); } }

        /** saves into Downloads/Valkyrys; answers the file's content address ("" when it failed) */
        @JavascriptInterface
        public String saveFile(String name, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String clean = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
                String ext = clean.contains(".") ? clean.substring(clean.lastIndexOf('.') + 1).toLowerCase() : "";
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, clean);
                v.put(MediaStore.Downloads.MIME_TYPE, MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream");
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Valkyrys");
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (u == null) return "";
                try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(bytes); }
                v.clear(); v.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(u, v, null, null);
                return u.toString();
            } catch (Exception e) { return ""; }
        }

        /** the share sheet for files saved just now (a JSON list of their content addresses) */
        @JavascriptInterface
        public void share(String urisJson) {
            try {
                JSONArray a = new JSONArray(urisJson);
                final ArrayList<Uri> list = new ArrayList<>();
                for (int i = 0; i < a.length(); i++) list.add(Uri.parse(a.getString(i)));
                if (list.isEmpty()) return;
                runOnUiThread(() -> {
                    try {
                        Intent i;
                        if (list.size() == 1) { i = new Intent(Intent.ACTION_SEND); i.putExtra(Intent.EXTRA_STREAM, list.get(0)); }
                        else { i = new Intent(Intent.ACTION_SEND_MULTIPLE); i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, list); }
                        i.setType("application/pdf");
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        ClipData cd = ClipData.newRawUri("", list.get(0));
                        for (int k = 1; k < list.size(); k++) cd.addItem(new ClipData.Item(list.get(k)));
                        i.setClipData(cd);
                        startActivity(Intent.createChooser(i, null));
                    } catch (Exception e) { /* nothing to share with */ }
                });
            } catch (Exception e) { /* bad list */ }
        }

        /** opens a saved file in the phone's own viewer */
        @JavascriptInterface
        public void open(String uri, String mime) {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setDataAndType(Uri.parse(uri), mime);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(i);
                } catch (Exception e) { /* no viewer */ }
            });
        }
    }
}
