package app.foggy.pictures;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/** Offline container. Images never leave the app's virtual HTTPS origin. */
public final class MainActivity extends Activity {
    private static final int PICK_IMAGE = 10;
    static final int SAVE_DOCUMENT = 11;
    static final int VIEW_SAVED_FOLDER = 12;
    private static final int GALLERY_PERMISSION = 13;
    private WebView web;
    private NativeSaveBridge saves;
    private ValueCallback<Uri[]> chooser;
    private boolean destroyed;
    private String currentUrl = "";

    synchronized boolean trustedPage() {
        return !destroyed && AssetServer.isDocument(currentUrl);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xfff7f8fa);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        root.requestApplyInsets();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        CookieManager.getInstance().setAcceptCookie(false);
        AssetServer assets = new AssetServer(getAssets());
        saves = new NativeSaveBridge(this, web);
        web.addJavascriptInterface(saves, "FoggyNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !AssetServer.isDocument(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !AssetServer.isDocument(url);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.respond(request.getUrl(), request.getMethod());
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                synchronized (MainActivity.this) { currentUrl = url; }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!trustedPage()) return false;
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivityForResult(intent, PICK_IMAGE); }
                catch (RuntimeException missing) { callback.onReceiveValue(null); chooser = null; }
                return true;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (!AssetServer.isDocument(url)) { result.cancel(); return true; }
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                        .setPositiveButton("确定", (d, which) -> result.confirm())
                        .setNegativeButton("取消", (d, which) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel()).show();
                return true;
            }
            @Override public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                        .setPositiveButton("确定", (d, which) -> result.confirm())
                        .setOnCancelListener(d -> result.confirm()).show();
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> {
            // Saves use the explicit streaming bridge; never navigate to a bare blob image.
        });
        web.loadUrl(AssetServer.HOME);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::handleBack);
        }
    }

    private void handleBack() {
        if (saves != null && saves.cancelPending()) return;
        web.evaluateJavascript("Boolean(window.foggyHandleBack && window.foggyHandleBack())", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override public void onBackPressed() { handleBack(); }

    void requestGalleryPermission() {
        if (destroyed || saves == null) return;
        if (checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            saves.galleryPermissionResult(true);
        } else {
            requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE,
                    android.Manifest.permission.READ_EXTERNAL_STORAGE}, GALLERY_PERMISSION);
        }
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == GALLERY_PERMISSION && saves != null) {
            saves.galleryPermissionResult(checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED);
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_IMAGE && chooser != null) {
            ValueCallback<Uri[]> callback = chooser;
            chooser = null;
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
        } else if (request == SAVE_DOCUMENT && saves != null) {
            saves.documentResult(result == RESULT_OK && data != null ? data.getData() : null);
        } else if (request == VIEW_SAVED_FOLDER && result == RESULT_OK && data != null && saves != null) {
            saves.viewSelectedImage(data.getData());
        }
    }

    @Override protected void onDestroy() {
        synchronized (this) { destroyed = true; currentUrl = ""; }
        if (chooser != null) { chooser.onReceiveValue(null); chooser = null; }
        if (saves != null) saves.destroy();
        if (web != null) {
            web.removeJavascriptInterface("FoggyNative");
            web.stopLoading();
            web.destroy();
        }
        super.onDestroy();
    }
}
