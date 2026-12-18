#ifdef RCT_NEW_ARCH_ENABLED

#import <React/RCTEventEmitter.h>

#if __has_include(<StreamAgentsSpec/StreamAgentsSpec.h>)
#import <StreamAgentsSpec/StreamAgentsSpec.h>
#elif __has_include("StreamAgentsSpec.h")
#import "StreamAgentsSpec.h"
#else
#error "Unable to find generated codegen spec header for StreamAgentsCamera."
#endif

// The camera the agent looks through on a voice call on `@stream-io/stream-agents/voice`, never sent
// on the call. The implementation lives in StreamAgentsCameraModule.swift; what it does is in
// `NativeStreamAgentsCamera.ts`. Compiled only into apps that opt into the camera (see the podspec).
@interface StreamAgentsCamera : RCTEventEmitter <NativeStreamAgentsCameraSpec>
@end

#endif
