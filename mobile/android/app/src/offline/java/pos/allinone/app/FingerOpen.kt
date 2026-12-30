package pos.allinone.app

import android.annotation.TargetApi
import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal

// FINGER1 (owner, 29 Dec 2026): opens the offline app with a finger or face instead of the PIN. Only a finger or face counts, not the PIN or pattern
// of the phone: at a counter more people know that one. Android 10 or newer; on an older phone the page shows only the PIN.
class FingerOpen(private val activity: Activity, private val tell: (String) -> Unit) {
    private var asking: CancellationSignal? = null

    // The phone has a sensor, a finger or face is saved in its settings, and Android allows it now.
    fun ready(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        val manager = activity.getSystemService(Context.BIOMETRIC_SERVICE) as? BiometricManager ?: return false
        val answer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
        } else {
            @Suppress("DEPRECATION")
            manager.canAuthenticate()
        }
        return answer == BiometricManager.BIOMETRIC_SUCCESS
    }

    // On the main thread. title and usePin come from the page, in its language.
    fun ask(title: String, usePin: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || asking != null) return
        show(title, usePin)
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private fun show(title: String, usePin: String) {
        val signal = CancellationSignal()
        asking = signal
        val builder = BiometricPrompt.Builder(activity).setTitle(title).setConfirmationRequired(false)
            .setNegativeButton(usePin, activity.mainExecutor) { _, _ -> end("cancel") }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK)
        try {
            builder.build().authenticate(signal, activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = end("ok")
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) = end(resultOf(errorCode))
            })
        } catch (e: RuntimeException) {
            end("failed")
        }
    }

    private fun end(result: String) {
        if (asking == null) return
        asking = null
        tell(result)
    }

    fun close() {
        asking?.cancel()
        asking = null
    }

    companion object {
        // The numbers of BiometricPrompt: 7 and 9 too many wrong fingers; 3 time over, 5 stopped by Android, 10 closed, 13 the button Use the PIN.
        fun resultOf(errorCode: Int): String = when (errorCode) {
            7, 9 -> "many"
            3, 5, 10, 13 -> "cancel"
            else -> "failed"
        }
    }
}
