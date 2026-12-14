package app.vereinsrunde.mobile;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The screen shown before the WebView is attached. Built in code rather
 * than XML to keep the whole gate in one place — it has no state of its
 * own beyond the mode it was constructed with.
 *
 * The available actions deliberately differ per {@link Mode}: only when
 * there is no screen lock at all do we offer the destructive password
 * route as a primary action, because that is the one case where the
 * session genuinely cannot be protected.
 */
// No (Context, AttributeSet) constructor on purpose: this view is only ever
// built in code with a mode and a listener, never inflated from XML, and a
// no-arg variant would have no valid state to fall back on.
@SuppressLint("ViewConstructor")
final class LockScreenView extends FrameLayout {

    enum Mode {
        /** Biometrics or device credential usable — normal unlock path. */
        READY,
        /** No screen lock configured, so a stored session cannot be protected. */
        NO_SCREEN_LOCK,
        /** Hardware missing or temporarily unavailable. */
        UNAVAILABLE
    }

    interface Listener {
        /** Primary action: run the biometric/device-credential prompt. */
        void onUnlock();

        /** Send the user to the system settings to configure a screen lock. */
        void onSetUpScreenLock();

        /** Destructive: drop the stored session and go to the web login. */
        void onPasswordLogin();
    }

    private static final int COLOR_TEXT_MUTED = Color.rgb(62, 90, 77);
    private static final int COLOR_TEXT_FAINT = Color.rgb(82, 102, 91);
    private static final int COLOR_TEXT_SUBTITLE = Color.rgb(62, 90, 77);
    private static final int COLOR_EYEBROW = Color.rgb(23, 101, 68);
    private static final int COLOR_PANEL_FILL = Color.rgb(255, 255, 255);
    private static final int COLOR_PANEL_STROKE = Color.rgb(215, 227, 218);
    private static final int COLOR_BUTTON_STROKE = Color.rgb(168, 189, 176);
    private static final int COLOR_BUTTON_TEXT = Color.rgb(24, 49, 40);

    private final Listener listener;

    LockScreenView(Context context, Mode mode, String message, Listener listener) {
        super(context);
        this.listener = listener;

        setBackground(makeBackground());

        ScrollView scrollView = new ScrollView(context);
        scrollView.setFillViewport(true);
        scrollView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        LinearLayout content = new LinearLayout(context);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(22), dp(32), dp(22), dp(28));
        scrollView.addView(content, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT,
                ScrollView.LayoutParams.MATCH_PARENT
        ));

        addHeader(content);
        addPanel(content, mode, message);

        addView(scrollView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
    }

    private void addHeader(LinearLayout content) {
        ImageView appIcon = new ImageView(getContext());
        appIcon.setImageResource(R.mipmap.ic_launcher);
        appIcon.setAdjustViewBounds(true);
        appIcon.setContentDescription("Vereinsrunde");
        LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(dp(76), dp(76));
        iconParams.bottomMargin = dp(20);
        content.addView(appIcon, iconParams);

        content.addView(
                makeText("SICHERER ZUGRIFF", COLOR_EYEBROW, 11, Typeface.BOLD),
                matchWidth(dp(10))
        );
        content.addView(
                makeText("Vereinsrunde", COLOR_BUTTON_TEXT, 32, Typeface.BOLD),
                matchWidth(dp(10))
        );

        TextView subtitle = makeText(
                "Entsperre die App, bevor deine Orga-Daten geladen werden.",
                COLOR_TEXT_SUBTITLE,
                15,
                Typeface.NORMAL
        );
        subtitle.setLineSpacing(dp(2), 1.0f);
        content.addView(subtitle, matchWidth(dp(28)));
    }

    private void addPanel(LinearLayout content, Mode mode, String message) {
        LinearLayout panel = new LinearLayout(getContext());
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setPadding(dp(18), dp(18), dp(18), dp(18));
        panel.setBackground(makeRounded(COLOR_PANEL_FILL, dp(8), COLOR_PANEL_STROKE, 1));
        content.addView(panel, matchWidth(dp(18)));

        panel.addView(makeStatusChip(mode, message), statusParams());
        panel.addView(makeText(titleFor(mode), COLOR_BUTTON_TEXT, 20, Typeface.BOLD), matchWidth(dp(8)));

        TextView body = makeText(bodyFor(mode), COLOR_TEXT_MUTED, 14, Typeface.NORMAL);
        body.setLineSpacing(dp(2), 1.0f);
        panel.addView(body, matchWidth(dp(20)));

        addActions(panel, mode);
    }

    private void addActions(LinearLayout panel, Mode mode) {
        if (mode == Mode.READY) {
            panel.addView(
                    makePrimaryButton("Entsperren", v -> listener.onUnlock()),
                    buttonParams(dp(10))
            );
            // Deliberately understated: this wipes a session that is
            // otherwise good for 30 days, so it must not read as the
            // convenient way past a failed fingerprint scan.
            panel.addView(
                    makeTextButton("Anderes Konto? Mit Passwort anmelden", v -> listener.onPasswordLogin()),
                    buttonParams(0)
            );
            return;
        }

        if (mode == Mode.NO_SCREEN_LOCK) {
            panel.addView(
                    makePrimaryButton("Displaysperre einrichten", v -> listener.onSetUpScreenLock()),
                    buttonParams(dp(10))
            );
            panel.addView(
                    makeSecondaryButton("Mit Passwort anmelden", v -> listener.onPasswordLogin()),
                    buttonParams(0)
            );
            return;
        }

        panel.addView(
                makePrimaryButton("Erneut versuchen", v -> listener.onUnlock()),
                buttonParams(dp(10))
        );
        panel.addView(
                makeSecondaryButton("Mit Passwort anmelden", v -> listener.onPasswordLogin()),
                buttonParams(0)
        );
    }

    private static String titleFor(Mode mode) {
        switch (mode) {
            case NO_SCREEN_LOCK:
                return "Displaysperre fehlt";
            case UNAVAILABLE:
                return "Entsperren nicht möglich";
            default:
                return "Geschützter App-Start";
        }
    }

    private static String bodyFor(Mode mode) {
        switch (mode) {
            case NO_SCREEN_LOCK:
                return "Ohne Displaysperre kann deine Anmeldung nicht geschützt gespeichert "
                        + "werden. Richte PIN, Muster oder Biometrie ein — danach bleibst du "
                        + "30 Tage angemeldet.";
            case UNAVAILABLE:
                return "Die Gerätesperre ist gerade nicht verfügbar. Versuche es erneut oder "
                        + "melde dich mit deinem Passwort an.";
            default:
                return "Fingerabdruck, Gesicht oder deine Gerätesperre öffnen die bestehende "
                        + "Vereinsrunde-Sitzung. Ein Abbruch löscht deine Anmeldung nicht.";
        }
    }

    private TextView makeStatusChip(Mode mode, String message) {
        boolean neutral = message == null;
        String text = neutral ? statusFor(mode) : message;

        int fill = neutral ? Color.rgb(220, 239, 225) : Color.rgb(255, 245, 220);
        int stroke = neutral ? Color.rgb(168, 189, 176) : Color.rgb(195, 164, 112);
        int textColor = neutral ? Color.rgb(23, 101, 68) : Color.rgb(128, 80, 9);

        TextView status = makeText(text, textColor, 13, Typeface.BOLD);
        status.setGravity(Gravity.CENTER);
        status.setPadding(dp(12), dp(8), dp(12), dp(8));
        status.setBackground(makeRounded(fill, dp(14), stroke, 1));
        return status;
    }

    private static String statusFor(Mode mode) {
        switch (mode) {
            case NO_SCREEN_LOCK:
                return "Einrichtung nötig";
            case UNAVAILABLE:
                return "Gerätesperre nicht bereit";
            default:
                return "Entsperren bereit";
        }
    }

    private GradientDrawable makeBackground() {
        return new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{
                        Color.rgb(230, 239, 231),
                        Color.rgb(243, 247, 242),
                        Color.rgb(243, 247, 242)
                }
        );
    }

    private TextView makeText(String text, int color, int sizeSp, int style) {
        TextView view = new TextView(getContext());
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(sizeSp);
        view.setTypeface(Typeface.DEFAULT, style);
        view.setGravity(Gravity.CENTER);
        view.setIncludeFontPadding(true);
        return view;
    }

    private Button makePrimaryButton(String text, OnClickListener onClick) {
        Button button = makeBaseButton(text, Color.WHITE, onClick);
        button.setBackground(makeRounded(COLOR_EYEBROW, dp(12), COLOR_EYEBROW, 0));
        return button;
    }

    private Button makeSecondaryButton(String text, OnClickListener onClick) {
        Button button = makeBaseButton(text, COLOR_BUTTON_TEXT, onClick);
        button.setBackground(makeRounded(Color.TRANSPARENT, dp(12), COLOR_BUTTON_STROKE, 1));
        return button;
    }

    private Button makeTextButton(String text, OnClickListener onClick) {
        Button button = makeBaseButton(text, COLOR_TEXT_FAINT, onClick);
        button.setTextSize(13);
        button.setTypeface(Typeface.DEFAULT, Typeface.NORMAL);
        button.setBackground(makeRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT, 0));
        return button;
    }

    private Button makeBaseButton(String text, int textColor, OnClickListener onClick) {
        Button button = new Button(getContext());
        button.setText(text);
        button.setTextColor(textColor);
        button.setTextSize(15);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setAllCaps(false);
        button.setMinHeight(dp(48));
        button.setStateListAnimator(null);
        button.setOnClickListener(onClick);
        return button;
    }

    private GradientDrawable makeRounded(int fillColor, int radiusPx, int strokeColor, int strokeWidthPx) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fillColor);
        drawable.setCornerRadius(radiusPx);
        if (strokeWidthPx > 0) {
            drawable.setStroke(strokeWidthPx, strokeColor);
        }
        return drawable;
    }

    private LinearLayout.LayoutParams matchWidth(int bottomMargin) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = bottomMargin;
        return params;
    }

    private LinearLayout.LayoutParams statusParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(18);
        return params;
    }

    private LinearLayout.LayoutParams buttonParams(int bottomMargin) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(56)
        );
        params.bottomMargin = bottomMargin;
        return params;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
