package com.joaonogueira.wealth;

import android.app.Activity;
import android.content.ComponentName;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens the identity provider's login as a bottom sheet over the app (a partial Custom
 * Tab) instead of a full-screen browser. It is still the system browser, as
 * RFC 8252 asks: the app never sees the password, and passkeys and the
 * password manager keep working. Browsers without partial tabs, or an older
 * Chrome, open the same page full screen.
 */
@CapacitorPlugin(name = "AuthSheet")
public class AuthSheetPlugin extends Plugin {

    private static final int LIGHT = 0xFFF3F2EE;
    private static final int DARK = 0xFF0C0D0F;
    // Any code works; it only has to be one no other plugin listens for.
    private static final int REQUEST = 0x5EA7;

    private String browser;
    private CustomTabsSession session;
    private CustomTabsServiceConnection connection;

    // Binding early warms the browser up, so the sheet opens without a pause.
    @Override
    public void load() {
        browser = CustomTabsClient.getPackageName(getContext(), null);
        if (browser == null) return;
        connection = new CustomTabsServiceConnection() {
            @Override
            public void onCustomTabsServiceConnected(@NonNull ComponentName name, @NonNull CustomTabsClient client) {
                client.warmup(0);
                session = client.newSession(null);
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {
                session = null;
            }
        };
        CustomTabsClient.bindCustomTabsService(getContext(), browser, connection);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url is required");
            return;
        }
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        Activity activity = getActivity();
        int height = (int) (activity.getResources().getDisplayMetrics().heightPixels * 0.9);

        CustomTabsIntent.Builder builder = session != null
                ? new CustomTabsIntent.Builder(session)
                : new CustomTabsIntent.Builder();
        CustomTabsIntent tab = builder
                .setColorScheme(dark ? CustomTabsIntent.COLOR_SCHEME_DARK : CustomTabsIntent.COLOR_SCHEME_LIGHT)
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, colors(LIGHT))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, colors(DARK))
                .setInitialActivityHeightPx(height, CustomTabsIntent.ACTIVITY_HEIGHT_ADJUSTABLE)
                .setToolbarCornerRadiusDp(16)
                .setCloseButtonPosition(CustomTabsIntent.CLOSE_BUTTON_POSITION_END)
                .setShowTitle(true)
                .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                .build();
        if (browser != null) tab.intent.setPackage(browser);
        tab.intent.setData(Uri.parse(url));
        // A partial tab needs a session or a launch for result; the result
        // covers the first tap, before the session has connected.
        activity.startActivityForResult(tab.intent, REQUEST);
        call.resolve();
    }

    private static CustomTabColorSchemeParams colors(int color) {
        return new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(color)
                .setNavigationBarColor(color)
                .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (connection != null) {
            getContext().unbindService(connection);
            connection = null;
        }
    }
}
