#import "StreamAgentsCameraPreviewComponentView.h"

#ifdef RCT_NEW_ARCH_ENABLED

#import <react/renderer/components/StreamAgentsSpec/ComponentDescriptors.h>
#import <react/renderer/components/StreamAgentsSpec/Props.h>
#import <react/renderer/components/StreamAgentsSpec/RCTComponentViewHelpers.h>

// Implemented in StreamAgentsCameraPreviewView.swift.
@interface StreamAgentsCameraPreviewView : UIView
@end

using namespace facebook::react;

@interface StreamAgentsCameraPreviewComponentView () <RCTStreamAgentsCameraPreviewViewProtocol>
@end

// Fabric bridge of `StreamAgentsCameraPreview`, the view behind `VoiceCameraPreview`: it hosts the
// Swift preview, which draws the capture session of the camera the agent looks through. Always
// compiled, unlike the camera module: codegen names it in the app's component provider, which a
// missing class would fail at launch.
@implementation StreamAgentsCameraPreviewComponentView

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<StreamAgentsCameraPreviewComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const StreamAgentsCameraPreviewProps>();
    _props = defaultProps;
    self.contentView = [[StreamAgentsCameraPreviewView alloc] initWithFrame:self.bounds];
  }
  return self;
}

@end

#endif
