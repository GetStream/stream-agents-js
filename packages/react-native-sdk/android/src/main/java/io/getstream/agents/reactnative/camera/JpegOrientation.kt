package io.getstream.agents.reactnative.camera

/** Which way a still has to be turned to stand upright. */
internal object JpegOrientation {
  /**
   * The clockwise degrees a still from a camera mounted at [sensorOrientation] is turned to stand
   * upright on a display turned [displayRotationDegrees] from its natural orientation, as the
   * WebRTC camera capturer turns its frames. A front lens turns the other way, since the display
   * turns against what it faces.
   */
  fun degrees(sensorOrientation: Int, displayRotationDegrees: Int, lens: Lens): Int =
    when (lens) {
      Lens.BACK -> (sensorOrientation - displayRotationDegrees).mod(360)
      Lens.FRONT -> (sensorOrientation + displayRotationDegrees).mod(360)
    }
}
