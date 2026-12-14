package app.vereinsrunde.mobile;

import android.os.Build;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.fragment.app.FragmentActivity;

import java.util.concurrent.Executor;

/**
 * Wraps androidx BiometricPrompt so the rest of the app only deals with
 * three outcomes: unlock succeeded, the user backed out, or the gate is
 * unusable on this device.
 *
 * Why androidx instead of the framework prompt: the framework
 * android.hardware.biometrics.BiometricPrompt has no way to allow the
 * device PIN/pattern as a fallback below API 30, so a user whose sensor is
 * dirty, locked out after five failed attempts, or simply not enrolled had
 * no way back into an existing session. Allowing DEVICE_CREDENTIAL means
 * anyone who can unlock the phone can reopen the stored session — which is
 * exactly the guarantee this gate is supposed to make.
 */
final class BiometricGate {

    /** What the device can currently do, which decides the lock screen layout. */
    enum Availability {
        /** Biometrics and/or device credential usable — normal unlock path. */
        READY,
        /** No screen lock at all, so there is nothing to authenticate against. */
        NO_SCREEN_LOCK,
        /** Hardware missing, disabled, or temporarily unavailable. */
        UNAVAILABLE
    }

    interface Callback {
        void onUnlocked();

        /**
         * The attempt ended without unlocking. This covers cancellation,
         * lockout and hardware errors alike — never a reason to touch the
         * stored session, only to show {@code message} on the lock screen.
         */
        void onDismissed(String message);
    }

    private final FragmentActivity activity;

    BiometricGate(FragmentActivity activity) {
        this.activity = activity;
    }

    /**
     * Authenticators we ask for. BIOMETRIC_STRONG | DEVICE_CREDENTIAL is
     * rejected with an IllegalArgumentException on API 28-29 — the platform
     * only supports that combination from API 30 on. Below that we ask for
     * BIOMETRIC_WEAK instead, which is acceptable here because the prompt is
     * a local access gate and is not bound to a Keystore CryptoObject.
     */
    private static int allowedAuthenticators() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return BiometricManager.Authenticators.BIOMETRIC_STRONG
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        }
        return BiometricManager.Authenticators.BIOMETRIC_WEAK
                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    }

    Availability checkAvailability() {
        int status = BiometricManager.from(activity)
                .canAuthenticate(allowedAuthenticators());

        switch (status) {
            case BiometricManager.BIOMETRIC_SUCCESS:
                return Availability.READY;

            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED:
                // Nothing enrolled — neither a fingerprint/face nor a PIN,
                // pattern or password. The user has to set up a screen lock
                // before we can protect a long-lived session.
                return Availability.NO_SCREEN_LOCK;

            default:
                // NO_HARDWARE, HW_UNAVAILABLE, SECURITY_UPDATE_REQUIRED,
                // UNSUPPORTED and STATUS_UNKNOWN all mean the same thing to
                // us: we cannot run the prompt right now.
                return Availability.UNAVAILABLE;
        }
    }

    /**
     * Shows the system prompt. Must only be called when
     * {@link #checkAvailability()} returned {@link Availability#READY}.
     */
    void authenticate(Callback callback) {
        Executor executor = activity.getMainExecutor();

        BiometricPrompt prompt = new BiometricPrompt(
                activity,
                executor,
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        callback.onUnlocked();
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        callback.onDismissed(describeError(errorCode, errString));
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        // A single non-matching finger. The system prompt
                        // stays up and lets the user try again, so there is
                        // nothing for us to do here.
                    }
                }
        );

        // No setNegativeButtonText: when DEVICE_CREDENTIAL is among the
        // allowed authenticators the platform supplies its own "Use PIN"
        // action and rejects a custom negative button outright.
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle("Vereinsrunde entsperren")
                .setSubtitle("Fingerabdruck, Gesicht oder Gerätesperre")
                .setDescription("Deine Anmeldung bleibt gespeichert — du musst dich danach nicht erneut einloggen.")
                .setAllowedAuthenticators(allowedAuthenticators())
                // Face unlock otherwise demands an extra confirmation tap,
                // which is noise for a pure access gate.
                .setConfirmationRequired(false)
                .build();

        prompt.authenticate(info);
    }

    private static String describeError(int errorCode, CharSequence errString) {
        switch (errorCode) {
            case BiometricPrompt.ERROR_USER_CANCELED:
            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
            case BiometricPrompt.ERROR_CANCELED:
                return "Entsperren abgebrochen. Deine Anmeldung ist weiterhin gespeichert.";

            case BiometricPrompt.ERROR_LOCKOUT:
                return "Zu viele Fehlversuche. Warte kurz oder nutze deine Gerätesperre.";

            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                return "Biometrie gesperrt. Entsperre das Gerät einmal mit PIN oder Muster.";

            case BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL:
                return "Keine Gerätesperre eingerichtet.";

            default:
                return errString == null || errString.length() == 0
                        ? "Entsperren nicht möglich."
                        : errString.toString();
        }
    }
}
