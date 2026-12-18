package app.chatsphere.mobile;

import android.Manifest;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_POST_NOTIFICATIONS = 1001;
    private static final String ACTION_APK_INSTALL_RESULT = "app.chatsphere.mobile.ACTION_APK_INSTALL_RESULT";
    private static final String EXTRA_CONVERSATION_ID = ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID;
    private static final String OFFLINE_ASSET_URL = "file:///android_asset/public/index.html";
    private static final String FALLBACK_ORIGIN = ChatSphereNotificationHelper.DEFAULT_ORIGIN;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private String pendingConversationId = null;
    private String pendingCallPayloadJson = null;
    private volatile String pendingSharePayloadJson = null;
    private String pendingAuthCode = null;
    private ConnectivityManager.NetworkCallback networkCallback = null;
    private BroadcastReceiver fcmTokenReceiver = null;
    private BroadcastReceiver fcmMessageReceiver = null;
    private BroadcastReceiver fcmCallReceiver = null;
    private BroadcastReceiver fcmCallEndedReceiver = null;
    private BroadcastReceiver apkDownloadReceiver = null;
    private BroadcastReceiver apkInstallResultReceiver = null;
    private volatile boolean isAppInForeground = true;
    private boolean triedOfflineLoginFallback = false;
    private boolean jsInterfacesAttached = false;
    private long pendingApkDownloadId = -1L;
    private File pendingApkFile = null;
    private Uri pendingInstallFallbackUri = null;
    private String pendingApkUrl = null;
    private String pendingApkFilename = null;
    private int pendingInstallSessionId = -1;
    private String pendingInstallNonce = null;
    private boolean pendingInstallAfterPermission = false;

    @Override
    protected void load() {
        super.load();
        attachJsInterfaces();
    }

    private void attachJsInterfaces() {
        if (jsInterfacesAttached) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.addJavascriptInterface(new AndroidNotificationBridge(), "AndroidNotifications");
        webView.addJavascriptInterface(new AndroidAuthBridge(), "AndroidAuth");
        webView.addJavascriptInterface(new AndroidAppBridge(), "AndroidApp");
        jsInterfacesAttached = true;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // The inset margins expose the native window behind the system bars.
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFF140D21));
        androidx.core.view.WindowInsetsControllerCompat bars =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);

        ChatSphereNotificationHelper.setAppForeground(true);
        ChatSphereNotificationHelper.createChannel(this);
        ChatSphereNotificationHelper.saveOrigin(this, getBaseOrigin());
        captureIntentExtras(getIntent());
        registerFcmListenersAndFetchToken();

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null && getBridge() != null) {
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            syncWebViewCacheMode(webView);

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            // Apply system bar, notch, and IME keyboard insets cleanly across Android 10-15
            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() |
                    WindowInsetsCompat.Type.ime() |
                    WindowInsetsCompat.Type.displayCutout()
                );
                ViewGroup.LayoutParams rawParams = v.getLayoutParams();
                if (rawParams instanceof ViewGroup.MarginLayoutParams) {
                    ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) rawParams;
                    mlp.leftMargin = insets.left;
                    mlp.topMargin = insets.top;
                    mlp.rightMargin = insets.right;
                    mlp.bottomMargin = insets.bottom;
                    v.setLayoutParams(mlp);
                }
                return WindowInsetsCompat.CONSUMED;
            });

            attachJsInterfaces();

            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) ->
                handleWebViewDownload(url, userAgent, contentDisposition, mimetype)
            );

            getBridge().setWebViewClient(
                new BridgeWebViewClient(getBridge()) {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        if (url != null && !url.startsWith("file://")) {
                            triedOfflineLoginFallback = false;
                        }
                        CookieManager.getInstance().flush();
                        flushPendingConversationOpen(view);
                    }

                    @Override
                    public void onReceivedError(
                        WebView view,
                        WebResourceRequest request,
                        WebResourceError error
                    ) {
                        super.onReceivedError(view, request, error);
                        if (request != null && request.isForMainFrame()) {
                            int code = error != null ? error.getErrorCode() : WebViewClient.ERROR_UNKNOWN;
                            boolean isRealNetworkFailure =
                                !isNetworkAvailable() ||
                                code == WebViewClient.ERROR_HOST_LOOKUP ||
                                code == WebViewClient.ERROR_CONNECT ||
                                code == WebViewClient.ERROR_TIMEOUT ||
                                code == WebViewClient.ERROR_IO;
                            String failingUrl = request.getUrl() != null ? request.getUrl().toString() : "";
                            if (isRealNetworkFailure && !failingUrl.startsWith("file://")) {
                                // Prefer cached /login page directly over a dead offline screen if /chat isn't cached yet
                                if (!triedOfflineLoginFallback && !failingUrl.contains("/login")) {
                                    triedOfflineLoginFallback = true;
                                    view.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
                                    view.loadUrl(getBaseOrigin() + "/login");
                                    return;
                                }
                                view.loadUrl(OFFLINE_ASSET_URL + "?retry=" + Uri.encode(failingUrl));
                            }
                        }
                    }
                }
            );

            // Handle Google deep-link callback if pending; let Capacitor's initial load use LOAD_CACHE_ELSE_NETWORK when offline.
            if (pendingAuthCode != null) {
                flushPendingAuthCode(webView);
            }
        }

        registerNetworkObserver();
        registerApkDownloadObserver();
        requestNotificationsPermissionIfNeeded();

        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView activeWebView = getBridge() != null ? getBridge().getWebView() : null;
                    if (activeWebView == null) {
                        moveTaskToBack(true);
                        return;
                    }

                    activeWebView.evaluateJavascript(
                        "(function(){try{return Boolean(window.__chatsphereHandleAndroidBack && window.__chatsphereHandleAndroidBack());}catch(e){return false;}})();",
                        result -> {
                            if ("true".equals(result)) {
                                return;
                            }
                            String currentUrl = activeWebView.getUrl() != null ? activeWebView.getUrl() : "";
                            String path = Uri.parse(currentUrl).getPath();
                            boolean isRootShell =
                                currentUrl.startsWith("file://") ||
                                path == null ||
                                path.isEmpty() ||
                                "/".equals(path) ||
                                "/chat".equals(path) ||
                                "/login".equals(path);

                            if (!isRootShell && activeWebView.canGoBack()) {
                                activeWebView.goBack();
                            } else {
                                moveTaskToBack(true);
                            }
                        }
                    );
                }
            }
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntentExtras(intent);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            if (pendingAuthCode != null) {
                flushPendingAuthCode(webView);
            } else {
                flushPendingConversationOpen(webView);
            }
        }
    }

    @Override
    public void onResume() {
        isAppInForeground = true;
        ChatSphereNotificationHelper.setAppForeground(true);
        super.onResume();
        if (
            pendingInstallAfterPermission &&
            (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls())
        ) {
            pendingInstallAfterPermission = false;
            launchApkInstaller(pendingApkFile, pendingInstallFallbackUri);
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            syncWebViewCacheMode(webView);
            webView.post(() -> {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('chatsphere:push_status'));" +
                        "window.dispatchEvent(new CustomEvent('chatsphere:app_visibility',{detail:{visible:true}}));",
                    null
                );
            });
        }
    }

    @Override
    public void onPause() {
        isAppInForeground = false;
        ChatSphereNotificationHelper.setAppForeground(false);
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        isAppInForeground = false;
        ChatSphereNotificationHelper.setAppForeground(false);
        CookieManager.getInstance().flush();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() ->
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('chatsphere:app_visibility',{detail:{visible:false}}));",
                    null
                )
            );
        }
        super.onStop();
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_POST_NOTIFICATIONS) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.post(() ->
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('chatsphere:push_status'));",
                        null
                    )
                );
            }
        }
    }

    @Override
    public void onDestroy() {
        ChatSphereNotificationHelper.setAppForeground(false);
        ChatSphereNotificationHelper.setActiveConversationId("");
        if (fcmTokenReceiver != null) {
            try {
                unregisterReceiver(fcmTokenReceiver);
            } catch (Exception ignored) {}
            fcmTokenReceiver = null;
        }
        if (fcmMessageReceiver != null) {
            try {
                unregisterReceiver(fcmMessageReceiver);
            } catch (Exception ignored) {}
            fcmMessageReceiver = null;
        }
        if (fcmCallReceiver != null) {
            try {
                unregisterReceiver(fcmCallReceiver);
            } catch (Exception ignored) {}
            fcmCallReceiver = null;
        }
        if (fcmCallEndedReceiver != null) {
            try {
                unregisterReceiver(fcmCallEndedReceiver);
            } catch (Exception ignored) {}
            fcmCallEndedReceiver = null;
        }
        if (apkDownloadReceiver != null) {
            try {
                unregisterReceiver(apkDownloadReceiver);
            } catch (Exception ignored) {}
            apkDownloadReceiver = null;
        }
        if (apkInstallResultReceiver != null) {
            try {
                unregisterReceiver(apkInstallResultReceiver);
            } catch (Exception ignored) {}
            apkInstallResultReceiver = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && networkCallback != null) {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                try {
                    cm.unregisterNetworkCallback(networkCallback);
                } catch (Exception ignored) {}
            }
            networkCallback = null;
        }
        ioExecutor.shutdownNow();
        super.onDestroy();
    }

    private void setLockScreenCallUi(boolean enabled) {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(enabled);
                setTurnScreenOn(enabled);
            }
            if (enabled) {
                getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                );
            } else {
                getWindow().clearFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                );
            }
        });
    }

    private void captureIntentExtras(Intent intent) {
        if (intent == null) return;
        String convId = intent.getStringExtra(EXTRA_CONVERSATION_ID);
        if (convId != null && !convId.trim().isEmpty()) {
            pendingConversationId = convId.trim();
        }
        String callerId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_ID);
        String callAction = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_ACTION);
        if (callerId != null && !callerId.trim().isEmpty() && callAction != null && !callAction.trim().isEmpty()) {
            String callId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID);
            ChatSphereNotificationHelper.cancelIncomingCall(this, callId);
            setLockScreenCallUi(true);
            try {
                JSONObject callPayload = new JSONObject();
                callPayload.put("callId", callId != null ? callId.trim() : "");
                callPayload.put("callerId", callerId.trim());
                callPayload.put("callerName", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_NAME));
                callPayload.put("callerUsername", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_USERNAME));
                callPayload.put("callerImage", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_IMAGE));
                callPayload.put("callType", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_TYPE));
                callPayload.put("conversationId", convId != null ? convId.trim() : "");
                callPayload.put("action", callAction.trim());
                callPayload.put("receivedAt", System.currentTimeMillis());
                pendingCallPayloadJson = callPayload.toString();
            } catch (Exception ignored) {}
        }
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            captureShareIntent(intent);
        }
        Uri data = intent.getData();
        if (
            data != null &&
            "chatsphere".equalsIgnoreCase(data.getScheme()) &&
            "auth".equalsIgnoreCase(data.getHost())
        ) {
            String code = data.getQueryParameter("code");
            if (code != null && code.trim().matches("^[a-fA-F0-9]{64}$")) {
                pendingAuthCode = code.trim();
                intent.setData(null);
            }
        }
    }

    private String getBaseOrigin() {
        if (getBridge() != null && getBridge().getAppUrl() != null) {
            try {
                Uri appUri = Uri.parse(getBridge().getAppUrl());
                if (appUri.getScheme() != null && appUri.getAuthority() != null) {
                    return appUri.getScheme() + "://" + appUri.getAuthority();
                }
            } catch (Exception ignored) {}
        }
        return FALLBACK_ORIGIN;
    }

    private void flushPendingAuthCode(WebView webView) {
        if (pendingAuthCode == null || pendingAuthCode.isEmpty()) return;
        String code = pendingAuthCode;
        pendingAuthCode = null;
        String callbackUrl = getBaseOrigin() + "/mobile-auth/callback#code=" + Uri.encode(code);
        webView.post(() -> {
            webView.stopLoading();
            webView.loadUrl(callbackUrl);
        });
    }

    private boolean isNetworkAvailable() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network network = cm.getActiveNetwork();
        if (network == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        return (
            caps != null &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        );
    }

    private void syncWebViewCacheMode(WebView webView) {
        if (webView == null) return;
        boolean online = isNetworkAvailable();
        webView
            .getSettings()
            .setCacheMode(online ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
    }

    private void registerNetworkObserver() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(@NonNull Network network) {
                updateWebViewConnectivity(true);
            }

            @Override
            public void onLost(@NonNull Network network) {
                updateWebViewConnectivity(isNetworkAvailable());
            }
        };
        try {
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    private void updateWebViewConnectivity(boolean online) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView
                    .getSettings()
                    .setCacheMode(
                        online ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK
                    );
                if (online) {
                    triedOfflineLoginFallback = false;
                    String currentUrl = webView.getUrl();
                    if (currentUrl != null && currentUrl.startsWith("file://")) {
                        webView.loadUrl(getBaseOrigin() + "/chat");
                    }
                }
            }
        });
    }

    private static final long MAX_SHARED_FILE_BYTES = 4L * 1024L * 1024L;
    private static final int MAX_SHARED_FILES = 4;

    @SuppressWarnings("deprecation")
    private void captureShareIntent(Intent intent) {
        String action = intent.getAction();
        CharSequence extraText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String sharedText = extraText != null ? extraText.toString().trim() : "";
        String mimeHint = intent.getType() != null ? intent.getType() : "";
        ArrayList<Uri> streamUris = new ArrayList<>();

        if (Intent.ACTION_SEND.equals(action)) {
            Uri single = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (single != null) streamUris.add(single);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> multiple = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (multiple != null) {
                for (int i = 0; i < multiple.size() && streamUris.size() < MAX_SHARED_FILES; i++) {
                    Uri item = multiple.get(i);
                    if (item != null) streamUris.add(item);
                }
            }
        }

        // Prevent re-dispatching the same share payload on rotation or activity recreation
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_STREAM);

        if (sharedText.isEmpty() && streamUris.isEmpty()) return;

        ioExecutor.execute(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("text", sharedText);
                JSONArray filesArray = new JSONArray();
                int skippedOversized = 0;

                for (Uri uri : streamUris) {
                    if (uri == null || !"content".equalsIgnoreCase(uri.getScheme())) continue;
                    String resolvedMime = getContentResolver().getType(uri);
                    if (resolvedMime == null || resolvedMime.trim().isEmpty()) {
                        resolvedMime = !mimeHint.isEmpty() ? mimeHint : "application/octet-stream";
                    }
                    String fileName = "shared_file";
                    try (Cursor cursor = getContentResolver().query(
                        uri,
                        new String[] { OpenableColumns.DISPLAY_NAME },
                        null,
                        null,
                        null
                    )) {
                        if (cursor != null && cursor.moveToFirst()) {
                            int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                            if (nameIdx >= 0) {
                                String queriedName = cursor.getString(nameIdx);
                                if (queriedName != null && !queriedName.trim().isEmpty()) {
                                    fileName = queriedName.trim();
                                }
                            }
                        }
                    } catch (Exception ignored) {}

                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    boolean tooLarge = false;
                    try (InputStream in = getContentResolver().openInputStream(uri)) {
                        if (in == null) continue;
                        byte[] chunk = new byte[16384];
                        int read;
                        while ((read = in.read(chunk)) != -1) {
                            if (buffer.size() + read > MAX_SHARED_FILE_BYTES) {
                                tooLarge = true;
                                break;
                            }
                            buffer.write(chunk, 0, read);
                        }
                    } catch (Exception ignored) {
                        continue;
                    }
                    if (tooLarge) {
                        skippedOversized += 1;
                        continue;
                    }
                    byte[] bytes = buffer.toByteArray();
                    if (bytes.length == 0) continue;
                    JSONObject fileObj = new JSONObject();
                    fileObj.put("name", fileName);
                    fileObj.put("mimeType", resolvedMime);
                    fileObj.put("size", bytes.length);
                    fileObj.put(
                        "dataUrl",
                        "data:" + resolvedMime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
                    );
                    filesArray.put(fileObj);
                }

                if (sharedText.isEmpty() && filesArray.length() == 0) {
                    if (skippedOversized > 0) {
                        runOnUiThread(() ->
                            Toast.makeText(
                                MainActivity.this,
                                "Shared file exceeds 4 MB limit",
                                Toast.LENGTH_LONG
                            ).show()
                        );
                    }
                    return;
                }

                payload.put("files", filesArray);
                payload.put("skippedOversized", skippedOversized);
                pendingSharePayloadJson = payload.toString();

                runOnUiThread(() -> {
                    WebView activeView = getBridge() != null ? getBridge().getWebView() : null;
                    if (activeView != null) {
                        flushPendingConversationOpen(activeView);
                    }
                });
            } catch (Exception ignored) {}
        });
    }

    private void flushPendingConversationOpen(WebView webView) {
        if (pendingSharePayloadJson != null && !pendingSharePayloadJson.isEmpty()) {
            String shareJson = pendingSharePayloadJson;
            pendingSharePayloadJson = null;
            webView.post(() ->
                webView.evaluateJavascript(
                    "window.__chatspherePendingShare=" +
                        shareJson +
                        ";window.dispatchEvent(new CustomEvent('chatsphere:share_target',{detail:" +
                        shareJson +
                        "}));",
                    null
                )
            );
        }
        if (pendingCallPayloadJson != null && !pendingCallPayloadJson.isEmpty()) {
            String payloadJson = pendingCallPayloadJson;
            pendingCallPayloadJson = null;
            webView.post(() ->
                webView.evaluateJavascript(
                    "window.__chatspherePendingCall=" +
                        payloadJson +
                        ";window.dispatchEvent(new CustomEvent('chatsphere:incoming_call_action',{detail:" +
                        payloadJson +
                        "}));",
                    null
                )
            );
        }
        if (pendingConversationId == null || pendingConversationId.isEmpty()) return;
        String convId = pendingConversationId;
        pendingConversationId = null;
        ChatSphereNotificationHelper.clearConversation(this, convId);
        String convJson = JSONObject.quote(convId);
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('chatsphere:open_conversation',{detail:{conversationId:" +
                    convJson +
                    "}}));",
                null
            )
        );
    }

    private void registerFcmListenersAndFetchToken() {
        fcmTokenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String token = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_FCM_TOKEN);
                emitFcmTokenToWebView(token);
            }
        };
        ContextCompat.registerReceiver(
            this,
            fcmTokenReceiver,
            new IntentFilter(ChatSphereNotificationHelper.ACTION_FCM_TOKEN),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );

        fcmMessageReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String convId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID);
                WebView activeView = getBridge() != null ? getBridge().getWebView() : null;
                if (activeView == null) return;
                String convJson = convId != null && !convId.isEmpty() ? JSONObject.quote(convId) : "null";
                activeView.post(() ->
                    activeView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('chatsphere:push_message_sync',{detail:{conversationId:" +
                            convJson +
                            "}}));",
                        null
                    )
                );
            }
        };
        ContextCompat.registerReceiver(
            this,
            fcmMessageReceiver,
            new IntentFilter(ChatSphereNotificationHelper.ACTION_FCM_MESSAGE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );

        fcmCallReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                WebView activeView = getBridge() != null ? getBridge().getWebView() : null;
                if (activeView == null) return;
                try {
                    JSONObject callPayload = new JSONObject();
                    callPayload.put("callId", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID));
                    callPayload.put("callerId", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_ID));
                    callPayload.put("callerName", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_NAME));
                    callPayload.put("callerUsername", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_USERNAME));
                    callPayload.put("callerImage", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALLER_IMAGE));
                    callPayload.put("callType", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_TYPE));
                    callPayload.put("conversationId", intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CONVERSATION_ID));
                    callPayload.put("action", "open");
                    callPayload.put("receivedAt", System.currentTimeMillis());
                    String payloadJson = callPayload.toString();
                    activeView.post(() ->
                        activeView.evaluateJavascript(
                            "window.__chatspherePendingCall=" +
                                payloadJson +
                                ";window.dispatchEvent(new CustomEvent('chatsphere:incoming_call_action',{detail:" +
                                payloadJson +
                                "}));",
                            null
                        )
                    );
                } catch (Exception ignored) {}
            }
        };
        ContextCompat.registerReceiver(
            this,
            fcmCallReceiver,
            new IntentFilter(ChatSphereNotificationHelper.ACTION_FCM_CALL),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );

        fcmCallEndedReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                WebView activeView = getBridge() != null ? getBridge().getWebView() : null;
                if (activeView == null) return;
                String callId = intent.getStringExtra(ChatSphereNotificationHelper.EXTRA_CALL_ID);
                String reason = intent.getStringExtra("reason");
                String detailJson =
                    "{\"callId\":" +
                    JSONObject.quote(callId != null ? callId : "") +
                    ",\"reason\":" +
                    JSONObject.quote(reason != null ? reason : "") +
                    "}";
                String clearPending = "answered_elsewhere".equals(reason)
                    ? ""
                    : "window.__chatspherePendingCall=undefined;";
                activeView.post(() ->
                    activeView.evaluateJavascript(
                        clearPending +
                            "window.dispatchEvent(new CustomEvent('chatsphere:native_call_ended',{detail:" +
                            detailJson +
                            "}));",
                        null
                    )
                );
            }
        };
        ContextCompat.registerReceiver(
            this,
            fcmCallEndedReceiver,
            new IntentFilter(ChatSphereNotificationHelper.ACTION_FCM_CALL_ENDED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );

        try {
            if (!FirebaseApp.getApps(this).isEmpty()) {
                FirebaseMessaging.getInstance()
                    .getToken()
                    .addOnSuccessListener(token -> {
                        if (token != null && !token.trim().isEmpty()) {
                            ChatSphereNotificationHelper.saveFcmToken(MainActivity.this, token);
                            emitFcmTokenToWebView(token);
                        }
                    });
            }
        } catch (Throwable ignored) {}
    }

    private void registerApkDownloadObserver() {
        apkDownloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (completedId <= 0 || completedId != pendingApkDownloadId) return;

                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) return;

                try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(completedId))) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                        int status = statusIdx >= 0 ? cursor.getInt(statusIdx) : DownloadManager.STATUS_FAILED;
                        if (status == DownloadManager.STATUS_SUCCESSFUL) {
                            pendingApkDownloadId = -1L;
                            Uri dmUri = dm.getUriForDownloadedFile(completedId);
                            pendingInstallFallbackUri = dmUri;
                            launchApkInstaller(pendingApkFile, dmUri);
                            return;
                        }
                    }
                } catch (Exception ignored) {}

                pendingApkDownloadId = -1L;
                Toast.makeText(
                    MainActivity.this,
                    "Download failed — opening browser download",
                    Toast.LENGTH_LONG
                ).show();
                if (pendingApkUrl != null && pendingApkUrl.startsWith("https://")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(pendingApkUrl)));
                    } catch (Exception ignored) {}
                }
            }
        };
        ContextCompat.registerReceiver(
            this,
            apkDownloadReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );

        apkInstallResultReceiver = new BroadcastReceiver() {
            @Override
            @SuppressWarnings("deprecation")
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                String nonce = intent.getStringExtra("installNonce");
                int sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
                if (
                    nonce == null ||
                    !nonce.equals(pendingInstallNonce) ||
                    (pendingInstallSessionId >= 0 && sessionId != pendingInstallSessionId)
                ) {
                    return;
                }
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent confirmIntent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                        : intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (confirmIntent != null) {
                        confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            startActivity(confirmIntent);
                        } catch (Exception ex) {
                            openApkViaActionView(pendingApkFile, pendingInstallFallbackUri);
                        }
                    }
                    return;
                }
                pendingInstallNonce = null;
                pendingInstallSessionId = -1;
                if (status == PackageInstaller.STATUS_SUCCESS) {
                    Toast.makeText(MainActivity.this, "ChatSphere updated!", Toast.LENGTH_SHORT).show();
                } else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                    handleInstallConflict();
                } else if (status != PackageInstaller.STATUS_FAILURE_ABORTED) {
                    openApkViaActionView(pendingApkFile, pendingInstallFallbackUri);
                }
            }
        };
        ContextCompat.registerReceiver(
            this,
            apkInstallResultReceiver,
            new IntentFilter(ACTION_APK_INSTALL_RESULT),
            ContextCompat.RECEIVER_EXPORTED
        );
    }

    private void handleInstallConflict() {
        String fileLabel = (pendingApkFilename != null && !pendingApkFilename.isEmpty())
            ? pendingApkFilename
            : "ChatSphere update APK";
        emitApkConflictToWebView(fileLabel);
        runOnUiThread(() -> {
            Toast.makeText(
                MainActivity.this,
                "Signature conflict — tap OK to uninstall old app, then open Downloads/" + fileLabel,
                Toast.LENGTH_LONG
            ).show();
            promptUninstallForUpdate();
        });
    }

    private void promptUninstallForUpdate() {
        try {
            Intent uninstallIntent = new Intent(Intent.ACTION_DELETE);
            uninstallIntent.setData(Uri.parse("package:" + getPackageName()));
            uninstallIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(uninstallIntent);
        } catch (Exception ex) {
            try {
                Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                details.setData(Uri.fromParts("package", getPackageName(), null));
                details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(details);
            } catch (Exception ignored) {}
        }
    }

    private void emitApkConflictToWebView(String fileLabel) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        String fileJson = JSONObject.quote(fileLabel != null ? fileLabel : "");
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('chatsphere:apk_install_conflict',{detail:{fileName:" +
                    fileJson +
                    "}}));",
                null
            )
        );
    }

    private void openApkViaActionView(File apkFile, Uri fallbackUri) {
        try {
            Uri installUri = fallbackUri;
            if (installUri == null && apkFile != null && apkFile.exists()) {
                installUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
            }
            if (installUri == null) {
                Toast.makeText(MainActivity.this, "Open Downloads folder to install the APK", Toast.LENGTH_LONG).show();
                return;
            }
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(installUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(installIntent);
        } catch (Exception ex) {
            Toast.makeText(
                MainActivity.this,
                "Open Downloads folder and tap the ChatSphere APK to install",
                Toast.LENGTH_LONG
            ).show();
        }
    }

    private void launchApkInstaller(File apkFile, Uri fallbackUri) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                pendingInstallFallbackUri = fallbackUri;
                pendingInstallAfterPermission = true;
                Toast.makeText(
                    MainActivity.this,
                    "Enable 'Allow from this source' then press Back to install update",
                    Toast.LENGTH_LONG
                ).show();
                startActivity(
                    new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                    )
                );
                return;
            }

            ioExecutor.execute(() -> {
                Uri streamUri = fallbackUri;
                if (streamUri == null && apkFile != null && apkFile.exists()) {
                    streamUri = Uri.fromFile(apkFile);
                }
                if (streamUri == null) {
                    runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Downloaded APK not found", Toast.LENGTH_SHORT).show()
                    );
                    return;
                }
                PackageInstaller.Session session = null;
                try {
                    PackageInstaller packageInstaller = getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                        PackageInstaller.SessionParams.MODE_FULL_INSTALL
                    );
                    int sessionId = packageInstaller.createSession(params);
                    String nonce = UUID.randomUUID().toString();
                    pendingInstallSessionId = sessionId;
                    pendingInstallNonce = nonce;
                    session = packageInstaller.openSession(sessionId);
                    try (
                        InputStream in = getContentResolver().openInputStream(streamUri);
                        OutputStream out = session.openWrite("chatsphere_update.apk", 0, -1)
                    ) {
                        if (in == null) {
                            throw new IllegalStateException("Unable to read downloaded APK");
                        }
                        byte[] buffer = new byte[65536];
                        int bytesRead;
                        while ((bytesRead = in.read(buffer)) != -1) {
                            out.write(buffer, 0, bytesRead);
                        }
                        session.fsync(out);
                    }
                    Intent callbackIntent = new Intent(ACTION_APK_INSTALL_RESULT);
                    callbackIntent.setPackage(getPackageName());
                    callbackIntent.putExtra("installNonce", nonce);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        flags |= PendingIntent.FLAG_MUTABLE;
                    }
                    PendingIntent statusIntent = PendingIntent.getBroadcast(
                        MainActivity.this,
                        sessionId,
                        callbackIntent,
                        flags
                    );
                    session.commit(statusIntent.getIntentSender());
                    session.close();
                    session = null;
                } catch (Exception ex) {
                    if (session != null) {
                        try {
                            session.abandon();
                        } catch (Exception ignored) {}
                    }
                    runOnUiThread(() -> openApkViaActionView(apkFile, fallbackUri));
                }
            });
        } catch (Exception ex) {
            openApkViaActionView(apkFile, fallbackUri);
        }
    }

    private void emitFcmTokenToWebView(String token) {
        if (token == null || token.trim().isEmpty()) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        String tokenJson = JSONObject.quote(token.trim());
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('chatsphere:fcm_token',{detail:{token:" +
                    tokenJson +
                    "}}));",
                null
            )
        );
    }

    private void requestNotificationsPermissionIfNeeded() {
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            ChatSphereNotificationHelper.markPermissionAsked(this);
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                REQUEST_POST_NOTIFICATIONS
            );
        }
    }

    private void openNotificationPermissionOrSettings() {
        if (ChatSphereNotificationHelper.hasPermission(this)) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean alreadyGrantedRuntime =
                ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED;
            if (!alreadyGrantedRuntime) {
                boolean wasAsked = ChatSphereNotificationHelper.wasPermissionAsked(this);
                boolean canShowDialog =
                    !wasAsked ||
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        this,
                        Manifest.permission.POST_NOTIFICATIONS
                    );
                if (canShowDialog) {
                    requestNotificationsPermissionIfNeeded();
                    return;
                }
            }
        }
        openAndroidNotificationSettings();
    }

    private void openAndroidNotificationSettings() {
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
            }
            startActivity(intent);
        } catch (Exception ex) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(fallback);
            } catch (Exception ignored) {}
        }
    }

    private void handleWebViewDownload(
        String url,
        String userAgent,
        String contentDisposition,
        String mimetype
    ) {
        if (url == null || url.isEmpty()) return;

        if (url.startsWith("data:")) {
            saveDataUrlToDownloads(url, contentDisposition, mimetype);
            return;
        }

        try {
            String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null && !cookie.isEmpty()) {
                req.addRequestHeader("Cookie", cookie);
            }
            if (userAgent != null && !userAgent.isEmpty()) {
                req.addRequestHeader("User-Agent", userAgent);
            }
            if (mimetype != null && !mimetype.isEmpty()) {
                req.setMimeType(mimetype);
            }
            req.setTitle(filename);
            req.setDescription("Downloading from ChatSphere");
            req.setNotificationVisibility(
                DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
            );
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(req);
                Toast.makeText(this, "Downloading " + filename, Toast.LENGTH_SHORT).show();
            }
        } catch (Exception ex) {
            Toast.makeText(this, "Download failed", Toast.LENGTH_SHORT).show();
        }
    }

    private void saveDataUrlToDownloads(
        String dataUrl,
        String contentDisposition,
        String fallbackMime
    ) {
        ioExecutor.execute(() -> {
            try {
                int commaIdx = dataUrl.indexOf(',');
                if (commaIdx <= 0) return;

                String header = dataUrl.substring(5, commaIdx);
                boolean isBase64 = header.contains(";base64");
                String mime = header.split(";")[0];
                if (mime == null || mime.isEmpty()) {
                    mime = fallbackMime != null && !fallbackMime.isEmpty()
                        ? fallbackMime
                        : "application/octet-stream";
                }

                String rawPayload = dataUrl.substring(commaIdx + 1);
                byte[] bytes = isBase64
                    ? Base64.decode(rawPayload, Base64.DEFAULT)
                    : Uri.decode(rawPayload).getBytes();

                String guessedName = URLUtil.guessFileName("download", contentDisposition, mime);
                String safeName =
                    guessedName != null && !guessedName.trim().isEmpty()
                        ? guessedName
                        : "chatsphere-" + System.currentTimeMillis();

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mime);
                    values.put(
                        MediaStore.Downloads.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + "/ChatSphere"
                    );
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream out = resolver.openOutputStream(uri)) {
                            if (out != null) out.write(bytes);
                        }
                    }
                } else {
                    File downloadsDir = Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_DOWNLOADS
                    );
                    if (!downloadsDir.exists()) downloadsDir.mkdirs();
                    File outFile = new File(downloadsDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    MediaScannerConnection.scanFile(
                        this,
                        new String[] { outFile.getAbsolutePath() },
                        new String[] { mime },
                        null
                    );
                }

                runOnUiThread(() ->
                    Toast
                        .makeText(this, "Saved to Downloads/" + safeName, Toast.LENGTH_SHORT)
                        .show()
                );
            } catch (Exception ex) {
                runOnUiThread(() ->
                    Toast.makeText(this, "Failed to save attachment", Toast.LENGTH_SHORT).show()
                );
            }
        });
    }

    private class AndroidNotificationBridge {
        @JavascriptInterface
        public boolean hasPermission() {
            return ChatSphereNotificationHelper.hasPermission(MainActivity.this);
        }

        @JavascriptInterface
        public void requestPermission() {
            runOnUiThread(MainActivity.this::openNotificationPermissionOrSettings);
        }

        @JavascriptInterface
        public boolean isAppInForeground() {
            return isAppInForeground;
        }

        @JavascriptInterface
        public String getFcmToken() {
            return ChatSphereNotificationHelper.getFcmToken(MainActivity.this);
        }

        @JavascriptInterface
        public boolean show(String title, String body, String conversationId) {
            return ChatSphereNotificationHelper.showStackedNotification(
                MainActivity.this,
                title,
                title,
                body,
                body,
                conversationId,
                "",
                "",
                "",
                "",
                getBaseOrigin()
            );
        }

        @JavascriptInterface
        public boolean showRich(String payloadJson) {
            if (payloadJson == null || payloadJson.trim().isEmpty()) return false;
            try {
                JSONObject data = new JSONObject(payloadJson);
                return ChatSphereNotificationHelper.showStackedNotification(
                    MainActivity.this,
                    data.optString("title", "ChatSphere"),
                    data.optString("baseTitle", ""),
                    data.optString("lineText", ""),
                    data.optString("body", "New message"),
                    data.optString("conversationId", ""),
                    data.optString("messageId", ""),
                    data.optString("recipientId", ""),
                    data.optString("readToken", ""),
                    data.optString("replyToken", ""),
                    getBaseOrigin()
                );
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void clear(String conversationId) {
            ChatSphereNotificationHelper.clearConversation(MainActivity.this, conversationId);
        }

        @JavascriptInterface
        public void setActiveConversation(String conversationId) {
            ChatSphereNotificationHelper.setActiveConversationId(conversationId);
        }

        @JavascriptInterface
        public void cancelIncomingCall(String callId) {
            ChatSphereNotificationHelper.cancelIncomingCall(MainActivity.this, callId);
        }

        @JavascriptInterface
        public void setLockScreenCallMode(boolean enabled) {
            setLockScreenCallUi(enabled);
        }
    }

    private class AndroidAuthBridge {
        @JavascriptInterface
        public void openGoogleAuth(String startUrl) {
            if (startUrl == null || startUrl.trim().isEmpty()) return;
            Uri targetUri = Uri.parse(startUrl.trim());
            Uri baseUri = Uri.parse(getBaseOrigin());
            if (
                !"https".equalsIgnoreCase(targetUri.getScheme()) ||
                targetUri.getHost() == null ||
                !targetUri.getHost().equalsIgnoreCase(baseUri.getHost()) ||
                targetUri.getPort() != baseUri.getPort() ||
                targetUri.getUserInfo() != null ||
                !"/mobile-auth/start".equals(targetUri.getPath())
            ) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    CustomTabsIntent customTabs = new CustomTabsIntent.Builder()
                        .setShowTitle(true)
                        .build();
                    customTabs.launchUrl(MainActivity.this, targetUri);
                } catch (Exception ex) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, targetUri));
                    } catch (Exception ignored) {
                        Toast.makeText(MainActivity.this, "No browser available", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }
    }

    private class AndroidAppBridge {
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public int getVersionCode() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
                return (int) code;
            } catch (Exception ex) {
                return 0;
            }
        }

        @JavascriptInterface
        public String getVersionName() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "1.0.0";
            } catch (Exception ex) {
                return "1.0.0";
            }
        }

        @JavascriptInterface
        public boolean downloadApkUpdate(String rawUrl, String versionLabel) {
            if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
            try {
                Uri targetUri = Uri.parse(rawUrl.trim());
                String scheme = targetUri.getScheme();
                String host = targetUri.getHost() != null ? targetUri.getHost().toLowerCase(java.util.Locale.ROOT) : "";
                String baseHost = Uri.parse(getBaseOrigin()).getHost();
                boolean allowedHost =
                    "github.com".equals(host) ||
                    "objects.githubusercontent.com".equals(host) ||
                    "release-assets.githubusercontent.com".equals(host) ||
                    (baseHost != null && baseHost.equalsIgnoreCase(host));
                if (!"https".equalsIgnoreCase(scheme) || !allowedHost) {
                    return false;
                }

                String sanitizedVersion =
                    versionLabel != null
                        ? versionLabel.trim().replaceAll("[^A-Za-z0-9._-]", "")
                        : "";
                final String safeVersion = sanitizedVersion.isEmpty() ? "latest" : sanitizedVersion;
                String filename = "ChatSphere-v" + safeVersion + "-" + (System.currentTimeMillis() / 1000) + ".apk";

                DownloadManager.Request req = new DownloadManager.Request(targetUri);
                req.setMimeType("application/vnd.android.package-archive");
                req.setTitle("ChatSphere v" + safeVersion);
                req.setDescription("Downloading ChatSphere Android update");
                req.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                );
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);

                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    pendingApkFile = null;
                    pendingApkFilename = filename;
                    pendingInstallFallbackUri = null;
                    pendingApkUrl = targetUri.toString();
                    pendingInstallAfterPermission = false;
                    pendingApkDownloadId = dm.enqueue(req);
                    runOnUiThread(() ->
                        Toast.makeText(
                            MainActivity.this,
                            "Saving ChatSphere v" + safeVersion + " to Downloads — installer will open automatically",
                            Toast.LENGTH_LONG
                        ).show()
                    );
                    return true;
                }

                Intent browserIntent = new Intent(Intent.ACTION_VIEW, targetUri);
                startActivity(browserIntent);
                return true;
            } catch (Exception ex) {
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Unable to start APK download", Toast.LENGTH_SHORT).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean uninstallSelf() {
            runOnUiThread(MainActivity.this::promptUninstallForUpdate);
            return true;
        }
    }
}
