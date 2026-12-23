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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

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
            // confirm() and alert() of the page as ordinary Android dialogs
            @Override
            public boolean onJsConfirm(WebView v, String url, String msg, final android.webkit.JsResult r) {
                try {
                    new android.app.AlertDialog.Builder(MainActivity.this).setMessage(msg)
                            .setPositiveButton(android.R.string.ok, (d, w) -> r.confirm()).setNegativeButton(android.R.string.cancel, (d, w) -> r.cancel())
                            .setOnCancelListener(d -> r.cancel()).show();
                } catch (Exception e) { r.cancel(); }
                return true;
            }

            @Override
            public boolean onJsAlert(WebView v, String url, String msg, final android.webkit.JsResult r) {
                try {
                    new android.app.AlertDialog.Builder(MainActivity.this).setMessage(msg).setPositiveButton(android.R.string.ok, (d, w) -> r.confirm()).setOnCancelListener(d -> r.confirm()).show();
                } catch (Exception e) { r.confirm(); }
                return true;
            }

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
        unlocked = !pinRead().has("hash"); // locked from the start when a PIN exists
        takeIncoming(getIntent());
        web.loadUrl(START); // everything is saved as it is made, so a fresh start loses nothing
    }

    @Override
    protected void onPause() { super.onPause(); pausedAt = System.currentTimeMillis(); }

    @Override
    protected void onResume() {
        super.onResume();
        // with a PIN: away for more than 5 minutes = locked again (the page starts over at the lock screen)
        if (unlocked && pausedAt > 0 && System.currentTimeMillis() - pausedAt > 5 * 60 * 1000L && pinRead().has("hash")) { unlocked = false; web.loadUrl(START); }
        pausedAt = 0;
        if (System.currentTimeMillis() - updLastCheckMs > 6 * 3600 * 1000L) updCheck(); // at the start and when the app is opened again later
    }

    /** the answer of Android's installer to an update we handed over */
    @Override
    protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        if (!ACTION_INSTALLED.equals(in.getAction())) { takeIncoming(in); return; }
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

    // ------------------------------------------------------------------ the app's own store folder (invoices, purchase orders, mail.json, designs)
    // Paths from the page are always inside this folder. Files go out to other apps through FilesProvider (open / share).
    File storeRoot() { File r = new File(getFilesDir(), "store"); r.mkdirs(); return r; }

    static File inStore(File root, String path) {
        try {
            File r = root.getCanonicalFile(), f = new File(r, path == null ? "" : path).getCanonicalFile();
            return f.equals(r) || f.getPath().startsWith(r.getPath() + File.separator) ? f : null;
        } catch (Exception e) { return null; }
    }

    File at(String path) { return inStore(storeRoot(), path); }

    static String mimeOf(String name) {
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
        if (ext.equals("doc")) return "application/msword";
        return MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
    }

    Uri storeUri(String path) {
        File f = at(path);
        if (f == null || !f.isFile()) return null;
        String rel;
        try { rel = f.getPath().substring(storeRoot().getCanonicalFile().getPath().length() + 1); } catch (Exception e) { return null; } // at() gives the real path too
        Uri.Builder b = new Uri.Builder().scheme("content").authority(FilesProvider.AUTHORITY);
        for (String part : rel.split("/")) b.appendPath(part);
        return b.build();
    }

    // ------------------------------------------------------------------ sockets for the mail code in the page (IMAP 993, SMTP 465)
    final Map<Integer, java.net.Socket> socks = new ConcurrentHashMap<>();
    final AtomicInteger sockSeq = new AtomicInteger();

    void sockEvent(int id, String ev, String data) {
        final String js = "window.__valkSock && window.__valkSock(" + id + ",'" + ev + "'," + JSONObject.quote(data == null ? "" : data) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    static String sockCode(Exception e) {
        if (e instanceof java.net.UnknownHostException) return "ENOTFOUND";
        if (e instanceof java.net.SocketTimeoutException) return "ETIMEDOUT";
        if (e instanceof java.net.ConnectException) return "ECONNREFUSED";
        if (e instanceof javax.net.ssl.SSLException) return "ESSL";
        return "ECONNRESET";
    }

    // ------------------------------------------------------------------ mail passwords: encrypted with a key that never leaves the phone (Android Keystore)
    static final String KEY_ALIAS = "valkyrys-mail";

    javax.crypto.SecretKey mailKey() throws Exception {
        java.security.KeyStore ks = java.security.KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        java.security.Key k = ks.getKey(KEY_ALIAS, null);
        if (k != null) return (javax.crypto.SecretKey) k;
        javax.crypto.KeyGenerator g = javax.crypto.KeyGenerator.getInstance(android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new android.security.keystore.KeyGenParameterSpec.Builder(KEY_ALIAS, android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    // ------------------------------------------------------------------ PDFs handed over by another app ("Share" / "Open with" > Valkyrys)
    // They wait here until the page asks for them (ValkAndroid.incoming), which it does at its start and when __valkIncoming() is called.
    final ArrayList<JSONObject> incoming = new ArrayList<>();

    void takeIncoming(Intent in) {
        if (in == null) return;
        String act = in.getAction();
        if (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act) && !Intent.ACTION_VIEW.equals(act)) return;
        final ArrayList<Uri> uris = new ArrayList<>();
        try {
            if (Intent.ACTION_VIEW.equals(act)) { if (in.getData() != null) uris.add(in.getData()); }
            else if (Intent.ACTION_SEND.equals(act)) { Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) uris.add(u); }
            else { ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) uris.addAll(l); }
        } catch (Exception e) { /* nothing usable */ }
        in.setAction(Intent.ACTION_MAIN); // taken: not again after the screen turns
        if (uris.isEmpty()) return;
        new Thread(() -> {
            int n = 0;
            for (Uri u : uris) {
                if (u == null || !"content".equals(u.getScheme()) || n >= 20) continue;
                try {
                    String name = null;
                    try (android.database.Cursor c = getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (c != null && c.moveToFirst()) name = c.getString(0); } catch (Exception e) { /* no name */ }
                    if (name == null || name.isEmpty()) name = "document.pdf";
                    if (!name.toLowerCase().endsWith(".pdf")) name += ".pdf";
                    ByteArrayOutputStream o = new ByteArrayOutputStream();
                    try (InputStream is = getContentResolver().openInputStream(u)) { byte[] b = new byte[65536]; int k; while ((k = is.read(b)) > 0) { o.write(b, 0, k); if (o.size() > 40 * 1024 * 1024) throw new Exception("too large"); } }
                    JSONObject j = new JSONObject().put("name", name).put("data", Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP));
                    synchronized (incoming) { incoming.add(j); }
                    n++;
                } catch (Exception e) { /* this one cannot be read */ }
            }
            if (n > 0) runOnUiThread(() -> web.evaluateJavascript("window.__valkIncoming && window.__valkIncoming()", null));
        }).start();
    }

    // ------------------------------------------------------------------ PIN lock, as on the desktop (pin.json in the app's private folder, outside the store)
    // After 5 wrong PINs in a row the next try has to wait: 30 s, then doubling up to 15 min. The count is stored.
    volatile boolean unlocked = true;
    long pausedAt;
    final Object pinLock = new Object();

    JSONObject pinRead() { try { File f = new File(getFilesDir(), "pin.json"); return f.exists() ? new JSONObject(read(f)) : new JSONObject(); } catch (Exception e) { return new JSONObject(); } }

    void pinWrite(JSONObject o) { try (FileOutputStream out = new FileOutputStream(new File(getFilesDir(), "pin.json"))) { out.write(o.toString().getBytes(StandardCharsets.UTF_8)); } catch (Exception e) { /* not saved */ } }

    static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

    static byte[] unhex(String h) { byte[] b = new byte[h.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(h.substring(2 * i, 2 * i + 2), 16); return b; }

    static String pinHash(String pin, String saltHex) throws Exception {
        javax.crypto.spec.PBEKeySpec spec = new javax.crypto.spec.PBEKeySpec(pin.toCharArray(), unhex(saltHex), 120000, 256);
        return hex(javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded());
    }

    static boolean pinOk(String pin) { return pin != null && pin.matches("\\d{4,8}"); }

    void pinSet(String pin) throws Exception {
        byte[] salt = new byte[16]; new java.security.SecureRandom().nextBytes(salt);
        pinWrite(new JSONObject().put("v", 1).put("salt", hex(salt)).put("hash", pinHash(pin, hex(salt))).put("len", pin.length()).put("fails", 0).put("until", 0));
    }

    String pinStateJson() {
        try {
            JSONObject p = pinRead(); boolean has = p.has("hash"); int len = p.optInt("len", 0);
            return new JSONObject().put("has", has).put("skipped", p.optBoolean("skipped", false)).put("unlocked", unlocked).put("len", has && len >= 4 && len <= 8 ? len : 0)
                    .put("wait", Math.max(0, p.optLong("until", 0) - System.currentTimeMillis())).toString();
        } catch (Exception e) { return "{\"has\":false,\"skipped\":true,\"unlocked\":true}"; }
    }

    JSONObject pinCheck(String pin) throws Exception {
        synchronized (pinLock) {
            JSONObject p = pinRead();
            if (!p.has("hash")) return new JSONObject().put("ok", true);
            long wait = p.optLong("until", 0) - System.currentTimeMillis();
            if (wait > 0) return new JSONObject().put("ok", false).put("wait", wait);
            boolean good = pinOk(pin) && MessageDigest.isEqual(unhex(pinHash(pin, p.getString("salt"))), unhex(p.getString("hash")));
            if (good) { if (p.optInt("fails", 0) != 0 || p.optLong("until", 0) != 0) pinWrite(p.put("fails", 0).put("until", 0)); return new JSONObject().put("ok", true); }
            int fails = p.optInt("fails", 0) + 1;
            long until = fails >= 5 ? System.currentTimeMillis() + Math.min(30000L << Math.min(fails - 5, 10), 15 * 60000L) : 0;
            pinWrite(p.put("fails", fails).put("until", until));
            return new JSONObject().put("ok", false).put("left", Math.max(0, 5 - fails)).put("wait", Math.max(0, until - System.currentTimeMillis()));
        }
    }

    static String no(String error) { return "{\"ok\":false,\"error\":\"" + error + "\"}"; }

    void shareUris(JSONArray a, final String mime) throws Exception {
        final ArrayList<Uri> list = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) list.add(Uri.parse(a.getString(i)));
        if (list.isEmpty()) return;
        runOnUiThread(() -> {
            try {
                Intent i;
                if (list.size() == 1) { i = new Intent(Intent.ACTION_SEND); i.putExtra(Intent.EXTRA_STREAM, list.get(0)); }
                else { i = new Intent(Intent.ACTION_SEND_MULTIPLE); i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, list); }
                i.setType(mime);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ClipData cd = ClipData.newRawUri("", list.get(0));
                for (int k = 1; k < list.size(); k++) cd.addItem(new ClipData.Item(list.get(k)));
                i.setClipData(cd);
                startActivity(Intent.createChooser(i, null));
            } catch (Exception e) { /* nothing to share with */ }
        });
    }

    class Bridge {
        // ---- PIN lock
        @JavascriptInterface
        public String pinState() { return pinStateJson(); }

        @JavascriptInterface
        public String pinVerify(String pin) {
            try {
                JSONObject r = pinCheck(pin);
                if (r.optBoolean("ok")) { unlocked = true; JSONObject p = pinRead(); if (p.has("hash") && p.optInt("len", 0) == 0 && pinOk(pin)) pinWrite(p.put("len", pin.length())); }
                return r.toString();
            } catch (Exception e) { return no("error"); }
        }

        @JavascriptInterface
        public String pinSetup(String pin) { // only when no PIN is set yet
            try {
                if (pinRead().has("hash")) return no("exists");
                if (!pinOk(pin)) return no("format");
                pinSet(pin); unlocked = true; return "{\"ok\":true}";
            } catch (Exception e) { return no("error"); }
        }

        @JavascriptInterface
        public String pinChange(String oldPin, String pin) {
            try {
                if (!unlocked) return no("locked");
                JSONObject r = pinCheck(oldPin); if (!r.optBoolean("ok")) return r.toString();
                if (!pinOk(pin)) return no("format");
                pinSet(pin); return "{\"ok\":true}";
            } catch (Exception e) { return no("error"); }
        }

        @JavascriptInterface
        public String pinRemove(String oldPin) {
            try {
                if (!unlocked) return no("locked");
                JSONObject r = pinCheck(oldPin); if (!r.optBoolean("ok")) return r.toString();
                pinWrite(new JSONObject().put("v", 1).put("skipped", true)); return "{\"ok\":true}";
            } catch (Exception e) { return no("error"); }
        }

        @JavascriptInterface
        public String pinSkip() {
            try { if (!pinRead().has("hash")) pinWrite(new JSONObject().put("v", 1).put("skipped", true)); } catch (Exception e) { /* asked again next time */ }
            return "{\"ok\":true}";
        }

        /** the PDFs another app handed over since the last call: [{ name, data (base64) }] */
        @JavascriptInterface
        public String incoming() {
            synchronized (incoming) { JSONArray a = new JSONArray(); for (JSONObject j : incoming) a.put(j); incoming.clear(); return a.toString(); }
        }

        /** removes the copy this app put in Downloads/Valkyrys (only files the app saved there itself can be removed) */
        @JavascriptInterface
        public int downloadsDelete(String name) {
            try {
                return getContentResolver().delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, MediaStore.Downloads.RELATIVE_PATH + " LIKE ? AND " + MediaStore.Downloads.DISPLAY_NAME + " = ?", new String[]{"%Download/Valkyrys%", name});
            } catch (Exception e) { return 0; }
        }

        // ---- files of the store folder
        @JavascriptInterface
        public String fsStat(String path) {
            try { File f = at(path); if (f == null || !f.exists()) return null; return new JSONObject().put("dir", f.isDirectory()).put("size", f.length()).put("mtime", f.lastModified()).toString(); } catch (Exception e) { return null; }
        }

        @JavascriptInterface
        public String fsList(String path) {
            try {
                File d = at(path); File[] fs = d == null || !d.isDirectory() ? null : d.listFiles();
                if (fs == null) return null;
                JSONArray a = new JSONArray();
                for (File f : fs) a.put(new JSONObject().put("name", f.getName()).put("dir", f.isDirectory()).put("size", f.length()).put("mtime", f.lastModified()));
                return a.toString();
            } catch (Exception e) { return null; }
        }

        @JavascriptInterface
        public String fsRead(String path) {
            try {
                File f = at(path);
                if (f == null || !f.isFile() || f.length() > 60L * 1024 * 1024) return null;
                try (FileInputStream in = new FileInputStream(f)) {
                    ByteArrayOutputStream o = new ByteArrayOutputStream((int) f.length()); byte[] b = new byte[65536]; int n;
                    while ((n = in.read(b)) > 0) o.write(b, 0, n);
                    return Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
                }
            } catch (Exception e) { return null; }
        }

        /** flag "wx": only when no such file exists yet. Written to a new file first, then put in place. */
        @JavascriptInterface
        public String fsWrite(String path, String base64, String flag) {
            try {
                File f = at(path);
                if (f == null || f.isDirectory()) return "ERR";
                if ("wx".equals(flag) && f.exists()) return "EEXIST";
                File dir = f.getParentFile(); if (dir != null) dir.mkdirs();
                File tmp = new File(f.getPath() + ".part");
                try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(Base64.decode(base64, Base64.DEFAULT)); o.getFD().sync(); }
                if (f.exists() && !f.delete()) { tmp.delete(); return "ERR"; }
                return tmp.renameTo(f) ? "ok" : "ERR";
            } catch (Exception e) { return "ERR"; }
        }

        @JavascriptInterface
        public boolean fsRename(String from, String to) {
            File a = at(from), b = at(to);
            if (a == null || b == null || !a.exists()) return false;
            File dir = b.getParentFile(); if (dir != null) dir.mkdirs();
            if (b.exists() && !b.delete()) return false;
            return a.renameTo(b);
        }

        @JavascriptInterface
        public boolean fsDelete(String path) { File f = at(path); return f != null && f.isFile() && f.delete(); }

        @JavascriptInterface
        public boolean fsMkdir(String path) { File f = at(path); return f != null && (f.isDirectory() || f.mkdirs()); }

        /** opens a file of the store in the phone's own viewer */
        @JavascriptInterface
        public boolean fsOpen(String path) {
            final Uri u = storeUri(path);
            if (u == null) return false;
            final String mime = mimeOf(path);
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setDataAndType(u, mime);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, null));
                } catch (Exception e) { /* no viewer */ }
            });
            return true;
        }

        /** the share sheet for files of the store (a JSON list of paths) */
        @JavascriptInterface
        public void fsShare(String pathsJson) {
            try {
                JSONArray a = new JSONArray(pathsJson), uris = new JSONArray();
                String mime = null;
                for (int i = 0; i < a.length(); i++) {
                    Uri u = storeUri(a.getString(i));
                    if (u == null) continue;
                    uris.put(u.toString());
                    String m = mimeOf(a.getString(i)); mime = mime == null || mime.equals(m) ? m : "*/*";
                }
                shareUris(uris, mime == null ? "*/*" : mime);
            } catch (Exception e) { /* bad list */ }
        }

        /** a help page in the browser (https only; the page only passes its own fixed links) */
        @JavascriptInterface
        public void openUrl(String url) {
            if (url == null || !url.startsWith("https://")) return;
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) { /* no browser */ } });
        }

        /** once: the invoices this app saved into Downloads/Valkyrys before it had its own folders are copied into the store folder `dir` */
        @JavascriptInterface
        public int importDownloads(String dir) {
            int n = 0;
            try {
                File to = at(dir); if (to == null) return 0; to.mkdirs();
                String[] cols = {MediaStore.Downloads._ID, MediaStore.Downloads.DISPLAY_NAME};
                try (android.database.Cursor c = getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cols, MediaStore.Downloads.RELATIVE_PATH + " LIKE ?", new String[]{"%Download/Valkyrys%"}, null)) {
                    while (c != null && c.moveToNext()) {
                        String name = c.getString(1);
                        if (name == null || !name.toLowerCase().matches(".*\\.(pdf|docx)$") || name.contains("/")) continue;
                        File f = new File(to, name);
                        if (f.exists()) continue;
                        Uri u = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
                        try (InputStream in = getContentResolver().openInputStream(u); FileOutputStream o = new FileOutputStream(f)) {
                            byte[] b = new byte[65536]; int k; while ((k = in.read(b)) > 0) o.write(b, 0, k);
                            n++;
                        } catch (Exception e) { f.delete(); }
                    }
                }
            } catch (Exception e) { /* nothing to bring over */ }
            return n;
        }

        // ---- mail passwords
        @JavascriptInterface
        public String encrypt(String text) {
            try {
                javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                c.init(javax.crypto.Cipher.ENCRYPT_MODE, mailKey());
                byte[] iv = c.getIV(), ct = c.doFinal(text.getBytes(StandardCharsets.UTF_8));
                return "k:" + Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
            } catch (Exception e) { return "p:" + Base64.encodeToString(text.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP); } // no keystore on this phone: the store folder is private to the app anyway
        }

        @JavascriptInterface
        public String decrypt(String data) {
            try {
                if (data.startsWith("p:")) return new String(Base64.decode(data.substring(2), Base64.DEFAULT), StandardCharsets.UTF_8);
                String[] p = data.split(":");
                javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                c.init(javax.crypto.Cipher.DECRYPT_MODE, mailKey(), new javax.crypto.spec.GCMParameterSpec(128, Base64.decode(p[1], Base64.DEFAULT)));
                return new String(c.doFinal(Base64.decode(p[2], Base64.DEFAULT)), StandardCharsets.UTF_8);
            } catch (Exception e) { return ""; }
        }

        // ---- sockets
        @JavascriptInterface
        public int sockOpen(final String host, final int port, final boolean tls) {
            final int id = sockSeq.incrementAndGet();
            new Thread(() -> {
                java.net.Socket s = null;
                try {
                    s = tls ? javax.net.ssl.SSLSocketFactory.getDefault().createSocket() : new java.net.Socket();
                    socks.put(id, s);
                    s.connect(new java.net.InetSocketAddress(host, port), 20000);
                    if (tls) {
                        javax.net.ssl.SSLSocket ss = (javax.net.ssl.SSLSocket) s;
                        javax.net.ssl.SSLParameters sp = ss.getSSLParameters();
                        sp.setEndpointIdentificationAlgorithm("HTTPS"); // the certificate must be the server's own
                        ss.setSSLParameters(sp);
                        ss.startHandshake();
                    }
                    InputStream in = s.getInputStream(); byte[] b = new byte[65536]; int n;
                    while ((n = in.read(b)) > 0) sockEvent(id, "data", Base64.encodeToString(b, 0, n, Base64.NO_WRAP));
                } catch (Exception e) {
                    if (socks.containsKey(id)) sockEvent(id, "error", sockCode(e) + "|" + e.getMessage()); // not when we closed it ourselves
                } finally {
                    socks.remove(id);
                    try { if (s != null) s.close(); } catch (Exception e) { /* closed */ }
                    sockEvent(id, "close", "");
                }
            }).start();
            return id;
        }

        @JavascriptInterface
        public void sockWrite(int id, String base64) {
            java.net.Socket s = socks.get(id);
            if (s == null) return;
            try { java.io.OutputStream o = s.getOutputStream(); synchronized (s) { o.write(Base64.decode(base64, Base64.DEFAULT)); o.flush(); } } catch (Exception e) { /* the reader reports it */ }
        }

        @JavascriptInterface
        public void sockClose(int id) {
            java.net.Socket s = socks.remove(id);
            try { if (s != null) s.close(); } catch (Exception e) { /* closed */ }
        }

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
            try { shareUris(new JSONArray(urisJson), "application/pdf"); } catch (Exception e) { /* bad list */ }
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
