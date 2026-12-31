package mg.matchscores.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Collecte écran éteint : service au premier plan qui garde l'appli active pendant que bet261 tourne
 * dans le collecteur, avec une notification permanente (obligatoire sous Android).
 *  - verrou de veille partiel : le processeur reste éveillé écran éteint ;
 *  - verrou Wi-Fi : la connexion ne s'endort pas ;
 *  - un service au premier plan garde l'accès réseau pendant la mise en veille profonde (Doze).
 * Il ne fait rien d'autre : la collecte elle-même reste dans MainActivity (WebView bet261).
 * Il s'arrête avec l'appli (balayée des applis récentes) ou depuis le bouton « Arrêter » de la notification.
 */
class CollectService : Service() {

    companion object {
        private const val CHANNEL = "collect"
        private const val NOTIFICATION_ID = 7
        /** Garde-fou : au-delà, le verrou de veille se libère seul (relancé à chaque démarrage du service). */
        private const val MAX_HOLD_MS = 24L * 60 * 60 * 1000

        fun start(context: Context) {
            context.startForegroundService(Intent(context, CollectService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, CollectService::class.java))
        }
    }

    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        acquireLocks()
        // Sans l'écran de l'appli, il n'y a plus de collecteur : pas de redémarrage automatique.
        return START_NOT_STICKY
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Collecte en arrière-plan", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Affichée tant que MatchScores relève bet261 écran éteint"
            setShowBadge(false)
        })
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), flags)
        // « Arrêter » passe par l'écran de l'appli : l'interface enregistre le choix et coupe le service.
        val stop = PendingIntent.getActivity(
            this, 1,
            Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_STOP_BACKGROUND, true),
            flags,
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle("Collecte bet261 en cours")
            .setContentText("MatchScores relève les matchs, même écran éteint.")
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "Arrêter", stop).build())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
    }

    private fun acquireLocks() {
        if (wake?.isHeld != true) {
            wake = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MatchScores:collect")
                .apply { setReferenceCounted(false); acquire(MAX_HOLD_MS) }
        }
        if (wifi?.isHeld != true) {
            @Suppress("DEPRECATION")
            val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_HIGH_PERF else WifiManager.WIFI_MODE_FULL
            wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
                .createWifiLock(mode, "MatchScores:collect")
                .apply { setReferenceCounted(false); acquire() }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        wake?.takeIf { it.isHeld }?.release()
        wifi?.takeIf { it.isHeld }?.release()
        wake = null
        wifi = null
        super.onDestroy()
    }
}
