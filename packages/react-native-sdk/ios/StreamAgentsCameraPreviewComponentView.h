#import <UIKit/UIKit.h>

#ifdef RCT_NEW_ARCH_ENABLED
#import <React/RCTViewComponentView.h>
#endif

#ifndef StreamAgentsCameraPreviewComponentView_h
#define StreamAgentsCameraPreviewComponentView_h

NS_ASSUME_NONNULL_BEGIN

@interface StreamAgentsCameraPreviewComponentView :
#ifdef RCT_NEW_ARCH_ENABLED
    RCTViewComponentView
#else
    UIView
#endif
@end

NS_ASSUME_NONNULL_END

#endif /* StreamAgentsCameraPreviewComponentView_h */
