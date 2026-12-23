package io.getstream.agents.reactnative.photos

import androidx.core.content.FileProvider

/** A provider of its own, so that it doesn't clash with the app's or another library's. */
class StreamAgentsPhotosProvider : FileProvider()
