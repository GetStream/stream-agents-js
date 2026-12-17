#ifdef RCT_NEW_ARCH_ENABLED

#import <React/RCTEventEmitter.h>

#if __has_include(<StreamAgentsSpec/StreamAgentsSpec.h>)
#import <StreamAgentsSpec/StreamAgentsSpec.h>
#elif __has_include("StreamAgentsSpec.h")
#import "StreamAgentsSpec.h"
#else
#error "Unable to find generated codegen spec header for StreamAgentsAudio."
#endif

// The audio session of a voice call on `@stream-io/stream-agents/voice`: what Stream Video's
// `callManager` does for `./video`. The implementation lives in StreamAgentsAudioModule.swift and
// StreamAgentsAudioSession.swift; the audio-session rules are in `NativeStreamAgentsAudio.ts`.
@interface StreamAgentsAudio : RCTEventEmitter <NativeStreamAgentsAudioSpec>
@end

#endif
