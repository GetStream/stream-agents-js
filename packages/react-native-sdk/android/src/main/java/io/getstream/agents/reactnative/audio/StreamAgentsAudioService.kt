package io.getstream.agents.reactnative.audio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import io.getstream.agents.reactnative.R

/**
 * The foreground service of type `microphone` that keeps a voice call's microphone open while the
 * app is in the background: Android 14 and later stop recording in the background without one.
 * [StreamAgentsAudioController] starts it with the call and stops it when the call stops.
 *
 * It is declared in the library's manifest only when the app has a WebRTC package (see
 * `build.gradle`), with `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MICROPHONE`. Its notification
 * reads from the string resources `stream_agents_voice_notification_*` and the drawable
 * `stream_agents_voice_notification_icon`, which an app can override.
 */
class StreamAgentsAudioService : Service() {

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val error =
      try {
        ServiceCompat.startForeground(
          this,
          NOTIFICATION_ID,
          buildNotification(),
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          } else {
            0
          },
        )
        null
      } catch (t: Throwable) {
        // Such as a SecurityException on Android 14 and later without the RECORD_AUDIO permission,
        // or a ForegroundServiceStartNotAllowedException from the background.
        stopSelf()
        t
      }
    onStartResult?.invoke(error)
    onStartResult = null
    // Not restarted by the system after the process dies: the call died with it.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }

  private fun buildNotification(): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(
          CHANNEL_ID,
          getString(R.string.stream_agents_voice_notification_channel),
          NotificationManager.IMPORTANCE_LOW,
        ).apply {
          setShowBadge(false)
        },
      )
    }
    val title =
      getString(R.string.stream_agents_voice_notification_title).ifBlank {
        applicationInfo.loadLabel(packageManager).toString()
      }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.stream_agents_voice_notification_icon)
      .setContentTitle(title)
      .setContentText(getString(R.string.stream_agents_voice_notification_text))
      .setContentIntent(launchIntent())
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setSilent(true)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  /** Brings the app back to the front. */
  private fun launchIntent(): PendingIntent? {
    val intent =
      packageManager.getLaunchIntentForPackage(packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
      } ?: return null
    return PendingIntent.getActivity(
      this,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  companion object {
    private const val CHANNEL_ID = "stream_agents_voice"
    private const val NOTIFICATION_ID = 0x5A6E7

    /**
     * Told on the main thread whether the service went to the foreground: `null` if it did, else
     * why not. Set by [StreamAgentsAudioController] before it starts the service.
     */
    internal var onStartResult: ((Throwable?) -> Unit)? = null

    /** Whether the app's merged manifest declares this service: only with a WebRTC package. */
    internal fun isDeclared(context: Context): Boolean =
      try {
        context.packageManager.getServiceInfo(
          android.content.ComponentName(context, StreamAgentsAudioService::class.java),
          0,
        )
        true
      } catch (_: PackageManager.NameNotFoundException) {
        false
      }
  }
}
