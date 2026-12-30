package io.getstream.agents.reactnative.agent

import android.app.Activity
import android.app.ActivityManager
import android.app.ActivityManager.RecentTaskInfo
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsIntent
import java.util.UUID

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
      // What is behind the tab is the home screen when the person came back to it from Recents.
      showApp()
      takeOpen()?.onClosed?.invoke()
      finishAndRemoveTask()
      return
    }
    hasOpened = true
    try {
      CustomTabsIntent.Builder().build().launchUrl(this, page)
    } catch (error: Exception) {
      takeOpen()?.onFailure?.invoke(error)
      finishAndRemoveTask()
    }
  }

  override fun onDestroy() {
    super.onDestroy()
    // The tab's window or its card in Recents was closed, which resumes nothing here.
    if (isFinishing) takeOpen()?.onClosed?.invoke()
  }

  /** The open tab if it is this one's, which is told of its end once. */
  private fun takeOpen(): OpenTab? =
    open?.takeIf { it.id == intent.getStringExtra(TAB_ID) }?.also { open = null }

  private fun showApp() {
    val app = intent.getIntExtra(APP_TASK_ID, -1)
    @Suppress("DEPRECATION") // `taskId` needs API 29.
    withTasks(this, { it.persistentId == app }) { it.moveToFront() }
  }

  /** The tab of the sign-in open now, and who is told how it ends. */
  private class OpenTab(
    val id: String,
    val onClosed: () -> Unit,
    val onFailure: (Exception) -> Unit,
  )

  companion object {
    private const val HAS_OPENED = "hasOpened"
    private const val TAB_ID = "tabId"
    private const val APP_TASK_ID = "appTaskId"

    private var open: OpenTab? = null

    /**
     * Opens [page] in a Custom Tab, in a task of its own. [onClosed] is told when the person closed
     * the tab, and [onFailure] when it couldn't be opened; neither is once [close] is called.
     */
    fun open(activity: Activity, page: Uri, onClosed: () -> Unit, onFailure: (Exception) -> Unit) {
      // One left behind would take this one into its task.
      close(activity)
      val tab = OpenTab(UUID.randomUUID().toString(), onClosed, onFailure)
      open = tab
      activity.startActivity(
        Intent(activity, SignInTabActivity::class.java)
          .setData(page)
          .putExtra(TAB_ID, tab.id)
          .putExtra(APP_TASK_ID, activity.taskId)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    /** Brings the tab back to the front, and says whether it is still open. */
    fun show(context: Context): Boolean = withTasks(context, ::isOfTab) { it.moveToFront() }

    /** Closes the tab with its task, if it is still open. */
    fun close(context: Context) {
      open = null
      withTasks(context, ::isOfTab) { it.finishAndRemoveTask() }
    }

    /** Closes a tab that outlived the process its sign-in was open in. */
    fun closeLeftBehind(context: Context) {
      if (open == null) close(context)
    }

    private fun isOfTab(task: RecentTaskInfo): Boolean =
      task.baseIntent?.component?.className == SignInTabActivity::class.java.name

    /** Runs [act] on the app's tasks that [matches] picks, and says whether there was one. */
    private fun withTasks(
      context: Context,
      matches: (RecentTaskInfo) -> Boolean,
      act: (ActivityManager.AppTask) -> Unit,
    ): Boolean =
      context.getSystemService(ActivityManager::class.java).appTasks.count { task ->
        try {
          (task.taskInfo?.let(matches) ?: false).also { if (it) act(task) }
        } catch (_: IllegalArgumentException) {
          // The task went meanwhile.
          false
        }
      } > 0
  }
}
