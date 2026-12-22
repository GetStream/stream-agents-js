package io.getstream.agents.reactnative

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.viewmanagers.StreamAgentsCameraPreviewManagerDelegate
import com.facebook.react.viewmanagers.StreamAgentsCameraPreviewManagerInterface
import io.getstream.agents.reactnative.camera.StreamAgentsCameraPreviewView

/**
 * Fabric manager of `StreamAgentsCameraPreview`, the view behind `VoiceCameraPreview`: what the
 * camera the agent looks through shows. It has no props.
 */
internal class StreamAgentsCameraPreviewManager :
  SimpleViewManager<StreamAgentsCameraPreviewView>(),
  StreamAgentsCameraPreviewManagerInterface<StreamAgentsCameraPreviewView> {
  private val delegate = StreamAgentsCameraPreviewManagerDelegate(this)

  override fun getName(): String = REACT_CLASS

  override fun getDelegate(): ViewManagerDelegate<StreamAgentsCameraPreviewView> = delegate

  override fun createViewInstance(context: ThemedReactContext): StreamAgentsCameraPreviewView =
    StreamAgentsCameraPreviewView(context)

  override fun onDropViewInstance(view: StreamAgentsCameraPreviewView) {
    super.onDropViewInstance(view)
    view.detach()
  }

  companion object {
    const val REACT_CLASS = "StreamAgentsCameraPreview"
  }
}
