#ifdef RCT_NEW_ARCH_ENABLED

#if __has_include(<StreamAgentsSpec/StreamAgentsSpec.h>)
#import <StreamAgentsSpec/StreamAgentsSpec.h>
#elif __has_include("StreamAgentsSpec.h")
#import "StreamAgentsSpec.h"
#else
#error "Unable to find generated codegen spec header for StreamAgentsPhotos."
#endif

// Shrinks the photos picked in the composer before they are sent.
@interface StreamAgentsPhotos : NSObject <NativeStreamAgentsPhotosSpec>
@end

#endif
