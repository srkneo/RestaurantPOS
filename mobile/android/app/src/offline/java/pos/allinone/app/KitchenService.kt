package pos.allinone.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

// OFFA12: while the kitchen screen is on, Android shows a notification and leaves the app running, also with a dark screen. The server itself
// belongs to OfflineActivity, because the engine lives in its page: when the app is closed, both stop.
class KitchenService : Service() {
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notes = getSystemService(NotificationManager::class.java)
        val (title, text) = words(java.util.Locale.getDefault().language)
        notes.createNotificationChannel(NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, OfflineActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val note = Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_agenda).setContentTitle(title).setContentText(text).setContentIntent(open).setOngoing(true).build()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) else startForeground(NOTE, note)
        } catch (e: Exception) {
            // Android says no: the kitchen screen still works as long as the app is on the screen.
            stopSelf()
            return START_NOT_STICKY
        }
        if (awake == null) {
            awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aiopos:kitchen").apply {
                setReferenceCounted(false)
                @Suppress("WakelockTimeout")
                acquire()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

    override fun onDestroy() {
        awake?.release()
        awake = null
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "kitchen"
        private const val NOTE = 12

        fun words(language: String): Pair<String, String> = when (language) {
            "gu" -> "કિચન સ્ક્રીન ચાલુ છે" to "આ એપ બંધ ન કરો અને ફોન ચાર્જર પર રાખો."
            "hi" -> "किचन स्क्रीन चालू है" to "यह ऐप बंद न करें और फ़ोन चार्जर पर रखें।"
            else -> "Kitchen screen is on" to "Do not close this app. Keep the phone on the charger."
        }

        fun start(context: Context) { try { context.startForegroundService(Intent(context, KitchenService::class.java)) } catch (e: Exception) { /* not from the background */ } }
        fun stop(context: Context) { context.stopService(Intent(context, KitchenService::class.java)) }
    }
}
