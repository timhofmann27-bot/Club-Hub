package app.vereinsrunde.mobile;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.biometric.BiometricManager;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;


public class MainActivity extends FragmentActivity {
    private static final String APP_URL = BuildConfig.WEB_ORIGIN + "/";
    private static final Uri APP_ORIGIN = Uri.parse(BuildConfig.WEB_ORIGIN);

    /** Re-lock threshold for an ordinary trip to the home screen. */
    private static final long LOCK_AFTER_BACKGROUND_MS = 30_000L;

    /**
     * Longer threshold after we handed off to an external app. External browser links leave the app and can
     * take longer than 30 seconds; re-locking on return made those flows
     * look broken.
     */
    private static final long LOCK_AFTER_EXTERNAL_NAV_MS = 5 * 60_000L;

    private static final int REQUEST_CAMERA = 4243;

    private WebView webView;
    private PermissionRequest pendingCameraRequest;
    private BiometricGate biometricGate;
    private boolean unlocked;
    private boolean promptVisible;
    private long backgroundAtMs;
    private boolean externalNavigationPending;
    private boolean screenLockSetupPending;

    private final LockScreenView.Listener lockScreenListener = new LockScreenView.Listener() {
        @Override
        public void onUnlock() {
            requestUnlock();
        }

        @Override
        public void onSetUpScreenLock() {
            openScreenLockSettings();
        }

        @Override
        public void onPasswordLogin() {
            confirmPasswordLogin();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hardenWindow();

        biometricGate = new BiometricGate(this);
        registerBackHandler();

        if (BuildConfig.WEB_ORIGIN.isEmpty()) {
            TextView setup = new TextView(this);
            setup.setGravity(Gravity.CENTER);
            setup.setText(R.string.test_origin_missing);
            setup.setPadding(dp(24), dp(24), dp(24), dp(24));
            setContentView(setup);
            return;
        }

        // Prompt directly on cold start when a device lock is available.
        showLockScreen(null, true);
    }

    private void registerBackHandler() {
        // onBackPressed() is no longer called once predictive back is active,
        // which it is by default at targetSdk 35+. Without this dispatcher
        // callback the back gesture would close the app instead of
        // navigating back inside the WebView.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (unlocked && webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                finish();
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();

        // WebView writes its cookie store to disk asynchronously, so a
        // session cookie set moments ago can be lost when an OEM task
        // killer takes the process. flush() is the only way to be sure the
        // 30-day session cookie actually survives to the next launch.
        CookieManager.getInstance().flush();

        if (unlocked) {
            backgroundAtMs = SystemClock.elapsedRealtime();
        }
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();

        if (screenLockSetupPending) {
            screenLockSetupPending = false;
            if (!unlocked) {
                // Back from the system settings — re-evaluate whether a
                // screen lock exists now and offer the prompt if so.
                showLockScreen(null, true);
                return;
            }
        }

        long threshold = externalNavigationPending
                ? LOCK_AFTER_EXTERNAL_NAV_MS
                : LOCK_AFTER_BACKGROUND_MS;
        externalNavigationPending = false;

        boolean expired = unlocked
                && backgroundAtMs > 0
                && SystemClock.elapsedRealtime() - backgroundAtMs > threshold;
        backgroundAtMs = 0;

        if (expired) {
            unlocked = false;
            showLockScreen("Aus Sicherheitsgründen erneut entsperren.", true);
            return;
        }

        if (unlocked && webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void hardenWindow() {
        Window window = getWindow();
        window.setStatusBarColor(ContextCompat.getColor(this, R.color.surface));
        window.setNavigationBarColor(ContextCompat.getColor(this, R.color.surface));
        if (!BuildConfig.DEBUG) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    private void showLockScreen(String message, boolean autoPrompt) {
        promptVisible = false;

        LockScreenView.Mode mode = toMode(biometricGate.checkAvailability());
        LockScreenView view = new LockScreenView(this, mode, message, lockScreenListener);
        setContentView(view);

        if (autoPrompt && mode == LockScreenView.Mode.READY) {
            // Defer past the first layout pass. Calling authenticate()
            // directly out of onCreate leaves the prompt invisible on some
            // OEM builds because the hosting fragment transaction has not
            // been committed at that point.
            view.post(this::requestUnlock);
        }
    }

    private static LockScreenView.Mode toMode(BiometricGate.Availability availability) {
        switch (availability) {
            case NO_SCREEN_LOCK:
                return LockScreenView.Mode.NO_SCREEN_LOCK;
            case UNAVAILABLE:
                return LockScreenView.Mode.UNAVAILABLE;
            default:
                return LockScreenView.Mode.READY;
        }
    }

    private void requestUnlock() {
        if (promptVisible) return;
        promptVisible = true;

        biometricGate.authenticate(new BiometricGate.Callback() {
            @Override
            public void onUnlocked() {
                promptVisible = false;
                openWebApp(APP_URL);
            }

            @Override
            public void onDismissed(String message) {
                promptVisible = false;
                // A dismissed prompt must never clear the session — that was
                // the old behaviour and it silently cost users their 30-day
                // login every time a scan was cancelled. autoPrompt is false
                // so we do not immediately re-open the dialog in a loop.
                showLockScreen(message, false);
            }
        });
    }

    private void openScreenLockSettings() {
        screenLockSetupPending = true;
        try {
            startActivity(screenLockSettingsIntent());
        } catch (Exception ignored) {
            screenLockSetupPending = false;
            Toast.makeText(
                    this,
                    "Einstellungen konnten nicht geöffnet werden.",
                    Toast.LENGTH_LONG
            ).show();
        }
    }

    private Intent screenLockSettingsIntent() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Takes the user straight to enrolment for the authenticator
            // types we actually ask for, rather than the generic security
            // page they would have to navigate themselves.
            Intent intent = new Intent(Settings.ACTION_BIOMETRIC_ENROLL);
            intent.putExtra(
                    Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED,
                    BiometricManager.Authenticators.BIOMETRIC_STRONG
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            );
            return intent;
        }
        return new Intent(Settings.ACTION_SECURITY_SETTINGS);
    }

    private void confirmPasswordLogin() {
        new AlertDialog.Builder(this)
                .setTitle("Wirklich neu anmelden?")
                .setMessage(
                        "Deine gespeicherte Anmeldung wird gelöscht und du musst "
                                + "Benutzername und Passwort erneut eingeben. "
                                + "Zum bloßen Entsperren brauchst du das nicht."
                )
                .setNegativeButton("Abbrechen", null)
                .setPositiveButton("Löschen und neu anmelden", (dialog, which) -> openPasswordLogin())
                .show();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void openWebApp(String targetUrl) {
        unlocked = true;
        if (webView == null) {
            webView = createWebView();
        }

        setContentView(webView);
        webView.onResume();
        hideSystemBars();

        if (webView.getUrl() == null || !APP_URL.equals(targetUrl)) {
            webView.loadUrl(targetUrl);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView createWebView() {
        WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setUserAgentString(settings.getUserAgentString() + " VereinsrundeAndroid/" + BuildConfig.VERSION_NAME);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(view, false);

        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                String[] resources = request.getResources();
                if (!isAppOrigin(request.getOrigin()) || resources.length != 1
                        || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])
                        || pendingCameraRequest != null) {
                    request.deny();
                    return;
                }
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    request.grant(resources);
                    return;
                }
                pendingCameraRequest = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQUEST_CAMERA);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCameraRequest == request) pendingCameraRequest = null;
            }
        });
        view.setWebViewClient(new LockedDownWebViewClient());
        return view;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_CAMERA || pendingCameraRequest == null) return;

        PermissionRequest request = pendingCameraRequest;
        pendingCameraRequest = null;
        if (unlocked && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
        }
    }

    private static boolean isAppOrigin(Uri uri) {
        String appHost = APP_ORIGIN.getHost();
        return appHost != null && "https".equals(uri.getScheme())
                && appHost.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private void openPasswordLogin() {
        clearWebSession();
        openWebApp(APP_URL + "login");
    }

    private void clearWebSession() {
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.removeAllCookies(null);
        cookieManager.flush();
        WebStorage.getInstance().deleteAllData();
        if (webView != null) {
            webView.clearCache(true);
            webView.clearHistory();
            webView.clearFormData();
        }
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
            return;
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private final class LockedDownWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isAppOrigin(uri)) return false;
            if (!request.isForMainFrame()) {
                return !"https".equals(uri.getScheme());
            }

            String scheme = uri.getScheme();
            if (!"https".equals(scheme) && !"mailto".equals(scheme) && !"tel".equals(scheme)) {
                return true;
            }

            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                // Grant the longer re-lock window: OAuth consent screens and
                // similar handoffs regularly outlast 30 seconds.
                externalNavigationPending = true;
                startActivity(intent);
            } catch (Exception ignored) {
                externalNavigationPending = false;
                showError("Externer Link konnte nicht geöffnet werden.");
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            // Persist whatever the page just set — most importantly the
            // session cookie issued during sign-in.
            CookieManager.getInstance().flush();
        }

        @Override
        public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
        ) {
            if (request.isForMainFrame()) {
                showError("Vereinsrunde konnte nicht geladen werden.");
            }
        }

        private void showError(String message) {
            LinearLayout root = new LinearLayout(MainActivity.this);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setGravity(Gravity.CENTER);
            root.setPadding(dp(24), dp(24), dp(24), dp(24));
            root.setBackgroundColor(ContextCompat.getColor(MainActivity.this, R.color.surface));

            TextView text = new TextView(MainActivity.this);
            text.setText(message);
            text.setTextColor(ContextCompat.getColor(MainActivity.this, R.color.text));
            text.setTextSize(18);
            text.setGravity(Gravity.CENTER);
            root.addView(text);

            Button retry = new Button(MainActivity.this);
            retry.setText(R.string.reload);
            retry.setAllCaps(false);
            retry.setOnClickListener(v -> {
                setContentView(webView);
                webView.loadUrl(APP_URL);
            });
            LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(56)
            );
            retryParams.topMargin = dp(24);
            root.addView(retry, retryParams);

            setContentView(root);
        }
    }
}
