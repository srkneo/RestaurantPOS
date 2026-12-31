package pos.allinone.app

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import java.security.MessageDigest

// OFFA9: what the licence needs to know. Android gives every app its own number for a phone (ANDROID_ID); it stays the same when the app is
// installed again. Only a fingerprint of it leaves the phone, and it stops a second free trial.
object PhoneAbout {
    private const val PLAY = "com.android.vending"

    fun number(androidId: String?): String? {
        if (androidId.isNullOrBlank()) return null
        val hash = MessageDigest.getInstance("SHA-256").digest("AllInOnePOS:$androidId".toByteArray())
        return hash.joinToString("") { "%02x".format(it) }.take(32)
    }

    fun json(version: String, androidId: String?, installer: String?): String =
        "{\"version\":\"${version.replace(Regex("[^0-9A-Za-z.-]"), "")}\",\"number\":${number(androidId)?.let { "\"$it\"" }},\"play\":${installer == PLAY}}"

    @SuppressLint("HardwareIds")
    fun text(context: Context): String {
        val installer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
            else @Suppress("DEPRECATION") context.packageManager.getInstallerPackageName(context.packageName)
        } catch (e: Exception) { null }
        val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
        return json(version, Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID), installer)
    }
}
