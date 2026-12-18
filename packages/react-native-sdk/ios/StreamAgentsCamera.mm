#import "StreamAgentsCamera.h"

#ifdef RCT_NEW_ARCH_ENABLED

#import <atomic>

// Implemented in StreamAgentsCameraModule.swift. Declared here rather than through the generated
// Swift header, as StreamAgentsAudio.mm does, so a Swift Package Manager build needs no such header.
@interface StreamAgentsCameraModule : NSObject
@property (nonatomic, copy, nullable) void (^emitEvent)(NSString *name, NSDictionary<NSString *, id> *body);
- (void)invalidate;
- (void)requestPermissionWithResolve:(void (^)(NSString *status))resolve;
- (void)startWithEvery:(double)every
           longestSide:(double)longestSide
               quality:(double)quality
                  keep:(double)keep
               resolve:(void (^)(void))resolve
                reject:(void (^)(NSString *code, NSString *message))reject;
- (void)stop;
- (void)jpegWithId:(double)frameId
           resolve:(void (^)(NSString *jpeg))resolve
            reject:(void (^)(NSString *code, NSString *message))reject;
@end

@implementation StreamAgentsCamera {
  StreamAgentsCameraModule *_impl;
  std::atomic<bool> _hasListeners;
}

// Registered here rather than through `codegenConfig.ios.modulesProvider`: the provider list is
// resolved at startup and reports a missing class as an error, while this module is only compiled
// into apps that opt into the camera.
RCT_EXPORT_MODULE(StreamAgentsCamera)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    _hasListeners = false;
    _impl = [StreamAgentsCameraModule new];
    __weak StreamAgentsCamera *weakSelf = self;
    _impl.emitEvent = ^(NSString *name, NSDictionary<NSString *, id> *body) {
      StreamAgentsCamera *strongSelf = weakSelf;
      // Events while JS listens to nothing are dropped, rather than logged as warnings.
      if (strongSelf && strongSelf->_hasListeners) {
        [strongSelf sendEventWithName:name body:body];
      }
    };
  }
  return self;
}

- (void)invalidate
{
  [_impl invalidate];
  [super invalidate];
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"cameraFrame", @"cameraEnded" ];
}

- (void)startObserving
{
  _hasListeners = true;
}

- (void)stopObserving
{
  _hasListeners = false;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStreamAgentsCameraSpecJSI>(params);
}

- (void)requestPermission:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl requestPermissionWithResolve:^(NSString *status) {
    resolve(status);
  }];
}

- (void)start:(double)every
    longestSide:(double)longestSide
        quality:(double)quality
           keep:(double)keep
        resolve:(RCTPromiseResolveBlock)resolve
         reject:(RCTPromiseRejectBlock)reject
{
  [_impl startWithEvery:every
      longestSide:longestSide
      quality:quality
      keep:keep
      resolve:^{
        resolve(nil);
      }
      reject:^(NSString *code, NSString *message) {
        reject(code, message, nil);
      }];
}

- (void)stop
{
  [_impl stop];
}

- (void)jpeg:(double)frameId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl jpegWithId:frameId
      resolve:^(NSString *jpeg) {
        resolve(jpeg);
      }
      reject:^(NSString *code, NSString *message) {
        reject(code, message, nil);
      }];
}

@end

#endif
