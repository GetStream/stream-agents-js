package io.getstream.agents.reactnative.agent

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsIntent

/**
 * Opens a sign-in's Custom Tab above itself, so the tab is in a task that is the app's to remove.
 *
 * In the app's own task, Android closes the tab when any link reaches the app's `singleTask`
 * activity, whichever app opened it, and the launch page opens once only. In a task of the
 * browser's, the tab would stay behind the app once the sign-in ended.
 */
internal class SignInTabActivity : Activity() {
  /** Whether it opened the tab, so it resumes only because the tab was closed. */
  private var hasOpened = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    hasOpened = savedInstanceState?.getBoolean(HAS_OPENED) ?: false
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBoolean(HAS_OPENED, hasOpened)
  }

  override fun onResume() {
    super.onResume()
    val page = intent.data
    if (hasOpened || page == null) {
      finishAndRemoveTask()
      return
    }
    hasOpened = true
    try {
      CustomTabsIntent.Builder().build().launchUrl(this, page)
    } catch (error: Exception) {
      onFailure?.invoke(error)
      onFailure = null
      finishAndRemoveTask()
    }
  }

  companion object {
    private const val HAS_OPENED = "hasOpened"

    /** Told when the tab of the sign-in open now couldn't be opened. */
    private var onFailure: ((Exception) -> Unit)? = null

    /** Opens [page] in a Custom Tab, in a task of its own. */
    fun open(activity: Activity, page: Uri, onFailure: (Exception) -> Unit) {
      this.onFailure = onFailure
      activity.startActivity(
        Intent(activity, SignInTabActivity::class.java)
          .setData(page)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    /** Brings the tab back to the front, and says whether it is still open. */
    fun show(context: Context): Boolean = withTasks(context) { it.moveToFront() }

    /** Closes the tab with its task, if it is still open. */
    fun close(context: Context) {
      onFailure = null
      withTasks(context) { it.finishAndRemoveTask() }
    }

    private fun withTasks(context: Context, act: (ActivityManager.AppTask) -> Unit): Boolean =
      context.getSystemService(ActivityManager::class.java).appTasks.count { task ->
        try {
          val base = task.taskInfo?.baseIntent?.component?.className
          (base == SignInTabActivity::class.java.name).also { if (it) act(task) }
        } catch (_: IllegalArgumentException) {
          // The task went meanwhile.
          false
        }
      } > 0
  }
}
