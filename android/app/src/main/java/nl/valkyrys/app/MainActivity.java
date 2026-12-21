package nl.valkyrys.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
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
        s.setAllowContentAccess(false);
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
        if (saved != null) web.restoreState(saved); else web.loadUrl(START);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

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

    class Bridge {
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
