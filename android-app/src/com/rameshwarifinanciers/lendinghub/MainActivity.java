package com.rameshwarifinanciers.lendinghub;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.UUID;

public class MainActivity extends Activity {
    private static final String APP_ORIGIN = "https://rameshwari-financiers-zvldek6lxa-as.a.run.app";
    private static final String APP_URL = APP_ORIGIN + "/dashboard";
    private static final String MOBILE_AUTH_URL = APP_ORIGIN + "/mobile-auth";
    private static final String APP_HOST = "rameshwari-financiers-zvldek6lxa-as.a.run.app";
    private static final String DEEP_LINK_SCHEME = "rameshwari";
    private static final String DEEP_LINK_HOST = "auth";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private LinearLayout errorView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean pageReady = false;
    private String pendingAuthState = null;
    private String pendingIdToken = null;

    private static final String BLOB_DOWNLOAD_SHIM =
            "(function(){"
                    + "if(window.__rfDownloadShim)return;"
                    + "window.__rfDownloadShim=true;"
                    + "var origClick=HTMLAnchorElement.prototype.click;"
                    + "HTMLAnchorElement.prototype.click=function(){"
                    + "  try{"
                    + "    var href=this.getAttribute('href')||this.href||'';"
                    + "    var dl=this.getAttribute('download')||'';"
                    + "    if(href.indexOf('blob:')===0 && window.AndroidDownload){"
                    + "      var fname=dl||'rameshwari-export';"
                    + "      fetch(href).then(function(r){return r.blob();}).then(function(b){"
                    + "        var fr=new FileReader();"
                    + "        fr.onloadend=function(){"
                    + "          var res=String(fr.result||'');"
                    + "          var idx=res.indexOf(',');"
                    + "          var b64=idx>=0?res.slice(idx+1):res;"
                    + "          window.AndroidDownload.saveBase64(b64,fname,b.type||'application/octet-stream');"
                    + "        };"
                    + "        fr.readAsDataURL(b);"
                    + "      }).catch(function(){origClick.call(this);});"
                    + "      return;"
                    + "    }"
                    + "  }catch(e){}"
                    + "  return origClick.apply(this,arguments);"
                    + "};"
                    + "})();";

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Edge-to-edge safe shell: forest-green status bar spacer, content, cream nav bar spacer.
        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setBackgroundColor(Color.parseColor("#0D4A35"));

        View statusBarSpacer = new View(this);
        statusBarSpacer.setBackgroundColor(Color.parseColor("#0D4A35"));

        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(Color.parseColor("#FAF9F4"));

        View navBarSpacer = new View(this);
        navBarSpacer.setBackgroundColor(Color.parseColor("#FAF9F4"));

        shell.addView(statusBarSpacer, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0));
        shell.addView(content, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        shell.addView(navBarSpacer, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0));

        shell.setOnApplyWindowInsetsListener((v, insets) -> {
            int top;
            int bottom;
            int left;
            int right;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                top = bars.top;
                bottom = Math.max(bars.bottom, ime.bottom);
                left = bars.left;
                right = bars.right;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft();
                right = insets.getSystemWindowInsetRight();
            }

            ViewGroup.LayoutParams topLp = statusBarSpacer.getLayoutParams();
            if (topLp.height != top) {
                topLp.height = top;
                statusBarSpacer.setLayoutParams(topLp);
            }
            ViewGroup.LayoutParams botLp = navBarSpacer.getLayoutParams();
            if (botLp.height != bottom) {
                botLp.height = bottom;
                navBarSpacer.setLayoutParams(botLp);
            }
            content.setPadding(left, 0, right, 0);
            return insets;
        });

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#FAF9F4"));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowContentAccess(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new BlobDownloadBridge(), "AndroidDownload");
        webView.addJavascriptInterface(new AppAuthBridge(), "AndroidApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUri(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.startsWith(APP_ORIGIN)) {
                    pageReady = true;
                    view.evaluateJavascript(BLOB_DOWNLOAD_SHIM, null);
                    flushPendingIdToken();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showErrorView();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    startActivityForResult(Intent.createChooser(fallback, "Choose file"), FILE_CHOOSER_REQUEST);
                }
                return true;
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView temp = new WebView(MainActivity.this);
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        openExternally(req.getUrl());
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null || url.startsWith("blob:")) return;
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                req.setMimeType(mimeType);
                req.addRequestHeader("User-Agent", userAgent);
                req.setTitle(fileName);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(this, "Downloading " + fileName, Toast.LENGTH_SHORT).show();
                }
            } catch (Exception e) {
                Toast.makeText(this, "Could not start download", Toast.LENGTH_SHORT).show();
            }
        });

        errorView = buildErrorView();
        errorView.setVisibility(View.GONE);

        content.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        content.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(shell);
        shell.requestApplyInsets();
        webView.loadUrl(APP_URL);
        handleAuthIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthIntent(intent);
    }

    private void handleAuthIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if (!DEEP_LINK_SCHEME.equals(data.getScheme()) || !DEEP_LINK_HOST.equals(data.getHost())) {
            return;
        }
        String idToken = data.getQueryParameter("id_token");
        String returnedState = data.getQueryParameter("state");
        String expectedState = pendingAuthState;
        pendingAuthState = null;

        if (expectedState == null || !expectedState.equals(returnedState)) {
            deliverAuthError("Sign-in session expired. Please tap Sign in with Google again.");
            return;
        }
        if (idToken == null || idToken.trim().isEmpty()) {
            deliverAuthError("Could not retrieve Google sign-in token. Please try again.");
            return;
        }
        pendingIdToken = idToken;
        flushPendingIdToken();
    }

    private void flushPendingIdToken() {
        if (pendingIdToken == null || !pageReady || webView == null) return;
        String url = webView.getUrl();
        if (url == null || !url.startsWith(APP_ORIGIN)) return;
        String token = pendingIdToken;
        pendingIdToken = null;
        String js = "window.__rfCompleteNativeGoogleSignIn && window.__rfCompleteNativeGoogleSignIn("
                + JSONObject.quote(token) + ");";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private void deliverAuthError(String message) {
        if (!pageReady || webView == null) {
            runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
            return;
        }
        String js = "window.__rfNativeAuthError && window.__rfNativeAuthError("
                + JSONObject.quote(message) + ");";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            if (APP_HOST.equals(host)) {
                return false;
            }
            openExternally(uri);
            return true;
        }
        openExternally(uri);
        return true;
    }

    private void openExternally(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "No app found to open link", Toast.LENGTH_SHORT).show();
        }
    }

    private LinearLayout buildErrorView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#FAF9F4"));
        layout.setPadding(64, 64, 64, 64);

        TextView title = new TextView(this);
        title.setText("Rameshwari Financiers");
        title.setTextColor(Color.parseColor("#0D4A35"));
        title.setTextSize(22f);
        title.setGravity(Gravity.CENTER);

        TextView body = new TextView(this);
        body.setText("Could not connect. Check your internet connection and try again.");
        body.setTextColor(Color.parseColor("#3E5449"));
        body.setTextSize(14f);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, 24, 0, 40);

        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setTextColor(Color.parseColor("#FAF9F4"));
        retry.setBackgroundColor(Color.parseColor("#0D4A35"));
        retry.setOnClickListener(v -> {
            errorView.setVisibility(View.GONE);
            webView.setVisibility(View.VISIBLE);
            webView.loadUrl(APP_URL);
        });

        Button openBrowser = new Button(this);
        openBrowser.setText("Open in Browser");
        openBrowser.setTextColor(Color.parseColor("#0D4A35"));
        openBrowser.setBackgroundColor(Color.TRANSPARENT);
        openBrowser.setOnClickListener(v -> openExternally(Uri.parse(APP_URL)));

        layout.addView(title);
        layout.addView(body);
        layout.addView(retry);
        layout.addView(openBrowser);
        return layout;
    }

    private void showErrorView() {
        runOnUiThread(() -> {
            webView.setVisibility(View.GONE);
            errorView.setVisibility(View.VISIBLE);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                String dataString = data.getDataString();
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (dataString != null) {
                    results = new Uri[]{Uri.parse(dataString)};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private final class AppAuthBridge {
        @JavascriptInterface
        public void startGoogleSignIn() {
            pendingAuthState = UUID.randomUUID().toString();
            Uri authUri = Uri.parse(MOBILE_AUTH_URL)
                    .buildUpon()
                    .appendQueryParameter("state", pendingAuthState)
                    .build();
            runOnUiThread(() -> openExternally(authUri));
        }
    }

    private final class BlobDownloadBridge {
        @JavascriptInterface
        public void saveBase64(String base64, String rawName, String mimeType) {
            String safeName = (rawName == null ? "" : rawName.trim())
                    .replaceAll("[^a-zA-Z0-9._-]", "_");
            if (safeName.isEmpty()) safeName = "rameshwari-export.bin";
            String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "application/octet-stream"
                    : mimeType.trim();

            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IllegalStateException("MediaStore insert failed");
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new IllegalStateException("No output stream");
                        out.write(bytes);
                    }
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
                        dir.mkdirs();
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream out = new FileOutputStream(outFile)) {
                        out.write(bytes);
                    }
                }
                final String shown = safeName;
                runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Saved " + shown + " to Downloads", Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Could not save file: " + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }
    }
}
