package app.itekadeck.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * Itekadeck for Android: the Itekadeck web app in a full-screen window.
 *
 * Offline use comes from the web app's own service worker (saved pages and
 * offline sales live in this app's private storage). This class only adds
 * what a phone app needs around it: downloads (Excel, PDF), photo uploads,
 * printing, the back button, and opening other apps (phone, WhatsApp, email).
 */
public class MainActivity extends Activity {

    private static final int FILE_REQUEST = 41;
    private static final int STORAGE_REQUEST = 42;

    private WebView web;
    private String home;
    private String origin;
    private ValueCallback<Uri[]> fileCallback;
    private PendingDownload pendingDownload;

    private static final class PendingDownload {
        final String url, userAgent, disposition, mime;
        PendingDownload(String url, String userAgent, String disposition, String mime) {
            this.url = url; this.userAgent = userAgent; this.disposition = disposition; this.mime = mime;
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        home = getString(R.string.app_url);
        Uri h = Uri.parse(home);
        origin = h.getScheme() + "://" + h.getAuthority();

        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(Color.parseColor("#f8fafc"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(true);
        // Lets the web app know it runs inside this app (hides "Install the app", uses native printing).
        s.setUserAgentString(s.getUserAgentString() + " ItekadeckAndroid/" + BuildInfo.VERSION);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "ItekadeckAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String disposition, String mime, long length) {
                download(new PendingDownload(url, userAgent, disposition, mime));
            }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl(home);
    }

    /* --------------------------- navigation --------------------------- */

    private boolean isOurs(String url) {
        return url != null && (url.startsWith(origin + "/") || url.equals(origin) || url.startsWith("file:///android_asset/"));
    }

    private void openOutside(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open that link.", Toast.LENGTH_SHORT).show();
        }
    }

    private final class Client extends WebViewClient {
        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (isOurs(url)) return false;
            // Phone calls, WhatsApp, email, maps and other websites open in their own apps.
            openOutside(url);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            CookieManager.getInstance().flush();
            // window.print() has no effect inside an app: route it to Android printing.
            view.evaluateJavascript(
                "(function(){if(window.__itkPrint)return;window.__itkPrint=1;window.print=function(){ItekadeckAndroid.printPage(document.title||'Itekadeck');};})();",
                null);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            // First start with no internet (nothing saved yet): a local page with a retry button.
            if (request.isForMainFrame() && !request.getUrl().toString().startsWith("file:")) {
                view.loadUrl("file:///android_asset/offline.html");
            }
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), FILE_REQUEST);
                return true;
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                Toast.makeText(MainActivity.this, "No app to choose a photo from.", Toast.LENGTH_SHORT).show();
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    /* ---------------------------- downloads --------------------------- */

    private void download(PendingDownload d) {
        if (d.url.startsWith("blob:") || d.url.startsWith("data:")) {
            Toast.makeText(this, "This file can't be saved from here.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            pendingDownload = d;
            requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, STORAGE_REQUEST);
            return;
        }
        String name = URLUtil.guessFileName(d.url, d.disposition, d.mime);
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(d.url));
        String cookie = CookieManager.getInstance().getCookie(d.url);
        if (cookie != null) req.addRequestHeader("Cookie", cookie); // the download needs the signed-in session
        req.addRequestHeader("User-Agent", d.userAgent);
        req.setMimeType(d.mime);
        req.setTitle(name);
        req.setDescription("Itekadeck download");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        dm.enqueue(req);
        Toast.makeText(this, "Downloading " + name + "… it will be in Downloads.", Toast.LENGTH_LONG).show();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == STORAGE_REQUEST) {
            PendingDownload d = pendingDownload;
            pendingDownload = null;
            if (d != null && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) download(d);
            else Toast.makeText(this, "Allow storage to save downloads.", Toast.LENGTH_LONG).show();
        }
    }

    /* ----------------------------- printing --------------------------- */

    private void print(WebView view, String job) {
        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        String name = job == null || job.isEmpty() ? "Itekadeck" : job;
        PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(name);
        pm.print(name, adapter, new PrintAttributes.Builder().build());
    }

    /** Called from the web app's JavaScript (only pages of the app's own address load in this window). */
    private final class Bridge {
        @JavascriptInterface
        public void printPage(final String title) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    print(web, title);
                }
            });
        }

        /** Prints a page of HTML (an offline receipt) without leaving the current screen. */
        @JavascriptInterface
        public void printHtml(final String html, final String title) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    final WebView paper = new WebView(MainActivity.this);
                    paper.getSettings().setJavaScriptEnabled(false);
                    paper.setVisibility(View.INVISIBLE);
                    paper.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            print(view, title);
                        }
                    });
                    paper.loadDataWithBaseURL(origin + "/", html, "text/html", "utf-8", null);
                }
            });
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    web.loadUrl(home);
                }
            });
        }

        @JavascriptInterface
        public String version() {
            return BuildInfo.VERSION;
        }
    }
}
