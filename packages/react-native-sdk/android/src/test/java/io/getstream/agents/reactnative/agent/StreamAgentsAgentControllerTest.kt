package io.getstream.agents.reactnative.agent

import android.app.Activity
import android.app.ActivityManager
import android.app.ActivityManager.AppTask
import android.app.ActivityManager.RecentTaskInfo
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.PromiseImpl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAppTask

/**
 * A sign-in in a Custom Tab, which is what opens here: there is no browser with an Auth Tab. The
 * links and the app's comings and goings reach the controller through React Native's own context.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class StreamAgentsAgentControllerTest {
  private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private val controller = StreamAgentsAgentController(context)

  /** What the sign-in resolved with, or null while it waits. */
  private var returned: String? = null
  private var hasFailed = false

  /** The task the tab opened in. */
  private val task = taskOf(SignInTabActivity::class.java, id = 100)

  private fun taskOf(base: Class<*>, id: Int): AppTask = ShadowAppTask.newInstance().also {
    shadowOf(it).setTaskInfo(
      RecentTaskInfo().apply {
        baseIntent = Intent(activity, base)
        persistentId = id
      },
    )
  }

  /** What Android lists as the app's tasks. */
  private fun setTasks(vararg tasks: AppTask) =
    shadowOf(activity.getSystemService(ActivityManager::class.java)).setAppTasks(tasks.toList())

  @Before
  fun openFirst() {
    controller.initialize()
    context.onHostResume(activity)
    openSignIn()
    setTasks(task)
    context.onHostPause()
  }

  private fun openSignIn() {
    controller.openAuthSession(
      "https://router.example.com/launch/abc#handoff_token=t",
      "myapp",
      // `PromiseImpl.reject` builds its error in native code, which isn't loaded here.
      object : Promise by PromiseImpl({ returned = it[0] as String }, null) {
        override fun reject(code: String?, message: String?) {
          hasFailed = true
        }
      },
    )
  }

  /** A link on the app's scheme, which brings the app to the front, as Android delivers it. */
  private fun openLink(link: String) {
    context.onNewIntent(activity, Intent(Intent.ACTION_VIEW, Uri.parse(link)))
    context.onHostResume(activity)
  }

  /** The activity the sign-in started, which opens the tab above itself. */
  private fun tabBase(): ActivityController<SignInTabActivity> =
    Robolectric.buildActivity(SignInTabActivity::class.java, shadowOf(activity).nextStartedActivity)

  // Android closes what is above a `singleTask` activity, as React Native's is, when a link reaches it.
  @Test
  fun `the tab opens in a task of its own, which a link to the app leaves open`() {
    val started = shadowOf(activity).peekNextStartedActivity()
    assertEquals(SignInTabActivity::class.java.name, started.component?.className)
    assertEquals(Intent.FLAG_ACTIVITY_NEW_TASK, started.flags and Intent.FLAG_ACTIVITY_NEW_TASK)

    val base = tabBase().setup().get()
    val tab = shadowOf(base).nextStartedActivity
    assertEquals("https://router.example.com/launch/abc#handoff_token=t", tab.dataString)
    assertEquals(0, tab.flags and Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  @Test
  fun `the tab's task goes once the sign-in ends, and stays while it waits`() {
    openLink(FOREIGN)
    assertFalse(shadowOf(task).isFinishedAndRemoved)

    openLink(OWN)
    assertTrue(shadowOf(task).isFinishedAndRemoved)
  }

  @Test
  fun `another sign-in's confirmation brings the person back to the tab`() {
    openLink(FOREIGN)
    assertTrue(shadowOf(task).hasMovedToFront())
  }

  @Test
  fun `another sign-in's confirmation ends it when the tab is gone`() {
    setTasks()
    openLink(FOREIGN)
    assertEquals("", returned)
  }

  @Test
  fun `the activity under the tab goes once the tab is closed`() {
    val base = tabBase().setup()
    assertFalse(base.get().isFinishing)

    base.pause().resume()
    assertTrue(base.get().isFinishing)
  }

  // In a window of its own, the tab leaves the app resumed, so the app's lifecycle tells nothing.
  @Test
  fun `closing the tab ends the sign-in without the app coming back`() {
    val base = tabBase().setup()
    assertNull(returned)

    base.pause().resume()
    assertEquals("", returned)
  }

  @Test
  fun `closing the tab brings the app to the front, whatever was behind the tab`() {
    val app = taskOf(Activity::class.java, id = activity.taskId)
    setTasks(task, app)
    tabBase().setup().pause().resume()
    assertTrue(shadowOf(app).hasMovedToFront())
  }

  @Test
  fun `closing the tab's window or its card in Recents ends the sign-in`() {
    val base = tabBase().setup().pause().stop()
    base.get().finish()
    base.destroy()
    assertEquals("", returned)
  }

  @Test
  fun `Android reclaiming the activity under the tab leaves the sign-in waiting`() {
    tabBase().setup().pause().stop().destroy()
    assertNull(returned)
  }

  @Test
  fun `an earlier sign-in's tab going away leaves the one open now waiting`() {
    val earlier = tabBase().setup().pause().stop()
    openSignIn()
    assertEquals("", returned)
    returned = null

    earlier.get().finish()
    earlier.destroy()
    assertNull(returned)
  }

  @Test
  fun `coming back to the app brings back the tab while it is open`() {
    context.onHostResume(activity)
    assertTrue(shadowOf(task).hasMovedToFront())
    assertNull(returned)
  }

  @Test
  fun `coming back to the app ends the sign-in once the tab is gone`() {
    setTasks()
    context.onHostResume(activity)
    assertEquals("", returned)
  }

  @Test
  fun `a tab left from before the app restarted goes when the app comes back`() {
    openLink(OWN)
    val left = taskOf(SignInTabActivity::class.java, id = 101)
    setTasks(left)
    context.onHostPause()
    context.onHostResume(activity)
    assertTrue(shadowOf(left).isFinishedAndRemoved)
  }

  @Test
  fun `a tab left from before the app restarted goes when another sign-in opens`() {
    openLink(OWN)
    val left = taskOf(SignInTabActivity::class.java, id = 101)
    setTasks(left)
    openSignIn()
    assertTrue(shadowOf(left).isFinishedAndRemoved)
  }

  @Test
  fun `the activity under the tab opens no second one when Android creates it again`() {
    val state = Bundle()
    val base = tabBase().setup().pause().saveInstanceState(state)
    assertNotNull(shadowOf(base.get()).nextStartedActivity)

    val again = Robolectric.buildActivity(SignInTabActivity::class.java, base.intent)
      .create(state).start().resume().get()
    assertNull(shadowOf(again).nextStartedActivity)
    assertTrue(again.isFinishing)
  }

  @Test
  fun `the sign-in fails when no browser can open the tab`() {
    val base = tabBase()
    shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true)
    base.setup()
    assertTrue(hasFailed)
    assertTrue(base.get().isFinishing)
  }

  @Test
  fun `the sign-in's own confirmation ends it`() {
    openLink(OWN)
    assertEquals(OWN, returned)
  }

  @Test
  fun `another sign-in's confirmation leaves it waiting for its own`() {
    openLink(FOREIGN)
    assertNull(returned)

    context.onHostPause()
    openLink(OWN)
    assertEquals(OWN, returned)
  }

  @Test
  fun `a confirmation that names no sign-in leaves it waiting`() {
    openLink("myapp://signed-in?connection_id=x&status=awaiting_confirmation&confirmation_code=y")
    assertNull(returned)
  }

  @Test
  fun `another sign-in's confirmation on an opaque link leaves it waiting`() {
    openLink(FOREIGN.replace("://", ":"))
    assertNull(returned)
  }

  @Test
  fun `the sign-in's own confirmation on an opaque link ends it`() {
    val own = OWN.replace("://", ":")
    openLink(own)
    assertEquals(own, returned)
  }

  @Test
  fun `closing the tab after another sign-in's confirmation ends it as closed`() {
    openLink(FOREIGN)
    context.onHostPause()
    setTasks()
    context.onHostResume(activity)
    assertEquals("", returned)
  }

  @Test
  fun `a link with another status ends it, as it names no sign-in`() {
    val denied = "myapp://signed-in?connection_id=x&status=denied"
    openLink(denied)
    assertEquals(denied, returned)
  }

  private companion object {
    const val OWN =
      "myapp://signed-in?connection_id=conn-1&status=awaiting_confirmation" +
        "&authorization_id=abc&confirmation_code=c%2Bd"
    const val FOREIGN =
      "myapp://signed-in?connection_id=x&status=awaiting_confirmation" +
        "&authorization_id=evil&confirmation_code=y"
  }
}
